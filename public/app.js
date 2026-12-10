import * as pdfjs from '/pdfjs/pdf.min.mjs';

pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';

const COLUNAS_PADRAO = ['nome', 'cpf', 'curso', 'carga_horaria', 'data_inicio', 'data_fim'];

const estado = {
  colunas: [],
  linhas: [],
  config: {},
  selecionada: 0,
  resultado: [], // situação de cada linha, vinda do servidor
};

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...filhos) => {
  const n = Object.assign(document.createElement(tag), props);
  filhos.forEach((f) => n.append(f));
  return n;
};

// Mesma regra do servidor: "Carga Horária" -> "carga_horaria"
const normalizarChave = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '')
  .trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

function adiar(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

async function api(metodo, url, corpo, comoTexto = false) {
  const r = await fetch(url, {
    method: metodo,
    headers: corpo === undefined ? {} : { 'Content-Type': comoTexto ? 'text/plain' : 'application/json' },
    body: corpo === undefined ? undefined : (comoTexto ? corpo : JSON.stringify(corpo)),
  });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.erro || `O servidor respondeu com erro ${r.status}.`);
  }
  return r;
}

function avisar(texto, erro = false) {
  const t = $('#toast');
  t.textContent = texto;
  t.classList.toggle('erro', erro);
  t.hidden = false;
  clearTimeout(avisar.t);
  avisar.t = setTimeout(() => { t.hidden = true; }, erro ? 6000 : 3500);
}

