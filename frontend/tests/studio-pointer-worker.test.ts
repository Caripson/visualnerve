import { expect, it } from 'vitest';
import { studioPointerPhases } from '../src/behaviors/language-contract';
import { createBasicModel } from '../src/simulation/examples';
import type { StudioRunCapture, StudioStagePointerIntent } from '../src/simulation/protocol';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { studioPointerWarning } from '../src/simulation/studio-input-limits';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { emptyStudioProject } from '../src/studio/document';
import { StudioPhysicsRuntime } from '../src/studio/physics-runtime';

const target = 'bb6b138a-ec74-47bf-9081-bac9490016f3';
const twin = 'a383661c-1234-4a05-95f5-55e30e4e6d7f';
const shape = 'b6f4200a-1e7a-4f91-a10b-6bbc41cf1575';
const append = (tag: string) => `set route to concat(route, "${tag}")`;
const pass = (tag: string) => `${append(tag)}\npass\n${append('X')}`;

function fixture({
  primary = [],
  sprite = [],
  cast = [],
  frame = [],
  movie = [],
  frameNumber = 0,
}: {
  primary?: string[];
  sprite?: string[];
  cast?: string[];
  frame?: string[];
  movie?: string[];
  frameNumber?: number;
}) {
  const project = emptyStudioProject();
  project.scenes = [{ id: 'scene', name: 'Pointers', frameCount: 12 }];
  project.cast = [
    { id: 'label', name: 'Label', content: { kind: 'text', text: 'Press here' } },
    { id: 'box', name: 'Box', content: { kind: 'shape', shape: 'rectangle' } },
  ];
  project.sprites = [target, twin, shape].map((id) => ({
    id,
    name: id,
    castId: id === shape ? 'box' : 'label',
    opacity: 1,
    transform: { xPx: 0, yPx: 0, widthPx: 100, heightPx: 30, rotationRad: 0 },
  }));
  const behaviorSources: { id: string; name: string; version: number; source: string }[] = [];
  function bind(kind: string, index: number, body: string) {
    const id = `${kind}-${index}`;
    behaviorSources.push({
      id,
      name: id,
      version: 4,
      source: `global route as text = ""
on ${kind}Pointer
  ${body}
end`,
    });
    return { id, definitionId: id, enabled: true, parameters: {} };
  }
  project.behaviorInstances = sprite.map((body, i) => ({
    ...bind('sprite', i, body),
    spriteId: target,
  }));
  project.castBehaviors = cast.map((body, i) => ({ ...bind('cast', i, body), castId: 'label' }));
  project.frameBehaviors = frame.map((body, i) => ({
    ...bind('frame', i, body),
    sceneId: 'scene',
    frame: frameNumber,
  }));
  project.movieBehaviors = [
    ...primary.map((body, i) => bind('primary', i, body)),
    ...movie.map((body, i) => bind('movie', i, body)),
  ];
  return {
    project,
    behaviorSources,
    model: createEmptySimulationModel(),
    options: { durationSeconds: 1, seed: 1, runId: 'pointers' },
  } satisfies StudioRunCapture;
}

function pointer(overrides: Partial<StudioStagePointerIntent> = {}): StudioStagePointerIntent {
  return {
    kind: 'stage-pointer',
    spriteId: target,
    phase: 'down',
    pointerType: 'pen',
    button: 'secondary',
    x: -10,
    y: 15,
    shift: true,
    ctrl: false,
    alt: true,
    meta: false,
    ...overrides,
  };
}

function start(capture: StudioRunCapture) {
  const run = new StudioWorkerRun(capture, StudioPhysicsRuntime);
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  const send = (intent = pointer()) => history.apply(run, { kind: 'studio-input', intent });
  const verify = () => {
    if (run.running) history.apply(run, { kind: 'studio-pause' });
    const replay = history.prepare(run);
    let done = false;
    for (let i = 0; i < 100 && !done; i++) done = replay.advance();
    expect(done).toBe(true);
    expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
  };
  return { run, history, send, verify };
}

