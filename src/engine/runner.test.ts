import { describe, it, expect, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { RuleRunner, type RuleDefinition } from './runner.js';
import type { FactRule } from '../facts/rule.js';
import { clearFactStoreCache } from '../facts/store.js';
import { parLintConfigSchema } from '../config/schema.js';
import type { CategorizedFile } from '../discovery/categorizer.js';
import { createFinding } from './finding.js';
import { readSource } from '../adapters/ast-grep.js';
import { FileCache } from './cache.js';

function makeRule(id: string, tags: string[] = ['is_typescript']): RuleDefinition {
  return {
    id,
    version: '1.0.0',
    category: 'test',
    severity: 'warning',
    applicable_to: tags,
    async run(file) {
      return [createFinding({
        rule_id: id,
        file: file.path,
        line: 1,
        severity: 'warning',
        message: 'test finding',
        source_principle: 'test',
        category: 'test',
      })];
    },
  };
}

describe('RuleRunner.runAll parallel', () => {
  it('processes files concurrently with configured workers', async () => {
    const runner = new RuleRunner();
    const callOrder: string[] = [];

    const slowRule: RuleDefinition = {
      id: 'slow/rule',
      version: '1.0.0',
      category: 'test',
      severity: 'warning',
      applicable_to: [],
      async run(file) {
        callOrder.push(file.path);
        await new Promise((r) => setTimeout(r, 10));
        return [createFinding({
          rule_id: 'slow/rule',
          file: file.path,
          line: 1,
          severity: 'warning',
          message: 'test',
          source_principle: 'test',
          category: 'test',
        })];
      },
    };

    runner.register(slowRule);

    const files: CategorizedFile[] = Array.from({ length: 8 }, (_, i) => ({
      path: `file${i}.ts`,
      tags: ['is_typescript'] as CategorizedFile['tags'],
    }));

    const config = parLintConfigSchema.parse({
      project: { name: 'test' },
      performance: { parallel_workers: 4 },
    });

    const report = await runner.runAll(files, config, '/tmp');
    expect(report.findings).toHaveLength(8);
    expect(report.performance.files_analyzed).toBe(8);
  });
});

describe('RuleRunner', () => {
  it('skips rule when file matches exclude glob', async () => {
    const runner = new RuleRunner();
    runner.register(makeRule('scss/hardcoded-color', ['is_scss']));

    const config = parLintConfigSchema.parse({
      project: { name: 'test' },
      rules: {
        'scss/hardcoded-color': {
          enabled: true,
          exclude: ['**/variables.*', '**/theme/**'],
        },
      },
    });

    const excluded: CategorizedFile = { path: 'src/theme/variables.scss', tags: ['is_scss', 'is_style'] };
    const findings = await runner.runFile(excluded, config, '/tmp');
    expect(findings).toHaveLength(0);

    const normal: CategorizedFile = { path: 'src/app/home/home.component.scss', tags: ['is_scss', 'is_style'] };
    const normalFindings = await runner.runFile(normal, config, '/tmp');
    expect(normalFindings).toHaveLength(1);
  });

  it('skips rule when file path matches theme directory exclude', async () => {
    const runner = new RuleRunner();
    runner.register(makeRule('scss/hardcoded-color', ['is_scss']));

    const config = parLintConfigSchema.parse({
      project: { name: 'test' },
      rules: {
        'scss/hardcoded-color': {
          enabled: true,
          exclude: ['**/theme/**'],
        },
      },
    });

    const excluded: CategorizedFile = { path: 'src/theme/colors.scss', tags: ['is_scss', 'is_style'] };
    const findings = await runner.runFile(excluded, config, '/tmp');
    expect(findings).toHaveLength(0);
  });

  it('runs rule normally when no exclude configured', async () => {
    const runner = new RuleRunner();
    runner.register(makeRule('test/rule'));

    const config = parLintConfigSchema.parse({ project: { name: 'test' } });
    const file: CategorizedFile = { path: 'src/app/test.ts', tags: ['is_typescript'] };
    const findings = await runner.runFile(file, config, '/tmp');
    expect(findings).toHaveLength(1);
  });
});

describe('RuleRunner.runAll cache lifecycle', () => {
  it('clears the ast-grep cache at the start of a run, so rules see current disk content', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'runner-cache-'));
    try {
      const filePath = 'sample.ts';
      await writeFile(path.join(dir, filePath), 'export const value = "old";', 'utf-8');

      // Prime the ast-grep source cache with the old content before the run starts.
      await readSource(filePath, dir);

      await writeFile(path.join(dir, filePath), 'export const value = "new";', 'utf-8');

      const readingRule: RuleDefinition = {
        id: 'test/reads-source',
        version: '1.0.0',
        category: 'test',
        severity: 'warning',
        applicable_to: [],
        async run(file, _config, cwd) {
          const source = await readSource(file.path, cwd);
          return [createFinding({
            rule_id: 'test/reads-source',
            file: file.path,
            line: 1,
            severity: 'warning',
            message: source,
            source_principle: 'test',
            category: 'test',
          })];
        },
      };

      const runner = new RuleRunner();
      runner.register(readingRule);

      const config = parLintConfigSchema.parse({ project: { name: 'test' } });
      const file: CategorizedFile = { path: filePath, tags: [] };

      const report = await runner.runAll([file], config, dir);
      expect(report.findings).toHaveLength(1);
      expect(report.findings[0]!.message).toBe('export const value = "new";');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('RuleRunner.runAll cross-file rules', () => {
  function makeCountingRule(id: string, opts: { crossFile?: boolean } = {}): { rule: RuleDefinition; calls: () => number } {
    let calls = 0;
    const rule: RuleDefinition = {
      id,
      version: '1.0.0',
      category: 'test',
      severity: 'warning',
      applicable_to: [],
      ...(opts.crossFile ? { cross_file: true } : {}),
      async run(file) {
        calls++;
        return [createFinding({
          rule_id: id,
          file: file.path,
          line: 1,
          severity: 'warning',
          message: `${id} finding`,
          source_principle: 'test',
          category: 'test',
        })];
      },
    };
    return { rule, calls: () => calls };
  }

  it('with cache active: cacheable rule does not re-run on second run with same hash; cross_file rule re-runs on every run', async () => {
    const runner = new RuleRunner();
    const cacheable = makeCountingRule('test/cacheable');
    const crossFile = makeCountingRule('test/cross-file', { crossFile: true });
    runner.register(cacheable.rule);
    runner.register(crossFile.rule);

    const config = parLintConfigSchema.parse({ project: { name: 'test' } });
    const file: CategorizedFile = { path: 'a.ts', tags: [] };
    const cache = new FileCache('/tmp/par-lint-cross-file-test-cache.json');
    const hashFn = async () => 'fixed-hash';

    const report1 = await runner.runAll([file], config, '/tmp', { cache, hashFn });
    expect(cacheable.calls()).toBe(1);
    expect(crossFile.calls()).toBe(1);

    const report2 = await runner.runAll([file], config, '/tmp', { cache, hashFn });
    expect(cacheable.calls()).toBe(1); // cache hit — not re-run
    expect(crossFile.calls()).toBe(2); // cross-file — re-run every time

    for (const report of [report1, report2]) {
      expect(report.findings.map((f) => f.rule_id).sort()).toEqual(['test/cacheable', 'test/cross-file']);
    }
  });

  it('cache entry contains only the cacheable rule findings, never the cross_file findings', async () => {
    const runner = new RuleRunner();
    const cacheable = makeCountingRule('test/cacheable');
    const crossFile = makeCountingRule('test/cross-file', { crossFile: true });
    runner.register(cacheable.rule);
    runner.register(crossFile.rule);

    const config = parLintConfigSchema.parse({ project: { name: 'test' } });
    const file: CategorizedFile = { path: 'a.ts', tags: [] };
    const cache = new FileCache('/tmp/par-lint-cross-file-test-cache-2.json');
    const hashFn = async () => 'fixed-hash';

    await runner.runAll([file], config, '/tmp', { cache, hashFn });

    const cached = cache.lookup('a.ts', 'fixed-hash');
    expect(cached).not.toBeNull();
    expect(cached!.map((f) => f.rule_id)).toEqual(['test/cacheable']);
  });

  it('without cache, both cacheable and cross_file rules run on every runAll call', async () => {
    const runner = new RuleRunner();
    const cacheable = makeCountingRule('test/cacheable');
    const crossFile = makeCountingRule('test/cross-file', { crossFile: true });
    runner.register(cacheable.rule);
    runner.register(crossFile.rule);

    const config = parLintConfigSchema.parse({ project: { name: 'test' } });
    const file: CategorizedFile = { path: 'a.ts', tags: [] };

    const report1 = await runner.runAll([file], config, '/tmp');
    expect(cacheable.calls()).toBe(1);
    expect(crossFile.calls()).toBe(1);

    const report2 = await runner.runAll([file], config, '/tmp');
    expect(cacheable.calls()).toBe(2);
    expect(crossFile.calls()).toBe(2);

    for (const report of [report1, report2]) {
      expect(report.findings.map((f) => f.rule_id).sort()).toEqual(['test/cacheable', 'test/cross-file']);
    }
  });
});

describe('RuleRunner.runAll fact rules', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    clearFactStoreCache();
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  async function makeProject(): Promise<string> {
    const dir = await mkdtemp(path.join(tmpdir(), 'par-lint-fact-rule-'));
    await writeFile(path.join(dir, 'sample.ts'), `export function f(a: string) {\n  return a;\n}\n`, 'utf-8');
    dirs.push(dir);
    return dir;
  }

  function makeFactRule(): { rule: FactRule; calls: () => number } {
    let calls = 0;
    const rule: FactRule = {
      id: 'test/fact',
      version: '1.0.0',
      category: 'test',
      severity: 'warning',
      evidence_class: 'structural',
      principle: 'test',
      applicable_to: [],
      abstains_on: ['nothing_to_say'],
      evaluate({ store, file }) {
        calls++;
        return {
          findings: store.functions.map((fn) => createFinding({
            rule_id: 'test/fact',
            file: file.path,
            line: fn.line,
            severity: 'warning',
            evidence_class: 'structural',
            message: `${fn.name} seen`,
            source_principle: 'test',
            category: 'test',
          })),
          abstentions: [{ rule_id: 'test/fact', file: file.path, reason: 'nothing_to_say' }],
        };
      },
    };
    return { rule, calls: () => calls };
  }

  it('carries fact rule findings and abstentions into the report', async () => {
    const cwd = await makeProject();
    const runner = new RuleRunner();
    const fact = makeFactRule();
    runner.registerFactRules([fact.rule]);

    const config = parLintConfigSchema.parse({ project: { name: 'test' } });
    const file: CategorizedFile = { path: 'sample.ts', tags: [] };

    const report = await runner.runAll([file], config, cwd);

    expect(report.findings.map((f) => f.rule_id)).toEqual(['test/fact']);
    expect(report.findings[0]!.confidence).toBe(0.9);
    expect(report.abstentions).toEqual([
      { rule_id: 'test/fact', file: 'sample.ts', reason: 'nothing_to_say' },
    ]);
    expect(report.summary.total_abstentions).toBe(1);
  });

  // The file cache stores findings alone, so a fact rule skipped on a cache hit
  // would report no abstention at all — and the output would then depend on
  // whether the cache was warm, which is not a property of the code being read.
  it('re-runs on a cache hit so an abstention never depends on the cache', async () => {
    const cwd = await makeProject();
    const runner = new RuleRunner();
    const fact = makeFactRule();
    runner.registerFactRules([fact.rule]);

    const config = parLintConfigSchema.parse({ project: { name: 'test' } });
    const file: CategorizedFile = { path: 'sample.ts', tags: [] };
    const cache = new FileCache(path.join(cwd, 'cache.json'));
    const hashFn = async () => 'fixed-hash';

    await runner.runAll([file], config, cwd, { cache, hashFn });
    const second = await runner.runAll([file], config, cwd, { cache, hashFn });

    expect(fact.calls()).toBe(2);
    expect(second.findings.map((f) => f.rule_id)).toEqual(['test/fact']);
    expect(second.abstentions).toHaveLength(1);
  });

  it('skips a fact rule the file tags do not match', async () => {
    const cwd = await makeProject();
    const runner = new RuleRunner();
    const fact = makeFactRule();
    runner.registerFactRules([{ ...fact.rule, applicable_to: ['is_scss'] }]);

    const config = parLintConfigSchema.parse({ project: { name: 'test' } });
    const file: CategorizedFile = { path: 'sample.ts', tags: ['is_typescript'] };

    const report = await runner.runAll([file], config, cwd);

    expect(fact.calls()).toBe(0);
    expect(report.abstentions).toEqual([]);
  });
});

describe('getRulesVersion', () => {
  it('keys the cache on the findings schema, not only on the rule set', () => {
    const runner = new RuleRunner();
    runner.register(makeRule('test/only-rule'));

    const rulesOnly = createHash('sha256').update('test/only-rule@1.0.0').digest('hex').slice(0, 12);

    expect(runner.getRulesVersion()).not.toBe(rulesOnly);
  });
});
