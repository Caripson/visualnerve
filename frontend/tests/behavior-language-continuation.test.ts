import { expect, it } from 'vitest';
import {
  BEHAVIOR_LIMITS,
  compileStudioBehavior,
  runBehavior,
  type BehaviorContinuation,
  type BehaviorStudioEvent,
} from '../src/behaviors/language';

const markerId = 'c0bf4708-5cc1-44ed-abff-193068dc6cfe';
const frame: BehaviorStudioEvent = {
  kind: 'frameEntered',
  sceneId: 'start',
  frame: 1,
  tick: 10,
  arrivalOrdinal: 1,
};
const bindings = { destination: markerId };
const play = { kind: 'playScoreMarker', markerId };

function handler(body: string, declarations = '') {
  const compiled = compileStudioBehavior(
    `parameter destination as text\n${declarations}\non frameEntered\n${body}\nend`,
    4,
    'frame',
  );
  if (!compiled.ok) throw new Error(compiled.error.message);
  return compiled.program;
}

function saved(result: ReturnType<typeof runBehavior>): BehaviorContinuation {
  if (!result.ok) throw new Error(result.error.message);
  if (!result.continuation) throw new Error('Expected to resume the handler.');
  const checkpoint = JSON.parse(JSON.stringify(result.continuation));
  expect(checkpoint).toEqual(result.continuation);
  return checkpoint;
}

it('resumes the actual branch with saved local values and current properties, globals and tick', () => {
  const code = handler(
    `  local ticks as list of number = []
  if event.tick == 10 then
    local caption as text = "first"
    set ticks to append(ticks, event.tick)
    set hits to hits + 1
    signal score "before"
    play marker destination
    set hits to hits + at(ticks, 1)
    set total to total + event.tick
    signal score caption
    play marker destination
    signal score "last"
  else
    signal score "wrong branch"
  end if
  play done`,
    'property hits as number = 0\nglobal total as number = 0',
  );
  const start = runBehavior(code, bindings, frame);
  expect(start).toMatchObject({
    actions: [{ signal: 'before' }, play],
    state: { hits: 1 },
  });
  const continuation = saved(start);
  expect(JSON.stringify(continuation)).not.toContain('wrong branch');
  const resume = () =>
    runBehavior(
      code,
      bindings,
      { ...frame, tick: 20 },
      {
        continuation,
        state: { hits: 5 },
        globals: { total: 3 },
      },
    );
  const middle = resume();
  expect(middle).toMatchObject({
    actions: [{ signal: 'first' }, play],
    state: { hits: 15 },
    globals: { total: 23 },
  });
  expect(resume()).toEqual(middle);
  const end = runBehavior(code, bindings, frame, { continuation: saved(middle) });
  expect(end).toMatchObject({ actions: [{ signal: 'last' }, { kind: 'playDone' }] });
  expect(end).not.toHaveProperty('continuation');
});

it('continues through nested repeats and else blocks without recounting or retesting them', () => {
  const code = handler(
    `  local n as number = 0
  repeat times
    repeat 2
      set n to n + 1
      local label as text = asText(n)
      if event.tick == 14 then
        signal score "unexpected"
      else
        play marker destination
        signal score label
      end if
    end repeat
  end repeat`,
    'global times as number = 2',
  );
  let result = runBehavior(code, bindings, frame);
  expect(result).toMatchObject({ actions: [play] });
  for (let n = 1; n <= 4; n++) {
    result = runBehavior(
      code,
      bindings,
      { ...frame, tick: 10 + n },
      {
        continuation: saved(result),
        globals: { times: 0 },
      },
    );
    expect(result).toMatchObject({ actions: [{ signal: String(n) }, ...(n === 4 ? [] : [play])] });
  }
  expect(result).not.toHaveProperty('continuation');
});

it('suspends on adjacent calls and omits the continuation at the last iteration', () => {
  const code = handler(`  play marker destination
  repeat 2
    if true then
      play marker destination
    end if
  end repeat`);
  const first = runBehavior(code, bindings, frame);
  const second = runBehavior(code, bindings, frame, { continuation: saved(first) });
  const last = runBehavior(code, bindings, frame, { continuation: saved(second) });
  for (const result of [first, second, last]) expect(result).toMatchObject({ actions: [play] });
  expect(last).not.toHaveProperty('continuation');
});

