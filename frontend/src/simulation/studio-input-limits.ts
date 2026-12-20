import type { StudioPointerPhase } from '../behaviors/language-contract';
import type { StudioRunState, StudioStageKeyIntent } from './protocol';

// The journal is also used for Score commands, activation, Explore and physics.
// Keep room for deliberate presses and releases after a long drag or idle hover.
export const studioRunInputLimit = 4096;
const samplingLimit = studioRunInputLimit - 256;
const pressLimit = studioRunInputLimit - 64;
const releaseLimit = studioRunInputLimit - 32;

export function isStudioPointerSample(phase: StudioPointerPhase) {
  return phase === 'move' || phase === 'drag' || phase === 'within';
}

export function studioPointerLimit(phase: StudioPointerPhase) {
  if (isStudioPointerSample(phase)) return samplingLimit;
  if (phase === 'up' || phase === 'upOutside' || phase === 'cancel') return releaseLimit;
  return pressLimit;
}

export function studioKeyLimit(intent: Pick<StudioStageKeyIntent, 'phase' | 'repeat'>) {
  if (intent.phase !== 'down') return studioRunInputLimit;
  return intent.repeat ? samplingLimit : pressLimit;
}

export function studioKeyWarning(state?: StudioRunState) {
  if (
    !state?.behaviors?.keyTargets?.length ||
    state.status === 'completed' ||
    state.status === 'failed'
  )
    return;
  if (state.inputs.length >= pressLimit)
    return 'Keyboard input limit reached. Reset to record new presses.';
  if (state.inputs.length >= samplingLimit)
    return 'Key repeats stopped to preserve room for new presses. Reset to resume repeats.';
}

export function studioPointerWarning(state?: StudioRunState) {
  if (
    (!state?.behaviors?.pointerTargets?.length && !state?.behaviors?.panoramas?.length) ||
    state.status === 'completed' ||
    state.status === 'failed'
  )
    return;
  if (state.inputs.length >= pressLimit)
    return 'Pointer input limit reached. Reset to record new presses.';
  if (state.inputs.length >= samplingLimit)
    return 'Pointer motion sampling stopped to preserve room for clicks. Reset to resume sampling.';
}
