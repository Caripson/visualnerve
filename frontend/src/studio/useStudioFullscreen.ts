import { useEffect, useRef, useState, type RefObject } from 'react';

type StudioFullscreenMode = 'workspace' | 'stage';

export function useStudioFullscreen(root: RefObject<HTMLElement | null>) {
  const [mode, setMode] = useState<StudioFullscreenMode>();
  const [fallback, setFallback] = useState(false);
  const owner = useRef<HTMLElement | undefined>(undefined);
  const previousFocus = useRef<HTMLElement | undefined>(undefined);

  function restore() {
    owner.current = undefined;
    setMode(undefined);
    setFallback(false);
    const previous = previousFocus.current;
    previousFocus.current = undefined;
    requestAnimationFrame(() => {
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    });
  }

  async function enter(next: StudioFullscreenMode) {
    const element = root.current;
    if (!element || owner.current) return;
    owner.current = element;
    const active = document.activeElement;
    previousFocus.current = active instanceof HTMLElement ? active : undefined;
    setMode(next);
    try {
      await element.requestFullscreen();
      if (!element.isConnected && document.fullscreenElement === element)
        await document.exitFullscreen();
    } catch {
      if (owner.current === element && element.isConnected) setFallback(true);
    }
  }

  function exit() {
    if (owner.current && document.fullscreenElement === owner.current) {
      void document.exitFullscreen().catch(restore);
    } else restore();
  }

  useEffect(() => {
    if (!mode || fallback) return;
    const changed = () => {
      if (owner.current && !document.fullscreenElement) restore();
    };
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, [mode, fallback]);

  useEffect(() => {
    if (!fallback) return;
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      restore();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [fallback]);

  return { mode, fallback, enter, exit };
}
