import type { BehaviorStudioEvent, StudioPointerData } from './language';
import {
  BEHAVIOR_LIMITS,
  studioPointerButtons,
  type studioInputReaders,
} from './language-contract';

/** Stage observations, never a polling channel into the host desktop. Times
 * are absolute run ticks. A handler computes elapsed time at its own tick. */
export interface StudioInputState {
  x: number;
  y: number;
  inside: boolean;
  button: StudioPointerData['button'];
  spriteId: string;
  castId: string;
  charIndex?: number;
  wordIndex?: number;
  lineIndex?: number;
  clickX: number;
  clickY: number;
  clickSpriteId: string;
  clickCastId: string;
  clickTick: number;
  rollTick: number;
  keyTick: number;
}

export function initialStudioInputState(): StudioInputState {
  return {
    x: 0,
    y: 0,
    inside: false,
    button: 'none',
    spriteId: '',
    castId: '',
    clickX: 0,
    clickY: 0,
    clickSpriteId: '',
    clickCastId: '',
    clickTick: 0,
    rollTick: 0,
    keyTick: 0,
  };
}

const textIndices = ['charIndex', 'wordIndex', 'lineIndex'] as const;
type TextIndices = Pick<StudioPointerData, (typeof textIndices)[number]>;
const inputFields = Object.keys(initialStudioInputState());
const textHitFields = [...inputFields, ...textIndices];

function hasTextHit(data: TextIndices) {
  return textIndices.every((key) => {
    const n = data[key];
    return (
      typeof n === 'number' &&
      Number.isInteger(n) &&
      n > 0 &&
      n <= BEHAVIOR_LIMITS.studioPointerCoordinate
    );
  });
}

export function isStudioInputState(value: unknown, tick: number): value is StudioInputState {
  if (!value || typeof value !== 'object') return false;
  const textHit = Object.hasOwn(value, 'charIndex');
  const fields = textHit ? textHitFields : inputFields;
  if (
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
    Reflect.ownKeys(value).length !== fields.length ||
    !fields.every((key) => {
      const field = Object.getOwnPropertyDescriptor(value, key);
      return field?.enumerable && 'value' in field;
    })
  )
    return false;
  const state = value as StudioInputState;
  return (
    typeof state.inside === 'boolean' &&
    studioPointerButtons.includes(state.button) &&
    [state.x, state.y, state.clickX, state.clickY].every(
      (n) => Number.isInteger(n) && Math.abs(n) <= BEHAVIOR_LIMITS.studioPointerCoordinate,
    ) &&
    [state.clickTick, state.rollTick, state.keyTick].every(
      (n) => Number.isSafeInteger(n) && n >= 0 && n <= tick,
    ) &&
    [state.spriteId, state.castId, state.clickSpriteId, state.clickCastId].every(
      (id) => typeof id === 'string' && id.length <= 200 && (id === '' || !!id.trim()),
    ) &&
    (state.inside || !state.spriteId) &&
    (!textHit || (!!state.spriteId && hasTextHit(state))) &&
    !!state.spriteId === !!state.castId &&
    !!state.clickSpriteId === !!state.clickCastId
  );
}

export type StudioPointerHit = { hitSpriteId?: string; inside?: boolean };

/** A captured press still delivers to the owner after crossing a sprite edge.
 * Hit identity is sampled separately and the worker resolves the Cast member. */
export function sampleStudioPointer(
  previous: StudioInputState,
  input: Pick<StudioPointerData, 'phase' | 'button' | 'x' | 'y'> &
    TextIndices &
    StudioPointerHit & { spriteId: string },
  tick: number,
  castId: string,
): StudioInputState {
  const { phase, x, y } = input;
  const down = phase === 'down';
  const release = phase === 'up' || phase === 'upOutside' || phase === 'cancel';
  const inside =
    phase !== 'cancel' && (input.inside ?? (phase !== 'leave' && phase !== 'upOutside'));
  const spriteId = inside && castId ? (input.hitSpriteId ?? input.spriteId) : '';
  const moved =
    phase === 'move' ||
    phase === 'drag' ||
    ((phase === 'enter' || phase === 'leave') && (previous.x !== x || previous.y !== y));
  const next: StudioInputState = {
    ...previous,
    x,
    y,
    inside,
    spriteId,
    castId: spriteId ? castId : '',
    button: release ? 'none' : down || phase === 'drag' ? input.button : previous.button,
    ...(down && {
      clickX: x,
      clickY: y,
      clickSpriteId: spriteId,
      clickCastId: spriteId ? castId : '',
      clickTick: tick,
    }),
    ...(moved && { rollTick: tick }),
  };
  if (
    spriteId &&
    spriteId === input.spriteId &&
    phase !== 'leave' &&
    phase !== 'upOutside' &&
    hasTextHit(input)
  ) {
    for (const key of textIndices) next[key] = input[key];
  } else {
    for (const key of textIndices) delete next[key];
  }
  return next;
}

export function defaultStudioInputState(event: BehaviorStudioEvent): StudioInputState {
  const state = initialStudioInputState();
  if ('pointerType' in event) return sampleStudioPointer(state, event, event.tick, event.castId);
  if ('key' in event && event.phase === 'down' && !event.repeat) state.keyTick = event.tick;
  return state;
}

export function readStudioInput(
  state: StudioInputState,
  name: keyof typeof studioInputReaders,
  tick: number,
  timerStartTick = 0,
) {
  switch (name) {
    case 'mouseDown':
      return state.button !== 'none';
    case 'mouseUp':
      return state.button === 'none';
    case 'mouseButton':
      return state.button;
    case 'mouseInside':
      return state.inside;
    case 'mouseH':
      return state.x;
    case 'mouseV':
      return state.y;
    case 'mouseLoc':
      return { x: state.x, y: state.y };
    case 'mouseSprite':
      return state.spriteId;
    case 'mouseMember':
      return state.castId;
    case 'mouseChar':
      return state.charIndex ?? 0;
    case 'mouseWord':
      return state.wordIndex ?? 0;
    case 'mouseLine':
      return state.lineIndex ?? 0;
    case 'clickOn':
      return state.clickSpriteId;
    case 'clickMember':
      return state.clickCastId;
    case 'clickLoc':
      return { x: state.clickX, y: state.clickY };
    case 'lastClickTicks':
      return tick - Math.max(timerStartTick, state.clickTick);
    case 'lastRollTicks':
      return tick - Math.max(timerStartTick, state.rollTick);
    case 'lastKeyTicks':
      return tick - Math.max(timerStartTick, state.keyTick);
    case 'lastEventTicks':
      return tick - Math.max(timerStartTick, state.clickTick, state.rollTick, state.keyTick);
  }
}
