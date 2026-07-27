# 0001 — Extração de fatos precede avaliação de regras

## Context

O contrato de regra atual entrega o arquivo cru e delega a interpretação a cada regra:

```ts
// src/engine/runner.ts:24
run(file: CategorizedFile, config: ParLintConfig, cwd: string): Promise<Finding[]>;
```

Auditoria do código em 2026-07-26 mediu as consequências:

- **120 de 148** regras TS importam o adapter de AST apenas para chamar `readSource`
  (`src/adapters/ast-grep.ts:102`) e então varrer o arquivo linha a linha com expressões regulares.
  Apenas **2** usam `findPattern`/`countPattern`. Nenhuma das 59 regras YAML usa o modo `ast-grep`,
  embora o modo exista no engine (`src/engine/yaml-loader.ts:61`).
- A `rootCache` (`src/adapters/ast-grep.ts:18`) já memoriza a AST parseada por arquivo — entregue
  no commit `8debe99` e praticamente não consumida.
- Regras estruturais inferem escopo contando chaves (`src/rules/definitions/domain/feature-envy.ts:96-104`)
  e casam assinaturas com `[^)]*` (`:10`), que não cruza quebra de linha. Assinatura formatada em
  múltiplas linhas fica invisível.
- Calibração vive dentro do código da regra: `SKIP_OBJECTS` com 29 identificadores e `SKIP_FILE_RE`
  excluindo caminhos do próprio projeto (`feature-envy.ts:6-7`).
- `confidence` e `confidence_band` são constantes em `src/engine/finding.ts:40-41`; nenhuma regra
  as sobrescreve. Uma heurística por regex sai com a mesma certeza de uma contagem exata.
- Não existe forma de uma regra declarar que não conseguiu avaliar. `findings: []` significa
  simultaneamente "limpo" e "não avaliado".

Esses seis pontos não são bugs independentes. São efeitos do mesmo desenho: a regra é responsável
por extrair, e a extração morre junto com a avaliação a cada regra.

## Decision

**1. A extração passa a ser uma etapa separada, executada uma vez por arquivo, produzindo um fact
store.** Tabelas normalizadas (`functions`, `params`, `refs`, `classes`, `fields`, `imports`) em
memória, construídas sobre o parse já memoizado em `getRoot` (`src/adapters/ast-grep.ts:39-46`).
Nenhum parser novo é introduzido.

**2. A regra passa a ser uma função pura sobre o store**, com o retorno ampliado:

```ts
evaluate(q: FactQuery, opts): { findings: Finding[]; abstentions: Abstention[] }
```

A regra deixa de receber `cwd` e deixa de tocar disco. O isolamento passa a ser propriedade da
assinatura, não de disciplina do autor.

**3. `confidence` é derivada, nunca escrita à mão.** Cada regra declara sua `evidence_class`
(`arithmetic` | `structural` | `heuristic` | `candidate`) e a confiança sai da classe. Isso impede
a regressão que produziu a constante atual.

**4. Abstenção é retorno de primeira classe**, com motivos restritos ao `abstains_on` declarado pela
regra — verificado por teste sobre o registro inteiro.

**5. A migração é incremental, jamais reescrita.** `src/engine/runner.ts:65-73` itera as regras
uniformemente, então o contrato novo coexiste com o atual no mesmo registro. Migra-se categoria por
categoria, começando por `domain/`, com os testes existentes de cada regra passando antes de
qualquer teste novo.

## Trade-offs accepted

- **Dois contratos de regra coexistindo por um período.** Aceito porque a alternativa — migrar as
  207 regras de uma vez — descartaria a calibração acumulada nos 174 arquivos de teste. A
  coexistência tem prazo definido por categoria: categoria migrada não volta.
- **O schema de fatos vira um acoplamento novo.** Toda regra migrada depende da forma das tabelas, e
  mudá-las depois custa. Mitigado exigindo que nenhum campo seja específico de TypeScript — o schema
  é projetado como denominador comum desde a primeira fase.
- **Custo de extração concentrado.** O parse deixa de ser sob demanda por regra e passa a ocorrer
  integralmente por arquivo, mesmo quando poucas regras se aplicam. Aceito porque o parse já era
  pago pela `rootCache`; o que muda é a materialização das tabelas, medida por `extract_ms` desde a
  fase 1 e tratada como critério de rejeição se regredir.
- **Análise permanece sintática.** O fact store é construído sobre AST sem informação de tipo. Regras
  que dependeriam de tipo resolvido (por exemplo, dead code de nível de tipo) continuam fora de
  escopo. Aceito conscientemente: obter tipos exigiria um parser de programa completo, com custo de
  ordem de magnitude maior e invalidação de cache muito mais difícil.
