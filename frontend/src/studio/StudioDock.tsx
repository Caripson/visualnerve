import {
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpToLine,
  ChevronDown,
  Clapperboard,
  GripHorizontal,
  Maximize,
  Maximize2,
  Minimize2,
  Move,
  Network,
  PanelTop,
  PanelsTopLeft,
  SlidersHorizontal,
  SquareTerminal,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  createContext,
  useCallback,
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
import { createPortal, flushSync } from 'react-dom';
import './dock.css';

export const StudioDockPanelVisibility = createContext(true);

const basePanelIds = ['cast', 'inspector', 'score'] as const;
// Append new panels so older saved orders can retain every existing slot.
const optionalPanelIds = [
  'code',
  'diagnostics',
  'paint',
  'vector',
  'score2',
  'control',
  'message',
] as const;
const panelIds = [...basePanelIds, ...optionalPanelIds] as const;
// Keep both Score commands together without reordering previously saved panels.
const windowPanelIds = [
  ...basePanelIds,
  'score2',
  ...optionalPanelIds.filter((id) => id !== 'score2'),
] as const;
const sidePlacements = ['left', 'right'] as const;
const surfacePlacements = [...sidePlacements, 'top', 'bottom'] as const;
const placements = [...surfacePlacements, 'floating'] as const;
const placementNames = {
  left: 'Left',
  right: 'Right',
  top: 'Top',
  bottom: 'Bottom',
  floating: 'Floating',
};
const panelNames: Record<StudioPanelId, string> = {
  cast: 'Cast',
  inspector: 'Inspector',
  score: 'Score',
  score2: 'Score 2',
  control: 'Control',
  message: 'Message',
  code: 'Code',
  diagnostics: 'Behavior diagnostics',
  paint: 'Paint',
  vector: 'Vector Shape',
};
const toolPanels = new Set<StudioPanelId>(['inspector', 'diagnostics', 'control', 'message']);
const surfaceNames = { charts: 'Charts', stage: 'Stage' };

export type StudioPanelId = (typeof panelIds)[number];
export type StudioPanelPlacement = (typeof placements)[number];
type SurfaceId = keyof typeof surfaceNames;
export type StudioSurfaceRequest = { id: SurfaceId; onVisible: () => void };
type SurfacePlacement = (typeof surfacePlacements)[number];
type SurfaceFocus = SurfaceId | 'window';

interface SurfaceLayout {
  stagePlacement: SurfacePlacement;
  stageSize: number;
}

const oppositePlacement: Record<SurfacePlacement, SurfacePlacement> = {
  left: 'right',
  right: 'left',
  top: 'bottom',
  bottom: 'top',
};
const defaultSurfaceLayout: SurfaceLayout = { stagePlacement: 'right', stageSize: 40 };
const stageSizeRange = { min: 25, max: 75, step: 5 };

interface FloatingRect {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Follow the workspace center until a move or resize saves absolute coordinates. */
  centered?: true;
}

type FloatingSurfaces = Partial<Record<SurfaceId, FloatingRect>>;

interface StudioPanelStateV1 {
  open: boolean;
  placement: StudioPanelPlacement;
  size: number;
  floating: FloatingRect;
}

interface StudioPanelTabGroup {
  panels: StudioPanelId[];
  active: StudioPanelId;
  folded?: boolean;
  name?: string;
  closed?: true;
}

export interface StudioPanelLayoutV1 {
  schemaVersion: 1;
  panels: Record<StudioPanelId, StudioPanelStateV1>;
  chartsOpen: boolean;
  stageOpen: boolean;
  order?: StudioPanelId[];
  tabGroups?: StudioPanelTabGroup[];
  stageToolsVisible?: boolean;
  stageControls?: boolean;
  surfaceLayout?: SurfaceLayout;
  floatingSurfaces?: FloatingSurfaces;
  floatingSurfaceFront?: SurfaceId;
}

const secondScoreRect = { x: 32, y: 24, width: 816, height: 344 };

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
      control: {
        open: false,
        placement: 'floating',
        size: 160,
        floating: { x: 48, y: 48, width: 430, height: 145 },
      },
      message: {
        open: false,
        placement: 'floating',
        size: 232,
        floating: { x: 80, y: 120, width: 464, height: 264 },
      },
      score2: {
        open: false,
        placement: 'floating',
        size: 280,
        floating: { ...secondScoreRect },
      },
      code: {
        open: false,
        placement: 'right',
        size: 336,
        floating: { x: 176, y: 48, width: 440, height: 360 },
      },
      diagnostics: {
        open: false,
        placement: 'bottom',
        size: 272,
        floating: { x: 120, y: 64, width: 580, height: 380 },
      },
      vector: {
        open: false,
        placement: 'floating',
        size: 400,
        floating: { x: 0, y: 0, width: 820, height: 560, centered: true },
      },
      paint: {
        open: false,
        placement: 'floating',
        size: 380,
        floating: { x: 0, y: 0, width: 660, height: 500, centered: true },
      },
    },
  };
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validFloatingRect(value: unknown): value is FloatingRect {
  return (
    record(value) &&
    (value.centered === undefined || value.centered === true) &&
    [value.x, value.y, value.width, value.height].every(Number.isFinite) &&
    Number(value.width) > 0 &&
    Number(value.height) > 0
  );
}

function validPanel(value: unknown): value is StudioPanelStateV1 {
  return (
    record(value) &&
    typeof value.open === 'boolean' &&
    placements.includes(value.placement as StudioPanelPlacement) &&
    typeof value.size === 'number' &&
    Number.isFinite(value.size) &&
    value.size > 0 &&
    validFloatingRect(value.floating)
  );
}

function parseFloatingSurfaces(value: unknown): FloatingSurfaces | undefined {
  if (!record(value)) return undefined;
  const { stage, charts } = value;
  const floatingSurfaces = {
    ...(validFloatingRect(stage) ? { stage } : {}),
    ...(validFloatingRect(charts) ? { charts } : {}),
  };
  return floatingSurfaces.stage || floatingSurfaces.charts ? floatingSurfaces : undefined;
}

function withFloatingSurfaceFront(
  layout: StudioPanelLayoutV1,
  candidate: unknown = layout.floatingSurfaceFront,
): StudioPanelLayoutV1 {
  const { floatingSurfaceFront, ...rest } = layout;
  if ((candidate === 'charts' || candidate === 'stage') && layout.floatingSurfaces?.[candidate])
    return { ...rest, floatingSurfaceFront: candidate };
  return rest;
}

function parseSurfaceLayout(value: unknown): SurfaceLayout | undefined {
  if (!record(value) || !surfacePlacements.includes(value.stagePlacement as SurfacePlacement))
    return undefined;
  const { stageSize } = value;
  return {
    stagePlacement: value.stagePlacement as SurfacePlacement,
    stageSize:
      typeof stageSize === 'number' && Number.isFinite(stageSize)
        ? clamp(
            Math.round(stageSize / stageSizeRange.step) * stageSizeRange.step,
            stageSizeRange.min,
            stageSizeRange.max,
          )
        : defaultSurfaceLayout.stageSize,
  };
}

const maxGroupNameLength = 48;

function groupName(value: unknown) {
  if (typeof value !== 'string') return undefined;
  const name = value.trim();
  return name && name.length <= maxGroupNameLength && !/\p{Cc}/u.test(name) ? name : undefined;
}

function parseTabGroups(value: unknown): StudioPanelTabGroup[] {
  const groups: StudioPanelTabGroup[] = [];
  const used = new Set<StudioPanelId>();
  if (!Array.isArray(value)) return groups;
  for (const group of value) {
    if (!record(group) || !Array.isArray(group.panels) || group.panels.length < 2) continue;
    const members = group.panels as StudioPanelId[];
    const active = group.active as StudioPanelId;
    if (
      !members.includes(active) ||
      new Set(members).size !== members.length ||
      members.some((id) => !panelIds.includes(id) || used.has(id))
    )
      continue;
    members.forEach((id) => used.add(id));
    const name = groupName(group.name);
    const named = name && !groups.some((item) => item.name?.toLowerCase() === name.toLowerCase());
    groups.push({
      panels: [...members],
      ...(named ? { name, ...(group.closed === true ? { closed: true as const } : {}) } : {}),
      active,
      ...(group.folded === true ? { folded: true } : {}),
    });
  }
  return groups;
}

function panelWithGeometry(
  panel: StudioPanelStateV1,
  { placement, size, floating }: StudioPanelStateV1,
): StudioPanelStateV1 {
  return { ...panel, placement, size, floating };
}

export function parseStudioPanelLayout(value: unknown): StudioPanelLayoutV1 {
  if (!record(value) || value.schemaVersion !== 1 || !record(value.panels))
    return defaultStudioPanelLayout();
  const { cast, inspector, score, code, diagnostics, paint, vector, score2, control, message } =
    value.panels;
  if (!validPanel(cast) || !validPanel(inspector) || !validPanel(score))
    return defaultStudioPanelLayout();
  const rawOrder = value.order;
  let order: StudioPanelId[] | undefined;
  if (
    Array.isArray(rawOrder) &&
    rawOrder.length >= basePanelIds.length &&
    rawOrder.length <= panelIds.length &&
    panelIds.slice(0, rawOrder.length).every((id) => rawOrder.includes(id))
  )
    order = [...rawOrder, ...panelIds.slice(rawOrder.length)];
  const defaults = defaultStudioPanelLayout().panels;
  const panels = {
    cast,
    inspector,
    score,
    code: validPanel(code) ? code : defaults.code,
    diagnostics: validPanel(diagnostics) ? diagnostics : defaults.diagnostics,
    paint: validPanel(paint) ? paint : defaults.paint,
    vector: validPanel(vector) ? vector : defaults.vector,
    message: validPanel(message) ? message : defaults.message,
    control: validPanel(control) ? control : defaults.control,
    score2: validPanel(score2) ? score2 : defaults.score2,
  };
  const tabGroups = parseTabGroups(value.tabGroups);
  const surfaceLayout = parseSurfaceLayout(value.surfaceLayout);
  const floatingSurfaces = parseFloatingSurfaces(value.floatingSurfaces);
  for (const group of tabGroups)
    for (const id of group.panels)
      panels[id] = panelWithGeometry(panels[id], panels[group.panels[0]]);
  return withFloatingSurfaceFront(
    {
      schemaVersion: 1,
      chartsOpen: value.chartsOpen !== false || value.stageOpen === false,
      stageOpen: value.stageOpen !== false,
      ...(order ? { order: [...order] } : {}),
      ...(tabGroups.length ? { tabGroups } : {}),
      ...(value.stageControls === true ? { stageControls: true } : {}),
      ...(typeof value.stageToolsVisible === 'boolean'
        ? { stageToolsVisible: value.stageToolsVisible }
        : {}),
      ...(surfaceLayout ? { surfaceLayout } : {}),
      ...(floatingSurfaces ? { floatingSurfaces } : {}),
      panels,
    },
    value.floatingSurfaceFront,
  );
}

interface StudioDockProps {
  layout: StudioPanelLayoutV1;
  onChange: (layout: StudioPanelLayoutV1) => void;
  charts?: ReactNode;
  stage: ReactNode;
  stageActions?: ReactNode;
  audienceSurface?: SurfaceId;
  initialCompactSurface?: SurfaceId;
  panels: Record<(typeof basePanelIds)[number], ReactNode> &
    Partial<Record<(typeof optionalPanelIds)[number], ReactNode>>;
  castHost?: HTMLElement | null;
  windowHost?: HTMLElement | null;
  onToolsHiddenChange?: (hidden: boolean) => void;
  windowOptions?: (
    dismissWindow: () => void,
    applyLayout: (layout: StudioPanelLayoutV1) => void,
  ) => ReactNode;
  panelRequest?: {
    id: StudioPanelId;
    focus?: 'cast-usage';
  };
  surfaceRequest?: StudioSurfaceRequest;
  toolbar?: ReactNode;
  chartsOnly?: boolean;
  stageOnly?: boolean;
  onStageFullscreen?: (invoker: HTMLButtonElement) => void;
}

type Bounds = Pick<FloatingRect, 'width' | 'height'>;
type DockFocus = {
  element: HTMLElement;
  id: StudioPanelId | SurfaceId | 'window';
  castParent?: HTMLElement | null;
};

function isUtilityPanel(id: DockFocus['id']): id is StudioPanelId {
  return id !== 'charts' && id !== 'stage' && id !== 'window';
}

type GestureKind = 'dock-size' | 'float-size' | 'panel-move';
interface Gesture {
  id: StudioPanelId;
  pointerId: number;
  kind: GestureKind;
  group?: StudioPanelTabGroup;
  source: StudioPanelStateV1;
  origin: StudioPanelStateV1;
  startingZone?: StudioPanelPlacement;
  startX: number;
  startY: number;
}

interface SurfaceGesture {
  pointerId: number;
  source?: SurfaceLayout;
  startX: number;
  startY: number;
}

type SurfaceMove = SurfaceGesture & {
  kind: 'surface-move';
  id: SurfaceId;
  floatingSource?: FloatingSurfaces;
  origin?: FloatingRect;
  startingZone?: StudioPanelPlacement;
};
type SurfaceFloatResize = SurfaceGesture & {
  kind: 'surface-float-size';
  id: SurfaceId;
  floatingSource: FloatingSurfaces;
  origin: FloatingRect;
};
type SurfaceResize = SurfaceGesture & {
  kind: 'surface-size';
  placement: SurfacePlacement;
  startSize: number;
  extent: number;
};

function removeFromTabGroup(groups: readonly StudioPanelTabGroup[], id: StudioPanelId) {
  return groups.flatMap((group) => {
    if (!group.panels.includes(id)) return [group];
    const panels = group.panels.filter((panel) => panel !== id);
    if (panels.length < 2) return [];
    return [{ ...group, panels, active: group.active === id ? panels[0] : group.active }];
  });
}

function orderKeepingTabSlot(
  order: readonly StudioPanelId[],
  group: StudioPanelTabGroup | undefined,
  id: StudioPanelId,
) {
  if (!group || order.find((member) => group.panels.includes(member)) !== id) return [...order];
  const index = order.indexOf(id);
  const next = order.slice(index + 1).find((member) => group.panels.includes(member));
  const result = order.filter((member) => member !== next);
  if (next) result.splice(index + 1, 0, next);
  return result;
}

