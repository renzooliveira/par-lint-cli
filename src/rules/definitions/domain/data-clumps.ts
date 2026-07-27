import type { FactRule } from '../../../facts/rule.js';
import { ANONYMOUS_FUNCTION } from '../../../facts/schema.js';
import { createFinding } from '../../../engine/finding.js';

const DEFAULT_MIN_PARAMS = 3;
const DEFAULT_MIN_OCCURRENCES = 2;

/** The functions a group of parameter names travels through, and where it starts. */
interface Clump {
  functions: string[];
  ids: string[];
  line: number;
}

export const dataClumpsRule: FactRule = {
  id: 'domain/data-clumps',
  version: '2.0.0',
  category: 'domain',
  severity: 'info',
  evidence_class: 'structural',
  principle: 'Recurring parameter groups indicate a missing type/interface',
  applicable_to: ['is_typescript'],
  // Every function the store holds carries its whole parameter list, so there is
  // no signature this rule sees without being able to decide about it.
  abstains_on: [],

  evaluate({ store, query, file, config }) {
    if (file.tags.includes('is_test')) return { findings: [], abstentions: [] };

    const opts = config.rules['domain/data-clumps'] as { min_params?: number; min_occurrences?: number } | undefined;
    const minParams = opts?.min_params ?? DEFAULT_MIN_PARAMS;
    const minOccurrences = opts?.min_occurrences ?? DEFAULT_MIN_OCCURRENCES;

    /** Group of names → the functions taking it, in the order they were read. */
    const clumps = new Map<string, Clump>();

    for (const fn of store.functions) {
      // A callback is written where it is passed, so a repeated parameter list in
      // two of them is the shape of the callback contract rather than data of the
      // domain travelling together. What separates the two is the name: a lambda
      // a binding names is a function of the domain like any other, and skipping
      // every lambda would hide the clumps those carry.
      if (fn.kind === 'lambda' && fn.name === ANONYMOUS_FUNCTION) continue;

      // Sorted so that the same group written in a different order is the same
      // group: what repeats is the data travelling together, not the sequence.
      const names = (query.byFunction(fn.id)?.params ?? []).map((param) => param.name).sort();

      // A signature shorter than the group being looked for enters no window:
      // the loop below starts at `minParams` and stops at `names.length`.
      for (let size = minParams; size <= names.length; size++) {
        for (let start = 0; start + size <= names.length; start++) {
          const combo = names.slice(start, start + size).join(',');
          const entry = clumps.get(combo);
          if (entry) {
            entry.functions.push(fn.name);
            entry.ids.push(fn.id);
            continue;
          }
          clumps.set(combo, { functions: [fn.name], ids: [fn.id], line: fn.line });
        }
      }
    }

    // A group is already described by a wider group the same functions take:
    // every window inside that one would repeat the finding, and the windows of
    // a signature of N parameters grow with N². Only containment justifies
    // dropping a group — the same functions can take two groups without either
    // being inside the other, and there each one says something the other does
    // not.
    const byTakers = new Map<string, [string, Clump][]>();
    for (const [combo, clump] of clumps) {
      if (clump.functions.length < minOccurrences) continue;
      const takers = clump.ids.join('|');
      const group = byTakers.get(takers);
      if (group) group.push([combo, clump]);
      else byTakers.set(takers, [[combo, clump]]);
    }

    const maximal: [string, Clump][] = [];
    for (const group of byTakers.values()) {
      const names = group.map(([combo]) => new Set(combo.split(',')));
      group.forEach((entry, index) => {
        const own = names[index]!;
        const inside = names.some((other, position) => position !== index
          && other.size > own.size
          && [...own].every((name) => other.has(name)));
        if (!inside) maximal.push(entry);
      });
    }

    const findings = maximal
      .map(([combo, clump]) => createFinding({
        rule_id: 'domain/data-clumps',
        rule_version: '2.0.0',
        file: file.path,
        line: clump.line,
        severity: 'info',
        evidence_class: 'structural',
        message: `Parameters (${combo.replace(/,/g, ', ')}) appear together in ${clump.functions.length} functions (${clump.functions.join(', ')}). Consider creating a type.`,
        source_principle: 'Recurring parameter groups indicate a missing type',
        category: 'domain',
        fix_complexity: 'M',
        evidence_trail: [{
          tool: 'facts.params',
          query: { file: file.path, params: combo },
          result: { functions: clump.functions },
          timestamp: new Date().toISOString(),
          cache_hit: false,
        }],
      }));

    return { findings, abstentions: [] };
  },
};
