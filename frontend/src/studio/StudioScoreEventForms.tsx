import { Trash2 } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { isBehaviorMessageName } from '../behaviors/language';
import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import { Modal } from '../components/Modal';
import type { Scene, StudioAudioClip } from './document';
import type { ScoreEntryEdit } from './score-authoring';
import type { StudioMarker, StudioScoreCue } from './score-runtime';
import { useStudioDraftSave } from './useStudioDraftSave';

export function parseScoreFrame(value: FormDataEntryValue | null, frameCount: number) {
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  const frame = Number(value);
  return Number.isSafeInteger(frame) && frame >= 0 && frame < frameCount ? frame : undefined;
}

export function scoreMarkerLabel(
  marker: StudioMarker,
  scenes: ReadonlyMap<string, Scene>,
  sceneId: string,
) {
  const prefix =
    marker.sceneId === sceneId ? '' : `${scenes.get(marker.sceneId)?.name ?? 'Scene'} · `;
  return `${prefix}${marker.name} · frame ${marker.frame}`;
}

interface ScoreEventActionsOptions {
  dialog?: boolean;
  onClose?: () => void;
  onRemove?: () => void;
}

function ScoreEventActions({
  kind,
  editing,
  dialog,
  onClose,
  onRemove,
  submitDisabled,
}: ScoreEventActionsOptions & {
  kind: 'marker' | 'cue' | 'audio clip';
  editing: boolean;
  submitDisabled?: boolean;
}) {
  const removeLabel = `Remove ${kind}`;
  const save = (
    <button className={dialog ? 'primary' : undefined} type="submit" disabled={submitDisabled}>
      {editing ? `Save ${kind}` : `Add ${kind}`}
    </button>
  );
  if (!dialog)
    return (
      <>
        {save}
        {onClose && (
          <button type="button" onClick={onClose}>
            {editing ? `Close ${kind} editor` : 'Cancel'}
          </button>
        )}
      </>
    );
  return (
    <div className="modal-actions">
      {onRemove && (
        <button
          type="button"
          className="studio-action-icon danger"
          aria-label={removeLabel}
          title={removeLabel}
          onClick={onRemove}
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
      )}
      <button type="button" onClick={onClose}>
        Cancel
      </button>
      {save}
    </div>
  );
}

interface ScoreEntryFormOptions<Entry> {
  dialog?: boolean;
  dialogTitle?: string;
  onEdit: (edit: ScoreEntryEdit<Entry>) => Promise<void>;
  onClose?: () => void;
  onSaved?: (entry: Entry) => void;
  onRemoved?: () => void;
}

function ScoreEntryForm<Entry extends StudioMarker | StudioScoreCue>({
  kind,
  original,
  dialog,
  dialogTitle,
  onEdit,
  onClose,
  onSaved,
  onRemoved,
  prepare,
  validationError,
  submitDisabled,
  children,
}: ScoreEntryFormOptions<Entry> & {
  kind: 'marker' | 'cue';
  original?: Entry;
  prepare: (values: FormData, id: string) => Entry | undefined;
  validationError: string;
  submitDisabled?: boolean;
  children: ReactNode;
}) {
  const { alert, error, save, saving } = useScoreDraftSave();
  const entryId = useRef<string>(undefined);
  const action = original ? 'Edit' : 'Add';
  const form = (
    <form
      aria-label={`${action} Score ${kind}`}
      aria-busy={saving || undefined}
      onSubmit={(event) => {
        event.preventDefault();
        const id = original?.id ?? (entryId.current ??= crypto.randomUUID());
        const point = prepare(new FormData(event.currentTarget), id);
        if (point)
          void save(
            () => onEdit({ point, original }),
            () => {
              entryId.current = undefined;
              onSaved?.(point);
            },
          );
      }}
    >
      <fieldset className="studio-score-event-form studio-score-event-fields" disabled={saving}>
        {children}
        {(validationError || error) && (
          <p className="studio-score-error" role="alert" tabIndex={-1} ref={alert}>
            {validationError || error}
          </p>
        )}
        <ScoreEventActions
          kind={kind}
          editing={!!original}
          dialog={dialog}
          onClose={onClose}
          onRemove={
            original && onRemoved
              ? () => void save(() => onEdit({ original }), onRemoved)
              : undefined
          }
          submitDisabled={submitDisabled}
        />
      </fieldset>
    </form>
  );
  return dialog ? (
    <Modal
      title={dialogTitle ?? `${action} ${kind}`}
      className="studio-score-event-dialog"
      close={() => onClose?.()}
      dismissible={!saving}
    >
      {form}
    </Modal>
  ) : (
    form
  );
}

