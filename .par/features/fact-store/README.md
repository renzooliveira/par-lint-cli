# Fact store — extração única, regras como consulta

> Porta única da feature. Detalha o **Eixo 4** de `.par/architecture/roadmap.md`.
> Decisão arquitetural em `.par/adr/0001-facts-before-rules.md`.
> Status: **fase 1 entregue** (2026-07-26) — store, extrator TS e query em `src/facts/`.
> Nenhuma regra migrada; a fase 2 abre o contrato `FactRule`.

## Problema

Hoje cada regra recebe o arquivo cru e o interpreta por conta própria:

```ts
// src/engine/runner.ts:24
run(file: CategorizedFile, config: ParLintConfig, cwd: string): Promise<Finding[]>;
```

Isso produz quatro consequências medidas (D1–D5 no roadmap):

1. **Extração duplicada por regra.** 120 das 148 regras chamam `readSource` e refazem, cada uma, sua
   própria interpretação do arquivo. A `rootCache` do adapter (`src/adapters/ast-grep.ts:18`)
   memoriza o parse, mas só 2 regras a alcançam via `findPattern`.
2. **Precisão limitada pela linha.** Regras estruturais viram varredura textual com contagem de
   chaves (`src/rules/definitions/domain/feature-envy.ts:96-104`), o que quebra em qualquer
   construção multilinha.
3. **Calibração dentro do código.** Exceções como `SKIP_OBJECTS` e `SKIP_FILE_RE`
   (`feature-envy.ts:6-7`) não são configuráveis e isentam código do próprio projeto.
4. **Confiança e abstenção inexpressáveis.** A regra devolve `Finding[]` e nada mais — não há onde
   dizer "isto é heurístico" nem "não consegui avaliar".

Nenhuma dessas se resolve regra a regra. Todas decorrem do mesmo contrato.

## Desenho

### Três camadas, com I/O em uma só

```
  arquivo  ──▶  EXTRATOR  ──▶  fact store  ──▶  REGRA  ──▶  { findings, abstentions }
              (único I/O)      (em memória)    (função pura)
              1× por arquivo                    N× por arquivo, custo marginal
```

- **Extrator**: único ponto que toca disco e parser. Reaproveita `getRoot`
  (`src/adapters/ast-grep.ts:39-46`) — o parse já é memoizado, falta consumi-lo.
- **Fact store**: tabelas normalizadas, em memória, por arquivo.
- **Regra**: função pura sobre o store. Sem `fs`, sem `cwd`, sem regex, sem parse.

A regra deixar de receber `cwd` tem um efeito colateral desejável: uma regra passa a não ter
como ler ou escrever nada fora dos fatos que recebeu. O isolamento vira propriedade da assinatura,
não de confiança no autor — relevante se regras de terceiros forem suportadas um dia.

### Schema de fatos (proposta inicial, a validar na fase 1)

| Tabela | Campos | Serve a |
|---|---|---|
| `functions` | `id, name, owner, kind, line, endLine, paramCount, lineCount, complexity` | perf, domain, fp |
| `params` | `functionId, name, typeText, isPrimitive, position` | primitive-obsession, data-clumps |
| `refs` | `functionId, root, prop, depth, line` | law-of-demeter, feature-envy, temporary-field |
| `classes` | `id, name, line, methodCount, fieldCount` | god-class, anemic-entity |
| `fields` | `classId, name, typeText, line` | anemic-entity, temporary-field |
| `imports` | `from, to, kind: value \| type, line` | arch/layer-violation, circular (fase 5) |

**Restrição de projeto:** nenhum campo pode ser específico de TypeScript. `typeText` é string opaca;
`kind` é vocabulário fechado. Se o schema absorver detalhes do parser TS, a portabilidade do Eixo 5
morre no primeiro commit.

**Normalização obrigatória:** o receptor implícito é sempre `this` na tabela `refs`, qualquer que
seja a linguagem de origem. Extratores futuros traduzem para essa forma.

**Validado na fase 1 (review externo):** `kind` usa `lambda`, não `arrow` — o nome do nó da gramática
TS fica só no mapeamento do extrator. `owner` carrega o **id** da classe, não o nome, porque um
arquivo pode ter duas classes homônimas, e uma closure escrita dentro de um método não é membro
declarado da classe. Só o `method_definition` recebe owner: uma lambda em inicializador de campo ou
em bloco `static` fica com `owner: null`, o que mantém `methodCount` e a visão de classe de acordo.
**Em aberto para a fase 2:** se uma regra precisar tratar `handler = () => {}` como comportamento da
classe, é `methodCount` que muda junto — não o owner sozinho.

### Contrato de regra

```ts
interface FactRule {
  id: string;
  version: string;
  evidence_class: 'arithmetic' | 'structural' | 'heuristic' | 'candidate';
  principle: string;
  abstains_on: string[];                       // motivos declarados
  evaluate(q: FactQuery, opts): {
    findings: Finding[];
    abstentions: Abstention[];
  };
}
```

**`abstains_on` é contrato verificável:** todo motivo emitido em `abstentions` precisa constar da
lista declarada. Um teste genérico sobre o registro inteiro garante isso — a regra não pode inventar
um motivo em runtime.

### Tiers de evidência → confiança derivada

Resolve D1. `confidence` deixa de ser constante em `src/engine/finding.ts:40-41` e passa a derivar
de `evidence_class`:

| Classe | Confiança | Banda | Significado |
|---|---|---|---|
| `arithmetic` | 1.0 | `confident_positive` | contagem exata (linhas, parâmetros, complexidade) |
| `structural` | 0.9 | `confident_positive` | forma no AST (cadeia de acesso, assinatura) |
| `heuristic` | 0.6 | `uncertain` | razão/limiar calibrado (feature envy, god class) |
| `candidate` | 0.35 | `uncertain` | indício fraco; sempre `review-suggested` |

A confiança nunca é escrita à mão pela regra — é derivada da classe declarada. Isso impede a
regressão que criou o D1.

## Mapa das 12 regras `domain/` → fatos necessários

Ordem de migração da fase 3, das mais simples às mais dependentes de agregação:

| Regra | Fatos que consome | Classe | Nota |
|---|---|---|---|
| `primitive-obsession` | `params` | structural | hoje perde assinatura multilinha |
| `law-of-demeter` | `refs.depth` | structural | cadeia fluente (`.a().b()`) deixa de ser falso positivo por construção |
| `temporary-field` | `fields` + `refs` | structural | |
| `data-clumps` | `params` agrupados por assinatura | structural | precisa de agregação cross-função |
| `middle-man` | `functions` + `refs` | structural | |
| `anemic-entity` | `classes` + `fields` + `functions` | heuristic | |
| `array-as-collection-anemic` | `fields` + `refs` | heuristic | |
| `feature-envy` | `refs` agrupados por raiz + `this` | heuristic | razão `foreign/(foreign+own)` substitui limiar absoluto |
| `inappropriate-intimacy` | `refs` cross-classe | heuristic | |
| `external-mutation` | `refs` + atribuição | structural | requer flag de escrita em `refs` |
| `speculative-generality` | `classes` + `functions` | candidate | |
| `runtime-state-check` | `refs` + `functions` | heuristic | |

