import { getFileRoot, type AstNode } from '../adapters/ast-grep.js';
import { hashText } from '../engine/cache.js';
import { ANONYMOUS_FUNCTION } from './schema.js';
import type {
  ClassFact,
  FactStore,
  FieldFact,
  FunctionFact,
  FunctionKind,
  ParamFact,
  RefFact,
} from './schema.js';

const FIELD_KIND = 'public_field_definition';
const METHOD_KIND = 'method_definition';
const MEMBER_KIND = 'member_expression';

const PRIMITIVE_TYPES = new Set(['string', 'number', 'boolean', 'bigint', 'symbol']);

/**
 * Kinds that open a class. A class handed back as a value declares its members
 * exactly like a named one, so what makes a class here is the body it writes and
 * not whether a statement or an expression holds it. The `class` keyword carries
 * the same kind as the expression it opens, and is told apart by having no body.
 */
const CLASS_KINDS = new Set(['class_declaration', 'class', 'abstract_class_declaration']);

function isClass(node: AstNode, nodeKind: string): boolean {
  return CLASS_KINDS.has(nodeKind) && node.field('body') !== null;
}

const FUNCTION_KINDS = new Map<string, FunctionKind>([
  ['function_declaration', 'function'],
  ['function_expression', 'function'],
  ['method_definition', 'method'],
  // A declaration with no body is still a declaration of behavior. An interface
  // method is the domain's contract surface, and leaving it out would hide from
  // every rule the signatures written where the domain is most visible.
  ['method_signature', 'method'],
  // The grammar node is TypeScript's; the fact is the language-neutral concept.
  ['arrow_function', 'lambda'],
]);

const PARAMETER_KINDS = new Set(['required_parameter', 'optional_parameter']);

/** The node holding what a function is handed, as opposed to what it does. */
const SIGNATURE_KIND = 'formal_parameters';

/** The node that scopes the names declared inside it. */
const BLOCK_KIND = 'statement_block';

/** Statements that introduce a name for the block they are written in. */
const DECLARATION_KINDS = new Set(['lexical_declaration', 'variable_declaration']);

/**
 * The keyword a resource declaration is written with. This grammar reads
 * `using service = make()` as an assignment carrying the keyword ahead of the
 * binding rather than as a declaration of its own, so the token is what tells a
 * name the block takes over apart from a name it merely writes to.
 */
const RESOURCE_KEYWORD = 'using';

/**
 * Declarations that carry their own name instead of holding declarators. Each
 * spelling the language allows inside a block belongs here: the abstract class
 * is already read as a class elsewhere in this file, and a generator and an enum
 * take the name over as plainly as the two shorter forms do. A namespace is not
 * one of them — it is only allowed at the top level of a namespace or module.
 */
const SELF_NAMED_DECLARATIONS = new Set([
  'function_declaration',
  'generator_function_declaration',
  'class_declaration',
  'abstract_class_declaration',
  'enum_declaration',
]);

/** The node that picks a property by expression rather than naming a binding. */
const COMPUTED_KEY_KIND = 'computed_property_name';

/**
 * Syntax that holds statements without deciding anything of its own. A `try`
 * chooses nothing — it runs what it holds — and a `finally` runs whatever
 * happened before it, so both group the way a bare block does. The `catch` is
 * left out on the rule the count already follows: it is a decision, and what a
 * decision holds is the decision's.
 */
const GROUPING_KINDS = new Set(['try_statement', 'finally_clause']);

/**
 * Nodes where control takes one path or another. A `switch` is counted by its
 * cases rather than by the statement, since the statement itself chooses
 * nothing; the same reasoning puts the recovery on the `catch`, not the `try`.
 * The `?.` is here for what it does rather than how it reads: it either reaches
 * through or yields undefined, and each one in a chain decides that again.
 */
const BRANCH_KINDS = new Set([
  'if_statement',
  'catch_clause',
  'switch_case',
  'switch_default',
  'ternary_expression',
  'for_statement',
  'for_in_statement',
  'while_statement',
  'do_statement',
  'optional_chain',
]);

/** Operators that decide whether the right side runs at all. */
const SHORT_CIRCUIT = new Set(['&&', '||', '??']);

