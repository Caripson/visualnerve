import { expect, it, vi } from 'vitest';
import {
  compileBehavior,
  compileStudioBehavior,
  runBehavior,
  type StudioVectorOperation,
} from '../src/behaviors/language';
import { studioBehaviorLanguageContract } from '../src/behaviors/language-contract';
import { behaviorCompletions, highlightBehaviorSource } from '../src/behaviors/source-tools';
import { RuntimeVectors } from '../src/studio/runtime-vectors';
import { vectorWingsSource } from '../src/studio/vector-wings-example';

const start = {
  kind: 'movieStarted',
  sceneId: 'intro',
  frame: 0,
  tick: 0,
  arrivalOrdinal: 1,
} as const;
const p = (x: number, y: number) => ({ x, y });
const handler = (line: string) => `on startMovie\n  ${line}\nend`;
function compile(source: string) {
  const result = compileStudioBehavior(source);
  if (!result.ok) throw Error(JSON.stringify(result.error));
  return result.program;
}

it('reads its own writes, controls both handles, and sends ordered vector and placement operations to the host', () => {
  const program = compile(`parameter ink as text
parameter name as text
property sample as point = point(0,0)
on startMovie
  local side as number = 2 + event.frame
  create vector "Wing" size side * 4, side
  add path to vector "Wing" from point(0,0) to point(1,1)
  add point to path vectorPathCount(name) of vector "Wing" at point(side,1)
  set closed of path 1 of vector "Wing" to true
  set inHandle 1 of path 1 of vector "Wing" to point(-4, 3)
  set outHandle side of path 1 of vector "Wing" to point(5, 6)
  set point vectorPointCount(name, 1) of path 1 of vector "Wing" to vectorPoint(name,1,1) + point(2, 2)
  if vectorClosed(name, 1) then
    set sample to vectorInHandle(name,1,1) + vectorOutHandle(concat("Wi","ng"),1,side)
  end if
  set stroke of vector "Wing" to ink width side - 1
  set fill of vector "Wing" to linear ink, "#3388EE", -360
  copy vector "Wing" to "Right"
  set closed of path 1 of vector "Right" to false
  delete point 2 of path 1 of vector "Right"
  set fill of vector "Right" to none
  set fill of vector "Right" to ink
  set fill of vector "Right" to radial "#123abc", ink, 180 * side
  place sprite side - 1 from vector "Wing" at -1000000, 1000000 size 1, 100000
end`);
  expect(program.usesVectors).toBe(true);
  expect(program.usesBitmaps).toBeUndefined();
  const host = new RuntimeVectors().begin(0);
  const seen: StudioVectorOperation[] = [];
  const ink = '#AAff22';
  const result = runBehavior(program, { ink, name: 'Wing' }, start, {
    vector(op) {
      seen.push(op);
      return host.apply(op);
    },
  });
  if (!result.ok) throw Error(JSON.stringify(result.error));
  const actions = [
    { line: 6, kind: 'createVector', width: 8, height: 2 },
    { line: 7, kind: 'addVectorPath', start: p(0, 0), end: p(1, 1) },
    { line: 8, kind: 'addVectorPoint', path: 1, value: p(2, 1) },
    { line: 9, kind: 'setVectorClosed', path: 1, closed: true },
    { line: 10, kind: 'setVectorHandle', side: 'in', path: 1, index: 1, value: p(-4, 3) },
    { line: 11, kind: 'setVectorHandle', side: 'out', path: 1, index: 2, value: p(5, 6) },
    { line: 12, kind: 'setVectorPoint', path: 1, index: 3, value: p(2, 2) },
    { line: 16, kind: 'setVectorStroke', color: ink, width: 1 },
    {
      line: 17,
      kind: 'setVectorFill',
      fill: { kind: 'linear', start: ink, end: '#3388EE', angle: -360 },
    },
    { line: 18, kind: 'copyVector', source: 'Wing' },
    { line: 19, kind: 'setVectorClosed', path: 1, closed: false },
    { line: 20, kind: 'deleteVectorPoint', path: 1, index: 2 },
    { line: 21, kind: 'setVectorFill', fill: { kind: 'none' } },
    { line: 22, kind: 'setVectorFill', fill: { kind: 'solid', color: ink } },
    {
      line: 23,
      kind: 'setVectorFill',
      fill: { kind: 'radial', start: '#123abc', end: ink, angle: 360 },
    },
    {
      line: 24,
      kind: 'placeVector',
      channel: 1,
      x: -1000000,
      y: 1000000,
      width: 1,
      height: 100000,
    },
  ].map((item) => ({
    ...item,
    vector: item.line >= 18 && item.line <= 23 ? 'Right' : 'Wing',
    column: 3,
  }));
  expect(result.actions).toEqual(actions);
  expect(result.state).toMatchObject({ sample: p(1, 9) });
  expect(seen).toEqual([
    ...actions.slice(0, 2),
    { kind: 'vectorPathCount', vector: 'Wing' },
    ...actions.slice(2, 6),
    { kind: 'vectorPointCount', vector: 'Wing', path: 1 },
    { kind: 'vectorPoint', vector: 'Wing', path: 1, index: 1 },
    actions[6],
    { kind: 'vectorClosed', vector: 'Wing', path: 1 },
    { kind: 'vectorInHandle', vector: 'Wing', path: 1, index: 1 },
    { kind: 'vectorOutHandle', vector: 'Wing', path: 1, index: 2 },
    ...actions.slice(7),
  ]);
});

