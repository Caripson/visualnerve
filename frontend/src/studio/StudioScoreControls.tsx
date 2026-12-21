import {
  CornerUpLeft,
  Eye,
  Flag,
  Pause,
  Pencil,
  Play,
  Repeat,
  RotateCcw,
  StepBack,
  StepForward,
  Send,
  SkipForward,
  Square,
  Trash2,
} from 'lucide-react';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { StudioReplayVerification } from '../simulation/protocol';
import type { Scene, StudioProjectV1 } from './document';
import type { StudioScoreEntryChange } from './score-authoring';
import { scoreCueLabels, scoreInputLabel } from './score-cue-labels';
import type { StudioMediaWaitProject } from './score-media-waits';
import {
  resolveStudioScoreStartPosition,
  sameStudioScoreStart,
  studioScoreTicksPerSecond,
  type StudioMarker,
  type StudioScoreCue,
  type StudioScoreIntent,
  type StudioScorePosition,
  type StudioScoreSnapshot,
  type StudioScoreStart,
} from './score-runtime';
import {
  parseScoreFrame,
  scoreMarkerLabel,
  ScoreCueForm,
  ScoreMarkerForm,
  useScoreDraftSave,
} from './StudioScoreEventForms';
import { StudioMasterVolume } from './StudioMasterVolume';
import { StudioControl, type StudioControlOptions } from './StudioControl';
import './score-controls.css';

interface ScoreScenarioChoice {
  id: string;
  choices: readonly { id: string; name: string }[];
  locked: boolean;
  select: (id: string) => void;
}

export interface ScoreMarkerChoice {
  selectedMarker: string;
  startChoice?: { boundary: string; value: string };
}

interface StudioScoreControlsProps {
  control?: StudioControlOptions;
  markerChoice?: ScoreMarkerChoice;
  onMarkerChoice?: (choice: ScoreMarkerChoice) => void;
  scriptChannels?: ReactNode;
  onEditScoreEntry?: (change: StudioScoreEntryChange) => Promise<void>;
  project: StudioProjectV1;
  sceneId: string;
  playbackOnly?: boolean;
  snapshot?: StudioScoreSnapshot;
  capture?: {
    id: string;
    resetRevision: number;
    start?: StudioScoreStart;
    project: Pick<StudioProjectV1, 'scenes' | 'markers' | 'tempoPoints' | 'disabledScoreEffects'> &
      StudioMediaWaitProject;
  };
  modelTick?: number;
  pendingInputs?: number;
  status?: 'paused' | 'running' | 'completed' | 'failed';
  scenario?: ScoreScenarioChoice;
  physicsScenario?: ScoreScenarioChoice;
  running: boolean;
  resetting?: boolean;
  pausedOnBehaviorFault?: boolean;
  pausedInDebugger?: boolean;
  preview?: StudioScorePosition;
  error?: string;
  onPlay: (markerId?: string | null) => void;
  onPause: () => void;
  onReset: () => void;
  onReplay?: () => void;
  replaying?: boolean;
  lastReplay?: StudioReplayVerification;
  onStop?: () => void;
  onIntent: (intent: StudioScoreIntent) => void;
  onPreview: (position: StudioScorePosition) => void;
  onLeavePreview: () => void;
  onStartFromPreview?: () => void;
}

const capturedStartValue = 'captured-start';

