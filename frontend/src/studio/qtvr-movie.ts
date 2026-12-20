import { rasterDimensions } from '../collaboration/model/avatar';
import { StorageError } from '../model/errors';
import { studioAssetLimits, type StudioPanoramaHotspot } from './document';
import { studioImageOrientation } from './image-orientation';

// Apple QTFF (2001), chapters 1 and 3. Classic movie atoms have 8-byte
// headers; the atom containers inside VR samples have a separate layout.
// All reads are scoped to the current atom. Do not follow external references.
function check(
  value: unknown,
  detail = 'Choose a complete, self-contained cubic panorama movie.',
): asserts value {
  if (!value) throw new StorageError(422, 'QuickTime VR: ' + detail);
}

class Box extends DataView<ArrayBufferLike> {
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
    const header = qt ? 20 : 8;
    while (at < this.byteLength) {
      const size = this.getUint32(at);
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

function container(data: Uint8Array) {
  // The root of a QTAtomContainer follows a 12-byte prefix.
  const [root] = new Box(data, '', 0, 1).children(12, true);
  check(root?.type === 'sean' && root.id === 1);
  return root.parts;
}
function one(boxes: Box[], type: string) {
  const found = boxes.filter((b) => b.type === type);
  check(found.length === 1);
  return found[0];
}

function vrData(parts: Box[], type: string, minimum: number) {
  const atom = one(parts, type);
  check(
    !atom.count && atom.byteLength >= minimum && atom.getUint16(0) === 2,
    'Incomplete or unsupported VR data. Choose a QTVR 2 movie.',
  );
  return atom;
}

function track(trak: Box, media: { start: number; data: Uint8Array }) {
  const children = trak.children(),
    tkhd = one(children, 'tkhd');
  const id = tkhd.getUint32(12);
  check(id && tkhd.getUint8(0) === 0);
  const mdia = one(children, 'mdia').children();
  const handler = one(mdia, 'hdlr').code(8);
  const info = one(mdia, 'minf').children();
  const dref = one(one(info, 'dinf').children(), 'dref');
  const entries = dref.children(8);
  check(
    dref.getUint32(4) === 1 &&
      entries.length === 1 &&
      ['alis', 'url '].includes(entries[0].type) &&
      entries[0].getUint32(0) === 1,
    'Only local, self-contained tracks can be imported.',
  );
  const table = one(info, 'stbl').children();
  check(
    !table.some((b) => ['ctts', 'co64', 'stz2'].includes(b.type)),
    'Choose a movie with standard 32-bit sample tables and no frame reordering.',
  );
  const stsd = one(table, 'stsd'),
    [desc] = stsd.children(8);
  check(
    stsd.getUint32(4) === 1 &&
      desc &&
      desc.byteLength + 16 === stsd.byteLength &&
      (desc.getUint16(6) === 1 || (handler !== 'vide' && desc.getUint16(6) === 0)),
  );
  const stsz = one(table, 'stsz'),
    fixed = stsz.getUint32(4),
    count = stsz.getUint32(8);
  const stco = one(table, 'stco'),
    chunks = stco.getUint32(4);
  const stsc = one(table, 'stsc'),
    runs = stsc.getUint32(4);
  check(count > 0 && count <= 192 && chunks > 0 && chunks <= count && runs > 0 && runs <= chunks);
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
        check(
          length > 0 && start + length <= media.data.byteLength,
          'Sample outside the local movie data.',
        );
        samples.push(media.data.subarray(start, start + length));
        offset += length;
      }
    }
  }
  check(samples.length === count);
  const mdhd = one(mdia, 'mdhd'),
    scale = mdhd.getUint32(12);
  const stts = one(table, 'stts'),
    entriesCount = stts.getUint32(4);
  check(
    mdhd.getUint8(0) === 0 &&
      scale &&
      entriesCount <= count &&
      stts.byteLength === 8 + 8 * entriesCount,
  );
  let elapsed = 0;
  const times = [0];
  for (let i = 0; i < entriesCount; i++) {
    const length = stts.getUint32(8 + 8 * i),
      delta = stts.getUint32(12 + 8 * i);
    check(length > 0 && delta > 0 && times.length + length <= count + 1);
    for (let j = 0; j < length; j++) times.push((elapsed += delta) / scale);
  }
  check(times.length === count + 1 && elapsed === mdhd.getUint32(16));
  const edits = children.find((b) => b.type === 'edts');
  if (edits) {
    const edit = one(edits.children(), 'elst');
    check(
      edit.getUint32(0) === 0 &&
        edit.getUint32(4) === 1 &&
        edit.getUint32(12) === 0 &&
        edit.getUint32(16) === 65536,
      'Edited track timing is unsupported.',
    );
  }
  return { id, handler, desc, samples, times, children };
}
type Track = ReturnType<typeof track>;

