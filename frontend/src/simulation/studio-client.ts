import type {
  StudioAcknowledgedResult,
  StudioActivationIntent,
  StudioControlCommand,
  StudioExploreIntent,
  StudioMonitorRate,
  StudioProjectionControl,
  StudioRunCapture,
  StudioWorkerCommand,
  StudioWorkerUpdate,
  StudioWorkerViewUpdate,
} from './protocol';
import { StorageError } from '../model/errors';
import type { StudioBreakpoint, StudioDebugAction } from '../behaviors/debug-types';
import type { StudioPhysicsCommand } from '../studio/physics-definition';
import type { StudioScoreIntent } from '../studio/score-runtime';

type AcknowledgedCommand =
  | Omit<Extract<StudioWorkerCommand, { kind: 'studio-play-command' }>, 'requestId'>
  | Omit<Extract<StudioWorkerCommand, { kind: 'studio-finalize-command' }>, 'requestId'>
  | Omit<Extract<StudioWorkerCommand, { kind: 'studio-projection-command' }>, 'requestId'>
  | Omit<Extract<StudioWorkerCommand, { kind: 'studio-physics-command' }>, 'requestId'>
  | Omit<Extract<StudioWorkerCommand, { kind: 'studio-activation-command' }>, 'requestId'>
  | Omit<Extract<StudioWorkerCommand, { kind: 'studio-explain-command' }>, 'requestId'>
  | Omit<Extract<StudioWorkerCommand, { kind: 'studio-explore-command' }>, 'requestId'>
  | Omit<Extract<StudioWorkerCommand, { kind: 'studio-score-command' }>, 'requestId'>
  | Omit<Extract<StudioWorkerCommand, { kind: 'studio-replay' }>, 'requestId'>;

const delayedDisplayMs = 45;
const reducedDisplayIntervalMs = 64;
const displayRecoveryProbeMs = 1200;
const studioInputTimeoutMs = 10_000;

export async function awaitStudioInputConfirmation<T>(
  signal: AbortSignal,
  timeoutMessage: string,
  send: (confirmation: AbortSignal) => Promise<T>,
): Promise<T> {
  signal.throwIfAborted();
  const deadline = new AbortController();
  const confirmation = AbortSignal.any([signal, deadline.signal]);
  const timer = setTimeout(
    () => deadline.abort(new StorageError(504, timeoutMessage)),
    studioInputTimeoutMs,
  );
  try {
    const result = await send(confirmation);
    confirmation.throwIfAborted();
    return result;
  } finally {
    clearTimeout(timer);
  }
}

