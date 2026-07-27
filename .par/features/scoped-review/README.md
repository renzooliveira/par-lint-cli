# Review com escopo — diff e risco por caminho

> Candidatos **F3**, **F4** e **F10** do `.par/architecture/future-improvements.md`. Estão no mesmo
> documento porque atacam o mesmo problema por lados diferentes. Detalhamento de escopo; não
> autoriza execução.

## O problema comum

O propósito declarado do projeto é entregar ao agente evidência pré-digerida em vez de código cru
(`README.md:9`). O `claude-context` faz isso bem no formato — JSON enxuto, snippet de cinco linhas,
`fix_complexity`, `confidence` — e mal na **seleção**: ele decide *quanto* entregar, nunca *o quê*.

Dois sintomas do mesmo buraco:

- O corte acontece por volume. `--max-issues` tem default 10 (`src/cli/commands/review.ts:38`) e
  ordena por severidade e depois por `fix_complexity` (`roadmap.md:16`). Num projeto com dívida
  acumulada, os dez primeiros podem ser todos de código que ninguém tocou há um ano, enquanto o
  arquivo que a pessoa acabou de escrever não aparece.
- O corte é cego a sensibilidade. Um `hardcoded-secret` num utilitário de teste e o mesmo achado num
  módulo de autenticação entram na fila com o mesmo peso, porque nada no sistema sabe que um dos
  dois caminhos importa mais.

F3 resolve o primeiro dando **recência** ao escopo. F4 resolve o segundo dando **sensibilidade** à
ordenação. São independentes: qualquer um entrega valor sozinho.

---

## F3 — `review` com escopo de diff

### O que existe hoje, e o que não existe

O comando `diff` faz outra coisa, apesar do nome sugerir esta. `src/cli/commands/diff.ts:13`
implementa `computeDiff(before, after)` sobre dois `Finding[]`: ele compara **relatórios**, para
mostrar o delta entre duas execuções. Útil, e ortogonal ao que se propõe aqui.

Não existe caminho para rodar o scan apenas sobre os arquivos que mudaram.

A infraestrutura de leitura de git, porém, **já está no repositório e está ociosa**.
`src/adapters/git-history.ts` exporta `getFileChurn` (`:13`) e `getHotFiles` (`:55`), e uma busca em
`src/` não encontra um único importador de nenhuma das duas. É o mesmo padrão do D2
(`roadmap.md:49-69`), em que a infraestrutura de AST existia e as regras não a consumiam: peça
pronta, contrato que nunca a pediu.

### Proposta

Uma flag de escopo no `review` — `--since <ref>` ou `--diff <base>..<head>` — que restringe o alvo
do scan aos arquivos alterados no intervalo.

Duas decisões ficam abertas para o intake, e são as que definem o esforço:

1. **Regras cross-file dentro de escopo reduzido.** `arch/circular-dependency`,
   `duplication/similar-block` e `arch/shotgun-surgery` precisam ler além do conjunto alterado para
   dar resposta correta. Três saídas possíveis: rodá-las sempre sobre o projeto inteiro; declarar
   abstenção quando o escopo é parcial — o vocabulário para isso já existe em `src/facts/rule.ts`;
   ou expandir o escopo para o fecho transitivo dos arquivos alterados. A segunda é a mais honesta e
   a mais barata; a terceira é a mais correta e a mais cara.
2. **Relação com o baseline.** Escopo de diff e baseline resolvem problemas parecidos por caminhos
   diferentes. Precisa ficar claro se compõem ou se são alternativas, sob pena de o `ci` ganhar duas
   maneiras de dizer "ignore o passado".

### Por que vale

É economia de token com ganho de relevância simultâneo, que é raro — normalmente cortar contexto
custa sinal. Aqui os achados descartados são, por construção, os que não têm relação com o que a
pessoa está fazendo agora.

**Esforço:** M, condicionado à decisão 1 acima.

---

## F4 — Risco por caminho na ordenação

### O que existe hoje

A ordenação do `claude-context` conhece dois eixos: severidade e `fix_complexity`. Nenhum deles
carrega informação sobre **onde** o achado está.

A configuração, por outro lado, já sabe descrever regiões do projeto por glob. O bloco `layers:`
(`README.md:224-233`) mapeia nome para padrão de caminho, e `layer_rules:` usa esses nomes. A
mecânica de casamento já existe e já é validada pelo schema.

