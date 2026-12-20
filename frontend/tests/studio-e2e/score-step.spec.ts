import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { authored, exportStudio, openWorkspace } from './fixtures';
import { tempoScoreFixture } from './tempo-score-fixture';

test('steps the live Score during pause and keeps preview steps out of the replay', async ({
  page,
}) => {
  const { envelope, point, title } = await tempoScoreFixture();
  envelope.graph.simulation!.defaults.durationSeconds = 30;
  const project = authored(envelope);
  project.cues = [
    {
      id: randomUUID(),
      sceneId: point.sceneId,
      frame: 29,
      action: { kind: 'wait', signal: 'check' },
    },
  ];
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'score-step.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  const button = (name: string) => score.getByRole('button', { name, exact: true });
  const stage = page.getByRole('region', { name: 'Stage panel', exact: true });
  const ruler = page.getByRole('slider', { name: 'Score playhead', exact: true });
  const wait = score.getByText('Waiting for check', { exact: true });
  const forward = button('Step forward');
  const back = button('Step backward');
  const clock = score.getByText(/^Simulation /);
  await button('Play').click();
  await expect(wait).toBeVisible();
  await button('Pause').click();
  await expect(score.getByText('Paused', { exact: true })).toBeVisible();
  await expect(ruler).toHaveAttribute('aria-valuenow', '29');
  const tick = Number((await clock.getAttribute('title'))!.split(' ').at(-1));
  await forward.press('Enter');
  await expect(ruler).toHaveAttribute('aria-valuenow', '30');
  await expect(clock).toHaveAttribute('title', `Simulation tick ${tick + 1}`);
  await expect(wait).toBeHidden();
  await expect(stage.getByText('Rush', { exact: true })).toBeVisible();
  await expect(stage.getByText('Normalday', { exact: true })).toBeHidden();
  await back.click();
  await expect(wait).toBeVisible();
  await expect(ruler).toHaveAttribute('aria-valuenow', '29');
  await expect(stage.getByText('Normalday', { exact: true })).toBeVisible();
  await expect(stage.getByText('Rush', { exact: true })).toBeHidden();
  await expect(clock).toHaveAttribute('title', `Simulation tick ${tick + 2}`);
  await expect(score.getByText('Paused', { exact: true })).toBeVisible();
  await ruler.press('Home');
  await expect(score.getByText('Previewing Checkout, frame 0')).toBeVisible();
  await expect(back).toBeDisabled();
  await forward.click();
  await expect(score.getByText('Previewing Checkout, frame 1', { exact: true })).toBeVisible();
  await expect(score.getByText('Live frame 29', { exact: true })).toBeVisible();
  await expect(clock).toHaveAttribute('title', `Simulation tick ${tick + 2}`);
  await button('Return to live Score').click();
  await expect(ruler).toHaveAttribute('aria-valuenow', '29');
  await button('Verify replay').click();
  await expect(score.getByText(/^Replay verified at /)).toBeVisible();
  await button('Next frame on Play').click();
  await expect(score.getByText('1 input queued for Play')).toBeVisible();
  await expect(forward).toBeDisabled();
  await expect(back).toBeDisabled();
  expect(authored(await exportStudio(page))).toEqual(project);
});
