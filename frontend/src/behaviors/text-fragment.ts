import { isStudioFieldText } from './language-contract';
import {
  isStudioTextOffset,
  isStudioTextRuns,
  studioTextRanges,
  type StudioRunStyle,
  type StudioTextRun,
} from './text-runs';

export interface StudioTextFragment {
  text: string;
  runs?: readonly StudioTextRun[];
}

export function formattedSelection(
  value: StudioTextFragment & { style?: StudioRunStyle },
  start = 0,
  end = value.text.length,
): StudioTextFragment {
  if (start > end || !isStudioTextOffset(value.text, start) || !isStudioTextOffset(value.text, end))
    throw new RangeError('Select whole characters before copying.');
  const text = value.text.slice(start, end);
  const runs: StudioTextRun[] = [];
  for (const { start: from, end: to, ...attributes } of studioTextRanges(value.runs, start, end)) {
    const { color, fontSizePx, fontWeight, fontStyle } = { ...value.style, ...attributes };
    if (color || fontSizePx || fontWeight || fontStyle || attributes.link) {
      runs.push({
        start: from - start,
        end: to - start,
        ...(color && { color }),
        ...(fontSizePx !== undefined && { fontSizePx: Math.round(fontSizePx) }),
        ...(fontWeight && { fontWeight }),
        ...(fontStyle && { fontStyle }),
        ...(attributes.link && { link: attributes.link }),
      });
    }
  }
  if (!isStudioFieldText(text) || (runs.length && !isStudioTextRuns(text, runs)))
    throw new RangeError('Transfer up to 16,384 text units and 128 formatted ranges at a time.');
  return { text, ...(runs.length && { runs }) };
}
