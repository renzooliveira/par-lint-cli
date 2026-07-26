# Mandato de review — fact store fase 2 (rodada 2)

Você é o revisor. Quem escreveu este código foi outro modelo (Opus, inline). Você **não corrige e
não commita** — você lê, verifica e emite veredito. Se quiser provar um achado, escreva uma sonda
temporária e apague-a antes de terminar.

## Repositório e escopo

- Repo: `/home/renzo/projects/par-systems/par-dev-tools-cli`, branch `docs/roadmap-fact-architecture`
- **Escopo exato:** os 5 commits `29e657a..HEAD` (`e181aa9`, `b556833`, `df1343a`, `dc5fdcf`,
  `0737d17`), diff pronto em `.par/delegations/fact-store-phase2/diff-r2.patch` (345 linhas).
- **Fora de escopo:** os 7 commits da fase 2 já revisados na rodada 1 (`c1ef4dd..29e657a`) e a fase 1
  inteira. Só volte neles se um achado desta rodada depender diretamente do que está lá.

## O que esta rodada corrige

São as três respostas ao seu próprio REJECT da rodada 1. Os três achados foram verificados por sonda
antes de aceitos; nenhum foi tomado pela descrição.

1. **`e181aa9` — raiz `self` em `law-of-demeter`.** `SELF_ROOT = 'this'` virou
   `SELF_ROOTS = new Set(['this', 'self'])`, restaurando a exclusão que a v1 fazia por regex.
2. **`b556833` — cadeias fluentes em `law-of-demeter`.** `RefFact` ganhou o campo `terminal` (a
   última propriedade que a cadeia alcança; igual a `prop` quando a cadeia tem um salto só). O
   extrator o preenche na primeira volta da dobra, que é a mais externa. A regra passa a descartar
   refs cujo `terminal` esteja em `pipe/subscribe/then/catch/finally`.
3. **`df1343a` — `method_signature` no extrator.** Entrou em `FUNCTION_KINDS` mapeado para `method`,
   de modo que assinatura de interface volta a `store.functions` e `primitive-obsession` a enxerga.
   Continua **sem owner** (só `method_definition` é membro que o corpo da classe declara), para não
   divergir do `methodCount` que a mesma classe reporta.
4. **`dc5fdcf` — `--rule` alcança abstenções.** `report.abstentions` passa pelo mesmo `ruleFilter`
   que já estreitava `report.findings`. Fixture novo em `e2e/fixtures/fact-rules-project/` e teste
   em `e2e/fact-rules.test.ts`.
5. **`0737d17`** — só documentação (`.par/features/fact-store/README.md`).

## Onde procurar problema (não é checklist — é onde o risco mora)

- **`terminal` está certo em toda forma de cadeia?** A dobra passa por `unwrap` (parênteses, `as`,
  `!`, `satisfies`, type assertion) e para em call/index/`new`/`await`. Verifique se `terminal`
  descreve mesmo o fim da cadeia em `(a.b).c.pipe()`, `a!.b.c.then()`, `(x as T).a.b.subscribe()`,
  `a.b[i].c.pipe()` e `a.b.c.pipe` sem chamada.
- **A exclusão fluente esconde violação real?** `FLUENT_TERMINALS` perdoa a cadeia inteira quando o
  último salto é fluente. Se `a.b.c.d.pipe()` deixa de ser reportado, isso é o comportamento da v1
  ou é excesso? Diga qual você defende, com o caso concreto.
- **`method_signature` mexeu no que não devia?** Confira `ClassFact.methodCount`, o `owner` de
  sobrecarga declarada dentro de classe (`method_signature` em `class_body`), e se alguma regra que
  lê `store.functions` passou a contar declaração sem corpo onde media implementação (`lineCount`
  de uma signature é 1).
- **`--rule` e os outros filtros.** `--category` e `--severity` continuam sem alcançar abstenções.
  Isso foi decisão consciente de escopo (só o filtro provado foi corrigido) — avalie se deixa o CLI
  incoerente e diga se isso é achado ou nota.
- **Testes que provam de verdade.** Cada teste novo deveria falhar sem seu fix. Verifique se falha.

## Verificação obrigatória (rode você mesmo, não confie no relato)

```bash
npm run typecheck                 # 0 erros
npm run build && npx vitest run   # 750 passed, 2 skipped — o build vem ANTES: os E2E usam dist/
node dist/index.js review --target . --output claude-context --severity error --max-issues 0
```

A afirmação registrada na spec é que as correções **não mudam o self-scan deste repo**:
`law-of-demeter` continua com 5 findings e `primitive-obsession` com 2 em `src/`. Verifique isso
com `--json --no-cache --severity info --category domain`, não pela contagem de `issues` do
`claude-context` (lá um grupo de ocorrências conta como um issue só).

## Veredito

Termine com **ACCEPT** ou **REJECT** em linha própria. Para cada achado: severidade
(`[MAJOR]`/`[MINOR]`), `arquivo:linha`, por que importa e **como provar** — o comando ou a sonda que
demonstra o problema. Achado sem prova reprodutível não entra.
