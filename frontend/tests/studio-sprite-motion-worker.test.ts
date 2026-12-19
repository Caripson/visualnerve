import { expect, it } from 'vitest';
import type { StudioRunCapture, StudioRuntimeIntent } from '../src/simulation/protocol';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { emptyStudioProject } from '../src/studio/document';
import { StudioPhysicsRuntime } from '../src/studio/physics-runtime';

const actor = 'bb6b138a-ec74-47bf-9081-bac9490016f3';
const track = 'a383661c-1234-4a05-95f5-55e30e4e6d7f';

function fixture(source: string) {
  const project = emptyStudioProject();
  project.scenes = [{ id: 'scene', name: 'Movement', frameCount: 12 }];
  project.cast = [
    { id: 'knob', name: 'Knob', content: { kind: 'shape', shape: 'ellipse' } },
    { id: 'rail', name: 'Rail', content: { kind: 'shape', shape: 'rectangle' } },
  ];
  project.sprites = [
    {
      id: actor,
      castId: 'knob',
      name: 'Knob',
      opacity: 1,
      transform: { xPx: -12.25, yPx: 50.75, widthPx: 21, heightPx: 11, rotationRad: 0 },
    },
    {
      id: track,
      castId: 'rail',
      name: 'Rail',
      opacity: 1,
      transform: { xPx: 10, yPx: 20, widthPx: 100, heightPx: 40, rotationRad: 0 },
    },
  ];
  project.channels = [{ id: 'controls', sceneId: 'scene', name: 'Controls' }];
  project.behaviorInstances = [
    {
      id: 'drag',
      spriteId: actor,
      definitionId: 'drag',
      enabled: true,
      parameters: { actor, track },
    },
  ];
  const behaviorSources = [
    {
      id: 'drag',
      name: 'Drag',
      version: 4,
      source: `parameter actor as text\nparameter track as text\n${source}`,
    },
  ];
  return {
    project,
    behaviorSources,
    model: createEmptySimulationModel(),
    options: { durationSeconds: 1, seed: 1, runId: 'motion' },
  } satisfies StudioRunCapture;
}

function start(capture: StudioRunCapture) {
  const run = new StudioWorkerRun(capture, StudioPhysicsRuntime);
  const initial = run.state();
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  const input = (intent: StudioRuntimeIntent) => {
    const tick = history.apply(run, { kind: 'studio-input', intent });
    expect(run.advance(tick)).toBe(true);
    return run.state();
  };
  const click = () => input({ kind: 'sprite-activate', spriteId: actor, input: 'api' });
  const verify = () => {
    if (run.running) history.apply(run, { kind: 'studio-pause' });
    const replay = history.prepare(run);
    let done = false;
    for (let i = 0; i < 100 && !done; i++) done = replay.advance();
    expect(done).toBe(true);
    expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
    run.reset();
    expect(run.state()).toEqual(initial);
  };
  return { run, input, click, verify };
}

it('clamps a bitmap center immediately and on later pointer movements while the Score holds', () => {
  const capture = fixture(`on spriteActivated
  set constraint of sprite to track
end
on spritePointer
  if event.phase == "drag" then
    set x of sprite to event.x
    set y of sprite to event.y
  end if
  if event.phase == "up" then
    clear constraint of sprite
    set position of sprite to event.x, event.y
  end if
end`);
  capture.project.cast[0].content = { kind: 'asset', assetId: 'bitmap' };
  capture.project.sprites[1].transform.rotationRad = Math.PI / 2;
  const { run, input, click, verify } = start(capture);
  input({ kind: 'hold' });
  const pressed = click();
  // The rotated rail has bounds (40,-10)–(80,90). Preserve fractional Y when it is already inside.
  expect(pressed.behaviors?.spritePosition).toEqual([
    { instanceId: 'drag', spriteId: actor, spanId: '', constraintId: track, xPx: 29.5, yPx: 50.75 },
  ]);
  const pointer = {
    kind: 'stage-pointer',
    spriteId: actor,
    pointerType: 'mouse',
    button: 'primary',
    x: 140,
    y: -20,
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
  } as const;
  const drag = input({ ...pointer, phase: 'drag' });
  expect(drag.score.held).toBe(true);
  expect(drag.behaviors?.spritePosition).toMatchObject([
    { xPx: 69.5, yPx: -15.5, constraintId: track },
  ]);
  const release = input({ ...pointer, phase: 'up' });
  expect(release.behaviors?.spritePosition).toEqual([
    { spriteId: actor, instanceId: 'drag', spanId: '', xPx: 129.5, yPx: -25.5 },
  ]);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(capture.project.sprites[0].transform.xPx).toBe(-12.25);
  verify();
});

