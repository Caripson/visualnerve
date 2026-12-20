import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { base64url } from '../security/vault-codec';
import { withStudioProject } from './authoring';
import {
  emptyStudioProject,
  getStudioProject,
  studioCastMediaIds,
  type CastMember,
} from './document';
import {
  studioMediaBlob,
  studioMediaMetadataMatches,
  studioMediaLimits,
  type StudioMediaAssetFields,
  type StudioMediaAssetV1,
  type StudioMediaMetadata,
} from './media-definition';
import type { EmbeddedTrack } from './embedded-tracks';
import type { StudioAudioInfo } from './compressed-audio';
import type { StudioMediaCueReport } from './wav-cue-points';

export { studioMediaLimits, studioMediaMimes, type StudioMediaAssetV1 } from './media-definition';

const verifiedMedia = Symbol('verified Studio media');
const decodeTimeoutMs = 10_000;

export type PreparedStudioMedia = Readonly<StudioMediaAssetFields> & {
  readonly name: string;
  readonly [verifiedMedia]: true;
};

// Embedded markers seed new Cast members. They never become properties of a shared asset.
const embeddedCues = new WeakMap<PreparedStudioMedia, StudioMediaCueReport>();

export function studioMediaCueReport(media: PreparedStudioMedia): StudioMediaCueReport | undefined {
  const report = embeddedCues.get(media);
  return report && { ...report, points: report.points.map((point) => ({ ...point })) };
}

type MediaFormat =
  | { kind: 'audio'; mime: 'audio/wav' }
  | ({ kind: 'audio' } & StudioAudioInfo)
  | { kind: 'video'; mime: 'video/mp4' | 'video/webm' };

function ascii(bytes: Uint8Array, from: number, length: number) {
  return String.fromCharCode(...bytes.subarray(from, from + length));
}

function mpeg4(bytes: Uint8Array, view: DataView): boolean {
  for (let offset = 0; offset + 8 <= bytes.length; ) {
    const type = ascii(bytes, offset + 4, 4);
    let length = view.getUint32(offset);
    let header = 8;
    if (length === 1) {
      header = 16;
      if (offset + header > bytes.length) return false;
      length = Number(view.getBigUint64(offset + 8));
    }
    if (length < header || length > bytes.length - offset) return false;
    if (type === 'ftyp')
      return (
        length >= header + 8 &&
        (length - header) % 4 === 0 &&
        ascii(bytes, offset + header, 4) !== 'qt  '
      );
    if (type !== 'free' && type !== 'skip' && type !== 'wide') return false;
    offset += length;
  }
  return false;
}

function ebmlInteger(bytes: Uint8Array, offset: number, maximumWidth: number, size: boolean) {
  const first = bytes[offset];
  if (!first) return;
  let marker = 0x80;
  let width = 1;
  while (!(first & marker)) {
    marker /= 2;
    width++;
  }
  if (width > maximumWidth || offset + width > bytes.length) return;
  let value = size ? first & (marker - 1) : first;
  for (let cursor = offset + 1; cursor < offset + width; cursor++) {
    value = value * 256 + bytes[cursor];
  }
  return { value, next: offset + width };
}

function webm(bytes: Uint8Array, view: DataView): boolean {
  if (view.getUint32(0) !== 0x1a45dfa3) return false;
  const header = ebmlInteger(bytes, 4, 8, true);
  if (!header || header.value > bytes.length - header.next) return false;
  const end = header.next + header.value;
  for (let offset = header.next; offset < end; ) {
    const id = ebmlInteger(bytes, offset, 4, false);
    const size = id && ebmlInteger(bytes, id.next, 8, true);
    if (!size || size.next + size.value > end) return false;
    if (id.value === 0x4282)
      return size.value === 4 && ascii(bytes, size.next, size.value) === 'webm';
    offset = size.next + size.value;
  }
  return false;
}

async function mediaFormat(buffer: ArrayBuffer): Promise<MediaFormat> {
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 12) {
    const view = new DataView(buffer);
    if (
      ascii(bytes, 0, 4) === 'RIFF' &&
      ascii(bytes, 8, 4) === 'WAVE' &&
      view.getUint32(4, true) === bytes.length - 8
    )
      return { kind: 'audio', mime: 'audio/wav' };
    if (mpeg4(bytes, view)) return { kind: 'video', mime: 'video/mp4' };
    if (webm(bytes, view)) return { kind: 'video', mime: 'video/webm' };
  }
  const { inspectStudioAudio } = await import('./compressed-audio');
  const audio = inspectStudioAudio(buffer);
  if (audio) return { kind: 'audio', ...audio };
  throw new StorageError(
    422,
    'Choose a local WAV, MP3, Ogg Vorbis, Ogg Opus or FLAC audio file, or MP4/WebM video.',
  );
}

