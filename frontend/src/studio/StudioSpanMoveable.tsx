import { useId } from 'react';
import type { ScoreSpan } from './document';
import type { StudioScoreSpanChange } from './score-authoring';
import { useStudioDraftSave } from './useStudioDraftSave';

export function StudioSpanMoveable({
  span,
  sceneId,
  onEditSpans,
  disabled,
  inspector,
  rangePending,
}: {
  span: ScoreSpan;
  sceneId: string;
  onEditSpans: (change: StudioScoreSpanChange) => Promise<void>;
  disabled?: boolean;
  inspector?: boolean;
  rangePending?: boolean;
}) {
  const { alert, error, save, saving } = useStudioDraftSave('Could not save Moveable.');
  const hint = useId();
  const { id, channelId, firstFrame, endFrame } = span;
  const description = rangePending
    ? 'Apply the range first.'
    : `Drag on Stage during playback, frames ${firstFrame}–${endFrame - 1}.`;
  return (
    <>
      <label className="check-field" title={description}>
        <input
          type="checkbox"
          checked={span.moveable === true}
          aria-describedby={inspector ? hint : undefined}
          disabled={disabled || rangePending || saving}
          onChange={(event) => {
            const moveable = event.currentTarget.checked;
            void save(
              () =>
                onEditSpans({
                  kind: 'range',
                  sceneId,
                  originals: [span],
                  edits: [{ spanId: id, channelId, firstFrame, endFrame, moveable }],
                }),
              () => {},
            );
          }}
        />
        Moveable
      </label>
      {inspector && (
        <p id={hint}>
          {description} Physics, position bindings and position keys take priority. Editable text
          uses the pointer for typing.
        </p>
      )}
      {error && (
        <p className="studio-score-error" role="alert" ref={alert} tabIndex={-1}>
          {error}
        </p>
      )}
    </>
  );
}
