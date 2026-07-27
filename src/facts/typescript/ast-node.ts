import type { AstNode } from '../../adapters/ast-grep.js';

export const MEMBER_KIND = 'member_expression';

/**
 * Kinds that open a class. A class handed back as a value declares its members
 * exactly like a named one, so what makes a class here is the body it writes and
 * not whether a statement or an expression holds it. The `class` keyword carries
 * the same kind as the expression it opens, and is told apart by having no body.
 */
const CLASS_KINDS = new Set(['class_declaration', 'class', 'abstract_class_declaration']);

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

/** Nodes inside a pattern that bind a name, as opposed to naming a property read. */
export const BINDING_NAME_KINDS = new Set(['identifier', 'shorthand_property_identifier_pattern']);

/** Pattern nodes that pair a binding with the value to fall back to. */
export const DEFAULTED_PATTERNS = new Set(['object_assignment_pattern', 'assignment_pattern']);

/**
 * Syntax that wraps an expression without changing the subject it denotes,
 * mapped to where its operand sits among the named children. Everything puts
 * the operand first except the angle-bracket assertion, which writes the type
 * ahead of the value it asserts about. What unites them is that each one leaves
 * the subject it wraps identical — not that each one disappears, since
 * parentheses survive into JavaScript whenever precedence needs them.
 */
export const TRANSPARENT_KINDS = new Map<string, 'first' | 'last'>([
  ['parenthesized_expression', 'first'],
  ['non_null_expression', 'first'],
  ['as_expression', 'first'],
  ['satisfies_expression', 'first'],
  ['instantiation_expression', 'first'],
  ['type_assertion', 'last'],
]);

export function isClass(node: AstNode, nodeKind: string): boolean {
  return CLASS_KINDS.has(nodeKind) && node.field('body') !== null;
}

/** The grammar types kind() as a union over the whole node vocabulary, not as a plain string. */
export function kindOf(node: AstNode): string {
  return String(node.kind());
}

/** Annotations arrive as ": Type"; the leading colon is syntax, not part of the type. */
export function typeTextOf(node: AstNode): string | null {
  return node.field('type')?.text().replace(/^:\s*/, '') ?? null;
}

/** Whether the node is a point where control takes one path or another. */
export function isBranch(node: AstNode, nodeKind: string): boolean {
  if (BRANCH_KINDS.has(nodeKind)) return true;

  return nodeKind === 'binary_expression' && SHORT_CIRCUIT.has(node.field('operator')?.text() ?? '');
}

export function rangeKey(node: AstNode): string {
  const { start, end } = node.range();
  return `${start.line}:${start.column}:${end.line}:${end.column}`;
}

/** Keywords and punctuation are anonymous; only real nodes carry a name. */
export function namedChildren(node: AstNode): AstNode[] {
  return node.children().filter((child) => child.isNamed());
}

/** Syntax that wraps an expression without changing the subject it denotes. */
export function unwrap(node: AstNode): AstNode {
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
