import { BEHAVIOR_LIMITS, isStudioItemDelimiter } from './language-contract';

export type TextChunk = 'char' | 'word' | 'line' | 'item';
export interface ChunkRange {
  kind: TextChunk;
  first: number | 'last';
  last?: number;
}

interface Span {
  start: number;
  end: number;
}

// Script positions are one-based and inclusive. Internally retain half-open
// UTF-16 offsets so ranges preserve the original separators and whitespace.
function* chunks(text: string, kind: TextChunk, delimiter: string): Generator<Span> {
  if (kind === 'item' && !isStudioItemDelimiter(delimiter))
    throw new RangeError('Invalid item delimiter.');
  if (!text) return;
  let start = 0;
  switch (kind) {
    case 'char':
      for (const char of text) {
        yield { start, end: start + char.length };
        start += char.length;
      }
      return;
    case 'word':
      for (const word of text.matchAll(/\S+/gu))
        yield { start: word.index, end: word.index + word[0].length };
      return;
    case 'line':
      for (const newline of text.matchAll(/\r\n?|\n/g)) {
        yield { start, end: newline.index };
        start = newline.index + newline[0].length;
      }
      break;
    case 'item':
      for (let end = text.indexOf(delimiter); end !== -1; end = text.indexOf(delimiter, start)) {
        yield { start, end };
        start = end + delimiter.length;
      }
  }
  // A terminal separator leaves an empty item or line.
  yield { start, end: text.length };
}

export function countChunks(text: string, kind: TextChunk, delimiter: string): number {
  let count = 0;
  for (const _ of chunks(text, kind, delimiter)) count++;
  return count;
}

function validRange({ first, last }: ChunkRange) {
  if (first === 'last') return last === undefined;
  return (
    Number.isSafeInteger(first) &&
    first > 0 &&
    (last === undefined || (Number.isSafeInteger(last) && last >= first))
  );
}

// A missing chunk returns the count so a write can extend the container.
function locate(text: string, { kind, first, last }: ChunkRange, delimiter: string) {
  let count = 0;
  let target: Span | undefined;
  for (const part of chunks(text, kind, delimiter)) {
    count++;
    if (first === 'last' || count === first) target = part;
    else if (target) target.end = part.end;
    if (count === (last ?? first)) break;
  }
  return target ?? count;
}

export function readChunk(text: string, range: ChunkRange, delimiter: string): string {
  if (!validRange(range)) return '';
  const found = locate(text, range, delimiter);
  return typeof found === 'number' ? '' : text.slice(found.start, found.end);
}

function checkSize(length: number) {
  if (length > BEHAVIOR_LIMITS.sourceLength)
    throw new RangeError(`Chunk edit exceeds ${BEHAVIOR_LIMITS.sourceLength} UTF-16 code units.`);
}

function padding(text: string, { kind, first }: ChunkRange, count: number, delimiter: string) {
  if (kind === 'char' || first === 'last') return '';
  if (kind === 'word') return /\S$/u.test(text) ? ' ' : '';
  // Appending LF to a bare CR would only complete the existing line break.
  const separator = kind === 'item' ? delimiter : text.endsWith('\r') ? '\r' : '\n';
  const needed = first - Math.max(count, 1);
  // Bound repeat before allocating, including for a two-unit delimiter.
  checkSize(needed * separator.length);
  return separator.repeat(needed);
}

type EditPosition = 'into' | 'before' | 'after' | 'delete';

// Operate inside the immediate parent of the selected chunk. Deleting the
// last word of a line, for example, must leave the line break in place.
function deletionSpan(
  text: string,
  { start, end }: Span,
  kind: TextChunk,
  delimiter: string,
): Span {
  if (kind === 'word') {
    const space = /[^\S\r\n\u2028\u2029]/u;
    if (end < text.length && space.test(text[end])) {
      while (end < text.length && space.test(text[end])) end++;
    } else {
      while (start > 0 && space.test(text[start - 1])) start--;
    }
  } else if (kind === 'line' || kind === 'item') {
    if (end < text.length) {
      end += kind === 'item' ? delimiter.length : text.startsWith('\r\n', end) ? 2 : 1;
    } else if (start > 0) {
      start -= kind === 'item' ? delimiter.length : text.endsWith('\r\n', start) ? 2 : 1;
    }
  }
  return { start, end };
}

/** Resolve the path from the outer container inwards. Offsets refer to the
 * original text, including when a write must create several missing chunks. */
export function planChunkEdit(
  text: string,
  path: readonly ChunkRange[],
  delimiter: string,
  position: EditPosition,
  value: string,
): (Span & { insert: string }) | undefined {
  if (!path.every(validRange)) throw new RangeError('Expected a positive, ordered chunk range.');
  let start = 0;
  let end = text.length;
  let prefix = '';
  for (const [index, range] of path.entries()) {
    const container = text.slice(start, end);
    const found = locate(container, range, delimiter);
    if (typeof found === 'number') {
      if (position === 'delete') return;
      const gap = padding(container, range, found, delimiter);
      checkSize(text.length + prefix.length + gap.length);
      prefix += gap;
      start = end;
    } else {
      const target =
        position === 'delete' && index === path.length - 1
          ? deletionSpan(container, found, range.kind, delimiter)
          : found;
      end = start + target.end;
      start += target.start;
    }
  }
  if (position === 'delete') return { start, end, insert: '' };
  if (position === 'before') end = start;
  if (position === 'after') start = end;
  checkSize(text.length - (end - start) + prefix.length + value.length);
  return { start, end, insert: prefix + value };
}

export function putChunk(
  text: string,
  path: readonly ChunkRange[],
  delimiter: string,
  position: EditPosition,
  value: string,
): string {
  const edit = planChunkEdit(text, path, delimiter, position, value);
  if (!edit) return text;
  return text.slice(0, edit.start) + edit.insert + text.slice(edit.end);
}

function fold(text: string) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Director's Macintosh comparison ignores case and diacritics (Dictionary, p. 446). */
export function textOffset(needle: string, haystack: string): number {
  const sought = fold(needle);
  if (!sought) return 0;
  const index = fold(haystack).indexOf(sought);
  if (index < 0) return 0;
  if (!/[^\x00-\x7f]/u.test(haystack)) return index + 1;
  // Translate the match back to original code points, even when folding
  // removed a combining mark or expanded a character before the match.
  let position = 0;
  let offset = 0;
  for (const char of haystack) {
    position++;
    offset += fold(char).length;
    if (offset > index) return position;
  }
  return 0;
}
