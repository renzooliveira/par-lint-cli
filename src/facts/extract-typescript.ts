import { getFileRoot, type AstNode } from '../adapters/ast-grep.js';
import type { FactStore, FunctionFact, FunctionKind } from './schema.js';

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

function countParameters(node: AstNode): number {
  const formal = node.field('parameters');
  if (formal) {
    return formal.children().filter((child) => PARAMETER_KINDS.has(kindOf(child))).length;
  }

  // Arrow functions written without parentheses expose the single parameter
  // directly instead of a formal_parameters node.
  return node.field('parameter') ? 1 : 0;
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
    paramCount: countParameters(node),
    lineCount: endLine - line + 1,
  };
}

function walk(node: AstNode, owner: string | null, hint: string | null, functions: FunctionFact[]): void {
  const nodeKind = kindOf(node);
  const kind = FUNCTION_KINDS.get(nodeKind);
  if (kind) {
    functions.push(toFunctionFact(node, kind, owner, hint, functions.length));
  }

  const nextOwner = nodeKind === 'class_declaration' ? (node.field('name')?.text() ?? owner) : owner;
  // A declarator passes its binding name down so the arrow function it holds
  // is named after it rather than reported as anonymous.
  const nextHint = nodeKind === 'variable_declarator' ? (node.field('name')?.text() ?? null) : null;

  for (const child of node.children()) {
    walk(child, nextOwner, nextHint, functions);
  }
}

export async function extractTypescriptFacts(filePath: string, cwd: string): Promise<FactStore> {
  const root = await getFileRoot(filePath, cwd);
  const functions: FunctionFact[] = [];

  if (root) {
    walk(root, null, null, functions);
  }

  return { file: filePath, functions };
}
