import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { StudioReplayVerification, StudioWorkerUpdate } from '../../src/simulation/protocol';
import { authored, exportStudio, openWorkspace } from './fixtures';

const fixture = fileURLToPath(new URL('../fixtures/studio/queue-score.json', import.meta.url));

test('cancels a delayed Score replay and ignores another stale result after Reset', async ({
  page,
}) => {
  await openWorkspace(page);
  const replay = await page.evaluateHandle(() => {
    const NativeWorker = window.Worker;
    let delayNext = false;
    let delayed: { result: StudioReplayVerification; deliver: () => void } | undefined;
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', (message: MessageEvent<StudioWorkerUpdate>) => {
          const result = message.data;
          if (!delayNext || result.kind !== 'studio-replay-result' || !('verification' in result))
            return;
          delayNext = false;
          message.stopImmediatePropagation();
          delayed = {
            result: result.verification,
            deliver: () => this.onmessage?.call(this, message),
          };
        });
      }
    };
    return {
      arm: () => {
        delayNext = true;
      },
      result: () => delayed?.result,
      release: async () => {
        const held = delayed;
        delayed = undefined;
        held?.deliver();
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      },
    };
  });
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fixture);
  await expect(
    page.getByRole('heading', { name: 'Studio · Normalday and Rush', level: 1 }),
  ).toBeVisible();
  const original = await exportStudio(page);
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  const button = (name: string) => score.getByRole('button', { name, exact: true });
  const clock = score.getByText(/^Simulation \d+\.\d{3} s$/);
  const frame = score.getByText(/^Live frame \d+$/);
  const queue = page.getByLabel('Studio queue length');
  const verified = score.getByText(/^Replay verified at /);
  const alert = score.getByRole('alert');
  const beginDelayedReplay = async () => {
    await replay.evaluate((gate) => gate.arm());
    await button('Verify replay').click();
    await expect.poll(() => replay.evaluate((gate) => gate.result())).toMatchObject({ version: 1 });
    await expect(button('Cancel replay')).toBeEnabled();
  };
  const pauseRush = async () => {
    await button('Play').click();
    await expect(frame).toHaveText('Live frame 30');
    await button('Pause').click();
    await expect(score.getByText('Paused', { exact: true })).toBeVisible();
  };

  await pauseRush();
  const pausedClock = (await clock.textContent())!;
  const pausedQueue = (await queue.textContent())!;
  expect(Number(pausedQueue)).toBeGreaterThan(10);
  await beginDelayedReplay();
  await button('Cancel replay').press('Enter');
  await expect(button('Verify replay')).toBeEnabled();
  await replay.evaluate((gate) => gate.release());
  await expect(score.getByText('Paused', { exact: true })).toBeVisible();
  await expect(clock).toHaveText(pausedClock);
  await expect(frame).toHaveText('Live frame 30');
  await expect(queue).toHaveText(pausedQueue);
  await expect(verified).toHaveCount(0);
  await expect(alert).toHaveCount(0);

  await beginDelayedReplay();
  await button('Reset').click();
  await expect(score.getByText('Ready', { exact: true })).toBeVisible();
  await expect(clock).toHaveText('Simulation 0.000 s');
  await expect(frame).toHaveText('Live frame 0');
  await expect(queue).toHaveText('0');
  await expect(button('Cancel replay')).toHaveCount(0);
  await expect(button('Verify replay')).toBeDisabled();
  await pauseRush();
  await expect(button('Verify replay')).toBeEnabled();
  await replay.evaluate((gate) => gate.release());
  await expect(verified).toHaveCount(0);
  await expect(alert).toHaveCount(0);

  const currentClock = (await clock.textContent())!;
  await button('Verify replay').click();
  await expect(verified).toHaveText(currentClock.replace(/^Simulation /, 'Replay verified at '));
  await expect(clock).toHaveText(currentClock);
  await expect(frame).toHaveText('Live frame 30');
  const current = await exportStudio(page);
  expect(authored(current)).toEqual(authored(original));
  expect(current.graph.simulation).toEqual(original.graph.simulation);
});
