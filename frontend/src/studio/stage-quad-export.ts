import { SvgWriter } from '../export/svg-native';
import type { SpriteQuad, StudioStageFrame } from './document';
import type { projectStudioFilmLoop } from './film-loop-projection';
import { projectQuad, quadProjection, unitQuad } from './sprite-quad';

export interface StageQuadPlacement {
  corners: SpriteQuad;
  matrix: ReturnType<typeof quadProjection> & { z: number };
}

export function stageQuadPlacement(corners: SpriteQuad): StageQuadPlacement {
  return { corners, matrix: { ...quadProjection(corners), z: 1 } };
}

// Compose both projective maps before rendering. Rendering one projected
// layer inside another would magnify pixels and expand two grids of SVG
// tiles multiplicatively. The clip belongs to the group, not its children.
export function filmQuadPlacement(
  frame: SpriteQuad,
  w: number,
  h: number,
  { x, y, scaleX, scaleY }: ReturnType<typeof projectStudioFilmLoop>,
  bounds: Pick<StudioStageFrame, 'widthPx' | 'heightPx'>,
) {
  const parent = quadProjection(frame);
  const clip = unitQuad.map((p) =>
    projectQuad(frame, {
      x: Math.min(1, Math.max(0, (x + scaleX * p.x * bounds.widthPx) / w)),
      y: Math.min(1, Math.max(0, (y + scaleY * p.y * bounds.heightPx) / h)),
    }),
  ) as SpriteQuad;
  return {
    clip,
    place(child: SpriteQuad): StageQuadPlacement {
      const local = child.map((p) => ({
        x: (x + p.x * scaleX) / w,
        y: (y + p.y * scaleY) / h,
      })) as SpriteQuad;
      const m = quadProjection(local);
      const { a, b, c, d, e, f, g, h: v } = parent;
      const matrix = {
        a: a * m.a + c * m.b + e * m.g,
        b: b * m.a + d * m.b + f * m.g,
        c: a * m.c + c * m.d + e * m.h,
        d: b * m.c + d * m.d + f * m.h,
        e: a * m.e + c * m.f + e,
        f: b * m.e + d * m.f + f,
        g: g * m.a + v * m.b + m.g,
        h: g * m.c + v * m.d + m.h,
        z: g * m.e + v * m.f + 1,
      };
      // A child can extend beyond the film, even through the parent's
      // vanishing line. In that case bound the sample by the clip itself.
      const corners = local.every((p) => g * p.x + v * p.y + 1 > 0)
        ? (local.map((p) => projectQuad(frame, p)) as SpriteQuad)
        : clip;
      return { corners, matrix };
    },
  };
}

export interface StageQuadArtwork extends StageQuadPlacement {
  id: string;
  w: number;
  h: number;
  viewport: Pick<StudioStageFrame, 'widthPx' | 'heightPx'>;
  art: string;
  defs: SvgWriter;
}

export function quadAffineMatrix(
  { matrix: { a, b, c, d, e, f, g, h: v, z } }: StageQuadPlacement,
  w: number,
  h: number,
) {
  if (z > 0 && Math.max(Math.abs(g), Math.abs(v)) <= 1e-12 * z) {
    return `matrix(${a / w / z} ${b / w / z} ${c / h / z} ${d / h / z} ${e / z} ${f / z})`;
  }
}

// A large or mostly offscreen sprite must never size an export buffer.
export function quadWindow({ corners, viewport }: StageQuadArtwork) {
  const xs = corners.map((point) => point.x);
  const ys = corners.map((point) => point.y);
  const left = Math.max(0, Math.floor(Math.min(...xs)));
  const top = Math.max(0, Math.floor(Math.min(...ys)));
  const right = Math.ceil(Math.min(viewport.widthPx, Math.max(...xs)));
  const bottom = Math.ceil(Math.min(viewport.heightPx, Math.max(...ys)));
  return { left, top, width: right - left, height: bottom - top };
}

/** A synchronous snapshot cannot decode arbitrary SVG, video stills or JPEGs.
 * Tessellate its destination in integer-aligned viewports so adjacent tiles
 * don't both antialias the same edge at native size. Downloads use the exact
 * inverse at each sample instead (see stage-quad-raster). */
export function tiledStageQuad(layer: StageQuadArtwork): string {
  const { w, h, art, id } = layer;
  const { left, top, width, height } = quadWindow(layer);
  const { a, b, c, d, e, f, g, h: v, z } = layer.matrix;
  const tiles = new SvgWriter();
  tiles.add(`<defs><g id="${id}">${art}</g></defs>`);
  const draw = (x: number, y: number, width: number, height: number, depth: number) => {
    if (width <= 0 || height <= 0) return;
    const rx = width / 2,
      ry = height / 2;
    const center = { x: x + rx, y: y + ry };
    // The inverse denominator is linear in destination coordinates.
    // Its largest change over the tile bounds the error of the tangent.
    const dx = b * v - d * g,
      dy = c * g - a * v;
    const det = a * d - b * c + dx * center.x + dy * center.y;
    const change = Math.abs(dx) * rx + Math.abs(dy) * ry;
    if (
      depth < 7 &&
      (width > 1 || height > 1) &&
      Math.hypot(rx, ry) * change > 0.2 * (Math.abs(det) - change)
    ) {
      const col = Math.floor(rx),
        row = Math.floor(ry);
      draw(x, y, col, row, depth + 1);
      draw(x + col, y, width - col, row, depth + 1);
      draw(x, y + row, col, height - row, depth + 1);
      draw(x + col, y + row, width - col, height - row, depth + 1);
      return;
    }
    if (!det) return;
    const px = center.x * z - e,
      py = center.y * z - f;
    const p = {
      x: (px * (d - center.y * v) - py * (c - center.x * v)) / det,
      y: (py * (a - center.x * g) - px * (b - center.y * g)) / det,
    };
    const weight = g * p.x + v * p.y + z;
    if (!(weight > 0)) return;
    const xx = (a - center.x * g) / weight;
    const xy = (c - center.x * v) / weight;
    const yx = (b - center.y * g) / weight;
    const yy = (d - center.y * v) / weight;
    const matrix = [
      xx / w,
      yx / w,
      xy / h,
      yy / h,
      rx - xx * p.x - xy * p.y,
      ry - yx * p.x - yy * p.y,
    ];
    tiles.add(
      `<svg x="${x}" y="${y}" width="${width}" height="${height}" overflow="hidden"><use href="#${id}" transform="matrix(${matrix.join(' ')})"/></svg>`,
    );
  };
  draw(left, top, width, height, 0);
  return tiles.finish();
}
