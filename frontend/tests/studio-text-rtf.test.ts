import { describe, expect, it } from 'vitest';
import { studioTextFromRtf, studioTextToRtf } from '../src/behaviors/text-rtf';

const rtf = String.raw;

describe('Studio RTF interchange', () => {
  it('round-trips LF, tabs, whitespace, literal RTF controls, Unicode and exact inline attributes', () => {
    const value = {
      text: ' A🪐\nB\t{Å}  \\b \\par \n\n',
      runs: [
        { start: 1, end: 4, color: '#aA3eFF', fontSizePx: 15, link: 'Open 🪐' },
        { start: 4, end: 6, color: '#aA3eFF', fontSizePx: 15, link: 'Open 🪐' },
        { start: 6, end: 7, fontWeight: 'normal', fontStyle: 'normal' },
        { start: 7, end: 10, fontWeight: 'bold', fontStyle: 'italic', color: '#000000' },
        { start: 11, end: 14, link: 'https://example.invalid/{\\field}' },
      ],
    } as const;
    const source = studioTextToRtf(value);
    expect(source).toMatch(/^\{\\rtf1\\ansi[\x20-\x7e]*\}$/);
    expect(source).toContain(rtf`\red170\green62\blue255;`);
    expect(source).toContain(rtf`\b0\i0`);
    expect(source).toContain(rtf`\fs23`);
    expect(source).toContain(rtf`\ul`);
    expect(source).not.toContain('example.invalid');
    expect(source).not.toContain('\\field');
    expect(studioTextFromRtf(source)).toStrictEqual(value);
  });

  it('keeps plain text plain and uses valid half-point sizes for every Studio font size', () => {
    for (const text of ['', ' ', '\n', '  a\n\té𝄞 \n', '{}\\', '\0\u0001\u007f\uffff']) {
      expect(studioTextFromRtf(studioTextToRtf({ text }))).toStrictEqual({ text });
    }
    for (let fontSizePx = 6; fontSizePx <= 192; fontSizePx++) {
      const field = { text: 'x', runs: [{ start: 0, end: 1, fontSizePx }] };
      expect(studioTextFromRtf(studioTextToRtf(field))).toStrictEqual(field);
    }
  });

  it('reads nested formatting, resets, color tables, punctuation and escaped ANSI bytes', () => {
    const source = rtf`{\rtf1\ansi\ansicpg1252\deff0
{\fonttbl{\f0\fswiss Arial;}}{\colortbl;\red1\green17\blue255;}
\pard\f0\fs24 A{\b B{\cf1\i C}D}E\plain \ldblquote F\'94\emdash\~\'80\line G\par H\tab I}`;
    expect(studioTextFromRtf(source)).toEqual({
      text: 'ABCDE“F”—\u00a0€\nG\nH\tI',
      runs: [
        { start: 0, end: 1, fontSizePx: 16 },
        { start: 1, end: 2, fontSizePx: 16, fontWeight: 'bold' },
        {
          start: 2,
          end: 3,
          fontSizePx: 16,
          fontWeight: 'bold',
          fontStyle: 'italic',
          color: '#0111ff',
        },
        { start: 3, end: 4, fontSizePx: 16, fontWeight: 'bold' },
        { start: 4, end: 5, fontSizePx: 16 },
      ],
    });
    expect(studioTextFromRtf(rtf`{\rtf1{\b A}{\b B}\b0 C}`)).toEqual({
      text: 'ABC',
      runs: [
        { start: 0, end: 2, fontWeight: 'bold' },
        { start: 2, end: 3, fontWeight: 'normal' },
      ],
    });
  });

  it('reads scoped Unicode fallbacks and escaped line breaks from macOS text editors', () => {
    expect(
      studioTextFromRtf(rtf`{\rtf1\ansi\uc1\u197\'c5{\uc2\u946??}\u246?\u-10179?\u-8704?}`),
    ).toEqual({ text: 'Åβö😀' });
    const source = rtf`{\rtf1\ansi\ansicpg1252\cocoartf2908
{\fonttbl\f0\fswiss\fcharset0 Helvetica-Light;}
{\colortbl;\red255\green255\blue255;}{\*\expandedcolortbl;;}
\pard\f0\fs24 \cf0 Hi \uc0\u55357 \u56832 \
	\'d6 \{x\} \\ ok\
}`;
    const text = 'Hi 😀\n\tÖ {x} \\ ok\n';
    expect(studioTextFromRtf(source)).toEqual({
      text,
      runs: [{ start: 0, end: text.length, fontSizePx: 16 }],
    });
    expect(studioTextFromRtf(rtf`{\rtf1\ansicpg65001 \'c3\'a5}`)).toEqual({ text: 'å' });
  });

  it('drops object data, hidden text and field instructions, keeping only the visible label', () => {
    const source = rtf`{\rtf1{\info{\author Hidden}}{\*\unknown {\b Skip}}{\header Head}
{\pict\pngblip 0000}{\object{\*\objdata DATA}{\result Ignore}}
{\field{\*\fldinst HYPERLINK "https://example.invalid/"}{\fldrslt{\ul Open}}}
{\v Private}{\footer Footer}}`;
    expect(studioTextFromRtf(source)).toStrictEqual({ text: 'Open' });
    const text = rtf`{\field{\*\fldinst HYPERLINK "https://example.invalid/"}}`;
    expect(studioTextFromRtf(studioTextToRtf({ text }))).toStrictEqual({ text });
  });

  it('fails atomically on invalid groups, unsupported bytes, broken Unicode or unrepresentable ranges', () => {
    for (const source of [
      '',
      'abc',
      rtf`{\rtf2 newer}`,
      rtf`{\rtf1 abc`,
      rtf`{\rtf1 abc}}`,
      rtf`{\rtf1 abc}junk`,
      rtf`{\rtf1{\rtf1 a}}`,
      rtf`{\rtf1 bad\'zz}`,
      rtf`{\rtf1 \ansicpg98765 \'e9}`,
      rtf`{\rtf1{\pict\bin2 aa}}`,
      rtf`{\rtf1 \u-32769?}`,
      rtf`{\rtf1 \u55357?}`,
      rtf`{\rtf1 {\b\u55357?}\u56832?}`,
      rtf`{\rtf1 \uc-1\u123?}`,
      rtf`{\rtf1 \fs289 x}`,
      rtf`{\rtf1 \cf1 red}`,
      rtf`{\rtf1{\colortbl;\red999;} bad}`,
      rtf`{\rtf1 {\*\vnrun :000a}bad}`,
      rtf`{\rtf1 {\*\vnrun :00ff1}bad}`,
    ])
      expect(studioTextFromRtf(source), source).toBeUndefined();
    expect(() => studioTextToRtf({ text: 'x', runs: [{ start: 0, end: 1, link: ' ' }] })).toThrow(
      RangeError,
    );
    expect(() => studioTextToRtf({ text: '\ud800' })).toThrow(RangeError);
  });

  it('bounds input, nesting, output and runs, and round-trips the largest allowed field', () => {
    expect(studioTextFromRtf('{\\rtf1 ' + ' '.repeat(1_048_576) + '}')).toBeUndefined();
    expect(studioTextFromRtf('{\\rtf1 ' + '{'.repeat(129) + 'x' + '}'.repeat(130))).toBeUndefined();
    expect(studioTextFromRtf('{\\rtf1 ' + 'x'.repeat(16_385) + '}')).toBeUndefined();
    expect(studioTextFromRtf('{\\rtf1 ' + '{\\b x}y'.repeat(129) + '}')).toBeUndefined();
    const text = '😀'.repeat(8192);
    const runs = Array.from({ length: 128 }, (_, i) => ({
      start: i * 128,
      end: (i + 1) * 128,
      link: 'a'.repeat(128),
    }));
    const source = studioTextToRtf({ text, runs });
    expect(source.length).toBeLessThan(1_048_576);
    expect(studioTextFromRtf(source)).toStrictEqual({ text, runs });
    expect(() => studioTextToRtf({ text: text + 'x' })).toThrow(RangeError);
  });
});
