import type { Finding } from '../types/finding.js';
import type { ParLintConfig } from '../types/config.js';
import type { CategorizedFile } from '../discovery/categorizer.js';
import type { Report, ReportDiff, ReportPerformance, ReportSummary } from '../types/report.js';
import type { FileCache } from './cache.js';
import { randomUUID, createHash } from 'node:crypto';
import { clearAstCache } from '../adapters/ast-grep.js';
import { FINDINGS_SCHEMA_VERSION } from './finding.js';
import type { Abstention, FactRule } from '../facts/rule.js';
import { getFactStore } from '../facts/store.js';
import { createFactQuery } from '../facts/query.js';

export interface RuleDefinition {
  id: string;
  version: string;
  category: string;
  severity: 'info' | 'warning' | 'error';
  description?: string;
  principle?: string;
  applicable_to: string[];
  /**
   * Cross-file rules read files other than the one being analyzed (e.g. a
   * related spec/test file). Their findings depend on state outside the
   * current file's hash, so they must never be cached — they are
   * re-executed on every run, even on a cache hit for the current file.
   */
  cross_file?: boolean;
  run(file: CategorizedFile, config: ParLintConfig, cwd: string): Promise<Finding[]>;
}

export class RuleRunner {
  private rules: RuleDefinition[] = [];
  private factRules: FactRule[] = [];

  register(rule: RuleDefinition): void {
    this.rules.push(rule);
  }

  registerFactRules(rules: FactRule[]): void {
    this.factRules.push(...rules);
  }

  registerMany(rules: RuleDefinition[]): void {
    for (const rule of rules) {
      this.register(rule);
    }
  }

  getRulesVersion(): string {
    const ids = this.rules.map((r) => `${r.id}@${r.version}`).sort().join(',');
    return createHash('sha256').update(`${FINDINGS_SCHEMA_VERSION}::${ids}`).digest('hex').slice(0, 12);
  }

  getApplicableRules(file: CategorizedFile, config: ParLintConfig): RuleDefinition[] {
    return this.rules.filter((rule) => isApplicable(rule, file, config));
  }

  /**
   * Fact rules run on every pass, never through the file cache. The cache holds
   * findings alone, so a rule skipped on a cache hit would lose its abstentions
   * — and the output would then say something different about identical code
   * depending on whether the cache happened to be warm.
   */
  private async runFactRules(
    file: CategorizedFile,
    config: ParLintConfig,
    cwd: string,
  ): Promise<{ findings: Finding[]; abstentions: Abstention[] }> {
    const applicable = this.factRules.filter((rule) => {
      if (!isApplicable(rule, file, config)) return false;
      const exclude = config.rules[rule.id]?.exclude;
      return !(exclude?.length && matchesAnyGlob(file.path, exclude));
    });

    if (applicable.length === 0) return { findings: [], abstentions: [] };

    const store = await getFactStore(file.path, cwd);
    const query = createFactQuery(store);
    const findings: Finding[] = [];
    const abstentions: Abstention[] = [];

    for (const rule of applicable) {
      const result = rule.evaluate({ store, query, file, config });
      const severity = config.rules[rule.id]?.severity;

      for (const finding of result.findings) {
        if (severity) finding.severity = severity;
        findings.push(finding);
      }
      abstentions.push(...result.abstentions);
    }

    return { findings, abstentions };
  }

  async runFile(
    file: CategorizedFile,
    config: ParLintConfig,
    cwd: string,
    ruleTimings?: Map<string, number>,
    ruleFilter?: (rule: RuleDefinition) => boolean,
  ): Promise<Finding[]> {
    const applicable = this.getApplicableRules(file, config).filter((rule) => (ruleFilter ? ruleFilter(rule) : true));
    const findings: Finding[] = [];

    for (const rule of applicable) {
      const ruleConfig = config.rules[rule.id];

      if (ruleConfig?.exclude?.length) {
        if (matchesAnyGlob(file.path, ruleConfig.exclude)) continue;
      }

      const ruleStart = ruleTimings ? Date.now() : 0;
      const ruleFindings = await rule.run(file, config, cwd);
      if (ruleTimings) {
        const elapsed = Date.now() - ruleStart;
        ruleTimings.set(rule.id, (ruleTimings.get(rule.id) ?? 0) + elapsed);
      }

      for (const finding of ruleFindings) {
        if (ruleConfig?.severity) {
          finding.severity = ruleConfig.severity;
        }
        findings.push(finding);
      }
    }

    return findings;
  }

