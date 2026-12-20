import type { StudioEnvelope } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';
import { createBitmap, encodeBitmapPng } from '../../src/studio/bitmap';
import { convertBitmap } from '../../src/studio/bitmap-conversion';

const w = 640,
  h = 352,
  margin = 12;
const colors = [
  '#081831',
  '#ffe9b0',
  '#d44754',
  '#176c80',
  '#1e244f',
  '#55407f',
  '#8a568a',
  '#daa3b3',
  '#e46c59',
  '#ffb365',
  '#f9d589',
  '#daefda',
  '#142d51',
  '#237997',
  '#4ac3be',
  '#98dec7',
];
const blueHour = [
  '#061631',
  '#d8fcff',
  '#2369bb',
  '#5d4fb6',
  '#132858',
  '#273b82',
  '#3869a8',
  '#58d8d5',
  '#4983d1',
  '#43d2d7',
  '#9df6dc',
  '#f9ffff',
  '#211a4d',
  '#5f4b9b',
  '#ac8bdb',
  '#f6b6d5',
];
type RGB = [number, number, number];
const mix = (a: RGB, b: RGB, t: number): RGB =>
  a.map((v, i) => v + (b[i] - v) * Math.min(1, Math.max(0, t))) as RGB;

// A continuous-tone test plate, with an opaque white border on all sides.
// The planet's bands, rings, moons and ridges exercise both smooth ramps
// and sharp diagonals when dithering at one bit per pixel.
export function planetBitmap() {
  const image = createBitmap(w + margin * 2, h + margin * 2, '#ffffff');
  const draw = (x: number, y: number, rgb: RGB) => {
    if (x >= 0 && x < w && y >= 0 && y < h) {
      const at = 4 * ((y + margin) * image.width + margin + x);
      image.data.set(rgb, at);
    }
  };
  const cream: RGB = [255, 236, 164];
  const deep: RGB = [7, 18, 47];
  const coral: RGB = [241, 101, 80];
  const ice: RGB = [173, 233, 218];
  const radius = 95;
  const cx = 356,
    cy = 143;
  const tilt = 0.33,
    cos = Math.cos(tilt),
    sin = Math.sin(tilt);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = x - cx,
        dy = y - cy,
        u = dx * cos - dy * sin,
        v = dx * sin + dy * cos;
      const glow = Math.exp(-((x - 250) ** 2 + (y - 202) ** 2) / 35000);
      const sky = mix(deep, [71, 54, 123], (y + 28 * glow) / 166);
      const cloud = Math.sin(x * 0.014 + y * 0.028) + Math.sin(y * 0.12 + x * 0.035) * 0.12;
      const atmosphere = mix(sky, [240, 103, 103], (y + 12 * cloud - 123) / 125);
      let rgb = mix(atmosphere, cream, (y - 213) / 78 + glow * 0.22);
      const disk = dx * dx + dy * dy;
      if (disk <= radius ** 2) {
        const z = Math.sqrt(radius * radius - disk);
        const b = v - 0.115 * z;
        const light = (-0.65 * dx - 0.64 * dy + 0.39 * z) / radius;
        const band =
          Math.sin(0.12 * b + 0.25 * Math.sin(u / 30)) * 0.095 +
          0.04 * Math.sin(0.63 * b) +
          0.018 * Math.cos(1.44 * b);
        const dusk = mix([66, 39, 103], coral, 0.7 - (0.36 * v) / radius + band);
        const bright = mix(dusk, cream, light * 0.65 + 0.27 + band);
        const edge = 1 - z / radius;
        rgb = mix(mix([38, 29, 79], bright, light * 2 + 0.32), [255, 189, 111], edge ** 7 * 0.9);
        const bandShadow = Math.exp(-(((v + 0.065 * z - 10) / 4) ** 2));
        rgb = mix(rgb, deep, 0.35 * bandShadow * Math.min(1, z / 18));
      }
      const ring = Math.sqrt(u * u + (v / 0.172) ** 2);
      if ((disk > radius ** 2 || v > 0) && ring > 120 && ring < 223) {
        const glint = 0.05 * Math.sin(ring * 2.7) + 0.035 * Math.cos(ring * 0.74);
        let intensity =
          ring < 145
            ? 0.32
            : ring < 174
              ? 0.96
              : ring < 181
                ? 0.05
                : ring < 201
                  ? 0.72
                  : ring < 206
                    ? 0.05
                    : ring < 213
                      ? 0.8
                      : 0.17;
        if (u > 80 && v < 0) intensity *= 0.64;
        rgb = mix(rgb, ring < 174 ? cream : [255, 184, 114], intensity + glint);
      }
      for (const [mx, my, r] of [
        [121, 100, 26],
        [523, 38, 10],
      ]) {
        const a = (x - mx) / r,
          b = (y - my) / r;
        if (a * a + b * b <= 1)
          rgb = mix([44, 39, 95], ice, (-a - b * 0.9 + 0.17 * Math.sqrt(1 - a * a - b * b)) * 0.84);
      }
      draw(x, y, rgb);
    }
  // Fixed star positions make PNG comparisons repeatable.
  for (let i = 1; i <= 225; i++) {
    const x = (i * 117 + 29 * i * i) % w,
      y = (73 * i + Math.floor(i / 11) * 5) % 212;
    if (
      Math.hypot(x - cx, y - cy) < 100 ||
      Math.hypot(x - 121, y - 100) < 29 ||
      Math.hypot(x - 523, y - 38) < 14 ||
      Math.abs((x - cx) * sin + (y - cy) * cos) < 42
    )
      continue;
    const c = mix([127, 124, 170], cream, (i % 11) / 10);
    draw(x, y, c);
    if (i % 13 === 0)
      for (let k = -2; k < 3; k++) {
        draw(x + k, y, c);
        draw(x, y + k, c);
      }
  }
  for (const [i, profile] of [
    [223, 170, 210, 198, 231, 247, 262, 254, 265, 231, 256, 218, 204, 182, 193, 138, 178],
    [210, 235, 216, 247, 264, 271, 286, 267, 255, 269, 249, 254, 234, 216, 162, 210, 179],
    [218, 240, 229, 262, 273, 293, 308, 314, 305, 290, 276, 268, 237, 254, 229, 217, 204],
    [256, 263, 280, 288, 301, 328, 336, 342, 334, 320, 322, 307, 292, 280, 264, 248, 244],
  ].entries()) {
    for (let x = 0; x < w; x++) {
      const n = Math.floor(x / 40),
        f = x / 40 - n;
      const slope = profile[n + 1] - profile[n];
      const ridge = Math.floor(
        profile[n] +
          slope * f +
          3 * Math.sin(x * 0.24 + i) +
          Math.cos(x * 0.54) +
          2 * Math.cos(x * 0.13 + i),
      );
      for (let y = ridge; y < h; y++) {
        const shadow = slope > 0 && y - ridge < 32 * (1 - f);
        const color = ([[146, 83, 133], [39, 120, 143], [27, 64, 100], deep] as RGB[])[i];
        const tint = shadow ? deep : ice;
        const snow =
          ridge < 213 && y - ridge < Math.max(0, (215 - ridge) * 0.3 + 6 * Math.cos(x * 0.28));
        draw(
          x,
          y,
          mix(color, tint, (snow ? 0.79 : i < 2 ? 0.36 : 0.09) * Math.exp(-(y - ridge) / 59)),
        );
      }
    }
  }
  return image;
}

