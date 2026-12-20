import { BEHAVIOR_LIMITS, STUDIO_FIELD_SCROLL_LIMIT } from '../behaviors/language-contract';
import type { StudioFieldLayout } from '../simulation/protocol';

function copyFont(element: HTMLElement, style: CSSStyleDeclaration) {
  // Keep the field's unitless leading. Reapplying its computed pixel value
  // accumulates rounding differences over long passages in WebKit.
  const leading = parseFloat(style.lineHeight) / parseFloat(style.fontSize);
  Object.assign(element.style, {
    fontFamily: style.fontFamily,
    fontStyle: style.fontStyle,
    fontWeight: style.fontWeight,
    fontSize: style.fontSize,
    lineHeight: Number.isFinite(leading) ? String(leading) : style.lineHeight,
    letterSpacing: style.letterSpacing,
    wordSpacing: style.wordSpacing,
  });
}

/** Match the field's padding box for both pointer hits and visual line breaks. */
export function createFieldMirror(field: HTMLElement, style = getComputedStyle(field)) {
  // Stage fields use border-box sizing. Restore the subpixel part rounded off
  // by clientWidth or one glyph can wrap onto the wrong line after a resize.
  const width = parseFloat(style.width) || field.offsetWidth;
  const paddingWidth = width - (field.offsetWidth - field.clientWidth);
  const mirror = field.ownerDocument.createElement('div');
  mirror.setAttribute('aria-hidden', 'true');
  mirror.inert = true;
  copyFont(mirror, style);
  Object.assign(mirror.style, {
    visibility: 'hidden',
    pointerEvents: 'none',
    boxSizing: 'border-box',
    width: paddingWidth + 'px',
    padding: style.padding,
    textAlign: style.textAlign,
    textIndent: style.textIndent,
    textTransform: style.textTransform,
    direction: style.direction,
    tabSize: style.tabSize,
    whiteSpace: style.whiteSpace,
    overflowWrap: style.overflowWrap,
    wordBreak: style.wordBreak,
  });
  return mirror;
}

/** Measure in untransformed Stage pixels. A single inline box fragments at every
 * visual line, including soft wraps. Top-align its styled runs in the mirror so
 * a larger font increases the line height without shifting the probe's baseline. */
export function measureFieldLayout(field: HTMLElement): StudioFieldLayout | undefined {
  if (!field.clientWidth || !field.clientHeight || field.hasAttribute('data-stage-composing'))
    return;
  const doc = field.ownerDocument;
  const style = getComputedStyle(field);
  const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
  const height = Math.max(1, Math.round(field.clientHeight - padding));
  const maxTop = Math.max(0, field.scrollHeight - field.clientHeight);
  if (
    !Number.isFinite(height) ||
    height > STUDIO_FIELD_SCROLL_LIMIT ||
    maxTop > STUDIO_FIELD_SCROLL_LIMIT
  )
    return;
  const text = field instanceof HTMLTextAreaElement ? field.value : field.textContent;
  const lineTops = [0];
  if (text.length > BEHAVIOR_LIMITS.sourceLength) return;

  const mirror = createFieldMirror(field, style);
  Object.assign(mirror.style, { position: 'fixed', left: '0', top: '0' });
  const probe = doc.createElement('span');
  if (field instanceof HTMLTextAreaElement) {
    probe.textContent = text;
  } else {
    // The rich host and its paused preview use text nodes and inline runs.
    // Only copy text and typography, leaving selection and scroll untouched.
    for (const node of field.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) probe.append(node.textContent ?? '');
      else if (node instanceof HTMLSpanElement) {
        const run = doc.createElement('span');
        copyFont(run, getComputedStyle(node));
        run.style.verticalAlign = 'top';
        run.textContent = node.textContent;
        probe.append(run);
      }
    }
  }
  if (!text || text.endsWith('\n')) probe.append(doc.createElement('br'));
  mirror.append(probe);
  doc.body.append(mirror);
  try {
    const rects = probe.getClientRects();
    if (!rects.length) return;
    const origin = rects[0].top;
    let lastOffset = 0;
    for (const rect of rects) {
      // Some engines return several fragments for one line, e.g. at a newline.
      const offset = rect.top - origin;
      lastOffset = Math.max(lastOffset, offset);
      const top = Math.round(offset);
      if (top > STUDIO_FIELD_SCROLL_LIMIT) return;
      // The native scroll box is authoritative even when the mirror lays out
      // extra blank rows in a field narrower than its padding.
      if (top >= maxTop + height) continue;
      if (top > lineTops[lineTops.length - 1]) lineTops.push(top);
    }
    // The inline fragment only measures the base font. The auto-height block
    // includes the tallest inline run, without any unused viewport space.
    // Subtract before rounding so fractional leading does not accumulate.
    const lastLineHeight = Math.round(mirror.getBoundingClientRect().height - padding - lastOffset);
    if (!(lastLineHeight > 0) || lastLineHeight > STUDIO_FIELD_SCROLL_LIMIT) return;
    return { lineTops, maxTop, height, lastLineHeight };
  } finally {
    mirror.remove();
  }
}
