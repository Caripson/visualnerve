import type { StudioPoint } from './geometry-values';
import type { StudioFieldValue } from './language';
import type { studioTextPointReaders } from './language-contract';
import { isFieldCoordinate, type StudioFieldLayout } from './field-layout';
import { mouseFieldRange } from './field-text';
import { textRunAt } from './text-runs';
import { inverseQuad } from '../studio/sprite-quad';
import type { SpriteQuad } from '../studio/document';

export type TextPointReader = Exclude<keyof typeof studioTextPointReaders, 'charPosToLoc'>;

/** The position of a character belongs to the whole laid-out field. The line
 * terminator or an index past the last character denotes its trailing edge. */
export function characterLocation(
  text: string,
  layout: StudioFieldLayout | undefined,
  n: number,
): StudioPoint {
  const miss = { x: -1, y: -1 };
  const glyphs = layout?.glyphs;
  if (!glyphs?.length || n < 1) return miss;
  const offset = n - 1;
  let lo = 0,
    hi = glyphs.length / 5;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (glyphs[mid * 5] < offset) lo = mid + 1;
    else hi = mid;
  }
  const i = lo * 5;
  if (glyphs[i] === offset)
    return { x: Math.round(glyphs[i + 1]) + 0, y: Math.round(glyphs[i + 4]) + 0 };
  if (i > 0 && (offset >= text.length || (text[offset] === '\n' && text[offset - 1] !== '\n'))) {
    return { x: Math.round(glyphs[i - 2]) + 0, y: Math.round(glyphs[i - 1]) + 0 };
  }
  return miss;
}

function corners(data: number[]): SpriteQuad {
  const corner = (i: number) => ({ x: data[i], y: data[i + 1] });
  return [corner(0), corner(2), corner(4), corner(6)];
}

export function validTextQuad(data: unknown): data is number[] {
  if (!Array.isArray(data) || data.length !== 8) return false;
  for (const n of data) if (!isFieldCoordinate(n)) return false;
  // A perspective distortion must be convex. A flipped sprite reverses all
  // four turns together and remains a valid placement.
  const quad = corners(data);
  let direction = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad[i],
      b = quad[(i + 1) % 4],
      c = quad[(i + 2) % 4];
    const turn = Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
    if (!turn || (direction && direction !== turn)) return false;
    direction = turn;
  }
  return true;
}

/** No DOM reads during evaluation. Both replay and a captured trial use the
 * last accepted glyphs with the sprite transform at handler entry. */
function indexAt(
  local: boolean,
  p: StudioPoint,
  scroll: number,
  { box, glyphs }: StudioFieldLayout,
  stageQuad?: number[],
) {
  if (!box || !glyphs?.length) return -1;
  const [width, height, x0, y0, w, h] = box;
  let { x, y } = p;
  if (!local) {
    const uv = stageQuad && inverseQuad(corners(stageQuad), p);
    if (!uv) return -1;
    x = uv.x * width;
    y = uv.y * height;
  }
  if (!(x >= 0 && y >= 0 && x < width && y < height)) return -1;
  if (!local && (x < x0 || y < y0 || x >= x0 + w || y >= y0 + h)) return -1;
  let closest = -1,
    distance = Infinity;
  for (let i = 0; i < glyphs.length; i += 5) {
    const left = Math.max(x0, glyphs[i + 1]),
      top = Math.max(y0, glyphs[i + 2] - scroll);
    const right = Math.min(x0 + w, glyphs[i + 3]),
      bottom = Math.min(y0 + h, glyphs[i + 4] - scroll);
    if (left >= right || top >= bottom) continue;
    if (x >= left && x < right && y >= top && y < bottom) return glyphs[i];
    if (!local) continue;
    const dx = Math.max(0, left - x, x - right),
      dy = Math.max(0, top - y, y - bottom);
    const d = dx * dx + dy * dy;
    if (d < distance) {
      closest = glyphs[i];
      distance = d;
    }
  }
  return closest;
}

export function textPointValue(
  name: TextPointReader,
  p: StudioPoint,
  field: StudioFieldValue,
  layout: StudioFieldLayout | undefined,
  stageQuad: number[] | undefined,
  delimiter: () => string,
) {
  const local = name === 'locToCharPos';
  const i = layout ? indexAt(local, p, field.scrollTop ?? 0, layout, stageQuad) : -1;
  if (name === 'pointInHyperlink' || name === 'pointToLink') {
    const link = i < 0 ? '' : (textRunAt(field.runs, i)?.link ?? '');
    return name === 'pointInHyperlink' ? !!link : link;
  }
  if (i < 0) return -1;
  if (local) return i + 1;
  const { text } = field;
  if (/\s/u.test(text[i])) return -1;
  switch (name) {
    case 'pointToItem':
      return mouseFieldRange(text, i + 1, 'mouseItem', delimiter)?.item ?? -1;
    case 'pointToWord':
      return text.slice(0, i + 1).match(/\S+/gu)?.length ?? -1;
    case 'pointToParagraph':
    case 'pointToLine':
      return 1 + (text.slice(0, i).match(/\r\n?|\n/g)?.length ?? 0);
    default:
      return i + 1;
  }
}
