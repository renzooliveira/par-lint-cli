import type { AstNode } from '../../adapters/ast-grep.js';
import type { RefFact } from '../schema.js';
import { MEMBER_KIND, kindOf, namedChildren, rangeKey, unwrap } from './ast-node.js';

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

/**
 * Where each invoking node holds what it invokes. Constructing from a member
 * asks something of it exactly as calling it does, and the grammar names the
 * two callees differently — reading only the call's field leaves
 * `new this.Svc()` recorded as a value the method read.
 */
export const CALLEE_FIELDS = new Map([
  ['call_expression', 'function'],
  ['new_expression', 'constructor'],
]);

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
export function toRefFact(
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
