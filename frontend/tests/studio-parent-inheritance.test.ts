import { expect, it } from 'vitest';
import {
  compileStudioBehavior,
  createBehaviorGlobalState,
  createBehaviorInstanceState,
  runBehavior,
} from '../src/behaviors/language';
import { defaultStudioBehaviorTrialEvent } from '../src/studio/behavior-diagnostics';

const script = (id: string, source: string) => ({ id, source, version: 4 });
const event = defaultStudioBehaviorTrialEvent('movieStarted');
// Lingo Dictionary pp. 115–117. Record the speaker and the instance in a shared log.
const animal = script(
  'Animal',
  `parent
global log as text = ""
property label as text = ""
property legCount as number = 2
property steps as number = 0
function walk() as number
  set log to concat(log, concat("walk", label))
  set steps to steps + legCount
  return steps
end function
function run() as number
  set log to concat(log, concat("animal", label))
  return legCount
end function`,
);
const man = script(
  'Man',
  `parent extends "Animal"
global log as text = ""
function run() as number
  set log to concat(log, concat("man", label))
  return legCount + 1
end function
function stride() as number
  return walk() + ancestor.run()
end function`,
);
const library = [
  animal,
  man,
  script('Child', 'parent extends "Man"'),
  script(
    'Rock',
    `parent
function weight() as number
  return 3
end function`,
  ),
];
const setup = `instance m = new "Man"(label = "1")
instance m2 = new "Man"(label = "2")
instance rock = new "Rock"`;
function compile(source: string, definitions = library) {
  const result = compileStudioBehavior(source, 4, 'movie', definitions);
  if (!result.ok) throw Error(JSON.stringify(result.error));
  return result.program;
}
const movie = (body: string) =>
  compile(`${setup}
on movieStarted
  ${body}
end`);

