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
import { evaluateStudioTrack, studioSpanCastFrameAt } from './keyframes';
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
const maxTimeSamples = 48;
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
  const bitmaps = useMemo(
    () => new Set(cast.filter((m) => m.content.kind === 'asset').map((m) => m.id)),
    [cast],
  );
  // Each key uses its own artwork, independent of the current playhead.
  // Bitmap registrations stay at the base center. A shape pivot moves with its box.
  const offsetAt = useCallback(
    (frame: number) => {
      const { widthPx, heightPx } = sprite.transform;
      const change = studioSpanCastFrameAt(span, frame);
      const pivot = bitmaps.has(change?.castId ?? sprite.castId) ? undefined : sprite.pivot;
      return {
        xPx: widthPx / 2 + ((pivot?.x ?? 0.5) - 0.5) * widthPx * (change?.widthScale ?? 1),
        yPx: heightPx / 2 + ((pivot?.y ?? 0.5) - 0.5) * heightPx * (change?.heightScale ?? 1),
      };
    },
    [bitmaps, span, sprite],
  );
  const scope = [
    playhead.sceneId,
    playhead.frame,
    span.id,
    span.firstFrame,
    span.endFrame,
    track.id,
    zoom,
  ].join('/');
  const { keys, byId, samples } = useMemo(() => {
    const keys = track.keyframes
      .filter((key): key is StudioStageMotionWaypoint => typeof key.value === 'object')
      .sort((a, b) => a.frame - b.frame);
    const first = keys[0]?.frame ?? 0;
    const last = keys.at(-1)?.frame ?? first;
    const stride = Math.max(1, Math.ceil((last - first) / maxTimeSamples));
    const keyOffsets = new Set(keys.map(({ frame }) => frame));
    const samples: { frame: number; position: Position }[] = [];
    for (let frame = first + stride; frame < last; frame += stride) {
      if (keyOffsets.has(frame)) continue;
      const position = evaluateStudioTrack(track, frame);
      if (typeof position === 'object') samples.push({ frame, position });
    }
    return { keys, byId: new Map(keys.map((key) => [key.id, key])), samples };
  }, [track]);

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

  const center = useCallback(
    ({ xPx, yPx }: Position, frame: number) => {
      const offset = offsetAt(frame);
      return { x: xPx + offset.xPx, y: yPx + offset.yPx };
    },
    [offsetAt],
  );
  const { waypoints, points } = useMemo(() => {
    const waypoints = keys.map((key) => ({
      key,
      point: center(preview?.id === key.id ? preview.position : key.value, key.frame),
    }));
    return { waypoints, points: waypoints.map(({ point }) => `${point.x},${point.y}`).join(' ') };
  }, [center, keys, preview]);
  return (
    <ViewportPortal>
      <div
        className="studio-stage-motion-path"
        role="group"
        aria-label={`Motion path for ${sprite.name}`}
      >
        <svg aria-hidden="true" width="1" height="1">
          {waypoints.length > 1 && (
            <polyline
              className="studio-motion-path-line"
              points={points}
              vectorEffect="non-scaling-stroke"
            />
          )}
          {!preview &&
            samples.map(({ frame, position }) => {
              const point = center(position, frame);
              return (
                <circle
                  key={frame}
                  data-motion-path-sample=""
                  cx={point.x}
                  cy={point.y}
                  r={2 / zoom}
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
