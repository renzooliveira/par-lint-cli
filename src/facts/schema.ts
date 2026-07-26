/**
 * Normalized facts extracted from a source file, one store per file.
 *
 * Portability constraint: no field may be specific to TypeScript. `kind` is a
 * closed vocabulary and type information travels as opaque text, so a future
 * extractor for another language fills the same tables instead of widening
 * them. A schema that absorbs parser detail cannot be reused, and reuse is the
 * entire point of extracting facts once.
 */

export type FunctionKind = 'function' | 'method' | 'arrow' | 'constructor' | 'getter' | 'setter';

export interface FunctionFact {
  id: string;
  name: string;
  /** Declaring class, or null when the function stands on its own. */
  owner: string | null;
  kind: FunctionKind;
  line: number;
  endLine: number;
  paramCount: number;
  lineCount: number;
}

export interface ParamFact {
  functionId: string;
  name: string;
  /** Type exactly as written, kept opaque so any language fills the same field. */
  typeText: string | null;
  isPrimitive: boolean;
  position: number;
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
  line: number;
}

export interface FactStore {
  file: string;
  functions: FunctionFact[];
  params: ParamFact[];
  classes: ClassFact[];
  fields: FieldFact[];
}