it('runs the Vector Wings example with two shared placements within one handler budget', () => {
  const program = compile(vectorWingsSource);
  const vectors = new RuntimeVectors();
  const host = vectors.begin(0);
  const result = runBehavior(program, {}, start, { vector: host.apply });
  if (!result.ok) throw Error(JSON.stringify(result.error));
  expect(result.actions.filter((a) => a.kind === 'placeVector')).toMatchObject([
    { channel: 1, vector: 'Wing' },
    { channel: 2, vector: 'Wing' },
  ]);
  host.commit();
  expect(vectors.snapshot()[0].content.paths.map((p) => p.vertices.length)).toEqual([4, 2, 2, 2]);
});

it('distinguishes a gradient from a text variable or custom function with the same spelling', () => {
  const program = compile(`function linear(ink as text) as text
  return ink
end function
on startMovie
  local radial as text = "#aAbBcC"
  set fill of vector "V" to radial
  set fill of vector "V" to linear("#cCbBAa")
  set fill of vector "V" to linear (radial), linear("#DDeeFF"), 45
end`);
  expect(runBehavior(program, {}, start, { vector: () => {} })).toMatchObject({
    ok: true,
    actions: [
      { kind: 'setVectorFill', fill: { kind: 'solid', color: '#aAbBcC' } },
      { kind: 'setVectorFill', fill: { kind: 'solid', color: '#cCbBAa' } },
      {
        kind: 'setVectorFill',
        fill: { kind: 'linear', start: '#aAbBcC', end: '#DDeeFF', angle: 45 },
      },
    ],
  });
});

it('allows every Studio event, leaves older versions alone and preserves local and function names', () => {
  const commands = `create vector "V" size 1, 4096
  add path to vector "V" from point(-32768,32768) to point(0,0)
  set point 1 of path 1 of vector "V" to vectorPoint("V",1,2)
  place sprite 128 from vector "V" at 0, 0 size 1, 2`;
  for (const event of Object.keys(studioBehaviorLanguageContract().events))
    expect(compileStudioBehavior(`on ${event}\n  ${commands}\nend`), event).toMatchObject({
      ok: true,
    });
  for (const [version, event] of [
    [1, 'connectionAdded'],
    [2, 'connectionAdded'],
    [3, 'run'],
  ] as const)
    for (const command of commands.split('\n'))
      expect(compileBehavior(`on ${event}\n  ${command}\nend`, version).ok).toBe(false);
  const legacy = compile(`function vectorPoint(index as number) as number
  return index
end function
on startMovie
  local stroke as number = 0
  set stroke to vectorPoint(2)
  local fill as text = "none"
  set fill to "vector"
  draw rectangle fill at 0, 0 size stroke, 3 color "#224466"
end`);
  expect(legacy.usesVectors).toBeUndefined();
  expect(runBehavior(legacy, {}, start)).toMatchObject({
    ok: true,
    actions: [{ kind: 'drawRectangle', name: 'vector', width: 2 }],
  });
  expect(
    compileStudioBehavior(
      'function read() as number\n  return vectorPathCount("V")\nend function\n' + handler(''),
    ),
  ).toMatchObject({ ok: false, error: { code: 'context', line: 2 } });
});