export function ScoreMarkerForm({
  scene,
  marker,
  initialFrame,
  ...options
}: {
  scene: Scene;
  marker?: StudioMarker;
  initialFrame?: number;
} & ScoreEntryFormOptions<StudioMarker>) {
  const [nameError, setNameError] = useState('');
  return (
    <ScoreEntryForm
      {...options}
      kind="marker"
      original={marker}
      validationError={nameError}
      prepare={(values, id) => {
        const enteredName = String(values.get('name') ?? '');
        const name = enteredName === marker?.name ? enteredName : enteredName.trim();
        const frame = parseScoreFrame(values.get('frame'), scene.frameCount);
        if (!name) setNameError('Enter a marker name.');
        else if (frame !== undefined) return { id, sceneId: scene.id, name, frame };
      }}
    >
      <label>
        Marker name
        <input
          required
          name="name"
          defaultValue={marker?.name}
          autoFocus={!!marker && !options.dialog}
          data-modal-initial-focus={options.dialog ? '' : undefined}
          onChange={() => setNameError('')}
        />
      </label>
      <label>
        Marker frame
        <input
          name="frame"
          type="number"
          min={0}
          max={scene.frameCount - 1}
          defaultValue={initialFrame ?? marker?.frame ?? 0}
          required
        />
      </label>
    </ScoreEntryForm>
  );
}

export function ScoreCueForm({
  scene,
  scenes,
  markers,
  cue,
  initialFrame,
  ...options
}: {
  scene: Scene;
  scenes: ReadonlyMap<string, Scene>;
  markers: readonly StudioMarker[];
  cue?: StudioScoreCue;
  initialFrame?: number;
} & ScoreEntryFormOptions<StudioScoreCue>) {
  const [kind, setKind] = useState<StudioScoreCue['action']['kind']>(cue?.action.kind ?? 'wait');
  const [signal, setSignal] = useState(cue?.action.kind === 'wait' ? cue.action.signal : '');
  const [markerId, setMarkerId] = useState(cue?.action.markerId ?? '');
  const [cueError, setCueError] = useState('');
  const missingMarker = !!markerId && !markers.some(({ id }) => id === markerId);
  return (
    <ScoreEntryForm
      {...options}
      kind="cue"
      original={cue}
      validationError={cueError}
      submitDisabled={kind !== 'wait' && !markers.length}
      prepare={(values, id) => {
        const frame = parseScoreFrame(values.get('frame'), scene.frameCount);
        if (frame === undefined) return;
        if (missingMarker || (kind !== 'wait' && !markerId)) {
          setCueError('Choose a saved destination marker.');
          return;
        }
        if (kind === 'wait' && !isBehaviorMessageName(signal)) {
          setCueError('Enter a valid signal name.');
          return;
        }
        const action =
          kind === 'wait'
            ? { kind, signal, ...(markerId ? { markerId } : {}) }
            : { kind, markerId };
        return { id, sceneId: scene.id, frame, action };
      }}
    >
      <label>
        Cue frame
        <input
          name="frame"
          type="number"
          min={0}
          max={scene.frameCount - 1}
          defaultValue={initialFrame ?? cue?.frame ?? 0}
          required
          autoFocus={!!cue && !options.dialog}
          data-modal-initial-focus={options.dialog ? '' : undefined}
        />
      </label>
      <label>
        Cue action
        <select
          value={kind}
          onChange={(event) => {
            setCueError('');
            setKind(event.target.value as StudioScoreCue['action']['kind']);
          }}
        >
          <option value="goto">Go to marker</option>
          <option value="loop">Loop to marker</option>
          <option value="wait">Wait for signal</option>
        </select>
      </label>
      {kind === 'wait' && (
        <label>
          Signal name
          <input
            name="signal"
            maxLength={BEHAVIOR_LIMITS.messageLength}
            value={signal}
            onChange={(event) => {
              setCueError('');
              setSignal(event.target.value);
            }}
            required
          />
        </label>
      )}
      <label>
        Cue destination
        <select
          name="marker"
          value={markerId}
          required={kind !== 'wait'}
          onChange={(event) => {
            setCueError('');
            setMarkerId(event.currentTarget.value);
          }}
        >
          <option value="">{kind === 'wait' ? 'Continue in this scene' : 'Choose marker'}</option>
          {missingMarker && <option value={markerId}>Missing marker</option>}
          {markers.map((marker) => (
            <option key={marker.id} value={marker.id}>
              {scoreMarkerLabel(marker, scenes, scene.id)}
            </option>
          ))}
        </select>
      </label>
    </ScoreEntryForm>
  );
}

