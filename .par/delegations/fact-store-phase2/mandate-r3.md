# Mandato de review — fact store fase 2 (rodada 3)

Você é o revisor. Quem escreveu este código foi outro modelo (Opus, inline). Você **não corrige e
não commita** — você lê, verifica e emite veredito. Se quiser provar um achado, escreva uma sonda
temporária e apague-a antes de terminar.

## Repositório e escopo

- Repo: `/home/renzo/projects/par-systems/par-dev-tools-cli`, branch `docs/roadmap-fact-architecture`
- **Escopo exato:** os 3 commits `0737d17..HEAD` (`274912c`, `f59f7ba`, `caee710`), diff pronto em
  `.par/delegations/fact-store-phase2/diff-r3.patch` (126 linhas). Tudo acontece em
  `src/cli/commands/review.ts` e `e2e/fact-rules.test.ts`.
- **Fora de escopo:** as rodadas 1 e 2, já revisadas. Só volte nelas se um achado desta rodada
  depender diretamente do que ficou lá.

## O que esta rodada corrige

São as duas respostas ao seu REJECT da rodada 2. Ambos os achados foram reproduzidos antes de
aceitos, com os comandos que você mesmo forneceu.

1. **`274912c` — o resumo voltou a contar o que a lista contém.** Em vez de mutar
   `report.summary` campo a campo, as contagens são montadas de uma vez a partir das listas como
   ficaram depois de filtradas, e `total_abstentions` entrou nessa construção. Isso também encerrou
   a quinta mutação externa de `summary`, que o próprio self-scan passou a reportar como **error**
   (`domain/external-mutation`) assim que a linha do contador foi adicionada — o commit foi emendado
   para nascer com o gate verde.
2. **`f59f7ba` — `--category` e `--severity` alcançam abstenções.** Uma `Abstention` não carrega
   categoria nem severidade, então ambas são lidas de volta da regra que se absteve, via
   `ALL_FACT_RULES`. A severidade respeita o override de `config.rules[id].severity`, como o runner
   já faz para findings.
3. **`caee710`** — só documentação.

## Onde procurar problema (não é checklist — é onde o risco mora)

- **A reconstrução do summary perdeu algo?** `report.summary` passou a ser reatribuído com spread.
  Confira se `by_confidence_band` (que nunca foi recalculado após filtro, nem antes) continua
  chegando ao consumidor, e se algum campo do `ReportSummary` ficou obsoleto em relação às listas.
- **Consequência do filtro de severidade.** Com `--severity error`, a abstenção de uma regra `info`
  agora some — inclusive no comando padrão do projeto. Isso é o que se quer, ou o usuário perde o
  aviso de "não consegui julgar" justo no modo que ele mais usa? Diga qual você defende.
- **A regra desconhecida.** O filtro mantém a abstenção quando `ALL_FACT_RULES` não tem seu
  `rule_id`. Verifique se esse caminho é alcançável e se manter é a escolha certa.
- **Ordem de aplicação.** O filtro de abstenções roda depois de `--baseline` e das supressões, que
  só tocam findings. Procure combinação em que o par (findings, abstentions) fique incoerente.
- **Testes que provam de verdade.** Os três testes de `e2e/fact-rules.test.ts` deveriam falhar sem
  seus respectivos fixes. Verifique se falham.

## Verificação obrigatória (rode você mesmo, não confie no relato)

```bash
npm run typecheck                 # 0 erros
npm run build && npx vitest run   # 751 passed, 2 skipped — o build vem ANTES: os E2E usam dist/
node dist/index.js review --target . --output claude-context --severity error --max-issues 0
```

O self-scan de erro agora sai **sem bloco de abstenções**, porque a única abstenção de `src/` vem de
uma regra `info`. Ela deve continuar aparecendo com `--severity info`. Confirme os dois.

## Veredito

Termine com **ACCEPT** ou **REJECT** em linha própria. Para cada achado: severidade
(`[MAJOR]`/`[MINOR]`), `arquivo:linha`, por que importa e **como provar** — o comando ou a sonda que
demonstra o problema. Achado sem prova reprodutível não entra.
