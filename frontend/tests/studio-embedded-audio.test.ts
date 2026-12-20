// @vitest-environment node
import {
  BufferTarget,
  EncodedAudioPacketSource,
  EncodedPacket,
  Mp4OutputFormat,
  Output,
} from 'mediabunny';
import { expect, it } from 'vitest';
import { readEmbeddedAudio } from '../src/studio/embedded-audio';
import { studioMediaLimits, studioMediaTrackLimits } from '../src/studio/media-definition';

// Real MP4 edit lists with PCM packets. No WebCodecs or external tools needed.
async function movie(
  ...tracks: { start?: number; channels?: number; name?: string; languageCode?: string }[]
) {
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat(), target });
  const sources = tracks.map(({ name, languageCode }) => {
    const source = new EncodedAudioPacketSource('pcm-s16');
    output.addAudioTrack(source, { name, languageCode });
    return source;
  });
  await output.start();
  for (const [index, { start = 0, channels = 1 }] of tracks.entries()) {
    const data = new Int16Array(80 * channels).map((_, i) => 100 * (i + 1));
    await sources[index].add(new EncodedPacket(new Uint8Array(data.buffer), 'key', start, 0.01), {
      decoderConfig: { codec: 'pcm-s16', numberOfChannels: channels, sampleRate: 8000 },
    });
    sources[index].close();
  }
  await output.finalize();
  return target.buffer!;
}

it('keeps the original as the sole choice when there is just one stream', async () => {
  expect(await readEmbeddedAudio(await movie({}), 10)).toEqual([]);
});

it('trims preroll, keeps stereo samples interleaved after a delayed start and clips at the movie end', async () => {
  const buffer = await movie(
    { start: -0.005, languageCode: 'swe' },
    { start: 0.015, channels: 2, name: ' Sunset ', languageCode: 'eng' },
  );
  const [a, b] = await readEmbeddedAudio(buffer, 20);
  expect(a.name).toBe('Audio · swe');
  expect(b.name).toBe('Sunset');
  expect(a.file?.type).toBe('audio/wav');
  const first = new Int16Array(await a.file!.arrayBuffer(), 44);
  expect(first).toHaveLength(40);
  expect(first[0]).toBe(4100);
  expect(first.at(-1)).toBe(8000);
  const bytes = await b.file!.arrayBuffer();
  const header = new DataView(bytes);
  expect(header.getUint16(22, true)).toBe(2);
  expect(header.getUint32(24, true)).toBe(8000);
  expect(header.getUint32(40, true)).toBe(bytes.byteLength - 44);
  const second = new Int16Array(bytes, 44);
  expect(second).toHaveLength(320);
  expect(second.slice(0, 240).every((x) => x === 0)).toBe(true);
  expect([...second.slice(240, 244)]).toEqual([100, 200, 300, 400]);
  expect(second.at(-1)).toBe(8000);
});

it('reports individual failures without dropping the remaining soundtrack', async () => {
  const buffer = await movie({ channels: 3 }, { start: 535 }, {});
  const [surround, oversized, usable] = await readEmbeddedAudio(buffer, 536000);
  expect(surround.reason).toMatch(/stereo/);
  expect(oversized.reason).toMatch(/8 MiB/);
  expect(oversized.file).toBeUndefined();
  expect(usable.name).toBe('Audio 3');
  expect(usable.file?.size).toBe(44 + 160);
});

it('bounds total decoded bytes and the number of short streams', async () => {
  const delayed = { start: 400 };
  const items = await readEmbeddedAudio(await movie(delayed, delayed, delayed), 401000);
  expect(items[2].reason).toMatch(/16 MiB/);
  expect(items.reduce((sum, item) => sum + (item.file?.size ?? 0), 0)).toBeLessThanOrEqual(
    studioMediaLimits.projectBytes,
  );
  const count = studioMediaTrackLimits.tracks;
  const many = await readEmbeddedAudio(await movie(...Array(count + 4).fill({})), 10);
  expect(many.filter((item) => item.file)).toHaveLength(count);
  expect(many.at(-1)?.reason).toMatch(/first 16/);
});

it('honours cancellation before and during reading', async () => {
  const buffer = await movie({}, {});
  const cancel = new AbortController();
  const active = readEmbeddedAudio(buffer, 10, cancel.signal);
  cancel.abort();
  await expect(active).rejects.toBe(cancel.signal.reason);
  await expect(readEmbeddedAudio(buffer, 10, cancel.signal)).rejects.toBe(cancel.signal.reason);
});