it('reads entry geometry once, exposes earlier handler movement to peers and keeps single-driver ownership', () => {
  const capture = fixture(`property previous as number = 0
on spriteStep
  set x of sprite to 20
  set previous to spriteX(actor)
end`);
  capture.behaviorSources.push({
    id: 'watch',
    name: 'Watch',
    version: 4,
    source: `parameter actor as text
property seen as number = 0
on spriteStep
  set seen to spriteX(actor) + spriteY(actor)
  set y of sprite to 10
  set opacity of sprite to 25
end`,
  });
  capture.project.behaviorInstances!.push({
    id: 'watch',
    definitionId: 'watch',
    enabled: true,
    spriteId: actor,
    parameters: { actor },
  });
  const { run, verify } = start(capture);
  run.advance(0);
  const state = run.state();
  expect(state.behaviors?.spritePosition).toMatchObject([
    { instanceId: 'drag', xPx: 20, yPx: 50.75 },
  ]);
  expect(state.behaviors?.spriteOpacity).toMatchObject([{ instanceId: 'watch', percent: 25 }]);
  expect(state.behaviors?.instanceProperties).toMatchObject([
    { values: { previous: -12 } },
    { values: { seen: 71 } },
  ]);
  const trace = state.behaviors!.trace;
  expect(trace.filter((row) => row.outcome === 'handled').map((row) => row.spriteGeometry)).toEqual(
    [
      [{ spriteId: actor, x: -12, y: 51, left: -12, top: 51, right: 9, bottom: 62 }],
      [{ spriteId: actor, x: 20, y: 51, left: 20, top: 51, right: 41, bottom: 62 }],
    ],
  );
  expect(trace.find((row) => row.outcome === 'conflict')).toMatchObject({
    instanceId: 'watch',
    detail: 'Another Behavior instance controls position in this span.',
  });
  verify();
});

it('can set a fractional placement to exact zero on one axis without drifting on the other', () => {
  const capture = fixture(`on spriteStep
  set x of sprite to 0
end`);
  const transform = capture.project.sprites[0].transform;
  transform.xPx = 0.1;
  transform.yPx = -10.3;
  const { run, verify } = start(capture);
  run.advance(300);
  expect(run.state().behaviors?.spritePosition).toMatchObject([{ xPx: 0, yPx: -10.3 }]);
  verify();
});

it('reads a rotated, scaled, interpolated Score track and rechecks it on the next constrained move', () => {
  const capture = fixture(`property anchor as number = 0
on spriteStep
  if event.frame == 0 then
    set constraint of sprite to track
  end if
  set anchor to spriteX(track) + spriteY(track)
  set position of sprite to constrainH(track, 500), constrainV(track, -500)
end`);
  capture.project.spans = [
    { id: 'path', channelId: 'controls', spriteId: track, firstFrame: 0, endFrame: 4 },
  ];
  capture.project.tracks = [
    {
      id: 'translate',
      spanId: 'path',
      property: 'position',
      keyframes: [
        { id: 'start', frame: 0, value: { xPx: 10, yPx: 20 } },
        { id: 'end', frame: 2, value: { xPx: 110, yPx: 20 } },
      ],
    },
    {
      id: 'grow',
      spanId: 'path',
      property: 'scale',
      keyframes: [{ id: 'double', frame: 0, value: 2 }],
    },
    {
      id: 'turn',
      spanId: 'path',
      property: 'rotation',
      keyframes: [{ id: 'quarter', frame: 0, value: Math.PI / 2 }],
    },
  ];
  const { run, verify } = start(capture);
  run.advance(100);
  const state = run.state();
  expect(state.behaviorFault).toBeUndefined();
  expect(
    state.behaviors?.trace
      .filter((row) => row.outcome === 'handled')
      .map((row) => row.spriteGeometry),
  ).toEqual([
    [{ spriteId: track, x: 100, y: -60, left: 20, top: -60, right: 100, bottom: 140 }],
    [{ spriteId: track, x: 150, y: -60, left: 70, top: -60, right: 150, bottom: 140 }],
  ]);
  expect(state.behaviors?.spritePosition).toMatchObject([
    { xPx: 150, yPx: -60, constraintId: track },
  ]);
  verify();
});

