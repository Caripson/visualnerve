import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import type { StudioRunState, StudioWorkerUpdate } from '../../src/simulation/protocol';
import type { StudioEnvelope } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';
import { openWorkspace } from './fixtures';
import { offlinePackage } from './offline-playback';
import { button, windowMenu } from './player-preview-fixtures';

test.use({ viewport: { width: 1660, height: 1080 }, actionTimeout: 10_000, hasTouch: true });

// Two arrivals at the same marker are visually identical. Watch the real Score
// trace and the handler that requested the jump, including in the packaged app.
async function observeRun(page: Page) {
  const journal = await page.evaluateHandle(() => {
    let state: StudioRunState | undefined;
    window.Worker = class extends window.Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', ({ data }: MessageEvent<StudioWorkerUpdate>) => {
          if (data.kind === 'studio-state') state = data.state;
        });
      }
    };
    return () =>
      state && {
        arrivals: state.trace.flatMap((row) =>
          row.kind === 'arrival' && row.via !== 'automatic' ? [row.via] : [],
        ),
        activations: state.trace.flatMap((row) =>
          row.kind === 'spriteActivation' ? [row.input] : [],
        ),
        releases: state.behaviors?.trace.flatMap(({ event, outcome }) =>
          outcome === 'applied' &&
          (event.kind === 'castPointer' || event.kind === 'spritePointer') &&
          event.phase === 'up' &&
          event.button === 'primary'
            ? [event.kind]
            : [],
        ),
        phases: state.inputs.flatMap(({ intent }) =>
          intent.kind === 'stage-pointer' &&
          ['down', 'cancel', 'up', 'upOutside'].includes(intent.phase)
            ? [intent.phase]
            : [],
        ),
      };
  });
  return () => journal.evaluate((read) => read());
}

async function verifyReplay(controls: Locator) {
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
}

async function playBoth(
  page: Page,
  browser: Browser,
  editor: Locator,
  script: string,
  exercise: (stage: Locator, controls: Locator) => Promise<void>,
) {
  await editor
    .getByRole('combobox', { name: 'Saved Behavior', exact: true })
    .selectOption({ label: script });
  await button(editor, 'Review saved source').click();
  const review = editor.getByRole('group', { name: 'Review ' + script, exact: true });
  const source = await review.locator('code').textContent();
  expect(source).toContain('go to marker target');
  await button(review, 'Allow saved source').click();
  const code = page.getByRole('region', { name: 'Code panel', exact: true });
  if (await code.isVisible()) await button(code, 'Close Code panel').click();
  const stage = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(stage, 'Preview Stage').click();
  await exercise(stage, controls);
  await button(controls, 'Stop run').click();
  await offlinePackage(page, browser, async (player) => {
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    await sources.getByText(script + ' · v4', { exact: true }).click();
    await expect(sources.getByLabel('Source for ' + script, { exact: true })).toHaveJSProperty(
      'textContent',
      source,
    );
    await button(sources, 'Allow ' + script).click();
    await exercise(player.getByRole('region', { name: 'Stage', exact: true }), player);
  });
}

test('a shared Cast script turns Coast postcards on release in Studio and the offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  await openWorkspace(page);
  await page
    .getByRole('button', { name: /^(New diagram\b|Create a diagram$)/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'New diagram', exact: true });
  await dialog.getByLabel('Template collection', { exact: true }).selectOption('studio');
  await dialog.getByRole('button', { name: /^Coast postcards\b/ }).click();
  await dialog.getByLabel('New diagram name', { exact: true }).fill('Two ports');
  await button(dialog, 'Create diagram').click();
  await expect(
    page.getByRole('heading', { name: 'Two ports', level: 1, exact: true }),
  ).toBeVisible();
  await windowMenu(page).click();
  await button(page, 'Open Code').click();
  const code = page.getByRole('region', { name: 'Code panel', exact: true });
  await code.getByRole('combobox', { name: 'Code scope', exact: true }).selectOption('cast');
  await code
    .getByRole('combobox', { name: 'Cast member for code', exact: true })
    .selectOption({ label: 'Visit headland' });
  const editor = code.getByRole('region', {
    name: 'Cast Behaviors for Visit headland',
    exact: true,
  });
  await expect(
    editor.getByRole('combobox', { name: 'Score marker · target' }).locator('option:checked'),
  ).toHaveText('Headland');
  await playBoth(page, browser, editor, 'Turn card', async (stage, controls) => {
    const read = await observeRun(stage.page());
    const next = button(stage, 'Visit headland');
    const back = button(stage, 'Visit harbour');
    await button(controls, 'Play').click();
    await expect(
      stage.locator('[data-stage-pointer-sprite]').filter({ hasText: 'Visit headland' }),
    ).toBeVisible();
    await next.click();
    await expect(back).toBeVisible();
    await back.click();
    await expect(next).toBeVisible();
    await next.click();
    await expect(back).toBeVisible();
    await button(controls, 'Pause').click();
    await expect(button(controls, 'Verify replay')).toBeEnabled();
    await expect.poll(read).toMatchObject({
      arrivals: ['start', 'goto', 'goto', 'goto'],
      releases: ['castPointer', 'castPointer', 'castPointer'],
    });
    await verifyReplay(controls);
    await expect(stage.getByText('Visit harbour', { exact: true })).toBeVisible();
    await button(controls, 'Reset').click();
    await expect(next).toBeVisible();
    // The accessible native action remains available without a pointer.
    await button(controls, 'Play').click();
    await next.press('Enter');
    await expect(back).toBeVisible();
    await back.press('Space');
    await expect(next).toBeVisible();
    await expect.poll(read).toMatchObject({
      arrivals: ['start', 'goto', 'goto'],
      releases: [],
      activations: ['keyboard', 'keyboard'],
    });
    await button(controls, 'Pause').click();
  });
});

