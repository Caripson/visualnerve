import type { StudioProjectV1 } from './document';
import { activeScoreEffects } from './score-effects';
import { createMediaWaitResolver } from './score-media-waits';
import { studioScoreTicksPerSecond, suggestedStudioScoreDurationSeconds } from './score-tempo';

/** Leave room for one forward pass through all scenes, including the time
 * the Score stands still. Explicit run durations and simulation defaults win. */
export function suggestedStudioPlaybackSeconds(project: StudioProjectV1) {
  project = activeScoreEffects(project);
  const ordinary = suggestedStudioScoreDurationSeconds(project.scenes, project.tempoPoints);
  if (!project.cues?.some((cue) => cue.action.kind === 'waitMedia')) return ordinary;
  const resolve = createMediaWaitResolver(project);
  const perMs = studioScoreTicksPerSecond / 1000;
  let extra = 0;
  for (const cue of project.cues) {
    const { action } = cue;
    if (action.kind !== 'waitMedia') continue;
    const source = resolve(cue, action);
    if (!source) continue;
    // Earlier waits can already have passed the next point. Reserve up to
    // the end in that case, since a later point or the end can be chosen.
    const until = action.cuePointMs === undefined ? source.endTick : action.cuePointMs * perMs;
    extra += Math.max(1, until - source.sourceTick);
  }
  return ordinary + extra / studioScoreTicksPerSecond;
}
