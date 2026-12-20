import { expect, it } from 'vitest';
import type {
  StudioRunCapture,
  StudioRuntimeIntent,
  StudioStageFieldIntent,
  StudioStageKeyIntent,
  StudioStagePointerIntent,
} from '../src/simulation/protocol';
import { createBasicModel } from '../src/simulation/examples';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import {
  evaluateStudioBehaviorTrial,
  studioBehaviorTraceTrialSeed,
} from '../src/studio/behavior-diagnostics';
import { emptyStudioProject } from '../src/studio/document';
import { isStudioStageFieldIntent } from '../src/studio/field-input';

const first = 'bb6b138a-ec74-47bf-9081-bac9490016f3';
const second = 'a383661c-1234-4a05-95f5-55e30e4e6d7f';

function fixture(
  text = '',
  scripts: { sprite?: string[]; movie?: string; cast?: string; autoTab?: boolean } = {},
): StudioRunCapture {
  const project = emptyStudioProject();
  project.scenes = [{ id: 'scene', name: 'Fields', frameCount: 12 }];
  project.cast = [
    {
      id: 'label',
      name: 'Label',
      content: {
        kind: 'text',
        text,
        editable: true,
        ...(scripts.autoTab !== undefined && { autoTab: scripts.autoTab }),
      },
    },
  ];
  project.sprites = [first, second].map((id) => ({
    id,
    name: id,
    castId: 'label',
    opacity: 1,
    transform: { xPx: 0, yPx: 0, widthPx: 40, heightPx: 10, rotationRad: 0 },
  }));
  const behaviorSources: { id: string; name: string; version: number; source: string }[] = [];
  function bind(source: string) {
    const id = 'script-' + behaviorSources.length;
    behaviorSources.push({ id, name: id, version: 4, source });
    return { id, definitionId: id, enabled: true, parameters: {} };
  }
  if (scripts.sprite)
    project.behaviorInstances = scripts.sprite.map((source) => ({
      ...bind(source),
      spriteId: first,
    }));
  if (scripts.cast) project.castBehaviors = [{ ...bind(scripts.cast), castId: 'label' }];
  if (scripts.movie) project.movieBehaviors = [bind(scripts.movie)];
  return {
    project,
    ...(behaviorSources.length && { behaviorSources }),
    model: createEmptySimulationModel(),
    options: { durationSeconds: 3, seed: 1, runId: 'fields' },
  };
}

function selection(
  start = 0,
  end = start,
  spriteId = first,
  action: 'focus' | 'select' | 'blur' = 'focus',
): StudioStageFieldIntent {
  return { kind: 'stage-field', spriteId, start, end, action };
}

function insert(
  text: string,
  input: 'paste' | 'composition' = 'paste',
): Extract<StudioStageFieldIntent, { action: 'insert' }> {
  return { kind: 'stage-field', spriteId: first, action: 'insert', text, input };
}

function key(
  key = 'a',
  code = 'KeyA',
  options: Partial<StudioStageKeyIntent> = {},
): StudioStageKeyIntent {
  return {
    kind: 'stage-key',
    spriteId: first,
    phase: 'down',
    key,
    code,
    shift: false,
    ctrl: false,
    meta: false,
    alt: false,
    repeat: false,
    ...options,
  };
}

function pointer(overrides: Partial<StudioStagePointerIntent> = {}): StudioStagePointerIntent {
  return {
    kind: 'stage-pointer',
    spriteId: first,
    phase: 'down',
    pointerType: 'mouse',
    button: 'primary',
    x: 5,
    y: 5,
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
    ...overrides,
  };
}

function start(capture = fixture()) {
  const run = new StudioWorkerRun(capture);
  const history = new StudioReplayHistory();
  const play = () => history.apply(run, { kind: 'studio-play' });
  const pause = () => history.apply(run, { kind: 'studio-pause' });
  const send = (intent: StudioRuntimeIntent) =>
    history.apply(run, { kind: 'studio-input', intent });
  const press = (intent: StudioStageKeyIntent) => {
    send(intent);
    send({ ...intent, phase: 'up', repeat: false });
  };
  const fields = () => run.state().behaviors!.fields!;
  const verify = () => {
    if (run.running) pause();
    const replay = history.prepare(run);
    let done = false;
    for (let i = 0; i < 20000 && !done; i++) done = replay.advance();
    expect(done).toBe(true);
    expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
  };
  play();
  return { run, play, pause, send, press, fields, verify };
}

it('edits each placement independently without scripts, including during Hold, and replays and resets', () => {
  const capture = fixture('A😀B');
  const { run, send, press, fields, verify } = start(capture);
  const before = fields();
  expect(before).toMatchObject({ focus: 'score', revision: 0 });
  expect(run.state().behaviors?.keyTargets).toEqual([first, second]);
  send({ kind: 'hold' });
  expect(send(selection(1, 3))).toBe(1);
  press(key('ä', 'Quote'));
  send(selection(2, 2, first, 'select'));
  press(key('🚀', 'KeyR'));
  run.advance(1);
  expect(run.state().score.held).toBe(true);
  expect(fields()).toEqual({
    focus: first,
    revision: 4,
    values: [
      { spriteId: first, text: 'Aä🚀B', start: 4, end: 4 },
      { spriteId: second, text: 'A😀B', start: 0, end: 0 },
    ],
  });
  expect(before.values[0].text).toBe('A😀B');
  expect(capture.project.cast[0].content).toMatchObject({ text: 'A😀B' });
  press(key('Backspace', 'Backspace'));
  send(selection(1, 1, second));
  press(key('Delete', 'Delete', { spriteId: second }));
  run.advance(2);
  expect(fields().values.map((v) => v.text)).toEqual(['AäB', 'AB']);
  verify();
  run.reset();
  expect(fields()).toEqual(before);
});

it('supports queued focus switches and REST blur without waiting for key releases', () => {
  const { run, send, fields, verify } = start();
  send(selection());
  send(key());
  send(selection(1, 1, first, 'blur'));
  send(selection(1));
  send(key());
  send(selection(0, 0, second));
  expect(() => send(key('b', 'KeyB'))).toThrow(/Focus/);
  send(key('a', 'KeyA', { spriteId: second }));
  run.advance(1);
  expect(fields().values.map((v) => v.text)).toEqual(['aa', 'a']);
  expect(fields().focus).toBe(second);
  send(selection(1, 1, second, 'blur'));
  run.advance(2);
  expect(fields().focus).toBe('score');
  expect(run.state().behaviors?.keyboard?.heldCodes).toEqual([]);
  send(selection(1, 1, second));
  send(key('a', 'KeyA', { spriteId: second }));
  run.advance(3);
  expect(fields().values[1].text).toBe('aa');
  verify();
});

it('rejects unknown, unfocused, malformed, split-surrogate and oversized input before the journal', () => {
  const { run, send, pause, play, fields } = start(fixture('A😀'));
  expect(() => send(key())).toThrow(/Focus/);
  expect(() => send(insert('x'))).toThrow(/Focus/);
  expect(() => send(selection(0, 0, first, 'select'))).toThrow(/Focus/);
  expect(() => send(selection(0, 0, 'unknown'))).toThrow(/editable/);
  for (const [a, b] of [
    [-1, 1],
    [1, 0],
    [0.2, 1],
    [2, 2],
    [0, 2],
    [4, 4],
  ]) {
    expect(() => send(selection(a, b))).toThrow(expect.objectContaining({ status: 422 }));
  }
  pause();
  expect(() => send(selection())).toThrow(/live/);
  play();
  expect(run.state().inputs).toHaveLength(0);
  send(selection());
  for (const invalid of ['', 'a'.repeat(65), '😀'.repeat(33), '\r', '\0', '\udfff']) {
    expect(() => send(insert(invalid))).toThrow(expect.objectContaining({ status: 422 }));
  }
  expect(isStudioStageFieldIntent({ ...insert('a'), input: 'unknown' })).toBe(false);
  expect(isStudioStageFieldIntent({ ...insert('a'), source: 'paste' })).toBe(false);
  expect(isStudioStageFieldIntent({ ...selection(), text: 'secret' })).toBe(false);
  run.advance(1);
  expect(run.state().inputs).toHaveLength(1);
  expect(fields().values[0].text).toEqual('A😀');
});

