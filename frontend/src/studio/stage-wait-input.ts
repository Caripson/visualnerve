import {
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import type { StudioRunState } from '../simulation/protocol';
import type { StudioScoreIntent } from './score-runtime';

export type StudioWaitInput = Extract<StudioScoreIntent, { kind: 'wait-input' }>;
const controls =
  'button, a, input, textarea, select, [role="button"], [role="textbox"], [contenteditable]:not([contenteditable="false"]), [inert], .react-flow__controls';

function artwork(target: EventTarget) {
  return (
    target instanceof Element &&
    target.closest('[data-studio-stage-surface]') &&
    !target.closest(controls)
  );
}

/** Require a press that began on this visit. A delayed click cannot release
 * another wait after a timer, jump, reset, pause or presentation change. */
export function useStageWaitInput(
  stage: RefObject<HTMLElement | null>,
  state: StudioRunState | undefined,
  session: string | number | undefined,
  send: (intent: StudioWaitInput) => void,
) {
  const wait =
    state?.status === 'running' && !state.preview && !state.behaviorFault && !state.score.fault
      ? state.score.inputWait
      : undefined;
  const key = !!wait && wait.device !== 'pointer';
  const pointer = !!wait && wait.device !== 'key';
  const pressed = useRef(false);
  useLayoutEffect(() => {
    pressed.current = false;
    const node = stage.current;
    if (!key || !node) return;
    // A movie started from Play should be ready for the first key. Keep
    // focus where the viewer put it when editing text or operating other UI.
    const active = node.ownerDocument.activeElement;
    if (
      !active ||
      active === node.ownerDocument.body ||
      active.matches('.studio-score-workspace,.standalone-player-transport') ||
      (active.matches('button[aria-label="Play"],button[aria-label="Play Stage"]') &&
        active.closest(
          '.studio-score-controls,.studio-stage-playback,.standalone-player-transport',
        ))
    )
      node.focus({ preventScroll: true });
  }, [stage, key, session, wait?.arrivalOrdinal, wait?.cueId]);
  function down(event: PointerEvent) {
    pressed.current = pointer && event.button === 0 && event.isPrimary && !!artwork(event.target);
  }
  function click(event: MouseEvent) {
    const started = pressed.current;
    pressed.current = false;
    if (!wait || event.defaultPrevented || event.button !== 0 || !artwork(event.target)) return;
    if (pointer && started)
      send({ kind: 'wait-input', device: 'pointer', arrivalOrdinal: wait.arrivalOrdinal });
    else if (key) stage.current?.focus({ preventScroll: true });
  }
  function press(event: KeyboardEvent) {
    if (
      !wait ||
      !key ||
      event.defaultPrevented ||
      event.repeat ||
      event.nativeEvent.isComposing ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      (event.target !== stage.current && !artwork(event.target)) ||
      (event.key.length !== 1 &&
        !['Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key))
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    send({ kind: 'wait-input', device: 'key', arrivalOrdinal: wait.arrivalOrdinal });
  }
  return { wait, focusStage: key, down, click, press };
}
