import { expect, it, vi } from 'vitest';
import type { BehaviorDebugFrame, BehaviorDebugHook } from '../src/behaviors/debug-types';
import {
  compileStudioBehavior,
  runBehavior,
  studioDebugEventFields,
} from '../src/behaviors/language';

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

function record() {
  const stops: BehaviorDebugFrame[][] = [];
  const onDebugStatement: BehaviorDebugHook = (position, inspect) => {
    const stack = inspect();
    const { depth, ...where } = position;
    expect(stack).toHaveLength(depth + 1);
    expect(stack[0]).toMatchObject(where);
    stops.push(stack);
  };
  return { stops, onDebugStatement };
}

const math = {
  id: 'measure',
  version: 4,
  source: `module
function twice(n as number) as number
  set result to n * 2
  return result
end function`,
};

it('shows script-visible event fields and preserves the payload type', () => {
  const fields = studioDebugEventFields({
    ...start,
    kind: 'spriteMessage',
    spriteId: 'target',
    spanId: 'target-span',
    senderSpriteId: 'starter',
    senderBindingId: 'send',
    message: 'lap',
    args: [
      { type: 'decimal', value: 7 },
      { type: 'text', value: 'Liv' },
    ],
  });
  expect(fields).toEqual(
    expect.arrayContaining([
      { name: 'bodyId', type: 'text', value: '' },
      { name: 'decimalValue', type: 'decimal', value: '7' },
      { name: 'argumentCount', type: 'number', value: '2' },
      { name: 'payloadType', type: 'text', value: 'decimal' },
    ]),
  );
  expect(fields.map(({ name }) => name)).not.toContain('numberValue');
});

it('stops before statements and preserves caller scope through imported calls', () => {
  const program = compile(
    `use "measure" as Calc
parameter label as text
global score as number = 5
property visits as number = 0
function points(laps as number) as number
  set n to laps + 1
  return Calc.twice(n)
end function
on startMovie
  set visits to visits + 1
  set score to score + visits
  set total to points(score)
  put total
end`,
    [math],
  );
  const { stops, onDebugStatement } = record();
  const result = runBehavior(program, { label: 'Liv' }, start, { onDebugStatement });
  expect(result).toEqual(runBehavior(program, { label: 'Liv' }, start));
  expect(result).toMatchObject({ ok: true, output: [{ text: '14' }] });
  expect(stops.map(([frame]) => frame.line)).toEqual([10, 11, 12, 6, 7, 3, 4, 13]);
  expect(stops[5][0].locals).toEqual([{ name: 'n', type: 'number', value: '7' }]);
  expect(stops[6]).toMatchObject([
    {
      sourceId: 'measure',
      line: 4,
      column: 3,
      functionName: 'twice',
      locals: [
        { name: 'n', value: '7' },
        { name: 'result', value: '14' },
      ],
      parameters: [],
      properties: [],
    },
    {
      line: 7,
      functionName: 'points',
      locals: [
        { name: 'laps', value: '6' },
        { name: 'n', value: '7' },
      ],
      parameters: [],
      properties: [],
    },
    {
      line: 12,
      locals: [],
      globals: [{ name: 'score', value: '6' }],
      parameters: [{ name: 'label', value: 'Liv' }],
      properties: [{ name: 'visits', value: '1' }],
    },
  ]);
  expect(stops[6][1].sourceId).toBeUndefined();
  expect(stops[7][0].locals).toEqual([{ name: 'total', type: 'number', value: '14' }]);
});

