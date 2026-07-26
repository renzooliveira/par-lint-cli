# Qualidade de teste e testabilidade

> Candidatos **F8** e **F9** do `.par/architecture/future-improvements.md`. Estão juntos porque
> servem ao mesmo fim por lados opostos: F8 olha o código de teste, F9 olha o código de produção que
> torna o teste possível. Detalhamento de escopo; não autoriza execução.

## Por que os dois no mesmo documento

Uma suíte que não pega defeito falha por duas razões distintas. Ou os testes existem e verificam
mal — asserção que não afirma nada, lógica condicional que faz metade do caminho nunca executar. Ou
o código de produção é escrito de um jeito que só admite teste ruim — dependência estática que não
se substitui, relógio lido direto no meio da regra.

Atacar só um dos lados produz o efeito visível de sempre: ou uma suíte cheia de testes bem escritos
que cobrem a parte fácil, ou código testável sem ninguém testando. As duas frentes são pequenas o
bastante para caberem numa onda só.

---

## F8 — Onda de regras: qualidade do código de teste

### O que existe hoje

`src/rules/definitions/test/` tem quatro regras TS:

| Regra | O que cobre |
|---|---|
| `test/no-assertion` | teste sem nenhuma asserção |
| `test/too-many-assertions` | teste que afirma coisas demais |
| `test/giant-test` | teste longo demais |
| `test/assert-in-catch-only` | asserção que só roda dentro do `catch` |

São quatro pontos de um espaço bem mapeado. O resto está descoberto.

### Regras candidatas

Nomes provisórios. A coluna "nome canônico" existe porque essas famílias têm designação estabelecida
na literatura de teste, e usar o nome consagrado em vez de uma descrição própria é o que permite ao
consumidor do achado reconhecer o padrão — ver F7 no backlog.

| Regra | O que detecta | Nome canônico |
|---|---|---|
| `test/tautological-assertion` | asserção que compara o valor com ele mesmo, ou com o resultado da mesma chamada | — |
| `test/shallow-assertion` | teste cuja única asserção é trivial (`toBeTruthy`, `toBeDefined`, `not.toBeNull`) | — |
| `test/conditional-logic` | `if`/`for`/`switch` dentro do corpo do teste — caminhos que nunca executam | Conditional Test Logic |
| `test/sleep-to-synchronize` | espera por tempo fixo em vez de condição | Sleepy Test |
| `test/magic-value` | literal numérico ou string sem nome no arranjo ou na asserção | Magic Number Test |
| `test/external-resource` | teste que lê arquivo, rede, banco ou variável de ambiente | Mystery Guest |
| `test/stringified-comparison` | comparação por representação textual em vez de valor estruturado | Sensitive Equality |
| `test/duplicate-assert` | mesma asserção repetida no mesmo teste | Duplicate Assert |
| `test/eager-test` | teste que exercita várias operações de produção, tornando a falha ambígua | Eager Test |

`test/eager-test` tem sobreposição parcial com `test/giant-test` e `test/too-many-assertions` — a
distinção é o número de operações **de produção** exercitadas, não o tamanho nem a contagem de
asserções. Se na implementação a distinção não se sustentar sobre fatos, a regra sai; três regras
medindo a mesma coisa por proxies diferentes seria ruído.

---

## F9 — Testabilidade do código de produção

### O que existe hoje, e por que está no lugar errado

`fp/nondeterministic-in-pure` detecta `Date.now()` e `Math.random()` em funções exportadas
(`src/rules/definitions/fp/nondeterministic-in-pure.ts:9-10`). O `principle` declarado é
*"chamadas não-determinísticas tornam funções difíceis de testar; injete-as como dependências"*
(`:11`).

Duas observações. A primeira é de escopo: relógio e aleatoriedade são dois membros de uma família
maior — sistema de arquivos, variáveis de ambiente, saída de console, execução de processo, cliente
HTTP construído no corpo do método. Nenhum dos outros é detectado.

A segunda é de categoria. A regra vive em `fp/`, entre `no-object-mutation` e
`prefer-readonly-parameter`, como se o defeito fosse impureza. Mas o próprio `principle` diz outra
coisa: o defeito é **acoplamento a uma dependência que não se substitui**. Pureza é uma consequência
desejável; testabilidade é o que está em jogo.

### Proposta

Categoria `testability/` com a família completa:

| Regra | O que detecta |
|---|---|
| `testability/ambient-clock` | leitura de relógio dentro de lógica de negócio |
| `testability/ambient-randomness` | fonte de aleatoriedade não injetada |
| `testability/ambient-filesystem` | acesso a sistema de arquivos fora de camada de infraestrutura |
| `testability/ambient-environment` | leitura de variável de ambiente fora do carregamento de configuração |
| `testability/ambient-process` | execução de subprocesso em lógica de negócio |
| `testability/dependency-constructed-inline` | dependência instanciada no corpo do método em vez de recebida |

`fp/nondeterministic-in-pure` é absorvida pelas duas primeiras. A migração precisa preservar os
testes atuais da regra — eles codificam calibração real, e é o ativo que o `roadmap.md:294-296`
identifica como o que uma reescrita descartaria.

### Ordenação por frequência

Além do achado por sítio, um agregado por dependência ambiente — quantas vezes cada uma aparece e
onde — dá ao consumidor a ordem de ataque. Um projeto com 40 leituras de relógio não precisa de 40
achados; precisa saber que o relógio é a dependência dominante. Isso pode sair do fact store sem
regra nova, como consulta agregada.

---

## Por que esta onda é barata em relação ao retorno

As quinze regras propostas são sintáticas e não dependem de tipo resolvido. Todas caem na classe
**agnóstica** do `roadmap.md:251` — teste ruim é teste ruim em qualquer linguagem, e dependência
ambiente é ambiente em qualquer stack. Escritas antes do porte do Eixo 5, entram no conjunto herdado
sobre `.cs` sem trabalho adicional.

Há um efeito de segunda ordem que vale citar: o próprio repositório tem 180 arquivos de teste, e
essas regras rodam sobre eles no self-scan. O resultado é evidência sobre a nossa própria suíte, que
é a rede de segurança de toda a migração do Eixo 4.

## Restrições de implementação

- **Sobre fatos, com abstenção.** Contrato `FactRule` (`src/facts/rule.ts`), nunca varredura de
  linha — reintroduzir o D3 (`roadmap.md:72-78`) numa categoria nova seria desfazer o Eixo 4 pela
  borda.
- **Fato ausente conhecido.** `test/conditional-logic`, `test/duplicate-assert` e
  `test/eager-test` dependem da estrutura de corpo de função (blocos, chamadas por escopo), e as
  cinco tabelas atuais não a expõem. Verificar antes de fechar escopo — pode implicar tabela nova.
- **Calibração fora do código.** A lista do que conta como "asserção trivial" varia por framework de
  teste e vai para configuração, não para constante de módulo (D4, `roadmap.md:80-87`).

## Definição de pronto proposta

- Quinze regras sobre o contrato de fatos, com abstenção declarada e testada.
- `fp/nondeterministic-in-pure` absorvida, com seus testes atuais preservados sob o novo id.
- Fixtures pareadas em `fixtures/violations/` e `fixtures/valid/`.
- Self-scan executado sobre os 180 arquivos de teste do próprio repositório e os achados triados.
- Suíte verde, `typecheck` em zero.