it('routes a typed glyph hit after opening through primary, sprite peers, Cast, frame and movie with explicit pass', () => {
  const capture = fixture({
    primary: [pass('P')],
    sprite: [pass('S'), append('s')],
    cast: [
      `set opacity of sprite to event.charIndex + event.wordIndex + event.lineIndex
${pass('C')}`,
    ],
    frame: [pass('F')],
    movie: [
      `if event.phase == "down" and event.pointerType == "pen" and event.button == "secondary" then
  if event.shift == true and event.alt == true and event.ctrl == false and event.meta == false then
    set route to concat(route, asText(event.x + event.y))
  end if
end if`,
    ],
  });
  capture.behaviorSources.find((item) => item.id === 'primary-0')!.source +=
    `\non movieStarted\n  ${append('A')}\nend`;
  capture.project.channels = [{ id: 'channel', name: 'Labels', sceneId: 'scene' }];
  capture.project.spans = [
    { id: 'span', spriteId: target, channelId: 'channel', firstFrame: 0, endFrame: 3 },
  ];
  capture.project.behaviorInstances![0].spanId = 'span';
  const { run, send, verify } = start(capture);
  const hit = pointer({ charIndex: 7, wordIndex: 2, lineIndex: 1 });
  expect(send(hit)).toBe(1);
  run.advance(1);
  const state = run.state();
  expect(state.behaviorFault).toBeUndefined();
  expect(state.behaviors).toMatchObject({
    pointerTargets: [''],
    pointerPhases: studioPointerPhases,
    globals: { route: 'APSsCF5' },
    spriteOpacity: [{ spriteId: target, spanId: 'span', percent: 10 }],
  });
  const handled = state.behaviors!.trace.filter(
    (row) => row.outcome === 'handled' && row.event.kind.endsWith('Pointer'),
  );
  expect(handled.map((row) => [row.instanceId, row.propagation])).toEqual([
    ['primary-0', 'pass'],
    ['sprite-0', 'pass'],
    ['sprite-1', undefined],
    ['cast-0', 'pass'],
    ['frame-0', 'pass'],
    ['movie-0', undefined],
  ]);
  for (const row of handled) {
    expect(row.message).toBeUndefined();
    expect(row.event).toEqual({
      ...hit,
      kind: row.event.kind,
      sceneId: 'scene',
      frame: 0,
      tick: 1,
      arrivalOrdinal: 1,
      castId: 'label',
      spanId: 'span',
      bodyId: '',
    });
  }
  verify();
});

it.each([
  { primary: [append('P')], sprite: [append('S')], expected: 'P' },
  { primary: [pass('P')], sprite: [append('S'), append('s')], expected: 'PSs' },
  { primary: [], sprite: [pass('S'), `stopEvent\n${append('!')}`, append('x')], expected: 'S!' },
  { primary: [], sprite: [], expected: 'C' },
])(
  'consumes at the first matching tier and keeps stopEvent local to one delivery ($expected)',
  ({ primary, sprite, expected }) => {
    const { run, send, verify } = start(
      fixture({ primary, sprite, cast: [append('C')], frame: [append('F')], movie: [append('M')] }),
    );
    send();
    send(pointer({ spriteId: '', phase: 'upOutside' }));
    run.advance(1);
    const state = run.state();
    const background = primary.length ? (expected === 'P' ? 'P' : 'PF') : 'F';
    expect(state.behaviors?.globals?.route).toBe(expected + background);
    expect(state.behaviors?.trace.at(-1)?.event).toMatchObject({
      phase: 'upOutside',
      charIndex: 0,
      wordIndex: 0,
      lineIndex: 0,
      spriteId: '',
      spanId: '',
      castId: '',
      bodyId: '',
    });
    if (expected === 'S!')
      expect(state.behaviors?.trace.find((row) => row.instanceId === 'sprite-1')).toMatchObject({
        propagation: 'stopEvent',
      });
    verify();
  },
);

it('advertises only enabled pointer listeners, including every placement of a shared Cast member', () => {
  const guarded = (phase: string) =>
    `if event.phase == "${phase}" then\n  ${append(phase)}\nend if`;
  const capture = fixture({
    sprite: [guarded('drag')],
    cast: [guarded('up')],
    movie: [append('ignored')],
  });
  capture.project.movieBehaviors![0].enabled = false;
  const { run, send, verify } = start(capture);
  const snapshot = run.state().behaviors!;
  expect(snapshot.pointerTargets).toEqual([target, twin]);
  expect(new Set(snapshot.pointerPhases)).toEqual(new Set(['drag', 'up']));
  expect(() => run.input({ kind: 'sprite-activate', spriteId: target, input: 'pointer' })).toThrow(
    /activation/,
  );
  for (const spriteId of ['', shape, 'missing'])
    expect(() => send(pointer({ spriteId }))).toThrow(expect.objectContaining({ status: 422 }));
  send(pointer({ phase: 'drag' }));
  send(pointer({ spriteId: twin, phase: 'up' }));
  // Phase filtering is an observation hint, not an admission constraint.
  send(pointer({ phase: 'move' }));
  run.advance(1);
  expect(run.state().behaviors?.globals?.route).toBe('dragup');
  verify();
});