const minStage = { width: 240, height: 148 };
const minSplitSurface = { width: 140, height: 96 };
const minSide = 148;
const minStack = 124;
const foldedStack = 72;
const minFloat = { width: 176, height: 136 };
const floatingPanelZ = 3;
const narrowDockWidth = 720;
const compactDockHeight = 294;
const initialDockDimensions = { width: 1024, height: 640 };
const isCompactDock = ({ width, height }: Bounds) =>
  width < narrowDockWidth || height < compactDockHeight;
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const stackDock = (placement: StudioPanelPlacement) =>
  placement === 'top' || placement === 'bottom';
const sideDock = (placement: StudioPanelPlacement) => placement === 'left' || placement === 'right';
const headerControls = 'button, select, input, textarea, a, [contenteditable]';
const moveShortcuts: Partial<Record<string, StudioPanelPlacement>> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'top',
  ArrowDown: 'bottom',
  f: 'floating',
};

function moveShortcutPlacement({ code, key }: KeyboardEvent) {
  return moveShortcuts[code === 'KeyF' || key === 'F' ? 'f' : key];
}

function dropPlacement(bounds: DOMRect, x: number, y: number): StudioPanelPlacement | undefined {
  if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return;
  const side = Math.min(64, bounds.width * 0.2);
  const stack = Math.min(56, bounds.height * 0.2);
  if (x < bounds.left + side) return 'left';
  if (x > bounds.right - side) return 'right';
  if (y < bounds.top + stack) return 'top';
  if (y > bounds.bottom - stack) return 'bottom';
  return 'floating';
}

function dropDockEdge(
  gesture: { startingZone?: StudioPanelPlacement },
  zone: StudioPanelPlacement | undefined,
): SurfacePlacement | undefined {
  // An edge becomes a dock target only after leaving the zone where the drag began.
  if (zone !== gesture.startingZone) gesture.startingZone = undefined;
  return zone !== 'floating' && zone !== gesture.startingZone ? zone : undefined;
}

function fitFloating(rect: FloatingRect, bounds: Bounds): FloatingRect {
  const width = clamp(rect.width, minFloat.width, bounds.width);
  const height = clamp(rect.height, minFloat.height, bounds.height);
  const maxX = bounds.width - width;
  const maxY = bounds.height - height;
  return {
    x: rect.centered ? Math.round(maxX / 2) : clamp(rect.x, 0, maxX),
    y: rect.centered ? Math.round(maxY / 2) : clamp(rect.y, 0, maxY),
    width,
    height,
  };
}

function defaultFloatingSurface(id: SurfaceId, bounds: Bounds): FloatingRect {
  const width = Math.min(id === 'stage' ? 500 : 660, Math.round(bounds.width * 0.6));
  const height = Math.min(480, Math.round(bounds.height * 0.72));
  return fitFloating(
    {
      x: id === 'stage' ? bounds.width - width - 32 : 32,
      y: id === 'stage' ? 48 : 24,
      width,
      height,
    },
    bounds,
  );
}

function adjustFloating(
  rect: FloatingRect,
  bounds: Bounds,
  x: number,
  y: number,
  resize: boolean,
): FloatingRect {
  return fitFloating(
    resize
      ? {
          ...rect,
          width: Math.min(rect.width + x, bounds.width - rect.x),
          height: Math.min(rect.height + y, bounds.height - rect.y),
        }
      : { ...rect, x: rect.x + x, y: rect.y + y },
    bounds,
  );
}

function sameFloatingRect(a: FloatingRect, b: FloatingRect): boolean {
  return (
    a.centered === b.centered &&
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height
  );
}

function sizesWithin(
  ids: StudioPanelId[],
  view: StudioPanelLayoutV1['panels'],
  available: number,
  minimum: number,
) {
  const base = Math.min(minimum, Math.floor(available / Math.max(ids.length, 1)));
  const sizes = ids.map((id) => clamp(view[id].size, base, available) - base);
  const total = sizes.reduce((sum, size) => sum + size, 0);
  const spare = available - base * ids.length;
  const factor = total > spare ? spare / total : 1;
  return ids.map((id, index) => [id, Math.floor(base + sizes[index] * factor)] as const);
}

function samePanel(a: StudioPanelStateV1, b: StudioPanelStateV1): boolean {
  return (
    a.open === b.open &&
    a.placement === b.placement &&
    a.size === b.size &&
    sameFloatingRect(a.floating, b.floating)
  );
}

function TabGroupName({
  group,
  groups,
  onSave,
}: {
  group: StudioPanelTabGroup;
  groups: StudioPanelTabGroup[];
  onSave: (name: string) => void;
}) {
  const [draft, setDraft] = useState(group.name ?? '');
  const name = groupName(draft);
  const duplicate =
    name &&
    groups.some((other) => other !== group && other.name?.toLowerCase() === name.toLowerCase());
  const save = () => {
    if (name && !duplicate) {
      setDraft(name);
      onSave(name);
    }
  };
  return (
    <>
      <label>
        Tab group name
        <input
          type="text"
          maxLength={maxGroupNameLength}
          value={draft}
          aria-invalid={!!duplicate}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.stopPropagation();
            save();
          }}
        />
      </label>
      {duplicate && <span role="alert">Choose a different group name.</span>}
      <button type="button" disabled={!name || !!duplicate} onClick={save}>
        Save group name
      </button>
    </>
  );
}

