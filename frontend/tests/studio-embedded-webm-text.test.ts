import { expect, it } from 'vitest';
import { readWebmText } from '../src/studio/embedded-webm-text';

// Construct small EBML elements. The video/audio payloads are deliberately
// omitted so these tests need neither codecs nor external tools.
const utf8 = (text: string) => Array.from(new TextEncoder().encode(text));
function uint(n: number) {
  const bytes = [n & 255];
  while ((n = n >>> 8)) bytes.unshift(n & 255);
  return bytes;
}
function element(id: number, ...parts: number[][]) {
  const bytes = parts.flat();
  const size = bytes.length;
  const length =
    size < 127
      ? [128 + size]
      : size < 16383
        ? [64 + (size >> 8), size & 255]
        : [32 + (size >> 16), (size >> 8) & 255, size & 255];
  return [...uint(id), ...length, ...bytes];
}
const field = (id: number, n: number) => element(id, uint(n));
const title = element(0x536e, utf8('Svenska'));
const language = element(0x22b59c, utf8('swe'));
function track(n = 2, extra: number[] = title, codec = 'D_WEBVTT/SUBTITLES', type = 0x11) {
  return element(0xae, field(0xd7, n), field(0x83, type), element(0x86, utf8(codec)), extra);
}
function block(track: number, offset: number, data: number[], flags = 0) {
  const n = track > 126 ? [0x40, track] : [0x80 + track];
  return element(0xa1, n, [(offset >> 8) & 255, offset & 255, flags], data);
}
function cue(n: number, offset: number, duration: number, text: string) {
  return element(0xa0, block(n, offset, utf8('\n\n' + text)), field(0x9b, duration));
}
function cluster(time: number, ...blocks: number[][]) {
  return element(0x1f43b675, field(0xe7, time), ...blocks);
}
function webm(tracks: number[], ...elements: number[][]) {
  const header = element(0x1a45dfa3, element(0x4282, utf8('webm')));
  const segment = element(
    0x18538067,
    element(0x1654ae6b, track(1, [], 'V_VP8', 1), tracks),
    ...elements,
  );
  return Uint8Array.from([...header, ...segment]).buffer;
}

it('reads independent WebVTT subtitle and caption tracks across WebM clusters', () => {
  const tracks = [
    ...track(2, [...title, ...language]),
    ...track(130, language, 'D_WEBVTT/CAPTIONS'),
  ];
  const info = element(0x1549a966, field(0x2ad7b1, 500_000));
  const first = element(0xa0, field(0x9b, 1500), block(2, -100, utf8('id\r\n\r\nNästa\r\nFärjan')));
  const video = element(0xa3, [0x81, 0, 0, 128], utf8('\n\nNot a caption'));
  const file = webm(
    tracks,
    info,
    cluster(1100, video, first, cue(130, 0, 1000, 'Next')),
    cluster(3000, cue(2, 0, 2000, 'Skärgård')),
  );
  expect(readWebmText(file, 2500)).toEqual([
    {
      name: 'Svenska',
      cues: [
        { startMs: 500, endMs: 1250, text: 'Nästa\nFärjan' },
        { startMs: 1500, endMs: 2500, text: 'Skärgård' },
      ],
    },
    { name: 'Captions · swe', cues: [{ startMs: 550, endMs: 1050, text: 'Next' }] },
  ]);
});

it('does not expose video, audio or metadata as captions', () => {
  expect(
    readWebmText(
      webm([...track(2, [], 'A_OPUS', 2), ...track(3, [], 'D_WEBVTT/METADATA', 0x21)]),
      100,
    ),
  ).toEqual([]);
});

