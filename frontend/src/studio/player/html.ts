import { reviewedHTMLFiles } from './package';
import type { ReviewedStudioPlayerPackage } from './review';

function base64(bytes: Uint8Array) {
  // A multiple of three keeps padding at the very end even on large movies.
  const block = 24 * 1024;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += block)
    parts.push(btoa(String.fromCharCode(...bytes.subarray(i, i + block))));
  return parts;
}

/** Assemble a single local page from the same immutable bytes the author reviewed. */
export async function buildStudioPlayerHTML(
  reviewed: Pick<ReviewedStudioPlayerPackage, 'archive' | 'manifest'>,
  signal?: AbortSignal,
): Promise<Blob> {
  const { script, style, manifest, data } = await reviewedHTMLFiles(reviewed, signal);
  // A script in the HTML tokenizer's double-escaped state can swallow its closing tag.
  // Escape comment openers in the bundled JS strings and reject unexpected raw closing tags.
  if (/<\/script/i.test(script) || /<\/style/i.test(style))
    throw new Error('This Player runtime needs a ZIP package.');
  const source = script.replaceAll('<!--', '\\x3c!--').replace(/\r\n?/g, '\n');
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
  const integrity = base64(new Uint8Array(hash))[0];
  signal?.throwIfAborted();
  const policy = `default-src 'none'; script-src 'sha256-${integrity}'; worker-src blob:; style-src 'unsafe-inline'; img-src data: blob:; media-src blob: data:; connect-src 'none'; base-uri 'none'; form-action 'none'`;
  // Project text and media never become executable source or raw HTML.
  const header = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<title>Visual Nerve Player</title>
<link rel="icon" href="data:,">
<style>${style}</style></head>
<body><div id="visual-nerve-player"></div>
<noscript>Enable JavaScript to play this movie.</noscript>
<script type="application/json" id="visual-nerve-manifest">${JSON.stringify(manifest).replaceAll('<', '\\u003c')}</script>
<script type="application/octet-stream" id="visual-nerve-content">`;
  const footer = `</script>
<script type="module">${source}</script>
</body></html>`;
  return new Blob([header, ...base64(data), footer], { type: 'text/html;charset=utf-8' });
}
