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
    clientWidth: { value: 206 },
    clientHeight: { value: clientHeight },
    scrollHeight: { value: scrollHeight },
  });
  document.body.append(element);
  return element;
}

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