it('allows live Stage input only and rejects malformed pointer or text-hit data without queuing it', () => {
  const { run, send, verify } = start(fixture({ movie: [append('M')] }));
  const hit = { charIndex: 1, wordIndex: 1, lineIndex: 1 };
  for (const invalid of [
    { x: 1.9 },
    { y: -1_000_001 },
    { x: Infinity },
    { phase: 'unknown' },
    { button: 7 },
    { pointerType: 'key' },
    { alt: undefined },
    { ctrl: 1 },
    { shift: 'false' },
    { meta: null },
    { spriteId: 'unknown' },
    { inside: true },
    { hitSpriteId: target },
    { inside: false, hitSpriteId: target },
    { inside: true, hitSpriteId: 'unknown' },
    { spriteId: null },
    { wordIndex: 0 },
    { ...hit, lineIndex: 0 },
    { ...hit, charIndex: 1_000_001 },
    { ...hit, spriteId: shape },
    { ...hit, spriteId: '' },
  ]) {
    expect(() => send({ ...pointer(), ...invalid } as StudioStagePointerIntent)).toThrow(
      expect.objectContaining({ status: 422 }),
    );
  }
  expect(run.state().pendingInputs).toBe(0);
  run.seekPreview({ sceneId: 'scene', frame: 1 });
  expect(() => send()).toThrow(expect.objectContaining({ status: 409 }));
  run.leavePreview();
  expect(() => send()).toThrow(expect.objectContaining({ status: 409 }));
  run.play();
  const valid = pointer({
    spriteId: shape,
    x: -1_000_000,
    y: 1_000_000,
    phase: 'within',
    button: 'none',
    pointerType: 'mouse',
  });
  const extended = {
    ...valid,
    sceneId: 'foreign',
    spanId: 'fake',
    tick: 123,
    castId: 'wrong',
    name: 'ignored',
  };
  send(extended);
  run.advance(1);
  expect(run.state().inputs).toEqual([{ tick: 1, sequence: 1, intent: valid }]);
  expect(run.state().behaviors?.trace[0].event).toMatchObject({
    sceneId: 'scene',
    tick: 1,
    castId: 'box',
    spanId: '',
    phase: 'within',
    charIndex: 0,
  });
  verify();
  run.finalize();
  expect(() => send()).toThrow(expect.objectContaining({ status: 409 }));
});

it('targets only the live span and delivery frame, skipping primary and fallback for inactive placements', () => {
  const capture = fixture({
    primary: [pass('P')],
    sprite: [append('S')],
    cast: [pass('C')],
    frame: [append('F')],
    movie: [append('M')],
    frameNumber: 2,
  });
  capture.project.channels = [{ id: 'labels', sceneId: 'scene', name: 'Labels' }];
  capture.project.spans = [
    { id: 'first', channelId: 'labels', spriteId: target, firstFrame: 1, endFrame: 2 },
    { id: 'second', channelId: 'labels', spriteId: target, firstFrame: 2, endFrame: 3 },
  ];
  capture.project.behaviorInstances![0].spanId = 'first';
  const { run, send, verify } = start(capture);
  for (const tick of [1, 101, 201, 301]) {
    run.advance(tick - 1);
    expect(send()).toBe(tick);
    run.advance(tick);
  }
  expect(run.state().inputs).toHaveLength(4);
  expect(run.state().behaviors?.globals?.route).toBe('PSPCF');
  expect(
    run
      .state()
      .behaviors?.trace.filter((row) => row.outcome === 'handled')
      .map((row) => row.event),
  ).toMatchObject([
    { kind: 'primaryPointer', tick: 101, spanId: 'first' },
    { kind: 'spritePointer', tick: 101, spanId: 'first' },
    { kind: 'primaryPointer', tick: 201, spanId: 'second' },
    { kind: 'castPointer', tick: 201, spanId: 'second' },
    { kind: 'framePointer', tick: 201, spanId: 'second', frame: 2 },
  ]);
  verify();
});

it('skips removed physics bodies, and keeps pointer-only handlers out of sprite broadcasts', () => {
  const capture: StudioRunCapture = fixture({
    primary: [pass('P')],
    sprite: [append('S')],
    cast: [append('C')],
  });
  capture.behaviorSources!.find((item) => item.id === 'primary-0')!.source +=
    '\non movieStarted\n  send "ignored" to all sprites\nend';
  capture.project.physics = { id: 'world', pixelsPerMetre: 100, gravityMps2: 0 };
  capture.project.bodies = [
    {
      id: 'body',
      type: 'static',
      pose: { xM: 0, yM: 0, rotationRad: 0 },
      collider: { id: 'circle', kind: 'circle', radiusM: 0.3 },
      restitution: 0,
      friction: 0,
    },
  ];
  capture.project.sprites[0].bodyId = 'body';
  capture.initialBodyIds = [];
  const { run, send, verify } = start(capture);
  send();
  send(pointer({ spriteId: twin }));
  run.advance(1);
  expect(run.state().behaviors?.trace[0].listenerSpriteIds).toEqual([]);
  expect(run.state().behaviors?.globals?.route).toBe('PC');
  expect(run.state().behaviors?.trace.at(-1)?.event).toMatchObject({
    spriteId: twin,
    castId: 'label',
  });
  verify();
});

