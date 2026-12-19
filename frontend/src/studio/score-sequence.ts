import { stableJson } from '../history/codec';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { studioSpanRangeEditLimit, withStudioProject } from './authoring';
import {
  getStudioProject,
  StudioDocumentError,
  type ScoreSpan,
  type StudioProjectV1,
  type StudioTrack,
} from './document';
import { reverseStudioKeyframeEasing } from './keyframes';

export type StudioScoreSequenceReview = {
  sceneId: string;
  spanIds: readonly string[];
  content: string;
};

function sequenceReviewContent(project: StudioProjectV1, ids: readonly string[]): string {
  const selected = new Set(ids);
  return stableJson({
    spans: project.spans.filter(({ id }) => selected.has(id)),
    tracks: project.tracks?.filter(({ spanId }) => selected.has(spanId)) ?? [],
  });
}

export function reviewStudioSpanSequence(
  project: StudioProjectV1,
  sceneId: string,
  spanIds: readonly string[],
): StudioScoreSequenceReview {
  return { sceneId, spanIds: [...spanIds], content: sequenceReviewContent(project, spanIds) };
}

export function reverseReviewedStudioSpanSequence(
  graph: Graph,
  review: StudioScoreSequenceReview,
): Graph {
  const project = getStudioProject(graph);
  if (!project || sequenceReviewContent(project, review.spanIds) !== review.content)
    throw new StorageError(
      409,
      'The selected Score sequence changed. Review it before reversing again.',
    );
  return reverseStudioSpanSequence(graph, review.sceneId, review.spanIds);
}

function reverseStudioTrack(track: StudioTrack, lastFrame: number): StudioTrack {
  if (lastFrame === 0 || !track.keyframes.length) return track;
  const ordered = [...track.keyframes].sort((a, b) => a.frame - b.frame);
  const last = ordered[ordered.length - 1];
  const byId = new Map(
    ordered.map(({ easing: _easing, curvature: _curvature, ...key }, index) => {
      // Segment settings stay with the same pair of endpoints. Carry the
      // dormant settings on the final key through a round trip as well.
      const segment = index === 0 ? last : ordered[index - 1];
      const easing = index === 0 ? segment.easing : reverseStudioKeyframeEasing(segment.easing);
      const { curvature } = segment;
      return [
        key.id,
        {
          ...key,
          frame: lastFrame - key.frame,
          ...(easing === undefined ? {} : { easing }),
          ...(curvature === undefined ? {} : { curvature }),
        },
      ];
    }),
  );
  const { reversedSampling, ...authored } = track;
  return {
    ...authored,
    keyframes: track.keyframes.map(({ id }) => byId.get(id)!),
    ...(reversedSampling ? {} : { reversedSampling: true }),
  };
}

/** Mirror whole authored spans and their animation in one validated edit. */
export function reverseStudioSpanSequence(
  graph: Graph,
  sceneId: string,
  spanIds: readonly string[],
  path = 'spanSequence',
): Graph {
  if (!spanIds.length) return graph;
  const studio = getStudioProject(graph);
  if (!studio?.scenes.some(({ id }) => id === sceneId))
    throw new StudioDocumentError(
      422,
      'STUDIO_INVALID_INPUT',
      `${path}.sceneId`,
      'Choose a saved Score scene.',
    );
  if (spanIds.length > studioSpanRangeEditLimit)
    throw new StudioDocumentError(
      422,
      'STUDIO_INVALID_INPUT',
      `${path}.spanIds`,
      `Select up to ${studioSpanRangeEditLimit} Score spans.`,
    );
  const channels = new Set(
    studio.channels.filter((channel) => channel.sceneId === sceneId).map(({ id }) => id),
  );
  const spans = new Map(
    studio.spans.filter(({ channelId }) => channels.has(channelId)).map((span) => [span.id, span]),
  );
  const selection = new Map<string, ScoreSpan>();
  for (const [index, id] of spanIds.entries()) {
    const span = spans.get(id);
    if (!span || selection.has(id))
      throw new StudioDocumentError(
        422,
        'STUDIO_INVALID_INPUT',
        `${path}.spanIds.${index}`,
        'Choose distinct Score spans from this scene.',
      );
    selection.set(id, span);
  }

  const first = Math.min(...[...selection.values()].map(({ firstFrame }) => firstFrame));
  const end = Math.max(...[...selection.values()].map(({ endFrame }) => endFrame));
  const baseCast = new Map(studio.sprites.map((sprite) => [sprite.id, sprite.castId]));
  const reversedSpans = studio.spans.map((span) => {
    if (!selection.has(span.id)) return span;
    const firstFrame = first + (end - span.endFrame);
    const endFrame = first + (end - span.firstFrame);
    if (span.castFrames?.length) {
      // A held source ends at the next boundary, not at its own key.
      const keys = span.castFrames.slice();
      const base = baseCast.get(span.spriteId)!;
      if (keys[0].frame > 0) keys.unshift({ frame: 0, castId: base });
      const length = endFrame - firstFrame;
      const castFrames = keys
        .map((key, i) => ({ ...key, frame: length - (keys[i + 1]?.frame ?? length) }))
        .reverse();
      if (
        castFrames.length > span.castFrames.length &&
        castFrames[0].castId === base &&
        (castFrames[0].widthScale ?? 1) === 1 &&
        (castFrames[0].heightScale ?? 1) === 1
      )
        castFrames.shift();
      return { ...span, firstFrame, endFrame, castFrames };
    }
    return firstFrame === span.firstFrame ? span : { ...span, firstFrame, endFrame };
  });
  const tracks = studio.tracks?.map((track) => {
    const span = selection.get(track.spanId);
    return span ? reverseStudioTrack(track, span.endFrame - span.firstFrame - 1) : track;
  });
  if (
    !reversedSpans.some((span, index) => span !== studio.spans[index]) &&
    !tracks?.some((track, index) => track !== studio.tracks?.[index])
  )
    return graph;
  return withStudioProject(graph, {
    ...studio,
    spans: reversedSpans,
    ...(tracks ? { tracks } : {}),
  });
}
