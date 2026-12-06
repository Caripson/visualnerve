import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { arch, cpus, platform, release, totalmem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { quantile } from './browser-metrics';
import { createStudioPerfProject } from './studio-fixtures';

const origin = 'https://visualnerve.caripson.com';
const archivedEditor = {
  revision: 'b1b1c21b64e357222ff97caea360b6483d92f343',
  editorSha256: '185249db1efef302de5131949bea5e5632d8b941f27499b7769485a25cdfa714',
  appShellSha256: '196198be3d433e93e4ff03b6f03d469f867a553aadae44ff9a984e1d51839307',
};
const fixture = createStudioPerfProject('large').graph;
delete fixture.diagram.settings.studio;
const fixtureBytes = Buffer.from(JSON.stringify(fixture));
const counts = { nodes: fixture.nodes.length, edges: fixture.edges.length };
const title = fixture.diagram.name;
const nodeSelector = '.react-flow__node';
const edgeSelector = '.react-flow__edge';
const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

type Sample = {
  lane: 'baseline' | 'candidate';
  attempt: number;
  importMs: number;
  fitMs: number;
  keyboardSelectMs: number[];
  heapAfterGcBytes: number;
};

async function measureChartAction(
  page: Page,
  target: Locator,
  event: 'change' | 'click' | 'keydown',
  action: () => Promise<void>,
  expectedNodeId?: string,
) {
  await target.evaluate(
    (element, { event, title, expectedNodeId, counts, nodeSelector, edgeSelector }) => {
      performance.clearMeasures('ordinary-chart');
      element.addEventListener(
        event,
        () => {
          const start = performance.now();
          let previousViewport: string | null | undefined;
          let stableFrames = 0;
          const measureFrame = () => {
            let done: boolean;
            if (event === 'change') {
              done =
                document.querySelector('h1')?.textContent?.trim() === title &&
                !!document.querySelector(nodeSelector);
            } else if (event === 'keydown') {
              const active = document.activeElement;
              done =
                !!active &&
                active.getAttribute('data-id') === expectedNodeId &&
                active.matches(`${nodeSelector}.selected`);
            } else {
              const viewport = document
                .querySelector('.react-flow__viewport')
                ?.getAttribute('style');
              stableFrames = viewport === previousViewport ? stableFrames + 1 : 0;
              previousViewport = viewport;
              done =
                stableFrames >= 3 &&
                document.querySelectorAll(nodeSelector).length === counts.nodes &&
                document.querySelectorAll(edgeSelector).length === counts.edges;
            }
            if (done) performance.measure('ordinary-chart', { start, end: performance.now() });
            else if (performance.now() - start < 15_000) requestAnimationFrame(measureFrame);
          };
          requestAnimationFrame(measureFrame);
        },
        { once: true, capture: true },
      );
    },
    { event, title, expectedNodeId, counts, nodeSelector, edgeSelector },
  );
  await action();
  const measurement = await page.waitForFunction(
    () => performance.getEntriesByName('ordinary-chart').at(-1)?.duration,
    undefined,
    { timeout: 15_000 },
  );
  return (await measurement.jsonValue())!;
}

const metrics = {
  importMs: (sample: Sample) => sample.importMs,
  fitMs: (sample: Sample) => sample.fitMs,
  keyboardSelectP95Ms: (sample: Sample) => quantile(sample.keyboardSelectMs, 0.95)!,
  heapAfterGcBytes: (sample: Sample) => sample.heapAfterGcBytes,
};

function compare(samples: Sample[], attempts: number) {
  const baseline = samples.filter(({ lane }) => lane === 'baseline');
  const candidate = samples.filter(({ lane }) => lane === 'candidate');
  if (baseline.length < attempts || candidate.length < attempts) return;
  const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  };
  return Object.fromEntries(
    Object.entries(metrics).map(([name, value]) => {
      const before = baseline.map(value);
      const after = candidate.map(value);
      const pairsOver20Percent = candidate
        .filter((_, index) => after[index] > before[index] * 1.2)
        .map(({ attempt }) => attempt);
      return [
        name,
        {
          baselineMedian: median(before),
          candidateMedian: median(after),
          pairsOver20Percent,
          flagged: attempts === 5 ? pairsOver20Percent.length >= 3 : null,
        },
      ];
    }),
  );
}

