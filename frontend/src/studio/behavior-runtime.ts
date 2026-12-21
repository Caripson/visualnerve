import { directorCommandModifier } from '../behaviors/director-keys';
import {
  captureStudioClock,
  studioClockReader,
  type StudioClock,
  type StudioClockReader,
} from './clock';
import { studioSystemDateReader } from '../behaviors/date-values';
import {
  initialStudioInputState,
  sampleStudioPointer,
  type StudioInputState,
  type StudioPointerHit,
} from '../behaviors/input-state';
import {
  BehaviorPanorama,
  panoramaReader,
  samplePanoramaLayout,
  spritePanoramaKinds,
  type PanoramaCallback,
  type StudioPanoramaSample,
} from './behavior-panorama';
import {
  isStudioPanoramaIntent,
  type StudioPanoramaIntent,
  type StudioPanoramaState,
} from './panorama';
import { isStudioGifCommand, isChannelGifCommand, targetChannelGif } from './behavior-media';
import {
  authoredDirectToStage,
  vectorStageReader,
  type StudioDirectToStage,
  type StudioSpriteDirectToStage,
  type StudioVectorStageSample,
} from './behavior-direct-to-stage';
import {
  mediaTrackReader,
  trackNumberValid,
  type StudioTrackSample,
  type StudioTrackIntent,
} from './media-tracks';
import { studioCueReader, type StudioMediaCueSample } from './media-cue-readers';
import { isMediaAction, StudioMediaTransport, type StudioMediaSnapshot } from './media-transport';
import { studioScoreFrameTicks, studioScoreTicksPerSecond } from './score-tempo';
import { activeScoreEffects, isStudioScoreEffectEnabled } from './score-effects';
import { RuntimeBitmaps, type RuntimeBitmap } from './runtime-bitmaps';
import { RuntimeVectors, type RuntimeVector } from './runtime-vectors';
import { RuntimeSprites, runtimeTransform, type RuntimeSprite } from './runtime-sprites';
import { behaviorDocumentLimits, type BehaviorDefinition } from '../behaviors/document';
import {
  behaviorHandlerLocation,
  compileStudioBehavior,
  createBehaviorBudget,
  createBehaviorGlobalState,
  createBehaviorInstanceState,
  runBehavior,
  isStudioPanoramaAction,
  type StudioPanoramaAction,
  sameBehaviorGlobal,
  studioInstanceCallback,
  studioPointerPhasesForProgram,
  studioTimerInstanceReadsKeys,
  validateBehaviorBindings,
  type BehaviorBindings,
  type BehaviorContinuation,
  type BehaviorDiagnostic,
  type BehaviorInstanceState,
  type BehaviorLocation,
  type BehaviorOutput,
  type BehaviorProgram,
  type BehaviorProperty,
  type BehaviorStudioAction,
  type BehaviorStudioEvent,
  type StudioDrawingAction,
  type StudioPlacementAction,
  type StudioBitmapAction,
  type StudioFieldState,
  type StudioFieldValue,
  type StudioKeyData,
  type StudioKeyboardState,
  type StudioMessagePayload,
  type StudioMessagePropagation,
  type StudioPointerData,
  type StudioSpriteActivationInput,
  type StudioSpriteGeometry,
  type StudioSpriteHit,
} from '../behaviors/language';
import {
  BEHAVIOR_LIMITS,
  BEHAVIOR_STUDIO_VERSION,
  defaultPrimaryScripts,
  type StudioPrimaryScripts,
  type StudioPrimarySlot,
  STUDIO_DRAWING_LIMIT,
  STUDIO_DEFAULT_FLOAT_PRECISION,
  type StudioTraceSettings,
  STUDIO_OUTPUT_LIMITS,
  isStudioKeyEvent,
  isStudioMediaEvent,
  isStudioPanoramaEvent,
  isStudioPointerEvent,
  type StudioPointerPhase,
  type StudioPositionEventKind,
} from '../behaviors/language-contract';
import { studioScriptClosure } from '../behaviors/studio-scripts';
import { StorageError } from '../model/errors';
import type { StudioStageFieldIntent } from '../simulation/protocol';
import { BoundedRing } from '../simulation/ring';
import {
  compileStudioBehaviorHostChecks,
  createStudioBehaviorHostCatalog,
} from './behavior-host-validation';
import { studioBehaviorStatements, validateStudioMessageTargets } from './behavior-references';
import {
  fitStudioSpriteRect,
  measureStudioSprite,
  moveStudioSprite,
  type StudioSpriteLayout,
} from './behavior-sprite-geometry';
import {
  studioBehaviorInstances,
  studioTrackProperties,
  supportsStudioColorAnimation,
  type StudioTrackProperty,
  type ScoreSpan,
  type StudioBehaviorInstance,
  type StudioCastBehaviorInstance,
  type StudioFrameBehaviorInstance,
  type StudioMovieBehaviorInstance,
  type StudioProjectV1,
  type StudioSceneBehaviorInstance,
} from './document';
import {
  isStudioClipboardEdit,
  isStudioClipboardKey,
  studioFieldCutKeys,
  studioFieldInsertKeys,
  type FieldKey,
} from './field-input';
import { studioFieldDependencies } from './behavior-reference-remap';
import { spriteCorners } from './sprite-quad';
import { validTextQuad } from '../behaviors/text-points';
import { StudioFields, type StudioFieldSnapshot } from './field-runtime';
import { studioSpanCastFrameAt } from './keyframes';
import type { StudioPhysicsCommand } from './physics-definition';
import type { StudioPhysicsContact } from './physics-runtime';
import { isScoreNavigation } from './score-runtime';
import type {
  StudioScoreScriptAction,
  StudioScoreScriptControl,
  StudioScoreArrival,
  StudioScoreNavigation,
  StudioScorePosition,
  StudioScoreSnapshot,
  StudioScoreProjection,
} from './score-runtime';
import { isSpriteEdgeOn, registeredTransform } from './sprite-registration';
import { studioCastFrameTransform } from './sprite-properties';
import { createSpriteHitTest } from './sprite-hits';
import { ScorePuppets, type StudioPuppetChannel } from './score-puppets';
import {
  isStudioTimerAction,
  StudioTimers,
  type StudioInactivitySnapshot,
  type StudioTimerSnapshot,
} from './timers';
import type { StudioTimeoutState } from '../behaviors/timeout-state';

export type StudioBehaviorSource = Pick<BehaviorDefinition, 'id' | 'name' | 'version' | 'source'>;
export type { StudioPhysicsCommand } from './physics-definition';
export type { StudioSpriteActivationInput } from '../behaviors/language';

export interface StudioPhysicsContactCause {
  contact: StudioPhysicsContact;
  depth: number;
}

export interface StudioPhysicsContactSignal {
  signal: string;
  cause: StudioPhysicsContactCause;
}

export interface StudioSpriteMessageSignal {
  signal: string;
  depth: number;
  cause?: StudioPhysicsContactCause;
}

export const studioBehaviorBindingLimit = behaviorDocumentLimits.bindings;

/** Pin each reachable saved v4 source once, in library order. Drafts never enter a run. */
export function captureStudioBehaviorSources(
  project: StudioProjectV1,
  definitions: readonly StudioBehaviorSource[],
): StudioBehaviorSource[] {
  const roots = studioBehaviorInstances(activeScoreEffects(project))
    .filter(({ enabled }) => enabled)
    .map(({ definitionId }) => definitionId);
  if (!roots.length) return [];
  const studio = definitions.filter(({ version }) => version === BEHAVIOR_STUDIO_VERSION);
  const used = studioScriptClosure(studio, roots);
  return studio
    .filter(({ id }) => used.has(id))
    .map(({ id, version, name, source }) => ({
      id,
      version,
      name,
      source,
    }));
}

type StudioBehaviorAdmissionTarget =
  | ({ scope: 'sprite' } & Pick<StudioBehaviorInstance, 'spriteId' | 'spanId'>)
  | ({ scope: 'cast' } & Pick<StudioCastBehaviorInstance, 'castId'>)
  | ({ scope: 'frame' } & Pick<StudioFrameBehaviorInstance, 'sceneId' | 'frame'>)
  | { scope: 'movie' }
  | ({ scope: 'scene' } & Pick<StudioSceneBehaviorInstance, 'sceneId'>);

interface CompiledStudioBehavior {
  source: StudioBehaviorSource;
  program: BehaviorProgram;
  parameters: BehaviorBindings;
  needsPhysics: boolean;
}

export type CompiledStudioBehaviorBinding = CompiledStudioBehavior &
  (
    | { scope: 'sprite'; binding: StudioBehaviorInstance }
    | { scope: 'cast'; binding: StudioCastBehaviorInstance }
    | { scope: 'frame'; binding: StudioFrameBehaviorInstance }
    | { scope: 'movie'; binding: StudioMovieBehaviorInstance }
    | { scope: 'scene'; binding: StudioSceneBehaviorInstance }
  );

const admissionCodes = {
  'invalid-source': 'STUDIO_BEHAVIOR_INVALID_SOURCE',
  'invalid-parameters': 'STUDIO_BEHAVIOR_INVALID_PARAMETERS',
  'binding-limit': 'STUDIO_BEHAVIOR_BINDING_LIMIT',
} as const;

export class StudioBehaviorAdmissionError extends StorageError {
  readonly code: (typeof admissionCodes)[keyof typeof admissionCodes];
  readonly bindingId: string;
  readonly definitionId: string;
  readonly issues: {
    path: string;
    code: string;
    message: string;
    line?: number;
    column?: number;
  }[];

  constructor(
    readonly reason: keyof typeof admissionCodes,
    binding: StudioMovieBehaviorInstance,
    readonly target: StudioBehaviorAdmissionTarget,
    source: StudioBehaviorSource,
    path: string,
    readonly diagnostic?: BehaviorDiagnostic,
  ) {
    const place =
      target.scope === 'movie'
        ? 'movie'
        : target.scope === 'scene'
          ? `scene ${target.sceneId}`
          : target.scope === 'frame'
            ? `scene ${target.sceneId}, frame ${target.frame}`
            : target.scope === 'cast'
              ? `Cast member ${target.castId}`
              : `sprite ${target.spriteId}${target.spanId ? `, span ${target.spanId}` : ''}`;
    const detail = diagnostic
      ? `Source ${diagnostic.line}:${diagnostic.column}. ${diagnostic.message}`
      : `Studio allows up to ${studioBehaviorBindingLimit} enabled Behavior bindings per run.`;
    super(
      422,
      `Behavior “${source.name}” (definition ${source.id}), binding ${binding.id} on ${place}. ${detail}`,
    );
    this.code = admissionCodes[reason];
    this.bindingId = binding.id;
    this.definitionId = source.id;
    this.issues = [
      {
        path,
        code: this.code,
        message: this.message,
        ...(diagnostic && { line: diagnostic.line, column: diagnostic.column }),
      },
    ];
  }
}

type StudioBehaviorProject = Pick<
  StudioProjectV1,
  | 'cast'
  | 'mediaAssets'
  | 'behaviorInstances'
  | 'castBehaviors'
  | 'disabledScoreEffects'
  | 'frameBehaviors'
  | 'movieBehaviors'
  | 'sceneBehaviors'
  | 'sprites'
  | 'physics'
  | 'bodies'
  | 'exploreControls'
>;

/** Validate the enabled attachments for supplied v4 sources in their saved execution order. */
export function compileStudioBehaviorBindings(
  project: StudioBehaviorProject,
  sources: readonly StudioBehaviorSource[],
): CompiledStudioBehaviorBinding[] {
  return compileStudioBehaviorPlan(project, sources).bindings;
}

export function compileStudioBehaviorPlan(
  project: StudioBehaviorProject,
  sources: readonly StudioBehaviorSource[],
) {
  const compiled: CompiledStudioBehaviorBinding[] = [];
  if (!sources.length) return { bindings: compiled, globals: [] };
  const globals = new Map<
    string,
    { declaration: BehaviorProperty; source: StudioBehaviorSource }
  >();
  const definitions = new Map(sources.map((source) => [source.id, source]));
  const programs = new Map<
    string,
    { program: BehaviorProgram; hostChecks: ReturnType<typeof compileStudioBehaviorHostChecks> }
  >();
  const sprites = new Set(project.sprites.map(({ id }) => id));
  const hostCatalog = createStudioBehaviorHostCatalog(project);

  function compileBinding(
    binding: StudioMovieBehaviorInstance,
    target: StudioBehaviorAdmissionTarget,
    index: number,
  ): CompiledStudioBehavior | undefined {
    if (!binding.enabled) return;
    const source = definitions.get(binding.definitionId);
    // Older and intentionally uncaptured sources remain inert.
    if (source?.version !== BEHAVIOR_STUDIO_VERSION) return;
    const collection = target.scope === 'sprite' ? 'behaviorInstances' : `${target.scope}Behaviors`;
    const path = `diagram.settings.studio.${collection}.${index}`;
    if (compiled.length >= studioBehaviorBindingLimit)
      throw new StudioBehaviorAdmissionError('binding-limit', binding, target, source, path);

    const key = `${target.scope}:${source.id}`;
    let cached = programs.get(key);
    if (!cached) {
      const result = compileStudioBehavior(source.source, source.version, target.scope, sources);
      if (!result.ok)
        throw new StudioBehaviorAdmissionError(
          'invalid-source',
          binding,
          target,
          source,
          `${path}.definitionId`,
          result.error,
        );
      const { program } = result;
      for (const declaration of program.globals ?? []) {
        const { name, line, column } = declaration;
        const prior = globals.get(name);
        if (prior && sameBehaviorGlobal(prior.declaration, declaration)) continue;
        if (prior || globals.size >= BEHAVIOR_LIMITS.globals)
          throw new StudioBehaviorAdmissionError(
            'invalid-source',
            binding,
            target,
            source,
            `${path}.definitionId`,
            {
              line,
              column,
              code: prior ? 'binding' : 'limit',
              message: prior
                ? `Global “${name}” must have the same type and initial value as in “${prior.source.name}”.`
                : `Studio allows up to ${BEHAVIOR_LIMITS.globals} distinct globals per run.`,
            },
          );
        globals.set(name, { declaration, source });
      }
      cached = { program, hostChecks: compileStudioBehaviorHostChecks(program) };
      programs.set(key, cached);
    }

    const { program, hostChecks } = cached;
    const parameters = validateBehaviorBindings(program, binding.parameters);
    if (!parameters.ok)
      throw new StudioBehaviorAdmissionError(
        'invalid-parameters',
        binding,
        target,
        source,
        `${path}.parameters`,
        parameters.error,
      );
    const recipient = validateStudioMessageTargets(program, parameters.bindings, sprites);
    if (recipient)
      throw new StudioBehaviorAdmissionError(
        'invalid-parameters',
        binding,
        target,
        source,
        `${path}.parameters.${recipient.name}`,
        recipient.diagnostic,
      );
    const hostIssue = hostChecks.validate(parameters.bindings, hostCatalog, target);
    if (hostIssue) {
      const field = hostIssue.parameter ? `parameters.${hostIssue.parameter}` : 'definitionId';
      throw new StudioBehaviorAdmissionError(
        'invalid-parameters',
        binding,
        target,
        source,
        `${path}.${field}`,
        hostIssue.diagnostic,
      );
    }
    return {
      source,
      program,
      parameters: parameters.bindings,
      needsPhysics: hostChecks.needsPhysics,
    };
  }

  for (const [index, binding] of (project.behaviorInstances ?? []).entries()) {
    const { spriteId, spanId } = binding;
    const result = compileBinding(binding, { scope: 'sprite', spriteId, spanId }, index);
    if (result) compiled.push({ scope: 'sprite', binding, ...result });
  }
  const frames = isStudioScoreEffectEnabled(project, 'frameCode')
    ? project.frameBehaviors
    : undefined;
  for (const [index, binding] of (frames ?? []).entries()) {
    const { sceneId, frame } = binding;
    const result = compileBinding(binding, { scope: 'frame', sceneId, frame }, index);
    if (result) compiled.push({ scope: 'frame', binding, ...result });
  }
  for (const [index, binding] of (project.movieBehaviors ?? []).entries()) {
    const result = compileBinding(binding, { scope: 'movie' }, index);
    if (result) compiled.push({ scope: 'movie', binding, ...result });
  }
  for (const [index, binding] of (project.sceneBehaviors ?? []).entries()) {
    const result = compileBinding(binding, { scope: 'scene', sceneId: binding.sceneId }, index);
    if (result) compiled.push({ scope: 'scene', binding, ...result });
  }
  for (const [index, binding] of (project.castBehaviors ?? []).entries()) {
    const result = compileBinding(binding, { scope: 'cast', castId: binding.castId }, index);
    if (result) compiled.push({ scope: 'cast', binding, ...result });
  }
  return {
    bindings: compiled,
    globals: Array.from(globals.values(), ({ declaration }) => declaration),
  };
}

export type StudioBehaviorScoreIntent =
  | { kind: 'signal'; signal: string }
  | StudioScoreScriptAction;
type ScoreOutput = string | StudioScoreScriptAction;
const scoreCommands = {
  holdScore: 'hold',
  playScore: 'resume',
  stepScoreForward: 'step-forward',
  stepScoreBackward: 'step-backward',
} as const;
type DeliveryEffect =
  | StudioSpriteMessageSignal
  | (StudioScoreScriptAction & {
      depth?: number;
      cause?: StudioPhysicsContactCause;
    });
type TempoSample = { frameTempo: number; authoredFrameTempo: number };

function deliveryEffects(actions: readonly StudioBehaviorScoreIntent[]): DeliveryEffect[] {
  return actions.map((effect) =>
    effect.kind === 'signal' ? { signal: effect.signal, depth: 1 } : effect,
  );
}

export interface StudioSpriteOpacity {
  spriteId: string;
  spanId: string;
  instanceId: string;
  percent: number;
}

export interface StudioSpriteColor {
  spriteId: string;
  spanId: string;
  instanceId: string;
  color: string;
}

export interface StudioSpritePositionOverride {
  spriteId: string;
  spanId: string;
  instanceId: string;
  xPx: number;
  yPx: number;
  widthPx?: number;
  heightPx?: number;
  constraintId?: string;
}

export interface StudioSpriteHighlight {
  spriteId: string;
  spanId: string;
  instanceId: string;
  color: string;
  untilTick: number;
}

export interface StudioBehaviorProperties {
  instanceId: string;
  spriteId?: string;
  spanId?: string;
  values: BehaviorInstanceState;
}

export interface StudioBehaviorFault extends BehaviorLocation {
  instanceId: string;
  definitionId: string;
  name: string;
  event: BehaviorStudioEvent;
  message: string;
}

/** Kept on the private Score return stack. Bindings and globals remain live. */
export interface StudioSequenceContinuation extends BehaviorLocation {
  instanceId: string;
  event: BehaviorStudioEvent;
  execution: BehaviorContinuation;
}

export type RuntimeGifSample = Pick<RuntimeSprite, 'channel' | 'spriteId' | 'castId'>;

export interface StudioBehaviorTrace extends BehaviorLocation {
  runtimeGifSamples?: readonly RuntimeGifSample[];
  resumedFromLine?: number;
  clock?: StudioClock;
  timerStartTick?: number;
  randomSeed?: number;
  floatPrecision?: number;
  traceSettings?: StudioTraceSettings;
  frameTempo?: number;
  authoredFrameTempo?: number;
  instanceId: string;
  definitionId: string;
  name: string;
  event: BehaviorStudioEvent;
  outcome: 'handled' | 'applied' | 'conflict' | 'error';
  detail?: string;
  listenerSpriteIds?: readonly string[];
  timeoutState?: StudioTimeoutState;
  timers?: readonly StudioTimerSnapshot[];
  directToStageSamples?: readonly StudioDirectToStage[];
  spriteDirectToStageSamples?: readonly StudioVectorStageSample[];
  mediaTrackSamples?: readonly StudioTrackSample[];
  mediaCuePositions?: readonly StudioMediaCueSample[];
  panoramaSamples?: StudioPanoramaSample[];
  inputState?: StudioInputState;
  spriteGeometry?: (StudioSpriteGeometry & { spriteId: string })[];
  spriteHits?: StudioSpriteHit[];
  keyboard?: StudioKeyboardState;
  fields?: StudioFieldState;
  editShortCutsEnabled?: boolean;
  itemDelimiter?: string;
  propagation?: StudioMessagePropagation;
  message?: StudioSpriteMessageTrace;
  timerOutcome?: 'inactive' | 'unhandled' | 'limit';
}

interface StudioSpriteMessage {
  name: string;
  payload?: StudioMessagePayload;
  args?: StudioMessagePayload[];
  recipientSpriteId: string;
  senderSpriteId: string;
  senderBindingId: string;
  sequence: number;
  sentTick: number;
  dueTick: number;
}

