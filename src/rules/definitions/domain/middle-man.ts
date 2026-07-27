import type { FactRule } from '../../../facts/rule.js';
import type { FactQuery } from '../../../facts/query.js';
import type { FunctionFact } from '../../../facts/schema.js';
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
 * Statements a pass-through body holds: the one that hands the question on.
 * Anything the method does before or after that is the method's own work, and
 * a guard clause is invisible to every other fact — it reaches no member.
 */
const PASS_THROUGH_STATEMENTS = 1;

/**
 * Decisions a pass-through body takes: none. A method that recovers from what
 * the collaborator did, or chooses between it and something else, answers
 * something the collaborator was never asked — and it fits in one statement,
 * so the statement count alone lets it through.
 */
const PASS_THROUGH_BRANCHES = 0;

/**
 * Calls a pass-through body makes on its own: none. Work written inside the
 * arguments of the hand-off shapes the question before it is passed on, so the
 * collaborator is not being asked what the caller asked — and a call to a plain
 * name leaves no ref, so nothing else here can see it.
 */
const PASS_THROUGH_OWN_CALLS = 0;

/**
 * A field the class filled by calling something. The call may have fetched a
 * collaborator or built state of the class's own, and the facts hold the callee
 * as opaque text — so which one it is cannot be read, only guessed at by name.
 */
const FIELD_FROM_CALL = 'field_initialized_by_call';

/**
 * The member a method hands its whole question to, or null when the method does
 * anything else. Six conditions, and dropping any one of them lets something
 * else through: the body has to be the one statement, or the method did
 * something on the way; it has to take no decision, or the method answered
 * something of its own — one statement is not one decision; it has to call
 * nothing itself, or the method shaped the question before passing it on, which
 * no ref records; the reach has to be the only one the method makes, or the
 * method went somewhere else too; it has to be a call, or the method read a
 * value to decide with rather than passing the question on; and it has to stop
 * at the member, or the method walked past it.
 */
function passThroughMember(query: FactQuery, fn: FunctionFact): string | null {
  if (fn.statementCount !== PASS_THROUGH_STATEMENTS) return null;
  if (fn.branchCount !== PASS_THROUGH_BRANCHES) return null;
  if (fn.ownCallCount !== PASS_THROUGH_OWN_CALLS) return null;

  const refs = query.byFunction(fn.id)?.refs ?? [];
  const only = refs[0];
  if (refs.length !== 1 || !only!.isCall) return null;
  if (only!.root !== SELF_ROOT || only!.depth !== DELEGATION_DEPTH) return null;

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

      // Handed to the class from outside: the member the constructor stores a
      // parameter into, whether the signature declares it or the body assigns
      // it. What the parameter is called does not answer this — a collaborator
      // may be stored under another name, and a member the class built for
      // itself may share a name with a parameter that never reaches it.
      const ctor = view.methods.find((fn) => fn.kind === 'constructor');
      const params = ctor ? query.byFunction(ctor.id)?.params ?? [] : [];
      const handedOver = new Set(params.flatMap((param) => param.assignedTo));
      const fromCall = new Set(view.fields.filter((field) => field.initCall !== null).map((field) => field.name));

      let delegating = 0;
      let undecided = 0;

      for (const fn of methods) {
        const member = passThroughMember(query, fn);
        if (member === null) continue;
        if (handedOver.has(member)) delegating += 1;
        else if (fromCall.has(member)) undecided += 1;
        // Anything else is state the class wrote out for itself: pushing onto an
        // array it declared is the opposite of a middle man, it is the class
        // keeping the array to itself.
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
