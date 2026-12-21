import { expect, it } from 'vitest';
import type {
  StudioRunCapture,
  StudioRuntimeIntent,
  StudioStageKeyIntent,
} from '../src/simulation/protocol';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { studioKeyWarning } from '../src/simulation/studio-input-limits';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { emptyStudioProject } from '../src/studio/document';
import { StudioPhysicsRuntime } from '../src/studio/physics-runtime';

const actor = 'bb6b138a-ec74-47bf-9081-bac9490016f3';
const twin = 'a383661c-1234-4a05-95f5-55e30e4e6d7f';
const append = (tag: string) => `set route to concat(route, "${tag}")`;
const pass = (tag: string) => `${append(tag)}\npass\n${append('X')}`;

function fixture({
  primary = [],
  sprite = [],
  cast = [],
  frame = [],
  movie = [],
  script,
}: {
  primary?: string[];
  sprite?: string[];
  cast?: string[];
  frame?: string[];
  movie?: string[];
  script?: string;
}) {
  const project = emptyStudioProject();
  project.scenes = [{ id: 'scene', name: 'Keyboard', frameCount: 12 }];
  project.cast = [{ id: 'label', name: 'Label', content: { kind: 'text', text: 'Press' } }];
  project.sprites = [actor, twin].map((id) => ({
    id,
    name: id,
    castId: 'label',
    opacity: 1,
    transform: { xPx: 0, yPx: 0, widthPx: 40, heightPx: 10, rotationRad: 0 },
  }));
  const behaviorSources: { id: string; name: string; version: number; source: string }[] = [];
  function bind(kind: string, index: number, body: string) {
    const id = `${kind}-${index}`;
    const source =
      kind === 'script'
        ? body
        : `global route as text = ""
on ${kind}Key
  ${body}
end`;
    behaviorSources.push({ id, name: id, version: 4, source });
    return { id, definitionId: id, enabled: true, parameters: {} };
  }
  project.behaviorInstances = sprite.map((body, i) => ({
    ...bind('sprite', i, body),
    spriteId: actor,
  }));
  project.castBehaviors = cast.map((body, i) => ({ ...bind('cast', i, body), castId: 'label' }));
  project.frameBehaviors = frame.map((body, i) => ({
    ...bind('frame', i, body),
    sceneId: 'scene',
    frame: 0,
  }));
  project.movieBehaviors = [
    ...primary.map((body, i) => bind('primary', i, body)),
    ...movie.map((body, i) => bind('movie', i, body)),
  ];
  if (script) project.movieBehaviors.push(bind('script', 0, script));
  return {
    project,
    behaviorSources,
    model: createEmptySimulationModel(),
    options: { durationSeconds: 3, seed: 1, runId: 'keys' },
  } satisfies StudioRunCapture;
}

function key(ch = 'A', overrides: Partial<StudioStageKeyIntent> = {}): StudioStageKeyIntent {
  return {
    kind: 'stage-key',
    spriteId: '',
    phase: 'down',
    key: ch.toLowerCase(),
    code: `${/\d/.test(ch) ? 'Digit' : 'Key'}${ch}`,
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
    repeat: false,
    ...overrides,
  };
}
const cancel = key('', { phase: 'cancel', code: '' });
const pointer = {
  kind: 'stage-pointer',
  spriteId: '',
  phase: 'down',
  button: 'primary',
  pointerType: 'mouse',
  x: 3,
  y: 9,
  shift: false,
  ctrl: false,
  alt: false,
  meta: false,
} as const;
const fresh = { heldCodes: [], lastKey: '', lastCode: '' };

function start(capture: StudioRunCapture) {
  const run = new StudioWorkerRun(capture, StudioPhysicsRuntime);
  const history = new StudioReplayHistory();
  const play = () => history.apply(run, { kind: 'studio-play' });
  const pause = () => history.apply(run, { kind: 'studio-pause' });
  const send = (intent: StudioRuntimeIntent) =>
    history.apply(run, { kind: 'studio-input', intent });
  const verify = () => {
    if (run.running) pause();
    const replay = history.prepare(run);
    let done = false;
    for (let i = 0; i < 20000 && !done; i++) done = replay.advance();
    expect(done).toBe(true);
    expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
  };
  play();
  return { run, history, play, pause, send, verify };
}

it('delivers primary, focused sprite peers, Cast, live frame and movie with full key data', () => {
  const capture = fixture({
    primary: [pass('P')],
    sprite: [pass('S'), append('s')],
    cast: [pass('C')],
    frame: [pass('F')],
    movie: [
      `if event.shift == true and event.meta == false and event.ctrl == false and event.alt == true then
  set route to concat(route, event.key)
end if`,
    ],
  });
  capture.project.channels = [{ id: 'labels', sceneId: 'scene', name: 'Labels' }];
  capture.project.spans = [
    { id: 'visible', channelId: 'labels', spriteId: actor, firstFrame: 0, endFrame: 1 },
  ];
  capture.project.behaviorInstances![0].spanId = 'visible';
  const { run, send, verify } = start(capture);
  expect(run.state().behaviors).toMatchObject({ keyTargets: ['', actor, twin], keyboard: fresh });
  const hit = key('A', { spriteId: actor, key: 'Å', shift: true, alt: true });
  expect(send(hit)).toBe(1);
  run.advance(1);
  const state = run.state();
  expect(state.behaviorFault).toBeUndefined();
  expect(state.behaviors?.globals?.route).toBe('PSsCFÅ');
  const handlers = state.behaviors!.trace.filter((row) => row.outcome === 'handled');
  expect(handlers.map((row) => [row.instanceId, row.propagation])).toEqual([
    ['primary-0', 'pass'],
    ['sprite-0', 'pass'],
    ['sprite-1', undefined],
    ['cast-0', 'pass'],
    ['frame-0', 'pass'],
    ['movie-0', undefined],
  ]);
  for (const row of handlers) {
    expect(row.message).toBeUndefined();
    expect(row.keyboard).toEqual({ heldCodes: ['KeyA'], lastKey: 'Å', lastCode: 'KeyA' });
    expect(row.event).toEqual({
      ...hit,
      kind: row.event.kind,
      sceneId: 'scene',
      frame: 0,
      tick: 1,
      arrivalOrdinal: 1,
      castId: 'label',
      spanId: 'visible',
      bodyId: '',
    });
  }
  run.advance(100);
  send(key('A', { phase: 'up', spriteId: actor }));
  run.advance(101);
  expect(run.state().behaviors?.globals?.route).toBe('PSsCFÅ');
  expect(run.state().behaviors?.keyboard).toEqual({
    heldCodes: [],
    lastKey: 'Å',
    lastCode: 'KeyA',
  });
  verify();
});

