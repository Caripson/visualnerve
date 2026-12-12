import { stableJson } from '../history/codec';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { removeStudioSprite } from './authoring';
import { getStudioProject, type StudioProjectV1 } from './document';
import { removeStudioPhysicsBody, removeStudioPhysicsScenario } from './physics-authoring';
import {
  removeStudioChannel,
  removeStudioScene,
  removeStudioSpan,
  studioSpanContents,
} from './score-authoring';

const removeSavedObject = {
  sprite: removeStudioSprite,
  channel: removeStudioChannel,
  span: removeStudioSpan,
  body: removeStudioPhysicsBody,
  'physics-scenario': removeStudioPhysicsScenario,
};

export type StudioSavedObject = { kind: keyof typeof removeSavedObject; id: string };

export const studioSavedObjectNouns = {
  sprite: 'sprite',
  channel: 'channel',
  span: 'span',
  body: 'saved body',
  'physics-scenario': 'physics scenario',
};

export function studioSavedRemovalConflict(kind: StudioSavedObject['kind']): string {
  const subject = {
    sprite: 'sprite or its Score placements',
    channel: 'channel or its Score spans',
    span: 'span or its Score content',
    body: 'saved body or its links',
    'physics-scenario': 'physics scenario',
  }[kind];
  return `This ${subject} changed. Review the removal again.`;
}

export function reviewStudioSavedRemoval(
  project: StudioProjectV1,
  { kind, id }: StudioSavedObject,
): string | undefined {
  if (kind === 'sprite') {
    const sprite = project.sprites.find((item) => item.id === id);
    if (!sprite) return undefined;
    return stableJson({
      sprite,
      ...studioSpanContents(
        project,
        project.spans.filter(({ spriteId }) => spriteId === id),
      ),
      spriteBehaviors:
        project.behaviorInstances?.filter(
          ({ spriteId, spanId }) => spriteId === id && spanId === undefined,
        ) ?? [],
      bindings: project.propertyBindings?.filter(({ spriteId }) => spriteId === id) ?? [],
    });
  }
  if (kind === 'span') {
    const span = project.spans.find((item) => item.id === id);
    if (!span) return undefined;
    return stableJson({
      ...studioSpanContents(project, [span]),
      spriteName: project.sprites.find(({ id }) => id === span.spriteId)?.name,
      channelName: project.channels.find(({ id }) => id === span.channelId)?.name,
    });
  }
  if (kind === 'channel') {
    const channel = project.channels.find((item) => item.id === id);
    if (!channel) return undefined;
    return stableJson({
      channel,
      ...studioSpanContents(
        project,
        project.spans.filter(({ channelId }) => channelId === id),
      ),
    });
  }
  if (kind === 'body') {
    const body = project.bodies?.find((item) => item.id === id);
    if (!body) return undefined;
    return stableJson({
      body,
      linkedSprites: project.sprites
        .filter(({ bodyId }) => bodyId === id)
        .map(({ id, name }) => ({ id, name })),
      scenarios:
        project.physicsScenarios
          ?.filter(({ initialBodyIds }) => initialBodyIds.includes(id))
          .map(({ id, name }) => ({ id, name })) ?? [],
      bindings:
        project.propertyBindings?.filter(
          ({ source }) => source.kind === 'body' && source.bodyId === id,
        ) ?? [],
    });
  }
  const scenario = project.physicsScenarios?.find((item) => item.id === id);
  return scenario && stableJson(scenario);
}

export function studioSavedRemovalBlocker(
  graph: Graph,
  { kind, id }: StudioSavedObject | { kind: 'scene'; id: string },
): string {
  try {
    const remove = kind === 'scene' ? removeStudioScene : removeSavedObject[kind];
    remove(graph, id);
    return '';
  } catch (issue) {
    return issue instanceof Error ? issue.message : String(issue);
  }
}

export function applyStudioSavedRemoval(
  graph: Graph,
  target: StudioSavedObject,
  review: string,
): Graph {
  const project = getStudioProject(graph);
  if (!project || reviewStudioSavedRemoval(project, target) !== review)
    throw new StorageError(409, studioSavedRemovalConflict(target.kind));
  return removeSavedObject[target.kind](graph, target.id);
}
