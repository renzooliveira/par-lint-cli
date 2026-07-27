import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const REPO = path.resolve(import.meta.dirname, '..');

let sandbox = '';
let cli = '';
let target = '';

function run(args: string): { stdout: string; exitCode: number } {
  try {
    const stdout = execSync(`node "${cli}" ${args}`, {
      encoding: 'utf-8',
      timeout: 60000,
      env: { ...process.env, NO_COLOR: '1' },
    });
    return { stdout, exitCode: 0 };
  } catch (err: unknown) {
    const e = err as { stdout?: string; status?: number };
    return { stdout: e.stdout ?? '', exitCode: e.status ?? 1 };
  }
}

describe.skipIf(process.env.PAR_LINT_SMOKE !== '1')('clean install smoke', () => {
  beforeAll(() => {
    sandbox = mkdtempSync(path.join(tmpdir(), 'par-lint-smoke-'));

    const tarball = execSync(`npm pack --silent --pack-destination "${sandbox}"`, {
      cwd: REPO,
      encoding: 'utf-8',
    }).trim();

    writeFileSync(
      path.join(sandbox, 'package.json'),
      '{ "name": "par-lint-smoke", "private": true, "type": "module" }\n',
    );
    execSync(`npm install --no-audit --no-fund "${path.join(sandbox, tarball)}"`, {
      cwd: sandbox,
      stdio: 'pipe',
    });
    cli = path.join(sandbox, 'node_modules', 'par-lint-cli', 'dist', 'index.js');

    target = path.join(sandbox, 'target');
    mkdirSync(target);
    writeFileSync(
      path.join(target, 'par-lint.config.yaml'),
      'schema_version: "1.0"\nproject:\n  name: install-smoke\n  stack: angular\n',
    );
    writeFileSync(
      path.join(target, 'sample.ts'),
      "export function login(password: string) {\n  console.log('auth', password);\n}\n",
    );
  }, 300000);

  afterAll(() => {
    if (sandbox) rmSync(sandbox, { recursive: true, force: true });
  });

  it('runs review from the installed package', () => {
    const { stdout } = run(`review --target "${target}" --json --no-cache`);
    const report = JSON.parse(stdout);

    expect(report).toHaveProperty('report_id');
    expect(Array.isArray(report.findings)).toBe(true);
    expect(report.findings.length).toBeGreaterThan(0);
  });

  it('ships the builtin YAML rules', () => {
    const { stdout } = run(
      `review --target "${target}" --json --no-cache --rule security/sensitive-data-in-log`,
    );
    const report = JSON.parse(stdout);

    expect(report.findings.length).toBeGreaterThanOrEqual(1);
    expect(report.findings[0].rule_id).toBe('security/sensitive-data-in-log');
  });
});
