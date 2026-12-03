import { ChevronDown, GripHorizontal, Maximize2, Minimize2, RotateCcw, X } from 'lucide-react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import './dock.css';

const basePanelIds = ['cast', 'inspector', 'score'] as const;
const panelIds = [...basePanelIds, 'code'] as const;
const placements = ['left', 'right', 'bottom', 'floating'] as const;
const panelNames = { cast: 'Cast', inspector: 'Inspector', score: 'Score', code: 'Code' };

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
  chartsOpen: boolean;
  stageOpen: boolean;
}

export function defaultStudioPanelLayout(): StudioPanelLayoutV1 {
  return {
    schemaVersion: 1,
    chartsOpen: true,
    stageOpen: true,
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
        size: 300,
        floating: { x: 312, y: 32, width: 288, height: 336 },
      },
      score: {
        open: true,
        placement: 'bottom',
        size: 232,
        floating: { x: 80, y: 184, width: 560, height: 260 },
      },
      code: {
        open: false,
        placement: 'right',
        size: 336,
        floating: { x: 176, y: 48, width: 440, height: 360 },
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
  const { cast, inspector, score, code } = value.panels;
  if (!validPanel(cast) || !validPanel(inspector) || !validPanel(score))
    return defaultStudioPanelLayout();
  return {
    schemaVersion: 1,
    chartsOpen: value.chartsOpen !== false || value.stageOpen === false,
    stageOpen: value.stageOpen !== false,
    panels: {
      cast,
      inspector,
      score,
      code: validPanel(code) ? code : defaultStudioPanelLayout().panels.code,
    },
  };
}

interface StudioDockProps {
  layout: StudioPanelLayoutV1;
  onChange: (layout: StudioPanelLayoutV1) => void;
  charts?: ReactNode;
  stage: ReactNode;
  panels: Record<(typeof basePanelIds)[number], ReactNode> & { code?: ReactNode };
  castHost?: HTMLElement | null;
  toolbar?: ReactNode;
  chartsOnly?: boolean;
  stageOnly?: boolean;
  onStageFullscreen?: () => void;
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
  charts,
  stage,
  panels,
  castHost,
  toolbar,
  chartsOnly = false,
  stageOnly = false,
  onStageFullscreen,
}: StudioDockProps) {
  const idPrefix = useId();
  const body = useRef<HTMLDivElement>(null);
  const switchers = useRef(new Map<StudioPanelId, HTMLButtonElement>());
  const windowButton = useRef<HTMLButtonElement>(null);
  const windowPicker = useRef<HTMLDivElement>(null);
  const castSlot = useRef<HTMLDivElement>(null);
  const [castMount] = useState(() => {
    if (typeof document === 'undefined') return null;
    const mount = document.createElement('div');
    mount.className = 'studio-dock-cast-slot';
    return mount;
  });
  const drag = useRef<Gesture>(undefined);
  const [dimensions, setDimensions] = useState<Bounds>({ width: 1024, height: 640 });
  const [draft, setDraft] = useState<{ id: StudioPanelId; panel: StudioPanelStateV1 }>();
  const [compactPanel, setCompactPanel] = useState<StudioPanelId>();
  const [compactSurface, setCompactSurface] = useState<'charts' | 'stage'>('charts');
  const [maximized, setMaximized] = useState<StudioPanelId>();
  const [raised, setRaised] = useState<StudioPanelId>();
  const [windowOpen, setWindowOpen] = useState(false);

  useEffect(() => {
    if (!windowOpen) return;
    const dismissOutside = (event: globalThis.PointerEvent) => {
      if (event.target instanceof Node && !windowPicker.current?.contains(event.target))
        setWindowOpen(false);
    };
    document.addEventListener('pointerdown', dismissOutside, true);
    return () => document.removeEventListener('pointerdown', dismissOutside, true);
  }, [windowOpen]);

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

  const desk = charts !== undefined;
  const fullCharts = desk && chartsOnly && !stageOnly;
  const surfaceOnly = stageOnly || fullCharts;
  const chartsOpen = layout.chartsOpen;
  const stageOpen = !desk || layout.stageOpen;
  const availablePanels = panels.code === undefined ? basePanelIds : panelIds;
  const compact = dimensions.width < 720 || dimensions.height < 294;
  const overlayId = compact ? compactPanel : maximized;
  const overlay =
    !surfaceOnly && overlayId && layout.panels[overlayId].open ? overlayId : undefined;
  const view = draft ? { ...layout.panels, [draft.id]: draft.panel } : layout.panels;
  const regular = !surfaceOnly && !compact && !overlay;
  const inlineHost =
    desk && regular && view.cast.open && view.cast.placement === 'left' ? castHost : null;

  useLayoutEffect(() => {
    const target = inlineHost ?? castSlot.current;
    if (!castMount || !target || castMount.parentElement === target) return;
    // Keep Cast inputs and their state when the panel moves between the desk and sidebar.
    const focused = document.activeElement;
    target.appendChild(castMount);
    if (focused instanceof HTMLElement && castMount.contains(focused))
      focused.focus({ preventScroll: true });
  }, [castMount, inlineHost]);

  useLayoutEffect(() => () => castMount?.remove(), [castMount]);

  const isVisible = (id: StudioPanelId) =>
    !surfaceOnly && view[id].open && (compact || overlay ? overlay === id : true);
  const inDock = (placement: StudioPanelPlacement) =>
    regular
      ? availablePanels.filter(
          (id) =>
            view[id].open && view[id].placement === placement && !(id === 'cast' && inlineHost),
        )
      : [];
  const left = inDock('left');
  const right = inDock('right');
  const bottom = inDock('bottom');
  const deskColumns = desk && regular;
  const preview = deskColumns && chartsOpen && stageOpen;
  const inspectorColumn = right.indexOf('inspector');
  const previewWidth =
    preview && inspectorColumn < 0 ? clamp(Math.round(dimensions.width / 3), 224, 340) : 0;
  const previewHeight = clamp(Math.round(dimensions.height * 0.48), 220, dimensions.height - 112);
  const chartsColumn = left.length + 1;
  const stageColumn = preview ? chartsColumn + Math.max(0, inspectorColumn) + 1 : chartsColumn;
  const sideBudget = Math.max(0, dimensions.width - minStage.width - previewWidth);
  const bottomBudget = Math.max(0, dimensions.height - minStage.height);
  const widths = new Map(sizesWithin([...left, ...right], view, sideBudget, minSide));
  const heights = new Map(sizesWithin(bottom, view, bottomBudget, minBottom));
  const bodyStyle = {
    gridTemplateColumns: [
      ...left.map((id) => `${widths.get(id)}px`),
      'minmax(0, 1fr)',
      ...(previewWidth ? [`${previewWidth}px`] : []),
      ...right.map((id) => `${widths.get(id)}px`),
    ].join(' '),
    gridTemplateRows: ['minmax(0, 1fr)', ...bottom.map((id) => `${heights.get(id)}px`)].join(' '),
  };

  const update = (id: StudioPanelId, panel: StudioPanelStateV1) => {
    if (!samePanel(layout.panels[id], panel))
      onChange({ ...layout, panels: { ...layout.panels, [id]: panel } });
  };

  const showWorkspace = (surface?: 'charts' | 'stage') => {
    const previous = overlay;
    if (compact) {
      if (surface) setCompactSurface(surface);
      setCompactPanel(undefined);
    } else setMaximized(undefined);
    if (previous) focusWindow(previous);
  };

  const focusWindow = (id: StudioPanelId) => {
    const target = desk ? windowButton.current : switchers.current.get(id);
    target?.focus({ preventScroll: true });
  };

  const close = (id: StudioPanelId) => {
    if (compactPanel === id) setCompactPanel(undefined);
    if (maximized === id) setMaximized(undefined);
    update(id, { ...layout.panels[id], open: false });
    focusWindow(id);
  };

  const toggle = (id: StudioPanelId) => {
    const panel = layout.panels[id];
    if (compact || (!desk && overlay)) {
      if (overlay === id) {
        if (compact) showWorkspace();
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
    if (id === 'cast' && inlineHost) return {};
    switch (panel.placement) {
      case 'left':
        return { gridColumn: left.indexOf(id) + 1, gridRow: deskColumns ? '1 / -1' : 1 };
      case 'right':
        return {
          gridColumn: chartsColumn + right.indexOf(id) + (previewWidth ? 2 : 1),
          gridRow: deskColumns ? '1 / -1' : 1,
          marginTop: preview && id === 'inspector' ? previewHeight : undefined,
        };
      case 'bottom':
        return {
          gridColumn: deskColumns ? chartsColumn : '1 / -1',
          gridRow: bottom.indexOf(id) + 2,
        };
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

  const compactStage = desk && compact && stageOpen && (!chartsOpen || compactSurface === 'stage');
  const stageCovered =
    fullCharts || !!overlay || (!stageOnly && (!stageOpen || (desk && compact && !compactStage)));
  const chartsCovered = !fullCharts && (!!overlay || stageOnly || !chartsOpen || compactStage);
  const stageStyle: CSSProperties =
    preview && inspectorColumn >= 0
      ? { gridColumn: stageColumn, gridRow: '1 / -1', alignSelf: 'start', height: previewHeight }
      : { gridColumn: stageColumn, gridRow: preview ? '1 / -1' : 1 };

  const reset = () => {
    setCompactPanel(undefined);
    setCompactSurface('charts');
    setMaximized(undefined);
    setRaised(undefined);
    drag.current = undefined;
    setDraft(undefined);
    onChange(defaultStudioPanelLayout());
  };

  const dismissWindow = () => {
    setWindowOpen(false);
    windowButton.current?.focus({ preventScroll: true });
  };

  const runWindowAction = (action: () => void) => {
    action();
    dismissWindow();
  };

  const surfaces = [
    { key: 'charts', label: 'Charts', open: compact ? !chartsCovered : chartsOpen },
    { key: 'stage', label: 'Stage', open: compact ? !stageCovered : stageOpen },
  ] as const;

  const toggleSurface = ({ key, open }: (typeof surfaces)[number]) => {
    const opening = !open;
    const other = key === 'charts' ? 'stage' : 'charts';
    const nextChartsOpen = key === 'charts' ? opening : chartsOpen || !opening;
    const nextStageOpen = key === 'stage' ? opening : stageOpen || !opening;
    if (compact) showWorkspace(opening ? key : other);
    if (chartsOpen !== nextChartsOpen || stageOpen !== nextStageOpen)
      onChange({ ...layout, chartsOpen: nextChartsOpen, stageOpen: nextStageOpen });
  };

  return (
    <div
      className="studio-dock"
      data-studio-compact={compact}
      data-studio-desk={desk}
      onKeyDown={(event) => {
        if (event.defaultPrevented || !overlay || event.key !== 'Escape') return;
        if (
          event.target instanceof Element &&
          event.target.closest('input, select, textarea, [contenteditable], [role="dialog"]')
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        showWorkspace();
      }}
    >
      {!surfaceOnly && (
        <nav className="studio-dock-switcher" aria-label="Studio panels">
          {desk && chartsOpen && (compact || !!overlay) && (
            <button
              type="button"
              aria-pressed={!chartsCovered}
              onClick={() => showWorkspace('charts')}
            >
              Charts
            </button>
          )}
          {((compact && stageOpen) || (!!overlay && (!desk || !chartsOpen))) && (
            <button
              type="button"
              aria-pressed={!stageCovered}
              onClick={() => showWorkspace('stage')}
            >
              Stage
            </button>
          )}
          {desk ? (
            <div
              className="studio-dock-window"
              ref={windowPicker}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setWindowOpen(false);
              }}
              onKeyDown={(event) => {
                if (windowOpen && event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  dismissWindow();
                }
              }}
            >
              <button
                type="button"
                ref={windowButton}
                aria-expanded={windowOpen}
                aria-controls={`${idPrefix}-window`}
                onClick={() => setWindowOpen(!windowOpen)}
              >
                Window <ChevronDown size={14} aria-hidden="true" />
              </button>
              <div
                id={`${idPrefix}-window`}
                className="studio-dock-window-menu"
                hidden={!windowOpen}
              >
                {surfaces.map((surface) => (
                  <button
                    key={surface.key}
                    type="button"
                    aria-label={`${surface.open ? 'Close' : 'Open'} ${surface.label}`}
                    aria-pressed={surface.open}
                    aria-controls={`${idPrefix}-${surface.key}`}
                    onClick={() => runWindowAction(() => toggleSurface(surface))}
                  >
                    {surface.label}
                  </button>
                ))}
                {availablePanels.map((id) => {
                  const open = compact ? isVisible(id) : view[id].open;
                  return (
                    <button
                      type="button"
                      key={id}
                      aria-label={`${open ? 'Close' : 'Open'} ${panelNames[id]}`}
                      aria-pressed={open}
                      aria-controls={`${idPrefix}-${id}`}
                      onClick={() => runWindowAction(() => toggle(id))}
                    >
                      {panelNames[id]}
                    </button>
                  );
                })}
                <button type="button" onClick={() => runWindowAction(reset)}>
                  <RotateCcw size={14} aria-hidden="true" />
                  Reset panels
                </button>
              </div>
            </div>
          ) : (
            availablePanels.map((id) => (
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
            ))
          )}
          {!desk && (
            <button className="studio-dock-reset" type="button" onClick={reset}>
              <RotateCcw size={14} aria-hidden="true" />
              Reset panels
            </button>
          )}
          {toolbar}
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
        {desk && (
          <div
            id={`${idPrefix}-charts`}
            className="studio-dock-charts"
            data-covered={chartsCovered}
            inert={chartsCovered ? true : undefined}
            style={{ gridColumn: chartsColumn, gridRow: 1 }}
          >
            <header
              className="studio-dock-panel-header studio-dock-surface-header"
              hidden={surfaceOnly}
            >
              <h2>Charts</h2>
            </header>
            {charts}
          </div>
        )}
        <div
          id={`${idPrefix}-stage`}
          className="studio-dock-stage"
          data-covered={stageCovered}
          data-preview={preview}
          inert={stageCovered ? true : undefined}
          style={stageStyle}
        >
          {desk && (
            <header
              className="studio-dock-panel-header studio-dock-surface-header"
              hidden={surfaceOnly}
            >
              <h2>Stage</h2>
              {onStageFullscreen && (
                <button
                  type="button"
                  aria-label="Stage fullscreen"
                  title="Stage fullscreen"
                  onClick={onStageFullscreen}
                >
                  <Maximize2 size={14} aria-hidden="true" />
                </button>
              )}
            </header>
          )}
          {stage}
        </div>
        {castMount && <div ref={castSlot} className="studio-dock-cast-slot" />}
        {availablePanels.map((id) => {
          const panel = view[id];
          const name = panelNames[id];
          const visible = isVisible(id);
          const floating = panel.placement === 'floating';
          const inline = id === 'cast' && !!inlineHost;
          const { min, max, size } = resizeLimits(id, panel.placement);
          const section = (
            <section
              className="studio-dock-panel"
              data-dock={panel.placement}
              data-expanded={overlay === id}
              data-inline={inline}
              data-stage-stack={preview && id === 'inspector' && panel.placement === 'right'}
              key={id}
              id={`${idPrefix}-${id}`}
              aria-label={`${name} panel`}
              hidden={!visible}
              style={visible ? panelStyle(id) : undefined}
              onPointerDownCapture={() => {
                if (floating && regular) setRaised(id);
              }}
              onFocusCapture={() => {
                if (floating && regular) setRaised(id);
              }}
            >
              <header className="studio-dock-panel-header">
                {floating && regular && (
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
                !inline &&
                (floating ? (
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
          return id === 'cast' && castMount ? createPortal(section, castMount, id) : section;
        })}
      </div>
    </div>
  );
}
