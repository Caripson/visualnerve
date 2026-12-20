import { isStudioCuePointName } from '../behaviors/language-contract';
import { readEmbeddedAudio } from './embedded-audio';
import { readMp4Text } from './embedded-mp4-text';
import { readWebmText } from './embedded-webm-text';
import { prepareStudioMedia, type PreparedStudioMedia } from './media-assets';
import {
  studioMediaBlob,
  studioMediaTrackLimits,
  type StudioMediaAssetV1,
  type StudioTextCue,
} from './media-definition';
import type { VideoContent } from './media-tracks';

export type EmbeddedText = { name: string; cues?: StudioTextCue[]; reason?: string };
export type EmbeddedTrack =
  | { kind: 'audio'; name: string; media: PreparedStudioMedia }
  | { kind: 'text'; name: string; cues: StudioTextCue[] };
export type EmbeddedChoice =
  | EmbeddedTrack
  | { kind: 'audio' | 'text'; name: string; reason: string };

function safeName(raw: string, fallback: string) {
  const clean = raw.trim();
  return clean && isStudioCuePointName(clean) && !/[\u202a-\u202e\u2066-\u2069]/u.test(clean)
    ? clean
    : fallback;
}

function distinctName(base: string, names: Set<string>) {
  let name = base;
  for (let n = 2; names.has(name); n++) {
    const suffix = ' (' + n + ')';
    const prefix = base
      .slice(0, studioMediaTrackLimits.nameLength - suffix.length)
      .replace(/[\uD800-\uDBFF]$/, '')
      .trimEnd();
    name = prefix + suffix;
  }
  names.add(name);
  return name;
}

/** Read the retained original only on request. A failed decoder must not hide usable subtitles. */
export async function inspectEmbeddedTracks(
  video: StudioMediaAssetV1,
  content: VideoContent,
  assets: StudioMediaAssetV1[],
  signal: AbortSignal,
): Promise<EmbeddedChoice[]> {
  signal.throwIfAborted();
  if (video.kind !== 'video' || content.assetId !== video.id)
    throw new Error('Choose a Cast video.');
  const buffer = await studioMediaBlob(video).arrayBuffer();
  signal.throwIfAborted();
  const tracks = content.tracks ?? [];
  const names = new Set(tracks.map((t) => t.name));
  const options: EmbeddedChoice[] = [];
  const existing = 'Already attached to this video.';
  const kind = 'audio';
  try {
    const streams = await readEmbeddedAudio(buffer, video.durationMs, signal);
    for (const { name: raw, file, reason } of streams) {
      signal.throwIfAborted();
      const name = safeName(raw, 'Audio');
      if (!file || reason) {
        options.push({ kind, name, reason: reason || 'Unsupported audio.' });
        continue;
      }
      try {
        const media = await prepareStudioMedia(file, signal);
        if (media.kind !== 'audio') throw new Error('Invalid soundtrack.');
        const added = tracks.find(
          (t) =>
            t.kind === 'audio' &&
            assets.some((a) => a.id === t.assetId && a.sha256.toLowerCase() === media.sha256),
        );
        options.push(
          added
            ? { kind, name: added.name, reason: existing }
            : { kind, name: distinctName(name, names), media },
        );
      } catch {
        signal.throwIfAborted();
        options.push({ kind, name, reason: 'Cannot verify this soundtrack in this browser.' });
      }
    }
  } catch {
    signal.throwIfAborted();
    options.push({ kind, name: 'Audio', reason: 'Cannot read audio tracks in this browser.' });
  }
  signal.throwIfAborted();
  try {
    const read = video.mime === 'video/mp4' ? readMp4Text : readWebmText;
    for (const { name: raw, cues, reason } of read(buffer, video.durationMs)) {
      const name = safeName(raw, 'Captions');
      if (!cues?.length || reason) {
        options.push({ kind: 'text', name, reason: reason || 'Unsupported captions.' });
        continue;
      }
      const added = tracks.find(
        (t) =>
          t.kind === 'text' &&
          t.cues.length === cues.length &&
          t.cues.every(
            (c, i) =>
              c.startMs === cues[i].startMs && c.endMs === cues[i].endMs && c.text === cues[i].text,
          ),
      );
      options.push(
        added
          ? { kind: 'text', name: added.name, reason: existing }
          : { kind: 'text', name: distinctName(name, names), cues },
      );
    }
  } catch {
    options.push({
      kind: 'text',
      name: 'Captions',
      reason: 'Cannot read the caption tracks in this file.',
    });
  }
  return options;
}
