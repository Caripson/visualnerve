/// <reference lib="webworker" />
declare const __VISUAL_NERVE_PLAYER_RUNTIME__: boolean;
import { StorageError } from '../model/errors';
import { SimulationEngine } from './engine';
import { studioScoreFrameTicks, studioScoreTicksPerSecond } from '../studio/score-runtime';
import {
  blockedByStudioBehaviorFault,
  studioMonitorRates,
  type StudioMonitorRate,
  studioPreviewScoreInputMessage,
  studioTerminalPlayMessage,
  type WorkerCommand,
  type WorkerUpdate,
  type StudioInputResult,
  type StudioWorkerCommand,
  type StudioRunState,
  type StudioRuntimeIntent,
  type StudioWorkerUpdate,
  type SimulationSpeed,
  type ExecutionOptions,
} from './protocol';
import { captureStudioClock, type StudioClock } from '../studio/clock';
import { StudioWorkerRun } from './studio-worker';
import { isStudioPointerSample } from './studio-input-limits';
import { StudioReplayHistory } from './studio-replay';
import { StudioScriptDebugger } from './studio-debugger';
import type { StudioPhysicsRuntime } from '../studio/physics-runtime';
import type { SimulationModel } from './types';

// Execution lives here, independently of the canvas, React, and requestAnimationFrame.
const scope = self as unknown as DedicatedWorkerGlobalScope;
let engine: SimulationEngine | undefined;
let studio: StudioWorkerRun | undefined;
let model: SimulationModel;
let options: ExecutionOptions;
let speed: SimulationSpeed = 1;
let paused = false;
let stopped = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let lastPublish = 0;
let target = 0;
let studioTarget = 0;
let studioMonitorRate: StudioMonitorRate = 1;
let studioCatchup = false;
let studioResetRevision = 0;
let studioProjectionRequests: Partial<
  Record<'pause' | 'preview', Extract<StudioWorkerCommand, { kind: 'studio-projection-command' }>>
> = {};
const studioFrameIntervalMs = (1000 * studioScoreFrameTicks) / studioScoreTicksPerSecond;
const studioMaxWakeGapMs = 100;
const replayProgressIntervalMs = 500;
let studioPacing:
  | { anchorAt: number; anchorTick: number; lastWakeAt: number; deadlineAt: number }
  | undefined;
let studioHistory = new StudioReplayHistory();
let scriptDebugger = new StudioScriptDebugger();
let committedState: StudioRunState | undefined;
let debugTimer: ReturnType<typeof setTimeout> | undefined;
let activeReplay:
  | {
      requestId: string;
      replay: ReturnType<StudioReplayHistory['prepare']>;
      timer: ReturnType<typeof setTimeout>;
    }
  | undefined;
let loadingStudio: Promise<boolean> | undefined;
const post = (update: WorkerUpdate | StudioWorkerUpdate) => scope.postMessage(update);
const studioInputResults = {
  'studio-play-command': 'studio-play-result',
  'studio-finalize-command': 'studio-finalize-result',
  'studio-projection-command': 'studio-projection-result',
  'studio-physics-command': 'studio-physics-result',
  'studio-activation-command': 'studio-activation-result',
  'studio-explain-command': 'studio-explain-result',
  'studio-explore-command': 'studio-explore-result',
  'studio-score-command': 'studio-score-result',
} as const;
function publish(
  final = false,
  reserveClose?: Extract<WorkerUpdate, { kind: 'state' }>['reserveClose'],
) {
  if (!engine) return;
  const state = engine.state();
  if (stopped) state.status = 'stopped';
  else if (
    paused &&
    state.status !== 'completed' &&
    state.status !== 'failed' &&
    state.status !== 'stopped'
  )
    state.status = 'paused';
  else if (state.status === 'ready') state.status = 'running';
  post({
    kind: 'state',
    state,
    ...(final ? { result: { ...engine.result(), status: state.status } } : {}),
    ...(reserveClose ? { reserveClose } : {}),
  });
  lastPublish = performance.now();
}
function tick() {
  timer = undefined;
  if (studio) {
    tickStudio(studio);
    return;
  }
  if (!engine || paused || stopped) return;
  try {
    // Wall time controls pacing only. DES timestamps and ordering are never derived from it.
    target = speed === 'max' ? options.durationSeconds : target + 0.025 * speed;
    const reached = engine.advance(Math.min(target, options.durationSeconds), 5000);
    const status = engine.getStatus();
    const final = status === 'completed' || status === 'failed';
    if (final || performance.now() - lastPublish >= 50) publish(final);
    if (!final) timer = setTimeout(tick, speed === 'max' || !reached ? 0 : 25);
  } catch (error) {
    stopped = true;
    post({ kind: 'error', message: (error as Error).message });
  }
}

