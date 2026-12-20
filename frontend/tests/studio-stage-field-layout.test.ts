import { afterEach, expect, it, vi } from 'vitest';
import { BEHAVIOR_LIMITS, STUDIO_FIELD_SCROLL_LIMIT } from '../src/behaviors/language-contract';
import { measureFieldLayout } from '../src/studio/stage-field-layout';

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function field<T extends HTMLElement>(element: T, clientHeight = 90, scrollHeight = 180) {
  element.style.cssText =
    'width:223.25px; padding:6px 8px; font-size:20px; line-height:28px; white-space:pre-wrap; overflow-wrap:anywhere';
  Object.defineProperties(element, {
    offsetWidth: { value: 223 },
    offsetHeight: { value: clientHeight + 2 },
    clientLeft: { value: 1 },
    clientTop: { value: 1 },
    clientWidth: { value: 206 },
    clientHeight: { value: clientHeight },
    scrollHeight: { value: scrollHeight },
  });
  document.body.append(element);
  return element;
}

function glyphRanges(measure: (range: Range) => DOMRect) {
  const create = document.createRange.bind(document);
  return vi.spyOn(document, 'createRange').mockImplementation(() => {
    const range = create();
    range.getBoundingClientRect = () => measure(range);
    return range;
  });
}

it('only measures glyphs on request, preserving visible spaces and UTF-16 offsets', () => {
  const editor = field(document.createElement('textarea'));
  editor.style.height = '92.25px';
  editor.style.transform = 'scale(2) rotate(25deg)';
  editor.value = 'A 🪐\n\u200bB';
  editor.scrollTop = 42;
  editor.setSelectionRange(2, 4);
  fragments([9, 37], 56);
  const chars: string[] = [];
  const ranges = glyphRanges((range) => {
    const char = range.toString();
    chars.push(char);
    // The mirror already includes padding, but excludes the native border.
    return new DOMRect(
      8.012 + 10 * range.startOffset,
      char === 'B' ? 37 : 9,
      char === '\u200b' ? 0 : 10,
      23,
    );
  });
  const rows = measureFieldLayout(editor);
  expect(rows).not.toHaveProperty('glyphs');
  expect(rows).not.toHaveProperty('box');
  expect(ranges).not.toHaveBeenCalled();
  const layout = measureFieldLayout(editor, true);
  expect(layout).toMatchObject(rows!);
  expect(layout?.box).toEqual([223.25, 92.25, 1, 1, 206, 90]);
  expect(chars).toEqual(['A', ' ', '🪐', '\u200b', 'B']);
  expect(layout?.glyphs).toEqual(
    [
      [0, 9.015625, 10, 19.015625, 33],
      [1, 19.015625, 10, 29.015625, 33],
      [2, 29.015625, 10, 39.015625, 33],
      [6, 69.015625, 38, 79.015625, 61],
    ].flat(),
  );
  expect([editor.selectionStart, editor.selectionEnd, editor.scrollTop]).toEqual([2, 4, 42]);
});

it.each(['rich', 'grid'])('measures %s glyphs at natural baselines across styled runs', (mode) => {
  const host = field(document.createElement('div'));
  const text = 'a<span style="font-size:40px;line-height:56px">🪐</span>b';
  if (mode === 'grid') {
    host.style.cssText += ';display:grid;align-items:center;justify-items:center';
    host.innerHTML = '<span class="studio-stage-text-content">' + text + '</span>';
  } else host.innerHTML = text;
  const before = host.innerHTML;
  fragments([9], 56);
  glyphRanges((range) => {
    const parent = range.startContainer.parentElement!;
    const tall = range.toString() === '🪐';
    if (tall) {
      expect(parent.style.fontSize).toBe('40px');
      expect(parent.style.verticalAlign).toBe('');
    }
    if (mode === 'grid') {
      const mirror = parent.closest<HTMLElement>('[aria-hidden="true"]')!;
      expect(mirror.style).toMatchObject({ display: 'grid', alignItems: 'center', height: '90px' });
      expect((mirror.firstChild as HTMLElement).style.width).toBe('100%');
    }
    return tall
      ? new DOMRect(30, 8, 36, 45)
      : new DOMRect(range.toString() === 'a' ? 18 : 66, 29, 12, 23);
  });
  expect(measureFieldLayout(host, true)?.glyphs).toEqual(
    [
      [0, 19, 30, 31, 53],
      [1, 31, 9, 67, 54],
      [3, 67, 30, 79, 53],
    ].flat(),
  );
  expect(host.innerHTML).toBe(before);
});

