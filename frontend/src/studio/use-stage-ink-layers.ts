import { useLayoutEffect, useRef, useState } from 'react';
import { captureStudioStageTheme } from './stage-projection';
import type { StageInkLayer, StudioStageFrameExportSource } from './stage-frame-export';

export type LiveInkSource = Omit<StudioStageFrameExportSource, 'theme'>;

interface Projection {
  layers: ReadonlyMap<string, StageInkLayer>;
  error?: string;
}
const empty: Projection = { layers: new Map() };

/** A slow decode must not starve live Score playback. Draw the current job
 * while retaining just the newest pending projection. Clear everything on
 * document change, unmount or a switch back to native artwork. */
export function useStageInkLayers(source: LiveInkSource | undefined, documentId?: string) {
  const [result, setResult] = useState<Projection>(empty);
  const submit = useRef<((source: LiveInkSource) => void) | undefined>(undefined);
  const active = source !== undefined;
  useLayoutEffect(() => {
    if (!active) {
      setResult(empty);
      return;
    }
    const controller = new AbortController();
    const guard = { signal: controller.signal, assertCurrent() {}, async check() {} };
    let pending: LiveInkSource | undefined;
    let busy = false;
    setResult(empty);
    async function paint() {
      busy = true;
      while (pending && !guard.signal.aborted) {
        const scene: LiveInkSource = pending;
        pending = undefined;
        try {
          const { renderStudioInkLayers } = await import('./stage-frame-export');
          if (guard.signal.aborted) return;
          const layers = await renderStudioInkLayers(
            { ...scene, theme: captureStudioStageTheme() },
            guard,
          );
          if (!guard.signal.aborted) setResult({ layers });
        } catch (e) {
          if (!guard.signal.aborted)
            setResult({
              layers: empty.layers,
              error:
                e instanceof Error ? e.message : 'Could not combine the visible sprite colors.',
            });
        }
      }
      busy = false;
    }
    submit.current = (scene) => {
      pending = scene;
      if (!busy) void paint();
    };
    return () => {
      submit.current = undefined;
      pending = undefined;
      controller.abort();
    };
  }, [active, documentId]);
  useLayoutEffect(() => {
    if (source) submit.current?.(source);
  }, [source, documentId]);
  return active ? result : empty;
}
