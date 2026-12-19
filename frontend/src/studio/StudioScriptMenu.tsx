import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import './script-menu.css';

export interface StudioScriptMenuAnchor {
  control: HTMLElement;
  left: number;
  top: number;
}

export function scriptMenuAnchor(
  control: HTMLElement,
  position?: { clientX: number; clientY: number },
): StudioScriptMenuAnchor {
  const bounds = control.getBoundingClientRect();
  return {
    control,
    left: position?.clientX ?? bounds.left,
    top: position?.clientY ?? bounds.bottom,
  };
}

export interface StudioContextMenuItem {
  label: string;
  disabled?: boolean;
  keyShortcuts?: string;
  shortcutHint?: string;
  choose: () => void;
}

export function StudioContextMenu({
  anchor,
  label,
  close,
  items,
  scoreClipboardScope,
}: {
  anchor: StudioScriptMenuAnchor;
  label: string;
  close: () => void;
  items: readonly StudioContextMenuItem[];
  scoreClipboardScope?: { copy: boolean; paste: boolean };
}) {
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = menu.current;
    if (!element) return;
    const origin = anchor.control.getBoundingClientRect();
    const place = () => {
      const { width, height } = element.getBoundingClientRect();
      const current = anchor.control.getBoundingClientRect();
      const x = anchor.left + current.left - origin.left;
      const y = anchor.top + current.top - origin.top;
      element.style.left = `${Math.max(4, Math.min(x, window.innerWidth - width - 4))}px`;
      element.style.top = `${Math.max(4, Math.min(y, window.innerHeight - height - 4))}px`;
    };
    place();
    const first =
      element.querySelector<HTMLButtonElement>('button:not([aria-disabled="true"])') ??
      element.querySelector('button');
    first?.focus({ preventScroll: true });
    window.addEventListener('scroll', place, true);
    return () => window.removeEventListener('scroll', place, true);
  }, [anchor]);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !menu.current?.contains(event.target) &&
        !anchor.control.contains(event.target)
      )
        close();
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('resize', close);
    };
  }, [anchor, close]);
  return createPortal(
    <div
      ref={menu}
      className="toolbar-menu-panel studio-script-menu"
      role="menu"
      aria-label={label}
      data-score-clipboard-copy={scoreClipboardScope?.copy || undefined}
      data-score-clipboard-paste={scoreClipboardScope?.paste || undefined}
      onBlur={(event) => {
        if (
          !event.currentTarget.contains(event.relatedTarget) &&
          !anchor.control.contains(event.relatedTarget)
        )
          close();
      }}
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close();
          anchor.control.focus({ preventScroll: true });
          return;
        }
        const buttons = Array.from(event.currentTarget.querySelectorAll('button'));
        const index = buttons.findIndex((button) => button === event.target);
        const next = {
          ArrowUp: buttons.at(index - 1),
          ArrowDown: buttons[(index + 1) % buttons.length],
          Home: buttons[0],
          End: buttons.at(-1),
        }[event.key];
        if (!next) return;
        event.preventDefault();
        event.stopPropagation();
        next.focus({ preventScroll: true });
      }}
    >
      {items.map(({ label: itemLabel, disabled, keyShortcuts, shortcutHint, choose }) => (
        <button
          key={itemLabel}
          type="button"
          role="menuitem"
          aria-disabled={disabled || undefined}
          aria-keyshortcuts={keyShortcuts}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            if (disabled) return;
            close();
            anchor.control.focus({ preventScroll: true });
            choose();
          }}
        >
          {itemLabel}
          {shortcutHint && <kbd aria-hidden="true">{shortcutHint}</kbd>}
        </button>
      ))}
    </div>,
    document.fullscreenElement ?? document.body,
  );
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
  return (
    <StudioContextMenu
      anchor={anchor}
      label={label}
      close={close}
      items={[{ label: 'Script', choose: open }]}
    />
  );
}