function publishStudio(run: StudioWorkerRun, periodic = false, openingClock?: StudioClock) {
  if (!run.canPublish) return;
  const state = run.state();
  committedState = scriptDebugger.enabled ? state : undefined;
  const pauseReady = studioProjectionRequests.pause !== undefined && state.status !== 'running';
  const control = studioProjectionRequests.preview?.control;
  const previewReady =
    control?.kind === 'studio-leave-preview'
      ? !state.preview
      : control?.kind === 'studio-preview' &&
        state.status !== 'running' &&
        state.preview?.position.sceneId === control.position.sceneId &&
        state.preview.position.frame === control.position.frame;
  post({
    kind: 'studio-state',
    state,
    resetRevision: studioResetRevision,
    ...(openingClock && { openingClock }),
    ...(periodic && !pauseReady && !previewReady ? { periodic: true } : {}),
  });
  if (pauseReady) settleStudioProjection('pause');
  if (previewReady) settleStudioProjection('preview');
  lastPublish = performance.now();
}

function settleStudioProjection(slot: 'pause' | 'preview', message?: string) {
  const pending = studioProjectionRequests[slot];
  if (!pending) return;
  delete studioProjectionRequests[slot];
  post({
    kind: 'studio-projection-result',
    requestId: pending.requestId,
    ...(message ? { error: { status: 409, message } } : {}),
  });
}

function startStudioPacing(run: StudioWorkerRun, pausedTarget?: number) {
  const now = performance.now();
  studioTarget = pausedTarget ?? run.tick;
  studioCatchup = pausedTarget !== undefined;
  studioPacing = { anchorAt: now, anchorTick: studioTarget, lastWakeAt: now, deadlineAt: now };
}

function studioClockTick(pacing: NonNullable<typeof studioPacing>, now: number, speed: number) {
  // A late wake may advance several boundaries. A suspended tab never creates unbounded debt.
  pacing.anchorAt += Math.max(0, now - pacing.lastWakeAt - studioMaxWakeGapMs);
  pacing.lastWakeAt = now;
  const elapsedTicks =
    ((now - pacing.anchorAt) * studioScoreTicksPerSecond * speed * studioMonitorRate) / 1000;
  return pacing.anchorTick + elapsedTicks;
}

// The last coherent Stage remains visible while the debugger inspects a script in flight.
// A partial boundary must never be treated as a public playback or replay checkpoint.
function publishDebugPause() {
  const debugPause = scriptDebugger.pause;
  if (!debugPause || !committedState) throw new Error('No committed Studio state for this stop.');
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
  studioPacing = undefined;
  post({
    kind: 'studio-state',
    state: { ...committedState, status: 'paused' },
    resetRevision: studioResetRevision,
    debugPause,
  });
  settleStudioProjection('pause');
  settleStudioProjection('preview', 'A breakpoint interrupted the Score preview.');
}

function clearDebugRun() {
  if (debugTimer !== undefined) clearTimeout(debugTimer);
  debugTimer = undefined;
  scriptDebugger.reset();
  committedState = undefined;
}

