import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { lawOfDemeterRule } from './law-of-demeter.js';
import { categorizeFile } from '../../../discovery/categorizer.js';
import { parLintConfigSchema } from '../../../config/schema.js';
import { getFactStore, clearFactStoreCache } from '../../../facts/store.js';
import { createFactQuery } from '../../../facts/query.js';
import type { FactRuleResult } from '../../../facts/rule.js';

const FIXTURES = path.resolve(import.meta.dirname, '../../../../fixtures');
const config = parLintConfigSchema.parse({ project: { name: 'test' } });
const dirs: string[] = [];

async function evaluate(relPath: string, cwd: string): Promise<FactRuleResult> {
  const store = await getFactStore(relPath, cwd);

  return lawOfDemeterRule.evaluate({
    store,
    query: createFactQuery(store),
    file: categorizeFile(relPath),
    config,
  });
}

async function evaluateSource(source: string): Promise<FactRuleResult> {
  const dir = await mkdtemp(path.join(tmpdir(), 'law-of-demeter-'));
  await writeFile(path.join(dir, 'sample.ts'), source, 'utf-8');
  dirs.push(dir);
  return evaluate('sample.ts', dir);
}

describe('domain/law-of-demeter', () => {
  afterEach(async () => {
    clearFactStoreCache();
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it('detects deep property chains (3+ dots)', async () => {
    const { findings } = await evaluate('violations/domain/law-of-demeter.service.ts', FIXTURES);

    expect(findings.length).toBeGreaterThanOrEqual(2);
    expect(findings[0]!.rule_id).toBe('domain/law-of-demeter');
    expect(findings[0]!.message).toContain('Law of Demeter');
    expect(findings[0]!.confidence).toBe(0.9);
  });

  it('does not flag shallow chains', async () => {
    const { findings } = await evaluate('valid/domain/no-deep-chain.service.ts', FIXTURES);

    expect(findings).toHaveLength(0);
  });

  // Regression for the false positive at src/cli/formatters/sarif.ts:74, where
  // the regex read the version string "2.1.0.json" as an access chain.
  it('does not read a dotted string literal as a chain', async () => {
    const { findings } = await evaluateSource(`export function schema() {\n  return '2.1.0.json';\n}\n`);

    expect(findings).toHaveLength(0);
  });

  // A call hands back a new subject, so a fluent chain is a sequence of short
  // reaches, not one deep one. The regex could only see the dots.
  it('does not flag a fluent chain built from calls', async () => {
    const { findings } = await evaluateSource(
      `export function run(q: any) {\n  return q.where().order().take();\n}\n`,
    );

    expect(findings).toHaveLength(0);
  });

  it('ignores chains rooted in the receiver or in a global', async () => {
    const { findings } = await evaluateSource(
      `export class C {\n  a = { b: { c: 1 } };\n  run() {\n    const own = this.a.b.c;\n    const env = process.env.NODE_ENV.length;\n    return [own, env];\n  }\n}\n`,
    );

    expect(findings).toHaveLength(0);
  });

  // An alias of the receiver is still the receiver: version 1.0 excluded `self`
  // alongside `this`, and reaching into yourself is not the coupling this rule
  // is about.
  it('ignores a chain rooted in a `self` alias of the receiver', async () => {
    const { findings } = await evaluateSource(
      `export class C {\n  a = { b: { c: 1 } };\n  run() {\n    const self = this;\n    return self.a.b.c;\n  }\n}\n`,
    );

    expect(findings).toHaveLength(0);
  });

  // Version 1.0 excluded chains ending in a fluent operator: subscribing to a
  // stream or chaining a promise is one subject being configured, not a reach
  // through strangers.
  it('ignores a chain that terminates in a fluent operator', async () => {
    const { findings } = await evaluateSource(
      `export function run(stream: any) {\n  return stream.state.value.pipe();\n}\n`,
    );

    expect(findings).toHaveLength(0);
  });

  it('stays out of test files', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'law-of-demeter-'));
    await writeFile(
      path.join(dir, 'sample.test.ts'),
      `export function f(order: any) {\n  return order.customer.address.city;\n}\n`,
      'utf-8',
    );
    dirs.push(dir);

    const { findings } = await evaluate('sample.test.ts', dir);

    expect(findings).toHaveLength(0);
  });
});
