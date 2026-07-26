import type { CategorizedFile } from '../discovery/categorizer.js';
import type { ParLintConfig } from '../types/config.js';
import type { EvidenceClass, Finding, Severity } from '../types/finding.js';
import type { FactQuery } from './query.js';
import type { FactStore } from './schema.js';

/**
 * What a rule says when it cannot decide. Silence and "nothing found" look the
 * same in a findings list, and a reader has no way to tell one from the other —
 * an abstention is the rule stating which target it declined to judge and why.
 */
export interface Abstention {
  rule_id: string;
  file: string;
  /** Must be one of the reasons the rule declares in `abstains_on`. */
  reason: string;
  detail?: string;
}

/**
 * The store answers "what is in this file" by scanning a table; the query
 * answers "what belongs to this id" by index. A rule needs both — enumerating
 * every function is a scan, and reaching that function's params is a lookup.
 */
export interface FactRuleContext {
  store: FactStore;
  query: FactQuery;
  file: CategorizedFile;
  config: ParLintConfig;
}

export interface FactRuleResult {
  findings: Finding[];
  abstentions: Abstention[];
}

export interface FactRule {
  id: string;
  version: string;
  category: string;
  severity: Severity;
  /** Confidence is derived from this, never written by the rule. */
  evidence_class: EvidenceClass;
  principle: string;
  applicable_to: string[];
  /** The closed vocabulary of reasons this rule may abstain with. */
  abstains_on: string[];
  /** Synchronous on purpose: the file was already read to build the store. */
  evaluate(ctx: FactRuleContext): FactRuleResult;
}
