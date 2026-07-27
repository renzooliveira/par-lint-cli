import type { AstNode } from '../../adapters/ast-grep.js';
import type { ClassFact, FieldFact, FunctionFact, ParamFact, RefFact } from '../schema.js';
import {
  BINDING_NAME_KINDS,
  DEFAULTED_PATTERNS,
  TRANSPARENT_KINDS,
  isBranch,
  kindOf,
  namedChildren,
} from './ast-node.js';
import { FUNCTION_KINDS } from './function-facts.js';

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

export interface Tables {
  functions: FunctionFact[];
  params: ParamFact[];
  classes: ClassFact[];
  fields: FieldFact[];
  refs: RefFact[];
}

/** What the walk knows about where it currently is in the tree. */
export interface Scope {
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

export interface State {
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
export interface Visit {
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

/**
 * The scope the children are walked under. What the walk knows is either
 * carried down, dropped at the boundary that ends it, or replaced by what this
 * node has just declared.
 */
export function scopeForChildren(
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