it('traces just the chosen case and visits a one-line statement once, with branch locals in scope', () => {
  const program = compile(`on startMovie
  code = 124
  case code of
    123: put "left"
    124:
      inside = 2
      if inside = 1 then put "miss" else put inside
    otherwise: put "fallback"
  end case
  if code = 123 then
    put "no"
  else if code = 124 then
    put "right"
  end if
end`);
  const { stops, onDebugStatement } = record();
  const result = runBehavior(program, {}, start, {
    onDebugStatement,
    traceSettings: { trace: true, traceLoad: 0, traceLogFile: '' },
  });
  if (!result.ok) throw Error(result.error.message);
  expect(stops.map(([frame]) => frame.line)).toEqual([2, 3, 6, 7, 10, 12, 13]);
  expect(stops[3][0].locals.map(({ name }) => name)).toEqual(['code', 'inside']);
  expect(stops[5][0].locals.map(({ name }) => name)).toEqual(['code']);
  expect(result.output?.map((row) => row.line)).toEqual([2, 3, 6, 7, 7, 10, 12, 13, 13]);
});

it('stops once per inline loop condition, with the current iterator visible through exit', () => {
  const program = compile(`on startMovie
  repeat with i = 1 to 5
    if i = 1 then next repeat
    if i = 2 then exit repeat
  end repeat
  put i
end`);
  const { stops, onDebugStatement } = record();
  const result = runBehavior(program, {}, start, {
    onDebugStatement,
    traceSettings: { trace: true, traceLoad: 0, traceLogFile: '' },
  });
  if (!result.ok) throw Error(result.error.message);
  expect(
    stops.map(([frame]) => [frame.line, frame.locals.find((x) => x.name === 'i')?.value]),
  ).toEqual([
    [2, undefined],
    [3, '1'],
    [3, '2'],
    [4, '2'],
    [6, '2'],
  ]);
  expect(result.output?.map((row) => row.line)).toEqual([2, 3, 3, 4, 6, 6]);
});

it('does not expose stale block or loop values and never samples precision for inspection', () => {
  const program = compile(`on startMovie
  set route to []
  append route, #Bay
  repeat 2
    set row to [#lengthKm:3.5]
    set distance to row.lengthKm
    set missing to row.getaProp(#none)
    if true then
      set place to #Pier
      put place
    end if
    put route
  end repeat
  put route
end`);
  const { stops, onDebugStatement } = record();
  const onReadFloatPrecision = vi.fn();
  const result = runBehavior(program, {}, start, {
    floatPrecision: 2,
    onReadFloatPrecision,
    onDebugStatement,
  });
  expect(result).toEqual(runBehavior(program, {}, start, { floatPrecision: 2 }));
  expect(onReadFloatPrecision).not.toHaveBeenCalled();
  const route = { name: 'route', type: 'list of symbol', value: '[#Bay]' };
  expect(stops.filter(([f]) => f.line === 5).map(([f]) => f.locals)).toEqual([[route], [route]]);
  const locals = [
    route,
    { name: 'row', type: 'propList', value: '[#lengthKm:3.50]' },
    { name: 'distance', type: 'decimal', value: '3.50' },
    { name: 'missing', type: 'void', value: 'VOID' },
  ];
  expect(stops.find(([f]) => f.line === 10)?.[0].locals).toEqual([
    ...locals,
    { name: 'place', type: 'symbol', value: '#Pier' },
  ]);
  expect(stops.find(([f]) => f.line === 12)?.[0].locals).toEqual(locals);
  expect(stops.at(-1)?.[0].locals).toEqual([route]);
});

it('resolves inherited properties on the receiver without a fake callback frame', () => {
  const program = compile(
    `instance actor = new "Child"
on startMovie
  call "startMovie", actor
end`,
    [
      {
        id: 'Base',
        version: 4,
        source: `parent
property count as number = 4
function startMovie() as number
  set count to count + 1
  return count
end function`,
      },
      { id: 'Child', version: 4, source: 'parent extends "Base"' },
    ],
  );
  const explicit = record();
  expect(
    runBehavior(program, {}, start, { onDebugStatement: explicit.onDebugStatement }),
  ).toMatchObject({ ok: true, state: { 'actor.count': 5 } });
  const inherited = {
    sourceId: 'Base',
    functionName: 'startMovie',
    line: 5,
    properties: [{ name: 'count', type: 'number', value: '5' }],
  };
  expect(explicit.stops[2]).toMatchObject([
    inherited,
    { line: 3, properties: [{ name: 'actor.count', value: '5' }] },
  ]);
  const callback = record();
  expect(
    runBehavior(
      program,
      {},
      { ...start, instance: 'actor' },
      { onDebugStatement: callback.onDebugStatement },
    ),
  ).toMatchObject({ ok: true });
  expect(callback.stops).toMatchObject([[{ line: 4, properties: [{ value: '4' }] }], [inherited]]);
});

