import type { FactRule } from '../../../facts/rule.js';
import type { FactQuery } from '../../../facts/query.js';
import { createFinding } from '../../../engine/finding.js';

const DEFAULT_THRESHOLD = 0.8;

/** Below this a class is too small for a proportion to say anything. */
const MIN_METHODS = 3;

/** The receiver the store normalizes to, whatever the source language calls it. */
const SELF_ROOT = 'this';

/**
 * Hops a pass-through reaches: the member the class holds, then what is asked
 * of it. One hop is the class answering by itself; three or more walks past the
 * member, which is a different smell (`domain/law-of-demeter`).
 */
const DELEGATION_DEPTH = 2;

/**
 * A field the class filled by calling something. The call may have fetched a
 * collaborator or built state of the class's own, and the facts hold the callee
 * as opaque text — so which one it is cannot be read, only guessed at by name.
 */
const FIELD_FROM_CALL = 'field_initialized_by_call';

/**
 * The member a method hands its whole question to, or null when the method does
 * anything else. Whether the source wrote a call or read a property is not in
 * the facts, and it does not separate the two cases anyway: both pass the
 * question on whole. What does separate them is the count — a method that
 * reaches twice decided something between the two reaches.
 */
function passThroughMember(query: FactQuery, functionId: string): string | null {
  const refs = query.byFunction(functionId)?.refs ?? [];
  const only = refs[0];
  if (refs.length !== 1 || only!.root !== SELF_ROOT || only!.depth !== DELEGATION_DEPTH) return null;

  return only!.prop;
}

export const middleManRule: FactRule = {
  id: 'domain/middle-man',
  version: '2.0.0',
  category: 'domain',
  severity: 'info',
  evidence_class: 'structural',
  principle: 'A class where >80% of methods only delegate adds no value — remove the middle man',
  applicable_to: ['is_typescript'],
  abstains_on: [FIELD_FROM_CALL],

  evaluate({ store, query, file, config }) {
    if (file.tags.includes('is_test')) return { findings: [], abstentions: [] };

    const opts = config.rules['domain/middle-man'] as { threshold?: number } | undefined;
    const threshold = opts?.threshold ?? DEFAULT_THRESHOLD;

    const findings = [];
    const abstentions = [];

    for (const cls of store.classes) {
      const view = query.byClass(cls.id);
      if (!view) continue;

      // A constructor takes the collaborator instead of asking it anything, and
      // an accessor is the class's own shape rather than a method of it.
      const methods = view.methods.filter((fn) => fn.kind === 'method');
      if (methods.length < MIN_METHODS) continue;

      // Handed to the class from outside — the only shape of collaborator the
      // facts state outright.
      const ctor = view.methods.find((fn) => fn.kind === 'constructor');
      const handedOver = new Set((ctor ? query.byFunction(ctor.id)?.params ?? [] : []).map((param) => param.name));
      const builtHere = new Set(view.fields.filter((field) => field.initCall === null).map((field) => field.name));
      const fromCall = new Set(view.fields.filter((field) => field.initCall !== null).map((field) => field.name));

      let delegating = 0;
      let undecided = 0;

      for (const fn of methods) {
        const member = passThroughMember(query, fn.id);
        // A field the class wrote out itself is its own state: pushing onto an
        // array it declared is the opposite of a middle man, it is the class
        // keeping the array to itself.
        if (member === null || builtHere.has(member)) continue;
        if (handedOver.has(member)) delegating += 1;
        else if (fromCall.has(member)) undecided += 1;
      }

      if (delegating / methods.length > threshold) {
        findings.push(createFinding({
          rule_id: 'domain/middle-man',
          rule_version: '2.0.0',
          file: file.path,
          line: cls.line,
          severity: 'info',
          evidence_class: 'structural',
          message: `Class '${cls.name}' delegates ${delegating}/${methods.length} methods. Consider removing the middle man.`,
          source_principle: 'A class where most methods only delegate adds no value',
          category: 'domain',
          fix_complexity: 'M',
          evidence_trail: [{
            tool: 'facts.refs',
            query: { file: file.path, class: cls.name },
            result: { className: cls.name, total: methods.length, delegating },
            timestamp: new Date().toISOString(),
            cache_hit: false,
          }],
        }));
        continue;
      }

      // Reporting nothing here would read as "this class is fine", when what
      // happened is that the answer turns on fields whose origin the facts do
      // not carry.
      if ((delegating + undecided) / methods.length > threshold) {
        abstentions.push({
          rule_id: 'domain/middle-man',
          file: file.path,
          reason: FIELD_FROM_CALL,
          detail: `Class '${cls.name}' passes ${delegating + undecided}/${methods.length} methods through fields built by a call.`,
        });
      }
    }

    return { findings, abstentions };
  },
};
