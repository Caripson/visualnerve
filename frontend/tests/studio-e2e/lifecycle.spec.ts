import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { authored, exportStudio, openWorkspace } from './fixtures';
import { button, openExport, preview, review, windowMenu } from './player-preview-fixtures';

test.use({ actionTimeout: 10000 });

const countdown = fileURLToPath(
  new URL('../../src/studio/template-fixtures/countdown.json', import.meta.url),
);

async function addSource(page: Page, scope: 'movie' | 'scene', name: string, source: string) {
  const panel = page.getByRole('region', { name: 'Code panel', exact: true });
  await panel.getByRole('combobox', { name: 'Code scope', exact: true }).selectOption(scope);
  const target = panel.getByRole('region', {
    name: scope === 'movie' ? 'Movie Behaviors' : 'Scene Behaviors for Countdown',
    exact: true,
  });
  await button(target, 'New Behavior').click();
  const form = target.getByRole('form', { name: 'Edit Studio Behavior source' });
  await form.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
  await form.getByRole('textbox', { name: /Visual Nerve Script/ }).fill(source);
  await button(form, 'Save and attach').click();
  const enabled = target
    .getByRole('group', { name, exact: true })
    .getByRole('checkbox', { name: 'Enabled' });
  await expect(enabled).toBeDisabled();
  await button(target, 'Review saved source').click();
  const prompt = target.getByRole('group', { name: `Review ${name}`, exact: true });
  await expect(prompt.locator('code')).toHaveText(source);
  await button(prompt, 'Allow saved source').click();
  // Checked state follows the encrypted save.
  await enabled.click();
  await expect(enabled).toBeChecked();
}

async function stopWithFault(root: Locator, controls: Locator) {
  await button(controls, 'Play').click();
  await button(controls, 'Pause').click();
  await button(controls, 'Play').click();
  await expect(root.getByRole('region', { name: 'Behavior fault' })).toHaveCount(0);
  await button(controls, 'Stop run').click();
  const fault = root.getByRole('region', { name: 'Behavior fault', exact: true });
  await expect(fault).toContainText('Cannot divide by zero.');
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  return fault;
}

test('authors movie and scene scripts in Code and waits for cleanup on Stop in Studio and Player', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(countdown);
  await expect(page.getByRole('heading', { name: 'Studio · Countdown', level: 1 })).toBeVisible();
  await windowMenu(page).click();
  await page.getByRole('button', { name: 'Open Code', exact: true }).click();
  // This intentional error can only fire when startup ran exactly once across pause/resume.
  await addSource(
    page,
    'movie',
    'Movie lifecycle',
    `property starts as number = 0
on movieStarted
  set starts to starts + 1
end
on movieStopped
  local probe as number = 1 % (starts - 1)
end`,
  );
  await addSource(
    page,
    'scene',
    'Scene lifecycle',
    `property active as boolean = false
on scenePrepared
  set active to true
end
on sceneExited
  set active to false
end`,
  );
  const saved = authored(await exportStudio(page));
  expect(saved.movieBehaviors).toMatchObject([{ enabled: true }]);
  expect(saved.sceneBehaviors).toMatchObject([{ enabled: true, sceneId: saved.scenes[0].id }]);
  const code = page.getByRole('region', { name: 'Code panel', exact: true });
  await button(code, 'Close Code panel').click();
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const fault = await stopWithFault(page.locator('body'), controls);
  await button(fault, 'Inspect fault source').click();
  const details = page.getByRole('dialog', { name: 'Captured Behavior fault' });
  await expect(details).toContainText('movieStopped');
  await button(details, 'Open target').click();
  await expect(code.getByRole('combobox', { name: 'Code scope', exact: true })).toHaveValue(
    'movie',
  );
  await button(fault, 'Stop faulted run').click();
  await expect(fault).toHaveCount(0);
  const dialog = await openExport(page);
  await review(dialog);
  const { tab, player } = await preview(context, dialog, 'Studio · Countdown');
  const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
  for (const name of ['Movie lifecycle', 'Scene lifecycle']) {
    await expect(button(player, 'Play')).toBeDisabled();
    await sources.getByText(name + ' · v4', { exact: true }).click();
    await button(sources, 'Allow ' + name).click();
  }
  await stopWithFault(player, player);
  await button(player, 'Reset').click();
  await expect(player.getByRole('region', { name: 'Behavior fault' })).toHaveCount(0);
  await tab.close();
});
