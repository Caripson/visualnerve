import { isStudioFieldOffset, isStudioKeyData, isStudioPointerData } from '../behaviors/language';
import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import { StorageError } from '../model/errors';
import {
  StudioBehaviorRuntime,
  type PendingStudioSpriteMessage,
  type StudioBehaviorFault,
  type StudioDebugObserver,
  type StudioSpriteMessageProposal,
  type StudioSpriteMessageTrace,
} from '../studio/behavior-runtime';
import { directorCommandModifier } from '../behaviors/director-keys';
import { captureStudioClock, type StudioClock } from '../studio/clock';
import { liveSpriteProjection } from '../studio/live-sprite-projection';
import {
  isStudioClipboardEdit,
  isStudioClipboardKey,
  isStudioStageFieldIntent,
  studioFieldCutKeys,
  studioFieldInsertKeys,
} from '../studio/field-input';
import { editStudioField, fitsStudioPaste } from '../studio/field-runtime';
import { isStudioTrackIntent, trackNumberValid } from '../studio/media-tracks';
import { isStudioPanoramaIntent } from '../studio/panorama';
import { isStudioFieldScrollIntent } from '../studio/field-scroll';
import { studioStageButtonMarker } from '../studio/behavior-references';
import {
  validateStudioExploreValue,
  type StudioChartBinding,
  type StudioExploreControl,
} from '../studio/document';
import {
  studioPhysicsAdapterVersion,
  studioPhysicsDefaultImpactThresholdNs,
  studioPhysicsStepTicks,
  validateStudioPhysicsCommand,
  type StudioPhysicsCommand,
} from '../studio/physics-definition';
import type { StudioPhysicsRuntime, StudioPhysicsContact } from '../studio/physics-runtime';
import {
  StudioScoreRuntime,
  isScoreNavigation,
  studioScoreTicksPerSecond,
  validStudioLoopRange,
  type StudioScoreBoundaryIntent,
  type StudioScoreBehaviorEffect,
  type StudioScoreIntent,
  type StudioScorePosition,
  type StudioScoreProjection,
  type StudioScoreSnapshot,
  type StudioSpriteActivationIntent,
} from '../studio/score-runtime';
import { StudioTrailRecorder } from '../studio/trail-recorder';
import { SimulationEngine, type SimulationQueueChange } from './engine';
import {
  isStudioRunTerminal,
  studioBehaviorFaultPauseMessage,
  type StudioQueueSignals,
  type StudioExploreChange,
  type StudioExploreIntent,
  type StudioPhysicsCommandChange,
  type StudioRunCapture,
  type StudioRunState,
  type StudioRuntimeIntent,
  type StudioStageFieldIntent,
  type StudioStageKeyIntent,
} from './protocol';
import { studioKeyLimit, studioPointerLimit, studioRunInputLimit } from './studio-input-limits';
import { BoundedRing } from './ring';

const ticksPerMillisecond = studioScoreTicksPerSecond / 1000;
const cancelKeys: StudioStageKeyIntent = {
  kind: 'stage-key',
  spriteId: '',
  phase: 'cancel',
  key: '',
  code: '',
  repeat: false,
  shift: false,
  ctrl: false,
  alt: false,
  meta: false,
};
const nativeTick = (seconds: number) => Math.round(seconds * 1000) * ticksPerMillisecond;
const limits = {
  boundariesPerSlice: 64,
  nativeEventsPerSlice: 512,
  pendingInputs: 256,
  pendingSpriteMessages: 256,
  runInputs: studioRunInputLimit,
  signalsPerBoundary: 256,
  physicsContacts: 512,
  physicsCommands: 512,
  exploreChanges: 512,
};
const exploreScene = { id: '00000000-0000-4000-8000-000000000348', name: 'Explore', frameCount: 1 };
type QueuedInput = {
  tick: number;
  intent: StudioRuntimeIntent;
  source: StudioExploreChange['source'];
  contactDepth?: number;
  explainMarkerOrdinal?: number;
  pauseRelease?: true;
  /** Private admission metadata. No clipboard contents enter the journal. */
  cutRevision?: number;
  pointerTextRevision?: number;
  navigatedOnRelease?: true;
  fieldModeRevision?: number;
  releaseFieldKeys?: true;
};

function flushable(intent: StudioRuntimeIntent) {
  return (
    intent.kind === 'stage-key' ||
    intent.kind === 'stage-pointer' ||
    intent.kind === 'stage-activity' ||
    intent.kind === 'stage-track' ||
    intent.kind === 'stage-panorama' ||
    (intent.kind === 'stage-field' && (intent.action === 'insert' || intent.action === 'cut'))
  );
}

interface Boundary {
  tick: number;
  nativeSlices: number;
  native: boolean;
  physics: boolean;
  signals: StudioScoreIntent[];
  signalOverflow: boolean;
  closeReserve: boolean;
}

export interface StudioReplayCheckpoint {
  through: number;
  boundary?: { tick: number; nativeSlices: number };
}

function validateQueueSignals(config: StudioQueueSignals) {
  if (
    !Number.isSafeInteger(config.lower) ||
    !Number.isSafeInteger(config.upper) ||
    config.lower < 0 ||
    config.upper <= config.lower
  ) {
    throw new Error('Queue signal thresholds require whole numbers with 0 ≤ lower < upper.');
  }
  if (
    config.upSignal === config.downSignal ||
    [config.upSignal, config.downSignal].some(
      (name) =>
        typeof name !== 'string' ||
        !name.trim() ||
        name.length > BEHAVIOR_LIMITS.messageLength ||
        /\p{Cc}/u.test(name),
    )
  ) {
    throw new Error(
      'Choose two different, nonempty queue signal names without control characters.',
    );
  }
}

/** One Studio run in the existing worker. The worker's timer only supplies advancement targets. */
export class StudioWorkerRun {
  readonly horizonTick: number;
  private readonly capture: StudioRunCapture;
  private readonly clock: StudioClock;
  private readonly chartActivations: ReadonlyMap<string, StudioChartBinding>;
  private readonly exploreControls: ReadonlyMap<string, StudioExploreControl>;
  private readonly scheduledSprites: ReadonlySet<string>;
  private readonly markers: ReadonlySet<string>;
  private score: StudioScoreRuntime;
  private trails: StudioTrailRecorder | undefined;
  // A plain video can receive track controls over the bridge. Preserve
  // the empty script snapshot until the viewer actually makes a choice.
  private tracksOnly = false;
  private behaviors: StudioBehaviorRuntime | undefined;
  private physics: StudioPhysicsRuntime | undefined;
  private physicsTick = 0;
  // Model time accumulated while the fixed-step solver was paused.
  private physicsDelayTicks = 0;
  private physicsScene: string | undefined;
  private readonly addedBodyContactDepths = new Map<string, number>();
  private contacts = new BoundedRing<StudioPhysicsContact>(limits.physicsContacts);
  private physicsCommands = new BoundedRing<StudioPhysicsCommandChange>(limits.physicsCommands);
  private physicsSequence = 0;
  private engine: SimulationEngine;
  private status: StudioRunState['status'] = 'paused';
  private completedThrough = -1;
  private boundary: Boundary | undefined;
  private pressureHigh = false;
  private pausedExploreThrough = -1;
  private deferredQueueSignals: StudioScoreIntent[] = [];
  private pending: QueuedInput[] = [];
  // A journal entry and its private delivery metadata share the same lifetime
  // until dispatch. Remove the current event before its first handler runs.
  private readonly waitingStage = new Map<QueuedInput, StudioRunState['inputs'][number]>();
  // A browser click follows pointerup, sometimes across worker ticks. Pair
  // inputs by admission order, then inspect the actual release effects at
  // activation time. No timing heuristic or extra replay input is needed.
  private pendingRelease?: QueuedInput;
  private readonly clickReleases = new WeakMap<StudioSpriteActivationIntent, QueuedInput>();
  /** Includes accepted transitions still waiting for a tick. Reserve a release per code. */
  private projectedKeys = new Map<string, string>();
  private spriteMessages: PendingStudioSpriteMessage[] = [];
  private spriteMessageSequence = 0;
  private inputs: StudioRunState['inputs'] = [];
  private exploreChanges = new BoundedRing<StudioExploreChange>(limits.exploreChanges);
  private exploreSequence = 0;
  private pauseAfterExplore: number | undefined;
  private pauseAfterTransport: number | undefined;
  private pauseRequested = false;
  private pauseAfterTick: number | undefined;
  private explainMarkerOrdinal = 0;
  private preview: StudioScoreProjection | undefined;
  private pendingPreview: StudioScoreProjection | undefined;
  private behaviorFault: StudioBehaviorFault | undefined;
  private message: string | undefined;

  constructor(
    capture: StudioRunCapture,
    private readonly physicsRuntime?: typeof StudioPhysicsRuntime,
    clock = captureStudioClock(),
    private readonly commandModifier = directorCommandModifier(),
  ) {
    this.capture = structuredClone(capture);
    this.clock = { ...clock };
    if (this.capture.project.schemaVersion !== 1)
      throw new Error('Unsupported Studio project version.');
    this.chartActivations = new Map(
      this.capture.project.chartBindings?.map((binding) => [binding.nodeId, binding]),
    );
    this.exploreControls = new Map(
      this.capture.project.exploreControls?.map((control) => [control.id, control]),
    );
    this.scheduledSprites = new Set(this.capture.project.spans.map(({ spriteId }) => spriteId));
    this.markers = new Set(this.capture.project.markers?.map(({ id }) => id));
    if (this.capture.queueSignals) validateQueueSignals(this.capture.queueSignals);
    this.behaviors = this.createBehaviors();
    this.physics = this.createPhysics();
    this.score = this.createScore(this.behaviors);
    this.engine = this.createEngine();
    this.trails = this.createTrails();
    this.horizonTick = nativeTick(this.engine.options.durationSeconds);
  }

  get running() {
    return this.status === 'running';
  }

  get terminal() {
    return isStudioRunTerminal(this.status);
  }

