import { afterEach, expect, it, vi } from 'vitest';
import { BEHAVIOR_LIMITS } from '../src/behaviors/language-contract';
import { studioTextRunLimit, type StudioTextRun } from '../src/behaviors/text-runs';
import { studioTextFromHtml, studioTextToHtml } from '../src/behaviors/text-html';

afterEach(() => vi.restoreAllMocks());

const textLimit = BEHAVIOR_LIMITS.sourceLength;
const fragmentLimit = 1_048_576;
const title = {
  text: '\t  🪐\nA B\n\n<&>"\'\t ',
  runs: [
    {
      start: 0,
      end: 3,
      color: '#ff2aB4',
      fontWeight: 'normal',
      fontStyle: 'italic',
      fontSizePx: 6,
    },
    { start: 3, end: 5, fontWeight: 'bold', link: 'Read "Part 1" & <sign> 🪐' },
    { start: 5, end: 6, fontWeight: 'bold', link: 'Read "Part 1" & <sign> 🪐' },
    { start: 7, end: 9, fontStyle: 'normal', fontSizePx: 192 },
    { start: 11, end: 13, link: 'Chapter 2' },
  ],
} as const;

it('round trips exact UTF-16 runs, explicit normal styles, links and whitespace', () => {
  const html = studioTextToHtml(title);
  expect(html).toContain('white-space:pre-wrap');
  expect(html).toContain('color:#ff2aB4');
  expect(html).toContain('font-weight:normal');
  expect(html).toContain('font-size:192px');
  expect(html).toContain('data-vn-link="Read &quot;Part 1&quot; &amp; &lt;sign&gt; 🪐"');
  expect(html).not.toContain('href=');
  expect(studioTextFromHtml(html)).toEqual(title);
  expect(studioTextFromHtml(studioTextToHtml({ text: '' }))).toEqual({ text: '' });
});

