import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { withStudioProject } from './authoring';
import { encodeBitmapPng } from './bitmap';
import {
  emptyStudioProject,
  getStudioProject,
  studioAssetLimits,
  studioCastFrameLimit,
  type StudioAnimatedGif,
  type StudioProjectV1,
} from './document';
import { decodeStudioGif } from './gif';
import {
  attachAsset,
  prepareStudioImage,
  studioPlacementTransform,
  type PreparedStudioImage,
} from './images';
import {
  addSequencePalette,
  type SequenceImage,
  type SequenceAppearance,
} from './sequence-appearance';
import type { SequenceItem, SequenceSelection } from './StudioImageSequence';

export type SequenceSource = SequenceItem &
  ({ original: PreparedStudioImage } | { castId: string });

export function studioSequenceSources(project: StudioProjectV1) {
  const sources: SequenceSource[] = [];
  const assets = new Map(project.assets.map((asset) => [asset.id, asset]));
  for (const { id, name, content } of project.cast) {
    if (content.kind !== 'asset') continue;
    const asset = assets.get(content.assetId);
    if (asset)
      sources.push({
        castId: id,
        name,
        src: 'data:' + asset.mime + ';base64,' + asset.data,
        width: asset.widthPx,
        height: asset.heightPx,
      });
  }
  return sources;
}

function checkCount(count: number) {
  if (!count || count > studioCastFrameLimit)
    throw new StorageError(413, `Choose between 1 and ${studioCastFrameLimit} images.`);
}

export interface PreparedStudioAnimatedGif {
  name: string;
  frames: (SequenceImage & { delayMs: number })[];
  loopCount?: number;
}

/** Fully compose each frame before storing it as a verified, reusable PNG. */
export async function prepareStudioAnimatedGif(
  file: File,
  signal?: AbortSignal,
): Promise<PreparedStudioAnimatedGif> {
  signal?.throwIfAborted();
  if (file.size > studioAssetLimits.projectBytes)
    throw new StorageError(413, 'Choose a GIF of at most 8 MiB.');
  const buffer = await file.arrayBuffer();
  signal?.throwIfAborted();
  if (buffer.byteLength !== file.size)
    throw new StorageError(422, 'The browser could not read the complete GIF.');
  const gif = await decodeStudioGif(new Uint8Array(buffer), signal, true).catch((issue) => {
    signal?.throwIfAborted();
    throw new StorageError(422, issue instanceof Error ? issue.message : 'Invalid GIF data.');
  });
  const name = file.name.replace(/\.gif$/i, '').trim() || 'GIF';
  const frames: PreparedStudioAnimatedGif['frames'] = [];
  for (const [index, frame] of gif.frames.entries()) {
    signal?.throwIfAborted();
    const png = new File(
      [frame.indexed?.bytes ?? encodeBitmapPng(frame.image)],
      name + ' ' + String(index + 1).padStart(3, '0') + '.png',
      { type: 'image/png' },
    );
    const indexed = frame.indexed;
    frames.push({
      original: await prepareStudioImage(png, signal),
      delayMs: frame.delayMs,
      gifPalette: {
        colors: gif.colors,
        ...(indexed && { indexed: { colors: indexed.colors, indices: indexed.indices } }),
      },
    });
  }
  return { name, frames, loopCount: gif.loopCount };
}

