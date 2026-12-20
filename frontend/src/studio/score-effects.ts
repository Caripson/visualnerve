import type { StudioProjectV1 } from './document';
import type { StudioScoreCue } from './score-runtime';

/** Score effect switches belong to the movie. Collapsing lanes and hiding
 * sprite channels are local editor preferences and do not enter playback. */
export const studioScoreEffects = [
  'cues',
  'frameCode',
  'tempo',
  'palette',
  'transition',
  'audio',
] as const;
export type StudioScoreEffect = (typeof studioScoreEffects)[number];

type ScoreSwitches = { disabledScoreEffects?: readonly StudioScoreEffect[] };

const effectFields = {
  cues: 'cues',
  frameCode: 'frameBehaviors',
  tempo: 'tempoPoints',
  palette: 'palettePoints',
  transition: 'transitionPoints',
  audio: 'audioClips',
} as const satisfies Record<StudioScoreEffect, string>;

export function isStudioScoreEffectEnabled(project: ScoreSwitches, effect: StudioScoreEffect) {
  return !project.disabledScoreEffects?.includes(effect);
}

export function toggleStudioScoreEffect(
  project: ScoreSwitches,
  effect: StudioScoreEffect,
  others: boolean,
) {
  const enabled = isStudioScoreEffectEnabled(project, effect);
  // Alt/Option leaves the clicked channel alone and sets all others to its opposite.
  return studioScoreEffects.filter((lane) => {
    if (others) return lane === effect ? !enabled : enabled;
    return lane === effect ? enabled : !isStudioScoreEffectEnabled(project, lane);
  });
}

/** Read-only playback view. Keep the authored arrays intact for inspection,
 * editing, undo and saving, even while a channel is switched off. */
export function activeScoreEffects<T extends ScoreSwitches & { cues?: readonly StudioScoreCue[] }>(
  project: T,
): T {
  if (!project.disabledScoreEffects?.length) return project;
  const active = { ...project };
  for (const effect of project.disabledScoreEffects)
    Reflect.deleteProperty(active, effectFields[effect]);
  if (project.disabledScoreEffects.includes('palette'))
    Reflect.deleteProperty(active, 'paletteCastId');
  // The target clip no longer has a clock. Waiting for its cue or end
  // would stall, but waits on video and ordinary signal waits still apply.
  if (active.cues?.length && project.disabledScoreEffects.includes('audio')) {
    active.cues = active.cues.filter(
      ({ action }) => action.kind !== 'waitMedia' || action.target !== 'audio',
    );
    if (!active.cues.length) delete active.cues;
  }
  return active;
}

/** Player packages must not carry unpublished effects or count their
 * references as a reason to include a script, a scene or a media file. */
export function hasDisabledScoreContent(project: StudioProjectV1) {
  const active = activeScoreEffects(project);
  return (
    active !== project &&
    (active.paletteCastId !== project.paletteCastId ||
      Object.values(effectFields).some(
        (field) => (active[field]?.length ?? 0) !== (project[field]?.length ?? 0),
      ))
  );
}
