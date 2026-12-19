import {
  ArrowLeftRight,
  Brush,
  Check,
  Circle,
  Contrast,
  Crop,
  Eraser,
  FilePlus2,
  Grid2X2,
  Image as ImageIcon,
  Layers,
  Maximize,
  Minus,
  PaintBucket,
  Pipette,
  Plus,
  Redo2,
  Save,
  Square,
  SquareDashed,
  Undo2,
  WandSparkles,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { StudioDockPanelVisibility } from './StudioDock';
import { StudioPaintCopy } from './StudioPaintCopy';
import {
  studioAssetLimits,
  studioCastOriginalKey,
  studioCastSpriteUses,
  type StudioProjectV1,
  type StudioRegistrationPoint,
} from './document';
import {
  cloneBitmap,
  createBitmap,
  cropBitmap,
  fillGradient,
  fillPattern,
  filterBitmap,
  floodFill,
  getPixel,
  paintLine,
  paintShape,
  type StudioBitmap,
  type BitmapFilter,
  type BitmapPattern,
  type BitmapPoint,
  type BitmapRect,
} from './bitmap';
import { readPaintBitmap } from './paint-images';
import type { PaintDraftSnapshot, StudioPaintDrafts } from './paint-drafts';
import './paint.css';

type Target = { castId?: string };
type Original = { castId: string; originalKey: string };
interface PaintPanelProps {
  project?: StudioProjectV1;
  request?: Target;
  disabled: boolean;
  onSave: (
    bitmap: StudioBitmap,
    name: string,
    replacement?: Original,
    regPoint?: StudioRegistrationPoint,
  ) => Promise<Original>;
  onDirty: (dirty: boolean) => void;
  draftStore?: { id: string; cache: StudioPaintDrafts };
}

const tools = {
  brush: [Brush, 'Brush', 'B'],
  eraser: [Eraser, 'Eraser', 'E'],
  fill: [PaintBucket, 'Paint bucket', 'G'],
  picker: [Pipette, 'Eyedropper', 'I'],
  marquee: [SquareDashed, 'Rectangular marquee', 'M'],
  crop: [Crop, 'Crop', 'C'],
  gradient: [Contrast, 'Gradient', 'Shift+G'],
  pattern: [Grid2X2, 'Pattern', ''],
  rectangle: [Square, 'Rectangle', 'U'],
  ellipse: [Circle, 'Ellipse', 'Shift+U'],
} as const satisfies Record<string, readonly [LucideIcon, string, string]>;
type Tool = keyof typeof tools;
const toolKeys = Object.keys(tools) as Tool[];
const filters: Record<BitmapFilter, string> = {
  invert: 'Invert',
  grayscale: 'Grayscale',
  'flip-horizontal': 'Flip horizontal',
  'flip-vertical': 'Flip vertical',
};
const patterns: Record<BitmapPattern, string> = {
  checker: 'Checker',
  stripes: 'Stripes',
  dots: 'Dots',
};
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const message = (error: unknown) =>
  error instanceof Error ? error.message : 'Could not edit this bitmap.';
const region = (a: BitmapPoint, b: BitmapPoint): BitmapRect => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  width: Math.abs(b.x - a.x) + 1,
  height: Math.abs(b.y - a.y) + 1,
});

interface Snapshot {
  bitmap: StudioBitmap;
  selection?: BitmapRect;
  version: symbol;
}
interface Draft {
  original?: Original;
  name: string;
  saved?: symbol;
  current: Snapshot;
  past: Snapshot[];
  future: Snapshot[];
}

// Track saved state by identity so an evicted undo entry cannot pin a large bitmap.
function startDraft(bitmap: StudioBitmap, name: string, original?: Original): Draft {
  const version = Symbol();
  return {
    name,
    original,
    saved: original && version,
    current: { bitmap, version },
    past: [],
    future: [],
  };
}
function pushHistory(stack: Snapshot[], entry: Snapshot) {
  const kept = [entry];
  let bytes = entry.bitmap.data.byteLength;
  for (const item of stack) {
    bytes += item.bitmap.data.byteLength;
    if (bytes > 64 * 1024 * 1024 || kept.length >= 32) break;
    kept.push(item);
  }
  return kept;
}

