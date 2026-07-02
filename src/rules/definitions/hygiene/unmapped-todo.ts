import type { RuleDefinition } from '../../../engine/runner.js';
import { readSource } from '../../../adapters/ast-grep.js';
import { createFinding } from '../../../engine/finding.js';

const TODO_COMMENT_RE = /(\/\/|\/\*|\*)[^\n]*(TODO|FIXME|HACK|XXX)/i;
const DEFAULT_TASK_RE = /#\d+|[A-Z]+-\d+|https?:\/\//;

function taskPattern(value: unknown): RegExp {
  if (typeof value !== 'string') return DEFAULT_TASK_RE;

  try {
    return new RegExp(value);
  } catch {
    return DEFAULT_TASK_RE;
  }
}

export const unmappedTodoRule: RuleDefinition = {
  id: 'hygiene/unmapped-todo',
  version: '1.0.0',
  category: 'hygiene',
  severity: 'warning',
  description: 'Detects TODO/FIXME/HACK/XXX comments without a task reference',
  principle: 'Every TODO should map to tracked work',
  applicable_to: ['is_typescript'],

  async run(file, config, cwd) {
    if (!file.path.endsWith('.ts')) return [];

    const source = await readSource(file.path, cwd);
    const lines = source.split('\n');
    const findings = [];
    const ruleConfig = config.rules['hygiene/unmapped-todo'];
    const hasTaskReference = taskPattern(ruleConfig?.task_pattern);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      if (!TODO_COMMENT_RE.test(line) || hasTaskReference.test(line)) continue;

      findings.push(createFinding({
        rule_id: 'hygiene/unmapped-todo',
        file: file.path,
        line: i + 1,
        severity: 'warning',
        message: 'TODO/FIXME/HACK/XXX comment has no mapped task reference.',
        source_principle: 'TODO comments should point to tracked work',
        category: 'hygiene',
        fix_complexity: 'S',
        suggested_fix: {
          kind: 'replace',
          description: 'Add a task reference or remove the TODO/FIXME/HACK/XXX comment',
        },
        evidence_trail: [{
          tool: 'regex',
          query: { pattern: 'TODO|FIXME|HACK|XXX without task', file: file.path },
          result: { line: i + 1 },
          timestamp: new Date().toISOString(),
          cache_hit: false,
        }],
      }));
    }

    return findings;
  },
};