it('drops movement and constraints when a sprite leaves its span and refuses exit writes', () => {
  const capture = fixture(`on spriteEntered
  set constraint of sprite to track
end
on spriteExited
  set x of sprite to 40
end`);
  capture.project.spans = [
    { id: 'first', spriteId: actor, channelId: 'controls', firstFrame: 0, endFrame: 1 },
    { id: 'next', spriteId: actor, channelId: 'controls', firstFrame: 1, endFrame: 3 },
  ];
  capture.project.behaviorInstances![0].spanId = 'first';
  const { run, verify } = start(capture);
  run.advance(0);
  expect(run.state().behaviors?.spritePosition).toMatchObject([
    { spanId: 'first', constraintId: track, xPx: 10 },
  ]);
  run.advance(100);
  expect(run.state().behaviors?.spritePosition).toBeUndefined();
  expect(run.state().behaviors?.trace.at(-1)).toMatchObject({
    outcome: 'conflict',
    event: { kind: 'spriteExited' },
  });
  verify();
});

function addBody(capture: StudioRunCapture) {
  capture.project.physics = { id: 'world', pixelsPerMetre: 100, gravityMps2: 0 };
  capture.project.bodies = [
    {
      id: 'body',
      type: 'static',
      pose: { xM: 1, yM: 0, rotationRad: 0 },
      collider: { id: 'circle', kind: 'circle', radiusM: 0.3 },
      restitution: 0,
      friction: 0,
    },
  ];
}

it('samples live physics on each move while motion of the rail alone leaves the knob still', () => {
  const capture = fixture(`property railX as number = 0
on spriteStep
  if event.frame == 0 then
    set constraint of sprite to track
  end if
  set railX to spriteX(track)
end
on spriteActivated
  set y of sprite to 30
end`);
  addBody(capture);
  capture.project.sprites[1].bodyId = 'body';
  capture.project.bodies![0] = {
    ...capture.project.bodies![0],
    type: 'kinematic',
    velocity: { xMps: 3, yMps: 0, angularRadps: 0 },
  };
  const { run, click, verify } = start(capture);
  run.advance(100);
  expect(run.state().behaviors?.instanceProperties[0].values.railX).toBe(20);
  expect(run.state().behaviors?.spritePosition).toMatchObject([{ xPx: 10, yPx: 50.75 }]);
  expect(click().behaviors?.spritePosition).toMatchObject([{ xPx: 20, yPx: 30 }]);
  verify();
});

it.each(['binding', 'keyframe', 'physics'])(
  'respects %s position ownership without blocking independent properties',
  (owner) => {
    const capture = fixture(`property current as number = 0
on spriteStep
  set current to spriteX(actor)
  set x of sprite to 18
  set constraint of sprite to track
  set opacity of sprite to 40
end`);
    if (owner === 'keyframe') {
      capture.project.spans = [
        { id: 'motion', channelId: 'controls', spriteId: actor, firstFrame: 0, endFrame: 4 },
      ];
      capture.project.tracks = [
        {
          id: 'position',
          property: 'position',
          spanId: 'motion',
          keyframes: [{ id: 'start', frame: 0, value: { xPx: 80, yPx: 30 } }],
        },
      ];
    } else {
      addBody(capture);
      if (owner === 'physics') capture.project.sprites[0].bodyId = 'body';
      else
        capture.project.propertyBindings = [
          {
            id: 'position-binding',
            spriteId: actor,
            source: { kind: 'body', bodyId: 'body', metric: 'xM' },
            min: 0,
            max: 2,
            target: { kind: 'position', from: { xPx: 0, yPx: 0 }, to: { xPx: 200, yPx: 0 } },
          },
        ];
    }
    const { run, verify } = start(capture);
    run.advance(0);
    const state = run.state();
    expect(state.behaviorFault).toBeUndefined();
    expect(state.behaviors?.spritePosition).toBeUndefined();
    expect(state.behaviors?.spriteOpacity?.[0].percent).toBe(40);
    expect(state.behaviors?.instanceProperties[0].values.current).toBe(
      owner === 'keyframe' ? 80 : owner === 'physics' ? -12 : 100,
    );
    const conflicts = state.behaviors!.trace.filter((row) => row.outcome === 'conflict');
    expect(conflicts).toHaveLength(2);
    for (const row of conflicts) expect(row.detail?.toLowerCase()).toContain(owner);
    verify();
  },
);

