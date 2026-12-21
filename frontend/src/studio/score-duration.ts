import type { StudioProjectV1 } from './document';
import { activeScoreEffects } from './score-effects';
import { createMediaWaitResolver } from './score-media-waits';
import { studioScoreTicksPerSecond, suggestedStudioScoreDurationSeconds } from './score-tempo';

/** Leave room for one forward pass through all scenes, including the time
 * the Score stands still. Explicit run durations and simulation defaults win. */
export function suggestedStudioPlaybackSeconds(project: StudioProjectV1) {
  project = activeScoreEffects(project);
  const ordinary = suggestedStudioScoreDurationSeconds(project.scenes, project.tempoPoints);
  if (!project.cues?.length && !project.palettePoints?.length) return ordinary;
  let resolve: ReturnType<typeof createMediaWaitResolver> | undefined;
  const perMs = studioScoreTicksPerSecond / 1000;
  // A timed wait and a media wait on the same visit race. Reserve just the
  // earlier deadline. An explicit signal or Stage input may release it sooner.
  const deadlines = new Map<string, number>();
  for (const cue of project.cues ?? []) {
    const { action } = cue;
    let ticks: number;
    if (action.kind === 'waitTime') ticks = action.durationMs * perMs;
    else if (action.kind === 'waitMedia') {
      resolve ??= createMediaWaitResolver(project);
      const source = resolve(cue, action);
      if (!source) continue;
      // Earlier waits can already have passed the next point. Reserve up to
      // the end in that case, since a later point or the end can be chosen.
      const until = action.cuePointMs === undefined ? source.endTick : action.cuePointMs * perMs;
      ticks = Math.max(1, until - source.sourceTick);
    } else continue;
    const key = `${cue.sceneId}:${cue.frame}`;
    deadlines.set(key, Math.min(ticks, deadlines.get(key) ?? Infinity));
  }
  // A short interactive scene may otherwise finish before the first click.
  // A palette transition does not release a signal or Stage input wait.
  const waitsForInteraction = project.cues?.some(
    ({ sceneId, frame, action }) =>
      (action.kind === 'wait' || action.kind === 'waitInput') &&
      !deadlines.has(`${sceneId}:${frame}`),
  );
  // A palette transition overlaps cue waits. Automatic playback needs both
  // to finish, so budget the longer delay once per visit.
  for (const point of project.palettePoints ?? []) {
    if (point.betweenMs === undefined) continue;
    const key = `${point.sceneId}:${point.frame}`;
    deadlines.set(key, Math.max(point.betweenMs * perMs, deadlines.get(key) ?? 0));
  }
  let extra = 0;
  for (const ticks of deadlines.values()) extra += ticks;
  const duration = ordinary + extra / studioScoreTicksPerSecond;
  return waitsForInteraction ? Math.max(60, duration) : duration;
}