// Some decoders report a provisional end past the final sample, even
// at loadeddata. Check a bounded clip independently before accepting it.
// Limit the expected decode to 100 channel-seconds and 4.8 million samples.
async function confirmAudioClock(format: StudioAudioInfo, reportedMs: number, buffer: ArrayBuffer) {
  const { pcm } = format;
  const excess = reportedMs - format.durationMs;
  if (Math.abs(excess) <= 1 + format.paddingMs) return;
  if (
    excess > 0 &&
    excess <= 100 &&
    pcm &&
    reportedMs * pcm.channels <= 100_000 &&
    pcm.samples * pcm.channels <= 4_800_000 &&
    typeof OfflineAudioContext !== 'undefined'
  ) {
    try {
      // Decode at the stream rate so that no resampling or millisecond rounding is needed.
      const ctx = new OfflineAudioContext(1, 1, pcm.rate);
      // decodeAudioData takes ownership of its input. Preserve the original.
      const audio = await ctx.decodeAudioData(buffer.slice(0));
      if (
        audio.numberOfChannels === pcm.channels &&
        audio.sampleRate === pcm.rate &&
        audio.length === pcm.samples
      )
        return;
    } catch {
      // The independent decoder could not confirm the sample count.
    }
  }
  throw new StorageError(
    422,
    `The decoded ${format.codec} duration does not match the audio stream. Export the recording again as PCM WAV.`,
  );
}

async function readMetadata(
  element: HTMLMediaElement,
  format: MediaFormat,
  buffer: ArrayBuffer,
): Promise<StudioMediaMetadata> {
  const durationMs = Math.round(element.duration * 1000);
  if (!Number.isSafeInteger(durationMs) || durationMs <= 0)
    throw new StorageError(422, 'The media file needs a finite, positive duration.');
  if (format.kind === 'audio') {
    // Browsers include different amounts of encoder priming and final packet
    // padding in duration. Use the same stream clock on import and reopen.
    if ('codec' in format) {
      await confirmAudioClock(format, durationMs, buffer);
      return { kind: 'audio', mime: format.mime, durationMs: format.durationMs };
    }
    return { ...format, durationMs };
  }
  const { videoWidth: widthPx, videoHeight: heightPx } = element as HTMLVideoElement;
  if (!widthPx || !heightPx) throw new StorageError(422, 'The file has no playable video track.');
  if (
    widthPx > studioMediaLimits.sidePixels ||
    heightPx > studioMediaLimits.sidePixels ||
    widthPx * heightPx > studioMediaLimits.decodedPixels
  )
    throw new StorageError(
      413,
      'Studio video supports at most 4096 pixels per side and 16 million pixels.',
    );
  return { ...format, durationMs, widthPx, heightPx };
}

async function decodeMedia(
  buffer: ArrayBuffer,
  format: MediaFormat,
  signal?: AbortSignal,
): Promise<StudioMediaMetadata> {
  signal?.throwIfAborted();
  const element = document.createElement(format.kind);
  const failed = () =>
    new StorageError(
      422,
      'codec' in format
        ? `This browser could not decode the ${format.codec} recording. Try another browser or export it as a PCM WAV.`
        : 'The browser could not decode the selected media.',
    );
  const type =
    format.mime === 'audio/ogg'
      ? `audio/ogg; codecs="${format.codec === 'Ogg Opus' ? 'opus' : 'vorbis'}"`
      : format.mime;
  if (!element.canPlayType(type)) throw failed();
  element.preload = 'auto';
  element.muted = true;
  const objectUrl = URL.createObjectURL(new Blob([buffer], { type: format.mime }));
  const events = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<StudioMediaMetadata>((resolve, reject) => {
      const options = { signal: events.signal };
      signal?.addEventListener('abort', () => reject(signal.reason), options);
      // Do not infer the final compressed audio clock from loadedmetadata.
      // Keep the early dimension and duration guards for other media.
      if (!('codec' in format))
        element.addEventListener(
          'loadedmetadata',
          () => {
            void readMetadata(element, format, buffer).catch(reject);
          },
          options,
        );
      element.addEventListener(
        'loadeddata',
        () => {
          void readMetadata(element, format, buffer).then(resolve, reject);
        },
        { ...options, once: true },
      );
      element.addEventListener('error', () => reject(failed()), options);
      timer = setTimeout(
        () => reject(new StorageError(422, 'The browser did not finish reading the media file.')),
        decodeTimeoutMs,
      );
      element.src = objectUrl;
    });
  } finally {
    events.abort();
    clearTimeout(timer);
    element.removeAttribute('src');
    element.load();
    URL.revokeObjectURL(objectUrl);
  }
}

