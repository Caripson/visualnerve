import { StorageError } from '../model/errors';
import type { ScoreSpan, StudioKeyframe, StudioTrack } from './document';
import { studioSpanCastFrameAt, studioTrackSampler } from './keyframes';

// Shared across the entire edit. A very long span with two keys must not
// allocate an unbounded number of samples when a cut crosses a curve.
export const scoreFrameSampleLimit = 20_000;
type SampleBudget = { remaining: number };
type Cut = { start: number; end: number; offset: number; holdThrough?: number };
type SpanEdit = { span: ScoreSpan; tracks: StudioTrack[] };

function cutTrack(
  track: StudioTrack,
  cuts: Cut[],
  spanId: string,
  freshIds: boolean,
  budget: SampleBudget,
): StudioTrack {
  const copy = (key: StudioKeyframe, offset: number) => ({
    ...key,
    frame: key.frame - offset,
    ...(freshIds && { id: crypto.randomUUID() }),
  });
  const result = {
    ...track,
    spanId,
    ...(freshIds && { id: crypto.randomUUID() }),
  };
  // Cropping only the static prefix or held tail leaves the curve editable.
  const intact = cuts.find(({ start, end }) =>
    track.keyframes.every(({ frame }) => frame >= start && frame < end),
  );
  if (intact && intact.holdThrough === undefined) {
    if (!freshIds && !intact.offset) return track;
    return { ...result, keyframes: track.keyframes.map((key) => copy(key, intact.offset)) };
  }

  const keys = [...track.keyframes].sort((a, b) => a.frame - b.frame);
  const sample = studioTrackSampler({ ...track, keyframes: keys });
  const retained = new Map<number, StudioKeyframe>();
  for (const { start, end, offset, holdThrough } of cuts) {
    for (const key of keys)
      if (key.frame >= start && key.frame < end) retained.set(key.frame, copy(key, offset));
    function expose(at: number, destination = at) {
      if (retained.has(destination)) return;
      const value = sample(at);
      if (value === undefined) return;
      if (budget.remaining <= 0)
        throw new StorageError(
          422,
          `This edit needs more than ${scoreFrameSampleLimit.toLocaleString('en-US')} sampled keyframes. Select a smaller range of frames or channels.`,
        );
      budget.remaining--;
      retained.set(destination, { id: crypto.randomUUID(), frame: destination - offset, value });
    }

    // At a splice, preserve both adjacent poses. A leading static property
    // (trailing on a reversed track) stays unkeyed. A hold needs only one key.
    if (start >= keys[0].frame) expose(start);
    if (end - 1 <= keys[keys.length - 1].frame) expose(end - 1);
    if (holdThrough !== undefined) expose(end - 1, holdThrough);
    for (let i = 1; i < keys.length; i++) {
      const a = keys[i - 1],
        b = keys[i];
      // Changing a tangent also changes neighbouring curved segments.
      // Eased and rounded RGB segments only need sampling when cropped.
      const curved =
        track.positionTween?.smoothChanges || (a.curvature ?? track.positionTween?.curvature);
      const cropped = a.frame < start || b.frame >= end;
      const nonlinear = track.property === 'color' || (a.easing && a.easing !== 'linear');
      if (!curved && !(cropped && nonlinear)) continue;
      if (
        a.value === b.value ||
        (typeof a.value === 'object' &&
          typeof b.value === 'object' &&
          a.value.xPx === b.value.xPx &&
          a.value.yPx === b.value.yPx)
      )
        continue;
      const until = Math.min(end, b.frame);
      for (let at = Math.max(start, a.frame + 1); at < until; at++) expose(at);
    }
  }
  return { ...result, keyframes: [...retained.values()].sort((a, b) => a.frame - b.frame) };
}

