import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import {
  addStudioKeyframe,
  removeStudioSprite,
  updateStudioSpan,
  withStudioProject,
} from '../src/studio/authoring';
import {
  applyReviewedStudioBehaviorBinding,
  attachStudioBehavior,
  removeStudioBehaviorBinding,
  saveStudioBehaviorDefinition,
  setStudioBehaviorBinding,
} from '../src/studio/behavior-authoring';
import { compileStudioBehaviorBindings } from '../src/studio/behavior-runtime';
import { applyStudioBridgeCommands } from '../src/studio/bridge-commands';
import { createStudioIdMap, getStudioProject, type StudioEnvelope } from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import { createStudioPhysicsExample } from '../src/studio/physics-examples';
import {
  removeStudioChannel,
  removeStudioMarker,
  removeStudioScene,
  removeStudioSpan,
  upsertStudioMarker,
} from '../src/studio/score-authoring';
import fixture from './fixtures/studio/project.json?raw';

function stagedProject() {
  const { graph } = JSON.parse(fixture) as StudioEnvelope;
  const project = getStudioProject(graph)!;
  const physics = getStudioProject(createStudioPhysicsExample('bounce'))!;
  const sharedBody = physics.bodies!.find(({ type }) => type === 'dynamic')!;
  const siblingChannel = { ...project.channels[0], id: crypto.randomUUID(), name: 'Detail' };
  const withReferences = withStudioProject(graph, {
    ...project,
    physics: physics.physics,
    bodies: physics.bodies,
    sprites: project.sprites.map((sprite) => ({ ...sprite, bodyId: sharedBody.id })),
    channels: [...project.channels, siblingChannel],
    spans: project.spans.map((span, index) =>
      index === 1 ? { ...span, channelId: siblingChannel.id } : span,
    ),
  });
  const keyed = project.spans.reduce(
    (current, span) => addStudioKeyframe(current, span.id, 'opacity', { frame: 3, value: 0.6 }),
    withReferences,
  );
  return { graph: keyed, project: getStudioProject(keyed)! };
}

it('removes sprite projections and their dependents while retaining shared authored objects', () => {
  const { graph, project } = stagedProject();
  const [first, second] = project.sprites;
  const removed = removeStudioSprite(graph, first.id);
  expect(getStudioProject(removed)).toEqual({
    ...project,
    sprites: [second],
    spans: [project.spans[1]],
    tracks: [project.tracks![1]],
    behaviorInstances: [project.behaviorInstances![1]],
  });
  expect(removed.nodes).toEqual(graph.nodes);
  expect(removed.diagram.settings.behaviors).toEqual(graph.diagram.settings.behaviors);
  expect(getStudioProject(graph)).toEqual(project);
  expect(removeStudioSprite(removed, first.id)).toBe(removed);

  const noProjections = getStudioProject(removeStudioSprite(removed, second.id))!;
  expect(noProjections.sprites).toEqual([]);
  expect(noProjections.bodies).toEqual(project.bodies);
  expect(noProjections.cast).toEqual(project.cast);
});

it('validates, protects and remaps bound message recipients in sprite and frame Behaviors', () => {
  const { graph, project } = stagedProject();
  const [sender, recipient] = project.sprites;
  const spriteSource = {
    id: crypto.randomUUID(),
    name: 'Relay from sprite',
    version: 4,
    source:
      'parameter target as text\nparameter label as text\non spriteActivated\n  send "relay" to sprite target\nend',
  };
  const frameSource = {
    id: crypto.randomUUID(),
    name: 'Relay from frame',
    version: 4,
    source: 'parameter target as text\non frameEntered\n  send "ready" to sprite target\nend',
  };
  const saved = saveStudioBehaviorDefinition(
    saveStudioBehaviorDefinition(graph, 'sprite', spriteSource),
    'frame',
    frameSource,
  );
  const senderTarget = { spanId: project.spans.find(({ spriteId }) => spriteId === sender.id)!.id };
  const spriteBinding = {
    id: crypto.randomUUID(),
    definitionId: spriteSource.id,
    enabled: true,
    parameters: { target: recipient.id, label: recipient.id },
  };
  const dangling = {
    ...spriteBinding,
    parameters: { ...spriteBinding.parameters, target: crypto.randomUUID() },
  };
  expect(() => setStudioBehaviorBinding(saved, senderTarget, dangling)).toThrow(
    'Choose a sprite in this project for the message recipient',
  );
  expect(() =>
    compileStudioBehaviorBindings(
      { ...project, behaviorInstances: [{ ...dangling, spriteId: sender.id }] },
      [spriteSource],
    ),
  ).toThrow(
    expect.objectContaining({
      code: 'STUDIO_BEHAVIOR_INVALID_PARAMETERS',
      issues: [
        expect.objectContaining({
          path: 'diagram.settings.studio.behaviorInstances.0.parameters.target',
        }),
      ],
    }),
  );
  const withSender = setStudioBehaviorBinding(saved, senderTarget, spriteBinding);
  const frameTarget = { sceneId: project.scenes[0].id, frame: 2 };
  const frameBinding = {
    id: crypto.randomUUID(),
    definitionId: frameSource.id,
    enabled: true,
    parameters: { target: recipient.id },
  };
  const withBoth = setStudioBehaviorBinding(withSender, frameTarget, frameBinding);
  for (const [current, name] of [
    [withBoth, spriteSource.name],
    [removeStudioSprite(withBoth, sender.id), frameSource.name],
  ] as const)
    expect(() => removeStudioSprite(current, recipient.id)).toThrow(
      expect.objectContaining({
        code: 'STUDIO_SPRITE_IN_USE',
        message: expect.stringContaining(name),
      }),
    );

  const idMap = createStudioIdMap();
  const copied = getStudioProject(remapStudioGraph(withBoth, new Map(), { clone: true, idMap }))!;
  expect(
    copied.behaviorInstances?.find(({ definitionId }) => definitionId === spriteSource.id),
  ).toMatchObject({
    parameters: { target: idMap.sprites.get(recipient.id), label: recipient.id },
  });
  expect(
    copied.frameBehaviors?.find(({ definitionId }) => definitionId === frameSource.id),
  ).toMatchObject({ parameters: { target: idMap.sprites.get(recipient.id) } });

  const self = setStudioBehaviorBinding(saved, senderTarget, {
    ...spriteBinding,
    parameters: { ...spriteBinding.parameters, target: sender.id },
  });
  expect(getStudioProject(removeStudioSprite(self, sender.id))?.sprites).toEqual([recipient]);
});

