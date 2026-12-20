import type { CastContent, StudioProjectV1 } from './document';
import { isStudioScoreEffectEnabled } from './score-effects';

export interface StudioPalette {
  kind: 'palette';
  colors: string[];
}

export interface StudioPalettePoint {
  id: string;
  sceneId: string;
  frame: number;
  castId: string;
  fadeFrames?: number;
  betweenMs?: number;
  fadeVia?: 'black' | 'white';
  cycle?: { first: number; last: number; intervalFrames: number; reverse?: boolean };
}

export const studioPaletteLimit = 256;
export type StudioPaletteMap = ReadonlyMap<string, string>;

export function usesMoviePalette(content: CastContent) {
  return (
    (content.kind === 'asset' && !!content.paletteIndices) ||
    (content.kind === 'animatedGif' && content.frames.some((frame) => !!frame.paletteIndices))
  );
}

function mix(a: string, b: string, fraction: number) {
  let color = '#';
  for (const i of [1, 3, 5]) {
    const start = parseInt(a.slice(i, i + 2), 16);
    const end = parseInt(b.slice(i, i + 2), 16);
    color += Math.round(start + (end - start) * fraction)
      .toString(16)
      .padStart(2, '0');
  }
  return color;
}

function fadeColor(
  start: string,
  target: string,
  fraction: number,
  via?: StudioPalettePoint['fadeVia'],
) {
  if (fraction >= 1) return target;
  if (!via) return mix(start, target, fraction);
  const middle = via === 'white' ? '#ffffff' : '#000000';
  return fraction < 0.5 ? mix(start, middle, fraction * 2) : mix(middle, target, fraction * 2 - 1);
}

function sampledColor(
  colors: readonly string[],
  index: number,
  point: StudioPalettePoint,
  frame: number,
) {
  const { cycle } = point;
  if (cycle && index >= cycle.first && index <= cycle.last) {
    const size = cycle.last - cycle.first + 1;
    const step = Math.floor((frame - point.frame) / cycle.intervalFrames) % size;
    index = cycle.first + ((index - cycle.first + (cycle.reverse ? step : -step) + size) % size);
  }
  return colors[index];
}

/** Match the original RGB once, before applying the new slot. Frame-based
 * sampling is independent of requestAnimationFrame, direction and seek history. */
export function studioPaletteAt(
  project: StudioProjectV1 | undefined,
  position: { sceneId: string; frame: number } | undefined,
  clock?: { pointId: string; fromTick: number; untilTick: number; tick: number },
): StudioPaletteMap | undefined {
  if (!project?.paletteCastId || !isStudioScoreEffectEnabled(project, 'palette')) return;
  // A mapped PNG can use the movie slots even without a Score point or
  // when the current palette maps every base RGB value to itself.
  const baseOnly = () =>
    project.cast.some(({ content }) => usesMoviePalette(content))
      ? new Map<string, string>()
      : undefined;
  if (!position) return baseOnly();
  let point: StudioPalettePoint | undefined, previous: StudioPalettePoint | undefined;
  for (const candidate of project.palettePoints ?? []) {
    if (candidate.sceneId !== position.sceneId || candidate.frame > position.frame) continue;
    if (!point || candidate.frame > point.frame) {
      previous = point;
      point = candidate;
    } else if (!previous || candidate.frame > previous.frame) previous = candidate;
  }
  if (!point) return baseOnly();
  const colors = (castId: string) => {
    const content = project.cast.find((member) => member.id === castId)?.content;
    return content?.kind === 'palette' ? content.colors : undefined;
  };
  const base = colors(project.paletteCastId);
  const current = colors(point.castId);
  if (!base || !current) return;
  // A scrub or an outgoing picture has no running interval. It sees the
  // settled color, even when the live playhead is paused on the same frame.
  let fraction = 1;
  if (point.fadeFrames) {
    const elapsed = position.frame - point.frame;
    const middle = Math.ceil(point.fadeFrames / 2);
    // Keep an actual black or white frame even for odd durations.
    fraction =
      point.fadeVia && point.fadeFrames > 1
        ? elapsed <= middle
          ? elapsed / (middle * 2)
          : 0.5 + (elapsed - middle) / (2 * (point.fadeFrames - middle))
        : elapsed / point.fadeFrames;
  } else if (point.betweenMs && clock?.pointId === point.id && position.frame === point.frame)
    fraction = Math.max(
      0,
      Math.min(1, (clock.tick - clock.fromTick) / (clock.untilTick - clock.fromTick)),
    );
  const prior = previous && fraction < 1 ? colors(previous.castId) : undefined;
  const map = new Map<string, string>();
  for (const [index, color] of base.entries()) {
    const target = sampledColor(current, index, point, position.frame) ?? color;
    const start =
      prior && previous ? (sampledColor(prior, index, previous, point.frame - 1) ?? color) : color;
    const mapped = fadeColor(start, target, fraction, point.fadeVia);
    if (color.toLowerCase() !== mapped.toLowerCase()) map.set(color.toLowerCase(), mapped);
  }
  return map.size ? map : baseOnly();
}

export function paletteColor(rgb: string, palette?: StudioPaletteMap): string;
export function paletteColor(
  rgb: string | undefined,
  palette?: StudioPaletteMap,
): string | undefined;
export function paletteColor(rgb: string | undefined, palette?: StudioPaletteMap) {
  return rgb && palette ? (palette.get(rgb.toLowerCase()) ?? rgb) : rgb;
}
