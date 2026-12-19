import { expect, it } from 'vitest';
import {
  compileStudioBehavior,
  createBehaviorInstanceState,
  runBehavior,
} from '../src/behaviors/language';
import {
  rewriteStudioScriptReferences,
  studioScriptClosure,
  studioScriptKind,
  studioScriptReferences,
} from '../src/behaviors/studio-scripts';
import {
  defaultStudioBehaviorTrialEvent,
  evaluateStudioBehaviorTrial,
} from '../src/studio/behavior-diagnostics';

const script = (id: string, source: string) => ({ id, source, version: 4, name: id });
const helpers = [
  script(
    'double',
    `module
function score(n as number) as number
  return n * 2
end function`,
  ),
  script(
    'library',
    `module
use "double" as Base
function score(n as number) as number
  local m as number = Base.score(n)
  return m + 1
end function`,
  ),
  script(
    'counter',
    `parent
use "library" as MathLib
property total as number = 0
function value() as number
  return total
end function
function bump(n as number) as number
  set total to MathLib.score(total + n)
  return value()
end function`,
  ),
];

const movie = script(
  'main',
  `use "library" as MathLib
instance left = new "counter"(total = 5)
instance right = new "counter"
property answer as number = 0
on movieStarted
  set answer to MathLib.score(left.bump(1)) + right.bump(2)
end`,
);
const event = defaultStudioBehaviorTrialEvent('movieStarted');

it('links a diamond once, keeps slot IDs local and isolates each parent and attachment', () => {
  const compiled = compileStudioBehavior(movie.source, 4, 'movie', helpers);
  if (!compiled.ok) throw Error(compiled.error.message);
  const { program } = compiled;
  expect(program.dependencies).toEqual(['library', 'double', 'counter']);
  expect(program.imports![0].program).toBe(program.imports![1].program.imports![0].program);
  const initial = createBehaviorInstanceState(program);
  const first = runBehavior(program, {}, event, { state: initial });
  if (!first.ok) throw Error(first.error.message);
  expect(first.state).toEqual({ 'left.total': 13, 'right.total': 5, answer: 32 });
  expect(runBehavior(program, {}, event, { state: first.state })).toMatchObject({
    state: { 'left.total': 29, 'right.total': 15, answer: 74 },
  });
  expect(runBehavior(program, {}, event)).toEqual(first);
  expect(initial).toEqual({ 'left.total': 5, 'right.total': 0, answer: 0 });
  expect(
    evaluateStudioBehaviorTrial({ source: movie, definitions: helpers, scope: 'movie', event }),
  ).toMatchObject({ ok: true, properties: first.state });
  expect(
    evaluateStudioBehaviorTrial({
      source: script(
        'scene',
        'use "library" as L\nproperty n as number = 0\non sceneEntered\nset n to L.score(10)\nend',
      ),
      definitions: helpers,
      scope: 'scene',
      event: defaultStudioBehaviorTrialEvent('sceneEntered'),
    }),
  ).toMatchObject({ ok: true, properties: { n: 21 } });
});

it('stages parent collections and reports nested failure at the call without leaking writes', () => {
  const counter = script(
    'bag',
    `parent
property items as list of number = []
function addItem(n as number) as number
  set items to append(items, n)
  return count(items) % n
end function`,
  );
  const root = `instance bag = new "bag"
on movieStarted
  local ok as number = bag.addItem(2)
  local bad as number = bag.addItem(0)
end`;
  const compiled = compileStudioBehavior(root, 4, 'movie', [counter]);
  if (!compiled.ok) throw Error(compiled.error.message);
  const state = createBehaviorInstanceState(compiled.program);
  const result = runBehavior(compiled.program, {}, event, { state });
  expect(result).toMatchObject({
    ok: false,
    error: { line: 4, message: expect.stringMatching(/bag.addItem.*bag.*5:.*zero/i) },
  });
  expect(state).toEqual({ 'bag.items': [] });
});

