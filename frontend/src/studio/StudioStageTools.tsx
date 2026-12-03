import { Circle, MousePointer2, Square } from 'lucide-react';
import type { StudioShape } from './physics-authoring';

export function StudioStageTools({
  shape,
  disabled,
  onChange,
}: {
  shape?: StudioShape;
  disabled: boolean;
  onChange: (shape: StudioShape | undefined) => void;
}) {
  return (
    <div className="studio-stage-tools" role="group" aria-label="Stage tools">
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
    </div>
  );
}
