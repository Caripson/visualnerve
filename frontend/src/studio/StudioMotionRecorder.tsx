import { ReactFlowProvider, ViewportPortal, useReactFlow, useStore } from '@xyflow/react';
import {
  Pause,
  Play,
  RotateCcw,
  StepBack,
  StepForward,
  Scissors,
  Redo2,
  Route,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type PointerEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from '../components/Modal';
import type { Graph } from '../model/types';
import { getStudioProject, type StudioProjectV1 } from './document';
import { projectStudioKeyframes, studioTrackSampler } from './keyframes';
import { motionOffsets } from './motion-path';
import {
  MotionCapture,
  extendMotionSpans,
  motionFrameAt,
  motionTimes,
  planStudioMotion,
  recordStudioMotion,
  shiftedPose,
  studioMotionLimits,
  type MotionPose,
  type StudioMotionInput,
  type StudioMotionPlan,
  type StudioMotionPoint,
} from './motion-recording';
import { stageSpriteMatrix } from './stage-sprite-rendering';
import { projectStudioSpriteProperties } from './sprite-properties';
import { projectStudioStage, projectStudioStageEffects } from './stage-projection';
import { StudioStageSprites } from './StudioStageSprites';
import { StudioStageViewport } from './StudioStageViewport';
import { useStudioDraftSave } from './useStudioDraftSave';
import './motion-recording.css';

interface Props {
  graph: Graph;
  sceneId: string;
  initialFrame: number;
  spanIds: readonly string[];
  onCancel: () => void;
  onSave: (input: StudioMotionInput) => Promise<void>;
}

function prepare({ graph, sceneId, spanIds, initialFrame }: Props) {
  try {
    const project = getStudioProject(graph);
    if (!project) throw new Error('Open a saved Studio project.');
    const ids = new Set(spanIds);
    const spans = project.spans.filter((s) => ids.has(s.id));
    const first = Math.max(...spans.map((s) => s.firstFrame));
    const end = Math.min(...spans.map((s) => s.endFrame));
    const start = initialFrame >= first && initialFrame < end ? initialFrame : first;
    return { project, plan: planStudioMotion(project, sceneId, start, spanIds) };
  } catch (e) {
    return { warning: e instanceof Error ? e.message : 'Choose timed sprites that share a frame.' };
  }
}

export default function StudioMotionRecorder(props: Props) {
  const [setup] = useState(() => prepare(props));
  const guard = useStudioDraftSave('The motion could not be saved.');
  return createPortal(
    <Modal
      title="Record motion"
      className="motion-recorder"
      close={props.onCancel}
      dismissible={!guard.saving}
    >
      {setup.plan ? (
        <ReactFlowProvider>
          <Session {...props} project={setup.project} plan={setup.plan} guard={guard} />
        </ReactFlowProvider>
      ) : (
        <p role="alert">{setup.warning}</p>
      )}
    </Modal>,
    document.fullscreenElement ?? document.body,
  );
}

type ActiveDrag = {
  button: HTMLButtonElement;
  pointer: number;
  target: number;
  origin: { x: number; y: number };
  screen: { x: number; y: number };
  delta: StudioMotionPoint;
  base: MotionPose;
  started?: number;
  capture?: MotionCapture;
  tick?: number;
};

function Session({
  graph,
  project,
  sceneId,
  plan,
  onCancel,
  onSave,
  guard,
}: Props & {
  project: StudioProjectV1;
  plan: StudioMotionPlan;
  guard: ReturnType<typeof useStudioDraftSave>;
}) {
  const { firstFrame, targets, maxFrames } = plan;
  const { save, saving, error, alert, clearError } = guard;
  const flow = useReactFlow();
  const zoom = useStore((state) => state.transform[2]);
  const start = useMemo(() => targets.map((t) => t.position), [targets]);
  const times = useMemo(() => motionTimes(project, plan), [project, plan]);
  const [frames, setFrames] = useState<MotionPose[]>([start]);
  const [index, setIndex] = useState(0);
  const [realTime, setRealTime] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [last, setLast] = useState('');
  const [spacing, setSpacing] = useState('1');
  const [closePath, setClosePath] = useState(false);
  const [review, setReview] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [showPath, setShowPath] = useState(true);
  const playOffset = useRef(0);
  const [dirty, setDirty] = useState(false);
  const [live, setLive] = useState<{ pose: MotionPose; index: number }>();
  const drag = useRef<ActiveDrag | undefined>(undefined);
  const limit = last === '' ? maxFrames : Number(last) - firstFrame + 1;
  const limitValid = Number.isSafeInteger(limit) && limit > 0 && limit <= maxFrames;
  const offset = live?.index ?? index;
  const frame = firstFrame + offset;
  const lastFrame = firstFrame + frames.length - 1;
  const busy = saving || !!live;
  const current = live?.pose ?? frames[index];
  const canEdit = !review && !saving && limitValid;
  const draft = useMemo(
    () => extendMotionSpans(project, plan, maxFrames),
    [project, plan, maxFrames],
  );
  const candidate = useMemo(() => {
    if (!review) return;
    const input: StudioMotionInput = {
      sceneId,
      firstFrame,
      keySpacing: Number(spacing),
      takes: targets.map(({ span }, i) => ({
        spanId: span.id,
        positions: frames.map((row, frame) =>
          closePath && frame === frames.length - 1 ? frames[0][i] : row[i],
        ),
      })),
    };
    try {
      const changed = recordStudioMotion(graph, input);
      const saved = getStudioProject(changed)!;
      return { input, saved, unchanged: changed === graph };
    } catch (e) {
      return { issue: e instanceof Error ? e.message : 'Check the recording.' };
    }
  }, [review, frames, sceneId, firstFrame, graph, targets, spacing, closePath]);
  const source = candidate?.saved ?? draft;
  const paths = useMemo(() => {
    if (!candidate?.saved || !showPath || frames.length < 2) return null;
    const tracks = new Map(
      candidate.saved.tracks?.filter((t) => t.property === 'position').map((t) => [t.spanId, t]),
    );
    return (
      <ViewportPortal>
        <svg
          className="motion-take-paths"
          aria-hidden="true"
          width="1"
          height="1"
          fill="none"
          strokeWidth={1.8 / zoom}
          strokeDasharray={6 / zoom + ' ' + 4 / zoom}
          style={{ filter: 'drop-shadow(0 0 ' + 1.5 / zoom + 'px white)' }}
        >
          {targets.map(({ span, sprite }) => {
            const track = tracks.get(span.id);
            if (!track) return null;
            const sample = studioTrackSampler(track);
            const offsetAt = motionOffsets(candidate.saved.cast, sprite, span);
            const steps = Math.min(360, frames.length - 1);
            const points = [];
            for (let i = 0; i <= steps; i++) {
              const frame =
                firstFrame - span.firstFrame + Math.round((i * (frames.length - 1)) / steps);
              const point = sample(frame);
              if (typeof point !== 'object') continue;
              const offset = offsetAt(frame);
              points.push([point.xPx + offset.xPx, point.yPx + offset.yPx].join(','));
            }
            return <polyline key={span.id} points={points.join(' ')} />;
          })}
        </svg>
      </ViewportPortal>
    );
  }, [candidate?.saved, showPath, targets, firstFrame, frames.length, zoom]);
  const { poses, stage, videos } = useMemo(() => {
    const position = { sceneId, frame };
    const poses = new Map(projectStudioKeyframes(source, position));
    if (!candidate?.saved)
      targets.forEach(({ sprite }, i) => {
        const pose = poses.get(sprite.id);
        if (pose) poses.set(sprite.id, { ...pose, position: current[i] });
      });
    const stage = projectStudioStage(source, poses);
    const { videos } = projectStudioStageEffects(source, { position, preview: true });
    return { poses, stage, videos };
  }, [source, sceneId, frame, current, candidate, targets]);
  const cast = useMemo(
    () => new Map(project.cast.map((member) => [member.id, member.content])),
    [project],
  );
  const rendered = new Map(stage.sprites.map((sprite) => [sprite.id, sprite]));

  function seek(next: number) {
    if (busy) return;
    setPlaying(false);
    setIndex(next);
  }
  function advance() {
    if (!canEdit || realTime || busy || index >= limit - 1) return;
    if (index === frames.length - 1) {
      setFrames([...frames, current]);
      setDirty(true);
    }
    seek(index + 1);
  }
  function replace(pose: MotionPose) {
    setFrames((rows) => rows.map((row, i) => (i === index ? pose : row)));
    setDirty(true);
  }
  function reset() {
    setPlaying(false);
    setReview(false);
    setDirty(false);
    clearError();
    setIndex(0);
    setFrames([start]);
    setSpacing('1');
    setClosePath(false);
  }
  function showReview(rows: MotionPose[]) {
    setFrames(rows);
    setLive(undefined);
    setReview(true);
    setPlaying(false);
    setIndex(0);
    setDirty(true);
  }
  function asWorld(event: PointerEvent<HTMLButtonElement>) {
    return flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }, { snapToGrid: false });
  }
  function down(event: PointerEvent<HTMLButtonElement>, target: number) {
    if (!canEdit || drag.current || event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    event.stopPropagation();
    const button = event.currentTarget;
    button.focus({ preventScroll: true });
    button.setPointerCapture(event.pointerId);
    drag.current = {
      button,
      pointer: event.pointerId,
      target,
      origin: asWorld(event),
      screen: { x: event.clientX, y: event.clientY },
      delta: { xPx: 0, yPx: 0 },
      base: current,
    };
  }
  function detach(active: ActiveDrag) {
    drag.current = undefined;
    if (active.tick !== undefined) cancelAnimationFrame(active.tick);
    if (active.button.hasPointerCapture(active.pointer))
      active.button.releasePointerCapture(active.pointer);
  }
  function sample(active: ActiveDrag, release: boolean) {
    if (active.started === undefined || !active.capture || drag.current !== active) return;
    const elapsed = (performance.now() - active.started) * speed;
    const end = release || elapsed >= times[limit];
    const next = active.capture.sample(elapsed, active.delta, end);
    if (end) {
      detach(active);
      showReview(active.capture.frames);
      return;
    }
    setLive({ pose: shiftedPose(active.base, active.delta), index: next });
    if (active.tick === undefined)
      active.tick = requestAnimationFrame(() => {
        active.tick = undefined;
        sample(active, false);
      });
  }
  function move(event: PointerEvent<HTMLButtonElement>, release = false) {
    const active = drag.current;
    if (!active || active.button !== event.currentTarget || active.pointer !== event.pointerId)
      return;
    event.stopPropagation();
    if (active.started === undefined) {
      if (Math.hypot(event.clientX - active.screen.x, event.clientY - active.screen.y) < 2) {
        if (release) detach(active);
        return;
      }
      active.started = performance.now();
      if (realTime) active.capture = new MotionCapture(active.base, times, limit);
    }
    const at = asWorld(event);
    active.delta = { xPx: at.x - active.origin.x, yPx: at.y - active.origin.y };
    if (realTime) {
      sample(active, release);
      return;
    }
    const pose = shiftedPose(active.base, active.delta, active.target);
    if (release) {
      detach(active);
      setLive(undefined);
      replace(pose);
    } else setLive({ pose, index });
  }
  function cancelDrag(event?: PointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    if (
      !active ||
      (event && (event.pointerId !== active.pointer || event.currentTarget !== active.button))
    )
      return;
    detach(active);
    setLive(undefined);
  }
  useEffect(() => {
    const cancel = () => {
      cancelDrag();
      setPlaying(false);
    };
    window.addEventListener('blur', cancel);
    window.addEventListener('resize', cancel);
    return () => {
      window.removeEventListener('blur', cancel);
      window.removeEventListener('resize', cancel);
      if (drag.current) detach(drag.current);
    };
  }, []);
  useEffect(() => {
    if (!playing) return;
    const started = performance.now() - playOffset.current;
    let tick = 0;
    const animate = () => {
      const elapsed = performance.now() - started;
      setIndex(motionFrameAt(times, elapsed, frames.length));
      if (elapsed >= times[frames.length]) setPlaying(false);
      else tick = requestAnimationFrame(animate);
    };
    tick = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(tick);
  }, [playing, frames, times]);
  function nudge(event: KeyboardEvent<HTMLButtonElement>, target: number) {
    if (!canEdit || busy || realTime || event.ctrlKey || event.metaKey || event.altKey) return;
    const distance = event.shiftKey ? 10 : 1;
    const x = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    const y = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!x && !y) return;
    event.stopPropagation();
    event.preventDefault();
    replace(shiftedPose(current, { xPx: x * distance, yPx: y * distance }, target));
  }
  const names = targets.map((t) => t.sprite.name).join(', ');
  const overwrite = useMemo(() => {
    const channels = new Map(targets.map(({ span }) => [span.id, span.firstFrame]));
    return (project.tracks ?? []).reduce((n, t) => {
      const start = channels.get(t.spanId);
      if (start === undefined || t.property !== 'position') return n;
      return (
        n +
        t.keyframes.filter((k) => start + k.frame >= firstFrame && start + k.frame <= lastFrame)
          .length
      );
    }, 0);
  }, [targets, project, firstFrame, lastFrame]);
  const problem =
    error ||
    candidate?.issue ||
    (!limitValid
      ? 'Choose a last frame between ' + firstFrame + ' and ' + (firstFrame + maxFrames - 1) + '.'
      : '');
  return (
    <div
      className="motion-session"
      onKeyDown={(event) => {
        if (
          event.code === 'Numpad3' &&
          event.target instanceof HTMLElement &&
          !event.target.matches('input,select')
        ) {
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) advance();
        }
      }}
    >
      <div className="motion-session-heading">
        <strong title={names}>{targets.length > 1 ? targets.length + ' sprites' : names}</strong>
        <span data-recording={realTime && !!live}>
          {review ? 'Review' : realTime ? (live ? 'Recording' : 'Ready to drag') : 'Step recording'}
        </span>
        <output aria-label="Recording frame">Frame {frame}</output>
      </div>
      <div className="motion-session-stage" role="group" aria-label="Recording Stage">
        <StudioStageViewport
          coordinates={null}
          frame={project.stageFrame}
          stageOnly={false}
          sprites={stage.sprites}
          cast={stage.cast}
          drawing={false}
        >
          <StudioStageSprites
            graph={graph}
            project={stage}
            selection=""
            choose={() => {}}
            interactive={false}
            animation={poses}
            media={videos}
          />
          {paths}
          {!review && (
            <ViewportPortal>
              {targets.map(({ sprite }, i) => {
                const placed = rendered.get(sprite.id);
                const content = placed && cast.get(placed.castId);
                const pose =
                  placed &&
                  content &&
                  projectStudioSpriteProperties(placed, content, {
                    animation: poses.get(sprite.id),
                  });
                if (!pose) return null;
                const { xPx, yPx, widthPx, heightPx, rotationRad } = pose.transform;
                return (
                  <button
                    key={sprite.id}
                    type="button"
                    className="motion-handle nodrag nopan"
                    aria-label={'Record ' + sprite.name}
                    disabled={!canEdit}
                    data-live={!!live}
                    style={{
                      left: xPx,
                      top: yPx,
                      width: widthPx,
                      height: heightPx,
                      transform:
                        stageSpriteMatrix(pose.transform, pose.scale) ??
                        'rotate(' + rotationRad + 'rad) scale(' + pose.scale + ')',
                      outlineWidth: 2 / zoom / pose.scale,
                      outlineOffset: 2 / zoom / pose.scale,
                    }}
                    onPointerDown={(event) => down(event, i)}
                    onPointerMove={(event) => move(event)}
                    onPointerUp={(event) => move(event, true)}
                    onPointerCancel={cancelDrag}
                    onLostPointerCapture={cancelDrag}
                    onKeyDown={(event) => nudge(event, i)}
                  />
                );
              })}
            </ViewportPortal>
          )}
        </StudioStageViewport>
      </div>
      <div className="motion-session-tools">
        {review ? (
          <button
            type="button"
            aria-label={playing ? 'Pause take' : 'Play take'}
            title={playing ? 'Pause take' : 'Play take'}
            disabled={saving || (!!problem && !!candidate?.issue)}
            className="primary"
            onClick={() => {
              if (!playing) {
                const from = index === frames.length - 1 ? 0 : index;
                playOffset.current = times[from];
                setIndex(from);
              }
              setPlaying(!playing);
            }}
          >
            {playing ? <Pause size={16} /> : <Play size={16} fill="currentColor" />}
          </button>
        ) : null}
        <button
          type="button"
          disabled={busy || !index}
          aria-label="Step back"
          title="Step back"
          onClick={() => seek(index - 1)}
        >
          <StepBack size={16} />
        </button>
        <input
          type="range"
          min={firstFrame}
          max={live && realTime ? firstFrame + limit - 1 : lastFrame}
          step="1"
          value={frame}
          aria-label="Take frame"
          disabled={busy || frames.length < 2}
          onChange={(event) => seek(Number(event.target.value) - firstFrame)}
        />
        <button
          type="button"
          aria-label="Step forward"
          title="Step forward (Numpad 3)"
          disabled={
            busy ||
            (review ? index >= frames.length - 1 : !canEdit || realTime || index >= limit - 1)
          }
          onClick={review ? () => seek(index + 1) : advance}
        >
          <StepForward size={16} />
        </button>
        {review && (
          <button
            type="button"
            aria-label="Show motion path"
            title="Show motion path"
            aria-pressed={showPath}
            disabled={!candidate?.saved || frames.length < 2}
            onClick={() => setShowPath(!showPath)}
          >
            <Route size={16} />
          </button>
        )}
        {frames.length > 1 && (
          <button
            type="button"
            title="Trim after current frame"
            aria-label="Trim after current frame"
            disabled={busy || index === frames.length - 1 || playing}
            onClick={() => {
              if (index < 2) setClosePath(false);
              setFrames(frames.slice(0, index + 1));
            }}
          >
            <Scissors size={15} />
          </button>
        )}
      </div>
      <aside className="motion-session-options">
        {!review ? (
          <>
            <label>
              Recording mode
              <select
                data-modal-initial-focus
                value={realTime ? 'live' : 'step'}
                disabled={busy || dirty}
                onChange={(event) => setRealTime(event.target.value === 'live')}
              >
                <option value="step">Step recording</option>
                <option value="live">Real-time recording</option>
              </select>
            </label>
            {realTime ? (
              <label>
                Recording speed
                <select
                  value={speed}
                  disabled={busy}
                  onChange={(event) => setSpeed(Number(event.target.value))}
                >
                  <option value={1}>1× · Score tempo</option>
                  <option value={0.5}>½×</option>
                  <option value={0.25}>¼×</option>
                </select>
              </label>
            ) : null}
            <label>
              Last frame (inclusive)
              <input
                type="number"
                min={firstFrame}
                max={firstFrame + maxFrames - 1}
                placeholder={String(firstFrame + maxFrames - 1)}
                value={last}
                disabled={busy || dirty}
                onChange={(event) => setLast(event.target.value)}
              />
            </label>
            <p>
              {realTime
                ? 'Drag to start. Release to review. Selected sprites move together. Slower recording gives you more time to draw the path.'
                : 'Step forward, then drag a sprite or use its arrow keys. Shift moves ten pixels. Use Numpad 3 for the next frame.'}
            </p>
            <p>
              Starts at frame {firstFrame}.{' '}
              {maxFrames > plan.existingFrames
                ? 'Spans can extend through frame ' + (firstFrame + maxFrames - 1) + '.'
                : 'Recording stops at frame ' + (firstFrame + maxFrames - 1) + '.'}
            </p>
          </>
        ) : (
          <>
            <strong>
              Frames {firstFrame}–{lastFrame}
            </strong>
            <p>
              {frames.length} {frames.length === 1 ? 'frame' : 'frames'} ·{' '}
              {(times[frames.length] / 1000).toFixed(2)} s at Score tempo
            </p>
            <label>
              Key spacing (frames)
              <input
                type="number"
                min={1}
                max={studioMotionLimits.frames}
                value={spacing}
                disabled={saving || playing}
                onChange={(event) => {
                  clearError();
                  setSpacing(event.target.value);
                }}
              />
            </label>
            <p>
              {spacing === '1'
                ? 'Save a key on every frame.'
                : 'Save a key every ' + (spacing || '…') + ' frames, plus the final pose.'}{' '}
              A wider spacing leaves fewer keys to adjust in Tweening.
            </p>
            {frames.length > 2 && (
              <label className="motion-close-path">
                <input
                  type="checkbox"
                  checked={closePath}
                  disabled={saving || playing}
                  onChange={(event) => {
                    clearError();
                    setClosePath(event.target.checked);
                  }}
                />
                End at starting position
              </label>
            )}
            {!!overwrite && (
              <p>
                {overwrite} existing position{' '}
                {overwrite === 1 ? 'key keeps its' : 'keys keep their'} timing and easing. The take
                replaces the positions.
              </p>
            )}
            {frames.length > plan.existingFrames && (
              <p>
                Extends {lastFrame >= plan.scene.frameCount ? 'the scene and ' : ''}shorter spans
                through frame {lastFrame}.
              </p>
            )}
            {candidate?.unchanged && <p>These positions are already saved.</p>}
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setPlaying(false);
                if (closePath) {
                  setFrames([...frames.slice(0, -1), frames[0]]);
                  setClosePath(false);
                }
                setReview(false);
                setRealTime(false);
                clearError();
              }}
            >
              <Redo2 size={15} /> Edit frames
            </button>
          </>
        )}
      </aside>
      {problem && (
        <p className="motion-session-error" role="alert" ref={alert} tabIndex={-1}>
          {problem}
        </p>
      )}
      <div className="modal-actions">
        {dirty && (
          <button type="button" disabled={busy} onClick={reset}>
            <RotateCcw size={15} /> Start over
          </button>
        )}
        <button type="button" disabled={saving} onClick={onCancel}>
          Cancel
        </button>
        {review ? (
          <button
            type="button"
            className="primary"
            disabled={!candidate?.input || candidate.unchanged || saving || playing}
            onClick={() => {
              if (candidate?.input)
                void save(
                  () => onSave(candidate.input),
                  () => {},
                );
            }}
          >
            Save motion
          </button>
        ) : (
          <button
            type="button"
            className="primary"
            disabled={!dirty || busy || !limitValid}
            onClick={() => showReview(frames)}
          >
            Review take
          </button>
        )}
      </div>
    </div>
  );
}
