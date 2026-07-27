import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ALL_FACT_RULES } from './registry.js';
import { categorizeFile } from '../discovery/categorizer.js';
import { parLintConfigSchema } from '../config/schema.js';
import { getFactStore, clearFactStoreCache } from '../facts/store.js';
import { createFactQuery } from '../facts/query.js';
import type { Abstention } from '../facts/rule.js';

const config = parLintConfigSchema.parse({ project: { name: 'test' } });
const dirs: string[] = [];

/**
 * Sources chosen to make the rules talk: deep chains, wide primitive
 * signatures, unannotated parameters and a class, so a rule that has anything
 * to say about this repository's own vocabulary says it here.
 */
const SOURCES = [
  `export function wide(a: string, b: number, c: boolean, d: string) {\n  return [a, b, c, d];\n}\n`,
  `export function loose(a: string, b: number, c: boolean, d) {\n  return [a, b, c, d];\n}\n`,
  `export function reach(order: any) {\n  return order.customer.address.city;\n}\n`,
  `export class Svc {\n  private dep = { a: { b: 1 } };\n  run(id: string) {\n    return this.dep.a.b + id.length;\n  }\n}\n`,
  `export const empty = 1;\n`,
];

async function collectAbstentions(): Promise<Abstention[]> {
  const collected: Abstention[] = [];

  for (const source of SOURCES) {
    const dir = await mkdtemp(path.join(tmpdir(), 'fact-rule-contract-'));
    await writeFile(path.join(dir, 'sample.ts'), source, 'utf-8');
    dirs.push(dir);

    const store = await getFactStore('sample.ts', dir);
    const query = createFactQuery(store);
    const file = categorizeFile('sample.ts');

    for (const rule of ALL_FACT_RULES) {
      const result = rule.evaluate({ store, query, file, config });
      for (const abstention of result.abstentions) {
        expect(rule.abstains_on).toContain(abstention.reason);
        expect(abstention.rule_id).toBe(rule.id);
      }
      collected.push(...result.abstentions);
    }
  }

  return collected;
}

describe('fact rule contract', () => {
  afterEach(async () => {
    clearFactStoreCache();
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  // A reason invented at runtime would make abstains_on a comment rather than a
  // contract, and a reader could no longer trust the declared list to be whole.
  it('emits no abstention reason outside the declared abstains_on', async () => {
    const collected = await collectAbstentions();

    // Guards the check above from passing on an empty set: if nothing abstains,
    // the assertions never ran and the contract was never exercised.
    expect(collected.length).toBeGreaterThan(0);
  });

  it('declares an evidence class and a version for every fact rule', () => {
    expect(ALL_FACT_RULES.length).toBeGreaterThan(0);

    for (const rule of ALL_FACT_RULES) {
      expect(rule.evidence_class).toBeTruthy();
      expect(rule.version).toMatch(/^\d+\.\d+\.\d+$/);
    }
  });
});
