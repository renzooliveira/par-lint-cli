import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { findPattern, readSource, clearAstCache } from './ast-grep.js';

const WITH_PATTERN = `
export function foo() {
  console.log('hello');
}
`;

const WITHOUT_PATTERN = `
export function foo() {
  return 1;
}
`;

describe('adapters/ast-grep memoization', () => {
  let dir: string;

  afterEach(async () => {
    clearAstCache();
    if (dir) {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('memoizes findPattern results per file path', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'ast-grep-cache-'));
    await writeFile(path.join(dir, 'sample.ts'), WITH_PATTERN, 'utf-8');

    const first = await findPattern('sample.ts', "console.log($$$)", dir);
    expect(first).toHaveLength(1);

    // Overwrite the file removing the pattern. Without memoization the second
    // call would see zero matches.
    await writeFile(path.join(dir, 'sample.ts'), WITHOUT_PATTERN, 'utf-8');

    const second = await findPattern('sample.ts', "console.log($$$)", dir);
    expect(second).toHaveLength(1);
  });

  it('clearAstCache invalidates the findPattern cache', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'ast-grep-cache-'));
    await writeFile(path.join(dir, 'sample.ts'), WITH_PATTERN, 'utf-8');

    const first = await findPattern('sample.ts', "console.log($$$)", dir);
    expect(first).toHaveLength(1);

    await writeFile(path.join(dir, 'sample.ts'), WITHOUT_PATTERN, 'utf-8');
    clearAstCache();

    const second = await findPattern('sample.ts', "console.log($$$)", dir);
    expect(second).toHaveLength(0);
  });

  it('memoizes readSource results per file path', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'ast-grep-cache-'));
    await writeFile(path.join(dir, 'sample.ts'), WITH_PATTERN, 'utf-8');

    const first = await readSource('sample.ts', dir);
    expect(first).toBe(WITH_PATTERN);

    await writeFile(path.join(dir, 'sample.ts'), WITHOUT_PATTERN, 'utf-8');

    const second = await readSource('sample.ts', dir);
    expect(second).toBe(WITH_PATTERN);
  });

  it('clearAstCache invalidates the readSource cache', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'ast-grep-cache-'));
    await writeFile(path.join(dir, 'sample.ts'), WITH_PATTERN, 'utf-8');

    const first = await readSource('sample.ts', dir);
    expect(first).toBe(WITH_PATTERN);

    await writeFile(path.join(dir, 'sample.ts'), WITHOUT_PATTERN, 'utf-8');
    clearAstCache();

    const second = await readSource('sample.ts', dir);
    expect(second).toBe(WITHOUT_PATTERN);
  });
});
