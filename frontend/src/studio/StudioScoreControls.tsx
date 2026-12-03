import { Pause, Play, RotateCcw, SkipForward, Square } from 'lucide-react';
import { useRef, useState } from 'react';
import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import type { StudioReplayVerification } from '../simulation/protocol';
import type { Scene, StudioProjectV1 } from './document';
import {
  studioScoreTicksPerSecond,
  type StudioMarker,
  type StudioScoreCue,
  type StudioScoreIntent,
  type StudioScorePosition,
  type StudioScoreSnapshot,
} from './score-runtime';
import './score-controls.css';

interface ScoreAuthoringActions {
  onAddMarker: (name: string, frame: number) => void;
  onAddCue: (frame: number, action: StudioScoreCue['action']) => void;
  onUpdateMarker?: (id: string, name: string, frame: number) => void;
  onRemoveMarker?: (id: string) => void;
  onUpdateCue?: (id: string, frame: number, action: StudioScoreCue['action']) => void;
  onRemoveCue?: (id: string) => void;
}

interface StudioScoreControlsProps extends ScoreAuthoringActions {
  project: StudioProjectV1;
  sceneId: string;
  snapshot?: StudioScoreSnapshot;
  modelTick?: number;
  status?: 'paused' | 'running' | 'completed' | 'failed';
  scenario?: {
    id: string;
    choices: readonly { id: string; name: string }[];
    locked: boolean;
    select: (id: string) => void;
  };
  running: boolean;
  pausedOnBehaviorFault?: boolean;
  preview?: StudioScorePosition;
  error?: string;
  onPlay: (markerId?: string) => void;
  onPause: () => void;
  onReset: () => void;
  onReplay?: () => void;
  replaying?: boolean;
  lastReplay?: StudioReplayVerification;
  onStop?: () => void;
  onIntent: (intent: StudioScoreIntent) => void;
  onPreview: (position: StudioScorePosition) => void;
  onLeavePreview: () => void;
}

function parseFrame(value: FormDataEntryValue | string | null, frameCount: number) {
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  const frame = Number(value);
  return Number.isSafeInteger(frame) && frame >= 0 && frame < frameCount ? frame : undefined;
}

function markerLabel(marker: StudioMarker, scenes: Map<string, Scene>, sceneId: string) {
  const prefix =
    marker.sceneId === sceneId ? '' : `${scenes.get(marker.sceneId)?.name ?? 'Scene'} · `;
  return `${prefix}${marker.name} · frame ${marker.frame}`;
}

function cueLabel(action: StudioScoreCue['action'], markerName?: string) {
  if (action.kind === 'wait')
    return `Wait for ${action.signal}${markerName ? `, then go to ${markerName}` : ''}`;
  return `${action.kind === 'loop' ? 'Loop to' : 'Go to'} ${markerName ?? 'missing marker'}`;
}

function MarkerForm({
  scene,
  marker,
  onSave,
  onClose,
}: {
  scene: Scene;
  marker?: StudioMarker;
  onSave: ScoreAuthoringActions['onAddMarker'];
  onClose: () => void;
}) {
  return (
    <form
      aria-label={marker ? 'Edit Score marker' : 'Add Score marker'}
      onSubmit={(event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const enteredName = String(values.get('name') ?? '');
        const name = enteredName === marker?.name ? enteredName : enteredName.trim();
        const frame = parseFrame(values.get('frame'), scene.frameCount);
        if (name && frame !== undefined) onSave(name, frame);
      }}
    >
      <label>
        Marker name
        <input required name="name" defaultValue={marker?.name} autoFocus={!!marker} />
      </label>
      <label>
        Marker frame
        <input
          name="frame"
          type="number"
          min={0}
          max={scene.frameCount - 1}
          defaultValue={marker?.frame ?? 0}
          required
        />
      </label>
      <button type="submit">{marker ? 'Save marker' : 'Add marker'}</button>
      {marker && (
        <button type="button" onClick={onClose}>
          Close marker editor
        </button>
      )}
    </form>
  );
}

