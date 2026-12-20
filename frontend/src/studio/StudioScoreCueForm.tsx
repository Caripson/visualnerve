import { useMemo, useState } from 'react';
import { isBehaviorMessageName } from '../behaviors/language';
import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import type { Scene, StudioProjectV1 } from './document';
import { scoreWaitOptions, type ScoreWaitKind } from './score-cue-labels';
import { mediaWaitChoices, type StudioMediaWaitChoice } from './score-media-waits';
import type { StudioMarker, StudioScoreCue } from './score-runtime';
import { studioScoreWaitDurationLimitMs } from './score-tempo';
import {
  parseScoreFrame,
  scoreMarkerLabel,
  ScoreEntryForm,
  type ScoreEntryFormOptions,
} from './StudioScoreEventForms';

function choiceKey({ target, targetId }: Pick<StudioMediaWaitChoice, 'target' | 'targetId'>) {
  return target + ':' + targetId;
}

function choiceName(choice: StudioMediaWaitChoice) {
  return `${choice.target === 'audio' ? 'Audio' : 'Video'} · ${choice.name}`;
}

function waitDurationMs(value: string) {
  const seconds = Number(value);
  const ms = Math.round(seconds * 1000);
  // Decimal input such as 1.001 s can multiply to 1000.9999999999999.
  return ms >= 1 && ms <= studioScoreWaitDurationLimitMs && ms / 1000 === seconds ? ms : undefined;
}

