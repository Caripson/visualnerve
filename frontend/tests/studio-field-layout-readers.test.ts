import { expect, it } from 'vitest';
import { fieldLayoutMetric as metric, isStudioFieldLayout } from '../src/behaviors/field-layout';
import { isStudioFieldScrollIntent } from '../src/studio/field-scroll';

const short = { lineTops: [0, 28, 70], height: 140, maxTop: 0, lastLineHeight: 24 };
const tall = { ...short, height: 40, maxTop: 54 };

it.each([short, tall])(
  'maps every measured pixel to its one-based visual row regardless of page size',
  (layout) => {
    expect(metric('lineCount', layout)).toBe(3);
    expect(metric('pageHeight', layout)).toBe(layout.height);
    for (const [index, top] of layout.lineTops.entries()) {
      const n = index + 1;
      const h = [28, 42, 24][index];
      expect(metric('linePosToLocV', layout, n)).toBe(top);
      expect(metric('lineHeight', layout, n)).toBe(h);
      for (let y = top; y < top + h; y++) expect(metric('locVToLinePos', layout, y)).toBe(n);
    }
    for (const y of [-1, 94, 140, 8000000]) expect(metric('locVToLinePos', layout, y)).toBe(0);
    for (const n of [-1, 0, 4]) {
      expect(metric('lineHeight', layout, n)).toBe(0);
      expect(metric('linePosToLocV', layout, n)).toBe(-1);
    }
  },
);

it('does not count the unused part of an older measurement as text', () => {
  const { lineTops, height, maxTop } = short;
  const legacy = { lineTops, height, maxTop };
  expect(metric('lineHeight', legacy, 2)).toBe(42);
  expect(metric('lineHeight', legacy, 3)).toBe(0);
  expect(metric('locVToLinePos', legacy, 70)).toBe(3);
  expect(metric('locVToLinePos', legacy, 71)).toBe(0);
  expect(metric('lineHeight', { lineTops, height: 40, maxTop: 54 }, 3)).toBe(24);
  expect(metric('linePosToLocV', undefined, 1)).toBe(-1);
  for (const name of ['pageHeight', 'lineCount', 'lineHeight', 'locVToLinePos'])
    expect(metric(name, undefined, 1)).toBe(0);
});

it('requires an own, positive bounded last row height on new measurements', () => {
  const control = {
    kind: 'stage-field-scroll',
    spriteId: 'a',
    observedRevision: 0,
    scrollRevision: 0,
    top: 0,
  };
  expect(isStudioFieldScrollIntent({ ...control, layout: short })).toBe(true);
  for (const lastLineHeight of [undefined, null, -1, 0, 1.1, NaN, '20', 8000001]) {
    const layout = { ...short, lastLineHeight };
    expect(isStudioFieldLayout(layout)).toBe(false);
    expect(isStudioFieldScrollIntent({ ...control, layout })).toBe(false);
  }
  const inherited = Object.assign(Object.create({ lastLineHeight: 1 }), {
    lineTops: [0],
    height: 20,
    maxTop: 0,
  });
  expect(isStudioFieldLayout(inherited)).toBe(false);
  expect(isStudioFieldLayout({ ...short, extra: 3 })).toBe(false);
});

it('finds the start and end of long text in a one-pixel viewport', () => {
  const layout = {
    lineTops: Array.from({ length: 16_385 }, (_, i) => i * 24),
    height: 1,
    maxTop: 16_385 * 24 - 1,
    lastLineHeight: 24,
  };
  expect(isStudioFieldLayout(layout)).toBe(true);
  expect(metric('locVToLinePos', layout, 0)).toBe(1);
  expect(metric('locVToLinePos', layout, layout.maxTop)).toBe(16_385);
  expect(metric('locVToLinePos', layout, layout.maxTop + 1)).toBe(0);
});