  get pausedOnBehaviorFault() {
    return this.behaviorFault !== undefined;
  }

  get canPublish() {
    return !this.boundary;
  }

  get previewing() {
    return !!(this.preview || this.pendingPreview);
  }

  get tick() {
    return Math.max(0, this.completedThrough);
  }

  get pausedInputTarget() {
    return this.pauseAfterExplore ?? this.pauseAfterTransport;
  }

  private get scoreResumeTick() {
    return this.capture.project.scenes.length ? this.pausedExploreThrough + 1 : 0;
  }

  private nextPhysicsBoundary(atOrAfter: number) {
    const solverTick =
      Math.ceil((atOrAfter - this.physicsDelayTicks) / studioPhysicsStepTicks) *
      studioPhysicsStepTicks;
    return Math.max(this.physicsTick + studioPhysicsStepTicks, solverTick) + this.physicsDelayTicks;
  }

  replayCheckpoint(): StudioReplayCheckpoint {
    const boundary = this.boundary;
    return {
      through: this.completedThrough,
      ...(boundary
        ? { boundary: { tick: boundary.tick, nativeSlices: boundary.nativeSlices } }
        : {}),
    };
  }

  matchesDebugSource(id: string, source: string) {
    return (
      this.capture.behaviorSources?.some(
        (s) => s.id === id && s.version === 4 && s.source === source,
      ) ?? false
    );
  }

  setDebugObserver(observer?: StudioDebugObserver) {
    if (this.behaviors) this.behaviors.debugObserver = observer;
  }

  recreate() {
    return new StudioWorkerRun(this.capture, this.physicsRuntime, this.clock, this.commandModifier);
  }

  replayProjection() {
    return {
      state: this.state(),
      checkpoint: this.replayCheckpoint(),
      sequenceReturns: this.score.replayReturns(),
      ...(this.score.gifs && { gifClocks: this.score.gifs.replay() }),
      panoramaOverrides: this.behaviors?.panoramaReplay(),
      ...(this.trails && { trails: this.trails.replayProjection() }),
      pending: this.pending,
      ...(this.behaviors?.fields.size && {
        fieldScriptRevisions: this.behaviors.fields.replayProjection(),
      }),
      ...(this.projectedKeys.size > 0 && { projectedKeys: [...this.projectedKeys] }),
      spriteMessages: this.spriteMessages,
      spriteMessageSequence: this.spriteMessageSequence,
      ...(this.behaviors?.runtimeSprites.revision && {
        runtimeSpriteSequence: this.behaviors.runtimeSprites.revision,
      }),
      ...(this.behaviors?.drag && { spriteDrag: structuredClone(this.behaviors.drag) }),
      timers: this.behaviors?.timers.replayProjection(),
      pressureHigh: this.pressureHigh,
      pausedExploreThrough: this.pausedExploreThrough,
      deferredQueueSignals: this.deferredQueueSignals,
      physicsScene: this.physicsScene,
      physicsDelayTicks: this.physicsDelayTicks,
      addedBodyContactDepths: [...this.addedBodyContactDepths],
      pendingAutomaticBehaviorCause: this.score.pendingAutomaticBehaviorCause,
      liveFrameExited: this.behaviors?.liveFrameExited,
      pendingExit: this.score.replayPendingExit(),
      tempoRemainder: this.score.replayTempoRemainder,
      physicsSequence: this.physicsSequence,
      exploreSequence: this.exploreSequence,
      pauseRequested: this.pauseRequested,
      pauseAfterTick: this.pauseAfterTick,
      pauseAfterTransport: this.pauseAfterTransport,
      explainMarkerOrdinal: this.explainMarkerOrdinal,
      pauseAfterExplore: this.pauseAfterExplore,
    };
  }

  state(): StudioRunState {
    if (!this.canPublish) throw new Error('Studio is still finishing its current boundary.');
    const layers = this.preview ? undefined : this.trails?.layers();
    const score = this.score.snapshot(this.tick);
    const snapshot = this.behaviors?.snapshot(this.tick, score.started ? undefined : score);
    const behaviors = this.tracksOnly && !snapshot?.media ? undefined : snapshot;
    if (behaviors?.pointerPhases) {
      const used = this.inputs.length;
      behaviors.pointerPhases = behaviors.pointerPhases.filter(
        (phase) => used < studioPointerLimit(phase),
      );
    }
    return {
      status: this.status,
      tick: this.tick,
      horizonTick: this.horizonTick,
      model: this.engine.state(),
      score,
      trace: this.score.trace(),
      ...(layers?.length && { trails: layers }),
      ...(behaviors && { behaviors }),
      ...(this.physics
        ? {
            physics: {
              ...this.physics.snapshot(),
              engine: studioPhysicsAdapterVersion,
              stepTicks: studioPhysicsStepTicks,
              impactThresholdNs:
                this.capture.project.physics?.impactThresholdNs ??
                studioPhysicsDefaultImpactThresholdNs,
              heldForces: [...this.physics.heldForces()],
              contacts: structuredClone(this.contacts.values()),
              commands: structuredClone(this.physicsCommands.values()),
            },
          }
        : {}),
      ...(this.exploreControls.size ? { explore: this.exploreState() } : {}),
      pendingInputs: this.pending.length,
      inputs: structuredClone(this.inputs),
      ...(this.preview ? { preview: structuredClone(this.preview) } : {}),
      ...(this.behaviorFault ? { behaviorFault: structuredClone(this.behaviorFault) } : {}),
      ...(this.message ? { message: this.message } : {}),
    };
  }

  play() {
    this.requireNoBehaviorFault();
    if (this.preview || this.pendingPreview)
      throw new StorageError(409, 'Leave Studio preview before playing.');
    if (this.status === 'paused') this.status = 'running';
    this.pauseRequested = false;
    this.pauseAfterExplore = undefined;
    // A later explicit Play supersedes a paused step/loop even when the
    // opening model boundary needs more than one scheduler slice.
    this.pauseAfterTransport = undefined;
  }

  pause() {
    if (this.pauseAfterExplore !== undefined) return;
    if (!this.running) return;
    if (this.boundary) this.pauseRequested = true;
    else this.pauseAtBoundary();
  }

