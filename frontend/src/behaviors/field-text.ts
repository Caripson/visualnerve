import type { StudioFieldValue } from './language';
import {
  editTextRuns,
  studioTextRanges,
  textRunAt,
  type StudioRunStyle,
  type StudioTextRun,
} from './text-runs';

export const selectionAttributes = ['fontWeight', 'fontStyle', 'fontSizePx', 'color'] as const;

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
): StudioFieldValue {
  const caret = start + insert.length;
  const runs = editTextRuns(field.runs, start, end, insert.length);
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
