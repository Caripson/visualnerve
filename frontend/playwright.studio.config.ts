import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

function loopbackPort(value: string) {
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65_535)
    throw new Error(`Invalid Studio test port: ${value}`);
  return port;
}

const port = loopbackPort(process.env.VISUAL_NERVE_STUDIO_TEST_PORT ?? '5183');
const alphaBuild = process.env.VN_STUDIO_ALPHA_BUILD;
if (alphaBuild) {
  const expectedRevision = process.env.VN_STUDIO_ALPHA_REVISION;
  const manifest = JSON.parse(
    readFileSync(join(alphaBuild, 'downloads/bridge-release.json'), 'utf8'),
  );
  if (
    !expectedRevision ||
    !/^[a-f0-9]{40}$/.test(expectedRevision) ||
    manifest.revision !== expectedRevision ||
    manifest.sourceDirty !== false
  )
    throw new Error('Provide VN_STUDIO_ALPHA_REVISION matching the clean compiled Studio build.');
}
const baseURL = alphaBuild ? 'https://visualnerve.caripson.com/app/' : `http://127.0.0.1:${port}`;
const managedBridgePort = process.env.VISUAL_NERVE_STUDIO_TEST_BRIDGE_PORT;
const bridgePort = managedBridgePort === undefined ? undefined : loopbackPort(managedBridgePort);
const bridgeURL = alphaBuild
  ? 'https://127.0.0.1:4329'
  : bridgePort === undefined
    ? undefined
    : `http://127.0.0.1:${bridgePort}`;
if (!alphaBuild && bridgePort === port)
  throw new Error('Studio and its test bridge require distinct ports.');
if (bridgeURL) process.env.VISUAL_NERVE_STUDIO_TEST_BRIDGE_URL = bridgeURL;

const webServer = {
  reuseExistingServer: false,
  gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
  stdout: 'pipe',
  stderr: 'pipe',
} as const;

