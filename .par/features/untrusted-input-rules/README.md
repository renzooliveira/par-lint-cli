# Onda de regras — entrada não confiável e injeção

> Candidato **F21** do `.par/architecture/future-improvements.md`. Detalhamento de escopo; não
> autoriza execução.

## O problema

`src/rules/definitions/security/` tem exatamente dois arquivos: `hardcoded-secret.ts` e
`high-entropy-string.ts`. É a menor categoria do projeto, empatada com `error/`, e as duas regras
tratam do mesmo assunto — **segredo em repouso**, o valor literal que não devia estar no arquivo.

Nada trata de **dado em movimento**: a entrada que chega de fora e é colada dentro de uma consulta,
de um comando de sistema, de um caminho de arquivo ou de código avaliado em tempo de execução.

A onda 3.2 do roadmap (`roadmap.md:180`) já planeja segurança, mas o escopo declarado ali é
DOM e Angular: bypass de `DomSanitizer`, open-redirect, URL não sanitizada. É a superfície do
navegador. A superfície do servidor — onde injeção custa mais caro — continua descoberta, e é
justamente a que o porte multi-linguagem do Eixo 5 vai encontrar.

### O que existe hoje e por que não cobre

| Regra existente | O que cobre | Por que não cobre a família |
|---|---|---|
| `security/hardcoded-secret` | credencial literal no código | valor em repouso, não fluxo de entrada |
| `security/high-entropy-string` | string com cara de chave | idem, por heurística de entropia |
| Onda 3.2 (planejada) | `DomSanitizer`, open-redirect, URL | superfície de navegador |
| `perf/n-plus-one` | consulta dentro de laço | olha custo da consulta, nunca como ela foi construída |

## Regras candidatas

Nomes provisórios. Todas sintáticas — a forma da construção é o sinal, não o tipo resolvido.

| Regra | Detecta | Severidade |
|---|---|---|
| `security/query-built-by-concatenation` | consulta montada por concatenação ou interpolação, com pelo menos um trecho que não é literal | error |
| `security/command-from-interpolation` | comando de sistema montado com valor interpolado | error |
| `security/dynamic-code-evaluation` | avaliação de código em tempo de execução a partir de string (`eval`, construtor de função, `Function`) | error |
| `security/path-from-external-input` | caminho de arquivo composto com valor recebido, sem normalização nem confinamento a uma raiz | warning |
| `security/untrusted-deserialization` | desserialização de conteúdo recebido em tipo arbitrário, sem esquema | warning |
| `security/unanchored-input-regex` | expressão regular com quantificador aninhado aplicada a entrada externa — o caminho para negação de serviço por retrocesso | warning |

## O limite honesto: forma, não origem

A palavra "não confiável" pressupõe saber **de onde o valor veio** — análise de fluxo (taint) que
atravessa funções e arquivos. O fact store hoje é por arquivo (`roadmap.md:210-213`, escopo por
arquivo, store chaveado por hash de conteúdo), então esse rastreamento não existe e não é barato.

A consequência é uma escolha de projeto, não uma limitação escondida:

- a regra ancora na **forma** da construção (há concatenação de não-literal numa chamada sensível),
  não na origem do dado;
- a `evidence_class` é a mais fraca da escala, e a `confidence` derivada dela acompanha — o
  mecanismo do item **4.2**, já entregue, existe exatamente para isso;
- quando todos os trechos da construção são literais, a regra **se abstém** em vez de acusar, o que
  mantém o falso positivo fora do relatório sem esconder que a regra olhou.

Essa é a diferença entre a onda ser útil e ser ruído: o mesmo padrão de código é `error` quando o
trecho não-literal é um parâmetro de função pública, e abstenção quando é uma constante do módulo.

### Contexto do arquivo muda a severidade

Três situações rebaixam o mesmo padrão a ruído, e todas dependem de saber **onde** o código está:
avaliação dinâmica em ferramenta de linha de comando, comando de sistema montado a partir de valores
inteiramente literais, e qualquer um dos padrões dentro de código de exemplo, demonstração ou teste.

O `categorizer` sabe o papel do arquivo, mas não a procedência — que é exatamente o que **F12**
propõe. Sem F12, esta onda acerta o padrão e erra o alvo em todo repositório que carrega exemplos
junto do código de produção.

### Vizinhança: política permissiva

Configuração de origem cruzada aberta demais e política de conteúdo fraca pertencem à mesma
conversa de segurança, mas moram em **arquivo de configuração** — fora do alcance atual do scanner
(`src/discovery/scanner.ts:53`). São candidatas naturais de **F24**, não desta onda.

## Portabilidade

A família inteira sobrevive à troca de linguagem porque a construção é a mesma em todas: montar uma
string e entregá-la a um executor. O que muda é o nome do executor — o que cabe na tabela de
mapeamento por linguagem que o Eixo 5 já precisa manter, não em uma regra nova por ecossistema.

## Esforço e destino

**M.** Destino provável: Eixo 3 (onda temática), com a portabilidade valendo direto para o Eixo 5.
Independe do item 4.6 — nenhuma das seis precisa da tabela `imports`.