/** Patterns that bind several names at once instead of naming the parameter. */
const BINDING_PATTERNS = new Set(['object_pattern', 'array_pattern']);

/** Nodes inside a pattern that bind a name, as opposed to naming a property read. */
const BINDING_NAME_KINDS = new Set(['identifier', 'shorthand_property_identifier_pattern']);

/** Pattern nodes that pair a binding with the value to fall back to. */
const DEFAULTED_PATTERNS = new Set(['object_assignment_pattern', 'assignment_pattern']);

/** Modifiers that make a parameter declare the member it fills, with no assignment written. */
const PROPERTY_MODIFIERS = new Set(['accessibility_modifier', 'readonly', 'override_modifier']);

/**
 * Syntax that wraps an expression without changing the subject it denotes,
 * mapped to where its operand sits among the named children. Everything puts
 * the operand first except the angle-bracket assertion, which writes the type
 * ahead of the value it asserts about. What unites them is that each one leaves
 * the subject it wraps identical — not that each one disappears, since
 * parentheses survive into JavaScript whenever precedence needs them.
 */
const TRANSPARENT_KINDS = new Map<string, 'first' | 'last'>([
  ['parenthesized_expression', 'first'],
  ['non_null_expression', 'first'],
  ['as_expression', 'first'],
  ['satisfies_expression', 'first'],
  ['instantiation_expression', 'first'],
  ['type_assertion', 'last'],
]);

/**
 * Nodes that hand back a new subject. The value is new, but it still came from
 * an operand, and that operand is always the first named child: the callee of a
 * call, the collection of an index, the constructor of a `new`, the promise of
 * an `await`.
 */
const SUBJECT_SOURCES = new Set([
  'call_expression',
  'subscript_expression',
  'new_expression',
  'await_expression',
]);

/** The two ways an initializer names something that produced the value. */
const INIT_CALL_KINDS = new Set(['call_expression', 'new_expression']);

/**
 * Where each invoking node holds what it invokes. Constructing from a member
 * asks something of it exactly as calling it does, and the grammar names the
 * two callees differently — reading only the call's field leaves
 * `new this.Svc()` recorded as a value the method read.
 */
const CALLEE_FIELDS = new Map([
  ['call_expression', 'function'],
  ['new_expression', 'constructor'],
]);

/** The grammar types kind() as a union over the whole node vocabulary, not as a plain string. */
function kindOf(node: AstNode): string {
  return String(node.kind());
}

/** Annotations arrive as ": Type"; the leading colon is syntax, not part of the type. */
function typeTextOf(node: AstNode): string | null {
  return node.field('type')?.text().replace(/^:\s*/, '') ?? null;
}

/**
 * Callee of what initialized the field. The operand of a call is its first named
 * child, the same shape a chain's subject follows, so a `new` and a plain call
 * are read the same way.
 */
function initCallOf(node: AstNode): string | null {
  const value = node.field('value');
  if (!value) return null;

  const init = unwrap(value);
  if (!INIT_CALL_KINDS.has(kindOf(init))) return null;

  return namedChildren(init)[0]?.text() ?? null;
}

/**
 * Names of the decorators on a declaration. A decorator applied with arguments
 * wraps its name in a call, so the name sits where a call's callee sits.
 */
function decoratorsOf(node: AstNode): string[] {
  const names: string[] = [];

  for (const child of node.children()) {
    if (kindOf(child) !== 'decorator') continue;

    const applied = namedChildren(child)[0];
    if (!applied) continue;

    const name = kindOf(applied) === 'call_expression'
      ? namedChildren(applied)[0]?.text()
      : applied.text();
    if (name) names.push(name);
  }

  return names;
}

function parameterNodes(node: AstNode): AstNode[] {
  const formal = node.field('parameters');
  if (formal) {
    return formal.children().filter((child) => PARAMETER_KINDS.has(kindOf(child)));
  }

  // Arrow functions written without parentheses expose the single parameter
  // directly instead of a formal_parameters node.
  const single = node.field('parameter');
  return single ? [single] : [];
}

