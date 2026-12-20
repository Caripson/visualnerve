import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { StudioWorkerUpdate } from '../../src/simulation/protocol';
import type { StudioEnvelope } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';
import { studioScoreFrameTicks } from '../../src/studio/score-tempo';
import { openWorkspace } from './fixtures';
import { offlinePackage } from './offline-playback';
import { button } from './player-preview-fixtures';

test.use({ viewport: { width: 1660, height: 1080 }, actionTimeout: 10_000 });

function titleScreen() {
  const { graph, studio, add } = interactiveExample('Title screen', 'Movie', {
    widthPx: 420,
    heightPx: 240,
    background: '#f7f6ec',
  });
  delete studio.cues;
  const sceneId = studio.scenes[0].id;
  const title = { id: randomUUID(), sceneId, name: 'Title', frame: 10 };
  const animation = { id: randomUUID(), sceneId, name: 'Animation', frame: 15 };
  studio.markers = [title, animation];
  const script = (name: string, source: string) => ({ id: randomUUID(), name, version: 4, source });
  const hold = script('Stay on title', 'on exitFrame\n  go to the frame\nend');
  const loop = script('Repeat animation', 'on exitFrame\n  go loop\nend');
  const jump = script(
    'Switch section',
    'parameter target as text\non spriteActivated\n  go to marker target\nend',
  );
  const definitions = [hold, loop, jump];
  studio.frameBehaviors = [
    { frame: 10, definitionId: hold.id },
    { frame: 50, definitionId: loop.id },
  ].map((attachment) => ({
    ...attachment,
    id: randomUUID(),
    sceneId,
    enabled: true,
    parameters: {},
  }));
  function place(text: string, firstFrame: number, endFrame: number, target: string) {
    const spriteId = add(text, { kind: 'button', text }, 100, 92, 220, 56);
    Object.assign(studio.spans.at(-1)!, { firstFrame, endFrame });
    return {
      id: randomUUID(),
      spriteId,
      definitionId: jump.id,
      enabled: true,
      parameters: { target },
    };
  }
  studio.behaviorInstances = [
    place('Start animation', 10, 11, animation.id),
    place('Back to title', 15, 51, title.id),
  ];
  graph.diagram.settings.behaviors = { definitions, bindings: [] };
  graph.diagram.settings.studio = studio;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  return { envelope, definitions };
}

// A frozen title and a one-frame loop look identical. Read the actual worker's
// arrivals so even a frame entered and immediately skipped in one tick is seen.
async function observeFrames(page: Page) {
  const journal = await page.evaluateHandle(() => {
    let frames: { frame: number; tick: number; via: string }[] = [];
    window.Worker = class extends window.Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', ({ data }: MessageEvent<StudioWorkerUpdate>) => {
          if (data.kind !== 'studio-state') return;
          frames = data.state.trace.flatMap((row) =>
            row.kind === 'arrival'
              ? [{ frame: row.position.frame, tick: row.tick, via: row.via }]
              : [],
          );
        });
      }
    };
    return () => frames;
  });
  return () => journal.evaluate((read) => read());
}

async function exercise(stage: Locator, controls: Locator, studio: boolean) {
  const read = await observeFrames(stage.page());
  const start = button(stage, 'Start animation');
  const back = button(stage, 'Back to title');
  const live = (frame: number) => controls.getByText('Live frame ' + frame, { exact: true });
  async function expectTitle() {
    await expect(live(10)).toBeVisible();
    await expect(start).toBeEnabled();
    await expect
      .poll(async () => (await read()).slice(-3).map((row) => row.frame))
      .toEqual([10, 10, 10]);
    const [a, b, c] = (await read()).slice(-3);
    expect([b.via, c.via]).toEqual(['frame', 'frame']);
    expect([b.tick - a.tick, c.tick - b.tick]).toEqual([
      studioScoreFrameTicks,
      studioScoreFrameTicks,
    ]);
  }
  async function verify() {
    await button(controls, 'Verify replay').click();
    await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  }

  await button(controls, 'Play').click();
  await expectTitle();
  await start.click();
  await expect(back).toBeEnabled();
  await expect
    .poll(async () => (await read()).filter((row) => row.frame === 15).length)
    .toBeGreaterThanOrEqual(2);
  const visits = await read();
  const frames = visits.map((row) => row.frame);
  const first = frames.indexOf(15);
  expect(visits[first].via).toBe('goto');
  expect(visits[first + 36].via).toBe('marker-loop');
  expect(frames.slice(0, first).every((frame) => frame <= 10)).toBe(true);
  expect(frames.slice(first, first + 37)).toEqual([
    ...Array.from({ length: 36 }, (_, i) => 15 + i),
    15,
  ]);
  await back.press('Enter');
  await expectTitle();
  await button(controls, 'Pause').click();
  await verify();
  await button(controls, 'Reset').click();
  await button(controls, 'Play').click();
  await expectTitle();
  await button(controls, 'Pause').click();
  expect((await read()).every(({ frame }) => frame <= 10)).toBe(true);
  if (studio) {
    // Explicit editor transport wins over the outgoing frame's automatic jump.
    await button(controls, 'Step forward').click();
    await expect(live(11)).toBeVisible();
    expect((await read()).at(-1)).toMatchObject({ frame: 11, via: 'step-forward' });
    await verify();
  }
}

test('exitFrame holds a title and loops a marker until navigation in Studio and the offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  const { envelope, definitions } = titleScreen();
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'title-screen.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: 'Title screen', level: 1, exact: true }),
  ).toBeVisible();
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  for (const { name, source } of definitions) {
    if (!(await cast.getByRole('list', { name: 'Behavior definitions' }).isVisible()))
      await cast.getByText('Behaviors (3)', { exact: true }).click();
    const panel = source.includes('on exitFrame') ? 'Code' : 'Inspector';
    await button(cast, `Open in ${panel} · ${name}`).click();
    const editor = page.getByRole('region', { name: panel + ' panel', exact: true });
    await button(editor, 'Review saved source').click();
    const review = editor.getByRole('group', { name: 'Review ' + name, exact: true });
    expect(await review.locator('code').textContent()).toBe(source);
    await button(review, 'Allow saved source').click();
    await expect(button(editor, 'Revoke execution trust')).toBeVisible();
    if (panel === 'Code') await button(editor, 'Close Code panel').click();
  }
  const stage = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(stage, 'Preview Stage').click();
  await exercise(stage, controls, true);
  await button(controls, 'Stop run').click();
  await offlinePackage(page, browser, async (player) => {
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    for (const { name, version, source } of definitions) {
      await sources.getByText(`${name} · v${version}`, { exact: true }).click();
      await expect(sources.getByLabel('Source for ' + name, { exact: true })).toHaveJSProperty(
        'textContent',
        source,
      );
      await button(sources, 'Allow ' + name).click();
    }
    await exercise(player.getByRole('region', { name: 'Stage', exact: true }), player, false);
  });
});
