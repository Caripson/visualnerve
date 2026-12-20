import type { StudioWaitInput } from '../stage-wait-input';
import { getBehaviorLibrary } from '../../behaviors/document';
import type { StudioSpriteActivationInput } from '../../behaviors/language';
import { StorageError } from '../../model/errors';
import type { StudioExplainHost } from '../../presentation/runtime';
import {
  awaitStudioInputConfirmation,
  createStudioSimulationClient,
} from '../../simulation/studio-client';
import {
  blockedByStudioBehaviorFault,
  type StudioActivationIntent,
  type StudioControlCommand,
  type StudioReplayVerification,
  type StudioRunCapture,
  type StudioRunState,
  type StudioStageActivityIntent,
  type StudioStagePointerIntent,
  type StudioStageKeyIntent,
  type StudioStageFieldIntent,
  type StudioFieldScrollIntent,
  type StudioWorkerViewUpdate,
} from '../../simulation/protocol';
import PlayerWorker from '../../simulation/worker.ts?worker&inline';
import { verifyStudioReplayWithDeadline } from '../../simulation/studio-replay-request';
import { indexStudioSpriteActivations, studioStageButtonMarker } from '../behavior-references';
import { getStudioProject, validateStudioExploreValue } from '../document';
import { resolveStudioPhysicsScenario } from '../physics-definition';
import { sameStudioScoreStart } from '../score-runtime';
import { studioStageActivityMode } from '../stage-activity';
import {
  createStudioPlayerCapture,
  studioPlayerExposedControls,
  studioPlayerExposedScenarios,
  studioPlayerStepControls,
  type StudioPlayerContent,
} from './document';

export type PlayerRunSelection = { scenarioId?: string; start?: StudioRunCapture['start'] };
type PlayerControlScope = { explainStepId?: string; signal: AbortSignal };
type StudioClient = ReturnType<typeof createStudioSimulationClient>;
type Client = Pick<StudioClient, 'send' | 'dispose'> &
  Partial<
    Pick<
      StudioClient,
      | 'sendScore'
      | 'sendFinalize'
      | 'sendActivation'
      | 'sendExplainMarker'
      | 'sendExplore'
      | 'sendReset'
      | 'hasPendingReset'
      | 'verifyReplay'
    >
  >;
type OpenClient = (
  capture: StudioRunCapture,
  receive: (update: StudioWorkerViewUpdate) => void,
) => Client;
interface Run {
  client?: Client;
  capture: StudioRunCapture;
  lifetime: AbortController;
  resetRevision: number;
  workerError?: string;
  stopping?: Promise<void>;
}
interface RuntimeView {
  live?: StudioRunState;
  stopping?: boolean;
  initializing?: boolean;
  resetting?: boolean;
  error?: string;
  replaying?: boolean;
  lastReplay?: StudioReplayVerification;
  exploreRevision: number;
  approved: ReadonlySet<string>;
}

const openWorker: OpenClient = (capture, update) =>
  createStudioSimulationClient(capture, update, () => new PlayerWorker());
const reviewMessage = 'Review and allow the included Behavior sources before playing.';
const responseTimeoutMs = 10_000;
const ended = (state?: StudioRunState) =>
  state?.status === 'completed' || state?.status === 'failed';
const aborted = () => new DOMException('The presentation changed.', 'AbortError');

/** A detached run, with approval, controls and worker ownership scoped to one opened package. */
export class StudioPlayerRuntime {
  readonly sources;
  readonly project;
  readonly chartActivationIds: ReadonlySet<string>;
  readonly spriteActivationIds;
  readonly spriteActivationIndex;
  readonly viewerScenarios;
  readonly viewerPhysicsScenarios;
  private readonly controls;
  private readonly explainSteps;
  private view: RuntimeView = { approved: new Set(), exploreRevision: 0 };
  private readonly listeners = new Set<() => void>();
  private run?: Run;
  private replay?: AbortController;
  private resetRequest?: object;
  private interactions = new AbortController();
  private preferredPhysicsScenarioId?: string;
  private queue = Promise.resolve();
  private epoch = 0;