  input(intent: StudioRuntimeIntent, explainMarkerOrdinal?: number) {
    this.requireNoBehaviorFault();
    if (this.terminal) {
      throw new StorageError(409, 'Reset this Studio run before sending more inputs.');
    }
    if (intent.kind === 'physics-command') {
      if (this.preview || this.pendingPreview)
        throw new StorageError(409, 'Leave the Score preview before sending physics commands.');
    }
    if (intent.kind === 'chart-activate' && !this.chartActivations.has(intent.nodeId))
      throw new StorageError(
        422,
        'This Chart node has no Score activation binding in the captured run.',
      );
    if (intent.kind === 'stage-key' || intent.kind === 'stage-field') {
      if (
        !this.running ||
        this.previewing ||
        this.pauseRequested ||
        this.pauseAfterExplore !== undefined
      )
        throw new StorageError(409, 'Play the live Stage before sending keyboard input.');
    }
    if (intent.kind === 'stage-track') {
      if (!isStudioTrackIntent(intent))
        throw new StorageError(422, 'Choose a video sprite, track number and enabled flag.');
      const { spriteId, track } = intent;
      const sprite = this.capture.project.sprites.find(({ id }) => id === spriteId);
      const content =
        sprite && this.capture.project.cast.find(({ id }) => id === sprite.castId)?.content;
      if (
        content?.kind !== 'media' ||
        !trackNumberValid(content, track) ||
        !this.capture.project.mediaAssets?.some(
          (asset) => asset.id === content.assetId && asset.kind === 'video',
        )
      )
        throw new StorageError(422, 'Choose an existing track on a video sprite.');
      if (
        !this.running ||
        this.previewing ||
        this.pauseRequested ||
        this.pauseAfterExplore !== undefined
      )
        throw new StorageError(409, 'Play the live Stage before switching tracks.');
      if (
        !this.behaviors?.canSelectTrack(
          intent,
          this.score.started ? undefined : this.score.snapshot(),
        )
      )
        throw new StorageError(409, 'This video is outside its active placement.');
    }
    if (intent.kind === 'stage-panorama') {
      if (
        !this.running ||
        this.previewing ||
        this.pauseRequested ||
        this.pauseAfterExplore !== undefined
      )
        throw new StorageError(409, 'Play the live Stage before navigating a panorama.');
      if (!isStudioPanoramaIntent(intent))
        throw new StorageError(422, 'Choose valid panorama camera or hotspot coordinates.');
      const { spriteId, nodeId } = intent;
      const hotspotId = intent.action === 'view' ? 0 : intent.hotspotId;
      const sprite = this.capture.project.sprites.find(({ id }) => id === spriteId);
      const content =
        sprite && this.capture.project.cast.find(({ id }) => id === sprite.castId)?.content;
      const node = content?.kind === 'panorama' && content.nodes.find(({ id }) => id === nodeId);
      if (!node || (hotspotId !== 0 && !node.hotspots.some(({ id }) => id === hotspotId)))
        throw new StorageError(422, 'Choose an existing panorama sprite, view and hotspot.');
      if (
        !this.behaviors?.canNavigatePanorama(
          intent.spriteId,
          this.score.started ? undefined : this.score.snapshot(),
        )
      )
        throw new StorageError(409, 'This panorama is outside its active placement.');
    }
    if (intent.kind === 'stage-field-scroll') {
      if (
        !this.running ||
        this.previewing ||
        this.pauseRequested ||
        this.pauseAfterExplore !== undefined
      )
        throw new StorageError(409, 'Play the live Stage before measuring a text field.');
      if (
        !isStudioFieldScrollIntent(intent) ||
        !this.behaviors?.fields.measuresText(intent.spriteId)
      )
        throw new StorageError(
          422,
          'Choose a Stage field with valid scroll coordinates and line measurements.',
        );
      if (
        !this.behaviors.fields.observeScroll ||
        !this.behaviors.textPlacementActive(
          intent.spriteId,
          this.score.started ? undefined : this.score.snapshot(),
        )
      )
        throw new StorageError(409, 'This Stage field is not observing scrolling.');
      const status = this.behaviors.fields.scrollStatus(intent);
      if (status !== 200)
        throw new StorageError(
          status,
          status === 409
            ? 'Measure the current field layout before scrolling.'
            : 'Choose lines and a position within the visible field range.',
        );
    }
    if (intent.kind === 'stage-field') {
      if (!isStudioStageFieldIntent(intent) || !this.behaviors?.fields.has(intent.spriteId))
        throw new StorageError(422, 'Choose an editable Stage field and valid field input.');
      if (isStudioClipboardEdit(intent) && !this.behaviors.editShortCutsEnabled)
        throw new StorageError(409, 'This movie has disabled cut, copy and paste on Stage.');
      if (
        !this.behaviors.keyTargetActive(
          intent.spriteId,
          this.score.started ? undefined : this.score.snapshot(),
        )
      )
        throw new StorageError(409, 'This Stage field is no longer active.');
      if (intent.action !== 'focus' && this.projectedFieldFocus() !== intent.spriteId)
        throw new StorageError(409, 'Focus this Stage field before editing it.');
      if (
        intent.action === 'cut' &&
        !this.behaviors.fields.textUnchanged(intent.spriteId, intent.observedRevision)
      )
        throw new StorageError(409, 'Review the current Stage text before cutting the selection.');
      if (intent.action !== 'insert') this.checkFieldRange(intent);
      else if (intent.runs && !fitsStudioPaste(this.projectedField(intent.spriteId), intent))
        throw new StorageError(
          422,
          'Paste fits up to 16,384 text units and 128 formatted ranges per field.',
        );
      if (intent.action === 'insert' || intent.action === 'cut') {
        const code =
          intent.action === 'cut' ? 'Cut' : intent.input === 'paste' ? 'Paste' : 'Convert';
        if (
          this.projectedKeys.has(code) ||
          this.projectedKeys.size >= BEHAVIOR_LIMITS.studioHeldKeys
        )
          throw new StorageError(409, 'Release held keys before editing text.');
      }
    }
    if (intent.kind === 'stage-key') {
      if (
        typeof intent.spriteId !== 'string' ||
        !isStudioKeyData(intent) ||
        Object.keys(intent).some((field) => !Object.hasOwn(cancelKeys, field)) ||
        !this.behaviors?.canReceiveKey(intent.spriteId, intent.phase)
      )
        throw new StorageError(422, 'Choose a captured Stage keyboard target and valid key data.');
      if (
        intent.phase === 'down' &&
        (!intent.repeat || this.behaviors.fields.has(intent.spriteId)) &&
        !this.behaviors.keyTargetActive(
          intent.spriteId,
          this.score.started ? undefined : this.score.snapshot(),
        )
      )
        throw new StorageError(409, 'This Stage keyboard target is no longer active.');
      if (
        intent.phase === 'down' &&
        this.behaviors.fields.has(intent.spriteId) &&
        this.projectedFieldFocus() !== intent.spriteId
      )
        throw new StorageError(409, 'Focus this Stage field before typing.');
    }
    if (intent.kind === 'stage-pointer') {
      if (!this.running || this.previewing || this.pauseAfterExplore !== undefined)
        throw new StorageError(409, 'Play the live Stage before sending pointer input.');
      // A script can hide or replace the pressed sprite before the host receives
      // the new frame. Never retarget that gesture to the next channel occupant.
      const retired =
        typeof intent.spriteId === 'string' &&
        this.behaviors?.retiredPointerTarget(intent.spriteId, intent.phase);
      if (
        !retired &&
        typeof intent.spriteId === 'string' &&
        isStudioPointerData(intent) &&
        this.behaviors?.runtimeSprites.issued(intent.spriteId) &&
        !this.behaviors.runtimeSprites.get(intent.spriteId)?.visible
      )
        throw new StorageError(409, 'This Stage pointer target has left the Stage.');
      if (
        typeof intent.spriteId !== 'string' ||
        !isStudioPointerData(intent) ||
        (!retired && !this.behaviors?.canPointAt(intent.spriteId, (intent.charIndex ?? 0) > 0)) ||
        ((intent.inside !== undefined || intent.hitSpriteId !== undefined) &&
          (typeof intent.inside !== 'boolean' ||
            typeof intent.hitSpriteId !== 'string' ||
            (!intent.inside && intent.hitSpriteId !== '') ||
            (!this.behaviors?.canPointAt(intent.hitSpriteId, false) &&
              !this.behaviors?.retiredPointerTarget(intent.hitSpriteId, intent.phase))))
      )
        throw new StorageError(
          422,
          'Choose a captured Stage pointer target and valid pointer data.',
        );
      const field = this.behaviors?.fields.get(intent.spriteId);
      const { observedRevision } = intent;
      const textHit = (intent.charIndex ?? 0) > 0;
      if (
        observedRevision !== undefined &&
        (!field || !textHit || !Number.isSafeInteger(observedRevision) || observedRevision < 0)
      )
        throw new StorageError(
          422,
          'Only a positive field text hit can carry an observed revision.',
        );
      if (field && textHit) {
        if (intent.hitSpriteId !== undefined && intent.hitSpriteId !== intent.spriteId)
          throw new StorageError(422, 'The text hit must belong to the pointer target.');
        if (!this.behaviors!.fields.textUnchanged(intent.spriteId, observedRevision))
          throw new StorageError(
            409,
            'Measure the current Stage field text before sending a pointer hit.',
          );
        const offset = intent.charIndex! - 1;
        const prefix = field.text.slice(0, offset + 1);
        if (
          !isStudioFieldOffset(field.text, offset) ||
          offset === field.text.length ||
          /\s/.test(field.text[offset]) ||
          prefix.match(/\S+/g)?.length !== intent.wordIndex ||
          1 + (prefix.match(/\r\n?|\n/g)?.length ?? 0) !== intent.lineIndex
        )
          throw new StorageError(
            422,
            'Use matching character, word and line numbers for a visible field character.',
          );
      }
      // Capture only the bounded input. Position, scope and ownership come from the Worker.
      const {
        kind,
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
        charIndex,
        wordIndex,
        lineIndex,
      } = intent;
      intent = {
        kind,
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
        ...(charIndex !== undefined && { charIndex, wordIndex, lineIndex }),
        ...(observedRevision !== undefined && { observedRevision }),
        ...(intent.inside !== undefined && {
          inside: intent.inside,
          hitSpriteId: intent.hitSpriteId,
        }),
      };
    }
    if (intent.kind === 'stage-activity') {
      if (
        !this.running ||
        this.previewing ||
        this.pauseAfterExplore !== undefined ||
        (intent.input !== 'pointer' && intent.input !== 'keyboard') ||
        (!this.behaviors?.timers.acceptsActivity(intent.input) &&
          !(intent.input === 'keyboard' && this.behaviors?.observeKeyActivity))
      )
        throw new StorageError(409, 'This Stage input is not currently tracking inactivity.');
    }
    if (intent.kind === 'sprite-activate') {
      if (this.preview || this.pendingPreview)
        throw new StorageError(409, 'Leave the Score preview before activating a sprite.');
      if (!['pointer', 'touch', 'keyboard', 'api'].includes(intent.input))
        throw new StorageError(422, 'Choose a supported Stage activation input.');
      if (
        !this.behaviors?.canActivate(intent.spriteId) &&
        !studioStageButtonMarker(this.capture.project, intent.spriteId)
      )
        throw new StorageError(422, 'Choose a sprite with a captured Stage activation.');
    }
    const step = intent.kind === 'step-forward' || intent.kind === 'step-backward';
    const transport = step || intent.kind === 'loop-range' || intent.kind === 'clear-loop';
    if (transport) {
      if (this.previewing || this.pauseAfterExplore !== undefined || this.pauseRequested)
        throw new StorageError(409, 'Return to live Score and wait for the pause to finish.');
      if (!this.running && this.pending.some(({ source }) => source === 'user'))
        throw new StorageError(409, 'Play the queued inputs before changing Score playback.');
      if (intent.kind === 'loop-range') {
        const scene = this.capture.project.scenes.find(({ id }) => id === intent.sceneId);
        if (!validStudioLoopRange(intent, scene?.frameCount))
          throw new StorageError(422, 'Choose a nonempty loop inside one captured Score scene.');
      } else {
        const { loopRange, started, position } = this.score.snapshot();
        if (intent.kind === 'clear-loop') {
          if (!loopRange) throw new StorageError(409, 'There is no active Score loop to clear.');
        } else {
          if (this.running || !started)
            throw new StorageError(409, 'Pause a live Score before stepping through frames.');
          const scene = this.capture.project.scenes.find(({ id }) => id === position.sceneId);
          const adjacent = position.frame + (intent.kind === 'step-forward' ? 1 : -1);
          if (!scene || (!loopRange && (adjacent < 0 || adjacent >= scene.frameCount)))
            throw new StorageError(409, 'There is no adjacent frame in this Score scene.');
        }
      }
    }
    const tick = this.queueInput(intent, 'user', { explainMarkerOrdinal });
    if (transport && !this.running) {
      // Visit a real boundary, including the frame lifecycle. Stepping back moves
      // the Score, never the monotone model/physics clock or its input journal.
      this.play();
      this.pauseAfterTransport = tick;
      this.advance(tick);
    }
    if (intent.kind === 'explore-set' && (!this.running || this.pauseAfterExplore !== undefined)) {
      const fromTick = Math.max(this.tick, this.pausedExploreThrough);
      const elapsed = tick - fromTick;
      // Play can arrive during a sliced edit. Keep Score and physics frozen through the edit.
      if (this.capture.project.scenes.length) this.score.deferForPausedExplore(fromTick, tick);
      this.behaviors?.deferPausedPlayback(elapsed);
      if (this.physics) this.physicsDelayTicks += elapsed;
      this.pausedExploreThrough = tick;
      this.pauseAfterExplore = tick;
      this.deferPausedInputs(tick, elapsed);
      this.status = 'running';
      this.advance(tick);
    }
    return intent.kind === 'physics-command' ? tick - this.physicsDelayTicks : tick;
  }

