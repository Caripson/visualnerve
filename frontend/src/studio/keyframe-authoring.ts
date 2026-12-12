import { stableJson } from '../history/codec';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { addStudioKeyframe, removeStudioKeyframe, updateStudioKeyframe } from './authoring';
import {
  getStudioProject,
  type ScoreSpan,
  type StudioKeyframe,
  type StudioTrack,
} from './document';
import { canAnimateStudioProperty, type StudioKeyframeInput } from './keyframes';

export interface StudioKeyframeTarget {
  span: ScoreSpan;
  sceneId: string;
  property: StudioTrack['property'];
  trackId?: string;
  original?: StudioKeyframe;
  stagePosition?: boolean;
}

export function applyStudioKeyframeEdit(
  graph: Graph,
  target: StudioKeyframeTarget,
  input?: StudioKeyframeInput,
): Graph {
  const project = getStudioProject(graph);
  const span = project?.spans.find(({ id }) => id === target.span.id);
  const channel = project?.channels.find(({ id }) => id === span?.channelId);
  const sprite = project?.sprites.find(({ id }) => id === span?.spriteId);
  if (
    !project ||
    !span ||
    !sprite ||
    channel?.sceneId !== target.sceneId ||
    span.channelId !== target.span.channelId ||
    span.spriteId !== target.span.spriteId ||
    span.firstFrame !== target.span.firstFrame ||
    span.endFrame !== target.span.endFrame
  )
    throw new StorageError(409, 'This Score span changed. Reopen its keyframes before editing.');
  if (
    !canAnimateStudioProperty(project, sprite, target.property) ||
    (target.stagePosition && sprite.locked)
  )
    throw new StorageError(
      409,
      'This sprite property is no longer available for keyframe editing.',
    );

  const track = project.tracks?.find(
    ({ spanId, property }) => spanId === span.id && property === target.property,
  );
  const original = target.original;
  if (
    original &&
    (track?.id !== target.trackId ||
      stableJson(track?.keyframes.find(({ id }) => id === original.id)) !== stableJson(original))
  )
    throw new StorageError(409, 'This keyframe changed. Reopen it before editing again.');

  if (
    input &&
    track?.keyframes.some(({ id, frame }) => id !== original?.id && frame === input.frame)
  )
    throw new StorageError(
      422,
      `This track already has a keyframe at frame ${span.firstFrame + input.frame}.`,
    );

  if (track && original)
    return input
      ? updateStudioKeyframe(graph, track.id, original.id, input)
      : removeStudioKeyframe(graph, track.id, original.id);
  if (input) return addStudioKeyframe(graph, span.id, target.property, input);
  return graph;
}
