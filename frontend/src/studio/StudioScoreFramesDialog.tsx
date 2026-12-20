import { useState } from 'react';
import { Modal } from '../components/Modal';
import type { StudioFrameAction, StudioFrameEffect, StudioFrameSelection } from './score-frames';
import type { FrameDraft, LoopFrames } from './StudioScoreFrames';

type Action = StudioFrameAction['kind'] | 'loop';
const labels: Record<Action, string> = {
  copy: 'Copy Frames',
  cut: 'Cut Frames',
  delete: 'Delete Frames',
  insert: 'Insert Frames',
  paste: 'Paste Frames',
  loop: 'Loop selected frames',
};

const effectNames: Record<StudioFrameEffect, string> = {
  markers: 'Markers',
  cue: 'Cues',
  frameCode: 'Frame code',
  tempo: 'Tempo',
  palette: 'Palette',
  transition: 'Transitions',
  audio: 'Audio',
};

function hint(kind: Action, whole: boolean, shift: boolean, truncate: boolean) {
  switch (kind) {
    case 'loop':
      return 'Start playback and repeat this range across all rows. The movie stays unchanged.';
    case 'copy':
      return whole
        ? 'Includes hidden channels, sounds, scripts and effects.'
        : 'Copies only the selected rows, including hidden ones.';
    case 'insert':
      return 'Sprites extend across the inserted frames. Audio, video and Film Loops pause for the gap.';
    case 'paste':
      if (truncate)
        return 'Pasting stops at the first occupied frame in any destination row or at the end of the scene.';
      return shift
        ? 'Later frames move to make room.'
        : 'Existing content in the destination range will be overwritten.';
    default:
      return shift
        ? 'Later frames move to close the gap.'
        : 'The selected cells will be cleared. Later frames stay in place.';
  }
}

function frameField(
  label: string,
  value: string,
  set: (next: string) => void,
  saving: boolean,
  min: number,
  max?: number,
) {
  return (
    <label className="field">
      {label}
      <input
        type="number"
        min={min}
        max={max}
        required
        readOnly={saving}
        value={value}
        onChange={(event) => set(event.target.value)}
      />
    </label>
  );
}

