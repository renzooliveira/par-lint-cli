import type { AstNode } from '../../adapters/ast-grep.js';
import type { ClassFact, FieldFact, FunctionFact, ParamFact, RefFact } from '../schema.js';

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
