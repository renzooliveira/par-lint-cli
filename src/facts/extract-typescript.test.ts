import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { clearAstCache } from '../adapters/ast-grep.js';
import { extractTypescriptFacts } from './extract-typescript.js';

async function extract(source: string): Promise<Awaited<ReturnType<typeof extractTypescriptFacts>>> {
  const dir = await mkdtemp(path.join(tmpdir(), 'facts-extract-'));
  await writeFile(path.join(dir, 'sample.ts'), source, 'utf-8');
  dirs.push(dir);
  return extractTypescriptFacts('sample.ts', dir);
}

const dirs: string[] = [];

describe('facts/extract-typescript functions', () => {
  afterEach(async () => {
    clearAstCache();
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it('extracts a standalone function declaration', async () => {
    const store = await extract(`export function foo(a: string, b: number): void {\n  return;\n}\n`);

    expect(store.functions).toHaveLength(1);
    expect(store.functions[0]).toMatchObject({
      name: 'foo',
      owner: null,
      kind: 'function',
      paramCount: 2,
      line: 1,
      endLine: 3,
      lineCount: 3,
    });
  });

  // Whether a function does one thing or decides along the way is not in its
  // line count — a single statement may be written across many lines — and not
  // in its accesses either, since a guard clause reaches no member at all.
  it('counts the statements the body holds directly', async () => {
    const store = await extract(
      `function guard(v: number) {\n  if (v < 0) {\n    throw new Error('bad');\n  }\n  return load(v);\n}\n`,
    );

    expect(store.functions[0]).toMatchObject({ name: 'guard', statementCount: 2, lineCount: 6 });
  });

  it('counts a body written as an expression as the one statement it evaluates', async () => {
    const store = await extract(`const double = (n: number) => n * 2;\n`);

    expect(store.functions[0]).toMatchObject({ name: 'double', statementCount: 1 });
  });

  it('counts nothing for a declaration that states no body', async () => {
    const store = await extract(`interface Repo {\n  load(id: string): Order;\n}\n`);

    expect(store.functions[0]).toMatchObject({ name: 'load', statementCount: 0 });
  });

  it('does not count a comment as a statement', async () => {
    const store = await extract(`function load(id: string) {\n  // the only thing it does\n  return find(id);\n}\n`);

    expect(store.functions[0]).toMatchObject({ name: 'load', statementCount: 1 });
  });

  // A label names a statement without changing what runs inside it, so counting
  // the wrapper instead of its contents would let any amount of work be written
  // as the one statement a pure hand-off is allowed.
  it('counts through a label to the statements it names', async () => {
    const store = await extract(
      `function load(id: string) {\n  work: {\n    audit(id);\n    return find(id);\n  }\n}\n`,
    );

    expect(store.functions[0]).toMatchObject({ name: 'load', statementCount: 2 });
  });

  it('counts through a bare block to the statements it holds', async () => {
    const store = await extract(
      `function load(id: string) {\n  {\n    audit(id);\n    return find(id);\n  }\n}\n`,
    );

    expect(store.functions[0]).toMatchObject({ name: 'load', statementCount: 2 });
  });

  // A `try` groups statements without choosing between them: the choice is the
  // `catch`, which the branch count already charges, and a `finally` makes none
  // at all. Left whole, it is the wrapper that hides the most work of any.
  it('counts through a try and its finally to the statements they hold', async () => {
    const store = await extract(
      `function load(id: string) {\n  try {\n    audit(id);\n    return find(id);\n  } finally {\n    close();\n  }\n}\n`,
    );

    expect(store.functions[0]).toMatchObject({ name: 'load', statementCount: 3 });
  });

  // One statement is not one decision, so the statement count cannot stand in
  // for this: a try, a switch and a conditional expression each fit in a single
  // statement and each takes one path or another.
  it('counts the points where the body takes one path or another', async () => {
    const store = await extract(
      `function pick(k: string, a: number) {\n  try {\n    return k === 'x' ? a : fallback();\n  } catch {\n    return a || 0;\n  }\n}\n`,
    );

    // The ternary, the catch and the short-circuit.
    expect(store.functions[0]).toMatchObject({ name: 'pick', statementCount: 1, branchCount: 3 });
  });

  it('counts a switch by the paths it offers', async () => {
    const store = await extract(
      `function route(k: string) {\n  switch (k) {\n    case 'a': return 1;\n    case 'b': return 2;\n    default: return 0;\n  }\n}\n`,
    );

    expect(store.functions[0]).toMatchObject({ name: 'route', branchCount: 3 });
  });

  it('leaves a body that states one thing with no branches', async () => {
    const store = await extract(`function forward(id: string) {\n  return repo.load(id);\n}\n`);

    expect(store.functions[0]).toMatchObject({ name: 'forward', branchCount: 0 });
  });

  // Reaching through `?.` either invokes or yields undefined, which is the same
  // choice an `if` writes — the shorter spelling does not make it fewer paths.
  it('counts a reach guarded by optional chaining as a decision', async () => {
    const store = await extract(`function load(repo?: Repo) {\n  return repo?.load();\n}\n`);

    expect(store.functions[0]).toMatchObject({ name: 'load', branchCount: 1 });
  });

  // The fact counts what the body decides. A default is the caller's omission
  // being settled before the body runs, so charging it to the body would report
  // a decision the function never takes.
  it('leaves a decision written in a parameter default out of the body count', async () => {
    const store = await extract(
      `function load(limit = configured || 10) {\n  return repo.load(limit);\n}\n`,
    );

    expect(store.functions[0]).toMatchObject({ name: 'load', branchCount: 0 });
  });

  // The exemption is the signature, not everything written inside it: a closure
  // sitting in a default still has a body, and that body decides on its own.
  it('still charges a closure inside a default for its own decision', async () => {
    const store = await extract(
      `function make(pick = (i: Item) => (i.ok ? 1 : 0)) {\n  return pick;\n}\n`,
    );

    expect(store.functions).toMatchObject([
      { name: 'make', branchCount: 0 },
      { name: '(anonymous)', branchCount: 1 },
    ]);
  });

  // A reach through a member leaves a ref to read; a call to a plain name leaves
  // nothing at all. Without counting it, work done inside the arguments of a
  // hand-off is invisible to every fact the rule reads.
  it('counts a call the body makes on its own', async () => {
    const store = await extract(
      `class A {\n  create(input: I) {\n    return this.svc.create(validate(input));\n  }\n}\n`,
    );

    expect(store.functions[0]).toMatchObject({ name: 'create', ownCallCount: 1 });
  });

  it('leaves a body that only reaches through a member with no calls of its own', async () => {
    const store = await extract(`class A {\n  getAll() {\n    return this.svc.getAll();\n  }\n}\n`);

    expect(store.functions[0]).toMatchObject({ name: 'getAll', ownCallCount: 0 });
  });

  // Building something is work the body does, however short it reads.
  it('counts constructing a value as a call of the body own', async () => {
    const store = await extract(
      `class A {\n  wrap(input: I) {\n    return this.svc.send(new Envelope(input));\n  }\n}\n`,
    );

    expect(store.functions[0]).toMatchObject({ name: 'wrap', ownCallCount: 1 });
  });

  // The fact is a count, not a flag: a body doing two things of its own is
  // further from a hand-off than one doing a single thing.
  it('counts each call the body makes on its own', async () => {
    const store = await extract(
      `class A {\n  create(input: I) {\n    return this.svc.create(validate(input), audit(input));\n  }\n}\n`,
    );

    expect(store.functions[0]).toMatchObject({ name: 'create', ownCallCount: 2 });
  });

  // The fact counts what the body calls. A default is the caller's omission
  // being settled before the body runs, so charging it to the body would report
  // work the function never does — and would hide a hand-off behind it.
  it('leaves a call written in a parameter default out of the body count', async () => {
    const store = await extract(
      `class A {\n  a(x = prepare()) {\n    return this.svc.a(x);\n  }\n}\n`,
    );

    expect(store.functions[0]).toMatchObject({ name: 'a', ownCallCount: 0 });
  });

  // The exemption is the signature, not everything written inside it: a closure
  // sitting in a default calls on its own behalf, exactly as it decides on it.
  it('still charges a closure inside a default for its own call', async () => {
    const store = await extract(
      `function make(build = (i: Item) => wrap(i)) {\n  return build;\n}\n`,
    );

    expect(store.functions).toMatchObject([
      { name: 'make', ownCallCount: 0 },
      { name: '(anonymous)', ownCallCount: 1 },
    ]);
  });

  // A closure runs on its own behalf, exactly as it does for decisions.
  it('charges a call inside a closure to the closure', async () => {
    const store = await extract(
      `class A {\n  all(items: I[]) {\n    return this.svc.map(items, (i) => transform(i));\n  }\n}\n`,
    );

    expect(store.functions).toMatchObject([
      { name: 'all', ownCallCount: 0 },
      { name: '(anonymous)', ownCallCount: 1 },
    ]);
  });

  // A closure decides on its own behalf. Charging its branches to the method
  // that declares it would make a method holding a callback look like it
  // decides something it never does.
  it('charges a decision to the function whose body holds it', async () => {
    const store = await extract(
      `function outer(items: Item[]) {\n  return items.filter((i) => (i.ok ? true : false));\n}\n`,
    );

    expect(store.functions).toMatchObject([
      { name: 'outer', branchCount: 0 },
      { name: '(anonymous)', branchCount: 1 },
    ]);
  });

  // A class held by a declarator is named after it, exactly as an anonymous
  // function is — the language itself does this, so reporting the class as
  // anonymous names it something the source never calls it.
  it('names a class after the binding that holds it', async () => {
    const store = await extract(`export const OrderFacade = class {\n  run(): void {}\n};\n`);

    expect(store.classes[0]).toMatchObject({ name: 'OrderFacade' });
  });

  it('attributes a class method to its owner', async () => {
    const store = await extract(`class Svc {\n  handle(input: string): void {}\n}\n`);

    expect(store.functions).toHaveLength(1);
    expect(store.functions[0]).toMatchObject({
      name: 'handle',
      owner: 'c0',
      kind: 'method',
      paramCount: 1,
    });
  });

  // Owner means "declared by", not "written inside". A closure created by a
  // method is not a member of the class, and counting it as one would make
  // methodCount and the class view disagree.
  it('does not lend the class to a function nested in a method', async () => {
    const store = await extract(
      `class Cart {\n  total(): number {\n    const helper = () => 1;\n    return helper();\n  }\n}\n`,
    );

    expect(store.functions.map((fn) => ({ name: fn.name, owner: fn.owner }))).toEqual([
      { name: 'total', owner: 'c0' },
      { name: 'helper', owner: null },
    ]);
  });

  // The schema declares these three kinds, so an extractor that folds them into
  // `method` leaves rules unable to tell a constructor from behavior.
  it('separates constructor, getter and setter from a plain method', async () => {
    const store = await extract(
      `class C {\n  constructor() {}\n  get value(): number {\n    return 1;\n  }\n  set value(v: number) {}\n  plain(): void {}\n}\n`,
    );

    expect(store.functions.map((fn) => ({ name: fn.name, kind: fn.kind }))).toEqual([
      { name: 'constructor', kind: 'constructor' },
      { name: 'value', kind: 'getter' },
      { name: 'value', kind: 'setter' },
      { name: 'plain', kind: 'method' },
    ]);
  });

  it('reads the accessor marker past its modifiers', async () => {
    const store = await extract(
      `class C {\n  public get a(): number {\n    return 1;\n  }\n  private set b(v: number) {}\n  static get c(): number {\n    return 2;\n  }\n}\n`,
    );

    expect(store.functions.map((fn) => `${fn.name}:${fn.kind}`)).toEqual([
      'a:getter',
      'b:setter',
      'c:getter',
    ]);
  });

  // A field initializer and a static block sit inside the class body but are not
  // declarations of members, so counting them as methods is what would make
  // methodCount and the class view disagree.
  it('owns only the functions the class body declares as methods', async () => {
    const store = await extract(
      `class Service {\n  handler = () => 1;\n  static {\n    const boot = () => 2;\n    boot();\n  }\n  method(): void {}\n}\n`,
    );

    expect(store.functions.map((fn) => `${fn.name}:${fn.owner}`)).toEqual([
      '(anonymous):null',
      'boot:null',
      'method:c0',
    ]);
    expect(store.classes[0]?.methodCount).toBe(1);
  });

  // An object literal writes its methods with the same node a class body uses, so
  // an owner that travels the whole subtree makes the class claim methods it never
  // declared — and methodCount then disagrees with the functions pointing at it.
  it('does not lend the class to an object literal method', async () => {
    const heritage = await extract(`class C extends factory({ inner() {} }) {\n  m(): void {}\n}\n`);
    const body = await extract(`class D {\n  m(): object {\n    return { inner() {} };\n  }\n}\n`);

    expect(heritage.functions.map((fn) => `${fn.name}:${fn.owner}`)).toEqual([
      'inner:null',
      'm:c0',
    ]);
    expect(heritage.classes[0]?.methodCount).toBe(1);
    expect(body.functions.map((fn) => `${fn.name}:${fn.owner}`)).toEqual(['m:c0', 'inner:null']);
  });

  it('names an arrow function after the binding it is assigned to', async () => {
    const store = await extract(`const double = (value: number) => value * 2;\n`);

    expect(store.functions).toHaveLength(1);
    expect(store.functions[0]).toMatchObject({
      name: 'double',
      owner: null,
      kind: 'lambda',
      paramCount: 1,
    });
  });

  // Syntax that only wraps the expression does not change which function the
  // binding names, so a rule that treats the nameless case apart must not see a
  // cast or a pair of parentheses turn a named arrow into an anonymous one.
  it('keeps the binding name across syntax that only wraps the arrow', async () => {
    const store = await extract([
      'type Doubler = (value: number) => number;',
      'const parenthesized = ((value: number) => value * 2);',
      'const cast = ((value: number) => value * 2) as Doubler;',
      'const asserted = ((value: number) => value * 2)!;',
      'const instantiated = (<T>(value: T) => value)<number>;',
      '',
    ].join('\n'));

    expect(store.functions.map((fn) => fn.name)).toEqual([
      'parenthesized',
      'cast',
      'asserted',
      'instantiated',
    ]);
  });

  // Regression for D3: the line-based scan that rules use today loses every
  // parameter after the first line break in the signature.
  it('counts parameters identically for single-line and multi-line signatures', async () => {
    const singleLine = await extract(`function build(a: string, b: number, c: boolean): void {}\n`);
    const multiLine = await extract(
      `function build(\n  a: string,\n  b: number,\n  c: boolean,\n): void {}\n`,
    );

    expect(singleLine.functions[0]?.paramCount).toBe(3);
    expect(multiLine.functions[0]?.paramCount).toBe(3);
  });

  // A declaration with no body still declares behavior, and an interface is
  // where a domain writes its contract surface. It belongs to no class, so it
  // stays unowned and out of the methodCount a class body reports.
  it('records an interface method signature as an unowned method', async () => {
    const store = await extract(`interface Api {\n  handle(id: string, retries: number): void;\n}\n`);

    expect(store.functions).toMatchObject([
      { name: 'handle', owner: null, kind: 'method', paramCount: 2 },
    ]);
  });

  it('returns an empty table for a file without functions', async () => {
    const store = await extract(`export const NAME = 'par-lint';\n`);

    expect(store.functions).toEqual([]);
  });

  // A closure runs on behalf of the function that declares it, so a rule that
  // counts per method needs the way back from the closure to that method.
  it('links a nested function to the function that contains it', async () => {
    const store = await extract(
      `class Svc {\n  process(): void {\n    this.items.forEach(() => this.total++);\n  }\n}\n`,
    );

    const method = store.functions.find((fn) => fn.name === 'process');
    const lambda = store.functions.find((fn) => fn.kind === 'lambda');

    expect(method).toMatchObject({ parentId: null });
    expect(lambda).toMatchObject({ parentId: method!.id });
  });
});

describe('facts/extract-typescript params', () => {
  afterEach(async () => {
    clearAstCache();
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it('records name, opaque type text and position for each parameter', async () => {
    const store = await extract(`function send(to: string, payload: Envelope): void {}\n`);

    expect(store.params).toEqual([
      { functionId: 'f0', name: 'to', typeText: 'string', isPrimitive: true, position: 0, assignedTo: [] },
      { functionId: 'f0', name: 'payload', typeText: 'Envelope', isPrimitive: false, position: 1, assignedTo: [] },
    ]);
  });

  // A parameter the constructor keeps is what makes a member a collaborator
  // handed to the class from outside. A rule left to correlate names calls a
  // member the class built for itself a collaborator whenever some parameter
  // happens to repeat its name.
  it('records the member a parameter declared as a property fills', async () => {
    const store = await extract(`class A {\n  constructor(private svc: Svc, readonly log: Log, plain: P) {}\n}\n`);

    expect(store.params).toMatchObject([
      { name: 'svc', assignedTo: ['svc'] },
      { name: 'log', assignedTo: ['log'] },
      { name: 'plain', assignedTo: [] },
    ]);
  });

  it('records the member an assignment stores the parameter into, under any name', async () => {
    const store = await extract(`class A {\n  private svc: Svc;\n  constructor(service: Svc) {\n    this.svc = service;\n  }\n}\n`);

    expect(store.params).toMatchObject([{ name: 'service', assignedTo: ['svc'] }]);
  });

  // One collaborator may be kept under two names, and keeping only the last of
  // them loses the first: the methods reaching through it would read as the
  // class's own state.
  it('records every member a parameter is stored into', async () => {
    const store = await extract(
      `class A {\n  private reader: S;\n  private writer: S;\n  constructor(service: S) {\n    this.reader = service;\n    this.writer = service;\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ name: 'service', assignedTo: ['reader', 'writer'] }]);
  });

  // The signature declaring a member does not stop the body from keeping the
  // same collaborator under a second name. Reading only the first leaves the
  // methods reaching through the other looking like the class's own state.
  it('records a member the body keeps beside the one the signature declares', async () => {
    const store = await extract(
      `class A {\n  private alias: S;\n  constructor(private primary: S) {\n    this.alias = primary;\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ name: 'primary', assignedTo: ['primary', 'alias'] }]);
  });

  // The signature and the body can name the same member, and it is one member
  // either way. Stating it twice would have the parameter fill more of the class
  // than the class has.
  it('states a member once when the signature and the body both fill it', async () => {
    const store = await extract(`class A {\n  constructor(private svc: S) {\n    this.svc = svc;\n  }\n}\n`);

    expect(store.params).toMatchObject([{ name: 'svc', assignedTo: ['svc'] }]);
  });

  // One parameter taken apart hands in several collaborators, and each name in
  // the pattern keeps its own. They all belong to the parameter that binds them.
  it('records every member a taken-apart parameter is stored into', async () => {
    const store = await extract(
      `class A {\n  private reader: S;\n  private writer: S;\n  constructor({ reader, writer }: Deps) {\n    this.reader = reader;\n    this.writer = writer;\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ assignedTo: ['reader', 'writer'] }]);
  });

  // A local takes the name over only where it is in scope. A block further down
  // is somewhere the assignment above never was, so letting it reach backwards
  // costs a collaborator the constructor plainly kept.
  it('keeps an assignment a local in a later block never reached', async () => {
    const store = await extract(
      `class A {\n  private svc: S;\n  constructor(service: S) {\n    this.svc = service;\n    {\n      const service = buildOwn();\n      consume(service);\n    }\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ name: 'service', assignedTo: ['svc'] }]);
  });

  it('drops an assignment written inside the block that takes the name over', async () => {
    const store = await extract(
      `class A {\n  private svc: S;\n  constructor(service: S) {\n    {\n      const service = buildOwn();\n      this.svc = service;\n    }\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ name: 'service', assignedTo: [] }]);
  });

  // A declaration that takes its names apart still takes them over, one by one.
  // Reading the pattern as the single name it is written as puts a name in the
  // set that nothing mentions, and leaves the real ones free to be credited.
  it('drops an assignment a destructured local in the same block took over', async () => {
    const store = await extract(
      `class A {\n  private svc: S;\n  constructor(service: S) {\n    {\n      const { service } = buildOwn();\n      this.svc = service;\n    }\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ name: 'service', assignedTo: [] }]);
  });

  // A computed key is an expression choosing which property to read, not a name
  // the block takes over — the same reason the key of a renamed property is not
  // one. Reading it as a binding costs the parameter it happens to mention.
  it('keeps an assignment a computed key in the same block never took over', async () => {
    const store = await extract(
      `class A {\n  private svc: S;\n  constructor(key: K) {\n    {\n      const { [key]: local } = source;\n      this.svc = key;\n    }\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ name: 'key', assignedTo: ['svc'] }]);
  });

  // The fallback on the right of a default is a value the declaration reaches
  // for, not a name it declares.
  it('keeps an assignment the fallback of a defaulted local never took over', async () => {
    const store = await extract(
      `class A {\n  private svc: S;\n  constructor(service: S) {\n    {\n      const { local = service } = source;\n      this.svc = service;\n    }\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ name: 'service', assignedTo: ['svc'] }]);
  });

  // A function and a class name themselves instead of holding a declarator, and
  // the name is the block's all the same.
  it('drops an assignment a function declared in the same block took over', async () => {
    const store = await extract(
      `class A {\n  private svc: S;\n  constructor(service: S) {\n    {\n      function service() {}\n      this.svc = service;\n    }\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ name: 'service', assignedTo: [] }]);
  });

  // `var` is taken over where it is written just as the block-scoped ones are;
  // that it also reaches beyond the block is a separate matter, and the wider
  // reach is the one this fact declines to model.
  it('drops an assignment a var in the same block took over', async () => {
    const store = await extract(
      `class A {\n  private svc: S;\n  constructor(service: S) {\n    {\n      var service = buildOwn();\n      this.svc = service;\n    }\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ name: 'service', assignedTo: [] }]);
  });

  // A resource declaration takes the name over as plainly as a `const` does. The
  // grammar is what hides it: `using` is written as an assignment carrying the
  // keyword ahead of the binding, so reading only the declaration kinds walks
  // past it and credits the parameter with what the resource was given.
  it('drops an assignment a resource declared in the same block took over', async () => {
    const store = await extract(
      `class A {\n  private svc: S;\n  constructor(service: S) {\n    {\n      using service = buildOwn();\n      this.svc = service;\n    }\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ name: 'service', assignedTo: [] }]);
  });

  // The keyword is the whole difference. Writing to a name the block never
  // declared is the assignment this fact exists to record, so reading every
  // assignment as a declaration would silence the very case being counted.
  it('keeps an assignment a plain write in the same block never took over', async () => {
    const store = await extract(
      `class A {\n  private svc: S;\n  constructor(service: S) {\n    {\n      service = buildOwn();\n      this.svc = service;\n    }\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ name: 'service', assignedTo: ['svc'] }]);
  });

  // Awaiting the disposal declares the same name; the await sits between the
  // statement and the binding, so a reader that stops at the first layer of the
  // statement finds the assignment for `using` and misses this one.
  it('drops an assignment an awaited resource in the same block took over', async () => {
    const store = await extract(
      `class A {\n  private svc: S;\n  async run(service: S) {\n    {\n      await using service = buildOwn();\n      this.svc = service;\n    }\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ name: 'service', assignedTo: [] }]);
  });

  // Nothing holds the await against the keyword. A comment written between them
  // is a child of the await in its own right, ahead of the assignment, so taking
  // the first child as the binding finds the comment and walks past a
  // declaration the block plainly made.
  it('drops an assignment an awaited resource behind a comment took over', async () => {
    const store = await extract(
      `class A {\n  private svc: S;\n  async run(service: S) {\n    {\n      await /* bridge */ using service = buildOwn();\n      this.svc = service;\n    }\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ name: 'service', assignedTo: [] }]);
  });

  // Several resources are declared as one sequence, and the grammar writes the
  // keyword on the first of them alone — every one after it reads exactly like a
  // plain assignment. What makes them declarations is the statement they open,
  // so reading only the one that carries the keyword leaves the rest crediting a
  // local to the parameter it shadows.
  it('drops an assignment a later resource in the same declaration took over', async () => {
    const store = await extract(
      `class A {\n  private svc: S;\n  constructor(service: S) {\n    {\n      using first = buildOwn(), service = buildOwn();\n      this.svc = service;\n    }\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ name: 'service', assignedTo: [] }]);
  });

  it('drops an assignment a later awaited resource in the same declaration took over', async () => {
    const store = await extract(
      `class A {\n  private svc: S;\n  async run(service: S) {\n    {\n      await using first = buildOwn(), service = buildOwn();\n      this.svc = service;\n    }\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ name: 'service', assignedTo: [] }]);
  });

  // The keyword rides on the first declarator alone, so a comment that hides it
  // costs the whole sequence rather than one name: with no declaration found to
  // open the statement, every resource in it reads as a plain assignment again.
  it('drops the assignments every resource behind a comment took over', async () => {
    const store = await extract(
      `class A {\n  private svc: S;\n  private other: S;\n  async run(service: S, first: S) {\n    {\n      await /* bridge */ using first = buildOwn(), service = buildOwn();\n      this.svc = service;\n      this.other = first;\n    }\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([
      { name: 'service', assignedTo: [] },
      { name: 'first', assignedTo: [] },
    ]);
  });

  // A resource declared in the head of a loop belongs to the loop. The grammar
  // writes that head as the same assignment a statement would hold, so reading
  // it as the block's costs the parameter an assignment made after the loop,
  // where the name is plainly the parameter's again.
  it('keeps an assignment a resource scoped to a loop never took over', async () => {
    const store = await extract(
      `class A {\n  private svc: S;\n  constructor(service: S) {\n    for (using service = buildOwn(); cond(); ) {\n      consume(service);\n    }\n    this.svc = service;\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ name: 'service', assignedTo: ['svc'] }]);
  });

  // The declaration takes over the name on its left; what it was handed is a
  // value it reaches for, and reading the whole pair as the binding would take
  // over the name the initializer merely mentions.
  it('keeps an assignment the value a resource was given never took over', async () => {
    const store = await extract(
      `class A {\n  private svc: S;\n  constructor(service: S) {\n    {\n      using local = service;\n      this.svc = service;\n    }\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ name: 'service', assignedTo: ['svc'] }]);
  });

  it('drops an assignment a class declared in the same block took over', async () => {
    const store = await extract(
      `class A {\n  private svc: S;\n  constructor(service: S) {\n    {\n      class service {}\n      this.svc = service;\n    }\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ name: 'service', assignedTo: [] }]);
  });

  // Every spelling of a self-named declaration a block accepts takes the name
  // over the same way. Enumerating only the two plainest ones leaves the rest
  // crediting a local to the parameter it shadows. A namespace is not among them
  // here: TS1235 puts it at the top level of a namespace or module, nowhere else.
  it('drops an assignment any self-named declaration in the same block took over', async () => {
    const declarations = [
      'abstract class service {}',
      'function* service() {}',
      'enum service { Own }',
    ];

    for (const declaration of declarations) {
      const store = await extract(
        `class A {\n  private svc: S;\n  constructor(service: S) {\n    {\n      ${declaration}\n      this.svc = service;\n    }\n  }\n}\n`,
      );

      expect(store.params, declaration).toMatchObject([{ name: 'service', assignedTo: [] }]);
    }
  });

  // A name taken over outside is not taken over inside: a function that writes
  // the name as its own parameter binds it again, and the local it shadowed
  // never reached in here. Carrying the shadow across would cost the closure the
  // collaborator it was plainly handed.
  it('lets a closure parameter rebind a name a surrounding block took over', async () => {
    const store = await extract(
      `class A {\n  private svc: S;\n  constructor(own: S) {\n    {\n      const service = buildOwn();\n      this.run((service: S) => {\n        this.svc = service;\n      });\n    }\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([
      { name: 'own', assignedTo: [] },
      { name: 'service', assignedTo: ['svc'] },
    ]);
  });

  // `??=` keeps the parameter only when the member is empty, so it states no
  // more than an assignment under an `if` does. Both are left unrecorded rather
  // than asserted, which costs a member the class may well have been handed.
  it('leaves a parameter kept only when the member is empty unassigned', async () => {
    const store = await extract(`class A {\n  private svc: S;\n  constructor(service: S) {\n    this.svc ??= service;\n  }\n}\n`);

    expect(store.params).toMatchObject([{ name: 'service', assignedTo: [] }]);
  });

  // A default means the caller may have handed nothing, so the member may hold
  // what the signature built rather than a collaborator from outside. That is
  // what `??=` states too, and it is left unrecorded for the same reason.
  it('leaves a property parameter that falls back to a default unassigned', async () => {
    const store = await extract(`class A {\n  constructor(private svc: S = buildDefault()) {}\n}\n`);

    expect(store.params).toMatchObject([{ name: 'svc', assignedTo: [] }]);
  });

  // The doubt a default raises is the same however the member is filled: an
  // assignment the body writes states no more about the origin than the property
  // modifier does, so neither may credit the caller for what the signature built.
  it('leaves a defaulted parameter the body assigns unassigned', async () => {
    const store = await extract(
      `class A {\n  private svc: S;\n  constructor(service: S = fallback()) {\n    this.svc = service;\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ name: 'service', assignedTo: [] }]);
  });

  it('leaves a defaulted pattern the body assigns unassigned', async () => {
    const store = await extract(
      `class A {\n  private svc: S;\n  constructor({ service }: Deps = fallback()) {\n    this.svc = service;\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ assignedTo: [] }]);
  });

  it('leaves a defaulted property parameter kept under a second name unassigned', async () => {
    const store = await extract(
      `class A {\n  private alias: S;\n  constructor(private service: S = fallback()) {\n    this.alias = service;\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ name: 'service', assignedTo: [] }]);
  });

  // The doubt is the defaulted binding's alone: the names beside it in the same
  // pattern are still handed in, and dropping them would cost real collaborators.
  it('keeps the names beside a defaulted binding in the same pattern', async () => {
    const store = await extract(
      `class A {\n  private a: S;\n  private b: S;\n  constructor({ injected = fallback, other }: Deps) {\n    this.a = injected;\n    this.b = other;\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ assignedTo: ['b'] }]);
  });

  // Taking a signature apart by position raises the same doubt as by name.
  it('keeps the names beside a defaulted binding in an array pattern', async () => {
    const store = await extract(
      `class A {\n  private a: S;\n  private b: S;\n  constructor([injected = fallback, other]: S[]) {\n    this.a = injected;\n    this.b = other;\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ assignedTo: ['b'] }]);
  });

  // A default is a value the signature reaches for, not a name it binds. Reading
  // it as one lets an assignment that mentions the fallback be credited to the
  // parameter, inventing an outside origin for something built right here.
  it('does not read the value a default falls back to as a name the parameter binds', async () => {
    const store = await extract(
      `class A {\n  private svc: S;\n  constructor({ injected = fallback }: Deps) {\n    this.svc = fallback;\n  }\n}\n`,
    );

    expect(store.params).toMatchObject([{ assignedTo: [] }]);
  });

  // The member has to be the class's own. `target.svc = service` fills
  // something the class was handed, and reading it as the class's own member
  // would invent a collaborator out of a write to a stranger.
  it('does not record an assignment to a member of something else', async () => {
    const store = await extract(`class A {\n  constructor(service: S, target: T) {\n    target.svc = service;\n  }\n}\n`);

    expect(store.params).toMatchObject([{ name: 'service', assignedTo: [] }, { name: 'target', assignedTo: [] }]);
  });

  it('leaves a parameter the body never stores unassigned', async () => {
    const store = await extract(`class A {\n  private items: string[] = [];\n  constructor(items: string[]) {\n    this.reset();\n  }\n}\n`);

    expect(store.params).toMatchObject([{ name: 'items', assignedTo: [] }]);
  });

  it('keeps optional and defaulted parameters, with no type text when none is written', async () => {
    const store = await extract(`function draw(shape?: Shape, times = 3) {}\n`);

    expect(store.params).toMatchObject([
      { name: 'shape', typeText: 'Shape', isPrimitive: false, position: 0 },
      { name: 'times', typeText: null, isPrimitive: false, position: 1 },
    ]);
  });

  it('links parameters to the function that declares them', async () => {
    const store = await extract(`function first(a: string) {}\nfunction second(b: number) {}\n`);

    const [firstFn, secondFn] = store.functions;
    expect(store.params.filter((p) => p.functionId === firstFn?.id).map((p) => p.name)).toEqual(['a']);
    expect(store.params.filter((p) => p.functionId === secondFn?.id).map((p) => p.name)).toEqual(['b']);
  });

  it('reads a multi-line signature as fully as a single-line one', async () => {
    const store = await extract(
      `function build(\n  a: string,\n  b: Config,\n): void {}\n`,
    );

    expect(store.params.map((p) => p.name)).toEqual(['a', 'b']);
    expect(store.params.map((p) => p.typeText)).toEqual(['string', 'Config']);
  });
});

const ENTITY = `class Order {
  private total: number = 0;
  readonly customer: Customer;

  add(item: Item): void {}
  clear(): void {}
}
`;

describe('facts/extract-typescript classes and fields', () => {
  afterEach(async () => {
    clearAstCache();
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it('counts the methods and fields a class declares', async () => {
    const store = await extract(ENTITY);

    expect(store.classes).toHaveLength(1);
    expect(store.classes[0]).toMatchObject({
      name: 'Order',
      line: 1,
      methodCount: 2,
      fieldCount: 2,
    });
  });

  it('records each field with its opaque type and line, linked to its class', async () => {
    const store = await extract(ENTITY);

    const classId = store.classes[0]?.id;
    expect(store.fields).toMatchObject([
      { classId, name: 'total', typeText: 'number', line: 2 },
      { classId, name: 'customer', typeText: 'Customer', line: 3 },
    ]);
  });

  // What initialized a field is what tells a rule whether the field was handed
  // to the class or built by it, and the callee is the part a rule reads. It
  // travels as opaque text, like the type does.
  it('records the call a field is initialized with', async () => {
    const store = await extract([
      'class Widget {',
      '  private svc = inject(OrderService);',
      '  readonly count = signal(0);',
      '  private cache = new Map<string, number>();',
      '  label = "none";',
      '}',
      '',
    ].join('\n'));

    expect(store.fields).toMatchObject([
      { name: 'svc', initCall: 'inject' },
      { name: 'count', initCall: 'signal' },
      { name: 'cache', initCall: 'Map' },
      { name: 'label', initCall: null },
    ]);
  });

  // A decorator is how something outside the class reads or fills the field, so
  // it is the part that tells a rule the field is not the class's alone.
  it('records the decorators a field declares', async () => {
    const store = await extract([
      'class Widget {',
      '  @HostBinding("class.active") isActive = false;',
      '  @Input() label?: string;',
      '  plain = 0;',
      '}',
      '',
    ].join('\n'));

    expect(store.fields).toMatchObject([
      { name: 'isActive', decorators: ['HostBinding'] },
      { name: 'label', decorators: ['Input'] },
      { name: 'plain', decorators: [] },
    ]);
  });

  it('reports a class with no fields as empty rather than absent', async () => {
    const store = await extract(`class Gateway {\n  send(): void {}\n}\n`);

    expect(store.classes[0]).toMatchObject({ name: 'Gateway', methodCount: 1, fieldCount: 0 });
    expect(store.fields).toEqual([]);
  });
});

describe('facts/extract-typescript refs', () => {
  afterEach(async () => {
    clearAstCache();
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it('records the implicit receiver as this, so own access is countable', async () => {
    const store = await extract(`class Cart {\n  total(): number {\n    return this.items;\n  }\n}\n`);

    expect(store.refs).toMatchObject([{ root: 'this', prop: 'items', depth: 1, line: 3 }]);
  });

  it('measures how deep an access chain reaches', async () => {
    const store = await extract(`function show(order: Order) {\n  return order.customer.name;\n}\n`);

    expect(store.refs).toMatchObject([{ root: 'order', prop: 'customer', depth: 2 }]);
  });

  // A fluent chain is not a Demeter violation: each call returns a new subject,
  // so depth must not accumulate across it. The access that follows the call is
  // still an access, and dropping it would hide it from every rule.
  it('does not accumulate depth across a call in the chain', async () => {
    const store = await extract(`function find(repo: Repo) {\n  return repo.query().name;\n}\n`);

    expect(store.refs.every((ref) => ref.depth === 1)).toBe(true);
    expect(store.refs).toMatchObject([
      { root: 'repo', prop: 'name', depth: 1 },
      { root: 'repo', prop: 'query', depth: 1 },
    ]);
  });

  // Asking something of a member and reading a member are different acts, and a
  // ref that does not say which it was leaves a rule to guess: handing the
  // question on is delegation, reading a value to decide with is not.
  it('says whether the access was invoked or only read', async () => {
    const store = await extract(`class Facade {\n  run(order: Order) {\n    return this.svc.getAll() && order.status;\n  }\n}\n`);

    expect(store.refs).toMatchObject([
      { root: 'this', prop: 'svc', terminal: 'getAll', isCall: true },
      { root: 'order', prop: 'status', isCall: false },
    ]);
  });

  it('marks the call in a chain without marking what is read off its result', async () => {
    const store = await extract(`function find(repo: Repo) {\n  return repo.query().name;\n}\n`);

    expect(store.refs).toMatchObject([
      { prop: 'name', isCall: false },
      { prop: 'query', isCall: true },
    ]);
  });

  // Passing a method somewhere is not calling it, and a rule that reads the
  // flag as "the question was handed on" would be wrong about the callback.
  it('does not mark a member handed over as an argument', async () => {
    const store = await extract(`class Facade {\n  run() {\n    return schedule(this.svc.getAll);\n  }\n}\n`);

    expect(store.refs).toMatchObject([{ prop: 'svc', terminal: 'getAll', isCall: false }]);
  });

  // Construction asks something of the member as much as a call does, and the
  // grammar names the callee differently there — reading only the call's field
  // leaves `new this.Svc()` looking like a value the method read.
  it('marks a member the source constructs from', async () => {
    const store = await extract(`class Facade {\n  run() {\n    return new this.Svc();\n  }\n}\n`);

    expect(store.refs).toMatchObject([{ root: 'this', prop: 'Svc', isCall: true }]);
  });

  // `prop` names the first hop from the root, so where the chain ends is not
  // recoverable from it. A rule that treats a pipeline differently from a reach
  // through strangers has to be able to see that ending.
  it('carries the property the chain terminates in', async () => {
    const store = await extract(`function run(stream: Stream) {\n  return stream.state.value.pipe();\n}\n`);

    expect(store.refs).toMatchObject([{ root: 'stream', prop: 'state', terminal: 'pipe', depth: 3 }]);
  });

  it('restarts the subject after an index without losing what follows it', async () => {
    const store = await extract(
      `function pick(orders: Order[], index: Index) {\n  return orders[index.value].name;\n}\n`,
    );

    expect(store.refs).toMatchObject([
      { root: 'orders', prop: 'name', depth: 1 },
      { root: 'index', prop: 'value', depth: 1 },
    ]);
  });

  // Construction and await both hand back a value that came from somewhere, so
  // the access on that value stays attributable instead of disappearing.
  it('names the subject a constructed or awaited value came from', async () => {
    const constructed = await extract(`function f(): unknown {\n  return new X().y;\n}\n`);
    const awaited = await extract(`function f(p: Promise<Box>): unknown {\n  return (await p).x;\n}\n`);

    expect(constructed.refs).toMatchObject([{ root: 'X', prop: 'y', depth: 1 }]);
    expect(awaited.refs).toMatchObject([{ root: 'p', prop: 'x', depth: 1 }]);
  });

  // A type assertion changes nothing at runtime, so the three spellings must
  // measure exactly like the bare access they wrap.
  it('reads through the type assertions the way it reads through parentheses', async () => {
    const asWritten = await extract(`function f(value: unknown) {\n  return (value as Box).name;\n}\n`);
    const angled = await extract(`function f(value: unknown) {\n  return (<Box>value).name;\n}\n`);
    const satisfied = await extract(`function f(value: unknown) {\n  return (value satisfies Box).name;\n}\n`);

    for (const store of [asWritten, angled, satisfied]) {
      expect(store.refs).toMatchObject([{ root: 'value', prop: 'name', depth: 1 }]);
    }
  });

  // Parentheses and the non-null assertion are syntax around the same subject,
  // so a chain wrapped in them must measure exactly like the bare chain.
  it('reads through parentheses and non-null assertions', async () => {
    const parenthesized = await extract(
      `function show(order: Order) {\n  return (order.customer).name;\n}\n`,
    );
    const asserted = await extract(`function show(order: Order) {\n  return order!.customer.name;\n}\n`);

    expect(parenthesized.refs).toMatchObject([{ root: 'order', prop: 'customer', depth: 2 }]);
    expect(asserted.refs).toMatchObject([{ root: 'order', prop: 'customer', depth: 2 }]);
  });

  // Applying type arguments writes them after the value, so the subject is the
  // operand on the left. Reading the wrong side would silently stop the chain at
  // the instantiation and report a shallower access than the source performs.
  it('reads past a type instantiation to the value it applies to', async () => {
    const store = await extract(
      `function read(service: Service) {\n  return (service.make<string>).value;\n}\n`,
    );

    expect(store.refs).toMatchObject([
      { root: 'service', prop: 'make', terminal: 'value', depth: 2 },
    ]);
  });

  it('attributes each ref to the function that contains it', async () => {
    const store = await extract(
      `function outer(a: A) {\n  return a.x;\n}\nfunction other(b: B) {\n  return b.y;\n}\n`,
    );

    const byFunction = store.functions.map((fn) => ({
      name: fn.name,
      roots: store.refs.filter((ref) => ref.functionId === fn.id).map((ref) => ref.root),
    }));
    expect(byFunction).toEqual([
      { name: 'outer', roots: ['a'] },
      { name: 'other', roots: ['b'] },
    ]);
  });

  // The function an access sits in does not say which class it belongs to: a
  // field initializer holds an arrow no class owns, and a same-named field in a
  // second class would be indistinguishable from the first one's.
  it('attributes each ref to the class whose body contains it', async () => {
    const store = await extract(
      `class First {\n  temp: string;\n\n  process() {\n    this.temp = "done";\n  }\n}\n\nclass Second {\n  temp = "other";\n  readTemp = () => this.temp;\n}\n`,
    );

    expect(store.refs.map((ref) => ({ prop: ref.prop, classId: ref.classId }))).toEqual([
      { prop: 'temp', classId: 'c0' },
      { prop: 'temp', classId: 'c1' },
    ]);
  });

  // A class handed back as a value declares members exactly like a named one,
  // and the boundary it opens is what keeps its accesses from being read as the
  // enclosing class's.
  it('records a class written as an expression', async () => {
    const store = await extract(
      `class Outer {\n  temp: string;\n\n  make() {\n    return class {\n      temp = "other";\n\n      read() {\n        return this.temp;\n      }\n    };\n  }\n}\n`,
    );

    expect(store.classes).toMatchObject([
      { id: 'c0', name: 'Outer' },
      { id: 'c1', name: '(anonymous)', fieldCount: 1, methodCount: 1 },
    ]);
    expect(store.fields).toMatchObject([
      { name: 'temp', classId: 'c0' },
      { name: 'temp', classId: 'c1' },
    ]);
    expect(store.refs).toMatchObject([{ prop: 'temp', classId: 'c1' }]);
  });

  it('leaves an access outside any class without a class', async () => {
    const store = await extract(`function send(p: P) {\n  return p.id;\n}\n`);

    expect(store.refs).toMatchObject([{ prop: 'id', classId: null }]);
  });

  it('still records an access nested inside a call argument', async () => {
    const store = await extract(`function send(p: P) {\n  return emit(p.id);\n}\n`);

    expect(store.refs).toMatchObject([{ root: 'p', prop: 'id', depth: 1 }]);
  });
});

describe('facts/extract-typescript cost', () => {
  afterEach(async () => {
    clearAstCache();
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  // The spec names extraction cost as a rejection criterion for later phases,
  // which is only enforceable if every store carries what it cost to build.
  it('reports what the extraction cost', async () => {
    const store = await extract(`function noop(): void {}\n`);

    expect(store.extract_ms).toBeTypeOf('number');
    expect(store.extract_ms).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(store.extract_ms)).toBe(true);
  });

  it('reports a cost even for a file with no grammar behind it', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'facts-extract-'));
    await writeFile(path.join(dir, 'notes.md'), '# nothing to parse\n', 'utf-8');
    dirs.push(dir);

    const store = await extractTypescriptFacts('notes.md', dir);

    expect(store.functions).toEqual([]);
    expect(store.extract_ms).toBeGreaterThanOrEqual(0);
  });
});
