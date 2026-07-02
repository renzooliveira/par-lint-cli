# Brief — 2 regras hygiene novas: no-debug-log + unmapped-todo (TDD)

Delegação de DEV para o opencode. Você implementa; a review (9 passos) e o commit
ficam com a sessão Claude Code. Invioláveis: você NUNCA commita, NUNCA roda
`npm run build`/`tsup`, NUNCA toca arquivos fora do boundary abaixo.

## Contexto

Ficha acatada: `~/projects/par-systems/par-claude-plugins/.par/process-improvements/in-progress/2026-07-02-cli-debug-residue-checks.md`.
A categoria `hygiene` deste repo cobre `unused-import`, `commented-out-code` e
`dead-code-after-return`, mas dois resíduos de debug ainda são varredura manual na
skill par-lint: `console.log`/`debugger` solto e `TODO`/`FIXME` sem tarefa. Esta
tarefa fecha o gap com duas regras determinísticas.

## Baseline git (verificar antes de começar)

- Repo: `~/projects/par-systems/par-dev-tools-cli` (rodar tudo da raiz dele)
- HEAD: `dd2b5d7` — working tree limpo (`git status --porcelain` vazio)

## Boundary de edição (nada além disto)

- `src/rules/definitions/hygiene/no-debug-log.ts` (novo)
- `src/rules/definitions/hygiene/no-debug-log.test.ts` (novo)
- `src/rules/definitions/hygiene/unmapped-todo.ts` (novo)
- `src/rules/definitions/hygiene/unmapped-todo.test.ts` (novo)
- `src/rules/registry.ts` (só os imports/registros das 2 regras novas)

## Referências obrigatórias (gabarito)

- `src/rules/definitions/hygiene/dead-code-after-return.ts` — molde de RuleDefinition
  (id, version '1.0.0', category 'hygiene', severity, applicable_to ['is_typescript'],
  run com readSource + createFinding com evidence_trail).
- `src/rules/definitions/hygiene/dead-code-after-return.test.ts` e vizinhos — molde
  dos testes (vitest).
- `src/rules/registry.ts:74-90` — onde as regras hygiene são importadas/registradas.
- `src/types/config.ts:13-18` — `RuleConfig` tem index signature `[key: string]: unknown`
  para opções custom por regra via `config.rules['<rule-id>']`.

## Especificação das regras

### 1. `hygiene/no-debug-log` (severity: warning)

- Alvo: arquivos `.ts` que NÃO sejam de teste (pular `*.test.ts` e `*.spec.ts`).
- Aponta: `console.log(...)`, `console.debug(...)` e statement `debugger`.
- NÃO aponta: `console.error/warn/info` (logging desenhado, não resíduo) e ocorrências
  dentro de string literal/comentário quando trivialmente detectável (não precisa de
  parser: heurística de linha é aceitável, documente a limitação no teste).
- Mensagem deve dizer que resíduo de debug não passa no pre-commit e sugerir remover
  ou trocar por logger de negócio.

### 2. `hygiene/unmapped-todo` (severity: warning)

- Alvo: arquivos `.ts` (incluindo testes — TODO órfão em teste também é resíduo).
- Aponta: comentário contendo `TODO` ou `FIXME` SEM referência de tarefa.
- Referência de tarefa (default): `#<dígitos>` (ex.: `#123`), chave `[A-Z]+-\d+`
  (ex.: `PROJ-42`) ou URL `http(s)://`.
- Padrão customizável: se `config.rules['hygiene/unmapped-todo'].task_pattern` for
  string, usar como regex no lugar do default (com try/catch — regex inválida cai no
  default). Sem novo sistema de config — só ler a opção que já chega no `run`.

## Disciplina

- TDD: teste RED primeiro, depois implementação GREEN, para cada regra.
- Rodar `npx vitest run` completo ao final — a suíte INTEIRA verde, não só os novos.
- Cuidado auto-referente: os fontes/testes novos contêm as strings `TODO`/`console.log`
  como dados de teste — garanta que isso não quebre a própria suíte nem o lint local.

## Ambiente

- `rg` NÃO existe — use `grep -rn`.
- Não commitar, não buildar, não instalar dependências novas.

## DoD (será verificado item a item na review)

1. `git status --porcelain` mostra SOMENTE os 5 arquivos do boundary.
2. As 2 regras seguem o molde de RuleDefinition das vizinhas e estão registradas no
   `registry.ts`.
3. Testes cobrem: casos positivos, negativos (console.error ok; TODO com `#123`,
   `PROJ-42`, URL ok), arquivos de teste pulados no no-debug-log, `task_pattern`
   custom respeitado e regex inválida caindo no default.
4. `npx vitest run` completo verde (output verbatim no result).
5. Nenhum commit criado (HEAD segue `dd2b5d7`).

## Saída

Grave `result-r1.md` NESTE diretório
(`.par/delegations/2026-07-02-1121-cli-debug-residue-checks/`) com: o que foi feito,
DoD item a item com evidência verbatim (comandos + outputs), e limitações conhecidas.