it('propagates a pause through imported functions and leaves entry values and the next run intact', () => {
  const program = compile(
    `use "measure" as Calc
global score as number = 2
on startMovie
  set score to score + 1
  put Calc.twice(score)
end`,
    [math],
  );
  const globals = { score: 2 };
  const pause = { kind: 'pause' };
  const expected = runBehavior(program, {}, start, { globals });
  let interrupted: unknown;
  try {
    runBehavior(program, {}, start, {
      globals,
      onDebugStatement(where, inspect) {
        if (where.sourceId === 'measure' && where.line === 4) {
          expect(inspect()[0].globals[0].value).toBe('3');
          throw pause;
        }
      },
    });
  } catch (error) {
    interrupted = error;
  }
  expect(interrupted).toBe(pause);
  expect(globals).toEqual({ score: 2 });
  expect(runBehavior(program, {}, start, { globals })).toEqual(expected);
});

it('restores a suspended scope and shortens display text without splitting a character', () => {
  const program = compile(`parameter target as text
parameter title as text
on frameEntered
  set label to title
  if true then
    set tag to #Bay
    play marker target
    put label
  end if
  put label
end`);
  const title = 'A'.repeat(510) + '😀!';
  const bindings = { title, target: crypto.randomUUID() };
  const event = { ...start, kind: 'frameEntered' } as const;
  const first = runBehavior(program, bindings, event);
  if (!first.ok || !first.continuation) throw new Error('Expected to resume the handler.');
  const { stops, onDebugStatement } = record();
  expect(
    runBehavior(program, bindings, event, {
      continuation: structuredClone(first.continuation),
      onDebugStatement,
    }),
  ).toMatchObject({ ok: true, output: [{ text: title }, { text: title }] });
  const label = { name: 'label', value: 'A'.repeat(510) + '…' };
  expect(stops).toMatchObject([
    [{ line: 8, locals: [label, { name: 'tag', value: '#Bay' }] }],
    [{ line: 10, locals: [label] }],
  ]);
});

it('evaluates typed watch expressions on the selected frame after unwinding the actual function', () => {
  const program = compile(
    `use "measure" as Calc
parameter label as text
global score as number = 5
property visits as number = 0
on startMovie
  set visits to visits + 1
  set score to score + visits
  set n to 20
  set person to [#name: label, #points: score]
  set departure to date(20240228)
  set arrival to departure + 2
  the floatPrecision = 2
  put Calc.twice(score)
end`,
    [math],
  );
  const pause = Symbol();
  let evaluate: Parameters<BehaviorDebugHook>[2] | undefined;
  try {
    runBehavior(program, { label: 'Liv' }, start, {
      onDebugStatement(where, inspect, watch) {
        if (where.sourceId === 'measure' && where.line === 4) {
          inspect();
          evaluate = watch;
          throw pause;
        }
      },
    });
  } catch (error) {
    expect(error).toBe(pause);
  }
  if (!evaluate) throw Error('Expected to pause inside Calc.twice.');
  expect(evaluate(0, 'n + result')).toMatchObject({ type: 'number', value: '18' });
  expect(evaluate(0, 'float(result) / 2')).toMatchObject({ type: 'decimal', value: '6.00' });
  expect(evaluate(1, 'n + visits + event.arrivalOrdinal')).toMatchObject({
    type: 'number',
    value: '22',
  });
  expect(evaluate(1, 'arrival - departure')).toMatchObject({ type: 'number', value: '2' });
  expect(evaluate(1, 'arrival.month')).toMatchObject({ type: 'number', value: '3' });
  expect(evaluate(1, 'arrival - 1')).toMatchObject({ type: 'date', value: 'date( 2024, 2, 29 )' });
  expect(evaluate(1, 'person.points + score')).toMatchObject({ type: 'number', value: '12' });
  expect(evaluate(1, 'person.name & label')).toMatchObject({ type: 'text', value: 'LivLiv' });
  expect(evaluate(0, 'visits')).toMatchObject({ type: 'error' });
  expect(evaluate(2, 'n')).toMatchObject({ type: 'error' });
});