it('postpones inactivity only on down, then runs pointer handlers after timers during Hold', () => {
  const capture = fixture({ movie: ['set route to concat(route, event.phase)'] });
  capture.behaviorSources[0].source += `
on movieStarted
  set timeout to 1 ms using pointer
  start timer "first" after 1 ms
end
on timer
  ${append('T')}
end
on timeOut
  ${append('I')}
end`;
  const { run, history, send, verify } = start(capture);
  history.apply(run, { kind: 'studio-input', intent: { kind: 'hold' } });
  run.advance(2);
  expect(send(pointer({ pointerType: 'touch', button: 'primary' }))).toBe(3);
  run.advance(3);
  expect(run.state().behaviors).toMatchObject({
    globals: { route: 'Tdown' },
    inactivity: { dueTick: 6, iteration: 1 },
  });
  run.advance(5);
  send(pointer({ phase: 'move' }));
  run.advance(6);
  expect(run.state().score.held).toBe(true);
  expect(run.state().behaviors?.globals?.route).toBe('TdownImove');
  verify();
});

it.each([
  { fault: 'timer', mode: 'pointer', journal: ['down'], dueTick: 33 },
  { fault: 'timer', mode: 'keyboard', journal: [], dueTick: 30 },
  { fault: 'spritePointer', mode: 'both', journal: ['move', 'down'], dueTick: 33 },
  { fault: 'spritePointer', mode: 'keyboard', journal: ['move'], dueTick: 30 },
])(
  'keeps already applied $mode inactivity input on a $fault fault',
  ({ fault, mode, journal, dueTick }) => {
    const capture = fixture({
      sprite: ['set opacity of sprite to 10 % event.x'],
      movie: [append('M')],
    });
    capture.behaviorSources.find((item) => item.id === 'movie-0')!.source += `
on movieStarted
  set timeout to 10 ms using ${mode}
  start timer "first" after 1 ms
end
on timer
  ${fault === 'timer' ? 'set period of timer "missing" to 10 ms' : append('T')}
end`;
    const { run, send, verify } = start(capture);
    run.advance(2);
    send(pointer({ phase: 'move', x: 0 }));
    send(pointer({ phase: 'down' }));
    send(pointer({ phase: 'up' }));
    run.advance(3);
    const failed = run.state();
    expect(failed.behaviorFault?.event.kind).toBe(fault);
    expect(failed.behaviors?.inactivity?.dueTick).toBe(dueTick);
    expect(failed.inputs).toMatchObject(
      journal.map((phase, i) => ({
        sequence: i + 1,
        tick: 3,
        intent: { kind: 'stage-pointer', phase },
      })),
    );
    expect(
      failed.behaviors?.trace.some((row) => 'phase' in row.event && row.event.phase === 'down'),
    ).toBe(false);
    verify();
  },
);

it('preserves the failing source, bounded input journal and replay without running later callbacks', () => {
  const capture = fixture({
    primary: [pass('P')],
    sprite: ['set opacity of sprite to 10 % event.x'],
    movie: [append('M')],
  });
  const { run, send, history, verify } = start(capture);
  run.advance(0);
  history.apply(run, { kind: 'studio-input', intent: { kind: 'hold' } });
  send();
  send(pointer({ x: 0, phase: 'cancel' }));
  send(pointer({ phase: 'up' }));
  run.advance(1);
  const failed = run.state();
  expect(failed.status).toBe('paused');
  expect(failed.behaviorFault).toMatchObject({
    instanceId: 'sprite-0',
    definitionId: 'sprite-0',
    line: 3,
    event: { kind: 'spritePointer', phase: 'cancel', x: 0 },
  });
  expect(failed.behaviors?.trace.at(-1)).toMatchObject({
    instanceId: 'sprite-0',
    outcome: 'error',
    line: 3,
  });
  expect(failed.behaviors?.trace.at(-1)?.message).toBeUndefined();
  expect(failed.inputs).toMatchObject([
    { sequence: 1, intent: { phase: 'down' } },
    { sequence: 2, intent: { phase: 'cancel' } },
  ]);
  expect(failed.behaviors?.globals?.route).toBe('PP');
  verify();
  run.reset();
  expect(run.state().inputs).toHaveLength(0);
  expect(run.state().behaviors?.globals?.route).toBe('');
});

