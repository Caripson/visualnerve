import { AudioSampleSink, BufferSource, Input, MP4, WEBM, type InputAudioTrack } from 'mediabunny';
import { studioMediaLimits, studioMediaTrackLimits } from './media-definition';

export type EmbeddedAudio = { name: string; file?: File; reason?: string };
const headerSize = 44;

// Keep the extracted file playable by the same Studio and Player path as any Cast WAV.
function waveFile(bytes: Uint8Array<ArrayBuffer>, channels: number, rate: number) {
  const view = new DataView(bytes.buffer);
  const ascii = new TextEncoder();
  bytes.set(ascii.encode('RIFF'), 0);
  view.setUint32(4, bytes.byteLength - 8, true);
  bytes.set(ascii.encode('WAVEfmt '), 8);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  bytes.set(ascii.encode('data'), 36);
  view.setUint32(40, bytes.byteLength - headerSize, true);
  return new File([bytes], 'Soundtrack.wav', { type: 'audio/wav' });
}

async function extract(
  track: InputAudioTrack,
  name: string,
  durationMs: number,
  budget: number,
  signal: AbortSignal,
): Promise<EmbeddedAudio> {
  const channels = await track.getNumberOfChannels();
  const rate = await track.getSampleRate();
  if (channels !== 1 && channels !== 2) return { name, reason: 'Choose mono or stereo audio.' };
  if (!Number.isInteger(rate) || rate < 1 || rate > 192000 || !(await track.canDecode()))
    return { name, reason: 'This browser cannot decode this audio format.' };

  const stride = 2 * channels;
  const frames = Math.round((durationMs * rate) / 1000);
  const capacity = Math.min(
    frames,
    Math.floor((Math.min(studioMediaLimits.assetBytes, budget) - headerSize) / stride),
  );
  const tooLarge = {
    name,
    reason:
      budget < studioMediaLimits.assetBytes
        ? 'Extracted audio exceeds the 16 MiB media budget.'
        : 'This audio would exceed 8 MiB as a WAV.',
  };
  if (capacity <= 0) return tooLarge;
  const bytes = new Uint8Array(headerSize + stride * capacity);
  let length = 0;
  // Decode from the first packet, including codec preroll. Copy by presentation
  // timestamp so a delayed start or a gap leaves silence on the movie clock.
  for await (const sample of new AudioSampleSink(track).samples(undefined, durationMs / 1000)) {
    try {
      signal.throwIfAborted();
      if (sample.numberOfChannels !== channels || sample.sampleRate !== rate)
        return { name, reason: 'The decoded audio format differs from the track metadata.' };
      const first = Math.round(sample.timestamp * rate);
      const start = Math.max(0, first);
      const end = Math.min(frames, first + sample.numberOfFrames);
      if (end <= start) continue;
      if (end > capacity) return tooLarge;
      sample.copyTo(bytes.subarray(headerSize + start * stride, headerSize + end * stride), {
        planeIndex: 0,
        format: 's16',
        frameOffset: start - first,
        frameCount: end - start,
      });
      length = Math.max(length, end);
    } finally {
      sample.close();
    }
  }
  if (!length) return { name, reason: 'No audio samples fall inside the video.' };
  return { name, file: waveFile(bytes.subarray(0, headerSize + length * stride), channels, rate) };
}

async function readTracks(
  input: Input,
  durationMs: number,
  signal: AbortSignal,
): Promise<EmbeddedAudio[]> {
  const tracks = await input.getAudioTracks();
  // A lone track is already available through Original sound. With multiple
  // tracks, the browser's default may differ; expose each explicit choice.
  if (tracks.length < 2) return [];
  const result: EmbeddedAudio[] = [];
  let budget: number = studioMediaLimits.projectBytes;
  for (const [index, track] of tracks.slice(0, studioMediaTrackLimits.tracks).entries()) {
    signal.throwIfAborted();
    let name = 'Audio ' + (index + 1);
    try {
      const language = await track.getLanguageCode();
      const title = (await track.getName())
        ?.slice(0, studioMediaTrackLimits.nameLength)
        .replace(/[\p{Cc}\p{Cs}]/gu, ' ')
        .trim();
      if (title) name = title;
      else if (language && language !== 'und') name = 'Audio · ' + language;
      const item = await extract(track, name, durationMs, budget, signal);
      result.push(item);
      budget -= item.file?.size ?? 0;
    } catch {
      signal.throwIfAborted();
      result.push({ name, reason: 'This audio track could not be decoded.' });
    }
  }
  if (tracks.length > studioMediaTrackLimits.tracks)
    result.push({
      name: 'Additional audio',
      reason: 'Only the first ' + studioMediaTrackLimits.tracks + ' audio tracks can be read.',
    });
  return result;
}

/** Called only for a local video. The caller still verifies each WAV before saving. */
export async function readEmbeddedAudio(
  buffer: ArrayBuffer,
  durationMs: number,
  signal?: AbortSignal,
): Promise<EmbeddedAudio[]> {
  signal?.throwIfAborted();
  if (
    !buffer.byteLength ||
    buffer.byteLength > studioMediaLimits.assetBytes ||
    !Number.isSafeInteger(durationMs) ||
    durationMs <= 0
  )
    throw new Error('Choose a video of up to 8 MiB with a known duration.');
  const input = new Input({ source: new BufferSource(buffer), formats: [MP4, WEBM] });
  const deadline = AbortSignal.timeout(10000);
  const scope = signal ? AbortSignal.any([signal, deadline]) : deadline;
  let abort: () => void;
  const stopped = new Promise<never>((_, reject) => {
    abort = () => reject(scope.reason);
    scope.addEventListener('abort', abort, { once: true });
  });
  try {
    return await Promise.race([readTracks(input, durationMs, scope), stopped]);
  } finally {
    scope.removeEventListener('abort', abort!);
    input.dispose();
  }
}
