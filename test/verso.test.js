const test = require('node:test');
const assert = require('node:assert');
const { acharCurso, prepararLinha } = require('../lib/certificado');

const cursos = [{ nome: 'Excel Avançado', topicos: ['Tabelas dinâmicas', '  ', ' PROCV '] }];
const config = { texto: '{{nome}}', verso: { ativo: true }, cursos };

test('acharCurso ignora maiúsculas, acentos e espaços', () => {
  assert.deepStrictEqual(acharCurso(cursos, '  excel   avancado '), { nome: 'Excel Avançado', topicos: ['Tabelas dinâmicas', 'PROCV'] });
});
test('acharCurso: inexistente ou sem tópicos vira null', () => {
  assert.strictEqual(acharCurso(cursos, 'Word'), null);
  assert.strictEqual(acharCurso([{ nome: 'Word', topicos: [' ', ''] }], 'Word'), null);
});
test('verso desligado: textos.verso é null e não há erro', () => {
  const r = prepararLinha({ nome: 'Ana', curso: 'Word' }, { texto: '{{nome}}' });
  assert.strictEqual(r.textos.verso, null);
  assert.deepStrictEqual(r.erros, []);
});
test('verso ativo com curso cadastrado', () => {
  const r = prepararLinha({ nome: 'Ana', curso: 'excel avançado', carga_horaria: '40' }, config);
  assert.deepStrictEqual(r.textos.verso, { titulo: 'Conteúdo programático', curso: 'Excel Avançado', carga_horaria: '40', topicos: ['Tabelas dinâmicas', 'PROCV'] });
  assert.deepStrictEqual(r.erros, []);
});
test('verso ativo com curso sem cadastro gera erro', () => {
  assert.deepStrictEqual(prepararLinha({ nome: 'Ana', curso: 'Word' }, config).erros, ['curso "Word" sem conteúdo programático cadastrado']);
  assert.deepStrictEqual(prepararLinha({ nome: 'Ana', curso: '' }, config).erros, ['curso "" sem conteúdo programático cadastrado']);
});
test('prévia de curso sem cadastro mostra aviso no lugar dos tópicos', () => {
  const r = prepararLinha({ nome: 'Ana', curso: 'Word' }, config, { previa: true });
  assert.deepStrictEqual(r.textos.verso.topicos, ['[sem conteúdo programático para "Word"]']);
});
