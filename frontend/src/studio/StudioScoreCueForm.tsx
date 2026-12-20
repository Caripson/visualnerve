import { useMemo, useState } from 'react';
import { isBehaviorMessageName } from '../behaviors/language';
import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import type { Scene, StudioProjectV1 } from './document';
import { mediaWaitChoices, type StudioMediaWaitChoice } from './score-media-waits';
import type { StudioMarker, StudioScoreCue } from './score-runtime';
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

export default function StudioScoreCueForm({
  project,
  waitForMedia,
  scene,
  scenes,
  markers,
  cue,
  initialFrame,
  ...options
}: {
  project: StudioProjectV1;
  waitForMedia?: boolean;
  scene: Scene;
  scenes: ReadonlyMap<string, Scene>;
  markers: readonly StudioMarker[];
  cue?: StudioScoreCue;
  initialFrame?: number;
} & ScoreEntryFormOptions<StudioScoreCue>) {
  const [kind, setKind] = useState<StudioScoreCue['action']['kind']>(
    cue?.action.kind ?? (waitForMedia ? 'waitMedia' : 'wait'),
  );
  const [frameText, setFrameText] = useState(String(initialFrame ?? cue?.frame ?? 0));
  const [signal, setSignal] = useState(cue?.action.kind === 'wait' ? cue.action.signal : '');
  const [markerId, setMarkerId] = useState(cue?.action.markerId ?? '');
  const [cueError, setCueError] = useState('');
  const waiting = kind === 'wait' || kind === 'waitMedia';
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
  const duplicate =
    kind === 'waitMedia' &&
    project.cues?.some(
      (point) =>
        point.sceneId === scene.id &&
        point.frame === frame &&
        point.action.kind === 'waitMedia' &&
        point.id !== cue?.id,
    );
  const unavailable = kind === 'waitMedia' && (!selected || cueMissing || duplicate);
  const nameCounts = new Map<string, number>();
  for (const choice of choices) {
    const name = choiceName(choice);
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  }

  function mediaHint() {
    if (duplicate)
      return 'Use only one media wait per frame. Edit the existing cue or choose another frame.';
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
        if (frame === undefined) return;
        if (missingMarker || (!waiting && !markerId)) {
          setCueError('Choose a saved destination marker.');
          return;
        }
        if (kind === 'waitMedia') {
          if (!selected || unavailable) return;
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
              ...(markerId && { markerId }),
            },
          };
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
          <option value="waitMedia">Wait for media</option>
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
          <span className="studio-score-source-hint" role="status">
            {mediaHint()}
          </span>
        </>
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
