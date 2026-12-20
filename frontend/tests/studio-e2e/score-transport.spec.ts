import { createHash, randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { StudioWorkerUpdate } from '../../src/simulation/protocol';
import type { StudioEnvelope } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';
import { studioScoreTicksPerSecond } from '../../src/studio/score-tempo';
import { openWorkspace } from './fixtures';
import { toneWav } from './media-clip-fixtures';
import { offlinePackage } from './offline-playback';
import { button } from './player-preview-fixtures';

test.use({ viewport: { width: 1660, height: 1080 }, actionTimeout: 10_000 });

function remote() {
  const { graph, studio, add } = interactiveExample('Score remote', 'Movie', {
    widthPx: 500,
    heightPx: 260,
    background: '#f7f6ec',
  });
  const sceneId = studio.scenes[0].id;
  const opening = {
    id: randomUUID(),
    name: 'Opening speed',
    version: 4,
    source: 'on startMovie\n  puppetTempo 12\n  hold score\nend',
  };
  const actions = [
    ['Forward', 'step score forward'],
    ['Backward', 'step score backward'],
    ['Run timeline', 'play score'],
    ['Hold timeline', 'hold score'],
    ['Set 24 fps', 'puppetTempo 24'],
    ['Use authored tempo', 'puppetTempo 0'],
  ];
  const control = {
    id: randomUUID(),
    name: 'Timeline buttons',
    version: 4,
    source: [
      'parameter choice as text',
      'on spriteActivated',
      ...actions.map(
        ([label, command]) => `  if choice == "${label}" then\n    ${command}\n  end if`,
      ),
      'end',
    ].join('\n'),
  };
  studio.movieBehaviors = [
    { id: randomUUID(), definitionId: opening.id, enabled: true, parameters: {} },
  ];
  studio.behaviorInstances = actions.map(([text], index) => ({
    id: randomUUID(),
    definitionId: control.id,
    spriteId: add(
      text,
      { kind: 'button', text },
      24 + 236 * (index % 2),
      20 + 80 * Math.floor(index / 2),
      216,
      60,
    ),
    enabled: true,
    parameters: { choice: text },
  }));
  // Stop at known frames so slower browsers exercise exactly the same transitions.
  studio.cues = [3, 28].map((frame) => ({
    id: randomUUID(),
    sceneId,
    frame,
    action: { kind: 'wait', signal: 'continue' },
  }));
  studio.tempoPoints = [{ id: randomUUID(), sceneId, frame: 24, rate: 0.5 }];
  // Use silent PCM to check the native media element independently of the Score trace.
  const wave = toneWav().buffer.fill(0, 44);
  const assetId = randomUUID();
  const castId = randomUUID();
  studio.mediaAssets = [
    {
      id: assetId,
      formatVersion: 1,
      kind: 'audio',
      mime: 'audio/wav',
      encoding: 'base64',
      byteLength: wave.length,
      durationMs: 1000,
      data: wave.toString('base64'),
      sha256: createHash('sha256').update(wave).digest('hex'),
    },
  ];
  studio.cast.push({ id: castId, name: 'Silence', content: { kind: 'media', assetId } });
  studio.audioClips = [
    {
      id: randomUUID(),
      sceneId,
      castId,
      name: 'Audio clock',
      firstFrame: 0,
      endFrame: 30,
      volume: 0.5,
    },
  ];
  const definitions = [opening, control];
  graph.diagram.settings.behaviors = { definitions, bindings: [] };
  graph.diagram.settings.studio = studio;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  return { envelope, definitions };
}

// Verify the actual frame intervals on the simulation clock, independently of
// the speed at which the browser renders the labels and publishes snapshots.
async function observeTiming(page: Page) {
  const journal = await page.evaluateHandle(() => {
    let arrivals: { frame: number; tick: number }[] = [];
    window.Worker = class extends window.Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', ({ data }: MessageEvent<StudioWorkerUpdate>) => {
          if (data.kind !== 'studio-state') return;
          arrivals = data.state.trace.flatMap((row) =>
            row.kind === 'arrival' && row.via === 'automatic'
              ? [{ frame: row.position.frame, tick: row.tick }]
              : [],
          );
        });
      }
    };
    return () => arrivals;
  });
  return async (frame: number, fps: number) => {
    const arrivals = await journal.evaluate((read) => read());
    const index = arrivals.map((row) => row.frame).lastIndexOf(frame);
    expect(index).toBeGreaterThanOrEqual(0);
    expect(arrivals[index + 1]).toEqual({
      frame: frame + 1,
      tick: arrivals[index].tick + studioScoreTicksPerSecond / fps,
    });
  };
}

