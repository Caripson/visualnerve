import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { Plugin } from 'vite';

const execute = promisify(execFile);
const helpPage = /^\/help(?:\/[a-z\d-]+)?(?:\/(?:index\.html)?)?$/;
const legalPage = /^\/(?:privacy|license)(?:\/(?:index\.html)?)?$/;
const legalPages = ['/privacy/', '/license/'];
const helpAsset =
  /^\/(?:help\/(?:help\.(?:css|js)|images\/[\w.-]+\.webp)|site\/(?:mark\.svg|(?:captures|syntax)\.css|(?:site|consent|vendor\/klaro)\.(?:css|js))|appearance\.js|favicon(?:-96x96\.png|\.ico)|apple-touch-icon\.png)$/;
const searchPath = '/help/index.json';
const contentType: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

async function buildHelp(source: string, origin: string, workspace: string) {
  const directory = await mkdtemp(resolve(tmpdir(), 'visual-nerve-help-'));
  try {
    await execute(
      'hugo',
      ['--source', source, '--destination', directory, '--baseURL', origin, '--noBuildLock'],
      { env: { ...process.env, HUGO_PARAMS_ENVIRONMENT: 'staging' } },
    );
    const index = await readFile(resolve(directory, searchPath.slice(1)));
    const { guides } = JSON.parse(index.toString()) as { guides: { url: string }[] };
    const pages = [
      '/help/',
      ...guides.map(({ url }) => url).filter((url) => helpPage.test(url)),
      ...legalPages,
    ];
    const files = await Promise.all(
      pages.map(async (url) => {
        const path = `${url.replace(/\/$/, '')}/index.html`;
        const html = await readFile(resolve(directory, path.slice(1)), 'utf8');
        const content = html
          .replace('href="/editor/app.css"', 'href="/src/styles.css?direct"')
          .replaceAll('href="/app/"', `href="${workspace}"`)
          .replace('class="site-brand" href="/"', `class="site-brand" href="${workspace}"`);
        return [path, Buffer.from(content)] as const;
      }),
    );
    return new Map([...files, [searchPath, index]]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** Serve the static site's guides and legal pages in Vite development. */
export function studioHelpDev(): Plugin {
  return {
    name: 'visual-nerve-studio-help-dev',
    apply: 'serve',
    configureServer(server) {
      const source = resolve(server.config.root, '../hugo');
      const workspace = server.config.env.VITE_VISUAL_NERVE_STUDIO_DEV === '1' ? '/?studio=1' : '/';
      let compiled: ReturnType<typeof buildHelp> | undefined;
      const getHelp = () => {
        if (compiled) return compiled;
        const pending = buildHelp(
          source,
          server.resolvedUrls?.local[0] ?? 'http://localhost/',
          workspace,
        );
        compiled = pending;
        void pending.catch(() => {
          if (compiled === pending) compiled = undefined;
        });
        return pending;
      };
      server.watcher.add(
        ['content', 'data', 'layouts', 'hugo.toml'].map((path) => resolve(source, path)),
      );
      server.watcher.on('all', (_, path) => {
        if (/^(?:(?:content|data|layouts)[\\/]|hugo\.toml$)/.test(relative(source, path)))
          compiled = undefined;
      });

      server.middlewares.use((request, response, next) => {
        const path = request.url?.split('?', 1)[0] ?? '';
        const staticAsset = helpAsset.test(path);
        const legal = legalPage.test(path);
        if (!staticAsset && !legal && path !== '/help' && !path.startsWith('/help/')) return next();
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          response.writeHead(405, { Allow: 'GET, HEAD' }).end();
          return;
        }
        const page = legal || helpPage.test(path);
        const file = page ? `${path.replace(/(?:\/index\.html|\/)$/, '')}/index.html` : path;
        const content = staticAsset
          ? readFile(resolve(source, 'static', file.slice(1))).catch(
              (error: NodeJS.ErrnoException) => {
                if (error.code !== 'ENOENT') throw error;
              },
            )
          : page || file === searchPath
            ? getHelp().then((files) => files.get(file))
            : Promise.resolve(undefined);
        void content.then((bytes) => {
          if (!bytes) {
            response.writeHead(404).end();
            return;
          }
          response.writeHead(200, {
            'Content-Type': contentType[extname(file)],
            'Content-Length': bytes.length,
            'Cache-Control': 'no-cache',
            'X-Content-Type-Options': 'nosniff',
          });
          response.end(request.method === 'HEAD' ? undefined : bytes);
        }, next);
      });
    },
  };
}