it('keeps an empty point map when there are no rendered characters', () => {
  const host = field(document.createElement('div'));
  fragments([9], 28);
  expect(measureFieldLayout(host, true)?.glyphs).toEqual([]);
  host.textContent = '\r\n';
  expect(measureFieldLayout(host, true)?.glyphs).toEqual([]);
});

it('subdivides long mirror nodes on row boundaries without splitting surrogate pairs', () => {
  const host = field(document.createElement('div'));
  host.textContent = 'x' + '🪐'.repeat(800);
  const nodes = new Set<Node>();
  const pieces = new Set<string>();
  fragments([9], 28);
  glyphRanges((range) => {
    nodes.add(range.startContainer);
    pieces.add(range.toString());
    const i = range.startOffset;
    return new DOMRect(i % 40, Math.floor(i / 40) * 28, 1, 25);
  });
  const result = measureFieldLayout(host, true)!;
  expect(nodes.size).toBeGreaterThan(1);
  expect(pieces).toEqual(new Set(['x', '🪐']));
  expect(result.glyphs?.filter((_, i) => i % 5 === 0)).toEqual([
    0,
    ...Array.from({ length: 800 }, (_, i) => 1 + 2 * i),
  ]);
  expect(host.childNodes).toHaveLength(1);
});

it('bounds probes of a single wide line and omits oversized coordinates', () => {
  const host = field(document.createElement('div'));
  host.textContent = 'x'.repeat(511) + '🪐'.repeat(300) + ' word '.repeat(100);
  fragments([9], 28);
  const pieces = new Set<string>();
  const sizes = new Set<number>();
  let x = 8;
  glyphRanges((range) => {
    pieces.add(range.toString());
    if (range.startOffset === 0) sizes.add((range.startContainer as Text).length);
    return new DOMRect(x, 9, 10, 23);
  });
  const result = measureFieldLayout(host, true);
  expect(result?.glyphs).toHaveLength((511 + 300 + 600) * 5);
  expect(pieces).toContain('🪐');
  expect(
    [...pieces].every((value) => Array.from(value).length === 1 && !/[\ud800-\udfff]/u.test(value)),
  ).toBe(true);
  expect(Math.max(...sizes)).toBeLessThan(600);
  x = STUDIO_FIELD_SCROLL_LIMIT;
  expect(measureFieldLayout(host, true)).toBeUndefined();
  host.style.width = STUDIO_FIELD_SCROLL_LIMIT + 1 + 'px';
  expect(measureFieldLayout(host, true)).toBeUndefined();
  expect(document.body.children).toHaveLength(1);
});

// jsdom has no layout engine. Supply the fragments a browser returns, including
// multiple boxes for a single row and fractional positions for wrapped rows.
function fragments(tops: number[], contentHeight: number, inspect?: (probe: HTMLElement) => void) {
  return vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (
    this: HTMLElement,
  ) {
    this.parentElement!.getBoundingClientRect = () => new DOMRect(0, 0, 206, contentHeight + 12);
    inspect?.(this);
    return tops.map((top) => new DOMRect(14, top, 120, 23)) as unknown as DOMRectList;
  });
}

it('measures the current textarea value independently of sprite transform, caret and scroll', () => {
  const editor = field(document.createElement('textarea'));
  editor.defaultValue = 'Original';
  editor.value = 'New text with a soft wrap\n\nLast\n';
  editor.style.transform = 'rotate(15deg) scale(2)';
  editor.focus();
  editor.setSelectionRange(4, 8);
  editor.scrollTop = 73;
  const boxes = fragments([9.25, 9.25, 35.8, 62.4, 89.1, 89.1, 115.65], 133.2, (probe) => {
    const mirror = probe.parentElement!;
    expect(mirror.parentElement).toBe(document.body);
    expect(mirror).toHaveAttribute('aria-hidden', 'true');
    expect(mirror.inert).toBe(true);
    expect(mirror.style).toMatchObject({
      position: 'fixed',
      visibility: 'hidden',
      width: '206.25px',
      transform: '',
      padding: '6px 8px',
      fontSize: '20px',
      lineHeight: '1.4',
      whiteSpace: 'pre-wrap',
    });
    expect(probe.textContent).toBe(editor.value);
    expect(probe.lastChild).toBeInstanceOf(HTMLBRElement);
  });
  expect(measureFieldLayout(editor)).toEqual({
    lineTops: [0, 27, 53, 80, 106],
    maxTop: 90,
    height: 78,
    lastLineHeight: 27,
  });
  expect(boxes).toHaveBeenCalledTimes(1);
  expect(document.body.children).toHaveLength(1);
  expect(editor).toHaveFocus();
  expect([editor.selectionStart, editor.selectionEnd, editor.scrollTop]).toEqual([4, 8, 73]);
});