function resumeDebugRun(command: Extract<StudioWorkerCommand, { kind: 'studio-debug-control' }>) {
  const original = studio;
  if (!original) return;
  const advance = scriptDebugger.resume(original, studioHistory, command.pauseId, command.action);
  if (!advance) return;
  const restore = () => {
    debugTimer = undefined;
    try {
      // Yield regularly so a reset can interrupt a long reconstruction.
      const deadline = performance.now() + 8;
      let restored: StudioWorkerRun | undefined;
      // Also bound the number of slices when a browser coarsens the clock.
      for (let slices = 0; slices < 64; slices++) {
        restored = advance();
        if (restored || performance.now() >= deadline) break;
      }
      if (!restored) {
        debugTimer = setTimeout(restore, 0);
        return;
      }
      original.dispose();
      studio = restored;
      if (scriptDebugger.pause) {
        publishDebugPause();
        return;
      }
      if (restored.running)
        startStudioPacing(
          restored,
          restored.pausedInputTarget ?? restored.replayCheckpoint().boundary?.tick,
        );
      publishStudio(restored);
      if (restored.running && timer === undefined) timer = setTimeout(tick, 0);
    } catch (error) {
      clearDebugRun();
      studio?.dispose();
      studio = undefined;
      post({
        kind: 'error',
        message: error instanceof Error ? error.message : 'Studio could not resume this script.',
      });
    }
  };
  restore();
}

function admitStudioInput(run: StudioWorkerRun, intent: StudioRuntimeIntent) {
  const apply = (live: StudioWorkerRun) =>
    studioHistory.apply(live, { kind: 'studio-input', intent });
  // Paused Score and Explore controls can execute a whole boundary synchronously.
  if (
    !scriptDebugger.enabled ||
    !committedState ||
    (run.running && run.pausedInputTarget === undefined)
  )
    return apply(run);
  const admitted = scriptDebugger.run(run, studioHistory, apply);
  if (admitted !== undefined) return admitted;
  if (run.pausedInputTarget === undefined)
    throw new Error('Missing Studio input tick at a breakpoint.');
  return run.pausedInputTarget;
}

function tickStudio(run: StudioWorkerRun) {
  if (!run.running) return;
  try {
    const pacing = studioPacing;
    if (!studioCatchup) {
      if (speed === 'max') studioTarget = run.horizonTick;
      else if (pacing) {
        studioTarget = Math.min(
          run.horizonTick,
          Math.floor(studioClockTick(pacing, performance.now(), speed)),
        );
      }
    }
    const target = studioTarget;
    const reached =
      scriptDebugger.enabled && committedState
        ? scriptDebugger.run(run, studioHistory, (live) => live.advance(target))
        : run.advance(target);
    if (reached === undefined) {
      publishDebugPause();
      return;
    }
    studioCatchup = !reached;
    if (!run.running || (speed === 'max' ? performance.now() - lastPublish >= 50 : reached))
      publishStudio(run, run.running);
    if (!run.running) return;
    if (speed === 'max' || !reached || !pacing) {
      timer = setTimeout(tick, 0);
    } else {
      const now = performance.now();
      // Keep cadence relative to the deadline so timer delays and projection cost do not accumulate.
      const missed = Math.floor(Math.max(0, now - pacing.deadlineAt) / studioFrameIntervalMs);
      pacing.deadlineAt += (missed + 1) * studioFrameIntervalMs;
      timer = setTimeout(tick, Math.max(1, Math.ceil(pacing.deadlineAt - now)));
    }
  } catch (error) {
    run.dispose();
    studio = undefined;
    studioProjectionRequests = {};
    post({ kind: 'error', message: (error as Error).message });
  }
}

function isStudioCommand(
  command: WorkerCommand | StudioWorkerCommand,
): command is StudioWorkerCommand {
  return command.kind.startsWith('studio-');
}

function rejectReplay(requestId: string, message: string, status = 409) {
  post({ kind: 'studio-replay-result', requestId, error: { status, message } });
}

function cancelReplay(message: string) {
  const active = activeReplay;
  if (!active) return;
  activeReplay = undefined;
  clearTimeout(active.timer);
  active.replay.candidate.dispose();
  rejectReplay(active.requestId, message);
}