export default function StudioScoreFramesDialog({
  initial,
  effectRows,
  onLoopFrames,
  currentFrameCount,
  close,
}: {
  initial: FrameDraft;
  effectRows: readonly StudioFrameEffect[];
  onLoopFrames?: LoopFrames;
  currentFrameCount: number;
  close: () => void;
}) {
  const { sceneId, channels, clipboard, edit } = initial;
  const [kind, setKind] = useState<Action>('copy');
  // Edits use the reviewed scene revision. Playback follows the current scene.
  const loop = kind === 'loop';
  const frameCount = loop ? currentFrameCount : initial.frameCount;
  const [whole, setWhole] = useState(initial.firstRow === undefined);
  const [first, setFirst] = useState(String(initial.firstFrame));
  const [last, setLast] = useState(String(initial.lastFrame));
  const [insertCount, setInsertCount] = useState(
    String(initial.lastFrame - initial.firstFrame + 1),
  );
  const [shift, setShift] = useState(true);
  const [fitEmpty, setFitEmpty] = useState(false);
  const effects = effectRows.length;
  const [firstRow, setFirstRow] = useState(initial.firstRow ?? (channels.length ? effects : 0));
  const [lastRow, setLastRow] = useState(initial.lastRow ?? firstRow);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const paste = kind === 'paste';
  const truncate = paste && !shift && fitEmpty;
  const insert = kind === 'insert';
  const targetChannel = paste && clipboard && !clipboard.whole && clipboard.channelCount > 0;
  const maxFirst = frameCount - (paste && shift ? 0 : 1);
  const count = paste
    ? (clipboard?.count ?? 0)
    : insert
      ? Number(insertCount)
      : Number(last) - Number(first) + 1;
  const [destination, setDestination] = useState<number>();
  const destIndex = destination ?? Math.max(0, firstRow - effects);
  const frame = Number(first);
  const displayCount = truncate ? Math.min(count, frameCount - frame) : count;
  const totalRows = lastRow - firstRow + 1;
  const rowsLabel =
    paste && !clipboard?.whole
      ? 'Copied rows'
      : paste || whole || loop
        ? 'All rows'
        : totalRows === 1
          ? '1 row'
          : `${totalRows} rows`;
  function issue() {
    if (loop && !onLoopFrames && !saving) return 'Loop playback is unavailable.';
    if (!first || !Number.isSafeInteger(frame) || frame < 0 || frame > maxFirst)
      return `Choose a frame from 0 to ${maxFirst}.`;
    if (insert && (!Number.isSafeInteger(count) || count <= 0))
      return 'Enter a positive whole number of frames.';
    if (
      !insert &&
      !paste &&
      (!last || !Number.isSafeInteger(count) || count <= 0 || Number(last) >= frameCount)
    )
      return `Choose a last frame from ${first} to ${frameCount - 1}.`;
    if (paste && !clipboard) return 'Copy or cut frames first.';
    if (paste && !shift && !truncate && frame + count > frameCount)
      return 'The copied frames do not fit. Paste earlier, shift later frames or fit empty frames only.';
    if (targetChannel && clipboard && destIndex + clipboard.channelCount > channels.length)
      return 'Choose a destination with enough sprite channels.';
    return '';
  }
  const validation = issue();
  const rowOptions = (
    <>
      <optgroup label="Effects">
        {effectRows.map((effect, i) => (
          <option key={effect} value={i}>
            {effectNames[effect]}
          </option>
        ))}
      </optgroup>
      {!!channels.length && (
        <optgroup label="Sprite channels">
          {channels.map(({ id, name }, i) => (
            <option key={id} value={i + effects}>
              {name}
            </option>
          ))}
        </optgroup>
      )}
    </>
  );
  const submit = async () => {
    if (saving || validation) return;
    const selection: StudioFrameSelection = {
      sceneId,
      firstFrame: frame,
      endFrame: insert ? frame + 1 : Number(last) + 1,
    };
    if (!whole && !paste && !loop) {
      if (firstRow < effects) selection.effects = effectRows.slice(firstRow, lastRow + 1);
      if (lastRow >= effects)
        selection.channelIds = channels
          .slice(Math.max(firstRow - effects, 0), lastRow - effects + 1)
          .map(({ id }) => id);
    }
    setSaving(true);
    setError('');
    try {
      if (loop) await onLoopFrames!(selection);
      else if (paste)
        await edit({
          kind: 'paste',
          sceneId,
          frame,
          shift,
          ...(truncate ? { truncate: true } : {}),
          ...(targetChannel ? { channelId: channels[destIndex].id } : {}),
        });
      else if (insert) await edit({ kind: 'insert', selection, count });
      else await edit({ kind, selection, shift: kind === 'copy' || shift });
      close();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Could not edit these frames.');
      setSaving(false);
    }
  };
  return (
    <Modal title="Edit Score frames" close={close} dismissible={!saving}>
      <form
        noValidate
        onChange={() => setError('')}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="field-row">
          <label className="field">
            Frame action
            <select
              data-modal-initial-focus
              value={kind}
              disabled={saving}
              onChange={(event) => setKind(event.target.value as Action)}
            >
              {Object.entries(labels)
                .filter(([id]) => id !== 'loop' || !!onLoopFrames || loop)
                .map(([id, label]) => (
                  <option key={id} value={id} disabled={id === 'paste' && !clipboard}>
                    {label}
                  </option>
                ))}
            </select>
          </label>
          {!paste && !loop && (
            <label className="field">
              Frame scope
              <select
                value={whole ? 'whole' : 'rows'}
                disabled={saving}
                onChange={(event) => setWhole(event.target.value === 'whole')}
              >
                <option value="whole">Whole frames</option>
                <option value="rows">Selected rows</option>
              </select>
            </label>
          )}
        </div>
        <div className="field-row">
          {frameField(
            paste ? 'Paste at frame' : insert ? 'After frame' : 'First frame',
            first,
            setFirst,
            saving,
            0,
            maxFirst,
          )}
          {insert
            ? frameField('Number of frames', insertCount, setInsertCount, saving, 1)
            : !paste && frameField('Last frame', last, setLast, saving, frame, frameCount - 1)}
          {targetChannel && (
            <label className="field">
              First destination channel
              <select
                value={destIndex}
                disabled={saving}
                onChange={(event) => setDestination(Number(event.target.value))}
              >
                {channels.map(({ id, name }, i) => (
                  <option key={id} value={i}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {!paste && !loop && !whole && (
          <div className="field-row">
            <label className="field">
              First row
              <select
                value={firstRow}
                disabled={saving}
                onChange={(event) => {
                  const row = Number(event.target.value);
                  setFirstRow(row);
                  setLastRow(Math.max(row, lastRow));
                }}
              >
                {rowOptions}
              </select>
            </label>
            <label className="field">
              Last row
              <select
                value={lastRow}
                disabled={saving}
                onChange={(event) => {
                  const row = Number(event.target.value);
                  setLastRow(row);
                  setFirstRow(Math.min(row, firstRow));
                }}
              >
                {rowOptions}
              </select>
            </label>
          </div>
        )}
        {kind !== 'copy' && !insert && !loop && (
          <label className="check-field">
            <input
              type="checkbox"
              checked={shift}
              disabled={saving}
              onChange={(event) => setShift(event.target.checked)}
            />
            Shift later frames
          </label>
        )}
        {paste && !shift && (
          <label className="check-field">
            <input
              type="checkbox"
              checked={fitEmpty}
              disabled={saving}
              onChange={(event) => setFitEmpty(event.target.checked)}
            />
            Fit empty frames only
          </label>
        )}
        {!validation && (
          <p role="status" className="studio-score-frame-summary">
            <strong>
              {truncate && 'Up to '}
              {displayCount} {displayCount === 1 ? 'frame' : 'frames'} · {rowsLabel}
            </strong>
            {hint(kind, whole, shift, truncate)}
          </p>
        )}
        {(validation || error) && (
          <p className="form-error" role="alert">
            {validation || error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" disabled={saving} onClick={close}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!!validation || saving}>
            {labels[kind]}
          </button>
        </div>
      </form>
    </Modal>
  );
}
