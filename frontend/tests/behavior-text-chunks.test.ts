import { expect, it } from 'vitest';
import { BEHAVIOR_LIMITS } from '../src/behaviors/language-contract';
import {
  countChunks,
  planChunkEdit,
  putChunk,
  readChunk,
  textOffset,
  type ChunkRange,
  type TextChunk,
} from '../src/behaviors/text-chunks';

function range(kind: TextChunk, first: number | 'last', last?: number): ChunkRange {
  return { kind, first, last };
}

it('counts and reads characters as code points, including tabs and returns', () => {
  const text = 'A😀B\t\n';
  expect(countChunks(text, 'char', ',')).toBe(5);
  expect(readChunk(text, range('char', 2), ',')).toBe('😀');
  expect(readChunk(text, range('char', 2, 4), ',')).toBe('😀B\t');
  expect(readChunk(text, range('char', 'last'), ',')).toBe('\n');
  expect(putChunk(text, [range('char', 2)], ',', 'into', 'Å')).toBe('AÅB\t\n');
});

it('matches the one-based chars() examples and clamps the end of a range', () => {
  expect(readChunk('Macromedia', range('char', 6, 6), ',')).toBe('m');
  expect(readChunk('Macromedia', range('char', 6, 10), ',')).toBe('media');
  expect(readChunk('Macromedia', range('char', 6, 20), ',')).toBe('media');
  expect(readChunk('Macromedia', range('char', 6, 5), ',')).toBe('');
  expect(readChunk('Macromedia', range('char', 0), ',')).toBe('');
});

it('uses whitespace to identify words but keeps original punctuation and internal spacing', () => {
  const words = '  Macromedia,\t the\nmultimedia company   ';
  expect(countChunks(words, 'word', ',')).toBe(4);
  expect(readChunk(words, range('word', 1, 3), ',')).toBe('Macromedia,\t the\nmultimedia');
  expect(readChunk(words, range('word', 2), ',')).toBe('the');
  expect(readChunk(words, range('word', 'last'), ',')).toBe('company');
  expect(readChunk(words, range('word', 5), ',')).toBe('');
  expect(countChunks('  \t\n ', 'word', ',')).toBe(0);
});

it('reads complete lines without counting a CRLF twice and includes a trailing empty line', () => {
  const text = 'one\rtwo\r\nthree\n';
  expect(countChunks(text, 'line', ',')).toBe(4);
  expect(readChunk(text, range('line', 2, 3), ',')).toBe('two\r\nthree');
  expect(readChunk(text, range('line', 'last'), ',')).toBe('');
  expect(putChunk(text, [range('line', 'last')], ',', 'into', 'four')).toBe(text + 'four');
});

it('retains the whitespace, empty items and original separator inside a range', () => {
  const items = 'red, yellow, blue green, orange';
  expect(readChunk(items, range('item', 3, 5), ',')).toBe(' blue green, orange');
  expect(readChunk(items, range('item', 5), ',')).toBe('');
  expect(countChunks(',reader,,', 'item', ',')).toBe(4);
  expect(readChunk(',reader,,', range('item', 1, 3), ',')).toBe(',reader,');
  expect(readChunk('one\ttwo\tthree', range('item', 'last'), '\t')).toBe('three');
  expect(readChunk('a🟢b🟢c', range('item', 2, 3), '🟢')).toBe('b🟢c');
  expect(countChunks('a.b.c', 'item', '.')).toBe(3);
  expect(() => countChunks('a', 'item', '')).toThrow(RangeError);
});

it.each(['char', 'line', 'item', 'word'] as const)('handles an empty %s source', (kind) => {
  expect(countChunks('', kind, ',')).toBe(0);
  expect(readChunk('', range(kind, 1), ',')).toBe('');
  expect(readChunk('', range(kind, 'last'), ',')).toBe('');
  expect(putChunk('', [range(kind, 'last')], ',', 'into', 'first')).toBe('first');
});

it('puts text into, before or after a whole variable or a selected range', () => {
  const text = 'fox dog cat';
  expect(putChunk('', [], ',', 'into', text)).toBe(text);
  expect(putChunk(text, [], ',', 'before', 'elk ')).toBe('elk fox dog cat');
  expect(putChunk(text, [], ',', 'after', '!')).toBe('fox dog cat!');
  expect(putChunk(text, [range('word', 2)], ',', 'before', 'elk ')).toBe('fox elk dog cat');
  expect(putChunk(text, [range('word', 2)], ',', 'after', ' and')).toBe('fox dog and cat');
  expect(putChunk(text, [range('word', 2, 9)], ',', 'into', 'elk')).toBe('fox elk');
  expect(putChunk('a|b|c', [range('item', 2)], '|', 'into', '')).toBe('a||c');
});