  private isFieldInput(intent: StudioRuntimeIntent) {
    return (
      intent.kind === 'stage-field' ||
      (intent.kind === 'stage-key' && this.behaviors?.fields.has(intent.spriteId))
    );
  }

  private deferPausedInputs(through: number, elapsed: number) {
    // Applying a paused Explore edit can advance the model. Other inputs still wait for Play.
    let resume = through + 1;
    let activationTick: number | undefined;
    for (const queued of this.pending) {
      if (queued.intent.kind === 'physics-command') {
        queued.tick += elapsed;
        continue;
      }
      if (queued.intent.kind === 'explore-set') continue;
      if (
        (queued.intent.kind === 'stage-pointer' ||
          queued.intent.kind === 'stage-key' ||
          queued.intent.kind === 'stage-track' ||
          queued.intent.kind === 'stage-panorama' ||
          queued.intent.kind === 'stage-field-scroll' ||
          queued.intent.kind === 'stage-field') &&
        !this.score.started
      )
        resume = Math.max(resume, through + 2);
      // Preserve the separation between a queued activation and the next field edit.
      resume = Math.max(resume, queued.tick);
      if (activationTick === resume && this.isFieldInput(queued.intent)) resume++;
      if (queued.explainMarkerOrdinal !== undefined && this.pauseAfterTick === queued.tick)
        this.pauseAfterTick = resume;
      queued.tick = resume;
      if (queued.intent.kind === 'sprite-activate') activationTick = resume;
    }
    // The Explain pause follows its deferred navigation (or markerless resume boundary).
    if (this.pauseAfterTick !== undefined && this.pauseAfterTick <= through)
      this.pauseAfterTick = through + 1;
    this.pending.sort((left, right) => left.tick - right.tick);
  }

  private queueInput(
    intent: StudioRuntimeIntent,
    source: QueuedInput['source'],
    {
      contactDepth,
      explainMarkerOrdinal,
    }: { contactDepth?: number; explainMarkerOrdinal?: number } = {},
  ) {
    let tick = (this.boundary?.tick ?? this.completedThrough) + 1;
    let pending = this.pending;
    if (intent.kind === 'physics-command') {
      if (!this.physics) throw new StorageError(409, 'The active run has no physics world.');
      const { command } = intent;
      validateStudioPhysicsCommand(command, this.capture.project.bodies ?? []);
      if (command.kind === 'force-start' && (!this.running || this.pauseAfterExplore !== undefined))
        throw new StorageError(409, 'Play the Studio run before holding a force.');
      tick = this.nextPhysicsBoundary(Math.max(1, tick, (this.pauseAfterExplore ?? -1) + 1));
      if (command.kind === 'remove') {
        const nextAdd =
          pending.find(
            ({ tick: due, intent: queued }) =>
              due > tick &&
              queued.kind === 'physics-command' &&
              queued.command.kind === 'add' &&
              queued.command.bodyId === command.bodyId,
          )?.tick ?? Infinity;
        // A command already queued for the removed lifetime must never reach a fresh body.
        pending = pending.filter(
          ({ tick: due, intent: queued }) =>
            due <= tick ||
            due >= nextAdd ||
            queued.kind !== 'physics-command' ||
            queued.command.bodyId !== command.bodyId ||
            queued.command.kind === 'force-stop' ||
            queued.command.kind === 'remove',
        );
      }
      const planned = pending.flatMap(({ tick: due, intent: queued }) =>
        queued.kind === 'physics-command' ? [{ tick: due, command: queued.command }] : [],
      );
      planned.push({ tick, command });
      this.physics.validateCommands(
        planned
          .sort((left, right) => left.tick - right.tick)
          .map(({ tick, command }) => ({ tick: tick - this.physicsDelayTicks, command })),
      );
    } else {
      const last = this.pending.reduce(
        (latest, queued) => (queued.intent.kind === 'physics-command' ? latest : queued.tick),
        0,
      );
      const afterExperiment =
        intent.kind === 'explore-set' ? 0 : (this.pauseAfterExplore ?? -1) + 1;
      tick = Math.max(tick, last, afterExperiment);
      if (intent.kind !== 'explore-set') tick = Math.max(tick, this.scoreResumeTick);
      // Stage callbacks run against the live frame, after its opening lifecycle.
      if (
        (intent.kind === 'stage-pointer' ||
          intent.kind === 'stage-key' ||
          intent.kind === 'stage-track' ||
          intent.kind === 'stage-panorama' ||
          intent.kind === 'stage-field-scroll' ||
          intent.kind === 'stage-field') &&
        !this.score.started
      )
        tick = Math.max(tick, this.scoreResumeTick + 1);
      // Stage edits run before Score activations at a boundary. A later edit must
      // not change the text an already queued click is about to read.
      if (
        this.isFieldInput(intent) &&
        pending.some((item) => item.tick === tick && item.intent.kind === 'sprite-activate')
      )
        tick++;
    }
    if (
      intent.kind === 'stage-activity' &&
      pending.some(
        (queued) =>
          queued.tick === tick &&
          queued.intent.kind === 'stage-activity' &&
          queued.intent.input === intent.input,
      )
    )
      throw new StorageError(409, 'This Stage activity is already queued.');
    if (intent.kind === 'explore-set') {
      validateStudioExploreValue(
        this.exploreControl(intent.controlId),
        intent.value,
        'Explore value',
      );
      tick = Math.ceil(tick / ticksPerMillisecond) * ticksPerMillisecond;
    }
    if (tick > this.horizonTick)
      throw new StorageError(409, 'Studio has no remaining input boundaries.');
    const entry: QueuedInput = {
      tick,
      intent: structuredClone(intent),
      source,
      ...(contactDepth === undefined ? {} : { contactDepth }),
      ...(explainMarkerOrdinal === undefined ? {} : { explainMarkerOrdinal }),
    };
    const changesFocus =
      intent.kind === 'stage-field' &&
      (intent.action === 'blur' ||
        (intent.action === 'focus' && intent.spriteId !== this.projectedFieldFocus()));
    const keys = changesFocus
      ? new Map<string, string>()
      : intent.kind === 'stage-key'
        ? this.projectKey(intent)
        : this.projectedKeys;
    const reserve = this.pendingForceReleases([...pending, entry]) + keys.size;
    if (pending.length + reserve >= limits.pendingInputs)
      throw new StorageError(409, 'Studio input queue is full.');
    const used = this.inputs.length + pending.filter(({ source }) => source === 'user').length;
    if (
      (intent.kind === 'stage-key' && used >= studioKeyLimit(intent)) ||
      (intent.kind === 'stage-field' &&
        intent.action !== 'blur' &&
        used >= studioKeyLimit({ phase: 'down', repeat: false }))
    )
      throw new StorageError(
        409,
        'Studio reserved the remaining input slots for other controls. Reset to resume keyboard input.',
      );
    if (
      intent.kind === 'stage-panorama' &&
      used >= studioPointerLimit(intent.action === 'click' ? 'down' : 'move')
    )
      throw new StorageError(409, 'Reset to record more panorama inputs.');
    if (intent.kind === 'stage-field-scroll') {
      if (used >= studioPointerLimit('move'))
        throw new StorageError(409, 'Reset to resume field scroll observations.');
      // Bound the size of the replay journal even when every observation
      // submits a fresh layout. Ordinary scroll events carry no line array.
      if (intent.layout) {
        let lines = intent.layout.lineTops.length + (intent.layout.glyphs?.length ?? 0);
        for (const entry of [...this.inputs, ...pending])
          if (entry.intent.kind === 'stage-field-scroll')
            lines +=
              (entry.intent.layout?.lineTops.length ?? 0) +
              (entry.intent.layout?.glyphs?.length ?? 0);
        if (lines > 2_097_152)
          throw new StorageError(409, 'Reset to record more visual lines in this run.');
      }
    }
    if (intent.kind === 'stage-pointer' && used >= studioPointerLimit(intent.phase))
      throw new StorageError(
        409,
        'Studio reserved the remaining input slots for other controls. Reset to resume pointer input.',
      );
    if (source === 'user' && used >= limits.runInputs - reserve)
      throw new StorageError(
        409,
        `Studio reached the ${limits.runInputs} input limit. Reset before adding input.`,
      );
    this.projectedKeys = keys;
    if (changesFocus) entry.releaseFieldKeys = true;
    if (entry.intent.kind === 'stage-field' || entry.intent.kind === 'stage-key')
      entry.fieldModeRevision = this.behaviors!.fields.modeRevision(entry.intent.spriteId);
    if (entry.intent.kind === 'stage-field' && entry.intent.action === 'cut')
      entry.cutRevision = this.behaviors!.fields.scriptRevision(entry.intent.spriteId);
    if (
      entry.intent.kind === 'stage-pointer' &&
      entry.intent.charIndex &&
      this.behaviors!.fields.has(entry.intent.spriteId)
    )
      entry.pointerTextRevision = this.behaviors!.fields.state.revision;
    pending.push(entry);
    this.pending = pending.sort((left, right) => left.tick - right.tick);
    return tick;
  }

  private projectedFieldFocus() {
    let focus = this.behaviors!.fields.focus;
    for (const { intent } of this.pending) {
      if (intent.kind !== 'stage-field') continue;
      if (intent.action === 'focus') focus = intent.spriteId;
      if (intent.action === 'blur') focus = 'score';
    }
    return focus;
  }

