import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { dataClumpsRule } from './data-clumps.js';
import { categorizeFile } from '../../../discovery/categorizer.js';
import { parLintConfigSchema } from '../../../config/schema.js';
import { getFactStore, clearFactStoreCache } from '../../../facts/store.js';
import { createFactQuery } from '../../../facts/query.js';
import type { FactRuleResult } from '../../../facts/rule.js';

const config = parLintConfigSchema.parse({ project: { name: 'test' } });
const dirs: string[] = [];

async function evaluateSource(source: string, ruleConfig = config): Promise<FactRuleResult> {
  const dir = await mkdtemp(path.join(tmpdir(), 'data-clumps-'));
  await writeFile(path.join(dir, 'order.service.ts'), source, 'utf-8');
  dirs.push(dir);
  const store = await getFactStore('order.service.ts', dir);

  return dataClumpsRule.evaluate({
    store,
    query: createFactQuery(store),
    file: categorizeFile('order.service.ts'),
    config: ruleConfig,
  });
}

describe('domain/data-clumps', () => {
  afterEach(async () => {
    clearFactStoreCache();
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it('detects same 3 params in 2 functions', async () => {
    const { findings } = await evaluateSource([
      'function createOrder(userId: string, productId: string, quantity: number) {}',
      'function updateOrder(userId: string, productId: string, quantity: number) {}',
    ].join('\n'));

    expect(findings.length).toBeGreaterThanOrEqual(1);
    expect(findings[0]!.message).toContain('createOrder');
    expect(findings[0]!.message).toContain('updateOrder');
  });

  it('detects clumps in class methods', async () => {
    const { findings } = await evaluateSource([
      'class OrderService {',
      '  create(name: string, email: string, phone: string) {}',
      '  update(name: string, email: string, phone: string) {}',
      '}',
    ].join('\n'));

    expect(findings.length).toBeGreaterThanOrEqual(1);
  });

  it('ignores functions with fewer than 3 shared params', async () => {
    const { findings } = await evaluateSource([
      'function create(userId: string, name: string) {}',
      'function update(userId: string, name: string) {}',
    ].join('\n'));

    expect(findings).toHaveLength(0);
  });

  it('groups the same names written in a different order', async () => {
    const { findings } = await evaluateSource([
      'function alpha(userId: string, productId: string, quantity: number) {}',
      'function beta(quantity: number, userId: string, productId: string) {}',
    ].join('\n'));

    expect(findings).toHaveLength(1);
    expect(findings[0]!.message).toContain('(productId, quantity, userId)');
  });

  it('drops a group contained in a wider one the same functions share', async () => {
    const { findings } = await evaluateSource([
      'function alpha(a: string, b: string, c: string, d: string) {}',
      'function beta(a: string, b: string, c: string, d: string) {}',
    ].join('\n'));

    expect(findings).toHaveLength(1);
    expect(findings[0]!.message).toContain('(a, b, c, d)');
  });

  it('keeps two groups the same functions share when neither contains the other', async () => {
    const { findings } = await evaluateSource([
      'function alpha(a: string, b: string, c: string, m: string, w: string, x: string, y: string, z: string) {}',
      'function beta(a: string, b: string, c: string, n: string, w: string, x: string, y: string, z: string) {}',
    ].join('\n'));

    expect(findings).toHaveLength(2);
    expect(findings[0]!.message).toContain('(a, b, c)');
    expect(findings[1]!.message).toContain('(w, x, y, z)');
  });

  it('counts a lambda the source gives a name', async () => {
    const { findings } = await evaluateSource([
      'export const create = async (userId: string, productId: string, quantity: number) => userId;',
      'export const update = async (userId: string, productId: string, quantity: number) => quantity;',
    ].join('\n'));

    expect(findings).toHaveLength(1);
    expect(findings[0]!.message).toContain('create');
    expect(findings[0]!.message).toContain('update');
  });

  it('counts a named lambda a cast wraps', async () => {
    const { findings } = await evaluateSource([
      'type Handler = (userId: string, productId: string, quantity: number) => unknown;',
      'export const create = ((userId: string, productId: string, quantity: number) => userId) as Handler;',
      'export const update = ((userId: string, productId: string, quantity: number) => quantity) as Handler;',
    ].join('\n'));

    expect(findings).toHaveLength(1);
    expect(findings[0]!.message).toContain('create');
    expect(findings[0]!.message).toContain('update');
  });

  it('ignores anonymous lambdas', async () => {
    const { findings } = await evaluateSource([
      'export const handlers = [',
      '  (customerId: string, productId: string, quantity: number) => customerId,',
      '  (customerId: string, productId: string, quantity: number) => quantity,',
      '];',
    ].join('\n'));

    expect(findings).toHaveLength(0);
  });

  it('ignores single occurrence', async () => {
    const { findings } = await evaluateSource([
      'function create(userId: string, productId: string, quantity: number) {}',
      'function unrelated(a: number, b: number, c: number) {}',
    ].join('\n'));

    expect(findings).toHaveLength(0);
  });
});
