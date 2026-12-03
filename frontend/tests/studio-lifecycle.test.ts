import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import { addStudioKeyframe, removeStudioSprite, withStudioProject } from '../src/studio/authoring';
import { applyStudioBridgeCommands } from '../src/studio/bridge-commands';
import { getStudioProject, type StudioEnvelope } from '../src/studio/document';
import { createStudioPhysicsExample } from '../src/studio/physics-examples';
import { removeStudioChannel, removeStudioSpan } from '../src/studio/score-authoring';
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
