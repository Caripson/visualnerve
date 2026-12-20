import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { authored, exportStudio, openWorkspace } from './fixtures';
import { tempoScoreFixture } from './tempo-score-fixture';

const button = (parent: Page | Locator, name: string) =>
  parent.getByRole('button', { name, exact: true });

test('shares playback between Control and Stage while Score is closed', async ({ page }) => {
  const { envelope, point, title } = await tempoScoreFixture();
  envelope.graph.simulation!.defaults.durationSeconds = 30;
  const project = authored(envelope);
  project.tempoPoints = [point];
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
    name: 'control.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  const original = await exportStudio(page);
  const windowAction = async (label: string) => {
    await button(page, 'Window').click();
    await button(page, label).click();
  };
  const panel = page.getByRole('region', { name: 'Control panel', exact: true });
  const stage = page.getByRole('group', { name: 'Stage playback controls', exact: true });
  const frame = panel.getByRole('spinbutton', { name: 'Frame' });
  const stageFrame = stage.getByRole('spinbutton', { name: 'Frame' });
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  await expect(panel).toBeHidden();
  await expect(stage).toBeHidden();
  await windowAction('Close Score');
  await windowAction('Open Control');
  await expect(panel).toHaveAttribute('data-dock', 'floating');
  await windowAction('Stage playback controls');
  await expect(stage).toBeVisible();
  await expect(score).toBeHidden();
  await button(page, 'Window').press('F4');
  await expect(panel).toBeHidden();
  await expect(stage).toBeHidden();
  await button(page, 'Window').press('F4');
  await expect(panel).toBeVisible();
  await expect(stage).toBeVisible();

  await frame.fill('9');
  await frame.press('Enter');
  await expect(stageFrame).toHaveValue('9');
  await expect(page.getByRole('group', { name: 'Stage tools', exact: true })).toBeVisible();
  await button(stage, 'Rewind').click();
  await expect(frame).toHaveValue('0');
  await panel.getByRole('combobox', { name: 'Playback speed' }).selectOption('0.5');
  await expect(panel.getByText('15 fps', { exact: true })).toBeVisible();
  await button(stage, 'Master volume').click();
  const volume = stage.getByRole('slider', { name: 'Master volume' });
  await volume.fill('50');
  await volume.press('Escape');
  await expect(button(panel, 'Master volume')).toHaveAccessibleDescription('50%');

  await button(panel, 'Play').click();
  await expect(stageFrame).toHaveValue('29');
  await expect(panel.getByText('30 fps', { exact: true })).toBeVisible();
  await button(stage, 'Pause').click();
  await button(panel, 'Step forward').click();
  await expect(stageFrame).toHaveValue('30');
  await button(panel, 'Step backward').click();
  await expect(stageFrame).toHaveValue('29');
  await button(panel, 'Loop scene').click();
  await expect(button(panel, 'Clear loop')).toHaveAttribute('aria-pressed', 'true');
  await expect(score).toBeHidden();
  await windowAction('Open Score');
  await expect(score.getByRole('slider', { name: 'Score playhead' })).toHaveAttribute(
    'aria-valuenow',
    '0',
  );
  await button(score, 'Clear loop').click();
  await expect(button(panel, 'Loop scene')).toHaveAttribute('aria-pressed', 'false');
  await button(stage, 'Stop run').click();
  await expect(button(panel, 'Stop run')).toBeDisabled();
  await windowAction('Stage playback controls');
  await expect(stage).toBeHidden();
  expect((await exportStudio(page)).graph).toEqual(original.graph);
});
