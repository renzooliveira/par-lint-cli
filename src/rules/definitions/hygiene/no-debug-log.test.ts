import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { parLintConfigSchema } from '../../../config/schema.js';
import { categorizeFile } from '../../../discovery/categorizer.js';
import { noDebugLogRule } from './no-debug-log.js';

const config = parLintConfigSchema.parse({ project: { name: 'test' } });

async function writeFixture(fileName: string, source: string): Promise<string> {
  const cwd = await mkdtemp(path.join(tmpdir(), 'par-lint-no-debug-log-'));
  await mkdir(path.dirname(path.join(cwd, fileName)), { recursive: true });
  await writeFile(path.join(cwd, fileName), source);
  return cwd;
}

describe('hygiene/no-debug-log', () => {
  it('flags console.log, console.debug and debugger statements', async () => {
    const cwd = await writeFixture('debug.service.ts', `
      export function run(): void {
        console.log('debug');
        console.debug('state');
        debugger;
      }
    `);
    const findings = await noDebugLogRule.run(categorizeFile('debug.service.ts'), config, cwd);

    expect(findings).toHaveLength(3);
    expect(findings.map((finding) => finding.line)).toEqual([3, 4, 5]);
    expect(findings[0]!.rule_id).toBe('hygiene/no-debug-log');
    expect(findings[0]!.message).toContain('pre-commit');
  });

  it('allows designed logging and trivial string/comment mentions', async () => {
    const cwd = await writeFixture('clean.service.ts', `
      export function run(): void {
        console.error('failure');
        console.warn('warning');
        console.info('info');
        const sample = "console.log('fixture')";
        // console.log('documented limitation: whole-line comments are ignored')
      }
    `);
    const findings = await noDebugLogRule.run(categorizeFile('clean.service.ts'), config, cwd);

    expect(findings).toHaveLength(0);
  });

  it('skips test files', async () => {
    const cwd = await writeFixture('debug.service.test.ts', `
      it('uses console output while testing', () => {
        console.log('test output');
        debugger;
      });
    `);
    const findings = await noDebugLogRule.run(categorizeFile('debug.service.test.ts'), config, cwd);

    expect(findings).toHaveLength(0);
  });

  it('skips CLI output paths', async () => {
    const source = `
      export function run(): void {
        console.log('designed output');
        console.debug('designed debug output');
        debugger;
      }
    `;

    for (const fileName of ['src/cli/run.ts', 'src/commands/run.ts', 'src/bin/run.ts']) {
      const cwd = await writeFixture(fileName, source);
      const findings = await noDebugLogRule.run(categorizeFile(fileName), config, cwd);

      expect(findings).toHaveLength(0);
    }
  });
});