/** Read the entire selection before opening the dialog. No partially imported members. */
export async function readStudioSequence(files: readonly File[], signal?: AbortSignal) {
  checkCount(files.length);
  const items: SequenceSource[] = [];
  let pixels = 0;
  if (files.reduce((sum, file) => sum + file.size, 0) > studioAssetLimits.projectBytes)
    throw new StorageError(413, 'Select at most 8 MiB of image files at a time.');
  function add(
    original: PreparedStudioImage,
    delayMs?: number,
    gif?: SequenceItem['gif'],
    gifPalette?: SequenceImage['gifPalette'],
  ) {
    pixels += original.widthPx * original.heightPx;
    if (pixels > studioAssetLimits.decodedPixels)
      throw new StorageError(
        413,
        'Choose a sequence with at most 16 million pixels across all frames.',
      );
    items.push({
      original,
      name: original.name,
      src: 'data:' + original.mime + ';base64,' + original.data,
      width: original.widthPx,
      height: original.heightPx,
      delayMs,
      ...(gif && { gif }),
      ...(gifPalette && { gifPalette }),
    });
  }
  const byName = new Intl.Collator(undefined, { numeric: true });
  for (const file of [...files].sort((a, b) => byName.compare(a.name, b.name))) {
    signal?.throwIfAborted();
    if (file.type === 'image/gif' || /\.gif$/i.test(file.name)) {
      const { name, loopCount, frames } = await prepareStudioAnimatedGif(file, signal);
      checkCount(items.length + frames.length);
      const source = files.length === 1 ? { name, loopCount } : undefined;
      for (const { original, delayMs, gifPalette } of frames)
        add(original, delayMs, source, gifPalette);
    } else {
      checkCount(items.length + 1);
      add(await prepareStudioImage(file, signal));
    }
  }
  return items;
}

export interface SequenceResult {
  castId: string;
  sceneId?: string;
  channelId?: string;
  spanId?: string;
  spriteId?: string;
}

function attachGif(
  project: StudioProjectV1,
  { frames, loopCount }: PreparedStudioAnimatedGif,
  name: string,
  castId: string,
) {
  checkCount(frames.length);
  let assets = project.assets;
  const content: StudioAnimatedGif = {
    kind: 'animatedGif',
    frames: frames.map(({ original, delayMs }) => {
      const attached = attachAsset(assets, original);
      assets = attached.assets;
      return {
        assetId: attached.asset.id,
        delayMs,
        ...(original.paletteIndices && { paletteIndices: [...original.paletteIndices] }),
      };
    }),
    ...(loopCount !== undefined && { loopCount }),
  };
  return { ...project, assets, cast: [...project.cast, { id: castId, name, content }] };
}

function sequenceProject(graph: Graph) {
  const project =
    graph.diagram.settings.studio === undefined ? emptyStudioProject() : getStudioProject(graph);
  if (!project) throw new StorageError(409, 'Open an editable Studio project.');
  return project;
}

export function applyStudioAnimatedGif(
  graph: Graph,
  prepared: PreparedStudioAnimatedGif,
  name: string,
  castId: string = crypto.randomUUID(),
  appearance?: SequenceAppearance,
) {
  if (appearance && appearance.images.length !== prepared.frames.length)
    throw new StorageError(422, 'Review the selected GIF frames again.');
  const frames = prepared.frames.map((frame, i) => ({
    ...frame,
    original: appearance?.images[i] ?? frame.original,
  }));
  const next = attachGif(sequenceProject(graph), { ...prepared, frames }, name, castId);
  return { graph: withStudioProject(graph, addSequencePalette(next, appearance?.palette)), castId };
}