it('reports unsupported or encoded tracks without reading their content', () => {
  const file = webm(
    [...track(2, element(0x6d80)), ...track(3, [], 'S_TEXT/UTF8'), ...track(4, field(0x56aa, 10))],
    cluster(0, cue(2, 0, 10, 'Hidden'), cue(3, 0, 10, 'Hidden'), cue(4, 0, 10, 'Hidden')),
  );
  expect(readWebmText(file, 100)).toEqual([
    { name: 'WebVTT 2', reason: expect.stringMatching(/encrypted/) },
    { name: 'WebVTT 3', reason: expect.stringMatching(/WebVTT/) },
    { name: 'WebVTT 4', reason: expect.stringMatching(/timing/) },
  ]);
});

it('rejects the whole affected track for invalid timing, data, settings or markup', () => {
  const duration = field(0x9b, 50);
  for (const bad of [
    cue(2, 49, 50, 'Overlap'),
    cue(2, 60, 50, 'Outside'),
    cue(2, 50, 0, 'Zero duration'),
    cue(2, 50, 50, ' '),
    cue(2, 50, 50, '\0'),
    cue(2, 50, 50, '<i>Text</i>'),
    cue(2, 50, 50, 'x'.repeat(513)),
    element(0xa0, block(2, 50, utf8('id\nline:20%\nText')), duration),
    element(0xa0, block(2, 50, utf8('\n\nText'), 2), duration),
    element(0xa0, block(2, 50, [10, 10, 255]), duration),
    element(0xa0, block(2, 50, utf8('\n\nText'))),
    element(0xa3, [0x82, 0, 50, 0], utf8('\n\nText')),
  ]) {
    const file = webm(
      [...track(), ...track(3, language)],
      cluster(0, cue(2, 0, 50, 'First'), bad, cue(3, 0, 100, 'Other')),
    );
    expect(readWebmText(file, 100)).toEqual([
      { name: 'Svenska', reason: expect.any(String) },
      { name: 'Captions · swe', cues: [{ startMs: 0, endMs: 100, text: 'Other' }] },
    ]);
  }
});

it('enforces the Studio cue limit without returning a truncated track', () => {
  const blocks = Array.from({ length: 1000 }, (_, i) => cue(2, i, 1, 'a'));
  expect(readWebmText(webm(track(), cluster(0, ...blocks)), 1000)[0].cues).toHaveLength(1000);
  expect(readWebmText(webm(track(), cluster(0, ...blocks, cue(2, 1000, 1, 'a'))), 1001)).toEqual([
    { name: 'Svenska', reason: expect.stringMatching(/1,000/) },
  ]);
});

it('limits inspection to 16 tracks and 1 MiB per track', () => {
  const tracks = Array.from({ length: 20 }, (_, i) => track(i + 2, []));
  const first = Array.from({ length: 20 }, (_, i) => cue(i + 2, 0, 1, 'a'));
  const options = readWebmText(webm(tracks.flat(), cluster(0, ...first)), 1);
  expect(options.filter((t) => t.cues)).toHaveLength(16);
  expect(options.at(-1)?.reason).toMatch(/first 16/);

  // A single cue can be within Studio's UTF-16 limit yet use many UTF-8 bytes.
  const text = '海'.repeat(512);
  const large = Array.from({ length: 700 }, (_, i) => cue(2, i, 1, text));
  expect(readWebmText(webm(track(), cluster(0, ...large)), 700)).toEqual([
    { name: 'Svenska', reason: expect.stringMatching(/1 MiB/) },
  ]);
});

it('stays inside each EBML parent and refuses invalid or ambiguous sizes and track IDs', () => {
  const good = cluster(0, cue(2, 10, 90, 'Test'));
  for (const file of [
    webm(track(), good).slice(0, -1),
    webm(track(), good, [0, 0]),
    webm(track(), good, cluster(2, [0xa0, 0xfe]), element(0xec, Array(200).fill(0))),
    webm(track(), good, [0xa0, 0xff]),
    webm(track(), good, [0xa0, 1, 254, 254, 254, 254, 254, 254, 254]),
    webm([...track(), ...track()], good),
  ]) {
    expect(readWebmText(file, 100)).toEqual([
      { name: 'WebM captions', reason: expect.any(String) },
    ]);
  }
});