interface EventDelivery {
  navigation?: { cancelled: boolean; current: () => boolean };
  message?: StudioSpriteMessage;
  handled: boolean;
  consumed?: boolean;
  propagation?: StudioMessagePropagation;
}

export interface StudioSpriteMessageTrace extends StudioSpriteMessage {
  outcome: 'queued' | 'beyond-horizon' | 'inactive' | 'unhandled' | 'handled' | 'faulted';
}

export interface StudioSpriteMessageProposal {
  name: string;
  payload?: StudioMessagePayload;
  args?: StudioMessagePayload[];
  recipientSpriteIds: readonly string[];
  senderSpriteId: string;
  delayTicks: number;
  depth: number;
  contactCause?: StudioPhysicsContactCause;
  source: Omit<
    StudioBehaviorTrace,
    'outcome' | 'detail' | 'message' | 'propagation' | 'timerOutcome'
  >;
}

export interface PendingStudioSpriteMessage {
  message: StudioSpriteMessage;
  source: StudioSpriteMessageProposal['source'];
  depth: number;
  contactCause?: StudioPhysicsContactCause;
}

export type StudioDrawing = Exclude<StudioDrawingAction, { kind: 'eraseDrawing' }>;

export interface StudioMessageLine extends BehaviorOutput {
  sequence: number;
  name: string;
  definitionId?: string;
  instanceId?: string;
  arrivalOrdinal?: number;
  event: BehaviorStudioEvent['kind'];
  sceneId: string;
  frame: number;
  tick: number;
  truncated?: true;
}

export interface StudioBehaviorSnapshot {
  output?: StudioMessageLine[];
  directToStage?: StudioDirectToStage[];
  spriteDirectToStage?: StudioSpriteDirectToStage[];
  panoramas?: StudioPanoramaState[];
  media?: StudioMediaSnapshot;
  drawings?: StudioDrawing[];
  runtimeSprites?: RuntimeSprite[];
  runtimeBitmaps?: RuntimeBitmap[];
  runtimeVectors?: RuntimeVector[];
  puppetChannels?: StudioPuppetChannel[];
  moveableSprites?: string[];
  spriteOpacity: StudioSpriteOpacity[];
  spriteColor: StudioSpriteColor[];
  spritePosition?: StudioSpritePositionOverride[];
  spriteHighlights?: StudioSpriteHighlight[];
  instanceProperties: StudioBehaviorProperties[];
  globals?: BehaviorInstanceState;
  timers?: StudioTimerSnapshot[];
  timeoutState?: StudioTimeoutState;
  inactivity?: StudioInactivitySnapshot;
  /** An empty ID admits the Stage background and every known placement. */
  pointerTargets?: string[];
  observePointer?: boolean;
  observeFieldScroll?: boolean;
  observeKeyActivity?: boolean;
  primaryScripts?: StudioPrimaryScripts;
  inputState?: StudioInputState;
  pointerPhases?: StudioPointerPhase[];
  /** Exact focus targets. An empty ID enables the Stage itself. */
  keyTargets?: string[];
  keyboard?: StudioKeyboardState;
  fields?: StudioFieldSnapshot;
  editShortCutsEnabled?: boolean;
  itemDelimiter?: string;
  timerStartTick?: number;
  randomSeed?: number;
  floatPrecision?: number;
  traceSettings?: StudioTraceSettings;
  trace: StudioBehaviorTrace[];
}

interface ActiveBinding extends Omit<CompiledStudioBehavior, 'needsPhysics'> {
  binding: Pick<StudioBehaviorInstance, 'id' | 'spanId'>;
  state: BehaviorInstanceState;
  spriteId?: string;
  fieldKeysOnly?: true;
}

function textPointTargets(bindings: CompiledStudioBehaviorBinding[]) {
  let ids: Set<string> | undefined;
  const resolve = new Map<BehaviorProgram, ReturnType<typeof studioFieldDependencies>>();
  for (const { program, parameters } of bindings) {
    if (!program.usesTextPoints) continue;
    const read = resolve.get(program) ?? studioFieldDependencies(program);
    resolve.set(program, read);
    const refs = read(parameters);
    if (refs.allTextPoints) return 'all' as const;
    ids ??= new Set();
    for (const id of refs.pointIds ?? []) ids.add(id);
  }
  return ids;
}

function matchesSpan({ binding }: ActiveBinding, spanId: string | undefined) {
  return binding.spanId === undefined || binding.spanId === spanId;
}

const traceRows = 1_024;
const handlersPerTick = 256;
const frameKey = (sceneId: string, frame: number) => `${sceneId}:${frame}`;
const contactEvents = {
  begin: 'spriteContactBegin',
  impact: 'spriteContactImpact',
  end: 'spriteContactEnd',
} as const;

function register<K, V>(index: Map<K, V[]>, key: K, value: V) {
  const entries = index.get(key);
  if (entries) entries.push(value);
  else index.set(key, [value]);
}

export type StudioDebugObserver = (
  identity: { instanceId: string; definitionId: string },
  event: BehaviorStudioEvent,
) => import('../behaviors/debug-types').BehaviorDebugHook;

/** Evaluates events and schedules callbacks against the captured Studio clock. */
export class StudioBehaviorRuntime {
  /** Installed only while the editor is advancing a watched run. */
  debugObserver?: StudioDebugObserver;
  readonly timers = new StudioTimers();
  private readonly directToStage = new Map<string, boolean>();
  private readonly spriteDirectToStage = new Map<string, boolean>();
  readonly runtimeSprites: RuntimeSprites;
  private readonly runtimeBitmaps: RuntimeBitmaps;
  private readonly runtimeVectors: RuntimeVectors;
  readonly puppets: ScorePuppets;
  private authored?: StudioScoreProjection;
  private liveSpanIds?: readonly string[];
  private liveOrdinal = 0;
  private readonly sprites = new Map<string, ActiveBinding[]>();
  private readonly activations = new Map<string, ActiveBinding[]>();
  private readonly steps = new Map<string, ActiveBinding[]>();
  private readonly untimedSteps: string[] = [];
  private readonly listeners = new Map<string, ActiveBinding[]>();
  private readonly castBySprite = new Map<string, string>();
  private readonly sequenceSprites = new Set<string>();
  private readonly castListeners = new Map<string, ActiveBinding[]>();
  private readonly frameListeners = new Map<string, ActiveBinding[]>();
  private readonly movieListeners: ActiveBinding[] = [];
  private readonly untimedListeners: string[] = [];
  private readonly primaryPointers: ActiveBinding[] = [];
  private readonly namedPrimaries = {
    primaryKey: new Map<string, ActiveBinding[]>(),
    primaryPointer: new Map<string, ActiveBinding[]>(),
  };
  private primaryScripts?: StudioPrimaryScripts;
  private readonly spritePointers = new Map<string, ActiveBinding[]>();
  private readonly castPointers = new Map<string, ActiveBinding[]>();
  private readonly framePointers = new Map<string, ActiveBinding[]>();
  private readonly moviePointers: ActiveBinding[] = [];
  private readonly pointerTargets = new Set<string>();
  private readonly pointerPhases = new Set<StudioPointerPhase>();
  private readonly releaseSelectors = new Set<string | undefined>();
  readonly observePointer: boolean = false;
  readonly observeKeyActivity: boolean = false;
  private inputState?: StudioInputState;
  private readonly primaryKeys: ActiveBinding[] = [];
  private readonly spriteKeys = new Map<string, ActiveBinding[]>();
  private readonly castKeys = new Map<string, ActiveBinding[]>();
  // Only a broad castKey listener makes arbitrary artwork focusable. Text
  // fields are already registered independently of their current edit mode.
  private readonly artworkCastKeys = new Set<string>();
  private readonly frameKeys = new Map<string, ActiveBinding[]>();
  private readonly movieKeys: ActiveBinding[] = [];
  private readonly keyTargets = new Set<string>();
  private readonly frameReaders = new Set<string>();
  private readonly sceneReaders = new Set<string>();
  private readonly spriteReaders = new Map<string, ActiveBinding[]>();
  private readonly castReaders = new Set<string>();
  private readonly keyPlacements: string[] = [];
  private activeKeyPlacements?: { targets: Set<string>; reader: boolean };
  private movieReader = false;
  private liveSceneId = '';
  private keyboard?: StudioKeyboardState;
  editShortCutsEnabled = true;
  private itemDelimiter = ',';
  private timerStartTick = 0;
  private randomSeed?: number;
  private floatPrecision?: number;
  private traceSettings?: StudioTraceSettings;
  private unseenCast?: Map<string, string>;
  private readClock?: StudioClockReader;
  private readDate?: ReturnType<typeof studioSystemDateReader>;
  private hitTextRevision?: number;
  readonly fields: StudioFields;
  private readonly textCasts = new Set<string>();
  private readonly fixedColorCasts = new Set<string>();
  private readonly movie: ActiveBinding[] = [];
  private readonly namedTimeouts = new Map<string, ActiveBinding[]>();
  private readonly childOwners = new Map<string, ActiveBinding>();
  private readonly scenes = new Map<string, ActiveBinding[]>();
  private readonly framePreparations = new Map<string, ActiveBinding[]>();
  private readonly frames = new Map<string, ActiveBinding[]>();
  private readonly navigableExits = new Set<string>();
  private readonly sceneLengths = new Map<string, number>();
  private exitedOrdinal?: number;
  private readonly frameExits = new Map<string, ActiveBinding[]>();
  private readonly spans: Map<string, ScoreSpan>;
  private readonly bodyBySprite = new Map<string, string>();
  private readonly spritesByBody = new Map<string, string[]>();
  private readonly absentBodies: Set<string>;
  private readonly scheduledSprites: ReadonlySet<string>;
  private readonly keyframedProperties: Map<StudioTrackProperty, Set<string>>;
  private readonly modelBoundProperties = new Map<string, string>();
  private readonly activeById = new Map<string, ActiveBinding>();
  private readonly propertyBindings: ActiveBinding[] = [];
  private readonly globalDeclarations: readonly BehaviorProperty[];
  private globals?: BehaviorInstanceState;
  private readonly activeSpans = new Map<string, string>();
  private readonly opacity = new Map<string, StudioSpriteOpacity>();
  private readonly color = new Map<string, StudioSpriteColor>();
  private readonly positions = new Map<string, StudioSpritePositionOverride>();
  private readonly moveable = new Set<string>();
  private readonly moveableTargets = new Set<string>();
  drag?: {
    spriteId: string;
    spanId: string;
    pointerType: StudioPointerData['pointerType'];
    startX: number;
    startY: number;
    xPx: number;
    yPx: number;
    before?: StudioSpritePositionOverride;
  };
  private readonly spriteHit: ReturnType<typeof createSpriteHitTest>;
  private readonly spritePivots = new Map<string, NonNullable<StudioSpriteLayout['pivot']>>();
  private readonly transforms = new Map<string, StudioSpriteLayout['transform']>();
  private readonly edgeOnSprites = new Set<string>();
  private liveFrame = 0;
  private readonly panoramas = new Map<string, BehaviorPanorama>();
  gifs?: ReturnType<typeof import('./score-gifs').createScoreGifs>;
  private media?: StudioMediaTransport;
  private observeMedia = false;
  private readonly castMedia = new Map<string, ActiveBinding[]>();
  private readonly frameMedia = new Map<string, ActiveBinding[]>();
  private readonly scoreWaitSpans = new Set<string>();
  private readonly mediaChannels = new Map<string, number>();
  private readonly highlights = new Map<string, StudioSpriteHighlight>();
  // Map keeps painting order stable when a handler redraws a named object.
  private readonly drawings = new Map<string, StudioDrawing>();
  // Unrelated frame and input activity must not evict put messages.
  private readonly output = new BoundedRing<StudioMessageLine>(128);
  private outputSequence = 0;
  private readonly trace = new BoundedRing<StudioBehaviorTrace>(traceRows);
  private readonly budget = createBehaviorBudget();
  private previousTick = -1;
  private handlersAtTick = 0;

  constructor(
    private readonly project: StudioProjectV1,
    sources: readonly StudioBehaviorSource[],
    private readonly applyExplore?: (id: string, value: boolean | number) => void,
    private readonly applyPhysics?: (command: StudioPhysicsCommand, contactDepth?: number) => void,
    private readonly applyMarker?: (markerId: string) => void,
    initiallyInactiveBodyIds?: readonly string[],
    private readonly sendSpriteMessages?: (
      proposal: StudioSpriteMessageProposal,
    ) => StudioSpriteMessageTrace[],
    private readonly projectLayout?: (
      spriteId: string,
      spanId: string,
      frame: number,
    ) => StudioSpriteLayout | undefined,
    private readonly flushInputEvents?: (tick: number) => number,
    private readonly readTempo?: () => TempoSample,
    private readonly readNextBoundary?: () => number | undefined,
    private readonly videoSourceTick?: (spanId: string, tick: number, base: number) => number,
    private clock?: StudioClock,
    private readonly initialRandomSeed = 1,
    private readonly movieName = 'Untitled',
    private readonly commandModifier = directorCommandModifier(),
  ) {
    this.absentBodies = new Set(initiallyInactiveBodyIds);
    for (const scene of project.scenes) this.sceneLengths.set(scene.id, scene.frameCount);
    const plan = compileStudioBehaviorPlan(project, sources);
    if (plan.bindings.some(({ program }) => program.usesTraceLoad))
      this.unseenCast = new Map(project.cast.map(({ id, name }) => [id, name]));
    if (plan.bindings.some(({ program }) => program.usesFloatPrecision))
      this.floatPrecision = STUDIO_DEFAULT_FLOAT_PRECISION;
    this.fields = new StudioFields(
      project,
      plan.bindings.some(({ program }) => program.usesFieldScroll),
      textPointTargets(plan.bindings),
    );
    this.spriteHit = createSpriteHitTest(project, (id) => this.activeCast(id));
    this.runtimeVectors = new RuntimeVectors(project);
    this.runtimeSprites = new RuntimeSprites(project, this.runtimeVectors.empty);
    this.runtimeBitmaps = new RuntimeBitmaps(project);
    this.spans = new Map(project.spans.map((span) => [span.id, span]));
    for (const { action } of activeScoreEffects(project).cues ?? []) {
      if (action.kind === 'waitMedia' && action.target === 'video')
        this.scoreWaitSpans.add(action.targetId);
    }
    this.puppets = new ScorePuppets(project, this.spans);
    for (const span of project.spans) if (span.moveable) this.moveableTargets.add(span.spriteId);
    for (const { id, castId, bodyId, transform, pivot } of project.sprites) {
      if (isSpriteEdgeOn(transform)) this.edgeOnSprites.add(id);
      if (pivot) this.spritePivots.set(id, pivot);
      this.castBySprite.set(id, castId);
      this.transforms.set(id, transform);
      if (!bodyId) continue;
      this.bodyBySprite.set(id, bodyId);
      register(this.spritesByBody, bodyId, id);
    }
    for (const ids of this.spritesByBody.values()) ids.sort();
    const tours = new Map(
      project.cast.flatMap(({ id, content }) =>
        content.kind === 'panorama' ? [[id, content] as const] : [],
      ),
    );
    if (tours.size)
      for (const [spriteId, castId] of this.castBySprite) {
        const tour = tours.get(castId);
        if (tour) this.panoramas.set(spriteId, new BehaviorPanorama(spriteId, tour));
      }
    this.scheduledSprites = new Set(project.spans.map(({ spriteId }) => spriteId));
    this.keyframedProperties = new Map(
      studioTrackProperties.map((property) => [
        property,
        new Set(
          project.tracks
            ?.filter((track) => track.property === property)
            .map(({ spanId }) => spanId),
        ),
      ]),
    );
    for (const { id, spriteId, target } of project.propertyBindings ?? []) {
      this.modelBoundProperties.set(`${spriteId}:${target.kind}`, id);
    }
    this.globalDeclarations = plan.globals;
    if (plan.globals.length) this.globals = createBehaviorGlobalState(plan.globals);
    for (const entry of plan.bindings) {
      const { binding, source, program, parameters } = entry;
      const active: ActiveBinding = {
        binding,
        source,
        program,
        parameters,
        state: createBehaviorInstanceState(program),
      };
      this.activeById.set(binding.id, active);
      if (program.usesTimeout)
        this.timers.enableMovieTimeout({
          instanceId: binding.id,
          definitionId: binding.definitionId,
          name: source.name,
          line: program.handlers[0]?.line ?? 1,
          column: 1,
        });
      if (program.handlers.some(({ kind }) => isStudioMediaEvent(kind))) {
        this.observeMedia = true;
        if (entry.scope === 'cast') register(this.castMedia, entry.binding.castId, active);
        if (entry.scope === 'frame')
          register(this.frameMedia, frameKey(entry.binding.sceneId, entry.binding.frame), active);
      }
      if (entry.scope === 'sprite') {
        const { spriteId } = entry.binding;
        active.spriteId = spriteId;
        register(this.sprites, spriteId, active);
        if (program.handlers.some(({ kind }) => kind === 'spriteActivated'))
          register(this.activations, spriteId, active);
        if (program.handlers.some(({ kind }) => kind === 'spriteStep'))
          register(this.steps, spriteId, active);
        if (program.handlers.some(({ kind }) => kind === 'spriteMessage'))
          register(this.listeners, spriteId, active);
        if (program.handlers.some(({ kind }) => kind === 'spritePointer'))
          register(this.spritePointers, spriteId, active);
        const key = program.handlers.find((handler) => handler.kind === 'spriteKey');
        if (key?.kind === 'spriteKey') {
          if (key.keyPhase) active.fieldKeysOnly = true;
          if (!key.keyPhase || this.fields.has(spriteId))
            register(this.spriteKeys, spriteId, active);
        }
      } else if (entry.scope === 'cast') {
        if (program.handlers.some(({ kind }) => kind === 'castMessage'))
          register(this.castListeners, entry.binding.castId, active);
        if (program.handlers.some(({ kind }) => kind === 'castPointer'))
          register(this.castPointers, entry.binding.castId, active);
        const key = program.handlers.find((handler) => handler.kind === 'castKey');
        if (key?.kind === 'castKey') {
          if (key.keyPhase) active.fieldKeysOnly = true;
          else this.artworkCastKeys.add(entry.binding.castId);
          register(this.castKeys, entry.binding.castId, active);
        }
      } else if (entry.scope === 'frame') {
        const { sceneId, frame } = entry.binding;
        const key = frameKey(sceneId, frame);
        for (const { kind, body } of program.handlers) {
          if (kind === 'framePrepared') register(this.framePreparations, key, active);
          if (kind === 'frameEntered') register(this.frames, key, active);
          if (kind === 'frameExited') {
            register(this.frameExits, key, active);
            for (const statement of studioBehaviorStatements(body)) {
              if (
                statement.kind === 'gotoScoreMarker' ||
                statement.kind === 'gotoScoreFrame' ||
                statement.kind === 'holdScore' ||
                (statement.kind === 'setTimeoutProperty' && statement.property === 'pauseState') ||
                statement.kind === 'puppetTempo' ||
                statement.kind === 'loopScoreMarker'
              ) {
                this.navigableExits.add(key);
                break;
              }
            }
          }
          if (kind === 'frameMessage') register(this.frameListeners, key, active);
          if (kind === 'framePointer') register(this.framePointers, key, active);
        }
        // One binding can handle both keyDown and keyUp at this location.
        if (program.handlers.some(({ kind }) => kind === 'frameKey'))
          register(this.frameKeys, key, active);
      } else if (entry.scope === 'scene') register(this.scenes, entry.binding.sceneId, active);
      else {
        this.movie.push(active);
        if (program.imports?.some((item) => item.program.scriptKind === 'parent'))
          this.childOwners.set(binding.id, active);
        if (program.handlers.some(({ kind }) => kind === 'movieMessage'))
          this.movieListeners.push(active);
        // Only approved, enabled movie bindings from the immutable run can be selected.
        for (const handler of program.handlers) {
          if (handler.kind === 'timeOut' && handler.timerHandler)
            register(this.namedTimeouts, handler.timerHandler, active);
          if (handler.kind !== 'primaryPointer' && handler.kind !== 'primaryKey') continue;
          if (handler.primaryHandler)
            register(this.namedPrimaries[handler.kind], handler.primaryHandler, active);
          else if (handler.kind === 'primaryPointer') this.primaryPointers.push(active);
          else this.primaryKeys.push(active);
        }
        if (program.handlers.some(({ kind }) => kind === 'moviePointer'))
          this.moviePointers.push(active);
        if (program.handlers.some(({ kind }) => kind === 'movieKey')) this.movieKeys.push(active);
      }
      // Reading a key inside a focused key callback must not also turn on
      // background collection. Other readers only apply in their own scope.
      if (program.keyboardReaderEvents?.some((kind) => !isStudioKeyEvent(kind))) {
        this.keyTargets.add('');
        switch (entry.scope) {
          case 'movie':
            this.movieReader = true;
            break;
          case 'frame':
            this.frameReaders.add(frameKey(entry.binding.sceneId, entry.binding.frame));
            break;
          case 'scene':
            this.sceneReaders.add(entry.binding.sceneId);
            break;
          case 'sprite':
            register(this.spriteReaders, entry.binding.spriteId, active);
            break;
          case 'cast':
            this.castReaders.add(entry.binding.castId);
            break;
        }
      }
      if (program.usesPointer) this.observePointer = true;
      if (program.usesKeyActivity) this.observeKeyActivity = true;
      for (const phase of studioPointerPhasesForProgram(program)) this.pointerPhases.add(phase);
      if (program.properties?.length) this.propertyBindings.push(active);
    }
    // A fast click can finish before either host sees the result of its press.
    // Reserve releases for a press that can select a named callback, including
    // assignments in later tiers (undefined), without sampling pointer motion.
    const releases = new Set(
      [...this.namedPrimaries.primaryPointer].flatMap(([name, bindings]) =>
        bindings.length === 1 ? [name] : [],
      ),
    );
    if (releases.size) {
      for (const program of new Set(plan.bindings.map((item) => item.program))) {
        for (const handler of program.handlers) {
          if (!isStudioPointerEvent(handler.kind)) continue;
          for (const action of studioBehaviorStatements(handler.body)) {
            if (action.kind !== 'setPrimaryScript' || action.slot !== 'mouseUpScript') continue;
            const name = action.handler;
            if (name.kind === 'literal' && !releases.has(String(name.value))) continue;
            this.releaseSelectors.add(
              handler.kind === 'primaryPointer'
                ? (handler.primaryHandler ?? handler.kind)
                : undefined,
            );
            break;
          }
        }
      }
    }
    if (
      this.primaryKeys.length ||
      this.namedPrimaries.primaryKey.size ||
      this.movieKeys.length ||
      this.frameKeys.size
    )
      this.keyTargets.add('');
    // Admission must cover the whole capture, including releases after a
    // member has changed. Only the sampled member gets focus and delivery.
    const sequenceKeys = new Set<string>();
    const sequenceReaders = new Set<string>();
    const sequencePointers = new Set<string>();
    for (const { spriteId, castFrames } of project.spans) {
      if (!castFrames?.length) continue;
      this.sequenceSprites.add(spriteId);
      for (const { castId } of castFrames) {
        if (this.artworkCastKeys.has(castId)) sequenceKeys.add(spriteId);
        if (this.castReaders.has(castId)) sequenceReaders.add(spriteId);
        if (this.castPointers.has(castId)) sequencePointers.add(spriteId);
      }
    }
    if (
      this.fields.size ||
      this.spriteKeys.size ||
      this.artworkCastKeys.size ||
      this.spriteReaders.size ||
      this.castReaders.size
    ) {
      for (const { id, castId } of project.sprites) {
        const target =
          this.fields.has(id) ||
          this.spriteKeys.has(id) ||
          this.artworkCastKeys.has(castId) ||
          sequenceKeys.has(id);
        if (target) this.keyTargets.add(id);
        if (
          target ||
          this.spriteReaders.has(id) ||
          this.castReaders.has(castId) ||
          sequenceReaders.has(id)
        )
          this.keyPlacements.push(id);
      }
    }
    if (this.keyTargets.size) this.keyboard = { heldCodes: [], lastKey: '', lastCode: '' };
    if (this.observePointer || this.observeKeyActivity) this.inputState = initialStudioInputState();
    if (this.observePointer) {
      for (const phase of [
        'down',
        'up',
        'upOutside',
        'enter',
        'leave',
        'move',
        'drag',
        'cancel',
      ] as const)
        this.pointerPhases.add(phase);
    }
    if (
      this.observePointer ||
      this.primaryPointers.length ||
      this.namedPrimaries.primaryPointer.size ||
      this.moviePointers.length ||
      this.framePointers.size
    )
      this.pointerTargets.add('');
    else if (this.spritePointers.size || this.castPointers.size) {
      for (const { id, castId } of project.sprites)
        if (
          !this.edgeOnSprites.has(id) &&
          (this.spritePointers.has(id) || this.castPointers.has(castId) || sequencePointers.has(id))
        )
          this.pointerTargets.add(id);
    }
    for (const { id, content } of project.cast) {
      if (content.kind === 'text') this.textCasts.add(id);
      if (!supportsStudioColorAnimation(content)) this.fixedColorCasts.add(id);
    }
    if (this.steps.size || this.listeners.size || this.castListeners.size) {
      for (const { id, castId } of project.sprites) {
        if (this.scheduledSprites.has(id)) continue;
        if (this.steps.has(id)) this.untimedSteps.push(id);
        if (this.listeners.has(id) || this.castListeners.has(castId))
          this.untimedListeners.push(id);
      }
    }
  }

