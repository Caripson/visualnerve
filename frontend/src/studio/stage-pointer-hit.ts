import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import { isStudioTextOffset } from '../behaviors/text-runs';
import { isSpriteEdgeOn, spriteMatrix, type SpriteMatrix } from './sprite-registration';
import { inverseQuad } from './sprite-quad';
import type { SpriteQuad } from './document';
import type { StudioFieldSnapshot } from './field-runtime';

/** Use the rendered sprite as the hit area, including Matte, transform, z order
 * and the Stage frame's CSS clip. During pointer capture the dispatched target
 * is the capture owner, so callers use elementFromPoint for the underlying hit. */
export function stagePointerSurface(target: Element | null): HTMLElement | 'letterbox' | undefined {
  const field = target?.closest<HTMLElement>('[data-stage-text-field]');
  if (field) {
    // Only the active editor can opt in. Its wrapper must not receive the
    // touch-action:none or pointer capture used by ordinary pointer sprites.
    const sprite = field.closest<HTMLElement>('[data-stage-field-pointer][data-sprite-id]');
    if (
      sprite &&
      sprite.dataset.spriteId === field.dataset.stageTextField &&
      !field.matches(':disabled,[aria-disabled="true"]')
    )
      return sprite;
    return;
  }
  if (
    !target ||
    target.closest(
      '.react-flow__controls, .studio-stage-impulse, input, textarea, select, [contenteditable="true"]',
    )
  )
    return;
  const sprite = target.closest<HTMLElement>('[data-sprite-id]');
  if (sprite) return sprite.hasAttribute('data-stage-pointer-sprite') ? sprite : undefined;
  const canvas = target.closest<HTMLElement>('[data-stage-pointer-background]');
  if (!canvas) return;
  if (canvas.dataset.stageFrameMode === 'presentation' && !target.closest('[data-stage-frame]'))
    return 'letterbox';
  return canvas;
}

export function stagePointerHit(target: Element | null): HTMLElement | undefined {
  const surface = stagePointerSurface(target);
  return surface === 'letterbox' ? undefined : surface;
}

/** Only send indices, never the text itself. A transparent activation button may
 * cover the text, making caretPositionFromPoint report a different DOM node.
 * Probe ranges of the Cast text directly, narrowing to the glyph under the pointer. */
export function stagePointerTextHit(
  sprite: HTMLElement,
  x: number,
  y: number,
  fields?: StudioFieldSnapshot,
) {
  if (!sprite.hasAttribute('data-stage-pointer-text')) return;
  if (sprite.hasAttribute('data-stage-field-pointer')) {
    const field = sprite.querySelector<HTMLElement>('[data-stage-text-field]');
    if (
      !field ||
      !fields ||
      fields.focus === 'disabled' ||
      field.hasAttribute('data-stage-composing')
    )
      return;
    const value = fields.values.find(({ spriteId }) => spriteId === sprite.dataset.spriteId);
    const label = field instanceof HTMLTextAreaElement ? field.value : field.textContent;
    if (!label || value?.text !== label || value.editable === false) return;
    const mirror = field instanceof HTMLTextAreaElement ? textareaMirror(field) : undefined;
    try {
      const hit = measureText(sprite, mirror ?? field, label, x, y);
      return hit && { ...hit, observedRevision: fields.revision };
    } finally {
      mirror?.remove();
    }
  }
  const content =
    sprite.querySelector('.studio-stage-text-content') ??
    sprite.querySelector('.studio-stage-shape');
  const label = content?.textContent;
  if (content && label) return measureText(sprite, content, label, x, y);
}

/** Ranges cannot address textarea.value. Match the textarea's scrolled padding
 * box inside its positioned sprite so Stage zoom, flips and deformations apply
 * to the measured glyphs too. clientWidth excludes any vertical scrollbar. */
function textareaMirror(field: HTMLTextAreaElement) {
  const style = getComputedStyle(field);
  // Stage fields use border-box sizing. Restore the subpixel part rounded off
  // by clientWidth or one glyph can wrap onto the wrong line after a resize.
  const width = parseFloat(style.width) || field.offsetWidth;
  const paddingWidth = width - (field.offsetWidth - field.clientWidth);
  const mirror = field.ownerDocument.createElement('div');
  mirror.setAttribute('aria-hidden', 'true');
  mirror.inert = true;
  Object.assign(mirror.style, {
    position: 'absolute',
    visibility: 'hidden',
    pointerEvents: 'none',
    boxSizing: 'border-box',
    left: field.offsetLeft + field.clientLeft - field.scrollLeft + 'px',
    top: field.offsetTop + field.clientTop - field.scrollTop + 'px',
    width: paddingWidth + 'px',
    padding: style.padding,
    fontFamily: style.fontFamily,
    fontStyle: style.fontStyle,
    fontWeight: style.fontWeight,
    fontSize: style.fontSize,
    lineHeight: style.lineHeight,
    letterSpacing: style.letterSpacing,
    wordSpacing: style.wordSpacing,
    textAlign: style.textAlign,
    textIndent: style.textIndent,
    textTransform: style.textTransform,
    direction: style.direction,
    tabSize: style.tabSize,
    whiteSpace: style.whiteSpace,
    overflowWrap: style.overflowWrap,
    wordBreak: style.wordBreak,
  });
  mirror.textContent = field.value;
  field.after(mirror);
  return mirror;
}

