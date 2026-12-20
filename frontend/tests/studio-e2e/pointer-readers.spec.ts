import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import type { StudioRunState } from '../../src/simulation/protocol';
import type { StudioEnvelope, StudioProjectV1 } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';
import { authored, exportStudio, openWorkspace } from './fixtures';
import { offlinePackage } from './offline-playback';
import { button } from './player-preview-fixtures';
import { stageMouse } from './stage-mouse';

test.use({ viewport: { width: 1660, height: 1080 }, actionTimeout: 10_000 });

type Example = 'drag' | 'clock';

function fixture(example: Example): StudioEnvelope {
  const { graph, studio, block } = interactiveExample('Pointer monitor', 'Board', {
    widthPx: 720,
    heightPx: 320,
    background: '#fffff0',
  });
  if (example === 'drag') {
    block('A', '#e89824', 40, 35, 115, 115);
    block('B', '#137455', 205, 35, 115, 115);
  } else delete studio.stageFrame;
  studio.cast.push({ id: randomUUID(), name: 'Label', content: { kind: 'text', text: 'Ready' } });
  const sceneId = studio.scenes[0].id;
  const markerId = randomUUID();
  studio.markers = [{ id: markerId, name: 'Check input', frame: 0, sceneId }];
  studio.cues = [{ id: randomUUID(), frame: 2, sceneId, action: { kind: 'loop', markerId } }];
  // There are no pointer or keyboard handlers. The frame samples the last input
  // independently of which sprite received a drag or owns the release.
  const definition = {
    id: randomUUID(),
    name: 'Monitor',
    version: 4,
    source:
      example === 'clock'
        ? `property shown as boolean = false
on framePrepared
  if shown == false and lastKeyTicks() < event.tick then
    place sprite 1 from member "Label" at 0, 0 size 180, 32
    set shown to true
  end if
end`
        : `property ready as boolean = false
on framePrepared
  if ready == false then
    set ready to true
    local i as number = 1
    repeat 9
      place sprite i from member "Label" at 358, i * 34 - 26 size 352, 32
      set i to i + 1
    end repeat
  end if
  set text of sprite 1 to mouseSprite()
  set text of sprite 2 to mouseMember()
  set text of sprite 3 to clickOn()
  set text of sprite 4 to clickMember()
  set text of sprite 5 to asText(mouseLoc())
  set text of sprite 6 to asText(clickLoc())
  set text of sprite 7 to concat(mouseButton(), concat(asText(mouseDown()), asText(mouseUp())))
  set text of sprite 8 to asText(mouseInside())
  local sinceKey as number = lastKeyTicks()
  if sinceKey < event.tick and sinceKey == lastEventTicks() then
    set text of sprite 9 to "Key activity"
  end if
end`,
  };
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  studio.frameBehaviors = [
    {
      id: randomUUID(),
      definitionId: definition.id,
      enabled: true,
      parameters: {},
      sceneId,
      frame: 0,
    },
  ];
  graph.diagram.settings.studio = studio;
  return { format: 'visual-nerve-studio', formatVersion: 1, graph };
}