function toParamFact(node: AstNode, functionId: string, position: number): ParamFact {
  const typeText = typeTextOf(node);
  // A parenthesis-free arrow parameter is the bare identifier, with no pattern field.
  const name = node.field('pattern')?.text() ?? node.text();

  return {
    functionId,
    name,
    typeText,
    isPrimitive: typeText !== null && PRIMITIVE_TYPES.has(typeText),
    position,
    // A parameter the signature declares as a member is stored under its own
    // name, with no assignment to read anywhere in the body — unless it falls
    // back to a default, which leaves open whether the member holds what the
    // caller handed in or what the signature built when they handed nothing.
    assignedTo:
      !node.field('value') && node.children().some((child) => PROPERTY_MODIFIERS.has(kindOf(child)))
        ? [name]
        : [],
  };
}

/**
 * Names a parameter introduces. Usually the one it is written as, but a
 * signature that takes its collaborators apart introduces the names inside the
 * pattern instead — and those are what the body's assignments mention. The key
 * of a renamed property is not one of them: it names the field read, not the
 * binding bound. A binding that falls back to a default is not one either: what
 * it holds may be the value the signature reached for rather than anything the
 * caller handed in, and the names beside it in the pattern are unaffected.
 */
function bindingNamesOf(node: AstNode): string[] {
  const pattern = node.field('pattern');
  if (!pattern) return [node.text()];
  if (!BINDING_PATTERNS.has(kindOf(pattern))) return [pattern.text()];

  const names: string[] = [];
  const collect = (current: AstNode): void => {
    if (DEFAULTED_PATTERNS.has(kindOf(current))) return;
    if (BINDING_NAME_KINDS.has(kindOf(current))) names.push(current.text());
    for (const child of current.children()) collect(child);
  };
  collect(pattern);

  return names;
}

/**
 * The member and parameter of `this.x = y`, or null for anything else. Storing
 * a parameter is the constructor keeping what it was handed; an assignment of
 * anything else is the function writing a value of its own.
 */
function storedParameter(node: AstNode): { member: string; param: string } | null {
  const left = node.field('left');
  const right = node.field('right');
  if (!left || !right || kindOf(left) !== MEMBER_KIND || kindOf(unwrap(right)) !== 'identifier') return null;

  const object = left.field('object');
  if (!object || kindOf(unwrap(object)) !== 'this') return null;

  const member = left.field('property')?.text();
  return member ? { member, param: unwrap(right).text() } : null;
}

/**
 * A method declaration carries its own category: the grammar puts a bare
 * `get`/`set` token ahead of an accessor, and the constructor is named by the
 * language. Folding all three into `method` would leave a rule unable to tell
 * construction from behavior.
 */
function methodKindOf(node: AstNode): FunctionKind {
  // The marker sits among the declaration's own children, after any modifier —
  // reading only the first child would miss `public get` and `static get`.
  for (const child of node.children()) {
    const kind = kindOf(child);
    if (kind === 'get') return 'getter';
    if (kind === 'set') return 'setter';
  }

  return node.field('name')?.text() === 'constructor' ? 'constructor' : 'method';
}

function nameOf(node: AstNode, hint: string | null): string {
  return node.field('name')?.text() ?? hint ?? ANONYMOUS_FUNCTION;
}

function toFunctionFact(
  node: AstNode,
  kind: FunctionKind,
  owner: string | null,
  parentId: string | null,
  hint: string | null,
  index: number,
  paramCount: number,
): FunctionFact {
  const range = node.range();
  const line = range.start.line + 1;
  const endLine = range.end.line + 1;

  return {
    id: `f${index}`,
    name: nameOf(node, hint),
    owner,
    parentId,
    kind,
    line,
    endLine,
    paramCount,
    lineCount: endLine - line + 1,
    statementCount: statementCountOf(node),
    // Filled once the whole body has been walked; the fact is about what the
    // body holds, and none of it has been read yet at this point.
    branchCount: 0,
    ownCallCount: 0,
  };
}

/**
 * Statements a body holds, seen through the wrappers that only group them. A
 * label names a statement and a bare block scopes one, and neither changes what
 * runs inside — so counting either as one would let any amount of work be
 * written as the single statement a pure hand-off is allowed. Everything else
 * counts as one, however much it nests: what a decision holds is the decision's,
 * and the branch count is what says so.
 */