function measureText(sprite: HTMLElement, content: Element, label: string, x: number, y: number) {
  if (label.length > BEHAVIOR_LIMITS.studioPointerCoordinate) return;
  const rotationRad = Number(sprite.dataset.stagePointerAngle ?? 0);
  const skewDeg = Number(sprite.dataset.stagePointerSkew ?? 0);
  if (isSpriteEdgeOn({ skewDeg })) return;
  const transform = sprite.style.transform;
  if (transform.startsWith('matrix3d(')) {
    const point = unprojectTextPoint(sprite, x, y);
    if (!point) return;
    // A DOM Range exposes axis-aligned bounds only. For perspective, a
    // caret's scale changes along the line. Measure the original glyphs at
    // the inverse point, retaining Stage zoom and restoring before paint.
    try {
      sprite.style.transform = 'matrix(1,0,0,1,0,0)';
      const rect = sprite.getBoundingClientRect();
      return textAt(
        content,
        label,
        rect.left + point.x * rect.width,
        rect.top + point.y * rect.height,
        spriteMatrix({ rotationRad: 0 }),
      );
    } finally {
      sprite.style.transform = transform;
    }
  }
  // A flip reverses an axis without changing the centered glyph hit area.
  // The actual glyph centers already reflect that reversal in the DOM.
  return textAt(content, label, x, y, spriteMatrix({ rotationRad, skewDeg }));
}

function unprojectTextPoint(sprite: HTMLElement, x: number, y: number) {
  const matrix = new DOMMatrixReadOnly(sprite.style.transform);
  const style = getComputedStyle(sprite);
  const w = parseFloat(style.width) / 2,
    h = parseFloat(style.height) / 2;
  const corner = (x: number, y: number) => {
    const p = matrix.transformPoint({ x, y });
    return { x: p.x / p.w, y: p.y / p.w };
  };
  const points: SpriteQuad = [corner(-w, -h), corner(w, -h), corner(w, h), corner(-w, h)];
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const rect = sprite.getBoundingClientRect();
  const left = Math.min(...xs),
    top = Math.min(...ys);
  const point = inverseQuad(points, {
    x: left + ((x - rect.left) / rect.width) * (Math.max(...xs) - left),
    y: top + ((y - rect.top) / rect.height) * (Math.max(...ys) - top),
  });
  if (point && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1) return point;
}

function textAt(content: Element, label: string, x: number, y: number, matrix: SpriteMatrix) {
  const walker = content.ownerDocument.createTreeWalker(content, NodeFilter.SHOW_TEXT);
  let offset = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    const local = hitCharacter(text, x, y, matrix);
    if (local !== undefined) {
      const charIndex = offset + local + 1;
      // Director's mouseLine counts explicit breaks, independent of wrapping or zoom.
      // Count over the entire prefix so style boundaries never split words.
      const prefix = label.slice(0, charIndex);
      return {
        charIndex,
        wordIndex: prefix.match(/\S+/g)!.length,
        lineIndex: 1 + (prefix.match(/\r\n?|\n/g)?.length ?? 0),
      };
    }
    offset += text.length;
  }
}

function hitCharacter(text: Text, x: number, y: number, { a, b, c, d }: SpriteMatrix) {
  if (!text.length) return;
  const range = text.ownerDocument.createRange();
  if (!range.getClientRects) return;
  // Range rectangles bound the projected text, not its individual slanted edges.
  // Measure a collapsed caret to recover the height at the current zoom, even
  // at 45 degrees where the two rectangle dimensions alone are ambiguous.
  const oblique = (b !== 0 || c !== 0) && (a !== 0 || d !== 0);
  const horizontal = Math.abs(a) + Math.abs(b);
  const vertical = Math.abs(c) + Math.abs(d);
  const determinant = Math.abs(a * d - b * c);
  const projectedDet = Math.abs(a * d) - Math.abs(b * c);
  let caretHeight = 0;
  if (oblique) {
    range.setStart(text, 0);
    range.setEnd(text, 0);
    const caret = range.getClientRects()[0];
    if (caret) caretHeight = (caret.width + caret.height) / vertical;
  }
  const contains = (rect: DOMRect) => {
    if (!(rect.left <= x && x < rect.right && rect.top <= y && y < rect.bottom)) return false;
    if (!oblique) return true;
    const height =
      caretHeight ||
      (Math.abs(projectedDet) > 1e-6
        ? (Math.abs(a) * rect.height - Math.abs(b) * rect.width) / projectedDet
        : 0);
    if (height <= 0) return true;
    const dx = x - (rect.left + rect.right) / 2;
    const dy = y - (rect.top + rect.bottom) / 2;
    const width = (rect.width + rect.height - height * vertical) / horizontal;
    return (
      Math.abs(dx * d - dy * c) * 2 <= width * determinant &&
      Math.abs(dy * a - dx * b) * 2 <= height * determinant
    );
  };
  const hits = (start: number, end: number) => {
    range.setStart(text, start);
    range.setEnd(text, end);
    return [...range.getClientRects()].some(contains);
  };
  if (!hits(0, text.length)) return;
  let start = 0;
  let end = text.length;
  while (end - start > 1) {
    let mid = (start + end) >>> 1;
    // Keep probes on UTF-16 code point boundaries. A hit anywhere on a
    // surrogate pair reports the position of its first unit.
    if (!isStudioTextOffset(text.data, mid)) {
      if (end - start === 2) break;
      mid++;
    }
    if (hits(start, mid)) end = mid;
    else start = mid;
  }
  if (/\s/.test(text.data[start]) || !hits(start, end)) return;
  return start;
}