it('escapes both visible text and link data and never imports a navigation action', () => {
  const value = {
    text: '</span><img src=x onerror=alert(1)> &lt;b&gt;',
    runs: [
      { start: 0, end: 2, link: '" onclick="alert(1)' },
      { start: 2, end: 6, link: 'https://example.test' },
    ],
  };
  const html = studioTextToHtml(value);
  expect(html).not.toMatch(/<img|\sonclick="|href=/i);
  expect(studioTextFromHtml(html)).toEqual(value);
  expect(
    studioTextFromHtml(
      '<a href="https://example.test">Web</a> <a href="javascript:alert(1)">No</a> <a href="#Step-2">Go</a>',
    ),
  ).toEqual({
    text: 'Web No Go',
    runs: [{ start: 7, end: 9, link: 'Step-2' }],
  });
});

it('preserves Studio control characters without raw NUL or interpreting literal marker text', () => {
  const value = {
    text: 'A\0\0B\u0001\u007f\uffff<!--vn-null-->',
    runs: [{ start: 0, end: 4, link: 'Chapter' }],
  };
  const encoded = studioTextToHtml(value);
  expect(encoded).not.toContain('\0');
  expect(studioTextFromHtml(encoded)).toStrictEqual(value);
  expect(studioTextFromHtml('x<!--vn-null-->y')).toEqual({ text: 'xy' });
});

it.each([
  ['<meta charset="utf-8"><!-- comment --><span style="font-weight:400">', '</span>'],
  [
    '\uFEFF<!DOCTYPE html><html><head><title>Example</title></head><body style="color:blue">',
    '</body></html>',
  ],
  [
    'Version:0.9\r\nStartHTML:00000123\r\n<body>Before<!--StartFragment-->',
    '<!--EndFragment-->After</body>',
  ],
])('recognizes Studio content inside a clipboard or document wrapper %s', (prefix, suffix) => {
  const html = studioTextToHtml(title).replace(/\n/g, '\r\n');
  expect(studioTextFromHtml(prefix + html + suffix)).toEqual(title);
});

it('imports paragraphs and nested inline styles with a normal-weight override', () => {
  expect(
    studioTextFromHtml(
      '<P><STRONG>One <i>two</i><span style="font-weight: 400">!</span></STRONG></P>\n' +
        '<div style="font-size: 12pt; color: rgb(7, 32, 255)">Å🪐</div>\n' +
        '<p><font size=4 color="#0Ab">End</font></p>',
    ),
  ).toEqual({
    text: 'One two!\nÅ🪐\nEnd',
    runs: [
      { start: 0, end: 4, fontWeight: 'bold' },
      { start: 4, end: 7, fontWeight: 'bold', fontStyle: 'italic' },
      { start: 7, end: 8, fontWeight: 'normal' },
      { start: 9, end: 12, fontSizePx: 16, color: '#0720ff' },
      { start: 13, end: 16, fontSizePx: 18, color: '#00AAbb' },
    ],
  });
});

it('imports legacy HTML file wrappers and separates table cells with tabs', () => {
  const html =
    '<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "https://example.test/strict.dtd">' +
    '<html><body><table><tr><th>One</th><th>Two</th></tr>' +
    '<tr><td>A</td><td>B</td></tr></table></body></html>';
  expect(studioTextFromHtml(html)).toEqual({ text: 'One\tTwo\nA\tB' });
});

it('collapses ordinary spaces, decodes entities once and preserves tabs and blank lines in preformatted content', () => {
  const html =
    '  One  &lt;word&gt;   <em>two</em>&nbsp; &#x1fa90;<br/>A &amp;lt; B' +
    '<div><br></div><pre>  C\r\n\t D  </pre><span style="white-space: pre-wrap"> \t\n </span>';
  expect(studioTextFromHtml(html)).toEqual({
    text: 'One <word> two\u00a0 🪐\nA &lt; B\n\n  C\n\t D  \n \t\n ',
    runs: [{ start: 11, end: 14, fontStyle: 'italic' }],
  });
});

it('uses an inert text parser, keeping only supported visible content', () => {
  const create = vi.spyOn(document, 'createElement');
  const parse = vi.spyOn(DOMParser.prototype, 'parseFromString');
  const original = document.body.innerHTML;
  const html =
    '<!doctype html><html><head><base href="https://example.test/"><link rel="stylesheet" href="style.css"></head><body>' +
    '<script>if(x<1)y()</script><style>@import "style.css";</style><img src=x onerror="x()">' +
    '<iframe src="https://example.test/">invisible</iframe><svg><script>alert()</script></svg>' +
    '<span style="display:none">hidden</span><span hidden><span data-vn-text="1">still hidden</span></span>' +
    '<B onclick="1 > 0" style="background:url(test); color:red">Visible</B></body></html>';
  expect(studioTextFromHtml(html)).toEqual({
    text: 'Visible',
    runs: [{ start: 0, end: 7, fontWeight: 'bold', color: '#ff0000' }],
  });
  expect(create).not.toHaveBeenCalled();
  expect(parse).not.toHaveBeenCalled();
  expect(document.body.innerHTML).toBe(original);
});

it('accepts the exact source, text and range limits, coalescing only external adjacent marks', () => {
  const full = '<p>x</p><!--' + 'a'.repeat(fragmentLimit - 15) + '-->';
  expect(full.length).toBe(fragmentLimit);
  expect(studioTextFromHtml(full)).toEqual({ text: 'x' });
  expect(studioTextFromHtml(full + ' ')).toBeUndefined();
  const value = {
    text: '🪐'.repeat(textLimit / 2),
    runs: Array.from({ length: studioTextRunLimit }, (_, i) => ({
      start: i * 2,
      end: i * 2 + 2,
      link: 'A',
    })),
  };
  expect(studioTextFromHtml(studioTextToHtml(value))).toEqual(value);
  expect(studioTextFromHtml('<b>x</b>'.repeat(200))).toEqual({
    text: 'x'.repeat(200),
    runs: [{ start: 0, end: 200, fontWeight: 'bold' }],
  });
  expect(studioTextFromHtml('<b>x</b>y'.repeat(studioTextRunLimit + 1))).toBeUndefined();
  expect(studioTextFromHtml('<pre>' + value.text + 'x</pre>')).toBeUndefined();
});

it.each([
  '',
  '<script>x()</script>',
  '<img src=x>',
  '<p>text</i>',
  '<div>unfinished',
  '<div style="open>',
  '<!--',
  '<span data-vn-link=" bad">x</span>',
  '<span data-vn-link="' + 'x'.repeat(129) + '">x</span>',
  '<span style="font-size:193px">big</span>',
  '<span style="font-size:3pt">tiny</span>',
  '<div>\uD800</div>',
  '<pre>x\0y</pre>',
  '<div>'.repeat(129) + 'x' + '</div>'.repeat(129),
])('rejects invalid or unrepresentable markup %#', (html) => {
  expect(studioTextFromHtml(html)).toBeUndefined();
});

it('refuses invalid markup-generating values and oversized static Cast text on export', () => {
  for (const text of ['\uD800', '\r\n', 'x'.repeat(textLimit + 1)])
    expect(() => studioTextToHtml({ text })).toThrow(RangeError);
  for (const run of [
    { start: 0, end: 1, link: 'unsafe' },
    { start: 0, end: 2, color: 'red; background:url(x)' },
    { start: 0, end: 2, link: '\n' },
    { start: 0, end: 2, fontSizePx: 1 },
  ] satisfies StudioTextRun[])
    expect(() => studioTextToHtml({ text: '🪐', runs: [run] })).toThrow(RangeError);
});
