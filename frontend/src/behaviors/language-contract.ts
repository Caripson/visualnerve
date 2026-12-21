/** The staging language version is stored independently of the diagram format version. */
export const BEHAVIOR_PREVIEW_VERSION = 1;
export const BEHAVIOR_DEVELOPMENT_VERSION = 2;
export const BEHAVIOR_WORKFLOW_VERSION = 3;
export const BEHAVIOR_STUDIO_VERSION = 4;
export const STUDIO_SPRITE_HIGHLIGHT_MAX_TICKS = 180_000;
export const STUDIO_FIELD_LIMIT = 64;
export const STUDIO_FIELD_SCROLL_LIMIT = 8_000_000;
export const STUDIO_DRAWING_LIMIT = 256;
export const STUDIO_PLACEMENT_LIMIT = 128;
export const STUDIO_BITMAP_SIDE_LIMIT = 256;
export const STUDIO_SCORE_CHANNEL_LIMIT = 1_000_000;
export const STUDIO_CUE_NAME_LIMIT = 80;
export const STUDIO_CUE_POINT_LIMIT = 256;
/** Picture and original sound precede up to sixteen attached tracks. */
export const STUDIO_MEDIA_TRACK_LIMIT = 18;
export const STUDIO_TRACK_TEXT_LIMIT = 512;
export function isStudioTextCueText(text: unknown): text is string {
  return (
    typeof text === 'string' &&
    text.length <= STUDIO_TRACK_TEXT_LIMIT &&
    text.trim().length > 0 &&
    !/(?![\t\n])[\p{Cc}\p{Cs}]/u.test(text)
  );
}

export function isStudioCuePointName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= STUDIO_CUE_NAME_LIMIT &&
    value === value.trim() &&
    !/[\p{Cc}\p{Cs}]/u.test(value)
  );
}

/** Director spellings apply to handler headers and endings, never to method names. */
export const studioHandlerAliases = [
  { alias: 'startMovie', event: 'movieStarted' },
  { alias: 'exitFrame', event: 'frameExited' },
] as const;

export function studioEventForAlias(name?: string) {
  const key = name?.toLowerCase();
  return studioHandlerAliases.find(({ alias }) => alias.toLowerCase() === key)?.event;
}

export function studioAliasForEvent(kind?: string) {
  return studioHandlerAliases.find(({ event }) => event === kind)?.alias;
}
export const studioMessageReaders = {
  argumentType: 'text',
  numberArgument: 'number',
  decimalArgument: 'decimal',
  textArgument: 'text',
  booleanArgument: 'boolean',
} as const;
/** Classic key handlers inherit their event tier from the script's attachment. */
export function studioClassicKeyPhase(name?: string): 'down' | 'up' | undefined {
  switch (name?.toLowerCase()) {
    case 'keydown':
      return 'down';
    case 'keyup':
      return 'up';
  }
}

export function studioScopedKeyEvent(scope?: BehaviorStudioScope) {
  switch (scope) {
    case 'movie':
      return 'movieKey';
    case 'frame':
      return 'frameKey';
    case 'cast':
      return 'castKey';
    default:
      return 'spriteKey';
  }
}

export const studioKeyboardProperties = {
  shiftDown: 'boolean',
  controlDown: 'boolean',
  optionDown: 'boolean',
  commandDown: 'boolean',
  key: 'text',
  keyPressed: 'text',
  keyCode: 'number',
} as const;
export const studioKeyPressedSignatures = [
  { args: ['text'], result: 'boolean' },
  { args: ['number'], result: 'boolean' },
  { args: [], result: 'text' },
] as const;
export const studioKeyboardReaders = {
  keyPressed: studioKeyPressedSignatures[0],
  lastKey: { args: [], result: 'text' },
  lastKeyCode: { args: [], result: 'text' },
} as const;
export const studioFieldLayoutReaders = {
  lineCount: { args: ['text'], result: 'number' },
  lineHeight: { args: ['text', 'number'], result: 'number' },
  pageHeight: { args: ['text'], result: 'number' },
  linePosToLocV: { args: ['text', 'number'], result: 'number' },
  locVToLinePos: { args: ['text', 'number'], result: 'number' },
} as const;
const textPointIndex = { args: ['text', 'point'], result: 'number' } as const;
export const studioTextPointReaders = {
  charPosToLoc: { args: ['text', 'number'], result: 'point' },
  locToCharPos: textPointIndex,
  pointToChar: textPointIndex,
  pointToWord: textPointIndex,
  pointToLine: textPointIndex,
  pointToParagraph: textPointIndex,
  pointToItem: textPointIndex,
  pointInHyperlink: { args: ['text', 'point'], result: 'boolean' },
  pointToLink: { args: ['text', 'point'], result: 'text' },
} as const;
export const studioFieldReaders = {
  ...studioTextPointReaders,
  ...studioFieldLayoutReaders,
  fieldText: { args: ['text'], result: 'text' },
  fieldHTML: { args: ['text'], result: 'text' },
  fieldRTF: { args: ['text'], result: 'text' },
  scrollTop: { args: ['text'], result: 'number' },
  fieldEditable: { args: ['text'], result: 'boolean' },
  selectedText: { args: ['text'], result: 'text' },
  selectionStyle: { args: ['text', 'text'], result: 'text' },
  fieldStart: { args: ['text'], result: 'number' },
  fieldEnd: { args: ['text'], result: 'number' },
  fieldFocus: { args: [], result: 'text' },
} as const;
export const studioTimerReaders = {
  timerCount: { args: [], result: 'number' },
  timerName: { args: ['number'], result: 'text' },
  timerActive: { args: ['text'], result: 'boolean' },
  timerPersistent: { args: ['text'], result: 'boolean' },
  timerRepeating: { args: ['text'], result: 'boolean' },
  timerPeriodMs: { args: ['text'], result: 'number' },
  timerDueTick: { args: ['text'], result: 'number' },
  timerRemainingMs: { args: ['text'], result: 'number' },
  timerIteration: { args: ['text'], result: 'number' },
  timerTarget: { args: ['text'], result: 'text' },
  timerTargetKind: { args: ['text'], result: 'text' },
  timerBindingId: { args: ['text'], result: 'text' },
  timerHandler: { args: ['text'], result: 'text' },
} as const;
// Cast lists accept a one-based start position for projects with more cues than
// fit in one VNS list. Playback targets are a sound channel or a video sprite ID.
const cueListArgs = [['text'], ['text', 'number']] as const;
export const studioMediaReaders = {
  cuePointNames: { args: cueListArgs, result: 'list of text' },
  cuePointTimes: { args: cueListArgs, result: 'list of number' },
  cuePointCount: { args: [['text']], result: 'number' },
  mostRecentCuePoint: { args: [['number'], ['text']], result: 'number' },
  isPastCuePoint: {
    args: [
      ['number', 'number'],
      ['number', 'text'],
      ['text', 'number'],
      ['text', 'text'],
    ],
    result: 'number',
  },
} as const;

export function isStudioCastCueReader(name: string) {
  return name === 'cuePointNames' || name === 'cuePointTimes' || name === 'cuePointCount';
}

export const studioInputReaders = {
  mouseDown: { args: [], result: 'boolean' },
  mouseUp: { args: [], result: 'boolean' },
  mouseButton: { args: [], result: 'text' },
  mouseInside: { args: [], result: 'boolean' },
  mouseH: { args: [], result: 'number' },
  mouseV: { args: [], result: 'number' },
  mouseLoc: { args: [], result: 'point' },
  mouseSprite: { args: [], result: 'text' },
  mouseMember: { args: [], result: 'text' },
  mouseChar: { args: [], result: 'number' },
  mouseWord: { args: [], result: 'number' },
  mouseLine: { args: [], result: 'number' },
  clickOn: { args: [], result: 'text' },
  clickMember: { args: [], result: 'text' },
  clickLoc: { args: [], result: 'point' },
  lastClickTicks: { args: [], result: 'number' },
  lastRollTicks: { args: [], result: 'number' },
  lastKeyTicks: { args: [], result: 'number' },
  lastEventTicks: { args: [], result: 'number' },
} as const;
export const studioBooleanConstants = { TRUE: true, FALSE: false } as const;
export const studioVariableCommands = ['showGlobals', 'showLocals'] as const;
export const studioTextConstants = {
  QUOTE: '"',
  SPACE: ' ',
  EMPTY: '',
  TAB: '\t',
  RETURN: '\n',
} as const;
/** Trace is movie state. The file name only labels in-memory rows until a user saves them. */
export const studioTraceProperties = {
  trace: 'boolean',
  traceLoad: 'number',
  traceLogFile: 'text',
} as const;
export interface StudioTraceSettings {
  trace: boolean;
  traceLoad: 0 | 1 | 2;
  traceLogFile: string;
}
export const STUDIO_DEFAULT_TRACE_SETTINGS: StudioTraceSettings = Object.freeze({
  trace: false,
  traceLoad: 0,
  traceLogFile: '',
});

export function isStudioTraceSettings(value: unknown): value is StudioTraceSettings {
  if (
    !value ||
    typeof value !== 'object' ||
    ![null, Object.prototype].includes(Object.getPrototypeOf(value)) ||
    Reflect.ownKeys(value).length !== 3 ||
    !Object.keys(studioTraceProperties).every((key) => {
      const d = Object.getOwnPropertyDescriptor(value, key);
      return d?.enumerable && 'value' in d;
    })
  )
    return false;
  const settings = value as Partial<StudioTraceSettings>;
  return (
    typeof settings.trace === 'boolean' &&
    (settings.traceLoad === 0 || settings.traceLoad === 1 || settings.traceLoad === 2) &&
    typeof settings.traceLogFile === 'string' &&
    settings.traceLogFile.length <= 128 &&
    !/[\u0000-\u001f]/u.test(settings.traceLogFile)
  );
}

