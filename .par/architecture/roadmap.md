# Roadmap de evolução — par-lint-cli

> Documento interno versionado. Consolidado em 2026-07-01 a partir de exploração do código com
> evidência arquivo:linha; **revisado em 2026-07-26** com auditoria do estado real (Eixos 0, 4 e 5
> novos); **atualizado em 2026-07-27** com o estado das entregas do Eixo 4 (fases 1–3 e as duas
> dívidas estruturais pagas). Cada item vira uma tarefa própria com intake/gate de roteamento antes
> de executar — nada aqui autoriza execução direta.

## Estado atual (baseline verificado em 2026-07-27)

- **207 regras**: 148 TS (`src/rules/definitions/`, 24 categorias) + 59 YAML (`rules/yaml/`, 18 categorias)
- **Engine**: 5 modos YAML (`regex`, `metric`, `ast-grep`, `file-presence`, `related-file` —
  `src/engine/yaml-loader.ts:61`), guard condicional intra-arquivo (`guard_contains`), cache por
  arquivo, baseline, suppression inline, state new/persistent, profiling por regra
- **claude-context**: JSON com scan summary + issues (snippet 5 linhas, fix, confidence),
  agrupamento por file+rule, corte por `--max-issues` (default 10, `src/cli/commands/review.ts:38`)
  e `--max-tokens`, ordenado por severidade e `fix_complexity`
- **Fact store** (Eixo 4, fases 1–2 entregues): `src/facts/` com cinco tabelas (`functions`, `params`,
  `classes`, `fields`, `refs`), `FactQuery` indexada, cache por `content_hash`, contrato `FactRule`
  com abstenções. Extrator TS dividido em cinco camadas sob `src/facts/typescript/`
- **Suíte**: `npx vitest run` → **179 suites / 872 testes (2 skipped), verdes, ~14s**
- **Self-scan**: `typecheck` em 0, self-scan `--severity error` em **0 issues** (53 arquivos)
- **Régua interna** (achados do par-lint sobre o próprio repo, severidade cheia): **371** contra
  baseline **341** — o delta está explicado e classificado no `.par/features/fact-store/README.md`,
  e três dos itens são defeitos das próprias regras (ver D8), não do código analisado
- **Release**: repo público, CI verde (`.github/workflows/par-lint.yml`)

### Distribuição das 148 regras TS por categoria

| Categoria | Qtd | Categoria | Qtd | Categoria | Qtd |
|---|---|---|---|---|---|
| arch | 13 | component | 12 | domain | 12 |
| naming | 11 | perf | 10 | fp | 9 |
| duplication | 8 | ionic | 7 | responsive | 7 |
| hygiene | 6 | scss | 6 | template | 6 |
| rxjs | 5 | signals | 5 | state | 5 |
| a11y | 4 | imports | 4 | test | 4 |
| ux | 4 | typescript | 3 | error | 2 |
| routing | 2 | security | 2 | i18n | 1 |

---

## Defeitos estruturais verificados (base dos Eixos 0 e 4)

Os cinco achados abaixo foram confirmados no código em 2026-07-26. Eles são o motivo pelo qual o
Eixo 4 existe — não são bugs isolados, são consequências de uma mesma inversão arquitetural.

### D1 — `confidence` é constante, não medida

`src/engine/finding.ts:40-41` fixa `confidence: 1.0` e `confidence_band: 'confident_positive'` para
**toda e qualquer regra**. Nenhuma das 148 regras programáticas sobrescreve o valor.

Consequência: uma heurística por regex sai carimbada com a mesma certeza de uma contagem
aritmética. O campo existe justamente para o consumidor calibrar confiança, e hoje ele não carrega
informação — pior que ausente, porque induz confiança indevida.

### D2 — A infraestrutura AST existe e está ociosa

`src/adapters/ast-grep.ts` já entrega, hoje, em produção:

| Peça | Linha | O que faz |
|---|---|---|
| `rootCache` (LRU 64) | `:18` | AST parseada, cacheada por arquivo |
| `getRoot` | `:39-46` | parse memoizado por caminho |
| `clearAstCache` | `:48` | invalidação, já ligada ao runner (`src/engine/runner.ts:7`) |
| `findPattern` / `countPattern` | `:67` / `:93` | consulta estrutural sobre a AST |
| `readSource` | `:102` | leitura crua do arquivo (string) |

Uso real medido:

- **2 de 148** regras TS chamam `findPattern`/`countPattern`
- **120 de 148** importam o adapter apenas para usar `readSource` — e depois fazem `split('\n')` + regex
- **0 de 59** regras YAML usam o modo `ast-grep`, embora o modo exista no engine

O item 2.1 (memoização de read+parse, commit `8debe99`) foi entregue e nunca foi adotado pelas
regras. O gargalo não é falta de infraestrutura — é que o contrato de regra não pede fatos, pede
o arquivo cru.

### D3 — Regras estruturais implementadas por varredura de linha

`src/rules/definitions/domain/feature-envy.ts` é o caso representativo: cinco expressões regulares
(`:5-10`), contagem manual de chaves para inferir escopo (`:96-104`) e iteração linha a linha.

Falha estrutural: `METHOD_RE` (`:10`) casa `(\w+)\s*\(([^)]*)\)`, e `[^)]*` não cruza quebra de
linha. Assinatura de método quebrada em múltiplas linhas — o formato que qualquer formatter produz —
fica invisível para a regra. O próprio `evidence_trail` da regra já declara `tool: 'regex'` (`:63`).

### D4 — Calibração vive dentro do código da regra

Na mesma regra: `SKIP_OBJECTS` (`:6`) com 29 identificadores ignorados — entre eles `rule`,
`finding`, `config`, `options`, `store`, `router` — e `SKIP_FILE_RE` (`:7`) excluindo
`cli/commands/` e `cli/formatters/`.

São exceções de calibração hardcoded, não configuráveis, e algumas isentam o próprio código do
projeto da análise. Um projeto consumidor com um serviço chamado `config` nunca recebe o achado.

### D5 — Ausência de abstenção

Não existe caminho para uma regra declarar "não consegui analisar". `findings: []` significa
simultaneamente "analisei e está limpo" e "não avaliei". O consumidor não tem como distinguir,
e a diferença é decisiva quando o output alimenta uma decisão automatizada.

### D6 — Packaging quebrado

`@ast-grep/napi` está declarado em `devDependencies` e marcado como `external` em
`tsup.config.ts:12`. O bundle publicado importa, em runtime, um pacote que não é dependência
declarada — uma instalação limpa falha no primeiro import.

### D7 — Nenhum gate de qualidade fecha

Verificado durante a construção do Eixo 0, com quatro sítios independentes: `npm run typecheck`
acusa 70 erros `TS` pré-existentes; `npm run lint` não executa porque `eslint` não está em
`devDependencies` (só o script existe, `package.json:22`); o workflow `.github/workflows/par-lint.yml`
roda `npm ci`, `npm run build` e o self-scan, mas **nenhum teste**; e o script `par-lint`
(`package.json:23`) aponta para `dist/cli/index.js`, caminho que o build não produz.

O efeito é composto: nenhum desses gates falha de forma visível, então uma regressão de tipos, de
estilo ou de comportamento entra sem ser vista. É o inverso do D6 — lá o produto quebrava alto na
instalação; aqui ele passa em silêncio.

**Resolvido pelo item 0.4 (2026-07-26).** Os 70 erros eram três causas, não setenta problemas: 50
`TS6133` de `config` não usado — parâmetro posicional obrigatório de `RuleDefinition.run`, corrigido
com o prefixo `_` que `noUnusedParameters` isenta por design; 13 `TS2345` de três testes que passavam
`{}` onde 145 dos 148 irmãos já usavam `parLintConfigSchema.parse(...)`; e 7 erros de
`noUncheckedIndexedAccess` num único laço de `claude-context.ts`. O script `lint` foi **removido** em
vez de ganhar `eslint`: o repo nunca teve `eslint.config.js`, nada o referenciava, e o projeto já roda
`tsc --noEmit` estrito mais o self-scan do próprio par-lint — instalar eslint seria manter uma segunda
base de regras num projeto cujo produto é um linter.

