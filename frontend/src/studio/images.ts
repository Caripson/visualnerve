import { rasterDimensions } from '../collaboration/model/avatar';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { base64url } from '../security/vault-codec';
import {
  getStudioProject,
  studioAssetLimits,
  validateStudioGraph,
  type CastMember,
  type SpriteInstance,
  type StudioAssetV1,
  type StudioProjectV1,
} from './document';

const verifiedImage = Symbol('verified Studio image');
type AssetFields = Omit<StudioAssetV1, 'id'>;
type ImageMetadata = Pick<AssetFields, 'mime' | 'byteLength' | 'widthPx' | 'heightPx'>;

/** Local validation result. The original gets its project ID only when committed. */
export type PreparedStudioImage = Readonly<AssetFields> & {
  readonly name: string;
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

function cameraMetadata(bytes: Uint8Array, format: ReturnType<typeof rasterType>) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (format === 'jpeg') {
    let offset = 2;
    while (offset + 3 < bytes.length && bytes[offset++] === 255) {
      while (bytes[offset] === 255) offset++;
      const marker = bytes[offset++];
      if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) break;
      if (marker === 1 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      const length = view.getUint16(offset);
      if (length < 2 || offset + length > bytes.length) break;
      if (marker === 0xe1 && length >= 8 && view.getUint32(offset + 2) === 0x45786966)
        return bytes.subarray(offset + 2, offset + length);
      offset += length;
    }
    return;
  }

  const png = format === 'png';
  const exifTag = png ? 0x65584966 : 0x45584946; // PNG eXIf or WebP EXIF
  for (let offset = png ? 8 : 12; offset + (png ? 12 : 8) <= bytes.length; ) {
    const length = view.getUint32(offset + (png ? 0 : 4), !png);
    const end = offset + 8 + length;
    const next = end + (png ? 4 : length % 2);
    if (next > bytes.length) break;
    if (view.getUint32(offset + (png ? 4 : 0)) === exifTag) return bytes.subarray(offset + 8, end);
    offset = next;
  }
}

function swapsAxes(bytes: Uint8Array, format: ReturnType<typeof rasterType>): boolean {
  const data = cameraMetadata(bytes, format);
  if (!data || data.length < 8) return false;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  // JPEG includes Exif\0\0 before TIFF. PNG eXIf starts at the TIFF header.
  const start = view.getUint32(0) === 0x45786966 && view.getUint16(4) === 0 ? 6 : 0;
  if (start + 8 > data.length) return false;
  const byteOrder = view.getUint16(start);
  if (byteOrder !== 0x4949 && byteOrder !== 0x4d4d) return false;
  const little = byteOrder === 0x4949;
  if (view.getUint16(start + 2, little) !== 42) return false;
  const directory = start + view.getUint32(start + 4, little);
  if (directory < start + 8 || directory + 2 > data.length) return false;
  const entries = view.getUint16(directory, little);
  if (directory + 2 + entries * 12 > data.length) return false;
  for (let index = 0; index < entries; index++) {
    const entry = directory + 2 + index * 12;
    if (view.getUint16(entry, little) !== 0x0112) continue;
    if (view.getUint16(entry + 2, little) !== 3 || view.getUint32(entry + 4, little) !== 1)
      return false;
    const orientation = view.getUint16(entry + 8, little);
    return orientation >= 5 && orientation <= 8;
  }
  return false;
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
  return swapsAxes(bytes, format) ? [height, width] : dimensions;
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

function attachAsset(assets: StudioAssetV1[], image: PreparedStudioImage) {
  if (image[verifiedImage] !== true || !Object.isFrozen(image))
    throw new StorageError(422, 'Read and verify a local image before importing it.');
  const { name: _name, [verifiedImage]: _verified, ...fields } = image;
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
  return cast.some(({ content }) => content.kind === 'asset' && content.assetId === assetId)
    ? assets
    : assets.filter(({ id }) => id !== assetId);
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
  { id = crypto.randomUUID(), name = cast.name, nodeId }: StudioImagePlacement = {},
): SpriteInstance {
  return {
    id,
    castId: cast.id,
    name,
    ...(nodeId === undefined ? {} : { nodeId }),
    opacity: 1,
    transform: studioPlacementTransform(
      position,
      position.widthPx ?? asset.widthPx,
      position.heightPx ?? asset.heightPx,
    ),
    ...(position.locked === undefined ? {} : { locked: position.locked }),
  };
}

/** One authored change creates the original, its Cast member, and an optional first sprite. */
export function importStudioImage(
  graph: Graph,
  image: PreparedStudioImage,
  {
    castId = crypto.randomUUID(),
    name = image.name,
    position,
  }: { castId?: string; name?: string; position?: StudioImagePosition } = {},
): { graph: Graph; assetId: string; castId: string; spriteId?: string } {
  const studio = requireProject(graph);
  const { asset, assets } = attachAsset(studio.assets, image);
  const cast: CastMember = {
    id: castId,
    name,
    content: { kind: 'asset', assetId: asset.id },
  };
  const sprite = position && newImageSprite(cast, asset, position);
  return {
    graph: withProject(graph, {
      ...studio,
      assets,
      cast: [...studio.cast, cast],
      sprites: sprite ? [...studio.sprites, sprite] : studio.sprites,
    }),
    assetId: asset.id,
    castId: cast.id,
    ...(sprite ? { spriteId: sprite.id } : {}),
  };
}

type StudioImagePlacement = Partial<Pick<SpriteInstance, 'id' | 'name' | 'nodeId'>>;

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
  const members = studio.cast.map(
    (member): CastMember =>
      member.id === cast.id ? { ...member, content: { kind: 'asset', assetId: asset.id } } : member,
  );
  return {
    graph: withProject(graph, {
      ...studio,
      cast: members,
      assets: removeUnusedStudioAsset(assets, members, previous),
    }),
    assetId: asset.id,
  };
}
