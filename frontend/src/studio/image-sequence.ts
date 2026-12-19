import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { withStudioProject } from './authoring';
import { encodeBitmapPng } from './bitmap';
import {
  emptyStudioProject,
  getStudioProject,
  studioAssetLimits,
  studioCastFrameLimit,
  type StudioProjectV1,
} from './document';
import { decodeStudioGif } from './gif';
import {
  attachAsset,
  prepareStudioImage,
  studioPlacementTransform,
  type PreparedStudioImage,
} from './images';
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

/** Read the entire selection before opening the dialog. No partially imported members. */
export async function readStudioSequence(files: readonly File[], signal?: AbortSignal) {
  checkCount(files.length);
  const items: SequenceSource[] = [];
  let pixels = 0;
  if (files.reduce((sum, file) => sum + file.size, 0) > studioAssetLimits.projectBytes)
    throw new StorageError(413, 'Select at most 8 MiB of image files at a time.');
  async function add(file: File, delayMs?: number) {
    const original = await prepareStudioImage(file, signal);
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
    });
  }
  const byName = new Intl.Collator(undefined, { numeric: true });
  for (const file of [...files].sort((a, b) => byName.compare(a.name, b.name))) {
    signal?.throwIfAborted();
    if (file.type === 'image/gif' || /\.gif$/i.test(file.name)) {
      const gif = await decodeStudioGif(new Uint8Array(await file.arrayBuffer()), signal);
      checkCount(items.length + gif.frames.length);
      const stem = file.name.replace(/\.gif$/i, '').trim() || 'GIF';
      for (const [index, frame] of gif.frames.entries()) {
        signal?.throwIfAborted();
        const name = stem + ' ' + String(index + 1).padStart(3, '0') + '.png';
        await add(
          new File([encodeBitmapPng(frame.image)], name, { type: 'image/png' }),
          frame.delayMs,
        );
      }
    } else {
      checkCount(items.length + 1);
      await add(file);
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

export function applyStudioSequence(
  graph: Graph,
  items: readonly SequenceSource[],
  { indices, placement }: SequenceSelection,
): { graph: Graph; result: SequenceResult } {
  const project =
    graph.diagram.settings.studio === undefined ? emptyStudioProject() : getStudioProject(graph);
  if (!project) throw new StorageError(409, 'Open an editable Studio project.');
  checkCount(indices.length);
  if (new Set(indices).size !== indices.length)
    throw new StorageError(422, 'Choose each frame once.');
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
      content: { kind: 'asset', assetId: attached.asset.id },
    });
    return id;
  });
  const castId = ids[0];
  const next = { ...project, cast, assets };
  if (!placement) return { graph: withStudioProject(graph, next), result: { castId } };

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
  const { width, height } = items[indices[0]];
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
    ...next,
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
