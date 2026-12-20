import { useLayoutEffect, useRef, type RefObject } from 'react';
import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import type { StudioRunState, StudioStagePointerIntent } from '../simulation/protocol';
import type { StageFieldEditor } from './stage-fields';
import type { StudioFieldSnapshot } from './field-runtime';
import { stagePointerHit, stagePointerSurface, stagePointerTextHit } from './stage-pointer-hit';
import type { StudioStageCoordinates } from './StudioStageViewport';

type Phase = StudioStagePointerIntent['phase'];
type Button = StudioStagePointerIntent['button'];
type PointerKind = StudioStagePointerIntent['pointerType'];

export type StagePointerRoute = {
  session: string | number;
  targets: ReadonlySet<string>;
  moveable?: ReadonlySet<string>;
  phases?: ReadonlySet<Phase>;
  observePointer?: boolean;
  fields?: StudioFieldSnapshot;
  editor?: StageFieldEditor;
  send: (intent: StudioStagePointerIntent) => void;
};

export function studioStagePointers(
  state: StudioRunState | undefined,
  send: StagePointerRoute['send'],
  session: StagePointerRoute['session'] | undefined,
  editor?: StageFieldEditor,
): StagePointerRoute | undefined {
  const targets = state?.behaviors?.pointerTargets;
  if (
    session === undefined ||
    !targets?.length ||
    state?.status !== 'running' ||
    state.preview ||
    state.behaviorFault
  )
    return;
  const phases = state.behaviors?.pointerPhases;
  if (phases?.length === 0) return;
  const moveable = state.behaviors?.moveableSprites;
  return {
    session,
    targets: new Set(targets),
    phases: phases && new Set(phases),
    observePointer: state.behaviors?.observePointer,
    fields: state.behaviors?.fields,
    editor,
    send,
    ...(moveable?.length && { moveable: new Set(moveable) }),
  };
}

function stagePixel(value: number) {
  const limit = BEHAVIOR_LIMITS.studioPointerCoordinate;
  return Math.max(-limit, Math.min(limit, Math.round(value)));
}

function buttonOf(event: MouseEvent): Button {
  return event.button === 0
    ? 'primary'
    : event.button === 1
      ? 'middle'
      : event.button === 2
        ? 'secondary'
        : 'none';
}

function typeOfPointer(event: MouseEvent): PointerKind {
  return 'pointerType' in event && (event.pointerType === 'touch' || event.pointerType === 'pen')
    ? event.pointerType
    : 'mouse';
}

type Press = {
  pointerId: number;
  target: HTMLElement;
  owner?: HTMLElement;
  button: Button;
  interrupted?: StudioStagePointerIntent;
  origin?: { x: number; y: number };
  dragged?: boolean;
};

// Keep movement bounded independently of mouse polling rate. A trailing sample
// is flushed before the release so fast drags retain their last position.
const moveMs = 125;
const dragMs = 40;
const withinMs = 1000;