function statementsIn(node: AstNode): number {
  const kind = kindOf(node);
  if (kind === 'labeled_statement') {
    const body = node.field('body');
    return body ? statementsIn(body) : 1;
  }
  // Only the blocks under the wrapper are descended into: a `catch` sits among
  // the same children and is the one clause whose contents are its own.
  if (GROUPING_KINDS.has(kind)) {
    return namedChildren(node)
      .filter((child) => kindOf(child) === 'statement_block' || GROUPING_KINDS.has(kindOf(child)))
      .reduce((total, child) => total + statementsIn(child), 0);
  }
  if (kind !== 'statement_block') return 1;

  return namedChildren(node)
    .filter((child) => kindOf(child) !== 'comment')
    .reduce((total, child) => total + statementsIn(child), 0);
}

/**
 * Statements the body holds. A body that is an expression rather than a block —
 * the concise arrow — is the one statement it evaluates, and a declaration with
 * no body at all states nothing to count.
 */
function statementCountOf(node: AstNode): number {
  const body = node.field('body');
  if (!body) return 0;
  if (kindOf(body) !== 'statement_block') return 1;

  return statementsIn(body);
}

interface Tables {
  functions: FunctionFact[];
  params: ParamFact[];
  classes: ClassFact[];
  fields: FieldFact[];
  refs: RefFact[];
}

/** What the walk knows about where it currently is in the tree. */
interface Scope {
  /** Id of the class whose body the walk is directly inside. */
  owner: string | null;
  /**
   * Id of the class the walk is anywhere inside. Unlike `owner` it survives every
   * boundary but another class, because what it answers is where the code is
   * written, not which member declares it.
   */
  enclosingClass: string | null;
  /** Binding name to lend to an anonymous function held by a declarator. */
  hint: string | null;
  functionId: string | null;
  /**
   * Whether the walk is inside something the body decided to run. An assignment
   * under a decision may not happen, so reading it as the member's origin would
   * state as fact what the source leaves open.
   */
  decided: boolean;
  /**
   * Whether the walk is inside a signature rather than a body. A default settles
   * what the caller left out before the body runs, so a decision written there
   * is not one the body takes — and the exemption ends at the next function,
   * since a closure sitting in a default still has a body of its own.
   */
  inSignature: boolean;
  /**
   * Names a local declaration has taken over where the walk currently is. A
   * local takes the name over only inside the block that declares it, so this
   * travels down rather than covering the whole function: a block further down
   * is somewhere an assignment above it never was.
   */
  shadowed: ReadonlySet<string>;
}

interface State {
  tables: Tables;
  /** Chain members already folded into a ref, keyed by source range. */
  consumed: Set<string>;
  /**
   * Members a call puts in callee position, keyed by source range. The walk
   * meets the call before the member it holds, so the mark is left here for the
   * member to read when its turn comes.
   */
  invoked: Set<string>;
  /**
   * Members each function stores its parameters into: function id, then
   * parameter name to member name. The parameters are recorded on the way into
   * the function, before the body that keeps them has been read, so the
   * assignments wait here until the whole file is walked.
   */
  stored: Map<string, Map<string, string[]>>;
  /**
   * Decision points counted per function. Counting on the way down attributes
   * each one to the function whose body holds it, so a closure keeps its own
   * decisions instead of charging them to the method that declares it.
   */
  branches: Map<string, number>;
  /** Calls to a plain name counted per function, attributed as the branches are. */
  ownCalls: Map<string, number>;
  /** Parameter each name in a function binds to, keyed `functionId:name`. */
  bound: Map<string, ParamFact>;
}

/**
 * One node as the walk meets it: the node itself, the kind already read off it,
 * where the walk stands, and what it is filling in. The four travel together
 * through every record, and the kind rides along because the walk has read it
 * once already and each record would otherwise read it again.
 */
interface Visit {
  node: AstNode;
  nodeKind: string;
  scope: Scope;
  state: State;
}

/**
 * Names a block declares for itself. Only what the block writes directly counts:
 * a declaration further in belongs to the block that holds it, which is where
 * the name is taken over and nowhere else.
 */