  // The DOM may already have advanced the caret after keys queued for this tick.
  // Model default editing only. Actual selection is checked again after handlers run.
  private projectedField(spriteId: string) {
    const fields = this.behaviors!.fields;
    let field = fields.get(spriteId)!;
    const autoTab = fields.autoTab(spriteId);
    for (const { intent } of this.pending) {
      if (
        (intent.kind !== 'stage-key' && intent.kind !== 'stage-field') ||
        intent.spriteId !== spriteId
      )
        continue;
      if (intent.kind === 'stage-key') {
        if (!isStudioClipboardKey(intent.code))
          field = editStudioField(field, intent, autoTab) ?? field;
      } else if (intent.action === 'cut') {
        field = editStudioField(field, studioFieldCutKeys(intent)[0], autoTab) ?? field;
      } else if (intent.action === 'insert') {
        for (const key of studioFieldInsertKeys(intent))
          field = editStudioField(field, key, false) ?? field;
      } else if (
        isStudioFieldOffset(field.text, intent.start) &&
        isStudioFieldOffset(field.text, intent.end)
      )
        field = { ...field, start: intent.start, end: intent.end };
    }
    return field;
  }

  private checkFieldRange(input: Exclude<StudioStageFieldIntent, { action: 'insert' }>) {
    const { spriteId, start, end } = input;
    const field = this.projectedField(spriteId);
    if (!isStudioFieldOffset(field.text, start) || !isStudioFieldOffset(field.text, end))
      throw new StorageError(
        422,
        'Choose a selection inside the Stage text without splitting a Unicode character.',
      );
    if (input.action === 'cut' && (field.start !== start || field.end !== end))
      throw new StorageError(409, 'Select this exact range before cutting Stage text.');
  }

  private projectKey({ phase, code, repeat, spriteId }: StudioStageKeyIntent) {
    if (phase === 'cancel') {
      if (!this.projectedKeys.size)
        throw new StorageError(409, 'The Stage has no held keys to cancel.');
      return new Map<string, string>();
    }
    const keys = new Map(this.projectedKeys);
    if (phase === 'up' || repeat) {
      if (keys.get(code) !== spriteId)
        throw new StorageError(409, 'This key is no longer held on this Stage target.');
      if (phase === 'up') keys.delete(code);
    } else {
      if (keys.has(code)) throw new StorageError(409, 'This key is already held on the Stage.');
      if (keys.size >= BEHAVIOR_LIMITS.studioHeldKeys)
        throw new StorageError(
          409,
          `Studio permits ${BEHAVIOR_LIMITS.studioHeldKeys} simultaneous held keys.`,
        );
      keys.set(code, spriteId);
    }
    return keys;
  }

  private pendingForceReleases(pending: readonly QueuedInput[]) {
    if (!this.physics) return 0;
    const key = (bodyId: string, forceId: string) =>
      JSON.stringify([bodyId, forceId.toLowerCase()]);
    const active = new Set(
      this.physics.heldForces().map(({ bodyId, forceId }) => key(bodyId, forceId)),
    );
    const stopped = new Set<string>();
    for (const { intent } of pending) {
      if (intent.kind !== 'physics-command') continue;
      const { command } = intent;
      if (command.kind === 'force-start') active.add(key(command.bodyId, command.forceId));
      if (command.kind === 'force-stop') stopped.add(key(command.bodyId, command.forceId));
    }
    // Pausing can bring a queued release forward, or enqueue one for a still-held token.
    for (const id of stopped) active.delete(id);
    return active.size;
  }

  private pauseAtBoundary() {
    // Keep admitted inputs in order. If a pending press would re-latch a key on
    // resume, put one cancellation behind the pending keys using a reserved slot.
    if (this.projectedKeys.size) {
      for (let i = this.pending.length - 1; i >= 0; i--) {
        const { intent, tick } = this.pending[i];
        if (intent.kind !== 'stage-key') continue;
        this.pending.push({ tick, intent: cancelKeys, source: 'user', pauseRelease: true });
        this.pending.sort((left, right) => left.tick - right.tick);
        break;
      }
    }
    // A queued press should still execute on resume, without latching
    // the button if the browser released pointer capture during pause.
    if (this.behaviors?.observePointer) {
      for (let i = this.pending.length - 1; i >= 0; i--) {
        if (this.pending[i].intent.kind !== 'stage-pointer') continue;
        this.pending[i].pauseRelease = true;
        break;
      }
    }
    this.releaseStageKeys();
    this.behaviors?.releasePointer();
    this.releasePhysicsForces('pause');
    this.status = 'paused';
  }

  private releaseStageKeys() {
    this.projectedKeys.clear();
    this.behaviors?.clearHeldKeys();
  }

  private releasePhysicsForces(reason: 'pause' | 'scene-change') {
    if (!this.physics) return;
    const held = this.physics.heldForces();
    this.physics.releaseForces();
    this.pending = this.pending.filter(
      ({ intent }) =>
        intent.kind !== 'physics-command' ||
        (intent.command.kind !== 'force-start' && intent.command.kind !== 'force'),
    );
    const next = this.nextPhysicsBoundary(this.tick + 1);
    for (const { bodyId, forceId } of held) {
      const command: StudioPhysicsCommand = { kind: 'force-stop', bodyId, forceId };
      if (reason === 'pause' && next <= this.horizonTick) {
        const stop = this.pending.find(
          ({ intent }) =>
            intent.kind === 'physics-command' &&
            intent.command.kind === 'force-stop' &&
            intent.command.bodyId === bodyId &&
            intent.command.forceId.toLowerCase() === forceId.toLowerCase(),
        );
        if (stop) {
          stop.tick = next;
          stop.pauseRelease = true;
        } else {
          // Replay reaches the same first resumed step even if it is paced without a pause.
          this.pending.push({
            tick: next,
            intent: { kind: 'physics-command', command },
            source: 'user',
            pauseRelease: true,
          });
        }
      } else {
        this.physicsCommands.push({
          tick: this.tick,
          sequence: ++this.physicsSequence,
          source: 'runtime',
          command,
          reason,
        });
      }
    }
    this.pending.sort((left, right) => left.tick - right.tick);
  }

  enterExplainMarker(markerId: string | undefined, pause: boolean) {
    this.requireNoBehaviorFault();
    if (markerId !== undefined && !this.capture.project.markers?.some(({ id }) => id === markerId))
      throw new StorageError(422, 'Choose a Score marker from the captured run.');
    const explainMarkerOrdinal = markerId === undefined ? undefined : this.explainMarkerOrdinal + 1;
    const tick =
      markerId === undefined
        ? Math.max((this.boundary?.tick ?? this.completedThrough) + 1, this.scoreResumeTick)
        : this.input({ kind: 'goto', markerId }, explainMarkerOrdinal);
    if (explainMarkerOrdinal !== undefined) this.explainMarkerOrdinal = explainMarkerOrdinal;
    this.leavePreview();
    this.play();
    this.pauseAfterTick = pause ? tick : undefined;
    return { tick, explainMarkerOrdinal };
  }

  seekPreview(position: StudioScorePosition) {
    const preview = this.score.seekPreview(position);
    this.pause();
    if (this.boundary) this.pendingPreview = preview;
    else this.preview = preview;
  }

  leavePreview() {
    this.preview = undefined;
    this.pendingPreview = undefined;
  }

  /** Stop clears the Stage. Natural completion keeps its last frame available. */
  finalize() {
    this.finishPlayback();
    if (this.status === 'completed') this.trails = undefined;
  }

  private finishPlayback() {
    if (this.terminal || this.behaviorFault) return;
    this.releaseStageKeys();
    this.behaviors?.releasePointer();
    const fault = this.behaviors?.finalize(this.tick, this.score.snapshot());
    this.behaviors?.timers.stop();
    this.engine.stop();
    if (fault) {
      this.halt(fault.message, fault);
      return;
    }
    this.physics?.releaseForces();
    this.pending = [];
    this.spriteMessages = [];
    this.deferredQueueSignals = [];
    this.score.clearPendingPlayback();
    this.status = 'completed';
  }

  reset() {
    const behaviors = this.createBehaviors();
    const score = this.createScore(behaviors);
    const engine = this.createEngine();
    const physics = this.createPhysics();
    const trails = this.createTrails();
    this.finalize();
    this.dispose();
    this.behaviors = behaviors;
    this.score = score;
    this.engine = engine;
    this.physics = physics;
    this.trails = trails;
    this.physicsTick = 0;
    this.physicsScene = undefined;
    this.contacts = new BoundedRing(limits.physicsContacts);
    this.physicsCommands = new BoundedRing(limits.physicsCommands);
    this.physicsSequence = 0;
    this.status = 'paused';
    this.completedThrough = -1;
    this.pressureHigh = false;
    this.inputs = [];
    this.pendingRelease = undefined;
    this.exploreChanges = new BoundedRing(limits.exploreChanges);
    this.exploreSequence = 0;
    this.explainMarkerOrdinal = 0;
    this.spriteMessageSequence = 0;
    this.behaviorFault = undefined;
    this.message = undefined;
  }

  dispose() {
    this.releaseStageKeys();
    this.engine.stop();
    this.physics = undefined;
    this.trails = undefined;
    this.addedBodyContactDepths.clear();
    this.score.clearPendingPlayback();
    this.boundary = undefined;
    this.pending = [];
    this.spriteMessages = [];
    this.pausedExploreThrough = -1;
    this.physicsDelayTicks = 0;
    this.deferredQueueSignals = [];
    this.pauseRequested = false;
    this.pauseAfterTick = undefined;
    this.pauseAfterTransport = undefined;
    this.pauseAfterExplore = undefined;
    this.leavePreview();
  }

