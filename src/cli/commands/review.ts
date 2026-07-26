import { Command } from 'commander';
import path from 'node:path';
import { writeFile, mkdir } from 'node:fs/promises';
import ora from 'ora';
import { loadConfig } from '../../config/loader.js';
import { scanFiles, getChangedFiles } from '../../discovery/scanner.js';
import { categorizeFiles } from '../../discovery/categorizer.js';
import { RuleRunner } from '../../engine/runner.js';
import { loadState, saveState, reconcileFindings } from '../../engine/state.js';
import { applySuppressions } from '../../engine/suppression.js';
import { FileCache, hashFile } from '../../engine/cache.js';
import { loadBaseline, saveBaseline, filterByBaseline } from '../../engine/baseline.js';
import { formatJson } from '../formatters/json.js';
import { formatConsole } from '../formatters/console.js';
import { formatSarif } from '../formatters/sarif.js';
import { formatMarkdown } from '../formatters/markdown.js';
import { formatClaudeContext } from '../formatters/claude-context.js';
import { ALL_RULES, ALL_FACT_RULES } from '../../rules/registry.js';
import { loadCustomRules } from '../../engine/plugin-loader.js';
import { loadYamlRules, loadBuiltinYamlRules } from '../../engine/yaml-loader.js';
import { globby } from 'globby';

