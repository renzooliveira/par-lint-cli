import { describe, it, expect } from 'vitest';
import type { FactStore } from './schema.js';
import { createFactQuery } from './query.js';

const STORE: FactStore = {
  file: 'order.service.ts',
  content_hash: 'ffffffffffffffff',
  functions: [
    { id: 'f0', name: 'total', owner: 'c0', parentId: null, kind: 'method', line: 4, endLine: 8, paramCount: 1, lineCount: 5, statementCount: 2, branchCount: 0, ownCallCount: 0 },
    { id: 'f1', name: 'clear', owner: 'c0', parentId: null, kind: 'method', line: 10, endLine: 11, paramCount: 0, lineCount: 2, statementCount: 1, branchCount: 0, ownCallCount: 0 },
  ],
  params: [
    { functionId: 'f0', name: 'order', typeText: 'Order', isPrimitive: false, position: 0, assignedTo: [] },
  ],
  classes: [{ id: 'c0', name: 'Cart', line: 1, methodCount: 2, fieldCount: 1 }],
  fields: [{ classId: 'c0', name: 'items', typeText: 'Item[]', initCall: null, decorators: [], line: 2 }],
  refs: [
    { functionId: 'f0', classId: 'c0', root: 'this', prop: 'items', terminal: 'items', depth: 1, isCall: false, line: 5 },
    { functionId: 'f0', classId: 'c0', root: 'order', prop: 'lines', terminal: 'lines', depth: 1, isCall: false, line: 6 },
    { functionId: 'f0', classId: 'c0', root: 'order', prop: 'total', terminal: 'total', depth: 1, isCall: false, line: 7 },
    { functionId: null, classId: null, root: 'console', prop: 'log', terminal: 'log', depth: 1, isCall: true, line: 13 },
  ],
  extract_ms: 0,
};

describe('facts/query byFunction', () => {
  it('gathers the params and refs that belong to one function', () => {
    const view = createFactQuery(STORE).byFunction('f0');

    expect(view?.function.name).toBe('total');
    expect(view?.params.map((p) => p.name)).toEqual(['order']);
    expect(view?.refs.map((r) => r.prop)).toEqual(['items', 'lines', 'total']);
  });

  it('returns null for a function the store does not hold', () => {
    expect(createFactQuery(STORE).byFunction('f99')).toBeNull();
  });
});

describe('facts/query byClass', () => {
  it('gathers the fields and methods a class declares', () => {
    const view = createFactQuery(STORE).byClass('c0');

    expect(view?.class.name).toBe('Cart');
    expect(view?.fields.map((f) => f.name)).toEqual(['items']);
    expect(view?.methods.map((m) => m.name)).toEqual(['total', 'clear']);
  });

  // Two classes may legitimately share a name in one file. Indexing methods by
  // name would merge them, and a god-class rule would then accuse both.
  it('keeps two classes of the same name apart', () => {
    const store: FactStore = {
      ...STORE,
      functions: [
        { id: 'f0', name: 'sell', owner: 'c0', parentId: null, kind: 'method', line: 2, endLine: 2, paramCount: 0, lineCount: 1, statementCount: 1, branchCount: 0, ownCallCount: 0 },
        { id: 'f1', name: 'help', owner: 'c1', parentId: null, kind: 'method', line: 6, endLine: 6, paramCount: 0, lineCount: 1, statementCount: 1, branchCount: 0, ownCallCount: 0 },
      ],
      classes: [
        { id: 'c0', name: 'Service', line: 1, methodCount: 1, fieldCount: 0 },
        { id: 'c1', name: 'Service', line: 5, methodCount: 1, fieldCount: 0 },
      ],
      fields: [],
    };
    const query = createFactQuery(store);

    expect(query.byClass('c0')?.methods.map((m) => m.name)).toEqual(['sell']);
    expect(query.byClass('c1')?.methods.map((m) => m.name)).toEqual(['help']);
  });
});

describe('facts/query accessProfile', () => {
  it('separates own access from foreign access and reports the ratio', () => {
    const profile = createFactQuery(STORE).accessProfile('f0');

    expect(profile).toMatchObject({ own: 1, foreign: 2 });
    expect(profile.ratio).toBeCloseTo(2 / 3);
  });

  it('counts distinct properties per foreign root', () => {
    const profile = createFactQuery(STORE).accessProfile('f0');

    expect([...(profile.byRoot.get('order') ?? [])]).toEqual(['lines', 'total']);
  });

  // A method that touches nothing must not divide by zero on its way to a ratio.
  it('reports a zero ratio for a function with no access at all', () => {
    const profile = createFactQuery(STORE).accessProfile('f1');

    expect(profile).toMatchObject({ own: 0, foreign: 0, ratio: 0 });
  });
});
