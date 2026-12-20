import type { StudioProjectV1 } from './document';
import { isStudioScoreEffectEnabled } from './score-effects';

export const studioTransitionKinds = ['fadeIn', 'fadeOut'] as const;
export type StudioTransitionKind = (typeof studioTransitionKinds)[number];
export const studioTransitionLabels: Readonly<Record<StudioTransitionKind, string>> = {
  fadeIn: 'Fade in',
  fadeOut: 'Fade out',
};

export interface StudioTransitionPoint {
  id: string;
  sceneId: string;
  frame: number;
  durationFrames: number;
  kind: StudioTransitionKind;
}

export function scoreTransitionOpacity(
  project: Pick<StudioProjectV1, 'transitionPoints' | 'disabledScoreEffects'> | undefined,
  position: { sceneId: string; frame: number } | undefined,
) {
  return project && isStudioScoreEffectEnabled(project, 'transition')
    ? studioTransitionOpacity(project.transitionPoints, position)
    : 1;
}

/** Project the visible frame without changing Score or starting a separate clock. */
export function studioTransitionOpacity(
  points: readonly StudioTransitionPoint[] | undefined,
  position: { sceneId: string; frame: number } | undefined,
): number {
  if (!points || !position) return 1;
  let latest: StudioTransitionPoint | undefined;
  for (const point of points) {
    if (
      point.sceneId === position.sceneId &&
      point.frame <= position.frame &&
      (!latest || point.frame > latest.frame)
    )
      latest = point;
  }
  if (!latest) return 1;
  const progress = Math.min(
    1,
    Math.max(0, (position.frame - latest.frame) / latest.durationFrames),
  );
  return latest.kind === 'fadeIn' ? progress : 1 - progress;
}