export const reviewCommand = new Command('review')
  .description('Analyze codebase for pattern violations')
  .option('--output <formats>', 'Output formats: json,sarif,markdown', 'console')
  .option('--file <path>', 'Analyze a single file')
  .option('--severity <level>', 'Minimum severity to report: info,warning,error', 'info')
  .option('--json', 'Output JSON to stdout')
  .option('--dry-run', 'Run analysis without writing state')
  .option('--target <path>', 'Target project directory to analyze')
  .option('--category <cats>', 'Filter by category (comma-separated): state,perf,scss,arch,a11y,component,ionic,ux,domain')
  .option('--rule <ids>', 'Filter by rule ID (comma-separated)')
  .option('--incremental [base]', 'Only analyze files changed since base ref (default: HEAD~1)')
  .option('--no-cache', 'Disable file hash caching')
  .option('--baseline', 'Filter out findings present in baseline')
  .option('--save-baseline', 'Save current findings as baseline')
  .option('--profile', 'Show rule execution time profiling')
  .option('--max-issues <n>', 'Max issues in claude-context output (default: 10)', '10')
  .option('--max-tokens <n>', 'Approximate token budget for claude-context issues, estimated as chars/4 (default: no limit)')
  .action(async (options: {
    output: string;
    file?: string;
    severity: string;
    json: boolean;
    maxIssues: string;
    maxTokens?: string;
    dryRun: boolean;
    target?: string;
    category?: string;
    rule?: string;
    incremental?: string | true;
    cache: boolean;
    baseline?: boolean;
    saveBaseline?: boolean;
    profile?: boolean;
  }) => {
    const cwd = options.target ? path.resolve(options.target) : process.cwd();
    const spinner = ora('Loading configuration...').start();

    try {
      const { config, filepath: configPath } = await loadConfig(cwd);
      spinner.text = configPath
        ? `Config loaded from ${path.relative(cwd, configPath)}`
        : 'Using default configuration';

      spinner.text = 'Scanning files...';
      let files: string[];
      if (options.file) {
        files = [options.file];
      } else if (options.incremental !== undefined) {
        const baseRef = typeof options.incremental === 'string' ? options.incremental : 'HEAD~1';
        files = getChangedFiles(cwd, baseRef);
        spinner.text = `Incremental: ${files.length} changed files (base: ${baseRef})`;
      } else {
        files = await scanFiles({ cwd });
      }
      const categorized = categorizeFiles(files);
      spinner.text = `Found ${categorized.length} files`;

      spinner.text = 'Running rules...';
      const runner = new RuleRunner();
      runner.registerMany(ALL_RULES);
      runner.registerFactRules(ALL_FACT_RULES);

      const builtinYaml = await loadBuiltinYamlRules();
      runner.registerMany(builtinYaml);

      if (config.custom_rules.length > 0) {
        const resolved = await globby(config.custom_rules, { cwd, absolute: false });
        const yamlPaths = resolved.filter((p) => p.endsWith('.yaml') || p.endsWith('.yml'));
        const jsPaths = resolved.filter((p) => !p.endsWith('.yaml') && !p.endsWith('.yml'));

        if (yamlPaths.length > 0) {
          const yamlRules = await loadYamlRules(yamlPaths, cwd);
          runner.registerMany(yamlRules);
        }
        if (jsPaths.length > 0) {
          const customRules = await loadCustomRules(jsPaths, cwd);
          runner.registerMany(customRules);
        }
      }

      let cache: FileCache | undefined;
      if (options.cache && config.performance.cache_enabled) {
        const cachePath = path.resolve(cwd, '.par-lint/cache.json');
        cache = new FileCache(cachePath, runner.getRulesVersion());
        await cache.load();
      }

      const runOptions: Parameters<typeof runner.runAll>[3] = {};
      if (cache) {
        runOptions.cache = cache;
        runOptions.hashFn = (filePath) => hashFile(path.resolve(cwd, filePath));
      }
      if (options.profile) {
        runOptions.profile = true;
      }

      const report = await runner.runAll(categorized, config, cwd, runOptions);

      const statePath = path.resolve(cwd, config.output.state_path);
      const previousState = await loadState(statePath);
      const { findings: reconciledFindings, resolved } = reconcileFindings(report.findings, previousState);

      const SEVERITY_RANK: Record<string, number> = { info: 0, warning: 1, error: 2 };
      const minRank = SEVERITY_RANK[options.severity] ?? 0;

      const suppressed = await applySuppressions(reconciledFindings, config, cwd);
      const categoryFilter = options.category ? new Set(options.category.split(',').map((c) => c.trim())) : null;
      const ruleFilter = options.rule ? new Set(options.rule.split(',').map((r) => r.trim())) : null;
      let filtered = suppressed
        .filter((f) => (SEVERITY_RANK[f.severity] ?? 0) >= minRank)
        .filter((f) => !categoryFilter || categoryFilter.has(f.category))
        .filter((f) => !ruleFilter || ruleFilter.has(f.rule_id));

      const baselinePath = path.resolve(cwd, '.par-lint/baseline.json');
      if (options.baseline) {
        const baselineIds = await loadBaseline(baselinePath);
        filtered = filterByBaseline(filtered, baselineIds);
      }

      report.findings = filtered;
      // An abstention is a result of the scan like a finding is, so it answers
      // to the same filters. It carries no category or severity of its own —
      // both belong to the rule that abstained, and are read back from it.
      const abstainingRules = new Map(ALL_FACT_RULES.map((rule) => [rule.id, rule]));
      report.abstentions = report.abstentions.filter((abstention) => {
        const rule = abstainingRules.get(abstention.rule_id);
        if (!rule) return true;

        return (!ruleFilter || ruleFilter.has(rule.id))
          && (!categoryFilter || categoryFilter.has(rule.category))
          && (SEVERITY_RANK[config.rules[rule.id]?.severity ?? rule.severity] ?? 0) >= minRank;
      });

      const bySeverity: Record<string, number> = {};
      const byCategory: Record<string, number> = {};
      const byStatus: Record<string, number> = {};
      const byConfidenceBand: Record<string, number> = {};
      for (const f of report.findings) {
        bySeverity[f.severity] = (bySeverity[f.severity] ?? 0) + 1;
        byCategory[f.category] = (byCategory[f.category] ?? 0) + 1;
        byStatus[f.status] = (byStatus[f.status] ?? 0) + 1;
        byConfidenceBand[f.confidence_band] = (byConfidenceBand[f.confidence_band] ?? 0) + 1;
      }

      // Counting once, from the lists as they ended up, is what keeps the
      // summary from outliving the filtering that produced them. Rebuilt whole
      // rather than spread over: a field carried across is a field that still
      // describes findings the filter removed.
      report.summary = {
        total_findings: report.findings.length,
        total_abstentions: report.abstentions.length,
        by_severity: bySeverity,
        by_category: byCategory,
        by_status: byStatus,
        by_confidence_band: byConfidenceBand,
      };

      report.diff.new_findings = report.findings.filter((f) => f.status === 'new').map((f) => f.finding_id);
      report.diff.persistent_findings = report.findings.filter((f) => f.status === 'persistent').map((f) => f.finding_id);
      report.diff.resolved_findings = resolved.map((r) => r.finding_id);

      if (!options.dryRun) {
        await saveState(statePath, report.findings);
        if (cache) await cache.save();
      }

      if (options.saveBaseline) {
        await saveBaseline(baselinePath, report.findings);
        console.log(`  Baseline saved with ${report.findings.length} findings`);
      }

      spinner.stop();

      if (options.json) {
        process.stdout.write(formatJson(report));
        const hasErrors = (report.summary.by_severity['error'] ?? 0) > 0;
        process.exitCode = hasErrors ? 1 : 0;
        return;
      }

      const formats = options.output.split(',');

      if (formats.includes('console') || formats.length === 0) {
        process.stdout.write(formatConsole(report));
      }

      if (formats.includes('json')) {
        const jsonPath = path.resolve(cwd, config.output.json_path);
        await mkdir(path.dirname(jsonPath), { recursive: true });
        await writeFile(jsonPath, formatJson(report), 'utf-8');
        console.log(`  JSON written to ${path.relative(cwd, jsonPath)}`);
      }

      if (formats.includes('sarif')) {
        const sarifPath = path.resolve(cwd, config.output.sarif_path);
        await mkdir(path.dirname(sarifPath), { recursive: true });
        await writeFile(sarifPath, formatSarif(report), 'utf-8');
        console.log(`  SARIF written to ${path.relative(cwd, sarifPath)}`);
      }

      if (formats.includes('markdown')) {
        const mdPath = path.resolve(cwd, config.output.markdown_path);
        await mkdir(path.dirname(mdPath), { recursive: true });
        await writeFile(mdPath, formatMarkdown(report), 'utf-8');
        console.log(`  Markdown written to ${path.relative(cwd, mdPath)}`);
      }

      if (formats.includes('claude-context')) {
        const maxIssues = parseInt(options.maxIssues, 10);
        const maxTokens = options.maxTokens !== undefined ? parseInt(options.maxTokens, 10) : undefined;
        process.stdout.write(await formatClaudeContext(report, { maxIssues, maxTokens }));
      }

      if (options.profile && Object.keys(report.performance.by_tool).length > 0) {
        console.log('\n  Rule profiling (ms):');
        const sorted = Object.entries(report.performance.by_tool).sort((a, b) => b[1] - a[1]);
        for (const [rule, ms] of sorted) {
          console.log(`    ${String(ms).padStart(6)}ms  ${rule}`);
        }
        console.log(`\n  Total: ${report.performance.total_duration_ms}ms | Files: ${report.performance.files_analyzed} | Cache: ${(report.performance.cache_hit_rate * 100).toFixed(0)}%\n`);
      }

      const hasErrors = (report.summary.by_severity['error'] ?? 0) > 0;
      process.exitCode = hasErrors ? 1 : 0;

    } catch (error) {
      spinner.fail('Analysis failed');
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 2;
    }
  });
