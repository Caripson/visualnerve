import type { EmbeddedText } from './embedded-tracks';
import {
  isStudioTextCueText,
  studioMediaLimits,
  studioMediaTrackLimits,
  type StudioTextCue,
} from './media-definition';
import { captionFileLimit } from './text-tracks';

type Track = {
  name: string;
  cues: StudioTextCue[];
  endTicks: number;
  bytes: number;
  reason?: string;
};

function invalid(): never {
  throw new Error('Invalid WebM data.');
}

function uint(bytes?: Uint8Array) {
  if (!bytes?.length || bytes.length > 8) invalid();
  let n = 0;
  for (const byte of bytes) n = n * 256 + byte;
  if (!Number.isSafeInteger(n)) invalid();
  return n;
}

// In EBML the leading bit encodes the width. Only element IDs retain it.
function vint(bytes: Uint8Array, at: number, kind: 'id' | 'size' | 'track') {
  if (!bytes[at]) invalid();
  const width = Math.clz32(bytes[at]) - 23;
  const next = at + width;
  if (next > bytes.length || (kind === 'id' && width > 4)) invalid();
  const marker = 1 << (8 - width);
  let value = kind === 'id' ? bytes[at] : bytes[at] - marker;
  let unknown = kind === 'size' && value === marker - 1;
  for (let i = at + 1; i < next; i++) {
    value = value * 256 + bytes[i];
    unknown &&= bytes[i] === 255;
  }
  if (!unknown && !Number.isSafeInteger(value)) invalid();
  return { value, next, unknown };
}

const segmentId = 0x18538067;
const clusterId = 0x1f43b675;

function ebmlReader() {
  // Bound visits even for files packed with zero-size elements. Each subarray
  // is a view confined to its parent. Never follow offsets from the seek table.
  let visits = 250_000;
  function* children(parent: Uint8Array) {
    for (let at = 0; at < parent.length; ) {
      if (--visits < 0) invalid();
      const id = vint(parent, at, 'id');
      const size = vint(parent, id.next, 'size');
      if (size.unknown && id.value !== segmentId) invalid();
      const end = size.unknown ? parent.length : size.next + size.value;
      if (end > parent.length) invalid();
      yield { id: id.value, data: parent.subarray(size.next, end) };
      at = end;
    }
  }

  function fields(parent: Uint8Array, ...ids: number[]) {
    const found = new Map<number, Uint8Array>();
    for (const { id, data } of children(parent)) {
      if (!ids.includes(id)) continue;
      if (found.has(id)) invalid();
      found.set(id, data);
    }
    return found;
  }
  return { children, fields };
}

const decoder = new TextDecoder('utf-8', { fatal: true });
function label(data?: Uint8Array) {
  if (!data || data.length > 4 * studioMediaTrackLimits.nameLength) return '';
  const text = new TextDecoder().decode(data).replace(/\0+$/, '').trim();
  return /[\p{Cc}\p{Cf}\uFFFD]/u.test(text) ? '' : text;
}

function readTracks(reader: ReturnType<typeof ebmlReader>, entries: Uint8Array) {
  const tracks = new Map<number, Track>();
  const numbers = new Set<number>();
  for (const { id, data } of reader.children(entries)) {
    if (id !== 0xae) continue; // TrackEntry
    const f = reader.fields(
      data,
      0xd7,
      0x83,
      0x86,
      0x536e,
      0x22b59d,
      0x22b59c, // number, type, codec, title, languages
      0x6d80,
      0x63a2,
      0x23314f,
      0x537f,
      0x56aa, // encodings, private data, scale, offset, delay
    );
    const n = uint(f.get(0xd7));
    if (!n || numbers.size >= 64 || numbers.has(n)) invalid();
    numbers.add(n);
    if (uint(f.get(0x83)) !== 0x11) continue; // Exclude metadata and descriptions.
    if (tracks.size > studioMediaTrackLimits.tracks) continue;
    const language = label(f.get(0x22b59d) ?? f.get(0x22b59c));
    const name =
      label(f.get(0x536e)) ||
      (language && language !== 'und' ? 'Captions · ' + language : 'WebVTT ' + n);
    const track: Track = { name, cues: [], endTicks: 0, bytes: 0 };
    const codec = label(f.get(0x86));
    if (tracks.size === studioMediaTrackLimits.tracks)
      track.reason = 'Only the first 16 WebM caption tracks can be read.';
    else if (codec !== 'D_WEBVTT/SUBTITLES' && codec !== 'D_WEBVTT/CAPTIONS')
      track.reason = 'Only embedded WebVTT subtitles and captions are supported in WebM.';
    else if (f.has(0x6d80) || f.has(0x63a2))
      track.reason = 'Encoded or encrypted WebVTT captions are unsupported.';
    else if (f.has(0x23314f) || f.has(0x537f) || f.has(0x56aa))
      track.reason = 'WebVTT captions with custom track timing are unsupported.';
    tracks.set(n, track);
  }
  return tracks;
}

