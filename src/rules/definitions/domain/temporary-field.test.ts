import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { temporaryFieldRule } from './temporary-field.js';
import { categorizeFile } from '../../../discovery/categorizer.js';
import { parLintConfigSchema } from '../../../config/schema.js';
import { getFactStore, clearFactStoreCache } from '../../../facts/store.js';
import { createFactQuery } from '../../../facts/query.js';
import type { FactRuleResult } from '../../../facts/rule.js';

const config = parLintConfigSchema.parse({ project: { name: 'test' } });
const dirs: string[] = [];

async function evaluateSource(source: string, ruleConfig = config): Promise<FactRuleResult> {
  const dir = await mkdtemp(path.join(tmpdir(), 'temporary-field-'));
  await writeFile(path.join(dir, 'order.service.ts'), source, 'utf-8');
  dirs.push(dir);
  const store = await getFactStore('order.service.ts', dir);

  return temporaryFieldRule.evaluate({
    store,
    query: createFactQuery(store),
    file: categorizeFile('order.service.ts'),
    config: ruleConfig,
  });
}

describe('domain/temporary-field', () => {
  afterEach(async () => {
    clearFactStoreCache();
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it('detects field used in only one method', async () => {
    const { findings } = await evaluateSource([
      'class OrderService {',
      '  tempResult: string;',
      '',
      '  process() {',
      '    this.tempResult = "done";',
      '    console.log(this.tempResult);',
      '  }',
      '',
      '  other() {',
      '    console.log("no field usage");',
      '  }',
      '}',
      '',
    ].join('\n'));

    expect(findings).toHaveLength(1);
    expect(findings[0]!.message).toContain('tempResult');
    expect(findings[0]!.message).toContain('process');
  });

  it('ignores field used in multiple methods', async () => {
    const { findings } = await evaluateSource([
      'class OrderService {',
      '  count: number;',
      '',
      '  increment() {',
      '    this.count++;',
      '  }',
      '',
      '  getCount() {',
      '    return this.count;',
      '  }',
      '}',
      '',
    ].join('\n'));

    expect(findings).toEqual([]);
  });

  it('ignores field used only in constructor', async () => {
    const { findings } = await evaluateSource([
      'class OrderService {',
      '  name: string;',
      '',
      '  constructor() {',
      '    this.name = "default";',
      '  }',
      '}',
      '',
    ].join('\n'));

    expect(findings).toEqual([]);
  });

  // An accessor runs on every read, so the value a backing field holds outlives
  // any single call to it. A local variable would be rebuilt each access, which
  // is a different lifetime, not the same code written shorter.
  it('ignores a backing field a getter reads', async () => {
    const { findings } = await evaluateSource([
      'class ResourceHolder {',
      '  resource = createOnce();',
      '',
      '  get current() {',
      '    return this.resource;',
      '  }',
      '}',
      '',
    ].join('\n'));

    expect(findings).toEqual([]);
  });

  it('ignores a backing field a setter writes', async () => {
    const { findings } = await evaluateSource([
      'class ResourceHolder {',
      '  resource: string;',
      '',
      '  set current(value: string) {',
      '    this.resource = value;',
      '  }',
      '}',
      '',
    ].join('\n'));

    expect(findings).toEqual([]);
  });

  it('ignores lifecycle/subscription fields', async () => {
    const { findings } = await evaluateSource([
      'class MyComponent {',
      '  subscription: Subscription;',
      '',
      '  ngOnInit() {',
      '    this.subscription = this.svc.get().subscribe();',
      '  }',
      '}',
      '',
    ].join('\n'));

    expect(findings).toEqual([]);
  });

  // A dependency was handed to the class, so it is not a local variable waiting
  // to happen — even when a single method is the only one asking for it.
  it('ignores a field the injector handed to the class', async () => {
    const { findings } = await evaluateSource([
      'class OrderService {',
      '  private repo = inject(OrderRepository);',
      '',
      '  load(id: string) {',
      '    return this.repo.find(id);',
      '  }',
      '}',
      '',
    ].join('\n'));

    expect(findings).toEqual([]);
  });

  // The injector is still the injector when it is reached through the namespace
  // that exports it, and the call the field records carries that qualifier.
  it('ignores a field a namespaced injector call handed to the class', async () => {
    const { findings } = await evaluateSource([
      'class OrderService {',
      '  private repo = core.inject(OrderRepository);',
      '',
      '  load(id: string) {',
      '    return this.repo.find(id);',
      '  }',
      '}',
      '',
    ].join('\n'));

    expect(findings).toEqual([]);
  });

  // Which names carry a lifetime of their own is the project's call, not the
  // rule's, so configuring the list replaces it instead of adding to it.
  it('takes the fields to skip from configuration when the project names them', async () => {
    const source = [
      'class MyComponent {',
      '  subscription: Subscription;',
      '  cache: Map<string, number>;',
      '',
      '  ngOnInit() {',
      '    this.subscription = this.svc.get().subscribe();',
      '    this.cache = new Map();',
      '  }',
      '}',
      '',
    ].join('\n');
    const configured = parLintConfigSchema.parse({
      project: { name: 'test' },
      rules: { 'domain/temporary-field': { skip_fields: ['cache'] } },
    });

    const { findings } = await evaluateSource(source, configured);

    expect(findings.map((finding) => finding.message)).toEqual([
      expect.stringContaining('subscription'),
    ]);
  });

  // The decorator is a contract with something outside the class — the host
  // binding here is read by the framework, and no local variable can hold that.
  it('ignores a field a decorator exposes outside the class', async () => {
    const { findings } = await evaluateSource([
      'class OldHostComponent {',
      '  @HostBinding("class.active") isActive = false;',
      '',
      '  onClick() {',
      '    this.isActive = !this.isActive;',
      '  }',
      '}',
      '',
    ].join('\n'));

    expect(findings).toEqual([]);
  });

  // A field read while another field is being built takes part in constructing
  // the class, and a local variable could not — so this is not the single-method
  // shape the rule is after, whatever the closure holding it is called.
  it('ignores a field another field initializer reads', async () => {
    const { findings } = await evaluateSource([
      'class CounterComponent {',
      '  count = signal(0);',
      '  double = computed(() => this.count() * 2);',
      '',
      '  increment() {',
      '    this.count.set(this.count() + 1);',
      '  }',
      '}',
      '',
    ].join('\n'));

    expect(findings).toEqual([]);
  });

  // A class handed back as a value is a class of its own: without that boundary
  // its accesses count against the class that returns it, and both fields go
  // unreported.
  it('judges a class written as an expression apart from the one that returns it', async () => {
    const { findings } = await evaluateSource([
      'class Outer {',
      '  temp: string;',
      '',
      '  process() {',
      '    this.temp = "done";',
      '  }',
      '',
      '  make() {',
      '    return class {',
      '      temp = "other";',
      '',
      '      read() {',
      '        return this.temp;',
      '      }',
      '    };',
      '  }',
      '}',
      '',
    ].join('\n'));

    expect(findings.map((finding) => finding.message)).toEqual([
      expect.stringContaining("only used in method 'process'"),
      expect.stringContaining("only used in method 'read'"),
    ]);
  });

  // Where an access is written says which class it belongs to, but not which
  // object `this` is: a function can declare the instance as its receiver and
  // reach the field from outside every class body.
  it('ignores a field a function outside the class reaches through this', async () => {
    const { findings } = await evaluateSource([
      'export class Processor {',
      '  tempResult: string;',
      '',
      '  process() {',
      '    this.tempResult = "done";',
      '  }',
      '}',
      '',
      'export function reset(this: Processor) {',
      '  this.tempResult = "";',
      '}',
      '',
    ].join('\n'));

    expect(findings).toEqual([]);
  });

  // Reading the refs by name alone made an unrelated class speak for this one:
  // its own field initializer looks exactly like construction of the class being
  // judged, and silenced a field that class never shares.
  it('keeps a field another class declares under the same name away from it', async () => {
    const { findings } = await evaluateSource([
      'class FirstProcessor {',
      '  tempResult: string;',
      '',
      '  process() {',
      '    this.tempResult = "done";',
      '    console.log(this.tempResult);',
      '  }',
      '}',
      '',
      'class SecondProcessor {',
      '  tempResult = "other";',
      '  readTemp = () => this.tempResult;',
      '}',
      '',
    ].join('\n'));

    expect(findings).toHaveLength(1);
    expect(findings[0]!.message).toContain('tempResult');
    expect(findings[0]!.message).toContain('process');
  });

  // Two closures inside one method are still that one method using the field —
  // which is what reading the enclosing function is for.
  it('counts uses inside closures as uses of the method that declares them', async () => {
    const { findings } = await evaluateSource([
      'class OrderService {',
      '  totals: number[] = [];',
      '',
      '  process(orders: Order[]) {',
      '    orders.forEach((order) => this.totals.push(order.total));',
      '    orders.forEach((order) => this.totals.push(order.tax));',
      '  }',
      '}',
      '',
    ].join('\n'));

    expect(findings).toHaveLength(1);
    expect(findings[0]!.message).toContain('totals');
    expect(findings[0]!.message).toContain('process');
  });

  // Climbing out of closures stops at the frame the class declares. A factory
  // writes its class inside a function, and the methods of that class are still
  // methods — reading past them would hide every field they use.
  it('reports a field of a class declared inside a function', async () => {
    const { findings } = await evaluateSource([
      'function createProcessor() {',
      '  class Processor {',
      '    tempResult: string;',
      '',
      '    process() {',
      '      this.tempResult = "done";',
      '      console.log(this.tempResult);',
      '    }',
      '  }',
      '',
      '  return new Processor();',
      '}',
      '',
    ].join('\n'));

    expect(findings).toHaveLength(1);
    expect(findings[0]!.message).toContain('tempResult');
    expect(findings[0]!.message).toContain('process');
  });
});