  constructor(
    private readonly content: StudioPlayerContent,
    private readonly open = openWorker,
  ) {
    const project = getStudioProject(content.graph);
    if (!project) throw new Error('This package has no supported Studio project.');
    this.project = project;
    this.viewerScenarios = studioPlayerExposedScenarios(content);
    this.preferredPhysicsScenarioId = content.options.physicsScenarioId;
    const exposedPhysics = content.exposedPhysicsScenarioIds;
    this.viewerPhysicsScenarios = (project.physicsScenarios ?? []).filter(
      ({ id }) => exposedPhysics === undefined || exposedPhysics.includes(id),
    );
    // Keep the text the audience reviews separate from the graph used to build captures.
    this.sources = Object.freeze(
      getBehaviorLibrary(content.graph).definitions.map((source) => Object.freeze({ ...source })),
    );
    this.chartActivationIds = new Set(project.chartBindings?.map(({ nodeId }) => nodeId));
    this.spriteActivationIndex = indexStudioSpriteActivations(project, this.sources);
    this.spriteActivationIds = new Set(this.spriteActivationIndex.bySprite.keys());
    this.controls = studioPlayerExposedControls(project.exploreControls, content.exposedControlIds);
    this.explainSteps = new Map(project.explainSteps?.map((step) => [step.id, step]));
  }

  controlsForStep(explainStepId?: string) {
    const step = explainStepId === undefined ? undefined : this.explainSteps.get(explainStepId);
    return explainStepId !== undefined && !step
      ? []
      : studioPlayerStepControls(this.controls, step);
  }

  getState = () => this.view;
  currentModel = () => this.run?.capture.model ?? this.content.graph.simulation;
  currentScenario = () => this.run?.capture.options.scenarioId;
  currentPhysicsScenario = () =>
    resolveStudioPhysicsScenario(
      this.project.physicsScenarios,
      this.run ? this.run.capture.physicsScenarioId : this.preferredPhysicsScenarioId,
    );
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private publish(changes: Partial<RuntimeView>) {
    this.view = { ...this.view, ...changes };
    for (const listener of this.listeners) listener();
  }

  approve(id: string, version: number, reviewedText: string) {
    const definition = this.sources.find((source) => source.id === id);
    if (!definition || definition.version !== version || definition.source !== reviewedText)
      throw new Error('Open the exact included source before allowing it.');
    this.publish({ approved: new Set([...this.view.approved, id]), error: undefined });
  }

  private requireReviewedSources() {
    const included = getBehaviorLibrary(this.content.graph).definitions;
    if (
      included.length !== this.sources.length ||
      this.sources.some(({ id, version, source }, index) => {
        const current = included[index];
        return (
          !this.view.approved.has(id) ||
          current.id !== id ||
          current.version !== version ||
          current.source !== source
        );
      })
    )
      throw new Error(reviewMessage);
  }

  private stopRun(discardDraft = false) {
    const current = this.run;
    this.run = undefined;
    current?.lifetime.abort(aborted());
    current?.client?.dispose();
    this.publish({
      live: undefined,
      stopping: false,
      initializing: false,
      resetting: this.resetPending,
      error: undefined,
      replaying: false,
      lastReplay: undefined,
      ...(discardDraft && current ? { exploreRevision: this.view.exploreRevision + 1 } : {}),
    });
  }

  /** Only a deliberate Stop can run exit handlers. Package disposal must stay inert. */
  async stop() {
    const run = this.run;
    if (run?.stopping) return run.stopping;
    const finish = run?.client?.sendFinalize;
    const { live } = this.view;
    if (
      !run ||
      !finish ||
      run.workerError ||
      live?.behaviorFault ||
      ended(live) ||
      this.resetPending
    ) {
      this.clear();
      return;
    }
    this.cancelReplay();
    run.stopping = this.enqueue(
      async () => {
        if (this.run !== run) throw aborted();
        await this.confirmInput(run.lifetime.signal, 'Player Stop could not be confirmed.', finish);
        if (this.run === run) this.clear();
      },
      undefined,
      true,
    );
    this.publish({ stopping: true });
    try {
      await run.stopping;
    } finally {
      run.stopping = undefined;
      if (this.run === run) this.publish({ stopping: false });
    }
  }