`feature-envy` merece atenção especial: o limiar absoluto atual (`props.size > threshold`,
`feature-envy.ts:48`) dispara em método grande que lê muito do próprio estado. A razão entre acesso
externo e acesso próprio suprime esse falso positivo sem perder o verdadeiro — e é exatamente o
tipo de cálculo que exige o store, porque depende de contar `this` junto.

## Fases

### Fase 1 — Store e extrator (4.1)

- Extrator TS sobre `getRoot` do adapter existente; **não** introduzir novo parser
- Tabelas `functions`, `params`, `refs`, `classes`, `fields`
- `FactQuery` com acesso indexado (`byFunction`, `accessProfile`, `byClass`)
- Testes unitários do extrator com fixtures que incluam **assinatura multilinha**

**DoD:** extrator produz o store para as fixtures existentes; nenhuma regra migrada ainda; 681
testes verdes; `extract_ms` medido e registrado por arquivo no profiling já existente.

**Entregue em 2026-07-26.** `src/facts/schema.ts` (5 tabelas), `src/facts/extract-typescript.ts`,
`src/facts/query.ts` (`byFunction`, `byClass`, `accessProfile`) e `src/facts/store.ts` (cache por
`content_hash`). O adapter passou a expor a raiz parseada — `findPattern` reduz cada match a texto e
posição, que é justamente a estrutura de que o extrator precisa. 717 testes verdes.

Ajustes de rota encontrados no código durante a execução:

- A derivação de `confidence` a partir de `evidence_class` (descrita abaixo como fase 2) **já estava
  entregue** pelo item 0.2 do Eixo 0: `src/engine/finding.ts` tem `EVIDENCE_TIERS` e `createFinding`
  já deriva confiança e banda. O D1 está fechado; a fase 2 encolheu para o contrato e as abstenções.
- `extract_ms` fica **no store**, não no runner: nenhuma regra consome fatos ainda, e extrair durante
  um scan real compraria o número ao preço de trabalho que ninguém usa. O campo flui para o `by_tool`
  do relatório assim que o runner passar a extrair de verdade.

**Baseline de custo** (sequencial, 193 arquivos de `src/`, mediana de 3 corridas): 6.123 fatos,
dos quais 4.581 `refs`; mediana 1,68 ms/arquivo, p95 6,12 ms, máximo 21,38 ms, 513 ms somados.

A primeira medição da fase deu 5.505 fatos e 378 ms. O aumento tem **duas causas distintas**, e não
convém creditá-lo só a uma: os acessos que a dobra de cadeia descartava e que o review recuperou
(o revisor mediu essa parcela em 354 `refs` no snapshot da rodada 2), e os fatos do próprio código
que os consertos acrescentaram a `src/` — o extrator cresceu, e ele também é medido.

**Dívida deixada em aberto** — dois limites do extrator verificados por sonda na 3ª rodada de review
e conscientemente não corrigidos, porque nenhuma regra da fase 2 depende deles:

1. **Expressão de classe não produz `ClassFact`.** `const C = class Named { m() {} }` sai com
   `classes: []` e `m` com `owner: null`, porque o walk só reconhece `class_declaration`. Quem
   consultar classes precisa saber que uma classe atribuída a um binding é invisível ao store.
2. **`(a, b).x` e `import('pkg').x` não produzem `ref`.** `rootOf` não nomeia sujeito para o
   operando de `sequence_expression` nem para a raiz de um import dinâmico, e o acesso é descartado
   inteiro em vez de virar ref sem raiz. Há **uma ocorrência real** em `src/`
   (`src/cli/commands/init.ts:27`, `await import('node:fs').then(...)`), cujo `.then` está fora das
   4.581 `refs` da baseline — quando `law-of-demeter` migrar na fase 3, contará um acesso a menos ali.

### Fase 2 — Contrato e tiers (4.2)

- `FactRule` registrável no `RuleRunner` ao lado de `RuleDefinition` (coexistência)
- `confidence` derivada de `evidence_class` em `createFinding`
- `Abstention` no tipo de retorno e no `claude-context`
- Teste genérico: todo motivo de abstenção consta do `abstains_on` da regra

**DoD:** duas regras piloto (`primitive-obsession`, `law-of-demeter`) migradas e verdes; achados
saem com confiança variável; abstenções aparecem no output.

**Entregue em 2026-07-26.** `src/facts/rule.ts` (`FactRule`, `Abstention`, `FactRuleContext`),
execução no `RuleRunner`, bloco de abstenções no `claude-context` e as duas regras piloto sobre
fatos. 743 testes verdes.

Decisões que o código obrigou a fechar:

- **`evaluate(ctx)` recebe store e query juntos**, não `evaluate(q, opts)` como o rascunho acima.
  A `FactQuery` resolve **por id** e não enumera nada; uma regra precisa varrer todas as funções
  (`primitive-obsession`) ou todos os refs (`law-of-demeter`). Inflar a query com métodos de
  enumeração só duplicaria as tabelas que o store já expõe.
- **Fact rules rodam fora do cache de arquivo.** O `FileCache` guarda apenas `Finding[]`, então uma
  regra pulada num cache hit perderia suas abstenções e o output passaria a depender de o cache
  estar quente — variação que não é propriedade do código lido.
- **`law-of-demeter` declara `abstains_on: []`.** Com a profundidade contada e a cadeia dobrada no
  extrator, não sobra caso em que ela não possa decidir. A abstenção honesta que lhe falta depende
  da dívida do item 2 acima: enquanto um acesso sem sujeito nomeável for descartado em vez de virar
  ref sem raiz, a regra não recebe o sinal de que existe algo que ela não pôde julgar.

**Efeito medido da migração** (`src/`, sem cache): `law-of-demeter` 6 → 5 achados,
`primitive-obsession` 3 → 2, `confidence` 0,6 → 0,9 nas duas. Os três achados que sumiram eram
falsos positivos da regex — uma string de versão lida como cadeia, um parâmetro tipado com objeto
cujas palavras primitivas foram contadas, e uma assinatura com um único primitivo real. Um achado
novo apareceu: `checkLayerViolation`, de assinatura multilinha, que a leitura por linha nunca viu.

**O que a rodada 1 de review devolveu** — REJECT com 3 achados, os três verificados por sonda antes
de aceitos. A migração mudou comportamento em dois pontos onde prometia mudar só de substrato, e o
CLI deixou um resultado fora do filtro:

1. **`self` voltou a ser receptor** (`e181aa9`). A v1 o excluía ao lado de `this`; a regra sobre
   fatos só excluía `this`, então uma closure que liga o receptor como `self` passou a denunciar o
   próprio acesso.
2. **Cadeia fluente voltou a ser exceção** (`b556833`). A v1 excluía cadeias terminadas em
   `pipe/subscribe/then/catch/finally`. Um `ref` só nomeava o primeiro salto a partir da raiz, então
   a regra não tinha como ver onde a cadeia terminava. `RefFact` ganhou `terminal`: o fato diz onde
   a cadeia acaba, e a política de quais terminais perdoar fica na regra.
