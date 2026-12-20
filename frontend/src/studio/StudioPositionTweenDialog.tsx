import { isStudioScoreEffectEnabled } from './score-effects';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from '../components/Modal';
import { Field } from '../components/Field';
import type { Graph } from '../model/types';
import {
  getStudioProject,
  type StudioPositionTween,
  type StudioTrack,
  type ScoreSpan,
  type SpriteInstance,
  type StudioProjectV1,
} from './document';
import { motionOffsets, sampleMotionPath, type MotionPoint } from './motion-path';
import type { StudioPositionSegmentEdit } from './position-tween';
import {
  indexStudioTempoPoints,
  studioTempoRateAt,
  studioScoreFrameTicks,
  studioScoreTicksPerSecond,
} from './score-tempo';
import { studioKeyframeEasingLabels } from './StudioKeyframesPanel';
import { useStudioDraftSave } from './useStudioDraftSave';
import './position-tween.css';

interface Props {
  graph: Graph;
  trackId: string;
  onCancel: () => void;
  onSave: (
    tween: StudioPositionTween | null,
    segments: readonly StudioPositionSegmentEdit[],
  ) => Promise<void>;
}

type Path = ReturnType<typeof sampleMotionPath>;
const rate = studioScoreTicksPerSecond / studioScoreFrameTicks;
const title = 'Sprite Tweening';

function fit(points: MotionPoint[]) {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const { x, y } of points) {
    left = Math.min(x, left);
    top = Math.min(y, top);
    right = Math.max(x, right);
    bottom = Math.max(y, bottom);
  }
  const scale = Math.min(426 / Math.max(1, right - left), 206 / Math.max(1, bottom - top));
  return ({ x, y }: MotionPoint) => ({
    x: 240 + (x - left - (right - left) / 2) * scale,
    y: 130 + (y - top - (bottom - top) / 2) * scale,
  });
}

function PathDiagram({
  path,
  index,
  choose,
  frame,
}: {
  path: Path;
  index: number;
  choose: (index: number) => void;
  frame: number;
}) {
  const { map, lines, keys, dots, route, diamonds } = useMemo(() => {
    const map = fit(path.vertices);
    const lines = path.segments.map(({ points }) =>
      points
        .map((point) => {
          const { x, y } = map(point);
          return `${x},${y}`;
        })
        .join(' '),
    );
    const keys = path.waypoints.map(({ point }) => map(point));
    const route = path.vertices
      .map((point) => {
        const { x, y } = map(point);
        return `${x},${y}`;
      })
      .join(' ');
    const r = lines.length > 128 ? 1.5 : 6;
    const diamonds = keys
      .map(({ x, y }) => `M${x} ${y - r}l${r} ${r} -${r} ${r} -${r} -${r}Z`)
      .join(' ');
    return { map, lines, keys, route, diamonds, dots: path.samples.map(({ point }) => map(point)) };
  }, [path]);
  const sampled = path.pointAt(frame);
  const marker = sampled && map(sampled);
  // Keep the entire static path out of the per-frame playback update. A dense
  // recording uses a single hit target, not a separate DOM element for each key.
  const artwork = useMemo(
    () => (
      <g>
        <polyline points={route} fill="none" stroke="var(--subtle)" strokeWidth={2} />
        {lines[index] && (
          <polyline points={lines[index]} fill="none" stroke="var(--accent)" strokeWidth={3} />
        )}
        {dots.map(({ x, y }, i) => (
          <circle key={i} cx={x} cy={y} r={2.25} fill="var(--muted)" />
        ))}
        <path d={diamonds} strokeWidth={2} stroke="var(--accent)" fill="var(--surface)" />
        {keys.slice(index, index + 2).map(({ x, y }, i) => (
          <rect
            key={i}
            x={-4.5}
            y={-4.5}
            width={9}
            height={9}
            transform={`translate(${x} ${y}) rotate(45)`}
            fill="var(--accent)"
          />
        ))}
        <g fill="none" stroke="transparent" strokeWidth={20} strokeLinecap="round">
          {lines.length <= 128 ? (
            lines.map((points, i) => (
              <polyline
                key={i}
                points={points}
                data-tween-segment={i + 1}
                onClick={() => choose(i)}
              >
                <title>Segment {i + 1}</title>
              </polyline>
            ))
          ) : (
            <polyline
              points={route}
              data-tween-segment="all"
              onClick={(event) => {
                const transform = event.currentTarget.getScreenCTM();
                if (!transform) return;
                const click = new DOMPoint(event.clientX, event.clientY).matrixTransform(
                  transform.inverse(),
                );
                choose(nearestSegment(click, path, map));
              }}
            />
          )}
        </g>
      </g>
    ),
    [route, lines, index, dots, diamonds, keys, choose, path, map],
  );
  return (
    <svg role="img" aria-label="Motion path" viewBox="0 0 480 260">
      {artwork}
      {marker && (
        <circle
          cx={marker.x}
          cy={marker.y}
          r={8}
          fill="#f98c35"
          stroke="var(--surface)"
          strokeWidth={2}
          pointerEvents="none"
        />
      )}
    </svg>
  );
}

