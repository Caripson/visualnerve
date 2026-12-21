import { expect, it, vi } from 'vitest';
import { compileBehavior, compileStudioBehavior, runBehavior } from '../src/behaviors/language';
import { STUDIO_OUTPUT_LIMITS } from '../src/behaviors/language-contract';

const frame = {
  kind: 'frameEntered',
  sceneId: 's',
  frame: 17,
  tick: 100,
  arrivalOrdinal: 1,
} as const;
const wrap = (body: string) => 'on frameEntered\n  ' + body + '\nend';
function compile(body: string) {
  const built = compileStudioBehavior(wrap(body), 4, 'frame');
  if (!built.ok) throw new Error(JSON.stringify(built.error));
  return built.program;
}

it('keeps decimal values unrounded in locals, conditions and later arithmetic', () => {
  const program = compile(`local original as decimal = 3.125
  local saved as number = the floatPrecision
  the floatPrecision = 2
  put original
  put string(original)
  put asText(original)
  put original.string
  put original == 3.125
  set the floatPrecision to 0
  put original
  put original * 8
  put floatP(original)
  set the floatPrecision to saved
  put original`);
  const sample = vi.fn();
  const result = runBehavior(program, {}, frame, {
    floatPrecision: -5,
    onReadFloatPrecision: sample,
  });
  expect(sample.mock.calls).toEqual([[-5]]);
  expect(result).toMatchObject({
    ok: true,
    nextFloatPrecision: -5,
    actions: [
      { kind: 'setFloatPrecision', precision: 2, line: 4, column: 3 },
      { kind: 'setFloatPrecision', precision: 0, line: 10, column: 3 },
      { kind: 'setFloatPrecision', precision: -5, line: 14, column: 3 },
    ],
    output: ['3.13', '3.13', '3.13', '3.13', 'true', '3', '25', 'true', '3.125'].map((text) => ({
      text,
    })),
  });
});

it('formats decimal entries without treating a map of coordinates as a point', () => {
  const program = compile(`local amounts as map of decimal = {}
  the floatPrecision = 2
  set amounts to put(amounts,"y", -0.003)
  set amounts to put(amounts,"x", 1.0)
  put amounts
  put amounts.string
  put get(amounts, "y") * 1000
  local whole as list of number = []
  put append(whole, 1)
  put point(1,2)`);
  const result = runBehavior(program, {}, frame);
  expect(result).toMatchObject({
    ok: true,
    output: ['{"x":1.00,"y":0.00}', '{"x":1.00,"y":0.00}', '-3.00', '[1]', 'point(1, 2)'].map(
      (text) => ({ text }),
    ),
  });
});

it('does not reformat integer output, identifiers or earlier script versions', () => {
  const legacy = compile(`local floatPrecision as number = 2
  put floatPrecision
  put 1.0
  put (3.0).sqrt
  put string(0.125)
  put asText(7.0)`);
  const observer = vi.fn();
  expect(legacy.usesFloatPrecision).toBeUndefined();
  expect(runBehavior(legacy, {}, frame, { onReadFloatPrecision: observer })).toMatchObject({
    ok: true,
    output: ['2', '1', '1.7320508075688772', '0.125', '7'].map((text) => ({ text })),
  });
  const result = runBehavior(
    compile('put 7\n  put "7.0"\n  put true or the floatPrecision == 2'),
    {},
    frame,
    { onReadFloatPrecision: observer },
  );
  expect(result).toMatchObject({
    ok: true,
    output: [{ text: '7' }, { text: '7.0' }, { text: 'true' }],
  });
  expect(result).not.toHaveProperty('nextFloatPrecision');
  expect(observer).not.toHaveBeenCalled();
  for (const version of [1, 2, 3])
    for (const stmt of [
      'the floatPrecision = 4',
      'set the floatPrecision to 2',
      'rename event.target to the floatPrecision',
    ])
      expect(compileBehavior('on connectionAdded\n' + stmt + '\nend', version).ok).toBe(false);
});

