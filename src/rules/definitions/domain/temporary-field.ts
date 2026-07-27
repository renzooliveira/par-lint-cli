import type { FactRule } from '../../../facts/rule.js';
import type { FactQuery } from '../../../facts/query.js';
import type { FunctionFact } from '../../../facts/schema.js';
import { createFinding } from '../../../engine/finding.js';

/**
 * Fields whose lifetime is the component's, not a method's. They are written in
 * one place and torn down in another, so the single-use shape this rule looks
 * for describes them without them being the mistake it describes. Which names
 * those are belongs to the project, so `skip_fields` replaces this list.
 */
const DEFAULT_SKIP_FIELDS = ['subscription', 'destroy$', 'unsubscribe', 'destroyRef'];

/**
 * Calls that hand a dependency to the class instead of building a value in it. A
 * field the injector filled is not a local variable waiting to happen, however
 * few methods ask for it. The call a field records is the whole callee, so what
 * is matched is its last segment — `core.inject` injects as much as `inject`.
 */
const INJECTOR_CALLS = new Set(['inject']);

/** The receiver the extractor normalizes every implicit access to. */
const SELF_ROOT = 'this';

/**
 * Members that are no single method to move a field into. A constructor fills the
 * field for the whole life of the object, and an accessor runs again on every
 * read or write — a local variable in either would be rebuilt each call, which is
 * a different lifetime rather than the same code written shorter.
 */
const NON_METHOD_MEMBERS = new Set<FunctionFact['kind']>(['constructor', 'getter', 'setter']);

/**
 * Climbs out of closures. A callback runs on behalf of the function that declares
 * it, so the frame that counts is the one that owns it — otherwise two callbacks
 * in one method read as two methods using the field. A member of a class is
 * already that frame, and climbing past it would read a factory's whole body as
 * the single user of every field the class it writes declares.
 */
function owningFunction(query: FactQuery, functionId: string | null): FunctionFact | null {
  let current = functionId ? query.byFunction(functionId)?.function ?? null : null;

  while (current?.parentId && !current.owner) {
    current = query.byFunction(current.parentId)?.function ?? null;
  }

  return current;
}

export const temporaryFieldRule: FactRule = {
  id: 'domain/temporary-field',
  version: '2.0.0',
  category: 'domain',
  severity: 'info',
  evidence_class: 'structural',
  principle: 'A field used in only one method should be a local variable',
  applicable_to: ['is_typescript'],
  // Declarations and accesses are both counted, so there is no target this rule
  // sees without being able to decide about it.
  abstains_on: [],

  evaluate({ store, query, file, config }) {
    if (file.tags.includes('is_test')) return { findings: [], abstentions: [] };

    const configured = config.rules['domain/temporary-field']?.skip_fields;
    const skipFields = new Set(Array.isArray(configured) ? configured : DEFAULT_SKIP_FIELDS);

    const findings = store.fields.flatMap((field) => {
      if (skipFields.has(field.name)) return [];
      if (field.initCall && INJECTOR_CALLS.has(field.initCall.split('.').at(-1)!)) return [];
      // A decorated field is read or filled from outside the class — a template
      // binding, an input, a host binding. No local variable can stand in for
      // that, however few methods of the class touch it.
      if (field.decorators.length > 0) return [];

      const users = new Map<string, FunctionFact>();
      let usedOutsideMembers = false;
      for (const ref of store.refs) {
        if (ref.root !== SELF_ROOT || ref.prop !== field.name) continue;
        // An access written in another class reaches that class's own field of
        // the same name, and says nothing about this one. Written in no class at
        // all it still can reach this one — a function may declare the instance
        // as its receiver — so that access is read, not discarded.
        if (ref.classId !== null && ref.classId !== field.classId) continue;

        const fn = owningFunction(query, ref.functionId);
        if (fn?.owner === field.classId) {
          users.set(fn.id, fn);
          continue;
        }

        // Inside the class but in no member of it — an arrow held by another
        // field, the body of the field list itself — means the field takes part
        // in building the class, and a local variable could not do that.
        usedOutsideMembers = true;
      }

      if (usedOutsideMembers || users.size !== 1) return [];
      const [only] = [...users.values()];
      if (NON_METHOD_MEMBERS.has(only!.kind)) return [];

      return [createFinding({
        rule_id: 'domain/temporary-field',
        rule_version: '2.0.0',
        file: file.path,
        line: field.line,
        severity: 'info',
        evidence_class: 'structural',
        message: `Field '${field.name}' is only used in method '${only!.name}'. Consider making it a local variable.`,
        source_principle: 'A field used in only one method should be a local variable',
        category: 'domain',
        fix_complexity: 'S',
        evidence_trail: [{
          tool: 'facts.fields',
          query: { file: file.path, field: field.name },
          result: { line: field.line, usedInMethod: only!.name },
          timestamp: new Date().toISOString(),
          cache_hit: false,
        }],
      })];
    });

    return { findings, abstentions: [] };
  },
};
