# Integração write-time — análise no instante da escrita

> Candidatos **F13**, **F16** e **F17** do `.par/architecture/future-improvements.md`. Os três
> respondem à mesma pergunta por ângulos diferentes: **como a evidência chega ao agente**. F13 trata
> do momento, F16 do conteúdo, F17 do canal. Detalhamento de escopo; não autoriza execução.

## O problema

A hipótese declarada do projeto é que um agente trabalha melhor recebendo evidência estruturada em
vez de sendo mandado "procurar problemas" (`README.md:9`). Os quatro caminhos de invocação que
existem hoje entregam essa evidência sempre **depois**:

| Caminho | Quando dispara | Quem consome |
|---|---|---|
| `review` | quando alguém pede | quem pediu |
| `watch` | ao salvar arquivo | terminal humano (`formatConsole`) |
| `hook` | no pre-commit | quem está commitando |
| `ci` | no pipeline | o pipeline |

O momento de maior valor não está na lista. É o instante em que o agente **acaba de escrever o
arquivo** — antes de seguir para o próximo, antes de o erro se propagar para o código que vem
depois, quando o custo de corrigir é uma edição e não um refactor.

Existe também um caso que nenhum dos quatro cobre: o agente que faz o achado desaparecer sem
corrigir o código, adicionando supressão inline ou afrouxando a configuração. O produto tem
supressão inline (`// par-lint-disable-next-line`) justamente porque ela é legítima; o que falta é
tornar seu **surgimento** visível.

## Pré-requisito medido

Hoje não existe invocação por arquivo. `src/cli/commands/review.ts:57` resolve `--target` como
diretório e o entrega como `cwd` ao scanner, que varre por glob (`src/discovery/scanner.ts:37`,
`globby(include, { cwd })`). Não há caminho para "analise apenas este arquivo".

Isso é o primeiro item de escopo, e ele tem valor próprio mesmo que o resto não avance — `watch` e
o hook de pre-commit também reanalisam mais do que precisam.

## Proposta

**1. Modo de arquivo único.** `review --file <path>`, com saída mínima e sem varredura de
diretório. As regras cross-file precisam de tratamento explícito: abstenção declarada quando o
escopo não permite responder, usando o vocabulário que já existe em `src/facts/rule.ts`. Silêncio
seria pior que abstenção, porque o consumidor leria ausência de achado como ausência de problema —
exatamente o D5 (`roadmap.md:89-93`) que o Eixo 4 resolveu.

**2. Contrato de saída para consumo por agente.** O `claude-context` já é o formato certo, mas foi
desenhado para relatório de projeto: traz `scan` com contagem de arquivos, agrupamento por
`file+rule`, corte por `--max-issues`. Num único arquivo recém-editado, quase tudo isso é
sobrecarga. Um perfil enxuto do mesmo formato — mesmo schema, campos de agregação omitidos — evita
criar um sexto formato de saída.

**3. Guarda de supressão.** Tornar visível quando uma supressão nasce: comentário
`par-lint-disable` novo no arquivo analisado, ou mudança no bloco `rules:` da configuração que
desabilita regra ou rebaixa severidade. Não é proibição — supressão justificada é uso previsto. É
registro: o achado sumiu por correção ou por supressão?

**4. Latência como requisito, não como consequência.** Um caminho que roda a cada edição tem
orçamento de tempo apertado. A referência disponível é a extração de fatos: mediana de 1,68 ms por
arquivo, p95 de 6,12 ms (`roadmap.md:215-217`). O que não está medido é o overhead fixo por
invocação — carregar configuração, montar o registro de regras, subir o processo Node. Esse número
precisa ser medido **antes** de fechar o desenho, porque ele decide entre invocação por processo e
um modo servidor persistente.

## Decisões abertas

1. **Processo por edição ou processo persistente.** Depende inteiramente da medição de overhead do
   item 4. Se o custo fixo dominar, invocar o CLI a cada edição é inviável e o desenho muda para um
   modo de serviço — que é outra ordem de complexidade.
2. **Quem faz a chamada.** O hook de ferramenta vive na configuração do agente, não neste
   repositório. O escopo aqui termina na interface: o produto expõe o modo de arquivo único; a
   ligação com o agente é integração, e provavelmente documentação em `init-claude-md`.
