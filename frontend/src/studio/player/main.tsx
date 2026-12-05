import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { StudioPlayerContent } from './document';
import { StudioStandalonePlayer } from './Player';
import {
  loadStudioPlayerRuntime,
  openHostedStudioPlayer,
  openStudioPlayerPackage,
  type StudioPlayerRuntime,
} from './package';
import { receiveStudioPlayerPreview, takeStudioPlayerPreviewId } from './preview';
import './shell.css';

const base = new URL('./', location.href);

function PlayerApp() {
  const [runtime, setRuntime] = useState<StudioPlayerRuntime>();
  const [ready, setReady] = useState<{ content: StudioPlayerContent; key: number }>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const pending = useRef<AbortController | undefined>(undefined);
  const main = useRef<HTMLElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  function load(work: (signal: AbortSignal) => Promise<StudioPlayerContent | undefined>) {
    pending.current?.abort();
    const request = new AbortController();
    const signal = request.signal;
    pending.current = request;
    setBusy(true);
    setError('');
    void work(signal)
      .then(
        (next) => {
          if (signal.aborted || !next) return;
          if (main.current?.contains(document.activeElement)) picker.current?.focus();
          setReady((before) => ({ content: next, key: (before?.key ?? 0) + 1 }));
        },
        (cause) => {
          if (!signal.aborted)
            setError(
              cause instanceof Error ? cause.message : 'The Player package could not be opened.',
            );
        },
      )
      .finally(() => {
        if (!signal.aborted) setBusy(false);
      });
  }

  useEffect(() => {
    const previewId = takeStudioPlayerPreviewId();
    load(async (signal) => {
      const available = await loadStudioPlayerRuntime(base, signal);
      signal.throwIfAborted();
      setRuntime(available);
      if (previewId) {
        const archive = await receiveStudioPlayerPreview(previewId, signal);
        return openStudioPlayerPackage(archive, available, signal);
      }
      return openHostedStudioPlayer(base, available, signal);
    });
    return () => pending.current?.abort();
  }, []);

  return (
    <>
      <header className="standalone-player-header">
        <strong>Visual Nerve Player</strong>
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
              if (file && runtime) load((signal) => openStudioPlayerPackage(file, runtime, signal));
            }}
          />
        </label>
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
        {ready && <StudioStandalonePlayer key={ready.key} content={ready.content} />}
      </main>
    </>
  );
}

const root = document.getElementById('visual-nerve-player');
if (!root) throw new Error('The Studio Player container is missing.');
createRoot(root).render(<PlayerApp />);