export function StudioDock({
  layout,
  onChange,
  charts,
  stage,
  stageActions,
  audienceSurface,
  initialCompactSurface = 'charts',
  panels,
  castHost,
  windowHost,
  onToolsHiddenChange,
  windowOptions,
  panelRequest,
  surfaceRequest,
  toolbar,
  chartsOnly = false,
  stageOnly = false,
  onStageFullscreen,
}: StudioDockProps) {
  const idPrefix = useId();
  const body = useRef<HTMLDivElement>(null);
  const chartsPane = useRef<HTMLDivElement>(null);
  const stagePane = useRef<HTMLDivElement>(null);
  const surfaceExpandButtons = useRef<Partial<Record<SurfaceId, HTMLButtonElement>>>({});
  const surfaceSwitchers = useRef<Partial<Record<SurfaceId, HTMLButtonElement>>>({});
  const surfaceFocus = useRef<SurfaceFocus>(undefined);
  const floatingTarget = useRef<HTMLDivElement>(null);
  const switchers = useRef(new Map<StudioPanelId, HTMLButtonElement>());
  const headers = useRef(new Map<Element, StudioPanelId>());
  const panelExpandButtons = useRef<Partial<Record<StudioPanelId, HTMLButtonElement>>>({});
  const panelFocus = useRef<StudioPanelId>(undefined);
  const resizeFocus = useRef<DockFocus>(undefined);
  const tabToFocus = useRef<StudioPanelId>(undefined);
  const windowButton = useRef<HTMLButtonElement>(null);
  const windowPicker = useRef<HTMLDivElement>(null);
  const [toolsHidden, setToolsHidden] = useState(false);
  const hiddenToolFocus = useRef<HTMLElement>(undefined);
  useLayoutEffect(() => {
    onToolsHiddenChange?.(toolsHidden);
    if (!toolsHidden && hiddenToolFocus.current) {
      const previous = hiddenToolFocus.current;
      hiddenToolFocus.current = undefined;
      if (document.activeElement === windowButton.current && previous.getClientRects().length)
        previous.focus({ preventScroll: true });
    }
  }, [toolsHidden, onToolsHiddenChange]);
  const windowShortcutOrigin = useRef<HTMLElement>(undefined);
  const windowSlot = useRef<HTMLDivElement>(null);
  const panelPlacementField = useRef<HTMLSelectElement>(null);
  const arrangementFocus = useRef<HTMLElement>(undefined);
  const [windowMount] = useState(() => {
    if (typeof document === 'undefined') return null;
    const mount = document.createElement('div');
    mount.className = 'studio-dock-window-mount';
    return mount;
  });
  const focusedPanelRequest = useRef<StudioDockProps['panelRequest']>(undefined);
  const focusedSurfaceRequest = useRef<StudioSurfaceRequest>(undefined);
  const castSlot = useRef<HTMLDivElement>(null);
  const [castMount] = useState(() => {
    if (typeof document === 'undefined') return null;
    const mount = document.createElement('div');
    mount.className = 'studio-dock-cast-slot';
    return mount;
  });
  const drag = useRef<Gesture | SurfaceMove | SurfaceResize | SurfaceFloatResize>(undefined);
  const captureTarget = useRef<HTMLElement>(undefined);
  const [dimensions, setDimensions] = useState<Bounds>(initialDockDimensions);
  const [draft, setDraft] = useState<{ id: StudioPanelId; panel: StudioPanelStateV1 }>();
  const [surfaceSizeDraft, setSurfaceSizeDraft] = useState<number>();
  const [surfaceFloatDraft, setSurfaceFloatDraft] = useState<{
    id: SurfaceId;
    rect: FloatingRect;
  }>();
  const [drop, setDrop] = useState<{
    placement?: StudioPanelPlacement;
    floating?: FloatingRect;
    tabTarget?: StudioPanelId;
    surfaceOnly?: boolean;
    swapTarget?: SurfaceId;
    floatTarget?: boolean;
  }>();
  const [arrangeSelection, setArrangeId] = useState<StudioPanelId>('cast');
  const [compactPanel, setCompactPanel] = useState<StudioPanelId>();
  const [compactSurface, setCompactSurface] = useState(initialCompactSurface);
  const [maximized, setMaximized] = useState<StudioPanelId>();
  const maximizedPanel = useRef<StudioPanelId>(undefined);
  const [maximizedSurface, setMaximizedSurface] = useState<{
    id: SurfaceId;
    returnFocus: SurfaceFocus;
  }>();
  const [raised, setRaised] = useState<StudioPanelId | SurfaceId>();
  const [windowOpen, setWindowOpen] = useState(false);

  const dismissWindow = useCallback((focus: 'window' | 'origin' | 'none' = 'window') => {
    const origin = windowShortcutOrigin.current;
    windowShortcutOrigin.current = undefined;
    setWindowOpen(false);
    if (focus === 'none') return;
    if (focus === 'origin' && origin?.isConnected && !origin.closest('[inert]')) {
      origin.focus({ preventScroll: true });
      if (origin.ownerDocument.activeElement === origin) return;
    }
    windowButton.current?.focus({ preventScroll: true });
  }, []);

  const cancelDrag = useCallback(() => {
    const active = drag.current;
    const target = captureTarget.current;
    drag.current = undefined;
    captureTarget.current = undefined;
    if (active && target?.hasPointerCapture?.(active.pointerId))
      target.releasePointerCapture(active.pointerId);
    setDraft(undefined);
    setSurfaceSizeDraft(undefined);
    setSurfaceFloatDraft(undefined);
    setDrop(undefined);
  }, []);

  useEffect(() => {
    if (!windowOpen) return;
    const dismissOutside = (event: globalThis.PointerEvent) => {
      if (event.target instanceof Node && !windowPicker.current?.contains(event.target))
        dismissWindow('none');
    };
    document.addEventListener('pointerdown', dismissOutside, true);
    return () => document.removeEventListener('pointerdown', dismissOutside, true);
  }, [dismissWindow, windowOpen]);

  useLayoutEffect(() => {
    maximizedPanel.current = maximized;
  }, [maximized]);

  useLayoutEffect(() => {
    const element = body.current;
    if (!element) return;
    const doc = element.ownerDocument;
    let previous = initialDockDimensions;
    const dockFocus = (target: EventTarget | null): DockFocus | undefined => {
      if (!(target instanceof HTMLElement)) return undefined;
      if (windowPicker.current?.contains(target)) return { element: target, id: 'window' };
      if (stagePane.current?.contains(target) || surfaceSwitchers.current.stage === target)
        return { element: target, id: 'stage' };
      if (chartsPane.current?.contains(target) || surfaceSwitchers.current.charts === target)
        return { element: target, id: 'charts' };
      if (castMount?.contains(target))
        return { element: target, id: 'cast', castParent: castMount.parentElement };
      const id = panelIds.find((panel) =>
        doc.getElementById(`${idPrefix}-${panel}`)?.contains(target),
      );
      return id ? { element: target, id } : undefined;
    };
    let lastFocus = dockFocus(doc.activeElement);
    const rememberFocus = (event: FocusEvent) => {
      lastFocus = dockFocus(event.target);
    };
    const rememberPointerFocus = ({ target }: globalThis.PointerEvent) => {
      const active = doc.activeElement;
      lastFocus =
        target instanceof Node && active?.contains(target) ? dockFocus(active) : undefined;
    };
    const measure = () => {
      const { width, height } = element.getBoundingClientRect();
      if (width <= 0 || height <= 0 || (previous.width === width && previous.height === height))
        return;
      const next = { width, height };
      const compact = isCompactDock(next);
      const narrow = width < narrowDockWidth;
      const changedCompact = compact !== isCompactDock(previous);
      const changedNarrow = narrow !== previous.width < narrowDockWidth;
      const active = doc.activeElement;
      // Cast can move out of the removed sidebar before the dock observes the new size.
      const movedCast =
        active === doc.body &&
        lastFocus?.castParent &&
        lastFocus.castParent !== castMount?.parentElement;
      const changedLayout = changedCompact || changedNarrow || movedCast;
      // A focused control can lose focus before ResizeObserver runs.
      const focused =
        changedLayout &&
        active === doc.body &&
        lastFocus &&
        (movedCast || !lastFocus.element.getClientRects().length)
          ? lastFocus
          : dockFocus(active);
      if ((compact && changedCompact) || (narrow && changedNarrow)) {
        const focusedId = focused?.id;
        if (focusedId === 'stage' || focusedId === 'charts') {
          setCompactPanel(undefined);
          setCompactSurface(focusedId);
        } else if (focusedId && isUtilityPanel(focusedId)) {
          setCompactPanel(focusedId);
        } else if (compact && changedCompact && maximizedPanel.current) {
          setCompactPanel(maximizedPanel.current);
        }
      }
      if (changedLayout || (focused && isUtilityPanel(focused.id))) {
        resizeFocus.current = focused;
      }
      // The gesture captured positions and resize limits from the previous workspace bounds.
      if (drag.current) cancelDrag();
      previous = next;
      setDimensions(next);
    };
    doc.addEventListener('focusin', rememberFocus, true);
    doc.addEventListener('pointerdown', rememberPointerFocus, true);
    measure();
    const observer =
      typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    if (observer) observer.observe(element);
    else window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      doc.removeEventListener('focusin', rememberFocus, true);
      doc.removeEventListener('pointerdown', rememberPointerFocus, true);
    };
  }, [cancelDrag, castMount, idPrefix]);

  const desk = charts !== undefined;
  const fullCharts = desk && chartsOnly && !stageOnly;
  const surfaceOnly = stageOnly || fullCharts;
  const audience =
    desk && (!surfaceOnly || audienceSurface === (fullCharts ? 'charts' : 'stage'))
      ? audienceSurface
      : undefined;
  const savedChartsOpen = layout.chartsOpen;
  const savedStageOpen = !desk || layout.stageOpen;
  const chartsOpen = savedChartsOpen || audience === 'charts';
  const stageOpen = savedStageOpen || audience === 'stage';
  const availablePanels = panelIds.filter(
    (id) => basePanelIds.some((base) => id === base) || panels[id] !== undefined,
  );
  const panelAvailable = (id: StudioPanelId) => availablePanels.some((panel) => panel === id);
  const groups = layout.tabGroups ?? [];
  const groupOf = (id: StudioPanelId) => groups.find((group) => group.panels.includes(id));
  const showPanel = (id: StudioPanelId) =>
    layout.panels[id].open && !(toolsHidden && toolPanels.has(id)) && !groupOf(id)?.closed;
  const openMembers = (group: StudioPanelTabGroup) =>
    group.panels.filter((id) => panelAvailable(id) && showPanel(id));
  const activeTab = (group: StudioPanelTabGroup) => {
    const members = openMembers(group);
    return members.includes(group.active) ? group.active : members[0];
  };
  const panelOrder = layout.order ?? panelIds;
  const slotOf = (id: StudioPanelId) => {
    const group = groupOf(id);
    return group ? panelOrder.find((member) => group.panels.includes(member))! : id;
  };
  const activeAt = (id: StudioPanelId) => {
    const group = groupOf(id);
    return group ? activeTab(group) : showPanel(id) ? id : undefined;
  };
  const panelStatesWithGeometry = (id: StudioPanelId, panel: StudioPanelStateV1) => {
    const states = { ...layout.panels, [id]: panel };
    for (const member of groupOf(id)?.panels ?? [])
      if (member !== id) states[member] = panelWithGeometry(states[member], panel);
    return states;
  };
  const narrow = dimensions.width < narrowDockWidth;
  const compact = isCompactDock(dimensions);
  const overlayId = compact ? compactPanel : maximized;
  const overlay =
    !audience && !surfaceOnly && overlayId && panelAvailable(overlayId) && showPanel(overlayId)
      ? overlayId
      : undefined;
  const maximizedOverlay = overlay === maximized ? overlay : undefined;
  const surfaceOverlay =
    !audience && desk && !surfaceOnly && (maximizedSurface?.id === 'stage' ? stageOpen : chartsOpen)
      ? maximizedSurface?.id
      : undefined;
  const view = draft ? panelStatesWithGeometry(draft.id, draft.panel) : layout.panels;
  const regular = !surfaceOnly && !compact && !overlay && !surfaceOverlay;
  const windowVisible = desk && !surfaceOnly;
  const showSwitcher = !desk || compact || !!overlay || !windowHost || toolbar != null;
  const castSidebarHost = (cast: StudioPanelStateV1) =>
    desk && cast.open && cast.placement === 'left' && !groupOf('cast') ? castHost : null;
  const inlineHost = regular ? castSidebarHost(view.cast) : null;

  const toggleTools = useCallback(() => {
    const focused = document.activeElement;
    if (
      !toolsHidden &&
      focused instanceof HTMLElement &&
      !windowPicker.current?.contains(focused)
    ) {
      const panel = focused.closest('.studio-dock-panel');
      if (panel && [...toolPanels].some((id) => panel.id === `${idPrefix}-${id}`)) {
        hiddenToolFocus.current = focused;
        windowButton.current?.focus({ preventScroll: true });
      }
    }
    setToolsHidden((previous) => !previous);
  }, [idPrefix, toolsHidden]);

  useEffect(() => {
    if (!windowVisible) return;
    const doc = windowMount?.ownerDocument;
    if (!doc) return;
    const windowShortcut = (event: globalThis.KeyboardEvent) => {
      const hidePanels = event.key === 'F4' && !event.altKey;
      const windowKey = event.altKey && (event.code === 'KeyW' || event.key.toLowerCase() === 'w');
      if (
        !(hidePanels || windowKey) ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.isComposing ||
        event.defaultPrevented
      )
        return;
      const focused = doc.activeElement;
      if (
        focused?.closest('input, select, [role="dialog"]') ||
        (focused?.closest('textarea') &&
          !(hidePanels && focused.matches('[data-message-command]'))) ||
        (focused instanceof HTMLElement && focused.isContentEditable) ||
        doc.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')
      )
        return;
      const trigger = windowButton.current;
      if (!trigger?.getClientRects().length || trigger.closest('[inert]')) return;
      event.preventDefault();
      if (event.repeat) return;
      if (hidePanels) {
        if (windowOpen) dismissWindow();
        toggleTools();
      } else if (windowOpen) {
        dismissWindow('origin');
      } else {
        windowShortcutOrigin.current =
          focused instanceof HTMLElement && !windowPicker.current?.contains(focused)
            ? focused
            : undefined;
        trigger.focus({ preventScroll: true });
        setWindowOpen(true);
      }
    };
    doc.addEventListener('keydown', windowShortcut);
    return () => doc.removeEventListener('keydown', windowShortcut);
  }, [dismissWindow, toggleTools, windowMount, windowOpen, windowVisible]);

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

  useLayoutEffect(() => {
    if (!windowMount) return;
    if (!windowVisible) {
      windowMount.remove();
      return;
    }
    const target = windowHost ?? windowSlot.current;
    if (!target || windowMount.parentElement === target) return;
    const focused = document.activeElement;
    target.appendChild(windowMount);
    if (focused instanceof HTMLElement && windowMount.contains(focused))
      focused.focus({ preventScroll: true });
  }, [windowHost, windowMount, windowVisible]);

  useLayoutEffect(() => () => windowMount?.remove(), [windowMount]);

  useLayoutEffect(() => {
    const focus = resizeFocus.current;
    resizeFocus.current = undefined;
    const active = document.activeElement;
    if (!focus || (active !== document.body && active !== focus.element)) return;
    if (focus.element.getClientRects().length && !focus.element.closest('[inert]')) {
      if (active !== focus.element) focus.element.focus({ preventScroll: true });
      if (document.activeElement === focus.element) {
        if (isUtilityPanel(focus.id)) {
          focus.element.scrollIntoView({
            block: 'nearest',
            inline: 'nearest',
            behavior: 'instant',
          });
        }
        return;
      }
    }
    if (focus.id === 'window') {
      const button = windowButton.current;
      if (button?.getAttribute('aria-expanded') === 'true') button.focus({ preventScroll: true });
      return;
    }
    const fallback =
      focus.id === 'charts' || focus.id === 'stage'
        ? (surfaceSwitchers.current[focus.id] ?? surfaceExpandButtons.current[focus.id])
        : document.getElementById(`${idPrefix}-${focus.id}`);
    if (fallback?.getClientRects().length && !fallback.closest('[inert]')) {
      fallback.focus({ preventScroll: true });
      if (document.activeElement === fallback) return;
    }
    windowButton.current?.focus({ preventScroll: true });
  }, [dimensions, idPrefix]);

  useLayoutEffect(() => {
    const id = tabToFocus.current;
    if (!id) return;
    tabToFocus.current = undefined;
    document.getElementById(`${idPrefix}-tab-${id}`)?.focus();
  });

  useLayoutEffect(() => {
    const previous = arrangementFocus.current;
    arrangementFocus.current = undefined;
    if (!previous || previous.isConnected) return;
    const doc = previous.ownerDocument;
    if (doc.activeElement === doc.body) panelPlacementField.current?.focus({ preventScroll: true });
  }, [layout]);

  useLayoutEffect(() => {
    const target = surfaceFocus.current;
    if (!target) return;
    surfaceFocus.current = undefined;
    const button =
      target === 'window' ? windowButton.current : surfaceExpandButtons.current[target];
    (button ?? windowButton.current)?.focus({ preventScroll: true });
  });

  useLayoutEffect(() => {
    const id = panelFocus.current;
    if (!id) return;
    panelFocus.current = undefined;
    const button = panelExpandButtons.current[id];
    if (button && !button.closest('[hidden]')) button.focus({ preventScroll: true });
    else (windowButton.current ?? switchers.current.get(id))?.focus({ preventScroll: true });
  });

  const requestedPanelOpen = !!(panelRequest && layout.panels[panelRequest.id].open);
  const requestedGroup = panelRequest && groupOf(panelRequest.id);
  const requestedTab = requestedGroup && activeTab(requestedGroup);
  useLayoutEffect(() => {
    if (
      !panelRequest ||
      panelRequest === focusedPanelRequest.current ||
      surfaceOnly ||
      (audience && compact) ||
      !requestedPanelOpen
    )
      return;
    const { id } = panelRequest;
    if (toolsHidden && toolPanels.has(id)) {
      setToolsHidden(false);
      return;
    }
    const panel = document.getElementById(`${idPrefix}-${id}`);
    if (!panel) return;
    if (surfaceOverlay) {
      setMaximizedSurface(undefined);
      return;
    }
    if (requestedGroup && (requestedTab !== id || requestedGroup.folded)) {
      onChange({
        ...layout,
        tabGroups: layout.tabGroups?.map((group) =>
          group === requestedGroup
            ? { ...group, active: id, folded: undefined, closed: undefined }
            : group,
        ),
      });
      return;
    }
    if (compact && compactPanel !== id) {
      setCompactPanel(id);
      if (maximized && maximized !== id) setMaximized(undefined);
      return;
    }
    if (!compact && overlay && overlay !== id) {
      setMaximized(undefined);
      return;
    }
    if (panel.hidden) return;
    focusedPanelRequest.current = panelRequest;
    const editor = panel.querySelector<HTMLElement>(
      `[data-studio-request-focus="${panelRequest.focus ?? ''}"]:not([disabled])`,
    );
    if (editor && !editor.closest('[hidden], [inert], details:not([open])')) editor.focus();
    else if (!panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
  }, [
    audience,
    compact,
    compactPanel,
    idPrefix,
    layout,
    maximized,
    onChange,
    overlay,
    panelRequest,
    requestedGroup,
    requestedPanelOpen,
    requestedTab,
    toolsHidden,
    surfaceOverlay,
    surfaceOnly,
  ]);

  const isVisible = (id: StudioPanelId) =>
    !surfaceOnly &&
    !surfaceOverlay &&
    view[id].open &&
    (compact || overlay ? overlay === id : activeAt(id) === id);
  const isPanelFolded = (id: StudioPanelId) => groupOf(id)?.folded && maximizedOverlay !== id;
  const isPanelOpen = (id: StudioPanelId) => isVisible(id) && !isPanelFolded(id);
  const openSlots = panelOrder.filter(
    (id) => slotOf(id) === id && !!activeAt(id) && (groupOf(id) || panelAvailable(id)),
  );
  const slotsAt = (placement: StudioPanelPlacement, states = layout.panels) => {
    const inlineCast = placement === 'left' && castSidebarHost(states.cast);
    return openSlots.filter(
      (id) => states[id].placement === placement && !(id === 'cast' && inlineCast),
    );
  };
  const inDock = (placement: StudioPanelPlacement) => (regular ? slotsAt(placement, view) : []);
  const left = inDock('left');
  const right = inDock('right');
  const top = inDock('top');
  const bottom = inDock('bottom');
  const sideSiblings = (id: StudioPanelId) => {
    const placement = view[id].placement;
    if (!sideDock(placement)) return;
    const siblings = placement === 'left' ? left : right;
    if (siblings.length > 1 && siblings.includes(slotOf(id))) return siblings;
  };
  const canvasRow = top.length + 1;
  const canvasColumn = left.length + 1;
  const deskColumns = desk && regular;
  const movableSurfaces = desk && !narrow && !surfaceOnly && !overlay && !surfaceOverlay;
  const canMaximizeSurfaces = desk && !audience && !surfaceOnly && !narrow;
  const canFloatSurfaces = movableSurfaces && dimensions.height >= minFloat.height && !audience;
  const floatingSurfaces = canFloatSurfaces ? layout.floatingSurfaces : undefined;
  const floatingRect = (id: SurfaceId) => {
    const saved = floatingSurfaces?.[id];
    if (!saved) return undefined;
    return fitFloating(surfaceFloatDraft?.id === id ? surfaceFloatDraft.rect : saved, dimensions);
  };
  const chartsFloat = chartsOpen ? floatingRect('charts') : undefined;
  const stageFloat = stageOpen ? floatingRect('stage') : undefined;
  const hasSurfaceFloat = !!(chartsFloat || stageFloat);
  const savedFrontIsVisible =
    (layout.floatingSurfaceFront === 'charts' && !!chartsFloat) ||
    (layout.floatingSurfaceFront === 'stage' && !!stageFloat);
  const raisedPanel = panelIds.find((id) => id === raised);
  const transientFront =
    raised === 'charts'
      ? !!chartsFloat
      : raised === 'stage'
        ? !!stageFloat
        : raisedPanel &&
          regular &&
          view[raisedPanel].placement === 'floating' &&
          openSlots.includes(raisedPanel);
  const floatingFront = transientFront ? raised : layout.floatingSurfaceFront;
  // Keep the focused panel above its peers and below the audience surface.
  const floatingOrder = panelOrder.filter((id) => id !== floatingFront);
  const canStackSurfaces = dimensions.height >= 2 * minSplitSurface.height;
  const availableSurfacePlacements: readonly SurfacePlacement[] = canStackSurfaces
    ? surfacePlacements
    : sidePlacements;
  const surfaceLayout = layout.surfaceLayout ?? defaultSurfaceLayout;
  const { stagePlacement: savedStagePlacement, stageSize } = surfaceLayout;
  const stagePlacement =
    canStackSurfaces || !stackDock(savedStagePlacement)
      ? savedStagePlacement
      : savedStagePlacement === 'top'
        ? 'left'
        : 'right';
  const split =
    movableSurfaces &&
    !hasSurfaceFloat &&
    chartsOpen &&
    stageOpen &&
    (compact || !!layout.surfaceLayout);
  const verticalSplit = split && stackDock(stagePlacement);
  const horizontalSplit = split && !verticalSplit;
  const stageFirst = stagePlacement === 'left' || stagePlacement === 'top';
  const primaryTrack = 'minmax(0, 1fr)';
  const splitMinimum = verticalSplit ? minSplitSurface.height : minSplitSurface.width;
  const visibleStageSize = surfaceSizeDraft ?? stageSize;
  const stageTrack = `minmax(${splitMinimum}px, ${visibleStageSize}fr)`;
  const chartsTrack = `minmax(${splitMinimum}px, ${100 - visibleStageSize}fr)`;
  const splitTracks = stageFirst ? [stageTrack, chartsTrack] : [chartsTrack, stageTrack];
  const preview = deskColumns && chartsOpen && stageOpen && !split && !hasSurfaceFloat;
  const inspectorSlot = activeAt('inspector') ? slotOf('inspector') : undefined;
  const inspectorColumn = inspectorSlot === undefined ? -1 : right.indexOf(inspectorSlot);
  const previewWidth =
    preview && inspectorColumn < 0 ? clamp(Math.round(dimensions.width / 3), 224, 340) : 0;
  const previewHeight = clamp(Math.round(dimensions.height * 0.48), 220, dimensions.height - 112);
  const surfaceColumns = horizontalSplit
    ? splitTracks
    : [primaryTrack, ...(previewWidth ? [`${previewWidth}px`] : [])];
  const surfaceRows = verticalSplit ? splitTracks : [primaryTrack];
  const chartsColumn = canvasColumn + Number(horizontalSplit && stageFirst);
  const chartsRow = canvasRow + Number(verticalSplit && stageFirst);
  const stageColumn = preview
    ? canvasColumn + Math.max(0, inspectorColumn) + 1
    : canvasColumn + Number(horizontalSplit && !stageFirst);
  const stageRow = canvasRow + Number(verticalSplit && !stageFirst);
  const stacks = [...top, ...bottom];
  const minCanvasWidth = horizontalSplit
    ? Math.min(
        2 * minStage.width,
        Math.max(
          2 * minSplitSurface.width,
          dimensions.width - minSide * (left.length + right.length),
        ),
      )
    : minStage.width;
  const minCanvasHeight = verticalSplit
    ? Math.min(
        2 * minStage.height,
        Math.max(2 * minSplitSurface.height, dimensions.height - minStack * stacks.length),
      )
    : minStage.height;
  const sideBudget = Math.max(0, dimensions.width - minCanvasWidth - previewWidth);
  const foldedStacks = stacks.filter((id) => groupOf(id)?.folded);
  const availableStackHeight = Math.max(0, dimensions.height - minCanvasHeight);
  const foldedHeight = Math.min(
    foldedStack,
    Math.floor(availableStackHeight / Math.max(1, foldedStacks.length)),
  );
  const stackBudget = availableStackHeight - foldedHeight * foldedStacks.length;
  const widths = new Map(sizesWithin([...left, ...right], view, sideBudget, minSide));
  const heights = new Map(
    sizesWithin(
      stacks.filter((id) => !foldedStacks.includes(id)),
      view,
      stackBudget,
      minStack,
    ),
  );
  for (const id of foldedStacks) heights.set(id, foldedHeight);
  const fitPanel = (id: StudioPanelId, rect: FloatingRect) => {
    // Keep the first Score accessible on short displays. Once moved or resized,
    // the second window follows its saved bounds like any floating panel.
    if (id !== 'score2' || groupOf(id) || !sameFloatingRect(rect, secondScoreRect))
      return fitFloating(rect, dimensions);
    const stackHeight = (ids: StudioPanelId[]) =>
      ids.reduce((sum, member) => sum + heights.get(member)!, 0);
    const offset = stackHeight(top);
    const height = dimensions.height - offset - stackHeight(bottom);
    const fitted = fitFloating(rect, { width: dimensions.width, height });
    return { ...fitted, y: fitted.y + offset };
  };
  const bodyStyle = {
    '--dock-raised-surface': floatingPanelZ + panelIds.length,
    gridTemplateColumns: [
      ...left.map((id) => `${widths.get(id)}px`),
      ...surfaceColumns,
      ...right.map((id) => `${widths.get(id)}px`),
    ].join(' '),
    gridTemplateRows: [
      ...top.map((id) => `${heights.get(id)}px`),
      ...surfaceRows,
      ...bottom.map((id) => `${heights.get(id)}px`),
    ].join(' '),
  };

  const floatSurface = (id: SurfaceId, rect?: FloatingRect) => {
    if (!canFloatSurfaces) return;
    setRaised(id);
    const saved = layout.floatingSurfaces?.[id];
    const open = id === 'stage' ? stageOpen : chartsOpen;
    if (open && saved && (!rect || sameFloatingRect(rect, fitFloating(saved, dimensions)))) return;
    onChange({
      ...layout,
      chartsOpen: savedChartsOpen || id === 'charts',
      stageOpen: savedStageOpen || id === 'stage',
      floatingSurfaces: {
        ...layout.floatingSurfaces,
        [id]: rect ?? saved ?? defaultFloatingSurface(id, dimensions),
      },
    });
  };

  const arrangeSurface = (id: SurfaceId, placement: SurfacePlacement) => {
    const stagePlacement = id === 'stage' ? placement : oppositePlacement[placement];
    if (split && layout.surfaceLayout?.stagePlacement === stagePlacement) return;
    const remaining = { ...layout.floatingSurfaces };
    delete remaining[id];
    onChange(
      withFloatingSurfaceFront({
        ...layout,
        chartsOpen: audience ? savedChartsOpen : true,
        stageOpen: audience ? savedStageOpen : true,
        ...(layout.floatingSurfaces?.[id]
          ? { floatingSurfaces: remaining.stage || remaining.charts ? remaining : undefined }
          : {}),
        surfaceLayout: { stagePlacement, stageSize },
      }),
    );
  };

  const bringSurfaceToFront = (id: SurfaceId) => {
    setRaised(undefined);
    if (layout.floatingSurfaceFront !== id) onChange({ ...layout, floatingSurfaceFront: id });
  };

  const resizeSurfaces = (size: number) => {
    if (size === stageSize && split) return;
    onChange({
      ...layout,
      chartsOpen: audience ? savedChartsOpen : true,
      stageOpen: audience ? savedStageOpen : true,
      surfaceLayout: { stagePlacement: savedStagePlacement, stageSize: size },
    });
  };

  const update = (id: StudioPanelId, panel: StudioPanelStateV1) => {
    if (!samePanel(layout.panels[id], panel))
      onChange({ ...layout, panels: panelStatesWithGeometry(id, panel) });
  };

  const placePanel = (
    id: StudioPanelId,
    placement: StudioPanelPlacement,
    floating?: FloatingRect,
  ) => {
    const source = layout.panels[id];
    if (maximized === id) setMaximized(undefined);
    if (placement === 'floating') setRaised(id);
    const panel = { ...source, placement, floating: floating ?? source.floating };
    const group = groupOf(id);
    if (group) {
      const tabGroups = removeFromTabGroup(groups, id);
      onChange({
        ...layout,
        order: orderKeepingTabSlot(panelOrder, group, id),
        tabGroups: tabGroups.length ? tabGroups : undefined,
        panels: { ...layout.panels, [id]: panel },
      });
    } else update(id, panel);
  };

  const placeGroup = (
    id: StudioPanelId,
    placement: StudioPanelPlacement,
    floating?: FloatingRect,
  ) => {
    const active = activeAt(id) ?? id;
    if (maximized === active) setMaximized(undefined);
    if (placement === 'floating') setRaised(slotOf(id));
    const source = layout.panels[id];
    update(id, { ...source, placement, floating: floating ?? source.floating });
  };

  const toggleGroup = (group: StudioPanelTabGroup) => {
    const current = activeTab(group);
    if (current) {
      if (compactPanel && group.panels.includes(compactPanel)) setCompactPanel(undefined);
      if (maximized && group.panels.includes(maximized)) setMaximized(undefined);
      onChange({
        ...layout,
        tabGroups: groups.map((item) => (item === group ? { ...item, closed: true } : item)),
      });
      return;
    }
    const available = group.panels.filter(panelAvailable);
    const id = available.includes(group.active) ? group.active : available[0];
    if (!id) return;
    if (group.panels.some((member) => toolPanels.has(member))) setToolsHidden(false);
    setMaximizedSurface(undefined);
    if (maximized) setMaximized(undefined);
    setRaised(slotOf(id));
    const panels = { ...layout.panels };
    // Closing a whole group preserves which tabs were independently closed.
    if (!available.some((member) => panels[member].open)) {
      for (const member of available) panels[member] = { ...panels[member], open: true };
    }
    const active = panels[id].open ? id : available.find((member) => panels[member].open)!;
    tabToFocus.current = active;
    if (compact) setCompactPanel(active);
    onChange({
      ...layout,
      panels,
      tabGroups: groups.map((item) =>
        item === group ? { ...item, active, closed: undefined } : item,
      ),
    });
  };

  const toggleFold = (group: StudioPanelTabGroup) => {
    onChange({
      ...layout,
      tabGroups: groups.map((item) =>
        item === group ? { ...group, folded: group.folded ? undefined : true } : item,
      ),
    });
  };

  const revealTab = (
    id: StudioPanelId,
    { focus = false, unfold = false }: { focus?: boolean; unfold?: boolean } = {},
  ) => {
    const group = groupOf(id);
    if (!group) return;
    if (compact) setCompactPanel(id);
    if (maximized && overlay) setMaximized(id);
    const folded = unfold ? undefined : group.folded;
    if (!group.closed && layout.panels[id].open && group.active === id && group.folded === folded) {
      if (focus) document.getElementById(`${idPrefix}-tab-${id}`)?.focus();
      return;
    }
    if (focus) tabToFocus.current = id;
    setRaised(slotOf(id));
    onChange({
      ...layout,
      tabGroups: groups.map((item) =>
        item === group ? { ...item, active: id, folded, closed: undefined } : item,
      ),
      panels: { ...layout.panels, [id]: { ...layout.panels[id], open: true } },
    });
  };

  const groupWith = (id: StudioPanelId, target: StudioPanelId) => {
    const sourceGroup = groupOf(id);
    const targetGroup = groupOf(target);
    if (
      id === target ||
      (sourceGroup && sourceGroup === targetGroup) ||
      !layout.panels[target].open
    )
      return;
    const otherGroups = removeFromTabGroup(groups, id).filter((group) => group !== targetGroup);
    const members = [...(targetGroup?.panels ?? [target]), id];
    const targetSlot = slotOf(target);
    const order = orderKeepingTabSlot(panelOrder, sourceGroup, id).filter(
      (member) => member !== id,
    );
    order.splice(order.indexOf(targetSlot) + 1, 0, id);
    if (compact) setCompactPanel(id);
    if (maximized) setMaximized(undefined);
    setRaised(targetSlot);
    onChange({
      ...layout,
      order,
      tabGroups: [...otherGroups, { panels: members, active: id, name: targetGroup?.name }],
      panels: {
        ...layout.panels,
        [id]: panelWithGeometry({ ...layout.panels[id], open: true }, layout.panels[target]),
      },
    });
  };

  const separate = (id: StudioPanelId) => {
    const { placement, floating } = layout.panels[id];
    const origin = fitFloating(floating, dimensions);
    placePanel(
      id,
      placement,
      placement === 'floating' ? adjustFloating(origin, dimensions, 32, 32, false) : undefined,
    );
  };

  const rememberArrangementFocus = (control: HTMLElement) => {
    if (control.ownerDocument.activeElement === control) arrangementFocus.current = control;
  };

  const arrangeId = panelAvailable(arrangeSelection) ? arrangeSelection : 'cast';
  const arrangedPanel = layout.panels[arrangeId];
  const arrangedGroup = groupOf(arrangeId);
  const tabTargets = availablePanels.filter(
    (id) => id !== arrangeId && showPanel(id) && (!arrangedGroup || groupOf(id) !== arrangedGroup),
  );
  const arrangedSlot = slotOf(arrangeId);
  const arrangedSiblings = slotsAt(arrangedPanel.placement);
  const arrangedIndex = arrangedSiblings.indexOf(arrangedSlot);
  const arrangeAcross = sideDock(arrangedPanel.placement);
  const arrangeAlongDock = arrangeAcross || stackDock(arrangedPanel.placement);
  const arrangedName = arrangeAcross && arrangedGroup ? 'group' : 'panel';
  const moveEarlierLabel = `Move ${arrangedName} ${arrangeAcross ? 'left' : 'up'}`;
  const moveLaterLabel = `Move ${arrangedName} ${arrangeAcross ? 'right' : 'down'}`;
  const MoveEarlierIcon = arrangeAcross ? ArrowLeft : ArrowUp;
  const MoveLaterIcon = arrangeAcross ? ArrowRight : ArrowDown;
  const positionSlot = (
    slot: StudioPanelId,
    target: StudioPanelId,
    after: boolean,
    takeForeground = false,
  ) => {
    const moved = panelOrder.filter((id) => slotOf(id) === slot);
    const order = panelOrder.filter((id) => !moved.includes(id));
    order.splice(order.indexOf(target) + Number(after), 0, ...moved);
    setRaised(undefined);
    const next = { ...layout, order };
    onChange(takeForeground ? withFloatingSurfaceFront(next, null) : next);
  };
  const moveSlot = (slot: StudioPanelId, siblings: readonly StudioPanelId[], delta: -1 | 1) => {
    const index = siblings.indexOf(slot);
    const other = siblings[index + delta];
    if (index >= 0 && other) positionSlot(slot, other, delta > 0);
  };

  const layerArranged = (target: StudioPanelId | undefined, front: boolean) => {
    if (!target) return;
    if (target !== arrangedSlot) positionSlot(arrangedSlot, target, front, front);
    else if (front && savedFrontIsVisible) {
      setRaised(undefined);
      onChange(withFloatingSurfaceFront(layout, null));
    }
  };

  const focusWindow = useCallback(
    (id: StudioPanelId) => {
      const target = desk ? windowButton.current : switchers.current.get(id);
      target?.focus({ preventScroll: true });
    },
    [desk],
  );

  const showWorkspace = useCallback(
    (surface?: SurfaceId) => {
      setMaximizedSurface(undefined);
      setMaximized(undefined);
      if (compact) {
        if (surface) setCompactSurface(surface);
        setCompactPanel(undefined);
      }
      // The narrow surface switcher stays visible after closing the overlay.
      const keepSwitcherFocus =
        narrow && surface && surfaceSwitchers.current[surface] === document.activeElement;
      if (overlay && !keepSwitcherFocus) focusWindow(overlay);
    },
    [compact, focusWindow, narrow, overlay],
  );

  const close = (id: StudioPanelId) => {
    const group = groupOf(id);
    const next = group && openMembers(group).find((member) => member !== id);
    if (compactPanel === id) setCompactPanel(next);
    if (maximized === id) setMaximized(next);
    onChange({
      ...layout,
      ...(next && group?.active === id
        ? { tabGroups: groups.map((item) => (item === group ? { ...item, active: next } : item)) }
        : {}),
      panels: { ...layout.panels, [id]: { ...layout.panels[id], open: false } },
    });
    if (next && document.activeElement?.closest('.studio-dock-panel')) tabToFocus.current = next;
    else focusWindow(id);
  };

  const toggle = (id: StudioPanelId) => {
    const panel = layout.panels[id];
    if (surfaceOverlay) setMaximizedSurface(undefined);
    const hiddenTool = toolsHidden && toolPanels.has(id);
    if (hiddenTool) setToolsHidden(false);
    if (groupOf(id) && !isPanelOpen(id)) {
      revealTab(id, { unfold: true });
      return;
    }
    // New Score Window should let authors see both timelines even from a maximized Score.
    const newScore = id === 'score2' && !panel.open;
    if (compact || (overlay && !newScore)) {
      if (overlay === id) {
        if (compact) showWorkspace();
        else close(id);
      } else {
        if (compact) setCompactPanel(id);
        if (maximized) setMaximized(id);
        if (!panel.open) update(id, { ...panel, open: true });
      }
    } else if (panel.open && !surfaceOverlay && !hiddenTool) close(id);
    else {
      if (newScore) setMaximized(undefined);
      setRaised(id);
      update(id, { ...panel, open: true });
    }
  };

  const resizeLimits = (id: StudioPanelId, placement: StudioPanelPlacement) => {
    const slot = slotOf(id);
    const vertical = stackDock(placement);
    const sizes = vertical
      ? new Map([...heights].filter(([member]) => !foldedStacks.includes(member)))
      : widths;
    const available = vertical ? stackBudget : sideBudget;
    const count = sizes.size + Number(!sizes.has(slot));
    const minimum = Math.min(vertical ? minStack : minSide, Math.floor(available / count));
    const spare = available - minimum * count;
    const others = [...sizes.keys()].reduce(
      (total, other) =>
        total + (other === slot ? 0 : clamp(view[other].size, minimum, available) - minimum),
      0,
    );
    const extra = available - minimum;
    const max = extra + others > spare ? minimum + (extra * spare) / (extra + others) : available;
    return {
      min: minimum,
      max: Math.floor(max),
      size: sizes.get(slot) ?? view[id].size,
      available,
      minimum,
      others,
      spare,
    };
  };

  const capturePointer = (event: PointerEvent<HTMLElement>, focus = event.currentTarget) => {
    event.preventDefault();
    focus.focus({ preventScroll: true });
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
      captureTarget.current = event.currentTarget;
      return true;
    } catch {
      return false;
    }
  };

  const start = (
    event: PointerEvent<HTMLElement>,
    id: StudioPanelId,
    kind: GestureKind,
    focus = event.currentTarget,
    group?: StudioPanelTabGroup,
  ) => {
    if (
      event.button !== 0 ||
      event.isPrimary === false ||
      drag.current ||
      !(kind === 'panel-move' ? isVisible(id) : regular) ||
      !capturePointer(event, focus)
    )
      return;
    const source = layout.panels[id];
    const origin = { ...source, floating: fitPanel(id, source.floating) };
    if (kind === 'dock-size') origin.size = resizeLimits(id, origin.placement).size;
    const bounds =
      kind === 'panel-move' && source.placement === 'floating'
        ? body.current?.getBoundingClientRect()
        : undefined;
    drag.current = {
      id,
      pointerId: event.pointerId,
      kind,
      group,
      source,
      origin,
      startingZone: bounds && dropPlacement(bounds, event.clientX, event.clientY),
      startX: event.clientX,
      startY: event.clientY,
    };
    if (source.placement === 'floating') setRaised(slotOf(id));
  };

  const startPanelHeader = (event: PointerEvent<HTMLElement>, id: StudioPanelId) => {
    const target = event.target instanceof Element ? event.target : undefined;
    if (target?.closest(headerControls)) return;
    const grip = event.currentTarget.querySelector<HTMLButtonElement>('.studio-dock-drag');
    if (grip) start(event, id, 'panel-move', grip, groupOf(id));
  };

  const startSurface = (event: PointerEvent<HTMLElement>, id: SurfaceId) => {
    const target = event.target instanceof Element ? event.target : undefined;
    const control = target?.closest(headerControls);
    const grip = event.currentTarget.querySelector<HTMLButtonElement>('.studio-dock-drag');
    if (
      event.button !== 0 ||
      event.isPrimary === false ||
      drag.current ||
      !movableSurfaces ||
      (control && control !== grip) ||
      !grip ||
      !capturePointer(event, grip)
    )
      return;
    const origin = floatingRect(id);
    const bounds = origin && body.current?.getBoundingClientRect();
    drag.current = {
      id,
      kind: 'surface-move',
      pointerId: event.pointerId,
      source: layout.surfaceLayout,
      floatingSource: layout.floatingSurfaces,
      origin,
      startingZone: bounds && dropPlacement(bounds, event.clientX, event.clientY),
      startX: event.clientX,
      startY: event.clientY,
    };
  };

  const startSurfaceFloatResize = (event: PointerEvent<HTMLElement>, id: SurfaceId) => {
    const origin = floatingRect(id);
    if (
      event.button !== 0 ||
      event.isPrimary === false ||
      drag.current ||
      !floatingSurfaces ||
      !origin ||
      !capturePointer(event)
    )
      return;
    drag.current = {
      kind: 'surface-float-size',
      id,
      pointerId: event.pointerId,
      floatingSource: floatingSurfaces,
      origin,
      startX: event.clientX,
      startY: event.clientY,
    };
  };

  const startSurfaceResize = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || event.isPrimary === false || drag.current || !split) return;
    const stage = stagePane.current?.getBoundingClientRect();
    const charts = chartsPane.current?.getBoundingClientRect();
    if (!stage || !charts) return;
    const axis = verticalSplit ? 'height' : 'width';
    const extent = stage[axis] + charts[axis];
    if (extent <= 0 || !capturePointer(event)) return;
    drag.current = {
      kind: 'surface-size',
      pointerId: event.pointerId,
      source: layout.surfaceLayout,
      placement: stagePlacement,
      startSize: (100 * stage[axis]) / extent,
      extent,
      startX: event.clientX,
      startY: event.clientY,
    };
  };

  const resizeOrMove = (active: Gesture, x: number, y: number): StudioPanelStateV1 => {
    const { id, kind, source, origin } = active;
    if (kind === 'dock-size') {
      const { min, max, available, minimum, others, spare } = resizeLimits(id, origin.placement);
      const delta = stackDock(origin.placement)
        ? origin.placement === 'bottom'
          ? -y
          : y
        : origin.placement === 'right'
          ? -x
          : x;
      const size = clamp(Math.round(origin.size + delta), min, max);
      if (delta === 0 || size === origin.size) return source;
      // When neighboring docks also fill the available space, solve for the preferred
      // size that produces the visible extent after the proportional fit.
      const extra = size - minimum;
      const preferred =
        extra + others <= spare ? size : minimum + Math.ceil((extra * others) / (spare - extra));
      return { ...source, size: clamp(preferred, minimum, available) };
    }
    if (x === 0 && y === 0) return source;
    return {
      ...source,
      floating: adjustFloating(origin.floating, dimensions, x, y, kind === 'float-size'),
    };
  };

  const pointer = (event: PointerEvent, done: boolean, apply = true) => {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    if (done) cancelDrag();
    if (!apply) return;
    if (done) {
      // The drop can arrive before ResizeObserver reports the changed bounds.
      const bounds = body.current?.getBoundingClientRect();
      if (!bounds || bounds.width !== dimensions.width || bounds.height !== dimensions.height)
        return;
    }
    const deltaX = event.clientX - active.startX;
    const deltaY = event.clientY - active.startY;
    if (active.kind === 'surface-size') {
      if (!split || active.source !== layout.surfaceLayout || active.placement !== stagePlacement)
        return;
      const vertical = stackDock(active.placement);
      const delta = vertical ? deltaY : deltaX;
      if (delta === 0) {
        setSurfaceSizeDraft(undefined);
        return;
      }
      const direction = active.placement === 'right' || active.placement === 'bottom' ? -1 : 1;
      const { min, max, step } = stageSizeRange;
      const percent = active.startSize + (100 * direction * delta) / active.extent;
      const visibleSize = clamp(percent, min, max);
      if (done) resizeSurfaces(Math.round(visibleSize / step) * step);
      else setSurfaceSizeDraft(visibleSize);
      return;
    }
    if (active.kind === 'surface-float-size') {
      if (active.floatingSource !== floatingSurfaces) return;
      const rect = adjustFloating(active.origin, dimensions, deltaX, deltaY, true);
      if (done) floatSurface(active.id, rect);
      else setSurfaceFloatDraft({ id: active.id, rect });
      return;
    }
    if (active.kind === 'surface-move') {
      if (
        !movableSurfaces ||
        active.source !== layout.surfaceLayout ||
        active.floatingSource !== layout.floatingSurfaces ||
        (active.origin && !canFloatSurfaces)
      )
        return;
      const bounds = body.current?.getBoundingClientRect();
      if (!bounds?.width || !bounds.height || Math.hypot(deltaX, deltaY) < 6) {
        setSurfaceFloatDraft(undefined);
        setDrop(undefined);
        return;
      }
      const { clientX, clientY } = event;
      const zone = dropPlacement(bounds, clientX, clientY);
      const dockEdge = dropDockEdge(active, zone);
      const edge = dockEdge && availableSurfacePlacements.includes(dockEdge) ? dockEdge : undefined;
      if (active.origin) {
        const rect =
          zone && !edge
            ? adjustFloating(active.origin, dimensions, deltaX, deltaY, false)
            : undefined;
        if (done) {
          if (edge) arrangeSurface(active.id, edge);
          else if (rect) floatSurface(active.id, rect);
        } else {
          setSurfaceFloatDraft(rect ? { id: active.id, rect } : undefined);
          setDrop({ surfaceOnly: true, placement: edge });
        }
        return;
      }

      const target = floatingTarget.current?.getBoundingClientRect();
      const overFloatTarget =
        canFloatSurfaces &&
        !!target &&
        clientX >= target.left &&
        clientX <= target.right &&
        clientY >= target.top &&
        clientY <= target.bottom;
      if (overFloatTarget) {
        if (done) floatSurface(active.id);
        else setDrop({ surfaceOnly: true, floatTarget: true });
        return;
      }
      const other = active.id === 'stage' ? 'charts' : 'stage';
      const otherPane = other === 'charts' ? chartsPane.current : stagePane.current;
      const otherDocked =
        other === 'charts' ? !chartsCovered && !chartsFloat : !stageCovered && !stageFloat;
      const otherPlacement =
        other === 'charts' ? oppositePlacement[stagePlacement] : stagePlacement;
      const hit = document.elementFromPoint(clientX, clientY);
      const overHeader = hit?.closest('.studio-dock-surface-header');
      const swap = otherDocked && otherPane?.contains(hit) && (overHeader || !edge);
      const placement = swap ? otherPlacement : edge;
      const floating =
        canFloatSurfaces && zone && !placement && hit && body.current?.contains(hit)
          ? fitFloating(
              {
                ...(floatingSurfaces?.[active.id] ?? defaultFloatingSurface(active.id, dimensions)),
                x: clientX - bounds.left - 20,
                y: clientY - bounds.top - 16,
              },
              dimensions,
            )
          : undefined;
      if (done) {
        if (placement) arrangeSurface(active.id, placement);
        else if (floating) floatSurface(active.id, floating);
      } else
        setDrop({
          surfaceOnly: true,
          placement: swap ? undefined : placement,
          swapTarget: swap ? other : undefined,
          floatTarget: canFloatSurfaces ? false : undefined,
          floating,
        });
      return;
    }
    if (!samePanel(active.source, layout.panels[active.id])) return;
    if (active.kind === 'panel-move') {
      if (!isVisible(active.id)) return;
      const group = groupOf(active.id);
      if (active.group && group !== active.group) return;
      const bounds = body.current?.getBoundingClientRect();
      if (Math.hypot(deltaX, deltaY) < 6) {
        setDraft(undefined);
        setDrop(undefined);
        return;
      }
      if (!bounds?.width || !bounds.height) return;
      const zone = dropPlacement(bounds, event.clientX, event.clientY);
      const movingFloat =
        active.source.placement === 'floating' && regular && (!group || !!active.group);
      const edge = movingFloat ? dropDockEdge(active, zone) : undefined;
      const header = active.group
        ? undefined
        : document
            .elementFromPoint?.(event.clientX, event.clientY)
            ?.closest('.studio-dock-panel-header');
      const tabTarget = header && headers.current.get(header);
      if (
        tabTarget &&
        tabTarget !== active.id &&
        slotOf(tabTarget) !== slotOf(active.id) &&
        isVisible(tabTarget)
      ) {
        if (done) groupWith(active.id, tabTarget);
        else {
          setDraft(undefined);
          setDrop({ tabTarget });
        }
        return;
      }
      const placement = movingFloat && zone ? (edge ?? 'floating') : zone;
      const floating =
        placement === 'floating'
          ? movingFloat
            ? resizeOrMove(active, deltaX, deltaY).floating
            : fitFloating(
                {
                  ...active.origin.floating,
                  x: event.clientX - bounds.left - 20,
                  y: event.clientY - bounds.top - 16,
                },
                bounds,
              )
          : undefined;
      if (done) {
        if (placement) {
          if (active.group) placeGroup(active.id, placement, floating);
          else placePanel(active.id, placement, floating);
        }
      } else {
        setDraft(
          movingFloat && floating
            ? { id: active.id, panel: { ...active.source, floating } }
            : undefined,
        );
        setDrop({ placement, floating: movingFloat ? undefined : floating });
      }
      return;
    }
    if (!regular) return;
    const panel = resizeOrMove(active, deltaX, deltaY);
    if (done) update(active.id, panel);
    else {
      const preview = samePanel(active.source, panel) ? undefined : { id: active.id, panel };
      // React Flow measures the remaining canvas from several resize callbacks.
      // Finish this pointer update before WebKit starts delivering those callbacks.
      if (active.kind === 'dock-size') flushSync(() => setDraft(preview));
      else setDraft(preview);
    }
  };

  const adjustSurfaceWithKey = (event: KeyboardEvent, id: SurfaceId, resize = false) => {
    if (event.ctrlKey || event.metaKey || (resize && event.altKey)) return;
    if (event.altKey) {
      const placement = moveShortcutPlacement(event);
      if (!placement) return;
      if (
        placement === 'floating'
          ? !canFloatSurfaces
          : !availableSurfacePlacements.includes(placement)
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      if (placement === 'floating') floatSurface(id);
      else arrangeSurface(id, placement);
      return;
    }
    const rect = floatingRect(id);
    if (!rect) return;
    const delta = event.shiftKey ? 40 : 10;
    const x = event.key === 'ArrowLeft' ? -delta : event.key === 'ArrowRight' ? delta : 0;
    const y = event.key === 'ArrowUp' ? -delta : event.key === 'ArrowDown' ? delta : 0;
    if (!x && !y) return;
    event.preventDefault();
    event.stopPropagation();
    floatSurface(id, adjustFloating(rect, dimensions, x, y, resize));
  };

  const surfaceGrip = (id: SurfaceId, floating?: FloatingRect) => (
    <button
      type="button"
      className="studio-dock-drag"
      aria-label={`Move ${surfaceNames[id]} panel`}
      aria-keyshortcuts={[
        'Alt+ArrowLeft Alt+ArrowRight',
        canStackSurfaces && 'Alt+ArrowUp Alt+ArrowDown',
        canFloatSurfaces && 'Alt+F',
        floating && 'ArrowLeft ArrowRight ArrowUp ArrowDown',
      ]
        .filter(Boolean)
        .join(' ')}
      title={
        floating
          ? 'Drag or use arrow keys to move. Drop at an edge or use Alt+arrow to dock.'
          : canFloatSurfaces
            ? 'Drop at an edge to dock, on the other docked surface to swap, or in your workspace to float. Alt+arrow docks and Alt+F floats.'
            : chartsOpen && stageOpen
              ? 'Drag to an edge to dock, onto the other panel’s title bar to swap, or use Alt+arrow.'
              : 'Drag to an edge or use Alt+arrow to show both views.'
      }
      onKeyDown={(event) => adjustSurfaceWithKey(event, id)}
    >
      <GripHorizontal size={16} aria-hidden="true" />
    </button>
  );

  const surfaceFloatResize = (id: SurfaceId) => (
    <button
      type="button"
      className="studio-dock-surface-float-resize"
      aria-label={`Resize floating ${surfaceNames[id]} panel`}
      aria-description="Use arrow keys to change window width and height."
      onPointerDown={(event) => startSurfaceFloatResize(event, id)}
      onKeyDown={(event) => adjustSurfaceWithKey(event, id, true)}
    />
  );

  const surfaceSwapTarget = (id: SurfaceId) =>
    drop?.swapTarget === id && (
      <div className="studio-dock-surface-drop" aria-hidden="true" data-surface-drop={id}>
        <span>Swap Stage and Charts</span>
      </div>
    );

  const resizeSurfacesWithKey = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { min, max, step } = stageSizeRange;
    const direction = stageFirst ? 1 : -1;
    const delta = verticalSplit
      ? { ArrowUp: -1, ArrowDown: 1 }[event.key]
      : { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    const size =
      event.key === 'Home'
        ? min
        : event.key === 'End'
          ? max
          : delta
            ? stageSize + direction * step * delta
            : undefined;
    if (size === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    resizeSurfaces(clamp(size, min, max));
  };

  const changeWithArrow = (
    event: KeyboardEvent,
    id: StudioPanelId,
    kind: GestureKind,
    moveGroup = false,
  ) => {
    if (event.ctrlKey || event.metaKey) return;
    if (kind === 'panel-move' && event.altKey && isVisible(id)) {
      const placement = moveShortcutPlacement(event);
      if (placement) {
        event.preventDefault();
        event.stopPropagation();
        if ((moveGroup || event.shiftKey) && groupOf(id)) placeGroup(id, placement);
        else placePanel(id, placement);
      }
      return;
    }
    if (!regular || event.altKey) return;
    const panel = layout.panels[id];
    if (kind === 'panel-move' && panel.placement !== 'floating') {
      const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
      const siblings = sideSiblings(id);
      if (step && siblings && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        moveSlot(slotOf(id), siblings, step);
      }
      return;
    }
    const vertical = stackDock(panel.placement);
    const delta = event.shiftKey ? 40 : 10;
    const x = event.key === 'ArrowLeft' ? -delta : event.key === 'ArrowRight' ? delta : 0;
    const y = event.key === 'ArrowUp' ? -delta : event.key === 'ArrowDown' ? delta : 0;
    if (kind === 'dock-size' ? !(vertical ? y : x) : !x && !y) return;
    event.preventDefault();
    event.stopPropagation();
    const origin = {
      ...panel,
      size: resizeLimits(id, panel.placement).size,
      floating: fitPanel(id, panel.floating),
    };
    update(
      id,
      resizeOrMove({ id, kind, source: panel, origin, pointerId: 0, startX: 0, startY: 0 }, x, y),
    );
  };

  const changeTabWithKey = (event: KeyboardEvent, members: StudioPanelId[], id: StudioPanelId) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const index = members.indexOf(id);
    if (event.shiftKey) {
      const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
      if (!step) return;
      event.preventDefault();
      event.stopPropagation();
      const neighbor = members[index + step];
      const group = groupOf(id);
      if (!neighbor || !group) return;
      const panels = [...group.panels];
      const from = panels.indexOf(id);
      const to = panels.indexOf(neighbor);
      [panels[from], panels[to]] = [neighbor, id];
      tabToFocus.current = id;
      onChange({
        ...layout,
        tabGroups: groups.map((item) => (item === group ? { ...item, panels } : item)),
      });
      return;
    }
    const next = {
      ArrowLeft: members.at(index - 1),
      ArrowRight: members[(index + 1) % members.length],
      Home: members[0],
      End: members.at(-1),
    }[event.key];
    if (!next) return;
    event.preventDefault();
    event.stopPropagation();
    revealTab(next, { focus: true });
  };

  const panelStyle = (id: StudioPanelId): CSSProperties => {
    const panel = view[id];
    const slot = slotOf(id);
    const folded = isPanelFolded(id);
    if (overlay === id)
      return {
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: folded ? 'auto' : 0,
        left: 0,
        zIndex: 12,
      };
    if (id === 'cast' && inlineHost) return {};
    switch (panel.placement) {
      case 'left':
        return {
          gridColumn: left.indexOf(slot) + 1,
          gridRow: deskColumns ? '1 / -1' : canvasRow,
          alignSelf: folded ? 'start' : undefined,
        };
      case 'right':
        return {
          gridColumn: canvasColumn + surfaceColumns.length + right.indexOf(slot),
          gridRow: deskColumns ? '1 / -1' : canvasRow,
          alignSelf: folded ? 'start' : undefined,
          marginTop: preview && slot === inspectorSlot ? previewHeight : undefined,
        };
      case 'top':
      case 'bottom':
        return {
          gridColumn: !deskColumns
            ? '1 / -1'
            : horizontalSplit
              ? `${canvasColumn} / span 2`
              : canvasColumn,
          gridRow:
            panel.placement === 'top'
              ? top.indexOf(slot) + 1
              : canvasRow + surfaceRows.length + bottom.indexOf(slot),
        };
      case 'floating': {
        const { x, y, width, height } = fitPanel(id, panel.floating);
        return {
          position: 'absolute',
          left: x,
          top: y,
          width,
          height: folded ? undefined : height,
          zIndex:
            floatingPanelZ +
            (floatingFront === slot ? floatingOrder.length : floatingOrder.indexOf(slot)),
        };
      }
    }
  };

  const compactStage =
    desk && narrow && stageOpen && (!chartsOpen || (audience ?? compactSurface) === 'stage');
  const stageCovered = surfaceOverlay
    ? surfaceOverlay !== 'stage'
    : fullCharts || !!overlay || (!stageOnly && (!stageOpen || (desk && narrow && !compactStage)));
  const chartsCovered = surfaceOverlay
    ? surfaceOverlay !== 'charts'
    : !fullCharts && (!!overlay || stageOnly || !chartsOpen || compactStage);
  useEffect(() => {
    if (!surfaceRequest || surfaceRequest === focusedSurfaceRequest.current) return;
    const charts = surfaceRequest.id === 'charts';
    if (surfaceOnly || audience || !(charts ? chartsOpen : stageOpen)) {
      focusedSurfaceRequest.current = surfaceRequest;
      return;
    }
    if (charts ? chartsCovered : stageCovered) {
      showWorkspace(surfaceRequest.id);
      return;
    }
    focusedSurfaceRequest.current = surfaceRequest;
    (charts ? chartsPane : stagePane).current?.focus({ preventScroll: true });
    surfaceRequest.onVisible();
  }, [
    audience,
    chartsCovered,
    chartsOpen,
    showWorkspace,
    stageCovered,
    stageOpen,
    surfaceOnly,
    surfaceRequest,
  ]);
  const stageFloating = !!stageFloat;
  const chartsFloating = !!chartsFloat;
  useLayoutEffect(() => {
    const active = drag.current;
    if (!active) return;
    if (active.kind === 'surface-size' && !split) cancelDrag();
    if (active.kind === 'surface-float-size' || active.kind === 'surface-move') {
      const visible = active.id === 'stage' ? !stageCovered : !chartsCovered;
      const floating = active.id === 'stage' ? stageFloating : chartsFloating;
      if (!movableSurfaces || !visible || !!active.origin !== floating) cancelDrag();
    }
  }, [
    cancelDrag,
    chartsCovered,
    chartsFloating,
    movableSurfaces,
    split,
    stageCovered,
    stageFloating,
  ]);

  const stageStyle: CSSProperties =
    preview && inspectorColumn >= 0
      ? { gridColumn: stageColumn, gridRow: '1 / -1', alignSelf: 'start', height: previewHeight }
      : { gridColumn: stageColumn, gridRow: preview ? '1 / -1' : stageRow };

  const applyLayout = (next: StudioPanelLayoutV1) => {
    setToolsHidden(false);
    setCompactPanel(undefined);
    setCompactSurface('charts');
    setMaximized(undefined);
    setMaximizedSurface(undefined);
    setRaised(undefined);
    cancelDrag();
    onChange(next);
  };

  const reset = () => applyLayout(defaultStudioPanelLayout());

  const runWindowAction = (action: () => void) => {
    action();
    dismissWindow();
  };

  const togglePanelMaximize = (id: StudioPanelId) => {
    cancelDrag();
    panelFocus.current = id;
    setMaximized(overlay === id ? undefined : id);
  };

  const restoreSurface = () => {
    if (!maximizedSurface) return;
    surfaceFocus.current = maximizedSurface.returnFocus;
    setMaximizedSurface(undefined);
  };

  const toggleSurfaceMaximize = (id: SurfaceId, fromWindow = false) => {
    if (fromWindow) dismissWindow('none');
    if (surfaceOverlay === id) {
      restoreSurface();
      return;
    }
    if (!canMaximizeSurfaces) return;
    cancelDrag();
    setMaximized(undefined);
    setCompactPanel(undefined);
    surfaceFocus.current = id;
    setMaximizedSurface({ id, returnFocus: fromWindow ? 'window' : id });
  };

  const surfaceExpandButton = (id: SurfaceId) => {
    const expanded = surfaceOverlay === id;
    if (!canMaximizeSurfaces && !expanded) return null;
    const label = `${expanded ? 'Restore' : 'Maximize'} ${surfaceNames[id]} panel`;
    return (
      <button
        ref={(button) => {
          surfaceExpandButtons.current[id] = button ?? undefined;
        }}
        type="button"
        aria-label={label}
        aria-controls={`${idPrefix}-${id}`}
        title={label}
        onClick={() => toggleSurfaceMaximize(id)}
      >
        {expanded ? (
          <Minimize2 size={14} aria-hidden="true" />
        ) : (
          <Maximize size={14} aria-hidden="true" />
        )}
      </button>
    );
  };

  const surfaces = [
    {
      key: 'charts',
      label: 'Charts',
      open: regular ? chartsOpen : !chartsCovered,
      savedOpen: savedChartsOpen,
    },
    {
      key: 'stage',
      label: 'Stage',
      open: regular ? stageOpen : !stageCovered,
      savedOpen: savedStageOpen,
    },
  ] as const;

  const toggleSurface = ({ key, open }: (typeof surfaces)[number]) => {
    const opening = !open;
    const other = key === 'charts' ? 'stage' : 'charts';
    if (audience) {
      if (key === 'charts') onChange({ ...layout, chartsOpen: opening });
      else onChange({ ...layout, stageOpen: opening });
      return;
    }
    const nextChartsOpen = key === 'charts' ? opening : savedChartsOpen || !opening;
    const nextStageOpen = key === 'stage' ? opening : savedStageOpen || !opening;
    if (compact || overlay) showWorkspace(opening ? key : other);
    else if (surfaceOverlay) setMaximizedSurface(undefined);
    if (opening && floatingSurfaces?.[key]) setRaised(key);
    if (savedChartsOpen !== nextChartsOpen || savedStageOpen !== nextStageOpen)
      onChange({ ...layout, chartsOpen: nextChartsOpen, stageOpen: nextStageOpen });
  };

  const surfacePosition = ({ x, y, width, height }: FloatingRect): CSSProperties => ({
    left: x,
    top: y,
    width,
    height,
  });

  return (
    <div
      className="studio-dock"
      data-studio-compact={compact}
      data-studio-short={dimensions.height < compactDockHeight || undefined}
      data-studio-desk={desk}
      data-audience-surface={audience}
      onKeyDown={(event) => {
        if (event.defaultPrevented || event.key !== 'Escape') return;
        if (drag.current) {
          event.preventDefault();
          event.stopPropagation();
          cancelDrag();
          return;
        }
        if (!overlay && !surfaceOverlay) return;
        if (
          event.target instanceof Element &&
          event.target.closest(
            'input, select, textarea, [contenteditable], [role="dialog"], .studio-dock-window',
          )
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        if (surfaceOverlay) restoreSurface();
        else if (!compact && overlay) togglePanelMaximize(overlay);
        else showWorkspace();
      }}
    >
      {!surfaceOnly && (
        <nav
          className="studio-dock-switcher"
          aria-label={showSwitcher ? 'Studio panels' : undefined}
          role={showSwitcher ? undefined : 'presentation'}
          data-empty={!showSwitcher || undefined}
        >
          {desk && chartsOpen && (narrow || !!overlay) && (
            <button
              ref={(button) => {
                surfaceSwitchers.current.charts = button ?? undefined;
              }}
              type="button"
              className="studio-action-icon"
              aria-label="Charts"
              title="Charts"
              aria-pressed={!chartsCovered}
              disabled={!!audience}
              onClick={() => showWorkspace('charts')}
            >
              <Network size={16} aria-hidden="true" />
            </button>
          )}
          {((narrow && stageOpen) || (!!overlay && (!desk || !chartsOpen))) && (
            <button
              ref={(button) => {
                surfaceSwitchers.current.stage = button ?? undefined;
              }}
              type="button"
              className="studio-action-icon"
              aria-label="Stage"
              title="Stage"
              aria-pressed={!stageCovered}
              disabled={!!audience}
              onClick={() => showWorkspace('stage')}
            >
              <Clapperboard size={16} aria-hidden="true" />
            </button>
          )}
          {desk ? (
            <div ref={windowSlot} className="studio-dock-window-mount" />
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
                aria-label={`${isPanelOpen(id) ? 'Close' : 'Open'} ${panelNames[id]}`}
                aria-expanded={isPanelOpen(id)}
                onClick={() => toggle(id)}
              >
                {panelNames[id]}
              </button>
            ))
          )}
          {!desk && (
            <button
              type="button"
              className="studio-dock-reset studio-action-icon"
              aria-label="Reset panels"
              title="Reset panels"
              onClick={reset}
            >
              <RotateCcw size={16} aria-hidden="true" />
            </button>
          )}
          {toolbar}
        </nav>
      )}
      {windowVisible &&
        windowMount &&
        createPortal(
          <div
            className="studio-dock-window"
            ref={windowPicker}
            onBlur={(event) => {
              // Some browsers blur a select without focusing the menu button clicked next.
              if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
                dismissWindow('none');
            }}
            onKeyDown={(event) => {
              const target = event.target;
              if (
                !windowOpen ||
                !(target instanceof HTMLElement) ||
                !event.currentTarget.contains(target)
              )
                return;
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                dismissWindow('origin');
                return;
              }
              // Preserve native disclosure activation when the canvas also handles Space.
              if (event.key === ' ' && target.closest('summary')) event.stopPropagation();
              if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;

              // Keep the open menu's controls in reach on browsers that skip buttons with Tab.
              const controls = Array.from(
                event.currentTarget.querySelectorAll<HTMLElement>(
                  'button:not(:disabled), summary, select:not(:disabled), input:not(:disabled), a[href]',
                ),
              ).filter(
                (item) =>
                  item.tabIndex >= 0 &&
                  item.getClientRects().length &&
                  !item.closest('[inert], details:not([open]) > :not(summary)'),
              );
              const current = controls.indexOf(target);
              const next = controls[current + (event.shiftKey ? -1 : 1)];
              if (current >= 0 && next) {
                event.preventDefault();
                next.focus();
              }
            }}
          >
            <button
              type="button"
              ref={windowButton}
              title="Window (Alt+W)"
              aria-keyshortcuts="Alt+W"
              aria-expanded={windowOpen}
              aria-controls={`${idPrefix}-window`}
              onClick={() => {
                if (windowOpen) dismissWindow('none');
                else setWindowOpen(true);
              }}
            >
              Window <ChevronDown size={14} aria-hidden="true" />
            </button>
            <div id={`${idPrefix}-window`} className="studio-dock-window-menu" hidden={!windowOpen}>
              {surfaces.map((surface) => (
                <button
                  key={surface.key}
                  type="button"
                  aria-label={`${surface.open ? 'Close' : 'Open'} ${surface.label}`}
                  aria-pressed={surface.open}
                  aria-controls={`${idPrefix}-${surface.key}`}
                  disabled={
                    !!audience &&
                    (narrow ||
                      audience === surface.key ||
                      (surface.savedOpen &&
                        !(audience === 'charts' ? savedChartsOpen : savedStageOpen)))
                  }
                  onClick={() => runWindowAction(() => toggleSurface(surface))}
                >
                  {surface.label}
                </button>
              ))}
              {windowPanelIds.filter(panelAvailable).map((id) => {
                const open = isPanelOpen(id);
                const newScore = id === 'score2' && !view[id].open;
                return (
                  <button
                    type="button"
                    key={id}
                    aria-label={
                      newScore ? 'New Score Window' : `${open ? 'Close' : 'Open'} ${panelNames[id]}`
                    }
                    aria-pressed={open}
                    disabled={!!audience && compact}
                    aria-controls={`${idPrefix}-${id}`}
                    onClick={() => runWindowAction(() => toggle(id))}
                  >
                    {id === 'message' && <SquareTerminal size={14} aria-hidden="true" />}
                    {id === 'control' && <SlidersHorizontal size={14} aria-hidden="true" />}
                    {newScore ? 'New Score Window' : panelNames[id]}
                  </button>
                );
              })}
              {panelAvailable('control') && (
                <button
                  type="button"
                  aria-label="Stage playback controls"
                  aria-pressed={!!layout.stageControls}
                  onClick={() =>
                    runWindowAction(() => {
                      setToolsHidden(false);
                      onChange({
                        ...layout,
                        stageControls: layout.stageControls ? undefined : true,
                      });
                    })
                  }
                >
                  <PanelTop size={14} aria-hidden="true" />
                  Stage playback controls
                </button>
              )}
              {groups.map((group) => {
                if (!group.name || !group.panels.some(panelAvailable)) return null;
                const open = !!activeTab(group);
                return (
                  <button
                    key={group.name}
                    type="button"
                    aria-label={`${open ? 'Close' : 'Open'} group ${group.name}`}
                    aria-pressed={open}
                    disabled={!!audience && compact}
                    onClick={() => runWindowAction(() => toggleGroup(group))}
                  >
                    <PanelsTopLeft size={14} aria-hidden="true" />
                    <span className="studio-dock-group-name">{group.name}</span>
                  </button>
                );
              })}
              <button
                type="button"
                aria-label={toolsHidden ? 'Show Panels' : 'Hide Panels'}
                aria-keyshortcuts="F4"
                onClick={() => runWindowAction(toggleTools)}
              >
                {toolsHidden ? 'Show Panels' : 'Hide Panels'} <kbd>F4</kbd>
              </button>
              <details className="studio-dock-arrange">
                <summary>Arrange panels</summary>
                <div>
                  <label>
                    Panel to arrange
                    <select
                      value={arrangeId}
                      onChange={(event) => setArrangeId(event.target.value as StudioPanelId)}
                    >
                      {availablePanels.map((id) => (
                        <option value={id} key={id}>
                          {panelNames[id]}
                        </option>
                      ))}
                    </select>
                  </label>
                  {tabTargets.length > 0 && (
                    <label>
                      Tab with panel
                      <select
                        value=""
                        onChange={(event) => {
                          const target = event.target.value as StudioPanelId;
                          if (!target) return;
                          rememberArrangementFocus(event.currentTarget);
                          groupWith(arrangeId, target);
                        }}
                      >
                        <option value="">Choose a panel</option>
                        {tabTargets.map((id) => (
                          <option key={id} value={id}>
                            {panelNames[id]}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {arrangedGroup && (
                    <>
                      <TabGroupName
                        key={arrangedGroup.panels.join('-')}
                        group={arrangedGroup}
                        groups={groups}
                        onSave={(name) =>
                          onChange({
                            ...layout,
                            tabGroups: groups.map((item) =>
                              item === arrangedGroup ? { ...item, name } : item,
                            ),
                          })
                        }
                      />
                      <label>
                        Group placement
                        <select
                          value={arrangedPanel.placement}
                          onChange={(event) =>
                            placeGroup(arrangeId, event.target.value as StudioPanelPlacement)
                          }
                        >
                          {placements.map((placement) => (
                            <option key={placement} value={placement}>
                              {placementNames[placement]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button type="button" onClick={() => toggleFold(arrangedGroup)}>
                        {arrangedGroup.folded ? 'Unfold tab group' : 'Fold tab group'}
                      </button>
                      <button
                        type="button"
                        onClick={(event) => {
                          rememberArrangementFocus(event.currentTarget);
                          separate(arrangeId);
                        }}
                      >
                        Separate tab
                      </button>
                    </>
                  )}
                  <label>
                    Panel placement
                    <select
                      ref={panelPlacementField}
                      value={arrangedPanel.placement}
                      onChange={(event) =>
                        placePanel(arrangeId, event.target.value as StudioPanelPlacement)
                      }
                    >
                      {placements.map((placement) => (
                        <option value={placement} key={placement}>
                          {placementNames[placement]}
                        </option>
                      ))}
                    </select>
                  </label>
                  {arrangeAlongDock && arrangedIndex >= 0 && arrangedSiblings.length > 1 && (
                    <div className="studio-dock-order-icons">
                      <button
                        type="button"
                        className="studio-action-icon"
                        aria-label={moveEarlierLabel}
                        title={moveEarlierLabel}
                        aria-disabled={arrangedIndex === 0 || undefined}
                        onClick={() => moveSlot(arrangedSlot, arrangedSiblings, -1)}
                      >
                        <MoveEarlierIcon size={16} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="studio-action-icon"
                        aria-label={moveLaterLabel}
                        title={moveLaterLabel}
                        aria-disabled={arrangedIndex === arrangedSiblings.length - 1 || undefined}
                        onClick={() => moveSlot(arrangedSlot, arrangedSiblings, 1)}
                      >
                        <MoveLaterIcon size={16} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                  {arrangedPanel.placement === 'floating' &&
                    arrangedIndex >= 0 &&
                    (arrangedSiblings.length > 1 || savedFrontIsVisible) && (
                      <div className="studio-dock-order-icons">
                        <button
                          type="button"
                          className="studio-action-icon"
                          aria-label="Bring panel to front"
                          title="Bring panel to front"
                          aria-disabled={
                            (!savedFrontIsVisible &&
                              arrangedIndex === arrangedSiblings.length - 1) ||
                            undefined
                          }
                          onClick={() => {
                            const bringToFront = () => layerArranged(arrangedSiblings.at(-1), true);
                            if (savedFrontIsVisible) runWindowAction(bringToFront);
                            else bringToFront();
                          }}
                        >
                          <ArrowUpToLine size={16} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="studio-action-icon"
                          aria-label="Send panel to back"
                          title="Send panel to back"
                          aria-disabled={arrangedIndex === 0 || undefined}
                          onClick={() => layerArranged(arrangedSiblings[0], false)}
                        >
                          <ArrowDownToLine size={16} aria-hidden="true" />
                        </button>
                      </div>
                    )}
                </div>
              </details>
              <details
                className="studio-dock-arrange"
                hidden={!movableSurfaces && !canMaximizeSurfaces && !surfaceOverlay}
              >
                <summary>Arrange surfaces</summary>
                <div className="studio-dock-order-actions">
                  {surfaces.map(({ key, label, savedOpen }) => {
                    if (surfaceOverlay !== key && (!canMaximizeSurfaces || !savedOpen)) return null;
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-controls={`${idPrefix}-${key}`}
                        onClick={() => toggleSurfaceMaximize(key, true)}
                      >
                        {surfaceOverlay === key ? 'Restore' : 'Maximize'} {label}
                      </button>
                    );
                  })}
                </div>
                {movableSurfaces && (
                  <div>
                    {(Object.keys(surfaceNames) as SurfaceId[]).map((id) => (
                      <label key={id}>
                        {surfaceNames[id]} placement
                        <select
                          value={
                            floatingSurfaces?.[id]
                              ? 'floating'
                              : id === 'stage'
                                ? stagePlacement
                                : oppositePlacement[stagePlacement]
                          }
                          onChange={(event) => {
                            const placement = event.target.value as StudioPanelPlacement;
                            if (placement === 'floating') floatSurface(id);
                            else arrangeSurface(id, placement);
                          }}
                        >
                          {availableSurfacePlacements.map((placement) => (
                            <option key={placement} value={placement}>
                              {placementNames[placement]}
                            </option>
                          ))}
                          {canFloatSurfaces && <option value="floating">Floating</option>}
                        </select>
                      </label>
                    ))}
                    {hasSurfaceFloat && (
                      <div className="studio-dock-order-actions">
                        {(Object.keys(surfaceNames) as SurfaceId[])
                          .filter((id) => (id === 'charts' ? chartsFloat : stageFloat))
                          .map((id) => (
                            <button
                              key={id}
                              type="button"
                              onClick={() => runWindowAction(() => bringSurfaceToFront(id))}
                            >
                              Bring {surfaceNames[id]} to front
                            </button>
                          ))}
                      </div>
                    )}
                    <label>
                      Stage split percentage
                      <input
                        type="range"
                        min={stageSizeRange.min}
                        max={stageSizeRange.max}
                        step={stageSizeRange.step}
                        value={stageSize}
                        disabled={!!floatingSurfaces}
                        aria-valuetext={`${stageSize}%`}
                        onChange={(event) => resizeSurfaces(event.currentTarget.valueAsNumber)}
                      />
                      <span aria-hidden="true">{stageSize}%</span>
                    </label>
                  </div>
                )}
              </details>
              {windowOpen &&
                windowOptions?.(dismissWindow, (next) => runWindowAction(() => applyLayout(next)))}
              <button type="button" onClick={() => runWindowAction(reset)}>
                <RotateCcw size={14} aria-hidden="true" />
                Reset panels
              </button>
            </div>
          </div>,
          windowMount,
        )}
      <div
        ref={body}
        className="studio-dock-body"
        data-surface-floats={hasSurfaceFloat || undefined}
        style={bodyStyle}
        onPointerMove={(event) => pointer(event, false)}
        onPointerUp={(event) => pointer(event, true)}
        onPointerCancel={(event) => pointer(event, true, false)}
        onLostPointerCapture={(event) => pointer(event, true, false)}
      >
        {drop && (
          <div
            className="studio-dock-drop-zones"
            aria-hidden="true"
            data-surfaces={drop.surfaceOnly}
          >
            {(drop.surfaceOnly ? availableSurfacePlacements : placements).map((placement) => (
              <div
                key={placement}
                className="studio-dock-drop-zone"
                data-dock-zone={placement}
                data-active={drop.placement === placement}
              >
                <span>{placementNames[placement]}</span>
              </div>
            ))}
            {drop.floatTarget !== undefined && (
              <div
                ref={floatingTarget}
                className="studio-dock-surface-float-target"
                data-active={drop.floatTarget}
              >
                <span>Floating</span>
              </div>
            )}
            {drop.floating && (
              <div
                className="studio-dock-float-preview"
                style={{
                  left: drop.floating.x,
                  top: drop.floating.y,
                  width: drop.floating.width,
                  height: drop.floating.height,
                }}
              />
            )}
          </div>
        )}
        {desk && (
          <div
            ref={chartsPane}
            id={`${idPrefix}-charts`}
            className="studio-dock-charts"
            role="region"
            aria-label="Charts panel"
            tabIndex={-1}
            data-audience-target={audience === 'charts' || undefined}
            data-covered={chartsCovered}
            data-expanded={surfaceOverlay === 'charts'}
            data-surface-placement={chartsFloat ? 'floating' : oppositePlacement[stagePlacement]}
            data-floating-raised={chartsFloat && floatingFront === 'charts' ? true : undefined}
            inert={chartsCovered ? true : undefined}
            style={
              chartsFloat
                ? surfacePosition(chartsFloat)
                : { gridColumn: chartsColumn, gridRow: chartsRow }
            }
            onPointerDownCapture={() => chartsFloat && setRaised('charts')}
            onFocusCapture={() => chartsFloat && setRaised('charts')}
          >
            <header
              className="studio-dock-panel-header studio-dock-surface-header"
              data-movable={movableSurfaces}
              hidden={surfaceOnly}
              onPointerDown={(event) => startSurface(event, 'charts')}
            >
              {movableSurfaces && surfaceGrip('charts', chartsFloat)}
              <h2>
                <span className="studio-dock-surface-title">Charts</span>
              </h2>
              {surfaceExpandButton('charts')}
            </header>
            {charts}
            {surfaceSwapTarget('charts')}
            {chartsFloat && surfaceFloatResize('charts')}
          </div>
        )}
        <div
          ref={stagePane}
          id={`${idPrefix}-stage`}
          className="studio-dock-stage"
          role="region"
          aria-label="Stage panel"
          tabIndex={-1}
          data-audience-target={audience === 'stage' || undefined}
          data-covered={stageCovered}
          data-expanded={surfaceOverlay === 'stage'}
          data-preview={preview}
          data-split={split}
          data-surface-placement={stageFloat ? 'floating' : stagePlacement}
          data-floating-raised={stageFloat && floatingFront === 'stage' ? true : undefined}
          inert={stageCovered ? true : undefined}
          style={stageFloat ? surfacePosition(stageFloat) : stageStyle}
          onPointerDownCapture={() => stageFloat && setRaised('stage')}
          onFocusCapture={() => stageFloat && setRaised('stage')}
        >
          {desk && (
            <header
              className="studio-dock-panel-header studio-dock-surface-header"
              data-movable={movableSurfaces}
              hidden={surfaceOnly}
              onPointerDown={(event) => startSurface(event, 'stage')}
            >
              {movableSurfaces && surfaceGrip('stage', stageFloat)}
              <h2>
                <span className="studio-dock-surface-title">Stage</span>
              </h2>
              {stageActions}
              {surfaceExpandButton('stage')}
              {onStageFullscreen && (
                <button
                  type="button"
                  aria-label="Stage fullscreen"
                  title="Stage fullscreen"
                  onClick={(event) => onStageFullscreen(event.currentTarget)}
                >
                  <Maximize2 size={14} aria-hidden="true" />
                </button>
              )}
            </header>
          )}
          {stage}
          {surfaceSwapTarget('stage')}
          {stageFloat && surfaceFloatResize('stage')}
          {split && (
            <div
              className="studio-dock-surface-resize"
              role="separator"
              tabIndex={0}
              aria-label="Resize Stage and Charts"
              aria-controls={`${idPrefix}-stage`}
              aria-orientation={verticalSplit ? 'horizontal' : 'vertical'}
              aria-valuemin={stageSizeRange.min}
              aria-valuemax={stageSizeRange.max}
              aria-valuenow={Math.round(visibleStageSize)}
              aria-valuetext={`Stage ${Math.round(visibleStageSize)}%`}
              title="Drag or use arrow keys to resize Stage and Charts"
              onPointerDown={startSurfaceResize}
              onKeyDown={resizeSurfacesWithKey}
            />
          )}
        </div>
        {castMount && <div ref={castSlot} className="studio-dock-cast-slot" />}
        {availablePanels.map((id) => {
          const panel = view[id];
          const name = panelNames[id];
          const visible = isVisible(id);
          const group = groupOf(id);
          const folded = isPanelFolded(id);
          const tabs = group && openMembers(group);
          const slot = slotOf(id);
          const floating = panel.placement === 'floating';
          const inline = id === 'cast' && !!inlineHost;
          const canReorderSide = !!sideSiblings(id);
          const dockShortcuts = 'Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown Alt+F';
          const tabGroupDockShortcuts =
            ' Alt+Shift+ArrowLeft Alt+Shift+ArrowRight Alt+Shift+ArrowUp Alt+Shift+ArrowDown Alt+Shift+F';
          const sideOrderShortcuts = canReorderSide ? ' ArrowLeft ArrowRight' : '';
          const sideOrderHelp = canReorderSide
            ? ` Press Left or Right to reorder the ${group ? 'tab group' : 'panel'} within this dock.`
            : '';
          const moveHelp = group
            ? 'Drag this grip to move this tab. Drag the header or add Shift to Alt plus an arrow or F to move the whole group.'
            : floating
              ? 'Arrow keys move the floating panel. Alt plus an arrow docks it. Alt+F floats it.'
              : 'Drag to move the panel. Alt plus an arrow docks it. Alt+F floats it.';
          const { min, max, size } = resizeLimits(id, panel.placement);
          const section = (
            <section
              className="studio-dock-panel"
              data-dock={panel.placement}
              data-expanded={overlay === id}
              data-inline={inline}
              data-tab-group={!!group}
              data-stage-stack={preview && slot === inspectorSlot && panel.placement === 'right'}
              key={id}
              id={`${idPrefix}-${id}`}
              aria-label={`${name} panel`}
              tabIndex={-1}
              hidden={!visible}
              style={visible ? panelStyle(id) : undefined}
              onPointerDownCapture={() => {
                if (floating && regular) setRaised(slot);
              }}
              onFocusCapture={() => {
                if (floating && regular) setRaised(slot);
              }}
            >
              <header
                className="studio-dock-panel-header"
                data-movable={visible || undefined}
                data-tab-drop={drop?.tabTarget === id || undefined}
                onPointerDown={(event) => startPanelHeader(event, id)}
                ref={(header) => {
                  if (header) {
                    headers.current.set(header, id);
                    return () => {
                      headers.current.delete(header);
                    };
                  }
                }}
              >
                {visible && (
                  <button
                    type="button"
                    className="studio-dock-drag"
                    aria-label={`Move ${floating ? 'floating ' : ''}${name} panel`}
                    aria-keyshortcuts={`${dockShortcuts}${group ? tabGroupDockShortcuts : ''}${sideOrderShortcuts}`}
                    aria-description={`${moveHelp}${sideOrderHelp}`}
                    title={
                      group
                        ? 'Drag this tab. Drag the header to move the group.'
                        : 'Drag to dock, float or join another panel’s tabs. Alt+arrow docks, Alt+F floats.'
                    }
                    onPointerDown={(event) => start(event, id, 'panel-move')}
                    onKeyDown={(event) => changeWithArrow(event, id, 'panel-move')}
                  >
                    <GripHorizontal size={16} aria-hidden="true" />
                  </button>
                )}
                {visible && group && !compact && (
                  <button
                    type="button"
                    className="studio-dock-drag studio-dock-group-drag"
                    aria-label="Move tab group"
                    aria-keyshortcuts={`${dockShortcuts}${sideOrderShortcuts}`}
                    title={`Drag to move the whole tab group. Alt+arrow docks and Alt+F floats.${sideOrderHelp}`}
                    onPointerDown={(event) =>
                      start(event, id, 'panel-move', event.currentTarget, group)
                    }
                    onKeyDown={(event) => changeWithArrow(event, id, 'panel-move', true)}
                  >
                    <Move size={16} aria-hidden="true" />
                  </button>
                )}
                {!group && <h2>{name}</h2>}
                {group?.name && (
                  <h2 className="studio-dock-group-name" title={group.name}>
                    {group.name}
                  </h2>
                )}
                {!compact && (
                  <select
                    aria-label={`Dock ${name} panel`}
                    value={panel.placement}
                    onChange={(event) => placePanel(id, event.target.value as StudioPanelPlacement)}
                  >
                    {placements.map((placement) => (
                      <option value={placement} key={placement}>
                        {placementNames[placement]}
                      </option>
                    ))}
                  </select>
                )}
                {!compact && !audience && (
                  <button
                    ref={(button) => {
                      panelExpandButtons.current[id] = button ?? undefined;
                    }}
                    type="button"
                    aria-label={overlay === id ? `Restore ${name} panel` : `Maximize ${name} panel`}
                    aria-controls={`${idPrefix}-${id}`}
                    title={overlay === id ? `Restore ${name}` : `Maximize ${name}`}
                    onClick={() => togglePanelMaximize(id)}
                  >
                    {overlay === id ? (
                      <Minimize2 size={14} aria-hidden="true" />
                    ) : (
                      <Maximize2 size={14} aria-hidden="true" />
                    )}
                  </button>
                )}
                {group && maximizedOverlay !== id && (
                  <button
                    type="button"
                    aria-label={group.folded ? 'Unfold tab group' : 'Fold tab group'}
                    title={group.folded ? 'Unfold tab group' : 'Fold tab group'}
                    aria-expanded={!group.folded}
                    aria-controls={`${idPrefix}-content-${id}`}
                    onClick={() => toggleFold(group)}
                  >
                    <ChevronDown size={14} aria-hidden="true" />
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
                {visible && tabs && (
                  <div
                    className="studio-dock-tabs"
                    role="tablist"
                    aria-label={group?.name ? `Grouped panels · ${group.name}` : 'Grouped panels'}
                  >
                    {tabs.map((member) => (
                      <button
                        key={member}
                        type="button"
                        id={`${idPrefix}-tab-${member}`}
                        role="tab"
                        aria-selected={member === id}
                        aria-controls={`${idPrefix}-content-${member}`}
                        aria-keyshortcuts="Shift+ArrowLeft Shift+ArrowRight"
                        aria-description="Press Shift plus Left or Right to reorder this tab."
                        tabIndex={member === id ? 0 : -1}
                        onClick={() => revealTab(member, { focus: true })}
                        onKeyDown={(event) => changeTabWithKey(event, tabs, member)}
                      >
                        {panelNames[member]}
                      </button>
                    ))}
                  </div>
                )}
                {drop?.tabTarget === id && (
                  <span className="studio-dock-tab-target" aria-hidden="true">
                    Tab with {name}
                  </span>
                )}
              </header>
              <div
                className="studio-dock-panel-content"
                id={`${idPrefix}-content-${id}`}
                role={group ? 'tabpanel' : undefined}
                aria-labelledby={visible && group ? `${idPrefix}-tab-${id}` : undefined}
                hidden={folded}
              >
                <StudioDockPanelVisibility value={visible && !folded}>
                  {panels[id]}
                </StudioDockPanelVisibility>
              </div>
              {visible &&
                regular &&
                !inline &&
                !folded &&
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
                    aria-orientation={stackDock(panel.placement) ? 'horizontal' : 'vertical'}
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