interface Gesture {
  id: number;
  start: BitmapPoint;
  last: BitmapPoint;
  source: Snapshot;
  tool: Tool;
  working?: StudioBitmap;
  changed: boolean;
}

const transparent = '#00000000';
const zoomLevels = [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];
const defaultInk = '#186649';

function NewBitmap({
  disabled,
  onCreate,
}: {
  disabled: boolean;
  onCreate: (bitmap: StudioBitmap, name: string) => void;
}) {
  const [name, setName] = useState('Untitled bitmap');
  const [width, setWidth] = useState('320'),
    [height, setHeight] = useState('240');
  const [error, setError] = useState('');
  return (
    <form
      className="studio-paint-create"
      aria-label="Create bitmap"
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled || !name.trim()) return;
        try {
          onCreate(createBitmap(Number(width), Number(height)), name.trim());
        } catch (cause) {
          setError(message(cause));
        }
      }}
    >
      <h3>
        <FilePlus2 size={16} aria-hidden="true" />
        New bitmap
      </h3>
      <p>Start with a transparent canvas. Save the finished image to Cast as a PNG.</p>
      <label>
        Bitmap name
        <input
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
          disabled={disabled}
        />
      </label>
      <div>
        <label>
          Bitmap width (px)
          <input
            type="number"
            min={1}
            max={studioAssetLimits.sidePixels}
            required
            value={width}
            onChange={(event) => setWidth(event.target.value)}
            disabled={disabled}
          />
        </label>
        <label>
          Bitmap height (px)
          <input
            type="number"
            min={1}
            max={studioAssetLimits.sidePixels}
            required
            value={height}
            onChange={(event) => setHeight(event.target.value)}
            disabled={disabled}
          />
        </label>
      </div>
      {error && <p role="alert">{error}</p>}
      <button className="primary" type="submit" disabled={!name.trim() || disabled}>
        <Check size={15} aria-hidden="true" />
        Create bitmap
      </button>
    </form>
  );
}