### D8 — Três regras do próprio produto contam errado

Descoberto em 2026-07-27, durante a divisão em camadas do extrator: a régua do repo subiu +1 sem que
o código piorasse, e a investigação achou o motivo na regra, não no código.

| Regra | Evidência | Defeito |
|---|---|---|
| `fp/let-reassignment` | `src/rules/definitions/fp/let-reassignment.ts:21-27` | Guarda declarações num `Map` indexado **só pelo nome**; declarações homônimas em funções diferentes colapsam numa só |
| `typescript/function-too-many-params` | 7 falsos positivos no self-scan | Conta os campos do destructuring como parâmetros — acusa "4 parâmetros" em função de um só |
| `fp/redundant-lambda` | mesma família | Confirmado pelo revisor externo na migração da 5ª regra |

A consequência do primeiro é a mais séria e vale além deste repo: **um arquivo grande mascara
achados**. O extrator antigo tinha três `let current` e a regra reportava um; separados em dois
arquivos, cada um passou a reportar o seu. Isso significa que **a régua histórica subconta arquivos
grandes** — toda comparação de régua feita antes de uma divisão de arquivo está enviesada para baixo.
O código não piorou; a medição ficou menos errada.

Os três estão na fila do item 4.5, que é onde a DSL declarativa substitui as implementações por
varredura que produzem esse tipo de erro. Nenhum foi corrigido: mexer na regra durante uma refatoração
mudaria a régua no meio da medição.

---

## Eixo 0 — Integridade (bloqueante, precede todo o resto)

Correções pequenas cuja ausência compromete tudo que vier depois.

| # | Item | Evidência | Esforço |
|---|---|---|---|
| 0.1 | Mover `@ast-grep/napi` para `dependencies`; declarar `files` no `package.json` | D6 | S |
| 0.2 | Derivar `confidence`/`confidence_band` do tier de evidência da regra (ver Eixo 4.2) | D1 | M |
| 0.3 | Suíte de smoke de instalação limpa (`npm pack` → instalar em dir temporário → rodar `review`) | D6 | S |
| 0.4 | ~~Fechar os gates: zerar o typecheck, rodar testes no CI, corrigir o script `par-lint`, remover o script `lint` morto~~ **entregue** | D7 | M |

**DoD do Eixo 0:** instalação limpa roda `review` sem erro; nenhum achado sai com `confidence`
constante; `typecheck` e o self-scan do par-lint fecham em zero e o CI roda a suíte; 688 testes
seguem verdes.

**Status: Eixo 0 COMPLETO** (2026-07-26). 0.1–0.3 em `974709c` e `97aa958`; 0.4 fechando os gates —
`typecheck` em 0 (era 70), CI rodando `npm run typecheck`, `npm run build` e `npm test` — nessa
ordem, porque os testes E2E invocam o `dist/` — antes do self-scan.

---

## Eixo 1 — claude-context (quick wins de token economy)

| # | Item | Evidência | Esforço |
|---|---|---|---|
| 1.1 | ✅ **FEITO** (commit `abbfc48`, 2026-07-01) — Expor `status` (new/persistent) nos issues | `claude-context.ts` | S |
| 1.2 | ✅ **FEITO** (commit `decedbc`, 2026-07-01) — Ordenar por `fix_complexity` dentro da severidade | `claude-context.ts` | S |
| 1.3 | ✅ **FEITO** (commit `a161297`, 2026-07-01) — `--max-tokens` (chars/4, at-least-one, compõe com `--max-issues`) | `claude-context.ts`, `review.ts` | M |
| 1.4 | ✅ **FEITO** (commit `97727a7`, 2026-07-01) — `by_fix_complexity` + `files_affected` no `scan` | `claude-context.ts` | S |
| 1.5 | Plugar claude-context no `watch.ts` (hoje só `formatConsole`, `watch.ts:103`) e `ci.ts` | src/cli/commands/ | M |
| 1.6 | Padronizar `fix.example` como unified diff aplicável | `claude-context.ts` | M |
| 1.7 | Formato de saída mais compacto que JSON para o mesmo conteúdo (avaliar TOON: ~40% menos tokens) | `claude-context.ts` | M |

