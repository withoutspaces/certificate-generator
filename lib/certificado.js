// Lógica compartilhada entre a linha de comando (gerar.js) e a interface web (server.js).

const fs = require('fs');
const PDFDocument = require('pdfkit');
const { parse } = require('csv-parse/sync');

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho',
  'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

// ---------- leitura do CSV ----------
function lerCsv(conteudo) {
  const primeiraLinha = conteudo.replace(/^﻿/, '').split(/\r?\n/)[0] || '';
  // Excel em português salva com ";" — detecta automaticamente
  const delimitador = (primeiraLinha.match(/;/g) || []).length >= (primeiraLinha.match(/,/g) || []).length ? ';' : ',';
  return parse(conteudo, {
    bom: true,
    columns: (cabecalho) => cabecalho.map(normalizarChave),
    delimiter: delimitador,
    skip_empty_lines: true,
    trim: true,
  });
}

// "Carga Horária" -> "carga_horaria"
function normalizarChave(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

// ---------- formatação e validação ----------
function formatarCpf(valor) {
  const d = String(valor).replace(/\D/g, '').padStart(11, '0');
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

function cpfValido(valor) {
  const d = String(valor).replace(/\D/g, '');
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const dig = (n) => {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(d[i]) * (n + 1 - i);
    const r = (soma * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dig(9) === Number(d[9]) && dig(10) === Number(d[10]);
}

// Aceita dd/mm/aaaa ou aaaa-mm-dd; devolve um Date ou null
function lerData(valor) {
  let dia, mes, ano, m;
  if ((m = String(valor).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) [, dia, mes, ano] = m.map(Number);
  else if ((m = String(valor).match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) [, ano, mes, dia] = m.map(Number);
  else return null;
  const d = new Date(ano, mes - 1, dia);
  // rejeita datas como 31/02 ou mês 13, que o Date "corrigiria" silenciosamente
  return d.getDate() === dia && d.getMonth() === mes - 1 ? d : null;
}

const dataCurta = (d) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
const dataExtenso = (d) => `${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`;

// Monta os valores disponíveis para o texto de uma pessoa
function montarCampos(linha, config) {
  const campos = { ...(config.campos || {}), ...linha };
  const avisos = [];
  const erros = [];

  if (campos.cpf) {
    if (!cpfValido(campos.cpf)) avisos.push(`CPF inválido (${campos.cpf})`);
    campos.cpf = formatarCpf(campos.cpf);
  }

  // Toda coluna que começa com "data" vira também <coluna>_extenso
  for (const chave of Object.keys(campos)) {
    if (!chave.startsWith('data') || !campos[chave]) continue;
    const d = lerData(campos[chave]);
    if (!d) { erros.push(`data inválida em "${chave}": ${campos[chave]}`); continue; }
    campos[chave] = dataCurta(d);
    campos[`${chave}_extenso`] = dataExtenso(d);
  }

  if (!campos.data_emissao) {
    const hoje = new Date();
    campos.data_emissao = dataCurta(hoje);
    campos.data_emissao_extenso = dataExtenso(hoje);
  }
  return { campos, avisos, erros };
}

// Troca {{campo}} pelo valor; devolve os campos que ficaram sem valor
function preencher(modelo, campos, faltando, marcarFaltando = false) {
  return String(modelo || '').replace(/\{\{\s*([\w]+)\s*\}\}/g, (_, chave) => {
    const k = normalizarChave(chave);
    if (campos[k] === undefined || campos[k] === '') { faltando.add(k); return marcarFaltando ? `[${k}]` : ''; }
    return String(campos[k]);
  });
}

function nomeArquivo(texto) {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'documento';
}

// O logo pode ser um caminho de arquivo ou uma imagem enviada pela web (data URL)
function carregarLogo(logo) {
  if (!logo) return null;
  const m = String(logo).match(/^data:image\/(png|jpe?g);base64,(.+)$/);
  if (m) return Buffer.from(m[2], 'base64');
  return fs.existsSync(logo) ? logo : null;
}

// Caixa do logo: cabe em altura x (altura * 4/3), tamanho de 30 a 150 (padrão 60).
// O texto começa abaixo da altura real da imagem, em qualquer posição.
function caixaLogo(config, L, proporcao = 4 / 3) {
  const max = Math.min(150, Math.max(30, Number(config.logo_tamanho) || 60));
  const h = Math.min((max * 4 / 3) / proporcao, max); // logo larga fica mais baixa que a caixa
  const w = h * proporcao;
  const pos = ['esquerda', 'direita'].includes(config.logo_posicao) ? config.logo_posicao : 'centro';
  const x = pos === 'esquerda' ? 50 : pos === 'direita' ? L - 50 - w : L / 2 - w / 2;
  return { x, y: 50, w, h, avanco: h - 5 };
}

// ---------- desenho do PDF ----------
// Quebra um texto (onde **trecho** é negrito) em linhas que cabem na largura.
// Feito à mão porque o PDFKit sobrepõe trechos ao centralizar texto com fontes misturadas.
function quebrarLinhas(doc, texto, largura) {
  const palavras = [];
  texto.split(/\*\*/).forEach((trecho, i) => {
    const fonte = i % 2 === 1 ? 'Helvetica-Bold' : 'Helvetica';
    trecho.split(/(\s+)/).forEach((p) => {
      if (!p) return;
      if (/^\s+$/.test(p)) { if (palavras.length) palavras[palavras.length - 1].espaco = true; return; }
      palavras.push({ p, fonte, w: doc.font(fonte).widthOfString(p), espaco: false });
    });
  });
  const espaco = doc.font('Helvetica').widthOfString(' ');
  const linhas = [];
  let atual = [], larguraAtual = 0;
  for (const w of palavras) {
    const antes = atual.length && atual[atual.length - 1].espaco ? espaco : 0;
    if (atual.length && larguraAtual + antes + w.w > largura) {
      linhas.push({ palavras: atual, largura: larguraAtual });
      atual = []; larguraAtual = 0;
    }
    larguraAtual += (atual.length ? antes : 0) + w.w;
    atual.push(w);
  }
  if (atual.length) linhas.push({ palavras: atual, largura: larguraAtual });
  return { linhas, espaco };
}

function desenharLinhasCentralizadas(doc, { linhas, espaco }, centroX, y, alturaLinha) {
  linhas.forEach((linha, n) => {
    let x = centroX - linha.largura / 2;
    linha.palavras.forEach((w, i) => {
      doc.font(w.fonte).text(w.p, x, y + n * alturaLinha, { lineBreak: false });
      x += w.w + (w.espaco && i < linha.palavras.length - 1 ? espaco : 0);
    });
  });
}

function cores(config) {
  const cor = config.cores || {};
  return { primaria: cor.primaria || '#1f3a5f', destaque: cor.destaque || '#b8962e', texto: cor.texto || '#222222' };
}

function desenharBordas(doc, config) {
  const { width: L, height: A } = doc.page;
  const { primaria, destaque } = cores(config);
  doc.lineWidth(6).strokeColor(primaria).rect(20, 20, L - 40, A - 40).stroke();
  doc.lineWidth(1.5).strokeColor(destaque).rect(32, 32, L - 64, A - 64).stroke();
}

// ---------- verso: conteúdo programático ----------
const VERSO = { margem: 80, base: 70, entreColunas: 30, maxUmaColuna: 12, fonteInicial: 13, fonteMinima: 9 };

// Distribui os tópicos em 1 ou 2 colunas, diminuindo a fonte até caber.
// Devolve o plano de desenho, ou null se nem com a fonte mínima couber.
function planejarVerso(doc, topicos, yTopo) {
  const { width: L, height: A } = doc.page;
  const larguraTotal = L - 2 * VERSO.margem;
  const alturaUtil = A - VERSO.base - yTopo;
  const colunas = topicos.length > VERSO.maxUmaColuna ? 2 : 1;
  const larguraCol = (larguraTotal - (colunas - 1) * VERSO.entreColunas) / colunas;
  for (let tamanho = VERSO.fonteInicial; tamanho >= VERSO.fonteMinima; tamanho--) {
    const recuo = tamanho * 1.2;
    const largura = larguraCol - recuo;
    const lineGap = tamanho * 0.5;
    doc.font('Helvetica').fontSize(tamanho);
    const alturas = topicos.map((t) => doc.heightOfString(t, { width: largura, lineGap }));
    const acumulado = [0];
    alturas.forEach((h, i) => acumulado.push(acumulado[i] + h));
    const soma = (a, b = alturas.length) => acumulado[b] - acumulado[a];
    // ponto de corte que deixa as colunas o mais equilibradas possível
    let corte = topicos.length;
    if (colunas === 2) {
      let melhor = Infinity;
      for (let k = 1; k < topicos.length; k++) {
        const maior = Math.max(soma(0, k), soma(k));
        if (maior < melhor) { melhor = maior; corte = k; }
      }
    }
    const grupos = colunas === 2 ? [[0, corte], [corte, topicos.length]] : [[0, topicos.length]];
    if (grupos.some(([a, b]) => soma(a, b) > alturaUtil)) continue;
    const itens = [];
    grupos.forEach(([a, b], c) => {
      let y = yTopo;
      const x = VERSO.margem + c * (larguraCol + VERSO.entreColunas);
      for (let i = a; i < b; i++) { itens.push({ texto: topicos[i], x, y }); y += alturas[i]; }
    });
    return { tamanho, recuo, largura, lineGap, itens };
  }
  return null;
}

// "40" -> "Carga horária: 40 horas"; "40h" e "40 horas" ficam como estão
function textoCargaHoraria(valor) {
  const v = String(valor).trim();
  return `Carga horária: ${/^\d+([.,]\d+)?$/.test(v) ? `${v} horas` : v}`;
}

// Título, curso, carga horária e linha decorativa do verso; devolve onde os tópicos começam
function desenharCabecalhoVerso(doc, verso, config) {
  const { width: L } = doc.page;
  const cor = cores(config);

  doc.font('Helvetica-Bold').fontSize(26).fillColor(cor.primaria)
    .text(verso.titulo, 60, 70, { width: L - 120, align: 'center', characterSpacing: 2 });
  let y = doc.y + 4;
  if (verso.curso) {
    doc.font('Helvetica').fontSize(15).fillColor(cor.destaque)
      .text(verso.curso, 60, y, { width: L - 120, align: 'center' });
    y = doc.y + 2;
  }
  if (verso.carga_horaria) {
    doc.font('Helvetica').fontSize(11).fillColor(cor.texto)
      .text(textoCargaHoraria(verso.carga_horaria), 60, y, { width: L - 120, align: 'center' });
    y = doc.y;
  }
  doc.moveTo(L / 2 - 60, y + 14).lineTo(L / 2 + 60, y + 14).lineWidth(1).strokeColor(cor.destaque).stroke();
  return y + 44;
}

// Desenha a página do verso. Se os tópicos não couberem (só acontece na prévia,
// porque a linha vira erro), mostra os que couberem com a fonte mínima, sem criar páginas extras.
function desenharVerso(doc, verso, config) {
  const { width: L, height: A } = doc.page;
  const cor = cores(config);
  desenharBordas(doc, config);
  const yTopo = desenharCabecalhoVerso(doc, verso, config);
  const limite = A - VERSO.base;
  const t = VERSO.fonteMinima;
  const p = planejarVerso(doc, verso.topicos, yTopo) || { tamanho: t, recuo: t * 1.2, lineGap: t * 0.5,
    largura: L - 2 * VERSO.margem - t * 1.2,
    itens: verso.topicos.map((texto, i) => ({ texto, x: VERSO.margem, y: yTopo + i * t * 1.5 }))
      .filter((item) => item.y + t * 1.5 <= limite) };
  doc.font('Helvetica').fontSize(p.tamanho).fillColor(cor.texto);
  p.itens.forEach(({ texto, x, y: yi }) => {
    doc.fillColor(cor.destaque).text('•', x, yi, { lineBreak: false });
    // height corta o que passaria do fim da página em vez de abrir outra
    doc.fillColor(cor.texto).text(texto, x + p.recuo, yi, { width: p.largura, lineGap: p.lineGap, height: limite - yi });
  });
}

function opcoesDocumento(config, titulo) {
  const pagina = config.pagina || {};
  return {
    size: pagina.tamanho || 'A4',
    layout: pagina.orientacao === 'retrato' ? 'portrait' : 'landscape',
    margin: 0,
    info: { Title: titulo },
  };
}

// Confere, num documento descartável do mesmo tamanho, se o verso cabe (só mede os tópicos)
// O resultado só depende do verso e da página, então fica guardado: pessoas do mesmo curso medem uma vez só.
const cacheVersoCabe = new Map();
function versoCabe(verso, config) {
  const chave = JSON.stringify([verso, config.pagina || null]);
  if (!cacheVersoCabe.has(chave)) {
    if (cacheVersoCabe.size > 500) cacheVersoCabe.clear();
    const doc = new PDFDocument(opcoesDocumento(config, ''));
    cacheVersoCabe.set(chave, planejarVerso(doc, verso.topicos, desenharCabecalhoVerso(doc, verso, config)) !== null);
  }
  return cacheVersoCabe.get(chave);
}

function desenhar(doc, textos, config) {
  const { width: L, height: A } = doc.page;
  const { primaria, destaque, texto: corTexto } = cores(config);

  desenharBordas(doc, config);

  let y = 70;
  const logo = carregarLogo(config.logo);
  if (logo) {
    const img = doc.openImage(logo);
    const c = caixaLogo(config, L, img.width / img.height);
    doc.image(img, c.x, c.y, { width: c.w, height: c.h });
    y += c.avanco;
  }

  if (textos.instituicao) {
    doc.font('Helvetica-Bold').fontSize(13).fillColor(primaria)
      .text(textos.instituicao.toUpperCase(), 60, y, { width: L - 120, align: 'center', characterSpacing: 1.5 });
    y = doc.y + 18;
  }

  doc.font('Helvetica-Bold').fontSize(40).fillColor(primaria)
    .text(textos.titulo, 60, y, { width: L - 120, align: 'center', characterSpacing: 4 });
  y = doc.y + 2;
  if (textos.subtitulo) {
    doc.font('Helvetica').fontSize(16).fillColor(destaque)
      .text(textos.subtitulo, 60, y, { width: L - 120, align: 'center', characterSpacing: 2 });
    y = doc.y;
  }

  doc.moveTo(L / 2 - 60, y + 14).lineTo(L / 2 + 60, y + 14).lineWidth(1).strokeColor(destaque).stroke();

  // Corpo + local/data, centralizados na vertical entre o cabeçalho e as assinaturas
  const tamanho = config.tamanho_texto || 15;
  const alturaLinha = tamanho * 1.6;
  doc.fontSize(tamanho).fillColor(corTexto);
  const corpo = quebrarLinhas(doc, textos.texto, L - 180);
  const alturaBloco = corpo.linhas.length * alturaLinha + (textos.local_data ? 40 : 0);
  const topo = y + 30, base = A - 150;
  let yCorpo = Math.max(topo, topo + (base - topo - alturaBloco) / 2);
  desenharLinhasCentralizadas(doc, corpo, L / 2, yCorpo, alturaLinha);

  if (textos.local_data) {
    doc.font('Helvetica').fontSize(12).fillColor(corTexto)
      .text(textos.local_data, 90, yCorpo + corpo.linhas.length * alturaLinha + 24, { width: L - 180, align: 'center' });
  }

  // Assinaturas lado a lado, no rodapé
  const assinaturas = textos.assinaturas;
  if (assinaturas.length) {
    const yLinha = A - 110;
    const larguraCol = (L - 160) / assinaturas.length;
    assinaturas.forEach((a, i) => {
      const cx = 80 + larguraCol * i + larguraCol / 2;
      doc.moveTo(cx - 110, yLinha).lineTo(cx + 110, yLinha).lineWidth(0.8).strokeColor(corTexto).stroke();
      doc.font('Helvetica-Bold').fontSize(11).fillColor(corTexto)
        .text(a.nome, cx - 130, yLinha + 6, { width: 260, align: 'center' });
      if (a.cargo) {
        doc.font('Helvetica').fontSize(10).fillColor('#555555')
          .text(a.cargo, cx - 130, doc.y + 1, { width: 260, align: 'center' });
      }
    });
  }

  if (textos.rodape) {
    doc.font('Helvetica').fontSize(8).fillColor('#777777')
      .text(textos.rodape, 60, A - 50, { width: L - 120, align: 'center', lineBreak: false });
  }
}

function gerarPdf(textos, config) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument(opcoesDocumento(config, `${textos.titulo} - ${textos.nome || ''}`.trim()));
    const partes = [];
    doc.on('data', (c) => partes.push(c));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);
    desenhar(doc, textos, config);
    if (textos.verso) {
      doc.addPage();
      desenharVerso(doc, textos.verso, config);
    }
    doc.end();
  });
}

// "  Excel   Avançado " -> "excel avancado" (mantém a pontuação: C# e C++ são cursos diferentes)
function normalizarNomeCurso(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
}

// Acha o curso cadastrado pelo nome (ignora maiúsculas, acentos e espaços extras).
// Devolve null se não existir ou se não tiver nenhum tópico preenchido.
function acharCurso(cursos, nomeCurso) {
  const alvo = normalizarNomeCurso(nomeCurso);
  if (!alvo) return null;
  // com nomes repetidos, vale o primeiro cadastro que tiver tópicos
  for (const c of cursos || []) {
    if (normalizarNomeCurso(c.nome) !== alvo) continue;
    const topicos = (c.topicos || []).map((t) => String(t).trim()).filter(Boolean);
    if (topicos.length) return { nome: c.nome, topicos };
  }
  return null;
}

// Prepara os textos de uma pessoa. Com { previa: true }, campos vazios aparecem
// como [campo] no lugar de sumir, para a prévia mostrar onde falta informação.
function prepararLinha(linhaBruta, config, { previa = false } = {}) {
  const linha = {};
  for (const [k, v] of Object.entries(linhaBruta || {})) linha[normalizarChave(k)] = String(v ?? '').trim();
  const { campos, avisos, erros } = montarCampos(linha, config);
  const faltando = new Set();
  const p = (t) => preencher(t, campos, faltando, previa);
  const textos = {
    nome: campos.nome,
    instituicao: p(config.instituicao),
    titulo: p(config.titulo || 'CERTIFICADO'),
    subtitulo: p(config.subtitulo),
    texto: p(config.texto),
    local_data: p(config.local_data),
    rodape: p(config.rodape),
    assinaturas: (config.assinaturas || []).map((a) => ({ nome: p(a.nome), cargo: p(a.cargo) })),
  };
  const versoAtivo = config.verso?.ativo === true;
  const tituloVerso = versoAtivo ? p(config.verso.titulo) : ''; // antes da conferência de campos vazios
  if (faltando.size) erros.push(`faltam ${[...faltando].join(', ')}`);
  textos.verso = null;
  if (versoAtivo) {
    const nomeCurso = campos.curso || '';
    const curso = acharCurso(config.cursos, nomeCurso);
    if (!curso) erros.push(`curso "${nomeCurso}" sem conteúdo programático cadastrado`);
    textos.verso = {
      titulo: tituloVerso || 'Conteúdo programático',
      curso: curso ? curso.nome : nomeCurso,
      carga_horaria: campos.carga_horaria || '',
      topicos: curso ? curso.topicos : [`[sem conteúdo programático para "${nomeCurso}"]`],
    };
    if (curso && !versoCabe(textos.verso, config)) erros.push('conteúdo programático não cabe no verso');
  }
  const arquivo = nomeArquivo(preencher(config.arquivo || '{{nome}}', campos, new Set()));
  return { textos, campos, erros, avisos, arquivo };
}

// Processa a lista inteira; chama aoGerar(nomeArquivo, buffer) para cada PDF pronto
async function processarLote(linhas, config, aoGerar) {
  const usados = new Set();
  const resultado = [];
  for (const [i, linha] of linhas.entries()) {
    const { textos, campos, erros, avisos, arquivo } = prepararLinha(linha, config);
    const item = { indice: i, nome: campos.nome || '', erros, avisos, arquivo: null };
    resultado.push(item);
    if (erros.length) continue;
    let nome = arquivo, n = 2;
    while (usados.has(nome)) nome = `${arquivo}-${n++}`;
    usados.add(nome);
    item.arquivo = `${nome}.pdf`;
    if (aoGerar) await aoGerar(item.arquivo, await gerarPdf(textos, config));
  }
  return resultado;
}

module.exports = { acharCurso, textoCargaHoraria, lerCsv, normalizarChave, prepararLinha, processarLote, gerarPdf, caixaLogo };