3. **Assinatura de interface voltou ao store** (`df1343a`). O extrator só coletava declarações com
   corpo, então `method_signature` sumia de `store.functions` e `primitive-obsession` deixava de ver
   a superfície de contrato — que é justamente onde a obsessão por primitivos importa.
4. **`--rule` alcança abstenções** (`dc5fdcf`). O filtro só estreitava `report.findings`, e uma
   varredura pedida para uma regra ainda entregava a abstenção de outra.

**A rodada 2 confirmou as cinco correções e devolveu dois MINOR, ambos nascidos do quarto commit.**
O revisor mutou cada conserto (`self`, `terminal`, exclusão fluente, `method_signature`, `--rule`) e
viu o teste correspondente falhar, então os testes prendem o comportamento em vez de passar por
acaso. Os dois achados eram do CLI, não das regras:

5. **O resumo voltou a contar o que a lista contém** (`274912c`). Filtrar `report.abstentions` sem
   recalcular `summary.total_abstentions` deixava o relatório em contradição consigo mesmo — lista
   vazia ao lado de resumo dizendo uma. As contagens passaram a ser montadas de uma vez a partir das
   listas como ficaram, o que também encerrou a quinta mutação externa de `summary` que
   `domain/external-mutation` acusou como erro no self-scan.
6. **`--category` e `--severity` alcançam abstenções** (`f59f7ba`). Limitar o conserto a `--rule` foi
   decisão de escopo declarada ao revisor, e ele rebateu com razão: se a abstenção é resultado do
   scan, ela responde aos três filtros. Como ela não carrega categoria nem severidade próprias,
   ambas são lidas de volta da regra que se absteve. **Consequência prática:** o comando padrão
   (`--severity error`) deixa de exibir abstenções de regras `info` — inclusive a de
   `primitive-obsession` em `src/engine/runner.ts`, que só aparece agora com `--severity info`.

**A rodada 3 devolveu um MINOR, e ele cobrava o que a correção 5 tinha deixado de fora.**

7. **A última banda do resumo entrou na conta** (`955f6ee`). `by_confidence_band` era o único campo
   que a reconstrução do summary não recalculava: atravessava pelo spread `...report.summary` e
   seguia descrevendo findings que o filtro havia removido — `--category arch` no fixture devolvia
   lista vazia ao lado de `{uncertain: 3, confident_positive: 1}`. Contá-lo no mesmo laço das outras
   contagens fecha o caso; **remover o spread fecha a classe**, porque `ReportSummary` tem exatamente
   os seis campos que a reconstrução atribui, então um sétimo campo futuro falha no typecheck em vez
   de sobreviver calado ao filtro.

**A rodada 4 fechou a fase com ACCEPT.** O revisor reconstruiu o comportamento anterior por sonda e
viu o teste novo ficar vermelho com `{uncertain: 3, confident_positive: 1}`; comparou os seis campos
do `summary` antes e depois da remoção do spread para confirmar que nenhum desapareceu do JSON; e
rastreou os consumidores — nem os formatters nem o comando `summary` leem `by_confidence_band`, só o
JSON cru.

**Efeito das correções no self-scan: nenhum.** `law-of-demeter` segue com 5 achados e
`primitive-obsession` com 2 em `src/`, porque aqui não há alias `self`, cadeia fluente nem interface
de 4 primitivas. O valor está nos projetos que o par-lint analisa, onde `.pipe()` é rotina. 752
testes verdes.

### Fase 3 — Migração de `domain/` (4.3 + 4.4)

- As 12 regras na ordem da tabela acima
- Exceções hardcoded (D4) movidas para configuração, com default preservando comportamento atual
- Cada regra migrada mantém seu `.test.ts` original passando **antes** de ganhar testes novos

**DoD:** 12 regras avaliando sobre fatos; zero `SKIP_*` no código de regra; construtor multilinha
detectado (teste de regressão explícito para D3); 681+ testes verdes.

#### 3ª regra migrada — `domain/temporary-field`

Uma regra por atividade. O schema ganhou três campos, todos porque a regra precisava de um fato que
não existia, e em todos a política ficou na regra — a mesma separação que `RefFact.terminal`
estabeleceu na fase 2:

| Fato | Por que a regra precisava | O que a regra faz com ele |
|---|---|---|
| `FunctionFact.parentId` | um `this.x` escrito dentro de closure perdia o método a que pertence | sobe até o frame que a classe declara antes de contar |
| `FieldFact.initCall` | campo que o injetor preencheu era indistinguível de campo que a classe constrói | perdoa `inject(...)` |
| `FieldFact.decorators` | campo que o framework lê pelo decorator não pode virar variável local | qualquer decorator encerra a questão |
| `RefFact.classId` | acesso escrito em outra classe era indistinguível de acesso à classe julgada | só conta a referência que a classe do campo contém |

**Medido em `fixtures/`: 19 → 28 achados.** Comparando por `arquivo:linha`, **saiu um** alvo: o campo
`_count`, que alimenta outro campo (`count = this._count.asReadonly()`) e por isso nunca poderia ser
local. **Entraram dez**, todos de cegueira da varredura por linha: campo declarado **depois** do
primeiro método era invisível (o laço só reconhecia declaração enquanto nenhum método tinha sido
visto) e campo cujo nome carrega `$` não casava o regex de declaração — `action$`, `state$`,
`users$`. Outros **dois seguem reportados nas mesmas linhas com a mensagem corrigida**: o regex de
declaração de método casava `for (…) {` e `if (…) {`, então `taskMap` era "usado no método `for`" e
`orders` "no método `if`" — hoje são `enrichTasks` e `filterOrders`. O achado em
`@HostBinding('class.active') isActive` apareceu e foi removido pelo terceiro fato, não por exceção
ad-hoc.

O `SKIP_FIELDS` da regra virou `skip_fields` na configuração, com os quatro nomes de hoje como
default (D4). O invariante de registro está no teste de integração: 145 regras clássicas + 3 fact
rules — a soma é o que tem de continuar inteira.

**A rodada 7 devolveu REJECT com seis achados, todos confirmados por sonda antes de qualquer
correção.** Os quatro de comportamento nasceram do mesmo lugar: a regra passou a ler fatos, mas
ainda perguntava a eles menos do que precisava saber.

8. **A subida por closures parava tarde demais** (`4f9f05c`). `owningFunction` subia até o frame mais
   externo, então uma classe escrita dentro de uma fábrica tinha todo método lido como a própria
   fábrica — um frame que classe nenhuma declara, o que a regra trata como construção e nunca
   reporta. Parar no primeiro frame que uma classe declara (`!current.owner` no laço) preserva o caso
   que o `parentId` existia para resolver: a closure dentro do método continua subindo até ele.
9. **O injetor alcançado pelo namespace escapava** (`2ade40e`). `initCall` guarda o callee inteiro,
   então `core.inject(Repo)` gravava `core.inject` e não casava o conjunto `{inject}` — o regex
   anterior, `/\binject\s*\(/`, aceitava a forma. Comparar o último segmento devolve o que o fato
   sempre soube.