it('edits only after all matching handlers pass, and exposes the new value and caret to keyup', () => {
  const script = `global observed as text = ""
global caret as number = 0
on spriteKey
  if event.phase == "up" then
    set observed to fieldText(fieldFocus())
    set caret to fieldStart(event.spriteId) + fieldEnd(event.spriteId)
  end if
  pass
end`;
  const movie = `global seen as text = ""
on primaryKey
  set seen to fieldFocus()
  pass
end
on movieKey
  pass
end`;
  const { run, send, press, fields, verify } = start(
    fixture('Hi', { movie, sprite: [script], cast: 'on castKey\n  pass\nend' }),
  );
  send(selection(2));
  press(key());
  run.advance(1);
  const state = run.state();
  expect(state.behaviorFault).toBeUndefined();
  expect(fields().values[0].text).toBe('Hia');
  expect(state.behaviors?.globals).toMatchObject({ observed: 'Hia', caret: 6, seen: first });
  const traces = state.behaviors!.trace.filter((row) => row.outcome === 'handled');
  expect(traces.map((row) => row.event.kind)).toEqual([
    'primaryKey',
    'spriteKey',
    'castKey',
    'movieKey',
    'primaryKey',
    'spriteKey',
    'castKey',
    'movieKey',
  ]);
  expect(traces[0].fields).toEqual({ focus: first, values: [] });
  expect(traces[1].fields).toBeUndefined();
  expect(traces[5].fields).toEqual({ focus: first, values: [fields().values[0]] });
  verify();
});

it('applies each pasted or composed scalar through the key chain and keeps the original composite journal', () => {
  const script = `on spriteKey
  if event.key == "x" then
    stopEvent
  else
    pass
  end if
end`;
  const { run, send, fields, verify } = start(fixture('old', { sprite: [script] }));
  const actions = [selection(0, 3), insert('xå\n\t😀'), insert('xé', 'composition')];
  for (const action of actions) send(action);
  run.advance(1);
  const state = run.state();
  expect(state.behaviorFault).toBeUndefined();
  expect(state.inputs.map(({ intent }) => intent)).toEqual(actions);
  expect(fields().values[0]).toMatchObject({ text: 'å\n\t😀é', start: 6, end: 6 });
  expect(fields().revision).toBe(8);
  expect(state.behaviors?.keyboard).toEqual({ heldCodes: [], lastCode: 'Convert', lastKey: 'é' });
  const trace = state.behaviors!.trace.filter((row) => row.outcome === 'handled');
  expect(trace).toHaveLength(14);
  expect(trace[0]).toMatchObject({
    event: { phase: 'down', key: 'x', code: 'Paste' },
    propagation: 'stopEvent',
  });
  expect(trace.at(-1)).toMatchObject({
    event: { phase: 'up', key: 'é', code: 'Convert' },
    propagation: 'pass',
  });
  verify();
});

it('lets a consuming sprite peer block default editing even when its sibling passes', () => {
  const { run, send, press, fields } = start(
    fixture('old', {
      sprite: [
        'on spriteKey\n  pass\nend',
        'on spriteKey\n  set fieldText of sprite to "filtered"\nend',
      ],
    }),
  );
  send(selection(0, 3));
  press(key());
  run.advance(1);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(fields().values[0]).toMatchObject({ text: 'filtered', start: 8, end: 8 });
  expect(fields().revision).toBe(4);
});

it('limits editing to text keys, uses automatic Tab navigation by default and respects the UTF-16 limit', () => {
  for (const autoTab of [undefined, false]) {
    const { run, send, press, fields } = start(fixture('', { autoTab }));
    send(selection());
    for (const modifier of ['alt', 'meta', 'ctrl']) press(key('a', 'KeyA', { [modifier]: true }));
    press(key('ArrowDown', 'ArrowDown'));
    press(key('Enter', 'Enter'));
    press(key('Tab', 'Tab'));
    send(key('z', 'KeyZ'));
    send(key('z', 'KeyZ', { repeat: true }));
    run.advance(1);
    expect(fields().values[0].text).toBe(autoTab === false ? '\n\tzz' : '\nzz');
  }
  const { run, send, press, fields } = start(fixture('x'.repeat(16_383)));
  send(selection(16_383));
  press(key('😀', 'KeyA'));
  press(key());
  press(key());
  run.advance(1);
  expect(fields().values[0].text).toBe('x'.repeat(16_383) + 'a');
});

it('honors script focus changes, disabled input, cancellations and stale text ranges', () => {
  const movie = `on movieStarted
  set fieldFocus to "${first}"
end
on movieKey
  if event.key == "a" then
    set fieldFocus to "disabled"
  else
    set fieldFocus to "${first}"
  end if
  pass
end`;
  const { run, send, fields, verify } = start(fixture('', { movie }));
  run.advance(0);
  expect(fields().focus).toBe(first);
  send(key());
  run.advance(1);
  expect(fields().focus).toBe('disabled');
  expect(fields().values[0].text).toBe('');
  expect(run.state().behaviors?.keyboard?.heldCodes).toEqual([]);
  expect(run.state().behaviors?.keyTargets).toEqual(['']);
  expect(() => send(selection())).toThrow(/active/);
  expect(() => send(key())).toThrow(/active/);
  send(key('b', 'KeyB', { spriteId: '' }));
  run.advance(2);
  expect(fields().focus).toBe(first);
  send(key('z', 'KeyZ'));
  send(key('', '', { spriteId: '', phase: 'cancel' }));
  run.advance(3);
  expect(fields().focus).toBe(first);
  expect(fields().values[0].text).toBe('z');
  send(key());
  run.advance(4);
  expect(fields().focus).toBe('disabled');
  verify();
});

it('drops field focus and held reservations when a span exits, without erasing its text', () => {
  const capture = fixture();
  capture.project.channels = [{ id: 'channel', sceneId: 'scene', name: 'Fields' }];
  capture.project.spans = [
    { id: 'visible', channelId: 'channel', spriteId: first, firstFrame: 0, endFrame: 1 },
    { id: 'again', channelId: 'channel', spriteId: first, firstFrame: 2, endFrame: 3 },
  ];
  const { run, send, fields, verify } = start(capture);
  send(selection());
  send(key());
  run.advance(100);
  expect(fields().focus).toBe('score');
  expect(run.state().behaviors!.keyTargets).toEqual([second]);
  expect(run.state().behaviors!.keyboard?.heldCodes).toEqual([]);
  expect(() => send(selection())).toThrow(/active/);
  run.advance(200);
  send(selection(1));
  send(key());
  run.advance(201);
  expect(fields().values[0].text).toBe('aa');
  verify();
});

it('faults explicitly at the source handler when a paste exceeds the per-tick handler budget', () => {
  const { run, send, fields, verify } = start(
    fixture('', { sprite: ['on spriteKey\n  pass\nend'] }),
  );
  send(selection());
  send(insert('a'.repeat(64)));
  send(insert('b'.repeat(64)));
  send(insert('c'));
  run.advance(1);
  expect(run.state().behaviorFault).toMatchObject({
    line: 1,
    event: { kind: 'spriteKey', key: 'c' },
    message: expect.stringMatching(/256 Behavior handlers/),
  });
  expect(fields().values[0].text).toBe('a'.repeat(64) + 'b'.repeat(64));
  expect(run.state().behaviors!.keyboard?.heldCodes).toEqual([]);
  verify();
});

it('revalidates selections after script replacement and still releases a blurred field', () => {
  const script = `on spriteKey
  set fieldText of sprite to "🎹"
end`;
  const { run, send, fields, verify } = start(fixture('', { sprite: [script] }));
  send(selection());
  send(key());
  // An optimistic "a" ends at 1, but the actual replacement has two UTF-16 units.
  send(selection(1, 1, first, 'select'));
  send(selection(1, 1, first, 'blur'));
  run.advance(1);
  expect(fields().focus).toBe('score');
  expect(fields().values[0]).toMatchObject({ text: '🎹', start: 2, end: 2 });
  expect(run.state().behaviors?.keyboard?.heldCodes).toEqual([]);
  send(selection(2));
  send(key());
  run.advance(2);
  verify();
});

