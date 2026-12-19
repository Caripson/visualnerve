import { expect, it, vi } from 'vitest';
import {
  compileBehavior,
  compileStudioBehavior,
  runBehavior,
  type StudioBitmapOperation,
} from '../src/behaviors/language';
import { studioBehaviorLanguageContract } from '../src/behaviors/language-contract';
import { behaviorCompletions, highlightBehaviorSource } from '../src/behaviors/source-tools';

const start = {
  kind: 'movieStarted',
  frame: 0,
  tick: 0,
  arrivalOrdinal: 1,
  sceneId: 'intro',
} as const;
const handler = (command: string) => `on startMovie\n  ${command}\nend`;
function compile(source: string) {
  const result = compileStudioBehavior(source, 4);
  if (!result.ok) throw Error(JSON.stringify(result.error));
  return result.program;
}

it('sends typed pixel operations to the host in source order and returns writes including placement', () => {
  const program = compile(`parameter name as text
parameter ink as text
property sample as text = ""
on startMovie
  local side as number = event.frame + 20
  create bitmap "Lamp" size side * 2, 30
  draw rectangle on bitmap "Lamp" at 1, 2 size side, 10 color ink
  fill ellipse on bitmap "Lamp" at -1, 0 size 3, 5 color "#aabbcc"
  set pixel of bitmap "Lamp" at side - 15, 6 to "#FACE00"
  set sample to getPixel(concat(name, "mp"), 5, 6)
  copy pixels from bitmap "Lamp" to bitmap "Sign" at 0, 0 mask "Mask"
  copy pixels from bitmap "Sign" to bitmap "Sign" at -256, 256
  place sprite side - 19 from bitmap "Lamp" at -1000000, 1000000 size 100000, 60
end`);
  expect(program.usesBitmaps).toBe(true);
  const seen: StudioBitmapOperation[] = [];
  const result = runBehavior(program, { name: 'La', ink: '#AAbbCC80' }, start, {
    bitmap: (op) => {
      seen.push(op);
      if (op.kind === 'getPixel') {
        expect(seen.at(-2)).toMatchObject({
          kind: 'setPixel',
          bitmap: op.bitmap,
          x: op.x,
          y: op.y,
        });
        return '#FACE00FF';
      }
    },
  });
  const actions = [
    { line: 6, column: 3, kind: 'createBitmap', bitmap: 'Lamp', width: 40, height: 30 },
    {
      line: 7,
      column: 3,
      kind: 'paintBitmap',
      bitmap: 'Lamp',
      shape: 'rectangle',
      filled: false,
      x: 1,
      y: 2,
      width: 20,
      height: 10,
      color: '#AAbbCC80',
    },
    {
      line: 8,
      column: 3,
      kind: 'paintBitmap',
      bitmap: 'Lamp',
      shape: 'ellipse',
      filled: true,
      x: -1,
      y: 0,
      width: 3,
      height: 5,
      color: '#aabbcc',
    },
    { line: 9, column: 3, kind: 'setPixel', bitmap: 'Lamp', x: 5, y: 6, color: '#FACE00' },
    {
      line: 11,
      column: 3,
      kind: 'copyPixels',
      source: 'Lamp',
      bitmap: 'Sign',
      mask: 'Mask',
      x: 0,
      y: 0,
    },
    { line: 12, column: 3, kind: 'copyPixels', source: 'Sign', bitmap: 'Sign', x: -256, y: 256 },
    {
      line: 13,
      column: 3,
      kind: 'placeBitmap',
      channel: 1,
      bitmap: 'Lamp',
      x: -1000000,
      y: 1000000,
      width: 100000,
      height: 60,
    },
  ];
  expect(result).toMatchObject({ ok: true, state: { sample: '#face00ff' }, actions });
  expect(seen).toEqual([
    ...actions.slice(0, 4),
    { kind: 'getPixel', bitmap: 'Lamp', x: 5, y: 6 },
    ...actions.slice(4),
  ]);
});