10. **Getter e setter contavam como método** (`b6d1152`). Só o construtor era reconhecido como membro
    em que um campo não vira variável local, mas um accessor roda de novo a cada leitura: a local
    seria reconstruída em cada acesso, o que é outro tempo de vida, não o mesmo código mais curto.
11. **Uma classe vizinha silenciava a outra** (`0d0ac46` + `0d09a51`). Os `refs` casavam só por nome,
    então o inicializador de campo de uma segunda classe — `readTemp = () => this.tempResult` — subia
    para um frame sem dono e ligava o bail de construção do campo da **primeira** classe. O fato novo
    `RefFact.classId` responde onde o acesso está escrito, que é diferente de qual membro o declara,
    e o `enclosingClass` do walk sobrevive a toda fronteira menos outra classe.

Os dois achados restantes eram de prova e de registro, não de comportamento: o teste do bail de
construção não o matava por mutação (o campo já não tinha usuário nenhum, então o guard nunca era o
responsável — hoje o caso tem um método usando o campo, e remover `usedOutsideMembers ||` deixa o
teste vermelho), e o parágrafo da medição acima contava como falso positivo removido dois achados que
seguem reportados nas mesmas linhas, com a mensagem corrigida.

**Efeito das correções na medição de `fixtures/`: nenhum** — os 28 achados são os mesmos, arquivo por
arquivo e linha por linha. Nenhum fixture tem classe dentro de função, accessor sobre backing field,
`inject` namespaceado ou duas classes com campo homônimo; o que as correções fecham são casos que a
suíte agora cobre e o corpus não continha.

**A rodada 8 devolveu REJECT com dois MAJOR, e os dois cobravam o preço do fato novo.** Ambos foram
reproduzidos por sonda antes da correção:

12. **A classe entregue como valor não abria classe** (`bafb6fc`). Só `class_declaration` criava
    `ClassFact`, então `return class { … }` deixava os próprios campos fora das tabelas **e** dava à
    classe externa o `classId` dos acessos internos — o campo da externa ganhava um segundo usuário
    que não era dela e sumia junto. A sonda mediu 2 achados na forma declarada contra 0 na forma
    expressa. O reconhecimento passou a ser por conjunto de kinds, e como a palavra-chave `class`
    carrega o mesmo kind da expressão que ela abre, o que separa as duas é ter corpo.
13. **`this` escrito fora de toda classe deixou de contar** (`fa63951`). O filtro novo descartava todo
    ref cuja classe não fosse a do campo, e `null` não é a classe do campo: uma função com receptor
    explícito (`function reset(this: Processor)`) alcança a instância legitimamente e passou a ser
    ignorada, o que fez a regra recomendar variável local para um campo usado de fora. Onde o acesso
    está escrito responde a qual classe ele pertence, não qual objeto o `this` é — então só o ref
    escrito em **outra** classe é descartado, e o de fora volta ao bail conservador.

O revisor confirmou nesta rodada, por mutação, que os oito mecanismos da rodada 7 têm teste que morre
sem eles, e mediu o custo da extração em +1,12% sobre 40 arquivos — dentro do ruído.

**A rodada 9 devolveu ACCEPT, sem MAJOR nem MINOR.** As três correções da rodada 8 morreram por
mutação: remover o guard de corpo do `isClass` derruba três testes, remover o kind `class` derruba
exatamente as duas regressões de classe-expressão, e restaurar o filtro antigo de `classId` deixa
vermelho o teste do receptor externo. Sondas de classe aninhada — dentro de método, de campo
estático, de decorator e de outra classe-expressão — preservaram `ClassFact`, `FieldFact.classId`,
`FunctionFact.owner`, `RefFact.classId`, `fieldCount` e `methodCount`. O custo pareado sobre 40 ASTs
aquecidas ficou em +1,88%, compatível com o +1,12% já documentado. O único ponto anotado é o
trade-off aceito do bail: um `this.<campo>` de objeto literal pode esconder um verdadeiro positivo,
mas o store não tem como provar o receptor dinâmico, e contá-lo recriaria o falso positivo que
`fa63951` fechou.

**Estado ao fim da regra:** 773 testes (2 skipped), self-scan em 0 issues, `fixtures/` em 28 achados
e 16 testes no `.test.ts` da regra. Próxima da fila: `data-clumps`.

#### 4ª regra migrada — `domain/data-clumps`

A primeira regra que **não precisou de fato novo**: `store.params` já respondia tudo. A migração
(`3a592d4`) trocou `RuleDefinition` por `FactRule` e moveu o registro para `ALL_FACT_RULES`,
levando `integration.test.ts` de 145/3 para 144/4 — a soma 148 é o invariante. A régua desta regra é
`--target src` (**3** achados: `adapters/ast-grep.ts:68`, `engine/runner.ts:28`,
`engine/yaml-loader.ts:109`), porque `fixtures/` é cego para ela.

**A rodada 10 devolveu REJECT com 2 MAJOR e 2 MINOR, e os quatro procediam.** `09a85f6` tirou o
callback anônimo da contagem — duas arrows anônimas viravam `2 functions ((anonymous), (anonymous))`,
que o regex antigo nunca produzia. `ea61ab9` matou a explosão quadrática: duas funções de 100
parâmetros davam 4.851 achados, uma por janela. `ba0fd9e` deu força de mutação ao `.sort()`, que
sobrevivia sem teste que escrevesse os parâmetros em ordens diferentes. `ed06f5c` removeu um guard
que o laço de janelas já garantia.

**A rodada 11 devolveu REJECT com 2 MAJOR, e o colapso da rodada 10 foi longe demais nos dois.**
`2befce9`: agrupar por conjunto de tomadores e guardar só o combo mais largo perdia grupos
**incomparáveis** — `alpha(a,b,c,m,w,x,y,z)` e `beta(a,b,c,n,w,x,y,z)` reportavam só `(w, x, y, z)`.
Agora só cai o combo **contido** em outro. `0099fcf`: pular todo `kind === 'lambda'` também apagava
a arrow que um `const` nomeia, que é função de domínio como outra qualquer; o skip passou a exigir
`name === ANONYMOUS_FUNCTION`, constante extraída para o schema em `ef0b207` porque o literal vivia
três vezes dentro do extrator e nada fora dele reconhecia o valor.

**As rodadas 12-14 foram todas sobre a mesma pergunta: quem nomeia uma arrow.** A 12 mostrou que o
`hint` morria um nível abaixo do declarador, então `((…) => …) as Handler` chegava anônimo —
`aca4585` passou a propagá-lo pelos `TRANSPARENT_KINDS`, conjunto que o arquivo já enumerava. A 13
mostrou que a enumeração estava incompleta: faltava `instantiation_expression` (`3977fed`). A 14 não
achou comportamento novo errado — achou que o teste da 13 não protegia a **posição** do operando
(trocar `'first'` por `'last'` deixava os 785 testes verdes e corrompia todo ref através de uma
instantiation, fechado em `127f26d`) e que o comentário afirmava, falsamente, que todo wrapper é
apagado na emissão: `(a + b) * c` mantém os parênteses. `8746bd5` devolveu ao comentário o critério
verdadeiro — o wrapper deixa o **sujeito idêntico**, não desaparece.