function CueForm({
  scene,
  scenes,
  markers,
  cue,
  onSave,
  onClose,
}: {
  scene: Scene;
  scenes: Map<string, Scene>;
  markers: StudioMarker[];
  cue?: StudioScoreCue;
  onSave: ScoreAuthoringActions['onAddCue'];
  onClose: () => void;
}) {
  const [kind, setKind] = useState<StudioScoreCue['action']['kind']>(cue?.action.kind ?? 'wait');
  const savedSignal = cue?.action.kind === 'wait' ? cue.action.signal : '';
  const [signal, setSignal] = useState(savedSignal);
  return (
    <form
      aria-label={cue ? 'Edit Score cue' : 'Add Score cue'}
      onSubmit={(event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const frame = parseFrame(values.get('frame'), scene.frameCount);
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
          defaultValue={cue?.frame ?? 0}
          required
          autoFocus={!!cue}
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
              {markerLabel(marker, scenes, scene.id)}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" disabled={kind !== 'wait' && !markers.length}>
        {cue ? 'Save cue' : 'Add cue'}
      </button>
      {cue && (
        <button type="button" onClick={onClose}>
          Close cue editor
        </button>
      )}
    </form>
  );
}

function ScoreAuthoring({
  scene,
  scenes,
  markers,
  cues,
  onAddMarker,
  onAddCue,
  onUpdateMarker,
  onRemoveMarker,
  onUpdateCue,
  onRemoveCue,
}: ScoreAuthoringActions & {
  scene: Scene;
  scenes: Map<string, Scene>;
  markers: StudioMarker[];
  cues: StudioScoreCue[];
}) {
  const [editing, setEditing] = useState<{ kind: 'marker' | 'cue'; id: string }>();
  const editButton = useRef<HTMLButtonElement>(null);
  const sceneMarkers = markers.filter(({ sceneId }) => sceneId === scene.id);
  const sceneCues = cues.filter(({ sceneId }) => sceneId === scene.id);
  const editedMarker =
    editing?.kind === 'marker' && onUpdateMarker
      ? sceneMarkers.find(({ id }) => id === editing.id)
      : undefined;
  const editedCue =
    editing?.kind === 'cue' && onUpdateCue
      ? sceneCues.find(({ id }) => id === editing.id)
      : undefined;
  const markerNames = new Map(markers.map(({ id, name }) => [id, name]));
  const events = [
    ...sceneMarkers.map((item) => ({ kind: 'marker' as const, item })),
    ...sceneCues.map((item) => ({ kind: 'cue' as const, item })),
  ].sort((a, b) => a.item.frame - b.item.frame);

  function closeEditor() {
    setEditing(undefined);
    editButton.current?.focus();
  }

  return (
    <details className="studio-score-authoring">
      <summary>Markers and cues</summary>
      <MarkerForm
        key={editedMarker ? JSON.stringify(editedMarker) : 'new-marker'}
        scene={scene}
        marker={editedMarker}
        onSave={
          editedMarker && onUpdateMarker
            ? (name, frame) => onUpdateMarker(editedMarker.id, name, frame)
            : onAddMarker
        }
        onClose={closeEditor}
      />
      <CueForm
        key={editedCue ? JSON.stringify(editedCue) : 'new-cue'}
        scene={scene}
        scenes={scenes}
        markers={markers}
        cue={editedCue}
        onSave={
          editedCue && onUpdateCue
            ? (frame, action) => onUpdateCue(editedCue.id, frame, action)
            : onAddCue
        }
        onClose={closeEditor}
      />
      {events.length > 0 && (
        <ul aria-label="Markers and cues in this scene" className="studio-score-control-track">
          {events.map(({ kind, item }) => {
            const description =
              kind === 'marker'
                ? `Marker ${item.name}`
                : cueLabel(item.action, markerNames.get(item.action.markerId ?? ''));
            const label =
              kind === 'marker'
                ? `marker ${item.name}`
                : `cue at frame ${item.frame}, ${description}`;
            const canEdit = kind === 'marker' ? onUpdateMarker : onUpdateCue;
            const remove = kind === 'marker' ? onRemoveMarker : onRemoveCue;
            return (
              <li key={`${kind}:${item.id}`}>
                <span>Frame {item.frame}</span>
                <span>{description}</span>
                {(canEdit || remove) && (
                  <div className="studio-score-event-actions">
                    {canEdit && (
                      <button
                        type="button"
                        aria-label={`Edit ${label}`}
                        onClick={(event) => {
                          editButton.current = event.currentTarget;
                          setEditing({ kind, id: item.id });
                        }}
                      >
                        Edit
                      </button>
                    )}
                    {remove && (
                      <button
                        type="button"
                        aria-label={`Remove ${label}`}
                        onClick={() => remove(item.id)}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </details>
  );
}

export function StudioScoreControls({
  project,
  sceneId,
  snapshot,
  modelTick = 0,
  status,
  scenario,
  running,
  pausedOnBehaviorFault,
  preview,
  error,
  onPlay,
  onPause,
  onReset,
  onReplay,
  replaying,
  lastReplay,
  onStop,
  onIntent,
  onPreview,
  onLeavePreview,
  onAddMarker,
  onAddCue,
  onUpdateMarker,
  onRemoveMarker,
  onUpdateCue,
  onRemoveCue,
}: StudioScoreControlsProps) {
  const [selectedMarker, setSelectedMarker] = useState('');
  const [draft, setDraft] = useState<{ sceneId: string; frame: string }>();
  const scenes = new Map(project.scenes.map((scene) => [scene.id, scene]));
  const scene = scenes.get(sceneId);
  if (!scene) return null;

  const markers = project.markers ?? [];
  const markerId = markers.some(({ id }) => id === selectedMarker) ? selectedMarker : '';
  const livePosition = snapshot?.position;
  const liveScene = livePosition && scenes.get(livePosition.sceneId);
  const waits = [...new Map(snapshot?.waits.map((wait) => [wait.signal, wait])).values()];
  const activeDraft = draft && scenes.has(draft.sceneId) ? draft : undefined;
  const previewScene =
    (activeDraft && scenes.get(activeDraft.sceneId)) ??
    (preview && scenes.get(preview.sceneId)) ??
    scene;
  const currentFrame =
    preview?.sceneId === previewScene.id
      ? preview.frame
      : livePosition?.sceneId === previewScene.id
        ? livePosition.frame
        : 0;
  const previewFrame = activeDraft?.frame ?? String(currentFrame);
  const runError = error || (pausedOnBehaviorFault ? undefined : snapshot?.fault?.message);
  const canControl =
    running && !pausedOnBehaviorFault && !!snapshot?.started && !snapshot.fault && !preview;

  return (
    <section className="studio-score-controls" aria-label="Score controls">
      <div className="studio-score-transport">
        <div
          className="studio-score-transport-buttons"
          role="group"
          aria-label="Simulation controls"
        >
          <button
            type="button"
            disabled={running || !!preview || !!snapshot?.fault || pausedOnBehaviorFault}
            onClick={() => onPlay(snapshot?.started ? undefined : markerId || undefined)}
          >
            <Play size={14} aria-hidden="true" />
            Play
          </button>
          <button type="button" disabled={!running} onClick={onPause}>
            <Pause size={14} aria-hidden="true" />
            Pause
          </button>
          <button type="button" disabled={!snapshot} onClick={onReset}>
            <RotateCcw size={14} aria-hidden="true" />
            Reset
          </button>
          {onReplay && (
            <button
              type="button"
              disabled={
                replaying || running || !!preview || !snapshot?.started || status === 'failed'
              }
              onClick={onReplay}
            >
              {replaying ? 'Verifying replay…' : 'Verify replay'}
            </button>
          )}
          {onStop && (
            <button type="button" onClick={onStop}>
              <Square size={14} aria-hidden="true" />
              Stop run
            </button>
          )}
        </div>
        {scenario && (
          <label className="studio-score-scenario">
            Scenario
            <select
              aria-label="Score scenario"
              title={scenario.locked ? 'Stop the run to choose another scenario.' : undefined}
              disabled={scenario.locked}
              value={scenario.id}
              onChange={(event) => scenario.select(event.currentTarget.value)}
            >
              <option value="">Base scenario</option>
              {scenario.choices.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {lastReplay && (
          <span role="status">
            Replay verified at {(lastReplay.tick / studioScoreTicksPerSecond).toFixed(3)} s
          </span>
        )}
        <div
          className="studio-score-transport-buttons"
          role="group"
          aria-label="Score playback controls"
        >
          <button
            type="button"
            disabled={!canControl}
            onClick={() => onIntent({ kind: snapshot?.held ? 'resume' : 'hold' })}
          >
            {snapshot?.held ? 'Resume Score' : 'Hold Score'}
          </button>
          <button type="button" disabled={!canControl} onClick={() => onIntent({ kind: 'next' })}>
            <SkipForward size={14} aria-hidden="true" />
            Next frame
          </button>
        </div>
        <div className="studio-score-marker-control">
          <select
            aria-label="Score marker"
            disabled={pausedOnBehaviorFault}
            value={markerId}
            onChange={(event) => setSelectedMarker(event.target.value)}
          >
            <option value="">{snapshot?.started ? 'Choose marker' : 'Scene start'}</option>
            {markers.map((marker) => (
              <option key={marker.id} value={marker.id}>
                {markerLabel(marker, scenes, sceneId)}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!canControl || !markerId}
            onClick={() => onIntent({ kind: 'goto', markerId })}
          >
            Go to marker
          </button>
        </div>
      </div>
      <div className="studio-score-position-bar">
        <div className="studio-score-position">
          <span role="status">
            {pausedOnBehaviorFault
              ? 'Paused on Behavior fault'
              : status === 'completed'
                ? 'Completed'
                : status === 'failed'
                  ? 'Failed'
                  : running
                    ? 'Playing'
                    : snapshot?.started
                      ? 'Paused'
                      : 'Ready'}
            {snapshot?.held ? ' · Score held' : ''}
          </span>
          <span>
            Live frame {livePosition?.frame ?? 0}
            {liveScene && liveScene.id !== sceneId ? ` · ${liveScene.name}` : ''}
          </span>
          <span title={`Simulation tick ${modelTick}`}>
            Simulation {(modelTick / studioScoreTicksPerSecond).toFixed(3)} s
          </span>
        </div>
        <form
          className="studio-score-preview-control"
          aria-label="Preview Score position"
          onSubmit={(event) => {
            event.preventDefault();
            const frame = parseFrame(previewFrame, previewScene.frameCount);
            if (frame === undefined) return;
            setDraft(undefined);
            onPreview({ sceneId: previewScene.id, frame });
          }}
        >
          {scenes.size > 1 && (
            <select
              aria-label="Preview scene"
              value={previewScene.id}
              onChange={(event) => setDraft({ sceneId: event.target.value, frame: '0' })}
            >
              {project.scenes.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.name}
                </option>
              ))}
            </select>
          )}
          <label>
            Preview frame
            <input
              type="number"
              min={0}
              max={previewScene.frameCount - 1}
              required
              value={previewFrame}
              onFocus={() => {
                if (!activeDraft) setDraft({ sceneId: previewScene.id, frame: previewFrame });
              }}
              onChange={(event) =>
                setDraft({ sceneId: previewScene.id, frame: event.target.value })
              }
            />
          </label>
          <button type="submit">Preview</button>
          {preview && (
            <button
              type="button"
              onClick={() => {
                setDraft(undefined);
                onLeavePreview();
              }}
            >
              Return to live Score
            </button>
          )}
        </form>
      </div>
      {preview && (
        <p className="studio-score-preview-status" role="status">
          Previewing {scenes.get(preview.sceneId)?.name ?? 'scene'}, frame {preview.frame}
        </p>
      )}
      {!preview && waits.length > 0 && (
        <ul className="studio-score-signal-waits" aria-label="Score signal waits">
          {waits.map((wait) => (
            <li key={wait.cueId}>
              <span>Waiting for {wait.signal}</span>
              <button
                type="button"
                disabled={!canControl}
                aria-label={`Send ${wait.signal} signal`}
                onClick={() =>
                  onIntent({
                    kind: 'signal',
                    signal: wait.signal,
                    arrivalOrdinal: wait.arrivalOrdinal,
                  })
                }
              >
                Send signal
              </button>
            </li>
          ))}
        </ul>
      )}
      {runError && (
        <p className="studio-score-control-error" role="alert">
          {runError}
        </p>
      )}
      <ScoreAuthoring
        key={sceneId}
        scene={scene}
        scenes={scenes}
        markers={markers}
        cues={project.cues ?? []}
        onAddMarker={onAddMarker}
        onAddCue={onAddCue}
        onUpdateMarker={onUpdateMarker}
        onRemoveMarker={onRemoveMarker}
        onUpdateCue={onUpdateCue}
        onRemoveCue={onRemoveCue}
      />
    </section>
  );
}
