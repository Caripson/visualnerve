import type { StudioBitmap } from './bitmap';
import { GifPalette, type IndexedGifFrame } from './gif-palette';

export interface StudioGif {
  width: number;
  height: number;
  /** Additional plays, with zero meaning forever. Absent for a single play. */
  loopCount?: number;
  frames: { image: StudioBitmap; delayMs: number; indexed?: IndexedGifFrame }[];
  colors?: string[];
}

interface Region {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Control {
  delayMs: number;
  disposal: number;
  transparent?: number;
}

// Bound work between opportunities to cancel, including long chains of empty
// extensions, repeated LZW clears, and very high compression ratios.
const sliceSize = 262_144;
const maxBytes = 8 * 1024 * 1024;
class GifReader {
  at = 0;
  remaining = sliceSize;

  constructor(
    readonly bytes: Uint8Array,
    readonly signal?: AbortSignal,
  ) {}

  async pause() {
    this.signal?.throwIfAborted();
    await new Promise<void>((resume) => setTimeout(resume, 0));
    this.signal?.throwIfAborted();
    this.remaining = sliceSize;
  }

  byte() {
    if (this.at >= this.bytes.length) throw new Error('Truncated GIF data.');
    return this.bytes[this.at++];
  }

  word() {
    return this.byte() | (this.byte() << 8);
  }

  skip(count: number) {
    this.at += count;
    if (this.at > this.bytes.length) throw new Error('Truncated GIF block.');
  }

  label(length: number) {
    const start = this.at;
    this.skip(length);
    return String.fromCharCode(...this.bytes.subarray(start, this.at));
  }

