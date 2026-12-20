import { STUDIO_CUE_NAME_LIMIT, STUDIO_CUE_POINT_LIMIT } from '../behaviors/language-contract';
import { studioMediaLimits, type StudioMediaCuePoint } from './media-definition';

export interface StudioMediaCueReport {
  points: StudioMediaCuePoint[];
  skipped: number;
  adjusted: number;
}

function fourCC(view: DataView, at: number) {
  return String.fromCharCode(
    view.getUint8(at),
    view.getUint8(at + 1),
    view.getUint8(at + 2),
    view.getUint8(at + 3),
  );
}

// RIFF lengths exclude the even-byte padding. Never follow a subchunk outside its parent.
function* chunks(view: DataView, start = 12, end = view.byteLength) {
  for (let at = start; at + 8 <= end; ) {
    const size = view.getUint32(at + 4, true);
    const data = at + 8;
    if (size > end - data) break;
    yield { id: fourCC(view, at), data, size };
    at = data + size + (size & 1);
  }
}

function cueLabel(view: DataView, start: number, length: number) {
  // Limit work on long comments. A partial UTF-8 character at the bound isn't a codec error.
  const bytes = new Uint8Array(view.buffer, start, Math.min(length, 4 * STUDIO_CUE_NAME_LIMIT));
  const nul = bytes.indexOf(0);
  const text = nul < 0 ? bytes : bytes.subarray(0, nul);
  const clipped = nul < 0 && bytes.length < length;
  let raw: string;
  try {
    raw = new TextDecoder('utf-8', { fatal: true }).decode(text, { stream: clipped });
  } catch {
    raw = new TextDecoder('windows-1252').decode(text);
  }
  const name = raw
    .replace(/\p{Cc}/gu, ' ')
    .trim()
    .slice(0, STUDIO_CUE_NAME_LIMIT)
    .replace(/[\uD800-\uDBFF]$/, '')
    .trimEnd();
  return { name, adjusted: clipped || name !== raw };
}

/** Read markers from a verified RIFF/WAVE file without changing the original bytes. */
export function readWavCuePoints(
  buffer: ArrayBuffer,
  durationMs: number,
): StudioMediaCueReport | undefined {
  const view = new DataView(buffer);
  let rate = 0;
  let dataChunks = 0;
  let hasCues = false;
  for (const { id, data, size } of chunks(view)) {
    if (id === 'fmt ' && size >= 16) rate = view.getUint32(data + 4, true);
    if (id === 'data') dataChunks++;
    if (id === 'cue ') hasCues = true;
  }
  if (!hasCues) return;

  // Single data chunk. dwSampleOffset counts sample frames, independent of channel count.
  // dwPosition can refer to a playlist and does not locate the cue in the original.
  const byId = new Map<number, StudioMediaCuePoint>();
  const times = new Set<number>();
  let skipped = 0;
  for (const { id, data, size } of chunks(view)) {
    if (id !== 'cue ') continue;
    if (size < 4) {
      skipped++;
      continue;
    }
    const declared = view.getUint32(data, true);
    const count = Math.min(declared, Math.floor((size - 4) / 24));
    if (count < declared) skipped++;
    for (let index = 0; index < count; index++) {
      if (!rate || dataChunks !== 1 || byId.size >= STUDIO_CUE_POINT_LIMIT) {
        skipped += count - index;
        break;
      }
      const at = data + 4 + index * 24;
      const key = view.getUint32(at, true);
      const timeMs = Math.round((view.getUint32(at + 20, true) * 1000) / rate);
      if (
        fourCC(view, at + 8) !== 'data' ||
        view.getUint32(at + 12, true) !== 0 ||
        view.getUint32(at + 16, true) !== 0 ||
        timeMs >= durationMs ||
        timeMs > studioMediaLimits.cueTimeMs ||
        byId.has(key) ||
        times.has(timeMs)
      ) {
        skipped++;
        continue;
      }
      byId.set(key, { name: '', timeMs });
      times.add(timeMs);
    }
  }
  if (!byId.size && !skipped) return;

  // Labels can precede the cue table. Only retain text for the accepted IDs.
  const labels = new Map<number, { id: string; adjusted: boolean }>();
  for (const { id, data, size } of chunks(view)) {
    if (id !== 'LIST' || size < 4 || fourCC(view, data) !== 'adtl') continue;
    for (const part of chunks(view, data + 4, data + size)) {
      if ((part.id !== 'labl' && part.id !== 'note') || part.size < 4) continue;
      const key = view.getUint32(part.data, true);
      const point = byId.get(key);
      const prior = labels.get(key);
      if (!point || (prior && (prior.id === 'labl' || part.id === 'note'))) continue;
      const { name, adjusted } = cueLabel(view, part.data + 4, part.size - 4);
      point.name = name;
      labels.set(key, { id: part.id, adjusted });
    }
  }
  return {
    points: [...byId.values()].sort((a, b) => a.timeMs - b.timeMs),
    skipped,
    adjusted: [...labels.values()].filter((label) => label.adjusted).length,
  };
}