/**
 * Names a binding pattern takes over. A defaulted binding is one of them, unlike
 * in a signature: what the default settles is the value the name holds, not
 * whether the block owns the name now. So the pair is entered on the left, and
 * the fallback written on the right — which binds nothing — is left alone.
 */
function patternNames(node: AstNode): string[] {
  const kind = kindOf(node);
  if (BINDING_NAME_KINDS.has(kind)) return [node.text()];
  // A computed key is an expression picking which property to read, so the
  // names it mentions are read there rather than taken over here — the same
  // standing the key of a renamed property has.
  if (kind === COMPUTED_KEY_KIND) return [];
  if (DEFAULTED_PATTERNS.has(kind)) {
    const left = node.field('left');
    return left ? patternNames(left) : [];
  }

  return namedChildren(node).flatMap(patternNames);
}

/**
 * The assignment a resource declarator is written as, past the await a disposal
 * takes and any comment standing between the two.
 */
function declaratorAssignment(node: AstNode): AstNode | null {
  const assignment =
    kindOf(node) === 'await_expression'
      ? namedChildren(node).find((child) => kindOf(child) !== 'comment')
      : node;

  return assignment && kindOf(assignment) === 'assignment_expression' ? assignment : null;
}

/**
 * The bindings a resource declaration takes over, empty when the statement is
 * not one. Several resources are written as a single sequence and the grammar
 * carries the keyword on the first of them alone, so the statement that one
 * opens is what makes the rest declarations too. Only a statement declares for
 * the block: the same assignment written in the head of a loop is the loop's,
 * and the name is the enclosing block's again once the loop is over.
 */
function resourceBindingsIn(statement: AstNode): AstNode[] {
  if (kindOf(statement) !== 'expression_statement') return [];

  const written = namedChildren(statement)[0];
  if (!written) return [];

  const declarators = kindOf(written) === 'sequence_expression' ? namedChildren(written) : [written];
  const opening = declarators[0] ? declaratorAssignment(declarators[0]) : null;
  const keyword = opening?.children()[0];
  if (!keyword || kindOf(keyword) !== RESOURCE_KEYWORD) return [];

  return declarators.flatMap((declarator) => {
    const bound = declaratorAssignment(declarator)?.field('left');
    return bound ? [bound] : [];
  });
}

function namesDeclaredIn(node: AstNode): string[] {
  return namedChildren(node).flatMap((child) => {
    const kind = kindOf(child);
    if (SELF_NAMED_DECLARATIONS.has(kind)) {
      const name = child.field('name');
      return name ? [name.text()] : [];
    }
    const resources = resourceBindingsIn(child);
    if (resources.length > 0) return resources.flatMap(patternNames);
    if (!DECLARATION_KINDS.has(kind)) return [];

    return namedChildren(child)
      .filter((declarator) => kindOf(declarator) === 'variable_declarator')
      .flatMap((declarator) => {
        const name = declarator.field('name');
        return name ? patternNames(name) : [];
      });
  });
}

/** Whether the node is a point where control takes one path or another. */
function isBranch(node: AstNode, nodeKind: string): boolean {
  if (BRANCH_KINDS.has(nodeKind)) return true;

  return nodeKind === 'binary_expression' && SHORT_CIRCUIT.has(node.field('operator')?.text() ?? '');
}

function rangeKey(node: AstNode): string {
  const { start, end } = node.range();
  return `${start.line}:${start.column}:${end.line}:${end.column}`;
}

/** Keywords and punctuation are anonymous; only real nodes carry a name. */
function namedChildren(node: AstNode): AstNode[] {
  return node.children().filter((child) => child.isNamed());
}

/** Syntax that wraps an expression without changing the subject it denotes. */
function unwrap(node: AstNode): AstNode {
  let current = node;

  for (;;) {
    const side = TRANSPARENT_KINDS.get(kindOf(current));
    if (!side) return current;

    const operands = namedChildren(current);
    const inner = side === 'first' ? operands[0] : operands[operands.length - 1];
    if (!inner) return current;

    current = inner;
  }
}