it.each(['self', 'cycle'])(
  'rejects %s constraints at the initiating source line without installing an invalid link',
  (condition) => {
    const capture = fixture(`on spriteStep
  set constraint of sprite to track
end`);
    const binding = capture.project.behaviorInstances![0];
    if (condition === 'self') binding.parameters.track = actor;
    else
      capture.project.behaviorInstances!.push({
        ...binding,
        id: 'return',
        spriteId: track,
        parameters: { actor: track, track: actor },
      });
    const { run, verify } = start(capture);
    run.advance(0);
    expect(run.state().behaviorFault).toMatchObject({
      instanceId: condition === 'self' ? 'drag' : 'return',
      line: 4,
      column: 3,
      message: expect.stringMatching(/cycle/),
    });
    expect(
      run.state().behaviors?.spritePosition?.map(({ constraintId }) => constraintId) ?? [],
    ).toEqual(condition === 'self' ? [] : [track]);
    verify();
  },
);

it.each(['read', 'assign', 'absent-body'])(
  'refuses inactive geometry during %s and preserves successful reads before the fault',
  (condition) => {
    const capture: StudioRunCapture = fixture(`property seen as number = 0
on spriteStep
  set seen to spriteY(actor)
  ${condition === 'assign' ? 'set constraint of sprite to track' : 'set seen to spriteRight(track)'}
end`);
    if (condition === 'absent-body') {
      addBody(capture);
      capture.project.sprites[1].bodyId = 'body';
      capture.initialBodyIds = [];
    } else
      capture.project.spans = [
        { id: 'later', channelId: 'controls', spriteId: track, firstFrame: 2, endFrame: 4 },
      ];
    const { run, verify } = start(capture);
    run.advance(0);
    const state = run.state();
    expect(state.behaviorFault).toMatchObject({
      instanceId: 'drag',
      line: 6,
      message: expect.stringMatching(/geometry/),
    });
    expect(state.behaviors?.spritePosition).toBeUndefined();
    expect(state.behaviors?.instanceProperties[0].values.seen).toBe(0);
    expect(state.behaviors?.trace.at(-1)).toMatchObject({
      outcome: 'error',
      spriteGeometry: [{ spriteId: actor, y: 51 }],
    });
    verify();
  },
);

it.each([false, true])(
  'revalidates a disappearing target on movement and permits clearing it (clear = %s)',
  (clear) => {
    const capture = fixture(`on spriteStep
  if event.frame == 0 then
    set constraint of sprite to track
  end if
  if event.frame == 1 then
    ${clear ? 'clear constraint of sprite' : ''}
    set y of sprite to 200
  end if
end`);
    capture.project.spans = [
      { id: 'short', channelId: 'controls', spriteId: track, firstFrame: 0, endFrame: 1 },
    ];
    const { run, verify } = start(capture);
    run.advance(100);
    const state = run.state();
    if (clear) {
      expect(state.behaviorFault).toBeUndefined();
      expect(state.behaviors?.spritePosition).toEqual([
        { instanceId: 'drag', spanId: '', spriteId: actor, xPx: 10, yPx: 200 },
      ]);
    } else {
      expect(state.behaviorFault?.message).toContain('active target');
      expect(state.behaviors?.spritePosition).toMatchObject([
        { xPx: 10, yPx: 50.75, constraintId: track },
      ]);
    }
    verify();
  },
);

it('rejects movement that would push the visible bounds outside the geometry coordinate limit', () => {
  const { run, verify } = start(
    fixture(`on spriteStep
  set x of sprite to 1000000
end`),
  );
  run.advance(0);
  expect(run.state().behaviorFault).toMatchObject({
    line: 4,
    message: expect.stringMatching(/bounds/),
  });
  expect(run.state().behaviors?.spritePosition).toBeUndefined();
  verify();
});

