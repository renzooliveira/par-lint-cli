import { describe, it, expect } from 'vitest';
import { execSync } from 'node:child_process';
import path from 'node:path';

const CLI = path.resolve(import.meta.dirname, '../dist/index.js');
const FIXTURE = path.resolve(import.meta.dirname, 'fixtures/fact-rules-project');

function run(args: string): string {
  try {
    return execSync(`node "${CLI}" ${args}`, {
      encoding: 'utf-8',
      timeout: 15000,
      env: { ...process.env, NO_COLOR: '1' },
    });
  } catch (err: unknown) {
    return (err as { stdout?: string }).stdout ?? '';
  }
}

interface Report {
  findings: { rule_id: string }[];
  abstentions: { rule_id: string; reason: string }[];
  summary: { total_abstentions: number };
}

describe('Fact rules E2E', () => {
  it('reports an abstention next to the findings of the same scan', { timeout: 20000 }, () => {
    const report: Report = JSON.parse(run(`review --target "${FIXTURE}" --json --no-cache`));

    expect(report.findings.some((f) => f.rule_id === 'domain/law-of-demeter')).toBe(true);
    expect(report.abstentions).toMatchObject([
      { rule_id: 'domain/primitive-obsession', reason: 'unannotated_params' },
    ]);
  });

  // An abstention is a result like any other, so a scan narrowed to one rule
  // that still carries another rule's abstention is not the scan that was asked
  // for.
  it('drops the abstentions of other rules when --rule narrows the scan', { timeout: 20000 }, () => {
    const report: Report = JSON.parse(
      run(`review --target "${FIXTURE}" --json --no-cache --rule domain/law-of-demeter`),
    );

    expect(report.findings.every((f) => f.rule_id === 'domain/law-of-demeter')).toBe(true);
    expect(report.abstentions).toEqual([]);
    // A summary that outlives the list it summarizes makes the report disagree
    // with itself, and a consumer reading either one is right.
    expect(report.summary.total_abstentions).toBe(0);
  });

  // An abstention carries no category or severity of its own — both belong to
  // the rule that abstained. Without reading them back, a scan narrowed to
  // another category or to errors alone still ships this one.
  it('drops abstentions that the category and severity filters exclude', { timeout: 20000 }, () => {
    const byCategory: Report = JSON.parse(
      run(`review --target "${FIXTURE}" --json --no-cache --category arch`),
    );
    const bySeverity: Report = JSON.parse(
      run(`review --target "${FIXTURE}" --json --no-cache --severity error`),
    );

    expect(byCategory.abstentions).toEqual([]);
    expect(bySeverity.abstentions).toEqual([]);
  });
});
