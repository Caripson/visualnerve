import type { KeyboardEvent, PointerEvent } from 'react';
import type { StudioRunState, StudioStageActivityIntent } from '../simulation/protocol';
import { stagePointerHit } from './stage-pointer-hit';

export function studioStageActivityMode(state?: StudioRunState) {
  if (state?.status !== 'running' || state.preview || state.behaviorFault) return;
  const activity = state.behaviors?.inactivity?.activity;
  const mode = activity === 'none' ? undefined : activity;
  if (!state.behaviors?.observeKeyActivity) return mode;
  return mode && mode !== 'keyboard' ? 'both' : 'keyboard';
}

function stageTarget({ target, currentTarget }: KeyboardEvent | PointerEvent) {
  if (!(target instanceof Element)) return;
  if (target !== currentTarget && !target.closest('[data-studio-stage-surface]')) return;
  if (
    target.closest(
      'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], .react-flow__controls',
    )
  )
    return;
  return target;
}

/** Observe the Stage without intercepting shortcuts, pointer capture or normal clicks.
 * The sprite activation itself resets inactivity for clicks and keyboard submissions. */
export function studioStageActivityEvents(
  state: StudioRunState | undefined,
  send: (intent: StudioStageActivityIntent) => void,
) {
  const mode = studioStageActivityMode(state);
  if (!mode) return;
  function pointer(event: PointerEvent) {
    const target = stageTarget(event);
    if (!target || target.closest('button[data-stage-activation]')) return;
    // A delivered pointer down restarts the same inactivity clock in the worker.
    if (
      event.isPrimary &&
      event.button >= 0 &&
      event.button <= 2 &&
      state?.behaviors?.pointerPhases?.includes('down') !== false &&
      stagePointerHit(target)
    )
      return;
    send({ kind: 'stage-activity', input: 'pointer' });
  }
  function keyboard(event: KeyboardEvent) {
    const target = stageTarget(event);
    if (!target || event.repeat) return;
    if (
      (event.key === 'Enter' || event.key === ' ') &&
      target.closest('button[data-stage-activation]')
    )
      return;
    send({ kind: 'stage-activity', input: 'keyboard' });
  }
  return {
    onPointerDownCapture: mode === 'keyboard' ? undefined : pointer,
    onKeyDownCapture: mode === 'pointer' ? undefined : keyboard,
  };
}
