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

  async function enter(next: StudioFullscreenMode, invoker: HTMLElement) {
    const workspace = root.current;
    if (!workspace || owner.current || document.fullscreenElement) return;
    // Both Studio fullscreen modes keep the site header inside the fullscreen element.
    const element = workspace.ownerDocument.body;
    owner.current = element;
    previousFocus.current = invoker;
    setMode(next);
    try {
      await element.requestFullscreen();
      if (!workspace.isConnected && document.fullscreenElement === element)
        await document.exitFullscreen();
    } catch {
      if (owner.current === element && workspace.isConnected) setFallback(true);
    }
  }

  function ownsNativeFullscreen() {
    return !!owner.current && document.fullscreenElement === owner.current;
  }

  function exit() {
    if (ownsNativeFullscreen()) {
      void document.exitFullscreen().catch(restore);
    } else restore();
  }

  useEffect(() => {
    return () => {
      const element = owner.current;
      owner.current = undefined;
      if (element && document.fullscreenElement === element)
        void document.exitFullscreen().catch(() => {});
    };
  }, []);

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
      if (event.key !== 'Escape' || event.defaultPrevented || event.repeat || event.isComposing)
        return;
      // The focused modal owns Escape even when its window listener was registered later.
      if (event.target instanceof Element && event.target.closest('[aria-modal="true"]')) return;
      if (CSS.supports('selector(:popover-open)') && document.querySelector(':popover-open'))
        return;
      event.preventDefault();
      event.stopPropagation();
      restore();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [fallback]);

  return { mode, fallback, enter, exit, ownsNativeFullscreen };
}
