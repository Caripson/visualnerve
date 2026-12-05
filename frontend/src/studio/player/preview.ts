const channelPrefix = 'visual-nerve-player-preview:';
const previewId =
  /^#preview=([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/;
const requestArchive = 'load-reviewed-player-package';
const verifiedArchive = 'verified-reviewed-player-package';
const installArchive = 'install-reviewed-player-package';
const openedArchive = 'opened-reviewed-player-package';
const rejectedArchive = 'rejected-reviewed-player-package';
const canceledArchive = 'canceled-reviewed-player-package';
const maxDiagnosticLength = 320;

interface PreviewExchange {
  channel: BroadcastChannel;
  signal: AbortSignal;
  waitForValidation(): void;
  complete(): void;
  fail(error: unknown): void;
}

function previewExchange(
  id: string,
  signal: AbortSignal,
  start: (exchange: PreviewExchange) => void,
  notifyAbort?: (channel: BroadcastChannel) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const deadline = new AbortController();
    const lifetime = AbortSignal.any([signal, deadline.signal]);
    const channel = new BroadcastChannel(channelPrefix + id);
    let timer: ReturnType<typeof setTimeout>;
    function setDeadline(ms: number, message: string) {
      clearTimeout(timer);
      timer = setTimeout(() => deadline.abort(new Error(message)), ms);
    }
    setDeadline(20_000, 'The preview could not connect. Open audience preview again from Studio.');
    let closed = false;
    const close = () => {
      if (closed) return false;
      closed = true;
      clearTimeout(timer);
      lifetime.removeEventListener('abort', abort);
      channel.close();
      return true;
    };
    const fail = (error: unknown) => {
      if (close()) reject(error);
    };
    const abort = () => {
      notifyAbort?.(channel);
      fail(lifetime.reason);
    };
    const complete = () => {
      if (close()) resolve();
    };
    lifetime.addEventListener('abort', abort, { once: true });
    channel.onmessageerror = () =>
      fail(new Error('The reviewed package could not be transferred.'));
    try {
      start({
        channel,
        signal: lifetime,
        waitForValidation: () =>
          setDeadline(
            60_000,
            'The Player tab did not finish checking the reviewed package. Open audience preview again from Studio.',
          ),
        complete,
        fail,
      });
    } catch (error) {
      fail(error);
    }
  });
}

function rejectionMessage(data: unknown) {
  if (!data || typeof data !== 'object') return;
  const { kind, message } = data as { kind?: unknown; message?: unknown };
  if (
    kind === rejectedArchive &&
    typeof message === 'string' &&
    message.length <= maxDiagnosticLength
  )
    return message.replace(/\s+/g, ' ').trim() || undefined;
}

export function openStudioPlayerPreview(
  archive: Blob,
  check: () => Promise<void>,
  signal: AbortSignal,
) {
  const id = crypto.randomUUID();
  const url = new URL('/player-runtime/index.html', location.origin);
  url.hash = `preview=${id}`;
  let phase: 'request' | 'reading' | 'sent' | 'authorizing' | 'approved' = 'request';
  const cancelReceiver = (channel: BroadcastChannel) => {
    if (phase !== 'sent' && phase !== 'authorizing') return;
    try {
      channel.postMessage(canceledArchive);
    } catch {
      // The creator still ends the local exchange if the cancellation cannot be delivered.
    }
  };
  return previewExchange(
    id,
    signal,
    ({ channel, signal, waitForValidation, complete, fail }) => {
      channel.onmessage = ({ data }) => {
        if (data === requestArchive && phase === 'request') {
          phase = 'reading';
          void check()
            .then(() => {
              signal.throwIfAborted();
              channel.postMessage(archive);
              phase = 'sent';
              waitForValidation();
            })
            .catch(fail);
        } else if (data === verifiedArchive && phase === 'sent') {
          phase = 'authorizing';
          void check()
            .then(() => {
              signal.throwIfAborted();
              channel.postMessage(installArchive);
              phase = 'approved';
            })
            .catch((error) => {
              if (!signal.aborted) cancelReceiver(channel);
              fail(error);
            });
        } else if (data === openedArchive && phase === 'approved') {
          complete();
        } else {
          const diagnostic = rejectionMessage(data);
          if (diagnostic)
            fail(new Error(`The audience preview could not be opened. ${diagnostic}`));
        }
      };
      window.open(url.href, '_blank', 'noopener,noreferrer');
    },
    cancelReceiver,
  );
}

export function takeStudioPlayerPreviewId() {
  const id = location.hash.match(previewId)?.[1];
  if (id) history.replaceState(history.state, '', location.pathname + location.search);
  return id;
}

export function receiveStudioPlayerPreview<Runtime, Content>(
  id: string,
  signal: AbortSignal,
  prepare: (signal: AbortSignal) => Promise<Runtime>,
  verify: (archive: Blob, prepared: Runtime, signal: AbortSignal) => Promise<Content>,
  install: (content: Content, signal: AbortSignal) => Promise<void>,
) {
  const creator = new AbortController();
  const connected = AbortSignal.any([signal, creator.signal]);
  return previewExchange(
    id,
    connected,
    ({ channel, signal, waitForValidation, complete, fail }) => {
      channel.addEventListener('message', ({ data }) => {
        if (data === canceledArchive)
          creator.abort(new Error('Studio canceled this audience preview.'));
      });
      const reject = (error: unknown) => {
        if (signal.aborted) return;
        const message = (error instanceof Error ? error.message : '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, maxDiagnosticLength);
        try {
          channel.postMessage({
            kind: rejectedArchive,
            message: message || 'The Player could not open the reviewed package.',
          });
        } catch {
          // Keep the Player's diagnostic if the local reply channel fails.
        }
        fail(error);
      };
      void prepare(signal)
        .then((prepared) => {
          signal.throwIfAborted();
          channel.onmessage = ({ data }) => {
            if (!(data instanceof Blob)) return;
            channel.onmessage = null;
            waitForValidation();
            void verify(data, prepared, signal)
              .then((content) => {
                signal.throwIfAborted();
                channel.onmessage = ({ data }) => {
                  if (data !== installArchive) return;
                  channel.onmessage = null;
                  void install(content, signal)
                    .then(() => {
                      signal.throwIfAborted();
                      channel.postMessage(openedArchive);
                      complete();
                    })
                    .catch(reject);
                };
                channel.postMessage(verifiedArchive);
              })
              .catch(reject);
          };
          channel.postMessage(requestArchive);
        })
        .catch(reject);
    },
  );
}