function ScoreScenarioSelect({
  choice,
  label,
  accessibleLabel = label,
  defaultLabel,
}: {
  choice: ScoreScenarioChoice;
  label: string;
  accessibleLabel?: string;
  defaultLabel: string;
}) {
  return (
    <label className="studio-score-scenario">
      {label}
      <select
        aria-label={accessibleLabel}
        title={choice.locked ? 'Stop the run to choose another scenario.' : undefined}
        disabled={choice.locked}
        value={choice.id}
        onChange={(event) => choice.select(event.currentTarget.value)}
      >
        <option value="">{defaultLabel}</option>
        {choice.choices.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

type ScoreAuthoringEntry =
  | { kind: 'marker'; item: StudioMarker }
  | { kind: 'cue'; item: StudioScoreCue };

function ScoreAuthoring({
  project,
  scene,
  scenes,
  markers,
  cues,
  onEditScoreEntry,
}: {
  project: StudioProjectV1;
  scene: Scene;
  scenes: Map<string, Scene>;
  markers: StudioMarker[];
  cues: StudioScoreCue[];
  onEditScoreEntry: (change: StudioScoreEntryChange) => Promise<void>;
}) {
  const [editing, setEditing] = useState<ScoreAuthoringEntry>();
  const [opened, setOpened] = useState(false);
  const labels = useMemo(() => scoreCueLabels(project), [project]);
  const summary = useRef<HTMLElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const removal = useScoreDraftSave();
  const editedMarker = editing?.kind === 'marker' ? editing.item : undefined;
  const editedCue = editing?.kind === 'cue' ? editing.item : undefined;
  const markerNames = new Map(markers.map(({ id, name }) => [id, name]));
  const events = [
    ...markers
      .filter(({ sceneId }) => sceneId === scene.id)
      .map((item) => ({ kind: 'marker' as const, item })),
    ...cues
      .filter(({ sceneId }) => sceneId === scene.id)
      .map((item) => ({ kind: 'cue' as const, item })),
  ].sort((a, b) => a.item.frame - b.item.frame);

  function closeEditor() {
    setEditing(undefined);
    const trigger = editButton.current;
    (trigger?.isConnected ? trigger : summary.current)?.focus();
  }

  function removeEntry(entry: ScoreAuthoringEntry) {
    void removal.save(
      () =>
        entry.kind === 'marker'
          ? onEditScoreEntry({ kind: 'marker', edit: { original: entry.item } })
          : onEditScoreEntry({ kind: 'cue', edit: { original: entry.item } }),
      () => {
        setEditing((current) =>
          current?.kind === entry.kind && current.item.id === entry.item.id ? undefined : current,
        );
        summary.current?.focus();
      },
    );
  }

  return (
    <details
      className="studio-score-authoring"
      onToggle={(event) => {
        if (event.currentTarget.open) setOpened(true);
      }}
    >
      <summary ref={summary}>Markers and cues</summary>
      <ScoreMarkerForm
        key={editedMarker ? JSON.stringify(editedMarker) : 'new-marker'}
        scene={scene}
        marker={editedMarker}
        onEdit={(edit) => onEditScoreEntry({ kind: 'marker', edit })}
        onSaved={(item) =>
          setEditing((current) =>
            current?.kind === 'marker' && current.item === editedMarker
              ? { kind: 'marker', item }
              : current,
          )
        }
        onClose={editedMarker ? closeEditor : undefined}
      />
      {(opened || editedCue) && (
        <ScoreCueForm
          key={editedCue ? JSON.stringify(editedCue) : 'new-cue'}
          project={project}
          scene={scene}
          scenes={scenes}
          markers={markers}
          cue={editedCue}
          onEdit={(edit) => onEditScoreEntry({ kind: 'cue', edit })}
          onSaved={(item) =>
            setEditing((current) =>
              current?.kind === 'cue' && current.item === editedCue
                ? { kind: 'cue', item }
                : current,
            )
          }
          onClose={editedCue ? closeEditor : undefined}
        />
      )}
      {removal.error && (
        <p className="studio-score-control-error" role="alert" tabIndex={-1} ref={removal.alert}>
          {removal.error}
        </p>
      )}
      {events.length > 0 && (
        <ul aria-label="Markers and cues in this scene" className="studio-score-control-track">
          {events.map((entry) => {
            const { kind, item } = entry;
            const description =
              kind === 'marker'
                ? `Marker ${item.name}`
                : labels.cue(item, markerNames.get(item.action.markerId ?? ''));
            const label =
              kind === 'marker'
                ? `marker ${item.name}`
                : `cue at frame ${item.frame}, ${description}`;
            return (
              <li key={`${kind}:${item.id}`}>
                <span>Frame {item.frame}</span>
                <span>{description}</span>
                <div className="studio-score-event-actions">
                  <button
                    type="button"
                    className="studio-action-icon"
                    aria-label={`Edit ${label}`}
                    title={`Edit ${label}`}
                    onClick={(event) => {
                      editButton.current = event.currentTarget;
                      setEditing(entry);
                    }}
                  >
                    <Pencil size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="studio-action-icon"
                    aria-label={`Remove ${label}`}
                    title={`Remove ${label}`}
                    disabled={removal.saving}
                    onClick={() => removeEntry(entry)}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </div>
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
  control,
  markerChoice,
  onMarkerChoice,
  scriptChannels,
  sceneId,
  playbackOnly = false,
  snapshot,
  capture,
  modelTick = 0,
  pendingInputs = 0,
  status,
  scenario,
  physicsScenario,
  running,
  resetting = false,
  pausedOnBehaviorFault,
  pausedInDebugger,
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
  onStartFromPreview,
  onEditScoreEntry,
}: StudioScoreControlsProps) {
  const [localChoice, setLocalChoice] = useState<ScoreMarkerChoice>({ selectedMarker: '' });
  const { selectedMarker, startChoice } = markerChoice ?? localChoice;
  const [draft, setDraft] = useState<{ sceneId: string; frame: string }>();
  const mediaProject = capture?.project ?? project;
  const labels = useMemo(() => scoreCueLabels(mediaProject), [mediaProject]);
  const scenes = new Map(project.scenes.map((scene) => [scene.id, scene]));
  const scene = scenes.get(sceneId);
  if (!scene) return null;

  const markers = project.markers ?? [];
  const choosingStart = !snapshot?.started;
  const completed = status === 'completed';
  const showingOpening = choosingStart || completed;
  const markerChoices = showingOpening || !capture ? markers : (capture.project.markers ?? []);
  const capturedScenes = capture
    ? new Map(capture.project.scenes.map((item) => [item.id, item]))
    : scenes;
  const markerScenes = showingOpening ? scenes : capturedScenes;
  const boundary = capture ? `${capture.id}:${capture.resetRevision}` : '';
  const captureStart = capture?.start;
  const capturedMarker = captureStart && 'markerId' in captureStart ? captureStart.markerId : '';
  const capturedOpening = capture && resolveStudioScoreStartPosition(capture.project, captureStart);
  const matchesSavedOpening =
    !capture ||
    (!!capturedOpening &&
      sameStudioScoreStart(
        capturedOpening,
        resolveStudioScoreStartPosition(project, captureStart),
      ));
  const openingSelection =
    matchesSavedOpening && (!captureStart || capturedMarker) ? capturedMarker : capturedStartValue;
  const startMarker =
    startChoice?.boundary === boundary &&
    (!startChoice.value ||
      startChoice.value === openingSelection ||
      markers.some(({ id }) => id === startChoice.value))
      ? startChoice.value
      : openingSelection;
  const markerId = markerChoices.some(({ id }) => id === selectedMarker) ? selectedMarker : '';
  const livePosition = snapshot?.position;
  const liveScene = livePosition && capturedScenes.get(livePosition.sceneId);
  const waits = [...new Map(snapshot?.waits.map((wait) => [wait.signal, wait])).values()];
  const previewScenes = capture?.project.scenes ?? project.scenes;
  const activeDraft = draft && capturedScenes.has(draft.sceneId) ? draft : undefined;
  const previewScene =
    (activeDraft && capturedScenes.get(activeDraft.sceneId)) ??
    (preview && capturedScenes.get(preview.sceneId)) ??
    capturedScenes.get(scene.id) ??
    liveScene ??
    previewScenes[0];
  const currentFrame =
    preview && preview.sceneId === previewScene?.id
      ? preview.frame
      : livePosition && livePosition.sceneId === previewScene?.id
        ? livePosition.frame
        : 0;
  const previewFrame = activeDraft?.frame ?? String(currentFrame);
  const savedPreviewScene = preview && scenes.get(preview.sceneId);
  const previewInSavedScore =
    !playbackOnly &&
    !!preview &&
    !!savedPreviewScene &&
    preview.frame < savedPreviewScene.frameCount;
  const runError = error || (pausedOnBehaviorFault ? undefined : snapshot?.fault?.message);
  const blocked = pausedInDebugger || pausedOnBehaviorFault;
  const liveScore = !blocked && !!snapshot?.started && !snapshot.fault && !preview;
  const pausedScore = liveScore && status === 'paused';
  const canControl = !resetting && liveScore && (running || status === 'paused');
  const loop = snapshot?.loopRange;
  const stepPosition = preview ?? (pausedScore ? livePosition : undefined);
  const stepScene = stepPosition && capturedScenes.get(stepPosition.sceneId);
  const canStep =
    !resetting &&
    !replaying &&
    !running &&
    stepPosition &&
    stepScene &&
    (preview || !pendingInputs);
  const step = (direction: -1 | 1) => {
    setDraft(undefined);
    if (preview) onPreview({ sceneId: preview.sceneId, frame: preview.frame + direction });
    else onIntent({ kind: direction === 1 ? 'step-forward' : 'step-backward' });
  };
  const resumeScore = snapshot?.held && !pausedScore;
  const holdLabel = resumeScore ? 'Resume Score' : 'Hold Score';
  const nextFrameLabel = pausedScore ? 'Next frame on Play' : 'Next frame';
  const gotoMarkerLabel = pausedScore ? 'Go to marker on Play' : 'Go to marker';
  const canPlay =
    !resetting &&
    !running &&
    !preview &&
    !snapshot?.fault &&
    !blocked &&
    !(playbackOnly && status === 'failed');
  const play = () =>
    onPlay(
      !playbackOnly && choosingStart && startMarker !== openingSelection
        ? startMarker || null
        : undefined,
    );

  if (control) {
    const position = preview ?? livePosition;
    const displayedScene = (position && capturedScenes.get(position.sceneId)) ?? scene;
    const frame = position?.frame ?? 0;
    const canSeek = !resetting && !replaying && !blocked && !snapshot?.fault && status !== 'failed';
    const seek = (next: number) => onPreview({ sceneId: displayedScene.id, frame: next });
    const canLoop = canSeek && !completed && !(pausedScore && pendingInputs);
    return (
      <StudioControl
        key={`${boundary}:${displayedScene.id}`}
        {...control}
        project={mediaProject}
        scene={displayedScene}
        frame={frame}
        scriptTempoFps={preview ? undefined : snapshot?.scriptTempoFps}
        loop={preview ? undefined : loop}
        error={runError}
        onPlay={
          preview
            ? canSeek && previewInSavedScore
              ? onStartFromPreview
              : undefined
            : canPlay
              ? play
              : undefined
        }
        onPause={running ? onPause : undefined}
        onStop={onStop ?? (preview ? onLeavePreview : undefined)}
        onLeavePreview={preview && capture ? onLeavePreview : undefined}
        onRewind={resetting ? undefined : snapshot ? onReset : preview ? onLeavePreview : undefined}
        onStep={
          canSeek && canStep
            ? step
            : canSeek && !running && !snapshot?.started && !pendingInputs
              ? (direction) => seek(frame + direction)
              : undefined
        }
        onFrame={canSeek ? seek : undefined}
        onLoopScene={canLoop ? control.onLoopScene : undefined}
        onClearLoop={canLoop && canControl ? () => onIntent({ kind: 'clear-loop' }) : undefined}
      />
    );
  }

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
            className="studio-action-icon"
            aria-label="Play"
            title="Play"
            disabled={!canPlay}
            onClick={play}
          >
            <Play size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Pause"
            title="Pause"
            disabled={!running}
            onClick={onPause}
          >
            <Pause size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Reset"
            title="Reset"
            disabled={!snapshot}
            onClick={onReset}
          >
            <RotateCcw size={16} aria-hidden="true" />
          </button>
          {onReplay && (
            <button
              type="button"
              disabled={
                !replaying &&
                (resetting ||
                  pausedInDebugger ||
                  running ||
                  !!preview ||
                  !snapshot?.started ||
                  status === 'failed')
              }
              onClick={onReplay}
            >
              {replaying ? 'Cancel replay' : 'Verify replay'}
            </button>
          )}
          {onStop && (
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Stop run"
              title="Stop run"
              onClick={onStop}
            >
              <Square size={16} aria-hidden="true" />
            </button>
          )}
          {stepPosition && stepScene && !playbackOnly && (
            <>
              <button
                type="button"
                className="studio-action-icon"
                aria-label="Step backward"
                title="Step backward"
                disabled={!canStep || ((!loop || !!preview) && stepPosition.frame === 0)}
                onClick={() => step(-1)}
              >
                <StepBack size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="studio-action-icon"
                aria-label="Step forward"
                title="Step forward"
                disabled={
                  !canStep ||
                  ((!loop || !!preview) && stepPosition.frame + 1 >= stepScene.frameCount)
                }
                onClick={() => step(1)}
              >
                <StepForward size={16} aria-hidden="true" />
              </button>
            </>
          )}
          {loop && (
            <button
              type="button"
              aria-label="Clear loop"
              title={`Clear loop · ${loop.firstFrame}–${loop.endFrame - 1}`}
              disabled={!canControl || !!(pausedScore && pendingInputs)}
              onClick={() => onIntent({ kind: 'clear-loop' })}
            >
              <Repeat size={16} aria-hidden="true" />
              {loop.firstFrame}–{loop.endFrame - 1}
            </button>
          )}
          <StudioMasterVolume />
        </div>
        {scenario && (
          <ScoreScenarioSelect
            choice={scenario}
            label="Scenario"
            accessibleLabel="Score scenario"
            defaultLabel="Base scenario"
          />
        )}
        {physicsScenario && (
          <ScoreScenarioSelect
            choice={physicsScenario}
            label="Physics scenario"
            defaultLabel="All bodies"
          />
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
            onClick={() => onIntent({ kind: resumeScore ? 'resume' : 'hold' })}
          >
            {pausedScore ? 'Hold Score on Play' : holdLabel}
          </button>
          {pausedScore && (
            <button
              type="button"
              disabled={!canControl}
              onClick={() => onIntent({ kind: 'resume' })}
            >
              Resume Score on Play
            </button>
          )}
          <button
            type="button"
            className="studio-action-icon"
            aria-label={nextFrameLabel}
            title={nextFrameLabel}
            disabled={!canControl}
            onClick={() => onIntent({ kind: 'next' })}
          >
            <SkipForward size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="studio-score-marker-control">
          <select
            aria-label="Score marker"
            disabled={resetting || blocked || completed || (playbackOnly && showingOpening)}
            value={showingOpening ? startMarker : markerId}
            onChange={(event) => {
              const { value } = event.currentTarget;
              const choose = onMarkerChoice ?? setLocalChoice;
              choose({
                startChoice: choosingStart ? { boundary, value } : startChoice,
                selectedMarker: value === capturedStartValue ? '' : value,
              });
            }}
          >
            <option value="">{showingOpening ? 'Scene start' : 'Choose marker'}</option>
            {showingOpening && openingSelection === capturedStartValue && (
              <option value={capturedStartValue}>Captured start</option>
            )}
            {markerChoices.map((marker) => (
              <option key={marker.id} value={marker.id}>
                {scoreMarkerLabel(marker, markerScenes, sceneId)}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="studio-action-icon"
            aria-label={gotoMarkerLabel}
            title={gotoMarkerLabel}
            disabled={!canControl || !markerId}
            onClick={() => onIntent({ kind: 'goto', markerId })}
          >
            <Flag size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="studio-score-position-bar">
        <div className="studio-score-position">
          <span role="status">
            {resetting
              ? 'Resetting…'
              : pausedInDebugger
                ? 'Paused in Debug'
                : pausedOnBehaviorFault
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
            {!resetting && snapshot?.held ? ' · Score held' : ''}
          </span>
          <span>
            Live frame {livePosition?.frame ?? 0}
            {liveScene && (playbackOnly || liveScene.id !== sceneId) ? ` · ${liveScene.name}` : ''}
          </span>
          {snapshot?.scriptTempoFps !== undefined && (
            <span>Script tempo {snapshot.scriptTempoFps} fps</span>
          )}
          {snapshot?.sequenceDepth && <span>Sequence depth {snapshot.sequenceDepth}</span>}
          <span title={`Simulation tick ${modelTick}`}>
            Simulation {(modelTick / studioScoreTicksPerSecond).toFixed(3)} s
          </span>
          {canControl && pausedScore && pendingInputs > 0 && (
            <span role="status">
              {pendingInputs === 1
                ? '1 input queued for Play'
                : `${pendingInputs} inputs queued for Play`}
            </span>
          )}
        </div>
        {preview && (
          <p className="studio-score-preview-status" role="status">
            <span>
              Previewing {capturedScenes.get(preview.sceneId)?.name ?? 'scene'}, frame{' '}
              {preview.frame}
            </span>
            {!previewInSavedScore && (
              <>
                <br />
                Choose a frame in the saved Score to start a new run.
              </>
            )}
          </p>
        )}
        {previewScene && !pausedInDebugger && (
          <form
            className="studio-score-preview-control"
            aria-label="Preview Score position"
            onSubmit={(event) => {
              event.preventDefault();
              const frame = parseScoreFrame(previewFrame, previewScene.frameCount);
              if (frame === undefined) return;
              setDraft(undefined);
              onPreview({ sceneId: previewScene.id, frame });
            }}
          >
            {previewScenes.length > 1 && (
              <select
                aria-label="Preview scene"
                value={previewScene.id}
                onChange={(event) => setDraft({ sceneId: event.target.value, frame: '0' })}
              >
                {previewScenes.map((candidate) => (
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
            <button
              type="submit"
              className="studio-action-icon"
              aria-label="Preview"
              title="Preview"
            >
              <Eye size={16} aria-hidden="true" />
            </button>
            {previewInSavedScore && onStartFromPreview && (
              <button
                type="button"
                className="studio-action-icon"
                aria-label="Start from preview"
                aria-haspopup="dialog"
                title="Start from preview"
                onClick={onStartFromPreview}
              >
                <Play size={16} aria-hidden="true" />
              </button>
            )}
            {preview && (
              <button
                type="button"
                className="studio-action-icon"
                aria-label="Return to live Score"
                title="Return to live Score"
                onClick={() => {
                  setDraft(undefined);
                  onLeavePreview();
                }}
              >
                <CornerUpLeft size={16} aria-hidden="true" />
              </button>
            )}
          </form>
        )}
      </div>
      {!resetting && !preview && scriptChannels}
      {!resetting && !preview && snapshot?.inputWait && (
        <p className="studio-score-preview-status" role="status">
          Waiting for {scoreInputLabel(snapshot.inputWait.device)} on Stage
        </p>
      )}
      {!resetting && !preview && snapshot?.paletteWait && (
        <p className="studio-score-preview-status" role="status">
          Changing palette ·{' '}
          {(snapshot.paletteWait.untilTick - snapshot.paletteWait.fromTick) /
            studioScoreTicksPerSecond}{' '}
          s
        </p>
      )}
      {!resetting && !preview && snapshot?.timeWait && (
        <p className="studio-score-preview-status" role="status">
          Waiting for{' '}
          {(snapshot.timeWait.untilTick - snapshot.timeWait.fromTick) / studioScoreTicksPerSecond} s
        </p>
      )}
      {!resetting && !preview && snapshot?.mediaWait && (
        <p className="studio-score-preview-status" role="status">
          Waiting for {labels.media(snapshot.position, snapshot.mediaWait)}
        </p>
      )}
      {!resetting && !preview && waits.length > 0 && (
        <ul className="studio-score-signal-waits" aria-label="Score signal waits">
          {waits.map((wait) => (
            <li key={wait.cueId}>
              <span>Waiting for {wait.signal}</span>
              <button
                type="button"
                className="studio-action-icon"
                disabled={!canControl}
                aria-label={`Send ${wait.signal} signal`}
                title={`Send ${wait.signal} signal`}
                onClick={() =>
                  onIntent({
                    kind: 'signal',
                    signal: wait.signal,
                    arrivalOrdinal: wait.arrivalOrdinal,
                  })
                }
              >
                <Send size={16} aria-hidden="true" />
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
      {!playbackOnly && onEditScoreEntry && (
        <ScoreAuthoring
          key={sceneId}
          project={project}
          scene={scene}
          scenes={scenes}
          markers={markers}
          cues={project.cues ?? []}
          onEditScoreEntry={onEditScoreEntry}
        />
      )}
    </section>
  );
}
