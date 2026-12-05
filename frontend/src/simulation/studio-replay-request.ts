import { StorageError } from '../model/errors';
import type { StudioReplayVerification } from './protocol';

const replayInactivityMs = 30_000;

export class StudioReplayInterrupted extends StorageError {
  constructor() {
    super(409, 'The Studio run changed while replay was being verified.');
  }
}

type VerifyReplay = (
  signal: AbortSignal,
  onProgress: () => void,
) => Promise<StudioReplayVerification>;

export async function verifyStudioReplayWithDeadline(verify: VerifyReplay, signal: AbortSignal) {
  const deadline = new AbortController();
  const combined = AbortSignal.any([signal, deadline.signal]);
  const visibility = typeof document === 'undefined' ? undefined : document;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const refresh = () => {
    clearTimeout(timeout);
    if (combined.aborted || visibility?.visibilityState === 'hidden') return;
    timeout = setTimeout(() => {
      if (visibility?.visibilityState === 'hidden') return;
      deadline.abort(
        new StorageError(504, 'Replay verification did not respond. You can try again.'),
      );
    }, replayInactivityMs);
  };
  visibility?.addEventListener('visibilitychange', refresh);
  try {
    refresh();
    const result = await verify(combined, refresh);
    combined.throwIfAborted();
    return result;
  } finally {
    clearTimeout(timeout);
    visibility?.removeEventListener('visibilitychange', refresh);
  }
}
