import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import {
  Crosshair,
  Plus,
  FilePlus2,
  Save,
  Copy,
  PenTool,
  MousePointer2,
  Hand,
  Trash2,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  Maximize,
  Eye,
  EyeOff,
  Layers,
  RotateCcw,
  type LucideIcon,
} from 'lucide-react';
import type { StudioProjectV1, StudioVector, StudioVectorFill } from './document';
import { StudioDockPanelVisibility } from './StudioDock';
import type { StudioArtworkDrafts } from './paint-drafts';
import {
  sameVectorMember,
  type StudioVectorRequest,
  type VectorDraft,
  type StudioVectorResult,
  type VectorSave,
} from './vector-authoring';
import { StudioVectorCanvas } from './StudioVectorCanvas';
import {
  changeVectorPoint,
  deleteVectorPoints,
  shiftVectorPoints,
  replaceVectorPath,
  noVectorSelection,
  vectorFinishWarning,
  type VectorSnapshot,
  type VectorTool,
  type VectorSelection,
} from './vector-edit';
import { useStudioDraftSave } from './useStudioDraftSave';

type Props = {
  project?: StudioProjectV1;
  request?: StudioVectorRequest;
  disabled: boolean;
  cache: StudioArtworkDrafts<VectorDraft>;
  diagramId: string;
  onDirty: (dirty: boolean) => void;
  onSave: (draft: VectorDraft, mode: VectorSave) => Promise<StudioVectorResult>;
  frame: number;
};
import './vector-panel.css';
const tools = [
  ['pen', PenTool, 'Pen', 'P'],
  ['select', MousePointer2, 'Select points', 'V'],
  ['hand', Hand, 'Hand', 'H'],
  ['pivot', Crosshair, 'Registration point', 'R'],
] as const;

const blankContent: StudioVector = {
  kind: 'vector',
  intrinsicSize: { widthPx: 320, heightPx: 240 },
  paths: [],
  stroke: '#174d4d',
  strokeWidthPx: 2,
  fill: { kind: 'solid', color: '#82d4ba' },
};

function newDraft(project?: StudioProjectV1): VectorDraft {
  const names = new Set(project?.cast.map((m) => m.name));
  let n = 1;
  while (names.has('Vector ' + n)) n++;
  return { name: 'Vector ' + n, content: blankContent };
}

