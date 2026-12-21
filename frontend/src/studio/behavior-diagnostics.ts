import {
  captureStudioClock,
  isStudioClock,
  studioClockReader,
  type StudioClock,
  type StudioClockReader,
} from './clock';
import { directorCommandModifier } from '../behaviors/director-keys';
import { studioSystemDateReader } from '../behaviors/date-values';
import {
  defaultStudioTimeoutState,
  isStudioTimeoutState,
  timeoutLimit,
  type StudioTimeoutState,
} from '../behaviors/timeout-state';
import {
  BEHAVIOR_LIMITS,
  behaviorHandlerLocation,
  compileStudioBehavior,
  createBehaviorBudget,
  createBehaviorGlobalState,
  createBehaviorInstanceState,
  defaultStudioInputState,
  isBehaviorMessageName,
  isStudioMessageArguments,
  isStudioMessageListenerList,
  isStudioMessagePayload,
  isStudioKeyData,
  isStudioKeyboardState,
  isStudioInputState,
  isStudioRandomSeed,
  isStudioFloatPrecision,
  isStudioItemDelimiter,
  isStudioFieldState,
  type StudioFieldState,
  type StudioKeyboardState,
  type StudioInputState,
  isStudioPointerData,
  isStudioPanoramaAction,
  isStudioSpriteGeometry,
  isStudioSpriteHit,
  type StudioSpriteHit,
  isStudioSpriteId,
  runBehavior,
  studioInstanceCallback,
  validateBehaviorBindings,
  type BehaviorBindings,
  type BehaviorDiagnostic,
  type BehaviorInstanceState,
  type BehaviorLocation,
  type BehaviorOutput,
  type BehaviorStudioAction,
  type BehaviorStudioEvent,
  type BehaviorStudioScope,
  type StudioMessagePropagation,
  type StudioSpriteGeometry,
} from '../behaviors/language';
import {
  studioBehaviorLanguageContract,
  studioBehaviorScopes,
  isStudioTraceSettings,
  type StudioTraceSettings,
  STUDIO_PLACEMENT_LIMIT,
  STUDIO_SCORE_CHANNEL_LIMIT,
  STUDIO_CUE_NAME_LIMIT,
  STUDIO_CUE_POINT_LIMIT,
  isStudioCuePointName,
  isStudioCueEvent,
  isStudioMediaEvent,
  isStudioPanoramaEvent,
  studioPointerButtons,
  studioPointerPhases,
  studioPointerTypes,
  studioTimeoutActivities,
  isStudioPositionEvent,
  isStudioMessageEvent,
  isStudioKeyEvent,
  isStudioPointerEvent,
} from '../behaviors/language-contract';
import { isMediaAction, StudioMediaTransport } from './media-transport';
import { RuntimeBitmaps } from './runtime-bitmaps';
import {
  checkPanoramaAction,
  panoramaNodeSample,
  panoramaReader,
  panoramaSample,
  type StudioPanoramaSample,
} from './behavior-panorama';
import {
  isStudioGifCommand,
  isChannelGifCommand,
  studioBehaviorMediaCatalog,
  studioBehaviorMediaReferences,
  validateStudioBehaviorMedia,
} from './behavior-media';
import { defaultTrackSample, mediaTrackReader, type StudioTrackSample } from './media-tracks';
import {
  authoredDirectToStage,
  vectorStageReader,
  type StudioVectorStageSample,
  type StudioDirectToStage,
} from './behavior-direct-to-stage';
import type { StudioProjectV1 } from './document';
import { RuntimeVectors } from './runtime-vectors';
import { resolveRuntimeMember } from './runtime-sprites';
import type {
  StudioBehaviorSource,
  StudioBehaviorTrace,
  RuntimeGifSample,
} from './behavior-runtime';
import { studioCueReader, type StudioMediaCueSample } from './media-cue-readers';
import type { StudioTimerSnapshot } from './timers';

export type StudioBehaviorTrialEventKind = BehaviorStudioEvent['kind'];
type TrialSpriteGeometry = StudioSpriteGeometry & { spriteId: string };
export const trialGeometryFields = ['x', 'y', 'left', 'right', 'top', 'bottom'] as const;

export interface StudioBehaviorTrialInput {
  /** Private to the host. A captured trial must use its own media and placements. */
  project?: StudioProjectV1;
  definitions?: readonly StudioBehaviorSource[];
  source: { source: string; version: number };
  scope: BehaviorStudioScope;
  event: unknown;
  parameters?: unknown;
  listenerSpriteIds?: unknown;
  spriteGeometry?: unknown;
  spriteHits?: unknown;
  keyboard?: unknown;
  inputState?: unknown;
  fields?: unknown;
  editShortCutsEnabled?: unknown;
  itemDelimiter?: unknown;
  clock?: unknown;
  timerStartTick?: unknown;
  randomSeed?: unknown;
  floatPrecision?: unknown;
  traceSettings?: unknown;
  frameTempo?: unknown;
  authoredFrameTempo?: unknown;
  timers?: unknown;
  timeoutState?: unknown;
  /** Private to a captured trial. Fresh trials start timers as "trial". */
  directToStageSamples?: readonly StudioDirectToStage[];
  spriteDirectToStageSamples?: readonly StudioVectorStageSample[];
  runtimeGifSamples?: readonly RuntimeGifSample[];
  mediaTrackSamples?: readonly StudioTrackSample[];
  mediaCuePositions?: readonly StudioMediaCueSample[];
  panoramaSamples?: readonly StudioPanoramaSample[];
  timerBindingId?: string;
}

export interface StudioBehaviorTrialSeed {
  project?: StudioProjectV1;
  definitions?: readonly StudioBehaviorSource[];
  source: StudioBehaviorSource;
  scope: BehaviorStudioScope;
  revision: number;
  event: BehaviorStudioEvent;
  parameters: BehaviorBindings;
  listenerSpriteIds?: readonly string[];
  spriteGeometry?: readonly TrialSpriteGeometry[];
  spriteHits?: readonly StudioSpriteHit[];
  keyboard?: StudioKeyboardState;
  inputState?: StudioInputState;
  fields?: StudioFieldState;
  editShortCutsEnabled?: boolean;
  itemDelimiter?: string;
  clock?: StudioClock;
  timerStartTick?: number;
  randomSeed?: number;
  floatPrecision?: number;
  traceSettings?: StudioTraceSettings;
  frameTempo?: number;
  authoredFrameTempo?: number;
  timers?: readonly StudioTimerSnapshot[];
  timeoutState?: StudioTimeoutState;
  directToStageSamples?: readonly StudioDirectToStage[];
  spriteDirectToStageSamples?: readonly StudioVectorStageSample[];
  runtimeGifSamples?: readonly RuntimeGifSample[];
  mediaTrackSamples?: readonly StudioTrackSample[];
  mediaCuePositions?: readonly StudioMediaCueSample[];
  panoramaSamples?: readonly StudioPanoramaSample[];
  timerBindingId?: string;
}

export function studioBehaviorTracePointsToSender(row: StudioBehaviorTrace) {
  return (
    row.message?.outcome === 'inactive' ||
    row.message?.outcome === 'unhandled' ||
    row.timerOutcome !== undefined
  );
}

