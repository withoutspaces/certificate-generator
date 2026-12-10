# Conteúdo programático no verso do certificado

## Intenção
Cada certificado ganha um verso com o conteúdo programático do curso daquela pessoa: uma lista simples de tópicos. O conteúdo é cadastrado uma vez por curso, não por pessoa.

## Objetivos
- PDF com 2 páginas: frente (igual à de hoje) e verso com os tópicos do curso.
- Cursos e tópicos editados na aba "Modelo do certificado" e salvos no `config.json`.
- Funciona igual na interface web e na linha de comando (`npm run gerar`).

## Fora do escopo
- Tópicos com carga horária, subtópicos ou formatação rica.
- Importar cursos de uma planilha (pode vir depois, como "colar lista").

## Abordagens consideradas
- **A. Cursos no `config.json`, editados na aba Modelo** (escolhida): uma fonte só, salvamento automático já existente, nenhum arquivo novo na linha de comando.
- B. Arquivo `cursos.csv` separado: bom para editar no Excel, mas acrescenta arquivo, importação e parâmetro `--cursos`.
- Descartada: tópicos numa coluna do `dados.csv`, porque repetiria a lista em cada pessoa.

## Desenho

**Dados (`config.json`)**
```json
"verso": { "ativo": true, "titulo": "Conteúdo programático" },
"cursos": [
  { "nome": "Excel Avançado", "topicos": ["Tabelas dinâmicas", "PROCV e PROCX", "Macros básicas"] }
]
```
`config.json` sem `verso` ou com `ativo: false` gera só a frente, como hoje.

**Ligação pessoa → curso**: a coluna `curso` da pessoa é comparada com `nome` dos cursos ignorando maiúsculas, acentos e espaços extras.

**Curso sem conteúdo cadastrado** (verso ativo): erro na linha (ponto vermelho, PDF não gerado), mesma regra de um campo `{{...}}` vazio. Isso evita mandar certificados sem verso por engano.

**Layout do verso**: mesma página, bordas e cores da frente. No topo, o título do verso. Abaixo, o nome do curso (e "Carga horária: N horas" se houver `carga_horaria`). Em seguida, os tópicos em lista com marcadores:
- uma coluna até 12 tópicos, duas colunas acima disso;
- se ainda não couber, a fonte diminui até 9 pt; se nem assim couber, erro "conteúdo programático não cabe no verso".

**Interface (aba Modelo)**: nova seção "Conteúdo programático" com:
- caixa "Imprimir conteúdo programático no verso" e campo do título do verso;
- um bloco por curso: nome + área de texto com um tópico por linha + remover;
- botão "Adicionar curso", que sugere os cursos da lista de pessoas ainda sem conteúdo.

**Prévia**: botões "Frente / Verso" junto à navegação de pessoas, para alternar a página mostrada.

## Fica a cargo de quem implementar
- Espaçamentos e tamanhos exatos do verso, desde que sigam o estilo da frente.
- Estrutura interna do código em `lib/certificado.js` e `public/app.js`.
- Atualizar o README com as novas chaves.
