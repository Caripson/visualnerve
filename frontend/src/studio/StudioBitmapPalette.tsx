import { useState } from 'react';
import { Modal } from '../components/Modal';
import type { StudioProjectV1 } from './document';
import type { StudioImagePaletteChoice } from './images';
import { useStudioDraftSave } from './useStudioDraftSave';
import './palette-editor.css';

export default function StudioBitmapPalette({
  project,
  name,
  colors,
  mapped,
  onApply,
  close,
}: {
  project?: StudioProjectV1;
  name: string;
  colors: readonly string[];
  /** Omitted for new imports. */
  mapped?: boolean;
  onApply: (choice: StudioImagePaletteChoice) => Promise<void>;
  close: () => void;
}) {
  const movie = project?.cast.find((item) => item.id === project.paletteCastId);
  const unique = new Set(colors).size;
  const [mode, setMode] = useState<StudioImagePaletteChoice['mode'] | ''>(
    mapped === undefined ? 'original' : '',
  );
  const [paletteName, setPaletteName] = useState(() => {
    const names = new Set(project?.cast.map((item) => item.name));
    const base = name.replace(/\.png$/i, '') + ' palette';
    let candidate = base;
    for (let n = 2; names.has(candidate); n++) candidate = base + ' ' + n;
    return candidate;
  });
  const [useAsMovie, setUseAsMovie] = useState(!movie);
  const { save, error, alert, saving, clearError } = useStudioDraftSave(
    'Could not change the bitmap palette.',
  );
  const valid = mode && (mode !== 'import' || paletteName.trim());

  return (
    <Modal title="Bitmap palette" close={close} dismissible={!saving}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!mode || !valid || saving) return;
          const choice: StudioImagePaletteChoice =
            mode === 'import'
              ? { mode, paletteId: crypto.randomUUID(), name: paletteName.trim(), useAsMovie }
              : { mode };
          void save(() => onApply(choice), close);
        }}
      >
        <p>
          <strong>{name}</strong> · {colors.length} PNG {colors.length === 1 ? 'slot' : 'slots'}
          {mapped !== undefined && (mapped ? ' · Mapped to movie' : ' · Original colors')}
        </p>
        <div className="studio-bitmap-swatches" role="img" aria-label="Embedded PNG palette">
          {colors.map((color, index) => (
            <span key={index} style={{ backgroundColor: color }} title={index + ' · ' + color} />
          ))}
        </div>
        <label className="field">
          Bitmap colors
          <select
            data-modal-initial-focus
            value={mode}
            disabled={saving}
            onChange={(event) => {
              clearError();
              setMode(event.currentTarget.value as typeof mode);
            }}
          >
            {mapped !== undefined && (
              <option value="" disabled>
                Choose an action
              </option>
            )}
            {mapped !== false && (
              <option value="original">
                {mapped ? 'Restore original colors' : 'Keep original colors'}
              </option>
            )}
            <option value="import" disabled={unique < 2}>
              Import embedded palette
            </option>
            <option value="nearest" disabled={!movie}>
              Remap to nearest colors
            </option>
            <option value="index" disabled={!movie}>
              Use same indices
            </option>
          </select>
        </label>
        {unique < 2 && <p>Importing a palette requires at least two distinct colors.</p>}
        {mode === 'import' && (
          <>
            <label className="field">
              Palette name
              <input
                required
                value={paletteName}
                disabled={saving}
                onChange={(event) => setPaletteName(event.currentTarget.value)}
              />
            </label>
            <label className="check-field">
              <input
                type="checkbox"
                checked={useAsMovie}
                disabled={saving}
                onChange={(event) => setUseAsMovie(event.currentTarget.checked)}
              />
              Use as movie palette
            </label>
            <p>
              Adds {unique} distinct colors to a new Cast palette in PNG order.
              {useAsMovie
                ? ' This bitmap will follow the new palette.'
                : ' The bitmap and movie colors stay unchanged.'}
              {useAsMovie && movie && (
                <>
                  {' '}
                  Replacing “{movie.name}” can change colors across the movie, including other
                  mapped bitmaps.
                </>
              )}
            </p>
          </>
        )}
        {mode !== 'import' && (
          <p>
            {movie ? (
              <>
                The movie uses <strong>{movie.name}</strong>.{' '}
              </>
            ) : (
              'Set a movie palette to remap this bitmap. '
            )}
            {mode === 'nearest' &&
              'Each PNG color will follow the movie slot with the closest RGB color. '}
            {mode === 'index' &&
              'Each PNG slot will follow the same movie index. Missing slots keep the original color. '}
            The PNG file and its transparency stay intact.
          </p>
        )}
        {error && (
          <p role="alert" ref={alert} tabIndex={-1}>
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" disabled={saving} onClick={close}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={saving || !valid}>
            {mapped === undefined ? 'Import image' : 'Apply'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
