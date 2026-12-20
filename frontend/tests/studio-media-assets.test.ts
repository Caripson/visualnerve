import { Blob, File } from 'node:buffer';
import { createHash, webcrypto } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { blankGraph } from '../src/model/types';
import { WorkspaceDatabase } from '../src/storage/database';
import { Repository } from '../src/storage/repository';
import { withStudioProject } from '../src/studio/authoring';
import { updateStudioCastContent } from '../src/studio/cast-authoring';
import { getStudioProject } from '../src/studio/document';
import {
  appendStudioVideoTracks,
  importStudioMedia,
  prepareStudioMedia,
  replaceStudioCastMedia,
  studioMediaCueReport,
  verifyStudioMediaAssets,
} from '../src/studio/media-assets';
import { studioMediaLimits } from '../src/studio/media-definition';
import { projectStudioPlayer, validateStudioPlayerContent } from '../src/studio/player/document';
import {
  buildStudioPlayerPackage,
  openStudioPlayerPackage,
  validateStudioPlayerRuntime,
} from '../src/studio/player/package';
import { readWavCuePoints } from '../src/studio/wav-cue-points';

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

function dword(value: number) {
  const result = Buffer.alloc(4);
  result.writeUInt32LE(value);
  return result;
}

function chunk(id: string, ...parts: Buffer[]) {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from(id), dword(body.length), body, Buffer.alloc(body.length % 2)]);
}

function marker(id: number, sample: number, block = 0) {
  return Buffer.concat([
    dword(id),
    dword(0),
    Buffer.from('data'),
    dword(0),
    dword(block),
    dword(sample),
  ]);
}