export const studioMathProperties = { randomSeed: 'number', floatPrecision: 'number' } as const;
export const STUDIO_DEFAULT_FLOAT_PRECISION = 4;
export const STUDIO_MAX_FLOAT_PRECISION = 15;
export const studioTextChunks = ['char', 'word', 'item', 'line'] as const;
export const studioPropertyReaders = [
  'getProp',
  'getaProp',
  'getAProp',
  'getPropAt',
  'findPos',
] as const;
export const studioPropertyCommands = [
  'setProp',
  'setaProp',
  'setAProp',
  'addProp',
  'deleteProp',
] as const;
export const studioListReaders = [
  'count',
  'getAt',
  'getLast',
  'getPos',
  'getOne',
  'findPosNear',
  'duplicate',
  'min',
  'max',
] as const;

export const studioNumericSuffixes = [
  'abs',
  'atan',
  'cos',
  'exp',
  'float',
  'floatP',
  'integer',
  'integerP',
  'log',
  'sin',
  'sqrt',
  'string',
  'tan',
] as const;
export const studioClockProperties = {
  frame: 'number',
  ticks: 'number',
  milliseconds: 'number',
  timer: 'number',
  time: 'text',
  date: 'text',
  systemDate: 'date',
} as const;
export const studioDateParts = ['year', 'month', 'day', 'seconds'] as const;
export const studioClockModifiers = {
  short: 'short',
  long: 'long',
  abbreviated: 'abbreviated',
  abbrev: 'abbreviated',
  abbr: 'abbreviated',
} as const;
export const studioStateReaders = {
  frameTempo: { args: [], result: 'decimal' },
  editShortCutsEnabled: { args: [], result: 'boolean' },
  itemDelimiter: { args: [], result: 'text' },
  mouseItem: { args: [], result: 'number' },
  ...studioInputReaders,
  ...studioKeyboardReaders,
  ...studioFieldReaders,
  ...studioTimerReaders,
} as const;
export const studioBitmapReaders = {
  getPixel: { args: ['text', 'number', 'number'], result: 'text' },
} as const;
const vectorPointReader = { args: ['text', 'number', 'number'], result: 'point' } as const;
export const studioVectorReaders = {
  vectorPathCount: { args: ['text'], result: 'number' },
  vectorPointCount: { args: ['text', 'number'], result: 'number' },
  vectorClosed: { args: ['text', 'number'], result: 'boolean' },
  vectorPoint: vectorPointReader,
  vectorInHandle: vectorPointReader,
  vectorOutHandle: vectorPointReader,
} as const;
const spriteNumber = { args: ['text'], result: 'number' } as const;
const spriteAngle = { args: ['text'], result: 'decimal' } as const;
export const studioPanoramaReaders = {
  pan: spriteAngle,
  tilt: spriteAngle,
  fieldOfView: spriteAngle,
  panoramaNode: spriteNumber,
  ptToHotSpotID: { args: ['text', 'point'], result: 'number' },
  getHotSpotRect: { args: ['text', 'number'], result: 'rect' },
} as const;
const indexedSpriteNumber = { args: ['text', 'number'], result: 'number' } as const;
const indexedSpriteText = { args: ['text', 'number'], result: 'text' } as const;
export const studioMediaTrackReaders = {
  trackCount: spriteNumber,
  trackEnabled: { args: ['text', 'number'], result: 'boolean' },
  trackType: indexedSpriteText,
  trackText: indexedSpriteText,
  trackStartTime: indexedSpriteNumber,
  trackStopTime: indexedSpriteNumber,
} as const;
const spriteHit = { args: ['text', 'text'], result: 'boolean' } as const;
const spriteHitReaders = { intersects: spriteHit, within: spriteHit } as const;
export function isStudioSpriteHitReader(name: string): name is keyof typeof spriteHitReaders {
  return Object.hasOwn(spriteHitReaders, name);
}
/** Each sprite argument takes a saved sprite binding or event.spriteId. */
export const studioGeometryReaders = {
  spriteChannel: spriteNumber,
  spriteX: spriteNumber,
  spriteY: spriteNumber,
  spriteLeft: spriteNumber,
  spriteRight: spriteNumber,
  spriteTop: spriteNumber,
  spriteBottom: spriteNumber,
  spriteLoc: { args: ['text'], result: 'point' },
  spriteRect: { args: ['text'], result: 'rect' },
  ...spriteHitReaders,
  constrainH: indexedSpriteNumber,
  constrainV: indexedSpriteNumber,
  moveableSprite: { args: ['text'], result: 'boolean' },
  spriteConstraint: { args: ['text'], result: 'text' },
} as const;
export const BEHAVIOR_BINDING_LIMIT = 500;
export const STUDIO_CONTINUATION_LOCAL_BYTES = 64 * 1024;
/** Observations from one evaluation. Text limits count UTF-16 code units. */
export const STUDIO_OUTPUT_LIMITS = { entries: 32, entryLength: 1024, totalLength: 4096 } as const;
export const STUDIO_FUNCTION_LIMITS = {
  imports: 16,
  expressionDepth: 16,
  callDepth: 8,
  callsPerHandler: 32,
  arguments: 16,
} as const;

export const BEHAVIOR_LIMITS = {
  globals: 16,
  studioTimers: 128,
  studioTimerFirings: 10_000,
  studioTimerPeriodMs: 86_400_000,
  studioPointerCoordinate: 1_000_000,
  studioHeldKeys: 32,
  spriteMessageTargets: 16,
  spriteMessageArguments: 16,
  spriteMessageListeners: BEHAVIOR_BINDING_LIMIT,
  spriteHitPairs: 32,
  sourceLength: 16_384,
  lines: 256,
  parameters: 16,
  parameterNameLength: 200,
  nestingDepth: 8,
  instructionsPerHandler: 128,
  actionsPerHandler: 32,
  messageLength: 80,
  messageDepth: 16,
  messagesPerTime: 128,
  messagesPerRun: 4096,
} as const;

/** Use the same LF text and UTF-16 offsets in saved fields, live edits and VNS. */
export function isStudioFieldText(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= BEHAVIOR_LIMITS.sourceLength &&
    !/[\r\uD800-\uDFFF]/u.test(value)
  );
}

export function isStudioItemDelimiter(value: unknown): value is string {
  return typeof value === 'string' && (value === '\t' || /^[^\p{Cc}\p{Cs}]$/u.test(value));
}

const contexts = ['editor', 'simulation'] as const;
const parameterTypes = ['text', 'number', 'boolean', 'node', 'resource'] as const;
const comparisons = ['==', '!=', '<', '<=', '>', '>='] as const;

export const studioBehaviorScopes = ['sprite', 'frame', 'movie', 'scene', 'cast'] as const;
export type BehaviorStudioScope = (typeof studioBehaviorScopes)[number];
export function isStudioBehaviorScope(value: unknown): value is BehaviorStudioScope {
  return studioBehaviorScopes.some((scope) => scope === value);
}
const studioContexts = studioBehaviorScopes.map((scope) => `studio-${scope}` as const);
export type BehaviorContext = (typeof contexts)[number] | (typeof studioContexts)[number];
export type BehaviorParameterType = (typeof parameterTypes)[number] | 'decimal';
const studioComparisons = [...comparisons, 'contains', 'starts'] as const;
export type BehaviorComparison = (typeof studioComparisons)[number];
type OriginalBehaviorEvent = 'connectionAdded' | 'queueChanged' | 'message';
export type BehaviorEventKind = OriginalBehaviorEvent | 'run';
const positionEvents = [
  'framePrepared',
  'frameEntered',
  'frameExited',
  'moviePrepared',
  'movieStarted',
  'movieStopped',
  'scenePrepared',
  'sceneEntered',
  'sceneExited',
] as const;
export type StudioPositionEventKind = (typeof positionEvents)[number];
export function isStudioPositionEvent(
  kind: BehaviorStudioEventKind,
): kind is StudioPositionEventKind {
  return positionEvents.some((event) => event === kind);
}
export const studioTimeoutActivities = ['both', 'keyboard', 'pointer', 'none'] as const;
export const studioTimeoutProperties = {
  timeoutLength: 'number',
  timeoutLapsed: 'number',
  timeoutMouse: 'boolean',
  timeoutKeyDown: 'boolean',
  timeoutPlay: 'boolean',
  timeoutScript: 'text',
  pauseState: 'boolean',
} as const;
export const studioPrimarySlots = [
  'mouseDownScript',
  'mouseUpScript',
  'keyDownScript',
  'keyUpScript',
] as const;
// These commands share the "set name to value" spelling with local assignments.
export const studioSetTargets: ReadonlySet<string> = new Set([
  ...studioPrimarySlots,
  'fieldFocus',
  'editShortCutsEnabled',
  'itemDelimiter',
  'timeout',
]);
export type StudioPrimarySlot = (typeof studioPrimarySlots)[number];
export type StudioPrimaryScripts = Record<StudioPrimarySlot, string>;
export const defaultPrimaryScripts = {
  mouseDownScript: 'primaryPointer',
  mouseUpScript: 'primaryPointer',
  keyDownScript: 'primaryKey',
  keyUpScript: 'primaryKey',
} as const satisfies StudioPrimaryScripts;

export const studioPointerPhases = [
  'down',
  'up',
  'upOutside',
  'enter',
  'leave',
  'move',
  'drag',
  'cancel',
  'doubleClick',
  'within',
] as const;
export type StudioPointerPhase = (typeof studioPointerPhases)[number];
export const studioPointerTypes = ['mouse', 'pen', 'touch'] as const;
export const studioPointerButtons = ['primary', 'middle', 'secondary', 'none'] as const;
export const studioPointerEvents = [
  'primaryPointer',
  'spritePointer',
  'castPointer',
  'framePointer',
  'moviePointer',
] as const;
export type StudioPointerEventKind = (typeof studioPointerEvents)[number];
export function isStudioPointerEvent(kind: string | undefined): kind is StudioPointerEventKind {
  return studioPointerEvents.some((event) => event === kind);
}
const focusedKeyPhases = ['down', 'up'] as const;
export const studioKeyPhases = [...focusedKeyPhases, 'cancel'] as const;

