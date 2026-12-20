import { useReactFlow, useStore, useViewport } from '@xyflow/react';
import {
  Fragment,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { useI18n } from '../i18n';
import {
  canvasGuideLimit,
  isCanvasGuide,
  isRulerOrigin,
  type CanvasGuide,
  type GuideAxis,
  type RulerOrigin,
} from '../model/canvas-guides';
import type { Diagram } from '../model/types';
import { useEditor } from '../state/editor';
import './canvas-rulers.css';

export const canvasRulerSize = 28;
const origin = { x: 0, y: 0 };
const axes = ['horizontal', 'vertical'] as const;
type Point = RulerOrigin;
type Drag = {
  axis: GuideAxis | 'origin';
  guide?: CanvasGuide;
  pointerId: number;
  button: HTMLButtonElement;
  start: Point;
  offset: number;
};

const coordinate = (axis: GuideAxis, point: Point) => (axis === 'horizontal' ? point.y : point.x);
const round = (value: number) => Number(value.toFixed(1));
const guidesFrom = (value: unknown): CanvasGuide[] =>
  Array.isArray(value) ? value.slice(0, canvasGuideLimit).filter(isCanvasGuide) : [];

function ticks(length: number, zero: number, zoom: number) {
  if (!Number.isFinite(zero) || !Number.isFinite(zoom) || zoom <= 0) return [];
  const rough = 55 / zoom;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const major = ([1, 2, 5, 10].find((step) => step * magnitude >= rough) ?? 10) * magnitude;
  const step = major / 5;
  const pixels = step * zoom;
  const first = Math.ceil((canvasRulerSize - zero) / pixels);
  return Array.from(
    { length: Math.max(0, Math.ceil((length - canvasRulerSize) / pixels)) },
    (_, i) => {
      const index = first + i;
      return { at: zero + index * pixels, value: index % 5 === 0 ? index * step : undefined };
    },
  );
}

export function CanvasRulers({ diagram, drawing }: { diagram: Diagram; drawing: boolean }) {
  const guides = useMemo(
    () => guidesFrom(diagram.settings.canvasGuides),
    [diagram.settings.canvasGuides],
  );
  const savedOrigin = isRulerOrigin(diagram.settings.rulerOrigin)
    ? diagram.settings.rulerOrigin
    : origin;
  const save = (label: string, change: (settings: Diagram['settings']) => Diagram['settings']) => {
    const state = useEditor.getState();
    if (state.graph?.diagram.id !== diagram.id) return;
    state.command(label, (graph) => {
      const settings = change(graph.diagram.settings);
      return settings === graph.diagram.settings
        ? graph
        : { ...graph, diagram: { ...graph.diagram, settings } };
    });
  };
  return (
    <CanvasRulerLayer
      guides={guides}
      origin={savedOrigin}
      drawing={drawing}
      changeOrigin={(point) =>
        save('Set ruler origin', (settings) => {
          if (point.x === 0 && point.y === 0) {
            if (settings.rulerOrigin === undefined) return settings;
            const { rulerOrigin: _, ...rest } = settings;
            return rest;
          }
          return { ...settings, rulerOrigin: point };
        })
      }
      changeGuides={(label, edit) =>
        save(label, (settings) => {
          const current = guidesFrom(settings.canvasGuides);
          const next = edit(current);
          return next === current ? settings : { ...settings, canvasGuides: [...next] };
        })
      }
    />
  );
}

type RulerLayerProps = {
  drawing: boolean;
  rulers?: boolean;
  guidesVisible?: boolean;
  locked?: boolean;
  guideColor?: string;
  guides: readonly CanvasGuide[];
  origin: RulerOrigin;
  className?: string;
  guideTargets?: (buttons: ReactNode) => ReactNode;
  describe?: (name: string, guide: boolean) => string;
  changeOrigin: (point: RulerOrigin) => void;
  changeGuides: (
    label: string,
    edit: (current: readonly CanvasGuide[]) => readonly CanvasGuide[],
  ) => void;
};

/** Read the nearest React Flow viewport. Each surface owns its own guide storage. */
export function CanvasRulerLayer({
  drawing,
  rulers = true,
  guidesVisible = true,
  locked = false,
  guideColor,
  guides,
  origin: savedOrigin,
  className,
  guideTargets,
  describe = (name) => name,
  changeOrigin,
  changeGuides,
}: RulerLayerProps) {
  const inset = rulers ? canvasRulerSize : 0;
  const visibleAxes = rulers ? axes : [];
  const visibleGuides = guidesVisible ? guides : [];
  const canAdd = !locked && guides.length < canvasGuideLimit;
  const { t, number } = useI18n();
  const flow = useReactFlow();
  const viewport = useViewport();
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  const layer = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<{ drag: Drag; point: Point } | null>(null);
  const zero = preview?.drag.axis === 'origin' ? preview.point : savedOrigin;

  const screen = (axis: GuideAxis, value: number) =>
    value * viewport.zoom + coordinate(axis, viewport);
  const viewPoint = ({ clientX, clientY }: { clientX: number; clientY: number }) =>
    flow.screenToFlowPosition({ x: clientX, y: clientY }, { snapToGrid: false });

  const setOrigin = (point: Point) => {
    if (isRulerOrigin(point)) changeOrigin({ x: round(point.x), y: round(point.y) });
  };
  const addGuide = (axis: GuideAxis, position: number) => {
    if (!Number.isFinite(position) || !canAdd) return;
    changeGuides('Add guide', (current) =>
      current.length >= canvasGuideLimit
        ? current
        : [...current, { id: crypto.randomUUID(), axis, position: round(position) }],
    );
  };
  const changeGuide = (guide: CanvasGuide, position?: number) => {
    if (locked || drawing || (position !== undefined && !Number.isFinite(position))) return;
    changeGuides(position === undefined ? 'Remove guide' : 'Move guide', (current) =>
      position === undefined
        ? current.filter(({ id }) => id !== guide.id)
        : current.map((item) =>
            item.id === guide.id ? { ...item, position: round(position) } : item,
          ),
    );
  };

  const start = (
    event: PointerEvent<HTMLButtonElement>,
    axis: Drag['axis'],
    guide?: CanvasGuide,
  ) => {
    if (event.button !== 0 || !event.isPrimary || drag.current) return;
    if (axis !== 'origin' && (guide ? locked || drawing : !canAdd)) return;
    const button = event.currentTarget;
    button.focus({ preventScroll: true });
    button.setPointerCapture(event.pointerId);
    drag.current = {
      axis,
      guide,
      pointerId: event.pointerId,
      button,
      start: { x: event.clientX, y: event.clientY },
      offset: guide ? guide.position - coordinate(guide.axis, viewPoint(event)) : 0,
    };
  };
  const cancel = () => {
    const active = drag.current;
    drag.current = null;
    setPreview(null);
    if (active?.button.hasPointerCapture(active.pointerId))
      active.button.releasePointerCapture(active.pointerId);
  };
  const dragPoint = (event: PointerEvent, active: Drag) => {
    const point = viewPoint(event);
    if (active.axis === 'horizontal') point.y += active.offset;
    if (active.axis === 'vertical') point.x += active.offset;
    return point;
  };
  const moved = (event: PointerEvent, active: Drag) =>
    Math.hypot(event.clientX - active.start.x, event.clientY - active.start.y) >= 3;
  const place = (event: PointerEvent) => {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    cancel();
    const bounds = layer.current?.getBoundingClientRect();
    if (!bounds || !moved(event, active)) return;
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    if (x < 0 || x >= bounds.width || y < 0 || y >= bounds.height) return;
    if (x >= inset && y >= inset) {
      const point = dragPoint(event, active);
      if (active.axis === 'origin') setOrigin(point);
      else if (active.guide) changeGuide(active.guide, coordinate(active.axis, point));
      else addGuide(active.axis, coordinate(active.axis, point));
    } else if (active.guide && coordinate(active.guide.axis, { x, y }) < inset) {
      changeGuide(active.guide);
    }
  };
  const addCentered = (axis: GuideAxis) => {
    const bounds = layer.current?.getBoundingClientRect();
    if (!bounds) return;
    const point = viewPoint({
      clientX: bounds.left + (bounds.width + inset) / 2,
      clientY: bounds.top + (bounds.height + inset) / 2,
    });
    addGuide(axis, coordinate(axis, point));
  };
  const guideKey = (event: KeyboardEvent, guide: CanvasGuide) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      changeGuide(guide);
      layer.current
        ?.querySelector<HTMLButtonElement>(`.canvas-ruler[data-axis="${guide.axis}"]`)
        ?.focus();
      return;
    }
    const [previous, next] =
      guide.axis === 'horizontal' ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
    if (event.key !== previous && event.key !== next) return;
    event.preventDefault();
    changeGuide(guide, guide.position + (event.key === next ? 1 : -1) * (event.shiftKey ? 10 : 1));
  };

  const lineStyle = (axis: GuideAxis, value: number) =>
    axis === 'horizontal'
      ? { top: screen(axis, value) - inset }
      : { left: screen(axis, value) - inset };
  const buttons = visibleGuides.map((guide) => {
    const at = screen(guide.axis, guide.position);
    const shown = at >= inset && at < (guide.axis === 'horizontal' ? height : width);
    if (!shown && drag.current?.guide?.id !== guide.id) return null;
    const label = describe(
      t(
        guide.axis === 'horizontal'
          ? 'editor.canvas.ruler.horizontalGuide'
          : 'editor.canvas.ruler.verticalGuide',
        {
          position: number(guide.position - coordinate(guide.axis, savedOrigin)),
        },
      ),
      true,
    );
    return (
      <button
        type="button"
        key={guide.id}
        className={
          preview?.drag.guide?.id === guide.id ? 'canvas-guide is-dragged' : 'canvas-guide'
        }
        data-axis={guide.axis}
        data-position={guide.position}
        disabled={drawing || locked}
        style={lineStyle(guide.axis, guide.position)}
        aria-label={label}
        title={label}
        onPointerDown={(event) => start(event, guide.axis, guide)}
        onKeyDown={(event) => guideKey(event, guide)}
      />
    );
  });
  return (
    <div
      className={className ? `canvas-ruler-layer ${className}` : 'canvas-ruler-layer'}
      style={{
        ['--canvas-ruler-size' as string]: `${inset}px`,
        ['--guide-color' as string]: guideColor,
      }}
      ref={layer}
      onPointerMove={(event) => {
        const active = drag.current;
        if (active?.pointerId === event.pointerId && moved(event, active))
          setPreview({ drag: active, point: dragPoint(event, active) });
      }}
      onPointerUp={place}
      onPointerCancel={(event) => {
        if (event.pointerId === drag.current?.pointerId) cancel();
      }}
      onLostPointerCapture={(event) => {
        if (event.pointerId === drag.current?.pointerId) cancel();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && drag.current) {
          event.preventDefault();
          event.stopPropagation();
          cancel();
        }
      }}
    >
      {rulers && (
        <button
          type="button"
          className="canvas-ruler-corner"
          aria-label={describe(t('editor.canvas.ruler.origin'), false)}
          title={t('editor.canvas.ruler.originHint')}
          onPointerDown={(event) => start(event, 'origin')}
          onDoubleClick={() => setOrigin(origin)}
          onClick={(event) => {
            if (event.detail === 0) setOrigin(origin);
          }}
        >
          <span aria-hidden="true">+</span>
        </button>
      )}
      {visibleAxes.map((axis) => {
        const horizontal = axis === 'horizontal';
        const marks = ticks(
          horizontal ? width : height,
          screen(horizontal ? 'vertical' : 'horizontal', horizontal ? zero.x : zero.y),
          viewport.zoom,
        );
        return (
          <Fragment key={axis}>
            <button
              type="button"
              className="canvas-ruler"
              data-axis={axis}
              aria-label={describe(
                t(horizontal ? 'editor.canvas.ruler.horizontal' : 'editor.canvas.ruler.vertical'),
                false,
              )}
              aria-disabled={!canAdd}
              title={t('editor.canvas.ruler.guideHint')}
              onPointerDown={(event) => start(event, axis)}
              onClick={(event) => {
                if (event.detail === 0) addCentered(axis);
              }}
            />
            <span className="canvas-ruler-marks" data-axis={axis} aria-hidden="true">
              {marks.map(({ at, value }, index) => (
                <span
                  key={index}
                  className={value === undefined ? 'canvas-ruler-tick' : 'canvas-ruler-tick major'}
                  style={horizontal ? { left: at } : { top: at }}
                >
                  {value !== undefined && <span>{number(value)}</span>}
                </span>
              ))}
            </span>
          </Fragment>
        );
      })}
      <div className="canvas-guide-area">
        {guideTargets ? (
          <>
            {guideTargets(buttons)}
            {visibleGuides.map((guide) => {
              const at = screen(guide.axis, guide.position);
              if (
                preview?.drag.guide?.id === guide.id ||
                at < inset ||
                at >= (guide.axis === 'horizontal' ? height : width)
              )
                return null;
              return (
                <span
                  aria-hidden="true"
                  key={guide.id}
                  className="canvas-guide-stroke"
                  data-axis={guide.axis}
                  style={lineStyle(guide.axis, guide.position)}
                />
              );
            })}
          </>
        ) : (
          buttons
        )}
        {preview && guideTargets && (
          <span className="canvas-guide-reading" aria-hidden="true">
            {preview.drag.axis !== 'horizontal' &&
              'X ' +
                number(
                  round(preview.point.x - (preview.drag.axis === 'origin' ? 0 : savedOrigin.x)),
                ) +
                ' '}
            {preview.drag.axis !== 'vertical' &&
              'Y ' +
                number(
                  round(preview.point.y - (preview.drag.axis === 'origin' ? 0 : savedOrigin.y)),
                ) +
                ' '}
            px
          </span>
        )}
        {preview &&
          axes
            .filter((axis) => preview.drag.axis === axis || preview.drag.axis === 'origin')
            .map((axis) => (
              <span
                key={axis}
                className="canvas-guide-preview"
                data-axis={axis}
                style={lineStyle(axis, coordinate(axis, preview.point))}
              />
            ))}
      </div>
    </div>
  );
}
