import type { AstNode } from '../../adapters/ast-grep.js';
import { ANONYMOUS_FUNCTION } from '../schema.js';
import type { FunctionFact, FunctionKind, ParamFact } from '../schema.js';
import {
  BINDING_NAME_KINDS,
  DEFAULTED_PATTERNS,
  MEMBER_KIND,
  kindOf,
  namedChildren,
  typeTextOf,
  unwrap,
} from './ast-node.js';

export const METHOD_KIND = 'method_definition';

export const FUNCTION_KINDS = new Map<string, FunctionKind>([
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

const PRIMITIVE_TYPES = new Set(['string', 'number', 'boolean', 'bigint', 'symbol']);

const PARAMETER_KINDS = new Set(['required_parameter', 'optional_parameter']);

/**
 * Syntax that holds statements without deciding anything of its own. A `try`
 * chooses nothing — it runs what it holds — and a `finally` runs whatever
 * happened before it, so both group the way a bare block does. The `catch` is
 * left out on the rule the count already follows: it is a decision, and what a
 * decision holds is the decision's.
 */
const GROUPING_KINDS = new Set(['try_statement', 'finally_clause']);

/** Patterns that bind several names at once instead of naming the parameter. */
const BINDING_PATTERNS = new Set(['object_pattern', 'array_pattern']);

/** Modifiers that make a parameter declare the member it fills, with no assignment written. */
const PROPERTY_MODIFIERS = new Set(['accessibility_modifier', 'readonly', 'override_modifier']);

export function parameterNodes(node: AstNode): AstNode[] {
  const formal = node.field('parameters');
  if (formal) {
    return formal.children().filter((child) => PARAMETER_KINDS.has(kindOf(child)));
  }

  // Arrow functions written without parentheses expose the single parameter
  // directly instead of a formal_parameters node.
  const single = node.field('parameter');
  return single ? [single] : [];
}

export function toParamFact(node: AstNode, functionId: string, position: number): ParamFact {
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
export function bindingNamesOf(node: AstNode): string[] {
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
export function storedParameter(node: AstNode): { member: string; param: string } | null {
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
export function methodKindOf(node: AstNode): FunctionKind {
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

export function toFunctionFact(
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