export function studioKeyPhasesFor(kind: StudioKeyEventKind) {
  return kind === 'spriteKey' || kind === 'castKey' ? focusedKeyPhases : studioKeyPhases;
}
export const studioKeyEvents = [
  'primaryKey',
  'spriteKey',
  'castKey',
  'frameKey',
  'movieKey',
] as const;
export type StudioKeyEventKind = (typeof studioKeyEvents)[number];
export function isStudioKeyEvent(kind: string | undefined): kind is StudioKeyEventKind {
  return studioKeyEvents.some((event) => event === kind);
}
const messageEvents = ['spriteMessage', 'castMessage', 'frameMessage', 'movieMessage'] as const;
export type StudioMessageEventKind = (typeof messageEvents)[number];
export function isStudioMessageEvent(kind: string | undefined): kind is StudioMessageEventKind {
  return messageEvents.some((event) => event === kind);
}
export const studioCueEvents = [
  'spriteCuePassed',
  'castCuePassed',
  'frameCuePassed',
  'cuePassed',
] as const;
export const studioMediaEndEvents = [
  'spriteMediaEnded',
  'castMediaEnded',
  'frameMediaEnded',
  'mediaEnded',
] as const;
export const studioMediaEvents = [...studioCueEvents, ...studioMediaEndEvents] as const;
export type StudioCueEventKind = (typeof studioCueEvents)[number];
export type StudioMediaEventKind = (typeof studioMediaEvents)[number];
export function isStudioCueEvent(kind: string | undefined): kind is StudioCueEventKind {
  return studioCueEvents.some((event) => event === kind);
}
export function isStudioMediaEvent(kind: string | undefined): kind is StudioMediaEventKind {
  return studioMediaEvents.some((event) => event === kind);
}

const moviePanoramaEvents = [
  'hotspotEnter',
  'hotspotExit',
  'hotspotClick',
  'nodeEnter',
  'nodeExit',
] as const;
const spritePanoramaEvents = [
  'spriteHotspotEnter',
  'spriteHotspotExit',
  'spriteHotspotClick',
  'spriteNodeEnter',
  'spriteNodeExit',
] as const;
export const studioPanoramaEvents = [...moviePanoramaEvents, ...spritePanoramaEvents] as const;
export type StudioPanoramaEventKind = (typeof studioPanoramaEvents)[number];
export function isStudioPanoramaEvent(kind: string | undefined): kind is StudioPanoramaEventKind {
  return studioPanoramaEvents.some((event) => event === kind);
}
export type BehaviorStudioEventKind =
  | StudioPanoramaEventKind
  | 'spriteEntered'
  | 'spriteExited'
  | 'spriteActivated'
  | StudioMessageEventKind
  | StudioMediaEventKind
  | StudioPointerEventKind
  | StudioKeyEventKind
  | 'timer'
  | 'spriteTimer'
  | 'timeOut'
  | 'spriteContact'
  | 'spriteContactBegin'
  | 'spriteContactImpact'
  | 'spriteContactEnd'
  | 'spriteStep'
  | StudioPositionEventKind;
export type BehaviorLanguageEventKind = BehaviorEventKind | BehaviorStudioEventKind;
export type BehaviorActionKind =
  | 'rename'
  | 'setStatus'
  | 'send'
  | 'spriteSend'
  | 'startTimer'
  | 'cancelTimer'
  | 'setTimerPeriod'
  | 'setTimerHandler'
  | 'setPrimaryScript'
  | 'flushInputEvents'
  | 'setTimeout'
  | 'cancelTimeout'
  | 'openReserve'
  | 'setDiagram'
  | 'createNode'
  | 'createScene'
  | 'placeNode'
  | 'keyframePosition'
  | 'connectNodes'
  | 'drawLine'
  | 'drawRectangle'
  | 'drawStageRectangle'
  | 'drawStageEllipse'
  | 'drawStageLine'
  | 'eraseDrawing'
  | 'createBitmap'
  | 'drawBitmapRectangle'
  | 'drawBitmapEllipse'
  | 'fillBitmapRectangle'
  | 'fillBitmapEllipse'
  | 'setPixel'
  | 'copyPixels'
  | 'placeBitmap'
  | keyof typeof vectorActions
  | 'placeSprite'
  | 'removeSprite'
  | 'setSpriteAngle'
  | 'setSpriteVisible'
  | 'setSpriteLayer'
  | 'setSpriteText'
  | 'puppetSprite'
  | 'setSpritePuppet'
  | 'setSpriteMoveable'
  | 'setChannelMoveable'
  | 'exportVideo'
  | 'setSpriteOpacity'
  | 'setSpritePosition'
  | 'setSpriteLoc'
  | 'setSpriteRect'
  | 'setSpriteX'
  | 'setSpriteY'
  | 'setSpriteConstraint'
  | 'clearSpriteConstraint'
  | 'setSpriteColor'
  | 'scrollByLine'
  | 'scrollByPage'
  | 'setScrollTop'
  | 'setFieldFocus'
  | 'setEditShortCutsEnabled'
  | 'setRandomSeed'
  | 'setFloatPrecision'
  | 'resetElapsedTimer'
  | 'setItemDelimiter'
  | keyof typeof studioMouseSelections
  | 'setSpriteEditable'
  | 'setMemberEditable'
  | 'setFieldText'
  | 'setFieldHTML'
  | 'setFieldRTF'
  | 'setFieldSelection'
  | 'setSelectedText'
  | 'highlightSprite'
  | 'applyImpulse'
  | 'applyForce'
  | 'setBodyVelocity'
  | 'addBody'
  | 'removeBody'
  | 'setExploreControl'
  | 'signalScore'
  | 'puppetTempo'
  | 'holdScore'
  | 'playScore'
  | 'stepScoreForward'
  | 'stepScoreBackward'
  | 'setMovieRate'
  | 'setDirectToStage'
  | 'setSpriteDirectToStage'
  | 'setChannelDirectToStage'
  | 'setTrackEnabled'
  | 'pauseChannelGif'
  | 'resumeChannelGif'
  | 'rewindChannelGif'
  | 'setChannelGifFrame'
  | 'pauseGif'
  | 'resumeGif'
  | 'rewindGif'
  | 'setGifFrame'
  | 'setPan'
  | 'setTilt'
  | 'setFieldOfView'
  | 'setPanoramaNode'
  | 'enableHotspot'
  | 'cancelNavigation'
  | 'setMovieTime'
  | 'setMovieStartTime'
  | 'setMovieStopTime'
  | 'playSound'
  | 'queueSound'
  | 'pauseSound'
  | 'resumeSound'
  | 'stopSound'
  | 'setSoundVolume'
  | 'setSoundPan'
  | 'fadeInSound'
  | 'fadeOutSound'
  | 'fadeSoundTo'
  | 'setSoundLoop'
  | 'setSoundMute'
  | 'gotoScoreMarker'
  | 'gotoScoreFrame'
  | 'loopScoreMarker'
  | 'playScoreMarker'
  | 'playDone';

export const behaviorDiagramSettings = {
  grid: { key: 'grid', type: 'boolean', default: true },
  snap: { key: 'snap', type: 'boolean', default: false },
  rulers: { key: 'showRulers', type: 'boolean', default: true },
} as const;

interface EventContract {
  readonly context: BehaviorContext;
  readonly syntax: string;
  readonly fields: Readonly<Record<string, BehaviorParameterType>>;
}

interface ActionContract<Kind extends BehaviorActionKind, Event extends BehaviorLanguageEventKind> {
  readonly syntax: string;
  readonly events: readonly Event[];
  readonly arguments: [Kind] extends [keyof typeof vectorActions]
    ? (typeof vectorActions)[Kind]['arguments']
    : Readonly<
        Record<
          ActionArguments[Kind & keyof ActionArguments],
          Kind extends 'setSpriteLoc'
            ? 'point'
            : Kind extends 'setSpriteRect'
              ? 'rect'
              : BehaviorParameterType
        >
      >;
  readonly optionalArguments?: Readonly<Record<string, BehaviorParameterType>>;
  readonly decimalArguments?: readonly string[];
  readonly result?: { readonly name: string; readonly type: BehaviorParameterType };
  readonly unavailable: string;
}