it.each([
  { sprite: [append('S'), append('s')], expected: 'Ss' },
  { sprite: [pass('S'), `stopEvent\n${append('!')}`, append('x')], expected: 'S!' },
  { sprite: [], expected: 'C' },
])(
  'consumes at the first matching tier and keeps stopEvent local to a single key ($expected)',
  ({ sprite, expected }) => {
    const { run, send, verify } = start(
      fixture({ sprite, cast: [append('C')], frame: [append('F')], movie: [append('M')] }),
    );
    send(key('A', { spriteId: actor }));
    send(cancel);
    run.advance(1);
    const state = run.state();
    expect(state.behaviors?.globals?.route).toBe(expected + 'F');
    expect(state.behaviors?.keyboard).toEqual({ heldCodes: [], lastKey: 'a', lastCode: 'KeyA' });
    expect(state.behaviors?.trace.at(-1)?.event).toMatchObject({
      kind: 'frameKey',
      phase: 'cancel',
      spriteId: '',
      key: '',
      code: '',
    });
    verify();
  },
);

// Director MX Lingo Dictionary pp. 329 and 333. The attachment determines
// the delivery tier. Use just one shared definition for all requested tiers.
function bindClassic(
  capture: ReturnType<typeof fixture>,
  source: string,
  ...scopes: ('sprite' | 'cast' | 'frame' | 'movie')[]
) {
  const definitionId = 'keys-' + capture.behaviorSources.length;
  capture.behaviorSources.push({ id: definitionId, name: definitionId, version: 4, source });
  const { project } = capture;
  for (const scope of scopes) {
    const binding = { id: scope + '-' + definitionId, definitionId, enabled: true, parameters: {} };
    if (scope === 'sprite') project.behaviorInstances!.unshift({ ...binding, spriteId: actor });
    if (scope === 'cast') project.castBehaviors!.unshift({ ...binding, castId: 'label' });
    if (scope === 'frame')
      project.frameBehaviors!.unshift({ ...binding, sceneId: 'scene', frame: 0 });
    if (scope === 'movie') project.movieBehaviors!.unshift(binding);
  }
}

const focus = { kind: 'stage-field', action: 'focus', spriteId: actor, start: 0, end: 0 } as const;
const pressA = key('A', { spriteId: actor });
const releaseA = { ...pressA, phase: 'up' } as const;

it('runs each classic phase once per attachment, before and after the edit, and replays it', () => {
  const capture = fixture({ primary: ['put event.phase\npass'] });
  capture.project.cast[0].content = { kind: 'text', text: 'bc', editable: true };
  bindClassic(
    capture,
    `on keyDown
  put fieldText(event.spriteId)
  pass
end keyDown
on keyUp
  put fieldText(event.spriteId)
  pass
end keyUp`,
    'sprite',
    'cast',
    'frame',
    'movie',
  );
  const { run, send, verify } = start(capture);
  expect(run.state().behaviors?.keyTargets).toEqual(['', actor, twin]);
  expect(() => send(pressA)).toThrow(/Focus/);
  send(focus);
  send(pressA);
  run.advance(send(releaseA));
  const state = run.state();
  expect(state.behaviorFault).toBeUndefined();
  expect(state.behaviors?.fields?.values.map((v) => v.text)).toEqual(['abc', 'bc']);
  const output = state.behaviors!.output!;
  const order = ['primaryKey', 'spriteKey', 'castKey', 'frameKey', 'movieKey'];
  expect(output.map((row) => row.event)).toEqual([...order, ...order]);
  expect(output.map((row) => row.text)).toEqual([
    'down',
    'bc',
    'bc',
    'bc',
    'bc',
    'up',
    'abc',
    'abc',
    'abc',
    'abc',
  ]);
  expect(output.map((row) => row.line)).toEqual([3, 2, 2, 2, 2, 3, 6, 6, 6, 6]);
  verify();
});

it('lets absent phases pass through to lower tiers and consumes only the handled phase', () => {
  const capture = fixture({});
  capture.project.cast[0].content = { kind: 'text', text: '', editable: true };
  bindClassic(capture, 'on keyUp\n put "released"\n stopEvent\nend', 'sprite');
  bindClassic(capture, 'on keyDown\n put "pressed"\n if the key = "a" then pass\nend', 'cast');
  bindClassic(
    capture,
    'on keyDown\n put the key\n pass\nend\non keyUp\n put "unexpected"\nend',
    'movie',
  );
  const { run, send, verify } = start(capture);
  send(focus);
  for (const letter of ['A', 'B']) {
    send(key(letter, { spriteId: actor }));
    send(key(letter, { spriteId: actor, phase: 'up' }));
  }
  run.advance(1);
  const state = run.state().behaviors!;
  expect(state.output?.map((row) => row.text)).toEqual([
    'pressed',
    'a',
    'released',
    'pressed',
    'released',
  ]);
  expect(state.fields?.values[0].text).toBe('a');
  expect(state.trace.filter((row) => row.propagation === 'stopEvent')).toHaveLength(2);
  verify();
});

