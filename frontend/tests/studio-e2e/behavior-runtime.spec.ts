import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator } from '@playwright/test';
import type { StudioEnvelope } from '../../src/studio/document';
import { authored, exportStudio, openWorkspace } from './fixtures';

const fixture = fileURLToPath(new URL('../fixtures/studio/queue-behaviors.json', import.meta.url));
const queue = new URL('../fixtures/studio/queue-score.json', import.meta.url);

test.use({ actionTimeout: 10_000 });

async function review(editor: Locator, name: string, sourceExcerpt: string) {
  await editor
    .getByRole('combobox', { name: 'Saved Behavior', exact: true })
    .selectOption({ label: name });
  await editor.getByRole('button', { name: 'Review saved source', exact: true }).click();
  const preview = editor.getByRole('group', { name: `Review ${name}`, exact: true });
  await expect(preview.locator('code')).toContainText(sourceExcerpt);
  await preview.getByRole('button', { name: 'Allow saved source', exact: true }).click();
  await expect(
    editor.getByRole('button', { name: 'Revoke execution trust', exact: true }),
  ).toBeVisible();
}

test('a reviewed Behavior updates one Explore value in Inspector, Charts and Stage', async ({
  page,
}) => {
  const demo = JSON.parse(await readFile(queue, 'utf8')) as StudioEnvelope;
  const project = authored(demo);
  const model = demo.graph.simulation!;
  const work = model.nodes.find(({ type }) => type === 'work')!;
  const scene = project.scenes[0];
  const controlId = randomUUID();
  const definitionId = randomUUID();
  const name = 'Open extra capacity';
  const statement = `set control "${controlId}" to 3`;
  demo.graph.diagram.settings.behaviors = {
    definitions: [
      { id: definitionId, name, version: 4, source: `on frameEntered\n  ${statement}\nend` },
    ],
    bindings: [],
  };
  project.exploreControls = [
    {
      id: controlId,
      label: 'Checkout staffing',
      help: 'Choose the active service slots.',
      unit: 'slots',
      target: { kind: 'work-capacity', nodeId: work.id },
      input: { kind: 'number', initial: 1, min: 1, max: 3, step: 1 },
    },
  ];
  project.frameBehaviors = [
    {
      id: randomUUID(),
      sceneId: scene.id,
      frame: 0,
      definitionId,
      enabled: true,
      parameters: {},
    },
  ];

  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'explore-script.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(demo)),
  });
  await expect(
    page.getByRole('heading', { name: demo.graph.diagram.name, exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Open Code', exact: true }).click();
  await review(
    page.getByRole('region', { name: `Frame Behaviors for ${scene.name} · Frame 0` }),
    name,
    statement,
  );
  await page
    .getByRole('region', { name: 'Code panel' })
    .getByRole('button', { name: 'Close Code panel' })
    .click();
  await page.getByRole('button', { name: 'Explore', exact: true }).click();
  const controls = page.getByRole('region', { name: 'Explore controls', exact: true });
  await expect(controls.getByText('1 slots', { exact: true })).toBeVisible();
  const playback = page.getByRole('group', { name: 'Explore playback', exact: true });
  for (const action of ['Play', 'Pause', 'Reset', 'Stop']) {
    const name = `${action} Explore`;
    const button = playback.getByRole('button', { name, exact: true });
    await expect(button).toHaveAttribute('title', name);
    await expect(button.locator('svg[aria-hidden="true"]')).toBeVisible();
    await expect(button).toHaveText('');
  }
  await playback.getByRole('button', { name: 'Play Explore', exact: true }).press('Enter');
  await expect(controls.getByText('3 slots', { exact: true })).toBeVisible();
  for (const surface of ['Charts', 'Stage']) {
    await expect(
      page
        .getByRole('region', { name: `${surface} Explore readout`, exact: true })
        .getByText('Checkout staffing: 3 slots', { exact: true }),
    ).toBeVisible();
  }
  await page.getByText('Recent Explore changes', { exact: true }).click();
  await expect(page.getByText(/Checkout staffing: 3 slots.*Behavior/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Reset Explore', exact: true }).click();
  await expect(controls.getByText('1 slots', { exact: true })).toBeVisible();
  expect(authored(await exportStudio(page)).exploreControls).toEqual(project.exploreControls);
});

test('reviewed sprite and frame scripts replay the same queue presentation with independent parameters', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fixture);
  await expect(
    page.getByRole('heading', { name: 'Studio · Checkout Behaviors', level: 1 }),
  ).toBeVisible();
  const initial = authored(await exportStudio(page));
  const staff = initial.sprites.filter(({ name }) => name.startsWith('Checkout staff '));
  expect(staff).toHaveLength(2);
  expect(staff[0].castId).toBe(staff[1].castId);
  expect(staff[0].transform.xPx).not.toBe(staff[1].transform.xPx);
  const control = page.getByRole('region', { name: 'Score controls', exact: true });
  const stage = page.locator('.studio-stage');
  const score = page.getByRole('region', { name: 'Score', exact: true });
  const play = control.getByRole('button', { name: 'Play', exact: true });

  await play.click();
  await expect(
    control.getByText('Review and allow the saved Behavior source before running this simulation.'),
  ).toBeVisible();
  const first = score.getByRole('button', { name: /^Checkout staff A,/ });
  await first.focus();
  await first.press('Enter');
  const spriteWide = page.getByRole('button', { name: 'Sprite-wide', exact: true });
  await spriteWide.click();
  const firstEditor = page.getByRole('region', {
    name: 'Sprite Behaviors for Checkout staff A',
    exact: true,
  });
  await expect(firstEditor.getByLabel('opacity', { exact: true })).toHaveValue('25');
  await review(firstEditor, 'Checkout staff opacity', 'set opacity of sprite to opacity');

  const second = score.getByRole('button', { name: /^Checkout staff B,/ });
  await second.focus();
  await second.press('Enter');
  await spriteWide.click();
  const secondEditor = page.getByRole('region', {
    name: 'Sprite Behaviors for Checkout staff B',
    exact: true,
  });
  const secondOpacity = secondEditor.getByLabel('opacity', { exact: true });
  await expect(secondOpacity).toHaveValue('75');
  await secondOpacity.fill('80');
  await secondOpacity.press('Enter');

  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Open Code', exact: true }).click();
  await page.getByLabel('Frame for code', { exact: true }).fill('60');
  const frameEditor = page.getByRole('region', {
    name: 'Frame Behaviors for Checkout · Frame 60',
    exact: true,
  });
  await review(frameEditor, 'Present the rush', 'signal score presentation');
  await page.getByText('Model Behaviors', { exact: true }).click();
  for (const [name, excerpt] of [
    ['Watch checkout queue', 'queue.length > threshold'],
    ['Open reserve checkout', 'open reserve slot using resource staff'],
  ]) {
    await page.getByRole('button', { name: `Review ${name}`, exact: true }).click();
    await expect(page.getByLabel(`Saved source for ${name}`, { exact: true })).toContainText(
      excerpt,
    );
    await page.getByRole('button', { name: `Allow ${name}`, exact: true }).click();
    await expect(page.getByRole('button', { name: `Revoke ${name}`, exact: true })).toBeVisible();
  }
  await page.getByLabel('Run saved model Behaviors', { exact: true }).check();
  await page
    .getByRole('combobox', { name: 'Close reserve below the return threshold', exact: true })
    .selectOption({ label: 'Work' });

  const saved = authored(await exportStudio(page));
  expect(saved.behaviorInstances?.map(({ definitionId }) => definitionId)).toEqual([
    initial.behaviorInstances![0].definitionId,
    initial.behaviorInstances![0].definitionId,
  ]);
  expect(saved.behaviorInstances?.map(({ parameters }) => parameters.opacity)).toEqual([25, 80]);

  await play.click();
  await expect(control.getByText('Live frame 30', { exact: true })).toBeVisible();
  await expect(stage.getByText('Rush', { exact: true })).toBeVisible();
  await expect(stage.locator(`[data-sprite-id="${staff[0].id}"]`)).toHaveCSS('opacity', '0.25');
  await expect(stage.locator(`[data-sprite-id="${staff[1].id}"]`)).toHaveCSS('opacity', '0.8');

  await page.getByText(/^Behavior trace \(\d+\)$/).click();
  const trace = page.getByRole('list', { name: 'Behavior trace', exact: true });
  const outcomes = trace.getByRole('listitem').filter({ hasText: /applied/ });
  await expect(outcomes).toHaveCount(3);
  await expect(outcomes.nth(0)).toContainText(
    /Present the rush · Frame · frameEntered at Checkout, frame 60, tick 0 · 3:3 .*Score signal: present-rush/,
  );
  await expect(outcomes.nth(1)).toContainText(
    /Checkout staff A · spriteEntered at Checkout, frame 30, tick 0 · 5:3/,
  );
  await expect(outcomes.nth(2)).toContainText(
    /Checkout staff B · spriteEntered at Checkout, frame 30, tick 0 · 5:3/,
  );
  await expect(outcomes.nth(1)).toContainText(saved.behaviorInstances![0].id);
  await expect(outcomes.nth(2)).toContainText(saved.behaviorInstances![1].id);

  await expect(control.getByText('Live frame 0', { exact: true })).toBeVisible();
  await expect(stage.getByText('Normalday', { exact: true })).toBeVisible();
  await expect(control.getByText('Completed', { exact: true })).toBeVisible();
  const reserve = page.getByRole('list', { name: 'Model reserve trace', exact: true });
  const firstModelTrace = await reserve.getByRole('listitem').allTextContents();
  expect(firstModelTrace).toEqual([
    expect.stringMatching(/^opened-and-allocated at /),
    expect.stringMatching(/^closing-after-current at /),
    expect.stringMatching(/^closed at /),
  ]);
  const firstTrace = await trace.getByRole('listitem').allTextContents();
  expect(firstTrace.length).toBeGreaterThan(3);
  await control.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(control.getByText('Ready', { exact: true })).toBeVisible();
  await play.click();
  await expect(control.getByText('Completed', { exact: true })).toBeVisible({ timeout: 18_000 });
  expect(await trace.getByRole('listitem').allTextContents()).toEqual(firstTrace);
  expect(await reserve.getByRole('listitem').allTextContents()).toEqual(firstModelTrace);
  expect(authored(await exportStudio(page))).toEqual(saved);
});