---

## Eixo 2 — Engine (capacidades que desbloqueiam regras)

| # | Item | Evidência | Esforço |
|---|---|---|---|
| 2.1 | ✅ **FEITO** (commit `8debe99`, 2026-07-01) — Memoização de read+parse por arquivo dentro de um run | `src/adapters/ast-grep.ts`, `src/engine/runner.ts` | M |
| 2.2 | ✅ **FEITO** (commits `ccccddc`+`ed145fa`+`dd2b5d7`, 2026-07-01) — Cross-file no DSL YAML (modo `related-file`) | `src/engine/yaml-loader.ts`, `src/engine/runner.ts` | L |
| 2.3 | Guards compostos (AND/OR, múltiplos pares guard/violação) no `file-presence` | `yaml-loader.ts:295-358` | M |
| 2.4 | Invalidação granular de cache por regra (hoje `rulesVersion` global invalida tudo) | `cache.ts:21-23`, `runner.ts:32-35` | M |
| 2.5 | Baseline com metadados (motivo/autor/expiração por finding) | `baseline.ts:5-9` | M |
| 2.6 | `--fix` real: aplicar `suggested_fix` como patch (hoje só texto descritivo) | `yaml-loader.ts:20-23` | XL — fase posterior |

> **Nota de dependência:** 2.4 é degrau natural do Eixo 4 — com fatos extraídos por arquivo, a
> unidade de cache passa a ser o fato, não o achado, e a invalidação granular sai como consequência.

---

## Eixo 3 — Novas regras (ondas temáticas)

| Onda | Tema | Lacuna |
|---|---|---|
| 3.1 | Angular moderno | `@defer`/`@placeholder`/`@loading` (zero regras), `@switch`/`@case`, `takeUntilDestroyed`/`DestroyRef`, `bootstrapApplication`/providers |
| 3.2 | Segurança | `DomSanitizer` bypass (`bypassSecurityTrustHtml`), open-redirect, URLs não sanitizadas (hoje 2 regras) |
| 3.3 | Routing | lazy-loading mal configurado, guards, resolvers, params tipados (hoje 2 regras) |
| 3.4 | i18n + a11y | strings hardcoded (recategorizar `template/hardcoded-text`), ICU/pluralização; contraste, ordem de foco, live regions (i18n tem 1 regra) |
| 3.5 | Testes Angular | `TestBed`, `fakeAsync`/`tick`, component harnesses, testing de signals (hoje regras genéricas de assert) |

Dependência: regras relacionais das ondas dependem de **2.2** (entregue).

---

## Eixo 4 — Arquitetura de fatos (o eixo estruturante)

**Detalhamento executável em `.par/features/fact-store/README.md`. Decisão em `.par/adr/0001-facts-before-rules.md`.**

Inverte a relação entre extração e avaliação: hoje cada regra abre o arquivo e o interpreta por
conta própria (D2/D3); no destino, a extração acontece uma vez por arquivo e produz um **fact
store**, sobre o qual as regras são consultas puras.

