import { getFileRoot, type AstNode } from '../adapters/ast-grep.js';
import type {
  ClassFact,
  FactStore,
  FieldFact,
  FunctionFact,
  FunctionKind,
  ParamFact,
} from './schema.js';

const FIELD_KIND = 'public_field_definition';
const METHOD_KIND = 'method_definition';

const PRIMITIVE_TYPES = new Set(['string', 'number', 'boolean', 'bigint', 'symbol']);

const FUNCTION_KINDS = new Map<string, FunctionKind>([
  ['function_declaration', 'function'],
  ['function_expression', 'function'],
  ['method_definition', 'method'],
  ['arrow_function', 'arrow'],
]);

const PARAMETER_KINDS = new Set(['required_parameter', 'optional_parameter']);

/** The grammar types kind() as a union over the whole node vocabulary, not as a plain string. */
function kindOf(node: AstNode): string {
  return String(node.kind());
}

/** Annotations arrive as ": Type"; the leading colon is syntax, not part of the type. */
function typeTextOf(node: AstNode): string | null {
  return node.field('type')?.text().replace(/^:\s*/, '') ?? null;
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

  return {
    functionId,
    // A parenthesis-free arrow parameter is the bare identifier, with no pattern field.
    name: node.field('pattern')?.text() ?? node.text(),
    typeText,
    isPrimitive: typeText !== null && PRIMITIVE_TYPES.has(typeText),
    position,
  };
}

function nameOf(node: AstNode, hint: string | null): string {
  return node.field('name')?.text() ?? hint ?? '(anonymous)';
}

function toFunctionFact(
  node: AstNode,
  kind: FunctionKind,
  owner: string | null,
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
    kind,
    line,
    endLine,
    paramCount,
    lineCount: endLine - line + 1,
  };
}

interface Tables {
  functions: FunctionFact[];
  params: ParamFact[];
  classes: ClassFact[];
  fields: FieldFact[];
}

interface Owner {
  id: string;
  name: string;
}

function toClassFact(node: AstNode, index: number): ClassFact {
  const members = node.field('body')?.children() ?? [];

  return {
    id: `c${index}`,
    name: node.field('name')?.text() ?? '(anonymous)',
    line: node.range().start.line + 1,
    methodCount: members.filter((member) => kindOf(member) === METHOD_KIND).length,
    fieldCount: members.filter((member) => kindOf(member) === FIELD_KIND).length,
  };
}

function walk(node: AstNode, owner: Owner | null, hint: string | null, tables: Tables): void {
  const nodeKind = kindOf(node);
  const kind = FUNCTION_KINDS.get(nodeKind);
  if (kind) {
    const id = `f${tables.functions.length}`;
    const parameters = parameterNodes(node);
    tables.params.push(...parameters.map((param, position) => toParamFact(param, id, position)));
    tables.functions.push(
      toFunctionFact(node, kind, owner?.name ?? null, hint, tables.functions.length, parameters.length),
    );
  }

  let nextOwner = owner;
  if (nodeKind === 'class_declaration') {
    const classFact = toClassFact(node, tables.classes.length);
    tables.classes.push(classFact);
    nextOwner = { id: classFact.id, name: classFact.name };
  }

  if (nodeKind === FIELD_KIND && owner) {
    tables.fields.push({
      classId: owner.id,
      name: node.field('name')?.text() ?? '(anonymous)',
      typeText: typeTextOf(node),
      line: node.range().start.line + 1,
    });
  }

  // A declarator passes its binding name down so the arrow function it holds
  // is named after it rather than reported as anonymous.
  const nextHint = nodeKind === 'variable_declarator' ? (node.field('name')?.text() ?? null) : null;

  for (const child of node.children()) {
    walk(child, nextOwner, nextHint, tables);
  }
}

export async function extractTypescriptFacts(filePath: string, cwd: string): Promise<FactStore> {
  const root = await getFileRoot(filePath, cwd);
  const tables: Tables = { functions: [], params: [], classes: [], fields: [] };

  if (root) {
    walk(root, null, null, tables);
  }

  return { file: filePath, ...tables };
}