export function studioBehaviorTraceTrialSeed(
  row: StudioBehaviorTrace,
  source: StudioBehaviorSource,
  revision: number,
  parameters: BehaviorBindings,
  definitions?: readonly StudioBehaviorSource[],
  project?: StudioProjectV1,
): StudioBehaviorTrialSeed {
  return {
    ...(project && { project }),
    ...(definitions && { definitions }),
    source,
    scope:
      'instance' in row.event && row.event.instance
        ? 'movie'
        : studioBehaviorEventScope(row.event.kind),
    revision,
    event: row.event,
    parameters,
    ...(row.listenerSpriteIds && { listenerSpriteIds: row.listenerSpriteIds }),
    ...(row.spriteGeometry && { spriteGeometry: row.spriteGeometry }),
    ...(row.spriteHits && { spriteHits: row.spriteHits }),
    ...(row.keyboard && { keyboard: row.keyboard }),
    ...(row.inputState && { inputState: row.inputState }),
    ...(row.fields && { fields: row.fields }),
    ...(row.editShortCutsEnabled !== undefined && {
      editShortCutsEnabled: row.editShortCutsEnabled,
    }),
    ...(row.itemDelimiter !== undefined && { itemDelimiter: row.itemDelimiter }),
    ...(row.clock && { clock: row.clock }),
    ...(row.randomSeed !== undefined && { randomSeed: row.randomSeed }),
    ...(row.floatPrecision !== undefined && { floatPrecision: row.floatPrecision }),
    ...(row.traceSettings && { traceSettings: row.traceSettings }),
    ...(row.timerStartTick !== undefined && { timerStartTick: row.timerStartTick }),
    ...(row.frameTempo !== undefined && {
      frameTempo: row.frameTempo,
      authoredFrameTempo: row.authoredFrameTempo,
    }),
    ...(row.timers && { timers: row.timers }),
    ...(row.timeoutState && { timeoutState: row.timeoutState }),
    ...(row.directToStageSamples && { directToStageSamples: row.directToStageSamples }),
    ...(row.runtimeGifSamples && { runtimeGifSamples: row.runtimeGifSamples }),
    ...(row.spriteDirectToStageSamples && {
      spriteDirectToStageSamples: row.spriteDirectToStageSamples,
    }),
    ...(row.mediaTrackSamples && { mediaTrackSamples: row.mediaTrackSamples }),
    ...(row.mediaCuePositions && { mediaCuePositions: row.mediaCuePositions }),
    ...(row.panoramaSamples && { panoramaSamples: row.panoramaSamples }),
    timerBindingId: row.instanceId,
  };
}

export type StudioBehaviorTrialResult =
  | {
      ok: true;
      event: BehaviorStudioEvent;
      parameters: BehaviorBindings;
      listenerSpriteIds?: readonly string[];
      spriteGeometry?: readonly TrialSpriteGeometry[];
      spriteHits?: readonly StudioSpriteHit[];
      keyboard?: StudioKeyboardState;
      inputState?: StudioInputState;
      fields?: StudioFieldState;
      editShortCutsEnabled?: boolean;
      itemDelimiter?: string;
      clock?: StudioClock;
      timerStartTick?: number;
      randomSeed?: number;
      nextRandomSeed?: number;
      floatPrecision?: number;
      nextFloatPrecision?: number;
      traceSettings?: StudioTraceSettings;
      nextTraceSettings?: StudioTraceSettings;
      frameTempo?: number;
      authoredFrameTempo?: number;
      timers?: readonly StudioTimerSnapshot[];
      timeoutState?: StudioTimeoutState;
      propagation?: StudioMessagePropagation;
      initialProperties: BehaviorInstanceState;
      properties: BehaviorInstanceState;
      initialGlobals?: BehaviorInstanceState;
      globals?: BehaviorInstanceState;
      output?: readonly BehaviorOutput[];
      outputTruncated?: true;
      effects: BehaviorStudioAction[];
      suspendedAtLine?: number;
      handler: BehaviorLocation;
    }
  | {
      ok: false;
      stage: 'compile' | 'event' | 'parameters' | 'handler' | 'evaluate';
      diagnostic: BehaviorDiagnostic;
      path?: string;
    };

const activationInputs = ['pointer', 'touch', 'keyboard', 'api'] as const;
const contactKinds = {
  spriteContact: 'begin',
  spriteContactBegin: 'begin',
  spriteContactImpact: 'impact',
  spriteContactEnd: 'end',
} as const;
const start: BehaviorLocation = { line: 1, column: 1 };
const maxTrialJsonLength =
  6 *
  (BEHAVIOR_LIMITS.sourceLength + BEHAVIOR_LIMITS.parameterNameLength + 8) *
  (BEHAVIOR_LIMITS.parameters + 1);

class TrialInputError extends Error {
  constructor(
    readonly path: string,
    message: string,
    readonly code: BehaviorDiagnostic['code'] = 'type',
  ) {
    super(message);
  }

  get diagnostic(): BehaviorDiagnostic {
    return { ...start, code: this.code, message: this.message };
  }
}

function readObject(input: unknown, path: string): Record<string, unknown> {
  if (typeof input === 'string') {
    if (input.length > maxTrialJsonLength)
      throw new TrialInputError(path, 'The test input is too long.', 'limit');
    try {
      input = JSON.parse(input) as unknown;
    } catch {
      throw new TrialInputError(path, 'Enter a JSON object.', 'syntax');
    }
  }
  if (input === null || typeof input !== 'object' || Array.isArray(input))
    throw new TrialInputError(path, 'Enter an object.');
  if (![Object.prototype, null].includes(Object.getPrototypeOf(input)))
    throw new TrialInputError(path, 'Enter a plain object.');

  const entries = [];
  for (const key of Reflect.ownKeys(input)) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (typeof key !== 'string' || !descriptor?.enumerable || !('value' in descriptor))
      throw new TrialInputError(path, 'Use only ordinary data fields.');
    entries.push([key, descriptor.value]);
  }
  return Object.fromEntries(entries);
}

function eventText(value: unknown, field: string, allowEmpty = false, path = 'event'): string {
  if (typeof value !== 'string' || (!value.trim() && !(allowEmpty && value === '')))
    throw new TrialInputError(`${path}.${field}`, `Enter text for ${field}.`);
  if (value.length > BEHAVIOR_LIMITS.sourceLength)
    throw new TrialInputError(`${path}.${field}`, `The ${field} value is too long.`, 'limit');
  return value;
}

function eventNumber(value: unknown, field: string, path = 'event'): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new TrialInputError(`${path}.${field}`, `Enter a nonnegative safe integer for ${field}.`);
  return value;
}

function stageTargetFields(record: Record<string, unknown>, requireSprite: boolean) {
  const spriteId = eventText(record.spriteId, 'spriteId', !requireSprite);
  const castId = eventText(record.castId, 'castId', !spriteId);
  const spanId = eventText(record.spanId, 'spanId', true);
  const bodyId = eventText(record.bodyId, 'bodyId', true);
  if (!spriteId) {
    for (const field of ['castId', 'spanId', 'bodyId'])
      if (record[field])
        throw new TrialInputError(
          `event.${field}`,
          'Leave all target IDs empty for the Stage background.',
        );
  }
  return { spriteId, castId, spanId, bodyId };
}

function pointerFields(record: Record<string, unknown>, requireSprite: boolean) {
  const { spriteId, castId, spanId, bodyId } = stageTargetFields(record, requireSprite);
  const limit = BEHAVIOR_LIMITS.studioPointerCoordinate;
  const indices = {
    charIndex: eventNumber(record.charIndex, 'charIndex'),
    wordIndex: eventNumber(record.wordIndex, 'wordIndex'),
    lineIndex: eventNumber(record.lineIndex, 'lineIndex'),
  };
  for (const [field, index] of Object.entries(indices)) {
    if (index > limit)
      throw new TrialInputError(`event.${field}`, `Enter an index up to ${limit}.`, 'limit');
    if (index && !spriteId)
      throw new TrialInputError(`event.${field}`, 'Use zero for background text indices.');
    if (Boolean(index) !== Boolean(indices.charIndex))
      throw new TrialInputError(`event.${field}`, 'Text indices must be all zero or all positive.');
  }
  if (!isStudioPointerData(record)) {
    for (const [field, values] of [
      ['phase', studioPointerPhases],
      ['button', studioPointerButtons],
      ['pointerType', studioPointerTypes],
    ] as const)
      if (!values.some((value) => value === record[field]))
        throw new TrialInputError(`event.${field}`, `Choose a valid ${field}.`);
    for (const field of ['x', 'y']) {
      const value = record[field];
      if (typeof value !== 'number' || !Number.isInteger(value) || Math.abs(value) > limit)
        throw new TrialInputError(
          `event.${field}`,
          `Enter a whole Stage coordinate from -${limit} to ${limit}.`,
        );
    }
    for (const field of ['shift', 'ctrl', 'alt', 'meta'])
      if (typeof record[field] !== 'boolean')
        throw new TrialInputError(`event.${field}`, `Choose true or false for ${field}.`);
    throw new TrialInputError('event', 'Enter a valid pointer event.');
  }
  return { ...record, ...indices, spriteId, castId, spanId, bodyId };
}

