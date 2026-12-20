import { expect, test, type Locator } from '@playwright/test';
import { nightMixControlSource, nightMixStartSource } from '../../src/studio/night-mix-example';
import { openWorkspace } from './fixtures';
import { offlinePackage } from './offline-playback';
import { button } from './player-preview-fixtures';

test.use({ viewport: { width: 1660, height: 1080 }, actionTimeout: 10_000 });

type Channel = { level: number; hz: number };
type Stereo = { left: Channel; right: Channel };
type MeterWindow = Window & { mixSamples?: Stereo[] };

// Tee the real destination feeds into one stereo bus. The native connection,
// media clocks, gains and panners all remain under application control.
function installMeters() {
  const history: Stereo[] = [];
  (window as MeterWindow).mixSamples = history;
  const buses = new Map<BaseAudioContext, ChannelSplitterNode>();
  function meter(context: BaseAudioContext) {
    const bus = context.createChannelSplitter(2);
    function channel(index: number) {
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0;
      bus.connect(analyser, index);
      const samples = new Float32Array(analyser.fftSize);
      const bins = new Float32Array(analyser.frequencyBinCount);
      return () => {
        analyser.getFloatTimeDomainData(samples);
        analyser.getFloatFrequencyData(bins);
        let energy = 0,
          peak = 0;
        for (const sample of samples) energy += sample * sample;
        for (let i = 1; i < bins.length; i++) if (bins[i] > bins[peak]) peak = i;
        return {
          level: Math.sqrt(energy / samples.length),
          hz: (peak * context.sampleRate) / analyser.fftSize,
        };
      };
    }
    const left = channel(0),
      right = channel(1);
    // Retain intermediate readings even if the Playwright host is busy.
    const timer = setInterval(() => {
      if (context.state === 'closed') clearInterval(timer);
      if (context.state !== 'running') return;
      history.push({ left: left(), right: right() });
      if (history.length > 300) history.shift();
    }, 25);
    buses.set(context, bus);
    return bus;
  }
  AudioNode.prototype.connect = new Proxy(AudioNode.prototype.connect, {
    apply(connect, node: AudioNode, args) {
      const result = Reflect.apply(connect, node, args);
      if (args[0] === node.context.destination) {
        const bus = buses.get(node.context) ?? meter(node.context);
        Reflect.apply(connect, node, [bus]);
      }
      return result;
    },
  });
}

async function mix(stage: Locator, controls: Locator) {
  const page = stage.page();
  async function press(label: string) {
    await page.evaluate(() => {
      (window as MeterWindow).mixSamples!.length = 0;
    });
    await button(stage, label).click();
  }
  async function heard(description: string, matches: (sample: Stereo) => boolean) {
    await expect
      .poll(
        async () => {
          const readings = await page.evaluate(() => (window as MeterWindow).mixSamples!);
          return readings.filter(matches).length;
        },
        { message: description, timeout: 8000 },
      )
      .toBeGreaterThanOrEqual(3);
  }
  // With the generated mono parts, full level is about 0.14 RMS and the
  // authored 60% mix is about 0.085. Ignore short attacks and note boundaries.
  const bass = (c: Channel) => c.hz > 70 && c.hz < 260;
  const bells = (c: Channel) => c.hz > 380 && c.hz < 1150;
  const normal = (c: Channel) => c.level > 0.065 && c.level < 0.11;
  const fading = (c: Channel) => c.level > 0.018 && c.level < 0.058;
  const reversed = ({ left, right }: Stereo) =>
    bells(left) && bass(right) && normal(left) && normal(right);

  await button(controls, 'Play').click();
  await expect(controls.getByText(/Score held$/)).toBeVisible();
  await heard(
    'bass left and bells right at 60%',
    ({ left, right }) => bass(left) && bells(right) && normal(left) && normal(right),
  );

  await press('Bass');
  await heard(
    'bells fading on the right',
    ({ left, right }) => bass(left) && bells(right) && fading(right),
  );
  await heard(
    'only bass remains',
    ({ left, right }) => bass(left) && left.level > 0.12 && right.level < 0.001,
  );
  await press('Bells');
  await heard(
    'both instruments sounding halfway through the crossfade',
    ({ left, right }) =>
      bass(left) &&
      bells(right) &&
      left.level > 0.045 &&
      left.level < 0.1 &&
      right.level > 0.045 &&
      right.level < 0.1,
  );
  await heard(
    'only bells remain',
    ({ left, right }) => bells(right) && left.level < 0.001 && right.level > 0.12,
  );

  await press('Both');
  await button(stage, 'Swap').click();
  await heard(
    'original stereo image during the fade',
    ({ left, right }) => bass(left) && bells(right) && fading(left) && right.level > 0.09,
  );
  await heard('bells left and bass right after the fade', reversed);

  await press('Fade out');
  await heard('both outputs fading down', ({ left, right }) => fading(left) && fading(right));
  await heard(
    'both outputs silent',
    ({ left, right }) => left.level < 0.001 && right.level < 0.001,
  );
  await press('Fade in');
  await heard('both outputs fading up', ({ left, right }) => fading(left) && fading(right));
  await heard('stereo image preserved on fade-in', reversed);
  await expect(page.getByRole('region', { name: 'Behavior fault', exact: true })).toBeHidden();
}

test('scripted stereo panning and fades reach the speakers in Studio and the offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await page.addInitScript(installMeters);
  await openWorkspace(page);
  await page
    .getByRole('button', { name: /^(New diagram\b|Create a diagram$)/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'New diagram', exact: true });
  await dialog.getByLabel('Template collection', { exact: true }).selectOption('studio');
  await dialog.getByRole('button', { name: /^Night mix\b/ }).click();
  await dialog.getByLabel('New diagram name', { exact: true }).fill('Stereo session');
  await button(dialog, 'Create diagram').click();
  await expect(
    page.getByRole('heading', { name: 'Stereo session', level: 1, exact: true }),
  ).toBeVisible();
  const definitions = [
    { name: 'Tape start', version: 4, source: nightMixStartSource },
    { name: 'Mix', version: 4, source: nightMixControlSource },
  ];
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  for (const { name, source } of definitions) {
    if (!(await cast.getByRole('list', { name: 'Behavior definitions' }).isVisible()))
      await cast.getByText('Behaviors (2)', { exact: true }).click();
    const panel = source.includes('on startMovie') ? 'Code' : 'Inspector';
    await button(cast, 'Open in ' + panel + ' · ' + name).click();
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
  await mix(stage, controls);
  await button(controls, 'Stop run').click();

  await offlinePackage(page, browser, async (player) => {
    await player.page().evaluate(installMeters);
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    for (const { name, version, source } of definitions) {
      await sources.getByText(name + ' · v' + version, { exact: true }).click();
      await expect(sources.getByLabel('Source for ' + name, { exact: true })).toHaveJSProperty(
        'textContent',
        source,
      );
      await button(sources, 'Allow ' + name).click();
    }
    await mix(player.getByRole('region', { name: 'Stage', exact: true }), player);
  });
});