  /** True when the target or any requested pause has been reached. False means yield and retry. */
  advance(targetTick: number): boolean {
    if (
      !Number.isSafeInteger(targetTick) ||
      targetTick < Math.max(this.tick, this.boundary?.tick ?? 0)
    ) {
      throw new RangeError('Studio requires a monotone integer tick.');
    }
    const target = Math.min(targetTick, this.horizonTick);
    for (let count = 0; this.running && count < limits.boundariesPerSlice; count++) {
      const delegate = this.nextNativeTick();
      const physics = this.physics
        ? this.physicsTick + studioPhysicsStepTicks + this.physicsDelayTicks
        : Infinity;
      const tick =
        this.boundary?.tick ??
        Math.min(
          delegate ?? Infinity,
          physics,
          this.score.nextBoundaryTick() ?? Infinity,
          this.deferredQueueSignals.length ? this.scoreResumeTick : Infinity,
          this.pending[0]?.tick ?? Infinity,
          this.nextSpriteMessageTick() ?? Infinity,
          this.pauseAfterExplore === undefined
            ? Math.min(
                this.behaviors?.timers.nextTick() ?? Infinity,
                this.behaviors?.nextMediaTick() ?? Infinity,
              )
            : Infinity,
          this.pauseAfterTick ?? Infinity,
          this.pauseAfterExplore ?? Infinity,
          this.horizonTick,
        );
      if (tick > target) {
        this.completedThrough = target;
        return true;
      }
      if (!this.boundary) {
        this.boundary = {
          tick,
          nativeSlices: 0,
          native: tick === delegate,
          physics: tick === physics,
          signals: [],
          signalOverflow: false,
          closeReserve: false,
        };
        this.applyExploreInputs(this.boundary);
      }
      if (
        this.boundary.native &&
        !this.engine.advance(
          tick / studioScoreTicksPerSecond,
          limits.nativeEventsPerSlice,
          tick === this.horizonTick,
        )
      ) {
        this.boundary.nativeSlices++;
        return false;
      }
      this.finishBoundary(this.boundary);
      if (this.completedThrough === target) return true;
    }
    return !this.running;
  }

  private createTrails() {
    const { project } = this.capture;
    if (project.sprites.some((sprite) => sprite.trails)) return new StudioTrailRecorder(project);
  }

  private createScore(behaviors?: StudioBehaviorRuntime) {
    const { project } = this.capture;
    const program =
      !project.scenes.length && this.exploreControls.size
        ? { ...project, scenes: [exploreScene] }
        : project;
    const score = new StudioScoreRuntime(program, {
      start: this.capture.start,
      puppets: behaviors?.puppets,
      frameNavigation: behaviors,
      onArrival: (arrival, depth, contactCause) => {
        const sceneId = arrival.position.sceneId;
        if (this.physicsScene !== undefined && this.physicsScene !== sceneId)
          this.releasePhysicsForces('scene-change');
        this.physicsScene = sceneId;
        return behaviors?.arrive(arrival, depth, contactCause) ?? { signals: [] };
      },
      onSpriteActivation: (intent, score) => this.activateSprite(behaviors, intent, score),
    });
    if (behaviors) behaviors.gifs = score.gifs;
    return score;
  }

  private activateSprite(
    behaviors: StudioBehaviorRuntime | undefined,
    intent: StudioSpriteActivationIntent,
    score: StudioScoreSnapshot,
  ) {
    const release = this.clickReleases.get(intent);
    this.clickReleases.delete(intent);
    if (release?.navigatedOnRelease) return { activated: true, scoreIntents: [] };
    const { spriteId, input } = intent;
    const project = this.capture.project;
    // Activation is a Score input. A timer or a pointer handler earlier in
    // this tick must not see the key if activation has not run yet.
    if (input === 'keyboard') behaviors?.recordKeyActivity(score.tick);
    const effects = behaviors?.activate(spriteId, input, score.tick, score) ?? {
      activated: false,
      scoreIntents: [],
    };
    const markerId = studioStageButtonMarker(project, spriteId);
    if (!markerId || 'fault' in effects || effects.scoreIntents.some(isScoreNavigation))
      return effects;
    const bodyId = project.sprites.find(({ id }) => id === spriteId)?.bodyId;
    if (
      (this.scheduledSprites.has(spriteId) && !score.activeSpriteIds.includes(spriteId)) ||
      (bodyId && !this.physics?.hasBody(bodyId))
    )
      return effects;
    return {
      activated: true,
      scoreIntents: [...effects.scoreIntents, { kind: 'goto' as const, markerId }],
    };
  }

  private createBehaviors() {
    const { behaviorSources: sources, initialBodyIds, project } = this.capture;
    if (
      !sources?.length &&
      !project.cast.some(
        ({ content }) =>
          content.kind === 'panorama' ||
          (content.kind === 'text' && content.editable !== undefined),
      ) &&
      !project.sprites.some(({ editable }) => editable !== undefined) &&
      !project.spans.some(({ moveable }) => moveable)
    ) {
      if (!project.mediaAssets?.some((asset) => asset.kind === 'video')) return;
      this.tracksOnly = true;
    }
    const active = initialBodyIds === undefined ? undefined : new Set(initialBodyIds);
    return new StudioBehaviorRuntime(
      project,
      sources ?? [],
      (controlId, value) => this.queueInput({ kind: 'explore-set', controlId, value }, 'behavior'),
      (command, contactDepth) =>
        this.queueInput({ kind: 'physics-command', command }, 'behavior', { contactDepth }),
      (markerId) => {
        if (!this.markers.has(markerId))
          throw new StorageError(422, 'Choose a Score marker captured by this Studio run.');
      },
      active ? project.bodies?.map(({ id }) => id).filter((id) => !active.has(id)) : undefined,
      (proposal) => this.queueSpriteMessages(proposal),
      liveSpriteProjection(
        project,
        () => this.tick,
        () => this.engine.state(),
        () => this.physics?.snapshot(),
      ),
      (tick) => this.flushInputEvents(tick),
      () => this.score.tempo,
      () => this.score.nextFrameTick(),
      (id, tick, base) => this.score.videoSourceTick(id, tick, base),
      this.clock,
      this.capture.options.seed >>> 0,
      this.capture.movieName,
      this.commandModifier,
    );
  }

  private queueSpriteMessages({
    name,
    payload,
    args,
    recipientSpriteIds,
    senderSpriteId,
    delayTicks,
    depth,
    contactCause,
    source,
  }: StudioSpriteMessageProposal): StudioSpriteMessageTrace[] {
    const sentTick = source.event.tick;
    const dueTick = sentTick + Math.max(1, delayTicks);
    const queued = dueTick <= this.horizonTick;
    // Reserve the entire broadcast before assigning any sequence numbers or recording sends.
    if (queued) {
      if (this.spriteMessages.length + recipientSpriteIds.length > limits.pendingSpriteMessages)
        throw new Error(
          `Studio allows up to ${limits.pendingSpriteMessages} sprite messages waiting for delivery.`,
        );
      const alreadyDue = this.spriteMessages.filter(
        ({ message }) => message.dueTick === dueTick,
      ).length;
      if (alreadyDue + recipientSpriteIds.length > BEHAVIOR_LIMITS.messagesPerTime)
        throw new Error(
          `Studio exceeded ${BEHAVIOR_LIMITS.messagesPerTime} sprite messages due at tick ${dueTick}.`,
        );
    }
    const traces = recipientSpriteIds.map((recipientSpriteId): StudioSpriteMessageTrace => {
      const message = {
        name,
        ...(payload && { payload }),
        ...(args && { args }),
        recipientSpriteId,
        senderSpriteId,
        senderBindingId: source.instanceId,
        sequence: ++this.spriteMessageSequence,
        sentTick,
        dueTick,
      };
      if (queued) this.spriteMessages.push({ message, source, depth, contactCause });
      return { ...message, outcome: queued ? 'queued' : 'beyond-horizon' };
    });
    if (!queued) return traces;
    this.spriteMessages.sort(
      (left, right) =>
        left.message.dueTick - right.message.dueTick ||
        left.message.sequence - right.message.sequence,
    );
    return traces;
  }

  private nextSpriteMessageTick() {
    const dueTick = this.spriteMessages[0]?.message.dueTick;
    // Paused Explore inputs can advance the model without dispatching pending sprite messages.
    if (dueTick !== undefined && this.pauseAfterExplore === undefined)
      return Math.max(dueTick, this.completedThrough + 1, this.scoreResumeTick);
  }

  private takeSpriteMessages(tick: number) {
    let count = 0;
    while (
      count < BEHAVIOR_LIMITS.messagesPerTime &&
      count < this.spriteMessages.length &&
      this.spriteMessages[count].message.dueTick <= tick
    )
      count++;
    return this.spriteMessages.splice(0, count);
  }

  private createPhysics() {
    const { initialBodyIds } = this.capture;
    const { physics, bodies } = this.capture.project;
    if (!physics || (!bodies?.length && initialBodyIds === undefined)) return;
    if (!this.physicsRuntime)
      throw new Error('Physics playback requires a Studio physics runtime.');
    return new this.physicsRuntime(physics, bodies ?? [], initialBodyIds);
  }

  private createEngine() {
    // An idle experiment can be restarted by re-opening demand or capacity.
    const options = this.exploreControls.size
      ? { ...this.capture.options, untilComplete: false }
      : this.capture.options;
    return new SimulationEngine(
      this.capture.model,
      options,
      [],
      this.capture.queueSignals ? (change) => this.observeQueueChange(change) : undefined,
      [...this.exploreControls.values()],
    );
  }

  private exploreControl(id: string) {
    const control = this.exploreControls.get(id);
    if (!control) throw new Error('This Explore control does not exist in the captured run.');
    return control;
  }

  private exploreState(): NonNullable<StudioRunState['explore']> {
    const values: Record<string, boolean | number> = {};
    const edgeEnabled: Record<string, boolean> = {};
    for (const { id, target } of this.exploreControls.values()) {
      const value = this.engine.exploreValue(target);
      values[id] = value;
      if (target.kind === 'edge-enabled') edgeEnabled[target.edgeId] = value as boolean;
    }
    const pendingValues = Object.fromEntries(
      this.pending.flatMap(({ intent }) =>
        intent.kind === 'explore-set' ? [[intent.controlId, intent.value]] : [],
      ),
    );
    return {
      values,
      pendingValues,
      edgeEnabled,
      changes: structuredClone(this.exploreChanges.values()),
    };
  }

  private applyExploreInputs(boundary: Boundary) {
    for (const queued of this.pending) {
      if (queued.tick !== boundary.tick) break;
      const { intent, source } = queued;
      if (intent.kind !== 'explore-set') continue;
      const { target } = this.exploreControl(intent.controlId);
      this.engine.setExploreValue(target, intent.value, boundary.tick / studioScoreTicksPerSecond);
      boundary.native = true;
      this.exploreChanges.push({
        tick: boundary.tick,
        sequence: ++this.exploreSequence,
        controlId: intent.controlId,
        value: intent.value,
        source,
      });
    }
  }

