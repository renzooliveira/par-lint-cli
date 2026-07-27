# Onda de regras — fronteiras de porta e adapter

> Candidato **F20** do `.par/architecture/future-improvements.md`. Detalhamento de escopo; não
> autoriza execução.

## O problema

`arch/` é a segunda maior categoria do projeto — 13 regras: `circular-dependency`,
`class-too-many-fields`, `class-too-many-methods`, `cross-aggregate-direct-call`, `dead-abstraction`,
`deep-inheritance-chain`, `framework-in-domain`, `god-file`, `layer-violation`,
`mixed-concerns-in-directory`, `multiple-concepts-per-file`, `no-cross-slice-import` e
`shotgun-surgery`.

Todas raciocinam sobre **onde o código mora**: qual pasta pode importar qual, quanto um arquivo
acumula, quão fundo vai a herança. Nenhuma raciocina sobre **para onde a dependência aponta** — a
inversão que faz a camada de dentro parar de depender da de fora.

A diferença é concreta e verificável. `framework-in-domain` detecta o import de framework dentro de
`domain/`; não detecta o caso de uso que recebe um cliente HTTP concreto no construtor. Nenhuma
pasta foi violada, nenhum limite de tamanho foi ultrapassado — e a dependência aponta para fora
mesmo assim.

### O que existe hoje e por que não cobre

| Regra existente | O que cobre | Por que não cobre a família |
|---|---|---|
| `arch/layer-violation` | import que atravessa camada declarada | raciocina sobre caminho de pasta, não sobre o tipo que atravessa |
| `arch/framework-in-domain` | framework importado no domínio | pega o import; não pega a dependência concreta recebida por injeção |
| `arch/cross-aggregate-direct-call` | agregado chamando outro direto | vocabulário de DDD tático, não de porta/adapter |
| `arch/dead-abstraction` | interface com uma implementação só | trata o excesso de abstração; o inverso — dependência externa **sem** abstração — não tem regra |
| `arch/no-cross-slice-import` | import entre fatias verticais | horizontal entre fatias; não distingue adapter de caso de uso |
| `testability/dependency-constructed-inline` (F9) | dependência instanciada no corpo do método | escopo de método; não vê a fiação espalhada pelo projeto |

O princípio comum — *toda dependência externa entra por uma porta que o lado de dentro declara* —
nunca é expresso. Ele aparece encarnado em fragmentos: uma regra sobre pasta, outra sobre framework,
outra sobre agregado.

## Regras candidatas

Nomes provisórios. As três primeiras dependem da tabela `imports` (item **4.6** do roadmap); as três
últimas se resolvem com as tabelas já entregues em 4.1 (`classes`, `fields`, `params`, `refs`).

| Regra | Detecta | Severidade | Depende de |
|---|---|---|---|
| `arch/external-dependency-without-port` | caso de uso que recebe ou instancia cliente concreto (HTTP, ORM, SDK) sem interface intermediária | error | 4.6 |
| `arch/transport-type-in-use-case` | tipo de transporte (`Request`, `Response`, metadado de fila) atravessando para dentro do caso de uso | error | 4.6 |
| `arch/persistence-type-crossing-boundary` | entidade de persistência devolvida pelo caso de uso sem mapeamento para tipo de aplicação | warning | 4.6 |
| `arch/adapter-to-adapter-call` | adapter chamando outro adapter direto, em vez de passar pela porta | warning | `refs` |
| `arch/wiring-outside-composition-root` | instanciação de dependência fora do ponto único de composição | warning | `refs` |
| `arch/port-owned-by-adapter` | interface declarada junto do adapter que a implementa, e não do consumidor que a usa | info | `classes` |

## Por que a família é agnóstica

O vocabulário muda por ecossistema, a fronteira não. O mapa abaixo é o que uma regra precisa saber
para valer nas linguagens do Eixo 5 sem virar seis regras diferentes:

| Ecossistema | Porta | Adapter | Composição |
|---|---|---|---|
| TypeScript | interface em módulo de aplicação | módulo de entrada/saída | fábrica ou contêiner explícito |
| C# / .NET | interface no projeto de aplicação | projeto de infraestrutura | registro no contêiner de DI |
| Java / Kotlin | interface em pacote de porta | pacote de adapter | classe de configuração ou fiação manual |
| Go | interface pequena, declarada pelo pacote consumidor | pacote de adapter | `main` ou pacote de fiação |

A regra não procura o nome `Port` nem a pasta `adapters/`: procura a **relação** — quem declara a
interface, quem a implementa, quem instancia o concreto.

## Risco declarado

Projeto que não adota ports & adapters recebe achado em toda dependência direta, o que é ruído puro.
Duas saídas, nenhuma exclusiva:

- **Abstenção** (contrato 4.2, entregue): sem sinal de que o projeto separa aplicação de
  infraestrutura, a regra se abstém em vez de acusar.
- **Convenção inferida** (F15): a fronteira do projeto é lida do próprio código, não de configuração
  escrita à mão — sem isso, cada projeto precisaria declarar suas pastas de porta e adapter.

Enquanto nenhuma das duas existir, esta onda é candidata a `info`, não a `error`.

## Esforço e destino

**M-L.** Destino provável: Eixo 3 (nova onda temática) com dependência dura do item **4.6**. As três
regras que só usam `refs` podem sair antes, como fatia menor.
