import { decodeHTML, decodeHTMLAttribute, escapeUTF8 } from 'entities';
import { BEHAVIOR_LIMITS, isStudioFieldText } from './language-contract';
import {
  isStudioLinkTarget,
  isStudioTextRuns,
  studioFontSizeLimits,
  studioTextRunLimit,
  studioTextSegments,
  type StudioRunAttributes,
  type StudioTextRun,
} from './text-runs';

type StudioText = { text: string; runs?: StudioTextRun[] };
const maxSource = 1_048_576;
const maxDepth = 128;
// A literal NUL is not representable in HTML, even as a numeric entity.
const nullMarker = '<!--vn-null-->';

/** Export a fragment usable both on the clipboard and inside an HTML file.
 * A link name is data for the movie. It never becomes a navigation target. */
export function studioTextToHtml({
  text,
  runs,
}: {
  text: string;
  runs?: readonly StudioTextRun[];
}): string {
  if (!isStudioFieldText(text) || (runs !== undefined && !isStudioTextRuns(text, runs)))
    throw new RangeError('This text or its formatting is outside the Studio HTML limits.');
  const content = studioTextSegments(text, runs).map(({ text, style, link }) => {
    const escaped = escapeUTF8(text).replaceAll('\0', nullMarker);
    if (!style && !link) return escaped;
    const css = [];
    if (style?.color) css.push('color:' + style.color);
    if (style?.fontWeight) css.push('font-weight:' + style.fontWeight);
    if (style?.fontStyle) css.push('font-style:' + style.fontStyle);
    if (style?.fontSizePx) css.push('font-size:' + style.fontSizePx + 'px');
    if (link) css.push('text-decoration:underline');
    const name = link ? ' data-vn-link="' + escapeUTF8(link) + '"' : '';
    return '<span' + name + ' style="' + css.join(';') + '">' + escaped + '</span>';
  });
  return '<div data-vn-text="1" style="white-space:pre-wrap">' + content.join('') + '</div>';
}

const colors = new Map(
  Object.entries({
    black: '000000',
    silver: 'c0c0c0',
    gray: '808080',
    grey: '808080',
    white: 'ffffff',
    maroon: '800000',
    red: 'ff0000',
    purple: '800080',
    fuchsia: 'ff00ff',
    green: '008000',
    lime: '00ff00',
    olive: '808000',
    yellow: 'ffff00',
    navy: '000080',
    blue: '0000ff',
    teal: '008080',
    aqua: '00ffff',
    orange: 'ffa500',
  }),
);