**Deixado fora por decisão explícita:** arrow nomeada por **campo de classe** e por **propriedade de
objeto** continua anônima. Não é propagação de hint, são fontes de nome novas
(`public_field_definition`, `pair`), com raio nas 7 regras que leem `FunctionFact.name`. Fica como
item próprio da fila. Verificado que **não é regressão**: o regex pré-migração exigia `\w+` colado no
`(`, então nenhuma dessas formas casava — o único caso que ele pegava era `const alpha = async (…)`,
e por acidente, capturando a palavra `async` como nome da função.

**A rodada 15 devolveu ACCEPT, sem MAJOR nem MINOR.** O revisor mutou `'first'`↔`'last'` nos seis
wrappers: as quatro mutações com dois filhos nomeados morreram, e as duas sobreviventes
(`parenthesized_expression`, `non_null_expression`) são equivalentes porque os dois lados designam o
mesmo filho único. Seis mutações adicionais em `unwrap()` foram todas detectadas pela suíte, e a
emissão real confirmou o comentário corrigido.

**Estado ao fim da regra:** 786 testes (2 skipped), self-scan em 0 issues, `src/` em 3 achados pela
régua da regra e **341 achados somando todas as regras — o mesmo número de antes da migração**, o que
mede que mexer no extrator não moveu nenhuma das outras 6 regras que leem `FunctionFact.name`.
Próxima da fila: `middle-man`.

#### 5ª regra migrada — `domain/middle-man`

Era uma `RuleDefinition` com dois regexes: um reconhecia método pela assinatura em UMA linha, o outro
reconhecia delegação por `return this.x.y(`. Virou `FactRule` lendo `functions` + `refs` + `params` +
`fields`. Foi **a migração mais cara da fase até aqui — nove REJECTs seguidos (r16 a r24), e ACCEPT
na r25** — e a razão é a mesma nas nove: a pergunta "este método é um repasse puro?" tem uma cauda
longa de formas
em que o TypeScript escreve trabalho próprio, e cada rodada revelou outra camada dela. As três
rodadas do meio mostraram a segunda cara do problema: **a correção de uma rodada é a fonte dos
achados da seguinte**, sempre por ser aplicada em um só dos caminhos que precisavam dela.

**A r16 devolveu REJECT com 4 MAJOR**, todos procedentes, fechados em `81b28e5` e `f58b54c`. **A r17
devolveu REJECT com 4 MAJOR + 1 MINOR** e o usuário decidiu **ampliar o schema** em vez de aceitar as
limitações: nasceram `ParamFact.assignedTo` (`fa9519a`), que é o que faz um membro ser um colaborador
entregue de fora em vez de nome que coincide, e `FunctionFact.statementCount` (`3a9c1f6`). **A r18
devolveu REJECT com 6 achados** — try/catch, switch e ternário passavam como repasse, o que criou
`FunctionFact.branchCount` (`ccf8bc5`); `assignedTo` correlacionava texto e ganhou guardas
(`3a1940f`); e uma classe expressa passou a herdar o nome do declarador (`307b413`).

**A r19 devolveu REJECT com 6 MAJOR + 3 MINOR — todos confirmados por sonda própria antes de qualquer
correção**, e foi a rodada que mostrou onde o modelo de fatos ainda não alcançava:

| # | Achado | Como foi fechado | Commit |
|---|---|---|---|
| 1 | `assignedTo` perdia membros: o pós-processamento pulava o parâmetro assim que ele afirmava algo | passou a acumular, sem repetir | `17b27dc` |
| 2 | identificador no default do destructuring virava binding do parâmetro | a coleta de nomes não desce no lado direito | `a69cbef` |
| 3 | parâmetro-property com default era afirmado como colaborador externo | default não afirma origem — a mesma linha que já exclui `??=` | `fa4b061` |
| 4 | shadow em bloco posterior e isolado apagava atribuição válida anterior | shadowing virou léxico: desce com o walk, vale só no bloco que declara | `c62dcad` |
| 5 | trabalho próprio dentro dos argumentos do repasse passava batido | **fato novo** `FunctionFact.ownCallCount` — chamada a nome simples não deixa ref | `acf015b` |
| 6 | `?.` não contava como decisão | `optional_chain` entrou nos nós de decisão | `0041e21` |
| 7 | `label:` escondia N statements atrás de um | a contagem atravessa label e bloco nu | `2c6c895` |
| 8 | `branchCount` cobrava do corpo as decisões escritas nos defaults da assinatura | a contagem para na assinatura, e volta a valer no corpo de um closure ali dentro | `da77327` |

Os achados 5 e 7 são os que importam para o desenho: **"1 statement + 0 branches + 1 ref" não define
repasse puro.** `this.svc.create(validate(input))` conta um statement, nenhuma decisão e um ref — e
mesmo assim o método molda a pergunta antes de passá-la adiante. Chamada a nome simples não gera
`RefFact` nenhum, então nada nos fatos existentes a enxergava; foi preciso um fato novo. `passThrough`
tem hoje **seis condições**, e a sexta é essa.

