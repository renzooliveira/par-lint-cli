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
mínima que já entrega valor era o conserto de `perf/sync-in-async-path` — **já feito**, e o que ele
custou corrige a estimativa registrada aqui antes: não era uma linha de `applicable_to`. Foram
quatro pontos, porque a linguagem não existia no produto: a tag `is_csharp` no `FileTag`
(`src/discovery/categorizer.ts`), a extensão em `SOURCE_EXTENSIONS`
(`src/discovery/scanner.ts`) — sem ela nenhum `.cs` chega ao motor —, o `applicable_to` da regra e
as fixtures na linguagem certa.

Armadilha que a review pegou e que vale para qualquer linguagem futura: a lista de extensões
existia **três vezes** — scan completo (`DEFAULT_INCLUDE`), scan incremental (`getChangedFiles`) e
o listener do `watch` (`WATCH_EXTENSIONS`). Habilitar só a primeira deixaria `review --incremental`
e `par-lint watch` silenciosamente cegos para C#. As três agora derivam de `SOURCE_EXTENSIONS`;
a próxima linguagem entra em um lugar só.

O que **não** custou nada: gramática. A regra casa expressão regular sobre o texto lido por
`readSource` (`src/adapters/ast-grep.ts`), então roda em `.cs` sem que o ast-grep precise conhecer
C#. Toda checagem desta onda que for puramente textual ou de linha herda esse caminho barato; as que
precisarem de estrutura é que vão exigir a gramática.

Limites conhecidos da primeira regra, aceitos no ACCEPT da review e válidos para toda checagem
textual desta onda: string verbatim (`@"..."`) e raw multilinha não têm estado próprio na limpeza de
linha; a pista de chamada de `.Result` não resolve tipo (`GetResponse().Result` de um envelope vira
falso positivo, `GetAsync(BuildUri(id)).Result` vira falso negativo por causa dos parênteses
aninhados); e a coluna do achado é medida sobre a linha já limpa, então desloca quando havia uma
string antes do padrão. Nenhum é corrigível sem árvore sintática — que é justamente o que o ADR 0002
não assume. As checagens estruturais desta onda são as que vão precisar da gramática.

Efeito colateral medido, não presumido: com `**/*.cs` no discovery, um projeto C# passa a ser
enumerado por inteiro e **só esta regra reage** — as 144 regras do catálogo declaram `applicable_to`
não-vazio e o runner exige correspondência de tag, então não há achado espúrio de regra TypeScript
sobre C#.