function verifyStudioReplay(requestId: string, reportProgress?: true) {
  if (!studio) return rejectReplay(requestId, 'Start a Studio run first.');
  if (activeReplay) return rejectReplay(requestId, 'Studio is already verifying replay.');
  const original = studio;
  let replay: ReturnType<StudioReplayHistory['prepare']>;
  try {
    replay = studioHistory.prepare(original);
  } catch (error) {
    return rejectReplay(
      requestId,
      (error as Error).message,
      error instanceof StorageError ? error.status : 500,
    );
  }
  let nextProgressAt = 0;
  const advance = () => {
    if (activeReplay?.replay !== replay) return;
    try {
      if (!replay.advance()) {
        activeReplay.timer = setTimeout(advance, 0);
        if (reportProgress) {
          const now = performance.now();
          if (now >= nextProgressAt) {
            nextProgressAt = now + replayProgressIntervalMs;
            post({ kind: 'studio-replay-progress', requestId });
          }
        }
        return;
      }
    } catch (error) {
      activeReplay = undefined;
      replay.candidate.dispose();
      rejectReplay(
        requestId,
        error instanceof StorageError
          ? error.message
          : 'Replay could not reproduce the captured Studio state.',
      );
      return;
    }
    activeReplay = undefined;
    original.dispose();
    studio = replay.candidate;
    studioTarget = studio.tick;
    studioCatchup = false;
    studioPacing = undefined;
    publishStudio(studio);
    post({ kind: 'studio-replay-result', requestId, verification: replay.verification });
  };
  activeReplay = { requestId, replay, timer: setTimeout(advance, 0) };
}

function enterStudioExplainMarker(
  run: StudioWorkerRun,
  markerId: string | undefined,
  pause: boolean,
) {
  const pausedTarget = run.pausedInputTarget;
  const wasPlaying = run.running && pausedTarget === undefined;
  const admission = studioHistory.apply(run, { kind: 'studio-explain-marker', markerId, pause });
  if (!wasPlaying && run.running) startStudioPacing(run, pausedTarget);
  return admission;
}

