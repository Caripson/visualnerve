import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Browser } from '@playwright/test';
import type { StudioRunState, StudioWorkerUpdate } from '../src/simulation/protocol';
import {
  approveScriptedStageSource,
  openScriptedStage,
  queueWithBouncingBall,
} from '../tests/studio-e2e/scripted-stage';

test('preserves Studio playback and replay when native Chrome backgrounds its tab', async ({
  playwright,
}, testInfo) => {
  const profile = await mkdtemp(join(tmpdir(), 'vn-native-background-'));
  let browser: Browser | undefined;
  // Playwright's launch defaults change background behavior. Use a disposable native profile.
  const chrome = spawn(
    process.env.VN_STUDIO_NATIVE_CHROME!,
    [
      `--user-data-dir=${profile}`,
      '--remote-debugging-port=0',
      '--no-default-browser-check',
      '--no-first-run',
      '--window-size=1440,900',
      '--disable-backgrounding-occluded-windows',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  let launchError: Error | undefined;
  chrome.on('error', (error) => {
    launchError = error;
  });
  try {
    let port = '';
    await expect
      .poll(async () => {
        if (launchError) throw launchError;
        const address = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '');
        port = address.split('\n')[0];
        return port;
      })
      .toMatch(/^\d+$/);
    browser = await playwright.chromium.connectOverCDP(`http://127.0.0.1:${port}`, {
      isLocal: true,
      noDefaults: true,
    });
    const [context] = browser.contexts();
    const [editor] = context.pages();
    const control = await context.newCDPSession(editor);
    const { targetInfo } = await control.send('Target.getTargetInfo');
    await control.send('Emulation.setFocusEmulationEnabled', { enabled: false });
    const { windowId } = await control.send('Browser.getWindowForTarget');
    const waitingForTab = context.waitForEvent('page');
    const { targetId: otherTabId } = await control.send('Target.createTarget', {
      url: 'about:blank',
      newWindow: false,
      background: true,
      browserContextId: targetInfo.browserContextId,
    });
    const otherTab = await waitingForTab;
    const otherControl = await context.newCDPSession(otherTab);
    await otherControl.send('Emulation.setFocusEmulationEnabled', { enabled: false });
    const otherWindow = await otherControl.send('Browser.getWindowForTarget');
    expect(otherWindow.windowId).toBe(windowId);
    await control.send('Target.activateTarget', { targetId: targetInfo.targetId });

    const project = queueWithBouncingBall();
    await openScriptedStage(editor, project);
    await approveScriptedStageSource(editor, project, 'Ball', 'keyboard');
    const probe = await editor.evaluateHandle(() => {
      let state: StudioRunState | undefined;
      let changes: { visibility: DocumentVisibilityState; tick?: number }[] = [];
      document.addEventListener('visibilitychange', () => {
        changes.push({ visibility: document.visibilityState, tick: state?.tick });
      });
      const NativeWorker = window.Worker;
      window.Worker = class extends NativeWorker {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);
          this.addEventListener('message', ({ data }: MessageEvent<StudioWorkerUpdate>) => {
            if (data.kind === 'studio-state') state = data.state;
          });
        }
      };
      return {
        snapshot: () => ({ state, changes, visibility: document.visibilityState }),
        clearTransitions: () => {
          changes = [];
        },
      };
    });
    const score = editor.getByRole('region', { name: 'Score controls', exact: true });
    const button = (name: string) => score.getByRole('button', { name, exact: true });
    const animations = editor.getByRole('checkbox', { name: 'Animate keyframes', exact: true });
    const legend = editor.locator(`.studio-dock-stage [data-sprite-id="${project.legendId}"]`);
    const completed = [];

    for (const animated of [true, false]) {
      if ((await animations.isChecked()) !== animated) await animations.press('Space');
      await expect(animations).toHaveJSProperty('checked', animated);
      for (const background of [false, true]) {
        await probe.evaluate((value) => value.clearTransitions());
        expect(await editor.evaluate(() => document.visibilityState)).toBe('visible');
        await button('Play').press('Enter');
        await expect(score.getByText(/^Simulation 0\.[1-9]\d{2} s$/)).toBeVisible();
        if (background) {
          await control.send('Target.activateTarget', { targetId: otherTabId });
          await expect.poll(() => editor.evaluate(() => document.visibilityState)).toBe('hidden');
          await expect
            .poll(() => otherTab.evaluate(() => document.visibilityState))
            .toBe('visible');
        }
        await expect
          .poll(() => probe.evaluate((value) => value.snapshot().state?.status))
          .toBe('completed');
        const sample = await probe.evaluate((value) => value.snapshot());
        expect(sample.visibility).toBe(background ? 'hidden' : 'visible');
        expect(sample.state).toMatchObject({ status: 'completed', tick: 9000, inputs: [] });
        if (background) {
          expect(sample.changes).toEqual([{ visibility: 'hidden', tick: expect.any(Number) }]);
          expect(sample.changes[0].tick).toBeLessThan(3_000);
          await control.send('Target.activateTarget', { targetId: targetInfo.targetId });
          await expect.poll(() => editor.evaluate(() => document.visibilityState)).toBe('visible');
        } else expect(sample.changes).toEqual([]);

        await expect(score.getByText(/^Completed(?: · Score held)?$/)).toBeVisible();
        await expect(legend).toHaveCSS('opacity', animated ? '0.55' : '1');
        await button('Verify replay').press('Enter');
        await expect(score.getByText(/^Replay verified at 3\.000 s/)).toBeVisible();
        completed.push({ animated, background, state: sample.state!, transitions: sample.changes });
        await button('Reset').press('Enter');
        await expect(score.getByText('Ready', { exact: true })).toBeVisible();
      }
    }

    const [reference, ...variants] = completed;
    for (const variant of variants) expect(variant.state).toEqual(reference.state);
    expect(reference.state.model.events.length).toBeGreaterThan(0);
    expect(reference.state.physics?.contacts).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'begin' })]),
    );
    expect(reference.state.score.position.frame).toBeGreaterThan(24);
    await button('Stop run').press('Enter');
    await testInfo.attach('Native Chrome visibility and Studio state', {
      contentType: 'application/json',
      body: JSON.stringify({
        revision: process.env.VN_STUDIO_ALPHA_REVISION,
        chrome: browser.version(),
        runs: completed.map(({ state, ...conditions }) => ({
          ...conditions,
          tick: state.tick,
          stateSha256: createHash('sha256').update(JSON.stringify(state)).digest('hex'),
        })),
      }),
    });
    await probe.dispose();
  } finally {
    try {
      await browser?.close();
    } finally {
      if (chrome.pid !== undefined && chrome.exitCode === null && chrome.signalCode === null) {
        const exited = once(chrome, 'exit');
        chrome.kill('SIGTERM');
        await exited;
      }
      await rm(profile, { recursive: true, force: true });
    }
  }
});
