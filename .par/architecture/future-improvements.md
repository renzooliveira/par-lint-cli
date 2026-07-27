# Melhorias futuras — backlog de candidatos

> Documento interno versionado, consolidado em 2026-07-26. Complementa o
> `.par/architecture/roadmap.md`, que continua sendo o dono da sequência e do estado dos eixos.
> Aqui ficam candidatos ainda **não promovidos** a item de eixo: cada um traz o problema medido no
> código, a proposta e o esforço estimado.
>
> **Nada aqui autoriza execução.** Promoção a item de roadmap passa por intake e gate de roteamento.

## Índice

| # | Candidato | Problema que resolve | Esforço | Destino provável | Detalhamento |
|---|---|---|---|---|---|
| F1 | Golden files sobre `fixtures/` | Drift de calibração invisível durante a migração do Eixo 4 | S | Eixo 0 | neste documento |
| F2 | Onda de regras: recursos, concorrência e erro | Famílias inteiras de defeito sem nenhuma regra | M | Eixo 3 + Eixo 5 | `.par/features/resource-concurrency-rules/README.md` |
| F3 | `review` com escopo de diff | Achado relevante perdido no corte por volume | M | Eixo 1 | `.par/features/scoped-review/README.md` |
| F4 | Risco por caminho na ordenação | `--max-issues` corta sem saber o que é sensível | S | Eixo 1 | `.par/features/scoped-review/README.md` |
| F5 | Cobertura temática como DoD do porte multi-linguagem | "C# suportado" sem critério objetivo de parada | S | Eixo 5.3 | neste documento |
| F6 | Veredito de CI derivado de regra explícita | `ci` decide por exit code, sem decisão legível | M | Eixo 1 / comando `ci` | neste documento |
| F7 | Referência canônica no achado | `source_principle` é texto livre; o consumidor não reconhece o padrão | S | Eixo 1 / engine | neste documento |
| F8 | Onda de regras: qualidade do código de teste | `test/` tem 4 regras num espaço bem mapeado | M | Eixo 3 + Eixo 5 | `.par/features/test-quality-rules/README.md` |
| F9 | Categoria `testability/` | Acoplamento a dependência ambiente coberto em 2 construções, na categoria errada | M | Eixo 3 + Eixo 5 | `.par/features/test-quality-rules/README.md` |
| F10 | Modos de escopo nomeados no `review` | Escopo expresso como flag solta em vez de vocabulário | S | Eixo 1 | `.par/features/scoped-review/README.md` |
| F11 | Detecção de quebra de contrato público | Nenhuma regra compara duas revisões | L | Eixo 4.6 | neste documento |
| F12 | Procedência do arquivo | `categorizer.ts` sabe o papel, não a origem — ruído em código vendorizado | M | Eixo 1 / discovery | neste documento |
| F13 | Integração write-time | Evidência sempre chega depois da escrita | L | Eixo 1 | `.par/features/write-time-integration/README.md` |
| F14 | Lacuna de teste priorizada | `naming/spec-file-missing` é binária | S | Eixo 3 | neste documento |
| F15 | Convenção inferida do próprio projeto | Regras de preferência viram ruído em projeto com convenção própria | L | Eixo 4.4 | `.par/features/inferred-conventions/README.md` |
| F16 | Delta por edição | Output diz o estado, nunca a direção da mudança | M | Eixo 1 | `.par/features/write-time-integration/README.md` |
| F17 | Canal de consumo direto pelo agente | Invocação por shell exige documentação para ser descoberta | M | Eixo 1 | `.par/features/write-time-integration/README.md` |
| F18 | Tendência e agrupamento em unidade de trabalho | Achado avulso não vira plano | M | Eixo 1 | neste documento |
| F19 | Mapa do projeto derivado dos fatos | `docs` documenta as regras, nunca o projeto analisado | M | Eixo 4 | neste documento |
| F20 | Onda de regras: fronteiras de porta e adapter | `arch/` raciocina sobre pasta; nada sobre para onde a dependência aponta | M-L | Eixo 3 + 4.6 | `.par/features/hexagonal-boundary-rules/README.md` |
| F21 | Onda de regras: entrada não confiável e injeção | `security/` tem 2 regras, ambas sobre segredo em repouso | M | Eixo 3 + Eixo 5 | `.par/features/untrusted-input-rules/README.md` |
| F22 | Categoria `agentic/` | Código que orquestra modelo de linguagem não tem uma regra sequer | M | Eixo 3 | neste documento |
| F23 | Módulo órfão | `git-history.ts` está sem importador há commits e nada acusou | S | Eixo 4.6 | neste documento |
| F24 | Alcance do scanner além do código | Segredo em `.env` ou manifesto de CI é invisível para o produto | M | Eixo 1 / discovery | neste documento |
| F25 | Impacto transitivo do arquivo tocado | O escopo de diff sabe o que mudou, nunca quem depende disso | M | Eixo 1 + 4.6 | neste documento |
| F26 | Flag de funcionalidade obsoleta | Nenhuma regra distingue código morto por flag de código vivo | S | Eixo 3 | neste documento |
| F27 | Lacunas pontuais das famílias agnósticas | Quatro defeitos clássicos sem regra, em categorias que já existem | S | Eixo 3 | neste documento |
| F28 | Portabilidade como metadado da regra | A classificação das 148 vive num documento; o código não a carrega | S-M | Eixo 5 / engine | neste documento |
| F29 | Onda de regras: plataforma C# / .NET | 5.3 habilita 43 regras de desenho e nenhuma sobre defeito de plataforma | L | Eixo 5.3 | `.par/features/csharp-rule-wave/README.md` |
| F30 | Convenções de rota HTTP | `naming/` tem 11 regras, todas sobre identificador; nenhuma sobre rota | M | Eixo 3 + 5.3 | neste documento |
| F31 | Limite transacional | Nenhuma das 148 regras menciona transação | M | Eixo 3 + 5.3 | neste documento |

