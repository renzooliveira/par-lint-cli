import type { ClassFact, FactStore, FieldFact, FunctionFact, ParamFact, RefFact } from './schema.js';

/** The receiver every extractor normalizes to, whatever the source language calls it. */
const SELF_ROOT = 'this';

export interface FunctionView {
  function: FunctionFact;
  params: ParamFact[];
  refs: RefFact[];
}

export interface ClassView {
  class: ClassFact;
  fields: FieldFact[];
  methods: FunctionFact[];
}

export interface AccessProfile {
  /** Accesses through the implicit receiver. */
  own: number;
  /** Accesses through anything else. */
  foreign: number;
  /** foreign / (foreign + own), zero when the function touches nothing. */
  ratio: number;
  /** Distinct properties reached per foreign root. */
  byRoot: Map<string, Set<string>>;
}

export interface FactQuery {
  byFunction(functionId: string): FunctionView | null;
  byClass(classId: string): ClassView | null;
  accessProfile(functionId: string): AccessProfile;
}

function groupBy<T, K>(items: readonly T[], keyOf: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();

  for (const item of items) {
    const key = keyOf(item);
    const bucket = groups.get(key);
    if (bucket) {
      bucket.push(item);
    } else {
      groups.set(key, [item]);
    }
  }

  return groups;
}

/**
 * Indexes a store once so rules read facts by key instead of scanning every
 * table. A rule runs N times per file against the same store, so the scan cost
 * a rule would pay individually is paid here a single time.
 */
export function createFactQuery(store: FactStore): FactQuery {
  const functionsById = new Map(store.functions.map((fn) => [fn.id, fn]));
  const classesById = new Map(store.classes.map((cls) => [cls.id, cls]));
  const paramsByFunction = groupBy(store.params, (param) => param.functionId);
  const refsByFunction = groupBy(store.refs, (ref) => ref.functionId);
  const fieldsByClass = groupBy(store.fields, (field) => field.classId);
  const methodsByOwner = groupBy(store.functions, (fn) => fn.owner);

  return {
    byFunction(functionId) {
      const fn = functionsById.get(functionId);
      if (!fn) return null;

      return {
        function: fn,
        params: paramsByFunction.get(functionId) ?? [],
        refs: refsByFunction.get(functionId) ?? [],
      };
    },

    byClass(classId) {
      const cls = classesById.get(classId);
      if (!cls) return null;

      return {
        class: cls,
        fields: fieldsByClass.get(classId) ?? [],
        methods: methodsByOwner.get(cls.name) ?? [],
      };
    },

    accessProfile(functionId) {
      const refs = refsByFunction.get(functionId) ?? [];
      const byRoot = new Map<string, Set<string>>();
      let own = 0;
      let foreign = 0;

      for (const ref of refs) {
        if (ref.root === SELF_ROOT) {
          own += 1;
          continue;
        }

        foreign += 1;
        const props = byRoot.get(ref.root) ?? new Set<string>();
        props.add(ref.prop);
        byRoot.set(ref.root, props);
      }

      const total = own + foreign;
      return { own, foreign, ratio: total === 0 ? 0 : foreign / total, byRoot };
    },
  };
}
