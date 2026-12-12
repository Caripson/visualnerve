import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { blankGraph } from '../../src/model/types';
import {
  emptyStudioProject,
  type StudioEnvelope,
  type StudioProjectV1,
} from '../../src/studio/document';
import { authored, exportStudio, openWorkspace, unlockStudioWorkspace } from './fixtures';
import { approveScriptedStageSource } from './scripted-stage';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';

const title = 'Arrange Stage sprites';
const sceneName = 'Arrangement';

function arrangementFixture() {
  const graph = blankGraph(title);
  const project = emptyStudioProject();
  const sceneId = randomUUID();
  project.scenes = [{ id: sceneId, name: sceneName, frameCount: 48 }];
  project.stageFrame = { widthPx: 560, heightPx: 320, background: '#ffffff' };

  const artwork = [
    { name: 'Left card', xPx: 40, yPx: 40, widthPx: 80, heightPx: 50, color: '#315f91' },
    { name: 'Middle card', xPx: 185, yPx: 120, widthPx: 130, heightPx: 70, color: '#2c755c' },
    { name: 'Right card', xPx: 430, yPx: 220, widthPx: 100, heightPx: 50, color: '#925437' },
  ];
  const sprites = artwork.map(({ name, color, ...geometry }) => {
    const castId = randomUUID();
    const spriteId = randomUUID();
    const spanId = randomUUID();
    const channelId = randomUUID();
    project.cast.push({
      id: castId,
      name,
      content: { kind: 'shape', shape: 'rectangle', style: { fill: color } },
    });
    project.sprites.push({
      id: spriteId,
      castId,
      name,
      opacity: 1,
      transform: { ...geometry, rotationRad: 0 },
    });
    project.channels.push({ id: channelId, sceneId, name: `${name} channel` });
    project.spans.push({ id: spanId, spriteId, channelId, firstFrame: 0, endFrame: 40 });
    return { name, spriteId, spanId };
  });
  const middle = sprites[1];
  project.tracks = [
    {
      id: randomUUID(),
      spanId: middle.spanId,
      property: 'scale',
      keyframes: [{ id: randomUUID(), frame: 10, value: 1.2 }],
    },
    {
      id: randomUUID(),
      spanId: middle.spanId,
      property: 'rotation',
      keyframes: [{ id: randomUUID(), frame: 10, value: 0.3 }],
    },
  ];
  const definitionId = randomUUID();
  const definition = {
    id: definitionId,
    name: 'Dim card on entry',
    version: 4 as const,
    source: 'on spriteEntered\n  set opacity of sprite to 68\nend',
  };
  graph.diagram.settings.behaviors = {
    definitions: [definition],
    bindings: [],
  };
  project.behaviorInstances = [
    {
      id: randomUUID(),
      spriteId: middle.spriteId,
      spanId: middle.spanId,
      definitionId,
      enabled: true,
      parameters: {},
    },
  ];
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  return { envelope, sprites, definition };
}

async function openArrangementProject(page: Page, envelope: StudioEnvelope) {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'stage-sprite-arrangement.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  return password;
}

function spriteControls(page: Page, sprites: ReturnType<typeof arrangementFixture>['sprites']) {
  const stage = page.locator('.studio-dock-stage');
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  return {
    artwork: sprites.map(({ spriteId }) => stage.locator(`[data-sprite-id="${spriteId}"]`)),
    stageButtons: sprites.map(({ name }) =>
      stage.getByRole('button', { name: `Select sprite ${name}`, exact: true }),
    ),
    scoreButtons: sprites.map(({ spanId, name }) =>
      score.locator(`[data-span-id="${spanId}"]`).getByRole('button', {
        name: `${name}, ${name} channel, frames 0 through 39`,
        exact: true,
      }),
    ),
  };
}

async function seekFrameTen(page: Page) {
  const playhead = page.getByRole('slider', { name: 'Score playhead', exact: true });
  await playhead.press('Home');
  await playhead.press('PageUp');
  await expect(playhead).toHaveAttribute('aria-valuenow', '10');
  await expect(page.getByText(`Previewing ${sceneName}, frame 10`, { exact: true })).toBeVisible();
}

async function arrangementCommand(page: Page, name: string) {
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  const align = page.getByText('Align', { exact: true });
  const command = page.getByRole('button', { name, exact: true });
  if (!(await command.isVisible())) await align.click();
  await expect(command).toBeEnabled();
  return command;
}

async function expectPositions(artwork: Locator[], points: [number, number][]) {
  for (const [index, [x, y]] of points.entries()) {
    await expect(artwork[index]).toHaveCSS('left', `${x}px`);
    await expect(artwork[index]).toHaveCSS('top', `${y}px`);
  }
}

