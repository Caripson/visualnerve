import type { StudioVector, StudioVectorFill, StudioVectorPath } from './document';

type Vertex = [x: number, y: number, dx?: number, dy?: number];

export function path(closed: boolean, ...points: Vertex[]): StudioVectorPath {
  return {
    closed,
    vertices: points.map(([x, y, dx = 0, dy = 0]) =>
      dx || dy ? { x, y, in: { x: -dx, y: -dy }, out: { x: dx, y: dy } } : { x, y },
    ),
  };
}
export function oval(x: number, y: number, w: number, h = w) {
  return path(
    true,
    [x - w, y, 0, -0.552 * h],
    [x, y - h, 0.552 * w, 0],
    [x + w, y, 0, 0.552 * h],
    [x, y + h, -0.552 * w, 0],
  );
}
export function artwork(
  paths: StudioVectorPath[],
  fill: StudioVectorFill | string,
  strokeWidthPx = 0,
  stroke = '#fff0a1',
  widthPx = 720,
  heightPx = 432,
): StudioVector {
  return {
    kind: 'vector',
    intrinsicSize: { widthPx, heightPx },
    paths,
    fill: typeof fill === 'string' ? { kind: 'solid', color: fill } : fill,
    stroke,
    strokeWidthPx,
  };
}