function text(siblings: Box[], id: number, fallback: string) {
  if (!id) return fallback;
  const atoms = siblings.filter((b) => b.type === 'vrsg' && b.id === id);
  check(atoms.length === 1);
  const atom = atoms[0],
    length = atom.getUint16(2);
  check(length <= atom.byteLength - 4 && length <= 1024);
  const encoding = siblings.find((b) => b.type === 'vrse' && b.id === id)?.getUint32(0) ?? 0;
  check(encoding === 0 || encoding === 0x08000100, 'Choose Mac Roman or UTF-8 panorama labels.');
  const label = new TextDecoder(encoding ? 'utf-8' : 'macintosh', { fatal: true }).decode(
    atom.data.subarray(4, 4 + length),
  );
  return label.replaceAll('\0', '').trim() || fallback;
}

function view(nodes: Box[]) {
  check(
    !nodes.some((b) => ['cufa', 'pcon', 'tcon', 'fcon'].includes(b.type)),
    'This movie has custom face orientations or viewing constraints.',
  );
  const cuvw = one(nodes, 'cuvw');
  const pan = cuvw.getFloat32(24),
    tilt = cuvw.getFloat32(28),
    fieldOfView = cuvw.getFloat32(32);
  check(
    cuvw.getFloat32(4) - cuvw.getFloat32(0) === 360 &&
      cuvw.getFloat32(8) === -90 &&
      cuvw.getFloat32(12) === 90,
    'Only full spheres are supported.',
  );
  check(
    pan >= -360 &&
      pan <= 360 &&
      tilt >= -90 &&
      tilt <= 90 &&
      fieldOfView >= 20 &&
      fieldOfView <= 110,
    'Use a valid starting direction with a 20–110° field of view.',
  );
  // Positive QTVR pan looks left. Positive Studio pan looks right.
  return { pan: ((540 - pan) % 360) - 180, tilt, fieldOfView };
}

interface Bounds {
  face: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  pixels: number;
}
// Recover link geometry from actual indexed pixels, not the hsin best view
// (a camera direction) or the legacy four-face cylindrical bounding box.
function regions(track: Track, node: number, side: number) {
  const regions = new Map<number, Bounds>();
  for (let face = 0; face < 6; face++) {
    const data = track.samples[node * 6 + face];
    const stride = Math.ceil(side / 4) * 4;
    check(data.length === side * stride, 'Choose 8-bit raw hotspot masks.');
    for (let y = 0; y < side; y++)
      for (let x = 0; x < side; x++) {
        const id = data[y * stride + x];
        if (!id) continue;
        let box = regions.get(id);
        if (!box) {
          box = { face, left: x, right: x + 1, top: y, bottom: y + 1, pixels: 0 };
          regions.set(id, box);
        }
        check(face < 4 && box.face === face, 'A hotspot must fit on one side face of the cube.');
        box.left = Math.min(x, box.left);
        box.right = Math.max(x + 1, box.right);
        box.top = Math.min(y, box.top);
        box.bottom = Math.max(y + 1, box.bottom);
        box.pixels++;
      }
  }
  return regions;
}

