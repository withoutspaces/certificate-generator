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

const { gerarPdf } = require('../lib/certificado');
const paginas = (buf) => (buf.toString('latin1').match(/\/Type \/Page\b/g) || []).length;
const topicos = (n, texto = 'Tópico') => Array.from({ length: n }, (_, i) => `${texto} ${i + 1}`);

test('PDF com verso tem 2 páginas; sem verso, 1', async () => {
  const com = prepararLinha({ nome: 'Ana', curso: 'Excel Avançado' }, config);
  assert.strictEqual(paginas(await gerarPdf(com.textos, config)), 2);
  const sem = prepararLinha({ nome: 'Ana' }, { texto: '{{nome}}' });
  assert.strictEqual(paginas(await gerarPdf(sem.textos, { texto: '{{nome}}' })), 1);
});
test('40 tópicos curtos cabem (2 colunas), em paisagem e retrato', () => {
  for (const orientacao of ['paisagem', 'retrato']) {
    const c = { ...config, pagina: { orientacao }, cursos: [{ nome: 'X', topicos: topicos(40) }] };
    assert.deepStrictEqual(prepararLinha({ nome: 'Ana', curso: 'X' }, c).erros, [], orientacao);
  }
});
test('lista grande demais gera erro', () => {
  const c = { ...config, cursos: [{ nome: 'X', topicos: topicos(200) }] };
  assert.deepStrictEqual(prepararLinha({ nome: 'Ana', curso: 'X' }, c).erros, ['conteúdo programático não cabe no verso']);
});
test('tópico longo quebra linha e conta na medição', () => {
  const longo = 'palavra '.repeat(60).trim();
  const c = { ...config, cursos: [{ nome: 'X', topicos: [...topicos(10), longo, longo, longo, longo] }] };
  const r = prepararLinha({ nome: 'Ana', curso: 'X' }, c);
  assert.deepStrictEqual(r.erros, []);
});

test('prévia de lista que não cabe continua com 2 páginas', async () => {
  const c = { ...config, cursos: [{ nome: 'X', topicos: topicos(200) }] };
  const r = prepararLinha({ nome: 'Ana', curso: 'X' }, c, { previa: true });
  assert.strictEqual(paginas(await gerarPdf(r.textos, c)), 2);
});
test('campo vazio no título do verso vira erro', () => {
  const c = { ...config, verso: { ativo: true, titulo: 'Conteúdo {{turma}}' } };
  assert.deepStrictEqual(prepararLinha({ nome: 'Ana', curso: 'Excel Avançado' }, c).erros, ['faltam turma']);
});
test('acharCurso diferencia nomes que só mudam na pontuação', () => {
  const lista = [{ nome: 'C++', topicos: ['ponteiros'] }, { nome: 'C#', topicos: ['LINQ'] }];
  assert.deepStrictEqual(acharCurso(lista, 'c#').topicos, ['LINQ']);
  assert.strictEqual(acharCurso(lista, 'C'), null);
});
test('curso sem nome não se liga a pessoa sem curso', () => {
  assert.strictEqual(acharCurso([{ nome: '', topicos: ['a'] }], ''), null);
});

test('acharCurso: com nome repetido, usa o cadastro que tem tópicos', () => {
  const lista = [{ nome: 'Excel Avançado', topicos: [''] }, { nome: 'excel avançado', topicos: ['PROCV'] }];
  assert.deepStrictEqual(acharCurso(lista, 'Excel Avançado'), { nome: 'excel avançado', topicos: ['PROCV'] });
});
test('carga horária só ganha "horas" quando é só número', () => {
  const { textoCargaHoraria } = require('../lib/certificado');
  assert.strictEqual(textoCargaHoraria('40'), 'Carga horária: 40 horas');
  assert.strictEqual(textoCargaHoraria('7,5'), 'Carga horária: 7,5 horas');
  assert.strictEqual(textoCargaHoraria('40h'), 'Carga horária: 40h');
  assert.strictEqual(textoCargaHoraria('40 horas'), 'Carga horária: 40 horas');
});