it('clamps a resized bitmap by its new center and exposes the updated edges on the next event', () => {
  const capture = fixture(`property location as point = point(0,0)
property area as rect = rect(0,0,0,0)
on spriteActivated
  set location to spriteLoc(actor)
  set area to spriteRect(actor)
  set constraint of sprite to track
  set rect of sprite to rect(100, 50, 141, 81)
end`);
  capture.project.cast[0].content = { kind: 'asset', assetId: 'bitmap' };
  const { click, verify } = start(capture);
  expect(click().behaviors?.spritePosition).toMatchObject([
    { xPx: 89.5, yPx: 44.5, widthPx: 41, heightPx: 31, constraintId: track },
  ]);
  expect(click().behaviors?.instanceProperties[0].values).toEqual({
    location: { x: 110, y: 60 },
    area: { left: 90, top: 45, right: 131, bottom: 76 },
  });
  verify();
});

it.each(['rotation', 'scale'] as const)(
  'respects %s keyframes until puppet control and clears dimensions on release',
  (property) => {
    const capture = fixture(`on spriteEntered
  set rect of sprite to rect(40,20,80,60)
end
on spriteActivated
  set puppet of sprite to true
  set rect of sprite to rect(40,20,80,60)
end
on spriteStep
  if event.frame == 2 then
    set puppet of sprite to false
  end if
end`);
    capture.project.spans = [
      { id: 'motion', channelId: 'controls', spriteId: actor, firstFrame: 0, endFrame: 10 },
    ];
    capture.project.tracks = [
      {
        id: 'controlled',
        property,
        spanId: 'motion',
        keyframes: [{ id: 'k', frame: 0, value: property === 'rotation' ? Math.PI / 4 : 2 }],
      },
    ];
    const { run, click, verify } = start(capture);
    run.advance(0);
    expect(run.state().behaviors?.spritePosition).toBeUndefined();
    expect(
      run.state().behaviors?.trace.find((row) => row.outcome === 'conflict')?.detail,
    ).toContain(property);
    const changed = click();
    expect(changed.behaviorFault).toBeUndefined();
    const resized = changed.behaviors?.spritePosition![0]!;
    if (property === 'scale')
      expect(resized).toMatchObject({ widthPx: 20, heightPx: 20, xPx: 50, yPx: 30 });
    else {
      expect(resized.widthPx! / resized.heightPx!).toBeCloseTo(21 / 11);
      expect((resized.widthPx! + resized.heightPx!) / Math.SQRT2).toBeCloseTo(40);
    }
    run.advance(200);
    expect(run.state().behaviors?.spritePosition).toBeUndefined();
    verify();
  },
);

it.each(['rotation', 'scale', 'physics'] as const)(
  'does not partially resize a sprite under %s control',
  (kind) => {
    const capture = fixture(`on spriteStep
  set rect of sprite to rect(10, 20, 40, 60)
end`);
    addBody(capture);
    if (kind === 'physics') capture.project.sprites[0].bodyId = 'body';
    else
      capture.project.propertyBindings = [
        {
          id: 'owned',
          spriteId: actor,
          source: { kind: 'body', bodyId: 'body', metric: 'xM' },
          min: 0,
          max: 2,
          target: { kind, from: 1, to: 2 },
        },
      ];
    const { run, verify } = start(capture);
    run.advance(0);
    expect(run.state().behaviorFault).toBeUndefined();
    expect(run.state().behaviors?.spritePosition).toBeUndefined();
    expect(run.state().behaviors?.trace.at(-1)).toMatchObject({
      outcome: 'conflict',
      detail: expect.stringMatching(new RegExp(kind, 'i')),
    });
    verify();
  },
);

it('reports an impossible rotated fit on the source line without changing the saved box', () => {
  const capture = fixture(`on spriteStep
  set rect of sprite to rect(0,0,50,80)
end`);
  capture.project.sprites[0].transform.rotationRad = Math.PI / 4;
  const { run, verify } = start(capture);
  run.advance(0);
  expect(run.state().behaviorFault).toMatchObject({
    line: 4,
    message: expect.stringMatching(/square/),
  });
  expect(run.state().behaviors?.spritePosition).toBeUndefined();
  verify();
});