it('pauses and resumes queued field operations without relatching held keys', () => {
  const { run, send, pause, play, fields, verify } = start();
  send(selection());
  send(key());
  pause();
  expect(fields().values[0].text).toBe('');
  play();
  run.advance(1);
  expect(fields().values[0].text).toBe('a');
  expect(run.state().behaviors?.keyboard?.heldCodes).toEqual([]);
  send(key());
  run.advance(2);
  expect(fields().values[0].text).toBe('aa');
  verify();
});

it('restarts keyboard inactivity for an insertion, but never for selection alone', () => {
  const { run, send, verify } = start(
    fixture('', {
      movie: `global elapsed as number = 0
on movieStarted
  set timeout to 1 ms using keyboard
end
on timeOut
  set elapsed to elapsed + 1
end`,
    }),
  );
  run.advance(2);
  send(selection());
  send(insert('😀'));
  run.advance(3);
  expect(run.state().behaviors?.inactivity?.dueTick).toBe(6);
  run.advance(5);
  send(selection(0, 2, first, 'select'));
  run.advance(6);
  expect(run.state().behaviors?.globals?.elapsed).toBe(1);
  verify();
});

it('diagnoses a script attempting to focus an inactive placement at the requesting statement', () => {
  const capture = fixture('', {
    movie: `on movieStarted
  set fieldFocus to "${first}"
end`,
  });
  capture.project.channels = [{ id: 'channel', sceneId: 'scene', name: 'Fields' }];
  capture.project.spans = [
    { id: 'later', channelId: 'channel', spriteId: first, firstFrame: 1, endFrame: 2 },
  ];
  const { run, fields, verify } = start(capture);
  run.advance(0);
  expect(run.state().behaviorFault).toMatchObject({
    line: 2,
    column: 3,
    event: { kind: 'movieStarted' },
    message: expect.stringMatching(/active editable/),
  });
  expect(fields().focus).toBe('score');
  verify();
});

function cut(start: number, end: number) {
  return { kind: 'stage-field', spriteId: first, action: 'cut', start, end } as const;
}

it('cuts only the confirmed selection through one Delete/Cut pair and replays its pending checkpoint', () => {
  const { run, send, play, fields, verify } = start(
    fixture('A😀B', {
      movie: `on movieStarted
  set timeout to 1 ms using keyboard
end`,
      sprite: ['on spriteKey\n  pass\nend'],
    }),
  );
  run.advance(2);
  expect(() => send(cut(1, 3))).toThrow(/Focus/);
  send(selection());
  expect(() => send(cut(0, 0))).toThrow(expect.objectContaining({ status: 422 }));
  expect(() => send(cut(1, 2))).toThrow(expect.objectContaining({ status: 422 }));
  expect(() => send(cut(1, 3))).toThrow(/exact range/);
  send(selection(1, 3, first, 'select'));
  send(cut(1, 3));
  verify();
  play();
  run.advance(3);
  const state = run.state();
  expect(fields().values[0]).toEqual({ spriteId: first, text: 'AB', start: 1, end: 1 });
  expect(fields().revision).toBe(3);
  expect(state.behaviors?.keyboard?.heldCodes).toEqual([]);
  expect(state.behaviors?.inactivity?.dueTick).toBe(6);
  expect(state.inputs.at(-1)).toEqual({ tick: 3, sequence: 3, intent: cut(1, 3) });
  expect(
    state.behaviors?.trace.filter((row) => row.event.kind === 'spriteKey').map((row) => row.event),
  ).toMatchObject([
    { key: 'Delete', code: 'Cut', phase: 'down' },
    { key: 'Delete', code: 'Cut', phase: 'up' },
  ]);
  verify();
});

it('does not delete after scripts absorb Cut, replace the field, or switch focus and back', () => {
  for (const [body, expected] of [
    ['stopEvent', 'abcd'],
    ['set fieldText of sprite to "ABCD"\n    pass', 'ABCD'],
    [`set fieldFocus to "${second}"\n    set fieldFocus to "${first}"\n    pass`, 'abcd'],
  ]) {
    const { run, send, fields, verify } = start(
      fixture('abcd', {
        sprite: [
          `on spriteKey
  if event.phase == "down" then
    ${body}
  end if
end`,
        ],
      }),
    );
    send(selection(1, 3));
    send(cut(1, 3));
    run.advance(1);
    expect(run.state().behaviorFault).toBeUndefined();
    expect(fields().values[0].text).toBe(expected);
    verify();
  }
});

it('invalidates a queued cut when an earlier script replaces the text even at matching offsets', () => {
  const { run, send, press, fields, verify } = start(
    fixture('abcd', {
      sprite: [
        `on spriteKey
  if event.code == "KeyA" then
    set fieldText of sprite to "ABCD"
  end if
  pass
end`,
      ],
    }),
  );
  send(selection());
  send(key('Cut', 'Cut'));
  send(selection(1, 3, first, 'select'));
  expect(() => send(cut(1, 3))).toThrow(/Release held/);
  send(key('Cut', 'Cut', { phase: 'up' }));
  press(key());
  send(selection(1, 3, first, 'select'));
  send(cut(1, 3));
  run.advance(1);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(fields().values[0]).toMatchObject({ text: 'ABCD', start: 1, end: 3 });
  expect(run.state().behaviors?.keyboard?.lastCode).toBe('KeyA');
  send(cut(1, 3));
  run.advance(2);
  expect(fields().values[0].text).toBe('AD');
  verify();
});

it('protects the copied text across pending edits, stale renders and rapid repeated cuts', () => {
  const { run, send, press, fields, verify } = start(fixture('abcd'));
  send(selection());
  const copied = { ...cut(0, 1), observedRevision: fields().revision };
  press(key('z', 'KeyZ'));
  send(selection(0, 1, first, 'select'));
  send(copied);
  run.advance(1);
  expect(fields().values[0].text).toBe('zabcd');
  expect(() => send(copied)).toThrow(expect.objectContaining({ status: 409 }));
  expect(() => send({ ...copied, observedRevision: fields().revision + 1 })).toThrow(
    /current Stage text/,
  );
  const updated = { ...copied, observedRevision: fields().revision };
  send(updated);
  send(selection(0, 1, first, 'select'));
  send(updated);
  run.advance(2);
  expect(fields().values[0].text).toBe('abcd');
  verify();
});

it('permits a cut through selection and other placement changes without recording clipboard data', () => {
  const { run, send, press, fields, verify } = start(fixture('abcd'));
  const copied = { ...cut(0, 1), observedRevision: fields().revision };
  send(selection(0, 0, second));
  press(key('q', 'KeyQ', { spriteId: second }));
  send(selection(0, 1));
  run.advance(1);
  for (const invalid of [-1, 0.1, null, undefined, '0', 2 ** 53])
    expect(isStudioStageFieldIntent({ ...copied, observedRevision: invalid })).toBe(false);
  for (const invalid of [selection(), insert('Q')])
    expect(isStudioStageFieldIntent({ ...invalid, observedRevision: 0 })).toBe(false);
  expect(isStudioStageFieldIntent({ ...copied, text: 'a' })).toBe(false);
  send(copied);
  run.advance(2);
  expect(fields().values.map((entry) => entry.text)).toEqual(['bcd', 'qabcd']);
  expect(run.state().inputs.at(-1)?.intent).toEqual(copied);
  verify();
});

it('does not cut different text at optimistic offsets after a pending edit was consumed', () => {
  const { run, send, press, fields, verify } = start(
    fixture('abcd', {
      sprite: [
        `on spriteKey
  if event.code == "KeyA" then
    stopEvent
  else
    pass
  end if
end`,
      ],
    }),
  );
  send(selection());
  press(key('z', 'KeyA'));
  send(selection(0, 1, first, 'select'));
  send(cut(0, 1));
  run.advance(1);
  expect(fields().values[0].text).toBe('abcd');
  verify();
});

