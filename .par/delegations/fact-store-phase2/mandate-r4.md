# Mandato de review — fact store fase 2 (rodada 4)

Você é o revisor. Quem escreveu este código foi outro modelo (Opus, inline). Você **não corrige e
não commita** — você lê, verifica e emite veredito. Se quiser provar um achado, escreva uma sonda
temporária e apague-a antes de terminar.

## Repositório e escopo

- Repo: `/home/renzo/projects/par-systems/par-dev-tools-cli`, branch `docs/roadmap-fact-architecture`
- **Escopo exato:** o commit `955f6ee` (`caee710..HEAD`), diff pronto em
  `.par/delegations/fact-store-phase2/diff-r4.patch` (61 linhas). Toca só
  `src/cli/commands/review.ts` e `e2e/fact-rules.test.ts`.
- **Fora de escopo:** as rodadas 1-3, já revisadas. Só volte nelas se um achado desta rodada
  depender diretamente do que ficou lá.

## O que esta rodada corrige

É a resposta ao seu único achado da rodada 3 — reproduzido antes de ser aceito, com o comando que
você forneceu (`--category arch` devolvia `findings: 0` com
`by_confidence_band: {uncertain: 3, confident_positive: 1}`).

1. **`by_confidence_band` entrou no laço que já conta severidade, categoria e status**, então passa
   a descrever a lista filtrada como os outros campos.
2. **O spread `...report.summary` saiu da reconstrução.** Ele era o mecanismo pelo qual um campo
   sobrevivia ao filtro; como `ReportSummary` (`src/types/report.ts:4-11`) tem exatamente os 6
   campos que a reconstrução agora atribui, o spread era peso morto. Sem ele, um 7º campo futuro
   vira erro de typecheck em vez de sobrevivente silencioso.
3. **Teste de regressão** em `e2e/fact-rules.test.ts` com `--rule domain/law-of-demeter`: 1 finding
   `confident_positive` na lista, então o resumo tem de dizer `{confident_positive: 1}`. Antes do
   fix ele dizia `{confident_positive: 1, uncertain: 3}` — os 3 removidos pelo filtro.

## Onde procurar problema (não é checklist — é onde o risco mora)

- **A remoção do spread perdeu algum campo hoje?** Compare o `summary` do JSON de saída antes
  (`git stash`/`git show caee710`) e depois. Se algum campo desapareceu do JSON, é MAJOR.
- **O teste prende coerência ou só um número?** A asserção é o literal
  `{ confident_positive: 1 }`, acoplado ao fixture. Se você defende a asserção derivada (contar as
  bandas da própria lista de findings devolvida e comparar), diga por quê — e diga também o que ela
  perderia ao passar vacuamente quando a lista vier vazia.
- **Outros sobreviventes do filtro.** O achado era um caso de "campo do report descreve o que a
  lista não contém mais". Procure os irmãos: `report.diff.stale_findings`,
  `report.performance` (`by_rule`, `files_analyzed`), qualquer coisa que `runner.runAll` calcule
  sobre findings pré-filtro e que `review.ts` não reconstrua. Se achar, prove com comando.
- **Quem consome `by_confidence_band`.** Nenhum formatter parece lê-lo (`markdown`, `sarif`,
  `claude-context`, comando `summary`) — só o JSON cru. Confirme; se algum consumidor esperava o
  total pré-filtro, a correção quebra a expectativa dele e isso precisa aparecer.
- **O teste falha sem o fix.** Reverta só a linha do laço (ou o campo na construção) e confirme que
  o novo teste fica vermelho. Teste que passa nos dois estados não prova nada.

## Verificação obrigatória (rode você mesmo, não confie no relato)

```bash
npm run typecheck                 # 0 erros
npm run build && npx vitest run   # 752 passed, 2 skipped — o build vem ANTES: os E2E usam dist/
node dist/index.js review --target . --output claude-context --severity error --max-issues 0
```

O self-scan deve sair com `"issues":0`. Se qualquer um dos três divergir, o achado é do commit.

## Veredito

Termine com **ACCEPT** ou **REJECT** em linha própria. Para cada achado: severidade
(`[MAJOR]`/`[MINOR]`), `arquivo:linha`, por que importa e **como provar** — o comando ou a sonda que
demonstra o problema. Achado sem prova reprodutível não entra.
