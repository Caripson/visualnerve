import { useState } from 'react';
import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import type { Scene } from './document';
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

export function ScoreMarkerForm({
  scene,
  marker,
  initialFrame,
  focusOnOpen = !!marker,
  onSave,
  onClose,
}: {
  scene: Scene;
  marker?: StudioMarker;
  initialFrame?: number;
  focusOnOpen?: boolean;
  onSave: (name: string, frame: number) => void;
  onClose?: () => void;
}) {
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
        if (name && frame !== undefined) onSave(name, frame);
      }}
    >
      <label>
        Marker name
        <input required name="name" defaultValue={marker?.name} autoFocus={focusOnOpen} />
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
      <button type="submit">{marker ? 'Save marker' : 'Add marker'}</button>
      {onClose && (
        <button type="button" onClick={onClose}>
          {marker ? 'Close marker editor' : 'Cancel'}
        </button>
      )}
    </form>
  );
}

export function ScoreCueForm({
  scene,
  scenes,
  markers,
  cue,
  initialFrame,
  focusOnOpen = !!cue,
  onSave,
  onClose,
}: {
  scene: Scene;
  scenes: ReadonlyMap<string, Scene>;
  markers: readonly StudioMarker[];
  cue?: StudioScoreCue;
  initialFrame?: number;
  focusOnOpen?: boolean;
  onSave: (frame: number, action: StudioScoreCue['action']) => void;
  onClose?: () => void;
}) {
  const [kind, setKind] = useState<StudioScoreCue['action']['kind']>(cue?.action.kind ?? 'wait');
  const savedSignal = cue?.action.kind === 'wait' ? cue.action.signal : '';
  const [signal, setSignal] = useState(savedSignal);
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
          const signalName = signal === savedSignal ? signal : signal.trim();
          if (signalName && (!markerId || validMarker))
            onSave(frame, { kind, signal: signalName, ...(markerId ? { markerId } : {}) });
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
          autoFocus={focusOnOpen}
        />
      </label>
      <label>
        Cue action
        <select
          value={kind}
          onChange={(event) => setKind(event.target.value as StudioScoreCue['action']['kind'])}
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
            onChange={(event) => setSignal(event.target.value)}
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
      <button type="submit" disabled={kind !== 'wait' && !markers.length}>
        {cue ? 'Save cue' : 'Add cue'}
      </button>
      {onClose && (
        <button type="button" onClick={onClose}>
          {cue ? 'Close cue editor' : 'Cancel'}
        </button>
      )}
    </form>
  );
}
