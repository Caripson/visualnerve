import { expect, it, vi } from 'vitest';
import { compileBehavior, compileStudioBehavior, runBehavior } from '../src/behaviors/language';
import { SeededRandom } from '../src/simulation/random';

const frame = {
  kind: 'frameEntered',
  sceneId: 's',
  frame: 17,
  tick: 100,
  arrivalOrdinal: 1,
} as const;

function compile(body: string, header = '') {
  const result = compileStudioBehavior(header + 'on frameEntered\n  ' + body + '\nend', 4, 'frame');
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.program;
}
const output = (...items: unknown[]) => items.map((item) => ({ text: String(item) }));

it('replays a saved state from the next draw, keeping sample and the model stream independent', () => {
  const program = compile(`put the randomSeed
  local first as number = random(6)
  put first
  local saved as number = the randomSeed
  put saved
  put random(10000)
  put sample(9, 100)
  the randomSeed = saved
  put random(10000)
  set the randomSeed to 0
  put the randomSeed
  put random(6)`);
  const observed = vi.fn();
  const result = runBehavior(program, {}, frame, { randomSeed: 0, onReadRandomSeed: observed });
  expect(observed.mock.calls).toEqual([[0]]);
  const ref = new SeededRandom(0, 'studio.random');
  const first = 1 + Math.floor(ref.next() * 6);
  const saved = ref.seed;
  const second = 1 + Math.floor(ref.next() * 10000);
  expect(result).toMatchObject({
    ok: true,
    nextRandomSeed: saved,
    actions: [
      { kind: 'setRandomSeed', seed: saved, line: 9 },
      { kind: 'setRandomSeed', seed: 0, line: 11 },
    ],
    output: output(
      0,
      first,
      saved,
      second,
      1 + Math.floor(new SeededRandom(9, 'studio.sample').next() * 100),
      second,
      0,
      first,
    ),
  });
  const replay = runBehavior(compile('put random(10000)'), {}, frame, { randomSeed: saved });
  expect(replay).toMatchObject({ ok: true, nextRandomSeed: ref.seed, output: output(second) });
});

it('keeps the stream stable on reads, skipped expressions, shadowed function calls and script faults', () => {
  const observe = vi.fn();
  const options = { randomSeed: 0xffffffff, onReadRandomSeed: observe };
  const onlyRead = runBehavior(compile('put the randomSeed'), {}, frame, options);
  expect(onlyRead).toMatchObject({ output: output(0xffffffff) });
  expect(onlyRead).not.toHaveProperty('nextRandomSeed');
  expect(observe).toHaveBeenCalledOnce();
  observe.mockClear();
  const skip = compile('put true or random(6) > 0\n  put false and random(6) > 0');
  expect(runBehavior(skip, {}, frame, options)).toMatchObject({
    ok: true,
    output: output(true, false),
  });
  const shadow = compile(
    'put random(0)',
    'function random(n as number) as number\n  return n - 1\nend function\n',
  );
  expect(shadow.usesRandom).toBeUndefined();
  expect(runBehavior(shadow, {}, frame, options)).toMatchObject({ output: output(-1) });
  expect(observe).not.toHaveBeenCalled();
  const broken = runBehavior(
    compile('put random(6)\n  the randomSeed = 7\n  put random(0)'),
    {},
    frame,
    options,
  );
  expect(broken).toMatchObject({ ok: false, error: { code: 'limit', line: 4 } });
  for (const key of ['nextRandomSeed', 'output', 'actions']) expect(broken).not.toHaveProperty(key);
});

it('handles the full safe limit with two draws and validates seeds and limits', () => {
  const high = Number.MAX_SAFE_INTEGER;
  const ref = new SeededRandom(42, 'studio.random');
  const f = ref.next() + Math.floor(ref.next() * 2 ** 21) / 2 ** 53;
  const value = runBehavior(compile('put random(9007199254740991)'), {}, frame, { randomSeed: 42 });
  expect(value).toMatchObject({
    ok: true,
    output: output(1 + Math.floor(f * high)),
    nextRandomSeed: ref.seed,
  });
  expect(
    runBehavior(compile('the randomSeed = 4294967295\n  put random(1)'), {}, frame),
  ).toMatchObject({ output: output(1) });
  for (const randomSeed of [-1, 0x100000000, 1.25, NaN, Infinity])
    expect(runBehavior(compile('put the randomSeed'), {}, frame, { randomSeed })).toMatchObject({
      ok: false,
      error: { code: 'type' },
    });
  for (const stmt of [
    'the randomSeed = -1',
    'set the randomSeed to 4294967296',
    'the randomSeed = 3.0',
    'the randomSeed == 4',
    'put random("5")',
    'put random(5.0)',
    'put random()',
  ])
    expect(compileStudioBehavior('on frameEntered\n' + stmt + '\nend'), stmt).toMatchObject({
      ok: false,
    });
  expect(runBehavior(compile('set the randomSeed to event.frame - 18'), {}, frame)).toMatchObject({
    ok: false,
    error: { code: 'limit' },
  });
});