it('honors primary interception before classic navigation and never treats cancel as keyUp', () => {
  const capture = fixture({
    primary: ['if event.phase = "down" and event.key = "a" then stopEvent\npass'],
  });
  bindClassic(
    capture,
    `on keyDown
  go to frame 3
end keyDown
on keyUp
  go to frame 7
end keyUp`,
    'movie',
  );
  const { run, send, verify } = start(capture);
  run.advance(send(key('A')));
  expect(run.state().score.arrivalOrdinal).toBe(1);
  run.advance(send(cancel));
  expect(run.state().score.arrivalOrdinal).toBe(1);
  run.advance(send(key('B')));
  expect(run.state().score).toMatchObject({ arrivalOrdinal: 2, position: { frame: 3 } });
  run.advance(send(key('B', { phase: 'up' })));
  expect(run.state().score).toMatchObject({ arrivalOrdinal: 3, position: { frame: 7 } });
  verify();
});

it.each([
  { command: `set fieldFocus to "${twin}"`, expectedFocus: twin },
  { command: 'set editable of sprite to false', expectedFocus: 'score' },
])(
  'rechecks the field before the next classic handler after $command',
  ({ command, expectedFocus }) => {
    const capture = fixture({ frame: ['put "frame"'] });
    capture.project.cast[0].content = { kind: 'text', text: 'before', editable: true };
    bindClassic(capture, `on keyDown\n  ${command}\n  pass\nend`, 'sprite');
    bindClassic(capture, 'on keyDown\n put "lost focus"\nend', 'cast');
    const { run, send, verify } = start(capture);
    send(focus);
    run.advance(send(pressA));
    const state = run.state();
    expect(state.behaviorFault).toBeUndefined();
    expect(state.behaviors?.fields?.focus).toBe(expectedFocus);
    expect(state.behaviors?.fields?.values.map((row) => row.text)).toEqual(['before', 'before']);
    expect(state.behaviors?.output?.map((row) => row.text)).toEqual(['frame']);
    expect(state.behaviors?.keyboard?.heldCodes).toEqual([]);
    expect(state.behaviors?.keyTargets?.includes(actor)).toBe(expectedFocus !== 'score');
    verify();
  },
);

const localKeys = 'on keyDown\n put "down"\nend\non keyUp\n put "up"\nend';

it('only enables classic local keys when a read-only placement becomes editable', () => {
  const capture = fixture({});
  capture.project.cast[0].content = { kind: 'text', text: 'locked', editable: false };
  bindClassic(
    capture,
    `on spriteActivated
  set editable of sprite to true
end
${localKeys}`,
    'sprite',
  );
  const { run, send, verify } = start(capture);
  expect(run.state().behaviors?.keyTargets).toEqual([]);
  expect(() => send(focus)).toThrow(/active/);
  run.advance(send({ kind: 'sprite-activate', spriteId: actor, input: 'api' }));
  expect(run.state().behaviors?.keyTargets).toEqual([actor]);
  send(focus);
  send(pressA);
  run.advance(send(releaseA));
  expect(run.state().behaviors?.output?.map((row) => row.text)).toEqual(['down', 'up']);
  expect(run.state().behaviors?.fields?.values[0].text).toBe('locked');
  verify();
});

function bitmapKeys(options: Parameters<typeof fixture>[0]) {
  const capture = fixture(options);
  const data =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
  capture.project.assets.push({
    id: 'dot',
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    widthPx: 1,
    heightPx: 1,
    data,
    byteLength: atob(data).length,
    sha256: '5e3d382db4dd83d59aa5742793ad6b7903409e865c83bcbc54835049f043bc15',
  });
  capture.project.cast[0].content = { kind: 'asset', assetId: 'dot' };
  bindClassic(capture, localKeys, 'sprite', 'cast');
  return capture;
}

it('skips classic local keys on a bitmap without suppressing broad VNS bindings or the movie', () => {
  const silent = start(bitmapKeys({}));
  expect(silent.run.state().behaviors?.keyTargets).toBeUndefined();
  expect(() => silent.send(pressA)).toThrow(expect.objectContaining({ status: 422 }));
  const capture = bitmapKeys({ sprite: [pass('S')], cast: [pass('C')] });
  bindClassic(capture, localKeys, 'movie');
  const { run, send, verify } = start(capture);
  expect(run.state().behaviors?.keyTargets).toEqual(['', actor, twin]);
  send(pressA);
  run.advance(send(releaseA));
  const state = run.state().behaviors!;
  expect(state.globals?.route).toBe('SCSC');
  expect(state.output?.map((row) => [row.event, row.text])).toEqual([
    ['movieKey', 'down'],
    ['movieKey', 'up'],
  ]);
  verify();
});

it('advertises only the Cast sequence frames with a broad keyboard handler', () => {
  const capture = bitmapKeys({ cast: [append('V')] });
  const { project } = capture;
  project.cast.push({
    id: 'other',
    name: 'Square',
    content: { kind: 'shape', shape: 'rectangle' },
  });
  project.castBehaviors!.find((binding) => binding.id === 'cast-0')!.castId = 'other';
  project.channels = [{ id: 'channel', sceneId: 'scene', name: 'Shapes' }];
  project.spans = [
    {
      id: 'visible',
      channelId: 'channel',
      spriteId: actor,
      firstFrame: 0,
      endFrame: 4,
      castFrames: [
        { frame: 1, castId: 'other' },
        { frame: 2, castId: 'label' },
      ],
    },
  ];
  const { run, send, verify } = start(capture);
  expect(run.state().behaviors?.keyTargets).toEqual([]);
  run.advance(100);
  expect(run.state().behaviors?.keyTargets).toEqual([actor]);
  run.advance(send(pressA));
  run.advance(200);
  expect(run.state().behaviors?.keyTargets).toEqual([]);
  run.advance(send(releaseA));
  const state = run.state().behaviors!;
  expect(state.globals?.route).toBe('V');
  expect(state.output).toBeUndefined();
  expect(state.keyboard?.heldCodes).toEqual([]);
  verify();
});

