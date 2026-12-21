import { expect, it } from 'vitest';
import {
  compileBehavior,
  compileStudioBehavior,
  runBehavior,
  type BehaviorStudioScope,
} from '../src/behaviors/language';
import { STUDIO_OUTPUT_LIMITS } from '../src/behaviors/language-contract';

const frame = {
  kind: 'frameEntered',
  sceneId: 'intro',
  frame: 17,
  tick: 3000,
  arrivalOrdinal: 1,
} as const;

function compile(source: string, scope: BehaviorStudioScope = 'frame') {
  const result = compileStudioBehavior(source, 4, scope);
  if (!result.ok) throw new Error(result.error.message);
  return result.program;
}

it('observes Movie, Cast, sprite and Score values at their source locations without proposing actions', () => {
  const movie = compile('on startMovie\n  put "Hej"\nend startMovie', 'movie');
  expect(runBehavior(movie, {}, { ...frame, kind: 'movieStarted' })).toEqual({
    ok: true,
    actions: [],
    output: [{ line: 2, column: 3, text: 'Hej' }],
  });
  const sprite = { ...frame, kind: 'spriteEntered', spriteId: 'ball', spanId: 'flight' } as const;
  expect(
    runBehavior(compile('on spriteEntered\nput event.spriteId\nend', 'sprite'), {}, sprite),
  ).toMatchObject({ output: [{ line: 2, column: 1, text: 'ball' }] });
  const cast = compile('on castMessage\n  put event.castId\nend', 'cast');
  expect(
    runBehavior(
      cast,
      {},
      {
        ...sprite,
        kind: 'castMessage',
        castId: 'art',
        message: 'pulse',
        senderSpriteId: '',
        senderBindingId: 'source',
      },
    ),
  ).toMatchObject({ output: [{ text: 'art' }] });

  const code = compile(`on frameEntered
  local x as number = 4
  put event.frame
  if event.frame > x then
    put (x + 1) / 2
    put not false
    put point(x, 8)
  end if
end`);
  const result = runBehavior(code, {}, frame);
  expect(result).toEqual({
    ok: true,
    actions: [],
    output: [
      { line: 3, column: 3, text: '17' },
      { line: 5, column: 5, text: '2.5' },
      { line: 6, column: 5, text: 'true' },
      { line: 7, column: 5, text: 'point(4, 8)' },
    ],
  });
  expect(runBehavior(code, {}, frame)).toEqual(result);
});

it('distinguishes the command from a variable and the immutable map function named put', () => {
  const code = compile(`property data as map of number = {}
on frameEntered
  local put as number = 2
  put put
  put put(put(data, "y", put), "x", 1)
  put data
end`);
  expect(runBehavior(code, {}, frame)).toMatchObject({
    actions: [],
    state: { data: {} },
    output: [{ text: '2' }, { text: '{"x":1,"y":2}' }, { text: '{}' }],
  });
});

it('limits output without spending actions or hiding later failures', () => {
  const run = (tail: string) =>
    runBehavior(
      compile(`on frameEntered
  repeat 32
    put "value"
  end repeat
  put "overflow"
  ${tail}
end`),
      {},
      frame,
    );
  const result = run('signal score "done"');
  expect(result).toMatchObject({ ok: true, outputTruncated: true, actions: [{ signal: 'done' }] });
  if (result.ok) expect(result.output).toHaveLength(STUDIO_OUTPUT_LIMITS.entries);
  const failure = run('put 1 / 0');
  expect(failure).toMatchObject({ ok: false, error: { code: 'type', line: 6 } });
  expect(failure).not.toHaveProperty('output');
});

it('clips long text at a complete character and enforces a combined text budget', () => {
  const { entryLength, totalLength } = STUDIO_OUTPUT_LIMITS;
  const value = 'a'.repeat(entryLength - 2) + '🎬!';
  const code = compile(
    'parameter value as text\non frameEntered\n  repeat 8\n    put value\n  end repeat\nend',
  );
  const result = runBehavior(code, { value }, frame);
  if (!result.ok || !result.output) throw new Error('Expected output');
  expect(result.outputTruncated).toBe(true);
  expect(result.output[0].text).toBe('a'.repeat(entryLength - 2) + '…');
  expect(result.output.map(({ text }) => text).join('')).toHaveLength(totalLength);
});

it('keeps printing contextual to Studio handlers and rejects incomplete text edits', () => {
  for (const body of ['put', 'put 1 into', 'put 1 before x', 'put 1 after x']) {
    expect(compileStudioBehavior(`on frameEntered\n  ${body}\nend`)).toMatchObject({
      ok: false,
      error: { code: 'syntax', line: 2 },
    });
  }
  for (const version of [1, 2, 3]) {
    expect(compileBehavior('on connectionAdded\n  put "Hej"\nend', version)).toMatchObject({
      ok: false,
      error: { line: 2 },
    });
  }
});

it('keeps helper output before the put of the returned value', () => {
  const program = compile(
    'function f() as number\n  put 2\n  return 3\nend function\non frameEntered\n  put f()\nend',
  );
  expect(runBehavior(program, {}, frame)).toEqual({
    ok: true,
    actions: [],
    output: [
      { text: '2', line: 2, column: 3, functionName: 'f' },
      { text: '3', line: 6, column: 3 },
    ],
  });
});
