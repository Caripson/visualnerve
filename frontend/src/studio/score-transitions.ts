import type { StudioProjectV1 } from './document';
import { isStudioScoreEffectEnabled } from './score-effects';

export const studioTransitionKinds = ['fadeIn', 'fadeOut', 'dissolve', 'wipe', 'push'] as const;
export type StudioTransitionKind = (typeof studioTransitionKinds)[number];
export const studioTransitionDirections = ['left', 'right', 'up', 'down'] as const;
export type StudioTransitionDirection = (typeof studioTransitionDirections)[number];
export interface StudioTransitionArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

type Position = { sceneId: string; frame: number };
type TransitionProject = Pick<StudioProjectV1, 'transitionPoints' | 'disabledScoreEffects'>;

export const studioTransitionLabels: Readonly<Record<StudioTransitionKind, string>> = {
  fadeIn: 'Fade in',
  fadeOut: 'Fade out',
  dissolve: 'Dissolve',
  wipe: 'Wipe',
  push: 'Push',
};

export interface StudioTransitionPoint {
  id: string;
  sceneId: string;
  frame: number;
  durationFrames: number;
  kind: StudioTransitionKind;
  direction?: StudioTransitionDirection;
  /** Percentage of the Stage frame. */
  area?: StudioTransitionArea;
  from?: Position;
}

export function scoreTransitionOpacity(
  project: TransitionProject | undefined,
  position: Position | undefined,
) {
  return project && isStudioScoreEffectEnabled(project, 'transition')
    ? studioTransitionOpacity(project.transitionPoints, position)
    : 1;
}

/** Project the visible frame without changing Score or starting a separate clock. */
export function studioTransitionOpacity(
  points: readonly StudioTransitionPoint[] | undefined,
  position: Position | undefined,
): number {
  const latest = latestPoint(points, position);
  if (!latest || !position || (latest.kind !== 'fadeIn' && latest.kind !== 'fadeOut')) return 1;
  const progress = Math.min(1, (position.frame - latest.frame) / latest.durationFrames);
  return latest.kind === 'fadeIn' ? progress : 1 - progress;
}

function latestPoint(
  points: readonly StudioTransitionPoint[] | undefined,
  position: Position | undefined,
) {
  if (!points || !position) return;
  let latest: StudioTransitionPoint | undefined;
  for (const point of points) {
    if (
      point.sceneId === position.sceneId &&
      point.frame <= position.frame &&
      (!latest || point.frame > latest.frame)
    )
      latest = point;
  }
  return latest;
}

export interface StudioTransitionSample {
  point: StudioTransitionPoint;
  progress: number;
  from?: Position;
}

/** A source is an authored pose, never another transition or a second Score run. */
export function studioPictureTransition(
  project: TransitionProject | undefined,
  position: Position | undefined,
): StudioTransitionSample | undefined {
  if (!project || !position || !isStudioScoreEffectEnabled(project, 'transition')) return;
  const point = latestPoint(project.transitionPoints, position);
  if (!point || point.kind === 'fadeIn' || point.kind === 'fadeOut') return;
  const progress = (position.frame - point.frame) / point.durationFrames;
  if (progress >= 1) return;
  const from =
    point.from ??
    (point.frame > 0 ? { sceneId: point.sceneId, frame: point.frame - 1 } : undefined);
  return { point, progress, from };
}

export interface StudioTransitionLayer {
  picture: 'incoming' | 'outgoing';
  clip: string;
  dx: number;
  dy: number;
  opacity: number;
  additive: boolean;
  /** Visible rectangles before translation, for keyboard and pointer targets. */
  regions: PixelRect[];
}

interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function path({ x, y, width, height }: PixelRect) {
  return `M${x} ${y}h${width}v${height}h${-width}Z`;
}

/** Bottom to top. Clip in fixed Stage space before translating each picture.
 * A complementary path lets one live layer serve both sides of a wipe. */
export function studioTransitionLayers(
  { point, progress }: StudioTransitionSample,
  { widthPx, heightPx }: { widthPx: number; heightPx: number },
): StudioTransitionLayer[] {
  const { kind, direction = 'left', area } = point;
  const full = { x: 0, y: 0, width: widthPx, height: heightPx };
  const region = area
    ? {
        x: (area.x * widthPx) / 100,
        y: (area.y * heightPx) / 100,
        width: (area.width * widthPx) / 100,
        height: (area.height * heightPx) / 100,
      }
    : full;
  const layers: StudioTransitionLayer[] = [];
  function add(
    picture: StudioTransitionLayer['picture'],
    box: PixelRect,
    { dx = 0, dy = 0, opacity = 1, additive = false, outside = false } = {},
  ) {
    const { x, y, width, height } = box;
    const visible = outside
      ? [
          { x: 0, y: 0, width: widthPx, height: y },
          { x: 0, y: y + height, width: widthPx, height: heightPx - y - height },
          { x: 0, y, width: x, height },
          { x: x + width, y, width: widthPx - x - width, height },
        ]
      : [box];
    const regions = visible
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ ...r, x: r.x - dx, y: r.y - dy }));
    const clip = (outside ? path(full) : '') + path(box);
    layers.push({
      picture,
      clip,
      dx,
      dy,
      opacity: regions.length ? opacity : 0,
      additive,
      regions,
    });
  }
  if (progress >= 1) {
    add('incoming', full);
    return layers;
  }
  const { x, y, width, height } = region;
  const horizontal = direction === 'left' || direction === 'right';
  const reverse = direction === 'left' || direction === 'up';
  const dx = horizontal ? (reverse ? -width : width) : 0;
  const dy = horizontal ? 0 : reverse ? -height : height;
  const edgeX = Math.abs(dx) * progress;
  const edgeY = Math.abs(dy) * progress;
  const outgoing = {
    x: x + (reverse ? 0 : edgeX),
    y: y + (reverse ? 0 : edgeY),
    width: width - edgeX,
    height: height - edgeY,
  };
  if (kind === 'wipe') {
    add('outgoing', outgoing);
    add('incoming', outgoing, { outside: true });
    return layers;
  }
  if (width !== widthPx || height !== heightPx) add('incoming', region, { outside: true });
  if (kind === 'push') {
    const incoming = {
      x: x + (reverse && horizontal ? width - edgeX : 0),
      y: y + (reverse && !horizontal ? height - edgeY : 0),
      width: horizontal ? edgeX : width,
      height: horizontal ? height : edgeY,
    };
    add('outgoing', outgoing, { dx: dx * progress, dy: dy * progress });
    add('incoming', incoming, { dx: dx * (progress - 1), dy: dy * (progress - 1) });
  } else {
    // Blend premultiplied colours in an isolated group, including transparent art.
    add('outgoing', region, { opacity: 1 - progress, additive: true });
    add('incoming', region, { opacity: progress, additive: true });
  }
  return layers;
}
