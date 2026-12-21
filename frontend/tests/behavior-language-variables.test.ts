import { expect, it } from 'vitest';
import { compileBehavior, compileStudioBehavior, runBehavior } from '../src/behaviors/language';
import { STUDIO_OUTPUT_LIMITS } from '../src/behaviors/language-contract';
import { behaviorCompletions, highlightBehaviorSource } from '../src/behaviors/source-tools';

const start = {
  kind: 'movieStarted',
  frame: 0,
  tick: 0,
  arrivalOrdinal: 1,
  sceneId: 'intro',
} as const;
function compile(source: string, imports: Parameters<typeof compileStudioBehavior>[3] = []) {
  const result = compileStudioBehavior(source, 4, undefined, imports);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.program;
}
const messages = (...texts: string[]) => texts.map((text) => ({ text }));

it.each(['set vowels to', 'set vowels =', 'vowels ='])(
  'infers a local from %s and keeps its type on later writes',
  (form) => {
    const script = (value: string) => `on startMovie
  ${form} "aeiou"
  set vowels to ${value}
  put vowels
end`;
    expect(runBehavior(compile(script('concat(vowels, "y")')), {}, start)).toMatchObject({
      ok: true,
      output: messages('aeiouy'),
    });
    expect(compileStudioBehavior(script('7'), 4)).toMatchObject({
      ok: false,
      error: { code: 'type', line: 3 },
    });
  },
);

it('allows an inferred function local and a list whose next write determines the item type', () => {
  const program = compile(`function visits(n as number) as number
  set result to n + 2
  return result
end function
on startMovie
  set route to []
  append route, #north
  set n to 5
  set n to visits(n)
  put route[1]
  put n
end`);
  expect(runBehavior(program, {}, start)).toMatchObject({
    ok: true,
    output: messages('#north', '7'),
  });
});

it('prefers control commands over implicit local assignments', () => {
  const program = compile(`on startMovie
  set timeout to 100 ms
  set editShortCutsEnabled to true
  set itemDelimiter to "|"
  showLocals
end`);
  const result = runBehavior(program, {}, start);
  expect(result).toMatchObject({ ok: true });
  if (!result.ok) throw Error(result.error.message);
  expect(result.output ?? []).toEqual([]);
  expect(result.actions).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: 'setTimeout', periodMs: 100 }),
      expect.objectContaining({ kind: 'setEditShortCutsEnabled', enabled: true }),
    ]),
  );
});

it('prevents out-of-scope reads and writes to parameters and event fields', () => {
  for (const body of [
    'set timeout to 100',
    'set event.frame to 2',
    'set label to "test"',
    'if true then\n    set hidden to 2\n  end if\n  put hidden',
  ])
    expect(
      compileStudioBehavior('parameter label as text\non startMovie\n  ' + body + '\nend', 4).ok,
    ).toBe(false);
});

it('keeps forbidden movie writes out of ordinary functions', () => {
  for (const name of [
    'counted',
    'label',
    'timeout',
    'mouseDownScript',
    'fieldFocus',
    'itemDelimiter',
    'editShortCutsEnabled',
  ])
    expect(
      compileStudioBehavior(
        `parameter label as text
global counted as number = 1
function inspectSet() as number
  set ${name} to 1
  return 7
end function
on startMovie
  put inspectSet()
end`,
        4,
      ),
    ).toMatchObject({ ok: false, error: { code: 'context', line: 4 } });
});

it('requires a prior declaration for set in older language versions', () => {
  for (const version of [1, 2, 3])
    expect(compileBehavior('on connectionAdded\n  set vowels to "aeiou"\nend', version).ok).toBe(
      false,
    );
});

it('displays the current function arguments and visible locals in declaration order, then movie globals', () => {
  const program = compile(`global score as number = 5
function points(visit as number) as number
  local answer as number = visit * 5
  showLocals
  return answer
end function
on startMovie
  local total as number = points(3)
  showLocals
  showGlobals
end`);
  expect(runBehavior(program, {}, start)).toEqual({
    ok: true,
    actions: [],
    globals: { score: 5 },
    output: [
      { text: 'visit = 3', functionName: 'points', line: 4, column: 3 },
      { text: 'answer = 15', functionName: 'points', line: 4, column: 3 },
      { text: 'total = 15', line: 9, column: 3 },
      { text: 'score = 5', line: 10, column: 3 },
    ],
  });
});

it('observes nested lexical scopes without stale slots, event fields, parameters or instance properties', () => {
  const program = compile(`parameter label as text
property score as number = 9
on startMovie
  showLocals
  showGlobals
  name = label
  if true then
    count = score
    showLocals
  end if
  name = "next"
  showLocals
  final = event.frame
end`);
  expect(runBehavior(program, { label: 'Johan' }, start)).toMatchObject({
    ok: true,
    output: messages('name = Johan', 'count = 9', 'name = next'),
  });
  const empty = runBehavior(compile('on startMovie\n  showGlobals\n  showLocals\nend'), {}, start);
  expect(empty).toEqual({ ok: true, actions: [] });
});

