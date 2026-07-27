# Brief r2 — aposentar 3 regras YAML sobrepostas, portando extras para as regras TS

Delegação de DEV para o opencode (round 2 do mesmo esforço). Você implementa; a
review (9 passos) e o commit ficam com a sessão Claude Code. Invioláveis: você NUNCA
commita, NUNCA roda `npm run build`/`tsup`, NUNCA toca arquivos fora do boundary.

## Contexto

O r1 (ACCEPT, commits ad0bd62/394c52f) criou `hygiene/no-debug-log` e
`hygiene/unmapped-todo` em TS. Descobrimos depois que a camada YAML
(`rules/yaml/hygiene/`) já tinha 3 regras cobrindo o mesmo resíduo — hoje a mesma
linha recebe finding duplo. Decisão do user: aposentar as 3 YAML, portando ANTES o
que elas tinham a mais para as regras TS.

## Baseline git (verificar antes de começar)

- Repo: `~/projects/par-systems/par-dev-tools-cli` (rodar tudo da raiz dele)
- HEAD: `efa2057` — working tree limpo exceto `?? .par/architecture/` (NÃO tocar)
- `dist/` já está buildado com as 148 regras TS atuais (build feito pela sessão
  Claude) — os e2e que invocam o CLI funcionam sem rebuild.

## Boundary de edição (nada além disto)

- DELETAR: `rules/yaml/hygiene/console-log-in-production.yaml`,
  `rules/yaml/hygiene/debugger-statement.yaml`,
  `rules/yaml/hygiene/todo-without-ticket.yaml` (a pasta `rules/yaml/hygiene/` fica
  vazia — remova a pasta também se o loader não quebrar com isso; senão, deixe vazia
  e reporte).
- EDITAR: `src/rules/definitions/hygiene/no-debug-log.ts` + `.test.ts`
- EDITAR: `src/rules/definitions/hygiene/unmapped-todo.ts` + `.test.ts`
- EDITAR: `src/engine/yaml-loader.test.ts` (só os testes que carregam
  `rules/yaml/hygiene/console-log-in-production.yaml` do disco, ~linhas 990-1008 —
  re-apontar para outra regra YAML real que permaneça, ex. alguma de
  `rules/yaml/naming/`; os usos de id inline como dado de fixture podem ficar)
- EDITAR: `e2e/yaml-rules.test.ts` (o teste das linhas 62-67 usa
  `--rule hygiene/console-log-in-production` — re-apontar para
  `--rule hygiene/no-debug-log`, mantendo o cenário; ajustar asserções de rule_id)

## Especificação do porte

### `hygiene/no-debug-log` (ganha os excludes de path da YAML)

- Além de pular `*.test.ts`/`*.spec.ts`, pular arquivos cujo path contenha um
  segmento `cli/`, `commands/` ou `bin/` (porte do `exclude_patterns` da YAML —
  num CLI, `console.log` em comando é output desenhado, não resíduo).
- DECISÃO DO USER (não mudar): `console.info` continua NÃO apontado — a YAML
  apontava info, mas a spec do r1 (info = logging desenhado) prevalece.

### `hygiene/unmapped-todo` (ganha HACK/XXX da YAML)

- O gatilho de comentário passa de `TODO|FIXME` para `TODO|FIXME|HACK|XXX`
  (case-insensitive como já está). Referência de tarefa e `task_pattern`
  customizável: sem mudança.

## Disciplina

- TDD: teste RED primeiro para cada capacidade portada (skip de cli/commands/bin;
  HACK e XXX sem referência apontados), depois GREEN.
- Cuidado auto-referente: as strings `HACK`/`XXX` nos testes novos são dados de
  teste — não podem quebrar a suíte nem o lint local.
- `rg` NÃO existe — use `grep -rn`. Não instalar dependências.
- Se a suíte acusar alguma contagem/asserção fora do boundary (ex. contagem de
  regras YAML em algum teste), REPORTE no result e NÃO toque no arquivo.

## DoD (verificado item a item na review)

1. `git status --porcelain` mostra SOMENTE os arquivos do boundary (3 deleções +
   edições listadas), além do `?? .par/architecture/` pré-existente e deste
   `result-r2.md`.
2. As 3 YAML sumiram; `find rules/yaml -name '*.yaml' | wc -l` = 59.
3. `no-debug-log`: testes provam skip de paths `cli/`, `commands/`, `bin/` e que
   `console.info/error/warn` seguem não apontados.
4. `unmapped-todo`: testes provam `HACK`/`XXX` sem referência apontados e com
   `#123`/`PROJ-42`/URL aceitos.
5. `npx vitest run` completo verde (output verbatim no result).
6. Nenhum commit (HEAD segue `efa2057`), nenhum build.

## Saída

Grave `result-r2.md` NESTE diretório
(`.par/delegations/2026-07-02-1121-cli-debug-residue-checks/`) com: o que foi feito,
DoD item a item com evidência verbatim (comandos + outputs), e limitações conhecidas.