it('replays the Director cde selection, keeps adjacent formatting and isolates a second placement', () => {
  const capture = fixture('abcdefg', {
    sprite: [
      `global chosen as text = ""
global weight as text = ""
on spriteKey
  if event.phase == "down" then
    if event.key == "s" then
      set fieldSelection of sprite to 2, 5
    else
      set chosen to selectedText(event.spriteId)
      set weight to selectionStyle(event.spriteId,"fontWeight")
      set selectedText of sprite to "🌎"
    end if
    stopEvent
  else
    pass
  end if
end`,
    ],
  });
  const style = {
    fontWeight: 'normal',
    fontSizePx: 15.5,
    color: '#294642',
    background: 'transparent',
    textAlign: 'center',
  } as const;
  const runs = [
    { start: 0, end: 2, color: '#1133ff' },
    { start: 2, end: 5, fontWeight: 'bold', fontStyle: 'italic' },
    { start: 5, end: 7, fontSizePx: 19 },
  ] as const;
  capture.project.cast[0].content = { kind: 'text', text: 'abcdefg', editable: true, style, runs };
  const { run, send, press, fields, verify } = start(capture);
  const before = fields();
  send(selection());
  press(key('s', 'KeyS'));
  run.advance(1);
  expect(fields().values[0]).toMatchObject({ text: 'abcdefg', start: 2, end: 5, runs });
  press(key('r', 'KeyR'));
  run.advance(2);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(run.state().behaviors?.globals).toMatchObject({ chosen: 'cde', weight: 'bold' });
  expect(fields().values[0]).toEqual({
    spriteId: first,
    text: 'ab🌎fg',
    start: 4,
    end: 4,
    style: { fontWeight: 'normal', fontSizePx: 15.5, color: '#294642' },
    runs: [runs[0], { ...runs[1], end: 4 }, { ...runs[2], start: 4, end: 6 }],
  });
  expect(fields().values[1]).toEqual(before.values[1]);
  const sample = run
    .state()
    .behaviors?.trace.find(
      (row) =>
        row.event.kind === 'spriteKey' &&
        row.event.phase === 'down' &&
        row.event.key === 'r' &&
        row.outcome === 'handled',
    );
  expect(sample?.fields?.values).toEqual([{ ...before.values[0], start: 2, end: 5 }]);
  expect(capture.project.cast[0].content).toMatchObject({ text: 'abcdefg', runs });
  verify();
  run.reset();
  expect(fields()).toEqual(before);
});

it('uses a collapsed selection for insertion, deletion and selection after rewriting the entire field', () => {
  const capture = fixture('out', {
    sprite: [
      `on spriteKey
  if event.phase == "down" then
    set fieldText of sprite to "å😀x"
    set fieldSelection of sprite to 1, 3
    set selectedText of sprite to ""
    set fieldSelection of sprite to 1, 1
    set selectedText of sprite to "🇸🇪"
    stopEvent
  else
    pass
  end if
end`,
    ],
  });
  capture.project.cast[0].content = {
    kind: 'text',
    text: 'out',
    style: { color: '#112233' },
    runs: [{ start: 0, end: 3, fontStyle: 'italic' }],
    editable: true,
  };
  const { run, send, press, fields, verify } = start(capture);
  send(selection());
  press(key());
  run.advance(1);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(fields().values[0]).toEqual({
    spriteId: first,
    text: 'å🇸🇪x',
    start: 5,
    end: 5,
    style: { color: '#112233' },
  });
  verify();
});

it('leaves the field unchanged when a later script selection splits an inserted pair', () => {
  const { run, send, press, fields } = start(
    fixture('abcd', {
      sprite: [
        `on spriteKey
  set fieldSelection of sprite to 1, 3
  set selectedText of sprite to "🌎"
  set fieldSelection of sprite to 2, 2
end`,
      ],
    }),
  );
  send(selection());
  press(key());
  run.advance(1);
  expect(run.state().behaviorFault).toMatchObject({
    line: 4,
    column: 3,
    message: expect.stringMatching(/Unicode/),
  });
  expect(fields().values[0]).toEqual({ spriteId: first, text: 'abcd', start: 0, end: 0 });
});

it('never cuts the substitute range when a script changes the selection during Delete', () => {
  const { run, send, fields, verify } = start(
    fixture('abcd', {
      sprite: [
        `on spriteKey
  if event.phase == "down" then
    set fieldSelection of sprite to 0, 1
  end if
  pass
end`,
      ],
    }),
  );
  send(selection(2, 4));
  send(cut(2, 4));
  run.advance(1);
  expect(fields().values[0]).toMatchObject({ text: 'abcd', start: 0, end: 1 });
  verify();
});

it('reserves read-only siblings when a placement alone declares a text field', () => {
  const capture = fixture();
  capture.project.cast[0].content = { kind: 'text', text: 'Proof' };
  capture.project.sprites[0].editable = true;
  const { run, send, press, fields, verify } = start(capture);
  expect(run.state().behaviors!.keyTargets).toEqual([first]);
  expect(fields().values[1]).toMatchObject({ text: 'Proof', editable: false });
  expect(() => send(selection(0, 0, second))).toThrow(/active/);
  send(selection(0, 5));
  press(key());
  run.advance(1);
  expect(fields().values.map((value) => value.text)).toEqual(['a', 'Proof']);
  verify();
});

it('keeps styled values and ranges separate when locking one placement then both, and drops held keys', () => {
  const capture = fixture('Draft', {
    sprite: [
      `on spriteActivated
  if fieldEditable(event.spriteId) then
    set editable of sprite to false
  else
    set editable of member to true
  end if
end
on spriteKey
  if event.key == "Enter" then
    set editable of member to false
    pass
  else
    pass
  end if
end`,
    ],
  });
  const runs = [{ start: 0, end: 5, fontWeight: 'bold' }] as const;
  capture.project.cast[0].content = { kind: 'text', text: 'Draft', editable: true, runs };
  capture.project.sprites[1].editable = false;
  const { run, send, fields, verify } = start(capture);
  const initial = fields();
  const activate = () => send({ kind: 'sprite-activate', spriteId: first, input: 'api' });
  send(selection(0, 5));
  send(key('z', 'KeyZ'));
  run.advance(1);
  expect(run.state().behaviors!.keyboard!.heldCodes).toEqual(['KeyZ']);
  activate();
  run.advance(2);
  expect(fields().focus).toBe('score');
  expect(run.state().behaviors!.keyboard!.heldCodes).toEqual([]);
  expect(run.state().behaviors!.keyTargets).toEqual([]);
  expect(fields().values[0]).toMatchObject({
    text: 'z',
    start: 1,
    end: 1,
    editable: false,
    runs: [{ ...runs[0], end: 1 }],
  });
  expect(fields().values[1]).toEqual(initial.values[1]);
  expect(() => send(selection())).toThrow(/active/);
  expect(() => send(key('z', 'KeyZ', { repeat: true }))).toThrow(/active/);
  activate();
  run.advance(3);
  expect(run.state().behaviors!.keyTargets).toEqual([first, second]);
  send(selection(1, 4, second));
  send(selection(0, 1));
  send(key('Enter', 'Enter'));
  send(selection(0, 0, second));
  run.advance(4);
  expect(fields().focus).toBe('score');
  expect(fields().values).toMatchObject([
    { text: 'z', start: 0, end: 1, editable: false },
    { text: 'Draft', start: 1, end: 4, editable: false, runs },
  ]);
  expect(run.state().behaviors!.keyboard!.heldCodes).toEqual([]);
  verify();
  run.reset();
  expect(fields()).toEqual(initial);
});

it('drops queued edits across a lock and immediate unlock, even if a script returns focus', () => {
  const { run, send, fields, verify } = start(
    fixture('Hi', {
      sprite: [
        `on spriteKey
  if event.phase == "down" then
    set editable of sprite to false
    set editable of sprite to true
    set fieldFocus to event.spriteId
  end if
  pass
end`,
      ],
    }),
  );
  send(selection(1, 2));
  send(insert('XYZ'));
  send(selection(0, 1, first, 'select'));
  send(key('f', 'KeyF'));
  run.advance(1);
  expect(fields().focus).toBe(first);
  expect(fields().values[0]).toEqual({ spriteId: first, text: 'Hi', start: 1, end: 2 });
  expect(run.state().behaviors!.keyboard!.heldCodes).toEqual([]);
  expect(run.state().behaviors!.trace.filter((row) => row.outcome === 'handled')).toHaveLength(1);
  verify();
});

