export interface BehaviorSourceToken {
  kind: 'word' | 'string' | 'number' | 'symbol' | 'space' | 'comment' | 'invalid';
  text: string;
  column: number;
}

export const behaviorIdentifierStart = /^[\p{L}_]/u;
export const behaviorLineBreak = /\r\n|\r|\n/u;

/** Includes whitespace and invalid spans so uncompiled drafts can still be displayed and edited. */
export function* scanBehaviorLine(
  line: string,
  allowDecimals = false,
): Generator<BehaviorSourceToken> {
  const pattern = new RegExp(
    [
      /\s+|#.*|"(?:[^"\\\x00-\x1f]|\\.)*"/.source,
      (allowDecimals ? /-?\d+(?:\.\d+)?/ : /-?\d+/).source,
      ...(allowDecimals ? [/[()[\]{},*/%-]/.source] : []),
      /[\p{L}_][\p{L}\p{N}_.]*|==|!=|<=|>=|[=<>+]/u.source,
    ].join('|'),
    'uy',
  );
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
    if (text.startsWith('#')) {
      yield { kind: 'comment', text: line.slice(start), column: start + 1 };
      return;
    }
    if (/^\s/u.test(text)) kind = 'space';
    else if (text.startsWith('"')) kind = 'string';
    else if (/^-?\d/u.test(text)) kind = 'number';
    else if (behaviorIdentifierStart.test(text)) kind = 'word';
    yield { kind, text, column: start + 1 };
  }
}