async function observe(stage: Locator, controls: Locator, { sprites }: StudioProjectV1) {
  const [a, b] = sprites;
  const mouse = stage.page().mouse;
  const label = (n: number) => stage.locator(`[data-runtime-channel="${n}"]`);
  const point = ({ x, y }: { x: number; y: number }) => `point(${x}, ${y})`;
  // Check the actual replay journal. Reading a clock never opts in to key text.
  const journal = await stage.page().evaluateHandle(() => {
    const NativeWorker = window.Worker;
    let state: StudioRunState | undefined;
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', ({ data }) => {
          if (data.kind === 'studio-state') state = data.state;
        });
      }
    };
    return () =>
      state?.inputs
        .map(({ intent }) => intent)
        .filter((intent) => intent.kind === 'stage-activity' || intent.kind === 'stage-key');
  });
  await button(controls, 'Play').click();
  await expect(label(8)).toBeVisible();
  const move = await stageMouse(stage.page(), stage, 720, 320);
  const start = await move(90, 90);
  await mouse.down();
  await expect(label(7)).toHaveText('primarytruefalse');
  await expect(label(1)).toHaveText(a.id);
  await expect(label(2)).toHaveText(a.castId);
  const end = await move(260, 100);
  await expect(label(1)).toHaveText(b.id);
  await expect(label(2)).toHaveText(b.castId);
  await expect(label(5)).toHaveText(point(end));
  await expect(label(7)).toHaveText('primarytruefalse');
  await mouse.up();
  await expect(label(7)).toHaveText('nonefalsetrue');
  await expect(label(1)).toHaveText(b.id);
  await expect(label(3)).toHaveText(a.id);
  await expect(label(4)).toHaveText(a.castId);
  await expect(label(6)).toHaveText(point(start));
  await expect(label(9)).toHaveText('Ready');
  await stage.page().keyboard.press('j');
  await expect(label(9)).toHaveText('Key activity');
  expect(await journal.evaluate((read) => read())).toEqual([
    { kind: 'stage-activity', input: 'keyboard' },
  ]);
  const empty = await move(75, 235);
  await expect(label(5)).toHaveText(point(empty));
  await expect(label(1)).toHaveText('');
  await expect(label(2)).toHaveText('');
  await expect(label(8)).toHaveText('true');
  await mouse.down();
  await expect(label(3)).toHaveText('');
  await expect(label(6)).toHaveText(point(empty));
  const outside = await move(75, -16);
  await expect(label(8)).toHaveText('false');
  await expect(label(5)).toHaveText(point(outside));
  await expect(label(7)).toHaveText('primarytruefalse');
  await mouse.up();
  await expect(label(7)).toHaveText('nonefalsetrue');
  await button(controls, 'Pause').click();
  const frozen = await label(5).textContent();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await expect(label(5)).toHaveText(frozen!);
  await expect(label(6)).toHaveText(point(empty));
  await expect(label(9)).toHaveText('Key activity');
}

async function exercise(page: Page, browser: Browser, example: Example, check: typeof observe) {
  test.setTimeout(110_000);
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'monitor.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture(example))),
  });
  await expect(
    page.getByRole('heading', { name: 'Pointer monitor', level: 1, exact: true }),
  ).toBeVisible();
  const project = authored(await exportStudio(page));
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Open Code', exact: true }).click();
  const code = page.getByRole('region', { name: 'Code panel' });
  const frame = code.getByRole('region', { name: 'Frame Behaviors for Board · Frame 0' });
  await frame
    .getByRole('combobox', { name: 'Saved Behavior', exact: true })
    .selectOption({ label: 'Monitor' });
  await button(frame, 'Review saved source').click();
  await button(frame, 'Allow saved source').click();
  await button(code, 'Close Code panel').click();
  const stage = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(stage, 'Preview Stage').click();
  await check(stage, controls, project);
  await button(controls, 'Stop run').click();
  await offlinePackage(page, browser, async (player) => {
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    await sources.getByText('Monitor · v4', { exact: true }).click();
    await button(sources, 'Allow Monitor').click();
    await check(player.getByRole('region', { name: 'Stage', exact: true }), player, project);
  });
}

test('a frame script reads the captured press and the current hit in Studio and the offline Player', async ({
  page,
  browser,
}) => {
  await exercise(page, browser, 'drag', observe);
});

test('a key clock alone makes an unframed Stage focusable without key handlers', async ({
  page,
  browser,
}) => {
  await exercise(page, browser, 'clock', async (stage, controls) => {
    await button(controls, 'Play').click();
    await expect(button(controls, 'Pause')).toBeEnabled();
    const surface = stage.locator('[data-studio-stage-surface]');
    const canvas = surface.locator('..');
    await expect(surface).toBeVisible();
    await expect(canvas).toHaveAttribute('tabindex', '0');
    await expect(stage.locator('[data-stage-key-target]')).toHaveCount(0);
    const label = stage.locator('[data-runtime-channel="1"]');
    await expect(label).toHaveCount(0);
    await surface.click();
    await expect(canvas).toBeFocused();
    await stage.page().keyboard.press('j');
    await expect(label).toHaveText('Ready');
    await button(controls, 'Pause').click();
  });
});
