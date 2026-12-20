import { useEffect, useMemo, useState } from 'react';
import { Field } from '../components/Field';
import type { StudioProjectV1 } from './document';
import type { BitmapConversion } from './bitmap-conversion';
import { projectIndexedPng } from './indexed-png';
import type { SequenceItem } from './StudioImageSequence';
import {
  prepareSequenceAppearance,
  type SequenceAppearance,
  type SequenceImageOptions,
} from './sequence-appearance';
import './palette-editor.css';

const depths = [1, 2, 4, 8] as const;
type Mode = SequenceImageOptions['mode'];

export function useSequenceAppearance(
  images: readonly SequenceItem[],
  indices: readonly number[],
  project: StudioProjectV1,
) {
  const [mode, setMode] = useState<Mode>('original');
  const [paletteId] = useState(() => crypto.randomUUID());
  const [name, setName] = useState(
    () =>
      (images[0]?.gif?.name || images[0]?.name.replace(/\.[^.]+$/, '') || 'Sequence') + ' palette',
  );
  const movie = project.cast.find((member) => member.id === project.paletteCastId);
  const movieColors = movie?.content.kind === 'palette' ? movie.content.colors : undefined;
  const [useAsMovie, setUseAsMovie] = useState(!movieColors);
  const [conversion, setConversion] = useState<BitmapConversion>({
    depth: movieColors ? 8 : 'rgba',
    dither: false,
    trimWhite: false,
  });
  const request = useMemo(() => {
    if (mode === 'original' || !indices.length) return;
    const items = indices.flatMap((i) => {
      const { original, gifPalette } = images[i];
      return original ? [{ original, gifPalette }] : [];
    });
    if (items.length !== indices.length) return;
    const choice: SequenceImageOptions =
      mode === 'convert'
        ? { mode, ...conversion }
        : mode === 'import'
          ? { mode, paletteId, name, useAsMovie }
          : { mode };
    return { items, choice, movieColors };
  }, [mode, indices, images, conversion, paletteId, name, useAsMovie, movieColors]);
  const [review, setReview] = useState<{
    request: typeof request;
    appearance?: SequenceAppearance;
    error?: string;
  }>();
  useEffect(() => {
    if (!request) return;
    const abort = new AbortController();
    const { signal } = abort;
    prepareSequenceAppearance(request.items, request.choice, request.movieColors, signal).then(
      (appearance) => {
        if (!signal.aborted) setReview({ request, appearance });
      },
      (error) => {
        if (!signal.aborted)
          setReview({
            request,
            error:
              error instanceof Error ? error.message : 'Could not prepare the selected images.',
          });
      },
    );
    return () => abort.abort();
  }, [request]);
  const current = request && review?.request === request ? review : undefined;
  const pending = !!request && !current;
  const appearance = current?.appearance;
  const preview = useMemo(() => {
    if (!appearance) return images;
    const frames = [...images];
    const colors = appearance.palette?.useAsMovie ? appearance.palette.colors : movieColors;
    for (const [i, image] of appearance.images.entries()) {
      const index = indices[i];
      const shown =
        image.paletteIndices && colors
          ? projectIndexedPng({ ...image, id: image.sha256 }, image.paletteIndices, colors)
          : image;
      frames[index] = {
        ...images[index],
        src: 'data:' + shown.mime + ';base64,' + shown.data,
        width: shown.widthPx,
        height: shown.heightPx,
      };
    }
    return frames;
  }, [images, indices, appearance, movieColors]);

  const swatches =
    mode === 'import'
      ? appearance?.palette?.colors
      : mode === 'convert' && conversion.depth !== 'rgba'
        ? movieColors?.slice(0, 2 ** conversion.depth)
        : mode === 'nearest' || mode === 'index'
          ? movieColors
          : undefined;
  const controls = images[0]?.original && (
    <div className="sequence-appearance">
      <Field title="Image options">
        <select value={mode} onChange={(event) => setMode(event.target.value as Mode)}>
          <option value="original">Original colors</option>
          <option value="import">Import embedded palette</option>
          <option value="nearest" disabled={!movieColors}>
            Remap to nearest colors
          </option>
          <option value="index" disabled={!movieColors}>
            Use same indices
          </option>
          <option value="convert">Convert selected images</option>
        </select>
      </Field>
      {mode === 'import' && (
        <>
          <Field title="Palette name">
            <input required value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <label className="check-field">
            <input
              type="checkbox"
              checked={useAsMovie}
              onChange={(e) => setUseAsMovie(e.target.checked)}
            />
            Use as movie palette
          </label>
        </>
      )}
      {mode === 'convert' && (
        <>
          <Field title="Color depth">
            <select
              value={conversion.depth}
              onChange={(e) => {
                const depth = depths.find((n) => String(n) === e.target.value);
                setConversion({
                  ...conversion,
                  depth: depth ?? 'rgba',
                  dither: !!depth && conversion.dither,
                });
              }}
            >
              <option value="rgba">RGBA · Full color</option>
              {depths.map((depth) => (
                <option key={depth} value={depth} disabled={!movieColors}>
                  {depth}-bit · {2 ** depth} slots
                </option>
              ))}
            </select>
          </Field>
          <div className="sequence-flags">
            <label className="check-field">
              <input
                type="checkbox"
                checked={conversion.dither}
                disabled={conversion.depth === 'rgba'}
                onChange={(e) => setConversion({ ...conversion, dither: e.target.checked })}
              />
              Dither
            </label>
            <label className="check-field">
              <input
                type="checkbox"
                checked={conversion.trimWhite}
                onChange={(e) => setConversion({ ...conversion, trimWhite: e.target.checked })}
              />
              Trim white space
            </label>
          </div>
        </>
      )}
      {swatches && (
        <>
          <span>
            {mode === 'import' ? 'Embedded palette' : movie?.name} · {swatches.length} colors
          </span>
          <div className="studio-bitmap-swatches" role="img" aria-label="Sequence palette">
            {swatches.map((color, i) => (
              <span key={i} style={{ backgroundColor: color }} title={i + ' · ' + color} />
            ))}
          </div>
        </>
      )}
      <p role="status">
        {pending
          ? 'Preparing selected images…'
          : mode === 'convert' && conversion.trimWhite
            ? 'Equal-sized frames share one crop to preserve motion.'
            : !movieColors && mode !== 'import'
              ? 'Set a movie palette to map colors or use indexed depths.'
              : 'Applies to all selected images.'}
      </p>
    </div>
  );
  return { appearance, preview, pending, error: current?.error, controls };
}
