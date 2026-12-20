export const studioTempoRates = [0.25, 0.5, 1, 1.25, 2, 4] as const;
export type StudioTempoRate = (typeof studioTempoRates)[number];

export interface StudioTempoPoint {
  id: string;
  sceneId: string;
  frame: number;
  rate: StudioTempoRate;
}

export const studioScoreWaitDurationLimitMs = 3_600_000;
export const studioScoreTicksPerSecond = 3_000;
export const studioScoreFrameTicks = 100;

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

export function studioTempoRateAt(
  scenePoints: readonly StudioTempoPoint[] | undefined,
  frame: number,
): StudioTempoRate {
  return studioTempoPointAt(scenePoints, frame)?.rate ?? 1;
}

/** Add each scene's frame residence, including its last visible frame. */
export function suggestedStudioScoreDurationSeconds(
  scenes: readonly { id: string; frameCount: number }[],
  points?: readonly StudioTempoPoint[],
): number {
  const byScene = indexStudioTempoPoints(points);
  let ticks = 0;
  for (const scene of scenes) {
    let frame = 0;
    let rate: StudioTempoRate = 1;
    for (const point of byScene.get(scene.id) ?? []) {
      ticks += (point.frame - frame) * (studioScoreFrameTicks / rate);
      frame = point.frame;
      rate = point.rate;
    }
    ticks += (scene.frameCount - frame) * (studioScoreFrameTicks / rate);
  }
  return Math.max(1, ticks / studioScoreTicksPerSecond);
}