---

## F1 — Golden files sobre `fixtures/` como rede de regressão

**Problema.** Metade do padrão já existe: `fixtures/valid/` e `fixtures/violations/` estão
organizados por categoria e são usados hoje como entrada de teste. O que não existe é uma **saída
congelada** — os 180 arquivos de teste verificam cada regra isoladamente, com fixtures próprias.
Nenhum deles observa o relatório inteiro.

Isso importa agora por causa da migração do Eixo 4. A evidência do `roadmap.md:228-236` mostra que
trocar regex por fatos **muda a contagem de achados**: `law-of-demeter` caiu de 6 para 5,
`primitive-obsession` de 3 para 2, e um achado novo apareceu. Naquela leva a diferença foi auditada
à mão e os dois que saíram eram falsos positivos — bom resultado, verificação cara. Com as 12 regras
`domain/` a migrar e outras categorias na fila, auditar à mão não escala.

**Proposta.** Congelar a saída de `review --target fixtures --output json` num arquivo versionado, e
um teste e2e que compara. Qualquer mudança na contagem agregada vira um diff que precisa ser
justificado no commit, em vez de passar despercebida.

**Por que resolve algo que teste unitário não resolve.** Teste por regra confirma que a regra isolada
ainda dispara. Não confirma que a interação entre regras, o corte por severidade e a deduplicação
por `file+rule` continuam produzindo o mesmo conjunto. É exatamente esse nível agregado que a
migração mexe.

**A dimensão que falta desde já.** `fixtures/` é organizada por categoria (`valid/`,
`violations/`). Quando o Eixo 5 entrar, a mesma categoria precisará existir **por linguagem** — o par
limpo e sujo do mesmo defeito, um em `.ts` e outro em `.cs`, com a saída congelada de cada um. Vale
decidir isso ao criar o primeiro golden: acrescentar a dimensão depois significa reorganizar as
fixtures e regravar todas as saídas.

**Esforço:** S. Mecânico, sem decisão de design pendente.

---

## F5 — Cobertura temática como DoD do porte multi-linguagem

**Problema.** O item 5.3 do roadmap habilita as 43 regras agnósticas sobre `.cs` e mede falso
positivo em código real. O que falta é um **critério de parada**: sem ele, "C# suportado" pode
significar cobertura irregular — bem servido em desenho de domínio, cego em erro e concorrência —
e a capacidade acaba comunicada como se fosse uniforme.

**Proposta.** Definir as famílias temáticas de cobertura como checklist de DoD do 5.3, verificando
cada uma contra o conjunto habilitado: desenho de domínio, arquitetura e dependência, nomeação,
duplicação, higiene, erro, recursos e concorrência, segurança, performance, teste. O entregável do
5.3 passa a incluir a declaração explícita de qual família ficou descoberta e por quê.

**Por que vale.** Não custa trabalho próprio — é critério, não código. E ataca o risco real do Eixo 5,
que não é a gramática: o spike 5.1 já provou que ela carrega e consulta corretamente
(`.par/reports/2026-07-26-spike-csharp-grammar.md`). O risco é de comunicação da capacidade, e o
roadmap já demonstra a preocupação ao registrar que multi-linguagem vale para cerca de um terço do
conjunto (`roadmap.md:255-258`).

**Dependência.** F2 muda o denominador — cada regra agnóstica escrita antes do porte entra no
conjunto herdado. Faz sentido fechar F2 antes de fixar o checklist.

**Esforço:** S.

---