function timerNumber(
  record: Record<string, unknown>,
  path: string,
  field: string,
  maximum: number,
) {
  const value = eventNumber(record[field], field, path);
  if (value < 1 || value > maximum)
    throw new TrialInputError(
      `${path}.${field}`,
      field === 'dueTick' && path === 'event'
        ? 'Enter a positive due tick no later than the event tick.'
        : `Enter a whole number from 1 through ${maximum} for ${field}.`,
      'limit',
    );
  return value;
}

function timerFields(record: Record<string, unknown>, tick: number, path = 'event') {
  return {
    periodMs: timerNumber(record, path, 'periodMs', BEHAVIOR_LIMITS.studioTimerPeriodMs),
    dueTick: timerNumber(record, path, 'dueTick', tick),
    // The last permitted callback may leave a repeating timer scheduled one step ahead.
    iteration: timerNumber(
      record,
      path,
      'iteration',
      BEHAVIOR_LIMITS.studioTimerFirings + (path === 'event' ? 0 : 1),
    ),
  };
}

function timerInstance(record: Record<string, unknown>, path: string) {
  if (!Object.hasOwn(record, 'instance')) return {};
  const { instance } = record;
  if (
    typeof instance !== 'string' ||
    instance.length > BEHAVIOR_LIMITS.parameterNameLength ||
    !/^[\p{L}_][\p{L}\p{N}_]*$/u.test(instance)
  )
    throw new TrialInputError(`${path}.instance`, 'Enter a child instance alias.');
  return { instance };
}

function checkedName(value: unknown, path: string) {
  if (!isBehaviorMessageName(value))
    throw new TrialInputError(
      path,
      `Use 1–${BEHAVIOR_LIMITS.messageLength} printable characters for the name.`,
    );
  return value;
}

function namedTimerFields(record: Record<string, unknown>, tick: number, path = 'event') {
  if (typeof record.repeating !== 'boolean')
    throw new TrialInputError(`${path}.repeating`, 'Choose whether the timer repeats.');
  if (typeof record.persistent !== 'boolean')
    throw new TrialInputError(
      `${path}.persistent`,
      'Choose whether the timer persists after Stop.',
    );
  const target = timerInstance(record, path);
  return {
    ...timerFields(record, tick, path),
    ...target,
    ...((target.instance || Object.hasOwn(record, 'handler')) && {
      handler: checkedName(record.handler, `${path}.handler`),
    }),
    repeating: record.repeating,
    persistent: record.persistent,
    senderSpriteId: eventText(record.senderSpriteId, 'senderSpriteId', true, path),
    senderBindingId: eventText(record.senderBindingId, 'senderBindingId', false, path),
  };
}

function namedTimer(record: Record<string, unknown>, tick: number) {
  return {
    timerName: checkedName(record.timerName, 'event.timerName'),
    ...namedTimerFields(record, tick),
  };
}

function readTimers(input: unknown): StudioTimerSnapshot[] | undefined {
  if (input === undefined) return;
  const names = new Set<string>();
  return readList(input, 'timers', BEHAVIOR_LIMITS.studioTimers).map((value, index) => {
    const path = `timers.${index}`;
    if (!value || typeof value !== 'object')
      throw new TrialInputError(path, 'Enter a timer object.');
    const row = readObject(value, path);
    const name = checkedName(row.name, `${path}.name`);
    if (names.has(name))
      throw new TrialInputError(`${path}.name`, 'Use each timer name only once.');
    names.add(name);
    const timer: StudioTimerSnapshot = {
      name,
      ...namedTimerFields(row, Number.MAX_SAFE_INTEGER, path),
    };
    if (Object.hasOwn(row, 'spriteId')) {
      if (timer.instance || !isStudioSpriteId(row.spriteId))
        throw new TrialInputError(`${path}.spriteId`, 'Use one sprite UUID or a child instance.');
      timer.spriteId = row.spriteId;
    }
    for (const key of Object.keys(row))
      if (!Object.hasOwn(timer, key))
        throw new TrialInputError(`${path}.${key}`, 'Unknown timer field.');
    return timer;
  });
}

/** Read ordinary dense arrays without evaluating indexed getters in untrusted trial data. */
function readList(input: unknown, path: string, limit: number) {
  if (!Array.isArray(input)) throw new TrialInputError(path, 'Enter a list.');
  if (input.length > limit)
    throw new TrialInputError(path, `Use at most ${limit} entries.`, 'limit');
  if (Reflect.ownKeys(input).length !== input.length + 1)
    throw new TrialInputError(path, 'Use only contiguous list entries.');
  return Array.from({ length: input.length }, (_, index): unknown => {
    const item = Object.getOwnPropertyDescriptor(input, index);
    if (!item?.enumerable || !('value' in item))
      throw new TrialInputError(path, 'Use only ordinary list entries.');
    return item.value;
  });
}

function eventPayload(input: unknown, path: string) {
  if (input && typeof input === 'object') {
    const payload = readObject(input, path);
    if (isStudioMessagePayload(payload)) return payload;
    if (
      payload.type === 'text' &&
      typeof payload.value === 'string' &&
      payload.value.length > BEHAVIOR_LIMITS.sourceLength
    )
      throw new TrialInputError(
        path,
        `Use at most ${BEHAVIOR_LIMITS.sourceLength} characters for a text payload.`,
        'limit',
      );
  }
  throw new TrialInputError(
    path,
    'Choose a matching payload type and value. Numbers must be safe integers and decimals must be finite.',
  );
}

function messageArguments(record: Record<string, unknown>) {
  const single = Object.hasOwn(record, 'payload');
  if (!Object.hasOwn(record, 'args'))
    return single ? { payload: eventPayload(record.payload, 'event.payload') } : {};
  if (single)
    throw new TrialInputError(
      'event.args',
      'Use payload for one argument or args for multiple arguments.',
    );
  const args = readList(record.args, 'event.args', BEHAVIOR_LIMITS.spriteMessageArguments).map(
    (item, index) => eventPayload(item, `event.args.${index}`),
  );
  if (args.length < 2)
    throw new TrialInputError(
      'event.args',
      'Supply at least two arguments or use payload for one.',
    );
  if (!isStudioMessageArguments(args))
    throw new TrialInputError(
      'event.args',
      `Use at most ${BEHAVIOR_LIMITS.sourceLength} text characters across all arguments.`,
      'limit',
    );
  return { args };
}

function listenerList(input: unknown) {
  if (input === undefined) return [];
  const listeners = readList(input, 'listenerSpriteIds', BEHAVIOR_LIMITS.spriteMessageListeners);
  if (!isStudioMessageListenerList(listeners))
    throw new TrialInputError('listenerSpriteIds', 'Enter one unique sprite UUID per listener.');
  return listeners;
}