function baixar(blob, nome) {
  const a = el('a', { href: URL.createObjectURL(blob), download: nome });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- salvar automaticamente ----------
const indicador = $('#salvo');
let salvandoPendentes = 0;
async function salvar(fn) {
  salvandoPendentes++;
  indicador.textContent = 'Salvando…';
  try {
    await fn();
    if (--salvandoPendentes === 0) indicador.textContent = 'Alterações salvas';
  } catch (e) {
    salvandoPendentes--;
    indicador.textContent = 'Não foi possível salvar';
    avisar(e.message, true);
  }
}
const salvarDados = adiar(() => salvar(() => api('PUT', '/api/dados', { colunas: estado.colunas, linhas: estado.linhas })), 600);
const salvarConfig = adiar(() => salvar(() => api('PUT', '/api/config', estado.config)), 600);

// ---------- conferência das linhas ----------
const validar = adiar(async () => {
  try {
    const r = await api('POST', '/api/validar', { linhas: estado.linhas, config: estado.config });
    estado.resultado = await r.json();
  } catch (e) {
    avisar(e.message, true);
    return;
  }
  pintarSituacao();
}, 300);

function situacao(i) {
  const r = estado.resultado[i];
  if (!r) return '';
  if (r.erros.length) return 'erro';
  if (r.avisos.length) return 'aviso';
  return 'ok';
}

function pintarSituacao() {
  document.querySelectorAll('#tabela tbody tr').forEach((tr, i) => {
    const ponto = tr.querySelector('.ponto');
    const s = situacao(i);
    const r = estado.resultado[i];
    ponto.className = `ponto ${s}`;
    ponto.title = !r ? '' : r.erros.length ? `Não será gerado: ${r.erros.join('; ')}`
      : r.avisos.length ? r.avisos.join('; ') : 'Pronto para gerar';
  });

  const total = estado.linhas.length;
  const erros = estado.resultado.filter((r) => r.erros.length).length;
  const avisos = estado.resultado.filter((r) => !r.erros.length && r.avisos.length).length;
  const prontos = total - erros;
  const resumo = $('#resumo');
  resumo.replaceChildren(total === 1 ? '1 pessoa na lista' : `${total} pessoas na lista`);
  if (erros) resumo.append(', ', el('span', { className: 'erro', textContent: erros === 1 ? '1 com erro' : `${erros} com erro` }));
  if (avisos) resumo.append(', ', el('span', { className: 'aviso', textContent: avisos === 1 ? '1 com aviso' : `${avisos} com aviso` }));

  const botao = $('#gerar');
  if (!botao.dataset.ocupado) {
    botao.disabled = prontos === 0;
    botao.textContent = prontos === 1 ? 'Gerar 1 PDF' : `Gerar ${prontos} PDFs`;
  }
  $('#qtd-pessoas').textContent = `(${total})`;
  mostrarMensagens();
}

function mostrarMensagens() {
  const ul = $('#mensagens');
  ul.replaceChildren();
  const r = estado.resultado[estado.selecionada];
  if (!estado.linhas.length || !r) return;
  if (r.erros.length) {
    ul.append(el('li', { className: 'erro', textContent: `Este certificado não será gerado: ${r.erros.join('; ')}.` }));
  }
  r.avisos.forEach((a) => ul.append(el('li', { className: 'aviso', textContent: `Atenção: ${a}.` })));
  if (!r.erros.length && !r.avisos.length) {
    ul.append(el('li', { className: 'ok', textContent: `Pronto para gerar como ${r.arquivo}.` }));
  }
}

// ---------- prévia ----------
const folha = $('#folha');
const canvas = $('#canvas');
let pdfAtual = null;
let pedidoPrevia = 0;
let paginaPrevia = 1; // 1 = frente, 2 = verso

const atualizarPrevia = adiar(async () => {
  const meu = ++pedidoPrevia;
  folha.classList.add('carregando');
  try {
    const linha = estado.linhas[estado.selecionada] || {};
    const r = await api('POST', '/api/previa', { linha, config: estado.config });
    const dados = new Uint8Array(await r.arrayBuffer());
    const pdf = await pdfjs.getDocument({ data: dados }).promise;
    if (meu !== pedidoPrevia) return; // já chegou um pedido mais novo
    pdfAtual = pdf;
    await desenharPrevia();
  } catch (e) {
    if (meu === pedidoPrevia) avisar(`Prévia indisponível: ${e.message}`, true);
  } finally {
    if (meu === pedidoPrevia) folha.classList.remove('carregando');
  }
}, 250);

async function desenharPrevia() {
  if (!pdfAtual) return;
  const temVerso = pdfAtual.numPages > 1;
  if (!temVerso) paginaPrevia = 1;
  $('#ver-verso').disabled = !temVerso;
  $('#ver-verso').title = temVerso ? '' : 'Ligue "Imprimir o conteúdo programático no verso" no modelo';
  $('#ver-frente').setAttribute('aria-pressed', String(paginaPrevia === 1));
  $('#ver-verso').setAttribute('aria-pressed', String(paginaPrevia === 2));
  const pagina = await pdfAtual.getPage(paginaPrevia);
  const base = pagina.getViewport({ scale: 1 });
  const escala = (folha.clientWidth * (window.devicePixelRatio || 1)) / base.width;
  const vp = pagina.getViewport({ scale: escala });
  const temp = el('canvas', { width: Math.floor(vp.width), height: Math.floor(vp.height) });
  await pagina.render({ canvasContext: temp.getContext('2d'), viewport: vp }).promise;
  // troca de uma vez, sem a folha piscar em branco
  canvas.width = temp.width;
  canvas.height = temp.height;
  canvas.getContext('2d').drawImage(temp, 0, 0);
  folha.style.aspectRatio = `${base.width} / ${base.height}`;
}
window.addEventListener('resize', adiar(desenharPrevia, 200));
$('#ver-frente').addEventListener('click', () => { paginaPrevia = 1; desenharPrevia(); });
$('#ver-verso').addEventListener('click', () => { paginaPrevia = 2; desenharPrevia(); });

function mostrarQuem() {
  const total = estado.linhas.length;
  const quem = $('#quem');
  if (!total) {
    quem.replaceChildren('Modelo sem dados', el('small', { textContent: 'Adicione pessoas para ver o certificado preenchido' }));
  } else {
    const nome = estado.linhas[estado.selecionada]?.nome?.trim() || 'Pessoa sem nome';
    quem.replaceChildren(nome, el('small', { textContent: `${estado.selecionada + 1} de ${total}` }));
  }
  $('#anterior').disabled = estado.selecionada <= 0;
  $('#proxima').disabled = estado.selecionada >= total - 1;
}

function selecionar(i) {
  i = Math.max(0, Math.min(i, estado.linhas.length - 1));
  if (i === estado.selecionada && document.querySelector('#tabela tr.selecionada')) return;
  estado.selecionada = i;
  document.querySelectorAll('#tabela tbody tr').forEach((tr, n) => tr.classList.toggle('selecionada', n === i));
  mostrarQuem();
  mostrarMensagens();
  atualizarPrevia();
}
$('#anterior').addEventListener('click', () => selecionar(estado.selecionada - 1));
$('#proxima').addEventListener('click', () => selecionar(estado.selecionada + 1));

// ---------- tabela de pessoas ----------
function desenharTabela() {
  const { colunas, linhas } = estado;
  $('#lista-vazia').hidden = linhas.length > 0;
  $('#tabela-rolagem').hidden = linhas.length === 0;

  const cab = el('tr', {}, el('th', { className: 'estado', ariaLabel: 'Situação' }));
  colunas.forEach((c) => {
    const remover = el('button', { type: 'button', className: 'icone remover-coluna', textContent: '×', ariaLabel: `Remover coluna ${c}` });
    remover.addEventListener('click', () => removerColuna(c));
    cab.append(el('th', {}, c, remover));
  });
  cab.append(el('th', { className: 'acao', ariaLabel: 'Remover' }));
  $('#tabela thead').replaceChildren(cab);

  const corpo = linhas.map((linha, i) => {
    const tr = el('tr', {}, el('td', { className: 'estado' }, el('span', { className: 'ponto' })));
    if (i === estado.selecionada) tr.classList.add('selecionada');
    colunas.forEach((c) => {
      const mudou = (valor) => {
        linha[c] = valor;
        salvarDados();
        validar();
        if (i === estado.selecionada) { atualizarPrevia(); if (c === 'nome') mostrarQuem(); }
      };
      const rotulo = `${c}, linha ${i + 1}`;
      let campo;
      if (c === 'curso' && cursosCadastrados().length) {
        campo = seletorCurso(linha[c], rotulo);
        campo.addEventListener('change', () => mudou(campo.value));
      } else {
        campo = el('input', { value: linha[c] ?? '', ariaLabel: rotulo });
        campo.addEventListener('input', () => mudou(campo.value));
      }
      tr.append(el('td', { className: `col-${c}` }, campo));
    });
    const remover = el('button', { type: 'button', className: 'icone', textContent: '×', ariaLabel: `Remover ${linha.nome || `linha ${i + 1}`}` });
    remover.addEventListener('click', (ev) => { ev.stopPropagation(); removerLinha(i); });
    tr.append(el('td', { className: 'acao' }, remover));
    tr.addEventListener('focusin', () => selecionar(i));
    tr.addEventListener('click', () => selecionar(i));
    return tr;
  });
  $('#tabela tbody').replaceChildren(...corpo);
  pintarSituacao();
  mostrarQuem();
  desenharFichas();
}

// Algo mudou na estrutura da lista: redesenha, salva, confere e atualiza a prévia
function listaMudou() {
  estado.selecionada = Math.max(0, Math.min(estado.selecionada, estado.linhas.length - 1));
  estado.resultado = [];
  desenharTabela();
  salvarDados();
  validar();
  atualizarPrevia();
}

function removerLinha(i) {
  const l = estado.linhas[i];
  const temDados = Object.values(l).some((v) => String(v).trim());
  if (temDados && !confirm(`Remover ${l.nome || `a linha ${i + 1}`} da lista?`)) return;
  estado.linhas.splice(i, 1);
  if (estado.selecionada > i) estado.selecionada--;
  listaMudou();
}

function removerColuna(c) {
  const usada = estado.linhas.some((l) => String(l[c] ?? '').trim());
  if (usada && !confirm(`Remover a coluna "${c}" e todos os valores dela?`)) return;
  estado.colunas = estado.colunas.filter((x) => x !== c);
  estado.linhas.forEach((l) => delete l[c]);
  listaMudou();
}

$('#add-pessoa').addEventListener('click', () => {
  estado.linhas.push(Object.fromEntries(estado.colunas.map((c) => [c, ''])));
  estado.selecionada = estado.linhas.length - 1;
  listaMudou();
  document.querySelector('#tabela tbody tr:last-child input')?.focus();
});

$('#add-coluna').addEventListener('click', () => {
  const nome = prompt('Nome da nova coluna (por exemplo: turma). Ela vira o campo {{turma}} no texto.');
  if (!nome) return;
  const c = normalizarChave(nome);
  if (!c) return avisar('Use letras ou números no nome da coluna.', true);
  if (estado.colunas.includes(c)) return avisar(`A coluna "${c}" já existe.`, true);
  estado.colunas.push(c);
  estado.linhas.forEach((l) => { l[c] = ''; });
  listaMudou();
});

function colunasDe(linhas) {
  const vistas = [];
  linhas.forEach((l) => Object.keys(l).forEach((k) => { if (!vistas.includes(k)) vistas.push(k); }));
  return vistas;
}

async function importarCsv(arquivo) {
  if (!arquivo) return;
  try {
    const r = await api('POST', '/api/csv', await arquivo.text(), true);
    const linhas = await r.json();
    if (!linhas.length) return avisar('A planilha não tem nenhuma pessoa abaixo do cabeçalho.', true);
    if (estado.linhas.length && !confirm(`Substituir a lista atual (${estado.linhas.length} pessoas) pelas ${linhas.length} pessoas de "${arquivo.name}"?`)) return;
    estado.linhas = linhas;
    estado.colunas = colunasDe(linhas);
    estado.selecionada = 0;
    listaMudou();
    avisar(`${linhas.length} pessoas importadas de ${arquivo.name}.`);
  } catch (e) {
    avisar(`Não foi possível ler a planilha: ${e.message}`, true);
  }
}
$('#arquivo-csv').addEventListener('change', (ev) => { importarCsv(ev.target.files[0]); ev.target.value = ''; });

// arrastar e soltar o CSV no painel da lista
const painelPessoas = $('#painel-pessoas');
const soltar = $('#soltar');
painelPessoas.addEventListener('dragover', (ev) => { ev.preventDefault(); soltar.hidden = false; });
painelPessoas.addEventListener('dragleave', (ev) => { if (!painelPessoas.contains(ev.relatedTarget)) soltar.hidden = true; });
painelPessoas.addEventListener('drop', (ev) => {
  ev.preventDefault();
  soltar.hidden = true;
  importarCsv(ev.dataTransfer.files[0]);
});

// Remove todas as pessoas; as colunas ficam para a próxima lista
$('#limpar-lista').addEventListener('click', () => {
  if (!estado.linhas.length) return avisar('A lista já está vazia.');
  const n = estado.linhas.length;
  if (!confirm(`Remover ${n === 1 ? 'a pessoa' : `as ${n} pessoas`} da lista? Isso não pode ser desfeito.`)) return;
  estado.linhas = [];
  listaMudou();
  avisar('Lista limpa.');
});
$('#baixar-csv').addEventListener('click', (ev) => {
  ev.preventDefault();
  const cel = (v) => { const t = String(v ?? ''); return /[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const csv = [estado.colunas, ...estado.linhas.map((l) => estado.colunas.map((c) => l[c]))]
    .map((l) => l.map(cel).join(';')).join('\r\n');
  baixar(new Blob(['﻿' + csv + '\r\n'], { type: 'text/csv' }), 'lista.csv');
});

// ---------- modelo do certificado ----------
const form = $('#painel-modelo');
const TEXTOS = ['instituicao', 'titulo', 'subtitulo', 'texto', 'local_data', 'rodape', 'arquivo'];

function preencherFormulario() {
  const c = estado.config;
  TEXTOS.forEach((k) => { form.elements[k].value = c[k] ?? ''; });
  form.elements.orientacao.value = c.pagina?.orientacao === 'retrato' ? 'retrato' : 'paisagem';
  form.elements.tamanho_texto.value = c.tamanho_texto ?? 15;
  form.elements.cor_primaria.value = c.cores?.primaria || '#1f3a5f';
  form.elements.cor_destaque.value = c.cores?.destaque || '#b8962e';
  form.elements.cor_texto.value = c.cores?.texto || '#222222';
  form.elements.logo_tamanho.value = c.logo_tamanho ?? 60;
  form.elements.logo_posicao.value = c.logo_posicao || 'centro';
  mostrarLogo();
  desenharAssinaturas();
  desenharCamposFixos();
  form.elements.verso_ativo.checked = c.verso?.ativo === true;
  form.elements.verso_titulo.value = c.verso?.titulo ?? '';
  $('#verso-opcoes').hidden = !form.elements.verso_ativo.checked;
  desenharCursos();
}

function configMudou() {
  salvarConfig();
  validar();
  atualizarPrevia();
}

form.addEventListener('submit', (ev) => ev.preventDefault());
form.addEventListener('input', (ev) => {
  const n = ev.target.name;
  const c = estado.config;
  if (TEXTOS.includes(n)) c[n] = ev.target.value;
  else if (n === 'orientacao') c.pagina = { ...c.pagina, orientacao: ev.target.value };
  else if (n === 'tamanho_texto') { const v = Number(ev.target.value); if (v >= 9 && v <= 24) c.tamanho_texto = v; else return; }
  else if (n === 'logo_tamanho') c.logo_tamanho = Number(ev.target.value);
  else if (n === 'logo_posicao') c.logo_posicao = ev.target.value;
  else if (n?.startsWith('cor_')) c.cores = { ...c.cores, [n.slice(4)]: ev.target.value };
  else if (n === 'verso_ativo') {
    c.verso = { ...c.verso, ativo: ev.target.checked };
    $('#verso-opcoes').hidden = !ev.target.checked;
    if (ev.target.checked) paginaPrevia = 2; // mostra logo o que mudou
  }
  else if (n === 'verso_titulo') c.verso = { ...c.verso, titulo: ev.target.value };
  else return; // assinaturas e valores fixos tratam o próprio evento
  configMudou();
});

// Assinaturas
function desenharAssinaturas() {
  const lista = estado.config.assinaturas || (estado.config.assinaturas = []);
  $('#assinaturas').replaceChildren(...lista.map((a, i) => {
    const nome = el('input', { value: a.nome || '', placeholder: 'Nome', ariaLabel: `Nome da assinatura ${i + 1}` });
    const cargo = el('input', { value: a.cargo || '', placeholder: 'Cargo', ariaLabel: `Cargo da assinatura ${i + 1}` });
    const remover = el('button', { type: 'button', className: 'icone', textContent: '×', ariaLabel: `Remover assinatura ${i + 1}` });
    nome.addEventListener('input', () => { a.nome = nome.value; configMudou(); });
    cargo.addEventListener('input', () => { a.cargo = cargo.value; configMudou(); });
    remover.addEventListener('click', () => { lista.splice(i, 1); desenharAssinaturas(); configMudou(); });
    [nome, cargo].forEach(guardarFoco);
    return el('div', { className: 'linha-dupla' }, nome, cargo, remover);
  }));
  $('#add-assinatura').disabled = lista.length >= 3;
}
$('#add-assinatura').addEventListener('click', () => {
  estado.config.assinaturas.push({ nome: '', cargo: '' });
  desenharAssinaturas();
  configMudou();
  $('#assinaturas .linha-dupla:last-child input')?.focus();
});

// Valores iguais para todos (config.campos)
function desenharCamposFixos() {
  const campos = estado.config.campos || (estado.config.campos = {});
  $('#campos-fixos').replaceChildren(...Object.entries(campos).map(([chave, valor]) => {
    const k = el('input', { value: chave, placeholder: 'Campo (ex.: cidade)', ariaLabel: 'Nome do campo' });
    const v = el('input', { value: valor, placeholder: 'Valor', ariaLabel: `Valor de ${chave}` });
    const remover = el('button', { type: 'button', className: 'icone', textContent: '×', ariaLabel: `Remover ${chave}` });
    let atual = chave;
    k.addEventListener('change', () => {
      const novo = normalizarChave(k.value);
      if (!novo || (novo !== atual && novo in campos)) { k.value = atual; return avisar(novo ? `O campo "${novo}" já existe.` : 'Dê um nome ao campo.', true); }
      // recria o objeto mantendo a ordem
      estado.config.campos = Object.fromEntries(Object.entries(campos).map(([a, b]) => [a === atual ? novo : a, b]));
      desenharCamposFixos();
      desenharFichas();
      configMudou();
    });
    v.addEventListener('input', () => { campos[atual] = v.value; configMudou(); });
    remover.addEventListener('click', () => { delete campos[atual]; desenharCamposFixos(); desenharFichas(); configMudou(); });
    return el('div', { className: 'linha-dupla' }, k, v, remover);
  }));
}
$('#add-campo').addEventListener('click', () => {
  const campos = estado.config.campos;
  let n = 1, nome = 'novo_campo';
  while (nome in campos) nome = `novo_campo_${++n}`;
  campos[nome] = '';
  desenharCamposFixos();
  desenharFichas();
  const ultimo = $('#campos-fixos .linha-dupla:last-child input');
  ultimo.focus();
  ultimo.select();
});

// Conteúdo programático (config.cursos): um bloco por curso, um tópico por linha
function desenharCursos() {
  const lista = estado.config.cursos || (estado.config.cursos = []);
  $('#cursos').replaceChildren(...lista.map((curso, i) => {
    const nome = el('input', { value: curso.nome || '', placeholder: 'Nome do curso, como na lista', ariaLabel: `Nome do curso ${i + 1}` });
    const topicos = el('textarea', { value: (curso.topicos || []).join('\n'), rows: 5, placeholder: 'Um tópico por linha', ariaLabel: `Tópicos de ${curso.nome || `curso ${i + 1}`}` });
    const remover = el('button', { type: 'button', className: 'icone', textContent: '×', ariaLabel: `Remover ${curso.nome || `curso ${i + 1}`}` });
    nome.addEventListener('input', () => { curso.nome = nome.value; marcarCursosRepetidos(); configMudou(); });
    // guarda as linhas como estão (inclusive em branco); quem gera o PDF ignora as vazias
    topicos.addEventListener('input', () => { curso.topicos = topicos.value.split('\n'); configMudou(); });
    remover.addEventListener('click', () => {
      const temTopicos = (curso.topicos || []).some((t) => t.trim());
      if (temTopicos && !confirm(`Remover o conteúdo programático de "${curso.nome || 'curso sem nome'}"?`)) return;
      lista.splice(i, 1);
      desenharCursos();
      configMudou();
    });
    const aviso = el('p', { className: 'aviso-curso', hidden: true, textContent: 'Já existe outro curso com este nome. Vale o primeiro que tiver tópicos; remova o que sobrar.' });
    return el('div', { className: 'curso' }, el('div', { className: 'curso-topo' }, nome, remover), topicos, aviso);
  }));
  marcarCursosRepetidos();
}

// Avisa nos blocos cujo nome (pela mesma regra de comparação) aparece mais de uma vez
function marcarCursosRepetidos() {
  const nomes = estado.config.cursos.map((c) => normalizarNomeCurso(c.nome));
  document.querySelectorAll('#cursos .curso').forEach((bloco, i) => {
    bloco.querySelector('.aviso-curso').hidden = !nomes[i] || nomes.indexOf(nomes[i]) === nomes.lastIndexOf(nomes[i]);
  });
}

// Nomes dos cursos com conteúdo cadastrado, sem repetir
function cursosCadastrados() {
  const vistos = new Set();
  return (estado.config.cursos || []).map((c) => String(c.nome ?? '').trim()).filter((n) => {
    const k = normalizarNomeCurso(n);
    if (!k || vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
}

// Dropdown da coluna curso; um valor fora da lista continua como opção, para não se perder
function seletorCurso(valor, rotulo) {
  const atual = String(valor ?? '');
  const nomes = cursosCadastrados();
  const igual = nomes.find((n) => normalizarNomeCurso(n) === normalizarNomeCurso(atual));
  const select = el('select', { ariaLabel: rotulo },
    el('option', { value: '', textContent: 'Escolha o curso' }),
    ...nomes.map((n) => el('option', { value: n, textContent: n })));
  if (atual.trim() && !igual) select.append(el('option', { value: atual, textContent: `${atual} (não cadastrado)` }));
  select.value = igual ?? atual;
  return select;
}

// Sugere o primeiro curso da lista de pessoas que ainda não tem conteúdo cadastrado
// Mesma regra do servidor (acharCurso): ignora maiúsculas, acentos e espaços extras
const normalizarNomeCurso = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');

function cursoSemConteudo() {
  const cadastrados = new Set(estado.config.cursos.map((c) => normalizarNomeCurso(c.nome)));
  return estado.linhas.map((l) => String(l.curso ?? '').trim())
    .find((c) => c && !cadastrados.has(normalizarNomeCurso(c))) || '';
}

$('#add-curso').addEventListener('click', () => {
  estado.config.cursos.push({ nome: cursoSemConteudo(), topicos: [] });
  desenharCursos();
  configMudou();
  const ultimo = $('#cursos .curso:last-child');
  (ultimo.querySelector('input').value ? ultimo.querySelector('textarea') : ultimo.querySelector('input')).focus();
});

// Fichas de campos: clicar insere {{campo}} onde estava o cursor
let ultimoCampoTexto = $('#campo-texto');
function guardarFoco(input) { input.addEventListener('focus', () => { ultimoCampoTexto = input; }); }
TEXTOS.forEach((k) => guardarFoco(form.elements[k]));
guardarFoco(form.elements.verso_titulo);

function camposDisponiveis() {
  const lista = [...estado.colunas];
  estado.colunas.filter((c) => c.startsWith('data')).forEach((c) => lista.push(`${c}_extenso`));
  Object.keys(estado.config.campos || {}).forEach((c) => lista.push(c));
  lista.push('data_emissao', 'data_emissao_extenso');
  return [...new Set(lista)];
}

function desenharFichas() {
  $('#fichas').replaceChildren(...camposDisponiveis().map((c) => {
    const b = el('button', { type: 'button', className: 'ficha', textContent: `{{${c}}}` });
    // mousedown com preventDefault mantém o cursor no campo de texto
    b.addEventListener('mousedown', (ev) => ev.preventDefault());
    b.addEventListener('click', () => {
      const alvo = ultimoCampoTexto;
      alvo.focus();
      alvo.setRangeText(`{{${c}}}`, alvo.selectionStart, alvo.selectionEnd, 'end');
      alvo.dispatchEvent(new Event('input', { bubbles: true }));
    });
    return b;
  }));
}

// Logo
function mostrarLogo() {
  const tem = Boolean(estado.config.logo);
  $('#logo-img').hidden = !tem;
  if (tem) $('#logo-img').src = estado.config.logo;
  $('#logo-remover').hidden = !tem;
  $('#logo-opcoes').hidden = !tem;
  $('#logo-rotulo').textContent = tem ? 'Trocar logo' : 'Escolher logo';
}
$('#logo-arquivo').addEventListener('change', (ev) => {
  const arq = ev.target.files[0];
  ev.target.value = '';
  if (!arq) return;
  if (arq.size > 5 * 1024 * 1024) return avisar('O logo precisa ter até 5 MB.', true);
  const leitor = new FileReader();
  leitor.onload = () => { estado.config.logo = leitor.result; mostrarLogo(); configMudou(); };
  leitor.readAsDataURL(arq);
});
$('#logo-remover').addEventListener('click', () => { estado.config.logo = ''; mostrarLogo(); configMudou(); });

// ---------- abas ----------
const abas = [$('#aba-pessoas'), $('#aba-modelo')];
function abrirAba(aba) {
  abas.forEach((a) => {
    const ativa = a === aba;
    a.setAttribute('aria-selected', String(ativa));
    a.tabIndex = ativa ? 0 : -1;
    $(`#${a.getAttribute('aria-controls')}`).hidden = !ativa;
  });
  if (aba.id === 'aba-pessoas') desenharTabela(); // cursos podem ter mudado no Modelo
}
abas.forEach((a, i) => {
  a.addEventListener('click', () => abrirAba(a));
  a.addEventListener('keydown', (ev) => {
    if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
    const outra = abas[(i + 1) % abas.length];
    abrirAba(outra);
    outra.focus();
  });
});

// ---------- gerar ----------
$('#gerar').addEventListener('click', async () => {
  const botao = $('#gerar');
  const rotulo = botao.textContent;
  botao.dataset.ocupado = '1';
  botao.disabled = true;
  botao.textContent = 'Gerando…';
  try {
    const r = await api('POST', '/api/gerar', { linhas: estado.linhas, config: estado.config });
    const n = Number(r.headers.get('X-Gerados'));
    baixar(await r.blob(), 'certificados.zip');
    const faltaram = estado.linhas.length - n;
    avisar(`${n === 1 ? '1 PDF gerado' : `${n} PDFs gerados`} em certificados.zip.` +
      (faltaram ? ` ${faltaram === 1 ? '1 pessoa ficou' : `${faltaram} pessoas ficaram`} de fora por erro na lista.` : ''));
  } catch (e) {
    avisar(e.message, true);
  } finally {
    delete botao.dataset.ocupado;
    botao.textContent = rotulo;
    botao.disabled = false;
    pintarSituacao();
  }
});

// ---------- início ----------
async function iniciar() {
  try {
    const [config, linhas] = await Promise.all([
      api('GET', '/api/config').then((r) => r.json()),
      api('GET', '/api/dados').then((r) => r.json()),
    ]);
    estado.config = config;
    estado.linhas = linhas;
    estado.colunas = linhas.length ? colunasDe(linhas) : [...COLUNAS_PADRAO];
  } catch (e) {
    avisar(`Não foi possível carregar os dados: ${e.message}`, true);
    estado.colunas = [...COLUNAS_PADRAO];
  }
  preencherFormulario();
  if (location.hash === '#modelo') abrirAba($('#aba-modelo'));
  desenharTabela();
  validar();
  atualizarPrevia();
}
iniciar();