it('restores a member change at span exit, retaining script edits to the locked field', () => {
  const capture = fixture('Draft', {
    sprite: [
      `on spriteActivated
  set editable of member to true
  set editable of sprite to false
  set fieldText of sprite to "Set"
  set fieldSelection of sprite to 1, 3
  set selectedText of sprite to "aved"
end`,
    ],
  });
  capture.project.sprites[0].editable = false;
  capture.project.channels = [{ id: 'channel', sceneId: 'scene', name: 'Fields' }];
  capture.project.spans = [
    { id: 'visible', channelId: 'channel', spriteId: first, firstFrame: 0, endFrame: 1 },
    { id: 'again', channelId: 'channel', spriteId: first, firstFrame: 2, endFrame: 3 },
  ];
  const { run, send, fields, verify } = start(capture);
  send({ kind: 'sprite-activate', spriteId: first, input: 'api' });
  run.advance(1);
  expect(fields().values[0]).toMatchObject({ text: 'Saved', start: 5, end: 5, editable: false });
  run.advance(100);
  expect(() => send(selection())).toThrow(/active/);
  run.advance(200);
  expect(fields().values[0]).toEqual({ spriteId: first, text: 'Saved', start: 5, end: 5 });
  send(selection(5));
  send(key());
  run.advance(201);
  expect(fields().values[0].text).toBe('Saveda');
  verify();
});

it.each([1, 2])('keeps spriteExited locks out of a new span starting at frame %i', (firstFrame) => {
  const capture = fixture('Draft', {
    sprite: [
      `on spriteExited
  set editable of member to true
  set editable of sprite to false
end`,
    ],
  });
  capture.project.sprites[1].editable = false;
  capture.project.channels = [{ id: 'channel', sceneId: 'scene', name: 'Fields' }];
  capture.project.spans = [
    { id: 'visible', channelId: 'channel', spriteId: first, firstFrame: 0, endFrame: 1 },
    { id: 'again', channelId: 'channel', spriteId: first, firstFrame, endFrame: 4 },
  ];
  const { run, send, fields, verify } = start(capture);
  send(selection());
  send(key());
  run.advance(100);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(fields().values[1].editable).not.toBe(false);
  expect(run.state().behaviors!.trace).toContainEqual(
    expect.objectContaining({ outcome: 'conflict' }),
  );
  if (firstFrame === 1) {
    expect(fields().focus).toBe(first);
    expect(run.state().behaviors!.keyboard!.heldCodes).toEqual(['KeyA']);
  }
  run.advance(200);
  expect(run.state().behaviors!.keyTargets).toEqual([first, second]);
  verify();
});

it('validates field glyphs against live UTF-16 text, words and hard lines before admission', () => {
  const { run, send, fields, verify } = start(
    fixture('a\n🚀 ok', { movie: 'on moviePointer\n  select mouseChar\nend' }),
  );
  const hit = pointer({ charIndex: 3, wordIndex: 2, lineIndex: 2, observedRevision: 0 });
  for (const invalid of [
    { charIndex: 2 }, // Line break
    { charIndex: 4 }, // Low surrogate
    { charIndex: 5 }, // Space
    { charIndex: 8 }, // Past the end
    { wordIndex: 1 },
    { lineIndex: 1 },
    { lineIndex: undefined },
    { charIndex: 0, wordIndex: 0, lineIndex: 0 },
    { hitSpriteId: second, inside: true },
    { spriteId: '' },
    { observedRevision: -1 },
    { observedRevision: 0.5 },
  ]) {
    expect(() => send({ ...hit, ...invalid })).toThrow(expect.objectContaining({ status: 422 }));
  }
  expect(() => send({ ...hit, observedRevision: 1 })).toThrow(
    expect.objectContaining({ status: 409 }),
  );
  send(hit);
  run.advance(1);
  expect(run.state().inputs).toHaveLength(1);
  expect(fields().values[0]).toMatchObject({ start: 2, end: 4 });
  send(pointer({ phase: 'up', charIndex: 0, wordIndex: 0, lineIndex: 0 }));
  run.advance(2);
  expect(fields().values[0]).toMatchObject({ start: 2, end: 4 });
  expect(run.state().behaviors!.inputState).not.toHaveProperty('charIndex');
  verify();
});

it.each([0, undefined])(
  'delivers a queued release without stale glyphs after an earlier insert at the same tick (revision %s)',
  (observedRevision) => {
    const { run, send, fields, verify } = start(
      fixture('abcd', {
        movie: `on moviePointer
  if event.phase == "up" then
    select mouseWord
  end if
end`,
      }),
    );
    const down = pointer({
      charIndex: 2,
      wordIndex: 1,
      lineIndex: 1,
      ...(observedRevision !== undefined && { observedRevision }),
    });
    send(selection());
    send(down);
    run.advance(1);
    expect(run.state().behaviors!.inputState).toMatchObject({ button: 'primary', charIndex: 2 });
    const up = { ...down, phase: 'up' } as const;
    expect(send(insert('X'))).toBe(2);
    expect(send(up)).toBe(2);
    run.advance(2);
    expect(fields().values[0]).toMatchObject({ text: 'Xabcd', start: 1, end: 1 });
    const { inputs, behaviors } = run.state();
    expect(inputs.at(-1)?.intent).toEqual(up);
    expect(behaviors!.inputState).toMatchObject({ button: 'none', spriteId: first });
    expect(behaviors!.trace.at(-1)).toMatchObject({
      outcome: 'handled',
      event: { kind: 'moviePointer', phase: 'up', charIndex: 0, wordIndex: 0, lineIndex: 0 },
    });
    for (const index of ['charIndex', 'wordIndex', 'lineIndex'])
      expect(behaviors!.inputState).not.toHaveProperty(index);
    verify();
  },
);

it('invalidates only the edited placement’s current glyph while preserving the original press and trace', () => {
  const { run, send, fields, verify } = start(
    fixture('one two', {
      movie: 'property ordinal as number = 0\non moviePointer\n  set ordinal to mouseWord()\nend',
    }),
  );
  const hit = pointer({ charIndex: 5, wordIndex: 2, lineIndex: 1, observedRevision: 0 });
  send(hit);
  run.advance(1);
  const sample = run.state().behaviors!.inputState!;
  expect(sample).toMatchObject({
    spriteId: first,
    clickSpriteId: first,
    charIndex: 5,
    wordIndex: 2,
  });
  send(selection(0, 0, second));
  send({ ...insert('A'), spriteId: second });
  run.advance(2);
  expect(run.state().behaviors!.inputState).toEqual(sample);
  send(selection(7));
  send(insert('B'));
  run.advance(3);
  const current = run.state().behaviors!;
  expect(fields().values.map((v) => v.text)).toEqual(['one twoB', 'Aone two']);
  expect(current.inputState).toMatchObject({
    spriteId: first,
    clickSpriteId: first,
    clickTick: 1,
    button: 'primary',
    x: 5,
    y: 5,
  });
  for (const index of ['charIndex', 'wordIndex', 'lineIndex'])
    expect(current.inputState).not.toHaveProperty(index);
  const press = current.trace.find(({ event }) => event.kind === 'moviePointer');
  expect(press?.inputState).toMatchObject({ charIndex: 5, wordIndex: 2, lineIndex: 1 });
  expect(() => send(hit)).toThrow(expect.objectContaining({ status: 409 }));
  send({ ...hit, phase: 'up', observedRevision: fields().revision });
  run.advance(4);
  expect(run.state().behaviors!.inputState).toMatchObject({ button: 'none', charIndex: 5 });
  verify();
});