## F6 — Veredito de CI derivado de regra explícita

**Problema.** O comando `ci` compõe review, baseline e SARIF, e sinaliza por exit code — que é o que
o pipeline consome. Falta uma decisão de uma linha, legível por humano, para comentário de PR: hoje
quem lê o comentário recebe contagens (`by_severity` no `claude-context`) e precisa decidir sozinho
o que elas significam.

**Proposta.** Um veredito de quatro estados — aprova, aprova com sugestões, pede mudanças, bloqueia —
derivado de **condição explícita e auditável**, do tipo "erro acima do baseline bloqueia; apenas
warnings aprova com sugestões". A condição vive na configuração, não no código.

**O que fica de fora, deliberadamente.** Nenhum score numérico agregado alimenta esse veredito. Ver
"Descartados" abaixo.

**Prioridade baixa.** O ganho é de legibilidade, não de capacidade — o pipeline já falha
corretamente hoje.

**Esforço:** M.

---

## F7 — Referência canônica no achado

**Problema.** O `Finding` carrega `source_principle` (`src/types/finding.ts:60`), uma string livre em
que cada regra escreve a frase que quiser. `fp/nondeterministic-in-pure`, por exemplo, declara
*"chamadas não-determinísticas tornam funções difíceis de testar; injete-as como dependências"*.
A frase é boa, e é nossa. O campo `references` (`:26`) aponta para outros pontos do próprio código,
não para fora.

O consumidor típico do `claude-context` é um agente. Ao receber uma frase autoral, ele precisa
inferir de que padrão se trata antes de escolher o conserto. Ao receber um **nome canônico** —
o identificador consagrado de uma família de defeito, ou o critério de um padrão publicado — ele
reconhece o padrão e aplica a correção estabelecida.

**Proposta.** Um campo opcional de referência canônica no `Finding`, com catálogo e identificador,
preenchido por regra. Três catálogos cobrem quase tudo que temos: a taxonomia de defeito de teste
para `test/`, o padrão de acessibilidade para `a11y/`, e a enumeração de fraqueza de segurança para
`security/`. Regra sem referência canônica simplesmente não preenche — o campo é opcional, e
inventar identificador seria pior que omitir.

**Por que vale.** É pequeno, mecânico, e melhora todo achado que o tiver — inclusive os já
existentes. E tem efeito de disciplina: uma regra que não consegue nomear o padrão que detecta
merece a pergunta de se está detectando um padrão ou uma preferência.

**Por que a ordem importa mais agora.** F21 acrescenta seis regras de segurança e F29 mais cinco —
todas de famílias que a enumeração pública de fraquezas já nomeia, uma a uma. Com o campo pronto
antes, cada regra nova nasce identificada; depois, vira revisita de onze arquivos.

**Esforço:** S para o campo e o formato; o preenchimento cresce com o número de regras cobertas e
pode ser incremental.

---

## F11 — Detecção de quebra de contrato público

**Problema.** Todas as regras avaliam **uma** revisão. Nenhuma responde à pergunta que mais importa
num PR: o que este conjunto de mudanças quebra para quem depende deste código?

**Proposta.** Comparar o contrato exportado entre duas revisões — símbolo removido, assinatura
alterada, campo obrigatório acrescentado, tipo estreitado. O resultado é um achado de severidade
alta com o consumidor afetado apontado.

**Por que encaixa no motor.** Com fatos por arquivo e cache por `content_hash`, a comparação entre
revisões é consulta sobre dois conjuntos de fatos, não heurística sobre texto. O item 4.6 do roadmap
já prevê a tabela `imports` com `kind: value | type`, que é metade do que se precisa; a outra metade
é extrair fatos de uma revisão que não é a do working tree.

**Dependências.** 4.6 e a capacidade de extrair fatos de revisão arbitrária. Faz sentido depois de
F3, que já traz a leitura de git para dentro do fluxo de análise.

**Esforço:** L.

---

## F12 — Procedência do arquivo

**Problema.** `src/discovery/categorizer.ts` responde "que papel este arquivo tem" — componente,
serviço, teste. Não responde "de quem é este código". Num projeto com biblioteca vendorizada, código
gerado por ferramenta ou pasta herdada de outro time, o scan reporta achados em código que ninguém
vai consertar. Isso é ruído puro, e ruído caro: consome exatamente o orçamento de token que o
`claude-context` existe para economizar.

**Proposta.** Classificar cada arquivo por procedência — próprio, vendorizado, gerado — e usar a
classificação como filtro configurável e como campo do achado. Sinais determinísticos existem:
cabeçalho de arquivo gerado, caminho declarado em configuração de vendoring, ausência de histórico
de edição no repositório (que `git-history.ts` já sabe consultar).

