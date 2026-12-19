import {
  studioBodyOwnsTrack,
  type SpriteInstance,
  type ScoreSpan,
  type StudioCastFrame,
  type StudioKeyframe,
  type StudioKeyframeEasing,
  type StudioProjectV1,
  type StudioTrack,
} from './document';
import { puppetSamples, type StudioPuppetChannel } from './score-puppets';
import type { StudioScorePosition } from './score-runtime';

export type StudioKeyframeInput = Pick<StudioKeyframe, 'frame' | 'value' | 'easing'>;

export function canAnimateStudioProperty(
  project: StudioProjectV1,
  sprite: SpriteInstance,
  property: StudioTrack['property'],
): boolean {
  return (
    !(sprite.bodyId !== undefined && studioBodyOwnsTrack(property)) &&
    !project.propertyBindings?.some(
      ({ spriteId, target }) => spriteId === sprite.id && target.kind === property,
    )
  );
}

type Point = { xPx: number; yPx: number };

/** Cast changes are discrete. A frame remains visible until another begins. */
export function studioSpanCastFrameAt(
  span: ScoreSpan,
  relativeFrame: number,
): StudioCastFrame | undefined {
  const keys = span.castFrames;
  if (!keys?.length) return;
  let lo = 0,
    hi = keys.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (keys[mid].frame <= relativeFrame) lo = mid + 1;
    else hi = mid;
  }
  return keys[lo - 1];
}

export function studioSpanCastAt(span: ScoreSpan, relativeFrame: number): string | undefined {
  return studioSpanCastFrameAt(span, relativeFrame)?.castId;
}

export interface StudioSpriteKeyframeProjection {
  castId?: string;
  widthScale?: number;
  heightScale?: number;
  spanId: string;
  spriteId: string;
  position: Point;
  scale: number;
  rotationRad: number;
  opacity: number;
  color?: string;
  drivers: Partial<Record<StudioTrack['property'], string>>;
}

export function interpolateStudioNumber(from: number, to: number, progress: number) {
  if (progress <= 0) return from;
  if (progress >= 1) return to;
  if ((from < 0 && to > 0) || (from > 0 && to < 0)) return from * (1 - progress) + to * progress;
  const value = from + (to - from) * progress;
  return from < to ? Math.min(to, value) : Math.max(to, value);
}

function easedProgress(progress: number, easing: StudioKeyframeEasing = 'linear') {
  switch (easing) {
    case 'linear':
      return progress;
    case 'ease-in':
      return progress * progress;
    case 'ease-out':
      return progress < 0.5 ? progress * (2 - progress) : 1 - (1 - progress) ** 2;
    case 'ease-in-out':
      return progress < 0.5 ? 2 * progress ** 2 : 1 - 2 * (1 - progress) ** 2;
  }
}

export function reverseStudioKeyframeEasing(easing: StudioKeyframeEasing | undefined) {
  if (easing === 'ease-in') return 'ease-out';
  if (easing === 'ease-out') return 'ease-in';
  return easing;
}

export function interpolateStudioColor(from: string, to: string, progress: number): string {
  const left = Number.parseInt(from.slice(1), 16);
  const right = Number.parseInt(to.slice(1), 16);
  return `#${[16, 8, 0]
    .map((shift) =>
      Math.round(interpolateStudioNumber((left >> shift) & 255, (right >> shift) & 255, progress)),
    )
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')}`;
}

/** Frames are span-local. Reversal swaps which boundary holds a key and which reads the authored value. */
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
  const reversed = track.reversedSampling;
  if (before?.frame === offset || !before || !after) {
    const key = before?.frame === offset ? before : reversed ? after : before;
    const value = key?.value;
    return typeof value === 'object' ? { ...value } : value;
  }
  const duration = after.frame - before.frame;
  const time = reversed ? after.frame - offset : offset - before.frame;
  const easing = reversed ? reverseStudioKeyframeEasing(before.easing) : before.easing;
  // Keep the original argument order for exact RGB rounding after timeline reversal.
  const from = reversed ? after.value : before.value;
  const to = reversed ? before.value : after.value;
  const progress = easedProgress(time / duration, easing);
  if (typeof from === 'number' && typeof to === 'number')
    return interpolateStudioNumber(from, to, progress);
  if (typeof from === 'string' && typeof to === 'string')
    return interpolateStudioColor(from, to, progress);
  if (typeof from === 'object' && typeof to === 'object')
    return {
      xPx: interpolateStudioNumber(from.xPx, to.xPx, progress),
      yPx: interpolateStudioNumber(from.yPx, to.yPx, progress),
    };
  return undefined;
}

/** Read the pose of each sprite visible at a Score position, independently of the worker and renderer cadence. */
export function projectStudioKeyframes(
  project: StudioProjectV1,
  position: StudioScorePosition,
  enabled = true,
  puppetChannels?: readonly StudioPuppetChannel[],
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

  const sample = puppetSamples(puppetChannels, sceneId);
  const controlled = sample && new Set(puppetChannels?.map((pin) => pin.spanId));
  for (const span of project.spans) {
    const frame = sample ? sample(span, position.frame) : position.frame;
    if (
      !channels.has(span.channelId) ||
      frame === undefined ||
      frame < span.firstFrame ||
      frame >= span.endFrame
    )
      continue;
    const sprite = sprites.get(span.spriteId);
    if (!sprite) continue;
    const { xPx, yPx, rotationRad } = sprite.transform;
    const change = studioSpanCastFrameAt(span, frame - span.firstFrame);
    const projection: StudioSpriteKeyframeProjection = {
      ...(change && { castId: change.castId }),
      ...(change?.widthScale !== undefined && { widthScale: change.widthScale }),
      ...(change?.heightScale !== undefined && { heightScale: change.heightScale }),
      spanId: span.id,
      spriteId: sprite.id,
      position: { xPx, yPx },
      scale: 1,
      rotationRad,
      opacity: sprite.opacity,
      drivers: {},
    };
    for (const track of tracksBySpan.get(span.id) ?? []) {
      if (sprite.bodyId !== undefined && studioBodyOwnsTrack(track.property)) continue;
      const value = evaluateStudioTrack(track, frame - span.firstFrame);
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
        case 'rotation':
          if (typeof value !== 'number') continue;
          projection.rotationRad = value;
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
      // Pinned keyframes provide a frozen baseline. Behavior effects now own
      // any values they override until the channel returns to the playhead.
      if (!controlled?.has(span.id)) projection.drivers[track.property] = track.id;
    }
    result.set(sprite.id, projection);
  }
  return result;
}