  /** Discard a run when switching modes or packages. No commands outlive this scope. */
  clear = () => {
    ++this.epoch;
    this.resetRequest = undefined;
    this.interruptInteractions();
    this.queue = Promise.resolve();
    this.stopRun(true);
  };

  selectPhysicsScenario(id?: string) {
    if (
      this.resetPending ||
      this.view.live?.behaviorFault ||
      id === this.preferredPhysicsScenarioId
    )
      return;
    resolveStudioPhysicsScenario(this.viewerPhysicsScenarios, id);
    this.preferredPhysicsScenarioId = id;
    this.clear();
  }

  private interactionSignal(signal?: AbortSignal) {
    const active = this.interactions.signal;
    return signal ? AbortSignal.any([active, signal]) : active;
  }

  private interruptInteractions() {
    const previous = this.interactions;
    this.interactions = new AbortController();
    previous.abort(aborted());
  }

  private get resetPending() {
    return (
      this.resetRequest !== undefined ||
      (!this.run?.workerError && this.run?.client?.hasPendingReset?.() === true)
    );
  }

  private async withReset<T>(work: () => Promise<T>) {
    if (this.resetPending) throw aborted();
    const request = {};
    this.resetRequest = request;
    this.interruptInteractions();
    this.publish({ resetting: true, lastReplay: undefined });
    try {
      return await work();
    } finally {
      if (this.resetRequest === request) {
        this.resetRequest = undefined;
        // A timeout ends the caller's wait. The client can still publish the new revision.
        this.publish({ resetting: this.resetPending });
      }
    }
  }

  private enqueue<T>(work: () => T | Promise<T>, signal?: AbortSignal, reset = false) {
    if (this.resetPending) return Promise.reject(aborted());
    const epoch = this.epoch;
    const submit = () => {
      const result = this.queue.then(async () => {
        signal?.throwIfAborted();
        if (epoch !== this.epoch) throw aborted();
        if (this.view.error) this.publish({ error: undefined });
        try {
          return await work();
        } catch (issue) {
          if (
            epoch === this.epoch &&
            !signal?.aborted &&
            !(issue instanceof DOMException && issue.name === 'AbortError')
          )
            this.publish({
              error: issue instanceof Error ? issue.message : String(issue),
              initializing: false,
            });
          throw issue;
        }
      });
      this.queue = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
    };
    return reset ? this.withReset(submit) : submit();
  }

  private startFreePlay(selection?: PlayerRunSelection, signal?: AbortSignal) {
    const scenarioId = selection?.scenarioId;
    if (scenarioId !== undefined && !this.viewerScenarios.some(({ id }) => id === scenarioId))
      throw new Error('Choose a model scenario available in Free play.');
    return this.start(selection, undefined, signal);
  }

  private start(
    selection?: PlayerRunSelection,
    physicsScenarioOverride?: string | null,
    signal?: AbortSignal,
  ): Run {
    if (this.view.live?.behaviorFault) throw new Error(this.view.live.behaviorFault.message);
    this.requireReviewedSources();
    const capture = createStudioPlayerCapture(this.content, crypto.randomUUID(), {
      ...selection,
      physicsScenarioId:
        physicsScenarioOverride === undefined
          ? this.preferredPhysicsScenarioId
          : (physicsScenarioOverride ?? undefined),
    });
    this.stopRun();
    const run: Run = { capture, lifetime: new AbortController(), resetRevision: 0 };
    this.run = run;
    this.publish({ initializing: true });
    try {
      run.client = this.open(capture, (update) => {
        if (this.run !== run) return;
        if (
          update.kind === 'studio-state' &&
          (update.resetRevision < run.resetRevision || run.client?.hasPendingReset?.())
        )
          return;
        run.workerError = update.kind === 'error' ? update.message : undefined;
        if (update.kind === 'error')
          this.publish({
            error: update.message,
            initializing: false,
            resetting: this.resetPending,
          });
        else {
          const confirmedReset = update.resetRevision > run.resetRevision;
          run.resetRevision = update.resetRevision;
          const captureReady =
            !this.view.live &&
            !signal?.aborted &&
            update.state.status !== 'failed' &&
            !update.state.behaviorFault;
          this.publish({
            live: update.state,
            initializing: false,
            resetting: this.resetPending,
            error: update.state.message || undefined,
            ...(captureReady || confirmedReset
              ? { exploreRevision: this.view.exploreRevision + 1 }
              : {}),
          });
        }
      });
    } catch (issue) {
      this.stopRun();
      throw issue;
    }
    return run;
  }