it('keeps pending presses after a deferred opening and consumes a Score signal on the same live tick', () => {
  const capture: StudioRunCapture = fixture({ sprite: ['signal score "continue"'] });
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
  capture.project.cues = [
    {
      id: 'wait',
      sceneId: 'scene',
      frame: 0,
      action: { kind: 'wait', signal: 'continue', markerId: 'after' },
    },
  ];
  capture.project.markers = [{ id: 'after', name: 'After', sceneId: 'scene', frame: 4 }];
  const { run, send, history, verify } = start(capture);
  expect(send()).toBe(1);
  history.apply(run, { kind: 'studio-pause' });
  const edited = history.apply(run, {
    kind: 'studio-input',
    intent: { kind: 'explore-set', controlId: 'route', value: false },
  });
  expect(run.state().status).toBe('paused');
  history.apply(run, { kind: 'studio-play' });
  run.advance(edited + 1);
  expect(run.state().score.position.frame).toBe(0);
  expect(run.state().behaviors?.trace).toEqual([]);
  run.advance(edited + 2);
  expect(run.state().score.position.frame).toBe(4);
  expect(run.state().behaviors?.trace[0].event).toMatchObject({
    kind: 'spritePointer',
    tick: edited + 2,
    frame: 0,
    arrivalOrdinal: 1,
  });
  verify();
});

it('opens a marked scene only on primary release inside the sprite, including on replay', () => {
  const capture: StudioRunCapture = fixture({
    sprite: [
      `if event.phase == "up" and event.button == "primary" then
  signal score "open-animation"
end if`,
    ],
  });
  capture.project.scenes.push({ id: 'animation', name: 'Animation', frameCount: 12 });
  capture.project.markers = [{ id: 'start', name: 'Animation', sceneId: 'animation', frame: 0 }];
  capture.project.cues = [
    {
      id: 'hold',
      sceneId: 'scene',
      frame: 0,
      action: { kind: 'wait', signal: 'open-animation', markerId: 'start' },
    },
  ];
  const { run, send, verify } = start(capture);
  run.advance(0);
  for (const phase of ['down', 'upOutside', 'down', 'cancel', 'down'] as const) {
    run.advance(send(pointer({ phase, button: 'primary' })));
    expect(run.state().score.position).toEqual({ sceneId: 'scene', frame: 0 });
  }
  run.advance(send(pointer({ phase: 'up', button: 'primary' })));
  expect(run.state().score.position).toEqual({ sceneId: 'animation', frame: 0 });
  verify();
});

const directMarker = 'bcd828e5-5eaa-4025-9d33-4cd7ba7c7fea';
const nativeMarker = 'bcd828e5-5eaa-4025-9d33-4cd7ba7c7feb';

function navigation(
  scope: 'sprite' | 'cast' | 'frame' | 'movie' | 'primary',
  body = 'go to marker destination',
) {
  const capture: StudioRunCapture = fixture({
    [scope]: [
      `if event.phase == "up" and event.button == "primary" then
  ${body}
end if`,
    ],
  });
  const { project } = capture;
  const source = capture.behaviorSources![0];
  source.source = 'parameter destination as text\n' + source.source;
  const binding = [
    ...project.behaviorInstances!,
    ...project.castBehaviors!,
    ...project.frameBehaviors!,
    ...project.movieBehaviors!,
  ][0];
  binding.parameters = { destination: directMarker };
  project.markers = [
    { id: directMarker, name: 'Direct', sceneId: 'scene', frame: 4 },
    { id: nativeMarker, name: 'Default', sceneId: 'scene', frame: 7 },
  ];
  project.cast[0].content = {
    kind: 'button',
    text: 'Jump',
    action: { kind: 'goto', markerId: nativeMarker },
  };
  return capture;
}

const release = pointer({ phase: 'up', button: 'primary', pointerType: 'mouse' });

it.each(['sprite', 'cast', 'frame', 'movie', 'primary'] as const)(
  'lets %sPointer jump from a live placement without a waiting cue, then replays the release',
  (scope) => {
    const capture = navigation(scope);
    const { run, send, verify } = start(capture);
    run.advance(0);
    for (const phase of ['down', 'upOutside', 'down', 'cancel', 'down'] as const) {
      run.advance(send({ ...release, phase }));
      expect(run.state().score.arrivalOrdinal).toBe(1);
    }
    run.advance(send({ ...release, button: 'secondary' }));
    expect(run.state().score.arrivalOrdinal).toBe(1);
    run.advance(send(release));
    const state = run.state();
    expect(state.score).toMatchObject({
      arrivalOrdinal: 2,
      position: { sceneId: 'scene', frame: 4 },
      waits: [],
    });
    expect(state.trace.at(-1)).toMatchObject({
      kind: 'arrival',
      via: 'goto',
      markerId: directMarker,
    });
    expect(state.behaviors?.trace.at(-1)).toMatchObject({
      event: { kind: scope + 'Pointer', phase: 'up' },
      outcome: 'applied',
      detail: 'Score marker: ' + directMarker,
    });
    verify();
  },
);

