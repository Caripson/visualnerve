import {
  studioVectorLimits,
  type StudioVector,
  type StudioVectorFill,
  type StudioVectorPath,
  type StudioVectorVertex,
} from './document';
import { spriteRotation } from './sprite-registration';

function segment(from: StudioVectorVertex, to: StudioVectorVertex) {
  if (!from.out && !to.in) return `L${to.x} ${to.y}`;
  const x1 = from.x + (from.out?.x ?? 0);
  const y1 = from.y + (from.out?.y ?? 0);
  const x2 = to.x + (to.in?.x ?? 0);
  const y2 = to.y + (to.in?.y ?? 0);
  return `C${x1} ${y1} ${x2} ${y2} ${to.x} ${to.y}`;
}

/** Relative handles become absolute cubic control points, including the seam. */
export function studioVectorPathData({ vertices, closed }: StudioVectorPath): string {
  const first = vertices[0];
  if (!first) return '';
  const commands = [`M${first.x} ${first.y}`];
  for (let i = 1; i < vertices.length; i++) commands.push(segment(vertices[i - 1], vertices[i]));
  if (closed && vertices.length > 1) {
    const last = vertices[vertices.length - 1];
    if (last.out || first.in) commands.push(segment(last, first));
    commands.push('Z');
  }
  return commands.join(' ');
}

type Gradient = Extract<StudioVectorFill, { kind: 'linear' | 'radial' }>;

function gradientGeometry(fill: Gradient, w: number, h: number) {
  const cx = w * (0.5 + fill.offsetX / 100);
  const cy = h * (0.5 + fill.offsetY / 100);
  const half = fill.spread / 200;
  if (fill.kind === 'radial')
    return { tag: 'radialGradient' as const, coords: { cx, cy, r: Math.hypot(w, h) * half } };
  const { cos, sin } = spriteRotation((fill.angle * Math.PI) / 180);
  // Project the whole artwork box onto the direction of the gradient. A
  // diagonal ramp at full spread reaches both opposite corners exactly.
  const length = (Math.abs(cos) * w + Math.abs(sin) * h) * half;
  return {
    tag: 'linearGradient' as const,
    coords: {
      x1: cx - length * cos,
      y1: cy - length * sin,
      x2: cx + length * cos,
      y2: cy + length * sin,
    },
  };
}

function gradientStops(fill: Gradient) {
  // Adjacent cycles share an offset so the next ramp starts immediately.
  // Limit drafts too, before the document validator sees the final value.
  const cycles = Math.min(studioVectorLimits.cycles, Math.max(1, Math.trunc(fill.cycles) || 1));
  return Array.from({ length: cycles }, (_, index) => [
    { offset: index / cycles, color: fill.start },
    { offset: (index + 1) / cycles, color: fill.end },
  ]).flat();
}

/** One intrinsic coordinate system for the Cast editor, Stage, Player and exports.
 * Open contours are stroked separately so SVG never implicitly closes their fill. */
export function studioVectorDrawing(content: StudioVector, gradientId: string) {
  const { widthPx: w, heightPx: h } = content.intrinsicSize;
  const closed: string[] = [];
  const open: string[] = [];
  for (const path of content.paths) (path.closed ? closed : open).push(studioVectorPathData(path));
  const { fill, stroke, strokeWidthPx } = content;
  const gradient =
    closed.length && (fill.kind === 'linear' || fill.kind === 'radial')
      ? { id: gradientId, ...gradientGeometry(fill, w, h), stops: gradientStops(fill) }
      : undefined;
  const paint = gradient ? `url(#${gradientId})` : fill.kind === 'solid' ? fill.color : 'none';
  const paths = [];
  if (closed.length && (paint !== 'none' || strokeWidthPx))
    paths.push({ d: closed.join(' '), fill: paint, fillRule: 'evenodd' as const });
  if (open.length && strokeWidthPx) paths.push({ d: open.join(' '), fill: 'none' });
  return {
    viewBox: `0 0 ${w} ${h}`,
    gradient,
    stroke: strokeWidthPx ? stroke : 'none',
    strokeWidth: strokeWidthPx,
    paths,
  };
}