  private activeCastFrame(
    spriteId: string,
    spanId = this.activeSpans.get(spriteId),
    frame = this.liveFrame,
  ) {
    const span = spanId && this.spans.get(spanId);
    if (span && span.castFrames) {
      const sample = this.puppets.get(spriteId)?.frame ?? frame;
      return studioSpanCastFrameAt(span, sample - span.firstFrame);
    }
  }

  private activeCast(spriteId: string, spanId?: string, frame?: number) {
    return this.activeCastFrame(spriteId, spanId, frame)?.castId ?? this.castBySprite.get(spriteId);
  }

  // A browser has no observable file seek offset. Treat the first Score
  // activation or script placement as loading that member for this run.
  private observeCastLoad(castId: string | undefined, tick: number, settings = this.traceSettings) {
    if (!this.unseenCast || !castId) return;
    const name = this.unseenCast.get(castId);
    if (name === undefined) return;
    this.unseenCast.delete(castId);
    if (!this.unseenCast.size) this.unseenCast = undefined;
    if (!settings?.traceLoad) return;
    const message =
      settings.traceLoad === 1 ? name : `${name} · Frame ${this.liveFrame} · ${this.movieName}`;
    const truncated = message.length > STUDIO_OUTPUT_LIMITS.entryLength;
    const text = truncated
      ? message.slice(0, STUDIO_OUTPUT_LIMITS.entryLength - 1).replace(/[\uD800-\uDBFF]$/u, '') +
        '…'
      : message;
    this.output.push({
      sequence: ++this.outputSequence,
      category: 'load',
      name: 'Cast',
      event: 'framePrepared',
      sceneId: this.liveSceneId,
      frame: this.liveFrame,
      tick,
      arrivalOrdinal: this.liveOrdinal,
      line: 0,
      column: 0,
      text,
      ...(truncated && { truncated: true }),
      ...(settings.traceLogFile && { logFile: settings.traceLogFile }),
    });
  }

  private updateRuntimeSprite(
    action: StudioPlacementAction,
    tick: number,
    originalId?: string,
    settings?: StudioTraceSettings,
  ) {
    const { before, after } = this.runtimeSprites.apply(action, originalId);
    if (after?.visible) this.observeCastLoad(after.castId, tick, settings);
    this.gifs?.changePlacement(before, after, tick, this.liveFrame);
    const placed =
      action.kind === 'placeSprite' ||
      action.kind === 'placeBitmap' ||
      action.kind === 'placeVector';
    if (action.kind === 'placeVector' && after) this.fixedColorCasts.add(after.castId);
    if (
      before &&
      this.drag?.spriteId === before.spriteId &&
      (before.spriteId !== after?.spriteId || !after?.visible || placed)
    )
      this.drag = undefined;
    if (before && (before.spriteId !== after?.spriteId || placed))
      this.positions.delete(before.spriteId);
    if (before && before.spriteId !== after?.spriteId) {
      this.moveable.delete(before.spriteId);
      this.moveableTargets.delete(before.spriteId);
      this.opacity.delete(before.spriteId);
      this.color.delete(before.spriteId);
      this.highlights.delete(before.spriteId);
    }
    if (before?.spriteId === after?.spriteId && before?.visible === after?.visible) {
      if (after) this.transforms.set(after.spriteId, runtimeTransform(after));
      return;
    }
    this.activeKeyPlacements = undefined;
    if (before) {
      const id = before.spriteId;
      this.castBySprite.delete(id);
      this.transforms.delete(id);
      this.pointerTargets.delete(id);
      this.keyTargets.delete(id);
      const previous = this.keyPlacements.indexOf(id);
      if (previous !== -1) this.keyPlacements.splice(previous, 1);
    }
    if (!after) return;
    const { spriteId: id, castId } = after;
    this.castBySprite.set(id, castId);
    this.transforms.set(id, runtimeTransform(after));
    if (!after.visible) return;
    if (!this.pointerTargets.has('') && this.castPointers.has(castId)) this.pointerTargets.add(id);
    if (this.artworkCastKeys.has(castId) || this.castReaders.has(castId)) {
      this.keyboard ??= { heldCodes: [], lastKey: '', lastCode: '' };
      if (this.artworkCastKeys.has(castId)) this.keyTargets.add(id);
      this.keyPlacements.push(id);
    }
  }

  /** Score channel order first, then untimed sprites in authored order and runtime channels. */
  private messageListeners(activeSpanIds: readonly string[]) {
    const ids = new Set<string>();
    const include = (spriteId: string, spanId?: string) => {
      if (
        !this.spriteBodyAbsent(spriteId) &&
        (this.listeners.get(spriteId)?.some((entry) => matchesSpan(entry, spanId)) ||
          this.castListeners.has(this.activeCast(spriteId, spanId)!))
      )
        ids.add(spriteId);
    };
    // Keep the first excess ID so the evaluator can reject an oversized listener snapshot.
    for (const id of activeSpanIds) {
      include(this.spans.get(id)!.spriteId, id);
      if (ids.size > BEHAVIOR_LIMITS.spriteMessageListeners) return [...ids];
    }
    for (const id of this.untimedListeners) {
      include(id);
      if (ids.size > BEHAVIOR_LIMITS.spriteMessageListeners) break;
    }
    if (this.runtimeSprites.size && ids.size <= BEHAVIOR_LIMITS.spriteMessageListeners) {
      for (const { spriteId } of this.runtimeSprites.inChannelOrder()) {
        include(spriteId);
        if (ids.size > BEHAVIOR_LIMITS.spriteMessageListeners) break;
      }
    }
    return [...ids];
  }

  private canMove(spriteId: string, spanId = this.activeSpans.get(spriteId)) {
    return (
      this.castBySprite.has(spriteId) &&
      !this.edgeOnSprites.has(spriteId) &&
      !this.bodyBySprite.has(spriteId) &&
      !this.modelBoundProperties.has(`${spriteId}:position`) &&
      (!spanId ||
        !this.keyframedProperties.get('position')?.has(spanId) ||
        !!this.puppets.get(spriteId)) &&
      this.runtimeSprites.get(spriteId)?.visible !== false &&
      !(this.fields.has(spriteId) && this.fields.editable(spriteId))
    );
  }

  private isMoveable(spriteId: string) {
    return this.moveable.has(spriteId) && this.canMove(spriteId);
  }

  private pointerSnapshot(opening?: StudioScoreSnapshot) {
    let targets = [...this.pointerTargets];
    if (this.sequenceSprites.size && targets.length && !this.pointerTargets.has('')) {
      const active = opening
        ? new Map(opening.activeSpanIds.map((id) => [this.spans.get(id)!.spriteId, id]))
        : this.activeSpans;
      targets = targets.filter((id) => {
        if (!this.sequenceSprites.has(id) || this.spritePointers.has(id)) return true;
        const spanId = active.get(id);
        return (
          !!spanId && this.castPointers.has(this.activeCast(id, spanId, opening?.position.frame)!)
        );
      });
    }
    const moveableSprites =
      opening && this.moveableTargets.size
        ? opening.activeSpanIds.flatMap((id) => {
            const span = this.spans.get(id)!;
            return span.moveable && this.canMove(span.spriteId, id) ? [span.spriteId] : [];
          })
        : [...this.moveable].filter((id) => this.canMove(id));
    const phases = new Set(this.pointerPhases);
    const down = this.primaryScripts?.mouseDownScript ?? 'primaryPointer';
    const up = this.primaryScripts?.mouseUpScript;
    if (down && down !== 'primaryPointer') phases.add('down');
    if (
      (up && up !== 'primaryPointer') ||
      (phases.has('down') &&
        (this.releaseSelectors.has(undefined) || this.releaseSelectors.has(down)))
    ) {
      phases.add('up');
      phases.add('upOutside');
    }
    if (!moveableSprites.length)
      return targets.length
        ? {
            pointerTargets: targets,
            pointerPhases: [...phases],
          }
        : {};
    for (const phase of ['down', 'drag', 'up', 'upOutside', 'cancel'] as const) phases.add(phase);
    return {
      moveableSprites,
      pointerTargets: this.pointerTargets.has('')
        ? ['']
        : [...new Set([...targets, ...moveableSprites])],
      pointerPhases: [...phases],
    };
  }

  /** Trails sample only visible sprite properties, never scripts, timers or bitmap bytes. */
  spriteOverrides() {
    return {
      ...(this.directToStage.size && {
        directToStage: Array.from(this.directToStage, ([castId, enabled]) => ({ castId, enabled })),
      }),
      ...(this.spriteDirectToStage.size && {
        spriteDirectToStage: Array.from(this.spriteDirectToStage, ([spriteId, enabled]) => ({
          spriteId,
          enabled,
        })),
      }),
      ...(this.puppets.size && { puppetChannels: this.puppets.snapshot() }),
      spriteOpacity: structuredClone([...this.opacity.values()]),
      spriteColor: structuredClone([...this.color.values()]),
      ...(this.positions.size > 0 && {
        spritePosition: structuredClone([...this.positions.values()]),
      }),
    };
  }

  snapshot(tick = this.previousTick, opening?: StudioScoreSnapshot): StudioBehaviorSnapshot {
    const inputState = this.currentInputState();
    const media = this.media?.snapshot(tick);
    const spriteHighlights = this.highlights.size
      ? [...this.highlights.values()].filter(({ untilTick }) => tick < untilTick)
      : undefined;
    return {
      ...(this.panoramas.size && {
        panoramas: structuredClone(
          [...this.panoramas.values()]
            .filter((p) => this.canNavigatePanorama(p.spriteId, opening))
            .map((p) => p.state),
        ),
      }),
      ...(this.runtimeSprites.size && { runtimeSprites: this.runtimeSprites.snapshot() }),
      ...(this.runtimeBitmaps.size && { runtimeBitmaps: this.runtimeBitmaps.snapshot() }),
      ...(this.runtimeVectors.size && { runtimeVectors: this.runtimeVectors.snapshot() }),
      ...this.spriteOverrides(),
      ...(media && { media }),
      ...(this.drawings.size && { drawings: structuredClone([...this.drawings.values()]) }),
      ...(this.fields.size || this.fields.state.revision ? { fields: this.fields.state } : {}),
      editShortCutsEnabled: this.editShortCutsEnabled,
      itemDelimiter: this.itemDelimiter,
      ...(this.timerStartTick > 0 && { timerStartTick: this.timerStartTick }),
      ...(this.randomSeed !== undefined && { randomSeed: this.randomSeed }),
      ...(this.floatPrecision !== undefined && { floatPrecision: this.floatPrecision }),
      ...(this.traceSettings && { traceSettings: { ...this.traceSettings } }),
      ...(this.keyboard && {
        keyTargets: this.currentKeyTargets(opening),
        keyboard: structuredClone(this.keyboard),
      }),
      ...this.pointerSnapshot(opening),
      ...(this.primaryScripts && { primaryScripts: { ...this.primaryScripts } }),
      ...(this.observePointer && { observePointer: true }),
      ...(this.fields.observeScroll && { observeFieldScroll: true }),
      ...(this.observeKeyActivity && { observeKeyActivity: true }),
      ...(inputState && { inputState: { ...inputState } }),
      ...this.timers.snapshot(tick),
      ...(spriteHighlights?.length ? { spriteHighlights: structuredClone(spriteHighlights) } : {}),
      ...(this.globals && { globals: structuredClone(this.globals) }),
      instanceProperties: this.propertyBindings.flatMap((entry) => {
        const { binding, spriteId, state } = entry;
        if (spriteId && this.spriteBodyAbsent(spriteId)) return [];
        const spanId = spriteId ? this.activeSpans.get(spriteId) : undefined;
        if (!matchesSpan(entry, spanId)) return [];
        return [
          {
            instanceId: binding.id,
            ...(spriteId === undefined ? {} : { spriteId }),
            ...(spanId === undefined ? {} : { spanId }),
            values: structuredClone(state),
          },
        ];
      }),
      ...(this.output.length && { output: this.output.values().map((row) => ({ ...row })) }),
      trace: structuredClone(this.trace.values()),
    };
  }

  bodyRemoved(bodyId: string) {
    this.activeKeyPlacements = undefined;
    this.absentBodies.add(bodyId);
    for (const spriteId of this.spritesByBody.get(bodyId) ?? []) {
      if (this.fields.focus === spriteId) this.focusField('score');
      this.media?.release(spriteId);
      this.resetPanorama(spriteId);
      this.spriteDirectToStage.delete(spriteId);
      this.opacity.delete(spriteId);
      this.color.delete(spriteId);
      this.positions.delete(spriteId);
      this.highlights.delete(spriteId);
      for (const binding of this.sprites.get(spriteId) ?? [])
        binding.state = createBehaviorInstanceState(binding.program);
    }
  }

  bodyAdded(bodyId: string) {
    this.activeKeyPlacements = undefined;
    this.absentBodies.delete(bodyId);
  }

  private spriteBodyAbsent(spriteId: string) {
    const bodyId = this.bodyBySprite.get(spriteId);
    return bodyId !== undefined && this.absentBodies.has(bodyId);
  }

  private measureSprite(spriteId: string) {
    const spanId = this.activeSpans.get(spriteId);
    const change = this.activeCastFrame(spriteId, spanId);
    const castId = change?.castId ?? this.castBySprite.get(spriteId);
    if (
      castId === undefined ||
      this.spriteBodyAbsent(spriteId) ||
      (spanId === undefined && this.scheduledSprites.has(spriteId))
    )
      return;
    const saved = this.transforms.get(spriteId);
    if (!saved) return;
    let layout: StudioSpriteLayout | undefined =
      this.projectLayout && !this.runtimeSprites.get(spriteId)
        ? this.projectLayout(
            spriteId,
            spanId ?? '',
            this.puppets.get(spriteId)?.frame ?? this.liveFrame,
          )
        : { transform: studioCastFrameTransform(saved, change), scale: 1 };
    if (!layout) return;
    const image = this.runtimeSprites.registeredCasts.get(castId);
    const bitmap = !!image || this.panoramas.has(spriteId);
    const pivot = this.spritePivots.get(spriteId) ?? image?.regPoint;
    if (pivot) layout = { ...layout, pivot };
    const position = this.positions.get(spriteId);
    if (position?.widthPx !== undefined && position.heightPx !== undefined) {
      const { widthPx, heightPx } = position;
      layout = { ...layout, transform: { ...layout.transform, widthPx, heightPx } };
    }
    // Position-only writes stay relative to the saved box across exposures.
    // An explicit set rect instead owns both the new size and its origin.
    const frameOffsetX =
      position?.widthPx === undefined ? (saved.widthPx - layout.transform.widthPx) / 2 : 0;
    const frameOffsetY =
      position?.heightPx === undefined ? (saved.heightPx - layout.transform.heightPx) / 2 : 0;
    const current = measureStudioSprite(
      layout,
      bitmap,
      position && {
        xPx: position.xPx + frameOffsetX,
        yPx: position.yPx + frameOffsetY,
      },
    );
    if (current) return { current, layout, bitmap, frameOffsetX, frameOffsetY };
  }

  private hitLayout(spriteId: string): StudioSpriteLayout | undefined {
    const source = this.measureSprite(spriteId);
    if (!source) return;
    const { layout, current, bitmap } = source;
    return {
      scale: layout.scale,
      transform: registeredTransform(
        { ...layout.transform, xPx: current.xPx, yPx: current.yPx },
        layout.scale,
        layout.pivot && { point: layout.pivot, bitmap },
      ),
    };
  }

  private setLivePoint(
    spriteId: string,
    point: { xPx: number; yPx: number; widthPx?: number; heightPx?: number },
  ) {
    const live = this.runtimeSprites.get(spriteId, true);
    if (!live) return;
    live.x = point.xPx;
    live.y = point.yPx;
    if (point.widthPx !== undefined && point.heightPx !== undefined) {
      live.width = point.widthPx;
      live.height = point.heightPx;
    }
    this.transforms.set(spriteId, runtimeTransform(live));
  }