it('evaluates dot forms on locals, event fields, grouped expressions, constants and calls', () => {
  const code = compile(`local n as number = 3
  put n.float.sqrt
  put (3).sqrt
  put the sqrt of 3.0
  put event.frame.integerP
  put (PI / 2).sin
  put power(2, 3).integer
  put "3.5".float.integer
  put (1).atan
  put (7).float.floatP
  put event.frame.string
  put the sqrt of (4 + 5) * 2`);
  expect(runBehavior(code, {}, frame)).toMatchObject({
    ok: true,
    output: output(Math.sqrt(3), 2, Math.sqrt(3), true, 1, 8, 4, Math.atan(1), true, '17', 6),
  });
  const param = compile('put angle\n  put PI', 'parameter angle as decimal = PI\n');
  expect(runBehavior(param, {}, frame)).toMatchObject({
    ok: true,
    output: output(Math.PI, Math.PI),
  });
});

it('preserves variables and qualified functions while using the builtin for explicit suffixes', () => {
  const code = compile(
    `local PI as number = 7
  local mod as number = 4
  apply force PI mod to body "body"
  put PI mod mod
  put sqrt(3)
  put the sqrt of 3
  put (3).sqrt`,
    'function sqrt(n as number) as number\n  return n + 1\nend function\n',
  );
  expect(runBehavior(code, {}, frame)).toMatchObject({
    ok: true,
    output: output(3, 4, 2, 2),
    actions: [{ kind: 'physics', command: { x: 7, y: 4 } }],
  });
  const imported = compileStudioBehavior(
    'use "library" as lib\non frameEntered\n  put lib.float(4)\nend',
    4,
    'frame',
    [
      {
        id: 'library',
        version: 4,
        source: 'module\nfunction float(n as number) as number\n  return n+1\nend function',
      },
    ],
  );
  if (!imported.ok) throw new Error(imported.error.message);
  expect(runBehavior(imported.program, {}, frame)).toMatchObject({ ok: true, output: output(5) });
});

it('keeps a second coordinate named mod callable while allowing integer remainders', () => {
  const code = compile(
    `apply force 1 mod(2) to body "body"
  set velocity 7 mod 4 mod(1) of body "body"
  put 7 mod (2)`,
    'function mod(n as number) as number\n  return n + 4\nend function\n',
  );
  expect(runBehavior(code, {}, frame)).toMatchObject({
    ok: true,
    output: output(1),
    actions: [
      { kind: 'physics', command: { x: 1, y: 6 } },
      { kind: 'physics', command: { x: 3, y: 5 } },
    ],
  });
});

it('evaluates mod at multiplication precedence, keeping the dividend sign and integer overflow checks', () => {
  expect(
    runBehavior(
      compile(`put 12 - 7 mod 4 * 3
  put -7 mod 4
  put 7 mod -4
  put -7 mod -4
  put 1.5 + 2.25 * 2
  put integerP(3 mod 2)`),
      {},
      frame,
    ),
  ).toMatchObject({ ok: true, output: output(3, -3, 3, -3, 6, true) });
  for (const expression of ['3 mod 0', '9007199254740991 + 1 + 0.1']) {
    expect(runBehavior(compile('put ' + expression), {}, frame)).toMatchObject({
      ok: false,
      error: { code: 'type' },
    });
  }
  for (const expr of [
    '3.0 mod 2',
    '3 mod 2.0',
    'true mod 2',
    '3..sqrt',
    '3.notASuffix',
    '(3).sqrt()',
    'the sqrt of "3"',
    '1' + '.float'.repeat(17),
  ]) {
    expect(compileStudioBehavior('on frameEntered\nput ' + expr + '\nend'), expr).toMatchObject({
      ok: false,
    });
  }
  for (const version of [1, 2, 3])
    for (const stmt of [
      'the randomSeed = 4',
      'rename event.target to (3).string',
      'rename event.target to PI',
    ])
      expect(compileBehavior('on connectionAdded\n' + stmt + '\nend', version).ok).toBe(false);
});