it.each(['pointer', 'touch'] as const)(
  'coalesces a %s click with the actual jump across ticks and preserves keyboard, API and fallback',
  (input) => {
    const capture = navigation(
      'cast',
      'if event.shift then\n    go to marker destination\n  end if',
    );
    const { run, send, verify, history } = start(capture);
    const up = {
      ...release,
      pointerType: input === 'touch' ? ('touch' as const) : ('mouse' as const),
    };
    const click = (kind: 'pointer' | 'touch' | 'keyboard' | 'api') =>
      history.apply(run, {
        kind: 'studio-input',
        intent: { kind: 'sprite-activate', spriteId: target, input: kind },
      });
    run.advance(0);
    run.advance(send(up));
    run.advance(click(input));
    expect(run.state().score).toMatchObject({ arrivalOrdinal: 2, position: { frame: 4 } });
    // An up-only listener does not necessarily see a down before the next release.
    send({ ...up, shift: false });
    run.advance(click(input));
    expect(run.state().score).toMatchObject({ arrivalOrdinal: 3, position: { frame: 7 } });
    for (const kind of ['keyboard', 'api'] as const) {
      run.advance(send(up));
      run.advance(click(kind));
      expect(run.state().score.position.frame).toBe(7);
      // The matching DOM click can arrive after an independent keyboard or API action.
      run.advance(click(input));
    }
    expect(run.state().score.arrivalOrdinal).toBe(7);
    verify();
    run.reset();
    run.play();
    run.advance(run.input({ kind: 'sprite-activate', spriteId: target, input }));
    expect(run.state().score).toMatchObject({ arrivalOrdinal: 2, position: { frame: 7 } });
  },
);

it('pairs releases in admission order and preserves script order around a jump', () => {
  const capture = navigation(
    'sprite',
    'signal score "before"\n  go to marker destination\n  signal score "after"',
  );
  const { run, send, verify, history } = start(capture);
  run.advance(0);
  for (let i = 0; i < 2; i++) {
    send(release);
    history.apply(run, {
      kind: 'studio-input',
      intent: { kind: 'sprite-activate', spriteId: target, input: 'pointer' },
    });
  }
  run.advance(1);
  const state = run.state();
  expect(state.score.arrivalOrdinal).toBe(3);
  expect(
    state.trace
      .filter((x) => x.kind !== 'spriteActivation')
      .map((x) => (x.kind === 'signal' ? x.signal : x.position.frame)),
  ).toEqual([0, 'before', 4, 'after', 'before', 4, 'after']);
  verify();
});

it('enforces the same per-tick jump budget as activation and authored cues', () => {
  const capture = navigation('sprite');
  const { run, send } = start(capture);
  run.advance(0);
  for (let i = 0; i < 65; i++) send(release);
  run.advance(1);
  expect(run.state().score.fault).toMatchObject({ code: 'cue-hop-limit', markerId: directMarker });
  expect(run.state().score.arrivalOrdinal).toBe(65);
  expect(run.state().status).toBe('failed');
  // Failed runs cannot use Verify replay. Feed the accepted releases to
  // a fresh run and check that it halts at the same boundary.
  const second = start(capture);
  second.run.advance(0);
  for (const entry of run.state().inputs)
    if (entry.intent.kind === 'stage-pointer') second.send(entry.intent);
  second.run.advance(1);
  expect(second.run.state().score).toEqual(run.state().score);
});

it('reserves releases and Score controls through a long sampled drag and its replay', () => {
  const capture: StudioRunCapture = fixture({ movie: ['stopEvent'] });
  capture.options.durationSeconds = 260;
  capture.project.cues = [
    { id: 'hold', sceneId: 'scene', frame: 0, action: { kind: 'wait', signal: 'continue' } },
  ];
  const { run, send, history } = start(capture);
  run.advance(0);
  send();
  for (let i = 1; i < 3840; i++) {
    send(pointer({ phase: 'drag', x: i }));
    run.advance(i * 150);
  }
  expect(run.state().inputs).toHaveLength(3840);
  expect(studioPointerWarning(run.state())).toMatch(/motion/);
  expect(run.state().behaviors?.pointerPhases).not.toContain('drag');
  expect(() => send(pointer({ phase: 'move' }))).toThrow(/reserved/);
  for (let i = 0; i < 192; i++) {
    send(pointer({ phase: i % 2 ? 'down' : 'up' }));
    run.advance(run.tick + 1);
  }
  expect(studioPointerWarning(run.state())).toMatch(/presses/);
  expect(() => send()).toThrow(/reserved/);
  for (let i = 0; i < 32; i++) send(pointer({ phase: 'upOutside' }));
  expect(() => send(pointer({ phase: 'cancel' }))).toThrow(/reserved/);
  history.apply(run, { kind: 'studio-input', intent: { kind: 'signal', signal: 'continue' } });
  run.advance(run.tick + 1);
  history.apply(run, { kind: 'studio-pause' });
  const state = run.state();
  expect(state.behaviorFault).toBeUndefined();
  expect(state.inputs.at(-1)?.intent).toEqual({ kind: 'signal', signal: 'continue' });
  expect(state.behaviors?.pointerPhases).toEqual([]);
  const replay = history.prepare(run);
  let done = false;
  for (let i = 0; i < 20000 && !done; i++) done = replay.advance();
  expect(done).toBe(true);
  run.reset();
  expect(studioPointerWarning(run.state())).toBeUndefined();
  expect(run.state().behaviors?.pointerPhases).toContain('drag');
}, 30000);

