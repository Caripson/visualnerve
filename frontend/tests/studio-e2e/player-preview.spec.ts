import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import {
  auditAudienceTraffic,
  button,
  openExport,
  openStudio,
  preview,
  review,
  reviewedDigest,
  windowMenu,
  type AuditedWindow,
} from './player-preview-fixtures';

async function allowEditorSource(page: Page) {
  const panel = page.getByRole('region', { name: 'Inspector panel', exact: true });
  if (!(await panel.isVisible())) {
    await windowMenu(page).click();
    await page.getByRole('button', { name: 'Open Inspector', exact: true }).click();
  }
  await page.getByRole('combobox', { name: 'Stage sprite' }).selectOption({ label: 'Ball' });
  const sources = panel.getByRole('region', { name: 'Sprite Behaviors for Ball', exact: true });
  await sources
    .getByRole('combobox', { name: 'Saved Behavior', exact: true })
    .selectOption({ label: 'Floor contact' });
  await button(sources, 'Review saved source').click();
  await button(sources, 'Allow saved source').click();
  await expect(button(sources, 'Revoke execution trust')).toBeVisible();
}

test('previews the reviewed Player ZIP in a detached tab and downloads the same bytes', async ({
  context,
  page,
}) => {
  const { writes, runtimeRequests } = await auditAudienceTraffic(context, page);
  await openStudio(page);
  await windowMenu(page).click();
  await page.getByText('Physics examples', { exact: true }).click();
  await page.getByRole('button', { name: 'Open bouncing ball example', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Bouncing ball', level: 1 })).toBeVisible();
  await allowEditorSource(page);
  const dialog = await openExport(page);
  const included = await review(dialog);
  const revision = Number(
    (await included.getByText(/^Saved revision \d+$/).textContent())!.split(' ').at(-1),
  );
  const packageDetails = included.locator('details').filter({
    has: page.getByText('Inspect package data and manifest', { exact: true }),
  });
  const inspect = packageDetails.locator('summary');
  await inspect.click();
  const inspection = JSON.parse((await packageDetails.locator('pre').textContent())!);
  expect(inspection.content.graph.diagram.name).toBe('Bouncing ball');
  await inspect.click();
  const { tab, player } = await preview(context, dialog, 'Bouncing ball');
  await expect(player.getByLabel('Playback status', { exact: true })).toHaveText('Ready');
  await expect(player.getByText('Simulation 0.000 s', { exact: true })).toBeVisible();
  await expect(button(player, 'Play')).toBeDisabled();
  const facts = player.getByRole('region', { name: 'Physics values', exact: true });
  await expect(facts.getByText('Speed 0.00 m/s', { exact: true })).toBeVisible();
  const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
  await sources.getByText(/^Floor contact · v\d+$/).click();
  await expect(sources.getByLabel('Source for Floor contact')).toContainText(
    'on spriteContactBegin',
  );
  await button(sources, 'Allow Floor contact').click();
  await button(player, 'Play').click();
  await expect(facts.getByText(/^Hits [1-9]\d*$/)).toBeVisible();
  expect(await tab.evaluate(() => (window as unknown as AuditedWindow).previewDatabaseOpens)).toBe(
    0,
  );

  await expect
    .poll(() => page.evaluate(() => (window as unknown as AuditedWindow).previewArchives.length))
    .toBe(1);
  const transferred = await reviewedDigest(page);
  expect(
    runtimeRequests.some((url) => new URL(url).pathname === '/player-runtime/runtime.json'),
  ).toBe(true);
  const before = [...runtimeRequests];
  await page.route('**/player-runtime/**', (route) => route.abort());
  const downloading = page.waitForEvent('download', { timeout: 10_000 });
  await button(dialog, 'Download Player package').click();
  const download = await downloading;
  const bytes = await readFile((await download.path())!);
  const manifest = JSON.parse(new TextDecoder().decode(unzipSync(bytes)['manifest.json']));
  expect(manifest.revision.version).toBe(revision);
  expect(manifest).toEqual(inspection.manifest);
  expect(bytes.byteLength).toBe(inspection.archiveBytes);
  expect({
    bytes: bytes.byteLength,
    hash: createHash('sha256').update(bytes).digest('hex'),
  }).toEqual(transferred);
  expect(runtimeRequests).toEqual(before);
  expect(writes).toEqual([]);
  await expect(dialog).toBeHidden();
  await tab.close();
});

test('changes the audience selection and cancels review without downloading or uploading', async ({
  context,
  page,
}) => {
  const { writes } = await auditAudienceTraffic(context, page);
  await openStudio(page);
  await page
    .getByRole('group', { name: 'Studio mode', exact: true })
    .getByRole('button', { name: 'Explore', exact: true })
    .click();
  await page.getByRole('button', { name: 'Open redundancy example', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Redundancy example', level: 1 })).toBeVisible();
  const downloads: string[] = [];
  page.on('download', (file) => downloads.push(file.suggestedFilename()));
  const dialog = await openExport(page);
  const primary = dialog.getByRole('checkbox', { name: 'Primary route', exact: true });
  const reserve = dialog.getByRole('checkbox', { name: 'Reserve route', exact: true });
  await primary.check();
  await expect(
    (await review(dialog)).getByText('Viewer controls · Primary route', { exact: true }),
  ).toBeVisible();
  const first = await preview(context, dialog, 'Redundancy example');
  const firstControls = first.player.getByRole('region', { name: 'Explore controls', exact: true });
  await expect(
    firstControls.getByRole('checkbox', { name: 'Primary route', exact: true }),
  ).toBeVisible();
  await expect(
    firstControls.getByRole('checkbox', { name: 'Reserve route', exact: true }),
  ).toHaveCount(0);

  await button(dialog, 'Change selection').click();
  await expect(button(dialog, 'Open audience preview')).toHaveCount(0);
  await expect(button(dialog, 'Download Player package')).toHaveCount(0);
  await primary.uncheck();
  await reserve.check();
  await expect(
    (await review(dialog)).getByText('Viewer controls · Reserve route', { exact: true }),
  ).toBeVisible();
  const second = await preview(context, dialog, 'Redundancy example');
  const secondControls = second.player.getByRole('region', {
    name: 'Explore controls',
    exact: true,
  });
  await expect(
    secondControls.getByRole('checkbox', { name: 'Reserve route', exact: true }),
  ).toBeVisible();
  await expect(
    secondControls.getByRole('checkbox', { name: 'Primary route', exact: true }),
  ).toHaveCount(0);
  await expect(
    firstControls.getByRole('checkbox', { name: 'Primary route', exact: true }),
  ).toBeVisible();
  await button(dialog, 'Cancel').click();
  await expect(dialog).toBeHidden();
  expect(downloads).toEqual([]);
  expect(writes).toEqual([]);
  await first.tab.close();
  await second.tab.close();
});
