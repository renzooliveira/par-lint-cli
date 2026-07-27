import type { AstNode } from '../../adapters/ast-grep.js';
import { ANONYMOUS_FUNCTION } from '../schema.js';
import type { ClassFact } from '../schema.js';
import { kindOf, namedChildren, unwrap } from './ast-node.js';
import { METHOD_KIND } from './function-facts.js';

export const FIELD_KIND = 'public_field_definition';

/** The two ways an initializer names something that produced the value. */
const INIT_CALL_KINDS = new Set(['call_expression', 'new_expression']);

/**
 * Callee of what initialized the field. The operand of a call is its first named
 * child, the same shape a chain's subject follows, so a `new` and a plain call
 * are read the same way.
 */
export function initCallOf(node: AstNode): string | null {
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
export function decoratorsOf(node: AstNode): string[] {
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

export function toClassFact(node: AstNode, index: number, hint: string | null): ClassFact {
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