interface ActionArguments {
  rename: 'target' | 'title';
  setStatus: 'target' | 'status';
  send: 'message' | 'target';
  spriteSend: 'message' | 'target';
  startTimer: 'name' | 'periodMs';
  cancelTimer: 'name';
  setTimerPeriod: 'name' | 'periodMs';
  setTimerHandler: 'name' | 'handler';
  setPrimaryScript: 'slot' | 'handler';
  flushInputEvents: never;
  setTimeout: 'periodMs';
  cancelTimeout: never;
  openReserve: 'staffing';
  setDiagram: 'setting' | 'enabled';
  createNode: 'type' | 'title' | 'x' | 'y';
  createScene: 'name' | 'frameCount';
  placeNode: 'target' | 'sceneName' | 'firstFrame' | 'durationFrames' | 'x' | 'y' | 'name';
  keyframePosition: 'name' | 'frame' | 'x' | 'y';
  connectNodes: 'source' | 'target';
  drawLine: 'x1' | 'y1' | 'x2' | 'y2' | 'ink' | 'thickness';
  drawRectangle: ActionArguments['drawLine'];
  drawStageRectangle: 'name' | 'x' | 'y' | 'width' | 'height' | 'color';
  drawStageEllipse: ActionArguments['drawStageRectangle'];
  drawStageLine: 'name' | 'x' | 'y' | 'x2' | 'y2' | 'width' | 'color';
  eraseDrawing: 'name';
  createBitmap: 'bitmapName' | 'width' | 'height';
  drawBitmapRectangle: ActionArguments['createBitmap'] | 'x' | 'y' | 'color';
  drawBitmapEllipse: ActionArguments['drawBitmapRectangle'];
  fillBitmapRectangle: ActionArguments['drawBitmapRectangle'];
  fillBitmapEllipse: ActionArguments['drawBitmapRectangle'];
  setPixel: 'bitmapName' | 'x' | 'y' | 'color';
  copyPixels: 'sourceName' | 'bitmapName' | 'x' | 'y';
  placeBitmap: 'channel' | 'bitmapName' | 'x' | 'y' | 'width' | 'height';
  placeSprite: 'channel' | 'memberName' | 'x' | 'y' | 'width' | 'height';
  removeSprite: 'channel';
  setSpriteAngle: 'channel' | 'angle';
  setSpriteVisible: 'channel' | 'visible';
  setSpriteLayer: 'channel' | 'layer';
  setSpriteText: 'channel' | 'text';
  puppetSprite: 'scoreChannel' | 'enabled';
  setSpritePuppet: 'enabled';
  setSpriteMoveable: 'enabled';
  setChannelMoveable: 'scoreChannel' | 'enabled';
  exportVideo: 'source';
  setSpriteOpacity: 'percent';
  setSpritePosition: 'x' | 'y';
  setSpriteLoc: 'p';
  setSpriteRect: 'area';
  setSpriteX: 'x';
  setSpriteY: 'y';
  setSpriteConstraint: 'track';
  clearSpriteConstraint: never;
  setSpriteColor: 'color';
  scrollByLine: 'target' | 'amount';
  scrollByPage: ActionArguments['scrollByLine'];
  setScrollTop: ActionArguments['scrollByLine'];
  setFieldFocus: 'target';
  setEditShortCutsEnabled: 'enabled';
  setRandomSeed: 'seed';
  setFloatPrecision: 'precision';
  resetElapsedTimer: never;
  setItemDelimiter: 'delimiter';
  setSpriteEditable: 'enabled';
  setMemberEditable: 'enabled';
  setFieldText: 'text';
  setFieldHTML: 'text';
  setFieldRTF: 'text';
  setFieldSelection: 'start' | 'end';
  setSelectedText: 'text';
  highlightSprite: 'color' | 'duration';
  applyImpulse: 'x' | 'y' | 'bodyId';
  applyForce: ActionArguments['applyImpulse'];
  setBodyVelocity: ActionArguments['applyImpulse'];
  addBody: 'bodyId';
  removeBody: 'bodyId';
  setExploreControl: 'controlId';
  signalScore: 'name';
  puppetTempo: 'fps';
  setMovieRate: 'target' | 'rate';
  setDirectToStage: 'memberName' | 'enabled';
  setSpriteDirectToStage: 'target' | 'enabled';
  setChannelDirectToStage: 'channel' | 'enabled';
  setTrackEnabled: 'target' | 'track' | 'enabled';
  pauseChannelGif: 'channel';
  resumeChannelGif: 'channel';
  rewindChannelGif: 'channel';
  setChannelGifFrame: 'channel' | 'frame';
  pauseGif: 'target';
  resumeGif: 'target';
  rewindGif: 'target';
  setGifFrame: 'target' | 'frame';
  setPan: 'target' | 'value';
  setTilt: ActionArguments['setPan'];
  setFieldOfView: ActionArguments['setPan'];
  setPanoramaNode: ActionArguments['setPan'];
  enableHotspot: 'target' | 'hotspotId' | 'enabled';
  setMovieTime: 'target' | 'time';
  setMovieStartTime: ActionArguments['setMovieTime'];
  setMovieStopTime: ActionArguments['setMovieTime'];
  playSound: 'channel' | 'memberName';
  queueSound: 'channel' | 'memberName';
  pauseSound: 'channel';
  resumeSound: 'channel';
  stopSound: 'channel';
  setSoundVolume: 'channel' | 'volume';
  setSoundPan: 'channel' | 'pan';
  fadeInSound: 'channel';
  fadeOutSound: 'channel';
  fadeSoundTo: 'channel' | 'volume';
  setSoundLoop: 'channel' | 'enabled';
  setSoundMute: 'channel' | 'enabled';
  gotoScoreMarker: 'target';
  gotoScoreFrame: 'destination';
  playScoreMarker: 'target';
}

type ActionContracts<Event extends BehaviorLanguageEventKind> = {
  readonly [Kind in BehaviorActionKind]?: ActionContract<Kind, Event>;
};

type BehaviorLimits = { readonly [Key in keyof typeof BEHAVIOR_LIMITS]: number };

export interface BehaviorLanguageContract<
  RequiredEvent extends BehaviorLanguageEventKind = OriginalBehaviorEvent,
  ActionEvent extends BehaviorLanguageEventKind = BehaviorEventKind,
> {
  readonly version: number;
  readonly contexts: readonly BehaviorContext[];
  readonly parameterTypes: readonly BehaviorParameterType[];
  readonly keywords: ReadonlySet<string>;
  readonly comparisons: readonly BehaviorComparison[];
  /** Highest precedence first. Every level is evaluated from left to right. */
  readonly precedence: readonly (readonly string[])[];
  readonly events: Readonly<
    Record<RequiredEvent, EventContract> & Partial<Record<BehaviorLanguageEventKind, EventContract>>
  >;
  readonly actions: ActionContracts<ActionEvent>;
  readonly limits: BehaviorLimits;
  readonly properties?: {
    readonly context: BehaviorContext;
    readonly additionalContexts?: readonly BehaviorContext[];
    readonly types: readonly ('text' | 'number' | 'boolean' | 'decimal')[];
    readonly limit: number;
  };
  readonly repeatCount?: number;
  readonly delayedSendSeconds?: number;
  readonly delayedSpriteSendTicks?: number;
  readonly studioOpacityPercent?: number;
  readonly diagramSettings?: typeof behaviorDiagramSettings;
}

const previewContract = {
  version: BEHAVIOR_PREVIEW_VERSION,
  contexts,
  parameterTypes,
  keywords: new Set([
    'parameter',
    'as',
    'on',
    'end',
    'if',
    'then',
    'and',
    'rename',
    'to',
    'send',
    'open',
    'reserve',
    'slot',
    'using',
    'true',
    'false',
    'event',
    'queue',
  ]),
  comparisons,
  precedence: [comparisons, ['and']],
  events: {
    connectionAdded: {
      context: 'editor',
      syntax: 'on connectionAdded',
      fields: { 'event.edgeId': 'text', 'event.source': 'node', 'event.target': 'node' },
    },
    queueChanged: {
      context: 'simulation',
      syntax: 'on queueChanged',
      fields: { 'queue.previousLength': 'number', 'queue.length': 'number' },
    },
    message: {
      context: 'simulation',
      syntax: 'on "message name"',
      fields: { 'event.source': 'node', 'event.target': 'node' },
    },
  },
  actions: {
    rename: {
      syntax: 'rename target to title',
      events: ['connectionAdded'],
      arguments: { target: 'node', title: 'text' },
      unavailable: 'Rename is only available in connectionAdded.',
    },
    send: {
      syntax: 'send "message name" to node target',
      events: ['queueChanged', 'message'],
      arguments: { message: 'text', target: 'node' },
      unavailable: 'Send is only available during simulation.',
    },
    openReserve: {
      syntax: 'open reserve slot using resource staffing',
      events: ['queueChanged', 'message'],
      arguments: { staffing: 'resource' },
      unavailable: 'Reserve slots are only available during simulation.',
    },
  },
  limits: BEHAVIOR_LIMITS,
} satisfies BehaviorLanguageContract;

const developmentContract: BehaviorLanguageContract = {
  ...previewContract,
  version: BEHAVIOR_DEVELOPMENT_VERSION,
  keywords: new Set([
    ...previewContract.keywords,
    'local',
    'else',
    'set',
    'property',
    'repeat',
    'after',
  ]),
  precedence: [['+'], comparisons, ['and']],
  actions: {
    ...previewContract.actions,
    send: {
      ...previewContract.actions.send,
      syntax: 'send "message name" to node target [after seconds]',
      optionalArguments: { seconds: 'number' },
    },
    setStatus: {
      syntax: 'set status of target to status',
      events: ['connectionAdded'],
      arguments: { target: 'node', status: 'text' },
      unavailable: 'Set status is only available in connectionAdded.',
    },
  },
  properties: { context: 'simulation', types: ['text', 'number', 'boolean'], limit: 16 },
  repeatCount: 32,
  delayedSendSeconds: 86_400,
};