const destination = 'bcd828e5-5eaa-4025-9d33-4cd7ba7c7fea';

it.each(['primary', 'sprite', 'cast', 'frame', 'movie'] as const)(
  'jumps from %sKey to the bound marker on Right and replays the release',
  (scope) => {
    const capture = fixture({
      [scope]: [
        `if event.phase != "down" then pass
  case (the keyCode) of
    124: go to marker target
  end case`,
      ],
    });
    const { project } = capture;
    project.markers = [{ id: destination, name: 'Right', sceneId: 'scene', frame: 4 }];
    capture.behaviorSources[0].source =
      'parameter target as text\n' + capture.behaviorSources[0].source;
    const [binding] = [
      ...project.movieBehaviors!,
      ...project.behaviorInstances!,
      ...project.castBehaviors!,
      ...project.frameBehaviors!,
    ];
    binding.parameters = { target: destination };
    const { run, send, verify } = start(capture);
    const right = key('A', {
      spriteId: scope === 'sprite' || scope === 'cast' ? actor : '',
      key: 'ArrowRight',
      code: 'ArrowRight',
    });
    run.advance(send(right));
    const state = run.state();
    expect(state.behaviorFault).toBeUndefined();
    expect(state.score).toMatchObject({
      arrivalOrdinal: 2,
      position: { sceneId: 'scene', frame: 4 },
    });
    expect(state.trace.at(-1)).toMatchObject({
      kind: 'arrival',
      via: 'goto',
      markerId: destination,
    });
    expect(state.behaviors?.trace.at(-1)).toMatchObject({
      event: { kind: scope + 'Key', phase: 'down', frame: 0 },
      outcome: 'applied',
      detail: 'Score marker: ' + destination,
    });
    run.advance(send({ ...right, phase: 'up' }));
    expect(run.state().score.arrivalOrdinal).toBe(2);
    expect(run.state().behaviors?.keyboard?.heldCodes).toEqual([]);
    verify();
  },
);

it('uses the live frame for key jumps, a new visit to the same frame and a marker loop', () => {
  const capture = fixture({
    movie: [
      `if event.phase != "down" or event.repeat then pass
  case the key of
    "f": go to frame event.frame + 8
    "r": go to the frame
    "l": go loop
  end case`,
    ],
  });
  capture.project.markers = [{ id: destination, name: 'Loop', sceneId: 'scene', frame: 5 }];
  const { run, send, verify } = start(capture);
  run.advance(send(key('F')));
  expect(run.state().score).toMatchObject({ arrivalOrdinal: 2, position: { frame: 8 } });
  run.advance(send(key('F', { repeat: true })));
  expect(run.state().score.arrivalOrdinal).toBe(2);
  run.advance(send(key('R')));
  expect(run.state().score).toMatchObject({ arrivalOrdinal: 3, position: { frame: 8 } });
  run.advance(send(key('L')));
  expect(run.state().score).toMatchObject({ arrivalOrdinal: 4, position: { frame: 5 } });
  expect(run.state().trace.at(-1)).toMatchObject({ via: 'marker-loop', markerId: destination });
  verify();
});

it('preserves signal and jump order through pass and multiple keys on one tick', () => {
  const capture = fixture({
    primary: ['signal score "before"\npass'],
    frame: ['if event.key = "a" then go to frame 2 else go to frame 3\npass'],
    movie: ['signal score "after"'],
  });
  const { run, send, verify } = start(capture);
  expect(send(key('A'))).toBe(1);
  expect(send(key('B'))).toBe(1);
  run.advance(1);
  const state = run.state();
  expect(state.behaviorFault).toBeUndefined();
  expect(state.score.arrivalOrdinal).toBe(3);
  expect(
    state.trace
      .filter((row) => row.kind !== 'spriteActivation')
      .map((row) => (row.kind === 'signal' ? row.signal : row.position.frame)),
  ).toEqual([0, 'before', 2, 'after', 'before', 3, 'after']);
  verify();
});

it('rejects key jumps outside the active scene before applying any queued Score effect', () => {
  const capture = fixture({
    movie: ['signal score "before"\ngo to frame 4\ngo to frame event.frame + 12'],
  });
  const { run, send } = start(capture);
  run.advance(send(key()));
  const state = run.state();
  expect(state.behaviorFault).toMatchObject({
    line: 5,
    event: { kind: 'movieKey', frame: 0 },
    message: expect.stringContaining('inside the current Score scene'),
  });
  expect(state.score).toMatchObject({ arrivalOrdinal: 1, position: { frame: 0 } });
  expect(state.trace.some((row) => row.kind === 'signal')).toBe(false);
});

const chord = `global route as text = ""
on movieKey
  if event.phase == "down" then
    set route to concat(route, lastKey())
  end if
end
on moviePointer
  if keyPressed("KeyA") and keyPressed("KeyB") then
    ${append('!')}
  else
    set route to concat(route, lastKeyCode())
  end if
end`;

it('keeps the delivered characters for a chord through repeats, release, cancellation and replay', () => {
  const script = `global route as text = ""
on movieKey
  if keyPressed(0) and keyPressed("q") then
    set route to concat(route, the keyPressed)
  end if
  if keyPressed("x") then
    set route to concat(route, "!")
  end if
end`;
  const { run, send, verify } = start(fixture({ script }));
  const mapped = key('A', { key: 'q' });
  for (const intent of [
    mapped,
    key('B'),
    key('B', { phase: 'up' }),
    key('C'),
    key('A', { repeat: true, key: 'x' }),
    cancel,
  ])
    expect(send(intent)).toBe(1);
  run.advance(1);
  const state = run.state().behaviors!;
  expect(state.globals?.route).toBe('qbbc!');
  expect(
    state.trace.filter((row) => row.outcome === 'handled').map((row) => row.keyboard?.heldKeys),
  ).toEqual([undefined, ['q', 'b'], ['q'], ['q', 'c'], ['x', 'c'], undefined]);
  expect(state.keyboard).toEqual({ heldCodes: [], lastCode: 'KeyA', lastKey: 'x' });
  verify();
});

