import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { StudioStandalonePlayer } from './Player';
import {
  loadStudioPlayerRuntime,
  openEmbeddedStudioPlayer,
  openHostedStudioPlayer,
  openStudioPlayerPackage,
  type OpenedStudioPlayerPackage,
  type StudioPlayerRuntime,
} from './package';
import { receiveStudioPlayerPreview, takeStudioPlayerPreviewId } from './preview';
import './shell.css';

const base = new URL('./', location.href);
const embedded = document.getElementById('visual-nerve-manifest');

function PlayerApp() {
  const [runtime, setRuntime] = useState<StudioPlayerRuntime>();
  const [ready, setReady] = useState<
    OpenedStudioPlayerPackage & {
      key: number;
      mounted(): void;
    }
  >();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const pending = useRef<AbortController | undefined>(undefined);
  const main = useRef<HTMLElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  function install(
    loaded: OpenedStudioPlayerPackage,
    signal: AbortSignal,
    { preview = false } = {},
  ) {
    return new Promise<void>((resolve, reject) => {
      signal.throwIfAborted();
      const abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      const mounted = () => {
        signal.removeEventListener('abort', abort);
        if (!signal.aborted) resolve();
      };
      if (main.current?.contains(document.activeElement)) picker.current?.focus();
      const commit = () =>
        setReady((before) =>
          signal.aborted ? before : { ...loaded, key: (before?.key ?? 0) + 1, mounted },
        );
      // The preview can be canceled until the validated Player is actually committed.
      if (preview) flushSync(commit);
      else commit();
    });
  }

  // The receiving tab confirms only after React commits the validated Player.
  useLayoutEffect(() => ready?.mounted(), [ready]);

  async function prepareRuntime(signal: AbortSignal) {
    const available = await loadStudioPlayerRuntime(base, signal);
    signal.throwIfAborted();
    setRuntime(available);
    return available;
  }

  function load(work: (signal: AbortSignal) => Promise<void>) {
    pending.current?.abort();
    const request = new AbortController();
    const signal = request.signal;
    pending.current = request;
    setBusy(true);
    setError('');
    void work(signal)
      .catch((cause) => {
        if (!signal.aborted)
          setError(
            cause instanceof Error ? cause.message : 'The Player package could not be opened.',
          );
      })
      .finally(() => {
        if (!signal.aborted) setBusy(false);
      });
  }

  useEffect(() => {
    load(async (signal) => {
      if (embedded) {
        const content = document.getElementById('visual-nerve-content');
        if (!content?.textContent) throw new Error('The embedded Player content is missing.');
        const loaded = await openEmbeddedStudioPlayer(
          embedded.textContent ?? '',
          content.textContent,
          signal,
        );
        await install(loaded, signal);
        return;
      }
      const previewId = takeStudioPlayerPreviewId();
      if (previewId) {
        await receiveStudioPlayerPreview(
          previewId,
          signal,
          prepareRuntime,
          openStudioPlayerPackage,
          (loaded, lifetime) => install(loaded, lifetime, { preview: true }),
        );
        return;
      }
      const available = await prepareRuntime(signal);
      const loaded = await openHostedStudioPlayer(base, available, signal);
      if (loaded) await install(loaded, signal);
    });
    return () => pending.current?.abort();
  }, []);

  return (
    <>
      <header className="standalone-player-header">
        <strong>Visual Nerve Player</strong>
        {!embedded && (
          <label>
            Open Player package
            <input
              ref={picker}
              aria-label="Open Player package"
              type="file"
              accept=".zip,application/zip"
              disabled={!runtime}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file && runtime)
                  load(async (signal) => {
                    const loaded = await openStudioPlayerPackage(file, runtime, signal);
                    await install(loaded, signal);
                  });
              }}
            />
          </label>
        )}
      </header>
      <main ref={main}>
        <div role="status">
          {busy && <p className="standalone-player-status">Checking Player files…</p>}
        </div>
        {error && (
          <p className="standalone-player-status" role="alert">
            {error}
          </p>
        )}
        {ready && (
          <StudioStandalonePlayer
            key={ready.key}
            content={ready.content}
            identity={ready.identity}
          />
        )}
      </main>
    </>
  );
}

const root = document.getElementById('visual-nerve-player');
if (!root) throw new Error('The Studio Player container is missing.');
createRoot(root).render(<PlayerApp />);