export async function orbitPrintMovie(): Promise<StudioEnvelope> {
  const { graph, studio, place, add, block } = interactiveExample('Färgrymd', 'Omloppsbana', {
    widthPx: w,
    heightPx: h + 96,
    background: '#11172a',
  });
  const id = () => crypto.randomUUID();
  const sceneId = studio.scenes[0].id;
  const palettes = [colors, blueHour].map((colors, i) => {
    const castId = id();
    studio.cast.push({
      id: castId,
      name: ['Solvind', 'Isljus'][i],
      content: { kind: 'palette', colors: [...colors] },
    });
    return castId;
  });
  studio.paletteCastId = palettes[0];
  studio.palettePoints = [{ id: id(), sceneId, frame: 244, castId: palettes[1], fadeFrames: 48 }];
  const frames = [0, 60, 120, 180];
  const names = ['Original', '2 färger', 'Dither', '16 färger'];
  studio.markers = frames.map((frame, i) => ({ id: id(), sceneId, name: names[i], frame }));
  studio.tempoPoints = [{ id: id(), sceneId, frame: 0, fps: 24 }];
  studio.cues = [
    {
      id: id(),
      sceneId,
      frame: 360,
      action: { kind: 'waitInput', markerId: studio.markers[0].id },
    },
  ];
  const raw = planetBitmap();
  for (const [i, firstFrame] of frames.entries()) {
    const { bytes, width, height, paletteIndices } =
      i === 0
        ? {
            bytes: encodeBitmapPng(raw),
            width: raw.width,
            height: raw.height,
            paletteIndices: undefined,
          }
        : convertBitmap(raw, { depth: i === 3 ? 4 : 1, dither: i >= 2, trimWhite: true }, colors);
    const castId = id(),
      assetId = id();
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    let data = '';
    for (let j = 0; j < bytes.length; j += 8192)
      data += String.fromCharCode(...bytes.subarray(j, j + 8192));
    studio.assets.push({
      id: assetId,
      formatVersion: 1,
      mime: 'image/png',
      widthPx: width,
      heightPx: height,
      encoding: 'base64',
      data: btoa(data),
      sha256: Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join(''),
      byteLength: bytes.length,
    });
    const name = ['Saturnus.png', 'Två toner', 'Raster', 'Affisch'][i];
    studio.cast.push({
      id: castId,
      name,
      content: { kind: 'asset', assetId, ...(paletteIndices && { paletteIndices }) },
    });
    place(name, castId, i ? 0 : -margin, i ? 0 : -margin, width, height);
    Object.assign(studio.spans.at(-1)!, { firstFrame, endFrame: frames[i + 1] ?? 1800 });
  }
  block('Reglage', '#11172a', 0, h, w, 96);
  add(
    'Rubrik',
    {
      kind: 'text',
      text: 'Färgrymd',
      style: {
        color: '#ffefdf',
        background: 'transparent',
        textAlign: 'left',
        fontSizePx: 26,
        fontWeight: 'bold',
      },
    },
    14,
    h + 10,
    151,
    46,
  );
  add(
    'Typ',
    {
      kind: 'text',
      text: 'SATURNUS   /   PNG',
      style: { color: '#9cdddc', background: 'transparent', textAlign: 'left', fontSizePx: 11 },
    },
    14,
    h + 49,
    160,
    29,
  );
  studio.markers.forEach(({ name, id: markerId, frame }, i) => {
    const x = 171 + 115 * i;
    add(
      name,
      { kind: 'button', text: name, action: { kind: 'goto', markerId } },
      x,
      h + 23,
      106,
      44,
    );
    block('Val ' + name, '#ffb273', x + 5, h + 73, 96, 4);
    Object.assign(studio.spans.at(-1)!, { firstFrame: frame, endFrame: frames[i + 1] ?? 1800 });
  });
  graph.diagram.settings.studio = studio;
  return { format: 'visual-nerve-studio', formatVersion: 1, graph };
}
