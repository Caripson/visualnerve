import { StorageError } from '../model/errors';

export type StudioAudioInfo = {
  mime: 'audio/mpeg' | 'audio/ogg' | 'audio/flac';
  codec: 'MP3' | 'Ogg Vorbis' | 'Ogg Opus' | 'FLAC';
  durationMs: number;
  /** Bounds on decoder rounding and extra frames. Never part of the saved clock. */
  paddingMs: number;
  /** Native sample clock for independently checking Ogg and FLAC. */
  pcm?: { channels: number; samples: number; rate: number };
};

function invalid(format: string): never {
  throw new StorageError(422, `Choose a complete ${format} recording with a known duration.`);
}

function matches(bytes: Uint8Array, start: number, tag: string) {
  for (let i = 0; i < tag.length; i++) if (bytes[start + i] !== tag.charCodeAt(i)) return false;
  return true;
}

function duration(samples: number, rate: number, format: string) {
  const ms = Math.round((samples * 1000) / rate);
  if (!Number.isSafeInteger(ms) || ms < 1) invalid(format);
  return ms;
}

// ID3v2 sizes use only the low seven bits of each byte. Both the header and
// the optional v2.4 footer are outside the declared payload.
function skipTags(bytes: Uint8Array) {
  let at = 0;
  while (matches(bytes, at, 'ID3')) {
    const version = bytes[at + 3];
    if (at + 10 > bytes.length || version < 2 || version > 4) invalid('ID3-tagged audio');
    let size = 0;
    for (let index = at + 6; index < at + 10; index++) {
      if (bytes[index] > 127) invalid('ID3-tagged audio');
      size = size * 128 + bytes[index];
    }
    const footer = version === 4 && bytes[at + 5] & 16;
    at += size + 10;
    if (footer) {
      if (!matches(bytes, at, '3DI')) invalid('ID3-tagged audio');
      at += 10;
    }
    if (at >= bytes.length) invalid('ID3-tagged audio');
  }
  return at;
}

const mpeg1Kbps = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const mpeg2Kbps = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];

function mp3(bytes: Uint8Array, view: DataView, at: number): StudioAudioInfo {
  const end = matches(bytes, bytes.length - 128, 'TAG') ? bytes.length - 128 : bytes.length;
  let rate = 0;
  let frames = 0;
  let declared: number | undefined;
  let trim = 0;
  while (at < end) {
    if (end - at < 4 || bytes[at] !== 255 || (bytes[at + 1] & 0xe6) !== 0xe2) invalid('MP3');
    const version = (bytes[at + 1] >> 3) & 3;
    const high = version === 3;
    const divider = high ? 1 : version === 2 ? 2 : 4;
    const hz = [44100, 48000, 32000][(bytes[at + 2] >> 2) & 3] / divider;
    const kbps = (high ? mpeg1Kbps : mpeg2Kbps)[bytes[at + 2] >> 4];
    if (version === 1 || !hz || !kbps || (rate && rate !== hz)) invalid('MP3');
    const padding = (bytes[at + 2] >> 1) & 1;
    const next = at + Math.floor(((high ? 144000 : 72000) * kbps) / hz) + padding;
    if (next > end) invalid('MP3');
    if (!rate) {
      rate = hz;
      const mono = bytes[at + 3] >> 6 === 3;
      const side = high ? (mono ? 17 : 32) : mono ? 9 : 17;
      let tag = at + 4 + side;
      const xing = (p: number) => matches(bytes, p, 'Xing') || matches(bytes, p, 'Info');
      if (!(bytes[at + 1] & 1) && !xing(tag)) tag += 2;
      // The Xing/Info frame is metadata. LAME-compatible encoders put the
      // delay and trailing padding in two adjacent 12-bit fields.
      if (tag + 8 <= next && xing(tag)) {
        const flags = view.getUint32(tag + 4);
        let pos = tag + 8;
        if (flags & 1) {
          if (pos + 4 > next) invalid('MP3');
          declared = view.getUint32(pos);
          pos += 4;
        }
        if (flags & 2) pos += 4;
        if (flags & 4) pos += 100;
        if (flags & 8) pos += 4;
        if (pos > next) invalid('MP3');
        if (pos + 24 <= next && ['LAME', 'Lavc', 'Lavf'].some((id) => matches(bytes, pos, id))) {
          trim = (view.getUint16(pos + 21) >> 4) + (view.getUint16(pos + 22) & 4095);
        }
        at = next;
        continue;
      }
    }
    frames++;
    at = next;
  }
  if (declared !== undefined && declared !== frames) invalid('MP3');
  const frameSamples = rate >= 32000 ? 1152 : 576;
  return {
    mime: 'audio/mpeg',
    codec: 'MP3',
    durationMs: duration(frames * frameSamples - trim, rate, 'MP3'),
    paddingMs: Math.ceil(((trim + frameSamples) * 1000) / rate),
  };
}

