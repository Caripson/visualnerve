import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { arch, cpus, availableParallelism, platform, release, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const directory = await mkdtemp(join(tmpdir(), 'visualnerve-studio-runtime-'));
const checkout = fileURLToPath(new URL('../..', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd: checkout, encoding: 'utf8' }).trim();
try {
  const outfile = join(directory, 'studio-runtime.mjs');
  await build({
    entryPoints: [fileURLToPath(new URL('./studio-runtime.ts', import.meta.url))],
    outfile,
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
  });
  const { measureStudioRuntime } = await import(pathToFileURL(outfile).href);
  const report = {
    formatVersion: 1,
    revision: git('rev-parse', 'HEAD'),
    modifiedTrackedFiles: git('diff', '--name-only', 'HEAD').split('\n').filter(Boolean),
    host: {
      platform: platform(),
      osRelease: release(),
      arch: arch(),
      cpu: cpus()[0]?.model ?? 'unknown',
      logicalCpus: cpus().length,
      availableParallelism: availableParallelism(),
      memoryBytes: totalmem(),
      node: process.version,
      nodeFlags: process.execArgv,
      forcedGc: typeof globalThis.gc === 'function',
    },
    scope: 'Node process, production runtime classes, no browser, accelerated logical clock',
    ...measureStudioRuntime(),
  };
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} finally {
  await rm(directory, { recursive: true, force: true });
}