function angles(b: Bounds, side: number) {
  check(
    b.pixels === (b.right - b.left) * (b.bottom - b.top),
    'Only rectangular link masks can be converted.',
  );
  const unit = (p: number) => (2 * p) / side - 1;
  const degrees = (v: number) => (Math.atan(v) * 180) / Math.PI;
  const left = unit(b.left),
    right = unit(b.right);
  const near = left <= 0 && right >= 0 ? 0 : Math.min(Math.abs(left), Math.abs(right));
  const far = Math.max(Math.abs(left), Math.abs(right));
  const latitude = (p: number, u: number) => degrees(-unit(p) / Math.hypot(1, u));
  const top = latitude(b.top, unit(b.top) < 0 ? near : far);
  const bottom = latitude(b.bottom, unit(b.bottom) > 0 ? near : far);
  return {
    pan: ((b.face * 90 + (degrees(left) + degrees(right)) / 2 + 180) % 360) - 180,
    tilt: (top + bottom) / 2,
    width: degrees(right) - degrees(left),
    height: top - bottom,
  };
}
function links(
  node: Box[],
  track: Track | undefined,
  index: number,
  side: number,
  ids: Set<number>,
): StudioPanoramaHotspot[] {
  const masks = track ? regions(track, index, side) : new Map<number, Bounds>();
  const parents = node.filter((b) => b.type === 'hspa');
  check(parents.length <= 1);
  const spots = parents[0]?.parts ?? [];
  check(spots.length <= 64);
  const result = spots.map((spot) => {
    const box = masks.get(spot.id);
    check(
      spot.type === 'hots' && box,
      'A hotspot is missing its 8-bit mask or has a duplicate ID.',
    );
    masks.delete(spot.id);
    const parts = spot.parts,
      info = vrData(parts, 'hsin', 68);
    check(info.code(4) === 'link', 'Only links to another node can be imported.');
    const link = vrData(parts, 'link', 72),
      targetNodeId = link.getUint32(4);
    check(ids.has(targetNodeId), 'Choose a link to a node inside this panorama.');
    check(link.getUint32(32) === 0, 'Per-link destination camera overrides are unsupported.');
    return {
      id: spot.id,
      name: text(parts, info.getUint32(8), 'Link ' + spot.id),
      ...angles(box, side),
      targetNodeId,
    };
  });
  check(!masks.size, 'A hotspot mask references an unknown link.');
  return result;
}

