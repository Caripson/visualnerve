/** Appearance and internal link names, in half-open UTF-16 ranges. */
export interface StudioTextRun {
  start: number;
  end: number;
  color?: string;
  fontWeight?: 'normal' | 'bold';
  fontStyle?: 'normal' | 'italic';
  fontSizePx?: number;
  /** Opaque name for scripts. Never interpreted as a URL. */
  link?: string;
}
export type StudioRunAttributes = Omit<StudioTextRun, 'start' | 'end'>;
export type StudioRunStyle = Omit<StudioRunAttributes, 'link'>;
type Runs = readonly StudioTextRun[] | undefined;
export const studioTextRunLimit = 128;
export const studioLinkNameLimit = 128;
export const studioFontSizeLimits = { minFontSizePx: 6, maxFontSizePx: 192 } as const;

export function isStudioLinkTarget(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= studioLinkNameLimit &&
    value.trim() === value &&
    !/[\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(value)
  );
}

export function isStudioTextOffset(text: string, index: number) {
  return (
    Number.isSafeInteger(index) &&
    index >= 0 &&
    index <= text.length &&
    (index === 0 || text.codePointAt(index - 1)! <= 0xffff)
  );
}

function validAttribute(key: string, value: unknown) {
  switch (key) {
    case 'fontWeight':
      return value === 'normal' || value === 'bold';
    case 'fontStyle':
      return value === 'normal' || value === 'italic';
    case 'fontSizePx':
      return (
        typeof value === 'number' &&
        value >= studioFontSizeLimits.minFontSizePx &&
        value <= studioFontSizeLimits.maxFontSizePx
      );
    case 'color':
      return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
    default:
      return false;
  }
}

/** A base style can use a fractional font size. Inline sizes use whole pixels. */
export function isStudioRunStyle(value: unknown): value is StudioRunStyle {
  if (
    !value ||
    typeof value !== 'object' ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  )
    return false;
  const attributes = Object.entries(value);
  return (
    attributes.length > 0 && attributes.every(([key, attribute]) => validAttribute(key, attribute))
  );
}

/** Plain text omits runs entirely. A supplied run needs a style or a link. */
export function isStudioTextRuns(text: string, runs: unknown): runs is readonly StudioTextRun[] {
  if (
    !Array.isArray(runs) ||
    !runs.length ||
    runs.length > studioTextRunLimit ||
    /[\r\uD800-\uDFFF]/u.test(text)
  )
    return false;
  let previous = 0;
  for (const run of runs) {
    if (
      !run ||
      typeof run !== 'object' ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(run)) ||
      !Object.hasOwn(run, 'start') ||
      !Object.hasOwn(run, 'end')
    )
      return false;
    const { start, end, link, ...style } = run;
    if (
      !isStudioTextOffset(text, start) ||
      !isStudioTextOffset(text, end) ||
      start < previous ||
      start >= end
    )
      return false;
    const linked = Object.hasOwn(run, 'link');
    if (
      (linked && !isStudioLinkTarget(link)) ||
      ((!linked || Object.keys(style).length > 0) && !isStudioRunStyle(style)) ||
      (style.fontSizePx !== undefined && !Number.isInteger(style.fontSizePx))
    )
      return false;
    previous = end;
  }
  return true;
}

export function textRunAt(runs: Runs, index: number): StudioTextRun | undefined {
  return runs?.find(({ start, end }) => start <= index && index < end);
}

/** Include inherited gaps as well as overrides. Clip to the requested range. */
export function studioTextRanges(runs: Runs, start: number, end: number): StudioTextRun[] {
  const ranges: StudioTextRun[] = [];
  if (start >= end) return ranges;
  let from = start;
  for (const run of runs ?? []) {
    if (run.end <= from) continue;
    if (run.start >= end) break;
    if (from < run.start) ranges.push({ start: from, end: run.start });
    ranges.push({ ...run, start: Math.max(from, run.start), end: Math.min(end, run.end) });
    from = run.end;
  }
  if (from < end) ranges.push({ start: from, end });
  return ranges;
}

export function studioTextSegments(
  text: string,
  runs?: readonly StudioTextRun[],
): { text: string; style?: StudioRunStyle; link?: string }[] {
  return studioTextRanges(runs, 0, text.length).map(({ start, end, link, ...style }) => ({
    text: text.slice(start, end),
    ...(link && { link }),
    ...(Object.keys(style).length > 0 && { style }),
  }));
}

