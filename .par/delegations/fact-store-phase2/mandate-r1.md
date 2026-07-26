# Mandato de review — fact store fase 2 (rodada 1)

Você é o revisor. Quem escreveu este código foi outro modelo (Opus, inline). Você **não corrige e
não commita** — você lê, verifica e emite veredito. Se quiser provar um achado, escreva uma sonda
temporária e apague-a.

## Repositório e escopo

- Repo: `/home/renzo/projects/par-systems/par-dev-tools-cli`, branch `docs/roadmap-fact-architecture`
- **Escopo exato:** os 7 commits `c1ef4dd..29e657a` (diff pronto em
  `.par/delegations/fact-store-phase2/diff.patch`, 1243 linhas). Nada fora disso.
- Fora de escopo: a fase 1 (`src/facts/extract-typescript.ts`, `query.ts`, `store.ts`, `schema.ts`),
  já revisada em 3 rodadas; e as 10 regras de `domain/` ainda não migradas.

## O que foi construído (fase 2 do item 4.2 do Eixo 4)

Regras passam a avaliar **fatos extraídos** em vez de ler o arquivo com regex, e ganham vocabulário
para dizer "não sei" (abstenção) em vez de silêncio.

1. `src/facts/rule.ts` — contrato `FactRule`: declara `evidence_class` (confiança é derivada, nunca
   escrita pela regra) e `abstains_on` (vocabulário fechado de motivos). `evaluate(ctx)` é síncrono
   e recebe `{ store, query, file, config }`.
2. `src/engine/runner.ts` — `registerFactRules()` e execução por arquivo. Fact rules rodam **fora do
   cache de arquivo**: o `FileCache` guarda só `Finding[]`, então uma regra pulada em cache hit
   perderia as abstenções e o output passaria a depender de o cache estar quente.
3. `src/types/report.ts` — `Report.abstentions` e `summary.total_abstentions`.
4. `src/cli/formatters/claude-context.ts` — bloco `abstentions` + contagem no `scan`, ambos omitidos
   quando ninguém absteve.
5. `src/rules/definitions/domain/primitive-obsession.ts` — migrada. Conta `params.isPrimitive`;
   abstém com `unannotated_params` quando um parâmetro sem tipo decidiria o veredito.
6. `src/rules/definitions/domain/law-of-demeter.ts` — migrada. `refs.depth >= 3`, ignorando `this` e
   raízes ambientes; `abstains_on: []`.
7. `src/rules/fact-rules.test.ts` — teste genérico: todo motivo emitido consta do `abstains_on`.

## Onde procurar problema (não é checklist — é onde o risco mora)

- **Equivalência semântica das duas migrações.** A regex acusava 9 coisas neste repo; agora acusa 7.
  A afirmação registrada na spec é que os 3 sumiços eram falsos positivos e 1 achado novo é real.
  **Verifique essa afirmação no código**, não na descrição.
- **Casos que a versão nova perdeu silenciosamente.** Ex.: `primitive-obsession` olha
  `store.functions` — método de classe, arrow, getter e construtor entram? A regex antiga pegava
  algum caso que a nova não pega?
- **A condição de abstenção.** `unannotated > 0 && primitiveCount + unannotated >= MIN` — ela
  abstém de menos? De mais? Parâmetro com tipo não-primitivo (`Map<string, number>`) conta certo?
- **Ordem de execução e cache no runner.** Fact rules rodam por arquivo em `runAll`; confira que o
  `exclude`/`enabled`/`applicable_to` valem para elas como valem para as demais, e que nada
  duplica findings quando o cache está quente.
- **O formatter.** `scan.abstentions` e o bloco só aparecem quando há abstenção; truncamento por
  `maxIssues`/`maxTokens` interage com isso?
- **Contrato do teste genérico.** Ele prova o que promete, ou passa vazio?

## Verificação que precisa continuar verde

```bash
npm run typecheck          # 0
npm run build && npx vitest run    # 743 passed, 2 skipped
node dist/index.js review --target . --output claude-context --severity error --max-issues 0   # 0 issues
```

## Formato do veredito

Termine com **ACCEPT** ou **REJECT**. Se REJECT, liste cada achado assim:

```
[MAJOR|MINOR] <título curto>
Arquivo:linha — o que está errado
Por quê importa — consequência concreta
Como provar — o comando/sonda que demonstra
```

Sem achado inventado: se você não conseguiu provar, marque como "suspeita não confirmada" em vez de
MAJOR. Prefiro 2 achados sólidos a 6 especulativos.