/** Slice an absolute, half-open interval of a placement and rebase its local timeline. */
export function sliceScoreSpan(
  span: ScoreSpan,
  tracks: readonly StudioTrack[],
  firstFrame: number,
  endFrame: number,
  newFirstFrame: number,
  freshIds = false,
  budget: SampleBudget = { remaining: scoreFrameSampleLimit },
): SpanEdit {
  const start = firstFrame - span.firstFrame;
  const end = endFrame - span.firstFrame;
  const nextEnd = newFirstFrame + (endFrame - firstFrame);
  if (
    ![firstFrame, endFrame, newFirstFrame, nextEnd].every(Number.isSafeInteger) ||
    start < 0 ||
    firstFrame >= endFrame ||
    endFrame > span.endFrame ||
    newFirstFrame < 0
  )
    throw new StorageError(422, 'Choose a nonempty frame range inside the Score span.');
  const next = {
    ...span,
    id: freshIds ? crypto.randomUUID() : span.id,
    firstFrame: newFirstFrame,
    endFrame: nextEnd,
  };
  if (!freshIds && start === 0 && endFrame === span.endFrame)
    return { span: next, tracks: [...tracks] };
  if (span.castFrames?.length) {
    const active = studioSpanCastFrameAt(span, start);
    next.castFrames = span.castFrames
      .filter(({ frame }) => frame > start && frame < end)
      .map((key) => ({ ...key, frame: key.frame - start }));
    if (active) next.castFrames.unshift({ ...active, frame: 0 });
  }
  const cuts = [{ start, end, offset: start }];
  return {
    span: next,
    tracks: tracks.map((track) => cutTrack(track, cuts, next.id, freshIds, budget)),
  };
}

/** Insert after the selected frame. A tween across the insertion stretches
 * to meet its shifted end key. A held image remains on Stage. */
export function insertScoreSpanFrames(
  span: ScoreSpan,
  tracks: readonly StudioTrack[],
  at: number,
  count: number,
  budget: SampleBudget = { remaining: scoreFrameSampleLimit },
): SpanEdit {
  if (
    ![at, count, span.endFrame + count].every(Number.isSafeInteger) ||
    at <= span.firstFrame ||
    at > span.endFrame ||
    count < 1
  )
    throw new StorageError(
      422,
      'Choose a positive frame count and an insertion after a sprite frame.',
    );
  const start = at - span.firstFrame;
  const shift = <T extends { frame: number }>(key: T) =>
    key.frame < start ? key : { ...key, frame: key.frame + count };
  return {
    span: {
      ...span,
      endFrame: span.endFrame + count,
      ...(span.castFrames && { castFrames: span.castFrames.map(shift) }),
    },
    tracks: tracks.map((track) => {
      // Reversed tracks return to the static property after their last key.
      // Adding a hold can also change the incoming tangent at that key.
      if (
        track.reversedSampling &&
        track.keyframes.every((key) => key.frame < start) &&
        track.keyframes.some((key) => key.frame === start - 1)
      ) {
        const hold = { start: 0, end: start, offset: 0, holdThrough: start + count - 1 };
        return cutTrack(track, [hold], span.id, false, budget);
      }
      return { ...track, keyframes: track.keyframes.map(shift) };
    }),
  };
}

/** Remove an interior range without breaking the placement's identity. */
export function closeScoreSpanFrames(
  span: ScoreSpan,
  tracks: readonly StudioTrack[],
  firstFrame: number,
  endFrame: number,
  budget: SampleBudget = { remaining: scoreFrameSampleLimit },
): SpanEdit {
  if (
    ![firstFrame, endFrame].every(Number.isSafeInteger) ||
    firstFrame <= span.firstFrame ||
    endFrame >= span.endFrame ||
    firstFrame >= endFrame
  )
    throw new StorageError(422, 'Choose an interior frame range of this Score span.');
  const start = firstFrame - span.firstFrame;
  const end = endFrame - span.firstFrame;
  const count = end - start;
  const next = { ...span, endFrame: span.endFrame - count };
  if (span.castFrames?.length) {
    const active = studioSpanCastFrameAt(span, end);
    next.castFrames = span.castFrames
      .filter((key) => key.frame < start || key === active || key.frame > end)
      .map((key) =>
        key.frame < start ? key : { ...key, frame: Math.max(start, key.frame - count) },
      );
  }
  const cuts = [
    { start: 0, end: start, offset: 0 },
    { start: end, end: span.endFrame - span.firstFrame, offset: count },
  ];
  return {
    span: next,
    tracks: tracks.map((track) => cutTrack(track, cuts, span.id, false, budget)),
  };
}
