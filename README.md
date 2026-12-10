# Gerador de certificados em PDF (em lote)

Lê uma lista de pessoas em CSV e gera um PDF para cada linha.

## Interface web

```bash
npm install          # só na primeira vez
npm start            # abre em http://localhost:3000
```

- **Pessoas**: importe um CSV (botão ou arrastando o arquivo), edite as células, adicione pessoas ou colunas.
  O ponto ao lado de cada linha mostra a situação: verde pronto, amarelo com aviso, vermelho não será gerado.
- **Modelo do certificado**: textos, logo, assinaturas, valores fixos, cores e nome dos arquivos.
  Clique num campo `{{...}}` para inseri-lo no texto.
- **Conteúdo programático** (na aba do modelo): ligue "Imprimir o conteúdo programático no verso" e cadastre
  cada curso com um tópico por linha. O curso de cada pessoa vem da coluna `curso`. Os botões **Frente / Verso**
  acima da prévia alternam a página mostrada.
- A prévia à direita mostra o certificado da pessoa selecionada e muda enquanto você digita.
  Campos vazios aparecem como `[campo]`.
- **Gerar PDFs** baixa um `certificados.zip` com todos.
- Tudo é salvo automaticamente em `dados.csv` e `config.json`, os mesmos arquivos que a linha de comando usa.
- O servidor só aceita conexões deste computador. Para abrir na rede: `HOST=0.0.0.0 npm start`.

## Linha de comando

```bash
npm run gerar        # usa dados.csv + config.json e salva em saida/
```

Com outros arquivos:

```bash
node gerar.js turma-b.csv --config outro-modelo.json --saida certificados-turma-b
```

## A lista (`dados.csv`)

Pode ser editada no Excel/Google Sheets e salva como CSV (`;` ou `,`, detecta sozinho).

```
nome;cpf;curso;carga_horaria;data_inicio;data_fim
Ana Beatriz Conceição;529.982.247-25;Excel Avançado;40;03/02/2026;28/02/2026
```

- **Qualquer coluna vira um campo** que pode ser usado no texto como `{{nome_da_coluna}}`.
  Títulos de coluna são normalizados: `Carga Horária` → `{{carga_horaria}}`.
- **CPF**: aceita com ou sem pontuação, sempre sai como `000.000.000-00`. CPF inválido gera aviso (o PDF é gerado mesmo assim).
- **Datas**: colunas cujo nome começa com `data` aceitam `dd/mm/aaaa` ou `aaaa-mm-dd`,
  saem como `dd/mm/aaaa`, e também ganham a versão por extenso: `{{data_inicio_extenso}}` → `3 de fevereiro de 2026`.
- `{{data_emissao}}` / `{{data_emissao_extenso}}` usam a data de hoje, a menos que exista uma coluna `data_emissao`.
- Se o texto usa um campo que está vazio numa linha, aquele PDF **não** é gerado e o problema é listado no final.

## O modelo (`config.json`)

| Chave | O que faz |
|---|---|
| `instituicao`, `titulo`, `subtitulo` | Cabeçalho do certificado |
| `texto` | Corpo. Use `{{campo}}` para dados e `**trecho**` para negrito |
| `local_data` | Linha de local e data, ex.: `{{cidade}}, {{data_emissao_extenso}}.` |
| `assinaturas` | Lista de `{ "nome", "cargo" }` (1, 2 ou 3 lado a lado; aceitam `{{campo}}`) |
| `rodape` | Texto pequeno no fim da página (ex.: código de validação) |
| `campos` | Valores fixos para todos (ex.: `cidade`). Uma coluna do CSV com o mesmo nome tem prioridade |
| `arquivo` | Nome do PDF, ex.: `certificado-{{nome}}` |
| `logo` | Caminho de uma imagem PNG/JPG (relativo ao config) |
| `logo_tamanho` | Altura do logo em pontos, de 30 a 150 (padrão 60) |
| `logo_posicao` | `centro` (padrão), `esquerda` ou `direita`; o texto sempre começa abaixo do logo |
| `pagina` | `tamanho` (`A4`, `LETTER`…) e `orientacao` (`paisagem` ou `retrato`) |
| `tamanho_texto` | Tamanho da fonte do corpo |
| `cores` | `primaria`, `destaque`, `texto` em hexadecimal |
| `verso` | `{ "ativo": true, "titulo": "Conteúdo programático" }` liga a segunda página com os tópicos do curso |
| `cursos` | Lista de `{ "nome", "topicos": [...] }`. O nome é comparado com a coluna `curso` sem diferenciar maiúsculas, acentos e espaços |

Com o verso ligado, a pessoa cujo curso não tem tópicos cadastrados **não** tem o PDF gerado (aparece o erro).
Até 12 tópicos saem em uma coluna; acima disso, em duas. A letra diminui até 9 pt para caber; se nem assim couber, o PDF não é gerado.

Para ter modelos diferentes (certificado, declaração…), crie outro `.json` e use `--config`.