const compiledAlphaCases = new RegExp(
  [
    'starts a blank Studio with the Stage, Cast and Score',
    'starts on Stage and keeps the compact Charts and Score switches',
    'uses compact Score icons with touch and keyboard',
    'authors and restores ordered scenes while preserving the live playhead',
    'presentation bindings report real source values without changing the saved scenario or worker',
    'draws Stage shapes on visible Score channels and releases an occupied solo',
    'drawing on Stage creates a selected Score layer at the editing playhead',
    'reveals a newly drawn Stage sprite in the visible Score timeline',
    'opens the dropped Score frame on Stage so the new Cast sprite can be moved immediately',
    'places the same timed sprite at the selected channel and frame in a second scene',
    'drawing on Stage honors the selected Score cell while a different channel is soloed',
    'places an existing untimed Stage sprite at the playhead with Score closed',
    'dragging a Cast member onto Stage uses the selected Score cell',
    'uses the opening Score frame in idle Stage Preview',
    'uses native Stage fullscreen and restores focus and selection on exit',
    'plays, pauses and resets an unframed Score from native Stage fullscreen',
    'draws a timed Stage button without automatically linking an existing marker',
    'preserves authored caption contrast across themes, Player and Stage export',
    'preserves individual sprite fill and tint through Preview, Player and Stage export',
    'reports the active rendered property sources across animation, Behaviors, preview and physics',
    'a Stage button jumps to its saved marker by mouse, touch and keyboard in Preview and Player',
    'drags Cast audio to an exact Score frame without creating a Stage sprite',
    'edits an audio clip directly from Score without changing the paused run',
    'keeps new Cast video placements at the original size after resizing and reopening',
    'imports widescreen MP4 Cast originals across browser dimension rounding',
    'restores encrypted Studio media and rejects undecodable originals before replacing saved work',
    'preserves both saved diagrams after native IndexedDB abort and quota failures during restore',
    'exports a saved Stage without Score scenes through the editor, REST and MCP',
    'matches Studio keyframe animation choices in REST and MCP Stage frame exports',
    'schedules existing sprites with the same Score and Stage placement through UI, REST and MCP',
    'shares physics authoring and ordered live commands through REST and MCP',
    'builds the documented checkout from an empty vault and runs it identically in Studio, REST and MCP',
    'revokes Studio browser authority across grants, vault lock, unlock, and tab close',
    'preserves intrinsic Cast text and button dimensions through REST and MCP placements',
    'saves per-sprite fill and tint through REST and MCP without changing shared Cast',
    'changes one sprite’s Cast source atomically through REST and MCP',
    'Cast upserts can exchange originals and release the last reference in encrypted storage',
    'reuses saved Cast originals after replacements and removals in the same batch',
    'changes one animated sprite’s Cast member and preserves its authored placements',
    'places a Chart Cast member after its last sprite was removed',
    'pauses Cast audio when compact Score opens and resumes only on request',
    'rejects a stale Cast import after another tab replaces the same project from backup',
    'keeps Cast collection import open after a failed save and retries it once',
    'keeps a Cast content draft and both saved sprites after a failed write',
    'reuses selected Cast members and exact Behaviors across encrypted projects',
    'shows missing body and Explore command targets when reusing Cast scripts',
    'keeps a newer Cast original when a slower replacement finishes',
    'rejects an in-flight Cast image replacement after a sibling restores the same project',
    'rejects late Cast file selections after a workspace restore',
    'requires a fresh backup review before replacing a workspace restored in another tab',
    'stops the old Stage run when a sibling restores the same project UUID',
    'clears copied Score sprites when a sibling restores the same project UUID',
    'discards unsaved Cast content when the workspace restores the same original',
    'discards an Explain draft and removal confirmation after restoring the same project',
    'clears Explore proposals and control edits when restoring the same project',
    'discards queued Explore Play when another tab restores the same project',
    'discards the Score preview and its open start confirmation after a workspace restore',
    'discards a Score preview start awaiting its Worker after a workspace restore',
    'requires a new sprite removal confirmation after restoring the same project',
    'closes an unsaved Cast script when the workspace restores the same project UUID',
    'discards an unsaved span script when the workspace restores the same project',
    'discards an unsaved Score transition after restoring the same project',
    'discards an unsaved Score channel name after restoring the same project',
    'discards keyframe editing and Stage recording after restoring the same project',
    'discards pending Sprite Inspector widths after restoring the same project',
    'discards pending Physics Inspector fields after restoring the same project',
    'discards unsaved Stage frame settings after restoring the same project',
    'requires reopening a Physics scenario after restoring the same project',
    'discards an unsaved Score span range after restoring the same project',
    'discards an unsaved Score toolbar cue after restoring the same project',
    'discards unsaved Scene settings after restoring the same project',
    'requires a new Cast Behavior attachment choice after restoring the same project',
    'requires a new Cast Behavior removal confirmation after restoring the same project',
    'requires a new history review after restoring a different project at the same version',
    'discards a project rename draft when a sibling restores the same project UUID',
    'requires a new Player review after another tab replaces the same project from backup',
    'imports, places, replaces, locks and reopens a shared Cast original',
    'preserves the saved project when a valid Studio file import aborts or runs out of storage',
    'keeps the encrypted shared Cast original after a replacement write aborts or runs out of storage',
    'shows rejected image drops on compact Stage and recovers on the next import',
    'places a drawn circle at its original Cast size',
    'centers untimed Cast artwork on Stage without clipping its original',
    'reuses Stage-drawn text and button bounds on Stage and Score after reopening',
    'cancels or saves inline Stage text with the keyboard in one Score edit',
    'resumes Stage drafts after Window and layout changes at the original Score frame',
    'resumes a Stage draft after audience preview and Score playback',
    'keeps new Stage text and button fields visible when restoring a smaller floating Stage',
    'resumes character selection in a Stage button after reopening the panel',
    'keeps a focused Stage draft action when the tools move into and out of the rail',
    'keeps a keyboard Stage outline and its Score frame when restoring a floating panel',
    'keeps actions outside tall Stage text and button fields in landscape',
    'collapses Score effects as a workspace view',
    'opens marker and cue dialogs at the selected Score frames on touch and keyboard',
    'edits tempo directly on the Score timeline without changing a paused run',
    'Score tempo changes presentation arrivals while REST and MCP preserve the native clock',
    'plays saved Score tempo from an offline Player ZIP without speeding up simulation time',
    'discards a draft from a selected cue frame after restoring the same project',
    'authors and moves Score markers and cues in the timeline without changing a paused run',
    'keeps keyboard transition and frame code selections visible while Score resizes',
    'double-click opens a frame script for direct editing in Score',
    'keeps unsaved Code drafts separate when switching Score frames',
    'starts Score color keys from the sprite fill and interpolates later keys',
    'follows the exact active position span through one continuous Score scrub',
    'moves a position key in world coordinates with one Undo',
    'keeps a locked path read-only',
    'edits a timed and an untimed Stage sprite together',
    'deduplicates Score spans, includes inactive sprites',
    'locks several sprites with the Stage touch selection tool',
    'ends selected sprite spans on the playhead with one undoable edit',
    'dismisses the Score modal before exiting Workspace fullscreen fallback',
    'opens other panels and Stage from Window while Score is maximized',
    'preserves the maximized Score when closing Player export from Window',
    'keeps the active maximized panel while switching through a compact Window menu',
    'groups and separates panels from Window on a compact workspace',
    'opens folded panel content from Window and preserves its draft',
    'maximizes folded panel content and restores the saved group and focus',
    'keeps focus in Code while typing after activating the selected tab',
    'keeps paused Score and keyboard focus through chart views and compact surface switches',
    'keeps Window keyboard focus between compact and desktop Studio layouts',
    'cancels a panel resize when the workspace changes bounds and keeps the saved layout',
    'cancels the Stage and Charts split resize when the workspace changes bounds',
    'keeps a dismissed Score panel docked after returning from compact Studio',
    'keeps keyboard focus visible behind a floating Studio panel',
    'keeps the active Score transport hittable when Animation rotates to a short viewport',
    'a later confirmed bridge Pause keeps a queued Stage activation paused',
    'discards Stage activations queued before and during Reset',
    'keeps a stopped run closed when a Stage activation was queued',
    'a saved Chart click action selects in Build and activates Studio Score',
    'Stop lets Explain Play start the selected step again through Studio, REST and MCP',
    'one distinct Studio start wins and an in-flight stale capture never starts a Worker',
    'atomically replaces a Ready Score start through REST and MCP without losing its marker',
    'distinguishes captured and saved Ready starts after moving a marker',
    'distinguishes captured and saved Ready starts after reordering scenes',
    'keeps authored Score Ready while applying Explore values through Studio, REST and MCP',
    'keeps a started Score paused during Explore edits through Studio, REST and MCP',
    'keeps paused Explore live while an admitted Explain marker waits for Play',
    'keeps Stage physics paused while applying Explore values through Studio, REST and MCP',
    'rejects stale Score wait signals across Reset through REST and MCP',
    'rejects live inputs while Studio Reset is awaiting publication',
    'makes Explain controls available after Reset interrupts an Explore value awaiting publication',
    'discards queued Inspector physics commands when Score resets',
    'releases a held force while its Worker start acknowledgement is missing',
    'preserves exact Score wait signal names through Studio, Script, REST and MCP',
    'queues a paused Score wait signal through Studio, REST and MCP',
    'queues paused Score transport commands through Studio, REST and MCP',
    'uses the captured marker list for live Score navigation through Studio, REST and MCP',
    'keeps captured Score playback available after removing the last authored scene',
    'previews captured scenes and frames after saved Score edits through Studio, REST and MCP',
    'keeps equal Studio bottlenecks in the same order across browser locales',
    'a reviewed Behavior updates one Explore value in Inspector, Charts and Stage',
    'restarts a completed Score run from its captured opening and respects a later Pause',
    'plays a completed Studio Explain run again through the editor, REST and MCP',
    'verifies a paused Studio replay through UI, REST and MCP',
    'preserves physics and Behavior activation over 100 Play, Pause and Reset cycles',
    'keeps queue, Score and physics deterministic with sparse or suspended display callbacks',
    'starts Score at a newly selected marker or scene start after Reset',
    'makes a shareable explanation from the Whiteboard template',
    'connects vertically arranged chart nodes with keyboard defaults',
    'requires an explicit target for a lone chart node and allows a self-loop',
    'discloses published property bindings and their static fallback before sharing',
    'discloses packaged particle attributes that drive audience routing',
    'reviews the exact routing of published scenarios and follows it in the audience Player',
    'reviews published arrivals and capacity and plays the matching model scenario',
    'reviews included infrastructure and follows its constraints in the audience Player',
    'discloses packaged item defaults, outcome rules and enabled improvements before sharing',
    'discloses a hidden collider that changes the packaged physics outcome',
    'shows the packaged budget and cost rates that limit the same audience run',
    'discloses off-frame and later Stage artwork in a reviewed Player package',
    'discloses the published animation played by the reviewed Player ZIP',
    'reviews and previews the selected Explore controls and readout for each Explain step',
    'authors Explain resets for named, inherited and all-body physics starts',
    'keeps Explain reset physics scenarios separate from the audience preference in an offline ZIP',
    'previews the complete included recordings before downloading the same original bytes',
    'discloses Score cues, markers, tempo and fades from the exact published scenes',
    'manually publishes, replaces, and removes reviewed Player downloads on a separate HTTPS host',
    'preserves a published Stage frame without artwork in preview and offline Player',
    'publishes explicit model scenarios and keeps Explain-only scenarios out of Player Free play',
    'prepares the same audience model scenario scope through REST and MCP',
    'keeps visible keyboard focus at both Explain boundaries in a reviewed offline Player',
    'authors three steps for the same queue and distinguishes continue, reset and restart',
    'keeps keyboard focus through source approval and Player mode changes',
    'activates a tiny overlapped Chart node from the text view in the reviewed offline ZIP',
    'keeps focus while changing route and numeric Explore controls in a reviewed Player',
    'keeps transport focus through playback, reset and completion in a reviewed offline Player',
    'keeps keyboard focus after enabling audio in a reviewed offline Player',
    'pauses and resets offline Player without waiting for an old Stage acknowledgement',
    'plays a completed Explain run again from its captured opening in offline Player',
    'restarts markerless Explain from the package opening after a later reset in offline Player',
    'restarts markerless Studio Explain at the opening scenario after a later Score reset',
    'identifies the frame Behavior stopped by the Score budget and resets offline',
    'compares both saved Checkout queue workloads',
    'scrubs the Countdown example',
    'reviews, runs and resets a contact Behavior in the Bouncing ball example',
    'authors markerless redundancy from an ordinary diagram',
  ].join('|'),
);

