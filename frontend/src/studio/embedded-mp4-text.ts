import { isStudioCuePointName } from '../behaviors/language-contract';
import type { EmbeddedText } from './embedded-tracks';
import {
  isStudioTextCueText,
  studioMediaLimits,
  studioMediaTrackLimits,
  type StudioTextCue,
} from './media-definition';
import { Box, movieSamples, movieTimes, one } from './movie-boxes';
import { captionFileLimit } from './text-tracks';

class CaptionError extends Error {}
function check(ok: unknown, reason = 'Invalid MP4 caption track.'): asserts ok {
  if (!ok) throw new CaptionError(reason);
}

const utf8 = new TextDecoder('utf-8', { fatal: true });
const plainOnly = 'Use plain captions without markup, positioning or styles.';

function trackName(track: Box[], packed: number) {
  const title = track
    .find((b) => b.type === 'udta')
    ?.children()
    .find((b) => b.type === 'name');
  if (title && title.byteLength <= 4 * studioMediaTrackLimits.nameLength) {
    const name = new TextDecoder().decode(title.data).replace(/\0$/, '').trim();
    if (name && isStudioCuePointName(name) && !/\p{Cf}/u.test(name)) return name;
  }
  // ISO BMFF packs three lowercase ISO 639-2 letters into fifteen bits.
  const language = String.fromCharCode(...[10, 5, 0].map((n) => 96 + ((packed >> n) & 31)));
  return /^[a-z]{3}$/.test(language) && language !== 'und' ? 'Captions · ' + language : 'Captions';
}

function timescale(header: Box) {
  const version = header.getUint8(0);
  check(version <= 1);
  const scale = header.getUint32(version ? 20 : 12);
  check(scale > 0);
  return scale;
}

// Map stts media ticks into movie time. An optional empty edit delays the
// track. A single rate-one edit may trim one or both ends of the media.
function editWindow(track: Box[], movieScale: number) {
  if (!track.some((b) => b.type === 'edts')) return { delay: 0, offset: 0, length: Infinity };
  const elst = one(one(track, 'edts').children(), 'elst');
  const version = elst.getUint8(0);
  const count = elst.getUint32(4);
  const width = version ? 8 : 4;
  const stride = 2 * width + 4;
  const reason = 'Unsupported MP4 caption edits.';
  check(
    version <= 1 && (count === 1 || count === 2) && elst.byteLength === 8 + count * stride,
    reason,
  );
  let delay = 0,
    offset = 0,
    length = 0;
  for (let i = 0; i < count; i++) {
    const at = 8 + i * stride;
    const duration = version ? Number(elst.getBigUint64(at)) : elst.getUint32(at);
    const start = version ? Number(elst.getBigInt64(at + width)) : elst.getInt32(at + width);
    check(
      Number.isSafeInteger(duration) &&
        duration > 0 &&
        Number.isSafeInteger(start) &&
        elst.getInt32(at + 2 * width) === 65536,
      reason,
    );
    if (i < count - 1) {
      check(start === -1, reason);
      delay = duration / movieScale;
    } else {
      check(start >= 0, reason);
      offset = start;
      length = duration / movieScale;
    }
  }
  return { delay, offset, length };
}

// 3GPP timed text. The 16-bit count includes any UTF-16 BOM. A zero-byte
// string clears the screen. Trailing modifiers are outside the plain subset.
function tx3g(sample: Box) {
  const size = sample.getUint16(0);
  check(size === sample.byteLength - 2, plainOnly);
  if (!size) return;
  const bytes = sample.data.subarray(2);
  if (size >= 2 && [0xfffe, 0xfeff].includes(sample.getUint16(2))) {
    const encoding = bytes[0] === 0xff ? 'utf-16le' : 'utf-16be';
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  }
  return utf8.decode(bytes);
}