function positioned(project: StudioProjectV1, points: [number, number][]): StudioProjectV1 {
  return {
    ...project,
    sprites: project.sprites.map((sprite, index) => {
      const [xPx, yPx] = points[index];
      return { ...sprite, transform: { ...sprite.transform, xPx, yPx } };
    }),
  };
}

test('retries a failed Stage arrangement on its reviewed selection and frame', async ({ page }) => {
  const { envelope, sprites } = arrangementFixture();
  const password = await openArrangementProject(page, envelope);
  await seekFrameTen(page);
  const saved = await exportStudio(page);
  const before = authored(saved);
  const { artwork, stageButtons, scoreButtons } = spriteControls(page, sprites);
  await stageButtons[0].click();
  await stageButtons[1].press('Shift+Enter');
  await scoreButtons[2].press('Shift+Enter');

  const align = await arrangementCommand(page, 'Align vertical centers');
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await align.click();
  const retry = page.getByRole('button', { name: 'Retry Stage arrangement', exact: true });
  await expect(retry).toBeVisible();
  await expect(retry.locator('svg[aria-hidden="true"]')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, recordSucceeded: true, committed: false });
  await expectPositions(artwork, [
    [40, 40],
    [185, 120],
    [430, 220],
  ]);
  const afterFailure = await exportStudio(page);
  expect(authored(afterFailure)).toEqual(before);
  expect(afterFailure.graph.diagram.version).toBe(saved.graph.diagram.version);

  await scoreButtons[2].press('Shift+Enter');
  await expect(retry).toBeDisabled();
  await scoreButtons[2].press('Shift+Enter');
  const playhead = page.getByRole('slider', { name: 'Score playhead', exact: true });
  await playhead.press('PageUp');
  await expect(playhead).toHaveAttribute('aria-valuenow', '20');
  await expect(retry).toBeDisabled();
  await playhead.press('PageDown');
  await expect(playhead).toHaveAttribute('aria-valuenow', '10');
  const animations = page.getByRole('checkbox', { name: 'Animate keyframes', exact: true });
  await animations.click();
  await expect(retry).toBeDisabled();
  await animations.click();
  await expect(retry).toBeEnabled();

  await retry.press('Enter');
  const aligned: [number, number][] = [
    [40, 130],
    [185, 120],
    [430, 130],
  ];
  await expectPositions(artwork, aligned);
  await expect(retry).toBeHidden();
  const committed = await exportStudio(page);
  expect(committed.graph.diagram.version).toBe(saved.graph.diagram.version + 1);
  expect(authored(committed)).toEqual(positioned(before, aligned));
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(before);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await seekFrameTen(page);
  expect(authored(await exportStudio(page))).toEqual(positioned(before, aligned));
});

test('requires a new Stage arrangement when another tab changes the reviewed rotation', async ({
  page,
  context,
}) => {
  const { envelope, sprites } = arrangementFixture();
  const password = await openArrangementProject(page, envelope);
  await seekFrameTen(page);
  const { artwork, stageButtons } = spriteControls(page, sprites);
  await stageButtons[0].click();
  await stageButtons[1].press('Shift+Enter');
  await stageButtons[2].press('Shift+Enter');

  const align = await arrangementCommand(page, 'Align vertical centers');
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await align.click();
  const retry = page.getByRole('button', { name: 'Retry Stage arrangement', exact: true });
  await expect(retry).toBeVisible();

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await seekFrameTen(sibling);
    await spriteControls(sibling, sprites).stageButtons[0].click();
    const rotation = sibling.getByRole('spinbutton', { name: 'Rotation (rad)', exact: true });
    await rotation.fill('1.2');
    await rotation.press('Enter');
    await expect
      .poll(() => artwork[0].evaluate((element: HTMLElement) => element.style.transform))
      .toContain('rotate(1.2rad)');
    const changed = await exportStudio(sibling);
    expect(authored(changed).sprites[0].transform.rotationRad).toBe(1.2);

    await retry.click();
    await expect(page.getByRole('alert')).toContainText(
      'The displayed geometry of “Left card” changed',
    );
    await expect(retry).toBeHidden();
    await expectPositions(artwork, [
      [40, 40],
      [185, 120],
      [430, 220],
    ]);
    const rejected = await exportStudio(page);
    expect(rejected.graph.diagram.version).toBe(changed.graph.diagram.version);
    expect(authored(rejected)).toEqual(authored(changed));

    await (await arrangementCommand(page, 'Distribute horizontal centers')).click();
    const distributed: [number, number][] = [
      [40, 40],
      [215, 120],
      [430, 220],
    ];
    await expectPositions(artwork, distributed);
    const fresh = await exportStudio(page);
    expect(authored(fresh)).toEqual(positioned(authored(changed), distributed));
  } finally {
    await sibling.close();
  }
});

