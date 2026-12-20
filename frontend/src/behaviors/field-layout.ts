import { BEHAVIOR_LIMITS, STUDIO_FIELD_SCROLL_LIMIT } from './language-contract';

export interface StudioFieldLayout {
  /** Visual row offsets in CSS pixels, independent of Stage zoom. */
  lineTops: number[];
  height: number;
  maxTop: number;
  /** Final visual row, without any unused space below it. Optional for older measurements. */
  lastLineHeight?: number;
}

export function isFieldPixelOffset(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= STUDIO_FIELD_SCROLL_LIMIT;
}

export function isStudioFieldLayout(value: unknown): value is StudioFieldLayout {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { height, maxTop, lineTops, lastLineHeight } = value as StudioFieldLayout;
  const last = Object.hasOwn(value, 'lastLineHeight');
  if (
    Object.keys(value).length !== (last ? 4 : 3) ||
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
