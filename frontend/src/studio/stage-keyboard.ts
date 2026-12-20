import { useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { isStudioKeyData } from '../behaviors/language';
import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import type {
  StudioRunState,
  StudioStageActivityIntent,
  StudioStageKeyIntent,
} from '../simulation/protocol';
import { studioKeyLimit } from '../simulation/studio-input-limits';
import { studioStageActivityEvents } from './stage-activity';
import type { StageFieldEditor } from './stage-fields';
import { isStageField } from './stage-field-dom';
import { isStudioClipboardKey } from './field-input';

type Send = (intent: StudioStageKeyIntent | StudioStageActivityIntent) => void;
type Session = string | number;
type Presses = {
  target: HTMLElement;
  spriteId: string;
  session: Session;
  codes: Set<string>;
  send: Send;
};

const excluded = [
  'input',
  'textarea:not([data-stage-text-field])',
  'select',
  'a',
  'button:not([data-stage-activation])',
  '[contenteditable]:not([contenteditable="false"]):not([data-stage-text-field])',
  '[role="textbox"]:not([data-stage-text-field])',
  '[hidden]',
  '[inert]',
  '[disabled]',
  '.react-flow__controls',
].join(',');
const modifier = /^(?:Shift|Control|Alt|Meta)(?:Left|Right)$/u;

function clipboardShortcut({ key, code, ctrlKey, metaKey, altKey, shiftKey }: KeyboardEvent) {
  if (isStudioClipboardKey(code) || isStudioClipboardKey(key)) return true;
  if (altKey) return false;
  if (ctrlKey || metaKey)
    return (ctrlKey && key === 'Insert') || (shiftKey ? /^v$/iu : /^[cxv]$/iu).test(key);
  return shiftKey && (key === 'Insert' || key === 'Delete');
}

function keyboardTarget(target: HTMLElement) {
  if (target.closest(excluded) || target.closest('[aria-hidden="true"]')) return;
  if (target.hasAttribute('data-stage-key-target')) return target.dataset.stageKeyTarget;
  // An activation button is already a tab stop. Its ordinary keys may reach the
  // Stage when the sprite itself has no key handler.
  if (target.matches('[data-stage-activation]') && target.closest('[data-stage-key-target=""]'))
    return '';
}

/** Observe keys only at an explicitly focused Stage target. Keep the local presses
 * separate from API input, and release them together if the focus surface goes away. */
export function useStageKeyboard(
  state: StudioRunState | undefined,
  send: Send,
  session: Session | undefined,
  fields?: StageFieldEditor,
) {
  const activity = studioStageActivityEvents(state, send);
  const ids = state?.behaviors?.keyTargets;
  const targets =
    session !== undefined &&
    ids?.length &&
    state?.status === 'running' &&
    !state.preview &&
    !state.behaviorFault
      ? new Set(ids)
      : undefined;
  const owner = useRef<Presses>(undefined);

  function cancel() {
    const active = owner.current;
    if (!active) return;
    owner.current = undefined;
    active.send({
      kind: 'stage-key',
      phase: 'cancel',
      spriteId: '',
      key: '',
      code: '',
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      repeat: false,
    });
  }

  useLayoutEffect(() => {
    const active = owner.current;
    if (!active) return;
    // Reset and pause clear the worker's held state as well. Never send input to a new run.
    if (active.session !== session || (state && state.status !== 'running')) {
      owner.current = undefined;
      return;
    }
    // Removing a focused sprite need not fire blur in every browser.
    if (
      !targets?.has(active.spriteId) ||
      active.target.ownerDocument.activeElement !== active.target ||
      keyboardTarget(active.target) !== active.spriteId
    )
      cancel();
  });
  const listening = !!targets;
  useLayoutEffect(() => () => cancel(), []);
  useLayoutEffect(() => {
    if (!listening) return;
    const hide = () => {
      if (document.hidden) cancel();
    };
    window.addEventListener('blur', cancel);
    window.addEventListener('pagehide', cancel);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('blur', cancel);
      window.removeEventListener('pagehide', cancel);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [listening]);

  const focusStage = !!activity?.onKeyDownCapture || !!targets?.has('');
  if (!targets || session === undefined || !state) return { targets, focusStage, events: activity };

  const pointer = (event: PointerEvent) => {
    activity?.onPointerDownCapture?.(event);
    const target = event.target;
    if (
      event.defaultPrevented ||
      !event.isPrimary ||
      event.button !== 0 ||
      !(target instanceof Element) ||
      target.closest('[data-stage-text-field]') ||
      target.closest(excluded) ||
      (target !== event.currentTarget && !target.closest('[data-studio-stage-surface]'))
    )
      return;
    const focus = target.closest<HTMLElement>(
      '[data-stage-key-target], button[data-stage-activation]',
    );
    if (!focus || keyboardTarget(focus) === undefined) return;
    // On passive sprites the browser would focus the artwork group (tabindex -1)
    // after this handler and cancel keys held on the Stage during the drag.
    if (focus === event.currentTarget && target.closest('[data-stage-pointer-sprite]'))
      event.preventDefault();
    focus.focus({ preventScroll: true });
  };
  const key = (event: KeyboardEvent, phase: 'down' | 'up') => {
    const target = event.target;
    if (
      !(target instanceof HTMLElement) ||
      target.ownerDocument.activeElement !== target ||
      target.ownerDocument.hidden ||
      (target !== event.currentTarget && !target.closest('[data-studio-stage-surface]'))
    )
      return;
    const spriteId = keyboardTarget(target);
    if (spriteId === undefined || !targets.has(spriteId)) {
      if (phase === 'down') activity?.onKeyDownCapture?.(event);
      return;
    }
    const active = owner.current;
    const held = active?.target === target && active.codes.has(event.code);
    const field = isStageField(target);
    if (field && !fields?.owns(target)) return;
    if (field && event.key === 'Escape' && !event.nativeEvent.isComposing && phase === 'down') {
      event.preventDefault();
      event.stopPropagation();
      target.blur();
      return;
    }
    if (
      field &&
      event.key === 'Tab' &&
      target.dataset.autoTab !== 'false' &&
      phase === 'down' &&
      !event.nativeEvent.isComposing &&
      !event.defaultPrevented
    ) {
      const inputs = [
        ...(target
          .closest('.studio-stage-artwork')
          ?.querySelectorAll<HTMLElement>(
            '[data-stage-text-field]:not(:disabled):not([aria-disabled="true"])',
          ) ?? []),
      ];
      const next = inputs[inputs.indexOf(target) + (event.shiftKey ? -1 : 1)];
      if (next) {
        event.preventDefault();
        event.stopPropagation();
        next.focus({ preventScroll: true });
      }
      return;
    }
    // Leave focus traversal, fullscreen escape and commands already claimed by the host alone.
    if (
      (event.key === 'Tab' && (!field || target.dataset.autoTab !== 'false')) ||
      event.key === 'Escape' ||
      event.nativeEvent.isComposing ||
      event.defaultPrevented
    ) {
      if (phase === 'up' && held) cancel();
      return;
    }
    const activation =
      target.matches('button[data-stage-activation]') &&
      (event.key === 'Enter' || event.key === ' ');
    if (activation && !spriteId) return;
    // Still deliver the key to script handlers, preserving its modifiers and release.
    const clipboard = field && clipboardShortcut(event);
    // A native cut or paste submits its own Cut/Paste key pair. A physical
    // command key with the same code must not reserve it until keyup.
    if (clipboard && fields?.clipboardEnabled && (event.code === 'Cut' || event.code === 'Paste')) {
      if (!held) {
        event.stopPropagation();
        return;
      }
      // A press that began while disabled still owns its matching release.
      if (phase === 'down') event.preventDefault();
    }
    if (clipboard && !fields?.clipboardEnabled) event.preventDefault();
    const intent: StudioStageKeyIntent = {
      kind: 'stage-key',
      spriteId,
      phase,
      key: event.key,
      code: event.code,
      repeat: phase === 'down' && event.repeat,
      shift: event.shiftKey,
      ctrl: event.ctrlKey,
      alt: event.altKey,
      meta: event.metaKey,
    };
    if (!isStudioKeyData(intent)) {
      if (phase === 'up' && held) cancel();
      return;
    }
    // macOS may consume keyup for keys pressed with Command. The final Meta
    // release must still unstick those keys if its own down was consumed too.
    const swallowed =
      phase === 'up' &&
      !event.metaKey &&
      /^Meta(?:Left|Right)$/u.test(event.code) &&
      active &&
      [...active.codes].some((code) => !modifier.test(code));
    if (phase === 'up' && !held) {
      if (swallowed) cancel();
      return;
    }
    const nativeShortcut =
      clipboard ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      modifier.test(event.code) ||
      /^F\d+$/u.test(event.code);
    const nativeSelection =
      field && /^(Arrow(Left|Right|Up|Down)|Home|End|PageUp|PageDown)$/u.test(event.key);
    if (!activation && !nativeShortcut && !nativeSelection) event.preventDefault();
    event.stopPropagation();
    if (phase === 'down') {
      if (
        event.repeat !== !!held ||
        (!held && (active?.codes.size ?? 0) >= BEHAVIOR_LIMITS.studioHeldKeys) ||
        state.inputs.length >= studioKeyLimit(intent)
      )
        return;
      if (!active || active.target !== target) {
        cancel();
        owner.current = { target, spriteId, session, send, codes: new Set([event.code]) };
      } else active.codes.add(event.code);
    } else {
      if (!held || !active) return;
      active.codes.delete(event.code);
      if (!active.codes.size) owner.current = undefined;
    }
    if (field && !fields?.beforeKey(target, intent)) {
      cancel();
      return;
    }
    send(intent);
    if (swallowed) cancel();
  };
  return {
    targets,
    focusStage,
    events: {
      'data-stage-key-target': targets.has('') ? '' : undefined,
      onPointerDownCapture: pointer,
      onKeyDownCapture: (event: KeyboardEvent) => key(event, 'down'),
      onKeyUpCapture: (event: KeyboardEvent) => key(event, 'up'),
      onBlurCapture: cancel,
    },
  };
}