// Both Ogg pages and FLAC frames store a forward CRC with an initial value of
// zero (RFC 3533 §6, RFC 9639 §9.3). Keep the 16-bit polynomial left aligned.
function table(poly: number) {
  return Uint32Array.from({ length: 256 }, (_, i) => {
    let n = i << 24;
    for (let bit = 0; bit < 8; bit++) n = (n << 1) ^ (n < 0 ? poly : 0);
    return n;
  });
}
const oggCRC = table(0x04c11db7);
const flacCRC = table(0x80050000);
const flacHeaderCRC = table(0x07000000);

// A damaged file can end exactly between frames with a valid CRC but fewer
// samples than STREAMINFO promises. Count samples in complete frame headers.
function flacBlockSamples(bytes: Uint8Array, start: number) {
  const block = bytes[start + 2] >> 4;
  const rate = bytes[start + 2] & 15;
  if (!block || rate === 15) return 0;
  // Skip the UTF-8-like coded frame/sample number (RFC 9639 §9.1.6).
  const lead = bytes[start + 4];
  const width = Math.clz32(~lead << 24);
  if (width === 1 || width === 8) return 0;
  let at = start + 4 + Math.max(1, width);
  let samples: number;
  if (block === 6) samples = bytes[at++] + 1;
  else if (block === 7) {
    samples = bytes[at] * 256 + bytes[at + 1] + 1;
    at += 2;
  } else if (block === 1) samples = 192;
  else if (block < 6) samples = 576 << (block - 2);
  else samples = 256 << (block - 8);
  if (rate === 12) at++;
  if (rate === 13 || rate === 14) at += 2;
  if (at + 3 >= bytes.length) return 0;
  let crc = 0;
  for (let i = start; i <= at; i++) crc = flacHeaderCRC[(crc >>> 24) ^ bytes[i]];
  return crc ? 0 : samples;
}

function flac(bytes: Uint8Array, view: DataView, at: number): StudioAudioInfo {
  // STREAMINFO starts with 10 bytes of block/frame sizes. Sample rate and
  // total samples occupy the first 20 and last 36 bits of the next 8 bytes.
  const first = at + 4;
  if (first + 38 > bytes.length || (view.getUint32(first) & 0x7fffffff) !== 34) invalid('FLAC');
  const rate = view.getUint32(first + 14) >>> 12;
  const samples = (bytes[first + 17] & 15) * 2 ** 32 + view.getUint32(first + 18);
  const minBlock = view.getUint16(first + 4);
  if (minBlock < 16 || minBlock > view.getUint16(first + 6)) invalid('FLAC');
  at = first;
  for (;;) {
    if (at + 4 > bytes.length) invalid('FLAC');
    const type = bytes[at] & 127;
    if ((type === 0 && at !== first) || type === 127) invalid('FLAC');
    const last = bytes[at] & 128;
    at += 4 + (view.getUint32(at) & 0xffffff);
    if (last) break;
  }
  if (at + 10 > bytes.length || (view.getUint16(at) & 0xfffe) !== 0xfff8) invalid('FLAC');
  // Each complete frame including its footer has zero remainder. Scanning
  // them together catches truncated tails without decoding compressed samples.
  let crc = 0;
  let counted = 0;
  const strategy = bytes[at + 1];
  for (; at < bytes.length; at++) {
    if (!crc && bytes[at] === 255 && bytes[at + 1] === strategy)
      counted += flacBlockSamples(bytes, at);
    crc = (crc << 8) ^ flacCRC[(crc >>> 24) ^ bytes[at]];
  }
  if (crc || counted !== samples) invalid('FLAC');
  return {
    mime: 'audio/flac',
    codec: 'FLAC',
    pcm: { channels: 1 + ((bytes[first + 16] >> 1) & 7), samples, rate },
    durationMs: duration(samples, rate, 'FLAC'),
    paddingMs: 0,
  };
}

// RFC 6716 §3.1. Opus granule positions always count 48 kHz samples.
function opusSamples(toc: number, second: number, length: number) {
  const code = toc & 3;
  const frames = code === 3 ? second & 63 : code === 0 ? 1 : 2;
  const mode = (toc >> 3) & 3;
  const frame =
    toc & 128
      ? 120 << mode
      : (toc & 96) === 96
        ? 480 << (mode & 1)
        : mode === 3
          ? 2880
          : 480 << mode;
  const count = frames * frame;
  if (!length || (code === 3 && length < 2) || !count || count > 5760) invalid('Ogg Opus');
  return count;
}