it('keeps exact mixed pointer and keyboard ordering during Hold, including simultaneous keys and repeats', () => {
  const { run, send, verify } = start(fixture({ script: chord }));
  send({ kind: 'hold' });
  const ordered = [
    key(),
    pointer,
    key('B'),
    pointer,
    key('A', { phase: 'up' }),
    key('B', { repeat: true }),
    pointer,
    cancel,
    pointer,
  ];
  for (const intent of ordered) expect(send(intent)).toBe(1);
  run.advance(1);
  const state = run.state();
  expect(state.score.held).toBe(true);
  expect(state.inputs.slice(1).map((row) => row.intent)).toEqual(ordered);
  expect(state.behaviors?.globals?.route).toBe('aKeyAb!bKeyBKeyB');
  expect(
    state.behaviors?.trace
      .filter((row) => row.outcome === 'handled')
      .map((row) => row.keyboard?.heldCodes),
  ).toEqual([
    ['KeyA'],
    ['KeyA'],
    ['KeyA', 'KeyB'],
    ['KeyA', 'KeyB'],
    ['KeyB'],
    ['KeyB'],
    ['KeyB'],
    [],
    [],
  ]);
  verify();
});

it('enables keyboard state from a reader alone and never records keys without an enabled use', () => {
  const reader = `property answer as text = ""
on moviePointer
  if keyPressed("KeyA") then
    set answer to concat(lastKey(),lastKeyCode())
  end if
end`;
  const capture = fixture({ script: reader });
  const { run, send, verify } = start(capture);
  expect(run.state().behaviors?.keyTargets).toEqual(['']);
  send(key());
  send(pointer);
  run.advance(1);
  expect(run.state().behaviors?.instanceProperties[0].values.answer).toBe('aKeyA');
  expect(run.state().behaviors?.trace[0].keyboard?.heldCodes).toEqual(['KeyA']);
  verify();

  capture.project.movieBehaviors![0].enabled = false;
  const disabled = start(capture);
  expect(disabled.run.state().behaviors?.keyboard).toBeUndefined();
  expect(disabled.run.state().behaviors?.keyTargets).toBeUndefined();
  expect(() => disabled.send(key())).toThrow(expect.objectContaining({ status: 422 }));
  expect(disabled.run.state().pendingInputs).toBe(0);
});

it('does not capture Stage keys outside the listening frame, including Hold, opening, and Reset', () => {
  const capture = fixture({ frame: [append('F')] });
  capture.project.frameBehaviors![0].frame = 10;
  const { run, send, verify } = start(capture);
  const inactive = () => {
    expect(run.state().behaviors?.keyTargets).toEqual([]);
    expect(() => send(key('C'))).toThrow(expect.objectContaining({ status: 409 }));
  };
  inactive();
  send({ kind: 'hold' });
  run.advance(1000);
  expect(run.state().score.position.frame).toBe(0);
  inactive();
  expect(run.state().inputs.map((row) => row.intent.kind)).toEqual(['hold']);
  verify();
  run.reset();
  run.play();
  inactive();

  const direct = start({ ...capture, start: { sceneId: 'scene', frame: 10 } });
  expect(direct.run.state().behaviors?.keyTargets).toEqual(['']);
  direct.send(key());
  direct.run.advance(100);
  expect(direct.run.state().behaviors?.globals?.route).toBe('F');
  expect(direct.run.state().behaviors?.keyTargets).toEqual([]);
  expect(() => direct.send(key('B'))).toThrow(expect.objectContaining({ status: 409 }));
  direct.send(key('A', { repeat: true }));
  direct.send(key('A', { phase: 'up' }));
  direct.run.advance(101);
  expect(direct.run.state().behaviors?.keyboard?.heldCodes).toEqual([]);
  expect(direct.run.state().behaviors?.globals?.route).toBe('F');
  direct.verify();
});

it('does not expand a spriteKey reader to the Stage or another span with the same placement', () => {
  const capture = fixture({
    sprite: [
      `if keyPressed("KeyA") then
    ${append('S')}
  end if`,
    ],
  });
  capture.behaviorSources[0].source += '\non spriteEntered\n  set opacity of sprite to 40\nend';
  capture.project.channels = [{ id: 'labels', sceneId: 'scene', name: 'Labels' }];
  capture.project.spans = [
    { id: 'first', channelId: 'labels', spriteId: actor, firstFrame: 0, endFrame: 1 },
    { id: 'second', channelId: 'labels', spriteId: actor, firstFrame: 1, endFrame: 3 },
  ];
  capture.project.behaviorInstances![0].spanId = 'first';
  const { run, send, verify } = start(capture);
  expect(run.state().behaviors?.keyTargets).toEqual([actor]);
  expect(() => send(key())).toThrow(expect.objectContaining({ status: 422 }));
  send(key('A', { spriteId: actor }));
  run.advance(100);
  const next = run.state();
  expect(next.behaviors?.keyTargets).toEqual([]);
  expect(next.behaviors?.globals?.route).toBe('S');
  expect(
    next.behaviors?.trace.find((row) => row.event.kind === 'spriteEntered')?.keyboard,
  ).toBeUndefined();
  expect(() => send(key('B', { spriteId: actor }))).toThrow(
    expect.objectContaining({ status: 409 }),
  );
  send(cancel);
  run.advance(101);
  expect(run.state().behaviors?.keyboard?.heldCodes).toEqual([]);
  expect(run.state().inputs).toHaveLength(2);
  verify();
});