export function useScoreDraftSave() {
  return useStudioDraftSave('The Score edit could not be saved.');
}

export function scoreRangeDraft(range: { firstFrame: number; endFrame: number }, offset = 0) {
  return {
    firstFrame: String(range.firstFrame),
    endFrame: String(range.endFrame),
    sourceIn: String(offset),
    // Keep an explicit out point only while editing it. Otherwise its value
    // follows the Score duration, including existing holds beyond the source.
    sourceOut: undefined as string | undefined,
  };
}

export function ScoreRangeFields({
  fields,
  frameCount,
  sourceFrames,
  offset = 0,
  audio = false,
  disabled,
  onChange,
}: {
  fields: ReturnType<typeof scoreRangeDraft>;
  frameCount: number;
  sourceFrames?: number;
  offset?: number;
  audio?: boolean;
  disabled?: boolean;
  onChange: (range: ReturnType<typeof scoreRangeDraft>) => void;
}) {
  const hint = useId();
  const start = Number(fields.sourceIn);
  const first = Number(fields.firstFrame);
  const end = Number(fields.endFrame);
  const sourceOut =
    fields.sourceOut ??
    (fields.sourceIn && fields.firstFrame && fields.endFrame && end > first
      ? String(start + (end - first))
      : '');
  const canTrim = fields.sourceIn !== '' && fields.firstFrame !== '';
  return (
    <>
      <label>
        {audio ? 'Audio first frame' : 'First frame'}
        <input
          name="firstFrame"
          type="number"
          min={0}
          max={frameCount - 1}
          required
          disabled={disabled}
          value={fields.firstFrame}
          data-modal-initial-focus={audio ? '' : undefined}
          onChange={(event) =>
            onChange({ ...fields, firstFrame: event.target.value, sourceOut: undefined })
          }
        />
      </label>
      <label>
        {audio ? 'Audio end frame (exclusive)' : 'End frame (exclusive)'}
        <input
          name="endFrame"
          type="number"
          min={1}
          max={frameCount}
          required
          disabled={disabled}
          value={fields.endFrame}
          onChange={(event) =>
            onChange({ ...fields, endFrame: event.target.value, sourceOut: undefined })
          }
        />
      </label>
      {sourceFrames !== undefined && (
        <>
          <label>
            Source in (frames)
            <input
              type="number"
              min={0}
              max={start === offset ? Math.max(offset, sourceFrames - 1) : sourceFrames - 1}
              required
              disabled={disabled}
              value={fields.sourceIn}
              aria-describedby={hint}
              title="Change the source start and keep the Score duration."
              onChange={(event) =>
                onChange({ ...fields, sourceIn: event.target.value, sourceOut: undefined })
              }
            />
          </label>
          <label>
            Source out (exclusive)
            <input
              type="number"
              min={fields.sourceOut === undefined ? undefined : start + 1}
              max={
                fields.sourceOut === undefined
                  ? undefined
                  : Math.min(sourceFrames, start + (frameCount - first))
              }
              required={fields.sourceOut !== undefined}
              disabled={disabled || !canTrim}
              value={sourceOut}
              aria-describedby={hint}
              title="Set the first source frame to skip. This adjusts the Score end."
              onChange={(event) => {
                const out = event.target.value;
                onChange({
                  ...fields,
                  sourceOut: out,
                  endFrame: out && String(first + (Number(out) - start)),
                });
              }}
            />
          </label>
          <span id={hint} className="studio-score-source-hint">
            {sourceFrames} frames · 30 fps
            {Number(sourceOut) > sourceFrames &&
              (fields.sourceOut !== undefined || (start !== offset && start >= sourceFrames)
                ? ' · Outside source'
                : audio
                  ? ' · Silent after source'
                  : ' · Holds final frame')}
          </span>
        </>
      )}
    </>
  );
}

