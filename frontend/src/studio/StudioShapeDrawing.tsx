import { useStore } from '@xyflow/react';
import { RotateCcw, X } from 'lucide-react';
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import type { StudioStageTool } from './StudioStageTools';
import type { StudioStageBounds } from './StudioStageViewport';
import './shape-drawing.css';

interface ShapeBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface StudioShapeDrawingProps {
  shape: StudioStageTool;
  keyboardBounds?: StudioStageBounds;
  submission?: {
    bounds: StudioStageBounds;
    saving: boolean;
    error?: string;
    retry: () => void;
  };
  onKeyboardBounds: (bounds: StudioStageBounds) => void;
  onDraw: (bounds: StudioStageBounds, input: 'keyboard' | 'pointer') => void;
  onCancel: () => void;
}

interface Point {
  x: number;
  y: number;
}

interface ShapeDrag {
  pointerId: number;
  start: Point;
  moved: boolean;
}

const minExtent = 8;
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

function localPoint(event: PointerEvent, surface: DOMRect): Point {
  return {
    x: clamp(event.clientX - surface.left, 0, surface.width),
    y: clamp(event.clientY - surface.top, 0, surface.height),
  };
}

function drawBounds(
  shape: StudioStageTool,
  start: Point,
  end: Point,
  surface: DOMRect,
): ShapeBounds {
  start = { x: clamp(start.x, 0, surface.width), y: clamp(start.y, 0, surface.height) };
  if (shape === 'circle') {
    const signX = end.x < start.x ? -1 : 1;
    const signY = end.y < start.y ? -1 : 1;
    const side = Math.min(
      Math.max(Math.abs(end.x - start.x), Math.abs(end.y - start.y)),
      signX === 1 ? surface.width - start.x : start.x,
      signY === 1 ? surface.height - start.y : start.y,
    );
    end = { x: start.x + signX * side, y: start.y + signY * side };
  }
  return {
    left: Math.min(start.x, end.x),
    top: Math.min(start.y, end.y),
    right: Math.max(start.x, end.x),
    bottom: Math.max(start.y, end.y),
  };
}

function initialBounds(
  shape: StudioStageTool,
  { width, height }: DOMRect,
  origin?: Point,
): ShapeBounds {
  const boxWidth =
    shape === 'circle'
      ? Math.min(56, width, height)
      : Math.min(shape === 'button' ? 120 : 160, width);
  const boxHeight =
    shape === 'circle'
      ? boxWidth
      : Math.min(shape === 'button' ? 40 : shape === 'text' ? 56 : 32, height);
  const left = clamp(origin?.x ?? (width - boxWidth) / 2, 0, width - boxWidth);
  const top = clamp(origin?.y ?? (height - boxHeight) / 2, 0, height - boxHeight);
  return { left, top, right: left + boxWidth, bottom: top + boxHeight };
}

function changeWithArrows(
  shape: StudioStageTool,
  current: ShapeBounds,
  area: DOMRect,
  dx: number,
  dy: number,
  resize: boolean,
): ShapeBounds {
  let width = Math.min(current.right - current.left, area.width);
  let height = Math.min(current.bottom - current.top, area.height);
  if (shape === 'circle') width = height = Math.min(width, height);
  const left = clamp(current.left + (resize ? 0 : dx), 0, area.width - width);
  const top = clamp(current.top + (resize ? 0 : dy), 0, area.height - height);
  if (resize) {
    if (shape === 'circle') {
      width = height = clamp(
        width + dx + dy,
        minExtent,
        Math.min(area.width - left, area.height - top),
      );
    } else {
      width = clamp(width + dx, minExtent, area.width - left);
      height = clamp(height + dy, minExtent, area.height - top);
    }
  }
  return { left, top, right: left + width, bottom: top + height };
}

