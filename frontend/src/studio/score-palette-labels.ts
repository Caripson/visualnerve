import type { StudioPalettePoint } from './score-palettes';

export function scorePaletteLabel(
  { betweenMs, fadeFrames, fadeVia, cycle }: StudioPalettePoint,
  view: 'timeline' | 'review',
) {
  const short = view === 'timeline';
  const through = fadeVia ? ` through ${fadeVia}` : '';
  if (betweenMs) return `${short ? 'between' : 'Between'} frames, ${betweenMs / 1000} s${through}`;
  if (fadeFrames)
    return short
      ? `fade${through}`
      : `Fade${through} over ${fadeFrames} ${fadeFrames === 1 ? 'frame' : 'frames'}`;
  if (cycle)
    return short
      ? 'cycle'
      : `Cycle ${cycle.first}–${cycle.last} every ${cycle.intervalFrames} ${cycle.intervalFrames === 1 ? 'frame' : 'frames'}${cycle.reverse ? ' in reverse' : ''}`;
  return short ? 'switch' : 'Switch';
}
