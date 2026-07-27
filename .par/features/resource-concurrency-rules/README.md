# Onda de regras — recursos, concorrência e erro

> Candidato **F2** do `.par/architecture/future-improvements.md`. Detalhamento de escopo; não
> autoriza execução.

## O problema

O conjunto de 148 regras TS cobre bem desenho de domínio, arquitetura, nomeação e a superfície
web/Angular. Três famílias de defeito, porém, estão praticamente descobertas — e são famílias que
aparecem em qualquer stack, não em nicho:

1. **Liberação de recurso** — nada garante que um recurso adquirido seja liberado em todos os
   caminhos, incluindo exceção.
2. **Operação assíncrona sem dono** — a promessa que ninguém observa, a chamada de rede sem prazo, a
   fila que cresce sem contrapressão.
3. **Tratamento de erro além do `catch` vazio** — `src/rules/definitions/error/` tem exatamente dois
   arquivos: `empty-catch.ts` e `catch-only-console.ts`. É a segunda menor categoria do projeto.

### O que existe hoje e por que não cobre

O inventário tem regras que *parecem* cobrir o tema, mas todas são específicas de framework:

| Regra existente | O que cobre | Por que não cobre a família |
|---|---|---|
| `perf/event-listener-without-dispose` | listener DOM sem remoção | ligado ao ciclo de vida de componente |
| `perf/listener-leak` | vazamento de listener | idem |
| `state/subscribe-without-cleanup` | subscription sem unsubscribe | RxJS |
| `signals/effect-without-cleanup` | effect sem cleanup | Angular signals |
| `rxjs/missing-error-handler` | `.subscribe()` sem `catchError` | RxJS — não alcança `Promise` |
| `rxjs/subject-never-completed` | Subject sem `complete()` | RxJS |

O princípio comum — *todo recurso adquirido precisa de caminho garantido de liberação* — nunca é
expresso diretamente. Ele existe apenas encarnado em seis instâncias de framework.

O caso de `perf/sync-in-async-path` merece nota própria. A regra declara
`applicable_to: ['is_typescript']` (`src/rules/definitions/perf/sync-in-async-path.ts:18`), mas os
padrões que ela procura (`:5-9`) são `.Result`, `.Wait()` e `.GetAwaiter().GetResult()` — construções
de .NET, que não existem em TypeScript. Na prática a família "bloqueio em caminho assíncrono" está
declarada e não coberta.

## Regras candidatas

Nomes provisórios. Todas sintáticas — nenhuma depende de tipo resolvido, o que é pré-requisito para
a portabilidade discutida abaixo.

### Concorrência e operação assíncrona

| Regra | O que detecta | Severidade sugerida |
|---|---|---|
| `async/floating-promise` | chamada que devolve `Promise` sem `await`, sem `.catch()` e sem `void` explícito | error |
| `async/io-without-timeout` | `fetch` / cliente HTTP sem `AbortSignal.timeout` nem operador de prazo no pipe | warning |
| `async/unbounded-queue` | acumulador de trabalho pendente sem limite nem descarte | warning |
| `async/blocking-in-async-path` | chamada síncrona bloqueante (`*Sync` de I/O, `execSync`) dentro de função `async` | error |

A última substitui a cobertura que `perf/sync-in-async-path` declara e não entrega. Ao entrar, essa
regra precisa ser reconciliada — recategorizada ou removida, não duplicada.

### Recursos

| Regra | O que detecta | Severidade sugerida |
|---|---|---|
| `resource/acquire-without-release` | recurso obtido sem `finally` nem `using` no mesmo escopo | error |
| `resource/unbounded-collection` | `Map`/`Set` de escopo de módulo que só recebe `set`/`add`, nunca `delete`/`clear` | warning |
| `resource/held-beyond-use` | recurso aberto antes e fechado muito depois da operação que serve | info |

### Erro

| Regra | O que detecta | Severidade sugerida |
|---|---|---|
| `error/rethrow-without-cause` | `throw new Error(...)` dentro de `catch` sem repassar `{ cause }` | warning |
| `error/exception-as-control-flow` | `throw` cujo único consumidor é um `catch` que devolve valor default | warning |

**Deliberadamente fora:** "capturar tipo amplo demais". Em TypeScript o valor capturado é `unknown`
por padrão desde o `useUnknownInCatchVariables`, então a regra que faz sentido em linguagens de
exceção tipada não tem análogo aqui.

## Por que esta onda antes do porte multi-linguagem

O `roadmap.md:251` classifica 43 das 148 regras como **agnósticas** — princípio de desenho puro, sem
nada de web — e são elas que o Eixo 5 herda sobre `.cs` a custo zero de reescrita.

Todas as nove regras propostas acima caem nessa classe. Escrevê-las **antes** do item 5.3 muda o
denominador do porte: em vez de habilitar 43 regras sobre C#, habilita 52, sem nenhum trabalho
adicional de portabilidade. Escrevê-las depois significa fazer o porte duas vezes.

Vale o contrário também: se a decisão for que o Eixo 5 não avança, a onda continua justificada pelo
gap em TypeScript. Ela não depende do porte para pagar.

## Restrições de implementação

- **Sobre fatos, nunca sobre regex.** As regras entram pelo contrato `FactRule`
  (`src/facts/rule.ts`), com abstenção declarada quando o fato necessário não estiver disponível.
  Escrever qualquer uma delas por varredura de linha reintroduz o D3 (`roadmap.md:72-78`) numa
  categoria nova, logo depois de o Eixo 4 tê-lo removido de outra.
- **Sem exceção de calibração no código.** Qualquer lista de identificadores ou caminhos isentos vai
  para configuração, conforme o D4 (`roadmap.md:80-87`).
- **Fatos possivelmente ausentes.** `resource/acquire-without-release` e
  `error/exception-as-control-flow` dependem de saber a estrutura de blocos `try`/`catch`/`finally`,
  e as cinco tabelas atuais (`functions`, `params`, `classes`, `fields`, `refs`) não a expõem. Isso
  precisa ser verificado antes de fechar escopo — pode implicar tabela nova, o que muda o esforço da
  onda de M para L.

## Definição de pronto proposta

- Nove regras implementadas sobre o contrato de fatos, com abstenção declarada e testada.
- Cada regra com fixture pareada em `fixtures/violations/` e `fixtures/valid/`.
- Self-scan do próprio repositório executado e os achados triados: cada um vira correção ou
  supressão justificada — regra nova que dispara em massa no próprio código é sinal de calibração
  errada, não de dívida descoberta.
- Suíte verde, `typecheck` em zero.
