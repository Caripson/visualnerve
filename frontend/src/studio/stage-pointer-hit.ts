import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';

/** Use the rendered rectangle as the hit area, including its transform, z order
 * and the Stage frame's CSS clip. During pointer capture the dispatched target
 * is the capture owner, so callers use elementFromPoint for the underlying hit. */
export function stagePointerHit(target: Element | null): HTMLElement | undefined {
  if (
    !target ||
    target.closest(
      '.react-flow__controls, .studio-stage-impulse, input, textarea, select, [data-stage-text-field], [contenteditable="true"]',
    )
  )
    return;
  const sprite = target.closest<HTMLElement>('[data-sprite-id]');
  if (sprite) return sprite.hasAttribute('data-stage-pointer-sprite') ? sprite : undefined;
  const canvas = target.closest<HTMLElement>('[data-stage-pointer-background]');
  if (!canvas) return;
  if (canvas.dataset.stageFrameMode === 'presentation' && !target.closest('[data-stage-frame]'))
    return;
  return canvas;
}

/** Only send indices, never the text itself. A transparent activation button may
 * cover the text, making caretPositionFromPoint report a different DOM node.
 * Probe ranges of the Cast text directly, narrowing to the glyph under the pointer. */
export function stagePointerTextHit(sprite: HTMLElement, x: number, y: number) {
  if (!sprite.hasAttribute('data-stage-pointer-text')) return;
  const content =
    sprite.querySelector('.studio-stage-text-content') ??
    sprite.querySelector('.studio-stage-shape');
  const label = content?.textContent;
  if (!content || !label || label.length > BEHAVIOR_LIMITS.studioPointerCoordinate) return;
  const walker = content.ownerDocument.createTreeWalker(content, NodeFilter.SHOW_TEXT);
  const angle = Number(sprite.dataset.stagePointerAngle ?? 0);
  let offset = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    const local = hitCharacter(text, x, y, angle);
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

function hitCharacter(text: Text, x: number, y: number, angle: number) {
  if (!text.length) return;
  const range = text.ownerDocument.createRange();
  if (!range.getClientRects) return;
  const sin = Math.sin(angle),
    cos = Math.cos(angle);
  // Range rectangles are axis-aligned even when the sprite rotates. A collapsed
  // caret in the same font gives the scaled glyph height without guessing the zoom.
  // Width + height scales by |sin| + |cos|, including at a 45 degree rotation.
  const factor = Math.abs(sin) + Math.abs(cos);
  let height = 0;
  if (angle) {
    range.setStart(text, 0);
    range.setEnd(text, 0);
    const caret = range.getClientRects()[0];
    if (caret) height = (caret.width + caret.height) / factor;
  }
  const contains = (rect: DOMRect) => {
    if (!(rect.left <= x && x < rect.right && rect.top <= y && y < rect.bottom)) return false;
    if (!height) return true;
    const dx = x - (rect.left + rect.right) / 2;
    const dy = y - (rect.top + rect.bottom) / 2;
    const width = (rect.width + rect.height) / factor - height;
    return (
      Math.abs(dx * cos + dy * sin) * 2 <= width && Math.abs(dy * cos - dx * sin) * 2 <= height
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
    const mid = (start + end) >>> 1;
    if (hits(start, mid)) end = mid;
    else start = mid;
  }
  if (/\s/.test(text.data[start]) || !hits(start, end)) return;
  return start;
}