**Relação com o que já existe.** O scanner tem `DEFAULT_EXCLUDE` (`src/discovery/scanner.ts:54`),
que resolve o caso conhecido por lista fixa. Procedência é a generalização: detectada, não
enumerada.

**Esforço:** M.

---

## F14 — Lacuna de teste priorizada

**Problema.** `naming/spec-file-missing` responde sim ou não: existe arquivo de teste para este
arquivo. Num projeto com cem arquivos sem teste, cem achados de mesma severidade não ajudam a
decidir por onde começar.

**Proposta.** Ordenar a lacuna por superfície exposta — quantidade de símbolos públicos, número de
consumidores, complexidade acumulada. O achado deixa de ser "falta teste" e passa a ser "falta teste
neste, que é o mais exposto dos que faltam".

**Por que é barato.** Os três sinais já existem ou estão previstos: símbolos públicos saem do fact
store, consumidores saem da tabela `imports` (item 4.6), e complexidade já é medida por
`perf/high-cyclomatic-complexity`.

**Esforço:** S, depois de 4.6.

---

## F18 — Tendência e agrupamento em unidade de trabalho

**Problema.** O output é uma lista de achados individuais. Duas informações que decidem ação não
estão lá: se a situação está melhorando ou piorando ao longo do tempo, e quais achados formam **um
único trabalho**. Trinta achados de `naming/` no mesmo módulo não são trinta tarefas — são uma.

**O que já existe.** O baseline (`src/engine/baseline.ts`) congela o passado, e o estado
`new`/`persistent` distingue achado novo de herdado. Ambos comparam com **um** ponto anterior, não
com uma série. O agrupamento por `file+rule` no `claude-context` é agregação de apresentação, não
unidade de trabalho.

**Proposta.** Duas peças independentes. A primeira é histórico: registrar contagem por categoria a
cada execução de CI, permitindo dizer que uma categoria cresce enquanto outra encolhe. A segunda é
agrupamento: reunir achados que compartilham causa e local numa unidade com um verbo só —
o que o consumidor recebe deixa de ser "trinta violações" e passa a ser "renomear os símbolos deste
módulo".

**Ressalva.** Nenhuma das duas produz índice agregado de qualidade. Tendência é contagem por
categoria ao longo do tempo; agrupamento é reorganização dos mesmos achados. A objeção dos
descartados vale integralmente se isso virar um número único.

**Esforço:** M.

---

## F19 — Mapa do projeto derivado dos fatos

**Problema.** O comando `docs` gera catálogo das **nossas regras**. Nada no produto descreve o
**projeto analisado** — suas camadas reais, seus pontos de entrada, o que depende do quê. E essa
descrição é a primeira coisa que um agente precisa ao chegar num repositório desconhecido, hoje
obtida do jeito caro: lendo arquivos até formar um modelo mental.

**Por que é quase subproduto.** O fact store já extrai, por arquivo, funções, classes, campos e
referências — 6.123 fatos sobre `src/` (`roadmap.md:215-217`). Um mapa estrutural é consulta de
agregação sobre isso, não análise nova. Com a tabela `imports` do item 4.6, o grafo de dependência
entra junto.

**A diferença que importa.** Um mapa gerado por leitura de LLM é uma interpretação; um mapa derivado
de fatos extraídos é verificável e reproduzível — a mesma propriedade que justifica o produto
inteiro (`README.md:9`). É a tese aplicada a um segundo tipo de saída.

**Ressalva de escopo.** Isso é um comando novo com público próprio, não uma melhoria do `review`.
Vale registrar como possibilidade que o fact store abre, não como item de fila.

**Esforço:** M, depois de 4.6.

---

## F22 — Categoria `agentic/` para código que orquestra modelo de linguagem

**Problema.** O projeto tem 24 categorias de regra. Nenhuma delas olha para o código que **chama um
modelo de linguagem** — prompt montado, ferramenta declarada, resposta consumida, laço de reparo.
Isso é uma lacuna com endereço: o produto declara o agente como consumidor primário do seu output, e
o código que ele analisa é cada vez mais código que também usa modelo.

**Proposta.** Quatro regras, todas sintáticas:

| Regra | Detecta |
|---|---|
| `agentic/tool-declared-not-implemented` | ferramenta anunciada no prompt ou no esquema sem função correspondente no projeto |
| `agentic/model-output-parsed-without-guard` | resposta do modelo desserializada direto, sem esquema nem validação |
| `agentic/prompt-built-by-concatenation` | entrada externa interpolada no corpo do prompt |
| `agentic/repair-loop-without-budget` | segundo passe do modelo sobre a própria saída, sem limite de repetição |