export function StudioPaintPanel({
  project,
  request,
  disabled,
  onSave,
  onDirty,
  draftStore,
}: PaintPanelProps) {
  const visible = useContext(StudioDockPanelVisibility);
  const hintId = useId();
  const canvas = useRef<HTMLCanvasElement>(null);
  const focusAfterOpen = useRef(false);
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<Gesture>(undefined);
  const drawing = useRef<number>(undefined);
  const [draft, setDraft] = useState<Draft | undefined>(() => {
    const saved = draftStore?.cache.get(draftStore.id);
    if (!saved) return;
    const { name, original, bitmap, selection } = saved;
    return {
      name,
      original,
      current: { bitmap, selection, version: Symbol() },
      past: [],
      future: [],
    };
  });
  const [opening, setOpening] = useState<Target>();
  const [confirm, setConfirm] = useState<Target>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tool, setTool] = useState<Tool>('brush');
  const [size, setSize] = useState('6');
  const [opacity, setOpacity] = useState('100');
  const [foreground, setForeground] = useState(defaultInk);
  const [background, setBackground] = useState('#ffffff');
  const [pattern, setPattern] = useState<BitmapPattern>('checker');
  const [filter, setFilter] = useState<BitmapFilter>('grayscale');
  const [filled, setFilled] = useState(false);
  const [onion, setOnion] = useState('');
  const [onionAlpha, setOnionAlpha] = useState(35);
  const [zoom, setZoom] = useState<number>();
  const [space, setSpace] = useState({ width: 0, height: 0 });
  const [cursor, setCursor] = useState<BitmapPoint>();
  const [marquee, setMarquee] = useState<BitmapRect>();
  const [active, setActive] = useState(false);
  const images = useMemo(() => {
    const assets = new Map(project?.assets.map((asset) => [asset.id, asset]));
    return (
      project?.cast.flatMap((member) => {
        const asset =
          member.content.kind === 'asset' ? assets.get(member.content.assetId) : undefined;
        return asset ? [{ id: member.id, name: member.name, asset }] : [];
      }) ?? []
    );
  }, [project?.assets, project?.cast]);
  const findImage = (id?: string) => images.find((image) => image.id === id);
  const image = findImage(draft?.original?.castId);
  const reference = onion !== image?.id ? findImage(onion) : undefined;
  const dirty = !!draft && draft.current.version !== draft.saved;
  const changed =
    !!draft?.original &&
    studioCastOriginalKey(project, draft.original.castId) !== draft.original.originalKey;
  const busy = !!(disabled || saving || confirm || !visible);
  const bitmap = draft?.current.bitmap;
  const selection = draft?.current.selection;
  const outline = marquee ?? selection;
  const fit =
    bitmap && space.width && space.height
      ? Math.min((space.width - 28) / bitmap.width, (space.height - 28) / bitmap.height, 32)
      : 1;
  const scale = zoom ?? Math.max(0.01, fit);
  const brushSize = clamp(Math.round(Number(size)), 1, 256);
  const alpha = Math.round((clamp(Number(opacity), 0, 100) * 255) / 100)
    .toString(16)
    .padStart(2, '0');
  const ink = foreground + alpha;
  const paper = background + alpha;

  useLayoutEffect(() => onDirty(dirty), [dirty, onDirty]);
  useLayoutEffect(() => {
    if (!draftStore) return;
    const snapshot: PaintDraftSnapshot | undefined =
      dirty && draft
        ? {
            name: draft.name,
            original: draft.original,
            bitmap: draft.current.bitmap,
            selection: draft.current.selection,
          }
        : undefined;
    draftStore.cache.update(draftStore.id, snapshot);
  }, [draftStore?.id, draftStore?.cache, draft, dirty]);

  function draw() {
    const pixels = drag.current?.working ?? bitmap;
    if (!pixels || !canvas.current) return;
    const context = canvas.current.getContext('2d');
    if (context)
      context.putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0);
  }
  function preview() {
    if (drawing.current !== undefined) return;
    drawing.current = requestAnimationFrame(() => {
      drawing.current = undefined;
      if (drag.current) draw();
    });
  }
  function cancel() {
    if (!drag.current) return;
    drag.current = undefined;
    setActive(false);
    setMarquee(undefined);
    draw();
  }
  useLayoutEffect(() => {
    if (!visible || !bitmap || !viewport.current) return;
    draw();
    if (focusAfterOpen.current) {
      focusAfterOpen.current = false;
      canvas.current?.focus({ preventScroll: true });
    }
    const area = viewport.current;
    const measure = () => setSpace({ width: area.clientWidth, height: area.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    const interrupt = () => cancel();
    window.addEventListener('blur', interrupt);
    return () => {
      observer.disconnect();
      window.removeEventListener('blur', interrupt);
      if (drawing.current !== undefined) cancelAnimationFrame(drawing.current);
      drawing.current = undefined;
    };
  }, [visible, bitmap]);
  useLayoutEffect(() => {
    if (busy) cancel();
  }, [busy]);

  function open(target: Target, focus = true) {
    cancel();
    focusAfterOpen.current = focus;
    setConfirm(undefined);
    setError('');
    setNotice('');
    setDraft(undefined);
    setOpening(target);
    setCursor(undefined);
    setZoom(undefined);
    setOnion('');
    setTool('brush');
  }
  function requestOpen(target: Target) {
    if (target.castId && target.castId === draft?.original?.castId && !changed) {
      setConfirm(undefined);
      canvas.current?.focus({ preventScroll: true });
      return;
    }
    if (dirty) {
      cancel();
      setConfirm(target);
    } else open(target);
  }

  const handled = useRef<Target>(undefined);
  useEffect(() => {
    if (!visible || saving) return;
    // A Cast action that reopens Paint takes priority over refreshing the
    // previously edited original after a replacement or project undo.
    if (request && handled.current !== request) {
      handled.current = request;
      requestOpen(request);
    } else if (changed && !dirty && draft?.original) {
      open({ castId: draft.original.castId }, false);
    }
  }, [visible, saving, request, changed, dirty, draft?.original]);
  const loading = findImage(opening?.castId);
  useEffect(() => {
    if (!opening?.castId || !visible) return;
    if (!loading) {
      setError('This Cast image is no longer available.');
      setOpening(undefined);
      return;
    }
    const { id, name, asset } = loading;
    const originalKey = studioCastOriginalKey(project, id)!;
    const controller = new AbortController();
    readPaintBitmap(asset, controller.signal)
      .then((pixels) => {
        if (controller.signal.aborted) return;
        setDraft(startDraft(pixels, name, { castId: id, originalKey }));
        setOpening(undefined);
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        setOpening(undefined);
        setError(message(cause));
      });
    return () => controller.abort();
  }, [visible, opening, loading?.id, loading?.asset.id]);
  async function save() {
    if (!draft || busy || active || !dirty) return;
    const replacement = changed ? undefined : draft.original;
    const name = changed ? `${image?.name ?? draft.name} copy` : (image?.name ?? draft.name);
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const original = await onSave(draft.current.bitmap, name, replacement);
      setDraft({ ...draft, name, original, saved: draft.current.version });
      setNotice('Saved to Cast');
    } catch (cause) {
      setError(message(cause));
    } finally {
      setSaving(false);
    }
  }
  function commit(next: StudioBitmap, area: BitmapRect | null | undefined = selection) {
    if (!draft) return;
    setDraft({
      ...draft,
      current: { bitmap: next, selection: area ?? undefined, version: Symbol() },
      past: pushHistory(draft.past, draft.current),
      future: [],
    });
    setError('');
    setNotice('');
  }
  function undo(redo = false) {
    if (!draft || busy || active) return;
    const stack = redo ? draft.future : draft.past;
    const current = stack[0];
    if (!current) return;
    const moved = pushHistory(redo ? draft.past : draft.future, draft.current);
    setDraft({
      ...draft,
      current,
      past: redo ? moved : stack.slice(1),
      future: redo ? stack.slice(1) : moved,
    });
    if (current.bitmap.width !== bitmap?.width || current.bitmap.height !== bitmap.height) {
      setZoom(undefined);
      setCursor(undefined);
    }
    setError('');
    setNotice('');
  }
  function select(selection?: BitmapRect) {
    if (draft) setDraft({ ...draft, current: { ...draft.current, selection } });
  }
  function crop() {
    if (!bitmap || !selection || busy || active) return;
    const next = cropBitmap(bitmap, selection);
    if (next.width !== bitmap.width || next.height !== bitmap.height) {
      commit(next, null);
      setZoom(undefined);
      setCursor(undefined);
    } else select();
    setTool('brush');
  }
  function apply(edit: (next: StudioBitmap) => boolean) {
    if (!bitmap || busy || active) return;
    try {
      const next = cloneBitmap(bitmap);
      if (edit(next)) commit(next);
    } catch (cause) {
      setError(message(cause));
    }
  }
  function applyPattern() {
    apply((next) => fillPattern(next, pattern, ink, paper, brushSize, selection));
  }

  function point(event: PointerEvent<HTMLCanvasElement>): BitmapPoint {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: clamp(
        Math.floor(((event.clientX - rect.x) * event.currentTarget.width) / rect.width),
        0,
        event.currentTarget.width - 1,
      ),
      y: clamp(
        Math.floor(((event.clientY - rect.y) * event.currentTarget.height) / rect.height),
        0,
        event.currentTarget.height - 1,
      ),
    };
  }
  function move(at: BitmapPoint) {
    setCursor(at);
    const gesture = drag.current;
    if (!gesture) return;
    const { tool, start, last, working, source } = gesture;
    if (!working) setMarquee(region(start, at));
    else {
      if (tool === 'brush' || tool === 'eraser') {
        if (
          paintLine(
            working,
            last,
            at,
            tool === 'eraser' ? transparent : ink,
            brushSize,
            source.selection,
          )
        )
          gesture.changed = true;
      } else {
        working.data.set(source.bitmap.data);
        gesture.changed =
          tool === 'gradient'
            ? fillGradient(working, start, at, ink, paper, source.selection)
            : paintShape(
                working,
                tool === 'ellipse' ? 'ellipse' : 'rectangle',
                region(start, at),
                ink,
                filled,
                brushSize,
                source.selection,
              );
      }
      preview();
    }
    gesture.last = at;
  }
  function start(at: BitmapPoint, id: number, action = tool) {
    if (!draft || !bitmap || busy || drag.current) return;
    setCursor(at);
    if (action === 'picker') {
      const color = getPixel(bitmap, at);
      setForeground(color.slice(0, 7));
      setOpacity(String(+((parseInt(color.slice(7, 9), 16) * 100) / 255).toFixed(2)));
      return;
    }
    if (action === 'fill') return apply((next) => floodFill(next, at, ink, selection));
    if (action === 'pattern') return applyPattern();
    drag.current = {
      id,
      start: at,
      last: at,
      source: draft.current,
      tool: action,
      changed: false,
      working: action === 'marquee' || action === 'crop' ? undefined : cloneBitmap(bitmap),
    };
    setActive(true);
    move(at);
  }
  function finish(at: BitmapPoint) {
    const gesture = drag.current;
    if (!gesture) return;
    if (at.x !== gesture.last.x || at.y !== gesture.last.y) move(at);
    drag.current = undefined;
    setActive(false);
    setMarquee(undefined);
    if (!gesture.working) select(region(gesture.start, at));
    else if (gesture.changed) commit(gesture.working);
    else draw();
  }
  function choose(action: Tool) {
    if (busy || active) return;
    setTool(action);
    canvas.current?.focus({ preventScroll: true });
  }
  function swap() {
    setForeground(background);
    setBackground(foreground);
  }
  function zoomBy(inward: boolean) {
    const levels = inward ? zoomLevels : [...zoomLevels].reverse();
    setZoom(levels.find((n) => (inward ? n > scale : n < scale)) ?? levels[levels.length - 1]);
  }
  function keyboard(event: KeyboardEvent<HTMLElement>) {
    if (!event.currentTarget.contains(event.target as Node)) return;
    if (event.nativeEvent.isComposing || event.altKey || !visible) return;
    const key = event.key.toLowerCase(),
      command = event.metaKey || event.ctrlKey;
    const field =
      event.target instanceof HTMLElement &&
      event.target.closest('input:not([type="color"],[type="checkbox"]),textarea,select');
    // Keep text undo native and stop editing shortcuts reaching Charts or Stage.
    if (command && key === 's') {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) void save();
      return;
    }
    if (field) {
      event.stopPropagation();
      return;
    }
    if (key === 'tab') return;
    if (command && ['z', 'y', 'a', 'd'].includes(key)) {
      event.stopPropagation();
      event.preventDefault();
      if (!bitmap || busy || active || event.repeat) return;
      if (key === 'a') select({ x: 0, y: 0, width: bitmap.width, height: bitmap.height });
      else if (key === 'd') select();
      else undo(key === 'y' || event.shiftKey);
      return;
    }
    if (command || !bitmap || busy) return;
    if (key === 'escape') {
      event.preventDefault();
      event.stopPropagation();
      if (active) cancel();
      else select();
      return;
    }
    if (event.target === canvas.current) {
      const step = event.shiftKey ? 10 : 1;
      const at = cursor ?? { x: Math.floor(bitmap.width / 2), y: Math.floor(bitmap.height / 2) };
      if (key.startsWith('arrow')) {
        event.preventDefault();
        event.stopPropagation();
        if (!active || drag.current?.id === -1)
          move({
            x: clamp(
              at.x + step * (Number(key === 'arrowright') - Number(key === 'arrowleft')),
              0,
              bitmap.width - 1,
            ),
            y: clamp(
              at.y + step * (Number(key === 'arrowdown') - Number(key === 'arrowup')),
              0,
              bitmap.height - 1,
            ),
          });
        return;
      }
      if (key === 'enter' || key === ' ') {
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) return;
        if (drag.current?.id === -1) finish(at);
        else if (tool === 'crop' && selection) crop();
        else start(at, -1);
        return;
      }
    }
    const shortcut = (event.shiftKey ? 'Shift+' : '') + key.toUpperCase();
    const toolKey = toolKeys.find((t) => tools[t][2] === shortcut);
    if (toolKey || ['x', '[', ']', '+', '-', '='].includes(key)) {
      event.preventDefault();
      event.stopPropagation();
      if (active) return;
      if (toolKey) choose(toolKey);
      else if (key === 'x') swap();
      else if (key === '[' || key === ']')
        setSize(String(clamp(brushSize + (key === '[' ? -1 : 1), 1, 256)));
      else zoomBy(key !== '-');
    }
  }

  const saveLabel = changed
    ? 'Save a copy'
    : draft?.original
      ? 'Update Cast image'
      : 'Save to Cast';
  const saveDisabled = busy || !dirty || active;
  const caption = tools[tool][1];
  const uses = useMemo(() => studioCastSpriteUses(project), [project]);
  const sharedCount = draft?.original ? (uses.get(draft.original.castId)?.length ?? 0) : 0;
  return (
    <section
      data-studio-paint=""
      className="studio-paint"
      aria-label="Paint editor"
      onKeyDown={keyboard}
    >
      <header className="studio-paint-header">
        <button
          type="button"
          className="studio-paint-icon"
          title="New bitmap"
          aria-label="New bitmap"
          disabled={busy || active}
          onClick={() => requestOpen({})}
        >
          <FilePlus2 size={16} />
        </button>
        <select
          aria-label="Open Cast image"
          title="Open Cast image"
          disabled={busy || active || !images.length}
          value={image?.id ?? loading?.id ?? ''}
          onChange={(event) => requestOpen({ castId: event.currentTarget.value })}
        >
          <option value="" disabled>
            {draft ? draft.name : 'Open Cast image'}
          </option>
          {images.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.name}
            </option>
          ))}
        </select>
        {draft && (
          <>
            <button
              type="button"
              className="studio-paint-icon"
              title="Undo paint (Ctrl/Cmd+Z)"
              aria-label="Undo paint"
              disabled={busy || active || !draft.past.length}
              onClick={() => undo()}
            >
              <Undo2 size={15} />
            </button>
            <button
              type="button"
              className="studio-paint-icon"
              title="Redo paint (Ctrl/Cmd+Shift+Z)"
              aria-label="Redo paint"
              disabled={busy || active || !draft.future.length}
              onClick={() => undo(true)}
            >
              <Redo2 size={15} />
            </button>
            <button
              type="button"
              className="primary studio-paint-save"
              title={saveLabel}
              disabled={saveDisabled}
              aria-label={saveLabel}
              onClick={() => void save()}
            >
              <Save size={15} />
              <span>{saveLabel}</span>
            </button>
          </>
        )}
      </header>
      {confirm && (
        <div className="studio-paint-warning" role="alert">
          <span>Discard unsaved changes to {draft?.name}?</span>
          <button type="button" onClick={() => setConfirm(undefined)}>
            Keep editing
          </button>
          <button type="button" className="danger" onClick={() => open(confirm)}>
            Discard changes
          </button>
        </div>
      )}
      {error && (
        <div className="studio-paint-warning" role="alert">
          <span>{error}</span>
          <button type="button" aria-label="Dismiss Paint error" onClick={() => setError('')}>
            <X size={15} />
          </button>
        </div>
      )}
      {changed && dirty && !confirm && (
        <div className="studio-paint-warning" role="alert">
          <span>The Cast image changed. Save a copy to keep your work.</span>
          {image && (
            <button type="button" onClick={() => requestOpen({ castId: image.id })}>
              Reload Cast image
            </button>
          )}
        </div>
      )}
      {!draft && (
        <div className="studio-paint-start">
          {loading ? (
            <p role="status">Opening {loading.name}…</p>
          ) : opening ? (
            <NewBitmap
              disabled={busy}
              onCreate={(pixels, name) => {
                setDraft(startDraft(pixels, name));
                setOpening(undefined);
              }}
            />
          ) : (
            <div className="studio-paint-empty">
              <ImageIcon size={28} aria-hidden="true" />
              <h3>Paint a Cast image</h3>
              <p>Start on a transparent canvas or open an image from Cast.</p>
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() => requestOpen({})}
              >
                <Plus size={15} />
                Create new bitmap
              </button>
            </div>
          )}
        </div>
      )}
      {draft && bitmap && (
        <>
          <fieldset className="studio-paint-options" disabled={busy || active}>
            <strong>{caption}</strong>
            <label title="Foreground color" className="studio-paint-color">
              <input
                type="color"
                aria-label="Foreground color"
                value={foreground}
                onChange={(event) => setForeground(event.target.value)}
              />
            </label>
            <button
              type="button"
              className="studio-paint-icon"
              title="Swap colors (X)"
              aria-label="Swap colors"
              onClick={swap}
            >
              <ArrowLeftRight size={14} />
            </button>
            <label title="Background color" className="studio-paint-color">
              <input
                type="color"
                aria-label="Background color"
                value={background}
                onChange={(event) => setBackground(event.target.value)}
              />
            </label>
            <label>
              Size
              <input
                aria-label="Brush size (px)"
                type="number"
                min={1}
                max={256}
                value={size}
                onChange={(event) => setSize(event.target.value)}
                onBlur={() => setSize(String(brushSize))}
              />
            </label>
            <label>
              Opacity
              <input
                aria-label="Paint opacity (%)"
                type="number"
                min={0}
                max={100}
                step="any"
                value={opacity}
                onChange={(event) => setOpacity(event.target.value)}
                onBlur={() => setOpacity(String(clamp(Number(opacity), 0, 100)))}
              />{' '}
              %
            </label>
            {(tool === 'rectangle' || tool === 'ellipse') && (
              <label>
                <input
                  type="checkbox"
                  checked={filled}
                  onChange={(event) => setFilled(event.target.checked)}
                />
                Filled
              </label>
            )}
            {tool === 'pattern' && (
              <>
                <select
                  aria-label="Bitmap pattern"
                  value={pattern}
                  onChange={(event) => setPattern(event.target.value as BitmapPattern)}
                >
                  {Object.entries(patterns).map(([id, title]) => (
                    <option key={id} value={id}>
                      {title}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="studio-paint-icon"
                  title="Apply pattern"
                  aria-label="Apply pattern"
                  onClick={applyPattern}
                >
                  <Check size={16} />
                </button>
              </>
            )}
          </fieldset>
          <div className="studio-paint-main">
            <div className="studio-paint-tools" role="group" aria-label="Paint tools">
              {toolKeys.map((key) => {
                const [Icon, label, shortcut] = tools[key];
                return (
                  <button
                    type="button"
                    className="studio-paint-icon"
                    disabled={busy || active}
                    key={key}
                    aria-label={label}
                    aria-pressed={tool === key}
                    aria-keyshortcuts={shortcut || undefined}
                    title={shortcut ? `${label} (${shortcut})` : label}
                    onClick={() => choose(key)}
                  >
                    <Icon size={17} aria-hidden="true" />
                  </button>
                );
              })}
            </div>
            <div className="studio-paint-viewport" ref={viewport}>
              <div className="studio-paint-padding">
                <div
                  className="studio-paint-paper"
                  style={{ width: bitmap.width * scale, height: bitmap.height * scale }}
                >
                  <canvas
                    aria-label="Paint bitmap"
                    role="application"
                    aria-describedby={hintId}
                    tabIndex={busy ? -1 : 0}
                    ref={canvas}
                    width={bitmap.width}
                    height={bitmap.height}
                    data-tool={tool}
                    onBlur={() => {
                      if (drag.current?.id === -1) cancel();
                    }}
                    onPointerDown={(event) => {
                      if (busy || event.button !== 0 || !event.isPrimary || drag.current) return;
                      event.preventDefault();
                      event.currentTarget.focus({ preventScroll: true });
                      start(point(event), event.pointerId, event.altKey ? 'picker' : tool);
                      if (drag.current) event.currentTarget.setPointerCapture(event.pointerId);
                    }}
                    onPointerMove={(event) => {
                      const next = point(event);
                      if (cursor?.x === next.x && cursor.y === next.y) return;
                      if (drag.current?.id === event.pointerId) move(next);
                      else if (!drag.current && event.isPrimary) setCursor(next);
                    }}
                    onPointerUp={(event) => {
                      if (drag.current?.id === event.pointerId) finish(point(event));
                    }}
                    onPointerCancel={(event) => {
                      if (drag.current?.id === event.pointerId) cancel();
                    }}
                    onLostPointerCapture={(event) => {
                      if (drag.current?.id === event.pointerId) cancel();
                    }}
                  />
                  {reference && (
                    <img
                      aria-hidden="true"
                      alt=""
                      draggable={false}
                      src={`data:${reference.asset.mime};base64,${reference.asset.data}`}
                      style={{ opacity: onionAlpha / 100 }}
                    />
                  )}
                  {outline && (
                    <div
                      className="studio-paint-selection"
                      style={{
                        left: outline.x * scale,
                        top: outline.y * scale,
                        width: outline.width * scale,
                        height: outline.height * scale,
                      }}
                    />
                  )}
                  {cursor && (
                    <span
                      className="studio-paint-cursor"
                      style={{
                        left: (cursor.x + 0.5) * scale,
                        top: (cursor.y + 0.5) * scale,
                        width: Math.max(
                          4,
                          scale * (['brush', 'eraser'].includes(tool) ? brushSize : 1),
                        ),
                        height: Math.max(
                          4,
                          scale * (['brush', 'eraser'].includes(tool) ? brushSize : 1),
                        ),
                      }}
                    />
                  )}
                </div>
              </div>
            </div>
          </div>
          <fieldset className="studio-paint-adjustments" disabled={busy || active}>
            {selection && (
              <>
                <span>
                  {selection.width} × {selection.height}
                </span>
                <button
                  type="button"
                  className="studio-paint-icon"
                  aria-label="Crop selection"
                  title="Crop selection"
                  onClick={crop}
                >
                  <Crop size={15} />
                </button>
                <StudioPaintCopy
                  project={project}
                  bitmap={bitmap}
                  selection={selection}
                  name={image?.name ?? draft.name}
                  replacement={draft.original}
                  disabled={busy || active}
                  onSave={onSave}
                />
                <button
                  type="button"
                  className="studio-paint-icon"
                  aria-label="Deselect"
                  title="Deselect (Esc)"
                  onClick={() => select()}
                >
                  <X size={15} />
                </button>
              </>
            )}
            <select
              aria-label="Bitmap filter"
              value={filter}
              onChange={(event) => setFilter(event.target.value as BitmapFilter)}
            >
              {Object.entries(filters).map(([id, title]) => (
                <option key={id} value={id}>
                  {title}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="studio-paint-icon"
              aria-label="Apply filter"
              title="Apply filter"
              onClick={() => apply((next) => filterBitmap(next, filter, selection))}
            >
              <WandSparkles size={16} />
            </button>
            <Layers size={15} aria-hidden="true" />
            <select
              aria-label="Onion skin"
              title="Onion skin"
              value={reference?.id ?? ''}
              onChange={(event) => setOnion(event.target.value)}
            >
              <option value="">Onion skin off</option>
              {images
                .filter((entry) => entry.id !== image?.id)
                .map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
            </select>
            {reference && (
              <input
                type="range"
                min={1}
                max={100}
                value={onionAlpha}
                aria-label="Onion opacity (%)"
                onChange={(event) => setOnionAlpha(Number(event.target.value))}
              />
            )}
          </fieldset>
          <footer className="studio-paint-status">
            <span>
              {bitmap.width} × {bitmap.height} px
            </span>
            <span className="studio-paint-position">
              {cursor ? `X ${cursor.x} Y ${cursor.y}` : ''}
            </span>
            <span
              role="status"
              title={
                image
                  ? `Updating this image changes ${sharedCount} ${sharedCount === 1 ? 'sprite' : 'sprites'}`
                  : undefined
              }
            >
              <span>{saving ? 'Saving…' : dirty ? 'Unsaved' : notice || 'Saved'}</span>
              {image ? ` · ${sharedCount} ${sharedCount === 1 ? 'sprite' : 'sprites'}` : ''}
            </span>
            <button
              type="button"
              className="studio-paint-icon"
              aria-label="Zoom out"
              title="Zoom out"
              disabled={active || scale <= zoomLevels[0]}
              onClick={() => zoomBy(false)}
            >
              <Minus size={14} />
            </button>
            <button
              type="button"
              title="Actual size"
              aria-label="Actual size"
              disabled={active}
              onClick={() => setZoom(1)}
            >
              {Math.round(scale * 100)}%
            </button>
            <button
              type="button"
              className="studio-paint-icon"
              aria-label="Zoom in"
              title="Zoom in"
              disabled={active || scale >= 64}
              onClick={() => zoomBy(true)}
            >
              <Plus size={14} />
            </button>
            <button
              type="button"
              className="studio-paint-icon"
              aria-label="Fit bitmap"
              title="Fit bitmap"
              disabled={active}
              onClick={() => setZoom(undefined)}
            >
              <Maximize size={14} />
            </button>
          </footer>
          <span className="sr-only" id={hintId}>
            Use the arrow keys to move. Enter starts and ends a stroke or selection. Escape cancels.
            Paint changes stay in this window until saved to Cast.
          </span>
        </>
      )}
    </section>
  );
}