function readSpriteHits(input: unknown) {
  const entries = new Map<string, StudioSpriteHit>();
  if (input === undefined) return entries;
  const rows = readList(input, 'spriteHits', BEHAVIOR_LIMITS.spriteHitPairs);
  for (const [index, row] of rows.entries()) {
    if (!isStudioSpriteHit(row))
      throw new TrialInputError(
        `spriteHits.${index}`,
        'Use two sprite UUIDs and boolean intersects, within and matte values.',
      );
    const key = row.firstId + ':' + row.secondId;
    if (entries.has(key))
      throw new TrialInputError(`spriteHits.${index}`, 'Enter each ordered sprite pair once.');
    entries.set(key, row);
  }
  return entries;
}

function readSpriteGeometry(input: unknown) {
  const entries = new Map<string, TrialSpriteGeometry>();
  if (input === undefined) return entries;
  const rows = readList(input, 'spriteGeometry', BEHAVIOR_LIMITS.parameters + 1);
  for (const [index, raw] of rows.entries()) {
    const path = `spriteGeometry.${index}`;
    if (!raw || typeof raw !== 'object')
      throw new TrialInputError(path, 'Enter a sprite geometry object.');
    const { spriteId, ...geometry } = readObject(raw, path);
    if (!isStudioSpriteId(spriteId) || entries.has(spriteId))
      throw new TrialInputError(`${path}.spriteId`, 'Enter one unique sprite UUID per geometry.');
    for (const key of Object.keys(geometry))
      if (
        key !== 'channel' &&
        key !== 'moveable' &&
        key !== 'constraintId' &&
        !trialGeometryFields.some((field) => field === key)
      )
        throw new TrialInputError(`${path}.${key}`, 'Unknown sprite geometry field.');
    if ('moveable' in geometry && typeof geometry.moveable !== 'boolean')
      throw new TrialInputError(`${path}.moveable`, 'Choose true or false.');
    if ('constraintId' in geometry && !isStudioSpriteId(geometry.constraintId))
      throw new TrialInputError(`${path}.constraintId`, 'Enter the constraining sprite UUID.');
    if (
      'channel' in geometry &&
      (typeof geometry.channel !== 'number' ||
        !Number.isInteger(geometry.channel) ||
        geometry.channel < 0 ||
        geometry.channel > STUDIO_PLACEMENT_LIMIT)
    )
      throw new TrialInputError(
        `${path}.channel`,
        `Enter a channel from 0 to ${STUDIO_PLACEMENT_LIMIT}.`,
      );
    if (!isStudioSpriteGeometry(geometry)) {
      const limit = BEHAVIOR_LIMITS.studioPointerCoordinate;
      for (const field of trialGeometryFields) {
        const value = geometry[field];
        if (typeof value !== 'number' || !Number.isSafeInteger(value) || Math.abs(value) > limit)
          throw new TrialInputError(
            `${path}.${field}`,
            `Enter whole pixels from -${limit} to ${limit}.`,
          );
      }
      throw new TrialInputError(
        path,
        'Left must not exceed right, and top must not exceed bottom.',
      );
    }
    entries.set(spriteId, { spriteId, ...geometry });
  }
  return entries;
}

export function studioBehaviorEventScope(kind: StudioBehaviorTrialEventKind): BehaviorStudioScope {
  const { context } = studioBehaviorLanguageContract().events[kind];
  return studioBehaviorScopes.find((scope) => context === `studio-${scope}`)!;
}

export function studioBehaviorTrialEventKinds(
  scope: BehaviorStudioScope,
): StudioBehaviorTrialEventKind[] {
  const { events } = studioBehaviorLanguageContract();
  const context = `studio-${scope}` as const;
  return (Object.keys(events) as StudioBehaviorTrialEventKind[]).filter(
    (kind) => events[kind].context === context,
  );
}

export function defaultStudioBehaviorTrialEvent(
  kind: StudioBehaviorTrialEventKind,
): BehaviorStudioEvent {
  const position = { sceneId: 'test-scene', frame: 0, tick: 0, arrivalOrdinal: 1 };
  if (isStudioPositionEvent(kind)) return { ...position, kind };
  const sprite = { ...position, spriteId: 'test-sprite', spanId: '', bodyId: '' };
  if (isStudioPanoramaEvent(kind)) {
    const entering = kind === 'nodeEnter' || kind === 'spriteNodeEnter';
    return {
      ...sprite,
      kind,
      castId: 'test-cast',
      panoramaNode: entering ? 2 : 1,
      targetNodeId: 2,
      hotspotId: entering ? 0 : 1,
      pan: 0,
      tilt: 0,
      fieldOfView: 60,
    };
  }
  if (isStudioMediaEvent(kind)) {
    const video = studioBehaviorEventScope(kind) === 'sprite';
    const media = {
      ...sprite,
      spriteId: video ? sprite.spriteId : '',
      castId: 'test-cast',
      mediaKind: video ? ('video' as const) : ('audio' as const),
      channel: 1,
      timeMs: 1000,
    };
    return isStudioCueEvent(kind)
      ? { ...media, kind, cuePointNumber: 1, cuePointName: 'Intro' }
      : { ...media, kind };
  }
  if (isStudioKeyEvent(kind)) {
    const targeted = kind === 'spriteKey' || kind === 'castKey';
    return {
      ...sprite,
      kind,
      spriteId: targeted ? sprite.spriteId : '',
      castId: targeted ? 'test-cast' : '',
      phase: 'down',
      key: 'a',
      code: 'KeyA',
      repeat: false,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
    };
  }
  if (isStudioPointerEvent(kind)) {
    const targeted = kind === 'spritePointer' || kind === 'castPointer';
    return {
      ...sprite,
      kind,
      spriteId: targeted ? sprite.spriteId : '',
      castId: targeted ? 'test-cast' : '',
      phase: 'down',
      pointerType: 'mouse',
      button: 'primary',
      x: 0,
      y: 0,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      charIndex: 0,
      wordIndex: 0,
      lineIndex: 0,
    };
  }
  if (kind === 'timer' || kind === 'spriteTimer' || kind === 'timeOut') {
    const timer = { ...position, tick: 3000, dueTick: 3000, periodMs: 1000, iteration: 1 };
    if (kind === 'timeOut') return { ...timer, kind, activity: 'both' };
    return {
      ...(kind === 'spriteTimer' ? { ...sprite, kind } : { kind }),
      ...timer,
      timerName: 'blink',
      repeating: true,
      persistent: false,
      senderBindingId: 'sending-binding',
      senderSpriteId: '',
    };
  }
  if (kind === 'spriteEntered' || kind === 'spriteStep' || kind === 'spriteExited')
    return { ...sprite, kind };
  if (kind === 'spriteActivated') return { ...sprite, kind, input: 'keyboard' };
  if (isStudioMessageEvent(kind))
    return {
      ...sprite,
      ...(kind === 'spriteMessage' ? { kind } : { kind, castId: 'test-cast' }),
      message: 'test-message',
      senderSpriteId: 'sending-sprite',
      senderBindingId: 'sending-binding',
    };
  const contact = {
    ...sprite,
    bodyId: 'test-body',
    colliderId: 'test-collider',
    otherBodyId: 'other-body',
    otherColliderId: 'other-collider',
    contactId: 'test-contact',
  };
  if (kind === 'spriteContact')
    return { ...contact, kind, contactKind: 'begin', normalImpulseMilliNs: 0 };
  return {
    ...contact,
    kind,
    contactKind: contactKinds[kind],
    normalImpulseMilliNs: kind === 'spriteContactImpact' ? 1000 : 0,
  };
}

