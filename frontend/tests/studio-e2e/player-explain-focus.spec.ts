import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { unzipSync } from 'fflate';
import type { StudioEnvelope } from '../../src/studio/document';
import { authored, openWorkspace } from './fixtures';

const origin = 'https://offline-studio-player.invalid';
const contentTypes: Readonly<Record<string, string>> = {
  css: 'text/css',
  html: 'text/html',
  js: 'text/javascript',
  json: 'application/json',
};

test('keeps visible keyboard focus at both Explain boundaries in a reviewed offline Player', async ({
  browser,
  page,
}) => {
  const envelope = JSON.parse(
    await readFile(new URL('../fixtures/studio/queue-score.json', import.meta.url), 'utf8'),
  ) as StudioEnvelope;
  const project = authored(envelope);
  const [normalday, rush] = project.markers ?? [];
  if (!normalday || !rush) throw new Error('The checkout fixture needs its two Score markers.');
  const steps = ['Intake overview', 'Compare demand', 'Finish the walkthrough'];
  project.explainSteps = [normalday, rush, rush].map(({ id: markerId }, index) => ({
    id: crypto.randomUUID(),
    title: steps[index],
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    score: { markerId, mode: 'reset' },
    pauseForExperiment: true,
  }));

  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'explain-focus.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const title = envelope.graph.diagram.name;
  await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Export Player package', exact: true }).click();
  const review = page.getByRole('dialog', { name: 'Export Player package', exact: true });
  for (const step of steps) await review.getByRole('checkbox', { name: step, exact: true }).check();
  await review.getByRole('button', { name: 'Review package', exact: true }).click();
  await expect(review.getByRole('region', { name: 'Package content', exact: true })).toBeVisible();
  const pending = page.waitForEvent('download');
  await review.getByRole('button', { name: 'Download Player package', exact: true }).click();
  const archive = await pending;
  const files = unzipSync(await readFile((await archive.path())!));

  const unexpected: string[] = [];
  const viewer = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  try {
    // Load only the already reviewed ZIP contents; any other network request fails.
    await viewer.route(/^https?:\/\//, async (route) => {
      const { origin: authority, pathname } = new URL(route.request().url());
      const name = pathname === '/' ? 'index.html' : pathname.slice(1);
      if (
        authority !== origin ||
        route.request().method() !== 'GET' ||
        !Object.hasOwn(files, name)
      ) {
        unexpected.push(route.request().url());
        return route.abort();
      }
      await route.fulfill({
        body: Buffer.from(files[name]),
        contentType: contentTypes[name.split('.').at(-1) ?? ''] ?? 'application/octet-stream',
      });
    });
    const audience = await viewer.newPage();
    await audience.goto(origin);
    const player = audience.getByRole('region', { name: 'Studio Player', exact: true });
    await expect(player.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();
    const next = player.getByRole('button', { name: 'Next step', exact: true });
    const previous = player.getByRole('button', { name: 'Previous step', exact: true });
    const picker = player.getByRole('combobox', { name: 'Explain step', exact: true });
    const expectStep = async (name: string) => {
      await expect(player.getByRole('heading', { name, exact: true })).toBeVisible();
      await expect(player.getByLabel('Playback status', { exact: true })).toHaveText('Paused');
    };

    await player.getByRole('button', { name: 'Explain', exact: true }).press('Enter');
    await expectStep(steps[0]);
    await expect(previous).toHaveAttribute('title', 'Previous step');
    await expect(next).toHaveAttribute('title', 'Next step');
    for (const button of [previous, next]) {
      await expect(button.locator('svg')).toHaveAttribute('aria-hidden', 'true');
      await expect(button).toHaveText('');
      const { width, height } = (await button.boundingBox())!;
      expect(width).toBeGreaterThanOrEqual(44);
      expect(height).toBeGreaterThanOrEqual(44);
    }
    await next.press('Enter');
    await expectStep(steps[1]);
    await expect(next).toBeFocused();

    await audience.keyboard.press('Enter');
    await expectStep(steps[2]);
    await expect(next).toBeDisabled();
    await expect(picker).toBeFocused();
    await expect(picker).toHaveCSS('outline-style', 'solid');
    await expect(picker).toBeInViewport();

    await previous.press('Space');
    await expectStep(steps[1]);
    await expect(previous).toBeFocused();
    await audience.keyboard.press('Space');
    await expectStep(steps[0]);
    await expect(previous).toBeDisabled();
    await expect(picker).toBeFocused();
    await expect(picker).toHaveCSS('outline-style', 'solid');
    await expect(picker).toBeInViewport();

    await next.click();
    await expectStep(steps[1]);
    await next.focus();
    await next.click();
    await expectStep(steps[2]);
    await expect(next).toBeDisabled();
    await expect(picker).not.toBeFocused();
    expect(unexpected).toEqual([]);
  } finally {
    await viewer.close();
  }
});
