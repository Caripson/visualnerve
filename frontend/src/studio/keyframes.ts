import {
  studioBodyOwnsTrack,
  supportsStudioColorAnimation,
  type SpriteInstance,
  type ScoreSpan,
  type StudioCastFrame,
  type StudioKeyframe,
  type StudioKeyframeEasing,
  type StudioProjectV1,
  type StudioTrack,
} from './document';
import { studioGifSample, studioGifSeekTicks, type StudioGifFrame } from './gif-time';
import { indexStudioTempoPoints } from './score-tempo';
import { isStudioScoreEffectEnabled } from './score-effects';
import { studioFilmIndex, studioFilmSample } from './film-loop-time';
import { puppetSamples, type StudioPuppetChannel } from './score-puppets';
import type { StudioScorePosition } from './score-runtime';

export type StudioKeyframeInput = Pick<StudioKeyframe, 'frame' | 'value' | 'easing' | 'curvature'>;

export function canAnimateStudioProperty(
  project: StudioProjectV1,
  sprite: SpriteInstance,
  property: StudioTrack['property'],
): boolean {
  if (property === 'color') {
    const member = project.cast.find(({ id }) => id === sprite.castId);
    if (!member || !supportsStudioColorAnimation(member.content)) return false;
  }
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
  /** Local Film Loop frame during playback. A stopped editor shows the opening phase. */
  filmFrame?: number;
  gifFrame?: number;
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

function orderedTrackKeys(track: StudioTrack) {
  const keys = track.keyframes;
  for (let i = 1; i < keys.length; i++)
    if (keys[i].frame < keys[i - 1].frame) return [...keys].sort((a, b) => a.frame - b.frame);
  return keys;
}

function samePosition(a: Point, b: Point) {
  return a.xPx === b.xPx && a.yPx === b.yPx;
}

function positionOnLine(from: Point, to: Point, t: number): Point {
  return {
    xPx: interpolateStudioNumber(from.xPx, to.xPx, t),
    yPx: interpolateStudioNumber(from.yPx, to.yPx, t),
  };
}

type Neighbour = { position: Point; duration: number };

function adjacentPosition(
  keys: StudioKeyframe[],
  index: number,
  direction: number,
  closed: boolean,
): Neighbour | undefined {
  if (!keys[index + direction] && closed) index = index === 0 ? keys.length - 1 : 0;
  const other = keys[index + direction];
  if (!other || typeof other.value !== 'object') return;
  return { position: other.value, duration: Math.abs(other.frame - keys[index].frame) };
}

function distance(a: Point, b: Point) {
  return Math.hypot(b.xPx - a.xPx, b.yPx - a.yPx);
}

// Blend adjacent speeds by their harmonic mean. Dividing by the speed
// on this segment gives a slope in [0,2], keeping the straight path monotone.
function speedRatio(point: Point, adjacent: Neighbour | undefined, speed: number) {
  if (!adjacent) return 1;
  const other = distance(point, adjacent.position) / adjacent.duration;
  const ratio = 2 / (1 + speed / other);
  return Number.isFinite(ratio) ? ratio : 1;
}

function tangentWeight(
  point: Point,
  adjacent: Neighbour | undefined,
  duration: number,
  smooth: boolean,
) {
  // Meet the zero velocity of a held position on both sides.
  if (!adjacent || samePosition(point, adjacent.position)) return 0;
  return smooth ? duration / (adjacent.duration + duration) : 0.5;
}

function positionTween(
  track: StudioTrack,
  keys: StudioKeyframe[],
  index: number,
  from: Point,
  to: Point,
  t: number,
  duration: number,
  curvature: number,
) {
  if (t <= 0 || samePosition(from, to)) return { ...from };
  if (t >= 1) return { ...to };
  if (keys.length < 3) return positionOnLine(from, to, t);
  const closed =
    !!track.positionTween?.continuous &&
    samePosition(keys[0].value as Point, keys[keys.length - 1].value as Point);
  const direction = track.reversedSampling ? -1 : 1;
  const start = direction < 0 ? index + 1 : index;
  const left = adjacentPosition(keys, start, -direction, closed);
  const right = adjacentPosition(keys, start + direction, direction, closed);
  const smooth = !!track.positionTween?.smoothChanges;
  const h10 = t * (1 - t) * (1 - t);
  const h11 = -t * t * (1 - t);
  let progress = t;
  if (smooth && curvature !== 1) {
    const speed = distance(from, to) / duration;
    progress +=
      h10 * (speedRatio(from, left, speed) - 1) + h11 * (speedRatio(to, right, speed) - 1);
  }
  const straight = positionOnLine(from, to, progress);
  if (!curvature) return straight;

  // Catmull-Rom tangents in the original playback direction. Time weighting
  // gives a shared derivative on both sides of a key, even at uneven spacing.
  const a = tangentWeight(from, left, duration, smooth);
  const b = tangentWeight(to, right, duration, smooth);
  const base = positionOnLine(from, to, t * t * (3 - 2 * t));
  function component(axis: keyof Point) {
    const incoming = left ? a * (to[axis] - left.position[axis]) : to[axis] - from[axis];
    const outgoing = right ? b * (right.position[axis] - from[axis]) : to[axis] - from[axis];
    const normal = base[axis] + h10 * incoming + h11 * outgoing;
    const value = curvature === 1 ? normal : straight[axis] + curvature * (normal - straight[axis]);
    // Finite inputs near Number.MAX_VALUE can still overflow a tangent.
    return Number.isFinite(value) ? value : straight[axis];
  }
  return { xPx: component('xPx'), yPx: component('yPx') };
}

/** Sort once for a series of samples of an unchanged track, including fractional frames. */
export function studioTrackSampler(track: StudioTrack) {
  const keys = orderedTrackKeys(track);
  return (offset: number) => {
    let lo = 0,
      hi = keys.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (keys[mid].frame <= offset) lo = mid + 1;
      else hi = mid;
    }
    return sampleTrackSegment(track, offset, keys[lo - 1], keys[lo], keys, lo - 1);
  };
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
  return sampleTrackSegment(track, offset, before, after);
}

