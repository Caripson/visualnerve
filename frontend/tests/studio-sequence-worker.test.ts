import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import type { StudioRuntimeIntent, StudioRunCapture } from '../src/simulation/protocol';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { createBitmap, encodeBitmapPng } from '../src/studio/bitmap';
import { emptyStudioProject, type StudioAssetV1 } from '../src/studio/document';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import { projectStudioSpriteProperties } from '../src/studio/sprite-properties';

const spriteId = crypto.randomUUID();
const probe = crypto.randomUUID();
const blank = crypto.randomUUID(),
  red = crypto.randomUUID(),
  blue = crypto.randomUUID();
const modifiers = { shift: false, ctrl: false, alt: false, meta: false };
const pointer = {
  kind: 'stage-pointer',
  spriteId,
  phase: 'down',
  button: 'primary',
  pointerType: 'mouse',
  x: 25,
  y: 20,
  ...modifiers,
} as const;
const key = {
  kind: 'stage-key',
  spriteId,
  phase: 'down',
  key: 'a',
  code: 'KeyA',
  repeat: false,
  ...modifiers,
} as const;
const click = { kind: 'sprite-activate', spriteId, input: 'api' } as const;

function bitmap(color: string): StudioAssetV1 {
  const bytes = encodeBitmapPng(createBitmap(1, 1, color));
  return {
    id: crypto.randomUUID(),
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    widthPx: 1,
    heightPx: 1,
    byteLength: bytes.length,
    data: Buffer.from(bytes).toString('base64'),
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

function sequence(): StudioRunCapture {
  const project = emptyStudioProject();
  project.scenes = [{ id: 'scene', name: 'Frames', frameCount: 12 }];
  project.channels = [{ id: 'images', name: 'Images', sceneId: 'scene' }];
  project.assets = [bitmap('#00000000'), bitmap('#ff0000'), bitmap('#0000ff')];
  project.cast = [blank, red, blue].map((id, i) => ({
    id,
    name: ['Blank', 'Red', 'Blue'][i],
    content: {
      kind: 'asset',
      assetId: project.assets[i].id,
      ...(i === 2 && { regPoint: { x: 0.25, y: 0.5 } }),
    },
  }));
  const disc = crypto.randomUUID();
  project.cast.push({ id: disc, name: 'Disc', content: { kind: 'shape', shape: 'ellipse' } });
  project.sprites = [
    {
      id: spriteId,
      name: 'Sequence',
      castId: blank,
      matte: true,
      opacity: 1,
      transform: { xPx: 10, yPx: 0, widthPx: 40, heightPx: 40, rotationRad: 0 },
    },
    {
      id: probe,
      name: 'Probe',
      castId: disc,
      matte: true,
      opacity: 1,
      transform: { xPx: 22, yPx: 18, widthPx: 4, heightPx: 4, rotationRad: 0 },
    },
  ];
  project.spans = [
    {
      id: 'span',
      spriteId,
      channelId: 'images',
      firstFrame: 0,
      endFrame: 9,
      castFrames: [
        { frame: 1, castId: red },
        { frame: 3, castId: blue },
        { frame: 5, castId: blank },
      ],
    },
  ];
  const bind = (id: string) => ({ id, definitionId: id, enabled: true, parameters: {} });
  project.behaviorInstances = [{ ...bind('monitor'), spriteId, parameters: { probe } }];
  project.castBehaviors = [
    { ...bind('red'), castId: red },
    { ...bind('blue'), castId: blue },
  ];
  const source = (id: string, source: string) => ({ id, name: id, version: 4, source });
  return {
    project,
    model: createEmptySimulationModel(),
    options: { durationSeconds: 3, seed: 1, runId: 'sequence' },
    behaviorSources: [
      source(
        'monitor',
        `parameter probe as text
global edge as number = 0
global hit as boolean = false
global visits as number = 0
property held as boolean = false
on spriteEntered
  set visits to visits + 1
end
on spriteStep
  set edge to left(spriteRect(event.spriteId))
  set hit to within(probe, event.spriteId)
  if event.frame == 0 then
    send "opening" to all sprites after 150 ticks
  end if
  if event.frame == 1 then
    send "pulse" to all sprites after 210 ticks
  end if
end
on spriteActivated
  if held then
    set puppet of sprite to false
    set held to false
  else
    set puppet of sprite to true
    set held to true
  end if
end`,
      ),
      ...['red', 'blue'].map((id) =>
        source(
          id,
          `global route as text = ""
on castPointer
  set route to concat(route, "${id}P")
end
on castKey
  set route to concat(route, "${id}K")
end
on castMessage
  set route to concat(route, "${id}M")
end`,
        ),
      ),
    ],
  };
}

function start(capture: StudioRunCapture) {
  const run = new StudioWorkerRun(capture);
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  const advance = (to: number) => {
    while (!run.advance(to)) {}
    const snapshot = run.state();
    expect(snapshot.behaviorFault).toBeUndefined();
    return snapshot.behaviors!;
  };
  const input = (intent: StudioRuntimeIntent) =>
    advance(history.apply(run, { kind: 'studio-input', intent }));
  const verify = () => {
    history.apply(run, { kind: 'studio-pause' });
    const replay = history.prepare(run);
    for (let i = 0; i < 100 && !replay.advance(); i++) {}
    expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
  };
  return { run, advance, input, verify };
}

it('samples shape outlines, bitmap registration and frame sizes under rotation, scale and puppet holds', () => {
  const capture = sequence();
  const p = capture.project;
  p.cast[0].content = { kind: 'shape', shape: 'rectangle' };
  p.cast[1].content = { kind: 'shape', shape: 'ellipse' };
  p.sprites[1].transform = { xPx: 11, yPx: -59, widthPx: 4, heightPx: 4, rotationRad: 0 };
  p.spans[0].castFrames = [blank, red, blue].map((castId, frame) => ({
    castId,
    frame,
    widthScale: 2,
    heightScale: 0.5,
  }));
  p.tracks = [
    {
      id: 'turn',
      spanId: 'span',
      property: 'rotation',
      keyframes: [{ id: 'a', frame: 0, value: Math.PI / 2 }],
    },
    { id: 'zoom', spanId: 'span', property: 'scale', keyframes: [{ id: 'b', frame: 0, value: 2 }] },
  ];
  const { advance, input, verify } = start(capture);
  const check = (tick: number, top: number, hit: boolean) => {
    const snapshot = advance(tick);
    const row = snapshot.trace
      .filter((item) => item.event.kind === 'spriteStep' && item.outcome === 'handled')
      .at(-1)!;
    expect(row.spriteGeometry).toMatchObject([
      { spriteId, left: 10, top, right: 50, bottom: top + 160 },
    ]);
    expect(row.spriteHits).toMatchObject([{ matte: true, within: hit }]);
  };
  check(0, -60, true);
  check(100, -60, false);
  input(click);
  check(300, -60, false);
  input(click);
  check(400, -20, false);
  verify();
});

it.each(['drag', 'script'])(
  'stores a %s in base coordinates across sizes and lets VNS set rect take ownership',
  (method) => {
    const capture = sequence();
    const p = capture.project;
    p.spans[0].moveable = true;
    p.spans[0].castFrames = [
      { castId: red, frame: 0, widthScale: 2, heightScale: 0.5 },
      { castId: red, frame: 2, widthScale: 0.5, heightScale: 1.5 },
      { castId: red, frame: 4, widthScale: 3, heightScale: 2 },
    ];
    capture.behaviorSources![0].source = `parameter probe as text
global box as text = ""
on spriteEntered
  ${method === 'script' ? 'set loc of sprite to point(40, 35)' : ''}
end
on spriteStep
  set box to asText(spriteRect(event.spriteId))
end
on spriteActivated
  set rect of sprite to rect(55, 22, 75, 58)
end`;
    const { advance, input, verify } = start(capture);
    advance(0);
    if (method === 'drag') {
      input(pointer);
      input({ ...pointer, phase: 'drag', x: pointer.x + 10, y: pointer.y + 15 });
    }
    const check = (tick: number, xPx: number, yPx: number, widthPx: number, heightPx: number) => {
      const snapshot = advance(tick);
      const pose = projectStudioKeyframes(p, { sceneId: 'scene', frame: tick / 100 });
      const rendered = projectStudioSpriteProperties(p.sprites[0], p.cast[1].content, {
        animation: pose.get(spriteId),
        positionOverride: snapshot.spritePosition![0],
      })!;
      expect(rendered.transform).toMatchObject({ xPx, yPx, widthPx, heightPx });
      expect(snapshot.globals?.box).toBe(
        `rect(${xPx}, ${yPx}, ${xPx + widthPx}, ${yPx + heightPx})`,
      );
    };
    check(100, 0, 25, 80, 20);
    check(200, 30, 5, 20, 60);
    if (method === 'drag') input({ ...pointer, phase: 'up', x: pointer.x + 10, y: pointer.y + 15 });
    check(300, 30, 5, 20, 60);
    input(click);
    check(400, 55, 22, 20, 36);
    verify();
  },
);

it('routes input and delayed broadcasts to the sampled member, preserving one placement lifecycle', () => {
  const capture = sequence();
  const { run, advance, input, verify } = start(capture);
  expect(run.state().behaviors?.pointerTargets).toBeUndefined();
  expect(run.state().behaviors?.keyTargets).toEqual([]);
  expect(advance(0).globals).toMatchObject({ edge: 10, hit: false, visits: 1 });
  expect(advance(100)).toMatchObject({
    keyTargets: [spriteId],
    pointerTargets: [spriteId],
    globals: { edge: 10, hit: true },
  });
  input(pointer);
  expect(input(key).globals?.route).toBe('redPredK');
  const later = advance(310);
  expect(later.globals).toMatchObject({ edge: 20, hit: true, visits: 1, route: 'redPredKblueM' });
  const handlers = later.trace.filter(
    (r) => r.outcome === 'handled' && r.event.kind === 'castMessage',
  );
  expect(handlers.map((r) => r.event)).toMatchObject([
    { spriteId, castId: blue, message: 'pulse' },
  ]);
  expect(input(pointer).globals?.route).toBe('redPredKblueMblueP');
  expect(advance(500)).toMatchObject({
    keyTargets: [],
    globals: { edge: 10, hit: false, visits: 1 },
  });
  expect(run.state().behaviors?.pointerTargets).toBeUndefined();
  expect(input({ ...key, phase: 'up' }).keyboard?.heldCodes).toEqual([]);
  expect(capture.project.sprites[0].castId).toBe(blank);
  verify();
});

it('uses a frame-zero replacement for opening input and refreshes focus immediately at puppet release', () => {
  const capture = sequence();
  capture.project.spans[0].castFrames = [
    { frame: 0, castId: blue },
    { frame: 2, castId: blank },
  ];
  const { run, advance, input, verify } = start(capture);
  expect(run.state().behaviors).toMatchObject({
    pointerTargets: [spriteId],
    keyTargets: [spriteId],
  });
  expect(input(pointer).globals?.route).toBe('blueP');
  input(click);
  expect(advance(400)).toMatchObject({
    pointerTargets: [spriteId],
    keyTargets: [spriteId],
    globals: { edge: 20, hit: true, visits: 1 },
    puppetChannels: [{ frame: 0 }],
  });
  // Both the opening broadcast and the frame-one broadcast see the pinned bitmap.
  expect(input(key).globals?.route).toBe('bluePblueMblueMblueK');
  const released = input(click);
  expect(released.pointerTargets).toBeUndefined();
  expect(released.keyTargets).toEqual([]);
  expect(advance(500).globals).toMatchObject({ edge: 10, hit: false, visits: 1 });
  verify();
});

it('samples relative to a later span and returns to the saved member on a new span', () => {
  const capture = sequence();
  capture.project.sprites[0].castId = red;
  const [span] = capture.project.spans;
  span.firstFrame = 2;
  span.endFrame = 7;
  span.castFrames = [
    { frame: 1, castId: blue },
    { frame: 2, castId: blank },
  ];
  capture.project.spans.push({
    id: 'again',
    channelId: span.channelId,
    spriteId,
    firstFrame: 7,
    endFrame: 10,
  });
  const { advance, input, verify } = start(capture);
  expect(advance(200).globals).toMatchObject({ edge: 10, hit: true });
  expect(input(pointer).globals?.route).toBe('redP');
  expect(advance(300).globals).toMatchObject({ edge: 20, hit: true });
  expect(input(pointer).globals?.route).toBe('redPblueP');
  expect(advance(400).pointerTargets).toBeUndefined();
  expect(advance(600).keyTargets).toEqual([]);
  expect(advance(700)).toMatchObject({
    pointerTargets: [spriteId],
    keyTargets: [spriteId],
    globals: { edge: 10, hit: true, visits: 2 },
  });
  expect(input(pointer).globals?.route).toBe('redPbluePredP');
  verify();
});