function color(value: string) {
  if (/^#[\da-f]{6}$/i.test(value)) return value;
  if (/^#[\da-f]{3}$/i.test(value)) return '#' + value.slice(1).replace(/./g, '$&$&');
  const named = colors.get(value.toLowerCase());
  if (named) return '#' + named;
  const rgb = /^rgba?\(([^()]*)\)$/i.exec(value);
  if (!rgb) return;
  const parts = rgb[1].trim().split(/[\s,/]+/);
  if (parts.length === 4 && Number(parts[3]) === 1) parts.pop();
  if (parts.length === 3 && parts.every((n) => /^\d{1,3}$/.test(n) && Number(n) <= 255))
    return '#' + parts.map((n) => Number(n).toString(16).padStart(2, '0')).join('');
}

type Style = StudioRunAttributes & { preserve?: boolean; studio?: boolean; hidden?: boolean };

function appearance(
  parent: Style,
  tag: string,
  attributes: Map<string, string>,
): Style | undefined {
  if (parent.hidden || attributes.has('hidden')) return { hidden: true };
  const own = attributes.get('data-vn-text') === '1';
  const style: Style = own ? { preserve: true, studio: true } : { ...parent };
  if (tag === 'b' || tag === 'strong') style.fontWeight = 'bold';
  if (tag === 'i' || tag === 'em') style.fontStyle = 'italic';
  if (tag === 'pre') style.preserve = true;
  if (tag === 'font') {
    const tint = color(attributes.get('color')?.trim() ?? '');
    if (tint) style.color = tint;
    const size = [0, 10, 13, 16, 18, 24, 32, 48][Number(attributes.get('size'))];
    if (size) style.fontSizePx = size;
  }
  const href = tag === 'a' && attributes.get('href');
  const link =
    attributes.get('data-vn-link') ??
    (href && href.startsWith('#') && href.length > 1 ? href.slice(1) : undefined);
  if (link !== undefined) {
    if (!isStudioLinkTarget(link)) return;
    style.link = link;
  }
  for (const entry of attributes.get('style')?.split(';') ?? []) {
    const colon = entry.indexOf(':');
    if (colon < 0) continue;
    const key = entry.slice(0, colon).trim().toLowerCase();
    const value = entry
      .slice(colon + 1)
      .trim()
      .replace(/!important$/i, '')
      .trimEnd();
    if (key === 'font-style') {
      if (/^(italic|oblique)$/i.test(value)) style.fontStyle = 'italic';
      if (/^normal$/i.test(value)) style.fontStyle = 'normal';
    } else if (key === 'font-weight') {
      if (/^(bold|bolder)$/i.test(value)) style.fontWeight = 'bold';
      if (/^(normal|lighter)$/i.test(value)) style.fontWeight = 'normal';
      if (/^\d{1,3}$/.test(value)) style.fontWeight = Number(value) >= 600 ? 'bold' : 'normal';
    } else if (key === 'font-size') {
      const size = /^(\d+(?:\.\d+)?)(pt|px)$/i.exec(value);
      if (size) {
        const px = Math.round(Number(size[1]) * (size[2].toLowerCase() === 'pt' ? 4 / 3 : 1));
        if (px < studioFontSizeLimits.minFontSizePx || px > studioFontSizeLimits.maxFontSizePx)
          return;
        style.fontSizePx = px;
      }
    } else if (key === 'color') {
      const tint = color(value);
      if (tint) style.color = tint;
    } else if (key === 'white-space' && /^(pre|pre-wrap|break-spaces)$/i.test(value))
      style.preserve = true;
    else if (key === 'display' && /^none$/i.test(value)) style.hidden = true;
  }
  return style;
}

const block =
  /^(address|article|aside|blockquote|div|footer|h[1-6]|header|li|main|p|pre|section|tr)$/;
const empty = /^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/;
const skip =
  /^(head|script|style|title|noscript|template|iframe|object|svg|math|audio|video|canvas)$/;

/** A bounded subset of HTML. Tokenize into text and allowlisted attributes
 * directly, so even resource-bearing tags never reach a browser DOM. */
export function studioTextFromHtml(html: string): StudioText | undefined {
  if (typeof html !== 'string' || html.length > maxSource || /[\0\uD800-\uDFFF]/u.test(html))
    return;
  // Clipboard HTML may include headers, a meta element and surrounding styles.
  const start = '<!--StartFragment-->';
  const from = html.indexOf(start);
  const to = html.indexOf('<!--EndFragment-->');
  if (from >= 0 && to >= from + start.length) html = html.slice(from + start.length, to);
  html = html.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const stack: { tag: string; style: Style; cell?: boolean }[] = [];
  const runs: StudioTextRun[] = [];
  const pieces: string[] = [];
  let length = 0,
    lineStart = true,
    paragraph = false,
    studio = false;
  let space: Style | undefined, previous: Style | undefined;
  function append(text: string, style: Style = {}) {
    if (!text) return;
    const start = length;
    length += text.length;
    if (length > BEHAVIOR_LIMITS.sourceLength) throw new RangeError();
    pieces.push(text);
    lineStart = text.endsWith('\n');
    const { preserve, studio, hidden, ...marks } = style;
    if (Object.keys(marks).length) {
      const last = runs.at(-1);
      // External tools often emit one span per word. Studio's own spans
      // preserve the precise boundaries of neighboring equal ranges.
      if (
        last?.end === start &&
        (!studio || previous === style) &&
        last.color === marks.color &&
        last.fontWeight === marks.fontWeight &&
        last.fontStyle === marks.fontStyle &&
        last.fontSizePx === marks.fontSizePx &&
        last.link === marks.link
      )
        last.end = length;
      else {
        if (runs.length >= studioTextRunLimit) throw new RangeError();
        runs.push({ start, end: length, ...marks });
      }
    }
    previous = style;
  }
  function emit(text: string, style: Style) {
    if (paragraph && !lineStart) append('\n');
    else if (space && !lineStart && text !== '\n') append(' ', space);
    paragraph = false;
    space = undefined;
    append(text, style);
  }
  function content(raw: string, style: Style) {
    if (style.hidden) return;
    const value = decodeHTML(raw).replace(/\r\n?/g, '\n');
    if (style.preserve) emit(value, style);
    else
      for (const word of value.matchAll(/[ \t\n\f]+|[^ \t\n\f]+/g)) {
        if (/^[ \t\n\f]/.test(word[0])) space ??= style;
        else emit(word[0], style);
      }
  }
  const opening = /<(\/?)([a-z][\w:.-]*)/iy;
  const attribute = /\s+([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/y;
  const end = /\s*(\/?)>/y;
  const doctype = /<!doctype\s+html(?:\s+(?:public|system)(?:\s+(?:"[^"]*"|'[^']*')){1,2})?\s*>/iy;
  try {
    for (let i = 0; i < html.length; ) {
      const parent = stack.at(-1)?.style ?? {};
      if (html[i] !== '<') {
        const next = html.indexOf('<', i);
        const stop = next < 0 ? html.length : next;
        content(html.slice(i, stop), parent);
        i = stop;
        continue;
      }
      if (html.startsWith('<!--', i)) {
        const close = html.indexOf('-->', i + 4);
        if (close < 0) return;
        if (parent.studio && !parent.hidden && html.startsWith(nullMarker, i)) emit('\0', parent);
        i = close + 3;
        continue;
      }
      doctype.lastIndex = i;
      if (doctype.test(html)) {
        i = doctype.lastIndex;
        continue;
      }
      opening.lastIndex = i;
      const token = opening.exec(html);
      if (!token) {
        if (/[!?/]/.test(html[i + 1])) return;
        content('<', parent);
        i++;
        continue;
      }
      i = opening.lastIndex;
      const tag = token[2].toLowerCase();
      const attributes = new Map<string, string>();
      attribute.lastIndex = i;
      for (let match = attribute.exec(html); match; match = attribute.exec(html)) {
        if (token[1]) return;
        const name = match[1].toLowerCase();
        if (/^(style|href|color|size|hidden|data-vn-link|data-vn-text)$/.test(name))
          attributes.set(name, decodeHTMLAttribute(match[2] ?? match[3] ?? match[4] ?? ''));
        i = attribute.lastIndex;
      }
      end.lastIndex = i;
      const close = end.exec(html);
      if (!close) return;
      i = end.lastIndex;
      if (token[1]) {
        if (stack.pop()?.tag !== tag) return;
        if (block.test(tag) && !parent.hidden) paragraph = true;
        continue;
      }
      if (skip.test(tag)) {
        if (!close[1]) {
          const closing = new RegExp('</' + tag + '\\s*>', 'ig');
          closing.lastIndex = i;
          if (!closing.test(html)) return;
          i = closing.lastIndex;
        }
        continue;
      }
      const style = appearance(parent, tag, attributes);
      if (!style) return;
      if (!style.hidden) {
        if (style.studio) studio = true;
        if (block.test(tag)) paragraph = true;
        if (tag === 'br' || tag === 'hr') emit('\n', style);
        const row = stack.at(-1);
        if ((tag === 'td' || tag === 'th') && row?.tag === 'tr') {
          if (row.cell) emit('\t', {});
          row.cell = true;
        }
      }
      if (!empty.test(tag) && !close[1]) {
        if (stack.length >= maxDepth) return;
        stack.push({ tag, style });
      }
    }
  } catch (error) {
    if (error instanceof RangeError) return;
    throw error;
  }
  if (stack.length || (!length && !studio)) return;
  const text = pieces.join('');
  if (!isStudioFieldText(text) || (runs.length && !isStudioTextRuns(text, runs))) return;
  return runs.length ? { text, runs } : { text };
}
