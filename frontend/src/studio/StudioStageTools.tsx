import { Circle, MousePointer2, PanelTop, Square, Type } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import type { StudioShape } from './physics-authoring';

export type StudioStageTool = StudioShape | 'text' | 'button';

export function StudioStageTools({
  shape,
  disabled,
  onChange,
}: {
  shape?: StudioStageTool | 'distort';
  disabled: boolean;
  onChange: (shape: StudioStageTool | 'distort' | undefined) => void;
}) {
  const rail = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const palette = rail.current;
    if (!palette) return;
    const focused = palette.ownerDocument.activeElement;
    const tool =
      !shape && focused instanceof HTMLButtonElement && palette.contains(focused)
        ? focused
        : palette.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if (!tool) return;
    const top = tool.offsetTop;
    const bottom = top + tool.offsetHeight;
    if (top < palette.scrollTop) palette.scrollTop = top;
    else if (bottom > palette.scrollTop + palette.clientHeight)
      palette.scrollTop = bottom - palette.clientHeight;
  }, [shape]);

  return (
    <div ref={rail} className="studio-stage-tools" role="group" aria-label="Stage tools">
      <button
        type="button"
        aria-label="Select and move"
        aria-keyshortcuts="V Escape"
        title="Select and move (V)"
        aria-pressed={!shape}
        onClick={() => onChange(undefined)}
      >
        <MousePointer2 size={17} aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label="Draw rectangle"
        title="Draw rectangle (U, Shift+U to switch shape)"
        aria-pressed={shape === 'rectangle'}
        disabled={disabled}
        onClick={() => onChange('rectangle')}
      >
        <Square size={17} aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label="Draw circle"
        title="Draw circle (U, Shift+U to switch shape)"
        aria-pressed={shape === 'circle'}
        disabled={disabled}
        onClick={() => onChange('circle')}
      >
        <Circle size={17} aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label="Add text"
        aria-keyshortcuts="T"
        title="Add text (T)"
        aria-pressed={shape === 'text'}
        disabled={disabled}
        onClick={() => onChange('text')}
      >
        <Type size={17} aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label="Add button"
        title="Add button"
        aria-pressed={shape === 'button'}
        disabled={disabled}
        onClick={() => onChange('button')}
      >
        <PanelTop size={17} aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label="Distort corners"
        title="Distort corners · Drag a corner or use the arrow keys"
        aria-pressed={shape === 'distort'}
        disabled={disabled}
        onClick={() => onChange(shape === 'distort' ? undefined : 'distort')}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M7 6 18 4M20 6 18 18M16 20 5 18M3 16 5 8" />
          <path d="M3 4h4v4H3zM18 2h4v4h-4zM16 18h4v4h-4zM1 16h4v4H1z" />
        </svg>
      </button>
    </div>
  );
}