3. **Relação com o cache.** O cache é por arquivo e por `content_hash`, o que favorece este caminho;
   falta verificar se o custo de abrir e validar o cache compensa num run de um arquivo só.

## Por que vale

É a única ideia do backlog que muda **quando** a evidência chega, e não o que ela contém. Todas as
outras melhoram o achado; esta melhora o momento — e o valor de um achado cai rápido com o tempo
entre escrever e receber.

---

## F16 — Delta por edição: a mudança melhorou ou piorou?

### O problema

Todo output nosso é um **estado**: estes são os achados agora. Um agente que acabou de editar um
arquivo precisa de outra informação — **direção**. A edição introduziu problema, resolveu problema,
ou passou ao largo?

A diferença é prática. Diante de uma lista de sete achados num arquivo que ele acabou de tocar, o
agente não sabe quais são dívida herdada e quais ele mesmo acabou de criar. Tende a uma de duas
falhas: tentar consertar tudo, saindo do escopo da tarefa, ou ignorar tudo, inclusive o que
introduziu.

### O que já existe

Duas das três peças estão prontas. `src/cli/commands/diff.ts:13` implementa
`computeDiff(before, after)` sobre dois `Finding[]`, devolvendo `added`, `removed`, `unchanged` e
`delta`. O engine mantém estado `new`/`persistent` por achado, e o `claude-context` já expõe esse
`status` (item 1.1 do roadmap, commit `abbfc48`).

Falta a terceira: capturar o estado **antes** da edição. Hoje o `before` do `computeDiff` vem de um
relatório salvo em execução anterior, o que serve para comparar duas execuções de CI — não para
comparar os dois lados de uma edição que acabou de acontecer.

### Proposta

Um veredito de direção com escopo de arquivo: dado o estado anterior conhecido e a análise após a
edição, dizer o que a edição introduziu, o que resolveu e o que deixou como estava. O consumidor
recebe três listas curtas em vez de uma lista longa e ambígua.

O caminho barato é reaproveitar o cache: ele já guarda achados por arquivo e por `content_hash`, o
que significa que o estado anterior de um arquivo editado normalmente **já está gravado**. O que
falta é expor essa comparação como saída, não recalculá-la.

### Ressalva

Isso não é medição de qualidade nem score de degradação. É contagem de achado entrando e saindo,
com os achados nomeados. A tentação de resumir as três listas num único indicador de "melhorou ou
piorou" recai na objeção registrada nos descartados do backlog.

**Esforço:** M, e depende de F13 para o escopo de arquivo.

---

## F17 — Canal de consumo direto pelo agente

### O problema

O consumo hoje passa por linha de comando: o agente monta a invocação, roda no shell, lê a saída
JSON. Funciona, e tem duas fricções. A invocação correta precisa estar documentada em algum lugar
que o agente leia — daí existir `init-claude-md`. E o texto do JSON entra no contexto pela saída do
shell, sem estrutura que o agente possa consultar seletivamente.

### Proposta

Expor a análise como servidor de ferramentas para o agente, ao lado do CLI — mesma engine, mesmo
contrato de achado, canal diferente. O agente chama uma ferramenta declarada em vez de compor uma
linha de comando, e a interface fica descoberta sem depender de documentação.

### O trade-off que precisa ser decidido antes

Uma ferramenta declarada ocupa contexto **em toda sessão**, tenha sido usada ou não. O CLI ocupa
contexto apenas quando invocado. Para uma ferramenta usada uma vez por sessão, o CLI é mais barato;
para uma usada a cada edição — que é o cenário de F13 — a conta se inverte.

Ou seja: F17 só se justifica se F13 for adiante. Isoladamente, ele troca um canal que funciona por
outro que funciona, cobrando contexto fixo pela troca.

**Esforço:** M. Decisão dependente de F13.

---

## Definição de pronto proposta

- `review --file <path>` funcional, com regras cross-file declarando abstenção em escopo parcial.
- Overhead fixo por invocação medido e registrado, com a decisão 1 fechada com base no número.
- Perfil enxuto do `claude-context`, sem criar formato novo.
- Guarda de supressão emitindo registro quando supressão ou rebaixamento de severidade aparece.
- Documentação da ligação com o agente no `init-claude-md`.