  private nextNativeTick(): number | undefined {
    const status = this.engine.getStatus();
    if (status === 'completed' || status === 'failed' || status === 'stopped') return undefined;
    if (status === 'ready') return 0;
    const eventTime = this.engine.nextEventTime();
    return eventTime === undefined
      ? this.horizonTick
      : Math.min(this.horizonTick, nativeTick(eventTime));
  }

  private observeQueueChange({ length }: SimulationQueueChange) {
    const config = this.capture.queueSignals!;
    const boundary = this.boundary;
    if (!boundary) return;
    const crossing = this.pressureHigh ? length < config.lower : length > config.upper;
    if (!crossing) return;
    this.pressureHigh = !this.pressureHigh;
    boundary.closeReserve = !this.pressureHigh;
    if (boundary.signals.length === limits.signalsPerBoundary) boundary.signalOverflow = true;
    else
      boundary.signals.push({
        kind: 'signal',
        signal: this.pressureHigh ? config.upSignal : config.downSignal,
      });
  }

  private finishBoundary(boundary: Boundary) {
    this.boundary = undefined;
    this.completedThrough = boundary.tick;
    const reserveNode = this.capture.queueSignals?.closeReserveNodeId;
    if (boundary.closeReserve && reserveNode) this.engine.closeReserveSlot(reserveNode);
    if (this.engine.getStatus() === 'failed') {
      this.takeScoreInputs(boundary.tick, true);
      this.halt(this.engine.state().message ?? 'The simulation model failed.');
    } else if (boundary.signalOverflow) {
      this.takeScoreInputs(boundary.tick, true);
      this.halt(
        `Studio exceeded ${limits.signalsPerBoundary} queue signals at tick ${boundary.tick}.`,
      );
    } else {
      this.finishScorePhase(boundary);
    }

    // A script can disconnect a handler before a queued press arrives, or a
    // field can lose focus without a DOM keyup.
    // Keep only the keys still held or reserved by a later accepted press.
    if (this.behaviors && this.projectedKeys.size) {
      for (const code of this.projectedKeys.keys())
        if (
          !this.behaviors.keyHeld(code) &&
          !this.pending.some(
            ({ intent }) =>
              intent.kind === 'stage-key' &&
              intent.phase === 'down' &&
              !intent.repeat &&
              intent.code === code,
          )
        )
          this.projectedKeys.delete(code);
    }

    const pauseAtMarker = this.pauseAfterTick !== undefined && boundary.tick >= this.pauseAfterTick;
    const pauseAtExplore =
      this.pauseAfterExplore !== undefined && boundary.tick >= this.pauseAfterExplore;
    const pauseAtTransport =
      this.pauseAfterTransport !== undefined && boundary.tick >= this.pauseAfterTransport;
    if ((this.pauseRequested || pauseAtMarker || pauseAtTransport) && this.running)
      this.pauseAtBoundary();
    else if (pauseAtExplore && this.running) this.status = 'paused';
    if (pauseAtMarker) this.pauseAfterTick = undefined;
    if (pauseAtTransport) this.pauseAfterTransport = undefined;
    if (pauseAtExplore) this.pauseAfterExplore = undefined;
    this.pauseRequested = false;
    // Sample only committed live poses. A held Score can still move via drag or physics.
    if (this.trails && this.score.started && !this.preview) {
      this.trails.sample({
        score: this.score.snapshot(),
        model: this.trails.needsModel ? this.engine.state() : undefined,
        physics: this.physics?.snapshot(),
        behaviors: this.behaviors?.spriteOverrides(),
      });
    }
    if (this.pendingPreview) this.preview = this.pendingPreview;
    this.pendingPreview = undefined;
  }

  private flushInputEvents(tick: number) {
    let count = 0;
    for (const entry of this.waitingStage.values()) {
      if (entry.flushed || !flushable(entry.intent)) continue;
      entry.flushed = true;
      count++;
    }
    // A movie can flush before the first input tick, or while an Explore
    // change defers input. Keep the accepted commands visible for replay.
    this.pending = this.pending.filter((item) => {
      if (!flushable(item.intent)) return true;
      this.inputs.push({
        tick,
        sequence: this.inputs.length + 1,
        intent: item.intent,
        flushed: true,
      });
      this.releaseFlushedInput(item);
      count++;
      return false;
    });
    return count;
  }

  private releaseFlushedInput({ intent, pauseRelease }: QueuedInput) {
    // Suppress callbacks without leaving a held code, drag or button stuck.
    if (intent.kind === 'stage-key') {
      if (intent.phase === 'up') this.behaviors?.clearHeldKeys(intent.code);
      else if (intent.phase === 'cancel') this.behaviors?.clearHeldKeys();
      else if (!intent.repeat) this.projectedKeys.delete(intent.code);
    } else if (
      intent.kind === 'stage-pointer' &&
      (pauseRelease ||
        intent.phase === 'up' ||
        intent.phase === 'upOutside' ||
        intent.phase === 'cancel')
    ) {
      this.behaviors?.releasePointer();
    }
  }

  private takeScoreInputs(tick: number, exploreOnly = false): StudioScoreBoundaryIntent[] {
    let inputCount = 0;
    while (this.pending[inputCount]?.tick === tick) inputCount++;
    const queued = this.pending.splice(0, inputCount);
    return queued.flatMap((item) => {
      const { intent, source, explainMarkerOrdinal } = item;
      if (source === 'behavior' || (exploreOnly && intent.kind !== 'explore-set')) return [];
      const entry = {
        tick,
        sequence: this.inputs.length + 1,
        intent,
        ...(explainMarkerOrdinal === undefined ? {} : { explainMarkerOrdinal }),
      };
      // Input at the inactivity deadline postpones it before this tick's callbacks.
      if (
        intent.kind === 'stage-track' ||
        intent.kind === 'stage-panorama' ||
        intent.kind === 'stage-field-scroll'
      ) {
        this.waitingStage.set(item, entry);
        this.inputs.push(entry);
        return [];
      }
      if (intent.kind === 'stage-field') {
        this.waitingStage.set(item, entry);
        if (intent.action === 'insert' || intent.action === 'cut')
          this.behaviors?.timers.activity('keyboard', tick);
        this.inputs.push(entry);
        return [];
      }
      if (intent.kind === 'stage-key') {
        this.waitingStage.set(item, entry);
        if (intent.phase === 'down' && !intent.repeat)
          this.behaviors?.timers.activity('keyboard', tick);
        this.inputs.push(entry);
        return [];
      }
      if (intent.kind === 'stage-pointer') {
        this.waitingStage.set(item, entry);
        if (intent.phase === 'down') this.behaviors?.timers.activity('pointer', tick);
        if (intent.phase === 'up')
          this.pendingRelease = intent.button === 'primary' ? item : undefined;
        else if (
          intent.phase === 'down' ||
          intent.phase === 'cancel' ||
          intent.phase === 'upOutside'
        )
          this.pendingRelease = undefined;
        this.inputs.push(entry);
        return [];
      }
      if (
        (intent.kind === 'stage-activity' || intent.kind === 'sprite-activate') &&
        intent.input !== 'api'
      )
        this.behaviors?.timers.activity(intent.input === 'touch' ? 'pointer' : intent.input, tick);
      if (
        intent.kind === 'sprite-activate' &&
        (intent.input === 'pointer' || intent.input === 'touch') &&
        this.pendingRelease
      ) {
        const release = this.pendingRelease;
        this.pendingRelease = undefined;
        const up = release.intent;
        if (
          up.kind === 'stage-pointer' &&
          up.spriteId === intent.spriteId &&
          (up.pointerType === 'touch' ? 'touch' : 'pointer') === intent.input
        )
          this.clickReleases.set(intent, release);
      }
      if (intent.kind === 'stage-activity') this.waitingStage.set(item, entry);
      if (
        intent.kind === 'explore-set' ||
        intent.kind === 'physics-command' ||
        intent.kind === 'stage-activity'
      ) {
        this.inputs.push(entry);
        return [];
      }
      if (intent.kind !== 'chart-activate') {
        this.inputs.push(entry);
        return [intent];
      }
      // Input admission already checked against this immutable binding index.
      const { id: bindingId, action } = this.chartActivations.get(intent.nodeId)!;
      const chartActivation = { nodeId: intent.nodeId, bindingId };
      this.inputs.push({
        ...entry,
        chartActivation: { ...chartActivation, markerId: action.markerId },
      });
      return [{ ...action, chartActivation }];
    });
  }