function readEvent(input: unknown, scope: BehaviorStudioScope): BehaviorStudioEvent {
  const record = readObject(input, 'event');
  // Timed child objects receive frame callbacks on their owning movie binding.
  const childFrame =
    Object.hasOwn(record, 'instance') &&
    (record.kind === 'framePrepared' || record.kind === 'frameExited')
      ? record.kind
      : undefined;
  const kind =
    childFrame && scope === 'movie'
      ? childFrame
      : studioBehaviorTrialEventKinds(scope).find((value) => value === record.kind);
  if (!kind)
    throw new TrialInputError('event.kind', `Choose a Studio event for ${scope} scope.`, 'context');
  const shape = defaultStudioBehaviorTrialEvent(kind);
  for (const field of Object.keys(record)) {
    if (isStudioMessageEvent(kind) && (field === 'payload' || field === 'args')) continue;
    if (field === 'handler' && (kind === 'timer' || kind === 'spriteTimer' || kind === 'timeOut'))
      continue;
    if (field === 'handler' && (kind === 'primaryKey' || kind === 'primaryPointer')) {
      checkedName(record.handler, 'event.handler');
      continue;
    }
    if (
      field === 'instance' &&
      scope === 'movie' &&
      (kind === 'timer' ||
        kind === 'moviePrepared' ||
        kind === 'movieStarted' ||
        kind === 'movieStopped' ||
        childFrame)
    )
      continue;
    if (!Object.hasOwn(shape, field))
      throw new TrialInputError(`event.${field}`, `The ${kind} event has no ${field} field.`);
  }

  const position = {
    sceneId: eventText(record.sceneId, 'sceneId'),
    frame: eventNumber(record.frame, 'frame'),
    tick: eventNumber(record.tick, 'tick'),
    arrivalOrdinal: eventNumber(record.arrivalOrdinal, 'arrivalOrdinal'),
  };
  if (isStudioPositionEvent(kind)) return { ...position, kind, ...timerInstance(record, 'event') };
  if (isStudioPanoramaEvent(kind)) {
    const angle = (field: string, min: number, max: number) => {
      const value = record[field];
      if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
        throw new TrialInputError(
          'event.' + field,
          'Enter ' + field + ' from ' + min + ' to ' + max + ' degrees.',
          'limit',
        );
      return value;
    };
    const id = (field: string, allowZero = false) => {
      const value = eventNumber(record[field], field);
      if ((!allowZero && !value) || value > 2147483647)
        throw new TrialInputError(
          'event.' + field,
          'Choose an ID from ' + (allowZero ? '0' : '1') + ' to 2147483647.',
          'limit',
        );
      return value;
    };
    const entering = kind === 'nodeEnter' || kind === 'spriteNodeEnter';
    const exiting = kind === 'nodeExit' || kind === 'spriteNodeExit';
    const hotspotId = id('hotspotId', entering || exiting);
    if (entering && hotspotId !== 0)
      throw new TrialInputError(
        'event.hotspotId',
        'Use zero for the link ID on entering a panorama node.',
      );
    return {
      ...position,
      ...stageTargetFields(record, true),
      kind,
      panoramaNode: id('panoramaNode'),
      targetNodeId: id('targetNodeId'),
      hotspotId,
      pan: angle('pan', -180, 180),
      tilt: angle('tilt', -90, 90),
      fieldOfView: angle('fieldOfView', 20, 110),
    };
  }
  if (isStudioMediaEvent(kind)) {
    const mediaKind = record.mediaKind;
    if (mediaKind !== 'audio' && mediaKind !== 'video')
      throw new TrialInputError('event.mediaKind', 'Choose audio or video.');
    const audio = mediaKind === 'audio';
    if (audio && scope === 'sprite')
      throw new TrialInputError(
        'event.mediaKind',
        'A sprite can receive media events only for video.',
      );
    const channel = eventNumber(record.channel, 'channel');
    if (audio ? channel < 1 || channel > 8 : channel > STUDIO_SCORE_CHANNEL_LIMIT)
      throw new TrialInputError(
        'event.channel',
        audio
          ? 'Choose a sound channel from 1 to 8.'
          : 'Enter a Score channel or 0 for an untimed sprite.',
        'limit',
      );
    if (audio)
      for (const field of ['spriteId', 'spanId', 'bodyId'])
        if (record[field] !== '')
          throw new TrialInputError(
            `event.${field}`,
            'Leave sprite, span and body IDs empty for audio.',
          );
    const media = {
      ...position,
      castId: eventText(record.castId, 'castId'),
      spriteId: eventText(record.spriteId, 'spriteId', audio),
      spanId: eventText(record.spanId, 'spanId', true),
      bodyId: eventText(record.bodyId, 'bodyId', true),
      mediaKind,
      channel,
      timeMs: eventNumber(record.timeMs, 'timeMs'),
    } as const;
    if (!isStudioCueEvent(kind)) return { ...media, kind };
    const cuePointNumber = eventNumber(record.cuePointNumber, 'cuePointNumber');
    if (cuePointNumber < 1 || cuePointNumber > STUDIO_CUE_POINT_LIMIT)
      throw new TrialInputError(
        'event.cuePointNumber',
        `Choose a cue number from 1 to ${STUDIO_CUE_POINT_LIMIT}.`,
        'limit',
      );
    if (!isStudioCuePointName(record.cuePointName))
      throw new TrialInputError(
        'event.cuePointName',
        `Leave the cue unnamed or enter up to ${STUDIO_CUE_NAME_LIMIT} printable characters without surrounding spaces.`,
      );
    return { ...media, kind, cuePointNumber, cuePointName: record.cuePointName };
  }
  if (isStudioKeyEvent(kind)) {
    const target = stageTargetFields(record, kind === 'spriteKey' || kind === 'castKey');
    if (!isStudioKeyData(record))
      throw new TrialInputError(
        'event',
        'Use down or up with a key, physical code and modifier flags. Only down can repeat. Cancel requires empty key values and false flags.',
      );
    if (record.phase === 'cancel' && target.spriteId)
      throw new TrialInputError('event.spriteId', 'Only a Stage event can cancel all held keys.');
    return { ...record, ...position, ...target, kind };
  }
  if (isStudioPointerEvent(kind)) {
    const event: Extract<BehaviorStudioEvent, { pointerType: string }> = {
      ...pointerFields(record, kind === 'spritePointer' || kind === 'castPointer'),
      ...position,
      kind,
    };
    return event;
  }
  if (kind === 'timeOut') {
    const activity = studioTimeoutActivities.find((value) => value === record.activity);
    if (!activity)
      throw new TrialInputError('event.activity', 'Choose both, keyboard, pointer or none.');
    return {
      ...position,
      kind,
      activity,
      ...timerFields(record, position.tick),
      ...(Object.hasOwn(record, 'handler') && {
        handler: checkedName(record.handler, 'event.handler'),
      }),
    };
  }
  if (kind === 'timer') return { ...position, kind, ...namedTimer(record, position.tick) };
  const sprite = {
    ...position,
    spriteId: eventText(record.spriteId, 'spriteId'),
    spanId: eventText(record.spanId, 'spanId', true),
    bodyId: record.bodyId === undefined ? '' : eventText(record.bodyId, 'bodyId', true),
  };
  if (kind === 'spriteTimer') return { ...sprite, kind, ...namedTimer(record, position.tick) };
  if (kind === 'spriteEntered' || kind === 'spriteStep' || kind === 'spriteExited')
    return { ...sprite, kind };
  if (kind === 'spriteActivated') {
    const activation = activationInputs.find((value) => value === record.input);
    if (!activation)
      throw new TrialInputError('event.input', 'Choose pointer, touch, keyboard or api.');
    return { ...sprite, kind, input: activation };
  }
  if (isStudioMessageEvent(kind)) {
    if (!isBehaviorMessageName(record.message))
      throw new TrialInputError(
        'event.message',
        `Use 1–${BEHAVIOR_LIMITS.messageLength} printable characters for the message name.`,
      );
    return {
      ...sprite,
      ...(kind === 'spriteMessage'
        ? { kind }
        : { kind, castId: eventText(record.castId, 'castId') }),
      message: record.message,
      ...messageArguments(record),
      senderSpriteId: eventText(record.senderSpriteId, 'senderSpriteId', true),
      senderBindingId: eventText(record.senderBindingId, 'senderBindingId'),
    };
  }

  const legacy = kind === 'spriteContact';
  const contactKind = contactKinds[kind];
  if (record.contactKind !== contactKind && !(legacy && record.contactKind === undefined))
    throw new TrialInputError(
      'event.contactKind',
      `The ${kind} event requires contact kind ${contactKind}.`,
    );
  const impulse =
    legacy && record.normalImpulseMilliNs === undefined
      ? 0
      : eventNumber(record.normalImpulseMilliNs, 'normalImpulseMilliNs');
  if (contactKind !== 'impact' && impulse !== 0)
    throw new TrialInputError(
      'event.normalImpulseMilliNs',
      'Only an impact event can have a nonzero impulse.',
    );
  const contact = {
    ...sprite,
    bodyId: eventText(record.bodyId, 'bodyId'),
    colliderId: eventText(record.colliderId, 'colliderId'),
    otherBodyId: eventText(record.otherBodyId, 'otherBodyId'),
    otherColliderId: eventText(record.otherColliderId, 'otherColliderId'),
  };
  if (kind === 'spriteContact')
    return {
      ...contact,
      kind,
      ...(record.contactId === undefined
        ? {}
        : { contactId: eventText(record.contactId, 'contactId') }),
      contactKind: 'begin',
      normalImpulseMilliNs: 0,
    };
  return {
    ...contact,
    kind,
    contactId: eventText(record.contactId, 'contactId'),
    contactKind,
    normalImpulseMilliNs: impulse,
  };
}