**Achado 9 — não é dívida deste código, é o argumento do fact store.** `arch/class-too-many-fields`
acusou uma classe `"handed"` que não existe: a regra é `mode: regex`, faz `source.match(/class\s+(\w+)/)`
sobre o texto cru, e o primeiro match cai dentro de um **comentário** ("A class handed back as a
value…"). O mesmo padrão apareceu de novo durante a medição: `fp/redundant-lambda` usa
`\((\w+)\)\s*=>\s*(\w+)\(\1\)` **sem âncora de fim**, então acusa de redundante
`(d) => kindOf(d) === 'variable_declarator'`, que não é. As duas são exatamente o tipo de regra que a
fase 4 existe para substituir — ficam como item de fila, não como correção desta rodada.

**A r20 devolveu REJECT com 5 MAJOR + 4 MINOR — os nove procedem**, e o padrão dos MAJOR é o mesmo:
cada um é uma correção da r19 aplicada em UM dos caminhos que precisava dela.

| # | Achado | Como foi fechado | Commit |
|---|---|---|---|
| 1 | `ownCallCount` contava a assinatura, embora o schema prometa "calls the body makes" | a guarda `!inSignature` que o `branchCount` já aplicava na linha ao lado | `0579061` |
| 2 | parâmetro defaultado ainda era afirmado por assignment explícito do corpo | parâmetro com default não entra em `bound`, e o pós-processamento pula o que não acha | `ec7dfad` |
| 3 | o conjunto de shadowing vazava através de fronteira de função | zera ao abrir função, como `decided` e `inSignature` já faziam | `b739505` |
| 4 | `namesDeclaredIn` registrava a string `"{ service }"`, e não via função/classe declarada | os nomes vêm do pattern; declarações que se nomeiam entram no conjunto | `6ff047e` |
| 5 | `try/finally` escondia N statements atrás de um | a contagem atravessa o `try` e o `finally` | `c3d25df` |
| 6-9 | quatro mutantes sobreviveram à suíte completa | um teste para cada, e cada um morre sem sua guarda | `92c45c1` |

O achado 1 é o mais instrutivo da rodada: **a sexta condição, criada na r19 para matar falso positivo,
criou um falso negativo por conta própria** — `a(x = prepare())` marcava trabalho que o corpo não faz,
e o repasse passava a se esconder atrás dele. Fatos que medem regiões diferentes da mesma função
(`branchCount` no corpo, `ownCallCount` na função inteira) não compõem.

**Onde o revisor apontou certo e prescreveu demais:** ele pediu que a contagem atravessasse
`try/catch` e `try/finally`. Atravessar o `catch` foi tentado e **quebrou um teste da r18** — e o teste
estava certo: o comentário de `statementsIn` declara que *"what a decision holds is the decision's"*, e
`catch_clause` é decisão. Atravessar só `try` e `finally` mantém `try/catch` lendo como `if/else` lê —
um statement, uma decisão. A correção que valeu foi a que a política existente sustentava, não a
prescrita.

**A r21 devolveu REJECT com 2 MAJOR + 1 MINOR, e os dois MAJOR eram defeitos da própria correção do
achado 4 da r20** — a coleta de nomes declarados estava errada nas duas pontas. `patternNames` descia
em `computed_property_name` e tomava como declarado o nome que uma chave computada apenas *lê*, de
modo que `const { [key]: local }` custava ao parâmetro `key` a atribuição legítima; e
`SELF_NAMED_DECLARATIONS` listava só as duas formas mais simples, deixando generator, classe abstrata
e enum creditarem um local ao parâmetro que ele sombreia. O MINOR era o ramo que exclui o lado
direito de um default, implementado e sem teste. Os três fecharam em `c171aad`.

**Onde o revisor errou o caso, não o achado:** ele incluiu `namespace service {}` entre as formas que
reproduziriam o sintoma. Dentro de um bloco de função isso não é sintaxe válida — `tsc` responde
**TS1235** ("a namespace declaration is only allowed at the top level of a namespace or module"), e o
parser lê a linha como `expression_statement`, sem declaração nenhuma. `internal_module` ficou fora do
conjunto pelo mesmo motivo que o `with` ficou fora de `GROUPING_KINDS`: não pertence ao domínio
válido. As outras três variantes procediam e entraram.

**O que a r21 confirmou como sólido**, atacando de propósito: o reset de `shadowed` na fronteira de
função **não** produziu o falso positivo procurado; a guarda de `bound` tem um falso negativo apenas
quando o default nunca retorna (um IIFE que só lança), preço aceito porque prová-lo exigiria análise
de fluxo; `GROUPING_KINDS` passou nas quatro combinações, inclusive `try` aninhado em `finally`; e
`ownCallCount` mantém as chamadas de um closure escrito no default. As formas de pattern pedidas —
rest, aninhamento, renomeado com default, `for (const { x } of …)`, `catch ({ code })` — passaram.

**A r22 devolveu REJECT com 1 MAJOR — e ele procede**, verificado por sonda antes de qualquer
correção: `namesDeclaredIn` não via os nomes que uma **declaração de recurso** toma. A gramática
escreve `using service = make()` como `expression_statement > assignment_expression`, com a
palavra-chave como token anônimo à frente do binding, e `await using` põe ainda um `await_expression`
no meio; nenhum dos dois é `lexical_declaration`, então o bloco passava direto e creditava ao
parâmetro sombreado o que o recurso recebeu. O controle com `const` na mesma sonda devolvia
`assignedTo: []` corretamente, o que isola o defeito nas duas formas novas. Fechou em `793bd43`.

**Por que este caso não é o `namespace` da r21:** o argumento estrutural é o mesmo — o parser lê a
linha como `expression_statement` — mas a conclusão se inverte, porque o que decidiu lá foi a
**validade**, não a forma do nó. `namespace` em bloco de função é TS1235; `using` e `await using`
compilam com `tsc --strict` (verificado, exit 0). Pertencer ao domínio válido é o critério, e aqui ele
manda incluir.

**A sonda achou o que a review não pediu:** removida a guarda da palavra-chave, **o mutante sobreviveu
à suíte inteira**. Faltava o controle de que uma escrita comum a um nome que o bloco nunca declarou
segue sendo a atribuição que este fato existe para registrar — sem ele, ler toda atribuição como
declaração silenciaria justamente o caso contado. O teste entrou junto, e agora os dois mutantes
(guarda da palavra-chave e descida no `await`) morrem.

**A r23 devolveu REJECT com 2 MAJOR + 1 MINOR — e é a terceira rodada seguida em que o achado nasce
da correção da anterior.** O MAJOR que procede é o `sequence_expression`: uma declaração que segura
vários recursos, `using first = make(), service = make()`, é escrita como **uma sequência**, e a
sonda mostrou o detalhe que decide o desenho — **a gramática põe a palavra-chave só no primeiro
declarador**, de modo que todos os seguintes são indistinguíveis de uma atribuição comum. Descer na
sequência testando o token em cada filho pegaria `first` e perderia exatamente `service`, que é o
caso do defeito. O que faz dos demais declarações é o statement que o primeiro abre. Fechou em
`92aa4b8`, junto com o MINOR.

**O MINOR eram dois mutantes vivos**, ambos confirmados sobrevivendo à suíte inteira antes de
qualquer correção: remover a guarda de `expression_statement` — que faria um recurso declarado na
cabeça de um `for` sombrear o nome também **depois** do loop, quando ele já é do bloco de novo — e
devolver o par em vez do lado esquerdo, que tomaria como declarado o nome que o inicializador apenas
*lê*. Entraram duas âncoras, e hoje morrem os cinco mutantes das decisões do helper.

**Achado recusado no escopo, não no fato — `for (using item of items)`.** O revisor mediu certo:
essa forma compila com `tsc --strict` e sai com `branchCount: 0` onde `for (const item of items)`
sai com 1. Mas **não é defeito deste diff, e não é corrigível lendo a árvore**. Esta gramática não
parseia a construção: o `for` inteiro vira um nó **`ERROR`**, com o corpo esparramado nele, sem
`for_in_statement` nenhum para contar. Medido nos dois lados — `a848873` (antes da 1ª correção do
`using`) e `HEAD` produzem `branchCount: 0` **idêntico** para o mesmo fixture. É a mesma família da
limitação já declarada de `using` como identificador ou parâmetro, que também gera árvore com
`ERROR`. Reconhecer um `for` dentro de um `ERROR` exigiria casar forma sobre texto quebrado — o
padrão que a fase 4 existe para eliminar, não para introduzir.

**A r24 devolveu REJECT com 1 MAJOR — e ele procede, pela quarta rodada seguida nascendo da correção
da anterior.** Nada segura o `await` colado à palavra-chave: um comentário escrito entre os dois é
filho do `await_expression` por direito próprio, **à frente** do assignment, e sem nó `ERROR` nenhum —
logo fora da limitação já declarada para o que a gramática não parseia. Tomar o primeiro filho como o
binding achava o comentário e passava batido por uma declaração que o bloco fez às claras. A sonda
mediu o dano **maior do que a review relatou**: numa sequência ele custa *todos* os recursos, não um,
porque sem declaração que abra o statement a palavra-chave nunca é encontrada e cada nome volta a ler
como atribuição comum — `first` escapava junto com `service`. Fechou em `e6ff41a`, filtrando o
comentário na descida pelo `await`, com a mesma forma que o arquivo já usa para contar statements.

**A sonda delimitou a correção antes de escrevê-la:** o buraco é só entre `await` e `using` (comentário
de bloco, de linha ou vários). As posições vizinhas já estavam certas — antes do statement, entre
declaradores da sequência, e depois da palavra-chave, todas devolvendo `[]` corretamente — e
`service = await make()` segue creditado, que é a âncora contra a correção virar sobre-crédito.

**Nota do revisor, fora do fundamento dele e ainda em aberto:** `using service: Disposable = make()`
também produz crédito falso, mas por outro caminho — essa forma gera nó **`ERROR`** e o `left` aponta
para `Disposable`, não para `service`. Cai na limitação já declarada; o ponto legítimo é que a lista
de limitações não menciona anotação de tipo.

**A r25 devolveu ACCEPT, e fechou a regra.** O revisor reproduziu tudo, rodou sonda própria de 12
cenários e foi ao ponto que mais importa: **restaurou o mutante** — `namedChildren(node)[0]` — e
confirmou que os dois testes novos o matam **independentemente**, um voltando a creditar `svc` e o
outro creditando `svc` e `other` de uma vez. A pergunta que rendeu os achados das quatro rodadas
anteriores foi respondida na raiz: a gramática instalada declara **exatamente um filho de expressão**
para `await_expression`, e comentário é o único filho nomeado extra que formas válidas produzem —
não há mais camada escondida entre o `await` e o assignment. Chamada aguardada, assignment
parentizado, sequência comum e `service = await make()` seguem fora, barrados pela guarda do kind ou
pela checagem do token.

Ele também **não contestou a classificação da anotação de tipo**, e reforçou com o argumento que
faltava: as árvores de recuperação são instáveis — conforme a forma do tipo, `field('left')` aponta
para partes diferentes da anotação, o assignment pode desaparecer, e um mesmo nó `ERROR` pode
conter vários identificadores. Não há caminho estrutural geral sem depender da recuperação de erro.

**Estado ao fim da regra:** 872 testes (2 skipped), typecheck em 0, self-scan em 0 issues. Validação
fim-a-fim pela CLI sobre as fixtures do revisor, repetida após a r20 e de novo após a r21: os
**5 falsos positivos seguem sumidos** e os **2 falsos negativos seguem detectados**.

**Dívida declarada, e ela cresceu de novo:** a régua completa de `src/` está em **359** contra o
baseline **341** de `f58b54c` — **+18**, todos abaixo de `error` (o self-scan bloqueante segue em 0).
Os achados somados pelas r22 e r23 são ambos `functional/prefer-readonly-parameter`, sobre
`resourceBindingsIn` e `declaratorAssignment` — 24 → 26 ocorrências da mesma regra no arquivo. Todos
os helpers recebem o nó do mesmo jeito, e marcar só os novos os faria os únicos destoantes entre 26.
O revisor da r23 examinou e concordou com a decisão.
O único achado somado pela r24 é `fp/redundant-lambda` sobre o filtro de comentário — 5 → 6
ocorrências, e a linha que a correção deliberadamente copiou (o mesmo predicado, na contagem de
statements) **já era uma delas** antes deste diff. É a família que o usuário já decidiu manter fora
de escopo enquanto não tiver âncora.
O `walk` foi de 95 para **118 linhas** e `extract-typescript.ts` de 562 para **mais de 720**, com
`arch/god-file` acusando tanto as linhas quanto a contagem de funções — que subiu de novo nesta
rodada, com `patternNames`. Refatorar o `walk` exige mandato próprio e já foi adiado **três** rodadas;
é a primeira coisa da fila antes da 6ª regra. **Paga logo em seguida — ver abaixo.**

**Medição — o método importa:** só vale clone git real + `--no-cache`. `git archive` perde o `.git` e
medir com cache reaproveita resultado velho; foi assim que a r18 produziu um número que não reproduzia.

### Dívida do `walk` — paga

Adiada por quatro rodadas, atacada em atividade própria depois do ACCEPT da r25. O `walk` tinha
**129 linhas (máx 60)** e **complexidade ciclomática 21 (máx 10)** — e não era dívida cosmética: era
o nó onde nasceram os nove REJECTs seguidos da 5ª regra.

**O que decidiu o desenho:** o `walk` depende de **27 símbolos** do módulo — é o topo da árvore de
dependências e usa quase tudo. Movê-lo para outro arquivo exigiria exportar 27 helpers privados,
trocando um arquivo grande por acoplamento explícito em 27 pontos. A decomposição ficou no mesmo
arquivo, em **oito extrações, uma por commit**, da folha para o núcleo.

**Resultado:** `walk` de **129 para 17 linhas**, `perf/long-function` e
`perf/high-cyclomatic-complexity` eliminados. O que sobrou nele é a ordem e nada mais — cada fato que
o nó declara, depois a mesma caminhada sobre o que ele segura. A recursão continua por último, que é
o invariante que o refactor não podia quebrar: `toRefFact` marca `consumed` para os nós abaixo lerem,
e uma recursão que subisse inverteria a semântica da cadeia de members.

**A prova de equivalência não foi a suíte, foi `fixtures/`:** os **1417** achados medidos antes da
primeira extração saíram idênticos ao fim — `diff` vazio sobre a lista `arquivo:linha:regra`, não só
o total igual. Total igual com linhas trocadas seria regressão disfarçada. Os 872 testes, o typecheck
em 0 e o self-scan em 0 acompanham.

**O produto acertou sobre o próprio código, e errou logo em seguida.** A primeira decomposição passava
`(node, nodeKind, scope, state)` para as oito funções e a régua saltou para **388 (+29)**. A regra
`domain/data-clumps` apontou exatamente isso — "aparecem juntos em 8 funções, considere criar um
tipo". Criado o tipo `Visit`, a régua caiu para **364 (+5)**: `data-clumps` zerou e
`prefer-readonly-parameter` voltou de 47 para 26. **Mas `typescript/function-too-many-params` continua
acusando 7 funções de ter "4 parâmetros" quando elas têm um só** — ela conta os campos do
destructuring. É defeito de regra, da mesma família de `fp/redundant-lambda` e
`arch/class-too-many-fields`, e a ironia é que ela pune a solução que a `data-clumps` pediu. Item de
fila da fase 4; o destructuring fica, porque piorar a legibilidade para satisfazer regra quebrada é o
avesso do que este produto existe para fazer.

**O que ficou para a atividade seguinte:** `arch/god-file` acusava **935 linhas** (o arquivo cresceu
com a documentação das funções novas) e **35 funções** (eram 27). Dividir o arquivo em camadas foi
tratado como atividade separada, decidida assim pelo usuário no intake — **paga logo em seguida, ver
abaixo.**

### Divisão em camadas — paga

Atacada na atividade seguinte ao ACCEPT da review do `walk`. `extract-typescript.ts` de **935 para
246 linhas** e de **35 para 9 funções**; `arch/god-file` **eliminado** para o arquivo (os dois
achados sumiram; o que resta na régua é o `engine/yaml-loader.ts`, que é outro arquivo).

**O desenho saiu do próprio teto da regra.** A tentação era juntar as 24 constantes de kind num
`kinds.ts` — mas `arch/god-file` tem teto de **15 exports**, e 24 dispararia do outro lado a mesma
regra que estávamos eliminando. Então cada constante desceu junto da camada que a lê, e só as
compartilhadas são exportadas. Pilha acíclica, entry fora do subdiretório como em `src/cli/index.ts`:

| Arquivo | Linhas | Funções | Responsabilidade |
|---|---|---|---|
| `facts/extract-typescript.ts` | 246 | 9 | os 7 visitantes, o `walk` e o ponto de entrada |
| `facts/typescript/scope.ts` | 265 | 5 | `Tables`/`Scope`/`State`/`Visit`, shadowing, propagação |
| `facts/typescript/function-facts.ts` | 215 | 9 | `FunctionFact` / `ParamFact` |
| `facts/typescript/ast-node.ts` | 104 | 7 | helpers genéricos de `AstNode` |
| `facts/typescript/ref-facts.ts` | 96 | 2 | cadeias de member → `RefFact` |
| `facts/typescript/class-facts.ts` | 62 | 3 | `ClassFact` / `FieldFact` |

Nenhum importador mudou: `store.ts` e a suíte continuam lendo `./extract-typescript.js`.

**Prova de equivalência — o mesmo SHA da rodada anterior:** `fixtures/` em **1417** achados, `diff`
vazio, SHA-256 `cb1aad86…` **idêntico ao que o revisor externo mediu antes da divisão**. A saída do
extrator não mudou uma linha. 872 testes, typecheck 0 e self-scan 0 acompanham.

**A régua subiu de 364 para 371 (+7), e nenhuma das três causas é regressão.** O grosso dos achados
só mudou de arquivo — `prefer-readonly-parameter` segue em 26, `function-too-many-params` em 7,
`redundant-lambda` em 6, `mutating-array-method` em 5, `law-of-demeter` em 4. O saldo:

- **`naming/missing-type-suffix` +5**, um por arquivo novo: a regra quer `.service.ts`/`.component.ts`,
  convenção que este CLI não segue em lugar nenhum — `query.ts`, `rule.ts` e o próprio
  `extract-typescript.ts` já a violavam antes. Renomear para `ast-node.service.ts` seria absurdo.
- **`domain/inappropriate-intimacy` +3**: 16 referências a `Scope` e 16 a `State` a partir do entry,
  mais 11 a `AstNode` em `function-facts`. Aqui a regra acerta o fato — o acoplamento sempre existiu,
  e era invisível enquanto tudo morava num arquivo só. É o mesmo trade-off já registrado no `walk`:
  o arquivo grande escondia o que a divisão torna explícito.
- **`fp/let-reassignment` +1 — e este é achado novo contra o próprio produto.** A regra guarda as
  declarações num `Map` **por nome** (`let-reassignment.ts:21-27`), então declarações homônimas em
  funções diferentes colapsam numa só. O arquivo antigo tinha **três** `let current` (linhas 574, 594
  e 622) e a regra reportava **um**. Hoje as mesmas três estão em dois arquivos e cada um reporta o
  seu. O código não piorou: a medição ficou menos errada. **Um god file estava mascarando achados** —
  o que significa que a régua histórica subconta arquivos grandes. Mesma família de
  `typescript/function-too-many-params` e `fp/redundant-lambda`; item de fila da fase 4.

**Review externa — ACCEPT, e uma lacuna que sobra.** Nenhum defeito bloqueante em `aa9206a..43cd789`.
A equivalência foi provada de forma mais forte que o `fixtures/`: as **63 declarações de topo** do
arquivo original correspondem às 63 atuais sem alteração textual depois de normalizar o modificador
`export`, e os **124 comentários** formam um multiconjunto idêntico. A medição pareada do bundle de
produção deu diferença mediana de **+0,21%**, com 20 de 40 pares positivos e intervalo interquartil
cruzando zero — sem regressão de `extract_ms`, que é critério de rejeição declarado nos riscos.
**O que não passou:** um ciclo artificial criado por re-export, comportamentalmente equivalente,
sobreviveu a typecheck, build, 872 testes e self-scan. A pilha entregue foi verificada acíclica por
leitura, mas **nada no projeto impede uma regressão reintroduzir ciclo** — a aciclicidade das camadas
depende hoje de revisão estrutural humana. Item de fila da fase 5, que já é a dona do assunto.

### Fase 4 — DSL declarativa (4.5)

- `select` / `where` / `group_by` / `having` sobre as tabelas
- Sucessora do modo `regex` do YAML (50 das 59 regras YAML usam esse modo hoje)
- Migração opcional e gradual; o modo `regex` permanece até paridade

**DoD:** ao menos 5 regras YAML expressas sobre fatos, com paridade de achados verificada contra a
versão regex.

### Fase 5 — Tabela `imports` (4.6)

- `kind: value | type` distinguido na extração
- Destrava `arch/layer-violation` e detecção de dependência circular transitiva por consulta
  recursiva sobre o grafo
- Fecha a lacuna aberta pela divisão em camadas: hoje um ciclo criado por re-export atravessa
  typecheck, build, suíte e self-scan sem ser detectado, então a aciclicidade de
  `facts/typescript/` não tem guarda automatizada

**DoD:** dependência circular detectada em fixture com ciclo de 3 arquivos; `import type` não conta
como dependência de valor.

## Decisões abertas

1. ~~**Escopo do store: por arquivo ou por projeto?**~~ **Fechada na fase 1: por arquivo.** Regras
   cross-file (`cross_file` em `src/engine/runner.ts:23`) e a fase 5 continuam precisando de visão
   de projeto — a tabela `imports` será acumulada à parte, sem mudar o escopo do store.
2. **Persistência.** O store é sempre em memória, ou vale materializar para permitir consulta
   entre execuções? Só ganha relevância se a fase 5 exigir grafo de projeto inteiro. Não decidir
   antes disso — a agregação `group_by`/`having` da fase 4 é expressável em memória.
3. ~~**Unidade de cache.**~~ **Fechada na fase 1: o `content_hash` chaveia o store**
   (`src/facts/store.ts`), reusando o `hashFile` de `src/engine/cache.ts`. O parse é invalidado uma
   vez por execução, então um store chaveado por caminho seria reconstruído a cada run mesmo para
   arquivos intocados. Encaminha o item 2.4 do roadmap.

## Riscos

| Risco | Mitigação |
|---|---|
| Schema absorver detalhes de TS e inviabilizar o Eixo 5 | Revisão explícita do schema na fase 1 contra a restrição declarada acima |
| Migração alterar comportamento silenciosamente | Teste original da regra roda **antes** de qualquer teste novo; diff de achados sobre um projeto real |
| Coexistência de dois contratos virar permanente | Fase 3 tem DoD de categoria completa; categoria migrada não volta |
| Custo de extração crescer com o schema | `extract_ms` registrado por arquivo desde a fase 1; regressão de perf é critério de rejeição |