function handleStudioCommand(
  command: Exclude<StudioWorkerCommand, { kind: 'studio-replay-cancel' | 'studio-monitor-rate' }>,
  physicsRuntime?: typeof StudioPhysicsRuntime,
) {
  if (command.kind === 'studio-debug-config') {
    if (
      studio &&
      !(typeof __VISUAL_NERVE_PLAYER_RUNTIME__ !== 'undefined' && __VISUAL_NERVE_PLAYER_RUNTIME__)
    ) {
      scriptDebugger.configure(studio, command.breakpoints);
      if (!scriptDebugger.enabled) committedState = undefined;
      else if (!committedState && studio.canPublish) committedState = studio.state();
    }
    return;
  }
  if (command.kind === 'studio-debug-watches') {
    if (scriptDebugger.watch(command.pauseId, command.frameIndex, command.expressions))
      publishDebugPause();
    return;
  }
  if (command.kind === 'studio-debug-control') {
    resumeDebugRun(command);
    return;
  }
  if (scriptDebugger.pause && command.kind !== 'studio-reset' && command.kind !== 'studio-start') {
    const message = 'Continue or cancel debugging before controlling the Studio run.';
    if (command.kind === 'studio-replay') rejectReplay(command.requestId, message);
    else if ('requestId' in command) {
      if (command.kind === 'studio-projection-command' && command.control.kind === 'studio-pause')
        post({ kind: 'studio-projection-result', requestId: command.requestId });
      else
        post({
          kind: studioInputResults[command.kind],
          requestId: command.requestId,
          error: { status: 409, message },
        });
    }
    return;
  }
  if (command.kind === 'studio-replay') {
    verifyStudioReplay(command.requestId, command.reportProgress);
    return;
  }
  let inputResult: StudioInputResult | undefined;
  let openingClock: StudioClock | undefined;
  if (command.kind === 'studio-start') {
    openingClock = captureStudioClock();
    const run = new StudioWorkerRun(command.capture, physicsRuntime, openingClock);
    settleStudioProjection('pause', 'A new Studio run interrupted this pause.');
    settleStudioProjection('preview', 'A new Studio run replaced this preview.');
    const execution = command.capture.options;
    studio?.dispose();
    engine?.stop();
    engine = undefined;
    clearDebugRun();
    scriptDebugger = new StudioScriptDebugger();
    studio = run;
    studioHistory = new StudioReplayHistory();
    studioResetRevision = 0;
    studioTarget = 0;
    studioCatchup = false;
    studioPacing = undefined;
    speed = execution.animated === false ? 'max' : (execution.speed ?? 1);
    studioMonitorRate = 1;
  } else {
    if (!studio && 'requestId' in command) {
      post({
        kind: studioInputResults[command.kind],
        requestId: command.requestId,
        error: { status: 409, message: 'Start a Studio run first.' },
      });
      return;
    }
    if (!studio) throw new Error('Start a Studio run first.');
    if (
      !('requestId' in command) &&
      studio.pausedOnBehaviorFault &&
      blockedByStudioBehaviorFault(command.kind)
    ) {
      // This command was sent before the client observed the pause. Publish it without
      // turning the preserved Behavior fault into a worker error.
      publishStudio(studio);
      return;
    }
    switch (command.kind) {
      case 'studio-play':
      case 'studio-play-command': {
        const pausedTarget = studio.pausedInputTarget;
        const wasPlaying = studio.running && pausedTarget === undefined;
        try {
          studioHistory.apply(studio, { kind: 'studio-play' });
        } catch (error) {
          if (command.kind !== 'studio-play-command' || !(error instanceof StorageError))
            throw error;
          post({
            kind: 'studio-play-result',
            requestId: command.requestId,
            error: { status: error.status, message: error.message },
          });
          return;
        }
        settleStudioProjection('pause', 'Studio Play interrupted this pause.');
        if (!wasPlaying && studio.running) startStudioPacing(studio, pausedTarget);
        if (command.kind === 'studio-play-command')
          inputResult = { kind: 'studio-play-result', requestId: command.requestId };
        break;
      }
      case 'studio-finalize-command': {
        // An explicit Stop is different from disposing an obsolete or untrusted capture.
        // Confirm Pause first so cleanup sees one fully committed Score boundary.
        const { requestId } = command;
        if (studio.running || !studio.canPublish) {
          post({
            kind: 'studio-finalize-result',
            requestId,
            error: { status: 409, message: 'Wait for Studio to pause before stopping.' },
          });
          return;
        }
        studioHistory.apply(studio, { kind: 'studio-finalize' });
        const fault = studio.state().behaviorFault;
        inputResult = fault
          ? {
              kind: 'studio-finalize-result',
              requestId,
              error: { status: 409, message: fault.message },
            }
          : { kind: 'studio-finalize-result', requestId };
        break;
      }
      case 'studio-reset':
        if (scriptDebugger.pause) {
          // A suspended interpreter owns an incomplete transaction. Discard it without finalizers.
          const fresh = studio.recreate();
          studio.dispose();
          studio = fresh;
        } else studio.reset();
        clearDebugRun();
        settleStudioProjection('pause', 'Studio Reset interrupted this pause.');
        settleStudioProjection('preview', 'Studio Reset replaced this preview.');
        studioResetRevision = command.resetRevision ?? studioResetRevision + 1;
        studioHistory = new StudioReplayHistory();
        studioTarget = 0;
        studioCatchup = false;
        studioPacing = undefined;
        break;
      case 'studio-input':
        admitStudioInput(studio, command.intent);
        break;
      case 'studio-physics-command':
      case 'studio-activation-command':
      case 'studio-explain-command':
      case 'studio-explore-command':
      case 'studio-score-command': {
        const { requestId } = command;
        const kind = studioInputResults[command.kind];
        try {
          if (command.kind === 'studio-explain-command') {
            const { tick, explainMarkerOrdinal } = enterStudioExplainMarker(
              studio,
              command.markerId,
              command.pause,
            );
            if (explainMarkerOrdinal === undefined)
              throw new StorageError(500, 'Studio did not admit the named Explain marker.');
            settleStudioProjection('pause', 'An Explain command interrupted this pause.');
            settleStudioProjection('preview', 'Explain returned the Studio run to live Score.');
            inputResult = { kind: 'studio-explain-result', requestId, tick, explainMarkerOrdinal };
            break;
          }
          if (command.kind === 'studio-score-command' && studio.previewing)
            throw new StorageError(409, studioPreviewScoreInputMessage);
          const intent =
            command.kind === 'studio-physics-command'
              ? ({ kind: 'physics-command', command: command.command } as const)
              : command.intent;
          if (intent.kind === 'chart-activate' && studio.previewing)
            throw new StorageError(409, 'Leave the Score preview before activating a Chart node.');
          if (intent.kind === 'explore-set' && studio.previewing)
            throw new StorageError(
              409,
              'Leave the Score preview before changing Explore controls.',
            );
          const tick = admitStudioInput(studio, intent);
          inputResult = { kind: studioInputResults[command.kind], requestId, tick };
        } catch (error) {
          if (!(error instanceof StorageError)) throw error;
          post({
            kind,
            requestId,
            error: { status: error.status, message: error.message },
          });
          return;
        }
        break;
      }
      case 'studio-explain-marker':
        enterStudioExplainMarker(studio, command.markerId, command.pause);
        settleStudioProjection('pause', 'An Explain command interrupted this pause.');
        settleStudioProjection('preview', 'Explain returned the Studio run to live Score.');
        break;
      case 'studio-pause':
      case 'studio-preview':
      case 'studio-leave-preview':
      case 'studio-projection-command': {
        const control = command.kind === 'studio-projection-command' ? command.control : command;
        try {
          studioHistory.apply(studio, control);
        } catch (error) {
          if (command.kind !== 'studio-projection-command' || !(error instanceof RangeError))
            throw error;
          post({
            kind: 'studio-projection-result',
            requestId: command.requestId,
            error: { status: 422, message: error.message },
          });
          return;
        }
        if (control.kind === 'studio-pause') {
          if (command.kind === 'studio-projection-command') {
            settleStudioProjection('pause', 'A newer Studio Pause interrupted this pause.');
            studioProjectionRequests.pause = command;
          }
        } else {
          settleStudioProjection('preview', 'A newer Studio preview command replaced this one.');
          if (command.kind === 'studio-projection-command')
            studioProjectionRequests.preview = command;
        }
        break;
      }
    }
    if (
      (command.kind === 'studio-input' ||
        command.kind === 'studio-score-command' ||
        command.kind === 'studio-explore-command') &&
      studio.pausedInputTarget !== undefined
    ) {
      studioTarget = studio.pausedInputTarget;
      studioCatchup = true;
    }
  }

  if (scriptDebugger.pause) {
    publishDebugPause();
    if (inputResult) post(inputResult);
    return;
  }
  if (!studio.running && timer !== undefined) {
    clearTimeout(timer);
    timer = undefined;
  }
  // A motion acknowledgement only reserves a tick. The next frame carries its
  // result, without cloning and posting the full journal twice per sample.
  const sampling =
    command.kind === 'studio-activation-command' &&
    ((command.intent.kind === 'stage-panorama' && command.intent.action !== 'click') ||
      command.intent.kind === 'stage-field-scroll' ||
      (command.intent.kind === 'stage-pointer' && isStudioPointerSample(command.intent.phase)));
  if (!sampling) publishStudio(studio, false, openingClock);
  if (inputResult) post(inputResult);
  if (studio.running && timer === undefined) timer = setTimeout(tick, 0);
}

