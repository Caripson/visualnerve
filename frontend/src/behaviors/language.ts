import {
  directorCommandModifier,
  directorKey,
  directorKeyCode,
  isDirectorKeyCode,
} from './director-keys';
import {
  BEHAVIOR_LIMITS,
  BEHAVIOR_PREVIEW_VERSION,
  BEHAVIOR_STUDIO_VERSION,
  STUDIO_CONTINUATION_LOCAL_BYTES,
  STUDIO_CUE_POINT_LIMIT,
  STUDIO_MEDIA_TRACK_LIMIT,
  isStudioTextCueText,
  STUDIO_FUNCTION_LIMITS,
  STUDIO_DEFAULT_FLOAT_PRECISION,
  STUDIO_MAX_FLOAT_PRECISION,
  STUDIO_OUTPUT_LIMITS,
  STUDIO_FIELD_LIMIT,
  STUDIO_FIELD_SCROLL_LIMIT,
  STUDIO_BITMAP_SIDE_LIMIT,
  STUDIO_PLACEMENT_LIMIT,
  STUDIO_SCORE_CHANNEL_LIMIT,
  STUDIO_SPRITE_HIGHLIGHT_MAX_TICKS,
  behaviorLanguageContract,
  studioBehaviorLanguageContract,
  studioBitmapReaders,
  studioVectorReaders,
  studioGeometryReaders,
  isStudioSpriteHitReader,
  studioClockModifiers,
  studioClockProperties,
  studioKeyboardProperties,
  studioKeyPressedSignatures,
  studioDateParts,
  studioMathProperties,
  studioTraceProperties,
  studioVariableCommands,
  STUDIO_DEFAULT_TRACE_SETTINGS,
  type StudioTraceSettings,
  isStudioTraceSettings,
  studioTextConstants,
  studioBooleanConstants,
  studioNumericSuffixes,
  studioListReaders,
  studioPropertyReaders,
  studioPropertyCommands,
  studioTextChunks,
  studioStateReaders,
  studioMediaReaders,
  studioMediaTrackReaders,
  studioPanoramaReaders,
  isStudioPanoramaEvent,
  type StudioPanoramaEventKind,
  isStudioCastCueReader,
  isStudioCuePointName,
  studioInputReaders,
  studioTimerReaders,
  studioFieldReaders,
  studioFieldLayoutReaders,
  studioTextPointReaders,
  studioMouseSelections,
  type StudioMouseChunk,
  isStudioItemDelimiter,
  isStudioFieldText,
  studioAliasForEvent,
  studioClassicKeyPhase,
  studioScopedKeyEvent,
  isStudioBehaviorScope,
  studioEventForAlias,
  studioKeyPhases,
  isStudioKeyEvent,
  type StudioKeyEventKind,
  studioMessageReaders,
  studioTimeoutActivities,
  studioTimeoutProperties,
  studioPointerButtons,
  studioPrimarySlots,
  studioSetTargets,
  type StudioPrimarySlot,
  studioPointerPhases,
  studioPointerTypes,
  isStudioPointerEvent,
  type StudioPointerEventKind,
  type StudioPointerPhase,
  type BehaviorActionKind,
  type BehaviorComparison,
  type BehaviorContext,
  type BehaviorLanguageContract,
  type BehaviorLanguageEventKind,
  type BehaviorParameterType,
  type BehaviorStudioScope,
  isStudioMessageEvent,
  type StudioMessageEventKind,
  isStudioMediaEvent,
  type StudioCueEventKind,
  type StudioMediaEventKind,
  type StudioPositionEventKind,
} from './language-contract';
import {
  studioWatchLength,
  type BehaviorDebugFrame,
  type BehaviorDebugHook,
  type DebugVariable,
} from './debug-types';
import {
  changedTimer,
  isNamedTimerAction,
  readTimer,
  type StudioTimerSnapshot,
} from './timer-objects';
import {
  defaultStudioInputState,
  isStudioInputState,
  readStudioInput,
  type StudioInputState,
} from './input-state';
export {
  defaultStudioInputState,
  initialStudioInputState,
  isStudioInputState,
  type StudioInputState,
} from './input-state';
import {
  fieldLayoutMetric,
  layoutMatchesField,
  isFieldPixelOffset,
  isStudioFieldLayout,
  type StudioFieldLayout,
} from './field-layout';
import {
  type TextPointReader,
  characterLocation,
  textPointValue,
  validTextQuad,
} from './text-points';
import {
  mouseFieldRange,
  readSelectionStyle,
  replaceFieldRange,
  selectionAttributes,
} from './field-text';
import { formattedSelection } from './text-fragment';
import { studioTextFromHtml, studioTextToHtml } from './text-html';
import { studioTextFromRtf, studioTextToRtf } from './text-rtf';
import {
  isStudioTextOffset as isStudioFieldOffset,
  isStudioTextRuns,
  isStudioRunStyle,
  type StudioRunStyle,
  type StudioTextRun,
} from './text-runs';
import {
  behaviorLineBreak,
  scanBehaviorLine,
  splitStudioNumericSuffixes,
  startsChunkIndex,
} from './source-lexer';
import {
  countChunks,
  planChunkEdit,
  putChunk,
  readChunk,
  textOffset,
  type ChunkRange,
  type TextChunk,
} from './text-chunks';
import type { StudioScriptKind, StudioScriptSource } from './studio-scripts';
import { validLingoValue } from './lingo-lists';
import {
  dateOperation,
  dateOperationType,
  compareStudioDates,
  setDatePart,
  validStudioDate,
  type StudioDate,
} from './date-values';
import {
  geometryOperation,
  geometryOperationType,
  isCollectionType,
  isLingoListType,
  makeLingoList,
  lingoListValue,
  LINGO_LIST_DEPTH,
  readLingoList,
  editLingoList,
  validLingoList,
  type LingoList,
  isGeometryType,
  isStudioListCommand,
  runStudioListCommand,
  studioListCommandArgs,
  studioListItems,
  validStudioSymbol,
  type StudioListCommand,
  runStudioBuiltin,
  STUDIO_COLLECTION_LIMIT,
  sameGeometry,
  studioReservedBuiltinNames,
  studioBuiltinType,
  studioBuiltinNames,
  studioBuiltinSignatures,
  studioValueText,
  studioValueTypes,
  validCollection,
  validGeometry,
  type CollectionType,
  type GeometryType,
  type StudioPoint,
  type StudioRect,
  type StudioValue,
  type StudioValueType,
} from './studio-values';
import { SeededRandom } from '../simulation/random';
import {
  defaultStudioTimeoutState,
  isStudioTimeoutState,
  isTimeoutValue,
  timeoutFromMilliseconds,
  timeoutLimit,
  type StudioTimeoutState,
  type TimeoutProperty,
} from './timeout-state';
import type { StudioClockFormat, StudioClockReader } from '../studio/clock';
import { studioScoreTicksPerSecond } from '../studio/score-tempo';
import type { StudioPhysicsCommand } from '../studio/physics-definition';

export {
  BEHAVIOR_DEVELOPMENT_VERSION,
  BEHAVIOR_LIMITS,
  BEHAVIOR_PREVIEW_VERSION,
  BEHAVIOR_STUDIO_VERSION,
  BEHAVIOR_WORKFLOW_VERSION,
  isStudioFieldText,
  isStudioItemDelimiter,
} from './language-contract';
export type { BehaviorContext, BehaviorParameterType } from './language-contract';
export type BehaviorValue = string | number | boolean;
export type BehaviorBindings = Readonly<Record<string, BehaviorValue>>;

export interface BehaviorLocation {
  line: number;
  column: number;
}

export interface BehaviorOutput extends BehaviorLocation {
  text: string;
  /** No category denotes a put value, as in earlier trial responses. */
  category?: 'statement' | 'load';
  logFile?: string;
  functionName?: string;
  sourceId?: string;
}

export interface BehaviorDiagnostic extends BehaviorLocation {
  code: 'version' | 'syntax' | 'type' | 'context' | 'binding' | 'limit';
  message: string;
}

export interface BehaviorParameter extends BehaviorLocation {
  name: string;
  type: BehaviorParameterType;
  defaultValue?: BehaviorValue;
}

export interface BehaviorProperty extends BehaviorLocation {
  name: string;
  type: StudioValueType;
  initialValue: StudioValue;
}

export type BehaviorInstanceState = Readonly<Record<string, StudioValue>>;

export type BehaviorEditorEvent = {
  kind: 'connectionAdded';
  edgeId: string;
  source: string;
  target: string;
};
export type BehaviorSimulationEvent =
  | { kind: 'queueChanged'; nodeId: string; previous: number; current: number }
  | { kind: 'message'; name: string; source: string; target: string };
type StudioEventPosition = {
  sceneId: string;
  frame: number;
  tick: number;
  arrivalOrdinal: number;
};
type StudioSpritePosition = StudioEventPosition & {
  spriteId: string;
  spanId: string;
  bodyId?: string;
};
type StudioContactPosition = StudioSpritePosition & {
  bodyId: string;
  colliderId: string;
  otherBodyId: string;
  otherColliderId: string;
};
export type StudioSpriteActivationInput = 'pointer' | 'touch' | 'keyboard' | 'api';
// Preserve the script type even when a decimal serializes as an integer.
export type StudioMessagePayload =
  | { type: 'number' | 'decimal'; value: number }
  | { type: 'text'; value: string }
  | { type: 'boolean'; value: boolean };

export function isStudioMessagePayload(input: unknown): input is StudioMessagePayload {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    !Object.hasOwn(input, 'type') ||
    !Object.hasOwn(input, 'value') ||
    Object.keys(input).length !== 2
  )
    return false;
  const { type, value } = input as Record<string, unknown>;
  switch (type) {
    case 'number':
      return Number.isSafeInteger(value);
    case 'decimal':
      return Number.isFinite(value);
    case 'text':
      return typeof value === 'string' && value.length <= BEHAVIOR_LIMITS.sourceLength;
    case 'boolean':
      return typeof value === 'boolean';
    default:
      return false;
  }
}

// A single value uses the original payload field. Never send both fields.
export function isStudioMessageArguments(value: unknown): value is StudioMessagePayload[] {
  if (
    !Array.isArray(value) ||
    value.length < 2 ||
    value.length > BEHAVIOR_LIMITS.spriteMessageArguments
  )
    return false;
  let length = 0;
  for (const entry of value) {
    if (!isStudioMessagePayload(entry)) return false;
    if (entry.type === 'text') length += entry.value.length;
  }
  return length <= BEHAVIOR_LIMITS.sourceLength;
}

const studioId = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

export function isStudioSpriteId(value: unknown): value is string {
  return typeof value === 'string' && studioId.test(value);
}

export function isStudioMessageListenerList(value: unknown): value is string[] {
  if (!Array.isArray(value) || value.length > BEHAVIOR_LIMITS.spriteMessageListeners) return false;
  for (const entry of value) if (!isStudioSpriteId(entry)) return false;
  return new Set(value).size === value.length;
}

export interface StudioPointerData {
  phase: StudioPointerPhase;
  pointerType: (typeof studioPointerTypes)[number];
  button: (typeof studioPointerButtons)[number];
  x: number;
  y: number;
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
  meta: boolean;
  /** A glyph hit has three one-based indices. A miss has none or three zeros. */
  charIndex?: number;
  wordIndex?: number;
  lineIndex?: number;
}

/** Ordered because within(first, second) tests the first sprite against the second. */
export type StudioSpriteHit = {
  firstId: string;
  secondId: string;
  intersects: boolean;
  within: boolean;
  matte: boolean;
};

const spriteHitFields = ['firstId', 'secondId', 'intersects', 'within', 'matte'] as const;
export function isStudioSpriteHit(value: unknown): value is StudioSpriteHit {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Reflect.ownKeys(value).length !== spriteHitFields.length
  )
    return false;
  return spriteHitFields.every((name) => {
    const field = Object.getOwnPropertyDescriptor(value, name);
    if (!field?.enumerable) return false;
    return name === 'firstId' || name === 'secondId'
      ? isStudioSpriteId(field.value)
      : typeof field.value === 'boolean';
  });
}

export interface StudioSpriteGeometry {
  /** Zero or omitted for authored sprites, one-based for runtime placements. */
  channel?: number;
  /** Effective drag permission at handler entry. */
  moveable?: boolean;
  /** UUID of the sprite constraining the registration point, when present. */
  constraintId?: string;
  x: number;
  y: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export function isStudioSpriteGeometry(value: unknown): value is StudioSpriteGeometry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const data = value as StudioSpriteGeometry;
  return (
    (!Object.hasOwn(data, 'moveable') || typeof data.moveable === 'boolean') &&
    (!Object.hasOwn(data, 'constraintId') || isStudioSpriteId(data.constraintId)) &&
    (!Object.hasOwn(data, 'channel') ||
      (typeof data.channel === 'number' &&
        Number.isInteger(data.channel) &&
        data.channel >= 0 &&
        data.channel <= STUDIO_PLACEMENT_LIMIT)) &&
    (['x', 'y', 'left', 'right', 'top', 'bottom'] as const).every(
      (key) =>
        Object.hasOwn(data, key) &&
        Number.isSafeInteger(data[key]) &&
        Math.abs(data[key]) <= BEHAVIOR_LIMITS.studioPointerCoordinate,
    ) &&
    data.left <= data.right &&
    data.top <= data.bottom
  );
}

export function isStudioPointerData(value: unknown): value is StudioPointerData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const data = value as Record<string, unknown>;
  const limit = BEHAVIOR_LIMITS.studioPointerCoordinate;
  const indices = [data.charIndex, data.wordIndex, data.lineIndex];
  return (
    studioPointerPhases.some((phase) => phase === data.phase) &&
    studioPointerTypes.some((type) => type === data.pointerType) &&
    studioPointerButtons.some((button) => button === data.button) &&
    [data.x, data.y].every(
      (n) => typeof n === 'number' && Number.isInteger(n) && Math.abs(n) <= limit,
    ) &&
    [data.shift, data.ctrl, data.alt, data.meta].every((key) => typeof key === 'boolean') &&
    (indices.every((n) => n === undefined) ||
      indices.every((n) => n === 0) ||
      indices.every((n) => typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= limit))
  );
}

type StudioPointerEvent = Required<StudioPointerData & StudioSpritePosition> & {
  castId: string;
} & {
    [K in StudioPointerEventKind]: { kind: K } & (K extends 'primaryPointer'
      ? { handler?: string }
      : {});
  }[StudioPointerEventKind];

export interface StudioKeyData {
  phase: (typeof studioKeyPhases)[number];
  key: string;
  code: string;
  repeat: boolean;
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
  meta: boolean;
}

export interface StudioKeyboardState {
  /** The originating keyboard convention when a handler uses the command key. */
  commandModifier?: 'ctrl' | 'meta';
  heldCodes: string[];
  /** Layout values in heldCodes order. Omitted when lastKey covers the entire set. */
  heldKeys?: string[];
  lastKey: string;
  lastCode: string;
}

export interface StudioFieldValue {
  /** Stage CSS pixels at handler entry, scoped to this placement. */
  scrollTop?: number;
  scrollRevision?: number;
  scrollMeasured?: boolean;
  /** Measured visual lines for an explicit or captured trial. */
  layout?: StudioFieldLayout;
  /** Four projected Stage corners for captured or explicit point trials. */
  stageQuad?: number[];
  spriteId: string;
  editable?: boolean;
  style?: StudioRunStyle;
  runs?: readonly StudioTextRun[];
  text: string;
  start: number;
  end: number;
}

export interface StudioFieldState {
  focus: string;
  values: readonly StudioFieldValue[];
}

/** The selection is half-open and uses UTF-16 offsets, as in a textarea. */
export { isStudioFieldOffset };

function isFieldId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= BEHAVIOR_LIMITS.sourceLength &&
    !!value.trim() &&
    value !== 'score' &&
    value !== 'disabled' &&
    !/\p{Cc}/u.test(value)
  );
}

function isFieldFocus(value: unknown): value is string {
  return value === 'score' || value === 'disabled' || isFieldId(value);
}

export function isStudioFieldValue(value: unknown): value is StudioFieldValue {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const field = value as StudioFieldValue;
  return (
    Object.keys(field).every((key) =>
      [
        'spriteId',
        'text',
        'start',
        'end',
        'editable',
        'style',
        'runs',
        'scrollTop',
        'scrollRevision',
        'scrollMeasured',
        'layout',
        'stageQuad',
      ].includes(key),
    ) &&
    ['spriteId', 'text', 'start', 'end'].every((key) => Object.hasOwn(field, key)) &&
    isFieldId(field.spriteId) &&
    isStudioFieldText(field.text) &&
    (!Object.hasOwn(field, 'scrollTop') || isFieldPixelOffset(field.scrollTop)) &&
    (!Object.hasOwn(field, 'scrollRevision') ||
      (typeof field.scrollRevision === 'number' &&
        Number.isSafeInteger(field.scrollRevision) &&
        field.scrollRevision >= 0)) &&
    (!Object.hasOwn(field, 'scrollMeasured') || typeof field.scrollMeasured === 'boolean') &&
    (!Object.hasOwn(field, 'layout') ||
      (isStudioFieldLayout(field.layout) &&
        layoutMatchesField(field.layout, field.text) &&
        field.scrollMeasured !== false &&
        (field.scrollTop ?? 0) <= field.layout.maxTop)) &&
    (!Object.hasOwn(field, 'stageQuad') || validTextQuad(field.stageQuad)) &&
    (!Object.hasOwn(field, 'editable') || typeof field.editable === 'boolean') &&
    (!Object.hasOwn(field, 'style') || isStudioRunStyle(field.style)) &&
    (!Object.hasOwn(field, 'runs') || isStudioTextRuns(field.text, field.runs)) &&
    isStudioFieldOffset(field.text, field.start) &&
    isStudioFieldOffset(field.text, field.end) &&
    field.start <= field.end
  );
}

/** A captured trial may include only fields actually read, even when another has focus. */
export function isStudioFieldState(value: unknown): value is StudioFieldState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const state = value as StudioFieldState;
  if (
    Object.keys(state).length !== 2 ||
    !Object.hasOwn(state, 'focus') ||
    !Object.hasOwn(state, 'values') ||
    !isFieldFocus(state.focus) ||
    !Array.isArray(state.values) ||
    state.values.length > STUDIO_FIELD_LIMIT
  )
    return false;
  const seen = new Set<string>();
  for (const field of state.values) {
    if (!isStudioFieldValue(field) || seen.has(field.spriteId)) return false;
    seen.add(field.spriteId);
  }
  return true;
}

// key follows the layout, code identifies the physical location independently.
const sharedKeyNames = new Set(
  `Enter Escape Tab Backspace CapsLock ContextMenu Delete Insert Home End PageUp PageDown
  ArrowLeft ArrowRight ArrowUp ArrowDown Help PrintScreen ScrollLock Pause NumLock Fn FnLock
  Convert NonConvert KanaMode Hiragana Katakana
  AudioVolumeMute AudioVolumeDown AudioVolumeUp MediaPlayPause MediaStop MediaTrackNext MediaTrackPrevious
  BrowserBack BrowserForward BrowserRefresh BrowserStop BrowserSearch BrowserFavorites BrowserHome
  LaunchMail Power WakeUp Again Copy Cut Find Open Paste Select Undo`.split(/\s+/),
);
const keyCodes = new Set(
  `Backquote Backslash BracketLeft BracketRight Comma Equal IntlBackslash IntlRo IntlYen
  Minus Period Quote Semicolon Slash Space AltLeft AltRight ControlLeft ControlRight
  MetaLeft MetaRight ShiftLeft ShiftRight NumpadAdd NumpadSubtract NumpadMultiply NumpadDivide
  NumpadEnter NumpadComma NumpadDecimal NumpadEqual NumpadParenLeft NumpadParenRight
  NumpadBackspace NumpadClear NumpadClearEntry NumpadHash NumpadStar LaunchApp1 LaunchApp2
  NumpadMemoryAdd NumpadMemoryClear NumpadMemoryRecall NumpadMemoryStore NumpadMemorySubtract Sleep`.split(
    /\s+/,
  ),
);
const keyValues = new Set(
  `Alt AltGraph Control Meta Shift Super Hyper Symbol SymbolLock Dead Compose Clear Cancel
  Accept Execute Redo ZoomIn ZoomOut Eject Standby PowerOff LaunchApplication1 LaunchApplication2
  HangulMode HanjaMode JunjaMode Eisu Hankaku HiraganaKatakana KanjiMode Romaji Zenkaku ZenkakuHankaku
  Alphanumeric CodeInput FinalMode GroupFirst GroupLast GroupNext GroupPrevious ModeChange
  AllCandidates NextCandidate PreviousCandidate SingleCandidate`.split(/\s+/),
);

function sharedKeyName(value: string) {
  return sharedKeyNames.has(value) || /^F(?:[1-9]|1\d|2[0-4])$/.test(value);
}
export function isStudioKeyCode(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 32 &&
    (sharedKeyName(value) ||
      keyCodes.has(value) ||
      /^(?:Key[A-Z]|Digit\d|Numpad\d|Lang[1-5])$/.test(value))
  );
}
export function isStudioKeyValue(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 32 &&
    (/^[^\p{C}\p{Zl}\p{Zp}]$/u.test(value) || sharedKeyName(value) || keyValues.has(value))
  );
}

export function isStudioKeyData(value: unknown): value is StudioKeyData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const data = value as Record<string, unknown>;
  const flags = [data.repeat, data.shift, data.ctrl, data.alt, data.meta];
  if (data.phase === 'cancel')
    return data.key === '' && data.code === '' && flags.every((flag) => flag === false);
  return (
    (data.phase === 'down' || (data.phase === 'up' && data.repeat === false)) &&
    flags.every((flag) => typeof flag === 'boolean') &&
    isStudioKeyValue(data.key) &&
    isStudioKeyCode(data.code)
  );
}

export function isStudioKeyboardState(value: unknown): value is StudioKeyboardState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { heldCodes, heldKeys, lastKey, lastCode, commandModifier } = value as Record<
    string,
    unknown
  >;
  const hasModifier = Object.hasOwn(value, 'commandModifier');
  const hasKeys = Object.hasOwn(value, 'heldKeys');
  if (
    !Array.isArray(heldCodes) ||
    heldCodes.length > BEHAVIOR_LIMITS.studioHeldKeys ||
    (hasModifier
      ? commandModifier !== 'ctrl' && commandModifier !== 'meta'
      : commandModifier !== undefined) ||
    Object.keys(value).length !== 3 + Number(hasKeys) + Number(hasModifier) ||
    !['heldCodes', 'lastKey', 'lastCode'].every((key) => Object.hasOwn(value, key))
  )
    return false;
  for (const code of heldCodes) if (!isStudioKeyCode(code)) return false;
  if (hasKeys) {
    if (!Array.isArray(heldKeys) || heldKeys.length !== heldCodes.length) return false;
    for (const [i, key] of heldKeys.entries())
      if (!isStudioKeyValue(key) || (heldCodes[i] === lastCode && key !== lastKey)) return false;
  } else if (heldKeys !== undefined) return false;
  return (
    new Set(heldCodes).size === heldCodes.length &&
    ((lastKey === '' && lastCode === '') ||
      (isStudioKeyValue(lastKey) && isStudioKeyCode(lastCode)))
  );
}

function checkKeyQuery(value: unknown, where: BehaviorLocation): asserts value is string | number {
  if (
    !isStudioKeyCode(value) &&
    !isDirectorKeyCode(value) &&
    !(typeof value === 'string' && /^(?:[^\p{C}\p{Zl}\p{Zp}]|[\x01-\x1f\x7f])$/u.test(value))
  )
    fail(
      'type',
      where,
      'Expected one character, a physical code like "KeyA" or a Director key code like 0.',
    );
}

function keyHeld(state: StudioKeyboardState | undefined, query: string | number) {
  if (!state) return false;
  if (typeof query === 'number')
    return state.heldCodes.some((code) => directorKeyCode(code) === query);
  if (isStudioKeyCode(query)) return state.heldCodes.includes(query);
  // A legacy trial may only know the character for its last code. Never infer a
  // character from a US keyboard position on a different layout.
  const fold = (text: string) => (/^[A-Z]$/.test(text) ? text.toLowerCase() : text);
  return state.heldCodes.some((code, index) => {
    const key = state.heldKeys?.[index] ?? (state.lastCode === code ? state.lastKey : '');
    return key !== '' && fold(directorKey(key, code)) === fold(query);
  });
}

type StudioKeyEvent = StudioKeyData &
  Required<StudioSpritePosition> & {
    castId: string;
  } & {
    [K in StudioKeyEventKind]: { kind: K } & (K extends 'primaryKey' ? { handler?: string } : {});
  }[StudioKeyEventKind];

export type StudioPanoramaEvent = Required<StudioSpritePosition> & {
  castId: string;
  panoramaNode: number;
  targetNodeId: number;
  hotspotId: number;
  pan: number;
  tilt: number;
  fieldOfView: number;
} & { [K in StudioPanoramaEventKind]: { kind: K } }[StudioPanoramaEventKind];

export type StudioMediaEvent = Required<StudioSpritePosition> & {
  castId: string;
  mediaKind: 'audio' | 'video';
  channel: number;
  timeMs: number;
} & {
    [K in StudioMediaEventKind]: { kind: K } & (K extends StudioCueEventKind
      ? { cuePointNumber: number; cuePointName: string }
      : {});
  }[StudioMediaEventKind];

export type StudioTimeoutActivity = (typeof studioTimeoutActivities)[number];
type StudioClockEvent = StudioEventPosition & {
  periodMs: number;
  dueTick: number;
  iteration: number;
};
type StudioNamedTimerEvent = StudioClockEvent & {
  timerName: string;
  handler?: string;
  repeating: boolean;
  persistent: boolean;
  senderBindingId: string;
  senderSpriteId: string;
};

export type BehaviorStudioEvent =
  | StudioPointerEvent
  | StudioKeyEvent
  | StudioMediaEvent
  | StudioPanoramaEvent
  | (StudioNamedTimerEvent & { kind: 'timer'; instance?: string })
  | (StudioNamedTimerEvent & StudioSpritePosition & { kind: 'spriteTimer' })
  | (StudioClockEvent & { kind: 'timeOut'; activity: StudioTimeoutActivity; handler?: string })
  | (StudioEventPosition & { kind: StudioPositionEventKind; instance?: string })
  | (StudioSpritePosition & { kind: 'spriteEntered' | 'spriteStep' | 'spriteExited' })
  | (StudioSpritePosition & { kind: 'spriteActivated'; input: StudioSpriteActivationInput })
  | (StudioSpritePosition & {
      message: string;
      payload?: StudioMessagePayload;
      args?: StudioMessagePayload[];
      senderSpriteId: string;
      senderBindingId: string;
    } & (
        | { kind: 'spriteMessage' }
        | { kind: Exclude<StudioMessageEventKind, 'spriteMessage'>; castId: string }
      ))
  | (StudioContactPosition & {
      kind: 'spriteContact';
      contactId?: string;
      contactKind?: 'begin';
      normalImpulseMilliNs?: 0;
    })
  | (StudioContactPosition & {
      kind: 'spriteContactBegin' | 'spriteContactImpact' | 'spriteContactEnd';
      contactId: string;
      contactKind: 'begin' | 'impact' | 'end';
      normalImpulseMilliNs: number;
    });
export type BehaviorEvent =
  | BehaviorEditorEvent
  | BehaviorSimulationEvent
  | BehaviorStudioEvent
  | { kind: 'run' };

export type BehaviorEditorAction = BehaviorLocation &
  (
    | { kind: 'rename'; nodeId: string; title: string }
    | { kind: 'setStatus'; nodeId: string; status: string }
  );
export type BehaviorSimulationAction = BehaviorLocation &
  (
    | { kind: 'send'; nodeId: string; message: string; delaySeconds?: number }
    | { kind: 'openReserve'; nodeId: string; resourceId: string }
  );
type ScoreAuthoringAction<Text, Numeric> =
  | { kind: 'createScene'; name: Text; frameCount: Numeric }
  | {
      kind: 'placeNode';
      nodeId: Text;
      scene: Text;
      firstFrame: Numeric;
      durationFrames: Numeric;
      x: Numeric;
      y: Numeric;
      name: Text;
    }
  | { kind: 'keyframePosition'; name: Text; frame: Numeric; x: Numeric; y: Numeric };

export type BehaviorWorkflowAction = BehaviorLocation &
  (
    | { kind: 'setDiagram'; setting: string; enabled: boolean }
    | { kind: 'createNode'; nodeId: string; nodeType: string; title: string; x: number; y: number }
    | ScoreAuthoringAction<string, number>
    | { kind: 'connectNodes'; sourceId: string; targetId: string }
    | {
        kind: 'drawLine' | 'drawRectangle';
        from: [number, number];
        to: [number, number];
        color: string;
        width: number;
      }
    | { kind: 'exportVideo'; source: string }
  );
export type StudioTimerAction = BehaviorLocation &
  (
    | {
        kind: 'startTimer';
        name: string;
        periodMs: number;
        repeating: boolean;
        persistent: boolean;
        spriteId?: string;
        instance?: string;
        handler?: string;
      }
    | { kind: 'cancelTimer'; name: string }
    | { kind: 'setTimerPeriod'; name: string; periodMs: number }
    | { kind: 'setTimerHandler'; name: string; handler: string }
    | { kind: 'setTimeoutProperty'; property: TimeoutProperty; value: BehaviorValue }
    | { kind: 'setTimeout'; periodMs: number; activity: StudioTimeoutActivity }
    | { kind: 'cancelTimeout' }
  );
type DrawingStyle<N, T> = { name: T; x: N; y: N; width: N; color: T };
type DrawingShape<N, T> = DrawingStyle<N, T> & { height: N };
type DrawingLine<N, T> = DrawingStyle<N, T> & { x2: N; y2: N };

export type StudioDrawingAction = BehaviorLocation &
  (
    | ({ kind: 'drawRectangle' } & DrawingShape<number, string>)
    | ({ kind: 'drawEllipse' } & DrawingShape<number, string>)
    | ({ kind: 'drawLine' } & DrawingLine<number, string>)
    | { kind: 'eraseDrawing'; name: string }
  );
type BitmapWrite<N, T> = { bitmap: string } & (
  | { kind: 'createBitmap'; width: N; height: N }
  | {
      kind: 'paintBitmap';
      shape: 'rectangle' | 'ellipse';
      filled: boolean;
      x: N;
      y: N;
      width: N;
      height: N;
      color: T;
    }
  | { kind: 'setPixel'; x: N; y: N; color: T }
  | { kind: 'copyPixels'; source: string; x: N; y: N; mask?: string }
);
export type StudioBitmapAction = BehaviorLocation & BitmapWrite<number, string>;
type VectorWrite<N, P, B, T> = { vector: string } & (
  | { kind: 'createVector'; width: N; height: N }
  | { kind: 'copyVector'; source: string }
  | { kind: 'addVectorPath'; start: P; end: P }
  | { kind: 'addVectorPoint'; path: N; value: P }
  | { kind: 'deleteVectorPoint'; path: N; index: N }
  | { kind: 'setVectorPoint'; path: N; index: N; value: P }
  | { kind: 'setVectorHandle'; path: N; index: N; side: 'in' | 'out'; value: P }
  | { kind: 'setVectorClosed'; path: N; closed: B }
  | { kind: 'setVectorStroke'; color: T; width: N }
  | {
      kind: 'setVectorFill';
      fill:
        | { kind: 'none' }
        | { kind: 'solid'; color: T }
        | { kind: 'linear' | 'radial'; start: T; end: T; angle: N };
    }
);
export type StudioVectorAction = BehaviorLocation &
  VectorWrite<number, StudioPoint, boolean, string>;
type VectorStatement = VectorWrite<Expression, Expression, Expression, Expression>;
type StudioPlacement<N, B, T> = { channel: N } & (
  | { kind: 'placeSprite'; member: string; x: N; y: N; width: N; height: N }
  | { kind: 'placeBitmap'; bitmap: string; x: N; y: N; width: N; height: N }
  | { kind: 'placeVector'; vector: string; x: N; y: N; width: N; height: N }
  | { kind: 'removeSprite' }
  | { kind: 'setSpriteAngle'; angle: N }
  | { kind: 'setSpriteVisible'; visible: B }
  | { kind: 'setSpriteLayer'; layer: N }
  | { kind: 'setChannelDirectToStage'; enabled: B }
  | { kind: 'setSpriteText'; text: T }
);
export type StudioPlacementAction = BehaviorLocation & StudioPlacement<number, boolean, string>;
export type StudioBitmapOperation =
  | StudioBitmapAction
  | Extract<StudioPlacementAction, { kind: 'placeBitmap' }>
  | { kind: 'getPixel'; bitmap: string; x: number; y: number };
export type StudioVectorOperation =
  | StudioVectorAction
  | Extract<StudioPlacementAction, { kind: 'placeVector' }>
  | { kind: 'vectorPathCount'; vector: string }
  | { kind: 'vectorPointCount' | 'vectorClosed'; vector: string; path: number }
  | {
      kind: 'vectorPoint' | 'vectorInHandle' | 'vectorOutHandle';
      vector: string;
      path: number;
      index: number;
    };

type ScoreTransport =
  | { kind: 'holdScore' }
  | { kind: 'playScore' }
  | { kind: 'stepScoreForward' }
  | { kind: 'stepScoreBackward' };

type SoundRange<N> = { startTimeMs?: N; endTimeMs?: N };
type SoundCommand<N, B, Source = unknown> = { channel: N } & (
  | ({ kind: 'playSound'; member: string } & SoundRange<N> & Source)
  | ({ kind: 'queueSound'; member: string } & SoundRange<N> & Source)
  | { kind: 'pauseSound' }
  | { kind: 'resumeSound' }
  | { kind: 'stopSound' }
  | { kind: 'setSoundVolume'; volume: N }
  | { kind: 'setSoundPan'; pan: N }
  | { kind: 'fadeInSound'; durationMs: N }
  | { kind: 'fadeOutSound'; durationMs: N }
  | { kind: 'fadeSoundTo'; volume: N; durationMs: N }
  | { kind: 'setSoundLoop'; enabled: B }
  | { kind: 'setSoundMute'; enabled: B }
);
const panoramaProperties = {
  pan: 'setPan',
  tilt: 'setTilt',
  fieldOfView: 'setFieldOfView',
  panoramaNode: 'setPanoramaNode',
} as const;
type PanoramaSetter = (typeof panoramaProperties)[keyof typeof panoramaProperties];
type PanoramaCommand<N, B> =
  | { [K in PanoramaSetter]: { kind: K; value: N } }[PanoramaSetter]
  | { kind: 'enableHotspot'; hotspotId: N; enabled: B };
export type StudioPanoramaAction = BehaviorLocation &
  ((PanoramaCommand<number, boolean> & { spriteId: string }) | { kind: 'cancelNavigation' });
const panoramaSetters = new Set<string>(Object.values(panoramaProperties));
export function isStudioPanoramaAction<T extends { kind: string }>(
  action: T,
): action is Extract<T, { kind: StudioPanoramaAction['kind'] }> {
  return (
    action.kind === 'cancelNavigation' ||
    action.kind === 'enableHotspot' ||
    panoramaSetters.has(action.kind)
  );
}

type GifCommand<N> =
  | { kind: 'pauseGif' }
  | { kind: 'resumeGif' }
  | { kind: 'rewindGif' }
  | { kind: 'setGifFrame'; frame: N };

type ChannelGifCommand<N> = { channel: N } & (
  | { kind: 'pauseChannelGif' }
  | { kind: 'resumeChannelGif' }
  | { kind: 'rewindChannelGif' }
  | { kind: 'setChannelGifFrame'; frame: N }
);
export type StudioChannelGifAction = BehaviorLocation & ChannelGifCommand<number>;
export type StudioGifAction = BehaviorLocation & GifCommand<number> & { spriteId: string };

export type StudioMediaAction = BehaviorLocation &
  (
    | { kind: 'setTrackEnabled'; spriteId: string; track: number; enabled: boolean }
    | { kind: 'setMovieRate'; spriteId: string; rate: number }
    | { kind: 'setMovieTime'; spriteId: string; time: number }
    | { kind: 'setMovieStartTime'; spriteId: string; time: number }
    | { kind: 'setMovieStopTime'; spriteId: string; time: number }
    | SoundCommand<number, boolean>
  );

export type BehaviorStudioAction = BehaviorLocation &
  (
    | StudioTimerAction
    | StudioGifAction
    | StudioChannelGifAction
    | StudioPanoramaAction
    | StudioMediaAction
    | { kind: 'setDirectToStage'; member: string; enabled: boolean }
    | { kind: 'setSpriteDirectToStage'; spriteId: string; enabled: boolean }
    | { kind: 'setPrimaryScript'; slot: StudioPrimarySlot; handler: string }
    | { kind: 'flushInputEvents' }
    | StudioDrawingAction
    | StudioBitmapAction
    | StudioVectorAction
    | StudioPlacementAction
    | { kind: 'puppetSprite'; scoreChannel?: number; enabled: boolean }
    | { kind: 'setSpriteMoveable'; scoreChannel?: number; enabled: boolean }
    | { kind: 'setSpriteOpacity'; spriteId: string; percent: number }
    | { kind: 'setSpritePosition'; spriteId: string; x?: number; y?: number }
    | {
        kind: 'setSpriteRect';
        spriteId: string;
        left: number;
        top: number;
        right: number;
        bottom: number;
      }
    | { kind: 'setSpriteConstraint'; spriteId: string; targetId?: string }
    | { kind: 'setSpriteColor'; spriteId: string; color: string }
    | { kind: 'scrollByLine' | 'scrollByPage' | 'setScrollTop'; spriteId: string; amount: number }
    | { kind: 'setFieldFocus'; targetId: string }
    | { kind: 'setEditShortCutsEnabled'; enabled: boolean }
    | { kind: 'setRandomSeed'; seed: number }
    | { kind: 'setFloatPrecision'; precision: number }
    | { kind: 'resetElapsedTimer' }
    | { kind: 'setItemDelimiter'; delimiter: string }
    | { kind: 'setSpriteEditable'; spriteId: string; editable: boolean }
    | { kind: 'setMemberEditable'; spriteId: string; editable: boolean }
    | { kind: 'setFieldText'; spriteId: string; text: string; runs?: StudioTextRun[] }
    | { kind: 'setFieldSelection'; spriteId: string; start: number; end: number }
    | { kind: 'setSelectedText'; spriteId: string; text: string }
    | { kind: 'highlightSprite'; spriteId: string; color: string; durationTicks: number }
    | { kind: 'physics'; command: StudioPhysicsCommand }
    | { kind: 'setExploreControl'; controlId: string; value: boolean | number }
    | { kind: 'signalScore'; signal: string }
    | { kind: 'puppetTempo'; fps: number }
    | ScoreTransport
    | {
        kind: 'spriteSend';
        name: string;
        spriteId: string;
        payload?: StudioMessagePayload;
        args?: StudioMessagePayload[];
        delayTicks?: number;
      }
    | {
        kind: 'spriteBroadcast';
        name: string;
        spriteIds: string[];
        payload?: StudioMessagePayload;
        args?: StudioMessagePayload[];
        delayTicks?: number;
      }
    | { kind: 'gotoScoreMarker'; markerId: string }
    | { kind: 'gotoScoreFrame'; frame: number }
    | { kind: 'loopScoreMarker' }
    | { kind: 'playScoreMarker'; markerId: string }
    | { kind: 'playDone' }
  );
export type BehaviorAction =
  | BehaviorEditorAction
  | BehaviorSimulationAction
  | BehaviorWorkflowAction
  | BehaviorStudioAction;

export interface BehaviorBindingResolver {
  nodeExists?: (id: string) => boolean;
  resourceExists?: (id: string) => boolean;
}

export interface BehaviorRunOptions extends BehaviorBindingResolver {
  /** Synchronous worker hook. Inspect while stopped at the statement, before its effects. */
  onDebugStatement?: BehaviorDebugHook;
  /** Private worker state for the same captured handler. Never accepted as script input. */
  continuation?: BehaviorContinuation;
  budget?: BehaviorBudget;
  depth?: number;
  timeSeconds?: number;
  state?: BehaviorInstanceState;
  globals?: BehaviorInstanceState;
  globalDeclarations?: readonly BehaviorProperty[];
  spriteMessageListeners?: () => readonly string[];
  spriteGeometry?: (spriteId: string) => StudioSpriteGeometry | undefined;
  spriteHit?: (firstId: string, secondId: string) => StudioSpriteHit | undefined;
  bitmap?: (operation: StudioBitmapOperation) => string | void;
  vector?: (operation: StudioVectorOperation) => number | boolean | StudioPoint | void;
  keyboard?: StudioKeyboardState;
  timeoutState?: StudioTimeoutState;
  timers?: readonly StudioTimerSnapshot[] | (() => readonly StudioTimerSnapshot[]);
  /** Read the panorama as it was at handler entry, using Stage coordinates. */
  panorama?: (
    reader: keyof typeof studioPanoramaReaders,
    spriteId: string,
    arg?: number | StudioPoint,
  ) => number | StudioRect;
  /** Resolve the exact video or animated GIF Cast name at handler entry. */
  directToStage?: (member: string) => boolean;
  /** Resolve the active vector after earlier placements, removals and writes of this handler. */
  spriteDirectToStage?: (target: string | number, pending: readonly BehaviorAction[]) => boolean;
  /** Read track state and source time captured at handler entry. */
  mediaTracks?: (
    reader: keyof typeof studioMediaTrackReaders,
    spriteId: string,
    track?: number,
  ) => string | number | boolean;
  /** Read the handler's entry snapshot. The interpreter pages complete Cast lists. */
  mediaCues?: (
    reader: keyof typeof studioMediaReaders,
    target: string | number,
    cue?: string | number,
  ) => readonly string[] | readonly number[] | number;
  inputState?: StudioInputState;
  onReadInputState?: (state: StudioInputState) => void;
  timerBindingId?: string;
  fields?: StudioFieldState;
  /** Trusted Stage measurements are resolved only for placements queried by the script. */
  fieldLayout?: (spriteId: string) => StudioFieldLayout | undefined;
  /** Captures the active transform and the matching text at handler entry. */
  textPointSample?: (spriteId: string) => StudioFieldValue | undefined;
  editShortCutsEnabled?: boolean;
  onReadEditShortCutsEnabled?: () => void;
  itemDelimiter?: string;
  onReadItemDelimiter?: () => void;
  randomSeed?: number;
  onReadRandomSeed?: (seed: number) => void;
  floatPrecision?: number;
  onReadFloatPrecision?: (precision: number) => void;
  traceSettings?: StudioTraceSettings;
  onReadTraceSettings?: (settings: StudioTraceSettings) => void;
  /** A proposed Cast placement can interleave with put and settings changes.
   * The host only publishes a load after accepting this exact proposal. */
  onProposePlacement?: (
    action: StudioPlacementAction,
    outputCount: number,
    settings: StudioTraceSettings,
  ) => void;
  clock?: StudioClockReader;
  systemDate?: (tick: number) => StudioDate;
  timerStartTick?: number;
  onReadTimer?: () => void;
  frameTempo?: number;
  authoredFrameTempo?: number;
  onFrameTempoRead?: () => void;
  onReadField?: (spriteId: string) => void;
  onReadFieldFocus?: () => void;
  allocateNodeId?: () => string;
}

type Result<T> = ({ ok: true } & T) | { ok: false; error: BehaviorDiagnostic };

type Token = BehaviorLocation & {
  kind: 'word' | 'string' | 'number' | 'symbol' | 'end';
  text: string;
};

type ExpressionType = BehaviorParameterType | StudioValueType;
type Operand =
  | (BehaviorLocation & { kind: 'local'; type: 'dynamic'; slot: number })
  | (BehaviorLocation & { type: ExpressionType } & (
        | { kind: 'literal'; value: BehaviorValue }
        | { kind: 'empty'; type: CollectionType | 'list' }
        | { kind: 'parameter' | 'field' | 'property' | 'global'; name: string }
        | { kind: 'local'; slot: number }
      ));
type ArithmeticOperator = '+' | '-' | '*' | '/' | '%';
type ValueScope = {
  globals: readonly string[];
  locals: readonly [string, LocalSlot][];
  functionName?: string;
};
type ValueResult = { type: ExpressionType | 'void'; value: StudioValue };

export interface StudioMessageVariable {
  name: string;
  type: StudioValueType | 'void';
  value: StudioValue;
}

interface MessageScope {
  slots: ReadonlyMap<string, LocalSlot>;
  values: Map<number, StudioValue | ValueResult>;
  clearedGlobals?: true;
}

function localResult(
  locals: ReadonlyMap<number, StudioValue | ValueResult>,
  { slot, type }: LocalSlot,
  where: BehaviorLocation,
): ValueResult {
  const stored = locals.get(slot);
  if (stored === undefined) fail('binding', where, 'This variable is no longer available.');
  return type === 'dynamic' ? (stored as ValueResult) : { type, value: stored as StudioValue };
}

type ComputedExpression = BehaviorLocation & {
  kind: 'computed';
  args: Expression[];
} & (
    | { op: 'value'; type: 'dynamic'; scope: ValueScope }
    | { op: 'void'; type: 'dynamic' }
    | { op: 'chunk'; type: 'text' | 'number'; chunk: TextChunk; mode: 'range' | 'count' | 'last' }
    | { op: 'editText'; type: 'text'; position: 'into' | 'before' | 'after' | 'delete' }
    | { op: 'require'; type: ExpressionType; alternative?: BehaviorParameterType }
    | { op: 'builtin'; type: 'dynamic' | StudioValueType; name: string }
    | { op: 'list'; type: CollectionType | 'dynamic'; homogeneous?: true }
    | { op: 'createList'; type: 'list' | 'propList' }
    | {
        op: 'editList';
        type: 'list' | 'propList' | 'date' | 'dynamic';
        name: string;
        pathLength: number;
      }
    | { op: 'listCommand'; type: CollectionType; name: StudioListCommand }
    | { op: 'join'; type: 'text'; spaces: boolean[] }
  );
type Expression =
  | Operand
  | ComputedExpression
  | (BehaviorLocation & { kind: 'logical'; type: 'boolean'; conditions: readonly Condition[] })
  | (BehaviorLocation & {
      kind: 'messageArgument';
      name: keyof typeof studioMessageReaders;
      index: Expression;
      type: (typeof studioMessageReaders)[keyof typeof studioMessageReaders];
    })
  | (BehaviorLocation & { kind: 'sum'; type: 'number'; terms: Operand[] })
  | (BehaviorLocation & {
      kind: 'arithmetic';
      type: 'number' | 'decimal' | 'point' | 'date' | 'dynamic';
      first: Expression;
      operations: { operator: ArithmeticOperator; operand: Expression; integerOnly?: true }[];
    })
  | (BehaviorLocation & {
      kind: 'call';
      type: StudioValueType;
      name: string;
      args: Expression[];
      builtin?: true;
      clock?: keyof typeof studioClockProperties;
      clockFormat?: StudioClockFormat;
      spriteGeometry?: true;
      bitmap?: true;
      vector?: keyof typeof studioVectorReaders;
      keyboard?: true;
      timer?: keyof typeof studioTimerReaders;
      media?: keyof typeof studioMediaReaders;
      mediaTrack?: keyof typeof studioMediaTrackReaders;
      spriteDirectToStage?: true;
      panorama?: keyof typeof studioPanoramaReaders;
      input?: keyof typeof studioInputReaders;
      field?: true;
    });
type StudioBindingTarget = BehaviorLocation & { kind: 'parameter'; type: 'text'; name: string };
type MovieTarget =
  | StudioBindingTarget
  | (BehaviorLocation & { kind: 'field'; type: 'text'; name: 'event.spriteId' });

type LocalSlot = LocalVariable | { slot: number; type: 'dynamic' };
// Every block owns a map and slot numbers increase across all declarations. Keep
// the map once per block with the visible cutoff at each statement. This avoids
// copying an expanding scope into the program or retaining discarded programs.
const debugScopes = new WeakMap<
  Statement,
  { slots: ReadonlyMap<string, LocalSlot>; before: number }
>();

interface LocalVariable {
  slot: number;
  type: ExpressionType;
}

interface StudioFunction {
  name: string;
  args: (LocalVariable & { name: string })[];
  result: StudioValueType;
  body: readonly Statement[];
  usesKeyboard?: true;
  usesFields?: true;
  usesFieldScroll?: true;
  usesTextPoints?: true;
  usesEditShortCuts?: true;
  usesItemDelimiter?: true;
  usesPointer?: true;
  usesKeyActivity?: true;
}
type StateReader = StudioFunction | BehaviorEvent['kind'];
type ReaderFlag =
  | 'usesKeyboard'
  | 'usesFields'
  | 'usesFieldScroll'
  | 'usesTextPoints'
  | 'usesEditShortCuts'
  | 'usesItemDelimiter'
  | 'usesPointer'
  | 'usesKeyActivity';

type Operator = BehaviorComparison;

type Condition = { join?: 'or'; negated?: boolean } & (
  | { kind: 'boolean'; left: Expression }
  | { kind: 'comparison'; left: Expression; operator: Operator; right: Expression }
);

type RepeatTarget =
  | { kind: 'local'; slot: number; type: LocalSlot['type']; declare?: true }
  | { kind: 'property' | 'global'; name: string; type: ExpressionType };

type RepeatPlan =
  | { kind: 'count'; count: Expression }
  | {
      kind: 'range';
      target: RepeatTarget;
      first: Expression;
      last: Expression;
      descending: boolean;
    }
  | { kind: 'items'; target: RepeatTarget; source: Expression }
  | { kind: 'while'; conditions: readonly Condition[] };

type CaseChoice = {
  // Only the final otherwise branch has no labels.
  labels: Expression[];
  body: Statement[];
};

type Statement = BehaviorLocation & { inline?: true } & (
    | {
        kind: 'if';
        conditions: readonly Condition[];
        body: readonly Statement[];
        otherwise?: readonly Statement[];
      }
    | { kind: 'case'; selector: Expression; choices: readonly CaseChoice[] }
    | { kind: 'writeLocal'; slot: number; value: Expression; dynamic?: true }
    | { kind: 'put'; value: Expression }
    | { kind: 'showGlobals' }
    | { kind: 'showLocals'; locals: readonly [string, LocalSlot][] }
    | { kind: 'writeTrace'; property: keyof StudioTraceSettings; value: Expression }
    | { kind: 'return'; value: Expression }
    | { kind: 'writeProperty'; name: string; value: Expression }
    | { kind: 'writeGlobal'; name: string; value: Expression }
    | { kind: 'clearGlobals' }
    | { kind: 'setPrimaryScript'; slot: StudioPrimarySlot; handler: Expression }
    | { kind: 'flushInputEvents' }
    | { kind: 'pass' | 'stopEvent' }
    | {
        kind: 'invoke';
        ancestor: boolean;
        method: Expression;
        receivers: string[];
        args: Expression[];
        broadcast: boolean;
      }
    | { kind: 'repeat'; plan: RepeatPlan; body: readonly Statement[] }
    | { kind: 'exitRepeat' | 'nextRepeat' }
    | { kind: 'rename'; target: Expression; title: Expression }
    | { kind: 'setStatus'; target: Expression; status: Expression }
    | { kind: 'send'; target: Expression; message: string; delay?: Expression }
    | {
        kind: 'spriteSend';
        targets: StudioBindingTarget[];
        broadcast?: true;
        message: string;
        args: Expression[];
        result?: { kind: 'local'; slot: number } | { kind: 'property' | 'global'; name: string };
        delayTicks?: Expression;
      }
    | {
        kind: 'startTimer';
        name: Expression;
        periodMs: Expression;
        repeating: boolean;
        persistent: boolean;
        target?: StudioBindingTarget;
        instance?: string;
        handler?: Expression;
      }
    | { kind: 'cancelTimer'; name: Expression }
    | { kind: 'setTimerPeriod'; name: Expression; periodMs: Expression }
    | { kind: 'setTimerHandler'; name: Expression; handler: Expression }
    | { kind: 'setTimeoutProperty'; property: TimeoutProperty; value: Expression }
    | { kind: 'setTimeout'; periodMs: Expression; activity: StudioTimeoutActivity }
    | { kind: 'cancelTimeout' }
    | { kind: 'openReserve'; resource: Expression }
    | { kind: 'setDiagram'; setting: Expression; enabled: Expression }
    | {
        kind: 'createNode';
        slot: number;
        nodeType: Expression;
        title: Expression;
        x: Expression;
        y: Expression;
      }
    | ScoreAuthoringAction<Expression, Expression>
    | { kind: 'connectNodes'; source: Expression; target: Expression }
    | {
        kind: 'drawLine' | 'drawRectangle';
        from: [Expression, Expression];
        to: [Expression, Expression];
        color: Expression;
        width: Expression;
      }
    | StudioPlacement<Expression, Expression, Expression>
    | (GifCommand<Expression> & { target: MovieTarget })
    | ChannelGifCommand<Expression>
    | (PanoramaCommand<Expression, Expression> & { target: MovieTarget })
    | { kind: 'cancelNavigation' }
    | { kind: 'setDirectToStage'; member: string; enabled: Expression }
    | { kind: 'setSpriteDirectToStage'; target: MovieTarget; enabled: Expression }
    | { kind: 'setTrackEnabled'; target: MovieTarget; track: Expression; enabled: Expression }
    | { kind: 'setMovieRate'; target: MovieTarget; rate: Expression }
    | { kind: 'setMovieTime'; target: MovieTarget; time: Expression }
    | { kind: 'setMovieStartTime'; target: MovieTarget; time: Expression }
    | { kind: 'setMovieStopTime'; target: MovieTarget; time: Expression }
    | SoundCommand<
        Expression,
        Expression,
        {
          memberLocation: BehaviorLocation & { kind: 'literal'; type: 'text'; value: string };
        }
      >
    | BitmapWrite<Expression, Expression>
    | VectorStatement
    | { kind: 'puppetSprite' | 'setSpriteMoveable'; scoreChannel?: Expression; enabled: Expression }
    | ({ kind: 'drawStageRectangle' | 'drawStageEllipse' } & DrawingShape<Expression, Expression>)
    | ({ kind: 'drawStageLine' } & DrawingLine<Expression, Expression>)
    | { kind: 'eraseDrawing'; name: Expression }
    | { kind: 'exportVideo'; source: Expression }
    | { kind: 'setSpriteOpacity'; percent: Expression }
    | { kind: 'setSpritePosition'; x?: Expression; y?: Expression }
    | { kind: 'setSpriteLoc'; p: Expression }
    | { kind: 'setSpriteRect'; area: Expression }
    | { kind: 'setSpriteConstraint'; target?: StudioBindingTarget }
    | { kind: 'setSpriteColor'; color: Expression }
    | {
        kind: 'scrollByLine' | 'scrollByPage' | 'setScrollTop';
        target: Expression;
        amount: Expression;
      }
    | { kind: 'setFieldFocus'; target: Expression }
    | { kind: 'setEditShortCutsEnabled'; enabled: Expression }
    | { kind: 'setRandomSeed'; seed: Expression }
    | { kind: 'setFloatPrecision'; precision: Expression }
    | { kind: 'resetElapsedTimer' }
    | { kind: 'setItemDelimiter'; delimiter: Expression }
    | { kind: 'selectMouse'; chunk: StudioMouseChunk }
    | { kind: 'setSpriteEditable' | 'setMemberEditable'; enabled: Expression }
    | { kind: 'setFieldText'; text: Expression; format?: FieldFormat }
    | { kind: 'setSelectedText'; text: Expression }
    | { kind: 'setFieldSelection'; start: Expression; end: Expression }
    | { kind: 'highlightSprite'; color: Expression; durationTicks: Expression }
    | {
        kind: 'physics';
        command: (typeof physicsCommands)[keyof typeof physicsCommands];
        bodyId: Expression;
        x: Expression;
        y: Expression;
        angular?: Expression;
      }
    | { kind: 'physicsMembership'; command: 'add' | 'remove'; bodyId: Expression }
    | { kind: 'setExploreControl'; control: Expression; value: Expression }
    | { kind: 'signalScore'; name: Expression }
    | { kind: 'puppetTempo'; fps: Expression }
    | ScoreTransport
    | { kind: 'gotoScoreMarker'; target: StudioBindingTarget }
    | { kind: 'gotoScoreFrame'; frame: Expression }
    | { kind: 'loopScoreMarker' }
    | { kind: 'playScoreMarker'; target: StudioBindingTarget }
    | { kind: 'playDone' }
  );

type NamedEventKind = Exclude<BehaviorLanguageEventKind, 'message'>;
const physicsCommands = {
  applyImpulse: 'impulse',
  applyForce: 'force',
  setBodyVelocity: 'velocity',
} as const;

function canonicalHandlerKind(kind: BehaviorLanguageEventKind): BehaviorLanguageEventKind {
  return kind === 'spriteContact' ? 'spriteContactBegin' : kind;
}
type Handler = BehaviorLocation & { body: readonly Statement[] } & (
    | {
        kind: NamedEventKind;
        timerHandler?: string;
        primaryHandler?: string;
        keyPhase?: 'down' | 'up';
      }
    | { kind: 'message'; name: string }
  );

type CompilerContract = BehaviorLanguageContract<never, BehaviorLanguageEventKind>;

export type { BehaviorStudioScope } from './language-contract';

interface MethodOwner {
  id?: string;
  program: BehaviorProgram;
}

interface StudioImport extends MethodOwner {
  id: string;
  alias: string;
  declaration?: BehaviorLocation;
  inherited?: true;
}

type ResolveScript = (id: string, where: BehaviorLocation) => BehaviorProgram;

function baseOf(program: BehaviorProgram) {
  return program.imports?.find((item) => item.inherited);
}

// Keep the method's lexical program for resolving its own helper imports, but use
// the receiving instance's properties even when the method belongs to an ancestor.
function findMethod(target: MethodOwner | undefined, name: string) {
  let owner = target;
  while (owner) {
    const definition = owner.program.functions?.find((fn) => fn.name === name);
    if (definition) return { owner, definition };
    owner = baseOf(owner.program);
  }
}

function resolveMethod(target: StudioImport, name: string) {
  return target.program.scriptKind === 'parent' && name.startsWith('ancestor.')
    ? findMethod(baseOf(target.program), name.slice('ancestor.'.length))
    : findMethod(target, name);
}

// A second script can retarget a timer to any compatible method. As with
// ordinary dispatch, an override hides the method on its ancestor.
export function* studioTimerInstanceMethods(instance: BehaviorProgram) {
  const seen = new Set<string>();
  for (let owner: BehaviorProgram | undefined = instance; owner; owner = baseOf(owner)?.program) {
    for (const fn of owner.functions ?? []) {
      if (seen.has(fn.name)) continue;
      seen.add(fn.name);
      if (!fn.args.length || (fn.args.length === 1 && fn.args[0].type === 'text')) yield fn;
    }
  }
}

// A computed method name can reach any visible method with a matching signature.
// As in invoke(), an override hides the inherited method unless using callAncestor.
function invokesReader(
  target: StudioImport | undefined,
  method: Expression,
  args: Expression[],
  flag: ReaderFlag,
) {
  const seen = new Set<string>();
  for (let owner = target; owner; owner = baseOf(owner.program)) {
    for (const fn of owner.program.functions ?? []) {
      if (seen.has(fn.name) || (method.kind === 'literal' && method.value !== fn.name)) continue;
      seen.add(fn.name);
      if (
        fn[flag] &&
        fn.args.length === args.length &&
        fn.args.every(
          (parameter, index) =>
            args[index].type === 'dynamic' || parameter.type === args[index].type,
        )
      )
        return true;
    }
  }
  return false;
}

export interface StudioMediaCueMember {
  kind: 'mediaCueMember';
  member: string;
  memberLocation: BehaviorLocation & { kind: 'literal'; type: 'text'; value: string };
  /** Omitted for literals in this source. Imported locations belong to their original script. */
  scriptId?: string;
}

export interface StudioDirectToStageMember extends Omit<StudioMediaCueMember, 'kind'> {
  kind: 'directToStageMember';
}

export interface BehaviorProgram {
  readonly version: number;
  readonly scriptKind?: StudioScriptKind;
  readonly imports?: readonly StudioImport[];
  readonly dependencies?: readonly string[];
  readonly spriteGeometryParameters?: readonly string[];
  readonly eventSpriteGeometry?: true;
  readonly panoramaParameters?: readonly string[];
  readonly eventPanorama?: true;
  readonly mediaTrackParameters?: readonly string[];
  readonly eventMediaTrack?: true;
  readonly eventSpriteChannel?: true;
  readonly usesMoveableSprite?: true;
  readonly usesSpriteConstraint?: true;
  readonly usesSpriteHits?: true;
  readonly usesBitmaps?: true;
  readonly usesVectors?: true;
  readonly usesTimers?: true;
  readonly usesDirectToStage?: true;
  readonly usesSpriteDirectToStage?: true;
  readonly spriteDirectToStageParameters?: readonly string[];
  readonly eventSpriteDirectToStage?: true;
  readonly directToStageMembers?: readonly StudioDirectToStageMember[];
  readonly usesMediaCues?: true;
  readonly mediaCueMembers?: readonly StudioMediaCueMember[];
  readonly usesRandom?: true;
  readonly usesFloatPrecision?: true;
  readonly traceSource?: readonly string[];
  readonly usesTraceLoad?: true;
  readonly usesTimeout?: true;
  readonly usesFrameTempo?: true;
  readonly usesInputState?: true;
  readonly usesPointer?: true;
  readonly usesKeyActivity?: true;
  readonly usesKeyboard?: true;
  readonly usesCommandModifier?: true;
  readonly keyboardReaderEvents?: readonly BehaviorStudioEvent['kind'][];
  readonly usesFields?: true;
  readonly usesFieldScroll?: true;
  readonly usesTextPoints?: true;
  readonly fieldReaderEvents?: readonly BehaviorStudioEvent['kind'][];
  readonly usesEditShortCuts?: true;
  readonly editShortCutsReaderEvents?: readonly BehaviorStudioEvent['kind'][];
  readonly usesItemDelimiter?: true;
  readonly itemDelimiterReaderEvents?: readonly BehaviorStudioEvent['kind'][];
  readonly functions?: readonly StudioFunction[];
  readonly parameters: readonly BehaviorParameter[];
  readonly properties?: readonly BehaviorProperty[];
  readonly globals?: readonly BehaviorProperty[];
  readonly contexts: readonly BehaviorContext[];
  readonly handlers: readonly Handler[];
}

/** Only skip browser observations when every top-level statement is guarded
 * by an explicit phase comparison. An unguarded pass or an else needs every phase. */
export function studioPointerPhasesForProgram(
  program: BehaviorProgram,
): ReadonlySet<StudioPointerPhase> {
  const phases = new Set<StudioPointerPhase>();
  // Every alternative must be phase-guarded, including alternatives inside
  // parentheses. Never suppress input needed by a negation or by a call that
  // may run before a phase check.
  function guarded(conditions: readonly Condition[]): boolean {
    for (const [index, condition] of conditions.entries()) {
      if (index && condition.join !== 'or') continue;
      if (condition.negated) return false;
      if (condition.kind === 'boolean' && condition.left.kind === 'logical') {
        if (!guarded(condition.left.conditions)) return false;
        continue;
      }
      if (
        condition.kind !== 'comparison' ||
        condition.operator !== '==' ||
        condition.left.kind !== 'field' ||
        condition.left.name !== 'event.phase' ||
        condition.right.kind !== 'literal'
      )
        return false;
      const value = condition.right.value;
      const phase = studioPointerPhases.find((entry) => entry === value);
      if (phase) phases.add(phase);
    }
    return true;
  }
  for (const handler of program.handlers) {
    if (!isStudioPointerEvent(handler.kind)) continue;
    // Named movie callbacks only observe the press or release assigned
    // at runtime. An unguarded callback must not opt in to motion capture.
    if (handler.kind === 'primaryPointer' && handler.primaryHandler) continue;
    for (const statement of handler.body) {
      if (statement.kind !== 'if' || statement.otherwise || !guarded(statement.conditions))
        return new Set(studioPointerPhases);
    }
  }
  return phases;
}

const START: BehaviorLocation = { line: 1, column: 1 };

function unsupportedVersion(version: number): { ok: false; error: BehaviorDiagnostic } {
  return {
    ok: false,
    error: {
      ...START,
      code: 'version',
      message: `Behavior language version ${version} is not supported.`,
    },
  };
}

function location({ line, column }: BehaviorLocation): BehaviorLocation {
  return { line, column };
}

class LanguageError extends Error {
  readonly diagnostic: BehaviorDiagnostic;

  constructor(code: BehaviorDiagnostic['code'], where: BehaviorLocation, message: string) {
    super(message);
    this.diagnostic = { ...location(where), code, message };
  }
}

function fail(code: BehaviorDiagnostic['code'], where: BehaviorLocation, message: string): never {
  throw new LanguageError(code, where, message);
}

function integerInRange(
  value: BehaviorValue,
  max: number,
  where: BehaviorLocation,
  label: string,
  min = 0,
) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max)
    fail('limit', where, `${label} must be an integer from ${min} through ${max}.`);
  return value;
}

function propertiesAvailable(
  contract: CompilerContract,
  event: BehaviorLanguageEventKind,
): boolean {
  const context = contract.events[event]?.context;
  const properties = contract.properties;
  return (
    !!context &&
    !!properties &&
    (context === properties.context || !!properties.additionalContexts?.includes(context))
  );
}

function failure(error: unknown): { ok: false; error: BehaviorDiagnostic } {
  if (!(error instanceof LanguageError)) throw error;
  return { ok: false, error: error.diagnostic };
}

function tokenize(
  line: string,
  lineNumber: number,
  extended: boolean,
  allowDecimals: boolean,
  chargeFormula?: () => void,
  caseLabel = false,
): Token[] {
  const tokens: Token[] = [];
  function add(token: Token) {
    // Charge as tokens are scanned so late syntax errors also count.
    if (chargeFormula && tokens.length % 4 === 0) chargeFormula();
    tokens.push(token);
  }
  for (const { kind, text, column } of scanBehaviorLine(
    line,
    allowDecimals,
    !!chargeFormula,
    caseLabel,
  )) {
    if (kind === 'comment') {
      if (chargeFormula)
        fail('syntax', { line: lineNumber, column }, 'A formula cannot contain a comment.');
      break;
    }
    if (kind === 'space') continue;
    if (kind === 'invalid' || (!extended && text === '+'))
      fail('syntax', { line: lineNumber, column }, 'Unexpected character or unclosed string.');
    if (allowDecimals && kind === 'word' && text.includes('.')) {
      for (const part of splitStudioNumericSuffixes({ kind, text, column }, line))
        add({ ...part, kind: part.kind as 'word' | 'symbol', line: lineNumber });
    } else add({ kind, text, line: lineNumber, column });
  }
  tokens.push({ kind: 'end', text: '', line: lineNumber, column: line.length + 1 });
  return tokens;
}

class SourceLine {
  private index = 0;

  constructor(private readonly tokens: Token[]) {}

  // The lexer preserves signed literals for existing commands with adjacent coordinates.
  // In an infix position the sign in "n-1" is a subtraction operator instead.
  takeOperator(operators: readonly string[], splitSign: boolean): Token | undefined {
    const token = this.peek();
    if (operators.includes(token.text)) return this.take();
    if (this.conditional && token.text === '=' && operators.includes('=='))
      return { ...this.take(), text: '==' };
    if (splitSign && token.kind === 'number' && token.text.startsWith('-')) {
      this.tokens[this.index] = { ...token, text: token.text.slice(1), column: token.column + 1 };
      return { ...token, text: '-', kind: 'symbol' };
    }
  }

  // Only the condition may use = for equality. In "if n = 1 then n = 2"
  // the second sign remains an assignment, even after nested comparisons.
  conditional = false;

  private separator(word: string) {
    let nesting = 0;
    let pendingIfs = 0;
    for (let i = this.index; i < this.tokens.length; i++) {
      const { text } = this.tokens[i];
      if (
        !nesting &&
        word === 'else' &&
        text === 'if' &&
        (i === this.index || ['then', 'else'].includes(this.tokens[i - 1].text)) &&
        this.tokens[i + 1]?.text !== '='
      )
        pendingIfs++;
      if (!nesting && text === word) {
        if (!pendingIfs) return i;
        pendingIfs--;
      }
      if (text === '[' || text === '(') nesting++;
      if (text === ']' || text === ')') nesting--;
    }
    return -1;
  }

  hasLabel() {
    return this.separator(':') >= 0;
  }

  beforeElse() {
    const at = this.separator('else');
    if (at < 0) return this;
    const tokens = this.tokens.slice(this.index, at);
    tokens.push({ ...this.tokens[at], kind: 'end', text: '' });
    this.index = at;
    return new SourceLine(tokens);
  }

  // A qualified name can also denote an imported method or event field.
  // Expand it only after the parser has resolved the receiver.
  splitPath(token: Token): Token {
    if (token.kind !== 'word' || !token.text.includes('.')) return token;
    const [head, ...rest] = token.text.split('.');
    if (rest.length > STUDIO_FUNCTION_LIMITS.expressionDepth)
      fail('limit', token, 'Expressions are nested too deeply.');
    const parts: Token[] = [];
    let column = token.column + head.length;
    for (const text of rest) {
      parts.push({ ...token, kind: 'symbol', text: '.', column: column++ });
      if (!text) fail('syntax', token, 'Expected a property name.');
      parts.push({ ...token, text, column });
      column += text.length;
    }
    this.tokens.splice(this.index, 0, ...parts);
    return { ...token, text: head };
  }

  peek(ahead = 0): Token {
    return this.tokens[Math.min(this.index + ahead, this.tokens.length - 1)];
  }

  take(): Token {
    const token = this.peek();
    if (token.kind !== 'end') this.index += 1;
    return token;
  }

  accept(word: string): boolean {
    if (this.peek().text !== word) return false;
    this.take();
    return true;
  }

  expect(word: string): void {
    if (!this.accept(word)) fail('syntax', this.peek(), `Expected "${word}".`);
  }

  finish(): void {
    if (this.peek().kind !== 'end')
      fail('syntax', this.peek(), 'Unexpected text at the end of the line.');
  }
}

function stringValue(token: Token): string {
  if (token.kind !== 'string') fail('syntax', token, 'Expected a quoted string.');
  try {
    return JSON.parse(token.text) as string;
  } catch {
    fail('syntax', token, 'Invalid string escape.');
  }
}

function messageName(token: Token): string {
  return signalName(stringValue(token), token, 'A message name');
}

// Keep an exact, statically discoverable Cast reference for Player packaging.
function memberLiteral(token: Token) {
  const member = stringValue(token);
  if (!member.trim()) fail('binding', token, 'Enter a nonblank Cast member name.');
  return member;
}

export function isBehaviorMessageName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    !!value.trim() &&
    value.length <= BEHAVIOR_LIMITS.messageLength &&
    !/\p{Cc}/u.test(value)
  );
}

function signalName(name: BehaviorValue, where: BehaviorLocation, label: string): string {
  if (!isBehaviorMessageName(name)) {
    fail(
      'type',
      where,
      `${label} must use 1–${BEHAVIOR_LIMITS.messageLength} printable characters.`,
    );
  }
  return name;
}

function hexColor(value: BehaviorValue, where: BehaviorLocation): string {
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value))
    fail('type', where, 'Use a six-digit hex color such as "#197150".');
  return value;
}

function stageColor(value: BehaviorValue, where: BehaviorLocation): string {
  return hexColor(value, where).toLowerCase();
}

function fieldText(value: BehaviorValue, where: BehaviorLocation): string {
  if (typeof value === 'string' && value.length > BEHAVIOR_LIMITS.sourceLength)
    fail(
      'limit',
      where,
      `Field text cannot exceed ${BEHAVIOR_LIMITS.sourceLength} UTF-16 code units.`,
    );
  if (!isStudioFieldText(value))
    fail('type', where, 'Expected valid field text with LF line breaks.');
  return value;
}

type FieldFormat = 'HTML' | 'RTF';

function decodeField(value: BehaviorValue, format: FieldFormat, where: BehaviorLocation) {
  if (typeof value !== 'string') fail('type', where, `Expected ${format} text.`);
  if (value.length > BEHAVIOR_LIMITS.sourceLength)
    fail(
      'limit',
      where,
      `Field ${format} cannot exceed ${BEHAVIOR_LIMITS.sourceLength} UTF-16 code units.`,
    );
  const decoded = format === 'HTML' ? studioTextFromHtml(value) : studioTextFromRtf(value);
  if (!decoded) fail('type', where, `Invalid or unsupported ${format} for a Studio field.`);
  return decoded;
}

function encodeField(field: StudioFieldValue, format: FieldFormat, where: BehaviorLocation) {
  let encoded: string;
  try {
    const fragment = formattedSelection(field);
    encoded = format === 'HTML' ? studioTextToHtml(fragment) : studioTextToRtf(fragment);
  } catch (error) {
    if (error instanceof RangeError) fail('limit', where, error.message);
    throw error;
  }
  if (encoded.length > BEHAVIOR_LIMITS.sourceLength)
    fail(
      'limit',
      where,
      `Field ${format} exceeds ${BEHAVIOR_LIMITS.sourceLength} UTF-16 code units.`,
    );
  return encoded;
}

const delimiterError =
  'Use one Unicode character for itemDelimiter. Tab is the only allowed control character.';
function checkedDelimiter(value: BehaviorValue, where: BehaviorLocation): string {
  if (!isStudioItemDelimiter(value)) fail('type', where, delimiterError);
  return value;
}

function selectionAttribute(value: BehaviorValue, where: BehaviorLocation) {
  const attribute = selectionAttributes.find((key) => key === value);
  if (!attribute)
    fail('type', where, 'Choose fontWeight, fontStyle, fontSizePx or color for selectionStyle.');
  return attribute;
}

function scrollAmount(value: BehaviorValue, where: BehaviorLocation) {
  return integerInRange(
    value,
    STUDIO_FIELD_SCROLL_LIMIT,
    where,
    'Scroll amount',
    -STUDIO_FIELD_SCROLL_LIMIT,
  );
}

function linePosition(value: BehaviorValue, where: BehaviorLocation) {
  return integerInRange(
    value,
    STUDIO_FIELD_SCROLL_LIMIT,
    where,
    'Line number or vertical position',
    -STUDIO_FIELD_SCROLL_LIMIT,
  );
}

function selectionOffset(value: BehaviorValue, where: BehaviorLocation) {
  return integerInRange(value, BEHAVIOR_LIMITS.sourceLength, where, 'Selection offset');
}

function fieldFocus(value: BehaviorValue, where: BehaviorLocation): string {
  if (!isFieldFocus(value))
    fail('binding', where, 'Choose an editable field sprite ID, "score" or "disabled".');
  return value;
}

function stageCoordinate(value: BehaviorValue, where: BehaviorLocation) {
  const limit = BEHAVIOR_LIMITS.studioPointerCoordinate;
  return integerInRange(value, limit, where, 'Stage coordinate', -limit);
}

function drawingName(value: BehaviorValue, where: BehaviorLocation) {
  return signalName(value, where, 'A drawing name');
}

function drawingSize(value: BehaviorValue, where: BehaviorLocation) {
  return integerInRange(value, 100_000, where, 'Stage size', 1);
}

function artworkName(value: BehaviorValue, where: BehaviorLocation, kind: 'vector' | 'bitmap') {
  const name = signalName(value, where, 'A ' + kind + ' name');
  if (name.trim() !== name)
    fail('type', where, 'Remove leading and trailing spaces from the ' + kind + ' name.');
  return name;
}

function bitmapName(value: BehaviorValue, where: BehaviorLocation) {
  return artworkName(value, where, 'bitmap');
}

function vectorName(value: BehaviorValue, where: BehaviorLocation) {
  return artworkName(value, where, 'vector');
}

function vectorLiteral(token: Token) {
  return vectorName(stringValue(token), token);
}

function vectorNumber(max: number, label: string, min = 1) {
  return (value: BehaviorValue, where: BehaviorLocation) =>
    integerInRange(value, max, where, label, min);
}

const vectorPath = vectorNumber(64, 'Path index');
const vectorIndex = vectorNumber(256, 'Point index');
const vectorSize = vectorNumber(4096, 'Vector size');
const strokeWidth = vectorNumber(64, 'Stroke width', 0);
const gradientAngle = vectorNumber(360, 'Gradient angle', -360);

function vectorPosition(value: unknown): value is StudioPoint {
  return validGeometry('point', value) && Math.abs(value.x) <= 32768 && Math.abs(value.y) <= 32768;
}

function bitmapLiteral(token: Token) {
  return bitmapName(stringValue(token), token);
}

function bitmapSize(value: BehaviorValue, where: BehaviorLocation) {
  return integerInRange(value, STUDIO_BITMAP_SIDE_LIMIT, where, 'Bitmap size', 1);
}

function bitmapCoordinate(value: BehaviorValue, where: BehaviorLocation) {
  return integerInRange(
    value,
    STUDIO_BITMAP_SIDE_LIMIT,
    where,
    'Bitmap coordinate',
    -STUDIO_BITMAP_SIDE_LIMIT,
  );
}

function bitmapColor(value: BehaviorValue, where: BehaviorLocation) {
  if (typeof value !== 'string' || !/^#[\da-f]{6}(?:[\da-f]{2})?$/i.test(value))
    fail('type', where, 'Use a color in #RRGGBB or #RRGGBBAA format.');
  return value;
}

function spriteChannel(value: BehaviorValue, where: BehaviorLocation) {
  return integerInRange(value, STUDIO_PLACEMENT_LIMIT, where, 'Sprite channel', 1);
}

function scoreChannelIndex(value: BehaviorValue, where: BehaviorLocation) {
  return integerInRange(value, STUDIO_SCORE_CHANNEL_LIMIT, where, 'Score channel', 1);
}

function scoreFrame(value: BehaviorValue, where: BehaviorLocation) {
  return integerInRange(value, Number.MAX_SAFE_INTEGER, where, 'Score frame');
}

function soundChannel(value: BehaviorValue, where: BehaviorLocation) {
  return integerInRange(value, 8, where, 'Sound channel', 1);
}

function mediaCueTarget(value: BehaviorValue, where: BehaviorLocation) {
  return typeof value === 'number'
    ? soundChannel(value, where)
    : studioBindingId(value, where, 'Choose a saved video sprite UUID.');
}

function mediaCueIndex(
  reader: keyof typeof studioMediaReaders,
  value: BehaviorValue,
  where: BehaviorLocation,
) {
  if (reader !== 'isPastCuePoint')
    return integerInRange(value, Number.MAX_SAFE_INTEGER, where, 'Cue position', 1);
  // A missing ordinal (including the zero returned before the first cue)
  // is a valid query, distinct from an invalid list start.
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value;
  if (!isStudioCuePointName(value)) fail('type', where, 'Choose a valid cue point name.');
  return value;
}

function mediaTrackNumber(value: BehaviorValue, where: BehaviorLocation) {
  return integerInRange(value, STUDIO_MEDIA_TRACK_LIMIT, where, 'Video track number', 1);
}

function movieTime(value: BehaviorValue, where: BehaviorLocation, stop = false) {
  return integerInRange(
    value,
    7 * 24 * 60 * 60 * 60,
    where,
    'Movie time in sixtieths of a second',
    stop ? 1 : 0,
  );
}

// Check each known literal at compile time. The same rules apply to the
// evaluated range before the handler can emit a playback command.
function soundRange(
  { startTimeMs, endTimeMs }: SoundRange<Expression>,
  read: (expression: Expression) => BehaviorValue | undefined,
) {
  const range: SoundRange<number> = {};
  if (startTimeMs) {
    const start = read(startTimeMs);
    if (start !== undefined)
      range.startTimeMs = integerInRange(
        start,
        604_800_000,
        startTimeMs,
        'Sound start in milliseconds',
      );
  }
  if (endTimeMs) {
    const end = read(endTimeMs);
    if (end !== undefined) {
      range.endTimeMs = integerInRange(end, 604_800_000, endTimeMs, 'Sound end in milliseconds', 1);
      if (range.startTimeMs !== undefined && range.endTimeMs <= range.startTimeMs)
        fail('limit', endTimeMs, 'The sound end must come after its start.');
    }
  }
  return range;
}

const panoramaIdLimit = 2_147_483_647;
const panoramaAngleRanges = {
  setPan: ['Pan', -180, 180],
  setTilt: ['Tilt', -90, 90],
  setFieldOfView: ['Field of view', 20, 110],
} as const;

function hotspotId(value: BehaviorValue, where: BehaviorLocation) {
  return integerInRange(value, panoramaIdLimit, where, 'Hotspot ID', 1);
}

function panoramaValue(kind: PanoramaSetter, value: BehaviorValue, where: BehaviorLocation) {
  if (kind === 'setPanoramaNode')
    return integerInRange(value, panoramaIdLimit, where, 'Panorama node ID', 1);
  const [label, min, max] = panoramaAngleRanges[kind];
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
    fail('limit', where, label + ' must be from ' + min + ' through ' + max + ' degrees.');
  return value;
}

function gifFrame(value: BehaviorValue, where: BehaviorLocation) {
  return integerInRange(value, 255, where, 'GIF frame');
}

function movieRate(value: BehaviorValue, where: BehaviorLocation) {
  if (value === 0) return 0;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0.0625 || value > 16)
    fail('limit', where, 'Use a movie rate from 0.0625 to 16, or 0 to pause.');
  return value;
}

function soundVolume(value: BehaviorValue, where: BehaviorLocation) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1)
    fail('limit', where, 'Use a sound volume from 0 to 1.');
  return value;
}

function soundPan(value: BehaviorValue, where: BehaviorLocation) {
  return integerInRange(value, 100, where, 'Sound pan', -100);
}

function fadeDurationMs(value: BehaviorValue, where: BehaviorLocation) {
  return integerInRange(value, 604_800_000, where, 'Fade duration in milliseconds', 1);
}

function scoreTempo(value: BehaviorValue, where: BehaviorLocation, allowRelease = false) {
  if (allowRelease && value === 0) return 0;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 1 || value > 3000)
    fail(
      'limit',
      where,
      allowRelease
        ? 'Use 1 to 3000 frames per second, or 0 to restore the authored tempo.'
        : 'The Score tempo must be between 1 and 3000 frames per second.',
    );
  return value;
}

function spriteLayer(value: BehaviorValue, where: BehaviorLocation) {
  return integerInRange(value, STUDIO_PLACEMENT_LIMIT, where, 'Sprite layer', 1);
}

function spriteAngle(value: BehaviorValue, where: BehaviorLocation) {
  return integerInRange(value, 360, where, 'Sprite angle in degrees', -360);
}

function drawingLineWidth(value: BehaviorValue, where: BehaviorLocation) {
  return integerInRange(value, 128, where, 'Line width', 1);
}

function timerPeriodMs(value: BehaviorValue, where: BehaviorLocation) {
  return integerInRange(
    value,
    BEHAVIOR_LIMITS.studioTimerPeriodMs,
    where,
    'Timer period in milliseconds',
    1,
  );
}

function spriteHighlightDuration(value: BehaviorValue, where: BehaviorLocation): number {
  return integerInRange(
    value,
    STUDIO_SPRITE_HIGHLIGHT_MAX_TICKS,
    where,
    'Sprite highlight duration in ticks',
    1,
  );
}

function physicsBodyId(value: BehaviorValue, where: BehaviorLocation): string {
  if (typeof value !== 'string' || !value.trim())
    fail('type', where, 'A physics body ID must use nonempty text.');
  return value;
}

function studioBindingId(value: BehaviorValue, where: BehaviorLocation, message: string): string {
  if (typeof value !== 'string' || !studioId.test(value)) fail('type', where, message);
  return value;
}

function literal(token: Token, studioConstants = false): Operand | undefined {
  // Only Studio's expression lexer can produce a #name token.
  if (token.kind === 'symbol' && token.text.startsWith('#')) {
    const value = token.text.slice(1);
    if (!validStudioSymbol(value)) fail('type', token, 'Expected a valid symbol name.');
    return { ...location(token), kind: 'literal', type: 'symbol', value };
  }
  if (studioConstants && token.kind === 'word' && Object.hasOwn(studioBooleanConstants, token.text))
    return {
      ...location(token),
      kind: 'literal',
      type: 'boolean',
      value: studioBooleanConstants[token.text as keyof typeof studioBooleanConstants],
    };
  if (studioConstants && token.kind === 'word' && Object.hasOwn(studioTextConstants, token.text))
    return {
      ...location(token),
      kind: 'literal',
      type: 'text',
      value: studioTextConstants[token.text as keyof typeof studioTextConstants],
    };
  if (studioConstants && token.kind === 'word' && token.text === 'PI')
    return { ...location(token), kind: 'literal', type: 'decimal', value: Math.PI };
  if (token.kind === 'string')
    return { ...location(token), kind: 'literal', type: 'text', value: stringValue(token) };
  if (token.kind === 'number') {
    const value = Number(token.text);
    const decimal = token.text.includes('.');
    const valid = decimal ? Number.isFinite(value) : Number.isSafeInteger(value);
    if (!valid)
      fail('type', token, decimal ? 'Expected a finite decimal.' : 'Expected a safe integer.');
    return { ...location(token), kind: 'literal', type: decimal ? 'decimal' : 'number', value };
  }
  if (token.text === 'true' || token.text === 'false') {
    return { ...location(token), kind: 'literal', type: 'boolean', value: token.text === 'true' };
  }
}

function valueFailure(error: unknown, where: BehaviorLocation): never {
  if (error instanceof LanguageError) throw error;
  if (error instanceof RangeError) fail('limit', where, error.message);
  if (error instanceof Error) fail('type', where, error.message);
  throw error;
}

// State declarations never run script code, even when a user function shadows the constructor.
function objectLiteral(line: SourceLine, type: GeometryType | 'date'): StudioValue {
  const start = line.peek();
  line.expect(type);
  line.expect('(');
  const points = type === 'rect' && line.peek().text === 'point';
  const values: StudioValue[] = [];
  const count =
    type === 'date' ? (line.peek(1).text === ',' ? 3 : 1) : type === 'point' || points ? 2 : 4;
  for (let i = 0; i < count; i++) {
    if (i) line.expect(',');
    if (points) {
      values.push(objectLiteral(line, 'point'));
      continue;
    }
    const token = line.take();
    const value = literal(token);
    if (
      value?.kind !== 'literal' ||
      (value.type !== 'number' && !(count === 1 && value.type === 'text'))
    )
      fail(
        'type',
        token,
        count === 1
          ? 'Expected YYYYMMDD as text or an integer.'
          : `Expected a whole number literal for ${type}.`,
      );
    values.push(value.value);
  }
  line.expect(')');
  try {
    return runStudioBuiltin(type, values, () => {});
  } catch (error) {
    valueFailure(error, start);
  }
}

function returnsOnAllPaths(body: readonly Statement[]): boolean {
  return body.some(
    (statement) =>
      statement.kind === 'return' ||
      (statement.kind === 'if' &&
        statement.otherwise &&
        returnsOnAllPaths(statement.body) &&
        returnsOnAllPaths(statement.otherwise)) ||
      (statement.kind === 'case' &&
        statement.choices.at(-1)?.labels.length === 0 &&
        statement.choices.every((choice) => returnsOnAllPaths(choice.body))),
  );
}

function checkPlayDonePosition(body: readonly Statement[], canFinish = true): void {
  for (const [index, statement] of body.entries()) {
    const last = canFinish && index === body.length - 1;
    if (statement.kind === 'if') {
      checkPlayDonePosition(statement.body, last);
      if (statement.otherwise) checkPlayDonePosition(statement.otherwise, last);
    } else if (statement.kind === 'case') {
      for (const choice of statement.choices) checkPlayDonePosition(choice.body, last);
    } else if (statement.kind === 'repeat') {
      checkPlayDonePosition(statement.body, false);
    } else if (!last && statement.kind === 'playDone') {
      fail(
        'syntax',
        statement,
        'Place play done last in the handler or a final if branch, outside repeat blocks.',
      );
    }
  }
}

// The same delimiters and pairing rules apply to saved initial values and
// expressions. Initial values only admit literals and never call user code.
function listEntries<T>(line: SourceLine, open: Token, item: () => T) {
  const close = open.text === '[' ? ']' : ')';
  const values: T[] = [];
  if (line.accept(close)) return { properties: false, values };
  if (close === ']' && line.accept(':')) {
    line.expect(']');
    return { properties: true, values };
  }
  let properties = false;
  do {
    if (values.length >= STUDIO_COLLECTION_LIMIT * (properties ? 2 : 1))
      fail('limit', open, 'Too many list entries.');
    values.push(item());
    if (values.length === 1 && close === ']') properties = line.peek().text === ':';
    if (properties) {
      line.expect(':');
      values.push(item());
    }
  } while (line.accept(','));
  line.expect(close);
  return { properties, values };
}

type ListTextLiteral = BehaviorLocation & { kind: 'literal'; type: 'text'; value: string };
// Preserve the exact source token for each value that can flow to a repeat target.
// Locations are compile-time metadata. They are never part of a movie's saved state.
const listTextLocations = new WeakMap<object, readonly ListTextLiteral[]>();
export function studioInitialListText(property: BehaviorProperty) {
  const value = property.initialValue;
  return typeof value === 'object' ? listTextLocations.get(value) : undefined;
}

function initialList(line: SourceLine, expected?: 'list' | 'propList', depth = 1): LingoList {
  const open = line.peek();
  if (depth > LINGO_LIST_DEPTH) fail('limit', open, 'Lists are nested too deeply.');
  line.expect('[');
  const positions: Token[] = [];
  const { properties, values } = listEntries<ValueResult>(line, open, () => {
    const token = line.peek();
    positions.push(token);
    if (token.text === '[') {
      const nested = initialList(line, undefined, depth + 1);
      return { type: nested.kind, value: nested };
    }
    if (isGeometryType(token.text) || token.text === 'date')
      return { type: token.text, value: objectLiteral(line, token.text) };
    line.take();
    if (token.text === 'VOID') return { type: 'void', value: 'VOID' };
    const entry = literal(token, true);
    if (entry?.kind !== 'literal') fail('type', token, 'Expected a literal list entry.');
    return { type: entry.type, value: entry.value };
  });
  const type = properties ? 'propList' : 'list';
  if (expected && type !== expected) fail('type', open, 'Expected a ' + expected + ' literal.');
  try {
    const list = makeLingoList(type, values);
    if (depth === 1 && !values.some(({ type }) => isLingoListType(type))) {
      const literals: ListTextLiteral[] = [];
      values.forEach((value, i) => {
        if (value.type === 'text' && (!properties || i % 2 === 1) && positions[i].kind === 'string')
          literals.push({
            ...location(positions[i]),
            kind: 'literal',
            type: 'text',
            value: value.value as string,
          });
      });
      listTextLocations.set(list, literals);
    }
    return list;
  } catch (error) {
    valueFailure(error, open);
  }
}

const listReaders = new Set<string>([...studioListReaders, ...studioPropertyReaders]);
const propertyCommands = new Set<string>(studioPropertyCommands);
const propertyReaders = new Set<string>(studioPropertyReaders);
function commandName(name: string) {
  return name === 'setAProp' ? 'setaProp' : name;
}
function datePart(value: unknown) {
  return typeof value === 'string'
    ? studioDateParts.find((part) => part === value.toLowerCase())
    : undefined;
}

function checkDateKey(key: Expression) {
  if (key.type !== 'dynamic' && key.type !== 'text' && key.type !== 'symbol')
    fail('type', key, 'Expected a date property name.');
  if (key.kind === 'literal' && !datePart(key.value))
    fail('type', key, 'Expected year, month, day or seconds.');
}

function listKey(token: Token): Operand {
  if (token.kind !== 'word' || !validStudioSymbol(token.text))
    fail('syntax', token, 'Expected a property name.');
  return { ...location(token), kind: 'literal', type: 'symbol', value: token.text };
}

class Parser {
  private index = 0;
  private readonly spriteGeometryParameters = new Set<string>();
  private eventSpriteGeometry = false;
  private eventPanorama = false;
  private readonly panoramaParameters = new Set<string>();
  private usesSpriteDirectToStage = false;
  private eventSpriteDirectToStage = false;
  private readonly spriteDirectToStageParameters = new Set<string>();
  private eventMediaTrack = false;
  private readonly mediaTrackParameters = new Set<string>();
  private eventSpriteChannel = false;
  private usesMoveableSprite = false;
  private usesSpriteConstraint = false;
  private usesSpriteHits = false;
  private usesBitmaps = false;
  private usesVectors = false;
  private usesTimers = false;
  private readonly directToStageMembers: StudioDirectToStageMember[] = [];
  private usesMediaCues = false;
  private readonly mediaCueMembers: StudioMediaCueMember[] = [];
  private usesRandom = false;
  private usesFloatPrecision = false;
  private usesTraceLoad = false;
  private usesTimeout = false;
  private usesCommandModifier = false;
  private usesFrameTempo = false;
  private parsingAdjustment = false;
  private readonly keyboardReaders = new Set<StateReader>();
  private readonly fieldReaders = new Set<StateReader>();
  private readonly textPointReaders = new Set<StateReader>();
  private readonly fieldScrollReaders = new Set<StateReader>();
  private readonly editShortCutsReaders = new Set<StateReader>();
  private readonly itemDelimiterReaders = new Set<StateReader>();
  private readonly pointerReaders = new Set<StateReader>();
  private readonly keyActivityReaders = new Set<StateReader>();
  private readonly localCallers = new Map<string, Set<StateReader>>();
  private readonly parameters = new Map<string, BehaviorParameter>();
  private readonly properties = new Map<string, BehaviorProperty>();
  private readonly globals = new Map<string, BehaviorProperty>();
  private base?: StudioImport;
  private importsOpen = true;
  private readonly handlers: Handler[] = [];
  private readonly functions = new Map<string, StudioFunction>();
  private readonly imports = new Map<string, StudioImport>();
  private scriptKind?: StudioScriptKind;
  private currentFunction?: StudioFunction;
  private locals = new Map<string, LocalSlot>();
  private nextLocal = 0;
  private repeatDepth = 0;
  // An implicit [] can take its element type from the next insertion.
  // Never infer across control flow or override an explicit local type.
  private pendingEmpty?: { slot: number; initial: Extract<Operand, { kind: 'empty' }> };
  private readingFormula?: 'value' | 'watch';

  constructor(
    private readonly lines: readonly string[],
    private readonly end: BehaviorLocation,
    private readonly contract: CompilerContract,
    private readonly resolveScript?: ResolveScript,
    private readonly attachment?: BehaviorStudioScope,
  ) {}

  // Text supplied by a viewer has no handler, method, import or host-action registry.
  // Share the expression grammar and existing slots, never compile a new script.
  static formula(
    text: string,
    where: BehaviorLocation,
    program: BehaviorProgram,
    scope: ValueScope,
    event: BehaviorEvent['kind'],
    charge: () => void,
    origin: 'value' | 'watch' = 'value',
  ): Expression {
    if (behaviorLineBreak.test(text)) fail('syntax', where, 'Expected one expression.');
    const tokens = tokenize(text, where.line, true, true, charge);
    const parser = new Parser([], where, studioBehaviorLanguageContract());
    parser.readingFormula = origin;
    parser.scriptKind = program.scriptKind;
    parser.locals = new Map(scope.locals);
    if (scope.functionName) {
      parser.currentFunction = program.functions?.find((fn) => fn.name === scope.functionName);
      if (!parser.currentFunction) fail('context', where, 'Missing function scope.');
    }
    for (const parameter of program.parameters) parser.parameters.set(parameter.name, parameter);
    for (const property of program.properties ?? []) parser.properties.set(property.name, property);
    // The movie also carries globals from imports. Only this script's
    // own declarations participate in lexical name lookup.
    for (const global of program.globals ?? [])
      if (scope.globals.includes(global.name)) parser.globals.set(global.name, global);
    const line = new SourceLine(tokens);
    const result = parser.parseStudioExpression(line, event, 0);
    line.finish();
    return result;
  }

  private get extended() {
    return this.contract.repeatCount !== undefined;
  }

  private get studio() {
    return this.contract.version === BEHAVIOR_STUDIO_VERSION;
  }

  // Message accepts a handler body only. Parse the submitted lines directly so
  // neither declarations nor an extra "end" can escape into another handler.
  message(
    event: BehaviorStudioEvent['kind'],
    variables: readonly StudioMessageVariable[],
    globals: readonly BehaviorProperty[],
    expression: boolean,
  ) {
    for (const global of globals) this.globals.set(global.name, global);
    for (const { name } of variables) {
      if (this.globals.has(name)) fail('binding', START, `"${name}" is already a movie global.`);
      this.checkAvailableLocal({ ...START, kind: 'word', text: name });
      this.locals.set(name, { slot: this.nextLocal++, type: 'dynamic' });
    }
    const body: Statement[] = [];
    for (let line = this.nextLine(); line; line = this.nextLine()) {
      if (expression) {
        const where = location(line.peek());
        const value = this.parseExpression(line, event);
        line.finish();
        body.push({ ...where, kind: 'put', value });
      } else {
        const start = line.take();
        body.push(this.parseStatement(line, start, event, 0));
      }
    }
    if (!body.length) fail('syntax', START, 'Enter a command or expression.');
    checkPlayDonePosition(body);
    this.handlers.push({ ...START, kind: event, body });
    return { program: this.parse(), slots: this.locals };
  }

  private readerEvents(readers: Set<StateReader>, flag: ReaderFlag) {
    // Resolve local names after the last declaration, including overrides declared
    // below their caller. Imported functions already carry their own lexical reads.
    for (const [name, callers] of this.localCallers) {
      if (this.functions.has(name) || !findMethod(this.base, name)?.definition[flag]) continue;
      for (const caller of callers) readers.add(caller);
    }
    // Set iteration visits new callers once, even through recursive functions.
    for (const reader of readers) {
      if (typeof reader === 'string') continue;
      reader[flag] = true;
      for (const caller of this.localCallers.get(reader.name) ?? []) readers.add(caller);
    }
    return this.handlers
      .map(({ kind }) => kind)
      .filter((kind): kind is BehaviorStudioEvent['kind'] => readers.has(kind));
  }

  parse(): BehaviorProgram {
    let line = this.nextLine();
    if (this.studio && line && (line.peek().text === 'module' || line.peek().text === 'parent')) {
      this.scriptKind = line.take().text as StudioScriptKind;
      if (this.scriptKind === 'parent' && line.accept('extends')) {
        const target = line.take();
        this.base = { ...this.resolveImport(target, true), alias: 'ancestor', inherited: true };
        this.imports.set('ancestor', this.base);
        for (const property of this.base.program.properties ?? [])
          this.properties.set(property.name, property);
      }
      line.finish();
      line = this.nextLine();
    }
    while (line) {
      const start = line.take();
      const handler =
        start.text === 'on' ||
        (this.studio &&
          start.text.toLowerCase() === 'on' &&
          (studioEventForAlias(line.peek().text) || studioClassicKeyPhase(line.peek().text)));
      if (this.scriptKind && (start.text === 'parameter' || handler))
        fail(
          'context',
          start,
          'Shared scripts define functions without parameters on the script or event handlers.',
        );
      if (this.scriptKind === 'module' && (start.text === 'property' || start.text === 'global'))
        fail('context', start, 'Use a parent script for properties. Modules are stateless.');
      if (start.text !== 'use' && start.text !== 'instance') this.importsOpen = false;
      if (this.studio && (start.text === 'use' || start.text === 'instance'))
        this.parseImport(line, start);
      else if (start.text === 'parameter') this.parseParameter(line, start);
      else if (
        (start.text === 'property' || (this.studio && start.text === 'global')) &&
        this.contract.properties
      )
        this.parseProperty(line, start, this.contract.properties);
      else if (this.studio && start.text === 'function') this.parseFunction(line, start);
      else if (handler) this.parseHandler(line, start);
      else
        fail(
          'syntax',
          start,
          this.extended
            ? 'Expected a parameter, a property or an event handler.'
            : 'Expected a parameter declaration or an event handler.',
        );
      line = this.nextLine();
    }
    if (this.scriptKind && !this.functions.size && !this.base)
      fail('syntax', START, 'A shared script needs at least one function.');
    if (!this.scriptKind && !this.handlers.length)
      fail('syntax', START, 'A Behavior needs at least one event handler.');
    const imports = [...this.imports.values()];
    // Imported declarations participate in the run without leaking into local name lookup.
    const globals = new Map(this.globals);
    for (const { program, id } of imports) {
      for (const entry of program.globals ?? []) {
        const previous = globals.get(entry.name);
        if (previous && !sameBehaviorGlobal(previous, entry))
          fail(
            'binding',
            START,
            `Global "${entry.name}" conflicts with script "${id}". Use the same type and initial value.`,
          );
        globals.set(entry.name, entry);
      }
    }
    if (globals.size > BEHAVIOR_LIMITS.globals)
      fail('limit', START, 'Too many globals across scripts.');
    const dependencies = new Set<string>();
    for (const { id, program } of imports) {
      if (dependencies.has(id)) continue;
      // Preserve every literal's position once, even through a diamond of imports.
      for (const ref of program.directToStageMembers ?? []) {
        if (ref.scriptId && dependencies.has(ref.scriptId)) continue;
        this.directToStageMembers.push(ref.scriptId ? ref : { ...ref, scriptId: id });
      }
      for (const ref of program.mediaCueMembers ?? []) {
        if (ref.scriptId && dependencies.has(ref.scriptId)) continue;
        this.mediaCueMembers.push(ref.scriptId ? ref : { ...ref, scriptId: id });
      }
      dependencies.add(id);
      for (const child of program.dependencies ?? []) dependencies.add(child);
    }
    const contexts = this.contract.contexts.filter((context) =>
      this.handlers.some((handler) => this.contract.events[handler.kind]?.context === context),
    );
    const keyboardReaderEvents = this.readerEvents(this.keyboardReaders, 'usesKeyboard');
    const usesTextPoints = this.readerEvents(this.textPointReaders, 'usesTextPoints').length > 0;
    const usesFieldScroll =
      this.readerEvents(this.fieldScrollReaders, 'usesFieldScroll').length > 0;
    const fieldReaderEvents = this.readerEvents(this.fieldReaders, 'usesFields');
    const editShortCutsReaderEvents = this.readerEvents(
      this.editShortCutsReaders,
      'usesEditShortCuts',
    );
    const itemDelimiterReaderEvents = this.readerEvents(
      this.itemDelimiterReaders,
      'usesItemDelimiter',
    );
    const pointer = this.readerEvents(this.pointerReaders, 'usesPointer').length > 0;
    const keyActivity = this.readerEvents(this.keyActivityReaders, 'usesKeyActivity').length > 0;
    return {
      version: this.contract.version,
      ...(this.studio && { traceSource: this.lines }),
      ...((this.usesTraceLoad || imports.some(({ program }) => program.usesTraceLoad)) && {
        usesTraceLoad: true as const,
      }),
      ...(this.scriptKind && { scriptKind: this.scriptKind }),
      ...(imports.length && { imports, dependencies: [...dependencies] }),
      ...((this.usesCommandModifier ||
        imports.some(({ program }) => program.usesCommandModifier)) && {
        usesCommandModifier: true as const,
      }),
      ...(keyboardReaderEvents.length && {
        usesKeyboard: true as const,
        keyboardReaderEvents,
      }),
      ...(usesTextPoints && { usesTextPoints: true as const }),
      ...(usesFieldScroll && { usesFieldScroll: true as const }),
      ...(fieldReaderEvents.length && { usesFields: true as const, fieldReaderEvents }),
      ...(editShortCutsReaderEvents.length && {
        usesEditShortCuts: true as const,
        editShortCutsReaderEvents,
      }),
      ...(itemDelimiterReaderEvents.length && {
        usesItemDelimiter: true as const,
        itemDelimiterReaderEvents,
      }),
      ...((pointer || keyActivity) && { usesInputState: true as const }),
      ...(pointer && { usesPointer: true as const }),
      ...(keyActivity && { usesKeyActivity: true as const }),
      ...(this.spriteGeometryParameters.size && {
        spriteGeometryParameters: [...this.spriteGeometryParameters],
      }),
      ...(this.eventSpriteGeometry && { eventSpriteGeometry: true as const }),
      ...(this.eventPanorama && { eventPanorama: true as const }),
      ...(this.panoramaParameters.size && { panoramaParameters: [...this.panoramaParameters] }),
      ...(this.usesSpriteDirectToStage && { usesSpriteDirectToStage: true as const }),
      ...(this.eventSpriteDirectToStage && { eventSpriteDirectToStage: true as const }),
      ...(this.spriteDirectToStageParameters.size && {
        spriteDirectToStageParameters: [...this.spriteDirectToStageParameters],
      }),
      ...(this.eventMediaTrack && { eventMediaTrack: true as const }),
      ...(this.mediaTrackParameters.size && {
        mediaTrackParameters: [...this.mediaTrackParameters],
      }),
      ...(this.eventSpriteChannel && { eventSpriteChannel: true as const }),
      ...(this.usesMoveableSprite && { usesMoveableSprite: true as const }),
      ...(this.usesSpriteConstraint && { usesSpriteConstraint: true as const }),
      ...(this.usesSpriteHits && { usesSpriteHits: true as const }),
      ...(this.usesBitmaps && { usesBitmaps: true as const }),
      ...(this.usesVectors && { usesVectors: true as const }),
      ...((this.usesTimers || imports.some(({ program }) => program.usesTimers)) && {
        usesTimers: true as const,
      }),
      ...((this.usesMediaCues || imports.some(({ program }) => program.usesMediaCues)) && {
        usesMediaCues: true as const,
      }),
      ...(this.directToStageMembers.length && {
        usesDirectToStage: true as const,
        directToStageMembers: this.directToStageMembers,
      }),
      ...(this.mediaCueMembers.length && { mediaCueMembers: this.mediaCueMembers }),
      ...((this.usesFloatPrecision ||
        imports.some(({ program }) => program.usesFloatPrecision)) && {
        usesFloatPrecision: true as const,
      }),
      ...((this.usesRandom || imports.some(({ program }) => program.usesRandom)) && {
        usesRandom: true as const,
      }),
      ...((this.usesTimeout || imports.some(({ program }) => program.usesTimeout)) && {
        usesTimeout: true as const,
      }),
      ...((this.usesFrameTempo || imports.some(({ program }) => program.usesFrameTempo)) && {
        usesFrameTempo: true as const,
      }),
      parameters: [...this.parameters.values()],
      contexts,
      handlers: this.handlers,
      ...(this.functions.size ? { functions: [...this.functions.values()] } : {}),
      ...(this.properties.size ? { properties: [...this.properties.values()] } : {}),
      ...(globals.size ? { globals: [...globals.values()] } : {}),
    };
  }

  private resolveImport(target: Token, parent: boolean) {
    const id = stringValue(target);
    if (!id || id.length > 200) fail('binding', target, 'Expected a saved Cast script ID.');
    if (!this.resolveScript) fail('context', target, 'Shared scripts require a Studio project.');
    const program = this.resolveScript(id, target);
    if (program.scriptKind !== (parent ? 'parent' : 'module'))
      fail('context', target, parent ? 'Expected a parent script.' : 'Expected a module.');
    return { id, program };
  }

  private parseImport(line: SourceLine, start: Token) {
    const parent = start.text === 'instance';
    if (!this.importsOpen)
      fail('syntax', start, 'Declare script imports before parameters, properties and functions.');
    if (parent && this.scriptKind)
      fail('context', start, 'Create parent instances in a script with event handlers.');
    if (this.imports.size >= STUDIO_FUNCTION_LIMITS.imports)
      fail('limit', start, 'Too many script imports.');
    const first = line.take();
    if (parent) {
      line.expect('=');
      line.expect('new');
    } else line.expect('as');
    const second = line.take();
    const alias = parent ? first : second;
    const target = parent ? second : first;
    this.checkVariableName(alias, 'alias');
    if (studioReservedBuiltinNames.includes(alias.text))
      fail('syntax', alias, 'A script alias cannot hide a built-in function.');
    const { id, program } = this.resolveImport(target, parent);
    if (parent) {
      // Dotted property keys cannot be declared by user code. They share the original
      // attachment's state budget, transactional write set, snapshots and reset path.
      const properties = new Map((program.properties ?? []).map((p) => [p.name, p]));
      if (properties.size + this.properties.size > this.contract.properties!.limit)
        fail('limit', alias, 'Too many properties across this script and its parent instances.');
      if (line.accept('(') && !line.accept(')')) {
        const initialized = new Set<string>();
        do {
          const key = line.take();
          const property = properties.get(key.text);
          if (!property) fail('binding', key, 'Unknown parent property.');
          if (initialized.has(key.text)) fail('syntax', key, 'Duplicate property initializer.');
          initialized.add(key.text);
          line.expect('=');
          if (isLingoListType(property.type)) {
            properties.set(key.text, {
              ...property,
              initialValue: initialList(line, property.type),
            });
            continue;
          }
          if (isGeometryType(property.type) || property.type === 'date') {
            properties.set(key.text, {
              ...property,
              initialValue: objectLiteral(line, property.type),
            });
            continue;
          }
          const value = line.take();
          const entry = literal(value, this.studio);
          if (entry?.kind !== 'literal' || entry.type !== property.type)
            fail('type', value, 'Expected a matching scalar literal for this parent property.');
          properties.set(key.text, { ...property, initialValue: entry.value });
        } while (line.accept(','));
        line.expect(')');
      }
      for (const property of properties.values()) {
        const name = alias.text + '.' + property.name;
        this.properties.set(name, { ...property, ...location(alias), name });
      }
    }
    line.finish();
    this.imports.set(alias.text, { id, alias: alias.text, program, declaration: location(alias) });
  }

  private nextLine(caseLabel = false): SourceLine | undefined {
    while (this.index < this.lines.length) {
      const source = this.lines[this.index];
      const line = new SourceLine(
        tokenize(source, ++this.index, this.extended, this.studio, undefined, caseLabel),
      );
      if (line.peek().kind !== 'end') return line;
    }
  }

  private parseParameter(line: SourceLine, start: Token): void {
    if (this.handlers.length) fail('syntax', start, 'Declare parameters before the first handler.');
    if (this.parameters.size >= this.contract.limits.parameters)
      fail('limit', start, 'Too many parameters.');
    const name = line.take();
    if (this.imports.has(name.text)) fail('syntax', name, 'Name already used by a script alias.');
    if (name.kind !== 'word' || name.text.includes('.') || this.isReservedVariableName(name.text)) {
      fail('syntax', name, 'Expected a parameter name.');
    }
    if (name.text.length > this.contract.limits.parameterNameLength) {
      fail('limit', name, 'Parameter name is too long.');
    }
    if (this.parameters.has(name.text))
      fail('syntax', name, `Parameter "${name.text}" is already declared.`);
    if (this.properties.has(name.text) || this.globals.has(name.text))
      fail('syntax', name, `"${name.text}" is already declared.`);
    line.expect('as');
    const typeToken = line.take();
    const type = this.contract.parameterTypes.find((type) => type === typeToken.text);
    if (!type) fail('type', typeToken, this.parameterTypeMessage());
    const parameter: BehaviorParameter = { ...location(name), name: name.text, type };
    if (line.accept('=')) {
      const value = line.take();
      if (type === 'node' || type === 'resource') {
        fail('type', value, `Choose a ${type} in each instance's parameters.`);
      }
      const expression = literal(value, this.studio);
      if (expression?.kind !== 'literal' || expression.type !== type) {
        fail('type', value, `Expected a ${type} literal for the default value.`);
      }
      parameter.defaultValue = expression.value;
    }
    line.finish();
    this.parameters.set(parameter.name, parameter);
  }

  private isReservedVariableName(name: string) {
    // Decimal is contextual after "as" so existing variables keep their names.
    return (
      this.contract.keywords.has(name) ||
      this.contract.parameterTypes.some((type) => type !== 'decimal' && type === name)
    );
  }

  private parameterTypeMessage() {
    return this.contract.version === BEHAVIOR_STUDIO_VERSION
      ? 'Expected text, number, decimal or boolean.'
      : 'Expected text, number, boolean, node or resource.';
  }

  private readStudioType(line: SourceLine): StudioValueType {
    const token = line.take();
    if (token.text === 'propList' || (token.text === 'list' && line.peek().text !== 'of'))
      return token.text;
    if (token.text === 'list' || token.text === 'map') {
      line.expect('of');
      const element = line.take();
      const collection = `${token.text} of ${element.text}`;
      if (!isCollectionType(collection))
        fail('type', element, 'Expected text, number, decimal, boolean or symbol.');
      return collection;
    }
    if (
      token.text === 'number' ||
      token.text === 'text' ||
      token.text === 'decimal' ||
      token.text === 'symbol' ||
      token.text === 'boolean'
    )
      return token.text;
    if (isGeometryType(token.text) || token.text === 'date') return token.text;
    fail(
      'type',
      token,
      'Expected a scalar, point, rect, date, list, propList, list of TYPE or map of TYPE.',
    );
  }

  private parseFunction(line: SourceLine, start: Token): void {
    if (this.handlers.length) fail('syntax', start, 'Declare functions before the first handler.');
    const name = line.take();
    this.checkVariableName(name, 'function');
    if (this.functions.has(name.text) || studioReservedBuiltinNames.includes(name.text))
      fail('syntax', name, `Function "${name.text}" is already declared.`);
    const args: StudioFunction['args'] = [];
    line.expect('(');
    if (!line.accept(')')) {
      do {
        const argument = line.take();
        if (args.length >= STUDIO_FUNCTION_LIMITS.arguments)
          fail('limit', argument, 'Too many function arguments.');
        this.checkVariableName(argument, 'argument');
        if (args.some((arg) => arg.name === argument.text))
          fail('syntax', argument, 'Duplicate function argument.');
        line.expect('as');
        args.push({ name: argument.text, slot: this.nextLocal++, type: this.readStudioType(line) });
      } while (line.accept(','));
      line.expect(')');
    }
    line.expect('as');
    const result = this.readStudioType(line);
    line.finish();
    const overridden = findMethod(this.base, name.text)?.definition;
    if (
      overridden &&
      (overridden.result !== result ||
        overridden.args.length !== args.length ||
        args.some((arg, i) => arg.type !== overridden.args[i].type))
    )
      fail('type', name, 'An override must match its inherited argument and result types.');
    const definition: StudioFunction = { name: name.text, args, result, body: [] };
    this.functions.set(name.text, definition);
    this.currentFunction = definition;
    this.locals = new Map(args.map(({ name, slot, type }) => [name, { slot, type }]));
    // Only parent methods can read and write their own properties.
    definition.body = this.parseBlock('frameEntered', 0, 'function').body;
    if (!returnsOnAllPaths(definition.body))
      fail('syntax', name, 'Every path through a function must return a value.');
    this.locals.clear();
    this.currentFunction = undefined;
  }

  private parseProperty(
    line: SourceLine,
    start: Token,
    contract: NonNullable<BehaviorLanguageContract['properties']>,
  ): void {
    if (this.handlers.length) fail('syntax', start, 'Declare properties before the first handler.');
    const global = start.text === 'global';
    const declarations = global ? this.globals : this.properties;
    if (declarations.size >= (global ? BEHAVIOR_LIMITS.globals : contract.limit))
      fail('limit', start, global ? 'Too many globals.' : 'Too many properties.');
    const name = line.take();
    this.checkVariableName(name, global ? 'global' : 'property');
    if (
      this.parameters.has(name.text) ||
      this.properties.has(name.text) ||
      this.globals.has(name.text)
    )
      fail('syntax', name, `"${name.text}" is already declared.`);
    line.expect('as');
    const typeToken = line.peek();
    const declared = this.studio ? this.readStudioType(line) : line.take().text;
    const type =
      this.studio &&
      (isCollectionType(declared) ||
        isLingoListType(declared) ||
        isGeometryType(declared) ||
        declared === 'date' ||
        declared === 'symbol')
        ? declared
        : contract.types.find((type) => type === declared);
    if (!type) fail('type', typeToken, 'Properties require text, number or boolean.');
    line.expect('=');
    if (isLingoListType(type)) {
      const initialValue = initialList(line, type);
      line.finish();
      declarations.set(name.text, { ...location(name), name: name.text, type, initialValue });
      return;
    }
    if (isGeometryType(type) || type === 'date') {
      const initialValue = objectLiteral(line, type);
      line.finish();
      declarations.set(name.text, { ...location(name), name: name.text, type, initialValue });
      return;
    }
    if (isCollectionType(type)) {
      const list = type.startsWith('list');
      line.expect(list ? '[' : '{');
      const items: BehaviorValue[] = [];
      const literals: ListTextLiteral[] = [];
      if (list && line.peek().text !== ']') {
        do {
          const token = line.take();
          const item = literal(token, true);
          if (item?.kind !== 'literal' || type !== 'list of ' + item.type)
            fail('type', token, 'Expected a literal matching the declared list type.');
          items.push(item.value);
          if (item.type === 'text' && token.kind === 'string')
            literals.push({
              ...location(token),
              kind: 'literal',
              type: 'text',
              value: item.value as string,
            });
          if (items.length > STUDIO_COLLECTION_LIMIT)
            fail('limit', token, 'Too many list entries.');
        } while (line.accept(','));
        if (!validCollection(type, items)) fail('limit', name, 'Invalid or oversized list.');
      }
      line.expect(list ? ']' : '}');
      line.finish();
      if (list) listTextLocations.set(items, literals);
      declarations.set(name.text, {
        ...location(name),
        name: name.text,
        type,
        initialValue: list ? items : {},
      });
      return;
    }
    const initial = line.take();
    const expression = literal(initial, this.studio);
    if (expression?.kind !== 'literal' || expression.type !== type)
      fail('type', initial, `Expected a ${type} literal for the initial value.`);
    line.finish();
    declarations.set(name.text, {
      ...location(name),
      name: name.text,
      type,
      initialValue: expression.value,
    });
  }

  private parseHandler(line: SourceLine, start: Token): void {
    const event = line.take();
    const primary = event.text === 'primaryPointer' || event.text === 'primaryKey';
    const callback =
      this.studio &&
      (primary ||
        event.text === 'timer' ||
        event.text === 'spriteTimer' ||
        event.text === 'timeOut') &&
      line.peek().kind !== 'end'
        ? messageName(line.take())
        : undefined;
    if (event.text === 'timeOut' && callback) {
      if (callback === 'timeOut') fail('syntax', event, 'Use on timeOut for the default callback.');
      this.usesTimeout = true;
    }
    if (primary && callback === event.text)
      fail('syntax', event, 'Use an unquoted primary handler for the default callback.');
    line.finish();
    const keyPhase = this.studio ? studioClassicKeyPhase(event.text) : undefined;
    if (keyPhase && this.attachment === 'scene')
      fail('context', event, 'Attach a keyboard handler to a sprite, Cast member, frame or movie.');
    const name = keyPhase
      ? studioScopedKeyEvent(this.attachment)
      : this.studio
        ? (studioEventForAlias(event.text) ?? event.text)
        : event.text;
    if (event.kind === 'word' && name !== 'message' && Object.hasOwn(this.contract.events, name)) {
      const kind = name as NamedEventKind;
      if (
        this.handlers.some(
          (handler) =>
            handler.kind !== 'message' &&
            canonicalHandlerKind(handler.kind) === canonicalHandlerKind(kind) &&
            (!handler.keyPhase || !keyPhase || handler.keyPhase === keyPhase) &&
            (handler.timerHandler ?? handler.primaryHandler ?? kind) === (callback ?? kind),
        )
      ) {
        fail('syntax', event, 'This event already has a handler.');
      }
      const body = this.parseBlock(kind, 0, undefined, false, keyPhase).body;
      if (this.studio) checkPlayDonePosition(body);
      this.handlers.push({
        ...location(start),
        kind,
        ...(keyPhase && { keyPhase }),
        ...(callback && (primary ? { primaryHandler: callback } : { timerHandler: callback })),
        body,
      });
      return;
    }
    if (this.contract.version === BEHAVIOR_STUDIO_VERSION)
      fail('syntax', event, 'Expected a sprite, contact or frame event.');
    if (event.kind !== 'string')
      fail(
        'syntax',
        event,
        this.contract.events.run
          ? 'Expected run, connectionAdded, queueChanged or a quoted message name.'
          : 'Expected connectionAdded, queueChanged or a quoted message name.',
      );
    const message = messageName(event);
    if (this.handlers.some((handler) => handler.kind === 'message' && handler.name === message)) {
      fail('syntax', event, 'This message already has a handler.');
    }
    this.handlers.push({
      ...location(start),
      kind: 'message',
      name: message,
      body: this.parseBlock('message', 0).body,
    });
  }

  private parseBlock(
    event: BehaviorEvent['kind'],
    depth: number,
    endKeyword?: 'if' | 'repeat' | 'function',
    allowElse = false,
    keyPhase?: 'down' | 'up',
  ): { body: Statement[]; alternative?: SourceLine } {
    const body: Statement[] = [];
    const ending = endKeyword ? `end ${endKeyword}` : 'end';
    const alias = !endKeyword && this.studio && (keyPhase || studioAliasForEvent(event));
    const enclosingLocals = this.locals;
    this.locals = new Map(enclosingLocals);
    try {
      let line = this.nextLine();
      while (line) {
        const start = line.take();
        if (start.text === 'end' || (alias && start.text.toLowerCase() === 'end')) {
          if (endKeyword) line.expect(endKeyword);
          if (
            alias &&
            (keyPhase
              ? studioClassicKeyPhase(line.peek().text) === keyPhase
              : studioEventForAlias(line.peek().text) === event)
          )
            line.take();
          line.finish();
          return { body };
        }
        if (this.extended && allowElse && start.text === 'else') {
          if (!this.studio) line.finish();
          return { body, alternative: line };
        }
        if (start.text === 'on')
          fail('syntax', start, `Expected "${ending}" before the next handler.`);
        body.push(this.scopedStatement(line, start, event, depth, allowElse ? 'then' : 'block'));
        line = this.nextLine();
      }
      fail('syntax', this.end, `Expected "${ending}" before the end of the source.`);
    } finally {
      this.locals = enclosingLocals;
    }
  }

  private scopedStatement(
    line: SourceLine,
    start: Token,
    event: BehaviorEvent['kind'],
    depth: number,
    context: 'then' | 'block' | 'inline' = 'block',
  ) {
    const before = this.nextLocal;
    const statement = this.parseStatement(line, start, event, depth, context);
    if (this.studio) debugScopes.set(statement, { slots: this.locals, before });
    return statement;
  }

  private inlineStatement(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    depth: number,
    sameLine: boolean,
  ): Statement {
    const enclosing = this.locals;
    const here = this.index;
    const start = line.take();
    if (start.kind === 'end') fail('syntax', start, 'Expected a statement.');
    this.locals = new Map(enclosing);
    try {
      const statement = this.scopedStatement(line, start, event, depth, 'inline');
      if (sameLine) statement.inline = true;
      if (this.index !== here)
        fail('syntax', start, 'Start a multi-line block on a separate line.');
      return statement;
    } finally {
      this.pendingEmpty = undefined;
      this.locals = enclosing;
    }
  }

  private parseIf(
    line: SourceLine,
    start: Token,
    event: BehaviorEvent['kind'],
    depth: number,
    context: 'then' | 'block' | 'inline' | 'chain',
  ): Extract<Statement, { kind: 'if' }> {
    const chained = context === 'chain';
    if (depth >= this.contract.limits.nestingDepth)
      fail(
        'limit',
        start,
        this.extended ? 'Too many nested blocks.' : 'Too many nested if blocks.',
      );
    const conditions = this.parseConditions(line, event);
    line.expect('then');
    const result: Extract<Statement, { kind: 'if' }> = {
      ...location(start),
      kind: 'if',
      conditions,
      body: [],
    };
    let alternative: SourceLine | undefined;
    if (this.studio && line.peek().kind !== 'end') {
      result.body = [this.inlineStatement(line.beforeElse(), event, depth + 1, true)];
      if (line.accept('else')) {
        result.otherwise = [this.inlineStatement(line, event, depth + 1, true)];
        if (!chained) return result;
      } else if (context === 'inline') return result;
      else {
        // Do not steal a surrounding block's else from an existing one-line
        // loop guard. A single-line if is otherwise complete on its own.
        const position = this.index;
        const next = this.nextLine();
        const control = result.body[0].kind;
        if (
          next?.peek().text === 'else' &&
          (context !== 'then' ||
            next.peek(1).kind !== 'end' ||
            (control !== 'exitRepeat' && control !== 'nextRepeat'))
        ) {
          next.take();
          alternative = next;
        } else {
          this.index = position;
          if (!chained) return result;
        }
      }
    } else {
      line.finish();
      const branch = this.parseBlock(event, depth + 1, 'if', true);
      result.body = branch.body;
      alternative = branch.alternative;
      if (!alternative) return result;
    }
    if (alternative?.peek().text === 'if') {
      const before = this.nextLocal;
      const child = this.parseIf(alternative, alternative.take(), event, depth + 1, 'chain');
      debugScopes.set(child, { slots: this.locals, before });
      result.otherwise = [child];
    } else if (alternative && alternative.peek().kind === 'end') {
      result.otherwise = this.parseBlock(event, depth + 1, 'if').body;
    } else {
      if (alternative)
        result.otherwise = [this.inlineStatement(alternative, event, depth + 1, false)];
      const end = this.nextLine();
      if (!end) fail('syntax', this.end, 'Expected "end if" before the end of the source.');
      end.expect('end');
      end.expect('if');
      end.finish();
    }
    return result;
  }

  private parseCase(
    line: SourceLine,
    start: Token,
    event: BehaviorEvent['kind'],
    depth: number,
  ): Statement {
    if (depth >= this.contract.limits.nestingDepth) fail('limit', start, 'Too many nested blocks.');
    const readChoice = (part: SourceLine) => {
      part.conditional = true;
      const value = this.parseExpression(part, event);
      part.conditional = false;
      if (isCollectionType(value.type) || isLingoListType(value.type))
        fail('type', value, 'Compare collection entries or counts individually.');
      return value;
    };
    const selector = readChoice(line);
    // Director also accepts "case x" with "of 1:" on each label line.
    const prefix = !line.accept('of');
    line.finish();
    const enclosing = this.locals;
    const choices: CaseChoice[] = [];
    let choice: CaseChoice | undefined;
    let single = false;
    try {
      for (let part = this.nextLine(true); part; part = this.nextLine(true)) {
        const first = part.peek();
        const fallback = first.text === 'otherwise' && !['=', '['].includes(part.peek(1).text);
        const ending = first.text === 'end' && part.peek(1).text === 'case';
        if (ending || fallback || part.hasLabel()) {
          if (choice && !choice.body.length)
            fail('syntax', first, 'Expected a statement after the case label.');
          if (ending) {
            part.expect('end');
            part.expect('case');
            part.finish();
            if (!choices.length) fail('syntax', first, 'Expected a case label.');
            return { ...location(start), kind: 'case', selector, choices };
          }
          if (choice && !choice.labels.length)
            fail('syntax', first, 'Place otherwise once at the end of the case.');
          this.locals = new Map(enclosing);
          this.pendingEmpty = undefined;
          choice = { labels: [], body: [] };
          if (fallback) {
            if (!choices.length) fail('syntax', first, 'Expected a case label before otherwise.');
            part.take();
            part.accept(':');
          } else {
            if (prefix) part.expect('of');
            do {
              choice.labels.push(readChoice(part));
            } while (part.accept(','));
            part.expect(':');
          }
          choices.push(choice);
          single = part.peek().kind !== 'end';
          if (single) choice.body.push(this.inlineStatement(part, event, depth + 1, false));
          continue;
        }
        if (first.text === 'on' || first.text === 'end')
          fail('syntax', first, 'Expected "end case".');
        if (!choice || single) fail('syntax', first, 'Expected a case label or "end case".');
        choice.body.push(this.scopedStatement(part, part.take(), event, depth + 1));
      }
      fail('syntax', this.end, 'Expected "end case" before the end of the source.');
    } finally {
      this.pendingEmpty = undefined;
      this.locals = enclosing;
    }
  }

  private parseInvocation(line: SourceLine, start: Token, event: BehaviorEvent['kind']): Statement {
    const method = this.parseExpression(line, event, 'text');
    line.expect(',');
    const broadcast = line.accept('[');
    const receivers: string[] = [];
    if (!broadcast || !line.accept(']')) {
      do {
        const receiver = line.take();
        const imported = this.imports.get(receiver.text);
        if (
          receiver.kind !== 'word' ||
          !imported ||
          imported.inherited ||
          imported.program.scriptKind !== 'parent'
        )
          fail('binding', receiver, 'Expected a declared parent instance.');
        if (receivers.length >= STUDIO_FUNCTION_LIMITS.imports)
          fail('limit', receiver, 'Too many method receivers.');
        receivers.push(receiver.text);
      } while (broadcast && line.accept(','));
      if (broadcast) line.expect(']');
    }
    const args: Expression[] = [];
    while (line.accept(',')) {
      if (args.length >= STUDIO_FUNCTION_LIMITS.arguments)
        fail('limit', line.peek(), 'Too many function arguments.');
      args.push(this.parseExpression(line, event));
    }
    line.finish();
    const ancestor = start.text === 'callAncestor';
    for (const alias of receivers) {
      const receiver = this.imports.get(alias)!;
      const owner = ancestor ? baseOf(receiver.program) : receiver;
      if (!this.keyboardReaders.has(event) && invokesReader(owner, method, args, 'usesKeyboard'))
        this.keyboardReaders.add(event);
      if (
        !this.fieldScrollReaders.has(event) &&
        invokesReader(owner, method, args, 'usesFieldScroll')
      )
        this.fieldScrollReaders.add(event);
      if (!this.textPointReaders.has(event) && invokesReader(owner, method, args, 'usesTextPoints'))
        this.textPointReaders.add(event);
      if (!this.fieldReaders.has(event) && invokesReader(owner, method, args, 'usesFields'))
        this.fieldReaders.add(event);
      if (
        !this.editShortCutsReaders.has(event) &&
        invokesReader(owner, method, args, 'usesEditShortCuts')
      )
        this.editShortCutsReaders.add(event);
      if (
        !this.itemDelimiterReaders.has(event) &&
        invokesReader(owner, method, args, 'usesItemDelimiter')
      )
        this.itemDelimiterReaders.add(event);
      if (invokesReader(owner, method, args, 'usesPointer')) this.pointerReaders.add(event);
      if (invokesReader(owner, method, args, 'usesKeyActivity')) this.keyActivityReaders.add(event);
    }
    return {
      ...location(start),
      kind: 'invoke',
      ancestor,
      method,
      receivers,
      args,
      broadcast,
    };
  }

  private parseRepeat(
    line: SourceLine,
    start: Token,
    event: BehaviorEvent['kind'],
    depth: number,
  ): Statement {
    if (depth >= this.contract.limits.nestingDepth) fail('limit', start, 'Too many nested blocks.');
    let plan: RepeatPlan;
    // In saved scripts "with" and "while" may already be ordinary variables or calls.
    if (
      this.studio &&
      line.peek().text === 'with' &&
      line.peek(1).kind === 'word' &&
      ['=', 'in'].includes(line.peek(2).text)
    ) {
      line.take();
      const name = line.take();
      if (line.accept('in')) {
        const source = this.parseExpression(line, event);
        if (
          source.type !== 'dynamic' &&
          !isLingoListType(source.type) &&
          !source.type.startsWith('list of ')
        )
          fail('type', source, 'Expected a list or property list after in.');
        const target = this.repeatTarget(line, event, name, 'dynamic');
        if (
          source.type.startsWith('list of ') &&
          target.type !== 'dynamic' &&
          source.type !== 'list of ' + target.type
        )
          fail('type', name, 'The loop variable must match the list item type.');
        plan = { kind: 'items', target, source };
      } else {
        line.expect('=');
        const first = this.parseExpression(line, event, 'number');
        const descending = line.accept('down');
        line.expect('to');
        const last = this.parseExpression(line, event, 'number');
        const target = this.repeatTarget(line, event, name, 'number');
        plan = { kind: 'range', target, first, last, descending };
      }
    } else if (
      this.studio &&
      line.peek().text === 'while' &&
      !this.startsNamedOperand(line, 'while')
    ) {
      line.take();
      plan = { kind: 'while', conditions: this.parseConditions(line, event) };
    } else {
      const count = this.parseExpression(line, event, 'number');
      if (count.kind === 'literal')
        integerInRange(count.value, this.contract.repeatCount!, start, 'Repeat count');
      plan = { kind: 'count', count };
    }
    line.finish();
    this.repeatDepth++;
    try {
      return {
        ...location(start),
        kind: 'repeat',
        plan,
        body: this.parseBlock(event, depth + 1, 'repeat').body,
      };
    } finally {
      this.repeatDepth--;
    }
  }

  private repeatTarget(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    name: Token,
    type: 'number' | 'dynamic',
  ): RepeatTarget {
    if (!this.hasVariable(name.text)) {
      this.checkAvailableLocal(name);
      const slot = this.nextLocal++;
      this.locals.set(name.text, { type, slot });
      return { kind: 'local', slot, type, declare: true };
    }
    const target = this.parseOperand(line, event, name);
    if (target.kind !== 'local' && target.kind !== 'property' && target.kind !== 'global')
      fail('context', name, 'A loop needs a writable variable.');
    if (type === 'number' && target.type !== 'number' && target.type !== 'dynamic')
      fail('type', name, 'A range needs a number variable.');
    if (target.kind === 'local') return target;
    return { kind: target.kind, name: target.name, type: target.type };
  }

  private repeatControl(line: SourceLine, start: Token): Statement {
    if (!this.repeatDepth) fail('context', start, 'Use this command inside a repeat block.');
    line.expect('repeat');
    line.finish();
    return {
      ...location(start),
      kind: start.text === 'exit' ? 'exitRepeat' : 'nextRepeat',
    };
  }

  private parseStatement(
    line: SourceLine,
    start: Token,
    event: BehaviorEvent['kind'],
    depth: number,
    context: 'then' | 'block' | 'inline' = 'block',
  ): Statement {
    const where = location(start);
    const pending = this.pendingEmpty;
    this.pendingEmpty = undefined;
    if (
      this.studio &&
      line.peek().kind === 'end' &&
      studioVariableCommands.some((name) => name === start.text)
    ) {
      // Capture lexical slots here. The runtime's map can still contain
      // values from a closed branch or iteration.
      return start.text === 'showGlobals'
        ? { ...where, kind: 'showGlobals' }
        : { ...where, kind: 'showLocals', locals: [...this.locals] };
    }
    if (this.studio && (start.text === 'pass' || start.text === 'stopEvent')) {
      if (
        this.currentFunction ||
        (!isStudioMessageEvent(event) &&
          !isStudioPointerEvent(event) &&
          !isStudioKeyEvent(event) &&
          !isStudioMediaEvent(event) &&
          !isStudioPanoramaEvent(event))
      )
        fail(
          'context',
          start,
          `${start.text} requires a Studio message, pointer, key, media or panorama handler.`,
        );
      line.finish();
      return { ...where, kind: start.text };
    }
    if (
      this.studio &&
      start.text === 'clearGlobals' &&
      (!this.currentFunction || this.scriptKind === 'parent')
    ) {
      line.finish();
      return { ...where, kind: 'clearGlobals' };
    }
    if (
      this.studio &&
      !this.currentFunction &&
      (start.text === 'call' || start.text === 'callAncestor')
    )
      return this.parseInvocation(line, start, event);
    if (this.studio) {
      const prefix =
        (isStudioListCommand(start.text) || propertyCommands.has(start.text)) &&
        (start.text !== 'add' || line.peek().text !== 'body' || line.peek(1).text === ',');
      const destination = start.text === 'set' || prefix ? line.peek() : start;
      if (
        this.structuredReceiver(destination) &&
        (prefix ||
          destination.text.includes('.') ||
          ['[', '.'].includes(line.peek(start.text === 'set' ? 1 : 0).text))
      ) {
        if (destination !== start) line.take();
        return this.parseStructuredCommand(
          line,
          event,
          start,
          destination,
          prefix ? start.text : undefined,
        );
      }
      if (start.text === 'deleteProp' && line.peek(1).text === ',')
        return this.parseListCommand(
          line,
          event,
          start,
          line.take(),
          'deleteAt',
          'prefix',
          pending,
        );
      // A comma distinguishes Lingo's add command from adding a physics body.
      if (
        isStudioListCommand(start.text) &&
        (start.text !== 'add' || line.peek(1).text === ',') &&
        line.peek().text !== '=' &&
        line.peek().text !== '['
      ) {
        return this.parseListCommand(
          line,
          event,
          start,
          line.take(),
          start.text,
          'prefix',
          pending,
        );
      }
      const [receiver, member, extra] = start.text.split('.');
      const method = member === 'deleteProp' ? 'deleteAt' : member;
      if (method && extra === undefined && isStudioListCommand(method) && line.peek().text === '(')
        return this.parseListCommand(
          line,
          event,
          start,
          { ...start, text: receiver },
          method,
          'method',
          pending,
        );
      const set = start.text === 'set';
      const variable = set ? line.peek() : start;
      const next = line.peek(set ? 1 : 0).text;
      if (variable.kind === 'word' && next === '[' && this.hasVariable(variable.text)) {
        if (set) line.take();
        return this.parseListCommand(line, event, start, variable, 'setAt', 'index', pending);
      }
      if (variable.kind === 'word' && next === '=') {
        if (set) line.take();
        line.expect('=');
        return this.parseVariableAssignment(line, event, start, variable);
      }
    }
    if (
      this.studio &&
      (start.text === 'exit' || start.text === 'next') &&
      line.peek().text === 'repeat'
    )
      return this.repeatControl(line, start);
    if (this.studio && start.text === 'put') return this.parsePut(line, start, event);
    if (
      this.studio &&
      (start.text === 'the' || (start.text === 'set' && line.peek().text === 'the'))
    ) {
      const field = line.peek(start.text === 'set' ? 1 : 0);
      if (field.kind === 'word' && Object.hasOwn(studioTimeoutProperties, field.text)) {
        const property = field.text as TimeoutProperty;
        if (property === 'pauseState')
          fail('context', field, 'Use pause or continue to change the movie pause state.');
        if (this.currentFunction)
          fail('context', field, 'Change inactivity settings in a Studio event handler.');
        if (start.text === 'set') line.take();
        line.take();
        line.expect(start.text === 'set' ? 'to' : '=');
        const value = this.parseExpression(line, event, studioTimeoutProperties[property]);
        line.finish();
        if (value.kind === 'literal') checkedTimeoutValue(property, value.value, value);
        this.usesTimeout = true;
        return { ...where, kind: 'setTimeoutProperty', property, value };
      }
      if (field.kind === 'word' && Object.hasOwn(studioTraceProperties, field.text)) {
        const property = field.text as keyof StudioTraceSettings;
        if (property === 'traceLoad') this.usesTraceLoad = true;
        if (start.text === 'set') line.take();
        line.take();
        line.expect(start.text === 'set' ? 'to' : '=');
        const value = this.parseExpression(line, event, studioTraceProperties[property]);
        line.finish();
        if (value.kind === 'literal') checkedTraceSetting(property, value.value, value);
        return { ...where, kind: 'writeTrace', property, value };
      }
    }
    // Keep the existing vector command "delete point N of path ..." separate.
    if (
      this.studio &&
      start.text === 'delete' &&
      (line.peek().text !== 'point' || line.peek(1).text === '.')
    )
      return this.parseTextWrite(line, start, event, 'delete', {
        ...where,
        kind: 'literal',
        type: 'text',
        value: '',
      });
    if (this.currentFunction) {
      if (start.text === 'return') {
        const value = this.parseExpression(line, event, this.currentFunction.result);
        line.finish();
        return { ...where, kind: 'return', value };
      }
      if (start.text === 'set') {
        const name = line.take();
        const variable = this.locals.get(name.text);
        const global = this.scriptKind === 'parent' && this.globals.get(name.text);
        const property = global || (this.scriptKind === 'parent' && this.properties.get(name.text));
        if (!variable && property) {
          line.expect('to');
          const value = this.parseExpression(line, event, property.type);
          line.finish();
          return {
            ...where,
            kind: global ? 'writeGlobal' : 'writeProperty',
            name: name.text,
            value,
          };
        }
        if (!variable && this.canInferSetLocal(name) && line.accept('to'))
          return this.parseVariableAssignment(line, event, start, name);
        if (!variable)
          fail('context', name, 'A function can only assign its own locals and arguments.');
        line.expect('to');
        const value = this.parseExpression(
          line,
          event,
          variable.type === 'dynamic' ? undefined : variable.type,
        );
        line.finish();
        return {
          ...where,
          kind: 'writeLocal',
          slot: variable.slot,
          value,
          ...(variable.type === 'dynamic' && { dynamic: true as const }),
        };
      }
      if (!['if', 'case', 'repeat', 'local'].includes(start.text))
        fail(
          'context',
          start,
          'A function can only compute a result from its arguments and locals.',
        );
    }
    if (this.studio) {
      const verb = start.text,
        noun = line.peek().text;
      const property =
        verb === 'the' ? noun : verb === 'set' && noun === 'the' ? line.peek(1).text : undefined;
      if ((verb === 'pause' || verb === 'continue') && line.peek().kind === 'end') {
        this.actionArguments(verb === 'pause' ? 'holdScore' : 'playScore', event, start);
        this.usesTimeout = true;
        return {
          ...where,
          kind: 'setTimeoutProperty',
          property: 'pauseState',
          value: { ...where, kind: 'literal', type: 'boolean', value: verb === 'pause' },
        };
      }
      if (property === 'itemDelimiter') {
        if (verb === 'set') line.take();
        line.take();
        line.expect(verb === 'set' ? 'to' : '=');
        return this.parseDelimiter(line, start, event);
      }
      if (property === 'floatPrecision' || property === 'randomSeed') {
        if (verb === 'set') line.take();
        line.take();
        line.expect(verb === 'set' ? 'to' : '=');
        if (property === 'floatPrecision') {
          this.usesFloatPrecision = true;
          const args = this.actionArguments('setFloatPrecision', event, start);
          const precision = this.parseExpression(line, event, args.precision);
          if (precision.kind === 'literal') checkedPrecision(precision.value, precision);
          line.finish();
          return { ...where, kind: 'setFloatPrecision', precision };
        }
        this.usesRandom = true;
        const args = this.actionArguments('setRandomSeed', event, start);
        const seed = this.parseExpression(line, event, args.seed);
        if (seed.kind === 'literal')
          integerInRange(seed.value, 0xffffffff, seed, 'The random seed');
        line.finish();
        return { ...where, kind: 'setRandomSeed', seed };
      }
      if (verb === 'startTimer') {
        this.actionArguments('resetElapsedTimer', event, start);
        line.finish();
        return { ...where, kind: 'resetElapsedTimer' };
      }
      if (
        ((verb === 'create' || verb === 'copy') && noun === 'vector') ||
        (verb === 'add' && (noun === 'path' || noun === 'point')) ||
        (verb === 'delete' && noun === 'point') ||
        (verb === 'set' &&
          line.peek(1).text !== 'to' &&
          ['closed', 'point', 'inHandle', 'outHandle', 'stroke', 'fill'].includes(noun))
      ) {
        this.usesVectors = true;
        const action = this.parseVectorWrite(line, event, start);
        line.finish();
        return { ...where, ...action };
      }
    }
    switch (start.text) {
      case 'if':
        return this.parseIf(line, start, event, depth, context);
      case 'case':
        if (this.studio) return this.parseCase(line, start, event, depth);
        break;
      case 'rename': {
        const args = this.actionArguments('rename', event, start);
        const target = this.parseExpression(line, event, args.target);
        line.expect('to');
        const title = this.parseExpression(line, event, args.title);
        line.finish();
        return { ...where, kind: 'rename', target, title };
      }
      case 'send': {
        if (this.contract.version === BEHAVIOR_STUDIO_VERSION)
          return this.parseSpriteSend(line, event, start);
        const args = this.actionArguments('send', event, start);
        const message = messageName(line.take());
        line.expect('to');
        line.expect('node');
        const target = this.parseExpression(line, event, args.target);
        let delay: Expression | undefined;
        const maxDelay = this.contract.delayedSendSeconds;
        const delayType = this.contract.actions.send?.optionalArguments?.seconds;
        if (maxDelay !== undefined && delayType && line.accept('after')) {
          delay = this.parseExpression(line, event, delayType);
          if (delay.kind === 'literal')
            integerInRange(delay.value, maxDelay, delay, 'Message delay in seconds');
        }
        line.finish();
        return { ...where, kind: 'send', target, message, ...(delay ? { delay } : {}) };
      }
      case 'open': {
        const args = this.actionArguments('openReserve', event, start);
        line.expect('reserve');
        line.expect('slot');
        line.expect('using');
        line.expect('resource');
        const resource = this.parseExpression(line, event, args.staffing);
        line.finish();
        return { ...where, kind: 'openReserve', resource };
      }
      case 'create': {
        if (this.studio && line.peek().text === 'bitmap')
          return this.parseBitmapWrite(line, event, start);
        if (line.accept('scene')) {
          const args = this.actionArguments('createScene', event, start);
          const name = this.parseExpression(line, event, args.name);
          line.expect('frames');
          const frameCount = this.parseExpression(line, event, args.frameCount);
          line.finish();
          return { ...where, kind: 'createScene', name, frameCount };
        }
        const args = this.actionArguments('createNode', event, start);
        line.expect('node');
        const nodeType = this.parseExpression(line, event, args.type);
        line.expect('named');
        const title = this.parseExpression(line, event, args.title);
        line.expect('at');
        const x = this.parseExpression(line, event, args.x);
        const y = this.parseExpression(line, event, args.y);
        line.expect('as');
        const name = line.take();
        this.checkAvailableLocal(name);
        line.finish();
        const slot = this.nextLocal++;
        this.locals.set(name.text, { slot, type: 'node' });
        return { ...where, kind: 'createNode', slot, nodeType, title, x, y };
      }
      case 'connect': {
        const args = this.actionArguments('connectNodes', event, start);
        const source = this.parseExpression(line, event, args.source);
        line.expect('to');
        const target = this.parseExpression(line, event, args.target);
        line.finish();
        return { ...where, kind: 'connectNodes', source, target };
      }
      case 'erase': {
        if (!this.studio) break;
        const args = this.actionArguments('eraseDrawing', event, start);
        line.expect('drawing');
        const name = this.parseExpression(line, event, args.name);
        if (name.kind === 'literal') drawingName(name.value, name);
        line.finish();
        return { ...where, kind: 'eraseDrawing', name };
      }
      case 'copy':
      case 'fill':
        if (this.studio) return this.parseBitmapWrite(line, event, start);
        break;
      case 'draw': {
        if (this.studio && line.peek(1).text === 'on' && line.peek(2).text === 'bitmap')
          return this.parseBitmapWrite(line, event, start);
        if (this.studio) return this.parseStageDrawing(line, event, start);
        const shape = line.take();
        if (shape.text !== 'line' && shape.text !== 'rectangle')
          fail('syntax', shape, 'Expected line or rectangle.');
        const kind = shape.text === 'line' ? 'drawLine' : 'drawRectangle';
        const args = this.actionArguments(kind, event, start);
        line.expect('from');
        const x1 = this.parseExpression(line, event, args.x1);
        const y1 = this.parseExpression(line, event, args.y1);
        line.expect('to');
        const x2 = this.parseExpression(line, event, args.x2);
        const y2 = this.parseExpression(line, event, args.y2);
        line.expect('color');
        const color = this.parseExpression(line, event, args.ink);
        line.expect('width');
        const width = this.parseExpression(line, event, args.thickness);
        line.finish();
        return { ...where, kind, from: [x1, y1], to: [x2, y2], color, width };
      }
      case 'export': {
        const args = this.actionArguments('exportVideo', event, start);
        line.expect('video');
        line.expect('from');
        const source = this.parseExpression(line, event, args.source);
        line.finish();
        return { ...where, kind: 'exportVideo', source };
      }
      case 'signal': {
        if (this.contract.version !== BEHAVIOR_STUDIO_VERSION) break;
        const args = this.actionArguments('signalScore', event, start);
        line.expect('score');
        const name = this.parseExpression(line, event, args.name);
        if (name.kind === 'literal') signalName(name.value, name, 'A Score signal name');
        line.finish();
        return { ...where, kind: 'signalScore', name };
      }
      case 'start': {
        if (!this.studio) break;
        this.actionArguments('startTimer', event, start);
        line.expect('timer');
        const name = this.parseTimerName(line, event);
        const repeating = line.accept('every');
        if (!repeating) line.expect('after');
        const periodMs = this.parseTimerPeriod(line, event);
        let target: StudioBindingTarget | undefined;
        let instance: string | undefined;
        if (line.accept('to')) {
          if (line.accept('instance')) {
            const alias = line.take();
            if (this.contract.events[event]?.context !== 'studio-movie')
              fail('context', alias, 'Start an instance timer from a movie script.');
            const receiver = this.imports.get(alias.text);
            if (alias.kind !== 'word' || receiver?.program.scriptKind !== 'parent')
              fail('binding', alias, 'Expected a declared parent instance.');
            // Observe only the input categories reachable by a child callback.
            for (const fn of studioTimerInstanceMethods(receiver.program)) {
              if (fn.usesTextPoints) this.textPointReaders.add(event);
              if (fn.usesFieldScroll) this.fieldScrollReaders.add(event);
              if (fn.usesPointer) this.pointerReaders.add(event);
              if (fn.usesKeyActivity) this.keyActivityReaders.add(event);
            }
            instance = alias.text;
          } else {
            line.expect('sprite');
            target = this.studioBindingTarget(this.parseExpression(line, event, 'text'), 'sprite');
          }
        }
        const handler = line.accept('handler') ? this.parseTimerHandler(line, event) : undefined;
        if (instance && !handler)
          fail('syntax', line.peek(), 'Choose a handler for this instance timer.');
        const persistent = line.accept('persistent');
        line.finish();
        return {
          ...where,
          kind: 'startTimer',
          name,
          periodMs,
          repeating,
          persistent,
          ...(target && { target }),
          ...(instance && { instance }),
          ...(handler && { handler }),
        };
      }
      case 'scrollByLine':
      case 'scrollByPage':
        return this.parseFieldScroll(line, event, start, start.text);
      case 'select': {
        if (!this.studio) break;
        const token = line.take();
        const chunk = Object.values(studioMouseSelections).find(
          ({ chunk }) => chunk === token.text,
        )?.chunk;
        if (token.kind !== 'word' || !chunk)
          fail(
            'syntax',
            token,
            'Expected mouseChar, mouseWord, mouseLine, mouseParagraph, mouseItem or mouseField.',
          );
        line.finish();
        this.pointerReaders.add(event);
        this.fieldReaders.add(event);
        if (chunk === 'mouseItem') this.itemDelimiterReaders.add(event);
        return { ...where, kind: 'selectMouse', chunk };
      }
      case 'flushInputEvents':
        this.actionArguments('flushInputEvents', event, start);
        line.expect('(');
        line.expect(')');
        line.finish();
        return { ...where, kind: 'flushInputEvents' };
      case 'cancel': {
        if (!this.studio) break;
        if (line.accept('timeout')) {
          this.actionArguments('cancelTimeout', event, start);
          line.finish();
          return { ...where, kind: 'cancelTimeout' };
        }
        this.actionArguments('cancelTimer', event, start);
        line.expect('timer');
        const name = this.parseTimerName(line, event);
        line.finish();
        return { ...where, kind: 'cancelTimer', name };
      }
      case 'highlight': {
        if (this.contract.version !== BEHAVIOR_STUDIO_VERSION) break;
        const args = this.actionArguments('highlightSprite', event, start);
        line.expect('sprite');
        line.expect('with');
        const color = this.parseExpression(line, event, args.color);
        if (color.kind === 'literal') stageColor(color.value, color);
        line.expect('for');
        const durationTicks = this.parseExpression(line, event, args.duration);
        if (durationTicks.kind === 'literal')
          spriteHighlightDuration(durationTicks.value, durationTicks);
        line.expect('ticks');
        line.finish();
        return { ...where, kind: 'highlightSprite', color, durationTicks };
      }
      case 'clear': {
        if (!this.studio) break;
        this.actionArguments('clearSpriteConstraint', event, start);
        line.expect('constraint');
        line.expect('of');
        line.expect('sprite');
        line.finish();
        return { ...where, kind: 'setSpriteConstraint' };
      }
      case 'setTrackEnabled': {
        if (!this.studio) break;
        const args = this.actionArguments('setTrackEnabled', event, start);
        line.expect('sprite');
        const target = this.mediaSpriteTarget(
          this.parseExpression(line, event, args.target),
          'track',
        );
        const track = this.stageArgument(line, event, args.track, mediaTrackNumber);
        const enabled = this.parseExpression(line, event, args.enabled);
        line.finish();
        return { ...where, kind: 'setTrackEnabled', target, track, enabled };
      }
      case 'enableHotspot': {
        if (!this.studio) break;
        const args = this.actionArguments('enableHotspot', event, start);
        line.expect('sprite');
        const target = this.mediaSpriteTarget(
          this.parseExpression(line, event, args.target),
          'panorama',
        );
        const id = this.stageArgument(line, event, args.hotspotId, hotspotId);
        const enabled = this.parseExpression(line, event, args.enabled);
        line.finish();
        return { ...where, kind: 'enableHotspot', target, hotspotId: id, enabled };
      }
      case 'cancelNavigation': {
        if (!this.studio) break;
        this.actionArguments('cancelNavigation', event, start);
        line.finish();
        return { ...where, kind: 'cancelNavigation' };
      }
      case 'puppetTempo': {
        if (!this.studio) break;
        const args = this.actionArguments('puppetTempo', event, start);
        const fps = this.parseAdjustment(line, event, args.fps);
        if (fps.kind === 'literal') scoreTempo(fps.value, fps, true);
        line.finish();
        return { ...where, kind: 'puppetTempo', fps };
      }
      case 'step':
      case 'hold':
      case 'go':
        if (this.studio) return this.parseScoreNavigation(line, start, event);
        break;
      case 'fade': {
        if (!this.studio) break;
        const kind = line.accept('in')
          ? 'fadeInSound'
          : line.accept('out')
            ? 'fadeOutSound'
            : 'fadeSoundTo';
        const args = this.actionArguments(kind, event, start);
        line.expect('sound');
        const channel = this.stageArgument(line, event, args.channel, soundChannel);
        if (kind === 'fadeSoundTo') {
          line.expect('to');
          const volume = this.parseSoundVolume(line, event, args.volume);
          const durationMs = this.parseFadeDuration(line, event);
          return { ...where, kind, channel, volume, durationMs };
        }
        return { ...where, kind, channel, durationMs: this.parseFadeDuration(line, event) };
      }
      case 'rewind':
      case 'resume':
      case 'play':
      case 'queue':
      case 'pause':
      case 'stop': {
        if (!this.studio) break;
        if (
          start.text === 'rewind' ||
          ((start.text === 'pause' || start.text === 'resume') && line.peek().text === 'gif')
        ) {
          const kind = ({ rewind: 'rewindGif', pause: 'pauseGif', resume: 'resumeGif' } as const)[
            start.text
          ];
          const args = this.actionArguments(kind, event, start);
          line.expect('gif');
          const operand = this.parseGifTarget(line, event, args.target);
          line.finish();
          if ('channel' in operand) {
            const runtimeKind = (
              {
                pauseGif: 'pauseChannelGif',
                resumeGif: 'resumeChannelGif',
                rewindGif: 'rewindChannelGif',
              } as const
            )[kind];
            this.actionArguments(runtimeKind, event, start);
            return { ...where, kind: runtimeKind, ...operand };
          }
          return { ...where, kind, ...operand };
        }
        if ((start.text === 'play' || start.text === 'resume') && line.peek().text !== 'sound')
          return this.parseScoreNavigation(line, start, event);
        const kind = (
          {
            play: 'playSound',
            queue: 'queueSound',
            pause: 'pauseSound',
            resume: 'resumeSound',
            stop: 'stopSound',
          } as const
        )[start.text];
        const args = this.actionArguments(kind, event, start);
        line.expect('sound');
        const channel = this.stageArgument(line, event, args.channel, soundChannel);
        if (kind === 'playSound' || kind === 'queueSound') {
          line.expect('member');
          const literal = line.take();
          const member = memberLiteral(literal);
          const range: SoundRange<Expression> = {};
          if (line.accept('from')) {
            range.startTimeMs = this.parseExpression(line, event, 'number');
            line.expect('ms');
          }
          if (line.accept('to')) {
            range.endTimeMs = this.parseExpression(line, event, 'number');
            line.expect('ms');
          }
          line.finish();
          soundRange(range, (expression) =>
            expression.kind === 'literal' ? expression.value : undefined,
          );
          return {
            ...where,
            ...range,
            kind,
            channel,
            member,
            memberLocation: { ...location(literal), kind: 'literal', type: 'text', value: member },
          };
        }
        line.finish();
        return { ...where, kind, channel };
      }
      case 'apply': {
        if (this.contract.version !== BEHAVIOR_STUDIO_VERSION) break;
        const command = line.take();
        if (command.text !== 'impulse' && command.text !== 'force')
          fail('syntax', command, 'Expected impulse or force.');
        return this.parsePhysicsCommand(
          line,
          start,
          event,
          command.text === 'force' ? 'applyForce' : 'applyImpulse',
        );
      }
      case 'puppetSprite': {
        if (!this.studio) break;
        const args = this.actionArguments('puppetSprite', event, start);
        const scoreChannel = this.stageArgument(line, event, args.scoreChannel, scoreChannelIndex);
        line.expect(',');
        const enabled = this.parseExpression(line, event, args.enabled);
        line.finish();
        return { ...where, kind: 'puppetSprite', scoreChannel, enabled };
      }
      case 'place': {
        if (this.studio) return this.parsePlacement(line, event, start);
        const args = this.actionArguments('placeNode', event, start);
        line.expect('node');
        const nodeId = this.parseExpression(line, event, args.target);
        line.expect('in');
        line.expect('scene');
        const scene = this.parseExpression(line, event, args.sceneName);
        line.expect('from');
        const firstFrame = this.parseExpression(line, event, args.firstFrame);
        line.expect('for');
        const durationFrames = this.parseExpression(line, event, args.durationFrames);
        line.expect('frames');
        line.expect('at');
        const x = this.parseExpression(line, event, args.x);
        const y = this.parseExpression(line, event, args.y);
        line.expect('as');
        const name = this.parseExpression(line, event, args.name);
        line.finish();
        return {
          ...where,
          kind: 'placeNode',
          nodeId,
          scene,
          firstFrame,
          durationFrames,
          x,
          y,
          name,
        };
      }
      case 'keyframe': {
        const args = this.actionArguments('keyframePosition', event, start);
        const name = this.parseExpression(line, event, args.name);
        line.expect('at');
        const frame = this.parseExpression(line, event, args.frame);
        line.expect('position');
        const x = this.parseExpression(line, event, args.x);
        const y = this.parseExpression(line, event, args.y);
        line.finish();
        return { ...where, kind: 'keyframePosition', name, frame, x, y };
      }
      case 'add':
      case 'remove': {
        if (this.contract.version !== BEHAVIOR_STUDIO_VERSION) break;
        const command = start.text;
        if (command === 'remove' && line.accept('sprite')) {
          const args = this.actionArguments('removeSprite', event, start);
          const channel = this.stageArgument(line, event, args.channel, spriteChannel);
          line.finish();
          return { ...where, kind: 'removeSprite', channel };
        }
        const args = this.actionArguments(
          command === 'add' ? 'addBody' : 'removeBody',
          event,
          start,
        );
        const bodyId = this.parsePhysicsBodyId(line, event, args.bodyId);
        line.finish();
        return { ...where, kind: 'physicsMembership', command, bodyId };
      }
    }
    if (this.extended) {
      if (start.text === 'local') return this.parseLocal(line, start, event);
      if (start.text === 'set') return this.parseAssignment(line, start, event);
      if (start.text === 'repeat' && this.contract.repeatCount !== undefined)
        return this.parseRepeat(line, start, event, depth);
      if (this.contract.version === BEHAVIOR_STUDIO_VERSION)
        fail(
          'syntax',
          start,
          'Expected if, case, local, set, put, create, place, puppetSprite, draw, fill, copy, erase, highlight, repeat, send, signal score, go, play, queue, pause, stop, fade, hold, resume, step, puppetTempo, apply, add, delete or remove.',
        );
      fail('syntax', start, 'Expected if, local, set, repeat, rename, send or open reserve slot.');
    }
    fail('syntax', start, 'Expected if, rename, send or open reserve slot.');
  }

  private parseScoreNavigation(
    line: SourceLine,
    start: Token,
    event: BehaviorEvent['kind'],
  ): Statement {
    const where = location(start);
    const play = start.text === 'play';
    if (
      start.text === 'hold' ||
      start.text === 'resume' ||
      (play && line.peek().text === 'score')
    ) {
      const kind = start.text === 'hold' ? 'holdScore' : 'playScore';
      this.actionArguments(kind, event, start);
      line.expect('score');
      line.finish();
      return { ...where, kind };
    }
    if (start.text === 'step') {
      line.expect('score');
      const direction = line.take();
      if (direction.text !== 'forward' && direction.text !== 'backward')
        fail('syntax', direction, 'Expected forward or backward after step score.');
      const kind = direction.text === 'forward' ? 'stepScoreForward' : 'stepScoreBackward';
      this.actionArguments(kind, event, start);
      line.finish();
      return { ...where, kind };
    }
    if (play && line.accept('done')) {
      this.actionArguments('playDone', event, start);
      line.finish();
      return { ...where, kind: 'playDone' };
    }
    if (!play) {
      if (line.accept('loop')) {
        this.actionArguments('loopScoreMarker', event, start);
        line.finish();
        return { ...where, kind: 'loopScoreMarker' };
      }
      const to = line.accept('to');
      if (line.accept('the')) {
        this.actionArguments('gotoScoreFrame', event, start);
        const field = line.peek();
        line.expect('frame');
        line.finish();
        return {
          ...where,
          kind: 'gotoScoreFrame',
          frame: { ...location(field), kind: 'field', type: 'number', name: 'event.frame' },
        };
      }
      if (!to) fail('syntax', line.peek(), 'Expected to, the frame or loop after go.');
      if (line.accept('frame')) {
        const args = this.actionArguments('gotoScoreFrame', event, start);
        const frame = this.stageArgument(line, event, args.destination, scoreFrame);
        line.finish();
        return { ...where, kind: 'gotoScoreFrame', frame };
      }
    }
    const kind = play ? 'playScoreMarker' : 'gotoScoreMarker';
    const args = this.actionArguments(kind, event, start);
    if (!line.accept('marker'))
      fail(
        'syntax',
        line.peek(),
        play
          ? 'Expected score, sound, marker or done after play.'
          : 'Expected marker, frame or the frame after go to.',
      );
    const operand = this.parseExpression(line, event, args.target);
    line.finish();
    return { ...where, kind, target: this.studioBindingTarget(operand, 'marker') };
  }

  private parseAdjustment(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    type: BehaviorParameterType,
  ) {
    this.parsingAdjustment = true;
    const value = this.parseExpression(line, event, type, 'decimal');
    this.parsingAdjustment = false;
    return value;
  }

  private parseSoundVolume(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    type: BehaviorParameterType,
  ) {
    const volume = this.parseAdjustment(line, event, type);
    if (volume.kind === 'literal') soundVolume(volume.value, volume);
    return volume;
  }

  private parseFadeDuration(line: SourceLine, event: BehaviorEvent['kind']): Expression {
    if (!line.accept('over')) {
      line.finish();
      return { ...location(line.peek()), kind: 'literal', type: 'number', value: 1000 };
    }
    const duration = this.stageArgument(line, event, 'number', fadeDurationMs);
    line.expect('ms');
    line.finish();
    return duration;
  }

  private stageArgument(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    type: BehaviorParameterType,
    validate: (value: BehaviorValue, where: BehaviorLocation) => unknown,
  ) {
    const expression = this.parseExpression(line, event, type);
    if (expression.kind === 'literal') validate(expression.value, expression);
    return expression;
  }

  private parseFieldScroll(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    start: Token,
    kind: 'scrollByLine' | 'scrollByPage' | 'setScrollTop',
  ): Statement {
    const args = this.actionArguments(kind, event, start);
    this.fieldReaders.add(event);
    this.fieldScrollReaders.add(event);
    let target: Expression;
    const token = line.peek();
    // Accept the same current-sprite spelling as other field writes, without
    // shadowing an existing field ID variable or a function named sprite.
    if (
      token.kind === 'word' &&
      token.text === 'sprite' &&
      line.peek(1).text !== '(' &&
      !this.parameters.has('sprite') &&
      !this.properties.has('sprite') &&
      !this.globals.has('sprite') &&
      !this.locals.has('sprite')
    ) {
      if (!Object.hasOwn(this.contract.events[event]?.fields ?? {}, 'event.spriteId'))
        fail('context', token, 'This handler has no current sprite. Supply a field sprite ID.');
      line.take();
      target = { ...location(token), kind: 'field', name: 'event.spriteId', type: 'text' };
    } else {
      target = this.parseExpression(line, event, args.target);
      if (target.kind === 'literal' && !isFieldId(target.value))
        fail('binding', target, 'Expected a field sprite ID.');
    }
    line.expect(kind === 'setScrollTop' ? 'to' : ',');
    const amount = this.stageArgument(line, event, args.amount, scrollAmount);
    line.finish();
    return { ...location(start), kind, target, amount };
  }

  private parseStageBox(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    args: Record<'x' | 'y' | 'width' | 'height', BehaviorParameterType>,
  ) {
    line.expect('at');
    const x = this.stageArgument(line, event, args.x, stageCoordinate);
    line.expect(',');
    const y = this.stageArgument(line, event, args.y, stageCoordinate);
    line.expect('size');
    const width = this.stageArgument(line, event, args.width, drawingSize);
    line.expect(',');
    const height = this.stageArgument(line, event, args.height, drawingSize);
    return { x, y, width, height };
  }

  private parsePlacement(line: SourceLine, event: BehaviorEvent['kind'], start: Token): Statement {
    const args = this.actionArguments('placeSprite', event, start);
    line.expect('sprite');
    const channel = this.stageArgument(line, event, args.channel, spriteChannel);
    line.expect('from');
    if (line.accept('vector')) {
      this.usesVectors = true;
      const vector = vectorLiteral(line.take());
      const box = this.parseStageBox(
        line,
        event,
        this.actionArguments('placeVector', event, start),
      );
      line.finish();
      return { ...location(start), kind: 'placeVector', channel, vector, ...box };
    }
    if (line.accept('bitmap')) {
      this.usesBitmaps = true;
      const bitmap = bitmapLiteral(line.take());
      const box = this.parseStageBox(
        line,
        event,
        this.actionArguments('placeBitmap', event, start),
      );
      line.finish();
      return { ...location(start), kind: 'placeBitmap', channel, bitmap, ...box };
    }
    line.expect('member');
    const member = memberLiteral(line.take());
    const box = this.parseStageBox(line, event, args);
    line.finish();
    return { ...location(start), kind: 'placeSprite', channel, member, ...box };
  }

  private parseVectorWrite(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    start: Token,
  ): VectorStatement {
    const verb = start.text;
    const arg = (check: typeof vectorSize) => this.stageArgument(line, event, 'number', check);
    const color = () => this.stageArgument(line, event, 'text', hexColor);
    const point = () => {
      const p = this.parseExpression(line, event, 'point');
      if (p.kind === 'call' && p.builtin && p.name === 'point')
        for (const n of p.args)
          if (n.kind === 'literal') integerInRange(n.value, 32768, n, 'Vector coordinate', -32768);
      return p;
    };
    const target = () => {
      line.expect('vector');
      return vectorLiteral(line.take());
    };
    if (verb === 'create') {
      const vector = target();
      line.expect('size');
      const width = arg(vectorSize);
      line.expect(',');
      return { kind: 'createVector', vector, width, height: arg(vectorSize) };
    }
    if (verb === 'copy') {
      const source = target();
      line.expect('to');
      return { kind: 'copyVector', vector: vectorLiteral(line.take()), source };
    }
    const noun = line.take().text;
    if (noun === 'path') {
      line.expect('to');
      const vector = target();
      line.expect('from');
      const start = point();
      line.expect('to');
      return { kind: 'addVectorPath', vector, start, end: point() };
    }
    if (noun === 'fill' || noun === 'stroke') {
      line.expect('of');
      const vector = target();
      line.expect('to');
      if (noun === 'stroke') {
        const ink = color();
        line.expect('width');
        return { kind: 'setVectorStroke', vector, color: ink, width: arg(strokeWidth) };
      }
      const kind = line.peek().text;
      if (kind === 'none' && line.peek(1).kind === 'end') {
        line.take();
        return { kind: 'setVectorFill', vector, fill: { kind } };
      }
      if (
        (kind === 'linear' || kind === 'radial') &&
        line.peek(1).kind !== 'end' &&
        (line.peek(1).text !== '(' || line.peek(1).column > line.peek().column + kind.length)
      ) {
        line.take();
        const start = color();
        line.expect(',');
        const end = color();
        line.expect(',');
        return {
          kind: 'setVectorFill',
          vector,
          fill: { kind, start, end, angle: arg(gradientAngle) },
        };
      }
      return { kind: 'setVectorFill', vector, fill: { kind: 'solid', color: color() } };
    }
    const index = verb === 'add' || noun === 'closed' ? undefined : arg(vectorIndex);
    line.expect(verb === 'add' ? 'to' : 'of');
    line.expect('path');
    const path = arg(vectorPath);
    line.expect('of');
    const vector = target();
    if (verb === 'delete') return { kind: 'deleteVectorPoint', vector, path, index: index! };
    line.expect(verb === 'add' ? 'at' : 'to');
    if (noun === 'closed')
      return {
        kind: 'setVectorClosed',
        vector,
        path,
        closed: this.parseExpression(line, event, 'boolean'),
      };
    const value = point();
    if (!index) return { kind: 'addVectorPoint', vector, path, value };
    if (noun === 'point') return { kind: 'setVectorPoint', vector, path, index, value };
    return {
      kind: 'setVectorHandle',
      vector,
      path,
      index,
      value,
      side: noun === 'inHandle' ? 'in' : 'out',
    };
  }

  private parseBitmapWrite(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    start: Token,
  ): Statement {
    this.usesBitmaps = true;
    const where = location(start);
    const target = () => {
      line.expect('bitmap');
      return bitmapLiteral(line.take());
    };
    const point = (args: Record<'x' | 'y', BehaviorParameterType>) => {
      line.expect('at');
      const x = this.stageArgument(line, event, args.x, bitmapCoordinate);
      line.expect(',');
      const y = this.stageArgument(line, event, args.y, bitmapCoordinate);
      return { x, y };
    };
    const size = (args: Record<'width' | 'height', BehaviorParameterType>) => {
      line.expect('size');
      const width = this.stageArgument(line, event, args.width, bitmapSize);
      line.expect(',');
      const height = this.stageArgument(line, event, args.height, bitmapSize);
      return { width, height };
    };
    if (start.text === 'create') {
      const args = this.actionArguments('createBitmap', event, start);
      const bitmap = target();
      const dimensions = size(args);
      line.finish();
      return { ...where, kind: 'createBitmap', bitmap, ...dimensions };
    }
    if (start.text === 'copy') {
      const args = this.actionArguments('copyPixels', event, start);
      line.expect('pixels');
      line.expect('from');
      const source = target();
      line.expect('to');
      const bitmap = target();
      const position = point(args);
      const mask = line.accept('mask') ? bitmapLiteral(line.take()) : undefined;
      line.finish();
      return { ...where, kind: 'copyPixels', source, bitmap, ...position, ...(mask && { mask }) };
    }
    if (start.text === 'set') {
      const args = this.actionArguments('setPixel', event, start);
      line.expect('pixel');
      line.expect('of');
      const bitmap = target();
      const position = point(args);
      line.expect('to');
      const color = this.stageArgument(line, event, args.color, bitmapColor);
      line.finish();
      return { ...where, kind: 'setPixel', bitmap, ...position, color };
    }
    const shape = line.take();
    if (shape.text !== 'rectangle' && shape.text !== 'ellipse')
      fail('syntax', shape, 'Expected rectangle or ellipse.');
    const filled = start.text === 'fill';
    const action =
      shape.text === 'rectangle'
        ? filled
          ? 'fillBitmapRectangle'
          : 'drawBitmapRectangle'
        : filled
          ? 'fillBitmapEllipse'
          : 'drawBitmapEllipse';
    const args = this.actionArguments(action, event, start);
    line.expect('on');
    const bitmap = target();
    const position = point(args);
    const dimensions = size(args);
    line.expect('color');
    const color = this.stageArgument(line, event, args.color, bitmapColor);
    line.finish();
    return {
      ...where,
      kind: 'paintBitmap',
      shape: shape.text,
      filled,
      bitmap,
      ...position,
      ...dimensions,
      color,
    };
  }

  private parseStageDrawing(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    start: Token,
  ): Statement {
    const shape = line.take();
    if (shape.text !== 'line' && shape.text !== 'rectangle' && shape.text !== 'ellipse')
      fail('syntax', shape, 'Expected rectangle, ellipse or line.');
    const kind =
      shape.text === 'line'
        ? 'drawStageLine'
        : shape.text === 'ellipse'
          ? 'drawStageEllipse'
          : 'drawStageRectangle';
    const args = this.actionArguments(kind, event, start);
    const name = this.stageArgument(line, event, args.name, drawingName);
    const finish = () => {
      line.expect('color');
      const color = this.stageArgument(line, event, args.color, stageColor);
      line.finish();
      return color;
    };
    if (kind === 'drawStageLine') {
      line.expect('from');
      const x = this.stageArgument(line, event, args.x, stageCoordinate);
      line.expect(',');
      const y = this.stageArgument(line, event, args.y, stageCoordinate);
      line.expect('to');
      const x2 = this.stageArgument(line, event, args.x2, stageCoordinate);
      line.expect(',');
      const y2 = this.stageArgument(line, event, args.y2, stageCoordinate);
      line.expect('width');
      const width = this.stageArgument(line, event, args.width, drawingLineWidth);
      return { ...location(start), kind, name, x, y, x2, y2, width, color: finish() };
    }
    const box = this.parseStageBox(line, event, args);
    return { ...location(start), kind, name, ...box, color: finish() };
  }

  private studioBindingTarget(
    operand: Expression,
    kind: 'sprite' | 'marker' | 'Stage sprite' | 'constraint sprite',
  ): StudioBindingTarget {
    if (
      operand.kind !== 'parameter' ||
      this.parameters.get(operand.name)?.defaultValue !== undefined
    )
      fail(
        'syntax',
        operand,
        `Use a required text parameter without a default and choose the saved ${kind} in the binding.`,
      );
    return { ...operand, kind: 'parameter', type: 'text' };
  }

  private geometryTarget(operand: Expression, kind: 'Stage sprite' | 'constraint sprite') {
    const target = this.studioBindingTarget(operand, kind);
    this.spriteGeometryParameters.add(target.name);
    return target;
  }

  private parseTimerName(line: SourceLine, event: BehaviorEvent['kind']) {
    const name = this.parseExpression(line, event, 'text');
    if (name.kind === 'literal') signalName(name.value, name, 'A timer name');
    return name;
  }

  private parseTimerHandler(line: SourceLine, event: BehaviorEvent['kind']) {
    const handler = this.parseExpression(line, event, 'text');
    if (handler.kind === 'literal') signalName(handler.value, handler, 'A timer handler');
    return handler;
  }

  private parseTimerPeriod(line: SourceLine, event: BehaviorEvent['kind']) {
    const periodMs = this.parseExpression(line, event, 'number');
    if (periodMs.kind === 'literal') timerPeriodMs(periodMs.value, periodMs);
    line.expect('ms');
    return periodMs;
  }

  private parseSpriteSend(line: SourceLine, event: BehaviorEvent['kind'], start: Token): Statement {
    const signature = this.actionArguments('spriteSend', event, start);
    const message = messageName(line.take());
    line.expect('to');
    const broadcast = line.accept('all');
    const targets: StudioBindingTarget[] = [];
    if (broadcast) line.expect('sprites');
    else {
      const group = line.accept('sprites');
      if (group) line.expect('[');
      else line.expect('sprite');
      do {
        if (targets.length >= BEHAVIOR_LIMITS.spriteMessageTargets)
          fail('limit', line.peek(), 'Too many sprite message targets.');
        targets.push(
          this.studioBindingTarget(this.parseExpression(line, event, signature.target), 'sprite'),
        );
      } while (group && line.accept(','));
      if (group) line.expect(']');
    }
    const args: Expression[] = [];
    if (line.accept('with')) {
      do {
        if (args.length >= BEHAVIOR_LIMITS.spriteMessageArguments)
          fail('limit', line.peek(), 'Too many sprite message arguments.');
        const argument = this.parseExpression(line, event);
        if (
          isCollectionType(argument.type) ||
          isLingoListType(argument.type) ||
          isGeometryType(argument.type) ||
          argument.type === 'date' ||
          argument.type === 'symbol'
        )
          fail(
            'type',
            argument,
            'A sprite message argument must be text, number, decimal or boolean.',
          );
        args.push(argument);
      } while (line.accept(','));
    }
    let delayTicks: Expression | undefined;
    const maxDelay = this.contract.delayedSpriteSendTicks;
    const delayType = this.contract.actions.spriteSend?.optionalArguments?.delay;
    if (maxDelay !== undefined && delayType && line.accept('after')) {
      delayTicks = this.parseExpression(line, event, delayType);
      if (delayTicks.kind === 'literal')
        integerInRange(delayTicks.value, maxDelay, delayTicks, 'Sprite message delay in ticks');
      line.expect('ticks');
    }
    let result: Extract<Statement, { kind: 'spriteSend' }>['result'];
    if (line.accept('into')) {
      const name = line.take();
      const local = this.locals.get(name.text);
      const property = this.readProperty(name, event);
      const global = this.globals.get(name.text);
      if ((local ?? property ?? global)?.type !== 'boolean')
        fail(
          'type',
          name,
          'Store the listener result in a declared boolean local, property or global.',
        );
      result = local
        ? { kind: 'local', slot: local.slot }
        : { kind: global ? 'global' : 'property', name: name.text };
    }
    line.finish();
    return {
      ...location(start),
      kind: 'spriteSend',
      message,
      targets,
      args,
      ...(broadcast && { broadcast: true as const }),
      ...(result && { result }),
      ...(delayTicks ? { delayTicks } : {}),
    };
  }

  private parseDelimiter(line: SourceLine, start: Token, event: BehaviorEvent['kind']): Statement {
    const args = this.actionArguments('setItemDelimiter', event, start);
    const delimiter = this.parseExpression(line, event, args.delimiter);
    if (delimiter.kind === 'literal') checkedDelimiter(delimiter.value, delimiter);
    line.finish();
    return { ...location(start), kind: 'setItemDelimiter', delimiter };
  }

  private writeVariable(start: Token, target: Operand, value: Expression): Statement {
    if (target.kind === 'local')
      return {
        ...location(start),
        kind: 'writeLocal',
        slot: target.slot,
        value,
        ...(target.type === 'dynamic' && { dynamic: true as const }),
      };
    if (target.kind === 'property' || target.kind === 'global')
      return {
        ...location(start),
        kind: target.kind === 'global' ? 'writeGlobal' : 'writeProperty',
        name: target.name,
        value,
      };
    fail('context', target, 'Expected a writable variable.');
  }

  private canInferSetLocal(name: Token) {
    // Keep host commands and inaccessible movie state out of implicit "set … to" declarations.
    if (
      !this.studio ||
      name.kind !== 'word' ||
      studioSetTargets.has(name.text) ||
      this.globals.has(name.text) ||
      this.properties.has(name.text) ||
      this.parameters.has(name.text)
    )
      return false;
    // Linked globals participate in the movie but must be declared in each script using them.
    for (const { program } of this.imports.values())
      if (program.globals?.some((global) => global.name === name.text)) return false;
    return true;
  }

  private parseVariableAssignment(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    start: Token,
    name: Token,
  ): Statement {
    if (this.hasVariable(name.text)) {
      const target = this.parseOperand(line, event, name);
      const value = this.parseExpression(
        line,
        event,
        target.type === 'dynamic' ? undefined : target.type,
      );
      line.finish();
      return this.writeVariable(start, target, value);
    }
    this.checkAvailableLocal(name);
    const value = this.parseExpression(line, event);
    line.finish();

    const slot = this.nextLocal++;
    this.locals.set(name.text, { slot, type: value.type });
    if (value.kind === 'empty' && value.type.startsWith('list'))
      this.pendingEmpty = { slot, initial: value };
    return {
      ...location(start),
      kind: 'writeLocal',
      slot,
      value,
      ...(value.type === 'dynamic' && { dynamic: true as const }),
    };
  }

  private parseStructuredCommand(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    start: Token,
    variable: Token,
    prefix?: string,
  ): Statement {
    const target = this.parseOperand(line, event, line.splitPath(variable));
    if (!isLingoListType(target.type) && target.type !== 'date' && target.type !== 'dynamic')
      fail('type', target, 'Expected a list or date.');
    const args: Expression[] = [target];
    let method = prefix;
    while (line.peek().text === '.' || line.peek().text === '[') {
      // After eight list selectors only a final date member can be writable.
      if (args.length > LINGO_LIST_DEPTH + 1)
        fail('limit', line.peek(), 'Lists are nested too deeply.');
      if (line.accept('[')) {
        args.push(this.parseExpression(line, event));
        line.expect(']');
      } else {
        line.expect('.');
        const member = line.splitPath(line.take());
        if (!prefix && line.accept('(')) {
          if (!propertyCommands.has(member.text) && !isStudioListCommand(member.text))
            fail('syntax', member, 'Unknown list command.');
          method = member.text;
          break;
        }
        args.push(listKey(member));
      }
    }
    const pathLength = args.length - 1;
    if (pathLength > LINGO_LIST_DEPTH) {
      if (method) fail('limit', variable, 'Lists are nested too deeply.');
      checkDateKey(args[pathLength]);
    }
    if (target.type === 'date') {
      if (method || pathLength !== 1) fail('type', variable, 'Assign one date property.');
      checkDateKey(args[1]);
    }
    if (method) {
      method = commandName(method);
      const n =
        method === 'sort'
          ? 0
          : ['addAt', 'setAt', 'addProp', 'setProp', 'setaProp'].includes(method)
            ? 2
            : 1;
      if (!pathLength && target.type === 'propList' && ['add', 'addAt', 'append'].includes(method))
        fail('type', target, 'Expected a linear list.');
      if (
        !pathLength &&
        target.type === 'list' &&
        propertyCommands.has(method) &&
        method !== 'deleteProp'
      )
        fail('type', target, 'Expected a property list.');
      for (let i = 0; i < n; i++) {
        if (prefix || i) line.expect(',');
        args.push(this.parseExpression(line, event));
      }
      if (!prefix) line.expect(')');
    } else {
      if (!pathLength) fail('syntax', variable, 'Expected a list position or property.');
      if (start.text !== 'set' || !line.accept('to')) line.expect('=');
      method = 'assign';
      args.push(this.parseExpression(line, event, target.type === 'date' ? 'number' : undefined));
    }
    line.finish();
    return this.writeVariable(start, target, {
      ...location(start),
      kind: 'computed',
      op: 'editList',
      type: target.type,
      name: method,
      pathLength,
      args,
    });
  }

  private parseListCommand(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    start: Token,
    variable: Token,
    name: StudioListCommand,
    syntax: 'prefix' | 'method' | 'index',
    pending: Parser['pendingEmpty'],
  ): Statement {
    const target = this.parseOperand(line, event, variable);
    let type = target.type;
    if (!isCollectionType(type) || !type.startsWith('list'))
      fail('type', variable, 'Expected a linear list variable.');
    const args: Expression[] = [target];
    if (syntax === 'method') line.expect('(');
    if (syntax === 'index') line.expect('[');
    const signature = studioListCommandArgs(name, type);
    for (const [index, expected] of signature.entries()) {
      if (syntax === 'index') {
        if (index === 1) {
          line.expect(']');
          if (start.text !== 'set' || !line.accept('to')) line.expect('=');
        }
      } else if (syntax === 'prefix' || index > 0) line.expect(',');
      if (
        target.kind === 'local' &&
        target.slot === pending?.slot &&
        index === signature.length - 1 &&
        name !== 'deleteAt' &&
        name !== 'deleteOne'
      ) {
        const first = this.parseExpression(line, event);
        const inferred = 'list of ' + first.type;
        if (!isCollectionType(inferred)) {
          if (first.type.startsWith('map of ')) fail('type', first, 'A list cannot contain a map.');
          pending.initial.type = target.type = 'list';
          this.locals.set(variable.text, { slot: target.slot, type: 'list' });
          if (syntax === 'method') line.expect(')');
          line.finish();
          return this.writeVariable(start, target, {
            ...location(start),
            kind: 'computed',
            op: 'editList',
            type: 'list',
            name,
            pathLength: 0,
            args: [...args, first],
          });
        }
        pending.initial.type = target.type = type = inferred;
        this.locals.set(variable.text, { slot: target.slot, type });
        args.push(first);
      } else args.push(this.parseExpression(line, event, expected));
    }
    if (syntax === 'method') line.expect(')');
    line.finish();
    return this.writeVariable(start, target, {
      ...location(start),
      kind: 'computed',
      op: 'listCommand',
      name,
      type,
      args,
    });
  }

  private parsePut(line: SourceLine, start: Token, event: BehaviorEvent['kind']): Statement {
    const where = location(start);
    const input = this.parseExpression(line, event);
    const position = line.peek().text;
    if (position !== 'into' && position !== 'before' && position !== 'after') {
      line.finish();
      return { ...where, kind: 'put', value: input };
    }
    line.take();
    // Lingo inserts the displayed text. Preserve direct text references for
    // Studio's ID remapping when the assignment needs no conversion.
    const text: Expression =
      input.type === 'text'
        ? input
        : {
            ...location(input),
            kind: 'computed',
            op: 'join',
            type: 'text',
            args: [input],
            spaces: [],
          };
    const name = line.peek();
    if (
      position === 'into' &&
      name.kind === 'word' &&
      line.peek(1).kind === 'end' &&
      !this.hasVariable(name.text)
    ) {
      this.checkAvailableLocal(name);
      line.take();
      const slot = this.nextLocal++;
      this.locals.set(name.text, { slot, type: 'text' });
      return { ...where, kind: 'writeLocal', slot, value: text };
    }

    return this.parseTextWrite(line, start, event, position, text);
  }

  private parseTextWrite(
    line: SourceLine,
    start: Token,
    event: BehaviorEvent['kind'],
    position: 'into' | 'before' | 'after' | 'delete',
    text: Expression,
  ): Statement {
    const where = location(start);
    const target = this.parsePrimary(line, event, 0);
    line.finish();
    let base = target;
    while (base.kind === 'computed' && base.op === 'chunk' && base.mode !== 'count')
      base = base.args[0];
    if (position === 'delete' && base === target)
      fail('syntax', target, 'Choose a character, word, item or line to delete.');
    if (base.type !== 'text' && !(base.kind === 'local' && base.type === 'dynamic'))
      fail('type', base, 'A text edit needs a text destination.');
    const value: Expression =
      position === 'into' && base === target
        ? text
        : {
            ...where,
            kind: 'computed',
            op: 'editText',
            type: 'text',
            position,
            args: [text, target],
          };
    if (base.kind === 'local' || base.kind === 'property' || base.kind === 'global')
      return this.writeVariable(start, base, value);
    if (
      !this.currentFunction &&
      base.kind === 'call' &&
      base.field &&
      base.name === 'fieldText' &&
      base.args[0].kind === 'field' &&
      base.args[0].name === 'event.spriteId'
    ) {
      this.actionArguments('setFieldText', event, start);
      return { ...where, kind: 'setFieldText', text: value };
    }
    fail('context', base, 'Write to a text variable or fieldText(event.spriteId).');
  }

  private parseLocal(line: SourceLine, start: Token, event: BehaviorEvent['kind']): Statement {
    const name = line.take();
    this.checkAvailableLocal(name);
    line.expect('as');
    const typeToken = line.peek();
    const type = this.studio
      ? this.readStudioType(line)
      : this.contract.parameterTypes.find((type) => type === typeToken.text);
    if (!type) fail('type', typeToken, this.parameterTypeMessage());
    if (!this.studio) line.take();
    line.expect('=');
    const value = this.parseExpression(line, event, type);
    line.finish();
    const slot = this.nextLocal++;
    this.locals.set(name.text, { slot, type });
    return { ...location(start), kind: 'writeLocal', slot, value };
  }

  private checkAvailableLocal(name: Token) {
    this.checkVariableName(name, 'local variable');
    if (
      this.locals.has(name.text) ||
      (!this.currentFunction && this.globals.has(name.text)) ||
      (!this.currentFunction && (this.parameters.has(name.text) || this.properties.has(name.text)))
    )
      fail('syntax', name, `"${name.text}" is already in scope.`);
  }

  private checkVariableName(
    name: Token,
    kind: 'local variable' | 'property' | 'global' | 'function' | 'argument' | 'alias',
  ) {
    if (this.imports.has(name.text)) fail('syntax', name, 'Name already used by a script alias.');
    if (name.kind !== 'word' || name.text.includes('.') || this.isReservedVariableName(name.text))
      fail('syntax', name, `Expected a ${kind} name.`);
    if (name.text.length > this.contract.limits.parameterNameLength)
      fail('limit', name, `The ${kind} name is too long.`);
  }

  private parsePhysicsCommand(
    line: SourceLine,
    start: Token,
    event: BehaviorEvent['kind'],
    action: keyof typeof physicsCommands,
  ): Statement {
    const args = this.actionArguments(action, event, start);
    const definition = this.contract.actions[action];
    const component = (name: string, type: BehaviorParameterType) =>
      this.parseExpression(
        line,
        event,
        type,
        definition?.decimalArguments?.includes(name) ? 'decimal' : undefined,
        name === 'x',
      );
    const x = component('x', args.x);
    const y = component('y', args.y);
    const velocity = action === 'setBodyVelocity';
    const angularType = definition?.optionalArguments?.angularSpeed;
    const angular =
      velocity && angularType && line.accept('angular')
        ? component('angularSpeed', angularType)
        : undefined;
    line.expect(velocity ? 'of' : 'to');
    const bodyId = this.parsePhysicsBodyId(line, event, args.bodyId);
    line.finish();
    return {
      ...location(start),
      kind: 'physics',
      command: physicsCommands[action],
      bodyId,
      x,
      y,
      ...(angular ? { angular } : {}),
    };
  }

  private parsePhysicsBodyId(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    type: BehaviorParameterType,
  ) {
    line.expect('body');
    const bodyId = this.parseExpression(line, event, type);
    if (bodyId.kind === 'literal') physicsBodyId(bodyId.value, bodyId);
    return bodyId;
  }

  // Index reads as well as writes so an expression alone gets the right sprite picker.
  private mediaSpriteTarget(operand: Expression, kind: 'panorama' | 'track'): MovieTarget {
    if (operand.kind === 'field' && operand.name === 'event.spriteId') {
      if (kind === 'panorama') this.eventPanorama = true;
      else this.eventMediaTrack = true;
      return { ...location(operand), kind: 'field', type: 'text', name: 'event.spriteId' };
    }
    const target = this.studioBindingTarget(operand, 'Stage sprite');
    const parameters = kind === 'panorama' ? this.panoramaParameters : this.mediaTrackParameters;
    parameters.add(target.name);
    return target;
  }

  private parseGifTarget(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    type: BehaviorParameterType,
  ): { channel: Expression } | { target: MovieTarget } {
    line.expect('sprite');
    const operand = this.parseExpression(line, event, type, 'number');
    if (operand.type === 'number') {
      if (operand.kind === 'literal') spriteChannel(operand.value, operand);
      return { channel: operand };
    }
    return { target: this.playbackTarget(operand) };
  }

  private parseMediaTarget(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    type: BehaviorParameterType,
  ): MovieTarget {
    line.expect('sprite');
    return this.playbackTarget(this.parseExpression(line, event, type));
  }

  private playbackTarget(sprite: Expression): MovieTarget {
    return sprite.kind === 'field' && sprite.name === 'event.spriteId'
      ? { ...location(sprite), kind: 'field', type: 'text', name: 'event.spriteId' }
      : this.geometryTarget(sprite, 'Stage sprite');
  }

  // Channel numbers are evaluated at runtime. Text must be a static binding or
  // an event target, including when a reader is the only use of this sprite.
  private directSpriteTarget(operand: Expression) {
    this.usesSpriteDirectToStage = true;
    if (operand.type === 'number') {
      if (operand.kind === 'literal') spriteChannel(operand.value, operand);
      return { kind: 'setChannelDirectToStage', channel: operand } as const;
    }
    if (operand.type !== 'text')
      fail('type', operand, 'Choose a vector sprite or a runtime channel number.');
    if (operand.kind === 'field' && operand.name === 'event.spriteId') {
      this.eventSpriteDirectToStage = true;
      return {
        kind: 'setSpriteDirectToStage',
        target: { ...location(operand), kind: 'field', type: 'text', name: 'event.spriteId' },
      } as const;
    }
    const target = this.studioBindingTarget(operand, 'Stage sprite');
    this.spriteDirectToStageParameters.add(target.name);
    return { kind: 'setSpriteDirectToStage', target } as const;
  }

  private directMember(member: string, token: BehaviorLocation) {
    this.directToStageMembers.push({
      kind: 'directToStageMember',
      member,
      memberLocation: { ...location(token), kind: 'literal', type: 'text', value: member },
    });
  }

  private parseAssignment(line: SourceLine, start: Token, event: BehaviorEvent['kind']): Statement {
    const opacityLimit = this.contract.studioOpacityPercent;
    if (this.contract.version === BEHAVIOR_STUDIO_VERSION) {
      const property = line.peek().text;
      if (property === 'directToStage' && line.peek(1).text === 'of') {
        line.take();
        line.take();
        if (line.accept('sprite')) {
          const target = this.directSpriteTarget(
            this.parseExpression(line, event, 'text', 'number'),
          );
          const args = this.actionArguments(target.kind, event, start);
          line.expect('to');
          const enabled = this.parseExpression(line, event, args.enabled);
          line.finish();
          return { ...location(start), ...target, enabled };
        }
        const args = this.actionArguments('setDirectToStage', event, start);
        line.expect('member');
        const literal = line.take();
        const member = memberLiteral(literal);
        this.directMember(member, literal);
        line.expect('to');
        const enabled = this.parseExpression(line, event, args.enabled);
        line.finish();
        return { ...location(start), kind: 'setDirectToStage', member, enabled };
      }
      if (property === 'pixel' && line.peek(1).text === 'of')
        return this.parseBitmapWrite(line, event, start);
      if (
        Object.hasOwn(panoramaProperties, property) &&
        line.peek(1).text === 'of' &&
        line.peek(2).text === 'sprite'
      ) {
        const kind = panoramaProperties[property as keyof typeof panoramaProperties];
        const args = this.actionArguments(kind, event, start);
        line.take();
        line.take();
        line.expect('sprite');
        const target = this.mediaSpriteTarget(
          this.parseExpression(line, event, args.target),
          'panorama',
        );
        line.expect('to');
        const value =
          kind === 'setPanoramaNode'
            ? this.parseExpression(line, event, args.value)
            : this.parseAdjustment(line, event, args.value);
        if (value.kind === 'literal') panoramaValue(kind, value.value, value);
        line.finish();
        return { ...location(start), kind, target, value };
      }
      if (
        (property === 'gifFrame' ||
          property === 'movieRate' ||
          property === 'movieTime' ||
          property === 'startTime' ||
          property === 'stopTime') &&
        line.peek(1).text === 'of'
      ) {
        const kind = (
          {
            gifFrame: 'setGifFrame',
            movieRate: 'setMovieRate',
            movieTime: 'setMovieTime',
            startTime: 'setMovieStartTime',
            stopTime: 'setMovieStopTime',
          } as const
        )[property];
        const args = this.actionArguments(kind, event, start);
        line.take();
        line.take();
        if (kind === 'setGifFrame') {
          const operand = this.parseGifTarget(line, event, args.target);
          line.expect('to');
          const frame = this.stageArgument(line, event, args.frame, gifFrame);
          line.finish();
          if ('channel' in operand) {
            this.actionArguments('setChannelGifFrame', event, start);
            return { ...location(start), kind: 'setChannelGifFrame', ...operand, frame };
          }
          return { ...location(start), kind, ...operand, frame };
        }
        const target = this.parseMediaTarget(line, event, args.target);
        line.expect('to');
        if (kind === 'setMovieRate') {
          const rate = this.parseAdjustment(line, event, args.rate);
          if (rate.kind === 'literal') movieRate(rate.value, rate);
          line.finish();
          return { ...location(start), kind, target, rate };
        }
        const time = this.stageArgument(line, event, args.time, (value, where) =>
          movieTime(value, where, kind === 'setMovieStopTime'),
        );
        line.finish();
        return { ...location(start), kind, target, time };
      }
      if (
        (property === 'volume' ||
          property === 'pan' ||
          property === 'loop' ||
          property === 'mute') &&
        line.peek(1).text === 'of'
      ) {
        const kind = (
          {
            volume: 'setSoundVolume',
            pan: 'setSoundPan',
            loop: 'setSoundLoop',
            mute: 'setSoundMute',
          } as const
        )[property];
        const args = this.actionArguments(kind, event, start);
        line.take();
        line.take();
        line.expect('sound');
        const channel = this.stageArgument(line, event, args.channel, soundChannel);
        line.expect('to');
        if (kind === 'setSoundVolume') {
          const volume = this.parseSoundVolume(line, event, args.volume);
          line.finish();
          return { ...location(start), kind, channel, volume };
        }
        if (kind === 'setSoundPan') {
          const pan = this.stageArgument(line, event, args.pan, soundPan);
          line.finish();
          return { ...location(start), kind, channel, pan };
        }
        const enabled = this.parseExpression(line, event, args.enabled);
        line.finish();
        return { ...location(start), kind, channel, enabled };
      }
      if (property === 'moveableSprite' && line.peek(1).text === 'of') {
        line.take();
        line.take();
        const target = line.take();
        if (target.text === 'channel') {
          const args = this.actionArguments('setChannelMoveable', event, start);
          const scoreChannel = this.stageArgument(
            line,
            event,
            args.scoreChannel,
            scoreChannelIndex,
          );
          line.expect('to');
          const enabled = this.parseExpression(line, event, args.enabled);
          line.finish();
          return { ...location(start), kind: 'setSpriteMoveable', scoreChannel, enabled };
        }
        if (target.text !== 'sprite') fail('syntax', target, 'Expected sprite or channel.');
        const args = this.actionArguments('setSpriteMoveable', event, start);
        line.expect('to');
        const enabled = this.parseExpression(line, event, args.enabled);
        line.finish();
        return { ...location(start), kind: 'setSpriteMoveable', enabled };
      }
      if (property === 'puppet' && line.peek(1).text === 'of') {
        const args = this.actionArguments('setSpritePuppet', event, start);
        line.take();
        line.take();
        line.expect('sprite');
        line.expect('to');
        const enabled = this.parseExpression(line, event, args.enabled);
        line.finish();
        return { ...location(start), kind: 'puppetSprite', enabled };
      }
      if (
        line.peek(1).text === 'of' &&
        (property === 'angle' ||
          property === 'layer' ||
          property === 'visible' ||
          property === 'text')
      ) {
        const kinds = {
          angle: 'setSpriteAngle',
          layer: 'setSpriteLayer',
          visible: 'setSpriteVisible',
          text: 'setSpriteText',
        } as const;
        const kind = kinds[property];
        const args = this.actionArguments(kind, event, start);
        line.take();
        line.take();
        line.expect('sprite');
        const channel = this.stageArgument(line, event, args.channel, spriteChannel);
        line.expect('to');
        const value = this.parseExpression(line, event, args[property]);
        line.finish();
        const base = { ...location(start), channel };
        switch (kind) {
          case 'setSpriteAngle':
            if (value.kind === 'literal') spriteAngle(value.value, value);
            return { ...base, kind, angle: value };
          case 'setSpriteLayer':
            if (value.kind === 'literal') spriteLayer(value.value, value);
            return { ...base, kind, layer: value };
          case 'setSpriteVisible':
            return { ...base, kind, visible: value };
          case 'setSpriteText':
            if (value.kind === 'literal') fieldText(value.value, value);
            return { ...base, kind, text: value };
        }
      }
      if (property === 'scrollTop' && line.peek(1).text === 'of') {
        line.take();
        line.take();
        return this.parseFieldScroll(line, event, start, 'setScrollTop');
      }
      if (property === 'editable' && line.peek(1).text === 'of') {
        line.take();
        line.take();
        const target = line.take();
        if (target.text !== 'sprite' && target.text !== 'member')
          fail('syntax', target, 'Expected "sprite" or "member".');
        const kind = target.text === 'member' ? 'setMemberEditable' : 'setSpriteEditable';
        const args = this.actionArguments(kind, event, start);
        line.expect('to');
        const enabled = this.parseExpression(line, event, args.enabled);
        line.finish();
        return { ...location(start), kind, enabled };
      }
      if (property === 'fieldSelection' && line.peek(1).text === 'of') {
        const args = this.actionArguments('setFieldSelection', event, start);
        this.fieldReaders.add(event);
        line.take();
        line.take();
        line.expect('sprite');
        line.expect('to');
        const from = this.parseExpression(line, event, args.start);
        line.expect(',');
        const end = this.parseExpression(line, event, args.end);
        if (from.kind === 'literal') selectionOffset(from.value, from);
        if (end.kind === 'literal') selectionOffset(end.value, end);
        if (from.kind === 'literal' && end.kind === 'literal' && from.value > end.value)
          fail('type', end, 'Selection end must be at or after its start.');
        line.finish();
        return { ...location(start), kind: 'setFieldSelection', start: from, end };
      }
      if (
        ['fieldText', 'fieldHTML', 'fieldRTF', 'selectedText'].includes(property) &&
        line.peek(1).text === 'of'
      ) {
        const format =
          property === 'fieldHTML' ? 'HTML' : property === 'fieldRTF' ? 'RTF' : undefined;
        const kind = property === 'selectedText' ? 'setSelectedText' : 'setFieldText';
        const args = this.actionArguments(format ? `setField${format}` : kind, event, start);
        if (kind === 'setSelectedText') this.fieldReaders.add(event);
        line.take();
        line.take();
        line.expect('sprite');
        line.expect('to');
        const text = this.parseExpression(line, event, args.text);
        if (text.kind === 'literal') {
          if (format) decodeField(text.value, format, text);
          else fieldText(text.value, text);
        }
        line.finish();
        return { ...location(start), kind, text, ...(format && { format }) };
      }
      if (
        line.peek(1).text === 'of' &&
        ['x', 'y', 'position', 'loc', 'rect', 'constraint'].includes(property)
      ) {
        line.take();
        line.take();
        line.expect('sprite');
        line.expect('to');
        if (property === 'loc') {
          const args = this.actionArguments('setSpriteLoc', event, start);
          const p = this.parseExpression(line, event, args.p);
          line.finish();
          return { ...location(start), kind: 'setSpriteLoc', p };
        }
        if (property === 'rect') {
          const args = this.actionArguments('setSpriteRect', event, start);
          const area = this.parseExpression(line, event, args.area);
          line.finish();
          return { ...location(start), kind: 'setSpriteRect', area };
        }
        if (property === 'constraint') {
          const args = this.actionArguments('setSpriteConstraint', event, start);
          const target = this.geometryTarget(
            this.parseExpression(line, event, args.track),
            'constraint sprite',
          );
          line.finish();
          return { ...location(start), kind: 'setSpriteConstraint', target };
        }
        const coordinate = (type: BehaviorParameterType) => {
          const value = this.parseExpression(line, event, type);
          if (value.kind === 'literal') stageCoordinate(value.value, value);
          return value;
        };
        const position: Extract<Statement, { kind: 'setSpritePosition' }> = {
          ...location(start),
          kind: 'setSpritePosition',
        };
        if (property === 'x')
          position.x = coordinate(this.actionArguments('setSpriteX', event, start).x);
        else if (property === 'y')
          position.y = coordinate(this.actionArguments('setSpriteY', event, start).y);
        else {
          const args = this.actionArguments('setSpritePosition', event, start);
          position.x = coordinate(args.x);
          line.expect(',');
          position.y = coordinate(args.y);
        }
        line.finish();
        return position;
      }
      if (['period', 'handler'].includes(line.peek().text) && line.peek(1).text === 'of') {
        const changeHandler = line.peek().text === 'handler';
        this.actionArguments(changeHandler ? 'setTimerHandler' : 'setTimerPeriod', event, start);
        line.take();
        line.take();
        line.expect('timer');
        const name = this.parseTimerName(line, event);
        line.expect('to');
        if (changeHandler) {
          const handler = this.parseTimerHandler(line, event);
          line.finish();
          return { ...location(start), kind: 'setTimerHandler', name, handler };
        }
        const periodMs = this.parseTimerPeriod(line, event);
        line.finish();
        return { ...location(start), kind: 'setTimerPeriod', name, periodMs };
      }
      if (line.peek().text === 'color' && line.peek(1).text === 'of') {
        const args = this.actionArguments('setSpriteColor', event, start);
        line.take();
        line.take();
        line.expect('sprite');
        line.expect('to');
        const color = this.parseExpression(line, event, args.color);
        if (color.kind === 'literal') stageColor(color.value, color);
        line.finish();
        return { ...location(start), kind: 'setSpriteColor', color };
      }
      if (line.peek().text === 'velocity' && line.peek(1).text !== 'to') {
        line.take();
        return this.parsePhysicsCommand(line, start, event, 'setBodyVelocity');
      }
    }
    if (
      this.contract.version === BEHAVIOR_STUDIO_VERSION &&
      line.peek().text === 'control' &&
      line.peek(1).text !== 'to'
    ) {
      const args = this.actionArguments('setExploreControl', event, start);
      line.take();
      const control = this.parseExpression(line, event, args.controlId);
      line.expect('to');
      const value = this.parseExpression(line, event);
      if (value.type !== 'boolean' && value.type !== 'number' && value.type !== 'decimal')
        fail('type', value, 'An Explore control value must be boolean or numeric.');
      line.finish();
      return { ...location(start), kind: 'setExploreControl', control, value };
    }
    if (
      opacityLimit !== undefined &&
      line.peek().text === 'opacity' &&
      line.peek(1).text === 'of'
    ) {
      const args = this.actionArguments('setSpriteOpacity', event, start);
      line.take();
      line.take();
      line.expect('sprite');
      line.expect('to');
      const percent = this.parseExpression(line, event, args.percent);
      if (percent.kind === 'literal')
        integerInRange(percent.value, opacityLimit, percent, 'Sprite opacity percent');
      line.finish();
      return { ...location(start), kind: 'setSpriteOpacity', percent };
    }
    if (this.contract.diagramSettings && line.accept('diagram')) {
      const args = this.actionArguments('setDiagram', event, start);
      const setting = this.parseExpression(line, event, args.setting);
      if (
        setting.kind === 'literal' &&
        !Object.hasOwn(this.contract.diagramSettings, setting.value as string)
      )
        fail('binding', setting, 'Unknown diagram setting. Choose grid, snap or rulers.');
      line.expect('to');
      const enabled = this.parseExpression(line, event, args.enabled);
      line.finish();
      return { ...location(start), kind: 'setDiagram', setting, enabled };
    }
    if (line.peek().text === 'status' && line.peek(1).text === 'of') {
      const args = this.actionArguments('setStatus', event, start);
      line.take();
      line.take();
      const target = this.parseExpression(line, event, args.target);
      line.expect('to');
      const status = this.parseExpression(line, event, args.status);
      line.finish();
      return { ...location(start), kind: 'setStatus', target, status };
    }
    const name = line.take();
    const timeout = this.studio && name.text === 'timeout';
    const readOnly =
      this.parameters.has(name.text) ||
      Object.hasOwn(this.contract.events[event]?.fields ?? {}, name.text);
    if (!timeout && readOnly) fail('context', name, `"${name.text}" is read-only.`);
    const variable = this.locals.get(name.text);
    const property = this.readProperty(name, event);
    const global = this.globals.get(name.text);
    const mutable = variable ?? property ?? global;
    // Prior scripts may already have variables named after a primary slot.
    const slot = this.studio && !mutable && studioPrimarySlots.find((key) => key === name.text);
    if (slot) {
      const args = this.actionArguments('setPrimaryScript', event, start);
      line.expect('to');
      const handler = this.parseExpression(line, event, args.handler);
      if (handler.kind === 'literal' && handler.value !== '')
        signalName(handler.value, handler, 'A primary handler');
      line.finish();
      return { ...location(start), kind: 'setPrimaryScript', slot, handler };
    }
    // Keep assignments to existing variables named after field controls legal.
    if (this.studio && name.text === 'editShortCutsEnabled' && !mutable) {
      const args = this.actionArguments('setEditShortCutsEnabled', event, start);
      line.expect('to');
      const enabled = this.parseExpression(line, event, args.enabled);
      line.finish();
      return { ...location(start), kind: 'setEditShortCutsEnabled', enabled };
    }
    if (this.studio && name.text === 'itemDelimiter' && !mutable) {
      line.expect('to');
      return this.parseDelimiter(line, start, event);
    }
    if (this.studio && name.text === 'fieldFocus' && !mutable) {
      const args = this.actionArguments('setFieldFocus', event, start);
      line.expect('to');
      const target = this.parseExpression(line, event, args.target);
      if (target.kind === 'literal') fieldFocus(target.value, target);
      line.finish();
      return { ...location(start), kind: 'setFieldFocus', target };
    }
    // Try Studio's dedicated set commands before declaring a new local.
    if (!mutable && this.canInferSetLocal(name) && line.accept('to'))
      return this.parseVariableAssignment(line, event, start, name);
    if (!mutable && !timeout)
      fail(
        'syntax',
        name,
        this.studio
          ? 'Expected a local variable, property or global in scope.'
          : 'Expected a local variable or property in scope.',
      );
    line.expect('to');
    // Keep assignments to existing variables named timeout legal without the ms suffix.
    const expected =
      mutable?.type === 'dynamic' || (timeout && !['[', '{'].includes(line.peek().text))
        ? undefined
        : mutable?.type;
    const value = this.parseExpression(line, event, expected);
    if (timeout && line.accept('ms')) {
      this.actionArguments('setTimeout', event, start);
      if (value.type !== 'number') fail('type', value, 'Expected a number value.');
      if (value.kind === 'literal') timerPeriodMs(value.value, value);
      const input = line.accept('using') ? line.take() : undefined;
      const activity = input ? studioTimeoutActivities.find((mode) => mode === input.text) : 'both';
      if (!activity || activity === 'none')
        fail('syntax', input ?? start, 'Choose keyboard, pointer or both for a timeout.');
      line.finish();
      return { ...location(start), kind: 'setTimeout', periodMs: value, activity };
    }
    if (readOnly) fail('context', name, `"${name.text}" is read-only.`);
    if (!mutable) fail('syntax', line.peek(), 'Expected "ms" after the timeout period.');
    if (mutable.type !== 'dynamic' && value.type !== mutable.type)
      fail('type', value, `Expected a ${mutable.type} value.`);
    line.finish();
    return variable
      ? {
          ...location(start),
          kind: 'writeLocal',
          slot: variable.slot,
          value,
          ...(variable.type === 'dynamic' && { dynamic: true as const }),
        }
      : {
          ...location(start),
          kind: global ? 'writeGlobal' : 'writeProperty',
          name: name.text,
          value,
        };
  }

  private readProperty(name: Token, event: BehaviorEvent['kind']) {
    if (name.text.includes('.')) return;
    const property = this.properties.get(name.text);
    if (property && !propertiesAvailable(this.contract, event))
      fail('context', name, 'Properties are only available during simulation.');
    return property;
  }

  private actionArguments<Kind extends BehaviorActionKind>(
    action: Kind,
    event: BehaviorEvent['kind'],
    where: Token,
  ) {
    const entry = this.contract.actions[action];
    if (!entry) fail('context', where, 'This action is unavailable in this language version.');
    if (!entry.events.includes(event)) fail('context', where, entry.unavailable);
    return entry.arguments;
  }

  private condition(left: Expression, operator?: Token, right?: Expression): Condition {
    if (operator && right && (operator.text === 'contains' || operator.text === 'starts')) {
      for (const arg of [left, right])
        if (arg.type !== 'text' && arg.type !== 'dynamic')
          fail('type', arg, 'String comparisons require text.');
      return { kind: 'comparison', left, operator: operator.text, right };
    }
    if (left.type === 'dynamic' || right?.type === 'dynamic')
      return operator && right
        ? { kind: 'comparison', operator: operator.text as Operator, left, right }
        : { kind: 'boolean', left };
    if (isCollectionType(left.type) || isLingoListType(left.type))
      fail('type', left, 'Compare collection entries or counts individually.');
    if (!operator || !right) {
      if (left.type !== 'boolean') fail('type', left, 'Expected a comparison or a boolean value.');
      return { kind: 'boolean', left };
    }
    if (right.type !== left.type) fail('type', right, 'Expected a ' + left.type + ' value.');
    if (
      operator.text !== '==' &&
      operator.text !== '!=' &&
      left.type !== 'number' &&
      left.type !== 'date' &&
      left.type !== 'decimal'
    )
      fail(
        'type',
        operator,
        this.studio
          ? 'Ordering comparisons require number, decimal or date values.'
          : 'Ordering comparisons require number values.',
      );
    return { kind: 'comparison', operator: operator.text as Operator, left, right };
  }

  private parseConditions(line: SourceLine, event: BehaviorEvent['kind']): readonly Condition[] {
    if (this.studio) {
      line.conditional = true;
      const expression = this.parseStudioExpression(line, event, 0);
      line.conditional = false;
      return expression.kind === 'logical' ? expression.conditions : [this.condition(expression)];
    }
    // VNS 1–3 accept comparisons only inside if, joined with and.
    const conditions: Condition[] = [];
    do {
      const left = this.parseExpression(line, event);
      const operator = line.takeOperator(this.contract.comparisons, false);
      conditions.push(
        this.condition(
          left,
          operator,
          operator &&
            this.parseExpression(line, event, left.type === 'dynamic' ? undefined : left.type),
        ),
      );
    } while (line.accept('and'));
    return conditions;
  }

  private structuredReceiver(token: Token) {
    if (token.kind !== 'word') return false;
    const name = token.text.split('.')[0];
    const type =
      this.locals.get(name)?.type ??
      this.properties.get(name)?.type ??
      this.globals.get(name)?.type;
    return (
      !!type &&
      (isLingoListType(type) || type === 'date' || type === 'dynamic') &&
      this.hasVariable(name)
    );
  }

  private hasVariable(name: string) {
    return (
      this.locals.has(name) ||
      (!this.currentFunction && this.parameters.has(name)) ||
      ((!this.currentFunction || this.scriptKind === 'parent') &&
        (this.properties.has(name) || this.globals.has(name)))
    );
  }

  private startsNamedOperand(line: SourceLine, name: string): boolean {
    return (
      this.hasVariable(name) ||
      (line.peek(1).text === '(' && (this.functions.has(name) || !!findMethod(this.base, name)))
    );
  }

  private prefixNot(line: SourceLine): boolean {
    // Older Studio movies may have a variable or a function named not.
    return line.peek().text === 'not' && !this.startsNamedOperand(line, 'not');
  }

  private parseStudioExpression(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    depth: number,
    expected?: ExpressionType,
    followedByCoordinate = false,
  ): Expression {
    const start = line.peek();
    const conditions: Condition[] = [];
    let join: Token | undefined;
    do {
      let prefixes = 0;
      while (this.prefixNot(line)) {
        if (depth + ++prefixes > STUDIO_FUNCTION_LIMITS.expressionDepth)
          fail('limit', line.peek(), 'Expressions are nested too deeply.');
        line.take();
      }
      const left = this.parseJoinedText(
        line,
        event,
        depth + prefixes,
        expected,
        followedByCoordinate,
      );
      // In an older coordinate pair, starts or contains may name the second value.
      const operator =
        followedByCoordinate &&
        (line.peek().text === 'starts' || line.peek().text === 'contains') &&
        this.startsNamedOperand(line, line.peek().text)
          ? undefined
          : line.takeOperator(this.contract.comparisons, false);
      const right =
        operator &&
        this.parseJoinedText(
          line,
          event,
          depth + prefixes,
          left.type === 'dynamic' ? undefined : left.type,
        );
      // A coordinate can be followed by an existing variable named or.
      const next = followedByCoordinate ? undefined : line.takeOperator(['and', 'or'], false);
      if (!join && !prefixes && !operator && !next) return left;
      const term = this.condition(left, operator, right);
      if (join?.text === 'or') term.join = 'or';
      if (prefixes % 2) term.negated = true;
      conditions.push(term);
      join = next;
    } while (join);
    return { ...location(start), kind: 'logical', type: 'boolean', conditions };
  }

  private parseExpression(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    expected?: ExpressionType,
    alternative?: BehaviorParameterType,
    followedByCoordinate = false,
  ): Expression {
    let expression: Expression;
    if (this.studio) {
      expression = this.parseStudioExpression(line, event, 0, expected, followedByCoordinate);
    } else {
      const first = this.parseOperand(line, event);
      expression = first;
      if (this.extended && line.accept('+')) {
        if (first.type !== 'number') fail('type', first, 'Addition requires number values.');
        const terms = [first];
        do {
          const term = this.parseOperand(line, event);
          if (term.type !== 'number') fail('type', term, 'Addition requires number values.');
          terms.push(term);
        } while (line.accept('+'));
        expression = { ...location(first), kind: 'sum', type: 'number', terms };
      }
    }
    if (
      expected &&
      (expression.type === 'dynamic' ||
        (expected === 'list' && expression.type.startsWith('list of ')))
    )
      return {
        ...location(expression),
        kind: 'computed',
        op: 'require',
        type: expected,
        alternative,
        args: [expression],
      };
    if (expected && expression.type !== expected && expression.type !== alternative)
      fail(
        'type',
        expression,
        alternative
          ? `Expected a ${expected} or ${alternative} value.`
          : `Expected a ${expected} value.`,
      );
    return expression;
  }

  private parseJoinedText(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    depth: number,
    expected?: ExpressionType,
    followedByCoordinate = false,
  ): Expression {
    const first = this.parseArithmetic(line, event, depth, false, expected, followedByCoordinate);
    if (line.peek().text !== '&' && line.peek().text !== '&&') return first;
    const args = [first];
    const spaces: boolean[] = [];
    while (line.peek().text === '&' || line.peek().text === '&&') {
      spaces.push(line.take().text === '&&');
      args.push(this.parseArithmetic(line, event, depth, false, undefined, followedByCoordinate));
    }
    return { ...location(first), kind: 'computed', op: 'join', type: 'text', args, spaces };
  }

  private parseArithmetic(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    depth: number,
    product: boolean,
    expected?: ExpressionType,
    followedByCoordinate = false,
  ): Expression {
    const next = () =>
      product
        ? this.parsePrimary(line, event, depth, expected, followedByCoordinate)
        : this.parseArithmetic(line, event, depth, true, expected, followedByCoordinate);
    const first: Expression = next();
    const operations: { operator: ArithmeticOperator; operand: Expression; integerOnly?: true }[] =
      [];
    let type = first.type;
    const operators = this.contract.precedence[product ? 0 : 1];
    const takeOperator = () => {
      // A saved command can use a variable or function called "mod" as its second coordinate.
      if (
        followedByCoordinate &&
        line.peek().text === 'mod' &&
        this.startsNamedOperand(line, 'mod')
      )
        return;
      return line.takeOperator(operators, !product && !followedByCoordinate);
    };
    for (let token = takeOperator(); token; token = takeOperator()) {
      const operator = (token.text === 'mod' ? '%' : token.text) as ArithmeticOperator;
      const operand = next();
      if (type === 'dynamic' || operand.type === 'dynamic') {
        type = 'dynamic';
        operations.push({
          operator,
          operand,
          ...(token.text === 'mod' && { integerOnly: true as const }),
        });
        continue;
      }
      if (token.text === 'mod' && (type !== 'number' || operand.type !== 'number'))
        fail('type', token, 'mod requires two integers.');
      if (
        type === 'date' ||
        operand.type === 'date' ||
        isGeometryType(type) ||
        isGeometryType(operand.type)
      ) {
        const result =
          dateOperationType(type, operator, operand.type) ??
          geometryOperationType(type, operator, operand.type);
        if (!result)
          fail('type', token, `Cannot apply ${operator} to ${type} and ${operand.type}.`);
        type = result;
        operations.push({ operator, operand });
        continue;
      }
      if (
        (type !== 'number' && type !== 'decimal') ||
        (operand.type !== 'number' && operand.type !== 'decimal')
      )
        fail('type', token, 'Arithmetic requires numeric values.');
      if (operator === '%' && !this.parsingAdjustment && type !== operand.type)
        fail('type', token, 'Remainders require matching numeric types.');
      if (operator === '/' || operand.type === 'decimal') type = 'decimal';
      operations.push({ operator, operand });
    }
    if (!operations.length) return first;
    const terms = [first, ...operations.map(({ operand }) => operand)];
    if (
      type === 'number' &&
      operations.every(({ operator }) => operator === '+') &&
      terms.every(
        (term) =>
          term.kind !== 'call' &&
          term.kind !== 'computed' &&
          term.kind !== 'logical' &&
          term.kind !== 'arithmetic' &&
          term.kind !== 'sum' &&
          term.kind !== 'messageArgument',
      )
    )
      return { ...location(first), kind: 'sum', type: 'number', terms };
    return {
      ...location(first),
      kind: 'arithmetic',
      type: type as 'number' | 'decimal' | 'point' | 'date' | 'dynamic',
      first,
      operations,
    };
  }

  private lateBuiltin(token: Token, args: Expression[]): ComputedExpression {
    const receiver = args[0]?.type;
    const name = token.text === 'getAProp' ? 'getaProp' : token.text;
    if (receiver === 'date' && ['getProp', 'getaProp', 'index'].includes(name)) {
      if (args.length !== 2) fail('type', token, 'Expected one date property name.');
      const key = args[1];
      checkDateKey(key);
      // A constructed date has no seconds until they are explicitly assigned.
      const type =
        key.kind === 'literal' && datePart(key.value) !== 'seconds' ? 'number' : 'dynamic';
      return { ...location(token), kind: 'computed', op: 'builtin', type, name, args };
    }
    // Values in a property list carry their own types. Resolve a read only
    // after the receiver and key have both been evaluated exactly once.
    if (
      receiver &&
      (listReaders.has(name) || name === 'index' || name === 'at') &&
      !(args.length === 2 && (name === 'min' || name === 'max')) &&
      (isLingoListType(receiver) ||
        receiver === 'dynamic' ||
        (name === 'getaProp' && receiver.startsWith('list of ')))
    ) {
      const argc = ['count', 'getLast', 'min', 'max', 'duplicate'].includes(name) ? 1 : 2;
      if (args.length !== argc) fail('type', token, 'Invalid arguments for ' + name + '.');
      const key = args[1];
      if (key && key.type !== 'dynamic') {
        if (['getPropAt', 'getAt', 'at'].includes(name) && key.type !== 'number')
          fail('type', key, 'Expected a numeric list position.');
        if (['getProp', 'findPos'].includes(name) && key.type !== 'symbol' && key.type !== 'text')
          fail('type', key, 'Expected a symbol or text property name.');
      }
      if (receiver === 'list' && propertyReaders.has(name) && name !== 'getaProp')
        fail('type', token, 'Expected a property list.');
      const type =
        name === 'duplicate' && isLingoListType(receiver)
          ? receiver
          : ['count', 'getPos', 'findPosNear'].includes(name)
            ? 'number'
            : 'dynamic';
      return { ...location(token), kind: 'computed', op: 'builtin', type, name, args };
    }
    if (token.text === 'voidP') {
      if (args.length !== 1) fail('type', token, 'Expected one value for voidP.');
      return {
        ...location(token),
        kind: 'computed',
        op: 'builtin',
        type: 'boolean',
        name: token.text,
        args,
      };
    }
    if (token.text === 'random') this.usesRandom = true;
    const matches = studioBuiltinSignatures(token.text).filter(
      (s) =>
        s.args.length === args.length &&
        s.args.every((t, i) => args[i].type === 'dynamic' || args[i].type === t),
    );
    if (!matches.length) fail('type', token, `Invalid arguments for ${token.text}.`);
    const first = matches[0].result;
    const type = matches.every((s) => s.result === first) ? first : 'dynamic';
    return { ...location(token), kind: 'computed', op: 'builtin', type, name: token.text, args };
  }

  private numericCall(token: Token, argument: Expression): Expression {
    if (argument.type === 'dynamic') return this.lateBuiltin(token, [argument]);
    try {
      const type = studioBuiltinType(token.text, [argument.type as StudioValueType]);
      if (!type) fail('syntax', token, 'Unknown numeric function.');
      return {
        ...location(token),
        kind: 'call',
        builtin: true,
        name: token.text,
        type,
        args: [argument],
      };
    } catch (error) {
      valueFailure(error, token);
    }
  }

  private chunkExpression(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    depth: number,
    where: Token,
    chunk: TextChunk,
    mode: 'range' | 'count' | 'last',
    source?: Expression,
  ): ComputedExpression {
    if (chunk === 'item') this.itemDelimiterReaders.add(this.currentFunction ?? event);
    const bounds: Expression[] = [];
    if (mode === 'range') {
      if (source) line.expect('[');
      do {
        const bound = this.parseStudioExpression(line, event, depth + 1, 'number');
        if (bound.type !== 'number' && bound.type !== 'dynamic')
          fail('type', bound, 'A text position must be an integer.');
        bounds.push(bound);
      } while (bounds.length === 1 && line.accept(source ? '..' : 'to'));
      if (source) line.expect(']');
    }
    if (!source) {
      if (mode === 'range' || !line.accept('in')) line.expect('of');
      source = this.parsePrimary(line, event, depth + 1);
    }
    if (source.type !== 'text' && source.type !== 'dynamic')
      fail('type', source, 'Choose a text value for a chunk.');
    return {
      ...location(where),
      kind: 'computed',
      op: 'chunk',
      chunk,
      mode,
      type: mode === 'count' ? 'number' : 'text',
      args: [source, ...bounds],
    };
  }

  private listLiteral(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    depth: number,
    token: Token,
    expected?: ExpressionType,
  ): Expression {
    const { properties, values: items } = listEntries<Expression>(line, token, () =>
      this.parseStudioExpression(line, event, depth + 1),
    );
    if (properties || expected === 'list') {
      if (properties) {
        for (let i = 0; i < items.length; i += 2) {
          const key = items[i];
          if (!['symbol', 'text', 'dynamic'].includes(key.type))
            fail('type', key, 'Expected a symbol or text property name.');
        }
      }
      return {
        ...location(token),
        kind: 'computed',
        op: 'createList',
        type: properties ? 'propList' : 'list',
        args: items,
      };
    }
    if (!items.length) {
      const type =
        expected && isCollectionType(expected) && expected.startsWith('list')
          ? expected
          : 'list of number';
      return { ...location(token), kind: 'empty', type };
    }
    return this.listExpression(token, items);
  }

  private listExpression(token: Token, items: Expression[]): ComputedExpression {
    let type: CollectionType | 'dynamic' = 'dynamic';
    let hasDynamic = false;
    for (const item of items) {
      if (item.type === 'dynamic' && !(item.kind === 'computed' && item.op === 'void')) {
        hasDynamic = true;
        continue;
      }
      const listType = 'list of ' + item.type;
      if (!isCollectionType(listType) || (type !== 'dynamic' && type !== listType))
        return {
          ...location(token),
          kind: 'computed',
          op: 'createList',
          type: 'list',
          args: items,
        };
      type = listType;
    }
    return {
      ...location(token),
      kind: 'computed',
      op: 'list',
      type: hasDynamic ? 'dynamic' : type,
      args: items,
    };
  }

  private listReader(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    depth: number,
    token: Token,
    receiver: Expression,
  ): Expression {
    const args = [receiver];
    if (line.accept('(')) {
      if (!line.accept(')')) {
        args.push(this.parseStudioExpression(line, event, depth + 1));
        line.expect(')');
      }
    } else if (!['count', 'getLast', 'min', 'max'].includes(token.text)) {
      fail('syntax', token, 'Expected parentheses after the list method.');
    }
    return this.lateBuiltin(token, args);
  }

  private parsePrimary(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    depth: number,
    expected?: ExpressionType,
    followedByCoordinate = false,
  ): Expression {
    let value = this.parseAtom(line, event, depth, expected, followedByCoordinate);
    while (line.peek().text === '.' || line.peek().text === '[') {
      const operator = line.take();
      if (operator.text === '[') {
        if (++depth > STUDIO_FUNCTION_LIMITS.expressionDepth)
          fail('limit', operator, 'Expressions are nested too deeply.');
        const position = this.parseStudioExpression(line, event, depth, 'number');
        line.expect(']');
        const name =
          isLingoListType(value.type) || value.type === 'dynamic' || value.type === 'date'
            ? 'index'
            : 'getAt';
        value = this.lateBuiltin({ ...operator, text: name }, [value, position]);
        continue;
      }
      const suffix = line.splitPath(line.take());
      if (++depth > STUDIO_FUNCTION_LIMITS.expressionDepth)
        fail('limit', suffix, 'Expressions are nested too deeply.');
      const chunk = studioTextChunks.find((name) => name === suffix.text);
      if (value.type === 'date' && datePart(suffix.text)) {
        value = this.lateBuiltin({ ...suffix, text: 'getProp' }, [value, listKey(suffix)]);
      } else if (
        (value.type === 'propList' || value.type === 'dynamic') &&
        line.peek().text !== '(' &&
        !['count', 'getLast', 'min', 'max'].includes(suffix.text) &&
        !['symbolP', 'ilk', 'string', 'integerP', 'floatP'].includes(suffix.text) &&
        (value.type === 'propList' ||
          (!['length', 'symbol'].includes(suffix.text) &&
            !studioNumericSuffixes.some((s) => s === suffix.text) &&
            !(chunk && ['[', '.'].includes(line.peek().text))))
      ) {
        value = this.lateBuiltin({ ...suffix, text: 'getProp' }, [value, listKey(suffix)]);
      } else if (chunk) {
        const mode = line.accept('.') ? 'count' : 'range';
        if (mode === 'count') line.expect('count');
        value = this.chunkExpression(line, event, depth, suffix, chunk, mode, value);
      } else if (listReaders.has(suffix.text)) {
        value = this.listReader(line, event, depth, suffix, value);
      } else {
        if (
          suffix.kind !== 'word' ||
          (!['length', 'symbol', 'symbolP', 'ilk'].includes(suffix.text) &&
            !studioNumericSuffixes.some((name) => name === suffix.text))
        )
          fail(
            'syntax',
            suffix,
            'Expected a conversion, math function or text property after the dot.',
          );
        value = this.numericCall(suffix, value);
      }
    }
    return value;
  }

  private parseAtom(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    depth: number,
    expected?: ExpressionType,
    followedByCoordinate = false,
  ): Expression {
    const token = line.peek();
    if (depth > STUDIO_FUNCTION_LIMITS.expressionDepth)
      fail('limit', token, 'Expressions are nested too deeply.');
    const chunk = studioTextChunks.find((name) => name === token.text);
    if (
      chunk &&
      (!this.startsNamedOperand(line, chunk) ||
        (!followedByCoordinate &&
          this.hasVariable(chunk) &&
          startsChunkIndex(line.peek(1), line.peek(2))))
    ) {
      line.take();
      return this.chunkExpression(line, event, depth, token, chunk, 'range');
    }
    // Older coordinate pairs can already use "the" as the first variable.
    if (token.kind === 'word' && token.text === 'the' && !this.hasVariable('the')) {
      const first = line.peek(1);
      if (first.text === 'last' || first.text === 'number') {
        line.take();
        line.take();
        const count = first.text === 'number';
        if (count) line.expect('of');
        const name = line.take();
        const chunk = studioTextChunks.find((chunk) => name.text === (count ? chunk + 's' : chunk));
        if (!chunk) fail('syntax', name, 'Expected a character, word, item or line chunk.');
        return this.chunkExpression(line, event, depth, token, chunk, count ? 'count' : 'last');
      }
      if (first.text === 'itemDelimiter') {
        line.take();
        line.take();
        this.itemDelimiterReaders.add(this.currentFunction ?? event);
        return {
          ...location(token),
          kind: 'call',
          builtin: true,
          name: 'itemDelimiter',
          type: 'text',
          args: [],
        };
      }
      const modifier =
        first.kind === 'word' && Object.hasOwn(studioClockModifiers, first.text)
          ? studioClockModifiers[first.text as keyof typeof studioClockModifiers]
          : undefined;
      const rawProperty = modifier ? line.peek(2) : first;
      const property = /^(?:systemDate|systemdate)(?:\.|$)/.test(rawProperty.text)
        ? { ...rawProperty, text: 'systemDate' }
        : rawProperty;
      const call = { ...location(token), kind: 'call', builtin: true } as const;
      if (first.kind === 'word' && first.text === 'sqrt' && line.peek(2).text === 'of') {
        line.take();
        line.take();
        line.take();
        return this.numericCall(
          first,
          this.parsePrimary(line, event, depth + 1, undefined, followedByCoordinate),
        );
      }
      if (
        first.kind === 'word' &&
        (first.text === 'randomSeed' || first.text === 'floatPrecision')
      ) {
        if (first.text === 'randomSeed') this.usesRandom = true;
        else this.usesFloatPrecision = true;
        line.take();
        line.take();
        return { ...call, name: first.text, type: studioMathProperties[first.text], args: [] };
      }
      if (first.kind === 'word' && Object.hasOwn(studioTimeoutProperties, first.text)) {
        if (this.readingFormula === 'value')
          fail('context', first, 'Read inactivity settings directly in a handler or helper.');
        const name = first.text as TimeoutProperty;
        line.take();
        line.take();
        this.usesTimeout = true;
        return { ...call, name, type: studioTimeoutProperties[name], args: [] };
      }
      if (first.kind === 'word' && Object.hasOwn(studioKeyboardProperties, first.text)) {
        if (this.readingFormula)
          fail(
            'context',
            first,
            'Read keyboard state in a handler or helper and capture its value first.',
          );
        const name = first.text as keyof typeof studioKeyboardProperties;
        if (name === 'commandDown') this.usesCommandModifier = true;
        line.take();
        line.take();
        this.keyboardReaders.add(this.currentFunction ?? event);
        return { ...call, name, keyboard: true, type: studioKeyboardProperties[name], args: [] };
      }
      if (first.kind === 'word' && Object.hasOwn(studioTraceProperties, first.text)) {
        const name = first.text as keyof StudioTraceSettings;
        line.take();
        line.take();
        return { ...call, name, type: studioTraceProperties[name], args: [] };
      }
      if (first.kind === 'word' && first.text === 'frameTempo') {
        line.take();
        line.take();
        this.usesFrameTempo = true;
        return { ...call, name: 'frameTempo', type: 'decimal', args: [] };
      }
      if (property.kind === 'word' && Object.hasOwn(studioClockProperties, property.text)) {
        const name = property.text as keyof typeof studioClockProperties;
        if (
          this.readingFormula === 'watch' &&
          (name === 'time' || name === 'date' || name === 'systemDate')
        )
          fail(
            'context',
            property,
            'A watch cannot read the host clock. Try event.tick or the timer.',
          );
        if (modifier && name !== 'date' && name !== 'time')
          fail('syntax', property, 'A time format requires time or date.');
        line.take();
        if (modifier) line.take();
        line.splitPath(line.take());
        return {
          ...call,
          name,
          clock: name,
          clockFormat: modifier ?? 'short',
          type: studioClockProperties[name],
          args: [],
        };
      }
    }
    if (line.accept('(')) {
      const value = this.parseStudioExpression(line, event, depth + 1, expected);
      line.expect(')');
      return value;
    }
    if (
      token.kind === 'word' &&
      token.text === 'VOID' &&
      !this.hasVariable('VOID') &&
      line.peek(1).text !== '('
    ) {
      line.take();
      return { ...location(token), kind: 'computed', op: 'void', type: 'dynamic', args: [] };
    }
    if (
      token.text === '[' ||
      (token.text === 'list' &&
        line.peek(1).text === '(' &&
        !this.functions.has('list') &&
        !findMethod(this.base, 'list'))
    ) {
      line.take();
      if (token.text === 'list') line.expect('(');
      return this.listLiteral(line, event, depth, token, expected);
    }
    if (
      expected &&
      isCollectionType(expected) &&
      expected.startsWith('map') &&
      token.text === '{'
    ) {
      line.take();
      line.expect('}');
      return { ...location(token), kind: 'empty', type: expected };
    }
    if (token.text.includes('.') && this.structuredReceiver(token)) {
      line.take();
      return this.parseOperand(line, event, line.splitPath(token));
    }
    // A qualified script call is a single token. Only a variable receiver
    // can name a list or date here, so imports keep their original dispatch.
    if (token.kind === 'word' && line.peek(1).text === '(' && token.text.includes('.')) {
      const [base, method, extra] = token.text.split('.');
      if (extra === undefined && this.hasVariable(base) && listReaders.has(method)) {
        line.take();
        const receiver = this.parseOperand(line, event, { ...token, text: base });
        return this.listReader(
          line,
          event,
          depth,
          { ...token, text: method, column: token.column + base.length + 1 },
          receiver,
        );
      }
    }
    if (
      token.kind !== 'word' ||
      line.peek(1).text !== '(' ||
      (followedByCoordinate && line.peek(1).column > token.column + token.text.length)
    )
      return this.parseOperand(line, event);
    line.take();
    line.take();
    if (
      this.readingFormula &&
      token.text !== 'voidP' &&
      !propertyReaders.has(token.text) &&
      !studioBuiltinNames.includes(token.text)
    )
      fail(
        'context',
        token,
        this.readingFormula === 'watch'
          ? 'A watch can use captured values and built-in expression functions.'
          : 'Only expression functions are available inside value().',
      );
    const separator = token.text.indexOf('.');
    const imported = separator > 0 ? this.imports.get(token.text.slice(0, separator)) : undefined;
    if (this.currentFunction && imported?.program.scriptKind === 'parent' && !imported.inherited)
      fail('context', token, 'Call parent methods from an event handler.');
    const definition = imported
      ? resolveMethod(imported, token.text.slice(separator + 1))?.definition
      : (this.functions.get(token.text) ?? findMethod(this.base, token.text)?.definition);
    const args: Expression[] = [];
    if (!line.accept(')')) {
      do {
        if (args.length >= STUDIO_FUNCTION_LIMITS.arguments)
          fail('limit', line.peek(), 'Too many function arguments.');
        const parameter = definition?.args[args.length];
        const argument = this.parseStudioExpression(line, event, depth + 1, parameter?.type);
        if (
          parameter &&
          (argument.type === 'dynamic' ||
            (parameter.type === 'list' && argument.type.startsWith('list of ')))
        ) {
          args.push({
            ...location(argument),
            kind: 'computed',
            op: 'require',
            type: parameter.type,
            args: [argument],
          });
        } else {
          if (parameter && parameter.type !== argument.type)
            fail('type', argument, `Expected ${parameter.type} for "${parameter.name}".`);
          args.push(argument);
        }
      } while (line.accept(','));
      line.expect(')');
    }
    if (!definition && (token.text === 'min' || token.text === 'max') && args.length > 2) {
      // Variadic min/max accept matching scalars. Only an explicit mixed
      // list asks for the cross-type ordering of list elements.
      const list = this.listExpression(token, args);
      if (list.op !== 'list') fail('type', token, 'Expected scalar arguments of the same type.');
      return this.lateBuiltin(token, [{ ...list, homogeneous: true }]);
    }
    if (!definition && token.text === 'value') {
      if (args.length !== 1 || (args[0].type !== 'text' && args[0].type !== 'dynamic'))
        fail('type', token, 'Expected one text expression for value.');
      // A formula may depend on movie state. The trace records actual reads only.
      this.itemDelimiterReaders.add(this.currentFunction ?? event);
      this.usesFrameTempo = true;
      this.usesRandom = true;
      return {
        ...location(token),
        kind: 'computed',
        op: 'value',
        type: 'dynamic',
        args,
        scope: {
          globals: [...this.globals.keys()],
          locals: [...this.locals],
          ...(this.currentFunction && { functionName: this.currentFunction.name }),
        },
      };
    }
    if (
      !definition &&
      (token.text === 'voidP' ||
        propertyReaders.has(token.text) ||
        ((listReaders.has(token.text) || token.text === 'at') &&
          args[0] &&
          isLingoListType(args[0].type) &&
          !(args.length === 2 && ['min', 'max'].includes(token.text))) ||
        (args.length === 1 && ['getLast', 'min', 'max'].includes(token.text)) ||
        (studioBuiltinNames.includes(token.text) && args.some((arg) => arg.type === 'dynamic')))
    )
      return this.lateBuiltin(token, args);
    if (definition && definition.args.length !== args.length)
      fail('type', token, `Expected ${definition.args.length} arguments for "${token.text}".`);
    const caller = this.currentFunction ?? event;
    if (definition) {
      if (imported) {
        if (definition.usesKeyboard) this.keyboardReaders.add(caller);
        if (definition.usesTextPoints) this.textPointReaders.add(caller);
        if (definition.usesFieldScroll) this.fieldScrollReaders.add(caller);
        if (definition.usesFields) this.fieldReaders.add(caller);
        if (definition.usesEditShortCuts) this.editShortCutsReaders.add(caller);
        if (definition.usesItemDelimiter) this.itemDelimiterReaders.add(caller);
        if (definition.usesPointer) this.pointerReaders.add(caller);
        if (definition.usesKeyActivity) this.keyActivityReaders.add(caller);
      } else {
        const callers = this.localCallers.get(token.text) ?? new Set<StateReader>();
        callers.add(caller);
        this.localCallers.set(token.text, callers);
      }
    }
    if (!definition && token.text === 'spriteDirectToStage') {
      if (this.currentFunction)
        fail('context', token, 'Read Direct to Stage only in a Studio event handler.');
      if (args.length !== 1) fail('type', token, 'Expected spriteDirectToStage(target).');
      this.directSpriteTarget(args[0]);
      return {
        ...location(token),
        kind: 'call',
        spriteDirectToStage: true,
        name: token.text,
        type: 'boolean',
        args,
      };
    }
    if (!definition && token.text === 'directToStage') {
      if (this.currentFunction)
        fail('context', token, 'Read Direct to Stage only in a Studio event handler.');
      if (args.length !== 1 || args[0].type !== 'text')
        fail('type', token, 'Expected directToStage("member name").');
      const [target] = args;
      if (target.kind !== 'literal' || typeof target.value !== 'string' || !target.value.trim())
        fail('binding', target, 'Use an exact, quoted Cast member name.');
      this.directMember(target.value, target);
      return {
        ...location(token),
        kind: 'call',
        builtin: true,
        name: token.text,
        type: 'boolean',
        args,
      };
    }
    if (!definition && Object.hasOwn(studioMediaReaders, token.text)) {
      const name = token.text as keyof typeof studioMediaReaders;
      const { args: signatures, result } = studioMediaReaders[name];
      if (
        !signatures.some(
          (types) =>
            args.length === types.length && types.every((type, i) => type === args[i].type),
        )
      )
        fail(
          'type',
          token,
          `Invalid argument types for ${name}(${args.map((arg) => arg.type).join(', ')}).`,
        );
      const [target, cue] = args;
      if (isStudioCastCueReader(name)) {
        // The offline Player must know which originals the script needs before it runs.
        if (target.kind !== 'literal' || typeof target.value !== 'string' || !target.value.trim())
          fail('binding', target, 'Use an exact, quoted Cast member name.');
        const member = target.value;
        this.mediaCueMembers.push({
          kind: 'mediaCueMember',
          member,
          memberLocation: { ...location(target), kind: 'literal', type: 'text', value: member },
        });
      } else if (target.kind === 'literal') mediaCueTarget(target.value, target);
      else if (target.kind === 'parameter' && target.type === 'text')
        this.spriteGeometryParameters.add(target.name);
      if (cue?.kind === 'literal') mediaCueIndex(name, cue.value, cue);
      this.usesMediaCues = true;
      return { ...location(token), kind: 'call', name, media: name, type: result, args };
    }
    if (!definition && Object.hasOwn(studioStateReaders, token.text)) {
      const name = token.text as keyof typeof studioStateReaders;
      const signature = studioStateReaders[name];
      if (name === 'keyPressed') {
        const overload = studioKeyPressedSignatures.find(
          ({ args: types }) =>
            types.length === args.length &&
            types.every((type, i) => type === args[i].type || args[i].type === 'dynamic'),
        );
        if (!overload) fail('type', token, 'Expected keyPressed() or keyPressed(text or number).');
        if (args[0]?.kind === 'literal') checkKeyQuery(args[0].value, args[0]);
        this.keyboardReaders.add(caller);
        return {
          ...location(token),
          kind: 'call',
          keyboard: true,
          name,
          type: overload.result,
          args,
        };
      }
      if (
        args.length !== signature.args.length ||
        signature.args.some((type, i) => type !== args[i].type)
      )
        fail('type', token, `Expected ${name}(${signature.args.join(', ')}).`);
      if (name === 'frameTempo') {
        this.usesFrameTempo = true;
        return {
          ...location(token),
          kind: 'call',
          builtin: true,
          type: signature.result,
          name,
          args,
        };
      }
      if (name === 'itemDelimiter' || name === 'mouseItem' || name === 'editShortCutsEnabled') {
        if (name === 'editShortCutsEnabled') this.editShortCutsReaders.add(caller);
        else this.itemDelimiterReaders.add(caller);
        if (name === 'mouseItem') {
          this.pointerReaders.add(caller);
          this.fieldReaders.add(caller);
        }
        return {
          ...location(token),
          kind: 'call',
          builtin: true,
          type: signature.result,
          name,
          args,
        };
      }
      if (Object.hasOwn(studioInputReaders, name)) {
        const input = name as keyof typeof studioInputReaders;
        if (input !== 'lastKeyTicks') this.pointerReaders.add(caller);
        if (input === 'lastKeyTicks' || input === 'lastEventTicks')
          this.keyActivityReaders.add(caller);
        return { ...location(token), kind: 'call', input, type: signature.result, name, args };
      }
      if (Object.hasOwn(studioTimerReaders, name)) {
        const timer = name as keyof typeof studioTimerReaders;
        if (args[0]?.kind === 'literal') {
          if (timer === 'timerName')
            integerInRange(
              args[0].value,
              BEHAVIOR_LIMITS.studioTimers,
              args[0],
              'Timer position',
              1,
            );
          else signalName(args[0].value, args[0], 'A timer name');
        }
        this.usesTimers = true;
        return { ...location(token), kind: 'call', timer, type: signature.result, name, args };
      }
      const metric = Object.hasOwn(studioFieldLayoutReaders, name);
      if (Object.hasOwn(studioTextPointReaders, name)) {
        this.textPointReaders.add(caller);
        this.fieldScrollReaders.add(caller);
        if (name === 'pointToItem') this.itemDelimiterReaders.add(caller);
      }
      if (name === 'scrollTop' || metric) this.fieldScrollReaders.add(caller);
      if (metric && args[1]?.kind === 'literal') linePosition(args[1].value, args[1]);
      const field = Object.hasOwn(studioFieldReaders, name);
      if (field && args[0]?.kind === 'literal' && !isFieldId(args[0].value))
        fail('binding', args[0], 'Expected a field sprite ID.');
      if (name === 'selectionStyle' && args[1].kind === 'literal')
        selectionAttribute(args[1].value, args[1]);
      (field ? this.fieldReaders : this.keyboardReaders).add(caller);
      return {
        ...location(token),
        kind: 'call',
        ...(field ? { field: true as const } : { keyboard: true as const }),
        type: signature.result,
        name,
        args,
      };
    }
    if (!definition && Object.hasOwn(studioVectorReaders, token.text)) {
      if (this.currentFunction)
        fail('context', token, 'Read runtime vectors only in a Studio event handler.');
      const name = token.text as keyof typeof studioVectorReaders;
      const { args: signature, result } = studioVectorReaders[name];
      if (args.length !== signature.length || signature.some((type, i) => type !== args[i].type))
        fail('type', token, `Expected ${name}(${signature.join(', ')}).`);
      args.forEach((arg, i) => {
        if (arg.kind === 'literal') [vectorName, vectorPath, vectorIndex][i](arg.value, arg);
      });
      this.usesVectors = true;
      return { ...location(token), kind: 'call', name, args, type: result, vector: name };
    }
    if (!definition && token.text === 'getPixel') {
      if (this.currentFunction)
        fail('context', token, 'Read bitmap pixels only in a Studio event handler.');
      const { args: signature, result } = studioBitmapReaders.getPixel;
      if (args.length !== signature.length || signature.some((type, i) => type !== args[i].type))
        fail('type', token, `Expected getPixel(${signature.join(', ')}).`);
      args.forEach((arg, index) => {
        if (arg.kind === 'literal') (index === 0 ? bitmapName : bitmapCoordinate)(arg.value, arg);
      });
      this.usesBitmaps = true;
      return {
        ...location(token),
        kind: 'call',
        bitmap: true,
        type: result,
        name: token.text,
        args,
      };
    }
    if (!definition && Object.hasOwn(studioMediaTrackReaders, token.text)) {
      if (this.currentFunction)
        fail('context', token, 'Read video tracks only in a Studio event handler.');
      const name = token.text as keyof typeof studioMediaTrackReaders;
      const { args: signature, result } = studioMediaTrackReaders[name];
      if (args.length !== signature.length || signature.some((type, i) => type !== args[i].type))
        fail('type', token, `Expected ${name}(${signature.join(', ')}).`);
      const [target, track] = args;
      args[0] = this.mediaSpriteTarget(target, 'track');
      if (track?.kind === 'literal') mediaTrackNumber(track.value, track);
      return { ...location(token), kind: 'call', mediaTrack: name, type: result, name, args };
    }
    if (!definition && Object.hasOwn(studioPanoramaReaders, token.text)) {
      if (this.currentFunction)
        fail('context', token, 'Read a panorama only in a Studio event handler.');
      const name = token.text as keyof typeof studioPanoramaReaders;
      const { args: signature, result } = studioPanoramaReaders[name];
      if (args.length !== signature.length || signature.some((type, i) => type !== args[i].type))
        fail('type', token, 'Expected ' + name + '(' + signature.join(', ') + ').');
      const [target, id] = args;
      args[0] = this.mediaSpriteTarget(target, 'panorama');
      if (name === 'getHotSpotRect' && id.kind === 'literal') hotspotId(id.value, id);
      return { ...location(token), kind: 'call', panorama: name, type: result, name, args };
    }
    if (!definition && Object.hasOwn(studioGeometryReaders, token.text)) {
      if (this.currentFunction)
        fail('context', token, 'Read Stage sprite geometry only in a Studio event handler.');
      const name = token.text as keyof typeof studioGeometryReaders;
      const { args: signature, result } = studioGeometryReaders[name];
      if (args.length !== signature.length || signature.some((type, i) => type !== args[i].type))
        fail('type', token, `Expected ${name}(${signature.join(', ')}).`);
      if (name === 'moveableSprite') this.usesMoveableSprite = true;
      if (name === 'spriteConstraint') this.usesSpriteConstraint = true;
      const pair = isStudioSpriteHitReader(name);
      if (pair) this.usesSpriteHits = true;
      for (let i = 0; i < (pair ? 2 : 1); i++) {
        const target = args[i];
        if (target.kind === 'field' && target.name === 'event.spriteId') {
          this.eventSpriteGeometry = true;
          if (name === 'spriteChannel') this.eventSpriteChannel = true;
        } else args[i] = this.geometryTarget(target, 'Stage sprite');
      }
      return { ...location(token), kind: 'call', spriteGeometry: true, type: result, name, args };
    }
    if (!definition && Object.hasOwn(studioMessageReaders, token.text)) {
      if (this.currentFunction || !isStudioMessageEvent(event))
        fail('context', token, 'Read message arguments only in a Studio message handler.');
      const name = token.text as keyof typeof studioMessageReaders;
      if (args.length !== 1 || args[0].type !== 'number')
        fail('type', token, `${name} expects one integer argument index.`);
      const index = args[0];
      if (index.kind === 'literal')
        integerInRange(
          index.value,
          BEHAVIOR_LIMITS.spriteMessageArguments,
          index,
          'Argument index',
          1,
        );
      return {
        ...location(token),
        kind: 'messageArgument',
        name,
        type: studioMessageReaders[name],
        index,
      };
    }
    let type = definition?.result;
    if (!type) {
      try {
        if (token.text === 'random') this.usesRandom = true;
        type = studioBuiltinType(
          token.text,
          args.map((arg) => arg.type as StudioValueType),
        );
      } catch (error) {
        if (error instanceof TypeError) fail('type', token, error.message);
        throw error;
      }
    }
    if (!type) fail('syntax', token, `Unknown function "${token.text}".`);
    // A later user declaration may share a name with an added built-in. Keep
    // the overload selected here when interpreting earlier helper bodies.
    return {
      ...location(token),
      kind: 'call',
      type,
      name: token.text,
      args,
      ...(!definition && { builtin: true as const }),
    };
  }

  private parseOperand(
    line: SourceLine,
    event: BehaviorEvent['kind'],
    token = line.take(),
  ): Operand {
    const expressionConstant =
      token.text === 'PI' ||
      Object.hasOwn(studioTextConstants, token.text) ||
      Object.hasOwn(studioBooleanConstants, token.text);
    let expression = literal(
      token,
      this.studio && expressionConstant && !this.hasVariable(token.text),
    );
    if (!expression) {
      const name = token.text;
      const global = this.globals.get(name);
      if (
        global &&
        (!this.currentFunction || this.scriptKind === 'parent') &&
        !this.locals.has(name)
      )
        return { ...location(token), kind: 'global', name, type: global.type };
      if (this.currentFunction) {
        const local = this.locals.get(name);
        const property = this.scriptKind === 'parent' && this.properties.get(name);
        if (!local && property)
          return { ...location(token), kind: 'property', name, type: property.type };
        if (!local)
          fail('context', token, 'Functions can only read arguments and local variables.');
        return { ...location(token), kind: 'local', ...local };
      }
      const fields = this.contract.events[event]?.fields ?? {};
      if (Object.hasOwn(fields, name)) {
        expression = { ...location(token), kind: 'field', name, type: fields[name] };
      } else if (name.includes('.')) {
        fail('context', token, `Field "${name}" is unavailable in this handler.`);
      } else {
        const variable = this.locals.get(name);
        if (variable) return { ...location(token), kind: 'local', ...variable };
        const property = this.readProperty(token, event);
        if (property) return { ...location(token), kind: 'property', name, type: property.type };
        const parameter = this.parameters.get(name);
        if (!parameter)
          fail(
            'syntax',
            token,
            this.extended
              ? 'Expected a literal, local variable, parameter or event field.'
              : 'Expected a literal, parameter or event field.',
          );
        expression = { ...location(token), kind: 'parameter', name, type: parameter.type };
      }
    }
    return expression;
  }
}

export function compileBehavior(
  source: string,
  version: number = BEHAVIOR_PREVIEW_VERSION,
): Result<{ program: BehaviorProgram }> {
  const contract = behaviorLanguageContract(version);
  if (!contract) return unsupportedVersion(version);
  return compile(source, contract);
}

/** Studio source is admitted only by a host that explicitly compiles for Studio. */
export function compileStudioBehavior(
  source: string,
  version: number = BEHAVIOR_STUDIO_VERSION,
  scope?: BehaviorStudioScope | StudioScriptKind,
  definitions: readonly StudioScriptSource[] = [],
): Result<{ program: BehaviorProgram }> {
  if (version !== BEHAVIOR_STUDIO_VERSION) return unsupportedVersion(version);
  const contract: CompilerContract = studioBehaviorLanguageContract();
  // Compile each reachable definition once. In particular a diamond of imports must
  // neither duplicate code nor expose unrelated (possibly unapproved) definitions.
  const compiled = new Map<string, BehaviorProgram>();
  const visiting = new Set<string>();
  function resolve(id: string, where: BehaviorLocation): BehaviorProgram {
    const saved = definitions.find((definition) => definition.id === id);
    if (!saved || saved.version !== BEHAVIOR_STUDIO_VERSION)
      fail('binding', where, `Missing Studio script "${id}".`);
    const existing = compiled.get(id);
    if (existing) return existing;
    if (visiting.has(id)) fail('binding', where, `Circular script import "${id}".`);
    if (visiting.size >= 50) fail('limit', where, 'Too many nested script dependencies.');
    visiting.add(id);
    const result = compile(saved.source, contract, resolve);
    visiting.delete(id);
    if (!result.ok) {
      const { code, line, column, message } = result.error;
      fail(code, where, `Script "${id}" at ${line}:${column}. ${message}`);
    }
    compiled.set(id, result.program);
    return result.program;
  }
  const result = compile(
    source,
    contract,
    resolve,
    isStudioBehaviorScope(scope) ? scope : undefined,
  );
  if (!scope || !result.ok) return result;
  if (result.program.scriptKind || scope === 'module' || scope === 'parent') {
    if (result.program.scriptKind === scope) return result;
    return {
      ok: false,
      error: {
        ...START,
        code: 'context',
        message:
          scope === 'module' || scope === 'parent'
            ? `Start a ${scope} script with "${scope}".`
            : 'Shared scripts are imported by Behaviors and cannot be attached directly.',
      },
    };
  }
  const context = `studio-${scope}` as const;
  const invalid = result.program.handlers.find(
    ({ kind }) => contract.events[kind]?.context !== context,
  );
  return invalid
    ? {
        ok: false,
        error: {
          ...location(invalid),
          code: 'context',
          message: `This handler cannot run in ${scope} scope.`,
        },
      }
    : result;
}

function compile(
  source: string,
  contract: CompilerContract,
  resolve?: ResolveScript,
  attachment?: BehaviorStudioScope,
): Result<{ program: BehaviorProgram }> {
  try {
    if (source.length > contract.limits.sourceLength)
      fail('limit', START, 'Behavior source is too long.');
    const lines = source.split(behaviorLineBreak);
    if (lines.length > contract.limits.lines) {
      fail('limit', { line: contract.limits.lines + 1, column: 1 }, 'Behavior has too many lines.');
    }
    const end = { line: lines.length, column: (lines.at(-1)?.length ?? 0) + 1 };
    // Unbound Cast definitions can mix classic keys with e.g. startMovie.
    // Infer only for source inspection. Actual bindings always pass their scope.
    if (
      !attachment &&
      contract.version === BEHAVIOR_STUDIO_VERSION &&
      /\bon\s+key(?:down|up)\b/i.test(source)
    ) {
      for (const line of lines) {
        const name = /^\s*on\s+([\w]+)/i.exec(line)?.[1];
        if (!name) continue;
        const event = studioEventForAlias(name) ?? name;
        if (!Object.hasOwn(contract.events, event)) continue;
        const scope = contract.events[event as BehaviorLanguageEventKind]?.context.slice(7);
        if (isStudioBehaviorScope(scope)) {
          attachment = scope;
          break;
        }
      }
    }
    return { ok: true, program: new Parser(lines, end, contract, resolve, attachment).parse() };
  } catch (error) {
    return failure(error);
  }
}

function runtimeContract(version: number): CompilerContract | undefined {
  return version === BEHAVIOR_STUDIO_VERSION
    ? studioBehaviorLanguageContract()
    : behaviorLanguageContract(version);
}

/** Validate a source against the original version 1 preview. */
export function compilePreviewBehavior(source: string, version: number) {
  return version === BEHAVIOR_PREVIEW_VERSION
    ? compileBehavior(source, version)
    : unsupportedVersion(version);
}

export function validateBehaviorBindings(
  program: BehaviorProgram,
  bindings: BehaviorBindings,
  resolver: BehaviorBindingResolver = {},
): Result<{ bindings: BehaviorBindings }> {
  const contract = runtimeContract(program.version);
  if (!contract) return unsupportedVersion(program.version);
  try {
    const values: Record<string, BehaviorValue> = Object.create(null);
    for (const parameter of program.parameters) {
      const { name, type, defaultValue } = parameter;
      const value = Object.hasOwn(bindings, name) ? bindings[name] : defaultValue;
      if (value === undefined) fail('binding', parameter, `Set a value for parameter "${name}".`);
      if (typeof value === 'string' && value.length > contract.limits.sourceLength) {
        fail('limit', parameter, `The value of parameter "${name}" is too long.`);
      }
      switch (type) {
        case 'number':
          if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
            fail('binding', parameter, `Parameter "${name}" requires a safe integer.`);
          }
          break;
        case 'decimal':
          if (typeof value !== 'number' || !Number.isFinite(value))
            fail('binding', parameter, `Parameter "${name}" requires a finite decimal.`);
          break;
        case 'boolean':
          if (typeof value !== 'boolean')
            fail('binding', parameter, `Parameter "${name}" requires a boolean.`);
          break;
        case 'text':
          if (typeof value !== 'string')
            fail('binding', parameter, `Parameter "${name}" requires text.`);
          break;
        case 'node':
        case 'resource': {
          if (typeof value !== 'string' || !value.trim()) {
            fail('binding', parameter, `Choose a ${type} for parameter "${name}".`);
          }
          const exists = type === 'node' ? resolver.nodeExists : resolver.resourceExists;
          if (exists && !exists(value))
            fail('binding', parameter, `The ${type} for "${name}" is unavailable.`);
          break;
        }
      }
      values[name] = value;
    }
    return { ok: true, bindings: values };
  } catch (error) {
    return failure(error);
  }
}

const instanceLifecycle: Partial<Record<StudioPositionEventKind, string>> = {
  moviePrepared: 'prepareMovie',
  movieStarted: 'startMovie',
  movieStopped: 'stopMovie',
  framePrepared: 'prepareFrame',
  frameExited: 'exitFrame',
};

function childReceiver(program: BehaviorProgram, instance: string) {
  return program.imports?.find(
    (item) => item.alias === instance && !item.inherited && item.program.scriptKind === 'parent',
  );
}

/** Only the owning movie's declared instance may receive its timer and lifecycle calls. */
export function studioInstanceCallback(program: BehaviorProgram, event: BehaviorEvent) {
  if (!('instance' in event) || !event.instance) return;
  const receiver = childReceiver(program, event.instance);
  if (!receiver) return;
  const name = event.kind === 'timer' ? (event.handler ?? 'timer') : instanceLifecycle[event.kind];
  if (!name) return;
  const definition = findMethod(receiver, name)?.definition;
  // Lifecycle calls are optional. A missing explicit timer callback is a normal call error.
  if (event.kind !== 'timer' && !definition) return;
  return { name, definition, declaration: receiver.declaration };
}

export function studioTimerInstanceReadsKeys(
  program: BehaviorProgram,
  instance: string,
  handler: string,
) {
  const receiver = childReceiver(program, instance);
  if (!receiver) return false;
  return (
    !!findMethod(receiver, handler)?.definition.usesKeyboard ||
    Object.values(instanceLifecycle).some(
      (name) => findMethod(receiver, name)?.definition.usesKeyboard,
    )
  );
}

function findHandler(program: BehaviorProgram, event: BehaviorEvent): Handler | undefined {
  if ('instance' in event && event.instance) {
    const callback = studioInstanceCallback(program, event);
    if (!callback) return;
    const alias = event.instance;
    const where = callback.declaration ?? START;
    const text = (value: string): Expression => ({
      ...where,
      kind: 'literal',
      type: 'text',
      value,
    });
    // Reuse ordinary method dispatch, including inherited properties, signature checks,
    // rollback and the same call and instruction budgets as a source-level "call".
    return {
      ...where,
      kind: event.kind,
      body: [
        {
          ...where,
          kind: 'invoke',
          ancestor: false,
          receivers: [alias],
          broadcast: false,
          method: text(callback.name),
          args:
            event.kind === 'timer' && callback.definition?.args.length
              ? [text(event.timerName)]
              : [],
        },
      ],
    };
  }
  return program.handlers.find(
    (handler) =>
      canonicalHandlerKind(handler.kind) === canonicalHandlerKind(event.kind) &&
      (handler.kind === 'message' ||
        !handler.keyPhase ||
        ('phase' in event && handler.keyPhase === event.phase)) &&
      ((event.kind !== 'primaryPointer' && event.kind !== 'primaryKey') ||
        (handler.kind !== 'message' &&
          (handler.primaryHandler ?? handler.kind) === (event.handler ?? event.kind))) &&
      ((event.kind !== 'timer' && event.kind !== 'spriteTimer' && event.kind !== 'timeOut') ||
        (handler.kind !== 'message' &&
          (handler.timerHandler ?? handler.kind) === (event.handler ?? event.kind))) &&
      (handler.kind !== 'message' || (event.kind === 'message' && handler.name === event.name)),
  );
}

export function behaviorHandlerLocation(
  program: BehaviorProgram,
  event: BehaviorEvent,
): BehaviorLocation | undefined {
  const handler = findHandler(program, event);
  return handler && location(handler);
}

export function hasBehaviorHandler(program: BehaviorProgram, event: BehaviorEvent): boolean {
  return findHandler(program, event) !== undefined;
}

export class BehaviorBudget {
  private lastTime: number | undefined;
  private messagesAtTime = 0;
  private messagesInRun = 0;

  chargeSends(sends: readonly BehaviorLocation[], timeSeconds: number, depth: number): void {
    this.chargeMessages(sends, timeSeconds, depth, 'Message', 'messages', 'simulation');
  }

  chargeScoreSignals(signals: readonly BehaviorLocation[], tick: number, depth: number): void {
    this.chargeMessages(signals, tick, depth, 'Score signal', 'Score signals', 'Studio');
  }

  chargeStudioMessages(
    messages: readonly (BehaviorLocation & { kind: 'signalScore' | 'spriteSend' })[],
    tick: number,
    depth: number,
  ): void {
    if (messages.some(({ kind }) => kind === 'spriteSend')) {
      this.chargeMessages(messages, tick, depth, 'Message', 'messages', 'Studio');
    } else {
      this.chargeScoreSignals(messages, tick, depth);
    }
  }

  private chargeMessages(
    sends: readonly BehaviorLocation[],
    time: number,
    depth: number,
    singular: string,
    plural: string,
    host: string,
  ): void {
    if (!sends.length) return;
    if (depth >= BEHAVIOR_LIMITS.messageDepth)
      fail('limit', sends[0], `${singular} chain is too deep.`);
    const alreadyAtTime = this.lastTime === time ? this.messagesAtTime : 0;
    const remainingInRun = BEHAVIOR_LIMITS.messagesPerRun - this.messagesInRun;
    const remainingAtTime = BEHAVIOR_LIMITS.messagesPerTime - alreadyAtTime;
    if (sends.length > remainingInRun && remainingInRun <= remainingAtTime) {
      fail('limit', sends[remainingInRun], `Too many ${plural} in this ${host} run.`);
    }
    if (sends.length > remainingAtTime) {
      fail('limit', sends[remainingAtTime], `Too many ${plural} at this ${host} time.`);
    }
    this.lastTime = time;
    this.messagesAtTime = alreadyAtTime + sends.length;
    this.messagesInRun += sends.length;
  }
}

export function createBehaviorBudget(): BehaviorBudget {
  return new BehaviorBudget();
}

function eventFields(
  event: BehaviorEvent,
  messageArgs: readonly StudioMessagePayload[],
): BehaviorBindings {
  const first = messageArgs[0];
  switch (event.kind) {
    case 'run':
      return {};
    case 'connectionAdded':
      return {
        'event.edgeId': event.edgeId,
        'event.source': event.source,
        'event.target': event.target,
      };
    case 'queueChanged':
      return { 'queue.previousLength': event.previous, 'queue.length': event.current };
    case 'message':
      return { 'event.source': event.source, 'event.target': event.target };
    case 'framePrepared':
    case 'frameEntered':
    case 'frameExited':
    case 'moviePrepared':
    case 'movieStarted':
    case 'movieStopped':
    case 'scenePrepared':
    case 'sceneEntered':
    case 'sceneExited':
    case 'spriteStep':
    case 'spriteEntered':
    case 'spriteExited':
    case 'spriteActivated':
    case 'primaryPointer':
    case 'spritePointer':
    case 'castPointer':
    case 'framePointer':
    case 'moviePointer':
    case 'primaryKey':
    case 'spriteKey':
    case 'castKey':
    case 'frameKey':
    case 'movieKey':
    case 'spriteMessage':
    case 'castMessage':
    case 'frameMessage':
    case 'movieMessage':
    case 'hotspotEnter':
    case 'hotspotExit':
    case 'hotspotClick':
    case 'nodeEnter':
    case 'nodeExit':
    case 'spriteHotspotEnter':
    case 'spriteHotspotExit':
    case 'spriteHotspotClick':
    case 'spriteNodeEnter':
    case 'spriteNodeExit':
    case 'spriteCuePassed':
    case 'castCuePassed':
    case 'frameCuePassed':
    case 'cuePassed':
    case 'spriteMediaEnded':
    case 'castMediaEnded':
    case 'frameMediaEnded':
    case 'mediaEnded':
    case 'timer':
    case 'spriteTimer':
    case 'timeOut':
    case 'spriteContact':
    case 'spriteContactBegin':
    case 'spriteContactImpact':
    case 'spriteContactEnd':
      return {
        'event.sceneId': event.sceneId,
        'event.frame': event.frame,
        'event.tick': event.tick,
        'event.arrivalOrdinal': event.arrivalOrdinal,
        ...('spriteId' in event
          ? {
              'event.spriteId': event.spriteId,
              'event.spanId': event.spanId,
              'event.bodyId': event.bodyId ?? '',
            }
          : {}),
        ...('colliderId' in event
          ? {
              'event.colliderId': event.colliderId,
              'event.otherBodyId': event.otherBodyId,
              'event.otherColliderId': event.otherColliderId,
              'event.contactId': event.contactId ?? '',
              'event.contactKind': event.contactKind ?? 'begin',
              'event.normalImpulseMilliNs':
                event.kind === 'spriteContactImpact' ? event.normalImpulseMilliNs : 0,
            }
          : {}),
        ...(event.kind === 'spriteActivated' ? { 'event.input': event.input } : {}),
        ...(event.kind === 'primaryPointer' || event.kind === 'primaryKey'
          ? { 'event.handler': event.handler ?? event.kind }
          : {}),
        ...('phase' in event
          ? {
              'event.phase': event.phase,
              'event.shift': event.shift,
              'event.ctrl': event.ctrl,
              'event.alt': event.alt,
              'event.meta': event.meta,
            }
          : {}),
        ...('key' in event
          ? {
              'event.key': event.key,
              'event.code': event.code,
              'event.repeat': event.repeat,
            }
          : {}),
        ...('pointerType' in event
          ? {
              'event.pointerType': event.pointerType,
              'event.button': event.button,
              'event.x': event.x,
              'event.y': event.y,
              'event.charIndex': event.charIndex,
              'event.wordIndex': event.wordIndex,
              'event.lineIndex': event.lineIndex,
            }
          : {}),
        ...('periodMs' in event
          ? {
              'event.periodMs': event.periodMs,
              'event.dueTick': event.dueTick,
              'event.iteration': event.iteration,
              ...(event.kind === 'timeOut'
                ? { 'event.activity': event.activity, 'event.handler': event.handler ?? event.kind }
                : {
                    'event.timerName': event.timerName,
                    'event.handler': event.handler ?? event.kind,
                    'event.repeating': event.repeating,
                    'event.persistent': event.persistent,
                    'event.senderBindingId': event.senderBindingId,
                    'event.senderSpriteId': event.senderSpriteId,
                  }),
            }
          : {}),
        ...('castId' in event ? { 'event.castId': event.castId } : {}),
        ...('panoramaNode' in event
          ? {
              'event.panoramaNode': event.panoramaNode,
              'event.targetNodeId': event.targetNodeId,
              'event.hotspotId': event.hotspotId,
              'event.pan': event.pan,
              'event.tilt': event.tilt,
              'event.fieldOfView': event.fieldOfView,
            }
          : {}),
        ...('mediaKind' in event
          ? {
              'event.mediaKind': event.mediaKind,
              'event.channel': event.channel,
              'event.timeMs': event.timeMs,
            }
          : {}),
        ...('cuePointNumber' in event
          ? {
              'event.cuePointNumber': event.cuePointNumber,
              'event.cuePointName': event.cuePointName,
            }
          : {}),
        ...('message' in event
          ? {
              'event.message': event.message,
              'event.senderSpriteId': event.senderSpriteId,
              'event.senderBindingId': event.senderBindingId,
              'event.payloadType': first?.type ?? 'none',
              ...(first && { [`event.${first.type}Value`]: first.value }),
              'event.argumentCount': messageArgs.length,
            }
          : {}),
      };
  }
}

function debugVariable(
  name: string,
  { value, type }: ValueResult,
  precision?: number,
): DebugVariable {
  const text = studioValueText(value, type, () => precision);
  return {
    name,
    type,
    value: text.length <= 512 ? text : text.slice(0, 511).replace(/[\uD800-\uDBFF]$/u, '') + '…',
  };
}

/** Match the fields visible to the script, including typed message values and defaults. */
export function studioDebugEventFields(event: BehaviorStudioEvent): DebugVariable[] {
  const contract: CompilerContract = studioBehaviorLanguageContract();
  const types = contract.events[event.kind]?.fields ?? {};
  const args = 'message' in event ? (event.args ?? (event.payload ? [event.payload] : [])) : [];
  const fields = eventFields(event, args);
  const variables: DebugVariable[] = [];
  for (const [name, type] of Object.entries(types)) {
    if (Object.hasOwn(fields, name))
      variables.push(debugVariable(name.slice('event.'.length), { type, value: fields[name] }));
  }
  return variables;
}

function compare(operator: Operator, left: BehaviorValue, right: BehaviorValue): boolean {
  if (operator === '==') return left === right;
  if (operator === '!=') return left !== right;
  if (operator === 'contains' || operator === 'starts') {
    const index = textOffset(right as string, left as string);
    return operator === 'starts' ? index === 1 : index > 0;
  }
  if (typeof left !== 'number' || typeof right !== 'number') return false;
  switch (operator) {
    case '<':
      return left < right;
    case '<=':
      return left <= right;
    case '>':
      return left > right;
    case '>=':
      return left >= right;
  }
}

export function createBehaviorInstanceState(program: BehaviorProgram): BehaviorInstanceState {
  return createBehaviorGlobalState(program.properties ?? []);
}

export function sameBehaviorGlobal(a: BehaviorProperty, b: BehaviorProperty) {
  return (
    a.name === b.name &&
    a.type === b.type &&
    JSON.stringify(a.initialValue) === JSON.stringify(b.initialValue)
  );
}

export function createBehaviorGlobalState(
  declarations: readonly BehaviorProperty[],
): Record<string, StudioValue> {
  return Object.fromEntries(
    declarations.map(({ name, initialValue }) => [
      name,
      typeof initialValue === 'object' ? structuredClone(initialValue) : initialValue,
    ]),
  );
}

function copyInstanceState(
  properties: readonly BehaviorProperty[],
  state: BehaviorInstanceState,
  maxText: number,
): Result<{ state: Record<string, StudioValue> }> {
  const entries: [string, StudioValue][] = [];
  for (const property of properties) {
    const value = Object.hasOwn(state, property.name) ? state[property.name] : undefined;
    if (
      value === undefined ||
      (property.type === 'symbol' && !validStudioSymbol(value)) ||
      (property.type === 'date' && !validStudioDate(value)) ||
      (isLingoListType(property.type)
        ? !validLingoList(property.type, value)
        : isCollectionType(property.type)
          ? !validCollection(property.type, value)
          : isGeometryType(property.type)
            ? !validGeometry(property.type, value)
            : typeof value !== typeof property.initialValue) ||
      (typeof value === 'number' &&
        (property.type === 'decimal' ? !Number.isFinite(value) : !Number.isSafeInteger(value))) ||
      (typeof value === 'string' && value.length > maxText)
    )
      return {
        ok: false,
        error: {
          ...location(property),
          code: 'binding',
          message: `Property "${property.name}" state requires a valid ${property.type}.`,
        },
      };
    entries.push([property.name, typeof value === 'object' ? structuredClone(value) : value]);
  }
  return { ok: true, state: Object.fromEntries(entries) };
}

export type StudioMessagePropagation = 'pass' | 'stopEvent';

interface BehaviorCursor {
  branch: 'handler' | 'then' | 'else' | 'repeat' | 'case';
  choice?: number;
  next: number;
  /** Iterations after the current one. The count expression runs just once. */
  remaining?: number;
  /** Pre-evaluated range or list data and progress survive play marker. */
  iteration?: number;
  origin?: number;
  items?: readonly ValueResult[];
}

/** JSON checkpoint owned by the worker. The program and current state stay with the binding. */
export interface BehaviorContinuation {
  frames: readonly BehaviorCursor[];
  locals: readonly [number, StudioValue | ValueResult][];
  actions: number;
  instructions: number;
  calls: number;
  formulaLength?: number;
  propagation?: 'stopEvent';
}

type RepeatStatement = Extract<Statement, { kind: 'repeat' }>;
type ExecutionFrame = BehaviorCursor & { body: readonly Statement[]; loop?: RepeatStatement };

interface DebugInvocation {
  statement: Statement;
  sourceId?: string;
  functionName?: string;
  program: BehaviorProgram;
  instancePrefix: string;
  locals: ReadonlyMap<number, StudioValue | ValueResult>;
}

interface DebugSnapshot {
  event: BehaviorEvent;
  frames: { display: BehaviorDebugFrame; variables: ReadonlyMap<string, ValueResult> }[];
  settings: Pick<
    BehaviorRunOptions,
    | 'floatPrecision'
    | 'itemDelimiter'
    | 'timeoutState'
    | 'timerStartTick'
    | 'frameTempo'
    | 'randomSeed'
    | 'traceSettings'
  >;
}

// Use the restricted grammar of value(), with no functions, imports, host callbacks
// or statements supplied by the watch. Each expression has a fresh runtime budget
// and writes just one private result slot. No output goes to Message or replay.
function evaluateDebugWatch(snapshot: DebugSnapshot, index: number, name: string): DebugVariable {
  const error = (value: string) => ({ name, type: 'error', value });
  const { event, settings } = snapshot;
  const frame = snapshot.frames[index];
  if (!frame || !('tick' in event)) return error('Select a paused Studio frame.');
  if (!name.trim() || name.length > studioWatchLength)
    return error(`Enter one expression of up to ${studioWatchLength} characters.`);
  try {
    const direct = frame.variables.get(name.trim());
    if (direct) return debugVariable(name, direct, settings.floatPrecision);
    const slots = new Map<string, LocalSlot>();
    const values = new Map<number, StudioValue | ValueResult>();
    for (const [key, result] of frame.variables) {
      const slot = slots.size;
      slots.set(key, { slot, type: result.type === 'void' ? 'dynamic' : result.type });
      values.set(slot, result.type === 'void' ? result : result.value);
    }

    const body: Statement[] = [];
    const program: BehaviorProgram = {
      version: BEHAVIOR_STUDIO_VERSION,
      parameters: [],
      contexts: [],
      handlers: [{ ...START, kind: event.kind, body }],
    };
    // The prompt has its own 256-character bound. Tokenizing must not charge
    // the interrupted handler's step counter.
    const value = Parser.formula(
      name,
      START,
      program,
      { globals: [], locals: [...slots] },
      event.kind,
      () => {},
      'watch',
    );
    const slot = slots.size;
    body.push({ ...START, kind: 'writeLocal', slot, dynamic: true, value });
    const run = executeBehavior(program, {}, event, settings, { slots, values });
    if (!run.ok) return error(run.error.message);
    return debugVariable(
      name,
      localResult(values, { slot, type: 'dynamic' }, START),
      settings.floatPrecision,
    );
  } catch (cause) {
    return error(
      cause instanceof LanguageError
        ? cause.diagnostic.message
        : 'Cannot evaluate this expression.',
    );
  }
}

function executionFrames(body: readonly Statement[], resume?: BehaviorContinuation) {
  const frames: ExecutionFrame[] = [{ branch: 'handler', next: resume?.frames[0].next ?? 0, body }];
  if (!resume) return frames;
  // The parent has already advanced past the block. Follow the saved branch
  // without evaluating the condition, count or any earlier effects again.
  for (const cursor of resume.frames.slice(1)) {
    const parent = frames.at(-1)!;
    const owner = parent.body[parent.next - 1];
    if (owner.kind === 'repeat') frames.push({ ...cursor, body: owner.body, loop: owner });
    else if (owner.kind === 'if')
      frames.push({ ...cursor, body: cursor.branch === 'then' ? owner.body : owner.otherwise! });
    else if (
      owner.kind === 'case' &&
      cursor.branch === 'case' &&
      cursor.choice !== undefined &&
      owner.choices[cursor.choice]
    )
      frames.push({ ...cursor, body: owner.choices[cursor.choice].body });
    else fail('context', owner, 'The paused handler no longer matches the script.');
  }
  return frames;
}

function savedLocals(
  frames: readonly ExecutionFrame[],
  locals: Map<number, StudioValue | ValueResult>,
  where: BehaviorLocation,
) {
  // Slots from a closed branch or a completed iteration are out of scope.
  const active = new Set<number>();
  for (const frame of frames) {
    if (frame === frames.at(-1) && frame.next === frame.body.length) continue;
    for (const statement of frame.body.slice(0, frame.next)) {
      if (statement.kind === 'writeLocal') active.add(statement.slot);
      if (
        statement.kind === 'repeat' &&
        'target' in statement.plan &&
        statement.plan.target.kind === 'local'
      )
        active.add(statement.plan.target.slot);
    }
  }
  const values = [...locals].filter(([slot]) => active.has(slot));
  // List snapshots and locals share the saved-state budget.
  const snapshots = frames.flatMap((frame) => (frame.items ? [frame.items] : []));
  const serialized = JSON.stringify(values);
  const bytes = snapshots.length ? serialized + JSON.stringify(snapshots) : serialized;
  if (
    bytes.length > STUDIO_CONTINUATION_LOCAL_BYTES ||
    new TextEncoder().encode(bytes).length > STUDIO_CONTINUATION_LOCAL_BYTES
  )
    fail('limit', where, 'Saved local values exceed 64 KiB for play marker.');
  return JSON.parse(serialized) as [number, StudioValue | ValueResult][];
}

export function isStudioFloatPrecision(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    Math.abs(value) <= STUDIO_MAX_FLOAT_PRECISION
  );
}

function checkedPrecision(value: BehaviorValue, where: BehaviorLocation) {
  return integerInRange(
    value,
    STUDIO_MAX_FLOAT_PRECISION,
    where,
    'Float precision',
    -STUDIO_MAX_FLOAT_PRECISION,
  );
}

function checkedTimeoutValue(
  property: TimeoutProperty,
  value: BehaviorValue,
  where: BehaviorLocation,
) {
  if (property === 'timeoutScript' && value === 'timeOut')
    fail('type', where, 'Set the timeoutScript to EMPTY to use the default on timeOut handler.');
  if (!isTimeoutValue(property, value))
    fail(
      'type',
      where,
      property === 'timeoutScript'
        ? 'Choose EMPTY or a printable timeOut handler name up to 80 characters.'
        : `Use whole ticks from ${property === 'timeoutLength' ? 1 : 0} through ${timeoutLimit} for ${property}.`,
    );
  return value;
}

function checkedTraceSetting(
  property: keyof StudioTraceSettings,
  value: BehaviorValue,
  where: BehaviorLocation,
  settings = STUDIO_DEFAULT_TRACE_SETTINGS,
) {
  const next = { ...settings, [property]: value };
  if (!isStudioTraceSettings(next)) {
    if (property === 'traceLoad') fail('type', where, 'Use 0, 1 or 2 for the traceLoad.');
    if (property === 'traceLogFile')
      fail('type', where, 'Use a log name up to 128 characters without control characters.');
    fail('type', where, 'Set the trace to TRUE or FALSE.');
  }
  return next;
}

export function isStudioRandomSeed(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
}

interface BehaviorRunResult {
  actions: BehaviorAction[];
  nextRandomSeed?: number;
  nextFloatPrecision?: number;
  nextTraceSettings?: StudioTraceSettings;
  output?: readonly BehaviorOutput[];
  outputTruncated?: true;
  continuation?: BehaviorContinuation;
  state?: BehaviorInstanceState;
  globals?: BehaviorInstanceState;
  listenerSpriteIds?: readonly string[];
  propagation?: StudioMessagePropagation;
}

export function runBehavior(
  program: BehaviorProgram,
  bindings: BehaviorBindings,
  event: BehaviorEvent,
  options: BehaviorRunOptions = {},
): Result<BehaviorRunResult> {
  return executeBehavior(program, bindings, event, options);
}

function messageVariables(
  variables: readonly ({ name: string } & ValueResult)[],
): StudioMessageVariable[] {
  if (!Array.isArray(variables)) fail('binding', START, 'Invalid Message variables.');
  if (variables.length > BEHAVIOR_LIMITS.globals)
    fail('limit', START, `Message supports at most ${BEHAVIOR_LIMITS.globals} variables.`);
  const checked: StudioMessageVariable[] = [];
  for (let i = 0; i < variables.length; i++) {
    const entry = Object.getOwnPropertyDescriptor(variables, i)?.value;
    if (!entry || typeof entry !== 'object') fail('binding', START, 'Invalid Message variable.');
    const name = Object.getOwnPropertyDescriptor(entry, 'name')?.value;
    const tag = Object.getOwnPropertyDescriptor(entry, 'type')?.value;
    const value = Object.getOwnPropertyDescriptor(entry, 'value')?.value;
    const type = tag === 'void' ? 'void' : studioValueTypes.find((candidate) => candidate === tag);
    if (
      !validStudioSymbol(name) ||
      !type ||
      (isCollectionType(type) ? !validCollection(type, value) : !validLingoValue({ type, value }))
    )
      fail('binding', START, 'Invalid Message variable.');
    checked.push({ name, type, value });
  }
  const serialized = JSON.stringify(checked);
  if (
    serialized.length > STUDIO_CONTINUATION_LOCAL_BYTES ||
    new TextEncoder().encode(serialized).length > STUDIO_CONTINUATION_LOCAL_BYTES
  )
    fail('limit', START, 'Message variables exceed 64 KiB.');
  return checked;
}

/** Run just this submission. The caller keeps the returned variables only on success. */
export function runStudioMessageCommand(
  command: string,
  variables: readonly StudioMessageVariable[] = [],
  options: BehaviorRunOptions = {},
  event: BehaviorStudioEvent = {
    kind: 'movieStarted',
    sceneId: '',
    frame: 0,
    tick: 0,
    arrivalOrdinal: 1,
  },
): Result<BehaviorRunResult & { variables: StudioMessageVariable[]; clearedGlobals?: true }> {
  try {
    if (options.continuation) fail('context', START, 'Message cannot resume a running handler.');
    if (command.length > BEHAVIOR_LIMITS.sourceLength)
      fail('limit', START, 'Behavior source is too long.');
    const lines = command.split(behaviorLineBreak);
    if (lines.length > BEHAVIOR_LIMITS.lines)
      fail('limit', { line: BEHAVIOR_LIMITS.lines + 1, column: 1 }, 'Behavior has too many lines.');
    const end = { line: lines.length, column: lines.at(-1)!.length + 1 };
    const checked = messageVariables(variables);
    const parse = (expression: boolean) =>
      new Parser(lines, end, studioBehaviorLanguageContract()).message(
        event.kind,
        checked,
        options.globalDeclarations ?? [],
        expression,
      );
    let compiled;
    try {
      compiled = parse(false);
    } catch (error) {
      // Only a single expression is shorthand for put. Never retry execution
      // or reinterpret an invalid multi-line script one line at a time.
      if (!(error instanceof LanguageError) || behaviorLineBreak.test(command.trim())) throw error;
      try {
        compiled = parse(true);
      } catch (expressionError) {
        if (!(expressionError instanceof LanguageError)) throw expressionError;
        throw expressionError.diagnostic.column > error.diagnostic.column ? expressionError : error;
      }
    }
    const scope: MessageScope = {
      slots: compiled.slots,
      values: new Map(checked.map(({ type, value }, slot) => [slot, { type, value }])),
    };
    const result = executeBehavior(compiled.program, {}, event, options, scope);
    if (!result.ok) return result;
    const next = [];
    for (const [name, slot] of scope.slots) {
      if (scope.values.has(slot.slot))
        next.push({ name, ...localResult(scope.values, slot, START) });
    }
    return {
      ...result,
      variables: messageVariables(next),
      ...(scope.clearedGlobals && { clearedGlobals: true as const }),
    };
  } catch (error) {
    return failure(error);
  }
}

function executeBehavior(
  program: BehaviorProgram,
  bindings: BehaviorBindings,
  event: BehaviorEvent,
  options: BehaviorRunOptions,
  messageScope?: MessageScope,
): Result<BehaviorRunResult> {
  const contract = runtimeContract(program.version);
  if (!contract) return unsupportedVersion(program.version);
  const {
    limits,
    repeatCount = 0,
    delayedSendSeconds = 0,
    delayedSpriteSendTicks = 0,
    studioOpacityPercent = 0,
  } = contract;
  const handler = messageScope ? program.handlers[0] : findHandler(program, event);
  let stagedState: Record<string, StudioValue> | undefined;
  if (propertiesAvailable(contract, event.kind) && program.properties?.length) {
    const copied = copyInstanceState(
      program.properties,
      options.state ?? createBehaviorInstanceState(program),
      limits.sourceLength,
    );
    if (!copied.ok) return copied;
    stagedState = copied.state;
  }
  const declarations = options.globalDeclarations ?? program.globals ?? [];
  let stagedGlobals: Record<string, StudioValue> | undefined;
  if (
    declarations.length > BEHAVIOR_LIMITS.globals ||
    program.globals?.some(
      (entry) => !declarations.some((other) => sameBehaviorGlobal(entry, other)),
    )
  ) {
    return {
      ok: false,
      error: {
        ...START,
        code: 'binding',
        message: 'Run globals do not match the script declarations.',
      },
    };
  }
  if (declarations.length) {
    const copied = copyInstanceState(
      declarations,
      options.globals ?? createBehaviorGlobalState(declarations),
      limits.sourceLength,
    );
    if (!copied.ok) return copied;
    stagedGlobals = copied.state;
  }
  // Capture once, before the host applies any effects from this handler. Trials
  // can reproduce both the recipient order and the result of an "into" clause.
  let listenerSpriteIds: string[] | undefined;
  function listeners(where: BehaviorLocation) {
    listenerSpriteIds ??= Array.from(options.spriteMessageListeners?.() ?? []);
    if (listenerSpriteIds.length > limits.spriteMessageListeners)
      fail(
        'limit',
        where,
        `Cannot capture more than ${limits.spriteMessageListeners} active listeners.`,
      );
    return listenerSpriteIds;
  }
  let propagation: StudioMessagePropagation | undefined = options.continuation?.propagation;
  let continuation: BehaviorContinuation | undefined;
  // Only movies using the property opt into Director-style decimal display.
  // Keep the entry sample distinct from writes staged during this handler.
  const entryPrecision =
    options.floatPrecision ??
    (program.usesFloatPrecision ? STUDIO_DEFAULT_FLOAT_PRECISION : undefined);
  let nextFloatPrecision: number | undefined;
  let observedPrecision = false;
  function currentPrecision() {
    if (!observedPrecision && entryPrecision !== undefined) {
      options.onReadFloatPrecision?.(entryPrecision);
      observedPrecision = true;
    }
    return nextFloatPrecision ?? entryPrecision;
  }

  const initialTrace = options.traceSettings ?? STUDIO_DEFAULT_TRACE_SETTINGS;
  let nextTraceSettings: StudioTraceSettings | undefined;
  let sampledTrace = false;
  function traceSettings() {
    if (!sampledTrace) {
      sampledTrace = true;
      options.onReadTraceSettings?.(initialTrace);
    }
    return nextTraceSettings ?? initialTrace;
  }

  let output: BehaviorOutput[] | undefined;
  let outputTruncated = false;
  let functionName: string | undefined;
  let sourceId: string | undefined;
  // Tracing a long loop must not displace a handler's own put values.
  const puts = { count: 0, length: 0 };
  const statements = { count: 0, length: 0 };
  function show(where: BehaviorLocation, raw: string, category?: 'statement') {
    const usage = category ? statements : puts;
    const { entries, entryLength, totalLength } = STUDIO_OUTPUT_LIMITS;
    const available = Math.min(entryLength, totalLength - usage.length);
    if (usage.count === entries || !available) {
      outputTruncated = true;
      return;
    }
    let text = raw;
    if (text.length > available) {
      text = text.slice(0, available - 1).replace(/[\uD800-\uDBFF]$/u, '') + '…';
      outputTruncated = true;
    }
    usage.count++;
    usage.length += text.length;
    const logFile = (nextTraceSettings ?? initialTrace).traceLogFile;
    (output ??= []).push({
      ...location(where),
      text,
      ...(category && { category }),
      ...(logFile && { logFile }),
      ...(functionName && { functionName }),
      ...(sourceId && { sourceId }),
    });
  }
  function canDisplayValue() {
    if (
      puts.count === STUDIO_OUTPUT_LIMITS.entries ||
      puts.length === STUDIO_OUTPUT_LIMITS.totalLength
    ) {
      outputTruncated = true;
      return false;
    }
    return true;
  }
  function put(where: BehaviorLocation, expression: Expression) {
    // Evaluate even when output is full. A nested call can print, change
    // tracing or fail, and those effects must occur before the outer put.
    const result = observe(expression);
    if (canDisplayValue()) show(where, display(result));
  }

  // Stage draws in the handler like globals. Failed evaluations never advance
  // a live stream, and a short-circuited expression does not capture a sample.
  let randomStream: SeededRandom | undefined;
  let observedSeed = false;
  function currentSeed(): number {
    if (!observedSeed) {
      options.onReadRandomSeed?.(options.randomSeed ?? 1);
      observedSeed = true;
    }
    return randomStream?.seed ?? options.randomSeed ?? 1;
  }
  function drawRandom(limit: number) {
    randomStream ??= new SeededRandom(currentSeed(), 'studio.random');
    let fraction = randomStream.next();
    // A single draw has 32 bits. Larger safe-integer limits need 21 more.
    if (limit > 2 ** 32) fraction += Math.floor(randomStream.next() * 2 ** 21) / 2 ** 53;
    return 1 + Math.floor(fraction * limit);
  }

  function success(actions: BehaviorAction[]) {
    return {
      ok: true as const,
      actions,
      ...(randomStream && { nextRandomSeed: randomStream.seed }),
      ...(nextFloatPrecision !== undefined && { nextFloatPrecision }),
      ...(nextTraceSettings && { nextTraceSettings }),
      ...(output && { output }),
      ...(outputTruncated && { outputTruncated: true as const }),
      ...(continuation && { continuation }),
      ...(stagedState ? { state: stagedState } : {}),
      ...(stagedGlobals && { globals: stagedGlobals }),
      ...(listenerSpriteIds && { listenerSpriteIds }),
      ...(propagation && { propagation }),
    };
  }
  if (!handler) return success([]);
  if (options.traceSettings !== undefined) {
    if (
      program.version !== BEHAVIOR_STUDIO_VERSION ||
      !isStudioTraceSettings(options.traceSettings)
    )
      return {
        ok: false,
        error: {
          ...location(handler),
          code: 'type',
          message: 'Expected valid Studio trace settings.',
        },
      };
    traceSettings();
  }
  if (options.floatPrecision !== undefined && !isStudioFloatPrecision(options.floatPrecision))
    return {
      ok: false,
      error: {
        ...location(handler),
        code: 'type',
        message: 'Use a whole float precision from -15 through 15.',
      },
    };
  if (options.timeoutState !== undefined && !isStudioTimeoutState(options.timeoutState))
    return {
      ok: false,
      error: { ...location(handler), code: 'type', message: 'Invalid movie inactivity settings.' },
    };
  let timeoutState = options.timeoutState;
  function timeoutSettings() {
    return (timeoutState ??= defaultStudioTimeoutState());
  }
  if (options.randomSeed !== undefined && !isStudioRandomSeed(options.randomSeed))
    return {
      ok: false,
      error: {
        ...location(handler),
        code: 'type',
        message: 'Use a random seed from 0 through 4294967295.',
      },
    };
  if (isStudioKeyEvent(event.kind) && !isStudioKeyData(event))
    return {
      ok: false,
      error: { ...location(handler), code: 'type', message: 'Invalid Stage keyboard event.' },
    };
  if (options.keyboard !== undefined && !isStudioKeyboardState(options.keyboard))
    return {
      ok: false,
      error: { ...location(handler), code: 'type', message: 'Invalid Stage keyboard state.' },
    };
  let { editShortCutsEnabled = true } = options;
  if (typeof editShortCutsEnabled !== 'boolean')
    return {
      ok: false,
      error: {
        ...location(handler),
        code: 'type',
        message: 'Expected a boolean for editShortCutsEnabled.',
      },
    };
  let readEditShortCutsEnabled = false;
  let { itemDelimiter = ',' } = options;
  if (!isStudioItemDelimiter(itemDelimiter))
    return {
      ok: false,
      error: { ...location(handler), code: 'type', message: delimiterError },
    };
  let readItemDelimiter = false;
  let { timerStartTick = 0 } = options;
  if (
    options.timerStartTick !== undefined &&
    (!('tick' in event) ||
      !Number.isSafeInteger(timerStartTick) ||
      timerStartTick < 0 ||
      timerStartTick > event.tick)
  )
    return {
      ok: false,
      error: {
        ...location(handler),
        code: 'type',
        message: 'The timer origin must be a whole tick between zero and the event tick.',
      },
    };
  let frameTempo = options.frameTempo ?? 30;
  let readFrameTempo = false;
  function currentDelimiter() {
    if (!readItemDelimiter) {
      readItemDelimiter = true;
      options.onReadItemDelimiter?.();
    }
    return itemDelimiter;
  }
  if (
    'message' in event &&
    ((event.payload !== undefined &&
      (!isStudioMessagePayload(event.payload) || event.args !== undefined)) ||
      (event.args !== undefined && !isStudioMessageArguments(event.args)))
  )
    return {
      ok: false,
      error: { ...location(handler), code: 'type', message: 'Invalid sprite message payload.' },
    };
  const resolved = validateBehaviorBindings(program, bindings, options);
  if (!resolved.ok) return resolved;
  const actions: BehaviorAction[] = [];
  const messageArgs =
    'message' in event ? (event.args ?? (event.payload ? [event.payload] : [])) : [];
  const fields = eventFields(event, messageArgs);
  let locals =
    messageScope?.values ??
    new Map<number, StudioValue | ValueResult>(options.continuation?.locals);
  const depth = options.depth ?? 0;
  let instructions = options.continuation?.instructions ?? 0;
  let calls = options.continuation?.calls ?? 0;
  const priorActions = options.continuation?.actions ?? 0;
  let callDepth = 0;
  let activeProgram = program;
  let instancePrefix = '';
  const { onDebugStatement } = options;
  let debugStack: DebugInvocation[] | undefined;

  function inspectFrame(frame: DebugInvocation): DebugSnapshot['frames'][number] {
    // Displaying a decimal must not record a read of the movie precision or
    // consume an instruction, trace row or put entry.
    const variables = new Map<string, ValueResult>();
    function variable(name: string, result: ValueResult): DebugVariable {
      // Local and receiver names take precedence over other scripts' globals.
      if (!variables.has(name)) variables.set(name, result);
      return debugVariable(name, result, nextFloatPrecision ?? entryPrecision);
    }

    const visible: DebugVariable[] = [];
    const scope = debugScopes.get(frame.statement);
    if (scope) {
      for (const [name, slot] of scope.slots) {
        // A loop may still carry the previous iteration's value before a declaration.
        if (slot.slot < scope.before && frame.locals.has(slot.slot))
          visible.push(variable(name, localResult(frame.locals, slot, frame.statement)));
      }
    }
    const properties =
      !frame.functionName || frame.program.scriptKind === 'parent'
        ? (frame.program.properties ?? [])
        : [];
    const display = {
      ...location(frame.statement),
      ...(frame.sourceId && { sourceId: frame.sourceId }),
      ...(frame.functionName && { functionName: frame.functionName }),
      locals: visible,
      parameters: frame.functionName
        ? []
        : frame.program.parameters.map(({ name, type }) =>
            variable(name, { type, value: resolvedBindings[name] }),
          ),
      properties: stagedState
        ? properties.map(({ name, type }) =>
            variable(name, { type, value: stagedState[frame.instancePrefix + name] }),
          )
        : [],
      globals: declarations.map(({ name, type }) =>
        variable(name, { type, value: stagedGlobals![name] }),
      ),
    };
    return { display, variables };
  }

  function debugStatement(statement: Statement, hook: BehaviorDebugHook) {
    // The host enters a lifecycle/timer method through a synthetic invoke. Its
    // instance declaration is not an executable line or a separate caller.
    const depth = callDepth - ('instance' in event && event.instance ? 1 : 0);
    if (depth < 0) return;
    const stack = (debugStack ??= []);
    stack.length = depth;
    stack.push({
      statement,
      sourceId,
      functionName,
      program: activeProgram,
      instancePrefix,
      locals,
    });
    // Capture once, only on an actual stop. Watch edits can then use the exact
    // typed values even after a nested call has unwound to the worker.
    let captured: DebugSnapshot | undefined;
    const snapshot = () =>
      (captured ??= {
        event: structuredClone(event),
        frames: stack.map(inspectFrame).reverse(),
        settings: {
          floatPrecision: nextFloatPrecision ?? entryPrecision,
          itemDelimiter,
          timerStartTick,
          timeoutState,
          frameTempo,
          randomSeed: randomStream?.seed ?? options.randomSeed,
          traceSettings: { ...(nextTraceSettings ?? initialTrace) },
        },
      });
    hook(
      { ...location(statement), ...(sourceId && { sourceId }), depth },
      () => snapshot().frames.map(({ display }) => display),
      (index, text) => evaluateDebugWatch(snapshot(), index, text),
    );
  }

  function readOperand(expression: Operand): StudioValue {
    if (expression.kind === 'empty' && expression.type === 'list') return makeLingoList('list', []);
    if (expression.kind === 'empty') return expression.type.startsWith('list') ? [] : {};
    if (expression.kind === 'literal') return expression.value;
    if (expression.kind === 'local') {
      const result = localResult(locals, expression, expression);
      if (result.type === 'void')
        fail('type', expression, 'Expected a value. Check voidP before using VOID.');
      return result.value;
    }
    if (expression.kind === 'property') return stagedState![instancePrefix + expression.name];
    if (expression.kind === 'global') return stagedGlobals![expression.name];
    if (expression.kind === 'field') {
      if (!Object.hasOwn(fields, expression.name))
        fail(
          'type',
          expression,
          `This message has no ${expression.type} value. Check event.payloadType before reading ${expression.name}.`,
        );
      return fields[expression.name];
    }
    return resolvedBindings[expression.name];
  }

  function read(expression: Expression): BehaviorValue {
    const result = evaluate(expression);
    if (typeof result === 'object') fail('type', expression, 'Expected a scalar value.');
    return result;
  }

  function chargeCall(expression: BehaviorLocation) {
    step(expression);
    if (++calls > STUDIO_FUNCTION_LIMITS.callsPerHandler)
      fail('limit', expression, 'Too many calls in one handler.');
  }

  // Effects are applied after the handler returns. Keep every read of the same
  // placement on its entry snapshot, including reads through different parameters.
  let geometryById: Map<string, StudioSpriteGeometry | null> | undefined;
  let hitsByPair: Map<string, StudioSpriteHit> | undefined;
  function spriteHit(
    first: Expression,
    second: Expression,
    where: BehaviorLocation,
  ): StudioSpriteHit {
    const firstId = studioBindingId(
      read(first),
      first,
      'Choose a Stage sprite UUID for the first target.',
    );
    const secondId = studioBindingId(
      read(second),
      second,
      'Choose a Stage sprite UUID for the second target.',
    );
    const key = firstId + ':' + secondId;
    hitsByPair ??= new Map();
    const earlier = hitsByPair.get(key);
    if (earlier) return earlier;
    if (hitsByPair.size >= limits.spriteHitPairs)
      fail(
        'limit',
        where,
        `Cannot test more than ${limits.spriteHitPairs} sprite pairs in a handler.`,
      );
    let hit: StudioSpriteHit | undefined;
    try {
      hit = options.spriteHit?.(firstId, secondId);
    } catch (error) {
      fail(
        'binding',
        where,
        (error instanceof Error && error.message) || 'The sprite hit test failed.',
      );
    }
    if (hit === undefined)
      fail('binding', where, 'The sprite hit test is unavailable for this ordered pair.');
    if (!isStudioSpriteHit(hit) || hit.firstId !== firstId || hit.secondId !== secondId)
      fail('binding', where, 'Invalid sprite hit result for this ordered pair.');
    const snapshot = { ...hit };
    hitsByPair.set(key, snapshot);
    return snapshot;
  }

  function geometryCall(expression: Extract<Expression, { kind: 'call' }>): StudioValue {
    const [target, value] = expression.args;
    const name = expression.name as keyof typeof studioGeometryReaders;
    if (isStudioSpriteHitReader(name)) return spriteHit(target, value, expression)[name];
    const raw = read(target);
    const eventTarget = target.kind === 'field' && target.name === 'event.spriteId';
    const id =
      eventTarget && typeof raw === 'string'
        ? raw
        : studioBindingId(raw, target, 'Choose a saved Stage sprite UUID.');
    geometryById ??= new Map();
    let geometry = geometryById.get(id);
    if (geometry === undefined) {
      const current = id ? options.spriteGeometry?.(id) : undefined;
      if (current === undefined) geometry = null;
      else {
        if (!isStudioSpriteGeometry(current))
          fail('binding', target, 'The Stage sprite has invalid geometry for this event.');
        geometry = { ...current };
      }
      geometryById.set(id, geometry);
    }
    if (!geometry) {
      // Background input and an event forwarded after removal have no channel.
      if (eventTarget && expression.name === 'spriteChannel') return 0;
      fail('binding', target, 'The bound Stage sprite has no available geometry for this event.');
    }
    switch (name) {
      case 'spriteLoc':
        return { x: geometry.x, y: geometry.y };
      case 'spriteRect':
        return {
          left: geometry.left,
          top: geometry.top,
          right: geometry.right,
          bottom: geometry.bottom,
        };
      case 'moveableSprite':
        return geometry.moveable === true;
      case 'spriteConstraint':
        return geometry.constraintId ?? '';
      case 'spriteChannel':
        return geometry.channel ?? 0;
      case 'spriteX':
        return geometry.x;
      case 'spriteY':
        return geometry.y;
      case 'spriteLeft':
        return geometry.left;
      case 'spriteRight':
        return geometry.right;
      case 'spriteTop':
        return geometry.top;
      case 'spriteBottom':
        return geometry.bottom;
      case 'constrainH':
      case 'constrainV': {
        const candidate = read(value);
        if (typeof candidate !== 'number' || !Number.isSafeInteger(candidate))
          fail('type', value, 'Expected a safe integer to constrain to the Stage sprite.');
        return expression.name === 'constrainH'
          ? Math.max(geometry.left, Math.min(geometry.right, candidate))
          : Math.max(geometry.top, Math.min(geometry.bottom, candidate));
      }
    }
  }

  // Reads see handler-entry values. Only report an ID after a successful read,
  // never for focus alone or for other text present in the Stage snapshot.
  let fieldSnapshot:
    | {
        focus: string;
        values: Map<string, StudioFieldValue>;
        layouts: Map<string, StudioFieldLayout | undefined>;
        read: Set<string>;
        readFocus: boolean;
      }
    | undefined;
  function getFields(expression: BehaviorLocation) {
    if (!fieldSnapshot) {
      const fields = options.fields === undefined ? { focus: 'score', values: [] } : options.fields;
      if (!isStudioFieldState(fields))
        fail('type', expression, 'Invalid Stage field state or selection.');
      fieldSnapshot = {
        focus: fields.focus,
        values: new Map(fields.values.map((entry) => [entry.spriteId, { ...entry }])),
        layouts: new Map(),
        read: new Set(),
        readFocus: false,
      };
    }
    return fieldSnapshot;
  }

  function findFieldAtEntry(id: BehaviorValue, where: BehaviorLocation) {
    const snapshot = getFields(where);
    const value = typeof id === 'string' ? snapshot.values.get(id) : undefined;
    if (value && !snapshot.read.has(value.spriteId)) {
      snapshot.read.add(value.spriteId);
      options.onReadField?.(value.spriteId);
    }
    return value;
  }

  function fieldAtEntry(id: BehaviorValue, where: BehaviorLocation) {
    const value = findFieldAtEntry(id, where);
    if (!value) fail('binding', where, 'The field sprite is not available for this event.');
    return value;
  }

  // Validate text and selection writes in order so an invalid later selection
  // cannot leave earlier changes on Stage. Reads stay at entry.
  let proposedField: StudioFieldValue | undefined;
  let pointSamples: Map<string, StudioFieldValue | undefined> | undefined;
  function fieldCall(expression: Extract<Expression, { kind: 'call' }>): StudioValue {
    if (expression.name === 'fieldFocus') {
      const snapshot = getFields(expression);
      if (!snapshot.readFocus) {
        snapshot.readFocus = true;
        options.onReadFieldFocus?.();
      }
      return snapshot.focus;
    }
    const [target, attribute] = expression.args;
    if (Object.hasOwn(studioTextPointReaders, expression.name)) {
      const id = read(target);
      if (typeof id !== 'string') fail('type', target, 'Expected a text sprite ID.');
      const argument = evaluate(attribute);
      pointSamples ??= new Map();
      if (!pointSamples.has(id))
        pointSamples.set(
          id,
          options.textPointSample ? options.textPointSample(id) : findFieldAtEntry(id, target),
        );
      const sample = pointSamples.get(id);
      if (!sample) fail('binding', target, 'Choose a text sprite for the point query.');
      const layout = sample.layout ?? options.fieldLayout?.(id);
      if (expression.name === 'charPosToLoc') {
        if (typeof argument !== 'number' || !Number.isSafeInteger(argument))
          fail('type', attribute, 'Expected a character index.');
        return characterLocation(sample.text, layout, argument);
      }
      if (!validGeometry('point', argument)) fail('type', attribute, 'Expected a point.');
      return textPointValue(
        expression.name as TextPointReader,
        argument,
        sample,
        layout,
        sample.stageQuad,
        currentDelimiter,
      );
    }
    const value = fieldAtEntry(read(target), target);
    if (expression.name === 'fieldHTML') return encodeField(value, 'HTML', expression);
    if (expression.name === 'fieldRTF') return encodeField(value, 'RTF', expression);
    if (expression.name === 'scrollTop') return value.scrollTop ?? 0;
    if (Object.hasOwn(studioFieldLayoutReaders, expression.name)) {
      const position = attribute && linePosition(read(attribute), attribute);
      const { layouts } = getFields(expression);
      const { spriteId } = value;
      if (!layouts.has(spriteId))
        layouts.set(spriteId, options.fieldLayout?.(spriteId) ?? value.layout);
      return fieldLayoutMetric(expression.name, layouts.get(spriteId), position);
    }
    if (expression.name === 'fieldEditable') return value.editable !== false;
    if (expression.name === 'selectedText') return value.text.slice(value.start, value.end);
    if (expression.name === 'selectionStyle')
      return readSelectionStyle(value, selectionAttribute(read(attribute), attribute));
    if (expression.name === 'fieldStart') return value.start;
    if (expression.name === 'fieldEnd') return value.end;
    return value.text;
  }

  // Reads see earlier writes within the same handler. The host publishes
  // the staged revisions only when evaluation has succeeded.
  function artworkOperation(
    op: StudioBitmapOperation | StudioVectorOperation,
    where: BehaviorLocation,
  ) {
    const kind = 'bitmap' in op ? 'bitmap' : 'vector';
    try {
      if ('bitmap' in op) {
        if (options.bitmap) return options.bitmap(op);
      } else if (options.vector) return options.vector(op);
    } catch (error) {
      fail(
        'binding',
        where,
        (error instanceof Error && error.message) || `The ${kind} operation failed.`,
      );
    }
    fail('binding', where, `Runtime ${kind}s are unavailable in this host.`);
  }

  function artworkEffect(
    action: Extract<StudioBitmapOperation | StudioVectorOperation, BehaviorLocation>,
  ) {
    artworkOperation(action, action);
    actions.push(action);
  }

  function panoramaRead(
    reader: keyof typeof studioPanoramaReaders,
    [target, argument]: Expression[],
    where: BehaviorLocation,
  ): StudioValue {
    if (!options.panorama) fail('binding', where, 'Panoramas are unavailable in this host.');
    const raw = read(target);
    const id =
      target.kind === 'field' && typeof raw === 'string'
        ? raw
        : studioBindingId(raw, target, 'Choose a saved panorama sprite UUID.');
    let arg: number | StudioPoint | undefined;
    if (reader === 'getHotSpotRect') arg = hotspotId(read(argument), argument);
    if (reader === 'ptToHotSpotID') {
      const point = evaluate(argument);
      if (!validGeometry('point', point)) fail('type', argument, 'Choose a Stage point.');
      arg = point;
    }
    let result: number | StudioRect;
    try {
      result = arg === undefined ? options.panorama(reader, id) : options.panorama(reader, id, arg);
    } catch (error) {
      fail('binding', where, (error instanceof Error && error.message) || 'Panorama read failed.');
    }
    if (reader === 'getHotSpotRect') {
      if (validGeometry('rect', result)) return { ...result };
    } else if (typeof result === 'number') {
      if (reader === 'ptToHotSpotID')
        return integerInRange(result, panoramaIdLimit, where, 'Hotspot ID');
      return panoramaValue(panoramaProperties[reader], result, where);
    }
    fail('binding', where, 'The panorama returned an invalid value.');
  }

  // Resolve each distinct Cast name once. Earlier writes are visible inside this
  // handler, but no host state changes if a later statement fails.
  let directModes: Map<string, boolean> | undefined;
  function directMode(member: string, where: BehaviorLocation) {
    directModes ??= new Map();
    const previous = directModes.get(member);
    if (previous !== undefined) return previous;
    let enabled;
    try {
      enabled = options.directToStage?.(member);
    } catch (error) {
      fail(
        'binding',
        where,
        (error instanceof Error && error.message) || 'Direct to Stage lookup failed.',
      );
    }
    if (typeof enabled !== 'boolean')
      fail('binding', where, 'Expected a video or animated GIF with a Direct to Stage setting.');
    directModes.set(member, enabled);
    return enabled;
  }

  function spritePlane(target: Expression, where: BehaviorLocation) {
    const raw = read(target);
    const id =
      target.type === 'number'
        ? spriteChannel(raw, target)
        : target.kind === 'field' && typeof raw === 'string'
          ? raw
          : studioBindingId(raw, target, 'Choose a saved vector sprite UUID.');
    if (!id) fail('binding', target, 'Choose a vector sprite.');
    let enabled;
    try {
      enabled = options.spriteDirectToStage?.(id, actions.slice());
    } catch (error) {
      fail(
        'binding',
        where,
        (error instanceof Error && error.message) || 'Vector sprite lookup failed.',
      );
    }
    if (typeof enabled !== 'boolean')
      fail('binding', where, 'Expected a vector sprite with a Direct to Stage setting.');
    return { id, enabled };
  }

  function mediaTrackRead(
    reader: keyof typeof studioMediaTrackReaders,
    [target, index]: Expression[],
    where: BehaviorLocation,
  ) {
    if (!options.mediaTracks) fail('binding', where, 'Video tracks are unavailable in this host.');
    const raw = read(target);
    const spriteId =
      target.kind === 'field' && typeof raw === 'string'
        ? raw
        : studioBindingId(raw, target, 'Choose a saved video sprite UUID.');
    if (!spriteId) fail('binding', target, 'Choose a Stage video sprite.');
    const track = index && mediaTrackNumber(read(index), index);
    let result: ReturnType<NonNullable<BehaviorRunOptions['mediaTracks']>>;
    try {
      result =
        track === undefined
          ? options.mediaTracks(reader, spriteId)
          : options.mediaTracks(reader, spriteId, track);
    } catch (error) {
      fail(
        'binding',
        where,
        (error instanceof Error && error.message) || 'Video track read failed.',
      );
    }
    switch (reader) {
      case 'trackCount':
        return integerInRange(result, STUDIO_MEDIA_TRACK_LIMIT, where, 'Video track count', 2);
      case 'trackStartTime':
      case 'trackStopTime':
        return integerInRange(result, Number.MAX_SAFE_INTEGER, where, 'Source track time');
      case 'trackEnabled':
        if (typeof result === 'boolean') return result;
        break;
      case 'trackType':
        if (result === 'video' || result === 'sound' || result === 'text') return result;
        break;
      case 'trackText':
        if (result === '' || isStudioTextCueText(result)) return result;
        break;
    }
    fail('binding', where, `Invalid result from ${reader}.`);
  }

  function mediaCueRead(
    reader: keyof typeof studioMediaReaders,
    [source, index]: Expression[],
    where: BehaviorLocation,
  ) {
    if (!options.mediaCues)
      fail('binding', where, 'Media cue points are unavailable in this host.');
    const raw = read(source);
    // Trial and runtime sprite events can carry host IDs rather than saved UUIDs.
    const target =
      isStudioCastCueReader(reader) || (source.kind === 'field' && source.name === 'event.spriteId')
        ? String(raw)
        : mediaCueTarget(raw, source);
    const id = index && mediaCueIndex(reader, read(index), index);
    let result: ReturnType<NonNullable<BehaviorRunOptions['mediaCues']>>;
    try {
      result =
        reader === 'isPastCuePoint'
          ? options.mediaCues(reader, target, id)
          : options.mediaCues(reader, target);
    } catch (error) {
      fail('binding', where, (error instanceof Error && error.message) || 'Media cue read failed.');
    }
    const { result: type } = studioMediaReaders[reader];
    if (type === 'number') {
      const max =
        reader === 'isPastCuePoint' && typeof id === 'number' ? 1 : STUDIO_CUE_POINT_LIMIT;
      if (
        typeof result === 'number' &&
        Number.isSafeInteger(result) &&
        result >= 0 &&
        result <= max
      )
        return result;
    } else if (Array.isArray(result) && result.length <= STUDIO_CUE_POINT_LIMIT) {
      // Copy the requested page before the value can enter saved script state.
      const start = typeof id === 'number' ? id - 1 : 0;
      const page = result.slice(start, start + STUDIO_COLLECTION_LIMIT);
      if (
        validCollection(type, page) &&
        (type === 'list of text' ? page.every(isStudioCuePointName) : page.every((ms) => ms >= 0))
      )
        return page;
    }
    fail('binding', where, `Invalid result from ${reader}.`);
  }

  function vectorRead(
    kind: keyof typeof studioVectorReaders,
    args: Expression[],
    where: BehaviorLocation,
  ) {
    const [name, p, i] = args;
    const vector = vectorName(read(name), name);
    let op: StudioVectorOperation;
    if (kind === 'vectorPathCount') op = { kind, vector };
    else {
      const path = vectorPath(read(p), p);
      op =
        kind === 'vectorClosed' || kind === 'vectorPointCount'
          ? { kind, vector, path }
          : { kind, vector, path, index: vectorIndex(read(i), i) };
    }
    const result = artworkOperation(op, where);
    if (kind === 'vectorClosed') {
      if (typeof result === 'boolean') return result;
    } else if (kind === 'vectorPathCount' || kind === 'vectorPointCount') {
      const paths = kind === 'vectorPathCount';
      if (
        typeof result === 'number' &&
        Number.isSafeInteger(result) &&
        result >= (paths ? 0 : 2) &&
        result <= (paths ? 64 : 256)
      )
        return result;
    } else if (vectorPosition(result)) return { x: result.x, y: result.y };
    fail('binding', where, `Invalid result from ${kind}.`);
  }

  function vectorWrite(statement: VectorStatement, where: BehaviorLocation): StudioVectorAction {
    const { vector } = statement;
    const base = { ...where, vector };
    const num = (n: Expression, check: typeof vectorSize) => check(read(n), n);
    const color = (e: Expression) => hexColor(read(e), e);
    const point = (e: Expression) => {
      const value = evaluate(e);
      if (!vectorPosition(value))
        fail('limit', e, 'Vector coordinates must be integers from -32768 through 32768.');
      return value;
    };
    switch (statement.kind) {
      case 'createVector':
        return {
          ...base,
          kind: statement.kind,
          width: num(statement.width, vectorSize),
          height: num(statement.height, vectorSize),
        };
      case 'copyVector':
        return { ...base, kind: statement.kind, source: statement.source };
      case 'addVectorPath':
        return {
          ...base,
          kind: statement.kind,
          start: point(statement.start),
          end: point(statement.end),
        };
      case 'setVectorStroke':
        return {
          ...base,
          kind: statement.kind,
          color: color(statement.color),
          width: num(statement.width, strokeWidth),
        };
      case 'setVectorFill': {
        const fill = statement.fill;
        return {
          ...base,
          kind: statement.kind,
          fill:
            fill.kind === 'none'
              ? { kind: fill.kind }
              : fill.kind === 'solid'
                ? { kind: fill.kind, color: color(fill.color) }
                : {
                    kind: fill.kind,
                    start: color(fill.start),
                    end: color(fill.end),
                    angle: num(fill.angle, gradientAngle),
                  },
        };
      }
      case 'addVectorPoint':
        return {
          ...base,
          kind: statement.kind,
          path: num(statement.path, vectorPath),
          value: point(statement.value),
        };
      case 'setVectorClosed':
        return {
          ...base,
          kind: statement.kind,
          path: num(statement.path, vectorPath),
          closed: read(statement.closed) as boolean,
        };
      default: {
        // Evaluate expressions in source order, including nested reads.
        const index = num(statement.index, vectorIndex),
          path = num(statement.path, vectorPath);
        if (statement.kind === 'deleteVectorPoint')
          return { ...base, kind: statement.kind, path, index };
        const value = point(statement.value);
        return statement.kind === 'setVectorHandle'
          ? { ...base, kind: statement.kind, index, path, value, side: statement.side }
          : { ...base, kind: statement.kind, index, path, value };
      }
    }
  }

  // Snapshots are captured only for handlers that actually read a timer.
  // Replay earlier proposals locally so a read observes the preceding statement,
  // while a failed evaluation cannot leak mutations into the scheduler or trace.
  let timerView: Map<string, StudioTimerSnapshot> | undefined;
  let timerCursor = 0;
  function timerCall(
    reader: keyof typeof studioTimerReaders,
    args: Expression[],
    where: BehaviorLocation,
  ) {
    if (!('tick' in event)) fail('context', where, 'Timer reads need a Studio clock.');
    const key =
      reader === 'timerCount'
        ? ''
        : reader === 'timerName'
          ? integerInRange(read(args[0]), limits.studioTimers, args[0], 'Timer position', 1)
          : signalName(read(args[0]), args[0], 'A timer name');
    if (!timerView) {
      const entries =
        typeof options.timers === 'function' ? options.timers() : (options.timers ?? []);
      timerView = new Map(entries.map((timer) => [timer.name, timer]));
    }
    for (; timerCursor < actions.length; timerCursor++) {
      const effect = actions[timerCursor];
      if (!isNamedTimerAction(effect)) continue;
      const { name } = effect;
      if (effect.kind === 'cancelTimer') {
        timerView.delete(name);
        continue;
      }
      try {
        const updated = changedTimer(
          effect,
          timerView.get(name),
          timerView.size,
          event.tick,
          options.timerBindingId ?? 'trial',
          'spriteId' in event ? event.spriteId : '',
        );
        if (effect.kind === 'startTimer') timerView.delete(name);
        timerView.set(name, updated);
      } catch (error) {
        valueFailure(error, effect);
      }
    }
    try {
      return readTimer(timerView, reader, key, event.tick);
    } catch (error) {
      valueFailure(error, where);
    }
  }

  let observedInput: StudioInputState | undefined;
  function inputAtEntry(where: BehaviorLocation) {
    if (!observedInput) {
      if (!('tick' in event)) fail('context', where, 'Input reads need a Studio clock.');
      const sample = options.inputState ?? defaultStudioInputState(event);
      if (!isStudioInputState(sample, event.tick))
        fail('type', where, 'Invalid Stage input state or activity tick.');
      observedInput = sample;
      options.onReadInputState?.(sample);
    }
    return observedInput;
  }
  function fieldUnderPointer(where: BehaviorLocation, chunk: StudioMouseChunk, writing: boolean) {
    const { spriteId, charIndex } = inputAtEntry(where);
    if (!charIndex) return;
    const entry = findFieldAtEntry(spriteId, where);
    if (!entry) return;
    // Explicit text writes can only target the event sprite. A movie or frame
    // handler can also select a field independently of its event target.
    const current =
      writing && 'spriteId' in event && event.spriteId === spriteId && proposedField
        ? proposedField
        : entry;
    const range = mouseFieldRange(current.text, charIndex, chunk, currentDelimiter);
    if (range) return { ...range, spriteId, field: current };
  }

  function call(expression: Extract<Expression, { kind: 'call' }>): StudioValue {
    chargeCall(expression);
    if (expression.builtin && expression.name === 'editShortCutsEnabled') {
      if (!readEditShortCutsEnabled) {
        readEditShortCutsEnabled = true;
        options.onReadEditShortCutsEnabled?.();
      }
      return editShortCutsEnabled;
    }
    if (expression.spriteDirectToStage) return spritePlane(expression.args[0], expression).enabled;
    if (expression.builtin && expression.name === 'directToStage')
      return directMode(read(expression.args[0]) as string, expression);
    if (expression.builtin && expression.name === 'itemDelimiter') return currentDelimiter();
    if (expression.builtin && expression.name === 'randomSeed') return currentSeed();
    if (expression.builtin && Object.hasOwn(studioTimeoutProperties, expression.name))
      return timeoutSettings()[expression.name as TimeoutProperty];
    if (expression.builtin && Object.hasOwn(studioTraceProperties, expression.name))
      return traceSettings()[expression.name as keyof StudioTraceSettings];
    if (expression.builtin && expression.name === 'floatPrecision')
      return currentPrecision() ?? STUDIO_DEFAULT_FLOAT_PRECISION;
    if (expression.clock) {
      if (!('tick' in event)) fail('context', expression, 'Clock properties need a Studio event.');
      const ticksPerSixtieth = studioScoreTicksPerSecond / 60;
      switch (expression.clock) {
        case 'frame':
          return event.frame;
        case 'milliseconds':
          return Math.floor(event.tick / (studioScoreTicksPerSecond / 1000));
        case 'ticks':
          return Math.floor(event.tick / ticksPerSixtieth);
        case 'timer':
          options.onReadTimer?.();
          return Math.floor((event.tick - timerStartTick) / ticksPerSixtieth);
        case 'systemDate': {
          if (!options.systemDate) fail('binding', expression, 'No playback clock was supplied.');
          try {
            const value = options.systemDate(event.tick);
            if (!validStudioDate(value) || value.seconds === undefined)
              fail('binding', expression, 'Invalid system date.');
            return value;
          } catch (error) {
            valueFailure(error, expression);
          }
        }
        case 'time':
        case 'date':
          if (!options.clock) fail('binding', expression, 'No playback clock was supplied.');
          try {
            return options.clock(event.tick, expression.clock, expression.clockFormat ?? 'short');
          } catch (error) {
            valueFailure(error, expression);
          }
      }
    }
    if (expression.builtin && expression.name === 'frameTempo') {
      if (!readFrameTempo) {
        readFrameTempo = true;
        options.onFrameTempoRead?.();
      }
      return scoreTempo(frameTempo, expression);
    }
    if (expression.builtin && expression.name === 'mouseItem')
      return fieldUnderPointer(expression, 'mouseItem', false)?.item ?? 0;
    if (expression.input) {
      if (!('tick' in event)) fail('context', expression, 'Input reads need a Studio clock.');
      if (expression.input.endsWith('Ticks')) options.onReadTimer?.();
      return readStudioInput(
        inputAtEntry(expression),
        expression.input,
        event.tick,
        timerStartTick,
      );
    }
    if (expression.timer) return timerCall(expression.timer, expression.args, expression);
    if (expression.panorama) return panoramaRead(expression.panorama, expression.args, expression);
    if (expression.mediaTrack)
      return mediaTrackRead(expression.mediaTrack, expression.args, expression);
    if (expression.media) return mediaCueRead(expression.media, expression.args, expression);
    if (expression.field) return fieldCall(expression);
    if (expression.keyboard) {
      // Delivered modifier flags also cover chords whose first key was pressed
      // before Stage gained focus. Other handlers see just the captured held set.
      if (
        expression.name === 'commandDown' ||
        expression.name === 'controlDown' ||
        expression.name === 'shiftDown' ||
        expression.name === 'optionDown'
      ) {
        const flag =
          expression.name === 'commandDown'
            ? (options.keyboard?.commandModifier ?? directorCommandModifier())
            : expression.name === 'controlDown'
              ? 'ctrl'
              : expression.name === 'shiftDown'
                ? 'shift'
                : 'alt';
        if ('shift' in event) return event[flag];
        const prefix = { ctrl: 'Control', meta: 'Meta', alt: 'Alt', shift: 'Shift' }[flag];
        return (
          options.keyboard?.heldCodes.some(
            (code) => code === prefix + 'Left' || code === prefix + 'Right',
          ) ?? false
        );
      }
      if (expression.name === 'lastKey') return options.keyboard?.lastKey ?? '';
      if (expression.name === 'lastKeyCode') return options.keyboard?.lastCode ?? '';
      const lastCode = options.keyboard?.lastCode ?? '';
      if (expression.name === 'keyCode') return directorKeyCode(lastCode);
      if (!expression.args.length) return directorKey(options.keyboard?.lastKey ?? '', lastCode);
      const { type, value: query } = observe(expression.args[0]);
      if (type !== 'number' && type !== 'text')
        fail('type', expression.args[0], 'Expected a character or key code.');
      // No previous press, a cancel event or a key without a Director code.
      if (query === '' || query === -1) return false;
      checkKeyQuery(query, expression.args[0]);
      return keyHeld(options.keyboard, query);
    }
    if (expression.spriteGeometry) return geometryCall(expression);
    if (expression.vector) return vectorRead(expression.vector, expression.args, expression);
    if (expression.bitmap) {
      const [name, horizontal, vertical] = expression.args;
      const bitmap = bitmapName(read(name), name);
      const x = bitmapCoordinate(read(horizontal), horizontal);
      const y = bitmapCoordinate(read(vertical), vertical);
      const result = artworkOperation({ kind: 'getPixel', bitmap, x, y }, expression);
      if (typeof result !== 'string' || !/^#[\da-f]{8}$/i.test(result))
        fail('binding', expression, 'Expected a pixel in #RRGGBBAA format.');
      return result.toLowerCase();
    }
    const args = expression.args.map(evaluate);
    const separator = expression.name.indexOf('.');
    const imported =
      separator < 0
        ? undefined
        : activeProgram.imports?.find(({ alias }) => alias === expression.name.slice(0, separator));
    const method = expression.builtin
      ? undefined
      : imported
        ? resolveMethod(imported, expression.name.slice(separator + 1))
        : findMethod({ program: activeProgram }, expression.name);
    if (!method) {
      try {
        return runStudioBuiltin(
          expression.name,
          args,
          () => step(expression),
          expression.args[0]?.type,
          drawRandom,
          currentPrecision,
        );
      } catch (error) {
        valueFailure(error, expression);
      }
    }
    return invoke(expression, expression.name, method, args, imported);
  }

  function invoke(
    expression: BehaviorLocation,
    name: string,
    { owner, definition }: NonNullable<ReturnType<typeof findMethod>>,
    args: StudioValue[],
    receiver?: StudioImport,
  ): StudioValue {
    if (callDepth >= STUDIO_FUNCTION_LIMITS.callDepth)
      fail('limit', expression, 'Function call stack is too deep.');
    const caller = locals;
    const callerProgram = activeProgram;
    const callerPrefix = instancePrefix;
    const callerFunction = functionName;
    const callerId = sourceId;
    functionName = definition.name;
    sourceId = owner.id ?? (owner.program === activeProgram ? callerId : undefined);
    activeProgram = owner.program;
    if (receiver && !receiver.inherited)
      instancePrefix = receiver.program.scriptKind === 'parent' ? receiver.alias + '.' : '';
    locals = new Map(definition.args.map(({ slot }, index) => [slot, args[index]]));
    callDepth++;
    try {
      const result = execute(definition.body);
      if (result === undefined) fail('type', expression, 'Function ended without a return value.');
      return result;
    } catch (error) {
      if (owner.id && error instanceof LanguageError) {
        const { code, line, column, message } = error.diagnostic;
        fail(code, expression, `${name} (script "${owner.id}" at ${line}:${column}). ${message}`);
      }
      throw error;
    } finally {
      callDepth--;
      locals = caller;
      activeProgram = callerProgram;
      functionName = callerFunction;
      sourceId = callerId;
      instancePrefix = callerPrefix;
    }
  }

  // Computed text is a value, never a statement. Its type is only known after
  // parsing the current text. Observe it once so calls and random draws are not repeated.
  let formulaLength = options.continuation?.formulaLength ?? 0;
  const noValue: ValueResult = { type: 'void', value: 'VOID' };

  function observe(expression: Expression): ValueResult {
    if (expression.kind === 'local') return localResult(locals, expression, expression);
    if (expression.kind === 'computed') return compute(expression);
    if (expression.kind === 'arithmetic') return arithmetic(expression);
    return { type: expression.type, value: evaluate(expression) };
  }

  function display(result: ValueResult) {
    return studioValueText(result.value, result.type, currentPrecision);
  }

  function showVariables(statement: Extract<Statement, { kind: 'showGlobals' | 'showLocals' }>) {
    function showVariable(name: string, result: ValueResult) {
      if (!canDisplayValue()) return false;
      step(statement);
      show(statement, name + ' = ' + display(result));
      return true;
    }
    if (statement.kind === 'showGlobals') {
      for (const { name, type } of declarations) {
        if (!showVariable(name, { type, value: stagedGlobals![name] })) return;
      }
      if (messageScope) {
        for (const [name, slot] of messageScope.slots) {
          if (locals.has(slot.slot) && !showVariable(name, localResult(locals, slot, statement)))
            return;
        }
      }
    } else if (!messageScope) {
      for (const [name, slot] of statement.locals) {
        if (!showVariable(name, localResult(locals, slot, statement))) return;
      }
    }
  }

  function chunkRange(expression: Extract<ComputedExpression, { op: 'chunk' }>): ChunkRange {
    const { chunk: kind, args } = expression;
    if (expression.mode === 'last') return { kind, first: 'last' };
    const index = (bound: Expression) => {
      const result = observe(bound);
      if (result.type !== 'number') fail('type', bound, 'A text position must be an integer.');
      return result.value as number;
    };
    return { kind, first: index(args[1]), ...(args[2] && { last: index(args[2]) }) };
  }

  function editText(expression: Extract<ComputedExpression, { op: 'editText' }>): {
    text: string;
    runs?: StudioTextRun[];
    skipped?: true;
  } {
    const text = read(expression.args[0]) as string;
    let base = expression.args[1];
    const chunks: Extract<ComputedExpression, { op: 'chunk' }>[] = [];
    // Collect first. Index expressions can draw random numbers or call Parent
    // methods and must run exactly once, in the same order as in a read.
    while (base.kind === 'computed' && base.op === 'chunk') {
      step(base);
      chunks.unshift(base);
      base = base.args[0];
    }
    // A field destination is always fieldText(event.spriteId). Resolve the
    // entry value once, then apply later edits to this handler's staged field.
    let field: StudioFieldValue | undefined;
    if (base.kind === 'call') {
      if (!proposedField) chargeCall(base);
      field = proposedField ?? fieldAtEntry(read(base.args[0]), base.args[0]);
    }
    const source = field ? { type: 'text', value: field.text } : observe(base);
    if (source.type !== 'text') fail('type', base, 'A text edit needs a text destination.');
    const original = source.value as string;
    const path = chunks.map(chunkRange);
    const delimiter = path.some(({ kind }) => kind === 'item') ? currentDelimiter() : ',';
    try {
      if (!field) return { text: putChunk(original, path, delimiter, expression.position, text) };
      const edit = planChunkEdit(original, path, delimiter, expression.position, text);
      if (!edit) return { text: original, skipped: true };
      const { start, end, insert } = edit;
      // Use the addressed span, not a string diff. Identical neighboring
      // characters can carry different styles or internal link names.
      const next = replaceFieldRange(field, start, end, insert);
      return { text: fieldText(next.text, expression), ...(next.runs && { runs: [...next.runs] }) };
    } catch (error) {
      valueFailure(error, expression);
    }
  }

  function compute(expression: ComputedExpression): ValueResult {
    const { args } = expression;
    switch (expression.op) {
      case 'void':
        return noValue;
      case 'editText':
        return { type: 'text', value: editText(expression).text };
      case 'chunk': {
        step(expression);
        const source = observe(args[0]);
        if (source.type !== 'text') fail('type', args[0], 'Choose a text value for a chunk.');
        const text = source.value as string;
        const delimiter = expression.chunk === 'item' ? currentDelimiter() : ',';
        if (expression.mode === 'count')
          return { type: 'number', value: countChunks(text, expression.chunk, delimiter) };
        return { type: 'text', value: readChunk(text, chunkRange(expression), delimiter) };
      }
      case 'require': {
        const result = observe(args[0]);
        if (expression.type === 'list' && result.type.startsWith('list of ')) {
          try {
            return lingoListValue(result);
          } catch (error) {
            valueFailure(error, expression);
          }
        }
        if (result.type !== expression.type && result.type !== expression.alternative)
          fail('type', expression, `Expected a ${expression.type} value, received ${result.type}.`);
        return result;
      }
      case 'createList': {
        const entries = args.map((arg) => {
          step(arg);
          return observe(arg);
        });
        try {
          return { type: expression.type, value: makeLingoList(expression.type, entries) };
        } catch (error) {
          valueFailure(error, expression);
        }
      }
      case 'editList': {
        chargeCall(expression);
        const [target, ...inputs] = args.map(observe);
        const { name, pathLength } = expression;
        const cost = () => step(expression);
        // Rebuild only the path to the addressed item, so aliases and earlier
        // snapshots remain intact if a later command fails.
        function updateDate(date: StudioDate, index: number): ValueResult {
          const key = inputs[index];
          const value = inputs[index + 1];
          const part = datePart(key?.value);
          if (
            name !== 'assign' ||
            index + 1 !== pathLength ||
            !part ||
            (key.type !== 'symbol' && key.type !== 'text') ||
            value.type !== 'number'
          )
            fail('type', expression, 'Assign a whole number to year, month, day or seconds.');
          return { type: 'date', value: setDatePart(date, part, value.value as number) };
        }
        function replace(parent: LingoList, index: number): LingoList {
          if (index === pathLength) return editLingoList(name, parent, inputs.slice(index), cost);
          const key = inputs[index];
          const positional = key.type === 'number';
          let replacement: ValueResult;
          if (name === 'assign' && index === pathLength - 1) replacement = inputs[pathLength];
          else {
            const item = readLingoList(positional ? 'getAt' : 'getProp', parent, [key], cost);
            if (item.type === 'date') replacement = updateDate(item.value, index + 1);
            else if (item.type === 'list' || item.type === 'propList')
              replacement = { type: item.type, value: replace(item.value, index + 1) };
            else fail('type', args[index + 1], 'Expected a nested list or date.');
          }
          return editLingoList(positional ? 'setAt' : 'setProp', parent, [key, replacement], cost);
        }
        try {
          const root = lingoListValue(target);
          if (root.type === 'date') return updateDate(root.value, 0);
          if (root.type !== 'list' && root.type !== 'propList')
            fail('type', expression, 'Expected a list.');
          return { type: root.type, value: replace(root.value, 0) };
        } catch (error) {
          valueFailure(error, expression);
        }
      }
      case 'listCommand': {
        chargeCall(expression);
        const [target, ...inputs] = args;
        const list = evaluate(target);
        const values = inputs.map(evaluate);
        try {
          return {
            type: expression.type,
            value: runStudioListCommand(expression.name, expression.type, list, values, () =>
              step(expression),
            ),
          };
        } catch (error) {
          valueFailure(error, expression);
        }
      }
      case 'list': {
        const entries = args.map((arg) => {
          step(arg);
          return observe(arg);
        });
        const type = 'list of ' + entries[0].type;
        if (!isCollectionType(type) || entries.some((item) => item.type !== entries[0].type)) {
          if (expression.homogeneous)
            fail('type', expression, 'Expected scalar arguments of the same type.');
          try {
            return { type: 'list', value: makeLingoList('list', entries) };
          } catch (error) {
            valueFailure(error, expression);
          }
        }
        const items = entries.map((item) => item.value);
        if (!validCollection(type, items)) fail('limit', expression, 'Invalid or oversized list.');
        return { type, value: items };
      }
      case 'join': {
        let text = '';
        for (const [index, arg] of args.entries()) {
          if (index) step(arg);
          if (expression.spaces[index - 1]) text += ' ';
          text += display(observe(arg));
          if (text.length > limits.sourceLength)
            fail('limit', expression, 'Joined text is too long.');
        }
        return { type: 'text', value: text };
      }
      case 'value': {
        chargeCall(expression);
        const input = observe(args[0]);
        if (input.type !== 'text' || typeof input.value !== 'string') return noValue;
        formulaLength += input.value.length;
        if (formulaLength > limits.sourceLength)
          fail('limit', expression, 'Too much expression text in one handler.');
        const priorSeed = randomStream?.seed;
        try {
          const parsed = Parser.formula(
            input.value,
            expression,
            activeProgram,
            expression.scope,
            event.kind,
            () => step(expression),
          );
          return observe(parsed);
        } catch (error) {
          if (!(error instanceof LanguageError)) throw error;
          const { code, message } = error.diagnostic;
          // Bad viewer input can be handled in the script. Resource limits
          // and unavailable host observations still fail at the outer call.
          if (code === 'limit' || code === 'binding') fail(code, expression, message);
          // A failed formula must not consume any draws from the movie.
          if (randomStream?.seed !== priorSeed)
            randomStream =
              priorSeed === undefined ? undefined : new SeededRandom(priorSeed, 'studio.random');
          return noValue;
        }
      }
      case 'builtin': {
        chargeCall(expression);
        const values = args.map(observe);
        let name = expression.name;
        if (name === 'index') name = values[1].type === 'number' ? 'getAt' : 'getProp';
        if (values[0]?.type === 'date' && (name === 'getProp' || name === 'getaProp')) {
          const key = values[1];
          const part = datePart(key.value);
          if (!part || (key.type !== 'symbol' && key.type !== 'text'))
            fail('type', expression, 'Expected year, month, day or seconds.');
          const value = (values[0].value as StudioDate)[part];
          return value === undefined ? noValue : { type: 'number', value };
        }
        if ((listReaders.has(name) || name === 'at') && isLingoListType(values[0]?.type)) {
          try {
            return readLingoList(name, values[0].value as LingoList, values.slice(1), () =>
              step(expression),
            );
          } catch (error) {
            valueFailure(error, expression);
          }
        }
        if (
          name === 'getaProp' &&
          values[0].type.startsWith('list of ') &&
          values[1].type === 'number'
        ) {
          const position = values[1].value as number;
          const items = studioListItems(values[0].value);
          if (position < 1 || position > items.length) return noValue;
          name = 'getAt';
        }
        if (name === 'voidP') return { type: 'boolean', value: values[0].type === 'void' };
        if (values.some((v) => v.type === 'void')) {
          if (name === 'string' || name === 'asText') return { type: 'text', value: 'VOID' };
          if (name === 'ilk' && values[0].type === 'void') {
            if (values.length === 1) return { type: 'symbol', value: 'void' };
            if (values[1].type === 'symbol')
              return {
                type: 'boolean',
                value: (values[1].value as string).toLowerCase() === 'void',
              };
          }
          if (
            name === 'floatP' ||
            name === 'integerP' ||
            name === 'listP' ||
            name === 'stringP' ||
            name === 'symbolP'
          )
            return { type: 'boolean', value: false };
          fail('type', expression, `Cannot use VOID in ${name}.`);
        }
        try {
          const type = studioBuiltinType(
            name,
            values.map((v) => v.type as StudioValueType),
          );
          if (!type) fail('type', expression, 'Unknown expression function.');
          if (
            values.length === 1 &&
            (name === 'getLast' || name === 'min' || name === 'max') &&
            !studioListItems(values[0].value).length
          )
            return noValue;
          return {
            type,
            value: runStudioBuiltin(
              name,
              values.map((v) => v.value),
              () => step(expression),
              values[0]?.type,
              drawRandom,
              currentPrecision,
            ),
          };
        } catch (error) {
          valueFailure(error, expression);
        }
      }
    }
  }

  function arithmetic(expression: Extract<Expression, { kind: 'arithmetic' }>): ValueResult {
    const first = observe(expression.first);
    let total = first.value;
    let type = first.type;
    for (const { operator, operand, integerOnly } of expression.operations) {
      step(operand);
      const right = observe(operand);
      const n = right.value;
      if (integerOnly && (type !== 'number' || right.type !== 'number'))
        fail('type', operand, 'mod requires two integers.');
      if (typeof total !== 'number' || typeof n !== 'number') {
        const dateResult = dateOperationType(type, operator, right.type);
        if (dateResult) {
          try {
            total = dateOperation(total, operator, n);
            type = dateResult;
          } catch (error) {
            valueFailure(error, operand);
          }
          continue;
        }
        if (!geometryOperationType(type, operator, right.type))
          fail('type', operand, 'Arithmetic requires compatible numbers, dates or points.');
        try {
          total = geometryOperation(total, operator, n);
          type = 'point';
        } catch (error) {
          valueFailure(error, operand);
        }
        continue;
      }
      if ((operator === '/' || operator === '%') && n === 0)
        fail('type', operand, 'Cannot divide by zero.');
      if (expression.type === 'dynamic' && operator === '%' && type !== right.type)
        fail('type', operand, 'Remainders require matching numeric types.');
      if (operator === '/' || right.type === 'decimal') type = 'decimal';
      switch (operator) {
        case '+':
          total += n;
          break;
        case '-':
          total -= n;
          break;
        case '*':
          total *= n;
          break;
        case '/':
          total /= n;
          break;
        case '%':
          total %= n;
          break;
      }
      if (type === 'number' && !Number.isSafeInteger(total))
        fail('type', operand, 'Arithmetic exceeded the safe integer range.');
      if (!Number.isFinite(total)) fail('type', operand, 'Expected a finite decimal.');
    }
    return { type, value: total };
  }

  function evaluate(expression: Expression): StudioValue {
    if (expression.kind === 'computed') {
      const result = compute(expression);
      if (result.type === 'void')
        fail('type', expression, 'Expected a value. Check voidP before using VOID.');
      return result.value;
    }
    if (expression.kind === 'logical') return testConditions(expression.conditions);
    if (expression.kind === 'call') return call(expression);
    if (expression.kind === 'messageArgument') {
      chargeCall(expression);
      const position = integerInRange(
        read(expression.index),
        BEHAVIOR_LIMITS.spriteMessageArguments,
        expression.index,
        'Argument index',
        1,
      );
      const arg = messageArgs[position - 1];
      if (expression.name === 'argumentType') return arg?.type ?? 'none';
      if (arg?.type !== expression.type)
        fail(
          'type',
          expression,
          `Message argument ${position} must be ${expression.type}. Check argumentType(${position}) before reading it.`,
        );
      return arg.value;
    }
    if (expression.kind === 'arithmetic') return arithmetic(expression).value;
    if (expression.kind !== 'sum') return readOperand(expression);
    const [first, ...terms] = expression.terms;
    let result = readOperand(first) as number;
    for (const term of terms) {
      step(term);
      result += readOperand(term) as number;
      if (!Number.isSafeInteger(result))
        fail('type', term, 'Addition exceeded the safe integer range.');
    }
    return result;
  }

  function step(where: BehaviorLocation): void {
    instructions += 1;
    if (instructions > limits.instructionsPerHandler)
      fail('limit', where, 'Too much work in one handler.');
  }

  // Director gives and and or the same precedence. Skip only the
  // right-hand term when the current running value determines its result.
  function testConditions(conditions: readonly Condition[]): boolean {
    let result = true;
    for (const term of conditions) {
      if (term.join === 'or' ? result : !result) continue;
      result = term.negated ? !test(term) : test(term);
    }
    return result;
  }

  function matchesCase(selector: ValueResult, label: Expression): boolean {
    step(label);
    const item = observe(label);
    if (isCollectionType(item.type) || isLingoListType(item.type))
      fail('type', label, 'Compare collection entries or counts individually.');
    if (typeof selector.value === 'number' && typeof item.value === 'number')
      return selector.value === item.value;
    if (selector.type !== item.type) return false;
    if (selector.type === 'symbol')
      return (selector.value as string).toLowerCase() === (item.value as string).toLowerCase();
    if (selector.type === 'date')
      return compareStudioDates(selector.value as StudioDate, item.value as StudioDate) === 0;
    if (isGeometryType(selector.type)) return sameGeometry(selector.value, item.value);
    return selector.value === item.value;
  }

  function test(condition: Condition): boolean {
    step(condition.left);
    if (
      condition.left.type === 'symbol' ||
      condition.left.type === 'date' ||
      condition.left.type === 'dynamic' ||
      (condition.kind === 'comparison' && condition.right.type === 'dynamic')
    ) {
      const left = observe(condition.left);
      if (condition.kind === 'boolean') {
        if (left.type !== 'boolean') fail('type', condition.left, 'Expected a boolean value.');
        return left.value === true;
      }
      const right = observe(condition.right);
      const { operator } = condition;
      if (operator === 'contains' || operator === 'starts') {
        if (left.type !== 'text' || right.type !== 'text')
          fail('type', condition.left, 'String comparisons require text.');
        return compare(operator, left.value as string, right.value as string);
      }
      if (left.type === 'date' && right.type === 'date')
        return compare(
          operator,
          compareStudioDates(left.value as StudioDate, right.value as StudioDate),
          0,
        );
      if (operator === '==' || operator === '!=') {
        if (left.type === 'void' || right.type === 'void')
          return (left.type === right.type) === (operator === '==');
        if (left.type === 'symbol' && right.type === 'symbol')
          return (
            ((left.value as string).toLowerCase() === (right.value as string).toLowerCase()) ===
            (operator === '==')
          );
        if (left.type === right.type && isGeometryType(left.type))
          return sameGeometry(left.value, right.value) === (operator === '==');
      }
      if (
        left.type !== right.type ||
        typeof left.value === 'object' ||
        typeof right.value === 'object' ||
        (operator !== '==' && operator !== '!=' && typeof left.value !== 'number')
      )
        fail('type', condition.left, 'Incompatible comparison values.');
      return compare(operator, left.value, right.value);
    }
    if (condition.kind === 'comparison' && isGeometryType(condition.left.type)) {
      const equal = sameGeometry(evaluate(condition.left), evaluate(condition.right));
      return condition.operator === '==' ? equal : !equal;
    }
    const left = read(condition.left);
    if (condition.kind === 'boolean') return left === true;
    return compare(condition.operator, left, read(condition.right));
  }

  function setIterator(target: RepeatTarget, item: ValueResult, where: BehaviorLocation) {
    if (target.type !== 'dynamic' && target.type !== item.type)
      fail('type', where, `Expected a ${target.type} loop variable value, received ${item.type}.`);
    if (target.kind === 'local') {
      locals.set(target.slot, target.type === 'dynamic' ? item : item.value);
    } else if (target.kind === 'property') {
      stagedState![instancePrefix + target.name] = item.value;
    } else {
      if (messageScope) fail('context', where, 'Movie globals are read-only in Message.');
      stagedGlobals![target.name] = item.value;
    }
  }

  function startRepeat(loop: RepeatStatement): ExecutionFrame {
    const { plan } = loop;
    const frame: ExecutionFrame = { branch: 'repeat', loop, body: loop.body, next: 0 };
    if (plan.kind === 'count') {
      frame.remaining = integerInRange(read(plan.count), repeatCount, loop, 'Repeat count');
      return frame;
    }
    frame.iteration = 0;
    if (plan.kind === 'range') {
      const first = read(plan.first) as number;
      const last = read(plan.last) as number;
      frame.origin = first;
      // A search may leave a wide range early. No need to count beyond the first forbidden pass.
      const distance = plan.descending ? first - last : last - first;
      frame.remaining = Math.max(0, Math.min(distance + 1, repeatCount + 1));
      if (!frame.remaining && plan.target.kind === 'local' && plan.target.declare)
        setIterator(plan.target, { type: 'number', value: first }, loop);
    } else if (plan.kind === 'items') {
      const source = observe(plan.source);
      if (isLingoListType(source.type)) {
        frame.items = (source.value as LingoList).entries.map(({ item }) => item);
      } else if (source.type.startsWith('list of ')) {
        const type = source.type.slice('list of '.length) as StudioValueType;
        frame.items = studioListItems(source.value).map((value) => ({ type, value }));
      } else fail('type', plan.source, 'Expected a list or property list after in.');
      frame.remaining = frame.items.length;
      if (!frame.remaining && plan.target.kind === 'local' && plan.target.declare)
        setIterator(plan.target, { type: 'void', value: 'VOID' }, loop);
    }
    return frame;
  }

  // The initial pass and every back edge (including next repeat and a resumed
  // play marker) share the same guard, budget and counter assignment.
  function advanceRepeat(frame: ExecutionFrame) {
    const loop = frame.loop!;
    const { plan } = loop;
    if (plan.kind === 'while') {
      if (!testConditions(plan.conditions)) return false;
    } else {
      if (!frame.remaining) return false;
      frame.remaining--;
    }
    const index = frame.iteration ?? 0;
    if (index >= repeatCount)
      fail('limit', loop, `A repeat loop can run at most ${repeatCount} iterations.`);
    step(loop);
    if (plan.kind !== 'count') frame.iteration = index + 1;
    if (plan.kind === 'range') {
      const value = frame.origin! + (plan.descending ? -index : index);
      setIterator(plan.target, { type: 'number', value }, loop);
    } else if (plan.kind === 'items') setIterator(plan.target, frame.items![index], loop);
    frame.next = 0;
    return true;
  }

  function execute(
    body: readonly Statement[],
    resume?: BehaviorContinuation,
  ): StudioValue | undefined {
    const frames = executionFrames(body, resume);
    while (frames.length) {
      const current = frames.at(-1)!;
      if (current.next === current.body.length) {
        if (!current.loop || !advanceRepeat(current)) frames.pop();
        continue;
      }
      const statement = current.body[current.next++];
      // A one-line conditional shares its source line and debug stop with the if.
      const inline = statement.inline;
      if (onDebugStatement && !inline) debugStatement(statement, onDebugStatement);
      step(statement);
      if (!inline && (nextTraceSettings ?? initialTrace).trace) {
        const source = activeProgram.traceSource?.[statement.line - 1];
        if (source !== undefined) show(statement, source.trim(), 'statement');
      }
      if (statement.kind === 'writeTrace') {
        const value = read(statement.value);
        nextTraceSettings = checkedTraceSetting(
          statement.property,
          value,
          statement.value,
          traceSettings(),
        );
        continue;
      }
      if (statement.kind === 'put') {
        put(statement, statement.value);
        continue;
      }
      if (statement.kind === 'showGlobals' || statement.kind === 'showLocals') {
        showVariables(statement);
        continue;
      }
      if (statement.kind === 'return') return evaluate(statement.value);
      if (statement.kind === 'stopEvent') {
        propagation = 'stopEvent';
        continue;
      }
      if (statement.kind === 'pass') {
        // An earlier stopEvent still suppresses delivery, even inside a nested pass.
        propagation ??= 'pass';
        return;
      }
      if (statement.kind === 'if') {
        if (testConditions(statement.conditions))
          frames.push({ branch: 'then', next: 0, body: statement.body });
        else if (statement.otherwise)
          frames.push({ branch: 'else', next: 0, body: statement.otherwise });
        continue;
      }
      if (statement.kind === 'case') {
        const selector = observe(statement.selector);
        if (isCollectionType(selector.type) || isLingoListType(selector.type))
          fail('type', statement.selector, 'Compare collection entries or counts individually.');
        const choice = statement.choices.findIndex(
          ({ labels }) => !labels.length || labels.some((label) => matchesCase(selector, label)),
        );
        if (choice >= 0)
          frames.push({ branch: 'case', choice, next: 0, body: statement.choices[choice].body });
        continue;
      }
      if (statement.kind === 'writeLocal') {
        locals.set(
          statement.slot,
          statement.dynamic ? observe(statement.value) : evaluate(statement.value),
        );
        continue;
      }
      if (statement.kind === 'writeProperty') {
        stagedState![instancePrefix + statement.name] = evaluate(statement.value);
        continue;
      }
      if (statement.kind === 'writeGlobal') {
        if (messageScope) fail('context', statement, 'Movie globals are read-only in Message.');
        const value = evaluate(statement.value);
        stagedGlobals![statement.name] = value;
        continue;
      }
      if (statement.kind === 'clearGlobals') {
        if (messageScope) {
          messageScope.values.clear();
          messageScope.clearedGlobals = true;
        } else if (stagedGlobals) stagedGlobals = createBehaviorGlobalState(declarations);
        continue;
      }
      if (statement.kind === 'invoke') {
        const name = read(statement.method) as string;
        const observed = statement.args.map(observe);
        const args = observed.map((arg) => arg.value);
        for (const alias of statement.receivers) {
          step(statement);
          const receiver = activeProgram.imports!.find((item) => item.alias === alias)!;
          const method = findMethod(statement.ancestor ? baseOf(receiver.program) : receiver, name);
          if (!method) {
            if (statement.broadcast) continue;
            fail(
              'binding',
              statement,
              `Unknown ${statement.ancestor ? 'ancestor ' : ''}method "${name}" on "${alias}".`,
            );
          }
          const parameters = method.definition.args;
          if (
            parameters.length !== args.length ||
            parameters.some((arg, i) => arg.type !== observed[i].type)
          )
            fail('type', statement, `Arguments do not match "${alias}.${name}".`);
          chargeCall(statement);
          invoke(statement, alias + '.' + name, method, args, receiver);
        }
        continue;
      }
      if (statement.kind === 'repeat') {
        const frame = startRepeat(statement);
        if (advanceRepeat(frame)) frames.push(frame);
        continue;
      }
      if (statement.kind === 'nextRepeat' || statement.kind === 'exitRepeat') {
        while (frames.length && !frames.at(-1)!.loop) frames.pop();
        const loop = frames.at(-1);
        if (!loop) fail('context', statement, 'No active repeat block.');
        if (statement.kind === 'exitRepeat') frames.pop();
        else loop.next = loop.body.length;
        continue;
      }
      const where = location(statement);
      if (priorActions + actions.length >= limits.actionsPerHandler)
        fail('limit', where, 'Too many actions in one handler.');
      if ('vector' in statement && statement.kind !== 'placeVector') {
        artworkEffect(vectorWrite(statement, where));
        continue;
      }
      switch (statement.kind) {
        case 'rename':
          actions.push({
            ...where,
            kind: 'rename',
            nodeId: read(statement.target) as string,
            title: read(statement.title) as string,
          });
          break;
        case 'setStatus':
          actions.push({
            ...where,
            kind: 'setStatus',
            nodeId: read(statement.target) as string,
            status: read(statement.status) as string,
          });
          break;
        case 'send': {
          const delay = statement.delay;
          const seconds = delay
            ? integerInRange(read(delay), delayedSendSeconds, delay, 'Message delay in seconds')
            : 0;
          actions.push({
            ...where,
            kind: 'send',
            nodeId: read(statement.target) as string,
            message: statement.message,
            ...(seconds ? { delaySeconds: seconds } : {}),
          });
          break;
        }
        case 'openReserve':
          if (event.kind !== 'queueChanged' && event.kind !== 'message')
            fail('context', where, 'Reserve slots are only available during simulation.');
          actions.push({
            ...where,
            kind: 'openReserve',
            nodeId: event.kind === 'message' ? event.target : event.nodeId,
            resourceId: read(statement.resource) as string,
          });
          break;
        case 'setDiagram':
          actions.push({
            ...where,
            kind: 'setDiagram',
            setting: read(statement.setting) as string,
            enabled: read(statement.enabled) as boolean,
          });
          break;
        case 'createNode': {
          const nodeId = options.allocateNodeId?.();
          if (!nodeId) fail('context', where, 'This editor host cannot create nodes.');
          locals.set(statement.slot, nodeId);
          actions.push({
            ...where,
            kind: 'createNode',
            nodeId,
            nodeType: read(statement.nodeType) as string,
            title: read(statement.title) as string,
            x: read(statement.x) as number,
            y: read(statement.y) as number,
          });
          break;
        }
        case 'createScene':
          actions.push({
            ...where,
            kind: statement.kind,
            name: read(statement.name) as string,
            frameCount: read(statement.frameCount) as number,
          });
          break;
        case 'placeNode':
          actions.push({
            ...where,
            kind: statement.kind,
            nodeId: read(statement.nodeId) as string,
            scene: read(statement.scene) as string,
            firstFrame: read(statement.firstFrame) as number,
            durationFrames: read(statement.durationFrames) as number,
            x: read(statement.x) as number,
            y: read(statement.y) as number,
            name: read(statement.name) as string,
          });
          break;
        case 'keyframePosition':
          actions.push({
            ...where,
            kind: statement.kind,
            name: read(statement.name) as string,
            frame: read(statement.frame) as number,
            x: read(statement.x) as number,
            y: read(statement.y) as number,
          });
          break;
        case 'connectNodes':
          actions.push({
            ...where,
            kind: 'connectNodes',
            sourceId: read(statement.source) as string,
            targetId: read(statement.target) as string,
          });
          break;
        case 'setSpriteMoveable':
        case 'puppetSprite': {
          const target = statement.scoreChannel;
          if (!target && (!('spriteId' in event) || !event.spriteId))
            fail('context', where, 'Choose an event sprite or a numbered Score channel.');
          const scoreChannel = target && scoreChannelIndex(read(target), target);
          const enabled = read(statement.enabled);
          if (typeof enabled !== 'boolean')
            fail('type', statement.enabled, 'Score channel control requires a boolean.');
          actions.push({
            ...where,
            kind: statement.kind,
            ...(scoreChannel !== undefined && { scoreChannel }),
            enabled,
          });
          break;
        }
        case 'createBitmap': {
          const width = bitmapSize(read(statement.width), statement.width);
          const height = bitmapSize(read(statement.height), statement.height);
          artworkEffect({
            ...where,
            kind: statement.kind,
            bitmap: statement.bitmap,
            width,
            height,
          });
          break;
        }
        case 'copyPixels':
        case 'setPixel':
        case 'paintBitmap': {
          const x = bitmapCoordinate(read(statement.x), statement.x);
          const y = bitmapCoordinate(read(statement.y), statement.y);
          const base = { ...where, bitmap: statement.bitmap, x, y };
          if (statement.kind === 'copyPixels') {
            const { source, mask } = statement;
            artworkEffect({ ...base, kind: statement.kind, source, ...(mask && { mask }) });
          } else if (statement.kind === 'setPixel') {
            const color = bitmapColor(read(statement.color), statement.color);
            artworkEffect({ ...base, kind: statement.kind, color });
          } else {
            const width = bitmapSize(read(statement.width), statement.width);
            const height = bitmapSize(read(statement.height), statement.height);
            const color = bitmapColor(read(statement.color), statement.color);
            const { shape, filled } = statement;
            artworkEffect({ ...base, kind: statement.kind, shape, filled, width, height, color });
          }
          break;
        }
        case 'setPan':
        case 'setTilt':
        case 'setFieldOfView':
        case 'setPanoramaNode':
        case 'enableHotspot': {
          const { target, kind } = statement;
          const spriteId =
            target.kind === 'field'
              ? 'spriteId' in event && event.spriteId
              : studioBindingId(read(target), target, 'Choose a saved panorama sprite UUID.');
          if (!spriteId) fail('binding', target, 'Choose a Stage panorama sprite.');
          if (kind === 'enableHotspot')
            actions.push({
              ...where,
              kind,
              spriteId,
              hotspotId: hotspotId(read(statement.hotspotId), statement.hotspotId),
              enabled: read(statement.enabled) as boolean,
            });
          else
            actions.push({
              ...where,
              kind,
              spriteId,
              value: panoramaValue(kind, read(statement.value), statement.value),
            });
          break;
        }
        case 'setChannelDirectToStage':
        case 'setSpriteDirectToStage': {
          const { id } = spritePlane(
            'channel' in statement ? statement.channel : statement.target,
            where,
          );
          const enabled = read(statement.enabled) as boolean;
          actions.push(
            typeof id === 'number'
              ? { ...where, kind: 'setChannelDirectToStage', channel: id, enabled }
              : { ...where, kind: 'setSpriteDirectToStage', spriteId: id, enabled },
          );
          break;
        }
        case 'setDirectToStage': {
          const { member } = statement;
          directMode(member, where);
          const enabled = read(statement.enabled) as boolean;
          directModes!.set(member, enabled);
          actions.push({ ...where, kind: statement.kind, member, enabled });
          break;
        }
        case 'pauseChannelGif':
        case 'resumeChannelGif':
        case 'rewindChannelGif':
        case 'setChannelGifFrame': {
          // Keep the address until earlier effects from this handler have run.
          const channel = spriteChannel(read(statement.channel), statement.channel);
          if (statement.kind === 'setChannelGifFrame')
            actions.push({
              ...where,
              kind: statement.kind,
              channel,
              frame: gifFrame(read(statement.frame), statement.frame),
            });
          else actions.push({ ...where, kind: statement.kind, channel });
          break;
        }
        case 'pauseGif':
        case 'resumeGif':
        case 'rewindGif':
        case 'setGifFrame':
        case 'setTrackEnabled':
        case 'setMovieRate':
        case 'setMovieStartTime':
        case 'setMovieStopTime':
        case 'setMovieTime': {
          const { target } = statement;
          const spriteId =
            target.kind === 'field'
              ? 'spriteId' in event && event.spriteId
              : studioBindingId(read(target), target, 'Choose a saved Stage sprite UUID.');
          if (!spriteId) fail('binding', target, 'Choose a Stage sprite for playback.');
          if (statement.kind === 'setTrackEnabled')
            actions.push({
              ...where,
              kind: statement.kind,
              spriteId,
              track: mediaTrackNumber(read(statement.track), statement.track),
              enabled: read(statement.enabled) as boolean,
            });
          else if (statement.kind === 'setGifFrame')
            actions.push({
              ...where,
              kind: statement.kind,
              spriteId,
              frame: gifFrame(read(statement.frame), statement.frame),
            });
          else if (
            statement.kind === 'pauseGif' ||
            statement.kind === 'resumeGif' ||
            statement.kind === 'rewindGif'
          )
            actions.push({ ...where, kind: statement.kind, spriteId });
          else if (statement.kind === 'setMovieRate')
            actions.push({
              ...where,
              kind: statement.kind,
              spriteId,
              rate: movieRate(read(statement.rate), statement.rate),
            });
          else
            actions.push({
              ...where,
              kind: statement.kind,
              spriteId,
              time: movieTime(
                read(statement.time),
                statement.time,
                statement.kind === 'setMovieStopTime',
              ),
            });
          break;
        }
        case 'playSound':
        case 'queueSound':
        case 'pauseSound':
        case 'resumeSound':
        case 'stopSound':
        case 'setSoundVolume':
        case 'setSoundPan':
        case 'fadeInSound':
        case 'fadeOutSound':
        case 'fadeSoundTo':
        case 'setSoundLoop':
        case 'setSoundMute': {
          const channel = soundChannel(read(statement.channel), statement.channel);
          const { kind } = statement;
          if (kind === 'playSound' || kind === 'queueSound')
            actions.push({
              ...where,
              kind,
              channel,
              member: statement.member,
              ...soundRange(statement, read),
            });
          else if (kind === 'setSoundPan')
            actions.push({
              ...where,
              kind,
              channel,
              pan: soundPan(read(statement.pan), statement.pan),
            });
          else if (kind === 'setSoundVolume' || kind === 'fadeSoundTo') {
            const volume = soundVolume(read(statement.volume), statement.volume);
            if (kind === 'setSoundVolume') actions.push({ ...where, kind, channel, volume });
            else
              actions.push({
                ...where,
                kind,
                channel,
                volume,
                durationMs: fadeDurationMs(read(statement.durationMs), statement.durationMs),
              });
          } else if (kind === 'fadeInSound' || kind === 'fadeOutSound')
            actions.push({
              ...where,
              kind,
              channel,
              durationMs: fadeDurationMs(read(statement.durationMs), statement.durationMs),
            });
          else if (kind === 'setSoundLoop' || kind === 'setSoundMute')
            actions.push({ ...where, kind, channel, enabled: read(statement.enabled) as boolean });
          else actions.push({ ...where, kind, channel });
          break;
        }
        case 'placeVector':
        case 'placeBitmap':
        case 'placeSprite': {
          const channel = spriteChannel(read(statement.channel), statement.channel);
          const x = stageCoordinate(read(statement.x), statement.x);
          const y = stageCoordinate(read(statement.y), statement.y);
          const width = drawingSize(read(statement.width), statement.width);
          const height = drawingSize(read(statement.height), statement.height);
          const box = { ...where, channel, x, y, width, height };
          if (statement.kind === 'placeVector')
            artworkEffect({ ...box, kind: statement.kind, vector: statement.vector });
          else if (statement.kind === 'placeBitmap')
            artworkEffect({ ...box, kind: statement.kind, bitmap: statement.bitmap });
          else {
            const placement = { ...box, kind: statement.kind, member: statement.member };
            options.onProposePlacement?.(
              placement,
              output?.length ?? 0,
              nextTraceSettings ?? initialTrace,
            );
            actions.push(placement);
          }
          break;
        }
        case 'removeSprite':
          actions.push({
            ...where,
            kind: statement.kind,
            channel: spriteChannel(read(statement.channel), statement.channel),
          });
          break;
        case 'setSpriteAngle':
        case 'setSpriteLayer':
        case 'setSpriteVisible':
        case 'setSpriteText': {
          const channel = spriteChannel(read(statement.channel), statement.channel);
          const base = { ...where, channel };
          const { kind } = statement;
          switch (kind) {
            case 'setSpriteAngle':
              actions.push({
                ...base,
                kind,
                angle: spriteAngle(read(statement.angle), statement.angle),
              });
              break;
            case 'setSpriteLayer':
              actions.push({
                ...base,
                kind,
                layer: spriteLayer(read(statement.layer), statement.layer),
              });
              break;
            case 'setSpriteVisible': {
              const visible = read(statement.visible);
              if (typeof visible !== 'boolean')
                fail('type', statement.visible, 'Visibility requires a boolean.');
              actions.push({ ...base, kind, visible });
              break;
            }
            case 'setSpriteText':
              actions.push({
                ...base,
                kind,
                text: fieldText(read(statement.text), statement.text),
              });
              break;
          }
          break;
        }
        case 'eraseDrawing': {
          const name = drawingName(read(statement.name), statement.name);
          actions.push({ ...where, kind: 'eraseDrawing', name });
          break;
        }
        case 'drawStageRectangle':
        case 'drawStageEllipse':
        case 'drawStageLine': {
          const name = drawingName(read(statement.name), statement.name);
          const x = stageCoordinate(read(statement.x), statement.x);
          const y = stageCoordinate(read(statement.y), statement.y);
          if (statement.kind === 'drawStageLine') {
            const x2 = stageCoordinate(read(statement.x2), statement.x2);
            const y2 = stageCoordinate(read(statement.y2), statement.y2);
            const width = drawingLineWidth(read(statement.width), statement.width);
            const color = stageColor(read(statement.color), statement.color);
            actions.push({ ...where, kind: 'drawLine', name, x, y, x2, y2, width, color });
          } else {
            const width = drawingSize(read(statement.width), statement.width);
            const height = drawingSize(read(statement.height), statement.height);
            const color = stageColor(read(statement.color), statement.color);
            const shape = { ...where, name, x, y, width, height, color };
            if (statement.kind === 'drawStageEllipse')
              actions.push({ ...shape, kind: 'drawEllipse' });
            else actions.push({ ...shape, kind: 'drawRectangle' });
          }
          break;
        }
        case 'drawLine':
        case 'drawRectangle':
          actions.push({
            ...where,
            kind: statement.kind,
            from: [read(statement.from[0]) as number, read(statement.from[1]) as number],
            to: [read(statement.to[0]) as number, read(statement.to[1]) as number],
            color: read(statement.color) as string,
            width: read(statement.width) as number,
          });
          break;
        case 'exportVideo':
          actions.push({ ...where, kind: 'exportVideo', source: read(statement.source) as string });
          break;
        case 'setSpriteOpacity': {
          if (!('spriteId' in event))
            fail('context', where, 'Sprite opacity can only be changed during a sprite event.');
          const value = statement.percent;
          const percent = integerInRange(
            read(value),
            studioOpacityPercent,
            value,
            'Sprite opacity percent',
          );
          actions.push({ ...where, kind: 'setSpriteOpacity', spriteId: event.spriteId, percent });
          break;
        }
        case 'setSpriteLoc': {
          if (!('spriteId' in event) || !event.spriteId)
            fail('context', where, 'Sprite position requires a Stage sprite.');
          const { x, y } = evaluate(statement.p) as StudioPoint;
          actions.push({
            ...where,
            kind: 'setSpritePosition',
            spriteId: event.spriteId,
            x: stageCoordinate(x, statement.p),
            y: stageCoordinate(y, statement.p),
          });
          break;
        }
        case 'setSpriteRect': {
          if (!('spriteId' in event) || !event.spriteId)
            fail('context', where, 'Sprite rectangle requires a Stage sprite.');
          const { left, top, right, bottom } = evaluate(statement.area) as StudioRect;
          if (left >= right || top >= bottom)
            fail('type', statement.area, 'A sprite rectangle must have positive width and height.');
          actions.push({
            ...where,
            kind: 'setSpriteRect',
            spriteId: event.spriteId,
            left: stageCoordinate(left, statement.area),
            top: stageCoordinate(top, statement.area),
            right: stageCoordinate(right, statement.area),
            bottom: stageCoordinate(bottom, statement.area),
          });
          break;
        }
        case 'setSpritePosition': {
          if (!('spriteId' in event) || !event.spriteId)
            fail('context', where, 'Sprite position requires a Stage sprite.');
          const { x, y } = statement;
          actions.push({
            ...where,
            kind: 'setSpritePosition',
            spriteId: event.spriteId,
            ...(x && { x: stageCoordinate(read(x), x) }),
            ...(y && { y: stageCoordinate(read(y), y) }),
          });
          break;
        }
        case 'setSpriteConstraint': {
          if (!('spriteId' in event) || !event.spriteId)
            fail('context', where, 'A constraint requires a Stage sprite.');
          const { target } = statement;
          actions.push({
            ...where,
            kind: 'setSpriteConstraint',
            spriteId: event.spriteId,
            ...(target && {
              targetId: studioBindingId(
                read(target),
                target,
                'Choose a saved constraint sprite UUID.',
              ),
            }),
          });
          break;
        }
        case 'scrollByLine':
        case 'scrollByPage':
        case 'setScrollTop': {
          const field = fieldAtEntry(read(statement.target), statement.target);
          const amount = scrollAmount(read(statement.amount), statement.amount);
          actions.push({ ...where, kind: statement.kind, spriteId: field.spriteId, amount });
          break;
        }
        case 'setFieldFocus':
          actions.push({
            ...where,
            kind: 'setFieldFocus',
            targetId: fieldFocus(read(statement.target), statement.target),
          });
          break;
        case 'setEditShortCutsEnabled': {
          const enabled = read(statement.enabled);
          if (typeof enabled !== 'boolean')
            fail('type', statement.enabled, 'Field clipboard commands require a boolean.');
          editShortCutsEnabled = enabled;
          actions.push({ ...where, kind: statement.kind, enabled });
          break;
        }
        case 'setFloatPrecision': {
          const precision = checkedPrecision(read(statement.precision), statement.precision);
          currentPrecision();
          nextFloatPrecision = precision;
          actions.push({ ...where, kind: statement.kind, precision });
          break;
        }
        case 'setRandomSeed': {
          const seed = integerInRange(
            read(statement.seed),
            0xffffffff,
            statement.seed,
            'The random seed',
          );
          currentSeed();
          randomStream = new SeededRandom(seed, 'studio.random');
          actions.push({ ...where, kind: statement.kind, seed });
          break;
        }
        case 'resetElapsedTimer': {
          if (!('tick' in event)) fail('context', where, 'startTimer needs a Studio event.');
          timerStartTick = event.tick;
          actions.push({ ...where, kind: statement.kind });
          break;
        }
        case 'setItemDelimiter': {
          itemDelimiter = checkedDelimiter(read(statement.delimiter), statement.delimiter);
          actions.push({ ...where, kind: statement.kind, delimiter: itemDelimiter });
          break;
        }
        case 'selectMouse': {
          const hit = fieldUnderPointer(where, statement.chunk, true);
          if (!hit) break;
          const { spriteId, field, start, end } = hit;
          if ('spriteId' in event && event.spriteId === spriteId)
            proposedField = { ...field, start, end };
          actions.push({ ...where, kind: 'setFieldSelection', spriteId, start, end });
          break;
        }
        case 'setSpriteEditable':
        case 'setMemberEditable': {
          if (!('spriteId' in event) || !event.spriteId)
            fail('context', where, 'Field editability requires a Stage sprite.');
          const editable = read(statement.enabled);
          if (typeof editable !== 'boolean')
            fail('type', statement.enabled, 'Field editability requires a boolean.');
          actions.push({ ...where, kind: statement.kind, spriteId: event.spriteId, editable });
          break;
        }
        case 'setFieldSelection': {
          if (!('spriteId' in event) || !event.spriteId)
            fail('context', where, 'Field selection requires a Stage sprite.');
          const { spriteId } = event;
          const start = selectionOffset(read(statement.start), statement.start);
          const end = selectionOffset(read(statement.end), statement.end);
          const current = proposedField ?? fieldAtEntry(spriteId, where);
          if (
            start > end ||
            !isStudioFieldOffset(current.text, start) ||
            !isStudioFieldOffset(current.text, end)
          )
            fail(
              'type',
              where,
              'Choose an ordered selection within the field without splitting a Unicode character.',
            );
          proposedField = { ...current, start, end };
          actions.push({ ...where, kind: 'setFieldSelection', spriteId, start, end });
          break;
        }
        case 'setSelectedText':
        case 'setFieldText': {
          if (!('spriteId' in event) || !event.spriteId)
            fail('context', where, 'Field text requires a Stage sprite.');
          const { spriteId } = event;
          const input = statement.text;
          if (statement.kind === 'setSelectedText') {
            const text = fieldText(read(input), input);
            const current = proposedField ?? fieldAtEntry(spriteId, where);
            proposedField = replaceFieldRange(current, current.start, current.end, text);
            fieldText(proposedField.text, where);
            actions.push({ ...where, kind: 'setSelectedText', spriteId, text });
            break;
          }
          let fragment: { text: string; runs?: StudioTextRun[] };
          if (input.kind === 'computed' && input.op === 'editText') {
            const change = editText(input);
            if (change.skipped) break;
            fragment = change;
          } else {
            const source = read(input);
            fragment = statement.format
              ? decodeField(source, statement.format, input)
              : { text: fieldText(source, input) };
          }
          const end = fragment.text.length;
          proposedField = { spriteId, ...fragment, start: end, end };
          actions.push({ ...where, kind: 'setFieldText', spriteId, ...fragment });
          break;
        }
        case 'setSpriteColor':
          if (!('spriteId' in event))
            fail('context', where, 'Sprite color can only be changed during a sprite event.');
          actions.push({
            ...where,
            kind: 'setSpriteColor',
            spriteId: event.spriteId,
            color: stageColor(read(statement.color), statement.color),
          });
          break;
        case 'highlightSprite':
          if (!('spriteId' in event))
            fail('context', where, 'A sprite highlight requires a sprite event.');
          actions.push({
            ...where,
            kind: 'highlightSprite',
            spriteId: event.spriteId,
            color: stageColor(read(statement.color), statement.color),
            durationTicks: spriteHighlightDuration(
              read(statement.durationTicks),
              statement.durationTicks,
            ),
          });
          break;
        case 'physics': {
          const vector = {
            bodyId: physicsBodyId(read(statement.bodyId), statement.bodyId),
            x: read(statement.x) as number,
            y: read(statement.y) as number,
          };
          const command: StudioPhysicsCommand =
            statement.command === 'velocity'
              ? {
                  ...vector,
                  kind: 'velocity',
                  ...(statement.angular ? { angularRadps: read(statement.angular) as number } : {}),
                }
              : { ...vector, kind: statement.command };
          actions.push({
            ...where,
            kind: 'physics',
            command,
          });
          break;
        }
        case 'physicsMembership':
          actions.push({
            ...where,
            kind: 'physics',
            command: {
              kind: statement.command,
              bodyId: physicsBodyId(read(statement.bodyId), statement.bodyId),
            },
          });
          break;
        case 'setExploreControl':
          actions.push({
            ...where,
            kind: 'setExploreControl',
            controlId: read(statement.control) as string,
            value: read(statement.value) as boolean | number,
          });
          break;
        case 'signalScore':
          actions.push({
            ...where,
            kind: 'signalScore',
            signal: signalName(read(statement.name), statement.name, 'A Score signal name'),
          });
          break;
        case 'puppetTempo': {
          const fps = scoreTempo(read(statement.fps), statement.fps, true);
          frameTempo = fps || (options.authoredFrameTempo ?? 30);
          actions.push({ ...where, kind: statement.kind, fps });
          break;
        }
        case 'cancelNavigation':
        case 'holdScore':
        case 'playScore':
        case 'stepScoreForward':
        case 'stepScoreBackward':
          if (statement.kind === 'playScore' && timeoutState?.pauseState)
            timeoutState = { ...timeoutState, pauseState: false };
          actions.push({ ...where, kind: statement.kind });
          break;
        case 'startTimer': {
          const name = signalName(read(statement.name), statement.name, 'A timer name');
          const periodMs = timerPeriodMs(read(statement.periodMs), statement.periodMs);
          const spriteId =
            statement.target &&
            studioBindingId(
              read(statement.target),
              statement.target,
              'A timer target must be a saved sprite UUID.',
            );
          actions.push({
            ...where,
            kind: 'startTimer',
            name,
            periodMs,
            repeating: statement.repeating,
            persistent: statement.persistent,
            ...(spriteId && { spriteId }),
            ...(statement.instance && { instance: statement.instance }),
            ...(statement.handler && {
              handler: signalName(read(statement.handler), statement.handler, 'A timer handler'),
            }),
          });
          break;
        }
        case 'cancelTimer':
          actions.push({
            ...where,
            kind: 'cancelTimer',
            name: signalName(read(statement.name), statement.name, 'A timer name'),
          });
          break;
        case 'setPrimaryScript': {
          const label = read(statement.handler);
          actions.push({
            ...where,
            kind: 'setPrimaryScript',
            slot: statement.slot,
            handler: label === '' ? '' : signalName(label, statement.handler, 'A primary handler'),
          });
          break;
        }
        case 'flushInputEvents':
          actions.push({ ...where, kind: 'flushInputEvents' });
          break;
        case 'setTimerHandler':
          actions.push({
            ...where,
            kind: 'setTimerHandler',
            name: signalName(read(statement.name), statement.name, 'A timer name'),
            handler: signalName(read(statement.handler), statement.handler, 'A timer handler'),
          });
          break;
        case 'setTimerPeriod':
          actions.push({
            ...where,
            kind: 'setTimerPeriod',
            name: signalName(read(statement.name), statement.name, 'A timer name'),
            periodMs: timerPeriodMs(read(statement.periodMs), statement.periodMs),
          });
          break;
        case 'setTimeoutProperty': {
          const { property } = statement;
          const value = checkedTimeoutValue(property, read(statement.value), statement.value);
          timeoutState = { ...timeoutSettings(), [property]: value };
          actions.push({ ...where, kind: statement.kind, property, value });
          break;
        }
        case 'setTimeout': {
          const periodMs = timerPeriodMs(read(statement.periodMs), statement.periodMs);
          timeoutState = {
            ...timeoutSettings(),
            ...timeoutFromMilliseconds(periodMs, statement.activity),
          };
          actions.push({ ...where, kind: 'setTimeout', activity: statement.activity, periodMs });
          break;
        }
        case 'cancelTimeout':
          timeoutState = { ...timeoutSettings(), timeoutLapsed: 0 };
          actions.push({ ...where, kind: 'cancelTimeout' });
          break;
        case 'spriteSend': {
          if (priorActions + actions.length + statement.targets.length > limits.actionsPerHandler)
            fail('limit', where, 'Too many actions in one handler.');
          // Resolve the group once in source order. The payload and delay may
          // call stateful methods and must run only once, even for repeated targets.
          const recipients = statement.broadcast
            ? listeners(where)
            : statement.targets.map((target) =>
                studioBindingId(
                  read(target),
                  target,
                  'A sprite message target must be a saved sprite UUID.',
                ),
              );
          if (statement.broadcast && recipients.length > limits.messagesPerTime)
            fail(
              'limit',
              where,
              `Too many active recipients. A broadcast allows up to ${limits.messagesPerTime} sprites.`,
            );
          const args = statement.args.map((argument) => {
            const payload = observe(argument);
            if (!isStudioMessagePayload(payload))
              fail('type', argument, 'Invalid sprite message payload.');
            return payload;
          });
          if (args.length > 1 && !isStudioMessageArguments(args))
            fail(
              'limit',
              where,
              `A message can carry up to ${limits.sourceLength} text characters across all arguments.`,
            );
          const delay = statement.delayTicks;
          const ticks = delay
            ? integerInRange(
                read(delay),
                delayedSpriteSendTicks,
                delay,
                'Sprite message delay in ticks',
              )
            : 0;
          const message = {
            ...where,
            name: statement.message,
            ...(args.length === 1 ? { payload: args[0] } : args.length > 1 ? { args } : {}),
            ...(ticks ? { delayTicks: ticks } : {}),
          };
          if (statement.broadcast)
            actions.push({ ...message, kind: 'spriteBroadcast', spriteIds: recipients });
          else
            for (const spriteId of recipients)
              actions.push({ ...message, kind: 'spriteSend', spriteId });
          const result = statement.result;
          if (result) {
            const heard = statement.broadcast
              ? recipients.length > 0
              : recipients.some((id) => listeners(where).includes(id));
            if (result.kind === 'local') locals.set(result.slot, heard);
            else if (result.kind === 'property') stagedState![result.name] = heard;
            else if (messageScope)
              fail('context', statement, 'Movie globals are read-only in Message.');
            else stagedGlobals![result.name] = heard;
          }
          break;
        }
        case 'gotoScoreFrame':
          actions.push({
            ...where,
            kind: statement.kind,
            frame: scoreFrame(read(statement.frame), statement.frame),
          });
          break;
        case 'loopScoreMarker':
          actions.push({ ...where, kind: statement.kind });
          break;
        case 'playDone':
          actions.push({ ...where, kind: 'playDone' });
          return;
        case 'gotoScoreMarker':
        case 'playScoreMarker':
          actions.push({
            ...where,
            kind: statement.kind,
            markerId: studioBindingId(
              read(statement.target),
              statement.target,
              'A Score marker target must be a saved marker UUID.',
            ),
          });
          if (statement.kind === 'playScoreMarker') {
            // A tail call has no pending work, including in the last loop iteration.
            while (frames.length) {
              const frame = frames.at(-1)!;
              if (
                frame.remaining ||
                frame.loop?.plan.kind === 'while' ||
                frame.next < frame.body.length
              )
                break;
              frames.pop();
            }
            if (frames.length)
              continuation = {
                frames: frames.map(({ body, loop, ...cursor }) => cursor),
                locals: savedLocals(frames, locals, where),
                actions: priorActions + actions.length,
                instructions,
                calls,
                ...(formulaLength && { formulaLength }),
                ...(propagation === 'stopEvent' && { propagation }),
              };
            return;
          }
          break;
      }
    }
  }

  const resolvedBindings = resolved.bindings;
  try {
    if (!Number.isSafeInteger(depth) || depth < 0 || depth > limits.messageDepth) {
      fail('limit', handler, 'Message chain is too deep.');
    }
    execute(handler.body, options.continuation);
    const sends = actions.filter((action) => action.kind === 'send');
    if (sends.length)
      (options.budget ?? createBehaviorBudget()).chargeSends(
        sends,
        options.timeSeconds ?? 0,
        depth,
      );
    if ('tick' in event) {
      // One broadcast is one action but spends one message slot per delivery.
      const messages: (BehaviorLocation & { kind: 'signalScore' | 'spriteSend' })[] = [];
      for (const action of actions) {
        if (action.kind === 'signalScore' || action.kind === 'spriteSend') messages.push(action);
        else if (action.kind === 'spriteBroadcast')
          for (let index = 0; index < action.spriteIds.length; index++)
            messages.push({ ...location(action), kind: 'spriteSend' });
      }
      if (messages.length)
        (options.budget ?? createBehaviorBudget()).chargeStudioMessages(
          messages,
          event.tick,
          depth,
        );
    }
    return success(actions);
  } catch (error) {
    return failure(error);
  }
}