  cancelDrag() {
    const active = this.drag;
    if (!active) return;
    this.drag = undefined;
    if (active.before) this.positions.set(active.spriteId, active.before);
    else this.positions.delete(active.spriteId);
    this.setLivePoint(active.spriteId, active);
  }

  // Capture the offset in Stage coordinates. Browser motion, replay and bridge
  // input all take this path. Never transfer a press to a new span.
  private dragPointer(input: StudioPointerData & { spriteId: string }, spanId: string) {
    const { spriteId, button, phase, x, y, pointerType } = input;
    if (phase === 'down' && button === 'primary') {
      this.cancelDrag();
      if (!this.isMoveable(spriteId)) return;
      const source = this.measureSprite(spriteId);
      if (!source) return;
      const { xPx, yPx } = source.current;
      this.drag = {
        spriteId,
        spanId,
        pointerType,
        startX: x,
        startY: y,
        xPx: xPx - source.frameOffsetX,
        yPx: yPx - source.frameOffsetY,
        before: this.positions.get(spriteId),
      };
      return;
    }
    const active = this.drag;
    if (!active || active.spriteId !== spriteId || active.pointerType !== pointerType) return;
    if (phase === 'cancel' || !this.isMoveable(spriteId) || active.spanId !== spanId) {
      this.cancelDrag();
      return;
    }
    if (button !== 'primary' || (phase !== 'drag' && phase !== 'up' && phase !== 'upOutside'))
      return;
    const source = this.measureSprite(spriteId);
    const previous = this.positions.get(spriteId);
    const constraintId = previous?.constraintId;
    const bounds = constraintId && this.measureSprite(constraintId)?.current.geometry;
    if (!source || (constraintId && !bounds)) {
      this.cancelDrag();
      return;
    }
    // Keep fractional layout offsets and clamp the registration point, not the mouse.
    const { current, layout, bitmap } = source;
    const point = moveStudioSprite(
      current,
      {
        x: active.xPx + (x - active.startX) + current.offsetX + source.frameOffsetX,
        y: active.yPx + (y - active.startY) + current.offsetY + source.frameOffsetY,
      },
      bounds || undefined,
    );
    if (
      measureStudioSprite(layout, bitmap, point) &&
      (point.xPx !== current.xPx || point.yPx !== current.yPx)
    ) {
      this.setLivePoint(spriteId, point);
      this.positions.set(spriteId, {
        spriteId,
        spanId,
        instanceId: previous?.instanceId ?? '',
        ...previous,
        xPx: point.xPx - source.frameOffsetX,
        yPx: point.yPx - source.frameOffsetY,
      });
    }
    if (phase !== 'drag') this.drag = undefined;
  }

  private moveSprite(
    effect: Extract<
      BehaviorStudioAction,
      { kind: 'setSpritePosition' | 'setSpriteConstraint' | 'setSpriteRect' }
    >,
    projection: Pick<StudioSpritePositionOverride, 'spriteId' | 'instanceId' | 'spanId'>,
  ) {
    const { spriteId } = effect;
    const previous = this.positions.get(spriteId);
    if (effect.kind === 'setSpriteConstraint' && effect.targetId === undefined) {
      // The target may have left its span. Clearing never needs to resolve it.
      if (previous?.constraintId) delete previous.constraintId;
      return 'Position constraint cleared.';
    }

    const source = this.measureSprite(spriteId);
    if (!source) throw new Error('Movement requires an active sprite with valid Stage geometry.');
    const constraintId =
      effect.kind === 'setSpriteConstraint' ? effect.targetId : previous?.constraintId;
    let bounds: StudioSpriteGeometry | undefined;
    if (constraintId) {
      if (effect.kind === 'setSpriteConstraint') {
        const visited = new Set([spriteId]);
        let next: string | undefined = constraintId;
        while (next) {
          if (visited.has(next))
            throw new Error('A sprite constraint cannot target itself or form a cycle.');
          visited.add(next);
          next = this.positions.get(next)?.constraintId;
        }
      }
      bounds = this.measureSprite(constraintId)?.current.geometry;
      if (!bounds)
        throw new Error('A constraint requires an active target with valid Stage geometry.');
    }
    const { layout, current } =
      effect.kind === 'setSpriteRect'
        ? fitStudioSpriteRect(source.layout, source.bitmap, effect)
        : source;
    const point = moveStudioSprite(
      current,
      effect.kind === 'setSpritePosition' ? effect : {},
      bounds,
    );
    const moved = measureStudioSprite(layout, source.bitmap, point);
    if (!moved)
      throw new Error(
        `The sprite position and its bounds must stay within ±${BEHAVIOR_LIMITS.studioPointerCoordinate} Stage pixels.`,
      );
    // Keep channel coordinates, rotation checks and Stage overrides on the same box.
    // A custom movement handler owns the rest of this gesture.
    if (effect.kind !== 'setSpriteConstraint' && this.drag?.spriteId === spriteId)
      this.drag = undefined;
    const { widthPx, heightPx } = layout.transform;
    const resized = effect.kind === 'setSpriteRect' || previous?.widthPx !== undefined;
    const position = {
      ...projection,
      xPx: resized ? point.xPx : point.xPx - source.frameOffsetX,
      yPx: resized ? point.yPx : point.yPx - source.frameOffsetY,
      ...(resized && { widthPx, heightPx }),
      ...(constraintId && { constraintId }),
    };
    this.setLivePoint(spriteId, position);
    this.positions.set(spriteId, position);
    const { x, y, left, top, right, bottom } = moved.geometry;
    if (effect.kind === 'setSpriteRect')
      return `Rectangle: ${left}, ${top}, ${right}, ${bottom}.${constraintId ? ` Constrained to ${constraintId}.` : ''}`;
    return `Position: ${x}, ${y}.${constraintId ? ` Constrained to ${constraintId}.` : ''}`;
  }

  canActivate(spriteId: string): boolean {
    return this.activations.has(spriteId);
  }

  // A disappearing script channel must not steal a release or transfer a
  // captured press to its next occupant. It can still update the run's pointer.
  retiredPointerTarget(spriteId: string, phase: StudioPointerPhase) {
    return (
      this.observePointer &&
      this.runtimeSprites.issued(spriteId) &&
      !this.runtimeSprites.get(spriteId)?.visible &&
      (phase === 'drag' ||
        phase === 'up' ||
        phase === 'upOutside' ||
        phase === 'leave' ||
        phase === 'cancel')
    );
  }

  // Preserve the press and coordinates across edits and channel changes.
  // Copy the sample so old traces and snapshot frequency cannot affect replay.
  private withoutTextHit(sample: StudioInputState) {
    const next = { ...sample };
    delete next.charIndex;
    delete next.wordIndex;
    delete next.lineIndex;
    return next;
  }

  private currentInputState() {
    const sample = this.inputState;
    return sample?.charIndex && !this.fields.textUnchanged(sample.spriteId, this.hitTextRevision)
      ? this.withoutTextHit(sample)
      : sample;
  }

  releasePointer() {
    this.cancelDrag();
    if (this.inputState && this.inputState.button !== 'none')
      this.inputState = { ...this.inputState, button: 'none' };
  }

  recordKeyActivity(tick: number) {
    if (this.observeKeyActivity && this.inputState)
      this.inputState = { ...this.inputState, keyTick: tick };
  }

  canPointAt(spriteId: string, textHit: boolean) {
    if (!spriteId) return !textHit && this.pointerTargets.has('');
    const castId = this.castBySprite.get(spriteId);
    return (
      castId !== undefined &&
      !this.edgeOnSprites.has(spriteId) &&
      this.runtimeSprites.get(spriteId)?.visible !== false &&
      (!textHit || this.textCasts.has(castId)) &&
      (this.pointerTargets.has('') ||
        this.pointerTargets.has(spriteId) ||
        this.moveableTargets.has(spriteId))
    );
  }

  private resetPanorama(spriteId: string) {
    const previous = this.panoramas.get(spriteId);
    // A puppet may release back to the same span. A new controller also
    // invalidates any queued commands targeting the old placement.
    if (previous) this.panoramas.set(spriteId, new BehaviorPanorama(spriteId, previous.content));
  }

  canNavigatePanorama(spriteId: string, opening?: StudioScoreSnapshot) {
    if (!this.panoramas.has(spriteId) || this.spriteBodyAbsent(spriteId)) return false;
    const spanId = opening ? this.currentSpan(spriteId, opening) : this.activeSpans.get(spriteId);
    return (
      (spanId !== undefined || !this.scheduledSprites.has(spriteId)) &&
      this.activeCast(spriteId, spanId, opening?.position.frame) === this.castBySprite.get(spriteId)
    );
  }

  panoramaReplay() {
    if (!this.panoramas.size) return;
    const overrides = [...this.panoramas.values()].flatMap((p) => p.replay() ?? []);
    return overrides.length ? overrides : undefined;
  }

  panoramaInput(
    intent: StudioPanoramaIntent,
    tick: number,
    score: StudioScoreSnapshot,
  ): {
    scoreIntents: StudioBehaviorScoreIntent[];
    fault?: StudioBehaviorFault;
  } {
    const scoreIntents: StudioBehaviorScoreIntent[] = [];
    if (
      !isStudioPanoramaIntent(intent) ||
      !this.liveSpanIds ||
      score.arrivalOrdinal !== this.liveOrdinal ||
      !this.canNavigatePanorama(intent.spriteId)
    )
      return { scoreIntents };
    const camera = this.panoramas.get(intent.spriteId)!;
    const layout = this.hitLayout(intent.spriteId);
    if (!layout || camera.state.nodeId !== intent.nodeId) return { scoreIntents };
    this.startTick(tick);
    const { widthPx: width, heightPx: height } = layout.transform;
    const fault = this.runPanorama(
      camera,
      tick,
      0,
      (send) => camera.input(intent, { width, height }, send),
      [],
      scoreIntents,
    );
    return fault ? { scoreIntents: [], fault } : { scoreIntents };
  }

  private enterPanoramas(
    tick: number,
    depth: number,
    signals: ScoreOutput[],
    orderedScore?: StudioBehaviorScoreIntent[],
    contactCause?: StudioPhysicsContactCause,
  ) {
    for (const camera of this.panoramas.values()) {
      if (!camera.needsEntry || !this.canNavigatePanorama(camera.spriteId)) continue;
      const fault = this.runPanorama(
        camera,
        tick,
        depth,
        (send) => camera.arrive(send),
        signals,
        orderedScore,
        contactCause,
      );
      if (fault) return fault;
    }
  }

  private runPanorama(
    camera: BehaviorPanorama,
    tick: number,
    depth: number,
    invoke: (send: PanoramaCallback) => void,
    signals: ScoreOutput[],
    orderedScore?: StudioBehaviorScoreIntent[],
    contactCause?: StudioPhysicsContactCause,
  ) {
    const { spriteId } = camera;
    const spanId = this.activeSpans.get(spriteId);
    let fault: StudioBehaviorFault | undefined;
    const actions = orderedScore ?? [];
    invoke((kind, hotspotId, targetNodeId) => {
      const { nodeId: panoramaNode, pan, tilt, fieldOfView } = camera.state;
      const event = {
        sceneId: this.liveSceneId,
        frame: this.liveFrame,
        arrivalOrdinal: this.liveOrdinal,
        tick,
        spriteId,
        spanId: spanId ?? '',
        castId: this.castBySprite.get(spriteId)!,
        bodyId: this.bodyBySprite.get(spriteId) ?? '',
        panoramaNode,
        pan,
        tilt,
        fieldOfView,
        hotspotId,
        targetNodeId,
      };
      // Stopping propagation and cancelling the proposed link are independent.
      const source = camera.state;
      const navigation = {
        cancelled: false,
        current: () =>
          camera.state === source &&
          this.panoramas.get(spriteId) === camera &&
          this.canNavigatePanorama(spriteId),
      };
      fault = this.dispatchChain(
        [
          [this.sprites.get(spriteId), { ...event, kind: spritePanoramaKinds[kind] }],
          [this.movie, { ...event, kind }],
        ],
        this.liveSpanIds ?? [],
        signals,
        depth,
        { orderedScore: actions, contactCause, navigation },
      );
      return !fault && !navigation.cancelled && navigation.current();
    });
    if (!orderedScore)
      for (const effect of actions) signals.push(effect.kind === 'signal' ? effect.signal : effect);
    return fault;
  }

  activate(
    spriteId: string,
    input: StudioSpriteActivationInput,
    tick: number,
    score: StudioScoreSnapshot,
  ): {
    scoreIntents: StudioBehaviorScoreIntent[];
    fault?: StudioBehaviorFault;
    activated: boolean;
  } {
    const bindings = this.activations.get(spriteId);
    if (!bindings || this.spriteBodyAbsent(spriteId)) return { scoreIntents: [], activated: false };
    const spanId = this.currentSpan(spriteId, score);
    if (
      (spanId === undefined && this.scheduledSprites.has(spriteId)) ||
      !bindings.some((entry) => matchesSpan(entry, spanId))
    )
      return { scoreIntents: [], activated: false };

    const scoreIntents: StudioBehaviorScoreIntent[] = [];
    this.startTick(tick);
    const fault = this.dispatch(
      bindings,
      {
        ...score.position,
        kind: 'spriteActivated',
        tick,
        arrivalOrdinal: score.arrivalOrdinal,
        spriteId,
        spanId: spanId ?? '',
        bodyId: this.bodyBySprite.get(spriteId) ?? '',
        input,
      },
      0,
      [],
      score.activeSpanIds,
      { orderedScore: scoreIntents },
    );
    return fault ? { scoreIntents: [], fault, activated: true } : { scoreIntents, activated: true };
  }

  // Take over the current local source time once, including a partial Score
  // frame. Subsequent seeks and rate changes follow the run clock alone.
  private mediaOrigin(spriteId: string, tick: number) {
    const id = this.activeSpans.get(spriteId);
    const span = id && this.spans.get(id);
    if (!span) return { frame: 0, sourceTick: 0, rate: 0 };
    const pinned = this.puppets.get(spriteId)?.frame;
    const next = pinned === undefined ? this.readNextBoundary?.() : undefined;
    const fps = this.readTempo?.().frameTempo ?? studioScoreTicksPerSecond / studioScoreFrameTicks;
    const frame = (pinned ?? this.liveFrame) - span.firstFrame + (span.sourceOffsetFrames ?? 0);
    // Keep an exact source tick at cue boundaries. Subtracting a rounded
    // fraction from 1 first can put tick 9 just below the 3 ms cue.
    const elapsed =
      next === undefined
        ? 0
        : Math.max(
            0,
            Math.min(studioScoreTicksPerSecond, studioScoreTicksPerSecond - (next - tick) * fps),
          );
    const sourceTick =
      frame * studioScoreFrameTicks + (elapsed * studioScoreFrameTicks) / studioScoreTicksPerSecond;
    return {
      sourceTick,
      frame: sourceTick / studioScoreFrameTicks,
      rate: next === undefined ? 0 : (fps * studioScoreFrameTicks) / studioScoreTicksPerSecond,
    };
  }

  private mediaTransport() {
    return (this.media ??= new StudioMediaTransport(this.project, this.observeMedia));
  }

  canSelectTrack(intent: StudioTrackIntent, opening?: StudioScoreSnapshot) {
    const { spriteId, track } = intent;
    if (this.spriteBodyAbsent(spriteId)) return false;
    const span = opening ? this.currentSpan(spriteId, opening) : this.activeSpans.get(spriteId);
    if (!span && this.scheduledSprites.has(spriteId)) return false;
    const castId = this.activeCast(spriteId, span, opening?.position.frame);
    if (!castId) return false;
    const { catalog } = this.mediaTransport();
    const content = catalog.byId.get(castId)?.content;
    return (
      content?.kind === 'media' &&
      catalog.videoMembers.has(castId) &&
      trackNumberValid(content, track)
    );
  }

  selectTrack(intent: StudioTrackIntent, tick: number) {
    if (!this.canSelectTrack(intent)) return;
    const { spriteId, track, enabled } = intent;
    const source = this.sampleCue(spriteId, tick);
    if (source)
      this.mediaTransport().selectTrack(spriteId, source.castId, track, enabled, source.timeMs);
  }

  private sampleCue(target: string | number, tick: number): StudioMediaCueSample | undefined {
    const media = this.mediaTransport();
    const placed = media.cuePosition(target, tick);
    if (placed || typeof target === 'number') return placed;
    const castId = this.activeCast(target);
    if (!castId || !media.catalog.videoMembers.has(castId)) return;
    const id = this.activeSpans.get(target);
    if (!id && this.scheduledSprites.has(target)) return;
    if (!id) return { spriteId: target, castId, timeMs: 0 };
    const span = this.spans.get(id)!;
    const base = this.mediaOrigin(target, tick).sourceTick;
    const end =
      (span.endFrame - span.firstFrame + (span.sourceOffsetFrames ?? 0)) * studioScoreFrameTicks;
    const current = Math.min(end, this.videoSourceTick?.(id, tick, base) ?? base);
    return {
      spriteId: target,
      castId,
      timeMs: Math.floor(current / (studioScoreTicksPerSecond / 1000)),
    };
  }

  private enterSpan(id: string) {
    const span = this.spans.get(id)!;
    this.activeSpans.set(span.spriteId, id);
    if (span.moveable) this.moveable.add(span.spriteId);
  }

  private restoreSpan(spriteId: string) {
    if (this.inputState?.charIndex && this.inputState.spriteId === spriteId) {
      this.inputState = this.withoutTextHit(this.inputState);
      this.hitTextRevision = undefined;
    }
    if (this.drag?.spriteId === spriteId) this.drag = undefined;
    this.media?.release(spriteId);
    this.resetPanorama(spriteId);
    this.moveable.delete(spriteId);
    this.spriteDirectToStage.delete(spriteId);
    this.opacity.delete(spriteId);
    this.color.delete(spriteId);
    this.positions.delete(spriteId);
    this.highlights.delete(spriteId);
    this.fields.restoreSpriteMode(spriteId);
  }

  private reconcileFocus() {
    const focus = this.fields.focus;
    if (this.fields.has(focus) && (!this.fieldActive(focus) || !this.fields.editable(focus)))
      this.focusField('score');
  }

  private puppet(
    effect: Extract<BehaviorStudioAction, { kind: 'puppetSprite' }>,
    event: BehaviorStudioEvent,
  ) {
    if (!this.authored || !this.liveSpanIds)
      throw new Error('Wait for a live Score frame before taking a channel.');
    // Frame exits carry the outgoing position. Sprite exits carry the destination
    // position but their channel still belongs to the outgoing span.
    if (
      event.sceneId !== this.liveSceneId ||
      (event.kind === 'spriteExited' && !this.puppets.spanInScene(event.spanId, event.sceneId))
    ) {
      if (effect.enabled) throw new Error('The previous scene has already closed.');
      return 'Scene closed. Its Score channels have been released.';
    }
    const target = 'spanId' in event ? event.spanId : undefined;
    if (effect.scoreChannel === undefined && !target)
      throw new Error('Choose an active sprite in a saved Score channel.');
    const { number, released } = this.puppets.change(
      this.authored.position,
      this.liveSpanIds,
      effect.enabled,
      effect.scoreChannel,
      target,
    );
    if (released) {
      this.restoreSpan(released.spriteId);
      const releasedPose = this.puppets.project(this.authored);
      this.gifs?.arrive(releasedPose, event.tick, true);
      this.liveSpanIds = releasedPose.activeSpanIds;
      this.activeKeyPlacements = undefined;
      this.activeSpans.delete(released.spriteId);
      for (const id of this.liveSpanIds) {
        const { spriteId } = this.spans.get(id)!;
        if (this.activeSpans.get(spriteId) !== id) this.enterSpan(id);
      }
      this.reconcileFocus();
    }
    return effect.enabled
      ? `Script controls Score channel ${number}.`
      : `Returned channel ${number} to the Score.`;
  }

  canNavigateOnExit({ sceneId, frame }: StudioScorePosition) {
    return (
      this.exitedOrdinal !== this.liveOrdinal && this.navigableExits.has(frameKey(sceneId, frame))
    );
  }

  get liveFrameExited() {
    return this.exitedOrdinal === this.liveOrdinal;
  }

