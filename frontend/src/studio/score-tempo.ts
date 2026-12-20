import type { StudioScoreTraceRow } from './score-runtime';

export const studioTempoRates = [0.25, 0.5, 1, 1.25, 2, 4] as const;
export type StudioTempoRate = (typeof studioTempoRates)[number];

export type StudioTempoPoint = {
  id: string;
  sceneId: string;
  frame: number;
} & ({ rate: StudioTempoRate; fps?: never } | { fps: number; rate?: never });

export const studioScoreWaitDurationLimitMs = 3_600_000;
export const studioScoreTicksPerSecond = 3_000;
export const studioScoreFrameTicks = 100;
const baseFps = studioScoreTicksPerSecond / studioScoreFrameTicks;

// Match puppetTempo. Even at the fastest setting, each frame occupies at least one tick.
export const studioTempoMinFps = 1;
export const studioTempoMaxFps = studioScoreTicksPerSecond;

export function isStudioTempoFps(value: unknown): value is number {
  return typeof value === 'number' && value >= studioTempoMinFps && value <= studioTempoMaxFps;
}

export function isStudioTempoRate(value: unknown): value is StudioTempoRate {
  return studioTempoRates.some((rate) => rate === value);
}

/** Keep an authored decimal exact when a script reads frameTempo(). */
export function studioTempoFps(point?: StudioTempoPoint): number {
  return point?.fps ?? baseFps * (point?.rate ?? 1);
}

export function indexStudioTempoPoints(
  points: readonly StudioTempoPoint[] = [],
): ReadonlyMap<string, readonly StudioTempoPoint[]> {
  const byScene = new Map<string, StudioTempoPoint[]>();
  for (const point of points) {
    const scenePoints = byScene.get(point.sceneId);
    if (scenePoints) scenePoints.push({ ...point });
    else byScene.set(point.sceneId, [{ ...point }]);
  }
  for (const scenePoints of byScene.values()) scenePoints.sort((a, b) => a.frame - b.frame);
  return byScene;
}

/** Points are sorted by frame. The tempo at a point applies as soon as Score reaches it. */
export function studioTempoPointAt(
  scenePoints: readonly StudioTempoPoint[] | undefined,
  frame: number,
): StudioTempoPoint | undefined {
  if (!scenePoints) return;
  let low = 0;
  let high = scenePoints.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (scenePoints[middle].frame <= frame) low = middle + 1;
    else high = middle;
  }
  return scenePoints[low - 1];
}

export function studioTempoFpsAt(
  scenePoints: readonly StudioTempoPoint[] | undefined,
  frame: number,
): number {
  return studioTempoFps(studioTempoPointAt(scenePoints, frame));
}

export function studioTempoRateAt(
  scenePoints: readonly StudioTempoPoint[] | undefined,
  frame: number,
): number {
  return studioTempoFpsAt(scenePoints, frame) / baseFps;
}

/** A new automatic interval starts on arrival or after releasing a stopped frame. */
export function startsStudioFrameInterval(row: StudioScoreTraceRow) {
  return (
    row.kind === 'arrival' ||
    row.kind === 'mediaReady' ||
    row.kind === 'timeReady' ||
    row.kind === 'paletteReady' ||
    (row.kind === 'control' && row.control === 'resume') ||
    ((row.kind === 'signal' || row.kind === 'waitInput') && row.outcome === 'matched')
  );
}

/** Authored time from the scene start to a frame boundary. Carry fractions
 * across tempo changes, just as automatic Score arrivals do during playback. */
export function studioTempoTicksAt(
  scenePoints: readonly StudioTempoPoint[] | undefined,
  frame: number,
): number {
  let start = 0;
  let ticks = 0;
  let fps = baseFps;
  for (const point of scenePoints ?? []) {
    if (point.frame >= frame) break;
    ticks += ((point.frame - start) * studioScoreTicksPerSecond) / fps;
    start = point.frame;
    fps = studioTempoFps(point);
  }
  return ticks + ((frame - start) * studioScoreTicksPerSecond) / fps;
}

/** Add each scene's frame residence, including its last visible frame. */
export function suggestedStudioScoreDurationSeconds(
  scenes: readonly { id: string; frameCount: number }[],
  points?: readonly StudioTempoPoint[],
): number {
  const byScene = indexStudioTempoPoints(points);
  let ticks = 0;
  for (const scene of scenes) ticks += studioTempoTicksAt(byScene.get(scene.id), scene.frameCount);
  // The model horizon uses whole milliseconds. Preserve existing preset
  // durations and leave room for the last frame even at one tick per frame.
  if (points?.some((point) => point.fps !== undefined))
    return Math.max(1, Math.ceil(ticks / (studioScoreTicksPerSecond / 1000)) / 1000);
  return Math.max(1, ticks / studioScoreTicksPerSecond);
}
