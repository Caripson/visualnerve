import { expect, it } from 'vitest';
import {
  editTextRuns,
  editTextRunsForChange,
  isStudioRunStyle,
  isStudioTextRuns,
  studioTextRanges,
  studioTextSegments,
  styleTextRuns,
  textRunAt,
  type StudioTextRun,
} from '../src/behaviors/text-runs';
import { validateStudioCastContent } from '../src/studio/document';

const bold = { fontWeight: 'bold' as const };
const italic = { fontStyle: 'italic' as const };
const title = 'abcdefg';
const ranges = [
  { start: 0, end: 2, color: '#008855' },
  { start: 2, end: 5, ...bold, ...italic },
  { start: 5, end: 7, color: '#112233' },
];

it('validates marks and ordered ranges against their Cast value, even in a static member', () => {
  const valid = { start: 1, end: 3, fontSizePx: 192, color: '#fcB713', ...bold, ...italic };
  const text = 'Å🪐\nÖ';
  const content = {
    kind: 'text',
    text,
    style: { fontSizePx: 11.5 },
    runs: [valid, { start: 3, end: 5, fontSizePx: 6 }],
  };
  expect(() => validateStudioCastContent(content, 'sample')).not.toThrow();
  expect(() => validateStudioCastContent({ ...content, editable: true }, 'sample')).not.toThrow();
  expect(isStudioRunStyle({ fontSizePx: 11.5 })).toBe(true);
  for (const item of [
    {},
    null,
    [],
    { color: '#abc' },
    { color: '#abc123FF' },
    { fontStyle: 'bold' },
    { fontWeight: 600 },
    { fontSizePx: 5 },
    { fontSizePx: NaN },
    { fontSizePx: 193 },
    { color: '#123456', textAlign: 'left' },
    { color: '#123456', fontWeight: undefined },
  ])
    expect(isStudioRunStyle(item)).toBe(false);
  for (const runs of [
    null,
    undefined,
    [],
    'x',
    [null],
    [[valid]],
    [{ start: 1, end: 3 }],
    [{ ...valid, end: 1 }],
    [{ ...valid, start: -1 }],
    [{ ...valid, start: 2 }],
    [{ ...valid, end: 2 }],
    [{ ...valid, end: 9 }],
    [{ ...valid, start: 0.5 }],
    [{ ...valid, fontSizePx: 12.5 }],
    [{ ...valid, unknown: 1 }],
    [valid, valid],
    [valid, { ...valid, start: 0, end: 1 }],
  ]) {
    expect(isStudioTextRuns(text, runs)).toBe(false);
    expect(() => validateStudioCastContent({ ...content, runs }, 'sample')).toThrow(
      /ordered, non-overlapping/,
    );
  }
  expect(() => validateStudioCastContent({ ...content, text: 'Å🪐\r\nÖ' }, 'sample')).toThrow();
  expect(() => validateStudioCastContent({ ...content, text: 'Å🪐\n\uD802' }, 'sample')).toThrow();
  expect(() =>
    validateStudioCastContent({ kind: 'button', text, runs: [valid] }, 'sample'),
  ).toThrow();
  const many = Array.from({ length: 129 }, (_, i) => ({ start: i, end: i + 1, ...bold }));
  expect(isStudioTextRuns('a'.repeat(129), many)).toBe(false);
  expect(isStudioTextRuns('a'.repeat(129), many.slice(0, 128))).toBe(true);
});

it('allows inert link names on runs only and validates their UTF-16 boundaries and length', () => {
  const text = 'Go 🪐';
  const run = { start: 3, end: 5, link: '🪐'.repeat(64) };
  expect(isStudioTextRuns(text, [run])).toBe(true);
  expect(isStudioTextRuns(text, [{ ...run, ...bold, link: 'Read more' }])).toBe(true);
  expect(isStudioTextRuns(text, [{ ...run, end: 4 }])).toBe(false);
  expect(isStudioRunStyle({ ...bold, link: 'More' })).toBe(false);
  expect(() =>
    validateStudioCastContent({ kind: 'text', text, style: { link: 'More' } }, 'label'),
  ).toThrow();
  for (const link of [
    undefined,
    null,
    3,
    '',
    '  ',
    ' next',
    'next ',
    'a\0b',
    'a\tb',
    'a\x7fb',
    '\ud800',
    run.link + 'x',
  ])
    expect(isStudioTextRuns(text, [{ ...run, ...bold, link }])).toBe(false);
});