it('shares the per-tick handler limit across pointer peers and multiple deliveries', () => {
  const capture = fixture({ sprite: ['set opacity of sprite to 20'] });
  const member = capture.project.behaviorInstances![0];
  capture.project.behaviorInstances = Array.from({ length: 129 }, (_, index) => ({
    ...member,
    id: `listener-${index}`,
  }));
  const { run, send, verify } = start(capture);
  send();
  send(pointer({ phase: 'leave' }));
  run.advance(1);
  expect(run.state().behaviorFault).toMatchObject({
    instanceId: 'listener-127',
    event: { kind: 'spritePointer', phase: 'leave' },
    message: expect.stringMatching(/256 Behavior handlers/),
  });
  verify();
});

it('reads independent run clocks from a timer through Hold without requesting key text', () => {
  const capture = fixture({ movie: [''] });
  capture.behaviorSources[0].source = `global clickAge as number = 0
global rollAge as number = 0
global keyAge as number = 0
global eventAge as number = 0
global hit as text = ""
global origin as text = ""
on startMovie
  start timer "inspect" every 10 ms
end
on timer
  set clickAge to lastClickTicks()
  set rollAge to lastRollTicks()
  set keyAge to lastKeyTicks()
  set eventAge to lastEventTicks()
  set hit to mouseMember()
  set origin to clickMember()
end`;
  const { run, send, history, verify } = start(capture);
  history.apply(run, { kind: 'studio-input', intent: { kind: 'hold' } });
  run.advance(0);
  expect(run.state().behaviors?.keyboard).toBeUndefined();
  expect(run.state().behaviors?.keyTargets).toBeUndefined();
  expect(send()).toBe(1);
  run.advance(10);
  send(pointer({ phase: 'drag', x: 82, inside: true, hitSpriteId: shape }));
  run.advance(14);
  history.apply(run, {
    kind: 'studio-input',
    intent: { kind: 'stage-activity', input: 'keyboard' },
  });
  run.advance(20);
  send(pointer({ phase: 'upOutside', x: 82, inside: true, hitSpriteId: shape }));
  run.advance(30);
  expect(run.state().score.held).toBe(true);
  expect(run.state().behaviors).toMatchObject({
    globals: { clickAge: 29, rollAge: 19, keyAge: 15, eventAge: 15, hit: 'box', origin: 'label' },
    inputState: {
      x: 82,
      y: 15,
      clickX: -10,
      clickY: 15,
      spriteId: shape,
      clickSpriteId: target,
      button: 'none',
    },
  });
  send(pointer({ phase: 'move', x: 100, button: 'none', spriteId: '' }));
  run.advance(60);
  expect(run.state().behaviors?.globals).toMatchObject({
    clickAge: 59,
    rollAge: 29,
    keyAge: 45,
    eventAge: 29,
    hit: '',
    origin: 'label',
  });
  verify();
  run.reset();
  expect(run.state().behaviors?.inputState).toMatchObject({
    inside: false,
    button: 'none',
    clickSpriteId: '',
    clickTick: 0,
    rollTick: 0,
    keyTick: 0,
  });
});

it('samples a queued press once on resume, without latching its button or delivering a letterbox move', () => {
  const capture = fixture({ movie: ['set route to concat(route,mouseButton())'] });
  const { run, send, history, verify } = start(capture);
  run.advance(0);
  send();
  history.apply(run, { kind: 'studio-pause' });
  history.apply(run, { kind: 'studio-play' });
  run.advance(1);
  expect(run.state().behaviors).toMatchObject({
    globals: { route: 'secondary' },
    inputState: { button: 'none', clickSpriteId: target },
  });
  send(
    pointer({
      spriteId: '',
      phase: 'move',
      button: 'none',
      inside: false,
      hitSpriteId: '',
      x: -50,
    }),
  );
  run.advance(2);
  expect(run.state().behaviors).toMatchObject({
    globals: { route: 'secondary' },
    inputState: { inside: false, x: -50, clickSpriteId: target },
  });
  verify();
});