function Icon({
  label,
  icon: Svg,
  action,
  pressed,
  disabled,
  hint,
}: {
  label: string;
  icon: LucideIcon;
  action: () => void;
  pressed?: boolean;
  disabled?: boolean;
  hint?: string;
}) {
  return (
    <button
      type="button"
      className="vector-icon"
      title={hint ?? label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={action}
    >
      <Svg aria-hidden="true" size={16} />
    </button>
  );
}

const zero = { x: 0, y: 0 };
const all = (n: number) => Array.from({ length: n }, (_, i) => i);
const start = (content: StudioVector): VectorSelection => ({
  path: content.paths.length ? 0 : -1,
  points: [],
});
type History = { past: VectorSnapshot[]; future: VectorSnapshot[] };
const reset: History = { past: [], future: [] };

export default function StudioVectorPanel({
  project,
  request,
  disabled,
  cache,
  diagramId,
  onDirty,
  onSave,
  frame,
}: Props) {
  const visible = useContext(StudioDockPanelVisibility);
  const [initial] = useState(() => newDraft(project));
  const [draft, setDraft] = useState<VectorDraft>(() => cache.get(diagramId) ?? initial);
  const [baseline, setBaseline] = useState(initial);
  const [selection, pick] = useState(() => start(draft.content));
  const [history, setHistory] = useState(reset);
  const [tool, setTool] = useState<VectorTool>('pen');
  const [space, setSpace] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState(zero);
  const [preview, setPreview] = useState(false);
  const [warning, warn] = useState('');
  const [status, notify] = useState('');
  const [confirm, setConfirm] = useState<StudioVectorRequest>();
  const handled = useRef<StudioVectorRequest>(undefined);
  const panel = useRef<HTMLDivElement>(null);
  const guard = useStudioDraftSave('The vector shape could not be saved.');
  const { content, original, spriteId } = draft;
  const current = { content, selection };
  const dirty = original
    ? content !== original.content || draft.name !== original.name
    : content !== baseline.content || draft.name !== baseline.name;
  const busy = disabled || guard.saving || !visible;
  const path = content.paths[selection.path];
  const vertices = path?.vertices;
  const count = selection.points.length;
  const index = selection.points[0];
  const point = count === 1 ? vertices?.[index] : undefined;
  const uses = original ? (project?.sprites.filter((s) => s.castId === original.id) ?? []) : [];
  const sprite = uses.find((s) => s.id === spriteId);
  const fresh = original && project?.cast.find((m) => m.id === original.id);
  const stale = !!original && !sameVectorMember(fresh, original);
  const reason = vectorFinishWarning(content);
  const canSave = !busy && !confirm && !reason && !!draft.name.trim();
  const canCopy = canSave && !!original;
  const detach = sprite && !sprite.locked && !stale ? sprite : undefined;
  const [keyboardSave, requestSave] = useState(false);
  useLayoutEffect(() => {
    // Number inputs commit on blur. Let the updated draft render before reading it.
    if (!keyboardSave) return;
    requestSave(false);
    save('save');
  }, [keyboardSave]);
  const fit = () => {
    setZoom(1);
    setPan(zero);
  };
  const scale = (more: boolean) =>
    setZoom((z) => Math.max(0.25, Math.min(16, z * (more ? 1.5 : 1 / 1.5))));
  function clear() {
    warn('');
    guard.clearError();
    notify('');
  }
  function focus() {
    panel.current
      ?.querySelector<SVGSVGElement>('svg[role="application"]')
      ?.focus({ preventScroll: true });
  }
  function switchTool(next: VectorTool) {
    setTool(next);
    setPreview(false);
    focus();
  }
  function load(target: StudioVectorRequest) {
    const member = target.castId && project?.cast.find((m) => m.id === target.castId);
    if (target.castId && (!member || member.content.kind !== 'vector')) {
      warn('This vector shape is no longer available.');
      return;
    }
    const next: VectorDraft =
      member && member.content.kind === 'vector'
        ? {
            name: member.name,
            original: { ...member, content: member.content },
            content: member.content,
            spriteId: target.spriteId,
          }
        : newDraft(project);
    setDraft(next);
    setBaseline(next);
    pick(start(next.content));
    setHistory(reset);
    setConfirm(undefined);
    fit();
    clear();
    switchTool(next.original ? 'select' : 'pen');
  }
  function open(target: StudioVectorRequest) {
    if (target.castId && target.castId === original?.id && !stale) {
      setDraft({ ...draft, spriteId: target.spriteId });
      setConfirm(undefined);
      focus();
      return;
    }
    if (dirty) setConfirm(target);
    else load(target);
  }
  useLayoutEffect(() => {
    cache.update(diagramId, dirty ? draft : undefined);
    onDirty(dirty);
  }, [cache, diagramId, onDirty, draft, dirty]);
  useEffect(() => {
    if (!visible || guard.saving) return;
    if (request && request !== handled.current) {
      handled.current = request;
      open(request);
    } else if (!dirty && stale && !confirm) {
      load(fresh?.content.kind === 'vector' ? { castId: fresh.id, spriteId: sprite?.id } : {});
    }
  }, [visible, request, guard.saving, dirty, stale, fresh, confirm]);
  function show(next: VectorSnapshot) {
    setDraft({ ...draft, content: next.content });
    pick(next.selection);
    clear();
  }
  function commit(next: VectorSnapshot) {
    if (busy || confirm) return;
    if (next.content !== content)
      setHistory({ past: [...history.past.slice(-79), current], future: [] });
    show(next);
  }
  function update(next: StudioVector) {
    commit({ content: next, selection });
  }
  function undo(redo = false) {
    const { past, future } = history;
    const next = redo ? future.at(-1) : past.at(-1);
    if (!next || busy || confirm) return;
    setHistory(
      redo
        ? { past: [...past, current], future: future.slice(0, -1) }
        : { past: past.slice(0, -1), future: [...future, current] },
    );
    show(next);
  }
  function closePath() {
    if (!path || path.vertices.length < 3) return;
    update(replaceVectorPath(content, selection.path, { ...path, closed: !path.closed }));
  }
  function finish() {
    if (path && path.vertices.length === 1) {
      warn('Add a second point or delete this path.');
      return;
    }
    pick(noVectorSelection);
    switchTool('pen');
  }
  function save(mode: VectorSave) {
    if (!canSave || (mode === 'copy' ? !canCopy : stale)) return;
    clear();
    void guard.save(
      async () => {
        const result = await onSave(
          mode === 'copy' ? { ...draft, spriteId: detach?.id } : draft,
          mode,
        );
        const { original } = result;
        const next = {
          name: original.name,
          content: original.content,
          original,
          spriteId: result.spriteId ?? (mode === 'copy' ? undefined : draft.spriteId),
        };
        setDraft(next);
        setHistory(reset);
        notify(
          mode === 'place'
            ? 'Placed at frame ' + frame
            : mode === 'copy'
              ? 'Saved a separate copy'
              : 'Saved to Cast',
        );
      },
      () => {},
    );
  }
  function keyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (!visible || e.nativeEvent.isComposing) return;
    if (e.key === 'Tab') return;
    const key = e.key.toLowerCase(),
      command = e.ctrlKey || e.metaKey;
    e.stopPropagation();
    if (command && key === 's') {
      e.preventDefault();
      if (e.repeat) return;
      if (e.target instanceof HTMLInputElement && e.target.type === 'number') {
        if (e.target.getAttribute('aria-invalid') === 'true') {
          warn('Enter a number within the allowed range before saving.');
          e.target.reportValidity();
          return;
        }
        e.target.blur();
        requestSave(true);
      } else save('save');
      return;
    }
    if (e.target instanceof HTMLElement && e.target.closest('input,textarea,select')) return;
    if (busy || confirm) return;
    if (command && ['z', 'y', 'a', '+', '=', '-', '0'].includes(key)) {
      e.preventDefault();
      if (key === 'z' || key === 'y') undo(e.shiftKey || key === 'y');
      else if (key === 'a' && path) pick({ ...selection, points: all(path.vertices.length) });
      else if (key === '0') fit();
      else if (key !== 'a') scale(key !== '-');
      return;
    }
    if (command || e.altKey) return;
    const chosen = tools.find((t) => t[3].toLowerCase() === key);
    if (chosen) {
      e.preventDefault();
      switchTool(chosen[0]);
      return;
    }
    if (key === 'escape') {
      setPreview(false);
      pick(noVectorSelection);
      return;
    }
    if (e.target instanceof HTMLElement && e.target.closest('button')) return;
    if (key === ' ') {
      e.preventDefault();
      setSpace(true);
      return;
    }
    if (preview) return;
    if (key === 'enter') {
      e.preventDefault();
      finish();
    }
    if (key === 'backspace' || key === 'delete') {
      e.preventDefault();
      commit(deleteVectorPoints(current));
    }
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      commit(
        shiftVectorPoints(current, {
          x: key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0,
          y: key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0,
        }),
      );
    }
  }
  const setSize = (key: 'widthPx' | 'heightPx', n: number) => {
    update({ ...content, intrinsicSize: { ...content.intrinsicSize, [key]: n } });
    fit();
  };
  const pivot = content.regPoint ?? { x: 0.5, y: 0.5 };
  const baseHint =
    tool === 'pen'
      ? 'Click the first point to close. Enter finishes an open path.'
      : tool === 'select'
        ? 'Drag points or handles. Shift adds points. Alt/Option makes a curve.'
        : tool === 'pivot'
          ? 'Click the canvas to pin the artwork to a new point.'
          : 'Drag to pan. Use Fit to return.';
  return (
    <div
      ref={panel}
      className="vector-panel"
      onKeyDown={keyDown}
      onBlur={() => setSpace(false)}
      onKeyUp={(e) => {
        if (e.key === ' ') {
          setSpace(false);
          e.stopPropagation();
        }
      }}
    >
      <fieldset disabled={busy || !!confirm} className="vector-file">
        <Icon label="New vector" icon={FilePlus2} action={() => open({})} />
        <input
          aria-label="Vector name"
          value={draft.name}
          onChange={(e) => {
            setDraft({ ...draft, name: e.target.value });
            clear();
          }}
        />
        <span className="vector-uses">
          {dirty
            ? 'Edited'
            : original
              ? uses.length + ' ' + (uses.length === 1 ? 'sprite' : 'sprites')
              : 'New'}
        </span>
        <Icon
          label="Undo vector edit"
          icon={Undo2}
          disabled={!history.past.length}
          action={() => undo()}
        />
        <Icon
          label="Redo vector edit"
          icon={Redo2}
          disabled={!history.future.length}
          action={() => undo(true)}
        />
        {original && (
          <Icon
            label="Save as separate copy"
            icon={Copy}
            disabled={!canCopy}
            hint={detach ? 'Copy for ' + detach.name : 'Copy in Cast'}
            action={() => save('copy')}
          />
        )}
        <button
          type="button"
          className="primary"
          aria-label="Save to Cast"
          disabled={!canSave || stale || !dirty}
          onClick={() => save('save')}
        >
          <Save size={15} /> Save to Cast
        </button>
        <Icon
          label="Save and place on Score"
          icon={Layers}
          disabled={!canSave || stale}
          hint={'Save and place at frame ' + frame}
          action={() => save('place')}
        />
      </fieldset>
      {confirm && (
        <div role="alert" className="vector-confirm">
          <span>Discard changes to {draft.name || 'this shape'}?</span>
          <button
            type="button"
            onClick={() => {
              setConfirm(undefined);
              focus();
            }}
          >
            Keep editing
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirm(undefined);
              load(confirm);
            }}
          >
            Discard and open
          </button>
        </div>
      )}
      <div className="vector-main" inert={busy || !!confirm}>
        <div className="vector-tools" role="toolbar" aria-label="Vector tools">
          {tools.map(([id, IconType, title, key]) => (
            <Icon
              key={id}
              label={title}
              icon={IconType}
              pressed={tool === id && !preview}
              hint={title + ' (' + key + ')'}
              action={() => switchTool(id)}
            />
          ))}
          <span />
          <Icon label="New path" icon={Plus} action={finish} />
          <Icon
            label="Delete points"
            icon={Trash2}
            disabled={!count}
            action={() => commit(deleteVectorPoints(current))}
          />
          <Icon
            label="Preview artwork"
            pressed={preview}
            icon={preview ? EyeOff : Eye}
            action={() => {
              setPreview(!preview);
              focus();
            }}
          />
          <span />
          <Icon label="Zoom in" icon={ZoomIn} action={() => scale(true)} disabled={zoom >= 16} />
          <Icon
            label="Zoom out"
            icon={ZoomOut}
            action={() => scale(false)}
            disabled={zoom <= 0.25}
          />
          <Icon label="Fit vector" icon={Maximize} action={fit} />
        </div>
        <StudioVectorCanvas
          value={current}
          tool={space ? 'hand' : tool}
          disabled={busy || !!confirm}
          preview={preview}
          pan={pan}
          setPan={setPan}
          zoom={zoom}
          onZoom={scale}
          warn={warn}
          commit={commit}
          pick={pick}
        />
        <div className="vector-properties">
          <section>
            <h4>
              Canvas <small>px</small>
            </h4>
            <div className="vector-pair">
              <NumberInput
                name="Canvas width"
                text="W"
                value={content.intrinsicSize.widthPx}
                min={1}
                max={32768}
                set={(n) => setSize('widthPx', n)}
              />
              <NumberInput
                name="Canvas height"
                text="H"
                value={content.intrinsicSize.heightPx}
                min={1}
                max={32768}
                set={(n) => setSize('heightPx', n)}
              />
            </div>
            {tool === 'pivot' && (
              <>
                <h4>
                  Registration{' '}
                  <Icon
                    label="Center registration"
                    icon={RotateCcw}
                    action={() => {
                      const { regPoint, ...rest } = content;
                      update(rest);
                    }}
                  />
                </h4>
                <div className="vector-pair">
                  {(['x', 'y'] as const).map((axis) => (
                    <NumberInput
                      key={axis}
                      text={axis.toUpperCase()}
                      name={'Registration ' + axis.toUpperCase() + ' (%)'}
                      value={pivot[axis] * 100}
                      set={(n) => update({ ...content, regPoint: { ...pivot, [axis]: n / 100 } })}
                      min={-800}
                      max={900}
                    />
                  ))}
                </div>
              </>
            )}
            <h4>
              Path <small>{vertices?.length ?? 0} points</small>
            </h4>
            <div className="vector-row">
              <select
                aria-label="Active path"
                value={selection.path}
                onChange={(e) => {
                  pick({ path: Number(e.target.value), points: [] });
                  switchTool('select');
                }}
              >
                <option value="-1">New path</option>
                {content.paths.map((p, i) => (
                  <option key={i} value={i}>
                    Path {i + 1}
                  </option>
                ))}
              </select>
              <label className="vector-check">
                <input
                  type="checkbox"
                  checked={path?.closed ?? false}
                  disabled={!path || path.vertices.length < 3}
                  onChange={closePath}
                />{' '}
                Closed
              </label>
            </div>
            {point && (
              <div className="vector-pair">
                {(['x', 'y'] as const).map((axis) => (
                  <NumberInput
                    key={axis}
                    text={axis.toUpperCase()}
                    name={'Point ' + axis.toUpperCase()}
                    value={point[axis]}
                    set={(n) => commit(changeVectorPoint(current, index, { ...point, [axis]: n }))}
                    min={-32768}
                    max={32768}
                  />
                ))}
              </div>
            )}
            {count > 1 && <small>{count} points selected</small>}
          </section>
          <VectorPaint content={content} update={update} />
          {original && (
            <p className="vector-sharing">
              {detach
                ? 'Save as separate copy links only ' + detach.name + ' to the copy.'
                : 'Save as separate copy keeps all sprites linked to their current originals.'}
              {!stale && uses.length > 0 && ' Save to Cast updates every placement.'}
            </p>
          )}
        </div>
      </div>
      <div className="vector-footer">
        {guard.error || warning || stale ? (
          <p role="alert" tabIndex={-1} ref={guard.alert}>
            {guard.error || warning || 'The original changed. Reopen it or save a separate copy.'}
          </p>
        ) : (
          <span role="status">
            {status || (reason && content.paths.length ? reason : baseHint)}
          </span>
        )}
        {dirty && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              setConfirm({
                castId: fresh?.content.kind === 'vector' ? fresh.id : undefined,
                spriteId: sprite?.id,
              })
            }
          >
            Discard
          </button>
        )}
      </div>
    </div>
  );
}