### Proposta

Um bloco `path_risk` no `par-lint.config.yaml`, com a mesma mecânica de glob, atribuindo peso a
regiões — algo na forma de "caminhos de autenticação e pagamento pesam mais; testes e fixtures pesam
menos". Esse peso entra como critério terciário de ordenação e como desempate no corte por
`--max-issues`.

Duas propriedades importam no desenho:

- **Ordenação, não severidade.** O peso muda a posição do achado na fila, nunca sua severidade. Um
  `warning` em módulo sensível continua `warning` — o que muda é ele aparecer antes de um `warning`
  em utilitário. Misturar as duas coisas quebraria o significado de severidade para o `ci` e para o
  SARIF.
- **Configuração, não código.** Os pesos vivem no arquivo de configuração do projeto consumidor. Uma
  lista de caminhos sensíveis embutida no código do linter seria uma repetição do D4
  (`roadmap.md:80-87`), e pior: o que é sensível varia por projeto de forma que nenhum default
  acerta.

### Por que vale

É a melhor razão valor/esforço da lista de candidatos. Não cria regra nenhuma, não toca o motor de
análise, não interage com o Eixo 4 — e melhora exatamente a decisão que o corte por `--max-issues`
toma hoje sem informação.

**Esforço:** S.

---

---

## F10 — Modos de escopo nomeados

### O problema de desenho

F3 acrescenta uma flag. Uma flag resolve o caso que a motivou e não diz nada sobre os vizinhos: se
depois for preciso analisar o que está pendente no working tree, ou um commit específico, ou um PR,
cada caso vira outra flag, e as combinações entre elas viram regra implícita que ninguém documentou.

O escopo do que analisar não é um detalhe de invocação — é a primeira decisão de qualquer execução.
Hoje ela está expressa como um caminho de diretório em `--target` e mais nada.

### Proposta

Um vocabulário fechado de escopo, com um modo por pergunta que o usuário realmente faz:

| Modo | Responde | Alvo |
|---|---|---|
| completo | "como está o projeto?" | tudo sob `--target` (comportamento atual, default) |
| pendente | "o que eu ainda não commitei está bom?" | working tree sujo |
| revisão | "o que este commit introduziu?" | um commit ou intervalo |
| arquivo | "e este arquivo que acabei de escrever?" | caminho único |

O modo *revisão* é o F3. O modo *arquivo* é pré-requisito de F13
(`.par/features/write-time-integration/README.md`). O modo *pendente* sai quase de graça junto com
os dois, e é provavelmente o mais usado no dia a dia — é a pergunta que se faz antes de commitar.

### Por que antes de F3, e não depois

Trocar o vocabulário de invocação depois que ele está publicado custa depreciação, documentação e
compatibilidade. Definir os quatro modos antes custa uma conversa de desenho, e F3 passa a ser o
preenchimento de um deles em vez da criação de um precedente que os outros vão ter que imitar.

O tratamento das regras cross-file, discutido em F3, é a mesma decisão para todos os modos parciais
— resolvê-la uma vez, no vocabulário, evita três respostas diferentes para a mesma pergunta.

**Esforço:** S para o vocabulário e o modo *pendente*, assumindo que F3 entregue a leitura de git.

---

## Definição de pronto proposta

Para F4:

- Bloco `path_risk` no schema de configuração, com validação e default vazio — projeto sem o bloco
  se comporta exatamente como hoje.
- Ordenação do `claude-context` considerando o peso como critério terciário, com teste que fixa a
  ordem resultante.
- Severidade e contagens do relatório inalteradas pela presença do bloco.

Para F3:

- Decisão registrada sobre o comportamento das regras cross-file em escopo parcial, e sobre a
  composição com o baseline.
- Flag de escopo no `review`, reaproveitando `git-history.ts` em vez de abrir um segundo caminho de
  leitura de git.
- Teste e2e cobrindo intervalo vazio (nenhum arquivo alterado) e intervalo inválido.

Para F10:

- Os quatro modos documentados, com o default preservando exatamente o comportamento atual.
- Uma única resposta ao comportamento das regras cross-file, válida para todos os modos parciais.
- Modo *pendente* funcional, com teste cobrindo working tree limpo.