it('releases the button when the pressed runtime sprite was removed, without targeting the next occupant', () => {
  const capture = fixture({
    movie: [
      `set route to concat(route,mouseButton())
  if event.phase == "down" then
    remove sprite 1
    place sprite 1 from member "Label" at 0,0 size 30,40
  end if`,
    ],
  });
  capture.behaviorSources[0].source += `
on startMovie
  place sprite 1 from member "Box" at 0,0 size 30,40
end`;
  const { run, send, verify } = start(capture);
  run.advance(0);
  const old = run.state().behaviors!.runtimeSprites![0].spriteId;
  send(pointer({ spriteId: old }));
  run.advance(1);
  const next = run.state().behaviors!.runtimeSprites![0].spriteId;
  expect(old).not.toEqual(next);
  // The host can still be showing the previous frame at release.
  send(pointer({ spriteId: old, phase: 'up', inside: true, hitSpriteId: old }));
  run.advance(2);
  expect(run.state().behaviors?.inputState).toMatchObject({
    button: 'none',
    spriteId: '',
    castId: '',
    clickSpriteId: old,
  });
  send(pointer({ spriteId: old, phase: 'upOutside', inside: true, hitSpriteId: next }));
  run.advance(3);
  expect(run.state().behaviors).toMatchObject({
    globals: { route: 'secondary' },
    inputState: {
      button: 'none',
      clickSpriteId: old,
      clickCastId: 'box',
      spriteId: next,
      castId: 'label',
    },
  });
  verify();
});

it('reserves the matching release when a press switches movie handlers before the next snapshot', () => {
  const capture = fixture({ movie: ['', '', ''] });
  capture.behaviorSources[0].source = `on startMovie
  set mouseDownScript to "gate"
end`;
  capture.behaviorSources[1].source = `global route as text = ""
on primaryPointer "gate"
  set route to event.handler
  set mouseDownScript to ""
  if event.phase == "down" then
    set mouseUpScript to "release"
  end if
end
on primaryPointer "release"
  set route to concat(route,event.phase)
end`;
  capture.behaviorSources[2].source = 'on primaryPointer "gate"\nend';
  capture.project.movieBehaviors![2].enabled = false;
  const { run, send, verify } = start(capture);
  run.advance(0);
  expect(run.state().behaviors?.pointerPhases).toEqual(['down', 'up', 'upOutside']);
  send();
  send(pointer({ phase: 'upOutside' }));
  run.advance(1);
  expect(run.state().behaviors?.pointerPhases).toEqual(['up', 'upOutside']);
  expect(run.state().behaviors?.globals?.route).toBe('gateupOutside');
  verify();
});

it('keeps a quick release when a sprite arms a named callback using a text expression', () => {
  const capture = fixture({
    sprite: [
      `if event.phase == "down" then
    set mouseUpScript to concat("re", "lease")
  end if`,
    ],
    movie: [''],
  });
  capture.behaviorSources[1].source = `global route as text = ""
on primaryPointer "release"
  set route to event.handler
end`;
  const { run, send, verify } = start(capture);
  run.advance(0);
  expect(run.state().behaviors?.pointerPhases).toEqual(['down', 'up', 'upOutside']);
  send();
  send(pointer({ phase: 'up' }));
  run.advance(1);
  expect(run.state().behaviors?.globals?.route).toBe('release');
  verify();
});

it.each(['missing', 'disabled', 'ambiguous'])(
  'does not reserve releases for a %s named movie callback',
  (mode) => {
    const capture = fixture({ movie: ['', '', ''] });
    capture.behaviorSources[0].source = `on startMovie
  set mouseDownScript to "press"
end
on primaryPointer "press"
  set mouseUpScript to "release"
end`;
    capture.behaviorSources[1].source = capture.behaviorSources[2].source =
      'on primaryPointer "release"\nend';
    for (const binding of capture.project.movieBehaviors!.slice(1))
      binding.enabled = mode !== 'disabled';
    if (mode === 'missing') capture.behaviorSources.splice(1);
    const { run } = start(capture);
    run.advance(0);
    expect(run.state().behaviors?.pointerPhases).toEqual(['down']);
    run.dispose();
  },
);

it.each(['missing', 'ambiguous', 'wrong-device', 'disabled'])(
  'reports %s primary routes without running any matching code',
  (mode) => {
    const capture = fixture({ movie: ['', '', ''] });
    capture.behaviorSources[0].source = `on startMovie
  set mouseDownScript to "gate"
end`;
    const kind = mode === 'wrong-device' ? 'primaryKey' : 'primaryPointer';
    capture.behaviorSources[1].source = `on ${kind} "gate"
  signal score "unexpected"
end`;
    capture.behaviorSources[2].source = capture.behaviorSources[1].source;
    if (mode === 'missing') capture.behaviorSources[1].source = 'on moviePointer\nend';
    capture.project.movieBehaviors![2].enabled = mode === 'ambiguous';
    if (mode === 'disabled') capture.project.movieBehaviors![1].enabled = false;
    const { run } = start(capture);
    run.advance(0);
    expect(run.state().behaviorFault?.message).toContain('on primaryPointer "gate"');
    expect(run.state().behaviors?.primaryScripts).toBeUndefined();
  },
);