  async runAll(
    files: CategorizedFile[],
    config: ParLintConfig,
    cwd: string,
    options?: { cache?: FileCache; hashFn?: (path: string) => Promise<string>; profile?: boolean },
  ): Promise<Report> {
    clearAstCache();
    const startTime = Date.now();
    const workers = Math.max(1, config.performance.parallel_workers);
    const allFindings: Finding[] = [];
    const allAbstentions: Abstention[] = [];
    let cacheHits = 0;
    const ruleTimings = options?.profile ? new Map<string, number>() : undefined;

    const isCrossFile = (rule: RuleDefinition) => rule.cross_file === true;
    const isCacheable = (rule: RuleDefinition) => rule.cross_file !== true;

    const processFile = async (file: CategorizedFile): Promise<Finding[]> => {
      if (options?.cache && options.hashFn) {
        try {
          const hash = await options.hashFn(file.path);
          const cached = options.cache.lookup(file.path, hash);
          if (cached) {
            cacheHits++;
            const crossFileFindings = await this.runFile(file, config, cwd, ruleTimings, isCrossFile);
            return [...cached, ...crossFileFindings];
          }
          const cacheableFindings = await this.runFile(file, config, cwd, ruleTimings, isCacheable);
          options.cache.store(file.path, hash, cacheableFindings);
          const crossFileFindings = await this.runFile(file, config, cwd, ruleTimings, isCrossFile);
          return [...cacheableFindings, ...crossFileFindings];
        } catch {
          return this.runFile(file, config, cwd, ruleTimings);
        }
      }
      return this.runFile(file, config, cwd, ruleTimings);
    };

    for (let i = 0; i < files.length; i += workers) {
      const chunk = files.slice(i, i + workers);
      const results = await Promise.all(
        chunk.map(async (file) => ({
          findings: await processFile(file),
          facts: await this.runFactRules(file, config, cwd),
        })),
      );
      for (const { findings, facts } of results) {
        allFindings.push(...findings, ...facts.findings);
        allAbstentions.push(...facts.abstentions);
      }
    }

    const duration = Date.now() - startTime;
    const cacheRate = files.length > 0 ? cacheHits / files.length : 0;
    const byRule = ruleTimings ? Object.fromEntries(ruleTimings) : {};

    return buildReport(allFindings, allAbstentions, config, cwd, duration, files.length, cacheRate, byRule);
  }

  get registeredRules(): RuleDefinition[] {
    return [...this.rules];
  }
}

function isApplicable(
  rule: { id: string; applicable_to: string[] },
  file: CategorizedFile,
  config: ParLintConfig,
): boolean {
  const ruleConfig = config.rules[rule.id];
  if (ruleConfig && ruleConfig.enabled === false) return false;

  if (rule.applicable_to.length === 0) return true;
  return rule.applicable_to.some((tag) => file.tags.includes(tag as CategorizedFile['tags'][number]));
}

function buildReport(
  findings: Finding[],
  abstentions: Abstention[],
  config: ParLintConfig,
  cwd: string,
  durationMs: number,
  filesAnalyzed: number,
  cacheHitRate = 0,
  byRule: Record<string, number> = {},
): Report {
  const summary: ReportSummary = {
    total_findings: findings.length,
    total_abstentions: abstentions.length,
    by_severity: countBy(findings, (f) => f.severity),
    by_category: countBy(findings, (f) => f.category),
    by_confidence_band: countBy(findings, (f) => f.confidence_band),
    by_status: countBy(findings, (f) => f.status),
  };

  const diff: ReportDiff = {
    new_findings: findings.filter((f) => f.status === 'new').map((f) => f.finding_id),
    resolved_findings: [],
    persistent_findings: findings.filter((f) => f.status === 'persistent').map((f) => f.finding_id),
    stale_findings: [],
  };

  const performance: ReportPerformance = {
    total_duration_ms: durationMs,
    by_tool: byRule,
    cache_hit_rate: cacheHitRate,
    files_analyzed: filesAnalyzed,
  };

  return {
    report_id: randomUUID(),
    schema_version: '1.0',
    par_lint_version: '0.2.0',
    timestamp: new Date().toISOString(),
    project: {
      name: config.project.name,
      root: cwd,
      git_sha: '',
      git_branch: '',
    },
    summary,
    findings,
    abstentions,
    diff,
    performance,
  };
}

function countBy<T>(items: T[], keyFn: (item: T) => string): Record<string, number> {
  const result: Record<string, number> = {};
  for (const item of items) {
    const key = keyFn(item);
    result[key] = (result[key] ?? 0) + 1;
  }
  return result;
}

function globToRegex(glob: string): RegExp {
  const escaped = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '§DOUBLESTAR§')
    .replace(/\*/g, '[^/]*')
    .replace(/§DOUBLESTAR§/g, '.*')
    .replace(/\?/g, '[^/]');
  return new RegExp(`^${escaped}$`);
}

function matchesAnyGlob(filePath: string, globs: string[]): boolean {
  const normalized = filePath.replace(/\\/g, '/');
  return globs.some((glob) => globToRegex(glob).test(normalized));
}
