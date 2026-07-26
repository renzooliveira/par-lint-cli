import type { FactRule } from '../../../facts/rule.js';
import { createFinding } from '../../../engine/finding.js';

const MIN_CHAIN_DEPTH = 3;

/**
 * The receiver: reaching into yourself is not a violation. `this` is what the
 * store normalizes to; `self` is the alias the source itself binds when a
 * closure needs the receiver by another name.
 */
const SELF_ROOTS = new Set(['this', 'self']);

/**
 * Roots nobody is expected to delegate through. Reaching into the platform is
 * not the coupling this rule is about, and flagging it only trains the reader
 * to ignore the rule.
 */
const AMBIENT_ROOTS = new Set([
  'console',
  'Math',
  'Object',
  'Array',
  'JSON',
  'Number',
  'String',
  'Date',
  'Promise',
  'process',
  'module',
  'exports',
  'window',
  'document',
  'navigator',
]);

/**
 * Operators that configure a pipeline instead of reaching through it. A chain
 * ending in one of them reads as one subject being set up — the dots are the
 * pipeline's own shape, not a walk through strangers.
 */
const FLUENT_TERMINALS = new Set(['pipe', 'subscribe', 'then', 'catch', 'finally']);

export const lawOfDemeterRule: FactRule = {
  id: 'domain/law-of-demeter',
  version: '2.0.0',
  category: 'domain',
  severity: 'info',
  evidence_class: 'structural',
  principle: 'Objects should only talk to immediate friends, not strangers',
  applicable_to: ['is_typescript'],
  // Depth is counted, not inferred: with the chain folded by the extractor
  // there is no case where this rule cannot decide.
  abstains_on: [],

  evaluate({ store, file }) {
    if (file.tags.includes('is_test')) return { findings: [], abstentions: [] };

    const deep = store.refs.filter((ref) => (
      ref.depth >= MIN_CHAIN_DEPTH
      && !SELF_ROOTS.has(ref.root)
      && !AMBIENT_ROOTS.has(ref.root)
      && !FLUENT_TERMINALS.has(ref.terminal)
    ));

    const findings = deep.map((ref) => createFinding({
      rule_id: 'domain/law-of-demeter',
      rule_version: '2.0.0',
      file: file.path,
      line: ref.line,
      severity: 'info',
      evidence_class: 'structural',
      message: `Chain of depth ${ref.depth} from "${ref.root}" reaching "${ref.prop}" violates Law of Demeter. Extract intermediate variable or delegate to object.`,
      source_principle: 'Objects should only talk to immediate friends',
      category: 'domain',
      fix_complexity: 'M',
      evidence_trail: [{
        tool: 'facts.refs',
        query: { file: file.path, root: ref.root },
        result: { line: ref.line, depth: ref.depth, prop: ref.prop },
        timestamp: new Date().toISOString(),
        cache_hit: false,
      }],
    }));

    return { findings, abstentions: [] };
  },
};
