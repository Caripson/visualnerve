import {
  isStudioTextCueText,
  studioMediaTrackLimits,
  type StudioTextCue,
} from './media-definition';

export const captionFileLimit = 1024 * 1024;
function timestamp(value: string) {
  const m = /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)[.,](\d{3})$/.exec(value);
  if (!m) return NaN;
  return ((Number(m[1] ?? 0) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 + Number(m[4]);
}

/** A plain, non-overlapping subset of WebVTT and SubRip. Never interpret
 * imported cue payloads as HTML, scripts or external media. */
export function parseStudioCaptions(source: string, durationMs: number): StudioTextCue[] {
  if (source.length > captionFileLimit) throw new Error('Choose a caption file up to 1 MiB.');
  const blocks = source
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trim()
    .split(/\n(?:[ \t]*\n)+/);
  if (/^WEBVTT(?:[ \t].*)?$/.test(blocks[0].split('\n')[0])) {
    if (blocks[0].includes('-->')) throw new Error('Leave a blank line after the WEBVTT header.');
    blocks.shift();
  }
  const cues: StudioTextCue[] = [];
  let end = 0;
  for (const block of blocks) {
    if (/^NOTE(?:$|[ \t\n])/.test(block)) continue;
    const lines = block.split('\n');
    if (!lines[0].includes('-->')) lines.shift();
    const [startMs, endMs, ...extra] = (lines.shift() ?? '')
      .trim()
      .split(/[ \t]+-->[ \t]+/)
      .map(timestamp);
    const n = cues.length + 1;
    if (
      extra.length ||
      !Number.isSafeInteger(startMs) ||
      !Number.isSafeInteger(endMs) ||
      startMs >= endMs
    )
      throw new Error(
        'Check caption ' +
          n +
          '. Use plain timings such as 00:01.000 --> 00:03.500 without positioning.',
      );
    if (startMs < end)
      throw new Error('Caption ' + n + ' overlaps another caption or is out of order.');
    if (endMs > durationMs) throw new Error('Caption ' + n + ' ends after the video.');
    const text = lines.join('\n');
    if (!isStudioTextCueText(text))
      throw new Error('Caption ' + n + ' needs 1–512 characters of plain text.');
    if (n > studioMediaTrackLimits.cues) throw new Error('Use up to 1,000 captions per track.');
    cues.push({ startMs, endMs, text });
    end = endMs;
  }
  if (!cues.length) throw new Error('Add at least one caption.');
  return cues;
}

function clock(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return (
    [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
      .map((n) => String(n).padStart(2, '0'))
      .join(':') +
    '.' +
    String(ms % 1000).padStart(3, '0')
  );
}
export function studioCaptionsSource(cues: readonly StudioTextCue[]) {
  return cues
    .map(({ startMs, endMs, text }) => clock(startMs) + ' --> ' + clock(endMs) + '\n' + text)
    .join('\n\n');
}