  private finishScorePhase({ tick, signals, physics }: Boundary) {
    const commands = this.pending.flatMap(
      ({ tick: inputTick, intent, source, contactDepth, pauseRelease }) =>
        inputTick === tick && intent.kind === 'physics-command'
          ? [{ command: intent.command, source, contactDepth, pauseRelease }]
          : [],
    );
    const journalStart = this.inputs.length;
    // A down can already postpone inactivity before any callback runs. Capture the
    // mode now because a callback can change it before a later handler faults.
    const tracksDowns = {
      pointer: this.behaviors?.timers.acceptsActivity('pointer') ?? false,
      keyboard: this.behaviors?.timers.acceptsActivity('keyboard') ?? false,
    };
    const inputs = this.takeScoreInputs(tick);
    const behaviorEffects: StudioScoreBehaviorEffect[] = [];
    let contacts: readonly StudioPhysicsContact[] | undefined;
    let membershipDepths: Map<string, number> | undefined;
    if (physics && this.physics) {
      const solverTick = tick - this.physicsDelayTicks;
      const stepContacts = this.physics.step(
        solverTick,
        commands.map(({ command }) => command),
      );
      contacts =
        solverTick === tick ? stepContacts : stepContacts.map((contact) => ({ ...contact, tick }));
      this.physicsTick = solverTick;
      for (const { command, source, contactDepth, pauseRelease } of commands) {
        this.physicsCommands.push({
          tick,
          sequence: ++this.physicsSequence,
          source: pauseRelease ? 'runtime' : source,
          command,
          ...(pauseRelease ? { reason: 'pause' } : {}),
        });
        if (command.kind === 'remove') {
          this.behaviors?.bodyRemoved(command.bodyId);
          this.addedBodyContactDepths.delete(command.bodyId);
          if (contactDepth !== undefined) {
            membershipDepths ??= new Map();
            membershipDepths.set(command.bodyId, contactDepth);
          }
        } else if (command.kind === 'add') {
          this.behaviors?.bodyAdded(command.bodyId);
          if (contactDepth !== undefined)
            this.addedBodyContactDepths.set(command.bodyId, contactDepth);
        }
      }
      for (const contact of contacts) {
        this.contacts.push(contact);
        if (this.addedBodyContactDepths.size) {
          // A newly added body can take several steps to reach its first contact.
          for (const bodyId of [contact.bodyAId, contact.bodyBId]) {
            const depth = this.addedBodyContactDepths.get(bodyId);
            if (depth !== undefined) {
              membershipDepths ??= new Map();
              membershipDepths.set(bodyId, depth);
              this.addedBodyContactDepths.delete(bodyId);
            }
          }
        }
      }
    }
    // Resolve elapsed media before contacts, messages and inputs can replace
    // a source at this tick. The Score still owns the outgoing placement.
    if (
      this.behaviors &&
      this.pauseAfterExplore === undefined &&
      this.behaviors.nextMediaTick() === tick
    ) {
      const effects = this.behaviors.deliverMedia(tick, this.score.snapshot());
      if (effects.fault) {
        this.keepAppliedInputs(journalStart, 0, tracksDowns);
        this.halt(effects.fault.message, effects.fault);
        return;
      }
      behaviorEffects.push(...effects.signals);
    }
    if (contacts?.length) {
      const effects = this.behaviors?.contacts(contacts, this.score.snapshot(), membershipDepths);
      if (effects?.fault) {
        this.keepAppliedInputs(journalStart, 0, tracksDowns);
        this.halt(effects.fault.message, effects.fault);
        return;
      }
      if (effects) behaviorEffects.push(...effects.signals);
    }

    const firstMessage = this.spriteMessages[0];
    const behaviors = this.behaviors;
    if (
      firstMessage &&
      firstMessage.message.dueTick <= tick &&
      behaviors &&
      this.pauseAfterExplore === undefined &&
      tick >= this.scoreResumeTick
    ) {
      const score = this.score.snapshot();
      for (const message of this.takeSpriteMessages(tick)) {
        const effects = behaviors.deliverMessage(message, tick, score);
        if (effects.fault) {
          this.keepAppliedInputs(journalStart, 0, tracksDowns);
          this.halt(effects.fault.message, effects.fault);
          return;
        }
        behaviorEffects.push(...effects.signals);
      }
    }

    if (
      behaviors &&
      this.pauseAfterExplore === undefined &&
      (behaviors.timers.nextTick() ?? Infinity) <= tick
    ) {
      const effects = behaviors.deliverTimers(tick, this.score.snapshot());
      if (effects.fault) {
        this.keepAppliedInputs(journalStart, 0, tracksDowns);
        this.halt(effects.fault.message, effects.fault);
        return;
      }
      behaviorEffects.push(...effects.signals);
    }

    // Stage input is resolved after same-tick messages and timers, in admission order.
    // All targets use the live placement before this tick's Score transition.
    let stageScore: StudioScoreSnapshot | undefined;
    let processedStageInputs = 0;
    for (const [item, entry] of this.waitingStage) {
      this.waitingStage.delete(item);
      const { intent, cutRevision, fieldModeRevision, releaseFieldKeys, pauseRelease } = item;
      if (entry.flushed) {
        this.releaseFlushedInput(item);
        continue;
      }
      if (intent.kind === 'stage-track') {
        processedStageInputs++;
        behaviors?.selectTrack(intent, tick);
        continue;
      }
      if (intent.kind === 'stage-panorama' && behaviors) {
        processedStageInputs++;
        stageScore ??= this.score.snapshot();
        const effects = behaviors.panoramaInput(intent, tick, stageScore);
        if (effects.fault) {
          this.keepAppliedInputs(journalStart, 0, tracksDowns, processedStageInputs);
          this.halt(effects.fault.message, effects.fault);
          return;
        }
        for (const action of effects.scoreIntents)
          behaviorEffects.push(
            action.kind === 'signal' ? { signal: action.signal, depth: 1 } : action,
          );
        continue;
      }
      if (intent.kind === 'stage-field-scroll') {
        processedStageInputs++;
        if (behaviors?.textPlacementActive(intent.spriteId))
          behaviors.fields.observe(intent, entry.sequence);
        continue;
      }
      if (intent.kind === 'stage-activity') {
        if (intent.input === 'keyboard') behaviors?.recordKeyActivity(tick);
        continue;
      }
      if (
        (intent.kind !== 'stage-pointer' &&
          intent.kind !== 'stage-key' &&
          intent.kind !== 'stage-field') ||
        !behaviors
      )
        continue;
      processedStageInputs++;
      // A focus change released the old key reservations at admission. Match it
      // here even if an earlier script locked the new target before delivery.
      if (releaseFieldKeys) behaviors.clearHeldKeys();
      if (
        intent.kind !== 'stage-pointer' &&
        fieldModeRevision !== behaviors.fields.modeRevision(intent.spriteId)
      )
        continue;
      stageScore ??= this.score.snapshot();
      const effects =
        intent.kind === 'stage-pointer'
          ? behaviors.deliverPointer(intent, tick, stageScore, item.pointerTextRevision)
          : intent.kind === 'stage-field'
            ? behaviors.deliverField(intent, tick, stageScore, cutRevision)
            : behaviors.deliverKey(intent, tick, stageScore);
      if (pauseRelease && intent.kind === 'stage-pointer') behaviors.releasePointer();
      if (effects.fault) {
        this.keepAppliedInputs(journalStart, 0, tracksDowns, processedStageInputs);
        this.halt(effects.fault.message, effects.fault);
        return;
      }
      if (
        intent.kind === 'stage-pointer' &&
        intent.phase === 'up' &&
        effects.signals.some((effect) => 'kind' in effect && isScoreNavigation(effect))
      )
        item.navigatedOnRelease = true;
      behaviorEffects.push(...effects.signals);
    }

    const scoreTick = this.score.nextBoundaryTick();
    if (this.deferredQueueSignals.length + signals.length > limits.signalsPerBoundary) {
      this.keepAppliedInputs(journalStart, 0, tracksDowns, processedStageInputs);
      this.halt(`Studio exceeded ${limits.signalsPerBoundary} queue signals at tick ${tick}.`);
      return;
    }
    if (tick < this.scoreResumeTick) {
      this.deferredQueueSignals.push(...signals);
    } else {
      // Queue observations arrive in native event order. Accepted inputs keep their own order.
      const queueSignals = this.deferredQueueSignals.length
        ? this.deferredQueueSignals.splice(0).concat(signals)
        : signals;
      if (queueSignals.length || inputs.length || behaviorEffects.length || scoreTick === tick) {
        const { snapshot, processedIntents } = this.score.step(
          tick,
          [...queueSignals, ...inputs],
          behaviorEffects,
        );
        if (!snapshot.held && !snapshot.fault) this.behaviors?.timers.resumeScore(tick);
        if (snapshot.fault) {
          this.keepAppliedInputs(
            journalStart,
            Math.max(0, (processedIntents ?? 0) - queueSignals.length),
            tracksDowns,
            processedStageInputs,
          );
          this.halt(snapshot.fault.message, snapshot.fault.behavior);
          return;
        }
      }
    }
    // The captured Studio horizon also bounds an unfinished native drain.
    if (tick === this.horizonTick) this.finishPlayback();
  }

  private keepAppliedInputs(
    start: number,
    processedScoreInputs: number,
    tracksDowns: { keyboard: boolean; pointer: boolean },
    processedStageInputs = 0,
  ) {
    let scoreInputs = 0;
    let stageInputs = 0;
    const applied = this.inputs
      .slice(start)
      .filter(({ intent, flushed }) => {
        if (flushed) return true;
        if (
          intent.kind === 'stage-track' ||
          intent.kind === 'stage-panorama' ||
          intent.kind === 'stage-field-scroll'
        )
          return ++stageInputs <= processedStageInputs;
        if (intent.kind === 'stage-pointer')
          return (
            ++stageInputs <= processedStageInputs ||
            (tracksDowns.pointer && intent.phase === 'down')
          );
        if (intent.kind === 'stage-key')
          return (
            ++stageInputs <= processedStageInputs ||
            (tracksDowns.keyboard && intent.phase === 'down' && !intent.repeat)
          );
        if (intent.kind === 'stage-field')
          return (
            ++stageInputs <= processedStageInputs ||
            (tracksDowns.keyboard && (intent.action === 'insert' || intent.action === 'cut'))
          );
        if (
          intent.kind === 'explore-set' ||
          intent.kind === 'physics-command' ||
          intent.kind === 'stage-activity'
        )
          return true;
        scoreInputs++;
        return scoreInputs <= processedScoreInputs;
      })
      .map((input, index) => ({ ...input, sequence: start + index + 1 }));
    this.inputs.splice(start, this.inputs.length - start, ...applied);
  }

  private requireNoBehaviorFault() {
    if (this.behaviorFault) throw new StorageError(409, studioBehaviorFaultPauseMessage);
  }

  private halt(message: string, behaviorFault?: StudioBehaviorFault) {
    this.waitingStage.clear();
    this.releaseStageKeys();
    this.behaviors?.releasePointer();
    this.behaviorFault = behaviorFault;
    this.status = behaviorFault ? 'paused' : 'failed';
    this.message = message;
    this.pending = [];
    this.spriteMessages = [];
    this.deferredQueueSignals = [];
    this.score.clearPendingPlayback();
    this.physics?.releaseForces();
    this.pauseAfterExplore = undefined;
    this.pauseAfterTransport = undefined;
  }
}
