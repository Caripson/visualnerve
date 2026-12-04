import type { CDPSession, Page } from '@playwright/test';

const statusSelectors = {
  editor: '.studio-score-position [role="status"]',
  player: '[aria-label="Playback status"]',
};
const controlsSelectors = {
  editor: '.studio-score-transport-buttons',
  player: '.standalone-player-transport',
};
const frameSelectors = {
  editor: '.studio-score-position',
  player: '.standalone-player-live',
};

export type Surface = keyof typeof statusSelectors;
type Action = 'Play' | 'Pause' | 'Reset' | 'Stop run';

export function quantile(values: readonly number[], proportion: number) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(proportion * sorted.length) - 1)];
}

export async function collectRendererHeap(session: CDPSession) {
  await session.send('HeapProfiler.collectGarbage');
  const { metrics } = await session.send('Performance.getMetrics');
  const heap = metrics.find(({ name }) => name === 'JSHeapUsedSize');
  if (!heap) throw new Error('Chromium did not report JSHeapUsedSize.');
  return Math.round(heap.value);
}

export async function measureAction(
  page: Page,
  surface: Surface,
  action: Action,
  expectedStatus: string,
) {
  type MeasuredWindow = Window & { benchmarkAction?: Promise<number> };
  const target = page
    .locator(controlsSelectors[surface])
    .getByRole('button', { name: action, exact: true });
  await target.evaluate(
    (button, { status, action, expectedStatus }) => {
      button.addEventListener(
        'click',
        () => {
          const start = performance.now();
          const measured = new Promise<number>((resolve, reject) => {
            let frame = 0;
            const timeout = window.setTimeout(() => {
              cancelAnimationFrame(frame);
              reject(new Error(`${action} did not reach ${expectedStatus}.`));
            }, 15_000);
            const nextFrame = () => {
              const applied =
                action === 'Stop run'
                  ? !button.isConnected
                  : document.querySelector(status)?.textContent?.trim() === expectedStatus;
              if (applied) {
                window.clearTimeout(timeout);
                resolve(performance.now() - start);
              } else {
                frame = requestAnimationFrame(nextFrame);
              }
            };
            frame = requestAnimationFrame(nextFrame);
          });
          void measured.catch(() => undefined);
          (window as MeasuredWindow).benchmarkAction = measured;
        },
        { capture: true, once: true },
      );
      delete (window as MeasuredWindow).benchmarkAction;
    },
    { status: statusSelectors[surface], action, expectedStatus },
    { timeout: 15_000 },
  );
  await target.click({ timeout: 15_000 });
  return page.evaluate(() => {
    const observed = (window as MeasuredWindow).benchmarkAction;
    if (!observed) throw new Error('The playback control changed before its click was observed.');
    return observed;
  });
}

export async function samplePlayback(page: Page, surface: Surface, durationMs: number) {
  const sample = await page.evaluate(
    ({ selector, stateSelector, durationMs }) =>
      new Promise<{
        startFrame: number;
        endFrame: number;
        frameMs: number[];
        elapsedMs: number;
        longTasksMs: number[];
        distinctObservedFrames: number;
      }>((resolve, reject) => {
        const readFrame = () => {
          const text = document.querySelector(selector)?.textContent ?? '';
          return Number(/Live frame (\d+)/.exec(text)?.[1] ?? NaN);
        };
        const frameMs: number[] = [];
        const longTasksMs: number[] = [];
        const startFrame = readFrame();
        const start = performance.now();
        let previousFrame = startFrame;
        let distinctObservedFrames = 0;
        let frameRequest = 0;
        const timer = window.setTimeout(() => {
          cancelAnimationFrame(frameRequest);
          observer.disconnect();
          reject(new Error('Chromium stopped delivering animation callbacks.'));
        }, durationMs + 15_000);
        const observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (entry.startTime >= start) longTasksMs.push(entry.duration);
          }
        });
        observer.observe({ type: 'longtask' });
        let last = start;
        const tick = (now: number) => {
          frameMs.push(now - last);
          last = now;
          const currentFrame = readFrame();
          if (currentFrame !== previousFrame) {
            distinctObservedFrames++;
            previousFrame = currentFrame;
          }
          if (now - start < durationMs) {
            frameRequest = requestAnimationFrame(tick);
            return;
          }
          window.clearTimeout(timer);
          for (const entry of observer.takeRecords()) {
            if (entry.startTime >= start) longTasksMs.push(entry.duration);
          }
          observer.disconnect();
          const endFrame = currentFrame;
          const status = document.querySelector(stateSelector)?.textContent?.trim();
          if (status !== 'Playing' || !Number.isFinite(startFrame) || endFrame <= startFrame) {
            reject(
              new Error(
                `Score did not advance during the sample (${status}, ${startFrame} → ${endFrame}).`,
              ),
            );
            return;
          }
          resolve({
            startFrame,
            endFrame,
            frameMs,
            elapsedMs: now - start,
            longTasksMs,
            distinctObservedFrames,
          });
        };
        frameRequest = requestAnimationFrame((now) => {
          last = now;
          frameRequest = requestAnimationFrame(tick);
        });
      }),
    {
      selector: frameSelectors[surface],
      stateSelector: statusSelectors[surface],
      durationMs,
    },
  );
  return {
    ...sample,
    callbackHz: (1000 * sample.frameMs.length) / sample.elapsedMs,
    frameTimeP95Ms: quantile(sample.frameMs, 0.95),
    scoreFramesPerSecond: (1000 * (sample.endFrame - sample.startFrame)) / sample.elapsedMs,
    observedScoreUpdatesPerSecond: (1000 * sample.distinctObservedFrames) / sample.elapsedMs,
  };
}

export async function readNavigation(page: Page) {
  return page.evaluate(() => {
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
    return {
      domContentLoadedMs: navigation.domContentLoadedEventEnd,
      loadMs: navigation.loadEventEnd,
      firstContentfulPaintMs:
        performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null,
    };
  });
}
