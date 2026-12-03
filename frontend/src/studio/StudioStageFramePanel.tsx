import { useState } from 'react';
import { Field } from '../components/Field';
import { studioStageFrameMaxPixels, type StudioStageFrame } from './document';

const defaultFrame: StudioStageFrame = {
  widthPx: 1280,
  heightPx: 720,
  background: 'transparent',
};

export function StudioStageFramePanel({
  frame,
  disabled,
  error,
  onChange,
}: {
  frame?: StudioStageFrame;
  disabled: boolean;
  error: string;
  onChange: (frame: StudioStageFrame | undefined) => void;
}) {
  const initial = frame ?? defaultFrame;
  const [background, setBackground] = useState(
    initial.background === 'transparent' ? 'transparent' : 'solid',
  );

  return (
    <form
      className="studio-stage-frame-panel"
      aria-label="Stage frame"
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled) return;
        const fields = new FormData(event.currentTarget);
        onChange({
          widthPx: Number(fields.get('width')),
          heightPx: Number(fields.get('height')),
          background: background === 'solid' ? String(fields.get('color')) : 'transparent',
        });
      }}
    >
      <h3>Presentation frame</h3>
      <div className="field-row">
        <Field title="Frame width (px)">
          <input
            type="number"
            name="width"
            defaultValue={initial.widthPx}
            min={1}
            max={studioStageFrameMaxPixels}
            step={1}
            required
            disabled={disabled}
          />
        </Field>
        <Field title="Frame height (px)">
          <input
            type="number"
            name="height"
            defaultValue={initial.heightPx}
            min={1}
            max={studioStageFrameMaxPixels}
            step={1}
            required
            disabled={disabled}
          />
        </Field>
      </div>
      <Field title="Background">
        <select
          value={background}
          disabled={disabled}
          onChange={(event) => setBackground(event.currentTarget.value)}
        >
          <option value="transparent">Transparent</option>
          <option value="solid">Solid color</option>
        </select>
      </Field>
      <div hidden={background !== 'solid'}>
        <Field title="Background color">
          <input
            type="color"
            name="color"
            defaultValue={initial.background === 'transparent' ? '#ffffff' : initial.background}
            disabled={disabled}
          />
        </Field>
      </div>
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      <div className="studio-stage-frame-actions">
        <button type="submit" disabled={disabled}>
          {frame ? 'Save frame' : 'Create frame'}
        </button>
        {frame && (
          <button type="button" disabled={disabled} onClick={() => onChange(undefined)}>
            Remove frame
          </button>
        )}
      </div>
    </form>
  );
}