function sameFrame(): StudioEnvelope {
  const { graph, studio, add } = interactiveExample('Again', 'Page', {
    widthPx: 420,
    heightPx: 240,
    background: '#f7f6ec',
  });
  const markerId = randomUUID();
  const spriteId = add(
    'Repeat',
    { kind: 'button', text: 'Repeat', action: { kind: 'goto', markerId } },
    140,
    80,
    140,
    60,
  );
  delete studio.cues;
  studio.markers = [{ id: markerId, name: 'Opening', sceneId: studio.scenes[0].id, frame: 0 }];
  const definition = {
    id: randomUUID(),
    name: 'Go again',
    version: 4,
    source: `parameter target as text
on spritePointer
  if event.phase == "up" and event.button == "primary" then
    go to marker target
  end if
  if event.phase == "cancel" or event.phase == "upOutside" or event.phase == "down" then
    pass
  end if
end`,
  };
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  studio.behaviorInstances = [
    {
      id: randomUUID(),
      definitionId: definition.id,
      enabled: true,
      spriteId,
      spanId: studio.spans[0].id,
      parameters: { target: markerId },
    },
  ];
  graph.diagram.settings.studio = studio;
  return { format: 'visual-nerve-studio', formatVersion: 1, graph };
}

test('a Score span and its native button visit the same marker once per release', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'again.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(sameFrame())),
  });
  await button(page, 'Repeat, Repeat, frames 0 through 1799').click({ button: 'right' });
  await page
    .getByRole('menu', { name: 'Score span actions' })
    .getByRole('menuitem', { name: 'Script', exact: true })
    .click();
  const editor = page.getByRole('region', {
    name: 'Span Behaviors for Repeat · frames 0 through 1799',
    exact: true,
  });
  await expect(
    editor.getByRole('combobox', { name: 'Score marker · target' }).locator('option:checked'),
  ).toHaveText('Opening');
  await playBoth(page, browser, editor, 'Go again', async (stage, controls) => {
    const read = await observeRun(stage.page());
    const repeat = button(stage, 'Repeat');
    const mouse = stage.page().mouse;
    await button(controls, 'Play').click();
    await expect(
      stage.locator('[data-stage-pointer-sprite]').filter({ hasText: 'Repeat' }),
    ).toBeVisible();
    await repeat.hover();
    const box = (await repeat.boundingBox())!;
    const outside = () => mouse.move(box.x - 10, box.y + box.height / 2);
    await mouse.down();
    await expect.poll(read).toMatchObject({ phases: ['down'], arrivals: ['start'] });
    await outside();
    await mouse.up();
    await expect.poll(read).toMatchObject({ phases: ['down', 'upOutside'], arrivals: ['start'] });
    await repeat.hover();
    // Use the real captured pointer id. Synthetic cancellation doesn't cancel
    // the browser's physical mouse press, so release it outside afterwards.
    const cancel = await repeat.evaluateHandle((el) => {
      let pointerId = 0;
      el.addEventListener(
        'pointerdown',
        (e) => {
          pointerId = (e as PointerEvent).pointerId;
        },
        { once: true },
      );
      return () =>
        el.dispatchEvent(
          new PointerEvent('pointercancel', { bubbles: true, pointerId, isPrimary: true }),
        );
    });
    await mouse.down();
    await mouse.move(box.x + 10, box.y + 10);
    await cancel.evaluate((send) => send());
    await outside();
    await mouse.up();
    await expect
      .poll(read)
      .toMatchObject({ phases: ['down', 'upOutside', 'down', 'cancel'], arrivals: ['start'] });
    await repeat.click({ button: 'right' });
    await expect.poll(read).toMatchObject({
      phases: ['down', 'upOutside', 'down', 'cancel', 'down', 'up'],
      arrivals: ['start'],
    });
    await repeat.click();
    await expect
      .poll(read)
      .toMatchObject({ arrivals: ['start', 'goto'], releases: ['spritePointer'] });
    const touch = stage.page() === page;
    if (touch) await repeat.tap();
    else await repeat.click();
    await expect.poll(read).toMatchObject({ arrivals: ['start', 'goto', 'goto'] });
    await button(controls, 'Pause').click();
    await expect(button(controls, 'Verify replay')).toBeEnabled();
    await expect.poll(read).toMatchObject({
      arrivals: ['start', 'goto', 'goto'],
      releases: ['spritePointer', 'spritePointer'],
      activations: ['pointer', touch ? 'touch' : 'pointer'],
    });
    await verifyReplay(controls);
  });
});