test('compares large ordinary Charts in the archived and candidate editors', async ({
  browser,
}, testInfo) => {
  const baseline = process.env.VN_ORDINARY_BASELINE_DIR;
  const candidate = process.env.VN_STUDIO_ALPHA_BUILD;
  const revision = process.env.VN_STUDIO_ALPHA_REVISION;
  if (!baseline || !candidate || !revision || !/^[a-f0-9]{40}$/.test(revision))
    throw new Error(
      'Provide VN_ORDINARY_BASELINE_DIR, VN_STUDIO_ALPHA_BUILD and VN_STUDIO_ALPHA_REVISION.',
    );
  const attempts = Number(process.env.VN_PERF_ATTEMPTS ?? 5);
  if (!Number.isInteger(attempts) || attempts < 1 || attempts > 5)
    throw new Error('VN_PERF_ATTEMPTS must be an integer from 1 to 5.');
  const output = resolve(process.env.VN_PERF_OUTPUT ?? testInfo.outputPath('ordinary-charts.json'));
  const [manifest, baselineEntry, baselineShell, candidateEntry, candidateShell] =
    await Promise.all([
      readFile(join(candidate, 'downloads/bridge-release.json'), 'utf8'),
      readFile(join(baseline, 'editor/app.js')),
      readFile(join(baseline, 'app/index.html')),
      readFile(join(candidate, 'editor/app.js')),
      readFile(join(candidate, 'app/index.html')),
    ]);
  expect(JSON.parse(manifest), 'Clean candidate revision').toMatchObject({
    revision,
    sourceDirty: false,
  });
  expect(sha256(baselineEntry), 'Archived editor entry').toBe(archivedEditor.editorSha256);
  expect(sha256(baselineShell), 'Archived staging shell').toBe(archivedEditor.appShellSha256);
  const samples: Sample[] = [];
  const report = {
    formatVersion: 1,
    capturedAt: new Date().toISOString(),
    title,
    fixtures: { ...counts, studioEnabled: false, sha256: sha256(fixtureBytes) },
    environment: {
      os: `${platform()} ${release()}`,
      arch: arch(),
      cpu: cpus()[0]?.model,
      memoryBytes: totalmem(),
      browser: browser.version(),
      viewport: testInfo.project.use.viewport,
      headless: true,
      cpuEmulation: false,
      origin,
      flags: testInfo.project.use.launchOptions?.args ?? [],
    },
    baseline: archivedEditor,
    candidate: {
      revision,
      sourceDirty: false,
      editorSha256: sha256(candidateEntry),
      appShellSha256: sha256(candidateShell),
    },
    samples,
  };
  const directories = { baseline, candidate };
  await mkdir(dirname(output), { recursive: true });
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const order =
      attempt % 2 ? (['baseline', 'candidate'] as const) : (['candidate', 'baseline'] as const);
    for (const lane of order) {
      const context = await browser.newContext({
        viewport: testInfo.project.use.viewport,
        serviceWorkers: 'block',
      });
      try {
        const externalRequests: string[] = [];
        await context.route(/^https?:\/\//, async (route) => {
          const request = route.request();
          const url = new URL(request.url());
          if (url.origin !== origin || request.method() !== 'GET') {
            externalRequests.push(request.url());
            return route.abort();
          }
          if (url.pathname === '/sw.js') return route.abort();
          const path = url.pathname.endsWith('/') ? `${url.pathname}index.html` : url.pathname;
          await route
            .fulfill({ path: join(directories[lane], path) })
            .catch((error: NodeJS.ErrnoException) => {
              if (error.code !== 'ENOENT') throw error;
              return route.fulfill({ status: 404 });
            });
        });
        const page = await context.newPage();
        const pageErrors: string[] = [];
        page.on('pageerror', (error) => pageErrors.push(error.message));
        await page.goto(`${origin}/app/`);
        await page
          .getByLabel('I accept local storage and offline caching', { exact: true })
          .check();
        await page.getByRole('button', { name: 'Accept and continue', exact: true }).click();
        const input = page.getByLabel('Import file', { exact: true });
        const importMs = await measureChartAction(page, input, 'change', () =>
          input.setInputFiles({
            name: 'large-ordinary.json',
            mimeType: 'application/json',
            buffer: fixtureBytes,
          }),
        );
        const fit = page.getByRole('button', { name: 'Fit view', exact: true });
        const fitMs = await measureChartAction(page, fit, 'click', () => fit.click());
        await expect(page.locator(nodeSelector)).toHaveCount(counts.nodes);
        await expect(page.locator(edgeSelector)).toHaveCount(counts.edges);
        await expect(page.locator('.studio-workspace')).toHaveCount(0);
        const keyboardSelectMs = [];
        for (const { id } of fixture.nodes.slice(0, 8)) {
          const node = page.locator(`${nodeSelector}[data-id="${id}"]`);
          await node.focus();
          await expect(node).toBeFocused();
          keyboardSelectMs.push(
            await measureChartAction(page, node, 'keydown', () => node.press('Enter'), id),
          );
        }
        const cdp = await context.newCDPSession(page);
        await cdp.send('HeapProfiler.collectGarbage');
        const { usedSize } = await cdp.send('Runtime.getHeapUsage');
        expect(externalRequests).toEqual([]);
        expect(pageErrors).toEqual([]);
        samples.push({
          lane,
          attempt,
          importMs,
          fitMs,
          keyboardSelectMs,
          heapAfterGcBytes: usedSize,
        });
      } finally {
        await context.close();
        await writeFile(
          output,
          `${JSON.stringify({ ...report, comparison: compare(samples, attempts) }, null, 2)}\n`,
        );
      }
    }
  }
  console.log(`Ordinary Charts comparison written to ${output}.`);
});
