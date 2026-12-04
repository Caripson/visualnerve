// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { getBehaviorLibrary } from '../src/behaviors/document';
import { compileStudioBehavior, type BehaviorBindings } from '../src/behaviors/language';
import { blankGraph, type Graph } from '../src/model/types';
import type { StudioRunCapture } from '../src/simulation/protocol';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { ensureStudioScene } from '../src/studio/authoring';
import type { StudioBehaviorSource } from '../src/studio/behavior-runtime';
import { getStudioProject, type StudioProjectV1 } from '../src/studio/document';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import {
  drawStudioShape,
  enableStudioSpritePhysics,
  updateStudioPhysicsBody,
} from '../src/studio/physics-authoring';
import { StudioPhysicsRuntime } from '../src/studio/physics-runtime';
import { upsertStudioPropertyBinding } from '../src/studio/property-binding-authoring';
import { projectStudioPropertyBindings } from '../src/studio/property-bindings';
import { upsertStudioScene } from '../src/studio/score-authoring';
import { studioScoreFrameTicks } from '../src/studio/score-runtime';
import { suggestedStudioScoreDurationSeconds } from '../src/studio/score-tempo';
import { createStudioTemplateGraph } from '../src/studio/template-graphs';

const guide = readFileSync(
  new URL('../../hugo/content/help/studio-recipes.md', import.meta.url),
  'utf8',
).replaceAll('\r\n', '\n');

const code = Array.from(
  guide.matchAll(/<!-- vn-studio-script: ([a-z-]+) v(\d+) -->\n```text\n([\s\S]*?)\n```/g),
  ([, id, version, source]): StudioBehaviorSource => ({
    id,
    name: id,
    version: Number(version),
    source,
  }),
);

function source(id: string) {
  const definition = code.find((entry) => entry.id === id);
  if (!definition) throw new Error(`The Studio recipes are missing ${id}.`);
  return definition;
}

function modelRun(graph: Graph, changes: Partial<StudioRunCapture> = {}) {
  const project = changes.project ?? getStudioProject(graph)!;
  const model = graph.simulation ?? createEmptySimulationModel();
  return new StudioWorkerRun(
    {
      project,
      model,
      behaviorSources: getBehaviorLibrary(graph).definitions,
      options: {
        ...model.defaults,
        durationSeconds:
          graph.simulation?.defaults.durationSeconds ??
          suggestedStudioScoreDurationSeconds(project.scenes, project.tempoPoints),
        seed: 42,
        runId: 'published-recipe',
      },
      ...changes,
    },
    StudioPhysicsRuntime,
  );
}

function advance(run: StudioWorkerRun, tick: number) {
  while (!run.advance(tick)) {}
  return run.state();
}

function enableDefinition(
  project: StudioProjectV1,
  definition: StudioBehaviorSource,
  attachments: { spriteId: string; parameters: BehaviorBindings }[],
) {
  return {
    ...project,
    behaviorInstances: attachments.map(({ spriteId, parameters }) => ({
      id: crypto.randomUUID(),
      spriteId,
      definitionId: definition.id,
      enabled: true,
      parameters,
    })),
  };
}

function activate(run: StudioWorkerRun, spriteId: string, input: 'pointer' | 'keyboard' | 'touch') {
  return advance(run, run.input({ kind: 'sprite-activate', spriteId, input }));
}

function rushRun(graph: Graph) {
  const model = graph.simulation!;
  const scenarioId = model.scenarios.find(({ name }) => name === 'Rush hour')!.id;
  return modelRun(graph, {
    options: { ...model.defaults, scenarioId, seed: 42, runId: 'published-checkout' },
    queueSignals: { upper: 20, lower: 10, upSignal: 'rush', downSignal: 'normal' },
  });
}