it.each(['rich', 'preview'])('measures the same mixed-height rows on a %s surface', (mode) => {
  const host = field(document.createElement('div'));
  if (mode === 'rich') host.contentEditable = 'true';
  else host.dataset.stageFieldPreview = 'story';
  host.innerHTML =
    'Before\n<span style="font-size:40px;line-height:56px;font-style:italic">Tall</span>\nAfter\n<br>';
  const selection = document.getSelection()!;
  selection.selectAllChildren(host.querySelector('span')!);
  const before = host.innerHTML;
  fragments([9, 37, 93, 121], 140, (probe) => {
    expect(probe.querySelector('span')?.style).toMatchObject({
      fontSize: '40px',
      lineHeight: '1.4',
      fontStyle: 'italic',
      verticalAlign: 'top',
    });
    expect(probe.querySelectorAll('br')).toHaveLength(1);
    expect(probe.textContent).toBe(host.textContent);
  });
  expect(measureFieldLayout(host)).toMatchObject({
    lineTops: [0, 28, 84, 112],
    lastLineHeight: 28,
  });
  expect(host.innerHTML).toBe(before);
  expect(selection.toString()).toBe('Tall');
  expect(document.body.children).toHaveLength(1);
});

it.each([
  ['', true],
  ['  \t  ', false],
] as const)(
  'measures one blank row for %j even if the viewport is shorter',
  (value, needsBreak) => {
    const editor = field(document.createElement('textarea'), 18, 18);
    editor.value = value;
    fragments([9], 28, (probe) => {
      expect(probe.textContent).toBe(value);
      expect(probe.lastChild instanceof HTMLBRElement).toBe(needsBreak);
    });
    expect(measureFieldLayout(editor)).toEqual({
      lineTops: [0],
      height: 6,
      maxTop: 0,
      lastLineHeight: 28,
    });
  },
);

it.each([28, 156])('measures a mixed final row regardless of a %i px viewport', (height) => {
  const host = field(document.createElement('div'), height + 12, Math.max(height, 84) + 12);
  host.innerHTML = 'Before\nA<span style="font-size:40px;line-height:56px">Tall</span> word';
  fragments([9, 37, 37], 84);
  expect(measureFieldLayout(host)).toEqual({
    lineTops: [0, 28],
    height,
    maxTop: Math.max(0, 84 - height),
    lastLineHeight: 56,
  });
});

it('rounds only after subtracting the fractional final row offset', () => {
  const editor = field(document.createElement('textarea'), 150, 150);
  editor.value = 'First\nLast';
  fragments([11.25, 39.85], 57.4);
  expect(measureFieldLayout(editor)).toEqual({
    lineTops: [0, 29],
    height: 138,
    maxTop: 0,
    lastLineHeight: 29,
  });
});

it('skips hidden, composing and oversized fields', () => {
  const editor = field(document.createElement('textarea'));
  const boxes = fragments([], 0);
  expect(measureFieldLayout(document.createElement('textarea'))).toBeUndefined();
  editor.value = 'pending';
  editor.dataset.stageComposing = 'true';
  expect(measureFieldLayout(editor)).toBeUndefined();
  delete editor.dataset.stageComposing;
  editor.value = 'a'.repeat(BEHAVIOR_LIMITS.sourceLength + 1);
  expect(measureFieldLayout(editor)).toBeUndefined();
  expect(boxes).not.toHaveBeenCalled();
});

it('omits blank rows beyond the scrollable extent of the native field', () => {
  const editor = field(document.createElement('textarea'));
  editor.value = '\n\n\n';
  fragments([9, 65, 121, 177], 224);
  expect(measureFieldLayout(editor)).toMatchObject({ lineTops: [0, 56, 112], lastLineHeight: 56 });
});

it.each([0, NaN, STUDIO_FIELD_SCROLL_LIMIT + 1])(
  'rejects invalid final row heights of %i',
  (height) => {
    const editor = field(document.createElement('textarea'));
    fragments([9], height);
    expect(measureFieldLayout(editor)).toBeUndefined();
    expect(document.body.children).toHaveLength(1);
  },
);

it.each([[], [0, STUDIO_FIELD_SCROLL_LIMIT + 1]])(
  'removes the mirror if a layout cannot be reported',
  (...tops) => {
    const editor = field(document.createElement('textarea'));
    editor.value = 'First\nLast';
    fragments(tops, 56);
    expect(measureFieldLayout(editor)).toBeUndefined();
    expect(document.body.children).toHaveLength(1);
  },
);
