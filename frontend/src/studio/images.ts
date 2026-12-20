import { indexedPngColors } from './indexed-png';
import { rasterDimensions } from '../collaboration/model/avatar';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { base64url } from '../security/vault-codec';
import { studioImageOrientation } from './image-orientation';
import {
  getStudioProject,
  studioAssetLimits,
  studioCastImageIds,
  validateStudioGraph,
  type CastMember,
  type SpriteInstance,
  type StudioAssetV1,
  type StudioProjectV1,
  type StudioRegistrationPoint,
} from './document';

const verifiedImage = Symbol('verified Studio image');
type AssetFields = Omit<StudioAssetV1, 'id'>;
type ImageMetadata = Pick<AssetFields, 'mime' | 'byteLength' | 'widthPx' | 'heightPx'>;

/** Local validation result. The original gets its project ID only when committed. */
export type PreparedStudioImage = Readonly<AssetFields> & {
  readonly name: string;
  /** A newly converted bitmap can follow the movie palette. Never write these slots to the shared asset. */
  readonly paletteIndices?: number[];
  readonly [verifiedImage]: true;
};

export interface StudioImagePosition {
  xPx: number;
  yPx: number;
  widthPx?: number;
  heightPx?: number;
  locked?: boolean;
  anchor?: 'center';
}

function waitFor<T>(
  pending: Promise<T>,
  signal?: AbortSignal,
  dispose?: (value: T) => void,
): Promise<T> {
  if (!signal) return pending;
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    pending.then(
      (value) => {
        signal.removeEventListener('abort', abort);
        if (signal.aborted) {
          dispose?.(value);
          abort();
        } else resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', abort);
        reject(error);
      },
    );
    if (signal.aborted) abort();
  });
}

function rasterType(bytes: Uint8Array) {
  const ascii = (offset: number, length: number) =>
    String.fromCharCode(...bytes.subarray(offset, offset + length));
  if (bytes[0] === 137 && ascii(1, 3) === 'PNG') return 'png';
  if (bytes[0] === 255 && bytes[1] === 216) return 'jpeg';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'webp';
  throw new StorageError(422, 'Choose a local PNG, JPEG or WebP image.');
}

function verifyDimensions(
  bytes: Uint8Array,
  format: ReturnType<typeof rasterType>,
): [number, number] {
  let dimensions: [number, number];
  try {
    dimensions = rasterDimensions(bytes, format, { verifyPngCrc: true });
  } catch {
    throw new StorageError(422, 'Choose a complete, non-animated PNG, JPEG or WebP image.');
  }
  const [width, height] = dimensions;
  if (!width || !height) throw new StorageError(422, 'The image has invalid dimensions.');
  if (
    width > studioAssetLimits.sidePixels ||
    height > studioAssetLimits.sidePixels ||
    width * height > studioAssetLimits.decodedPixels
  )
    throw new StorageError(
      413,
      'Studio images support at most 4096 pixels per side and 16 million pixels.',
    );
  return studioImageOrientation(bytes, format) >= 5 ? [height, width] : dimensions;
}

async function inspectImage(buffer: ArrayBuffer, signal?: AbortSignal) {
  const bytes = new Uint8Array(buffer);
  const format = rasterType(bytes);
  const [widthPx, heightPx] = verifyDimensions(bytes, format);
  const mime = `image/${format}` as const;
  if (typeof createImageBitmap !== 'function')
    throw new StorageError(422, 'This browser cannot decode Studio images.');
  let bitmap: ImageBitmap;
  try {
    bitmap = await waitFor(
      createImageBitmap(new Blob([buffer], { type: mime }), { imageOrientation: 'from-image' }),
      signal,
      (decoded) => decoded.close(),
    );
  } catch {
    signal?.throwIfAborted();
    throw new StorageError(422, 'The browser could not decode the selected image.');
  }
  try {
    signal?.throwIfAborted();
    if (bitmap.width !== widthPx || bitmap.height !== heightPx)
      throw new StorageError(
        422,
        'The decoded image dimensions do not match its stored dimensions.',
      );
  } finally {
    bitmap.close();
  }

  const digest = new Uint8Array(await waitFor(crypto.subtle.digest('SHA-256', buffer), signal));
  signal?.throwIfAborted();
  const sha256 = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return { mime, byteLength: buffer.byteLength, widthPx, heightPx, sha256 };
}

