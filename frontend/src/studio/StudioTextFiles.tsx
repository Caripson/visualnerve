import { useRef } from 'react';
import { download, safeName } from '../export/semantic';
import { studioTextFromHtml, studioTextToHtml } from '../behaviors/text-html';
import { studioTextFromRtf, studioTextToRtf } from '../behaviors/text-rtf';
import type { StudioTextFragment } from '../behaviors/text-fragment';

async function readFile(file: File) {
  if (file.size > 1_048_576) throw new RangeError('Choose a text file up to 1 MiB.');
  const rtf = /\.rtf$/i.test(file.name);
  if (!rtf && !/\.html?$/i.test(file.name)) throw new Error('Choose an HTML or RTF file.');
  const bytes = await file.arrayBuffer();
  let source: string;
  try {
    source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    if (!rtf) throw new Error('Save the HTML file as UTF-8 before importing it.');
    source = new TextDecoder('windows-1252').decode(bytes);
  }
  const value = rtf ? studioTextFromRtf(source) : studioTextFromHtml(source);
  if (!value)
    throw new Error(
      'Could not read the file. Use supported text formatting, up to 16,384 text units and 128 ranges.',
    );
  return value;
}

export function StudioTextFiles({
  name,
  content,
  replace,
  warn,
  pending,
}: {
  name: string;
  content: () => StudioTextFragment;
  replace: (value: StudioTextFragment) => void;
  warn: (error: string) => void;
  pending: (busy: boolean) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);

  async function load(file: File) {
    pending(true);
    try {
      replace(await readFile(file));
    } catch (error) {
      warn(error instanceof Error ? error.message : 'Could not open this text file.');
    } finally {
      pending(false);
    }
  }

  return (
    <>
      <input
        type="file"
        ref={picker}
        hidden
        aria-label="Import HTML or RTF"
        accept=".html,.htm,.rtf"
        onChange={({ currentTarget }) => {
          const file = currentTarget.files?.[0];
          currentTarget.value = '';
          if (file) void load(file);
        }}
      />
      <select
        value=""
        aria-label="Text file"
        title="Import or export formatted text"
        onChange={({ currentTarget }) => {
          const action = currentTarget.value;
          if (action === 'open') return picker.current?.click();
          try {
            const value = content();
            const base = safeName(name) || 'Text';
            if (action === 'html')
              download(
                base + '.html',
                '<!doctype html><meta charset="utf-8">' + studioTextToHtml(value),
                'text/html;charset=utf-8',
              );
            if (action === 'rtf')
              download(base + '.rtf', studioTextToRtf(value), 'application/rtf');
            warn('');
          } catch (error) {
            warn(error instanceof Error ? error.message : 'Could not export this text.');
          }
        }}
      >
        <option value="" disabled>
          Text file…
        </option>
        <option value="open">Replace from HTML or RTF…</option>
        <option value="html">Export HTML</option>
        <option value="rtf">Export RTF</option>
      </select>
    </>
  );
}