it('isolates watches from mutations, host observations, command execution and interpreter budgets', () => {
  const program = compile(`global score as number = 2
function bonus() as number
  return 7
end function
on startMovie
  set itemDelimiter to "|"
  set note to "A|B"
  set lap to [#name:#north]
  set missing to lap.getaProp(#none)
  set score to score + 1
  put random(100)
end`);
  const clock = vi.fn(),
    onReadItemDelimiter = vi.fn(),
    onReadInputState = vi.fn(),
    onReadRandomSeed = vi.fn();
  const expected = runBehavior(program, {}, start, { randomSeed: 91 });
  let evaluate: Parameters<BehaviorDebugHook>[2] | undefined;
  const result = runBehavior(program, {}, start, {
    clock,
    onReadItemDelimiter,
    onReadInputState,
    onReadRandomSeed,
    randomSeed: 91,
    onDebugStatement(where, inspect, watch) {
      if (where.line !== 10) return;
      inspect();
      evaluate = watch;
      expect(watch(0, 'item 2 of note').value).toBe('B');
      expect(watch(0, 'voidP(missing)').value).toBe('true');
      for (const expression of [
        'put score',
        'set score to 7',
        'score = 7',
        'score\nput 5',
        'clearGlobals',
        'lap.deleteProp(#name)',
        'bonus()',
        'the long time',
        'the date',
        'the systemDate',
        'the systemdate.seconds',
        'mouseH()',
        'keyPressed("F4")',
        'the key',
        'the keyPressed',
        'the keyCode',
        'lastKeyCode()',
        'getPixel("ignored",1,2)',
        'spriteHeight("a")',
        'A'.repeat(257),
      ])
        expect(watch(0, expression).type, expression).toBe('error');
      for (let i = 0; i < 130; i++) watch(0, 'score + random(100)');
      expect(onReadRandomSeed).not.toHaveBeenCalled();
    },
  });
  expect(result).toEqual(expected);
  if (!evaluate) throw Error('Expected to capture the watch.');
  expect(evaluate(0, 'score').value).toBe('2');
  expect(evaluate(0, 'lap.name').value).toBe('#north');
  expect(evaluate(0, 'random(100)')).toEqual(evaluate(0, 'random(100)'));
  expect(clock).not.toHaveBeenCalled();
  expect(onReadItemDelimiter).not.toHaveBeenCalled();
  expect(onReadInputState).not.toHaveBeenCalled();
  expect(onReadRandomSeed).toHaveBeenCalledTimes(1);
});

it('retains the paused event, precision and next draw after playback advances', () => {
  const program = compile(`on startMovie
  the floatPrecision = 2
  set draw to random(100)
  put random(100)
  the floatPrecision = 3
end`);
  const event = { ...start, tick: 120 };
  let evaluate: Parameters<BehaviorDebugHook>[2] | undefined;
  const result = runBehavior(program, {}, event, {
    randomSeed: 402,
    onDebugStatement(where, inspect, watch) {
      if (where.line === 4) {
        inspect();
        evaluate = watch;
      }
    },
  });
  if (!evaluate || !result.ok) throw Error('Expected to capture the watch.');
  event.tick = 240;
  expect(evaluate(0, 'event.tick').value).toBe('120');
  expect(evaluate(0, 'float(7) / 2').value).toBe('3.50');
  expect(evaluate(0, 'random(100)').value).toBe(result.output?.[0].text);
  expect(result.nextFloatPrecision).toBe(3);
});
