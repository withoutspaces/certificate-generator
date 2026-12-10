# Conteúdo programático no verso: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cada certificado ganha uma segunda página com a lista de tópicos do curso da pessoa, cadastrada por curso no `config.json` e editada na aba Modelo.

**Architecture:** `lib/certificado.js` acha o curso da pessoa, mede se os tópicos cabem e desenha a página 2. CLI e servidor já passam por `prepararLinha`/`gerarPdf`, então não mudam. `public/` ganha a seção de edição e a alternância Frente/Verso na prévia.

**Tech Stack:** Node 26, PDFKit, Express 5, pdf.js no navegador, `node:test` (sem dependência nova).

**Spec:** `docs/superpowers/specs/2026-12-09-conteudo-programatico-verso-design.md`

## Global Constraints

- Chaves do config: `verso: { "ativo": boolean, "titulo": string }` e `cursos: [{ "nome": string, "topicos": string[] }]`.
- Título padrão do verso: `Conteúdo programático`.
- Sem `verso` ou com `verso.ativo !== true`: PDF de 1 página, exatamente como hoje.
- Comparação de curso: ignora maiúsculas, acentos e espaços extras.
- Lista em 1 coluna até 12 tópicos, 2 colunas acima de 12; fonte cai até no mínimo 9 pt.
- Mensagens de erro (entram em `erros`, PDF não gerado):
  - `curso "<curso>" sem conteúdo programático cadastrado`
  - `conteúdo programático não cabe no verso`
- Nenhuma dependência nova.

## Review Focus

1. Pessoa com a coluna `curso` vazia e verso ativo: deve dar o erro de curso sem conteúdo (com `""`), não travar.
2. Curso cadastrado com `topicos` vazio ou só com linhas em branco: conta como sem conteúdo.
3. Tópico muito longo (maior que a largura da coluna): quebra em várias linhas dentro da coluna, e a medição de "cabe" considera essas linhas.
4. Orientação retrato: o verso usa o tamanho/orientação da frente e a medição usa as dimensões reais da página.
5. Prévia de pessoa sem curso cadastrado: o verso aparece com o aviso `[sem conteúdo programático para "<curso>"]` em vez de falhar.

---

### Task 1: Achar o curso e preparar os textos do verso

**Files:**
- Modify: `lib/certificado.js` (`prepararLinha` e nova função `acharCurso`)
- Modify: `package.json` (script `"test": "node --test"`)
- Create: `test/verso.test.js`

**Interfaces:**
- Produces: `acharCurso(cursos: Array<{nome, topicos}>, nomeCurso: string) -> {nome, topicos} | null`, exportada. Devolve `null` se não achar ou se não houver nenhum tópico não vazio; `topicos` volta já sem linhas em branco e com `trim`.
- Produces: `prepararLinha(...).textos.verso` = `null` quando o verso está desligado; senão `{ titulo: string, curso: string, carga_horaria: string, topicos: string[] }`. `curso` é o `nome` cadastrado (ou o valor da coluna, na prévia sem cadastro).

- [ ] **Step 1: Escrever os testes que falham** em `test/verso.test.js`:

```js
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
```

- [ ] **Step 2: Rodar e ver falhar** — `npm test`. Esperado: FAIL (`acharCurso is not a function`).

- [ ] **Step 3: Implementar** `acharCurso` (compara `normalizarChave` dos dois nomes; reaproveita a função existente) e montar `textos.verso` em `prepararLinha`. O título do verso passa por `p()` como os outros textos; `config.verso.titulo` vazio usa o padrão. Na prévia o erro também é registrado (a lista de mensagens da página mostra), mas `topicos` recebe o aviso.

- [ ] **Step 4: Rodar e ver passar** — `npm test`. Esperado: 6 testes PASS.

- [ ] **Step 5: Commit** — `git add lib/certificado.js package.json test/ && git commit -m "Verso: achar curso e preparar tópicos"`

---

### Task 2: Desenhar o verso e checar se cabe

**Files:**
- Modify: `lib/certificado.js` (novas `planejarVerso`, `desenharVerso`; `gerarPdf`; `prepararLinha`)
- Modify: `test/verso.test.js`

**Interfaces:**
- Consumes: `textos.verso` da Task 1.
- Produces: `planejarVerso(doc: PDFDocument, verso, config) -> { colunas: 1|2, tamanho: number, linhas: ... } | null` — `null` quando não cabe. Usada por `desenharVerso` e por `prepararLinha` (com um `PDFDocument` só para medir, mesmo tamanho/orientação de `gerarPdf`; extraia a criação das opções do documento numa função comum).
- Produces: `gerarPdf` adiciona `doc.addPage()` + `desenharVerso` quando `textos.verso` não é `null`.

