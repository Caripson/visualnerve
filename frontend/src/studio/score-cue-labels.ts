import { createMediaWaitResolver, type StudioMediaWaitProject } from './score-media-waits';
import type {
  StudioScoreCue,
  StudioScoreMediaWait,
  StudioScoreMediaWaitAction,
  StudioScorePosition,
  StudioScoreWaitDevice,
} from './score-runtime';

export const scoreWaitOptions = [
  { value: 'waitInput', label: 'Wait for click or key' },
  { value: 'waitTime', label: 'Wait for duration' },
  { value: 'waitMedia', label: 'Wait for media' },
] as const;
export type ScoreWaitKind = (typeof scoreWaitOptions)[number]['value'];

export function scoreInputLabel(device?: StudioScoreWaitDevice) {
  return device === 'pointer' ? 'click' : device === 'key' ? 'key press' : 'click or key';
}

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
    const wait = (target: string) =>
      `Wait for ${target}${destination ? `, then go to ${destination}` : ''}`;
    switch (action.kind) {
      case 'wait':
        return wait(action.signal);
      case 'waitInput':
        return wait(scoreInputLabel(action.device));
      case 'waitTime':
        return wait(`${action.durationMs / 1000} s`);
      case 'waitMedia':
        return wait(media(point, action));
      case 'loop':
      case 'goto':
        return `${action.kind === 'loop' ? 'Loop to' : 'Go to'} ${destination ?? 'missing marker'}`;
    }
  }
  return { media, cue };
}