it('allows the commands in every Studio event while preserving existing Stage shapes, names and older versions', () => {
  const commands = `create bitmap "A" size 1, 256
  fill rectangle on bitmap "A" at 0, -256 size 256, 1 color "#00ff00"
  draw ellipse on bitmap "A" at 256, 0 size 2, 3 color "#01010100"
  set pixel of bitmap "A" at 0, 0 to getPixel("A", 0, 0)
  copy pixels from bitmap "A" to bitmap "A" at 1, 0
  place sprite 128 from bitmap "A" at 0, 0 size 2, 3`;
  for (const event of Object.keys(studioBehaviorLanguageContract().events))
    expect(compileStudioBehavior(`on ${event}\n  ${commands}\nend`).ok, event).toBe(true);
  for (const [version, event] of [
    [1, 'connectionAdded'],
    [2, 'connectionAdded'],
    [3, 'run'],
  ] as const)
    for (const command of commands.split('\n'))
      expect(compileBehavior(`on ${event}\n  ${command}\nend`, version).ok).toBe(false);
  expect(compile(handler('create bitmap "' + 'a'.repeat(80) + '" size 2, 3')).usesBitmaps).toBe(
    true,
  );
  const program = compile(`function getPixel(pixel as text) as text
  return pixel
end function
on startMovie
  local pixel as text = "A"
  set pixel to getPixel("bitmap")
  draw ellipse pixel at 1, 2 size 3, 4 color "#AABBCD"
end`);
  expect(program.usesBitmaps).toBeUndefined();
  expect(runBehavior(program, {}, start)).toMatchObject({
    ok: true,
    actions: [{ kind: 'drawEllipse', name: 'bitmap', color: '#aabbcd' }],
  });
});

it('checks literal bitmap names, colors, coordinates, dimensions and call signatures at the offending token', () => {
  for (const [command, token] of [
    ['create bitmap name size 2, 3', 'name'],
    ['create bitmap " a" size 2, 3', '" a"'],
    ['create bitmap "" size 2, 3', '""'],
    ['create bitmap "' + 'x'.repeat(81) + '" size 2, 3', '"'],
    ['create bitmap "A" size 0, 3', '0'],
    ['create bitmap "A" size 1, 257', '257'],
    ['draw rectangle on bitmap "A" at -257, 0 size 2, 3 color "#002244"', '-257'],
    ['fill ellipse on bitmap "A" at 0, 1.5 size 2, 3 color "#002244"', '1.5'],
    ['fill rectangle on bitmap "A" at 0, 0 size 1, 3 color "#0f8"', '"#0f8"'],
    ['set pixel of bitmap "A" at 0, 0 to "#ZZZZZZff"', '"#ZZZZZZff"'],
    ['set pixel of bitmap "A" at 0, 0 to 4', '4'],
    ['copy pixels from bitmap name to bitmap "B" at 0, 0', 'name'],
    ['copy pixels from bitmap "A" to bitmap "B" at 0, 0 mask name', 'name'],
    ['copy pixels from bitmap "A" to bitmap "B" at 0, 0 mask "a\\u007fb"', '"a'],
    ['place sprite 0 from bitmap "A" at 1, 2 size 3, 4', '0'],
    ['place sprite 2 from bitmap name at 1, 2 size 3, 4', 'name'],
    ['place sprite 1 from bitmap "A" at 1, 2 size 3, 100001', '100001'],
    ['local c as text = getPixel("A", 257, 0)', '257'],
    ['local c as text = getPixel("A", 1)', 'getPixel'],
    ['local c as text = getPixel(1, 2, 3)', 'getPixel'],
  ]) {
    const result = compileStudioBehavior('parameter name as text\n' + handler(command));
    expect(result, command).toMatchObject({
      ok: false,
      error: { line: 3, column: command.indexOf(token) + 3 },
    });
  }
  expect(
    compileStudioBehavior(
      'function read() as text\n  return getPixel("A",0,0)\nend function\n' + handler(''),
    ),
  ).toMatchObject({ ok: false, error: { code: 'context', line: 2 } });
});