Layout (valores para o implementador): mesmas duas bordas da frente (extraia o desenho das bordas numa função usada pelas duas páginas). Título do verso em Helvetica-Bold 26 pt na cor primária, centralizado, a partir de y=70; nome do curso em Helvetica 15 pt na cor de destaque; se houver `carga_horaria`, linha `Carga horária: N horas` em 11 pt cor do texto; linha decorativa como a da frente. Tópicos começam 30 pt abaixo, área útil de x=80 a L-80 e até A-70; marcador `•` antes de cada tópico; tamanho inicial 13 pt, entrelinha 1,5×; com 2 colunas, 30 pt entre colunas, preenchendo a primeira coluna de cima para baixo antes da segunda. Se não couber, reduz 1 pt por vez até 9 pt; se ainda não couber, devolve `null`.

- [ ] **Step 1: Adicionar os testes que falham:**

```js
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
```

- [ ] **Step 2: Rodar e ver falhar** — `npm test`. Esperado: FAIL no teste de 2 páginas e no de lista grande.

- [ ] **Step 3: Implementar** `planejarVerso`, `desenharVerso` e a chamada em `gerarPdf`/`prepararLinha` conforme a interface e o layout acima. A medição de um tópico usa `doc.heightOfString(texto, { width })` com a largura da coluna menos o recuo do marcador.

- [ ] **Step 4: Rodar e ver passar** — `npm test`. Esperado: todos PASS.

- [ ] **Step 5: Conferir visualmente** — acrescentar ao `config.json` `verso: { ativo: true }` e `cursos` para os 3 cursos do `dados.csv` (Excel Avançado com 15 tópicos, para mostrar 2 colunas), rodar `npm run gerar` e abrir um PDF de `saida/` convertendo a página 2 em imagem (`pdftoppm -f 2 -l 2 -png`) para olhar. Esperado: `3 de 3 PDF(s) gerado(s)` e o verso legível, dentro das bordas.

- [ ] **Step 6: Commit** — `git add lib/certificado.js test/ config.json && git commit -m "Verso: desenhar conteúdo programático"`

---

### Task 3: Edição na aba Modelo e prévia Frente/Verso

**Files:**
- Modify: `public/index.html` (novo `<fieldset>` "Conteúdo programático" depois de "Valores iguais para todos"; botões Frente/Verso em `.navegar`)
- Modify: `public/app.js` (`preencherFormulario`, `form` input handler, nova `desenharCursos`, `desenharPrevia`)
- Modify: `public/estilo.css` (só o necessário para os blocos de curso e os botões)
- Modify: `README.md` (linhas `verso` e `cursos` na tabela do modelo, e uma frase na seção da interface)

**Interfaces:**
- Consumes: formato `verso`/`cursos` das Global Constraints; o servidor não muda.

Comportamento:
- Caixa `name="verso_ativo"` (checkbox) e campo `name="verso_titulo"` tratados no handler `input` do form, gravando em `estado.config.verso`.
- `desenharCursos()`: um bloco por curso com input do nome, `<textarea>` (um tópico por linha; guarda `topicos` como `value.split('\n')`, sem filtrar, para não apagar a linha que a pessoa está digitando — o servidor já ignora as vazias) e botão remover com `confirm` se houver tópicos. Cada mudança chama `configMudou()`.
- "Adicionar curso": cria um bloco com o primeiro valor de `curso` da lista de pessoas que `acharCurso` do lado do navegador não encontra (mesma regra: comparar com `normalizarChave`); se todos têm, cria em branco. Foca o nome.
- Prévia: botões `Frente`/`Verso` com `aria-pressed`; variável `paginaPrevia` (1 ou 2) usada em `desenharPrevia` no lugar do `getPage(1)`. Se o PDF atual tiver 1 página, o botão Verso fica desabilitado e a prévia volta para a frente.

- [ ] **Step 1: Implementar** HTML, JS e CSS conforme acima, e o README.

- [ ] **Step 2: Rodar os testes** — `npm test`. Esperado: todos PASS (nada da lib mudou).

- [ ] **Step 3: Verificar no app** — `npm start` e, pela página: ligar o verso, editar tópicos de um curso, ver a prévia do verso mudar; renomear o curso para não bater com a lista e ver o ponto vermelho com a mensagem de erro; desligar o verso e ver o botão Verso desabilitado; recarregar a página e conferir que tudo foi salvo no `config.json`. Se não houver navegador disponível, conferir via `curl -s -X POST localhost:3000/api/previa -H 'Content-Type: application/json' -d @<arquivo com linha+config>` e contar as páginas.

- [ ] **Step 4: Commit** — `git add public/ README.md && git commit -m "Verso: edição de cursos e prévia frente/verso"`