  private wait(
    run: Run,
    ready: (state: StudioRunState) => boolean,
    signal?: AbortSignal,
    afterResetRevision?: number,
  ) {
    return new Promise<void>((resolve, reject) => {
      const finish = (error?: unknown) => {
        clearTimeout(timeout);
        off();
        signal?.removeEventListener('abort', onAbort);
        if (error === undefined) resolve();
        else reject(error);
      };
      const onAbort = () => finish(signal?.reason ?? aborted());
      const inspect = () => {
        const { live } = this.view;
        if (this.run !== run) finish(aborted());
        else if (run.workerError) finish(new Error(run.workerError));
        else if (afterResetRevision !== undefined && run.resetRevision <= afterResetRevision)
          return;
        else if (live?.behaviorFault) finish(new Error(live.behaviorFault.message));
        else if (live?.status === 'failed')
          finish(new Error(live.message || 'The presentation run failed.'));
        else if (live && ready(live)) finish();
        else if (ended(live))
          finish(new Error('The run ended before reaching the requested state.'));
      };
      const timeout = setTimeout(
        () => finish(new Error('The presentation worker did not respond.')),
        responseTimeoutMs,
      );
      const off = this.subscribe(inspect);
      signal?.addEventListener('abort', onAbort, { once: true });
      if (signal?.aborted) onAbort();
      else inspect();
    });
  }

  private send(run: Run, message: StudioControlCommand) {
    if (this.run !== run || !run.client) throw aborted();
    if (blockedByStudioBehaviorFault(message.kind) && this.view.live?.behaviorFault)
      throw new Error(this.view.live.behaviorFault.message);
    if (this.view.error || this.view.lastReplay)
      this.publish({ error: undefined, lastReplay: undefined });
    run.client.send(message);
  }

  private async waitForInitialState(run: Run, signal?: AbortSignal) {
    try {
      await this.wait(run, () => true, signal);
    } catch (issue) {
      if (this.run === run && !this.view.live && !signal?.aborted) this.stopRun();
      throw issue;
    }
  }

  private confirmInput<T>(
    signal: AbortSignal,
    timeoutMessage: string,
    send: (confirmation: AbortSignal) => Promise<T>,
  ) {
    signal.throwIfAborted();
    if (this.view.lastReplay) this.publish({ lastReplay: undefined });
    return awaitStudioInputConfirmation(signal, timeoutMessage, send);
  }

  private async setPaused(run: Run, paused: boolean, signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (ended(this.view.live)) return;
    this.send(run, { kind: paused ? 'studio-pause' : 'studio-play' });
    await this.wait(
      run,
      (state) => state.status === (paused ? 'paused' : 'running') || ended(state),
      signal,
    );
  }

  play(selection?: PlayerRunSelection) {
    return this.enqueue(async () => {
      const run =
        this.run && !ended(this.view.live) && !this.run.workerError
          ? this.run
          : this.startFreePlay(selection);
      await this.waitForInitialState(run);
      await this.setPaused(run, false);
    });
  }

  private queuePause(paused: boolean, signal?: AbortSignal, replayCompleted = false) {
    if (this.resetPending) return Promise.reject(aborted());
    const shouldReplay = () => !paused && replayCompleted && this.view.live?.status === 'completed';
    const restarting = !signal?.aborted && shouldReplay();
    if (paused && !signal?.aborted) this.interruptInteractions();
    const apply = async () => {
      const run = this.run;
      if (!run) return;
      if (!shouldReplay()) return this.setPaused(run, paused, signal);
      const replay = async () => {
        await this.resetRun(run, signal);
        await this.setPaused(run, false, signal);
      };
      return restarting ? replay() : this.withReset(replay);
    };
    return this.enqueue(apply, signal, restarting);
  }

  pause() {
    return this.queuePause(true);
  }

