import { expect, it } from 'vitest';
import type { StudioBackdropInkKind } from '../src/studio/document';
import { compositeInkSource } from '../src/studio/ink-composite';

// Different bits, channel ordering and overflow in the same pair of colors.
// Each row gives the source RGB ready to draw over opaque and half-alpha pixels.
const colors: [StudioBackdropInkKind, number[], number[]][] = [
  ['transparent', [128, 37, 10], [150, 37, 50]],
  ['reverse', [145, 173, 142], [158, 105, 117]],
  ['ghost', [211, 255, 174], [192, 146, 133]],
  ['notTransparent', [66, 82, 32], [119, 60, 61]],
  ['notReverse', [110, 82, 113], [141, 60, 102]],
  ['notGhost', [238, 119, 123], [205, 78, 107]],
  ['addPin', [255, 156, 133], [214, 97, 112]],
  ['add', [110, 156, 133], [141, 97, 112]],
  ['subtractPin', [22, 82, 0], [97, 60, 45]],
  ['subtract', [22, 82, 207], [97, 60, 149]],
  ['lightest', [194, 119, 91], [183, 78, 91]],
  ['darkest', [172, 37, 42], [172, 37, 66]],
];

it.each(colors)(
  '%s weights RGB by backdrop coverage and preserves source alpha',
  (kind, full, half) => {
    const src = [172, 37, 91];
    const dst = [194, 119, 42];
    const foreground = new Uint8ClampedArray([...src, 255, ...src, 81, ...src, 39, ...src, 0]);
    const original = [...dst, 255, ...dst, 128, ...dst, 0, ...dst, 255];
    const background = new Uint8ClampedArray(original);
    compositeInkSource(kind, foreground, background);
    expect([...foreground]).toEqual([...full, 255, ...half, 81, ...src, 39, ...full, 0]);
    expect([...background]).toEqual(original);
  },
);

it('leaves white alone on the backdrop and paints, reverses or clears with black', () => {
  const black = [0, 0, 0, 255];
  const white = [255, 255, 255, 255];
  const color = [0, 99, 250, 255];
  const negative = [255, 156, 5, 255];
  const bg = new Uint8ClampedArray([...color, ...color]);
  function draw(kind: StudioBackdropInkKind) {
    const fg = new Uint8ClampedArray([...black, ...white]);
    compositeInkSource(kind, fg, bg);
    return [...fg];
  }
  expect(draw('transparent')).toEqual([...black, ...color]);
  expect(draw('reverse')).toEqual([...negative, ...color]);
  expect(draw('ghost')).toEqual([...white, ...color]);
  expect(draw('notTransparent')).toEqual([...color, ...black]);
  expect(draw('notReverse')).toEqual([...color, ...negative]);
  expect(draw('notGhost')).toEqual([...color, ...white]);
});

it('wraps only beyond the 0 and 255 boundaries and clamps both Pin modes', () => {
  const bg = new Uint8ClampedArray([255, 128, 127, 255, 0, 0, 255, 255]);
  function draw(kind: StudioBackdropInkKind) {
    const fg = new Uint8ClampedArray([1, 128, 128, 255, 255, 1, 255, 255]);
    compositeInkSource(kind, fg, bg);
    return [...fg];
  }
  expect(draw('add')).toEqual([0, 0, 255, 255, 255, 1, 254, 255]);
  expect(draw('addPin')).toEqual([255, 255, 255, 255, 255, 1, 255, 255]);
  expect(draw('subtract')).toEqual([254, 0, 255, 255, 1, 255, 0, 255]);
  expect(draw('subtractPin')).toEqual([254, 0, 0, 255, 0, 0, 0, 255]);
});

it('rounds faint and almost opaque overlaps in straight color space', () => {
  const bg = new Uint8ClampedArray([255, 0, 127, 1, 255, 0, 127, 254]);
  const fg = new Uint8ClampedArray([0, 0, 0, 1, 0, 0, 0, 254]);
  compositeInkSource('reverse', fg, bg);
  expect([...fg]).toEqual([0, 1, 1, 1, 0, 254, 127, 254]);
});

it('rejects mismatched and partial pixels before changing a byte', () => {
  const fg = new Uint8ClampedArray([172, 37, 91, 255, 1]);
  const bg = new Uint8ClampedArray([194, 119, 42, 255, 1]);
  expect(() => compositeInkSource('add', fg.subarray(0, 4), bg.subarray(0, 0))).toThrow(RangeError);
  expect(() => compositeInkSource('add', fg, bg)).toThrow(RangeError);
  expect([...fg]).toEqual([172, 37, 91, 255, 1]);
});