it('removes a span or a channel and its keyframes while preserving Stage and other channels', () => {
  const { graph, project } = stagedProject();
  const [first, second] = project.spans;
  const [firstChannel, secondChannel] = project.channels;
  const trimmed = removeStudioSpan(graph, first.id);
  expect(getStudioProject(trimmed)).toEqual({
    ...project,
    spans: [second],
    tracks: [project.tracks![1]],
  });
  expect(removeStudioSpan(trimmed, first.id)).toBe(trimmed);
  const channelRemoved = removeStudioChannel(graph, firstChannel.id);
  expect(getStudioProject(channelRemoved)).toEqual({
    ...project,
    channels: [secondChannel],
    spans: [second],
    tracks: [project.tracks![1]],
  });
  expect(removeStudioChannel(channelRemoved, firstChannel.id)).toBe(channelRemoved);
});

it('uses the same removal commands in an ordered batch and can repeat absence without creating a project', () => {
  const { graph, project } = stagedProject();
  const [first, second] = project.sprites;
  const channel = project.channels[1];
  const span = project.spans[1];
  const actions = [
    { type: 'sprite.remove', spriteId: first.id },
    { type: 'span.remove', spanId: span.id },
    { type: 'channel.remove', channelId: channel.id },
  ];
  const removed = applyStudioBridgeCommands(graph, { baseVersion: graph.diagram.version, actions });
  expect(removed.graph).toEqual(
    removeStudioChannel(removeStudioSpan(removeStudioSprite(graph, first.id), span.id), channel.id),
  );
  expect(removed.results).toEqual([
    { type: 'sprite.remove', id: first.id },
    { type: 'span.remove', id: span.id },
    { type: 'channel.remove', id: channel.id },
  ]);
  expect(getStudioProject(removed.graph)?.sprites).toEqual([second]);
  expect(
    applyStudioBridgeCommands(removed.graph, { baseVersion: graph.diagram.version, actions }).graph,
  ).toBe(removed.graph);

  const ordinary = blankGraph('Ordinary diagram');
  expect(
    applyStudioBridgeCommands(ordinary, { baseVersion: ordinary.diagram.version, actions }).graph,
  ).toBe(ordinary);
});

it('preserves independent edits to the same Behavior attachment during a retry', () => {
  const { graph, project } = stagedProject();
  const definition = {
    id: crypto.randomUUID(),
    version: 4,
    name: 'Apply opacity',
    source:
      'parameter amount as number\nparameter caption as text\non spriteEntered\n  set opacity of sprite to amount\nend',
  };
  const target = { spanId: project.spans[0].id };
  const original = {
    id: crypto.randomUUID(),
    definitionId: definition.id,
    enabled: false,
    parameters: { amount: 40, caption: 'Original' },
  };
  const initial = setStudioBehaviorBinding(
    saveStudioBehaviorDefinition(graph, 'sprite', definition),
    target,
    original,
  );
  const newer = setStudioBehaviorBinding(initial, target, {
    ...original,
    parameters: { amount: 40, caption: 'Updated elsewhere' },
  });
  const edit = { kind: 'parameter', original, definition, name: 'amount', value: 65 } as const;
  const result = applyReviewedStudioBehaviorBinding(newer, target, edit);
  expect(getStudioProject(result)?.behaviorInstances?.at(-1)?.parameters).toEqual({
    amount: 65,
    caption: 'Updated elsewhere',
  });
  expect(applyReviewedStudioBehaviorBinding(result, target, edit)).toBe(result);
  expect(() => applyReviewedStudioBehaviorBinding(result, target, { ...edit, value: 80 })).toThrow(
    expect.objectContaining({ status: 409 }),
  );
  expect(() =>
    applyReviewedStudioBehaviorBinding(result, target, { kind: 'remove', original, definition }),
  ).toThrow(expect.objectContaining({ status: 409 }));
});