function receiveCommand(
  command: WorkerCommand | StudioWorkerCommand,
  physicsRuntime?: typeof StudioPhysicsRuntime,
) {
  if (command.kind === 'studio-monitor-rate') {
    if (!studio || !studioMonitorRates.includes(command.rate) || command.rate === studioMonitorRate)
      return;
    if (studio.running && studioPacing && speed !== 'max') {
      // Rebase at the old rate, including sub-tick time. Keep any pending catch-up target intact.
      const now = performance.now();
      studioPacing.anchorTick = studioClockTick(studioPacing, now, speed);
      studioPacing.anchorAt = now;
    }
    studioMonitorRate = command.rate;
    return;
  }
  if (command.kind === 'studio-replay-cancel') {
    if (activeReplay?.requestId === command.requestId)
      cancelReplay('Studio replay verification was canceled.');
    return;
  }
  if (
    studio?.terminal &&
    (command.kind === 'studio-play-command' || command.kind === 'studio-play')
  ) {
    if (command.kind === 'studio-play-command')
      post({
        kind: 'studio-play-result',
        requestId: command.requestId,
        error: { status: 409, message: studioTerminalPlayMessage },
      });
    return;
  }
  if (command.kind !== 'studio-replay')
    cancelReplay('The Studio run changed while replay was being verified.');
  try {
    if (isStudioCommand(command)) {
      handleStudioCommand(command, physicsRuntime);
      return;
    }
    if (studio && command.kind !== 'start') return;
    if (command.kind === 'start') {
      if (timer) clearTimeout(timer);
      clearDebugRun();
      settleStudioProjection('pause', 'A simulation interrupted this Studio pause.');
      settleStudioProjection('preview', 'A simulation replaced the Studio run.');
      studio?.dispose();
      studio = undefined;
      engine?.stop();
      model = command.model;
      options = command.options;
      speed = options.animated === false ? 'max' : (options.speed ?? 1);
      engine = new SimulationEngine(model, options);
      target = 0;
      paused = !!options.startPaused;
      stopped = false;
      publish();
      timer = setTimeout(tick, 0);
    } else if (command.kind === 'pause') {
      paused = true;
      if (timer) clearTimeout(timer);
      publish();
    } else if (command.kind === 'resume') {
      if (stopped || !engine || ['completed', 'failed'].includes(engine.getStatus())) return;
      paused = false;
      publish();
      if (timer) clearTimeout(timer);
      timer = setTimeout(tick, 0);
    } else if (command.kind === 'stop') {
      stopped = true;
      if (timer) clearTimeout(timer);
      engine?.stop();
      publish(true);
    } else if (command.kind === 'speed') {
      speed = command.speed;
    } else if (command.kind === 'closeReserve') {
      publish(false, {
        requestId: command.requestId,
        command: engine?.closeReserveSlot(command.nodeId),
      });
    } else if (command.kind === 'seek') {
      if (timer) clearTimeout(timer);
      engine?.stop();
      const horizon = Math.max(0, command.timeSeconds);
      engine = new SimulationEngine(model, options, command.reserveCloses);
      paused = true;
      stopped = false;
      // Replay reconstructs semantic state using the same deterministic engine.
      const seek = () => {
        if (!engine) return;
        const terminal = command.terminal;
        const replayComplete = terminal?.status === 'completed' || terminal?.status === 'failed';
        const stopAfter = terminal?.status === 'stopped' ? terminal.processedEvents : undefined;
        if (
          engine.advance(
            replayComplete ? Math.max(horizon, options.durationSeconds) : horizon,
            5000,
            !replayComplete,
            stopAfter,
          )
        ) {
          target = horizon;
          publish();
        } else timer = setTimeout(seek, 0);
      };
      seek();
    }
  } catch (error) {
    post({ kind: 'error', message: (error as Error).message });
  }
}

scope.onmessage = (event: MessageEvent<WorkerCommand | StudioWorkerCommand>) => {
  const command = event.data;
  if (loadingStudio) {
    void loadingStudio.then((ready) => {
      if (ready || !isStudioCommand(command) || 'requestId' in command) receiveCommand(command);
    });
  } else if (
    (import.meta.env.DEV ||
      import.meta.env.VITE_VISUAL_NERVE_STUDIO_PREVIEW === '1' ||
      import.meta.env.VITE_VISUAL_NERVE_STUDIO_RELEASE === '1' ||
      __VISUAL_NERVE_PLAYER_RUNTIME__) &&
    command.kind === 'studio-start' &&
    command.capture.project.physics &&
    (command.capture.project.bodies?.length || command.capture.initialBodyIds !== undefined)
  ) {
    loadingStudio = import('../studio/physics-runtime').then(
      ({ StudioPhysicsRuntime: PhysicsRuntime }) => {
        receiveCommand(command, PhysicsRuntime);
        return !!studio;
      },
      (error: unknown) => {
        post({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
        return false;
      },
    );
    void loadingStudio.then(() => {
      loadingStudio = undefined;
    });
  } else {
    receiveCommand(command);
  }
};