**Fronteira com o que já foi proposto.** Histórico que cresce sem poda é
`resource/unbounded-collection` (F2), não regra nova. Interpolação de entrada também aparece em F21 —
a diferença é o destino: lá o valor vai para um executor (consulta, comando), aqui vai para o prompt,
e o dano é a instrução injetada, não a injeção clássica.

**Risco declarado.** É a proposta mais de nicho do backlog: em projeto que não usa modelo, a
categoria inteira se abstém. Isso não gera ruído — gera custo de manutenção sem retorno. Só vale
depois que houver demanda observada, e é por isso que o esforço é **M** e o destino é o fim da fila
do Eixo 3.

---

## F23 — Módulo órfão

**Problema.** `src/adapters/git-history.ts` exporta `getFileChurn` (`:13`) e `getHotFiles` (`:55`), e
**nenhum arquivo de `src/` o importa**. Isso foi descoberto à mão durante esta curadoria; nenhuma das
148 regras acusou, e o arquivo continua sendo compilado, testado e mantido.

O inventário chega perto e não alcança: `hygiene/unused-import` e `hygiene/dead-code-after-return`
raciocinam **dentro** do arquivo; `arch/dead-abstraction` olha a interface com uma implementação só.
Escopo de projeto — "quem, no repositório inteiro, usa este arquivo?" — não tem regra porque não
havia tabela para responder. A tabela `imports` do item **4.6** é exatamente essa resposta.

**Proposta.** `arch/orphan-module` (arquivo sem nenhum importador) e `arch/orphan-export` (símbolo
exportado que ninguém importa). A segunda é a mais valiosa das duas: o arquivo órfão é raro, o export
esquecido é comum.

**Calibração.** Ponto de entrada, barril de índice (`naming/index-barrel-only` já reconhece o
padrão), regra carregada dinamicamente e teste são exceções legítimas. Elas vão para configuração
pelo item **4.4**, nunca para dentro do código da regra — o D4 que o Eixo 4 está desmontando.

**Esforço.** S, uma vez que 4.6 exista. Destino: Eixo 4.6.

---

## F24 — Alcance do scanner além do código

**Problema.** `src/discovery/scanner.ts:53` fixa `includeExts = new Set(['ts', 'html', 'scss',
'css'])`. As quatro extensões definem tudo o que o produto consegue enxergar — e
`security/hardcoded-secret` só roda sobre elas. Um segredo em `.env`, em manifesto de configuração,
em definição de pipeline ou em arquivo de composição de contêiner está fora do alcance **por filtro
de extensão**, não por decisão de escopo.

**Proposta.** Uma classe de arquivo "configuração" no discovery, com conjunto próprio de regras. O
`categorizer` já sabe o papel do arquivo dentro do projeto; falta a origem e o tipo, que é o
território de F12.

**Risco declarado.** Ampliar a superfície de varredura sem regra que a justifique é custo puro: mais
arquivos lidos, mesmo relatório. A proposta só se paga se entrar acompanhada das regras de segredo
em configuração — caso contrário é infraestrutura à espera de uso.

**Esforço.** M. Destino: Eixo 1 / discovery.

---

## F25 — Impacto transitivo do arquivo tocado

**Problema.** F3 recorta o relatório pelos arquivos do diff, o que resolve volume. O que ele não
responde é a pergunta seguinte: **quem depende do que mudou?** `arch/circular-dependency` percorre
dependência, mas procura ciclo — o alcance é o ciclo, não o fecho.

A consequência é prática e cai sobre o consumidor primário: um agente que altera um módulo
compartilhado recebe achados apenas do arquivo que tocou, enquanto o risco real está nos dependentes
que ele não abriu.

**Proposta.** Sobre a tabela `imports` (4.6), calcular o fecho transitivo dos dependentes dos
arquivos tocados e usá-lo em dois pontos: **(a)** ampliar o escopo do `review` para os dependentes
diretos, sem varrer o projeto inteiro; **(b)** expor a contagem de dependentes no achado, alimentando
a ordenação por risco de F4 com um número medido em vez de uma heurística de caminho.

**Esforço.** M. Destino: Eixo 1 + item 4.6.

---

## F26 — Flag de funcionalidade obsoleta

**Problema.** `hygiene/` tem seis regras, e `unmapped-todo` é a única que trata de marcação
temporária no código. Flag de funcionalidade que já cumpriu o papel deixa dois ramos vivos no
arquivo, um deles inalcançável, e nada no inventário distingue esse código morto de código vivo.

**Proposta.** `hygiene/stale-feature-flag` — leitura de flag cujo valor é constante literal no
próprio projeto, ou ramo cuja condição não pode variar.

