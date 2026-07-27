# Convenção inferida do próprio projeto

> Candidato **F15** do `.par/architecture/future-improvements.md`. Detalhamento de escopo; não
> autoriza execução.

## O problema

Uma parte das regras não detecta defeito — detecta **divergência de uma convenção que escolhemos**.
São regras cujo enunciado é "faça assim", e o "assim" veio de uma preferência, não de uma
propriedade do código:

| Regra | A convenção que ela impõe |
|---|---|
| `naming/file-naming-convention` | um padrão de nome de arquivo |
| `naming/missing-type-suffix` | sufixo de tipo no identificador |
| `naming/inconsistent-observable-suffix` | sufixo para fluxo assíncrono |
| `imports/sorted-imports` | uma ordem de importação |
| `imports/enforce-path-alias` | alias em vez de caminho relativo |
| `imports/no-relative-parent-beyond-two` | profundidade máxima de caminho relativo |
| `component/selector-prefix-mismatch` | um prefixo de seletor |
| `naming/index-barrel-only` | o que pode viver num arquivo de índice |

Em projeto novo, seguindo a stack de referência, essas regras acertam. Em projeto com convenção
própria e **internamente coerente**, elas produzem ruído em volume — e ruído em volume é pior que
regra ausente, porque o consumidor aprende a ignorar a categoria inteira.

Há um agravante quando o consumidor é um agente. O modelo já tende a impor o idioma mais comum do
seu treino sobre o projeto em que trabalha; um linter que reporta como defeito toda divergência
desse mesmo idioma dá autoridade de ferramenta a essa tendência. O resultado é um projeto arrastado
para a média, com o linter chancelando.

## A ideia

Inverter a origem da convenção para essa classe de regra. Em vez de comparar o código com um padrão
declarado, comparar **cada ocorrência com o que domina no próprio projeto**, e reportar o desvio.

A regra deixa de dizer "o sufixo deveria ser X" e passa a dizer "**87 de 92** identificadores desta
família usam o sufixo X; estes 5 não usam". O enunciado muda de preferência para observação
verificável.

### Três propriedades que isso traz

**1. A confiança sai da própria contagem.** Uma proporção de 87 em 92 sustenta um achado forte; 48
em 92 não sustenta achado nenhum — significa que o projeto não tem essa convenção, e a resposta
correta é abstenção, não defeito. O vocabulário para isso já existe em `src/facts/rule.ts`, e o
mecanismo de `confidence` derivada da `evidence_class` (entregue no item 4.2) recebe uma fonte
quantitativa em vez de um tier declarado.

**2. Ataca o D4 por outro ângulo.** O defeito D4 (`roadmap.md:80-87`) é calibração hardcoded dentro
da regra — `SKIP_OBJECTS` com 29 identificadores, `SKIP_FILE_RE` isentando pastas. O item 4.4 move
isso para configuração, o que resolve o acoplamento mas transfere o trabalho: alguém precisa
escrever e manter a configuração. Convenção inferida remove o trabalho no caso em que o próprio
código já responde.

**3. Vale mais quanto mais estranho o projeto.** A regra declarativa acerta no projeto médio e erra
no excêntrico. A regra inferida tem o comportamento oposto — e o projeto excêntrico é justamente
aquele em que a ferramenta é mais necessária e menos usada hoje.

## O que o fact store já permite

O contrato de fatos (`src/facts/`) expõe `functions`, `params`, `classes`, `fields` e `refs`. Contar
dominância sobre essas tabelas é consulta, não análise nova:

- sufixo de identificador por família de símbolo — `classes` e `functions`
- forma de nome de arquivo — já disponível no scanner
- estilo de importação (relativa contra alias) — depende da tabela `imports` do item 4.6
- prefixo de seletor — `classes` com o campo de decorador, se exposto

Duas das oito regras da tabela acima ficam bloqueadas pelo item 4.6. As demais são alcançáveis com
o schema atual.

## Desenho proposto

**Modo de regra, não regra nova.** As regras existentes ganham um modo de operação: *declarado* —
compara com o valor da configuração, comportamento atual — ou *inferido* — compara com o dominante
observado. A escolha vive na configuração do projeto, com o modo declarado como default, para que
nenhum consumidor atual mude de comportamento sem pedir.

**Limiar explícito.** Abaixo de uma proporção mínima de dominância, a regra abstém em vez de
reportar. O limiar é configurável e tem default conservador — a alternativa, reportar minoria contra
maioria em projeto sem convenção, transformaria a ideia numa fábrica de falso positivo.

**Amostra mínima.** Três ocorrências não estabelecem convenção. Abaixo de um número mínimo de
observações, abstenção.

**Evidência no achado.** A contagem que sustenta o desvio vai no achado. Sem ela, o consumidor não
tem como julgar se a convenção inferida faz sentido — e um agente sem esse número tende a aceitar
qualquer afirmação da ferramenta.

## Riscos

- **Convenção errada dominante.** Se a maioria do projeto faz algo ruim, a regra inferida chancela o
  ruim e reporta o bom como desvio. Mitigação: o modo inferido vale só para a classe de regra que já
  era preferência — nunca para regra que detecta defeito real. `security/hardcoded-secret` não tem
  modo inferido; `naming/missing-type-suffix` tem.
- **Custo de duas passagens.** Inferir dominância exige ver o projeto inteiro antes de julgar
  qualquer arquivo, o que conflita com o escopo parcial de F3/F10 e com a análise de arquivo único
  de F13. Saída provável: dominância calculada e persistida junto ao cache, com invalidação por
  mudança relevante — e abstenção declarada quando não há dominância disponível.
- **Estabilidade do achado.** Uma edição que muda a maioria muda o conjunto de achados de todo o
  projeto. O golden file de F1 vira teste indispensável aqui, não desejável.

## Definição de pronto proposta

- Modo *inferido* disponível para pelo menos três das regras de convenção, com o modo *declarado*
  como default preservado.
- Limiar de dominância e amostra mínima configuráveis, com abstenção abaixo de qualquer um dos dois.
- Contagem de suporte presente no achado.
- Medição em dois projetos reais de convenções distintas, comparando volume de achado entre os dois
  modos — a evidência que decide se a ideia se sustenta.
