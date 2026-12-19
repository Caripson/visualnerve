import { ViewportPortal, useReactFlow, useStore } from '@xyflow/react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import type {
  CastMember,
  ScoreSpan,
  SpriteInstance,
  StudioKeyframe,
  StudioTrack,
} from './document';
import { motionOffsets, sampleMotionPath } from './motion-path';
import type { StudioScorePosition } from './score-runtime';
import './stage-motion-path.css';

type Position = { xPx: number; yPx: number };
export type StudioStageMotionWaypoint = StudioKeyframe & { value: Position };

export interface StudioStageMotionPathProps {
  cast: readonly CastMember[];
  playhead: StudioScorePosition;
  sprite: SpriteInstance;
  span: ScoreSpan;
  track: StudioTrack;
  editable: boolean;
  selectedKeyframeId?: string;
  choose: (keyframe: StudioStageMotionWaypoint) => void;
  move: (keyframe: StudioStageMotionWaypoint, position: Position) => void;
}

interface Drag {
  button: HTMLButtonElement;
  pointerId: number;
  scope: string;
  offset: Position;
  keyframe: StudioStageMotionWaypoint;
  screen: { x: number; y: number };
  origin: { x: number; y: number };
  moved: boolean;
  axis?: 'x' | 'y';
}

const dragThresholdPx = 4;
const arrows: Record<string, Position> = {
  ArrowLeft: { xPx: -1, yPx: 0 },
  ArrowRight: { xPx: 1, yPx: 0 },
  ArrowUp: { xPx: 0, yPx: -1 },
  ArrowDown: { xPx: 0, yPx: 1 },
};

function samePosition(a: Position, b: Position) {
  return a.xPx === b.xPx && a.yPx === b.yPx;
}

