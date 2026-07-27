import { getFileRoot, type AstNode } from '../adapters/ast-grep.js';
import { hashText } from '../engine/cache.js';
import { ANONYMOUS_FUNCTION } from './schema.js';
import {
  MEMBER_KIND,
  isBranch,
  isClass,
  kindOf,
  rangeKey,
  typeTextOf,
  unwrap,
} from './typescript/ast-node.js';
import {
  FIELD_KIND,
  decoratorsOf,
  initCallOf,
  toClassFact,
} from './typescript/class-facts.js';
import {
  FUNCTION_KINDS,
  METHOD_KIND,
  bindingNamesOf,
  methodKindOf,
  parameterNodes,
  storedParameter,
  toFunctionFact,
  toParamFact,
} from './typescript/function-facts.js';
import { CALLEE_FIELDS, toRefFact } from './typescript/ref-facts.js';
import { scopeForChildren } from './typescript/scope.js';
import type { Scope, State, Tables, Visit } from './typescript/scope.js';
import type { FactStore, ParamFact } from './schema.js';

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