function markedWave(...parts: Buffer[]) {
  const result = Buffer.concat([Buffer.from(wave()), ...parts]);
  result.writeUInt32LE(result.length - 8, 4);
  return Uint8Array.from(result).buffer;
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
  expect(studioMediaCueReport(asset)).toBeUndefined();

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

it('imports WAV cues as independent Cast points, joining labels by ID and leaving the WAV unchanged', async () => {
  const bytes = markedWave(
    chunk('JUNK', Buffer.of(1)),
    chunk(
      'LIST',
      Buffer.from('adtl'),
      chunk('labl', dword(18), Buffer.from('Up\0')),
      chunk('note', dword(7), Buffer.from('Not the title\0')),
      chunk('note', dword(8), Buffer.from('Kajen\0')),
    ),
    chunk('cue ', dword(4), marker(8, 640), marker(7, 404), marker(18, 200), marker(0, 0)),
    chunk(
      'LIST',
      Buffer.from('adtl'),
      chunk('labl', dword(7), Buffer.from('Avgång\0')),
      chunk('labl', dword(99), Buffer.from('Missing cue\0')),
    ),
  );
  const points = [
    { timeMs: 0, name: '' },
    { timeMs: 25, name: 'Up' },
    { timeMs: 51, name: 'Avgång' },
    { timeMs: 80, name: 'Kajen' },
  ];
  const prepared = await prepareStudioMedia(file(bytes));
  const report = studioMediaCueReport(prepared)!;
  expect(report).toEqual({ points, skipped: 0, adjusted: 0 });
  report.points[0].name = 'Local change';
  const one = importStudioMedia(blankGraph('Cast'), prepared);
  const two = importStudioMedia(one.graph, prepared);
  const project = getStudioProject(two.graph)!;
  expect(project.mediaAssets).toHaveLength(1);
  expect(project.mediaAssets![0]).toMatchObject({
    data: Buffer.from(bytes).toString('base64'),
    sha256: sha(bytes),
  });
  expect(project.mediaAssets![0]).not.toHaveProperty('cuePoints');
  for (const member of project.cast) {
    expect(member.content).toEqual({ kind: 'media', assetId: one.assetId, cuePoints: points });
  }
  const [a, b] = project.cast.map((member) => member.content);
  if (a.kind !== 'media' || b.kind !== 'media') throw Error('Expected two audio members');
  expect(a.cuePoints![0]).not.toBe(b.cuePoints![0]);
});

it('seeds empty members on replacement, keeping an existing cue sheet intact', async () => {
  const marked = await prepareStudioMedia(
    file(markedWave(chunk('cue ', dword(1), marker(5, 400)))),
  );
  const one = importStudioMedia(blankGraph('Cast'), await prepareStudioMedia(file(wave())));
  const withMarkers = replaceStudioCastMedia(one.graph, one.castId, marked);
  const expected = {
    kind: 'media',
    assetId: withMarkers.assetId,
    cuePoints: [{ name: '', timeMs: 50 }],
  };
  expect(getStudioProject(withMarkers.graph)!.cast[0].content).toEqual(expected);
  const unmarked = updateStudioCastContent(withMarkers.graph, one.castId, {
    kind: 'media',
    assetId: withMarkers.assetId,
  });
  const reimport = replaceStudioCastMedia(unmarked, one.castId, marked);
  expect(getStudioProject(reimport.graph)!.cast[0].content).toEqual(expected);
  const cuePoints = [{ name: 'Edited', timeMs: 19 }];
  const edited = updateStudioCastContent(one.graph, one.castId, {
    kind: 'media',
    assetId: one.assetId,
    cuePoints,
  });
  const kept = replaceStudioCastMedia(edited, one.castId, marked);
  expect(getStudioProject(kept.graph)!.cast[0].content).toEqual({
    ...expected,
    assetId: kept.assetId,
    cuePoints,
  });
});

it('reports discarded offsets and cleaned labels without crossing broken RIFF boundaries', () => {
  const bytes = markedWave(
    chunk(
      'cue ',
      dword(8),
      marker(1, 200),
      marker(2, 203),
      marker(1, 222),
      marker(3, 800),
      marker(4, 280, 1),
      marker(5, 280),
      marker(6, 480),
      marker(7, 240),
    ),
    chunk(
      'LIST',
      Buffer.from('adtl'),
      chunk('labl', dword(1), Buffer.from(' Å\tB  \0')),
      chunk('labl', dword(5), Buffer.from('Grön\0', 'latin1')),
      chunk('labl', dword(6), Buffer.from('x'.repeat(79) + '🎼'.repeat(100))),
      Buffer.from('labl'),
      dword(0xffffffff),
      dword(7),
    ),
    chunk('cue ', dword(0xffffffff), marker(8, 600)),
  );
  expect(readWavCuePoints(bytes, 100)).toEqual({
    points: [
      { timeMs: 25, name: 'Å B' },
      { timeMs: 30, name: '' },
      { timeMs: 35, name: 'Grön' },
      { timeMs: 60, name: 'x'.repeat(79) },
      { timeMs: 75, name: '' },
    ],
    skipped: 5,
    adjusted: 2,
  });
  new DataView(bytes).setUint32(24, 0, true);
  expect(readWavCuePoints(bytes, 100)?.points).toEqual([]);
});

it('applies the Cast limit in file order before sorting by time', () => {
  const entries = Array.from({ length: 270 }, (_, i) => marker(i, (269 - i) * 8));
  const result = readWavCuePoints(
    markedWave(chunk('cue ', dword(entries.length), ...entries)),
    300,
  )!;
  expect(result.points).toHaveLength(256);
  expect(result.points[0].timeMs).toBe(14);
  expect(result.points.at(-1)!.timeMs).toBe(269);
  expect(result.skipped).toBe(14);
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

it('keeps captions available without an audio decoder and aborts a discarded track scan', async () => {
  const { inspectEmbeddedTracks } = await import('../src/studio/embedded-tracks');
  vi.stubGlobal('AudioDecoder', undefined);
  const bytes = await readFile(resolve('tests/fixtures/studio/tracks.webm'));
  decodedSeconds = 1.6;
  const movie = await prepareStudioMedia(file(Uint8Array.from(bytes).buffer));
  const video = importStudioMedia(blankGraph('Cast media'), movie);
  const project = getStudioProject(video.graph)!;
  const original = project.mediaAssets![0];
  const content = {
    kind: 'media' as const,
    assetId: video.assetId,
    tracks: [
      { kind: 'text' as const, name: 'Svenska', cues: [{ startMs: 0, endMs: 1, text: 'Hej' }] },
    ],
  };
  const cancel = new AbortController();
  const scan = () => inspectEmbeddedTracks(original, content, [original], cancel.signal);
  const choices = await scan();
  expect(choices.filter((c) => c.kind === 'audio')).toEqual(
    expect.arrayContaining([expect.objectContaining({ reason: expect.any(String) })]),
  );
  expect(choices.find((c) => c.kind === 'text')).toMatchObject({
    name: 'Svenska (2)',
    cues: [
      { startMs: 160, endMs: 610, text: 'En färja' },
      { startMs: 830, endMs: 1400, text: 'Över sundet' },
    ],
  });
  const pending = scan();
  cancel.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(project.mediaAssets).toHaveLength(1);
});

it('appends a reviewed set in order, reuses verified audio and rejects a bad set atomically', async () => {
  const song = await prepareStudioMedia(file(wave()));
  const voice = importStudioMedia(blankGraph('Cast media'), song);
  const movie = await prepareStudioMedia(file(mp4Header()));
  const video = importStudioMedia(voice.graph, movie);
  const cues = [{ startMs: 1, endMs: 50, text: 'Hej' }];
  const content = {
    kind: 'media' as const,
    assetId: video.assetId,
    cuePoints: [{ timeMs: 10, name: 'Intro' }],
    tracks: [{ kind: 'text' as const, name: 'Existing', cues }],
    textTrack: 3,
    audioTrack: 0,
  };
  const graph = updateStudioCastContent(video.graph, video.castId, content);
  const narration = await prepareStudioMedia(file(wave(64)));
  const additions = [
    { kind: 'audio' as const, name: 'Song', media: song },
    { kind: 'audio' as const, name: 'Voice', media: narration },
    { kind: 'text' as const, name: 'English', cues: [{ startMs: 4, endMs: 99, text: 'Hello' }] },
  ];
  const saved = getStudioProject(appendStudioVideoTracks(graph, video.castId, additions))!;
  expect(saved.cast).toHaveLength(2);
  expect(saved.mediaAssets).toHaveLength(3);
  expect(saved.mediaAssets![2].sha256).toBe(narration.sha256);
  expect(saved.cast[1].content).toEqual({
    ...content,
    tracks: [
      ...content.tracks,
      { kind: 'audio', name: 'Song', assetId: voice.assetId },
      { kind: 'audio', name: 'Voice', assetId: saved.mediaAssets![2].id },
      additions[2],
    ],
  });
  expect(() => appendStudioVideoTracks(graph, voice.castId, additions)).toThrow(/video/);
  expect(() =>
    appendStudioVideoTracks(graph, video.castId, [
      ...additions,
      { kind: 'audio', name: 'Other', media: movie },
    ]),
  ).toThrow(/audio/);
  expect(() =>
    appendStudioVideoTracks(graph, video.castId, [
      ...additions,
      { kind: 'text', name: 'Existing', cues },
    ]),
  ).toThrow(/distinct/);
  expect(() =>
    appendStudioVideoTracks(graph, video.castId, [
      { kind: 'audio', name: 'Mutable', media: { ...song } },
    ]),
  ).toThrow(/verify/);
  expect(getStudioProject(graph)!.mediaAssets).toHaveLength(2);
  expect(getStudioProject(graph)!.cast[1].content).toEqual(content);
});

it('preserves soundtrack originals and checks timed text before replacing a video', async () => {
  const voice = importStudioMedia(blankGraph('Cast media'), await prepareStudioMedia(file(wave())));
  const video = importStudioMedia(voice.graph, await prepareStudioMedia(file(mp4Header())));
  const movie = {
    kind: 'media' as const,
    assetId: video.assetId,
    tracks: [
      { kind: 'audio' as const, name: 'Voice', assetId: voice.assetId },
      { kind: 'text' as const, name: 'Lyrics', cues: [{ startMs: 0, endMs: 100, text: 'Hej' }] },
    ],
    audioTrack: 3,
    textTrack: 4,
  };
  const saved = updateStudioCastContent(video.graph, video.castId, movie);
  const next = replaceStudioCastMedia(
    saved,
    voice.castId,
    await prepareStudioMedia(file(wave(64))),
  );
  const current = getStudioProject(next.graph)!;
  expect(current.mediaAssets?.map(({ id }) => id)).toEqual([
    voice.assetId,
    video.assetId,
    next.assetId,
  ]);
  expect(current.cast[1].content).toEqual(movie);

  const replacement = mp4Header();
  new Uint8Array(replacement)[15] = 1;
  decodedSeconds = 0.05;
  const short = await prepareStudioMedia(file(replacement));
  expect(() => replaceStudioCastMedia(next.graph, video.castId, short)).toThrow(/Lyrics.*50 ms/);
  decodedSeconds = 0.25;
  const longer = await prepareStudioMedia(file(replacement));
  const edited = replaceStudioCastMedia(next.graph, video.castId, longer);
  expect(getStudioProject(edited.graph)?.cast[1].content).toEqual({
    ...movie,
    assetId: edited.assetId,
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
  const mutedCopy = structuredClone(content);
  mutedCopy.graph.diagram.settings.studio = {
    ...getStudioProject(content.graph)!,
    disabledScoreEffects: ['audio'],
  };
  expect(() => validateStudioPlayerContent(mutedCopy)).toThrow(/disabled Score effects/);
  const { content: muted } = projectStudioPlayer(
    mutedCopy.graph,
    { sceneIds: [sceneId], explainStepIds: [], controlIds: [] },
    { seed: 1, durationSeconds: 1 },
  );
  const published = getStudioProject(validateStudioPlayerContent(muted).graph)!;
  expect(published.cast).toEqual([]);
  expect(published.mediaAssets ?? []).toEqual([]);
  expect(published.audioClips).toBeUndefined();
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

async function recording(name: string) {
  return Uint8Array.from(await readFile(resolve('src/studio/template-fixtures', name))).buffer;
}

it.each([
  ['chime.mp3', 'audio/mpeg', 2.028979],
  ['chime-vorbis.ogg', 'audio/ogg', 2.021333],
  ['chime-opus.ogg', 'audio/ogg', 2.0065],
  ['chime.flac', 'audio/flac', 2],
] as const)(
  'uses the original stream clock for %s across decoders, imports and duplicate assets',
  async (name, mime, decoderDuration) => {
    const bytes = await recording(name);
    decodedSeconds = decoderDuration;
    const prepared = await prepareStudioMedia(file(bytes));
    expect(prepared).toMatchObject({
      kind: 'audio',
      mime,
      durationMs: 2000,
      byteLength: bytes.byteLength,
      data: Buffer.from(bytes).toString('base64'),
      sha256: sha(bytes),
    });
    expect(prepared).not.toHaveProperty('codec');
    expect(prepared).not.toHaveProperty('paddingMs');
    expect(studioMediaCueReport(prepared)).toBeUndefined();
    const first = importStudioMedia(blankGraph('Cast'), prepared);
    decodedSeconds = 2;
    const second = importStudioMedia(first.graph, await prepareStudioMedia(file(bytes, name)));
    expect(first.assetId).toBe(second.assetId);
    const assets = getStudioProject(second.graph)!.mediaAssets!;
    expect(assets).toHaveLength(1);
    await verifyStudioMediaAssets(assets);
    await expect(verifyStudioMediaAssets([{ ...assets[0], durationMs: 2001 }])).rejects.toThrow(
      'does not match its saved original',
    );
    await expect(
      verifyStudioMediaAssets([{ ...assets[0], kind: 'audio', mime: 'audio/wav' }]),
    ).rejects.toThrow('does not match its saved original');
    decodedSeconds = 9;
    await expect(verifyStudioMediaAssets(assets)).rejects.toThrow('duration does not match');
  },
);

function stubPcmDecoder(decodeAudioData: (bytes: ArrayBuffer) => Promise<unknown>) {
  vi.stubGlobal(
    'OfflineAudioContext',
    class {
      decodeAudioData = decodeAudioData;
    },
  );
}

it.each([
  ['chime-vorbis.ogg', 2.029125, 2],
  ['chime-opus.ogg', 2.04, 1],
  ['chime.flac', 2.005333, 1],
] as const)(
  'checks a late %s end time against PCM and preserves the exact original on reopen',
  async (name, time, numberOfChannels) => {
    const bytes = await recording(name);
    decodedSeconds = time;
    const decode = vi.fn(async (copy: ArrayBuffer) => {
      const transferred = structuredClone(copy, { transfer: [copy] });
      expect(sha(new Uint8Array(transferred))).toBe(sha(bytes));
      return { length: 96_000, sampleRate: 48_000, numberOfChannels };
    });
    stubPcmDecoder(decode);
    const asset = { ...(await prepareStudioMedia(file(bytes))), id: crypto.randomUUID() };
    expect(asset).toMatchObject({
      durationMs: 2000,
      sha256: sha(bytes),
      data: Buffer.from(bytes).toString('base64'),
    });
    expect(asset).not.toHaveProperty('pcm');
    await verifyStudioMediaAssets([asset]);
    expect(decode).toHaveBeenCalledTimes(2);
    await expect(verifyStudioMediaAssets([{ ...asset, durationMs: 2005 }])).rejects.toThrow(
      'does not match its saved original',
    );
  },
);

it('requires a matching PCM duration and channel count for a late clock', async () => {
  decodedSeconds = 2.04;
  const clip = file(await recording('chime-opus.ogg'));
  const check = () =>
    expect(prepareStudioMedia(clip)).rejects.toThrow(/Ogg Opus duration does not match.*PCM WAV/);
  vi.stubGlobal('OfflineAudioContext', undefined);
  await check();
  stubPcmDecoder(async () => {
    throw new Error('decoder failed');
  });
  await check();
  stubPcmDecoder(async () => ({ length: 96_000, sampleRate: 48_000, numberOfChannels: 2 }));
  await check();
  stubPcmDecoder(async () => ({ length: 96_001, sampleRate: 48_000, numberOfChannels: 1 }));
  await check();
  expect(revokeObjectUrl).toHaveBeenCalledTimes(4);
});

it('verifies unrounded FLAC samples at the source rate and limits the second decode', async () => {
  const header = await recording('chime.flac');
  const view = new DataView(header);
  // Adjust only STREAMINFO for the mocked media and PCM decoders.
  const rate = (hz: number) => {
    view.setUint32(18, (hz << 12) | (view.getUint32(18) & 0xfff));
    decodedSeconds = 96_000 / hz + 0.005;
  };
  const decode = vi.fn(async () => ({ length: 96_000, sampleRate: 44_100, numberOfChannels: 1 }));
  const context = vi.fn(
    class {
      decodeAudioData = decode;
    },
  );
  vi.stubGlobal('OfflineAudioContext', context);
  rate(44_100);
  expect((await prepareStudioMedia(file(header))).durationMs).toBe(2177);
  expect(context).toHaveBeenCalledWith(1, 1, 44_100);
  rate(900);
  await expect(prepareStudioMedia(file(header))).rejects.toThrow('duration does not match');
  expect(decode).toHaveBeenCalledOnce();
});

it('avoids a second decode for ordinary padding, early ends, large errors and MP3', async () => {
  const decode = vi.fn(async () => ({ length: 96_000, sampleRate: 48_000, numberOfChannels: 1 }));
  stubPcmDecoder(decode);
  const clip = file(await recording('chime-opus.ogg'));
  decodedSeconds = 2.0065;
  await prepareStudioMedia(clip);
  for (const time of [1.96, 2.101]) {
    decodedSeconds = time;
    await expect(prepareStudioMedia(clip)).rejects.toThrow('duration does not match');
  }
  decodedSeconds = 2.09;
  await expect(prepareStudioMedia(file(await recording('chime.mp3')))).rejects.toThrow(
    'duration does not match',
  );
  expect(decode).not.toHaveBeenCalled();
});

it('revokes the media URL when aborted during PCM confirmation', async () => {
  decodedSeconds = 2.04;
  const controller = new AbortController();
  stubPcmDecoder(async () => {
    controller.abort(new Error('Cancelled import'));
    return new Promise(() => {});
  });
  await expect(
    prepareStudioMedia(file(await recording('chime-opus.ogg')), controller.signal),
  ).rejects.toThrow('Cancelled import');
  expect(revokeObjectUrl).toHaveBeenCalledOnce();
});

it('names the specific audio codec on browser rejection and releases the failed element', async () => {
  const unsupported = await recording('chime-opus.ogg');
  const support = vi.mocked(HTMLMediaElement.prototype.canPlayType);
  support.mockReturnValue('');
  await expect(prepareStudioMedia(file(unsupported))).rejects.toThrow(
    'This browser could not decode the Ogg Opus recording',
  );
  expect(support).toHaveBeenCalledWith('audio/ogg; codecs="opus"');
  expect(createObjectUrl).not.toHaveBeenCalled();
  support.mockReturnValue('maybe');
  const failed = await recording('chime-vorbis.ogg');
  vi.spyOn(HTMLMediaElement.prototype, 'src', 'set').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    this.dispatchEvent(new Event('error'));
  });
  await expect(prepareStudioMedia(file(failed))).rejects.toThrow('could not decode the Ogg Vorbis');
  expect(revokeObjectUrl).toHaveBeenCalledOnce();
});

it('keeps Cast cues through audio replacements, and rejects an audio/video kind change even for an unused member', async () => {
  const wav = await prepareStudioMedia(file(markedWave(chunk('cue ', dword(1), marker(1, 80)))));
  const item = importStudioMedia(blankGraph('Sound'), wav);
  decodedSeconds = 2;
  const mp3 = await prepareStudioMedia(file(await recording('chime.mp3')));
  const video = await prepareStudioMedia(file(mp4Header(), 'video.mp4'));
  const change = replaceStudioCastMedia(item.graph, item.castId, mp3);
  const project = getStudioProject(change.graph)!;
  expect(project.mediaAssets).toMatchObject([{ mime: 'audio/mpeg' }]);
  expect(project.cast[0].content).toMatchObject({
    assetId: change.assetId,
    cuePoints: [{ timeMs: 10, name: '' }],
  });
  expect(() => replaceStudioCastMedia(change.graph, item.castId, video)).toThrow(
    'another audio file',
  );
  const other = importStudioMedia(change.graph, video);
  expect(() => replaceStudioCastMedia(other.graph, other.castId, mp3)).toThrow(
    'another video file',
  );
});
