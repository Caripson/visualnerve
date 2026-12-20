import { expect, it, vi } from 'vitest';
import { formattedSelection } from '../src/behaviors/text-fragment';
import { readStudioClipboard, writeStudioClipboard } from '../src/studio/text-transfer';

const value = {
  text: 'ox🌍\nÅz',
  style: { color: '#1a487a', fontSizePx: 15.5 },
  runs: [
    { start: 0, end: 2, link: 'Guide', fontWeight: 'bold' as const },
    { start: 5, end: 7, fontSizePx: 21, color: '#BB8800' },
  ],
};

function clipboard(formats: Record<string, string> = {}) {
  return {
    get types() {
      return Object.keys(formats);
    },
    getData: (mime: string) => formats[mime] ?? '',
    setData: vi.fn((mime: string, data: string) => {
      formats[mime] = data;
    }),
  } as unknown as DataTransfer;
}

it.each(['text/html', 'text/rtf'])(
  'rebases, clips and preserves only selected content over %s',
  (type) => {
    const data = clipboard();
    const part = formattedSelection(value, 1, 6);
    writeStudioClipboard(data, part);
    expect(data.getData('text/plain')).toBe('x🌍\nÅ');
    expect(
      readStudioClipboard(clipboard({ [type]: data.getData(type), 'text/plain': 'x🌍\r\nÅ' })),
    ).toEqual({
      text: 'x🌍\nÅ',
      runs: [
        { start: 0, end: 1, link: 'Guide', color: '#1a487a', fontWeight: 'bold', fontSizePx: 16 },
        { start: 1, end: 4, color: '#1a487a', fontSizePx: 16 },
        { start: 4, end: 5, color: '#BB8800', fontSizePx: 21 },
      ],
    });
  },
);

it('ignores mismatched markup and tries RTF when another optional format fails', () => {
  const data = clipboard({ 'text/html': '<b>Different</b>', 'text/plain': 'Keep' });
  expect(readStudioClipboard(data)).toEqual({ text: 'Keep' });
  data.setData('text/rtf', String.raw`{\rtf1\i Keep}`);
  expect(readStudioClipboard(data)).toEqual({
    text: 'Keep',
    runs: [{ start: 0, end: 4, fontStyle: 'italic' }],
  });
  data.setData('text/html', '<b>Keep');
  expect(readStudioClipboard(data).runs?.[0].fontStyle).toBe('italic');
  expect(readStudioClipboard(clipboard({ 'text/html': '<i>Alone</i>' }))).toEqual({
    text: 'Alone',
    runs: [{ start: 0, end: 5, fontStyle: 'italic' }],
  });
});

it('keeps plain fallback when the native clipboard refuses optional formats', () => {
  const plain = vi.fn();
  const data = {
    setData(mime: string, value: string) {
      if (mime !== 'text/plain') throw new Error();
      plain(value);
    },
  } as DataTransfer;
  writeStudioClipboard(data, formattedSelection(value));
  expect(plain).toHaveBeenCalledExactlyOnceWith(value.text);
});

it('rejects split Unicode scalars and selections exceeding transfer limits', () => {
  expect(() => formattedSelection(value, 3, 6)).toThrow(/whole characters/);
  expect(() => formattedSelection({ text: 'a'.repeat(16385) })).toThrow(/16,384/);
  expect(() =>
    formattedSelection({
      text: 'ab'.repeat(128),
      style: value.style,
      runs: Array.from({ length: 128 }, (_, i) => ({ start: i * 2, end: i * 2 + 1, link: 'X' })),
    }),
  ).toThrow(/128 formatted/);
});