export function parseStudioBehaviorTrialEvent(
  input: unknown,
  scope: BehaviorStudioScope,
):
  | { ok: true; event: BehaviorStudioEvent }
  | { ok: false; diagnostic: BehaviorDiagnostic; path: string } {
  try {
    return { ok: true, event: readEvent(input, scope) };
  } catch (error) {
    if (!(error instanceof TrialInputError)) throw error;
    return { ok: false, diagnostic: error.diagnostic, path: error.path };
  }
}

function trialInputState(input: unknown, event: BehaviorStudioEvent, usesInputState: boolean) {
  if (input === undefined && !usesInputState) return;
  const state = input === undefined ? defaultStudioInputState(event) : input;
  if (!isStudioInputState(state, event.tick))
    throw new TrialInputError(
      'inputState',
      'Use whole Stage coordinates, a held button, paired sprite and Cast IDs and timestamps from zero through the event tick. Leave both hit IDs empty outside the Stage. Supply character, word and line numbers together for a text hit.',
    );
  return { ...state };
}

function trialKeyboard(
  input: unknown,
  event: BehaviorStudioEvent,
  usesKeyboard: boolean,
): StudioKeyboardState | undefined {
  if (input === undefined) {
    if ('code' in event)
      return {
        heldCodes: event.phase === 'down' ? [event.code] : [],
        lastKey: event.key,
        lastCode: event.code,
      };
    if (usesKeyboard) return { heldCodes: [], lastKey: '', lastCode: '' };
    return;
  }
  const state = readObject(input, 'keyboard');
  if (!isStudioKeyboardState(state))
    throw new TrialInputError(
      'keyboard',
      'Supply up to 32 unique physical codes and a valid last key and code, or leave both last values empty. If you enter held values, include one per code and match the last press.',
    );
  if ('code' in event) {
    if (
      event.phase === 'down' &&
      (state.lastCode !== event.code ||
        state.lastKey !== event.key ||
        !state.heldCodes.includes(event.code))
    )
      throw new TrialInputError(
        'keyboard',
        'A pressed key must be held and match the last key and code.',
      );
    if (
      (event.phase === 'up' && state.heldCodes.includes(event.code)) ||
      (event.phase === 'cancel' && state.heldCodes.length)
    )
      throw new TrialInputError('keyboard.heldCodes', 'Released or cancelled keys cannot be held.');
  }
  return state;
}

function readParameters(input: unknown): BehaviorBindings {
  const parameters = readObject(input === undefined ? {} : input, 'parameters');
  for (const [key, value] of Object.entries(parameters))
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean')
      throw new TrialInputError(
        `parameters.${key}`,
        `Enter text, a number or a boolean for “${key}”.`,
        'binding',
      );
  return parameters as BehaviorBindings;
}

