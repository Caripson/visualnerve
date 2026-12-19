import type {
  CastMember,
  ScoreSpan,
  SpriteInstance,
  StudioKeyframe,
  StudioTrack,
} from './document';
import { studioSpanCastFrameAt, studioTrackSampler } from './keyframes';

type Position = { xPx: number; yPx: number };
export type MotionKey = StudioKeyframe & { value: Position };
export type MotionPoint = { x: number; y: number };

export function motionOffsets(
  cast: readonly CastMember[],
  sprite: SpriteInstance,
  span: ScoreSpan,
) {
  const bitmaps = new Set(
    cast.filter(({ content }) => content.kind === 'asset').map(({ id }) => id),
  );
  // Bitmap registrations stay at the base center. A shape pivot moves with its box.
  return (frame: number) => {
    const { widthPx, heightPx } = sprite.transform;
    const change = studioSpanCastFrameAt(span, frame);
    const pivot = bitmaps.has(change?.castId ?? sprite.castId) ? undefined : sprite.pivot;
    return {
      xPx: widthPx / 2 + ((pivot?.x ?? 0.5) - 0.5) * widthPx * (change?.widthScale ?? 1),
      yPx: heightPx / 2 + ((pivot?.y ?? 0.5) - 0.5) * heightPx * (change?.heightScale ?? 1),
    };
  };
}

const maxTimeSamples = 48;
const maxCurveSamples = 1024;

/** The preview and Stage use the same timed sampler as playback. Keep every authored
 * key, but bound the additional geometry and time dots independently of duration. */
export function sampleMotionPath(track: StudioTrack, offsetAt: (frame: number) => Position) {
  const keys = track.keyframes
    .filter((key): key is MotionKey => typeof key.value === 'object')
    .sort((a, b) => a.frame - b.frame);
  const sample = studioTrackSampler(track);
  function pointAt(frame: number): MotionPoint | undefined {
    const value = sample(frame);
    if (typeof value !== 'object') return;
    const offset = offsetAt(frame);
    return { x: value.xPx + offset.xPx, y: value.yPx + offset.yPx };
  }
  const waypoints = keys.map((key) => ({ key, point: pointAt(key.frame)! }));
  const first = keys[0]?.frame ?? 0;
  const last = keys.at(-1)?.frame ?? first;
  const stride = Math.max(1, Math.ceil((last - first) / maxTimeSamples));
  const keyed = new Set(keys.map((key) => key.frame));
  const samples: { frame: number; point: MotionPoint }[] = [];
  for (let i = 1; i <= maxTimeSamples; i++) {
    const frame = first + stride * i;
    if (frame >= last) break;
    if (!keyed.has(frame)) samples.push({ frame, point: pointAt(frame)! });
  }
  const curved = keys.slice(0, -1).filter((key) => key.curvature ?? track.positionTween?.curvature);
  const budget = Math.min(maxCurveSamples, 31 * curved.length);
  const vertices = waypoints.length ? [waypoints[0].point] : [];
  let done = 0,
    used = 0;
  const segments = waypoints.slice(0, -1).map(({ key, point }, i) => {
    const next = waypoints[i + 1];
    const points = [point];
    if (key.curvature ?? track.positionTween?.curvature) {
      // Divide the budget over curved segments only, including very dense recordings.
      const through = Math.round((++done * budget) / curved.length);
      const pieces = through - used + 1;
      for (let j = 1; j < pieces; j++) {
        const frame = key.frame + (next.key.frame - key.frame) * (j / pieces);
        const middle = pointAt(frame)!;
        vertices.push(middle);
        points.push(middle);
      }
      used = through;
    }
    vertices.push(next.point);
    points.push(next.point);
    return { key, next: next.key, points };
  });
  return { waypoints, samples, vertices, segments, pointAt };
}
