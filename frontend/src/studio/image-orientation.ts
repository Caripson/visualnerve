type RasterType = 'png' | 'jpeg' | 'webp';

function cameraMetadata(bytes: Uint8Array, format: RasterType) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (format === 'jpeg') {
    let offset = 2;
    while (offset + 3 < bytes.length && bytes[offset++] === 255) {
      while (bytes[offset] === 255) offset++;
      const marker = bytes[offset++];
      if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) break;
      if (marker === 1 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      const length = view.getUint16(offset);
      if (length < 2 || offset + length > bytes.length) break;
      if (marker === 0xe1 && length >= 8 && view.getUint32(offset + 2) === 0x45786966)
        return bytes.subarray(offset + 2, offset + length);
      offset += length;
    }
    return;
  }

  const png = format === 'png';
  const exifTag = png ? 0x65584966 : 0x45584946; // PNG eXIf or WebP EXIF
  for (let offset = png ? 8 : 12; offset + (png ? 12 : 8) <= bytes.length; ) {
    const length = view.getUint32(offset + (png ? 0 : 4), !png);
    const end = offset + 8 + length;
    const next = end + (png ? 4 : length % 2);
    if (next > bytes.length) break;
    if (view.getUint32(offset + (png ? 4 : 0)) === exifTag) return bytes.subarray(offset + 8, end);
    offset = next;
  }
}

/** Return the EXIF orientation used for the displayed Cast artwork, defaulting to upright. */
export function studioImageOrientation(bytes: Uint8Array, format: RasterType): number {
  const data = cameraMetadata(bytes, format);
  if (!data || data.length < 8) return 1;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  // JPEG includes Exif\0\0 before TIFF. PNG eXIf starts at the TIFF header.
  const start = view.getUint32(0) === 0x45786966 && view.getUint16(4) === 0 ? 6 : 0;
  if (start + 8 > data.length) return 1;
  const byteOrder = view.getUint16(start);
  if (byteOrder !== 0x4949 && byteOrder !== 0x4d4d) return 1;
  const little = byteOrder === 0x4949;
  if (view.getUint16(start + 2, little) !== 42) return 1;
  const directory = start + view.getUint32(start + 4, little);
  if (directory < start + 8 || directory + 2 > data.length) return 1;
  const entries = view.getUint16(directory, little);
  if (directory + 2 + entries * 12 > data.length) return 1;
  for (let index = 0; index < entries; index++) {
    const entry = directory + 2 + index * 12;
    if (view.getUint16(entry, little) !== 0x0112) continue;
    if (view.getUint16(entry + 2, little) !== 3 || view.getUint32(entry + 4, little) !== 1)
      return 1;
    const orientation = view.getUint16(entry + 8, little);
    return orientation >= 1 && orientation <= 8 ? orientation : 1;
  }
  return 1;
}