/** Verify the container and browser decode, then retain the exact local bytes. */
export async function prepareStudioImage(
  file: File,
  signal?: AbortSignal,
): Promise<PreparedStudioImage> {
  signal?.throwIfAborted();
  if (file.size === 0) throw new StorageError(422, 'The selected image is empty.');
  if (file.size > studioAssetLimits.assetBytes)
    throw new StorageError(413, 'A Studio image can be at most 2 MiB.');

  const buffer = await waitFor(file.arrayBuffer(), signal);
  signal?.throwIfAborted();
  if (buffer.byteLength !== file.size)
    throw new StorageError(422, 'The browser could not read the complete image.');
  const metadata = await inspectImage(buffer, signal);
  const bytes = new Uint8Array(buffer);
  const unpadded = base64url(bytes).replaceAll('-', '+').replaceAll('_', '/');
  return Object.freeze({
    [verifiedImage]: true as const,
    name: file.name.trim() || 'Image',
    formatVersion: 1,
    ...metadata,
    encoding: 'base64',
    data: unpadded.padEnd(4 * Math.ceil(bytes.length / 3), '='),
  });
}

function sameImageMetadata(left: ImageMetadata, right: ImageMetadata) {
  return (
    left.mime === right.mime &&
    left.byteLength === right.byteLength &&
    left.widthPx === right.widthPx &&
    left.heightPx === right.heightPx
  );
}

/** Check schema-validated originals at file ingress before giving them to the editor or Player. */
export async function verifyStudioImageAssets(
  assets: Iterable<StudioAssetV1>,
  signal?: AbortSignal,
): Promise<void> {
  const verified = new Map<string, StudioAssetV1>();
  const mismatch = () => new StorageError(422, 'A Studio image does not match its saved original.');
  for (const asset of assets) {
    signal?.throwIfAborted();
    const digest = asset.sha256.toLowerCase();
    const prior = verified.get(digest);
    if (prior) {
      if (prior.data !== asset.data || !sameImageMetadata(prior, asset)) throw mismatch();
      continue;
    }

    const bytes = Uint8Array.from(atob(asset.data), (char) => char.charCodeAt(0));
    if (bytes.length !== asset.byteLength) throw mismatch();
    const metadata = await inspectImage(bytes.buffer, signal);
    if (metadata.sha256 !== digest || !sameImageMetadata(metadata, asset)) throw mismatch();
    verified.set(digest, asset);
  }
}

function requireProject(graph: Graph): StudioProjectV1 {
  const project = getStudioProject(graph);
  if (!project) throw new StorageError(422, 'Open a supported Studio project to edit images.');
  return project;
}

function withProject(graph: Graph, studio: StudioProjectV1): Graph {
  const next = {
    ...graph,
    diagram: { ...graph.diagram, settings: { ...graph.diagram.settings, studio } },
  };
  validateStudioGraph(next);
  return next;
}

export function attachAsset(assets: StudioAssetV1[], image: PreparedStudioImage) {
  if (image[verifiedImage] !== true || !Object.isFrozen(image))
    throw new StorageError(422, 'Read and verify a local image before importing it.');
  const { name: _name, paletteIndices: _indices, [verifiedImage]: _verified, ...fields } = image;
  const existing = assets.find(
    (asset) => asset.sha256.toLowerCase() === fields.sha256 || asset.data === fields.data,
  );
  if (existing) {
    if (
      existing.data !== fields.data ||
      existing.sha256.toLowerCase() !== fields.sha256 ||
      !sameImageMetadata(existing, fields)
    )
      throw new StorageError(422, 'An existing Studio image has inconsistent original data.');
    return { asset: existing, assets };
  }
  const asset = { id: crypto.randomUUID(), ...fields };
  return { asset, assets: [...assets, asset] };
}

/** Drop only the released original. Other Cast members may still share its bytes. */
export function removeUnusedStudioAsset(
  assets: StudioAssetV1[],
  cast: CastMember[],
  assetId: string,
): StudioAssetV1[] {
  return removeUnusedStudioAssets(assets, cast, [assetId]);
}

/** Reclaim a set of released frames without scanning every Cast member per frame. */
export function removeUnusedStudioAssets(
  assets: StudioAssetV1[],
  cast: CastMember[],
  assetIds: Iterable<string>,
): StudioAssetV1[] {
  const released = new Set(assetIds);
  if (!released.size) return assets;
  for (const { content } of cast) for (const id of studioCastImageIds(content)) released.delete(id);
  if (!released.size) return assets;
  const retained = assets.filter(({ id }) => !released.has(id));
  return retained.length === assets.length ? assets : retained;
}