**Dependência que decide a viabilidade.** Reconhecer o que é flag exige a convenção do projeto. Sem
isso, a regra vira uma lista de nomes em configuração — o D4 de novo, agora por fora. É **F15**
(convenção inferida do próprio projeto) que torna esta regra possível sem configuração escrita à mão,
e por isso ela não deve ser tentada antes.

**Esforço.** S depois de F15. Destino: Eixo 3.

---

## F27 — Lacunas pontuais das famílias agnósticas

**Problema.** F2 e F21 cobrem famílias inteiras que estão descobertas. Sobram quatro defeitos
clássicos que não formam família nenhuma: são regras isoladas, em categorias que **já existem**, e
que escaparam por motivos diferentes.

| Regra | Detecta | Por que escapou |
|---|---|---|
| `error/catch-too-broad` | captura do tipo mais amplo onde existe tipo específico | em TS todo `catch` é amplo — a regra só ganha sentido com o porte para linguagens tipadas na exceção |
| `async/shared-mutable-without-guard` | estado mutável alcançado por mais de uma tarefa sem sincronização | TS é monothread; a família nasce relevante no Eixo 5, não antes |
| `perf/string-concat-in-loop` | concatenação de string dentro de laço, em vez de acumulador | defeito de custo, e `perf/` cresceu pelo lado do render e da consulta |
| `perf/deep-nesting-in-code` | profundidade de aninhamento acima do limite, em função | a métrica **já existe duas vezes** no produto — `template/deeply-nested-conditionals` e `scss/deep-nesting` — e nunca foi aplicada ao código |

A última merece destaque: o produto sabe medir aninhamento, tem a regra escrita para marcação e para
folha de estilo, e não a tem para a linguagem. `perf/` já traz `high-cyclomatic-complexity` e
`long-function`, então o vizinho natural das duas é justamente o que falta.

**Esforço.** S — quatro regras, nenhuma dependendo de 4.6. Destino: Eixo 3, como apêndice das ondas
de F2 e F21 (as duas primeiras só rendem depois do Eixo 5).

---

## F28 — Portabilidade como metadado da regra

**Problema.** O roadmap classifica as 148 regras em três classes de portabilidade — 43 agnósticas,
38 parcialmente agnósticas, 67 específicas de web/Angular (`roadmap.md:247-253`). Essa classificação
existe **num documento**. Nenhuma regra carrega o dado.

A consequência aparece no item 5.3, que promete "habilitar as 43 regras agnósticas sobre `.cs`": para
executá-lo, alguém precisa reconstruir à mão quais são as 43, a partir de uma tabela de categorias
que não é a mesma coisa que uma lista de regras. E o comando não sabe responder a pergunta mais
básica do porte — *quais regras valem para esta linguagem?*

**Proposta.** Um campo de portabilidade na definição da regra, com as três classes já nomeadas no
roadmap, e o `applicable_to` derivado dele em vez de escrito à mão.

**O que isso conserta de imediato.** `perf/sync-in-async-path` declara `applicable_to:
['is_typescript']` e procura padrões de .NET (`src/rules/definitions/perf/sync-in-async-path.ts:18`
e `:5-9`). Um campo de classe tornaria a contradição visível na leitura — hoje ela só apareceu
porque alguém abriu o arquivo.

**Esforço.** S-M. Destino: Eixo 5 / engine. Pré-requisito natural de F5, que precisa contar cobertura
por linguagem para virar DoD.

---

## F30 — Convenções de rota HTTP

**Problema.** `naming/` tem 11 regras — todas sobre identificador de código: arquivo, classe, sufixo
de tipo, prefixo de seletor, abreviação. Nenhuma sobre **rota**. O caminho de um endpoint é um nome
público, exposto e caro de trocar, e é o único nome do sistema que o produto não olha.

**Proposta.** Quatro regras sobre a rota declarada — decorator, atributo ou registro, dependendo do
ecossistema:

| Regra | Detecta |
|---|---|
| `api/verb-in-route-path` | verbo no caminho (`/getUsers`) em vez de método HTTP |
| `api/inconsistent-path-casing` | mistura de convenções de separação entre rotas do mesmo projeto |
| `api/missing-version-prefix` | rota pública sem marcação de versão |
| `api/non-plural-collection` | coleção nomeada no singular, divergindo do resto do projeto |

As duas do meio são as mais valiosas porque medem **consistência interna**, não preferência: o
projeto define o padrão e a regra cobra aderência — o mesmo mecanismo de F15.

**Ressalva de escopo.** O inventário é hoje pesado de frontend (`component`, `ionic`, `template`,
`responsive`). Rota HTTP só rende quando o produto analisar backend de verdade, o que chega junto do
porte C# / ASP.NET. Antes disso, a categoria `api/` nasceria vazia de uso.

**Esforço.** M. Destino: Eixo 3, ativado pelo 5.3.

---