/** Parse metadata and verify all image planes before starting browser decoders. */
export function qtvrWorld(bytes: Uint8Array) {
  if (bytes.byteLength > studioAssetLimits.projectBytes)
    throw new StorageError(413, 'Choose a QuickTime VR file up to 8 MiB.');
  try {
    const file = new Box(bytes).children(),
      movie = one(file, 'moov').children(),
      data = one(file, 'mdat');
    const media = { data: data.data, start: data.data.byteOffset - bytes.byteOffset };
    const tracks = movie.filter((b) => b.type === 'trak');
    check(
      tracks.length === 3 || tracks.length === 4,
      'Choose a panorama with image and optional hotspot tracks.',
    );
    const parsed = tracks.map((t) => track(t, media));
    check(new Set(parsed.map((t) => t.id)).size === parsed.length);
    // A forged table could otherwise make a small file expand into hundreds
    // of repeated copies of the same compressed sample during inspection.
    const samples = parsed.flatMap((t) => t.samples).sort((a, b) => a.byteOffset - b.byteOffset);
    for (let i = 1; i < samples.length; i++) {
      const previous = samples[i - 1];
      check(
        samples[i].byteOffset >= previous.byteOffset + previous.byteLength,
        'The media samples overlap.',
      );
    }
    const vr = parsed.find((t) => t.handler === 'qtvr'),
      pano = parsed.find((t) => t.handler === 'pano');
    check(vr && vr.desc.type === 'qtvr' && pano, 'This movie has no QuickTime VR panorama.');
    const world = container(vr.desc.data.subarray(8));
    const header = vrData(world, 'vrsc', 24),
      startNodeId = header.getUint32(8);
    const list = one(world, 'vrnp').parts;
    check(
      list.length >= 1 &&
        list.length <= 32 &&
        list.length === vr.samples.length &&
        list.length === pano.samples.length,
      'Choose a QTVR 2 world with 1–32 panorama nodes.',
    );
    const ids = new Set(list.map((b) => b.id));
    check(ids.size === list.length && ids.has(startNodeId));
    const refs = one(pano.children, 'tref').children();
    function referenced(type: string) {
      const ids = one(refs, type);
      const t = parsed.find((t) => t.handler === 'vide' && t.id === ids.getUint32(0));
      check(
        ids.byteLength === 4 && t && t.samples.length === 6 * list.length,
        'Use one video track with six cube faces per node.',
      );
      return t;
    }
    const images = referenced('imgt'),
      mask = refs.some((b) => b.type === 'hott') ? referenced('hott') : undefined;
    check(parsed.length === (mask ? 4 : 3));
    for (let i = 0; i < vr.times.length; i++)
      check(
        vr.times[i] === pano.times[i] &&
          images.times[6 * i] === vr.times[i] &&
          (!mask || mask.times[6 * i] === vr.times[i]),
        'The panorama tracks are out of sync.',
      );
    const format = images.desc.type === 'jpeg' ? 'jpeg' : 'png';
    check(['jpeg', 'png '].includes(images.desc.type), 'Choose a cube with JPEG or PNG faces.');
    const side = images.desc.getUint16(24),
      maskSide = mask?.desc.getUint16(24) ?? 0;
    check(
      side >= 1 && side <= 1024 && images.desc.getUint16(26) === side,
      'Use six square faces, each at most 1024 pixels wide.',
    );
    if (list.length * side * side * 8 > 32 * 1024 * 1024)
      throw new StorageError(413, 'Use up to 32 megapixels of converted panorama images.');
    if (mask)
      check(
        mask.desc.type === 'raw ' &&
          maskSide > 0 &&
          maskSide <= 1024 &&
          mask.desc.getUint16(26) === maskSide &&
          mask.desc.getUint16(74) === 8,
        'Choose square, raw 8-bit hotspot masks.',
      );
    const nodes = list.map((entry, i) => {
      const location = vrData(entry.parts, 'nloc', 24);
      check(
        entry.type === 'vrni' &&
          entry.id > 0 &&
          entry.id <= 2147483647 &&
          location.code(4) === 'pano' &&
          location.getUint32(8) === 0 &&
          location.getUint32(12) === 0,
        'Only local panorama nodes can be imported.',
      );
      const node = container(vr.samples[i]),
        nodeHeader = vrData(node, 'ndhd', 28);
      check(nodeHeader.getUint32(8) === entry.id && nodeHeader.code(4) === 'pano');
      const atoms = container(pano.samples[i]),
        pdat = vrData(atoms, 'pdat', 84);
      check(
        pdat.code(76) === 'cube' &&
          pdat.getUint32(4) === 1 &&
          pdat.getUint32(8) === (mask ? 1 : 0) &&
          pdat.getUint32(48) === side * 4 &&
          pdat.getUint32(52) === side &&
          pdat.getUint16(56) === 4 &&
          pdat.getUint16(58) === 1,
        'Choose a standard cube. Cylinders, object movies and subdivided faces are unsupported.',
      );
      if (mask)
        check(
          pdat.getUint32(60) === maskSide * 4 &&
            pdat.getUint32(64) === maskSide &&
            pdat.getUint16(68) === 4 &&
            pdat.getUint16(70) === 1,
        );
      const faces = images.samples.slice(6 * i, 6 * i + 6);
      return {
        id: entry.id,
        name: text(node, nodeHeader.getUint32(12), 'View ' + entry.id),
        ...view(atoms),
        hotspots: links(node, mask, i, maskSide, ids),
        faces,
      };
    });
    for (const face of images.samples) {
      const [width, height] = rasterDimensions(face, format, { verifyPngCrc: true });
      check(
        width === side && height === side && studioImageOrientation(face, format) === 1,
        'Use upright cube faces that match the video description.',
      );
    }
    return { startNodeId, nodes, side, format };
  } catch (error) {
    if (error instanceof StorageError) throw error;
    throw new StorageError(
      422,
      'Choose a complete QuickTime VR file with six valid cube faces per view.',
    );
  }
}
