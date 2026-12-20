import { readFileSync } from 'node:fs';
import { BufferTarget, Mp4OutputFormat, Output, TextSubtitleSource } from 'mediabunny';
import { describe, expect, it } from 'vitest';
import { readMp4Text } from '../src/studio/embedded-mp4-text';

function words(...values: number[]) {
  const b = Buffer.alloc(values.length * 4);
  values.forEach((v, i) => b.writeUInt32BE(v >>> 0, i * 4));
  return b;
}

function box(type: string, ...parts: Buffer[]) {
  const data = Buffer.concat([Buffer.from(type), ...parts]);
  return Buffer.concat([words(4 + data.length), data]);
}

function tx3g(text: Buffer) {
  const size = Buffer.alloc(2);
  size.writeUInt16BE(text.length);
  return Buffer.concat([size, text]);
}

// The sample order used by FFmpeg mov_text. A leading empty sample and
// trailing zero-duration clear surround two cues interleaved with video.
function movie({
  edits = Buffer.alloc(0),
  title = '',
  first = Buffer.from('På väg\r\nhem!'),
  sibling = false,
} = {}) {
  const ftyp = box('ftyp', Buffer.from('isom'), words(0));
  const clear = Buffer.alloc(2);
  const a = tx3g(first);
  const b = tx3g(Buffer.from('\uFEFF⛴️', 'utf16le'));
  const mdat = box('mdat', clear, words(0), a, b, words(0), clear);
  const start = ftyp.length + 8;
  const stbl = box(
    'stbl',
    box('stsd', words(0, 1), box('tx3g', words(0, 1), Buffer.alloc(30))),
    box('stts', words(0, 3, 1, 150, 2, 600, 1, 0)),
    box('stsc', words(0, 3, 1, 1, 1, 2, 2, 1, 3, 1, 1)),
    box('stsz', words(0, 0, 4, 2, a.length, b.length, 2)),
    box('stco', words(0, 3, start, start + 6, start + 10 + a.length + b.length)),
  );
  const dinf = box('dinf', box('dref', words(0, 1), box('url ', words(1))));
  const handler = (name: string) => box('hdlr', words(0, 0), Buffer.from(name), Buffer.alloc(12));
  const mdia = box(
    'mdia',
    box('mdhd', words(0, 0, 0, 600, 1350, 0x4ee50000)), // swe
    handler('sbtl'),
    box('minf', dinf, stbl),
  );
  const track = box('trak', edits, mdia, box('udta', box('name', Buffer.from(title))));
  const moov = box(
    'moov',
    box('mvhd', words(0, 0, 0, 1000, 3000)),
    box('trak', box('mdia', handler('vide'))),
    track,
    sibling ? track : Buffer.alloc(0),
  );
  return Buffer.concat([ftyp, mdat, moov]);
}

function read(bytes: Buffer, durationMs = 3000) {
  return readMp4Text(Uint8Array.from(bytes).buffer, durationMs);
}