it('enables keyboard reads from a non-key sprite event only during the reader’s active span', () => {
  const capture = fixture({ sprite: [append('S')] });
  capture.behaviorSources[0].source = `property seen as text = ""
on spriteStep
  set seen to lastKey()
end`;
  capture.project.channels = [{ id: 'labels', sceneId: 'scene', name: 'Labels' }];
  capture.project.spans = [
    { id: 'active', channelId: 'labels', spriteId: actor, firstFrame: 1, endFrame: 3 },
  ];
  const { run, send, verify } = start(capture);
  expect(run.state().behaviors?.keyTargets).toEqual([]);
  expect(() => send(key())).toThrow(expect.objectContaining({ status: 409 }));
  run.advance(100);
  expect(run.state().behaviors?.keyTargets).toEqual(['']);
  send(key());
  run.advance(200);
  expect(run.state().behaviors?.instanceProperties[0].values.seen).toBe('a');
  run.advance(300);
  expect(run.state().behaviors?.keyTargets).toEqual([]);
  send(cancel);
  run.advance(301);
  expect(run.state().behaviors?.keyboard?.heldCodes).toEqual([]);
  verify();
});

it('updates shared Cast keyboard targets on body add/remove and accepts a release only on its original placement', () => {
  const capture: StudioRunCapture = fixture({ cast: [append('C')] });
  const bodyId = 'c54b68aa-b983-4c36-b33f-e4841205fd20';
  capture.project.physics = { id: 'world', pixelsPerMetre: 100, gravityMps2: 0 };
  capture.project.bodies = [
    {
      id: bodyId,
      type: 'static',
      pose: { xM: 0, yM: 0, rotationRad: 0 },
      collider: { id: 'circle', kind: 'circle', radiusM: 0.3 },
      restitution: 0,
      friction: 0,
    },
  ];
  capture.project.sprites[0].bodyId = bodyId;
  capture.initialBodyIds = [];
  const { run, send, verify } = start(capture);
  expect(run.state().behaviors?.keyTargets).toEqual([twin]);
  expect(() => send(key('A', { spriteId: actor }))).toThrow(
    expect.objectContaining({ status: 409 }),
  );
  run.advance(send({ kind: 'physics-command', command: { kind: 'add', bodyId } }));
  expect(run.state().behaviors?.keyTargets).toEqual([actor, twin]);
  run.advance(send(key('A', { spriteId: actor })));
  run.advance(send({ kind: 'physics-command', command: { kind: 'remove', bodyId } }));
  expect(run.state().behaviors?.keyTargets).toEqual([twin]);
  expect(() => send(key('A', { spriteId: twin, phase: 'up' }))).toThrow(
    expect.objectContaining({ status: 409 }),
  );
  run.advance(send(key('A', { spriteId: actor, phase: 'up' })));
  expect(run.state().behaviors?.keyboard?.heldCodes).toEqual([]);
  expect(run.state().behaviors?.globals?.route).toBe('C');
  verify();
});

it('accepts a global focus cancel for sprite-only listeners and rejects unbound, invalid or orphaned input', () => {
  const { run, send, play, pause, verify } = start(fixture({ sprite: [append('S')] }));
  const hit = key('A', { spriteId: actor });
  expect(run.state().behaviors?.keyTargets).toEqual([actor]);
  for (const invalid of [
    { spriteId: '' },
    { spriteId: twin },
    { spriteId: 123 },
    { code: 'invalid' },
    { key: 'word' },
    { key: '\n' },
    { repeat: 1 },
    { phase: 'bad' },
    { phase: 'up', repeat: true },
    { shift: undefined },
    { alt: 'true' },
    { unexpected: true },
    { ...cancel, spriteId: actor },
    { ...cancel, ctrl: true },
    { ...cancel, key: 'a' },
  ])
    expect(() => send({ ...hit, ...invalid } as StudioStageKeyIntent)).toThrow(
      expect.objectContaining({ status: 422 }),
    );
  expect(() => send({ ...hit, repeat: true })).toThrow(expect.objectContaining({ status: 409 }));
  expect(() => send({ ...hit, phase: 'up' })).toThrow(expect.objectContaining({ status: 409 }));
  expect(run.state().pendingInputs).toBe(0);
  send(hit);
  expect(() => send(hit)).toThrow(expect.objectContaining({ status: 409 }));
  send(cancel);
  run.advance(1);
  expect(run.state().behaviors?.keyboard).toEqual({
    heldCodes: [],
    lastCode: 'KeyA',
    lastKey: 'a',
  });
  expect(run.state().behaviors?.globals?.route).toBe('S');
  pause();
  expect(() => send(hit)).toThrow(expect.objectContaining({ status: 409 }));
  run.seekPreview({ sceneId: 'scene', frame: 1 });
  expect(() => send(hit)).toThrow(expect.objectContaining({ status: 409 }));
  run.leavePreview();
  play();
  verify();
});

it('preserves pending observations across pause without latching them after resume and clears held state at Stop and Reset', () => {
  const { run, send, history, play, pause, verify } = start(fixture({ script: chord }));
  run.advance(0);
  send(key());
  send(pointer);
  pause();
  expect(run.state()).toMatchObject({
    status: 'paused',
    pendingInputs: 3,
    behaviors: { keyboard: fresh },
  });
  verify();
  play();
  send(key('B'));
  run.advance(1);
  const resumed = run.state();
  expect(resumed.inputs.map((row) => row.intent)).toEqual([key(), pointer, cancel, key('B')]);
  expect(resumed.behaviors?.keyboard).toEqual({
    heldCodes: ['KeyB'],
    lastKey: 'b',
    lastCode: 'KeyB',
  });
  expect(resumed.behaviors?.globals?.route).toBe('aKeyAb');
  pause();
  expect(run.state().behaviors?.keyboard).toEqual({
    heldCodes: [],
    lastKey: 'b',
    lastCode: 'KeyB',
  });
  expect(run.state().pendingInputs).toBe(0);
  play();
  expect(() => send(key('B', { repeat: true }))).toThrow(expect.objectContaining({ status: 409 }));
  send(key('C'));
  run.advance(2);
  history.apply(run, { kind: 'studio-finalize' });
  expect(run.state().behaviors?.keyboard).toEqual({
    heldCodes: [],
    lastKey: 'c',
    lastCode: 'KeyC',
  });
  expect(() => send(key())).toThrow(expect.objectContaining({ status: 409 }));
  verify();
  run.reset();
  expect(run.state().behaviors?.keyboard).toEqual(fresh);
  expect(run.state().inputs).toEqual([]);
  run.play();
  expect(run.input(key('C'))).toBe(1);
});

