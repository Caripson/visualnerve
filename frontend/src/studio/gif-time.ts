import type { StudioAnimatedGif, StudioGifPlayback } from './document';
import {
  studioScoreFrameTicks,
  studioScoreTicksPerSecond,
  studioTempoRateAt,
  type StudioTempoPoint,
} from './score-tempo';

export interface StudioGifFrame {
  spriteId: string;
  frame: number;
  status: 'playing' | 'paused' | 'ended';
}

export function studioGifPlays(gif: StudioAnimatedGif, settings?: StudioGifPlayback) {
  // NETSCAPE2.0 counts *additional* plays. Inspector and API count total plays.
  const count = settings?.loopCount ?? (gif.loopCount === 0 ? 0 : (gif.loopCount ?? 0) + 1);
  return count || Infinity;
}

function delay(frame: StudioAnimatedGif['frames'][number]) {
  // As in Cast to Time, use 100 ms for a GIF with no delay specified.
  return (frame.delayMs || 100) * (studioScoreTicksPerSecond / 1000);
}

export function studioGifFrameCount(gif: StudioAnimatedGif, settings?: StudioGifPlayback) {
  const repeats = studioGifPlays(gif, settings);
  const cycles = Number.isFinite(repeats) ? repeats : 1;
  const start = settings?.startFrame ?? 0;
  let frames: number;
  if (settings?.mode === 'normal' || !settings?.mode) {
    const ticks = gif.frames.reduce(
      (t, frame, i) => t + delay(frame) * (cycles - Number(i < start)),
      0,
    );
    frames = Math.ceil(ticks / studioScoreFrameTicks);
  } else {
    const images = cycles * gif.frames.length - start;
    frames =
      settings.mode === 'lockStep'
        ? images
        : Math.ceil(
            (images * studioScoreTicksPerSecond) /
              ((settings.fixedRate ?? 12) * studioScoreFrameTicks),
          );
  }
  return Number.isFinite(repeats)
    ? frames
    : Math.max(frames, (3 * studioScoreTicksPerSecond) / studioScoreFrameTicks);
}

/** Sample independently of browser GIF timers, including at a fractional frame rate boundary. */
export function studioGifSample(
  gif: StudioAnimatedGif,
  settings: StudioGifPlayback | undefined,
  ticks: number,
  scoreFrames: number,
  firstCycle = 0,
) {
  const start = settings?.startFrame ?? 0;
  if (settings?.paused) return { frame: start, cycle: firstCycle, status: 'paused' as const };
  const { frames } = gif;
  const count = studioGifPlays(gif, settings);
  function at(frame: number, completed: number) {
    const cycle = firstCycle + completed;
    return cycle >= count
      ? { frame: frames.length - 1, cycle: count, status: 'ended' as const }
      : { frame, cycle, status: 'playing' as const };
  }
  if (settings?.mode === 'lockStep' || settings?.mode === 'fixed') {
    const progress =
      settings.mode === 'lockStep'
        ? scoreFrames
        : Math.floor((ticks * (settings.fixedRate ?? 12)) / studioScoreTicksPerSecond);
    const index = start + progress;
    return at(index % frames.length, Math.floor(index / frames.length));
  }
  let cycle = 0;
  let elapsed = ticks;
  for (let i = 0; i < frames.length; i++) {
    const duration = delay(frames[i]);
    if (i < start) elapsed += duration;
    cycle += duration;
  }
  const completed = Math.floor(elapsed / cycle);
  elapsed %= cycle;
  for (let i = 0; i < frames.length; i++) {
    elapsed -= delay(frames[i]);
    if (elapsed < 0) return at(i, completed);
  }
  return at(frames.length - 1, completed);
}

/** A direct seek has no run history. Integrate the authored tempo lane over [start, end). */
export function studioGifSeekTicks(
  points: readonly StudioTempoPoint[] | undefined,
  start: number,
  end: number,
  offset = 0,
) {
  let rate = studioTempoRateAt(points, start);
  let ticks = offset * studioScoreFrameTicks;
  for (const point of points ?? []) {
    if (point.frame <= start) continue;
    if (point.frame >= end) break;
    ticks += ((point.frame - start) * studioScoreFrameTicks) / rate;
    rate = point.rate;
    start = point.frame;
  }
  return ticks + ((end - start) * studioScoreFrameTicks) / rate;
}