export default defineConfig({
  testDir: './tests/studio-e2e',
  grep: alphaBuild ? compiledAlphaCases : undefined,
  outputDir: './test-results/studio',
  reporter: [['list'], ['html', { outputFolder: './playwright-report/studio', open: 'never' }]],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  use: {
    baseURL,
    ...(alphaBuild ? { serviceWorkers: 'block' as const, ignoreHTTPSErrors: true } : {}),
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    },
  },
  webServer: alphaBuild
    ? [
        {
          ...webServer,
          name: 'Studio staging alpha bridge',
          command: '../scripts/e2e-server.sh',
          url: 'http://127.0.0.1:4327/api/v1/health',
        },
      ]
    : [
        {
          ...webServer,
          name: 'Studio',
          command: `npm run dev -- --config perf/soak.vite.config.ts --port ${port} --strictPort`,
          env: { VITE_VISUAL_NERVE_STUDIO_DEV: '1' },
          url: `${baseURL}/?studio=1`,
          timeout: 90_000,
        },
        ...(bridgeURL
          ? [
              {
                ...webServer,
                name: 'Studio bridge',
                command: `../bin/visual-nerve --static ../public --bridge --dev --addr 127.0.0.1:${bridgePort} --allowed-origin ${baseURL}`,
                url: `${bridgeURL}/api/v1/health`,
              },
            ]
          : []),
      ],
});
