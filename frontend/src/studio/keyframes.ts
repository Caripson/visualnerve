import type { StudioKeyframe, StudioProjectV1, StudioTrack } from './document';
import type { StudioScorePosition } from './score-runtime';

export type StudioKeyframeInput = Pick<StudioKeyframe, 'frame' | 'value'>;

type Point = { xPx: number; yPx: number };

export interface StudioSpriteKeyframeProjection {
  spanId: string;
  spriteId: string;
  position: Point;
  scale: number;
  opacity: number;
  color?: string;
  drivers: Partial<Record<StudioTrack['property'], string>>;
}

function lerp(from: number, to: number, progress: number) {
  if ((from < 0 && to > 0) || (from > 0 && to < 0)) return from * (1 - progress) + to * progress;
  return from + (to - from) * progress;
}

function interpolateColor(from: string, to: string, progress: number): string {
  const left = Number.parseInt(from.slice(1), 16);
  const right = Number.parseInt(to.slice(1), 16);
  return `#${[16, 8, 0]
    .map((shift) => Math.round(lerp((left >> shift) & 255, (right >> shift) & 255, progress)))
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')}`;
}

/** Frames are span-local. Static values apply before the first keyframe; the final key holds through the span. */
export function evaluateStudioTrack(
  track: StudioTrack,
  offset: number,
): StudioKeyframe['value'] | undefined {
  let before: StudioKeyframe | undefined;
  let after: StudioKeyframe | undefined;
  for (const keyframe of track.keyframes) {
    if (keyframe.frame <= offset) {
      if (!before || keyframe.frame > before.frame) before = keyframe;
    } else if (!after || keyframe.frame < after.frame) after = keyframe;
  }
  if (!before) return undefined;
  const from = before.value;
  if (!after || before.frame === offset) return typeof from === 'object' ? { ...from } : from;
  const to = after.value;
  const progress = (offset - before.frame) / (after.frame - before.frame);
  if (typeof from === 'number' && typeof to === 'number') return lerp(from, to, progress);
  if (typeof from === 'string' && typeof to === 'string')
    return interpolateColor(from, to, progress);
  if (typeof from === 'object' && typeof to === 'object')
    return { xPx: lerp(from.xPx, to.xPx, progress), yPx: lerp(from.yPx, to.yPx, progress) };
  return undefined;
}

/** Read the pose of each sprite visible at a Score position, independently of the worker and renderer cadence. */
export function projectStudioKeyframes(
  project: StudioProjectV1,
  position: StudioScorePosition,
  enabled = true,
): ReadonlyMap<string, StudioSpriteKeyframeProjection> {
  const sceneId = position.sceneId;
  const frameCount = project.scenes.find(({ id }) => id === sceneId)?.frameCount;
  const result = new Map<string, StudioSpriteKeyframeProjection>();
  if (
    frameCount === undefined ||
    !Number.isSafeInteger(position.frame) ||
    position.frame < 0 ||
    position.frame >= frameCount
  )
    return result;

  const channels = new Set(
    project.channels.filter((channel) => channel.sceneId === sceneId).map(({ id }) => id),
  );
  const sprites = new Map(project.sprites.map((sprite) => [sprite.id, sprite]));
  const tracksBySpan = new Map<string, StudioTrack[]>();
  if (enabled)
    for (const track of project.tracks ?? []) {
      const tracks = tracksBySpan.get(track.spanId);
      if (tracks) tracks.push(track);
      else tracksBySpan.set(track.spanId, [track]);
    }

  for (const span of project.spans) {
    if (
      !channels.has(span.channelId) ||
      position.frame < span.firstFrame ||
      position.frame >= span.endFrame
    )
      continue;
    const sprite = sprites.get(span.spriteId);
    if (!sprite) continue;
    const { xPx, yPx } = sprite.transform;
    const projection: StudioSpriteKeyframeProjection = {
      spanId: span.id,
      spriteId: sprite.id,
      position: { xPx, yPx },
      scale: 1,
      opacity: sprite.opacity,
      drivers: {},
    };
    for (const track of tracksBySpan.get(span.id) ?? []) {
      const value = evaluateStudioTrack(track, position.frame - span.firstFrame);
      if (value === undefined) continue;
      switch (track.property) {
        case 'position':
          if (typeof value !== 'object') continue;
          projection.position = value;
          break;
        case 'scale':
          if (typeof value !== 'number') continue;
          projection.scale = value;
          break;
        case 'color':
          if (typeof value !== 'string') continue;
          projection.color = value;
          break;
        case 'opacity':
          if (typeof value !== 'number') continue;
          projection.opacity = value;
          break;
      }
      projection.drivers[track.property] = track.id;
    }
    result.set(sprite.id, projection);
  }
  return result;
}
