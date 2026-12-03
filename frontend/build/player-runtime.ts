import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { Plugin } from 'vite';

type Output = { type: 'asset'; source: string | Uint8Array } | { type: 'chunk'; code: string };

const runtimePath = '/player-runtime/';
const descriptorPath = 'runtime.json';
const sha256 = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const bytesOf = (file: Output) => Buffer.from(file.type === 'asset' ? file.source : file.code);
const execute = promisify(execFile);

export function studioPlayerRuntimeDescriptor(): Plugin {
  return {
    name: 'visual-nerve-player-runtime-descriptor',
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        if (!Object.hasOwn(bundle, 'index.html'))
          this.error('The Studio Player runtime must contain index.html at the archive root.');
        const files = Object.keys(bundle)
          .sort()
          .map((path) => {
            const bytes = bytesOf(bundle[path]);
            return { path, bytes: bytes.byteLength, sha256: sha256(bytes) };
          });
        this.emitFile({
          type: 'asset',
          fileName: descriptorPath,
          source: `${JSON.stringify(
            {
              format: 'visual-nerve-player-runtime',
              formatVersion: 1,
              id: sha256(JSON.stringify(files)),
              files,
            },
            null,
            2,
          )}\n`,
        });
      },
    },
  };
}

const contentTypes: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

async function buildRuntime(root: string) {
  const directory = await mkdtemp(resolve(tmpdir(), 'visual-nerve-player-'));
  try {
    // Vite dev sets NODE_ENV in its own process. Compile the exact production Player separately.
    await execute(
      process.execPath,
      [
        resolve(root, 'node_modules/vite/bin/vite.js'),
        'build',
        '--config',
        resolve(root, 'vite.player.config.ts'),
        '--outDir',
        directory,
        '--logLevel',
        'error',
      ],
      { cwd: root, env: { ...process.env, NODE_ENV: 'production' } },
    );
    const files = await readdir(directory, { recursive: true, withFileTypes: true });
    return new Map(
      await Promise.all(
        files
          .filter((file) => file.isFile())
          .map(async (file) => {
            const path = resolve(file.parentPath, file.name);
            return [relative(directory, path).replaceAll('\\', '/'), await readFile(path)] as const;
          }),
      ),
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** Mount the release Player build on the editor dev server using the same static files. */
export function studioPlayerRuntimeDev(): Plugin {
  return {
    name: 'visual-nerve-player-runtime-dev',
    apply: 'serve',
    configureServer(server) {
      let compiled: Promise<Map<string, Buffer>> | undefined;
      const getRuntime = () => {
        if (compiled) return compiled;
        const pending = buildRuntime(server.config.root);
        compiled = pending;
        void pending.catch(() => {
          if (compiled === pending) compiled = undefined;
        });
        return pending;
      };

      server.watcher.on('all', (_, path) => {
        const file = relative(server.config.root, path).replaceAll('\\', '/');
        if (/^(?:src\/|player\/|build\/player-runtime\.ts$|vite\.player\.config\.ts$)/.test(file))
          compiled = undefined;
      });

      server.middlewares.use((request, response, next) => {
        const path = request.url?.split('?', 1)[0] ?? '';
        if (path === runtimePath.slice(0, -1)) {
          response.writeHead(308, { Location: runtimePath }).end();
          return;
        }
        if (!path.startsWith(runtimePath)) return next();
        const file = path.slice(runtimePath.length) || 'index.html';
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          response.writeHead(405, { Allow: 'GET, HEAD' }).end();
          return;
        }
        void getRuntime().then(
          (assets) => {
            const bytes = assets.get(file);
            if (!bytes) {
              response.writeHead(404).end();
              return;
            }
            response.writeHead(200, {
              'Content-Type': contentTypes[extname(file)] ?? 'application/octet-stream',
              'Content-Length': bytes.byteLength,
              'Cache-Control': 'no-cache',
              'X-Content-Type-Options': 'nosniff',
            });
            response.end(request.method === 'HEAD' ? undefined : bytes);
          },
          (error: unknown) => next(error),
        );
      });
    },
  };
}
