import { createMediaWaitResolver, type StudioMediaWaitProject } from './score-media-waits';
import type {
  StudioScoreCue,
  StudioScoreMediaWait,
  StudioScoreMediaWaitAction,
  StudioScorePosition,
} from './score-runtime';

/** Reuse a single index for the timeline, and skip indexing projects without media waits. */
export function scoreCueLabels(project: StudioMediaWaitProject) {
  let resolve: ReturnType<typeof createMediaWaitResolver> | undefined;
  function media(
    position: StudioScorePosition,
    action: StudioScoreMediaWaitAction | StudioScoreMediaWait,
  ) {
    resolve ??= createMediaWaitResolver(project);
    const source = resolve(position, action);
    const clip = source ? `${action.target} ${source.name}` : action.target;
    if (action.nextCue && 'kind' in action) return `${clip} · next cue point (or end)`;
    if (action.cuePointMs === undefined) return `${clip} · end of clip`;
    const name = source?.cuePoints.find(({ timeMs }) => timeMs === action.cuePointMs)?.name;
    return `${clip} · ${name || 'Unnamed'} (${action.cuePointMs} ms)`;
  }
  function cue(point: StudioScoreCue, destination?: string) {
    const { action } = point;
    if (action.kind === 'wait' || action.kind === 'waitMedia') {
      const target = action.kind === 'wait' ? action.signal : media(point, action);
      return `Wait for ${target}${destination ? `, then go to ${destination}` : ''}`;
    }
    return `${action.kind === 'loop' ? 'Loop to' : 'Go to'} ${destination ?? 'missing marker'}`;
  }
  return { media, cue };
}
