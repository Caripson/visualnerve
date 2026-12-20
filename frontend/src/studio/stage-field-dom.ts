import type { StudioFieldValue } from '../behaviors/language';
import { studioTextSegments } from '../behaviors/text-runs';

export type StageFieldElement = HTMLTextAreaElement | HTMLDivElement;

export function isStageField(element: HTMLElement): element is StageFieldElement {
  return element.matches('textarea[data-stage-text-field],div[data-stage-text-field]');
}

export function stageFieldSelection(field: StageFieldElement) {
  if (field instanceof HTMLTextAreaElement)
    return { start: field.selectionStart, end: field.selectionEnd };
  const selection = field.ownerDocument.getSelection();
  if (!selection?.rangeCount) return;
  const range = selection.getRangeAt(0);
  if (!field.contains(range.commonAncestorContainer)) return;
  // DOM offsets count children on a span but UTF-16 units on a text node.
  // Range.toString() also keeps the literal LF characters in pre-wrapped text.
  const prefix = field.ownerDocument.createRange();
  prefix.selectNodeContents(field);
  prefix.setEnd(range.startContainer, range.startOffset);
  const start = prefix.toString().length;
  return { start, end: start + range.toString().length };
}

function selectRichRange(field: HTMLDivElement, start: number, end: number) {
  // Unlike a textarea, setting a document Range can move focus to its owner.
  if (field.ownerDocument.activeElement !== field) return;
  const selection = field.ownerDocument.getSelection();
  if (!selection) return;
  const current = stageFieldSelection(field);
  if (current?.start === start && current.end === end) return;
  const range = field.ownerDocument.createRange();
  range.setStart(field, 0);
  const walker = field.ownerDocument.createTreeWalker(field, NodeFilter.SHOW_TEXT);
  let offset = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const next = offset + (node as Text).length;
    if (offset <= start && start <= next) range.setStart(node, start - offset);
    if (end <= next) {
      range.setEnd(node, end - offset);
      break;
    }
    offset = next;
  }
  selection.removeAllRanges();
  selection.addRange(range);
  // Follow the caret without scrolling the surrounding Stage or workspace.
  const caret = range.getBoundingClientRect?.();
  if (!caret?.height) return;
  const box = field.getBoundingClientRect();
  const scale = field.offsetHeight ? box.height / field.offsetHeight : 1;
  if (scale > 0) {
    if (caret.top < box.top) field.scrollTop -= (box.top - caret.top) / scale;
    else if (caret.bottom > box.bottom) field.scrollTop += (caret.bottom - box.bottom) / scale;
  }
}

export function sameTextAppearance(a: StudioFieldValue, b: StudioFieldValue) {
  const left = a.runs;
  const right = b.runs;
  return (
    left === right ||
    (!!left &&
      !!right &&
      left.length === right.length &&
      left.every((run, i) => {
        const other = right[i];
        return (
          run.start === other.start &&
          run.end === other.end &&
          run.color === other.color &&
          run.link === other.link &&
          run.fontSizePx === other.fontSizePx &&
          run.fontStyle === other.fontStyle &&
          run.fontWeight === other.fontWeight
        );
      }))
  );
}

/** The contenteditable surface has no React children. Only confirmed worker
 * values build its DOM, with text nodes for all content, including pasted markup. */
export function syncStageField(field: StageFieldElement, value: StudioFieldValue, render = false) {
  if (field instanceof HTMLTextAreaElement) {
    if (field.value !== value.text) field.value = value.text;
    if (field.selectionStart !== value.start || field.selectionEnd !== value.end)
      field.setSelectionRange(value.start, value.end);
    return;
  }
  if (render || field.textContent !== value.text) {
    const fragment = field.ownerDocument.createDocumentFragment();
    for (const { text, style, link } of studioTextSegments(value.text, value.runs)) {
      if (!style && !link) fragment.append(text);
      else {
        const span = field.ownerDocument.createElement('span');
        span.textContent = text;
        if (link) span.style.textDecoration = 'underline';
        if (style?.fontSizePx) span.style.fontSize = style.fontSizePx + 'px';
        if (style?.color) span.style.color = style.color;
        if (style?.fontStyle) span.style.fontStyle = style.fontStyle;
        if (style?.fontWeight) span.style.fontWeight = style.fontWeight;
        fragment.append(span);
      }
    }
    // A final line break needs a caret box in contenteditable.
    if (value.text.endsWith('\n')) fragment.append(field.ownerDocument.createElement('br'));
    field.replaceChildren(fragment);
  }
  selectRichRange(field, value.start, value.end);
}