it('checks literal names, arguments, value types and call signatures at the source token', () => {
  for (const [command, token] of [
    ['create vector name size 2, 2', 'name'],
    ['create vector " V" size 1, 1', '" V"'],
    ['create vector "V" size 4097, 1', '4097'],
    ['create vector "V" size 9, 0', '0'],
    ['copy vector "Wing" to ""', '""'],
    ['copy vector "V" to "a\\u007fb"', '"a'],
    ['add path to vector "V" from point(0,-32769) to point(1,2)', '-32769'],
    ['add point to path 65 of vector "V" at point(1,1)', '65'],
    ['delete point 257 of path 1 of vector "V"', '257'],
    ['set closed of path 0 of vector "V" to true', '0'],
    ['set closed of path 1 of vector "V" to 7', '7'],
    ['set inHandle 1 of path 1 of vector "V" to point(32769,0)', '32769'],
    ['set outHandle 1 of path 1 of vector "V" to "bad"', '"bad"'],
    ['set stroke of vector "V" to "#000000" width 1.5', '1.5'],
    ['set stroke of vector "V" to "#111111" width 65', '65'],
    ['set fill of vector "V" to linear "#fff", "#000000", 45', '"#fff"'],
    ['set fill of vector "V" to radial "#000000", "#FFFFFF", -361', '-361'],
    ['set fill of vector "V" to "#AABBCCFF"', '"#AABBCCFF"'],
    ['place sprite 1 from vector name at 0, 0 size 2, 2', 'name'],
    ['place sprite 129 from vector "V" at 0, 0 size 2, 2', '129'],
    ['local pt as point = vectorPoint("V",1,0)', '0'],
    ['local n as number = vectorPathCount("V ")', '"V "'],
    ['local c as boolean = vectorClosed("V","X")', 'vectorClosed'],
    ['local pt as point = vectorOutHandle("V",2)', 'vectorOutHandle'],
    ['local n as number = vectorPointCount(2,1)', 'vectorPointCount'],
  ]) {
    const result = compileStudioBehavior('parameter name as text\n' + handler(command));
    expect(result, command).toMatchObject({
      ok: false,
      error: { line: 3, column: command.indexOf(token) + 3 },
    });
  }
});

it('validates computed arguments before invoking a host and charges ordinary call and action limits', () => {
  for (const [command, n] of [
    ['create vector "V" size n, 3', 4097],
    ['set stroke of vector "V" to "#112233" width n', -1],
    ['set fill of vector "V" to radial "#112233", "#334455", n', 361],
    ['set point 1 of path n of vector "V" to point(0,0)', 0],
    ['set inHandle 1 of path 1 of vector "V" to point(1,0) + point(n,0)', 32768],
    ['local p as point = vectorPoint("V",1,n)', 257],
  ] as const) {
    const vector = vi.fn();
    const program = compile('parameter n as number\n' + handler(command));
    expect(runBehavior(program, { n }, start, { vector }), command).toMatchObject({
      ok: false,
      error: { line: 3, code: 'limit' },
    });
    expect(vector).not.toHaveBeenCalled();
  }
  for (const command of [
    'copy vector "A" to "V"',
    'local paths as number = vectorPathCount("V")',
  ]) {
    const program = compile(handler('repeat 32\n    ' + command + '\n  end repeat\n  ' + command));
    const vector = vi.fn(() => 1);
    expect(runBehavior(program, {}, start, { vector })).toMatchObject({
      ok: false,
      error: { code: 'limit' },
    });
    expect(vector).toHaveBeenCalledTimes(32);
  }
});