it('derives span ownership, remaps it on copy, and removes only span-scoped Behaviors on cascade', () => {
  const { graph, project } = stagedProject();
  const span = project.spans[0];
  const otherSpan = project.spans[1];
  const sceneId = project.scenes[0].id;
  const marker = { id: crypto.randomUUID(), sceneId, frame: 15, name: 'Detail' };
  const definition = {
    id: crypto.randomUUID(),
    version: 4,
    name: 'Open details',
    source: 'parameter destination as text\non spriteActivated\n  go to marker destination\nend',
  };
  const prepared = saveStudioBehaviorDefinition(
    upsertStudioMarker(graph, marker),
    'sprite',
    definition,
  );
  const spriteTarget = { spriteId: span.spriteId };
  const spanTarget = { spanId: span.id };
  const sprite = attachStudioBehavior(prepared, spriteTarget, definition.id);
  const spanBinding = attachStudioBehavior(sprite.graph, spanTarget, definition.id);
  expect(
    attachStudioBehavior(spanBinding.graph, spanTarget, definition.id, spanBinding.bindingId).graph,
  ).toBe(spanBinding.graph);
  expect(getStudioProject(spanBinding.graph)?.behaviorInstances?.at(-1)).toMatchObject({
    id: spanBinding.bindingId,
    definitionId: definition.id,
    spriteId: span.spriteId,
    spanId: span.id,
    enabled: false,
    parameters: {},
  });
  const changes = {
    id: spanBinding.bindingId,
    definitionId: definition.id,
    enabled: true,
    parameters: { destination: marker.id },
  };
  const actions = [{ type: 'behavior.binding.upsert', target: spanTarget, binding: changes }];
  const enabled = applyStudioBridgeCommands(spanBinding.graph, {
    baseVersion: spanBinding.graph.diagram.version,
    actions,
  }).graph;
  expect(() =>
    attachStudioBehavior(enabled, spanTarget, definition.id, spanBinding.bindingId),
  ).toThrow(expect.objectContaining({ status: 409 }));
  expect(() => setStudioBehaviorBinding(enabled, { spanId: otherSpan.id }, changes)).toThrow(
    expect.objectContaining({ status: 409 }),
  );
  expect(() => setStudioBehaviorBinding(enabled, { spanId: crypto.randomUUID() }, changes)).toThrow(
    expect.objectContaining({ status: 422 }),
  );
  expect(removeStudioBehaviorBinding(enabled, spriteTarget, changes.id)).toBe(enabled);
  expect(() => removeStudioMarker(enabled, marker.id)).toThrow(
    expect.objectContaining({ code: 'STUDIO_MARKER_IN_USE' }),
  );

  const moved = updateStudioSpan(enabled, span.id, { ...span, firstFrame: span.firstFrame + 1 });
  expect(getStudioProject(moved)?.behaviorInstances).toEqual(
    getStudioProject(enabled)?.behaviorInstances,
  );
  const idMap = createStudioIdMap();
  const cloned = remapStudioGraph(moved, new Map(), { clone: true, idMap });
  expect(getStudioProject(cloned)?.behaviorInstances?.at(-1)).toMatchObject({
    spanId: idMap.spans.get(span.id),
    spriteId: idMap.sprites.get(span.spriteId),
    parameters: { destination: idMap.markers.get(marker.id) },
  });
  expect(idMap.spans.get(span.id)).not.toBe(span.id);

  for (const graphAfter of [
    removeStudioBehaviorBinding(moved, spanTarget, changes.id),
    removeStudioSpan(moved, span.id),
    removeStudioChannel(moved, span.channelId),
    removeStudioScene(moved, sceneId),
  ]) {
    const remaining = getStudioProject(graphAfter)?.behaviorInstances;
    expect(remaining?.some(({ id }) => id === sprite.bindingId)).toBe(true);
    expect(remaining?.some(({ id }) => id === changes.id)).toBe(false);
    expect(graphAfter.diagram.settings.behaviors).toEqual(enabled.diagram.settings.behaviors);
  }
});