it('compiles every published Script example in the Studio sprite host', () => {
  expect(code.map(({ id }) => id)).toEqual([
    'toggle-dimming',
    'highlight-sprite',
    'instance-opacity',
    'marker-activation',
    'floor-contact',
  ]);
  expect(guide.match(/^```text$/gm)).toHaveLength(code.length);
  for (const { id, version, source } of code) {
    expect(compileStudioBehavior(source, version, 'sprite'), id).toMatchObject({
      ok: true,
      program: { version: 4 },
    });
  }
});

it('shows the published countdown at the four frames and previews without advancing the run', () => {
  const graph = createStudioTemplateGraph('studio-countdown', 'Countdown');
  const project = getStudioProject(graph)!;
  const run = modelRun(graph);
  const ready = run.state();
  const visibleSprites = (position: { sceneId: string; frame: number }) => {
    const poses = projectStudioKeyframes(project, position);
    return project.sprites.filter(({ id }) => poses.has(id)).map(({ name }) => name);
  };

  run.play();
  for (const [frame, caption] of [
    [30, '3'],
    [60, '2'],
    [90, '1'],
    [120, 'Go!'],
  ] as const) {
    const { score } = advance(run, frame * studioScoreFrameTicks);
    expect(score.position.frame).toBe(frame);
    expect(visibleSprites(score.position)).toEqual(['Countdown card', caption]);
  }

  run.pause();
  const paused = run.state();
  run.seekPreview({ sceneId: paused.score.position.sceneId, frame: 60 });
  expect(visibleSprites(run.state().preview!.position)).toEqual(['Countdown card', '2']);
  expect(run.state().score).toEqual(paused.score);
  run.leavePreview();
  expect(run.state()).toEqual(paused);
  run.reset();
  expect(run.state()).toEqual(ready);
});

it('toggles the same sprite twice with the exact click source, then resets its state', () => {
  const graph = ensureStudioScene(createStudioTemplateGraph('studio-whiteboard', 'Sketch'));
  const original = getStudioProject(graph)!;
  const [{ id: spriteId }] = original.sprites;
  const definition = source('toggle-dimming');
  const project = enableDefinition(original, definition, [{ spriteId, parameters: {} }]);
  const run = modelRun(graph, { project, behaviorSources: [definition] });
  run.play();
  expect(activate(run, spriteId, 'pointer').behaviors).toMatchObject({
    instanceProperties: [{ spriteId, values: { dimmed: true } }],
    spriteOpacity: [{ spriteId, percent: 40 }],
  });
  expect(activate(run, spriteId, 'keyboard').behaviors).toMatchObject({
    instanceProperties: [{ spriteId, values: { dimmed: false } }],
    spriteOpacity: [{ spriteId, percent: 100 }],
  });
  run.reset();
  expect(run.state().behaviors?.spriteOpacity).toEqual([]);
  run.play();
  expect(activate(run, spriteId, 'touch').behaviors?.spriteOpacity).toMatchObject([
    { spriteId, percent: 40 },
  ]);
});

it('runs the same documented definition with different parameters for two Stage sprites', () => {
  const sketch = createStudioTemplateGraph('studio-whiteboard', 'Independent sprites');
  const { graph, spriteId: rectangle } = drawStudioShape(sketch, 'rectangle', {
    xPx: 20,
    yPx: 40,
    widthPx: 40,
    heightPx: 40,
  });
  const original = getStudioProject(graph)!;
  const [{ id: image }] = original.sprites;
  const definition = source('instance-opacity');
  const project = enableDefinition(original, definition, [
    { spriteId: image, parameters: { amount: 25 } },
    { spriteId: rectangle, parameters: { amount: 70 } },
  ]);
  const run = modelRun(graph, { project, behaviorSources: [definition] });
  run.play();
  activate(run, image, 'pointer');
  expect(activate(run, rectangle, 'pointer').behaviors?.spriteOpacity).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ spriteId: image, percent: 25 }),
      expect.objectContaining({ spriteId: rectangle, percent: 70 }),
    ]),
  );
  run.reset();
  expect(run.state().behaviors?.spriteOpacity).toEqual([]);
  run.play();
  expect(activate(run, rectangle, 'pointer').behaviors?.spriteOpacity).toMatchObject([
    { spriteId: rectangle, percent: 70 },
  ]);
});

it('waits at the queue marker while the model drains and distinguishes manual hold from pause', () => {
  const graph = createStudioTemplateGraph('studio-queue', 'Checkout');
  const workId = graph.simulation!.nodes.find(({ type }) => type === 'work')!.id;
  const run = rushRun(graph);
  run.play();
  const rush = advance(run, 300);
  expect(rush.score).toMatchObject({ position: { frame: 30 }, waits: [{ signal: 'normal' }] });
  expect(rush.model.nodes[workId].queue.current).toBe(23);
  const onHold = advance(run, run.input({ kind: 'hold' }));
  expect(onHold.score.held).toBe(true);

  const draining = advance(run, 3000);
  expect(draining.score.position.frame).toBe(30);
  expect(draining.model.nodes[workId].queue.current).toBeLessThan(23);
  run.pause();
  const paused = run.state();
  expect(paused.status).toBe('paused');
  expect(advance(run, 12000)).toEqual(paused);

  run.play();
  const normal = advance(run, 12000);
  expect(normal.model.nodes[workId].queue.current).toBeLessThan(10);
  expect(normal.score).toMatchObject({
    held: true,
    position: { frame: 0 },
    waits: [{ signal: 'rush' }],
  });
  run.reset();
  expect(run.state().model.nodes[workId].queue.current).toBe(0);
});

it('jumps to frame 30 on activation and repeats the authored loop from frame 120', () => {
  const graph = createStudioTemplateGraph('studio-countdown', 'Repeat the countdown');
  const original = getStudioProject(graph)!;
  const sceneId = original.scenes[0].id;
  const card = original.sprites.find(({ name }) => name === 'Countdown card')!;
  const marker = {
    id: crypto.randomUUID(),
    name: 'Start countdown',
    sceneId,
    frame: 30,
  };
  const definition = source('marker-activation');
  const project = enableDefinition({ ...original, markers: [marker] }, definition, [
    { spriteId: card.id, parameters: { target: marker.id } },
  ]);
  const run = modelRun(graph, { project, behaviorSources: [definition] });
  run.play();
  expect(activate(run, card.id, 'keyboard').score.position.frame).toBe(30);
  expect(advance(run, 9000).score.position.frame).toBe(120);

  const extended = upsertStudioScene(graph, { ...project.scenes[0], frameCount: 300 });
  const loop = modelRun(extended, {
    project: {
      ...project,
      scenes: getStudioProject(extended)!.scenes,
      cues: [
        {
          id: crypto.randomUUID(),
          sceneId,
          frame: 120,
          action: { kind: 'loop', markerId: marker.id },
        },
      ],
    },
    behaviorSources: [definition],
  });
  loop.play();
  expect(advance(loop, 12000).score.position.frame).toBe(30);
  const repeated = advance(loop, 21000);
  expect(repeated.score.position.frame).toBe(30);
  expect(repeated.status).toBe('running');
  expect(repeated.trace.filter((row) => row.kind === 'arrival' && row.via === 'loop')).toHaveLength(
    2,
  );
});

it('projects the saved queue binding across the range and holds it during a frame preview', () => {
  const checkout = createStudioTemplateGraph('studio-queue', 'Bound readout');
  const { graph, spriteId } = drawStudioShape(checkout, 'rectangle', {
    xPx: 20,
    yPx: 40,
    widthPx: 40,
    heightPx: 40,
  });
  const workId = graph.simulation!.nodes.find(({ type }) => type === 'work')!.id;
  const id = crypto.randomUUID();
  const saved = upsertStudioPropertyBinding(graph, {
    id,
    spriteId,
    source: { kind: 'work', nodeId: workId, metric: 'queueLength' },
    min: 0,
    max: 24,
    target: { kind: 'opacity', from: 0.25, to: 1 },
  });
  const project = getStudioProject(saved)!;
  const run = rushRun(saved);
  const read = () =>
    projectStudioPropertyBindings(project.propertyBindings, run.state().model).readbacks.get(id);
  run.play();
  advance(run, 6600);
  expect(read()).toEqual({ input: 12, output: 0.625 });
  run.seekPreview({ sceneId: project.scenes[0].id, frame: 4 });
  expect(read()).toEqual({ input: 12, output: 0.625 });
  run.leavePreview();
  run.play();
  advance(run, 15000);
  expect(read()).toEqual({ input: 0, output: 0.25 });
});

it('changes a drawn ball’s mass and restitution and collides with the drawn floor', () => {
  const ball = drawStudioShape(blankGraph('My ball'), 'circle', {
    xPx: 222,
    yPx: 62,
    widthPx: 36,
    heightPx: 36,
  });
  const floor = drawStudioShape(ball.graph, 'rectangle', {
    xPx: 20,
    yPx: 300,
    widthPx: 440,
    heightPx: 20,
  });
  const enabled = enableStudioSpritePhysics(
    enableStudioSpritePhysics(floor.graph, ball.spriteId),
    floor.spriteId,
  );
  const project = getStudioProject(enabled)!;
  const bodyId = project.sprites.find(({ id }) => id === ball.spriteId)!.bodyId!;
  const [bounce, noBounce] = [0.8, 0].map((restitution) => {
    const graph = updateStudioPhysicsBody(enabled, bodyId, { massKg: 2.5, restitution });
    expect(getStudioProject(graph)?.bodies).toMatchObject([
      { type: 'dynamic', massKg: 2.5, restitution, collider: { kind: 'circle' } },
      { type: 'static', collider: { kind: 'rectangle' } },
    ]);
    const run = modelRun(graph);
    run.play();
    const { physics } = advance(run, 2550);
    expect(physics?.contacts).toContainEqual(expect.objectContaining({ kind: 'begin' }));
    return physics!.bodies.find(({ id }) => id === bodyId)!.velocity.yMps;
  });
  expect(bounce).toBeGreaterThan(0);
  expect(noBounce).toBeCloseTo(0);
});

it('uses the exact documented floor-contact source to count hits, color the ball and release Score', () => {
  const graph = createStudioTemplateGraph('studio-bouncing-ball', 'Bounce');
  const project = getStudioProject(graph)!;
  const ball = project.sprites.find(({ name }) => name === 'Ball')!;
  const [definition] = getBehaviorLibrary(graph).definitions;
  expect(definition).toMatchObject({
    ...source('floor-contact'),
    id: definition.id,
    name: 'Floor contact',
  });
  const run = modelRun(graph);
  const ready = run.state();
  run.play();
  const falling = advance(run, 1800);
  expect(falling.score).toMatchObject({ position: { frame: 0 }, waits: [{ signal: 'floor-hit' }] });
  expect(falling.physics?.contacts).toEqual([]);
  const bounced = advance(run, 2550);
  expect(bounced.score.waits).toEqual([]);
  expect(bounced.trace).toContainEqual(
    expect.objectContaining({
      kind: 'arrival',
      via: 'signal',
      position: { sceneId: project.scenes[0].id, frame: 24 },
    }),
  );
  expect(bounced.behaviors).toMatchObject({
    instanceProperties: [{ spriteId: ball.id, values: { hits: 1 } }],
    spriteColor: [{ spriteId: ball.id, color: '#e05d32' }],
  });
  run.reset();
  expect(run.state()).toEqual(ready);
});