| # | Item | Resolve | Esforço |
|---|---|---|---|
| 4.1 | ~~Fact store sobre `@ast-grep/napi`, reaproveitando `rootCache` — tabelas `functions`, `refs`, `params`, `classes`~~ **entregue** | D2 | L |
| 4.2 | ~~Contrato `evaluate(ctx) → { findings, abstentions }` + tiers de evidência~~ **entregue** | D1, D5 | M |
| 4.3 | Migrar as 12 regras `domain/` para o novo contrato, com os testes atuais como rede — **em curso: 5 de 12** | D3 | L |
| 4.4 | Mover exceções de calibração (`SKIP_OBJECTS`, `SKIP_FILE_RE`) para configuração | D4 | M |
| 4.5 | DSL declarativa sobre fatos (`select`/`where`/`group_by`/`having`) — sucessora do modo `regex` do YAML; absorve a fila do D8 | D8 | L |
| 4.6 | Tabela `imports` com `kind: value \| type` → destrava `arch/layer-violation`, dependência circular transitiva e a guarda de aciclicidade que falta às camadas do extrator | — | M |

**DoD do Eixo 4:** as 12 regras `domain/` avaliadas sobre fatos, com os 681 testes verdes; assinatura
multilinha detectada; nenhuma exceção de calibração dentro do código de regra; abstenções presentes
no output.

**Item 4.1 entregue (2026-07-26).** `src/facts/` traz as cinco tabelas (`functions`, `params`,
`classes`, `fields`, `refs`), a `FactQuery` indexada e o cache por `content_hash`. Nenhuma regra
migrada — o contrato `FactRule` é o 4.2. Duas decisões abertas da spec fecharam: escopo por arquivo
e store chaveado por hash de conteúdo, o que encaminha o item 2.4.

Baseline de custo, medida sequencialmente sobre os 193 arquivos de `src/` (mediana de 3 corridas):
**6.123 fatos — dos quais 4.581 `refs` — e mediana de 1,68 ms por arquivo** (p95 6,12 ms, máximo
21,38 ms, 513 ms somados). O
risco declarado na spec é o crescimento desse custo conforme o schema se amplia; é contra estes
números que as fases seguintes serão julgadas. A leitura foi refeita depois do review externo, que
corrigiu a dobra de cadeia: o salto sobre os 5.505 iniciais mistura acessos recuperados com os fatos
do próprio código acrescentado pelos consertos, e não é atribuível a uma causa só.

**Item 4.2 entregue (2026-07-26).** `src/facts/rule.ts` traz `FactRule` e `Abstention`; o
`RuleRunner` executa as fact rules **fora do cache de arquivo** — ele guarda só findings, e uma
abstenção perdida num cache hit faria o output depender de o cache estar quente. As abstenções
chegam ao `Report` e ao `claude-context` num bloco próprio, contado à parte dos achados.

Duas regras migradas, e a comparação antes/depois mostra o que a regex custava:
`law-of-demeter` caiu de 6 para 5 achados (sai o `"2.1.0.json"` de `sarif.ts:74`, uma string de
versão lida como cadeia) e `primitive-obsession` de 3 para 2 — mas **os dois que saíram eram falsos
positivos** (um parâmetro tipado com objeto em `init.ts:86`, cujas palavras primitivas foram
contadas; e `dfs()` em `dependency-cruiser.ts`, com 1 primitivo real e não 4), enquanto um achado
novo e real apareceu em `checkLayerViolation` (`dependency-cruiser.ts:126`), de assinatura
multilinha — o D3 que a regex nunca alcançou. `confidence` subiu de 0,6 para 0,9 nas duas, derivada
da `evidence_class` declarada.

**Item 4.3 em curso — 5 de 12 (2026-07-27).** Migradas: `law-of-demeter` e `primitive-obsession`
(junto do 4.2), depois `temporary-field`, `data-clumps` e `middle-man`. Pendentes as sete restantes:
`anemic-entity`, `array-as-collection-anemic`, `external-mutation`, `feature-envy`,
`inappropriate-intimacy`, `runtime-state-check`, `speculative-generality`. **`feature-envy` e
`inappropriate-intimacy` são as duas regras que este documento usa como evidência de D3 e D4** — não
são "mais sete iguais": migrá-las é o que fecha aqueles defeitos e carrega o item 4.4 junto.

