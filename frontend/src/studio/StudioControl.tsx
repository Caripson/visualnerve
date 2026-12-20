import {
  CornerUpLeft,
  Pause,
  Play,
  Repeat,
  SkipBack,
  Square,
  StepBack,
  StepForward,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { studioMonitorRates, type StudioMonitorRate } from '../simulation/protocol';
import type { Scene, StudioProjectV1 } from './document';
import { isStudioScoreEffectEnabled } from './score-effects';
import type { StudioScoreLoopRange } from './score-runtime';
import { indexStudioTempoPoints, studioTempoFpsAt } from './score-tempo';
import { StudioMasterVolume } from './StudioMasterVolume';
import './control.css';

export interface StudioControlOptions {
  surface: 'panel' | 'stage';
  rate: StudioMonitorRate;
  onRateChange: (rate: StudioMonitorRate) => void;
  onLoopScene?: (range: StudioScoreLoopRange) => void;
}

interface StudioControlProps extends StudioControlOptions {
  scene: Scene;
  frame: number;
  project: Pick<StudioProjectV1, 'tempoPoints' | 'disabledScoreEffects'>;
  scriptTempoFps?: number;
  loop?: StudioScoreLoopRange;
  error?: string;
  onPlay?: () => void;
  onPause?: () => void;
  onStop?: () => void;
  onRewind?: () => void;
  onLeavePreview?: () => void;
  onStep?: (direction: -1 | 1) => void;
  onFrame?: (frame: number) => void;
  onClearLoop?: () => void;
}

function action(label: string, Icon: LucideIcon, trigger?: () => void, pressed?: boolean) {
  return (
    <button
      type="button"
      className="studio-action-icon"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      onClick={trigger}
      disabled={!trigger}
    >
      <Icon size={16} aria-hidden="true" />
    </button>
  );
}

export function StudioControl({
  surface,
  scene,
  frame,
  project,
  scriptTempoFps,
  rate,
  onRateChange,
  loop,
  error,
  onPlay,
  onPause,
  onStop,
  onRewind,
  onLeavePreview,
  onStep,
  onFrame,
  onLoopScene,
  onClearLoop,
}: StudioControlProps) {
  const panel = surface === 'panel';
  const [draft, setDraft] = useState<string>();
  const tempo = useMemo(() => indexStudioTempoPoints(project.tempoPoints), [project.tempoPoints]);
  const fps =
    scriptTempoFps ??
    studioTempoFpsAt(
      isStudioScoreEffectEnabled(project, 'tempo') ? tempo.get(scene.id) : undefined,
      frame,
    );
  const last = scene.frameCount - 1;
  const startLoop =
    onLoopScene &&
    (() => onLoopScene({ sceneId: scene.id, firstFrame: 0, endFrame: scene.frameCount }));
  const step = (direction: -1 | 1) =>
    onStep && (loop || (direction > 0 ? frame < last : frame > 0))
      ? () => onStep(direction)
      : undefined;
  const frameInput = (
    <input
      type="number"
      aria-label="Frame"
      title={`${scene.name} · Frame 0–${last} · Enter to preview`}
      disabled={!onFrame}
      min={0}
      max={last}
      step={1}
      value={draft ?? frame}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={() => setDraft(undefined)}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return;
        event.stopPropagation();
        event.preventDefault();
        if (event.key === 'Enter' && draft !== undefined) {
          const field = event.currentTarget;
          if (!Number.isSafeInteger(field.valueAsNumber) || !field.reportValidity()) return;
          onFrame?.(field.valueAsNumber);
        }
        setDraft(undefined);
      }}
    />
  );
  return (
    <div
      className="studio-control"
      data-surface={surface}
      role="group"
      aria-label={panel ? 'Control panel' : 'Stage playback controls'}
    >
      <div className="studio-control-actions">
        {action('Rewind', SkipBack, onRewind)}
        {panel && action('Step backward', StepBack, step(-1))}
        {action('Play', Play, onPlay)}
        {action('Pause', Pause, onPause)}
        {action('Stop run', Square, onStop)}
        {panel && action('Step forward', StepForward, step(1))}
        {panel &&
          action(
            loop ? 'Clear loop' : 'Loop scene',
            Repeat,
            loop ? onClearLoop : startLoop,
            !!loop,
          )}
        {onLeavePreview && action('Leave preview', CornerUpLeft, onLeavePreview)}
        {!panel && frameInput}
        <StudioMasterVolume />
      </div>
      {panel && (
        <div className="studio-control-readout">
          <label>
            Frame {frameInput} / {last}
          </label>
          <span title="Target frames per second at the selected playback speed">
            {Number((fps * rate).toFixed(2))} fps
          </span>
          <select
            aria-label="Playback speed"
            title="Playback speed for this workspace"
            value={rate}
            onChange={(event) => {
              const next = studioMonitorRates.find(
                (value) => value === Number(event.currentTarget.value),
              );
              if (next) onRateChange(next);
            }}
          >
            {studioMonitorRates.map((value) => (
              <option key={value} value={value}>
                {value}×
              </option>
            ))}
          </select>
        </div>
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