export function createStudioSimulationClient(
  capture: StudioRunCapture,
  update: (value: StudioWorkerViewUpdate) => void,
  createWorker: () => Worker,
  sampleOnDisplay = false,
) {
  const pending = new Map<
    string,
    {
      resolve(result: StudioAcknowledgedResult): void;
      reject(reason: unknown): void;
      onProgress?: () => void;
    }
  >();
  const dispatched = new Set<string>();
  const pendingResets = new Map<number, { resolve(): void; reject(reason: unknown): void }>();
  let closed: { reason: unknown } | undefined;
  let runtimeError: StorageError | undefined;
  let debuggerPaused = false;
  let sequence = 0;
  let resetRevision = 0;
  let publishedResetRevision = 0;
  let latestFrame: StudioWorkerViewUpdate | undefined;
  let displayBehind = false;
  let displayRequest: number | undefined;
  let hiddenTabFallback: ReturnType<typeof setTimeout> | undefined;
  let lastDisplayAt: number | undefined;
  let nextDisplayAt = 0;
  let reducedDisplayUntil = 0;
  function clearDisplayRequest() {
    if (displayRequest !== undefined) cancelAnimationFrame(displayRequest);
    if (hiddenTabFallback !== undefined) clearTimeout(hiddenTabFallback);
    displayRequest = undefined;
    hiddenTabFallback = undefined;
    latestFrame = undefined;
    displayBehind = false;
  }
  function publish(event: StudioWorkerViewUpdate) {
    debuggerPaused = event.kind === 'studio-state' && !!event.debugPause;
    if (event.kind === 'studio-state')
      publishedResetRevision = Math.max(publishedResetRevision, event.resetRevision);
    update(event);
    if (event.kind !== 'studio-state') return;
    for (const [revision, reset] of pendingResets) {
      if (revision > event.resetRevision) break;
      reset.resolve();
    }
  }
  function flushFrame(frameAt?: number) {
    if (frameAt !== undefined && frameAt < nextDisplayAt) {
      displayRequest = requestAnimationFrame(flushFrame);
      return;
    }
    const snapshot = latestFrame;
    const skippedFrame = displayBehind;
    clearDisplayRequest();
    if (!snapshot || closed) return;
    if (frameAt !== undefined) {
      // When updates pile up, reserve room for input and paint. Retry full cadence periodically.
      if (reducedDisplayUntil) {
        if (frameAt >= reducedDisplayUntil) reducedDisplayUntil = 0;
      } else if (
        skippedFrame &&
        lastDisplayAt !== undefined &&
        frameAt - lastDisplayAt > delayedDisplayMs
      ) {
        reducedDisplayUntil = frameAt + displayRecoveryProbeMs;
      }
      lastDisplayAt = frameAt;
      nextDisplayAt = reducedDisplayUntil ? frameAt + reducedDisplayIntervalMs : 0;
    }
    publish(snapshot);
  }
  function requestDisplay() {
    displayRequest ??= requestAnimationFrame(flushFrame);
    hiddenTabFallback ??= setTimeout(flushFrame, 100);
  }
  const rejectPending = (reason: unknown) => {
    for (const request of pending.values()) request.reject(reason);
    for (const reset of pendingResets.values()) reset.reject(reason);
  };
  const worker = createWorker();
  worker.onmessage = ({ data: event }: MessageEvent<StudioWorkerUpdate>) => {
    if (closed) return;
    if ('requestId' in event) {
      const request = pending.get(event.requestId);
      if (event.kind === 'studio-replay-progress') request?.onProgress?.();
      else {
        dispatched.delete(event.requestId);
        if ('error' in event)
          request?.reject(new StorageError(event.error.status, event.error.message));
        else request?.resolve(event);
      }
      return;
    }
    if (
      event.kind === 'studio-state' &&
      !event.debugPause &&
      event.periodic &&
      sampleOnDisplay &&
      typeof requestAnimationFrame === 'function'
    ) {
      displayBehind ||= latestFrame !== undefined;
      latestFrame = event;
      requestDisplay();
      return;
    }

    // Transport commands, faults, and terminal states supersede queued display-only updates.
    clearDisplayRequest();
    lastDisplayAt = undefined;
    nextDisplayAt = 0;
    reducedDisplayUntil = 0;
    if (event.kind === 'error') {
      runtimeError = new StorageError(500, event.message);
      dispatched.clear();
      rejectPending(runtimeError);
    } else runtimeError = undefined;
    publish(event);
  };
  worker.onerror = (event) => failWorker(event.message || 'Simulation worker failed.');
  worker.onmessageerror = () => failWorker('Studio worker sent an unreadable response.');

  function dispose(
    reason: unknown = new StorageError(
      409,
      'The Studio runtime ended. Play the current project again.',
    ),
  ) {
    if (closed) return;
    closed = { reason };
    clearDisplayRequest();
    worker.terminate();
    dispatched.clear();
    rejectPending(reason);
  }

  function failWorker(message: string) {
    if (closed) return;
    dispose(new StorageError(500, message));
    update({ kind: 'error', message });
  }

  function send(command: StudioControlCommand) {
    if (closed) throw closed.reason;
    if (command.kind === 'studio-reset') postReset(++resetRevision);
    else worker.postMessage(command);
  }

  function postReset(revision: number) {
    try {
      worker.postMessage({ kind: 'studio-reset', resetRevision: revision });
    } catch (error) {
      resetRevision--;
      throw error;
    }
  }

  async function sendReset(signal: AbortSignal) {
    signal.throwIfAborted();
    if (closed) throw closed.reason;
    const revision = ++resetRevision;
    return new Promise<void>((resolve, reject) => {
      function cleanup() {
        pendingResets.delete(revision);
        signal.removeEventListener('abort', abort);
      }
      function fail(reason: unknown) {
        cleanup();
        reject(reason);
      }
      function abort() {
        fail(signal.reason);
      }
      pendingResets.set(revision, {
        resolve() {
          cleanup();
          resolve();
        },
        reject: fail,
      });
      signal.addEventListener('abort', abort, { once: true });
      try {
        postReset(revision);
      } catch (error) {
        fail(error);
      }
    });
  }

  async function sendAcknowledged(
    command: AcknowledgedCommand,
    signal?: AbortSignal,
    onProgress?: () => void,
  ): Promise<StudioAcknowledgedResult> {
    signal?.throwIfAborted();
    if (closed) throw closed.reason;
    if (runtimeError) throw runtimeError;
    const requestId = String(++sequence);
    return new Promise<StudioAcknowledgedResult>((resolve, reject) => {
      const cleanup = () => {
        pending.delete(requestId);
        signal?.removeEventListener('abort', abort);
      };
      const fail = (reason: unknown) => {
        cleanup();
        reject(reason);
      };
      const abort = () => {
        fail(signal?.reason);
        // Live inputs may already have been admitted. A replay candidate can still be discarded.
        if (command.kind === 'studio-replay') {
          try {
            worker.postMessage({ kind: 'studio-replay-cancel', requestId });
          } catch {
            // End the client wait even if the worker has become unavailable.
          }
        }
      };
      pending.set(requestId, {
        resolve: (result) => {
          cleanup();
          resolve(result);
        },
        reject: fail,
        onProgress,
      });
      signal?.addEventListener('abort', abort, { once: true });
      // The caller can stop waiting while the submitted command is still queued in the worker.
      dispatched.add(requestId);
      try {
        worker.postMessage({ ...command, requestId });
      } catch (error) {
        dispatched.delete(requestId);
        fail(error);
      }
    });
  }

  async function sendInput(
    command: Exclude<
      AcknowledgedCommand,
      {
        kind:
          | 'studio-replay'
          | 'studio-play-command'
          | 'studio-finalize-command'
          | 'studio-projection-command'
          | 'studio-explain-command';
      }
    >,
    signal?: AbortSignal,
  ) {
    const result = await sendAcknowledged(command, signal);
    if ('tick' in result) return result.tick;
    throw new StorageError(500, 'Studio sent an invalid input response.');
  }

  async function sendProjectionControl(control: StudioProjectionControl, signal?: AbortSignal) {
    const result = await sendAcknowledged({ kind: 'studio-projection-command', control }, signal);
    if (result.kind !== 'studio-projection-result')
      throw new StorageError(500, 'Studio sent an invalid playback response.');
  }

  try {
    worker.postMessage({ kind: 'studio-start', capture });
  } catch (error) {
    dispose(error);
    throw error;
  }
  return {
    send,
    setMonitorRate(rate: StudioMonitorRate) {
      if (!closed)
        worker.postMessage({ kind: 'studio-monitor-rate', rate } satisfies StudioWorkerCommand);
    },
    setBreakpoints(breakpoints: StudioBreakpoint[]) {
      if (!closed)
        worker.postMessage({
          kind: 'studio-debug-config',
          breakpoints,
        } satisfies StudioWorkerCommand);
    },
    debugControl(pauseId: number, action: StudioDebugAction) {
      if (!closed)
        worker.postMessage({
          kind: 'studio-debug-control',
          pauseId,
          action,
        } satisfies StudioWorkerCommand);
    },
    setDebugWatches(pauseId: number, frameIndex: number, expressions: string[]) {
      if (!closed)
        worker.postMessage({
          kind: 'studio-debug-watches',
          pauseId,
          frameIndex,
          expressions,
        } satisfies StudioWorkerCommand);
    },
    sendReset,
    hasPendingReset: () => publishedResetRevision < resetRevision,
    hasPendingControls: () => dispatched.size > 0 || publishedResetRevision < resetRevision,
    sendPlay: async (signal?: AbortSignal) => {
      const result = await sendAcknowledged({ kind: 'studio-play-command' }, signal);
      if (result.kind !== 'studio-play-result')
        throw new StorageError(500, 'Studio sent an invalid Play response.');
    },
    sendProjectionControl,
    sendFinalize: async (signal: AbortSignal) => {
      await sendProjectionControl({ kind: 'studio-pause' }, signal);
      // Stop can meet a breakpoint while waiting for the Pause acknowledgement.
      // The service will dispose this partial boundary without running exit handlers.
      if (debuggerPaused) return;
      const result = await sendAcknowledged({ kind: 'studio-finalize-command' }, signal);
      if (result.kind !== 'studio-finalize-result')
        throw new StorageError(500, 'Studio sent an invalid Stop response.');
    },
    sendPhysics: (command: StudioPhysicsCommand, signal?: AbortSignal) =>
      sendInput({ kind: 'studio-physics-command', command }, signal),
    sendActivation: (intent: StudioActivationIntent, signal?: AbortSignal) =>
      sendInput({ kind: 'studio-activation-command', intent }, signal),
    sendExplainMarker: async (markerId: string, pause: boolean, signal?: AbortSignal) => {
      const result = await sendAcknowledged(
        { kind: 'studio-explain-command', markerId, pause },
        signal,
      );
      if (
        result.kind !== 'studio-explain-result' ||
        !Number.isSafeInteger(result.explainMarkerOrdinal) ||
        result.explainMarkerOrdinal < 1
      )
        throw new StorageError(500, 'Studio sent an invalid Explain marker response.');
      return { tick: result.tick, explainMarkerOrdinal: result.explainMarkerOrdinal };
    },
    sendExplore: (intent: StudioExploreIntent, signal?: AbortSignal) =>
      sendInput({ kind: 'studio-explore-command', intent }, signal),
    sendScore: (intent: StudioScoreIntent, signal?: AbortSignal) =>
      sendInput({ kind: 'studio-score-command', intent }, signal),
    verifyReplay: async (signal?: AbortSignal, onProgress?: () => void) => {
      const result = await sendAcknowledged(
        onProgress ? { kind: 'studio-replay', reportProgress: true } : { kind: 'studio-replay' },
        signal,
        onProgress,
      );
      if (result.kind === 'studio-replay-result') return result.verification;
      throw new StorageError(500, 'Studio sent an invalid replay response.');
    },
    dispose,
  };
}