it('validates computed arguments before passing them to a bitmap host', () => {
  const program = compile(`parameter size as number
parameter x as number
parameter name as text
parameter color as text
on startMovie
  create bitmap "Lamp" size size, size
  fill rectangle on bitmap "Lamp" at x, x size size, size color color
  set pixel of bitmap "Lamp" at x, x to getPixel(name, x, x)
end`);
  const defaults = { size: 10, x: 2, name: 'Lamp', color: '#00221100' };
  for (const [override, line, count] of [
    [{ size: 257 }, 6, 0],
    [{ x: -257 }, 7, 1],
    [{ color: '#abc' }, 7, 1],
    [{ name: 'bad\nname' }, 8, 2],
  ] as const) {
    const bitmap = vi.fn(() => '#FFAA33CC');
    const result = runBehavior(program, { ...defaults, ...override }, start, { bitmap });
    expect(result).toMatchObject({ ok: false, error: { line } });
    expect(result).not.toHaveProperty('actions');
    expect(bitmap).toHaveBeenCalledTimes(count);
  }
});

it('reports missing and invalid host results at the command or nested read without returning proposals', () => {
  for (const command of [
    'create bitmap "X" size 3, 4',
    'place sprite 1 from bitmap "X" at 0, 0 size 3, 4',
    'set pixel of bitmap "X" at 3, 4 to "#334455"',
    'copy pixels from bitmap "X" to bitmap "Y" at 3, 4',
    'local ink as text = getPixel("X", 3, 4)',
  ]) {
    const program = compile(handler(command));
    const at = { line: 2, column: 3 + Math.max(0, command.indexOf('getPixel')), code: 'binding' };
    expect(runBehavior(program, {}, start)).toMatchObject({ ok: false, error: at });
    const result = runBehavior(program, {}, start, {
      bitmap: () => {
        throw new Error('Choose a pixel inside the image.');
      },
    });
    expect(result).toMatchObject({
      ok: false,
      error: { ...at, message: 'Choose a pixel inside the image.' },
    });
    expect(result).not.toHaveProperty('actions');
  }
  const read = compile(handler('local ink as text = getPixel("Lamp", 5, 5)'));
  for (const bad of ['#ffcc11', 'aabbccff', '#ABCXFFFF', undefined])
    expect(runBehavior(read, {}, start, { bitmap: () => bad })).toMatchObject({
      ok: false,
      error: { code: 'binding', line: 2 },
    });
});

it('completes and highlights bitmap syntax without reserving variables such as pixel and mask', () => {
  const header = 'parameter pixel as text\nparameter mask as number\non startMovie\n  ';
  const choices = (text: string) => {
    const source = header + text;
    return behaviorCompletions(source, 4, source.length, 'movie').map((item) => item.label);
  };
  expect(choices('create ')).toEqual(['bitmap', 'vector']);
  expect(choices('create bitmap ')).toEqual(['"name"']);
  expect(choices('place sprite 1 from bitmap ')).toEqual(['"name"']);
  expect(choices('draw rectangle on ')).toContain('bitmap');
  expect(choices('fill ellipse on bitmap "A" at 3, ')).toContain('mask');
  expect(choices('fill ellipse on bitmap "A" at 3, ')).not.toContain('pixel');
  expect(choices('set pixel of bitmap "A" at 1, 2 to ')).toEqual(
    expect.arrayContaining(['pixel', 'getPixel()', '"#21765fff"']),
  );
  expect(choices('copy pixels from bitmap "A" to bitmap "B" at 1, 2 ')).toContain('mask');
  expect(choices('copy pixels from bitmap "A" to bitmap "B" at 1, 2 mask ')).toEqual([
    '"mask name"',
  ]);
  expect(choices('local c as text = getPixel(')).toContain('pixel');
  expect(choices('local c as text = getPixel("Lamp", ')).toContain('mask');
  const lines = highlightBehaviorSource(
    header +
      'copy pixels from bitmap "A" to bitmap "B" at 1, mask mask "Mask"\n  fill rectangle on bitmap "A" at 1, mask size 2, 3 color pixel',
    4,
  );
  const keywords = (line: number) =>
    lines[line]
      .filter((token) => 'kind' in token && token.kind === 'keyword')
      .map((token) => token.text);
  expect(keywords(3)).toEqual(['copy', 'pixels', 'from', 'bitmap', 'to', 'bitmap', 'at', 'mask']);
  expect(keywords(4)).toEqual(['fill', 'rectangle', 'on', 'bitmap', 'at', 'size', 'color']);
});
