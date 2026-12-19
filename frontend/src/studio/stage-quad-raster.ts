import { assertExportActive, waitForExport, type ExportGuard } from '../export/guard';
import { SvgWriter } from '../export/svg-native';
import { quadWindow, type StageQuadArtwork } from './stage-quad-export';

// Render only this sprite's local SVG. In particular its Matte, text,
// vector gradients and Film Loop children must be composed before sampling.
async function surface(layer: StageQuadArtwork, guard?: ExportGuard) {
  const { w, h, corners, art, defs } = layer;
  const edge = (i: number, j: number) =>
    Math.hypot(corners[i].x - corners[j].x, corners[i].y - corners[j].y);
  const size = (n: number) => Math.min(4096, Math.max(1, Math.ceil(n * 2)));
  const width = size(Math.max(edge(0, 1), edge(2, 3)));
  const height = size(Math.max(edge(0, 3), edge(1, 2)));
  const svg = new Blob(
    [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><defs>`,
      defs.finish(),
      '</defs>',
      art,
      '</svg>',
    ],
    { type: 'image/svg+xml;charset=utf-8' },
  );
  const url = URL.createObjectURL(svg);
  const canvas = document.createElement('canvas');
  try {
    const image = new Image();
    image.src = url;
    await waitForExport(image.decode(), guard);
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not allocate the sprite surface.');
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, width, height);
  } finally {
    URL.revokeObjectURL(url);
    canvas.width = canvas.height = 0;
  }
}

// Inverse-project four subpixel samples per Stage pixel. Average them
// premultiplied so transparent pixels never tint a hole's edge.
function sampleRows(
  input: ImageData,
  output: ImageData,
  { a, b, c, d, e, f, g, h, z }: StageQuadArtwork['matrix'],
  left: number,
  top: number,
  first: number,
  end: number,
) {
  const { width, height, data } = input;
  const out = output.data;
  let index = first * output.width * 4;
  for (let row = first; row < end; row++) {
    for (let col = 0; col < output.width; col++) {
      let red = 0,
        green = 0,
        blue = 0,
        alpha = 0;
      for (let y = top + row + 0.25; y < top + row + 1; y += 0.5) {
        const yx = b - y * g,
          yy = d - y * h;
        for (let x = left + col + 0.25; x < left + col + 1; x += 0.5) {
          const xx = a - x * g,
            xy = c - x * h;
          const det = xx * yy - xy * yx;
          const u = ((x * z - e) * yy - (y * z - f) * xy) / det;
          const v = ((y * z - f) * xx - (x * z - e) * yx) / det;
          if (!(u >= 0 && u < 1 && v >= 0 && v < 1)) continue;
          const source = (Math.floor(v * height) * width + Math.floor(u * width)) * 4;
          const weight = data[source + 3];
          red += data[source] * weight;
          green += data[source + 1] * weight;
          blue += data[source + 2] * weight;
          alpha += weight;
        }
      }
      if (alpha) {
        out[index] = red / alpha;
        out[index + 1] = green / alpha;
        out[index + 2] = blue / alpha;
        out[index + 3] = alpha / 4;
      }
      index += 4;
    }
  }
}

/** SVG viewers do not reliably implement CSS matrix3d. Embed the projected
 * layer in Stage pixels, leaving the rest of the frame native SVG. */
export async function rasterStageQuad(layer: StageQuadArtwork, guard?: ExportGuard) {
  assertExportActive(guard);
  const { left, top, width, height } = quadWindow(layer);
  if (width <= 0 || height <= 0) return '';
  const input = await surface(layer, guard);
  const { matrix } = layer;
  const svg = new SvgWriter();
  const canvas = document.createElement('canvas');
  try {
    canvas.width = width;
    const chunk = Math.floor(4_194_304 / width);
    for (let row = 0; row < height; row += chunk) {
      assertExportActive(guard);
      canvas.height = Math.min(chunk, height - row);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Could not allocate a projected sprite.');
      const output = context.createImageData(width, canvas.height);
      const step = Math.ceil(131072 / width);
      for (let start = 0; start < canvas.height; start += step) {
        if (start)
          await waitForExport(new Promise<void>((resolve) => setTimeout(resolve, 0)), guard);
        sampleRows(
          input,
          output,
          matrix,
          left,
          top + row,
          start,
          Math.min(start + step, canvas.height),
        );
      }
      context.putImageData(output, 0, 0);
      const href = canvas.toDataURL('image/png');
      if (!href.startsWith('data:image/png;base64,'))
        throw new Error('Could not encode the projected sprite.');
      svg.add(
        `<image x="${left}" y="${top + row}" width="${width}" height="${canvas.height}" preserveAspectRatio="none" href="${href}"/>`,
      );
    }
    return svg.finish();
  } finally {
    canvas.width = canvas.height = 0;
  }
}
