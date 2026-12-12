import { Trash2 } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { isBehaviorMessageName } from '../behaviors/language';
import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import { Modal } from '../components/Modal';
import type { Scene, StudioAudioClip } from './document';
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

interface ScoreEventFormOptions {
  dialog?: boolean;
  error?: string;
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
}: ScoreEventFormOptions & {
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

export function ScoreMarkerForm({
  scene,
  marker,
  initialFrame,
  dialog,
  error,
  onSave,
  onClose,
  onRemove,
}: {
  scene: Scene;
  marker?: StudioMarker;
  initialFrame?: number;
  onSave: (name: string, frame: number) => void;
} & ScoreEventFormOptions) {
  const [nameError, setNameError] = useState('');
  return (
    <form
      className="studio-score-event-form"
      aria-label={marker ? 'Edit Score marker' : 'Add Score marker'}
      onSubmit={(event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const enteredName = String(values.get('name') ?? '');
        const name = enteredName === marker?.name ? enteredName : enteredName.trim();
        const frame = parseScoreFrame(values.get('frame'), scene.frameCount);
        if (!name) setNameError('Enter a marker name.');
        else if (frame !== undefined) onSave(name, frame);
      }}
    >
      <label>
        Marker name
        <input
          required
          name="name"
          defaultValue={marker?.name}
          autoFocus={!!marker && !dialog}
          data-modal-initial-focus={dialog ? '' : undefined}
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
      {(nameError || error) && (
        <p className="studio-score-error" role="alert">
          {nameError || error}
        </p>
      )}
      <ScoreEventActions
        kind="marker"
        editing={!!marker}
        dialog={dialog}
        onClose={onClose}
        onRemove={onRemove}
      />
    </form>
  );
}

export function ScoreCueForm({
  scene,
  scenes,
  markers,
  cue,
  initialFrame,
  dialog,
  error,
  onSave,
  onClose,
  onRemove,
}: {
  scene: Scene;
  scenes: ReadonlyMap<string, Scene>;
  markers: readonly StudioMarker[];
  cue?: StudioScoreCue;
  initialFrame?: number;
  onSave: (frame: number, action: StudioScoreCue['action']) => void;
} & ScoreEventFormOptions) {
  const [kind, setKind] = useState<StudioScoreCue['action']['kind']>(cue?.action.kind ?? 'wait');
  const [signal, setSignal] = useState(cue?.action.kind === 'wait' ? cue.action.signal : '');
  const [signalError, setSignalError] = useState('');
  return (
    <form
      className="studio-score-event-form"
      aria-label={cue ? 'Edit Score cue' : 'Add Score cue'}
      onSubmit={(event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const frame = parseScoreFrame(values.get('frame'), scene.frameCount);
        if (frame === undefined) return;
        const markerId = String(values.get('marker') ?? '');
        const validMarker = markers.some(({ id }) => id === markerId);
        if (kind === 'wait') {
          if (!isBehaviorMessageName(signal)) setSignalError('Enter a valid signal name.');
          else if (!markerId || validMarker)
            onSave(frame, { kind, signal, ...(markerId ? { markerId } : {}) });
        } else if (validMarker) onSave(frame, { kind, markerId });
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
          autoFocus={!!cue && !dialog}
          data-modal-initial-focus={dialog ? '' : undefined}
        />
      </label>
      <label>
        Cue action
        <select
          value={kind}
          onChange={(event) => {
            setSignalError('');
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
              setSignalError('');
              setSignal(event.target.value);
            }}
            required
          />
        </label>
      )}
      <label>
        Cue destination
        <select name="marker" defaultValue={cue?.action.markerId ?? ''} required={kind !== 'wait'}>
          <option value="">{kind === 'wait' ? 'Continue in this scene' : 'Choose marker'}</option>
          {markers.map((marker) => (
            <option key={marker.id} value={marker.id}>
              {scoreMarkerLabel(marker, scenes, scene.id)}
            </option>
          ))}
        </select>
      </label>
      {(signalError || error) && (
        <p className="studio-score-error" role="alert">
          {signalError || error}
        </p>
      )}
      <ScoreEventActions
        kind="cue"
        editing={!!cue}
        dialog={dialog}
        onClose={onClose}
        onRemove={onRemove}
        submitDisabled={kind !== 'wait' && !markers.length}
      />
    </form>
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

  return { alert, error, save, saving };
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
        <fieldset className="studio-score-event-form studio-score-audio-fields" disabled={saving}>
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
