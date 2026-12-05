import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import { SimulationEngine } from '../src/simulation/engine';
import { createBasicModel } from '../src/simulation/examples';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { addStudioKeyframe, removeStudioSprite, withStudioProject } from '../src/studio/authoring';
import {
  emptyStudioProject,
  getStudioProject,
  type CastMember,
  type SpriteInstance,
} from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import { upsertStudioPropertyBinding } from '../src/studio/property-binding-authoring';
import type { StudioPropertyBinding } from '../src/studio/property-binding-definition';
import { projectStudioPropertyBindings } from '../src/studio/property-bindings';
import { projectStudioSpriteProperties } from '../src/studio/sprite-properties';

function fixture() {
  const member: CastMember = {
    id: crypto.randomUUID(),
    name: 'Queue readout',
    content: { kind: 'shape', shape: 'rectangle', style: { fill: '#f0f0f0' } },
  };
  const sprite: SpriteInstance = {
    id: crypto.randomUUID(),
    castId: member.id,
    name: member.name,
    opacity: 0.3,
    transform: { xPx: 20, yPx: 40, widthPx: 32, heightPx: 20, rotationRad: 0 },
  };
  const scene = { id: crypto.randomUUID(), name: 'Intro', frameCount: 30 };
  const channel = { id: crypto.randomUUID(), sceneId: scene.id, name: 'Readout' };
  const span = {
    id: crypto.randomUUID(),
    channelId: channel.id,
    spriteId: sprite.id,
    firstFrame: 0,
    endFrame: 30,
  };
  const model = createBasicModel({ particles: 8, processingSeconds: 1 });
  const graph = withStudioProject(
    { ...blankGraph('Bindings'), simulation: model },
    {
      ...emptyStudioProject(),
      cast: [member],
      sprites: [sprite],
      scenes: [scene],
      channels: [channel],
      spans: [span],
    },
  );
  const binding: StudioPropertyBinding = {
    id: crypto.randomUUID(),
    spriteId: sprite.id,
    source: { kind: 'work', nodeId: 'work', metric: 'queueLength' },
    min: 0,
    max: 14,
    target: { kind: 'opacity', from: 0, to: 1 },
  };
  return { graph, sprite, member, span, model, binding };
}

it('samples all five typed outputs from immutable Work and physics snapshots', () => {
  const { sprite, binding, member, model } = fixture();
  const bodyId = crypto.randomUUID();
  const values: StudioPropertyBinding[] = [
    binding,
    { ...binding, id: 'scale', target: { kind: 'scale', from: 1, to: 2 } },
    { ...binding, id: 'color', target: { kind: 'color', from: '#001020', to: '#204060' } },
    {
      ...binding,
      id: 'rotation',
      min: -Number.MAX_VALUE,
      max: Number.MAX_VALUE,
      source: { kind: 'body', bodyId, metric: 'yM' },
      target: { kind: 'rotation', from: -2, to: 2 },
    },
    {
      ...binding,
      id: 'position',
      min: 0,
      max: 1,
      source: { kind: 'body', bodyId, metric: 'speedMps' },
      target: { kind: 'position', from: { xPx: -10, yPx: 20 }, to: { xPx: 10, yPx: -20 } },
    },
  ];
  const engine = new SimulationEngine(model, {
    seed: 42,
    runId: 'binding-projection',
    durationSeconds: 2,
  });
  while (!engine.advance(0)) {}
  const state = engine.state();
  expect(state.nodes.work.queue.current).toBe(7);
  const physics = {
    tick: 0,
    bodies: [
      {
        id: bodyId,
        pose: { xM: 0.5, yM: 0, rotationRad: 0 },
        velocity: { xMps: 3, yMps: 4, angularRadps: 0 },
      },
    ],
  };
  const before = structuredClone({ state, physics });
  const projection = projectStudioPropertyBindings(values, state, physics);
  expect(
    projectStudioSpriteProperties(sprite, member.content, {
      binding: projection.sprites.get(sprite.id),
    }),
  ).toMatchObject({
    transform: { xPx: 10, yPx: -20, rotationRad: 0 },
    scale: 1.5,
    color: '#102840',
    opacity: 0.5,
    sources: {
      position: { kind: 'binding', id: 'position' },
      opacity: { kind: 'binding', id: binding.id },
    },
  });
  expect(projection.readbacks.get('position')).toEqual({ input: 5, output: { xPx: 10, yPx: -20 } });
  expect({ state, physics }).toEqual(before);
  const withoutBody = projectStudioPropertyBindings(values, state, { ...physics, bodies: [] });
  expect(withoutBody.readbacks.has('position')).toBe(false);
  expect(
    projectStudioSpriteProperties(sprite, member.content, {
      binding: withoutBody.sprites.get(sprite.id),
    }),
  ).toMatchObject({ transform: sprite.transform, sources: { position: { kind: 'static' } } });
});

