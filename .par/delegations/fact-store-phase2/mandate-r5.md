# Mandato de review — dois falsos positivos das regras hygiene (rodada 5)

Você é o revisor. Quem escreveu este código foi outro modelo (Opus, inline). Você **não corrige e
não commita** — você lê, verifica e emite veredito. Se quiser provar um achado, escreva uma sonda
temporária e apague-a antes de terminar.

## Repositório e escopo

- Repo: `/home/renzo/projects/par-systems/par-dev-tools-cli`, branch `docs/roadmap-fact-architecture`
- **Escopo exato:** os 2 commits `9be17a6..HEAD` (`2d45fce`, `37f103e`), diff pronto em
  `.par/delegations/fact-store-phase2/diff-r5.patch` (100 linhas). Toca duas regras em
  `src/rules/definitions/hygiene/`, seus testes e dois fixtures novos em `fixtures/valid/hygiene/`.
- **Fora de escopo:** as fases 1 e 2 do fact store (rodadas 1-4, já revisadas, PR
  https://github.com/renzooliveira/par-lint-cli/pull/1) e `naming/missing-type-suffix`, que acusa
  `src/facts/*.ts` por não terem sufixo Angular — é decisão de configuração, não defeito, e ficou
  deliberadamente de fora.

## De onde vieram os dois achados

Não vieram de review humana: o CI publica o SARIF do próprio par-lint, e o GitHub Advanced Security
comentou no PR #1. A análise do ref `refs/pull/1/merge` tem 345 resultados, nenhum `error` — os dois
consertados aqui são os únicos que se provaram **falsos positivos** e não ruído de estilo.

1. **`2d45fce` — `hygiene/dead-code-after-return` acusava `src/cli/commands/review.ts:152`.** A regra
   lê `source.split('\n')` linha a linha: `TERMINATOR_RE` casa o `return` da linha 151 e a linha 152,
   que abre com `&& (`, não era perdoada por `CONTINUATION_RE = /^\s*[.)`,]|^\s*\.\w/`. O conserto
   acrescenta `&` e `|` ao character class que já perdoava `.`, `)`, backtick e vírgula.
2. **`37f103e` — `hygiene/unused-import` acusava `type AstNode` em `src/facts/extract-typescript.ts:1`.**
   `match[1].split(',')` produzia o identificador `type AstNode`, então a busca de uso era
   `/\btype AstNode\b/` e nenhuma das dez assinaturas que usam `AstNode` no arquivo casava. O
   conserto tira o modificador com `.replace(/^type\s+/, '')` antes do tratamento de `as`.

## Onde procurar problema (não é checklist — é onde o risco mora)

- **O falso negativo que eu declaro e não consertei.** Ao ver uma continuação, a regra faz
  `afterTerminator = false` (`dead-code-after-return.ts:35-38`), então em

  ```ts
  return a
    && b;
  doSomething();   // realmente morto
  ```

  `doSomething()` não é reportado. Esse comportamento **é anterior** ao meu commit — já valia para
  as continuações `.`/`)` que a regra perdoava (um `.pipe()` multilinha, por exemplo). Verifique se
  procede que é preexistente e diga se você defende mantê-lo assim ou mudar o reset para preservar
  `afterTerminator`. Prove com sonda o que afirmar.
- **`&` e `|` sozinhos no character class.** A classe agora perdoa qualquer linha que abra com `&` ou
  `|`, não só `&&`/`||`. Procure TS válido em que uma linha assim seja código realmente inalcançável.
- **`^type\s+` é estreito o suficiente?** Um identificador chamado `typeGuard` ou `typeof` importado
  não pode ser mutilado pelo replace. Verifique a fronteira (`\s+` exige espaço) e o caso combinado
  `type Foo as Bar`.
- **Os fixtures novos provam o caso certo?** `fixtures/valid/hygiene/multiline-return.service.ts` e
  `inline-type-import.service.ts` vivem na pasta `valid/`, então o contrato deles é zero finding.
  Confirme que cada um fica **vermelho sem seu fix** (antes do `2d45fce` o primeiro dava 2 findings,
  um por operador) e que nenhum outro fixture mudou de resultado.
- **Efeito no self-scan.** As duas regras deviam sair de `src/` por completo. Se sobrou finding de
  qualquer uma delas, é achado.

## Verificação obrigatória (rode você mesmo, não confie no relato)

```bash
npm run typecheck                 # 0 erros
npm run build && npx vitest run   # 754 passed, 2 skipped — o build vem ANTES: os E2E usam dist/
node dist/index.js review --target . --output claude-context --severity error --max-issues 0
node dist/index.js review --target . --json --no-cache --severity warning \
  --rule hygiene/unused-import,hygiene/dead-code-after-return | jq -c '.findings|length'
```

O self-scan sai com `"issues": 0` e o último comando com `0`.

## Veredito

Termine com **ACCEPT** ou **REJECT** em linha própria. Para cada achado: severidade
(`[MAJOR]`/`[MINOR]`), `arquivo:linha`, por que importa e **como provar** — o comando ou a sonda que
demonstra o problema. Achado sem prova reprodutível não entra.