const workflowEvents = ['run', 'connectionAdded'] as const;
const scoreAuthoringUnavailable = 'Saving Score edits requires a manually started workflow.';
const drawingArguments = {
  x1: 'number',
  y1: 'number',
  x2: 'number',
  y2: 'number',
  ink: 'text',
  thickness: 'number',
} as const;
const workflowContract: BehaviorLanguageContract = {
  ...developmentContract,
  version: BEHAVIOR_WORKFLOW_VERSION,
  keywords: new Set([
    ...developmentContract.keywords,
    'run',
    'diagram',
    'create',
    'named',
    'at',
    'connect',
    'draw',
    'line',
    'rectangle',
    'from',
    'color',
    'width',
    'export',
    'video',
  ]),
  events: {
    ...developmentContract.events,
    run: { context: 'editor', syntax: 'on run', fields: {} },
  },
  actions: {
    ...developmentContract.actions,
    setDiagram: {
      syntax: 'set diagram setting to enabled',
      events: workflowEvents,
      arguments: { setting: 'text', enabled: 'boolean' },
      unavailable: 'Diagram settings can only be changed during an editor workflow.',
    },
    createNode: {
      syntax: 'create node type named title at x y as result',
      events: workflowEvents,
      arguments: { type: 'text', title: 'text', x: 'number', y: 'number' },
      result: { name: 'result', type: 'node' },
      unavailable: 'Nodes can only be created during an editor workflow.',
    },
    createScene: {
      syntax: 'create scene name frames frameCount',
      events: ['run'],
      arguments: { name: 'text', frameCount: 'number' },
      unavailable: scoreAuthoringUnavailable,
    },
    placeNode: {
      syntax:
        'place node target in scene sceneName from firstFrame for durationFrames frames at x y as name',
      events: ['run'],
      arguments: {
        target: 'node',
        sceneName: 'text',
        firstFrame: 'number',
        durationFrames: 'number',
        x: 'number',
        y: 'number',
        name: 'text',
      },
      unavailable: scoreAuthoringUnavailable,
    },
    keyframePosition: {
      syntax: 'keyframe name at frame position x y',
      events: ['run'],
      arguments: { name: 'text', frame: 'number', x: 'number', y: 'number' },
      unavailable: scoreAuthoringUnavailable,
    },
    connectNodes: {
      syntax: 'connect source to target',
      events: workflowEvents,
      arguments: { source: 'node', target: 'node' },
      unavailable: 'Connections can only be created during an editor workflow.',
    },
    drawLine: {
      syntax: 'draw line from x1 y1 to x2 y2 color ink width thickness',
      events: workflowEvents,
      arguments: drawingArguments,
      unavailable: 'Lines can only be saved during an editor workflow.',
    },
    drawRectangle: {
      syntax: 'draw rectangle from x1 y1 to x2 y2 color ink width thickness',
      events: workflowEvents,
      arguments: drawingArguments,
      unavailable: 'Rectangles can only be saved during an editor workflow.',
    },
    exportVideo: {
      syntax: 'export video from source',
      events: ['run'],
      arguments: { source: 'text' },
      unavailable: 'Video export requires a manually started workflow.',
    },
  },
  diagramSettings: behaviorDiagramSettings,
};

const scoreEventFields = {
  'event.sceneId': 'text',
  'event.frame': 'number',
  'event.tick': 'number',
  'event.arrivalOrdinal': 'number',
} as const;
const spriteEventFields = {
  ...scoreEventFields,
  'event.spriteId': 'text',
  'event.spanId': 'text',
  'event.bodyId': 'text',
} as const;
const pointerFields = {
  ...spriteEventFields,
  'event.castId': 'text',
  'event.phase': 'text',
  'event.pointerType': 'text',
  'event.button': 'text',
  'event.x': 'number',
  'event.y': 'number',
  'event.shift': 'boolean',
  'event.ctrl': 'boolean',
  'event.alt': 'boolean',
  'event.meta': 'boolean',
  'event.charIndex': 'number',
  'event.wordIndex': 'number',
  'event.lineIndex': 'number',
} as const;
const keyFields = {
  ...spriteEventFields,
  'event.castId': 'text',
  'event.phase': 'text',
  'event.key': 'text',
  'event.code': 'text',
  'event.repeat': 'boolean',
  'event.shift': 'boolean',
  'event.ctrl': 'boolean',
  'event.alt': 'boolean',
  'event.meta': 'boolean',
} as const;
const messageFields = {
  ...spriteEventFields,
  'event.message': 'text',
  'event.senderSpriteId': 'text',
  'event.senderBindingId': 'text',
  'event.payloadType': 'text',
  'event.numberValue': 'number',
  'event.decimalValue': 'decimal',
  'event.textValue': 'text',
  'event.booleanValue': 'boolean',
  'event.argumentCount': 'number',
} as const;
const forwardedFields = { ...messageFields, 'event.castId': 'text' } as const;
const panoramaFields = {
  ...spriteEventFields,
  'event.castId': 'text',
  'event.panoramaNode': 'number',
  'event.hotspotId': 'number',
  'event.targetNodeId': 'number',
  'event.pan': 'decimal',
  'event.tilt': 'decimal',
  'event.fieldOfView': 'decimal',
} as const;
function panoramaEvent(name: StudioPanoramaEventKind) {
  return {
    context: name.startsWith('sprite') ? 'studio-sprite' : 'studio-movie',
    syntax: 'on ' + name,
    fields: panoramaFields,
  } as const;
}
const mediaFields = {
  ...spriteEventFields,
  'event.castId': 'text',
  'event.mediaKind': 'text',
  'event.channel': 'number',
  'event.timeMs': 'number',
} as const;
const cueFields = {
  ...mediaFields,
  'event.cuePointNumber': 'number',
  'event.cuePointName': 'text',
} as const;
const clockFields = {
  'event.periodMs': 'number',
  'event.dueTick': 'number',
  'event.iteration': 'number',
} as const;
const timerFields = {
  ...clockFields,
  'event.timerName': 'text',
  'event.handler': 'text',
  'event.repeating': 'boolean',
  'event.persistent': 'boolean',
  'event.senderBindingId': 'text',
  'event.senderSpriteId': 'text',
} as const;
const spriteContactFields = {
  ...spriteEventFields,
  'event.colliderId': 'text',
  'event.otherBodyId': 'text',
  'event.otherColliderId': 'text',
  'event.contactId': 'text',
  'event.contactKind': 'text',
  'event.normalImpulseMilliNs': 'number',
} as const;
const studioSpriteEvents = [
  'spriteEntered',
  'spriteStep',
  'spriteExited',
  'spriteActivated',
  ...messageEvents,
  'spriteContact',
  'spriteContactBegin',
  'spriteContactImpact',
  'spriteContactEnd',
  'spriteTimer',
  'spritePointer',
  'castPointer',
  'spriteKey',
  'castKey',
  'spriteCuePassed',
  'spriteMediaEnded',
  ...spritePanoramaEvents,
] as const;
const studioEvents = [
  ...studioSpriteEvents,
  ...positionEvents,
  'timer',
  'timeOut',
  'primaryPointer',
  'framePointer',
  'moviePointer',
  'primaryKey',
  'frameKey',
  'movieKey',
  'castCuePassed',
  'frameCuePassed',
  'cuePassed',
  'castMediaEnded',
  'frameMediaEnded',
  'mediaEnded',
  ...moviePanoramaEvents,
] as const;
function selectAction<const Chunk extends string>(chunk: Chunk) {
  return {
    chunk,
    syntax: `select ${chunk}`,
    events: studioEvents,
    arguments: {},
    unavailable: 'Mouse selection is only available during a Studio event.',
  } as const;
}
export const studioMouseSelections = {
  selectMouseChar: selectAction('mouseChar'),
  selectMouseWord: selectAction('mouseWord'),
  selectMouseLine: selectAction('mouseLine'),
  selectMouseParagraph: selectAction('mouseParagraph'),
  selectMouseItem: selectAction('mouseItem'),
  selectMouseField: selectAction('mouseField'),
};
export type StudioMouseChunk =
  (typeof studioMouseSelections)[keyof typeof studioMouseSelections]['chunk'];

const timersUnavailable = 'Timers are only available during a Studio event.';
const drawingUnavailable = 'Stage drawings are only available during a Studio event.';
const placementUnavailable = 'Runtime sprites are only available during a Studio event.';
const bitmapUnavailable = 'Runtime bitmaps are only available during a Studio event.';
const bitmapSizeArguments = { bitmapName: 'text', width: 'number', height: 'number' } as const;
const bitmapBoxArguments = { ...bitmapSizeArguments, x: 'number', y: 'number' } as const;
const soundChannel = { channel: 'number' } as const;
const soundMember = { ...soundChannel, memberName: 'text' } as const;
const soundRange = { startTimeMs: 'number', endTimeMs: 'number' } as const;
const mediaTarget = { target: 'text' } as const;
const videoTime = { ...mediaTarget, time: 'number' } as const;
const soundSwitch = { ...soundChannel, enabled: 'boolean' } as const;
const soundLevel = { ...soundChannel, volume: 'number' } as const;
const fadeDuration = { duration: 'number' } as const;
function mediaAction<const A extends Record<string, BehaviorParameterType>>(
  syntax: string,
  args: A,
  decimal?: keyof A & string,
) {
  return {
    syntax,
    events: studioEvents,
    arguments: args,
    ...(decimal && { decimalArguments: [decimal] }),
    unavailable: 'Media controls require a Studio handler.',
  };
}
function vectorAction<const A extends Record<string, BehaviorParameterType | 'point'>>(
  syntax: string,
  args: A,
) {
  return {
    syntax,
    events: studioEvents,
    arguments: { vectorName: 'text', ...args },
    unavailable: 'Runtime vectors are only available during a Studio event.',
  } as const;
}
const pathIndex = { pathIndex: 'number' } as const;
const pointIndex = { index: 'number', ...pathIndex } as const;
const pointChange = { ...pointIndex, p: 'point' } as const;
const vectorSize = { width: 'number', height: 'number' } as const;
const vectorRamp = { startColor: 'text', endColor: 'text', angle: 'number' } as const;
const fillSyntax = 'set fill of vector "name" to ';
const vectorActions = {
  createVector: vectorAction('create vector "name" size width, height', vectorSize),
  copyVector: vectorAction('copy vector "source" to "destination"', { sourceName: 'text' }),
  addVectorPath: vectorAction('add path to vector "name" from p to q', { p: 'point', q: 'point' }),
  addVectorPoint: vectorAction('add point to path pathIndex of vector "name" at p', {
    ...pathIndex,
    p: 'point',
  }),
  deleteVectorPoint: vectorAction(
    'delete point index of path pathIndex of vector "name"',
    pointIndex,
  ),
  setVectorPoint: vectorAction(
    'set point index of path pathIndex of vector "name" to p',
    pointChange,
  ),
  setVectorInHandle: vectorAction(
    'set inHandle index of path pathIndex of vector "name" to p',
    pointChange,
  ),
  setVectorOutHandle: vectorAction(
    'set outHandle index of path pathIndex of vector "name" to p',
    pointChange,
  ),
  setVectorClosed: vectorAction('set closed of path pathIndex of vector "name" to enabled', {
    ...pathIndex,
    enabled: 'boolean',
  }),
  setVectorStroke: vectorAction('set stroke of vector "name" to color width thickness', {
    color: 'text',
    thickness: 'number',
  }),
  setVectorFill: vectorAction(fillSyntax + 'color', { color: 'text' }),
  clearVectorFill: vectorAction(fillSyntax + 'none', {}),
  setVectorLinearFill: vectorAction(fillSyntax + 'linear startColor, endColor, angle', vectorRamp),
  setVectorRadialFill: vectorAction(fillSyntax + 'radial startColor, endColor, angle', vectorRamp),
  placeVector: vectorAction('place sprite channel from vector "name" at x, y size width, height', {
    channel: 'number',
    x: 'number',
    y: 'number',
    ...vectorSize,
  }),
};
function bitmapShape(command: string) {
  return {
    syntax: command + ' on bitmap "name" at x, y size width, height color color',
    events: studioEvents,
    arguments: { ...bitmapBoxArguments, color: 'text' },
    unavailable: bitmapUnavailable,
  } as const;
}
const stageShapeArguments = {
  name: 'text',
  x: 'number',
  y: 'number',
  width: 'number',
  height: 'number',
  color: 'text',
} as const;
const positionUnavailable = 'Sprite position can only be changed during a sprite event.';
const constraintUnavailable = 'A sprite constraint can only be changed during a sprite event.';
const physicsArguments = { x: 'number', y: 'number', bodyId: 'text' } as const;
const decimalPhysicsVector = ['x', 'y'] as const;
const physicsUnavailable = 'Physics commands are only available during a Studio event.';
const stepEvents = [
  'spriteActivated',
  ...studioPointerEvents,
  ...studioKeyEvents,
  'frameEntered',
  'timer',
  'spriteTimer',
  'timeOut',
  ...messageEvents,
  ...studioMediaEvents,
  ...studioPanoramaEvents,
] as const;
const stepUnavailable =
  'Step the Score from a spriteActivated, pointer, key, frameEntered, timer, timeOut, message, media or panorama handler.';