  palette(flags: number) {
    if (!(flags & 0x80)) return;
    const table = new Uint32Array(2 << (flags & 7));
    // Both palette and destination use native words over RGBA bytes.
    const rgba = new Uint8Array(table.buffer);
    for (let i = 0; i < rgba.length; i += 4) {
      rgba[i] = this.byte();
      rgba[i + 1] = this.byte();
      rgba[i + 2] = this.byte();
      rgba[i + 3] = 255;
    }
    return table;
  }
}

async function extension(
  reader: GifReader,
  gif: StudioGif,
  control?: Control,
): Promise<Control | undefined> {
  const kind = reader.byte();
  if (kind === 0xf9) {
    if (control || reader.byte() !== 4) throw new Error('Invalid GIF graphic control block.');
    const flags = reader.byte();
    const disposal = (flags >> 2) & 7;
    const delayMs = 10 * reader.word();
    const index = reader.byte();
    if (flags & 0xe0 || disposal > 3 || reader.byte() !== 0)
      throw new Error('Invalid GIF disposal or graphic control flags.');
    return { disposal, delayMs, ...(flags & 1 && { transparent: index }) };
  }
  if (kind === 0x01)
    throw new Error('GIF plain text rendering is unsupported. Convert text to pixels first.');
  let loop = false;
  if (kind === 0xff) {
    if (reader.byte() !== 11) throw new Error('Invalid GIF application extension.');
    const id = reader.label(11);
    loop = id === 'NETSCAPE2.0' || id === 'ANIMEXTS1.0';
  }
  // Skip comments and unrelated metadata in place, without collecting blocks.
  for (let size = reader.byte(); size; size = reader.byte()) {
    if (loop && reader.bytes[reader.at] === 1) {
      if (size !== 3) throw new Error('Invalid GIF loop extension.');
      reader.skip(1);
      gif.loopCount = reader.word();
    } else reader.skip(size);
    if ((reader.remaining -= 1 + size) <= 0) await reader.pause();
  }
  return control;
}

const rowStart = [0, 4, 2, 1];
const rowStep = [8, 8, 4, 2];

// GIF89a, Appendix F. Read codes directly across data sub-block boundaries.
// Each dictionary entry extends a previously defined string by one byte.
async function drawImage(
  reader: GifReader,
  pixels: Uint32Array,
  stride: number,
  region: Region,
  palette: Uint32Array,
  interlaced: boolean,
  transparent?: number,
  slots?: Uint8Array,
) {
  const minimum = reader.byte();
  if (minimum < 2 || minimum > 8) throw new Error('Invalid GIF LZW code size.');
  const clear = 1 << minimum;
  const prefix = new Uint16Array(4096);
  const suffix = new Uint8Array(4096);
  const stack = new Uint8Array(4096);
  let bits = 0,
    packed = 0,
    block = 0;
  let previous = -1,
    first = 0,
    next = clear + 2,
    size = minimum + 1;
  let column = 0,
    row = 0,
    pass = 0;
  let remaining = region.width * region.height;
  for (;;) {
    if (--reader.remaining <= 0) await reader.pause();
    while (bits < size) {
      if (!block) block = reader.byte();
      if (!block) throw new Error('Missing GIF LZW end code.');
      packed |= reader.byte() << bits;
      bits += 8;
      block--;
    }
    const code = packed & ((1 << size) - 1);
    packed >>>= size;
    bits -= size;
    if (code === clear) {
      previous = -1;
      size = minimum + 1;
      next = clear + 2;
      continue;
    }
    if (code === clear + 1) {
      if (remaining) throw new Error('Incomplete GIF image data.');
      // FFmpeg may flush one extra zero byte when the end code finishes
      // exactly on a byte boundary. It can start a new data sub-block.
      const trailing = block || reader.byte();
      if (trailing && (bits || trailing !== 1 || reader.byte() !== 0 || reader.byte() !== 0))
        throw new Error('Excess GIF image data.');
      return;
    }
    if (code > next || (previous < 0 && code >= clear)) throw new Error('Invalid GIF LZW code.');
    let cursor = code,
      count = 0;
    if (code === next) {
      // The encoder just added the previous string followed by its first byte.
      stack[count++] = first;
      cursor = previous;
    }
    while (cursor >= clear) {
      stack[count++] = suffix[cursor];
      cursor = prefix[cursor];
    }
    first = cursor;
    stack[count++] = first;
    if (count > remaining) throw new Error('GIF pixels exceed the frame size.');
    remaining -= count;
    reader.remaining -= count;
    while (count) {
      const index = stack[--count];
      if (index >= palette.length) throw new Error('Invalid GIF palette index.');
      const at = (region.top + row) * stride + region.left + column;
      if (index !== transparent) {
        pixels[at] = palette[index];
        if (slots) slots[at] = index;
      } else if (slots && !pixels[at]) slots[at] = index;
      if (++column === region.width) {
        column = 0;
        row += interlaced ? rowStep[pass] : 1;
        while (interlaced && row >= region.height && pass < 3) row = rowStart[++pass];
      }
    }
    // A full table stays frozen until an explicit clear (deferred clear).
    if (previous >= 0 && next < 4096) {
      prefix[next] = previous;
      suffix[next++] = first;
      if (next === 1 << size && size < 12) size++;
    }
    previous = code;
  }
}

/** Fully composite each image, retaining raw delays in milliseconds. No clock,
 * input waits, or loop expansion. https://www.w3.org/Graphics/GIF/spec-gif89a.txt */
export function decodeStudioGif(
  bytes: Uint8Array,
  signal: AbortSignal | undefined,
  includePalette: true,
): Promise<StudioGif & { colors: string[] }>;
export function decodeStudioGif(
  bytes: Uint8Array,
  signal?: AbortSignal,
  includePalette?: boolean,
): Promise<StudioGif>;
export async function decodeStudioGif(
  bytes: Uint8Array,
  signal?: AbortSignal,
  includePalette = false,
): Promise<StudioGif> {
  signal?.throwIfAborted();
  if (bytes.length > maxBytes) throw new Error('Choose a GIF of at most 8 MiB.');
  const reader = new GifReader(new Uint8Array(bytes), signal);
  const version = reader.label(6);
  if (version !== 'GIF87a' && version !== 'GIF89a')
    throw new Error('Choose a GIF87a or GIF89a image.');
  const width = reader.word(),
    height = reader.word();
  if (!width || !height || width > 4096 || height > 4096)
    throw new Error('Choose a GIF with 1–4096 pixels per side.');
  const flags = reader.byte(),
    background = reader.byte();
  reader.skip(1); // Pixel aspect ratio does not change pixel dimensions.
  const global = reader.palette(flags);
  if (global && background >= global.length) throw new Error('Invalid GIF background color.');
  const palettes = includePalette ? new GifPalette() : undefined;
  if (global) palettes?.add(global);
  const gif: StudioGif = { width, height, frames: [] };
  let control: Control | undefined;
  let base: Uint32Array | undefined;
  let baseSlots: Uint8Array | undefined;
  let clear: (Region & { color: number; slot: number }) | undefined;
  let initial = 0,
    initialSlot = 0;
  for (;;) {
    if ((reader.remaining -= 16) <= 0) await reader.pause();
    const kind = reader.byte();
    if (kind === 0x3b) {
      if (reader.at !== reader.bytes.length || control || !gif.frames.length)
        throw new Error('Invalid GIF trailer or missing image.');
      signal?.throwIfAborted();
      if (palettes) gif.colors = [...palettes.colors];
      return gif;
    }
    if (kind === 0x21) {
      control = await extension(reader, gif, control);
      continue;
    }
    if (kind !== 0x2c) throw new Error('Invalid GIF block.');
    if (gif.frames.length >= 256) throw new Error('Choose a GIF with at most 256 frames.');
    if (width * height * (gif.frames.length + 1) > 16_000_000)
      throw new Error('Choose a GIF with at most 16 million pixels across all frames.');
    const region = {
      left: reader.word(),
      top: reader.word(),
      width: reader.word(),
      height: reader.word(),
    };
    const descriptor = reader.byte();
    if (
      !region.width ||
      !region.height ||
      region.left + region.width > width ||
      region.top + region.height > height ||
      descriptor & 0x18
    )
      throw new Error('Invalid GIF frame bounds or image descriptor.');
    const palette = reader.palette(descriptor) ?? global;
    if (!palette) throw new Error('Missing GIF color table.');
    if (palette !== global) palettes?.add(palette);
    const { delayMs = 0, disposal = 0, transparent } = control ?? {};
    if (transparent !== undefined && transparent >= palette.length)
      throw new Error('Invalid GIF transparent color.');
    // Transparent graphics clear to transparent. Opaque ones use the logical
    // background when supplied, even when drawn with their own local palette.
    const color = transparent === undefined && global ? global[background] : 0;
    const slot = transparent ?? (global ? background : 0);
    if (!gif.frames.length) {
      initial = color;
      initialSlot = slot;
    }
    const pixels = new Uint32Array(width * height);
    const slots = palettes ? new Uint8Array(pixels.length) : undefined;
    if (base || initial || (slots && initialSlot)) {
      for (let start = 0; start < pixels.length; start += sliceSize) {
        const end = Math.min(start + sliceSize, pixels.length);
        if (base) pixels.set(base.subarray(start, end), start);
        else pixels.fill(initial, start, end);
        if (baseSlots) slots?.set(baseSlots.subarray(start, end), start);
        else slots?.fill(initialSlot, start, end);
        if ((reader.remaining -= end - start) <= 0) await reader.pause();
      }
    }
    if (clear) {
      for (let y = clear.top; y < clear.top + clear.height; y++) {
        const start = y * width + clear.left;
        pixels.fill(clear.color, start, start + clear.width);
        slots?.fill(clear.slot, start, start + clear.width);
        if ((reader.remaining -= clear.width) <= 0) await reader.pause();
      }
    }
    await drawImage(
      reader,
      pixels,
      width,
      region,
      palette,
      !!(descriptor & 0x40),
      transparent,
      slots,
    );
    const image = { width, height, data: new Uint8ClampedArray(pixels.buffer) };
    const indexed = slots && (await palettes?.indexFrame(reader, width, height, pixels, slots));
    gif.frames.push({ image, delayMs, ...(indexed && { indexed }) });
    // Keep the previous base and pending clear untouched for restore-previous.
    // This also handles consecutive restores without storing extra screenshots.
    if (disposal !== 3) {
      base = pixels;
      baseSlots = slots;
      clear = disposal === 2 ? { ...region, color, slot } : undefined;
    }
    control = undefined;
  }
}