## F31 — Limite transacional

**Problema.** Uma busca por "transação" nas 148 regras não retorna nada. A atomicidade da escrita —
onde a transação começa, o que ela envolve, quanto tempo fica aberta — é uma família inteira de
defeito de backend sem cobertura alguma.

`arch/cross-aggregate-direct-call` chega ao assunto vizinho e para antes: ele trata do **acoplamento**
entre agregados, não da **atomicidade** de escrevê-los juntos. `resource/held-beyond-use` (F2) toca a
duração de um recurso aberto, mas transação não é só um recurso — é um contrato de consistência.

**Proposta.** Três regras, na ordem em que rendem:

| Regra | Detecta | Severidade |
|---|---|---|
| `arch/remote-call-inside-transaction` | chamada de rede dentro de escopo transacional — a conexão fica presa pelo tempo do terceiro | error |
| `arch/write-across-aggregates-without-transaction` | escrita em mais de um agregado no mesmo caso de uso, sem escopo transacional que as una | warning |
| `arch/transaction-declared-at-entry-layer` | transação aberta no adapter de entrada em vez do caso de uso — a fronteira de consistência vaza para o transporte | warning |

A primeira é a mais valiosa: é o defeito que só aparece sob carga, quando o pool esgota, e é
estruturalmente simples de detectar — um marcador de transação e uma chamada de rede no mesmo escopo.

**Ressalva de escopo.** Vale a mesma de F30: o inventário é frontend-pesado, e esta família só rende
quando houver backend real sendo analisado. Chega junto do porte C# / ASP.NET, onde o marcador de
transação é explícito.

**Esforço.** M. Destino: Eixo 3, ativado pelo 5.3.

---

## Observações que tocam decisões já registradas

**Motor único de parse (ADR 0002).** O ADR decidiu que toda linguagem nova entra por gramática
dinâmica no parser já em uso, aceitando explicitamente abrir mão de informação semântica, e
justificando com o fato de que nenhuma das 43 regras agnósticas depende de tipo resolvido. Vale
registrar que existe, em uso real, a abordagem oposta para o mesmo problema: **motor semântico
nativo para a linguagem principal e tree-sitter para as demais** — dois motores, dois custos de
manutenção, em troca de modelo semântico completo onde ele mais importa.

Isso não invalida o ADR. Reforça, porém, que a cláusula de custo futuro e condicional que ele
registra — "se uma regra de tipo for necessária em outra linguagem, este caminho não a suporta" — é
um risco que alguém já achou grande o bastante para pagar caro por evitar. Se o Eixo 5 avançar e a
primeira regra dependente de tipo aparecer, este parágrafo é o gatilho para reabrir a decisão.

---

## Descartados

Opções consideradas e rejeitadas. Registradas para que a decisão não seja re-litigada:

- **Score de qualidade 0-100 com nota A-F.** Um número agregado a partir de heurísticas de severidade
  dá aparência de medida ao que é estimativa — o mesmo **D1** (`roadmap.md:40-47`) que o Eixo 4 está
  consertando. Nosso caminho é o oposto e já está entregue: `confidence` derivada da `evidence_class`
  por achado, mais abstenção explícita quando a regra não consegue avaliar.
- **Detecção de SOLID por contagem.** Regras do tipo "DIP violado porque o arquivo tem mais de N
  imports" ou "OCP violado porque há mais de dois `typeof`" são proxies fracos do princípio.
  `arch/` (13 regras) e `domain/` (12) já cobrem o território com critério estrutural.
- **Score de complexidade de PR.** Somar pontos por faixa de contagem de arquivos e volume de linhas
  produz um número sem base metodológica. O escopo de diff (F3) entrega valor sem ele.
- **Validação de mensagem de commit.** Território de commitlint/husky. Mesmo raciocínio que levou à
  remoção do script `lint` no item 0.4 (`roadmap.md:117-120`): não manter uma segunda base de regras
  para o que outra ferramenta já faz melhor.
- **Nota por teste (A-F).** Atribuir letra a cada teste individualmente esbarra na mesma objeção do
  score de qualidade: a nota agrega sinais heterogêneos num símbolo que parece medida. O que F8
  entrega no lugar é o achado nomeado por padrão — mais acionável e verificável.
- **Auditoria de dependência de terceiros.** Vulnerabilidade publicada, conflito de licença, caminho
  de atualização segura — tudo isso se resolve com gerenciador de pacote e verificador de licença. O
  produto analisa o código escrito no projeto, não o que ele instala.
- **Relatório visual interativo.** Não por princípio, por prioridade: o consumidor primário é agente,
  e para o consumidor humano já existem os formatos console e markdown. Reavaliar se a adoção humana
  virar objetivo.
