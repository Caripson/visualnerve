import { RotateCcw, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { Field } from '../components/Field';
import { studioStageFrameMaxPixels, type StudioStageFrame } from './document';
import { defaultStudioStageFrame } from './stage-frame-authoring';
import { useStudioDraftSave } from './useStudioDraftSave';

function frameValues(frame: StudioStageFrame) {
  return {
    width: String(frame.widthPx),
    height: String(frame.heightPx),
    color: frame.background === 'transparent' ? '#ffffff' : frame.background,
    background: frame.background === 'transparent' ? 'transparent' : 'solid',
  };
}

type FrameValues = ReturnType<typeof frameValues>;

export function StudioStageFramePanel({
  frame,
  disabled,
  onSave,
}: {
  frame?: StudioStageFrame;
  disabled: boolean;
  onSave: (
    expected: StudioStageFrame | undefined,
    next: StudioStageFrame | undefined,
  ) => Promise<void>;
}) {
  const [draft, setDraft] = useState<{
    expected: StudioStageFrame | undefined;
    values: FrameValues;
  }>();
  const widthInput = useRef<HTMLInputElement>(null);
  const { alert, clearError, error, save, saving } = useStudioDraftSave(
    'The Stage frame could not be saved.',
  );
  const expected = draft ? draft.expected : frame;
  const values = draft?.values ?? frameValues(frame ?? defaultStudioStageFrame);
  const unavailable = disabled || saving;

  function update(changes: Partial<FrameValues>) {
    setDraft({ expected, values: { ...values, ...changes } });
  }

  function submit(next: StudioStageFrame | undefined) {
    if (unavailable) return;
    setDraft({ expected, values });
    void save(
      () => onSave(expected, next),
      () => setDraft(undefined),
    );
  }

  return (
    <form
      className="studio-stage-frame-panel"
      aria-label="Stage frame"
      onSubmit={(event) => {
        event.preventDefault();
        submit({
          widthPx: Number(values.width),
          heightPx: Number(values.height),
          background: values.background === 'solid' ? values.color : 'transparent',
        });
      }}
    >
      <h3>Presentation frame</h3>
      <div className="field-row">
        <Field title="Frame width (px)">
          <input
            ref={widthInput}
            type="number"
            value={values.width}
            onChange={(event) => update({ width: event.currentTarget.value })}
            min={1}
            max={studioStageFrameMaxPixels}
            step={1}
            required
            disabled={unavailable}
          />
        </Field>
        <Field title="Frame height (px)">
          <input
            type="number"
            value={values.height}
            onChange={(event) => update({ height: event.currentTarget.value })}
            min={1}
            max={studioStageFrameMaxPixels}
            step={1}
            required
            disabled={unavailable}
          />
        </Field>
      </div>
      <Field title="Background">
        <select
          value={values.background}
          disabled={unavailable}
          onChange={(event) => update({ background: event.currentTarget.value })}
        >
          <option value="transparent">Transparent</option>
          <option value="solid">Solid color</option>
        </select>
      </Field>
      <div hidden={values.background !== 'solid'}>
        <Field title="Background color">
          <input
            type="color"
            value={values.color}
            onChange={(event) => update({ color: event.currentTarget.value })}
            disabled={unavailable}
          />
        </Field>
      </div>
      {error && (
        <p ref={alert} className="notice" role="alert" tabIndex={-1}>
          {error}
        </p>
      )}
      <div className="studio-stage-frame-actions">
        <button type="submit" disabled={unavailable}>
          {expected ? 'Save frame' : 'Create frame'}
        </button>
        {expected && (
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Remove frame"
            title="Remove frame"
            disabled={unavailable}
            onClick={() => submit(undefined)}
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
        )}
        {draft && (
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Discard Stage frame draft"
            title="Discard Stage frame draft"
            disabled={unavailable}
            onClick={() => {
              setDraft(undefined);
              clearError();
              widthInput.current?.focus();
            }}
          >
            <RotateCcw size={14} aria-hidden="true" />
          </button>
        )}
        {saving && <span role="status">Saving Stage frame…</span>}
      </div>
    </form>
  );
}