export function studioPlacementTransform(
  { xPx, yPx, anchor }: StudioImagePosition,
  widthPx: number,
  heightPx: number,
): SpriteInstance['transform'] {
  return {
    xPx: anchor === 'center' ? xPx - widthPx / 2 : xPx,
    yPx: anchor === 'center' ? yPx - heightPx / 2 : yPx,
    widthPx,
    heightPx,
    rotationRad: 0,
  };
}

function newImageSprite(
  cast: CastMember,
  asset: StudioAssetV1,
  position: StudioImagePosition,
  {
    id = crypto.randomUUID(),
    name = cast.name,
    nodeId,
    matte,
    ink,
    trails,
    pivot,
  }: StudioImagePlacement = {},
): SpriteInstance {
  return {
    id,
    castId: cast.id,
    name,
    ...(nodeId === undefined ? {} : { nodeId }),
    ...(matte === undefined ? {} : { matte }),
    ...(ink && { ink: { ...ink } }),
    ...(trails && { trails: true }),
    ...(pivot === undefined ? {} : { pivot: { ...pivot } }),
    opacity: 1,
    transform: studioPlacementTransform(
      position,
      position.widthPx ?? asset.widthPx,
      position.heightPx ?? asset.heightPx,
    ),
    ...(position.locked === undefined ? {} : { locked: position.locked }),
  };
}

export type StudioImagePaletteChoice =
  | { mode: 'original' }
  | { mode: 'index' | 'nearest' }
  | { mode: 'import'; paletteId: string; name: string; useAsMovie: boolean };

export function nearestMovieSlots(colors: readonly string[], base: readonly string[]) {
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const candidates = base.map(rgb);
  return colors.map((color) => {
    const [r, g, b] = rgb(color);
    let slot = 0;
    let best = Infinity;
    for (const [i, [red, green, blue]] of candidates.entries()) {
      const distance = (red - r) ** 2 + (green - g) ** 2 + (blue - b) ** 2;
      if (distance < best) {
        best = distance;
        slot = i;
      }
    }
    return slot;
  });
}

/** Keep the PNG (including the alpha table) shared and immutable. A mapping
 * belongs to a Cast member, so other copies can have different colors. */
export function setStudioImagePalette(
  graph: Graph,
  castId: string,
  choice: StudioImagePaletteChoice,
): Graph {
  const project = requireProject(graph);
  const member = project.cast.find((item) => item.id === castId);
  if (!member || member.content.kind !== 'asset')
    throw new StorageError(422, 'Choose an indexed PNG in Cast.');
  const { content } = member;
  const asset = project.assets.find((a) => a.id === content.assetId);
  let embedded: readonly string[] | undefined;
  try {
    if (asset?.mime === 'image/png') embedded = indexedPngColors(asset);
  } catch {
    throw new StorageError(422, 'The PNG has an invalid color table or image data.');
  }
  if (!embedded) throw new StorageError(422, 'Choose an indexed PNG in Cast.');
  const { paletteIndices: previous, ...original } = content;
  let indices: number[] | undefined;
  let extra: CastMember | undefined;
  if (choice.mode === 'import') {
    if (project.cast.some((item) => item.id === choice.paletteId))
      throw new StorageError(409, 'This Cast palette ID is already in use.');
    const colors = [...new Set(embedded)];
    if (colors.length < 2)
      throw new StorageError(422, 'Import a palette with at least two distinct colors.');
    extra = {
      id: choice.paletteId,
      name: choice.name.trim(),
      content: { kind: 'palette', colors },
    };
    if (!choice.useAsMovie)
      return withProject(graph, { ...project, cast: [...project.cast, extra] });
    indices = embedded.map((color) => colors.indexOf(color));
  } else if (choice.mode !== 'original') {
    const base = project.cast.find((item) => item.id === project.paletteCastId)?.content;
    if (base?.kind !== 'palette') throw new StorageError(422, 'Choose a movie palette first.');
    indices =
      choice.mode === 'index'
        ? embedded.map((_, i) => i)
        : nearestMovieSlots(embedded, base.colors);
  }
  if (
    !extra &&
    ((!previous && !indices) ||
      (indices && previous && indices.every((value, i) => value === previous[i])))
  )
    return graph;
  const cast = project.cast.map((item) =>
    item.id === castId
      ? { ...member, content: indices ? { ...original, paletteIndices: indices } : original }
      : item,
  );
  if (extra) cast.push(extra);
  return withProject(graph, { ...project, cast, ...(extra && { paletteCastId: extra.id }) });
}

