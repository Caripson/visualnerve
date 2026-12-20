import type { StudioFieldValue } from './language';
import type { StudioMouseChunk } from './language-contract';
import {
  editTextRuns,
  isStudioTextOffset,
  studioTextRanges,
  textRunAt,
  type StudioRunStyle,
  type StudioTextRun,
} from './text-runs';

export const selectionAttributes = ['fontWeight', 'fontStyle', 'fontSizePx', 'color'] as const;

/** Translate a sampled one-based glyph into a half-open field selection.
 * The text may have changed since the pointer last moved. */
export function mouseFieldRange(
  text: string,
  charIndex: number,
  chunk: StudioMouseChunk,
  readDelimiter: () => string,
): { start: number; end: number; item?: number } | undefined {
  const index = charIndex - 1;
  if (!isStudioTextOffset(text, index) || index === text.length || /\s/.test(text[index])) return;
  if (chunk === 'mouseChar')
    return { start: index, end: index + (text.codePointAt(index)! > 0xffff ? 2 : 1) };
  if (chunk === 'mouseField') return { start: 0, end: text.length };
  if (chunk === 'mouseItem') {
    const delimiter = readDelimiter();
    if (!delimiter) return;
    let start = 0;
    let item = 1;
    for (let next = text.indexOf(delimiter); next !== -1; next = text.indexOf(delimiter, start)) {
      if (next === index) return;
      if (next > index) return { start, end: next, item };
      start = next + delimiter.length;
      item++;
    }
    return { start, end: text.length, item };
  }
  if (chunk === 'mouseWord') {
    let start = index;
    let end = index + 1;
    while (start && !/\s/.test(text[start - 1])) start--;
    while (end < text.length && !/\s/.test(text[end])) end++;
    return { start, end };
  }
  const lineEnd = (from: number) => {
    const lf = text.indexOf('\n', from);
    return lf === -1 ? text.length : lf;
  };
  let start = text.lastIndexOf('\n', index) + 1;
  let end = lineEnd(index);
  if (chunk === 'mouseParagraph') {
    while (start > 0) {
      const previous = text.lastIndexOf('\n', start - 2) + 1;
      if (!text.slice(previous, start - 1).trim()) break;
      start = previous;
    }
    while (end < text.length) {
      const next = lineEnd(end + 1);
      if (!text.slice(end + 1, next).trim()) break;
      end = next;
    }
  }
  return { start, end };
}

export function initialFieldValue(
  spriteId: string,
  content: {
    text: string;
    style?: StudioRunStyle;
    runs?: readonly StudioTextRun[];
  },
  editable = true,
): StudioFieldValue {
  const style: StudioRunStyle = {};
  const { color, fontSizePx, fontWeight, fontStyle } = content.style ?? {};
  if (color) style.color = color;
  if (fontSizePx !== undefined) style.fontSizePx = fontSizePx;
  if (fontWeight) style.fontWeight = fontWeight;
  if (fontStyle) style.fontStyle = fontStyle;
  return {
    spriteId,
    text: content.text,
    ...(!editable && { editable: false }),
    start: 0,
    end: 0,
    ...(Object.keys(style).length && { style: Object.freeze(style) }),
    ...(content.runs && { runs: content.runs }),
  };
}

/** A selection spanning different colors can still have a single font size.
 * Resolve only the requested attribute. Theme defaults are intentionally absent. */
export function readSelectionStyle(
  { start, end, style, runs }: StudioFieldValue,
  attribute: keyof StudioRunStyle,
) {
  function resolve(run?: StudioTextRun) {
    const value = run?.[attribute] ?? style?.[attribute];
    return typeof value === 'string' ? value.toLowerCase() : String(value ?? '');
  }
  if (start === end) return resolve(textRunAt(runs, Math.max(0, start - 1)));
  const parts = studioTextRanges(runs, start, end);
  const first = resolve(parts[0]);
  return parts.every((part) => resolve(part) === first) ? first : 'mixed';
}

/** Caller validates ordered, scalar-aligned offsets and the final text size. */
export function replaceFieldRange(
  field: StudioFieldValue,
  start: number,
  end: number,
  insert: string,
  insertedRuns?: readonly StudioTextRun[],
): StudioFieldValue {
  const caret = start + insert.length;
  const runs = editTextRuns(field.runs, start, end, insert.length, insertedRuns);
  return {
    spriteId: field.spriteId,
    ...(field.editable === false && { editable: false }),
    text: field.text.slice(0, start) + insert + field.text.slice(end),
    start: caret,
    end: caret,
    ...(field.style && { style: field.style }),
    ...(runs && { runs }),
  };
}