function observePointers(
  canvas: HTMLElement,
  current: () => { route?: StagePointerRoute; coordinates: StudioStageCoordinates },
) {
  const doc = canvas.ownerDocument;
  const view = doc.defaultView!;
  let hover: HTMLElement | undefined;
  let press: Press | undefined;
  let last: PointerEvent | undefined;
  let pending: PointerEvent | undefined;
  let movement: number | undefined;
  let within: number | undefined;
  let suppressClick: HTMLElement | undefined;
  let fieldRelease:
    | { intent: StudioStagePointerIntent; timer: number; interrupted?: StudioStagePointerIntent }
    | undefined;
  let lastClickType: PointerKind | undefined;
  let lastMove = -Infinity;

  function listens(phase: Phase) {
    const { route } = current();
    return route && (!route.phases || route.phases.has(phase));
  }

  function observation(
    phase: Phase,
    target: HTMLElement,
    event: MouseEvent,
    button: Button,
  ): StudioStagePointerIntent | undefined {
    const { route, coordinates } = current();
    if (!route || !listens(phase)) return;
    if (
      !route.observePointer &&
      target.hasAttribute('data-runtime-channel') &&
      !canvas.contains(target)
    )
      return;
    const spriteId = target.dataset.spriteId ?? '';
    if (!route.targets.has('') && !route.targets.has(spriteId)) return;
    const point = coordinates({ x: event.clientX, y: event.clientY });
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
    // Capture keeps the event addressed to its original owner. Readers see
    // the current hit, including an empty Stage or a release outside it.
    const observed = phase === 'cancel' ? undefined : phase === 'doubleClick' ? target : hover;
    return {
      kind: 'stage-pointer',
      phase,
      spriteId,
      ...(route.observePointer && {
        hitSpriteId: observed?.dataset.spriteId ?? '',
        inside: !!observed,
      }),
      pointerType: phase === 'doubleClick' && lastClickType ? lastClickType : typeOfPointer(event),
      button,
      x: stagePixel(point.x),
      y: stagePixel(point.y),
      shift: event.shiftKey,
      ctrl: event.ctrlKey,
      alt: event.altKey,
      meta: event.metaKey,
      ...(phase === 'leave' ||
      phase === 'cancel' ||
      phase === 'upOutside' ||
      (phase === 'drag' && hover !== target)
        ? undefined
        : stagePointerTextHit(target, event.clientX, event.clientY, route.fields)),
    };
  }

  function finishFieldRelease() {
    if (!fieldRelease) return;
    const { intent, timer } = fieldRelease;
    fieldRelease = undefined;
    view.clearTimeout(timer);
    const route = current().route;
    route?.editor?.commitNativeSelection(intent.spriteId);
    route?.send(intent);
  }

  function send(phase: Phase, target: HTMLElement, event: MouseEvent, button: Button = 'none') {
    finishFieldRelease();
    const intent = observation(phase, target, event, button);
    if (intent) current().route?.send(intent);
  }

  function surface(event: MouseEvent) {
    const target = doc.elementFromPoint(event.clientX, event.clientY);
    return canvas.contains(target) ? stagePointerSurface(target) : undefined;
  }

  function hit(event: MouseEvent) {
    const target = surface(event);
    return target === 'letterbox' ? undefined : target;
  }

  function checkWithin() {
    within = undefined;
    if (!last || !hover || !listens('within')) return;
    const target = hit(last);
    if (target !== hover) {
      changeHover(target, last);
      return;
    }
    send('within', hover, last, press?.button);
    within = view.setTimeout(checkWithin, withinMs);
  }

  function changeHover(target: HTMLElement | undefined, event: PointerEvent) {
    last = event;
    if (target === hover) return;
    view.clearTimeout(within);
    within = undefined;
    const previous = hover;
    hover = target;
    if (previous) send('leave', previous, event, press?.button);
    if (!hover) return;
    send('enter', hover, event, press?.button);
    if (listens('within')) within = view.setTimeout(checkWithin, withinMs);
  }

  function flush() {
    view.clearTimeout(movement);
    movement = undefined;
    const event = pending;
    pending = undefined;
    if (!event) return;
    lastMove = view.performance.now();
    const target = surface(event);
    changeHover(target === 'letterbox' ? undefined : target, event);
    if (press) send('drag', press.target, event, press.button);
    else if (hover) send('move', hover, event);
    else if (target === 'letterbox' && current().route?.observePointer) send('move', canvas, event);
  }

  function move(event: PointerEvent) {
    if (!event.isPrimary || (press && event.pointerId !== press.pointerId)) return;
    if (
      press?.origin &&
      Math.hypot(event.clientX - press.origin.x, event.clientY - press.origin.y) >= 3
    )
      press.dragged = true;
    pending = event;
    const remaining = (press ? dragMs : moveMs) - (view.performance.now() - lastMove);
    if (remaining <= 0) flush();
    else if (movement === undefined) movement = view.setTimeout(flush, remaining);
  }

  function over(event: PointerEvent) {
    if (!event.isPrimary || press) return;
    const target = hit(event);
    if (target === hover) return;
    // A previous sample must not re-enter the old sprite after this crossing.
    pending = undefined;
    changeHover(target, event);
  }

  function leave(event: PointerEvent) {
    if (!event.isPrimary || press) return;
    flush();
    changeHover(undefined, event);
  }

  function down(event: PointerEvent) {
    if (!event.isPrimary || press || buttonOf(event) === 'none') return;
    suppressClick = undefined;
    const target = hit(event);
    if (!target) return;
    const field = target.hasAttribute('data-stage-field-pointer');
    if (
      !field &&
      event.target instanceof Element &&
      event.target.closest('textarea, [data-stage-text-field], [contenteditable="true"]')
    )
      return;
    flush();
    changeHover(target, event);
    lastMove = -Infinity;
    // Keep a real activation button as capture owner so an ordinary click still
    // reaches it. For passive artwork use the stable canvas even if the script
    // hides, replaces or moves the sprite during the gesture.
    const action =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>('button[data-stage-activation]')
        : null;
    // Native editors own focus, selection, touch scrolling and implicit capture.
    // Only observe their gestures, including a release elsewhere in the document.
    const owner = field ? undefined : (action ?? canvas);
    owner?.setPointerCapture(event.pointerId);
    const button = buttonOf(event);
    // Freeze the original Stage coordinates before a preview can move the camera.
    press = {
      pointerId: event.pointerId,
      target,
      owner,
      button,
      interrupted: observation('cancel', target, event, button),
      ...(owner &&
        button === 'primary' &&
        current().route?.moveable?.has(target.dataset.spriteId ?? '') && {
          origin: { x: event.clientX, y: event.clientY },
        }),
    };
    send('down', target, event, press.button);
  }

  function release() {
    const active = press;
    press = undefined;
    if (active?.owner?.hasPointerCapture(active.pointerId))
      active.owner.releasePointerCapture(active.pointerId);
  }

  function up(event: PointerEvent) {
    if (!press || event.pointerId !== press.pointerId) return;
    flush();
    changeHover(hit(event), event);
    const inside = hover === press.target;
    if (inside && !press.owner && current().route?.editor && event.pointerType === 'mouse') {
      // A click inside an existing native selection collapses it after click,
      // later than pointerup. Measure now but let that caret change reach the
      // worker first. Flush before the next gesture, even on a double click.
      const intent = observation('up', press.target, event, press.button);
      if (intent)
        fieldRelease = {
          intent,
          interrupted: press.interrupted,
          timer: view.setTimeout(finishFieldRelease, 0),
        };
    } else {
      if (!press.owner)
        current().route?.editor?.commitNativeSelection(press.target.dataset.spriteId!);
      send(inside ? 'up' : 'upOutside', press.target, event, press.button);
    }
    lastClickType = typeOfPointer(event);
    if (
      !inside ||
      press.dragged ||
      (press.origin &&
        Math.hypot(event.clientX - press.origin.x, event.clientY - press.origin.y) >= 3)
    )
      suppressClick = press.owner;
    release();
    if (event.pointerType === 'touch') changeHover(undefined, event);
  }

  function cancel(event?: PointerEvent) {
    if (event && (!press || event.pointerId !== press.pointerId)) return;
    flush();
    if (last) {
      if (press) send('cancel', press.target, last, press.button);
      changeHover(undefined, last);
    }
    release();
    last = undefined;
  }

  function click(event: MouseEvent) {
    if (event.detail === 0 || !suppressClick || !(event.target instanceof Node)) return;
    if (suppressClick.contains(event.target)) {
      event.preventDefault();
      event.stopPropagation();
    }
    suppressClick = undefined;
  }

  function doubleClick(event: MouseEvent) {
    const target = hit(event);
    if (target) send('doubleClick', target, event, buttonOf(event));
  }

  function context(event: MouseEvent) {
    if (
      event.target instanceof Element &&
      !event.target.closest('[data-stage-text-field]') &&
      stagePointerHit(event.target)
    )
      event.preventDefault();
  }

  function outsideFieldGesture(listener: (event: PointerEvent) => void) {
    return (event: PointerEvent) => {
      if (press && !press.owner && !event.composedPath().includes(canvas)) listener(event);
    };
  }

  const signal = new AbortController();
  const options = { capture: true, signal: signal.signal };
  const passive = { ...options, passive: true };
  canvas.addEventListener('pointerover', over, passive);
  canvas.addEventListener('pointermove', move, passive);
  canvas.addEventListener('pointerleave', leave, { signal: signal.signal });
  canvas.addEventListener('pointerdown', down, passive);
  canvas.addEventListener('pointerup', up, passive);
  canvas.addEventListener('pointercancel', cancel, passive);
  canvas.addEventListener('contextmenu', context, options);
  canvas.addEventListener('click', click, options);
  canvas.addEventListener('dblclick', doubleClick, options);
  doc.addEventListener('pointermove', outsideFieldGesture(move), passive);
  doc.addEventListener('pointerup', outsideFieldGesture(up), passive);
  doc.addEventListener('pointercancel', outsideFieldGesture(cancel), passive);
  doc.addEventListener('lostpointercapture', cancel, options);
  doc.addEventListener('keydown', finishFieldRelease, options);
  view.addEventListener('blur', () => cancel(), { signal: signal.signal });
  return () => {
    signal.abort();
    view.clearTimeout(within);
    view.clearTimeout(movement);
    view.clearTimeout(fieldRelease?.timer);
    const interrupted = press?.interrupted ?? fieldRelease?.interrupted;
    release();
    return interrupted;
  };
}

export function useStagePointers(
  canvas: RefObject<HTMLElement | null>,
  route: StagePointerRoute | undefined,
  coordinates: StudioStageCoordinates,
) {
  const latest = useRef({ route, coordinates });
  const session = route?.session;
  const interrupted = useRef<{
    session: StagePointerRoute['session'];
    intent: StudioStagePointerIntent;
  }>(undefined);
  useLayoutEffect(() => {
    latest.current = { route, coordinates };
  });
  useLayoutEffect(() => {
    if (session === undefined || !canvas.current) return;
    // Paused and preview runs reject input. Resume the same run with a single
    // cancellation before accepting new gestures, never across reset or disposal.
    const pending = interrupted.current;
    interrupted.current = undefined;
    if (pending?.session === session) latest.current.route?.send(pending.intent);
    const stop = observePointers(canvas.current, () => latest.current);
    return () => {
      const intent = stop();
      if (intent) interrupted.current = { session, intent };
    };
  }, [canvas, session]);
}
