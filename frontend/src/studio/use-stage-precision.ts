import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { workspace } from '../storage/workspace';
import { readStagePrecision, type StagePrecision } from './stage-precision';

// Keep drawing aids out of the graph, player, collaboration and sprite undo history.
// A quick switch back to a diagram must read its last pending edit.
let writes = Promise.resolve();
type Settings = { key: string; session: number; value?: StagePrecision; failed?: boolean };

export function useStagePrecision(diagramId: string, session: number, enabled: boolean) {
  const key = 'studio-stage-precision:' + diagramId;
  const [settings, setSettings] = useState<Settings>();
  const active = useRef<Settings>(undefined);
  const [revision, retry] = useState(0);
  useLayoutEffect(() => {
    if (!enabled) return;
    const source: Settings = { key, session };
    active.current = source;
    const db = workspace.repo.db;
    void writes
      .then(() => (active.current === source ? db.settings.get(key) : undefined))
      .then((entry) => {
        if (active.current !== source) return;
        active.current = { key, session, value: readStagePrecision(entry?.value) };
        setSettings(active.current);
      })
      .catch(() => {
        if (active.current === source) setSettings({ key, session, failed: true });
      });
    return () => {
      active.current = undefined;
    };
  }, [enabled, key, session, revision]);

  function change(patch: Partial<StagePrecision>) {
    const current = active.current;
    if (!current?.value || current.key !== key || current.session !== session) return;
    const value = readStagePrecision({ ...current.value, ...patch });
    active.current = { key, session, value };
    setSettings(active.current);
    const capture = workspace.repo.db.captureOperation();
    void capture.catch(() => undefined);
    writes = writes
      .then(async () => {
        const operation = await capture;
        try {
          await workspace.setPreference(key, value, operation);
        } finally {
          operation.dispose();
        }
      })
      .catch(() => {
        /* The workspace reports failed preferences and provides Retry. */
      });
  }
  const current =
    enabled && settings?.key === key && settings.session === session ? settings : undefined;
  return {
    precision: current?.value,
    failed: current?.failed,
    change,
    retry: () => retry((n) => n + 1),
  };
}

export function useStageRulerShortcut(
  canvas: RefObject<HTMLDivElement | null>,
  precision: StagePrecision | undefined,
  change: (patch: Partial<StagePrecision>) => void,
) {
  useLayoutEffect(() => {
    if (!precision) return;
    function toggle(event: KeyboardEvent) {
      if (
        !precision ||
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.shiftKey ||
        !(event.ctrlKey || event.metaKey) ||
        event.key.toLowerCase() !== 'r'
      )
        return;
      const target = event.target;
      const stage = canvas.current;
      const panel = stage?.closest('.studio-dock-stage') ?? stage;
      if (
        !stage ||
        !(target instanceof Element) ||
        !panel?.contains(target) ||
        target.closest('input,textarea,select,[contenteditable="true"],[role="dialog"]') ||
        document.querySelector('[role="dialog"][aria-modal="true"]')
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      // Keep the next shortcut on Stage when the focused ruler is removed.
      if (target.closest('.canvas-ruler-layer')) stage.focus({ preventScroll: true });
      change({ rulers: !precision.rulers });
    }
    window.addEventListener('keydown', toggle, true);
    return () => window.removeEventListener('keydown', toggle, true);
  }, [canvas, precision, change]);
}
