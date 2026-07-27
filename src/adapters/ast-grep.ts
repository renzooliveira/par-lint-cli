import { Lang, parse } from '@ast-grep/napi';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export interface AstGrepMatch {
  text: string;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
}

export type ParsedRoot = ReturnType<ReturnType<typeof parse>['root']>;
export type AstNode = ReturnType<ParsedRoot['children']>[number];

const MAX_CACHE_ENTRIES = 64;

const sourceCache = new Map<string, Promise<string>>();
const rootCache = new Map<string, Promise<ParsedRoot>>();

function cacheSet<V>(cache: Map<string, V>, key: string, value: V): void {
  if (!cache.has(key) && cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }
  cache.set(key, value);
}

function getSource(absPath: string): Promise<string> {
  const cached = sourceCache.get(absPath);
  if (cached) return cached;

  const promise = readFile(absPath, 'utf-8');
  cacheSet(sourceCache, absPath, promise);
  return promise;
}

function getRoot(absPath: string, lang: Lang): Promise<ParsedRoot> {
  const cached = rootCache.get(absPath);
  if (cached) return cached;

  const promise = getSource(absPath).then((source) => parse(lang, source).root());
  cacheSet(rootCache, absPath, promise);
  return promise;
}

export function clearAstCache(): void {
  sourceCache.clear();
  rootCache.clear();
}

function langFromExtension(ext: string): Lang | null {
  switch (ext) {
    case '.ts':
      return Lang.TypeScript;
    case '.html':
      return Lang.Html;
    case '.css':
    case '.scss':
      return Lang.Css;
    default:
      return null;
  }
}

export async function findPattern(
  filePath: string,
  pattern: string,
  cwd: string,
): Promise<AstGrepMatch[]> {
  const absPath = path.resolve(cwd, filePath);
  const ext = path.extname(filePath);
  const lang = langFromExtension(ext);

  if (!lang) return [];

  const root = await getRoot(absPath, lang);
  const nodes = root.findAll(pattern);

  return nodes.map((node) => {
    const range = node.range();
    return {
      text: node.text(),
      line: range.start.line + 1,
      column: range.start.column + 1,
      endLine: range.end.line + 1,
      endColumn: range.end.column + 1,
    };
  });
}

export async function countPattern(
  filePath: string,
  pattern: string,
  cwd: string,
): Promise<number> {
  const matches = await findPattern(filePath, pattern, cwd);
  return matches.length;
}

export async function readSource(filePath: string, cwd: string): Promise<string> {
  return getSource(path.resolve(cwd, filePath));
}

/**
 * Parsed AST for a file, memoized by the same rootCache that serves
 * findPattern. Returns null for extensions with no grammar. Fact extractors
 * consume this instead of re-reading the source: findPattern collapses each
 * match to text and position, which is precisely the structure they need.
 */
export async function getFileRoot(filePath: string, cwd: string): Promise<ParsedRoot | null> {
  const lang = langFromExtension(path.extname(filePath));
  if (!lang) return null;

  return getRoot(path.resolve(cwd, filePath), lang);
}
