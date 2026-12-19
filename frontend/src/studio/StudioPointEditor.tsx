import { Check, Crosshair, RotateCcw, X } from 'lucide-react';
import { useId, useState } from 'react';
import {
  studioRegistrationLimits,
  type StudioAssetV1,
  type StudioRegistrationPoint,
} from './document';
import './point-editor.css';

type Point = StudioRegistrationPoint;
type Draft = { base: string; x?: string; y?: string };
const center = { x: 0.5, y: 0.5 };
const { min, max } = studioRegistrationLimits;
const presets = [
  'Top left',
  'Top center',
  'Top right',
  'Middle left',
  'Center',
  'Middle right',
  'Bottom left',
  'Bottom center',
  'Bottom right',
];
const format = (n: number) => String(+n.toFixed(8));

interface PointEditorProps {
  /** Only the Cast editor shows the original in native pixel coordinates. */
  asset?: StudioAssetV1;
  name?: string;
  bitmapId?: string;
  value?: Point;
  inherited?: Point;
  disabled?: boolean;
  onSave: (point: Point | null) => void | Promise<void>;
}

export function StudioPointEditor({
  asset,
  name,
  bitmapId,
  value,
  inherited,
  disabled,
  onSave,
}: PointEditorProps) {
  const [draft, setDraft] = useState<Draft>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const hint = useId();
  const label = asset ? 'Registration point' : 'Pivot';
  const reset = asset
    ? 'Reset registration point to center'
    : bitmapId
      ? 'Use Cast registration point'
      : 'Use default pivot';
  const base = [asset?.id ?? bitmapId, value?.x, value?.y, inherited?.x, inherited?.y].join('/');
  const stale = draft && !saving && draft.base !== base;
  const busy = !!(disabled || saving || stale);
  const size = asset ? { x: asset.widthPx, y: asset.heightPx } : { x: 100, y: 100 };
  const saved = value ?? inherited ?? center;
  // Keep the unedited axis at full precision even when the displayed value is rounded.
  const coordinate = (axis: keyof Point) => {
    const text = draft?.[axis];
    return text === undefined ? saved[axis] : text === '' ? NaN : Number(text) / size[axis];
  };
  const x = coordinate('x'),
    y = coordinate('y');
  const valid = x >= min && x <= max && y >= min && y <= max;
  const outside = x < 0 || y < 0 || x > 1 || y > 1;
  const discard = () => {
    setDraft(undefined);
    setError('');
  };
  const edit = (changes: Partial<Record<keyof Point, string>>) => {
    setDraft({ base, ...draft, ...changes });
    setError('');
  };
  const choose = (px: number, py: number) => edit({ x: format(px), y: format(py) });
  async function save(next: Point | null) {
    if (busy) return;
    if (!next && !value) return discard();
    setSaving(true);
    setError('');
    try {
      await onSave(next);
      discard();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The point could not be saved.');
    } finally {
      setSaving(false);
    }
  }
  const action = asset ? 'Save registration point' : 'Save pivot';
  return (
    <form
      className={asset ? 'studio-point studio-cast-content-editor' : 'studio-point'}
      aria-label={label}
      onSubmit={(event) => {
        event.preventDefault();
        if (valid && draft) void save(asset && x === 0.5 && y === 0.5 ? null : { x, y });
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && draft && !saving) {
          event.preventDefault();
          event.stopPropagation();
          discard();
        }
      }}
    >
      {asset && <h3>{name}</h3>}
      <div className="studio-point-heading">
        <Crosshair size={15} aria-hidden="true" />
        <strong>{label}</strong>
        {!asset && (
          <small>{value ? 'Sprite override' : bitmapId ? 'From Cast' : 'Default center'}</small>
        )}
      </div>
      {asset && (
        <>
          <p id={hint}>
            Click the image or use the arrow keys to set the fixed point. Press Enter on the image
            to center it. Sprites with their own pivot keep it.
          </p>
          <button
            type="button"
            className="studio-point-preview"
            disabled={busy}
            style={{ width: `min(100%, ${(14 * size.x) / size.y}rem)` }}
            aria-label="Set registration point on image"
            aria-describedby={hint}
            onClick={(event) => {
              if (!event.detail) return choose(size.x / 2, size.y / 2);
              const rect = event.currentTarget.getBoundingClientRect();
              choose(
                Math.round(((event.clientX - rect.left) * size.x) / rect.width),
                Math.round(((event.clientY - rect.top) * size.y) / rect.height),
              );
            }}
            onKeyDown={(event) => {
              const horizontal =
                Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
              const vertical = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp');
              if (!horizontal && !vertical) return;
              event.preventDefault();
              event.stopPropagation();
              const step = event.shiftKey ? 10 : 1;
              const move = (pos: number, delta: number, n: number) =>
                Math.max(min * n, Math.min(max * n, (valid ? pos : 0.5) * n + delta * step));
              choose(move(x, horizontal, size.x), move(y, vertical, size.y));
            }}
          >
            <img src={`data:${asset.mime};base64,${asset.data}`} alt="" draggable={false} />
            {valid && !outside && (
              <Crosshair
                size={24}
                aria-hidden="true"
                style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
              />
            )}
          </button>
          <p>
            {size.x} × {size.y} px{valid && outside ? ' · Point outside image' : ''}
          </p>
        </>
      )}
      <div className={asset ? 'studio-point-coordinates' : 'studio-point-pivot'}>
        {!asset && (
          <div className="studio-point-presets" role="group" aria-label="Pivot presets">
            {presets.map((title, index) => {
              const px = (index % 3) / 2,
                py = Math.floor(index / 3) / 2;
              return (
                <button
                  type="button"
                  key={title}
                  aria-label={title}
                  title={title}
                  disabled={busy}
                  aria-pressed={x === px && y === py}
                  onClick={() => choose(px * 100, py * 100)}
                />
              );
            })}
          </div>
        )}
        {(['x', 'y'] as const).map((axis) => {
          const unit = asset ? 'px' : '%';
          const title = axis.toUpperCase();
          return (
            <label key={axis}>
              <span>
                {title} ({unit})
              </span>
              <input
                type="number"
                step="any"
                min={min * size[axis]}
                max={max * size[axis]}
                disabled={busy}
                aria-label={`${asset ? 'Registration' : 'Pivot'} ${title} (${unit})`}
                value={draft?.[axis] ?? format(saved[axis] * size[axis])}
                onChange={(event) => edit({ [axis]: event.currentTarget.value })}
              />
            </label>
          );
        })}
      </div>
      {!asset && (
        <p>
          {bitmapId
            ? 'This point stays at the center of the saved box.'
            : 'Rotate, flip, skew and scale around this point.'}
        </p>
      )}
      {stale ? (
        <p role="alert">The saved point changed. Discard this draft to review it.</p>
      ) : !valid ? (
        <p role="alert">
          {asset
            ? `Use X from ${min * size.x} to ${max * size.x} and Y from ${min * size.y} to ${max * size.y} px.`
            : `Enter both percentages from ${min * 100} to ${max * 100}.`}
        </p>
      ) : (
        error && <p role="alert">{error}</p>
      )}
      <div className="studio-point-actions">
        <button
          type="button"
          className="studio-action-icon"
          disabled={busy || (!value && !draft)}
          title={reset}
          aria-label={reset}
          onClick={() => void save(null)}
        >
          <RotateCcw size={15} aria-hidden="true" />
        </button>
        {(draft || error) && (
          <button
            type="button"
            className="studio-action-icon"
            disabled={saving}
            aria-label="Discard point draft"
            title="Discard point draft"
            onClick={discard}
          >
            <X size={15} aria-hidden="true" />
          </button>
        )}
        <button
          type="submit"
          className="primary"
          disabled={busy || !valid || !draft}
          aria-label={action}
        >
          <Check size={14} aria-hidden="true" /> {asset ? 'Save point' : action}
        </button>
      </div>
    </form>
  );
}
