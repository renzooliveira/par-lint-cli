import { describe, it, expect } from 'vitest';
import { syncInAsyncPathRule } from './sync-in-async-path.js';
import { categorizeFile } from '../../../discovery/categorizer.js';
import { parLintConfigSchema } from '../../../config/schema.js';
import path from 'node:path';

const FIXTURES = path.resolve(import.meta.dirname, '../../../../fixtures');
const config = parLintConfigSchema.parse({ project: { name: 'test' } });

describe('perf/sync-in-async-path', () => {
  it('detects .Result, .Wait() and .GetAwaiter().GetResult() in async methods', async () => {
    const file = categorizeFile('violations/sync-in-async.cs');
    const findings = await syncInAsyncPathRule.run(file, config, FIXTURES);

    expect(findings).toHaveLength(4);
    expect(findings.filter((f) => f.message.includes('.Result')).length).toBe(2);
    expect(findings.some((f) => f.message.includes('.Wait()'))).toBe(true);
    expect(findings.some((f) => f.message.includes('.GetAwaiter().GetResult()'))).toBe(true);
  });

  it('keeps the async scope open across a nested block, a braced string and a braced comment', async () => {
    const file = categorizeFile('violations/sync-in-async.cs');
    const findings = await syncInAsyncPathRule.run(file, config, FIXTURES);

    // line 25 sits after an if block, after `var marker = "}"` and after a `// }` comment
    expect(findings.some((f) => f.line === 25)).toBe(true);
  });

  it('applies to C# files only', () => {
    expect(syncInAsyncPathRule.applicable_to).toEqual(['is_csharp']);
  });

  it('bumps the version, so cached findings from the TypeScript era are invalidated', () => {
    expect(syncInAsyncPathRule.version).toBe('2.0.0');
  });

  it('ignores comments, strings, parenthesised non-Task receivers and members past a one-line async body', async () => {
    // clean.cs carries, in order: a `//` comment naming .Result, a multi-line
    // block comment naming statusTask.Result, a string holding statusTask.Result,
    // `(parsed).Result` on an ApiResponse, a one-line `async Task WarmUpAsync() { … }`
    // and, after it, `public int Cached => _cachedTask.Result;` — outside any async scope.
    const file = categorizeFile('valid/clean.cs');
    const findings = await syncInAsyncPathRule.run(file, config, FIXTURES);

    expect(findings).toHaveLength(0);
  });
});