async function mediaBuffer(file: Blob, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (!file.size) throw new StorageError(422, 'The selected media file is empty.');
  if (file.size > studioMediaLimits.assetBytes)
    throw new StorageError(413, 'A Studio audio or video asset can be at most 8 MiB.');
  const buffer = await file.arrayBuffer();
  signal?.throwIfAborted();
  if (buffer.byteLength !== file.size)
    throw new StorageError(422, 'The browser could not read the complete media file.');
  return buffer;
}

async function mediaDigest(buffer: ArrayBuffer, signal?: AbortSignal) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
  signal?.throwIfAborted();
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Verify the container and browser decode before retaining the exact original bytes. */
export async function prepareStudioMedia(
  file: File,
  signal?: AbortSignal,
): Promise<PreparedStudioMedia> {
  const buffer = await mediaBuffer(file, signal);
  const metadata = await decodeMedia(buffer, await mediaFormat(buffer), signal);
  const sha256 = await mediaDigest(buffer, signal);
  const unpadded = base64url(new Uint8Array(buffer)).replaceAll('-', '+').replaceAll('_', '/');
  const prepared: PreparedStudioMedia = Object.freeze({
    ...metadata,
    [verifiedMedia]: true as const,
    name: file.name.trim() || (metadata.kind === 'audio' ? 'Audio' : 'Video'),
    formatVersion: 1,
    encoding: 'base64',
    data: unpadded.padEnd(4 * Math.ceil(buffer.byteLength / 3), '='),
    byteLength: buffer.byteLength,
    sha256,
  });
  if (metadata.mime === 'audio/wav') {
    const { readWavCuePoints } = await import('./wav-cue-points');
    signal?.throwIfAborted();
    const report = readWavCuePoints(buffer, metadata.durationMs);
    if (report) embeddedCues.set(prepared, report);
  }
  return prepared;
}

export async function verifyStudioMediaAssets(
  assets: Iterable<StudioMediaAssetV1>,
  signal?: AbortSignal,
): Promise<void> {
  const verified = new Map<string, { asset: StudioMediaAssetV1; decoded: StudioMediaMetadata }>();
  const mismatch = () => new StorageError(422, 'Studio media does not match its saved original.');
  for (const asset of assets) {
    signal?.throwIfAborted();
    const digest = asset.sha256.toLowerCase();
    const prior = verified.get(digest);
    if (prior) {
      if (
        prior.asset.data !== asset.data ||
        prior.asset.byteLength !== asset.byteLength ||
        !studioMediaMetadataMatches(prior.decoded, asset)
      )
        throw mismatch();
      continue;
    }
    const buffer = await mediaBuffer(studioMediaBlob(asset), signal);
    if (buffer.byteLength !== asset.byteLength || (await mediaDigest(buffer, signal)) !== digest)
      throw mismatch();
    const format = await mediaFormat(buffer);
    if (format.mime !== asset.mime) throw mismatch();
    const decoded = await decodeMedia(buffer, format, signal);
    if (!studioMediaMetadataMatches(decoded, asset)) throw mismatch();
    verified.set(digest, { asset, decoded });
  }
}

function attachMedia(assets: StudioMediaAssetV1[], media: PreparedStudioMedia) {
  if (media[verifiedMedia] !== true || !Object.isFrozen(media))
    throw new StorageError(422, 'Read and verify a local audio or video file before importing it.');
  const { name: _name, [verifiedMedia]: _verified, ...fields } = media;
  const existing = assets.find(
    ({ sha256, data }) => sha256.toLowerCase() === fields.sha256 || data === fields.data,
  );
  if (existing) {
    if (
      existing.data !== fields.data ||
      existing.sha256.toLowerCase() !== fields.sha256 ||
      existing.byteLength !== fields.byteLength ||
      !studioMediaMetadataMatches(existing, fields)
    )
      throw new StorageError(422, 'An existing Studio media asset has inconsistent original data.');
    return { asset: existing, assets };
  }
  const asset = { id: crypto.randomUUID(), ...fields };
  return { asset, assets: [...assets, asset] };
}

export function removeUnusedStudioMediaAssets(
  assets: StudioMediaAssetV1[],
  cast: CastMember[],
  assetIds: Iterable<string>,
): StudioMediaAssetV1[] {
  const released = new Set(assetIds);
  if (!released.size) return assets;
  for (const { content } of cast) for (const id of studioCastMediaIds(content)) released.delete(id);
  return released.size ? assets.filter(({ id }) => !released.has(id)) : assets;
}

