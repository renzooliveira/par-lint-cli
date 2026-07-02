import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { parLintConfigSchema } from '../../../config/schema.js';
import { categorizeFile } from '../../../discovery/categorizer.js';
import { unmappedTodoRule } from './unmapped-todo.js';

const config = parLintConfigSchema.parse({ project: { name: 'test' } });

async function writeFixture(fileName: string, source: string): Promise<string> {
  const cwd = await mkdtemp(path.join(tmpdir(), 'par-lint-unmapped-todo-'));
  await writeFile(path.join(cwd, fileName), source);
  return cwd;
}

describe('hygiene/unmapped-todo', () => {
  it('flags TODO, FIXME, HACK and XXX comments without task references', async () => {
    const cwd = await writeFixture('todo.service.ts', `
      // TODO remove this workaround
      export function run(): void {
        // FIXME handle edge case
        // HACK bypass until refactor
        // XXX revisit this branch
      }
    `);
    const findings = await unmappedTodoRule.run(categorizeFile('todo.service.ts'), config, cwd);

    expect(findings).toHaveLength(4);
    expect(findings.map((finding) => finding.line)).toEqual([2, 4, 5, 6]);
    expect(findings[0]!.rule_id).toBe('hygiene/unmapped-todo');
  });

  it('accepts default task references', async () => {
    const cwd = await writeFixture('mapped.service.ts', `
      // TODO #123 remove this workaround
      // TODO PROJ-42 remove this workaround
      // FIXME https://example.com/task/42 remove this workaround
      // HACK #123 bypass until refactor
      // HACK PROJ-42 bypass until refactor
      // HACK https://example.com/task/42 bypass until refactor
      // XXX #123 revisit this branch
      // XXX PROJ-42 revisit this branch
      // XXX https://example.com/task/42 revisit this branch
    `);
    const findings = await unmappedTodoRule.run(categorizeFile('mapped.service.ts'), config, cwd);

    expect(findings).toHaveLength(0);
  });

  it('respects custom task_pattern', async () => {
    const cwd = await writeFixture('custom.service.ts', `
      // TODO TASK:abc remove this workaround
      // TODO remove this workaround
    `);
    const customConfig = parLintConfigSchema.parse({
      project: { name: 'test' },
      rules: { 'hygiene/unmapped-todo': { enabled: true, task_pattern: 'TASK:[a-z]+' } },
    });
    const findings = await unmappedTodoRule.run(categorizeFile('custom.service.ts'), customConfig, cwd);

    expect(findings).toHaveLength(1);
    expect(findings[0]!.line).toBe(3);
  });

  it('falls back to the default pattern when custom regex is invalid', async () => {
    const cwd = await writeFixture('invalid-regex.service.ts', `
      // TODO #123 remove this workaround
      // TODO TASK:abc remove this workaround
    `);
    const customConfig = parLintConfigSchema.parse({
      project: { name: 'test' },
      rules: { 'hygiene/unmapped-todo': { enabled: true, task_pattern: '[' } },
    });
    const findings = await unmappedTodoRule.run(categorizeFile('invalid-regex.service.ts'), customConfig, cwd);

    expect(findings).toHaveLength(1);
    expect(findings[0]!.line).toBe(3);
  });
});