it('dispatches inherited walk, overridden run and explicit ancestor run in receiver order', () => {
  const program = movie(`call "walk", m
  local msg as text = "run"
  call msg, m
  call msg, [m, rock, m2]
  callAncestor msg, m
  callAncestor "run", [m, rock, m2]
  call "walk", [m2, m2]
  call "missing", [m]
  callAncestor "missing", [m]
  call "missing", []`);
  expect(runBehavior(program, {}, event)).toMatchObject({
    ok: true,
    globals: { log: 'walk1man1man1man2animal1animal1animal2walk2walk2' },
    state: { 'm.steps': 2, 'm2.steps': 4 },
  });
});
it('keeps the original receiver across multiple levels, typed overrides and calls inside inherited methods', () => {
  const program = compile(`instance x = new "Child"(legCount = 4, label = "X")
instance y = new "Man"(label = "Y")
property result as number = 0
on movieStarted
  set result to x.stride() + x.run() + x.ancestor.run() + y.ancestor.run()
  callAncestor "walk", x
end`);
  expect(runBehavior(program, {}, event)).toMatchObject({
    ok: true,
    globals: { log: 'walkXanimalXmanXmanXanimalYwalkX' },
    state: { result: 20, 'x.steps': 8, 'y.steps': 0 },
  });
});
it.each([
  'call "weight", m',
  'callAncestor "stride", m',
  'callAncestor "weight", rock',
  'call "constructor", m',
])('fails for a missing single target and rolls back state for %s', (statement) => {
  const program = movie('call "walk", m\n  ' + statement);
  const state = createBehaviorInstanceState(program);
  const globals = createBehaviorGlobalState(program.globals!);
  expect(runBehavior(program, {}, event, { state, globals })).toMatchObject({
    ok: false,
    error: { code: 'binding', line: 6 },
  });
  expect(globals).toEqual({ log: '' });
  expect(state['m.steps']).toEqual(0);
});
it('evaluates arguments once, keeps the lexical import and checks dynamic argument types', () => {
  const definitions = [
    ...library,
    script('Helper', 'module\nfunction double(n as number) as number\nreturn n * 2\nend function'),
    script(
      'Accumulator',
      `parent extends "Man"
use "Helper" as Calc
function add(n as number) as number
  set steps to steps + Calc.double(n)
  return steps
end function`,
    ),
    script('Leaf', 'parent extends "Accumulator"'),
  ];
  const program = (args: string) =>
    compile(
      `instance a = new "Leaf"
instance b = new "Leaf"
on movieStarted
  call "add", [a,b]${args}
end`,
      definitions,
    );
  expect(runBehavior(program(', a.walk()'), {}, event)).toMatchObject({
    ok: true,
    globals: { log: 'walk' },
    state: { 'a.steps': 6, 'b.steps': 4 },
  });
  for (const args of ['', ', true', ', 2, 3'])
    expect(runBehavior(program(args), {}, event)).toMatchObject({
      ok: false,
      error: { code: 'type' },
    });
});
it('charges dispatches and missing receivers to the handler limits', () => {
  expect(
    runBehavior(movie('repeat 12\ncall "run", [m,m2,m]\nend repeat'), {}, event),
  ).toMatchObject({ ok: false, error: { code: 'limit' } });
  expect(
    runBehavior(movie('repeat 32\ncall "missing", [m,m2,m]\nend repeat'), {}, event),
  ).toMatchObject({ ok: false, error: { code: 'limit' } });
});
it('retains the actual defining source line on failure inside an inherited method', () => {
  const program = compile('instance child = new "B"\non movieStarted\ncall "bad", child\nend', [
    script('A', 'parent\nfunction bad() as number\nreturn 1 % 0\nend function'),
    script('B', 'parent extends "A"'),
  ]);
  expect(runBehavior(program, {}, event)).toMatchObject({
    ok: false,
    error: { line: 3, message: expect.stringContaining('script "A" at 3:') },
  });
});
it('rejects invalid bases, conflicting declarations, cycles, and incompatible overrides', () => {
  for (const declaration of [
    'parent extends "unknown"',
    'parent extends "B"',
    'parent extends "Lib"',
    'parent extends "Man"\nproperty steps as number = 0',
    'parent extends "Man"\nglobal log as text = "not blank"',
    'parent extends "Man"\nfunction run(n as number) as number\nreturn n\nend function',
    'parent extends "Man"\nfunction walk() as boolean\nreturn false\nend function',
  ]) {
    expect(
      compileStudioBehavior(declaration, 4, 'parent', [
        ...library,
        script('B', 'parent extends "B"'),
        script('Lib', 'module\nfunction ok() as number\nreturn 1\nend function'),
      ]),
      declaration,
    ).toMatchObject({ ok: false });
  }
});
it('allows a deliberate local next to a linked global without changing the shared value', () => {
  const program = movie(`local log as text = ""
  set log to "local"
  set result to log
  call "walk", m
  put result
  showGlobals`);
  expect(runBehavior(program, {}, event)).toMatchObject({
    ok: true,
    globals: { log: 'walk1' },
    output: [{ text: 'local' }, { text: 'log = walk1' }],
  });
  const child =
    'parent extends "Man"\nfunction updateLog() as number\n  set log to "missing"\n  return 1\nend function';
  expect(compileStudioBehavior(child, 4, 'parent', library)).toMatchObject({
    ok: false,
    error: { code: 'context', line: 3 },
  });
});
it('requires explicit global scope and limits the union across linked sources', () => {
  for (const source of [
    setup + '\non movieStarted\nset log to "not declared"\nend',
    setup + '\nglobal log as number = 1\non movieStarted\nend',
    setup + '\non movieStarted\ncall "walk", bad\nend',
    'global x as number = 1\nproperty x as number = 1\non movieStarted\nend',
    'global x as number = 1\nfunction readX() as number\nreturn x\nend function\non movieStarted\nend',
    'global x as number = 1\non movieStarted\nlocal x as number = 2\nend',
    setup +
      '\n' +
      Array.from({ length: 16 }, (_, i) => 'global a' + i + ' as number = 0').join('\n') +
      '\non movieStarted\nend',
  ])
    expect(compileStudioBehavior(source, 4, 'movie', library), source).toMatchObject({ ok: false });
});
it('validates provided globals and restores type-safe defaults before completing a reentrant assignment', () => {
  const program = compile(
    `instance helper = new "Reset"
global points as number = 5
global flags as map of boolean = {}
on movieStarted
  set points to helper.restart()
end`,
    [
      script(
        'Reset',
        `parent
function restart() as number
  clearGlobals
  return 10
end function`,
      ),
    ],
  );
  const globals = { points: 8, flags: { active: true } };
  expect(runBehavior(program, {}, event, { globals })).toMatchObject({
    ok: true,
    globals: { points: 10, flags: {} },
  });
  expect(globals).toEqual({ points: 8, flags: { active: true } });
  expect(runBehavior(program, {}, event, { globals: { points: true, flags: {} } })).toMatchObject({
    ok: false,
    error: { code: 'binding' },
  });
  expect(runBehavior(program, {}, event, { globalDeclarations: [] })).toMatchObject({
    ok: false,
    error: { code: 'binding' },
  });
});
