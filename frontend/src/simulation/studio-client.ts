import type {
  StudioAcknowledgedResult,
  StudioControlCommand,
  StudioRunCapture,
  StudioWorkerCommand,
  StudioWorkerUpdate,
  StudioWorkerViewUpdate,
} from './protocol';
import { StorageError } from '../model/errors';
import type { StudioPhysicsCommand } from '../studio/physics-definition';
import type { StudioSpriteActivationIntent } from '../studio/score-runtime';

type AcknowledgedCommand =
  | Omit<Extract<StudioWorkerCommand, { kind: 'studio-physics-command' }>, 'requestId'>
  | Omit<Extract<StudioWorkerCommand, { kind: 'studio-activation-command' }>, 'requestId'>
  | { kind: 'studio-replay' };

export function createStudioSimulationClient(
  capture: StudioRunCapture,
  update: (value: StudioWorkerViewUpdate) => void,
  createWorker: () => Worker,
) {
  const pending = new Map<
    string,
    { resolve(result: StudioAcknowledgedResult): void; reject(reason: unknown): void }
  >();
  let closed: { reason: unknown } | undefined;
  let runtimeError: StorageError | undefined;
  let sequence = 0;
  const rejectPending = (reason: unknown) => {
    for (const request of pending.values()) request.reject(reason);
  };
  const worker = createWorker();
  worker.onmessage = ({ data: event }: MessageEvent<StudioWorkerUpdate>) => {
    if (closed) return;
    if ('requestId' in event) {
      const request = pending.get(event.requestId);
      if ('error' in event)
        request?.reject(new StorageError(event.error.status, event.error.message));
      else request?.resolve(event);
      return;
    }
    if (event.kind === 'error') {
      runtimeError = new StorageError(500, event.message);
      rejectPending(runtimeError);
    } else runtimeError = undefined;
    update(event);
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
    worker.terminate();
    rejectPending(reason);
  }

  function failWorker(message: string) {
    if (closed) return;
    dispose(new StorageError(500, message));
    update({ kind: 'error', message });
  }

  function send(command: StudioControlCommand) {
    if (closed) throw closed.reason;
    worker.postMessage(command);
  }

  async function sendAcknowledged(
    command: AcknowledgedCommand,
    signal?: AbortSignal,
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
      // Aborting a request stops waiting for its reply. The worker may already have admitted it.
      const abort = () => fail(signal?.reason);
      pending.set(requestId, {
        resolve: (result) => {
          cleanup();
          resolve(result);
        },
        reject: fail,
      });
      signal?.addEventListener('abort', abort, { once: true });
      try {
        worker.postMessage({ ...command, requestId });
      } catch (error) {
        fail(error);
      }
    });
  }

  async function sendInput(
    command: Exclude<AcknowledgedCommand, { kind: 'studio-replay' }>,
    signal?: AbortSignal,
  ) {
    const result = await sendAcknowledged(command, signal);
    if ('tick' in result) return result.tick;
    throw new StorageError(500, 'Studio sent an invalid input response.');
  }

  try {
    worker.postMessage({ kind: 'studio-start', capture });
  } catch (error) {
    dispose(error);
    throw error;
  }
  return {
    send,
    sendPhysics: (command: StudioPhysicsCommand, signal?: AbortSignal) =>
      sendInput({ kind: 'studio-physics-command', command }, signal),
    sendActivation: (intent: StudioSpriteActivationIntent, signal?: AbortSignal) =>
      sendInput({ kind: 'studio-activation-command', intent }, signal),
    verifyReplay: async (signal?: AbortSignal) => {
      const result = await sendAcknowledged({ kind: 'studio-replay' }, signal);
      if (result.kind === 'studio-replay-result') return result.verification;
      throw new StorageError(500, 'Studio sent an invalid replay response.');
    },
    dispose,
  };
}