it('reuses the hit and delimiter sampled by a keyboard handler on another placement in isolated trials', () => {
  const capture = fixture('A🪐Bb', {
    movie: `on startMovie
  set itemDelimiter to "🪐"
end
on movieKey
  if event.phase == "down" then
    select mouseItem
    set itemDelimiter to "|"
  end if
end`,
  });
  const { run, send, press, fields, verify } = start(capture);
  send(selection(0, 0, second));
  send(pointer({ charIndex: 4, wordIndex: 1, lineIndex: 1 }));
  run.advance(1);
  expect(run.state().behaviors!.itemDelimiter).toBe('🪐');
  press(key('F2', 'F2', { spriteId: second }));
  run.advance(2);
  const view = run.state().behaviors!;
  expect(view.itemDelimiter).toBe('|');
  expect(fields().values).toMatchObject([
    { spriteId: first, start: 3, end: 5 },
    { spriteId: second, start: 0, end: 0 },
  ]);
  const entry = view.trace.find(
    ({ event, outcome }) =>
      event.kind === 'movieKey' && event.phase === 'down' && outcome === 'handled',
  )!;
  const seed = studioBehaviorTraceTrialSeed(entry, capture.behaviorSources![0], 1, {});
  expect(seed).toMatchObject({
    event: { spriteId: second },
    inputState: { spriteId: first, charIndex: 4 },
    itemDelimiter: '🪐',
  });
  const selectionEffect = { kind: 'setFieldSelection', spriteId: first, start: 3, end: 5 };
  const change = { kind: 'setItemDelimiter', delimiter: '|' };
  expect(evaluateStudioBehaviorTrial(seed)).toMatchObject({
    ok: true,
    itemDelimiter: '🪐',
    effects: [selectionEffect, change],
  });
  expect(evaluateStudioBehaviorTrial({ ...seed, itemDelimiter: '\t' })).toMatchObject({
    ok: true,
    itemDelimiter: '\t',
    effects: [{ ...selectionEffect, start: 0 }, change],
  });
  for (const itemDelimiter of ['', 'ab', '\n', '\u0080', '\udfff']) {
    expect(evaluateStudioBehaviorTrial({ ...seed, itemDelimiter })).toMatchObject({
      ok: false,
      stage: 'parameters',
      path: 'itemDelimiter',
    });
  }
  expect(run.state().behaviors).toEqual(view);
  verify();
  run.reset();
  expect(run.state().behaviors!.itemDelimiter).toBe(',');
});

it('releases the previous field’s keys even if a pending focus change is invalidated by a lock', () => {
  const { run, send, press, fields, verify } = start(
    fixture('Shared', { sprite: ['on spritePointer\n  set editable of sprite to false\nend'] }),
  );
  send(selection(0, 0, second));
  send(key('a', 'KeyA', { spriteId: second }));
  run.advance(1);
  expect(run.state().behaviors!.keyboard!.heldCodes).toEqual(['KeyA']);
  send(pointer());
  send(selection());
  run.advance(2);
  expect(fields().focus).toBe(second);
  expect(fields().values[0].editable).toBe(false);
  expect(run.state().behaviors!.keyboard!.heldCodes).toEqual([]);
  press(key('a', 'KeyA', { spriteId: second }));
  run.advance(3);
  expect(fields().values[1].text).toBe('aaShared');
  verify();
});

it('flushes queued edits while keeping field focus and the key that requested the flush', () => {
  const { run, send, fields, verify } = start(
    fixture('abc', {
      movie: `on startMovie
  set keyDownScript to "accept"
end
on primaryKey "accept"
  flushInputEvents()
  pass
end`,
    }),
  );
  send(selection(3));
  send(key('x', 'KeyX'));
  send(insert('suppressed'));
  send(key('x', 'KeyX', { phase: 'up' }));
  send(selection(0, 0, second));
  run.advance(1);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(fields().values[0].text).toBe('abcx');
  expect(fields().focus).toBe(second);
  expect(run.state().inputs.map((entry) => !!entry.flushed)).toEqual([
    false,
    false,
    true,
    true,
    false,
  ]);
  verify();
});

it('switches clipboard commands for the entire movie without blocking typing, selections or composition', () => {
  const { run, send, press, fields, verify } = start(
    fixture('abcd', {
      movie: `on primaryKey
  if event.phase == "down" and event.code == "F2" then
    if editShortCutsEnabled() then
      set editShortCutsEnabled to false
    else
      set editShortCutsEnabled to true
    end if
  else
    pass
  end if
end`,
    }),
  );
  const toggle = (spriteId: string) => press(key('F2', 'F2', { spriteId }));
  expect(run.state().behaviors?.editShortCutsEnabled).toBe(true);
  send(selection(1, 3));
  send(insert('6'));
  run.advance(1);
  expect(fields().values[0].text).toBe('a6d');
  toggle(first);
  // These have already been admitted when F2 disables the clipboard.
  send(selection(0, 1, second));
  send({ ...cut(0, 1), spriteId: second });
  send({ ...insert('DROP'), spriteId: second });
  run.advance(2);
  expect(run.state().behaviors?.editShortCutsEnabled).toBe(false);
  expect(fields().values[1]).toMatchObject({ text: 'abcd', start: 0, end: 1 });
  for (const id of [second, first]) {
    send(selection(0, 1, id));
    expect(() => send({ ...insert('REJECT'), spriteId: id })).toThrow(
      expect.objectContaining({ status: 409 }),
    );
    expect(() => send({ ...cut(0, 1), spriteId: id })).toThrow(
      expect.objectContaining({ status: 409 }),
    );
  }
  send(insert('å', 'composition'));
  press(key('t', 'KeyT'));
  run.advance(3);
  expect(fields().values[0].text).toBe('åt6d');
  expect(JSON.stringify(run.state().inputs)).not.toContain('REJECT');
  send(selection(0, 1, second));
  toggle(second);
  run.advance(4);
  expect(run.state().behaviors?.editShortCutsEnabled).toBe(true);
  expect(
    run
      .state()
      .behaviors?.trace.filter((t) => t.editShortCutsEnabled !== undefined)
      .map((t) => t.editShortCutsEnabled),
  ).toContain(false);
  send({ ...cut(0, 1), spriteId: second });
  send({ ...insert('é'), spriteId: second });
  run.advance(5);
  expect(fields().values.map((v) => v.text)).toEqual(['åt6d', 'ébcd']);
  toggle(second);
  run.advance(6);
  expect(run.state().behaviors?.editShortCutsEnabled).toBe(false);
  verify();
  run.reset();
  expect(run.state().behaviors?.editShortCutsEnabled).toBe(true);
});

it.each(['Paste', 'Cut'])(
  'lets a %s handler disable the default operation and retires its key',
  (code) => {
    const { run, send, fields, verify } = start(
      fixture('abc', {
        sprite: [
          `on spriteKey
  if event.phase == "down" and event.code == "${code}" then
    set editShortCutsEnabled to false
  end if
  pass
end`,
        ],
      }),
    );
    send(selection(0, 2));
    send(code === 'Paste' ? insert('XYZ') : cut(0, 2));
    run.advance(1);
    const state = run.state().behaviors!;
    expect(state.editShortCutsEnabled).toBe(false);
    expect(state.keyboard?.heldCodes).toEqual([]);
    expect(
      state.trace
        .filter((t) => t.outcome === 'handled')
        .map((t) => 'phase' in t.event && t.event.phase),
    ).toEqual(['down', 'up']);
    expect(fields().values[0]).toMatchObject({ text: 'abc', start: 0, end: 2 });
    verify();
  },
);

it.each([true, false])(
  'keeps raw clipboard keys separate from validated edits when enabled is %s',
  (enabled) => {
    const { run, send, press, fields, verify } = start(
      fixture('abcd', {
        movie: `on startMovie
  set editShortCutsEnabled to ${enabled}
end
on movieKey
  pass
end`,
      }),
    );
    run.advance(0);
    send(selection(1, 3));
    press(key('Delete', 'Cut'));
    press(key('x', 'Paste'));
    press(key('Backspace', 'Copy'));
    // Admission's range check must also project the original text.
    send(selection(1, 4, first, 'select'));
    run.advance(1);
    expect(fields().values[0]).toMatchObject({ text: 'abcd', start: 1, end: 4 });
    expect(run.state().behaviors?.keyboard).toMatchObject({ heldCodes: [], lastCode: 'Copy' });
    press(key('Delete', 'Delete'));
    run.advance(2);
    expect(fields().values[0].text).toBe('a');
    verify();
  },
);

const fieldLines = { lineTops: [0, 14, 30, 50, 67, 80, 95, 112, 130], height: 36, maxTop: 110 };
function observation(top: number, scrollRevision: number, observedRevision = 0, spriteId = first) {
  return { kind: 'stage-field-scroll', spriteId, top, scrollRevision, observedRevision } as const;
}