it('keeps mirrored Cast registration, skewed bounds and hit results in sync across rect and loc writes', () => {
  const capture = fixture(`property position as point = point(0,0)
property area as rect = rect(0,0,0,0)
property covers as boolean = false
property step as number = 0
on spriteActivated
  set position to spriteLoc(actor)
  set area to spriteRect(actor)
  set covers to within(track,actor)
  if step == 0 then
    set rect of sprite to rect(60,40,190,80)
  else
    set loc of sprite to point(170,50)
  end if
  set step to step + 1
end`);
  capture.project.cast[0].content = { kind: 'asset', assetId: 'bitmap', regPoint: { x: 0, y: 0 } };
  capture.project.sprites[0].transform = {
    xPx: 0,
    yPx: 0,
    widthPx: 40,
    heightPx: 20,
    rotationRad: 0,
    flipH: true,
    skewDeg: (-Math.atan2(3, 4) * 180) / Math.PI,
  };
  capture.project.sprites[1].transform = {
    xPx: 123,
    yPx: 58,
    widthPx: 4,
    heightPx: 4,
    rotationRad: 0,
  };
  const { click, verify } = start(capture);
  const first = click();
  expect(first.behaviorFault).toBeUndefined();
  expect(first.behaviors?.instanceProperties[0].values).toMatchObject({
    position: { x: 20, y: 10 },
    area: { left: -20, top: 10, right: 32, bottom: 26 },
    covers: false,
  });
  const resized = first.behaviors!.spritePosition![0];
  expect(resized.xPx).toBeCloseTo(110);
  expect(resized.yPx).toBeCloseTo(15);
  expect(resized.widthPx).toBeCloseTo(100);
  expect(resized.heightPx).toBeCloseTo(50);
  expect(click().behaviors?.instanceProperties[0].values).toMatchObject({
    position: { x: 160, y: 40 },
    area: { left: 60, top: 40, right: 190, bottom: 80 },
    covers: true,
  });
  expect(click().behaviors?.instanceProperties[0].values).toMatchObject({
    position: { x: 170, y: 50 },
    area: { left: 70, top: 50, right: 200, bottom: 90 },
    covers: true,
  });
  verify();
});