function nearestSegment(click: MotionPoint, path: Path, map: (point: MotionPoint) => MotionPoint) {
  let nearest = 0,
    best = Infinity;
  path.segments.forEach(({ points }, index) => {
    let a = map(points[0]);
    for (let i = 1; i < points.length; i++) {
      const b = map(points[i]);
      const dx = b.x - a.x,
        dy = b.y - a.y;
      const t = ((click.x - a.x) * dx + (click.y - a.y) * dy) / (dx * dx + dy * dy || 1);
      const clamped = Math.max(0, Math.min(1, t));
      const distance = (click.x - a.x - clamped * dx) ** 2 + (click.y - a.y - clamped * dy) ** 2;
      if (distance < best) {
        nearest = index;
        best = distance;
      }
      a = b;
    }
  });
  return nearest;
}

function Curvature({
  value,
  onChange,
  label,
}: {
  value: number;
  onChange: (value: number) => void;
  label: string;
}) {
  return (
    <label className="position-tween-curve">
      <span>
        {label} <strong>{value.toFixed(2)}</strong>
      </span>
      <input
        type="range"
        min={0}
        max={2}
        step={0.05}
        aria-label={label}
        data-modal-initial-focus={label === 'Curvature' || undefined}
        value={value}
        onChange={(event) => onChange(+event.target.value)}
      />
      <span>
        <span>Linear</span>
        <span>Normal</span>
        <span>Extreme</span>
      </span>
    </label>
  );
}

