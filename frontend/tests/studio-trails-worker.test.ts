import { expect, it } from 'vitest';
import { createBasicModel } from '../src/simulation/examples';
import type { StudioRunCapture, StudioStagePointerIntent } from '../src/simulation/protocol';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { emptyStudioProject } from '../src/studio/document';
import { studioTrailSlots, visibleStudioTrails } from '../src/studio/sprite-trails';
import { StudioTrailRecorder } from '../src/studio/trail-recorder';
import { StudioPhysicsRuntime } from '../src/studio/physics-runtime';

function capture(): StudioRunCapture {
  const project = emptyStudioProject();
  project.scenes = [
    { id: 'paper', name: 'Paper', frameCount: 30 },
    { id: 'next', name: 'New page', frameCount: 30 },
  ];
  project.markers = [
    { id: 'jump', name: 'Skip ahead', sceneId: 'paper', frame: 8 },
    { id: 'clear', name: 'Turn page', sceneId: 'next', frame: 0 },
  ];
  project.cast = [{ id: 'dot', name: 'Dot', content: { kind: 'shape', shape: 'ellipse' } }];
  project.sprites = [
    {
      id: 'pen',
      castId: 'dot',
      name: 'Pen',
      trails: true,
      opacity: 1,
      transform: { xPx: 10, yPx: 20, widthPx: 10, heightPx: 10, rotationRad: 0 },
    },
  ];
  project.channels = [{ id: 'stroke', sceneId: 'paper', name: 'Stroke' }];
  project.spans = [
    { id: 'path', spriteId: 'pen', channelId: 'stroke', firstFrame: 0, endFrame: 30 },
  ];
  project.tracks = [
    {
      id: 'motion',
      property: 'position',
      spanId: 'path',
      keyframes: [
        { id: 'start', frame: 0, value: { xPx: 10, yPx: 20 } },
        { id: 'end', frame: 10, value: { xPx: 210, yPx: 20 } },
      ],
    },
  ];
  return {
    project,
    model: createEmptySimulationModel(),
    options: { durationSeconds: 2, seed: 42, runId: 'trails' },
  };
}

function positions(run: StudioWorkerRun) {
  const layer = run.state().trails?.find(({ spriteId }) => spriteId === 'pen');
  return layer?.marks.flatMap((mark) => ('sprite' in mark ? [mark.sprite.transform.xPx] : []));
}

function verifyReplay(history: StudioReplayHistory, run: StudioWorkerRun) {
  const replay = history.prepare(run);
  let verified = false;
  for (let i = 0; i < 50 && !verified; i++) verified = replay.advance();
  expect(verified).toBe(true);
  expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
}

it('keeps only exposed channel stamps, skipping hidden anchors and staying behind scripted artwork', () => {
  const config = capture();
  const run = new StudioWorkerRun(config);
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  run.advance(200);
  const layer = run.state().trails![0];
  expect(layer.marks[0]).toMatchObject({ channelId: 'stroke' });
  const marks = [layer.marks[0], { ...layer.marks[1], channelId: 'alt' }];
  const mixed = [{ ...layer, marks }];
  const [pen] = config.project.sprites;
  const front = { ...pen, id: 'foreground' };
  const runtime = { ...pen, id: 'scripted', runtimeChannel: 3 };
  const hidden = { hiddenChannelIds: new Set(['stroke']) };
  expect(visibleStudioTrails([layer], hidden, [pen, front], [front])).toEqual([]);
  const shown = visibleStudioTrails(mixed, hidden, [pen, front], [front]);
  expect(shown).toEqual([{ ...layer, beforeId: front.id, marks: [marks[1]] }]);
  const solo = visibleStudioTrails(mixed, { ...hidden, soloChannelId: 'stroke' }, [pen], []);
  expect(solo).toEqual([{ ...layer, beforeId: undefined, marks: [marks[0]] }]);
  const slots = studioTrailSlots([front, runtime], [...shown, ...solo]);
  expect(slots.get(front.id)).toEqual(shown);
  expect(slots.get(runtime.id)).toEqual(solo);
  expect(studioTrailSlots([front], solo).get(undefined)).toEqual(solo);
});

