import { CopyPlus } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import type { StudioCastReplacement } from '../storage/workspace';
import {
  copyBitmap,
  createBitmap,
  cropBitmap,
  decodeBitmapPng,
  type BitmapRect,
  type StudioBitmap,
} from './bitmap';
import {
  studioCastOriginalKey,
  studioRegistrationLimits,
  type StudioProjectV1,
  type StudioRegistrationPoint,
} from './document';
import './paint-copy.css';

interface CopyProps {
  project?: StudioProjectV1;
  bitmap: StudioBitmap;
  selection: BitmapRect;
  name: string;
  replacement?: StudioCastReplacement;
  disabled: boolean;
  onSave: (
    bitmap: StudioBitmap,
    name: string,
    replacement?: StudioCastReplacement,
    regPoint?: StudioRegistrationPoint,
  ) => Promise<StudioCastReplacement>;
}

export function StudioPaintCopy(props: CopyProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="studio-paint-icon"
        title="Copy selection to Cast"
        aria-label="Copy selection to Cast"
        disabled={props.disabled}
        onClick={() => setOpen(true)}
      >
        <CopyPlus size={16} aria-hidden="true" />
      </button>
      {open &&
        createPortal(<CopySelection {...props} close={() => setOpen(false)} />, document.body)}
    </>
  );
}

function CopySelection({
  project,
  selection,
  bitmap,
  name,
  replacement,
  onSave,
  disabled,
  close,
}: CopyProps & { close: () => void }) {
  const { width, height, x, y } = selection;
  const [label, setLabel] = useState(name + ' copy');
  const [maskId, setMaskId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);
  const content =
    replacement && studioCastOriginalKey(project, replacement.castId) === replacement.originalKey
      ? project?.cast.find((member) => member.id === replacement.castId)?.content
      : undefined;
  const pin = content?.kind === 'asset' ? content.regPoint : undefined;
  const [keepPoint, setKeepPoint] = useState(!!pin);
  const point = keepPoint
    ? {
        x: ((pin?.x ?? 0.5) * bitmap.width - x) / width,
        y: ((pin?.y ?? 0.5) * bitmap.height - y) / height,
      }
    : undefined;
  const outOfBounds =
    point &&
    [point.x, point.y].some(
      (value) => value < studioRegistrationLimits.min || value > studioRegistrationLimits.max,
    );
  const assets = new Map(project?.assets.map((asset) => [asset.id, asset]));
  const masks =
    project?.cast.flatMap((member) => {
      const asset =
        member.content.kind === 'asset' ? assets.get(member.content.assetId) : undefined;
      return asset?.mime === 'image/png' &&
        ((asset.widthPx === width && asset.heightPx === height) ||
          (asset.widthPx === bitmap.width && asset.heightPx === bitmap.height))
        ? [{ id: member.id, name: member.name, asset }]
        : [];
    }) ?? [];
  const mask = masks.find((entry) => entry.id === maskId)?.asset;
  const [copy, setCopy] = useState<StudioBitmap>();

  useLayoutEffect(() => {
    setCopy(undefined);
    const context = canvas.current?.getContext('2d');
    context?.clearRect(0, 0, width, height);
    setError('');
    try {
      if (maskId && !mask) throw new Error('The mask changed. Select another image.');
      const region = cropBitmap(bitmap, { x, y, width, height });
      let result = region;
      if (mask) {
        const alpha = decodeBitmapPng(mask);
        result = createBitmap(width, height);
        copyBitmap(
          result,
          region,
          { x: 0, y: 0 },
          alpha.width === width && alpha.height === height
            ? alpha
            : cropBitmap(alpha, { x, y, width, height }),
        );
      }
      context?.putImageData(new ImageData(result.data, width, height), 0, 0);
      setCopy(result);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'The selection could not be copied.');
    }
  }, [bitmap, x, y, width, height, maskId, mask]);
  const blocked =
    !copy || saving || disabled || !label.trim() || !!outOfBounds || (!!maskId && !mask);

  return (
    <Modal title="Copy selection to Cast" close={close} dismissible={!saving}>
      <form
        className="studio-paint-copy"
        onSubmit={async (event) => {
          event.preventDefault();
          if (blocked || !copy) return;
          setSaving(true);
          try {
            await onSave(copy, label.trim(), undefined, point);
            close();
          } catch (issue) {
            setSaving(false);
            setError(issue instanceof Error ? issue.message : 'Could not save this copy.');
          }
        }}
      >
        <canvas ref={canvas} width={width} height={height} aria-label="Selection preview" />
        <p>
          {width} × {height} px · Creates a new PNG. The original and your draft stay unchanged.
        </p>
        <Field title="Copy name">
          <input
            required
            data-modal-initial-focus
            value={label}
            disabled={saving}
            onChange={(event) => setLabel(event.target.value)}
          />
        </Field>
        <Field title="Alpha mask">
          <select
            value={maskId}
            disabled={saving}
            onChange={(event) => setMaskId(event.target.value)}
          >
            <option value="">No mask</option>
            {masks.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
        </Field>
        <p>
          Use a Cast PNG the size of the selection or the whole image. Transparent pixels hide the
          matching area.
        </p>
        <label className="check-field">
          <input
            type="checkbox"
            checked={keepPoint}
            disabled={saving}
            onChange={(event) => setKeepPoint(event.target.checked)}
          />
          Keep original registration point
        </label>
        {outOfBounds && (
          <p role="alert">
            This point is too far outside the copy. Enlarge the selection or clear the checkbox to
            center it.
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={blocked}>
          {saving ? 'Saving…' : 'Create Cast copy'}
        </button>
      </form>
    </Modal>
  );
}