function Editor({
  project,
  span,
  sprite,
  track,
  onSave,
  onCancel,
}: Pick<Props, 'onCancel' | 'onSave'> & {
  project: StudioProjectV1;
  span: ScoreSpan;
  sprite: SpriteInstance;
  track: StudioTrack;
}) {
  const { alert, error, save, saving, clearError } = useStudioDraftSave(
    'The tween could not be saved.',
  );
  const [base, setBase] = useState<StudioPositionTween | null>(track.positionTween ?? null);
  const [overrides, setOverrides] = useState(
    () =>
      new Map(
        track.keyframes.flatMap((key) =>
          key.curvature === undefined ? [] : [[key.id, key.curvature] as const],
        ),
      ),
  );
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const path = useMemo(() => {
    const keyframes = track.keyframes.map((key) => ({ ...key, curvature: overrides.get(key.id) }));
    return sampleMotionPath(
      { ...track, keyframes, positionTween: base ?? undefined },
      motionOffsets(project.cast, sprite, span),
    );
  }, [track, base, overrides, project, sprite, span]);
  const first = path.waypoints[0].key;
  const last = path.waypoints.at(-1)!.key;
  const [frame, setFrame] = useState(first.frame);
  const selected = path.segments[index];
  const closed =
    first !== last && first.value.xPx === last.value.xPx && first.value.yPx === last.value.yPx;
  const start = span.firstFrame;
  const curvature = base?.curvature ?? 0;
  const options = useMemo(
    () =>
      path.segments.map(({ key, next }, i) => (
        <option key={key.id} value={key.id}>
          {i + 1} · Frames {start + key.frame}–{start + next.frame}
          {key.curvature === undefined ? '' : ' · Custom'}
        </option>
      )),
    [path, start],
  );
  const overridesForSave = () =>
    track.keyframes.flatMap((key) =>
      overrides.get(key.id) === key.curvature
        ? []
        : [{ keyframeId: key.id, curvature: overrides.get(key.id) ?? null }],
    );
  const playFrom = useRef(first.frame);
  const tempo = useMemo(() => {
    const scene = project.channels.find((c) => c.id === span.channelId)?.sceneId;
    return scene
      ? indexStudioTempoPoints(
          isStudioScoreEffectEnabled(project, 'tempo') ? project.tempoPoints : undefined,
        ).get(scene)
      : undefined;
  }, [project, span.channelId]);
  useEffect(() => {
    if (!playing || saving) return;
    let current = playFrom.current;
    let due = performance.now();
    let timer: number;
    function schedule() {
      const now = performance.now();
      due = Math.max(now - 100, due) + 1000 / (rate * studioTempoRateAt(tempo, start + current));
      timer = window.setTimeout(
        () => {
          current = current >= last.frame ? first.frame : current + 1;
          setFrame(current);
          schedule();
        },
        Math.max(0, Math.ceil(due - now)),
      );
    }
    schedule();
    return () => window.clearTimeout(timer);
  }, [playing, saving, first.frame, last.frame, tempo, start]);

  const choose = useCallback(
    (i: number) => {
      if (saving || !path.segments[i]) return;
      setPlaying(false);
      setIndex(i);
      setFrame(path.segments[i].key.frame);
    },
    [saving, path],
  );

  function override(value?: number) {
    const next = new Map(overrides);
    if (value === undefined) next.delete(selected.key.id);
    else next.set(selected.key.id, value);
    setOverrides(next);
  }
  return (
    <Modal title={title} className="position-tween-dialog" close={onCancel} dismissible={!saving}>
      <form
        noValidate
        aria-busy={saving}
        onChange={clearError}
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setPlaying(false);
          void save(
            () => onSave(base, overridesForSave()),
            () => {},
          );
        }}
      >
        <fieldset disabled={saving} className="position-tween-layout">
          <div className="position-tween-preview">
            <div className="position-tween-heading">
              <strong>{sprite.name}</strong>
              <span>
                {path.waypoints.length} position {path.waypoints.length === 1 ? 'key' : 'keys'}
              </span>
            </div>
            <PathDiagram path={path} index={index} frame={frame} choose={choose} />
            <div className="position-tween-playback">
              <button
                type="button"
                className="primary"
                aria-label={playing ? 'Pause preview' : 'Play preview'}
                disabled={!selected}
                onClick={() => {
                  playFrom.current = frame;
                  setPlaying(!playing);
                }}
              >
                {playing ? <Pause size={15} /> : <Play size={15} fill="currentColor" />}
              </button>
              <input
                aria-label="Preview frame"
                type="range"
                disabled={!selected}
                min={start + first.frame}
                max={start + last.frame}
                value={start + frame}
                onChange={(event) => {
                  setPlaying(false);
                  setFrame(+event.target.value - start);
                }}
              />
              <span>Frame {start + frame}</span>
            </div>
            <p>
              {selected
                ? 'Click a segment to adjust it. Diamonds mark keyframes. Dots mark equal frame intervals.'
                : 'Add a second position keyframe to preview a segment.'}
            </p>
          </div>
          <div className="position-tween-settings">
            <Curvature
              label="Curvature"
              value={curvature}
              onChange={(value) => setBase({ ...base, curvature: value })}
            />
            <label className="check-field">
              <input
                type="checkbox"
                checked={!!base?.smoothChanges}
                onChange={(event) =>
                  setBase({ curvature, ...base, smoothChanges: event.target.checked })
                }
              />
              Smooth changes
            </label>
            <label className="check-field">
              <input
                type="checkbox"
                checked={!!base?.continuous}
                disabled={!closed && !base?.continuous}
                onChange={(event) =>
                  setBase({ curvature, ...base, continuous: event.target.checked })
                }
              />
              Continuous at endpoints
            </label>
            {!closed && <p>Match the first and last positions to join the ends of the path.</p>}
            {selected && (
              <>
                <Field title="Segment">
                  <select
                    value={selected.key.id}
                    onChange={(event) => choose(event.target.selectedIndex)}
                  >
                    {options}
                  </select>
                </Field>
                <p>
                  {studioKeyframeEasingLabels[selected.key.easing ?? 'linear']} easing ·{' '}
                  {selected.next.frame - selected.key.frame === 1
                    ? '1 frame'
                    : `${selected.next.frame - selected.key.frame} frames`}
                </p>
                <label className="check-field">
                  <input
                    type="checkbox"
                    checked={selected.key.curvature !== undefined}
                    onChange={(event) => override(event.target.checked ? curvature : undefined)}
                  />
                  Override curvature
                </label>
                {selected.key.curvature !== undefined && (
                  <Curvature
                    label="Segment curvature"
                    value={selected.key.curvature}
                    onChange={override}
                  />
                )}
              </>
            )}
          </div>
        </fieldset>
        {error && (
          <p ref={alert} role="alert" tabIndex={-1}>
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              setBase(null);
              setOverrides(new Map());
              clearError();
            }}
          >
            <RotateCcw size={14} aria-hidden="true" />
            Reset tweening
          </button>
          <button type="button" disabled={saving} onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={saving}>
            {saving ? 'Saving…' : 'Apply tweening'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function StudioPositionTweenDialog({ graph, trackId, onCancel, onSave }: Props) {
  const project = getStudioProject(graph);
  const track = project?.tracks?.find(
    (track) => track.id === trackId && track.property === 'position',
  );
  const span = project?.spans.find((span) => span.id === track?.spanId);
  const sprite = project?.sprites.find((sprite) => sprite.id === span?.spriteId);
  return createPortal(
    project && track && track.keyframes.length && span && sprite ? (
      <Editor
        key={track.id}
        project={project}
        track={track}
        span={span}
        sprite={sprite}
        onCancel={onCancel}
        onSave={onSave}
      />
    ) : (
      <Modal title={title} close={onCancel}>
        <p role="status">Choose a saved position track with keyframes.</p>
      </Modal>
    ),
    document.fullscreenElement ?? document.body,
  );
}
