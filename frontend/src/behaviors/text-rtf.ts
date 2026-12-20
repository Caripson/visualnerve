import { BEHAVIOR_LIMITS, isStudioFieldText } from './language-contract';
import {
  isStudioLinkTarget,
  isStudioTextRuns,
  studioLinkNameLimit,
  studioTextRunLimit,
  type StudioRunAttributes,
  type StudioTextRun,
} from './text-runs';

const maxSource = 1_048_576;
const maxDepth = 128;
const maxColors = 4096;

// RTF's Unicode escape takes one signed UTF-16 unit followed by an ANSI fallback.
function escapeText(text: string) {
  return text.replace(/[\\{}\x00-\x1f\x7f-\uffff]/g, (c) => {
    if (c === '\n') return '\\par ';
    if (c === '\t') return '\\tab ';
    if ('\\{}'.includes(c)) return '\\' + c;
    const n = c.charCodeAt(0);
    return `\\u${n >= 32768 ? n - 65536 : n}?`;
  });
}

// An ignorable destination keeps Studio-only data local to a single run. Other
// readers see the standard formatting and underline, never a field instruction.
function marker({ link = '', color = '' }: StudioTextRun) {
  let hex = '';
  for (let i = 0; i < link.length; i++) hex += link.charCodeAt(i).toString(16).padStart(4, '0');
  return `{\\*\\vnrun ${color}:${hex}}`;
}

export function studioTextToRtf({
  text,
  runs,
}: {
  text: string;
  runs?: readonly StudioTextRun[];
}): string {
  if (!isStudioFieldText(text) || (runs !== undefined && !isStudioTextRuns(text, runs)))
    throw new RangeError('Use valid Studio field text and inline ranges for RTF export.');

  const colors = new Map<string, number>();
  let palette = '';
  let body = '';
  let offset = 0;
  for (const run of runs ?? []) {
    const { color, fontStyle, fontWeight, fontSizePx, link } = run;
    body += escapeText(text.slice(offset, run.start)) + '{';
    if (fontWeight) body += fontWeight === 'bold' ? '\\b' : '\\b0';
    if (fontStyle) body += fontStyle === 'italic' ? '\\i' : '\\i0';
    // Half-point units. The inverse rounding also preserves odd pixel sizes.
    if (fontSizePx) body += '\\fs' + Math.round(fontSizePx * 1.5);
    if (color) {
      if (!colors.has(color)) {
        const rgb = parseInt(color.slice(1), 16);
        colors.set(color, colors.size + 1);
        palette += `\\red${rgb >> 16}\\green${(rgb >> 8) & 255}\\blue${rgb & 255};`;
      }
      body += '\\cf' + colors.get(color);
    }
    if (link) body += '\\ul';
    body += marker(run) + escapeText(text.slice(run.start, run.end)) + '}';
    offset = run.end;
  }
  body += escapeText(text.slice(offset));
  return `{\\rtf1\\ansi\\ansicpg1252\\uc1{\\colortbl;${palette}}${body}}`;
}

type State = {
  destination: 'text' | 'colors' | 'field' | 'skip';
  hidden: boolean;
  skipAfterUnicode: number;
  encoding: string;
  style: StudioRunAttributes;
};

const ignored = new Set([
  'fonttbl',
  'filetbl',
  'stylesheet',
  'info',
  'generator',
  'listtable',
  'listoverridetable',
  'revtbl',
  'rsidtbl',
  'xmlnstbl',
  'colorschememapping',
  'themedata',
  'datastore',
  'header',
  'headerl',
  'headerr',
  'headerf',
  'footer',
  'footerl',
  'footerr',
  'footerf',
  'footnote',
  'annotation',
  'fldinst',
  'datafield',
  'pict',
  'shppict',
  'nonshppict',
  'object',
  'objdata',
  'shp',
  'shpinst',
  'shprslt',
  'htmltag',
  'mhtmltag',
  'private',
]);