function ogg(bytes: Uint8Array, view: DataView): StudioAudioInfo {
  let opus = false;
  let channels = 0;
  let rate = 0;
  let skip = 0;
  let overlap = 0;
  let firstSample: number | undefined;
  let last = 0;
  let pages = 0;
  let packets = 0;
  let packetStart = 0;
  let packetBytes = 0;
  for (let at = 0; at < bytes.length; ) {
    if (at + 27 > bytes.length || !matches(bytes, at, 'OggS') || bytes[at + 4] !== 0)
      invalid('Ogg');
    const flags = bytes[at + 5];
    if ((at && flags & 2) || view.getUint32(at + 14) !== view.getUint32(14))
      throw new StorageError(
        422,
        'Choose one Ogg audio stream. Chained and multiplexed recordings are unsupported.',
      );
    if (
      flags > 7 ||
      (!at && flags !== 2) ||
      Boolean(flags & 1) !== Boolean(packetBytes) ||
      view.getUint32(at + 18, true) !== pages++
    )
      invalid('Ogg');
    const segments = bytes[at + 26];
    const data = at + 27 + segments;
    let end = data;
    if (data > bytes.length) invalid('Ogg');
    let audioSamples = 0;
    const before = packets;
    for (let lace = at + 27; lace < data; lace++) {
      if (!packetBytes) packetStart = end;
      const size = bytes[lace];
      end += size;
      if (end > bytes.length) invalid('Ogg');
      packetBytes += size;
      if (size === 255) continue;
      // Even if a packet spans pages, its first segment has the full header.
      if (!packets) {
        if (packetBytes >= 19 && matches(bytes, packetStart, 'OpusHead')) {
          opus = true;
          channels = bytes[packetStart + 9];
          if (bytes[packetStart + 8] > 15 || !bytes[packetStart + 9]) invalid('Ogg Opus');
          rate = 48000;
          skip = view.getUint16(packetStart + 10, true);
        } else if (packetBytes === 30 && matches(bytes, packetStart, '\x01vorbis')) {
          if (
            view.getUint32(packetStart + 7) ||
            !bytes[packetStart + 11] ||
            !(bytes[packetStart + 29] & 1)
          )
            invalid('Ogg Vorbis');
          channels = bytes[packetStart + 11];
          rate = view.getUint32(packetStart + 12, true);
          const small = bytes[packetStart + 28] & 15;
          const large = bytes[packetStart + 28] >> 4;
          if (small < 6 || large > 13 || large < small) invalid('Ogg Vorbis');
          overlap = (1 << large) / 2;
        } else throw new StorageError(422, 'Choose Ogg audio encoded as Vorbis or Opus.');
      } else if (packets === 1) {
        const magic = opus ? 'OpusTags' : '\x03vorbis';
        if (packetBytes < magic.length || !matches(bytes, packetStart, magic)) invalid('Ogg');
      } else if (!opus && packets === 2) {
        if (packetBytes < 7 || !matches(bytes, packetStart, '\x05vorbis')) invalid('Ogg Vorbis');
      } else if (opus && firstSample === undefined) {
        audioSamples += opusSamples(bytes[packetStart], bytes[packetStart + 1], packetBytes);
      }
      packets++;
      packetBytes = 0;
    }
    const granule = Number(view.getBigInt64(at + 6, true));
    if (!at && (packets !== 1 || packetBytes || granule !== 0)) invalid('Ogg');
    if (!Number.isSafeInteger(granule) || (packets === before ? granule !== -1 : granule < last))
      invalid('Ogg');
    if (granule >= 0) last = granule;
    if (audioSamples) {
      // Cropped Opus streams may start at a nonzero timestamp (RFC 7845 §4.5).
      if (!(flags & 4) && granule < audioSamples) invalid('Ogg Opus');
      firstSample = Math.max(0, granule - audioSamples);
    }
    let crc = 0;
    for (let i = at; i < end; i++) {
      const byte = i >= at + 22 && i < at + 26 ? 0 : bytes[i];
      crc = (crc << 8) ^ oggCRC[(crc >>> 24) ^ byte];
    }
    if (crc >>> 0 !== view.getUint32(at + 22, true)) invalid('Ogg');
    if (flags & 4) {
      if (end !== bytes.length)
        throw new StorageError(422, 'Choose a single Ogg stream without trailing data.');
      if (packetBytes || packets < (opus ? 3 : 4)) invalid('Ogg');
      const codec = opus ? 'Ogg Opus' : 'Ogg Vorbis';
      const samples = last - (firstSample ?? 0) - skip;
      return {
        mime: 'audio/ogg',
        codec,
        pcm: { channels, samples, rate },
        durationMs: duration(samples, rate, codec),
        paddingMs: Math.ceil(((skip + overlap) * 1000) / rate),
      };
    }
    at = end;
  }
  invalid('Ogg');
}

/** Source time comes from the original bytes. The browser must still decode them. */
export function inspectStudioAudio(buffer: ArrayBuffer): StudioAudioInfo | undefined {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  if (matches(bytes, 0, 'OggS')) return ogg(bytes, view);
  const at = skipTags(bytes);
  if (matches(bytes, at, 'fLaC')) return flac(bytes, view, at);
  if (bytes[at] === 255 && (bytes[at + 1] & 0xe0) === 0xe0) return mp3(bytes, view, at);
  if (at) invalid('MP3');
}
