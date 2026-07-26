import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { primitiveObsessionRule } from './primitive-obsession.js';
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

  return primitiveObsessionRule.evaluate({
    store,
    query: createFactQuery(store),
    file: categorizeFile(relPath),
    config,
  });
}

async function evaluateSource(source: string): Promise<FactRuleResult> {
  const dir = await mkdtemp(path.join(tmpdir(), 'primitive-obsession-'));
  await writeFile(path.join(dir, 'sample.ts'), source, 'utf-8');
  dirs.push(dir);
  return evaluate('sample.ts', dir);
}

describe('domain/primitive-obsession', () => {
  afterEach(async () => {
    clearFactStoreCache();
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it('flags function with 4+ primitive params', async () => {
    const { findings } = await evaluate('violations/primitive-obsession.service.ts', FIXTURES);

    expect(findings).toHaveLength(1);
    expect(findings[0]!.rule_id).toBe('domain/primitive-obsession');
    expect(findings[0]!.message).toContain('5 primitive');
  });

  it('passes for clean component', async () => {
    const { findings } = await evaluate('valid/clean.component.ts', FIXTURES);

    expect(findings).toHaveLength(0);
  });

  // Regression for D3: the line-based regex only ever saw the first line of a
  // signature, so a wrapped parameter list hid the violation entirely.
  it('counts primitives in a signature that spans several lines', async () => {
    const { findings } = await evaluateSource(
      `export function build(\n  a: string,\n  b: number,\n  c: boolean,\n  d: string,\n): void {}\n`,
    );

    expect(findings).toHaveLength(1);
    expect(findings[0]!.message).toContain('4 primitive');
  });

  // An interface is where the domain writes its contract, so a naked-primitive
  // signature there is the version worth catching. The v1 regex read any line
  // that looked like a signature and saw it; reading implementations only does
  // not.
  it('flags an interface method with 4+ primitive params', async () => {
    const { findings } = await evaluateSource(
      `export interface Api {\n  handle(a: string, b: number, c: boolean, d: string): void;\n}\n`,
    );

    expect(findings).toHaveLength(1);
    expect(findings[0]!.message).toContain('4 primitive');
  });

  it('derives confidence from the declared evidence class', async () => {
    const { findings } = await evaluate('violations/primitive-obsession.service.ts', FIXTURES);

    expect(findings[0]!.confidence).toBe(0.9);
    expect(findings[0]!.confidence_band).toBe('confident_positive');
  });

  // Without a type there is no way to know whether the parameter is primitive,
  // and guessing is what the regex did. The rule says so instead of counting.
  it('abstains when an untyped parameter would decide the verdict', async () => {
    const { findings, abstentions } = await evaluateSource(
      `export function build(a: string, b: number, c: boolean, d) {\n  return [a, b, c, d];\n}\n`,
    );

    expect(findings).toHaveLength(0);
    expect(abstentions).toEqual([
      {
        rule_id: 'domain/primitive-obsession',
        file: 'sample.ts',
        reason: 'unannotated_params',
        detail: 'build',
      },
    ]);
  });

  it('does not abstain when the annotated parameters already decide it', async () => {
    const { findings, abstentions } = await evaluateSource(
      `export function build(a: string, b: number, c: boolean, d: string, e) {\n  return [a, b, c, d, e];\n}\n`,
    );

    expect(findings).toHaveLength(1);
    expect(abstentions).toEqual([]);
  });
});