it('defers startMovie scrolling until the actual wrapped layout arrives, preserving the field selection and the second placement', () => {
  const { run, send, fields, verify } = start(
    fixture('0123456789', {
      movie: `on startMovie
    scrollByLine "${first}", 2
    set scrollTop of "${first}" to 14
    scrollByPage "${first}", 1
    scrollByLine "${first}", 1
 end`,
    }),
  );
  run.advance(0);
  expect(run.state().behaviors?.observeFieldScroll).toBe(true);
  expect(fields().values[0]).toMatchObject({
    scrollTop: 0,
    scrollRevision: 0,
    scrollMeasured: false,
  });
  expect(() => send(observation(0, 0))).toThrow(expect.objectContaining({ status: 409 }));
  send(selection(2, 5));
  send({ ...observation(0, 0), layout: fieldLines });
  send({ ...observation(21, 0, 0, second), layout: fieldLines });
  run.advance(1);
  expect(fields()).toMatchObject({
    focus: first,
    values: [
      { start: 2, end: 5, scrollTop: 67, scrollRevision: 1, scrollMeasured: true },
      { start: 0, end: 0, scrollTop: 21, scrollRevision: 1, scrollMeasured: true },
    ],
  });
  expect(fields().scrollLayouts).toEqual([2, 3]);
  expect(() => send(observation(111, 1))).toThrow(expect.objectContaining({ status: 422 }));
  expect(() => send(observation(2, 0))).toThrow(expect.objectContaining({ status: 409 }));
  send(observation(20, 1, fields().revision));
  run.advance(2);
  expect(fields().values[0]).toMatchObject({ start: 2, end: 5, scrollTop: 20 });
  verify();
  run.reset();
  expect(fields().values[0]).toMatchObject({
    scrollTop: 0,
    scrollRevision: 0,
    scrollMeasured: false,
  });
});

it('ignores a queued obsolete viewport after scripted changes, remeasures text and records no contents in scroll input', () => {
  const { run, send, fields, verify } = start(
    fixture('0123456789', {
      sprite: [
        `on spritePointer
   scrollByLine sprite, 1
 end`,
      ],
    }),
  );
  run.advance(0);
  send({ ...observation(0, 0), layout: fieldLines });
  send(selection(0, 2));
  run.advance(1);
  const old = observation(30, 1, fields().revision);
  send(pointer());
  send(old);
  run.advance(2);
  expect(fields().values[0]).toMatchObject({
    scrollTop: 14,
    scrollRevision: 2,
    scrollMeasured: true,
  });
  expect(fields().scrollLayouts).toEqual([1, 0]);
  expect(() => send(old)).toThrow(expect.objectContaining({ status: 409 }));
  const at = observation(21, 2, fields().revision);
  // Pasting three characters goes through the field key pipeline three times.
  send(insert('New'));
  send(at);
  run.advance(3);
  expect(fields().values[0]).toMatchObject({
    text: 'New23456789',
    scrollTop: 14,
    scrollRevision: 5,
    scrollMeasured: false,
  });
  expect(fields().scrollLayouts).toEqual([0, 0]);
  expect(() => send({ ...at, layout: fieldLines })).toThrow(
    expect.objectContaining({ status: 409 }),
  );
  send({
    ...observation(5, 5, fields().revision),
    layout: { lineTops: [0, 20], height: 35, maxTop: 5 },
  });
  run.advance(4);
  expect(fields().values[0]).toMatchObject({ scrollMeasured: true, scrollTop: 5 });
  const history = run.state().inputs.filter(({ intent }) => intent.kind === 'stage-field-scroll');
  expect(history).toHaveLength(4);
  expect(JSON.stringify(history)).not.toContain('0123456789');
  verify();
});

it('observes scroll only in opted-in live runs and supports locked fields without changing focus', () => {
  const plain = start(fixture('abcdef'));
  const layout = { lineTops: [0, 15, 28], maxTop: 17, height: 24 };
  const sample = { ...observation(0, 0), layout };
  expect(() => plain.send(sample)).toThrow(expect.objectContaining({ status: 409 }));
  expect(plain.run.state().inputs).toEqual([]);
  const capture = fixture('abcdef', {
    movie: `on startMovie
   scrollByLine "${first}", 1
 end`,
  });
  capture.project.sprites[0].editable = false;
  const { run, send, pause, play, fields, verify } = start(capture);
  run.advance(0);
  pause();
  expect(() => send(sample)).toThrow(expect.objectContaining({ status: 409 }));
  play();
  expect(() =>
    send({ ...sample, layout: { ...layout, lineTops: [0, 1, 2, 3, 4, 5, 6, 7] } }),
  ).toThrow(expect.objectContaining({ status: 422 }));
  send(sample);
  run.advance(1);
  expect(fields()).toMatchObject({
    focus: 'score',
    values: [
      { spriteId: first, editable: false, scrollTop: 15, scrollMeasured: true },
      { spriteId: second, scrollTop: 0, scrollMeasured: false },
    ],
  });
  verify();
});

it('reads independent layouts of the same Cast member, invalidates one on edit, and retains the original trace for trials and replay', () => {
  const capture = fixture('Nine words in a little box', {
    movie: `global narrow as number = -1
global wide as number = -1
global visibleRow as number = -1
on startMovie
  set narrow to lineCount("${first}")
end
on moviePointer
  set narrow to lineCount("${first}")
  set wide to lineCount("${second}")
  set visibleRow to locVToLinePos("${first}", scrollTop("${first}"))
end`,
  });
  capture.project.sprites[1].transform.widthPx = 140;
  const { run, send, fields, verify } = start(capture);
  const globals = () => run.state().behaviors?.globals;
  run.advance(0);
  expect(globals()).toMatchObject({ narrow: 0 });
  expect(run.state().behaviors?.observeFieldScroll).toBe(true);
  const narrow = { height: 24, maxTop: 60, lineTops: [0, 14, 42, 70], lastLineHeight: 14 };
  const wide = { height: 24, maxTop: 8, lineTops: [0, 14], lastLineHeight: 18 };
  send({ ...observation(42, 0), layout: narrow });
  send({ ...observation(0, 0, 0, second), layout: wide });
  send(pointer());
  run.advance(1);
  expect(globals()).toMatchObject({ narrow: 4, wide: 2, visibleRow: 3 });
  const traced = run
    .state()
    .behaviors!.trace.find((t) => t.outcome === 'handled' && t.event.kind === 'moviePointer')!;
  expect(traced.fields?.values).toMatchObject([
    { spriteId: first, layout: narrow },
    { spriteId: second, layout: wide },
  ]);
  send(selection(0, 5));
  send(insert('New'));
  send(pointer());
  run.advance(2);
  expect(globals()).toMatchObject({ narrow: 0, wide: 2, visibleRow: 0 });
  expect(fields().scrollLayouts).toEqual([0, 2]);
  const reflow = { height: 24, maxTop: 18, lineTops: [0, 14, 28], lastLineHeight: 14 };
  send({
    ...observation(14, fields().values[0].scrollRevision!, fields().revision),
    layout: reflow,
  });
  send(pointer());
  run.advance(3);
  expect(globals()).toMatchObject({ narrow: 3, wide: 2, visibleRow: 2 });
  const seed = studioBehaviorTraceTrialSeed(traced, capture.behaviorSources![0], 1, {});
  expect(evaluateStudioBehaviorTrial(seed)).toMatchObject({
    ok: true,
    globals: { narrow: 4, wide: 2, visibleRow: 3 },
  });
  expect(globals()).toMatchObject({ narrow: 3, wide: 2, visibleRow: 2 });
  verify();
});

it('measures a requested static label without admitting editing or recording unrelated text', () => {
  const capture = fixture('ABC', {
    movie: `global index as number = 0
on moviePointer
  set index to pointToChar("${first}",point(5,5))
end`,
  });
  capture.project.cast[0].content = { kind: 'text', text: 'ABC' };
  const { run, send, fields, verify } = start(capture);
  run.advance(0);
  expect(fields()).toMatchObject({
    observeTextPoints: true,
    pointOnlyIds: [first],
    values: [{ spriteId: first, editable: false }],
  });
  expect(() => send(selection())).toThrow(expect.objectContaining({ status: 422 }));
  const layout = {
    lineTops: [0],
    height: 10,
    maxTop: 0,
    box: [40, 10, 0, 0, 40, 10],
    glyphs: [0, 1, 1, 10, 9],
  };
  expect(() => send({ ...observation(0, 0, 0, second), layout })).toThrow(
    expect.objectContaining({ status: 422 }),
  );
  expect(() =>
    send({ ...observation(0, 0), layout: { ...layout, glyphs: [3, 1, 1, 10, 9] } }),
  ).toThrow(expect.objectContaining({ status: 422 }));
  send({ ...observation(0, 0), layout });
  send(pointer());
  run.advance(1);
  expect(fields().focus).toBe('score');
  expect(run.state().behaviors?.globals).toMatchObject({ index: 1 });
  verify();
});