export function studioCueImportNotice(media: PreparedStudioMedia, previous?: CastMember) {
  const report = studioMediaCueReport(media);
  if (!report) return;
  if (previous?.content.kind === 'media' && previous.content.cuePoints?.length)
    return 'Kept existing Cast cue points. Import this WAV separately to use its embedded cues.';
  const count = report.points.length;
  return [
    `Imported ${count} WAV cue point${count === 1 ? '' : 's'}.`,
    report.skipped && `Skipped ${report.skipped} unsupported or duplicate entries.`,
    report.adjusted && `Adjusted ${report.adjusted} labels.`,
  ]
    .filter(Boolean)
    .join(' ');
}

export function importStudioMedia(
  graph: Graph,
  media: PreparedStudioMedia,
  { castId = crypto.randomUUID(), name = media.name }: { castId?: string; name?: string } = {},
): { graph: Graph; assetId: string; castId: string } {
  const project = Object.hasOwn(graph.diagram.settings, 'studio')
    ? getStudioProject(graph)
    : emptyStudioProject();
  if (!project) throw new StorageError(422, 'Open a supported Studio project to edit media.');
  const { asset, assets } = attachMedia(project.mediaAssets ?? [], media);
  const cuePoints = studioMediaCueReport(media)?.points;
  const member: CastMember = {
    id: castId,
    name,
    content: { kind: 'media', assetId: asset.id, ...(cuePoints?.length && { cuePoints }) },
  };
  return {
    graph: withStudioProject(graph, {
      ...project,
      mediaAssets: assets,
      cast: [...project.cast, member],
    }),
    assetId: asset.id,
    castId,
  };
}

// Append only. Existing track numbers, saved defaults and cue references must stay stable.
export function appendStudioVideoTracks(
  graph: Graph,
  castId: string,
  additions: readonly EmbeddedTrack[],
): Graph {
  const project = getStudioProject(graph);
  const member = project?.cast.find((m) => m.id === castId);
  const content = member?.content;
  if (
    !project ||
    content?.kind !== 'media' ||
    !project.mediaAssets?.some((a) => a.id === content.assetId && a.kind === 'video')
  )
    throw new StorageError(422, 'Choose a saved Cast video.');
  if (!additions.length) throw new StorageError(422, 'Choose at least one track.');
  let assets = project.mediaAssets;
  const tracks = [...(content.tracks ?? [])];
  for (const track of additions) {
    if (track.kind === 'text') {
      tracks.push({ kind: 'text', name: track.name, cues: structuredClone(track.cues) });
    } else {
      if (track.media.kind !== 'audio')
        throw new StorageError(422, 'Choose a verified audio track.');
      const attached = attachMedia(assets, track.media);
      assets = attached.assets;
      tracks.push({ kind: 'audio', name: track.name, assetId: attached.asset.id });
    }
  }
  return withStudioProject(graph, {
    ...project,
    mediaAssets: assets,
    cast: project.cast.map((m) => (m === member ? { ...m, content: { ...content, tracks } } : m)),
  });
}

export function replaceStudioCastMedia(
  graph: Graph,
  castId: string,
  media: PreparedStudioMedia,
): { graph: Graph; assetId: string } {
  const project = getStudioProject(graph);
  const member = project?.cast.find(({ id }) => id === castId);
  if (!project || member?.content.kind !== 'media')
    throw new StorageError(422, 'Choose a Cast audio or video member to replace.');
  const previous = member.content.assetId;
  const prior = project.mediaAssets?.find((asset) => asset.id === previous);
  if (prior && prior.kind !== media.kind)
    throw new StorageError(422, `Choose another ${prior.kind} file to replace this Cast member.`);
  const { asset, assets } = attachMedia(project.mediaAssets ?? [], media);
  const cuePoints = member.content.cuePoints?.length
    ? undefined
    : studioMediaCueReport(media)?.points;
  if (previous === asset.id && !cuePoints?.length) return { graph, assetId: asset.id };
  const replacement = {
    ...member,
    content: { ...member.content, assetId: asset.id, ...(cuePoints?.length && { cuePoints }) },
  };
  const cast = project.cast.map((item) => (item === member ? replacement : item));
  return {
    graph: withStudioProject(graph, {
      ...project,
      cast,
      mediaAssets: removeUnusedStudioMediaAssets(assets, cast, [previous]),
    }),
    assetId: asset.id,
  };
}
