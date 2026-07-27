# Onda de regras — plataforma C# / .NET

> Candidato **F29** do `.par/architecture/future-improvements.md`. Detalhamento de escopo; não
> autoriza execução.

## O problema

O item **5.3** do roadmap define o porte assim: *"habilitar as 43 regras agnósticas sobre `.cs`;
medir falso-positivo em código real"* (`roadmap.md:264`). As 43 vêm das categorias classificadas como
agnósticas — `domain`, `fp`, `duplication`, `hygiene`, `test`, `error`, `security`
(`roadmap.md:251`).

Cruzando essa lista com o que um projeto C# real produz de defeito, aparece o buraco: **nenhuma das
43 trata da plataforma**. Ciclo de vida de `IDisposable`, `async void`, o deadlock clássico de
`.Result` em contexto de requisição, escopo errado no contêiner de injeção — nada disso é princípio
de desenho, é comportamento de runtime da plataforma, e é onde o defeito C# realmente mora.

O resultado prático de 5.3 sem esta onda: o produto passa a rodar em `.cs` e devolve achados sobre
obsessão por primitivo e função longa. Correto, portável — e mudo sobre a metade dos problemas que
uma revisão C# competente encontra.

### A evidência que já está no repositório

`perf/sync-in-async-path` declara `applicable_to: ['is_typescript']`
(`src/rules/definitions/perf/sync-in-async-path.ts:18`), mas os padrões que procura (`:5-9`) são
`.Result`, `.Wait()` e `.GetAwaiter().GetResult()` — construções de .NET que não existem em
TypeScript.

Isso é mais do que um bug de classificação: é a **primeira regra da onda C# já escrita**, aplicada à
linguagem errada. Consertar o `applicable_to` e habilitar a regra sobre `.cs` são a mesma tarefa, e
ela já tem os três padrões certos.

## Checagens candidatas

Agrupadas pela mesma taxonomia que o inventário já usa. Nenhuma depende de tipo resolvido — todas são
estruturais, o que é o pré-requisito do ADR 0002 (gramática dinâmica, sem modelo semântico).

| Família | Checagem | Severidade |
|---|---|---|
| async | `async void` fora de manipulador de evento — não pode ser aguardado e engole exceção | error |
| async | `.Result` / `.Wait()` / `.GetAwaiter().GetResult()` sobre tarefa — deadlock em contexto de requisição | error |
| async | tarefa devolvida e nunca aguardada | error |
| async | token de cancelamento recebido e não repassado à chamada seguinte | warning |
| async | ausência de `ConfigureAwait(false)` em código de biblioteca | info |
| resource | objeto descartável sem `using` no mesmo escopo | error |
| resource | cliente HTTP instanciado por `new` dentro de método — exaustão de socket | error |
| resource | contexto de dados registrado como singleton no contêiner — escopo obrigatório é por requisição | error |
| resource | cache ou fluxo em memória sem política de descarte | warning |
| error | `catch` vazio ou capturando o tipo mais amplo sem registro nem repropagação | error |
| error | `throw e` dentro de `catch` — reinicia a pilha; o correto é `throw` | error |
| error | captura do tipo mais amplo onde existe tipo específico | warning |
| security | interpolação de string em consulta SQL | error |
| security | dado recebido passado a execução de processo ou API de arquivo sem validação | error |
| security | string de conexão literal no código-fonte | error |
| security | atributo de acesso anônimo em endpoint que muda estado | warning |
| security | ação que muda estado sem verificação de token anti-falsificação | warning |
| hygiene | supressão de aviso do compilador sem justificativa registrada | info |
| hygiene | bloco não seguro (`unsafe`) sem justificativa | warning |
| hygiene | tipo dinâmico fora de cenário de interoperabilidade | info |
| hygiene | operador de supressão de nulo usado de forma ampla | info |

## Como esta onda se relaciona com as outras

Metade das checagens acima **não é nova como princípio** — é a encarnação C# de famílias que F2 e
F21 já descrevem de forma agnóstica:

| Checagem C# | Família agnóstica correspondente |
|---|---|
| descartável sem `using` | `resource/acquire-without-release` (F2) |
| `.Result` / `.Wait()` | `async/blocking-in-async-path` (F2) |
| tarefa não aguardada | `async/floating-promise` (F2) |
| cache sem descarte | `resource/unbounded-collection` (F2) |
| captura ampla demais | `error/catch-too-broad` (F27) |
| interpolação em SQL | `security/query-built-by-concatenation` (F21) |
| dado recebido em execução de processo | `security/command-from-interpolation` (F21) |

Isso muda a ordem correta de execução: **F2, F21 e F27 antes do porte**. Cada família agnóstica
escrita primeiro chega no C# como configuração de padrão, não como regra nova. Fazer o inverso —
escrever a onda C# antes — produz sete regras duplicadas que depois teriam de ser fundidas.

O que sobra de genuinamente específico são as checagens de contêiner de injeção, de atributo de
autorização e de supressão de aviso do compilador: essas não têm correspondente agnóstico e são o
núcleo real desta onda.

## Relação com F5

F5 propõe cobertura temática como DoD do porte, sem dizer qual é a lista. Esta é a lista. Com ela,
o DoD do item 5.3 deixa de ser "43 regras rodando" e passa a ser "as famílias de defeito da
plataforma têm pelo menos uma regra cada" — critério que se verifica contando, não opinando.

## Esforço e destino

**L.** Destino: Eixo 5.3, com dependência de ordem (não de bloqueio) sobre F2, F21 e F27. A fatia
mínima que já entrega valor é o conserto de `perf/sync-in-async-path`: uma linha de `applicable_to`,
e a regra passa a valer na linguagem para a qual foi escrita.