/**
 * Names the subject an expression ultimately hangs off. A call, an index, a
 * `new` or an `await` produces a new value, but that value still comes from
 * somewhere, and naming that origin is what keeps the access attributable.
 */
function rootOf(node: AstNode): string | null {
  let current = unwrap(node);

  for (;;) {
    const kind = kindOf(current);
    if (kind === 'identifier' || kind === 'this') return current.text();

    const next = kind === MEMBER_KIND ? current.field('object') : null;
    const source = next ?? (SUBJECT_SOURCES.has(kind) ? namedChildren(current)[0] : undefined);
    if (!source) return null;

    current = unwrap(source);
  }
}

/**
 * Folds an access chain into a single ref. Folding stops at the first node that
 * is not a member access, so `repo.query().name` yields depth 1 rather than 2 —
 * the call returns a new subject, and treating that as one deep chain is what
 * makes fluent code look like a Demeter violation. The chain below the call is
 * left unconsumed, so it is measured on its own as the separate access it is.
 */
function toRefFact(
  node: AstNode,
  functionId: string | null,
  classId: string | null,
  consumed: Set<string>,
  invoked: Set<string>,
): RefFact | null {
  let current = node;
  let prop = '';
  let terminal = '';
  let depth = 0;

  while (kindOf(current) === MEMBER_KIND) {
    consumed.add(rangeKey(current));
    prop = current.field('property')?.text() ?? prop;
    // Folding runs from the outside in, so the first property read is the one
    // the chain ends in.
    if (depth === 0) terminal = prop;
    depth += 1;

    const object = current.field('object');
    if (!object) break;
    current = unwrap(object);
  }

  const root = rootOf(current);
  if (root === null) return null;

  return {
    functionId,
    classId,
    root,
    prop,
    terminal,
    depth,
    // The mark sits on the outermost member, which is the one the chain folds
    // from — the hops below it are the subject being reached, not the callee.
    isCall: invoked.has(rangeKey(node)),
    line: node.range().start.line + 1,
  };
}

function toClassFact(node: AstNode, index: number, hint: string | null): ClassFact {
  const members = node.field('body')?.children() ?? [];

  return {
    id: `c${index}`,
    // A class the source holds in a binding is named after it, exactly as an
    // anonymous function is, and the language agrees: `const C = class {}`
    // leaves `C.name` as 'C'.
    name: node.field('name')?.text() ?? hint ?? ANONYMOUS_FUNCTION,
    line: node.range().start.line + 1,
    methodCount: members.filter((member) => kindOf(member) === METHOD_KIND).length,
    fieldCount: members.filter((member) => kindOf(member) === FIELD_KIND).length,
  };
}

/**
 * The function this node opens, if it opens one: the parameters it is handed,
 * the names those bind, and the fact for the function itself. The id is handed
 * back for the children to carry.
 */
function declareFunction({ node, nodeKind, scope, state }: Visit): string | null {
  const baseKind = FUNCTION_KINDS.get(nodeKind);
  if (!baseKind) return null;

  const { tables } = state;
  const kind = nodeKind === METHOD_KIND ? methodKindOf(node) : baseKind;
  const id = `f${tables.functions.length}`;
  const parameters = parameterNodes(node);
  const facts = parameters.map((param, position) => toParamFact(param, id, position));
  tables.params.push(...facts);
  // The name a body's assignment mentions is a name the parameter binds, not
  // the text the parameter is written as, and the two differ whenever the
  // signature takes its collaborators apart.
  parameters.forEach((param, position) => {
    // A parameter that falls back to a default may hold what the signature
    // reached for rather than anything the caller handed in. Leaving it
    // unbound is what stops an assignment that mentions it from stating an
    // outside origin, the same doubt the property modifier already answers to.
    if (param.field('value')) return;
    for (const name of bindingNamesOf(param)) state.bound.set(`${id}:${name}`, facts[position]!);
  });
  // Only a method declaration is a member the class body declares. A field
  // initializer, a static block and a nested closure all sit inside the class
  // without being members of it, and owning them would put the class view at
  // odds with the methodCount the same class reports.
  const owner = nodeKind === METHOD_KIND ? scope.owner : null;
  tables.functions.push(
    toFunctionFact(
      node,
      kind,
      owner,
      scope.functionId,
      scope.hint,
      tables.functions.length,
      parameters.length,
    ),
  );

  return id;
}