**Duas dívidas estruturais pagas no caminho**, ambas detalhadas em `.par/features/fact-store/README.md`:

- **Dívida do `walk`** — a função central do extrator tinha 129 linhas e complexidade ciclomática 21.
  Decomposta em oito extrações, uma por commit, ficou em **17 linhas**. Não era dívida cosmética: era
  o nó onde nasceram nove REJECTs seguidos durante a 5ª regra migrada.
- **Divisão em camadas** — `extract-typescript.ts` de **935 para 246 linhas** e de 35 para 9 funções,
  em cinco camadas sob `src/facts/typescript/`; `arch/god-file` eliminado para o arquivo. Review
  externa fechou em **ACCEPT**, com equivalência conferida declaração a declaração (63/63) e medição
  pareada do bundle sem regressão de `extract_ms` (mediana +0,21%, IQR cruzando zero).

Nos dois casos a prova de equivalência **não foi a suíte**, e sim o `fixtures/`: **1417 achados
idênticos** antes e depois, `diff` vazio sobre a lista `arquivo:linha:regra` e mesmo SHA-256. Total
igual com linhas trocadas seria regressão disfarçada — é o método a repetir nas próximas migrações.

**Lacuna conhecida, hoje sem guarda automatizada:** um ciclo de import criado por re-export atravessa
typecheck, build, suíte e self-scan sem ser detectado. A pilha `facts/typescript/` foi verificada
acíclica por leitura, mas nada impede uma regressão futura reintroduzir ciclo. Quem fecha é o 4.6.

---

## Eixo 5 — Cobertura multi-linguagem (gated por spike)

**Decisão em `.par/adr/0002-multi-language-via-dynamic-grammars.md`.**

Hoje a análise cobre TS, HTML e SCSS. Um subconjunto expressivo das regras não é específico de
linguagem — ele expressa princípios de desenho que valem em qualquer stack. Se o fact store for o
denominador comum, essas regras rodam sobre qualquer linguagem para a qual exista um extrator.

### Classificação das 148 regras TS quanto à portabilidade

| Classe | Categorias | Qtd |
|---|---|---|
| **Agnósticas** — princípio de desenho puro | domain, fp, duplication, hygiene, test, error, security | **43** |
| **Parcialmente agnósticas** — núcleo portável + parte específica | naming, perf, arch, imports | **38** |
| **Específicas de web/Angular** | component, ionic, template, signals, rxjs, scss, a11y, responsive, routing, ux, state, i18n, typescript | **67** |

As 67 específicas não são perda — são o diferencial do produto. Mas é honesto dizer que
"multi-linguagem" vale para cerca de um terço do conjunto, e que o schema de fatos precisa ser
projetado como denominador comum desde o início, sob pena de a portabilidade morrer no primeiro
detalhe de TS que vazar para as tabelas.

| # | Item | Bloqueio | Esforço |
|---|---|---|---|
| 5.1 | ~~**Spike**: `registerDynamicLanguage` + gramática C# — carregar, parsear `.cs` real, provar match estrutural correto~~ **APROVADO** (2026-07-26) | **Gate do eixo — aberto** | S |
| 5.2 | Extrator C# preenchendo as mesmas tabelas do fact store | 5.1 + 4.1 | L |
| 5.3 | Habilitar as 43 regras agnósticas sobre `.cs`; medir falso-positivo em código real | 5.2 + 4.3 | L |

> **Restrição conhecida:** `@ast-grep/napi@0.42.1` embute apenas 5 gramáticas
> (`node_modules/@ast-grep/napi/lang/`: Css, Html, JavaScript, Tsx, TypeScript). C# **não** está
> incluída — o caminho é `registerDynamicLanguage`.
>
> **Resolvido pelo spike 5.1 (2026-07-26): o gate abriu.** `@ast-grep/lang-csharp@0.0.6` carrega
> limpa, 33 arquivos `.cs` reais parseiam com zero nós `ERROR`/`MISSING`, e a consulta estrutural
> bateu 8/8 contra gabarito feito à mão (4 positivos, 4 de controle negativo). Evidência completa e
> restrições operacionais em `.par/reports/2026-07-26-spike-csharp-grammar.md`.