it('validates conflicts in both authoring directions and remaps stable references', () => {
  const { graph, binding, span, sprite } = fixture();
  const saved = upsertStudioPropertyBinding(graph, binding);
  expect(upsertStudioPropertyBinding(saved, binding)).toBe(saved);
  expect(() => addStudioKeyframe(saved, span.id, 'opacity', { frame: 0, value: 0.6 })).toThrow(
    expect.objectContaining({ code: 'STUDIO_PROPERTY_BINDING_CONFLICT' }),
  );
  const animated = addStudioKeyframe(graph, span.id, 'opacity', { frame: 0, value: 0.6 });
  expect(() => upsertStudioPropertyBinding(animated, binding)).toThrow(
    expect.objectContaining({ code: 'STUDIO_PROPERTY_BINDING_CONFLICT' }),
  );
  expect(() => upsertStudioPropertyBinding(saved, { ...binding, id: crypto.randomUUID() })).toThrow(
    expect.objectContaining({ code: 'STUDIO_PROPERTY_BINDING_CONFLICT' }),
  );
  expect(() => upsertStudioPropertyBinding(graph, { ...binding, min: 2, max: 2 })).toThrow(
    /maximum/,
  );
  expect(() =>
    upsertStudioPropertyBinding(graph, {
      ...binding,
      source: { ...binding.source, nodeId: 'absent' },
    }),
  ).toThrow(/saved Work node/);
  const copied = getStudioProject(
    remapStudioGraph(saved, new Map([['work', 'copied-work']]), { clone: true }),
  )!;
  expect(copied.propertyBindings?.[0]).toMatchObject({
    spriteId: copied.sprites[0].id,
    source: { nodeId: 'copied-work' },
  });
  expect(copied.propertyBindings?.[0].id).not.toBe(binding.id);
  expect(getStudioProject(removeStudioSprite(saved, sprite.id))?.propertyBindings).toBeUndefined();
  expect(getStudioProject({ ...saved, simulation: undefined })?.propertyBindings).toEqual([
    binding,
  ]);
});

it('traces a competing Behavior without writing a sprite override or changing the native model', () => {
  const { graph, binding, model } = fixture();
  const saved = getStudioProject(upsertStudioPropertyBinding(graph, binding))!;
  const behaviorSources = [
    {
      id: 'paint',
      name: 'Paint sprite',
      version: 4 as const,
      source:
        'on spriteEntered\n  set opacity of sprite to 10\n  set color of sprite to "#408833"\nend',
    },
  ];
  const run = new StudioWorkerRun({
    model,
    options: { seed: 42, runId: 'binding-conflict', durationSeconds: 1 },
    project: {
      ...saved,
      behaviorInstances: [
        {
          id: crypto.randomUUID(),
          spriteId: binding.spriteId,
          definitionId: 'paint',
          enabled: true,
          parameters: {},
        },
      ],
    },
    behaviorSources,
  });
  run.play();
  while (!run.advance(0)) {}
  const state = run.state();
  expect(state.behaviors?.spriteOpacity).toEqual([]);
  expect(state.behaviors?.spriteColor).toMatchObject([{ color: '#408833' }]);
  expect(state.behaviors?.trace).toContainEqual(
    expect.objectContaining({
      outcome: 'conflict',
      detail: expect.stringContaining(binding.id),
    }),
  );
  expect(state.model.nodes.work.queue.current).toBe(7);
  expect(state.inputs).toEqual([]);
});