const goEvents = [
  'spriteActivated',
  ...studioPointerEvents,
  ...studioKeyEvents,
  'frameExited',
  ...studioMediaEvents,
  ...studioPanoramaEvents,
] as const;
const goUnavailable =
  'Use go in a spriteActivated, Stage pointer, key, frameExited, media or panorama handler.';
const playEvents = [
  'spriteActivated',
  ...studioPointerEvents,
  'frameEntered',
  ...studioMediaEvents,
  ...studioPanoramaEvents,
] as const;
const playUnavailable =
  'Use play marker or play done in a spriteActivated, Stage pointer, frameEntered, media or panorama handler.';
const studioContract: BehaviorLanguageContract<BehaviorStudioEventKind, BehaviorStudioEventKind> = {
  version: BEHAVIOR_STUDIO_VERSION,
  contexts: studioContexts,
  parameterTypes: ['text', 'number', 'decimal', 'boolean'],
  keywords: new Set([...developmentContract.keywords, 'signal']),
  comparisons: studioComparisons,
  precedence: [
    ['*', '/', '%', 'mod'],
    ['+', '-'],
    ['&', '&&'],
    studioComparisons,
    ['not'],
    ['and', 'or'],
  ],
  events: {
    spriteEntered: {
      context: 'studio-sprite',
      syntax: 'on spriteEntered',
      fields: spriteEventFields,
    },
    spriteStep: { context: 'studio-sprite', syntax: 'on spriteStep', fields: spriteEventFields },
    spriteExited: {
      context: 'studio-sprite',
      syntax: 'on spriteExited',
      fields: spriteEventFields,
    },
    spriteActivated: {
      context: 'studio-sprite',
      syntax: 'on spriteActivated',
      fields: { ...spriteEventFields, 'event.input': 'text' },
    },
    spriteMessage: {
      context: 'studio-sprite',
      syntax: 'on spriteMessage',
      fields: messageFields,
    },
    spriteContact: {
      context: 'studio-sprite',
      syntax: 'on spriteContact',
      fields: spriteContactFields,
    },
    spriteContactBegin: {
      context: 'studio-sprite',
      syntax: 'on spriteContactBegin',
      fields: spriteContactFields,
    },
    spriteContactImpact: {
      context: 'studio-sprite',
      syntax: 'on spriteContactImpact',
      fields: spriteContactFields,
    },
    spriteContactEnd: {
      context: 'studio-sprite',
      syntax: 'on spriteContactEnd',
      fields: spriteContactFields,
    },
    framePrepared: {
      context: 'studio-frame',
      syntax: 'on framePrepared',
      fields: scoreEventFields,
    },
    frameEntered: { context: 'studio-frame', syntax: 'on frameEntered', fields: scoreEventFields },
    frameExited: { context: 'studio-frame', syntax: 'on frameExited', fields: scoreEventFields },
    moviePrepared: {
      context: 'studio-movie',
      syntax: 'on moviePrepared',
      fields: scoreEventFields,
    },
    movieStarted: { context: 'studio-movie', syntax: 'on movieStarted', fields: scoreEventFields },
    movieStopped: { context: 'studio-movie', syntax: 'on movieStopped', fields: scoreEventFields },
    scenePrepared: {
      context: 'studio-scene',
      syntax: 'on scenePrepared',
      fields: scoreEventFields,
    },
    sceneEntered: { context: 'studio-scene', syntax: 'on sceneEntered', fields: scoreEventFields },
    sceneExited: { context: 'studio-scene', syntax: 'on sceneExited', fields: scoreEventFields },
    castMessage: { context: 'studio-cast', syntax: 'on castMessage', fields: forwardedFields },
    frameMessage: { context: 'studio-frame', syntax: 'on frameMessage', fields: forwardedFields },
    movieMessage: { context: 'studio-movie', syntax: 'on movieMessage', fields: forwardedFields },
    timer: {
      context: 'studio-movie',
      syntax: 'on timer',
      fields: { ...scoreEventFields, ...timerFields },
    },
    spriteTimer: {
      context: 'studio-sprite',
      syntax: 'on spriteTimer',
      fields: { ...spriteEventFields, ...timerFields },
    },
    timeOut: {
      context: 'studio-movie',
      syntax: 'on timeOut',
      fields: {
        ...scoreEventFields,
        ...clockFields,
        'event.activity': 'text',
        'event.handler': 'text',
      },
    },
    primaryPointer: {
      context: 'studio-movie',
      syntax: 'on primaryPointer',
      fields: { ...pointerFields, 'event.handler': 'text' },
    },
    spritePointer: { context: 'studio-sprite', syntax: 'on spritePointer', fields: pointerFields },
    castPointer: { context: 'studio-cast', syntax: 'on castPointer', fields: pointerFields },
    framePointer: { context: 'studio-frame', syntax: 'on framePointer', fields: pointerFields },
    moviePointer: { context: 'studio-movie', syntax: 'on moviePointer', fields: pointerFields },
    primaryKey: {
      context: 'studio-movie',
      syntax: 'on primaryKey',
      fields: { ...keyFields, 'event.handler': 'text' },
    },
    spriteKey: { context: 'studio-sprite', syntax: 'on spriteKey', fields: keyFields },
    castKey: { context: 'studio-cast', syntax: 'on castKey', fields: keyFields },
    frameKey: { context: 'studio-frame', syntax: 'on frameKey', fields: keyFields },
    movieKey: { context: 'studio-movie', syntax: 'on movieKey', fields: keyFields },
    hotspotEnter: panoramaEvent('hotspotEnter'),
    hotspotExit: panoramaEvent('hotspotExit'),
    hotspotClick: panoramaEvent('hotspotClick'),
    nodeEnter: panoramaEvent('nodeEnter'),
    nodeExit: panoramaEvent('nodeExit'),
    spriteHotspotEnter: panoramaEvent('spriteHotspotEnter'),
    spriteHotspotExit: panoramaEvent('spriteHotspotExit'),
    spriteHotspotClick: panoramaEvent('spriteHotspotClick'),
    spriteNodeEnter: panoramaEvent('spriteNodeEnter'),
    spriteNodeExit: panoramaEvent('spriteNodeExit'),
    spriteCuePassed: { context: 'studio-sprite', syntax: 'on spriteCuePassed', fields: cueFields },
    castCuePassed: { context: 'studio-cast', syntax: 'on castCuePassed', fields: cueFields },
    frameCuePassed: { context: 'studio-frame', syntax: 'on frameCuePassed', fields: cueFields },
    cuePassed: { context: 'studio-movie', syntax: 'on cuePassed', fields: cueFields },
    spriteMediaEnded: {
      context: 'studio-sprite',
      syntax: 'on spriteMediaEnded',
      fields: mediaFields,
    },
    castMediaEnded: { context: 'studio-cast', syntax: 'on castMediaEnded', fields: mediaFields },
    frameMediaEnded: { context: 'studio-frame', syntax: 'on frameMediaEnded', fields: mediaFields },
    mediaEnded: { context: 'studio-movie', syntax: 'on mediaEnded', fields: mediaFields },
  },
  actions: {
    spriteSend: {
      syntax:
        'send "message name" to sprite target [with value, ...] [after delay ticks] [into heard]',
      events: studioEvents,
      arguments: { message: 'text', target: 'text' },
      optionalArguments: { delay: 'number' },
      unavailable: 'Sprite messages are only available during a Studio event.',
    },
    startTimer: {
      syntax:
        'start timer name every periodMs ms [to sprite target or to instance alias] [handler method] [persistent]',
      events: studioEvents,
      arguments: { name: 'text', periodMs: 'number' },
      optionalArguments: { target: 'text', alias: 'text', method: 'text' },
      unavailable: timersUnavailable,
    },
    cancelTimer: {
      syntax: 'cancel timer name',
      events: studioEvents,
      arguments: { name: 'text' },
      unavailable: timersUnavailable,
    },
    setTimerPeriod: {
      syntax: 'set period of timer name to periodMs ms',
      events: studioEvents,
      arguments: { name: 'text', periodMs: 'number' },
      unavailable: timersUnavailable,
    },
    setTimerHandler: {
      syntax: 'set handler of timer name to handler',
      events: studioEvents,
      arguments: { name: 'text', handler: 'text' },
      unavailable: timersUnavailable,
    },
    setPrimaryScript: {
      syntax: 'set slot to handler',
      events: studioEvents,
      arguments: { slot: 'text', handler: 'text' },
      unavailable: 'Primary handlers are only available during a Studio event.',
    },
    flushInputEvents: {
      syntax: 'flushInputEvents()',
      events: studioEvents,
      arguments: {},
      unavailable: 'The Stage input queue is only available during a Studio event.',
    },
    setTimeout: {
      syntax: 'set timeout to periodMs ms [using activity]',
      events: studioEvents,
      arguments: { periodMs: 'number' },
      optionalArguments: { activity: 'text' },
      unavailable: timersUnavailable,
    },
    cancelTimeout: {
      syntax: 'cancel timeout',
      events: studioEvents,
      arguments: {},
      unavailable: timersUnavailable,
    },
    drawStageRectangle: {
      syntax: 'draw rectangle name at x, y size width, height color color',
      events: studioEvents,
      arguments: stageShapeArguments,
      unavailable: drawingUnavailable,
    },
    drawStageEllipse: {
      syntax: 'draw ellipse name at x, y size width, height color color',
      events: studioEvents,
      arguments: stageShapeArguments,
      unavailable: drawingUnavailable,
    },
    drawStageLine: {
      syntax: 'draw line name from x, y to x2, y2 width width color color',
      events: studioEvents,
      arguments: {
        name: 'text',
        x: 'number',
        y: 'number',
        x2: 'number',
        y2: 'number',
        width: 'number',
        color: 'text',
      },
      unavailable: drawingUnavailable,
    },
    eraseDrawing: {
      syntax: 'erase drawing name',
      events: studioEvents,
      arguments: { name: 'text' },
      unavailable: drawingUnavailable,
    },
    createBitmap: {
      syntax: 'create bitmap "name" size width, height',
      events: studioEvents,
      arguments: bitmapSizeArguments,
      unavailable: bitmapUnavailable,
    },
    drawBitmapRectangle: bitmapShape('draw rectangle'),
    drawBitmapEllipse: bitmapShape('draw ellipse'),
    fillBitmapRectangle: bitmapShape('fill rectangle'),
    fillBitmapEllipse: bitmapShape('fill ellipse'),
    setPixel: {
      syntax: 'set pixel of bitmap "name" at x, y to color',
      events: studioEvents,
      arguments: { bitmapName: 'text', x: 'number', y: 'number', color: 'text' },
      unavailable: bitmapUnavailable,
    },
    copyPixels: {
      syntax: 'copy pixels from bitmap "source" to bitmap "destination" at x, y [mask "mask name"]',
      events: studioEvents,
      arguments: { sourceName: 'text', bitmapName: 'text', x: 'number', y: 'number' },
      optionalArguments: { maskName: 'text' },
      unavailable: bitmapUnavailable,
    },
    placeBitmap: {
      syntax: 'place sprite channel from bitmap "name" at x, y size width, height',
      events: studioEvents,
      arguments: { channel: 'number', ...bitmapBoxArguments },
      unavailable: bitmapUnavailable,
    },
    ...vectorActions,
    placeSprite: {
      syntax: 'place sprite channel from member "member name" at x, y size width, height',
      events: studioEvents,
      arguments: {
        channel: 'number',
        memberName: 'text',
        x: 'number',
        y: 'number',
        width: 'number',
        height: 'number',
      },
      unavailable: placementUnavailable,
    },
    removeSprite: {
      syntax: 'remove sprite channel',
      events: studioEvents,
      arguments: { channel: 'number' },
      unavailable: placementUnavailable,
    },
    setSpriteAngle: {
      syntax: 'set angle of sprite channel to angle',
      events: studioEvents,
      arguments: { channel: 'number', angle: 'number' },
      unavailable: placementUnavailable,
    },
    setSpriteVisible: {
      syntax: 'set visible of sprite channel to visible',
      events: studioEvents,
      arguments: { channel: 'number', visible: 'boolean' },
      unavailable: placementUnavailable,
    },
    setSpriteLayer: {
      syntax: 'set layer of sprite channel to layer',
      events: studioEvents,
      arguments: { channel: 'number', layer: 'number' },
      unavailable: placementUnavailable,
    },
    setSpriteText: {
      syntax: 'set text of sprite channel to text',
      events: studioEvents,
      arguments: { channel: 'number', text: 'text' },
      unavailable: placementUnavailable,
    },
    puppetSprite: {
      syntax: 'puppetSprite scoreChannel, enabled',
      events: studioEvents,
      arguments: { scoreChannel: 'number', enabled: 'boolean' },
      unavailable: 'Score channel control requires a Studio event.',
    },
    setSpritePuppet: {
      syntax: 'set puppet of sprite to enabled',
      events: studioSpriteEvents,
      arguments: { enabled: 'boolean' },
      unavailable: 'Controlling the event sprite requires a sprite event.',
    },
    setSpriteMoveable: {
      syntax: 'set moveableSprite of sprite to enabled',
      events: studioSpriteEvents,
      arguments: { enabled: 'boolean' },
      unavailable: 'Changing whether the event sprite can be dragged requires a sprite event.',
    },
    setChannelMoveable: {
      syntax: 'set moveableSprite of channel scoreChannel to enabled',
      events: studioEvents,
      arguments: { scoreChannel: 'number', enabled: 'boolean' },
      unavailable: 'Changing whether a Score sprite can be dragged requires a Studio event.',
    },
    setSpriteOpacity: {
      syntax: 'set opacity of sprite to percent',
      events: studioSpriteEvents,
      arguments: { percent: 'number' },
      unavailable: 'Sprite opacity can only be changed during a sprite event.',
    },
    setSpritePosition: {
      syntax: 'set position of sprite to x, y',
      events: studioSpriteEvents,
      arguments: { x: 'number', y: 'number' },
      unavailable: positionUnavailable,
    },
    setSpriteLoc: {
      syntax: 'set loc of sprite to p',
      events: studioSpriteEvents,
      arguments: { p: 'point' },
      unavailable: positionUnavailable,
    },
    setSpriteRect: {
      syntax: 'set rect of sprite to area',
      events: studioSpriteEvents,
      arguments: { area: 'rect' },
      unavailable: 'Changing a sprite rectangle requires a sprite event.',
    },
    setSpriteX: {
      syntax: 'set x of sprite to x',
      events: studioSpriteEvents,
      arguments: { x: 'number' },
      unavailable: positionUnavailable,
    },
    setSpriteY: {
      syntax: 'set y of sprite to y',
      events: studioSpriteEvents,
      arguments: { y: 'number' },
      unavailable: positionUnavailable,
    },
    setSpriteConstraint: {
      syntax: 'set constraint of sprite to track',
      events: studioSpriteEvents,
      arguments: { track: 'text' },
      unavailable: constraintUnavailable,
    },
    clearSpriteConstraint: {
      syntax: 'clear constraint of sprite',
      events: studioSpriteEvents,
      arguments: {},
      unavailable: constraintUnavailable,
    },
    setSpriteColor: {
      syntax: 'set color of sprite to color',
      events: studioSpriteEvents,
      arguments: { color: 'text' },
      unavailable: 'Sprite color can only be changed during a sprite event.',
    },
    scrollByLine: {
      syntax: 'scrollByLine target, amount',
      events: studioEvents,
      arguments: { target: 'text', amount: 'number' },
      unavailable: 'Field scrolling is only available during a Studio event.',
    },
    scrollByPage: {
      syntax: 'scrollByPage target, amount',
      events: studioEvents,
      arguments: { target: 'text', amount: 'number' },
      unavailable: 'Field scrolling is only available during a Studio event.',
    },
    setScrollTop: {
      syntax: 'set scrollTop of target to amount',
      events: studioEvents,
      arguments: { target: 'text', amount: 'number' },
      unavailable: 'Field scrolling is only available during a Studio event.',
    },
    setFieldFocus: {
      syntax: 'set fieldFocus to target',
      events: studioEvents,
      arguments: { target: 'text' },
      unavailable: 'Field focus is only available during a Studio event.',
    },
    setEditShortCutsEnabled: {
      syntax: 'set editShortCutsEnabled to enabled',
      events: studioEvents,
      arguments: { enabled: 'boolean' },
      unavailable: 'Field clipboard commands are only available during a Studio event.',
    },
    setFloatPrecision: {
      syntax: 'set the floatPrecision to precision',
      events: studioEvents,
      arguments: { precision: 'number' },
      unavailable: 'Float precision can only be set during a Studio event.',
    },
    setRandomSeed: {
      syntax: 'set the randomSeed to seed',
      events: studioEvents,
      arguments: { seed: 'number' },
      unavailable: 'The random seed can only be set in a Studio event.',
    },
    resetElapsedTimer: {
      syntax: 'startTimer',
      events: studioEvents,
      arguments: {},
      unavailable: 'The elapsed timer can only be reset during a Studio event.',
    },
    setItemDelimiter: {
      syntax: 'set itemDelimiter to delimiter',
      events: studioEvents,
      arguments: { delimiter: 'text' },
      unavailable: 'The item delimiter is only available during a Studio event.',
    },
    ...studioMouseSelections,
    setSpriteEditable: {
      syntax: 'set editable of sprite to enabled',
      events: studioSpriteEvents,
      arguments: { enabled: 'boolean' },
      unavailable: 'Sprite editability can only be changed during a sprite event.',
    },
    setMemberEditable: {
      syntax: 'set editable of member to enabled',
      events: studioSpriteEvents,
      arguments: { enabled: 'boolean' },
      unavailable: 'Cast member editability can only be changed during a sprite event.',
    },
    setFieldSelection: {
      syntax: 'set fieldSelection of sprite to start, end',
      events: studioSpriteEvents,
      arguments: { start: 'number', end: 'number' },
      unavailable: 'Field selection can only be changed during a sprite event.',
    },
    setSelectedText: {
      syntax: 'set selectedText of sprite to text',
      events: studioSpriteEvents,
      arguments: { text: 'text' },
      unavailable: 'Selected text can only be changed during a sprite event.',
    },
    setFieldText: {
      syntax: 'set fieldText of sprite to text',
      events: studioSpriteEvents,
      arguments: { text: 'text' },
      unavailable: 'Field text can only be changed during a sprite event.',
    },
    setFieldHTML: {
      syntax: 'set fieldHTML of sprite to text',
      events: studioSpriteEvents,
      arguments: { text: 'text' },
      unavailable: 'Field text can only be changed during a sprite event.',
    },
    setFieldRTF: {
      syntax: 'set fieldRTF of sprite to text',
      events: studioSpriteEvents,
      arguments: { text: 'text' },
      unavailable: 'Field text can only be changed during a sprite event.',
    },
    highlightSprite: {
      syntax: 'highlight sprite with color for duration ticks',
      events: studioSpriteEvents,
      arguments: { color: 'text', duration: 'number' },
      unavailable: 'A sprite highlight requires a sprite event.',
    },
    applyImpulse: {
      syntax: 'apply impulse x y to body bodyId',
      events: studioEvents,
      arguments: physicsArguments,
      decimalArguments: decimalPhysicsVector,
      unavailable: physicsUnavailable,
    },
    applyForce: {
      syntax: 'apply force x y to body bodyId',
      events: studioEvents,
      arguments: physicsArguments,
      decimalArguments: decimalPhysicsVector,
      unavailable: physicsUnavailable,
    },
    setBodyVelocity: {
      syntax: 'set velocity x y [angular angularSpeed] of body bodyId',
      events: studioEvents,
      arguments: physicsArguments,
      optionalArguments: { angularSpeed: 'number' },
      decimalArguments: [...decimalPhysicsVector, 'angularSpeed'],
      unavailable: physicsUnavailable,
    },
    addBody: {
      syntax: 'add body bodyId',
      events: studioEvents,
      arguments: { bodyId: 'text' },
      unavailable: physicsUnavailable,
    },
    removeBody: {
      syntax: 'remove body bodyId',
      events: studioEvents,
      arguments: { bodyId: 'text' },
      unavailable: physicsUnavailable,
    },
    setExploreControl: {
      syntax: 'set control controlId to value',
      events: studioEvents,
      arguments: { controlId: 'text' },
      unavailable: 'Explore controls are only available during a Studio event.',
    },
    signalScore: {
      syntax: 'signal score name',
      events: studioEvents,
      arguments: { name: 'text' },
      unavailable: 'Score signals are only available during a Studio event.',
    },
    puppetTempo: {
      syntax: 'puppetTempo fps',
      events: studioEvents,
      arguments: { fps: 'number' },
      decimalArguments: ['fps'],
      unavailable: 'Tempo control requires a Studio handler.',
    },
    holdScore: {
      syntax: 'hold score',
      events: studioEvents,
      arguments: {},
      unavailable: 'Score playback requires a Studio handler.',
    },
    playScore: {
      syntax: 'play score',
      events: studioEvents,
      arguments: {},
      unavailable: 'Score playback requires a Studio handler.',
    },
    stepScoreForward: {
      syntax: 'step score forward',
      events: stepEvents,
      arguments: {},
      unavailable: stepUnavailable,
    },
    stepScoreBackward: {
      syntax: 'step score backward',
      events: stepEvents,
      arguments: {},
      unavailable: stepUnavailable,
    },
    setPan: mediaAction(
      'set pan of sprite target to value',
      { ...mediaTarget, value: 'number' },
      'value',
    ),
    setTilt: mediaAction(
      'set tilt of sprite target to value',
      { ...mediaTarget, value: 'number' },
      'value',
    ),
    setFieldOfView: mediaAction(
      'set fieldOfView of sprite target to value',
      { ...mediaTarget, value: 'number' },
      'value',
    ),
    setPanoramaNode: mediaAction('set panoramaNode of sprite target to value', {
      ...mediaTarget,
      value: 'number',
    }),
    enableHotspot: mediaAction('enableHotspot sprite target hotspotId enabled', {
      ...mediaTarget,
      hotspotId: 'number',
      enabled: 'boolean',
    }),
    cancelNavigation: {
      syntax: 'cancelNavigation',
      events: ['hotspotClick', 'spriteHotspotClick', 'nodeExit', 'spriteNodeExit'],
      arguments: {},
      unavailable: 'Cancel navigation during a hotspot click or node exit.',
    },
    pauseGif: mediaAction('pause gif sprite target', mediaTarget),
    resumeGif: mediaAction('resume gif sprite target', mediaTarget),
    rewindGif: mediaAction('rewind gif sprite target', mediaTarget),
    setGifFrame: mediaAction('set gifFrame of sprite target to frame', {
      ...mediaTarget,
      frame: 'number',
    }),
    pauseChannelGif: mediaAction('pause gif sprite channel', { channel: 'number' }),
    resumeChannelGif: mediaAction('resume gif sprite channel', { channel: 'number' }),
    rewindChannelGif: mediaAction('rewind gif sprite channel', { channel: 'number' }),
    setChannelGifFrame: mediaAction('set gifFrame of sprite channel to frame', {
      channel: 'number',
      frame: 'number',
    }),
    setDirectToStage: mediaAction('set directToStage of member "member name" to enabled', {
      memberName: 'text',
      enabled: 'boolean',
    }),
    setSpriteDirectToStage: mediaAction('set directToStage of sprite target to enabled', {
      target: 'text',
      enabled: 'boolean',
    }),
    setChannelDirectToStage: mediaAction('set directToStage of sprite channel to enabled', {
      channel: 'number',
      enabled: 'boolean',
    }),
    setTrackEnabled: mediaAction('setTrackEnabled sprite target track enabled', {
      ...mediaTarget,
      track: 'number',
      enabled: 'boolean',
    }),
    setMovieRate: mediaAction(
      'set movieRate of sprite target to rate',
      { target: 'text', rate: 'number' },
      'rate',
    ),
    setMovieTime: mediaAction('set movieTime of sprite target to time', videoTime),
    setMovieStartTime: mediaAction('set startTime of sprite target to time', videoTime),
    setMovieStopTime: mediaAction('set stopTime of sprite target to time', videoTime),
    playSound: {
      ...mediaAction(
        'play sound channel member "member name" [from startTimeMs ms] [to endTimeMs ms]',
        soundMember,
      ),
      optionalArguments: soundRange,
    },
    queueSound: {
      ...mediaAction(
        'queue sound channel member "member name" [from startTimeMs ms] [to endTimeMs ms]',
        soundMember,
      ),
      optionalArguments: soundRange,
    },
    pauseSound: mediaAction('pause sound channel', soundChannel),
    resumeSound: mediaAction('resume sound channel', soundChannel),
    stopSound: mediaAction('stop sound channel', soundChannel),
    setSoundVolume: mediaAction('set volume of sound channel to volume', soundLevel, 'volume'),
    setSoundPan: mediaAction('set pan of sound channel to pan', { ...soundChannel, pan: 'number' }),
    fadeInSound: {
      ...mediaAction('fade in sound channel [over duration ms]', soundChannel),
      optionalArguments: fadeDuration,
    },
    fadeOutSound: {
      ...mediaAction('fade out sound channel [over duration ms]', soundChannel),
      optionalArguments: fadeDuration,
    },
    fadeSoundTo: {
      ...mediaAction('fade sound channel to volume [over duration ms]', soundLevel, 'volume'),
      optionalArguments: fadeDuration,
    },
    setSoundLoop: mediaAction('set loop of sound channel to enabled', soundSwitch),
    setSoundMute: mediaAction('set mute of sound channel to enabled', soundSwitch),
    gotoScoreMarker: {
      syntax: 'go to marker target',
      events: goEvents,
      arguments: { target: 'text' },
      unavailable: goUnavailable,
    },
    gotoScoreFrame: {
      syntax: 'go to frame destination',
      events: goEvents,
      arguments: { destination: 'number' },
      unavailable: goUnavailable,
    },
    loopScoreMarker: {
      syntax: 'go loop',
      events: goEvents,
      arguments: {},
      unavailable: goUnavailable,
    },
    playScoreMarker: {
      syntax: 'play marker target',
      events: playEvents,
      arguments: { target: 'text' },
      unavailable: playUnavailable,
    },
    playDone: {
      syntax: 'play done',
      events: playEvents,
      arguments: {},
      unavailable: playUnavailable,
    },
  },
  limits: developmentContract.limits,
  repeatCount: developmentContract.repeatCount,
  delayedSpriteSendTicks: 259_200_000,
  properties: {
    context: 'studio-sprite',
    additionalContexts: ['studio-frame', 'studio-movie', 'studio-scene', 'studio-cast'],
    types: ['text', 'number', 'boolean', 'decimal'],
    limit: 16,
  },
  studioOpacityPercent: 100,
};

const contracts: readonly BehaviorLanguageContract[] = [
  previewContract,
  developmentContract,
  workflowContract,
];

export function behaviorLanguageContracts(): readonly BehaviorLanguageContract[] {
  return contracts;
}

export function behaviorLanguageContract(version: number): BehaviorLanguageContract | undefined {
  return contracts.find((contract) => contract.version === version);
}

/** Studio authoring opts into its own host capabilities without changing ordinary discovery. */
export function studioBehaviorLanguageContract() {
  return studioContract;
}