  // At a timed boundary the outgoing script chooses the destination before
  // Score changes the projection. A manual step or click already chose one.
  exitForAdvance(
    tick: number,
    depth: number,
    contactCause?: StudioPhysicsContactCause,
    explicit = false,
  ) {
    this.startTick(tick);
    this.exitedOrdinal = this.liveOrdinal;
    const sceneId = this.liveSceneId;
    const frame = this.liveFrame;
    const signals: ScoreOutput[] = [];
    const orderedScore: StudioBehaviorScoreIntent[] = [];
    const fault = this.dispatch(
      this.frameExits.get(frameKey(sceneId, frame)),
      { kind: 'frameExited', sceneId, frame, tick, arrivalOrdinal: this.liveOrdinal },
      depth,
      signals,
      this.liveSpanIds ?? [],
      { contactCause, orderedScore: explicit ? undefined : orderedScore },
    );
    let navigation: StudioScoreNavigation | undefined;
    const controls: StudioScoreScriptControl[] = [];
    const pending: string[] = [];
    for (const effect of [...signals, ...orderedScore]) {
      if (typeof effect === 'string') pending.push(effect);
      else if (effect.kind === 'signal') pending.push(effect.signal);
      else if (isScoreNavigation(effect)) navigation = effect;
      else controls.push(effect);
    }
    return { navigation, controls, signals: pending, fault };
  }

  arrive(
    arrival: StudioScoreArrival,
    depth: number,
    contactCause?: StudioPhysicsContactCause,
  ): { signals: ScoreOutput[]; fault?: StudioBehaviorFault } {
    const {
      tick,
      arrivalOrdinal,
      position,
      previousPosition,
      activeSpanIds,
      enteredSpanIds,
      exitedSpanIds,
    } = arrival;
    const context = { ...position, tick, arrivalOrdinal };
    const sceneChanged = previousPosition?.sceneId !== position.sceneId;
    const exits = this.frameExits.size || this.childOwners.size;
    const outgoing =
      previousPosition && (exits || (sceneChanged && this.scenes.size))
        ? { ...previousPosition, tick, arrivalOrdinal: arrivalOrdinal - 1 }
        : undefined;
    const signals: ScoreOutput[] = [];
    this.startTick(tick);

    const positionEvent = (
      kind: StudioPositionEventKind,
      bindings: ActiveBinding[] | undefined,
      visit = context,
    ) => {
      if (!bindings && !this.childOwners.size) return;
      return this.dispatch(bindings, { ...visit, kind }, depth, signals, activeSpanIds, {
        contactCause,
        exitTempo: visit === outgoing ? arrival.previousTempo : undefined,
      });
    };
    const spriteEvent = (
      kind: 'spriteEntered' | 'spriteExited' | 'spriteStep',
      spriteId: string,
      spanId: string,
    ) => {
      if (spanId && kind !== 'spriteExited' && this.activeSpans.get(spriteId) !== spanId) return;
      const bindings = (kind === 'spriteStep' ? this.steps : this.sprites).get(spriteId);
      if (!bindings || this.spriteBodyAbsent(spriteId)) return;
      return this.dispatch(
        bindings,
        { ...context, kind, spriteId, spanId, bodyId: this.bodyBySprite.get(spriteId) ?? '' },
        depth,
        signals,
        activeSpanIds,
        { contactCause },
      );
    };
    // Score has committed the new projection, even if an exit handler now fails.
    this.liveFrame = position.frame;
    this.liveSceneId = position.sceneId;
    this.liveOrdinal = arrivalOrdinal;
    if (sceneChanged) {
      this.cancelDrag();
      this.puppets.clear();
      this.media?.clear(tick);
    }
    this.authored = arrival.authored ?? {
      position,
      activeSpanIds: [...activeSpanIds],
      activeSpriteIds: activeSpanIds.map((id) => this.spans.get(id)!.spriteId),
    };
    this.liveSpanIds = activeSpanIds;
    if (enteredSpanIds.length || exitedSpanIds.length || this.sequenceSprites.size)
      this.activeKeyPlacements = undefined;
    for (const id of exitedSpanIds) {
      const span = this.spans.get(id)!;
      this.restoreSpan(span.spriteId);
      this.activeSpans.delete(span.spriteId);
    }
    for (const id of enteredSpanIds) this.enterSpan(id);
    this.reconcileFocus();
    // Outgoing frame/scene handlers see the visit they close at the transition tick.
    // Existing spriteExited handlers continue to see the destination position.
    if (outgoing && exits && this.exitedOrdinal !== outgoing.arrivalOrdinal) {
      const key = frameKey(outgoing.sceneId, outgoing.frame);
      const fault = positionEvent('frameExited', this.frameExits.get(key), outgoing);
      if (fault) return { signals: [], fault };
    }
    for (const id of exitedSpanIds) {
      const fault = spriteEvent('spriteExited', this.spans.get(id)!.spriteId, id);
      if (fault) return { signals: [], fault };
    }
    if (outgoing && sceneChanged && this.scenes.size) {
      const fault = positionEvent('sceneExited', this.scenes.get(outgoing.sceneId), outgoing);
      if (fault) return { signals: [], fault };
    }
    if (arrival.via === 'start' && this.movie.length) {
      const fault =
        positionEvent('moviePrepared', this.movie) ?? positionEvent('movieStarted', this.movie);
      if (fault) return { signals: [], fault };
    }
    if (sceneChanged && this.scenes.size) {
      const scene = this.scenes.get(position.sceneId);
      const fault = positionEvent('scenePrepared', scene) ?? positionEvent('sceneEntered', scene);
      if (fault) return { signals: [], fault };
    }
    const key = frameKey(position.sceneId, position.frame);
    if (this.framePreparations.size || this.childOwners.size) {
      const fault = positionEvent('framePrepared', this.framePreparations.get(key));
      if (fault) return { signals: [], fault };
    }
    if (this.unseenCast) {
      // Unscored sprites appear at startup. Sequences can change member
      // between arrivals even when their Score span remains active.
      if (arrival.via === 'start') {
        for (const { id, castId } of this.project.sprites)
          if (!this.scheduledSprites.has(id)) this.observeCastLoad(castId, tick);
      }
      for (const id of this.sequenceSprites.size ? activeSpanIds : enteredSpanIds) {
        const { spriteId } = this.spans.get(id)!;
        this.observeCastLoad(this.activeCast(spriteId, id), tick);
      }
    }
    for (const id of enteredSpanIds) {
      const fault = spriteEvent('spriteEntered', this.spans.get(id)!.spriteId, id);
      if (fault) return { signals: [], fault };
    }
    if (this.panoramas.size) {
      const fault = this.enterPanoramas(tick, depth, signals, undefined, contactCause);
      if (fault) return { signals: [], fault };
    }
    if (this.steps.size) {
      // Score provides channel order even when a lower channel enters after a higher one.
      for (const id of this.liveSpanIds) {
        const fault = spriteEvent('spriteStep', this.spans.get(id)!.spriteId, id);
        if (fault) return { signals: [], fault };
      }
      for (const spriteId of this.untimedSteps) {
        const fault = spriteEvent('spriteStep', spriteId, '');
        if (fault) return { signals: [], fault };
      }
    }
    const { continuation } = arrival;
    let frame = this.frames.get(key);
    if (!frame && !continuation) return { signals };
    const orderedScore: StudioBehaviorScoreIntent[] = [];
    if (continuation) {
      // Resume just this binding. The event keeps its calling frame and hit
      // data, but actions, timers and limits use this return's logical clock.
      const owner = this.activeById.get(continuation.instanceId)!;
      const event = { ...continuation.event, tick, arrivalOrdinal };
      const fault = this.dispatch([owner], event, depth, signals, this.liveSpanIds, {
        contactCause,
        orderedScore,
        continuation,
      });
      if (fault) return { signals: [], fault };
      // A call from the last frame can only finish on that same frame. It
      // must not immediately launch the same sequence from the top again.
      if (event.kind === 'frameEntered' && event.frame === position.frame)
        frame = frame?.filter((binding) => binding !== owner);
    }
    // Only skip frame entry if the resumed caller actually leaves.
    const leaving = orderedScore.some((effect) => {
      if (!isScoreNavigation(effect)) return false;
      if (effect.kind === 'return') return arrival.hasCaller;
      if (effect.kind === 'step-forward') return arrival.canStepForward;
      if (effect.kind === 'step-backward') return arrival.canStepBackward;
      return true;
    });
    if (frame && !leaving) {
      const fault = this.dispatch(
        frame,
        { ...context, kind: 'frameEntered' },
        depth,
        signals,
        this.liveSpanIds,
        { contactCause, orderedScore },
      );
      if (fault) return { signals: [], fault };
    }
    return {
      signals: [
        ...signals,
        ...orderedScore.map((effect) => (effect.kind === 'signal' ? effect.signal : effect)),
      ],
    };
  }

  /** Close the last live visit. There is no next frame to consume generated Score signals. */
  finalize(tick: number, score: StudioScoreSnapshot): StudioBehaviorFault | undefined {
    if (!score.started || !(this.frameExits.size || this.scenes.size || this.movie.length)) return;
    this.startTick(tick);
    const { sceneId, frame } = score.position;
    const context = { sceneId, frame, tick, arrivalOrdinal: score.arrivalOrdinal };
    return (
      (this.liveFrameExited
        ? undefined
        : this.dispatch(
            this.frameExits.get(frameKey(sceneId, frame)),
            { ...context, kind: 'frameExited' },
            0,
            [],
            score.activeSpanIds,
          )) ??
      this.dispatch(
        this.scenes.get(sceneId),
        { ...context, kind: 'sceneExited' },
        0,
        [],
        score.activeSpanIds,
      ) ??
      this.dispatch(this.movie, { ...context, kind: 'movieStopped' }, 0, [], score.activeSpanIds)
    );
  }

  contacts(
    contacts: readonly StudioPhysicsContact[],
    score: StudioScoreSnapshot,
    membershipDepths?: ReadonlyMap<string, number>,
  ): {
    signals: (StudioPhysicsContactSignal | StudioScoreScriptAction)[];
    fault?: StudioBehaviorFault;
  } {
    const active = this.liveSpanIds
      ? this.activeSpans
      : new Map(score.activeSpanIds.map((id) => [this.spans.get(id)!.spriteId, id]));
    const signals: (StudioPhysicsContactSignal | StudioScoreScriptAction)[] = [];
    for (const contact of contacts) {
      const { tick, bodyAId, bodyBId, colliderAId, colliderBId } = contact;
      const { id: contactId, kind: contactKind } = contact;
      const depth = Math.max(
        membershipDepths?.get(bodyAId) ?? 0,
        membershipDepths?.get(bodyBId) ?? 0,
      );
      const cause = { contact, depth };
      const contactSignals: ScoreOutput[] = [];
      const normalImpulseMilliNs =
        contactKind === 'impact'
          ? Math.min(
              Number.MAX_SAFE_INTEGER,
              Math.max(0, Math.round((contact.normalImpulseNs ?? 0) * 1000)),
            )
          : 0;
      this.startTick(tick);
      for (const [bodyId, colliderId, otherBodyId, otherColliderId] of [
        [bodyAId, colliderAId, bodyBId, colliderBId],
        [bodyBId, colliderBId, bodyAId, colliderAId],
      ]) {
        if (this.absentBodies.has(bodyId)) continue;
        for (const spriteId of this.spritesByBody.get(bodyId) ?? []) {
          const spanId = active.get(spriteId);
          if (spanId === undefined && this.scheduledSprites.has(spriteId)) continue;
          const fault = this.dispatch(
            this.sprites.get(spriteId),
            {
              ...score.position,
              kind: contactEvents[contactKind],
              tick,
              arrivalOrdinal: score.arrivalOrdinal,
              spriteId,
              spanId: spanId ?? '',
              bodyId,
              colliderId,
              otherBodyId,
              otherColliderId,
              contactId,
              contactKind,
              normalImpulseMilliNs,
            },
            0,
            contactSignals,
            score.activeSpanIds,
            { contactCause: cause },
          );
          if (fault) return { signals: [], fault };
        }
      }
      for (const signal of contactSignals)
        signals.push(typeof signal === 'string' ? { signal, cause } : signal);
    }
    return { signals };
  }

  canReceiveKey(spriteId: string, phase: StudioKeyData['phase']) {
    if (phase === 'cancel') return !!this.keyboard && spriteId === '';
    // A held key can outlive its placement. The input journal still verifies the owner of the release.
    if (phase === 'up' && this.keyboard && this.runtimeSprites.issued(spriteId)) return true;
    return this.keyTargets.has(spriteId);
  }

  // Score spans, physics membership and script placements can affect focus.
  // Check frame/scene readers separately so normal playback never scans all sprites.
  private keyFocus(opening?: StudioScoreSnapshot) {
    if (!this.activeKeyPlacements) {
      const active =
        opening && this.keyPlacements.length
          ? new Map(opening.activeSpanIds.map((id) => [this.spans.get(id)!.spriteId, id]))
          : this.activeSpans;
      const targets = new Set<string>();
      let reader = false;
      for (const id of this.keyPlacements) {
        const spanId = active.get(id);
        if (this.spriteBodyAbsent(id) || (spanId === undefined && this.scheduledSprites.has(id)))
          continue;
        const castId = this.activeCast(id, spanId, opening?.position.frame)!;
        if (
          this.fields.has(id) ||
          this.artworkCastKeys.has(castId) ||
          this.spriteKeys.get(id)?.some((entry) => matchesSpan(entry, spanId))
        )
          targets.add(id);
        if (
          this.castReaders.has(castId) ||
          this.spriteReaders.get(id)?.some((entry) => matchesSpan(entry, spanId))
        )
          reader = true;
      }
      this.activeKeyPlacements = { targets, reader };
    }
    return this.activeKeyPlacements;
  }

  private hasInstanceKeyReader() {
    if (!this.childOwners.size) return false;
    return this.timers.some(({ senderBindingId, instance, handler }) => {
      if (!instance) return false;
      const owner = this.childOwners.get(senderBindingId);
      return !!owner && studioTimerInstanceReadsKeys(owner.program, instance, handler ?? 'timer');
    });
  }

  keyTargetActive(spriteId: string, opening?: StudioScoreSnapshot) {
    if (!this.keyboard) return false;
    if (
      this.fields.has(spriteId) &&
      (this.fields.focus === 'disabled' || !this.fields.editable(spriteId))
    )
      return false;
    if (spriteId) return this.keyFocus(opening).targets.has(spriteId);
    const sceneId = opening?.position.sceneId ?? this.liveSceneId;
    const frame = frameKey(sceneId, opening?.position.frame ?? this.liveFrame);
    return !!(
      this.primaryBindings('keyDownScript')?.length ||
      this.primaryBindings('keyUpScript')?.length ||
      this.movieKeys.length ||
      this.movieReader ||
      this.hasInstanceKeyReader() ||
      this.frameKeys.has(frame) ||
      this.frameReaders.has(frame) ||
      this.sceneReaders.has(sceneId) ||
      this.keyFocus(opening).reader
    );
  }

  private currentKeyTargets(opening?: StudioScoreSnapshot) {
    const ids = [...this.keyFocus(opening).targets];
    if (this.keyTargetActive('', opening)) ids.unshift('');
    return this.fields.size
      ? ids.filter((id) => !this.fields.has(id) || this.keyTargetActive(id, opening))
      : ids;
  }

  textPlacementActive(id: string, opening?: StudioScoreSnapshot) {
    if (this.fields.has(id)) return this.fieldActive(id, opening);
    if (!this.fields.measuresText(id) || this.spriteBodyAbsent(id)) return false;
    const spanId = opening
      ? opening.activeSpanIds.find((span) => this.spans.get(span)?.spriteId === id)
      : this.activeSpans.get(id);
    return (
      (spanId !== undefined || !this.scheduledSprites.has(id)) &&
      this.activeCast(id, spanId, opening?.position.frame) === this.castBySprite.get(id)
    );
  }

  fieldActive(spriteId: string, opening?: StudioScoreSnapshot) {
    return this.fields.has(spriteId) && this.keyFocus(opening).targets.has(spriteId);
  }

  private focusField(id: string) {
    if (this.fields.focus !== id && (this.fields.has(id) || this.fields.has(this.fields.focus)))
      this.clearHeldKeys();
    this.fields.setFocus(id);
  }

  keyHeld(code: string) {
    return this.keyboard?.heldCodes.includes(code) ?? false;
  }

  clearHeldKeys(code?: string) {
    if (this.keyboard?.heldCodes.length) this.updateHeldKeys(code);
  }

  // Replace the snapshot so earlier traces retain the original layout, even
  // when a repeat changes the character or the last pressed key is released.
  private updateHeldKeys(code?: string, key?: string) {
    const previous = this.keyboard;
    if (!previous) return;
    const held = new Map<string, string>();
    if (code !== undefined) {
      previous.heldCodes.forEach((value, i) =>
        held.set(value, previous.heldKeys?.[i] ?? previous.lastKey),
      );
      if (key === undefined) held.delete(code);
      else held.set(code, key);
    }
    const lastCode = key !== undefined && code !== undefined ? code : previous.lastCode;
    this.keyboard = {
      heldCodes: [...held.keys()],
      ...((held.size > 1 || (held.size === 1 && !held.has(lastCode))) && {
        heldKeys: [...held.values()],
      }),
      lastCode,
      lastKey: key ?? previous.lastKey,
    };
  }

  // A prior input in this same worker boundary may just have released a channel.
  private currentSpan(spriteId: string, score: StudioScoreSnapshot) {
    return this.liveSpanIds
      ? this.activeSpans.get(spriteId)
      : score.activeSpanIds.find((id) => this.spans.get(id)?.spriteId === spriteId);
  }
  private stagePlacement(spriteId: string, tick: number, score: StudioScoreSnapshot) {
    const spanId = this.currentSpan(spriteId, score);
    if (
      this.spriteBodyAbsent(spriteId) ||
      (spanId === undefined && this.scheduledSprites.has(spriteId))
    )
      return;
    return {
      ...score.position,
      tick,
      arrivalOrdinal: score.arrivalOrdinal,
      spriteId,
      spanId: spanId ?? '',
      castId: this.activeCast(spriteId, spanId, score.position.frame) ?? '',
      bodyId: this.bodyBySprite.get(spriteId) ?? '',
    };
  }

  deliverField(
    input: StudioStageFieldIntent,
    tick: number,
    score: StudioScoreSnapshot,
    cutRevision?: number,
  ): { signals: DeliveryEffect[]; fault?: StudioBehaviorFault } {
    const signals: DeliveryEffect[] = [];
    const focus = this.fields.focus;
    // Admission may precede a script-driven change of focus, text or placement.
    if (
      focus === 'disabled' ||
      !this.fieldActive(input.spriteId) ||
      !this.fields.editable(input.spriteId) ||
      (input.action !== 'focus' && focus !== input.spriteId)
    )
      return { signals };
    if (input.action !== 'insert' && input.action !== 'cut') {
      if (!this.fields.select(input) && input.action !== 'select') {
        // A handler replaced the text since admission. Retain its valid caret,
        // but honor an admitted focus change and release the old target's keys.
        this.focusField(input.action === 'blur' ? 'score' : input.spriteId);
      }
      if (this.fields.focus !== focus) this.clearHeldKeys();
      return { signals };
    }
    if (input.action === 'cut') {
      const field = this.fields.get(input.spriteId);
      if (
        !field ||
        field.start !== input.start ||
        field.end !== input.end ||
        !this.fields.textUnchanged(input.spriteId, input.observedRevision) ||
        this.fields.scriptRevision(input.spriteId) !== cutRevision
      )
        return { signals };
    }
    const clipboard = isStudioClipboardEdit(input);
    const keys: FieldKey[] =
      input.action === 'cut' ? studioFieldCutKeys(input) : studioFieldInsertKeys(input);
    const mode = this.fields.modeRevision(input.spriteId);
    for (const key of keys) {
      if (
        mode !== this.fields.modeRevision(input.spriteId) ||
        // A prior command or pasted character can turn off editing before
        // delivery. Always release a synthetic key that was already pressed.
        (key.phase === 'down' &&
          (this.fields.focus !== focus || (clipboard && !this.editShortCutsEnabled)))
      )
        break;
      const result = this.deliverKey(
        key,
        tick,
        score,
        input.action === 'insert' ? input.input : 'cut',
        key.pasteRuns,
      );
      if (result.fault) return result;
      signals.push(...result.signals);
    }
    return { signals };
  }

