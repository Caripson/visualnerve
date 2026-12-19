import type {
  StudioVector,
  StudioVectorPath,
  StudioVectorPoint,
  StudioVectorVertex,
} from './document';

export type VectorTool = 'pen' | 'select' | 'hand' | 'pivot';
export type VectorSelection = { path: number; points: number[] };
export const noVectorSelection: VectorSelection = { path: -1, points: [] };
export type VectorSnapshot = { content: StudioVector; selection: VectorSelection };

export function replaceVectorPath(
  content: StudioVector,
  index: number,
  path: StudioVectorPath | undefined,
) {
  const paths = content.paths.slice();
  if (path) paths[index] = path;
  else paths.splice(index, 1);
  return { ...content, paths };
}

export function changeVectorPoint(base: VectorSnapshot, index: number, vertex: StudioVectorVertex) {
  const { content, selection } = base;
  const path = content.paths[selection.path];
  const vertices = path.vertices.slice();
  vertices[index] = vertex;
  return { content: replaceVectorPath(content, selection.path, { ...path, vertices }), selection };
}

export function shiftVectorPoints(base: VectorSnapshot, delta: StudioVectorPoint): VectorSnapshot {
  const { content, selection } = base;
  const path = content.paths[selection.path];
  if (!path || !selection.points.length) return base;
  const ids = new Set(selection.points);
  const vertices = path.vertices.map((v, i) =>
    ids.has(i) ? { ...v, x: v.x + delta.x, y: v.y + delta.y } : v,
  );
  return { content: replaceVectorPath(content, selection.path, { ...path, vertices }), selection };
}

export function deleteVectorPoints(base: VectorSnapshot): VectorSnapshot {
  const { content, selection } = base;
  const path = content.paths[selection.path];
  if (!path || !selection.points.length) return base;
  const ids = new Set(selection.points);
  const vertices = path.vertices.filter((_, i) => !ids.has(i));
  const next = vertices.length
    ? { vertices, closed: path.closed && vertices.length >= 3 }
    : undefined;
  return {
    content: replaceVectorPath(content, selection.path, next),
    selection: next ? { path: selection.path, points: [] } : noVectorSelection,
  };
}

export function vectorFinishWarning(content: StudioVector) {
  if (!content.paths.length) return 'Draw a path to save this shape.';
  if (content.paths.some((path) => path.vertices.length < 2))
    return 'Add a second point or delete the unfinished path.';
  if (
    content.strokeWidthPx === 0 &&
    (content.fill.kind === 'none' || content.paths.some((p) => !p.closed))
  )
    return 'Give unfilled paths a visible stroke.';
}
