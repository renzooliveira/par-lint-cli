import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { middleManRule } from './middle-man.js';
import { categorizeFile } from '../../../discovery/categorizer.js';
import { parLintConfigSchema } from '../../../config/schema.js';
import { getFactStore, clearFactStoreCache } from '../../../facts/store.js';
import { createFactQuery } from '../../../facts/query.js';
import type { FactRuleResult } from '../../../facts/rule.js';

const config = parLintConfigSchema.parse({ project: { name: 'test' } });
const dirs: string[] = [];

async function evaluateSource(source: string, ruleConfig = config): Promise<FactRuleResult> {
  const dir = await mkdtemp(path.join(tmpdir(), 'middle-man-'));
  await writeFile(path.join(dir, 'order.facade.ts'), source, 'utf-8');
  dirs.push(dir);
  const store = await getFactStore('order.facade.ts', dir);

  return middleManRule.evaluate({
    store,
    query: createFactQuery(store),
    file: categorizeFile('order.facade.ts'),
    config: ruleConfig,
  });
}

describe('domain/middle-man', () => {
  afterEach(async () => {
    clearFactStoreCache();
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it('detects a class where every method delegates', async () => {
    const { findings } = await evaluateSource([
      'class OrderFacade {',
      '  constructor(private svc: OrderService) {}',
      '  getAll() { return this.svc.getAll(); }',
      '  getById(id: string) { return this.svc.getById(id); }',
      '  create(data: CreateOrderDto) { return this.svc.create(data); }',
      '}',
    ].join('\n'));

    expect(findings).toHaveLength(1);
    expect(findings[0]!.message).toContain('OrderFacade');
    expect(findings[0]!.message).toContain('3/3');
  });

  it('ignores a class with real logic', async () => {
    const { findings } = await evaluateSource([
      'class OrderService {',
      '  constructor(private repo: OrderRepo) {}',
      '  getAll() { return this.repo.getAll(); }',
      '  create(data: CreateOrderDto) {',
      '    const order = this.validate(data);',
      '    return this.repo.save(order);',
      '  }',
      '  update(id: string, data: UpdateOrderDto) {',
      '    const existing = this.repo.getById(id);',
      '    return this.repo.save(existing);',
      '  }',
      '}',
    ].join('\n'));

    expect(findings).toHaveLength(0);
  });

  it('ignores a class with fewer than 3 methods', async () => {
    const { findings } = await evaluateSource([
      'class SmallFacade {',
      '  constructor(private svc: Service) {}',
      '  doA() { return this.svc.doA(); }',
      '  doB() { return this.svc.doB(); }',
      '}',
    ].join('\n'));

    expect(findings).toHaveLength(0);
  });

  it('counts a delegation written without return', async () => {
    const { findings } = await evaluateSource([
      'class OrderFacade {',
      '  constructor(private svc: OrderService) {}',
      '  save(order: Order) { this.svc.save(order); }',
      '  remove(id: string) { this.svc.remove(id); }',
      '  clear() { this.svc.clear(); }',
      '}',
    ].join('\n'));

    expect(findings).toHaveLength(1);
    expect(findings[0]!.message).toContain('3/3');
  });

  it('does not count a field the class built itself', async () => {
    const { findings, abstentions } = await evaluateSource([
      'class CartService {',
      '  private items: string[] = [];',
      '  add(item: string) { this.items.push(item); }',
      '  removeFirst() { this.items.shift(); }',
      '  sortItems() { this.items.sort(); }',
      '}',
    ].join('\n'));

    expect(findings).toHaveLength(0);
    expect(abstentions).toHaveLength(0);
  });

  // A parameter that shares a member's name is not the member's origin. The
  // constructor here takes a seed it never keeps, and the array stays state the
  // class wrote out for itself.
  it('does not count a member whose name a parameter merely repeats', async () => {
    const { findings, abstentions } = await evaluateSource([
      'class CartService {',
      '  private items: string[] = [];',
      '  constructor(items: string[]) { this.reset(); }',
      '  add(item: string) { this.items.push(item); }',
      '  removeFirst() { this.items.shift(); }',
      '  sortItems() { this.items.sort(); }',
      '}',
    ].join('\n'));

    expect(findings).toHaveLength(0);
    expect(abstentions).toHaveLength(0);
  });

  it('abstains when the member comes from a field built by a call', async () => {
    const { findings, abstentions } = await evaluateSource([
      'class OrderFacade {',
      '  private svc = inject(OrderService);',
      '  getAll() { return this.svc.getAll(); }',
      '  getById(id: string) { return this.svc.getById(id); }',
      '  create(data: CreateOrderDto) { return this.svc.create(data); }',
      '}',
    ].join('\n'));

    expect(findings).toHaveLength(0);
    expect(abstentions).toHaveLength(1);
    expect(abstentions[0]!.reason).toBe('field_initialized_by_call');
    expect(abstentions[0]!.detail).toContain('3/3');
  });

  it('does not count a chain that reaches past the collaborator', async () => {
    const { findings } = await evaluateSource([
      'class OrderFacade {',
      '  constructor(private svc: OrderService) {}',
      '  getAll() { return this.svc.repo.getAll(); }',
      '  getById(id: string) { return this.svc.repo.getById(id); }',
      '  create(data: CreateOrderDto) { return this.svc.repo.create(data); }',
      '}',
    ].join('\n'));

    expect(findings).toHaveLength(0);
  });

  it('does not count a member the method only reads', async () => {
    const { findings } = await evaluateSource([
      'class OrderPolicy {',
      '  constructor(private order: Order) {}',
      "  isPaid() { return this.order.status === 'paid'; }",
      "  isOpen() { return this.order.status !== 'closed'; }",
      "  isNew() { return this.order.status === 'new'; }",
      '}',
    ].join('\n'));

    expect(findings).toHaveLength(0);
  });

  it('counts a collaborator the constructor assigns to a declared field', async () => {
    const { findings } = await evaluateSource([
      'class OrderFacade {',
      '  private svc: OrderService;',
      '  constructor(svc: OrderService) { this.svc = svc; }',
      '  getAll() { return this.svc.getAll(); }',
      '  getById(id: string) { return this.svc.getById(id); }',
      '  create(data: CreateOrderDto) { return this.svc.create(data); }',
      '}',
    ].join('\n'));

    expect(findings).toHaveLength(1);
    expect(findings[0]!.message).toContain('3/3');
  });

  // What makes the member a collaborator is the constructor keeping the
  // parameter, not the two sharing a name — renaming the parameter changes
  // nothing about where the member came from.
  it('counts a collaborator the constructor assigns under another name', async () => {
    const { findings } = await evaluateSource([
      'class OrderFacade {',
      '  private svc: OrderService;',
      '  constructor(service: OrderService) { this.svc = service; }',
      '  getAll() { return this.svc.getAll(); }',
      '  getById(id: string) { return this.svc.getById(id); }',
      '  create(data: CreateOrderDto) { return this.svc.create(data); }',
      '}',
    ].join('\n'));

    expect(findings).toHaveLength(1);
    expect(findings[0]!.message).toContain('3/3');
  });

  // A guard reaches no member at all, so counting accesses cannot see it. The
  // class that refuses the call on its own terms before passing it on is
  // deciding something, which is the opposite of adding no value.
  it('does not count a method that decides something before delegating', async () => {
    const { findings } = await evaluateSource([
      'class OrderFacade {',
      '  constructor(private svc: OrderService) {}',
      "  getAll(limit: number) { if (limit < 0) throw new Error('bad'); return this.svc.getAll(limit); }",
      "  getById(id: string) { if (!id) throw new Error('bad'); return this.svc.getById(id); }",
      "  create(data: CreateOrderDto) { if (!data) throw new Error('bad'); return this.svc.create(data); }",
      '}',
    ].join('\n'));

    expect(findings).toHaveLength(0);
  });

  // One statement is not one decision: a try, a switch and a conditional
  // expression each fit in a single statement and each answers something the
  // collaborator was not asked.
  it('does not count a method that recovers from what it delegates to', async () => {
    const { findings } = await evaluateSource([
      'class OrderFacade {',
      '  constructor(private svc: OrderService) {}',
      '  getAll() { try { return this.svc.getAll(); } catch { return []; } }',
      '  getById(id: string) { try { return this.svc.getById(id); } catch { return null; } }',
      '  create(data: CreateOrderDto) { try { return this.svc.create(data); } catch { return null; } }',
      '}',
    ].join('\n'));

    expect(findings).toHaveLength(0);
  });

  it('does not count a method that chooses between the collaborator and something else', async () => {
    const { findings } = await evaluateSource([
      'class OrderFacade {',
      '  constructor(private svc: OrderService) {}',
      '  getAll(live: boolean) { return live ? this.svc.getAll() : cached(); }',
      '  getById(live: boolean, id: string) { return live ? this.svc.getById(id) : cached(); }',
      '  create(live: boolean, data: CreateOrderDto) { return live ? this.svc.create(data) : cached(); }',
      '}',
    ].join('\n'));

    expect(findings).toHaveLength(0);
  });

  it('does not count a method that switches on what it was given', async () => {
    const { findings } = await evaluateSource([
      'class OrderFacade {',
      '  constructor(private svc: OrderService) {}',
      "  getAll(k: string) { switch (k) { case 'x': return this.svc.getAll(); default: return null; } }",
      "  getById(k: string) { switch (k) { case 'x': return this.svc.getById(k); default: return null; } }",
      "  create(k: string) { switch (k) { case 'x': return this.svc.create(k); default: return null; } }",
      '}',
    ].join('\n'));

    expect(findings).toHaveLength(0);
  });

  // Which members the proportion is taken over decides every verdict, so the
  // population is fixed here rather than left to whatever the extractor does.
  it('counts a static method among the methods of the class', async () => {
    const { findings } = await evaluateSource([
      'class OrderFacade {',
      '  constructor(private svc: OrderService) {}',
      '  getAll() { return this.svc.getAll(); }',
      '  getById(id: string) { return this.svc.getById(id); }',
      '  create(data: CreateOrderDto) { return this.svc.create(data); }',
      '  static describe() { return label(); }',
      '}',
    ].join('\n'));

    // 3 of 4 is 0.75: the static method is in the denominator, or this reports.
    expect(findings).toHaveLength(0);
  });

  it('leaves an accessor out of the methods of the class', async () => {
    const { findings } = await evaluateSource([
      'class OrderFacade {',
      '  constructor(private svc: OrderService) {}',
      '  get label() { return this.svc.label; }',
      '  getAll() { return this.svc.getAll(); }',
      '  getById(id: string) { return this.svc.getById(id); }',
      '  create(data: CreateOrderDto) { return this.svc.create(data); }',
      '}',
    ].join('\n'));

    // The accessor is the class's own shape: 3 of 3, not 3 of 4.
    expect(findings).toHaveLength(1);
    expect(findings[0]!.message).toContain('3/3');
  });

  it('names a class the source holds in a binding after that binding', async () => {
    const { findings } = await evaluateSource([
      'export const OrderFacade = class {',
      '  constructor(private svc: OrderService) {}',
      '  getAll() { return this.svc.getAll(); }',
      '  getById(id: string) { return this.svc.getById(id); }',
      '  create(data: CreateOrderDto) { return this.svc.create(data); }',
      '};',
    ].join('\n'));

    expect(findings).toHaveLength(1);
    expect(findings[0]!.message).toContain('OrderFacade');
  });

  // One collaborator may be kept under two names. Recording only the last of
  // them loses the first, and the methods reaching through it read as the
  // class's own state.
  it('counts a collaborator the constructor keeps under two members', async () => {
    const { findings } = await evaluateSource([
      'class OrderFacade {',
      '  private reader: OrderService;',
      '  private writer: OrderService;',
      '  constructor(service: OrderService) { this.reader = service; this.writer = service; }',
      '  getAll() { return this.reader.getAll(); }',
      '  getById(id: string) { return this.reader.getById(id); }',
      '  create(data: CreateOrderDto) { return this.writer.create(data); }',
      '}',
    ].join('\n'));

    expect(findings).toHaveLength(1);
    expect(findings[0]!.message).toContain('3/3');
  });

  // The constructor may or may not keep what it was handed. Reading the
  // assignment as unconditional states as fact something the source leaves
  // open, and the member may well be what the class built for itself.
  it('abstains when the constructor only sometimes keeps what it was handed', async () => {
    const { findings, abstentions } = await evaluateSource([
      'class OrderFacade {',
      '  private svc = buildDefault();',
      '  constructor(service: OrderService, useInjected: boolean) {',
      '    if (useInjected) this.svc = service;',
      '  }',
      '  getAll() { return this.svc.getAll(); }',
      '  getById(id: string) { return this.svc.getById(id); }',
      '  create(data: CreateOrderDto) { return this.svc.create(data); }',
      '}',
    ].join('\n'));

    expect(findings).toHaveLength(0);
    expect(abstentions).toHaveLength(1);
  });

  // Work written inside the arguments of the hand-off is still work: the method
  // shapes the question before passing it on, so the collaborator is not being
  // asked what the caller asked. It leaves no ref, so only the call count sees it.
  it('does not count a method that does its own work inside the hand-off', async () => {
    const { findings } = await evaluateSource([
      'class OrderFacade {',
      '  constructor(private svc: OrderService) {}',
      '  getAll() { return this.svc.getAll(validate()); }',
      '  getById(id: string) { return this.svc.getById(normalize(id)); }',
      '  create(data: CreateOrderDto) { return this.svc.create(new Order(data)); }',
      '}',
    ].join('\n'));

    expect(findings).toHaveLength(0);
  });

  // The name in the assignment is not always the parameter: a local declaration
  // of the same name takes over, and what the member receives is then something
  // the class built.
  it('does not count a member filled by a local that shadows the parameter', async () => {
    const { findings } = await evaluateSource([
      'class OrderFacade {',
      '  private svc: OrderService;',
      '  constructor(service: OrderService) {',
      '    const service = buildOwn();',
      '    this.svc = service;',
      '  }',
      '  getAll() { return this.svc.getAll(); }',
      '  getById(id: string) { return this.svc.getById(id); }',
      '  create(data: CreateOrderDto) { return this.svc.create(data); }',
      '}',
    ].join('\n'));

    expect(findings).toHaveLength(0);
  });

  // Taking the collaborators apart in the signature is the same injection
  // written differently, and the parameter's text — `{ svc }` — is not the name
  // the assignment mentions.
  it('counts a collaborator the constructor takes apart in the signature', async () => {
    const { findings } = await evaluateSource([
      'class OrderFacade {',
      '  private svc: OrderService;',
      '  constructor({ svc }: Deps) { this.svc = svc; }',
      '  getAll() { return this.svc.getAll(); }',
      '  getById(id: string) { return this.svc.getById(id); }',
      '  create(data: CreateOrderDto) { return this.svc.create(data); }',
      '}',
    ].join('\n'));

    expect(findings).toHaveLength(1);
    expect(findings[0]!.message).toContain('3/3');
  });

  // A body that states nothing hands nothing on. The call sits in a default
  // value, which the method never runs on its own behalf, so counting it as a
  // pass-through would report a class whose methods do nothing at all.
  it('does not count a method whose body is empty', async () => {
    const { findings } = await evaluateSource([
      'class OrderFacade {',
      '  constructor(private svc: OrderService) {}',
      '  getAll(value = this.svc.getAll()) {}',
      '  getById(value = this.svc.getById()) {}',
      '  create(value = this.svc.create()) {}',
      '}',
    ].join('\n'));

    expect(findings).toHaveLength(0);
  });

  it('leaves a class sitting exactly on the threshold alone', async () => {
    const { findings } = await evaluateSource([
      'class OrderFacade {',
      '  constructor(private svc: OrderService) {}',
      '  getAll() { return this.svc.getAll(); }',
      '  getById(id: string) { return this.svc.getById(id); }',
      '  create(data: CreateOrderDto) { return this.svc.create(data); }',
      '  remove(id: string) { return this.svc.remove(id); }',
      '  audit(data: CreateOrderDto) {',
      '    const entry = this.toEntry(data);',
      '    return this.log.write(entry);',
      '  }',
      '}',
    ].join('\n'));

    // 4 of 5 delegate: exactly 0.8, which the threshold has to exclude.
    expect(findings).toHaveLength(0);
  });

  it('does not count a call the class answers itself', async () => {
    const { findings } = await evaluateSource([
      'class OrderFacade {',
      '  getAll() { return this.load(); }',
      '  getById(id: string) { return this.load(id); }',
      '  create(data: CreateOrderDto) { return this.build(data); }',
      '}',
    ].join('\n'));

    expect(findings).toHaveLength(0);
  });

  it('respects a threshold set in the config', async () => {
    const source = [
      'class OrderFacade {',
      '  constructor(private svc: OrderService, private log: Logger) {}',
      '  getAll() { return this.svc.getAll(); }',
      '  getById(id: string) { return this.svc.getById(id); }',
      '  create(data: CreateOrderDto) { return this.svc.create(data); }',
      '  audit(data: CreateOrderDto) {',
      '    const entry = this.toEntry(data);',
      '    return this.log.write(entry);',
      '  }',
      '}',
    ].join('\n');
    const loose = parLintConfigSchema.parse({
      project: { name: 'test' },
      rules: { 'domain/middle-man': { threshold: 0.7 } },
    });

    // 3 of 4 methods delegate: below the 0.8 default, above the 0.7 asked for.
    expect((await evaluateSource(source)).findings).toHaveLength(0);
    const { findings } = await evaluateSource(source, loose);
    expect(findings).toHaveLength(1);
    expect(findings[0]!.message).toContain('3/4');
  });

  it('skips a test file', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'middle-man-'));
    await writeFile(path.join(dir, 'order.facade.spec.ts'), [
      'class OrderFacade {',
      '  getAll() { return this.svc.getAll(); }',
      '  getById(id: string) { return this.svc.getById(id); }',
      '  create(data: CreateOrderDto) { return this.svc.create(data); }',
      '}',
    ].join('\n'), 'utf-8');
    dirs.push(dir);
    const store = await getFactStore('order.facade.spec.ts', dir);

    const { findings } = middleManRule.evaluate({
      store,
      query: createFactQuery(store),
      file: categorizeFile('order.facade.spec.ts'),
      config,
    });

    expect(findings).toHaveLength(0);
  });
});