it('evaluates a nested target from its enclosing line down to its character', () => {
  const text = 'Heading\r\nFirst;blue fox;Last\r\nTail';
  const path = [range('line', 2), range('item', 2), range('word', 2), range('char', 1)];
  expect(putChunk(text, path, ';', 'into', 'b')).toBe('Heading\r\nFirst;blue box;Last\r\nTail');
  expect(putChunk(text, path, ';', 'before', 'red ')).toBe(text.replace('fox', 'red fox'));
  expect(putChunk(text, path, ';', 'after', 'r')).toBe(text.replace('fox', 'frox'));
});

it('extends missing lines and items locally without overwriting adjoining text', () => {
  const target = [range('line', 2), range('item', 4)];
  expect(putChunk('one\ntwo\nthree', target, ',', 'into', 'Desk')).toBe('one\ntwo,,,Desk\nthree');
  expect(putChunk('', target, ',', 'before', 'Desk')).toBe('\n,,,Desk');
  expect(putChunk('one\n', target, ',', 'after', 'Desk')).toBe('one\n,,,Desk');
  expect(putChunk('one\r', [range('line', 3)], ',', 'into', 'three')).toBe('one\r\rthree');
  expect(putChunk('a|', [range('item', 3)], '|', 'into', 'c')).toBe('a||c');
  expect(putChunk('a', [range('word', 9)], ',', 'into', 'b')).toBe('a b');
  expect(putChunk('a ', [range('word', 9)], ',', 'into', 'b')).toBe('a b');
  expect(putChunk('a', [range('char', 9)], ',', 'into', 'b')).toBe('ab');
});

it('plans the exact UTF-16 span of repeated text, including an unchanged replacement', () => {
  const text = '😀fox 😀fox 😀fox';
  const word = [range('word', 2)];
  expect(planChunkEdit(text, word, ',', 'into', '😀fox')).toEqual({
    start: 6,
    end: 11,
    insert: '😀fox',
  });
  expect(planChunkEdit(text, word, ',', 'before', '!')).toEqual({ start: 6, end: 6, insert: '!' });
  expect(planChunkEdit(text, word, ',', 'after', '!')).toEqual({ start: 11, end: 11, insert: '!' });
  expect(planChunkEdit(text, word, ',', 'delete', '')).toEqual({ start: 6, end: 12, insert: '' });
  const emoji = [...word, range('char', 1)];
  expect(planChunkEdit(text, emoji, ',', 'delete', '')).toEqual({ start: 6, end: 8, insert: '' });
  expect(putChunk(text, emoji, ',', 'delete', '')).toBe('😀fox fox 😀fox');
});

it('includes nested padding in the insertion at the original parent boundary', () => {
  const text = 'a🟢b\nTail';
  const path = [range('line', 1), range('item', 3), range('line', 3)];
  for (const position of ['into', 'before', 'after'] as const) {
    expect(planChunkEdit(text, path, '🟢', position, 'Desk')).toEqual({
      start: 4,
      end: 4,
      insert: '🟢\n\nDesk',
    });
    expect(putChunk(text, path, '🟢', position, 'Desk')).toBe('a🟢b🟢\n\nDesk\nTail');
  }
});

it('deletes a word and its adjacent spacing without crossing a line or parent boundary', () => {
  const address = 'Company\r\nCity\r\nOld   \tStreet\r\nCountry';
  expect(putChunk(address, [range('line', 3), range('word', 1)], ',', 'delete', '')).toBe(
    'Company\r\nCity\r\nStreet\r\nCountry',
  );
  expect(putChunk(address, [range('word', 4)], ',', 'delete', '')).toBe(
    'Company\r\nCity\r\nOld\r\nCountry',
  );
  expect(putChunk('A\nB\nC', [range('word', 2)], ',', 'delete', '')).toBe('A\n\nC');
  expect(putChunk('A B C D', [range('word', 2, 3)], ',', 'delete', '')).toBe('A D');
  expect(putChunk('A B C', [range('word', 2), range('word', 1)], ',', 'delete', '')).toBe('A  C');
});

