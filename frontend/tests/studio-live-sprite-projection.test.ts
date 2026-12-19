import { expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { SimulationEngine } from '../src/simulation/engine';
import { createBasicModel } from '../src/simulation/examples';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { measureStudioSprite, moveStudioSprite } from '../src/studio/behavior-sprite-geometry';
import { emptyStudioProject, type CastContent, type SpriteInstance } from '../src/studio/document';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import { liveSpriteProjection } from '../src/studio/live-sprite-projection';
import type { StudioPhysicsBody } from '../src/studio/physics-definition';
import type { StudioPhysicsSnapshot } from '../src/studio/physics-runtime';
import { projectStudioSpriteProperties } from '../src/studio/sprite-properties';
import { studioStageFrameSVG } from '../src/studio/stage-frame-export';
import { captureStudioStageChart, stageFrameExportAt } from '../src/studio/stage-projection';

const content: CastContent = { kind: 'shape', shape: 'rectangle', style: { fill: '#059132' } };
const sprite: SpriteInstance = {
  id: 'actor',
  castId: 'box',
  name: 'Box',
  opacity: 1,
  transform: { xPx: 20, yPx: 10, widthPx: 30, heightPx: 20, rotationRad: 0 },
};
const body: StudioPhysicsBody = {
  id: 'mass',
  type: 'kinematic',
  pose: { xM: 1, yM: -0.5, rotationRad: 0 },
  velocity: { xMps: 0, yMps: 0, angularRadps: 0 },
  collider: { id: 'circle', kind: 'circle', radiusM: 0.1 },
  friction: 0.2,
  restitution: 0,
};
const options = { seed: 42, runId: 'projection', durationSeconds: 5 };
const noModel = () => {
  throw new Error('Unnecessary model read');
};

function projectWithActor() {
  const project = emptyStudioProject();
  project.cast = [{ id: sprite.castId, name: 'Box', content }];
  project.sprites = [structuredClone(sprite)];
  project.scenes = [{ id: 'intro', name: 'Intro', frameCount: 20 }];
  project.channels = [{ id: 'main', sceneId: 'intro', name: 'Actor' }];
  project.spans = [
    { id: 'first', spriteId: sprite.id, channelId: 'main', firstFrame: 0, endFrame: 12 },
  ];
  return project;
}

it('resamples active spans across frames and scenes within a single tick, using span-local easing', () => {
  const project = projectWithActor();
  project.spans[0].firstFrame = 2;
  project.sprites.push({ ...sprite, id: 'other' });
  project.scenes.push({ id: 'outro', name: 'Outro', frameCount: 20 });
  project.channels.push({ id: 'next', sceneId: 'outro', name: 'Actor' });
  project.spans.push({
    id: 'last',
    spriteId: sprite.id,
    channelId: 'next',
    firstFrame: 0,
    endFrame: 10,
  });
  project.tracks = [
    {
      id: 'path',
      spanId: 'first',
      property: 'position',
      keyframes: [
        { id: 'a', frame: 0, value: { xPx: -4, yPx: 12 }, easing: 'ease-in' },
        { id: 'b', frame: 8, value: { xPx: 12, yPx: 20 } },
      ],
    },
    {
      id: 'turn',
      spanId: 'first',
      property: 'rotation',
      keyframes: [{ id: 'c', frame: 0, value: Math.PI / 2 }],
    },
    {
      id: 'size',
      spanId: 'first',
      property: 'scale',
      keyframes: [{ id: 'd', frame: 0, value: 2 }],
    },
  ];
  const physics = vi.fn(() => undefined);
  const read = liveSpriteProjection(project, () => 50, noModel, physics);
  expect(read('actor', 'first', 1)).toBeUndefined();
  expect(read('actor', 'first', 2)?.transform).toMatchObject({ xPx: -4, yPx: 12 });
  const midpoint = read('actor', 'first', 6)!;
  expect(midpoint).toMatchObject({
    transform: { xPx: 0, yPx: 14, rotationRad: Math.PI / 2 },
    scale: 2,
    sources: { position: { kind: 'animation', id: 'path' } },
  });
  expect(read('actor', 'last', 6)?.transform).toEqual(sprite.transform);
  expect(read('actor', 'first', 6)).toEqual(midpoint);
  expect(read('actor', 'first', 12)).toBeUndefined();
  expect(read('other', 'first', 6)).toBeUndefined();
  expect(read('actor', 'missing', 6)).toBeUndefined();
  expect(read('missing', 'first', 6)).toBeUndefined();
  expect(read('other', '', 6)?.transform).toEqual(sprite.transform);
  expect(physics).not.toHaveBeenCalled();

  // The unscaled center stays fixed as the authored top-left turns clockwise.
  const layout = measureStudioSprite(midpoint, false)!;
  expect(layout.geometry).toEqual({ x: 35, y: -6, left: -5, right: 35, top: -6, bottom: 54 });
  expect(measureStudioSprite(midpoint, true)?.geometry).toEqual({
    ...layout.geometry,
    x: 15,
    y: 24,
  });
});

it('samples live bodies and Work metrics lazily once per tick, then forgets removed bodies', () => {
  const project = projectWithActor();
  project.physics = { id: 'world', pixelsPerMetre: 100, gravityMps2: 0 };
  project.bodies = [body];
  project.sprites.push({ ...sprite, id: 'ball', bodyId: body.id }, { ...sprite, id: 'label' });
  const work = { kind: 'work', nodeId: 'work', metric: 'queueLength' } as const;
  project.propertyBindings = [
    {
      id: 'fade',
      spriteId: 'label',
      source: work,
      min: 0,
      max: 10,
      target: { kind: 'opacity', from: 0, to: 1 },
    },
    {
      id: 'move',
      spriteId: 'actor',
      source: work,
      min: 0,
      max: 8,
      target: { kind: 'position', from: { xPx: -5, yPx: 10 }, to: { xPx: 35, yPx: 90 } },
    },
    {
      id: 'size',
      spriteId: 'actor',
      source: { kind: 'body', bodyId: body.id, metric: 'speedMps' },
      min: 0,
      max: 10,
      target: { kind: 'scale', from: 1, to: 3 },
    },
    {
      id: 'turn',
      spriteId: 'actor',
      source: { kind: 'body', bodyId: body.id, metric: 'yM' },
      min: -4,
      max: 0,
      target: { kind: 'rotation', from: 0, to: Math.PI },
    },
  ];
  const engine = new SimulationEngine(
    createBasicModel({ particles: 5, processingSeconds: 1 }),
    options,
  );
  while (!engine.advance(0)) {}
  const model = vi.fn(() => engine.state());
  let tick = 0;
  let snapshot: StudioPhysicsSnapshot = {
    tick,
    bodies: [
      {
        id: body.id,
        pose: { xM: 2, yM: -2, rotationRad: Math.PI / 2 },
        velocity: { xMps: 3, yMps: 4, angularRadps: 0 },
      },
    ],
  };
  const physics = vi.fn(() => snapshot);
  const read = liveSpriteProjection(project, () => tick, model, physics);
  expect(read('label', '', 0)?.transform).toEqual(sprite.transform);
  expect(read('actor', 'first', 12)).toBeUndefined();
  expect(physics).not.toHaveBeenCalled();
  const linked = read('ball', '', 0)!;
  // Rotate the saved center-to-body offset in screen coordinates with Y down.
  expect(linked.transform.xPx).toBeCloseTo(155);
  expect(linked.transform.yPx).toBeCloseTo(255);
  expect(linked.transform.rotationRad).toBe(-Math.PI / 2);
  expect(model).not.toHaveBeenCalled();
  const first = read('actor', 'first', 0);
  expect(first).toMatchObject({
    transform: { xPx: 15, yPx: 50, rotationRad: Math.PI / 2 },
    scale: 2,
    sources: { position: { kind: 'binding', id: 'move' }, scale: { kind: 'binding', id: 'size' } },
  });
  while (!engine.advance(1)) {}
  snapshot = { tick: 3000, bodies: [] };
  expect(read('actor', 'first', 1)).toEqual(first);
  expect(read('ball', '', 1)).toEqual(linked);
  expect(model).toHaveBeenCalledOnce();
  expect(physics).toHaveBeenCalledOnce();
  tick = snapshot.tick;
  expect(read('actor', 'first', 1)).toMatchObject({
    transform: { xPx: 10, yPx: 40, rotationRad: 0 },
    scale: 1,
    sources: { rotation: { kind: 'static' }, scale: { kind: 'static' } },
  });
  expect(read('ball', '', 1)).toBeUndefined();
  expect(model).toHaveBeenCalledTimes(2);
  expect(physics).toHaveBeenCalledTimes(2);
});

it('preserves fractional offsets on untouched axes and clamps the registration point of scaled artwork', () => {
  const layout = {
    transform: { ...sprite.transform, xPx: 1.75, yPx: -3.25, widthPx: 31, heightPx: 21 },
    scale: 2,
  };
  const current = measureStudioSprite(layout, true)!;
  const point = moveStudioSprite(current, { x: -10 });
  expect(point).toEqual({ xPx: -25.5, yPx: -3.25 });
  expect(measureStudioSprite(layout, true, point)?.geometry).toMatchObject({ x: -10, y: 7 });
  const bounds = { x: 0, y: 0, left: -5, right: 10, top: 0, bottom: 15 };
  const clamped = moveStudioSprite(current, { x: -200, y: 90 }, bounds);
  expect(measureStudioSprite(layout, true, clamped)?.geometry).toEqual({
    x: -5,
    y: 15,
    left: -36,
    right: 26,
    top: -6,
    bottom: 36,
  });
  expect(measureStudioSprite(layout, true, { xPx: 999999, yPx: 0 })).toBeUndefined();
  expect(measureStudioSprite({ ...layout, scale: 0 }, false)).toBeUndefined();
});

it('restricts a position override to its own span and preserves animation, binding and physics ownership', () => {
  const project = projectWithActor();
  project.tracks = [
    {
      id: 'rotation',
      spanId: 'first',
      property: 'rotation',
      keyframes: [{ id: 'a', frame: 0, value: 1 }],
    },
    {
      id: 'path',
      spanId: 'first',
      property: 'position',
      keyframes: [{ id: 'b', frame: 4, value: { xPx: 55, yPx: 88 } }],
    },
  ];
  const at = (frame: number) =>
    projectStudioKeyframes(project, { sceneId: 'intro', frame }).get(sprite.id)!;
  const positionOverride = {
    spriteId: sprite.id,
    instanceId: 'move',
    spanId: 'first',
    xPx: 0,
    yPx: -8,
  };
  const animation = at(1);
  const display = (inputs: Parameters<typeof projectStudioSpriteProperties>[2]) =>
    projectStudioSpriteProperties(sprite, content, { positionOverride, ...inputs });
  expect(display({ animation })).toMatchObject({
    transform: { xPx: 0, yPx: -8, rotationRad: 1 },
    sources: {
      position: { kind: 'behavior', id: 'move' },
      rotation: { kind: 'animation', id: 'rotation' },
    },
  });
  expect(display({ animation: at(4) })).toMatchObject({
    transform: { xPx: 55, yPx: 88 },
    sources: { position: { kind: 'animation', id: 'path' } },
  });
  expect(display({ animation: { ...animation, spanId: 'other' } })?.transform).toMatchObject({
    xPx: 20,
    yPx: 10,
  });
  expect(display({})?.transform).toEqual(sprite.transform);
  expect(
    display({ positionOverride: { ...positionOverride, spanId: '' } })?.transform,
  ).toMatchObject({ xPx: 0, yPx: -8 });
  expect(
    display({ animation, binding: { position: { id: 'queue', value: { xPx: 35, yPx: 16 } } } }),
  ).toMatchObject({
    transform: { xPx: 35, yPx: 16 },
    sources: { position: { kind: 'binding', id: 'queue' } },
  });
  expect(
    display({
      animation,
      body,
      physics: { bodyPose: { ...body.pose, xM: 2 }, pixelsPerMetre: 100 },
    }),
  ).toMatchObject({
    transform: { xPx: 120, yPx: 10, rotationRad: 0 },
    sources: { position: { kind: 'physics', id: body.id } },
  });
});

it('exports the moved placement in a live SVG while Score preview and authored artwork stay unchanged', () => {
  const project = projectWithActor();
  project.stageFrame = { widthPx: 200, heightPx: 120, background: 'transparent' };
  const source = {
    id: 'script',
    version: 4,
    name: 'Move on entry',
    source: 'on spriteEntered\n  set position of sprite to 82, 40\nend',
  };
  project.behaviorInstances = [
    { id: 'move', definitionId: source.id, spriteId: sprite.id, enabled: true, parameters: {} },
  ];
  const graph = blankGraph('Moving box');
  const model = createEmptySimulationModel();
  const worker = new StudioWorkerRun({ project, model, options, behaviorSources: [source] });
  const transform = () => {
    const frozen = stageFrameExportAt(graph, {
      kind: 'run',
      run: {
        id: options.runId,
        diagramId: graph.diagram.id,
        diagramVersion: graph.diagram.version,
        snapshotId: 1,
        resetRevision: 0,
        opening: {},
        project,
        stageChart: captureStudioStageChart(graph, project),
        model,
        options,
        state: worker.state(),
      },
    });
    const svg = new DOMParser().parseFromString(studioStageFrameSVG(frozen), 'image/svg+xml');
    expect(svg.querySelector('parsererror')).toBeNull();
    return svg
      .querySelector('rect[fill="#059132"]')
      ?.closest('g[transform]')
      ?.getAttribute('transform');
  };
  try {
    worker.play();
    while (!worker.advance(0)) {}
    expect(worker.state().behaviorFault).toBeUndefined();
    expect(transform()).toBe('translate(97 50) rotate(0) scale(1) translate(-15 -10)');
    worker.seekPreview({ sceneId: 'intro', frame: 2 });
    expect(transform()).toBe('translate(35 20) rotate(0) scale(1) translate(-15 -10)');
    worker.leavePreview();
    expect(transform()).toBe('translate(97 50) rotate(0) scale(1) translate(-15 -10)');
    expect(project.sprites[0].transform).toEqual(sprite.transform);
  } finally {
    worker.dispose();
  }
});
