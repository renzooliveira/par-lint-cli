/**
 * Normalized facts extracted from a source file, one store per file.
 *
 * Portability constraint: no field may be specific to TypeScript. `kind` is a
 * closed vocabulary and type information travels as opaque text, so a future
 * extractor for another language fills the same tables instead of widening
 * them. A schema that absorbs parser detail cannot be reused, and reuse is the
 * entire point of extracting facts once.
 */

export type FunctionKind = 'function' | 'method' | 'lambda' | 'constructor' | 'getter' | 'setter';

/**
 * The `name` a function gets when the source reaches it by no name at all — a
 * callback written where it is passed. Part of the schema rather than of one
 * extractor because a rule that treats the nameless case apart has to be able
 * to recognize it without knowing which extractor filled the table.
 */
export const ANONYMOUS_FUNCTION = '(anonymous)';

export interface FunctionFact {
  id: string;
  name: string;
  /**
   * Id of the class that declares this function, or null when it stands on its
   * own. An id rather than a name because one file may hold two classes of the
   * same name, and a nested closure is not a member of the class it sits in.
   */
  owner: string | null;
  /**
   * Id of the function this one is declared inside, or null at file or class
   * level. A closure runs on behalf of the function that declares it, so a rule
   * counting per function needs the way back out of the closure.
   */
  parentId: string | null;
  kind: FunctionKind;
  line: number;
  endLine: number;
  paramCount: number;
  lineCount: number;
  /**
   * Statements the body holds directly, and 0 when the function declares no
   * body. One statement is the whole of what the function does; more than one
   * means it decided something along the way. No count of member accesses
   * reveals that — a guard clause reaches no member at all — and line count
   * cannot either, since a statement may be written across many lines.
   */
  statementCount: number;
  /**
   * Points in the body where control takes one path or another — a branch, a
   * loop, a case, a recovery, a short-circuit. Zero means the function does the
   * one thing it states. The statement count does not answer this: a try, a
   * switch and a conditional expression each fit in a single statement and each
   * decides something.
   */
  branchCount: number;
  /**
   * Calls the body makes on its own, rather than through something it reached.
   * A reach through a member is recorded as a ref and can be read there; a call
   * to a plain name leaves no ref at all, so without this a body doing its own
   * work inside the arguments of a hand-off — `svc.create(validate(input))` —
   * counts one statement, no decision and one ref, and reads as a pure
   * hand-off. Zero means whatever the body does, it does not do it itself.
   */
  ownCallCount: number;
}

export interface ParamFact {
  functionId: string;
  name: string;
  /** Type exactly as written, kept opaque so any language fills the same field. */
  typeText: string | null;
  isPrimitive: boolean;
  position: number;
  /**
   * Members of the enclosing class this parameter is stored into, and empty
   * when the function does not keep it. Keeping a parameter is what makes a
   * member a collaborator handed in from outside, and it is not recoverable
   * from names: the member may be stored under another name, and a member the
   * class built for itself may share a name with a parameter that never
   * reaches it. A list because one collaborator may be kept under two names.
   */
  assignedTo: string[];
}

export interface ClassFact {
  id: string;
  name: string;
  line: number;
  methodCount: number;
  fieldCount: number;
}

export interface FieldFact {
  classId: string;
  name: string;
  typeText: string | null;
  /**
   * Callee of the expression the field is initialized with, when it is a call,
   * and null otherwise. Whether the field was handed to the class or built by it
   * is the distinction rules read here; the callee travels as opaque text, like
   * the type does, so any language fills the same field.
   */
  initCall: string | null;
  /**
   * Names of the decorators applied to the field, without their arguments, and
   * empty when there are none. A decorator is how something outside the class
   * reads or fills the field, so it is what tells a rule the field is not the
   * class's alone.
   */
  decorators: string[];
  line: number;
}

export interface RefFact {
  /** Enclosing function, or null when the access sits at file scope. */
  functionId: string | null;
  /**
   * Class whose body contains the access, or null outside every class. The
   * enclosing function does not answer this — a field initializer holds an arrow
   * no class owns — and without it two classes declaring the same field name
   * read as one.
   */
  classId: string | null;
  /**
   * Root of the access chain. The implicit receiver is normalized to `this`
   * whatever the source language calls it, so own access stays countable
   * against foreign access.
   */
  root: string;
  /** First property reached from the root. */
  prop: string;
  /** Last property the chain reaches. Equal to `prop` when the chain is one hop. */
  terminal: string;
  /** Property hops from the root. A call resets it: a new call yields a new subject. */
  depth: number;
  /**
   * Whether the chain was invoked rather than only read. Asking something of a
   * member hands the question over; reading a member brings a value back to
   * decide with. A rule that cannot tell the two apart has to guess which one
   * the source meant.
   */
  isCall: boolean;
  line: number;
}

export interface FactStore {
  file: string;
  /**
   * Hash of the source these facts were read from. It identifies the content
   * itself rather than the file, so a store is never confused with the facts of
   * a different version of the same path.
   */
  content_hash: string;
  functions: FunctionFact[];
  params: ParamFact[];
  classes: ClassFact[];
  fields: FieldFact[];
  refs: RefFact[];
  /**
   * Wall time spent building this store. Extraction cost is a rejection
   * criterion for the phases that widen the schema, so every store carries
   * what it cost rather than leaving that to be measured after the fact.
   */
  extract_ms: number;
}