function append(
  result: StudioTextRun[],
  start: number,
  end: number,
  attributes?: StudioRunAttributes,
) {
  if (start >= end || !attributes) return;
  const { color, fontWeight, fontStyle, fontSizePx, link } = attributes;
  if (!color && !fontWeight && !fontStyle && !fontSizePx && !link) return;
  const last = result.at(-1);
  if (
    last?.end === start &&
    last.color?.toLowerCase() === color?.toLowerCase() &&
    last.fontWeight === fontWeight &&
    last.fontStyle === fontStyle &&
    last.fontSizePx === fontSizePx &&
    last.link === link
  ) {
    last.end = end;
    return;
  }
  result.push({
    start,
    end,
    ...(color && { color }),
    ...(fontWeight && { fontWeight }),
    ...(fontStyle && { fontStyle }),
    ...(fontSizePx !== undefined && { fontSizePx }),
    ...(link && { link }),
  });
}

/** Replace [start, end). Typing follows the preceding character, except at offset zero.
 * A replacement inherits the first selected character, even across mixed formatting. */
export function editTextRuns(
  runs: Runs,
  start: number,
  end: number,
  insertedLength: number,
  // An explicit empty list represents an unstyled gap in a rich paste.
  insertedRuns?: Runs,
): StudioTextRun[] | undefined {
  if (!runs?.length && !insertedRuns?.length) return;
  const result: StudioTextRun[] = [];
  const shift = insertedLength - (end - start);
  for (const run of runs ?? []) {
    if (run.start >= start) break;
    append(result, run.start, Math.min(run.end, start), run);
  }
  if (insertedRuns) {
    for (const run of insertedRuns) append(result, start + run.start, start + run.end, run);
  } else if (insertedLength) {
    const source = start === end && start > 0 ? start - 1 : start;
    append(result, start, start + insertedLength, textRunAt(runs, source));
  }
  for (const run of runs ?? []) {
    if (run.end <= end) continue;
    append(result, Math.max(run.start, end) + shift, run.end + shift, run);
  }
  return result.length ? result : undefined;
}

/** Preserve formatting through a textarea edit. When repeated characters make a
 * plain diff ambiguous, use the new caret and any known pre-edit selection. */
export function editTextRunsForChange(
  oldText: string,
  newText: string,
  oldRuns: Runs,
  caret?: number,
  selection?: { start: number; end: number },
): StudioTextRun[] | undefined {
  if (!oldRuns?.length) return;
  const delta = newText.length - oldText.length;
  let end = oldText.length;
  if (
    caret !== undefined &&
    isStudioTextOffset(newText, caret) &&
    isStudioTextOffset(oldText, caret - delta) &&
    newText.slice(caret) === oldText.slice(caret - delta)
  ) {
    end = caret - delta;
    if (
      selection?.end === end &&
      selection.start < end &&
      selection.start <= caret &&
      isStudioTextOffset(oldText, selection.start) &&
      oldText.slice(0, selection.start) === newText.slice(0, selection.start)
    ) {
      return editTextRuns(oldRuns, selection.start, end, caret - selection.start);
    }
  }
  let start = 0;
  while (start < end && start < end + delta && oldText[start] === newText[start]) start++;
  if (!isStudioTextOffset(oldText, start) || !isStudioTextOffset(newText, start)) start--;
  while (end > start && end + delta > start && oldText[end - 1] === newText[end + delta - 1]) end--;
  if (!isStudioTextOffset(oldText, end) || !isStudioTextOffset(newText, end + delta)) end++;
  return editTextRuns(oldRuns, start, end, end + delta - start);
}

/** Omit the patch to clear appearance. Pass {link: undefined} to unlink only. */
export function styleTextRuns(
  runs: Runs,
  start: number,
  end: number,
  patch?: StudioRunAttributes,
): StudioTextRun[] | undefined {
  const result: StudioTextRun[] = [];
  for (const run of runs ?? []) {
    if (run.start >= start) break;
    append(result, run.start, Math.min(run.end, start), run);
  }
  for (const range of studioTextRanges(runs, start, end)) {
    append(result, range.start, range.end, patch ? { ...range, ...patch } : { link: range.link });
  }
  for (const run of runs ?? []) {
    if (run.end <= end) continue;
    append(result, Math.max(run.start, end), run.end, run);
  }
  return result.length ? result : undefined;
}