  deliverKey(
    input: StudioKeyData & { spriteId: string },
    tick: number,
    score: StudioScoreSnapshot,
    operation?: 'paste' | 'composition' | 'cut',
    pasteRuns?: FieldKey['pasteRuns'],
  ): { signals: DeliveryEffect[]; fault?: StudioBehaviorFault } {
    const { spriteId, phase, key, code, repeat, shift, ctrl, alt, meta } = input;
    if (!this.keyboard || !this.canReceiveKey(spriteId, phase)) return { signals: [] };
    const active = this.keyTargetActive(spriteId);
    const field = this.fields.has(spriteId);
    if (phase === 'down' && (!active || (field && this.fields.focus !== spriteId)))
      return { signals: [] };
    // A release still takes effect if the sprite left the Stage before delivery.
    if (phase === 'down') {
      if (!repeat) this.recordKeyActivity(tick);
      this.updateHeldKeys(code, key);
    } else this.clearHeldKeys(phase === 'up' ? code : undefined);

    if (!active) return { signals: [] };
    const placement = this.stagePlacement(spriteId, tick, score);
    if (!placement) return { signals: [] };
    const context = { ...placement, phase, key, code, repeat, shift, ctrl, alt, meta };
    const { sceneId, frame, castId } = placement;
    this.startTick(tick);
    const orderedScore: StudioBehaviorScoreIntent[] = [];
    const mode = this.fields.modeRevision(spriteId);
    const edit =
      field && phase === 'down' && (operation !== undefined || !isStudioClipboardKey(code))
        ? { allowed: true }
        : undefined;
    const cut = operation === 'cut' ? this.fields.scriptRevision(spriteId) : undefined;
    const fault = this.dispatchChain(
      [
        this.primaryDelivery({ ...context, kind: 'primaryKey' }),
        [this.spriteKeys.get(spriteId), { ...context, kind: 'spriteKey' }],
        [this.castKeys.get(castId), { ...context, kind: 'castKey' }],
        [this.frameKeys.get(frameKey(sceneId, frame)), { ...context, kind: 'frameKey' }],
        [this.movieKeys, { ...context, kind: 'movieKey' }],
      ],
      score.activeSpanIds,
      [],
      0,
      { edit, orderedScore },
    );
    if (edit && mode === this.fields.modeRevision(spriteId))
      this.fields.key(
        { ...input, kind: 'stage-key', pasteRuns },
        edit.allowed &&
          !fault &&
          (operation === undefined || operation === 'composition' || this.editShortCutsEnabled) &&
          (cut === undefined || cut === this.fields.scriptRevision(spriteId)),
        operation === 'paste' || operation === 'composition',
      );
    return fault ? { signals: [], fault } : { signals: deliveryEffects(orderedScore) };
  }

  deliverPointer(
    input: StudioPointerData & StudioPointerHit & { spriteId: string },
    tick: number,
    score: StudioScoreSnapshot,
    pointerTextRevision?: number,
  ): {
    signals: DeliveryEffect[];
    fault?: StudioBehaviorFault;
  } {
    // Edits queued ahead of this sample invalidate the glyph, never the release.
    if (!this.fields.textUnchanged(input.spriteId, pointerTextRevision))
      input = { ...input, charIndex: 0, wordIndex: 0, lineIndex: 0 };
    const {
      spriteId,
      phase,
      pointerType,
      button,
      x,
      y,
      shift,
      ctrl,
      alt,
      meta,
      charIndex = 0,
      wordIndex = 0,
      lineIndex = 0,
    } = input;
    const placement = this.stagePlacement(spriteId, tick, score);
    if (this.observePointer && this.inputState) {
      const hit = input.hitSpriteId ?? spriteId;
      // Press ownership drives delivery. The actual hit may be a different
      // placement, including another member of a Cast sequence.
      const under = hit === spriteId ? placement : this.stagePlacement(hit, tick, score);
      const member = hit && this.canPointAt(hit, false) ? (under?.castId ?? '') : '';
      this.inputState = sampleStudioPointer(this.inputState, input, tick, member);
      this.hitTextRevision =
        this.inputState.charIndex && this.fields.has(hit) ? this.fields.state.revision : undefined;
      // The letterbox is observable but isn't the Stage background.
      if (input.inside === false && phase === 'move' && !spriteId) return { signals: [] };
    }
    if (!placement || !this.canPointAt(spriteId, charIndex > 0)) return { signals: [] };
    const { sceneId, frame, castId } = placement;
    this.dragPointer(input, placement.spanId);
    const context = {
      ...placement,
      phase,
      pointerType,
      button,
      x,
      y,
      shift,
      ctrl,
      alt,
      meta,
      charIndex,
      wordIndex,
      lineIndex,
    };
    this.startTick(tick);
    const orderedScore: StudioBehaviorScoreIntent[] = [];
    const fault = this.dispatchChain(
      [
        this.primaryDelivery({ ...context, kind: 'primaryPointer' }),
        [this.spritePointers.get(spriteId), { ...context, kind: 'spritePointer' }],
        [this.castPointers.get(castId), { ...context, kind: 'castPointer' }],
        [this.framePointers.get(frameKey(sceneId, frame)), { ...context, kind: 'framePointer' }],
        [this.moviePointers, { ...context, kind: 'moviePointer' }],
      ],
      score.activeSpanIds,
      [],
      0,
      { orderedScore },
    );
    return fault ? { signals: [], fault } : { signals: deliveryEffects(orderedScore) };
  }

  deliverMessage(
    { message, source, depth, contactCause }: PendingStudioSpriteMessage,
    tick: number,
    score: StudioScoreSnapshot,
  ): { signals: DeliveryEffect[]; fault?: StudioBehaviorFault } {
    const { recipientSpriteId: spriteId, senderSpriteId, senderBindingId, name } = message;
    const spanId = this.currentSpan(spriteId, score);
    const event: BehaviorStudioEvent = {
      ...score.position,
      kind: 'spriteMessage',
      tick,
      arrivalOrdinal: score.arrivalOrdinal,
      spriteId,
      spanId: spanId ?? '',
      bodyId: this.bodyBySprite.get(spriteId) ?? '',
      message: name,
      ...(message.payload && { payload: message.payload }),
      ...(message.args && { args: message.args }),
      senderSpriteId,
      senderBindingId,
    };
    const castId = this.activeCast(spriteId, spanId, score.position.frame);
    const inactive =
      castId === undefined ||
      this.spriteBodyAbsent(spriteId) ||
      (spanId === undefined && this.scheduledSprites.has(spriteId));
    this.startTick(tick);
    const before = this.handlersAtTick;
    const signals: ScoreOutput[] = [];
    let fault: StudioBehaviorFault | undefined;
    if (!inactive) {
      const { sceneId, frame } = score.position;
      const chain: [ActiveBinding[] | undefined, BehaviorStudioEvent][] = [
        [this.listeners.get(spriteId), event],
        [this.castListeners.get(castId), { ...event, kind: 'castMessage', castId }],
        [
          this.frameListeners.get(frameKey(sceneId, frame)),
          { ...event, kind: 'frameMessage', castId },
        ],
        [this.movieListeners, { ...event, kind: 'movieMessage', castId }],
      ];
      fault = this.dispatchChain(chain, score.activeSpanIds, signals, depth, {
        message,
        contactCause,
      });
    }
    if (this.handlersAtTick === before) {
      const outcome = inactive ? 'inactive' : 'unhandled';
      this.trace.push({
        ...source,
        event,
        outcome: 'applied',
        detail: `Sprite message “${name}” was ${outcome}.`,
        message: { ...message, outcome },
      });
    }
    return fault
      ? { signals: [], fault }
      : {
          signals: signals.map((signal) =>
            typeof signal === 'string'
              ? { signal, depth: depth + 1, cause: contactCause }
              : { ...signal, depth: depth + 1, cause: contactCause },
          ),
        };
  }

  private primaryBindings(slot: StudioPrimarySlot) {
    const kind = defaultPrimaryScripts[slot];
    const name = this.primaryScripts?.[slot] ?? kind;
    if (name !== kind) return this.namedPrimaries[kind].get(name);
    return kind === 'primaryPointer' ? this.primaryPointers : this.primaryKeys;
  }

  private primaryDelivery(
    event: Extract<BehaviorStudioEvent, { kind: 'primaryPointer' | 'primaryKey' }>,
  ): [ActiveBinding[] | undefined, BehaviorStudioEvent] {
    const { kind, phase } = event;
    const slot =
      kind === 'primaryKey'
        ? phase === 'down'
          ? 'keyDownScript'
          : phase === 'up'
            ? 'keyUpScript'
            : undefined
        : phase === 'down'
          ? 'mouseDownScript'
          : phase === 'up' || phase === 'upOutside'
            ? 'mouseUpScript'
            : undefined;
    if (!slot) return [kind === 'primaryKey' ? this.primaryKeys : this.primaryPointers, event];
    // Freeze the route for this delivery. A handler can redirect the next one.
    const handler = this.primaryScripts?.[slot];
    return [
      this.primaryBindings(slot),
      handler && handler !== kind ? { ...event, handler } : event,
    ];
  }

  private dispatchChain(
    chain: [ActiveBinding[] | undefined, BehaviorStudioEvent][],
    activeSpanIds: readonly string[],
    signals: ScoreOutput[],
    depth: number,
    {
      message,
      contactCause,
      edit,
      navigation,
      orderedScore,
    }: {
      message?: StudioSpriteMessage;
      contactCause?: StudioPhysicsContactCause;
      edit?: { allowed: boolean };
      navigation?: EventDelivery['navigation'];
      orderedScore?: StudioBehaviorScoreIntent[];
    } = {},
  ): StudioBehaviorFault | undefined {
    for (const [bindings, received] of chain) {
      if (!bindings?.length) continue;
      const delivery: EventDelivery = { message, handled: false, navigation };
      const fault = this.dispatch(bindings, received, depth, signals, activeSpanIds, {
        contactCause,
        delivery,
        orderedScore,
      });
      if (edit && delivery.consumed) edit.allowed = false;
      if (fault || delivery.propagation === 'stopEvent') return fault;
      // Only a custom message continues automatically after sprite peers.
      // System events require pass to continue past any matching tier.
      if (received.kind !== 'spriteMessage' && delivery.handled && delivery.propagation !== 'pass')
        break;
    }
  }

  nextMediaTick() {
    return this.media?.nextTick() ?? Infinity;
  }

  deferPausedPlayback(elapsed: number) {
    this.timers.defer(elapsed);
    this.media?.defer(elapsed);
  }

  private mediaChannel(spanId: string) {
    const channelId = this.spans.get(spanId)?.channelId;
    if (!channelId) return 0;
    if (!this.mediaChannels.size) {
      const counts = new Map<string, number>();
      for (const { id, sceneId } of this.project.channels) {
        const channel = (counts.get(sceneId) ?? 0) + 1;
        counts.set(sceneId, channel);
        this.mediaChannels.set(id, channel);
      }
    }
    return this.mediaChannels.get(channelId) ?? 0;
  }

  deliverMedia(
    tick: number,
    score: StudioScoreSnapshot,
  ): {
    signals: DeliveryEffect[];
    fault?: StudioBehaviorFault;
  } {
    this.startTick(tick);
    const orderedScore: StudioBehaviorScoreIntent[] = [];
    const { sceneId, frame } = score.position;
    for (const { source, castId, timeMs, cue } of this.media?.takeDue(tick) ?? []) {
      const video = typeof source === 'string';
      const spriteId = video ? source : '';
      const spanId = video ? (this.currentSpan(spriteId, score) ?? '') : '';
      const context = {
        sceneId,
        frame,
        tick,
        arrivalOrdinal: score.arrivalOrdinal,
        spriteId,
        spanId,
        bodyId: this.bodyBySprite.get(spriteId) ?? '',
        castId,
        timeMs,
        mediaKind: video ? ('video' as const) : ('audio' as const),
        channel: video ? this.mediaChannel(spanId) : source,
      };
      const sprite = video ? this.sprites.get(spriteId) : undefined;
      const member = this.castMedia.get(castId);
      const current = this.frameMedia.get(frameKey(sceneId, frame));
      const fault = this.dispatchChain(
        cue
          ? [
              [sprite, { ...context, ...cue, kind: 'spriteCuePassed' }],
              [member, { ...context, ...cue, kind: 'castCuePassed' }],
              [current, { ...context, ...cue, kind: 'frameCuePassed' }],
              [this.movie, { ...context, ...cue, kind: 'cuePassed' }],
            ]
          : [
              [sprite, { ...context, kind: 'spriteMediaEnded' }],
              [member, { ...context, kind: 'castMediaEnded' }],
              [current, { ...context, kind: 'frameMediaEnded' }],
              [this.movie, { ...context, kind: 'mediaEnded' }],
            ],
        score.activeSpanIds,
        [],
        0,
        { orderedScore },
      );
      if (fault) return { signals: [], fault };
    }
    return { signals: deliveryEffects(orderedScore) };
  }

  /** Run after same-tick message delivery, before the Score advances. */
  deliverTimers(
    tick: number,
    score: StudioScoreSnapshot,
  ): {
    signals: DeliveryEffect[];
    fault?: StudioBehaviorFault;
  } {
    this.startTick(tick);
    const signals: ScoreOutput[] = [];
    const context = { ...score.position, tick, arrivalOrdinal: score.arrivalOrdinal };
    for (let due = this.timers.takeDue(tick); due; due = this.timers.takeDue(tick)) {
      const { source, timer } = due;
      let event: BehaviorStudioEvent;
      let bindings: ActiveBinding[] | undefined = this.movie;
      let inactive = false;
      if ('activity' in timer) {
        const handler = this.timers.timeoutHandler;
        if (handler) bindings = this.namedTimeouts.get(handler);
        event = { ...context, kind: 'timeOut', ...timer, ...(handler && { handler }) };
      } else {
        const { name: timerName, spriteId, ...fields } = timer;
        if (spriteId === undefined) {
          event = { ...context, kind: 'timer', timerName, ...fields };
          if (timer.instance) {
            const owner = this.childOwners.get(timer.senderBindingId);
            bindings = owner ? [owner] : undefined;
          }
        } else {
          const spanId = this.currentSpan(spriteId, score);
          inactive =
            this.spriteBodyAbsent(spriteId) ||
            (spanId === undefined && this.scheduledSprites.has(spriteId));
          bindings = this.sprites.get(spriteId);
          event = {
            ...context,
            kind: 'spriteTimer',
            timerName,
            ...fields,
            spriteId,
            spanId: spanId ?? '',
            bodyId: this.bodyBySprite.get(spriteId) ?? '',
          };
        }
      }
      if (due.exhausted) {
        const detail = `Studio exceeded ${BEHAVIOR_LIMITS.studioTimerFirings} timer callbacks in one run.`;
        this.trace.push({ ...source, event, outcome: 'error', timerOutcome: 'limit', detail });
        return {
          signals: [],
          fault: {
            ...source,
            event,
            message: `${source.name} (${source.line}:${source.column}): ${detail}`,
          },
        };
      }
      const before = this.handlersAtTick;
      if (!inactive) {
        const fault = this.dispatch(bindings, event, 0, signals, score.activeSpanIds);
        if (fault) return { signals: [], fault };
      }
      if (before === this.handlersAtTick) {
        const timerOutcome = inactive ? 'inactive' : 'unhandled';
        const label = 'name' in timer ? `Timer “${timer.name}”` : 'Inactivity timeout';
        this.trace.push({
          ...source,
          event,
          outcome: 'applied',
          timerOutcome,
          detail: `${label} was ${timerOutcome}.`,
        });
      }
    }
    return {
      signals: signals.map((signal) =>
        typeof signal === 'string' ? { signal, depth: 1 } : signal,
      ),
    };
  }

  private startTick(tick: number) {
    if (tick === this.previousTick) return;
    this.previousTick = tick;
    this.handlersAtTick = 0;
  }