test('shares Stage and Score sprite selection and saves two undoable arrangements at frame 10', async ({
  page,
}) => {
  const { envelope, sprites, definition } = arrangementFixture();
  const project = authored(envelope);
  const signal = 'arrangement-reviewed';
  project.cues = [
    {
      id: randomUUID(),
      sceneId: project.scenes[0].id,
      frame: 10,
      action: { kind: 'wait', signal },
    },
  ];
  const password = await openArrangementProject(page, envelope);
  await seekFrameTen(page);
  const saved = await exportStudio(page);
  const before = authored(saved);
  const { artwork, stageButtons, scoreButtons } = spriteControls(page, sprites);

  const original: [number, number][] = [
    [40, 40],
    [185, 120],
    [430, 220],
  ];
  const aligned: [number, number][] = [
    [40, 130],
    [185, 120],
    [430, 130],
  ];
  const distributed: [number, number][] = [
    [40, 130],
    [215, 120],
    [430, 130],
  ];
  await expectPositions(artwork, original);
  const middleTransform = await artwork[1].evaluate(
    (element: HTMLElement) => element.style.transform,
  );
  expect(middleTransform).toContain('rotate(0.3rad)');
  expect(middleTransform).toContain('scale(1.2)');

  await stageButtons[1].click();
  await expect(scoreButtons[1]).toHaveAttribute('aria-pressed', 'true');
  await stageButtons[0].press('Shift+Enter');
  await expect(scoreButtons[0]).toHaveAttribute('aria-pressed', 'true');
  await scoreButtons[2].click({ modifiers: ['Shift'] });
  await expect(stageButtons[2]).toHaveAttribute('aria-pressed', 'true');
  await stageButtons[0].click({ modifiers: ['Shift'] });
  await expect(scoreButtons[0]).toHaveAttribute('aria-pressed', 'false');
  await stageButtons[0].click({ modifiers: ['Shift'] });
  for (const control of [...stageButtons, ...scoreButtons]) {
    await expect(control).toHaveAttribute('aria-pressed', 'true');
  }
  await expect(page.getByRole('slider', { name: 'Score playhead', exact: true })).toHaveAttribute(
    'aria-valuenow',
    '10',
  );

  await (await arrangementCommand(page, 'Align vertical centers')).click();
  await expectPositions(artwork, aligned);
  await (await arrangementCommand(page, 'Distribute horizontal centers')).click();
  await expectPositions(artwork, distributed);
  expect(await artwork[1].evaluate((element: HTMLElement) => element.style.transform)).toBe(
    middleTransform,
  );

  const revised = await exportStudio(page);
  expect(authored(revised)).toEqual(positioned(before, distributed));
  expect(revised.graph.diagram.settings.behaviors).toEqual(saved.graph.diagram.settings.behaviors);

  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const redo = page.getByRole('button', { name: 'Redo', exact: true });
  await undo.click();
  await expectPositions(artwork, aligned);
  await undo.click();
  await expectPositions(artwork, original);
  await redo.click();
  await expectPositions(artwork, aligned);
  await redo.click();
  await expectPositions(artwork, distributed);
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await seekFrameTen(page);
  await expectPositions(artwork, distributed);
  expect(authored(await exportStudio(page))).toEqual(positioned(before, distributed));

  await approveScriptedStageSource(
    page,
    { spriteId: sprites[1].spriteId, definition },
    sprites[1].name,
  );
  const scoreControls = page.getByRole('region', { name: 'Score controls', exact: true });
  const stageViewport = page.locator('.studio-dock-stage .studio-stage-viewport');
  const playbackStatus = scoreControls.getByRole('status');
  const play = scoreControls.getByRole('button', { name: 'Play', exact: true });
  const wait = scoreControls.getByText(`Waiting for ${signal}`, { exact: true });
  await scoreControls.getByRole('button', { name: 'Return to live Score', exact: true }).click();
  await play.click();
  await expect(wait).toBeVisible();
  await expect(scoreControls.getByText('Live frame 10', { exact: true })).toBeVisible();
  await expectPositions(artwork, distributed);
  await expect(artwork[1]).toHaveCSS('opacity', '0.68');

  await scoreControls.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(playbackStatus).toHaveText(/^Paused/);
  const previewStage = page.getByRole('button', { name: 'Preview Stage', exact: true });
  await previewStage.click();
  await expect(stageViewport).toHaveAttribute('data-stage-frame-mode', 'presentation');
  await expectPositions(artwork, distributed);
  for (const control of stageButtons) await expect(control).toHaveCount(0);

  await play.click();
  await expect(playbackStatus).toHaveText(/^Playing/);
  await expect(wait).toBeVisible();
  await expectPositions(artwork, distributed);
  expect(await artwork[1].evaluate((element: HTMLElement) => element.style.transform)).toBe(
    middleTransform,
  );

  await previewStage.click();
  await scoreControls.getByRole('button', { name: 'Stop run', exact: true }).click();
  await expect(playbackStatus).toHaveText('Ready');
  await seekFrameTen(page);
  await expect(stageViewport).toHaveAttribute('data-stage-frame-mode', 'build');
  await expectPositions(artwork, distributed);
  for (const control of stageButtons) await expect(control).toBeVisible();
  await expect(artwork[1]).toHaveCSS('opacity', '1');
});

