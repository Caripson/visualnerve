import { crc32 } from '../model/crc32';
import { BitmapSizeError, encodeIndexedBitmapPng } from './bitmap';

export interface IndexedGifFrame {
  bytes: Uint8Array<ArrayBuffer>;
  /** Source GIF slot and RGB for each entry of the composed PNG palette. */
  indices: number[];
  colors: string[];
}

function color(rgba: Uint8Array, offset: number) {
  const rgb = (rgba[offset] << 16) | (rgba[offset + 1] << 8) | rgba[offset + 2];
  return '#' + rgb.toString(16).padStart(6, '0');
}

/** Global table first, then local tables in file order, including unused entries. */
export class GifPalette {
  readonly colors = new Set<string>();
  private readonly images = new Map<number, Uint8Array<ArrayBuffer>[]>();

  add(table: Uint32Array) {
    const rgba = new Uint8Array(table.buffer);
    for (let i = 0; i < rgba.length; i += 4) this.colors.add(color(rgba, i));
  }

  // The decoder caps all frames together at 16 million pixels. Only the
  // selected frames count against the project byte limit at commit time.
  // Repeated frames can share an asset, even when their source slots differ.
  private retain(bytes: Uint8Array<ArrayBuffer>) {
    const key = crc32(bytes);
    const matches = this.images.get(key) ?? [];
    for (const previous of matches)
      if (previous.length === bytes.length && previous.every((value, i) => value === bytes[i]))
        return previous;
    matches.push(bytes);
    this.images.set(key, matches);
    return bytes;
  }

  async indexFrame(
    reader: { remaining: number; pause(): Promise<void> },
    width: number,
    height: number,
    pixels: Uint32Array,
    slots: Uint8Array,
  ): Promise<IndexedGifFrame | undefined> {
    const rgba = new Uint8Array(pixels.buffer);
    const entries = new Map<number, number>();
    const data = new Uint8Array(slots.length);
    const indices: number[] = [];
    const colors: string[] = [];
    const palette: number[] = [];
    const alpha: number[] = [];
    for (let i = 0; i < slots.length; i++) {
      if (--reader.remaining <= 0) await reader.pause();
      // Local tables can reuse a slot for different colors. Conversely, equal
      // colors at different slots must remain independently addressable.
      const key = pixels[i] * 256 + slots[i];
      let entry = entries.get(key);
      if (entry === undefined) {
        entry = entries.size;
        if (entry === 256) return;
        entries.set(key, entry);
        const offset = i * 4;
        indices.push(slots[i]);
        colors.push(color(rgba, offset));
        palette.push(rgba[offset], rgba[offset + 1], rgba[offset + 2]);
        alpha.push(rgba[offset + 3]);
      }
      data[i] = entry;
    }

    const count = indices.length;
    const depth = count <= 2 ? 1 : count <= 4 ? 2 : count <= 16 ? 4 : 8;
    try {
      const bytes = this.retain(
        encodeIndexedBitmapPng(
          width,
          height,
          depth,
          data,
          new Uint8Array(palette),
          new Uint8Array(alpha),
        ),
      );
      return { bytes, colors, indices };
    } catch (issue) {
      // A valid RGBA frame may still fit when an indexed PNG exceeds the limit.
      if (!(issue instanceof BitmapSizeError)) throw issue;
    }
  }
}
