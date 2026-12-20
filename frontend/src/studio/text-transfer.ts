import { studioTextFromHtml, studioTextToHtml } from '../behaviors/text-html';
import { studioTextFromRtf, studioTextToRtf } from '../behaviors/text-rtf';
import type { StudioTextFragment } from '../behaviors/text-fragment';

export function writeStudioClipboard(data: DataTransfer, value: StudioTextFragment) {
  data.setData('text/plain', value.text);
  if (!value.runs) return;
  // Some native clipboards only accept plain text or HTML. Always supply
  // a readable plain copy, even if an optional format is unavailable.
  try {
    data.setData('text/html', studioTextToHtml(value));
  } catch {}
  try {
    data.setData('text/rtf', studioTextToRtf(value));
  } catch {}
}

export function readStudioClipboard(data: DataTransfer): StudioTextFragment {
  const text = data.getData('text/plain').replace(/\r\n?/g, '\n');
  const formats = new Set(data.types);
  const hasPlain = !!text || formats.has('text/plain');
  // Never apply ranges to different text. In particular a clipboard may
  // contain an HTML selection alongside a different plain-text alternative.
  for (const mime of ['text/html', 'text/rtf', 'application/rtf']) {
    if (!formats.has(mime)) continue;
    try {
      const raw = data.getData(mime);
      const value = mime === 'text/html' ? studioTextFromHtml(raw) : studioTextFromRtf(raw);
      if (value && (!hasPlain || value.text === text) && (value.runs || !hasPlain)) return value;
    } catch {
      // The platform may advertise formats it does not let the page read.
    }
  }
  return { text };
}