test('keeps an untimed Stage sprite selected through additive Score selection changes', async ({
  page,
}) => {
  const { envelope, sprites } = arrangementFixture();
  const project = authored(envelope);
  project.spans = project.spans.filter(({ id }) => id !== sprites[0].spanId);
  await openArrangementProject(page, envelope);
  const { stageButtons, scoreButtons } = spriteControls(page, sprites);
  const [untimed, middle, right] = stageButtons;
  const [, middleSpan, rightSpan] = scoreButtons;
  await seekFrameTen(page);

  await untimed.click();
  await expect(untimed).toHaveAttribute('aria-pressed', 'true');
  await middleSpan.click({ modifiers: ['Shift'] });
  await expect(untimed).toHaveAttribute('aria-pressed', 'true');
  await expect(middle).toHaveAttribute('aria-pressed', 'true');

  await rightSpan.press('Shift+Enter');
  await expect(right).toHaveAttribute('aria-pressed', 'true');
  await expect(middle).toHaveAttribute('aria-pressed', 'true');
  await expect(untimed).toHaveAttribute('aria-pressed', 'true');

  await middleSpan.click({ modifiers: ['Shift'] });
  await expect(middle).toHaveAttribute('aria-pressed', 'false');
  await expect(right).toHaveAttribute('aria-pressed', 'true');
  await expect(untimed).toHaveAttribute('aria-pressed', 'true');

  await rightSpan.press('Shift+Enter');
  await expect(right).toHaveAttribute('aria-pressed', 'false');
  await expect(untimed).toHaveAttribute('aria-pressed', 'true');

  await middleSpan.click();
  await expect(middle).toHaveAttribute('aria-pressed', 'true');
  await expect(untimed).toHaveAttribute('aria-pressed', 'false');
});

test.describe('Stage touch selection', () => {
  test.use({ hasTouch: true });

  test('keeps arrangement atomic when a touched group includes a position-keyed or locked sprite', async ({
    page,
  }) => {
    const { envelope, sprites } = arrangementFixture();
    const project = authored(envelope);
    project.sprites[2].locked = true;
    project.tracks!.push({
      id: randomUUID(),
      spanId: sprites[0].spanId,
      property: 'position',
      keyframes: [{ id: randomUUID(), frame: 10, value: { xPx: 40, yPx: 40 } }],
    });
    await openArrangementProject(page, envelope);
    const before = authored(await exportStudio(page));
    const { artwork, stageButtons, scoreButtons } = spriteControls(page, sprites);
    await seekFrameTen(page);

    await (await arrangementCommand(page, 'Select multiple sprites')).tap();
    await stageButtons[1].tap();
    await stageButtons[0].tap();
    await expect(scoreButtons[0]).toHaveAttribute('aria-pressed', 'true');
    await expect(scoreButtons[1]).toHaveAttribute('aria-pressed', 'true');
    await (await arrangementCommand(page, 'Align vertical centers')).tap();
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('“Left card” has position keyframes in its active span.');
    await expectPositions(artwork, [
      [40, 40],
      [185, 120],
      [430, 220],
    ]);

    await page.keyboard.press('Escape');
    await stageButtons[0].tap();
    await expect(scoreButtons[0]).toHaveAttribute('aria-pressed', 'false');
    await scoreButtons[2].click({ modifiers: ['Shift'] });
    await expect(artwork[2]).toHaveAttribute('data-selected', 'true');
    await (await arrangementCommand(page, 'Align vertical centers')).tap();
    await expect(alert).toContainText('Unlock “Right card” before arranging sprites.');
    await expectPositions(artwork, [
      [40, 40],
      [185, 120],
      [430, 220],
    ]);
    await page.keyboard.press('Escape');
    expect(authored(await exportStudio(page))).toEqual(before);
  });
});