it('resets keyboard inactivity only for a fresh down, before the same-tick timeout', () => {
  const { run, send, verify } = start(
    fixture({
      script: `global route as text = ""
on movieStarted
  set timeout to 1 ms using keyboard
end
on timeOut
  ${append('T')}
end
on movieKey
  set route to concat(route,event.phase)
end`,
    }),
  );
  run.advance(2);
  send(key());
  run.advance(3);
  expect(run.state().behaviors?.inactivity).toMatchObject({ dueTick: 6, iteration: 1 });
  run.advance(5);
  send(key('A', { repeat: true }));
  run.advance(8);
  send(key('A', { phase: 'up' }));
  run.advance(9);
  expect(run.state().behaviors?.globals?.route).toBe('downTdownTup');
  expect(run.state().behaviors?.inactivity).toMatchObject({ dueTick: 12, iteration: 3 });
  verify();
});

it('retains the failing key snapshot, clears held state and preserves downs already counted as activity', () => {
  const { run, send, verify } = start(
    fixture({
      script: `property n as number = 1
on movieStarted
  set timeout to 10 ms using keyboard
end
on movieKey
  set n to n % event.frame
end
on moviePointer
  set n to n + 1
end`,
    }),
  );
  send(key());
  send(pointer);
  send(key('B'));
  send(key('B', { repeat: true }));
  run.advance(1);
  const state = run.state();
  expect(state.behaviorFault).toMatchObject({
    instanceId: 'script-0',
    line: 6,
    event: { kind: 'movieKey', code: 'KeyA' },
  });
  expect(state.behaviors?.trace.at(-1)).toMatchObject({
    outcome: 'error',
    keyboard: { heldCodes: ['KeyA'], lastCode: 'KeyA' },
  });
  expect(state.behaviors?.keyboard?.heldCodes).toEqual([]);
  expect(state.behaviors?.inactivity?.dueTick).toBe(31);
  expect(state.inputs.map(({ intent }) => intent)).toEqual([key(), key('B')]);
  verify();
});

it('reserves one pending release per held code across a full queue', () => {
  const { run, send, verify } = start(fixture({ movie: ['stopEvent'] }));
  run.advance(0);
  const names = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ012345'];
  for (const name of names) send(key(name));
  expect(() => send(key('6'))).toThrow(/32 simultaneous/);
  for (let i = 0; i < 192; i++) send(key('A', { repeat: true }));
  expect(() => send({ kind: 'hold' })).toThrow(/queue is full/);
  for (const name of names) send(key(name, { phase: 'up' }));
  expect(run.state().pendingInputs).toBe(256);
  run.advance(1);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(
    run.state().behaviors?.trace.filter((row) => row.outcome === 'handled')[31].keyboard?.heldCodes,
  ).toHaveLength(32);
  expect(run.state().behaviors?.keyboard?.heldCodes).toEqual([]);
  verify();
});

it('preserves the final release slot across a long series of repeats, fresh presses and Score controls', () => {
  const { run, send, verify } = start(fixture({ movie: ['stopEvent'] }));
  run.advance(0);
  // Use batches smaller than the pending and handler limits.
  for (let i = 0; i < 3840; i++) {
    send(key('A', { repeat: i !== 0 }));
    if ((i + 1) % 64 === 0) run.advance(run.tick + 1);
  }
  expect(studioKeyWarning(run.state())).toMatch(/repeats/);
  expect(() => send(key('A', { repeat: true }))).toThrow(/reserved/);
  for (let i = 0; i < 96; i++) {
    send(key('B'));
    send(key('B', { phase: 'up' }));
  }
  run.advance(run.tick + 1);
  expect(studioKeyWarning(run.state())).toMatch(/presses/);
  expect(() => send(key('B'))).toThrow(/reserved/);
  for (let i = 0; i < 63; i++) send({ kind: 'hold' });
  expect(() => send({ kind: 'hold' })).toThrow(/input limit/);
  send(key('A', { phase: 'up' }));
  run.advance(run.tick + 1);
  expect(run.state().inputs).toHaveLength(4096);
  expect(run.state().behaviors?.keyboard?.heldCodes).toEqual([]);
  expect(run.state().behaviorFault).toBeUndefined();
  verify();
}, 15000);

it('distinguishes elapsed key time from the last text, ignoring repeats and releases', () => {
  const { run, send, verify } = start(
    fixture({
      script: `global route as text = ""
on movieKey
  set route to concat(route,concat(lastKey(),asText(lastKeyTicks())))
end`,
    }),
  );
  run.advance(2);
  expect(run.state().behaviors?.pointerTargets).toBeUndefined();
  send(key());
  run.advance(5);
  send(key('A', { repeat: true }));
  run.advance(8);
  send(key('A', { phase: 'up' }));
  run.advance(9);
  expect(run.state().behaviors).toMatchObject({
    globals: { route: 'a0a3a6' },
    inputState: { keyTick: 3 },
  });
  verify();
});

