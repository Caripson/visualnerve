import { BEHAVIOR_LIMITS, STUDIO_FIELD_SCROLL_LIMIT } from './language-contract';

export interface StudioFieldLayout {
  /** Visual row offsets in CSS pixels, independent of Stage zoom. */
  lineTops: number[];
  height: number;
  maxTop: number;
  /** Final visual row, without any unused space below it. Optional for older measurements. */
  lastLineHeight?: number;
  /** Optional point probe. Untransformed border box width and height, then client left, top, width, height. */
  box?: number[];
  /** Ordered tuples of UTF-16 offset and local left, top, right, bottom before scrolling. */
  glyphs?: number[];
}

export function isFieldPixelOffset(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= STUDIO_FIELD_SCROLL_LIMIT;
}

export function isFieldCoordinate(value: unknown): value is number {
  return typeof value === 'number' && Math.abs(value) <= STUDIO_FIELD_SCROLL_LIMIT;
}

function validGlyphMap({ box, glyphs }: StudioFieldLayout) {
  if (
    !Array.isArray(box) ||
    box.length !== 6 ||
    !Array.isArray(glyphs) ||
    glyphs.length % 5 ||
    glyphs.length > BEHAVIOR_LIMITS.sourceLength * 5
  )
    return false;
  for (const n of box) if (!isFieldCoordinate(n) || n < 0) return false;
  const [width, height, left, top, w, h] = box;
  if (!width || !height || !w || !h || left + w > width + 1 || top + h > height + 1) return false;
  for (let i = 0; i < glyphs.length; i += 5) {
    const start = glyphs[i];
    if (
      !Number.isInteger(start) ||
      start < 0 ||
      start >= BEHAVIOR_LIMITS.sourceLength ||
      (i && start <= glyphs[i - 5])
    )
      return false;
    for (let n = i + 1; n <= i + 4; n++) {
      if (!isFieldCoordinate(glyphs[n]) || !Number.isInteger(glyphs[n] * 64)) return false;
    }
    if (glyphs[i + 1] >= glyphs[i + 3] || glyphs[i + 2] >= glyphs[i + 4]) return false;
  }
  return true;
}

export function layoutMatchesField(layout: StudioFieldLayout, text: string) {
  if (layout.lineTops.length > text.length + 1) return false;
  const { glyphs } = layout;
  if (glyphs) {
    for (let i = 0; i < glyphs.length; i += 5) {
      const index = glyphs[i];
      if (
        index >= text.length ||
        text[index] === '\n' ||
        text[index] === '\r' ||
        (index && text.codePointAt(index - 1)! > 0xffff)
      )
        return false;
    }
  }
  return true;
}

export function isStudioFieldLayout(value: unknown): value is StudioFieldLayout {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { height, maxTop, lineTops, lastLineHeight } = value as StudioFieldLayout;
  const last = Object.hasOwn(value, 'lastLineHeight');
  const points = Object.hasOwn(value, 'glyphs');
  if (
    points !== Object.hasOwn(value, 'box') ||
    (points ? !validGlyphMap(value as StudioFieldLayout) : 'box' in value || 'glyphs' in value)
  )
    return false;
  if (
    Object.keys(value).length !== (last ? 4 : 3) + (points ? 2 : 0) ||
    (last
      ? !isFieldPixelOffset(lastLineHeight) || !lastLineHeight
      : lastLineHeight !== undefined) ||
    !['lineTops', 'height', 'maxTop'].every((key) => Object.hasOwn(value, key)) ||
    !isFieldPixelOffset(height) ||
    !height ||
    !isFieldPixelOffset(maxTop) ||
    !Array.isArray(lineTops) ||
    !Object.hasOwn(lineTops, 0) ||
    lineTops[0] !== 0 ||
    lineTops.length > BEHAVIOR_LIMITS.sourceLength + 1 ||
    Object.keys(lineTops).length !== lineTops.length
  )
    return false;
  for (let i = 1; i < lineTops.length; i++) {
    if (
      !Object.hasOwn(lineTops, i) ||
      !isFieldPixelOffset(lineTops[i]) ||
      lineTops[i] <= lineTops[i - 1] ||
      lineTops[i] >= maxTop + height
    )
      return false;
  }
  return true;
}

// Find the first row at or below the requested pixel.
export function lowerBound(rows: readonly number[], pixel: number) {
  let lo = 0,
    hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rows[mid] < pixel) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// Measurements are relative to the entire text, independent of scrollTop.
// When older clients omit the final height, an overflowing field has a known
// bottom edge. A short field can have arbitrary blank space below its last row.
function lastRowHeight({ lineTops, maxTop, height, lastLineHeight }: StudioFieldLayout) {
  return lastLineHeight ?? (maxTop ? maxTop + height - lineTops[lineTops.length - 1] : 0);
}

export function fieldLayoutMetric(
  name: string,
  layout: StudioFieldLayout | undefined,
  position = 0,
): number {
  if (!layout) return name === 'linePosToLocV' ? -1 : 0;
  const { lineTops: rows, height } = layout;
  switch (name) {
    case 'lineCount':
      return rows.length;
    case 'pageHeight':
      return height;
    case 'linePosToLocV':
      return rows[position - 1] ?? -1;
    case 'lineHeight': {
      if (position < 1 || position > rows.length) return 0;
      return position === rows.length ? lastRowHeight(layout) : rows[position] - rows[position - 1];
    }
    case 'locVToLinePos': {
      if (position < 0) return 0;
      const last = rows[rows.length - 1];
      if (position <= last) return lowerBound(rows, position + 1);
      return position < last + lastRowHeight(layout) ? rows.length : 0;
    }
    default:
      throw new Error('Unknown field measurement.');
  }
}
