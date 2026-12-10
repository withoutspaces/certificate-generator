#!/usr/bin/env node
// Gera um certificado em PDF para cada linha de um arquivo CSV.
// Uso: node gerar.js [dados.csv] [--config config.json] [--saida saida]

const fs = require('fs');
const path = require('path');
const { lerCsv, processarLote } = require('./lib/certificado');

function lerArgs(argv) {
  const args = { csv: 'dados.csv', config: 'config.json', saida: 'saida' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--config') args.config = argv[++i];
    else if (a === '--saida') args.saida = argv[++i];
    else if (a === '-h' || a === '--help') args.ajuda = true;
    else args.csv = a;
  }
  return args;
}

async function main() {
  const args = lerArgs(process.argv.slice(2));
  if (args.ajuda) {
    console.log('Uso: node gerar.js [dados.csv] [--config config.json] [--saida pasta]');
    return;
  }
  for (const arq of [args.csv, args.config]) {
    if (!fs.existsSync(arq)) { console.error(`Arquivo não encontrado: ${arq}`); process.exit(1); }
  }

  const config = JSON.parse(fs.readFileSync(args.config, 'utf8'));
  if (config.logo && !config.logo.startsWith('data:')) {
    config.logo = path.resolve(path.dirname(args.config), config.logo);
  }
  const linhas = lerCsv(fs.readFileSync(args.csv, 'utf8'));
  fs.mkdirSync(args.saida, { recursive: true });

  const resultado = await processarLote(linhas, config, (nome, pdf) => {
    fs.writeFileSync(path.join(args.saida, nome), pdf);
  });

  const ok = resultado.filter((r) => r.arquivo).length;
  console.log(`${ok} de ${linhas.length} PDF(s) gerado(s) em ${path.resolve(args.saida)}`);

  const problemas = [];
  for (const r of resultado) {
    const quem = `linha ${r.indice + 2} (${r.nome || 'sem nome'})`; // +1 cabeçalho, +1 base 1
    if (r.erros.length) problemas.push(`${quem}: ${r.erros.join('; ')} — PDF não gerado`);
    r.avisos.forEach((a) => problemas.push(`${quem}: aviso — ${a}`));
  }
  if (problemas.length) {
    console.log('\nAtenção:');
    problemas.forEach((m) => console.log(`  - ${m}`));
    if (ok < linhas.length) process.exitCode = 1;
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