/** Propose effects from one handler using a fresh state and the normal evaluator budgets. */
export function evaluateStudioBehaviorTrial(
  input: StudioBehaviorTrialInput,
): StudioBehaviorTrialResult {
  const compiled = compileStudioBehavior(
    input.source.source,
    input.source.version,
    input.scope,
    input.definitions,
  );
  if (!compiled.ok) return { ok: false, stage: 'compile', diagnostic: compiled.error };
  const { program } = compiled;
  const parsed = parseStudioBehaviorTrialEvent(input.event, input.scope);
  if (!parsed.ok) return { ...parsed, stage: 'event' };
  const { event } = parsed;
  const handler = behaviorHandlerLocation(program, event);
  if (!handler) {
    if ('code' in event && program.handlers.some((h) => h.kind === event.kind && h.keyPhase))
      return {
        ok: false,
        stage: 'handler',
        diagnostic: {
          ...start,
          code: 'context',
          message: `This source has no ${event.kind} handler for the ${event.phase} phase.`,
        },
        path: 'event.phase',
      };
    const name = 'handler' in event ? event.handler : undefined;
    return {
      ok: false,
      stage: 'handler',
      diagnostic: {
        ...start,
        code: 'context',
        message: name
          ? `This source has no ${event.kind} handler named “${name}”.`
          : `This source has no ${event.kind} handler.`,
      },
      path: name ? 'event.handler' : 'event.kind',
    };
  }

  let parameters: BehaviorBindings;
  let listeners: string[];
  let geometry: Map<string, TrialSpriteGeometry>;
  let hits: Map<string, StudioSpriteHit>;
  let keyboard: StudioKeyboardState | undefined;
  let inputState: StudioInputState | undefined;
  let fields: StudioFieldState | undefined;
  let editShortCutsEnabled: boolean | undefined;
  let clock: StudioClock | undefined;
  let readClock: StudioClockReader | undefined;
  let readDate: ReturnType<typeof studioSystemDateReader> | undefined;
  let timerStartTick: number | undefined;
  let randomSeed: number | undefined;
  let floatPrecision: number | undefined;
  let traceSettings: StudioTraceSettings | undefined;
  let frameTempo: number | undefined;
  let authoredFrameTempo: number | undefined;
  function trialTempo(field: 'frameTempo' | 'authoredFrameTempo') {
    const value = input[field];
    if (value === undefined) return;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 1 || value > 3000)
      throw new TrialInputError(field, 'Use 1 to 3000 frames per second.');
    return value;
  }
  let itemDelimiter: string | undefined;
  let timers: StudioTimerSnapshot[] | undefined;
  let timeoutState: StudioTimeoutState | undefined;
  const child = studioInstanceCallback(program, event)?.definition;
  try {
    parameters = readParameters(input.parameters);
    listeners = listenerList(input.listenerSpriteIds);
    geometry = readSpriteGeometry(input.spriteGeometry);
    hits = readSpriteHits(input.spriteHits);
    inputState = trialInputState(
      input.inputState,
      event,
      !!(program.usesInputState || child?.usesPointer || child?.usesKeyActivity),
    );
    timers = readTimers(input.timers);
    if (input.timeoutState !== undefined) {
      const state = readObject(input.timeoutState, 'timeoutState');
      if (!isStudioTimeoutState(state))
        throw new TrialInputError(
          'timeoutState',
          `Enter whole ticks for the timeout length (1–${timeoutLimit}) and elapsed time (0–${timeoutLimit}), four boolean flags and a handler name or empty text.`,
        );
      timeoutState = state;
    } else if (program.usesTimeout) timeoutState = defaultStudioTimeoutState();
    if (input.traceSettings !== undefined) {
      if (!isStudioTraceSettings(input.traceSettings))
        throw new TrialInputError(
          'traceSettings',
          'Use a boolean trace flag, a traceLoad level of 0, 1 or 2 and a traceLogFile name of at most 128 UTF-16 units without control characters.',
        );
      traceSettings = input.traceSettings;
    }
    if (input.floatPrecision !== undefined) {
      if (!isStudioFloatPrecision(input.floatPrecision))
        throw new TrialInputError(
          'floatPrecision',
          'Use a whole float precision from -15 through 15.',
        );
      floatPrecision = input.floatPrecision;
    }
    if (input.randomSeed !== undefined) {
      if (!isStudioRandomSeed(input.randomSeed))
        throw new TrialInputError(
          'randomSeed',
          'Use a whole random seed from 0 through 4294967295.',
        );
      randomSeed = input.randomSeed;
    }
    if (input.clock !== undefined) {
      if (!isStudioClock(input.clock, event.tick))
        throw new TrialInputError(
          'clock',
          'Provide a playback origin in epoch milliseconds, a supported locale and a named time zone.',
        );
      clock = { ...input.clock };
    }
    if (input.timerStartTick !== undefined) {
      const tick = input.timerStartTick;
      if (typeof tick !== 'number' || !Number.isSafeInteger(tick) || tick < 0 || tick > event.tick)
        throw new TrialInputError(
          'timerStartTick',
          'Choose a whole tick between zero and the event tick.',
        );
      timerStartTick = tick;
    }
    frameTempo = trialTempo('frameTempo');
    authoredFrameTempo = trialTempo('authoredFrameTempo');
    if (input.itemDelimiter !== undefined) {
      if (!isStudioItemDelimiter(input.itemDelimiter))
        throw new TrialInputError(
          'itemDelimiter',
          'Use a single character or a tab as the item delimiter.',
        );
      itemDelimiter = input.itemDelimiter;
    }
    if (input.editShortCutsEnabled !== undefined) {
      if (typeof input.editShortCutsEnabled !== 'boolean')
        throw new TrialInputError(
          'editShortCutsEnabled',
          'Use true or false for Stage clipboard commands.',
        );
      editShortCutsEnabled = input.editShortCutsEnabled;
    }
    if (input.fields !== undefined) {
      if (!isStudioFieldState(input.fields))
        throw new TrialInputError(
          'fields',
          'Use a field focus and unique field values with valid text and zero-based UTF-16 selection offsets.',
        );
      fields = input.fields;
    } else if (child?.usesFields || program.fieldReaderEvents?.includes(event.kind)) {
      fields = { focus: 'score', values: [] };
    }
    keyboard = trialKeyboard(
      input.keyboard,
      event,
      !!(child?.usesKeyboard || program.keyboardReaderEvents?.includes(event.kind)),
    );
    if (keyboard && program.usesCommandModifier && !keyboard.commandModifier)
      keyboard = { ...keyboard, commandModifier: directorCommandModifier() };
  } catch (error) {
    if (!(error instanceof TrialInputError)) throw error;
    return { ok: false, stage: 'parameters', diagnostic: error.diagnostic, path: error.path };
  }
  const resolved = validateBehaviorBindings(program, parameters);
  if (!resolved.ok) return { ok: false, stage: 'parameters', diagnostic: resolved.error };
  const media = studioBehaviorMediaReferences(program);
  let catalog: ReturnType<typeof studioBehaviorMediaCatalog> | undefined;
  if (media.length) {
    const { project } = input;
    catalog = studioBehaviorMediaCatalog(project?.cast, project?.mediaAssets, project?.sprites);
    for (const entry of input.runtimeGifSamples ?? []) {
      const frames = catalog.gifMembers.get(entry.castId);
      if (frames) catalog.gifSprites.set(entry.spriteId, frames);
    }
    const issue = validateStudioBehaviorMedia(media, resolved.bindings, catalog, {
      scope: input.scope,
      spriteId: 'spriteId' in event ? event.spriteId : undefined,
      castId: 'castId' in event ? event.castId : undefined,
    });
    if (issue)
      return {
        ok: false,
        stage: 'parameters',
        diagnostic: issue.diagnostic,
        ...(issue.parameter && { path: `parameters.${issue.parameter}` }),
      };
  }

  const initialProperties = createBehaviorInstanceState(program);
  const initialGlobals = program.globals?.length
    ? createBehaviorGlobalState(program.globals)
    : undefined;
  const observedGeometry = new Map<string, TrialSpriteGeometry>();
  const observedHits: StudioSpriteHit[] = [];
  // A trace belongs to its captured project and camera. Never fill gaps in
  // a captured sample list from today's Cast or a different placement.
  const scene = input.project ?? { sprites: [], cast: [] };
  const samples = new Map<string, StudioPanoramaSample>();
  const camera = (spriteId: string) => {
    const prior = samples.get(spriteId);
    if (prior) return prior;
    const sample = input.panoramaSamples
      ? input.panoramaSamples.find((p) => p.spriteId === spriteId)
      : panoramaSample(
          scene,
          spriteId,
          'panoramaNode' in event && event.spriteId === spriteId
            ? {
                nodeId: event.panoramaNode,
                pan: event.pan,
                tilt: event.tilt,
                fieldOfView: event.fieldOfView,
                hotspotId: event.hotspotId,
              }
            : undefined,
        );
    if (sample) samples.set(spriteId, sample);
    return sample;
  };
  const result = runBehavior(program, resolved.bindings, event, {
    spriteDirectToStage: program.usesSpriteDirectToStage
      ? vectorStageReader(scene, (target) => {
          if (input.spriteDirectToStageSamples)
            return input.spriteDirectToStageSamples.find((s) =>
              typeof target === 'number' ? s.channel === target : s.spriteId === target,
            );
          if (typeof target !== 'string') return;
          const enabled = catalog?.vectorSprites.get(target);
          if (enabled !== undefined) return { spriteId: target, enabled };
        })
      : undefined,
    directToStage: (name) => {
      const target = authoredDirectToStage(catalog, name);
      if (!input.directToStageSamples) return target.enabled;
      const sample = input.directToStageSamples.find((s) => s.castId === target.castId);
      if (!sample) throw new Error(`No captured Direct to Stage value for “${name}”.`);
      return sample.enabled;
    },
    mediaTracks: mediaTrackReader(scene, (spriteId) => {
      if (input.mediaTrackSamples)
        return input.mediaTrackSamples.find((p) => p.spriteId === spriteId);
      const time = 'mediaKind' in event && event.spriteId === spriteId ? event.timeMs : 0;
      return defaultTrackSample(scene, spriteId, time);
    }),
    panorama: panoramaReader(scene, camera),
    bitmap: program.usesBitmaps ? new RuntimeBitmaps().begin(event.tick).apply : undefined,
    vector: program.usesVectors ? new RuntimeVectors().begin(event.tick).apply : undefined,
    state: initialProperties,
    globals: initialGlobals,
    globalDeclarations: program.globals,
    spriteMessageListeners: () => listeners,
    keyboard,
    inputState,
    fields,
    editShortCutsEnabled,
    itemDelimiter,
    systemDate: (tick) => {
      clock ??= captureStudioClock();
      readDate ??= studioSystemDateReader(clock);
      return readDate(tick);
    },
    clock: (tick, kind, format) => {
      clock ??= captureStudioClock();
      readClock ??= studioClockReader(clock);
      return readClock(tick, kind, format);
    },
    floatPrecision,
    onReadFloatPrecision: (precision) => {
      floatPrecision = precision;
    },
    traceSettings,
    onReadTraceSettings: (settings) => {
      traceSettings = settings;
    },
    randomSeed,
    onReadRandomSeed: (seed) => {
      randomSeed = seed;
    },
    timerStartTick,
    onReadTimer: () => {
      timerStartTick ??= 0;
    },
    frameTempo,
    authoredFrameTempo,
    onFrameTempoRead: () => {
      frameTempo ??= 30;
      authoredFrameTempo ??= 30;
    },
    onReadItemDelimiter: () => {
      itemDelimiter ??= ',';
    },
    onReadEditShortCutsEnabled: () => {
      editShortCutsEnabled ??= true;
    },
    timers,
    timeoutState,
    timerBindingId: input.timerBindingId,
    mediaCues: studioCueReader(
      () =>
        (catalog ??= studioBehaviorMediaCatalog(
          input.project?.cast,
          input.project?.mediaAssets,
          input.project?.sprites,
        )),
      (target) => {
        if (input.mediaCuePositions)
          return input.mediaCuePositions.find((p) => (p.channel ?? p.spriteId) === target);
        if (!('mediaKind' in event)) return;
        const { castId, timeMs, channel, spriteId } = event;
        if (event.mediaKind === 'audio')
          return target === channel ? { channel, castId, timeMs } : undefined;
        return target === spriteId ? { spriteId, castId, timeMs } : undefined;
      },
    ),
    spriteHit: (a, b) => {
      const hit = hits.get(a + ':' + b);
      if (hit) observedHits.push(hit);
      return hit;
    },
    spriteGeometry: (spriteId) => {
      const entry = geometry.get(spriteId);
      if (entry) observedGeometry.set(spriteId, entry);
      return entry;
    },
    budget: createBehaviorBudget(),
  });
  if (!result.ok) return { ok: false, stage: 'evaluate', diagnostic: result.error };
  // Run only the reached commands against a private transport so a trial
  // checks source lengths and the order of range edits without starting playback.
  const channelCommands = result.actions.filter(isChannelGifCommand);
  if (channelCommands.length && !catalog) catalog = studioBehaviorMediaCatalog(scene.cast);
  if (catalog || result.actions.some(isStudioPanoramaAction)) {
    const requested = new Set(channelCommands.map((command) => command.channel));
    const channels = new Map(
      (input.runtimeGifSamples ?? []).map((sample) => [
        sample.channel,
        { castId: sample.castId, spriteId: sample.spriteId as string | undefined },
      ]),
    );
    for (const channel of channels.keys()) requested.add(channel);
    const transport = input.project && new StudioMediaTransport(input.project);
    const members = new Map(input.project?.sprites.map(({ id, castId }) => [id, castId]));
    for (const action of result.actions) {
      try {
        if (isStudioPanoramaAction(action)) {
          if (action.kind === 'cancelNavigation') continue;
          const sample = camera(action.spriteId);
          if (!sample) throw new Error('Choose an active panorama sprite.');
          checkPanoramaAction(scene, action, sample);
          if (action.kind === 'setPanoramaNode')
            samples.set(action.spriteId, panoramaNodeSample(scene, sample, action.value));
          continue;
        }
        if (!catalog) continue;
        // Numeric controls address the occupant at this point in the
        // handler. Binding/event targets refer to the original sprite ID.
        if (
          (action.kind === 'placeSprite' ||
            action.kind === 'placeVector' ||
            action.kind === 'placeBitmap' ||
            action.kind === 'removeSprite') &&
          requested.has(action.channel)
        ) {
          const before = channels.get(action.channel);
          const member =
            action.kind === 'placeSprite' ? resolveRuntimeMember(scene, action.member) : undefined;
          if (before && before.castId !== member?.id) {
            if (before.spriteId) catalog.gifSprites.delete(before.spriteId);
            channels.delete(action.channel);
          }
          if (member?.content.kind === 'animatedGif' && member.id !== before?.castId)
            channels.set(action.channel, { castId: member.id, spriteId: undefined });
          continue;
        }
        if (isChannelGifCommand(action)) {
          const target = channels.get(action.channel);
          const count = target && catalog.gifMembers.get(target.castId);
          if (!count)
            throw new Error(
              'Place an animated GIF in runtime channel ' + action.channel + ' first.',
            );
          if (action.kind === 'setChannelGifFrame' && action.frame >= count)
            throw new Error(`Choose a GIF frame from 0 to ${count - 1}.`);
          continue;
        }
        if (isStudioGifCommand(action)) {
          const count = catalog.gifSprites.get(action.spriteId);
          if (!count) throw new Error('Choose an animated GIF sprite for “event.spriteId”.');
          if (action.kind === 'setGifFrame' && action.frame >= count)
            throw new Error(`Choose a GIF frame from 0 to ${count - 1}.`);
          continue;
        }
        if (!isMediaAction(action)) continue;
        if ('spriteId' in action) {
          if (!catalog.videoSprites.has(action.spriteId))
            throw new Error('Choose a video sprite for “event.spriteId”.');
          if (action.kind === 'setTrackEnabled') {
            transport?.selectTrack(
              action.spriteId,
              members.get(action.spriteId)!,
              action.track,
              action.enabled,
              0,
            );
            continue;
          }
          transport?.video(action, 0, members.get(action.spriteId), () => ({ frame: 0, rate: 0 }));
        } else transport?.sound(action, 0);
      } catch (error) {
        return {
          ok: false,
          stage: 'evaluate',
          diagnostic: {
            code: 'binding',
            line: action.line,
            column: action.column,
            message: error instanceof Error ? error.message : String(error),
          },
        };
      }
    }
  }
  return {
    ok: true,
    event,
    parameters: resolved.bindings,
    ...(result.listenerSpriteIds && { listenerSpriteIds: result.listenerSpriteIds }),
    ...(keyboard && { keyboard }),
    ...(inputState && { inputState }),
    ...(fields && { fields }),
    ...(itemDelimiter !== undefined && { itemDelimiter }),
    ...(clock && { clock }),
    ...(timerStartTick !== undefined && { timerStartTick }),
    ...(randomSeed !== undefined && { randomSeed }),
    ...(result.nextRandomSeed !== undefined && { nextRandomSeed: result.nextRandomSeed }),
    ...(floatPrecision !== undefined && { floatPrecision }),
    ...(result.nextFloatPrecision !== undefined && {
      nextFloatPrecision: result.nextFloatPrecision,
    }),
    ...(traceSettings && { traceSettings }),
    ...(result.nextTraceSettings && { nextTraceSettings: result.nextTraceSettings }),
    ...(frameTempo !== undefined && { frameTempo }),
    ...(authoredFrameTempo !== undefined && { authoredFrameTempo }),
    ...(editShortCutsEnabled !== undefined && { editShortCutsEnabled }),
    ...(timers && { timers }),
    ...(timeoutState && { timeoutState }),
    ...(observedGeometry.size > 0 && { spriteGeometry: [...observedGeometry.values()] }),
    ...(observedHits.length > 0 && { spriteHits: observedHits }),
    ...(result.propagation && { propagation: result.propagation }),
    initialProperties,
    properties: result.state ?? initialProperties,
    ...(initialGlobals && { initialGlobals, globals: result.globals ?? initialGlobals }),
    // The Studio-only compiler admits only Studio effects in this program.
    effects: result.actions as BehaviorStudioAction[],
    ...(result.output && { output: result.output }),
    ...(result.outputTruncated && { outputTruncated: true }),
    ...(result.continuation && { suspendedAtLine: result.actions.at(-1)!.line }),
    handler,
  };
}