export function StudioStageMotionPath({
  playhead,
  sprite,
  cast,
  span,
  track,
  editable,
  selectedKeyframeId,
  choose,
  move,
}: StudioStageMotionPathProps) {
  const flow = useReactFlow();
  const zoom = useStore((state) => state.transform[2]);
  const drag = useRef<Drag | undefined>(undefined);
  const [preview, setPreview] = useState<{ id: string; position: Position }>();
  const offsetAt = useMemo(() => motionOffsets(cast, sprite, span), [cast, span, sprite]);
  const scope = [
    playhead.sceneId,
    playhead.frame,
    span.id,
    span.firstFrame,
    span.endFrame,
    track.id,
    zoom,
  ].join('/');
  // Keep the saved keys separate so dragging cannot validate its own unsaved preview.
  const byId = useMemo(() => new Map(track.keyframes.map((key) => [key.id, key])), [track]);

  const stop = useCallback((clearPreview = true) => {
    const active = drag.current;
    if (!active) return;
    drag.current = undefined;
    if (clearPreview) setPreview(undefined);
    if (active.button.hasPointerCapture?.(active.pointerId))
      active.button.releasePointerCapture(active.pointerId);
  }, []);

  function toWorld(screen: { x: number; y: number }) {
    return flow.screenToFlowPosition(screen, { snapToGrid: false });
  }

  function canContinue(active: Drag) {
    const latest = byId.get(active.keyframe.id);
    const anchor = toWorld(active.screen);
    return (
      editable &&
      active.scope === scope &&
      samePosition(active.offset, offsetAt(active.keyframe.frame)) &&
      latest?.frame === active.keyframe.frame &&
      typeof latest.value === 'object' &&
      samePosition(latest.value, active.keyframe.value) &&
      anchor.x === active.origin.x &&
      anchor.y === active.origin.y
    );
  }

  useLayoutEffect(() => {
    if (drag.current && !canContinue(drag.current)) stop();
  });

  useEffect(() => {
    const cancel = () => stop();
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('blur', cancel);
      stop(false);
    };
  }, [stop]);

  function start(event: PointerEvent<HTMLButtonElement>, keyframe: StudioStageMotionWaypoint) {
    if (!editable || event.button !== 0 || event.isPrimary === false || drag.current) return;
    event.preventDefault();
    event.stopPropagation();
    const button = event.currentTarget;
    button.focus({ preventScroll: true });
    try {
      button.setPointerCapture?.(event.pointerId);
    } catch {
      return;
    }
    const screen = { x: event.clientX, y: event.clientY };
    drag.current = {
      button,
      pointerId: event.pointerId,
      scope,
      offset: offsetAt(keyframe.frame),
      keyframe,
      screen,
      origin: toWorld(screen),
      moved: false,
    };
  }

  function activePointer(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    if (active?.pointerId !== event.pointerId || active.button !== event.currentTarget) return;
    event.stopPropagation();
    return active;
  }

  function draggedPosition(active: Drag, event: PointerEvent<HTMLButtonElement>) {
    const screen = { x: event.clientX, y: event.clientY };
    if (
      !active.moved &&
      Math.hypot(screen.x - active.screen.x, screen.y - active.screen.y) < dragThresholdPx
    )
      return;
    active.moved = true;
    const world = toWorld(screen);
    const dx = world.x - active.origin.x;
    const dy = world.y - active.origin.y;
    active.axis = event.shiftKey
      ? (active.axis ?? (Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y'))
      : undefined;
    const xPx = active.keyframe.value.xPx + (active.axis === 'y' ? 0 : dx);
    const yPx = active.keyframe.value.yPx + (active.axis === 'x' ? 0 : dy);
    if (Number.isFinite(xPx) && Number.isFinite(yPx)) return { xPx, yPx };
  }

  function update(event: PointerEvent<HTMLButtonElement>) {
    const active = activePointer(event);
    if (!active) return;
    if (!canContinue(active)) {
      stop();
      return;
    }
    const position = draggedPosition(active, event);
    if (position) setPreview({ id: active.keyframe.id, position });
  }

  function finish(event: PointerEvent<HTMLButtonElement>) {
    const active = activePointer(event);
    if (!active) return;
    const valid = event.type === 'pointerup' && canContinue(active);
    const position = valid ? draggedPosition(active, event) : undefined;
    stop();
    if (!valid) return;
    if (!active.moved) choose(active.keyframe);
    else if (position && !samePosition(position, active.keyframe.value))
      move(active.keyframe, position);
  }

  function nudge(event: KeyboardEvent<HTMLButtonElement>, keyframe: StudioStageMotionWaypoint) {
    if (event.key === 'Escape' && drag.current) {
      event.preventDefault();
      event.stopPropagation();
      stop();
      return;
    }
    if (
      !editable ||
      drag.current ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      !Object.hasOwn(arrows, event.key)
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    const offset = arrows[event.key];
    const pixels = event.shiftKey ? 10 : 1;
    move(keyframe, {
      xPx: keyframe.value.xPx + offset.xPx * pixels,
      yPx: keyframe.value.yPx + offset.yPx * pixels,
    });
  }

  const { waypoints, points, samples } = useMemo(() => {
    const displayed = preview
      ? {
          ...track,
          keyframes: track.keyframes.map((key) =>
            key.id === preview.id ? { ...key, value: preview.position } : key,
          ),
        }
      : track;
    const { waypoints, vertices, samples } = sampleMotionPath(displayed, offsetAt);
    return { waypoints, samples, points: vertices.map(({ x, y }) => `${x},${y}`).join(' ') };
  }, [offsetAt, track, preview]);
  return (
    <ViewportPortal>
      <div
        className="studio-stage-motion-path"
        role="group"
        aria-label={`Motion path for ${sprite.name}`}
      >
        <svg aria-hidden="true" width="1" height="1">
          {waypoints.length > 1 && (
            <>
              <polyline
                points={points}
                fill="none"
                stroke="var(--surface)"
                strokeWidth={3.5 / zoom}
                opacity={0.85}
              />
              <polyline
                className="studio-motion-path-line"
                points={points}
                strokeWidth={1.5 / zoom}
              />
            </>
          )}
          {!preview &&
            samples.map(({ frame, point }) => {
              return (
                <circle
                  key={frame}
                  data-motion-path-sample=""
                  cx={point.x}
                  cy={point.y}
                  r={2.25 / zoom}
                  stroke="var(--surface)"
                  strokeWidth={0.8 / zoom}
                />
              );
            })}
        </svg>
        {waypoints.map(({ key, point }) => {
          const sceneFrame = span.firstFrame + key.frame;
          return (
            <button
              key={key.id}
              type="button"
              className="studio-motion-path-waypoint nodrag nopan"
              aria-label={`Position keyframe at frame ${sceneFrame}`}
              aria-pressed={selectedKeyframeId === key.id}
              aria-keyshortcuts={
                editable
                  ? 'ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown'
                  : undefined
              }
              data-motion-keyframe-id={key.id}
              data-editable={editable}
              data-dragging={preview?.id === key.id || undefined}
              title={
                editable
                  ? `Frame ${sceneFrame} · Drag to move · Shift to lock an axis`
                  : `Frame ${sceneFrame} · Position locked`
              }
              style={{
                left: point.x,
                top: point.y,
                transform: `translate(-50%, -50%) scale(${1 / zoom})`,
              }}
              onPointerDown={(event) => start(event, key)}
              onPointerMove={update}
              onPointerUp={finish}
              onPointerCancel={finish}
              onLostPointerCapture={finish}
              onKeyDown={(event) => nudge(event, key)}
              onClick={(event) => {
                event.stopPropagation();
                if (!editable || event.detail === 0) choose(key);
              }}
            />
          );
        })}
      </div>
    </ViewportPortal>
  );
}
