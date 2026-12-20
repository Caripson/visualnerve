import { StorageError } from '../model/errors';
import type { BitmapConversion } from './bitmap-conversion';
import { studioAssetLimits, type StudioProjectV1 } from './document';
import type { IndexedGifFrame } from './gif-palette';
import {
  nearestMovieSlots,
  type PreparedStudioImage,
  type StudioImagePaletteChoice,
} from './images';
import { indexedPngColors } from './indexed-png';
import { studioPaletteLimit } from './score-palettes';

export type SequenceImageOptions =
  | StudioImagePaletteChoice
  | ({ mode: 'convert' } & BitmapConversion);

export interface SequenceImage {
  original: PreparedStudioImage;
  /** A shared file table and the composed PNG's slot provenance. */
  gifPalette?: { colors: readonly string[]; indexed?: Pick<IndexedGifFrame, 'colors' | 'indices'> };
}

export interface SequenceAppearance {
  images: PreparedStudioImage[];
  palette?: { id: string; name: string; colors: string[]; useAsMovie: boolean };
}

function sourceTable({ original, gifPalette }: SequenceImage) {
  if (gifPalette) return gifPalette;
  const colors =
    original.mime === 'image/png' && indexedPngColors({ ...original, id: original.sha256 });
  if (!colors)
    throw new StorageError(
      422,
      original.name + ' has no indexed palette. Choose Convert selected images to include it.',
    );
  return { colors, indexed: { colors, indices: colors.map((_, i) => i) } };
}

/** Run once on the final selection, in the same order used for Cast and Score. */
export async function prepareSequenceAppearance(
  items: readonly SequenceImage[],
  choice: SequenceImageOptions,
  movie: readonly string[] | undefined,
  signal: AbortSignal,
): Promise<SequenceAppearance> {
  signal.throwIfAborted();
  if (choice.mode === 'original') return { images: items.map((item) => item.original) };
  if (choice.mode === 'convert') {
    const { prepareConvertedImages } = await import('./convert-image');
    const { depth, dither, trimWhite } = choice;
    const converted = await prepareConvertedImages(
      items.map(({ original }) => ({ ...original, id: original.sha256 })),
      { depth, dither, trimWhite },
      movie,
      signal,
    );
    const sizes = new Map(converted.map((image) => [image.sha256, image.byteLength]));
    if ([...sizes.values()].reduce((sum, n) => sum + n, 0) > studioAssetLimits.projectBytes)
      throw new StorageError(413, 'Choose fewer frames. Converted images exceed 8 MiB.');
    return {
      images: converted.map((image, i) =>
        Object.freeze({ ...image, name: items[i].original.name }),
      ),
    };
  }
  const tables = items.map(sourceTable);
  let palette: SequenceAppearance['palette'];
  if (choice.mode === 'import') {
    const unique = new Set<string>();
    for (const table of new Set(tables.map((t) => t.colors))) {
      for (const color of table) {
        unique.add(color);
        if (unique.size > studioPaletteLimit)
          throw new StorageError(
            422,
            'The embedded palettes have more than 256 colors. Convert the selection or keep the original colors.',
          );
      }
    }
    if (unique.size < 2)
      throw new StorageError(422, 'Import a palette with at least two distinct colors.');
    palette = {
      id: choice.paletteId,
      name: choice.name.trim(),
      colors: [...unique],
      useAsMovie: choice.useAsMovie,
    };
    if (!palette.name) throw new StorageError(422, 'Enter a palette name.');
    if (!choice.useAsMovie) return { images: items.map((item) => item.original), palette };
    movie = palette.colors;
  }
  if (!movie) throw new StorageError(422, 'Choose a movie palette first.');
  const colors = movie;
  const images = items.map(({ original }, i) => {
    const { indexed } = tables[i];
    if (!indexed)
      throw new StorageError(
        422,
        original.name +
          ' cannot be mapped losslessly to 256 slots. Convert the selection or keep the original colors.',
      );
    const paletteIndices =
      choice.mode === 'index'
        ? [...indexed.indices]
        : choice.mode === 'nearest'
          ? nearestMovieSlots(indexed.colors, colors)
          : // The decoder clears fully transparent pixels to black, even if the table lacks black.
            indexed.colors.map((rgb) => Math.max(0, colors.indexOf(rgb)));
    return Object.freeze({ ...original, paletteIndices });
  });
  return { images, palette };
}

export function addSequencePalette(
  project: StudioProjectV1,
  palette?: SequenceAppearance['palette'],
): StudioProjectV1 {
  if (!palette) return project;
  const { id, name, colors, useAsMovie } = palette;
  if (project.cast.some((item) => item.id === id))
    throw new StorageError(409, 'This Cast palette ID is already in use.');
  return {
    ...project,
    cast: [...project.cast, { id, name, content: { kind: 'palette', colors: [...colors] } }],
    ...(useAsMovie && { paletteCastId: id }),
  };
}