/**
 * The class this node opens, if it opens one. The id is handed back rather than
 * written into the scope from in here, so what the children inherit is settled
 * in a single place.
 */
function declareClass({ node, nodeKind, scope, state }: Visit): string | null {
  if (!isClass(node, nodeKind)) return null;

  const classFact = toClassFact(node, state.tables.classes.length, scope.hint);
  state.tables.classes.push(classFact);

  return classFact.id;
}

/** The field a class body writes, recorded against the class that declares it. */
function recordField({ node, nodeKind, scope, state }: Visit): void {
  if (nodeKind !== FIELD_KIND || !scope.owner) return;

  state.tables.fields.push({
    classId: scope.owner,
    name: node.field('name')?.text() ?? ANONYMOUS_FUNCTION,
    typeText: typeTextOf(node),
    initCall: initCallOf(node),
    decorators: decoratorsOf(node),
    line: node.range().start.line + 1,
  });
}

/**
 * The decision taken at this node, counted for the function whose body takes
 * it. A decision written in a signature settles what the caller left out before
 * the body runs, so it is not one the body took.
 */
function recordBranch({ node, nodeKind, scope, state }: Visit): void {
  if (!scope.functionId || scope.inSignature || !isBranch(node, nodeKind)) return;

  state.branches.set(scope.functionId, (state.branches.get(scope.functionId) ?? 0) + 1);
}

/**
 * The member an assignment stores a parameter into. An assignment under a
 * decision may never happen, and a name a local has taken over is not the
 * parameter any more — neither states where the member came from.
 */
function recordStoredParameter({ node, nodeKind, scope, state }: Visit): void {
  if (nodeKind !== 'assignment_expression' || !scope.functionId || scope.decided) return;

  const stored = storedParameter(node);
  if (!stored || scope.shadowed.has(stored.param)) return;

  const byName = state.stored.get(scope.functionId) ?? new Map<string, string[]>();
  byName.set(stored.param, [...(byName.get(stored.param) ?? []), stored.member]);
  state.stored.set(scope.functionId, byName);
}

/**
 * The call written at this node. The callee is marked where it stands so the
 * member can read the mark when the walk reaches it, and a call to a plain name
 * is counted as work the body does rather than hands on.
 */
function recordCalls({ node, nodeKind, scope, state }: Visit): void {
  const calleeField = CALLEE_FIELDS.get(nodeKind);
  if (!calleeField) return;

  const callee = node.field(calleeField);
  if (!callee) return;

  const target = unwrap(callee);
  state.invoked.add(rangeKey(target));
  // A call through a member is the reach the refs already record. A call to
  // a plain name records nothing anywhere else, and it is the body doing
  // something itself rather than handing the question on — the body, not the
  // signature, on the same reasoning that keeps a default out of the branches.
  if (scope.functionId && !scope.inSignature && kindOf(target) !== MEMBER_KIND) {
    state.ownCalls.set(scope.functionId, (state.ownCalls.get(scope.functionId) ?? 0) + 1);
  }
}

/**
 * The reach this member states, unless an outer member has already folded it
 * in. A chain is recorded from its outermost node, so every hop below that one
 * is part of the subject being reached and not a reach of its own.
 */
function recordRef({ node, nodeKind, scope, state }: Visit): void {
  if (nodeKind !== MEMBER_KIND || state.consumed.has(rangeKey(node))) return;

  const ref = toRefFact(node, scope.functionId, scope.enclosingClass, state.consumed, state.invoked);
  if (ref) state.tables.refs.push(ref);
}

/**
 * The scope the children are walked under. What the walk knows is either
 * carried down, dropped at the boundary that ends it, or replaced by what this
 * node has just declared.
 */
