# Mandato de review — a ordem entre alias e modificador `type` (rodada 6)

Você é o revisor. Quem escreveu este código foi outro modelo (Opus, inline). Você **não corrige e
não commita** — você lê, verifica e emite veredito. Se quiser provar um achado, escreva uma sonda
temporária e apague-a antes de terminar.

## Repositório e escopo

- Repo: `/home/renzo/projects/par-systems/par-dev-tools-cli`, branch `docs/roadmap-fact-architecture`
- **Escopo exato:** o commit `eb09727` (`37f103e..HEAD`), diff pronto em
  `.par/delegations/fact-store-phase2/diff-r6.patch` (50 linhas). Toca
  `src/rules/definitions/hygiene/unused-import.ts`, seu teste e um fixture novo.
- **Fora de escopo:** `2d45fce` (a regra `dead-code-after-return`, aceita na rodada 5) e as fases 1-2
  do fact store.

## O que esta rodada corrige

É a resposta ao seu REJECT da rodada 5, e o achado foi reproduzido antes de aceito: uma sonda com
`import { type as importedType } from './module.js'` devolvia
`Import "as importedType" is not used in this file.`

O `.replace(/^type\s+/, '')` rodava **antes** do tratamento de `as`, então em `type as importedType`
ele comia o nome importado e sobrava `as importedType` como identificador. A ordem foi invertida:
pega-se o alias primeiro (`.split(/\s+as\s+/).pop()`) e só depois se remove o modificador — que nessa
posição só pode ser modificador.

## Onde procurar problema (não é checklist — é onde o risco mora)

- **A matriz de formas do especificador.** Verifique uma a uma, com sonda:
  `Foo` · `type Foo` · `Foo as Bar` · `type Foo as Bar` · `type as x` · `typeGuard` ·
  `typeof as importedTypeof` · `type` sozinho. Para cada, o identificador extraído tem de ser o nome
  que o corpo do arquivo realmente usa.
- **O caso patológico que eu declaro e não cobri:** `import { type as as as } from 'mod'`
  (modificador `type`, nome `as`, alias `as`). O `split(/\s+as\s+/)` não o desmonta corretamente —
  isso **é anterior** aos dois commits desta atividade, já valia antes do `37f103e`. Confirme que é
  preexistente e diga se defende cobri-lo em atividade separada.
- **O fixture prova o caso certo?** `fixtures/valid/hygiene/type-as-alias.service.ts` importa de
  `./tokens.js`, que não existe — a regra não resolve módulo, mas confirme que isso não muda o
  resultado nem entra no typecheck do projeto. E confirme que o fixture fica **vermelho** sem o fix
  (com `37f103e` ele reportava `as importedType`).
- **Regressão no que a rodada 5 aceitou.** O `inline-type-import.service.ts` e todos os outros
  fixtures têm de manter o resultado. Se algum mudou, é achado.

## Verificação obrigatória (rode você mesmo, não confie no relato)

```bash
npm run typecheck                 # 0 erros
npm run build && npx vitest run   # 755 passed, 2 skipped — o build vem ANTES: os E2E usam dist/
node dist/index.js review --target . --output claude-context --severity error --max-issues 0
```

O self-scan sai com `"issues": 0`.

## Veredito

Termine com **ACCEPT** ou **REJECT** em linha própria. Para cada achado: severidade
(`[MAJOR]`/`[MINOR]`), `arquivo:linha`, por que importa e **como provar** — o comando ou a sonda que
demonstra o problema. Achado sem prova reprodutível não entra.
