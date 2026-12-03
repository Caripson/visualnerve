const channelPrefix = 'visual-nerve-player-preview:';
const previewId =
  /^#preview=([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/;
const requestArchive = 'load-reviewed-player-package';

function previewExchange<T>(
  id: string,
  signal: AbortSignal,
  start: (
    channel: BroadcastChannel,
    signal: AbortSignal,
    complete: (result: T) => void,
    fail: (error: unknown) => void,
  ) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const timeout = AbortSignal.timeout(20_000);
    const lifetime = AbortSignal.any([signal, timeout]);
    const channel = new BroadcastChannel(channelPrefix + id);
    const close = () => {
      lifetime.removeEventListener('abort', abort);
      channel.close();
    };
    const fail = (error: unknown) => {
      close();
      reject(error);
    };
    const abort = () =>
      fail(
        timeout.aborted
          ? new Error('The preview could not connect. Open audience preview again from Studio.')
          : signal.reason,
      );
    const complete = (result: T) => {
      close();
      resolve(result);
    };
    lifetime.addEventListener('abort', abort, { once: true });
    channel.onmessageerror = () =>
      fail(new Error('The reviewed package could not be transferred.'));
    try {
      start(channel, lifetime, complete, fail);
    } catch (error) {
      fail(error);
    }
  });
}

export function openStudioPlayerPreview(
  archive: Blob,
  check: () => Promise<void>,
  signal: AbortSignal,
) {
  const id = crypto.randomUUID();
  const url = new URL('/player-runtime/index.html', location.origin);
  url.hash = `preview=${id}`;
  return previewExchange<void>(id, signal, (channel, lifetime, complete, fail) => {
    channel.onmessage = ({ data }) => {
      if (data !== requestArchive) return;
      channel.onmessage = null;
      void check()
        .then(() => {
          lifetime.throwIfAborted();
          channel.postMessage(archive);
          complete();
        })
        .catch(fail);
    };
    window.open(url.href, '_blank', 'noopener,noreferrer');
  });
}

export function takeStudioPlayerPreviewId() {
  const id = location.hash.match(previewId)?.[1];
  if (id) history.replaceState(history.state, '', location.pathname + location.search);
  return id;
}

export function receiveStudioPlayerPreview(id: string, signal: AbortSignal) {
  return previewExchange<Blob>(id, signal, (channel, _lifetime, complete) => {
    channel.onmessage = ({ data }) => {
      if (data instanceof Blob) complete(data);
    };
    channel.postMessage(requestArchive);
  });
}