it('detects missing, nested, circular and wrong-kind imports at the relevant declaration', () => {
  const cyc = script(
    'double',
    helpers[0].source.replace('module', 'module\nuse "library" as Recursive'),
  );
  for (const [defs, message] of [
    [helpers.slice(1), /library.*missing.*double/i],
    [[cyc, ...helpers.slice(1)], /circular.*library/i],
    [
      [
        script(
          'library',
          helpers[2].source.replace('use "library" as MathLib', 'use "double" as MathLib'),
        ),
        helpers[0],
      ],
      /expected a module/i,
    ],
  ] as const) {
    expect(compileStudioBehavior(movie.source, 4, 'movie', defs)).toMatchObject({
      ok: false,
      error: { line: 1, message: expect.stringMatching(message) },
    });
  }
  expect(compileStudioBehavior(helpers[0].source, 4, 'movie')).toMatchObject({
    ok: false,
    error: { code: 'context' },
  });
  expect(compileStudioBehavior(helpers[0].source, 4, 'module')).toMatchObject({
    ok: true,
    program: { scriptKind: 'module' },
  });
  expect(compileStudioBehavior(helpers[0].source, 4, 'parent')).toMatchObject({ ok: false });
  expect(compileStudioBehavior(movie.source, 4, 'module', helpers)).toMatchObject({ ok: false });
});

it('enforces typed boundaries, alias uniqueness, private parent state and purity', () => {
  for (const source of [
    'module\nproperty x as number = 1\nfunction f() as number\nreturn 1\nend function',
    'parent\non movieStarted\nend',
    'module\ninstance c = new "counter"\nfunction f() as number\nreturn c.bump(1)\nend function',
    'parent\nfunction f() as number\nreturn event.tick\nend function',
    movie.source.replace('instance left', 'instance MathLib'),
    movie.source.replace('as MathLib', 'as answer'),
    movie.source.replace('total = 5', 'total = "5"'),
    movie.source.replace('total = 5', 'total = 1, total = 3'),
    movie.source.replace('total = 5', 'unknown = 3'),
    movie.source.replace('left.bump(1)', 'left.bump("one")'),
    movie.source.replace('left.bump(1)', 'left.unknown(1)'),
    movie.source.replace('left.bump(1)', 'left.total'),
    movie.source.replace('set answer', 'set left.total'),
    movie.source.replace('set answer', 'set right.total'),
    movie.source.replace(
      'property answer',
      'function f() as number\nreturn left.bump(1)\nend function\nproperty answer',
    ),
  ])
    expect(compileStudioBehavior(source, 4, undefined, helpers).ok, source).toBe(false);
});

it('uses one call and instance property budget across imports', () => {
  const nested = compileStudioBehavior(
    movie.source
      .replace('  set answer to', '  repeat 10\n  set answer to')
      .replace('\nend', '\nend repeat\nend'),
    4,
    'movie',
    helpers,
  );
  if (!nested.ok) throw Error(nested.error.message);
  expect(runBehavior(nested.program, {}, event)).toMatchObject({
    ok: false,
    error: { code: 'limit' },
  });
  const declarations = Array.from(
    { length: 16 },
    (_, i) => 'instance item' + i + ' = new "counter"',
  ).join('\n');
  expect(
    compileStudioBehavior(
      declarations + '\nproperty extra as number = 0\non movieStarted\nend',
      4,
      'movie',
      helpers,
    ),
  ).toMatchObject({ ok: false, error: { code: 'limit' } });
});

it('indexes declarations in mixed-line-ending drafts and rewrites only their quoted IDs', () => {
  const source =
    '# use "base" as no\r\n  use "b\\u0061se" as M # "base"\rinstance c = new "base"(title = "base")\n???\non movieStarted\nend';
  expect(studioScriptReferences(source).map(({ alias, id, kind }) => [alias, id, kind])).toEqual([
    ['M', 'base', 'module'],
    ['c', 'base', 'parent'],
  ]);
  expect(rewriteStudioScriptReferences(source, new Map([['base', 'new"ID']]))).toBe(
    '# use "base" as no\r\n  use "new\\"ID" as M # "base"\rinstance c = new "new\\"ID"(title = "base")\n???\non movieStarted\nend',
  );
  expect(studioScriptKind('# test\r\n parent # x')).toBe('parent');
  expect(studioScriptClosure([movie, ...helpers.slice(1)], ['main'])).toEqual(
    new Set(['main', 'library', 'counter', 'double']),
  );
});