  private async resetRun(run: Run, signal?: AbortSignal) {
    const scope = signal ? AbortSignal.any([signal, run.lifetime.signal]) : run.lifetime.signal;
    scope.throwIfAborted();
    const sendReset = run.client?.sendReset;
    if (sendReset) {
      await this.confirmInput(
        scope,
        'Player Reset could not be confirmed. It may have taken effect.',
        sendReset,
      );
    } else {
      const beforeReset = run.resetRevision;
      this.send(run, { kind: 'studio-reset' });
      await this.wait(
        run,
        (state) => state.status === 'paused' && !state.score.started,
        scope,
        beforeReset,
      );
    }
    scope.throwIfAborted();
    if (this.run !== run) throw aborted();
  }

  reset() {
    return this.enqueue(
      async () => {
        const run = this.run;
        if (run) await this.resetRun(run);
      },
      undefined,
      true,
    );
  }

  verifyReplay() {
    const run = this.run;
    const signal = run?.lifetime.signal;
    return this.enqueue(async () => {
      if (this.run !== run) throw aborted();
      this.requireReviewedSources();
      const { live } = this.view;
      if (live?.status === 'running') throw new Error('Pause the run before verifying replay.');
      if (!live?.score.started || live.status === 'failed' || run?.workerError)
        throw new Error('Verify replay after the current run starts successfully.');
      const verify = run?.client?.verifyReplay;
      if (!run || !verify) throw new Error('Replay verification is unavailable.');
      const replay = new AbortController();
      this.replay = replay;
      const verificationSignal = AbortSignal.any([run.lifetime.signal, replay.signal]);
      this.publish({ replaying: true, lastReplay: undefined });
      try {
        const verification = await verifyStudioReplayWithDeadline(verify, verificationSignal);
        if (this.run !== run) throw aborted();
        this.publish({ replaying: false, lastReplay: verification });
        return verification;
      } finally {
        if (this.replay === replay) this.replay = undefined;
        if (this.run === run && this.view.replaying) this.publish({ replaying: false });
      }
    }, signal);
  }

  cancelReplay() {
    this.replay?.abort(new DOMException('Replay verification was cancelled.', 'AbortError'));
  }

  setControl(
    id: string,
    value: boolean | number,
    selection?: PlayerRunSelection,
    scope?: PlayerControlScope,
  ) {
    const requestSignal = this.interactionSignal(scope?.signal);
    return this.enqueue(async () => {
      const control = this.controlsForStep(scope?.explainStepId).find((item) => item.id === id);
      if (!control) throw new Error('This control is not exposed by the presentation.');
      validateStudioExploreValue(control, value);
      const run = this.run ?? this.startFreePlay(selection, requestSignal);
      const signal = AbortSignal.any([requestSignal, run.lifetime.signal]);
      await this.waitForInitialState(run, signal);
      signal.throwIfAborted();
      const intent = { kind: 'explore-set', controlId: id, value } as const;
      const client = run.client;
      if (client?.sendExplore) {
        await this.confirmInput(
          signal,
          'The Explore change could not be confirmed. It may have been applied.',
          (confirmation) => client.sendExplore!(intent, confirmation),
        );
      } else {
        this.send(run, { kind: 'studio-input', intent });
      }
    }, requestSignal);
  }

  activateSprite(
    spriteId: string,
    input: Exclude<StudioSpriteActivationInput, 'api'>,
    selection?: PlayerRunSelection,
    signal?: AbortSignal,
  ) {
    const requestSignal = this.interactionSignal(signal);
    return this.enqueue(async () => {
      if (
        !this.spriteActivationIds.has(spriteId) &&
        !studioStageButtonMarker(this.project, spriteId)
      )
        throw new Error('Choose a saved Stage activation.');
      await this.activate({ kind: 'sprite-activate', spriteId, input }, selection, requestSignal);
    }, requestSignal);
  }

  activateChart(nodeId: string, selection?: PlayerRunSelection, signal?: AbortSignal) {
    const requestSignal = this.interactionSignal(signal);
    return this.enqueue(async () => {
      if (!this.chartActivationIds.has(nodeId))
        throw new Error('Choose a Chart node with a saved activation.');
      await this.activate({ kind: 'chart-activate', nodeId }, selection, requestSignal);
    }, requestSignal);
  }