it('preserves links independently of formatting through replacement, merging and partial unlinking', () => {
  const link = 'Details';
  const first = styleTextRuns(undefined, 1, 4, { link });
  const both = styleTextRuns(first, 4, 6, { link: 'details' });
  const styled = styleTextRuns(both, 2, 5, bold);
  expect(textRunAt(styled, 0)).toBeUndefined();
  expect(textRunAt(styled, 3)?.link).toBe(link);
  expect(textRunAt(styled, 4)?.link).toBe('details');
  expect(textRunAt(styled, 6)).toBeUndefined();
  expect(styleTextRuns(styled, 0, 7)).toEqual(both);
  expect(studioTextSegments(title, styleTextRuns(styled, 2, 5, { link: undefined }))).toEqual([
    { text: 'a' },
    { text: 'b', link },
    { text: 'cde', style: bold },
    { text: 'f', link: 'details' },
    { text: 'g' },
  ]);
  expect(editTextRunsForChange(title, 'ab🪐defg', both, 4, { start: 2, end: 3 })).toEqual([
    { start: 1, end: 5, link },
    { start: 5, end: 7, link: 'details' },
  ]);
  expect(editTextRuns(first, 4, 4, 1)).toEqual([{ start: 1, end: 5, link }]);
  expect(editTextRuns(first, 1, 4, 0)).toBeUndefined();
});

it('applies a partial style across gaps, preserves sibling marks and clears only the selection', () => {
  const inner = styleTextRuns(undefined, 2, 5, bold);
  const extended = styleTextRuns(inner, 1, 6, italic);
  expect(studioTextSegments(title, extended)).toEqual([
    { text: 'a' },
    { text: 'b', style: italic },
    { text: 'cde', style: { ...bold, ...italic } },
    { text: 'f', style: italic },
    { text: 'g' },
  ]);
  expect(studioTextRanges(extended, 3, 5)).toEqual([{ start: 3, end: 5, ...bold, ...italic }]);
  expect(studioTextRanges(extended, 3, 3)).toEqual([]);
  expect(studioTextSegments('', undefined)).toEqual([]);
  expect(styleTextRuns(extended, 2, 5, { fontWeight: undefined })).toEqual([
    { start: 1, end: 6, ...italic },
  ]);
  expect(styleTextRuns(extended, 2, 5)).toEqual([
    { start: 1, end: 2, ...italic },
    { start: 5, end: 6, ...italic },
  ]);
  expect(styleTextRuns(inner, 0, 7)).toBeUndefined();
  expect(inner).toEqual([{ start: 2, end: 5, ...bold }]);
});

it('replaces cde in abcdefg using the first selected style, preserves adjacent runs and merges touching marks', () => {
  const runs = Object.freeze(ranges.map((r) => Object.freeze({ ...r })));
  expect(studioTextSegments('abÅ🪐fg', editTextRuns(runs, 2, 5, 3))).toEqual([
    { text: 'ab', style: { color: '#008855' } },
    { text: 'Å🪐', style: { ...bold, ...italic } },
    { text: 'fg', style: { color: '#112233' } },
  ]);
  expect(editTextRuns(runs, 1, 6, 1)).toEqual([
    { start: 0, end: 2, color: '#008855' },
    { start: 2, end: 3, color: '#112233' },
  ]);
  expect(editTextRuns([runs[1]], 0, 3, 2)).toEqual([{ start: 2, end: 4, ...bold, ...italic }]);
  expect(editTextRuns([runs[1]], 2, 5, 0)).toBeUndefined();
  expect(
    editTextRuns(
      [
        { start: 0, end: 2, ...bold },
        { start: 4, end: 7, ...bold },
      ],
      2,
      4,
      0,
    ),
  ).toEqual([{ start: 0, end: 5, ...bold }]);
  expect(editTextRuns(runs, 0, 0, 2)?.[0]).toEqual({ start: 0, end: 4, color: '#008855' });
  expect(editTextRuns(runs, 2, 2, 1)?.[0]).toEqual({ start: 0, end: 3, color: '#008855' });
  expect(editTextRuns(runs, 7, 7, 1)?.at(-1)).toEqual({ start: 5, end: 8, color: '#112233' });
  expect(editTextRuns(runs, 0, 7, 0)).toBeUndefined();
  expect(runs).toEqual(ranges);
});

it('uses actual offsets for repeated characters, typed, pasted and composed text without splitting surrogates', () => {
  const inner: StudioTextRun[] = [{ start: 1, end: 2, ...bold }];
  expect(editTextRunsForChange('aaa', 'aaaa', inner, 2)).toEqual([{ start: 2, end: 3, ...bold }]);
  expect(editTextRunsForChange('aaa', 'aaaa', inner, 3)).toEqual([{ start: 1, end: 3, ...bold }]);
  expect(editTextRunsForChange('aaa', 'aaaa', inner, 3, { start: 1, end: 2 })).toEqual([
    { start: 1, end: 3, ...bold },
  ]);
  expect(editTextRunsForChange('aaa', 'aa', inner, 1)).toBeUndefined();
  expect(editTextRunsForChange('a😀b', 'a😁b', [{ start: 1, end: 3, ...bold }])).toEqual([
    { start: 1, end: 3, ...bold },
  ]);
  expect(editTextRunsForChange(title, 'ab\nfg', ranges, 3)).toEqual([
    ranges[0],
    { ...ranges[1], end: 3 },
    { ...ranges[2], start: 3, end: 5 },
  ]);
});
