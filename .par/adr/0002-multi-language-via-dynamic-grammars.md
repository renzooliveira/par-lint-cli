# 0002 — Cobertura multi-linguagem via gramáticas dinâmicas, não por parser nativo do alvo

## Context

A análise cobre hoje TS, HTML e SCSS. Boa parte das regras, porém, não é específica de linguagem —
`domain/`, `fp/`, `hygiene/`, `test/`, `error/`, `duplication/` e `security/` expressam princípios
de desenho que valem em qualquer stack. São **43 das 148** regras TS; outras **38** têm núcleo
portável com parte específica; **67** são genuinamente de web/Angular.

Com a extração separada da avaliação (ADR 0001), estender a cobertura para outra linguagem deixa de
exigir reescrever regras: exige um extrator que preencha as mesmas tabelas. A pergunta que resta é
**de onde vem o parser** de cada nova linguagem.

Três caminhos foram considerados:

1. **Parser nativo do ecossistema alvo** (por exemplo, o compilador da própria linguagem, exposto
   como biblioteca). Dá informação semântica rica, inclusive tipos.
2. **Gramática tree-sitter carregada dinamicamente** no parser já em uso. `@ast-grep/napi` exporta
   `registerDynamicLanguage` (`node_modules/@ast-grep/napi/index.d.ts:11`).
3. **Subprocesso para uma ferramenta externa** por linguagem.

Restrição medida: `@ast-grep/napi@0.42.1` embute apenas cinco gramáticas —
`node_modules/@ast-grep/napi/lang/` contém `Css`, `Html`, `JavaScript`, `Tsx`, `TypeScript`. Nenhuma
outra linguagem vem de fábrica.

## Decision

**1. Novas linguagens entram por gramática dinâmica registrada no parser já em uso**, não por parser
nativo do ecossistema alvo e não por subprocesso. Um único mecanismo de parse para todas as
linguagens, um único formato de fatos, um único conjunto de regras.

**2. Cada nova linguagem é precedida por um spike de de-risk**, isolado e descartável, que precisa
provar três coisas antes de qualquer código de produção:

- a gramática carrega limpa via `registerDynamicLanguage`;
- um arquivo real da linguagem é parseado sem erro;
- uma consulta estrutural retorna match **correto** — não apenas uma chamada que não lançou exceção.

Spike reprovado invalida o eixo para aquela linguagem, e a decisão volta à mesa.

**3. C# é o primeiro alvo**, por ser a linguagem não-web mais presente nos projetos que consomem
esta ferramenta. As 43 regras agnósticas são o escopo inicial.

**4. O schema de fatos é o contrato**, e nenhum campo pode ser específico de uma linguagem. O
receptor implícito é sempre normalizado para `this`, qualquer que seja a palavra-chave de origem.
Campos de tipo são string opaca; vocabulários são fechados.

## Trade-offs accepted

- **Abre-se mão de informação semântica.** Um parser nativo do ecossistema alvo entregaria árvore
  sintática e modelo semântico com tipos no mesmo passe; tree-sitter entrega apenas sintaxe. Aceito
  porque as regras candidatas à portabilidade são todas sintáticas — nenhuma das 43 depende de tipo
  resolvido. O custo é futuro e condicional: se uma regra de tipo for necessária em outra linguagem,
  este caminho não a suporta.
- **Dependência de gramáticas de terceiros.** A qualidade e a manutenção de cada gramática
  tree-sitter estão fora do controle deste projeto. Mitigado pelo spike obrigatório, que verifica
  match correto e não apenas ausência de erro.
- **Carga dinâmica é superfície de risco em runtime.** Registrar gramática em tempo de execução é
  mais frágil que gramática embutida. Mitigado tratando a linguagem como opcional: falha ao
  registrar degrada para "linguagem não suportada", nunca derruba o run.
- **"Multi-linguagem" cobre cerca de um terço do conjunto de regras.** As 67 regras específicas de
  web/Angular não portam, e não deveriam. Registrado explicitamente para que a capacidade não seja
  comunicada como cobertura total.
- **Binário nativo por plataforma.** O parser em uso é distribuído com prebuilds por plataforma, e
  gramáticas dinâmicas herdam essa característica. Plataformas fora da matriz de prebuild exigem
  compilação local. Já é verdade hoje para o parser embutido; a decisão não piora a situação, mas
  também não a resolve.