it('removes just one whole line break, including a terminal empty line', () => {
  const text = 'A\r\nB\r\nC';
  expect(putChunk(text, [range('line', 1)], ',', 'delete', '')).toBe('B\r\nC');
  expect(putChunk(text, [range('line', 2)], ',', 'delete', '')).toBe('A\r\nC');
  expect(putChunk(text, [range('line', 'last')], ',', 'delete', '')).toBe('A\r\nB');
  expect(putChunk(text, [range('line', 2, 9)], ',', 'delete', '')).toBe('A');
  expect(planChunkEdit('A\r\n', [range('line', 'last')], ',', 'delete', '')).toEqual({
    start: 1,
    end: 3,
    insert: '',
  });
  expect(putChunk('A\rB\nC', [range('line', 2)], ',', 'delete', '')).toBe('A\rC');
});

it('removes a whole item separator even for an empty item or a supplementary delimiter', () => {
  expect(planChunkEdit('a🟢🟢b', [range('item', 2)], '🟢', 'delete', '')).toEqual({
    start: 3,
    end: 5,
    insert: '',
  });
  expect(putChunk('a🟢b🟢c', [range('item', 2, 3)], '🟢', 'delete', '')).toBe('a');
  expect(putChunk('a,b,', [range('item', 'last')], ',', 'delete', '')).toBe('a,b');
  expect(putChunk(',b,c', [range('item', 1)], ',', 'delete', '')).toBe('b,c');
  expect(putChunk('a,b,c', [range('item', 2)], ',', 'delete', '')).toBe('a,c');
  expect(putChunk('a,b,c', [range('item', 2)], ',', 'into', '')).toBe('a,,c');
});

it('leaves missing delete targets untouched and rejects invalid write ranges', () => {
  const text = 'one,two\nthree';
  for (const path of [
    [range('line', 3), range('item', 1)],
    [range('line', 1), range('item', Number.MAX_SAFE_INTEGER)],
    [range('word', 4)],
    [range('char', 42)],
  ]) {
    expect(planChunkEdit(text, path, ',', 'delete', '')).toBeUndefined();
    expect(putChunk(text, path, ',', 'delete', '')).toBe(text);
  }
  expect(planChunkEdit('', [range('word', 'last')], ',', 'delete', '')).toBeUndefined();
  expect(() => putChunk(text, [range('line', 0)], ',', 'delete', '')).toThrow(RangeError);
  expect(() => putChunk(text, [range('item', 3, 1)], ',', 'delete', '')).toThrow(RangeError);
  expect(putChunk('$12', [range('char', 1)], ',', 'delete', '')).toBe('12');
});

it('rejects invalid writes and bounds both padding and output before allocation', () => {
  const limit = BEHAVIOR_LIMITS.sourceLength;
  const full = 'x'.repeat(limit);
  expect(putChunk(full, [range('char', 1)], ',', 'into', 'y')).toBe('y' + full.slice(1));
  expect(() => putChunk(full, [], ',', 'after', 'y')).toThrow(RangeError);
  expect(() => putChunk(full, [range('char', 2)], ',', 'into', '😀')).toThrow(RangeError);
  expect(() => putChunk('', [range('item', limit)], '🟢', 'into', 'x')).toThrow(RangeError);
  expect(() => putChunk('xy', [range('line', limit)], ',', 'into', '')).toThrow(RangeError);
  for (const first of [Number.MAX_SAFE_INTEGER, Infinity, NaN, -1, 0, 1.5]) {
    expect(() => putChunk('a', [range('line', first)], ',', 'into', 'x')).toThrow(RangeError);
    expect(readChunk('a', range('line', first), ',')).toBe('');
  }
  expect(() => putChunk('a', [range('char', 1, 0)], ',', 'before', 'x')).toThrow(RangeError);
});

it('finds the first occurrence by original character position, ignoring case and diacritics', () => {
  expect(textOffset('media', 'Macromedia')).toBe(6);
  expect(textOffset('MEDIA', 'Macromedia media')).toBe(6);
  expect(textOffset('a', 'Åland')).toBe(1);
  expect(textOffset('LÉ', '  Åle')).toBe(4);
  expect(textOffset('ö', '😀 A\u030Abo')).toBe(6);
  expect(textOffset('å', '😀 A\u030Abo')).toBe(3);
  expect(textOffset('😀', 'å😀')).toBe(2);
  expect(textOffset('x', 'abc')).toBe(0);
  expect(textOffset('', 'abc')).toBe(0);
});