- **Métricas que dependem de dados de cobertura.** Índices que combinam complexidade com cobertura
  de linha exigem entrada produzida pela execução da suíte. O produto é analisador estático e o
  determinismo declarado (`README.md:9`) depende de a entrada ser o código, não o resultado de um
  run. Consumir relatório de cobertura é possível um dia, mas é mudança de natureza da ferramenta —
  decisão de ADR, não item de backlog.
- **Verificação de existência do símbolo referenciado.** Acusar chamada a função, import ou variável
  que não existe é território do compilador, que faz isso melhor e já roda no projeto. Reimplementar
  resolução de símbolo para reportar o que `tsc` reporta é duplicar ferramenta. **F23 é a pergunta
  inversa** — o símbolo existe e ninguém o usa — e essa nenhum compilador responde.
- **Auditoria comportamental de caminho de interação.** Percorrer cada elemento clicável e simular a
  sequência de mudanças de estado, para achar manipuladores que se anulam. O método parte da premissa
  explícita de que a leitura estática não alcança o defeito, e o produto é analisador estático e
  determinístico (`README.md:9`). O resíduo estático — dois manipuladores escrevendo o mesmo estado —
  tem sinal fraco demais para virar achado.
- **Auditoria de arquivos de instrução.** Validar skill, agente ou regra escritos em markdown com
  frontmatter é outro objeto de análise: o produto lê código-fonte de projeto. Reavaliar só se ele
  for apontado para repositório de processo — o que é mudança de público, não de regra.

---

## Sequência sugerida

1. **F1** primeiro — é a rede, e o valor dela é maior quanto mais migração do Eixo 4 restar.
2. **F7** logo em seguida — é pequeno, e todo achado escrito depois dele já nasce com referência
   canônica. Fazer por último significa revisitar cada regra nova.
3. **F2**, **F21**, **F8** e **F9** como ondas de regra sobre fatos, nesta ordem. Todas ampliam a base
   agnóstica **antes** do porte 5.2/5.3, não depois; F8 e F9 têm o efeito adicional de rodar sobre
   os 180 arquivos de teste do próprio repositório. **F21** cabe aqui porque é a única onda nova que
   não espera 4.6, e porque `security/` com duas regras é a menor cobertura do inventário. **F27**
   fecha a fila — são quatro regras avulsas que só rendem depois de as famílias vizinhas existirem.
4. **F4**, **F10** e **F3** — token economy, em ordem de esforço crescente. F10 antes de F3 porque
   define o vocabulário de escopo que F3 preenche; trocar interface depois é caro.
5. **F14** e **F12** — os dois melhoram a relevância do que sai, não o que se detecta. **F24** entra
   junto de F12: procedência e alcance do discovery são a mesma conversa sobre o que o produto vê.
6. **F28**, **F5** e **F29** como pacote do porte, nesta ordem: F28 põe a portabilidade dentro do
   código, F5 vira um DoD contável em cima dela, e F29 fornece a lista de defeitos de plataforma que
   as 43 agnósticas não alcançam. **F30** e **F31** ficam para depois, quando houver backend real
   sendo analisado — antes disso a categoria `api/` nasceria sem uso e o marcador de transação sequer
   aparece no código que o produto lê hoje.
7. **F13**, depois **F16** — o momento antes do conteúdo, porque o delta por edição depende do
   escopo de arquivo. **F17** só entra se F13 for adiante; isolado, ele cobra contexto fixo por uma
   troca de canal que não muda capacidade.
8. **F15** quando o item 4.4 estiver na mesa — os dois tratam de onde mora a calibração, e resolvê-los
   separadamente significa mover as exceções para configuração e depois descobrir que metade delas
   não precisava existir. **F26** vem logo depois de F15, nunca antes — sem convenção inferida ele
   vira lista de nomes em configuração, que é o D4 reencarnado.
9. **F11**, **F23**, **F25**, **F18**, **F19** e **F20** — todos dependem da tabela `imports` (4.6) ou
   de extrair fatos de revisão arbitrária. Nenhum deve começar antes de o Eixo 4 fechar. Dentro do
   grupo, **F23** é o mais barato e o mais imediato: a tabela recém-criada responde a pergunta na
   primeira consulta.
10. **F6** e **F22** por último — o primeiro se houver demanda real de comentário de PR, o segundo se
    houver demanda observada de analisar código que orquestra modelo.

## Como ler este documento

- **Evidência obrigatória:** todo candidato cita `arquivo:linha` ou commit do próprio repositório.
- **Esforço:** S (horas), M (1-2 dias), L (semana), XL (múltiplas semanas) — mesma escala do roadmap.
- **Promoção:** ao virar item de eixo, o candidato sai daqui e passa a viver no `roadmap.md`.