function NumberInput({
  name,
  text,
  value,
  min,
  max,
  set,
  integer = false,
}: {
  name: string;
  text: string;
  value: number;
  min: number;
  max: number;
  set: (n: number) => void;
  integer?: boolean;
}) {
  const [field, edit] = useState<string>();
  const shown = field ?? String(+value.toFixed(3));
  const valid =
    shown !== '' &&
    Number(shown) >= min &&
    Number(shown) <= max &&
    (!integer || Number.isInteger(Number(shown)));
  function apply() {
    if (field !== undefined && valid && Number(field) !== value) set(Number(field));
    edit(undefined);
  }
  return (
    <label className="vector-numeric">
      {text}
      <input
        type="number"
        step={integer ? 1 : 'any'}
        aria-label={name}
        value={shown}
        min={min}
        max={max}
        aria-invalid={!valid}
        onChange={(e) => edit(e.target.value)}
        onBlur={apply}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            edit(undefined);
            e.stopPropagation();
          }
        }}
      />
    </label>
  );
}
function ColorInput({
  name,
  value,
  set,
}: {
  name: string;
  value: string;
  set: (s: string) => void;
}) {
  return (
    <input
      type="color"
      aria-label={name}
      title={name}
      value={value.toLowerCase()}
      onChange={(e) => set(e.target.value)}
    />
  );
}