  async respondToWait(intent: StudioWaitInput, revision: number) {
    const run = this.run;
    const { live, exploreRevision, resetting, replaying } = this.view;
    if (
      !run ||
      run.workerError ||
      run.stopping ||
      this.resetPending ||
      resetting ||
      replaying ||
      revision !== exploreRevision ||
      live?.status !== 'running' ||
      live.preview ||
      live.behaviorFault ||
      live.score.inputWait?.arrivalOrdinal !== intent.arrivalOrdinal
    )
      return;
    const client = run.client;
    if (!client?.sendScore) {
      this.send(run, { kind: 'studio-input', intent });
      return;
    }
    const signal = this.interactionSignal(run.lifetime.signal);
    try {
      await this.confirmInput(
        signal,
        'The Score input could not be confirmed. It may have been accepted.',
        (confirmation) => client.sendScore!(intent, confirmation),
      );
    } catch (issue) {
      if (signal.aborted || (issue instanceof StorageError && issue.status === 409)) return;
      throw issue;
    }
  }

  /** An observation belongs only to the current running presentation. It must
   * never start playback or block the queue for a deliberate viewer action. */
  async stageActivity(
    intent:
      | StudioStageActivityIntent
      | import('../media-tracks').StudioTrackIntent
      | import('../panorama').StudioPanoramaIntent
      | StudioStagePointerIntent
      | StudioStageKeyIntent
      | StudioFieldScrollIntent
      | StudioStageFieldIntent,
  ) {
    const run = this.run;
    const live = this.view.live;
    const mode = studioStageActivityMode(live);
    const targets = live?.behaviors?.pointerTargets;
    const keyTargets = live?.behaviors?.keyTargets;
    if (
      !run ||
      run.workerError ||
      run.stopping ||
      this.resetPending ||
      (intent.kind === 'stage-activity'
        ? mode !== 'both' && mode !== intent.input
        : live?.status !== 'running' ||
          live.preview ||
          live.behaviorFault ||
          (intent.kind === 'stage-field' || intent.kind === 'stage-field-scroll'
            ? !live.behaviors?.fields?.values.some((field) => field.spriteId === intent.spriteId)
            : intent.kind === 'stage-key'
              ? // A new frame may hide the target between the press and its release.
                // Let the worker check repeats and releases against its pending inputs.
                intent.phase === 'down' && !intent.repeat && !keyTargets?.includes(intent.spriteId)
              : intent.kind === 'stage-track'
                ? false
                : intent.kind === 'stage-panorama'
                  ? !live.behaviors?.panoramas?.some(({ spriteId }) => spriteId === intent.spriteId)
                  : (!targets?.includes('') && !targets?.includes(intent.spriteId)) ||
                    live.behaviors?.pointerPhases?.includes(intent.phase) === false))
    )
      return;
    const signal = this.interactionSignal(run.lifetime.signal);
    try {
      await this.sendActivation(run, intent, signal);
    } catch (issue) {
      // The timer may have expired or a pause may have won the race to the Worker.
      if (signal.aborted || (issue instanceof StorageError && issue.status === 409)) return;
      throw issue;
    }
  }

  private async activate(
    intent: Exclude<
      StudioActivationIntent,
      | StudioStageActivityIntent
      | import('../media-tracks').StudioTrackIntent
      | import('../panorama').StudioPanoramaIntent
      | StudioStagePointerIntent
      | StudioStageKeyIntent
      | StudioFieldScrollIntent
      | StudioStageFieldIntent
    >,
    selection: PlayerRunSelection | undefined,
    requestSignal: AbortSignal,
  ) {
    const run = this.run ?? this.startFreePlay(selection, requestSignal);
    const signal = AbortSignal.any([requestSignal, run.lifetime.signal]);
    await this.waitForInitialState(run, signal);
    signal.throwIfAborted();
    if (this.run !== run) throw aborted();
    const { live } = this.view;
    if (live?.behaviorFault) throw new Error(live.behaviorFault.message);
    if (ended(live)) throw new Error('Reset the presentation before activating an object.');
    if (live?.preview) throw new Error('Return to live Score to use interactions.');
    await this.sendActivation(run, intent, signal);
    if (this.view.live?.status !== 'running') await this.setPaused(run, false, signal);
  }

