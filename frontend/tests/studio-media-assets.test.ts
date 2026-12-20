import { Blob, File } from 'node:buffer';
import { createHash, webcrypto } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { blankGraph } from '../src/model/types';
import { WorkspaceDatabase } from '../src/storage/database';
import { Repository } from '../src/storage/repository';
import { withStudioProject } from '../src/studio/authoring';
import { updateStudioCastContent } from '../src/studio/cast-authoring';
import { getStudioProject } from '../src/studio/document';
import {
  importStudioMedia,
  prepareStudioMedia,
  replaceStudioCastMedia,
  verifyStudioMediaAssets,
} from '../src/studio/media-assets';
import { studioMediaLimits } from '../src/studio/media-definition';
import { projectStudioPlayer } from '../src/studio/player/document';
import {
  buildStudioPlayerPackage,
  openStudioPlayerPackage,
  validateStudioPlayerRuntime,
} from '../src/studio/player/package';

function wave(sample = 0) {
  const buffer = new ArrayBuffer(844);
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  bytes.set(new TextEncoder().encode('RIFF'), 0);
  view.setUint32(4, bytes.length - 8, true);
  bytes.set(new TextEncoder().encode('WAVEfmt '), 8);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 8000, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  bytes.set(new TextEncoder().encode('data'), 36);
  view.setUint32(40, 800, true);
  bytes.fill(128, 44);
  bytes[44] = sample;
  return buffer;
}

function file(buffer: ArrayBuffer, name = 'misleading.mp4') {
  return new File([new Uint8Array(buffer)], name, {
    type: 'video/mp4',
  }) as unknown as globalThis.File;
}

function mp4Header() {
  return Uint8Array.of(0, 0, 0, 16, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0).buffer;
}

const createObjectUrl = vi.fn(() => 'blob:local-media');
const revokeObjectUrl = vi.fn();
let completeDecode: boolean;
let decodedSeconds: number;
let decodedVideoWidth: number;

beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('Blob', Blob);
  vi.stubGlobal('File', File);
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = createObjectUrl;
      static revokeObjectURL = revokeObjectUrl;
    },
  );
  createObjectUrl.mockClear();
  revokeObjectUrl.mockClear();
  completeDecode = true;
  decodedSeconds = 0.1;
  decodedVideoWidth = 128;
  const nativeSrc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src')!.set!;
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('probably');
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'src', 'set').mockImplementation(function (
    this: HTMLMediaElement,
    src,
  ) {
    nativeSrc.call(this, src);
    if (!completeDecode) return;
    Object.defineProperty(this, 'duration', { value: decodedSeconds });
    if (this instanceof HTMLVideoElement)
      Object.defineProperties(this, {
        videoWidth: { value: decodedVideoWidth },
        videoHeight: { value: 72 },
      });
    queueMicrotask(() => {
      this.dispatchEvent(new Event('loadedmetadata'));
      this.dispatchEvent(new Event('loadeddata'));
    });
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const sha = (bytes: ArrayBuffer | Uint8Array) =>
  createHash('sha256')
    .update(bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes)
    .digest('hex');
const encoded = (data: unknown) => new TextEncoder().encode(JSON.stringify(data));

it('retains the original MIME, bytes and digest and releases aborted native decoders', async () => {
  const original = wave();
  const asset = await prepareStudioMedia(file(original));
  expect(asset).toMatchObject({
    name: 'misleading.mp4',
    kind: 'audio',
    mime: 'audio/wav',
    durationMs: 100,
    byteLength: original.byteLength,
    encoding: 'base64',
    data: Buffer.from(original).toString('base64'),
    sha256: sha(original),
  });
  expect(asset).not.toHaveProperty('widthPx');
  expect(createObjectUrl).toHaveBeenCalledWith(
    expect.objectContaining({ type: 'audio/wav', size: original.byteLength }),
  );
  expect(revokeObjectUrl).toHaveBeenCalledWith('blob:local-media');
  expect(Object.isFrozen(asset)).toBe(true);

  await expect(prepareStudioMedia(file(original.slice(0, -4)))).rejects.toMatchObject({
    status: 422,
  });
  await expect(
    prepareStudioMedia(file(new ArrayBuffer(studioMediaLimits.assetBytes + 1))),
  ).rejects.toMatchObject({ status: 413 });
  await expect(
    verifyStudioMediaAssets([{ id: 'media', ...asset, durationMs: 200 }]),
  ).rejects.toMatchObject({ status: 422 });

  completeDecode = false;
  const control = new AbortController();
  const pending = prepareStudioMedia(file(original), control.signal);
  const cancelled = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  await vi.waitFor(() => expect(createObjectUrl).toHaveBeenCalledTimes(3));
  control.abort();
  await cancelled;
  expect(revokeObjectUrl).toHaveBeenCalledTimes(3);
});

it('preserves member cues on replacement and rejects a shorter recording before losing any cue', async () => {
  const first = importStudioMedia(blankGraph('Cast media'), await prepareStudioMedia(file(wave())));
  const cuePoints = [{ name: 'Last', timeMs: 99 }];
  const marked = updateStudioCastContent(first.graph, first.castId, {
    kind: 'media',
    assetId: first.assetId,
    cuePoints,
  });
  const replacement = await prepareStudioMedia(file(wave(64)));
  const replaced = replaceStudioCastMedia(marked, first.castId, replacement);
  expect(replaced.assetId).not.toBe(first.assetId);
  const short = wave(44).slice(0, 444);
  const header = new DataView(short);
  header.setUint32(4, short.byteLength - 8, true);
  header.setUint32(40, short.byteLength - 44, true);
  decodedSeconds = 0.05;
  const shorter = await prepareStudioMedia(file(short));
  expect(() => replaceStudioCastMedia(replaced.graph, first.castId, shorter)).toThrow(
    /cue at 99 ms.*50 ms/,
  );
  expect(getStudioProject(replaced.graph)?.cast[0].content).toEqual({
    kind: 'media',
    assetId: replaced.assetId,
    cuePoints,
  });
});

it('deduplicates Cast originals and removes the old bytes only after the final replacement', async () => {
  const [recording, replacement] = await Promise.all([
    prepareStudioMedia(file(wave(), 'Original.wav')),
    prepareStudioMedia(file(wave(64), 'Replacement.wav')),
  ]);
  const first = importStudioMedia(blankGraph('Cast media'), recording);
  const second = importStudioMedia(first.graph, recording, { name: 'Copied recording' });
  expect(second.castId).not.toBe(first.castId);
  expect(second.assetId).toBe(first.assetId);
  expect(getStudioProject(second.graph)?.mediaAssets).toHaveLength(1);
  const replaced = replaceStudioCastMedia(second.graph, first.castId, replacement);
  expect(getStudioProject(replaced.graph)?.mediaAssets).toHaveLength(2);
  const complete = replaceStudioCastMedia(replaced.graph, second.castId, replacement);
  expect(complete.assetId).toBe(replaced.assetId);
  expect(getStudioProject(complete.graph)).toMatchObject({
    cast: [
      {
        id: first.castId,
        name: 'Original.wav',
        content: { kind: 'media', assetId: complete.assetId },
      },
      {
        id: second.castId,
        name: 'Copied recording',
        content: { kind: 'media', assetId: complete.assetId },
      },
    ],
    mediaAssets: [{ id: complete.assetId, sha256: replacement.sha256 }],
  });
});

it('allows bounded MP4 metadata rounding while keeping each authored duration, size and digest', async () => {
  const video = file(mp4Header(), 'portable.mp4');
  decodedSeconds = 0.948;
  const authored = await prepareStudioMedia(video);
  const imported = importStudioMedia(blankGraph('Portable video'), authored);
  const asset = getStudioProject(imported.graph)!.mediaAssets![0];
  expect(asset).toMatchObject({ durationMs: 948, widthPx: 128, heightPx: 72 });

  decodedSeconds = 0.904;
  decodedVideoWidth = 129;
  const elsewhere = await prepareStudioMedia(video);
  const reused = importStudioMedia(imported.graph, elsewhere);
  expect(reused.assetId).toBe(asset.id);
  expect(getStudioProject(reused.graph)?.mediaAssets).toEqual([asset]);

  const upper = { ...asset, id: crypto.randomUUID(), durationMs: 954, widthPx: 130 };
  const lower = { ...asset, id: crypto.randomUUID(), durationMs: 854, widthPx: 129, heightPx: 71 };
  createObjectUrl.mockClear();
  await expect(verifyStudioMediaAssets([upper, asset, lower])).resolves.toBeUndefined();
  expect(createObjectUrl).toHaveBeenCalledOnce();
  expect(asset.durationMs).toBe(948);
  for (const inconsistent of [
    { ...asset, durationMs: 955 },
    { ...asset, widthPx: 131 },
    { ...asset, widthPx: 128, heightPx: 73 },
    { ...asset, sha256: '0'.repeat(64) },
  ])
    await expect(verifyStudioMediaAssets([upper, inconsistent])).rejects.toMatchObject({
      status: 422,
    });
});

it('requires exact WebM display dimensions', async () => {
  const bytes = Uint8Array.of(
    0x1a,
    0x45,
    0xdf,
    0xa3,
    0x87,
    0x42,
    0x82,
    0x84,
    0x77,
    0x65,
    0x62,
    0x6d,
  );
  const prepared = await prepareStudioMedia(file(bytes.buffer, 'video.webm'));
  if (prepared.mime !== 'video/webm') throw new Error('Expected the WebM original.');
  await expect(
    verifyStudioMediaAssets([{ ...prepared, id: crypto.randomUUID(), widthPx: 129 }]),
  ).rejects.toMatchObject({ status: 422 });
});

it('authenticates media before importing a project or replacing the workspace from a backup', async () => {
  const db = new WorkspaceDatabase(`media-verification-${crypto.randomUUID()}`);
  const repo = new Repository(db);
  try {
    await db.initialize();
    const prepared = await prepareStudioMedia(file(wave()));
    const { graph, assetId } = importStudioMedia(blankGraph('Recording'), prepared);
    const saved = await repo.importGraph(graph);
    const backup = await db.backup();
    const corruptGraph = structuredClone(graph);
    getStudioProject(corruptGraph)!.mediaAssets![0].sha256 = 'f'.repeat(64);
    await expect(repo.importGraph(corruptGraph)).rejects.toThrow(
      'does not match its saved original',
    );
    expect(await db.diagrams.count()).toBe(1);

    const corruptBackup = structuredClone(backup);
    const copied = corruptBackup.diagrams.find(({ id }) => id === saved.diagram.id)!;
    const projected = { ...graph, diagram: copied };
    getStudioProject(projected)!.mediaAssets![0].durationMs += 1;
    await expect(repo.restore(corruptBackup, 'replace')).rejects.toThrow(
      'does not match its saved original',
    );
    expect(await db.graph(saved.diagram.id)).toEqual(saved);

    const [restored] = await repo.restore(backup, 'merge');
    const studio = getStudioProject(restored)!;
    expect(studio.mediaAssets?.[0]).toMatchObject({
      data: prepared.data,
      sha256: prepared.sha256,
    });
    expect(studio.mediaAssets?.[0].id).not.toBe(assetId);
    expect(studio.cast[0].content).toEqual({ kind: 'media', assetId: studio.mediaAssets?.[0].id });
  } finally {
    await db.delete();
  }
});

it('opens verified Player media and rejects substituted bytes even with a rewritten content hash', async () => {
  const [prepared, unpublished] = await Promise.all([
    prepareStudioMedia(file(wave())),
    prepareStudioMedia(file(wave(76), 'Omitted.wav')),
  ]);
  const { graph, assetId, castId } = importStudioMedia(blankGraph('Published recording'), prepared);
  const privateMedia = importStudioMedia(graph, unpublished);
  const sceneId = crypto.randomUUID();
  const omittedSceneId = crypto.randomUUID();
  const source = getStudioProject(privateMedia.graph)!;
  const withAudio = withStudioProject(privateMedia.graph, {
    ...source,
    mediaAssets: source.mediaAssets?.map((asset) =>
      asset.id === assetId ? { ...asset, sha256: asset.sha256.toUpperCase() } : asset,
    ),
    scenes: [
      { id: sceneId, name: 'Opening', frameCount: 6 },
      { id: omittedSceneId, name: 'Omitted', frameCount: 6 },
    ],
    audioClips: [
      { sceneId, castId },
      { sceneId: omittedSceneId, castId: privateMedia.castId },
    ].map((clip) => ({
      ...clip,
      id: crypto.randomUUID(),
      name: 'Notice',
      firstFrame: 0,
      endFrame: 3,
      volume: 1,
    })),
  });
  const { content, dependencies } = projectStudioPlayer(
    withAudio,
    { sceneIds: [sceneId], explainStepIds: [], controlIds: [] },
    { seed: 1, durationSeconds: 1 },
  );
  expect(dependencies.assetIds).toEqual([assetId]);
  expect(getStudioProject(content.graph)?.audioClips).toMatchObject([{ sceneId, castId }]);
  expect(getStudioProject(content.graph)?.cast).toMatchObject([{ id: castId }]);
  const index = new TextEncoder().encode('<main>Player</main>');
  const files = [{ path: 'index.html', bytes: index.length, sha256: sha(index) }];
  const runtime = await validateStudioPlayerRuntime({
    format: 'visual-nerve-player-runtime',
    formatVersion: 1,
    id: sha(encoded(files)),
    files,
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: URL) => {
      const bytes = url.pathname.endsWith('/runtime.json') ? encoded(runtime) : index;
      return new Response(Uint8Array.from(bytes).buffer);
    }),
  );
  const { archive, manifest } = await buildStudioPlayerPackage(
    content,
    new URL('https://static.example.test/project/'),
  );
  expect(manifest.media).toEqual([
    { id: assetId, mime: 'audio/wav', bytes: prepared.byteLength, sha256: prepared.sha256 },
  ]);
  expect((await openStudioPlayerPackage(archive, runtime)).content).toEqual(content);

  const entries = unzipSync(new Uint8Array(await archive.arrayBuffer()));
  getStudioProject(content.graph)!.mediaAssets![0].data = Buffer.from(wave(42)).toString('base64');
  const changed = encoded(content);
  entries['content.json'] = changed;
  entries['manifest.json'] = encoded({
    ...manifest,
    content: { ...manifest.content, bytes: changed.length, sha256: sha(changed) },
  });
  const tampered = new Blob([
    Uint8Array.from(zipSync(entries)).buffer,
  ]) as unknown as globalThis.Blob;
  await expect(openStudioPlayerPackage(tampered, runtime)).rejects.toThrow(
    'does not match its saved original',
  );
});
