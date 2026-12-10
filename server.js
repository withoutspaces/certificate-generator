#!/usr/bin/env node
// Interface web do gerador. Uso: npm start  (abre em http://localhost:3000)

const fs = require('fs');
const path = require('path');
const express = require('express');
const JSZip = require('jszip');
const { lerCsv, prepararLinha, processarLote, gerarPdf } = require('./lib/certificado');

const PORTA = Number(process.env.PORT) || 3000;
// Só aceita conexões desta máquina; use HOST=0.0.0.0 para abrir na rede
const HOST = process.env.HOST || '127.0.0.1';
const ARQ_CONFIG = path.join(__dirname, 'config.json');
const ARQ_DADOS = path.join(__dirname, 'dados.csv');

const app = express();
app.use(express.json({ limit: '25mb' }));
app.use(express.text({ type: 'text/*', limit: '25mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/pdfjs', express.static(path.join(__dirname, 'node_modules/pdfjs-dist/build')));

// Logo salvo como caminho vira data URL, para a página conseguir mostrá-lo
function lerConfig() {
  const config = JSON.parse(fs.readFileSync(ARQ_CONFIG, 'utf8'));
  if (config.logo && !config.logo.startsWith('data:')) {
    const arq = path.resolve(__dirname, config.logo);
    const ext = path.extname(arq).slice(1).toLowerCase().replace('jpg', 'jpeg');
    config.logo = fs.existsSync(arq) ? `data:image/${ext};base64,${fs.readFileSync(arq).toString('base64')}` : '';
  }
  return config;
}

function validarConfig(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Modelo inválido.');
  return config;
}

const tratar = (fn) => async (req, res) => {
  try { await fn(req, res); }
  catch (e) { res.status(400).json({ erro: e.message }); }
};

app.get('/api/config', tratar((req, res) => res.json(lerConfig())));

app.put('/api/config', tratar((req, res) => {
  const config = validarConfig(req.body);
  fs.writeFileSync(ARQ_CONFIG, JSON.stringify(config, null, 2) + '\n');
  res.json({ ok: true });
}));

// Lista inicial: o dados.csv da pasta, se existir
app.get('/api/dados', tratar((req, res) => {
  res.json(fs.existsSync(ARQ_DADOS) ? lerCsv(fs.readFileSync(ARQ_DADOS, 'utf8')) : []);
}));

// Salva a lista editada na página de volta no dados.csv (com ";" e BOM, para abrir certo no Excel)
app.put('/api/dados', tratar((req, res) => {
  const { colunas, linhas } = req.body;
  if (!Array.isArray(colunas) || !Array.isArray(linhas)) throw new Error('Lista inválida.');
  const cel = (v) => {
    const t = String(v ?? '');
    return /[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const csv = [colunas, ...linhas.map((l) => colunas.map((c) => l[c]))]
    .map((l) => l.map(cel).join(';')).join('\r\n');
  fs.writeFileSync(ARQ_DADOS, '\uFEFF' + csv + '\r\n');
  res.json({ ok: true });
}));

// Converte um CSV enviado em linhas
app.post('/api/csv', tratar((req, res) => {
  if (typeof req.body !== 'string' || !req.body.trim()) throw new Error('O arquivo está vazio.');
  res.json(lerCsv(req.body));
}));

// Confere todas as linhas sem gerar PDFs
app.post('/api/validar', tratar(async (req, res) => {
  const { linhas = [], config } = req.body;
  res.json(await processarLote(linhas, validarConfig(config)));
}));

// Prévia de uma pessoa: campos vazios aparecem como [campo]
app.post('/api/previa', tratar(async (req, res) => {
  const { linha = {}, config } = req.body;
  const { textos } = prepararLinha(linha, validarConfig(config), { previa: true });
  res.type('application/pdf').send(await gerarPdf(textos, config));
}));

// Gera todos e devolve um .zip
app.post('/api/gerar', tratar(async (req, res) => {
  const { linhas = [], config } = req.body;
  const zip = new JSZip();
  const resultado = await processarLote(linhas, validarConfig(config), (nome, pdf) => zip.file(nome, pdf));
  const gerados = resultado.filter((r) => r.arquivo).length;
  if (!gerados) throw new Error('Nenhum PDF pôde ser gerado. Corrija as linhas marcadas.');
  const conteudo = await zip.generateAsync({ type: 'nodebuffer' });
  res.set({
    'Content-Type': 'application/zip',
    'Content-Disposition': 'attachment; filename="certificados.zip"',
    'X-Gerados': String(gerados),
  }).send(conteudo);
}));

app.listen(PORTA, HOST, () => console.log(`Gerador de certificados em http://localhost:${PORTA}`));