function sampleTrackSegment(
  track: StudioTrack,
  offset: number,
  before: StudioKeyframe | undefined,
  after: StudioKeyframe | undefined,
  ordered?: StudioKeyframe[],
  index?: number,
): StudioKeyframe['value'] | undefined {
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
  if (typeof from === 'object' && typeof to === 'object') {
    const curvature = before.curvature ?? track.positionTween?.curvature ?? 0;
    if (!curvature && !track.positionTween?.smoothChanges)
      return positionOnLine(from, to, progress);
    const keys = ordered ?? orderedTrackKeys(track);
    return positionTween(
      track,
      keys,
      index ?? keys.indexOf(before),
      from,
      to,
      progress,
      duration,
      curvature,
    );
  }
  return undefined;
}

function initialPose(
  sprite: SpriteInstance,
  spanId: string,
  change?: StudioCastFrame,
): StudioSpriteKeyframeProjection {
  const { xPx, yPx, rotationRad } = sprite.transform;
  return {
    ...(change && { castId: change.castId }),
    ...(change?.widthScale !== undefined && { widthScale: change.widthScale }),
    ...(change?.heightScale !== undefined && { heightScale: change.heightScale }),
    spanId,
    spriteId: sprite.id,
    position: { xPx, yPx },
    scale: 1,
    rotationRad,
    opacity: sprite.opacity,
    drivers: {},
  };
}

/** Read the pose of each sprite visible at a Score position, independently of the worker and renderer cadence. */
export function projectStudioKeyframes(
  project: StudioProjectV1,
  position: StudioScorePosition,
  enabled = true,
  puppetChannels?: readonly StudioPuppetChannel[],
  advanceFilmLoops = false,
  liveGifFrames?: readonly StudioGifFrame[],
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
  const films =
    advanceFilmLoops || project.spans.some((span) => span.sourceOffsetFrames)
      ? studioFilmIndex(project)
      : undefined;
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
    const change = studioSpanCastFrameAt(span, frame - span.firstFrame);
    const projection = initialPose(sprite, span.id, change);
    const film = films?.members.get(sprite.castId);
    if (film && (advanceFilmLoops || span.sourceOffsetFrames))
      projection.filmFrame = studioFilmSample(
        film,
        sprite,
        (advanceFilmLoops ? frame - span.firstFrame : 0) + (span.sourceOffsetFrames ?? 0),
      ).frame;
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
  // Untimed placements are visible throughout each scene, including a scene
  // without any active spans. Never restart a scheduled film in a Score gap.
  if (films && advanceFilmLoops)
    for (const sprite of project.sprites) {
      const film = films.members.get(sprite.castId);
      if (!film || films.scheduled.has(sprite.id)) continue;
      const projection = initialPose(sprite, '');
      projection.filmFrame = studioFilmSample(film, sprite, position.frame).frame;
      result.set(sprite.id, projection);
    }
  if (project.cast.some(({ content }) => content.kind === 'animatedGif')) {
    const sources = new Map(project.cast.map((member) => [member.id, member.content]));
    const gifFrames = new Map(liveGifFrames?.map((item) => [item.spriteId, item.frame]));
    const spans = new Map(project.spans.map((span) => [span.id, span]));
    const timed = new Set(project.spans.map((span) => span.spriteId));
    const points =
      liveGifFrames || !isStudioScoreEffectEnabled(project, 'tempo')
        ? undefined
        : indexStudioTempoPoints(project.tempoPoints).get(sceneId);
    for (const sprite of project.sprites) {
      const gif = sources.get(sprite.castId);
      if (gif?.kind !== 'animatedGif') continue;
      const pose = result.get(sprite.id);
      if (!pose && timed.has(sprite.id)) continue;
      const placement = pose ?? initialPose(sprite, '');
      const span = spans.get(placement.spanId);
      const first = span?.firstFrame ?? 0;
      const offset = span?.sourceOffsetFrames ?? 0;
      const frame = (span && sample?.(span, position.frame)) ?? position.frame;
      placement.gifFrame =
        gifFrames.get(sprite.id) ??
        studioGifSample(
          gif,
          sprite.gif,
          studioGifSeekTicks(points, first, frame, offset),
          frame - first + offset,
        ).frame;
      if (!pose) result.set(sprite.id, placement);
    }
  }
  return result;
}