  private async sendActivation(run: Run, intent: StudioActivationIntent, signal: AbortSignal) {
    const client = run.client;
    if (client?.sendActivation) {
      await this.confirmInput(
        signal,
        'The activation could not be confirmed. It may have been accepted.',
        (confirmation) => client.sendActivation!(intent, confirmation),
      );
    } else {
      this.send(run, { kind: 'studio-input', intent });
    }
  }

  private usesOpeningCapture({ capture }: Run) {
    const { options } = this.content;
    return (
      capture.options.scenarioId === options.scenarioId &&
      capture.physicsScenarioId === this.preferredPhysicsScenarioId &&
      sameStudioScoreStart(capture.start, options.start)
    );
  }

  readonly explainHost: StudioExplainHost = {
    hasCompletedRun: () => this.view.live?.status === 'completed',
    enterStep: (step, signal, reason) => {
      if (signal.aborted) return Promise.reject(signal.reason);
      if (this.resetPending) return Promise.reject(aborted());
      const restarting = reason === 'restart';
      if (!restarting) this.interruptInteractions();
      const enter = async () => {
        if (this.view.live?.behaviorFault) throw new Error(this.view.live.behaviorFault.message);
        const current = this.run;
        const action = step.score;
        if (!action) {
          const hasControls = this.controlsForStep(step.id).length > 0;
          if (restarting && !hasControls) {
            if (current) this.stopRun(true);
            return;
          }
          const reusable = current && (!restarting || this.usesOpeningCapture(current));
          if (!reusable && !hasControls) return;
          const run = reusable ? current : this.start(undefined, undefined, signal);
          try {
            if (!reusable) await this.waitForInitialState(run, signal);
            else if (restarting) await this.resetRun(run, signal);
            signal.throwIfAborted();
            const status = this.view.live?.status;
            if (step.pauseForExperiment && status === 'running')
              await this.setPaused(run, true, signal);
            else if (!step.pauseForExperiment && hasControls && status === 'paused')
              await this.setPaused(run, false, signal);
          } catch (issue) {
            if (!reusable && signal.aborted && this.run === run) this.stopRun();
            throw issue;
          }
          return;
        }
        if (current && action.mode === 'continue' && reason !== 'restart') {
          if (ended(this.view.live))
            throw new Error('The run ended. Reset it or choose a step that starts a new run.');
          const after = this.view.live?.inputs.at(-1)?.sequence ?? 0;
          const resetRevision = current.resetRevision;
          const sendMarker = current.client?.sendExplainMarker;
          let admission: Awaited<ReturnType<StudioClient['sendExplainMarker']>> | undefined;
          if (sendMarker) {
            const scope = AbortSignal.any([signal, current.lifetime.signal]);
            admission = await this.confirmInput(
              scope,
              'The Explain marker could not be confirmed.',
              (confirmation) => sendMarker(action.markerId, step.pauseForExperiment, confirmation),
            );
          } else {
            this.send(current, {
              kind: 'studio-explain-marker',
              markerId: action.markerId,
              pause: step.pauseForExperiment,
            });
          }
          await this.wait(
            current,
            (state) =>
              resetRevision === current.resetRevision &&
              (!step.pauseForExperiment || state.status === 'paused') &&
              state.inputs.some(
                (input) =>
                  input.sequence > after &&
                  (admission === undefined ||
                    input.explainMarkerOrdinal === admission.explainMarkerOrdinal) &&
                  input.intent.kind === 'goto' &&
                  input.intent.markerId === action.markerId,
              ),
            signal,
          );
          return;
        }
        const run = this.start(
          {
            ...(action.mode === 'reset' ? { scenarioId: action.scenarioId } : {}),
            start: { markerId: action.markerId },
          },
          action.mode === 'reset' ? action.physicsScenarioId : undefined,
          signal,
        );
        await this.waitForInitialState(run, signal);
        signal.throwIfAborted();
        this.send(run, { kind: 'studio-explain-marker', pause: step.pauseForExperiment });
        await this.wait(
          run,
          (state) => state.score.started && (!step.pauseForExperiment || state.status === 'paused'),
          signal,
        );
      };
      return this.enqueue(enter, signal, restarting);
    },
    setPaused: (_step, paused, signal) => this.queuePause(paused, signal, true),
  };
}