export function applyStudioSequence(
  graph: Graph,
  items: readonly SequenceSource[],
  { indices, placement, animatedGif, appearance }: SequenceSelection,
): { graph: Graph; result: SequenceResult } {
  const project = sequenceProject(graph);
  checkCount(indices.length);
  if (new Set(indices).size !== indices.length)
    throw new StorageError(422, 'Choose each frame once.');
  if (appearance) {
    if (appearance.images.length !== indices.length)
      throw new StorageError(422, 'Review the selected images again.');
    const reviewed = [...items];
    for (const [i, index] of indices.entries()) {
      const item = items[index],
        original = appearance.images[i];
      if (!Number.isInteger(index) || !item || 'castId' in item || item.name !== original.name)
        throw new StorageError(422, 'Review the selected images again.');
      reviewed[index] = { ...item, original, width: original.widthPx, height: original.heightPx };
    }
    items = reviewed;
  }
  if (animatedGif !== undefined) {
    const frames = indices.map((index) => {
      const item = items[index];
      if (!Number.isInteger(index) || !item?.gif || !item.original || item.delayMs === undefined)
        throw new StorageError(422, 'Choose frames from one GIF file.');
      return { original: item.original, delayMs: item.delayMs };
    });
    const castId = crypto.randomUUID();
    const prepared = { name: animatedGif, frames, loopCount: items[indices[0]].gif?.loopCount };
    const next = attachGif(project, prepared, animatedGif, castId);
    return placeSequence(
      graph,
      addSequencePalette(next, appearance?.palette),
      [castId],
      items[indices[0]],
      placement,
    );
  }
  let assets = project.assets;
  const cast = [...project.cast];
  const ids = indices.map((index) => {
    const item = items[index];
    if (!item || !Number.isInteger(index))
      throw new StorageError(422, 'Choose frames from the image sequence.');
    if ('castId' in item) {
      const member = project.cast.find((member) => member.id === item.castId);
      const assetId = member?.content.kind === 'asset' && member.content.assetId;
      const asset = project.assets.find((asset) => asset.id === assetId);
      if (
        !asset ||
        member?.name !== item.name ||
        item.src !== 'data:' + asset.mime + ';base64,' + asset.data
      )
        throw new StorageError(409, 'A Cast image changed. Reopen Cast to Time.');
      return item.castId;
    }
    const attached = attachAsset(assets, item.original);
    assets = attached.assets;
    const id = crypto.randomUUID();
    cast.push({
      id,
      name: item.original.name,
      content: {
        kind: 'asset',
        assetId: attached.asset.id,
        ...(item.original.paletteIndices && { paletteIndices: [...item.original.paletteIndices] }),
      },
    });
    return id;
  });
  const next = { ...project, cast, assets };
  return placeSequence(
    graph,
    addSequencePalette(next, appearance?.palette),
    ids,
    items[indices[0]],
    placement,
  );
}

function placeSequence(
  graph: Graph,
  project: StudioProjectV1,
  ids: string[],
  { width, height }: SequenceItem,
  placement?: SequenceSelection['placement'],
) {
  const castId = ids[0];
  if (!placement) return { graph: withStudioProject(graph, project), result: { castId } };
  const { firstFrame, durations, name } = placement;
  if (durations.length !== ids.length || durations.some((n) => !Number.isSafeInteger(n) || n < 1))
    throw new StorageError(422, 'Each image needs at least one Score frame.');
  const existing = project.scenes.find(({ id }) => id === placement.sceneId);
  if (placement.sceneId && !existing)
    throw new StorageError(409, 'Choose a scene in this project.');
  let offset = 0;
  const castFrames = ids.map((castId, i) => {
    const frame = offset;
    offset += durations[i];
    return { frame, castId };
  });
  const endFrame = firstFrame + offset;
  const sceneId = existing?.id ?? crypto.randomUUID();
  const channelId = crypto.randomUUID(),
    spriteId = crypto.randomUUID(),
    spanId = crypto.randomUUID();
  const stage = project.stageFrame;
  const scale = stage ? Math.min(1, stage.widthPx / width, stage.heightPx / height) : 1;
  const transform = studioPlacementTransform(
    {
      xPx: stage ? stage.widthPx / 2 : width / 2,
      yPx: stage ? stage.heightPx / 2 : height / 2,
      anchor: 'center',
    },
    width * scale,
    height * scale,
  );
  const studio: StudioProjectV1 = {
    ...project,
    scenes: existing
      ? project.scenes.map((s) =>
          s.id === sceneId && s.frameCount < endFrame ? { ...s, frameCount: endFrame } : s,
        )
      : [...project.scenes, { id: sceneId, name, frameCount: endFrame }],
    channels: [...project.channels, { id: channelId, sceneId, name }],
    sprites: [...project.sprites, { id: spriteId, castId, name, transform, opacity: 1 }],
    spans: [
      ...project.spans,
      {
        id: spanId,
        channelId,
        spriteId,
        firstFrame,
        endFrame,
        ...(ids.length > 1 && { castFrames }),
      },
    ],
  };
  return {
    graph: withStudioProject(graph, studio),
    result: { castId, sceneId, channelId, spriteId, spanId },
  };
}
