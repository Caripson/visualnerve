import { studioDateParts, studioNumericSuffixes, studioTextChunks } from './language-contract';

export interface BehaviorSourceToken {
  kind: 'word' | 'string' | 'number' | 'symbol' | 'space' | 'comment' | 'invalid';
  text: string;
  column: number;
}

export const behaviorIdentifierStart = /^[\p{L}_]/u;
export const behaviorLineBreak = /\r\n|\r|\n/u;

// A saved variable can have the same name as a unit. Recognize an
// explicit index in "word 1 of word" without consuming the bare variable.
export function startsChunkIndex(
  first?: { kind: string; text: string },
  second?: { text: string },
) {
  if (!first) return false;
  if (first.kind === 'number')
    return !first.text.startsWith('-') || second?.text === 'of' || second?.text === 'to';
  if (first.text === '(') return true;
  return (
    first.kind === 'word' &&
    ![
      'into',
      'before',
      'after',
      'of',
      'to',
      'mod',
      'contains',
      'starts',
      'and',
      'or',
      'then',
    ].includes(first.text) &&
    (first.text === 'the' ||
      ['of', 'to', '(', '+', '-', '*', '/', '%', 'mod'].includes(second?.text ?? ''))
  );
}

/** Split postfix reads (event.frame.float), but preserve qualified calls (helper.float(x)). */
export function splitStudioNumericSuffixes(
  token: BehaviorSourceToken,
  line: string,
): BehaviorSourceToken[] {
  const { text, column } = token;
  if (
    token.kind !== 'word' ||
    !text.includes('.') ||
    line
      .slice(column - 1 + text.length)
      .trimStart()
      .startsWith('(')
  )
    return [token];
  const parts = text.split('.');
  let index = parts.length - 1;
  while (
    index > 0 &&
    (studioNumericSuffixes.some((name) => name === parts[index]) ||
      studioDateParts.some((name) => name === parts[index]) ||
      ['length', 'symbol', 'symbolP', 'ilk', 'count', 'getLast', 'min', 'max'].includes(
        parts[index],
      ) ||
      studioTextChunks.some((name) => name === parts[index]))
  )
    index--;
  if (index === parts.length - 1) return [token];
  const base = parts.slice(0, index + 1).join('.');
  const tokens: BehaviorSourceToken[] = [{ ...token, text: base }];
  let dot = column + base.length;
  for (const suffix of parts.slice(index + 1)) {
    tokens.push({ kind: 'symbol', text: '.', column: dot });
    tokens.push({ kind: 'word', text: suffix, column: dot + 1 });
    dot += suffix.length + 1;
  }
  return tokens;
}

/** Includes whitespace and invalid spans so uncompiled drafts can still be displayed and edited. */
export function* scanBehaviorLine(
  line: string,
  allowDecimals = false,
  formula = false,
  caseLabel = false,
): Generator<BehaviorSourceToken> {
  const pattern = new RegExp(
    [
      ...(allowDecimals ? [/#[\p{L}_][\p{L}\p{N}_]*/u.source] : []),
      /\s+|#.*|"(?:[^"\\\x00-\x1f]|\\.)*"/.source,
      (allowDecimals ? /-?\d+(?:\.\d+)?/ : /-?\d+/).source,
      ...(allowDecimals ? [/&&?|\.\.|[()[\]{},:.*/%-]/.source] : []),
      // A range can start immediately after a name, as in notes.word[i..n].
      (allowDecimals ? /[\p{L}_](?:[\p{L}\p{N}_]|\.(?!\.))*/u : /[\p{L}_][\p{L}\p{N}_.]*/u).source,
      /==|!=|<=|>=|[=<>+]/.source,
    ].join('|'),
    'uy',
  );
  let first = '';
  let previous = '';
  let count = 0;
  let brackets = 0;
  while (pattern.lastIndex < line.length) {
    const start = pattern.lastIndex;
    const match = pattern.exec(line);
    if (!match) {
      const end =
        line[start] === '"' ? line.length : start + (line.codePointAt(start)! > 0xffff ? 2 : 1);
      yield { kind: 'invalid', text: line.slice(start, end), column: start + 1 };
      pattern.lastIndex = end;
      continue;
    }
    const text = match[0];
    let kind: BehaviorSourceToken['kind'] = 'symbol';
    // A hash still starts a comment at the beginning of a script line or
    // after a complete expression. Only an operand can start with #name.
    if (
      text.startsWith('#') &&
      !(
        allowDecimals &&
        behaviorIdentifierStart.test(text.slice(1)) &&
        ((!previous &&
          (formula || (caseLabel && /^\s*[:,]/u.test(line.slice(pattern.lastIndex))))) ||
          ['(', '[', ',', ':', '=', '==', '!=', '&', '&&'].includes(previous) ||
          (first === 'set' && previous === 'to' && count >= 3) ||
          (['and', 'or', 'not'].includes(previous) && (count > 2 || formula || first === 'if')) ||
          (count === 1 && ['put', 'return', 'if', 'case'].includes(first)) ||
          (caseLabel && count === 1 && first === 'of'))
      )
    ) {
      yield { kind: 'comment', text: line.slice(start), column: start + 1 };
      return;
    }
    if (/^\s/u.test(text)) kind = 'space';
    else if (text.startsWith('"')) kind = 'string';
    else if (/^-?\d/u.test(text)) kind = 'number';
    else if (behaviorIdentifierStart.test(text)) kind = 'word';
    if (kind !== 'space') {
      if (text === '[' || text === '(') brackets++;
      if (text === ']' || text === ')') brackets--;
      // A command following a branch has its own operand positions, as in
      // "if ready then put #go" and "1: put #blue". Ignore list key colons.
      if (
        !brackets &&
        allowDecimals &&
        ((caseLabel && (text === ':' || (!first && text === 'otherwise'))) ||
          (first === 'if' && text === 'then') ||
          text === 'else')
      ) {
        count = 0;
        first = previous = '';
      } else {
        count++;
        first ||= text;
        previous = text;
      }
    }
    yield { kind, text, column: start + 1 };
  }
}