it('keeps the first warped corner, projected bounds and coverage in sync through loc, rect and replay', () => {
  const capture = fixture(`property position as point = point(0,0)
property area as rect = rect(0,0,0,0)
property covers as boolean = false
on spriteActivated
  set position to spriteLoc(actor)
  set area to spriteRect(actor)
  set covers to within(track,actor)
  if covers then
    set loc of sprite to point(60,70)
  else
    set rect of sprite to rect(10,20,110,120)
  end if
end`);
  capture.project.sprites[0].transform = {
    xPx: 0,
    yPx: 0,
    widthPx: 200,
    heightPx: 200,
    rotationRad: 0,
    quad: [
      { x: 0.25, y: 0.25 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ],
  };
  capture.project.sprites[1].transform = {
    xPx: 39,
    yPx: 47,
    widthPx: 2,
    heightPx: 2,
    rotationRad: 0,
  };
  const { click, verify } = start(capture);
  expect(click().behaviors?.instanceProperties[0].values).toMatchObject({
    position: { x: 50, y: 50 },
    area: { left: 0, top: 0, right: 200, bottom: 200 },
    covers: false,
  });
  expect(click().behaviors?.instanceProperties[0].values).toMatchObject({
    position: { x: 35, y: 45 },
    area: { left: 10, top: 20, right: 110, bottom: 120 },
    covers: true,
  });
  expect(click().behaviors?.instanceProperties[0].values).toMatchObject({
    position: { x: 60, y: 70 },
    area: { left: 35, top: 45, right: 135, bottom: 145 },
    covers: false,
  });
  verify();
});

it('excludes edge-on sprites from pointer and drag targets while recording a miss in script queries', () => {
  const capture = fixture(`property hit as boolean = true
on spriteStep
  set hit to intersects(actor,track)
end
on spritePointer
  set opacity of sprite to 50
end`);
  const sprite = capture.project.sprites[0];
  sprite.transform = { ...capture.project.sprites[1].transform, skewDeg: 90 };
  capture.project.spans = [
    {
      id: 'slot',
      spriteId: actor,
      channelId: 'controls',
      firstFrame: 0,
      endFrame: 12,
      moveable: true,
    },
  ];
  const { run, verify } = start(capture);
  run.advance(0);
  const state = run.state();
  expect(state.behaviorFault).toBeUndefined();
  expect(state.behaviors?.instanceProperties[0].values).toEqual({ hit: false });
  expect(state.behaviors?.moveableSprites ?? []).not.toContain(actor);
  expect(state.behaviors?.pointerTargets ?? []).not.toContain(actor);
  expect(() =>
    run.input({
      kind: 'stage-pointer',
      phase: 'down',
      button: 'primary',
      pointerType: 'mouse',
      spriteId: actor,
      x: 60,
      y: 40,
      ctrl: false,
      shift: false,
      meta: false,
      alt: false,
    }),
  ).toThrow(/pointer target/);
  verify();
});

it('measures a rotated, scaled Cast pivot consistently across hits, edge writes and replay', () => {
  const capture = fixture(`property location as point = point(0,0)
property area as rect = rect(0,0,0,0)
property covers as boolean = false
on spriteActivated
  set location to spriteLoc(actor)
  set area to spriteRect(actor)
  set covers to within(track,actor)
  set puppet of sprite to true
  set rect of sprite to rect(60,40,120,140)
end`);
  capture.project.cast[0].content = {
    kind: 'asset',
    assetId: 'bitmap',
    regPoint: { x: 0, y: 0.5 },
  };
  capture.project.sprites[0].transform = {
    xPx: 0,
    yPx: 0,
    widthPx: 40,
    heightPx: 20,
    rotationRad: Math.PI / 2,
  };
  capture.project.sprites[1].transform = {
    xPx: 20,
    yPx: 70,
    widthPx: 10,
    heightPx: 10,
    rotationRad: 0,
  };
  capture.project.spans = [
    { id: 'motion', channelId: 'controls', spriteId: actor, firstFrame: 0, endFrame: 12 },
  ];
  capture.project.tracks = [
    {
      id: 'enlarge',
      spanId: 'motion',
      property: 'scale',
      keyframes: [{ id: 'start', frame: 0, value: 2 }],
    },
  ];
  const { click, verify } = start(capture);
  const first = click();
  expect(first.behaviorFault).toBeUndefined();
  expect(first.behaviors?.instanceProperties[0].values).toEqual({
    location: { x: 20, y: 10 },
    area: { left: 0, top: 10, right: 40, bottom: 90 },
    covers: true,
  });
  const position = first.behaviors!.spritePosition![0];
  expect(position.xPx).toBeCloseTo(65);
  expect(position.yPx).toBeCloseTo(25);
  expect(click().behaviors?.instanceProperties[0].values).toEqual({
    location: { x: 90, y: 40 },
    area: { left: 60, top: 40, right: 120, bottom: 140 },
    covers: false,
  });
  verify();
});

it('constrains the per-placement pivot of a shape without moving the Cast original', () => {
  const capture = fixture(`property location as point = point(0,0)
property area as rect = rect(0,0,0,0)
on spriteActivated
  set location to spriteLoc(actor)
  set area to spriteRect(actor)
  set constraint of sprite to track
  set loc of sprite to point(999,0)
end`);
  capture.project.sprites[0].transform = {
    xPx: 10,
    yPx: 20,
    widthPx: 40,
    heightPx: 20,
    rotationRad: Math.PI / 2,
  };
  capture.project.sprites[0].pivot = { x: 1, y: 0.5 };
  const { click, verify } = start(capture);
  const first = click();
  expect(first.behaviors?.instanceProperties[0].values).toEqual({
    location: { x: 50, y: 30 },
    area: { left: 40, top: -10, right: 60, bottom: 30 },
  });
  expect(first.behaviors?.spritePosition).toMatchObject([
    { xPx: 70, yPx: 10, constraintId: track },
  ]);
  expect(click().behaviors?.instanceProperties[0].values).toEqual({
    location: { x: 110, y: 20 },
    area: { left: 100, top: -20, right: 120, bottom: 20 },
  });
  verify();
});