function wvtt(sample: Box) {
  const boxes = sample.children().filter((b) => b.type !== 'vtta');
  check(boxes.length === 1, 'Use one MP4 caption at a time.');
  if (boxes[0].type === 'vtte' && !boxes[0].byteLength) return;
  const parts = one(boxes, 'vttc').children();
  check(
    parts.every(
      (b) => b.type === 'payl' || b.type === 'iden' || (b.type === 'sttg' && !b.byteLength),
    ),
    plainOnly,
  );
  const payload = utf8.decode(one(parts, 'payl').data);
  check(!payload.includes('-->') && !/<|&(?:\w+|#\w+);/.test(payload), plainOnly);
  return payload;
}

function captionTable(mdia: Box[]) {
  const info = one(mdia, 'minf').children();
  const dref = one(one(info, 'dinf').children(), 'dref');
  const entries = dref.children(8);
  check(
    dref.getUint32(4) === 1 &&
      entries.length === 1 &&
      entries[0].type === 'url ' &&
      entries[0].byteLength === 4 &&
      entries[0].getUint32(0) === 1,
    'Use self-contained MP4 captions.',
  );
  const table = one(info, 'stbl').children();
  check(
    !table.some((b) => ['ctts', 'co64', 'stz2', 'senc', 'saiz', 'saio'].includes(b.type)),
    'Unsupported MP4 caption table or protected track.',
  );
  const stsd = one(table, 'stsd');
  const descriptions = stsd.children(8);
  const desc = descriptions[0];
  check(
    stsd.getUint32(4) === 1 &&
      descriptions.length === 1 &&
      desc.getUint16(6) === 1 &&
      ['tx3g', 'wvtt'].includes(desc.type),
    'Use plain MP4 timed text (tx3g) or WebVTT (wvtt).',
  );
  const header = desc.type === 'tx3g' ? 38 : 8;
  check(desc.byteLength >= header);
  const fields = desc.children(header);
  check(!fields.some((b) => b.type === 'sinf'), 'Protected MP4 caption tracks are unsupported.');
  if (desc.type === 'wvtt') {
    const config = one(fields, 'vttC');
    check(
      config.byteLength <= 4096 &&
        /^WEBVTT(?:[ \t][^\r\n]*)?$/.test(utf8.decode(config.data).trim()),
      plainOnly,
    );
  }
  return { table, read: desc.type === 'tx3g' ? tx3g : wvtt };
}

function captions(track: Box[], mdia: Box[], media: Box, movieScale: number, durationMs: number) {
  const mdhd = one(mdia, 'mdhd');
  const scale = timescale(mdhd);
  const duration = mdhd.getUint8(0) ? Number(mdhd.getBigUint64(24)) : mdhd.getUint32(16);
  const { delay, offset, length } = editWindow(track, movieScale);
  const { table, read } = captionTable(mdia);

  // Allow a gap before each cue and one final clear. Consecutive samples
  // cannot overlap or repeatedly expand the same bytes via forged offsets.
  const samples = movieSamples(
    table,
    { start: media.byteOffset, data: media.data },
    2 * studioMediaTrackLimits.cues + 1,
  );
  const ticks = movieTimes(table, samples.length, true);
  check(ticks[samples.length] === duration && offset < duration);
  const cues: StudioTextCue[] = [];
  let total = 0,
    previousEnd = 0;
  for (const [i, bytes] of samples.entries()) {
    total += bytes.byteLength;
    check(total <= captionFileLimit && bytes.byteOffset >= previousEnd && bytes.byteLength <= 4096);
    previousEnd = bytes.byteOffset + bytes.byteLength;
    const payload = read(new Box(bytes));
    if (payload === undefined) continue;
    const text = payload.replace(/\r\n?/g, '\n');
    check(isStudioTextCueText(text) && !/<[^>]*>|\n[ \t]*\n/.test(text), plainOnly);
    const start = (ticks[i] - offset) / scale;
    const end = (ticks[i + 1] - offset) / scale;
    if (end <= 0 || start >= length) continue;
    const startMs = Math.round(1000 * (delay + Math.max(0, start)));
    const endMs = Math.round(1000 * (delay + Math.min(length, end)));
    check(startMs < endMs && endMs <= durationMs, 'Check MP4 caption timing against the video.');
    check(cues.length < studioMediaTrackLimits.cues, 'Use up to 1,000 captions per track.');
    cues.push({ startMs, endMs, text });
  }
  check(cues.length, 'The track has no visible captions.');
  return cues;
}

/** Read local caption tables only. A bad track must not hide valid siblings. */
export function readMp4Text(buffer: ArrayBuffer, durationMs: number): EmbeddedText[] {
  const tracks: EmbeddedText[] = [];
  try {
    check(
      buffer.byteLength <= studioMediaLimits.assetBytes &&
        Number.isSafeInteger(durationMs) &&
        durationMs > 0,
    );
    const file = new Box(new Uint8Array(buffer)).children();
    const movie = one(file, 'moov').children();
    const fragmented = file.some((b) => b.type === 'moof') || movie.some((b) => b.type === 'mvex');
    for (const box of movie) {
      if (box.type !== 'trak') continue;
      // Count failures too, even when a malformed track has no handler.
      if (tracks.length >= studioMediaTrackLimits.tracks) break;
      let name = 'Captions';
      try {
        const track = box.children();
        const mdia = one(track, 'mdia').children();
        if (!['text', 'sbtl', 'subt', 'clcp'].includes(one(mdia, 'hdlr').code(8))) continue;
        const mdhd = one(mdia, 'mdhd');
        name = trackName(track, mdhd.getUint16(mdhd.getUint8(0) ? 32 : 20));
        check(!fragmented, 'Fragmented MP4 captions are unsupported.');
        const cues = captions(
          track,
          mdia,
          one(file, 'mdat'),
          timescale(one(movie, 'mvhd')),
          durationMs,
        );
        tracks.push({ name, cues });
      } catch (error) {
        tracks.push({
          name,
          reason:
            error instanceof CaptionError
              ? error.message
              : 'Invalid or unsupported MP4 caption track.',
        });
      }
    }
  } catch {
    return [{ name: 'Captions', reason: 'Cannot read MP4 caption tables.' }];
  }
  return tracks;
}