function VectorPaint({
  content,
  update,
}: {
  content: StudioVector;
  update: (v: StudioVector) => void;
}) {
  const { fill } = content;
  const change = (next: StudioVectorFill) => update({ ...content, fill: next });
  function kind(next: StudioVectorFill['kind']) {
    if (next === 'none') return change({ kind: next });
    const color =
      fill.kind === 'none' ? '#82d4ba' : fill.kind === 'solid' ? fill.color : fill.start;
    if (next === 'solid') return change({ kind: next, color });
    change(
      'start' in fill
        ? { ...fill, kind: next }
        : {
            kind: next,
            start: color,
            end: '#166479',
            angle: 0,
            cycles: 1,
            spread: 100,
            offsetX: 0,
            offsetY: 0,
          },
    );
  }
  return (
    <section>
      <h4>
        Stroke <small>px</small>
      </h4>
      <div className="vector-row">
        <ColorInput
          name="Stroke color"
          value={content.stroke}
          set={(stroke) => update({ ...content, stroke })}
        />
        <NumberInput
          name="Stroke width"
          text="Width"
          value={content.strokeWidthPx}
          min={0}
          max={64}
          set={(strokeWidthPx) => update({ ...content, strokeWidthPx })}
        />
      </div>
      <h4>
        Fill <small>Closed paths</small>
      </h4>
      <div className="vector-row">
        <select
          aria-label="Fill type"
          value={fill.kind}
          onChange={(e) => kind(e.target.value as StudioVectorFill['kind'])}
        >
          <option value="none">None</option>
          <option value="solid">Solid</option>
          <option value="linear">Linear</option>
          <option value="radial">Radial</option>
        </select>
        {fill.kind === 'solid' && (
          <ColorInput
            name="Fill color"
            value={fill.color}
            set={(color) => change({ ...fill, color })}
          />
        )}
      </div>
      {'start' in fill && (
        <>
          <div className="vector-row">
            <ColorInput
              name="Gradient start"
              value={fill.start}
              set={(start) => change({ ...fill, start })}
            />
            <span
              className="vector-ramp"
              style={{
                background: 'linear-gradient(to right,' + fill.start + ',' + fill.end + ')',
              }}
            />
            <ColorInput
              name="Gradient end"
              value={fill.end}
              set={(end) => change({ ...fill, end })}
            />
          </div>
          <div className="vector-pair">
            <NumberInput
              name="Gradient cycles"
              text="Cycles"
              min={1}
              max={16}
              integer
              value={fill.cycles}
              set={(cycles) => change({ ...fill, cycles })}
            />
            <NumberInput
              name="Gradient spread (%)"
              text="Spread %"
              min={1}
              max={100}
              value={fill.spread}
              set={(spread) => change({ ...fill, spread })}
            />
            <NumberInput
              name="Gradient offset X (%)"
              text="Offset X %"
              min={-100}
              max={100}
              value={fill.offsetX}
              set={(offsetX) => change({ ...fill, offsetX })}
            />
            <NumberInput
              name="Gradient offset Y (%)"
              text="Offset Y %"
              min={-100}
              max={100}
              value={fill.offsetY}
              set={(offsetY) => change({ ...fill, offsetY })}
            />
            {fill.kind === 'linear' && (
              <NumberInput
                name="Gradient angle"
                text="Angle °"
                min={-360}
                max={360}
                value={fill.angle}
                set={(angle) => change({ ...fill, angle })}
              />
            )}
          </div>
        </>
      )}
    </section>
  );
}