it.each([
  ['repeat 31\n  signal score "x"\nend repeat', 'signal score "y"', 'Too many actions'],
  [
    'repeat 30\n  signal score "x"\nend repeat',
    'send "x" to sprites [destination, destination]',
    'Too many actions',
  ],
  [
    'local x as number = 1\n' + 'set x to x\n'.repeat(BEHAVIOR_LIMITS.instructionsPerHandler - 2),
    'set x to x',
    'Too much work',
  ],
  [
    'local x as number = 1\nrepeat 32\n  set x to abs(x)\nend repeat',
    'set x to abs(x)',
    'Too many calls',
  ],
])('keeps the original handler budget across calls (case %#)', (before, after, message) => {
  const code = handler(`${before}\nplay marker destination\n${after}`);
  const continuation = saved(runBehavior(code, bindings, frame));
  expect(runBehavior(code, bindings, frame, { continuation })).toMatchObject({
    ok: false,
    error: { code: 'limit', message: expect.stringContaining(message) },
  });
});

it('resumes nested list and range iterations with saved bounds, list values and local slots', () => {
  const script = handler(`local limit as number = 2
local labels as list of text = ["A", "B"]
repeat with i = 1 to limit
  limit = 0
  repeat with label in labels
    if i = 2 then next repeat
    if label = "A" then
      labels = ["C"]
      play marker destination
    end if
    put label
  end repeat
  put i
end repeat
put i`);
  const previous = saved(runBehavior(script, bindings, frame));
  const resumed = () => runBehavior(script, bindings, frame, { continuation: previous });
  const result = resumed();
  expect(result).toMatchObject({
    ok: true,
    output: [{ text: 'A' }, { text: 'B' }, { text: '1' }, { text: '2' }, { text: '2' }],
  });
  expect(resumed()).toEqual(result);
});

it('retests a tail while condition against the latest event after play done', () => {
  const script = handler(`repeat while event.tick < 20
  put event.tick
  play marker destination
end repeat`);
  const first = saved(runBehavior(script, bindings, frame));
  const next = runBehavior(script, bindings, { ...frame, tick: 15 }, { continuation: first });
  expect(next).toMatchObject({ ok: true, output: [{ text: '15' }], actions: [play] });
  const last = runBehavior(script, bindings, { ...frame, tick: 20 }, { continuation: saved(next) });
  expect(last).toMatchObject({ ok: true, actions: [] });
  expect(last).not.toHaveProperty('continuation');
});

it('counts active list snapshots toward the saved local byte limit', () => {
  const code = handler(
    `repeat with word in [textValue, "end"]
  play marker destination
  put word
end repeat`,
    'parameter textValue as text',
  );
  const values = { ...bindings, textValue: '界'.repeat(BEHAVIOR_LIMITS.sourceLength - 8) };
  expect(runBehavior(code, values, frame)).toMatchObject({
    ok: false,
    error: { code: 'limit', message: expect.stringContaining('64 KiB') },
  });
});

it('bounds UTF-8 bytes for in-scope locals and avoids copying closed scopes or tail calls', () => {
  const locals = 'local a as text = textValue\nlocal b as text = textValue';
  const values = { ...bindings, textValue: '界'.repeat(BEHAVIOR_LIMITS.sourceLength) };
  const run = (body: string) =>
    runBehavior(handler(body, 'parameter textValue as text'), values, frame);
  expect(run(`${locals}\nplay marker destination\nplay done`)).toMatchObject({
    ok: false,
    error: { code: 'limit', message: expect.stringContaining('64 KiB') },
  });
  expect(run(`if true then\n${locals}\nend if\nplay marker destination\nplay done`)).toMatchObject({
    ok: true,
    continuation: { locals: [] },
  });
  expect(run(`${locals}\nplay marker destination`)).toMatchObject({ ok: true, actions: [play] });
});
