# Resultado R1 — cli-debug-residue-checks

## O que foi feito

- Adicionada a regra `hygiene/no-debug-log` com severity `warning`, aplicável a `.ts` exceto `.test.ts`/`.spec.ts`.
- Adicionada a regra `hygiene/unmapped-todo` com severity `warning`, aplicável a `.ts` incluindo testes.
- Registradas as duas regras em `src/rules/registry.ts`.
- Criados testes Vitest cobrindo os cenários pedidos no brief.

## TDD RED

Comando:

```bash
npx vitest run src/rules/definitions/hygiene/no-debug-log.test.ts src/rules/definitions/hygiene/unmapped-todo.test.ts
```

Output verbatim:

```text
 RUN  v4.1.5 /home/renzo/projects/par-systems/par-dev-tools-cli

 ❯ src/rules/definitions/hygiene/no-debug-log.test.ts (0 test)
 ❯ src/rules/definitions/hygiene/unmapped-todo.test.ts (0 test)

⎯⎯⎯⎯⎯⎯ Failed Suites 2 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  src/rules/definitions/hygiene/no-debug-log.test.ts [ src/rules/definitions/hygiene/no-debug-log.test.ts ]
Error: Cannot find module './no-debug-log.js' imported from /home/renzo/projects/par-systems/par-dev-tools-cli/src/rules/definitions/hygiene/no-debug-log.test.ts
 ❯ src/rules/definitions/hygiene/no-debug-log.test.ts:7:1
      5| import { parLintConfigSchema } from '../../../config/schema.js';
      6| import { categorizeFile } from '../../../discovery/categorizer.js';
      7| import { noDebugLogRule } from './no-debug-log.js';
       | ^
      8|
      9| const config = parLintConfigSchema.parse({ project: { name: 'test' } }…

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/2]⎯

 FAIL  src/rules/definitions/hygiene/unmapped-todo.test.ts [ src/rules/definitions/hygiene/unmapped-todo.test.ts ]
Error: Cannot find module './unmapped-todo.js' imported from /home/renzo/projects/par-systems/par-dev-tools-cli/src/rules/definitions/hygiene/unmapped-todo.test.ts
 ❯ src/rules/definitions/hygiene/unmapped-todo.test.ts:7:1
      5| import { parLintConfigSchema } from '../../../config/schema.js';
      6| import { categorizeFile } from '../../../discovery/categorizer.js';
      7| import { unmappedTodoRule } from './unmapped-todo.js';
       | ^
      8|
      9| const config = parLintConfigSchema.parse({ project: { name: 'test' } }…

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯


 Test Files  2 failed (2)
      Tests  no tests
   Start at  08:24:51
   Duration  236ms (transform 83ms, setup 0ms, import 0ms, tests 0ms, environment 0ms)
```

## GREEN das novas regras

Comando:

```bash
npx vitest run src/rules/definitions/hygiene/no-debug-log.test.ts src/rules/definitions/hygiene/unmapped-todo.test.ts
```

Output verbatim:

```text
 RUN  v4.1.5 /home/renzo/projects/par-systems/par-dev-tools-cli


 Test Files  2 passed (2)
      Tests  7 passed (7)
   Start at  08:26:32
   Duration  232ms (transform 91ms, setup 0ms, import 206ms, tests 24ms, environment 0ms)
```

## Suíte Vitest completa

Comando:

```bash
npx vitest run
```

Output verbatim:

```text
 RUN  v4.1.5 /home/renzo/projects/par-systems/par-dev-tools-cli

- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...
 ❯ src/integration.test.ts (7 tests | 1 failed) 243ms
     × registers all rules 14ms
- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...
- Loading configuration...

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  src/integration.test.ts > integration: full pipeline > registers all rules
AssertionError: expected [ Array(148) ] to have a length of 146 but got 148

- Expected
+ Received

- 146
+ 148

 ❯ src/integration.test.ts:19:36
     17|     const runner = new RuleRunner();
     18|     runner.registerMany(ALL_RULES);
     19|     expect(runner.registeredRules).toHaveLength(146);
       |                                    ^
     20|   });
     21|

⎯⎯⎯⎯⎯⎯⎯⎯


 Test Files  1 failed | 173 passed (174)
      Tests  1 failed | 679 passed (680)
   Start at  08:26:39
   Duration  11.95s (transform 11.52s, setup 0ms, import 31.98s, tests 17.58s, environment 28ms)
```

## DoD item a item

1. `git status --porcelain` mostra somente os 5 arquivos do boundary.

Status: atendido após a criação deste relatório. Evidência:

```text
 M src/rules/registry.ts
?? src/rules/definitions/hygiene/no-debug-log.test.ts
?? src/rules/definitions/hygiene/no-debug-log.ts
?? src/rules/definitions/hygiene/unmapped-todo.test.ts
?? src/rules/definitions/hygiene/unmapped-todo.ts
```

Observação: o próprio brief exige gravar este `result-r1.md`; esse arquivo não aparece em `git status --porcelain`.

2. As 2 regras seguem o molde de RuleDefinition das vizinhas e estão registradas no `registry.ts`.

Status: atendido. Evidência de diff:

```text
diff --git a/src/rules/registry.ts b/src/rules/registry.ts
index e524127..3786978 100644
--- a/src/rules/registry.ts
+++ b/src/rules/registry.ts
@@ -74,6 +74,8 @@ import { catchOnlyConsoleRule } from './definitions/error/catch-only-console.js'
 import { commentedOutCodeRule } from './definitions/hygiene/commented-out-code.js';
 import { unusedImportRule } from './definitions/hygiene/unused-import.js';
 import { deadCodeAfterReturnRule } from './definitions/hygiene/dead-code-after-return.js';
+import { noDebugLogRule } from './definitions/hygiene/no-debug-log.js';
+import { unmappedTodoRule } from './definitions/hygiene/unmapped-todo.js';
 import { constructorInjectionRule } from './definitions/component/constructor-injection.js';
 import { typeAssertionWithoutGuardRule } from './definitions/typescript/type-assertion-without-guard.js';
 import { mutatingArrayMethodRule } from './definitions/fp/mutating-array-method.js';
@@ -222,6 +224,8 @@ export const ALL_RULES: RuleDefinition[] = [
   commentedOutCodeRule,
   unusedImportRule,
   deadCodeAfterReturnRule,
+  noDebugLogRule,
+  unmappedTodoRule,
   constructorInjectionRule,
   typeAssertionWithoutGuardRule,
   mutatingArrayMethodRule,
```

3. Testes cobrem positivos, negativos, skip de teste no no-debug-log, `task_pattern` custom e regex inválida.

Status: atendido. Evidência: `2 passed`, `7 passed` no GREEN das novas regras.

4. `npx vitest run` completo verde.

Status: não atendido por bloqueio de boundary. A suíte falha somente porque `src/integration.test.ts` espera contagem hardcoded `146`, mas o registry correto agora tem `148`. Corrigir isso exigiria editar `src/integration.test.ts`, que está fora do boundary inviolável. Não removi regras existentes para mascarar a falha.

5. Nenhum commit criado (HEAD segue `dd2b5d7`).

Status: atendido. Evidência:

```text
dd2b5d7
```

## Limitações conhecidas

- `hygiene/no-debug-log` usa heurística por linha, não parser; ela ignora comentários de linha e strings quando detectáveis por contagem simples de aspas antes do match.
- A suíte completa requer atualizar a expectativa hardcoded em `src/integration.test.ts` de `146` para `148`, mas esse arquivo está fora do boundary deste brief.