/** One authored change creates the original, its Cast member, and an optional first sprite. */
export function importStudioImage(
  graph: Graph,
  image: PreparedStudioImage,
  {
    castId = crypto.randomUUID(),
    name = image.name,
    position,
    regPoint,
    palette,
  }: {
    palette?: StudioImagePaletteChoice;
    castId?: string;
    name?: string;
    position?: StudioImagePosition;
    regPoint?: StudioRegistrationPoint;
  } = {},
): { graph: Graph; assetId: string; castId: string; spriteId?: string } {
  const studio = requireProject(graph);
  const { asset, assets } = attachAsset(studio.assets, image);
  const cast: CastMember = {
    id: castId,
    name,
    content: {
      kind: 'asset',
      assetId: asset.id,
      ...(regPoint && { regPoint: { ...regPoint } }),
      ...(image.paletteIndices && { paletteIndices: [...image.paletteIndices] }),
    },
  };
  const sprite = position && newImageSprite(cast, asset, position);
  const imported = withProject(graph, {
    ...studio,
    assets,
    cast: [...studio.cast, cast],
    sprites: sprite ? [...studio.sprites, sprite] : studio.sprites,
  });
  return {
    graph:
      palette && palette.mode !== 'original'
        ? setStudioImagePalette(imported, castId, palette)
        : imported,
    assetId: asset.id,
    castId: cast.id,
    ...(sprite ? { spriteId: sprite.id } : {}),
  };
}

type StudioImagePlacement = Partial<
  Pick<SpriteInstance, 'id' | 'name' | 'nodeId' | 'matte' | 'ink' | 'trails' | 'pivot'>
>;

export function placeStudioImage(
  graph: Graph,
  castId: string,
  position: StudioImagePosition,
  placement?: StudioImagePlacement,
): { graph: Graph; spriteId: string } {
  const studio = requireProject(graph);
  const cast = studio.cast.find(({ id }) => id === castId);
  if (!cast || cast.content.kind !== 'asset')
    throw new StorageError(422, 'Choose an image from this project’s Cast.');
  const assetId = cast.content.assetId;
  const asset = studio.assets.find(({ id }) => id === assetId)!;
  const sprite = newImageSprite(cast, asset, position, placement);
  return {
    graph: withProject(graph, { ...studio, sprites: [...studio.sprites, sprite] }),
    spriteId: sprite.id,
  };
}

export function removeStudioCastMatte(
  sprites: SpriteInstance[],
  castId: string,
  spans: StudioProjectV1['spans'],
) {
  const otherFrames = new Set(
    spans
      .filter((span) => span.castFrames?.some((frame) => frame.castId === castId))
      .map((span) => span.spriteId),
  );
  return sprites.map((sprite) => {
    if ((sprite.castId !== castId && !otherFrames.has(sprite.id)) || sprite.matte === undefined)
      return sprite;
    const { matte, ...rest } = sprite;
    return rest;
  });
}

export function replaceStudioCastImage(
  graph: Graph,
  castId: string,
  image: PreparedStudioImage,
): { graph: Graph; assetId: string } {
  const studio = requireProject(graph);
  const cast = studio.cast.find(({ id }) => id === castId);
  if (!cast || cast.content.kind !== 'asset')
    throw new StorageError(422, 'Choose a Cast image to replace.');
  const previous = cast.content.assetId;
  const { asset, assets } = attachAsset(studio.assets, image);
  if (previous === asset.id) return { graph, assetId: asset.id };
  const members = studio.cast.map((member): CastMember => {
    if (member.id !== cast.id || member.content.kind !== 'asset') return member;
    // Painting and replacing the original invalidate its PLTE indices.
    const { paletteIndices: _indices, ...original } = member.content;
    return { ...member, content: { ...original, assetId: asset.id } };
  });
  return {
    graph: withProject(graph, {
      ...studio,
      cast: members,
      sprites:
        asset.mime === 'image/png'
          ? studio.sprites
          : removeStudioCastMatte(studio.sprites, castId, studio.spans),
      assets: removeUnusedStudioAsset(assets, members, previous),
    }),
    assetId: asset.id,
  };
}