export function StudioShapeDrawing({
  shape,
  keyboardBounds,
  submission,
  onKeyboardBounds,
  onDraw,
  onCancel,
}: StudioShapeDrawingProps) {
  const help = useId();
  const [offsetX, offsetY, zoom] = useStore((state) => state.transform);
  const surface = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const drag = useRef<ShapeDrag>(undefined);
  const [pointerOutline, setPointerOutline] = useState<ShapeBounds>();
  const savedBounds = submission?.bounds ?? keyboardBounds;
  const savedOutline = savedBounds && {
    left: offsetX + savedBounds.xPx * zoom,
    top: offsetY + savedBounds.yPx * zoom,
    right: offsetX + (savedBounds.xPx + savedBounds.widthPx) * zoom,
    bottom: offsetY + (savedBounds.yPx + savedBounds.heightPx) * zoom,
  };
  const outline = pointerOutline ?? savedOutline;
  const isContentPlacement = shape === 'text' || shape === 'button';
  const clickTolerance = isContentPlacement ? minExtent : 4;

  useLayoutEffect(() => {
    const previous = document.activeElement;
    const drawing = overlay.current;
    surface.current?.focus({ preventScroll: true });
    return () => {
      if (
        previous instanceof HTMLElement &&
        previous.isConnected &&
        (document.activeElement === document.body || drawing?.contains(document.activeElement))
      )
        previous.focus({ preventScroll: true });
    };
  }, []);

  useLayoutEffect(() => {
    drag.current = undefined;
    setPointerOutline(undefined);
    surface.current?.focus({ preventScroll: true });
  }, [shape]);

  useLayoutEffect(() => {
    const abandonStroke = () => {
      if (!drag.current) return;
      drag.current = undefined;
      setPointerOutline(undefined);
    };
    window.addEventListener('blur', abandonStroke);
    return () => window.removeEventListener('blur', abandonStroke);
  }, []);

  const worldBounds = ({ left, top, right, bottom }: ShapeBounds): StudioStageBounds => ({
    xPx: (left - offsetX) / zoom,
    yPx: (top - offsetY) / zoom,
    widthPx: (right - left) / zoom,
    heightPx: (bottom - top) / zoom,
  });

  const commit = (bounds: ShapeBounds, input: 'keyboard' | 'pointer') => {
    if (bounds.right - bounds.left < minExtent || bounds.bottom - bounds.top < minExtent) return;
    onDraw(worldBounds(bounds), input);
  };

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const box = event.currentTarget.getBoundingClientRect();
    const end = localPoint(event, box);
    active.moved ||= Math.hypot(end.x - active.start.x, end.y - active.start.y) >= clickTolerance;
    setPointerOutline(drawBounds(shape, active.start, end, box));
  };

  const finish = (event: PointerEvent<HTMLDivElement>, apply: boolean) => {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    drag.current = undefined;
    setPointerOutline(undefined);
    if (!apply) return;
    const box = event.currentTarget.getBoundingClientRect();
    const end = localPoint(event, box);
    const result =
      !active.moved && Math.hypot(end.x - active.start.x, end.y - active.start.y) < clickTolerance
        ? initialBounds(shape, box, active.start)
        : drawBounds(shape, active.start, end, box);
    commit(result, 'pointer');
  };

  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    if (drag.current || event.altKey || event.ctrlKey || event.metaKey) return;
    if (submission) {
      if (event.key === 'Enter' && !submission.saving) {
        event.preventDefault();
        event.stopPropagation();
        submission.retry();
      }
      return;
    }
    const area = event.currentTarget.getBoundingClientRect();
    const current = savedOutline ?? initialBounds(shape, area);
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      if (keyboardBounds) onDraw(keyboardBounds, 'keyboard');
      else commit(current, 'keyboard');
      return;
    }
    const dx = event.key === 'ArrowLeft' ? -8 : event.key === 'ArrowRight' ? 8 : 0;
    const dy = event.key === 'ArrowUp' ? -8 : event.key === 'ArrowDown' ? 8 : 0;
    if (!dx && !dy) return;
    event.preventDefault();
    event.stopPropagation();
    onKeyboardBounds(worldBounds(changeWithArrows(shape, current, area, dx, dy, event.shiftKey)));
  };

  return (
    <div
      className="studio-shape-drawing"
      data-draw-tool={shape}
      ref={overlay}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }}
    >
      <div
        ref={surface}
        className="studio-shape-drawing-surface"
        role="group"
        tabIndex={0}
        aria-label={`${isContentPlacement ? 'Place' : 'Draw'} ${shape} on Stage`}
        aria-describedby={help}
        aria-busy={submission?.saving || undefined}
        onKeyDown={key}
        onPointerDown={(event) => {
          if (submission || event.button !== 0 || event.isPrimary === false || drag.current) return;
          event.preventDefault();
          event.stopPropagation();
          const box = event.currentTarget.getBoundingClientRect();
          const start = localPoint(event, box);
          drag.current = { pointerId: event.pointerId, start, moved: false };
          event.currentTarget.focus({ preventScroll: true });
          try {
            event.currentTarget.setPointerCapture?.(event.pointerId);
          } catch {
            drag.current = undefined;
            return;
          }
          setPointerOutline(drawBounds(shape, start, start, box));
        }}
        onPointerMove={move}
        onPointerUp={(event) => finish(event, true)}
        onPointerCancel={(event) => finish(event, false)}
        onLostPointerCapture={(event) => finish(event, false)}
      >
        {outline && (
          <div
            className="studio-shape-outline"
            data-shape={shape}
            aria-hidden="true"
            style={{
              left: outline.left,
              top: outline.top,
              width: outline.right - outline.left,
              height: outline.bottom - outline.top,
            }}
          />
        )}
      </div>
      <div className="studio-shape-drawing-controls" data-submitting={!!submission || undefined}>
        <p id={help}>
          {submission
            ? submission.saving
              ? 'Saving the drawing.'
              : 'Enter retries the save. Escape discards the drawing.'
            : 'Click to place or drag to size. Arrow keys move, Shift + arrows resize and Enter places.'}
        </p>
        {submission?.saving && <span role="status">Saving drawing…</span>}
        {submission?.error && !submission.saving && <span role="alert">{submission.error}</span>}
        {submission && !submission.saving && (
          <button
            type="button"
            aria-label="Retry save"
            title="Retry save"
            onClick={() => {
              surface.current?.focus({ preventScroll: true });
              submission.retry();
            }}
          >
            <RotateCcw size={16} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          aria-label="Cancel drawing"
          title="Cancel drawing"
          disabled={submission?.saving}
          onClick={onCancel}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
