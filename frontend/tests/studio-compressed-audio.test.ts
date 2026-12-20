import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { StorageError } from '../src/model/errors';
import { inspectStudioAudio } from '../src/studio/compressed-audio';

function original(file: string) {
  return readFileSync(new URL('../src/studio/template-fixtures/' + file, import.meta.url));
}
const inspect = (data: Uint8Array) => inspectStudioAudio(Uint8Array.from(data).buffer);

it.each([
  ['chime.mp3', 'audio/mpeg', 'MP3', 64],
  ['chime-vorbis.ogg', 'audio/ogg', 'Ogg Vorbis', 22],
  ['chime-opus.ogg', 'audio/ogg', 'Ogg Opus', 7],
  ['chime.flac', 'audio/flac', 'FLAC', 0],
] as const)(
  'uses the original 2 s sample clock in %s and bounds decoder padding',
  (file, mime, codec, paddingMs) => {
    const fileData = original(file);
    const buffer = Uint8Array.from(fileData);
    expect(inspectStudioAudio(buffer.buffer)).toEqual({
      mime,
      codec,
      durationMs: 2000,
      paddingMs,
      ...(codec !== 'MP3' && {
        pcm: { channels: codec === 'Ogg Vorbis' ? 2 : 1, rate: 48_000, samples: 96_000 },
      }),
    });
    expect(Buffer.from(buffer)).toEqual(fileData);
    for (const length of [4, 9, 16, 24, 40, 65, fileData.length - 1]) {
      expect(() => inspect(fileData.subarray(0, length))).toThrow(StorageError);
    }
  },
);

it('distinguishes unsupported input from corrupt media and refuses ID3-only data', () => {
  for (const text of ['', 'RIFF1234WAVE', 'garbage OpusHead', 'not an ID3 file', 'fLa']) {
    expect(inspect(Buffer.from(text))).toBeUndefined();
  }
  for (const input of [
    Buffer.from('ID3'),
    Buffer.from([73, 68, 51, 4, 0, 0, 0, 0, 0, 128]),
    Buffer.from([73, 68, 51, 4, 0, 16, 0, 0, 0, 2, 0, 0]),
    Buffer.from([0xff, 0xf1, 0x4c, 0x80]), // ADTS AAC
    Buffer.from([0xff, 0xfd, 0xa0, 0]), // MPEG Layer II
    Buffer.from([0xff, 0xfb, 0xa0, 0]), // truncated frame
  ]) {
    expect(() => inspect(input)).toThrow(expect.objectContaining({ status: 422 }));
  }
});

function frame(header: number[], size: number) {
  const bytes = Buffer.alloc(size);
  bytes.set(header);
  return bytes;
}

it('walks an untagged MP3 frame-by-frame across bitrate and padding changes, including low rates', () => {
  // 48 kHz MPEG 1 layer III, 128 and 192 kb/s, second frame padded.
  const first = frame([255, 0xfb, 0x94, 0x44], 384);
  const second = frame([255, 0xfb, 0xb6, 0x44], 577);
  const low = frame([255, 0xf3, 0x88, 0xc0], 288); // 16 kHz, MPEG 2
  const lowest = frame([255, 0xe3, 0x88, 0xc0], 576); // 8 kHz, MPEG 2.5
  expect(inspect(Buffer.concat([first, second]))?.durationMs).toBe(48);
  expect(inspect(Buffer.concat([low, low]))?.durationMs).toBe(72);
  expect(inspect(Buffer.concat([lowest, lowest]))?.durationMs).toBe(144);
  expect(() => inspect(Buffer.concat([first, low]))).toThrow(/MP3/);
});

it('accounts for synchsafe tag sizes, a v2.4 footer, a trailing v1 tag and Xing gapless samples', () => {
  const tags = Buffer.from([4, 0, 16, 0, 0, 1, 7]);
  const header = Buffer.concat([
    Buffer.from('ID3'),
    tags,
    Buffer.alloc(135),
    Buffer.from('3DI'),
    tags,
  ]);
  const tail = Buffer.alloc(128);
  tail.write('TAG');
  const info = frame([255, 0xfb, 0x94, 0x44], 384);
  info.write('Xing', 36);
  info.writeUInt32BE(1, 40);
  info.writeUInt32BE(2, 44);
  info.write('LAME3.100', 48);
  info.writeUIntBE((576 << 12) + 192, 69, 3);
  const data = frame([255, 0xfb, 0x94, 0x44], 384);
  const complete = () => Buffer.concat([header, info, data, data, tail]);
  expect(inspect(complete())).toEqual({
    mime: 'audio/mpeg',
    codec: 'MP3',
    durationMs: 32,
    paddingMs: 40,
  });
  info.writeUInt32BE(3, 44);
  expect(() => inspect(complete())).toThrow(/MP3/);
});

it('requires a single Ogg Vorbis or Opus stream and complete ordered pages', () => {
  const opus = original('chime-opus.ogg');
  const vorbis = original('chime-vorbis.ogg');
  expect(() => inspect(Buffer.concat([opus, vorbis]))).toThrow(/single Ogg/);
  const tags = opus.indexOf('OggS', 4);
  const changed = Buffer.from(opus);
  changed[tags + 14] ^= 1;
  expect(() => inspect(changed)).toThrow(/multiplexed/);
  const video = Buffer.from(vorbis);
  video.write('theora', video.indexOf('vorbis'));
  expect(() => inspect(video)).toThrow(/Vorbis or Opus/);
  for (const index of [tags + 18, opus.length - 1]) {
    const corrupt = Buffer.from(opus);
    corrupt[index] ^= 1;
    expect(() => inspect(corrupt)).toThrow(/Ogg/);
  }
});

it('checks STREAMINFO, variable-length metadata and the FLAC frame checksum', () => {
  const flac = original('chime.flac');
  // The first complete frame still has a valid CRC when the second goes missing.
  const sync = Buffer.of(0xff, 0xf8);
  const second = flac.indexOf(sync, flac.indexOf(sync) + 2);
  expect(second).toBeGreaterThan(0);
  expect(() => inspect(flac.subarray(0, second))).toThrow(/FLAC/);
  for (const [at, size] of [
    [4, 4],
    [8, 2],
    [18, 3],
    [22, 4],
    [42, 4],
    [flac.length - 2, 2],
  ]) {
    const bad = Buffer.from(flac);
    bad.fill(0, at, at + size);
    expect(() => inspect(bad)).toThrow(/FLAC/);
  }
});