  private dispatch(
    bindings: readonly ActiveBinding[] | undefined,
    received: BehaviorStudioEvent,
    depth: number,
    signals: ScoreOutput[],
    activeSpanIds: readonly string[],
    {
      orderedScore,
      contactCause,
      delivery,
      continuation,
      exitTempo,
    }: {
      exitTempo?: TempoSample;
      orderedScore?: StudioBehaviorScoreIntent[];
      contactCause?: StudioPhysicsContactCause;
      delivery?: EventDelivery;
      continuation?: StudioSequenceContinuation;
    } = {},
  ): StudioBehaviorFault | undefined {
    // Sample active children before ordinary handlers can register or retire a timer.
    // Each child gets the lifecycle event once, even when it owns several timers.
    if (
      this.childOwners.size &&
      (received.kind === 'moviePrepared' ||
        received.kind === 'movieStarted' ||
        received.kind === 'movieStopped' ||
        received.kind === 'framePrepared' ||
        received.kind === 'frameExited') &&
      !received.instance
    ) {
      for (const { senderBindingId, instance } of this.timers.instances()) {
        const owner = this.childOwners.get(senderBindingId);
        if (!owner) continue;
        const fault = this.dispatch(
          [owner],
          { ...received, instance },
          depth,
          signals,
          activeSpanIds,
          {
            contactCause,
            exitTempo,
          },
        );
        if (fault) return fault;
      }
    }
    for (const entry of bindings ?? []) {
      // A previous panorama handler may already have changed the view or
      // released this Score placement. Do not pass an obsolete event onward.
      if (delivery?.navigation && !delivery.navigation.current()) return;
      if (!matchesSpan(entry, 'spanId' in received ? received.spanId : undefined)) continue;
      // Recheck each local Lingo handler. A preceding handler can pass the
      // same keystroke after moving focus or locking the original field.
      if (
        entry.fieldKeysOnly &&
        (received.kind === 'spriteKey' || received.kind === 'castKey') &&
        (this.fields.focus !== received.spriteId || !this.fields.editable(received.spriteId))
      )
        continue;
      const event: BehaviorStudioEvent =
        received.kind === 'spriteContactBegin' &&
        entry.program.handlers.some(({ kind }) => kind === 'spriteContact')
          ? { ...received, kind: 'spriteContact', contactKind: 'begin', normalImpulseMilliNs: 0 }
          : received;
      const handler = behaviorHandlerLocation(entry.program, event);
      if (!handler) continue;
      const { name, id: definitionId } = entry.source;
      const identity = { instanceId: entry.binding.id, definitionId, name };
      let listenerSpriteIds: readonly string[] | undefined;
      let timers: readonly StudioTimerSnapshot[] | undefined;
      const timeoutState =
        entry.program.usesTimeout || this.debugObserver
          ? this.timers.movieTimeout(event.tick)
          : undefined;
      let mediaCuePositions: StudioMediaCueSample[] | undefined;
      const directToStageSamples: StudioDirectToStage[] | undefined = entry.program
        .usesDirectToStage
        ? []
        : undefined;
      const spriteDirectToStageSamples: StudioVectorStageSample[] | undefined = entry.program
        .usesSpriteDirectToStage
        ? []
        : undefined;
      let runtimeGifSamples: RuntimeGifSample[] | undefined;
      let mediaTrackSamples: StudioTrackSample[] | undefined;
      const captureTrack = (spriteId: string) => {
        mediaTrackSamples ??= [];
        const prior = mediaTrackSamples.find((p) => p.spriteId === spriteId);
        if (prior) return prior;
        if (this.spriteBodyAbsent(spriteId)) return;
        const source = this.sampleCue(spriteId, event.tick);
        if (!source) return;
        const sample = this.mediaTransport().trackSample(spriteId, source.castId, source.timeMs);
        if (sample) mediaTrackSamples.push(sample);
        return sample;
      };
      let panoramaSamples: StudioPanoramaSample[] | undefined;
      const capturePanorama = (spriteId: string) => {
        panoramaSamples ??= [];
        const sample = panoramaSamples.find((s) => s.spriteId === spriteId);
        if (sample) return sample;
        const camera = this.panoramas.get(spriteId);
        const layout = camera && this.canNavigatePanorama(spriteId) && this.hitLayout(spriteId);
        if (!camera || !layout) return;
        const value = samplePanoramaLayout(camera.state, layout);
        panoramaSamples.push(value);
        return value;
      };
      if (isStudioPanoramaEvent(event.kind) && 'spriteId' in event) capturePanorama(event.spriteId);
      let inputState: StudioInputState | undefined;
      let editShortCutsEnabled: boolean | undefined;
      let itemDelimiter: string | undefined;
      let clock: StudioClock | undefined;
      let timerStartTick: number | undefined;
      let randomSeed: number | undefined;
      let floatPrecision: number | undefined;
      let traceSettings: StudioTraceSettings | undefined;
      let tempoSample: TempoSample | undefined;
      let spriteGeometry: StudioBehaviorTrace['spriteGeometry'];
      let spriteHits: StudioBehaviorTrace['spriteHits'];
      const child = studioInstanceCallback(entry.program, event)?.definition;
      const sampleKeyboard =
        (child ? child.usesKeyboard : entry.program.keyboardReaderEvents?.includes(event.kind)) ||
        isStudioKeyEvent(event.kind)
          ? this.keyboard
          : undefined;
      const keyboard =
        sampleKeyboard && entry.program.usesCommandModifier
          ? { ...sampleKeyboard, commandModifier: this.commandModifier }
          : sampleKeyboard;
      const fieldState = (
        child ? child.usesFields : entry.program.fieldReaderEvents?.includes(event.kind)
      )
        ? { focus: this.fields.focus, values: this.fields.fieldValues }
        : undefined;
      let fields: { focus: string; values: StudioFieldValue[] } | undefined;
      const captureFields = () => (fields ??= { focus: this.fields.focus, values: [] });
      function captureField(value: StudioFieldValue) {
        const { values } = captureFields();
        const index = values.findIndex((v) => v.spriteId === value.spriteId);
        if (index < 0) values.push(value);
        else values[index] = { ...values[index], ...value };
      }
      const record = (
        outcome: StudioBehaviorTrace['outcome'],
        { line, column }: BehaviorLocation,
        detail?: string,
        message?: StudioSpriteMessageTrace,
      ) => {
        const row: StudioBehaviorTrace = {
          ...identity,
          ...(continuation && { resumedFromLine: continuation.line }),
          ...(listenerSpriteIds && { listenerSpriteIds }),
          ...(timers && { timers }),
          ...(timeoutState && entry.program.usesTimeout && { timeoutState }),
          ...(directToStageSamples && { directToStageSamples }),
          ...(spriteDirectToStageSamples && { spriteDirectToStageSamples }),
          ...(runtimeGifSamples && { runtimeGifSamples }),
          ...(mediaTrackSamples && { mediaTrackSamples }),
          ...(mediaCuePositions && { mediaCuePositions }),
          ...(panoramaSamples && { panoramaSamples }),
          ...(inputState && { inputState }),
          ...(spriteGeometry && { spriteGeometry }),
          ...(spriteHits && { spriteHits }),
          ...(keyboard && { keyboard }),
          ...(editShortCutsEnabled !== undefined && { editShortCutsEnabled }),
          ...(itemDelimiter !== undefined && { itemDelimiter }),
          ...(clock && { clock }),
          ...(timerStartTick !== undefined && { timerStartTick }),
          ...(randomSeed !== undefined && { randomSeed }),
          ...(floatPrecision !== undefined && { floatPrecision }),
          ...(traceSettings && { traceSettings }),
          ...tempoSample,
          ...(fields && { fields }),
          event,
          outcome,
          line,
          column,
          ...(detail === undefined ? {} : { detail }),
          ...(message === undefined ? {} : { message }),
        };
        this.trace.push(row);
        return row;
      };
      const pixels = entry.program.usesBitmaps ? this.runtimeBitmaps.begin(event.tick) : undefined;
      const vectors = entry.program.usesVectors ? this.runtimeVectors.begin(event.tick) : undefined;
      let appliedPixels: StudioBitmapAction[] | undefined;
      let appliedVectors = 0;
      const fail = (
        { line, column }: BehaviorLocation,
        detail: string,
        message = `${name} (${line}:${column}): ${detail}`,
      ): StudioBehaviorFault => {
        if (appliedPixels) pixels?.commit(appliedPixels);
        if (appliedVectors) vectors?.commit(appliedVectors);
        record(
          'error',
          { line, column },
          detail,
          delivery?.message && { ...delivery.message, outcome: 'faulted' },
        );
        return { ...identity, event: { ...event }, line, column, message };
      };

      if (++this.handlersAtTick > handlersPerTick) {
        const message = `Studio exceeded ${handlersPerTick} Behavior handlers at tick ${event.tick}.`;
        return fail(handler, message, message);
      }
      // A watch may read the live tempo even when the script never reads it.
      // Only a script's own onFrameTempoRead callback records a trace sample.
      const tempo =
        entry.program.usesFrameTempo || this.debugObserver
          ? (exitTempo ?? this.readTempo?.())
          : undefined;
      let placements:
        | Map<StudioPlacementAction, { count: number; settings: StudioTraceSettings }>
        | undefined;
      const evaluation = runBehavior(entry.program, entry.parameters, event, {
        onDebugStatement: this.debugObserver?.(identity, event),
        onProposePlacement: this.unseenCast
          ? (action, count, settings) => {
              (placements ??= new Map()).set(action, { count, settings });
            }
          : undefined,
        systemDate: (tick) => {
          clock = this.clock ??= captureStudioClock();
          this.readDate ??= studioSystemDateReader(clock);
          return this.readDate(tick);
        },
        clock: (tick, kind, format) => {
          clock = this.clock ??= captureStudioClock();
          this.readClock ??= studioClockReader(clock);
          return this.readClock(tick, kind, format);
        },
        traceSettings: this.traceSettings,
        onReadTraceSettings: (settings) => {
          traceSettings = settings;
        },
        floatPrecision: this.floatPrecision,
        onReadFloatPrecision: (precision) => {
          floatPrecision = precision;
        },
        randomSeed: this.randomSeed ?? this.initialRandomSeed,
        onReadRandomSeed: (seed) => {
          randomSeed = seed;
        },
        timerStartTick: this.timerStartTick,
        onReadTimer: () => {
          timerStartTick = this.timerStartTick;
        },
        frameTempo: tempo?.frameTempo,
        authoredFrameTempo: tempo?.authoredFrameTempo,
        onFrameTempoRead: () => {
          tempoSample = tempo;
        },
        continuation: continuation?.execution,
        bitmap: pixels?.apply,
        vector: vectors?.apply,
        state: entry.state,
        globals: this.globals,
        globalDeclarations: this.globalDeclarations,
        timers: () => (timers ??= this.timers.registered()),
        timeoutState,
        spriteDirectToStage: spriteDirectToStageSamples
          ? vectorStageReader(this.project, (target) => {
              const sample = this.runtimeSprites.vectorStageSample(target);
              if (!sample) return;
              if (sample.channel === undefined)
                sample.enabled = this.spriteDirectToStage.get(sample.spriteId) ?? sample.enabled;
              spriteDirectToStageSamples.push(sample);
              return sample;
            })
          : undefined,
        // The evaluator overlays this handler's writes on the sampled entry
        // values. Only apply them to the shared Cast after evaluation succeeds.
        directToStage: directToStageSamples
          ? (name) => {
              const target = authoredDirectToStage(this.mediaTransport().catalog, name);
              const { castId } = target;
              const enabled = this.directToStage.get(castId) ?? target.enabled;
              directToStageSamples.push({ castId, enabled });
              return enabled;
            }
          : undefined,
        panorama: panoramaReader(this.project, capturePanorama),
        mediaTracks: mediaTrackReader(this.project, captureTrack),
        mediaCues: entry.program.usesMediaCues
          ? studioCueReader(
              () => this.mediaTransport().catalog,
              (target) => {
                const position = this.sampleCue(target, event.tick);
                mediaCuePositions ??= [];
                if (position) mediaCuePositions.push(position);
                return position;
              },
            )
          : undefined,
        timerBindingId: identity.instanceId,
        inputState: this.currentInputState(),
        onReadInputState: (sample) => {
          inputState = sample;
        },
        keyboard,
        fields: fieldState,
        editShortCutsEnabled: this.editShortCutsEnabled,
        itemDelimiter: this.itemDelimiter,
        onReadItemDelimiter: () => {
          itemDelimiter = this.itemDelimiter;
        },
        onReadEditShortCutsEnabled: () => {
          editShortCutsEnabled = this.editShortCutsEnabled;
        },
        onReadFieldFocus: captureFields,
        onReadField: (id) => captureField(this.fields.get(id)!),
        textPointSample: (id) => {
          const value = this.fields.get(id);
          if (!value) return;
          const source = this.hitLayout(id);
          const layout = this.fields.layout(id);
          const quad =
            source && spriteCorners(source.transform, source.scale).flatMap(({ x, y }) => [x, y]);
          const sample = {
            ...value,
            ...(layout && { layout }),
            ...(validTextQuad(quad) && { stageQuad: quad }),
          };
          captureField(sample);
          return sample;
        },
        fieldLayout: (id) => {
          // The trace owns an entry sample only for a script that read row
          // metrics. The live snapshot already links to the journal by sequence.
          const layout = this.fields.layout(id);
          if (layout) {
            const values = captureFields().values;
            const index = values.findIndex((value) => value.spriteId === id);
            if (index >= 0) values[index] = { ...values[index], layout };
          }
          return layout;
        },
        spriteMessageListeners: () =>
          (listenerSpriteIds ??= this.messageListeners(this.liveSpanIds ?? activeSpanIds)),
        spriteHit: (firstId, secondId) => {
          const first = this.hitLayout(firstId),
            second = this.hitLayout(secondId);
          if (!first || !second) return;
          const hit = this.spriteHit(firstId, first, secondId, second);
          (spriteHits ??= []).push(hit);
          return hit;
        },
        spriteGeometry: (spriteId) => {
          // Pure reads share the handler's entry state. Effects are applied below.
          const measured = this.measureSprite(spriteId)?.current.geometry;
          const channel = this.runtimeSprites.get(spriteId)?.channel;
          const constraintId = this.positions.get(spriteId)?.constraintId;
          const geometry = measured && {
            ...measured,
            ...(channel && { channel }),
            ...(this.isMoveable(spriteId) && { moveable: true }),
            ...(constraintId && { constraintId }),
          };
          if (geometry) (spriteGeometry ??= []).push({ spriteId, ...geometry });
          return geometry;
        },
        budget: this.budget,
        depth,
      });
      if (!evaluation.ok) return fail(evaluation.error, evaluation.error.message);
      listenerSpriteIds = evaluation.listenerSpriteIds;
      // Record only channels read by this handler, before it can replace
      // their occupants. A captured trial must not read the live channel.
      if (this.gifs && this.runtimeSprites.size) {
        const captured = new Set<number>();
        for (const effect of evaluation.actions) {
          const sprite = isChannelGifCommand(effect)
            ? this.runtimeSprites.onChannel(effect.channel)
            : isStudioGifCommand(effect)
              ? this.runtimeSprites.get(effect.spriteId)
              : undefined;
          if (
            !sprite ||
            captured.has(sprite.channel) ||
            !this.gifs.hasRuntimeSprite(sprite.spriteId)
          )
            continue;
          const { channel, spriteId, castId } = sprite;
          (runtimeGifSamples ??= []).push({ channel, spriteId, castId });
          captured.add(channel);
        }
      }
      if (this.panoramas.size)
        for (const effect of evaluation.actions)
          if (isStudioPanoramaAction(effect) && effect.kind !== 'cancelNavigation')
            capturePanorama(effect.spriteId);
      let cameraCommands:
        | {
            command: Exclude<StudioPanoramaAction, { kind: 'cancelNavigation' }>;
            camera: BehaviorPanorama;
          }[]
        | undefined;
      let directCommands: Extract<BehaviorStudioAction, { kind: 'setDirectToStage' }>[] | undefined;
      let vectorModes:
        | {
            effect: Extract<
              BehaviorStudioAction,
              { kind: 'setSpriteDirectToStage' | 'setChannelDirectToStage' }
            >;
            entry: StudioVectorStageSample;
            spanId?: string;
          }[]
        | undefined;
      const evaluated = record('handled', continuation ?? handler);
      // Placement actions carry the output position and settings from the
      // exact source line. A later assignment must not rename an earlier load.
      const output = evaluation.output;
      let printed = 0;
      const flushOutput = (end: number) => {
        if (!output) return;
        while (printed < end) {
          const line = output[printed++];
          this.output.push({
            ...identity,
            ...line,
            sequence: ++this.outputSequence,
            arrivalOrdinal: event.arrivalOrdinal,
            event: event.kind,
            sceneId: event.sceneId,
            frame: event.frame,
            tick: event.tick,
            ...(evaluation.outputTruncated && printed === output.length && { truncated: true }),
          });
        }
      };
      if (!placements) flushOutput(output?.length ?? 0);
      const beforeSpans = this.liveSpanIds;
      const leftSpan = () =>
        event.kind === 'spriteExited' ||
        ('spanId' in event &&
          !!event.spanId &&
          !!this.liveSpanIds &&
          this.activeSpans.get(event.spriteId) !== event.spanId);
      for (const effect of evaluation.actions) {
        if (effect.kind === 'setFloatPrecision') {
          record('applied', effect, `Set float precision to ${effect.precision}.`);
        } else if (effect.kind === 'setRandomSeed') {
          record('applied', effect, `Set the random seed to ${effect.seed}.`);
        } else if (effect.kind === 'resetElapsedTimer') {
          this.timerStartTick = event.tick;
          record('applied', effect, 'Reset the elapsed timer.');
        } else if (effect.kind === 'setItemDelimiter') {
          this.itemDelimiter = effect.delimiter;
          record(
            'applied',
            effect,
            'Set item delimiter to ' + JSON.stringify(effect.delimiter) + '.',
          );
        } else if (effect.kind === 'setEditShortCutsEnabled') {
          this.editShortCutsEnabled = effect.enabled;
          record(
            'applied',
            effect,
            effect.enabled ? 'Enabled cut, copy and paste.' : 'Disabled cut, copy and paste.',
          );
        } else if (effect.kind === 'setPrimaryScript') {
          const { handler, slot } = effect;
          const kind = defaultPrimaryScripts[slot];
          if (handler && handler !== kind) {
            const bindings = this.namedPrimaries[kind].get(handler);
            if (!bindings?.length)
              return fail(effect, `Choose an enabled movie script with on ${kind} "${handler}".`);
            if (bindings.length !== 1)
              return fail(
                effect,
                `More than one movie binding defines on ${kind} "${handler}". Choose a unique name.`,
              );
          }
          this.primaryScripts = {
            ...(this.primaryScripts ?? defaultPrimaryScripts),
            [slot]: handler,
          };
          record('applied', effect, `${slot} · ${handler || 'Disconnected'}`);
        } else if (effect.kind === 'flushInputEvents') {
          const count = this.flushInputEvents?.(event.tick) ?? 0;
          record('applied', effect, `Flushed ${count} waiting Stage inputs.`);
        } else if (isStudioPanoramaAction(effect)) {
          if (effect.kind === 'cancelNavigation') {
            if (!delivery?.navigation)
              record('conflict', effect, 'The pending navigation has already closed.');
            else {
              delivery.navigation.cancelled = true;
              record('applied', effect, 'Cancelled panorama navigation.');
            }
            continue;
          }
          const camera = this.panoramas.get(effect.spriteId);
          if (!camera) return fail(effect, 'Choose a panorama sprite.');
          if (
            event.sceneId !== this.liveSceneId ||
            ('spriteId' in event && event.spriteId === effect.spriteId && leftSpan()) ||
            !this.canNavigatePanorama(effect.spriteId)
          ) {
            record('conflict', effect, 'The panorama placement is inactive.');
            continue;
          }
          if (depth >= BEHAVIOR_LIMITS.messageDepth)
            return fail(effect, 'Panorama navigation exceeds the handler depth limit.');
          (cameraCommands ??= []).push({ command: effect, camera });
        } else if (effect.kind === 'setDirectToStage') {
          (directCommands ??= []).push(effect);
        } else if (
          effect.kind === 'setSpriteDirectToStage' ||
          effect.kind === 'setChannelDirectToStage'
        ) {
          // Resolve the current occupant here, after earlier place/remove
          // commands. A later replacement must not inherit this write.
          const sample = this.runtimeSprites.vectorStageSample(
            effect.kind === 'setSpriteDirectToStage' ? effect.spriteId : effect.channel,
          );
          if (!sample) return fail(effect, 'Choose a vector sprite.');
          if (
            sample.channel === undefined &&
            (this.spriteBodyAbsent(sample.spriteId) ||
              (this.scheduledSprites.has(sample.spriteId) &&
                !this.activeSpans.has(sample.spriteId)) ||
              ('spriteId' in event && event.spriteId === sample.spriteId && leftSpan()))
          ) {
            record('conflict', effect, 'The vector sprite has left the Stage.');
            continue;
          }
          (vectorModes ??= []).push({
            effect,
            entry: sample,
            spanId: this.activeSpans.get(sample.spriteId),
          });
        } else if (isStudioGifCommand(effect) || isChannelGifCommand(effect)) {
          // Resolve after prior effects in this handler, including place and remove.
          const occupant =
            'channel' in effect ? this.runtimeSprites.onChannel(effect.channel) : undefined;
          if ('channel' in effect && !occupant)
            return fail(
              effect,
              'Place an animated GIF in runtime channel ' + effect.channel + ' first.',
            );
          const command =
            'channel' in effect ? targetChannelGif(effect, occupant!.spriteId) : effect;
          if (
            event.sceneId !== this.liveSceneId ||
            ('spriteId' in event && event.spriteId === command.spriteId && leftSpan())
          ) {
            record('conflict', effect, 'The previous GIF placement has already closed.');
            continue;
          }
          try {
            if (this.spriteBodyAbsent(command.spriteId)) {
              record('conflict', effect, 'The GIF sprite has no active body.');
              continue;
            }
            if (!this.gifs) return fail(effect, 'Choose an animated GIF sprite.');
            const result = this.gifs.control(command, event.tick, this.liveFrame);
            if (result === undefined)
              record('conflict', effect, 'The GIF sprite is outside its Score span.');
            else record('applied', effect, result);
          } catch (error) {
            return fail(effect, error instanceof Error ? error.message : String(error));
          }
        } else if (isMediaAction(effect)) {
          if (
            event.sceneId !== this.liveSceneId ||
            (event.kind === 'spriteExited' &&
              !this.puppets.spanInScene(event.spanId, event.sceneId))
          ) {
            record('conflict', effect, 'The previous scene has already closed.');
            continue;
          }
          try {
            const media = this.mediaTransport();
            if ('channel' in effect) {
              record('applied', effect, media.sound(effect, event.tick));
            } else {
              const { spriteId } = effect;
              const activeSpan = this.activeSpans.get(spriteId);
              if (
                effect.kind !== 'setTrackEnabled' &&
                activeSpan &&
                this.scoreWaitSpans.has(activeSpan)
              ) {
                record('conflict', effect, 'A media wait in Score controls this video span.');
                continue;
              }
              if (this.spriteBodyAbsent(spriteId)) {
                record('conflict', effect, 'The video sprite has no active body.');
                continue;
              }
              if (
                (this.scheduledSprites.has(spriteId) && !this.activeSpans.has(spriteId)) ||
                ('spriteId' in event && event.spriteId === spriteId && leftSpan())
              ) {
                record('conflict', effect, 'The video sprite is outside its Score span.');
                continue;
              }
              if (effect.kind === 'setTrackEnabled') {
                const source = this.sampleCue(spriteId, event.tick);
                if (!source) throw new Error('Choose a video sprite on the current Stage.');
                record(
                  'applied',
                  effect,
                  media.selectTrack(
                    spriteId,
                    source.castId,
                    effect.track,
                    effect.enabled,
                    source.timeMs,
                  ),
                );
                continue;
              }
              record(
                'applied',
                effect,
                media.video(effect, event.tick, this.activeCast(spriteId), () =>
                  this.mediaOrigin(spriteId, event.tick),
                ),
              );
            }
          } catch (error) {
            return fail(effect, error instanceof Error ? error.message : String(error));
          }
        } else if (
          effect.kind === 'holdScore' ||
          effect.kind === 'playScore' ||
          effect.kind === 'stepScoreForward' ||
          effect.kind === 'stepScoreBackward' ||
          effect.kind === 'puppetTempo'
        ) {
          if (effect.kind === 'playScore') this.timers.resumeScore(event.tick);
          const control: StudioScoreScriptAction =
            effect.kind === 'puppetTempo'
              ? { kind: 'tempo', fps: effect.fps }
              : { kind: scoreCommands[effect.kind] };
          if (orderedScore) orderedScore.push(control);
          else signals.push(control);
          record(
            'applied',
            effect,
            control.kind === 'tempo'
              ? control.fps
                ? 'Script tempo ' + control.fps + ' fps'
                : 'Use saved Score tempo'
              : 'Score ' + control.kind,
          );
        } else if (effect.kind === 'signalScore') {
          if (orderedScore) orderedScore.push({ kind: 'signal', signal: effect.signal });
          else signals.push(effect.signal);
          record('applied', effect, `Score signal: ${effect.signal}`);
        } else if (effect.kind === 'setSpriteMoveable') {
          const numbered = effect.scoreChannel !== undefined;
          if (!numbered && leftSpan()) {
            record('conflict', effect, 'The sprite has left its Score span.');
            continue;
          }
          if (
            numbered &&
            (event.sceneId !== this.liveSceneId ||
              (event.kind === 'spriteExited' &&
                !this.puppets.spanInScene(event.spanId, event.sceneId)))
          ) {
            record('conflict', effect, 'The previous scene has already closed.');
            continue;
          }
          try {
            const id =
              effect.scoreChannel !== undefined
                ? this.puppets.activeSprite(
                    this.liveSceneId,
                    this.liveSpanIds ?? activeSpanIds,
                    effect.scoreChannel,
                  )
                : 'spriteId' in event
                  ? event.spriteId
                  : '';
            if (!id || !this.castBySprite.has(id))
              throw new Error('Choose an active Stage sprite.');
            if (effect.enabled) {
              this.moveable.add(id);
              this.moveableTargets.add(id);
            } else {
              this.moveable.delete(id);
              if (this.drag?.spriteId === id) this.drag = undefined;
            }
            record('applied', effect, effect.enabled ? 'Moveable enabled.' : 'Moveable disabled.');
          } catch (error) {
            return fail(effect, error instanceof Error ? error.message : String(error));
          }
        } else if (effect.kind === 'puppetSprite') {
          if (effect.scoreChannel === undefined && leftSpan()) {
            record('conflict', effect, 'The sprite has left its Score span.');
            continue;
          }
          try {
            record('applied', effect, this.puppet(effect, event));
          } catch (error) {
            return fail(effect, error instanceof Error ? error.message : String(error));
          }
        } else if ('channel' in effect) {
          try {
            const placement = placements?.get(effect);
            if (placement) flushOutput(placement.count);
            this.updateRuntimeSprite(
              effect,
              event.tick,
              effect.kind === 'placeBitmap'
                ? pixels?.castId(effect.bitmap)
                : effect.kind === 'placeVector'
                  ? vectors?.castId(effect.vector)
                  : undefined,
              placement?.settings,
            );
            record('applied', effect, `Runtime channel ${effect.channel} · ${effect.kind}`);
          } catch (error) {
            return fail(effect, error instanceof Error ? error.message : String(error));
          }
        } else if ('bitmap' in effect) {
          (appliedPixels ??= []).push(effect);
          record('applied', effect, `${effect.kind} · ${effect.bitmap}`);
        } else if ('vector' in effect) {
          appliedVectors++;
          record('applied', effect, `${effect.kind} · ${effect.vector}`);
        } else if (
          'name' in effect &&
          (effect.kind === 'drawRectangle' ||
            effect.kind === 'drawEllipse' ||
            effect.kind === 'drawLine')
        ) {
          if (this.drawings.size >= STUDIO_DRAWING_LIMIT && !this.drawings.has(effect.name))
            return fail(
              effect,
              `The Stage supports up to ${STUDIO_DRAWING_LIMIT} drawings. Erase or replace an existing drawing first.`,
            );
          this.drawings.set(effect.name, effect);
          record('applied', effect, `Drew “${effect.name}” on Stage.`);
        } else if (effect.kind === 'eraseDrawing') {
          this.drawings.delete(effect.name);
          record('applied', effect, `Cleared “${effect.name}” from Stage.`);
        } else if (
          effect.kind === 'scrollByLine' ||
          effect.kind === 'scrollByPage' ||
          effect.kind === 'setScrollTop'
        ) {
          if (!this.fieldActive(effect.spriteId))
            return fail(effect, 'Choose an active Stage field to scroll.');
          if (!this.fields.scroll(effect.spriteId, effect))
            return fail(
              effect,
              'Stage is waiting for a field measurement. Limit pending scroll commands to 256.',
            );
          const value = this.fields.get(effect.spriteId)!;
          record(
            'applied',
            effect,
            effect.kind +
              ' ' +
              effect.amount +
              ' · ' +
              effect.spriteId +
              ' · ' +
              (value.scrollMeasured ? value.scrollTop + ' px' : 'Waiting for field layout'),
          );
        } else if (effect.kind === 'setFieldFocus') {
          const { targetId } = effect;
          if (
            targetId !== 'score' &&
            targetId !== 'disabled' &&
            (!this.fieldActive(targetId) || !this.fields.editable(targetId))
          )
            return fail(effect, 'Choose an active editable Stage field, score or disabled.');
          this.focusField(targetId);
          record('applied', effect, `Field focus: ${targetId}.`);
        } else if (effect.kind === 'setSpriteEditable' || effect.kind === 'setMemberEditable') {
          const member = effect.kind === 'setMemberEditable';
          if (!member && leftSpan()) {
            record('conflict', effect, 'The sprite has left the span.');
            continue;
          }
          if (member ? !this.fields.has(effect.spriteId) : !this.fieldActive(effect.spriteId))
            return fail(effect, 'Choose a Stage text field.');
          if (member) this.fields.setMemberEditable(effect.spriteId, effect.editable);
          else this.fields.setSpriteEditable(effect.spriteId, effect.editable);
          const focus = this.fields.focus;
          if (this.fields.has(focus) && !this.fields.editable(focus)) this.focusField('score');
          record(
            'applied',
            effect,
            `${member ? 'Cast member' : 'Sprite'} is now ${effect.editable ? 'editable' : 'read-only'}.`,
          );
        } else if (
          effect.kind === 'setFieldText' ||
          effect.kind === 'setFieldSelection' ||
          effect.kind === 'setSelectedText'
        ) {
          if (!this.fieldActive(effect.spriteId))
            return fail(effect, 'This sprite is not an active editable Stage field.');
          if (effect.kind === 'setFieldSelection') {
            if (!this.fields.setSelection(effect.spriteId, effect.start, effect.end))
              return fail(effect, 'The selected range is no longer valid for this field.');
            record('applied', effect, `Selected Stage field range ${effect.start}–${effect.end}.`);
          } else if (effect.kind === 'setSelectedText') {
            if (!this.fields.replaceSelection(effect.spriteId, effect.text))
              return fail(effect, 'The replacement exceeds the field text limit.');
            record('applied', effect, 'Replaced the Stage field selection.');
          } else {
            this.fields.setText(effect.spriteId, effect.text, effect.runs);
            record('applied', effect, 'Updated Stage field text.');
          }
        } else if (isStudioTimerAction(effect)) {
          try {
            const { line, column } = effect;
            if (
              effect.kind === 'setTimeoutProperty' &&
              effect.property === 'timeoutScript' &&
              effect.value
            ) {
              const callbacks = this.namedTimeouts.get(String(effect.value));
              if (callbacks?.length !== 1)
                return fail(
                  effect,
                  `Choose exactly one enabled movie script with on timeOut "${effect.value}".`,
                );
            }
            const detail = this.timers.apply(
              effect,
              event.tick,
              { ...identity, line, column },
              'spriteId' in event ? event.spriteId : '',
            );
            if (effect.kind === 'setTimeoutProperty' && effect.property === 'pauseState') {
              const control: StudioScoreScriptAction = { kind: effect.value ? 'hold' : 'resume' };
              if (orderedScore) orderedScore.push(control);
              else signals.push(control);
            }
            if (
              !this.keyTargets.has('') &&
              ((effect.kind === 'startTimer' && effect.instance) ||
                effect.kind === 'setTimerHandler') &&
              this.hasInstanceKeyReader()
            ) {
              this.keyTargets.add('');
              this.keyboard ??= { heldCodes: [], lastKey: '', lastCode: '' };
            }
            record('applied', effect, detail);
          } catch (error) {
            return fail(effect, error instanceof Error ? error.message : String(error));
          }
        } else if (
          effect.kind === 'setExploreControl' ||
          effect.kind === 'physics' ||
          effect.kind === 'gotoScoreMarker' ||
          effect.kind === 'gotoScoreFrame' ||
          effect.kind === 'loopScoreMarker' ||
          effect.kind === 'playScoreMarker' ||
          effect.kind === 'playDone' ||
          effect.kind === 'spriteSend' ||
          effect.kind === 'spriteBroadcast'
        ) {
          try {
            if (effect.kind === 'setExploreControl') {
              if (!this.applyExplore) throw new Error('The active run has no Explore host.');
              this.applyExplore(effect.controlId, effect.value);
              record('applied', effect, `Explore control: ${effect.controlId} = ${effect.value}`);
            } else if (effect.kind === 'physics') {
              if (!this.applyPhysics) throw new Error('The active run has no physics host.');
              const { command } = effect;
              if (contactCause && (command.kind === 'add' || command.kind === 'remove')) {
                if (contactCause.depth >= BEHAVIOR_LIMITS.messageDepth) {
                  const { id, bodyAId, bodyBId } = contactCause.contact;
                  throw new Error(
                    `Physics contact chain exceeds ${BEHAVIOR_LIMITS.messageDepth} body changes. Contact ${id} involved bodies ${bodyAId} and ${bodyBId}.`,
                  );
                }
                this.applyPhysics(command, contactCause.depth + 1);
              } else {
                this.applyPhysics(command);
              }
              record(
                'applied',
                effect,
                `Physics ${effect.command.kind} for body ${effect.command.bodyId}.`,
              );
            } else if (effect.kind === 'spriteSend' || effect.kind === 'spriteBroadcast') {
              const recipientSpriteIds =
                effect.kind === 'spriteSend' ? [effect.spriteId] : effect.spriteIds;
              if (!recipientSpriteIds.length) {
                record('applied', effect, `Sprite message “${effect.name}”: no active listeners.`);
                continue;
              }
              if (!this.sendSpriteMessages)
                throw new Error('The active run has no sprite message host.');
              const { line, column } = effect;
              const messages = this.sendSpriteMessages({
                name: effect.name,
                ...(effect.payload && { payload: effect.payload }),
                ...(effect.args && { args: effect.args }),
                recipientSpriteIds,
                senderSpriteId: 'spriteId' in event ? event.spriteId : '',
                delayTicks: effect.delayTicks ?? 0,
                depth: depth + 1,
                contactCause,
                source: { ...identity, event, line, column },
              });
              for (const message of messages)
                record(
                  'applied',
                  effect,
                  `Sprite message “${effect.name}”: ${message.outcome}.`,
                  message,
                );
            } else {
              if (event.kind === 'frameExited' && !orderedScore) {
                evaluated.detail = 'Explicit navigation or stop takes precedence over exitFrame.';
                continue;
              }
              if (!orderedScore)
                throw new Error('Score navigation is unavailable in this handler.');
              if (effect.kind === 'gotoScoreFrame') {
                const count = this.sceneLengths.get(event.sceneId);
                if (
                  !count ||
                  !Number.isSafeInteger(effect.frame) ||
                  effect.frame < 0 ||
                  effect.frame >= count
                )
                  throw new Error('Choose a frame inside the current Score scene.');
                orderedScore.push({ kind: 'frame', sceneId: event.sceneId, frame: effect.frame });
                record('applied', effect, 'Score frame: ' + effect.frame);
              } else if (effect.kind === 'loopScoreMarker') {
                orderedScore.push({
                  kind: 'marker-loop',
                  sceneId: event.sceneId,
                  frame: event.frame,
                });
                record('applied', effect, 'Loop to the current or previous marker.');
              } else if (effect.kind === 'playDone') {
                orderedScore.push({ kind: 'return' });
                record('applied', effect, 'End sequence');
              } else {
                const { markerId } = effect;
                this.applyMarker?.(markerId);
                if (effect.kind === 'playScoreMarker') {
                  const next = event.kind === 'frameEntered' || event.kind === 'framePointer';
                  const resumeAt = {
                    sceneId: event.sceneId,
                    frame: event.frame + Number(next),
                    ...(evaluation.continuation && {
                      continuation: {
                        instanceId: identity.instanceId,
                        event,
                        line: effect.line,
                        column: effect.column,
                        execution: evaluation.continuation,
                      },
                    }),
                  };
                  orderedScore.push({ kind: 'play', markerId, resumeAt });
                  record('applied', effect, `Play marker: ${markerId}`);
                } else {
                  orderedScore.push({ kind: 'goto', markerId });
                  record('applied', effect, `Score marker: ${markerId}`);
                }
              }
            }
          } catch (cause) {
            const detail = cause instanceof Error ? cause.message : String(cause);
            return fail(effect, detail);
          }
        } else if (effect.kind === 'highlightSprite' && 'spanId' in event) {
          if (leftSpan() || !this.castBySprite.has(effect.spriteId)) {
            record('conflict', effect, 'The sprite has left the span.');
          } else {
            const { spriteId, color, durationTicks } = effect;
            const untilTick = event.tick + durationTicks;
            this.highlights.set(spriteId, {
              spriteId,
              spanId: event.spanId,
              instanceId: entry.binding.id,
              color,
              untilTick,
            });
            record('applied', effect, `Highlight: ${color} until tick ${untilTick}.`);
          }
        } else if (
          (effect.kind === 'setSpriteOpacity' ||
            effect.kind === 'setSpriteColor' ||
            effect.kind === 'setSpritePosition' ||
            effect.kind === 'setSpriteRect' ||
            effect.kind === 'setSpriteConstraint') &&
          'spanId' in event
        ) {
          const property =
            effect.kind === 'setSpriteOpacity'
              ? 'opacity'
              : effect.kind === 'setSpriteColor'
                ? 'color'
                : 'position';
          const driver = (
            property === 'opacity'
              ? this.opacity
              : property === 'color'
                ? this.color
                : this.positions
          ).get(effect.spriteId);
          const affected: StudioTrackProperty[] =
            effect.kind === 'setSpriteRect' ? ['position', 'rotation', 'scale'] : [property];
          const bound = affected.find((key) =>
            this.modelBoundProperties.has(`${effect.spriteId}:${key}`),
          );
          const animated = affected.find((key) =>
            this.keyframedProperties.get(key)?.has(event.spanId),
          );
          const castId = this.castBySprite.get(effect.spriteId);
          if (leftSpan()) {
            record('conflict', effect, 'The sprite has left the span.');
          } else if (!castId) {
            record('conflict', effect, 'The script removed this sprite.');
          } else if (property === 'color' && this.fixedColorCasts.has(castId)) {
            record('conflict', effect, 'The Cast artwork controls color on this sprite.');
          } else if (property === 'position' && this.bodyBySprite.has(effect.spriteId)) {
            record('conflict', effect, 'Physics controls position on this sprite.');
          } else if (bound) {
            const modelBinding = this.modelBoundProperties.get(`${effect.spriteId}:${bound}`);
            record(
              'conflict',
              effect,
              `Property binding ${modelBinding} controls ${bound} on this sprite.`,
            );
          } else if (animated && !this.puppets.get(effect.spriteId)) {
            record('conflict', effect, `A Score keyframe track controls ${animated} in this span.`);
          } else if (driver?.instanceId && driver.instanceId !== entry.binding.id) {
            record(
              'conflict',
              effect,
              `Another Behavior instance controls ${property} in this span.`,
            );
          } else {
            const projection = {
              spriteId: effect.spriteId,
              spanId: event.spanId,
              instanceId: entry.binding.id,
            };
            if (effect.kind === 'setSpriteOpacity') {
              this.opacity.set(effect.spriteId, { ...projection, percent: effect.percent });
              record('applied', effect, `Opacity: ${effect.percent}%`);
            } else if (effect.kind === 'setSpriteColor') {
              this.color.set(effect.spriteId, { ...projection, color: effect.color });
              record('applied', effect, `Color: ${effect.color}`);
            } else {
              try {
                record('applied', effect, this.moveSprite(effect, projection));
              } catch (error) {
                return fail(effect, error instanceof Error ? error.message : String(error));
              }
            }
          }
        }
      }
      if (placements) flushOutput(output?.length ?? 0);
      // The next handler sees these writes only once the host has accepted all effects.
      if (appliedPixels) pixels?.commit();
      if (appliedVectors) vectors?.commit();
      appliedPixels = undefined;
      appliedVectors = 0;
      if (randomSeed !== undefined) this.randomSeed = evaluation.nextRandomSeed ?? randomSeed;
      if (evaluation.nextTraceSettings) this.traceSettings = evaluation.nextTraceSettings;
      if (evaluation.nextFloatPrecision !== undefined)
        this.floatPrecision = evaluation.nextFloatPrecision;
      if (evaluation.state) entry.state = evaluation.state;
      if (this.globalDeclarations.length && evaluation.globals) this.globals = evaluation.globals;
      if (vectorModes)
        for (const {
          effect,
          entry: { spriteId, channel, enabled },
          spanId,
        } of vectorModes) {
          if (channel !== undefined) {
            if (this.runtimeSprites.get(spriteId, true)?.channel !== channel) {
              record('conflict', effect, 'The runtime vector was removed or replaced.');
              continue;
            }
            this.updateRuntimeSprite(
              {
                kind: 'setChannelDirectToStage',
                channel,
                enabled: effect.enabled,
                line: effect.line,
                column: effect.column,
              },
              event.tick,
            );
          } else if (spanId !== this.activeSpans.get(spriteId) || this.spriteBodyAbsent(spriteId)) {
            // Releasing a puppet channel can restore the Score during this handler.
            record('conflict', effect, 'The vector sprite has left the Stage.');
            continue;
          } else if (effect.enabled === enabled) this.spriteDirectToStage.delete(spriteId);
          else this.spriteDirectToStage.set(spriteId, effect.enabled);
          record(
            'applied',
            effect,
            `${channel === undefined ? 'Vector ' + spriteId : 'Runtime channel ' + channel} · Direct to Stage ${effect.enabled ? 'on' : 'off'}`,
          );
        }
      if (directCommands)
        for (const effect of directCommands) {
          const target = authoredDirectToStage(this.mediaTransport().catalog, effect.member);
          if (effect.enabled === target.enabled) this.directToStage.delete(target.castId);
          else this.directToStage.set(target.castId, effect.enabled);
          record(
            'applied',
            effect,
            `${effect.member} · Direct to Stage ${effect.enabled ? 'on' : 'off'}`,
          );
        }
      // A camera change can synchronously deliver more handlers. They must see
      // the writes above, and the initiating handler must never overwrite theirs.
      if (cameraCommands)
        for (const { command, camera } of cameraCommands) {
          const { spriteId } = command;
          const layout =
            camera === this.panoramas.get(spriteId) &&
            this.canNavigatePanorama(spriteId) &&
            this.hitLayout(spriteId);
          if (!layout) {
            record('conflict', command, 'The panorama placement is inactive.');
            continue;
          }
          const { widthPx: width, heightPx: height } = layout.transform;
          try {
            let detail: string | undefined;
            const fault = this.runPanorama(
              camera,
              event.tick,
              depth + 1,
              (send) => {
                detail = camera.control(command, { width, height }, send);
              },
              signals,
              orderedScore,
              contactCause,
            );
            if (fault) return fault;
            record('applied', command, detail);
          } catch (error) {
            return fail(command, error instanceof Error ? error.message : String(error));
          }
        }
      // A release can uncover a different placement without a playhead arrival.
      // Deliver the lifecycle change only after committing this handler's writes.
      if (beforeSpans && this.liveSpanIds && beforeSpans !== this.liveSpanIds) {
        const previous = new Set(beforeSpans);
        const current = new Set(this.liveSpanIds);
        for (const kind of ['spriteExited', 'spriteEntered'] as const) {
          const exiting = kind === 'spriteExited';
          for (const spanId of exiting ? previous : current) {
            if ((exiting ? current : previous).has(spanId)) continue;
            const { spriteId } = this.spans.get(spanId)!;
            const bindings = this.sprites.get(spriteId);
            if (
              !bindings ||
              this.spriteBodyAbsent(spriteId) ||
              (!exiting && this.activeSpans.get(spriteId) !== spanId)
            )
              continue;
            const fault = this.dispatch(
              bindings,
              {
                kind,
                sceneId: this.liveSceneId,
                frame: this.liveFrame,
                tick: event.tick,
                arrivalOrdinal: this.liveOrdinal,
                spriteId,
                spanId,
                bodyId: this.bodyBySprite.get(spriteId) ?? '',
              },
              depth,
              signals,
              this.liveSpanIds,
              { contactCause, orderedScore },
            );
            if (fault) return fault;
          }
        }
        if (this.panoramas.size) {
          const fault = this.enterPanoramas(
            event.tick,
            depth + 1,
            signals,
            orderedScore,
            contactCause,
          );
          if (fault) return fault;
        }
      }
      // The handler row stays before its effects. Delivery succeeds once its host actions finish.
      if (delivery) {
        delivery.handled = true;
        if (evaluation.propagation !== 'pass') delivery.consumed = true;
        if (delivery.message) evaluated.message = { ...delivery.message, outcome: 'handled' };
        if (evaluation.propagation) {
          evaluated.propagation = evaluation.propagation;
          delivery.propagation = evaluation.propagation;
          if (
            evaluation.propagation === 'stopEvent' &&
            'phase' in event &&
            event.phase === 'down' &&
            'pointerType' in event &&
            'spriteId' in event &&
            this.drag?.spriteId === event.spriteId
          )
            this.cancelDrag();
          if (
            evaluation.propagation === 'stopEvent' ||
            (event.kind !== 'spriteMessage' &&
              event.kind !== 'spritePointer' &&
              event.kind !== 'spriteKey' &&
              event.kind !== 'spriteCuePassed' &&
              event.kind !== 'spriteMediaEnded' &&
              !(isStudioPanoramaEvent(event.kind) && event.kind.startsWith('sprite')))
          ) {
            return;
          }
        }
      }
    }
  }
}