it('captures only one field with its entry geometry when both spatial and text reads run', () => {
  const capture = fixture('ABC', {
    movie: `global label as text = ""
global index as number = 0
on moviePointer
  set index to pointToChar("${first}",point(5,5))
  set label to fieldText("${first}")
  local line as number = lineCount("${first}")
end`,
  });
  const { run, send, verify } = start(capture);
  run.advance(0);
  const layout = {
    lineTops: [0],
    height: 10,
    maxTop: 0,
    box: [40, 10, 0, 0, 40, 10],
    glyphs: [0, 1, 1, 10, 9],
  };
  send({ ...observation(0, 0), layout });
  send(pointer());
  run.advance(1);
  const traced = run
    .state()
    .behaviors!.trace.find((t) => t.outcome === 'handled' && t.event.kind === 'moviePointer')!;
  expect(traced.fields?.values).toMatchObject([
    { spriteId: first, layout, stageQuad: [0, 0, 40, 0, 40, 10, 0, 10] },
  ]);
  send(selection(0, 3));
  send(insert('New'));
  send(pointer());
  run.advance(2);
  expect(run.state().behaviors?.globals).toMatchObject({ label: 'New', index: -1 });
  const seed = studioBehaviorTraceTrialSeed(traced, capture.behaviorSources![0], 1, {});
  expect(evaluateStudioBehaviorTrial(seed)).toMatchObject({
    ok: true,
    globals: { label: 'ABC', index: 1 },
  });
  verify();
});

it('pastes only accepted characters with their original offsets, including unmarked gaps and links', () => {
  const script = `on spriteKey
  if event.key == "x" then
    stopEvent
  else
    pass
  end if
end`;
  const capture = fixture('AB', { sprite: [script] });
  const runs = [{ start: 0, end: 2, link: 'Old', color: '#111111' }];
  capture.project.cast[0].content = { kind: 'text', text: 'AB', editable: true, runs };
  const { run, send, fields, verify } = start(capture);
  const incoming = [
    { start: 0, end: 3, link: 'New', fontWeight: 'bold' as const },
    { start: 5, end: 7, color: '#654321' },
  ];
  const paste = { ...insert('x😀 x\tÅ'), runs: incoming };
  send(selection(1));
  send(paste);
  // Changing the caller's payload after admission must not change replay.
  incoming[0].link = 'Other';
  run.advance(1);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(fields().values[0]).toMatchObject({
    text: 'A😀 \tÅB',
    start: 6,
    end: 6,
    runs: [
      { ...runs[0], end: 1 },
      { start: 1, end: 3, link: 'New', fontWeight: 'bold' },
      { start: 4, end: 6, color: '#654321' },
      { ...runs[0], start: 6, end: 7 },
    ],
  });
  expect(fields().values[1]).toMatchObject({ text: 'AB', runs });
  expect(run.state().inputs[1].intent).toMatchObject({ runs: [{ link: 'New' }, incoming[1]] });
  verify();
});

it('preflights the queued selection and every pasted prefix before reaching the run limit', () => {
  const text = 'AB'.repeat(128);
  const runs = Array.from({ length: 128 }, (_, i) => ({
    start: i * 2,
    end: i * 2 + 1,
    link: 'Mark',
  }));
  const capture = fixture(text);
  capture.project.cast[0].content = { kind: 'text', text, editable: true, runs };
  const { run, send, fields, verify } = start(capture);
  send(selection(text.length));
  const paste = { ...insert('q'), runs: [{ start: 0, end: 1, link: 'Added' }] };
  expect(() => send(paste)).toThrow(expect.objectContaining({ status: 422 }));
  send(selection(0, 1, first, 'select'));
  send(paste);
  run.advance(1);
  expect(fields().values[0].runs).toHaveLength(128);
  expect(fields().values[0].runs![0].link).toBe('Added');
  verify();
});

it('rejects invalid pasted ranges, surrogate splits, overlapping links and styles on composition', () => {
  const { send } = start();
  send(selection());
  const run = { start: 0, end: 2, link: 'Hello' };
  for (const runs of [
    null,
    undefined,
    [],
    [{ ...run, end: 1 }],
    [{ ...run, link: '' }],
    [run, run],
    [{ ...run, href: 'https://example.org' }],
  ]) {
    const action = { ...insert('🌍'), runs };
    expect(isStudioStageFieldIntent(action)).toBe(false);
  }
  expect(() => send({ ...insert('🌍', 'composition'), runs: [run] })).toThrow(
    expect.objectContaining({ status: 422 }),
  );
  expect(isStudioStageFieldIntent({ ...selection(), runs: [run] })).toBe(false);
});

it('moves formatted text between two live sprites through fieldHTML and fieldRTF without changing Cast', () => {
  const script = `on spriteKey
  if event.phase == "down" then
    if event.key == "r" then
      set fieldRTF of sprite to fieldRTF("${second}")
    else
      set fieldHTML of sprite to fieldHTML("${second}")
    end if
  end if
end`;
  const capture = fixture('Old', { sprite: [script] });
  const { run, press, send, fields, verify } = start(capture);
  const runs = [
    { start: 0, end: 2, color: '#16984a', link: 'Guide' },
    { start: 3, end: 4, fontStyle: 'italic' as const },
  ];
  send(selection(0, 3, second));
  send({ ...insert('🌍 Å'), spriteId: second, runs });
  send(selection(0, 3));
  press(key('h', 'KeyH'));
  run.advance(1);
  const value = { text: '🌍 Å', start: 4, end: 4, runs };
  expect(run.state().behaviorFault).toBeUndefined();
  expect(fields().values[0]).toMatchObject(value);
  press(key('r', 'KeyR'));
  run.advance(2);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(fields().values[0]).toMatchObject(value);
  expect(capture.project.cast[0].content).toEqual({ kind: 'text', text: 'Old', editable: true });
  verify();
});

it('captures a proof before a later edit even if both arrive before the next Score tick', () => {
  const script = `on spriteActivated
  set fieldHTML of sprite to fieldHTML("${second}")
end`;
  const { run, send, fields, press, verify } = start(fixture('Draft', { sprite: [script] }));
  run.advance(0);
  send(selection(0, 5, second));
  send({ ...insert('One'), spriteId: second });
  const click = () => send({ kind: 'sprite-activate', spriteId: first, input: 'pointer' });
  expect(click()).toBe(1);
  send(selection(0, 3, second, 'select'));
  send({ ...insert('Two'), spriteId: second });
  run.advance(1);
  expect(fields().values.map((field) => field.text)).toEqual(['One', 'One']);
  run.advance(2);
  expect(fields().values.map((field) => field.text)).toEqual(['One', 'Two']);
  expect(click()).toBe(3);
  press({ ...key('!', 'Digit1'), spriteId: second });
  run.advance(4);
  expect(fields().values.map((field) => field.text)).toEqual(['Two', 'Two!']);
  expect(run.state().behaviorFault).toBeUndefined();
  verify();
});

it('keeps edits after their proof when a paused Explore change moves pending inputs', () => {
  const script = `on spriteActivated
  set fieldRTF of sprite to fieldRTF("${second}")
end`;
  const capture = fixture('Old', { sprite: [script] });
  capture.model = createBasicModel({ particles: 1 });
  capture.project.exploreControls = [
    {
      id: 'route',
      label: 'Route',
      unit: '',
      help: '',
      target: { kind: 'edge-enabled', edgeId: 'source-work' },
      input: { kind: 'boolean', initial: true },
    },
  ];
  const { run, send, fields, play, pause, verify } = start(capture);
  run.advance(0);
  send({ kind: 'sprite-activate', spriteId: first, input: 'api' });
  send(selection(0, 3, second));
  send({ ...insert('New'), spriteId: second });
  pause();
  const through = send({ kind: 'explore-set', controlId: 'route', value: false });
  play();
  run.advance(through + 2);
  expect(fields().values.map((field) => field.text)).toEqual(['Old', 'New']);
  verify();
});
