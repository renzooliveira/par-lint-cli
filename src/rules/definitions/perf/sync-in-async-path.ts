import type { RuleDefinition } from '../../../engine/runner.js';
import { readSource } from '../../../adapters/ast-grep.js';
import { createFinding } from '../../../engine/finding.js';

// `.Result` alone is ambiguous: a plain `Result` property (railway-oriented
// types, response envelopes) reads the same as blocking on a Task. Requiring a
// syntactic hint — the call that produced the Task, or a task-named receiver —
// keeps the error severity honest. The call form has no space before the paren,
// which is what separates `GetAsync(x).Result` from `return (parsed).Result`.
const SYNC_PATTERNS = [
  { regex: /(?:\w\([^()]*\)\s*|\b\w*[Tt]ask\w*)\.Result\b/g, label: '.Result' },
  { regex: /\.Wait\(\)/g, label: '.Wait()' },
  { regex: /\.GetAwaiter\(\)\.GetResult\(\)/g, label: '.GetAwaiter().GetResult()' },
];

/**
 * Everything that is not executable code on this line, blanked out: string and
 * char literals, line comments, block comments and preprocessor directives.
 * Both the pattern match and the brace count read the result, so a `"}"` in a
 * string or a `// }` cannot close the async scope, and a `.Result` inside a
 * comment cannot open a finding.
 */
function stripNonCode(line: string, inBlockComment: boolean): { code: string; inBlockComment: boolean } {
  let code = line;
  let open = inBlockComment;

  if (open) {
    const end = code.indexOf('*/');
    if (end === -1) return { code: '', inBlockComment: true };
    code = code.slice(end + 2);
    open = false;
  }

  code = code
    .replace(/"(?:[^"\\]|\\.)*"/g, '""')
    .replace(/'(?:[^'\\]|\\.)*'/g, "''")
    .replace(/\/\*.*?\*\//g, '');

  const blockStart = code.indexOf('/*');
  if (blockStart !== -1) {
    code = code.slice(0, blockStart);
    open = true;
  }

  const lineComment = code.indexOf('//');
  if (lineComment !== -1) code = code.slice(0, lineComment);

  if (code.trimStart().startsWith('#')) code = '';

  return { code, inBlockComment: open };
}

export const syncInAsyncPathRule: RuleDefinition = {
  id: 'perf/sync-in-async-path',
  version: '2.0.0',
  category: 'perf',
  severity: 'error',
  description: 'Detects synchronous blocking calls in async context',
  principle: 'Async paths must not block — avoid .Result, .Wait(), .GetAwaiter().GetResult()',
  applicable_to: ['is_csharp'],

  async run(file, _config, cwd) {
    const source = await readSource(file.path, cwd);
    const lines = source.split('\n');
    const findings = [];

    // Brace depth at which the async member opened. Tracking the depth — instead
    // of stopping at the first closing brace — keeps the scope alive across
    // nested blocks and closes it exactly when the member ends.
    let asyncDepth: number | null = null;
    let asyncBodyOpen = false;
    let depth = 0;
    let inBlockComment = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const stripped = stripNonCode(line, inBlockComment);
      const code = stripped.code;
      inBlockComment = stripped.inBlockComment;

      if (asyncDepth === null && /\basync\b/.test(code)) {
        asyncDepth = depth;
        asyncBodyOpen = false;
      }

      if (asyncDepth !== null) {
        for (const pattern of SYNC_PATTERNS) {
          pattern.regex.lastIndex = 0;
          const match = pattern.regex.exec(code);
          if (match) {
            findings.push(createFinding({
              rule_id: 'perf/sync-in-async-path',
              file: file.path,
              line: i + 1,
              column: match.index + 1,
              severity: 'error',
              message: `Synchronous blocking call ${pattern.label} in async context. This ties up a thread and can deadlock under a synchronization context.`,
              source_principle: 'Async path must not block',
              category: 'perf',
              fix_complexity: 'M',
              evidence_trail: [{
                tool: 'T7.find_pattern',
                query: { pattern: pattern.label, file: file.path },
                result: { line: i + 1, text: line.trim() },
                timestamp: new Date().toISOString(),
                cache_hit: false,
              }],
            }));
          }
        }
      }

      const opens = (code.match(/{/g) ?? []).length;
      depth += opens - (code.match(/}/g) ?? []).length;

      if (asyncDepth !== null) {
        if (depth > asyncDepth) {
          asyncBodyOpen = true;
        } else if (asyncBodyOpen || opens > 0 || code.trimEnd().endsWith(';')) {
          // Body closed; body opened and closed on this same line; or an
          // expression-bodied member that never opened one — the scope ends here.
          asyncDepth = null;
        }
      }
    }

    return findings;
  },
};