export default function StudioScoreCueForm({
  project,
  waitKind,
  scene,
  scenes,
  markers,
  cue,
  initialFrame,
  ...options
}: {
  project: StudioProjectV1;
  waitKind?: ScoreWaitKind;
  scene: Scene;
  scenes: ReadonlyMap<string, Scene>;
  markers: readonly StudioMarker[];
  cue?: StudioScoreCue;
  initialFrame?: number;
} & ScoreEntryFormOptions<StudioScoreCue>) {
  const [kind, setKind] = useState<StudioScoreCue['action']['kind']>(
    cue?.action.kind ?? waitKind ?? 'wait',
  );
  const [frameText, setFrameText] = useState(String(initialFrame ?? cue?.frame ?? 0));
  const [signal, setSignal] = useState(cue?.action.kind === 'wait' ? cue.action.signal : '');
  const [markerId, setMarkerId] = useState(cue?.action.markerId ?? '');
  const [cueError, setCueError] = useState('');
  const waiting = kind !== 'goto' && kind !== 'loop';
  const [device, setDevice] = useState(
    cue?.action.kind === 'waitInput' ? cue.action.device : undefined,
  );
  const [seconds, setSeconds] = useState(
    cue?.action.kind === 'waitTime' ? String(cue.action.durationMs / 1000) : '1',
  );
  const durationMs = waitDurationMs(seconds);
  const missingMarker = !!markerId && !markers.some(({ id }) => id === markerId);
  const original = cue?.action.kind === 'waitMedia' ? cue.action : undefined;
  const [source, setSource] = useState(original ? choiceKey(original) : '');
  const [until, setUntil] = useState(
    original?.nextCue ? 'next' : String(original?.cuePointMs ?? 'end'),
  );
  const frame = parseScoreFrame(frameText, scene.frameCount);
  const choices = useMemo(
    () =>
      kind === 'waitMedia' && frame !== undefined
        ? mediaWaitChoices(project, { sceneId: scene.id, frame })
        : [],
    [project, scene.id, frame, kind],
  );
  const selected = source
    ? choices.find((item) => choiceKey(item) === source)
    : choices.length === 1
      ? choices[0]
      : undefined;
  const cueMissing =
    !!selected &&
    until !== 'end' &&
    until !== 'next' &&
    !selected.cuePoints.some(({ timeMs }) => String(timeMs) === until);
  const otherWaits =
    waiting && frame !== undefined
      ? project.cues?.filter(
          (point) =>
            point.sceneId === scene.id &&
            point.frame === frame &&
            point.id !== cue?.id &&
            point.action.kind !== 'goto' &&
            point.action.kind !== 'loop',
        )
      : undefined;
  const duplicate = kind !== 'wait' && otherWaits?.some((point) => point.action.kind === kind);
  const unavailable =
    duplicate ||
    (kind === 'waitTime' && durationMs === undefined) ||
    (kind === 'waitMedia' && (!selected || cueMissing));
  const nameCounts = new Map<string, number>();
  for (const choice of choices) {
    const name = choiceName(choice);
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  }

  function mediaHint() {
    if (!choices.length) return 'Choose a frame with an active audio clip or video span.';
    if (!selected) return 'Choose the clip that should continue playing while the Score waits.';
    if (cueMissing) return 'Choose a cue point at or after this frame and before the clip ends.';
    const next = selected.cuePoints[0];
    if (until === 'next')
      return next
        ? `Next cue point · ${next.name || 'Unnamed'} · ${next.timeMs} ms. If no cue remains, the clip plays to its end.`
        : 'No cue remains. The clip will play to its end.';
    return next
      ? 'The clip keeps playing while the Score waits. Cue times are measured from the start of the original.'
      : 'The clip plays to its end. Add cue points in Cast under Preview media.';
  }

  return (
    <ScoreEntryForm
      {...options}
      kind="cue"
      original={cue}
      validationError={cueError}
      submitDisabled={(!waiting && !markers.length) || unavailable}
      prepare={(_, id) => {
        if (frame === undefined || unavailable) return;
        if (missingMarker || (!waiting && !markerId)) {
          setCueError('Choose a saved destination marker.');
          return;
        }
        const destination = markerId ? { markerId } : {};
        if (kind === 'waitInput')
          return {
            id,
            sceneId: scene.id,
            frame,
            action: { kind, ...(device && { device }), ...destination },
          };
        if (kind === 'waitTime') {
          if (durationMs === undefined) return;
          return { id, sceneId: scene.id, frame, action: { kind, durationMs, ...destination } };
        }
        if (kind === 'waitMedia') {
          if (!selected) return;
          const { target, targetId } = selected;
          return {
            id,
            sceneId: scene.id,
            frame,
            action: {
              kind,
              target,
              targetId,
              ...(until === 'next' && { nextCue: true as const }),
              ...(until !== 'end' && until !== 'next' && { cuePointMs: Number(until) }),
              ...destination,
            },
          };
        }
        if (kind === 'wait' && !isBehaviorMessageName(signal)) {
          setCueError('Enter a valid signal name.');
          return;
        }
        const action = kind === 'wait' ? { kind, signal, ...destination } : { kind, markerId };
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
          value={frameText}
          onChange={(event) => {
            setCueError('');
            setFrameText(event.currentTarget.value);
          }}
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
          {scoreWaitOptions.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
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
      {kind === 'waitInput' && (
        <label>
          Input device
          <select
            value={device ?? 'either'}
            onChange={(event) => {
              const { value } = event.currentTarget;
              setDevice(value === 'key' || value === 'pointer' ? value : undefined);
            }}
          >
            <option value="either">Click or key press</option>
            <option value="pointer">Click only</option>
            <option value="key">Key press only</option>
          </select>
        </label>
      )}
      {kind === 'waitTime' && (
        <label>
          Wait duration (seconds)
          <input
            type="number"
            min="0.001"
            step="0.001"
            max={studioScoreWaitDurationLimitMs / 1000}
            required
            value={seconds}
            aria-invalid={durationMs === undefined || undefined}
            onChange={(event) => setSeconds(event.currentTarget.value)}
          />
        </label>
      )}
      {kind === 'waitMedia' && (
        <>
          <label>
            Media source
            <select
              value={selected ? choiceKey(selected) : ''}
              required
              disabled={!choices.length}
              onChange={(event) => {
                setSource(event.currentTarget.value);
                setUntil('end');
              }}
            >
              {!selected && (
                <option value="" disabled>
                  {!choices.length ? 'No media at this frame' : 'Choose audio or video'}
                </option>
              )}
              {choices.map((choice, index) => {
                const name = choiceName(choice);
                return (
                  <option key={choiceKey(choice)} value={choiceKey(choice)}>
                    {nameCounts.get(name)! > 1 ? `${name} · ${index + 1}` : name}
                  </option>
                );
              })}
            </select>
          </label>
          {selected && (
            <label>
              Wait until
              <select
                value={until}
                aria-invalid={cueMissing || undefined}
                onChange={(event) => {
                  setSource(choiceKey(selected));
                  setUntil(event.currentTarget.value);
                }}
              >
                <option value="end">End of clip</option>
                <option value="next">Next cue point</option>
                {cueMissing && (
                  <option disabled value={until}>
                    Unavailable · {until} ms
                  </option>
                )}
                {selected.cuePoints.map(({ name, timeMs }) => (
                  <option value={timeMs} key={timeMs}>
                    {name || 'Unnamed'} · {timeMs} ms
                  </option>
                ))}
              </select>
            </label>
          )}
        </>
      )}
      {duplicate ? (
        <span className="studio-score-source-hint" role="status">
          Use only one {kind === 'waitMedia' ? 'media' : kind === 'waitInput' ? 'input' : 'timed'}{' '}
          wait per frame. Edit the existing cue or choose another frame.
        </span>
      ) : kind === 'waitTime' && durationMs === undefined ? (
        <span className="studio-score-source-hint" role="status">
          Enter 0.001–{studioScoreWaitDurationLimitMs / 1000} seconds with up to three decimal
          places.
        </span>
      ) : kind === 'waitMedia' ? (
        <span className="studio-score-source-hint" role="status">
          {mediaHint()}
        </span>
      ) : null}
      {!unavailable && !!otherWaits?.length && (
        <span className="studio-score-source-hint">
          The first wait to finish on this frame releases all its waits.
        </span>
      )}
      <label>
        Cue destination
        <select
          name="marker"
          value={markerId}
          required={!waiting}
          onChange={(event) => {
            setCueError('');
            setMarkerId(event.currentTarget.value);
          }}
        >
          <option value="">{waiting ? 'Continue in this scene' : 'Choose marker'}</option>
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