export function ScoreAudioClipEditor({
  clip,
  frameCount,
  sourceFrames,
  onSave,
  onClose,
  onRemove,
}: {
  clip: StudioAudioClip;
  frameCount: number;
  sourceFrames?: number;
  onSave: (clip: StudioAudioClip) => Promise<void>;
  onClose: (removed?: boolean) => void;
  onRemove: () => Promise<void>;
}) {
  const { alert, error, save, saving } = useScoreDraftSave();
  const [fields, setFields] = useState(() => scoreRangeDraft(clip, clip.offsetFrames));
  return (
    <Modal
      title="Edit Score audio clip"
      className="studio-score-event-dialog"
      close={() => onClose()}
      dismissible={!saving}
    >
      <form
        aria-label="Score audio clip settings"
        aria-busy={saving || undefined}
        onSubmit={(event) => {
          event.preventDefault();
          if (!event.currentTarget.checkValidity()) return;
          const values = new FormData(event.currentTarget);
          const name = String(values.get('name'));
          const volume = Number(values.get('volume'));
          const edited = {
            ...clip,
            name: name === clip.name ? clip.name : name.trim(),
            firstFrame: Number(fields.firstFrame),
            endFrame: Number(fields.endFrame),
            volume: volume === clip.volume * 100 ? clip.volume : volume / 100,
          };
          if (Number(fields.sourceIn) === 0) delete edited.offsetFrames;
          else edited.offsetFrames = Number(fields.sourceIn);
          void save(
            () => onSave(edited),
            () => onClose(),
          );
        }}
      >
        <fieldset className="studio-score-event-form studio-score-event-fields" disabled={saving}>
          <label>
            Audio track name
            <input name="name" required defaultValue={clip.name} />
          </label>
          <div className="studio-score-audio-range">
            <ScoreRangeFields
              audio
              fields={fields}
              frameCount={frameCount}
              sourceFrames={sourceFrames}
              offset={clip.offsetFrames}
              onChange={setFields}
            />
          </div>
          <label>
            Audio volume (%)
            <input
              name="volume"
              type="number"
              min={0}
              max={100}
              step="any"
              required
              defaultValue={clip.volume * 100}
            />
          </label>
          {error && (
            <p className="studio-score-error" role="alert" tabIndex={-1} ref={alert}>
              {error}
            </p>
          )}
          <ScoreEventActions
            kind="audio clip"
            editing
            dialog
            onClose={() => onClose()}
            onRemove={() => void save(onRemove, () => onClose(true))}
          />
        </fieldset>
      </form>
    </Modal>
  );
}
