/// <reference lib="webworker" />
declare const __VISUAL_NERVE_PLAYER_RUNTIME__: boolean;
import { StorageError } from '../model/errors';
import { SimulationEngine } from './engine';
import { studioScoreTicksPerSecond } from '../studio/score-runtime';
import {
  blockedByStudioBehaviorFault,
  type WorkerCommand,
  type WorkerUpdate,
  type StudioInputResult,
  type StudioWorkerCommand,
  type StudioWorkerUpdate,
  type SimulationSpeed,
  type ExecutionOptions,
} from './protocol';
import { StudioWorkerRun } from './studio-worker';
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
let studioCatchup = false;
let loadingStudio: Promise<boolean> | undefined;
const post = (update: WorkerUpdate | StudioWorkerUpdate) => scope.postMessage(update);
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

function publishStudio(run: StudioWorkerRun) {
  if (!run.canPublish) return;
  post({ kind: 'studio-state', state: run.state() });
  lastPublish = performance.now();
}

function tickStudio(run: StudioWorkerRun) {
  if (!run.running) return;
  try {
    if (!studioCatchup) {
      studioTarget =
        speed === 'max'
          ? run.horizonTick
          : Math.min(run.horizonTick, studioTarget + (studioScoreTicksPerSecond / 40) * speed);
    }
    const reached = run.advance(studioTarget);
    studioCatchup = !reached;
    if (!run.running || performance.now() - lastPublish >= 50) publishStudio(run);
    if (run.running) timer = setTimeout(tick, speed === 'max' || !reached ? 0 : 25);
  } catch (error) {
    run.dispose();
    studio = undefined;
    post({ kind: 'error', message: (error as Error).message });
  }
}

function isStudioCommand(
  command: WorkerCommand | StudioWorkerCommand,
): command is StudioWorkerCommand {
  return command.kind.startsWith('studio-');
}

function handleStudioCommand(
  command: StudioWorkerCommand,
  physicsRuntime?: typeof StudioPhysicsRuntime,
) {
  let inputResult: StudioInputResult | undefined;
  if (command.kind === 'studio-start') {
    const run = new StudioWorkerRun(command.capture, physicsRuntime);
    const execution = command.capture.options;
    studio?.dispose();
    engine?.stop();
    engine = undefined;
    studio = run;
    studioTarget = 0;
    studioCatchup = false;
    speed = execution.animated === false ? 'max' : (execution.speed ?? 1);
  } else {
    if (
      !studio &&
      (command.kind === 'studio-physics-command' || command.kind === 'studio-activation-command')
    ) {
      post({
        kind:
          command.kind === 'studio-physics-command'
            ? 'studio-physics-result'
            : 'studio-activation-result',
        requestId: command.requestId,
        error: { status: 409, message: 'Start a Studio run first.' },
      });
      return;
    }
    if (!studio) throw new Error('Start a Studio run first.');
    if (
      command.kind !== 'studio-physics-command' &&
      command.kind !== 'studio-activation-command' &&
      studio.pausedOnBehaviorFault &&
      blockedByStudioBehaviorFault(command.kind)
    ) {
      // This command was sent before the client observed the pause. Publish it without
      // turning the preserved Behavior fault into a worker error.
      publishStudio(studio);
      return;
    }
    switch (command.kind) {
      case 'studio-play': {
        const wasRunning = studio.running;
        studio.play();
        if (!wasRunning && studio.running) studioTarget = studio.tick;
        break;
      }
      case 'studio-pause':
        studio.pause();
        break;
      case 'studio-reset':
        studio.reset();
        studioTarget = 0;
        studioCatchup = false;
        break;
      case 'studio-input':
        studio.input(command.intent);
        if (studio.pausedExploreTarget !== undefined) {
          studioTarget = studio.pausedExploreTarget;
          studioCatchup = true;
        }
        break;
      case 'studio-physics-command':
      case 'studio-activation-command': {
        const { requestId } = command;
        const physics = command.kind === 'studio-physics-command';
        const kind = physics ? 'studio-physics-result' : 'studio-activation-result';
        try {
          const tick = studio.input(
            physics ? { kind: 'physics-command', command: command.command } : command.intent,
          );
          inputResult = { kind, requestId, tick };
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
      case 'studio-explain-marker': {
        const wasRunning = studio.running;
        studio.enterExplainMarker(command.markerId, command.pause);
        if (!wasRunning) studioTarget = studio.tick;
        break;
      }
      case 'studio-preview':
        studio.seekPreview(command.position);
        break;
      case 'studio-leave-preview':
        studio.leavePreview();
        break;
    }
  }

  if (!studio.running && timer !== undefined) {
    clearTimeout(timer);
    timer = undefined;
  }
  publishStudio(studio);
  if (inputResult) post(inputResult);
  if (studio.running && timer === undefined) timer = setTimeout(tick, 0);
}

function receiveCommand(
  command: WorkerCommand | StudioWorkerCommand,
  physicsRuntime?: typeof StudioPhysicsRuntime,
) {
  try {
    if (isStudioCommand(command)) {
      handleStudioCommand(command, physicsRuntime);
      return;
    }
    if (studio && command.kind !== 'start') return;
    if (command.kind === 'start') {
      if (timer) clearTimeout(timer);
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
      if (ready || !isStudioCommand(command) || command.kind === 'studio-physics-command')
        receiveCommand(command);
    });
  } else if (
    (import.meta.env.DEV || __VISUAL_NERVE_PLAYER_RUNTIME__) &&
    command.kind === 'studio-start' &&
    command.capture.project.physics &&
    command.capture.project.bodies?.length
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
