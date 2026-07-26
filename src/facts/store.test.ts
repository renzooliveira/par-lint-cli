import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, writeFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { clearAstCache } from '../adapters/ast-grep.js';
import { getFactStore, clearFactStoreCache } from './store.js';

const ONE_FUNCTION = `function first(): void {}\n`;
const TWO_FUNCTIONS = `function first(): void {}\nfunction second(): void {}\n`;

describe('facts/store caching', () => {
  let dir: string;

  afterEach(async () => {
    clearAstCache();
    clearFactStoreCache();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it('serves the same store while the content hash holds', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'facts-store-'));
    await writeFile(path.join(dir, 'sample.ts'), ONE_FUNCTION, 'utf-8');

    const first = await getFactStore('sample.ts', dir);
    const second = await getFactStore('sample.ts', dir);

    expect(second).toBe(first);
  });

  // The parse cache is cleared once per run; the fact cache is not, so a store
  // survives across runs and is discarded only when the file itself changes.
  it('re-extracts once the content changes', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'facts-store-'));
    await writeFile(path.join(dir, 'sample.ts'), ONE_FUNCTION, 'utf-8');

    const before = await getFactStore('sample.ts', dir);
    expect(before.functions).toHaveLength(1);

    await writeFile(path.join(dir, 'sample.ts'), TWO_FUNCTIONS, 'utf-8');
    clearAstCache();

    const after = await getFactStore('sample.ts', dir);
    expect(after).not.toBe(before);
    expect(after.functions.map((fn) => fn.name)).toEqual(['first', 'second']);
  });

  // The file hash and the parsed tree are read independently, so a store can be
  // built from an older parse than the hash that would key it. Filing it under
  // the newer hash would make the stale facts permanent.
  it('does not file a store built from a stale parse under the new hash', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'facts-store-'));
    await writeFile(path.join(dir, 'sample.ts'), ONE_FUNCTION, 'utf-8');
    await getFactStore('sample.ts', dir);

    await writeFile(path.join(dir, 'sample.ts'), TWO_FUNCTIONS, 'utf-8');
    await getFactStore('sample.ts', dir);
    clearAstCache();

    const fresh = await getFactStore('sample.ts', dir);
    expect(fresh.functions.map((fn) => fn.name)).toEqual(['first', 'second']);
  });

  it('builds a store for every TypeScript fixture in the repo', async () => {
    const repoRoot = path.resolve(import.meta.dirname, '../..');
    const fixturesDir = path.join(repoRoot, 'fixtures');
    const entries = await readdir(fixturesDir, { recursive: true, withFileTypes: true });
    const sources = entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
      .map((entry) => path.relative(repoRoot, path.join(entry.parentPath, entry.name)));

    expect(sources.length).toBeGreaterThan(0);

    const stores = await Promise.all(sources.map((source) => getFactStore(source, repoRoot)));

    expect(stores.map((store) => store.file)).toEqual(sources);
    expect(stores.some((store) => store.functions.length > 0)).toBe(true);
  });

  it('clearFactStoreCache drops what was cached', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'facts-store-'));
    await writeFile(path.join(dir, 'sample.ts'), ONE_FUNCTION, 'utf-8');

    const before = await getFactStore('sample.ts', dir);
    clearFactStoreCache();
    const after = await getFactStore('sample.ts', dir);

    expect(after).not.toBe(before);
    expect(after.functions).toEqual(before.functions);
  });
});
