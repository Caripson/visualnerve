import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import './script-menu.css';

export interface StudioScriptMenuAnchor {
  control: HTMLButtonElement;
  left: number;
  top: number;
}

export function scriptMenuAnchor(
  control: HTMLButtonElement,
  position?: { clientX: number; clientY: number },
): StudioScriptMenuAnchor {
  const bounds = control.getBoundingClientRect();
  return {
    control,
    left: position?.clientX ?? bounds.left,
    top: position?.clientY ?? bounds.bottom,
  };
}

export function StudioScriptMenu({
  anchor,
  label,
  close,
  open,
}: {
  anchor: StudioScriptMenuAnchor;
  label: string;
  close: () => void;
  open: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = menu.current;
    if (!element) return;
    const { width, height } = element.getBoundingClientRect();
    element.style.left = `${Math.max(4, Math.min(anchor.left, window.innerWidth - width - 4))}px`;
    element.style.top = `${Math.max(4, Math.min(anchor.top, window.innerHeight - height - 4))}px`;
    element.querySelector('button')?.focus({ preventScroll: true });
  }, [anchor]);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !menu.current?.contains(event.target)) close();
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [close]);
  return createPortal(
    <div
      ref={menu}
      className="toolbar-menu-panel studio-script-menu"
      role="menu"
      aria-label={label}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        close();
        anchor.control.focus({ preventScroll: true });
      }}
    >
      <button
        type="button"
        role="menuitem"
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => {
          close();
          open();
        }}
      >
        Script
      </button>
    </div>,
    document.fullscreenElement ?? document.body,
  );
}
