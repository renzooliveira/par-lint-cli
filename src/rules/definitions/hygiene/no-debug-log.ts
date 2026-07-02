import type { RuleDefinition } from '../../../engine/runner.js';
import { readSource } from '../../../adapters/ast-grep.js';
import { createFinding } from '../../../engine/finding.js';

const DEBUG_RE = /\bconsole\.(log|debug)\s*\(|^\s*debugger\s*;/;
const CLI_OUTPUT_PATH_RE = /(^|[/\\])(cli|commands|bin)([/\\]|$)/;

function isTrivialCommentOrString(line: string, index: number): boolean {
  const before = line.slice(0, index);
  const commentIndex = before.indexOf('//');
  if (line.trimStart().startsWith('//') || commentIndex >= 0) return true;

  const singleQuotes = (before.match(/'/g) ?? []).length;
  const doubleQuotes = (before.match(/"/g) ?? []).length;
  const backticks = (before.match(/`/g) ?? []).length;
  return singleQuotes % 2 === 1 || doubleQuotes % 2 === 1 || backticks % 2 === 1;
}

export const noDebugLogRule: RuleDefinition = {
  id: 'hygiene/no-debug-log',
  version: '1.0.0',
  category: 'hygiene',
  severity: 'warning',
  description: 'Detects leftover console.log/debug and debugger statements',
  principle: 'Debug residue should not pass pre-commit',
  applicable_to: ['is_typescript'],

  async run(file, _config, cwd) {
    if (
      !file.path.endsWith('.ts')
      || file.path.endsWith('.test.ts')
      || file.path.endsWith('.spec.ts')
      || CLI_OUTPUT_PATH_RE.test(file.path)
    ) return [];

    const source = await readSource(file.path, cwd);
    const lines = source.split('\n');
    const findings = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const match = DEBUG_RE.exec(line);
      if (!match || isTrivialCommentOrString(line, match.index)) continue;

      findings.push(createFinding({
        rule_id: 'hygiene/no-debug-log',
        file: file.path,
        line: i + 1,
        severity: 'warning',
        message: 'Debug residue does not pass pre-commit; remove it or replace it with business logging.',
        source_principle: 'Debug residue should be removed before commit',
        category: 'hygiene',
        fix_complexity: 'S',
        suggested_fix: {
          kind: 'replace',
          description: 'Remove debug statement or use a business logger',
        },
        evidence_trail: [{
          tool: 'regex',
          query: { pattern: 'console.log|console.debug|debugger', file: file.path },
          result: { line: i + 1 },
          timestamp: new Date().toISOString(),
          cache_hit: false,
        }],
      }));
    }

    return findings;
  },
};