describe('embedded MP4 captions', () => {
  it('reads the FFmpeg movie with two soundtracks and timed subtitles', () => {
    expect(read(readFileSync('tests/fixtures/studio/tracks.mp4'), 1600)).toEqual([
      {
        name: 'Svenska',
        cues: [
          { startMs: 160, endMs: 610, text: 'En färja' },
          { startMs: 830, endMs: 1400, text: 'Över sundet' },
        ],
      },
    ]);
  });

  it('bounds reports even for invalid track headers', () => {
    const tracks = Array.from({ length: 200 }, () => box('trak'));
    const result = read(box('moov', ...tracks));
    expect(result).toHaveLength(16);
    expect(result.every((track) => !!track.reason)).toBe(true);
  });

  it('uses media ticks, sample-to-chunk runs, language and both UTF encodings', () => {
    expect(read(movie())).toEqual([
      {
        name: 'Captions · swe',
        cues: [
          { startMs: 250, endMs: 1250, text: 'På väg\nhem!' },
          { startMs: 1250, endMs: 2250, text: '⛴️' },
        ],
      },
    ]);
  });

  it('uses movie ticks for an empty edit and media ticks for the trim, clipping both ends', () => {
    const edits = box('edts', box('elst', words(0, 2, 500, -1, 65536, 1000, 450, 65536)));
    expect(read(movie({ edits, title: 'Över sundet' }))).toEqual([
      {
        name: 'Över sundet',
        cues: [
          { startMs: 500, endMs: 1000, text: 'På väg\nhem!' },
          { startMs: 1000, endMs: 1500, text: '⛴️' },
        ],
      },
    ]);
  });

  it('accepts 64-bit edits, rejecting repeated or variable-rate edits', () => {
    const edits = box('edts', box('elst', words(1 << 24, 1, 0, 800, 0, 900, 65536)));
    expect(read(movie({ edits }))[0].cues).toEqual([{ startMs: 0, endMs: 750, text: '⛴️' }]);
    for (const list of [
      [2, 500, 0, 65536, 1000, 0, 65536],
      [1, 2000, 0, 32768],
    ]) {
      const bad = box('edts', box('elst', words(0, ...list)));
      expect(read(movie({ edits: bad }))[0].reason).toMatch(/edits/);
    }
  });

  it('keeps good siblings and explains unsupported descriptions', () => {
    const data = movie({ sibling: true });
    data.write('enct', data.indexOf('tx3g'));
    const [protectedTrack, plainTrack] = read(data);
    expect(protectedTrack.reason).toMatch(/tx3g/);
    expect(protectedTrack.cues).toBeUndefined();
    expect(plainTrack.cues).toHaveLength(2);
  });

  it('rejects invalid text, modifiers, markup and tracks extending beyond the movie', () => {
    for (const first of [
      Buffer.of(0xff),
      Buffer.from('x'.repeat(513)),
      Buffer.from('<b>bold</b>'),
      Buffer.from('a\0b'),
    ]) {
      expect(read(movie({ first }))[0].reason).toBeTruthy();
    }
    const styled = movie();
    styled.writeUInt16BE(2, styled.indexOf('På väg') - 2);
    expect(read(styled)[0].reason).toMatch(/styles/);
    expect(read(movie(), 2249)[0].reason).toMatch(/timing/);
  });

  const unsupported: [string, (b: Buffer) => void][] = [
    ['external reference', (b) => b.writeUInt32BE(0, b.indexOf('url ') + 4)],
    ['foreign sample description', (b) => b.writeUInt16BE(2, b.indexOf('tx3g') + 10)],
    ['sample outside mdat', (b) => b.writeUInt32BE(8, b.indexOf('stco') + 12)],
    [
      'overlapping samples',
      (b) => b.writeUInt32BE(b.readUInt32BE(b.indexOf('stco') + 12), b.indexOf('stco') + 16),
    ],
    ['excessive samples', (b) => b.writeUInt32BE(0xffffffff, b.indexOf('stsz') + 12)],
    ['oversized run', (b) => b.writeUInt32BE(0xffffffff, b.indexOf('stts') + 12)],
    ['wrong duration', (b) => b.writeUInt32BE(1349, b.indexOf('mdhd') + 20)],
    ['invalid timescale', (b) => b.writeUInt32BE(0, b.indexOf('mvhd') + 16)],
    ['unfinished size', (b) => b.writeUInt32BE(0, b.indexOf('stsd') - 4)],
    ['fragmentation', (b) => b.write('moof', b.indexOf('ftyp'))],
  ];
  it.each(unsupported)('fails closed on %s', (_, mutate) => {
    const data = movie();
    mutate(data);
    expect(read(data)).toEqual([{ name: expect.any(String), reason: expect.any(String) }]);
  });

  it('returns a diagnostic for truncated movies and no tracks for a video alone', () => {
    const data = movie();
    for (const n of [0, 1, 8, 24, data.byteLength - 1])
      expect(read(data.subarray(0, n))[0].reason).toBeTruthy();
    data.write('vide', data.indexOf('sbtl'));
    expect(read(data)).toEqual([]);
  });

  it('reads plain WebVTT from the installed MP4 muxer, rejecting overlapping samples and positioning', async () => {
    async function mux(body: string) {
      const target = new BufferTarget();
      const out = new Output({ format: new Mp4OutputFormat(), target });
      const src = new TextSubtitleSource('webvtt');
      out.addSubtitleTrack(src, { name: 'English', languageCode: 'eng' });
      await out.start();
      await src.add('WEBVTT\n\n1\n00:00:00.500 --> 00:00:01.750\nHello\n\n' + body + '\n');
      await out.finalize();
      return readMp4Text(target.buffer!, 3000);
    }
    expect(await mux('00:00:02.500 --> 00:00:03.000\nGoodbye')).toEqual([
      {
        name: 'English',
        cues: [
          { startMs: 500, endMs: 1750, text: 'Hello' },
          { startMs: 2500, endMs: 3000, text: 'Goodbye' },
        ],
      },
    ]);
    for (const extra of [
      '00:00:01.000 --> 00:00:02.000\nOverlapping',
      '00:00:02.000 --> 00:00:03.000 line:1\nAligned',
      '00:00:02.000 --> 00:00:03.000\n&lt;b&gt;',
    ]) {
      const [track] = await mux(extra);
      expect(track.reason).toBeTruthy();
      expect(track.cues).toBeUndefined();
    }
  });
});