async function exercise(stage: Locator, controls: Locator) {
  const expectRate = await observeTiming(stage.page());
  const audio = stage.page().locator('audio[hidden]');
  const held = controls.getByText(/Score held$/);
  const tempo = controls.getByText(/^Script tempo /);
  const live = (frame: number) => controls.getByText('Live frame ' + frame, { exact: true });
  const forward = button(stage, 'Forward');
  const backward = button(stage, 'Backward');
  const run = button(stage, 'Run timeline');
  const hold = button(stage, 'Hold timeline');
  const faster = button(stage, 'Set 24 fps');
  async function expectHeld(frame: number, fps: number) {
    await expect(live(frame)).toBeVisible();
    await expect(held).toBeVisible();
    if (fps) {
      await expect(tempo).toHaveText(`Script tempo ${fps} fps`);
      await expect(tempo).toBeVisible();
    } else await expect(tempo).toHaveCount(0);
    await expect(audio).toHaveJSProperty('paused', true);
    await expect(audio).toHaveJSProperty('playbackRate', (fps || 15) / 30);
    await expect
      .poll(() => audio.evaluate((el: HTMLAudioElement) => el.currentTime))
      .toBeCloseTo(frame / 30, 2);
  }
  async function pauseAndVerify() {
    await button(controls, 'Pause').click();
    await button(controls, 'Verify replay').click();
    await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  }

  await button(controls, 'Play').click();
  await expectHeld(0, 12);
  await forward.click();
  await expectHeld(1, 12);
  await backward.press('Enter');
  await expectHeld(0, 12);
  await run.click();
  await expect(live(3)).toBeVisible();
  await expect(held).toBeHidden();
  await expectRate(2, 12);
  await hold.click();
  await expectHeld(3, 12);
  await forward.click();
  await expectHeld(4, 12);
  await faster.click();
  await expectHeld(4, 24);
  await pauseAndVerify();
  await button(controls, 'Play').click();
  await expectHeld(4, 24);

  // The authored point takes over on frame 24, even without puppetTempo 0.
  await run.click();
  await expect(live(28)).toBeVisible();
  await expect(tempo).toHaveCount(0);
  await expectRate(5, 24);
  await expectRate(23, 24);
  await expectRate(24, 15);
  await hold.click();
  await expectHeld(28, 0);
  await backward.click();
  await expectHeld(27, 0);
  await backward.click();
  await expectHeld(26, 0);
  await faster.click();
  await expectHeld(26, 24);
  await button(stage, 'Use authored tempo').click();
  await expectHeld(26, 0);
  await run.click();
  await expect(live(28)).toBeVisible();
  await expectRate(27, 15);
  await pauseAndVerify();
  await button(controls, 'Reset').click();
  await expect(held).toBeHidden();
  await expect(tempo).toHaveCount(0);
  await button(controls, 'Play').click();
  await expectHeld(0, 12);
  await button(controls, 'Pause').click();
}

test('movie and sprite scripts operate Score transport and tempo in Studio and the offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  const { envelope, definitions } = remote();
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'score-remote.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: 'Score remote', level: 1, exact: true }),
  ).toBeVisible();
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  for (const { name, source } of definitions) {
    if (!(await cast.getByRole('list', { name: 'Behavior definitions' }).isVisible()))
      await cast.getByText('Behaviors (2)', { exact: true }).click();
    const panel = source.includes('on startMovie') ? 'Code' : 'Inspector';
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
  await exercise(stage, controls);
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
    await exercise(player.getByRole('region', { name: 'Stage', exact: true }), player);
  });
});