it('applies the initial default before the first read in an imported function', () => {
  const built = compileStudioBehavior(
    'use "library" as lib\n' +
      wrap('put 2.0\n  put lib.places()\n  the floatPrecision = 0\n  put lib.places()'),
    4,
    'frame',
    [
      {
        id: 'library',
        version: 4,
        source: 'module\nfunction places() as number\n  return the floatPrecision\nend function',
      },
    ],
  );
  if (!built.ok) throw new Error(built.error.message);
  expect(built.program.usesFloatPrecision).toBe(true);
  expect(runBehavior(built.program, {}, frame)).toMatchObject({
    ok: true,
    output: [{ text: '2.0000' }, { text: '4' }, { text: '0' }],
    nextFloatPrecision: 0,
  });
});

it('opts in through a module without requiring a direct property reference', () => {
  const built = compileStudioBehavior(
    'use "library" as lib\n' + wrap('put 4.0\n  put lib.places()'),
    4,
    'frame',
    [
      {
        id: 'library',
        version: 4,
        source: 'module\nfunction places() as number\n  return the floatPrecision\nend function',
      },
    ],
  );
  if (!built.ok) throw new Error(built.error.message);
  expect(built.program.usesFloatPrecision).toBe(true);
  expect(runBehavior(built.program, {}, frame)).toMatchObject({
    ok: true,
    output: [{ text: '4.0000' }, { text: '4' }],
  });
});

it('covers every allowed precision and never groups digits or writes exponent notation', () => {
  const program = compile(
    'put 0.125\n  put power(10,21)\n  put -0.00001\n  put the floatPrecision',
  );
  for (let floatPrecision = -15; floatPrecision <= 15; floatPrecision++) {
    const places = Math.abs(floatPrecision);
    const zeroes = floatPrecision > 0 ? '.' + '0'.repeat(places) : '';
    const fraction =
      places === 0
        ? '0'
        : places === 1
          ? '0.1'
          : places === 2
            ? '0.13'
            : '0.125' + '0'.repeat(Math.max(0, floatPrecision - 3));
    const tiny =
      places < 5 ? '0' + zeroes : '-0.00001' + '0'.repeat(Math.max(0, floatPrecision - 5));
    const result = runBehavior(program, {}, frame, { floatPrecision });
    expect(result).toMatchObject({
      ok: true,
      output: [fraction, '1' + '0'.repeat(21) + zeroes, tiny, String(floatPrecision)].map(
        (text) => ({ text }),
      ),
    });
  }
});

it('rejects invalid writes and discards pending effects after an out-of-range expression', () => {
  for (const source of [
    'the floatPrecision = -16',
    'set the floatPrecision to 16',
    'the floatPrecision = 1.0',
    'set the floatPrecision to "4"',
    'the floatPrecision == 4',
    'the floatPrecision = true',
  ])
    expect(compileStudioBehavior(wrap(source), 4, 'frame'), source).toMatchObject({
      ok: false,
      error: { line: 2 },
    });
  const program = compile(
    'the floatPrecision = 2\n  put 7.0\n  set the floatPrecision to event.frame',
  );
  const result = runBehavior(program, {}, frame);
  expect(result).toMatchObject({ ok: false, error: { line: 4, code: 'limit' } });
  for (const name of ['actions', 'nextFloatPrecision', 'output'])
    expect(result).not.toHaveProperty(name);
  for (const floatPrecision of [-16, 16, 1.5, NaN, Infinity])
    expect(runBehavior(program, {}, frame, { floatPrecision })).toMatchObject({
      ok: false,
      error: { code: 'type' },
    });
});

it('applies output limits after formatting decimal collections', () => {
  const program = compile(`the floatPrecision = 15
  local values as list of decimal = []
  repeat 4
    set values to append(values, power(10, 250))
  end repeat
  put values
  put the floatPrecision`);
  const result = runBehavior(program, {}, frame);
  if (!result.ok) throw new Error(result.error.message);
  expect(result.outputTruncated).toBe(true);
  expect(result.output?.[0].text).toHaveLength(STUDIO_OUTPUT_LIMITS.entryLength);
  expect(result.output?.[0].text.endsWith('…')).toBe(true);
  expect(result.output?.[1].text).toBe('15');
});
