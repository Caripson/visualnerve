import { Trash2 } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { isBehaviorMessageName } from '../behaviors/language';
import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import { Modal } from '../components/Modal';
import type { Scene, StudioAudioClip } from './document';
import type { ScoreEntryEdit } from './score-authoring';
import type { StudioMarker, StudioScoreCue } from './score-runtime';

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
  onEdit: (edit: ScoreEntryEdit<Entry>) => Promise<void>;
  onClose?: () => void;
  onSaved?: (entry: Entry) => void;
  onRemoved?: () => void;
}

function ScoreEntryForm<Entry extends StudioMarker | StudioScoreCue>({
  kind,
  original,
  dialog,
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
      title={`${action} ${kind}`}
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
  const pending = useRef(false);
  const mounted = useRef(false);
  const alert = useRef<HTMLParagraphElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    if (error) alert.current?.focus({ preventScroll: true });
  }, [error]);

  async function save(change: () => Promise<void>, onCommit: () => void) {
    if (pending.current) return;
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      await change();
      if (mounted.current) onCommit();
    } catch (issue) {
      if (mounted.current)
        setError(issue instanceof Error ? issue.message : 'The Score edit could not be saved.');
    } finally {
      pending.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  return { alert, error, clearError: () => setError(''), save, saving };
}

export function ScoreAudioClipEditor({
  clip,
  frameCount,
  onSave,
  onClose,
  onRemove,
}: {
  clip: StudioAudioClip;
  frameCount: number;
  onSave: (clip: StudioAudioClip) => Promise<void>;
  onClose: (removed?: boolean) => void;
  onRemove: () => Promise<void>;
}) {
  const { alert, error, save, saving } = useScoreDraftSave();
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
          const values = new FormData(event.currentTarget);
          const name = String(values.get('name'));
          const volume = Number(values.get('volume'));
          const edited = {
            ...clip,
            name: name === clip.name ? clip.name : name.trim(),
            firstFrame: Number(values.get('firstFrame')),
            endFrame: Number(values.get('endFrame')),
            volume: volume === clip.volume * 100 ? clip.volume : volume / 100,
          };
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
          <label>
            Audio first frame
            <input
              name="firstFrame"
              type="number"
              min={0}
              max={frameCount - 1}
              required
              defaultValue={clip.firstFrame}
              data-modal-initial-focus=""
            />
          </label>
          <label>
            Audio end frame (exclusive)
            <input
              name="endFrame"
              type="number"
              min={1}
              max={frameCount}
              required
              defaultValue={clip.endFrame}
            />
          </label>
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