const characters = new Map(
  Object.entries({
    '\\': '\\',
    '{': '{',
    '}': '}',
    '~': '\u00a0',
    '-': '\u00ad',
    _: '\u2011',
    '\n': '\n',
    '\r': '\n',
    '\r\n': '\n',
    par: '\n',
    line: '\n',
    page: '\n',
    row: '\n',
    cell: '\t',
    tab: '\t',
    emdash: '—',
    endash: '–',
    bullet: '•',
    lquote: '‘',
    rquote: '’',
    ldblquote: '“',
    rdblquote: '”',
    emspace: '\u2003',
    enspace: '\u2002',
    qmspace: '\u2005',
  }),
);

function sameStyle(a: StudioRunAttributes, b: StudioRunAttributes) {
  return (
    a.fontStyle === b.fontStyle &&
    a.fontWeight === b.fontWeight &&
    a.fontSizePx === b.fontSizePx &&
    a.color === b.color &&
    a.link === b.link
  );
}

function readMarker(data: string, style: StudioRunAttributes) {
  const match = /^(#[\da-f]{6})?:([\da-f]*)$/i.exec(data);
  if (!match || match[2].length % 4 || match[2].length > studioLinkNameLimit * 4) return false;
  const [, color, hex] = match;
  if (color && color.toLowerCase() === style.color) style.color = color;
  if (hex) {
    let name = '';
    for (let i = 0; i < hex.length; i += 4)
      name += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
    if (!isStudioLinkTarget(name)) return false;
    style.link = name;
  }
  return true;
}

/** Bounded, text-only RTF reader. No browser parser, external resources or field evaluation. */
export function studioTextFromRtf(
  rtf: string,
): { text: string; runs?: StudioTextRun[] } | undefined {
  if (typeof rtf !== 'string' || rtf.length > maxSource) return;
  const source = rtf.trim();
  const header = /^\{\\rtf1(?!\d) ?/.exec(source);
  if (!header) return;
  let i = header[0].length;
  let state: State = {
    destination: 'text',
    hidden: false,
    skipAfterUnicode: 1,
    encoding: 'windows-1252',
    style: {},
  };
  const stack: State[] = [];
  const colors: (string | undefined)[] = [];
  let rgb: number | undefined;
  let text = '';
  const runs: StudioTextRun[] = [];
  let boundary = false;
  let fallback = 0;

  function emit(value: string) {
    if (!value || state.hidden || state.destination !== 'text') return true;
    const start = text.length;
    if (start + value.length > BEHAVIOR_LIMITS.sourceLength) return false;
    text += value;
    if (Object.keys(state.style).length) {
      const previous = runs.at(-1);
      if (!boundary && previous?.end === start && sameStyle(previous, state.style))
        previous.end = text.length;
      else {
        if (runs.length >= studioTextRunLimit) return false;
        runs.push({ start, end: text.length, ...state.style });
      }
    }
    boundary = false;
    return true;
  }

  // Sticky tokens keep malformed inputs from searching forward or reparsing a suffix.
  const plain = /[^{}\\\r\n]+/y;
  const control = /\\(?:([a-zA-Z]+)(-?\d+)? ?|(\r\n|[\s\S]))/y;
  const byte = /\\'([\da-fA-F]{2})/y;
  const prefix = '{\\*\\vnrun ';
  while (i < source.length) {
    const c = source[i];
    if (c === '\n' || c === '\r') {
      i++;
      continue;
    }
    if (c === '{') {
      fallback = 0;
      if (state.destination === 'text' && source.startsWith(prefix, i)) {
        const from = i + prefix.length;
        const to = source.indexOf('}', from);
        if (
          to < 0 ||
          to - from > studioLinkNameLimit * 4 + 8 ||
          !readMarker(source.slice(from, to), state.style)
        )
          return;
        boundary = true;
        i = to + 1;
        continue;
      }
      if (stack.length >= maxDepth) return;
      stack.push(state);
      state = { ...state, style: { ...state.style } };
      i++;
      continue;
    }
    if (c === '}') {
      fallback = 0;
      i++;
      if (!stack.length) {
        if (
          i !== source.length ||
          !isStudioFieldText(text) ||
          (runs.length && !isStudioTextRuns(text, runs))
        )
          return;
        return runs.length ? { text, runs } : { text };
      }
      state = stack.pop()!;
      continue;
    }
    if (c !== '\\') {
      plain.lastIndex = i;
      const literal = plain.exec(source)![0];
      i = plain.lastIndex;
      if (state.destination === 'colors') {
        for (const char of literal) {
          if (char === ';') {
            if (colors.length >= maxColors) return;
            colors.push(rgb === undefined ? undefined : '#' + rgb.toString(16).padStart(6, '0'));
            rgb = undefined;
          } else if (!/\s/.test(char)) return;
        }
      } else {
        const skip = Math.min(fallback, literal.length);
        fallback -= skip;
        if (!emit(literal.slice(skip))) return;
      }
      continue;
    }

    if (source.startsWith("\\'", i)) {
      const bytes: number[] = [];
      while (source.startsWith("\\'", i)) {
        byte.lastIndex = i;
        const token = byte.exec(source);
        if (!token) return;
        i = byte.lastIndex;
        if (fallback) fallback--;
        else if (state.destination === 'text' && !state.hidden) {
          if (bytes.length >= BEHAVIOR_LIMITS.sourceLength * 4) return;
          bytes.push(parseInt(token[1], 16));
        }
      }
      if (bytes.length) {
        try {
          const decoder = new TextDecoder(state.encoding, { fatal: true });
          if (!emit(decoder.decode(Uint8Array.from(bytes)))) return;
        } catch {
          return;
        }
      }
      continue;
    }
    control.lastIndex = i;
    const token = control.exec(source);
    if (!token) return;
    i = control.lastIndex;
    const name = token[1] ?? token[3];
    const n = token[2] === undefined ? undefined : Number(token[2]);
    // Binary payloads are byte-counted and cannot safely be skipped in a decoded string.
    if (name.length > 32 || (token[2]?.length ?? 0) > 11 || name === 'bin' || name === 'rtf')
      return;
    if (fallback) {
      fallback--;
      continue;
    }
    if (state.destination === 'skip') continue;
    if (name === '*' || ignored.has(name)) {
      state.destination = 'skip';
      continue;
    }
    if (name === 'field') {
      state.destination = 'field';
      continue;
    }
    if (state.destination === 'field') {
      if (name === 'fldrslt') state.destination = 'text';
      continue;
    }
    if (name === 'colortbl') {
      state.destination = 'colors';
      continue;
    }
    if (state.destination === 'colors') {
      if (name === 'red' || name === 'green' || name === 'blue') {
        if (n === undefined || n < 0 || n > 255) return;
        const shift = name === 'red' ? 16 : name === 'green' ? 8 : 0;
        rgb = ((rgb ?? 0) & ~(255 << shift)) | (n << shift);
      }
      continue;
    }
    const character = characters.get(name);
    if (character !== undefined) {
      if (!emit(character)) return;
      continue;
    }
    switch (name) {
      case 'uc':
        if (n === undefined || n < 0 || n > 255) return;
        state.skipAfterUnicode = n;
        break;
      case 'u':
        if (n === undefined || n < -32768 || n > 65535 || !emit(String.fromCharCode(n))) return;
        fallback = state.skipAfterUnicode;
        break;
      case 'ansi':
        state.encoding = 'windows-1252';
        break;
      case 'mac':
        state.encoding = 'macintosh';
        break;
      case 'ansicpg':
        if (n === undefined || n < 0) return;
        state.encoding = n === 65001 ? 'utf-8' : n === 10000 ? 'macintosh' : 'windows-' + n;
        break;
      case 'v':
        state.hidden = n !== 0;
        break;
      case 'plain':
        state.style = {};
        state.hidden = false;
        break;
      case 'b':
        state.style.fontWeight = n === 0 ? 'normal' : 'bold';
        break;
      case 'i':
        state.style.fontStyle = n === 0 ? 'normal' : 'italic';
        break;
      case 'fs':
        if (n === undefined || n < 9 || n > 288) return;
        state.style.fontSizePx = Math.round((n * 2) / 3);
        break;
      case 'cf':
        if (n === undefined || n < 0 || (n !== 0 && n >= colors.length)) return;
        if (colors[n]) state.style.color = colors[n];
        else delete state.style.color;
        break;
    }
  }
  return;
}
