# Spike 5.1 — gramática C# via `registerDynamicLanguage`

**Veredito: APROVADO.** O gate do Eixo 5 (ADR 0002 §2) está satisfeito — a decisão de cobrir novas
linguagens por gramática dinâmica se sustenta na prática, e o item 5.2 (extrator C#) está liberado.

- Data: 2026-07-26
- Decisão de referência: `.par/adr/0002-multi-language-via-dynamic-grammars.md`
- Item de roadmap: `.par/architecture/roadmap.md`, Eixo 5, item 5.1
- Código do spike: `.par/workflows/spike-csharp-grammar/` — descartável e gitignored, como o ADR exige
- Corpus: `par-stream-poc` (projeto C# real), 33 arquivos, 1703 linhas

## O que foi provado

O ADR exige três provas. Nenhuma delas aceita "a chamada não lançou exceção" como evidência, então
cada uma foi instrumentada com um critério observável.

| Prova | Critério | Resultado |
|---|---|---|
| 1 — a gramática carrega | `registerDynamicLanguage` aceita o registro e o parser responde | `symbol=tree_sitter_c_sharp`, `ext=cs`, `root.kind()=compilation_unit` |
| 2 — `.cs` real parseia | **zero nós `ERROR`/`MISSING`** na árvore inteira | 33 arquivos, 17.369 nós, zero |
| 3 — match estrutural correto | gabarito conferido à mão, com controle negativo | 4/4 positivos e 4/4 negativos exatos |

A prova 2 é mais dura do que "não lançou": tree-sitter se recupera de sintaxe inválida **inserindo**
nós `ERROR` na árvore, então um parse errado passa silenciosamente por um `try/catch`. Varrer a
árvore atrás desses nós é o que transforma o teste em evidência.

## A consulta estrutural e seu gabarito

A consulta escolhida foi **`catch` com corpo vazio** — uma regra `error/` real, do conjunto das 43
agnósticas. O gabarito foi montado lendo o fonte, não gerado pela própria ferramenta:

| Arquivo:linha | Corpo | Esperado |
|---|---|---|
| `Program.cs:55` | `{ }` | vazio |
| `Program.cs:113` | `{ /* overlay still writing, skip */ }` | vazio |
| `Program.cs:134` | `{ }` | vazio |
| `BatchAccumulator.cs:84` | `{ /* ignore */ }` | vazio |
| `Program.cs:135` | `LogError(...)` | **não** vazio |
| `StreamCaptureService.cs:54` | 3 statements | **não** vazio |
| `StreamCaptureService.cs:72` | 2 statements | **não** vazio |
| `BatchAccumulator.cs:51` | 5 statements | **não** vazio |

A consulta acertou os oito. O controle negativo importa tanto quanto o positivo: uma implementação
que devolvesse "todo `catch` é vazio" passaria na metade de cima da tabela e falharia na de baixo.

## O achado que vale além do gate

Dois dos quatro `catch` vazios têm **só um comentário** no corpo. A varredura por regex de linha
(`/catch\s*(\([^)]*\))?\s*\{\s*\}/`) encontra 2 dos 4 — perde `Program.cs:113` e
`BatchAccumulator.cs:84`. É o defeito **D3** do roadmap ("regras estruturais implementadas por
varredura de linha") reproduzido em código real de terceiro: 50% de falso-negativo num caso que a
árvore resolve exatamente.

Isso reforça o Eixo 4 muito além do C# — o mesmo erro está hoje nas regras de TS.

## Fatos operacionais para o item 5.2

- **A gramática vem pronta.** `@ast-grep/lang-csharp@0.0.6` é publicada pelo mesmo autor do
  `@ast-grep/napi` (`herringtondarkholme`) e o pacote **é** o objeto de registro: exporta
  `libraryPath`, `extensions`, `languageSymbol` e `expandoChar` no formato que a API pede.
- **Prebuilds cobrem 5 plataformas** — Linux X64/ARM64, macOS X64/ARM64, Windows X64. O trade-off
  "binário nativo por plataforma" do ADR fica limitado a alvos fora dessa matriz.
- **`registerDynamicLanguage` é global e único por processo** — o `.d.ts` diz *"should be called
  exactly once in the program"*. O registro precisa acontecer no bootstrap do CLI, não sob demanda
  por regra ou por arquivo.
- **`expandoChar` é `µ` em C#**, não `$` — porque `$` já é interpolação de string na linguagem. Quem
  escrever pattern precisa saber disso; patterns com `$$$ARGS` funcionaram normalmente no spike.

## Não coberto por este spike

Fora de escopo por definição — o gate provava viabilidade, não implementação:

- degradação graciosa quando o registro falha ("linguagem não suportada" em vez de derrubar o run),
  que é comportamento de produção do item 5.2;
- desempenho do parse em repositório grande;
- as outras 42 regras agnósticas — só o caso `catch` vazio foi exercitado.