---

## Sequência recomendada

1. ✅ **Eixo 0 completo** — sem isso, o produto não instala limpo e o output mente sobre confiança
2. ✅ **4.1 + 4.2** — fact store e contrato novo, coexistindo com as regras atuais (sem big bang)
3. ✅ **5.1 (spike)** — barato, isolado, decidiu que o Eixo 5 existe (gate aberto, antecipado por ser barato)
4. ⏳ **4.3 + 4.4** — migrar `domain/`, a categoria com os defeitos mais graves e a melhor rede de
   testes. **É aqui que a linha está: 5 de 12 migradas.** As duas dívidas estruturais que bloqueavam
   o ritmo (o `walk` e o god file) foram pagas; a 6ª regra começa em terreno limpo
5. **2.4 + 4.6** — cache granular e tabela de imports; juntos destravam regras relacionais, de camada
   e a guarda de aciclicidade que hoje não existe
6. **Ondas 3.1–3.2** intercaladas com **4.5** (que também limpa o D8)
7. **5.2 + 5.3** — apenas se 5.1 passar (passou)
8. **2.6 (`--fix`)** e ondas restantes — fase posterior

**Próximo passo concreto:** 6ª regra `domain/` sobre fatos. As sete pendentes não são equivalentes —
`feature-envy` e `inappropriate-intimacy` fecham D3 e D4 e trazem o 4.4 junto, então a escolha da
próxima é decisão de intake, não automática.

### Por que a migração é incremental e não reescrita

`src/engine/runner.ts:65-73` itera as regras uniformemente: regra sobre fatos e regra sobre string
podem coexistir no mesmo registro sem que o runner precise saber a diferença. Isso permite migrar
categoria por categoria, mantendo os 681 testes verdes a cada passo.

O ativo que uma reescrita descartaria não é o código — são os 174 arquivos de teste que codificam
calibração acumulada contra código real. Cada exceção hardcoded do D4 tem uma história que só o
teste preserva.

---

## Candidatos com escopo detalhado — NÃO contratados

Oito features têm README próprio sob `.par/features/`, todas derivadas de
`.par/architecture/future-improvements.md`. **Nenhuma está contratada** — cada uma declara no
cabeçalho "detalhamento de escopo; não autoriza execução". Ficam indexadas aqui para que o backlog
seja visível sem ser confundido com o plano aprovado acima.

| Feature | Candidatos | Tema |
|---|---|---|
| `csharp-rule-wave` | F29 | Onda de regras para plataforma C# / .NET — depende dos itens 5.2/5.3 |
| `untrusted-input-rules` | F21 | Entrada não confiável e injeção |
| `hexagonal-boundary-rules` | F20 | Fronteiras de porta e adapter |
| `inferred-conventions` | F15 | Convenção inferida do próprio projeto, em vez de configurada |
| `write-time-integration` | F13, F16, F17 | Como a evidência chega ao agente: momento, conteúdo e canal |
| `scoped-review` | F3, F4, F10 | Review com escopo — diff e risco por caminho |
| `test-quality-rules` | F8, F9 | Qualidade do código de teste e testabilidade do código de produção |
| `resource-concurrency-rules` | F2 | Recursos, concorrência e tratamento de erro |

---

## Como ler este roadmap

- **Evidência obrigatória:** todo item cita `arquivo:linha` ou commit. Item sem evidência não entra.
- **Esforço:** S (horas), M (1-2 dias), L (semana), XL (múltiplas semanas)
- **Nada aqui autoriza execução:** cada item passa por intake e gate de roteamento próprios.
- **Itens marcados ✅** trazem o commit que os fechou.