// https://www.webmproject.org/docs/container/#webvtt-guidelines
// A WebM WebVTT Block stores identifier, settings and payload on separate lines.
// Capture the plain payload only, rejecting positioning, markup and empty cues.
function payload(bytes: Uint8Array) {
  if (bytes.length > 4096) invalid();
  const source = decoder.decode(bytes).replace(/\r\n?/g, '\n');
  const first = source.indexOf('\n');
  if (first < 0 || !source.startsWith('\n\n', first) || source.includes('-->')) invalid();
  const text = source.slice(first + 2);
  if (!isStudioTextCueText(text) || /<|&(?:\w+|#\w+);|\n[ \t]*\n/.test(text)) invalid();
  return text;
}

function readCluster(
  reader: ReturnType<typeof ebmlReader>,
  cluster: Uint8Array,
  tracks: Map<number, Track>,
  scale: number,
  durationMs: number,
) {
  let timestamp: number | undefined;
  for (const { id, data } of reader.children(cluster)) {
    if (id === 0xe7) {
      if (timestamp !== undefined) invalid();
      timestamp = uint(data);
    }
    if (id !== 0xa0 && id !== 0xa3) continue; // BlockGroup or SimpleBlock
    const group = id === 0xa0 ? reader.fields(data, 0xa1, 0x9b, 0x75a1, 0x75a2) : undefined;
    const block = group ? group.get(0xa1) : data;
    if (!block) invalid();
    const { value, next } = vint(block, 0, 'track');
    const track = tracks.get(value);
    if (!track || track.reason) continue;
    if (track.cues.length >= studioMediaTrackLimits.cues) {
      track.reason = 'Use up to 1,000 WebVTT captions per track.';
      continue;
    }
    track.bytes += block.length;
    if (track.bytes > captionFileLimit) {
      track.reason = 'Use up to 1 MiB per WebVTT track.';
      continue;
    }
    try {
      // Only a single, visible cue with explicit BlockDuration. No lacing,
      // BlockAdditions or DiscardPadding. The relative time is signed.
      if (
        !group ||
        group.has(0x75a1) ||
        group.has(0x75a2) ||
        block[next + 2] !== 0 ||
        timestamp === undefined
      )
        invalid();
      const start = timestamp + new DataView(block.buffer, block.byteOffset + next, 2).getInt16(0);
      const end = start + uint(group.get(0x9b));
      const startMs = Math.round((start * scale) / 1e6);
      const endMs = Math.round((end * scale) / 1e6);
      if (
        start < track.endTicks ||
        !Number.isSafeInteger(end * scale) ||
        endMs <= startMs ||
        endMs > durationMs
      ) {
        track.reason = 'WebVTT captions overlap, have invalid times or extend beyond the video.';
        continue;
      }
      track.cues.push({ startMs, endMs, text: payload(block.subarray(next + 3)) });
      track.endTicks = end;
    } catch {
      track.reason = 'Use plain UTF-8 WebVTT cues with explicit durations and no positioning.';
    }
  }
}

/** Read embedded captions from one verified WebM. Never return a partial caption track. */
export function readWebmText(buffer: ArrayBuffer, durationMs: number): EmbeddedText[] {
  try {
    if (
      buffer.byteLength > studioMediaLimits.assetBytes ||
      !Number.isSafeInteger(durationMs) ||
      durationMs <= 0
    )
      invalid();
    const reader = ebmlReader();
    const file = reader.fields(new Uint8Array(buffer), 0x1a45dfa3, segmentId);
    const header = file.get(0x1a45dfa3);
    const segment = file.get(segmentId);
    if (!header || !segment || label(reader.fields(header, 0x4282).get(0x4282)) !== 'webm')
      invalid();
    const meta = reader.fields(segment, 0x1549a966, 0x1654ae6b);
    const entries = meta.get(0x1654ae6b);
    if (!entries) invalid();
    const tracks = readTracks(reader, entries);
    if (!tracks.size) return [];
    const info = meta.get(0x1549a966);
    const timecodeScale = info && reader.fields(info, 0x2ad7b1).get(0x2ad7b1);
    const scale = timecodeScale ? uint(timecodeScale) : 1_000_000;
    if (!scale) invalid();
    for (const { id, data } of reader.children(segment))
      if (id === clusterId) readCluster(reader, data, tracks, scale, durationMs);
    return Array.from(tracks.values(), ({ name, cues, reason }) =>
      reason || !cues.length
        ? { name, reason: reason ?? 'No WebVTT captions found.' }
        : { name, cues },
    );
  } catch {
    return [{ name: 'WebM captions', reason: 'Unsupported or incomplete WebM structure.' }];
  }
}