it('retains the live trail across pause and preview, skipping unvisited frames on a jump', () => {
  const run = new StudioWorkerRun(capture());
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  run.advance(200);
  expect(positions(run)).toEqual([10, 30]);
  history.apply(run, { kind: 'studio-pause' });
  const paused = structuredClone(run.state());
  history.apply(run, { kind: 'studio-preview', position: { sceneId: 'paper', frame: 6 } });
  expect(run.state().trails).toBeUndefined();
  history.apply(run, { kind: 'studio-leave-preview' });
  expect(run.state()).toEqual(paused);
  history.apply(run, { kind: 'studio-play' });
  const tick = history.apply(run, {
    kind: 'studio-input',
    intent: { kind: 'goto', markerId: 'jump' },
  });
  run.advance(tick + 100);
  history.apply(run, { kind: 'studio-pause' });
  expect(run.state().score.position.frame).toBe(9);
  expect(positions(run)).toEqual([10, 30, 50, 170]);
  verifyReplay(history, run);
  run.play();
  run.advance(run.input({ kind: 'goto', markerId: 'clear' }));
  expect(run.state().trails).toBeUndefined();
});

it('keeps painting through muted transitions on playback and replay', () => {
  const config = capture();
  config.project.transitionPoints = [
    { id: 'out', sceneId: 'paper', frame: 3, kind: 'fadeOut', durationFrames: 2 },
  ];
  config.project.disabledScoreEffects = ['transition'];
  const run = new StudioWorkerRun(config);
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  run.advance(600);
  expect(positions(run)).toEqual([10, 30, 50, 70, 90, 110]);
  history.apply(run, { kind: 'studio-pause' });
  verifyReplay(history, run);
});

it('clears trails on a Stage fade and omits the poses painted while the Stage is hidden', () => {
  const config = capture();
  config.project.markers![0].frame = 9;
  config.project.transitionPoints = [
    { id: 'out', sceneId: 'paper', frame: 3, kind: 'fadeOut', durationFrames: 2 },
    { id: 'in', sceneId: 'paper', frame: 7, kind: 'fadeIn', durationFrames: 2 },
  ];
  const run = new StudioWorkerRun(config);
  run.play();
  run.advance(200);
  expect(positions(run)).toEqual([10, 30]);
  run.advance(300);
  expect(run.state().trails).toBeUndefined();
  run.advance(400);
  expect(positions(run)).toEqual([70]);
  run.advance(500);
  expect(run.state().trails).toBeUndefined();
  run.advance(800);
  expect(run.state().trails).toBeUndefined();
  run.advance(900);
  expect(positions(run)).toEqual([170]);

  // Jumping over both fades never enters either transition.
  run.reset();
  run.play();
  run.advance(200);
  run.advance(run.input({ kind: 'goto', markerId: 'jump' }));
  expect(positions(run)).toEqual([10, 30, 50]);
});

it('only a composited video can wipe a trail as it moves through the pen footprint', () => {
  const score = new StudioWorkerRun(capture()).state().score;
  function wiped(saved: boolean, override?: boolean) {
    const { project } = capture();
    project.cast.push({
      id: 'film',
      name: 'Film',
      content: { kind: 'media', assetId: 'movie', directToStage: saved },
    });
    project.sprites.push({ ...project.sprites[0], id: 'screen', castId: 'film', trails: false });
    project.channels.push({ id: 'screen-channel', sceneId: 'paper', name: 'Film' });
    project.spans.push({
      ...project.spans[0],
      id: 'screen-span',
      spriteId: 'screen',
      channelId: 'screen-channel',
    });
    project.tracks!.push({ ...project.tracks![0], id: 'second-path', spanId: 'screen-span' });
    const recorder = new StudioTrailRecorder(project);
    for (const frame of [0, 1, 2]) {
      recorder.sample({
        score: { ...score, started: true, position: { sceneId: 'paper', frame } },
        behaviors: {
          spriteOpacity: [],
          spriteColor: [],
          directToStage:
            override === undefined ? undefined : [{ castId: 'film', enabled: override }],
        },
      });
    }
    const marks = recorder.layers()[0].marks;
    expect(marks.some((m) => 'sprite' in m)).toBe(true);
    return marks.some((m) => 'erase' in m);
  }
  expect(wiped(false)).toBe(true);
  expect(wiped(true)).toBe(false);
  expect(wiped(true, false)).toBe(true);
  expect(wiped(false, true)).toBe(false);
});

it('suspends vector Trails while direct and stamps at the saved opacity when a script turns the mode off', () => {
  const score = new StudioWorkerRun(capture()).state().score;
  const { project } = capture();
  project.cast[0].content = {
    kind: 'vector',
    intrinsicSize: { widthPx: 10, heightPx: 10 },
    paths: [
      {
        closed: false,
        vertices: [
          { x: 0, y: 0 },
          { x: 10, y: 10 },
        ],
      },
    ],
    fill: { kind: 'none' },
    stroke: '#ff8844',
    strokeWidthPx: 2,
  };
  const sprite = project.sprites[0];
  sprite.directToStage = true;
  sprite.opacity = 0.25;
  const recorder = new StudioTrailRecorder(project);
  function sample(frame: number, enabled?: boolean) {
    recorder.sample({
      score: { ...score, started: true, position: { sceneId: 'paper', frame } },
      behaviors: {
        spriteOpacity: [],
        spriteColor: [],
        spriteDirectToStage: enabled === undefined ? undefined : [{ spriteId: sprite.id, enabled }],
      },
    });
  }
  sample(0);
  sample(1);
  sample(2, false);
  expect(recorder.layers()).toEqual([]);
  sample(3, false);
  expect(recorder.layers()[0].marks).toMatchObject([
    { sprite: { opacity: 0.25, directToStage: false } },
  ]);
  expect(sprite.directToStage).toBe(true);
});

