import { useEffect, useMemo, useState } from 'react';
import { Modal } from '../components/Modal';
import type { BitmapConversion } from './bitmap-conversion';
import type { StudioAssetV1 } from './document';
import type { PreparedStudioImage } from './images';
import { useStudioDraftSave } from './useStudioDraftSave';
import './bitmap-conversion.css';

type ConversionProps = {
  source: StudioAssetV1;
  name: string;
  movie?: { name: string; colors: readonly string[] };
  existing: boolean;
  prepare: (options: BitmapConversion, signal: AbortSignal) => Promise<PreparedStudioImage>;
  onApply: (image: PreparedStudioImage, name: string) => Promise<void>;
  close: () => void;
};

const depths = [1, 2, 4, 8] as const;

function Preview({ label, image }: { label: string; image: StudioAssetV1 | PreparedStudioImage }) {
  const size =
    image.byteLength < 1024
      ? image.byteLength + ' B'
      : (image.byteLength / 1024).toFixed(1) + ' KiB';
  return (
    <figure>
      <img
        src={`data:${image.mime};base64,${image.data}`}
        alt={label + ' bitmap'}
        draggable={false}
      />
      <figcaption>
        <strong>{label}</strong>
        <span>
          {image.widthPx} × {image.heightPx} px · {size}
        </span>
      </figcaption>
    </figure>
  );
}

export default function StudioBitmapConversion({
  source,
  name,
  movie,
  existing,
  prepare,
  onApply,
  close,
}: ConversionProps) {
  const [castName, setCastName] = useState(existing ? name + ' copy' : name);
  const [options, setOptions] = useState<BitmapConversion>({
    depth: movie ? 8 : 'rgba',
    dither: false,
    trimWhite: false,
  });
  const { save, error, alert, saving, clearError } = useStudioDraftSave(
    'Could not save the converted bitmap.',
  );
  const request = useMemo(
    () => ({ options, prepare, sourceHash: source.sha256 }),
    [options, prepare, source.sha256],
  );
  const [preview, setPreview] = useState<{
    request: typeof request;
    image?: PreparedStudioImage;
    failure?: string;
  }>();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function convert() {
      try {
        const image = await request.prepare(request.options, signal);
        if (!signal.aborted) setPreview({ request, image });
      } catch (issue) {
        if (!signal.aborted)
          setPreview({
            request,
            failure:
              issue instanceof Error && issue.message
                ? issue.message
                : 'Could not convert this bitmap.',
          });
      }
    }
    void convert();
    return () => controller.abort();
  }, [request]);

  // Disable saving immediately on a new selection, before its effect starts.
  const current = preview?.request === request ? preview : undefined;
  const colors = options.depth === 'rgba' ? undefined : movie?.colors.slice(0, 2 ** options.depth);
  function change(patch: Partial<BitmapConversion>) {
    clearError();
    setOptions({ ...options, ...patch });
  }

  return (
    <Modal
      title="Convert bitmap"
      wide
      close={close}
      dismissible={!saving}
      className="studio-bitmap-conversion"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const image = current?.image;
          if (!image || !castName.trim() || saving) return;
          void save(() => onApply(image, castName.trim()), close);
        }}
      >
        <div className="bitmap-comparison">
          <Preview label="Original" image={source} />
          <div aria-live="polite">
            {current?.image ? (
              <Preview label="Converted" image={current.image} />
            ) : (
              <div className="bitmap-conversion-progress">
                {current?.failure ? (
                  <p role="alert">{current.failure}</p>
                ) : (
                  <p role="status">Converting…</p>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="field-row">
          <label className="field">
            Cast name
            <input
              required
              value={castName}
              disabled={saving}
              onChange={(event) => {
                clearError();
                setCastName(event.currentTarget.value);
              }}
            />
          </label>
          <label className="field">
            Color depth
            <select
              data-modal-initial-focus
              value={options.depth}
              disabled={saving}
              onChange={(event) => {
                const depth = depths.find((n) => n.toString() === event.currentTarget.value);
                change(depth ? { depth } : { depth: 'rgba', dither: false });
              }}
            >
              <option value="rgba">RGBA · Full color</option>
              {depths.map((depth) => (
                <option key={depth} value={depth} disabled={!movie}>
                  {depth}-bit · {2 ** depth} slots
                </option>
              ))}
            </select>
          </label>
        </div>
        {movie && colors ? (
          <div className="bitmap-movie-palette">
            <p>
              The bitmap follows the first {colors.length} colors of <strong>{movie.name}</strong>.
            </p>
            <div
              role="img"
              aria-label="Movie palette colors"
              className={colors.length > 64 ? 'bitmap-dense-colors' : undefined}
            >
              {colors.map((color, i) => (
                <span key={i} style={{ backgroundColor: color }} title={i + ' · ' + color} />
              ))}
            </div>
          </div>
        ) : (
          <p>
            {movie
              ? 'RGBA keeps full color and transparency when the movie palette changes.'
              : 'Set a movie palette to use indexed colors and dithering.'}
          </p>
        )}
        <div className="bitmap-conversion-options">
          <div>
            <label className="check-field">
              <input
                type="checkbox"
                disabled={!colors || saving}
                checked={options.dither}
                aria-describedby="bitmap-dither-hint"
                onChange={(event) => change({ dither: event.currentTarget.checked })}
              />
              Dither
            </label>
            <p id="bitmap-dither-hint">
              Mix palette colors in a dot pattern to suggest more shades.
            </p>
          </div>
          <div>
            <label className="check-field">
              <input
                type="checkbox"
                disabled={saving}
                checked={options.trimWhite}
                aria-describedby="bitmap-trim-hint"
                onChange={(event) => change({ trimWhite: event.currentTarget.checked })}
              />
              Trim white space
            </label>
            <p id="bitmap-trim-hint">
              Remove solid white margins. All-white images keep their size.
            </p>
          </div>
        </div>
        {error && (
          <p role="alert" ref={alert} tabIndex={-1}>
            {error}
          </p>
        )}
        <div className="modal-actions">
          <p>Creates a new PNG in Cast. The original stays unchanged.</p>
          <button type="button" disabled={saving} onClick={close}>
            Cancel
          </button>
          <button
            type="submit"
            className="primary"
            disabled={!current?.image || !castName.trim() || saving}
          >
            {existing ? 'Create copy' : 'Import image'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