it('observes keyboard activation at Score delivery, after timers due at the same tick', () => {
  const capture = fixture({
    sprite: [''],
    script: `global route as text = ""
on movieStarted
  start timer "first" after 1 ms
end
on timer
  set route to asText(lastKeyTicks())
end`,
  });
  capture.behaviorSources[0].source = `global route as text = ""
on spriteActivated
  set route to concat(route,asText(lastKeyTicks()))
end`;
  const { run, send, verify } = start(capture);
  run.advance(2);
  send({ kind: 'sprite-activate', spriteId: actor, input: 'keyboard' });
  run.advance(3);
  expect(run.state().behaviors).toMatchObject({
    globals: { route: '30' },
    inputState: { keyTick: 3 },
  });
  expect(run.state().behaviors?.keyboard).toBeUndefined();
  verify();
});

it('flushes only waiting Stage events, preserving the current delivery, pressed keys and Score commands', () => {
  const { run, send, verify } = start(
    fixture({
      script: `global route as text = ""
on startMovie
  set mouseDownScript to "gate"
end
on primaryPointer "gate"
  flushInputEvents()
  flushInputEvents()
  set mouseDownScript to ""
  pass
end
on moviePointer
  if mouseDown() and keyPressed("KeyB") then
    ${append('P')}
  end if
end
on movieKey
  set route to concat(route,event.code)
end`,
    }),
  );
  run.advance(0);
  send(key('A'));
  send(key('B'));
  send(pointer);
  send(key('C'));
  send({ kind: 'hold' });
  send(key('A', { phase: 'up' }));
  send({ ...pointer, phase: 'upOutside' });
  send({ kind: 'signal', signal: 'done' });
  run.advance(1);
  const state = run.state();
  expect(state.behaviorFault).toBeUndefined();
  expect(state.score.held).toBe(true);
  expect(state.inputs.map((entry) => entry.flushed ?? false)).toEqual([
    false,
    false,
    false,
    true,
    false,
    true,
    true,
    false,
  ]);
  expect(state.inputs.map((entry) => entry.sequence)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(state.behaviors).toMatchObject({
    globals: { route: 'KeyAKeyBP' },
    keyboard: { heldCodes: ['KeyB'], lastCode: 'KeyB' },
    inputState: { button: 'none', clickTick: 1 },
    primaryScripts: { mouseDownScript: '' },
  });
  expect(
    state.behaviors?.trace
      .filter((row) => row.detail?.startsWith('Flushed'))
      .map((row) => row.detail),
  ).toEqual(['Flushed 3 waiting Stage inputs.', 'Flushed 0 waiting Stage inputs.']);
  send(key('C'));
  send(key('B', { phase: 'up' }));
  run.advance(2);
  expect(run.state().behaviors?.keyboard?.heldCodes).toEqual(['KeyC']);
  verify();
  run.reset();
  expect(run.state().behaviors?.primaryScripts).toBeUndefined();
  expect(run.state().inputs).toEqual([]);
});

it('can flush already admitted presses at movie startup and immediately accept a fresh press', () => {
  const { run, send, verify } = start(
    fixture({
      script: `global route as text = ""
on startMovie
  flushInputEvents()
end
on movieKey
  ${append('K')}
end
on moviePointer
  ${append('P')}
end`,
    }),
  );
  expect(send(key())).toBe(1);
  expect(send(pointer)).toBe(1);
  send({ kind: 'hold' });
  run.advance(0);
  expect(run.state().inputs).toMatchObject([
    { flushed: true, tick: 0 },
    { flushed: true, tick: 0 },
  ]);
  expect(run.state().pendingInputs).toBe(1);
  send(key());
  run.advance(1);
  expect(run.state().score.held).toBe(true);
  expect(run.state().behaviors?.globals?.route).toBe('K');
  verify();
});

it('a timer flush precedes key and pointer callbacks, without blocking the next tick', () => {
  const { run, send, verify } = start(
    fixture({
      script: `global route as text = ""
on startMovie
  start timer "quiet" after 1 ms
end
on timer
  flushInputEvents()
end
on moviePointer
  ${append('P')}
end
on movieKey
  set route to concat(route,asText(lastEventTicks()))
end`,
    }),
  );
  run.advance(2);
  send(key());
  send(pointer);
  send({ kind: 'stage-activity', input: 'keyboard' });
  run.advance(3);
  expect(run.state().inputs.every((entry) => entry.flushed)).toBe(true);
  expect(run.state().behaviors).toMatchObject({
    globals: { route: '' },
    inputState: { keyTick: 0, clickTick: 0 },
  });
  send(key());
  send(pointer);
  run.advance(4);
  expect(run.state().behaviors?.globals?.route).toBe('0P');
  verify();
});

it('does not capture keyboard text for dormant named handlers and releases held keys when disconnected', () => {
  const { run, send, verify } = start(
    fixture({
      script: `global route as text = ""
on primaryKey "gate"
  ${append('K')}
  set keyDownScript to ""
end
on moviePointer
  set keyDownScript to "gate"
end`,
    }),
  );
  run.advance(0);
  expect(run.state().behaviors?.keyTargets).toEqual([]);
  expect(() => send(key())).toThrow(/no longer active/);
  send(pointer);
  run.advance(1);
  expect(run.state().behaviors?.keyTargets).toEqual(['']);
  send(key());
  send(key('B'));
  run.advance(2);
  expect(run.state().behaviors?.keyTargets).toEqual([]);
  expect(run.state().behaviors?.keyboard?.heldCodes).toEqual(['KeyA']);
  send(key('A', { phase: 'up' }));
  run.advance(3);
  expect(run.state().behaviors).toMatchObject({
    globals: { route: 'K' },
    keyboard: { heldCodes: [] },
  });
  // Pressing A disconnected the handler. The skipped B must not require a keyup.
  send(pointer);
  run.advance(4);
  send(key('B'));
  run.advance(5);
  expect(run.state().behaviors).toMatchObject({
    globals: { route: 'KK' },
    keyboard: { heldCodes: ['KeyB'] },
  });
  verify();
});
