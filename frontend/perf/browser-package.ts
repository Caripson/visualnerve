import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import type { StudioPlayerContent } from '../src/studio/player/document';
import {
  buildStudioPlayerPackage,
  validateStudioPlayerRuntime,
} from '../src/studio/player/package';

const mimeTypes: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
};

export async function hostPlayerFiles(files: Record<string, Uint8Array>) {
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://127.0.0.1').pathname.slice(1) || 'index.html';
    const file = Object.hasOwn(files, path) && files[path];
    if (!file) return response.writeHead(404).end();
    response.writeHead(200, {
      'Cache-Control': 'no-store',
      'Content-Length': file.byteLength,
      'Content-Type': mimeTypes[extname(path)] ?? 'application/octet-stream',
    });
    response.end(file);
  });
  await new Promise<void>((ready, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', ready);
  });
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}

export async function buildPerformancePackage(
  content: StudioPlayerContent,
  baseURL: string,
  compiledBuild: string | undefined,
) {
  const signal = AbortSignal.timeout(90_000);
  if (!compiledBuild)
    return buildStudioPlayerPackage(content, new URL('/player-runtime/', baseURL), signal);

  const runtimeDirectory = join(compiledBuild, 'player-runtime');
  const descriptor = await readFile(join(runtimeDirectory, 'runtime.json'));
  const runtime = await validateStudioPlayerRuntime(JSON.parse(descriptor.toString('utf8')));
  const files = await Promise.all(
    runtime.files.map(
      async ({ path }) => [path, await readFile(join(runtimeDirectory, path))] as const,
    ),
  );
  const host = await hostPlayerFiles({ ...Object.fromEntries(files), 'runtime.json': descriptor });
  try {
    return await buildStudioPlayerPackage(content, new URL(host.url), signal);
  } finally {
    host.close();
  }
}

export async function performanceBuildHashes(compiledBuild: string | undefined) {
  if (!compiledBuild) return;
  const [editorSha256, appShellSha256, playerDescriptorSha256] = await Promise.all(
    ['editor/app.js', 'app/index.html', 'player-runtime/runtime.json'].map(async (path) =>
      createHash('sha256')
        .update(await readFile(join(compiledBuild, path)))
        .digest('hex'),
    ),
  );
  return { editorSha256, appShellSha256, playerDescriptorSha256 };
}
