import { describe, expect, it } from 'vitest';
import {
  BEHAVIOR_LIMITS,
  STUDIO_FIELD_SCROLL_LIMIT as limit,
} from '../src/behaviors/language-contract';
import type { StudioFieldLayout, StudioFieldScrollIntent } from '../src/simulation/protocol';
import { FieldViewport, isStudioFieldScrollIntent, scrollField } from '../src/studio/field-scroll';

const layout: StudioFieldLayout = {
  lineTops: [0, 12, 30, 61, 72, 148, 165, 170, 230],
  height: 30,
  maxTop: 234,
};
const sample: StudioFieldScrollIntent = {
  kind: 'stage-field-scroll',
  spriteId: 'news',
  top: 0,
  observedRevision: 0,
  scrollRevision: 0,
};

// Walk the rows one screen at a time, independently of the binary search and
// the shortcut for multiple pages within a single oversized row.
function onePage(top: number, down: boolean, { lineTops, height, maxTop }: StudioFieldLayout) {
  if (down) {
    const bottom = top + height;
    if (bottom >= maxTop) return maxTop;
    const rows = lineTops.filter((row) => row > top && row <= bottom);
    return rows.at(-1) ?? bottom;
  }
  const start = top - height;
  if (start <= 0) return 0;
  return lineTops.find((row) => row >= start && row < top) ?? start;
}

describe('Stage field scroll positions', () => {
  it('moves from a partial row to the next start or back to its own start', () => {
    const line = (top: number, amount: number) =>
      scrollField(top, { kind: 'scrollByLine', amount }, layout);
    expect(line(13, 1)).toBe(30);
    expect(line(13, -1)).toBe(12);
    expect(line(12, -1)).toBe(0);
    expect(line(30, 2)).toBe(72);
    expect(line(147, -2)).toBe(61);
    expect(line(230, 1)).toBe(234);
    expect(line(234, -1)).toBe(230);
    expect(line(37, 0)).toBe(37);
    expect(line(30, -limit)).toBe(0);
    expect(line(30, limit)).toBe(234);
    const clipped = { height: 30, lineTops: [0, 12], maxTop: 7 };
    expect(scrollField(0, { kind: 'scrollByLine', amount: 1 }, clipped)).toBe(7);
  });

  it('places a pixel offset exactly between rows and clamps both edges', () => {
    const pixels = (amount: number) => scrollField(135, { kind: 'setScrollTop', amount }, layout);
    expect(pixels(39)).toBe(39);
    expect(pixels(-limit)).toBe(0);
    expect(pixels(limit)).toBe(234);
    expect(pixels(0)).toBe(0);
  });

  it('keeps content that already fits at the top', () => {
    const short = { lineTops: [0, 22], height: 60, maxTop: 0 };
    for (const kind of ['scrollByLine', 'scrollByPage', 'setScrollTop'] as const) {
      for (const amount of [-limit, -1, 0, 1, limit])
        expect(scrollField(0, { kind, amount }, short)).toBe(0);
    }
  });

  it('fits complete lines, steps inside a tall line and stops at the last partial page', () => {
    const page = (top: number, amount: number) =>
      scrollField(top, { kind: 'scrollByPage', amount }, layout);
    expect(page(0, 1)).toBe(30);
    expect(page(61, 1)).toBe(72);
    expect(page(72, 1)).toBe(102);
    expect(page(72, 3)).toBe(148);
    expect(page(148, -2)).toBe(88);
    expect(page(148, -3)).toBe(61);
    expect(page(209, 1)).toBe(234);
    expect(page(234, -1)).toBe(230);
    expect(page(17, -1)).toBe(0);
    expect(page(17, 0)).toBe(17);
  });

  it.each([1, 16, 30, 42, 72, 123])(
    'matches repeated page steps with a %i px viewport at every offset',
    (height) => {
      const view = { ...layout, height, maxTop: 264 - height };
      for (const down of [true, false]) {
        for (let top = 0; top <= view.maxTop; top++) {
          let expected = top;
          const results: number[] = [];
          const references: number[] = [];
          for (let step = 1; step <= 12; step++) {
            expected = onePage(expected, down, view);
            references.push(expected);
            results.push(
              scrollField(top, { kind: 'scrollByPage', amount: down ? step : -step }, view),
            );
          }
          expect(results, 'Starting at ' + top + ' px, moving ' + (down ? 'down' : 'up')).toEqual(
            references,
          );
        }
      }
    },
  );

  it('can traverse eight million one-pixel pages of a single tall row in both directions', () => {
    const tall = { lineTops: [0], height: 1, maxTop: limit };
    const page = (top: number, amount: number) =>
      scrollField(top, { kind: 'scrollByPage', amount }, tall);
    expect(page(0, 8_000_000)).toBe(limit);
    expect(page(limit, -8_000_000)).toBe(0);
    expect(page(19, limit - 24)).toBe(limit - 5);
    expect(page(limit - 19, 24 - limit)).toBe(5);
    expect(page(19, limit)).toBe(limit);
    expect(page(19, -limit)).toBe(0);
  });
});

