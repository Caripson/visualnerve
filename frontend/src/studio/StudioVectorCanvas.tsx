import { useContext, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { studioVectorLimits, type StudioVectorPoint as Point } from './document';
import { StudioDockPanelVisibility } from './StudioDock';
import { StudioVectorArtwork } from './StudioVectorArtwork';
import { studioVectorPathData } from './vector-artwork';
import {
  constrainVectorPoint,
  moveVectorHandle,
  nearestVectorSegment,
  splitVectorSegment,
} from './vector-geometry';
import {
  changeVectorPoint,
  replaceVectorPath,
  shiftVectorPoints,
  type VectorTool,
  type VectorSnapshot,
  type VectorSelection,
} from './vector-edit';

interface Props {
  value: VectorSnapshot;
  tool: VectorTool;
  disabled: boolean;
  zoom: number;
  pan: Point;
  setPan: (p: Point) => void;
  onZoom: (more: boolean) => void;
  commit: (next: VectorSnapshot) => void;
  pick: (selection: VectorSelection) => void;
  warn: (message: string) => void;
  preview: boolean;
}

type Step = {
  start: Point;
  id: number;
  value: VectorSnapshot;
  original: VectorSnapshot;
  shift: boolean;
  free: boolean;
} & (
  | { kind: 'box' | 'pivot' | 'select' }
  | { kind: 'point'; toggleOff?: number }
  | { kind: 'handle' | 'draw'; side: 'in' | 'out'; index: number }
  | { kind: 'pan'; offset: Point }
);
type Marquee = { x: number; y: number; width: number; height: number };
const diff = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
const length = (p: Point) => Math.hypot(p.x, p.y);
const pos = (e: PointerEvent<SVGSVGElement>) => {
  const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(
    e.currentTarget.getScreenCTM()!.inverse(),
  );
  return { x: +point.x.toFixed(3), y: +point.y.toFixed(3) };
};
const inside = (r: Marquee, v: Point) =>
  v.x >= r.x && v.y >= r.y && v.x <= r.x + r.width && v.y <= r.y + r.height;

export function StudioVectorCanvas({
  value,
  tool,
  disabled,
  zoom,
  pan,
  setPan,
  onZoom,
  commit,
  pick,
  warn,
  preview,
}: Props) {
  const visible = useContext(StudioDockPanelVisibility);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Step | undefined>(undefined);
  const [draft, setDraft] = useState<VectorSnapshot>();
  const [marquee, box] = useState<Marquee>();
  const [size, resize] = useState({ w: 320, h: 240 });
  function cancel() {
    drag.current = undefined;
    setDraft(undefined);
    box(undefined);
  }
  useLayoutEffect(() => {
    if (!visible || disabled || preview) cancel();
  }, [visible, disabled, preview, value]);
  useLayoutEffect(() => {
    const el = svg.current;
    if (!el || !visible) return;
    const update = () =>
      resize({ w: Math.max(1, el.clientWidth), h: Math.max(1, el.clientHeight) });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible]);
  const { content, selection } = draft ?? value;
  const { widthPx: w, heightPx: h } = content.intrinsicSize;
  const scale = Math.max(0.0001, Math.min((size.w - 38) / w, (size.h - 38) / h) * zoom);
  const u = 1 / scale;
  const viewWidth = size.w * u,
    viewHeight = size.h * u;
  const origin = { x: (w - viewWidth) / 2 - pan.x * u, y: (h - viewHeight) / 2 - pan.y * u };
  const reg = content.regPoint ?? { x: 0.5, y: 0.5 };
  const path = content.paths[selection.path];
  const indices = new Set(selection.points);

  function step(event: PointerEvent<SVGSVGElement>, state: Step): VectorSnapshot {
    const { start, value } = state;
    const { content, selection } = value;
    if (state.kind === 'pan') {
      setPan({
        x: state.offset.x + event.clientX - start.x,
        y: state.offset.y + event.clientY - start.y,
      });
      return value;
    }
    const end = pos(event);
    const v = content.paths[selection.path]?.vertices;
    const vector = diff(end, start);
    const move = length(vector) > 2 * u;
    switch (state.kind) {
      case 'select':
        return value;
      case 'pivot':
        return {
          ...value,
          content: {
            ...content,
            regPoint: {
              x: Math.min(9, Math.max(-8, end.x / w)),
              y: Math.min(9, Math.max(-8, end.y / h)),
            },
          },
        };
      case 'box': {
        const r = {
          x: Math.min(start.x, end.x),
          y: Math.min(start.y, end.y),
          width: Math.abs(vector.x),
          height: Math.abs(vector.y),
        };
        if (move) box(r);
        let index = selection.path;
        if (!v?.some((p) => inside(r, p))) {
          const found = content.paths.findIndex((p) => p.vertices.some((q) => inside(r, q)));
          if (found >= 0) index = found;
        }
        const points = new Set(index === selection.path && state.shift ? selection.points : []);
        content.paths[index]?.vertices.forEach((v, i) => {
          if (inside(r, v)) points.add(i);
        });
        return { content, selection: { path: index, points: [...points] } };
      }
      case 'point':
        return move
          ? shiftVectorPoints(
              value,
              event.shiftKey ? diff(constrainVectorPoint(start, end), start) : vector,
            )
          : value;
      case 'draw':
      case 'handle': {
        if (!move) return value;
        const anchor = v[state.index];
        const offset = diff(event.shiftKey ? constrainVectorPoint(anchor, end) : end, anchor);
        const free = state.free || event.ctrlKey || event.metaKey;
        if (state.kind === 'draw' && !free) {
          const { x, y } = anchor;
          return changeVectorPoint(
            value,
            state.index,
            moveVectorHandle({ x, y }, state.side, offset, false),
          );
        }
        const updated = moveVectorHandle(
          anchor,
          state.side,
          length(offset) < 4 * u ? { x: 0, y: 0 } : offset,
          free,
        );
        return changeVectorPoint(value, state.index, updated);
      }
    }
  }

  function down(e: PointerEvent<SVGSVGElement>) {
    if (disabled || preview || drag.current || (e.button !== 0 && e.button !== 1)) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.focus({ preventScroll: true });
    const start = pos(e);
    const base = {
      id: e.pointerId,
      start,
      value,
      original: value,
      shift: e.shiftKey,
      free: e.metaKey || e.ctrlKey,
    };
    const begin = (state: Step) => {
      drag.current = state;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraft(step(e, state));
      warn('');
    };
    if (tool === 'hand' || e.button === 1)
      return begin({ ...base, kind: 'pan', start: { x: e.clientX, y: e.clientY }, offset: pan });
    if (tool === 'pivot') return begin({ ...base, kind: 'pivot' });
    const el = e.target as SVGElement;
    const hit = el.closest<SVGElement>('[data-v-path]')?.dataset;
    const i = Number(hit?.vPath),
      j = Number(hit?.vPoint);
    const vein = content.paths[i];
    const handle = hit?.vHandle;
    if (vein && (handle === 'in' || handle === 'out')) {
      begin({
        ...base,
        kind: 'handle',
        side: handle,
        index: j,
        value: { content, selection: { path: i, points: [j] } },
      });
      return;
    }
    if (vein?.vertices[j]) {
      const active = i === selection.path;
      const last = vein.vertices.length - 1;
      const canClose =
        tool === 'pen' &&
        active &&
        !vein.closed &&
        last >= 2 &&
        !e.altKey &&
        ((j === 0 && indices.has(last)) || (j === last && indices.has(0)));
      if (canClose) {
        begin({
          ...base,
          kind: 'select',
          value: {
            content: replaceVectorPath(content, i, { ...vein, closed: true }),
            selection: { path: i, points: [j] },
          },
        });
        return;
      }
      if (e.altKey) {
        begin({
          ...base,
          kind: 'draw',
          side: 'out',
          index: j,
          value: changeVectorPoint({ content, selection: { path: i, points: [j] } }, j, {
            x: vein.vertices[j].x,
            y: vein.vertices[j].y,
          }),
        });
        return;
      }
      const selected = active && indices.has(j);
      const points = selected
        ? selection.points
        : active && e.shiftKey
          ? [...selection.points, j]
          : [j];
      // Shift-click toggles a point, but Shift-drag constrains the entire selection.
      begin({
        ...base,
        kind: 'point',
        toggleOff: selected && e.shiftKey ? j : undefined,
        value: { content, selection: { path: i, points } },
      });
      return;
    }
    if (tool === 'select') {
      if (vein)
        return begin({
          ...base,
          kind: 'point',
          value: { content, selection: { path: i, points: vein.vertices.map((_, k) => k) } },
        });
      return begin({ ...base, kind: 'box' });
    }
    const limits = studioVectorLimits;
    if (content.paths.reduce((n, p) => n + p.vertices.length, 0) >= limits.vertices)
      return warn('This shape has reached the point limit.');
    if (vein && (vein.closed || e.altKey)) {
      if (vein.vertices.length >= limits.verticesPerPath)
        return warn('This path has reached the point limit.');
      const near = nearestVectorSegment(vein, start);
      if (!near || near.t <= 0 || near.t >= 1) return;
      const updated = splitVectorSegment(vein, near.index, near.t);
      begin({
        ...base,
        kind: 'point',
        value: {
          content: replaceVectorPath(content, i, updated),
          selection: { path: i, points: [near.index + 1] },
        },
      });
      return;
    }
    const extend =
      path &&
      !path.closed &&
      (path.vertices.length === 1 || indices.has(0) || indices.has(path.vertices.length - 1));
    const index = extend ? selection.path : content.paths.length;
    if (index >= limits.paths) return warn('This shape has reached the path limit.');
    const vertices = extend ? path.vertices.slice() : [];
    if (vertices.length >= limits.verticesPerPath)
      return warn('This path has reached the point limit.');
    const prepend = vertices.length > 1 && indices.has(0) && !indices.has(vertices.length - 1);
    const from = prepend ? vertices[0] : vertices.at(-1);
    if (!from && (start.x < 0 || start.y < 0 || start.x > w || start.y > h)) return;
    const next = from && e.shiftKey ? constrainVectorPoint(from, start) : start;
    if (prepend) vertices.unshift(next);
    else vertices.push(next);
    const point = prepend ? 0 : vertices.length - 1;
    begin({
      ...base,
      kind: 'draw',
      side: prepend ? 'in' : 'out',
      index: point,
      value: {
        content: replaceVectorPath(content, index, { closed: false, vertices }),
        selection: { path: index, points: [point] },
      },
    });
  }
  function up(e: PointerEvent<SVGSVGElement>) {
    const state = drag.current;
    if (!state || e.pointerId !== state.id) return;
    const next = step(e, state);
    cancel();
    if (state.original.content !== value.content || disabled) return;
    if (next.content !== value.content) commit(next);
    else if (state.kind === 'point' && state.toggleOff !== undefined)
      pick({
        ...next.selection,
        points: next.selection.points.filter((j) => j !== state.toggleOff),
      });
    else pick(next.selection);
  }
  return (
    <div className="vector-board">
      <svg
        ref={svg}
        role="application"
        aria-label="Vector canvas"
        tabIndex={0}
        data-tool={tool}
        viewBox={[origin.x, origin.y, viewWidth, viewHeight].join(' ')}
        onPointerDown={down}
        onPointerUp={up}
        onPointerMove={(e) => {
          if (drag.current?.id === e.pointerId) setDraft(step(e, drag.current));
        }}
        onLostPointerCapture={(e) => {
          if (drag.current?.id === e.pointerId) cancel();
        }}
        onPointerCancel={cancel}
        onDoubleClick={(e) => {
          const hit = (e.target as SVGElement).closest<SVGElement>('[data-v-point]')?.dataset;
          if (tool === 'select' && hit) {
            const i = Number(hit.vPath);
            pick({ path: i, points: content.paths[i].vertices.map((_, n) => n) });
          }
        }}
        onKeyDown={(e) => {
          if (drag.current) {
            e.preventDefault();
            e.stopPropagation();
            if (e.key === 'Escape') cancel();
          }
        }}
        onWheel={(e) => {
          if (e.ctrlKey || e.metaKey) {
            e.stopPropagation();
            onZoom(e.deltaY < 0);
          }
        }}
      >
        <rect
          data-vector-paper=""
          x={0}
          y={0}
          width={w}
          height={h}
          fill="white"
          stroke="#bccbc6"
          strokeWidth={u}
        />
        <svg width={w} height={h}>
          <StudioVectorArtwork content={content} />
        </svg>
        {!preview && tool !== 'hand' && (
          <>
            {content.paths.map((p, i) => (
              <path
                key={i}
                data-v-path={i}
                d={studioVectorPathData(p)}
                stroke="transparent"
                strokeWidth={Math.max(11 * u, content.strokeWidthPx)}
                fill={
                  p.closed && tool === 'select' && content.fill.kind !== 'none'
                    ? 'transparent'
                    : 'none'
                }
              />
            ))}
            {path && (
              <path
                d={studioVectorPathData(path)}
                fill="none"
                stroke="#008982"
                strokeWidth={1.2 * u}
                pointerEvents="none"
              />
            )}
            {path?.vertices.map(
              (v, j) =>
                indices.has(j) &&
                (['in', 'out'] as const).map((side) => {
                  const h = v[side];
                  if (!h) return null;
                  const x = v.x + h.x,
                    y = v.y + h.y;
                  return (
                    <g key={j + '-' + side}>
                      <line x1={v.x} y1={v.y} x2={x} y2={y} stroke="#386ebc" strokeWidth={u} />
                      <circle
                        data-v-path={selection.path}
                        data-v-point={j}
                        data-v-handle={side}
                        cx={x}
                        cy={y}
                        r={4.5 * u}
                        fill="#386ebc"
                        stroke="white"
                        strokeWidth={u}
                      />
                    </g>
                  );
                }),
            )}
            {content.paths.map((p, i) =>
              p.vertices.map((v, j) => {
                const color =
                  j === 0 ? '#00846a' : j === p.vertices.length - 1 ? '#ba4515' : '#1860b2';
                return (
                  <rect
                    key={i + '-' + j}
                    data-v-path={i}
                    data-v-point={j}
                    x={v.x - 4 * u}
                    y={v.y - 4 * u}
                    width={8 * u}
                    height={8 * u}
                    fill={selection.path === i && indices.has(j) ? 'white' : color}
                    stroke={color}
                    strokeWidth={1.6 * u}
                  />
                );
              }),
            )}
            {tool === 'pivot' && (
              <g
                transform={'translate(' + reg.x * w + ' ' + reg.y * h + ') scale(' + u + ')'}
                pointerEvents="none"
                stroke="#b32b1d"
                strokeWidth={1.75}
                fill="none"
              >
                <circle r={7} />
                <path d="M-12 0H12M0 -12V12" />
              </g>
            )}
            {marquee && <rect {...marquee} fill="#11848a22" stroke="#04766d" strokeWidth={u} />}
          </>
        )}
      </svg>
      {!content.paths.length && (
        <span className="vector-hint">Click to add corners. Drag for a curve.</span>
      )}
    </div>
  );
}