function scopeForChildren(
  { node, nodeKind, scope }: Visit,
  functionId: string | null,
  classId: string | null,
): Scope {
  const baseKind = FUNCTION_KINDS.get(nodeKind);

  return {
    ...scope,
    // A declarator lends its binding name to the anonymous function it holds, so
    // the arrow is named after the const rather than reported as anonymous.
    // Anywhere else the name reaches only what the declarator directly holds,
    // except through syntax that wraps an expression without changing the
    // subject it denotes: a cast or a pair of parentheses around an arrow leaves
    // it the same function the const named, so dropping the hint there would
    // report as anonymous something the source does name.
    hint:
      nodeKind === 'variable_declarator'
        ? (node.field('name')?.text() ?? null)
        : TRANSPARENT_KINDS.has(nodeKind)
          ? scope.hint
          : null,
    // The class lends its id one level down, to whatever its own body declares,
    // and no further: an object literal writes its methods with the same node
    // that a class body does, so an owner surviving any other boundary would
    // leave a class claiming members it never declared.
    owner: classId ?? (nodeKind === 'class_body' ? scope.owner : null),
    enclosingClass: classId ?? scope.enclosingClass,
    functionId: functionId ?? scope.functionId,
    // A function starts out having decided nothing: the decisions taken to
    // reach it are not decisions its own body takes.
    decided: !baseKind && (scope.decided || isBranch(node, nodeKind)),
    inSignature: !baseKind && (scope.inSignature || nodeKind === SIGNATURE_KIND),
    // A function writes its own parameters, so a name a surrounding block took
    // over is bound again in here and means the parameter once more. What the
    // set describes is a collision with the parameters of the function being
    // walked, and those are the ones the function about to open declares.
    shadowed: baseKind
      ? new Set<string>()
      : nodeKind === BLOCK_KIND
        ? new Set([...scope.shadowed, ...namesDeclaredIn(node)])
        : scope.shadowed,
  };
}

/**
 * Every fact this node states, then the same walk over what it holds. The
 * recursion comes last because a record may mark the tree for the ones below it
 * to read: an outer member folds the chain under it, and a call marks the
 * callee the member below will ask about.
 */
function walk(node: AstNode, scope: Scope, state: State): void {
  const visit: Visit = { node, nodeKind: kindOf(node), scope, state };

  const functionId = declareFunction(visit);
  const classId = declareClass(visit);
  recordField(visit);
  recordBranch(visit);
  recordStoredParameter(visit);
  recordCalls(visit);
  recordRef(visit);

  const next = scopeForChildren(visit, functionId, classId);

  for (const child of node.children()) {
    walk(child, next, state);
  }
}

export async function extractTypescriptFacts(filePath: string, cwd: string): Promise<FactStore> {
  const startedAt = performance.now();
  const root = await getFileRoot(filePath, cwd);
  const tables: Tables = { functions: [], params: [], classes: [], fields: [], refs: [] };

  const stored = new Map<string, Map<string, string[]>>();
  const branches = new Map<string, number>();
  const ownCalls = new Map<string, number>();
  const bound = new Map<string, ParamFact>();

  if (root) {
    walk(
      root,
      {
        owner: null,
        enclosingClass: null,
        hint: null,
        functionId: null,
        decided: false,
        inSignature: false,
        shadowed: new Set(),
      },
      { tables, consumed: new Set(), invoked: new Set(), stored, branches, ownCalls, bound },
    );

    // One parameter may fill several members: taken apart it hands in one per
    // name, and declared as a property it can still be kept under a second name
    // by the body. Each name adds to what the parameter already states rather
    // than replacing it, and a member already there is not stated twice.
    for (const [functionId, byName] of stored) {
      for (const [name, members] of byName) {
        const param = bound.get(`${functionId}:${name}`);
        if (!param) continue;

        param.assignedTo = [...new Set([...param.assignedTo, ...members])];
      }
    }

    for (const fn of tables.functions) {
      fn.branchCount = branches.get(fn.id) ?? 0;
      fn.ownCallCount = ownCalls.get(fn.id) ?? 0;
    }
  }

  return {
    file: filePath,
    // Hashing the parsed text rather than the file on disk keeps the store tied
    // to the source it actually describes, even when the parse came from cache.
    content_hash: hashText(root?.text() ?? ''),
    ...tables,
    extract_ms: performance.now() - startedAt,
  };
}
