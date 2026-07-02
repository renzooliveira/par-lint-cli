# Roadmap de evolução — par-lint-cli

> Documento interno versionado. Consolidado em 2026-07-01 a partir de exploração do código com evidência arquivo:linha. Cada item vira uma tarefa própria com intake/gate de roteamento antes de executar — nada aqui autoriza execução direta.

## Estado atual (baseline)

- 207 regras: 148 TS (`src/rules/definitions/`, 24 categorias) + 59 YAML (`rules/yaml/`, 18 categorias)
- Engine: 4 modos YAML (`regex`, `metric`, `ast-grep`, `file-presence` — `src/engine/yaml-loader.ts:53`), guard condicional intra-arquivo (`guard_contains`), cache por arquivo, baseline, suppression inline, state new/persistent, profiling por regra
- claude-context: JSON com scan summary + issues (snippet 5 linhas, fix, confidence), agrupamento por file+rule, corte por `--max-issues` (default 10, `src/cli/commands/review.ts:38`) ordenado por severidade
- Release: repo público em github.com/renzooliveira/par-lint-cli, CI verde, 681 testes / 174 suites

## Eixo 1 — claude-context (quick wins; serve a pergunta de token economy do estudo)

| # | Item | Evidência | Esforço |
|---|------|-----------|---------|
| 1.1 | ✅ **FEITO** (commit `abbfc48`, 2026-07-01) — Expor `status` (new/persistent) nos issues | `claude-context.ts` | S |
| 1.2 | ✅ **FEITO** (commit `decedbc`, 2026-07-01) — Ordenar por `fix_complexity` dentro da severidade | `claude-context.ts` | S |
| 1.3 | ✅ **FEITO** (commit `a161297`, 2026-07-01) — `--max-tokens` (chars/4, at-least-one, compõe com `--max-issues`) | `claude-context.ts`, `review.ts` | M |
| 1.4 | ✅ **FEITO** (commit `97727a7`, 2026-07-01) — `by_fix_complexity` + `files_affected` no `scan` | `claude-context.ts` | S |
| 1.5 | Plugar claude-context no `watch.ts` (hoje só `formatConsole`, `watch.ts:103`) e `ci.ts` | src/cli/commands/ | M |
| 1.6 | Padronizar `fix.example` como unified diff aplicável | `claude-context.ts` | M |

## Eixo 2 — Engine (capacidades que desbloqueiam regras)

| # | Item | Evidência | Esforço |
|---|------|-----------|---------|
| 2.1 | ✅ **FEITO** (commit `8debe99`, 2026-07-01) — Memoização de read+parse por arquivo dentro de um run (caches de promise no adapter, cap 64, `clearAstCache()` no início de `runAll`) | `src/adapters/ast-grep.ts`, `src/engine/runner.ts` | M |
| 2.2 | ✅ **FEITO** (commits `ccccddc`+`ed145fa`+`dd2b5d7`, 2026-07-01) — **Cross-file no DSL YAML** — modo `related-file` (transform regex from→to; `must_exist` ou `if_contains`+`must_contain`/`must_not_contain`; B ausente em checagem de conteúdo = skip; regras `cross_file` nunca entram no cache) | `src/engine/yaml-loader.ts`, `src/engine/runner.ts` | L |
| 2.3 | Guards compostos (AND/OR, múltiplos pares guard/violação) no `file-presence` | `yaml-loader.ts:295-358` | M |
| 2.4 | Invalidação granular de cache por regra (hoje `rulesVersion` global invalida tudo) | `cache.ts:21-23`, `runner.ts:32-35` | M |
| 2.5 | Baseline com metadados (motivo/autor/expiração por finding) | `baseline.ts:5-9` | M |
| 2.6 | `--fix` real: aplicar `suggested_fix` como patch (hoje só texto descritivo) | `yaml-loader.ts:20-23` | XL — fase posterior |

## Eixo 3 — Novas regras (ondas temáticas; lacunas mapeadas)

| Onda | Tema | Lacuna |
|------|------|--------|
| 3.1 | Angular moderno | `@defer`/`@placeholder`/`@loading` (zero regras), `@switch`/`@case`, `takeUntilDestroyed`/`DestroyRef`, `bootstrapApplication`/providers |
| 3.2 | Segurança | `DomSanitizer` bypass (`bypassSecurityTrustHtml`), open-redirect, URLs não sanitizadas (hoje 5 regras rasas) |
| 3.3 | Routing | lazy-loading mal configurado, guards, resolvers, params tipados (hoje 2 regras) |
| 3.4 | i18n + a11y | strings hardcoded (recategorizar `template/hardcoded-text`), ICU/pluralização; contraste, ordem de foco, live regions (i18n tem 1 regra) |
| 3.5 | Testes Angular | `TestBed`, `fakeAsync`/`tick`, component harnesses, testing de signals (hoje regras genéricas de assert) |

Dependência: regras relacionais das ondas (spec correspondente, template⇄classe) dependem de **2.2**.

## Sequência recomendada

1. **Eixo 1 (1.1–1.4)** — pequeno, alto valor, mede a hipótese central do estudo (token economy)
2. **2.1 + 2.2** — perf barata + desbloqueio das regras relacionais
3. **Ondas 3.1–3.2** intercaladas com **2.3–2.4**
4. **2.6 (`--fix`)** e ondas restantes — fase posterior