it('leaves the final stamp in its Score layer after the pen span ends', () => {
  const config = capture();
  const { project } = config;
  project.stageLayerOrder = 'score';
  project.spans[0].endFrame = 3;
  project.tracks![0].keyframes[1] = { id: 'end', frame: 2, value: { xPx: 50, yPx: 20 } };
  // The saved order is pen, front, back. The channel order is back, pen, front.
  for (const id of ['front', 'back']) {
    project.sprites.push({ ...project.sprites[0], id, name: id, trails: false });
    const channel = { id: id + '-channel', name: id, sceneId: 'paper' };
    if (id === 'front') project.channels.push(channel);
    else project.channels.unshift(channel);
    project.spans.push({
      id: id + '-span',
      spriteId: id,
      channelId: channel.id,
      firstFrame: 0,
      endFrame: 30,
    });
  }
  const run = new StudioWorkerRun(config);
  run.play();
  run.advance(200);
  expect(run.state().trails?.[0].beforeId).toBe('pen');
  run.advance(500);
  expect(run.state().score.activeSpriteIds).not.toContain('pen');
  expect(run.state().trails).toMatchObject([{ spriteId: 'pen', beforeId: 'front' }]);
  expect(positions(run)).toEqual([10, 30, 50]);
});

it('retains each departed Cast exposure and its dimensions without stamping repeated frames', () => {
  const config = capture();
  const { project } = config;
  delete project.tracks;
  project.cast.push({ id: 'bar', name: 'Bar', content: { kind: 'shape', shape: 'rectangle' } });
  project.spans[0].castFrames = [
    { frame: 2, castId: 'bar', widthScale: 2, heightScale: 0.5 },
    { frame: 5, castId: 'dot' },
  ];
  const run = new StudioWorkerRun(config);
  run.play();
  run.advance(100);
  expect(run.state().trails).toBeUndefined();
  run.advance(200);
  const first = run.state().trails?.[0].marks;
  run.advance(800);
  expect(first).toHaveLength(1);
  expect(run.state().trails?.[0].marks).toMatchObject([
    { sprite: { castId: 'dot', transform: { xPx: 10, yPx: 20, widthPx: 10, heightPx: 10 } } },
    { sprite: { castId: 'bar', transform: { xPx: 5, yPx: 22.5, widthPx: 20, heightPx: 5 } } },
  ]);
  expect(project.sprites[0].castId).toBe('dot');
});

it('evicts the oldest stamps across both pens at 4,096 marks and replays the same history', () => {
  const config = capture();
  const { project } = config;
  config.options.durationSeconds = 150;
  project.scenes[0].frameCount = 4097;
  project.spans[0].endFrame = 4097;
  project.sprites.push({ ...project.sprites[0], id: 'second', name: 'Second' });
  project.channels.push({ id: 'line', name: 'Line', sceneId: 'paper' });
  project.spans.push({
    ...project.spans[0],
    id: 'line-span',
    channelId: 'line',
    spriteId: 'second',
  });
  project.tracks = project.spans.map(({ id }, index) => ({
    id: 'motion-' + id,
    property: 'position',
    spanId: id,
    keyframes: [
      { id: 'start-' + id, frame: 0, value: { xPx: 0, yPx: 20 + 20 * index } },
      { id: 'end-' + id, frame: 4096, value: { xPx: 4096, yPx: 20 + 20 * index } },
    ],
  }));
  const run = new StudioWorkerRun(config);
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  while (!run.advance(204_800)) {}
  const full = positions(run);
  expect(full).toHaveLength(2048);
  run.advance(205_100);
  history.apply(run, { kind: 'studio-pause' });
  const layers = run.state().trails!;
  expect(layers.map(({ spriteId }) => spriteId)).toEqual(['pen', 'second']);
  for (const { marks } of layers) {
    expect(marks.map((mark) => 'sprite' in mark && mark.sprite.transform.xPx)).toEqual(
      Array.from({ length: 2048 }, (_, i) => i + 3),
    );
  }
  expect(full?.[0]).toBe(0);
  verifyReplay(history, run);
});

