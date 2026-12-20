// Self-contained, non-fragmented QuickTime and ISO BMFF movies. Reads are
// scoped to each box and all offsets must refer to the caller's local mdat.
function check(value: unknown): asserts value {
  if (!value) throw new RangeError('Invalid or unsupported movie table.');
}

export class Box extends DataView<ArrayBufferLike> {
  constructor(
    readonly data: Uint8Array,
    readonly type = '',
    readonly id = 0,
    readonly count = 0,
  ) {
    super(data.buffer, data.byteOffset, data.byteLength);
  }
  code(at: number) {
    check(at + 4 <= this.byteLength);
    return String.fromCharCode(...this.data.subarray(at, at + 4));
  }
  children(at = 0, qt = false) {
    const boxes: Box[] = [];

    while (at < this.byteLength) {
      let size = this.getUint32(at);
      let header = qt ? 20 : 8;
      if (!qt && size === 1) {
        size = Number(this.getBigUint64(at + 8));
        header = 16;
      }
      check(boxes.length < 256 && size >= header && size <= this.byteLength - at);
      boxes.push(
        new Box(
          this.data.subarray(at + header, at + size),
          this.code(at + 4),
          qt ? this.getUint32(at + 8) : 0,
          qt ? this.getUint16(at + 14) : 0,
        ),
      );
      at += size;
    }
    if (qt) check(boxes.length === this.count);
    return boxes;
  }
  get parts(): Box[] {
    return this.children(0, true);
  }
}

export function one(boxes: Box[], type: string) {
  const found = boxes.filter((b) => b.type === type);
  check(found.length === 1);
  return found[0];
}

/** Expand a single-description, 32-bit sample table as views into the original. */
export function movieSamples(
  table: Box[],
  media: { start: number; data: Uint8Array },
  maximum: number,
) {
  const stsz = one(table, 'stsz'),
    fixed = stsz.getUint32(4),
    count = stsz.getUint32(8);
  const stco = one(table, 'stco'),
    chunks = stco.getUint32(4);
  const stsc = one(table, 'stsc'),
    runs = stsc.getUint32(4);
  check(
    count > 0 && count <= maximum && chunks > 0 && chunks <= count && runs > 0 && runs <= chunks,
  );
  check(
    stsz.byteLength === 12 + (fixed ? 0 : 4 * count) &&
      stco.byteLength === 8 + 4 * chunks &&
      stsc.byteLength === 8 + 12 * runs,
  );
  const samples: Uint8Array[] = [];
  // stsc indexes and stco chunk numbers are one-based; offsets are absolute.
  for (let i = 0; i < runs; i++) {
    const first = stsc.getUint32(8 + 12 * i),
      n = stsc.getUint32(12 + 12 * i);
    const end = i === runs - 1 ? chunks + 1 : stsc.getUint32(20 + 12 * i);
    check(
      (i !== 0 || first === 1) &&
        first < end &&
        end <= chunks + 1 &&
        n > 0 &&
        n <= count &&
        stsc.getUint32(16 + 12 * i) === 1,
    );
    for (let chunk = first; chunk < end; chunk++) {
      let offset = stco.getUint32(4 + 4 * chunk);
      check(offset >= media.start);
      for (let j = 0; j < n; j++) {
        check(samples.length < count);
        const length = fixed || stsz.getUint32(12 + 4 * samples.length);
        const start = offset - media.start;
        check(length > 0 && start + length <= media.data.byteLength);
        samples.push(media.data.subarray(start, start + length));
        offset += length;
      }
    }
  }
  check(samples.length === count);
  return samples;
}

/** Cumulative decode times in media ticks. Timed text may end in a zero-length clear. */
export function movieTimes(table: Box[], count: number, allowEndMarker = false) {
  const stts = one(table, 'stts'),
    entriesCount = stts.getUint32(4);
  check(entriesCount <= count && stts.byteLength === 8 + 8 * entriesCount);
  let elapsed = 0;
  const times = [0];
  for (let i = 0; i < entriesCount; i++) {
    const length = stts.getUint32(8 + 8 * i),
      delta = stts.getUint32(12 + 8 * i);
    check(length > 0 && times.length + length <= count + 1);
    check(delta > 0 || (allowEndMarker && times.length === count));
    for (let j = 0; j < length; j++) times.push((elapsed += delta));
  }
  check(times.length === count + 1);
  return times;
}