describe('Recorded field geometry', () => {
  it('accepts a measured layout or a position alone at the documented limits', () => {
    expect(
      isStudioFieldScrollIntent({ ...sample, top: limit, scrollRevision: Number.MAX_SAFE_INTEGER }),
    ).toBe(true);
    const lineTops = Array.from({ length: BEHAVIOR_LIMITS.sourceLength + 1 }, (_, i) => i);
    expect(
      isStudioFieldScrollIntent({ ...sample, layout: { lineTops, height: limit, maxTop: 0 } }),
    ).toBe(true);
    expect(
      isStudioFieldScrollIntent({
        ...sample,
        top: limit,
        layout: { lineTops: [0, limit], height: 1, maxTop: limit },
      }),
    ).toBe(true);
    expect(isStudioFieldScrollIntent({ ...sample, top: layout.maxTop, layout })).toBe(true);
    expect(isStudioFieldScrollIntent({ ...sample, top: layout.maxTop + 1, layout })).toBe(false);
  });

  it('rejects invalid IDs, unknown keys and missing or inherited properties', () => {
    for (const spriteId of [
      '',
      ' ',
      'score',
      'disabled',
      'a\nb',
      'x'.repeat(BEHAVIOR_LIMITS.sourceLength + 1),
      1,
    ])
      expect(isStudioFieldScrollIntent({ ...sample, spriteId })).toBe(false);
    for (const value of [
      null,
      [],
      {},
      'bad',
      { ...sample, kind: 'stage-field' },
      { ...sample, text: 'extra' },
      Object.create(sample),
      Object.assign(Object.create({ layout: { lineTops: [999] } }), sample),
    ])
      expect(isStudioFieldScrollIntent(value)).toBe(false);
    for (const key of Object.keys(sample)) {
      const missing: Record<string, unknown> = { ...sample };
      delete missing[key];
      expect(isStudioFieldScrollIntent(missing)).toBe(false);
    }
  });

  it('requires safe nonnegative integer revisions and bounded pixel observations', () => {
    for (const bad of [
      null,
      undefined,
      -1,
      0.25,
      NaN,
      Infinity,
      Number.MAX_SAFE_INTEGER + 1,
      '12',
    ]) {
      for (const key of ['observedRevision', 'scrollRevision', 'top'])
        expect(isStudioFieldScrollIntent({ ...sample, [key]: bad })).toBe(false);
      for (const key of ['maxTop', 'height'])
        expect(isStudioFieldScrollIntent({ ...sample, layout: { ...layout, [key]: bad } })).toBe(
          false,
        );
    }
    expect(isStudioFieldScrollIntent({ ...sample, top: limit + 1 })).toBe(false);
    for (const key of ['maxTop', 'height'])
      expect(
        isStudioFieldScrollIntent({ ...sample, layout: { ...layout, [key]: limit + 1 } }),
      ).toBe(false);
  });

  it('requires a dense, strictly increasing list starting at zero and ending inside the content', () => {
    for (const lineTops of [
      null,
      {},
      [],
      [1],
      [0, -1],
      [0, 0],
      [0, 19, 18],
      [0, '6'],
      [0, 0.5],
      [0, NaN],
      [0, Infinity],
      [0, layout.maxTop + layout.height],
      Object.assign(Array(3), { 0: 0, 2: 20 }),
      Object.setPrototypeOf(Object.assign([0, , 20], { extra: true }), { 1: 10 }),
    ])
      expect(isStudioFieldScrollIntent({ ...sample, layout: { ...layout, lineTops } })).toBe(false);
    for (const invalid of [
      null,
      undefined,
      [],
      {},
      { ...layout, height: 0 },
      { ...layout, extra: true },
      { height: limit, maxTop: limit, lineTops: [0, limit + 1] },
      {
        height: limit,
        maxTop: 0,
        lineTops: Array.from({ length: BEHAVIOR_LIMITS.sourceLength + 2 }, (_, i) => i),
      },
    ])
      expect(isStudioFieldScrollIntent({ ...sample, layout: invalid })).toBe(false);
  });
});

describe('Per-placement viewport', () => {
  it('applies early commands once in order, then changes page size without reapplying them', () => {
    const view = new FieldViewport();
    view.move({ kind: 'scrollByPage', amount: 1 });
    view.move({ kind: 'scrollByLine', amount: 1 });
    expect(view.top).toBe(0);
    view.observe({ ...sample, top: 12, layout });
    expect(view.top).toBe(61);
    expect(view.revision).toBe(1);
    const resized = { ...layout, height: 78, maxTop: 186 };
    view.observe({ ...sample, top: view.top, scrollRevision: view.revision, layout: resized });
    expect(view.top).toBe(61);
    expect(view.replayProjection()).toEqual([resized, []]);
    view.observe({ ...sample, top: 72, scrollRevision: view.revision });
    expect(view.revision).toBe(2);
    view.move({ kind: 'scrollByPage', amount: 1 });
    expect(view.top).toBe(148);
    expect(view.revision).toBe(3);
  });

  it('bounds pending moves, replaces them on absolute positioning and forgets obsolete layout work', () => {
    const view = new FieldViewport();
    const move = { kind: 'scrollByLine', amount: 1 } as const;
    for (let i = 0; i < 256; i++) expect(view.move(move)).toBe(true);
    expect(view.move(move)).toBe(false);
    expect(view.move({ kind: 'setScrollTop', amount: 13 })).toBe(true);
    expect(view.move(move)).toBe(true);
    view.observe({ ...sample, layout });
    expect(view.top).toBe(30);
    view.invalidate();
    expect(view.layout).toBeUndefined();
    view.move(move);
    view.invalidate();
    view.observe({ ...sample, scrollRevision: view.revision, layout, top: 9 });
    expect(view.top).toBe(9);
  });
});