it('commits the final live pose before entering preview during a sliced model update', () => {
  const config = capture();
  config.model = createBasicModel({ particles: 800, processingSeconds: 1 });
  const run = new StudioWorkerRun(config);
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  expect(run.advance(0)).toBe(false);
  history.apply(run, { kind: 'studio-preview', position: { sceneId: 'paper', frame: 6 } });
  while (!run.advance(0)) {}
  expect(run.state().preview?.position.frame).toBe(6);
  history.apply(run, { kind: 'studio-leave-preview' });
  history.apply(run, { kind: 'studio-play' });
  run.advance(100);
  history.apply(run, { kind: 'studio-pause' });
  expect(positions(run)).toEqual([10]);
  verifyReplay(history, run);
});

it('clears trails on reset and stop, and leaves runs without Trails unchanged', () => {
  const config = capture();
  const run = new StudioWorkerRun(config);
  const ready = structuredClone(run.replayProjection());
  run.play();
  run.advance(300);
  expect(positions(run)).toEqual([10, 30, 50]);
  run.reset();
  expect(run.replayProjection()).toEqual(ready);
  run.play();
  run.advance(100);
  expect(positions(run)).toEqual([10]);
  run.pause();
  run.finalize();
  expect(run.state().trails).toBeUndefined();

  delete config.project.sprites[0].trails;
  const plain = new StudioWorkerRun(config);
  plain.play();
  plain.advance(300);
  expect(plain.state()).not.toHaveProperty('trails');
  expect(plain.replayProjection()).not.toHaveProperty('trails');
});

it('records drag positions during a Score hold, independent of how often the UI reads state', () => {
  const config = capture();
  delete config.project.tracks;
  config.project.spans[0].moveable = true;
  const run = new StudioWorkerRun(config);
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  history.apply(run, { kind: 'studio-input', intent: { kind: 'hold' } });
  run.advance(0);
  function point(phase: StudioStagePointerIntent['phase'], x: number) {
    const intent: StudioStagePointerIntent = {
      kind: 'stage-pointer',
      spriteId: 'pen',
      pointerType: 'mouse',
      button: 'primary',
      phase,
      x,
      y: 25,
      alt: false,
      ctrl: false,
      shift: false,
      meta: false,
    };
    run.advance(history.apply(run, { kind: 'studio-input', intent }));
  }
  point('down', 15);
  point('drag', 45);
  point('drag', 85);
  point('up', 125);
  history.apply(run, { kind: 'studio-pause' });
  expect(run.state().score).toMatchObject({ held: true, position: { frame: 0 } });
  expect(positions(run)).toEqual([10, 40, 80]);
  verifyReplay(history, run);
});

it('samples live physics steps between Score frames while held', () => {
  const config = capture();
  delete config.project.tracks;
  config.project.sprites[0].bodyId = 'carriage';
  config.project.physics = { id: 'rail', pixelsPerMetre: 100, gravityMps2: 0 };
  config.project.bodies = [
    {
      id: 'carriage',
      type: 'kinematic',
      pose: { xM: 0, yM: 0, rotationRad: 0 },
      velocity: { xMps: 12, yMps: 0, angularRadps: 0 },
      collider: { id: 'wheel', kind: 'circle', radiusM: 0.05 },
      restitution: 0,
      friction: 0,
    },
  ];
  const run = new StudioWorkerRun(config, StudioPhysicsRuntime);
  run.play();
  run.input({ kind: 'hold' });
  run.advance(150);
  expect(run.state().score.position.frame).toBe(0);
  expect(positions(run)).toEqual([10, 30, 50]);
});

it('keeps the final model-driven trail available for replay at the natural horizon', () => {
  const config = capture();
  delete config.project.tracks;
  config.model = createBasicModel({ particles: 3, processingSeconds: 0.03 });
  config.options.durationSeconds = 0.1;
  config.project.propertyBindings = [
    {
      id: 'queue',
      spriteId: 'pen',
      source: { kind: 'work', nodeId: 'work', metric: 'queueLength' },
      min: 0,
      max: 2,
      target: { kind: 'position', from: { xPx: 10, yPx: 20 }, to: { xPx: 90, yPx: 20 } },
    },
  ];
  const run = new StudioWorkerRun(config);
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  history.apply(run, { kind: 'studio-input', intent: { kind: 'hold' } });
  run.advance(run.horizonTick);
  expect(run.state().status).toBe('completed');
  expect(positions(run)).toEqual([90, 50]);
  verifyReplay(history, run);
  history.apply(run, { kind: 'studio-finalize' });
  expect(run.state().trails).toBeUndefined();
  verifyReplay(history, run);
});
