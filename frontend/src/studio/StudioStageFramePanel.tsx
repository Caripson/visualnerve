import { Link2, RotateCcw, Trash2, Unlink2 } from 'lucide-react';
import { useId, useRef, useState } from 'react';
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
type FrameSize = { width: number; height: number };

function validPixels(value: number) {
  return Number.isInteger(value) && value >= 1 && value <= studioStageFrameMaxPixels;
}

function aspectLabel({ width, height }: FrameSize) {
  let a = width;
  let b = height;
  while (b) [a, b] = [b, a % b];
  return `${width / a}:${height / a}`;
}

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
  const [link, setLink] = useState<{ frame: StudioStageFrame; ratio: FrameSize }>();
  const sizeHint = useId();
  const widthInput = useRef<HTMLInputElement>(null);
  const { alert, clearError, error, save, saving } = useStudioDraftSave(
    'The Stage frame could not be saved.',
  );
  const expected = draft ? draft.expected : frame;
  const saved = expected ?? defaultStudioStageFrame;
  const values = draft?.values ?? frameValues(saved);
  const unavailable = disabled || saving;
  const width = Number(values.width);
  const height = Number(values.height);
  const valid = validPixels(width) && validPixels(height);
  // Keep the original proportion across rounded edits and saves. A different
  // saved size from undo or another tab supplies a fresh proportion.
  const ratio =
    link &&
    (link.frame.widthPx === saved.widthPx && link.frame.heightPx === saved.heightPx
      ? link.ratio
      : { width: saved.widthPx, height: saved.heightPx });
  const rounded = ratio && width * ratio.height !== height * ratio.width;
  const LinkIcon = link ? Link2 : Unlink2;

  function update(changes: Partial<FrameValues>) {
    setDraft({ expected, values: { ...values, ...changes } });
  }

  function resize(axis: keyof FrameSize, value: string) {
    const changes: Partial<FrameValues> = { [axis]: value };
    const pixels = Number(value);
    if (ratio && validPixels(pixels)) {
      const other = axis === 'width' ? 'height' : 'width';
      changes[other] = String(Math.round((pixels * ratio[other]) / ratio[axis]));
    }
    update(changes);
  }

  function submit(next: StudioStageFrame | undefined) {
    if (unavailable || (next && !valid)) return;
    setDraft({ expected, values });
    void save(
      () => onSave(expected, next),
      () => {
        setDraft(undefined);
        setLink(next && ratio ? { frame: next, ratio } : undefined);
      },
    );
  }

  return (
    <form
      className="studio-stage-frame-panel"
      aria-label="Stage frame"
      onSubmit={(event) => {
        event.preventDefault();
        submit({
          widthPx: width,
          heightPx: height,
          background: values.background === 'solid' ? values.color : 'transparent',
        });
      }}
    >
      <h3>Presentation frame</h3>
      <p className="muted">
        Resizing changes only the frame. Sprites stay in place. Check cropping in Preview Stage.
      </p>
      <div className="studio-stage-frame-size">
        <Field title="Frame width (px)">
          <input
            ref={widthInput}
            type="number"
            value={values.width}
            onChange={(event) => resize('width', event.currentTarget.value)}
            aria-describedby={sizeHint}
            min={1}
            max={studioStageFrameMaxPixels}
            step={1}
            required
            disabled={unavailable}
          />
        </Field>
        <button
          type="button"
          className={`studio-action-icon${link ? ' active' : ''}`}
          aria-label="Lock frame aspect ratio"
          aria-pressed={!!link}
          aria-describedby={sizeHint}
          title={link ? 'Unlock frame aspect ratio' : 'Lock frame aspect ratio'}
          disabled={unavailable || (!link && !valid)}
          onClick={() => setLink(link ? undefined : { frame: saved, ratio: { width, height } })}
        >
          <LinkIcon size={16} aria-hidden="true" />
        </button>
        <Field title="Frame height (px)">
          <input
            type="number"
            value={values.height}
            onChange={(event) => resize('height', event.currentTarget.value)}
            aria-describedby={sizeHint}
            min={1}
            max={studioStageFrameMaxPixels}
            step={1}
            required
            disabled={unavailable}
          />
        </Field>
      </div>
      <p id={sizeHint} className="muted" aria-live="polite" aria-atomic="true">
        {!valid
          ? `Use whole pixels from 1 to ${studioStageFrameMaxPixels} for both dimensions.`
          : ratio
            ? `Linked ${aspectLabel(ratio)} · ${rounded ? 'Rounded to ' : ''}${width} × ${height} px`
            : `Aspect ratio ${aspectLabel({ width, height })}`}
      </p>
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
              setLink(undefined);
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
