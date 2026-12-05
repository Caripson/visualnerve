import { Circle, MousePointer2, PanelTop, Square, Type } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import type { StudioShape } from './physics-authoring';

export type StudioStageTool = StudioShape | 'text' | 'button';

export function StudioStageTools({
  shape,
  disabled,
  canPlaceContent,
  buttonEnabled,
  onChange,
}: {
  shape?: StudioStageTool;
  disabled: boolean;
  canPlaceContent: boolean;
  buttonEnabled: boolean;
  onChange: (shape: StudioStageTool | undefined) => void;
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
        disabled={disabled || !canPlaceContent}
        onClick={() => onChange('text')}
      >
        <Type size={17} aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label="Add button"
        title={buttonEnabled ? 'Add button' : 'Add a Score marker to create a button'}
        aria-pressed={shape === 'button'}
        disabled={disabled || !canPlaceContent || !buttonEnabled}
        onClick={() => onChange('button')}
      >
        <PanelTop size={17} aria-hidden="true" />
      </button>
    </div>
  );
}
