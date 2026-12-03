import { GripHorizontal, Maximize2, Minimize2, RotateCcw, X } from 'lucide-react';
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import './dock.css';

const panelIds = ['cast', 'inspector', 'score'] as const;
const placements = ['left', 'right', 'bottom', 'floating'] as const;
const panelNames = { cast: 'Cast', inspector: 'Inspector', score: 'Score' };

export type StudioPanelId = (typeof panelIds)[number];
export type StudioPanelPlacement = (typeof placements)[number];

interface FloatingRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface StudioPanelStateV1 {
  open: boolean;
  placement: StudioPanelPlacement;
  size: number;
  floating: FloatingRect;
}

export interface StudioPanelLayoutV1 {
  schemaVersion: 1;
  panels: Record<StudioPanelId, StudioPanelStateV1>;
}

export function defaultStudioPanelLayout(): StudioPanelLayoutV1 {
  return {
    schemaVersion: 1,
    panels: {
      cast: {
        open: true,
        placement: 'left',
        size: 244,
        floating: { x: 24, y: 24, width: 272, height: 320 },
      },
      inspector: {
        open: true,
        placement: 'right',
        size: 256,
        floating: { x: 312, y: 32, width: 288, height: 336 },
      },
      score: {
        open: true,
        placement: 'bottom',
        size: 232,
        floating: { x: 80, y: 184, width: 560, height: 260 },
      },
    },
  };
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validPanel(value: unknown): value is StudioPanelStateV1 {
  return (
    record(value) &&
    typeof value.open === 'boolean' &&
    placements.includes(value.placement as StudioPanelPlacement) &&
    typeof value.size === 'number' &&
    Number.isFinite(value.size) &&
    value.size > 0 &&
    record(value.floating) &&
    [value.floating.x, value.floating.y, value.floating.width, value.floating.height].every(
      Number.isFinite,
    ) &&
    Number(value.floating.width) > 0 &&
    Number(value.floating.height) > 0
  );
}

export function parseStudioPanelLayout(value: unknown): StudioPanelLayoutV1 {
  if (!record(value) || value.schemaVersion !== 1 || !record(value.panels))
    return defaultStudioPanelLayout();
  const { cast, inspector, score } = value.panels;
  if (!validPanel(cast) || !validPanel(inspector) || !validPanel(score))
    return defaultStudioPanelLayout();
  return { schemaVersion: 1, panels: { cast, inspector, score } };
}

interface StudioDockProps {
  layout: StudioPanelLayoutV1;
  onChange: (layout: StudioPanelLayoutV1) => void;
  stage: ReactNode;
  panels: Record<StudioPanelId, ReactNode>;
  stageOnly?: boolean;
}

type Bounds = Pick<FloatingRect, 'width' | 'height'>;
type GestureKind = 'dock-size' | 'float-size' | 'float-move';
interface Gesture {
  id: StudioPanelId;
  pointerId: number;
  kind: GestureKind;
  source: StudioPanelStateV1;
  origin: StudioPanelStateV1;
  startX: number;
  startY: number;
}

const minStage = { width: 240, height: 148 };
const minSide = 148;
const minBottom = 124;
const minFloat = { width: 176, height: 136 };
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

function fitFloating(rect: FloatingRect, bounds: Bounds): FloatingRect {
  const width = clamp(rect.width, minFloat.width, bounds.width);
  const height = clamp(rect.height, minFloat.height, bounds.height);
  return {
    x: clamp(rect.x, 0, bounds.width - width),
    y: clamp(rect.y, 0, bounds.height - height),
    width,
    height,
  };
}

function sizesWithin(
  ids: StudioPanelId[],
  view: StudioPanelLayoutV1['panels'],
  available: number,
  minimum: number,
) {
  const sizes = ids.map((id) => clamp(view[id].size, minimum, available));
  const total = sizes.reduce((sum, size) => sum + size, 0);
  const factor = total > available ? available / total : 1;
  return ids.map((id, index) => [id, Math.floor(sizes[index] * factor)] as const);
}

function samePanel(a: StudioPanelStateV1, b: StudioPanelStateV1): boolean {
  return (
    a.open === b.open &&
    a.placement === b.placement &&
    a.size === b.size &&
    a.floating.x === b.floating.x &&
    a.floating.y === b.floating.y &&
    a.floating.width === b.floating.width &&
    a.floating.height === b.floating.height
  );
}

export function StudioDock({
  layout,
  onChange,
  stage,
  panels,
  stageOnly = false,
}: StudioDockProps) {
  const idPrefix = useId();
  const body = useRef<HTMLDivElement>(null);
  const switchers = useRef(new Map<StudioPanelId, HTMLButtonElement>());
  const stageSwitcher = useRef<HTMLButtonElement>(null);
  const drag = useRef<Gesture>(undefined);
  const [dimensions, setDimensions] = useState<Bounds>({ width: 1024, height: 640 });
  const [draft, setDraft] = useState<{ id: StudioPanelId; panel: StudioPanelStateV1 }>();
  const [compactPanel, setCompactPanel] = useState<StudioPanelId>();
  const [maximized, setMaximized] = useState<StudioPanelId>();
  const [raised, setRaised] = useState<StudioPanelId>();

  useLayoutEffect(() => {
    const element = body.current;
    if (!element) return;
    const measure = () => {
      const { width, height } = element.getBoundingClientRect();
      if (width > 0 && height > 0)
        setDimensions((before) =>
          before.width === width && before.height === height ? before : { width, height },
        );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const compact = dimensions.width < 720 || dimensions.height < 294;
  const overlayId = compact ? compactPanel : maximized;
  const overlay = !stageOnly && overlayId && layout.panels[overlayId].open ? overlayId : undefined;
  const view = draft ? { ...layout.panels, [draft.id]: draft.panel } : layout.panels;
  const regular = !stageOnly && !compact && !overlay;
  const isVisible = (id: StudioPanelId) =>
    !stageOnly && view[id].open && (compact || overlay ? overlay === id : true);
  const inDock = (placement: StudioPanelPlacement) =>
    regular ? panelIds.filter((id) => view[id].open && view[id].placement === placement) : [];
  const left = inDock('left');
  const right = inDock('right');
  const bottom = inDock('bottom');
  const sideBudget = Math.max(0, dimensions.width - minStage.width);
  const bottomBudget = Math.max(0, dimensions.height - minStage.height);
  const widths = new Map(sizesWithin([...left, ...right], view, sideBudget, minSide));
  const heights = new Map(sizesWithin(bottom, view, bottomBudget, minBottom));
  const bodyStyle = {
    gridTemplateColumns: [
      ...left.map((id) => `${widths.get(id)}px`),
      'minmax(0, 1fr)',
      ...right.map((id) => `${widths.get(id)}px`),
    ].join(' '),
    gridTemplateRows: ['minmax(0, 1fr)', ...bottom.map((id) => `${heights.get(id)}px`)].join(' '),
  };

  const update = (id: StudioPanelId, panel: StudioPanelStateV1) => {
    if (!samePanel(layout.panels[id], panel))
      onChange({ ...layout, panels: { ...layout.panels, [id]: panel } });
  };

  const showStage = () => {
    const previous = overlay;
    if (compact) setCompactPanel(undefined);
    else setMaximized(undefined);
    if (previous) switchers.current.get(previous)?.focus({ preventScroll: true });
  };

  const close = (id: StudioPanelId) => {
    if (compactPanel === id) setCompactPanel(undefined);
    if (maximized === id) setMaximized(undefined);
    update(id, { ...layout.panels[id], open: false });
    switchers.current.get(id)?.focus({ preventScroll: true });
  };

  const toggle = (id: StudioPanelId) => {
    const panel = layout.panels[id];
    if (compact || overlay) {
      if (overlay === id) {
        if (compact) showStage();
        else close(id);
      } else {
        if (compact) setCompactPanel(id);
        else setMaximized(id);
        update(id, { ...panel, open: true });
      }
    } else if (panel.open) close(id);
    else {
      setRaised(id);
      update(id, { ...panel, open: true });
    }
  };

  const resizeLimits = (id: StudioPanelId, placement: StudioPanelPlacement) => {
    const vertical = placement === 'bottom';
    const sizes = vertical ? heights : widths;
    const available = vertical ? bottomBudget : sideBudget;
    const minimum = vertical ? minBottom : minSide;
    const others = [...sizes.keys()].reduce(
      (total, other) => total + (other === id ? 0 : clamp(view[other].size, minimum, available)),
      0,
    );
    const fitted = (preferred: number) =>
      preferred === 0 ? 0 : Math.floor(preferred * Math.min(1, available / (preferred + others)));
    return {
      min: fitted(minimum),
      max: fitted(available),
      size: sizes.get(id) ?? view[id].size,
      available,
      minimum,
      others,
    };
  };

  const start = (event: PointerEvent<HTMLElement>, id: StudioPanelId, kind: GestureKind) => {
    if (event.button !== 0 || drag.current || !regular) return;
    const source = layout.panels[id];
    const origin = { ...source, floating: fitFloating(source.floating, dimensions) };
    if (kind === 'dock-size') origin.size = resizeLimits(id, origin.placement).size;
    drag.current = {
      id,
      pointerId: event.pointerId,
      kind,
      source,
      origin,
      startX: event.clientX,
      startY: event.clientY,
    };
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    if (source.placement === 'floating') setRaised(id);
  };

  const resizeOrMove = (active: Gesture, x: number, y: number): StudioPanelStateV1 => {
    const { id, kind, source, origin } = active;
    if (kind === 'dock-size') {
      const { min, max, available, minimum, others } = resizeLimits(id, origin.placement);
      const delta = origin.placement === 'bottom' ? -y : origin.placement === 'right' ? -x : x;
      const size = clamp(Math.round(origin.size + delta), min, max);
      if (delta === 0 || size === origin.size) return source;
      // When neighboring docks also fill the available space, solve for the preferred
      // size that produces the visible extent after the proportional fit.
      const preferred =
        size + others <= available ? size : Math.ceil((size * others) / (available - size));
      return { ...source, size: clamp(preferred, minimum, available) };
    }
    if (x === 0 && y === 0) return source;
    const { floating } = origin;
    const rect =
      kind === 'float-move'
        ? { ...floating, x: floating.x + x, y: floating.y + y }
        : {
            ...floating,
            width: Math.min(floating.width + x, dimensions.width - floating.x),
            height: Math.min(floating.height + y, dimensions.height - floating.y),
          };
    return { ...source, floating: fitFloating(rect, dimensions) };
  };

  const pointer = (event: PointerEvent, done: boolean, apply = true) => {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    if (done) {
      drag.current = undefined;
      setDraft(undefined);
    }
    if (!regular || !apply || !samePanel(active.source, layout.panels[active.id])) return;
    const panel = resizeOrMove(
      active,
      event.clientX - active.startX,
      event.clientY - active.startY,
    );
    if (done) update(active.id, panel);
    else setDraft(samePanel(active.source, panel) ? undefined : { id: active.id, panel });
  };

  const changeWithArrow = (event: KeyboardEvent, id: StudioPanelId, kind: GestureKind) => {
    if (!regular || event.altKey || event.ctrlKey || event.metaKey) return;
    const panel = layout.panels[id];
    const vertical = panel.placement === 'bottom';
    const delta = event.shiftKey ? 40 : 10;
    const x = event.key === 'ArrowLeft' ? -delta : event.key === 'ArrowRight' ? delta : 0;
    const y = event.key === 'ArrowUp' ? -delta : event.key === 'ArrowDown' ? delta : 0;
    if (kind === 'dock-size' ? !(vertical ? y : x) : !x && !y) return;
    event.preventDefault();
    event.stopPropagation();
    const origin = {
      ...panel,
      size: resizeLimits(id, panel.placement).size,
      floating: fitFloating(panel.floating, dimensions),
    };
    update(
      id,
      resizeOrMove({ id, kind, source: panel, origin, pointerId: 0, startX: 0, startY: 0 }, x, y),
    );
  };

  const panelStyle = (id: StudioPanelId): CSSProperties => {
    const panel = view[id];
    if (overlay === id) return { position: 'absolute', inset: 0, zIndex: 12 };
    switch (panel.placement) {
      case 'left':
        return { gridColumn: left.indexOf(id) + 1, gridRow: 1 };
      case 'right':
        return { gridColumn: left.length + right.indexOf(id) + 2, gridRow: 1 };
      case 'bottom':
        return { gridColumn: '1 / -1', gridRow: bottom.indexOf(id) + 2 };
      case 'floating': {
        const { x, y, width, height } = fitFloating(panel.floating, dimensions);
        return {
          position: 'absolute',
          left: x,
          top: y,
          width,
          height,
          zIndex: raised === id ? 8 : 3 + panelIds.indexOf(id),
        };
      }
    }
  };

  return (
    <div
      className="studio-dock"
      data-studio-compact={compact}
      onKeyDown={(event) => {
        if (event.defaultPrevented || !overlay || event.key !== 'Escape') return;
        if (
          event.target instanceof Element &&
          event.target.closest('input, select, textarea, [contenteditable], [role="dialog"]')
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        showStage();
      }}
    >
      {!stageOnly && (
        <nav className="studio-dock-switcher" aria-label="Studio panels">
          {(compact || !!overlay) && (
            <button type="button" aria-pressed={!overlay} onClick={showStage}>
              Stage
            </button>
          )}
          {panelIds.map((id) => (
            <button
              key={id}
              type="button"
              ref={(button) => {
                if (button) switchers.current.set(id, button);
                else switchers.current.delete(id);
              }}
              aria-controls={`${idPrefix}-${id}`}
              aria-label={`${isVisible(id) ? 'Close' : 'Open'} ${panelNames[id]}`}
              aria-expanded={isVisible(id)}
              onClick={() => toggle(id)}
            >
              {panelNames[id]}
            </button>
          ))}
          <button
            className="studio-dock-reset"
            type="button"
            onClick={() => {
              setCompactPanel(undefined);
              setMaximized(undefined);
              setRaised(undefined);
              drag.current = undefined;
              setDraft(undefined);
              onChange(defaultStudioPanelLayout());
            }}
          >
            <RotateCcw size={14} aria-hidden="true" />
            Reset panels
          </button>
        </nav>
      )}
      <div
        ref={body}
        className="studio-dock-body"
        style={bodyStyle}
        onPointerMove={(event) => pointer(event, false)}
        onPointerUp={(event) => pointer(event, true)}
        onPointerCancel={(event) => pointer(event, true, false)}
        onLostPointerCapture={(event) => pointer(event, true, false)}
      >
        <div
          className="studio-dock-stage"
          data-covered={!!overlay}
          inert={overlay ? true : undefined}
          style={{ gridColumn: left.length + 1, gridRow: 1 }}
        >
          {stage}
        </div>
        {panelIds.map((id) => {
          const panel = view[id];
          const name = panelNames[id];
          const visible = isVisible(id);
          const Floating = panel.placement === 'floating';
          const { min, max, size } = resizeLimits(id, panel.placement);
          return (
            <section
              className="studio-dock-panel"
              data-dock={panel.placement}
              data-expanded={overlay === id}
              key={id}
              id={`${idPrefix}-${id}`}
              aria-label={`${name} panel`}
              hidden={!visible}
              style={visible ? panelStyle(id) : undefined}
              onPointerDownCapture={() => {
                if (Floating && regular) setRaised(id);
              }}
              onFocusCapture={() => {
                if (Floating && regular) setRaised(id);
              }}
            >
              <header className="studio-dock-panel-header">
                {Floating && regular && (
                  <button
                    type="button"
                    className="studio-dock-drag"
                    aria-label={`Move floating ${name} panel`}
                    aria-description="Use arrow keys to move the panel."
                    onPointerDown={(event) => start(event, id, 'float-move')}
                    onKeyDown={(event) => changeWithArrow(event, id, 'float-move')}
                  >
                    <GripHorizontal size={16} aria-hidden="true" />
                  </button>
                )}
                <h2>{name}</h2>
                {!compact && (
                  <select
                    aria-label={`Dock ${name} panel`}
                    value={panel.placement}
                    onChange={(event) => {
                      const placement = event.target.value as StudioPanelPlacement;
                      update(id, { ...layout.panels[id], placement });
                      if (placement === 'floating') setRaised(id);
                    }}
                  >
                    <option value="left">Left</option>
                    <option value="right">Right</option>
                    <option value="bottom">Bottom</option>
                    <option value="floating">Floating</option>
                  </select>
                )}
                {!compact && (
                  <button
                    type="button"
                    aria-label={overlay === id ? `Restore ${name} panel` : `Maximize ${name} panel`}
                    title={overlay === id ? `Restore ${name}` : `Maximize ${name}`}
                    onClick={() => setMaximized(overlay === id ? undefined : id)}
                  >
                    {overlay === id ? (
                      <Minimize2 size={14} aria-hidden="true" />
                    ) : (
                      <Maximize2 size={14} aria-hidden="true" />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`Close ${name} panel`}
                  title={`Close ${name}`}
                  onClick={() => close(id)}
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </header>
              <div className="studio-dock-panel-content">{panels[id]}</div>
              {visible &&
                regular &&
                (Floating ? (
                  <button
                    type="button"
                    className="studio-dock-float-resize"
                    aria-label={`Resize floating ${name} panel`}
                    aria-description="Use arrow keys to change window width and height."
                    onPointerDown={(event) => start(event, id, 'float-size')}
                    onKeyDown={(event) => changeWithArrow(event, id, 'float-size')}
                  />
                ) : (
                  <div
                    className="studio-dock-resize"
                    role="separator"
                    tabIndex={0}
                    aria-label={`Resize ${name} panel`}
                    aria-orientation={panel.placement === 'bottom' ? 'horizontal' : 'vertical'}
                    aria-valuemin={Math.min(min, size)}
                    aria-valuemax={max}
                    aria-valuenow={size}
                    onPointerDown={(event) => start(event, id, 'dock-size')}
                    onKeyDown={(event) => changeWithArrow(event, id, 'dock-size')}
                  />
                ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}
