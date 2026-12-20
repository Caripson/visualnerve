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

function pixel(value: number) {
  return Math.round(value * 64) / 64;
}

/** Browsers may scan every wrapped fragment of a node for each range. Prefer
 * visual line breaks when splitting long nodes to preserve kerning and ligatures. */
function splitRows(node: Text, range: Range) {
  const { data } = node;
  const rect = (i: number) => {
    if (i && data.codePointAt(i - 1)! > 0xffff) i--;
    range.setStart(node, i);
    range.setEnd(node, i + (data.codePointAt(i)! > 0xffff ? 2 : 1));
    return range.getBoundingClientRect();
  };
  const rows: Text[] = [];
  let start = 0;
  let graphemes: Intl.Segments | undefined;
  while (start + 512 < data.length) {
    const probe = start + 256;
    const bottom = rect(probe).bottom;
    const nextRow = (i: number) => {
      const { top, height } = rect(i);
      return top + height / 2 >= bottom;
    };
    let lo = probe,
      hi = probe + 1;
    while (hi < start + 512 && !nextRow(hi)) {
      lo = hi;
      hi += hi - probe;
    }
    if (nextRow(hi)) {
      while (hi - lo > 1) {
        const mid = (lo + hi) >>> 1;
        if (nextRow(mid)) hi = mid;
        else lo = mid;
      }
    } else {
      // One very wide unwrapped row also makes repeated range reads costly.
      const gap = data.slice(probe, hi).search(/\s/u);
      if (gap >= 0) hi = probe + gap + 1;
      else if (typeof Intl.Segmenter !== 'undefined') {
        graphemes ??= new Intl.Segmenter().segment(data);
        const cluster = graphemes.containing(hi);
        if (cluster) hi = cluster.index + cluster.segment.length;
      }
    }
    if (data.codePointAt(hi - 1)! > 0xffff) hi++;
    if (hi === data.length) break;
    rows.push(node.ownerDocument.createTextNode(data.slice(start, hi)));
    start = hi;
  }
  if (!start) return [node];
  rows.push(node.ownerDocument.createTextNode(data.slice(start)));
  node.replaceWith(...rows);
  return rows;
}

function glyphBoxes(probe: HTMLElement, x: number, y: number) {
  const doc = probe.ownerDocument;
  const walker = doc.createTreeWalker(probe, NodeFilter.SHOW_TEXT);
  const range = doc.createRange();
  const nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    if (text.length <= 1024) nodes.push(text);
    else {
      const chunks = splitRows(text, range);
      nodes.push(...chunks);
      walker.currentNode = chunks[chunks.length - 1];
    }
  }
  const glyphs: number[] = [];
  let base = 0;
  for (const node of nodes) {
    let start = 0;
    for (const char of node.data) {
      const end = start + char.length;
      if (char !== '\n' && char !== '\r') {
        range.setStart(node, start);
        range.setEnd(node, end);
        const rect = range.getBoundingClientRect();
        const left = pixel(rect.left + x);
        const top = pixel(rect.top + y);
        const right = pixel(rect.right + x);
        const bottom = pixel(rect.bottom + y);
        if (right > left && bottom > top) {
          if (
            left < -STUDIO_FIELD_SCROLL_LIMIT ||
            top < -STUDIO_FIELD_SCROLL_LIMIT ||
            right > STUDIO_FIELD_SCROLL_LIMIT ||
            bottom > STUDIO_FIELD_SCROLL_LIMIT
          )
            return;
          glyphs.push(base + start, left, top, right, bottom);
        }
      }
      start = end;
    }
    base += node.length;
  }
  return glyphs;
}

/** Measure in untransformed Stage pixels. A single inline box fragments at every
 * visual line, including soft wraps. Top-align its styled runs in the mirror so
 * a larger font increases the line height without shifting the probe's baseline. */
export function measureFieldLayout(
  field: HTMLElement,
  measureGlyphs = false,
): StudioFieldLayout | undefined {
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
  // Ordinary Cast text is centered in a grid. Styled Cast text wraps inside
  // a full-width grid item with its own leading and whitespace rules.
  const grid = style.display === 'grid';
  const item = grid && field.querySelector<HTMLElement>(':scope > .studio-stage-text-content');
  if (item) {
    const inner = getComputedStyle(item);
    copyFont(mirror, inner);
    mirror.style.whiteSpace = inner.whiteSpace;
    mirror.style.overflowWrap = inner.overflowWrap;
    probe.style.width = '100%';
    probe.style.minWidth = '0';
  }
  if (field instanceof HTMLTextAreaElement) {
    probe.textContent = text;
  } else {
    // The rich host and its paused preview use text nodes and inline runs.
    // Only copy text and typography, leaving selection and scroll untouched.
    for (const node of (item || field).childNodes) {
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
  if (!text || text.endsWith('\n') || (grid && !text.trim())) probe.append(doc.createElement('br'));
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
    const bounds = mirror.getBoundingClientRect();
    const lastLineHeight = Math.round(bounds.height - padding - lastOffset);
    if (!(lastLineHeight > 0) || lastLineHeight > STUDIO_FIELD_SCROLL_LIMIT) return;
    const layout = { lineTops, maxTop, height, lastLineHeight };
    if (!measureGlyphs) return layout;
    // Measure real glyph baselines only after the independent line probe.
    for (const run of probe.querySelectorAll('span')) run.style.verticalAlign = '';
    const widthPx = parseFloat(style.width) || field.offsetWidth;
    const heightPx = parseFloat(style.height) || field.offsetHeight;
    if (widthPx > STUDIO_FIELD_SCROLL_LIMIT || heightPx > STUDIO_FIELD_SCROLL_LIMIT) return;
    if (grid) {
      probe.querySelector('br')?.remove();
      Object.assign(mirror.style, {
        display: 'grid',
        justifyItems: style.justifyItems,
        alignItems: style.alignItems,
        height: heightPx - (field.offsetHeight - field.clientHeight) + 'px',
      });
    }
    const box = [
      pixel(widthPx),
      pixel(heightPx),
      field.clientLeft,
      field.clientTop,
      field.clientWidth,
      field.clientHeight,
    ];
    const glyphs = glyphBoxes(probe, field.clientLeft - bounds.left, field.clientTop - bounds.top);
    if (glyphs) return { ...layout, box, glyphs };
  } finally {
    mirror.remove();
  }
}