it('reads staged globals across the movie, including imported values and clearGlobals', () => {
  const program = compile(`global shared as symbol = #Init
on startMovie
  shared = #Now
  showGlobals
  clearGlobals
  showGlobals
end`);
  const other = compile('global extra as text = "other"\non startMovie\n  showGlobals\nend');
  const globalDeclarations = [...other.globals!, ...program.globals!];
  const globals = { extra: 'live', shared: 'Prior' };
  const result = runBehavior(program, {}, start, { globals, globalDeclarations });
  expect(result).toMatchObject({
    ok: true,
    globals: { extra: 'other', shared: 'Init' },
    output: messages('extra = live', 'shared = #Now', 'extra = other', 'shared = #Init'),
  });
  expect(globals).toEqual({ extra: 'live', shared: 'Prior' });
});

it('preserves imported source locations and uses the active log and precision for dynamic values', () => {
  const shared = {
    id: 'measure',
    version: 4,
    source: `module
function inspect(data as propList) as number
  current = data.value
  missing = data.getaProp(#none)
  showLocals
  showGlobals
  return 7
end function`,
  };
  const program = compile(
    `use "measure" as tools
global label as text = "ready"
on startMovie
  the traceLogFile = "Run.txt"
  the floatPrecision = 2
  put tools.inspect([#value:1.0])
end`,
    [shared],
  );
  const result = runBehavior(program, {}, start);
  const origin = {
    sourceId: 'measure',
    functionName: 'inspect',
    logFile: 'Run.txt',
    line: 5,
    column: 3,
  };
  expect(result).toMatchObject({
    ok: true,
    output: [
      { ...origin, text: 'data = [#value:1.00]' },
      { ...origin, text: 'current = 1.00' },
      { ...origin, text: 'missing = VOID' },
      { ...origin, line: 6, text: 'label = ready' },
      { text: '7', logFile: 'Run.txt', line: 6, column: 3 },
    ],
  });
});

it('shares output limits with put, preserves statement tracing and discards all output on failure', () => {
  const many = Array.from(
    { length: STUDIO_OUTPUT_LIMITS.entries + 1 },
    (_, i) => '  n' + i + ' = ' + i,
  ).join('\n');
  const program = compile(`on startMovie
  put "start"
${many}
  the trace = TRUE
  showLocals
end`);
  const result = runBehavior(program, {}, start);
  if (!result.ok) throw new Error(result.error.message);
  expect(result.outputTruncated).toBe(true);
  expect(result.output?.filter((row) => !row.category)).toHaveLength(STUDIO_OUTPUT_LIMITS.entries);
  expect(result.output?.[1]).toMatchObject({ category: 'statement', text: 'showLocals' });
  const last = STUDIO_OUTPUT_LIMITS.entries - 2;
  expect(result.output?.at(-1)?.text).toBe(`n${last} = ${last}`);
  const failure = runBehavior(
    compile(`global score as number = 2
on startMovie
  score = 9
  showGlobals
  n = score
  showLocals
  put getAt([1],2)
end`),
    {},
    start,
  );
  expect(failure.ok).toBe(false);
  expect(failure).not.toHaveProperty('output');
  expect(failure).not.toHaveProperty('globals');
});

it('recovers the in-scope variables and their types on a resumed handler', () => {
  const program = compile(`parameter target as text
on frameEntered
  row = [#name:#Johan]
  if true then
    tag = row.name
    play marker target
    showLocals
  end if
  showLocals
end`);
  const bindings = { target: crypto.randomUUID() };
  const event = { ...start, kind: 'frameEntered' } as const;
  const first = runBehavior(program, bindings, event);
  if (!first.ok || !first.continuation) throw new Error('Expected to resume the handler.');
  const continuation = JSON.parse(JSON.stringify(first.continuation));
  const result = runBehavior(program, bindings, event, { continuation });
  expect(result).toMatchObject({
    ok: true,
    output: messages('row = [#name:#Johan]', 'tag = #Johan', 'row = [#name:#Johan]'),
  });
});

it('completes and highlights commands in Studio handlers and functions without reserving variable names', () => {
  for (const head of ['on startMovie', 'function inspect() as number']) {
    const source = head + '\n  show';
    expect(
      behaviorCompletions(source, 4, source.length)
        .map((x) => x.label)
        .sort(),
    ).toEqual(['showGlobals', 'showLocals']);
    for (const name of ['showGlobals', 'showLocals']) {
      expect(highlightBehaviorSource(head + '\n  ' + name + ' # comment', 4)[1]).toContainEqual({
        kind: 'keyword',
        text: name,
      });
      expect(highlightBehaviorSource(head + '\n  ' + name + ' = 9', 4)[1]).toContainEqual({
        kind: 'word',
        text: name,
      });
    }
  }
  const names = compile('on startMovie\n  showGlobals = 9\n  put showGlobals\nend');
  expect(runBehavior(names, {}, start)).toMatchObject({ ok: true, output: messages('9') });
  for (const command of ['showLocals(1)', 'showGlobals 2', 'put showGlobals()'])
    expect(compileStudioBehavior('on startMovie\n  ' + command + '\nend', 4).ok).toBe(false);
  for (const version of [1, 2, 3]) {
    const source = 'on connectionAdded\n  show';
    expect(behaviorCompletions(source, version, source.length)).toEqual([]);
    expect(compileBehavior(source + 'Globals\nend', version).ok).toBe(false);
  }
});
