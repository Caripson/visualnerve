import { Pause, Play, RotateCcw, SkipForward, Square } from 'lucide-react';
import { useState } from 'react';
import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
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

interface StudioScoreControlsProps {
  project: StudioProjectV1;
  sceneId: string;
  snapshot?: StudioScoreSnapshot;
  modelTick?: number;
  status?: 'paused' | 'running' | 'completed' | 'failed';
  running: boolean;
  preview?: StudioScorePosition;
  error?: string;
  onPlay: (markerId?: string) => void;
  onPause: () => void;
  onReset: () => void;
  onStop?: () => void;
  onIntent: (intent: StudioScoreIntent) => void;
  onPreview: (position: StudioScorePosition) => void;
  onLeavePreview: () => void;
  onAddMarker: (name: string, frame: number) => void;
  onAddCue: (frame: number, action: StudioScoreCue['action']) => void;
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

function ScoreAuthoring({
  scene,
  scenes,
  markers,
  cues,
  onAddMarker,
  onAddCue,
}: {
  scene: Scene;
  scenes: Map<string, Scene>;
  markers: StudioMarker[];
  cues: StudioScoreCue[];
  onAddMarker: StudioScoreControlsProps['onAddMarker'];
  onAddCue: StudioScoreControlsProps['onAddCue'];
}) {
  const [kind, setKind] = useState<StudioScoreCue['action']['kind']>('wait');
  const markerById = new Map(markers.map((marker) => [marker.id, marker]));
  const events = [
    ...markers
      .filter((marker) => marker.sceneId === scene.id)
      .map((marker) => ({
        id: `marker:${marker.id}`,
        frame: marker.frame,
        description: `Marker ${marker.name}`,
      })),
    ...cues
      .filter((cue) => cue.sceneId === scene.id)
      .map((cue) => ({
        id: `cue:${cue.id}`,
        frame: cue.frame,
        description: cueLabel(
          cue.action,
          cue.action.markerId ? markerById.get(cue.action.markerId)?.name : undefined,
        ),
      })),
  ].sort((a, b) => a.frame - b.frame);

  return (
    <details className="studio-score-authoring">
      <summary>Markers and cues</summary>
      <form
        aria-label="Add Score marker"
        onSubmit={(event) => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          const name = String(values.get('name') ?? '').trim();
          const frame = parseFrame(values.get('frame'), scene.frameCount);
          if (name && frame !== undefined) onAddMarker(name, frame);
        }}
      >
        <label>
          Marker name
          <input required name="name" />
        </label>
        <label>
          Marker frame
          <input
            name="frame"
            type="number"
            min={0}
            max={scene.frameCount - 1}
            defaultValue={0}
            required
          />
        </label>
        <button type="submit">Add marker</button>
      </form>
      <form
        aria-label="Add Score cue"
        onSubmit={(event) => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          const frame = parseFrame(values.get('frame'), scene.frameCount);
          if (frame === undefined) return;
          const markerId = String(values.get('marker') ?? '');
          if (kind === 'wait') {
            const signal = String(values.get('signal') ?? '').trim();
            if (signal && (!markerId || markerById.has(markerId)))
              onAddCue(frame, { kind, signal, ...(markerId ? { markerId } : {}) });
          } else if (markerById.has(markerId)) onAddCue(frame, { kind, markerId });
        }}
      >
        <label>
          Cue frame
          <input
            name="frame"
            type="number"
            min={0}
            max={scene.frameCount - 1}
            defaultValue={0}
            required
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
            <input name="signal" maxLength={BEHAVIOR_LIMITS.messageLength} required />
          </label>
        )}
        <label>
          Cue destination
          <select name="marker" required={kind !== 'wait'}>
            <option value="">{kind === 'wait' ? 'Continue in this scene' : 'Choose marker'}</option>
            {markers.map((marker) => (
              <option key={marker.id} value={marker.id}>
                {markerLabel(marker, scenes, scene.id)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={kind !== 'wait' && !markers.length}>
          Add cue
        </button>
      </form>
      {events.length > 0 && (
        <ul aria-label="Markers and cues in this scene" className="studio-score-control-track">
          {events.map((event) => (
            <li key={event.id}>
              <span>Frame {event.frame}</span>
              <span>{event.description}</span>
            </li>
          ))}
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
  running,
  preview,
  error,
  onPlay,
  onPause,
  onReset,
  onStop,
  onIntent,
  onPreview,
  onLeavePreview,
  onAddMarker,
  onAddCue,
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
  const runError = error || snapshot?.fault?.message;
  const canControl = running && !!snapshot?.started && !snapshot.fault && !preview;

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
            disabled={running || !!preview || !!snapshot?.fault}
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
          {onStop && (
            <button type="button" onClick={onStop}>
              <Square size={14} aria-hidden="true" />
              Stop run
            </button>
          )}
        </div>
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
            {status === 'completed'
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
      />
    </section>
  );
}