it('reports missing hosts, thrown errors, and malformed reader results at the failing operation', () => {
  for (const command of [
    'create vector "V" size 2, 2',
    'place sprite 1 from vector "V" at 0, 0 size 2, 2',
    'local p as point = vectorPoint("V",1,2)',
  ]) {
    const program = compile(handler(command));
    const at = {
      line: 2,
      column: 3 + Math.max(0, command.indexOf('vectorPoint')),
      code: 'binding',
    };
    expect(runBehavior(program, {}, start)).toMatchObject({ ok: false, error: at });
    expect(
      runBehavior(program, {}, start, {
        vector: () => {
          throw Error('Missing path.');
        },
      }),
    ).toMatchObject({ ok: false, error: { ...at, message: 'Missing path.' } });
  }
  for (const [read, value] of [
    ['point = vectorPoint("V",1,1)', { x: 1, y: 2, in: { x: 1, y: 0 } }],
    ['point = vectorInHandle("V",1,1)', p(1, 32769)],
    ['point = vectorOutHandle("V",1,1)', p(1.5, 0)],
    ['boolean = vectorClosed("V",1)', 0],
    ['number = vectorPathCount("V")', false],
    ['number = vectorPathCount("V")', 65],
    ['number = vectorPointCount("V",1)', 1],
    ['number = vectorPointCount("V",1)', undefined],
  ] as const) {
    const result = runBehavior(compile(handler('local r as ' + read)), {}, start, {
      vector: () => value,
    });
    expect(result, read).toMatchObject({ ok: false, error: { code: 'binding', line: 2 } });
  }
});

it('completes vector syntax with typed expressions and highlights contextual words', () => {
  const prefix = 'parameter ink as text\nparameter idx as number\non startMovie\n  ';
  const choices = (text: string) => {
    const source = prefix + text;
    return behaviorCompletions(source, 4, source.length, 'movie').map((item) => item.label);
  };
  expect(choices('create vector ')).toEqual(['"name"']);
  expect(choices('copy vector "A" to ')).toEqual(['"destination"']);
  expect(choices('place sprite 1 from ')).toContain('vector');
  expect(choices('set inHandle ')).toEqual(expect.arrayContaining(['1', 'idx']));
  expect(choices('add point to path 1 of vector "V" at ')).toEqual(
    expect.arrayContaining(['point()', 'vectorPoint()', 'vectorInHandle()']),
  );
  expect(choices('set fill of vector "V" to ')).toEqual(
    expect.arrayContaining(['none', 'linear', 'radial', 'ink', '"#21765f"']),
  );
  expect(choices('set fill of vector "V" to linear concat(ink, "ff"), ')).toContain('ink');
  expect(choices('set fill of vector "V" to radial ink, ink, ')).not.toContain('ink');
  expect(choices('local p as point = vectorPoint(')).toContain('ink');
  expect(choices('local p as point = vectorPoint("V",1, ')).toEqual(
    expect.arrayContaining(['idx', '1']),
  );
  const lines = highlightBehaviorSource(
    prefix +
      'set point idx of path 1 of vector "V" to point(2,3)\n  set fill of vector "V" to linear ink, ink, idx',
    4,
  );
  const keywords = (n: number) =>
    lines[n]
      .filter((token) => 'kind' in token && token.kind === 'keyword')
      .map((token) => token.text);
  expect(keywords(3)).toEqual(['set', 'point', 'of', 'path', 'of', 'vector', 'to']);
  expect(keywords(4)).toEqual(['set', 'fill', 'of', 'vector', 'to', 'linear']);
});
