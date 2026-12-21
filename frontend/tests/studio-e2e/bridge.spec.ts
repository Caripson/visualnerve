import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { blankGraph, newEdge, newNode, type Diagram, type Graph } from '../../src/model/types';
import type { PresentationRuntimeState } from '../../src/presentation/types';
import { remapSimulationModel } from '../../src/simulation/copy';
import type {
  StudioReplayVerification,
  StudioRunCapture,
  StudioRunState,
  StudioWorkerCommand,
  StudioWorkerUpdate,
} from '../../src/simulation/protocol';
import type { TemplateRecord } from '../../src/storage/database';
import { withStudioProject } from '../../src/studio/authoring';
import { createBitmap, encodeBitmapPng } from '../../src/studio/bitmap';
import type {
  StudioEnvelope,
  StudioExplainStep,
  StudioExploreControl,
} from '../../src/studio/document';
import { emptyStudioProject, getStudioProject } from '../../src/studio/document';
import { getStudioExplainStepMissingReferences } from '../../src/studio/explain-step-authoring';
import { headlineSource } from '../../src/studio/headline-example';
import { proofSource } from '../../src/studio/proof-example';
import { digitsOnlySource } from '../../src/studio/field-example';
import { createStudioExploreExample } from '../../src/studio/explore-examples';
import { createStudioPhysicsExample } from '../../src/studio/physics-examples';
import { drawStudioShape, enableStudioSpritePhysics } from '../../src/studio/physics-authoring';
import { studioScoreTicksPerSecond } from '../../src/studio/score-runtime';
import type {
  StudioBridgeActionResult,
  StudioBridgeProjection,
} from '../../src/studio/bridge-commands';
import type { StudioPlayerPackageSummary } from '../../src/studio/player/preparations';
import type {
  stageFrameExportJobs,
  StageFrameExportJobStatus,
} from '../../src/studio/stage-frame-export-jobs';
import { authored, exportStudio, openWorkspace, whiteboard } from './fixtures';
import { indexedBytes } from './indexed-png-fixture';
import {
  endMediaFrame,
  firstMediaFrame,
  mediaScoreFixture,
  sampleSwatchVideo,
  swatchVideo,
  toneWav,
} from './media-clip-fixtures';
import { ferrySignalWav, mediaAsset } from './media-transport-fixtures';
import {
  openPresentationBindingFixture,
  presentationBindingFixture,
} from './presentation-binding-fixture';
import {
  openExport,
  preview,
  review,
  reviewedMediaDigest,
  selectedChartPackageFixture,
} from './player-preview-fixtures';
import {
  actor,
  approveScriptedStageSource,
  decorative,
  futureActor,
  highlightedStageFixture,
  offstageActor,
  openScriptedStage,
  scriptedStageFixture,
} from './scripted-stage';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';
import { tempoScoreFixture } from './tempo-score-fixture';
import { transitionScoreFixture } from './transition-score-fixture';

const bridgeOrigin = process.env.VISUAL_NERVE_STUDIO_TEST_BRIDGE_URL;
const queue = fileURLToPath(new URL('../fixtures/studio/queue-score.json', import.meta.url));
const queueBehaviors = new URL('../fixtures/studio/queue-behaviors.json', import.meta.url);
const operationHeader = 'x-visual-nerve-operation-id';

test.skip(
  !bridgeOrigin,
  'Set VISUAL_NERVE_STUDIO_TEST_BRIDGE_URL to a disposable Go loopback bridge.',
);

type StudioDocument = StudioBridgeProjection & { activeRunId?: string };
type AuthoringResult = {
  diagramId: string;
  baseVersion: number;
  results: StudioBridgeActionResult[];
};
type Run = {
  id: string;
  baseVersion: number;
  seed: number;
  durationSeconds: number;
  scenarioId?: string;
  physicsScenarioId?: string;
  acceptedPhysicsTick?: number;
  acceptedActivationTick?: number;
  lastReplay?: StudioReplayVerification;
  snapshotId?: number;
  resetRevision?: number;
  status: StudioRunState['status'];
  state?: StudioRunState;
};

function client(request: APIRequestContext, transport: 'rest' | 'mcp') {
  return async <T>(
    path: string,
    method = 'GET',
    data?: unknown,
    expected = 200,
    operationId?: string,
  ): Promise<T> => {
    const description = `${transport.toUpperCase()} ${method} ${path}`;
    if (transport === 'rest') {
      const response = await request.fetch(`/api/v1${path}`, {
        method,
        data,
        ...(operationId ? { headers: { [operationHeader]: operationId } } : {}),
      });
      const body = response.status() === 204 ? undefined : await response.json();
      expect(response.status(), `${description} ${response.ok() ? '' : JSON.stringify(body)}`).toBe(
        expected,
      );
      return body as T;
    }
    const response = await request.post('/mcp', {
      data: {
        jsonrpc: '2.0',
        id: randomUUID(),
        method: 'tools/call',
        params: {
          name: 'visual_nerve_request',
          arguments: { path, method, data, ...(operationId ? { operationId } : {}) },
        },
      },
    });
    expect(response.ok(), description).toBe(true);
    const envelope = await response.json();
    expect(envelope.error, description).toBeUndefined();
    const result = envelope.result.structuredContent;
    expect(
      result.status,
      `${description} ${result.status < 400 ? '' : JSON.stringify(result.body)}`,
    ).toBe(expected);
    expect(envelope.result.isError).toBe(expected >= 400);
    if (operationId && expected < 400) expect(result.operationId).toBe(operationId);
    return result.body as T;
  };
}

async function bridgeAccess(
  page: Page,
  request: APIRequestContext,
  access: 'read' | 'write',
  bridge?: URL,
) {
  await page.getByRole('button', { name: 'Local only: storage and privacy', exact: true }).click();
  if (bridge) {
    const secure = bridge.protocol === 'https:';
    const engine = page.context().browser()?.browserType().name();
    if (secure && (engine === 'chromium' || engine === 'firefox'))
      await page.context().grantPermissions(['local-network-access'], {
        origin: new URL(page.url()).origin,
      });
    await page.getByText('Local connection details', { exact: true }).click();
    await page
      .getByLabel('Local bridge address', { exact: true })
      .fill(`${secure ? 'wss:' : 'ws:'}//${bridge.host}/bridge`);
    await page.getByRole('button', { name: 'Save connection', exact: true }).click();
    await expect(
      page.getByText(/Connection saved with MCP Off|Local connection updated/),
    ).toBeVisible();
  }
  await page.getByLabel('MCP access', { exact: true }).selectOption(access);
  await expect(page.getByText('MCP connection: Connected', { exact: true })).toBeVisible();
  await expect
    .poll(async () => {
      const response = await request.get('/api/v1/settings/mcp-access');
      return response.ok() ? response.json() : response.status();
    })
    .toBe(access);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
}

async function documentedStudioActions(request: APIRequestContext) {
  const endpointDocs = await request.post('/mcp', {
    data: {
      jsonrpc: '2.0',
      id: randomUUID(),
      method: 'tools/call',
      params: {
        name: 'visual_nerve_api_docs',
        arguments: {
          document: 'endpoint',
          path: '/diagrams/{diagramId}/studio/commands',
          method: 'POST',
        },
      },
    },
  });
  expect(endpointDocs.ok()).toBe(true);
  const { error, result } = await endpointDocs.json();
  expect(error).toBeUndefined();
  expect(result.isError, result.isError ? result.content[0].text : undefined).toBe(false);
  const commandContract = JSON.parse(result.content[0].text) as {
    components: {
      schemas: { StudioAction: { oneOf: { properties: { type: { enum: string[] } } }[] } };
    };
  };
  return commandContract.components.schemas.StudioAction.oneOf.flatMap(
    ({ properties }) => properties.type.enum,
  );
}

test.describe('Scripted Stage input', () => {
  test.use({ hasTouch: true });

  test('Preview and the bridge deliver one ordered activation for each Stage input', async ({
    page,
    playwright,
  }) => {
    const bridge = new URL(bridgeOrigin!);
    expect(bridge.origin).toMatch(/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
    const fixture = scriptedStageFixture();
    await openScriptedStage(page, fixture);
    const request = await playwright.request.newContext({
      baseURL: bridge.origin,
      extraHTTPHeaders: { Origin: new URL(page.url()).origin },
    });
    try {
      const rest = client(request, 'rest');
      const mcp = client(request, 'mcp');
      await bridgeAccess(page, request, 'write', bridge);
      const graphPath = `/diagrams/${fixture.envelope.graph.diagram.id}`;
      const studio = `${graphPath}/studio`;
      const runs = `${studio}/runs`;
      const readStudio = () => mcp<StudioDocument>(studio);
      const original = await readStudio();
      expect(original.capabilities.spriteActivation).toBe(true);
      const stage = page.locator('.studio-stage-viewport');
      const sprite = stage.locator(`[data-sprite-id="${fixture.spriteId}"]`);
      const activation = stage.getByRole('button', { name: `Activate ${actor}`, exact: true });
      const preview = page.getByRole('button', { name: 'Preview Stage', exact: true });
      await stage.getByRole('button', { name: `Select sprite ${actor}`, exact: true }).click();
      await expect(sprite).toHaveAttribute('data-selected', 'true');
      await expect(activation).toHaveCount(0);
      expect((await readStudio()).activeRunId).toBeUndefined();
      expect(await rest(runs, 'POST', { baseVersion: original.baseVersion }, 403)).toMatchObject({
        code: 'SIMULATION_BEHAVIOR_NOT_APPROVED',
      });

      await preview.click();
      await activation.click();
      await expect(
        page
          .getByText('Review and allow the saved Behavior source before running this simulation.', {
            exact: true,
          })
          .first(),
      ).toBeVisible();
      expect((await readStudio()).activeRunId).toBeUndefined();
      await preview.click();
      await approveScriptedStageSource(page, fixture);
      await preview.click();
      for (const ineligible of [futureActor, offstageActor, decorative]) {
        await expect(
          stage.getByRole('button', { name: `Activate ${ineligible}`, exact: true }),
        ).toHaveCount(0);
      }
      expect((await readStudio()).activeRunId).toBeUndefined();
      const saved = await rest<Graph>(graphPath);

      await activation.click();
      await expect(sprite).toHaveCSS('opacity', '0.31');
      await expect(
        stage.getByRole('button', { name: `Activate ${futureActor}`, exact: true }),
      ).toBeVisible();
      const runId = (await readStudio()).activeRunId!;
      expect(runId).toBeTruthy();
      const run = `${runs}/${runId}`;
      const controls = `${run}/controls`;
      await activation.tap();
      await expect(sprite).toHaveCSS('opacity', '0.62');
      await activation.focus();
      await expect(activation).toBeFocused();
      await activation.press('Space');
      await expect(sprite).toHaveCSS('opacity', '0.83');
      const remote = { kind: 'sprite-activate', spriteId: fixture.spriteId };
      await rest(controls, 'POST', { ...remote, input: 'keyboard' }, 422);
      await mcp(controls, 'POST', { ...remote, spriteId: fixture.decorativeId }, 422);
      const mcpActivation = await mcp<Run>(controls, 'POST', remote);
      await expect(sprite).toHaveCSS('opacity', '0.94');
      const restActivation = await rest<Run>(controls, 'POST', remote);
      await expect(sprite).toHaveCSS('opacity', '0.95');

      const { state } = await mcp<Run>(run);
      const classes = ['pointer', 'touch', 'keyboard', 'api', 'api'];
      const inputs = state!.inputs.filter(({ intent }) => intent.kind === 'sprite-activate');
      const handled = state!.behaviors!.trace.filter(
        ({ outcome, event }) => outcome === 'handled' && event.kind === 'spriteActivated',
      );
      expect(inputs.map(({ intent }) => intent)).toEqual(
        classes.map((input) => ({
          kind: 'sprite-activate',
          spriteId: fixture.spriteId,
          input,
        })),
      );
      expect(mcpActivation.acceptedActivationTick).toBe(inputs[3].tick);
      expect(restActivation.acceptedActivationTick).toBe(inputs[4].tick);
      expect(handled).toHaveLength(classes.length);
      for (const [index, input] of inputs.entries()) {
        expect(handled[index]).toMatchObject({
          instanceId: fixture.binding.id,
          definitionId: fixture.definition.id,
          event: {
            kind: 'spriteActivated',
            spriteId: fixture.spriteId,
            input: classes[index],
            tick: input.tick,
          },
        });
        if (index > 0) {
          expect(input.sequence).toBeGreaterThan(inputs[index - 1].sequence);
          expect(input.tick).toBeGreaterThanOrEqual(inputs[index - 1].tick);
        }
      }
      const activated = state!.trace.filter(
        (row) => row.kind === 'spriteActivation' || (row.kind === 'arrival' && row.via === 'goto'),
      );
      expect(activated).toMatchObject(
        inputs.flatMap(({ tick }, index) => [
          {
            kind: 'spriteActivation',
            tick,
            spriteId: fixture.spriteId,
            input: classes[index],
            outcome: 'handled',
          },
          { kind: 'arrival', tick, via: 'goto', markerId: fixture.markerId },
        ]),
      );
      expect(state!.score.position).toEqual({ sceneId: fixture.sceneId, frame: 30 });
      expect(state!.behaviors?.instanceProperties).toContainEqual(
        expect.objectContaining({
          instanceId: fixture.binding.id,
          values: { calls: 5 },
        }),
      );
      const position = { sceneId: fixture.sceneId, frame: 0 };
      await mcp(controls, 'POST', { kind: 'preview', position });
      await expect
        .poll(async () => (await rest<Run>(run)).state?.preview?.position)
        .toEqual(position);
      expect(await rest(controls, 'POST', remote, 409)).toMatchObject({
        error: 'Leave the Score preview before activating a sprite.',
      });
      await mcp(controls, 'POST', { kind: 'leave-preview' });
      await expect.poll(async () => (await rest<Run>(run)).state?.preview).toBeUndefined();
      await bridgeAccess(page, request, 'read');
      await mcp(controls, 'POST', remote, 403);
      expect((await rest<Run>(run)).state?.inputs).toEqual(state!.inputs);
      expect(await rest<Graph>(graphPath)).toEqual(saved);
    } finally {
      await request.dispose();
    }
  });
});

test('REST and MCP inspect play and return without mutating the stack in a captured trial', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const project = getStudioProject(graph)!;
  project.behaviorInstances = [fixture.binding];
  fixture.definition.source = `parameter target as text
on spriteActivated
  if event.frame == 0 then
    local percent as number = 36
    play marker target
    set opacity of sprite to percent
  else
    play done
  end if
end`;
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    await approveScriptedStageSource(page, fixture);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const { capabilities, baseVersion } = await rest<StudioDocument>(path);
    expect(capabilities.studioPlaySequences).toBe(true);
    expect(capabilities.studioFrameNavigation).toBe(true);
    expect(capabilities.studioPlayContinuations).toBe(true);
    const { id } = await mcp<Run>(
      path + '/runs',
      'POST',
      { baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + id;
    const controls = run + '/controls';
    for (const entering of [true, false]) {
      await rest(controls, 'POST', { kind: 'play' });
      const { acceptedActivationTick } = await mcp<Run>(controls, 'POST', {
        kind: 'sprite-activate',
        spriteId: fixture.spriteId,
      });
      const position = { sceneId: fixture.sceneId, frame: entering ? 30 : 0 };
      await expect.poll(async () => (await rest<Run>(run)).state?.score.position).toEqual(position);
      await mcp(controls, 'POST', { kind: 'pause' });
      const { state, snapshotId } = await rest<Run>(run);
      const { trace, behaviors, score } = state!;
      expect(score.sequenceDepth).toBe(entering ? 1 : undefined);
      expect(trace.filter((row) => row.kind === 'arrival').at(-1)).toMatchObject({
        via: entering ? 'play' : 'return',
        tick: acceptedActivationTick,
        position,
      });
      const traceIndex = behaviors!.trace.findIndex(
        (row) =>
          row.event.kind === 'spriteActivated' &&
          row.event.tick === acceptedActivationTick &&
          row.outcome === 'handled',
      );
      expect(traceIndex).toBeGreaterThanOrEqual(0);
      const source = { kind: 'captured', runId: id, snapshotId, traceIndex };
      const effect = entering
        ? { kind: 'playScoreMarker', markerId: fixture.markerId }
        : { kind: 'playDone' };
      expect(await mcp(path + '/behavior-trials', 'POST', { source })).toMatchObject({
        result: { ok: true, effects: [effect], ...(entering && { suspendedAtLine: 5 }) },
      });
      if (entering) {
        expect(behaviors!.spriteOpacity).toHaveLength(0);
        expect(behaviors!.trace.some((row) => row.resumedFromLine)).toBe(false);
      } else {
        expect(behaviors!.spriteOpacity).toMatchObject([
          { spriteId: fixture.spriteId, percent: 36 },
        ]);
        const resumedIndex = behaviors!.trace.findIndex(
          (row) => row.outcome === 'handled' && row.resumedFromLine === 5,
        );
        expect(resumedIndex).toBeGreaterThanOrEqual(0);
        const trial = await rest(path + '/behavior-trials', 'POST', {
          source: { ...source, traceIndex: resumedIndex },
        });
        expect(trial).toMatchObject({
          source: { resumedFromLine: 5 },
          result: { ok: true, suspendedAtLine: 5, effects: [{ kind: 'playScoreMarker' }] },
        });
        expect(trial).not.toHaveProperty('result.continuation');
        await page.getByRole('button', { name: 'Window', exact: true }).click();
        await page.getByRole('button', { name: 'Open Behavior diagnostics', exact: true }).click();
        const panel = page.getByRole('region', { name: 'Behavior diagnostics panel', exact: true });
        const resumed = panel.locator('[data-outcome="handled"]').filter({
          hasText: 'Resumed after play on line 5.',
        });
        await resumed.getByRole('button', { name: 'Try event from start' }).click();
        await panel.getByRole('button', { name: 'Run isolated trial', exact: true }).click();
        await expect(
          panel.getByRole('region', { name: 'Trial result', exact: true }),
        ).toContainText('Trial stopped at play on line 5.');
      }
      expect(behaviors!.trace.every((row) => !('continuation' in row))).toBe(true);
      expect((await rest<Run>(run)).state?.score).toEqual(score);
      const replay = await rest<Run>(controls, 'POST', { kind: 'replay' });
      expect(replay.state?.trace).toEqual(trace);
      expect(replay.state?.score).toEqual(score);
    }
  } finally {
    await request.dispose();
  }
});

test('REST and MCP inspect frame jumps and marker loops in live playback and captured trials', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const project = getStudioProject(graph)!;
  fixture.definition.source = `parameter destination as number
on spriteActivated
  if event.frame == 0 then
    go to frame destination
  else
    go loop
  end if
end`;
  project.behaviorInstances = [{ ...fixture.binding, parameters: { destination: 45 } }];
  project.cues!.push({
    id: randomUUID(),
    sceneId: fixture.sceneId,
    frame: 45,
    action: { kind: 'wait', signal: 'finish' },
  });
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    await approveScriptedStageSource(page, fixture);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const { capabilities, baseVersion } = await mcp<StudioDocument>(path);
    expect(capabilities.studioFrameNavigation).toBe(true);
    const { id } = await rest<Run>(
      path + '/runs',
      'POST',
      { baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + id;
    const controls = run + '/controls';
    const trials = path + '/behavior-trials';
    for (const { from, frame, arrival, effect } of [
      {
        from: 0,
        frame: 45,
        arrival: { via: 'frame' },
        effect: { kind: 'gotoScoreFrame', frame: 45, line: 4 },
      },
      {
        from: 45,
        frame: 30,
        arrival: { via: 'marker-loop', markerId: fixture.markerId },
        effect: { kind: 'loopScoreMarker', line: 6 },
      },
    ]) {
      await rest(controls, 'POST', { kind: 'play' });
      const { acceptedActivationTick } = await mcp<Run>(controls, 'POST', {
        kind: 'sprite-activate',
        spriteId: fixture.spriteId,
      });
      const position = { sceneId: fixture.sceneId, frame };
      await expect.poll(async () => (await rest<Run>(run)).state?.score.position).toEqual(position);
      await mcp(controls, 'POST', { kind: 'pause' });
      const { state, snapshotId } = await rest<Run>(run);
      const { trace, behaviors, score } = state!;
      expect(trace.filter((row) => row.kind === 'arrival').at(-1)).toMatchObject({
        ...arrival,
        position,
        tick: acceptedActivationTick,
      });
      const traceIndex = behaviors!.trace.findIndex(
        ({ event, outcome }) =>
          event.kind === 'spriteActivated' &&
          event.tick === acceptedActivationTick &&
          event.frame === from &&
          outcome === 'handled',
      );
      expect(traceIndex).toBeGreaterThanOrEqual(0);
      const source = { kind: 'captured', runId: id, snapshotId, traceIndex };
      const trial = await rest(trials, 'POST', { source });
      expect(trial).toMatchObject({ result: { ok: true, effects: [effect] } });
      expect(await mcp(trials, 'POST', { source })).toEqual(trial);
      expect((await rest<Run>(run)).state?.score).toEqual(score);
      const replay = await mcp<Run>(controls, 'POST', { kind: 'replay' });
      expect(replay.state?.trace).toEqual(trace);
      expect(replay.state?.score).toEqual(score);
    }
  } finally {
    await request.dispose();
  }
});

test('REST and MCP inspect scripted video and sound channels and replay captured media actions', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const project = getStudioProject(graph)!;
  const screen = fixture.decorativeId;
  const film = mediaAsset(
    await readFile(new URL('../fixtures/studio/cast-original.webm', import.meta.url)),
    {
      kind: 'video',
      mime: 'video/webm',
      widthPx: 160,
      heightPx: 96,
      durationMs: 1000,
    },
  );
  const wave = mediaAsset(toneWav().buffer, { kind: 'audio', mime: 'audio/wav', durationMs: 1000 });
  project.mediaAssets = [film, wave];
  const screenCast = project.sprites.find(({ id }) => id === screen)!.castId;
  project.cast.find(({ id }) => id === screenCast)!.content = { kind: 'media', assetId: film.id };
  const [theme, next] = ['Theme', 'Next'].map((name) => ({
    id: randomUUID(),
    name,
    content: { kind: 'media' as const, assetId: wave.id },
  }));
  project.cast.push(theme, next);
  fixture.definition.source = `parameter screen as text
on spriteActivated
  set startTime of sprite screen to 15
  set stopTime of sprite screen to 50
  set movieTime of sprite screen to 30
  set movieRate of sprite screen to 0
  play sound 1 member "Theme" from 125 ms to 750 ms
  queue sound 1 member "Next" to 250 ms
  queue sound 1 member "Theme"
  set volume of sound 1 to 0.5
  set mute of sound 1 to true
  set loop of sound 1 to true
  pause sound 1
  set pan of sound 1 to -100
  fade sound 1 to 0.6 over 60000 ms
  set pan of sound 1 to 20
  set pan of sound 1 to 80
  fade in sound 2
  set pan of sound 2 to -40
  set volume of sound 2 to 0.25
  fade out sound 3 over 100 ms
  set pan of sound 3 to 100
end`;
  project.behaviorInstances = [{ ...fixture.binding, parameters: { screen } }];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    await approveScriptedStageSource(page, fixture);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const { capabilities, baseVersion } = await rest<StudioDocument>(path);
    expect(capabilities).toMatchObject({
      studioMediaTransport: true,
      studioSoundMix: true,
      studioMediaRanges: true,
      studioMediaCues: true,
      studioMediaWaits: true,
      studioInputWaits: true,
      studioTempoFps: true,
      studioMediaCueReads: true,
      studioAudioFormats: ['audio/wav', 'audio/mpeg', 'audio/ogg', 'audio/flac'],
    });
    expect((await mcp<StudioDocument>(path)).capabilities).toEqual(capabilities);
    const { id } = await mcp<Run>(
      path + '/runs',
      'POST',
      { baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + id;
    const controls = run + '/controls';
    await rest(controls, 'POST', { kind: 'play' });
    const { acceptedActivationTick } = await mcp<Run>(controls, 'POST', {
      kind: 'sprite-activate',
      spriteId: fixture.spriteId,
    });
    const startTick = acceptedActivationTick!;
    const fadeTicks = 60 * 3000;
    await expect
      .poll(async () => (await rest<Run>(run)).state?.behaviors?.media)
      .toMatchObject({
        videos: [
          {
            spriteId: screen,
            startTime: 15,
            stopTime: 50,
            movieTime: 30,
            movieRate: 0,
            status: 'paused',
            timeSeconds: 0.5,
            revision: expect.any(Number),
          },
        ],
        sounds: [
          {
            channel: 1,
            castId: theme.id,
            pan: -100,
            pendingPan: 80,
            fade: { from: 0.5, to: 0.6, startTick, endTick: startTick + fadeTicks },
            muted: true,
            loop: true,
            queue: [next.id, theme.id],
            queueRanges: [{ endTimeMs: 250 }, {}],
            status: 'paused',
            startTimeMs: 125,
            endTimeMs: 750,
            timeSeconds: 0.125,
            revision: expect.any(Number),
          },
          { channel: 2, status: 'stopped', volume: 0.25, pan: -40 },
          { channel: 3, status: 'stopped', volume: 0, pan: 100 },
        ],
      });
    await rest(controls, 'POST', { kind: 'pause' });
    const { state, snapshotId } = await mcp<Run>(run);
    const { media, trace } = state!.behaviors!;
    expect(media).toEqual((await rest<Run>(run)).state?.behaviors?.media);
    const [active, interrupted, finished] = media!.sounds;
    expect(active.volume).toBeGreaterThan(0.5);
    expect(active.volume).toBeCloseTo(0.5 + 0.1 * ((state!.tick - startTick) / fadeTicks), 8);
    for (const sound of [interrupted, finished]) {
      expect(sound).not.toHaveProperty('pendingPan');
      expect(sound).not.toHaveProperty('fade');
    }
    const traceIndex = trace.findIndex(
      ({ event, outcome }) =>
        event.kind === 'spriteActivated' &&
        event.tick === acceptedActivationTick &&
        outcome === 'handled',
    );
    expect(traceIndex).toBeGreaterThanOrEqual(0);
    const source = { kind: 'captured', runId: id, snapshotId, traceIndex };
    const trials = path + '/behavior-trials';
    const trial = await rest(trials, 'POST', { source });
    expect(trial).toMatchObject({
      result: {
        ok: true,
        parameters: { screen },
        effects: [
          { kind: 'setMovieStartTime', spriteId: screen, time: 15 },
          { kind: 'setMovieStopTime', spriteId: screen, time: 50 },
          { kind: 'setMovieTime', spriteId: screen, time: 30 },
          { kind: 'setMovieRate', spriteId: screen, rate: 0 },
          { kind: 'playSound', channel: 1, member: 'Theme', startTimeMs: 125, endTimeMs: 750 },
          { kind: 'queueSound', channel: 1, member: 'Next', endTimeMs: 250 },
          { kind: 'queueSound', channel: 1, member: 'Theme' },
          { kind: 'setSoundVolume', channel: 1, volume: 0.5 },
          { kind: 'setSoundMute', channel: 1, enabled: true },
          { kind: 'setSoundLoop', channel: 1, enabled: true },
          { kind: 'pauseSound', channel: 1 },
          { kind: 'setSoundPan', channel: 1, pan: -100 },
          { kind: 'fadeSoundTo', channel: 1, volume: 0.6, durationMs: 60000 },
          { kind: 'setSoundPan', channel: 1, pan: 20 },
          { kind: 'setSoundPan', channel: 1, pan: 80 },
          { kind: 'fadeInSound', channel: 2, durationMs: 1000 },
          { kind: 'setSoundPan', channel: 2, pan: -40 },
          { kind: 'setSoundVolume', channel: 2, volume: 0.25 },
          { kind: 'fadeOutSound', channel: 3, durationMs: 100 },
          { kind: 'setSoundPan', channel: 3, pan: 100 },
        ],
      },
    });
    expect(await mcp(trials, 'POST', { source })).toEqual(trial);
    expect(await rest<Run>(run)).toMatchObject({ snapshotId, state });
    const replay = await mcp<Run>(controls, 'POST', { kind: 'replay' });
    expect(replay.lastReplay).toMatchObject({ tick: state!.tick, inputCount: 1 });
    expect(replay.state?.behaviors?.media).toEqual(media);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP switch video sound and caption tracks and verify replay', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { spriteId, decorativeId: screen, futureId } = fixture;
  const project = getStudioProject(graph)!;
  const film = mediaAsset(
    await readFile(new URL('../fixtures/studio/cast-original.webm', import.meta.url)),
    { kind: 'video', mime: 'video/webm', widthPx: 160, heightPx: 96, durationMs: 1000 },
  );
  const wave = mediaAsset(toneWav().buffer, { kind: 'audio', mime: 'audio/wav', durationMs: 1000 });
  project.mediaAssets = [film, wave];
  const { castId } = project.sprites.find(({ id }) => id === screen)!;
  const member = project.cast.find(({ id }) => id === castId)!;
  member.content = { kind: 'media', assetId: film.id };
  project.cast.push({
    id: randomUUID(),
    name: 'Narration',
    content: { kind: 'media', assetId: wave.id },
  });
  project.sprites.find(({ id }) => id === futureId)!.castId = castId;
  // A captured trial must use the live selection, even after the script
  // has returned to the original audio and turned off the subtitles.
  fixture.definition.source = `parameter screen as text
on spriteActivated
  if trackEnabled(screen, 3) and trackEnabled(screen, 4) and trackText(screen, 4) == "Departure" then
    setTrackEnabled sprite screen 2 true
    setTrackEnabled sprite screen 4 false
  end if
end`;
  project.behaviorInstances = [{ ...fixture.binding, parameters: { screen } }];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
    ignoreHTTPSErrors: bridge.protocol === 'https:',
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest'),
      mcp = client(request, 'mcp');
    const path = '/diagrams/' + graph.diagram.id + '/studio',
      commands = path + '/commands';
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioVideoTracks).toBe(true);
    const update = (assetId: string, audioTrack = 2) => ({
      baseVersion: initial.baseVersion,
      actions: [
        {
          type: 'cast.upsert',
          member: {
            ...member,
            content: {
              ...member.content,
              audioTrack,
              textTrack: 0,
              tracks: [
                { kind: 'audio', name: 'English', assetId },
                {
                  kind: 'text',
                  name: 'Subtitles',
                  cues: [{ startMs: 0, endMs: 1000, text: 'Departure' }],
                },
              ],
            },
          },
        },
      ],
    });
    await mcp(commands + '/validate', 'POST', update(film.id), 422);
    await rest(commands, 'POST', update(wave.id, 4), 422);
    expect(await mcp(path)).toEqual(initial);
    const valid = update(wave.id);
    await rest(commands + '/validate', 'POST', valid);
    const { baseVersion } = await mcp<AuthoringResult>(commands, 'POST', valid);
    const saved = await rest<StudioDocument>(path);
    expect(saved.project!.cast).toContainEqual(valid.actions[0].member);
    await approveScriptedStageSource(page, fixture);
    const run = await rest<Run>(path + '/runs', 'POST', { baseVersion, durationSeconds: 60 }, 201);
    const route = path + '/runs/' + run.id,
      controls = route + '/controls';
    const selection = async () => (await rest<Run>(route)).state?.behaviors?.media?.tracks;
    const pick = { kind: 'stage-track', spriteId: screen, track: 3, enabled: true };
    await mcp(controls, 'POST', { kind: 'play' });
    await rest(controls, 'POST', { ...pick, track: 0 }, 422);
    await mcp(controls, 'POST', { ...pick, track: 5 }, 422);
    await rest(controls, 'POST', { ...pick, spriteId }, 422);
    await mcp(controls, 'POST', { ...pick, spriteId: futureId }, 409);
    await rest(controls, 'POST', pick);
    await expect
      .poll(selection)
      .toEqual([{ spriteId: screen, castId, audioTrack: 3, textTrack: 0 }]);
    await mcp(controls, 'POST', { ...pick, track: 4 });
    const selected = { spriteId: screen, castId, audioTrack: 3, textTrack: 4 };
    await expect.poll(selection).toEqual([selected]);
    await rest(controls, 'POST', { kind: 'sprite-activate', spriteId });
    await expect.poll(selection).toEqual([{ ...selected, audioTrack: 2, textTrack: 0 }]);
    const paused = await mcp<Run>(controls, 'POST', { kind: 'pause' });
    await rest(controls, 'POST', pick, 409);
    const trace = paused.state!.behaviors!.trace;
    const traceIndex = trace.findIndex(
      (row) => row.event.kind === 'spriteActivated' && row.outcome === 'handled',
    );
    expect(traceIndex).toBeGreaterThanOrEqual(0);
    expect(trace[traceIndex].mediaTrackSamples).toEqual([{ ...selected, timeMs: 0 }]);
    const source = { kind: 'captured', runId: run.id, snapshotId: paused.snapshotId, traceIndex };
    const trial = await mcp(path + '/behavior-trials', 'POST', { source });
    expect(trial).toMatchObject({
      result: {
        ok: true,
        effects: [
          { kind: 'setTrackEnabled', spriteId: screen, track: 2, enabled: true },
          { kind: 'setTrackEnabled', spriteId: screen, track: 4, enabled: false },
        ],
      },
    });
    expect(await rest(path + '/behavior-trials', 'POST', { source })).toEqual(trial);
    const verified = await rest<Run>(controls, 'POST', { kind: 'replay' });
    expect(verified.lastReplay).toMatchObject({ tick: paused.state?.tick, inputCount: 3 });
    expect(verified.state).toEqual(paused.state);
    await mcp(controls, 'POST', { kind: 'stop' });
    expect((await rest<StudioDocument>(path)).project).toEqual(saved.project);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP keep vector Direct to Stage per sprite and runtime channel', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { spriteId, decorativeId: flag, sceneId } = fixture;
  const project = getStudioProject(graph)!;
  const { castId } = project.sprites.find(({ id }) => id === flag)!;
  const member = project.cast.find(({ id }) => id === castId)!;
  member.name = 'Pennant';
  member.content = {
    kind: 'vector',
    intrinsicSize: { widthPx: 60, heightPx: 30 },
    paths: [
      {
        closed: true,
        vertices: [
          { x: 0, y: 0 },
          { x: 60, y: 0 },
          { x: 30, y: 30 },
        ],
      },
    ],
    fill: { kind: 'solid', color: '#006688' },
    stroke: '#ffcc22',
    strokeWidthPx: 2,
  };
  fixture.definition.source = `parameter flag as text
on spriteActivated
  place sprite 7 from member "Pennant" at 120, 100 size 60, 30
  set directToStage of sprite flag to not spriteDirectToStage(flag)
  set directToStage of sprite 7 to not spriteDirectToStage(7)
end`;
  project.behaviorInstances = [{ ...fixture.binding, parameters: { flag } }];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
    ignoreHTTPSErrors: bridge.protocol === 'https:',
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest'),
      mcp = client(request, 'mcp');
    const path = '/diagrams/' + graph.diagram.id + '/studio',
      commands = path + '/commands';
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioVectorDirectToStage).toBe(true);
    const place = {
      type: 'sprite.place',
      spriteId: randomUUID(),
      castId,
      position: { xPx: 200, yPx: 30 },
      directToStage: false,
    };
    const timed = {
      ...place,
      spriteId: randomUUID(),
      type: 'sprite.placeAtPlayhead',
      sceneId,
      frame: 0,
      spanId: randomUUID(),
      directToStage: true,
    };
    const update = { type: 'sprite.update', spriteId: flag, changes: { directToStage: true } };
    for (const action of [
      { ...update, spriteId },
      { ...update, changes: { directToStage: null } },
      { ...place, directToStage: 1 },
      { ...timed, castId: project.cast[0].id },
    ]) {
      const batch = { baseVersion: initial.baseVersion, actions: [action] };
      const failed = await mcp(commands + '/validate', 'POST', batch, 422);
      expect(await rest(commands, 'POST', batch, 422)).toEqual(failed);
    }
    expect(await mcp(path)).toEqual(initial);
    const batch = { baseVersion: initial.baseVersion, actions: [place, timed, update] };
    await rest(commands + '/validate', 'POST', batch);
    const { baseVersion } = await mcp<AuthoringResult>(commands, 'POST', batch);
    const saved = await rest<StudioDocument>(path);
    expect(
      [flag, place.spriteId, timed.spriteId].map(
        (id) => saved.project!.sprites.find((s) => s.id === id)?.directToStage,
      ),
    ).toEqual([true, false, true]);
    expect(saved.project!.cast).toEqual(initial.project!.cast);
    await approveScriptedStageSource(page, fixture);
    const run = await rest<Run>(path + '/runs', 'POST', { baseVersion, durationSeconds: 60 }, 201);
    const route = path + '/runs/' + run.id,
      controls = route + '/controls';
    await mcp(controls, 'POST', { kind: 'play' });
    await rest(controls, 'POST', { kind: 'sprite-activate', spriteId });
    await expect
      .poll(async () => (await mcp<Run>(route)).state?.behaviors?.spriteDirectToStage)
      .toEqual([{ spriteId: flag, enabled: false }]);
    const placed = (await rest<Run>(route)).state!.behaviors!.runtimeSprites!.find(
      (s) => s.channel === 7,
    )!;
    expect(placed.directToStage).toBe(true);
    await mcp(controls, 'POST', { kind: 'sprite-activate', spriteId });
    await expect
      .poll(async () => (await rest<Run>(route)).state?.behaviors?.spriteDirectToStage)
      .toBeUndefined();
    const paused = await rest<Run>(controls, 'POST', { kind: 'pause' });
    const trace = paused.state!.behaviors!.trace;
    const traceIndex = trace.findIndex(
      (row) =>
        row.event.kind === 'spriteActivated' &&
        row.outcome === 'handled' &&
        row.spriteDirectToStageSamples?.some((s) => s.spriteId === flag && !s.enabled),
    );
    expect(traceIndex).toBeGreaterThanOrEqual(0);
    expect(trace[traceIndex].spriteDirectToStageSamples).toEqual(
      expect.arrayContaining([
        { spriteId: flag, enabled: false },
        { spriteId: placed.spriteId, channel: 7, member: 'Pennant', enabled: true },
      ]),
    );
    const source = { kind: 'captured', runId: run.id, snapshotId: paused.snapshotId, traceIndex };
    const trial = await mcp(path + '/behavior-trials', 'POST', { source });
    expect(trial).toMatchObject({
      result: {
        ok: true,
        effects: [
          { kind: 'placeSprite', channel: 7, member: 'Pennant' },
          { kind: 'setSpriteDirectToStage', spriteId: flag, enabled: true },
          { kind: 'setChannelDirectToStage', channel: 7, enabled: false },
        ],
      },
    });
    expect(await rest(path + '/behavior-trials', 'POST', { source })).toEqual(trial);
    const verified = await mcp<Run>(controls, 'POST', { kind: 'replay' });
    expect(verified.lastReplay).toMatchObject({ tick: paused.state?.tick, inputCount: 2 });
    expect(verified.state).toEqual(paused.state);
    await rest(controls, 'POST', { kind: 'stop' });
    expect((await rest<StudioDocument>(path)).project).toEqual(saved.project);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP switch Direct to Stage for shared Cast members and verify replay', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { spriteId, decorativeId, futureId } = fixture;
  const project = getStudioProject(graph)!;
  const film = mediaAsset(
    await readFile(new URL('../fixtures/studio/cast-original.webm', import.meta.url)),
    { kind: 'video', mime: 'video/webm', widthPx: 160, heightPx: 96, durationMs: 1000 },
  );
  const wave = mediaAsset(toneWav().buffer, { kind: 'audio', mime: 'audio/wav', durationMs: 1000 });
  project.mediaAssets = [film, wave];
  const { castId } = project.sprites.find(({ id }) => id === decorativeId)!;
  const video = project.cast.find(({ id }) => id === castId)!;
  video.name = 'Ferry';
  video.content = { kind: 'media', assetId: film.id };
  project.sprites.find(({ id }) => id === futureId)!.castId = castId;
  const narration = {
    id: randomUUID(),
    name: 'Narration',
    content: { kind: 'media' as const, assetId: wave.id },
  };
  project.cast.push(narration);
  fixture.definition.source = `on spriteActivated
  set directToStage of member "Ferry" to not directToStage("Ferry")
end`;
  project.behaviorInstances = [{ ...fixture.binding, parameters: {} }];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
    ignoreHTTPSErrors: bridge.protocol === 'https:',
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest'),
      mcp = client(request, 'mcp');
    const path = '/diagrams/' + graph.diagram.id + '/studio',
      commands = path + '/commands';
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioDirectToStage).toBe(true);
    const mode = (member: typeof video, directToStage: unknown) => ({
      type: 'cast.upsert',
      member: { ...member, content: { ...member.content, directToStage } },
    });
    for (const action of [mode(narration, false), mode(video, 1), mode(project.cast[0], true)]) {
      const batch = { baseVersion: initial.baseVersion, actions: [action] };
      const failed = await mcp(commands + '/validate', 'POST', batch, 422);
      expect(await rest(commands, 'POST', batch, 422)).toEqual(failed);
    }
    expect(await mcp(path)).toEqual(initial);
    const gifId = randomUUID();
    const gif = (
      await readFile(new URL('../fixtures/studio/three-colors.gif', import.meta.url))
    ).toString('base64');
    const begin = {
      baseVersion: initial.baseVersion,
      actions: [
        mode(video, true),
        { type: 'cast.gif.import', castId: gifId, name: 'Beacon', data: gif },
      ],
    };
    await rest(commands + '/validate', 'POST', begin);
    const imported = await mcp<AuthoringResult>(commands, 'POST', begin);
    const members = (await rest<StudioDocument>(path)).project!.cast;
    const animation = members.find((m) => m.id === gifId)!;
    const foreground = mode(animation, true);
    const replace = {
      type: 'cast.media.replace',
      castId,
      mime: 'video/webm',
      data: (await readFile(new URL('../fixtures/studio/tracks.webm', import.meta.url))).toString(
        'base64',
      ),
    };
    const update = { baseVersion: imported.baseVersion, actions: [foreground, replace] };
    await mcp(commands + '/validate', 'POST', update);
    const { baseVersion, results } = await rest<AuthoringResult>(commands, 'POST', update);
    expect(results[1].assetId).not.toEqual(film.id);
    const saved = await mcp<StudioDocument>(path);
    expect(saved.project!.cast).toContainEqual(foreground.member);
    expect(saved.project!.cast.find((m) => m.id === castId)?.content).toEqual({
      kind: 'media',
      assetId: results[1].assetId,
      directToStage: true,
    });
    await approveScriptedStageSource(page, fixture);
    const run = await rest<Run>(path + '/runs', 'POST', { baseVersion, durationSeconds: 60 }, 201);
    const route = path + '/runs/' + run.id,
      controls = route + '/controls';
    await mcp(controls, 'POST', { kind: 'play' });
    await rest(controls, 'POST', { kind: 'sprite-activate', spriteId });
    await expect
      .poll(async () => (await mcp<Run>(route)).state?.behaviors?.directToStage)
      .toEqual([{ castId, enabled: false }]);
    // The second handler sees the live override, then restores the saved setting.
    // Its captured trial must use that false sample even after the override is gone.
    await mcp(controls, 'POST', { kind: 'sprite-activate', spriteId });
    await expect
      .poll(async () => (await rest<Run>(route)).state?.behaviors?.directToStage)
      .toBeUndefined();
    const paused = await rest<Run>(controls, 'POST', { kind: 'pause' });
    const trace = paused.state!.behaviors!.trace;
    const traceIndex = trace.findIndex(
      (row) =>
        row.event.kind === 'spriteActivated' &&
        row.outcome === 'handled' &&
        row.directToStageSamples?.[0]?.enabled === false,
    );
    expect(traceIndex).toBeGreaterThanOrEqual(0);
    expect(trace[traceIndex].directToStageSamples).toEqual([{ castId, enabled: false }]);
    const source = { kind: 'captured', runId: run.id, snapshotId: paused.snapshotId, traceIndex };
    const trial = await mcp(path + '/behavior-trials', 'POST', { source });
    expect(trial).toMatchObject({
      result: {
        ok: true,
        effects: [{ kind: 'setDirectToStage', member: 'Ferry', enabled: true }],
      },
    });
    expect(await rest(path + '/behavior-trials', 'POST', { source })).toEqual(trial);
    const verified = await mcp<Run>(controls, 'POST', { kind: 'replay' });
    expect(verified.lastReplay).toMatchObject({ tick: paused.state?.tick, inputCount: 2 });
    expect(verified.state).toEqual(paused.state);
    await rest(controls, 'POST', { kind: 'stop' });
    expect((await rest<StudioDocument>(path)).project).toEqual(saved.project);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP edit video cue points and inspect live and captured cue and end events', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { spriteId, sceneId } = fixture;
  const project = getStudioProject(graph)!;
  const film = mediaAsset(
    await readFile(new URL('../fixtures/studio/cast-original.webm', import.meta.url)),
    { kind: 'video', mime: 'video/webm', widthPx: 160, heightPx: 96, durationMs: 1000 },
  );
  project.mediaAssets = [film];
  const { castId } = project.sprites.find(({ id }) => id === spriteId)!;
  const member = project.cast.find(({ id }) => id === castId)!;
  member.content = { kind: 'media', assetId: film.id };
  fixture.definition.source = `parameter screen as text
on spriteActivated
  set movieRate of sprite screen to 1
end
on spriteCuePassed
  set opacity of sprite to 20 + mostRecentCuePoint(screen) + isPastCuePoint(screen, "Halfway")
end
on spriteMediaEnded
  set opacity of sprite to 80
end`;
  project.behaviorInstances = [{ ...fixture.binding, parameters: { screen: spriteId } }];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioMediaCues).toBe(true);
    expect(initial.capabilities.studioMediaCueReads).toBe(true);
    const signal = ferrySignalWav();
    const signalId = randomUUID();
    const cuePoints = [
      { name: '', timeMs: 0 },
      { name: 'Halfway', timeMs: 500 },
    ];
    const updated = { ...member, content: { ...member.content, cuePoints } };
    const { baseVersion } = await mcp<AuthoringResult>(path + '/commands', 'POST', {
      baseVersion: initial.baseVersion,
      actions: [
        { type: 'cast.upsert', member: updated },
        {
          type: 'cast.media.import',
          castId: signalId,
          name: signal.name,
          mime: signal.mimeType,
          data: signal.buffer.toString('base64'),
        },
      ],
    });
    const readBack = (await rest<StudioDocument>(path)).project!;
    expect(readBack.cast).toContainEqual(updated);
    expect(readBack.cast.find((item) => item.id === signalId)?.content).toMatchObject({
      cuePoints: [
        { name: 'Avgång', timeMs: 1000 },
        { name: '', timeMs: 2000 },
        { name: 'Avgång', timeMs: 3000 },
      ],
    });
    await approveScriptedStageSource(page, fixture);
    const { id } = await rest<Run>(
      path + '/runs',
      'POST',
      { baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + id;
    const controls = run + '/controls';
    await mcp(controls, 'POST', { kind: 'play' });
    const { acceptedActivationTick } = await rest<Run>(controls, 'POST', {
      kind: 'sprite-activate',
      spriteId,
    });
    await expect
      .poll(async () => (await mcp<Run>(run)).state?.behaviors?.spriteOpacity)
      .toMatchObject([{ spriteId, percent: 80 }]);
    await rest(controls, 'POST', { kind: 'pause' });
    const { state, snapshotId } = await mcp<Run>(run);
    const { trace } = state!.behaviors!;
    const events = trace.flatMap(({ event, outcome }, traceIndex) =>
      outcome === 'handled' && 'mediaKind' in event ? [{ event, traceIndex }] : [],
    );
    const target = {
      sceneId,
      frame: 0,
      arrivalOrdinal: 1,
      spriteId,
      spanId: '',
      bodyId: '',
      castId,
      mediaKind: 'video',
      channel: 0,
    };
    const start = acceptedActivationTick!;
    expect(events.map(({ event }) => event)).toEqual([
      {
        ...target,
        kind: 'spriteCuePassed',
        tick: start + 1,
        timeMs: 0,
        cuePointNumber: 1,
        cuePointName: '',
      },
      {
        ...target,
        kind: 'spriteCuePassed',
        tick: start + 1500,
        timeMs: 500,
        cuePointNumber: 2,
        cuePointName: 'Halfway',
      },
      { ...target, kind: 'spriteMediaEnded', tick: start + 3000, timeMs: 1000 },
    ]);
    for (const { event, traceIndex } of events) {
      const source = { kind: 'captured', runId: id, snapshotId, traceIndex };
      if ('cuePointNumber' in event)
        expect(trace[traceIndex].mediaCuePositions).toEqual([
          { spriteId, castId, timeMs: event.timeMs },
        ]);
      const percent = 'cuePointNumber' in event ? (event.cuePointNumber === 1 ? 21 : 23) : 80;
      const trial = await rest(path + '/behavior-trials', 'POST', { source });
      expect(trial).toMatchObject({
        result: { ok: true, event, effects: [{ kind: 'setSpriteOpacity', spriteId, percent }] },
      });
      expect(await mcp(path + '/behavior-trials', 'POST', { source })).toEqual(trial);
    }
    expect(await rest<Run>(run)).toMatchObject({ snapshotId, state });
    const replay = await mcp<Run>(controls, 'POST', { kind: 'replay' });
    expect(replay.state?.behaviors?.trace).toEqual(trace);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP wait for the next Score audio cue and trimmed end without scripts', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { sceneId, markerId } = fixture;
  const project = getStudioProject(graph)!;
  delete graph.diagram.settings.behaviors;
  delete project.behaviorInstances;
  const wave = mediaAsset(toneWav().buffer, { kind: 'audio', mime: 'audio/wav', durationMs: 1000 });
  project.mediaAssets = [wave];
  const castId = randomUUID();
  const targetId = randomUUID();
  const cuePoints = [
    { name: 'Before trim', timeMs: 0 },
    { name: 'Release', timeMs: 800 },
  ];
  project.cast.push({
    id: castId,
    name: 'Theme',
    content: { kind: 'media', assetId: wave.id, cuePoints },
  });
  project.audioClips = [
    {
      id: targetId,
      sceneId,
      castId,
      name: 'Excerpt',
      firstFrame: 0,
      endFrame: 28,
      offsetFrames: 1,
      volume: 0,
    },
  ];
  // Keep the frame after the first wait observable until the client requests the end.
  project.cues!.push({
    id: randomUUID(),
    sceneId,
    frame: 1,
    action: { kind: 'wait', signal: 'continue' },
  });
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioMediaWaits).toBe(true);
    const target = { target: 'audio', targetId };
    const wait = { kind: 'waitMedia', ...target };
    const next = { id: randomUUID(), sceneId, frame: 0, action: { ...wait, nextCue: true } };
    const end = { id: randomUUID(), sceneId, frame: 2, action: { ...wait, markerId } };
    const commands = path + '/commands';
    const invalid = { ...next, action: { ...next.action, cuePointMs: 800 } };
    await rest(
      commands + '/validate',
      'POST',
      {
        baseVersion: initial.baseVersion,
        actions: [{ type: 'cue.upsert', cue: invalid }],
      },
      422,
    );
    const batch = {
      baseVersion: initial.baseVersion,
      actions: [next, end].map((cue) => ({ type: 'cue.upsert', cue })),
    };
    await mcp(commands + '/validate', 'POST', batch);
    const { baseVersion } = await rest<AuthoringResult>(commands, 'POST', batch);
    expect((await mcp<StudioDocument>(path)).project!.cues).toEqual(
      expect.arrayContaining([next, end]),
    );
    const { id } = await mcp<Run>(
      path + '/runs',
      'POST',
      { baseVersion, durationSeconds: 30 },
      201,
    );
    const run = path + '/runs/' + id;
    const controls = run + '/controls';
    await rest(controls, 'POST', { kind: 'play' });
    await expect
      .poll(async () => (await mcp<Run>(run)).state?.score.mediaWait)
      .toEqual({
        cueId: next.id,
        arrivalOrdinal: 1,
        ...target,
        castId,
        fromTick: 0,
        untilTick: 2300,
        sourceTick: 100,
        targetTick: 2400,
        nextCue: true,
        cuePointMs: 800,
      });
    await expect
      .poll(async () => (await rest<Run>(run)).state?.score)
      .toMatchObject({
        position: { sceneId, frame: 1 },
        waits: [{ signal: 'continue' }],
        mediaOffsets: [{ ...target, extraTicks: 2300 }],
      });
    await mcp(controls, 'POST', { kind: 'signal', signal: 'continue' });
    await expect
      .poll(async () => (await rest<Run>(run)).state?.score.waits[0]?.signal)
      .toBe('detail');
    await rest(controls, 'POST', { kind: 'pause' });
    const { state } = await mcp<Run>(run);
    expect(state!.score).not.toHaveProperty('mediaWait');
    expect(state!.score).not.toHaveProperty('mediaOffsets');
    const ready = state!.trace.filter((row) => row.kind === 'mediaReady');
    expect(ready).toMatchObject([
      { ...target, castId, cueId: next.id, timeMs: 800, cuePointMs: 800, tick: 2300 },
      { ...target, castId, cueId: end.id, timeMs: 967 },
    ]);
    expect(ready[1]).not.toHaveProperty('cuePointMs');
    expect(state!.trace.find((row) => row.kind === 'arrival' && row.via === 'media')).toMatchObject(
      {
        cueId: end.id,
        markerId,
        position: { sceneId, frame: 30 },
        tick: ready[1].tick,
      },
    );
    const replay = await rest<Run>(controls, 'POST', { kind: 'replay' });
    expect(replay.state?.trace).toEqual(state!.trace);
    expect(replay.state?.score).toEqual(state!.score);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP inspect Score playback and replay captured tempo reads', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const project = getStudioProject(graph)!;
  fixture.definition.source = `on spriteActivated
  if event.frame == 0 then
    puppetTempo 12
    hold score
    step score forward
  else
    puppetTempo the frameTempo + 10
  end if
end`;
  project.behaviorInstances = [{ ...fixture.binding, parameters: {} }];
  project.tempoPoints = [{ id: randomUUID(), sceneId: fixture.sceneId, frame: 0, rate: 1.25 }];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    await approveScriptedStageSource(page, fixture);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const { capabilities, baseVersion } = await mcp<StudioDocument>(path);
    expect(capabilities.studioScoreTransport).toBe(true);
    const { id } = await rest<Run>(
      path + '/runs',
      'POST',
      { baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + id;
    const controls = run + '/controls';
    const trials = path + '/behavior-trials';
    const position = { sceneId: fixture.sceneId, frame: 1 };
    const activate = { kind: 'sprite-activate', spriteId: fixture.spriteId };
    await rest(controls, 'POST', { kind: 'play' });
    const first = await mcp<Run>(controls, 'POST', activate);
    await expect
      .poll(async () => (await rest<Run>(run)).state?.score)
      .toMatchObject({
        position,
        held: true,
        scriptTempoFps: 12,
      });
    const second = await rest<Run>(controls, 'POST', activate);
    await expect
      .poll(async () => (await mcp<Run>(run)).state?.score)
      .toMatchObject({
        position,
        held: true,
        scriptTempoFps: 22,
      });
    await mcp(controls, 'POST', { kind: 'pause' });
    const { state, snapshotId } = await rest<Run>(run);
    const { trace, behaviors, score } = state!;
    expect(trace.filter((row) => row.kind === 'tempo')).toMatchObject([
      { tick: first.acceptedActivationTick, fps: 12 },
      { tick: second.acceptedActivationTick, fps: 22 },
    ]);
    expect(trace.filter((row) => row.kind === 'arrival').at(-1)).toMatchObject({
      via: 'step-forward',
      position,
      tick: first.acceptedActivationTick,
    });
    const handled = (tick?: number) =>
      behaviors!.trace.findIndex(
        ({ event, outcome }) =>
          event.kind === 'spriteActivated' && event.tick === tick && outcome === 'handled',
      );
    const initial = handled(first.acceptedActivationTick);
    expect(initial).toBeGreaterThanOrEqual(0);
    expect(behaviors!.trace[initial]).not.toHaveProperty('frameTempo');
    const traceIndex = handled(second.acceptedActivationTick);
    expect(traceIndex).toBeGreaterThanOrEqual(0);
    const captured = { frameTempo: 12, authoredFrameTempo: 37.5 };
    expect(behaviors!.trace[traceIndex]).toMatchObject(captured);
    const source = { kind: 'captured', runId: id, snapshotId, traceIndex };
    const trial = await rest(trials, 'POST', { source });
    expect(trial).toMatchObject({
      result: { ok: true, ...captured, effects: [{ kind: 'puppetTempo', fps: 22, line: 7 }] },
    });
    expect(await mcp(trials, 'POST', { source })).toEqual(trial);
    const after = await rest<Run>(run);
    expect(after.snapshotId).toBe(snapshotId);
    expect(after.state).toEqual(state);
    const replay = await mcp<Run>(controls, 'POST', { kind: 'replay' });
    expect(replay.state?.trace).toEqual(trace);
    expect(replay.state?.score).toEqual(score);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP navigate from a captured pointer release without a Score wait or native button', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const project = getStudioProject(graph)!;
  const sceneId = randomUUID();
  project.scenes.push({ id: sceneId, name: 'Destination', frameCount: 1 });
  project.markers = [{ id: fixture.markerId, sceneId, name: 'Renamed destination', frame: 0 }];
  delete project.cues;
  project.behaviorInstances = [fixture.binding];
  fixture.definition.source = `parameter target as text
on spritePointer
  if event.phase == "up" and event.button == "primary" then
    go to marker target
  end if
end`;
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    await approveScriptedStageSource(page, fixture);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const { baseVersion } = await rest<StudioDocument>(path);
    const { id } = await mcp<Run>(
      path + '/runs',
      'POST',
      { baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + id;
    const controls = run + '/controls';
    await rest(controls, 'POST', { kind: 'play' });
    const up = {
      kind: 'stage-pointer',
      spriteId: fixture.spriteId,
      phase: 'up',
      pointerType: 'pen',
      button: 'primary',
      x: 60,
      y: 40,
      shift: false,
      ctrl: false,
      meta: false,
      alt: false,
    };
    await rest(controls, 'POST', { ...up, phase: 'upOutside' });
    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const jump = await mcp<Run>(controls, 'POST', up, 200, operationId);
    expect((await rest<Run>(controls, 'POST', up, 200, operationId)).acceptedActivationTick).toBe(
      jump.acceptedActivationTick,
    );
    await expect
      .poll(async () => (await rest<Run>(run)).state?.score.position)
      .toEqual({ sceneId, frame: 0 });
    await mcp(controls, 'POST', { kind: 'pause' });
    const paused = await rest<Run>(run);
    const { trace, behaviors } = paused.state!;
    expect(trace.filter((row) => row.kind === 'arrival' && row.via === 'goto')).toMatchObject([
      { tick: jump.acceptedActivationTick, markerId: fixture.markerId },
    ]);
    const traceIndex = behaviors!.trace.findIndex(
      (row) =>
        row.event.kind === 'spritePointer' && row.event.phase === 'up' && row.outcome === 'handled',
    );
    const source = { kind: 'captured', runId: id, snapshotId: paused.snapshotId, traceIndex };
    expect(await mcp(path + '/behavior-trials', 'POST', { source })).toMatchObject({
      result: { ok: true, effects: [{ kind: 'gotoScoreMarker', markerId: fixture.markerId }] },
    });
    const replay = await rest<Run>(controls, 'POST', { kind: 'replay' });
    expect(replay.state?.trace).toEqual(trace);
    expect(replay.state?.score.position).toEqual({ sceneId, frame: 0 });
    await mcp(controls, 'POST', { kind: 'reset' });
    expect((await rest<Run>(run)).state?.score.position).toEqual({
      sceneId: fixture.sceneId,
      frame: 0,
    });
  } finally {
    await request.dispose();
  }
});

test('Studio, REST and MCP reproduce Stage pointer coordinates, releases and trials', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { spriteId } = fixture;
  const project = getStudioProject(graph)!;
  const castId = project.sprites.find(({ id }) => id === spriteId)!.castId;
  fixture.definition.source = `property count as number = 0
on spritePointer
  if event.phase == "enter" then
    set opacity of sprite to 88
  end if
  if event.phase == "within" then
    set opacity of sprite to 87
  end if
  if event.phase == "down" then
    set count to count + 1
    set opacity of sprite to 60
  end if
  if event.phase == "drag" then
    set opacity of sprite to 30
  end if
  if event.phase == "upOutside" then
    set opacity of sprite to 99
  end if
  if event.phase == "up" and (event.ctrl or event.meta) and not event.alt then
    set opacity of sprite to event.y
    pass
  end if
end`;
  project.behaviorInstances = [{ ...fixture.binding, parameters: {} }];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    await bridgeAccess(page, request, 'write', bridge);
    await approveScriptedStageSource(page, fixture);
    const original = await mcp<StudioDocument>(path);
    expect(original.capabilities.studioPointerEvents).toBe(true);
    expect(original.capabilities.studioBooleanExpressions).toBe(true);
    const started = await rest<Run>(
      path + '/runs',
      'POST',
      { baseVersion: original.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    const input = {
      kind: 'stage-pointer',
      spriteId,
      phase: 'up',
      pointerType: 'pen',
      button: 'secondary',
      x: -8,
      y: 41,
      shift: false,
      ctrl: true,
      alt: false,
      meta: false,
    };
    await mcp(controls, 'POST', input, 409);
    await rest(controls, 'POST', { kind: 'play' });
    const sprite = page.locator(`.studio-stage-viewport [data-sprite-id="${spriteId}"]`);
    await expect(sprite).toHaveAttribute('data-stage-pointer-sprite', 'true');
    const box = (await sprite.boundingBox())!;
    // A scaled Stage can span several Stage pixels per integer client pixel.
    const clientX = Math.round(box.x + box.width / 2);
    const clientY = Math.round(box.y + box.height / 2);
    const { transform } = project.sprites.find(({ id }) => id === spriteId)!;
    await page.mouse.move(clientX, clientY);
    await expect(sprite).toHaveCSS('opacity', '0.88');
    await expect(sprite).toHaveCSS('opacity', '0.87');
    await page.mouse.down();
    await expect(sprite).toHaveCSS('opacity', '0.6');
    await page.mouse.move(Math.round(box.x + box.width * 1.75), clientY);
    await expect(sprite).toHaveCSS('opacity', '0.3');
    await page.mouse.up();
    await expect(sprite).toHaveCSS('opacity', '0.99');
    for (const invalid of [
      { spriteId: '' },
      { spriteId: fixture.decorativeId },
      { phase: 'hold' },
      { x: 0.5 },
      { y: -1000001 },
      { input: 'keyboard' },
      { charIndex: 1 },
      { charIndex: 1, wordIndex: 1, lineIndex: 1 },
      { alt: 1 },
    ]) {
      await rest(controls, 'POST', { ...input, ...invalid }, 422);
    }
    const { operationId } = await mcp<{ operationId: string }>('/operations', 'POST', {}, 201);
    const accepted = await mcp<Run>(controls, 'POST', input, 200, operationId);
    expect(accepted.acceptedActivationTick).toBeGreaterThan(0);
    await expect(sprite).toHaveCSS('opacity', '0.41');
    expect((await mcp<Run>(controls, 'POST', input, 200, operationId)).acceptedActivationTick).toBe(
      accepted.acceptedActivationTick,
    );
    await rest(controls, 'POST', { kind: 'pause' });
    const paused = await rest<Run>(run);
    const state = paused.state!;
    expect(state.behaviors?.pointerTargets).toEqual([spriteId]);
    expect(state.behaviors?.pointerPhases).not.toContain('move');
    expect(state.score.position).toEqual({ sceneId: fixture.sceneId, frame: 0 });
    const intents = state.inputs.map(({ intent }) => intent);
    const phases = intents.map((intent) => intent.kind === 'stage-pointer' && intent.phase);
    expect(phases).toEqual(
      expect.arrayContaining(['enter', 'within', 'down', 'drag', 'upOutside', 'up']),
    );
    expect(phases.filter((phase) => phase === 'up')).toHaveLength(1);
    expect(intents[phases.indexOf('down')]).toMatchObject({
      pointerType: 'mouse',
      button: 'primary',
      x: Math.round(transform.xPx + ((clientX - box.x) * transform.widthPx) / box.width),
      y: Math.round(transform.yPx + ((clientY - box.y) * transform.heightPx) / box.height),
      spriteId,
    });
    expect(state.inputs.at(-1)).toMatchObject({
      tick: accepted.acceptedActivationTick,
      intent: input,
    });
    const trace = state.behaviors!.trace;
    const index = trace.findIndex(
      ({ event, outcome }) =>
        event.kind === 'spritePointer' && event.phase === 'up' && outcome === 'handled',
    );
    expect(trace[index]).toMatchObject({
      propagation: 'pass',
      event: {
        ...input,
        kind: 'spritePointer',
        castId,
        tick: accepted.acceptedActivationTick,
        charIndex: 0,
        wordIndex: 0,
        lineIndex: 0,
      },
    });
    const source = {
      kind: 'captured',
      runId: started.id,
      snapshotId: paused.snapshotId,
      traceIndex: index,
    };
    const trial = await mcp(path + '/behavior-trials', 'POST', { source });
    expect(trial).toMatchObject({
      result: {
        ok: true,
        event: trace[index].event,
        effects: [{ kind: 'setSpriteOpacity', spriteId, percent: 41 }],
        propagation: 'pass',
      },
    });
    expect(
      await rest(path + '/behavior-trials', 'POST', {
        source,
        event: { ...trace[index].event, ctrl: false, meta: true, y: 54 },
      }),
    ).toMatchObject({ result: { ok: true, effects: [{ kind: 'setSpriteOpacity', percent: 54 }] } });
    expect(
      await mcp(path + '/behavior-trials', 'POST', {
        source,
        event: { ...trace[index].event, alt: true },
      }),
    ).toMatchObject({ result: { ok: true, effects: [] } });
    await page.getByRole('button', { name: 'Window', exact: true }).click();
    await page.getByRole('button', { name: 'Open Behavior diagnostics', exact: true }).click();
    const panel = page.getByRole('region', { name: 'Behavior diagnostics panel', exact: true });
    await panel.getByRole('combobox', { name: 'Pointer phase' }).selectOption('up');
    await panel
      .locator('[data-pointer-phase="up"][data-outcome="handled"]')
      .getByRole('button', { name: 'Use event in trial' })
      .click();
    await expect(panel.getByLabel('Stage X (px)', { exact: true })).toHaveValue('-8');
    await panel.getByLabel('Stage Y (px)', { exact: true }).fill('52');
    await panel.getByRole('button', { name: 'Run isolated trial', exact: true }).click();
    await expect(panel.getByRole('region', { name: 'Trial result', exact: true })).toContainText(
      '52',
    );
    await expect(sprite).toHaveCSS('opacity', '0.41');
    const replay = await rest<Run>(controls, 'POST', { kind: 'replay' });
    expect(replay.lastReplay).toMatchObject({ tick: state.tick, inputCount: state.inputs.length });
    expect(replay.state?.behaviors).toEqual(state.behaviors);
    await rest(controls, 'POST', { kind: 'reset' });
    expect((await mcp<Run>(run)).state?.inputs).toEqual([]);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP keep pointer hits, click origins and input clocks distinct during Score Hold', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { spriteId, decorativeId } = fixture;
  const project = getStudioProject(graph)!;
  const cast = (id: string) => project.sprites.find(({ id: key }) => id === key)!.castId;
  fixture.definition.source = `property hit as text = ""
property clickAge as number = 0
property rollAge as number = 0
property keyAge as number = 0
property eventAge as number = 0
on spritePointer
  if event.phase == "drag" and mouseDown() and mouseInside() and mouseSprite() != event.spriteId then
    set opacity of sprite to 47
  end if
  if event.phase == "upOutside" then
    set hit to mouseSprite()
    set clickAge to lastClickTicks()
    set rollAge to lastRollTicks()
    set keyAge to lastKeyTicks()
    set eventAge to lastEventTicks()
    if mouseUp() and clickOn() == event.spriteId and mouseInside() then
      set opacity of sprite to 79
    end if
  end if
end`;
  project.behaviorInstances = [{ ...fixture.binding, parameters: {} }];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    await bridgeAccess(page, request, 'write', bridge);
    await approveScriptedStageSource(page, fixture);
    const original = await mcp<StudioDocument>(path);
    expect(original.capabilities.studioInputState).toBe(true);
    const started = await rest<Run>(
      path + '/runs',
      'POST',
      { baseVersion: original.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    const current = async () => (await rest<Run>(run)).state?.behaviors;
    await mcp(controls, 'POST', { kind: 'hold' });
    await rest(controls, 'POST', { kind: 'play' });
    await expect.poll(current).toMatchObject({
      observePointer: true,
      observeKeyActivity: true,
      inputState: { button: 'none', clickTick: 0, keyTick: 0 },
    });
    const down = {
      kind: 'stage-pointer',
      spriteId,
      phase: 'down',
      pointerType: 'pen',
      button: 'primary',
      x: 61,
      y: 45,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
    };
    for (const invalid of [
      { hitSpriteId: spriteId },
      { inside: true },
      { inside: false, hitSpriteId: spriteId },
      { inside: true, hitSpriteId: randomUUID() },
    ]) {
      await rest(controls, 'POST', { ...down, ...invalid }, 422);
    }
    const press = await mcp<Run>(controls, 'POST', {
      ...down,
      inside: true,
      hitSpriteId: spriteId,
    });
    const clickTick = press.acceptedActivationTick!;
    expect(clickTick).toBeGreaterThan(0);
    await expect.poll(current).toMatchObject({
      inputState: {
        button: 'primary',
        clickX: 61,
        clickY: 45,
        clickTick,
        clickSpriteId: spriteId,
        clickCastId: cast(spriteId),
      },
    });
    const drag = { ...down, phase: 'drag', y: 119, hitSpriteId: decorativeId, inside: true };
    const moved = await rest<Run>(controls, 'POST', drag);
    const rollTick = moved.acceptedActivationTick!;
    await expect.poll(current).toMatchObject({
      inputState: {
        button: 'primary',
        spriteId: decorativeId,
        castId: cast(decorativeId),
        clickSpriteId: spriteId,
        rollTick,
      },
      spriteOpacity: [{ spriteId, percent: 47 }],
    });
    const keyboard = { kind: 'stage-activity', input: 'keyboard' };
    const key = await mcp<Run>(controls, 'POST', keyboard);
    const keyTick = key.acceptedActivationTick!;
    await expect.poll(current).toMatchObject({ inputState: { keyTick } });
    const release = { ...drag, phase: 'upOutside' };
    const up = await mcp<Run>(controls, 'POST', release);
    const tick = up.acceptedActivationTick!;
    await expect.poll(current).toMatchObject({
      inputState: { button: 'none', spriteId: decorativeId },
      spriteOpacity: [{ spriteId, percent: 79 }],
    });
    await rest(controls, 'POST', { kind: 'pause' });
    const paused = await mcp<Run>(run);
    const state = paused.state!;
    const view = state.behaviors!;
    expect(state.score.held).toBe(true);
    expect(view.keyboard).toBeUndefined();
    expect(state.inputs.slice(-3).map(({ tick, intent }) => ({ tick, intent }))).toEqual([
      { tick: rollTick, intent: drag },
      { tick: keyTick, intent: keyboard },
      { tick, intent: release },
    ]);
    const index = view.trace.findIndex(
      ({ event, outcome }) =>
        event.kind === 'spritePointer' && event.phase === 'upOutside' && outcome === 'handled',
    );
    const observed = {
      x: 61,
      y: 119,
      inside: true,
      button: 'none',
      spriteId: decorativeId,
      castId: cast(decorativeId),
      clickX: 61,
      clickY: 45,
      clickSpriteId: spriteId,
      clickCastId: cast(spriteId),
      clickTick,
      rollTick,
      keyTick,
    };
    expect(view.inputState).toEqual(observed);
    expect(view.trace[index]).toMatchObject({
      event: { spriteId, castId: cast(spriteId), tick },
      inputState: observed,
    });
    expect(view.trace[index].event).not.toHaveProperty('hitSpriteId');
    const source = {
      kind: 'captured',
      runId: started.id,
      snapshotId: paused.snapshotId,
      traceIndex: index,
    };
    const trials = path + '/behavior-trials';
    expect(await mcp(trials, 'POST', { source })).toMatchObject({
      result: {
        ok: true,
        inputState: observed,
        properties: {
          hit: decorativeId,
          clickAge: tick - clickTick,
          rollAge: tick - rollTick,
          keyAge: tick - keyTick,
          eventAge: tick - keyTick,
        },
        effects: [{ kind: 'setSpriteOpacity', spriteId, percent: 79 }],
      },
    });
    const outside = { ...observed, inside: false, spriteId: '', castId: '' };
    expect(await rest(trials, 'POST', { source, inputState: outside })).toMatchObject({
      result: { ok: true, inputState: outside, properties: { hit: '' }, effects: [] },
    });
    expect(
      await rest(trials, 'POST', { source, inputState: { ...observed, keyTick: tick + 1 } }),
    ).toMatchObject({ result: { ok: false, stage: 'parameters', path: 'inputState' } });
    const replay = await rest<Run>(controls, 'POST', { kind: 'replay' });
    expect(replay.state?.behaviors).toEqual(view);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP switch Cast frames on one Score sprite and export the active image', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { sceneId } = fixture;
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const edits = path + '/commands';
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioCastFrames).toBe(true);
    const image = (name: string, width: number, height: number, color: string) => ({
      type: 'cast.image.import',
      castId: randomUUID(),
      name,
      data: Buffer.from(encodeBitmapPng(createBitmap(width, height, color))).toString('base64'),
    });
    const blue = image('Blue', 3, 2, '#2244bb');
    const amber = image('Amber', 2, 8, '#ffaa11');
    const text = { id: randomUUID(), name: 'Title', content: { kind: 'text', text: 'Intro' } };
    const channelId = randomUUID();
    const spriteId = randomUUID();
    const span = { id: randomUUID(), spriteId, channelId, firstFrame: 2, endFrame: 12 };
    const castFrames = [
      { frame: 2, castId: amber.castId, widthScale: 0.5, heightScale: 1.5 },
      { frame: 8, castId: blue.castId },
    ];
    const position = { xPx: 160, yPx: 95, widthPx: 60, heightPx: 40 };
    const created = await mcp<AuthoringResult>(edits, 'POST', {
      baseVersion: initial.baseVersion,
      actions: [
        blue,
        amber,
        { type: 'cast.upsert', member: text },
        { type: 'channel.upsert', channel: { id: channelId, sceneId, name: 'Stills' } },
        { type: 'sprite.place', spriteId, castId: blue.castId, position, matte: true },
        { type: 'span.upsert', span: { ...span, castFrames } },
      ],
    });
    const moved = { ...span, firstFrame: 3, endFrame: 13 };
    const write = (baseVersion: number, changes: object) => ({
      baseVersion,
      actions: [{ type: 'span.upsert', span: { ...moved, ...changes } }],
    });
    await rest<AuthoringResult>(edits, 'POST', write(created.baseVersion, {}));
    const saved = await mcp<StudioDocument>(path);
    expect(saved.capabilities.studioCastFrames).toBe(true);
    expect(saved.project!.spans.find(({ id }) => id === span.id)).toEqual({ ...moved, castFrames });
    expect(saved.project!.sprites.find(({ id }) => id === spriteId)).toMatchObject({
      castId: blue.castId,
      transform: position,
    });
    for (const changes of [
      { endFrame: 8 },
      { castFrames: [castFrames[0], { ...castFrames[1], frame: 2 }] },
      { castFrames: [{ frame: 0, castId: randomUUID() }] },
      { castFrames: [{ frame: 0, castId: text.id }] },
      { castFrames: [{ frame: 0, castId: amber.castId, heightScale: 0 }] },
    ]) {
      const batch = write(saved.baseVersion, changes);
      const problem = await rest(edits + '/validate', 'POST', batch, 422);
      expect(await mcp(edits, 'POST', batch, 422)).toEqual(problem);
    }
    const remove = { type: 'cast.remove', castId: amber.castId };
    await rest(edits, 'POST', { baseVersion: saved.baseVersion, actions: [remove] }, 422);
    const oversized = write(saved.baseVersion, {
      endFrame: 260,
      castFrames: Array.from({ length: 257 }, (_, frame) => ({ frame, castId: amber.castId })),
    });
    expect(await mcp(edits + '/validate', 'POST', oversized, 413)).toMatchObject({
      code: 'STUDIO_LIMIT',
      issues: [{ path: 'actions.0.span.castFrames' }],
    });
    expect(await rest(path)).toEqual(saved);

    const preview = page.getByRole('form', { name: 'Preview Score position', exact: true });
    const art = page.locator(`.studio-stage-viewport [data-sprite-id="${spriteId}"] img`);
    const frameSource = async (frame: number) => {
      await preview.getByLabel('Preview frame').fill(String(frame));
      await preview.getByRole('button', { name: 'Preview', exact: true }).click();
    };
    const exports = path + '/frame-exports';
    for (const [frame, active, animationsEnabled] of [
      [3, blue, true],
      [5, amber, true],
      [10, amber, false],
      [11, blue, true],
    ] as const) {
      await frameSource(frame);
      const src = 'data:image/png;base64,' + active.data;
      await expect(art).toHaveAttribute('src', src);
      const source = {
        kind: 'saved',
        baseVersion: saved.baseVersion,
        position: { sceneId, frame },
      };
      const { jobId } = await rest<StageFrameExportJobStatus>(
        exports,
        'POST',
        { format: 'svg', source, animationsEnabled },
        201,
      );
      const job = exports + '/' + jobId;
      await expect
        .poll(async () => (await mcp<StageFrameExportJobStatus>(job)).state)
        .toBe('succeeded');
      const result = await mcp<Awaited<ReturnType<typeof stageFrameExportJobs.result>>>(
        job + '/result',
      );
      expect(result.complete).toBe(true);
      const svg = Buffer.from(result.data, 'base64').toString('utf8');
      expect(svg).toContain(src);
      expect(svg).toContain(
        active === amber ? '<svg width="30" height="60"' : '<svg width="60" height="40"',
      );
      expect(svg).not.toContain(active === blue ? amber.data : blue.data);
    }
    await frameSource(moved.endFrame);
    await expect(art).toHaveCount(0);
    const shortened = { endFrame: 8, castFrames: [{ frame: 4, castId: amber.castId }] };
    const batch = write(saved.baseVersion, shortened);
    expect(await mcp(edits + '/validate', 'POST', batch)).toEqual(
      await rest(edits + '/validate', 'POST', batch),
    );
    const updated = await rest<AuthoringResult>(edits, 'POST', batch);
    expect(
      (await mcp<StudioDocument>(path)).project!.spans.find(({ id }) => id === span.id),
    ).toEqual({ ...moved, ...shortened });
    const jpeg = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 4;
      return canvas.toDataURL('image/jpeg').split(',')[1];
    });
    const replaced = await mcp<AuthoringResult>(edits, 'POST', {
      baseVersion: updated.baseVersion,
      actions: [{ type: 'cast.image.replace', castId: amber.castId, data: jpeg }],
    });
    const changed = (await rest<StudioDocument>(path)).project!;
    expect(changed.sprites.find(({ id }) => id === spriteId)).not.toHaveProperty('matte');
    expect(changed.spans.find(({ id }) => id === span.id)?.castFrames).toEqual(
      shortened.castFrames,
    );
    await rest(
      edits,
      'POST',
      {
        baseVersion: replaced.baseVersion,
        actions: [{ type: 'sprite.update', spriteId, changes: { matte: true } }],
      },
      422,
    );
    const clear = write(replaced.baseVersion, { endFrame: 4, castFrames: [] });
    await mcp(edits, 'POST', { ...clear, actions: [...clear.actions, remove] });
    const final = (await rest<StudioDocument>(path)).project!;
    expect(final.spans.find(({ id }) => id === span.id)).toMatchObject({
      endFrame: 4,
      castFrames: [],
    });
    expect(final.cast.map(({ id }) => id)).not.toContain(amber.castId);
    expect(final.sprites.find(({ id }) => id === spriteId)?.castId).toBe(blue.castId);
  } finally {
    await request.dispose();
  }
});

async function sampleSavedFrame(
  page: Page,
  request: APIRequestContext,
  path: string,
  sceneId: string,
  baseVersion: number,
  points: [number, number][],
) {
  const mcp = client(request, 'mcp');
  const rest = client(request, 'rest');
  const exports = path + '/frame-exports';
  const { jobId } = await mcp<StageFrameExportJobStatus>(
    exports,
    'POST',
    { format: 'png', source: { kind: 'saved', baseVersion, position: { sceneId, frame: 0 } } },
    201,
  );
  const job = exports + '/' + jobId;
  await expect
    .poll(async () => (await rest<StageFrameExportJobStatus>(job)).state)
    .toBe('succeeded');
  const { data } = await rest<Awaited<ReturnType<typeof stageFrameExportJobs.result>>>(
    job + '/result',
  );
  return page.evaluate(
    async ({ data, points }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return points.map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]);
    },
    { data, points },
  );
}

test('REST and MCP validate ordered bitmap conversion from Cast or bytes and roll back invalid edits', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
    ignoreHTTPSErrors: bridge.protocol === 'https:',
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${fixture.envelope.graph.diagram.id}/studio`;
    const commands = path + '/commands';
    const initial = await rest<StudioDocument>(path);
    const type = 'cast.image.convert';
    expect(initial.capabilities.studioBitmapConversion).toBe(true);
    expect(initial.capabilities.authoringActions).toContain(type);
    const sourceCastId = randomUUID();
    const paletteId = randomUUID();
    const colors = ['#0000ff', '#ff0000', '#00ff00'];
    const palette = (colors: string[]) => ({
      type: 'cast.upsert',
      member: { id: paletteId, name: 'Signals', content: { kind: 'palette', colors } },
    });
    // The white border should be trimmed before red and green map to movie slots 1 and 2.
    const picture = createBitmap(22, 3, '#ffffff');
    for (let x = 1; x <= 20; x++)
      picture.data.set(x <= 10 ? [241, 4, 0, 255] : [0, 255, 0, 255], 4 * (22 + x));
    const data = Buffer.from(encodeBitmapPng(picture)).toString('base64');
    const indexed = {
      type,
      castId: randomUUID(),
      name: 'Signals indexed',
      sourceCastId,
      depth: 2,
      dither: true,
      trimWhite: true,
    };
    const rgba = {
      type,
      castId: randomUUID(),
      name: 'Signals full color',
      data,
      depth: 'rgba',
      dither: false,
      trimWhite: true,
    };
    const place = (castId: string, yPx: number) => ({
      type: 'sprite.placeAtPlayhead',
      spriteId: randomUUID(),
      castId,
      position: { xPx: 130, yPx, widthPx: 120, heightPx: 30 },
      sceneId: fixture.sceneId,
      frame: 0,
      spanId: randomUUID(),
    });
    const batch = {
      baseVersion: initial.baseVersion,
      actions: [
        { type: 'cast.image.import', castId: sourceCastId, name: 'Original', data },
        palette(colors),
        { type: 'palette.set', castId: paletteId },
        indexed,
        rgba,
        place(indexed.castId, 85),
        place(rgba.castId, 125),
      ],
    };
    expect(await mcp(commands + '/validate', 'POST', batch)).toEqual({
      diagramId: initial.diagramId,
      baseVersion: initial.baseVersion,
      actionCount: batch.actions.length,
    });
    expect(await rest(path)).toEqual(initial);
    const saved = await rest<AuthoringResult>(commands, 'POST', batch);
    expect(saved.baseVersion).toBe(initial.baseVersion + 1);
    expect(saved.results.slice(3, 5)).toEqual(
      [indexed, rgba].map(({ castId }) => ({ type, id: castId, assetId: expect.any(String) })),
    );
    const document = await mcp<StudioDocument>(path);
    const { cast, assets } = document.project!;
    const content = (castId: string) => cast.find(({ id }) => id === castId)!.content;
    expect(content(sourceCastId)).toEqual({ kind: 'asset', assetId: saved.results[0].assetId });
    expect(content(indexed.castId)).toEqual({
      kind: 'asset',
      assetId: saved.results[3].assetId,
      paletteIndices: [1, 2],
    });
    expect(content(rgba.castId)).toEqual({ kind: 'asset', assetId: saved.results[4].assetId });
    expect(assets).toHaveLength(3);
    expect(assets.find(({ id }) => id === saved.results[0].assetId)).toMatchObject({
      widthPx: 22,
      heightPx: 3,
      sha256: createHash('sha256').update(data, 'base64').digest('hex'),
    });
    for (const { assetId } of saved.results.slice(3, 5))
      expect(assets.find(({ id }) => id === assetId)).toMatchObject({
        widthPx: 20,
        heightPx: 1,
        mime: 'image/png',
      });
    const pixels = (version: number) =>
      sampleSavedFrame(page, request, path, fixture.sceneId, version, [
        [160, 100],
        [220, 100],
        [160, 140],
        [220, 140],
      ]);
    const green = [0, 255, 0, 255],
      original = [241, 4, 0, 255];
    expect(await pixels(saved.baseVersion)).toEqual([[255, 0, 0, 255], green, original, green]);

    // The first conversion must leave no extra member or asset after a later action fails.
    for (const [invalid, issue] of [
      [{ ...rgba, dither: true }, 'actions.1.dither'],
      [{ ...rgba, sourceCastId }, 'actions.1'],
      [{ ...indexed, sourceCastId: paletteId }, 'actions.1.sourceCastId'],
    ] as const) {
      const bad = {
        baseVersion: saved.baseVersion,
        actions: [
          { ...indexed, castId: randomUUID(), trimWhite: false },
          { ...invalid, castId: randomUUID() },
        ],
      };
      const failure = await rest(commands + '/validate', 'POST', bad, 422);
      expect(failure).toMatchObject({ issues: [{ path: issue }] });
      expect(await mcp(commands, 'POST', bad, 422)).toEqual(failure);
      expect(await rest(path)).toEqual(document);
    }

    // Only the indexed copy follows a later movie palette edit.
    const changed = await mcp<AuthoringResult>(commands, 'POST', {
      baseVersion: saved.baseVersion,
      actions: [palette(['#0000ff', '#ff00ff', '#00ff00'])],
    });
    expect(await pixels(changed.baseVersion)).toEqual([[255, 0, 255, 255], green, original, green]);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP remap indexed PNG slots and reject invalid palette edits atomically', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { sceneId } = fixture;
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${fixture.envelope.graph.diagram.id}/studio`;
    const commands = path + '/commands';
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioIndexedPng).toBe(true);
    expect(initial.capabilities.authoringActions).toContain('cast.image.palette');
    const castId = randomUUID();
    const paletteId = randomUUID();
    // The first two bands share RGB values but occupy separate source slots.
    const png = indexedBytes(30, 1, new Uint8Array(30).fill(1, 10, 20).fill(2, 20), [
      '#ff0000',
      '#ff0000',
      '#00ff00',
    ]);
    const palette = (choice: object) => ({ type: 'cast.image.palette', castId, choice });
    const member = (document: StudioDocument, id: string) =>
      document.project!.cast.find((item) => item.id === id)!.content;
    const samples = (version: number) =>
      sampleSavedFrame(page, request, path, sceneId, version, [
        [150, 115],
        [190, 115],
        [230, 115],
      ]);
    const red = [255, 0, 0, 255];
    const green = [0, 255, 0, 255];
    await rest(commands, 'POST', {
      baseVersion: initial.baseVersion,
      actions: [
        {
          type: 'cast.image.import',
          castId,
          name: 'Bands',
          data: Buffer.from(png).toString('base64'),
        },
        palette({ mode: 'import', paletteId, name: 'Signal', useAsMovie: true }),
        {
          type: 'sprite.placeAtPlayhead',
          spriteId: randomUUID(),
          castId,
          position: { xPx: 130, yPx: 100, widthPx: 120, heightPx: 30 },
          sceneId,
          frame: 0,
          spanId: randomUUID(),
        },
      ],
    });
    const imported = await mcp<StudioDocument>(path);
    expect(imported.project!.paletteCastId).toBe(paletteId);
    expect(member(imported, paletteId)).toEqual({
      kind: 'palette',
      colors: ['#ff0000', '#00ff00'],
    });
    expect(member(imported, castId)).toMatchObject({ paletteIndices: [0, 0, 1] });
    const indexed = await mcp<AuthoringResult>(commands, 'POST', {
      baseVersion: imported.baseVersion,
      actions: [palette({ mode: 'index' })],
    });
    const saved = await rest<StudioDocument>(path);
    expect(member(saved, castId)).toMatchObject({ paletteIndices: [0, 1, 2] });
    // Slot 1 now follows green. Slot 2 has no movie color and keeps its original.
    expect(await samples(indexed.baseVersion)).toEqual([red, green, green]);
    const invalid = {
      baseVersion: indexed.baseVersion,
      actions: [palette({ mode: 'original' }), palette({ mode: 'unknown' })],
    };
    const failure = await rest(commands + '/validate', 'POST', invalid, 422);
    expect(failure).toMatchObject({ issues: [{ path: 'actions.1.choice.mode' }] });
    expect(await mcp(commands, 'POST', invalid, 422)).toEqual(failure);
    expect(await rest(path)).toEqual(saved);
    const restored = await rest<AuthoringResult>(commands, 'POST', {
      baseVersion: indexed.baseVersion,
      actions: [palette({ mode: 'original' })],
    });
    const original = await mcp<StudioDocument>(path);
    expect(member(original, castId)).not.toHaveProperty('paletteIndices');
    expect(original.project!.assets).toEqual(imported.project!.assets);
    expect(await samples(restored.baseVersion)).toEqual([red, red, green]);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP apply sprite ink to exported pixels and clear it atomically', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { sceneId } = fixture;
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${fixture.envelope.graph.diagram.id}/studio`;
    const commands = path + '/commands';
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioSpriteInk).toBe(true);
    expect(initial.capabilities.studioSpriteBackdropInk).toBe(true);
    expect(initial.capabilities.studioSpriteColorInk).toBe(true);
    const image = (name: string, bitmap: ReturnType<typeof createBitmap>) => ({
      type: 'cast.image.import',
      castId: randomUUID(),
      name,
      data: Buffer.from(encodeBitmapPng(bitmap)).toString('base64'),
    });
    const art = image('Swatch', createBitmap(30, 10, '#224466'));
    const stencil = createBitmap(3, 1, '#000000');
    stencil.data.set([128, 128, 128, 255, 255, 255, 255, 255], 4);
    const mask = image('Shading', stencil);
    const red = image('Red filter', createBitmap(1, 1, '#ff0000'));
    const spriteId = randomUUID();
    const ink = { kind: 'mask', castId: mask.castId };
    const update = (changes: object) => ({ type: 'sprite.update', spriteId, changes });
    const saved = await rest<AuthoringResult>(commands, 'POST', {
      baseVersion: initial.baseVersion,
      actions: [
        art,
        mask,
        red,
        {
          type: 'sprite.placeAtPlayhead',
          spriteId,
          castId: art.castId,
          position: { xPx: 130, yPx: 100, widthPx: 120, heightPx: 30 },
          sceneId,
          frame: 0,
          spanId: randomUUID(),
          ink,
        },
      ],
    });
    const read = await mcp<StudioDocument>(path);
    expect(read.capabilities.studioSpriteInk).toBe(true);
    expect(read.capabilities.studioSpriteBackdropInk).toBe(true);
    expect(read.capabilities.studioSpriteColorInk).toBe(true);
    const sprite = (document: StudioDocument) =>
      document.project!.sprites.find((s) => s.id === spriteId)!;
    expect(sprite(read).ink).toEqual(ink);
    const samples = (version: number) =>
      sampleSavedFrame(page, request, path, sceneId, version, [
        [150, 115],
        [190, 115],
        [230, 115],
      ]);
    const blue = [34, 68, 102, 255];
    const white = [255, 255, 255, 255];
    const [revealed, partial, hidden] = await samples(saved.baseVersion);
    expect(revealed).toEqual(blue);
    // Browser compositors can round premultiplied components differently.
    const expectHalfBlue = (pixel: number[]) => {
      for (const [i, value] of [145, 162, 179, 255].entries())
        expect(Math.abs(pixel[i] - value)).toBeLessThanOrEqual(1);
    };
    expectHalfBlue(partial);
    expect(hidden).toEqual(white);
    const invalid = {
      baseVersion: saved.baseVersion,
      actions: [update({ opacity: 0.1 }), update({ ink, matte: true })],
    };
    const failure = await mcp(commands + '/validate', 'POST', invalid, 422);
    expect(failure).toMatchObject({ issues: [{ path: 'actions.1.changes.ink' }] });
    expect(await rest(commands, 'POST', invalid, 422)).toEqual(failure);
    expect(await rest<StudioDocument>(path)).toEqual(read);
    const colored = await rest<AuthoringResult>(commands, 'POST', {
      baseVersion: saved.baseVersion,
      actions: [update({ ink: { kind: 'mask', castId: red.castId, colorMode: 'rgb' } })],
    });
    for (const pixel of await samples(colored.baseVersion))
      for (const [i, n] of [81, 54, 54, 255].entries())
        expect(Math.abs(pixel[i] - n)).toBeLessThanOrEqual(1);
    let version = colored.baseVersion;
    const inverted = [221, 187, 153, 255];
    for (const [effect, expected] of [
      [{ kind: 'darken', foreground: '#ffffff', background: '#000000' }, inverted],
      [{ kind: 'lighten', foreground: '#001022', background: '#ffffff' }, [34, 84, 136, 255]],
      [{ kind: 'backgroundTransparent', color: '#224466' }, white],
      [{ kind: 'notCopy' }, inverted],
      [{ kind: 'addPin' }, white],
      [{ kind: 'add' }, [33, 67, 101, 255]],
      [{ kind: 'subtractPin' }, inverted],
      [{ kind: 'notReverse' }, inverted],
      [null, blue],
    ] as const) {
      const result = await mcp<AuthoringResult>(commands, 'POST', {
        baseVersion: version,
        actions: [update({ ink: effect })],
      });
      version = result.baseVersion;
      expect(await samples(version)).toEqual([expected, expected, expected]);
    }
    const reset = await rest<StudioDocument>(path);
    expect(sprite(reset)).not.toHaveProperty('ink');
    expect(reset.project!.cast).toEqual(read.project!.cast);
    const blended = await rest<AuthoringResult>(commands, 'POST', {
      baseVersion: reset.baseVersion,
      actions: [update({ ink: { kind: 'blend' }, opacity: 127 / 255 })],
    });
    for (const pixel of await samples(blended.baseVersion)) expectHalfBlue(pixel);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP set and clear all four perspective corners atomically', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { sceneId, spriteId } = fixture;
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${fixture.envelope.graph.diagram.id}/studio`;
    const commands = path + '/commands';
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioSpriteQuad).toBe(true);
    const pose = (document: StudioDocument) =>
      document.project!.sprites.find((s) => s.id === spriteId)!.transform;
    const update = (transform: object) => ({
      type: 'sprite.update',
      spriteId,
      changes: { transform },
    });
    const quad = [
      { x: 0.25, y: 0.25 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ];
    const invalid = {
      baseVersion: initial.baseVersion,
      actions: [update({ flipV: true }), update({ quad: [quad[0], quad[2], quad[1], quad[3]] })],
    };
    const failure = await mcp(commands + '/validate', 'POST', invalid, 422);
    expect(failure).toMatchObject({ issues: [{ path: 'actions.1.changes.transform.quad' }] });
    expect(await rest(commands, 'POST', invalid, 422)).toEqual(failure);
    expect(await rest<StudioDocument>(path)).toEqual(initial);
    await rest(commands, 'POST', { baseVersion: initial.baseVersion, actions: [update({ quad })] });
    const warped = await mcp<StudioDocument>(path);
    expect(warped.capabilities.studioSpriteQuad).toBe(true);
    expect(pose(warped)).toEqual({ ...pose(initial), quad });
    expect(warped.project!.cast).toEqual(initial.project!.cast);
    // At frame 0, (15, 20) moves to (38, 32.5). The other three corners stay put.
    const samples = (version: number) =>
      sampleSavedFrame(page, request, path, sceneId, version, [
        [26, 30],
        [95, 30],
        [95, 60],
        [26, 60],
      ]);
    const blue = [34, 68, 153, 255];
    expect(await samples(warped.baseVersion)).toEqual([[255, 255, 255, 255], blue, blue, blue]);
    await mcp(commands, 'POST', {
      baseVersion: warped.baseVersion,
      actions: [update({ quad: null })],
    });
    const reset = await rest<StudioDocument>(path);
    expect(pose(reset)).toEqual(pose(initial));
    expect(await samples(reset.baseVersion)).toEqual([blue, blue, blue, blue]);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP preserve sprite flips across skew edits and export the projected image', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { sceneId } = fixture;
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const commands = path + '/commands';
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioSpriteTransforms).toBe(true);
    const castId = randomUUID();
    const spriteId = randomUUID();
    const update = (transform: object) => ({
      type: 'sprite.update',
      spriteId,
      changes: { transform },
    });
    const position = { xPx: 170, yPx: 90, widthPx: 80, heightPx: 40 };
    const saved = await rest<AuthoringResult>(commands, 'POST', {
      baseVersion: initial.baseVersion,
      actions: [
        {
          type: 'cast.upsert',
          member: {
            id: castId,
            name: 'Corner',
            content: {
              kind: 'vector',
              intrinsicSize: { widthPx: 80, heightPx: 40 },
              paths: [
                {
                  closed: true,
                  vertices: [
                    { x: 0, y: 0 },
                    { x: 80, y: 0 },
                    { x: 0, y: 40 },
                  ],
                },
              ],
              fill: { kind: 'solid', color: '#ae3c55' },
              stroke: '#ae3c55',
              strokeWidthPx: 0,
            },
          },
        },
        {
          type: 'sprite.placeAtPlayhead',
          spriteId,
          castId,
          sceneId,
          frame: 0,
          spanId: randomUUID(),
          position,
        },
        update({ flipH: true, skewDeg: 30 }),
      ],
    });
    const read = await mcp<StudioDocument>(path);
    expect(read.capabilities.studioSpriteTransforms).toBe(true);
    const invalid = {
      baseVersion: saved.baseVersion,
      actions: [update({ flipV: true }), update({ skewDeg: 21_474_836.48 })],
    };
    const failure = await rest(commands + '/validate', 'POST', invalid, 422);
    expect(failure).toMatchObject({ issues: [{ path: 'actions.1.changes.transform.skewDeg' }] });
    expect(await mcp(commands, 'POST', invalid, 422)).toEqual(failure);
    expect(await rest<StudioDocument>(path)).toEqual(read);

    const changed = await mcp<AuthoringResult>(commands, 'POST', {
      baseVersion: saved.baseVersion,
      actions: [update({ flipV: true })],
    });
    const result = await rest<StudioDocument>(path);
    expect(result.project!.sprites.find((s) => s.id === spriteId)?.transform).toEqual({
      ...position,
      rotationRad: 0,
      flipH: true,
      flipV: true,
      skewDeg: 30,
    });
    const artwork = page.locator(`.studio-stage-viewport [data-sprite-id="${spriteId}"]`);
    await expect(artwork).toBeVisible();
    const pixels = await sampleSavedFrame(page, request, path, sceneId, changed.baseVersion, [
      [235, 122],
      [185, 98],
      [246, 122],
    ]);
    // Both flips move the corner to bottom right. The tilt pulls that edge left.
    const white = [255, 255, 255, 255];
    expect(pixels).toEqual([[174, 60, 85, 255], white, white]);
    await rest(commands, 'POST', {
      baseVersion: changed.baseVersion,
      actions: [update({ skewDeg: 90 })],
    });
    await expect(artwork).toBeHidden();
    const edge = await mcp<StudioDocument>(path);
    expect(edge.project!.sprites.find((s) => s.id === spriteId)?.transform).toMatchObject({
      flipH: true,
      flipV: true,
      skewDeg: 90,
    });
  } finally {
    await request.dispose();
  }
});

test('REST and MCP honor Cast registration and per-sprite pivots through rotation', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { spriteId, sceneId } = fixture;
  const project = getStudioProject(graph)!;
  const size = { widthPx: 40, heightPx: 20 };
  const turn = { rotationRad: Math.PI / 2 };
  project.sprites.find((s) => s.id === spriteId)!.transform = {
    xPx: 20,
    yPx: 30,
    ...size,
    ...turn,
  };
  fixture.definition.name = 'Observe pivots';
  fixture.definition.source = `parameter photo as text
parameter copy as text
property shapeAnchor as point = point(0, 0)
property sharedAnchor as point = point(0, 0)
property localAnchor as point = point(0, 0)
on spriteActivated
  set shapeAnchor to spriteLoc(event.spriteId)
  set sharedAnchor to spriteLoc(photo)
  set localAnchor to spriteLoc(copy)
end`;
  project.behaviorInstances = [];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const edits = path + '/commands';
    const initial = await mcp<StudioDocument>(path);
    expect(initial.capabilities.studioSpriteRegistration).toBe(true);
    const [castId, photo, copy, spanId] = Array.from({ length: 4 }, () => randomUUID());
    const origin = { x: 0, y: 0 };
    const rightEdge = { x: 1, y: 0.5 };
    const image = await whiteboard(page, 'Sketch.png', '#284481');
    const imported = await rest<AuthoringResult>(edits, 'POST', {
      baseVersion: initial.baseVersion,
      actions: [
        {
          type: 'cast.image.import',
          castId,
          name: 'Sketch',
          data: image.buffer.toString('base64'),
        },
        {
          type: 'sprite.place',
          spriteId: photo,
          castId,
          position: { xPx: 80, yPx: 70, ...size },
          pivot: { x: -8, y: 9 },
        },
        {
          type: 'sprite.placeAtPlayhead',
          spriteId: copy,
          castId,
          position: { xPx: 200, yPx: 90, ...size },
          pivot: rightEdge,
          sceneId,
          frame: 0,
          spanId,
        },
      ],
    });
    const placed = (await mcp<StudioDocument>(path)).project!;
    expect(placed.sprites.find((s) => s.id === photo)?.pivot).toEqual({ x: -8, y: 9 });
    const shape = placed.cast.find((c) => c.id === project.cast[0].id)!;
    for (const action of [
      { type: 'sprite.update', spriteId, changes: { pivot: { x: 0, y: 9.1 } } },
      {
        type: 'cast.upsert',
        member: { ...shape, content: { ...shape.content, regPoint: origin } },
      },
    ]) {
      await mcp(
        edits + '/validate',
        'POST',
        { baseVersion: imported.baseVersion, actions: [action] },
        422,
      );
    }
    const member = {
      id: castId,
      name: 'Sketch',
      content: { kind: 'asset', assetId: imported.results[0].assetId },
    };
    const register = {
      type: 'cast.upsert',
      member: { ...member, content: { ...member.content, regPoint: origin } },
    };
    const reset = await rest<AuthoringResult>(edits, 'POST', {
      baseVersion: imported.baseVersion,
      actions: [register, { type: 'cast.upsert', member }],
    });
    expect(
      (await rest<StudioDocument>(path)).project!.cast.find((c) => c.id === castId)?.content,
    ).toEqual(member.content);
    const replacement = await whiteboard(page, 'Revised.png', '#446622');
    await mcp(edits, 'POST', {
      baseVersion: reset.baseVersion,
      actions: [
        register,
        { type: 'cast.image.replace', castId, data: replacement.buffer.toString('base64') },
        { type: 'sprite.update', spriteId, changes: { pivot: origin } },
        { type: 'sprite.update', spriteId: photo, changes: { pivot: null, transform: turn } },
        { type: 'sprite.update', spriteId: copy, changes: { transform: turn } },
        {
          type: 'keyframe.upsert',
          spanId,
          property: 'scale',
          keyframe: { id: randomUUID(), frame: 0, value: 2 },
        },
        {
          type: 'behavior.binding.upsert',
          target: { spriteId },
          binding: {
            id: fixture.binding.id,
            definitionId: fixture.definition.id,
            enabled: true,
            parameters: { photo, copy },
          },
        },
      ],
    });
    const saved = await rest<StudioDocument>(path);
    expect(saved.capabilities.studioSpriteRegistration).toBe(true);
    expect(saved.project!.cast.find((c) => c.id === castId)?.content).toMatchObject({
      regPoint: origin,
    });
    expect(saved.project!.sprites.find((s) => s.id === photo)).not.toHaveProperty('pivot');
    expect(saved.project!.sprites.find((s) => s.id === copy)?.pivot).toEqual(rightEdge);
    await approveScriptedStageSource(page, fixture);
    const started = await mcp<Run>(
      path + '/runs',
      'POST',
      { baseVersion: saved.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    await rest(controls, 'POST', { kind: 'play' });
    await mcp(controls, 'POST', { kind: 'sprite-activate', spriteId });
    const properties = {
      shapeAnchor: { x: 20, y: 30 },
      sharedAnchor: { x: 100, y: 80 },
      localAnchor: { x: 220, y: 100 },
    };
    await expect
      .poll(async () => (await rest<Run>(run)).state?.behaviors?.instanceProperties[0]?.values)
      .toEqual(properties);
    const paused = await rest<Run>(controls, 'POST', { kind: 'pause' });
    const behaviors = paused.state!.behaviors!;
    const traceIndex = behaviors.trace.findIndex(
      ({ event, outcome }) => event.kind === 'spriteActivated' && outcome === 'handled',
    );
    const spriteGeometry = [
      { spriteId, ...properties.shapeAnchor, left: 0, top: 30, right: 20, bottom: 70 },
      { spriteId: photo, ...properties.sharedAnchor, left: 80, top: 80, right: 100, bottom: 120 },
      { spriteId: copy, ...properties.localAnchor, left: 200, top: 20, right: 240, bottom: 100 },
    ];
    expect(behaviors.trace[traceIndex].spriteGeometry).toEqual(spriteGeometry);
    const source = {
      kind: 'captured',
      runId: started.id,
      snapshotId: paused.snapshotId,
      traceIndex,
    };
    const trials = path + '/behavior-trials';
    const trial = await rest(trials, 'POST', { source });
    expect(trial).toMatchObject({ result: { ok: true, spriteGeometry, properties, effects: [] } });
    expect(await mcp(trials, 'POST', { source })).toEqual(trial);
    const replay = await mcp<Run>(controls, 'POST', { kind: 'replay' });
    expect(replay.state?.behaviors).toEqual(behaviors);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP compare matte sprite hits and replay ordered pair trials', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { spriteId, decorativeId: patch, offstageId: plain, sceneId } = fixture;
  const project = getStudioProject(graph)!;
  const circle = project.sprites.find((s) => s.id === spriteId)!;
  const corner = project.sprites.find((s) => s.id === patch)!;
  const copy = project.sprites.find((s) => s.id === plain)!;
  project.cast.find((c) => c.id === circle.castId)!.content = {
    kind: 'shape',
    shape: 'ellipse',
    style: { fill: '#224499' },
  };
  circle.transform = { xPx: 105, yPx: 105, widthPx: 60, heightPx: 60, rotationRad: 0 };
  // Two copies share a Cast rectangle in the empty corner of the circle's bounding box.
  copy.castId = corner.castId;
  const position = { xPx: 105, yPx: 105, widthPx: 6, heightPx: 6 };
  corner.transform = { ...position, rotationRad: 0 };
  copy.transform = { ...corner.transform };
  fixture.definition.name = 'Check a corner';
  fixture.definition.source = `parameter patch as text
parameter plain as text
property overlap as boolean = false
property largeInside as boolean = false
property smallInside as boolean = false
property boxed as boolean = false
on spriteActivated
  set overlap to intersects(event.spriteId, patch)
  set largeInside to within(event.spriteId, patch)
  set smallInside to within(patch, event.spriteId)
  set boxed to within(plain, event.spriteId)
  if overlap == false then
    set loc of sprite to point(78, 78)
  end if
end`;
  project.behaviorInstances = [{ ...fixture.binding, parameters: { patch, plain } }];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioSpriteHits).toBe(true);
    const place = { castId: corner.castId, position, matte: true };
    await mcp(path + '/commands/validate', 'POST', {
      baseVersion: initial.baseVersion,
      actions: [
        { type: 'sprite.place', ...place, spriteId: randomUUID() },
        {
          type: 'sprite.placeAtPlayhead',
          ...place,
          spriteId: randomUUID(),
          spanId: randomUUID(),
          sceneId,
          frame: 0,
        },
      ],
    });
    await rest(path + '/commands', 'POST', {
      baseVersion: initial.baseVersion,
      actions: [spriteId, patch].map((id) => ({
        type: 'sprite.update',
        spriteId: id,
        changes: { matte: true },
      })),
    });
    const saved = await mcp<StudioDocument>(path);
    expect(saved.capabilities.studioSpriteHits).toBe(true);
    expect(saved.project?.sprites.filter((s) => s.matte).map((s) => s.id)).toEqual([
      spriteId,
      patch,
    ]);
    await approveScriptedStageSource(page, fixture);
    const started = await mcp<Run>(
      path + '/runs',
      'POST',
      { baseVersion: saved.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    const activate = { kind: 'sprite-activate', spriteId };
    const values = (inside: boolean) => ({
      overlap: inside,
      largeInside: false,
      smallInside: inside,
      boxed: true,
    });
    const hits = (inside: boolean) => [
      { firstId: spriteId, secondId: patch, intersects: inside, within: false, matte: true },
      { firstId: patch, secondId: spriteId, intersects: inside, within: inside, matte: true },
      { firstId: plain, secondId: spriteId, intersects: true, within: true, matte: false },
    ];
    const read = async () => (await rest<Run>(run)).state!.behaviors!;
    await rest(controls, 'POST', { kind: 'play' });
    await mcp(controls, 'POST', activate);
    await expect
      .poll(async () => (await read()).instanceProperties[0].values)
      .toEqual(values(false));
    await rest(controls, 'POST', activate);
    await expect
      .poll(async () => (await read()).instanceProperties[0].values)
      .toEqual(values(true));
    const paused = await mcp<Run>(controls, 'POST', { kind: 'pause' });
    const state = paused.state!;
    const behaviors = state.behaviors!;
    const events = behaviors.trace.filter(
      ({ event, outcome }) => event.kind === 'spriteActivated' && outcome === 'handled',
    );
    expect(events).toHaveLength(2);
    const trials = path + '/behavior-trials';
    const move = { kind: 'setSpritePosition', spriteId, x: 78, y: 78 };
    for (const [index, row] of events.entries()) {
      const inside = index === 1;
      const spriteHits = hits(inside);
      expect(row.spriteHits).toEqual(spriteHits);
      expect(row.spriteGeometry).toBeUndefined();
      const source = {
        kind: 'captured',
        runId: started.id,
        snapshotId: paused.snapshotId,
        traceIndex: behaviors.trace.indexOf(row),
      };
      const trial = await rest(trials, 'POST', { source });
      expect(trial).toMatchObject({
        result: { ok: true, spriteHits, properties: values(inside), effects: inside ? [] : [move] },
      });
      expect(await mcp(trials, 'POST', { source })).toEqual(trial);
      if (inside) {
        const savedTrial = {
          source: {
            kind: 'saved',
            definitionId: fixture.definition.id,
            scope: 'sprite',
            baseVersion: saved.baseVersion,
          },
          event: row.event,
          parameters: { patch, plain },
          spriteHits,
        };
        expect(await rest(trials, 'POST', savedTrial)).toMatchObject({
          result: { ok: true, properties: values(true), spriteHits },
        });
        expect(await mcp(trials, 'POST', { source, spriteHits: hits(false) })).toMatchObject({
          result: { ok: true, properties: values(false), effects: [move] },
        });
        const duplicate = [...spriteHits, { ...spriteHits[0], intersects: false }];
        expect(await rest(trials, 'POST', { source, spriteHits: duplicate })).toMatchObject({
          result: { ok: false, stage: 'parameters', path: 'spriteHits.3' },
        });
        const excessive = Array.from({ length: 33 }, () => ({
          ...spriteHits[0],
          firstId: randomUUID(),
        }));
        expect(await mcp(trials, 'POST', { source, spriteHits: excessive })).toMatchObject({
          result: { ok: false, stage: 'parameters', path: 'spriteHits' },
        });
        const spriteGeometry = [
          { spriteId, x: 78, y: 78, left: 78, top: 78, right: 138, bottom: 138 },
        ];
        expect(
          await rest(trials, 'POST', { source, spriteHits: [], spriteGeometry }),
        ).toMatchObject({
          result: { ok: false, stage: 'evaluate', diagnostic: { code: 'binding' } },
        });
      }
    }
    const replay = await rest<Run>(controls, 'POST', { kind: 'replay' });
    expect(replay.lastReplay).toMatchObject({ tick: state.tick, inputCount: 2 });
    expect(replay.state?.behaviors).toEqual(behaviors);
    await mcp(controls, 'POST', { kind: 'reset' });
    expect((await read()).spritePosition).toBeUndefined();
    expect((await rest<StudioDocument>(path)).project).toEqual(saved.project);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP resize with geometry values and replay captured sprite bounds', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { spriteId, decorativeId: track } = fixture;
  const project = getStudioProject(graph)!;
  fixture.definition.name = 'Fit and move';
  fixture.definition.source = `parameter track as text
property area as rect = rect(0, 0, 1, 1)
global destination as point = point(0, 0)
on spriteActivated
  set area to intersect(spriteRect(event.spriteId), rect(35, 25, 100, 65))
  set destination to map(spriteLoc(event.spriteId), spriteRect(event.spriteId), spriteRect(track))
  if width(spriteRect(event.spriteId)) > 65 then
    set rect of sprite to area
  else
    set loc of sprite to destination
  end if
end`;
  project.behaviorInstances = [{ ...fixture.binding, parameters: { track } }];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioGeometryValues).toBe(true);
    expect((await mcp<StudioDocument>(path)).capabilities.studioGeometryValues).toBe(true);
    await approveScriptedStageSource(page, fixture);
    const started = await rest<Run>(
      path + '/runs',
      'POST',
      { baseVersion: initial.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    const activate = { kind: 'sprite-activate', spriteId };
    const sprite = page.locator(`.studio-stage-viewport [data-sprite-id="${spriteId}"]`);
    const area = { left: 35, top: 25, right: 100, bottom: 65 };
    const destination = { x: 15, y: 95 };
    const resized = {
      spriteId,
      instanceId: fixture.binding.id,
      spanId: '',
      xPx: 35,
      yPx: 25,
      widthPx: 65,
      heightPx: 40,
    };
    await mcp(controls, 'POST', { kind: 'play' });
    await expect(sprite).toHaveCSS('width', '92px');
    await rest(controls, 'POST', activate);
    await expect(sprite).toHaveCSS('width', '65px');
    await expect(sprite).toHaveCSS('height', '40px');
    expect((await mcp<Run>(run)).state?.behaviors).toMatchObject({
      spritePosition: [resized],
      globals: { destination },
      instanceProperties: [{ instanceId: fixture.binding.id, values: { area } }],
    });
    await mcp(controls, 'POST', activate);
    await expect(sprite).toHaveCSS('top', '95px');
    const paused = await rest<Run>(controls, 'POST', { kind: 'pause' });
    const state = paused.state!;
    const behaviors = state.behaviors!;
    expect(behaviors.spritePosition).toEqual([{ ...resized, xPx: 15, yPx: 95 }]);
    const events = behaviors.trace.filter(
      ({ event, outcome }) => event.kind === 'spriteActivated' && outcome === 'handled',
    );
    expect(events).toHaveLength(2);
    const target = { spriteId: track, ...destination, left: 15, top: 95, right: 107, bottom: 145 };
    const samples = [
      { spriteId, x: 15, y: 20, left: 15, top: 20, right: 107, bottom: 70 },
      { spriteId, x: 35, y: 25, ...area },
    ];
    const effects = [
      { kind: 'setSpriteRect', spriteId, ...area, line: 8, column: 5 },
      { kind: 'setSpritePosition', spriteId, ...destination, line: 10, column: 5 },
    ];
    const trials = path + '/behavior-trials';
    for (const [index, row] of events.entries()) {
      expect(row.spriteGeometry).toEqual([samples[index], target]);
      const source = {
        kind: 'captured',
        runId: started.id,
        snapshotId: paused.snapshotId,
        traceIndex: behaviors.trace.indexOf(row),
      };
      const trial = await rest(trials, 'POST', { source });
      expect(trial).toMatchObject({
        result: {
          ok: true,
          spriteGeometry: row.spriteGeometry,
          properties: { area },
          globals: { destination },
          effects: [effects[index]],
        },
      });
      expect(await mcp(trials, 'POST', { source })).toEqual(trial);
      if (index === 0) {
        const spriteGeometry = [{ ...samples[0], left: 110, right: 202, x: 110 }, target];
        expect(await rest(trials, 'POST', { source, spriteGeometry })).toMatchObject({
          result: { ok: false, stage: 'evaluate', diagnostic: { code: 'type', line: 8 } },
        });
      } else {
        const spriteGeometry = [samples[index], { ...target, y: 110, top: 110, bottom: 160 }];
        expect(await mcp(trials, 'POST', { source, spriteGeometry })).toMatchObject({
          result: { ok: true, effects: [{ ...effects[index], y: 110 }] },
        });
      }
    }
    const replay = await mcp<Run>(controls, 'POST', { kind: 'replay' });
    expect(replay.lastReplay).toMatchObject({ tick: state.tick, inputCount: 2 });
    expect(replay.state?.behaviors).toEqual(behaviors);
    await rest(controls, 'POST', { kind: 'reset' });
    expect((await mcp<Run>(run)).state?.behaviors?.spritePosition).toBeUndefined();
    await expect(sprite).toHaveCSS('width', '92px');
    await expect(sprite).toHaveCSS('top', '20px');
    expect((await rest<StudioDocument>(path)).project).toEqual(initial.project);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP drag moveable Score sprites and replay scripted constraints', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { spriteId, sceneId, futureId: free, decorativeId: track } = fixture;
  const project = getStudioProject(graph)!;
  const channelId = randomUUID();
  const spanId = randomUUID();
  project.channels.push({ id: channelId, sceneId, name: 'Constrained' });
  project.spans.push({ id: spanId, spriteId, channelId, firstFrame: 0, endFrame: 30 });
  fixture.definition.name = 'Drag on a track';
  fixture.definition.source = `parameter track as text
on spriteEntered
  set constraint of sprite to track
  set moveableSprite of sprite to true
end
on spriteActivated
  if moveableSprite(event.spriteId) and spriteConstraint(event.spriteId) == track then
    set moveableSprite of channel 1 to false
  end if
end`;
  project.behaviorInstances = [{ ...fixture.binding, parameters: { track } }];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioMoveableSprites).toBe(true);
    const span = { ...project.spans[0], firstFrame: 0, moveable: true };
    await rest(path + '/commands', 'POST', {
      baseVersion: initial.baseVersion,
      actions: [{ type: 'span.upsert', span }],
    });
    const saved = await mcp<StudioDocument>(path);
    expect(saved.capabilities.studioMoveableSprites).toBe(true);
    expect(saved.project?.spans).toContainEqual(span);
    await approveScriptedStageSource(page, fixture);
    const started = await mcp<Run>(
      path + '/runs',
      'POST',
      { baseVersion: saved.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    const read = async () => (await rest<Run>(run)).state!.behaviors!;
    const pointer = (target: string, phase: string, x: number, y: number) => ({
      kind: 'stage-pointer',
      spriteId: target,
      pointerType: 'mouse',
      button: 'primary',
      phase,
      x,
      y,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
    });
    await rest(controls, 'POST', { kind: 'play' });
    await expect
      .poll(async () => (await read()).moveableSprites)
      .toEqual(expect.arrayContaining([free, spriteId]));
    await mcp(controls, 'POST', pointer(free, 'down', 140, 35));
    await rest(controls, 'POST', pointer(free, 'drag', 200, 65));
    await mcp(controls, 'POST', pointer(free, 'up', 200, 65));
    const freePosition = { spriteId: free, spanId: span.id, instanceId: '', xPx: 185, yPx: 50 };
    await expect.poll(async () => (await read()).spritePosition).toContainEqual(freePosition);
    await rest(controls, 'POST', pointer(free, 'down', 200, 65));
    await mcp(controls, 'POST', pointer(free, 'drag', 160, 35));
    await expect
      .poll(async () => (await read()).spritePosition)
      .toContainEqual({ ...freePosition, xPx: 145, yPx: 20 });
    await rest(controls, 'POST', pointer(free, 'cancel', 160, 35));
    await mcp(controls, 'POST', pointer(spriteId, 'down', 25, 105));
    await rest(controls, 'POST', pointer(spriteId, 'drag', 220, 60));
    await mcp(controls, 'POST', pointer(spriteId, 'upOutside', 220, 60));
    await rest(controls, 'POST', { kind: 'sprite-activate', spriteId });
    await expect.poll(async () => (await read()).moveableSprites).toEqual([spriteId]);
    const paused = await mcp<Run>(controls, 'POST', { kind: 'pause' });
    const state = paused.state!;
    const behaviors = state.behaviors!;
    expect(behaviors.spritePosition).toEqual(
      expect.arrayContaining([
        freePosition,
        {
          spriteId,
          spanId,
          instanceId: fixture.binding.id,
          xPx: 107,
          yPx: 95,
          constraintId: track,
        },
      ]),
    );
    const trials = path + '/behavior-trials';
    const captured = (kind: string) => ({
      source: {
        kind: 'captured',
        runId: started.id,
        snapshotId: paused.snapshotId,
        traceIndex: behaviors.trace.findIndex(
          ({ event, outcome }) => event.kind === kind && outcome === 'handled',
        ),
      },
    });
    const trial = await rest(trials, 'POST', captured('spriteActivated'));
    expect(trial).toMatchObject({
      result: {
        ok: true,
        spriteGeometry: [{ spriteId, moveable: true, constraintId: track, x: 107, y: 95 }],
        effects: [{ kind: 'setSpriteMoveable', scoreChannel: 1, enabled: false }],
      },
    });
    expect(await mcp(trials, 'POST', captured('spriteActivated'))).toEqual(trial);
    expect(await mcp(trials, 'POST', captured('spriteEntered'))).toMatchObject({
      result: {
        ok: true,
        effects: [
          { kind: 'setSpriteConstraint', spriteId, targetId: track },
          { kind: 'setSpriteMoveable', enabled: true },
        ],
      },
    });
    const replay = await rest<Run>(controls, 'POST', { kind: 'replay' });
    expect(replay.lastReplay).toMatchObject({ tick: state.tick, inputCount: state.inputs.length });
    expect(replay.state?.behaviors).toEqual(behaviors);
    await mcp(controls, 'POST', { kind: 'reset' });
    expect((await read()).spritePosition).toBeUndefined();
    expect((await read()).moveableSprites).toEqual([free]);
    expect((await rest<StudioDocument>(path)).project).toEqual(saved.project);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP project live sprite geometry into captured movement trials', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { spriteId, decorativeId: track } = fixture;
  const project = getStudioProject(graph)!;
  fixture.definition.source = `parameter track as text
on spritePointer
  if event.phase == "drag" then
    set x of sprite to constrainH(track, event.x)
  end if
end`;
  project.behaviorInstances = [{ ...fixture.binding, parameters: { track } }];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    await bridgeAccess(page, request, 'write', bridge);
    await approveScriptedStageSource(page, fixture);
    const original = await mcp<StudioDocument>(path);
    expect(original.capabilities.studioSpriteMotion).toBe(true);
    const started = await rest<Run>(
      path + '/runs',
      'POST',
      { baseVersion: original.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    const sprite = page.locator(`.studio-stage-viewport [data-sprite-id="${spriteId}"]`);
    await rest(controls, 'POST', { kind: 'play' });
    await expect(sprite).toHaveCSS('left', '15px');
    const drag = {
      kind: 'stage-pointer',
      spriteId,
      phase: 'drag',
      pointerType: 'mouse',
      button: 'primary',
      x: 191,
      y: 45,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
    };
    const accepted = await mcp<Run>(controls, 'POST', drag);
    await expect(sprite).toHaveCSS('left', '107px');
    await expect(sprite).toHaveCSS('top', '20px');
    await rest(controls, 'POST', { kind: 'pause' });
    const paused = await rest<Run>(run);
    const state = paused.state!;
    expect(state.inputs.at(-1)).toMatchObject({
      tick: accepted.acceptedActivationTick,
      intent: drag,
    });
    const position = [{ spriteId, instanceId: fixture.binding.id, spanId: '', xPx: 107, yPx: 20 }];
    expect(state.behaviors?.spritePosition).toEqual(position);
    expect((await mcp<Run>(run)).state?.behaviors?.spritePosition).toEqual(position);
    const trace = state.behaviors!.trace;
    const traceIndex = trace.findIndex(
      ({ event, outcome }) =>
        event.kind === 'spritePointer' && event.phase === 'drag' && outcome === 'handled',
    );
    const geometry = { spriteId: track, x: 15, y: 95, left: 15, right: 107, top: 95, bottom: 145 };
    expect(trace[traceIndex]).toMatchObject({
      event: { ...drag, kind: 'spritePointer' },
      spriteGeometry: [geometry],
    });
    const source = {
      kind: 'captured',
      runId: started.id,
      snapshotId: paused.snapshotId,
      traceIndex,
    };
    const trials = path + '/behavior-trials';
    expect(await mcp(trials, 'POST', { source })).toMatchObject({
      result: {
        ok: true,
        event: trace[traceIndex].event,
        parameters: { track },
        spriteGeometry: [geometry],
        effects: [{ kind: 'setSpritePosition', spriteId, x: 107 }],
      },
    });
    const override = { ...geometry, right: 62 };
    expect(await rest(trials, 'POST', { source, spriteGeometry: [override] })).toMatchObject({
      result: {
        ok: true,
        spriteGeometry: [override],
        effects: [{ kind: 'setSpritePosition', spriteId, x: 62 }],
      },
    });
    expect(
      await mcp(trials, 'POST', { source, spriteGeometry: [{ ...geometry, right: 14 }] }),
    ).toMatchObject({
      result: { ok: false, stage: 'parameters', path: 'spriteGeometry.0' },
    });
    await page.getByRole('button', { name: 'Window', exact: true }).click();
    await page.getByRole('button', { name: 'Open Behavior diagnostics', exact: true }).click();
    const panel = page.getByRole('region', { name: 'Behavior diagnostics panel', exact: true });
    await panel
      .locator('[data-pointer-phase="drag"][data-outcome="handled"]')
      .getByRole('button', { name: 'Use event in trial' })
      .click();
    const right = panel.getByLabel('Right · track', { exact: true });
    await expect(right).toHaveValue('107');
    await right.fill('75');
    await panel.getByRole('button', { name: 'Run isolated trial', exact: true }).click();
    await expect(panel.getByRole('list', { name: 'Proposed effects' })).toContainText('"x": 75');
    await expect(sprite).toHaveCSS('left', '107px');
    const replay = await rest<Run>(controls, 'POST', { kind: 'replay' });
    expect(replay.lastReplay).toMatchObject({ tick: state.tick, inputCount: state.inputs.length });
    expect(replay.state?.behaviors).toEqual(state.behaviors);
    await mcp(controls, 'POST', { kind: 'reset' });
    const reset = await rest<Run>(run);
    expect(reset.state?.inputs).toEqual([]);
    expect(reset.state?.behaviors?.spritePosition).toBeUndefined();
    await expect(sprite).toHaveCSS('left', '15px');
  } finally {
    await request.dispose();
  }
});

test('Studio, REST and MCP synchronize editable fields, validated paste, trial overrides and replay', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { spriteId, decorativeId } = fixture;
  const project = getStudioProject(graph)!;
  const fieldId = project.sprites.find((s) => s.id === spriteId)!.castId;
  project.cast.find((m) => m.id === fieldId)!.content = { kind: 'text', text: '', editable: true };
  project.sprites.find((s) => s.id === decorativeId)!.castId = fieldId;
  fixture.definition.source = digitsOnlySource;
  project.behaviorInstances = [{ ...fixture.binding, parameters: { nextField: decorativeId } }];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = '/diagrams/' + graph.diagram.id + '/studio';
    await bridgeAccess(page, request, 'write', bridge);
    await approveScriptedStageSource(page, fixture);
    const original = await mcp<StudioDocument>(path);
    expect(original.capabilities.studioEditableFields).toBe(true);
    expect(original.capabilities.studioRichPaste).toBe(true);
    const started = await rest<Run>(
      path + '/runs',
      'POST',
      { baseVersion: original.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    const focus = { kind: 'stage-field', spriteId, action: 'focus', start: 0, end: 0 };
    const insert = {
      kind: 'stage-field',
      spriteId,
      action: 'insert',
      input: 'paste',
      text: '12A3',
    };
    const bold = { start: 0, end: 1, fontWeight: 'bold' };
    const link = { start: 3, end: 4, color: '#156655', link: 'Details' };
    const rich = {
      ...insert,
      runs: [bold, { start: 2, end: 3, fontStyle: 'italic' }, link],
    };
    await rest(controls, 'POST', focus, 409);
    await mcp(controls, 'POST', { kind: 'play' });
    await rest(controls, 'POST', insert, 409);
    for (const invalid of [
      { ...focus, extra: true },
      { ...focus, end: -1 },
      { ...focus, start: 2, end: 1 },
      { ...focus, end: 20 },
      { ...insert, text: 'x'.repeat(65) },
      { ...insert, text: '\r' },
      { ...insert, input: 'key' },
      { ...insert, start: 1 },
      { ...focus, runs: [bold] },
      { ...rich, input: 'composition' },
      { ...rich, text: '1'.repeat(63) + '🪐' },
      { ...insert, html: '<b>1</b>' },
      { ...insert, rtf: '1' },
      { ...rich, runs: [] },
      { ...rich, runs: [{ start: 0, end: 1 }] },
      { ...rich, runs: [{ ...bold, end: 5 }] },
      { ...rich, text: '🪐', runs: [bold] },
      { ...rich, runs: [bold, bold] },
      { ...rich, runs: [link, bold] },
      { ...rich, runs: [{ ...link, link: ' invalid ' }] },
      { ...rich, runs: [{ ...bold, html: '<b>1</b>' }] },
      { ...focus, spriteId: fixture.offstageId },
    ]) {
      await mcp(controls, 'POST', invalid, 422);
    }
    await rest(controls, 'POST', focus);
    const { operationId } = await mcp<{ operationId: string }>('/operations', 'POST', {}, 201);
    const accepted = await mcp<Run>(controls, 'POST', insert, 200, operationId);
    expect(accepted.acceptedActivationTick).toBeGreaterThan(0);
    expect(
      (await rest<Run>(controls, 'POST', insert, 200, operationId)).acceptedActivationTick,
    ).toBe(accepted.acceptedActivationTick);
    const field = page.locator(`[data-stage-text-field="${spriteId}"]`);
    const other = page.locator(`[data-stage-text-field="${decorativeId}"]`);
    await expect(field).toHaveValue('123');
    await expect(other).toHaveValue('');
    await rest(controls, 'POST', { ...focus, action: 'select', start: 1, end: 3 });
    const cut = { ...focus, action: 'cut', start: 1, end: 3 };
    await mcp(controls, 'POST', { ...cut, observedRevision: 0 }, 409);
    const observedRevision = (await rest<Run>(run)).state!.behaviors!.fields!.revision;
    await mcp(controls, 'POST', { ...cut, observedRevision });
    await expect(field).toHaveValue('1');
    await mcp(controls, 'POST', { ...insert, input: 'composition', text: '4' });
    await expect(field).toHaveValue('14');
    await rest(controls, 'POST', { ...focus, action: 'blur', start: 2, end: 2 });
    await rest(controls, 'POST', { kind: 'pause' });
    const paused = await rest<Run>(run);
    const state = paused.state!;
    const sample = { spriteId, text: '14', start: 2, end: 2 };
    expect(state.behaviors?.fields).toMatchObject({
      focus: 'score',
      values: [sample, { spriteId: decorativeId, text: '', start: 0, end: 0 }],
    });
    expect(state.behaviors?.instanceProperties[0].values).toMatchObject({ accepted: '14' });
    const trace = state.behaviors!.trace;
    const traceIndex = trace.findIndex(
      ({ event, fields }) =>
        event.kind === 'spriteKey' &&
        event.phase === 'up' &&
        event.key === '4' &&
        fields?.values[0].text === '14',
    );
    expect(traceIndex).toBeGreaterThanOrEqual(0);
    const source = {
      kind: 'captured',
      runId: started.id,
      snapshotId: paused.snapshotId,
      traceIndex,
    };
    const trials = path + '/behavior-trials';
    expect(await mcp(trials, 'POST', { source })).toMatchObject({
      result: {
        ok: true,
        properties: { accepted: '14' },
        fields: { focus: spriteId, values: [sample] },
      },
    });
    const trial = { focus: spriteId, values: [{ ...sample, text: '98' }] };
    expect(await rest(trials, 'POST', { source, fields: trial })).toMatchObject({
      result: { ok: true, properties: { accepted: '98' } },
    });
    expect(
      await mcp(trials, 'POST', {
        source,
        fields: { ...trial, values: [{ ...sample, text: '🪐', start: 1 }] },
      }),
    ).toMatchObject({ result: { ok: false, stage: 'parameters', path: 'fields' } });
    const replay = await rest<Run>(controls, 'POST', { kind: 'replay' });
    expect(replay.lastReplay).toMatchObject({ tick: state.tick, inputCount: state.inputs.length });
    expect(replay.state?.behaviors?.fields).toEqual(state.behaviors?.fields);
    await rest(controls, 'POST', { kind: 'reset' });
    expect((await rest<Run>(run)).state?.behaviors?.fields?.values.map((v) => v.text)).toEqual([
      '',
      '',
    ]);
    // The rejected A loses its italic style. The 2 is a gap and 3 keeps its link.
    await rest(controls, 'POST', { kind: 'play' });
    await mcp(controls, 'POST', focus);
    await rest(controls, 'POST', rich);
    const current = async () => (await mcp<Run>(run)).state!.behaviors!.fields!.values[0];
    await expect.poll(current).toMatchObject({
      text: '123',
      runs: [bold, { ...link, start: 2, end: 3 }],
    });
    // Plain paste inherits the adjacent run, including its link.
    await mcp(controls, 'POST', { ...insert, text: '4' });
    await expect.poll(current).toMatchObject({
      text: '1234',
      runs: [bold, { ...link, start: 2, end: 4 }],
    });
    const richState = (await rest<Run>(controls, 'POST', { kind: 'pause' })).state!;
    expect(richState.inputs.map(({ intent }) => intent)).toContainEqual(rich);
    expect((await mcp<Run>(controls, 'POST', { kind: 'replay' })).state?.behaviors?.fields).toEqual(
      richState.behaviors?.fields,
    );
    expect(
      (await mcp<StudioDocument>(path)).project?.cast.find((m) => m.id === fieldId)?.content,
    ).toEqual({ kind: 'text', text: '', editable: true });
  } finally {
    await request.dispose();
  }
});

function newsFieldFixture() {
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { spriteId } = fixture;
  const project = getStudioProject(graph)!;
  const sprite = project.sprites.find(({ id }) => id === spriteId)!;
  sprite.transform.heightPx = 68;
  const text =
    'A long opening line that wraps here\n' +
    Array.from({ length: 12 }, (_, i) => 'Row ' + (i + 2)).join('\n');
  project.cast.find(({ id }) => id === sprite.castId)!.content = {
    kind: 'text',
    text,
    editable: true,
    style: { fontSizePx: 12, textAlign: 'left' },
  };
  fixture.definition.name = 'Read the news';
  project.behaviorInstances = [{ ...fixture.binding, parameters: {} }];
  return { fixture, graph, spriteId, text };
}

function acceptedFieldLayout(state: StudioRunState) {
  const snapshot = state.behaviors!.fields!;
  const entry = state.inputs.find(({ sequence }) => sequence === snapshot.scrollLayouts?.[0]);
  const intent = entry?.intent;
  if (intent?.kind !== 'stage-field-scroll' || !intent.layout)
    throw new Error('Missing accepted Stage field layout');
  expect(intent.spriteId).toBe(snapshot.values[0].spriteId);
  expect(snapshot.values[0]).not.toHaveProperty('layout');
  return intent.layout;
}

test('REST and MCP scroll fields by visual lines, pages and pixels and replay the recorded layout', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const { fixture, graph, spriteId, text } = newsFieldFixture();
  fixture.definition.source = `property previous as number = 0
on spritePointer
  if event.phase == "up" then
    set previous to scrollTop(event.spriteId)
    if event.x == 25 then
      scrollByLine event.spriteId, 1
    end if
    if event.x == 50 then
      scrollByPage event.spriteId, 1
    end if
    if event.x == 75 then
      set scrollTop of event.spriteId to 7
    end if
  end if
end`;
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = '/diagrams/' + graph.diagram.id + '/studio';
    await bridgeAccess(page, request, 'write', bridge);
    await approveScriptedStageSource(page, fixture);
    const original = await mcp<StudioDocument>(path);
    expect(original.capabilities.studioFieldScroll).toBe(true);
    const started = await rest<Run>(
      path + '/runs',
      'POST',
      { baseVersion: original.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    const current = async () => (await rest<Run>(run)).state!;
    const sample = async () => (await current()).behaviors!.fields!.values[0];
    const field = page.locator(`[data-stage-text-field="${spriteId}"]`);
    const offset = () => field.evaluate((el) => Math.round(el.scrollTop));
    await mcp(controls, 'POST', { kind: 'play' });
    await expect(field).toBeEditable();
    await expect.poll(sample).toMatchObject({ spriteId, scrollMeasured: true, scrollTop: 0 });
    const before = await current();
    expect(before.behaviors?.observeFieldScroll).toBe(true);
    const snapshot = before.behaviors!.fields!;
    const layout = acceptedFieldLayout(before);
    expect(layout.lineTops[0]).toBe(0);
    expect(layout.lineTops.length).toBeGreaterThan(text.split('\n').length);
    expect(layout.maxTop).toBe(await field.evaluate((el) => el.scrollHeight - el.clientHeight));
    const scroll = {
      kind: 'stage-field-scroll',
      spriteId,
      top: layout.lineTops[1],
      observedRevision: snapshot.revision,
      scrollRevision: snapshot.values[0].scrollRevision,
    };
    for (const invalid of [
      { top: -1 },
      { top: 0.5 },
      { extra: 1 },
      { observedRevision: -1 },
      { layout: { ...layout, lineTops: [1, 20] } },
      { layout: { ...layout, lineTops: [0, 20, 19] } },
      { layout: { ...layout, lineTops: [0, 20, 20] } },
      { layout: { ...layout, height: 0 } },
      { layout: { ...layout, lastLineHeight: 0 } },
      { layout: { ...layout, lastLineHeight: 8_000_001 } },
    ])
      await rest(controls, 'POST', { ...scroll, ...invalid }, 422);
    await mcp(controls, 'POST', scroll);
    await expect.poll(offset).toBe(scroll.top);
    const release = (x: number) => ({
      kind: 'stage-pointer',
      spriteId,
      phase: 'up',
      pointerType: 'mouse',
      button: 'primary',
      x,
      y: 45,
      ctrl: false,
      shift: false,
      alt: false,
      meta: false,
    });
    await rest(controls, 'POST', release(25));
    await expect.poll(offset).toBe(layout.lineTops[2]);
    // The old layout and manual offset must not undo the script's scroll.
    await mcp(controls, 'POST', scroll, 409);
    await mcp(controls, 'POST', release(50));
    await expect.poll(offset).toBeGreaterThan(layout.lineTops[3]);
    const afterPage = await offset();
    expect(layout.lineTops).toContain(afterPage);
    await rest(controls, 'POST', release(75));
    await expect.poll(offset).toBe(7);
    await expect.poll(sample).toMatchObject({ scrollTop: 7, text, start: 0, end: 0 });
    const paused = await mcp<Run>(controls, 'POST', { kind: 'pause' });
    const state = paused.state!;
    const traceIndex = state.behaviors!.trace.findIndex(
      ({ event, outcome }) =>
        event.kind === 'spritePointer' &&
        event.phase === 'up' &&
        event.x === 75 &&
        outcome === 'handled',
    );
    expect(traceIndex).toBeGreaterThanOrEqual(0);
    const source = {
      kind: 'captured',
      runId: started.id,
      snapshotId: paused.snapshotId,
      traceIndex,
    };
    const trials = path + '/behavior-trials';
    expect(await mcp(trials, 'POST', { source })).toMatchObject({
      result: {
        ok: true,
        properties: { previous: afterPage },
        fields: { values: [{ spriteId, scrollTop: afterPage }] },
        effects: [{ kind: 'setScrollTop', spriteId, amount: 7 }],
      },
    });
    const override = {
      focus: 'score',
      values: [{ spriteId, text, start: 0, end: 0, scrollTop: 11 }],
    };
    expect(await rest(trials, 'POST', { source, fields: override })).toMatchObject({
      result: { ok: true, properties: { previous: 11 } },
    });
    const verified = await rest<Run>(controls, 'POST', { kind: 'replay' });
    expect(verified.lastReplay).toMatchObject({
      tick: state.tick,
      inputCount: state.inputs.length,
    });
    expect(verified.state!.behaviors).toEqual(state.behaviors);
    await mcp(controls, 'POST', { kind: 'reset' });
    expect((await sample()).scrollTop ?? 0).toBe(0);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP read visual field metrics from Stage and captured trials', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const { fixture, graph, spriteId, text } = newsFieldFixture();
  fixture.definition.source = `property rowsSeen as number = 0
property pagePixels as number = 0
property firstHeight as number = 0
property finalHeight as number = 0
property secondTop as number = 0
property rowAtTop as number = 0
property nearest as number = 0
property stageChar as number = 0
property link as text = ""
on spritePointer
  if event.phase == "up" then
    set rowsSeen to lineCount(event.spriteId)
    set pagePixels to pageHeight(event.spriteId)
    set firstHeight to lineHeight(event.spriteId, 1)
    set finalHeight to lineHeight(event.spriteId, rowsSeen)
    set secondTop to linePosToLocV(event.spriteId, 2)
    set rowAtTop to locVToLinePos(event.spriteId, secondTop)
    set nearest to locToCharPos(event.spriteId,point(1,1))
    set stageChar to pointToChar(event.spriteId,point(25,34))
    set link to pointToLink(event.spriteId,point(25,34))
  end if
end`;
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = '/diagrams/' + graph.diagram.id + '/studio';
    await bridgeAccess(page, request, 'write', bridge);
    await approveScriptedStageSource(page, fixture);
    const original = await mcp<StudioDocument>(path);
    expect(original.capabilities.studioFieldMetrics).toBe(true);
    expect(original.capabilities.studioTextPoints).toBe(true);
    const started = await rest<Run>(
      path + '/runs',
      'POST',
      { baseVersion: original.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    const current = async () => (await rest<Run>(run)).state!;
    await mcp(controls, 'POST', { kind: 'play' });
    await expect
      .poll(async () => (await current()).behaviors?.fields?.values[0])
      .toMatchObject({ spriteId, scrollMeasured: true });
    const before = await current();
    expect(before.behaviors?.observeFieldScroll).toBe(true);
    const layout = acceptedFieldLayout(before);
    expect(layout.lineTops.length).toBeGreaterThan(text.split('\n').length);
    expect(layout.lastLineHeight).toBeGreaterThan(0);
    const properties = {
      rowsSeen: layout.lineTops.length,
      pagePixels: layout.height,
      firstHeight: layout.lineTops[1],
      finalHeight: layout.lastLineHeight,
      secondTop: layout.lineTops[1],
      rowAtTop: 2,
      nearest: 1,
      stageChar: 1,
      link: '',
    };
    await rest(controls, 'POST', {
      kind: 'stage-pointer',
      spriteId,
      phase: 'up',
      pointerType: 'mouse',
      button: 'primary',
      x: 25,
      y: 45,
      ctrl: false,
      shift: false,
      alt: false,
      meta: false,
    });
    await expect
      .poll(async () => (await current()).behaviors?.instanceProperties[0]?.values)
      .toEqual(properties);
    const paused = await mcp<Run>(controls, 'POST', { kind: 'pause' });
    const state = paused.state!.behaviors!;
    const traceIndex = state.trace.findIndex(
      ({ event, outcome }) =>
        event.kind === 'spritePointer' && event.phase === 'up' && outcome === 'handled',
    );
    expect(traceIndex).toBeGreaterThanOrEqual(0);
    const sample = state.trace[traceIndex].fields!.values[0];
    expect(sample).toMatchObject({ spriteId, layout });
    const source = {
      kind: 'captured',
      runId: started.id,
      snapshotId: paused.snapshotId,
      traceIndex,
    };
    const trials = path + '/behavior-trials';
    expect(await mcp(trials, 'POST', { source })).toMatchObject({
      result: { ok: true, properties, fields: { values: [sample] }, effects: [] },
    });
    const trial = (override: object) => ({
      source,
      fields: { focus: 'score', values: [{ spriteId, text, start: 0, end: 0, ...override }] },
    });
    const legacy = { lineTops: [0, 12, 24], height: 20, maxTop: 22 };
    expect(before.behaviors?.fields?.observeTextPoints).toBe(true);
    expect(layout.glyphs?.length).toBeGreaterThan(0);
    expect(sample.stageQuad).toEqual([15, 20, 107, 20, 107, 88, 15, 88]);
    const measured = { ...legacy, box: [92, 68, 1, 1, 90, 66], glyphs: [3, 7, 8, 15, 20] };
    const oneLink = {
      layout: measured,
      stageQuad: sample.stageQuad,
      runs: [{ start: 3, end: 4, link: 'Contents' }],
    };
    expect(await mcp(trials, 'POST', trial(oneLink))).toMatchObject({
      result: { ok: true, properties: { stageChar: 4, nearest: 4, link: 'Contents' } },
    });
    expect(await rest(trials, 'POST', trial({ ...oneLink, scrollTop: 16 }))).toMatchObject({
      result: { ok: true, properties: { stageChar: -1, nearest: 4, link: '' } },
    });
    expect(await rest(trials, 'POST', trial({ layout: legacy, scrollTop: 17 }))).toMatchObject({
      result: {
        ok: true,
        properties: {
          rowsSeen: 3,
          pagePixels: 20,
          firstHeight: 12,
          finalHeight: 18,
          secondTop: 12,
          rowAtTop: 2,
        },
      },
    });
    expect(
      await mcp(trials, 'POST', trial({ layout: { ...legacy, height: 60, maxTop: 0 } })),
    ).toMatchObject({
      result: { ok: true, properties: { finalHeight: 0 } },
    });
    expect(await rest(trials, 'POST', trial({}))).toMatchObject({
      result: {
        ok: true,
        properties: {
          rowsSeen: 0,
          pagePixels: 0,
          firstHeight: 0,
          finalHeight: 0,
          secondTop: -1,
          rowAtTop: 0,
        },
      },
    });
    for (const invalid of [
      { ...oneLink, stageQuad: [0, 0, 1, 1, 1, 0, 0, 1] },
      { ...oneLink, layout: { ...measured, glyphs: [text.length, 1, 1, 2, 2] } },
      { ...oneLink, layout: { ...measured, glyphs: [0, 2, 1, 2, 2] } },
      { ...oneLink, runs: [{ start: 3, end: 4, link: ' bad ' }] },
      { layout: legacy, scrollMeasured: false },
      { layout: legacy, scrollTop: 23 },
      { layout: legacy, text: 'a' },
      { layout: { ...legacy, lastLineHeight: 0.5 } },
    ])
      expect(await mcp(trials, 'POST', trial(invalid))).toMatchObject({
        result: { ok: false, stage: 'parameters', path: 'fields' },
      });
    expect((await rest<Run>(controls, 'POST', { kind: 'replay' })).state?.behaviors).toEqual(state);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP select field text at pointer hits, reject stale samples and replay delimiter changes', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { spriteId, decorativeId, definition } = fixture;
  const project = getStudioProject(graph)!;
  const cast = (id: string) => project.sprites.find((s) => s.id === id)!.castId;
  for (const [id, text] of [
    [spriteId, 'A,red pen'],
    [decorativeId, 'B|blue ball'],
  ] as const) {
    project.cast.find((m) => m.id === cast(id))!.content = { kind: 'text', text, editable: true };
  }
  definition.name = 'Pick an item';
  definition.source = `property picked as number = 0
property label as text = ""
on moviePointer
  if event.phase == "down" and mouseChar() > 0 then
    set picked to mouseItem()
    select mouseItem
    put item picked of fieldText(event.spriteId) into label
    put "box" into word 2 of label
    put the itemDelimiter & label
    if the itemDelimiter == "," then
      set the itemDelimiter to "|"
    end if
  end if
end`;
  project.behaviorInstances = [];
  project.movieBehaviors = [
    { id: randomUUID(), definitionId: definition.id, enabled: true, parameters: {} },
  ];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    await approveMovieSource(page, definition.id);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = '/diagrams/' + graph.diagram.id + '/studio';
    const original = await mcp<StudioDocument>(path);
    expect(original.capabilities.studioTextHits).toBe(true);
    expect(original.capabilities.studioTextChunks).toBe(true);
    const started = await rest<Run>(
      path + '/runs',
      'POST',
      { baseVersion: original.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    const current = async () => (await rest<Run>(run)).state!.behaviors!;
    await rest(controls, 'POST', { kind: 'play' });
    const before = await current();
    expect(before.itemDelimiter).toBe(',');
    const hit = (id: string, charIndex: number, y: number) => ({
      kind: 'stage-pointer',
      spriteId: id,
      hitSpriteId: id,
      inside: true,
      phase: 'down',
      pointerType: 'mouse',
      button: 'primary',
      x: 65,
      y,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      charIndex,
      wordIndex: 2,
      lineIndex: 1,
      observedRevision: before.fields!.revision,
    });
    const first = hit(spriteId, 7, 45);
    await mcp(controls, 'POST', { ...first, wordIndex: 1 }, 422);
    await rest(controls, 'POST', first);
    await expect.poll(current).toMatchObject({
      itemDelimiter: '|',
      instanceProperties: [{ values: { picked: 2, label: 'red box' } }],
      inputState: { spriteId, castId: cast(spriteId), charIndex: 7, wordIndex: 2, lineIndex: 1 },
      fields: { values: [{ spriteId, start: 2, end: 9 }, { spriteId: decorativeId }] },
    });
    await mcp(controls, 'POST', { ...first, phase: 'up' });
    await rest(controls, 'POST', {
      kind: 'stage-field',
      spriteId,
      action: 'focus',
      start: 9,
      end: 9,
    });
    await mcp(controls, 'POST', {
      kind: 'stage-field',
      spriteId,
      action: 'insert',
      input: 'composition',
      text: '!',
    });
    await expect.poll(current).toMatchObject({
      fields: { values: [{ text: 'A,red pen!' }, { text: 'B|blue ball' }] },
    });
    await rest(controls, 'POST', first, 409);
    // The original revision still describes the second field.
    const second = hit(decorativeId, 8, 120);
    await mcp(controls, 'POST', second);
    const observed = {
      spriteId: decorativeId,
      castId: cast(decorativeId),
      charIndex: 8,
      wordIndex: 2,
      lineIndex: 1,
    };
    await expect.poll(current).toMatchObject({
      inputState: observed,
      instanceProperties: [{ values: { picked: 2, label: 'blue box' } }],
      fields: { values: [{ text: 'A,red pen!' }, { spriteId: decorativeId, start: 2, end: 11 }] },
    });
    await rest(controls, 'POST', { ...second, phase: 'up' });
    const paused = await mcp<Run>(controls, 'POST', { kind: 'pause' });
    const view = paused.state!.behaviors!;
    const traceIndex = view.trace.findIndex(
      ({ event, outcome }) =>
        event.kind === 'moviePointer' &&
        event.phase === 'down' &&
        event.spriteId === decorativeId &&
        outcome === 'handled',
    );
    expect(view.trace[traceIndex]).toMatchObject({ itemDelimiter: '|', inputState: observed });
    const source = {
      kind: 'captured',
      runId: started.id,
      snapshotId: paused.snapshotId,
      traceIndex,
    };
    const trials = path + '/behavior-trials';
    const selection = { kind: 'setFieldSelection', spriteId: decorativeId, start: 2, end: 11 };
    // Isolated trials reuse the observations but start with declared property values.
    const initialProperties = { picked: 0, label: '' };
    expect(await mcp(trials, 'POST', { source })).toMatchObject({
      result: {
        ok: true,
        itemDelimiter: '|',
        inputState: observed,
        initialProperties,
        properties: { picked: 2, label: 'blue box' },
        output: [{ text: '|blue box' }],
        effects: [selection],
      },
    });
    expect(await rest(trials, 'POST', { source, itemDelimiter: ',' })).toMatchObject({
      result: {
        ok: true,
        itemDelimiter: ',',
        initialProperties,
        properties: { picked: 1, label: 'B|blue box' },
        output: [{ text: ',B|blue box' }],
        effects: [
          { ...selection, start: 0 },
          { kind: 'setItemDelimiter', delimiter: '|' },
        ],
      },
    });
    const verified = await mcp<Run>(controls, 'POST', { kind: 'replay' });
    expect(verified.state?.behaviors).toEqual(view);
    expect(verified.lastReplay).toMatchObject({
      tick: paused.state!.tick,
      inputCount: paused.state!.inputs.length,
    });
    await rest(controls, 'POST', { kind: 'reset' });
    expect((await current()).itemDelimiter).toBe(',');
  } finally {
    await request.dispose();
  }
});

test('REST and MCP enforce movie clipboard settings across editable fields and replay', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { spriteId, decorativeId, definition } = fixture;
  const project = getStudioProject(graph)!;
  for (const id of [spriteId, decorativeId]) {
    const castId = project.sprites.find((s) => s.id === id)!.castId;
    project.cast.find((m) => m.id === castId)!.content = {
      kind: 'text',
      text: 'Hi',
      editable: true,
    };
  }
  definition.name = 'Clipboard switch';
  definition.source = `on primaryKey
  if event.phase == "down" and event.code == "Enter" then
    if editShortCutsEnabled() then
      set editShortCutsEnabled to false
    else
      set editShortCutsEnabled to true
    end if
  else
    pass
  end if
end`;
  project.behaviorInstances = [];
  project.movieBehaviors = [
    { id: randomUUID(), definitionId: definition.id, enabled: true, parameters: {} },
  ];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    await approveMovieSource(page, definition.id);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = '/diagrams/' + graph.diagram.id + '/studio';
    const original = await mcp<StudioDocument>(path);
    expect(original.capabilities.studioEditShortCuts).toBe(true);
    const started = await rest<Run>(
      path + '/runs',
      'POST',
      { baseVersion: original.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    const current = async () => (await rest<Run>(run)).state!.behaviors!;
    const press = async (target: string, key: string, code: string) => {
      const stroke = {
        kind: 'stage-key',
        spriteId: target,
        key,
        code,
        shift: false,
        ctrl: false,
        alt: false,
        meta: false,
        repeat: false,
      };
      await rest(controls, 'POST', { ...stroke, phase: 'down' });
      await mcp(controls, 'POST', { ...stroke, phase: 'up' });
    };
    const focus = { kind: 'stage-field', spriteId, action: 'focus', start: 0, end: 2 };
    const cut = { ...focus, action: 'cut' };
    const paste = { kind: 'stage-field', spriteId, action: 'insert', input: 'paste', text: 'OK' };
    await rest(controls, 'POST', { kind: 'play' });
    expect((await current()).editShortCutsEnabled).toBe(true);
    await rest(controls, 'POST', focus);
    await press(spriteId, 'Enter', 'Enter');
    await expect.poll(current).toMatchObject({ editShortCutsEnabled: false });
    for (const [target, send] of [
      [spriteId, rest],
      [decorativeId, mcp],
    ] as const) {
      await send(controls, 'POST', { ...focus, spriteId: target });
      await expect.poll(current).toMatchObject({ fields: { focus: target } });
      const before = (await current()).fields!;
      await send(
        controls,
        'POST',
        { ...cut, spriteId: target, observedRevision: before.revision },
        409,
      );
      await send(controls, 'POST', { ...paste, spriteId: target }, 409);
      await send(
        controls,
        'POST',
        { ...paste, spriteId: target, runs: [{ start: 0, end: 2, fontWeight: 'bold' }] },
        409,
      );
      expect((await current()).fields).toEqual(before);
    }
    await press(decorativeId, 'a', 'KeyA');
    await mcp(controls, 'POST', {
      ...paste,
      spriteId: decorativeId,
      input: 'composition',
      text: 'é',
    });
    await expect.poll(current).toMatchObject({
      editShortCutsEnabled: false,
      fields: {
        values: [
          { spriteId, text: 'Hi', start: 0, end: 2 },
          { spriteId: decorativeId, text: 'aé' },
        ],
      },
    });
    await press(decorativeId, 'Enter', 'Enter');
    await expect.poll(current).toMatchObject({ editShortCutsEnabled: true });
    await mcp(controls, 'POST', focus);
    await rest(controls, 'POST', cut);
    await expect
      .poll(current)
      .toMatchObject({ fields: { values: [{ text: '' }, { text: 'aé' }] } });
    await mcp(controls, 'POST', paste);
    await expect
      .poll(current)
      .toMatchObject({ fields: { values: [{ text: 'OK' }, { text: 'aé' }] } });
    const paused = await rest<Run>(controls, 'POST', { kind: 'pause' });
    const view = paused.state!.behaviors!;
    const traceIndex = view.trace.findIndex(
      ({ event, outcome, editShortCutsEnabled }) =>
        event.kind === 'primaryKey' &&
        event.code === 'Enter' &&
        outcome === 'handled' &&
        editShortCutsEnabled === false,
    );
    expect(traceIndex).toBeGreaterThanOrEqual(0);
    const source = {
      kind: 'captured',
      runId: started.id,
      snapshotId: paused.snapshotId,
      traceIndex,
    };
    const trials = path + '/behavior-trials';
    const proposed = (enabled: boolean) => ({
      result: {
        ok: true,
        editShortCutsEnabled: !enabled,
        effects: [{ kind: 'setEditShortCutsEnabled', enabled }],
      },
    });
    expect(await mcp(trials, 'POST', { source })).toMatchObject(proposed(true));
    expect(await rest(trials, 'POST', { source, editShortCutsEnabled: true })).toMatchObject(
      proposed(false),
    );
    expect(await mcp(trials, 'POST', { source, editShortCutsEnabled: false })).toMatchObject(
      proposed(true),
    );
    const verified = await mcp<Run>(controls, 'POST', { kind: 'replay' });
    expect(verified.state?.behaviors).toEqual(view);
    expect(verified.lastReplay).toMatchObject({
      tick: paused.state!.tick,
      inputCount: paused.state!.inputs.length,
    });
    await rest(controls, 'POST', { kind: 'reset' });
    expect(await current()).toMatchObject({
      editShortCutsEnabled: true,
      fields: { values: [{ text: 'Hi' }, { text: 'Hi' }] },
    });
  } finally {
    await request.dispose();
  }
});

test('REST and MCP lock one placement or the whole Cast field and replay the recorded editability', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { spriteId, decorativeId } = fixture;
  const project = getStudioProject(graph)!;
  const castId = project.sprites.find((s) => s.id === spriteId)!.castId;
  project.cast.find((member) => member.id === castId)!.content = {
    kind: 'text',
    text: 'Hi',
    editable: true,
  };
  project.sprites.find((s) => s.id === decorativeId)!.castId = castId;
  fixture.definition.source = proofSource;
  project.behaviorInstances = [{ ...fixture.binding, parameters: {} }];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    await approveScriptedStageSource(page, fixture);
    const rest = client(request, 'rest'),
      mcp = client(request, 'mcp');
    const path = '/diagrams/' + graph.diagram.id + '/studio';
    const original = await mcp<StudioDocument>(path);
    expect(original.capabilities.studioSpriteEditability).toBe(true);
    const patch = (editable: boolean | null) => ({
      type: 'sprite.update',
      spriteId,
      changes: { editable },
    });
    await rest(path + '/commands', 'POST', {
      baseVersion: original.baseVersion,
      actions: [patch(false)],
    });
    const saved = await mcp<StudioDocument>(path);
    expect(saved.project?.sprites.find((s) => s.id === spriteId)?.editable).toBe(false);
    const started = await mcp<Run>(
      path + '/runs',
      'POST',
      { baseVersion: saved.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id,
      controls = run + '/controls';
    const focus = { kind: 'stage-field', spriteId, action: 'focus', start: 0, end: 2 };
    const enter = {
      kind: 'stage-key',
      spriteId,
      key: 'Enter',
      code: 'Enter',
      phase: 'down',
      shift: true,
      ctrl: false,
      alt: false,
      meta: false,
      repeat: false,
    };
    await rest(controls, 'POST', { kind: 'play' });
    await rest(controls, 'POST', focus, 409);
    await mcp(controls, 'POST', enter, 409);
    await mcp(controls, 'POST', { kind: 'sprite-activate', spriteId });
    const field = page.locator(`[data-stage-text-field="${spriteId}"]`);
    await expect(field).toBeFocused();
    await mcp(controls, 'POST', focus);
    await rest(controls, 'POST', enter);
    await expect(field).toHaveCount(0);
    await mcp(controls, 'POST', { ...focus, spriteId: decorativeId }, 409);
    const paused = await rest<Run>(controls, 'POST', { kind: 'pause' });
    const state = paused.state!.behaviors!;
    expect(state.fields).toMatchObject({
      focus: 'score',
      values: [
        { spriteId, text: 'Hi', start: 0, end: 2, editable: false },
        { spriteId: decorativeId, text: 'Hi', start: 0, end: 0, editable: false },
      ],
    });
    const traceIndex = state.trace.findIndex(
      ({ event, outcome }) => event.kind === 'spriteActivated' && outcome === 'handled',
    );
    const source = {
      kind: 'captured',
      runId: started.id,
      snapshotId: paused.snapshotId,
      traceIndex,
    };
    const trials = path + '/behavior-trials';
    const sample = { spriteId, text: 'Hi', start: 0, end: 0, editable: false };
    expect(state.trace[traceIndex].fields?.values).toEqual([sample]);
    expect(await mcp(trials, 'POST', { source })).toMatchObject({
      result: {
        ok: true,
        effects: [
          { kind: 'setSpriteEditable', spriteId, editable: true },
          { kind: 'setFieldFocus', targetId: spriteId },
        ],
      },
    });
    expect(
      await rest(trials, 'POST', {
        source,
        fields: { focus: 'score', values: [{ ...sample, editable: true }] },
      }),
    ).toMatchObject({ result: { ok: true, effects: [] } });
    expect((await mcp<Run>(controls, 'POST', { kind: 'replay' })).state?.behaviors?.fields).toEqual(
      state.fields,
    );
    expect(
      (await rest<StudioDocument>(path)).project?.cast.find((item) => item.id === castId)?.content,
    ).toMatchObject({ editable: true });
  } finally {
    await request.dispose();
  }
});

test('REST and MCP inspect styled selections and try a replacement without altering Stage', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const {
    spriteId,
    envelope: { graph },
  } = fixture;
  const project = getStudioProject(graph)!;
  const castId = project.sprites.find((item) => item.id === spriteId)!.castId;
  const style = { color: '#156655', fontSizePx: 12.5 };
  const runs = [
    { start: 2, end: 7, fontWeight: 'bold' },
    { start: 8, end: 15, fontStyle: 'italic' },
  ] as const;
  const text = 'A quiet morning';
  project.cast.find((member) => member.id === castId)!.content = {
    kind: 'text',
    editable: true,
    text,
    style,
    runs,
  };
  // spriteEntered runs at the start of a Score span.
  project.spans.push({
    id: randomUUID(),
    channelId: project.channels[0].id,
    spriteId,
    firstFrame: 0,
    endFrame: 30,
  });
  fixture.definition.source = `${headlineSource}

on spriteActivated
  set fieldHTML of sprite to "<b>Ready</b>"
  set fieldHTML of sprite to fieldHTML(event.spriteId)
  set fieldRTF of sprite to fieldRTF(event.spriteId)
end`;
  project.behaviorInstances = [{ ...fixture.binding, parameters: {} }];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    await approveScriptedStageSource(page, fixture);
    const rest = client(request, 'rest'),
      mcp = client(request, 'mcp');
    const path = '/diagrams/' + graph.diagram.id + '/studio';
    const { baseVersion, capabilities } = await rest<StudioDocument>(path);
    expect(capabilities.studioTextRuns).toBe(true);
    expect(capabilities.studioFieldFormats).toBe(true);
    const trials = path + '/behavior-trials';
    const formats = {
      source: { kind: 'saved', baseVersion, scope: 'sprite', definitionId: fixture.definition.id },
      event: {
        kind: 'spriteActivated',
        spriteId,
        sceneId: fixture.sceneId,
        spanId: '',
        frame: 0,
        tick: 0,
        arrivalOrdinal: 1,
        input: 'keyboard',
      },
    };
    const formatted = {
      spriteId,
      text: 'Go 🪐\n',
      runs: [{ start: 0, end: 2, fontWeight: 'bold', link: 'Details' }],
    };
    const input = {
      ...formats,
      fields: { focus: 'score', values: [{ ...formatted, start: 0, end: 2 }] },
    };
    const converted = await rest(trials, 'POST', input);
    expect(await mcp(trials, 'POST', input)).toEqual(converted);
    // Both readers see the entry field, even after the proposed HTML replacement.
    expect(converted).toMatchObject({
      result: {
        ok: true,
        effects: [
          {
            kind: 'setFieldText',
            spriteId,
            text: 'Ready',
            runs: [{ start: 0, end: 5, fontWeight: 'bold' }],
          },
          { kind: 'setFieldText', ...formatted },
          { kind: 'setFieldText', ...formatted },
        ],
      },
    });
    const plainTrial = (text: string) => ({
      ...formats,
      fields: { focus: 'score', values: [{ spriteId, text, start: 0, end: 0 }] },
    });
    const plain = await rest<{ result: { effects: object[] } }>(
      trials,
      'POST',
      plainTrial('Plain'),
    );
    const replacement = {
      kind: 'setFieldText',
      spriteId,
      text: 'Plain',
      line: expect.any(Number),
      column: expect.any(Number),
    };
    expect(plain.result.effects.slice(1)).toEqual([replacement, replacement]);
    expect(await mcp(trials, 'POST', plainTrial('&'.repeat(16_384)))).toMatchObject({
      result: { ok: false, stage: 'evaluate', diagnostic: { code: 'limit' } },
    });

    const started = await mcp<Run>(
      path + '/runs',
      'POST',
      { baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id,
      controls = run + '/controls';
    await rest(controls, 'POST', { kind: 'play' });
    const sample = { spriteId, text, start: 2, end: 7, style, runs };
    await expect
      .poll(async () => (await rest<Run>(run)).state?.behaviors?.fields?.values)
      .toEqual([sample]);
    const enter = {
      kind: 'stage-key',
      spriteId,
      key: 'Enter',
      code: 'Enter',
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      repeat: false,
    };
    await mcp(controls, 'POST', { ...enter, phase: 'down' });
    await rest(controls, 'POST', { ...enter, phase: 'up' });
    const field = page.locator(`[data-stage-text-field="${spriteId}"]`);
    await expect(field).toHaveText('A bright morning');
    await rest(controls, 'POST', { kind: 'pause' });
    const paused = await mcp<Run>(run);
    const state = paused.state!.behaviors!;
    expect(state.fields?.values).toEqual([
      {
        ...sample,
        text: 'A bright morning',
        end: 8,
        runs: [
          { ...runs[0], end: 8 },
          { ...runs[1], start: 9, end: 16 },
        ],
      },
    ]);
    expect(state.instanceProperties[0].values).toMatchObject({
      lastWord: 'quiet',
      lastWeight: 'bold',
    });
    const traceIndex = state.trace.findIndex(
      ({ event, outcome }) =>
        event.kind === 'spriteKey' && event.phase === 'down' && outcome === 'handled',
    );
    expect(state.trace[traceIndex].fields?.values).toEqual([sample]);
    const source = {
      kind: 'captured',
      runId: started.id,
      snapshotId: paused.snapshotId,
      traceIndex,
    };
    expect(await mcp(trials, 'POST', { source })).toMatchObject({
      result: {
        ok: true,
        properties: { lastWord: 'quiet', lastWeight: 'bold' },
        effects: [
          { kind: 'setSelectedText', text: 'bright', spriteId },
          { kind: 'setFieldSelection', start: 2, end: 8, spriteId },
        ],
      },
    });
    const trial = (override: object) => ({
      source,
      fields: { focus: spriteId, values: [{ ...sample, ...override }] },
    });
    expect(await rest(trials, 'POST', trial({ start: 0 }))).toMatchObject({
      result: { ok: true, properties: { lastWord: 'A quiet', lastWeight: 'mixed' } },
    });
    expect(
      await mcp(trials, 'POST', trial({ runs: [runs[0], { ...runs[1], start: 6 }] })),
    ).toMatchObject({ result: { ok: false, stage: 'parameters', path: 'fields' } });
    expect(
      (await rest<Run>(controls, 'POST', { kind: 'replay' })).state?.behaviors?.fields,
    ).toEqual(state.fields);
    const doc = await rest<StudioDocument>(path);
    expect(doc.project?.cast.find((item) => item.id === castId)?.content).toMatchObject({
      text,
      runs,
    });
  } finally {
    await request.dispose();
  }
});

function playerProperties(score: number, firstRound = score) {
  return {
    player: {
      kind: 'propList',
      ordered: false,
      entries: [
        { key: { type: 'symbol', value: 'name' }, item: { type: 'text', value: 'Johan' } },
        { key: { type: 'symbol', value: 'score' }, item: { type: 'number', value: score } },
        {
          key: { type: 'symbol', value: 'rounds' },
          item: {
            type: 'list',
            value: {
              kind: 'list',
              ordered: false,
              entries: [
                { item: { type: 'number', value: firstRound } },
                { item: { type: 'text', value: 'two' } },
              ],
            },
          },
        },
      ],
    },
  };
}

for (const scenario of [
  {
    title: 'REST and MCP keep sorted symbol lists across clicks and replay',
    capability: 'studioListCommands',
    source: `property words as list of symbol = []
on spriteActivated
  if count(words) == 0 then
    append words, #red
    words.addAt(1, #blue)
    sort words
  else
    add words, #green
  end if
  put words
end`,
    initial: { words: [] },
    first: { words: { sorted: ['blue', 'red'] } },
    second: { words: { sorted: ['blue', 'green', 'red'] } },
    output: '[#blue,#red]',
  },
  {
    title: 'REST and MCP preserve nested property lists across clicks and replay',
    capability: 'studioPropertyLists',
    source: `property player as propList = [#name:"Johan", #score:0, #rounds:[1,"two"]]
on spriteActivated
  player.score = player.score + 5
  player.rounds[1] = player.score
  put player
end`,
    initial: playerProperties(0, 1),
    first: playerProperties(5),
    second: playerProperties(10),
    output: '[#name:"Johan",#score:5,#rounds:[5,"two"]]',
  },
] as const) {
  test(scenario.title, async ({ page, playwright }) => {
    const bridge = new URL(bridgeOrigin!);
    const fixture = scriptedStageFixture();
    const { spriteId, definition } = fixture;
    const { graph } = fixture.envelope;
    const project = getStudioProject(graph)!;
    definition.source = scenario.source;
    project.behaviorInstances = [{ ...fixture.binding, parameters: {} }];
    await openScriptedStage(page, fixture);
    const request = await playwright.request.newContext({
      baseURL: bridge.origin,
      extraHTTPHeaders: { Origin: new URL(page.url()).origin },
    });
    try {
      await bridgeAccess(page, request, 'write', bridge);
      await approveScriptedStageSource(page, fixture);
      const rest = client(request, 'rest');
      const mcp = client(request, 'mcp');
      const path = '/diagrams/' + graph.diagram.id + '/studio';
      const { capabilities, baseVersion } = await rest<StudioDocument>(path);
      expect(capabilities[scenario.capability]).toBe(true);
      expect((await mcp<StudioDocument>(path)).capabilities[scenario.capability]).toBe(true);
      const started = await mcp<Run>(
        path + '/runs',
        'POST',
        { baseVersion, durationSeconds: 60 },
        201,
      );
      const run = path + '/runs/' + started.id;
      const controls = run + '/controls';
      const activate = { kind: 'sprite-activate', spriteId };
      const { initial, first, second } = scenario;
      const current = async () =>
        (await rest<Run>(run)).state?.behaviors?.instanceProperties[0]?.values;
      await rest(controls, 'POST', { kind: 'play' });
      await expect.poll(current).toEqual(initial);
      await mcp(controls, 'POST', activate);
      await expect.poll(current).toEqual(first);
      await rest(controls, 'POST', activate);
      await expect.poll(current).toEqual(second);
      const paused = await mcp<Run>(controls, 'POST', { kind: 'pause' });
      const behavior = paused.state!.behaviors!;
      expect(behavior.instanceProperties[0].values).toEqual(second);
      const indices = behavior.trace.flatMap(({ event, outcome }, i) =>
        event.kind === 'spriteActivated' && outcome === 'handled' ? [i] : [],
      );
      expect(indices).toHaveLength(2);
      // A captured trial uses the saved event, but starts with declared properties.
      const source = {
        kind: 'captured',
        runId: started.id,
        snapshotId: paused.snapshotId,
        traceIndex: indices[1],
      };
      const trials = path + '/behavior-trials';
      const trial = await rest(trials, 'POST', { source });
      expect(await mcp(trials, 'POST', { source })).toEqual(trial);
      expect(trial).toMatchObject({
        result: {
          ok: true,
          initialProperties: initial,
          properties: first,
          output: [{ text: scenario.output }],
          effects: [],
        },
      });
      await expect.poll(current).toEqual(second);
      expect((await mcp<Run>(controls, 'POST', { kind: 'replay' })).state?.behaviors).toEqual(
        behavior,
      );
    } finally {
      await request.dispose();
    }
  });
}

test('REST and MCP preserve linked text across chunk edits and replay', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { spriteId, definition } = fixture;
  const { graph } = fixture.envelope;
  const project = getStudioProject(graph)!;
  const castId = project.sprites.find((s) => s.id === spriteId)!.castId;
  // The repeated word makes plain-text diffing ambiguous. Only the second link survives.
  const style = { color: '#156655' };
  const heading = { start: 0, end: 2, fontWeight: 'bold' } as const;
  const link = { start: 6, end: 8, fontStyle: 'italic', link: 'Details' } as const;
  const original = {
    kind: 'text',
    editable: false,
    text: '🪐\nGo Go',
    style,
    runs: [heading, { start: 3, end: 5, link: 'Intro' }, link],
  } as const;
  project.cast.find((member) => member.id === castId)!.content = original;
  definition.source = `on spriteActivated
  local caption as text = line 2 of fieldText(event.spriteId)
  delete word 99 of fieldText(event.spriteId)
  if caption == "Go Go" then
    delete fieldText(event.spriteId).line[2].char[1..3]
  end if
  if caption == "Go" then
    put "Open" into word 2 of fieldText(event.spriteId)
  end if
  if caption == "Open" then
    put "!" after word 2 of fieldText(event.spriteId)
  end if
  if caption == "Open!" then
    put "Plain" into fieldText(event.spriteId)
  end if
end`;
  project.behaviorInstances = [{ ...fixture.binding, parameters: {} }];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    await approveScriptedStageSource(page, fixture);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = '/diagrams/' + graph.diagram.id + '/studio';
    const { capabilities, baseVersion } = await mcp<StudioDocument>(path);
    expect(capabilities.studioRichTextChunks).toBe(true);
    const started = await rest<Run>(
      path + '/runs',
      'POST',
      { baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    const current = async () => (await rest<Run>(run)).state?.behaviors?.fields?.values;
    const edits = [
      ...['🪐\nGo', '🪐\nOpen', '🪐\nOpen!'].map((text) => ({
        text,
        runs: [heading, { ...link, start: 3, end: text.length }],
      })),
      { text: 'Plain' },
    ];
    await rest(controls, 'POST', { kind: 'play' });
    await expect.poll(current).toMatchObject([{ text: original.text, runs: original.runs }]);
    for (const edit of edits) {
      await mcp(controls, 'POST', { kind: 'sprite-activate', spriteId });
      const caret = edit.text.length;
      await expect
        .poll(current)
        .toEqual([{ spriteId, editable: false, style, start: caret, end: caret, ...edit }]);
    }
    const paused = await rest<Run>(controls, 'POST', { kind: 'pause' });
    const indices = paused.state!.behaviors!.trace.flatMap(({ event, outcome }, i) =>
      event.kind === 'spriteActivated' && outcome === 'handled' ? [i] : [],
    );
    expect(indices).toHaveLength(edits.length);
    const trials = path + '/behavior-trials';
    for (const [i, traceIndex] of indices.entries()) {
      const source = {
        kind: 'captured',
        runId: started.id,
        snapshotId: paused.snapshotId,
        traceIndex,
      };
      const trial = await rest<{ result: { ok: boolean; effects: object[] } }>(trials, 'POST', {
        source,
      });
      expect(await mcp(trials, 'POST', { source })).toEqual(trial);
      expect(trial.result.ok).toBe(true);
      // The missing word produces no edit. Each partial edit carries exact UTF-16 runs.
      expect(trial.result.effects).toEqual([
        {
          kind: 'setFieldText',
          spriteId,
          ...edits[i],
          line: expect.any(Number),
          column: expect.any(Number),
        },
      ]);
    }
    expect((await mcp<Run>(controls, 'POST', { kind: 'replay' })).state?.behaviors).toEqual(
      paused.state!.behaviors,
    );
    const doc = await rest<StudioDocument>(path);
    expect(doc.project?.cast.find((item) => item.id === castId)?.content).toEqual(original);
  } finally {
    await request.dispose();
  }
});

test('Studio, REST and MCP preserve keyboard holds on Stage across releases, focus changes and trials', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { spriteId } = fixture;
  const project = getStudioProject(graph)!;
  fixture.definition.source = `on spriteKey
  if event.phase == "down" then
    set opacity of sprite to 60
    if keyPressed("KeyB") and keyPressed(0) and keyPressed("a") and the keyPressed == "b" then
      set opacity of sprite to 50
    end if
    if event.repeat then
      set opacity of sprite to 45
    end if
    if event.code == "NumpadEnter" and the keyCode == 76 and event.meta then
      set opacity of sprite to 80
    end if
  end if
  if event.phase == "up" then
    if keyPressed("b") and the keyCode == 11 and lastKeyCode() == "KeyB" then
      set opacity of sprite to 35
    else
      set opacity of sprite to 95
    end if
  end if
end`;
  project.behaviorInstances = [{ ...fixture.binding, parameters: {} }];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = '/diagrams/' + graph.diagram.id + '/studio';
    await bridgeAccess(page, request, 'write', bridge);
    await approveScriptedStageSource(page, fixture);
    const original = await mcp<StudioDocument>(path);
    expect(original.capabilities.studioKeyboardEvents).toBe(true);
    expect(original.capabilities.studioLingoKeys).toBe(true);
    expect(original.capabilities.studioLingoLoops).toBe(true);
    const started = await rest<Run>(
      path + '/runs',
      'POST',
      { baseVersion: original.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    const input = {
      kind: 'stage-key',
      spriteId,
      phase: 'down',
      key: 'Enter',
      code: 'NumpadEnter',
      shift: false,
      ctrl: false,
      alt: false,
      meta: true,
      repeat: false,
    };
    await rest(controls, 'POST', input, 409);
    await mcp(controls, 'POST', { kind: 'play' });
    const target = page.locator(`[data-stage-key-target="${spriteId}"]`);
    await expect(target).toBeVisible();
    for (const invalid of [
      { spriteId: fixture.decorativeId },
      { key: 'word' },
      { code: 'invalid' },
      { phase: 'hold' },
      { phase: 'up', repeat: true },
      { phase: 'cancel' },
      { alt: 1 },
      { x: 1 },
    ]) {
      await rest(controls, 'POST', { ...input, ...invalid }, 422);
    }
    await mcp(controls, 'POST', { ...input, phase: 'up' }, 409);
    const { operationId } = await mcp<{ operationId: string }>('/operations', 'POST', {}, 201);
    const down = await mcp<Run>(controls, 'POST', input, 200, operationId);
    expect(down.acceptedActivationTick).toBeGreaterThan(0);
    await expect(target).toHaveCSS('opacity', '0.8');
    expect(
      (await rest<Run>(controls, 'POST', input, 200, operationId)).acceptedActivationTick,
    ).toBe(down.acceptedActivationTick);
    await rest(controls, 'POST', input, 409);
    await rest(controls, 'POST', { ...input, phase: 'up', meta: false });
    await expect(target).toHaveCSS('opacity', '0.95');

    await target.click();
    await expect(target).toBeFocused();
    // Send a workspace shortcut without letting the browser consume its own search command.
    for (const { key, code, ...flags } of [
      { key: 'k', code: 'KeyK', ctrlKey: true },
      { key: 'F8', code: 'F8', altKey: true, shiftKey: true },
      { key: 'Enter', code: 'Enter' },
    ]) {
      await target.dispatchEvent('keydown', { key, code, ...flags });
      await expect(target).toHaveCSS('opacity', '0.6');
      await expect(target).toBeFocused();
      await target.dispatchEvent('keyup', { key, code, ...flags });
      await expect(target).toHaveCSS('opacity', '0.95');
    }
    await page.keyboard.down('a');
    await expect(target).toHaveCSS('opacity', '0.6');
    await page.keyboard.down('b');
    await expect(target).toHaveCSS('opacity', '0.5');
    const chord = {
      heldCodes: ['KeyA', 'KeyB'],
      heldKeys: ['a', 'b'],
      lastCode: 'KeyB',
      lastKey: 'b',
    };
    expect((await mcp<Run>(run)).state?.behaviors?.keyboard).toEqual(chord);
    await page.keyboard.down('b');
    await expect(target).toHaveCSS('opacity', '0.45');
    await page.keyboard.up('a');
    await expect(target).toHaveCSS('opacity', '0.35');
    const held = { heldCodes: ['KeyB'], lastKey: 'b', lastCode: 'KeyB' };
    expect((await mcp<Run>(run)).state?.behaviors?.keyboard).toEqual(held);
    await page.getByRole('button', { name: 'Window', exact: true }).click();
    await page.keyboard.up('b');
    await expect
      .poll(async () => (await rest<Run>(run)).state?.behaviors?.keyboard)
      .toEqual({ ...held, heldCodes: [] });
    await page.getByRole('button', { name: 'Open Behavior diagnostics', exact: true }).click();
    const panel = page.getByRole('region', { name: 'Behavior diagnostics panel', exact: true });
    await panel.getByRole('combobox', { name: 'Key phase', exact: true }).selectOption('up');
    await panel
      .locator('[data-key-phase="up"][data-outcome="handled"]')
      .filter({ hasText: '(KeyA)' })
      .getByRole('button', { name: 'Use event in trial' })
      .click();
    const codes = panel.getByLabel('Held codes', { exact: true });
    await expect(codes).toHaveValue('KeyB');
    await codes.fill('KeyZ KeyB');
    await panel.getByLabel('Value for KeyZ', { exact: true }).fill('y');
    await panel.getByRole('button', { name: 'Run isolated trial', exact: true }).click();
    await expect(panel.getByRole('list', { name: 'Proposed effects' })).toContainText(
      '"percent": 35',
    );
    await codes.fill('');
    await codes.pressSequentially('KeyZ');
    await panel.getByRole('button', { name: 'Run isolated trial', exact: true }).click();
    await expect(panel.getByRole('list', { name: 'Proposed effects' })).toContainText(
      '"percent": 95',
    );
    await expect(target).toHaveCSS('opacity', '0.35');
    await mcp(controls, 'POST', { kind: 'pause' });
    const paused = await rest<Run>(run);
    const state = paused.state!;
    expect(state.score.position).toEqual({ sceneId: fixture.sceneId, frame: 0 });
    const keys = state.inputs.flatMap(({ intent }) =>
      intent.kind === 'stage-key' ? [intent] : [],
    );
    expect(keys[2]).toMatchObject({ code: 'KeyK', ctrl: true });
    expect(keys[4]).toMatchObject({ code: 'F8', alt: true, shift: true });
    expect(keys.map((intent) => [intent.phase, intent.code, intent.repeat])).toEqual([
      ['down', 'NumpadEnter', false],
      ['up', 'NumpadEnter', false],
      ['down', 'KeyK', false],
      ['up', 'KeyK', false],
      ['down', 'F8', false],
      ['up', 'F8', false],
      ['down', 'Enter', false],
      ['up', 'Enter', false],
      ['down', 'KeyA', false],
      ['down', 'KeyB', false],
      ['down', 'KeyB', true],
      ['up', 'KeyA', false],
      ['cancel', '', false],
    ]);
    const trace = state.behaviors!.trace;
    const traceIndex = trace.findIndex(
      ({ event, outcome }) =>
        event.kind === 'spriteKey' &&
        event.code === 'KeyA' &&
        event.phase === 'up' &&
        outcome === 'handled',
    );
    expect(trace[traceIndex]).toMatchObject({ keyboard: held });
    const source = {
      kind: 'captured',
      runId: started.id,
      snapshotId: paused.snapshotId,
      traceIndex,
    };
    const trials = path + '/behavior-trials';
    const chordSource = {
      ...source,
      traceIndex: trace.findIndex(
        ({ event, outcome }) =>
          event.kind === 'spriteKey' &&
          event.code === 'KeyB' &&
          event.phase === 'down' &&
          !event.repeat &&
          outcome === 'handled',
      ),
    };
    expect(await rest(trials, 'POST', { source: chordSource })).toMatchObject({
      result: {
        ok: true,
        keyboard: chord,
        effects: [
          { kind: 'setSpriteOpacity', percent: 60 },
          { kind: 'setSpriteOpacity', percent: 50 },
        ],
      },
    });
    const remapped = { ...chord, heldKeys: ['q', 'b'] };
    expect(await mcp(trials, 'POST', { source: chordSource, keyboard: remapped })).toMatchObject({
      result: {
        ok: true,
        keyboard: remapped,
        effects: [{ kind: 'setSpriteOpacity', percent: 60 }],
      },
    });
    expect(await mcp(trials, 'POST', { source })).toMatchObject({
      result: { ok: true, keyboard: held, effects: [{ kind: 'setSpriteOpacity', percent: 35 }] },
    });
    expect(
      await rest(trials, 'POST', { source, keyboard: { ...held, heldCodes: [] } }),
    ).toMatchObject({ result: { ok: true, effects: [{ kind: 'setSpriteOpacity', percent: 95 }] } });
    expect(
      await mcp(trials, 'POST', { source, keyboard: { ...held, heldCodes: ['KeyA'] } }),
    ).toMatchObject({ result: { ok: false, stage: 'parameters', path: 'keyboard.heldCodes' } });
    const replay = await rest<Run>(controls, 'POST', { kind: 'replay' });
    expect(replay.lastReplay).toMatchObject({ tick: state.tick, inputCount: state.inputs.length });
    expect(replay.state?.behaviors).toEqual(state.behaviors);
    await rest(controls, 'POST', { kind: 'reset' });
    expect((await rest<Run>(run)).state?.behaviors?.keyboard).toEqual({
      heldCodes: [],
      lastKey: '',
      lastCode: '',
    });
  } finally {
    await request.dispose();
  }
});

async function approveMovieSource(page: Page, definitionId: string) {
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Open Code', exact: true }).click();
  const code = page.getByRole('region', { name: 'Code panel', exact: true });
  await code.getByRole('combobox', { name: 'Code scope' }).selectOption('movie');
  const editor = code.getByRole('region', { name: 'Movie Behaviors', exact: true });
  await editor
    .getByRole('combobox', { name: 'Saved Behavior', exact: true })
    .selectOption(definitionId);
  await editor.getByRole('button', { name: 'Review saved source', exact: true }).click();
  await editor.getByRole('button', { name: 'Allow saved source', exact: true }).click();
}

test('REST and MCP run the documented Director loops and enforce the per-loop limit', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { definition } = fixture;
  const project = getStudioProject(graph)!;
  const guide = (await readFile('../docs/STUDIO_DEV_MCP.md', 'utf8'))
    .split('### Try Director loops')[1]
    .split('### Sort a list of symbols')[0];
  definition.name = 'Director loops';
  definition.source = guide.split('```text\n')[1].split('\n```')[0];
  project.behaviorInstances = [];
  project.movieBehaviors = [
    { id: randomUUID(), definitionId: definition.id, enabled: true, parameters: {} },
  ];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'read', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = '/diagrams/' + graph.diagram.id + '/studio';
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioLingoLoops).toBe(true);
    expect((await mcp<StudioDocument>(path)).capabilities.studioLingoLoops).toBe(true);
    const trials = path + '/behavior-trials';
    const event = JSON.parse(guide.split('```json\n')[1].split('\n```')[0]);
    const source = {
      kind: 'saved',
      baseVersion: initial.baseVersion,
      definitionId: definition.id,
      scope: 'movie',
    };
    for (const passes of [undefined, 32, 33]) {
      const body = {
        source,
        event,
        ...(passes !== undefined && { parameters: { passes } }),
      };
      const trial = await rest<{ result: unknown }>(trials, 'POST', body);
      expect(await mcp(trials, 'POST', body)).toEqual(trial);
      if (passes === 33) {
        expect(trial.result).toMatchObject({
          ok: false,
          stage: 'evaluate',
          diagnostic: { code: 'limit', line: 20 },
        });
      } else {
        expect(trial.result).toMatchObject({
          ok: true,
          output: ['1', '2', '3', '1', '15', String(passes ?? 3)].map((text) => ({ text })),
          effects: [],
        });
      }
    }
    expect(await rest<StudioDocument>(path)).toEqual(initial);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP inspect globals and function locals in an isolated trial', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { definition } = fixture;
  const project = getStudioProject(graph)!;
  const help = await readFile('../hugo/content/help/visual-nerve-script.md', 'utf8');
  definition.name = 'Inspect variables';
  definition.source = help
    .split('<!-- vn-script: show-variables v4 -->')[1]
    .split('```text\n')[1]
    .split('\n```')[0];
  project.behaviorInstances = [];
  project.movieBehaviors = [
    { id: randomUUID(), definitionId: definition.id, enabled: true, parameters: {} },
  ];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'read', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = '/diagrams/' + graph.diagram.id + '/studio';
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioShowVariables).toBe(true);
    expect((await mcp<StudioDocument>(path)).capabilities.studioShowVariables).toBe(true);
    const guide = await readFile('../docs/STUDIO_DEV_MCP.md', 'utf8');
    const [, event, output] = guide
      .split('### Inspect variables in a trial')[1]
      .split('### Trace one handler')[0]
      .split('```json\n');
    const body = {
      source: {
        kind: 'saved',
        baseVersion: initial.baseVersion,
        definitionId: definition.id,
        scope: 'movie',
      },
      event: JSON.parse(event.split('\n```')[0]),
    };
    const trials = path + '/behavior-trials';
    const trial = await rest<{ source: { source: string }; result: { output: unknown[] } }>(
      trials,
      'POST',
      body,
    );
    expect(await mcp(trials, 'POST', body)).toEqual(trial);
    expect(trial.source.source).toContain('set answer to visit * 5');
    expect(trial.source.source).toContain('set total to score + points(3)');
    expect(trial.result).toMatchObject({
      ok: true,
      initialGlobals: { score: 5 },
      globals: { score: 5 },
      effects: [],
    });
    expect(trial.result.output).toEqual(JSON.parse(output.split('\n```')[0]));
    expect(await rest<StudioDocument>(path)).toEqual(initial);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP reproduce captured script tracing without exposing live logs', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { definition } = fixture;
  const project = getStudioProject(graph)!;
  definition.name = 'Trace the opening';
  definition.source = `on startMovie
  the traceLogFile = "Run.txt"
  the trace = TRUE
  put 7
  the trace = FALSE
  the traceLogFile = EMPTY
  the traceLoad = 2
end`;
  project.behaviorInstances = [];
  project.movieBehaviors = [
    { id: randomUUID(), definitionId: definition.id, enabled: true, parameters: {} },
  ];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = '/diagrams/' + graph.diagram.id + '/studio';
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioScriptTrace).toBe(true);
    expect((await mcp<StudioDocument>(path)).capabilities.studioScriptTrace).toBe(true);
    await approveMovieSource(page, definition.id);
    const started = await rest<Run>(
      path + '/runs',
      'POST',
      { baseVersion: initial.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    const traceSettings = { trace: false, traceLoad: 0, traceLogFile: '' };
    const nextTraceSettings = { ...traceSettings, traceLoad: 2 };
    await mcp(controls, 'POST', { kind: 'play' });
    await expect
      .poll(async () => (await rest<Run>(run)).state?.behaviors?.traceSettings)
      .toEqual(nextTraceSettings);
    const paused = await rest<Run>(controls, 'POST', { kind: 'pause' });
    const behavior = paused.state!.behaviors!;
    expect((await mcp<Run>(run)).state?.behaviors).toEqual(behavior);
    const traceIndex = behavior.trace.findIndex(
      (row) => row.outcome === 'handled' && row.event.kind === 'movieStarted',
    );
    expect(traceIndex).toBeGreaterThanOrEqual(0);
    expect(behavior.trace[traceIndex]).toMatchObject({ traceSettings });
    // The local log name was cleared before the movie yielded. Only the settings
    // and event trace are public, including when a client replays the run.
    expect(behavior).not.toHaveProperty('output');
    expect(JSON.stringify(behavior)).not.toMatch(
      /Run\.txt|put 7|"category":"statement"|"logFile":/,
    );
    const source = {
      kind: 'captured',
      runId: started.id,
      snapshotId: paused.snapshotId,
      traceIndex,
    };
    const trials = path + '/behavior-trials';
    const trial = await rest<{ result: { output: unknown[] } }>(trials, 'POST', { source });
    expect(await mcp(trials, 'POST', { source })).toEqual(trial);
    expect(trial.result).toMatchObject({ ok: true, traceSettings, nextTraceSettings, effects: [] });
    const output = [
      { line: 4, column: 3, text: 'put 7', category: 'statement', logFile: 'Run.txt' },
      { line: 4, column: 3, text: '7', logFile: 'Run.txt' },
      { line: 5, column: 3, text: 'the trace = FALSE', category: 'statement', logFile: 'Run.txt' },
    ];
    expect(trial.result.output).toEqual(output);
    const override = {
      source,
      traceSettings: { trace: true, traceLoad: 1, traceLogFile: 'Trial.txt' },
    };
    const repeated = await mcp(trials, 'POST', override);
    expect(await rest(trials, 'POST', override)).toEqual(repeated);
    expect(repeated).toMatchObject({
      result: {
        ok: true,
        traceSettings: override.traceSettings,
        nextTraceSettings,
        effects: [],
        output: [
          { text: 'the traceLogFile = "Run.txt"', category: 'statement', logFile: 'Trial.txt' },
          { text: 'the trace = TRUE', category: 'statement', logFile: 'Run.txt' },
          ...output,
        ],
      },
    });
    const invalid = { source, traceSettings: { ...traceSettings, traceLogFile: 'bad\nname' } };
    expect(await rest(trials, 'POST', invalid)).toMatchObject({
      result: { ok: false, stage: 'parameters', path: 'traceSettings' },
    });
    expect((await rest<Run>(run)).state?.behaviors).toEqual(behavior);
    const replay = await mcp<Run>(controls, 'POST', { kind: 'replay' });
    expect(replay.state?.behaviors).toEqual(behavior);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP switch named primary pointer and key scripts and replay a captured trial', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const project = getStudioProject(graph)!;
  const definition = {
    ...fixture.definition,
    name: 'Movie input',
    source: `property route as text = ""
on startMovie
  set mouseDownScript to "P"
  set mouseUpScript to "R"
  set keyDownScript to "K"
  set keyUpScript to "U"
end
on primaryPointer "P"
  set route to concat(route, event.handler)
  set mouseDownScript to ""
  pass
end
on primaryPointer "R"
  set route to concat(route, event.handler)
  set mouseUpScript to "primaryPointer"
end
on primaryPointer
  if event.phase == "up" then
    set route to concat(route, "r")
  end if
end
on moviePointer
  if event.phase == "down" then
    set route to concat(route, "p")
  end if
end
on primaryKey "K"
  set route to concat(route, event.handler)
  set keyDownScript to ""
end
on primaryKey "U"
  set route to concat(route, event.handler)
  set keyUpScript to ""
  flushInputEvents()
  pass
end
on movieKey
  set route to concat(route, event.phase)
end`,
  };
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  project.behaviorInstances = [];
  project.movieBehaviors = [
    { id: randomUUID(), definitionId: definition.id, enabled: true, parameters: {} },
  ];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const initial = await mcp<StudioDocument>(path);
    expect(initial.capabilities.studioPrimaryScripts).toBe(true);
    await approveMovieSource(page, definition.id);
    const started = await rest<Run>(
      path + '/runs',
      'POST',
      { baseVersion: initial.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    const current = async () => (await rest<Run>(run)).state?.behaviors;
    await mcp(controls, 'POST', { kind: 'hold' });
    await rest(controls, 'POST', { kind: 'play' });
    await expect.poll(current).toMatchObject({
      primaryScripts: {
        mouseDownScript: 'P',
        mouseUpScript: 'R',
        keyDownScript: 'K',
        keyUpScript: 'U',
      },
    });
    const flags = { spriteId: '', shift: false, ctrl: false, alt: false, meta: false };
    const pointer = {
      ...flags,
      kind: 'stage-pointer',
      pointerType: 'mouse',
      button: 'primary',
      x: 10,
      y: 15,
    };
    const key = { ...flags, kind: 'stage-key', key: 'a', code: 'KeyA', repeat: false };
    for (const phase of ['upOutside', 'up']) {
      await mcp(controls, 'POST', { ...pointer, phase: 'down' });
      await rest(controls, 'POST', { ...pointer, phase });
    }
    await expect.poll(current).toMatchObject({
      primaryScripts: {
        mouseDownScript: '',
        mouseUpScript: 'primaryPointer',
        keyDownScript: 'K',
        keyUpScript: 'U',
      },
      instanceProperties: [{ values: { route: 'PpRpr' } }],
    });
    for (let i = 0; i < 2; i++) {
      await rest(controls, 'POST', { ...key, phase: 'down' });
      await mcp(controls, 'POST', { ...key, phase: 'up' });
      if (!i)
        await expect
          .poll(current)
          .toMatchObject({ instanceProperties: [{ values: { route: 'PpRprKUup' } }] });
    }
    await expect.poll(current).toMatchObject({
      primaryScripts: {
        mouseDownScript: '',
        mouseUpScript: 'primaryPointer',
        keyDownScript: '',
        keyUpScript: '',
      },
      instanceProperties: [{ values: { route: 'PpRprKUupdownup' } }],
    });
    await rest(controls, 'POST', { kind: 'pause' });
    const paused = await mcp<Run>(run);
    const view = paused.state!.behaviors!;
    const captured = (kind: 'primaryKey' | 'primaryPointer', phase: 'down' | 'up') => ({
      kind: 'captured',
      runId: started.id,
      snapshotId: paused.snapshotId,
      traceIndex: view.trace.findIndex(
        ({ event, outcome }) =>
          event.kind === kind && event.phase === phase && outcome === 'handled',
      ),
    });
    const trials = path + '/behavior-trials';
    expect(await mcp(trials, 'POST', { source: captured('primaryPointer', 'down') })).toMatchObject(
      {
        result: {
          ok: true,
          event: { kind: 'primaryPointer', handler: 'P' },
          propagation: 'pass',
          effects: [{ kind: 'setPrimaryScript', slot: 'mouseDownScript', handler: '' }],
        },
      },
    );
    const source = captured('primaryKey', 'up');
    expect(await rest(trials, 'POST', { source })).toMatchObject({
      result: {
        ok: true,
        event: { kind: 'primaryKey', handler: 'U' },
        propagation: 'pass',
        effects: [
          { kind: 'setPrimaryScript', slot: 'keyUpScript', handler: '' },
          { kind: 'flushInputEvents' },
        ],
      },
    });
    const invalid = { ...view.trace[source.traceIndex].event, handler: '' };
    expect(await mcp(trials, 'POST', { source, event: invalid })).toMatchObject({
      result: { ok: false, stage: 'event' },
    });
    const verified = await mcp<Run>(controls, 'POST', { kind: 'replay' });
    expect(verified.state?.behaviors).toEqual(view);
    await rest(controls, 'POST', { kind: 'reset' });
    expect((await current())?.primaryScripts).toBeUndefined();
  } finally {
    await request.dispose();
  }
});

test('Stage background hits use primary and movie handlers with one idle reset in Studio', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const project = getStudioProject(graph)!;
  const definition = {
    ...fixture.definition,
    name: 'Background clicks',
    source: `property hits as number = 0
on movieStarted
  set timeout to 10000 ms using pointer
end
on primaryPointer
  if event.phase == "down" then
    if event.spriteId == "" then
      pass
    end if
    stopEvent
  end if
end
on moviePointer
  if event.phase == "down" then
    set hits to hits + 1
  end if
end`,
  };
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  project.behaviorInstances = [];
  project.movieBehaviors = [
    { id: randomUUID(), definitionId: definition.id, enabled: true, parameters: {} },
  ];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const initial = await rest<StudioDocument>(path);
    await approveMovieSource(page, definition.id);
    const started = await mcp<Run>(
      path + '/runs',
      'POST',
      { baseVersion: initial.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    await rest(controls, 'POST', { kind: 'play' });
    const stage = page.locator('.studio-stage-viewport');
    await expect(stage).toHaveAttribute('data-stage-pointer-background', 'true');
    const frame = (await stage.locator('[data-stage-frame]').boundingBox())!;
    await page.mouse.click(frame.x + frame.width / 2, frame.y + frame.height / 2);
    await expect
      .poll(async () => (await rest<Run>(run)).state?.behaviors?.instanceProperties[0]?.values)
      .toEqual({ hits: 1 });
    await stage.locator(`[data-sprite-id="${fixture.spriteId}"]`).click({ button: 'right' });
    await expect
      .poll(async () => (await rest<Run>(run)).state?.inputs.at(-1)?.intent)
      .toMatchObject({ kind: 'stage-pointer', spriteId: fixture.spriteId });
    await mcp(controls, 'POST', { kind: 'pause' });
    const paused = await rest<Run>(run);
    const state = paused.state!;
    expect(state.inputs).toMatchObject([
      { intent: { kind: 'stage-pointer', phase: 'down', spriteId: '', x: 150, y: 85 } },
      {
        intent: {
          kind: 'stage-pointer',
          phase: 'down',
          button: 'secondary',
          spriteId: fixture.spriteId,
        },
      },
    ]);
    expect(state.behaviors?.inactivity?.dueTick).toBe(state.inputs[1].tick + 30000);
    expect(state.behaviors?.pointerTargets).toEqual(['']);
    expect(state.behaviors?.pointerPhases).toEqual(['down']);
    const trace = state.behaviors!.trace;
    const handled = trace.filter(({ event, outcome }) => outcome === 'handled' && 'phase' in event);
    expect(handled).toMatchObject([
      { event: { kind: 'primaryPointer', spriteId: '', castId: '' }, propagation: 'pass' },
      { event: { kind: 'moviePointer', spriteId: '' } },
      { event: { kind: 'primaryPointer', spriteId: fixture.spriteId }, propagation: 'stopEvent' },
    ]);
    const source = {
      kind: 'captured',
      runId: started.id,
      snapshotId: paused.snapshotId,
      traceIndex: trace.indexOf(handled[0]),
    };
    expect(await mcp(path + '/behavior-trials', 'POST', { source })).toMatchObject({
      result: { ok: true, event: handled[0].event, propagation: 'pass' },
    });
    expect((await rest<Run>(controls, 'POST', { kind: 'replay' })).lastReplay).toMatchObject({
      inputCount: 2,
      tick: state.tick,
    });
  } finally {
    await request.dispose();
  }
});

test('REST and MCP replay startMovie drawings and captured effects above Stage sprites', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const project = getStudioProject(graph)!;
  fixture.definition.name = 'Morning sky';
  fixture.definition.source = `On startMovie
  draw rectangle "Sky" at 0, 0 size 300, 100 color "#BBDDEE"
  draw ellipse "Sun" at 20, 10 size 40, 40 color "#FFBF44"
  draw line "Ray" from 65, 30 to 75, 30 width 3 color "#FFBF44"
end startMovie
on moviePointer
  if event.phase == "down" then
    draw rectangle "Sky" at 0, 0 size event.x, 100 color "#225577"
    erase drawing "Ray"
  end if
end`;
  project.behaviorInstances = [];
  project.movieBehaviors = [
    { id: randomUUID(), definitionId: fixture.definition.id, enabled: true, parameters: {} },
  ];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioDrawings).toBe(true);
    expect((await mcp<StudioDocument>(path)).capabilities.studioDrawings).toBe(true);
    await approveMovieSource(page, fixture.definition.id);
    const started = await mcp<Run>(
      path + '/runs',
      'POST',
      { baseVersion: initial.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    const stage = page.locator('.studio-stage-viewport');
    const sky = {
      kind: 'drawRectangle',
      name: 'Sky',
      x: 0,
      y: 0,
      width: 300,
      height: 100,
      color: '#bbddee',
      line: 2,
      column: 3,
    };
    const sun = {
      kind: 'drawEllipse',
      name: 'Sun',
      x: 20,
      y: 10,
      width: 40,
      height: 40,
      color: '#ffbf44',
      line: 3,
      column: 3,
    };
    const ray = {
      kind: 'drawLine',
      name: 'Ray',
      x: 65,
      y: 30,
      x2: 75,
      y2: 30,
      width: 3,
      color: '#ffbf44',
      line: 4,
      column: 3,
    };
    await rest(controls, 'POST', { kind: 'play' });
    const layer = stage.locator(`[data-sprite-id="${fixture.spriteId}"] ~ [data-stage-drawings]`);
    await expect(layer.locator('[data-drawing="Sun"]')).toHaveAttribute('cx', '40');
    expect((await rest<Run>(run)).state?.behaviors?.drawings).toEqual([sky, sun, ray]);
    await mcp(controls, 'POST', {
      kind: 'stage-pointer',
      spriteId: '',
      phase: 'down',
      pointerType: 'mouse',
      button: 'primary',
      x: 175,
      y: 85,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
    });
    await expect(layer.locator('[data-drawing="Sky"]')).toHaveAttribute('width', '175');
    await expect(layer.locator('[data-drawing="Ray"]')).toHaveCount(0);
    await rest(controls, 'POST', { kind: 'pause' });
    const paused = await mcp<Run>(run);
    const changed = { ...sky, width: 175, color: '#225577', line: 8, column: 5 };
    const { drawings, trace } = paused.state!.behaviors!;
    expect(drawings).toEqual([changed, sun]);
    expect((await rest<Run>(run)).state?.behaviors?.drawings).toEqual(drawings);
    for (const [kind, effects] of [
      ['movieStarted', [sky, sun, ray]],
      ['moviePointer', [changed, { kind: 'eraseDrawing', name: 'Ray', line: 9, column: 5 }]],
    ] as const) {
      const traceIndex = trace.findIndex(
        (row) => row.event.kind === kind && row.outcome === 'handled',
      );
      expect(traceIndex).toBeGreaterThanOrEqual(0);
      const source = {
        kind: 'captured',
        runId: started.id,
        snapshotId: paused.snapshotId,
        traceIndex,
      };
      const trial = await rest(path + '/behavior-trials', 'POST', { source });
      expect(trial).toMatchObject({
        result: { ok: true, event: trace[traceIndex].event, effects },
      });
      expect(await mcp(path + '/behavior-trials', 'POST', { source })).toEqual(trial);
    }
    const replay = await mcp<Run>(controls, 'POST', { kind: 'replay' });
    expect(replay.lastReplay).toMatchObject({ inputCount: 1, tick: paused.state!.tick });
    expect(replay.state?.behaviors?.drawings).toEqual(drawings);
    await rest(controls, 'POST', { kind: 'reset' });
    expect((await mcp<Run>(run)).state?.behaviors?.drawings).toBeUndefined();
    await expect(stage.locator('[data-stage-drawings]')).toHaveCount(0);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP share runtime bitmaps across sprites and replay pixel edits', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const project = getStudioProject(graph)!;
  fixture.definition.name = 'Shared pixels';
  fixture.definition.source = `property sampled as text = ""
on startMovie
  create bitmap "Lamp" size 4, 4
  draw rectangle on bitmap "Lamp" at 0, 0 size 4, 4 color "#Ee2211"
  fill ellipse on bitmap "Lamp" at 1, 1 size 2, 2 color "#4488CC"
  set pixel of bitmap "Lamp" at 1, 1 to "#FACE00"
  create bitmap "Mask" size 4, 4
  fill rectangle on bitmap "Mask" at -1, 0 size 3, 4 color "#00000080"
  create bitmap "Sign" size 4, 4
  copy pixels from bitmap "Lamp" to bitmap "Sign" at 0, 0 mask "Mask"
  set sampled to getPixel("Sign", 1, 1)
  place sprite 1 from bitmap "Sign" at 120, 100 size 50, 50
  place sprite 2 from bitmap "Sign" at 210, 100 size 50, 50
end
on moviePointer
  if event.phase == "down" then
    set sampled to getPixel("Sign", 0, 0)
    create bitmap "Sign" size 2, 2
    set pixel of bitmap "Sign" at 1, 1 to "#2211AA"
  end if
end`;
  project.behaviorInstances = [];
  project.movieBehaviors = [
    { id: randomUUID(), definitionId: fixture.definition.id, enabled: true, parameters: {} },
  ];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const initial = await mcp<StudioDocument>(path);
    expect(initial.capabilities.studioRuntimeBitmaps).toBe(true);
    expect((await rest<StudioDocument>(path)).capabilities.studioRuntimeBitmaps).toBe(true);
    await approveMovieSource(page, fixture.definition.id);
    const started = await rest<Run>(
      path + '/runs',
      'POST',
      { baseVersion: initial.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    const read = async () => (await rest<Run>(run)).state?.behaviors;
    await mcp(controls, 'POST', { kind: 'play' });
    await expect.poll(async () => (await read())?.runtimeBitmaps).toHaveLength(3);
    const before = (await read())!;
    expect(before.instanceProperties[0].values).toEqual({ sampled: '#face0080' });
    expect(before.runtimeBitmaps!.map(({ name }) => name).sort()).toEqual(['Lamp', 'Mask', 'Sign']);
    const sign = before.runtimeBitmaps!.find(({ name }) => name === 'Sign')!;
    expect(sign).toMatchObject({
      width: 4,
      height: 4,
      pngBase64: expect.stringMatching(/^iVBORw0KGgo/),
    });
    const { castId } = sign;
    expect(before.runtimeSprites).toMatchObject([
      { channel: 1, castId },
      { channel: 2, castId },
    ]);
    const [first, second] = before.runtimeSprites!;
    expect(first.spriteId).not.toBe(second.spriteId);
    const images = page.locator('.studio-stage-viewport img[alt="Sign"]');
    const sources = () =>
      images.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('src')));
    const original = 'data:image/png;base64,' + sign.pngBase64;
    await expect.poll(sources).toEqual([original, original]);
    await rest(controls, 'POST', {
      kind: 'stage-pointer',
      spriteId: first.spriteId,
      phase: 'down',
      pointerType: 'mouse',
      button: 'primary',
      x: 145,
      y: 125,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
    });
    await expect
      .poll(async () => (await read())?.instanceProperties[0].values)
      .toEqual({ sampled: '#ee221180' });
    await mcp(controls, 'POST', { kind: 'pause' });
    const paused = await mcp<Run>(run);
    const after = paused.state!.behaviors!;
    expect(after.runtimeSprites).toEqual(before.runtimeSprites);
    const updated = after.runtimeBitmaps!.find((image) => image.castId === castId)!;
    expect(updated).toMatchObject({ name: 'Sign', width: 2, height: 2 });
    const replacement = 'data:image/png;base64,' + updated.pngBase64;
    expect(replacement).not.toBe(original);
    await expect.poll(sources).toEqual([replacement, replacement]);
    const pixels = await images.first().evaluate(async (node: HTMLImageElement) => {
      await node.decode();
      const context = document.createElement('canvas').getContext('2d')!;
      context.drawImage(node, 0, 0);
      return Array.from(context.getImageData(0, 0, 2, 2).data);
    });
    expect(pixels).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 34, 17, 170, 255]);
    const trials = path + '/behavior-trials';
    const captured = (kind: string) => ({
      source: {
        kind: 'captured',
        runId: started.id,
        snapshotId: paused.snapshotId,
        traceIndex: after.trace.findIndex(
          (row) => row.outcome === 'handled' && row.event.kind === kind,
        ),
      },
    });
    const opening = captured('movieStarted');
    const trial = await rest(trials, 'POST', opening);
    expect(await mcp(trials, 'POST', opening)).toEqual(trial);
    expect(trial).toMatchObject({
      result: {
        ok: true,
        properties: { sampled: '#face0080' },
        effects: [
          { kind: 'createBitmap', bitmap: 'Lamp', width: 4, height: 4, line: 3, column: 3 },
          {
            kind: 'paintBitmap',
            bitmap: 'Lamp',
            shape: 'rectangle',
            filled: false,
            color: '#Ee2211',
          },
          { kind: 'paintBitmap', bitmap: 'Lamp', shape: 'ellipse', filled: true, color: '#4488CC' },
          { kind: 'setPixel', bitmap: 'Lamp', x: 1, y: 1, color: '#FACE00' },
          { kind: 'createBitmap', bitmap: 'Mask' },
          { kind: 'paintBitmap', bitmap: 'Mask', filled: true, x: -1, color: '#00000080' },
          { kind: 'createBitmap', bitmap: 'Sign' },
          { kind: 'copyPixels', source: 'Lamp', bitmap: 'Sign', x: 0, y: 0, mask: 'Mask' },
          {
            kind: 'placeBitmap',
            channel: 1,
            bitmap: 'Sign',
            x: 120,
            y: 100,
            width: 50,
            height: 50,
          },
          { kind: 'placeBitmap', channel: 2, bitmap: 'Sign', x: 210 },
        ],
      },
    });
    // Isolated trials have no images from earlier handlers.
    expect(await mcp(trials, 'POST', captured('moviePointer'))).toMatchObject({
      result: { ok: false, stage: 'evaluate', diagnostic: { code: 'binding', line: 17 } },
    });
    const replay = await rest<Run>(controls, 'POST', { kind: 'replay' });
    expect(replay.lastReplay).toMatchObject({ tick: paused.state!.tick, inputCount: 1 });
    expect(replay.state?.behaviors?.runtimeBitmaps).toEqual(after.runtimeBitmaps);
    expect(replay.state?.behaviors?.runtimeSprites).toEqual(after.runtimeSprites);
    await mcp(controls, 'POST', { kind: 'reset' });
    const reset = await read();
    expect(reset?.runtimeBitmaps).toBeUndefined();
    expect(reset?.runtimeSprites).toBeUndefined();
    const saved = await rest<StudioDocument>(path);
    expect(saved.project).toEqual(initial.project);
    expect(saved.baseVersion).toBe(initial.baseVersion);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP inspect runtime vector paths, try Bézier edits and replay a detached wing', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const project = getStudioProject(graph)!;
  fixture.definition.name = 'Twin wings';
  fixture.definition.source = `property tip as point = point(0,0)
property incoming as point = point(0,0)
property outgoing as point = point(0,0)
property contours as number = 0
property corners as number = 0
property sealed as boolean = false
on startMovie
  create vector "Blank" size 16, 16
  create vector "Wing" size 60, 50
  add path to vector "Wing" from point(5,25) to point(44,8)
  add point to path 1 of vector "Wing" at point(38,42)
  add point to path 1 of vector "Wing" at point(20,30)
  delete point 4 of path 1 of vector "Wing"
  set outHandle 1 of path 1 of vector "Wing" to point(6,-12)
  set inHandle 2 of path 1 of vector "Wing" to point(-8,0)
  set point 2 of path 1 of vector "Wing" to point(45,8)
  set closed of path 1 of vector "Wing" to true
  set stroke of vector "Wing" to "#5522aA" width 2
  set fill of vector "Wing" to linear "#Ee2211", "#FFBB44", 30
  copy vector "Wing" to "Right"
  place sprite 1 from vector "Wing" at 120, 100 size 60, 50
  place sprite 2 from vector "Wing" at 210, 100 size 60, 50
  set tip to vectorPoint("Right",1,2)
  set incoming to vectorInHandle("Right",1,2)
  set outgoing to vectorOutHandle("Right",1,1)
  set contours to vectorPathCount("Right")
  set corners to vectorPointCount("Right",1)
  set sealed to vectorClosed("Right",1)
end
on moviePointer
  if event.phase == "down" then
    set point 2 of path 1 of vector "Right" to point(33,16)
    set outHandle 1 of path 1 of vector "Right" to point(0,0)
    set fill of vector "Right" to radial "#27ccee", "#009977", 0
    place sprite 2 from vector "Right" at 210, 100 size 60, 50
    set tip to vectorPoint("Right",1,2)
    set outgoing to vectorOutHandle("Right",1,1)
  end if
end`;
  project.behaviorInstances = [];
  project.movieBehaviors = [
    { id: randomUUID(), definitionId: fixture.definition.id, enabled: true, parameters: {} },
  ];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const initial = await mcp<StudioDocument>(path);
    expect(initial.capabilities.studioRuntimeVectors).toBe(true);
    expect((await rest<StudioDocument>(path)).capabilities.studioRuntimeVectors).toBe(true);
    await approveMovieSource(page, fixture.definition.id);
    const started = await rest<Run>(
      path + '/runs',
      'POST',
      { baseVersion: initial.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    const read = async () => (await rest<Run>(run)).state?.behaviors;
    await mcp(controls, 'POST', { kind: 'play' });
    await expect.poll(async () => (await read())?.runtimeVectors).toHaveLength(3);
    const before = (await read())!;
    const wing = before.runtimeVectors!.find((item) => item.name === 'Wing')!;
    const right = before.runtimeVectors!.find((item) => item.name === 'Right')!;
    expect(before.runtimeVectors!.find((item) => item.name === 'Blank')!.content).toMatchObject({
      paths: [],
      fill: { kind: 'none' },
      stroke: '#000000',
      strokeWidthPx: 1,
    });
    const fill = { kind: 'linear', start: '#Ee2211', end: '#FFBB44', angle: 30 };
    const outgoing = { x: 6, y: -12 };
    const incoming = { x: -8, y: 0 };
    const values = {
      tip: { x: 45, y: 8 },
      incoming,
      outgoing,
      contours: 1,
      corners: 3,
      sealed: true,
    };
    expect(before.instanceProperties[0].values).toEqual(values);
    expect(wing.content).toEqual({
      kind: 'vector',
      intrinsicSize: { widthPx: 60, heightPx: 50 },
      paths: [
        {
          closed: true,
          vertices: [
            { x: 5, y: 25, out: outgoing },
            { x: 45, y: 8, in: incoming },
            { x: 38, y: 42 },
          ],
        },
      ],
      stroke: '#5522aA',
      strokeWidthPx: 2,
      fill: { ...fill, cycles: 1, spread: 100, offsetX: 0, offsetY: 0 },
    });
    expect(right.castId).not.toBe(wing.castId);
    expect(right.content).toEqual(wing.content);
    expect(before.runtimeSprites).toMatchObject([
      { channel: 1, castId: wing.castId },
      { channel: 2, castId: wing.castId },
    ]);
    const art = page.locator('.studio-stage-viewport [data-studio-vector]');
    await expect(art.locator('linearGradient')).toHaveCount(2);
    await rest(controls, 'POST', {
      kind: 'stage-pointer',
      spriteId: before.runtimeSprites![1].spriteId,
      phase: 'down',
      pointerType: 'mouse',
      button: 'primary',
      x: 235,
      y: 125,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
    });
    await expect
      .poll(async () => (await read())?.instanceProperties[0].values)
      .toEqual({
        ...values,
        tip: { x: 33, y: 16 },
        outgoing: { x: 0, y: 0 },
      });
    await mcp(controls, 'POST', { kind: 'pause' });
    const paused = await mcp<Run>(run);
    const after = paused.state!.behaviors!;
    expect(after.runtimeVectors!.find((item) => item.name === 'Wing')).toEqual(wing);
    const changed = after.runtimeVectors!.find((item) => item.name === 'Right')!;
    expect(changed.castId).toBe(right.castId);
    expect(changed.content.paths[0].vertices).toEqual([
      { x: 5, y: 25 },
      { x: 33, y: 16, in: incoming },
      { x: 38, y: 42 },
    ]);
    expect(after.runtimeSprites).toMatchObject([
      { channel: 1, castId: wing.castId },
      { channel: 2, castId: right.castId },
    ]);
    await expect(art.locator('linearGradient')).toHaveCount(1);
    await expect(art.locator('radialGradient')).toHaveCount(1);

    const exports = path + '/frame-exports';
    const source = {
      kind: 'run',
      runId: started.id,
      snapshotId: paused.snapshotId,
      baseVersion: initial.baseVersion,
    };
    const { jobId } = await rest<StageFrameExportJobStatus>(
      exports,
      'POST',
      { format: 'svg', source },
      201,
    );
    const job = exports + '/' + jobId;
    await expect
      .poll(async () => (await mcp<StageFrameExportJobStatus>(job)).state)
      .toBe('succeeded');
    const result = await mcp<Awaited<ReturnType<typeof stageFrameExportJobs.result>>>(
      job + '/result',
    );
    const svg = Buffer.from(result.data, 'base64').toString('utf8');
    expect(svg).toContain('M5 25 C11 13 37 8 45 8 L38 42 Z');
    expect(svg).toContain('M5 25 C5 25 25 16 33 16 L38 42 Z');

    const trials = path + '/behavior-trials';
    const captured = (kind: string) => ({
      source: {
        kind: 'captured',
        runId: started.id,
        snapshotId: paused.snapshotId,
        traceIndex: after.trace.findIndex(
          (row) => row.outcome === 'handled' && row.event.kind === kind,
        ),
      },
    });
    const opening = captured('movieStarted');
    const trial = await rest(trials, 'POST', opening);
    expect(await mcp(trials, 'POST', opening)).toEqual(trial);
    expect(trial).toMatchObject({
      result: {
        ok: true,
        properties: values,
        effects: [
          { kind: 'createVector', vector: 'Blank', line: 8, column: 3 },
          { kind: 'createVector', vector: 'Wing', width: 60, height: 50 },
          { kind: 'addVectorPath', start: { x: 5, y: 25 }, end: { x: 44, y: 8 } },
          { kind: 'addVectorPoint', path: 1, value: { x: 38, y: 42 } },
          { kind: 'addVectorPoint', path: 1, value: { x: 20, y: 30 } },
          { kind: 'deleteVectorPoint', path: 1, index: 4 },
          { kind: 'setVectorHandle', side: 'out', index: 1, value: outgoing },
          { kind: 'setVectorHandle', side: 'in', index: 2, value: incoming },
          { kind: 'setVectorPoint', index: 2, value: values.tip },
          { kind: 'setVectorClosed', path: 1, closed: true },
          { kind: 'setVectorStroke', color: '#5522aA', width: 2 },
          { kind: 'setVectorFill', fill },
          { kind: 'copyVector', vector: 'Right', source: 'Wing' },
          {
            kind: 'placeVector',
            channel: 1,
            vector: 'Wing',
            x: 120,
            y: 100,
            width: 60,
            height: 50,
          },
          { kind: 'placeVector', channel: 2, vector: 'Wing', x: 210 },
        ],
      },
    });
    // A standalone trial starts without any vectors created by earlier handlers.
    expect(await mcp(trials, 'POST', captured('moviePointer'))).toMatchObject({
      result: { ok: false, stage: 'evaluate', diagnostic: { code: 'binding', line: 32 } },
    });
    const replay = await rest<Run>(controls, 'POST', { kind: 'replay' });
    expect(replay.lastReplay).toMatchObject({ tick: paused.state!.tick, inputCount: 1 });
    expect(replay.state?.behaviors?.runtimeVectors).toEqual(after.runtimeVectors);
    expect(replay.state?.behaviors?.runtimeSprites).toEqual(after.runtimeSprites);
    await mcp(controls, 'POST', { kind: 'reset' });
    const reset = await read();
    expect(reset?.runtimeVectors).toBeUndefined();
    expect(reset?.runtimeSprites).toBeUndefined();
    expect((await rest<StudioDocument>(path)).project).toEqual(initial.project);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP target runtime sprite channels and replay captured placement effects', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const project = getStudioProject(graph)!;
  const castId = randomUUID();
  project.cast.push({ id: castId, name: 'Badge', content: { kind: 'text', text: 'Shared' } });
  fixture.definition.name = 'Badge channels';
  fixture.definition.source = `On startMovie
  place sprite 1 from member "Badge" at 120, 100 size 70, 30
  place sprite 2 from member "Badge" at 210, 100 size 70, 30
end
on moviePointer
  if event.phase == "down" then
    local channel as number = spriteChannel(event.spriteId)
    if channel == 1 then
      set text of sprite channel to "Changed"
      set angle of sprite channel to 45
      set layer of sprite channel to 3
      place sprite channel from member "Badge" at 110, 75 size 80, 40
    end if
    if channel == 2 then
      set visible of sprite channel to false
      remove sprite 1
    end if
  end if
end`;
  project.behaviorInstances = [];
  project.movieBehaviors = [
    { id: randomUUID(), definitionId: fixture.definition.id, enabled: true, parameters: {} },
  ];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const initial = await mcp<StudioDocument>(path);
    expect(initial.capabilities.studioRuntimeSprites).toBe(true);
    expect((await rest<StudioDocument>(path)).capabilities.studioRuntimeSprites).toBe(true);
    expect(initial.project!.cast.find((member) => member.id === castId)?.name).toBe('Badge');
    await approveMovieSource(page, fixture.definition.id);
    const started = await rest<Run>(
      path + '/runs',
      'POST',
      { baseVersion: initial.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    await mcp(controls, 'POST', { kind: 'play' });
    const sprites = async () => (await rest<Run>(run)).state?.behaviors?.runtimeSprites;
    await expect.poll(sprites).toHaveLength(2);
    const [first, second] = (await sprites())!;
    const box = { castId, y: 100, width: 70, height: 30, visible: true, angle: 0 };
    expect(first).toMatchObject({ ...box, channel: 1, layer: 1, x: 120 });
    expect(second).toMatchObject({ ...box, channel: 2, layer: 2, x: 210 });
    expect(first.spriteId).not.toBe(second.spriteId);
    const stageSprite = (id: string) =>
      page.locator(`.studio-stage-viewport [data-sprite-id="${id}"]`);
    const pointer = (spriteId: string, x: number) => ({
      kind: 'stage-pointer',
      spriteId,
      phase: 'down',
      pointerType: 'mouse',
      button: 'primary',
      x,
      y: 115,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
    });
    await mcp(controls, 'POST', pointer(first.spriteId, 155));
    await expect(stageSprite(first.spriteId)).toContainText('Changed');
    await expect(stageSprite(second.spriteId)).toContainText('Shared');
    const movedBox = { x: 110, y: 75, width: 80, height: 40 };
    const changed = { ...first, ...movedBox, text: 'Changed', angle: 45, layer: 3 };
    await expect.poll(sprites).toEqual([second, changed]);
    await rest(controls, 'POST', pointer(second.spriteId, 245));
    const remaining = [{ ...second, visible: false }];
    await expect.poll(sprites).toEqual(remaining);
    await expect(stageSprite(first.spriteId)).toHaveCount(0);
    await expect(stageSprite(second.spriteId)).toHaveCount(0);
    await mcp(controls, 'POST', { kind: 'pause' });
    const paused = await mcp<Run>(run);
    const { trace, runtimeSprites } = paused.state!.behaviors!;
    expect(runtimeSprites).toEqual(remaining);
    const trials = path + '/behavior-trials';
    const events = trace.filter((row) => row.outcome === 'handled');
    expect(events.map((row) => row.event.kind)).toEqual([
      'movieStarted',
      'moviePointer',
      'moviePointer',
    ]);
    const geometry = {
      spriteId: first.spriteId,
      channel: 1,
      x: 120,
      y: 100,
      left: 120,
      right: 190,
      top: 100,
      bottom: 130,
    };
    expect(events[1]).toMatchObject({
      event: { spriteId: first.spriteId, castId },
      spriteGeometry: [geometry],
    });
    const expected = [
      [
        { kind: 'placeSprite', channel: 1, member: 'Badge', x: 120 },
        { kind: 'placeSprite', channel: 2, member: 'Badge', x: 210 },
      ],
      [
        { kind: 'setSpriteText', channel: 1, text: 'Changed' },
        { kind: 'setSpriteAngle', channel: 1, angle: 45 },
        { kind: 'setSpriteLayer', channel: 1, layer: 3 },
        { kind: 'placeSprite', channel: 1, member: 'Badge', ...movedBox },
      ],
      [
        { kind: 'setSpriteVisible', channel: 2, visible: false },
        { kind: 'removeSprite', channel: 1 },
      ],
    ];
    for (const [index, row] of events.entries()) {
      const source = {
        kind: 'captured',
        runId: started.id,
        snapshotId: paused.snapshotId,
        traceIndex: trace.indexOf(row),
      };
      const trial = await rest(trials, 'POST', { source });
      expect(trial).toMatchObject({
        result: {
          ok: true,
          event: row.event,
          effects: expected[index],
          ...(row.spriteGeometry && { spriteGeometry: row.spriteGeometry }),
        },
      });
      expect(await mcp(trials, 'POST', { source })).toEqual(trial);
      if (row === events[1]) {
        const spriteGeometry = [{ ...geometry, channel: 2 }];
        expect(await mcp(trials, 'POST', { source, spriteGeometry })).toMatchObject({
          result: { ok: true, spriteGeometry, effects: expected[2] },
        });
      }
    }
    const replay = await rest<Run>(controls, 'POST', { kind: 'replay' });
    expect(replay.lastReplay).toMatchObject({ tick: paused.state!.tick, inputCount: 2 });
    expect(replay.state?.behaviors?.runtimeSprites).toEqual(remaining);
    await mcp(controls, 'POST', { kind: 'reset' });
    expect(await sprites()).toBeUndefined();
    const saved = await rest<StudioDocument>(path);
    expect(saved.project!.sprites).toEqual(initial.project!.sprites);
    expect(saved.project!.cast).toEqual(initial.project!.cast);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP pin a Score placement across a gap, scrub, release and replay', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { spriteId, sceneId, futureId } = fixture;
  const project = getStudioProject(graph)!;
  const { channelId, id: futureSpan } = project.spans[0];
  const spanId = randomUUID();
  project.spans.unshift({ id: spanId, spriteId, channelId, firstFrame: 0, endFrame: 10 });
  const gap = { sceneId, frame: 16 };
  project.cues!.push({ id: randomUUID(), ...gap, action: { kind: 'wait', signal: 'cross' } });
  fixture.definition.name = 'Keep the opening artwork';
  fixture.definition.source = `on spriteActivated
  if event.frame == 0 then
    set puppet of sprite to true
    signal score "opening"
  else
    puppetSprite 1, false
  end if
end`;
  project.behaviorInstances = [{ ...fixture.binding, parameters: {} }];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioScorePuppets).toBe(true);
    expect((await mcp<StudioDocument>(path)).capabilities.studioScorePuppets).toBe(true);
    await approveScriptedStageSource(page, fixture);
    const started = await mcp<Run>(
      path + '/runs',
      'POST',
      { baseVersion: initial.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    const activate = { kind: 'sprite-activate', spriteId };
    const pin = { scoreChannel: 1, sceneId, channelId, spanId, spriteId, frame: 0 };
    const opening = { activeSpanIds: [spanId], activeSpriteIds: [spriteId] };
    const replacement = { activeSpanIds: [futureSpan], activeSpriteIds: [futureId] };
    const read = async () => (await rest<Run>(run)).state!;
    const frame = async () => (await read()).score.position.frame;
    await rest(controls, 'POST', { kind: 'play' });
    await mcp(controls, 'POST', activate);
    await expect.poll(frame).toBe(gap.frame);
    const held = await rest<Run>(controls, 'POST', { kind: 'pause' });
    expect(held.state!.score).toMatchObject(opening);
    expect(held.state!.behaviors!.puppetChannels).toEqual([pin]);
    const pinnedReplay = await mcp<Run>(controls, 'POST', { kind: 'replay' });
    expect(pinnedReplay.lastReplay).toMatchObject({ tick: held.state!.tick });
    expect(pinnedReplay.state!.score).toMatchObject({ ...opening, position: gap });
    expect(pinnedReplay.state!.behaviors!.puppetChannels).toEqual([pin]);
    await mcp(controls, 'POST', { kind: 'preview', position: gap });
    await expect
      .poll(async () => (await read()).preview)
      .toMatchObject({
        position: gap,
        activeSpanIds: [],
        activeSpriteIds: [],
      });
    expect((await read()).behaviors!.puppetChannels).toEqual([pin]);
    await rest(controls, 'POST', { kind: 'leave-preview' });
    await expect.poll(async () => (await read()).preview).toBeUndefined();
    await mcp(controls, 'POST', { kind: 'play' });
    await rest(controls, 'POST', { kind: 'signal', signal: 'cross' });
    await expect.poll(frame).toBe(30);
    const beforeRelease = (await mcp<Run>(run)).state!;
    expect(beforeRelease.score).toMatchObject(opening);
    expect(beforeRelease.behaviors!.puppetChannels).toEqual([pin]);
    await rest(controls, 'POST', activate);
    await expect.poll(async () => (await read()).score).toMatchObject(replacement);
    const paused = await mcp<Run>(controls, 'POST', { kind: 'pause' });
    expect(paused.state!.behaviors!.puppetChannels).toBeUndefined();
    const trace = paused.state!.behaviors!.trace;
    const handled = trace.filter(
      (row) => row.outcome === 'handled' && row.event.kind === 'spriteActivated',
    );
    expect(handled.map((row) => row.event.frame)).toEqual([0, 30]);
    const expected = [
      { kind: 'puppetSprite', enabled: true, line: 3, column: 5 },
      { kind: 'puppetSprite', scoreChannel: 1, enabled: false, line: 6, column: 5 },
    ];
    for (const [index, row] of handled.entries()) {
      const source = {
        kind: 'captured',
        runId: started.id,
        snapshotId: paused.snapshotId,
        traceIndex: trace.indexOf(row),
      };
      const trial = await rest<{ result: { effects: unknown[] } }>(
        path + '/behavior-trials',
        'POST',
        { source },
      );
      expect(trial.result.effects[0]).toEqual(expected[index]);
      expect(await mcp(path + '/behavior-trials', 'POST', { source })).toEqual(trial);
    }
    const replay = await rest<Run>(controls, 'POST', { kind: 'replay' });
    expect(replay.lastReplay).toMatchObject({ tick: paused.state!.tick });
    expect(replay.state!.score).toMatchObject(replacement);
    expect(replay.state!.behaviors!.puppetChannels).toBeUndefined();

    await mcp(controls, 'POST', { kind: 'reset' });
    await rest(controls, 'POST', { kind: 'play' });
    await mcp(controls, 'POST', activate);
    await expect.poll(async () => (await read()).behaviors?.puppetChannels).toEqual([pin]);
    await rest(controls, 'POST', { kind: 'reset' });
    const reset = (await mcp<Run>(run)).state!;
    expect(reset.behaviors?.puppetChannels).toBeUndefined();
    expect(reset.score.position).toEqual({ sceneId, frame: 0 });
  } finally {
    await request.dispose();
  }
});

test('Studio, REST and MCP run the documented timeout during a script pause and replay its trial', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { definition } = fixture;
  const project = getStudioProject(graph)!;
  const help = await readFile('../hugo/content/help/visual-nerve-script.md', 'utf8');
  definition.name = 'Movie inactivity';
  definition.source = help
    .split('<!-- vn-script: wake-movie v4 -->')[1]
    .split('```text\n')[1]
    .split('\n```')[0];
  const example = (await readFile('../docs/STUDIO_DEV_MCP.md', 'utf8')).split(
    '### Run a timeout during a script pause',
  )[1];
  expect(definition.source).toBe(example.split('```text\n')[1].split('\n```')[0]);
  const sample = JSON.parse(example.split('```json\n')[1].split('\n```')[0]);
  project.behaviorInstances = [];
  project.movieBehaviors = [
    { id: randomUUID(), definitionId: definition.id, enabled: true, parameters: {} },
  ];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest'),
      mcp = client(request, 'mcp');
    const path = '/diagrams/' + graph.diagram.id + '/studio';
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioLingoTimeouts).toBe(true);
    expect((await mcp<StudioDocument>(path)).capabilities.studioLingoTimeouts).toBe(true);
    await approveMovieSource(page, definition.id);
    const started = await mcp<Run>(
      path + '/runs',
      'POST',
      { baseVersion: initial.baseVersion, durationSeconds: 30 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    await rest(controls, 'POST', { kind: 'play' });
    await expect
      .poll(
        async () =>
          (await mcp<Run>(run)).state?.behaviors?.trace.find(
            (row) => row.event.kind === 'timeOut' && row.outcome === 'handled',
          )?.event.tick,
      )
      .toBe(3000);
    await mcp(controls, 'POST', { kind: 'pause' });
    const paused = await rest<Run>(run);
    const state = paused.state!;
    // Live put output stays in the user interface. Trials evaluate their own copy.
    expect(state.behaviors?.output).toBeUndefined();
    expect(state.behaviors?.timeoutState).toMatchObject({ timeoutScript: '', pauseState: false });
    expect(state.behaviors?.inactivity).toBeUndefined();
    const trace = state.behaviors!.trace;
    const traceIndex = trace.findIndex(
      (row) => row.event.kind === 'timeOut' && row.outcome === 'handled',
    );
    expect(trace[traceIndex]).toMatchObject({
      event: { ...sample.event, sceneId: fixture.sceneId },
      timeoutState: sample.timeoutState,
    });
    const source = {
      kind: 'captured',
      runId: started.id,
      snapshotId: paused.snapshotId,
      traceIndex,
    };
    const trials = path + '/behavior-trials';
    const captured = await rest(trials, 'POST', { source });
    expect(captured).toMatchObject({
      result: {
        ok: true,
        timeoutState: sample.timeoutState,
        output: [{ text: 'wake' }, { text: 'true' }],
        effects: [
          { kind: 'setTimeoutProperty', property: 'timeoutScript', value: '' },
          { kind: 'cancelTimeout' },
          { kind: 'setTimeoutProperty', property: 'pauseState', value: false },
        ],
      },
    });
    expect(await mcp(trials, 'POST', { source })).toEqual(captured);
    expect(
      await mcp(trials, 'POST', {
        source,
        timeoutState: { ...sample.timeoutState, pauseState: false },
      }),
    ).toMatchObject({ result: { ok: true, output: [{ text: 'wake' }, { text: 'false' }] } });
    expect((await rest<Run>(controls, 'POST', { kind: 'replay' })).state?.behaviors).toEqual(
      state.behaviors,
    );
  } finally {
    await request.dispose();
  }
});

test('REST and MCP drive movie timers, activity and captured timer trials during Score Hold', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const project = getStudioProject(graph)!;
  const { spriteId } = fixture;
  fixture.definition.source = `on spriteTimer "fade"
  if event.timerName == "dimmer" and event.handler == "fade" then
    set opacity of sprite to 36
  end if
end`;
  project.behaviorInstances = [{ ...fixture.binding, parameters: {} }];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const initial = await mcp<StudioDocument>(path);
    expect(initial.capabilities.studioTimers).toBe(true);
    expect(initial.capabilities.studioTimerObjects).toBe(true);
    const definition = {
      id: randomUUID(),
      name: 'Movie clocks',
      version: 4,
      source: `parameter artwork as text
on movieStarted
  start timer "pulse" every 125 ms persistent
  start timer "dimmer" after 200 ms to sprite artwork
  set timeout to 10000 ms using both
end
on timer
  if event.iteration == 1 then
    set period of timer event.timerName to 500 ms
    if timerCount() == 2 and timerRemainingMs("dimmer") == 75 then
      set handler of timer timerName(2) to "fade"
    end if
  end if
end
on timeOut
  cancel timeout
end`,
    };
    const binding = {
      id: randomUUID(),
      definitionId: definition.id,
      enabled: true,
      parameters: { artwork: spriteId },
    };
    const revision = await rest<AuthoringResult>(path + '/commands', 'POST', {
      baseVersion: initial.baseVersion,
      actions: [
        { type: 'behavior.definition.upsert', scope: 'movie', definition },
        { type: 'behavior.binding.upsert', target: { movie: true }, binding },
      ],
    });
    await approveScriptedStageSource(page, fixture);
    const window = page.getByRole('button', { name: 'Window', exact: true });
    await window.click();
    await page.getByRole('button', { name: 'Open Code', exact: true }).click();
    const code = page.getByRole('region', { name: 'Code panel', exact: true });
    await code.getByRole('combobox', { name: 'Code scope' }).selectOption('movie');
    const editor = code.getByRole('region', { name: 'Movie Behaviors', exact: true });
    await editor
      .getByRole('combobox', { name: 'Saved Behavior', exact: true })
      .selectOption(definition.id);
    await expect(editor.getByRole('combobox', { name: 'Timer target · artwork' })).toHaveValue(
      spriteId,
    );
    await editor.getByRole('button', { name: 'Review saved source', exact: true }).click();
    await editor.getByRole('button', { name: 'Allow saved source', exact: true }).click();
    const started = await mcp<Run>(
      path + '/runs',
      'POST',
      { baseVersion: revision.baseVersion, durationSeconds: 30 },
      201,
    );
    const run = path + '/runs/' + started.id;
    const controls = run + '/controls';
    await rest(controls, 'POST', { kind: 'play' });
    await expect(page.locator(`.studio-stage-viewport [data-sprite-id="${spriteId}"]`)).toHaveCSS(
      'opacity',
      '0.36',
    );
    const stage = page.getByLabel('Stage canvas', { exact: true });
    await stage.locator('.studio-stage-surface').click();
    await expect
      .poll(async () => (await rest<Run>(run)).state?.inputs.at(-1)?.intent)
      .toEqual({ kind: 'stage-activity', input: 'pointer' });
    await page.keyboard.press('k');
    await expect
      .poll(async () => (await rest<Run>(run)).state?.inputs.at(-1)?.intent)
      .toEqual({ kind: 'stage-activity', input: 'keyboard' });
    await rest(controls, 'POST', { kind: 'stage-activity', input: 'api' }, 422);
    const activity = { kind: 'stage-activity', input: 'keyboard' };
    const confirmed = await mcp<Run>(controls, 'POST', activity);
    expect(confirmed.acceptedActivationTick).toBeGreaterThan(0);
    await expect
      .poll(async () => (await rest<Run>(run)).state?.behaviors?.inactivity?.dueTick)
      .toBe(confirmed.acceptedActivationTick! + 30000);
    await rest(controls, 'POST', { kind: 'pause' });
    const paused = await rest<Run>(run);
    expect(paused.state!.inputs.at(-1)).toMatchObject({
      intent: activity,
      tick: confirmed.acceptedActivationTick,
    });
    expect(paused.state!.behaviors!.timers).toMatchObject([
      {
        name: 'pulse',
        periodMs: 500,
        repeating: true,
        persistent: true,
        senderBindingId: binding.id,
      },
    ]);
    await rest(controls, 'POST', activity, 409);
    expect((await mcp<Run>(run)).state!.behaviors).toEqual(paused.state!.behaviors);
    const trace = paused.state!.behaviors!.trace;
    const index = trace.findIndex((row) => row.event.kind === 'timer' && row.outcome === 'handled');
    expect(trace[index].event).toMatchObject({
      timerName: 'pulse',
      periodMs: 125,
      iteration: 1,
      tick: 375,
      dueTick: 375,
    });
    // At 375 ticks, pulse has already been rescheduled. Its registration still precedes dimmer.
    expect(trace[index].timers).toMatchObject([
      { name: 'pulse', dueTick: 750, iteration: 2 },
      { name: 'dimmer', dueTick: 600, iteration: 1, spriteId },
    ]);
    expect(trace.find((row) => row.event.kind === 'spriteTimer')?.event).toMatchObject({
      handler: 'fade',
      spriteId,
      timerName: 'dimmer',
      iteration: 1,
      dueTick: 600,
    });
    const source = {
      kind: 'captured',
      runId: started.id,
      snapshotId: paused.snapshotId,
      traceIndex: index,
    };
    const trial = await rest(path + '/behavior-trials', 'POST', { source });
    expect(trial).toMatchObject({
      result: {
        ok: true,
        event: trace[index].event,
        timers: trace[index].timers,
        effects: [
          { kind: 'setTimerPeriod', name: 'pulse', periodMs: 500 },
          { kind: 'setTimerHandler', name: 'dimmer', handler: 'fade' },
        ],
      },
    });
    expect(await mcp(path + '/behavior-trials', 'POST', { source })).toEqual(trial);
    const override = { source, timers: trace[index].timers!.slice(0, 1) };
    const isolated = await mcp(path + '/behavior-trials', 'POST', override);
    expect(isolated).toMatchObject({
      result: {
        ok: true,
        timers: override.timers,
        effects: [{ kind: 'setTimerPeriod', name: 'pulse', periodMs: 500 }],
      },
    });
    expect(await rest(path + '/behavior-trials', 'POST', override)).toEqual(isolated);
    expect((await rest<Run>(run)).state!.behaviors).toEqual(paused.state!.behaviors);
    await window.click();
    await page.getByRole('button', { name: 'Open Behavior diagnostics', exact: true }).click();
    const panel = page.getByRole('region', { name: 'Behavior diagnostics panel', exact: true });
    await panel.getByRole('button', { name: 'Timers', exact: true }).click();
    await expect(panel.getByRole('list', { name: 'Active timers' })).toContainText('pulse');
    await expect(panel.getByRole('list', { name: 'Active timers' })).toContainText('Every 500 ms');
    await expect(panel.getByRole('region', { name: 'Inactivity timeout' })).toContainText(
      '10000 ms',
    );
    await panel.getByRole('button', { name: 'Trace', exact: true }).click();
    await panel
      .locator('[data-event="timer"][data-outcome="handled"]')
      .last()
      .getByRole('button', { name: 'Use event in trial' })
      .click();
    await expect(panel.getByRole('textbox', { name: 'Timer name', exact: true })).toHaveValue(
      'pulse',
    );
    await panel.getByRole('button', { name: 'Run isolated trial', exact: true }).click();
    await expect(panel.getByRole('region', { name: 'Trial result', exact: true })).toContainText(
      'setTimerPeriod',
    );
  } finally {
    await request.dispose();
  }
});

test('REST and MCP share Cast membership, message delivery and captured propagation trials', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const project = getStudioProject(graph)!;
  const { spriteId } = fixture;
  const { castId } = project.sprites.find(({ id }) => id === spriteId)!;
  fixture.definition.source = `parameter recipient as text
on spriteActivated
  set the floatPrecision to 3
  put random(6)
  send "skip" to sprite recipient
  send "show" to sprite recipient with 47, "ok" after 10 ticks
end
on spriteMessage
  if event.message == "skip" then
    stopEvent
  end if
end`;
  project.behaviorInstances = [{ ...fixture.binding, parameters: { recipient: spriteId } }];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioMessagePropagation).toBe(true);
    expect(initial.capabilities.studioMessageOutput).toBe(true);
    expect(initial.capabilities.studioLingoClock).toBe(true);
    expect(initial.capabilities.studioDateObjects).toBe(true);
    expect(initial.capabilities.studioNumericConversions).toBe(true);
    expect(initial.capabilities.studioMath).toBe(true);
    expect(initial.capabilities.studioRandom).toBe(true);
    expect(initial.capabilities.studioFloatPrecision).toBe(true);
    expect(initial.capabilities.studioValueExpressions).toBe(true);
    expect(initial.capabilities.studioDecimalState).toBe(true);
    const definition = {
      id: randomUUID(),
      name: 'Member receiver',
      version: 4,
      source: `property factor as decimal = 1.25
global subtotal as decimal = 0.125
property departure as date = date(20240228)
global arrival as date = date("20240229")
on castMessage
  if textArgument(2) == "ok" then
    put textArgument(2)
    put the long time
    put the timer
    put the floatPrecision
    put float(7) / 2
    the floatPrecision = -3
    put string(float(7) / 2)
    put sqrt(3)
    local original as number = the randomSeed
    put random(6)
    set the randomSeed to original
    put random(6)
    local formula as text = "3 + 2 * 4"
    put value(formula)
    put value("the sqrt of" && "9")
    put value("1" & "2")
    put voidP(value("penny"))
    set factor to value("factor * 2")
    set subtotal to subtotal + factor
    put arrival - departure
    departure = the systemDate
    arrival = departure + 90
    put arrival - departure
    set opacity of sprite to numberArgument(1)
    pass
  end if
  set opacity of sprite to 1
end`,
    };
    const binding = {
      id: randomUUID(),
      definitionId: definition.id,
      enabled: true,
      parameters: {},
    };
    await mcp(path + '/commands', 'POST', {
      baseVersion: initial.baseVersion,
      actions: [
        { type: 'behavior.definition.upsert', scope: 'cast', definition },
        { type: 'behavior.binding.upsert', target: { castId }, binding },
      ],
    });
    const doc = await rest<StudioDocument>(path);
    expect(doc.project?.castBehaviors).toEqual([{ ...binding, castId }]);
    await approveScriptedStageSource(page, fixture);
    const window = page.getByRole('button', { name: 'Window', exact: true });
    await window.click();
    await page.getByRole('button', { name: 'Open Code', exact: true }).click();
    const code = page.getByRole('region', { name: 'Code panel', exact: true });
    await code.getByRole('combobox', { name: 'Code scope' }).selectOption('cast');
    await code.getByRole('combobox', { name: 'Cast member for code' }).selectOption(castId);
    const editor = code.getByRole('region', { name: /Cast Behaviors for/ });
    await editor
      .getByRole('combobox', { name: 'Saved Behavior', exact: true })
      .selectOption(definition.id);
    await editor.getByRole('button', { name: 'Review saved source', exact: true }).click();
    await editor.getByRole('button', { name: 'Allow saved source', exact: true }).click();
    const started = await rest<Run>(
      path + '/runs',
      'POST',
      { baseVersion: doc.baseVersion, durationSeconds: 20, seed: 42 },
      201,
    );
    const run = path + '/runs/' + started.id;
    await rest(run + '/controls', 'POST', { kind: 'play' });
    await expect.poll(async () => (await rest<Run>(run)).state?.score.started).toBe(true);
    await mcp(run + '/controls', 'POST', { kind: 'sprite-activate', spriteId });
    await expect(page.locator(`.studio-stage-viewport [data-sprite-id="${spriteId}"]`)).toHaveCSS(
      'opacity',
      '0.47',
    );
    await rest(run + '/controls', 'POST', { kind: 'pause' });
    const paused = await mcp<Run>(run);
    const trace = paused.state!.behaviors!.trace;
    expect(paused.state!.behaviors).not.toHaveProperty('output');
    // The sender used the first roll. The Cast handler repeats the second by restoring its entry seed.
    const entrySeed = 2_469_239_359;
    const afterRoll = 2_119_769_092;
    expect(paused.state!.behaviors!.randomSeed).toBe(afterRoll);
    expect(paused.state!.behaviors!.floatPrecision).toBe(-3);
    const arrival = {
      year: expect.any(Number),
      month: expect.any(Number),
      day: expect.any(Number),
      seconds: expect.any(Number),
    };
    expect(paused.state!.behaviors!.globals).toEqual({ subtotal: 2.625, arrival });
    expect(paused.state!.behaviors!.instanceProperties).toContainEqual(
      expect.objectContaining({
        instanceId: binding.id,
        values: { factor: 2.5, departure: arrival },
      }),
    );
    expect(trace.filter((row) => row.message?.outcome === 'handled')).toMatchObject([
      { event: { kind: 'spriteMessage', message: 'skip' }, propagation: 'stopEvent' },
      { event: { kind: 'spriteMessage', message: 'show' } },
      {
        event: { kind: 'castMessage', message: 'show', castId, spriteId },
        propagation: 'pass',
        randomSeed: entrySeed,
        floatPrecision: 3,
      },
    ]);
    const source = {
      kind: 'captured',
      runId: started.id,
      snapshotId: paused.snapshotId,
      traceIndex: trace.findIndex(
        (row) => row.event.kind === 'castMessage' && row.message?.outcome === 'handled',
      ),
    };
    const trial = await rest(path + '/behavior-trials', 'POST', { source });
    expect(await mcp(path + '/behavior-trials', 'POST', { source })).toEqual(trial);
    const expressionOutput = ['11', '3', '12', 'true', '1', '90'].map((text) => ({ text }));
    const capturedState = {
      initialProperties: { factor: 1.25, departure: { year: 2024, month: 2, day: 28 } },
      properties: { factor: 2.5, departure: arrival },
      initialGlobals: { subtotal: 0.125, arrival: { year: 2024, month: 2, day: 29 } },
      globals: { subtotal: 2.625, arrival },
    };
    expect(trial).toMatchObject({
      source: { scope: 'cast' },
      result: {
        ok: true,
        propagation: 'pass',
        event: { castId, spriteId },
        clock: {
          epochMs: expect.any(Number),
          locale: expect.any(String),
          timeZone: expect.any(String),
        },
        timerStartTick: 0,
        randomSeed: entrySeed,
        nextRandomSeed: afterRoll,
        floatPrecision: 3,
        nextFloatPrecision: -3,
        ...capturedState,
        output: [
          { text: 'ok', line: 7, column: 5 },
          { text: expect.any(String) },
          { text: expect.any(String) },
          { text: '3' },
          { text: '3.500' },
          { text: '3.5' },
          { text: '2' },
          { text: '3' },
          { text: '3' },
          ...expressionOutput,
        ],
        effects: [
          { kind: 'setFloatPrecision', precision: -3 },
          { kind: 'setRandomSeed', seed: entrySeed },
          { kind: 'setSpriteOpacity', percent: 47 },
        ],
      },
    });
    await window.click();
    await page.getByRole('button', { name: 'Open Behavior diagnostics', exact: true }).click();
    const panel = page.getByRole('region', { name: 'Behavior diagnostics panel', exact: true });
    const override = {
      source,
      clock: {
        epochMs: 1798757999000 - Math.floor(trace[source.traceIndex].event.tick / 3),
        locale: 'sv-SE',
        timeZone: 'Europe/Stockholm',
      },
      timerStartTick: trace[source.traceIndex].event.tick,
      randomSeed: 0,
      floatPrecision: 0,
    };
    const repeated = await rest(path + '/behavior-trials', 'POST', override);
    expect(await mcp(path + '/behavior-trials', 'POST', override)).toEqual(repeated);
    expect(repeated).toMatchObject({
      result: {
        ok: true,
        clock: override.clock,
        timerStartTick: override.timerStartTick,
        randomSeed: 0,
        nextRandomSeed: 2_469_239_317,
        floatPrecision: 0,
        nextFloatPrecision: -3,
        ...capturedState,
        properties: { factor: 2.5, departure: { year: 2026, month: 12, day: 31, seconds: 86399 } },
        globals: { subtotal: 2.625, arrival: { year: 2027, month: 3, day: 31, seconds: 86399 } },
        output: [
          { text: 'ok' },
          { text: expect.any(String) },
          { text: '0' },
          { text: '0' },
          { text: '4' },
          { text: '3.5' },
          { text: '2' },
          { text: '1' },
          { text: '1' },
          ...expressionOutput,
        ],
        effects: [
          { kind: 'setFloatPrecision', precision: -3 },
          { kind: 'setRandomSeed', seed: 0 },
          { kind: 'setSpriteOpacity', percent: 47 },
        ],
      },
    });
    expect((await rest<Run>(run)).state!.behaviors).toMatchObject({
      randomSeed: afterRoll,
      floatPrecision: -3,
      globals: paused.state!.behaviors!.globals,
    });
    const row = panel.locator('[data-event="castMessage"][data-message-outcome="handled"]');
    await expect(row).toContainText('Propagation · pass');
    await row.getByRole('button', { name: 'Use event in trial' }).click();
    await expect(panel.getByRole('textbox', { name: 'Cast member ID' })).toHaveValue(castId);
    await panel.getByRole('button', { name: 'Run isolated trial', exact: true }).click();
    await expect(panel.getByRole('region', { name: 'Trial result', exact: true })).toContainText(
      'Propagation · pass',
    );
  } finally {
    await request.dispose();
  }
});

test('broadcasts typed arguments to active Score listeners and reproduces the audience in trials', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const project = getStudioProject(graph)!;
  fixture.definition.source = `property heard as boolean = false
on spriteActivated
  send "paint" to all sprites with 48, "show", true, 1.0 after 150 ticks into heard
end
on spriteMessage
  if event.argumentCount == 4 and textArgument(2) == "show" and booleanArgument(3) and argumentType(4) == "decimal" then
    set opacity of sprite to numberArgument(1)
  end if
end`;
  // The listening sprite in a future span must stay out of the captured audience.
  project.behaviorInstances = project.behaviorInstances!.map((binding) => ({
    ...binding,
    parameters: {},
  }));
  await openScriptedStage(page, fixture);
  await approveScriptedStageSource(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const doc = await rest<StudioDocument>(path);
    expect(doc.capabilities).toMatchObject({
      studioMessageBroadcast: true,
      studioMessageArguments: true,
    });
    const started = await mcp<Run>(
      path + '/runs',
      'POST',
      { baseVersion: doc.baseVersion, durationSeconds: 20 },
      201,
    );
    const run = path + '/runs/' + started.id;
    await rest(run + '/controls', 'POST', { kind: 'play' });
    await expect.poll(async () => (await rest<Run>(run)).state?.score.started).toBe(true);
    await mcp(run + '/controls', 'POST', { kind: 'sprite-activate', spriteId: fixture.spriteId });
    const art = page.locator(`.studio-stage-viewport [data-sprite-id="${fixture.spriteId}"]`);
    await expect(art).toHaveCSS('opacity', '0.48');
    await rest(run + '/controls', 'POST', { kind: 'pause' });
    const paused = await mcp<Run>(run);
    const trace = paused.state!.behaviors!.trace;
    const listenerSpriteIds = [fixture.spriteId, fixture.offstageId];
    const args = [
      { type: 'number', value: 48 },
      { type: 'text', value: 'show' },
      { type: 'boolean', value: true },
      { type: 'decimal', value: 1 },
    ];
    const index = trace.findIndex(
      (row) => row.event.kind === 'spriteActivated' && row.outcome === 'handled',
    );
    expect(trace[index].listenerSpriteIds).toEqual(listenerSpriteIds);
    expect(trace.filter((row) => row.message?.outcome === 'handled')).toMatchObject(
      listenerSpriteIds.map((spriteId) => ({
        event: { kind: 'spriteMessage', args, spriteId },
        message: { args, recipientSpriteId: spriteId },
      })),
    );
    const trials = path + '/behavior-trials';
    const source = {
      kind: 'captured',
      runId: started.id,
      snapshotId: paused.snapshotId,
      traceIndex: index,
    };
    const captured = await mcp(trials, 'POST', { source });
    expect(captured).toMatchObject({
      result: {
        ok: true,
        listenerSpriteIds,
        properties: { heard: true },
        effects: [{ kind: 'spriteBroadcast', spriteIds: listenerSpriteIds, args }],
      },
    });
    expect(await rest(trials, 'POST', { source })).toEqual(captured);
    expect(await rest(trials, 'POST', { source, listenerSpriteIds: [] })).toMatchObject({
      result: {
        ok: true,
        properties: { heard: false },
        effects: [{ kind: 'spriteBroadcast', spriteIds: [] }],
      },
    });
    const receiver = {
      ...source,
      traceIndex: trace.findIndex((row) => row.message?.outcome === 'handled'),
    };
    const inbound = await rest(trials, 'POST', { source: receiver });
    expect(inbound).toMatchObject({
      result: { ok: true, event: { args }, effects: [{ kind: 'setSpriteOpacity', percent: 48 }] },
    });
    expect(await mcp(trials, 'POST', { source: receiver })).toEqual(inbound);

    await page.getByRole('button', { name: 'Window', exact: true }).click();
    await page.getByRole('button', { name: 'Open Behavior diagnostics', exact: true }).click();
    const diagnostics = page.getByRole('region', {
      name: 'Behavior diagnostics panel',
      exact: true,
    });
    const activation = diagnostics.locator(
      '[data-event="spriteActivated"][data-outcome="handled"]',
    );
    await expect(activation).toContainText('Active listeners · 2');
    await activation.getByRole('button', { name: 'Use event in trial' }).click();
    await diagnostics.getByText('Simulated listeners', { exact: true }).click();
    const listeners = diagnostics.getByRole('textbox', { name: 'Listener sprite IDs' });
    await expect(listeners).toHaveValue(listenerSpriteIds.join('\n'));
    await listeners.fill('');
    const tryIt = diagnostics.getByRole('button', { name: 'Run isolated trial', exact: true });
    await tryIt.click();
    const result = diagnostics.getByRole('region', { name: 'Trial result', exact: true });
    await expect(result).toContainText('"spriteIds": []');
    await diagnostics.getByRole('button', { name: 'Trace', exact: true }).click();
    const incoming = diagnostics
      .locator('[data-event="spriteMessage"][data-message-outcome="handled"]')
      .first();
    await expect(incoming).toContainText('Argument 2 · text · "show"');
    await incoming.getByRole('button', { name: 'Use event in trial' }).click();
    await expect(diagnostics.getByRole('textbox', { name: 'Argument 2 value' })).toHaveValue(
      'show',
    );
    await expect(diagnostics.getByRole('combobox', { name: 'Argument 4 type' })).toHaveValue(
      'decimal',
    );
    await diagnostics.getByRole('spinbutton', { name: 'Payload value' }).fill('61');
    await tryIt.click();
    await expect(result).toContainText('"percent": 61');
    await expect(art).toHaveCSS('opacity', '0.48');
    expect((await rest<Run>(run)).state!.behaviors).toEqual(paused.state!.behaviors);
  } finally {
    await request.dispose();
  }
});

test('delivers an activated sprite message through REST and MCP while Score is held', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const graph = fixture.envelope.graph;
  const project = getStudioProject(graph)!;
  const recipientSpriteId = fixture.decorativeId;
  const recipientSpanId = randomUUID();
  const delayTicks = 1500;
  const messageName = 'stage-update';
  const sender = {
    ...fixture.definition,
    name: 'Send a Stage update',
    source: `parameter recipient as text
parameter observer as text
on spriteActivated
  send "${messageName}" to sprites [recipient, observer] with 37 after ${delayTicks} ticks
end`,
  };
  const recipient = {
    id: randomUUID(),
    name: 'Receive a Stage update',
    version: 4,
    source: `property receivedFrom as text = ""
on spriteMessage
  if event.message == "${messageName}" and event.payloadType == "number" then
    set receivedFrom to event.senderBindingId
    set opacity of sprite to event.numberValue
  end if
end`,
  };
  const receiverBindingId = randomUUID();
  graph.diagram.settings.behaviors = { definitions: [sender, recipient], bindings: [] };
  project.cues = [];
  project.spans = [
    {
      id: recipientSpanId,
      spriteId: recipientSpriteId,
      channelId: project.channels[0].id,
      firstFrame: 0,
      endFrame: project.scenes[0].frameCount,
    },
  ];
  project.behaviorInstances = [
    {
      ...fixture.binding,
      parameters: { recipient: recipientSpriteId, observer: fixture.spriteId },
    },
    {
      id: receiverBindingId,
      spriteId: recipientSpriteId,
      definitionId: recipient.id,
      enabled: true,
      parameters: {},
    },
  ];

  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const graphPath = `/diagrams/${graph.diagram.id}`;
    const studio = `${graphPath}/studio`;
    const runs = `${studio}/runs`;
    const document = await rest<StudioDocument>(studio);
    expect(document.capabilities.studioMessages).toBe(true);
    expect(document.capabilities.studioMessagePayloads).toBe(true);
    expect(document.capabilities.studioMessageGroups).toBe(true);
    expect(document.capabilities.studioFunctions).toBe(true);
    const start = { baseVersion: document.baseVersion, durationSeconds: 20 };
    await approveScriptedStageSource(page, { ...fixture, definition: sender });
    expect(await mcp(runs, 'POST', start, 403)).toMatchObject({
      code: 'SIMULATION_BEHAVIOR_NOT_APPROVED',
    });
    await approveScriptedStageSource(
      page,
      { spriteId: recipientSpriteId, definition: recipient },
      decorative,
    );
    const saved = await rest<Graph>(graphPath);
    const started = await rest<Run>(runs, 'POST', start, 201);
    const run = `${runs}/${started.id}`;
    const controls = `${run}/controls`;
    await mcp(controls, 'POST', { kind: 'hold' });
    await rest(controls, 'POST', { kind: 'play' });
    await expect
      .poll(() => rest<Run>(run))
      .toMatchObject({
        status: 'running',
        state: { score: { held: true, started: true }, behaviors: { spriteOpacity: [] } },
      });
    const held = (await rest<Run>(run)).state!.score;
    const artwork = page.locator(`.studio-stage-viewport [data-sprite-id="${recipientSpriteId}"]`);
    await expect(artwork).toHaveCSS('opacity', '1');

    const activated = await rest<Run>(controls, 'POST', {
      kind: 'sprite-activate',
      spriteId: fixture.spriteId,
    });
    expect(activated.acceptedActivationTick).toBeDefined();
    await expect(artwork).toHaveCSS('opacity', '0.37');
    await rest(controls, 'POST', { kind: 'pause' });
    await expect.poll(async () => (await rest<Run>(run)).status).toBe('paused');
    const { state } = await mcp<Run>(run);
    expect(state).toMatchObject({
      status: 'paused',
      score: { held: true, position: held.position, arrivalOrdinal: held.arrivalOrdinal },
      behaviors: {
        spriteOpacity: [{ spriteId: recipientSpriteId, spanId: recipientSpanId, percent: 37 }],
        instanceProperties: expect.arrayContaining([
          expect.objectContaining({
            instanceId: receiverBindingId,
            values: { receivedFrom: fixture.binding.id },
          }),
        ]),
      },
    });
    const trace = state!.behaviors!.trace.filter((entry) => entry.message);
    const sentTick = activated.acceptedActivationTick!;
    const payload = { type: 'number', value: 37 };
    const details = {
      payload,
      name: messageName,
      recipientSpriteId,
      senderSpriteId: fixture.spriteId,
      senderBindingId: fixture.binding.id,
      sequence: 1,
      sentTick,
      dueTick: sentTick + delayTicks,
    };
    expect(trace).toMatchObject([
      {
        instanceId: fixture.binding.id,
        event: { kind: 'spriteActivated', input: 'api', tick: sentTick },
        message: { ...details, outcome: 'queued' },
      },
      {
        message: {
          ...details,
          sequence: 2,
          recipientSpriteId: fixture.spriteId,
          outcome: 'queued',
        },
      },
      {
        instanceId: receiverBindingId,
        event: {
          ...held.position,
          kind: 'spriteMessage',
          spriteId: recipientSpriteId,
          spanId: recipientSpanId,
          tick: details.dueTick,
          message: messageName,
          payload,
        },
        message: { ...details, outcome: 'handled' },
      },
      {
        message: {
          ...details,
          sequence: 2,
          recipientSpriteId: fixture.spriteId,
          outcome: 'unhandled',
        },
      },
    ]);

    const savedTrial = {
      source: {
        kind: 'saved',
        scope: 'sprite',
        definitionId: recipient.id,
        baseVersion: document.baseVersion,
      },
      event: { ...trace[2].event, payload: { type: 'number', value: 42 } },
    };
    const trials = studio + '/behavior-trials';
    const trial = await mcp(trials, 'POST', savedTrial);
    expect(trial).toMatchObject({
      result: {
        ok: true,
        event: savedTrial.event,
        effects: [{ kind: 'setSpriteOpacity', percent: 42 }],
      },
    });
    expect(await rest(trials, 'POST', savedTrial)).toEqual(trial);
    await page.getByRole('button', { name: 'Window', exact: true }).click();
    await page.getByRole('button', { name: 'Open Behavior diagnostics', exact: true }).click();
    const diagnostics = page.getByRole('region', {
      name: 'Behavior diagnostics panel',
      exact: true,
    });
    const delivery = diagnostics.locator(
      '[data-event="spriteMessage"][data-message-outcome="handled"]',
    );
    await expect(delivery).toContainText('Payload · number · 37');
    await delivery.getByRole('button', { name: 'Use event in trial' }).click();
    const value = diagnostics.getByRole('spinbutton', { name: 'Payload value', exact: true });
    await expect(
      diagnostics.getByRole('combobox', { name: 'Payload type', exact: true }),
    ).toHaveValue('number');
    await expect(value).toHaveValue('37');
    await value.fill('42');
    await diagnostics.getByRole('button', { name: 'Run isolated trial', exact: true }).click();
    await expect(
      diagnostics.getByRole('region', { name: 'Trial result', exact: true }),
    ).toContainText('"percent": 42');
    await expect(artwork).toHaveCSS('opacity', '0.37');
    expect((await rest<Run>(run)).state!.behaviors).toEqual(state!.behaviors);
    expect(await rest<Graph>(graphPath)).toEqual(saved);
  } finally {
    await request.dispose();
  }
});

test('duplicates a saved Studio diagram through REST and MCP without changing the open source', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = new URL('../fixtures/studio/project.json', import.meta.url);
  const { graph } = JSON.parse(await readFile(fixture, 'utf8')) as StudioEnvelope;
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fileURLToPath(fixture));
  const heading = page.getByRole('heading', { name: graph.diagram.name, level: 1 });
  await expect(heading).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const sourcePath = `/diagrams/${graph.diagram.id}`;
    const studioPath = `${sourcePath}/studio`;
    const duplicatePath = `${studioPath}/duplicate`;
    await bridgeAccess(page, request, 'read', bridge);
    const { capabilities, baseVersion } = await rest<StudioDocument>(studioPath);
    expect(capabilities.duplicateProject).toBe(true);
    const body = { name: 'Intake experiment', baseVersion };
    await mcp(duplicatePath, 'POST', body, 403);
    await bridgeAccess(page, request, 'write');
    const saved = await rest<Graph>(sourcePath);
    const before = await rest<Diagram[]>('/diagrams');
    expect(await mcp(duplicatePath, 'POST', { name: body.name }, 428)).toMatchObject({
      code: 'VERSION_REQUIRED',
    });
    expect(
      await rest(duplicatePath, 'POST', { ...body, baseVersion: baseVersion + 1 }, 409),
    ).toMatchObject({ code: 'VERSION_CONFLICT' });
    expect(await mcp(duplicatePath, 'POST', { ...body, name: '   ' }, 422)).toMatchObject({
      code: 'STUDIO_INVALID_INPUT',
    });
    expect(await rest<Diagram[]>('/diagrams')).toEqual(before);
    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    type Copy = { diagramId: string; baseVersion: number; name: string };
    const copy = await mcp<Copy>(duplicatePath, 'POST', body, 201, operationId);
    expect(copy).toEqual({
      diagramId: expect.any(String),
      baseVersion: expect.any(Number),
      name: body.name,
    });
    expect(copy.diagramId).not.toBe(graph.diagram.id);
    expect(await rest(duplicatePath, 'POST', body, 201, operationId)).toEqual(copy);
    const second = await rest<Copy>(duplicatePath, 'POST', body, 201);
    expect(second.diagramId).not.toBe(copy.diagramId);
    expect(second.diagramId).not.toBe(graph.diagram.id);
    expect((await rest<Diagram[]>('/diagrams')).map(({ id }) => id).sort()).toEqual(
      [...before.map(({ id }) => id), copy.diagramId, second.diagramId].sort(),
    );

    const copied = await mcp<Graph>(`/diagrams/${copy.diagramId}`);
    expect(copied.diagram.version).toBe(copy.baseVersion);
    const originalProject = getStudioProject(saved)!;
    const copiedProject = getStudioProject(copied)!;
    const [sprite] = copiedProject.sprites;
    const [span] = copiedProject.spans;
    const node = copied.nodes.find(({ id }) => id === sprite.nodeId);
    expect(copiedProject.sprites.map(({ name }) => name)).toEqual(
      originalProject.sprites.map(({ name }) => name),
    );
    expect(sprite.id).not.toBe(originalProject.sprites[0].id);
    expect(sprite.castId).toBe(copiedProject.cast[0].id);
    expect(node?.title).toBe(saved.nodes[0].title);
    expect(node?.id).not.toBe(saved.nodes[0].id);
    expect(span.spriteId).toBe(sprite.id);
    expect(span.channelId).toBe(copiedProject.channels[0].id);
    expect(copiedProject.behaviorInstances?.[0]?.spriteId).toBe(sprite.id);
    expect(await rest<Graph>(sourcePath)).toEqual(saved);
    await expect(heading).toBeVisible();
  } finally {
    await request.dispose();
  }
});

test('shares encrypted Cast collections across Studio, REST and MCP', async ({
  page,
  playwright,
}) => {
  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGOQCFj1HwADqAISPsQJ+QAAAABJRU5ErkJggg==';
  const bytes = Buffer.from(png, 'base64');
  const original = {
    formatVersion: 1 as const,
    mime: 'image/png' as const,
    encoding: 'base64' as const,
    data: png,
    byteLength: bytes.length,
    widthPx: 1,
    heightPx: 1,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
  const definition = {
    id: 'workshop-navigation',
    name: 'Workshop navigation',
    version: 4 as const,
    source: 'parameter destination as text\non spriteActivated\n  go to marker destination\nend',
    draftSource: 'on spriteEntered\n  set opacity of sprite to 87\nend',
  };
  function project(title: string, markerName: string) {
    const graph = blankGraph(title);
    const saved = emptyStudioProject();
    const scene = { id: randomUUID(), name: 'Opening', frameCount: 48 };
    const marker = { id: randomUUID(), sceneId: scene.id, name: markerName, frame: 16 };
    const asset = { ...original, id: randomUUID() };
    const image = {
      id: randomUUID(),
      name: 'Workshop sketch',
      content: { kind: 'asset' as const, assetId: asset.id },
    };
    saved.scenes.push(scene);
    saved.markers = [marker];
    saved.assets.push(asset);
    saved.cast.push(image);
    graph.diagram.settings.behaviors = { bindings: [], definitions: [definition] };
    return { graph, saved, marker, image, asset };
  }
  const source = project('Cast bridge source', 'Source detail');
  const destination = project('Cast bridge destination', 'Destination detail');
  const button = {
    id: randomUUID(),
    name: 'Continue workshop',
    content: {
      kind: 'button' as const,
      text: 'Continue',
      action: { kind: 'goto' as const, markerId: source.marker.id },
    },
  };
  source.saved.cast.push(button);
  const openProject = async (fixture: typeof source) => {
    const { graph, saved } = fixture;
    const envelope: StudioEnvelope = {
      format: 'visual-nerve-studio',
      formatVersion: 1,
      graph: withStudioProject(graph, saved),
    };
    await page.getByLabel('Import file', { exact: true }).setInputFiles({
      name: 'studio-cast-collection-project.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(envelope)),
    });
    await expect(
      page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
    ).toBeVisible();
    return `/diagrams/${graph.diagram.id}`;
  };

  const bridge = new URL(bridgeOrigin!);
  await openWorkspace(page);
  const sourcePath = await openProject(source);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const sourceCatalog = `${sourcePath}/studio/cast-collections`;
    await bridgeAccess(page, request, 'write', bridge);
    const savedSource = await rest<Graph>(sourcePath);
    const document = await mcp<StudioDocument>(`${sourcePath}/studio`);
    expect(document.capabilities.castCollections).toBe(true);
    const selection = { memberIds: [source.image.id, button.id], behaviorIds: [definition.id] };
    const create = { ...selection, name: 'Workshop', baseVersion: document.baseVersion };
    const reserved = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const [collection, replayed] = await Promise.all([
      mcp<{ id: string }>(sourceCatalog, 'POST', create, 201, reserved.operationId),
      rest(sourceCatalog, 'POST', create, 201, reserved.operationId),
    ]);
    expect(replayed).toEqual(collection);
    expect(collection).toEqual({
      id: expect.any(String),
      name: 'Workshop',
      members: [
        { id: source.image.id, name: source.image.name, kind: 'asset' },
        { id: button.id, name: button.name, kind: 'button' },
      ],
      behaviors: [{ id: definition.id, name: definition.name, version: 4 }],
    });
    await mcp(sourceCatalog, 'POST', { ...create, name: 'workshop' }, 409);
    expect(await rest<Graph>(sourcePath)).toEqual(savedSource);

    const destinationPath = await openProject(destination);
    const catalog = `${destinationPath}/studio/cast-collections`;
    const collectionPath = `${catalog}/${collection.id}`;
    const before = await rest<Graph>(destinationPath);
    const requested = { ...selection, baseVersion: before.diagram.version };
    await bridgeAccess(page, request, 'read');
    expect(await rest(catalog)).toEqual({ collections: [collection] });
    await mcp(`${collectionPath}/preview`, 'POST', requested, 403);
    await rest(`${collectionPath}/import`, 'POST', requested, 403);
    await bridgeAccess(page, request, 'write');

    const receipt = await mcp<{ operationId: string }>('/operations', 'POST', {}, 201);
    expect(
      await mcp(`${collectionPath}/preview`, 'POST', requested, 422, receipt.operationId),
    ).toMatchObject({ code: 'INVALID_OPERATION_READ' });
    const preview = await rest(`${collectionPath}/preview`, 'POST', requested);
    expect(await mcp(`${collectionPath}/preview`, 'POST', requested)).toEqual(preview);
    expect(preview).toEqual({
      diagramId: before.diagram.id,
      baseVersion: before.diagram.version,
      members: [
        { id: source.image.id, name: 'Workshop sketch (2)' },
        {
          id: button.id,
          name: button.name,
          marker: { id: source.marker.id, name: source.marker.name },
        },
      ],
      behaviors: [
        {
          id: definition.id,
          name: 'Workshop navigation (2)',
          references: [{ kind: 'marker', name: 'destination' }],
        },
      ],
      destinationMarkers: [destination.marker],
    });
    await rest(`${collectionPath}/import`, 'POST', requested, 422);
    await mcp(
      `${collectionPath}/import`,
      'POST',
      { ...requested, markerTargets: { [button.id]: source.marker.id } },
      422,
    );
    const body = { ...requested, markerTargets: { [button.id]: destination.marker.id } };
    for (const send of [rest, mcp]) {
      expect(
        await send(
          `${collectionPath}/import`,
          'POST',
          {
            ...body,
            markerTargets: { ...body.markerTargets, [source.image.id]: destination.marker.id },
          },
          422,
        ),
      ).toMatchObject({
        error: 'Map destination markers only for selected Cast buttons with a source Score marker.',
      });
    }
    expect(
      await mcp(
        `${collectionPath}/import`,
        'POST',
        { ...body, baseVersion: body.baseVersion + 1 },
        409,
      ),
    ).toMatchObject({ code: 'VERSION_CONFLICT' });
    expect(await rest<Graph>(destinationPath)).toEqual(before);
    const imported = await rest<{
      baseVersion: number;
      memberIds: string[];
      behaviorIds: string[];
    }>(`${collectionPath}/import`, 'POST', body, 201, receipt.operationId);
    expect(await mcp(`${collectionPath}/import`, 'POST', body, 201, receipt.operationId)).toEqual(
      imported,
    );
    expect(await rest(`${collectionPath}/import`, 'POST', body, 409)).toMatchObject({
      code: 'VERSION_CONFLICT',
    });
    expect(imported.baseVersion).toBe(before.diagram.version + 1);
    expect(imported.memberIds).not.toContain(button.id);
    expect(imported.memberIds).not.toContain(source.image.id);
    expect(imported.behaviorIds).not.toContain(definition.id);

    const saved = await mcp<Graph>(destinationPath);
    const savedProject = getStudioProject(saved)!;
    expect(savedProject.assets).toEqual([destination.asset]);
    expect(savedProject.cast.slice(1)).toEqual([
      {
        ...source.image,
        id: imported.memberIds[0],
        name: 'Workshop sketch (2)',
        content: destination.image.content,
      },
      {
        ...button,
        id: imported.memberIds[1],
        content: { ...button.content, action: { kind: 'goto', markerId: destination.marker.id } },
      },
    ]);
    expect(saved.diagram.settings.behaviors).toEqual({
      bindings: [],
      definitions: [
        definition,
        { ...definition, id: imported.behaviorIds[0], name: 'Workshop navigation (2)' },
      ],
    });
    const undo = page.getByRole('button', { name: 'Undo', exact: true });
    await expect(undo).toBeEnabled();
    await undo.click();
    const undone = await rest<Graph>(destinationPath);
    expect(undone.diagram.settings).toEqual(before.diagram.settings);
    expect(await mcp(catalog)).toEqual({ collections: [collection] });
  } finally {
    await request.dispose();
  }
});

test('transfers native Studio project files in chunks through REST and MCP', async ({
  page,
  playwright,
}) => {
  test.setTimeout(120_000);
  const bridge = new URL(bridgeOrigin!);
  const envelope = JSON.parse(
    await readFile(new URL('../fixtures/studio/project.json', import.meta.url), 'utf8'),
  ) as StudioEnvelope;
  const { graph } = envelope;
  graph.diagram.name = 'Saved Studio project 📦';
  const studio = getStudioProject(graph)!;
  const data =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGOQCFj1HwADqAISPsQJ+QAAAABJRU5ErkJggg==';
  const png = Buffer.from(data, 'base64');
  const asset = {
    id: randomUUID(),
    formatVersion: 1 as const,
    mime: 'image/png' as const,
    encoding: 'base64' as const,
    data,
    byteLength: png.length,
    widthPx: 1,
    heightPx: 1,
    sha256: createHash('sha256').update(png).digest('hex'),
  };
  studio.assets.push(asset);
  studio.cast.push({
    id: randomUUID(),
    name: 'Byte-exact original',
    content: { kind: 'asset', assetId: asset.id },
  });
  envelope.graph = withStudioProject(graph, studio);

  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'studio-transfer-fixture.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const heading = page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 });
  await expect(heading).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const exports = '/studio/project-exports';
    const imports = '/studio/project-imports';
    const diagramPath = `/diagrams/${graph.diagram.id}`;
    await bridgeAccess(page, request, 'read', bridge);
    const before = await rest<Graph>(diagramPath);
    const { capabilities, baseVersion } = await mcp<StudioDocument>(`${diagramPath}/studio`);
    expect(capabilities.projectTransfers).toBe(true);
    await mcp(imports, 'POST', { bytes: 42 }, 403);
    expect(
      await mcp(
        exports,
        'POST',
        { diagramId: graph.diagram.id, baseVersion: baseVersion + 1 },
        409,
      ),
    ).toMatchObject({ code: 'VERSION_CONFLICT' });

    const download = await mcp<{ id: string; bytes: number; chunkBytes: number }>(
      exports,
      'POST',
      { diagramId: graph.diagram.id, baseVersion },
      201,
    );
    const chunks: Buffer[] = [];
    let downloadOffset = 0;
    for (let index = 0; downloadOffset < download.bytes; index++) {
      const { offset, nextOffset, complete, data } = await (index % 2 ? mcp : rest)<{
        offset: number;
        nextOffset: number;
        complete: boolean;
        data: string;
      }>(`${exports}/${download.id}?offset=${downloadOffset}&limit=1024`);
      const bytes = Buffer.from(data, 'base64');
      expect(offset).toBe(downloadOffset);
      expect(nextOffset).toBe(downloadOffset + bytes.length);
      expect(nextOffset).toBeGreaterThan(offset);
      expect(complete).toBe(nextOffset === download.bytes);
      chunks.push(bytes);
      downloadOffset = nextOffset;
    }
    expect(chunks.length).toBeGreaterThan(1);
    const file = Buffer.concat(chunks);
    const transferred = JSON.parse(file.toString('utf8')) as StudioEnvelope;
    expect(transferred).toEqual({ format: 'visual-nerve-studio', formatVersion: 1, graph: before });
    await rest(`${exports}/${download.id}`, 'DELETE', undefined, 204);
    await mcp(`${exports}/${download.id}`, 'GET', undefined, 404);
    await bridgeAccess(page, request, 'write');

    type Upload = { id: string; bytes: number; nextOffset: number; chunkBytes: number };
    const begin = (bytes: number) => mcp<Upload>(imports, 'POST', { bytes }, 201);
    const uploadPath = ({ id }: Upload) => `${imports}/${id}`;
    const append = (upload: Upload, offset: number, bytes: Buffer, operationId?: string) =>
      rest<Upload>(
        uploadPath(upload),
        'PUT',
        { offset, data: bytes.toString('base64') },
        200,
        operationId,
      );
    await rest(imports, 'POST', { bytes: 51 * 1024 * 1024 }, 413);
    const corrupt = structuredClone(transferred);
    getStudioProject(corrupt.graph)!.assets[0].sha256 = 'f'.repeat(64);
    const badFile = Buffer.from(JSON.stringify(corrupt));
    const badUpload = await begin(badFile.length);
    await append(badUpload, 0, badFile);
    const beforeList = await rest<Diagram[]>('/diagrams');
    await mcp(`${uploadPath(badUpload)}/commit`, 'POST', {}, 422);
    expect(await rest<Diagram[]>('/diagrams')).toEqual(beforeList);
    await mcp(uploadPath(badUpload), 'DELETE', undefined, 204);

    const abandoned = await begin(file.length);
    const unicodeBoundary = file.indexOf(Buffer.from('📦')) + 1;
    expect(unicodeBoundary).toBeGreaterThan(0);
    await append(abandoned, 0, file.subarray(0, unicodeBoundary));
    await append(abandoned, unicodeBoundary, file.subarray(unicodeBoundary));
    await page.evaluate((size) => {
      const decode = window.createImageBitmap;
      const gate = new Promise<void>((release) =>
        document.addEventListener('release-transfer-image', () => release(), { once: true }),
      );
      window.createImageBitmap = (async (source: ImageBitmapSource, ...options: unknown[]) => {
        if (source instanceof Blob && source.type === 'image/png' && source.size === size) {
          window.createImageBitmap = decode;
          document.documentElement.dataset.transferImage = 'checking';
          await gate;
        }
        return Reflect.apply(decode, window, [source, ...options]);
      }) as typeof createImageBitmap;
    }, png.length);
    const pending = request.post(`/api/v1${uploadPath(abandoned)}/commit`, { data: {} });
    await expect(page.locator('html')).toHaveAttribute('data-transfer-image', 'checking');
    await mcp(uploadPath(abandoned), 'DELETE', undefined, 409);
    await bridgeAccess(page, request, 'read');
    await page.evaluate(() => document.dispatchEvent(new Event('release-transfer-image')));
    expect((await pending).ok()).toBe(false);
    await mcp(uploadPath(abandoned), 'GET', undefined, 404);
    expect(await rest<Diagram[]>('/diagrams')).toEqual(beforeList);
    await bridgeAccess(page, request, 'write');
    await rest(`${uploadPath(abandoned)}/commit`, 'POST', {}, 404);

    // Whitespace keeps the native graph unchanged while the file crosses the 32 MiB bridge limit.
    const largeFile = Buffer.concat([Buffer.alloc(32 * 1024 * 1024, 0x20), file]);
    const upload = await begin(largeFile.length);
    const path = uploadPath(upload);
    await rest(`${path}/commit`, 'POST', {}, 409);
    await mcp(path, 'PUT', { offset: 1, data: 'IA==' }, 409);
    await rest(path, 'PUT', { offset: 0, data: 'IA' }, 422);
    const appendReceipt = await mcp<{ operationId: string }>('/operations', 'POST', {}, 201);
    const first = await append(upload, 0, largeFile.subarray(0, 3), appendReceipt.operationId);
    expect(
      await mcp(path, 'PUT', { offset: 0, data: 'ICAg' }, 200, appendReceipt.operationId),
    ).toEqual(first);
    let nextOffset = first.nextOffset;
    while (nextOffset < largeFile.length) {
      const next = largeFile.subarray(nextOffset, nextOffset + upload.chunkBytes);
      const uploaded = await append(upload, nextOffset, next);
      nextOffset += next.length;
      expect(uploaded.nextOffset).toBe(nextOffset);
    }
    expect(await mcp<Upload>(path)).toEqual({ ...upload, nextOffset: largeFile.length });
    const receipt = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const imported = await mcp<{ diagramId: string; baseVersion: number; name: string }>(
      `${path}/commit`,
      'POST',
      {},
      201,
      receipt.operationId,
    );
    expect(await rest(`${path}/commit`, 'POST', {}, 201, receipt.operationId)).toEqual(imported);
    expect(await mcp<Diagram[]>('/diagrams')).toHaveLength(beforeList.length + 1);
    expect(imported.diagramId).not.toBe(graph.diagram.id);
    expect(imported.name).toBe(graph.diagram.name);
    const copied = await rest<Graph>(`/diagrams/${imported.diagramId}`);
    const copiedStudio = getStudioProject(copied)!;
    expect(copiedStudio.assets).toEqual([{ ...asset, id: expect.any(String) }]);
    expect(copiedStudio.assets[0].id).not.toBe(asset.id);
    expect(copiedStudio.cast.at(-1)?.content).toEqual({
      kind: 'asset',
      assetId: copiedStudio.assets[0].id,
    });
    expect(
      copiedStudio.spans.every(({ spriteId }) =>
        copiedStudio.sprites.some(({ id }) => id === spriteId),
      ),
    ).toBe(true);
    expect(await rest<Graph>(diagramPath)).toEqual(before);
    await expect(heading).toBeVisible();
  } finally {
    await request.dispose();
  }
});

test('keeps missing Chart targets detached across standalone Studio import routes', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    for (const route of ['editor', 'rest', 'mcp'] as const) {
      await test.step(`Import through ${route}`, async () => {
        const graph = blankGraph(`Standalone Studio import · ${route}`);
        const missing = newNode(graph.diagram.id, { title: 'Removed node' });
        const retained = newNode(graph.diagram.id, { title: 'Retained node' });
        const removedConnection = newEdge(graph.diagram.id, missing.id, retained.id);
        graph.nodes.push(retained);

        const control: StudioExploreControl = {
          id: randomUUID(),
          label: 'Use the removed connection',
          help: '',
          unit: '',
          target: { kind: 'edge-enabled', edgeId: removedConnection.id },
          input: { kind: 'boolean', initial: true },
        };
        const step: StudioExplainStep = {
          id: randomUUID(),
          title: 'Original Chart route',
          instruction: '',
          nodeIds: [missing.id, retained.id],
          edgeIds: [removedConnection.id],
          exploreControlIds: [control.id],
          pauseForExperiment: false,
        };
        const envelope: StudioEnvelope = {
          format: 'visual-nerve-studio',
          formatVersion: 1,
          graph: withStudioProject(graph, {
            ...emptyStudioProject(),
            explainSteps: [step],
            exploreControls: [control],
          }),
        };
        const file = Buffer.from(JSON.stringify(envelope));
        if (route === 'editor') {
          await page.getByLabel('Import file', { exact: true }).setInputFiles({
            name: 'missing-chart-targets.json',
            mimeType: 'application/json',
            buffer: file,
          });
          await expect(
            page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
          ).toBeVisible();
        } else {
          const send = route === 'rest' ? rest : mcp;
          const { id } = await send<{ id: string }>(
            '/studio/project-imports',
            'POST',
            { bytes: file.length },
            201,
          );
          const upload = `/studio/project-imports/${id}`;
          await send(upload, 'PUT', { offset: 0, data: file.toString('base64') });
          expect(await send(`${upload}/commit`, 'POST', {}, 201)).toMatchObject({
            diagramId: graph.diagram.id,
          });
        }

        const diagram = `/diagrams/${graph.diagram.id}`;
        const saved = await mcp<StudioDocument>(`${diagram}/studio`);
        const [savedStep] = saved.project!.explainSteps!;
        const [savedControl] = saved.project!.exploreControls!;
        expect(savedStep.nodeIds[1]).toBe(retained.id);
        expect(savedControl.target).toEqual({ kind: 'edge-enabled', edgeId: savedStep.edgeIds[0] });

        await rest(`${diagram}/bulk`, 'POST', {
          baseVersion: saved.baseVersion,
          nodes: [{ id: missing.id, title: 'Unrelated node' }],
          edges: [
            { id: removedConnection.id, sourceNodeId: missing.id, targetNodeId: retained.id },
          ],
        });
        const updated = await mcp<Graph>(diagram);
        expect(updated.nodes.map(({ id }) => id)).toContain(missing.id);
        expect(updated.edges.map(({ id }) => id)).toContain(removedConnection.id);
        expect(getStudioExplainStepMissingReferences(updated, savedStep)).toEqual({
          nodeIds: [savedStep.nodeIds[0]],
          edgeIds: savedStep.edgeIds,
        });
        if (route === 'editor') {
          await page
            .getByRole('group', { name: 'Studio mode', exact: true })
            .getByRole('button', { name: 'Explain', exact: true })
            .click();
          const diagnostics = page.getByRole('group', { name: 'Missing Chart references' });
          await expect(diagnostics.getByText(`Missing node ${savedStep.nodeIds[0]}`)).toBeVisible();
          await expect(diagnostics.getByText(`Missing link ${savedStep.edgeIds[0]}`)).toBeVisible();
        }
      });
    }
  } finally {
    await request.dispose();
  }
});

test('shares saved Chart click actions across Inspector, REST, MCP and the running Score', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  const fixture = new URL('../fixtures/studio/project.json', import.meta.url);
  const envelope = JSON.parse(await readFile(fixture, 'utf8')) as StudioEnvelope;
  const { graph } = envelope;
  const project = getStudioProject(graph)!;
  const [unbound, bound] = graph.nodes;
  const [scene] = project.scenes;
  const markerFrame = 30;
  const alternate = { id: randomUUID(), sceneId: scene.id, frame: 15, name: 'Mid-review' };
  project.cues = [
    {
      id: randomUUID(),
      sceneId: scene.id,
      frame: markerFrame,
      action: { kind: 'wait', signal: 'reviewed' },
    },
  ];
  envelope.graph = withStudioProject(graph, project);

  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'chart-activation.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  const charts = page.locator('.studio-charts');
  await charts.getByRole('button', { name: /^fit view$/i }).click();
  await charts.locator(`.react-flow__node[data-id="${bound.id}"]`).click();
  const destination = page
    .getByRole('region', { name: `Behaviors for ${bound.title}` })
    .getByRole('combobox', { name: 'Go to marker' });
  await destination.selectOption({ label: 'Create marker at playhead…' });
  const addMarker = page.getByRole('dialog', { name: `Add and link marker · ${scene.name}` });
  await addMarker.getByLabel('Marker name').fill('Review complete');
  await addMarker.getByLabel('Marker frame').fill(String(markerFrame));
  await addMarker.getByRole('button', { name: 'Add marker', exact: true }).click();
  await expect(addMarker).toBeHidden();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const graphPath = `/diagrams/${graph.diagram.id}`;
    const studio = `${graphPath}/studio`;
    const commands = `${studio}/commands`;
    const validate = `${commands}/validate`;
    const before = await rest<StudioDocument>(studio);
    expect(await mcp<StudioDocument>(studio)).toEqual(before);
    const [marker] = before.project!.markers!;
    expect(marker).toMatchObject({
      sceneId: scene.id,
      frame: markerFrame,
      name: 'Review complete',
    });
    await expect(destination).toHaveValue(marker.id);
    const [binding] = before.project!.chartBindings!;
    const { id: bindingId } = binding;
    expect(binding).toMatchObject({ nodeId: bound.id, action: { markerId: marker.id } });
    const change = {
      baseVersion: before.baseVersion,
      actions: [
        { type: 'marker.upsert', marker: alternate },
        { type: 'chartBinding.set', nodeId: bound.id, markerId: alternate.id },
      ],
    };
    const rejected = {
      ...change,
      actions: [
        ...change.actions,
        { type: 'chartBinding.set', nodeId: unbound.id, markerId: randomUUID() },
      ],
    };
    const invalid = await rest(commands, 'POST', rejected, 422);
    expect(await mcp(validate, 'POST', rejected, 422)).toEqual(invalid);
    expect(await mcp<StudioDocument>(studio)).toEqual(before);
    const validation = await rest(validate, 'POST', change);
    expect(await mcp(validate, 'POST', change)).toEqual(validation);
    const { operationId: editId } = await rest<{ operationId: string }>(
      '/operations',
      'POST',
      {},
      201,
    );
    const edited = await mcp<AuthoringResult>(commands, 'POST', change, 200, editId);
    expect(await rest(commands, 'POST', change, 200, editId)).toEqual(edited);
    expect(edited.baseVersion).toBe(before.baseVersion + 1);
    expect(edited.results).toEqual([
      { type: 'marker.upsert', id: alternate.id },
      { type: 'chartBinding.set', id: bindingId },
    ]);
    await expect(destination).toHaveValue(alternate.id);
    await destination.selectOption(marker.id);
    await expect(destination).toHaveValue(marker.id);
    const saved = await rest<Graph>(graphPath);
    const projection = await mcp<StudioDocument>(studio);
    expect(projection.baseVersion).toBe(edited.baseVersion + 1);
    expect(projection.project?.chartBindings).toEqual([binding]);
    expect(projection.project?.markers).toEqual([marker, alternate]);
    expect(projection.capabilities).toMatchObject({ chartActivation: true });
    const start = { baseVersion: projection.baseVersion, durationSeconds: 1, seed: 42 };
    const started = await rest<Run>(`${studio}/runs`, 'POST', start, 201);
    const run = `${studio}/runs/${started.id}`;
    const controls = `${run}/controls`;
    const read = () => mcp<Run>(run);
    await expect.poll(read).toMatchObject({ status: 'paused', state: { tick: 0, inputs: [] } });
    const initial = (await read()).state!;
    const activation = { kind: 'chart-activate', nodeId: bound.id };
    const unboundActivation = { ...activation, nodeId: unbound.id };
    for (const send of [rest, mcp]) {
      await send(controls, 'POST', unboundActivation, 422);
      await send(controls, 'POST', { ...activation, nodeId: 'invalid' }, 422);
    }

    const position = { sceneId: scene.id, frame: 5 };
    await rest(controls, 'POST', { kind: 'preview', position });
    await expect.poll(async () => (await read()).state?.preview?.position).toEqual(position);
    await rest(controls, 'POST', activation, 409);
    await mcp(controls, 'POST', activation, 409);
    await mcp(controls, 'POST', { kind: 'leave-preview' });
    await expect.poll(async () => (await read()).state).toEqual(initial);

    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const [accepted, retry] = await Promise.all([
      rest<Run>(controls, 'POST', activation, 200, operationId),
      mcp<Run>(controls, 'POST', activation, 200, operationId),
    ]);
    expect(retry).toEqual(accepted);
    expect(accepted).toMatchObject({
      id: started.id,
      status: 'paused',
      acceptedActivationTick: expect.any(Number),
    });
    expect(await mcp(`/operations/${operationId}`)).toMatchObject({
      state: 'succeeded',
      status: 200,
      result: accepted,
    });
    expect(await mcp(controls, 'POST', unboundActivation, 409, operationId)).toMatchObject({
      code: 'OPERATION_CONFLICT',
    });
    await expect.poll(async () => (await read()).state).toEqual({ ...initial, pendingInputs: 1 });

    const score = page.getByRole('region', { name: 'Score controls', exact: true });
    const detail = project.spans.find(({ firstFrame }) => firstFrame === marker.frame)!;
    await score.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator(`.studio-stage [data-sprite-id="${detail.spriteId}"]`)).toBeVisible();
    await expect.poll(async () => (await read()).status).toBe('completed');
    const completed = (await read()).state!;
    const origin = { nodeId: bound.id, bindingId };
    const tick = accepted.acceptedActivationTick;
    expect(completed.inputs).toEqual([
      {
        tick,
        sequence: 1,
        intent: activation,
        chartActivation: { ...origin, markerId: marker.id },
      },
    ]);
    expect(completed.trace.filter((row) => row.kind === 'arrival' && row.via === 'goto')).toEqual([
      expect.objectContaining({
        kind: 'arrival',
        via: 'goto',
        tick,
        position: { sceneId: scene.id, frame: marker.frame },
        markerId: marker.id,
        chartActivation: origin,
      }),
    ]);
    expect(completed.pendingInputs).toBe(0);
    expect(await mcp(controls, 'POST', activation, 200, operationId)).toEqual(accepted);
    await rest(controls, 'POST', activation, 409);
    await mcp(controls, 'POST', activation, 409);
    expect((await rest<Run>(run)).state).toEqual(completed);
    const replay = await mcp<Run>(controls, 'POST', { kind: 'replay' });
    expect(replay.lastReplay).toMatchObject({ tick: completed.tick, inputCount: 1 });
    expect((await rest<Run>(run)).state).toEqual(completed);
    expect(await rest<Graph>(graphPath)).toEqual(saved);

    const linkedNode = `/nodes/${unbound.id}`;
    const dependency = await rest(linkedNode, 'DELETE', undefined, 422);
    expect(dependency).toMatchObject({
      code: 'STUDIO_CHART_NODE_IN_USE',
      error: expect.stringContaining('Intake front'),
      issues: [
        {
          code: 'STUDIO_CHART_NODE_IN_USE',
          path: 'diagram.settings.studio.sprites.0.nodeId',
          message: expect.any(String),
        },
      ],
    });
    expect(await mcp(linkedNode, 'DELETE', undefined, 422)).toEqual(dependency);
    expect(await rest<Graph>(graphPath)).toEqual(saved);

    const boundNode = `/nodes/${bound.id}`;
    expect(await mcp(boundNode, 'DELETE', undefined, 422)).toMatchObject({
      code: 'STUDIO_INVALID',
      error: 'The node for "recipient" is unavailable.',
    });
    expect(await rest<Graph>(graphPath)).toEqual(saved);
    const attachment = project.behaviorInstances!.find(
      ({ parameters }) => parameters.recipient === bound.id,
    )!;
    const detached = await rest<AuthoringResult>(commands, 'POST', {
      baseVersion: projection.baseVersion,
      actions: [
        {
          type: 'behavior.binding.remove',
          target: { spriteId: attachment.spriteId },
          bindingId: attachment.id,
        },
      ],
    });
    await mcp(boundNode, 'DELETE', undefined, 204);
    const removed = await rest<StudioDocument>(studio);
    expect(removed.baseVersion).toBe(detached.baseVersion + 1);
    expect(removed.project?.chartBindings).toBeUndefined();
    expect(removed.project?.markers).toEqual([marker, alternate]);
    expect(removed.project?.sprites).toEqual(project.sprites);
    expect(await mcp<StudioDocument>(studio)).toEqual(removed);
    expect((await rest<Run>(run)).state).toEqual(completed);
    expect((await mcp<Run>(controls, 'POST', { kind: 'replay' })).lastReplay).toMatchObject({
      tick: completed.tick,
      inputCount: 1,
    });

    await rest(`${graphPath}/nodes`, 'POST', { id: bound.id, title: 'New review' }, 201);
    const replaced = await mcp<StudioDocument>(studio);
    expect(replaced.project?.chartBindings).toBeUndefined();
    const rebound = await mcp<AuthoringResult>(commands, 'POST', {
      baseVersion: replaced.baseVersion,
      actions: [{ type: 'chartBinding.set', nodeId: bound.id, markerId: alternate.id }],
    });
    await rest(boundNode, 'DELETE', undefined, 204);
    const removedByRest = await mcp<StudioDocument>(studio);
    expect(removedByRest.baseVersion).toBe(rebound.baseVersion + 1);
    expect(removedByRest.project).toEqual(removed.project);
    await rest(controls, 'POST', { kind: 'stop' });
  } finally {
    await request.dispose();
  }
});

async function downloadStageFrame(page: Page, format: 'svg' | 'png', transparent = false) {
  await page.getByRole('button', { name: 'Export Stage', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export Stage', exact: true });
  await dialog
    .getByRole('combobox', { name: 'Stage export format', exact: true })
    .selectOption(format);
  if (transparent) await dialog.getByLabel('Transparent background', { exact: true }).check();
  const downloaded = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  const bytes = await readFile((await (await downloaded).path())!);
  await expect(dialog).toBeHidden();
  return bytes;
}

test('exports a saved Stage without Score scenes through the editor, REST and MCP', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const name = 'Untimed Stage artwork';
  const frame = { widthPx: 96, heightPx: 64, background: '#123456' };
  const castId = randomUUID();
  const spriteId = randomUUID();
  const graph = withStudioProject(blankGraph(name), {
    ...emptyStudioProject(),
    stageFrame: frame,
    cast: [
      {
        id: castId,
        name: 'Green card',
        content: { kind: 'shape', shape: 'rectangle', style: { fill: '#2b875d' } },
      },
    ],
    sprites: [
      {
        id: spriteId,
        castId,
        name: 'Green card',
        opacity: 1,
        transform: { xPx: 12, yPx: 14, widthPx: 38, heightPx: 22, rotationRad: 0 },
      },
    ],
  });
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'stage-without-score.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
  await expect(page.locator(`.studio-dock-stage [data-sprite-id="${spriteId}"]`)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Score panel', exact: true })).toBeHidden();

  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'read', bridge);
    const diagram = `/diagrams/${graph.diagram.id}`;
    const studio = `${diagram}/studio`;
    const exports = `${studio}/frame-exports`;
    const saved = await rest<Graph>(diagram);
    const original = await rest<StudioDocument>(studio);
    expect(original.activeRunId).toBeUndefined();
    expect(original.project?.scenes).toEqual([]);
    const source = { kind: 'saved', baseVersion: original.baseVersion };
    const svgCommand = { format: 'svg', source };
    const authoredSvg = await downloadStageFrame(page, 'svg');
    expect(authoredSvg.toString()).toContain(frame.background);
    expect(authoredSvg.toString()).toContain('#2b875d');

    const decodePng = (bytes: Buffer) =>
      page.evaluate(async (data) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext('2d')!;
        context.drawImage(image, 0, 0);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        const sample = (x: number, y: number) => {
          const index = (y * canvas.width + x) * 4;
          return Array.from(pixels.subarray(index, index + 4));
        };
        const hash = await crypto.subtle.digest('SHA-256', pixels);
        return {
          width: canvas.width,
          height: canvas.height,
          corner: sample(0, 0),
          artwork: sample(20, 20),
          hash: Array.from(new Uint8Array(hash)),
        };
      }, bytes.toString('base64'));
    const authoredPng = await decodePng(await downloadStageFrame(page, 'png', true));
    expect(authoredPng).toMatchObject({
      width: 96,
      height: 64,
      corner: [0, 0, 0, 0],
      artwork: [43, 135, 93, 255],
    });

    const resultPaths: string[] = [];
    for (const invoke of [rest, mcp]) {
      for (const format of ['svg', 'png'] as const) {
        const job = await invoke<StageFrameExportJobStatus>(
          exports,
          'POST',
          {
            source,
            format,
            ...(format === 'png' ? { transparentBackground: true } : {}),
          },
          201,
        );
        expect(job.source).toEqual(source);
        const jobPath = `${exports}/${job.jobId}`;
        await expect
          .poll(() => invoke<StageFrameExportJobStatus>(jobPath))
          .toMatchObject({
            state: 'succeeded',
            source,
            widthPx: frame.widthPx,
            heightPx: frame.heightPx,
          });
        const resultPath = `${jobPath}/result`;
        resultPaths.push(resultPath);
        const result =
          await invoke<Awaited<ReturnType<typeof stageFrameExportJobs.result>>>(resultPath);
        expect(result).toMatchObject({
          encoding: 'base64',
          complete: true,
          mimeType: format === 'svg' ? 'image/svg+xml' : 'image/png',
        });
        const bytes = Buffer.from(result.data, 'base64');
        expect(bytes).toHaveLength(result.totalBytes);
        if (format === 'svg') expect(bytes).toEqual(authoredSvg);
        else expect(await decodePng(bytes)).toEqual(authoredPng);
      }
      expect(
        await invoke(
          exports,
          'POST',
          { ...svgCommand, source: { ...source, baseVersion: source.baseVersion + 1 } },
          409,
        ),
      ).toMatchObject({ code: 'VERSION_CONFLICT' });
      await invoke(exports, 'POST', { ...svgCommand, source: { kind: 'saved' } }, 428);
      await invoke(exports, 'POST', { ...svgCommand, source: { ...source, position: null } }, 422);
      await invoke(
        exports,
        'POST',
        { ...svgCommand, source: { ...source, position: { sceneId: randomUUID(), frame: 0 } } },
        422,
      );
    }
    expect(await mcp<StudioDocument>(studio)).toEqual(original);
    expect(await rest<Graph>(diagram)).toEqual(saved);

    await page
      .getByRole('button', { name: 'Local only: storage and privacy', exact: true })
      .click();
    await page.getByRole('button', { name: 'Lock now', exact: true }).click();
    await expect(page.getByLabel('Workspace password', { exact: true })).toBeVisible();
    for (const invoke of [rest, mcp]) {
      await invoke(exports, 'POST', svgCommand, 423);
      await invoke(resultPaths.at(-1)!, 'GET', undefined, 423);
    }
  } finally {
    await request.dispose();
  }
});

async function importAnimatedStageFrame(page: Page) {
  const fixture = new URL('../fixtures/studio/project.json', import.meta.url);
  const envelope = JSON.parse(await readFile(fixture, 'utf8')) as StudioEnvelope;
  const project = authored(envelope);
  project.stageFrame = { widthPx: 300, heightPx: 240, background: '#123456' };
  const [scene] = project.scenes;
  const [span] = project.spans;
  project.tracks = [
    {
      id: randomUUID(),
      spanId: span.id,
      property: 'position',
      keyframes: [
        { id: randomUUID(), frame: 0, value: { xPx: 70, yPx: 80 } },
        { id: randomUUID(), frame: 20, value: { xPx: 165, yPx: 80 } },
      ],
    },
  ];
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'stage-frame-export.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const { diagram } = envelope.graph;
  await expect(page.getByRole('heading', { name: diagram.name, level: 1 })).toBeVisible();
  return { password, diagram, scene };
}

test('exports exact saved and published Stage frames through REST and MCP', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  const { password, diagram, scene } = await importAnimatedStageFrame(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const studio = `/diagrams/${diagram.id}/studio`;
    const exports = `${studio}/frame-exports`;
    const jobPath = ({ jobId }: StageFrameExportJobStatus) => `${exports}/${jobId}`;
    type Result = Awaited<ReturnType<typeof stageFrameExportJobs.result>>;
    const bytesOf = async (job: StageFrameExportJobStatus, mimeType: Result['mimeType']) => {
      const path = jobPath(job);
      await expect
        .poll(() => mcp<StageFrameExportJobStatus>(path))
        .toMatchObject({
          jobId: job.jobId,
          state: 'succeeded',
          source: job.source,
          widthPx: 300,
          heightPx: 240,
        });
      const first = await mcp<Result>(`${path}/result?offset=0&limit=7`);
      expect(first).toMatchObject({
        jobId: job.jobId,
        offset: 0,
        nextOffset: 7,
        encoding: 'base64',
        mimeType,
        complete: false,
      });
      const restOfFile = await rest<Result>(`${path}/result?offset=${first.nextOffset}`);
      expect(restOfFile.complete).toBe(true);
      const bytes = Buffer.concat(
        [first, restOfFile].map(({ data }) => Buffer.from(data, 'base64')),
      );
      expect(bytes).toHaveLength(first.totalBytes);
      return bytes;
    };
    await bridgeAccess(page, request, 'read', bridge);
    const { baseVersion, capabilities } = await rest<StudioDocument>(studio);
    expect(capabilities.stageFrameExport).toBe(true);
    const position = { sceneId: scene.id, frame: 8 };
    const source = { kind: 'saved', baseVersion, position };
    const svg = { format: 'svg', source };
    for (const invoke of [rest, mcp])
      await invoke(exports, 'POST', { ...svg, source: { kind: 'saved', baseVersion } }, 422);
    await rest(exports, 'POST', { ...svg, source: { kind: 'saved', position } }, 428);
    await rest(
      exports,
      'POST',
      { ...svg, source: { ...source, baseVersion: baseVersion + 1 } },
      409,
    );
    await mcp(
      exports,
      'POST',
      { ...svg, source: { ...source, position: { ...position, frame: scene.frameCount } } },
      422,
    );
    const preview = page.getByRole('form', { name: 'Preview Score position', exact: true });
    await preview.getByLabel('Preview frame').fill(String(position.frame));
    await preview.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(page.getByText(`Previewing ${scene.name}, frame ${position.frame}`)).toBeVisible();
    const authoredSvg = await downloadStageFrame(page, 'svg');
    const savedExport = await rest<StageFrameExportJobStatus>(exports, 'POST', svg, 201);
    expect(savedExport.source).toEqual(source);
    const svgBytes = await bytesOf(savedExport, 'image/svg+xml');
    expect(svgBytes).toEqual(authoredSvg);
    expect(svgBytes.toString()).toContain('#123456');
    expect(svgBytes.toString()).toContain('>Intake</tspan>');

    const transparentPng = await mcp<StageFrameExportJobStatus>(
      exports,
      'POST',
      { format: 'png', source, transparentBackground: true },
      201,
    );
    const png = await bytesOf(transparentPng, 'image/png');
    const image = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      return {
        width: canvas.width,
        height: canvas.height,
        cornerAlpha: pixels[3],
        hasArtwork: pixels.some((channel, index) => index % 4 === 3 && channel !== 0),
      };
    }, png.toString('base64'));
    expect(image).toEqual({ width: 300, height: 240, cornerAlpha: 0, hasArtwork: true });
    await mcp(`${jobPath(transparentPng)}/result?offset=0&offset=1`, 'GET', undefined, 422);
    await rest(`${jobPath(transparentPng)}/result?limit=786433`, 'GET', undefined, 422);
    expect(await mcp(jobPath(transparentPng), 'DELETE')).toMatchObject({ state: 'cancelled' });
    await rest(jobPath(transparentPng), 'GET', undefined, 404);

    await bridgeAccess(page, request, 'write');
    await rest(jobPath(savedExport), 'GET', undefined, 404);
    expect((await rest<StudioDocument>(studio)).baseVersion).toBe(baseVersion);
    const started = await rest<Run>(`${studio}/runs`, 'POST', { baseVersion }, 201);
    const runPath = `${studio}/runs/${started.id}`;
    const readRun = () => mcp<Run>(runPath);
    await expect
      .poll(readRun)
      .toMatchObject({ snapshotId: expect.any(Number), state: { tick: 0 } });
    const beforePreview = await readRun();
    const controls = `${runPath}/controls`;
    await rest(controls, 'POST', { kind: 'preview', position });
    await expect.poll(readRun).toMatchObject({ state: { tick: 0, preview: { position } } });
    const previewed = await readRun();
    expect(previewed.snapshotId).toBeGreaterThan(beforePreview.snapshotId!);
    const published = {
      kind: 'run',
      runId: started.id,
      baseVersion,
      snapshotId: previewed.snapshotId,
    };
    expect(
      await rest(
        exports,
        'POST',
        { format: 'svg', source: { ...published, snapshotId: beforePreview.snapshotId } },
        409,
      ),
    ).toMatchObject({ code: 'STAGE_EXPORT_SNAPSHOT_CONFLICT' });

    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const command = { format: 'svg', source: published };
    const exported = await mcp<StageFrameExportJobStatus>(
      exports,
      'POST',
      command,
      201,
      operationId,
    );
    expect(await rest(exports, 'POST', command, 201, operationId)).toEqual(exported);
    expect(await bytesOf(exported, 'image/svg+xml')).toEqual(authoredSvg);
    expect(await readRun()).toEqual(previewed);
    expect((await rest<StudioDocument>(studio)).baseVersion).toBe(baseVersion);
    await mcp(controls, 'POST', { kind: 'stop' });
    await rest('/workspace/lock', 'POST', {});
    await expect(page.getByLabel('Workspace password', { exact: true })).toBeVisible();
    await rest(`${jobPath(exported)}/result`, 'GET', undefined, 423);
    await page.getByLabel('Workspace password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(page.getByRole('heading', { name: diagram.name, level: 1 })).toBeVisible();
    await bridgeAccess(page, request, 'read');
    await mcp(`${jobPath(exported)}/result`, 'GET', undefined, 404);
  } finally {
    await request.dispose();
  }
});

test('shares committed Score scenes between the editor, REST and MCP', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  await openWorkspace(page);
  const fixture = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fixture);
  const title = 'Studio · Shared Cast and two sprites';
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const diagrams = await rest<Diagram[]>('/diagrams');
    const diagram = diagrams.find(({ name }) => name === title)!;
    const path = `/diagrams/${diagram.id}/studio`;
    const initial = await mcp<StudioDocument>(path);
    const [opening] = initial.project!.scenes;
    const picker = page.locator('.studio-scene-picker');
    const scenes = picker.getByRole('combobox', { name: 'Scene to edit', exact: true });
    await picker.getByRole('button', { name: 'Add scene', exact: true }).press('Enter');
    await expect(scenes.getByRole('option', { name: 'Scene 2', exact: true })).toHaveCount(1);
    const added = await rest<StudioDocument>(path);
    const [, newScene] = added.project!.scenes;
    await expect(scenes).toHaveValue(newScene.id);
    const revised = { ...newScene, name: 'Credits', frameCount: 150 };
    await mcp(`${path}/commands`, 'POST', {
      baseVersion: added.baseVersion,
      actions: [
        { type: 'scene.upsert', scene: revised },
        { type: 'scene.move', sceneId: revised.id, index: 0 },
      ],
    });
    await expect(scenes.getByRole('option')).toHaveText([
      'Follow playhead',
      revised.name,
      opening.name,
    ]);
    expect((await rest<StudioDocument>(path)).project!.scenes).toEqual([revised, opening]);
    await picker.getByLabel('Scene settings', { exact: true }).click();
    await expect(picker.getByLabel('Scene length in frames', { exact: true })).toHaveValue('150');
    await picker.getByRole('button', { name: 'Remove scene', exact: true }).press('Enter');
    await picker.getByRole('button', { name: 'Confirm scene removal', exact: true }).press('Enter');
    await expect(scenes.getByRole('option')).toHaveText(['Follow playhead', opening.name]);
    expect((await mcp<StudioDocument>(path)).project).toEqual(initial.project);
  } finally {
    await request.dispose();
  }
});

test('matches Studio keyframe animation choices in REST and MCP Stage frame exports', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const { diagram, scene } = await importAnimatedStageFrame(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const graphPath = `/diagrams/${diagram.id}`;
    const studio = `${graphPath}/studio`;
    const exports = `${studio}/frame-exports`;
    const position = { sceneId: scene.id, frame: 8 };
    const formats = ['svg', 'png'] as const;
    const animate = page.getByRole('checkbox', { name: 'Animate keyframes', exact: true });
    const sampleStage = async (animationsEnabled: boolean) => {
      await animate.setChecked(animationsEnabled);
      return {
        svg: await downloadStageFrame(page, 'svg'),
        png: await downloadStageFrame(page, 'png', true),
      };
    };
    const compareExports = async (source: StageFrameExportJobStatus['source']) => {
      const animated = await sampleStage(true);
      const authored = await sampleStage(false);
      for (const format of formats) expect(authored[format]).not.toEqual(animated[format]);
      for (const transport of [rest, mcp]) {
        expect(
          await transport(
            exports,
            'POST',
            { source, format: 'svg', animationsEnabled: 'false' },
            422,
          ),
        ).toMatchObject({
          error: 'animationsEnabled must be a boolean.',
        });
        for (const format of formats) {
          for (const animationsEnabled of [false, true, undefined]) {
            const job = await transport<StageFrameExportJobStatus>(
              exports,
              'POST',
              { source, format, transparentBackground: format === 'png', animationsEnabled },
              201,
            );
            const path = `${exports}/${job.jobId}`;
            await expect
              .poll(async () => (await transport<StageFrameExportJobStatus>(path)).state)
              .toBe('succeeded');
            const result = await transport<Awaited<ReturnType<typeof stageFrameExportJobs.result>>>(
              `${path}/result`,
            );
            expect(result.complete).toBe(true);
            expect(Buffer.from(result.data, 'base64')).toEqual(
              (animationsEnabled === false ? authored : animated)[format],
            );
            await transport(path, 'DELETE');
          }
        }
      }
    };
    await bridgeAccess(page, request, 'read', bridge);
    const saved = await rest<Graph>(graphPath);
    const { baseVersion, capabilities } = await rest<StudioDocument>(studio);
    expect(capabilities.stageFrameExportAnimationToggle).toBe(true);
    const editorPreview = page.getByRole('form', { name: 'Preview Score position', exact: true });
    await editorPreview.getByLabel('Preview frame').fill(String(position.frame));
    await editorPreview.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(page.getByText(`Previewing ${scene.name}, frame ${position.frame}`)).toBeVisible();
    await compareExports({ kind: 'saved', baseVersion, position });
    await page.getByRole('button', { name: 'Return to live Score', exact: true }).click();

    await bridgeAccess(page, request, 'write');
    const started = await rest<Run>(
      `${studio}/runs`,
      'POST',
      { baseVersion, start: position },
      201,
    );
    const runPath = `${studio}/runs/${started.id}`;
    const readRun = () => mcp<Run>(runPath);
    await expect.poll(readRun).toMatchObject({
      status: 'paused',
      snapshotId: expect.any(Number),
      state: { tick: 0, score: { position } },
    });
    const snapshot = await readRun();
    await compareExports({
      kind: 'run',
      runId: snapshot.id,
      baseVersion,
      snapshotId: snapshot.snapshotId!,
    });
    expect(await readRun()).toEqual(snapshot);
    expect(await mcp<Graph>(graphPath)).toEqual(saved);
    await rest(`${runPath}/controls`, 'POST', { kind: 'stop' });
  } finally {
    await request.dispose();
  }
});

test('schedules existing sprites with the same Score and Stage placement through UI, REST and MCP', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const graph = blankGraph('Untimed Stage scheduling parity');
  const project = emptyStudioProject();
  const sceneId = randomUUID();
  const back = { id: randomUUID(), sceneId, name: 'Background layer' };
  const front = { id: randomUUID(), sceneId, name: 'Foreground layer' };
  const secondScene = { id: randomUUID(), name: 'Closing credits', frameCount: 60 };
  const secondBack = {
    id: randomUUID(),
    sceneId: secondScene.id,
    name: 'Credits background',
  };
  const secondFront = { id: randomUUID(), sceneId: secondScene.id, name: 'Credits legend' };
  const sprite = (name: string, fill: string) => {
    const castId = randomUUID();
    project.cast.push({
      id: castId,
      name,
      content: { kind: 'shape', shape: 'rectangle', style: { fill } },
    });
    return {
      id: randomUUID(),
      name,
      castId,
      opacity: 1,
      transform: { xPx: 40, yPx: 40, widthPx: 120, heightPx: 90, rotationRad: 0 },
    };
  };
  const foreground = sprite('Timed foreground', '#103060');
  const untimed = sprite('Untimed legend', '#ff9123');
  project.sprites.push(foreground, untimed);
  project.scenes.push({ id: sceneId, name: 'Opening', frameCount: 60 }, secondScene);
  project.channels.push(back, front, secondBack, secondFront);
  project.spans.push(
    { id: randomUUID(), spriteId: foreground.id, channelId: front.id, firstFrame: 0, endFrame: 24 },
    { id: randomUUID(), spriteId: foreground.id, channelId: back.id, firstFrame: 24, endFrame: 40 },
  );
  project.stageLayerOrder = 'sprite';
  project.stageFrame = { widthPx: 300, heightPx: 240, background: '#ffffff' };
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'schedule-existing-stage-sprite.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const commands = `${studio}/commands`;
    const read = () => mcp<StudioDocument>(studio);
    const exportStage = async (baseVersion: number) => {
      const exports = `${studio}/frame-exports`;
      const { jobId } = await rest<StageFrameExportJobStatus>(
        exports,
        'POST',
        {
          format: 'svg',
          source: { kind: 'saved', baseVersion, position: { sceneId, frame: 0 } },
        },
        201,
      );
      await expect
        .poll(async () => (await rest<StageFrameExportJobStatus>(`${exports}/${jobId}`)).state)
        .toBe('succeeded');
      const result = await mcp<Awaited<ReturnType<typeof stageFrameExportJobs.result>>>(
        `${exports}/${jobId}/result`,
      );
      expect(result.complete).toBe(true);
      return Buffer.from(result.data, 'base64');
    };
    await bridgeAccess(page, request, 'write', bridge);
    const initial = await read();
    expect(initial.capabilities.authoringActions).toContain('sprite.scheduleAtPlayhead');
    await page
      .locator(`.studio-stage-viewport [data-sprite-id="${untimed.id}"]`)
      .getByRole('button', { name: 'Select sprite Untimed legend', exact: true })
      .click();
    const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
    await injectStudioWriteFault(page, 'abort', 'diagrams');
    await inspector.getByRole('button', { name: 'Add to Score', exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
      .toMatchObject({ aborted: true, committed: false });
    const retrySchedule = page.getByRole('button', { name: 'Retry Score placement', exact: true });
    await expect(retrySchedule).toBeVisible({ timeout: 3500 });
    expect(await rest<StudioDocument>(studio)).toEqual(initial);
    expect(await read()).toEqual(initial);
    await retrySchedule.press('Enter');
    await expect(retrySchedule).toBeHidden();
    await expect.poll(async () => (await read()).baseVersion).toBeGreaterThan(initial.baseVersion);
    const fromUI = await read();
    expect(fromUI.project?.sprites).toEqual([untimed, foreground]);
    const span = fromUI.project?.spans.find(({ spriteId }) => spriteId === untimed.id);
    expect(span).toMatchObject({ channelId: back.id, firstFrame: 0, endFrame: 24 });
    const uiSvg = await exportStage(fromUI.baseVersion);
    expect(uiSvg.toString().lastIndexOf('#103060')).toBeGreaterThan(
      uiSvg.toString().lastIndexOf('#ff9123'),
    );
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(async () => (await read()).project).toEqual(initial.project);

    const restored = await read();
    const action = {
      type: 'sprite.scheduleAtPlayhead',
      spriteId: untimed.id,
      spanId: span!.id,
      sceneId,
      frame: 0,
      preferredChannelId: front.id,
    };
    const batch = { baseVersion: restored.baseVersion, actions: [action] };
    const invalid = { ...batch, actions: [action, { ...action, spanId: randomUUID() }] };
    for (const transport of [rest, mcp]) {
      await transport(`${commands}/validate`, 'POST', batch);
      for (const route of [commands, `${commands}/validate`]) {
        expect(await transport(route, 'POST', invalid, 422)).toMatchObject({
          error: 'This sprite already has a placement in Score.',
        });
      }
    }
    expect(await read()).toEqual(restored);
    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const [result, retry] = await Promise.all([
      rest<AuthoringResult>(commands, 'POST', batch, 200, operationId),
      mcp<AuthoringResult>(commands, 'POST', batch, 200, operationId),
    ]);
    expect(result).toEqual(retry);
    expect(result.results).toEqual([
      { type: action.type, id: untimed.id, spanId: span!.id, channelId: back.id },
    ]);
    const fromBridge = await read();
    expect(fromBridge.project).toEqual(fromUI.project);
    expect(await exportStage(fromBridge.baseVersion)).toEqual(uiSvg);

    const score = page.getByRole('region', { name: 'Score panel', exact: true });
    await score
      .getByRole('combobox', { name: 'Scene to edit', exact: true })
      .selectOption(secondScene.id);
    const creditsTrack = score.locator(`[data-channel-id="${secondFront.id}"]`);
    const bounds = (await creditsTrack.boundingBox())!;
    const frame = 12;
    await creditsTrack.click({
      position: {
        x: (bounds.width * (frame + 0.5)) / secondScene.frameCount,
        y: bounds.height / 2,
      },
    });
    await expect(
      score.getByRole('slider', { name: 'Score playhead', exact: true }),
    ).toHaveAttribute('aria-valuenow', String(frame));
    await inspector.getByRole('button', { name: 'Add to Score', exact: true }).click();
    await expect
      .poll(async () => (await read()).baseVersion)
      .toBeGreaterThan(fromBridge.baseVersion);
    const repeatedInUI = await read();
    const secondSpan = repeatedInUI.project?.spans.find(
      ({ channelId }) => channelId === secondFront.id,
    );
    expect(secondSpan).toMatchObject({ spriteId: untimed.id, firstFrame: frame, endFrame: 42 });
    expect(repeatedInUI.project?.sprites).toEqual(fromBridge.project?.sprites);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(async () => (await read()).project).toEqual(fromBridge.project);

    const beforeRepeat = await read();
    const additional = {
      ...action,
      sceneId: secondScene.id,
      preferredChannelId: secondFront.id,
      spanId: secondSpan!.id,
      frame,
    };
    const repeatAction = { ...additional, allowAdditionalSpan: true };
    const repeatBatch = { baseVersion: beforeRepeat.baseVersion, actions: [repeatAction] };
    const overlap = { ...repeatAction, spanId: randomUUID(), frame: frame + 1 };
    for (const transport of [rest, mcp]) {
      await transport(`${commands}/validate`, 'POST', repeatBatch);
      expect(
        await transport(
          `${commands}/validate`,
          'POST',
          { ...repeatBatch, actions: [additional] },
          422,
        ),
      ).toMatchObject({
        error: 'This sprite already has a placement in Score.',
      });
      const mistyped = { ...repeatBatch, actions: [{ ...additional, allowAdditionalSpan: 1 }] };
      expect(await transport(`${commands}/validate`, 'POST', mistyped, 422)).toMatchObject({
        issues: [{ path: 'actions.0.allowAdditionalSpan', message: 'Provide a boolean.' }],
      });
      expect(
        await transport(
          commands,
          'POST',
          { ...repeatBatch, actions: [repeatAction, overlap] },
          422,
        ),
      ).toMatchObject({
        error: 'This sprite already has a placement at Score frame 13.',
      });
    }
    expect(beforeRepeat.capabilities.scheduleAdditionalSpan).toBe(true);
    expect(await read()).toEqual(beforeRepeat);
    const repeatOperation = await mcp<{ operationId: string }>('/operations', 'POST', {}, 201);
    const repeated = await mcp<AuthoringResult>(
      commands,
      'POST',
      repeatBatch,
      200,
      repeatOperation.operationId,
    );
    expect(await rest(commands, 'POST', repeatBatch, 200, repeatOperation.operationId)).toEqual(
      repeated,
    );
    expect(repeated.results).toEqual([
      { type: action.type, id: untimed.id, spanId: secondSpan!.id, channelId: secondFront.id },
    ]);
    expect((await read()).project).toEqual(repeatedInUI.project);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(async () => (await read()).project).toEqual(fromBridge.project);

    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(async () => (await read()).project).toEqual(initial.project);
  } finally {
    await request.dispose();
  }
});

test('relinks Stage artwork through REST and MCP while a run keeps its Chart capture', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const graph = blankGraph('Independent Stage Chart links');
  const intake = newNode(graph.diagram.id, { title: 'Linked intake' });
  const review = newNode(graph.diagram.id, { title: 'Linked review' });
  graph.nodes.push(intake, review);
  const project = emptyStudioProject();
  const chart = {
    id: randomUUID(),
    name: 'Chart artwork',
    content: { kind: 'chartNode' as const },
  };
  const caption = {
    id: randomUUID(),
    name: 'Caption artwork',
    content: { kind: 'text' as const, text: 'Public caption' },
  };
  const [first, second] = [25, 205].map((xPx, index) => ({
    id: randomUUID(),
    castId: chart.id,
    nodeId: intake.id,
    name: `Chart sprite ${index + 1}`,
    locked: true,
    opacity: 1,
    transform: { xPx, yPx: 40, widthPx: 140, heightPx: 70, rotationRad: 0 },
  }));
  const scene = { id: randomUUID(), name: 'Opening', frameCount: 48 };
  const channel = { id: randomUUID(), sceneId: scene.id, name: 'Artwork' };
  const span = {
    id: randomUUID(),
    channelId: channel.id,
    spriteId: first.id,
    firstFrame: 0,
    endFrame: 48,
  };
  project.stageFrame = { widthPx: 400, heightPx: 180, background: '#ffffff' };
  project.cast.push(chart, caption);
  project.sprites.push(first, second);
  project.scenes.push(scene);
  project.channels.push(channel);
  project.spans.push(span);
  project.tracks = [
    {
      id: randomUUID(),
      spanId: span.id,
      property: 'opacity',
      keyframes: [{ id: randomUUID(), frame: 6, value: 0.6 }],
    },
  ];
  const envelope: StudioEnvelope = {
    format: 'visual-nerve-studio',
    formatVersion: 1,
    graph: withStudioProject(graph, project),
  };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'sprite-chart-links.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const artwork = (id: string) => page.locator(`.studio-dock-stage [data-sprite-id="${id}"]`);
  await expect(artwork(first.id).getByText(intake.title, { exact: true })).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const commands = `${studio}/commands`;
    const validate = `${commands}/validate`;
    const saved = await rest<StudioDocument>(studio);
    const relink = { type: 'sprite.update', spriteId: first.id, changes: { nodeId: review.id } };
    const missing = { ...relink, changes: { nodeId: randomUUID() } };
    const badId = await mcp(
      validate,
      'POST',
      { baseVersion: saved.baseVersion, actions: [missing] },
      422,
    );
    expect(badId).toMatchObject({
      code: 'STUDIO_INVALID_INPUT',
      issues: [{ path: 'actions.0.changes.nodeId' }],
    });
    expect(
      await rest(commands, 'POST', { baseVersion: saved.baseVersion, actions: [missing] }, 422),
    ).toEqual(badId);
    const impossible = {
      baseVersion: saved.baseVersion,
      actions: [relink, { ...relink, changes: { nodeId: null } }],
    };
    const badClear = await rest(validate, 'POST', impossible, 422);
    expect(badClear).toMatchObject({
      code: 'STUDIO_INVALID_ACTION',
      issues: [{ path: 'actions.1' }],
    });
    expect(await mcp(commands, 'POST', impossible, 422)).toEqual(badClear);
    expect(await rest<StudioDocument>(studio)).toEqual(saved);

    const started = await rest<Run>(
      `${studio}/runs`,
      'POST',
      { baseVersion: saved.baseVersion, durationSeconds: 2 },
      201,
    );
    const running = `${studio}/runs/${started.id}`;
    const captured = await mcp<Run>(running);
    const change = { baseVersion: saved.baseVersion, actions: [relink] };
    expect(await rest(validate, 'POST', change)).toEqual(await mcp(validate, 'POST', change));
    const committed = await mcp<AuthoringResult>(commands, 'POST', change);
    const updated = await rest<StudioDocument>(studio);
    expect(committed.baseVersion).toBe(saved.baseVersion + 1);
    expect(updated.project).toEqual({
      ...project,
      sprites: [{ ...first, nodeId: review.id }, second],
    });
    expect(await mcp<StudioDocument>(studio)).toEqual(updated);
    await expect(artwork(first.id).getByText(intake.title, { exact: true })).toBeVisible();
    expect(await mcp<Run>(running)).toEqual(captured);

    const swapped = await rest<AuthoringResult>(commands, 'POST', {
      baseVersion: updated.baseVersion,
      actions: [
        {
          type: 'sprite.update',
          spriteId: second.id,
          changes: { castId: caption.id, nodeId: null },
        },
      ],
    });
    const { nodeId: _oldNode, ...unlinked } = second;
    const final = {
      ...project,
      sprites: [
        { ...first, nodeId: review.id },
        { ...unlinked, castId: caption.id },
      ],
    };
    expect((await mcp<StudioDocument>(studio)).project).toEqual(final);
    await rest(`/nodes/${intake.id}`, 'DELETE', undefined, 204);
    const afterDelete = await rest<StudioDocument>(studio);
    expect(afterDelete.baseVersion).toBe(swapped.baseVersion + 1);
    expect(afterDelete.project).toEqual(final);
    expect(await mcp<Run>(running)).toEqual(captured);
    await expect(artwork(first.id).getByText(intake.title, { exact: true })).toBeVisible();
    await mcp(`${running}/controls`, 'POST', { kind: 'stop' });
    await expect(artwork(first.id).getByText(review.title, { exact: true })).toBeVisible();
    await expect(artwork(second.id).getByText(caption.content.text, { exact: true })).toBeVisible();
  } finally {
    await request.dispose();
  }
});

test('changes one sprite’s Cast source atomically through REST and MCP', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const graph = blankGraph('Independent Stage sources');
  const project = emptyStudioProject();
  const [original, replacement, text] = [randomUUID(), randomUUID(), randomUUID()];
  const [sceneId, channelId, firstId, secondId, spanId, trackId] = Array.from({ length: 6 }, () =>
    randomUUID(),
  );
  project.cast.push(
    { id: original, name: 'Original tile', content: { kind: 'shape', shape: 'rectangle' } },
    { id: replacement, name: 'Alternate tile', content: { kind: 'shape', shape: 'ellipse' } },
    { id: text, name: 'Caption', content: { kind: 'text', text: 'Visible text' } },
  );
  project.sprites.push(
    ...[firstId, secondId].map((id, index) => ({
      id,
      castId: original,
      name: `Tile ${index + 1}`,
      color: '#CC6633',
      locked: true,
      transform: { xPx: index * 120, yPx: 20, widthPx: 96, heightPx: 54, rotationRad: 0 },
      opacity: 1,
    })),
  );
  project.scenes.push({ id: sceneId, name: 'First scene', frameCount: 60 });
  project.channels.push({ id: channelId, sceneId, name: 'Sprite channel' });
  project.spans.push({ id: spanId, channelId, spriteId: firstId, firstFrame: 3, endFrame: 60 });
  project.tracks = [
    {
      id: trackId,
      spanId,
      property: 'opacity',
      keyframes: [{ id: randomUUID(), frame: 0, value: 0.8 }],
    },
  ];
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'sprite-cast-source.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, exact: true })).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const commands = `${studio}/commands`;
    const validate = `${commands}/validate`;
    const saved = await rest<StudioDocument>(studio);
    const reassign = (castId: string | null) => ({
      type: 'sprite.update',
      spriteId: firstId,
      changes: { castId },
    });
    const batch = (...actions: ReturnType<typeof reassign>[]) => ({
      baseVersion: saved.baseVersion,
      actions,
    });

    const malformed = batch(reassign(null));
    const badId = await rest(validate, 'POST', malformed, 422);
    expect(badId).toMatchObject({
      code: 'STUDIO_INVALID_INPUT',
      issues: [{ path: 'actions.0.changes.castId' }],
    });
    expect(await mcp(commands, 'POST', malformed, 422)).toEqual(badId);
    const rejected = batch(reassign(replacement), reassign(text));
    const invalid = await mcp(validate, 'POST', rejected, 422);
    expect(invalid).toMatchObject({
      code: 'STUDIO_INVALID_ACTION',
      issues: [{ path: 'actions.1' }],
    });
    expect(await rest(commands, 'POST', rejected, 422)).toEqual(invalid);
    expect(await rest<StudioDocument>(studio)).toEqual(saved);

    const change = batch(reassign(replacement));
    expect(await rest(validate, 'POST', change)).toEqual(await mcp(validate, 'POST', change));
    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const edited = await mcp<AuthoringResult>(commands, 'POST', change, 200, operationId);
    expect(await rest(commands, 'POST', change, 200, operationId)).toEqual(edited);
    expect(edited.baseVersion).toBe(saved.baseVersion + 1);
    const updated = await rest<StudioDocument>(studio);
    expect(updated.project).toEqual({
      ...saved.project!,
      sprites: saved.project!.sprites.map((sprite) =>
        sprite.id === firstId ? { ...sprite, castId: replacement } : sprite,
      ),
    });
    expect(await mcp<StudioDocument>(studio)).toEqual(updated);
  } finally {
    await request.dispose();
  }
});

test('saves per-sprite fill and tint through REST and MCP without changing shared Cast', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const graph = blankGraph('Independent Stage colors');
  const project = emptyStudioProject();
  const sharedFill = '#226644';
  const spriteFill = '#AF2544';
  const imageTint = '#185ABB';
  const shapeCast = randomUUID();
  const textCast = randomUUID();
  const imageCast = randomUUID();
  project.stageFrame = { widthPx: 320, heightPx: 220, background: '#ffffff' };
  project.cast.push(
    {
      id: shapeCast,
      name: 'Shared tile',
      content: { kind: 'shape', shape: 'rectangle', style: { fill: sharedFill } },
    },
    { id: textCast, name: 'Shared caption', content: { kind: 'text', text: 'Unaffected caption' } },
  );
  const [tile, otherTile, caption] = [shapeCast, shapeCast, textCast].map((castId, index) => ({
    id: randomUUID(),
    castId,
    name: ['First tile', 'Second tile', 'Caption'][index],
    transform: { xPx: 16 + index * 100, yPx: 18, widthPx: 88, heightPx: 60, rotationRad: 0 },
    opacity: 1,
  }));
  project.sprites.push(tile, otherTile, caption);
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'sprite-colors.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, exact: true })).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const commands = `${studio}/commands`;
    const validate = `${commands}/validate`;
    const exports = `${studio}/frame-exports`;
    const [image, otherImage] = [randomUUID(), randomUUID()];
    const original = await whiteboard(page, 'Shared image.png', '#214c6d');
    const initial = await rest<StudioDocument>(studio);
    await rest(commands, 'POST', {
      baseVersion: initial.baseVersion,
      actions: [
        {
          type: 'cast.image.import',
          castId: imageCast,
          name: 'Shared image',
          data: original.buffer.toString('base64'),
        },
        ...[image, otherImage].map((spriteId, index) => ({
          type: 'sprite.place',
          spriteId,
          castId: imageCast,
          position: { xPx: 26 + index * 135, yPx: 110, widthPx: 115, heightPx: 80 },
        })),
      ],
    });
    const saved = await rest<StudioDocument>(studio);
    const setColor = (spriteId: string, color: string | null) => ({
      type: 'sprite.update',
      spriteId,
      changes: { color },
    });
    const batch = (...actions: ReturnType<typeof setColor>[]) => ({
      baseVersion: saved.baseVersion,
      actions,
    });
    const malformed = batch(setColor(tile.id, 'red'));
    const rejected = await rest(validate, 'POST', malformed, 422);
    expect(rejected).toMatchObject({
      code: 'STUDIO_INVALID_INPUT',
      issues: [{ path: 'actions.0.changes.color' }],
    });
    expect(await mcp(commands, 'POST', malformed, 422)).toEqual(rejected);
    const unsupported = batch(setColor(tile.id, spriteFill), setColor(caption.id, spriteFill));
    const unsupportedTarget = await mcp(validate, 'POST', unsupported, 422);
    expect(unsupportedTarget).toMatchObject({
      code: 'STUDIO_INVALID_ACTION',
      issues: [{ path: 'actions.1' }],
    });
    expect(await rest(commands, 'POST', unsupported, 422)).toEqual(unsupportedTarget);
    expect(await mcp(studio)).toEqual(saved);

    const requested = batch(setColor(tile.id, spriteFill), setColor(image, imageTint));
    expect(await rest(validate, 'POST', requested)).toEqual(await mcp(validate, 'POST', requested));
    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const edited = await rest<AuthoringResult>(commands, 'POST', requested, 200, operationId);
    expect(await mcp(commands, 'POST', requested, 200, operationId)).toEqual(edited);
    expect(edited).toMatchObject({
      baseVersion: saved.baseVersion + 1,
      results: [tile.id, image].map((id) => ({ type: 'sprite.update', id })),
    });
    const colored = (await mcp<StudioDocument>(studio)).project!;
    expect(colored.cast).toEqual(saved.project!.cast);
    expect(colored.assets).toEqual(saved.project!.assets);
    expect(colored.sprites).toEqual(
      saved.project!.sprites.map((sprite) => {
        if (sprite.id === tile.id) return { ...sprite, color: spriteFill };
        if (sprite.id === image) return { ...sprite, color: imageTint };
        return sprite;
      }),
    );

    const svgAt = async (version: number, transport: typeof rest) => {
      const { jobId } = await transport<StageFrameExportJobStatus>(
        exports,
        'POST',
        { format: 'svg', source: { kind: 'saved', baseVersion: version } },
        201,
      );
      const job = `${exports}/${jobId}`;
      await expect
        .poll(async () => (await rest<StageFrameExportJobStatus>(job)).state)
        .toBe('succeeded');
      const result = await mcp<Awaited<ReturnType<typeof stageFrameExportJobs.result>>>(
        `${job}/result`,
      );
      expect(result.complete).toBe(true);
      return Buffer.from(result.data, 'base64').toString('utf8');
    };
    const coloredSvg = await svgAt(edited.baseVersion, rest);
    expect(coloredSvg).toContain(`fill="${sharedFill}"`);
    expect(coloredSvg).toContain(`fill="${spriteFill}"`);
    expect(coloredSvg).toContain(`flood-color="${imageTint}"`);
    expect(coloredSvg.match(/filter="url\(#tint-/g)).toHaveLength(1);

    const renamed = await mcp<AuthoringResult>(commands, 'POST', {
      baseVersion: edited.baseVersion,
      actions: [{ type: 'sprite.update', spriteId: tile.id, changes: { name: 'Renamed tile' } }],
    });
    expect(
      (await rest<StudioDocument>(studio)).project!.sprites.find(({ id }) => id === tile.id),
    ).toMatchObject({ name: 'Renamed tile', color: spriteFill });
    const cleared = await mcp<AuthoringResult>(commands, 'POST', {
      baseVersion: renamed.baseVersion,
      actions: [setColor(tile.id, null), setColor(image, null)],
    });
    const final = (await rest<StudioDocument>(studio)).project!;
    expect(final.sprites).toEqual(
      saved.project!.sprites.map((sprite) =>
        sprite.id === tile.id ? { ...sprite, name: 'Renamed tile' } : sprite,
      ),
    );
    expect(final.cast).toEqual(saved.project!.cast);
    const clearedSvg = await svgAt(cleared.baseVersion, mcp);
    expect(clearedSvg.split(`fill="${sharedFill}"`)).toHaveLength(3);
    expect(clearedSvg).not.toContain(`fill="${spriteFill}"`);
    expect(clearedSvg).not.toContain(`flood-color="${imageTint}"`);
  } finally {
    await request.dispose();
  }
});

test('preserves Stage property owners through a temporary outline, replay, and frame export', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = highlightedStageFixture();
  const { graph } = fixture.envelope;
  const { spriteId, sceneId, spanId, binding, durationTicks, color, fill, fillBindingId, trackId } =
    fixture;
  await openScriptedStage(page, fixture);
  await approveScriptedStageSource(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const graphPath = `/diagrams/${graph.diagram.id}`;
    const studio = `${graphPath}/studio`;
    const exports = `${studio}/frame-exports`;
    const saved = await rest<Graph>(graphPath);
    const baseVersion = saved.diagram.version;
    expect((await rest<StudioDocument>(studio)).capabilities.spriteHighlights).toBe(true);
    const running = await rest<Run>(
      `${studio}/runs`,
      'POST',
      { baseVersion, durationSeconds: 30 },
      201,
    );
    const run = `${studio}/runs/${running.id}`;
    const controls = `${run}/controls`;
    const readRun = () => mcp<Run>(run);

    const stage = page.locator('.studio-stage-viewport');
    const artwork = stage.locator(`[data-sprite-id="${spriteId}"]`);
    const outline = stage.locator(`[data-highlight-sprite="${spriteId}"]`);
    const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
    const properties = inspector.getByRole('table', { name: 'Rendered properties', exact: true });
    const property = (name: string) =>
      properties
        .getByRole('row')
        .filter({ has: page.getByRole('rowheader', { name, exact: true }) })
        .getByRole('cell');
    const expectBase = async () => {
      await expect(property('Opacity')).toHaveText(['62%', 'Animation']);
      await expect(property('Opacity').last()).toHaveAttribute('title', trackId);
      await expect(property('Fill or tint')).toHaveText([fill, 'Binding']);
      await expect(property('Fill or tint').last()).toHaveAttribute('title', fillBindingId);
      await expect(artwork).toHaveCSS('opacity', '0.62');
      await expect(artwork.locator('.studio-stage-shape')).toHaveCSS(
        'background-color',
        'rgb(51, 119, 85)',
      );
    };

    await mcp(controls, 'POST', { kind: 'hold' });
    await rest(controls, 'POST', { kind: 'play' });
    const held = { held: true, started: true, position: { sceneId, frame: 0 } };
    await expect.poll(readRun).toMatchObject({ status: 'running', state: { score: held } });
    await expectBase();
    await expect(outline).toHaveCount(0);

    const activate = () => rest<Run>(controls, 'POST', { kind: 'sprite-activate', spriteId });
    const { acceptedActivationTick } = await activate();
    expect(acceptedActivationTick).toBeDefined();
    const untilTick = acceptedActivationTick! + durationTicks;
    const highlight = { spriteId, spanId, instanceId: binding.id, color, untilTick };
    await expect
      .poll(async () => (await readRun()).state?.behaviors?.spriteHighlights)
      .toEqual([highlight]);
    await mcp(controls, 'POST', { kind: 'pause' });
    await expect.poll(async () => (await readRun()).status).toBe('paused');
    const frozen = await readRun();
    expect(frozen.state).toMatchObject({
      score: held,
      behaviors: { spriteHighlights: [highlight] },
    });
    expect(frozen.state!.tick).toBeGreaterThanOrEqual(acceptedActivationTick!);
    expect(frozen.state!.tick).toBeLessThan(untilTick);
    await expect(outline).toBeVisible();
    await expect(outline).toHaveCSS('outline-color', 'rgb(235, 35, 134)');
    await expect(outline).toHaveCSS('opacity', '1');
    await expectBase();

    const exportFrame = async (
      format: 'svg' | 'png',
      source: StageFrameExportJobStatus['source'],
    ) => {
      const { jobId } = await rest<StageFrameExportJobStatus>(
        exports,
        'POST',
        { format, source },
        201,
      );
      const job = `${exports}/${jobId}`;
      await expect
        .poll(async () => (await mcp<StageFrameExportJobStatus>(job)).state)
        .toBe('succeeded');
      type Result = Awaited<ReturnType<typeof stageFrameExportJobs.result>>;
      const image = await rest<Result>(`${job}/result`);
      expect(image.complete).toBe(true);
      return image.data;
    };
    const captured = {
      kind: 'run' as const,
      baseVersion,
      runId: running.id,
      snapshotId: frozen.snapshotId!,
    };
    const svg = Buffer.from(await exportFrame('svg', captured), 'base64').toString();
    expect(svg).toContain(`data-highlight-sprite="${spriteId}"`);
    expect(svg).toContain(`stroke="${color}"`);
    expect(svg).toContain(`fill="${fill}"`);
    const pristine = Buffer.from(
      await exportFrame('svg', { kind: 'saved', baseVersion, position: { sceneId, frame: 0 } }),
      'base64',
    ).toString();
    expect(pristine).not.toContain('data-highlight-sprite');
    const png = await exportFrame('png', captured);
    const hasOutlinePixels = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      return pixels.some(
        (value, index) =>
          index % 4 === 0 &&
          value === 235 &&
          pixels[index + 1] === 35 &&
          pixels[index + 2] === 134 &&
          pixels[index + 3] === 255,
      );
    }, png);
    expect(hasOutlinePixels).toBe(true);
    expect((await readRun()).state).toEqual(frozen.state);

    const preview = { sceneId, frame: 1 };
    await mcp(controls, 'POST', { kind: 'preview', position: preview });
    await expect.poll(readRun).toMatchObject({
      status: 'paused',
      state: {
        tick: frozen.state!.tick,
        preview: { position: preview },
        behaviors: { spriteHighlights: [highlight] },
      },
    });
    await expect(outline).toHaveCount(0);
    await mcp(controls, 'POST', { kind: 'leave-preview' });
    await expect.poll(async () => (await readRun()).state).toEqual(frozen.state);
    await expect(outline).toBeVisible();

    await rest(controls, 'POST', { kind: 'replay' });
    await expect.poll(readRun).toMatchObject({ lastReplay: { tick: frozen.state!.tick } });
    expect((await readRun()).state).toEqual(frozen.state);
    await expect(outline).toBeVisible();
    await expectBase();

    await mcp(controls, 'POST', { kind: 'play' });
    await expect.poll(async () => (await readRun()).state!.tick).toBeGreaterThanOrEqual(untilTick);
    const expired = await readRun();
    expect(expired.state!.score).toMatchObject({
      ...held,
      arrivalOrdinal: frozen.state!.score.arrivalOrdinal,
      waits: frozen.state!.score.waits,
    });
    expect(expired.state!.behaviors?.spriteHighlights).toBeUndefined();
    await expect(outline).toHaveCount(0);
    await expectBase();

    await activate();
    await expect(outline).toBeVisible();
    await rest(controls, 'POST', { kind: 'reset' });
    await expect.poll(readRun).toMatchObject({ status: 'paused', state: { tick: 0 } });
    await expect(outline).toHaveCount(0);
    expect((await readRun()).state!.behaviors?.spriteHighlights).toBeUndefined();
    expect(await rest<Graph>(graphPath)).toEqual(saved);
  } finally {
    await request.dispose();
  }
});

test('opens live targets, inspects exact captured source and trials a handler without mutating Studio', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  const fixture = scriptedStageFixture();
  const graph = fixture.envelope.graph;
  const project = getStudioProject(graph)!;
  const activationSource = {
    ...fixture.definition,
    source: [
      'parameter amount as number = 39',
      'property visits as number = 0',
      'on spriteActivated',
      '  set visits to visits + 1',
      '  set opacity of sprite to amount + visits',
      'end',
      'on spriteEntered',
      '  signal score "diagnostic-span"',
      'end',
    ].join('\n'),
  };
  const frameSource = {
    id: randomUUID(),
    name: 'Report the opening frame',
    version: 4,
    source: 'on frameEntered\n  signal score "diagnostic-opening"\nend',
  };
  const frameBinding = {
    id: randomUUID(),
    definitionId: frameSource.id,
    sceneId: fixture.sceneId,
    frame: 0,
    enabled: true,
    parameters: {},
  };
  const channelId = randomUUID();
  project.channels.push({ id: channelId, sceneId: fixture.sceneId, name: 'Diagnostic span' });
  const span = {
    id: randomUUID(),
    spriteId: fixture.decorativeId,
    channelId,
    firstFrame: 0,
    endFrame: 90,
  };
  const spanBinding = {
    id: randomUUID(),
    definitionId: activationSource.id,
    spriteId: span.spriteId,
    spanId: span.id,
    enabled: true,
    parameters: { amount: 39 },
  };
  project.spans.push(span);
  graph.diagram.settings.behaviors = {
    definitions: [activationSource, frameSource],
    bindings: [],
  };
  project.behaviorInstances = [
    ...project.behaviorInstances!.map((binding) => ({ ...binding, parameters: { amount: 39 } })),
    spanBinding,
  ];
  project.frameBehaviors = [frameBinding];

  const password = await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'read', bridge);
    const graphPath = `/diagrams/${graph.diagram.id}`;
    const studio = `${graphPath}/studio`;
    const readStudio = () => mcp<StudioDocument>(studio);
    const trials = `${studio}/behavior-trials`;
    const beforeApproval = await readStudio();
    expect(beforeApproval.capabilities.behaviorTrials).toBe(true);
    const testEvent = {
      kind: 'spriteActivated',
      sceneId: 'trial-scene',
      spriteId: 'trial-sprite',
      spanId: '',
      tick: 0,
      frame: 0,
      arrivalOrdinal: 1,
      input: 'keyboard',
    };
    const savedSource = {
      kind: 'saved',
      definitionId: activationSource.id,
      scope: 'sprite',
      baseVersion: beforeApproval.baseVersion,
    };
    const dryRun = { source: savedSource, event: testEvent, parameters: { amount: 52 } };
    const dryResult = await rest(trials, 'POST', dryRun);
    expect(await mcp(trials, 'POST', dryRun)).toEqual(dryResult);
    expect(dryResult).toMatchObject({
      source: { ...savedSource, source: activationSource.source },
      result: {
        ok: true,
        parameters: { amount: 52 },
        initialProperties: { visits: 0 },
        properties: { visits: 1 },
        effects: [{ kind: 'setSpriteOpacity', spriteId: 'trial-sprite', percent: 53 }],
      },
    });
    expect(await readStudio()).toEqual(beforeApproval);
    expect(
      await rest(
        trials,
        'POST',
        {
          event: testEvent,
          source: { kind: 'saved', definitionId: activationSource.id, scope: 'sprite' },
        },
        428,
      ),
    ).toMatchObject({ code: 'VERSION_REQUIRED' });
    await bridgeAccess(page, request, 'write');
    const window = page.getByRole('button', { name: 'Window', exact: true });
    const diagnostics = page.getByRole('region', {
      name: 'Behavior diagnostics panel',
      exact: true,
    });
    const score = page.getByRole('region', { name: 'Score panel', exact: true });
    const stage = page.locator('.studio-stage-viewport');
    const sprite = stage.locator(`[data-sprite-id="${fixture.spriteId}"]`);
    const preview = page.getByRole('button', { name: 'Preview Stage', exact: true });
    const spriteEditor = page.getByRole('region', {
      name: `Sprite Behaviors for ${actor}`,
      exact: true,
    });

    await expect(score).toBeVisible();
    await expect(diagnostics).toBeHidden();
    await approveScriptedStageSource(page, { ...fixture, definition: activationSource });
    await window.click();
    await page.getByRole('button', { name: 'Open Code', exact: true }).click();
    const code = page.getByRole('region', { name: 'Code panel', exact: true });
    const frame = code.getByRole('region', { name: /Frame Behaviors.*Frame 0/ });
    await frame
      .getByRole('combobox', { name: 'Saved Behavior', exact: true })
      .selectOption(frameSource.id);
    await frame.getByRole('button', { name: 'Review saved source', exact: true }).click();
    const frameReview = frame.getByRole('group', {
      name: `Review ${frameSource.name}`,
      exact: true,
    });
    expect(await frameReview.locator('code').textContent()).toBe(frameSource.source);
    await frameReview.getByRole('button', { name: 'Allow saved source', exact: true }).click();
    await expect(
      frame.getByRole('button', { name: 'Revoke execution trust', exact: true }),
    ).toBeVisible();
    await code.getByRole('button', { name: 'Close Code panel', exact: true }).click();

    await preview.click();
    await stage.getByRole('button', { name: `Activate ${actor}`, exact: true }).click();
    await expect(sprite).toHaveCSS('opacity', '0.4');
    const runId = (await readStudio()).activeRunId!;
    expect(runId).toBeTruthy();
    const runPath = `${studio}/runs/${runId}`;
    const readRun = () => rest<Run>(runPath);
    await mcp(`${runPath}/controls`, 'POST', { kind: 'pause' });
    await expect.poll(async () => (await readRun()).status).toBe('paused');
    const liveBeforeEdit = await readRun();
    expect(liveBeforeEdit.state?.inputs).toHaveLength(1);
    const [capturedInput] = liveBeforeEdit.state!.inputs;
    expect(capturedInput.intent).toEqual({
      kind: 'sprite-activate',
      spriteId: fixture.spriteId,
      input: 'pointer',
    });
    expect(liveBeforeEdit).not.toHaveProperty('behaviorSources');
    expect(liveBeforeEdit.state).not.toHaveProperty('behaviorSources');
    await preview.click();

    await spriteEditor.getByRole('button', { name: 'Edit source', exact: true }).click();
    const sourceEditor = spriteEditor.getByRole('form', { name: 'Edit Studio Behavior source' });
    const newSource = activationSource.source.replace('amount + visits', '10');
    await sourceEditor
      .getByRole('textbox', { name: 'Visual Nerve Script · v4', exact: true })
      .fill(newSource);
    await sourceEditor.getByRole('button', { name: 'Save source', exact: true }).click();
    await expect(sourceEditor).toBeHidden();
    const reviewChanged = spriteEditor.getByRole('button', {
      name: 'Review saved source',
      exact: true,
    });
    await expect(reviewChanged).toBeVisible();
    const readGraph = () => rest<Graph>(graphPath);
    await expect
      .poll(async () => (await readGraph()).diagram.settings.behaviors?.definitions[0].source)
      .toBe(newSource);
    const saved = await readGraph();
    expect(saved.diagram.version).toBeGreaterThan(liveBeforeEdit.baseVersion);
    expect(await readRun()).toEqual(liveBeforeEdit);
    expect(await rest(trials, 'POST', dryRun, 409)).toMatchObject({ code: 'VERSION_CONFLICT' });
    expect(
      await mcp(trials, 'POST', {
        ...dryRun,
        source: { ...savedSource, baseVersion: saved.diagram.version },
      }),
    ).toMatchObject({
      source: { source: newSource, baseVersion: saved.diagram.version },
      result: { ok: true, effects: [{ kind: 'setSpriteOpacity', percent: 10 }] },
    });
    const traceIndex = liveBeforeEdit.state!.behaviors!.trace.findIndex(
      ({ instanceId, event, outcome }) =>
        instanceId === fixture.binding.id &&
        event.kind === 'spriteActivated' &&
        outcome === 'applied',
    );
    expect(traceIndex).toBeGreaterThanOrEqual(0);
    const capturedSource = {
      kind: 'captured',
      runId,
      snapshotId: liveBeforeEdit.snapshotId!,
      traceIndex,
    };
    const capturedCase = { source: capturedSource };
    const ticket = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    expect(await mcp(trials, 'POST', capturedCase, 422, ticket.operationId)).toMatchObject({
      code: 'INVALID_OPERATION_READ',
    });
    expect(
      await rest(
        trials,
        'POST',
        {
          source: { ...capturedSource, snapshotId: capturedSource.snapshotId + 1 },
        },
        409,
      ),
    ).toMatchObject({ code: 'STUDIO_TRIAL_SNAPSHOT_CONFLICT' });
    type ProposedResult = { result: { effects: Array<Record<string, unknown>> } };
    const capturedTrial = await mcp<ProposedResult>(trials, 'POST', capturedCase);
    expect(await rest(trials, 'POST', capturedCase)).toEqual(capturedTrial);
    expect(capturedTrial).toMatchObject({
      source: {
        ...capturedSource,
        definitionId: activationSource.id,
        source: activationSource.source,
        baseVersion: liveBeforeEdit.baseVersion,
        instanceId: fixture.binding.id,
        scope: 'sprite',
        traceLocation: { line: 5, column: 3 },
      },
      result: {
        ok: true,
        event: liveBeforeEdit.state!.behaviors!.trace[traceIndex].event,
        parameters: { amount: 39 },
        initialProperties: { visits: 0 },
        properties: { visits: 1 },
      },
    });
    expect(
      await rest(trials, 'POST', { ...capturedCase, parameters: { amount: 100 } }),
    ).toMatchObject({
      result: { ok: false, stage: 'evaluate', diagnostic: { line: 5 } },
    });

    await window.click();
    await page.getByRole('button', { name: 'Close Score', exact: true }).click();
    await expect(score).toBeHidden();
    await window.click();
    await page.getByRole('button', { name: 'Open Behavior diagnostics', exact: true }).click();
    await expect(diagnostics).toBeVisible();
    await expect(score).toBeHidden();
    await expect(diagnostics.getByRole('link', { name: 'Diagnostics help' })).toHaveAttribute(
      'href',
      '/help/visual-nerve-script/#studio-diagnostics-and-recovery',
    );
    const rows = diagnostics.getByRole('list', { name: 'Behavior trace rows', exact: true });
    const activationRow = rows.locator(
      `[data-binding-id="${fixture.binding.id}"][data-event="spriteActivated"][data-outcome="applied"]`,
    );
    const frameRow = rows.locator(
      `[data-binding-id="${frameBinding.id}"][data-event="frameEntered"][data-outcome="applied"]`,
    );
    const spanRow = rows.locator(
      `[data-binding-id="${spanBinding.id}"][data-event="spriteEntered"][data-outcome="applied"]`,
    );
    await expect(activationRow).toBeVisible();
    await expect(activationRow).toHaveAttribute('data-tick', String(capturedInput.tick));
    await expect(frameRow).toBeVisible();

    await frameRow.getByRole('button', { name: 'Open target', exact: true }).click();
    await expect(frame.locator(`[data-behavior-binding-id="${frameBinding.id}"]`)).toBeFocused();
    await code.getByRole('button', { name: 'Close Code panel', exact: true }).click();
    await spanRow.getByRole('button', { name: 'Open target', exact: true }).click();
    const spanEditor = page.getByRole('region', {
      name: `Span Behaviors for ${decorative} · frames 0 through 89`,
      exact: true,
    });
    await expect(
      spanEditor.locator(`[data-behavior-binding-id="${spanBinding.id}"]`),
    ).toBeFocused();
    await activationRow.getByRole('button', { name: 'Open target', exact: true }).click();
    await expect(
      spriteEditor.locator(`[data-behavior-binding-id="${fixture.binding.id}"]`),
    ).toBeFocused();

    const sourceFilter = diagnostics.getByRole('combobox', { name: 'Trace source', exact: true });
    const targetFilter = diagnostics.getByRole('combobox', { name: 'Trace target', exact: true });
    const eventFilter = diagnostics.getByRole('combobox', { name: 'Trace event', exact: true });
    await sourceFilter.selectOption(activationSource.id);
    await expect(activationRow).toBeVisible();
    await expect(frameRow).toHaveCount(0);
    await sourceFilter.selectOption('');
    await expect(frameRow).toBeVisible();
    const spriteTarget = targetFilter.getByRole('option', { name: new RegExp(actor) });
    const spriteTargetValue = await spriteTarget.getAttribute('value');
    await targetFilter.selectOption(spriteTargetValue!);
    await expect(activationRow).toBeVisible();
    await expect(frameRow).toHaveCount(0);
    await eventFilter.selectOption('frameEntered');
    await expect(activationRow).toHaveCount(0);
    await expect(frameRow).toHaveCount(0);
    await targetFilter.selectOption('');
    await expect(frameRow).toBeVisible();
    await expect(activationRow).toHaveCount(0);
    await eventFilter.selectOption('spriteActivated');
    await expect(activationRow).toBeVisible();

    await activationRow.getByRole('button', { name: 'Inspect source', exact: true }).click();
    const captured = diagnostics.getByRole('region', {
      name: 'Captured Behavior source',
      exact: true,
    });
    await expect(
      captured.getByText(`Saved revision ${liveBeforeEdit.baseVersion}`, { exact: true }),
    ).toBeVisible();
    await expect(captured.getByText('Line 5, column 3', { exact: true })).toBeVisible();
    expect(await captured.locator('pre > code').textContent()).toBe(activationSource.source);
    await expect(captured.locator('[data-line="5"][aria-current="location"]')).toHaveText(
      /set opacity of sprite to amount \+ visits/,
    );

    await activationRow.getByRole('button', { name: 'Use event in trial', exact: true }).click();
    const trialSource = diagnostics.getByRole('combobox', { name: 'Trial source', exact: true });
    const trialEvent = diagnostics.getByRole('combobox', { name: 'Trial event', exact: true });
    const input = diagnostics.getByRole('combobox', { name: 'Input', exact: true });
    const tick = diagnostics.getByRole('spinbutton', { name: 'Tick', exact: true });
    const amount = diagnostics.getByRole('spinbutton', { name: 'Parameter amount', exact: true });
    const runTrial = diagnostics.getByRole('button', { name: 'Run isolated trial', exact: true });
    const result = diagnostics.getByRole('region', { name: 'Trial result', exact: true });
    const effects = result.getByRole('list', { name: 'Proposed effects', exact: true });
    await expect(trialSource).toHaveValue('captured');
    await expect(trialSource.locator('option:checked')).toHaveText(
      `${activationSource.name} · captured revision ${liveBeforeEdit.baseVersion}`,
    );
    await expect(trialEvent).toHaveValue('spriteActivated');
    await expect(input).toHaveValue('pointer');
    await expect(tick).toHaveValue(String(capturedInput.tick));
    await expect(amount).toHaveValue('39');
    await runTrial.click();
    await expect(effects.getByRole('listitem')).toHaveCount(1);
    await expect(effects.getByRole('listitem')).toContainText('setSpriteOpacity');
    const [{ kind, ...proposedEffect }] = capturedTrial.result.effects;
    expect(kind).toBe('setSpriteOpacity');
    expect(proposedEffect).toMatchObject({ spriteId: fixture.spriteId, percent: 40 });
    expect(JSON.parse((await effects.locator('pre').textContent())!)).toEqual(proposedEffect);
    await amount.fill('100');
    await runTrial.click();
    await expect(result.getByRole('status')).toHaveText('Trial stopped during evaluate.');
    await expect(result).toContainText(
      'Sprite opacity percent must be an integer from 0 through 100.',
    );
    await expect(result).toContainText(/Line 5, column \d+/);
    await expect(effects).toHaveCount(0);
    await expect(trialEvent).toHaveValue('spriteActivated');
    await expect(trialSource).toHaveValue('captured');
    await expect(input).toHaveValue('pointer');
    await expect(tick).toHaveValue(String(capturedInput.tick));

    expect(await readGraph()).toEqual(saved);
    expect(await readRun()).toEqual(liveBeforeEdit);
    await expect(score).toBeHidden();
    await mcp(`${runPath}/controls`, 'POST', { kind: 'stop' });
    await expect.poll(async () => (await readStudio()).activeRunId).toBeUndefined();
    await mcp(trials, 'POST', capturedCase, 404);
    await diagnostics.getByRole('button', { name: 'Trace', exact: true }).click();
    await expect(
      diagnostics.getByText(`Last captured run · Saved revision ${liveBeforeEdit.baseVersion}`, {
        exact: true,
      }),
    ).toBeVisible();
    await expect(activationRow).toBeVisible();
    await eventFilter.selectOption('');
    await rest(`${studio}/commands`, 'POST', {
      baseVersion: saved.diagram.version,
      actions: [
        { type: 'behavior.binding.remove', target: { spanId: span.id }, bindingId: spanBinding.id },
      ],
    });
    await expect(spanRow.getByRole('button', { name: 'Open target', exact: true })).toHaveCount(0);
    await expect(
      spanRow.getByRole('button', { name: 'Inspect source', exact: true }),
    ).toBeVisible();
    await diagnostics.getByRole('button', { name: 'Close Behavior diagnostics panel' }).click();
    await expect(reviewChanged).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: /^Layout saved$/ })).toBeVisible();

    await page.reload();
    await page.getByLabel('Workspace password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
    ).toBeVisible();
    await window.click();
    await page.getByRole('button', { name: 'Open Behavior diagnostics', exact: true }).click();
    await expect(
      diagnostics.getByText('No Behavior trace events recorded.', { exact: true }),
    ).toBeVisible();
    await expect(activationRow).toHaveCount(0);
  } finally {
    await request.dispose();
  }
});

test('pauses at a reviewed sprite Behavior fault until Reset', async ({ page, playwright }) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  const fixture = scriptedStageFixture();
  const graph = fixture.envelope.graph;
  const project = getStudioProject(graph)!;
  const chart = newNode(graph.diagram.id, { title: 'Details' });
  graph.nodes.push(chart);
  project.chartBindings = [
    {
      id: randomUUID(),
      nodeId: chart.id,
      trigger: 'activate',
      action: { kind: 'goto', markerId: fixture.markerId },
    },
  ];
  const definition = {
    ...fixture.definition,
    name: 'Change opacity on activation',
    source:
      'parameter amount as number\non spriteActivated\n  set opacity of sprite to amount + 1\nend',
  };
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  for (const binding of project.behaviorInstances!) {
    binding.parameters = { amount: binding.id === fixture.binding.id ? 100 : 44 };
  }
  const safeBinding = {
    id: randomUUID(),
    spriteId: fixture.decorativeId,
    definitionId: definition.id,
    enabled: true,
    parameters: { amount: 44 },
  };
  project.behaviorInstances!.push(safeBinding);
  const line = 3;
  const column = 28;
  const message = 'Sprite opacity percent must be an integer from 0 through 100.';

  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    await approveScriptedStageSource(page, { ...fixture, definition });
    const graphPath = `/diagrams/${graph.diagram.id}`;
    const studio = `${graphPath}/studio`;
    const readStudio = () => rest<StudioDocument>(studio);
    expect((await readStudio()).capabilities.behaviorFaultPause).toBe(true);
    const saved = await rest<Graph>(graphPath);
    const stage = page.locator('.studio-stage-viewport');
    await page.getByRole('button', { name: 'Preview Stage', exact: true }).click();
    await stage.getByRole('button', { name: `Activate ${actor}`, exact: true }).click();
    await expect.poll(async () => (await readStudio()).activeRunId).toBeDefined();
    const runId = (await readStudio()).activeRunId!;
    const runPath = `${studio}/runs/${runId}`;
    const controls = `${runPath}/controls`;
    const readRun = () => rest<Run>(runPath);
    const expectedFault = {
      instanceId: fixture.binding.id,
      definitionId: definition.id,
      name: definition.name,
      event: {
        kind: 'spriteActivated',
        spriteId: fixture.spriteId,
        sceneId: fixture.sceneId,
        frame: 0,
        input: 'pointer',
      },
      line,
      column,
      message: expect.stringContaining(message),
    };
    await expect.poll(readRun).toMatchObject({
      status: 'paused',
      state: { status: 'paused', behaviorFault: expectedFault },
    });
    const faulted = await mcp<Run>(runPath);
    expect(faulted.state?.behaviorFault?.event.tick).toBe(faulted.state?.tick);
    expect(faulted.state?.behaviors?.spriteOpacity).toEqual([]);
    await expect(stage.locator(`[data-sprite-id="${fixture.spriteId}"]`)).toHaveCSS('opacity', '1');

    const score = page.getByRole('region', { name: 'Score controls', exact: true });
    const play = score.getByRole('button', { name: 'Play', exact: true });
    const reset = score.getByRole('button', { name: 'Reset', exact: true });
    const warning = page.getByRole('region', { name: 'Behavior fault', exact: true });
    await expect(score.getByText(/Paused on Behavior fault/)).toBeVisible();
    await expect(warning.getByRole('alert')).toContainText(message);
    await expect(play).toBeDisabled();
    await expect(reset).toBeEnabled();
    const safeInput = { kind: 'sprite-activate', spriteId: safeBinding.spriteId };
    const resetRequired = {
      error: 'Studio is paused on a Behavior fault. Reset or stop the run before continuing.',
    };
    expect(await rest(controls, 'POST', { kind: 'play' }, 409)).toMatchObject(resetRequired);
    expect(await mcp(controls, 'POST', safeInput, 409)).toMatchObject(resetRequired);
    const chartInput = { kind: 'chart-activate', nodeId: chart.id };
    expect(await rest(controls, 'POST', chartInput, 409)).toMatchObject(resetRequired);
    expect(await mcp(controls, 'POST', chartInput, 409)).toMatchObject(resetRequired);
    await page.evaluate(
      () =>
        new Promise<void>((ready) =>
          requestAnimationFrame(() => requestAnimationFrame(() => ready())),
        ),
    );
    expect(await readRun()).toEqual(faulted);
    expect(await rest<Graph>(graphPath)).toEqual(saved);

    await page.getByRole('button', { name: 'Window', exact: true }).click();
    await page.getByRole('button', { name: 'Open Behavior diagnostics', exact: true }).click();
    const diagnostics = page.getByRole('region', {
      name: 'Behavior diagnostics panel',
      exact: true,
    });
    const errorRow = diagnostics.locator(
      `[data-binding-id="${fixture.binding.id}"][data-event="spriteActivated"][data-outcome="error"]`,
    );
    await expect(errorRow).toContainText(message);
    await expect(errorRow).toHaveAttribute('data-tick', String(faulted.state!.tick));
    await errorRow.getByRole('button', { name: 'Inspect source', exact: true }).click();
    const captured = diagnostics.getByRole('region', {
      name: 'Captured Behavior source',
      exact: true,
    });
    await expect(
      captured.getByText(`Line ${line}, column ${column}`, { exact: true }),
    ).toBeVisible();
    expect(await captured.locator('pre > code').textContent()).toBe(definition.source);
    await diagnostics.getByRole('button', { name: 'Close Behavior diagnostics panel' }).click();

    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const [resetRun, retry] = await Promise.all([
      rest<Run>(controls, 'POST', { kind: 'reset' }, 200, operationId),
      mcp<Run>(controls, 'POST', { kind: 'reset' }, 200, operationId),
    ]);
    expect(retry).toEqual(resetRun);
    expect(resetRun).toMatchObject({
      status: 'paused',
      state: { tick: 0, inputs: [], pendingInputs: 0 },
    });
    expect(resetRun.state?.behaviorFault).toBeUndefined();
    await mcp(controls, 'POST', { kind: 'play' });
    const activation = await rest<Run>(controls, 'POST', safeInput);
    await expect(warning).toBeHidden();
    await expect
      .poll(async () => (await readRun()).state?.behaviors?.spriteOpacity)
      .toContainEqual(
        expect.objectContaining({
          spriteId: safeBinding.spriteId,
          instanceId: safeBinding.id,
          percent: 45,
        }),
      );
    const recovered = await readRun();
    expect(recovered.state?.behaviorFault).toBeUndefined();
    expect(recovered.state?.inputs).toEqual([
      expect.objectContaining({
        tick: activation.acceptedActivationTick,
        intent: { ...safeInput, input: 'api' },
      }),
    ]);
    expect(await rest<Graph>(graphPath)).toEqual(saved);
  } finally {
    await request.dispose();
  }
});

test('rejects imported invalid Behavior bindings before REST and MCP start a Studio run', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  const fixture = scriptedStageFixture();
  const graph = fixture.envelope.graph;
  const project = getStudioProject(graph)!;
  const definition = {
    ...fixture.definition,
    source:
      'parameter amount as number\non spriteActivated\n  set opacity of sprite to amount\nend',
  };
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  for (const binding of project.behaviorInstances!) {
    binding.parameters = binding.id === fixture.binding.id ? {} : { amount: 35 };
  }
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const graphPath = `/diagrams/${graph.diagram.id}`;
    const studio = `${graphPath}/studio`;
    const runs = `${studio}/runs`;
    const saved = await rest<Graph>(graphPath);
    const start = { baseVersion: saved.diagram.version, durationSeconds: 30, seed: 42 };
    const error = await rest(runs, 'POST', start, 422);
    expect(error).toMatchObject({
      code: 'STUDIO_BEHAVIOR_INVALID_PARAMETERS',
      issues: [
        {
          code: 'STUDIO_BEHAVIOR_INVALID_PARAMETERS',
          path: 'diagram.settings.studio.behaviorInstances.0.parameters',
          line: 1,
        },
      ],
    });
    expect(await mcp(runs, 'POST', start, 422)).toEqual(error);
    expect((await rest<StudioDocument>(studio)).activeRunId).toBeUndefined();
    expect(await rest<Graph>(graphPath)).toEqual(saved);

    const corrected = await mcp<AuthoringResult>(`${studio}/commands`, 'POST', {
      baseVersion: start.baseVersion,
      actions: [
        {
          type: 'behavior.binding.upsert',
          target: { spriteId: fixture.spriteId },
          binding: {
            id: fixture.binding.id,
            definitionId: definition.id,
            enabled: true,
            parameters: { amount: 45 },
          },
        },
      ],
    });
    const retry = { ...start, baseVersion: corrected.baseVersion };
    expect(await rest(runs, 'POST', retry, 403)).toMatchObject({
      code: 'SIMULATION_BEHAVIOR_NOT_APPROVED',
    });
    await approveScriptedStageSource(page, { ...fixture, definition });
    const run = await rest<Run>(runs, 'POST', retry, 201);
    expect(run).toMatchObject({ ...retry, status: 'paused' });
    const runPath = `${runs}/${run.id}`;
    const controls = `${runPath}/controls`;
    await mcp(controls, 'POST', { kind: 'play' });
    const activation = await mcp<Run>(controls, 'POST', {
      kind: 'sprite-activate',
      spriteId: fixture.spriteId,
    });
    await expect
      .poll(async () => (await rest<Run>(runPath)).state?.behaviors?.spriteOpacity)
      .toContainEqual(
        expect.objectContaining({
          spriteId: fixture.spriteId,
          instanceId: fixture.binding.id,
          percent: 45,
        }),
      );
    const played = await rest<Run>(runPath);
    expect(played.state?.inputs).toContainEqual(
      expect.objectContaining({
        tick: activation.acceptedActivationTick,
        intent: { kind: 'sprite-activate', spriteId: fixture.spriteId, input: 'api' },
      }),
    );
    expect((await rest<Graph>(graphPath)).diagram.version).toBe(corrected.baseVersion);
  } finally {
    await request.dispose();
  }
});

test('preflights static Behavior targets over REST and MCP and preserves runtime fault attribution', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const graph = fixture.envelope.graph;
  const project = getStudioProject(graph)!;
  const modelGraph = (JSON.parse(await readFile(queue, 'utf8')) as StudioEnvelope).graph;
  graph.diagram.type = modelGraph.diagram.type;
  graph.simulation = modelGraph.simulation;
  graph.nodes = modelGraph.nodes.map((node) => ({ ...node, diagramId: graph.diagram.id }));
  graph.edges = modelGraph.edges.map((edge) => ({ ...edge, diagramId: graph.diagram.id }));
  const work = graph.simulation!.nodes.find(({ type }) => type === 'work')!;
  const control: StudioExploreControl = {
    id: randomUUID(),
    label: 'Work capacity',
    help: '',
    unit: '',
    target: { kind: 'work-capacity', nodeId: work.id },
    input: { kind: 'number', initial: 2, min: 0, max: 4, step: 2 },
  };
  project.exploreControls = [control];
  const physics = getStudioProject(createStudioPhysicsExample('bounce'))!;
  const dynamicBody = physics.bodies!.find(({ type }) => type === 'dynamic')!;
  const staticBody = physics.bodies!.find(({ type }) => type === 'static')!;
  project.physics = { ...physics.physics!, gravityMps2: 0 };
  project.bodies = [dynamicBody, staticBody];
  project.sprites.find(({ id }) => id === fixture.spriteId)!.bodyId = staticBody.id;
  project.sprites.find(({ id }) => id === fixture.decorativeId)!.bodyId = dynamicBody.id;
  const definition = {
    ...fixture.definition,
    name: 'Apply an impulse and set staffing',
    source: `parameter controlTarget as text
parameter bodyTarget as text
on spriteActivated
  if event.bodyId == bodyTarget then
    set control controlTarget to 3
    apply impulse 1 0 to body bodyTarget
  else
    apply impulse 1 0 to body event.bodyId
  end if
end`,
  };
  const firstBinding = {
    ...fixture.binding,
    parameters: { controlTarget: randomUUID(), bodyTarget: staticBody.id },
  };
  const goodBinding = {
    ...firstBinding,
    id: randomUUID(),
    spriteId: fixture.decorativeId,
    parameters: { controlTarget: control.id, bodyTarget: dynamicBody.id },
  };
  project.behaviorInstances = [firstBinding, goodBinding];
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };

  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    await approveScriptedStageSource(page, { ...fixture, definition });
    const graphPath = `/diagrams/${graph.diagram.id}`;
    const studio = `${graphPath}/studio`;
    const runs = `${studio}/runs`;
    const commands = `${studio}/commands`;
    const workers: string[] = [];
    page.on('worker', (worker) => {
      if (new URL(worker.url()).pathname.endsWith('/simulation/worker.ts'))
        workers.push(worker.url());
    });
    const editState = () =>
      page.evaluate(async () => {
        const editorUrl = performance
          .getEntriesByType('resource')
          .map(({ name }) => new URL(name))
          .filter(({ pathname }) => pathname === '/src/state/editor.ts')
          .at(-1);
        if (!editorUrl) throw new Error('The active editor module was not loaded.');
        const { useEditor } = (await import(
          editorUrl.href
        )) as typeof import('../../src/state/editor');
        const { editRevision, history, future, status } = useEditor.getState();
        return { editRevision, history, future, status };
      });
    const readGraph = () => rest<Graph>(graphPath);
    const start = (baseVersion: number) => ({ baseVersion, durationSeconds: 30, seed: 42 });
    const checkDenied = async (field: string, line: number) => {
      const saved = await readGraph();
      await expect.poll(async () => (await editState()).status).toBe('saved');
      const before = await editState();
      const data = start(saved.diagram.version);
      const error = await rest(runs, 'POST', data, 422);
      expect(error).toMatchObject({
        code: 'STUDIO_BEHAVIOR_INVALID_PARAMETERS',
        issues: expect.arrayContaining([
          expect.objectContaining({
            code: 'STUDIO_BEHAVIOR_INVALID_PARAMETERS',
            path: `diagram.settings.studio.behaviorInstances.0.${field}`,
            line,
          }),
        ]),
      });
      expect(await mcp(runs, 'POST', data, 422)).toEqual(error);
      expect((await rest<StudioDocument>(studio)).activeRunId).toBeUndefined();
      expect(workers).toHaveLength(0);
      expect(await readGraph()).toEqual(saved);
      expect(await editState()).toEqual(before);
      return saved.diagram.version;
    };
    const editBinding = (bodyTarget: string) => ({
      type: 'behavior.binding.upsert',
      target: { spriteId: fixture.spriteId },
      binding: {
        id: firstBinding.id,
        definitionId: definition.id,
        enabled: true,
        parameters: { controlTarget: control.id, bodyTarget },
      },
    });

    const badTargetVersion = await checkDenied('parameters.controlTarget', 5);
    await rest(commands, 'POST', {
      baseVersion: badTargetVersion,
      actions: [editBinding(staticBody.id)],
    });
    const badValueVersion = await checkDenied('definitionId', 5);
    const correctedDefinition = {
      ...definition,
      source: definition.source.replace('controlTarget to 3', 'controlTarget to 4'),
    };
    await mcp(commands, 'POST', {
      baseVersion: badValueVersion,
      actions: [
        { type: 'behavior.definition.upsert', scope: 'sprite', definition: correctedDefinition },
      ],
    });
    await approveScriptedStageSource(page, { ...fixture, definition: correctedDefinition });
    const badBodyVersion = await checkDenied('parameters.bodyTarget', 6);
    const corrected = await rest<AuthoringResult>(commands, 'POST', {
      baseVersion: badBodyVersion,
      actions: [editBinding(dynamicBody.id)],
    });
    const saved = await readGraph();
    const run = await mcp<Run>(runs, 'POST', start(corrected.baseVersion), 201);
    await expect.poll(() => workers.length).toBe(1);
    const runPath = `${runs}/${run.id}`;
    const controls = `${runPath}/controls`;
    await rest(controls, 'POST', { kind: 'play' });
    await mcp(controls, 'POST', { kind: 'sprite-activate', spriteId: fixture.decorativeId });
    await expect
      .poll(() => rest<Run>(runPath))
      .toMatchObject({
        status: 'running',
        state: {
          explore: { values: { [control.id]: 4 } },
          physics: {
            commands: expect.arrayContaining([
              expect.objectContaining({
                source: 'behavior',
                command: { kind: 'impulse', bodyId: dynamicBody.id, x: 1, y: 0 },
              }),
            ]),
          },
        },
      });

    const activation = await rest<Run>(controls, 'POST', {
      kind: 'sprite-activate',
      spriteId: fixture.spriteId,
    });
    const fault = {
      definitionId: definition.id,
      instanceId: firstBinding.id,
      event: {
        kind: 'spriteActivated',
        spriteId: fixture.spriteId,
        bodyId: staticBody.id,
        input: 'api',
        tick: activation.acceptedActivationTick,
      },
      line: 8,
      column: 5,
      message: expect.stringContaining('requires a dynamic body'),
    };
    await expect
      .poll(() => mcp<Run>(runPath))
      .toMatchObject({
        status: 'paused',
        state: { status: 'paused', behaviorFault: fault },
      });
    await page.getByRole('button', { name: 'Window', exact: true }).click();
    await page.getByRole('button', { name: 'Open Behavior diagnostics', exact: true }).click();
    const diagnostics = page.getByRole('region', {
      name: 'Behavior diagnostics panel',
      exact: true,
    });
    const errorRow = diagnostics.locator(
      `[data-binding-id="${firstBinding.id}"][data-event="spriteActivated"][data-outcome="error"]`,
    );
    await errorRow.getByRole('button', { name: 'Inspect source', exact: true }).click();
    const captured = diagnostics.getByRole('region', { name: 'Captured Behavior source' });
    await expect(captured.getByText('Line 8, column 5', { exact: true })).toBeVisible();
    expect(await captured.locator('pre > code').textContent()).toBe(correctedDefinition.source);
    expect(await readGraph()).toEqual(saved);
  } finally {
    await request.dispose();
  }
});

test('authors an exact Score span Behavior target through REST and MCP', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  const fixture = scriptedStageFixture();
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${fixture.envelope.graph.diagram.id}/studio`;
    const edits = `${studio}/commands`;
    const validate = `${edits}/validate`;
    const before = await rest<StudioDocument>(studio);
    expect(before.capabilities.spanBehaviorBindings).toBe(true);
    const span = before.project!.spans.find(({ spriteId }) => spriteId === fixture.futureId)!;
    const target = { spanId: span.id };
    const binding = {
      id: randomUUID(),
      definitionId: fixture.definition.id,
      enabled: false,
      parameters: { target: fixture.markerId },
    };
    const action = { type: 'behavior.binding.upsert', target, binding };
    const change = { baseVersion: before.baseVersion, actions: [action] };
    await rest(validate, 'POST', change);
    expect(await mcp(studio)).toEqual(before);
    const ambiguous = { ...action, target: { ...target, spriteId: span.spriteId } };
    await mcp(validate, 'POST', { ...change, actions: [ambiguous] }, 422);
    const applied = await mcp<AuthoringResult>(edits, 'POST', change);
    expect(applied).toMatchObject({
      baseVersion: before.baseVersion + 1,
      results: [{ type: action.type, id: binding.id }],
    });
    const saved = await rest<StudioDocument>(studio);
    expect(saved.project).toEqual({
      ...before.project!,
      behaviorInstances: [
        ...before.project!.behaviorInstances!,
        { ...binding, ...target, spriteId: span.spriteId },
      ],
    });

    await rest(edits, 'POST', {
      baseVersion: saved.baseVersion,
      actions: [{ type: 'behavior.binding.remove', target, bindingId: binding.id }],
    });
    expect((await mcp<StudioDocument>(studio)).project).toEqual(before.project);
  } finally {
    await request.dispose();
  }
});

test('shares physics authoring and ordered live commands through REST and MCP', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const graph = createStudioPhysicsExample('impulse');
    const project = getStudioProject(graph)!;
    delete project.behaviorInstances;
    delete graph.diagram.settings.behaviors;
    const file = { format: 'visual-nerve-studio', formatVersion: 1, graph };
    await page.getByLabel('Import file', { exact: true }).setInputFiles({
      name: 'physics-bridge.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(file)),
    });
    await expect(
      page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
    ).toBeVisible();
    const imported = (await rest<Diagram[]>('/diagrams')).find(
      ({ name }) => name === graph.diagram.name,
    )!;
    const graphPath = `/diagrams/${imported.id}`;
    const path = `${graphPath}/studio`;
    const original = await mcp<StudioDocument>(path);
    expect(original.capabilities.decimalPhysicsVectors).toBe(true);
    const lightId = original.project!.sprites.find(({ name }) => name === 'Light ball')!.bodyId!;
    const heavyId = original.project!.sprites.find(({ name }) => name === 'Heavy ball')!.bodyId!;
    const authored = await mcp<AuthoringResult>(`${path}/commands`, 'POST', {
      baseVersion: original.baseVersion,
      actions: [
        {
          type: 'physics.body.update',
          bodyId: heavyId,
          changes: { type: 'kinematic', collider: { kind: 'rectangle', widthM: 1, heightM: 1 } },
        },
        { type: 'physics.world.update', changes: { impactThresholdNs: 0.25 } },
      ],
    });
    const saved = await rest<Graph>(graphPath);
    const started = await rest<Run>(
      `${path}/runs`,
      'POST',
      { baseVersion: authored.baseVersion, durationSeconds: 30 },
      201,
    );
    const run = `${path}/runs/${started.id}`;
    const controls = `${run}/controls`;
    await expect
      .poll(() => mcp<Run>(run))
      .toMatchObject({
        status: 'paused',
        state: {
          physics: { tick: 0, engine: 'planck@1.4.2', stepTicks: 50, impactThresholdNs: 0.25 },
        },
      });
    const impulse = { kind: 'impulse', bodyId: lightId, x: 4.25, y: -0.5 };
    const velocity = { kind: 'velocity', bodyId: heavyId, x: 1.75, y: 0.25, angularRadps: -0.125 };
    await mcp(
      controls,
      'POST',
      { kind: 'physics-command', command: { ...impulse, bodyId: heavyId } },
      422,
    );
    const physics = (command: object) => ({ kind: 'physics-command', command });
    expect(await rest<Run>(controls, 'POST', physics(impulse))).toMatchObject({
      acceptedPhysicsTick: 50,
    });
    expect(await mcp<Run>(controls, 'POST', physics(velocity))).toMatchObject({
      acceptedPhysicsTick: 50,
    });
    expect(await rest<Run>(run)).toMatchObject({
      status: 'paused',
      state: { physics: { commands: [] } },
    });
    await mcp(controls, 'POST', { kind: 'play' });
    await expect
      .poll(() => rest<Run>(run))
      .toMatchObject({
        state: {
          physics: {
            bodies: expect.arrayContaining([
              expect.objectContaining({
                id: lightId,
                velocity: expect.objectContaining({
                  xMps: expect.closeTo(impulse.x, 8),
                  yMps: expect.closeTo(impulse.y, 8),
                }),
              }),
              expect.objectContaining({
                id: heavyId,
                velocity: expect.objectContaining({
                  xMps: expect.closeTo(velocity.x, 8),
                  yMps: expect.closeTo(velocity.y, 8),
                  angularRadps: expect.closeTo(velocity.angularRadps, 8),
                }),
              }),
            ]),
            commands: [
              { tick: 50, sequence: 1, source: 'user', command: impulse },
              { tick: 50, sequence: 2, source: 'user', command: velocity },
            ],
          },
        },
      });
    await rest(controls, 'POST', { kind: 'reset' });
    await expect
      .poll(() => rest<Run>(run))
      .toMatchObject({
        status: 'paused',
        state: { physics: { tick: 0, commands: [] }, inputs: [] },
      });

    const remove = physics({ kind: 'remove', bodyId: heavyId });
    const add = physics({ kind: 'add', bodyId: heavyId });
    expect(await mcp<Run>(controls, 'POST', remove)).toMatchObject({ acceptedPhysicsTick: 50 });
    await rest(controls, 'POST', remove, 409);
    await mcp(controls, 'POST', physics(velocity), 409);
    await rest(controls, 'POST', add, 409);
    await rest(controls, 'POST', { kind: 'play' });
    await expect
      .poll(async () => (await rest<Run>(run)).state?.physics?.bodies.map(({ id }) => id))
      .toEqual([lightId]);
    const readded = await mcp<Run>(controls, 'POST', add);
    expect(readded.acceptedPhysicsTick).toBeGreaterThan(50);
    const retiredId = randomUUID();
    await rest(
      controls,
      'POST',
      physics({ kind: 'force-stop', bodyId: lightId, forceId: retiredId }),
    );
    expect(
      await mcp(
        controls,
        'POST',
        physics({ kind: 'force-start', bodyId: lightId, forceId: retiredId, x: 60, y: 0 }),
        409,
      ),
    ).toMatchObject({ error: expect.stringMatching(/already been released/i) });
    const forceId = randomUUID();
    const force = physics({ kind: 'force-start', bodyId: lightId, forceId, x: 60, y: 0 });
    expect((await rest<Run>(controls, 'POST', force)).acceptedPhysicsTick).toBeGreaterThanOrEqual(
      readded.acceptedPhysicsTick!,
    );
    await mcp(controls, 'POST', force, 409);
    await expect
      .poll(() => rest<Run>(run))
      .toMatchObject({
        status: 'running',
        state: {
          physics: {
            heldForces: [{ bodyId: lightId, forceId, x: 60, y: 0 }],
            bodies: expect.arrayContaining([expect.objectContaining({ id: heavyId })]),
          },
        },
      });
    await mcp(controls, 'POST', physics({ kind: 'force-stop', bodyId: lightId, forceId }));
    await expect
      .poll(() => rest<Run>(run))
      .toMatchObject({
        status: 'running',
        state: { physics: { heldForces: [] } },
      });
    expect(await rest<Graph>(graphPath)).toEqual(saved);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP enable a caller-identified body and configure its references in one batch', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const original = await rest<Graph>(
      '/import',
      'POST',
      { format: 'json', data: blankGraph('Atomic physics body') },
      201,
    );
    const graphPath = `/diagrams/${original.diagram.id}`;
    const studio = `${graphPath}/studio`;
    const edits = `${studio}/commands`;
    const validate = `${edits}/validate`;
    const [sceneId, castId, spriteId, projectionId, bodyId, scenarioId] = Array.from(
      { length: 6 },
      () => randomUUID(),
    );
    const scenario = { id: scenarioId, name: 'Ball only', initialBodyIds: [bodyId] };
    const enable = { type: 'physics.enable', spriteId, bodyId };
    const create = [
      { type: 'scene.upsert', scene: { id: sceneId, name: 'Ball stage', frameCount: 90 } },
      {
        type: 'cast.upsert',
        member: { id: castId, name: 'Ball', content: { kind: 'shape', shape: 'ellipse' } },
      },
      { type: 'sprite.place', spriteId, castId, position: { xPx: 20, yPx: 20 } },
      { type: 'sprite.place', spriteId: projectionId, castId, position: { xPx: 90, yPx: 45 } },
      enable,
    ];
    const baseVersion = original.diagram.version;
    const collision = {
      baseVersion,
      actions: [...create, { ...enable, spriteId: projectionId }],
    };
    const expectedConflict = await rest(validate, 'POST', collision, 409);
    expect(expectedConflict).toMatchObject({
      code: 'STUDIO_ID_CONFLICT',
      issues: [{ path: `actions.${create.length}.bodyId` }],
    });
    expect(await mcp(edits, 'POST', collision, 409)).toEqual(expectedConflict);
    expect(await rest<Graph>(graphPath)).toEqual(original);
    expect(await mcp<StudioDocument>(studio)).toMatchObject({
      baseVersion,
      project: null,
      capabilities: { physicsEnableBodyId: true },
    });

    const complete = {
      baseVersion,
      actions: [
        ...create,
        { type: 'physics.body.update', bodyId, changes: { massKg: 2 } },
        { type: 'physics.link', spriteId: projectionId, bodyId },
        { type: 'physics.scenario.upsert', scenario },
      ],
    };
    const validated = { diagramId: original.diagram.id, baseVersion, actionCount: 8 };
    expect(await rest(validate, 'POST', complete)).toEqual(validated);
    expect(await mcp(validate, 'POST', complete)).toEqual(validated);
    expect(await mcp<Graph>(graphPath)).toEqual(original);

    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const saved = await mcp<AuthoringResult>(edits, 'POST', complete, 200, operationId);
    expect(saved).toMatchObject({ baseVersion: baseVersion + 1 });
    expect(saved.results.slice(-4)).toEqual([
      { type: 'physics.enable', id: bodyId },
      { type: 'physics.body.update', id: bodyId },
      { type: 'physics.link', id: projectionId },
      { type: 'physics.scenario.upsert', id: scenarioId },
    ]);
    expect(await rest(edits, 'POST', complete, 200, operationId)).toEqual(saved);
    const current = await rest<StudioDocument>(studio);
    expect(current).toMatchObject({
      baseVersion: saved.baseVersion,
      project: {
        bodies: [{ id: bodyId, massKg: 2 }],
        sprites: [
          { id: spriteId, bodyId },
          { id: projectionId, bodyId },
        ],
        physicsScenarios: [scenario],
      },
    });

    expect(
      await rest(edits, 'POST', { baseVersion: saved.baseVersion, actions: [enable] }),
    ).toEqual({
      diagramId: original.diagram.id,
      baseVersion: saved.baseVersion,
      results: [{ type: 'physics.enable', id: bodyId }],
    });
    expect(
      await mcp(
        edits,
        'POST',
        { baseVersion: saved.baseVersion, actions: [{ ...enable, bodyId: randomUUID() }] },
        409,
      ),
    ).toMatchObject({ code: 'STUDIO_ID_CONFLICT', issues: [{ path: 'actions.0.bodyId' }] });
    expect(await mcp<StudioDocument>(studio)).toEqual(current);

    const runs = `${studio}/runs`;
    const started = await rest<Run>(
      runs,
      'POST',
      { baseVersion: saved.baseVersion, physicsScenarioId: scenarioId, durationSeconds: 2 },
      201,
    );
    const run = `${runs}/${started.id}`;
    await expect
      .poll(() => mcp<Run>(run))
      .toMatchObject({
        physicsScenarioId: scenarioId,
        state: { physics: { bodies: [{ id: bodyId }] } },
      });
  } finally {
    await request.dispose();
  }
});

test('REST and MCP edit saved physics bodies and keep live removal separate', async ({
  page,
  playwright,
}) => {
  test.setTimeout(120_000);
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const graph = createStudioPhysicsExample('impulse');
    graph.diagram.name = 'Saved physics lifecycle';
    const fixture = getStudioProject(graph)!;
    const light = fixture.sprites.find(({ name }) => name === 'Light ball')!;
    const heavy = fixture.sprites.find(({ name }) => name === 'Heavy ball')!;
    const jointId = light.bodyId!;
    const headlessId = heavy.bodyId!;
    heavy.bodyId = jointId;
    delete fixture.behaviorInstances;
    delete graph.diagram.settings.behaviors;
    await page.getByLabel('Import file', { exact: true }).setInputFiles({
      name: 'saved-physics.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify({ format: 'visual-nerve-studio', formatVersion: 1, graph }),
      ),
    });
    await expect(
      page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
    ).toBeVisible();
    const graphPath = `/diagrams/${graph.diagram.id}`;
    const studio = `${graphPath}/studio`;
    const edits = `${studio}/commands`;
    const validate = `${edits}/validate`;
    const readStudio = () => rest<StudioDocument>(studio);
    const before = await readStudio();
    const project = before.project!;
    const sharedBody = project.bodies!.find(({ id }) => id === jointId)!;
    const pixelsPerMetre = project.physics!.pixelsPerMetre;
    const pose = { xM: sharedBody.pose.xM + 1, rotationRad: Math.PI / 2 };
    const changePose = {
      baseVersion: before.baseVersion,
      actions: [{ type: 'physics.body.update', bodyId: jointId, changes: { pose } }],
    };
    expect(await mcp(validate, 'POST', changePose)).toMatchObject({
      baseVersion: before.baseVersion,
      actionCount: 1,
    });
    expect(await readStudio()).toEqual(before);
    const movedReceipt = await rest<AuthoringResult>(edits, 'POST', changePose);
    expect(movedReceipt.baseVersion).toBe(before.baseVersion + 1);
    const moved = await readStudio();
    expect(moved.project?.bodies!.find(({ id }) => id === jointId)).toEqual({
      ...sharedBody,
      pose: { ...sharedBody.pose, ...pose },
    });
    const projectedSprites = project.sprites.filter(({ bodyId }) => bodyId === jointId);
    expect(projectedSprites).toHaveLength(2);
    for (const sprite of projectedSprites) {
      const { xPx, yPx, widthPx, heightPx, rotationRad } = sprite.transform;
      const dx = xPx + widthPx / 2 - sharedBody.pose.xM * pixelsPerMetre;
      const dy = yPx + heightPx / 2 + sharedBody.pose.yM * pixelsPerMetre;
      const transformed = moved.project!.sprites.find(({ id }) => id === sprite.id)!;
      expect(transformed.bodyId).toBe(jointId);
      expect(transformed.transform).toMatchObject({
        xPx: expect.closeTo(pose.xM * pixelsPerMetre + dy - widthPx / 2, 8),
        yPx: expect.closeTo(-sharedBody.pose.yM * pixelsPerMetre - dx - heightPx / 2, 8),
        widthPx,
        heightPx,
        rotationRad: expect.closeTo(rotationRad - Math.PI / 2, 8),
      });
    }

    await test.step('live removal affects the worker but the saved edit detaches sprites', async () => {
      const runs = `${studio}/runs`;
      const started = await rest<Run>(
        runs,
        'POST',
        { baseVersion: moved.baseVersion, durationSeconds: 2 },
        201,
      );
      const run = `${runs}/${started.id}`;
      const controls = `${run}/controls`;
      const input = { kind: 'remove', bodyId: jointId };
      expect(
        await mcp<Run>(controls, 'POST', { kind: 'physics-command', command: input }),
      ).toMatchObject({
        acceptedPhysicsTick: 50,
      });
      await rest(controls, 'POST', { kind: 'play' });
      await expect
        .poll(() => mcp<Run>(run))
        .toMatchObject({
          state: {
            physics: {
              bodies: [{ id: headlessId }],
              commands: [{ tick: 50, source: 'user', command: input }],
            },
          },
        });
      expect((await readStudio()).project).toEqual(moved.project);
      await rest(controls, 'POST', { kind: 'stop' });

      const deletion = {
        baseVersion: moved.baseVersion,
        actions: [{ type: 'physics.body.remove', bodyId: jointId }],
      };
      expect(await rest(validate, 'POST', deletion)).toMatchObject({
        baseVersion: moved.baseVersion,
        actionCount: 1,
      });
      expect(await readStudio()).toEqual(moved);
      const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
      const deleted = await mcp<AuthoringResult>(edits, 'POST', deletion, 200, operationId);
      expect(deleted).toMatchObject({
        baseVersion: moved.baseVersion + 1,
        results: [{ type: 'physics.body.remove', id: jointId }],
      });
      expect(await rest(edits, 'POST', deletion, 200, operationId)).toEqual(deleted);
      expect(await rest(edits, 'POST', { ...deletion, baseVersion: deleted.baseVersion })).toEqual(
        deleted,
      );
      const detached = moved.project!.sprites.map((sprite) => {
        if (sprite.bodyId !== jointId) return sprite;
        const { bodyId: _bodyId, ...visual } = sprite;
        return visual;
      });
      expect((await readStudio()).project).toEqual({
        ...moved.project,
        bodies: moved.project!.bodies!.filter(({ id }) => id !== jointId),
        sprites: detached,
      });
      const stage = page.locator('.studio-stage');
      await expect(stage.locator(`[data-sprite-id="${light.id}"]`)).toBeVisible();
      await expect(stage.locator(`[data-sprite-id="${heavy.id}"]`)).toBeVisible();
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect.poll(async () => (await readStudio()).project).toEqual(moved.project);
    });

    const definition = {
      id: randomUUID(),
      name: 'Matches headless body contact',
      version: 4,
      source: `on spriteContactBegin
  if event.otherBodyId == "${headlessId}" then
    signal score "headless contact"
  end if
end`,
    };
    const target = { spriteId: light.id };
    const binding = {
      id: randomUUID(),
      definitionId: definition.id,
      enabled: true,
      parameters: {},
    };
    const bound = await mcp<AuthoringResult>(edits, 'POST', {
      baseVersion: (await readStudio()).baseVersion,
      actions: [
        { type: 'behavior.definition.upsert', scope: 'sprite', definition },
        { type: 'behavior.binding.upsert', target, binding },
      ],
    });
    const referenced = await readStudio();
    const removeHeadless = { type: 'physics.body.remove', bodyId: headlessId };
    const rejected = { baseVersion: bound.baseVersion, actions: [removeHeadless] };
    const inUse = await mcp(validate, 'POST', rejected, 422);
    expect(inUse).toMatchObject({
      code: 'STUDIO_BODY_IN_USE',
      error: expect.stringContaining(definition.name),
    });
    expect(await rest(edits, 'POST', rejected, 422)).toEqual(inUse);
    expect(await readStudio()).toEqual(referenced);

    await test.step('select and edit an unprojected saved body in Physics world', async () => {
      const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
      if (!(await inspector.isVisible())) {
        await page.getByRole('button', { name: 'Window', exact: true }).click();
        await page.getByRole('button', { name: 'Open Inspector', exact: true }).click();
      }
      await inspector.getByRole('button', { name: 'Physics world', exact: true }).click();
      const world = inspector.getByRole('region', { name: 'Physics world', exact: true });
      const picker = world.getByRole('combobox', { name: 'Physics body', exact: true });
      await picker.selectOption(headlessId);
      const remove = world.getByRole('button', { name: 'Remove saved body', exact: true });
      const confirmation = page.getByRole('dialog', { name: 'Remove saved body', exact: true });
      const confirm = confirmation.getByRole('button', {
        name: 'Confirm saved body removal',
        exact: true,
      });
      await remove.click();
      await confirm.click();
      await expect(confirmation.getByRole('alert')).toContainText(definition.name);
      expect(await readStudio()).toEqual(referenced);
      await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
      await rest(edits, 'POST', {
        baseVersion: bound.baseVersion,
        actions: [{ type: 'behavior.binding.remove', target, bindingId: binding.id }],
      });

      await world.getByRole('checkbox', { name: 'Show collider', exact: true }).check();
      const headless = project.bodies!.find(({ id }) => id === headlessId)!;
      const overlay = page.locator(`.studio-stage-collider[data-body-id="${headlessId}"]`);
      await expect(overlay).toBeVisible();
      const left = () => overlay.evaluate((el: HTMLElement) => Number.parseFloat(el.style.left));
      const initialLeft = await left();
      const startX = world.getByRole('spinbutton', { name: 'Start X (m)', exact: true });
      const xM = headless.pose.xM + 0.6;
      expect(Number(await startX.inputValue())).toBeCloseTo(headless.pose.xM, 8);
      await startX.fill(String(xM));
      await startX.press('Enter');
      await expect.poll(left).toBeCloseTo(initialLeft + 0.6 * pixelsPerMetre, 8);
      await expect
        .poll(
          async () =>
            (await readStudio()).project?.bodies!.find(({ id }) => id === headlessId)?.pose.xM,
        )
        .toBeCloseTo(xM, 8);
      const edited = await readStudio();
      expect(edited.project?.sprites.some(({ bodyId }) => bodyId === headlessId)).toBe(false);

      await remove.click();
      await expect(overlay).toBeVisible();
      await confirm.click();
      await expect(overlay).toHaveCount(0);
      await expect
        .poll(async () => (await readStudio()).project)
        .toEqual({
          ...edited.project,
          bodies: edited.project!.bodies!.filter(({ id }) => id !== headlessId),
        });
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect.poll(async () => (await readStudio()).project).toEqual(edited.project);

      await bridgeAccess(page, request, 'read');
      const current = await readStudio();
      const denied = { baseVersion: current.baseVersion, actions: [removeHeadless] };
      await rest(validate, 'POST', denied, 403);
      await mcp(edits, 'POST', denied, 403);
      expect(await readStudio()).toEqual(current);
    });
  } finally {
    await request.dispose();
  }
});

test('authors and starts saved physics variants over REST and MCP without changing a live capture', async ({
  page,
  playwright,
}) => {
  test.setTimeout(120_000);
  const bridge = new URL(bridgeOrigin!);
  await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const graph = createStudioPhysicsExample('impulse');
    graph.diagram.name = 'Physics variants through the bridge';
    const fixture = getStudioProject(graph)!;
    delete fixture.behaviorInstances;
    delete graph.diagram.settings.behaviors;
    const [light, heavy] = fixture.bodies!;
    await page.getByLabel('Import file', { exact: true }).setInputFiles({
      name: 'physics-variants.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify({ format: 'visual-nerve-studio', formatVersion: 1, graph }),
      ),
    });
    await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const edits = `${studio}/commands`;
    const runs = `${studio}/runs`;
    const read = () => rest<StudioDocument>(studio);
    const before = await read();
    expect(before.capabilities.authoringActions).toEqual(
      expect.arrayContaining(['physics.scenario.upsert', 'physics.scenario.remove']),
    );
    const empty = { id: randomUUID(), name: 'Empty', initialBodyIds: [] };
    const lightOnly = { id: randomUUID(), name: 'Light ball only', initialBodyIds: [light.id] };
    const actions = [empty, lightOnly].map((scenario) => ({
      type: 'physics.scenario.upsert',
      scenario,
    }));
    const malformed = {
      baseVersion: before.baseVersion,
      actions: [
        ...actions,
        {
          type: 'physics.scenario.upsert',
          scenario: { ...empty, initialBodyIds: [randomUUID()] },
        },
      ],
    };
    expect(await mcp(edits, 'POST', malformed, 422)).toMatchObject({ code: 'STUDIO_INVALID' });
    expect(await read()).toEqual(before);
    const batch = { baseVersion: before.baseVersion, actions };
    await rest(`${edits}/validate`, 'POST', batch);
    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const write = await mcp<AuthoringResult>(edits, 'POST', batch, 200, operationId);
    expect(await rest(edits, 'POST', batch, 200, operationId)).toEqual(write);
    expect((await read()).project?.physicsScenarios).toEqual([empty, lightOnly]);

    await mcp(
      runs,
      'POST',
      { baseVersion: write.baseVersion, physicsScenarioId: randomUUID() },
      422,
    );
    const opened = await mcp<Run>(
      runs,
      'POST',
      {
        baseVersion: write.baseVersion,
        physicsScenarioId: empty.id,
        durationSeconds: 8,
      },
      201,
    );
    const path = `${runs}/${opened.id}`;
    const controls = `${path}/controls`;
    await expect
      .poll(() => rest<Run>(path))
      .toMatchObject({
        physicsScenarioId: empty.id,
        state: { tick: 0, physics: { bodies: [] } },
      });
    const add = { kind: 'add', bodyId: heavy.id };
    expect(await rest(controls, 'POST', { kind: 'physics-command', command: add })).toMatchObject({
      acceptedPhysicsTick: 50,
    });
    await mcp(controls, 'POST', { kind: 'play' });
    await expect
      .poll(() => mcp<Run>(path))
      .toMatchObject({
        physicsScenarioId: empty.id,
        state: { physics: { bodies: [{ id: heavy.id }], commands: [{ tick: 50, command: add }] } },
      });
    const deletion = await rest<AuthoringResult>(edits, 'POST', {
      baseVersion: write.baseVersion,
      actions: [{ type: 'physics.scenario.remove', scenarioId: empty.id }],
    });
    expect((await read()).project?.physicsScenarios).toEqual([lightOnly]);
    await mcp(controls, 'POST', { kind: 'reset' });
    await expect
      .poll(() => rest<Run>(path))
      .toMatchObject({
        physicsScenarioId: empty.id,
        state: { tick: 0, physics: { bodies: [], commands: [] } },
      });
    await rest(controls, 'POST', { kind: 'stop' });

    const next = await rest<Run>(
      runs,
      'POST',
      {
        baseVersion: deletion.baseVersion,
        physicsScenarioId: lightOnly.id,
      },
      201,
    );
    await expect
      .poll(() => mcp<Run>(`${runs}/${next.id}`))
      .toMatchObject({
        physicsScenarioId: lightOnly.id,
        state: { tick: 0, physics: { bodies: [{ id: light.id }] } },
      });
    await mcp(`${runs}/${next.id}/controls`, 'POST', { kind: 'stop' });
    const packages = `${studio}/player-packages/prepare`;
    const packageInput = {
      baseVersion: deletion.baseVersion,
      selection: {
        sceneIds: [fixture.scenes[0].id],
        explainStepIds: [],
        controlIds: [],
        physicsScenarioIds: [lightOnly.id],
      },
      options: { seed: 1, durationSeconds: 4, physicsScenarioId: lightOnly.id },
    };
    const prepared = await mcp(packages, 'POST', packageInput);
    expect(prepared).toMatchObject({
      baseVersion: deletion.baseVersion,
      archiveBytes: expect.any(Number),
    });
    expect(await read()).toMatchObject({ preparedPlayerPackage: prepared });
  } finally {
    await request.dispose();
  }
});

test('REST and MCP share editable Bézier paths and export a vector gradient on two sprites', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { sceneId } = fixture;
  const project = getStudioProject(graph)!;
  delete graph.diagram.settings.behaviors;
  delete project.behaviorInstances;
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const commands = path + '/commands';
    const validate = commands + '/validate';
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioVectorShapes).toBe(true);
    const castId = randomUUID();
    const content = {
      kind: 'vector',
      intrinsicSize: { widthPx: 80, heightPx: 60 },
      regPoint: { x: 0.1, y: 0.5 },
      paths: [
        {
          closed: true,
          vertices: [
            { x: 8, y: 8, out: { x: 10, y: -8 } },
            { x: 68, y: 16, in: { x: -16, y: 6 } },
            { x: 8, y: 42 },
          ],
        },
        {
          closed: false,
          vertices: [
            { x: 8, y: 4 },
            { x: 8, y: 56 },
          ],
        },
      ],
      fill: {
        kind: 'linear',
        start: '#0A79B3',
        end: '#ffffff',
        angle: 22.5,
        cycles: 2,
        spread: 90.5,
        offsetX: 5,
        offsetY: -10,
      },
      stroke: '#1e3344',
      strokeWidthPx: 1.5,
    };
    const member = { id: castId, name: 'Pennant', content };
    const first = {
      type: 'sprite.placeAtPlayhead',
      spriteId: randomUUID(),
      castId,
      sceneId,
      frame: 0,
      spanId: randomUUID(),
      position: { xPx: 10, yPx: 60 },
    };
    const second = {
      type: 'sprite.place',
      spriteId: randomUUID(),
      castId,
      pivot: { x: 0.5, y: 0.5 },
      position: { xPx: 170, yPx: 60, widthPx: 40, heightPx: 30 },
    };
    const batch = {
      baseVersion: initial.baseVersion,
      actions: [{ type: 'cast.upsert', member }, first, second],
    };
    await mcp(validate, 'POST', batch);
    expect(await rest<StudioDocument>(path)).toEqual(initial);
    const saved = await rest<AuthoringResult>(commands, 'POST', batch);
    expect(saved.results.map(({ id }) => id)).toEqual([castId, first.spriteId, second.spriteId]);
    const read = await mcp<StudioDocument>(path);
    expect(read.capabilities.studioVectorShapes).toBe(true);
    expect(read.project!.cast.find((m) => m.id === castId)).toEqual(member);
    expect(read.project!.sprites.find((s) => s.id === first.spriteId)?.transform).toMatchObject(
      content.intrinsicSize,
    );
    expect(read.project!.sprites.find((s) => s.id === second.spriteId)).toMatchObject({
      pivot: second.pivot,
      transform: second.position,
    });
    const art = page.locator('.studio-stage-viewport [data-studio-vector]');
    await expect(art).toHaveCount(2);
    for (const svg of await art.all()) {
      await expect(svg).toHaveAttribute('viewBox', '0 0 80 60');
      await expect(svg.locator('linearGradient stop')).toHaveCount(4);
      await expect(svg.locator('path[fill-rule="evenodd"]')).toHaveAttribute(
        'd',
        'M8 8 C18 0 52 22 68 16 L8 42 Z',
      );
      await expect(svg.locator('path[fill="none"]')).toHaveAttribute('d', 'M8 4 L8 56');
    }
    const update = (cycles: number) => ({
      baseVersion: saved.baseVersion,
      actions: [
        { type: 'sprite.update', spriteId: first.spriteId, changes: { opacity: 0.75 } },
        {
          type: 'cast.upsert',
          member: {
            ...member,
            content: { ...content, fill: { ...content.fill, kind: 'radial', cycles } },
          },
        },
      ],
    });
    const invalid = update(17);
    const failure = await rest(validate, 'POST', invalid, 422);
    expect(failure).toMatchObject({ issues: [{ path: 'actions.1.member.content.fill.cycles' }] });
    expect(await mcp(commands, 'POST', invalid, 422)).toEqual(failure);
    expect(await rest<StudioDocument>(path)).toEqual(read);

    const change = update(1);
    const changed = await mcp<AuthoringResult>(commands, 'POST', change);
    const current = (await rest<StudioDocument>(path)).project!;
    expect(current.cast.find((m) => m.id === castId)).toEqual(change.actions[1].member);
    expect(current.sprites.find((s) => s.id === first.spriteId)?.opacity).toBe(0.75);
    await expect(art.locator('radialGradient')).toHaveCount(2);
    await expect(art.locator('linearGradient')).toHaveCount(0);

    const exports = path + '/frame-exports';
    const { jobId } = await mcp<StageFrameExportJobStatus>(
      exports,
      'POST',
      {
        format: 'svg',
        source: {
          kind: 'saved',
          baseVersion: changed.baseVersion,
          position: { sceneId, frame: 0 },
        },
      },
      201,
    );
    const job = exports + '/' + jobId;
    await expect
      .poll(async () => (await rest<StageFrameExportJobStatus>(job)).state)
      .toBe('succeeded');
    const result = await rest<Awaited<ReturnType<typeof stageFrameExportJobs.result>>>(
      job + '/result',
    );
    const svg = Buffer.from(result.data, 'base64').toString('utf8');
    expect(svg).toContain('<radialGradient');
    expect(svg).toContain('M8 8 C18 0 52 22 68 16 L8 42 Z');
    expect(svg).toContain('M8 4 L8 56');
    expect(svg.match(/<use href="#vector-\d+"/g)).toHaveLength(2);

    const definition = {
      id: randomUUID(),
      name: 'Flying pennant',
      version: 4,
      source: 'On startMovie\n  place sprite 1 from member "Pennant" at 95, 10 size 80, 60\nend',
    };
    const binding = {
      id: randomUUID(),
      definitionId: definition.id,
      enabled: true,
      parameters: {},
    };
    const revision = await rest<AuthoringResult>(commands, 'POST', {
      baseVersion: changed.baseVersion,
      actions: [
        { type: 'behavior.definition.upsert', scope: 'movie', definition },
        { type: 'behavior.binding.upsert', target: { movie: true }, binding },
      ],
    });
    await approveMovieSource(page, definition.id);
    const started = await mcp<Run>(
      path + '/runs',
      'POST',
      { baseVersion: revision.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = path + '/runs/' + started.id;
    await rest(run + '/controls', 'POST', { kind: 'play' });
    const runtime = async () => (await mcp<Run>(run)).state?.behaviors?.runtimeSprites;
    await expect
      .poll(runtime)
      .toMatchObject([{ castId, channel: 1, x: 95, y: 10, width: 80, height: 60 }]);
    const runtimeId = (await runtime())![0].spriteId;
    const placed = page.locator(
      `.studio-stage-viewport [data-sprite-id="${runtimeId}"] [data-studio-vector]`,
    );
    await expect(placed.locator('radialGradient')).toHaveCount(1);
    await expect(placed.locator('path[fill-rule="evenodd"]')).toHaveAttribute(
      'd',
      'M8 8 C18 0 52 22 68 16 L8 42 Z',
    );
  } finally {
    await request.dispose();
  }
});

test('REST and MCP create and animate a Chart node in one Studio batch', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const graph = withStudioProject(blankGraph('Chart animation'), emptyStudioProject());
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'chart-animation.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole('region', { name: 'Studio', exact: true })).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const path = `/diagrams/${graph.diagram.id}`;
    const studio = `${path}/studio`;
    const commands = `${studio}/commands`;
    const validate = `${commands}/validate`;
    const initial = await mcp<StudioDocument>(studio);
    const baseVersion = initial.baseVersion;
    expect(initial.capabilities.authoringActions).toContain('chartNode.create');
    const nodeId = randomUUID();
    const create = {
      type: 'chartNode.create',
      nodeId,
      nodeType: 'process',
      title: 'Pack',
      x: -12.5,
      y: 0,
    };
    const scene = { id: randomUUID(), name: 'Dispatch', frameCount: 60 };
    const member = { id: randomUUID(), name: 'Package', content: { kind: 'chartNode' } };
    const spriteId = randomUUID();
    const spanId = randomUUID();
    const position = { xPx: 20, yPx: 30 };
    const keys = [
      { id: randomUUID(), frame: 0, value: position },
      { id: randomUUID(), frame: 20, value: { xPx: 220, yPx: 90 } },
    ];
    const actions = [
      create,
      { type: 'scene.upsert', scene },
      { type: 'cast.upsert', member },
      {
        type: 'sprite.placeAtPlayhead',
        spriteId,
        nodeId,
        castId: member.id,
        position,
        sceneId: scene.id,
        frame: 5,
        spanId,
        stillDurationFrames: 21,
      },
      ...keys.map((keyframe) => ({
        type: 'keyframe.upsert',
        spanId,
        property: 'position',
        keyframe,
      })),
    ];
    const conflict = {
      baseVersion,
      actions: [...actions.slice(0, 3), create, ...actions.slice(3)],
    };
    const rejected = await rest(validate, 'POST', conflict, 409);
    expect(rejected).toMatchObject({
      code: 'STUDIO_ID_CONFLICT',
      issues: [{ path: 'actions.3.nodeId' }],
    });
    expect(await mcp(commands, 'POST', conflict, 409)).toEqual(rejected);
    const unexpected = { baseVersion, actions: [{ ...create, source: 'on startMovie\nend' }] };
    expect(await rest(commands, 'POST', unexpected, 422)).toMatchObject({
      code: 'STUDIO_INVALID_INPUT',
      issues: [{ path: 'actions.0.source' }],
    });
    const batch = { baseVersion, actions };
    expect(await mcp(validate, 'POST', batch)).toEqual({
      diagramId: graph.diagram.id,
      baseVersion,
      actionCount: 6,
    });
    expect(await rest(studio)).toEqual(initial);
    expect((await rest<Graph>(path)).nodes).toEqual([]);
    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const result = await rest<AuthoringResult>(commands, 'POST', batch, 200, operationId);
    expect(await mcp(commands, 'POST', batch, 200, operationId)).toEqual(result);
    expect(result.baseVersion).toBe(baseVersion + 1);
    expect(result.results[0]).toEqual({ type: create.type, id: nodeId });
    const node = { id: nodeId, nodeType: 'process', title: 'Pack', x: -12.5, y: 0 };
    expect((await mcp<Graph>(path)).nodes).toMatchObject([node]);
    const saved = (await rest<StudioDocument>(studio)).project;
    expect(saved).toMatchObject({
      sprites: [{ id: spriteId, castId: member.id, nodeId }],
      spans: [{ id: spanId, spriteId, firstFrame: 5, endFrame: 26 }],
      tracks: [{ spanId, property: 'position', keyframes: keys }],
    });
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect
      .poll(async () => (await rest<StudioDocument>(studio)).project)
      .toEqual(initial.project);
    expect((await mcp<Graph>(path)).nodes).toEqual([]);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect.poll(async () => (await mcp<StudioDocument>(studio)).project).toEqual(saved);
    expect((await rest<Graph>(path)).nodes).toMatchObject([node]);
  } finally {
    await request.dispose();
  }
});

test('places visual Cast at the Score playhead through REST and MCP with exact saved layering', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const graph = blankGraph('Timed Cast placement');
  const project = emptyStudioProject();
  project.stageLayerOrder = 'sprite';
  project.stageFrame = { widthPx: 160, heightPx: 120, background: '#ffffff' };
  const sceneId = randomUUID();
  project.scenes.push({ id: sceneId, name: 'Opening', frameCount: 32 });
  const [lower, upper] = ['Lower', 'Upper'].map((name) => ({ id: randomUUID(), sceneId, name }));
  project.channels.push(lower, upper);
  const position = { xPx: 10, yPx: 10, widthPx: 60, heightPx: 40 };
  const originalSprites = ['Background', 'Foreground', 'Later'].map((name) => {
    const castId = randomUUID();
    project.cast.push({ id: castId, name, content: { kind: 'shape', shape: 'rectangle' } });
    return {
      id: randomUUID(),
      castId,
      name,
      opacity: 1,
      transform: { ...position, rotationRad: 0 },
    };
  });
  const [background, foreground, later] = originalSprites;
  project.sprites.push(...originalSprites);
  project.spans.push(
    { id: randomUUID(), spriteId: foreground.id, channelId: upper.id, firstFrame: 0, endFrame: 32 },
    { id: randomUUID(), spriteId: later.id, channelId: lower.id, firstFrame: 12, endFrame: 32 },
  );
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'timed-cast-placement.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole('region', { name: 'Studio', exact: true })).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const commands = `${studio}/commands`;
    const validate = `${commands}/validate`;
    const initial = await rest<StudioDocument>(studio);
    const member = {
      id: randomUUID(),
      name: 'New rectangle',
      content: {
        kind: 'shape',
        shape: 'rectangle',
        style: { fill: '#266494' },
        intrinsicSize: { widthPx: 42.5, heightPx: 22 },
      },
    };
    const placement = {
      type: 'sprite.placeAtPlayhead',
      spriteId: randomUUID(),
      castId: member.id,
      position: { xPx: position.xPx, yPx: position.yPx },
      sceneId,
      frame: 5,
      spanId: randomUUID(),
      preferredChannelId: upper.id,
      stillDurationFrames: 20,
    };
    expect(initial.capabilities.authoringActions).toContain(placement.type);
    const batch = (action: object) => ({
      baseVersion: initial.baseVersion,
      actions: [{ type: 'cast.upsert', member }, action],
    });
    const invalid = batch({ ...placement, frame: 32 });
    const rejected = await rest(validate, 'POST', invalid, 422);
    expect(rejected).toMatchObject({
      code: 'STUDIO_INVALID_INPUT',
      issues: [{ path: 'actions.1.frame' }],
    });
    expect(await mcp(commands, 'POST', invalid, 422)).toEqual(rejected);
    const invalidSize = {
      ...batch(placement),
      actions: [
        {
          type: 'cast.upsert',
          member: {
            ...member,
            content: { ...member.content, intrinsicSize: { widthPx: 42.5, heightPx: 0 } },
          },
        },
        placement,
      ],
    };
    const rejectedSize = await rest(validate, 'POST', invalidSize, 422);
    expect(rejectedSize).toMatchObject({
      code: 'STUDIO_INVALID',
      issues: [{ path: 'actions.0.member.content.intrinsicSize.heightPx' }],
    });
    expect(await mcp(commands, 'POST', invalidSize, 422)).toEqual(rejectedSize);
    const intended = batch(placement);
    const preflight = await mcp(validate, 'POST', intended);
    expect(preflight).toEqual({
      diagramId: graph.diagram.id,
      baseVersion: initial.baseVersion,
      actionCount: 2,
    });
    expect(await rest(validate, 'POST', intended)).toEqual(preflight);
    expect(await rest(studio)).toEqual(initial);

    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const first = await rest<AuthoringResult>(commands, 'POST', intended, 200, operationId);
    expect(await mcp(commands, 'POST', intended, 200, operationId)).toEqual(first);
    expect(first).toMatchObject({
      baseVersion: initial.baseVersion + 1,
      results: [
        { type: 'cast.upsert', id: member.id },
        {
          type: placement.type,
          id: placement.spriteId,
          spanId: placement.spanId,
          channelId: lower.id,
        },
      ],
    });
    const saved = (await mcp<StudioDocument>(studio)).project!;
    expect(saved.sprites.map(({ id }) => id)).toEqual([
      background.id,
      placement.spriteId,
      foreground.id,
      later.id,
    ]);
    expect(saved.cast.at(-1)).toEqual(member);
    expect(saved.sprites.find(({ id }) => id === placement.spriteId)?.transform).toEqual({
      ...placement.position,
      ...member.content.intrinsicSize,
      rotationRad: 0,
    });
    expect(saved.spans.at(-1)).toEqual({
      id: placement.spanId,
      spriteId: placement.spriteId,
      channelId: lower.id,
      firstFrame: 5,
      endFrame: 12,
    });
    const stage = page.locator('.studio-dock-stage .studio-stage-sprite');
    await expect
      .poll(() =>
        stage.evaluateAll((sprites) =>
          sprites.map((sprite) => sprite.getAttribute('data-sprite-id')),
        ),
      )
      .toEqual(saved.sprites.map(({ id }) => id));

    const full = {
      ...placement,
      spriteId: randomUUID(),
      spanId: randomUUID(),
      newChannelId: randomUUID(),
      stillDurationFrames: 3,
      position: { ...placement.position, widthPx: position.widthPx },
    };
    const keyframe = { id: randomUUID(), frame: 2, value: 0.6 };
    const another = {
      baseVersion: first.baseVersion,
      actions: [
        full,
        { type: 'keyframe.upsert', spanId: full.spanId, property: 'opacity', keyframe },
      ],
    };
    const reserved = await mcp<{ operationId: string }>('/operations', 'POST', {}, 201);
    const second = await mcp<AuthoringResult>(commands, 'POST', another, 200, reserved.operationId);
    expect(await rest(commands, 'POST', another, 200, reserved.operationId)).toEqual(second);
    expect(second.results[0]).toEqual({
      type: full.type,
      id: full.spriteId,
      spanId: full.spanId,
      channelId: full.newChannelId,
    });
    const after = (await rest<StudioDocument>(studio)).project!;
    expect(after.channels.at(-1)).toEqual({ id: full.newChannelId, sceneId, name: member.name });
    expect(after.sprites.find(({ id }) => id === full.spriteId)?.transform).toEqual({
      ...full.position,
      heightPx: member.content.intrinsicSize.heightPx,
      rotationRad: 0,
    });
    expect(after.spans.at(-1)).toEqual({
      id: full.spanId,
      spriteId: full.spriteId,
      channelId: full.newChannelId,
      firstFrame: 5,
      endFrame: 8,
    });
    expect(after.tracks?.at(-1)).toMatchObject({ spanId: full.spanId, keyframes: [keyframe] });

    const undo = page.getByRole('button', { name: 'Undo', exact: true });
    await undo.click();
    await expect.poll(async () => (await rest<StudioDocument>(studio)).project).toEqual(saved);
    await undo.click();
    await expect
      .poll(async () => (await rest<StudioDocument>(studio)).project)
      .toEqual(initial.project);
  } finally {
    await request.dispose();
  }
});

test('preserves intrinsic Cast text and button dimensions through REST and MCP placements', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const graph = blankGraph('Reusable Cast dimensions');
  const project = emptyStudioProject();
  const sceneId = randomUUID();
  const channelId = randomUUID();
  project.scenes.push({ id: sceneId, name: 'Opening', frameCount: 48 });
  project.channels.push({ id: channelId, sceneId, name: 'Artwork' });
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'cast-dimensions.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, exact: true })).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const commands = `${studio}/commands`;
    const validate = `${commands}/validate`;
    const initial = await rest<StudioDocument>(studio);
    const members = [
      {
        id: randomUUID(),
        name: 'Heading',
        content: { kind: 'text', text: 'Heading', intrinsicSize: { widthPx: 240.5, heightPx: 70 } },
      },
      {
        id: randomUUID(),
        name: 'Continue',
        content: {
          kind: 'button',
          text: 'Continue',
          intrinsicSize: { widthPx: 195, heightPx: 50 },
        },
      },
    ];
    const castActions = members.map((member) => ({ type: 'cast.upsert', member }));
    const initialPlacements = members.map(({ id: castId }, index) => ({
      type: 'sprite.place',
      spriteId: randomUUID(),
      castId,
      position: { xPx: 20, yPx: 30 + index * 100 },
    }));
    const create = {
      baseVersion: initial.baseVersion,
      actions: [...castActions, ...initialPlacements],
    };
    const valid = await rest(validate, 'POST', create);
    expect(await mcp(validate, 'POST', create)).toEqual(valid);
    for (const [index, member] of members.entries()) {
      const badSize = {
        baseVersion: initial.baseVersion,
        actions: [
          ...castActions.slice(0, index),
          {
            type: 'cast.upsert',
            member: {
              ...member,
              content: {
                ...member.content,
                intrinsicSize: { ...member.content.intrinsicSize, widthPx: 0 },
              },
            },
          },
        ],
      };
      const rejected = await rest(validate, 'POST', badSize, 422);
      expect(rejected).toMatchObject({
        code: 'STUDIO_INVALID',
        issues: [{ path: `actions.${index}.member.content.intrinsicSize.widthPx` }],
      });
      expect(await mcp(commands, 'POST', badSize, 422)).toEqual(rejected);
    }
    expect(await rest(studio)).toEqual(initial);

    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const created = await rest<AuthoringResult>(commands, 'POST', create, 200, operationId);
    expect(await mcp(commands, 'POST', create, 200, operationId)).toEqual(created);
    const authored = (await mcp<StudioDocument>(studio)).project!;
    expect(authored.cast).toEqual(members);
    expect(authored.sprites.map(({ transform }) => transform)).toEqual(
      initialPlacements.map(({ position }, index) => ({
        ...position,
        ...members[index].content.intrinsicSize,
        rotationRad: 0,
      })),
    );

    const resized = { widthPx: 340, heightPx: 110 };
    const timedPlacements = initialPlacements.map((placement, index) => ({
      ...placement,
      type: 'sprite.placeAtPlayhead',
      spriteId: randomUUID(),
      spanId: randomUUID(),
      sceneId,
      frame: index * 12,
      stillDurationFrames: 10,
      preferredChannelId: channelId,
    }));
    const reused = await mcp<AuthoringResult>(commands, 'POST', {
      baseVersion: created.baseVersion,
      actions: [
        ...initialPlacements.map(({ spriteId }) => ({
          type: 'sprite.update',
          spriteId,
          changes: { transform: resized },
        })),
        ...timedPlacements,
      ],
    });
    const copied = (await rest<StudioDocument>(studio)).project!;
    expect(copied.cast).toEqual(members);
    for (const [index, { spriteId, spanId, frame }] of timedPlacements.entries()) {
      expect(
        copied.sprites.find(({ id }) => id === initialPlacements[index].spriteId)?.transform,
      ).toMatchObject(resized);
      expect(copied.sprites.find(({ id }) => id === spriteId)?.transform).toMatchObject(
        members[index].content.intrinsicSize,
      );
      expect(copied.spans.find(({ id }) => id === spanId)).toMatchObject({
        spriteId,
        channelId,
        firstFrame: frame,
        endFrame: frame + 10,
      });
    }

    const replacements = [
      {
        ...initialPlacements[0],
        spriteId: randomUUID(),
        position: { xPx: 20, yPx: 30, widthPx: 90 },
      },
      {
        ...initialPlacements[1],
        spriteId: randomUUID(),
        position: { xPx: 20, yPx: 130, heightPx: 35 },
      },
    ];
    await rest(commands, 'POST', {
      baseVersion: reused.baseVersion,
      actions: [
        ...copied.sprites.map(({ id: spriteId }) => ({ type: 'sprite.remove', spriteId })),
        ...replacements,
      ],
    });
    const final = (await mcp<StudioDocument>(studio)).project!;
    expect(final.cast).toEqual(members);
    expect(final.spans).toEqual([]);
    expect(final.sprites.map(({ id, transform }) => ({ id, transform }))).toEqual(
      replacements.map(({ spriteId: id, position }, index) => ({
        id,
        transform: { ...members[index].content.intrinsicSize, ...position, rotationRad: 0 },
      })),
    );
  } finally {
    await request.dispose();
  }
});

test('switches Stage depth and moves Score channels through REST and MCP while runs keep their captures', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const title = 'Captured Stage layer mode';
  const graph = blankGraph(title);
  const project = emptyStudioProject();
  const diagramId = graph.diagram.id;
  const sceneId = randomUUID();
  project.stageLayerOrder = 'sprite';
  project.stageFrame = { widthPx: 140, heightPx: 120, background: '#ffffff' };
  project.scenes.push({ id: sceneId, name: 'Opening', frameCount: 24 });
  const layers = [
    { name: 'Red rectangle', fill: '#e02a3c' },
    { name: 'Blue rectangle', fill: '#305ce0' },
  ].map((layer) => ({
    ...layer,
    castId: randomUUID(),
    spriteId: randomUUID(),
    channelId: randomUUID(),
  }));
  const [red, blue] = layers;
  for (const { name, fill, castId, spriteId, channelId } of layers) {
    project.cast.push({
      id: castId,
      name,
      content: { kind: 'shape', shape: 'rectangle', style: { fill } },
    });
    project.sprites.push({
      id: spriteId,
      castId,
      name,
      opacity: 1,
      transform: { xPx: 20, yPx: 20, widthPx: 80, heightPx: 80, rotationRad: 0 },
    });
    project.spans.push({ id: randomUUID(), spriteId, channelId, firstFrame: 0, endFrame: 24 });
  }
  project.channels.push(
    { id: blue.channelId, sceneId, name: 'Background' },
    { id: red.channelId, sceneId, name: 'Foreground' },
  );
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'captured-stage-layer-mode.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const studio = `/diagrams/${diagramId}/studio`;
    const commands = `${studio}/commands`;
    const validate = `${commands}/validate`;
    const exports = `${studio}/frame-exports`;
    const position = { sceneId, frame: 0 };
    const sprites = page.locator('.studio-dock-stage .studio-stage-sprite');
    const stageOrder = () =>
      sprites.evaluateAll((items) => items.map((item) => item.getAttribute('data-sprite-id')));
    const exportPaintOrder = async (
      send: typeof rest,
      source: StageFrameExportJobStatus['source'],
    ) => {
      const job = await send<StageFrameExportJobStatus>(
        exports,
        'POST',
        { format: 'svg', source },
        201,
      );
      const path = `${exports}/${job.jobId}`;
      await expect
        .poll(() => mcp<StageFrameExportJobStatus>(path))
        .toMatchObject({ state: 'succeeded', source });
      type Result = Awaited<ReturnType<typeof stageFrameExportJobs.result>>;
      const result = await rest<Result>(`${path}/result`);
      expect(result).toMatchObject({ mimeType: 'image/svg+xml', complete: true });
      return page.evaluate(
        ({ svg, fills }) =>
          Array.from(new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll('rect'))
            .map((rect) => rect.getAttribute('fill'))
            .filter((fill) => fill !== null && fills.includes(fill)),
        { svg: Buffer.from(result.data, 'base64').toString('utf8'), fills: [red.fill, blue.fill] },
      );
    };

    await bridgeAccess(page, request, 'read', bridge);
    const baseline = await rest<StudioDocument>(studio);
    expect(await mcp<StudioDocument>(studio)).toEqual(baseline);
    expect(baseline.capabilities.authoringActions).toContain('stageLayerOrder.set');
    expect(baseline.project?.stageLayerOrder).toBe('sprite');
    const change = (order: string) => ({
      baseVersion: baseline.baseVersion,
      actions: [{ type: 'stageLayerOrder.set', order }],
    });
    await rest(validate, 'POST', change('score'), 403);
    await mcp(commands, 'POST', change('score'), 403);
    expect(await rest<StudioDocument>(studio)).toEqual(baseline);

    await bridgeAccess(page, request, 'write');
    const badMode = change('arbitrary');
    const rejected = await rest(validate, 'POST', badMode, 422);
    expect(rejected).toMatchObject({
      code: 'STUDIO_INVALID_INPUT',
      issues: [{ path: 'actions.0.order' }],
    });
    expect(await mcp(commands, 'POST', badMode, 422)).toEqual(rejected);
    expect(await rest(validate, 'POST', change('score'))).toMatchObject({
      baseVersion: baseline.baseVersion,
      actionCount: 1,
    });
    expect(await mcp<StudioDocument>(studio)).toEqual(baseline);

    const started = await rest<Run>(
      `${studio}/runs`,
      'POST',
      { baseVersion: baseline.baseVersion, start: position },
      201,
    );
    const runPath = `${studio}/runs/${started.id}`;
    await expect
      .poll(() => mcp<Run>(runPath))
      .toMatchObject({
        snapshotId: expect.any(Number),
        baseVersion: baseline.baseVersion,
        status: 'paused',
        state: { tick: 0, score: { position } },
      });
    const captured = await mcp<Run>(runPath);
    await expect.poll(stageOrder).toEqual([red.spriteId, blue.spriteId]);

    const changed = await mcp<AuthoringResult>(commands, 'POST', change('score'));
    expect(changed).toMatchObject({
      baseVersion: baseline.baseVersion + 1,
      results: [{ type: 'stageLayerOrder.set', id: diagramId }],
    });
    const saved = await rest<StudioDocument>(studio);
    expect(await mcp<StudioDocument>(studio)).toEqual(saved);
    expect(saved).toMatchObject({ baseVersion: changed.baseVersion, activeRunId: started.id });
    expect(saved.project).toEqual({ ...baseline.project, stageLayerOrder: 'score' });
    expect(await rest<Run>(runPath)).toEqual(captured);
    expect(await stageOrder()).toEqual([red.spriteId, blue.spriteId]);
    expect(
      await exportPaintOrder(rest, { kind: 'saved', baseVersion: changed.baseVersion, position }),
    ).toEqual([blue.fill, red.fill]);
    expect(
      await exportPaintOrder(mcp, {
        kind: 'run',
        runId: started.id,
        baseVersion: baseline.baseVersion,
        snapshotId: captured.snapshotId!,
      }),
    ).toEqual([red.fill, blue.fill]);

    await rest(`${runPath}/controls`, 'POST', { kind: 'stop' });
    await expect.poll(stageOrder).toEqual([blue.spriteId, red.spriteId]);
    const after = await mcp<StudioDocument>(studio);
    expect(after).toEqual(await rest<StudioDocument>(studio));
    expect(after.activeRunId).toBeUndefined();
    expect(after.project).toEqual(saved.project);

    expect(after.capabilities.authoringActions).toContain('channel.move');
    const channelRun = await mcp<Run>(
      `${studio}/runs`,
      'POST',
      { baseVersion: after.baseVersion, start: position },
      201,
    );
    const channelRunPath = `${studio}/runs/${channelRun.id}`;
    await expect
      .poll(() => rest<Run>(channelRunPath))
      .toMatchObject({
        status: 'paused',
        snapshotId: expect.any(Number),
      });
    const channelSnapshot = await rest<Run>(channelRunPath);
    const move = (baseVersion: number, index: number) => ({
      baseVersion,
      actions: [{ type: 'channel.move', channelId: red.channelId, index }],
    });
    const outOfBounds = move(after.baseVersion, 2);
    expect(await mcp(commands, 'POST', outOfBounds, 422)).toEqual(
      await rest(validate, 'POST', outOfBounds, 422),
    );
    await rest(validate, 'POST', move(after.baseVersion, 0));
    expect((await rest<StudioDocument>(studio)).baseVersion).toBe(after.baseVersion);
    const moved = await mcp<AuthoringResult>(commands, 'POST', move(after.baseVersion, 0));
    expect(moved).toMatchObject({
      baseVersion: after.baseVersion + 1,
      results: [{ type: 'channel.move', id: red.channelId }],
    });
    const reordered = await rest<StudioDocument>(studio);
    expect(await mcp<StudioDocument>(studio)).toEqual(reordered);
    expect(reordered.project).toEqual({
      ...after.project,
      channels: [...after.project!.channels].reverse(),
    });
    expect(await rest<AuthoringResult>(commands, 'POST', move(moved.baseVersion, 0))).toMatchObject(
      {
        baseVersion: moved.baseVersion,
      },
    );
    expect(await rest<Run>(channelRunPath)).toEqual(channelSnapshot);
    expect(await stageOrder()).toEqual([blue.spriteId, red.spriteId]);
    expect(
      await exportPaintOrder(rest, { kind: 'saved', baseVersion: moved.baseVersion, position }),
    ).toEqual([red.fill, blue.fill]);
    await mcp(`${channelRunPath}/controls`, 'POST', { kind: 'stop' });
    await expect.poll(stageOrder).toEqual([red.spriteId, blue.spriteId]);
  } finally {
    await request.dispose();
  }
});

test('REST, MCP and Inspector reorder Stage layers while an existing run keeps its captured order', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const title = 'Stage layer order bridge';
    const initial = await rest<Graph>(
      '/import',
      'POST',
      { format: 'json', data: blankGraph(title) },
      201,
    );
    const studio = `/diagrams/${initial.diagram.id}/studio`;
    const edits = `${studio}/commands`;
    const validate = `${edits}/validate`;
    const runs = `${studio}/runs`;
    const sceneId = randomUUID();
    const stageFrame = { widthPx: 140, heightPx: 120, background: '#ffffff' };
    const layers = [
      { name: 'Red layer', fill: '#e02a3c' },
      { name: 'Green layer', fill: '#2ab45a' },
      { name: 'Blue layer', fill: '#305ce0' },
    ].map((layer, index) => ({
      ...layer,
      castId: randomUUID(),
      spriteId: randomUUID(),
      position: { xPx: 20 + 10 * index, yPx: 20 + 10 * index, widthPx: 80, heightPx: 80 },
    }));
    const [red, green, blue] = layers.map(({ spriteId }) => spriteId);
    const originalOrder = [red, green, blue];
    await mcp<AuthoringResult>(edits, 'POST', {
      baseVersion: initial.diagram.version,
      actions: [
        {
          type: 'scene.upsert',
          scene: { id: sceneId, name: 'Overlapping layers', frameCount: 90 },
        },
        { type: 'stageFrame.set', frame: stageFrame },
        ...layers.flatMap(({ castId, spriteId, name, fill, position }) => [
          {
            type: 'cast.upsert',
            member: {
              id: castId,
              name,
              content: { kind: 'shape', shape: 'rectangle', style: { fill } },
            },
          },
          { type: 'sprite.place', spriteId, castId, position },
        ]),
      ],
    });
    await page.getByRole('button', { name: title, exact: true }).click();
    await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
    const sprites = page.locator('.studio-dock-stage .studio-stage-sprite');
    const stageOrder = () =>
      sprites.evaluateAll((elements) => elements.map((el) => el.getAttribute('data-sprite-id')));
    const readStudio = () => rest<StudioDocument>(studio);
    const savedOrder = async () => (await readStudio()).project!.sprites.map(({ id }) => id);
    await expect.poll(stageOrder).toEqual(originalOrder);
    const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
    if (!(await inspector.isVisible())) {
      await page.getByRole('button', { name: 'Window', exact: true }).click();
      await page.getByRole('button', { name: 'Open Inspector', exact: true }).click();
    }
    const chooseRed = () =>
      page.getByRole('combobox', { name: 'Stage sprite', exact: true }).selectOption(red);
    await chooseRed();
    const controls = inspector.getByRole('group', { name: 'Stage layer order', exact: true });
    const button = (name: string) => controls.getByRole('button', { name, exact: true });
    for (const label of ['Bring forward', 'Send backward', 'Bring to front', 'Send to back']) {
      const control = button(label);
      await expect(control.locator('svg[aria-hidden="true"]')).toBeVisible();
      await expect(control).toHaveAttribute('title', label);
      await expect(control).toHaveText('');
    }
    const capturedOrder = controls.getByText('Saved order applies to the next run.', {
      exact: true,
    });
    const selected = page.locator(`.studio-dock-stage [data-sprite-id="${red}"]`);
    await expect(selected).toHaveAttribute('data-selected', 'true');
    await expect(capturedOrder).toBeHidden();
    await expect(button('Send backward')).toHaveAttribute('aria-disabled', 'true');
    await expect(button('Send to back')).toHaveAttribute('aria-disabled', 'true');

    const original = await readStudio();
    expect(original.capabilities.authoringActions).toContain('sprite.reorder');
    expect((await mcp<StudioDocument>(studio)).capabilities).toEqual(original.capabilities);
    const reorder = (
      baseVersion: number,
      spriteId: string,
      order: 'forward' | 'backward' | 'front' | 'back',
    ) => ({
      baseVersion,
      actions: [{ type: 'sprite.reorder', spriteId, order }],
    });
    const unknown = reorder(original.baseVersion, randomUUID(), 'front');
    const missing = await mcp(validate, 'POST', unknown, 422);
    expect(missing).toMatchObject({
      code: 'STUDIO_INVALID_INPUT',
      issues: [{ path: 'actions.0.spriteId' }],
    });
    expect(await rest(edits, 'POST', unknown, 422)).toEqual(missing);
    const forward = reorder(original.baseVersion, red, 'forward');
    expect(await mcp(validate, 'POST', forward)).toMatchObject({
      baseVersion: original.baseVersion,
      actionCount: 1,
    });
    expect(await readStudio()).toEqual(original);
    expect(await stageOrder()).toEqual(originalOrder);
    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const moved = await rest<AuthoringResult>(edits, 'POST', forward, 200, operationId);
    expect(moved).toMatchObject({
      baseVersion: original.baseVersion + 1,
      results: [{ type: 'sprite.reorder', id: red }],
    });
    expect(await mcp(edits, 'POST', forward, 200, operationId)).toEqual(moved);
    await expect.poll(stageOrder).toEqual([green, red, blue]);
    expect(await savedOrder()).toEqual([green, red, blue]);
    await expect(selected).toHaveAttribute('data-selected', 'true');
    expect(await mcp(edits, 'POST', reorder(moved.baseVersion, blue, 'front'))).toMatchObject({
      baseVersion: moved.baseVersion,
      results: [{ type: 'sprite.reorder', id: blue }],
    });

    const undo = () => page.getByRole('button', { name: 'Undo', exact: true }).click();
    await undo();
    await expect.poll(stageOrder).toEqual(originalOrder);
    await expect.poll(async () => (await readStudio()).project).toEqual(original.project);

    const exportStage = async (format: 'png' | 'svg') => {
      await page.getByRole('button', { name: 'Export Stage', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Export Stage', exact: true });
      await dialog
        .getByRole('combobox', { name: 'Stage export format', exact: true })
        .selectOption(format);
      const downloading = page.waitForEvent('download');
      await dialog.getByRole('button', { name: 'Export', exact: true }).click();
      const file = await downloading;
      await expect(dialog).toBeHidden();
      return readFile((await file.path())!);
    };
    const pngOverlap = async () => {
      const png = await exportStage('png');
      return page.evaluate(async (data) => {
        const source = new Image();
        source.src = `data:image/png;base64,${data}`;
        await source.decode();
        const canvas = document.createElement('canvas');
        canvas.width = source.naturalWidth;
        canvas.height = source.naturalHeight;
        const context = canvas.getContext('2d')!;
        context.drawImage(source, 0, 0);
        return {
          width: canvas.width,
          height: canvas.height,
          rgba: Array.from(context.getImageData(60, 60, 1, 1).data),
        };
      }, png.toString('base64'));
    };
    const savedFront = [green, blue, red];
    await test.step('captured Stage and exports preserve their original draw order', async () => {
      const baseVersion = (await readStudio()).baseVersion;
      const started = await rest<Run>(runs, 'POST', { baseVersion, durationSeconds: 2 }, 201);
      const captured = `${runs}/${started.id}`;
      await expect
        .poll(() => mcp<Run>(captured))
        .toMatchObject({
          baseVersion,
          status: 'paused',
          state: { tick: 0 },
        });
      const front = await mcp<AuthoringResult>(edits, 'POST', reorder(baseVersion, red, 'front'));
      expect(front.baseVersion).toBe(baseVersion + 1);
      expect(await savedOrder()).toEqual(savedFront);
      expect(await stageOrder()).toEqual(originalOrder);
      await expect(capturedOrder).toBeVisible();
      expect(await pngOverlap()).toEqual({ width: 140, height: 120, rgba: [48, 92, 224, 255] });
      expect(await rest<Run>(captured)).toMatchObject({ baseVersion, status: 'paused' });

      await rest(`${captured}/controls`, 'POST', { kind: 'stop' });
      await expect.poll(stageOrder).toEqual(savedFront);
      await expect(capturedOrder).toBeHidden();
      const next = await mcp<Run>(
        runs,
        'POST',
        { baseVersion: front.baseVersion, durationSeconds: 2 },
        201,
      );
      const nextRun = `${runs}/${next.id}`;
      await expect
        .poll(() => rest<Run>(nextRun))
        .toMatchObject({
          baseVersion: front.baseVersion,
          status: 'paused',
          state: { tick: 0 },
        });
      expect(await stageOrder()).toEqual(savedFront);
      expect(await pngOverlap()).toEqual({ width: 140, height: 120, rgba: [224, 42, 60, 255] });
      const svg = (await exportStage('svg')).toString('utf8');
      const colors = await page.evaluate(
        ({ svg, fills }) => {
          const xml = new DOMParser().parseFromString(svg, 'image/svg+xml');
          return Array.from(xml.querySelectorAll('rect'))
            .map((rect) => rect.getAttribute('fill'))
            .filter((fill) => fill !== null && fills.includes(fill));
        },
        { svg, fills: layers.map(({ fill }) => fill) },
      );
      expect(colors).toEqual([layers[1].fill, layers[2].fill, layers[0].fill]);
      await mcp(`${nextRun}/controls`, 'POST', { kind: 'stop' });
    });

    await test.step('Inspector keeps the selected sprite while moving its saved layer', async () => {
      await chooseRed();
      await expect(button('Bring forward')).toHaveAttribute('aria-disabled', 'true');
      await expect(button('Bring to front')).toHaveAttribute('aria-disabled', 'true');
      await button('Send backward').press('Enter');
      await expect.poll(stageOrder).toEqual([green, red, blue]);
      await expect.poll(savedOrder).toEqual([green, red, blue]);
      await expect(selected).toHaveAttribute('data-selected', 'true');
      await button('Send to back').click();
      await expect.poll(stageOrder).toEqual(originalOrder);
      await expect.poll(savedOrder).toEqual(originalOrder);
      await button('Bring to front').click();
      await expect.poll(stageOrder).toEqual(savedFront);
      await expect.poll(savedOrder).toEqual(savedFront);
      await undo();
      await expect.poll(stageOrder).toEqual(originalOrder);
      await expect.poll(savedOrder).toEqual(originalOrder);
    });
  } finally {
    await request.dispose();
  }
});

test('REST and MCP validate Studio edits and replay reserved Studio starts, an impulse, and stops', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const imported = await rest<Graph>(
      '/import',
      'POST',
      { format: 'json', data: blankGraph('Studio runtime receipts') },
      201,
    );
    const graphPath = `/diagrams/${imported.diagram.id}`;
    const studio = `${graphPath}/studio`;
    const runs = `${studio}/runs`;
    const edits = `${studio}/commands`;
    const validate = `${edits}/validate`;
    const [sceneId, castId, spriteId, projectionId] = Array.from({ length: 4 }, () => randomUUID());
    const authored = await rest<AuthoringResult>(edits, 'POST', {
      baseVersion: imported.diagram.version,
      actions: [
        { type: 'scene.upsert', scene: { id: sceneId, name: 'Receipt test', frameCount: 90 } },
        {
          type: 'cast.upsert',
          member: { id: castId, name: 'Ball', content: { kind: 'shape', shape: 'ellipse' } },
        },
        { type: 'sprite.place', spriteId, castId, position: { xPx: 20, yPx: 20 } },
        {
          type: 'sprite.place',
          spriteId: projectionId,
          castId,
          position: { xPx: 90, yPx: 45, widthPx: 51, heightPx: 23 },
        },
        { type: 'physics.enable', spriteId },
        { type: 'physics.world.update', changes: { gravityMps2: 0 } },
      ],
    });
    const bodyId = authored.results.find(({ type }) => type === 'physics.enable')!.id;
    const reserve = async () =>
      (await rest<{ operationId: string }>('/operations', 'POST', {}, 201)).operationId;
    const move = {
      type: 'sprite.update',
      spriteId,
      changes: { name: 'Moved ball', transform: { xPx: 120 } },
    };
    const update = { baseVersion: authored.baseVersion, actions: [move] };
    const saved =
      await test.step('validate a batch before committing linked sprite physics', async () => {
        const before = await rest<Graph>(graphPath);
        const forecast = {
          diagramId: imported.diagram.id,
          baseVersion: authored.baseVersion,
          actionCount: 1,
        };
        expect(await rest(validate, 'POST', update)).toEqual(forecast);
        expect(await mcp(validate, 'POST', update)).toEqual(forecast);
        const invalid = {
          ...update,
          actions: [move, { type: 'physics.material.update', spriteId, changes: { massKg: -1 } }],
        };
        const dryError = await rest(validate, 'POST', invalid, 422);
        expect(dryError).toMatchObject({
          issues: [{ path: 'diagram.settings.studio.bodies.0.massKg' }],
        });
        expect(await mcp(edits, 'POST', invalid, 422)).toEqual(dryError);
        expect(await rest<Graph>(graphPath)).toEqual(before);

        const commitId = await reserve();
        expect(await rest(validate, 'POST', update, 422, commitId)).toMatchObject({
          code: 'INVALID_OPERATION_READ',
        });
        const committed = await mcp<AuthoringResult>(edits, 'POST', update, 200, commitId);
        expect(committed).toMatchObject({
          baseVersion: authored.baseVersion + 1,
          results: [{ type: 'sprite.update', id: spriteId }],
        });
        const graph = await rest<Graph>(graphPath);
        const originalProject = getStudioProject(before)!;
        const movedProject = getStudioProject(graph)!;
        const originalBody = originalProject.bodies!.find(({ id }) => id === bodyId)!;
        const movedBody = movedProject.bodies!.find(({ id }) => id === bodyId)!;
        expect(movedProject.sprites[0]).toMatchObject({
          id: spriteId,
          bodyId,
          name: 'Moved ball',
          transform: { xPx: 120 },
        });
        expect(movedBody.pose.xM - originalBody.pose.xM).toBeCloseTo(
          100 / movedProject.physics!.pixelsPerMetre,
          9,
        );
        expect(await mcp(validate, 'POST', update, 409)).toMatchObject({
          code: 'VERSION_CONFLICT',
        });
        return graph;
      });
    const linked =
      await test.step('share one saved physics body through REST and MCP', async () => {
        const before = getStudioProject(saved)!;
        const link = { type: 'physics.link', spriteId: projectionId, bodyId };
        const batch = { baseVersion: saved.diagram.version, actions: [link] };
        expect(await mcp(validate, 'POST', batch)).toMatchObject({ actionCount: 1 });
        const committed = await rest<AuthoringResult>(edits, 'POST', batch);
        expect(committed.results).toEqual([{ type: 'physics.link', id: projectionId }]);
        const current = await mcp<StudioDocument>(studio);
        expect(current.capabilities.authoringActions).toContain('physics.link');
        expect(current.project?.bodies).toEqual(before.bodies);
        expect(current.project?.sprites[1]).toEqual({ ...before.sprites[1], bodyId });
        expect(
          await mcp<AuthoringResult>(edits, 'POST', {
            ...batch,
            baseVersion: committed.baseVersion,
          }),
        ).toEqual(committed);
        return committed;
      });
    const stale = await reserve();
    await mcp(runs, 'POST', { baseVersion: imported.diagram.version }, 409, stale);
    expect((await rest<StudioDocument>(studio)).activeRunId).toBeUndefined();

    const startId = await reserve();
    const start = { baseVersion: linked.baseVersion, durationSeconds: 2, seed: 981 };
    const [started, retriedStart] = await Promise.all([
      rest<Run>(runs, 'POST', start, 201, startId),
      mcp<Run>(runs, 'POST', start, 201, startId),
    ]);
    expect(retriedStart).toEqual(started);
    expect(started).toMatchObject({ ...start, status: 'paused' });
    expect((await rest<StudioDocument>(studio)).activeRunId).toBe(started.id);
    const run = `${runs}/${started.id}`;
    const controls = `${run}/controls`;
    await expect
      .poll(() => mcp<Run>(run))
      .toMatchObject({
        state: { physics: { tick: 0, commands: [] } },
      });

    const impulseId = await reserve();
    const impulse = { kind: 'impulse', bodyId, x: 4, y: 0 };
    const input = { kind: 'physics-command', command: impulse };
    const [accepted, retriedImpulse] = await Promise.all([
      mcp<Run>(controls, 'POST', input, 200, impulseId),
      rest<Run>(controls, 'POST', input, 200, impulseId),
    ]);
    expect(retriedImpulse).toEqual(accepted);
    expect(accepted.acceptedPhysicsTick).toBe(50);
    expect(await rest(`/operations/${impulseId}`)).toMatchObject({
      state: 'succeeded',
      resultAvailable: true,
      status: 200,
      result: accepted,
    });
    expect(
      await mcp(controls, 'POST', { ...input, command: { ...impulse, x: 8 } }, 409, impulseId),
    ).toMatchObject({ code: 'OPERATION_CONFLICT' });
    await mcp(controls, 'POST', { kind: 'play' });
    await expect
      .poll(() => rest<Run>(run))
      .toMatchObject({
        state: {
          physics: {
            commands: [{ tick: 50, sequence: 1, source: 'user', command: impulse }],
            bodies: [{ id: bodyId, velocity: { xMps: expect.closeTo(4, 8) } }],
          },
        },
      });
    expect(await mcp(controls, 'POST', input, 200, impulseId)).toEqual(accepted);
    expect((await rest<Run>(run)).state?.physics?.commands).toHaveLength(1);
    const detached = await mcp<AuthoringResult>(edits, 'POST', {
      baseVersion: linked.baseVersion,
      actions: [{ type: 'physics.link', spriteId: projectionId, bodyId: null }],
    });
    expect(detached.results).toEqual([{ type: 'physics.link', id: projectionId }]);
    const afterDetach = await rest<StudioDocument>(studio);
    expect(afterDetach.project?.sprites[1]).toEqual(getStudioProject(saved)!.sprites[1]);
    expect(afterDetach.project?.bodies).toEqual(getStudioProject(saved)!.bodies);
    expect((await rest<Run>(run)).baseVersion).toBe(linked.baseVersion);
    const detachedGraph = await rest<Graph>(graphPath);
    expect(detachedGraph.diagram.version).toBe(detached.baseVersion);

    const stopId = await reserve();
    const stopped = await rest(controls, 'POST', { kind: 'stop' }, 200, stopId);
    expect(stopped).toMatchObject({ id: started.id, status: 'stopped' });
    await rest(run, 'GET', undefined, 404);
    expect((await mcp<StudioDocument>(studio)).activeRunId).toBeUndefined();
    expect(await mcp(controls, 'POST', { kind: 'stop' }, 200, stopId)).toEqual(stopped);
    expect(await rest<Graph>(graphPath)).toEqual(detachedGraph);

    await bridgeAccess(page, request, 'read');
    expect(await rest(`/operations/${stopId}`, 'GET', undefined, 409)).toMatchObject({
      code: 'OPERATION_OUTCOME_UNKNOWN',
    });
    await mcp(validate, 'POST', { ...update, baseVersion: detached.baseVersion }, 403);
    await mcp(runs, 'POST', start, 403);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP import, deduplicate, and replace Cast images shared by Stage sprites', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const images = await page.evaluate(() => {
      function raster(mime: string, widthPx: number, heightPx: number, fill: string) {
        const canvas = document.createElement('canvas');
        canvas.width = widthPx;
        canvas.height = heightPx;
        const paint = canvas.getContext('2d')!;
        paint.fillStyle = fill;
        paint.fillRect(0, 0, widthPx, heightPx);
        paint.fillStyle = '#ffffff';
        paint.fillRect(10, 4, 8, 12);
        const url = canvas.toDataURL(mime);
        return { mime, widthPx, heightPx, url, data: url.split(',')[1] };
      }
      return {
        original: raster('image/png', 48, 32, '#3d6588'),
        replacement: raster('image/jpeg', 64, 40, '#8a4c26'),
      };
    });
    const { original, replacement } = images;
    const title = 'Studio media bridge';
    const initial = await rest<Graph>(
      '/import',
      'POST',
      { format: 'json', data: blankGraph(title) },
      201,
    );
    const graphPath = `/diagrams/${initial.diagram.id}`;
    const studio = `${graphPath}/studio`;
    const edits = `${studio}/commands`;
    const validate = `${edits}/validate`;
    const [castId, sharedCastId, firstSprite, secondSprite, thirdSprite] = Array.from(
      { length: 5 },
      () => randomUUID(),
    );
    const importImage = (id: string, name: string) => ({
      type: 'cast.image.import',
      castId: id,
      name,
      data: original.data,
    });
    const replaceImage = (data: string) => ({ type: 'cast.image.replace', castId, data });
    const place = (id: string, spriteId: string, xPx: number) => ({
      type: 'sprite.place',
      castId: id,
      spriteId,
      position: { xPx, yPx: 20 },
    });
    const batch = {
      baseVersion: initial.diagram.version,
      actions: [
        importImage(castId, 'Queue sketch'),
        place(castId, firstSprite, 20),
        place(castId, secondSprite, 100),
      ],
    };
    const preview = {
      diagramId: initial.diagram.id,
      baseVersion: batch.baseVersion,
      actionCount: 3,
    };
    expect(await mcp(validate, 'POST', batch)).toEqual(preview);
    expect(await rest<Graph>(graphPath)).toEqual(initial);
    const reserve = async () =>
      (await rest<{ operationId: string }>('/operations', 'POST', {}, 201)).operationId;
    const importId = await reserve();
    const [imported, retried] = await Promise.all([
      rest<AuthoringResult>(edits, 'POST', batch, 200, importId),
      mcp<AuthoringResult>(edits, 'POST', batch, 200, importId),
    ]);
    expect(retried).toEqual(imported);
    expect(imported).toMatchObject({
      baseVersion: batch.baseVersion + 1,
      results: [
        { type: 'cast.image.import', id: castId, assetId: expect.any(String) },
        { type: 'sprite.place', id: firstSprite },
        { type: 'sprite.place', id: secondSprite },
      ],
    });
    const originalId = imported.results[0].assetId!;
    const deduped = await mcp<AuthoringResult>(edits, 'POST', {
      baseVersion: imported.baseVersion,
      actions: [
        importImage(sharedCastId, 'Original sketch'),
        place(sharedCastId, thirdSprite, 180),
      ],
    });
    expect(deduped.results[0]).toMatchObject({ id: sharedCastId, assetId: originalId });
    const before = await rest<Graph>(graphPath);
    const beforeStudio = getStudioProject(before)!;
    expect(beforeStudio.assets.map(({ id }) => id)).toEqual([originalId]);
    expect(beforeStudio.cast.map(({ content }) => content)).toEqual([
      { kind: 'asset', assetId: originalId },
      { kind: 'asset', assetId: originalId },
    ]);

    const damaged = Buffer.from(original.data, 'base64');
    const imageData = damaged.indexOf('IDAT', 33);
    expect(imageData).toBeGreaterThan(32);
    damaged.writeUInt16BE(0, imageData + 4);
    for (const [data, code] of [
      [`${original.data}\n`, 'STUDIO_INVALID_INPUT'],
      [damaged.toString('base64'), 'STUDIO_INVALID_ACTION'],
    ]) {
      const invalid = {
        baseVersion: deduped.baseVersion,
        actions: [
          { type: 'sprite.update', spriteId: firstSprite, changes: { name: 'Must roll back' } },
          replaceImage(data),
        ],
      };
      const error = await rest(validate, 'POST', invalid, 422);
      expect(error).toMatchObject({ code, issues: [{ path: 'actions.1.data' }] });
      expect(await mcp(edits, 'POST', invalid, 422)).toEqual(error);
      expect(await rest<Graph>(graphPath)).toEqual(before);
    }
    expect(
      await mcp(
        validate,
        'POST',
        {
          baseVersion: deduped.baseVersion,
          actions: [replaceImage(Buffer.alloc(2 * 1024 * 1024 + 1).toString('base64'))],
        },
        413,
      ),
    ).toMatchObject({ code: 'STUDIO_IMAGE_TOO_LARGE', issues: [{ path: 'actions.0.data' }] });
    expect(await rest<Graph>(graphPath)).toEqual(before);

    const updated = await mcp<AuthoringResult>(edits, 'POST', {
      baseVersion: deduped.baseVersion,
      actions: [replaceImage(replacement.data)],
    });
    expect(updated.baseVersion).toBe(deduped.baseVersion + 1);
    expect(updated.results[0]).toMatchObject({ type: 'cast.image.replace', id: castId });
    const replacementId = updated.results[0].assetId!;
    expect(replacementId).toBeTruthy();
    expect(replacementId).not.toBe(originalId);
    const saved = await rest<Graph>(graphPath);
    const savedStudio = getStudioProject(saved)!;
    expect(savedStudio.sprites).toEqual(beforeStudio.sprites);
    expect(savedStudio.cast).toEqual([
      { id: castId, name: 'Queue sketch', content: { kind: 'asset', assetId: replacementId } },
      {
        id: sharedCastId,
        name: 'Original sketch',
        content: { kind: 'asset', assetId: originalId },
      },
    ]);
    const projection = await mcp<StudioDocument>(studio);
    expect(projection.project?.assets).toHaveLength(2);
    for (const [image, id] of [
      [original, originalId],
      [replacement, replacementId],
    ] as const) {
      const asset = projection.project?.assets.find((value) => value.id === id);
      const bytes = Buffer.from(image.data, 'base64');
      expect(asset).toMatchObject({
        id,
        mime: image.mime,
        widthPx: image.widthPx,
        heightPx: image.heightPx,
        byteLength: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      });
      expect(asset).not.toHaveProperty('data');
    }
    const same = await rest<AuthoringResult>(edits, 'POST', {
      baseVersion: updated.baseVersion,
      actions: [replaceImage(replacement.data)],
    });
    expect(same).toEqual(updated);
    expect(await mcp<Graph>(graphPath)).toEqual(saved);

    await page.getByRole('button', { name: title, exact: true }).click();
    await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
    for (const [id, image] of [
      [firstSprite, replacement],
      [secondSprite, replacement],
      [thirdSprite, original],
    ] as const) {
      const stageImage = page.locator(`.studio-stage [data-sprite-id="${id}"] img`);
      await expect(stageImage).toBeVisible();
      await expect(stageImage).toHaveAttribute('src', image.url);
      await expect
        .poll(() =>
          stageImage.evaluate((el: HTMLImageElement) => [el.naturalWidth, el.naturalHeight]),
        )
        .toEqual([image.widthPx, image.heightPx]);
    }

    await bridgeAccess(page, request, 'read');
    const current = await rest<StudioDocument>(studio);
    const denied = { baseVersion: current.baseVersion, actions: [replaceImage(original.data)] };
    await rest(validate, 'POST', denied, 403);
    await mcp(edits, 'POST', denied, 403);
    expect(await rest<StudioDocument>(studio)).toEqual(current);
  } finally {
    await request.dispose();
  }
});

test('Cast upserts can exchange originals and release the last reference in encrypted storage', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const password = await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const images = await Promise.all([
      whiteboard(page, 'First sketch.png', '#385a78'),
      whiteboard(page, 'Second sketch.png', '#a04d67'),
    ]);
    const title = 'Cast original exchange';
    const graph = await rest<Graph>(
      '/import',
      'POST',
      { format: 'json', data: blankGraph(title) },
      201,
    );
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const edits = `${studio}/commands`;
    const castIds = images.map(() => randomUUID());
    const imported = await rest<AuthoringResult>(edits, 'POST', {
      baseVersion: graph.diagram.version,
      actions: [
        ...images.map(({ name, buffer }, index) => ({
          type: 'cast.image.import',
          castId: castIds[index],
          name,
          data: buffer.toString('base64'),
        })),
        {
          type: 'sprite.place',
          castId: castIds[0],
          spriteId: randomUUID(),
          position: { xPx: 20, yPx: 20 },
        },
      ],
    });
    const originalId = imported.results[0].assetId!;
    const replacementId = imported.results[1].assetId!;
    const heading = page.getByRole('heading', { name: title, exact: true, level: 1 });
    await page.getByRole('button', { name: title, exact: true }).click();
    await expect(heading).toBeVisible();
    const before = authored(await exportStudio(page));
    expect(before.assets.map(({ data }) => data)).toEqual(
      images.map(({ buffer }) => buffer.toString('base64')),
    );
    const repoint = (member: (typeof before.cast)[number], assetId: string) => ({
      type: 'cast.upsert',
      member: { ...member, content: { kind: 'asset', assetId } },
    });
    const [first, second] = before.cast;
    const current = await rest<StudioDocument>(studio);
    const swap = {
      baseVersion: current.baseVersion,
      actions: [repoint(first, replacementId), repoint(second, originalId)],
    };
    expect(await rest(`${edits}/validate`, 'POST', swap)).toMatchObject({
      baseVersion: swap.baseVersion,
      actionCount: 2,
    });
    const swapped = await mcp<AuthoringResult>(edits, 'POST', swap);
    const exchanged = authored(await exportStudio(page));
    expect(exchanged.assets).toEqual(before.assets);
    expect(exchanged.cast.map(({ content }) => content)).toEqual([
      { kind: 'asset', assetId: replacementId },
      { kind: 'asset', assetId: originalId },
    ]);
    const released = await rest<AuthoringResult>(edits, 'POST', {
      baseVersion: swapped.baseVersion,
      actions: [repoint(second, replacementId)],
    });
    expect(released.baseVersion).toBe(swapped.baseVersion + 1);
    const after = authored(await exportStudio(page));
    expect(after.assets).toEqual(before.assets.filter(({ id }) => id === replacementId));
    expect(after.cast.map(({ content }) => content)).toEqual([
      { kind: 'asset', assetId: replacementId },
      { kind: 'asset', assetId: replacementId },
    ]);
    expect(after.sprites).toEqual(before.sprites);

    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(authored(await exportStudio(page))).toEqual(exchanged);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    expect(authored(await exportStudio(page))).toEqual(after);
    await page.reload();
    await page.getByLabel('Workspace password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(heading).toBeVisible();
    expect(authored(await exportStudio(page))).toEqual(after);
  } finally {
    await request.dispose();
  }
});

test('reuses saved Cast originals after replacements and removals in the same batch', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const password = await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const [image, newImage] = await Promise.all([
      whiteboard(page, 'First sketch.png', '#385a78'),
      whiteboard(page, 'Second sketch.png', '#a04d67'),
    ]);
    const firstAudio = toneWav();
    const secondAudio = toneWav(220);
    const title = 'Transfer existing Cast originals';
    const graph = await rest<Graph>(
      '/import',
      'POST',
      { format: 'json', data: blankGraph(title) },
      201,
    );
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const edits = `${studio}/commands`;
    const [imageCast, otherImage, audioCast, otherAudio] = Array.from({ length: 4 }, () =>
      randomUUID(),
    );
    const spriteId = randomUUID();
    const saved = await rest<AuthoringResult>(edits, 'POST', {
      baseVersion: graph.diagram.version,
      actions: [
        {
          type: 'cast.image.import',
          castId: imageCast,
          name: image.name,
          data: image.buffer.toString('base64'),
        },
        {
          type: 'cast.image.import',
          castId: otherImage,
          name: newImage.name,
          data: newImage.buffer.toString('base64'),
        },
        {
          type: 'cast.media.import',
          castId: audioCast,
          name: firstAudio.name,
          mime: 'audio/wav',
          data: firstAudio.buffer.toString('base64'),
        },
        {
          type: 'cast.media.import',
          castId: otherAudio,
          name: 'Alternate tone',
          mime: 'audio/wav',
          data: secondAudio.buffer.toString('base64'),
        },
        { type: 'sprite.place', spriteId, castId: imageCast, position: { xPx: 20, yPx: 20 } },
      ],
    });
    const [imageId, secondImageId, audioId, secondAudioId] = saved.results.map(
      ({ assetId }) => assetId!,
    );
    await page.getByRole('button', { name: title, exact: true }).click();
    const before = authored(await exportStudio(page));
    const archiveImage = {
      id: randomUUID(),
      name: 'Archived sketch',
      content: { kind: 'asset', assetId: imageId },
    };
    const archiveAudio = {
      id: randomUUID(),
      name: 'Archived tone',
      content: { kind: 'media', assetId: audioId },
    };
    const batch = {
      baseVersion: saved.baseVersion,
      actions: [
        { type: 'cast.image.replace', castId: imageCast, data: newImage.buffer.toString('base64') },
        { type: 'cast.upsert', member: { ...archiveImage, id: otherImage } },
        {
          type: 'cast.media.replace',
          castId: audioCast,
          mime: 'audio/wav',
          data: secondAudio.buffer.toString('base64'),
        },
        { type: 'cast.upsert', member: { ...archiveAudio, id: otherAudio } },
        { type: 'cast.remove', castId: otherImage },
        { type: 'cast.remove', castId: otherAudio },
        { type: 'cast.upsert', member: archiveImage },
        { type: 'cast.upsert', member: archiveAudio },
      ],
    };
    const validation = {
      diagramId: graph.diagram.id,
      baseVersion: saved.baseVersion,
      actionCount: batch.actions.length,
    };
    expect(await mcp(`${edits}/validate`, 'POST', batch)).toEqual(validation);
    expect(await rest(`${edits}/validate`, 'POST', batch)).toEqual(validation);
    const unknownOriginal = {
      ...archiveImage,
      content: { ...archiveImage.content, assetId: randomUUID() },
    };
    const invalid = {
      ...batch,
      actions: [...batch.actions, { type: 'cast.upsert', member: unknownOriginal }],
    };
    const rejected = await rest(`${edits}/validate`, 'POST', invalid, 422);
    expect(await mcp(edits, 'POST', invalid, 422)).toEqual(rejected);
    expect(authored(await exportStudio(page))).toEqual(before);
    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const committed = await mcp<AuthoringResult>(edits, 'POST', batch, 200, operationId);
    expect(committed.baseVersion).toBe(saved.baseVersion + 1);
    expect(await rest(edits, 'POST', batch, 200, operationId)).toEqual(committed);

    const after = {
      ...before,
      cast: [
        { ...before.cast[0], content: { kind: 'asset', assetId: secondImageId } },
        { ...before.cast[2], content: { kind: 'media', assetId: secondAudioId } },
        archiveImage,
        archiveAudio,
      ],
    };
    expect(authored(await exportStudio(page))).toEqual(after);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(authored(await exportStudio(page))).toEqual(before);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    expect(authored(await exportStudio(page))).toEqual(after);
    await page.reload();
    await page.getByLabel('Workspace password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
    expect(authored(await exportStudio(page))).toEqual(after);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP remove Studio spans, channels and sprites as undoable edits', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const title = 'Studio removal bridge';
    const graph = blankGraph(title);
    const linkedNode = newNode(graph.diagram.id, { title: 'Linked Chart object' });
    graph.nodes = [linkedNode];
    const initial = await rest<Graph>('/import', 'POST', { format: 'json', data: graph }, 201);
    const graphPath = `/diagrams/${initial.diagram.id}`;
    const studio = `${graphPath}/studio`;
    const edits = `${studio}/commands`;
    const validate = `${edits}/validate`;
    const sceneId = randomUUID();
    const mainChannel = randomUUID();
    const extraChannel = randomUUID();
    const castId = randomUUID();
    const primary = randomUUID();
    const sibling = randomUUID();
    const firstSpan = randomUUID();
    const laterSpan = randomUUID();
    const siblingSpan = randomUUID();
    const image = await whiteboard(page, 'Shared sketch.png', '#214c6d');
    const definition = {
      id: randomUUID(),
      name: 'Shared appearance',
      version: 4,
      source: 'on spriteEntered\n  set opacity of sprite to 80\nend',
    };
    await mcp<AuthoringResult>(edits, 'POST', {
      baseVersion: initial.diagram.version,
      actions: [
        { type: 'scene.upsert', scene: { id: sceneId, name: 'Sequence', frameCount: 90 } },
        { type: 'channel.upsert', channel: { id: mainChannel, sceneId, name: 'Main row' } },
        { type: 'channel.upsert', channel: { id: extraChannel, sceneId, name: 'Extra row' } },
        {
          type: 'cast.image.import',
          castId,
          name: 'Shared sketch',
          data: image.buffer.toString('base64'),
        },
        {
          type: 'sprite.place',
          spriteId: primary,
          castId,
          name: 'Primary sketch',
          nodeId: linkedNode.id,
          position: { xPx: 20, yPx: 20, widthPx: 72, heightPx: 48 },
        },
        {
          type: 'sprite.place',
          spriteId: sibling,
          castId,
          name: 'Sibling sketch',
          position: { xPx: 120, yPx: 20, widthPx: 72, heightPx: 48 },
        },
        { type: 'physics.enable', spriteId: primary },
        ...[
          { id: firstSpan, channelId: mainChannel, spriteId: primary, firstFrame: 0, endFrame: 15 },
          {
            id: laterSpan,
            channelId: extraChannel,
            spriteId: primary,
            firstFrame: 20,
            endFrame: 35,
          },
          {
            id: siblingSpan,
            channelId: mainChannel,
            spriteId: sibling,
            firstFrame: 40,
            endFrame: 55,
          },
        ].flatMap((span) => [
          { type: 'span.upsert', span },
          {
            type: 'keyframe.upsert',
            spanId: span.id,
            property: 'opacity',
            keyframe: { id: randomUUID(), frame: 0, value: 0.6 },
          },
        ]),
        { type: 'behavior.definition.upsert', scope: 'sprite', definition },
        ...[primary, sibling].map((spriteId) => ({
          type: 'behavior.binding.upsert',
          target: { spriteId },
          binding: { id: randomUUID(), definitionId: definition.id, enabled: true, parameters: {} },
        })),
      ],
    });
    await page.getByRole('button', { name: title, exact: true }).click();
    await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
    const score = page.getByRole('region', { name: 'Score', exact: true });
    const spanCell = (id: string) => score.locator(`[data-span-id="${id}"]`);
    const primaryOnStage = page.locator(`.studio-stage [data-sprite-id="${primary}"]`);
    await expect(spanCell(laterSpan)).toBeVisible();
    await expect(primaryOnStage).toBeVisible();
    const loadedGraph = await rest<Graph>(graphPath);
    const baseline = await rest<StudioDocument>(studio);
    const project = baseline.project!;
    expect(project.assets).toHaveLength(1);
    expect(project.bodies).toHaveLength(1);
    expect(project.tracks).toHaveLength(3);
    expect(project.behaviorInstances).toHaveLength(2);

    const withoutSpans = (...excluded: string[]) => ({
      ...project,
      spans: project.spans.filter(({ id }) => !excluded.includes(id)),
      tracks: project.tracks!.filter(({ spanId }) => !excluded.includes(spanId)),
    });
    const spanRemoved = withoutSpans(laterSpan);
    const channelRemoved = {
      ...spanRemoved,
      channels: project.channels.filter(({ id }) => id !== extraChannel),
    };
    const spriteRemoved = {
      ...withoutSpans(firstSpan, laterSpan),
      sprites: project.sprites.filter(({ id }) => id !== primary),
      behaviorInstances: project.behaviorInstances!.filter(({ spriteId }) => spriteId !== primary),
    };
    const readStudio = () => rest<StudioDocument>(studio);
    const undo = async () => {
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect.poll(async () => (await readStudio()).project).toEqual(project);
      await expect(spanCell(laterSpan)).toBeVisible();
      await expect(primaryOnStage).toBeVisible();
    };
    const invalid = {
      baseVersion: baseline.baseVersion,
      actions: [
        { type: 'span.remove', spanId: laterSpan },
        { type: 'channel.remove', channelId: 'not-a-uuid' },
      ],
    };
    await mcp(edits, 'POST', invalid, 422);
    expect(await readStudio()).toEqual(baseline);

    for (const { action, resultId, expected, commit, retry } of [
      {
        action: { type: 'span.remove', spanId: laterSpan },
        resultId: laterSpan,
        expected: spanRemoved,
        commit: rest,
        retry: mcp,
      },
      {
        action: { type: 'channel.remove', channelId: extraChannel },
        resultId: extraChannel,
        expected: channelRemoved,
        commit: mcp,
        retry: rest,
      },
      {
        action: { type: 'sprite.remove', spriteId: primary },
        resultId: primary,
        expected: spriteRemoved,
        commit: mcp,
        retry: rest,
      },
    ]) {
      await test.step(action.type, async () => {
        const before = await readStudio();
        const batch = { baseVersion: before.baseVersion, actions: [action] };
        expect(await retry(validate, 'POST', batch)).toEqual({
          diagramId: initial.diagram.id,
          baseVersion: before.baseVersion,
          actionCount: 1,
        });
        expect(await readStudio()).toEqual(before);
        const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
        const written = await commit<AuthoringResult>(edits, 'POST', batch, 200, operationId);
        expect(written).toMatchObject({
          baseVersion: before.baseVersion + 1,
          results: [{ type: action.type, id: resultId }],
        });
        expect(await retry(edits, 'POST', batch, 200, operationId)).toEqual(written);
        await expect(spanCell(laterSpan)).toHaveCount(0);
        if (action.type === 'sprite.remove') await expect(primaryOnStage).toHaveCount(0);
        expect(await readStudio()).toEqual({
          ...before,
          baseVersion: written.baseVersion,
          project: expected,
        });
        expect((await rest<Graph>(graphPath)).nodes).toEqual(loadedGraph.nodes);

        expect(await retry(edits, 'POST', { ...batch, baseVersion: written.baseVersion })).toEqual(
          written,
        );
        expect((await readStudio()).baseVersion).toBe(written.baseVersion);
        await undo();
      });
    }

    await spanCell(laterSpan).getByRole('button').click();
    await page.getByRole('button', { name: 'Remove span', exact: true }).click();
    const confirmation = page.getByRole('dialog', { name: 'Remove span', exact: true });
    await expect(spanCell(laterSpan)).toBeVisible();
    await confirmation.getByRole('button', { name: 'Confirm span removal', exact: true }).click();
    await expect(spanCell(laterSpan)).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Score editing', exact: true })).toBeFocused();
    await expect.poll(async () => (await readStudio()).project).toEqual(spanRemoved);
    await undo();

    await test.step('review a surviving Score reference and retarget it in the removal batch', async () => {
      const filter = {
        id: randomUUID(),
        version: 4,
        name: 'Later placement filter',
        source: `parameter destination as text = "${laterSpan}"
on spriteEntered
  if event.spanId == destination then
    signal score "later placement"
  end if
end`,
      };
      const target = { spriteId: primary };
      const binding = {
        id: randomUUID(),
        definitionId: filter.id,
        enabled: false,
        parameters: {},
      };
      await mcp(edits, 'POST', {
        baseVersion: (await readStudio()).baseVersion,
        actions: [
          { type: 'behavior.definition.upsert', scope: 'sprite', definition: filter },
          { type: 'behavior.binding.upsert', target, binding },
        ],
      });
      const referenced = await readStudio();
      const removeSpan = { type: 'span.remove', spanId: laterSpan };
      for (const [action, code, path] of [
        [removeSpan, 'STUDIO_SPAN_IN_USE', 'spans.1'],
        [
          { type: 'channel.remove', channelId: extraChannel },
          'STUDIO_CHANNEL_IN_USE',
          'channels.1',
        ],
        [{ type: 'scene.remove', sceneId }, 'STUDIO_SCENE_IN_USE', 'scenes.0'],
      ] as const) {
        const batch = { baseVersion: referenced.baseVersion, actions: [action] };
        const blocked = await mcp(validate, 'POST', batch, 422);
        expect(blocked).toMatchObject({
          code,
          error: expect.stringContaining(filter.name),
          issues: [{ path: `diagram.settings.studio.${path}` }],
        });
        expect(await rest(edits, 'POST', batch, 422)).toEqual(blocked);
      }

      const scorePanel = page.getByRole('region', { name: 'Score panel', exact: true });
      await scorePanel.getByLabel('Scene settings', { exact: true }).click();
      await scorePanel.getByRole('button', { name: 'Remove scene', exact: true }).click();
      const sceneConfirmation = scorePanel.getByRole('group', {
        name: 'Remove Sequence',
        exact: true,
      });
      await expect(sceneConfirmation.getByRole('alert')).toContainText(filter.name);
      await expect(
        sceneConfirmation.getByRole('button', { name: 'Confirm scene removal', exact: true }),
      ).toBeDisabled();
      await sceneConfirmation.getByRole('button', { name: 'Cancel', exact: true }).click();

      await spanCell(laterSpan).getByRole('button').press('Delete');
      await expect(confirmation.getByRole('alert')).toContainText(filter.name);
      await expect(
        confirmation.getByRole('button', { name: 'Confirm span removal', exact: true }),
      ).toBeDisabled();
      expect(await readStudio()).toEqual(referenced);
      await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();

      const retargeted = { ...binding, parameters: { destination: firstSpan } };
      const batch = {
        baseVersion: referenced.baseVersion,
        actions: [{ type: 'behavior.binding.upsert', target, binding: retargeted }, removeSpan],
      };
      expect(await mcp(validate, 'POST', batch)).toMatchObject({ actionCount: 2 });
      expect(await readStudio()).toEqual(referenced);
      await rest(edits, 'POST', batch);
      await expect(spanCell(laterSpan)).toHaveCount(0);
      const after = await readStudio();
      expect(after.project?.behaviorInstances).toContainEqual({ ...retargeted, spriteId: primary });
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect.poll(async () => (await readStudio()).project).toEqual(referenced.project);
      await expect(spanCell(laterSpan)).toBeVisible();
    });

    await test.step('review a surviving sender filter before removing its sprite', async () => {
      const filter = {
        id: randomUUID(),
        version: 4,
        name: 'Accept primary sender',
        source: `parameter sender as text = "${primary}"
on spriteMessage
  if event.senderSpriteId == sender then
    signal score "primary ready"
  end if
end`,
      };
      const target = { spriteId: sibling };
      const binding = {
        id: randomUUID(),
        definitionId: filter.id,
        enabled: false,
        parameters: {},
      };
      await rest(edits, 'POST', {
        baseVersion: (await readStudio()).baseVersion,
        actions: [
          { type: 'behavior.definition.upsert', scope: 'sprite', definition: filter },
          { type: 'behavior.binding.upsert', target, binding },
        ],
      });
      const referenced = await readStudio();
      const remove = { type: 'sprite.remove', spriteId: primary };
      const batch = { baseVersion: referenced.baseVersion, actions: [remove] };
      const blocked = await rest(validate, 'POST', batch, 422);
      expect(blocked).toMatchObject({
        code: 'STUDIO_SPRITE_IN_USE',
        error: expect.stringContaining(
          'Behavior “Accept primary sender” on sprite “Sibling sketch”',
        ),
        issues: [{ path: 'diagram.settings.studio.sprites.0' }],
      });
      expect(await mcp(edits, 'POST', batch, 422)).toEqual(blocked);

      await primaryOnStage.locator('.studio-stage-sprite-control').press('Delete');
      const dialog = page.getByRole('dialog', { name: 'Remove sprite', exact: true });
      await expect(dialog.getByRole('alert')).toContainText(filter.name);
      await expect(
        dialog.getByRole('button', { name: 'Confirm sprite removal', exact: true }),
      ).toBeDisabled();
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      expect(await readStudio()).toEqual(referenced);

      const retargeted = { ...binding, parameters: { sender: sibling } };
      await mcp(edits, 'POST', {
        baseVersion: referenced.baseVersion,
        actions: [{ type: 'behavior.binding.upsert', target, binding: retargeted }, remove],
      });
      await expect(primaryOnStage).toHaveCount(0);
      const after = await readStudio();
      expect(after.project?.behaviorInstances).toContainEqual({ ...retargeted, spriteId: sibling });
      expect(after.project?.assets).toEqual(referenced.project?.assets);
      expect(after.project?.bodies).toEqual(referenced.project?.bodies);
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect.poll(async () => (await readStudio()).project).toEqual(referenced.project);
      await expect(primaryOnStage).toBeVisible();
    });

    await test.step('keep referenced Behavior senders in Studio, REST and MCP', async () => {
      const source = {
        id: randomUUID(),
        version: 4,
        name: 'Report sketch ready',
        source:
          'parameter recipient as text\non spriteEntered\n  send "ready" to sprite recipient\nend',
      };
      const sender = {
        id: randomUUID(),
        definitionId: source.id,
        enabled: false,
        parameters: { recipient: sibling },
      };
      const alternative = { ...source, id: randomUUID(), name: 'Report alternate ready' };
      const alternateSender = { ...sender, id: randomUUID(), definitionId: alternative.id };
      const receiver = {
        id: randomUUID(),
        version: 4,
        name: 'Accept the ready attachment',
        source: `parameter expected as text = "${sender.id}"
on spriteMessage
  if event.senderBindingId == expected then
    signal score "sketch ready"
  end if
end`,
      };
      const listening = {
        id: randomUUID(),
        definitionId: receiver.id,
        enabled: false,
        parameters: {},
      };
      const senderTarget = { spriteId: primary };
      const listeningTarget = { spriteId: sibling };
      await mcp(edits, 'POST', {
        baseVersion: (await readStudio()).baseVersion,
        actions: [
          { type: 'behavior.definition.upsert', scope: 'sprite', definition: source },
          { type: 'behavior.binding.upsert', target: senderTarget, binding: sender },
          { type: 'behavior.definition.upsert', scope: 'sprite', definition: alternative },
          { type: 'behavior.binding.upsert', target: senderTarget, binding: alternateSender },
          { type: 'behavior.definition.upsert', scope: 'sprite', definition: receiver },
          { type: 'behavior.binding.upsert', target: listeningTarget, binding: listening },
        ],
      });
      const referenced = await readStudio();
      const referencedGraph = await rest<Graph>(graphPath);
      const definitionIndex = referencedGraph.diagram.settings.behaviors!.definitions.findIndex(
        ({ id }) => id === source.id,
      );
      const senderIndex = referenced.project!.behaviorInstances!.findIndex(
        ({ id }) => id === sender.id,
      );
      const removeDefinition = { type: 'behavior.definition.remove', definitionId: source.id };
      for (const [action, code, path] of [
        [
          { type: 'behavior.binding.remove', target: senderTarget, bindingId: sender.id },
          'STUDIO_BEHAVIOR_BINDING_IN_USE',
          `diagram.settings.studio.behaviorInstances.${senderIndex}`,
        ],
        [
          removeDefinition,
          'STUDIO_BEHAVIOR_DEFINITION_IN_USE',
          `diagram.settings.behaviors.definitions.${definitionIndex}`,
        ],
      ] as const) {
        const batch = { baseVersion: referenced.baseVersion, actions: [action] };
        const blocked = await rest(validate, 'POST', batch, 422);
        expect(blocked).toMatchObject({
          code,
          error: expect.stringContaining(receiver.name),
          issues: [{ path }],
        });
        expect(await mcp(edits, 'POST', batch, 422)).toEqual(blocked);
      }

      const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
      const deleteSource = cast.getByRole('button', {
        name: `Delete Behavior definition · ${source.name}`,
        exact: true,
      });
      if (!(await deleteSource.isVisible()))
        await cast.locator('.studio-cast-behaviors > summary').click();
      await deleteSource.press('Enter');
      const confirmation = page.getByRole('dialog', {
        name: 'Delete Behavior definition',
        exact: true,
      });
      await expect(confirmation.getByRole('alert')).toContainText(receiver.name);
      await expect(
        confirmation.getByRole('button', { name: 'Delete definition', exact: true }),
      ).toBeDisabled();
      await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();

      await cast.getByRole('button', { name: 'Open Behavior library', exact: true }).click();
      const library = page.getByRole('dialog', { name: 'Behavior library menu', exact: true });
      await library.getByRole('button', { name: `Edit ${source.name}`, exact: true }).click();
      await library.getByRole('button', { name: 'Delete definition', exact: true }).click();
      await expect(library.getByRole('alert')).toContainText(receiver.name);
      await expect(
        library.getByRole('button', { name: 'Confirm deletion', exact: true }),
      ).toBeDisabled();
      await page.keyboard.press('Escape');

      await page
        .getByRole('combobox', { name: 'Stage sprite', exact: true })
        .selectOption({ label: 'Primary sketch' });
      const editor = page.getByRole('region', {
        name: 'Sprite Behaviors for Primary sketch',
        exact: true,
      });
      const attachment = editor.getByRole('group', { name: source.name, exact: true });
      await attachment.getByRole('button', { name: 'Remove Behavior', exact: true }).click();
      await expect(editor.getByRole('alert')).toContainText(receiver.name);
      await expect(attachment).toBeVisible();
      expect(await readStudio()).toEqual(referenced);
      expect(await rest<Graph>(graphPath)).toEqual(referencedGraph);

      const retargeted = { ...listening, parameters: { expected: alternateSender.id } };
      const batch = {
        baseVersion: referenced.baseVersion,
        actions: [
          { type: 'behavior.binding.upsert', target: listeningTarget, binding: retargeted },
          removeDefinition,
        ],
      };
      expect(await mcp(validate, 'POST', batch)).toMatchObject({ actionCount: 2 });
      await rest(edits, 'POST', batch);
      await expect(attachment).toHaveCount(0);
      const after = await readStudio();
      expect(after.project?.behaviorInstances).toContainEqual({ ...retargeted, spriteId: sibling });
      expect(after.project?.behaviorInstances).toContainEqual({
        ...alternateSender,
        spriteId: primary,
      });
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect.poll(async () => (await readStudio()).project).toEqual(referenced.project);
      await expect
        .poll(async () => (await rest<Graph>(graphPath)).diagram.settings.behaviors)
        .toEqual(referencedGraph.diagram.settings.behaviors);
    });
  } finally {
    await request.dispose();
  }
});

test('REST, MCP and Score apply occupied range changes as one undoable edit', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const title = 'Atomic Score ranges';
    const initial = await rest<Graph>(
      '/import',
      'POST',
      { format: 'json', data: blankGraph(title) },
      201,
    );
    const studio = `/diagrams/${initial.diagram.id}/studio`;
    const edits = `${studio}/commands`;
    const validate = `${edits}/validate`;
    const sceneId = randomUUID();
    const otherSceneId = randomUUID();
    const mainChannel = randomUUID();
    const otherChannel = randomUUID();
    const castId = randomUUID();
    const makeSpan = (firstFrame: number, endFrame: number) => ({
      id: randomUUID(),
      channelId: mainChannel,
      spriteId: randomUUID(),
      firstFrame,
      endFrame,
    });
    const first = makeSpan(0, 10);
    const second = makeSpan(10, 20);
    const unselected = makeSpan(26, 36);
    const frameCount = 60;
    await mcp<AuthoringResult>(edits, 'POST', {
      baseVersion: initial.diagram.version,
      actions: [
        { type: 'scene.upsert', scene: { id: sceneId, name: 'Main scene', frameCount } },
        { type: 'scene.upsert', scene: { id: otherSceneId, name: 'Other scene', frameCount } },
        { type: 'channel.upsert', channel: { id: mainChannel, sceneId, name: 'Main row' } },
        {
          type: 'channel.upsert',
          channel: { id: otherChannel, sceneId: otherSceneId, name: 'Other row' },
        },
        {
          type: 'cast.upsert',
          member: {
            id: castId,
            name: 'Shared shape',
            content: { kind: 'shape', shape: 'rectangle' },
          },
        },
        ...[first, second, unselected].flatMap((span, index) => [
          {
            type: 'sprite.place',
            spriteId: span.spriteId,
            castId,
            name: `Score item ${index + 1}`,
            position: { xPx: 20 + 90 * index, yPx: 20, widthPx: 80, heightPx: 60 },
          },
          { type: 'span.upsert', span },
          {
            type: 'keyframe.upsert',
            spanId: span.id,
            property: 'opacity',
            keyframe: { id: randomUUID(), frame: 7, value: 0.6 },
          },
        ]),
      ],
    });
    await page.getByRole('button', { name: title, exact: true }).click();
    await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
    const score = page.getByRole('region', { name: 'Score', exact: true });
    const spanButton = (id: string) => score.locator(`[data-span-id="${id}"]`).getByRole('button');
    const firstButton = spanButton(first.id);
    const secondButton = spanButton(second.id);
    const readStudio = () => rest<StudioDocument>(studio);
    await expect(firstButton).toHaveAccessibleName('Score item 1, Main row, frames 0 through 9');
    const before = await readStudio();
    const original = before.project!;
    expect(before.capabilities.authoringActions).toContain('span.ranges.update');
    expect(original.tracks).toHaveLength(3);

    const at = (
      span: typeof first,
      firstFrame: number,
      endFrame: number,
      channelId = mainChannel,
    ) => ({
      spanId: span.id,
      channelId,
      firstFrame,
      endFrame,
    });
    const firstNew = at(first, 10, 20);
    const secondNew = at(second, 0, 10);
    const ranges = (updates: ReturnType<typeof at>[], targetScene = sceneId) => ({
      type: 'span.ranges.update',
      sceneId: targetScene,
      edits: updates,
    });
    const batch = (action: object, baseVersion = before.baseVersion) => ({
      baseVersion,
      actions: [action],
    });
    await mcp(
      validate,
      'POST',
      batch({ type: 'span.upsert', span: { ...first, firstFrame: 10, endFrame: 20 } }),
      422,
    );
    for (const invalid of [
      ranges([]),
      ranges(Array.from({ length: 257 }, () => firstNew)),
      ranges([firstNew, firstNew]),
      ranges([at(first, 0, 10, otherChannel)]),
      ranges([at(first, 0, 10, otherChannel)], otherSceneId),
      ranges([at(first, 2, 12), at(second, 7, 17)]),
      ranges([at(first, 26, 36)]),
      ranges([at(first, 0, 7)]),
      ranges([at(first, 0, 9.5)]),
    ]) {
      const error = await rest(validate, 'POST', batch(invalid), 422);
      expect(await mcp(edits, 'POST', batch(invalid), 422)).toEqual(error);
    }
    expect(await mcp(validate, 'POST', batch(ranges([firstNew, firstNew])), 422)).toMatchObject({
      code: 'STUDIO_INVALID_INPUT',
      issues: [{ path: 'actions.0.edits.1.spanId' }],
    });
    expect(await readStudio()).toEqual(before);

    const swap = ranges([firstNew, secondNew]);
    const swappedSpans = [
      { ...first, firstFrame: 10, endFrame: 20 },
      { ...second, firstFrame: 0, endFrame: 10 },
      unselected,
    ];
    expect(await mcp(validate, 'POST', batch(swap))).toEqual({
      diagramId: initial.diagram.id,
      baseVersion: before.baseVersion,
      actionCount: 1,
    });
    expect(await readStudio()).toEqual(before);
    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const committed = await mcp<AuthoringResult>(edits, 'POST', batch(swap), 200, operationId);
    expect(committed).toMatchObject({
      baseVersion: before.baseVersion + 1,
      results: [{ type: 'span.ranges.update', id: sceneId }],
    });
    expect(await rest(edits, 'POST', batch(swap), 200, operationId)).toEqual(committed);
    await expect(firstButton).toHaveAccessibleName('Score item 1, Main row, frames 10 through 19');
    await expect(secondButton).toHaveAccessibleName('Score item 2, Main row, frames 0 through 9');
    const swapped = await readStudio();
    expect(swapped.project).toEqual({ ...original, spans: swappedSpans });
    expect(await rest(edits, 'POST', batch(swap, committed.baseVersion))).toEqual(committed);
    expect(await readStudio()).toEqual(swapped);

    const undo = async () => {
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect.poll(async () => (await readStudio()).project).toEqual(original);
      await expect(firstButton).toHaveAccessibleName('Score item 1, Main row, frames 0 through 9');
    };
    await undo();

    await test.step('drag both selected spans together and Undo once', async () => {
      const selectMultiple = score.getByRole('button', {
        name: 'Select multiple spans',
        exact: true,
      });
      await selectMultiple.click();
      await firstButton.click();
      await secondButton.click();
      await expect(firstButton).toHaveAttribute('aria-pressed', 'true');
      await expect(secondButton).toHaveAttribute('aria-pressed', 'true');
      await selectMultiple.click();
      await firstButton.scrollIntoViewIfNeeded();
      const ruler = (await score.getByRole('slider', { name: 'Score playhead' }).boundingBox())!;
      const span = (await firstButton.boundingBox())!;
      const x = span.x + span.width / 2;
      const y = span.y + span.height / 2;
      const beforeDrag = (await readStudio()).baseVersion;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + (3 * ruler.width) / frameCount, y, { steps: 6 });
      await page.mouse.up();
      await expect(firstButton).toHaveAccessibleName('Score item 1, Main row, frames 3 through 12');
      await expect(secondButton).toHaveAccessibleName(
        'Score item 2, Main row, frames 13 through 22',
      );
      await expect.poll(readStudio).toMatchObject({
        baseVersion: beforeDrag + 1,
        project: {
          ...original,
          spans: [
            { ...first, firstFrame: 3, endFrame: 13 },
            { ...second, firstFrame: 13, endFrame: 23 },
            unselected,
          ],
        },
      });
      await undo();
    });

    await test.step('trim both selected end edges and keep their original keys', async () => {
      await firstButton.click();
      await secondButton.click({ modifiers: ['Shift'] });
      const group = score.getByRole('group', { name: 'Selected Score spans', exact: true });
      await expect(group.getByRole('status')).toHaveText('2 spans selected');
      await group.getByRole('combobox', { name: 'Trim edge', exact: true }).selectOption('end');
      await group.getByRole('spinbutton', { name: 'Trim by frames', exact: true }).fill('-2');
      const beforeTrim = (await readStudio()).baseVersion;
      await group.getByRole('button', { name: 'Apply trim', exact: true }).click();
      await expect(firstButton).toHaveAccessibleName('Score item 1, Main row, frames 0 through 7');
      await expect(secondButton).toHaveAccessibleName(
        'Score item 2, Main row, frames 10 through 17',
      );
      await expect.poll(readStudio).toMatchObject({
        baseVersion: beforeTrim + 1,
        project: {
          ...original,
          spans: [{ ...first, endFrame: 8 }, { ...second, endFrame: 18 }, unselected],
        },
      });
      await undo();
    });
  } finally {
    await request.dispose();
  }
});

test('Score, REST and MCP scale animation and preserve keyframes through Undo and reload', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  const password = await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const title = 'Timed rotation';
    const { diagram } = await rest<Graph>(
      '/import',
      'POST',
      { format: 'json', data: blankGraph(title) },
      201,
    );
    const graphPath = `/diagrams/${diagram.id}`;
    const studio = `${graphPath}/studio`;
    const commands = `${studio}/commands`;
    const validate = `${commands}/validate`;
    const sceneId = randomUUID();
    const channelId = randomUUID();
    const castId = randomUUID();
    const first = {
      id: randomUUID(),
      spriteId: randomUUID(),
      channelId,
      firstFrame: 2,
      endFrame: 7,
    };
    const second = {
      id: randomUUID(),
      spriteId: randomUUID(),
      channelId,
      firstFrame: 14,
      endFrame: 19,
    };
    const key = (
      spanId: string,
      property: string,
      frame: number,
      value: number,
      easing?: string,
    ) => ({
      type: 'keyframe.upsert',
      spanId,
      property,
      keyframe: { id: randomUUID(), frame, value, ...(easing ? { easing } : {}) },
    });
    const middleAngle = Math.PI / 2;
    const endAngle = (Math.PI * 3) / 4;
    await mcp(commands, 'POST', {
      baseVersion: diagram.version,
      actions: [
        { type: 'scene.upsert', scene: { id: sceneId, name: 'Rotation', frameCount: 34 } },
        { type: 'channel.upsert', channel: { id: channelId, sceneId, name: 'Artwork' } },
        {
          type: 'cast.upsert',
          member: {
            id: castId,
            name: 'Reusable artwork',
            content: { kind: 'shape', shape: 'rectangle', style: { fill: '#266494' } },
          },
        },
        ...[first, second].flatMap((span, index) => [
          {
            type: 'sprite.place',
            spriteId: span.spriteId,
            castId,
            name: index === 0 ? 'Rotation card' : 'Second card',
            position: { xPx: 20 + 100 * index, yPx: 20, widthPx: 80, heightPx: 60 },
          },
          { type: 'span.upsert', span },
        ]),
        key(first.id, 'rotation', 0, 0, 'ease-in'),
        key(first.id, 'rotation', 2, middleAngle, 'ease-out'),
        key(first.id, 'rotation', 4, endAngle),
        key(first.id, 'opacity', 1, 0.25, 'ease-in-out'),
        key(first.id, 'opacity', 3, 0.85),
        key(second.id, 'opacity', 0, 0.4, 'ease-in'),
        key(second.id, 'opacity', 4, 0.8),
      ],
    });
    await page.getByRole('button', { name: title, exact: true }).click();
    await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
    const readStudio = () => rest<StudioDocument>(studio);
    const initial = await readStudio();
    expect(initial.capabilities.authoringActions).toContain('span.ranges.scale');
    const original = initial.project!;
    expect(original.tracks).toHaveLength(3);

    const score = page.getByRole('region', { name: 'Score', exact: true });
    const spanButton = (id: string) => score.locator(`[data-span-id="${id}"]`).getByRole('button');
    const firstButton = spanButton(first.id);
    const secondButton = spanButton(second.id);
    const spanForm = score.getByRole('form', { name: 'Selected Score span', exact: true });
    const scale = spanForm.getByRole('button', { name: 'Scale animation', exact: true });
    const undo = async () => {
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect.poll(async () => (await readStudio()).project).toEqual(original);
      await expect(firstButton).toHaveAccessibleName('Rotation card, Artwork, frames 2 through 6');
    };
    const draftRange = async (firstFrame: number, endFrame: number) => {
      await firstButton.press('Enter');
      await spanForm.getByLabel('First frame', { exact: true }).fill(String(firstFrame));
      await spanForm.getByLabel('End frame (exclusive)', { exact: true }).fill(String(endFrame));
    };
    const draftFirst = { ...first, firstFrame: 4, endFrame: 12 };
    const firstTracksScaled = original.tracks!.map((track) => ({
      ...track,
      keyframes: track.keyframes.map((keyframe, index) => ({
        ...keyframe,
        frame:
          track.spanId !== first.id
            ? keyframe.frame
            : (track.property === 'rotation' ? [0, 4, 7] : [2, 5])[index],
      })),
    }));
    const scaled = { ...original, spans: [draftFirst, second], tracks: firstTracksScaled };
    const controls = page.getByRole('region', { name: 'Score controls', exact: true });
    const sprite = page.locator(`.studio-stage [data-sprite-id="${first.spriteId}"]`);
    const expectAngle = async (frame: number, angle: number) => {
      await controls.getByLabel('Preview frame', { exact: true }).fill(String(frame));
      await controls.getByRole('button', { name: 'Preview', exact: true }).click();
      await expect(
        controls.getByText(`Previewing Rotation, frame ${frame}`, { exact: true }),
      ).toBeVisible();
      await expect
        .poll(() =>
          sprite.evaluate((element) => {
            const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform);
            return Math.atan2(matrix.b, matrix.a);
          }),
        )
        .toBeCloseTo(angle, 5);
    };
    const leavePreview = () =>
      controls.getByRole('button', { name: 'Return to live Score', exact: true }).click();

    await test.step('ordinary Range keeps key offsets when expanding the span', async () => {
      await draftRange(draftFirst.firstFrame, draftFirst.endFrame);
      await expect(scale).toBeEnabled();
      await spanForm.getByRole('button', { name: 'Apply range', exact: true }).click();
      await expect.poll(readStudio).toMatchObject({
        baseVersion: initial.baseVersion + 1,
        project: { ...original, spans: [draftFirst, second] },
      });
      await expectAngle(8, endAngle);
      await leavePreview();
      await undo();
    });

    await test.step('Scale retimes all tracks and keeps each eased endpoint', async () => {
      const before = await readStudio();
      await draftRange(draftFirst.firstFrame, draftFirst.endFrame);
      await scale.click();
      await expect
        .poll(readStudio)
        .toMatchObject({ baseVersion: before.baseVersion + 1, project: scaled });
      expect((await readStudio()).project).toEqual(scaled);
      await expectAngle(8, middleAngle);
      await expectAngle(11, endAngle);
      await leavePreview();
      await undo();
    });

    await test.step('Scale the selected group and Undo it as one change', async () => {
      await firstButton.click();
      await secondButton.click({ modifiers: ['Shift'] });
      const group = score.getByRole('group', { name: 'Selected Score spans', exact: true });
      await expect(group.getByRole('status')).toHaveText('2 spans selected');
      await group.getByRole('combobox', { name: 'Scale edge', exact: true }).selectOption('end');
      await group.getByRole('spinbutton', { name: 'Scale by frames', exact: true }).fill('3');
      const before = await readStudio();
      await group.getByRole('button', { name: 'Apply scale', exact: true }).click();
      await expect.poll(readStudio).toMatchObject({
        baseVersion: before.baseVersion + 1,
        project: {
          ...original,
          spans: [
            { ...first, endFrame: 10 },
            { ...second, endFrame: 22 },
          ],
          tracks: firstTracksScaled.map((track) =>
            track.spanId === second.id
              ? {
                  ...track,
                  keyframes: track.keyframes.map((keyframe, index) => ({
                    ...keyframe,
                    frame: 7 * index,
                  })),
                }
              : track,
          ),
        },
      });
      await undo();
    });

    await test.step('REST and MCP reject collapse, then store the same scaling result as Score', async () => {
      const before = await readStudio();
      const untouched = await rest<Graph>(graphPath);
      const batch = (firstFrame: number, endFrame: number, baseVersion = before.baseVersion) => ({
        baseVersion,
        actions: [
          {
            type: 'span.ranges.scale',
            sceneId,
            edits: [{ spanId: first.id, channelId, firstFrame, endFrame }],
          },
        ],
      });
      const collapse = batch(2, 4);
      const collision = await rest(validate, 'POST', collapse, 422);
      expect(collision).toMatchObject({ code: 'STUDIO_KEYFRAME_COLLISION' });
      expect(await mcp(commands, 'POST', collapse, 422)).toEqual(collision);
      expect(await rest<Graph>(graphPath)).toEqual(untouched);

      const change = batch(draftFirst.firstFrame, draftFirst.endFrame);
      expect(await mcp(validate, 'POST', change)).toEqual({
        diagramId: diagram.id,
        baseVersion: before.baseVersion,
        actionCount: 1,
      });
      expect(await readStudio()).toEqual(before);
      const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
      const applied = await mcp<AuthoringResult>(commands, 'POST', change, 200, operationId);
      expect(applied).toMatchObject({
        baseVersion: before.baseVersion + 1,
        results: [{ type: 'span.ranges.scale', id: sceneId }],
      });
      expect(await rest(commands, 'POST', change, 200, operationId)).toEqual(applied);
      expect(
        await rest(
          commands,
          'POST',
          batch(draftFirst.firstFrame, draftFirst.endFrame, applied.baseVersion),
        ),
      ).toEqual(applied);
      expect((await readStudio()).project).toEqual(scaled);
    });

    await page.reload();
    await page.getByLabel('Workspace password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(firstButton).toHaveAccessibleName('Rotation card, Artwork, frames 4 through 11');
    expect(authored(await exportStudio(page))).toEqual(scaled);
  } finally {
    await request.dispose();
  }
});

test('Score channel edits share validation and saved results with REST and MCP', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = new URL('../fixtures/studio/project.json', import.meta.url);
  const envelope = JSON.parse(await readFile(fixture, 'utf8')) as StudioEnvelope;
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fileURLToPath(fixture));
  await expect(
    page.getByRole('heading', { name: envelope.graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${envelope.graph.diagram.id}/studio`;
    const commands = `${studio}/commands`;
    const original = await rest<StudioDocument>(studio);
    const [channel] = original.project!.channels;
    const rename = (name: string, version: number) => ({
      baseVersion: version,
      actions: [{ type: 'channel.upsert', channel: { ...channel, name } }],
    });
    const targetName = 'Intake animation';
    const renamed = {
      ...original.project,
      channels: original.project!.channels.map((item) =>
        item.id === channel.id ? { ...item, name: targetName } : item,
      ),
    };

    const score = page.getByRole('region', { name: 'Score panel', exact: true });
    await score
      .getByRole('button', { name: `Select channel ${channel.name}`, exact: true })
      .press('Enter');
    await score.getByRole('button', { name: 'Edit Score', exact: true }).press('Enter');
    await page.getByRole('menuitem', { name: 'Rename Channel', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Rename Score channel', exact: true });
    const input = dialog.getByLabel('Channel name', { exact: true });
    await expect(input).toBeFocused();
    const save = dialog.getByRole('button', { name: 'Save name', exact: true });
    await input.fill('   ');
    await save.click();
    await expect(dialog.getByRole('alert')).toContainText('Enter a name.');
    expect(await mcp(commands, 'POST', rename('   ', original.baseVersion), 422)).toEqual(
      await rest(`${commands}/validate`, 'POST', rename('   ', original.baseVersion), 422),
    );
    expect(await rest<StudioDocument>(studio)).toEqual(original);
    await input.fill(targetName);
    await save.click();
    await expect(dialog).toBeHidden();
    await expect(
      score.getByRole('button', { name: `Select channel ${targetName}`, exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await rest<StudioDocument>(studio)).project).toEqual(renamed);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect
      .poll(async () => (await rest<StudioDocument>(studio)).project)
      .toEqual(original.project);

    const before = await rest<StudioDocument>(studio);
    const change = rename(targetName, before.baseVersion);
    expect(await rest(`${commands}/validate`, 'POST', change)).toMatchObject({
      baseVersion: before.baseVersion,
      actionCount: 1,
    });
    expect(await rest<StudioDocument>(studio)).toEqual(before);
    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const result = await mcp<AuthoringResult>(commands, 'POST', change, 200, operationId);
    expect(result).toMatchObject({
      baseVersion: before.baseVersion + 1,
      results: [{ type: 'channel.upsert', id: channel.id }],
    });
    expect(await rest(commands, 'POST', change, 200, operationId)).toEqual(result);
    expect((await rest<StudioDocument>(studio)).project).toEqual(renamed);
    await expect(
      score.getByRole('button', { name: `Select channel ${targetName}`, exact: true }),
    ).toBeVisible();

    await score.getByRole('button', { name: 'Add channel', exact: true }).press('Enter');
    const newChannel = score.getByRole('button', { name: 'Select channel Channel 2', exact: true });
    await expect(newChannel).toBeVisible();
    const added = await rest<StudioDocument>(studio);
    const extra = added.project!.channels.find(({ id }) => id !== channel.id)!;
    expect(added.project).toEqual({ ...renamed, channels: [...renamed.channels, extra] });
    await newChannel.press('Enter');
    await score.getByRole('button', { name: 'Edit Score', exact: true }).press('Enter');
    await page.getByRole('menuitem', { name: 'Move Channel Up', exact: true }).press('Enter');
    await expect(score.getByRole('button', { name: /^Select channel / })).toHaveText([
      extra.name,
      targetName,
    ]);
    expect((await mcp<StudioDocument>(studio)).project!.channels).toEqual([
      extra,
      renamed.channels[0],
    ]);
    await score.getByRole('button', { name: 'Remove channel', exact: true }).press('Enter');
    const removal = page.getByRole('dialog', { name: 'Remove channel', exact: true });
    await removal
      .getByRole('button', { name: 'Confirm channel removal', exact: true })
      .press('Enter');
    await expect(removal).toBeHidden();
    expect((await rest<StudioDocument>(studio)).project).toEqual(renamed);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP edit whole Score frames and selected lanes in one transaction', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = new URL('../fixtures/studio/project.json', import.meta.url);
  const envelope = JSON.parse(await readFile(fixture, 'utf8')) as StudioEnvelope;
  const project = authored(envelope);
  const sceneId = project.scenes[0].id;
  const targetChannelId = randomUUID();
  const markerId = randomUUID();
  const key = { id: randomUUID(), frame: 20, value: 0.4 };
  project.channels.push({ id: targetChannelId, sceneId, name: 'Detail' });
  project.markers = [{ id: markerId, sceneId, frame: 33, name: 'Detail' }];
  project.cues = [{ id: randomUUID(), sceneId, frame: 48, action: { kind: 'goto', markerId } }];
  project.tempoPoints = [{ id: randomUUID(), sceneId, frame: 33, rate: 2 }];
  project.tracks = [
    { id: randomUUID(), spanId: project.spans[0].id, property: 'opacity', keyframes: [key] },
  ];
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'score-frames.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: envelope.graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
    ignoreHTTPSErrors: bridge.protocol === 'https:',
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${envelope.graph.diagram.id}/studio`;
    const commands = `${studio}/commands`;
    const before = await rest<StudioDocument>(studio);
    const { baseVersion } = before;
    expect(await mcp(studio)).toEqual(before);
    const actions = before.capabilities.authoringActions;
    expect(actions).toEqual(
      expect.arrayContaining(['frames.insert', 'frames.delete', 'frames.copy']),
    );
    expect([...actions].sort()).toEqual((await documentedStudioActions(request)).sort());

    // Both operations must roll back when a surviving cue still targets a removed marker.
    const insert = { type: 'frames.insert', sceneId, frame: 9, count: 4 };
    const rejected = {
      baseVersion,
      actions: [
        insert,
        {
          type: 'frames.delete',
          sceneId,
          firstFrame: 37,
          endFrame: 38,
          effects: ['markers'],
          shift: false,
        },
      ],
    };
    const issue = await mcp(`${commands}/validate`, 'POST', rejected, 422);
    expect(issue).toMatchObject({
      code: 'STUDIO_INVALID_ACTION',
      issues: [{ path: 'actions.1' }],
    });
    expect(await rest(commands, 'POST', rejected, 422)).toEqual(issue);
    expect(await rest(studio)).toEqual(before);

    // The second edit closes two frames. The original boundary at 30 moves to 32.
    const batch = {
      baseVersion,
      actions: [
        insert,
        { type: 'frames.delete', sceneId, firstFrame: 1, endFrame: 3 },
        {
          type: 'frames.copy',
          sceneId,
          firstFrame: 31,
          endFrame: 36,
          channelIds: [project.channels[0].id],
          effects: ['tempo'],
          targetSceneId: sceneId,
          targetFrame: 40,
          targetChannelId,
          shift: false,
        },
        {
          type: 'frames.copy',
          sceneId,
          firstFrame: 35,
          endFrame: 51,
          targetSceneId: sceneId,
          targetFrame: 62,
        },
        {
          type: 'frames.copy',
          sceneId,
          firstFrame: 41,
          endFrame: 45,
          channelIds: [targetChannelId],
          targetSceneId: sceneId,
          targetFrame: 38,
          truncate: true,
        },
      ],
    };
    expect(await rest(`${commands}/validate`, 'POST', batch)).toMatchObject({
      baseVersion,
      actionCount: 5,
    });
    expect(await mcp(studio)).toEqual(before);
    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const result = await mcp<AuthoringResult>(commands, 'POST', batch, 200, operationId);
    expect(result.baseVersion).toBe(baseVersion + 1);
    expect(result.results).toEqual(batch.actions.map(({ type }) => ({ type, id: sceneId })));
    expect(await rest(commands, 'POST', batch, 200, operationId)).toEqual(result);
    const saved = await rest<StudioDocument>(studio);
    expect(await mcp(studio)).toEqual(saved);
    const after = saved.project!;
    expect(after.scenes[0].frameCount).toBe(78);
    expect(after.tracks!.find((t) => t.spanId === project.spans[0].id)!.keyframes).toContainEqual({
      ...key,
      frame: 22,
    });
    const copied = after.spans.filter((s) => s.channelId === targetChannelId);
    expect(copied.map((s) => [s.firstFrame, s.endFrame])).toEqual([
      [40, 41],
      [41, 45],
      [67, 68],
      [68, 72],
      [38, 40],
    ]);
    expect(new Set(copied.map((s) => s.spriteId)).size).toBe(5);
    for (const { spriteId } of copied) {
      expect(project.sprites.some((s) => s.id === spriteId)).toBe(false);
      expect(after.behaviorInstances!.some((b) => b.spriteId === spriteId)).toBe(true);
    }
    expect(after.tempoPoints!.map((p) => p.frame)).toEqual([35, 44, 62, 71]);
    expect(after.markers!.map((m) => m.frame)).toEqual([35, 62]);
    const duplicate = after.markers![1];
    expect(duplicate.id).not.toBe(markerId);
    expect(after.cues).toMatchObject([
      { frame: 50, action: { markerId } },
      { frame: 77, action: { markerId: duplicate.id } },
    ]);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect
      .poll(async () => (await rest<StudioDocument>(studio)).project)
      .toEqual(before.project);
  } finally {
    await request.dispose();
  }
});

test('Score sprite copy uses one saved transaction and returns the same IDs on retry', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = new URL('../fixtures/studio/project.json', import.meta.url);
  const envelope = JSON.parse(await readFile(fixture, 'utf8')) as StudioEnvelope;
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fileURLToPath(fixture));
  await expect(
    page.getByRole('heading', { name: envelope.graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
    ignoreHTTPSErrors: bridge.protocol === 'https:',
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${envelope.graph.diagram.id}/studio`;
    const commands = `${studio}/commands`;
    const initial = await rest<StudioDocument>(studio);
    expect(initial.capabilities.authoringActions).toContain('span.copy');
    const {
      scenes: [scene],
      channels: [sourceChannel],
      spans,
    } = initial.project!;
    const channelId = randomUUID();
    await rest(commands, 'POST', {
      baseVersion: initial.baseVersion,
      actions: [
        { type: 'channel.upsert', channel: { id: channelId, sceneId: scene.id, name: 'Copies' } },
        {
          type: 'keyframe.upsert',
          spanId: spans[0].id,
          property: 'opacity',
          keyframe: { id: randomUUID(), frame: 2, value: 0.4, easing: 'ease-out' },
        },
        {
          type: 'keyframe.upsert',
          spanId: spans[0].id,
          property: 'opacity',
          keyframe: { id: randomUUID(), frame: 15, value: 1 },
        },
      ],
    });
    const original = await rest<StudioDocument>(studio);
    const batch = (targetChannel: string) => ({
      baseVersion: original.baseVersion,
      actions: [
        {
          type: 'span.copy',
          spanIds: spans.map(({ id }) => id),
          sceneId: scene.id,
          channelId: targetChannel,
          frame: 0,
        },
      ],
    });
    const collision = await mcp(`${commands}/validate`, 'POST', batch(sourceChannel.id), 422);
    expect(await rest(commands, 'POST', batch(sourceChannel.id), 422)).toEqual(collision);
    expect(await rest<StudioDocument>(studio)).toEqual(original);
    const copy = batch(channelId);
    expect(await mcp(`${commands}/validate`, 'POST', copy)).toMatchObject({
      baseVersion: original.baseVersion,
      actionCount: 1,
    });
    expect(await rest<StudioDocument>(studio)).toEqual(original);
    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const committed = await mcp<AuthoringResult>(commands, 'POST', copy, 200, operationId);
    expect(await rest(commands, 'POST', copy, 200, operationId)).toEqual(committed);
    expect(committed.baseVersion).toBe(original.baseVersion + 1);
    const [result] = committed.results;
    expect(result).toMatchObject({ type: 'span.copy', id: result.spanIds![0] });
    expect(result.spanIds).toHaveLength(2);
    const saved = (await rest<StudioDocument>(studio)).project!;
    expect(saved.cast).toEqual(original.project!.cast);
    for (const [index, id] of result.spanIds!.entries()) {
      const { spriteId, ...span } = saved.spans.find((item) => item.id === id)!;
      const sourceSprite = original.project!.sprites.find(
        (item) => item.id === spans[index].spriteId,
      )!;
      const sprite = saved.sprites.find((item) => item.id === spriteId)!;
      expect(span).toEqual({
        id,
        channelId,
        firstFrame: spans[index].firstFrame,
        endFrame: spans[index].endFrame,
      });
      expect(spriteId).not.toBe(sourceSprite.id);
      expect(sprite).toEqual({ ...sourceSprite, id: spriteId });
    }
    const copied = saved.tracks!.find(({ spanId }) => spanId === result.id)!;
    const source = original.project!.tracks![0];
    expect(copied.id).not.toBe(source.id);
    expect(copied.keyframes.map(({ id: _id, ...key }) => key)).toEqual(
      source.keyframes.map(({ id: _id, ...key }) => key),
    );
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect
      .poll(async () => (await rest<StudioDocument>(studio)).project)
      .toEqual(original.project);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP turn aligned Score sprites into one Space to Time animation', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { sceneId } = fixture;
  const project = getStudioProject(graph)!;
  delete graph.diagram.settings.behaviors;
  delete project.behaviorInstances;
  delete project.markers;
  delete project.cues;
  project.scenes[0].frameCount = 7;
  project.sprites = project.sprites.slice(0, 3).map((sprite, i) => ({
    ...sprite,
    transform: { ...sprite.transform, xPx: 15 + i * 60, yPx: 30, widthPx: 40, heightPx: 30 },
  }));
  project.channels = project.sprites.map(({ name }) => ({ id: randomUUID(), sceneId, name }));
  project.spans = project.sprites.map(({ id: spriteId }, i) => ({
    id: randomUUID(),
    spriteId,
    channelId: project.channels[i].id,
    firstFrame: 3,
    endFrame: 5 + i,
  }));
  const [first, second, third] = project.spans;
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const commands = studio + '/commands';
    const validate = commands + '/validate';
    const initial = await mcp<StudioDocument>(studio);
    const type = 'span.spaceToTime';
    expect(initial.capabilities.authoringActions).toContain(type);
    const baseVersion = initial.baseVersion;
    const spanIds = [third.id, first.id, second.id];
    const action = { type, sceneId, spanIds, separation: 2, exposure: 4 };
    const batch = { baseVersion, actions: [action] };
    for (const invalid of [
      { type, sceneId, spanIds },
      { ...action, spanIds: [first.id] },
      { ...action, spanIds: [first.id, first.id] },
      { ...action, separation: -1 },
      { ...action, exposure: 0 },
    ]) {
      const body = { baseVersion, actions: [invalid] };
      const rejected = await mcp(validate, 'POST', body, 422);
      expect(await rest(commands, 'POST', body, 422)).toEqual(rejected);
    }
    const badBatch = {
      baseVersion,
      actions: [action, { type: 'span.upsert', span: { ...second, firstFrame: 6, endFrame: 6 } }],
    };
    await mcp(commands, 'POST', badBatch, 422);
    expect(await mcp(validate, 'POST', batch)).toMatchObject({ baseVersion, actionCount: 1 });
    expect(await rest<StudioDocument>(studio)).toEqual(initial);
    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const result = await mcp<AuthoringResult>(commands, 'POST', batch, 200, operationId);
    expect(result).toMatchObject({
      baseVersion: baseVersion + 1,
      results: [{ type, id: first.id }],
    });
    const after = (await rest<StudioDocument>(studio)).project!;
    expect(after.spans).toMatchObject([{ ...first, endFrame: 19 }]);
    expect(after.scenes[0].frameCount).toBe(19);
    expect(after.sprites.map(({ id }) => id)).toEqual([first.spriteId]);
    expect(after.channels).toEqual(initial.project!.channels);
    expect(after.cast).toEqual(initial.project!.cast);
    expect(
      after.tracks?.some((track) => track.property === 'position' && track.spanId === first.id),
    ).toBe(true);
    expect(await rest(commands, 'POST', batch, 200, operationId)).toEqual(result);
    expect((await mcp<StudioDocument>(studio)).project).toEqual(after);
    await mcp(validate, 'POST', batch, 409);
    const preview = page.getByRole('form', { name: 'Preview Score position', exact: true });
    const sprite = page.locator(`.studio-stage-viewport [data-sprite-id="${first.spriteId}"]`);
    for (const [frame, x] of [
      [6, 15],
      [7, 35],
      [8, 55],
      [9, 75],
      [18, 135],
    ]) {
      await preview.getByLabel('Preview frame').fill(String(frame));
      await preview.getByRole('button', { name: 'Preview', exact: true }).click();
      await expect(sprite).toHaveCSS('left', x + 'px');
    }
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect
      .poll(async () => (await rest<StudioDocument>(studio)).project)
      .toEqual(initial.project);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP record synchronized motion and edit outgoing position curves', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { sceneId, spriteId, futureId } = fixture;
  const project = getStudioProject(graph)!;
  const spanId = project.spans[0].id;
  const channelId = randomUUID();
  const companion = randomUUID();
  project.channels.push({ id: channelId, sceneId, name: 'Companion' });
  project.spans.push({ id: companion, spriteId, channelId, firstFrame: 28, endFrame: 32 });
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const commands = studio + '/commands';
    const validate = commands + '/validate';
    const initial = await rest<StudioDocument>(studio);
    expect(initial.capabilities.authoringActions).toEqual(
      expect.arrayContaining(['span.recordMotion', 'track.positionTween']),
    );
    const positions = Array.from({ length: 9 }, (_, i) => ({
      xPx: 20 + i * 20,
      yPx: 20 + Math.abs(4 - i) * 20,
    }));
    const takes = [
      { spanId, positions },
      { spanId: companion, positions: positions.map(({ xPx }) => ({ xPx, yPx: 10.25 })) },
    ];
    const action = { type: 'span.recordMotion', sceneId, firstFrame: 30, keySpacing: 4, takes };
    const batch = { baseVersion: initial.baseVersion, actions: [action] };
    for (const invalid of [
      { ...action, keySpacing: 0 },
      { ...action, takes: [takes[0], takes[0]] },
      { ...action, takes: [takes[0], { spanId: companion, positions: positions.slice(1) }] },
    ]) {
      const body = { ...batch, actions: [invalid] };
      const rejected = await mcp(validate, 'POST', body, 422);
      expect(await rest(commands, 'POST', body, 422)).toEqual(rejected);
    }
    await rest(validate, 'POST', batch);
    expect(await mcp<StudioDocument>(studio)).toEqual(initial);
    const { operationId } = await mcp<{ operationId: string }>('/operations', 'POST', {}, 201);
    const committed = await rest<AuthoringResult>(commands, 'POST', batch, 200, operationId);
    expect(committed.results).toEqual([{ type: action.type, id: spanId }]);
    expect(await mcp(commands, 'POST', batch, 200, operationId)).toEqual(committed);
    const recorded = await mcp<StudioDocument>(studio);
    const tracks = recorded.project!.tracks!;
    const track = tracks.find((t) => t.spanId === spanId)!;
    expect(track.keyframes.map((k) => k.frame)).toEqual([0, 4, 8]);
    expect(tracks.find((t) => t.spanId === companion)!.keyframes.map((k) => k.frame)).toEqual([
      2, 6, 10,
    ]);
    expect(recorded.project!.spans.find((s) => s.id === companion)?.endFrame).toBe(39);
    const trackId = track.id;
    const [first, middle] = track.keyframes;
    const segment = { keyframeId: middle.id, curvature: 0 };
    const tween = { curvature: 1, smoothChanges: true, continuous: false };
    const edit = { type: 'track.positionTween', trackId, tween, segments: [segment] };
    const change = { baseVersion: recorded.baseVersion, actions: [edit] };
    const badBatch = { ...change, actions: [edit, { ...edit, segments: [segment, segment] }] };
    const error = await rest(validate, 'POST', badBatch, 422);
    expect(await mcp(commands, 'POST', badBatch, 422)).toEqual(error);
    await mcp(validate, 'POST', change);
    expect(await rest<StudioDocument>(studio)).toEqual(recorded);
    const updated = await mcp<AuthoringResult>(commands, 'POST', change);
    expect(updated.results).toEqual([{ type: edit.type, id: trackId }]);
    const readTrack = async () =>
      (await rest<StudioDocument>(studio)).project!.tracks!.find((t) => t.id === trackId);
    expect(await readTrack()).toMatchObject({
      positionTween: tween,
      keyframes: [first, { ...middle, curvature: 0 }, track.keyframes[2]],
    });
    const preview = page.getByRole('form', { name: 'Preview Score position', exact: true });
    const sprite = page.locator(`.studio-stage-viewport [data-sprite-id="${futureId}"]`);
    const checkHeight = async (frame: number, top: number) => {
      await preview.getByLabel('Preview frame').fill(String(frame));
      await preview.getByRole('button', { name: 'Preview', exact: true }).click();
      await expect(sprite).toHaveCSS('top', top + 'px');
    };
    await checkHeight(32, 50);
    await checkHeight(36, 60);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(readTrack).toEqual(track);
    await checkHeight(32, 60);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect
      .poll(async () => (await mcp<StudioDocument>(studio)).project)
      .toEqual(initial.project);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP capture, place and restore a Film Loop with trimmed audio', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { sceneId, futureId } = fixture;
  const project = getStudioProject(graph)!;
  delete graph.diagram.settings.behaviors;
  delete project.behaviorInstances;
  delete project.cues;
  const original = project.spans[0];
  original.endFrame = 39;
  project.tracks = [
    {
      id: randomUUID(),
      property: 'position',
      spanId: original.id,
      keyframes: [0, 8].map((frame) => ({
        id: randomUUID(),
        frame,
        value: { xPx: 20 + frame * 10, yPx: 10 },
      })),
    },
  ];
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${graph.diagram.id}/studio`;
    const commands = path + '/commands';
    const validate = commands + '/validate';
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.authoringActions).toEqual(
      expect.arrayContaining([
        'filmLoop.capture',
        'filmLoop.update',
        'filmLoop.restore',
        'sprite.filmLoop',
      ]),
    );
    const sound = randomUUID();
    const clip = {
      id: randomUUID(),
      sceneId,
      castId: sound,
      name: 'Chime',
      firstFrame: 30,
      endFrame: 39,
      offsetFrames: 1,
      volume: 0.4,
    };
    const wav = toneWav();
    const capture = {
      baseVersion: initial.baseVersion,
      actions: [
        {
          type: 'cast.media.import',
          castId: sound,
          name: wav.name,
          mime: 'audio/wav',
          data: wav.buffer.toString('base64'),
        },
        { type: 'audioClip.upsert', clip },
        {
          type: 'filmLoop.capture',
          name: 'Fly by',
          sceneId,
          spanIds: [original.id],
          firstFrame: 32,
          endFrame: 37,
          audioClipIds: [clip.id],
        },
      ],
    };
    await rest(validate, 'POST', capture);
    expect(await mcp<StudioDocument>(path)).toEqual(initial);
    const reserve = async () =>
      (await rest<{ operationId: string }>('/operations', 'POST', {}, 201)).operationId;
    const receipt = await reserve();
    const saved = await mcp<AuthoringResult>(commands, 'POST', capture, 200, receipt);
    expect(await rest(commands, 'POST', capture, 200, receipt)).toEqual(saved);
    const castId = saved.results[2].id;
    const captured = (await rest<StudioDocument>(path)).project!;
    const loop = captured.cast.find((m) => m.id === castId)!.content;
    if (loop.kind !== 'filmLoop') throw new Error('Film Loop was not captured.');
    expect(captured.audioClips).toEqual([clip]);
    expect(captured.spans).toEqual([original]);
    expect(loop.source.scene.frameCount).toBe(5);
    expect(loop.source.audioClips).toMatchObject([
      { castId: sound, firstFrame: 0, endFrame: 5, offsetFrames: 3, volume: 0.4 },
    ]);
    const art = captured.sprites.find((s) => s.id === futureId)!.castId;
    expect(loop.source.sprites[0].castId).toBe(art);
    expect(loop.bounds).toEqual({ xPx: 40, yPx: 10, widthPx: 132, heightPx: 50 });
    const place = (xPx: number) => ({
      type: 'sprite.placeAtPlayhead',
      spriteId: randomUUID(),
      spanId: randomUUID(),
      sceneId,
      frame: 0,
      castId,
      position: { xPx, yPx: 90 },
      stillDurationFrames: 20,
    });
    const first = place(5);
    const second = place(150);
    const overrides = {
      type: 'sprite.filmLoop',
      spriteId: first.spriteId,
      settings: { startFrame: 2, audio: false, loop: true },
    };
    const batch = {
      baseVersion: saved.baseVersion,
      actions: [
        first,
        second,
        overrides,
        {
          type: 'filmLoop.update',
          castId,
          changes: { name: 'Fly past', framing: 'center', loop: false },
        },
      ],
    };
    const rejected = {
      ...batch,
      actions: [...batch.actions, { ...overrides, settings: { startFrame: 5 } }],
    };
    const failure = await rest(validate, 'POST', rejected, 422);
    expect(await mcp(commands, 'POST', rejected, 422)).toEqual(failure);
    expect((await rest<StudioDocument>(path)).project).toEqual(captured);
    const placed = await rest<AuthoringResult>(commands, 'POST', batch);
    const before = (await mcp<StudioDocument>(path)).project!;
    expect(before.cast.find((m) => m.id === castId)).toMatchObject({
      name: 'Fly past',
      content: { framing: 'center', loop: false },
    });
    expect(before.sprites.find((s) => s.id === first.spriteId)?.filmLoop).toEqual(
      overrides.settings,
    );
    expect(before.sprites.find((s) => s.id === second.spriteId)).not.toHaveProperty('filmLoop');
    for (const [sprite, frame] of [
      [first, 2],
      [second, 0],
    ] as const) {
      expect(before.spans.find((s) => s.id === sprite.spanId)).toMatchObject({
        firstFrame: 0,
        endFrame: 5,
      });
      const layer = page.locator(`.studio-stage-viewport [data-sprite-id="${sprite.spriteId}"]`);
      await expect(layer).toHaveAttribute('data-film-frame', String(frame));
      await expect(layer.locator('[data-film-layer]')).toHaveCSS('left', frame * 10 + 'px');
    }
    const exports = path + '/frame-exports';
    const { jobId } = await rest<StageFrameExportJobStatus>(
      exports,
      'POST',
      {
        format: 'svg',
        source: { kind: 'saved', baseVersion: placed.baseVersion, position: { sceneId, frame: 0 } },
      },
      201,
    );
    const job = exports + '/' + jobId;
    await expect
      .poll(async () => (await mcp<StageFrameExportJobStatus>(job)).state)
      .toBe('succeeded');
    const svg = await mcp<Awaited<ReturnType<typeof stageFrameExportJobs.result>>>(job + '/result');
    expect(
      Buffer.from(svg.data, 'base64')
        .toString('utf8')
        .match(/#885533/g),
    ).toHaveLength(2);
    const restore = {
      baseVersion: placed.baseVersion,
      actions: [{ type: 'filmLoop.restore', castId, sceneId, firstFrame: 80 }],
    };
    await mcp(validate, 'POST', restore);
    const restoreReceipt = await reserve();
    const result = await rest<AuthoringResult>(commands, 'POST', restore, 200, restoreReceipt);
    expect(await mcp(commands, 'POST', restore, 200, restoreReceipt)).toEqual(result);
    const { id, spanIds, audioClipIds } = result.results[0];
    expect(spanIds).toEqual([id]);
    expect(id).not.toBe(original.id);
    expect(audioClipIds).toHaveLength(1);
    expect(audioClipIds![0]).not.toBe(clip.id);
    const restored = (await mcp<StudioDocument>(path)).project!;
    expect(restored.spans.find((s) => s.id === id)).toMatchObject({ firstFrame: 80, endFrame: 85 });
    expect(restored.audioClips?.find((c) => c.id === audioClipIds![0])).toMatchObject({
      castId: sound,
      firstFrame: 80,
      endFrame: 85,
      offsetFrames: 3,
    });
    const track = restored.tracks!.find((t) => t.spanId === id)!;
    expect(track.keyframes[0].value).toEqual({ xPx: 40, yPx: 10 });
    expect(track.keyframes.at(-1)?.value).toEqual({ xPx: 80, yPx: 10 });
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(async () => (await rest<StudioDocument>(path)).project).toEqual(before);
  } finally {
    await request.dispose();
  }
});

test('Score reversal validates the whole group and retries without reversing it twice', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = new URL('../fixtures/studio/project.json', import.meta.url);
  const envelope = JSON.parse(await readFile(fixture, 'utf8')) as StudioEnvelope;
  const project = authored(envelope);
  const [first, second] = project.spans;
  const [{ id: sceneId }] = project.scenes;
  const secondChannelId = randomUUID();
  const blockerId = randomUUID();
  second.channelId = secondChannelId;
  project.channels.push({ id: secondChannelId, sceneId, name: 'Comparison' });
  project.spans.push({ ...first, id: blockerId, firstFrame: 47, endFrame: 56 });
  const firstKey = { id: randomUUID(), frame: 2, value: 0.4, easing: 'ease-in' } as const;
  const lastKey = { id: randomUUID(), frame: 15, value: 0.9 };
  project.tracks = [
    { id: randomUUID(), spanId: first.id, property: 'opacity', keyframes: [firstKey, lastKey] },
  ];

  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'sequence.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: envelope.graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${envelope.graph.diagram.id}/studio`;
    const commands = `${studio}/commands`;
    const validation = `${commands}/validate`;
    const initial = await rest<StudioDocument>(studio);
    expect(initial.capabilities.authoringActions).toContain('span.reverse');
    const reverse = (baseVersion: number) => ({
      baseVersion,
      actions: [{ type: 'span.reverse', sceneId, spanIds: [first.id, second.id] }],
    });
    const rejected = await mcp(validation, 'POST', reverse(initial.baseVersion), 422);
    expect(await rest(commands, 'POST', reverse(initial.baseVersion), 422)).toEqual(rejected);
    expect(await rest<StudioDocument>(studio)).toEqual(initial);

    await rest(commands, 'POST', {
      baseVersion: initial.baseVersion,
      actions: [{ type: 'span.remove', spanId: blockerId }],
    });
    const before = await rest<StudioDocument>(studio);
    const body = reverse(before.baseVersion);
    expect(await rest(validation, 'POST', body)).toMatchObject({
      baseVersion: before.baseVersion,
      actionCount: 1,
    });
    expect(await rest<StudioDocument>(studio)).toEqual(before);
    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const result = await mcp<AuthoringResult>(commands, 'POST', body, 200, operationId);
    expect(result).toMatchObject({
      baseVersion: before.baseVersion + 1,
      results: [{ type: 'span.reverse', id: sceneId }],
    });
    expect(await rest(commands, 'POST', body, 200, operationId)).toEqual(result);
    const reversed = await rest<StudioDocument>(studio);
    expect(reversed.project).toEqual({
      ...before.project,
      spans: [
        { ...first, firstFrame: 30, endFrame: 60 },
        { ...second, firstFrame: 0, endFrame: 30 },
      ],
      tracks: [
        {
          ...project.tracks[0],
          reversedSampling: true,
          keyframes: [
            { id: firstKey.id, frame: 27, value: firstKey.value },
            { ...lastKey, frame: 14, easing: 'ease-out' },
          ],
        },
      ],
    });
    await rest(commands, 'POST', reverse(reversed.baseVersion));
    expect((await rest<StudioDocument>(studio)).project).toEqual(before.project);
  } finally {
    await request.dispose();
  }
});

test('Score tempo changes presentation arrivals while REST and MCP preserve the native clock', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  const { envelope, point, seed, durationSeconds, title, scenarioId, workId } =
    await tempoScoreFixture();
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'checkout-tempo.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const heading = page.getByRole('heading', { name: title, exact: true, level: 1 });
  await expect(heading).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
    ignoreHTTPSErrors: bridge.protocol === 'https:',
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const graphPath = `/diagrams/${envelope.graph.diagram.id}`;
    const studio = `${graphPath}/studio`;
    const commands = `${studio}/commands`;
    const validate = `${commands}/validate`;
    const readStudio = () => rest<StudioDocument>(studio);
    const baseline = await readStudio();
    expect(baseline.project?.tempoPoints ?? []).toEqual([]);
    expect(baseline.capabilities.authoringActions).toEqual(
      expect.arrayContaining(['tempo.upsert', 'tempo.remove']),
    );
    const runToHorizon = async (send: typeof rest, inspect: typeof rest, baseVersion: number) => {
      const start = {
        baseVersion,
        durationSeconds,
        seed,
        scenarioId,
        start: { sceneId: point.sceneId, frame: 0 },
      };
      const run = await send<Run>(`${studio}/runs`, 'POST', start, 201);
      expect(run).toMatchObject({
        baseVersion,
        durationSeconds,
        seed,
        scenarioId,
        status: 'paused',
      });
      const runPath = `${studio}/runs/${run.id}`;
      const controls = `${runPath}/controls`;
      await inspect(controls, 'POST', { kind: 'signal', signal: 'tempo-test-probe' });
      await inspect(controls, 'POST', { kind: 'play' });
      await expect.poll(async () => (await send<Run>(runPath)).status).toBe('completed');
      const { state } = await send<Run>(runPath);
      expect(state?.tick).toBe(3150);
      expect(state?.inputs).toEqual([
        { tick: 0, sequence: 1, intent: { kind: 'signal', signal: 'tempo-test-probe' } },
      ]);
      await inspect(controls, 'POST', { kind: 'stop' });
      await expect.poll(async () => (await readStudio()).activeRunId).toBeUndefined();
      return state!;
    };
    const normal = await runToHorizon(rest, mcp, baseline.baseVersion);
    expect(normal.score.position).toEqual({ sceneId: point.sceneId, frame: 31 });
    expect(normal.model.timeSeconds).toBeCloseTo(durationSeconds, 7);
    expect(normal.model.nodes[workId].capacity).toBe(2);
    expect(normal.model.metrics.created).toBe(24);
    expect(normal.model.metrics.completed).toBeGreaterThan(0);
    expect(normal.model.events).toContainEqual(
      expect.objectContaining({ type: 'PROCESS_COMPLETED', nodeId: workId }),
    );

    const score = page.getByRole('region', { name: 'Score', exact: true });
    const tempoLane = score.getByRole('group', { name: 'Score tempo', exact: true });
    const tempoAt = (rate: number, frame: number) =>
      tempoLane.getByRole('button', { name: `Tempo ${rate}× at frame ${frame}`, exact: true });
    const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
    await ruler.press('Home');
    for (let frame = 0; frame < point.frame; frame++) await ruler.press('ArrowRight');
    await tempoLane
      .getByRole('button', { name: 'Add tempo point at playhead', exact: true })
      .press('Enter');
    const pointForm = page.getByRole('form', { name: 'Tempo point', exact: true });
    const frameField = pointForm.getByRole('spinbutton', { name: 'Tempo frame', exact: true });
    const rateField = pointForm.getByRole('combobox', { name: 'Tempo rate', exact: true });
    const savePoint = pointForm.getByRole('button', { name: 'Save tempo point', exact: true });
    await expect(frameField).toHaveValue(String(point.frame));
    await rateField.selectOption('1.25');
    await savePoint.press('Enter');
    await expect(tempoAt(1.25, point.frame)).toBeVisible();
    await expect.poll(readStudio).toMatchObject({
      baseVersion: baseline.baseVersion + 1,
      project: { tempoPoints: [{ sceneId: point.sceneId, frame: point.frame, rate: 1.25 }] },
    });
    const first = await readStudio();
    const [authoredPoint] = first.project!.tempoPoints!;
    const doubled = { ...authoredPoint, rate: point.rate };
    const upsert = (value: object) => ({ type: 'tempo.upsert', point: value });
    const batch = (baseVersion: number, action: object) => ({ baseVersion, actions: [action] });
    const untouched = await rest<Graph>(graphPath);
    const invalid = batch(first.baseVersion, upsert({ ...doubled, rate: 3 }));
    expect(await mcp(commands, 'POST', invalid, 422)).toEqual(
      await rest(validate, 'POST', invalid, 422),
    );
    expect(await rest<Graph>(graphPath)).toEqual(untouched);
    const change = batch(first.baseVersion, upsert(doubled));
    expect(await rest(validate, 'POST', change)).toEqual({
      diagramId: envelope.graph.diagram.id,
      baseVersion: first.baseVersion,
      actionCount: 1,
    });
    expect(await mcp(studio)).toEqual(first);
    const committed = await mcp<AuthoringResult>(commands, 'POST', change);
    expect(committed).toMatchObject({
      baseVersion: first.baseVersion + 1,
      results: [{ type: 'tempo.upsert', id: doubled.id }],
    });
    await expect(tempoAt(point.rate, point.frame)).toBeVisible();

    const moved = { ...doubled, frame: 5, rate: 4 };
    await tempoAt(point.rate, point.frame).press('Enter');
    await expect(frameField).toHaveValue(String(point.frame));
    await expect(rateField).toHaveValue(String(point.rate));
    await frameField.fill(String(moved.frame));
    await rateField.selectOption(String(moved.rate));
    await savePoint.press('Enter');
    await expect(tempoAt(moved.rate, moved.frame)).toBeVisible();
    await expect.poll(readStudio).toMatchObject({
      baseVersion: committed.baseVersion + 1,
      project: { tempoPoints: [moved] },
    });
    const undoPoint = async () => {
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(tempoAt(point.rate, point.frame)).toBeVisible();
      await expect.poll(async () => (await readStudio()).project?.tempoPoints).toEqual([doubled]);
    };
    await undoPoint();

    const beforeRemove = await readStudio();
    const remove = batch(beforeRemove.baseVersion, { type: 'tempo.remove', pointId: doubled.id });
    await mcp(validate, 'POST', remove);
    expect(await readStudio()).toEqual(beforeRemove);
    expect(await rest(commands, 'POST', remove)).toMatchObject({
      baseVersion: beforeRemove.baseVersion + 1,
      results: [{ type: 'tempo.remove', id: doubled.id }],
    });
    await expect(tempoAt(point.rate, point.frame)).toHaveCount(0);
    await undoPoint();

    await page.reload();
    await page.getByLabel('Workspace password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(heading).toBeVisible();
    await expect(tempoAt(point.rate, point.frame)).toBeVisible();
    await bridgeAccess(page, request, 'write');
    const restored = await mcp<StudioDocument>(studio);
    expect(restored.project?.tempoPoints).toEqual([doubled]);
    const faster = await runToHorizon(mcp, rest, restored.baseVersion);
    const arrivalTicks = (state: StudioRunState) =>
      state.trace
        .filter(({ kind }) => kind === 'arrival')
        .slice(0, 7)
        .map(({ position, tick }) => [position.frame, tick]);
    expect(arrivalTicks(normal)).toEqual([
      [0, 0],
      [1, 100],
      [2, 200],
      [3, 300],
      [4, 400],
      [5, 500],
      [6, 600],
    ]);
    expect(arrivalTicks(faster)).toEqual([
      [0, 0],
      [1, 100],
      [2, 200],
      [3, 300],
      [4, 400],
      [5, 450],
      [6, 500],
    ]);
    expect(faster.score.position).toEqual({ sceneId: point.sceneId, frame: 59 });
    expect(faster.model).toEqual(normal.model);
    expect(faster.inputs).toEqual(normal.inputs);

    // The Score can change its own frequency without changing scenario time.
    expect(restored.capabilities.studioTempoFps).toBe(true);
    const { id, sceneId, frame } = doubled;
    const custom = { id, sceneId, frame, fps: 29.97 };
    const mixed = batch(restored.baseVersion, upsert({ ...custom, rate: 1 }));
    expect(await mcp(commands, 'POST', mixed, 422)).toEqual(
      await rest(validate, 'POST', mixed, 422),
    );
    expect(await readStudio()).toEqual(restored);
    const saveFps = batch(restored.baseVersion, upsert(custom));
    await mcp(validate, 'POST', saveFps);
    const applied = await rest<AuthoringResult>(commands, 'POST', saveFps);
    expect((await mcp<StudioDocument>(studio)).project?.tempoPoints).toEqual([custom]);
    const fractional = await runToHorizon(rest, mcp, applied.baseVersion);
    const visits = fractional.trace.filter(({ kind }) => kind === 'arrival').slice(frame);
    expect(visits.map((v) => v.tick)).toEqual(
      Array.from({ length: 28 }, (_, index) => 400 + Math.round((index * 3000) / 29.97)),
    );
    expect(fractional.model).toEqual(normal.model);
    expect(fractional.inputs).toEqual(normal.inputs);
  } finally {
    await request.dispose();
  }
});

test('presentation bindings report real source values without changing the saved scenario or worker', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  const fixture = await presentationBindingFixture();
  const { envelope, workId, bodyId, seed, durationSeconds, scenarioId, sceneId } = fixture;
  await openPresentationBindingFixture(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const graphPath = `/diagrams/${envelope.graph.diagram.id}`;
    const studio = `${graphPath}/studio`;
    const commands = `${studio}/commands`;
    const validate = `${commands}/validate`;
    const runs = `${studio}/runs`;
    const readStudio = () => mcp<StudioDocument>(studio);
    const score = page.getByRole('region', { name: 'Score controls', exact: true });
    const runToEnd = async (send: typeof rest, control: typeof rest, baseVersion: number) => {
      const start = {
        baseVersion,
        durationSeconds,
        seed,
        scenarioId,
        start: { sceneId, frame: 0 },
      };
      const run = await send<Run>(runs, 'POST', start, 201);
      expect(run).toMatchObject({
        baseVersion,
        durationSeconds,
        seed,
        scenarioId,
        status: 'paused',
      });
      const path = `${runs}/${run.id}`;
      const inputs = `${path}/controls`;
      await control(inputs, 'POST', { kind: 'signal', signal: 'presentation-probe' });
      await control(inputs, 'POST', { kind: 'play' });
      await expect.poll(async () => (await send<Run>(path)).status).toBe('completed');
      return { path, inputs, state: (await send<Run>(path)).state! };
    };

    const baseline = await readStudio();
    expect(baseline.capabilities.authoringActions).toEqual(
      expect.arrayContaining(['propertyBinding.upsert', 'propertyBinding.remove']),
    );
    const native = await runToEnd(rest, mcp, baseline.baseVersion);
    expect(native.state).toMatchObject({
      tick: 3150,
      score: { position: { sceneId, frame: 31 } },
      model: {
        timeSeconds: 1.05,
        nodes: { [workId]: { capacity: 2, queue: { current: 12 }, completed: 10 } },
      },
      inputs: [{ tick: 0, sequence: 1, intent: { kind: 'signal', signal: 'presentation-probe' } }],
    });
    expect(native.state.model.events).toContainEqual(
      expect.objectContaining({ type: 'PROCESS_COMPLETED', nodeId: workId }),
    );
    expect(native.state.physics?.bodies.map(({ id }) => id)).toEqual([bodyId]);
    expect(native.state.physics?.bodies[0].pose.xM).toBeCloseTo(1.92, 9);
    await mcp(native.inputs, 'POST', { kind: 'stop' });
    await expect.poll(async () => (await readStudio()).activeRunId).toBeUndefined();

    const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
    const bindings = inspector.getByRole('region', { name: 'Property bindings', exact: true });
    const readback = (name: string) =>
      bindings.getByText(name, { exact: true }).locator('xpath=following-sibling::dd[1]');
    const select = page.getByRole('combobox', { name: 'Stage sprite', exact: true });
    const table = inspector.getByRole('table', { name: 'Rendered properties', exact: true });
    const property = (name: string) =>
      table.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) });
    const stage = page.locator('.studio-stage');
    const queueSprite = stage.locator(`[data-sprite-id="${fixture.queueSprite}"]`);
    const bodySprite = stage.locator(`[data-sprite-id="${fixture.bodySprite}"]`);
    await select.selectOption(fixture.queueSprite);
    await bindings.getByRole('button', { name: 'Add binding', exact: true }).click();
    const form = bindings.getByRole('form', { name: 'New property binding', exact: true });
    await form
      .getByRole('combobox', { name: 'Source value', exact: true })
      .selectOption(`work:${workId}:queueLength`);
    await form
      .getByRole('combobox', { name: 'Target property', exact: true })
      .selectOption('opacity');
    await form.getByLabel('Source minimum', { exact: true }).fill('0');
    await form.getByLabel('Source maximum', { exact: true }).fill('24');
    await form.getByLabel('Output from', { exact: true }).fill('0');
    await form.getByLabel('Output to', { exact: true }).fill('1');
    await form.getByRole('button', { name: 'Save binding', exact: true }).click();
    const editOpacity = bindings.getByRole('button', { name: 'Edit Opacity binding', exact: true });
    const removeOpacity = bindings.getByRole('button', {
      name: 'Remove Opacity binding',
      exact: true,
    });
    for (const [control, title] of [
      [editOpacity, 'Edit Opacity binding'],
      [removeOpacity, 'Remove Opacity binding'],
    ] as const) {
      await expect(control).toHaveAttribute('title', title);
      await expect(control).toHaveText('');
      await expect(control.locator('svg[aria-hidden="true"]')).toBeVisible();
    }
    await editOpacity.press('Enter');
    const editForm = bindings.getByRole('form', { name: 'Edit property binding', exact: true });
    await expect(editForm.getByLabel('Source maximum', { exact: true })).toHaveValue('24');
    await editForm.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
    await expect(editOpacity).toBeFocused();
    await expect(bindings.getByText('Waiting for a run', { exact: true })).toBeVisible();
    await expect(property('Opacity').getByRole('cell')).toHaveText(['85%', 'Static']);
    await expect(queueSprite).toHaveCSS('opacity', '0.85');
    await expect.poll(async () => (await readStudio()).project?.propertyBindings).toHaveLength(1);
    const authoredQueue = await readStudio();
    const [queueBinding] = authoredQueue.project!.propertyBindings!;
    expect(queueBinding).toEqual({ ...fixture.queueBinding, id: queueBinding.id });

    const beforeBatch = await rest<Graph>(graphPath);
    const change = {
      baseVersion: authoredQueue.baseVersion,
      actions: [{ type: 'propertyBinding.upsert', binding: fixture.bodyBinding }],
    };
    const span = authored(envelope).spans[0];
    const conflict = {
      ...change,
      actions: [
        ...change.actions,
        {
          type: 'keyframe.upsert',
          spanId: span.id,
          property: 'opacity',
          keyframe: { id: randomUUID(), frame: 0, value: 0.6 },
        },
        {
          type: 'propertyBinding.upsert',
          binding: { ...fixture.queueBinding, spriteId: span.spriteId },
        },
      ],
    };
    const rejection = await rest(validate, 'POST', conflict, 422);
    expect(rejection).toMatchObject({ code: 'STUDIO_PROPERTY_BINDING_CONFLICT' });
    expect(await mcp(commands, 'POST', conflict, 422)).toEqual(rejection);
    expect(await rest<Graph>(graphPath)).toEqual(beforeBatch);
    expect(await mcp(validate, 'POST', change)).toEqual({
      diagramId: envelope.graph.diagram.id,
      baseVersion: authoredQueue.baseVersion,
      actionCount: 1,
    });
    expect(await rest<Graph>(graphPath)).toEqual(beforeBatch);
    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const applied = await rest<AuthoringResult>(commands, 'POST', change, 200, operationId);
    expect(applied).toMatchObject({
      baseVersion: authoredQueue.baseVersion + 1,
      results: [{ type: 'propertyBinding.upsert', id: fixture.bodyBinding.id }],
    });
    expect(await mcp(commands, 'POST', change, 200, operationId)).toEqual(applied);
    const saved = await readStudio();
    expect(saved.project?.propertyBindings).toEqual([queueBinding, fixture.bodyBinding]);
    const bound = await runToEnd(mcp, rest, saved.baseVersion);
    expect(bound.state).toEqual(native.state);
    await expect(readback('Current source value')).toHaveText('12');
    await expect(readback('Current output')).toHaveText('50%');
    await expect(property('Opacity').getByRole('cell')).toHaveText(['50%', 'Binding']);
    await expect(property('Opacity').getByRole('cell').last()).toHaveAttribute(
      'title',
      queueBinding.id,
    );
    await expect(queueSprite).toHaveCSS('opacity', '0.5');
    await select.selectOption(fixture.bodySprite);
    await expect(readback('Current source value')).toHaveText('1.92');
    await expect(property('Position').getByRole('cell')).toHaveText([
      'X 172 px Y 166 px',
      'Binding',
    ]);
    await expect(property('Position').getByRole('cell').last()).toHaveAttribute(
      'title',
      fixture.bodyBinding.id,
    );
    await expect
      .poll(() =>
        bodySprite.evaluate((element: HTMLElement) => Number.parseFloat(element.style.left)),
      )
      .toBeCloseTo(172, 3);

    await score.getByLabel('Preview frame', { exact: true }).fill('5');
    await score.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect
      .poll(async () => (await rest<Run>(bound.path)).state?.preview?.position)
      .toEqual({ sceneId, frame: 5 });
    const { preview: _preview, ...previewed } = (await rest<Run>(bound.path)).state!;
    expect(previewed).toEqual(native.state);
    await expect(property('Position').getByRole('cell')).toHaveText([
      'X 172 px Y 166 px',
      'Binding',
    ]);
    await expect(queueSprite).toHaveCSS('opacity', '0.5');
    await score.getByRole('button', { name: 'Return to live Score', exact: true }).click();
    await expect.poll(async () => (await rest<Run>(bound.path)).state).toEqual(native.state);
    await rest(bound.inputs, 'POST', { kind: 'stop' });
    await expect.poll(async () => (await readStudio()).activeRunId).toBeUndefined();

    const remove = {
      baseVersion: (await readStudio()).baseVersion,
      actions: [{ type: 'propertyBinding.remove', bindingId: fixture.bodyBinding.id }],
    };
    expect(await mcp(commands, 'POST', remove)).toMatchObject({
      baseVersion: remove.baseVersion + 1,
      results: [{ type: 'propertyBinding.remove', id: fixture.bodyBinding.id }],
    });
    const removed = await readStudio();
    expect(removed.project?.propertyBindings).toEqual([queueBinding]);
    expect(removed.project?.bodies).toEqual(saved.project?.bodies);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(async () => (await readStudio()).project).toEqual(saved.project);

    await bridgeAccess(page, request, 'read');
    const readOnly = await readStudio();
    const denied = { ...remove, baseVersion: readOnly.baseVersion };
    await rest(validate, 'POST', denied, 403);
    await mcp(commands, 'POST', denied, 403);
    expect(await readStudio()).toEqual(readOnly);
  } finally {
    await request.dispose();
  }
});

test('Score transitions fade grouped Stage artwork and exports without altering native execution', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  const { envelope, fadeIn, fadeOut, sceneName, seed, durationSeconds, title, scenarioId, workId } =
    await transitionScoreFixture();
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'checkout-transitions.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const heading = page.getByRole('heading', { name: title, exact: true, level: 1 });
  await expect(heading).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
    ignoreHTTPSErrors: bridge.protocol === 'https:',
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const graphPath = `/diagrams/${envelope.graph.diagram.id}`;
    const studio = `${graphPath}/studio`;
    const commands = `${studio}/commands`;
    const validate = `${commands}/validate`;
    const readStudio = () => rest<StudioDocument>(studio);
    const baseline = await readStudio();
    expect(baseline.project?.transitionPoints ?? []).toEqual([]);
    expect(baseline.capabilities.authoringActions).toEqual(
      expect.arrayContaining(['transition.upsert', 'transition.remove']),
    );
    const runToHorizon = async (send: typeof rest, inspect: typeof rest, baseVersion: number) => {
      const start = {
        baseVersion,
        durationSeconds,
        seed,
        scenarioId,
        start: { sceneId: fadeIn.sceneId, frame: 0 },
      };
      const run = await send<Run>(`${studio}/runs`, 'POST', start, 201);
      expect(run).toMatchObject({
        baseVersion,
        durationSeconds,
        seed,
        scenarioId,
        status: 'paused',
      });
      const runPath = `${studio}/runs/${run.id}`;
      const controls = `${runPath}/controls`;
      await inspect(controls, 'POST', { kind: 'signal', signal: 'transition-test-probe' });
      await inspect(controls, 'POST', { kind: 'play' });
      await expect.poll(async () => (await send<Run>(runPath)).status).toBe('completed');
      return {
        state: (await send<Run>(runPath)).state!,
        stop: async () => {
          await inspect(controls, 'POST', { kind: 'stop' });
          await expect.poll(async () => (await readStudio()).activeRunId).toBeUndefined();
        },
      };
    };
    const { state: native, stop } = await runToHorizon(rest, mcp, baseline.baseVersion);
    expect(native.tick).toBe(3150);
    expect(native.score.position).toEqual({ sceneId: fadeIn.sceneId, frame: 31 });
    expect(native.model.timeSeconds).toBeCloseTo(durationSeconds, 7);
    expect(native.model.nodes[workId].capacity).toBe(2);
    expect(native.model.events).toContainEqual(
      expect.objectContaining({ type: 'PROCESS_COMPLETED', nodeId: workId }),
    );
    expect(native.inputs).toEqual([
      { tick: 0, sequence: 1, intent: { kind: 'signal', signal: 'transition-test-probe' } },
    ]);
    await stop();

    const score = page.getByRole('region', { name: 'Score', exact: true });
    const controls = page.getByRole('region', { name: 'Score controls', exact: true });
    const artwork = page.locator('.studio-stage .studio-stage-artwork');
    const backdrop = page.locator('.studio-stage [data-stage-frame]');
    const lane = score.getByRole('group', { name: 'Score transitions', exact: true });
    const sceneFrames = baseline.project!.scenes.find(
      ({ id }) => id === fadeIn.sceneId,
    )!.frameCount;
    const selectTimelineRange = async (control: Locator, from: number, to = from) => {
      // Keep the frame clear of the horizontal scrollbar in short Score panels.
      await control.evaluate((element) =>
        element.scrollIntoView({ block: 'center', inline: 'start' }),
      );
      await score.getByRole('region', { name: 'Score channels and frames' }).evaluate((element) => {
        element.scrollLeft = 0;
      });
      const bounds = (await control.boundingBox())!;
      if (from === to) {
        await control.click({
          position: { x: ((from + 0.5) * bounds.width) / sceneFrames, y: bounds.height / 2 },
        });
        return;
      }
      const x = (frame: number) => bounds.x + ((frame + 0.5) * bounds.width) / sceneFrames;
      const y = bounds.y + bounds.height / 2;
      await page.mouse.move(x(from), y);
      await page.mouse.down();
      try {
        await page.mouse.move(x(to), y, { steps: 6 });
      } finally {
        await page.mouse.up();
      }
    };
    const mark = (kind: 'in' | 'out', frame: number, duration: number) =>
      lane.getByRole('button', {
        name: `Fade ${kind} at frame ${frame}, ${duration} frames`,
        exact: true,
      });
    const seek = async (frame: number) => {
      await controls.getByLabel('Preview frame', { exact: true }).fill(String(frame));
      await controls.getByRole('button', { name: 'Preview', exact: true }).click();
      await expect(
        controls.getByText(`Previewing ${sceneName}, frame ${frame}`, { exact: true }),
      ).toBeVisible();
    };
    const checkOpacity = async (frame: number, opacity: string) => {
      await seek(frame);
      await expect(artwork).toHaveCSS('opacity', opacity);
      await expect(backdrop).toHaveCSS('background-color', 'rgb(32, 48, 64)');
    };
    await seek(fadeIn.frame);
    const openCode = score.getByRole('button', {
      name: 'Open frame code on timeline',
      exact: true,
    });
    const code = page.getByRole('region', { name: 'Code panel', exact: true });
    await selectTimelineRange(openCode, 2);
    await expect(
      code.getByRole('region', { name: `Frame Behaviors for ${sceneName} · Frame 2` }),
    ).toBeVisible();
    await code.getByRole('button', { name: 'Close Code panel', exact: true }).click();

    const addTransition = lane.getByRole('button', {
      name: 'Add transition on timeline',
      exact: true,
    });
    const addDialog = page.getByRole('dialog', { name: 'Add transition', exact: true });
    const form = page
      .getByRole('dialog', { name: /^(Add|Edit) transition$/ })
      .getByRole('form', { name: 'Transition point', exact: true });
    const frameField = form.getByRole('spinbutton', { name: 'Transition frame', exact: true });
    const durationField = form.getByRole('spinbutton', {
      name: 'Transition duration (frames)',
      exact: true,
    });
    const kindField = form.getByRole('combobox', { name: 'Transition kind', exact: true });
    const save = form.getByRole('button', { name: 'Save transition point', exact: true });
    await addTransition.press('Enter');
    await expect(addDialog).toBeVisible();
    await expect(frameField).toHaveValue(String(fadeIn.frame));
    await expect(durationField).toHaveValue('1');
    await form.getByRole('button', { name: 'Cancel transition edit', exact: true }).click();
    await expect(addDialog).toBeHidden();
    await expect(addTransition).toBeFocused();
    expect(await readStudio()).toMatchObject({ baseVersion: baseline.baseVersion });

    await selectTimelineRange(addTransition, fadeIn.frame + fadeIn.durationFrames, fadeIn.frame);
    await expect(frameField).toHaveValue(String(fadeIn.frame));
    await expect(durationField).toHaveValue(String(fadeIn.durationFrames));
    await kindField.selectOption(fadeIn.kind);
    await save.press('Enter');
    await expect(mark('in', fadeIn.frame, fadeIn.durationFrames)).toBeVisible();
    await expect.poll(readStudio).toMatchObject({
      baseVersion: baseline.baseVersion + 1,
      project: {
        transitionPoints: [
          {
            sceneId: fadeIn.sceneId,
            frame: fadeIn.frame,
            durationFrames: fadeIn.durationFrames,
            kind: 'fadeIn',
          },
        ],
      },
    });
    const first = await readStudio();
    const [authoredIn] = first.project!.transitionPoints!;

    await test.step('fade-in start and midpoint apply to one group over an opaque background', async () => {
      await checkOpacity(4, '0');
      await checkOpacity(6, '0.5');
      const sprites = artwork.locator('[data-sprite-id]');
      await expect(sprites).toHaveCount(2);
      for (const sprite of await sprites.all()) await expect(sprite).toHaveCSS('opacity', '1');
      const exportStage = async (format: 'png' | 'svg') => {
        await page.getByRole('button', { name: 'Export Stage', exact: true }).click();
        const dialog = page.getByRole('dialog', { name: 'Export Stage', exact: true });
        await dialog
          .getByRole('combobox', { name: 'Stage export format', exact: true })
          .selectOption(format);
        const download = page.waitForEvent('download');
        await dialog.getByRole('button', { name: 'Export', exact: true }).click();
        const file = await download;
        await expect(dialog).toBeHidden();
        return readFile((await file.path())!);
      };
      const svg = (await exportStage('svg')).toString('utf8');
      const svgStructure = await page.evaluate((source) => {
        const document = new DOMParser().parseFromString(source, 'image/svg+xml');
        const clip = document.querySelector('g[clip-path="url(#frame)"]');
        const background = [...(clip?.children ?? [])].find(
          (element) => element.getAttribute('fill') === '#203040',
        );
        const group = [...(clip?.children ?? [])].find(
          (element) => element.getAttribute('opacity') === '0.5',
        );
        return {
          backgroundOpacity: background?.getAttribute('opacity') ?? '1',
          backgroundFill: background?.getAttribute('fill'),
          groupIsSeparate: !!group && !!background && !group.contains(background),
          artwork: [...(group?.querySelectorAll('rect[fill]') ?? [])].map((element) => ({
            fill: element.getAttribute('fill'),
            opacity: element.getAttribute('opacity') ?? '1',
          })),
        };
      }, svg);
      expect(svgStructure).toEqual({
        backgroundOpacity: '1',
        backgroundFill: '#203040',
        groupIsSeparate: true,
        artwork: [
          { fill: '#20a060', opacity: '1' },
          { fill: '#e06020', opacity: '1' },
        ],
      });

      const png = await exportStage('png');
      const pixels = await page.evaluate(async (data) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext('2d')!;
        context.drawImage(image, 0, 0);
        const pixel = (x: number, y: number) => [...context.getImageData(x, y, 1, 1).data];
        return {
          width: canvas.width,
          height: canvas.height,
          background: pixel(4, 4),
          overlap: pixel(46, 50),
        };
      }, png.toString('base64'));
      expect(pixels).toMatchObject({
        width: 240,
        height: 160,
        background: [32, 48, 64, 255],
      });
      expect(pixels.overlap[3]).toBe(255);
      // Canvas can round a blended color channel by one byte.
      for (const [channel, expected] of [128, 72, 48].entries())
        expect(Math.abs(pixels.overlap[channel] - expected)).toBeLessThanOrEqual(1);
      await checkOpacity(8, '1');
    });

    const batch = (baseVersion: number, action: object) => ({ baseVersion, actions: [action] });
    const upsert = (point: object) => ({ type: 'transition.upsert', point });
    const authoredGraph = await rest<Graph>(graphPath);
    const overflow = batch(
      first.baseVersion,
      upsert({ ...fadeOut, frame: 118, durationFrames: 2 }),
    );
    expect(await mcp(commands, 'POST', overflow, 422)).toEqual(
      await rest(validate, 'POST', overflow, 422),
    );
    expect(await rest<Graph>(graphPath)).toEqual(authoredGraph);
    const change = batch(first.baseVersion, upsert(fadeOut));
    await rest(validate, 'POST', change);
    expect(await readStudio()).toEqual(first);
    const committed = await mcp<AuthoringResult>(commands, 'POST', change);
    expect(committed).toMatchObject({
      baseVersion: first.baseVersion + 1,
      results: [{ type: 'transition.upsert', id: fadeOut.id }],
    });
    const savedPoints = [authoredIn, fadeOut];
    await expect(mark('out', fadeOut.frame, fadeOut.durationFrames)).toBeVisible();

    await mark('in', fadeIn.frame, fadeIn.durationFrames).click();
    await expect(page.getByRole('dialog', { name: 'Edit transition', exact: true })).toBeVisible();
    await expect(frameField).toHaveValue(String(fadeIn.frame));
    await expect(durationField).toHaveValue(String(fadeIn.durationFrames));
    await durationField.fill('8');
    await save.press('Enter');
    await expect(mark('in', fadeIn.frame, 8)).toBeVisible();
    await expect.poll(readStudio).toMatchObject({
      baseVersion: committed.baseVersion + 1,
      project: { transitionPoints: [{ ...authoredIn, durationFrames: 8 }, fadeOut] },
    });
    const undoPoint = async () => {
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect
        .poll(async () => (await readStudio()).project?.transitionPoints)
        .toEqual(savedPoints);
    };
    await undoPoint();

    const beforeRemove = await readStudio();
    const remove = batch(beforeRemove.baseVersion, {
      type: 'transition.remove',
      pointId: fadeOut.id,
    });
    await mcp(validate, 'POST', remove);
    expect(await readStudio()).toEqual(beforeRemove);
    expect(await rest(commands, 'POST', remove)).toMatchObject({
      baseVersion: beforeRemove.baseVersion + 1,
      results: [{ type: 'transition.remove', id: fadeOut.id }],
    });
    await expect(mark('out', fadeOut.frame, fadeOut.durationFrames)).toHaveCount(0);
    await undoPoint();
    for (const [frame, opacity] of [
      [28, '1'],
      [31, '0.5'],
      [34, '0'],
      [35, '0'],
    ] as const)
      await checkOpacity(frame, opacity);

    await page.reload();
    await page.getByLabel('Workspace password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(heading).toBeVisible();
    await expect(mark('in', fadeIn.frame, fadeIn.durationFrames)).toBeVisible();
    await expect(mark('out', fadeOut.frame, fadeOut.durationFrames)).toBeVisible();
    await bridgeAccess(page, request, 'write');
    const restored = await mcp<StudioDocument>(studio);
    expect(restored.project?.transitionPoints).toEqual(savedPoints);
    const withTransitions = await runToHorizon(mcp, rest, restored.baseVersion);
    expect(withTransitions.state).toEqual(native);
    await expect(artwork).toHaveCSS('opacity', '0.5');
    await expect(backdrop).toHaveCSS('background-color', 'rgb(32, 48, 64)');
    await withTransitions.stop();

    const active = await readStudio();
    expect(active.capabilities.studioPictureTransitions).toBe(true);
    const slide = {
      ...authoredIn,
      kind: 'push',
      from: { sceneId: fadeIn.sceneId, frame: 1 },
      area: { x: 10, y: 15, width: 80, height: 70 },
      direction: 'up',
    };
    const edits = batch(active.baseVersion, upsert(slide));
    await mcp(validate, 'POST', edits);
    await rest(commands, 'POST', edits);
    const changed = await mcp<StudioDocument>(studio);
    expect(changed.project?.transitionPoints).toEqual([slide, fadeOut]);
    const outside = batch(
      changed.baseVersion,
      upsert({ ...slide, area: { ...slide.area, width: 95 } }),
    );
    expect(await mcp(commands, 'POST', outside, 422)).toEqual(
      await rest(validate, 'POST', outside, 422),
    );
    expect((await readStudio()).baseVersion).toBe(changed.baseVersion);
  } finally {
    await request.dispose();
  }
});

test('verifies a paused Studio replay through UI, REST and MCP and resumes its pending input', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  const fixture = await mediaScoreFixture(true);
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'checkout-replay.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture.envelope)),
  });
  await expect(
    page.getByRole('heading', { name: fixture.title, exact: true, level: 1 }),
  ).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${fixture.envelope.graph.diagram.id}/studio`;
    const readStudio = () => rest<StudioDocument>(studio);
    const saved = await readStudio();
    const started = await rest<Run>(
      `${studio}/runs`,
      'POST',
      {
        baseVersion: saved.baseVersion,
        seed: fixture.seed,
        scenarioId: fixture.scenarioId,
        durationSeconds: 2,
      },
      201,
    );
    const path = `${studio}/runs/${started.id}`;
    const controls = `${path}/controls`;
    const read = () => rest<Run>(path);
    await mcp(controls, 'POST', { kind: 'replay' }, 409);
    await rest(controls, 'POST', { kind: 'signal', signal: 'replay-begin' });
    await rest(controls, 'POST', { kind: 'play' });
    await expect.poll(async () => (await read()).state?.score.waits[0]?.signal).toBe('first-media');
    const panel = page.getByRole('region', { name: 'Score controls', exact: true });
    await panel.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect.poll(async () => (await read()).state?.status).toBe('paused');
    const acceptedId = (await rest<{ operationId: string }>('/operations', 'POST', {}, 201))
      .operationId;
    const release = { kind: 'signal', signal: 'first-media' };
    const [queued, queueRetry] = await Promise.all([
      mcp<Run>(controls, 'POST', release, 200, acceptedId),
      rest<Run>(controls, 'POST', release, 200, acceptedId),
    ]);
    expect(queueRetry).toEqual(queued);
    expect(queued.state?.pendingInputs).toBe(1);
    const paused = (await read()).state!;
    expect(paused.tick).toBeGreaterThan(0);
    expect(paused.inputs).toEqual([
      { tick: 0, sequence: 1, intent: { kind: 'signal', signal: 'replay-begin' } },
    ]);
    expect(paused.score.position).toEqual({ sceneId: fixture.sceneId, frame: 12 });

    await rest(controls, 'POST', {
      kind: 'preview',
      position: { sceneId: fixture.sceneId, frame: 24 },
    });
    await expect.poll(async () => (await read()).state?.preview?.position.frame).toBe(24);
    await mcp(controls, 'POST', { kind: 'replay' }, 409);
    await rest(controls, 'POST', { kind: 'leave-preview' });
    await expect.poll(async () => (await read()).state).toEqual(paused);
    const scene = saved.project!.scenes.find(({ id }) => id === fixture.sceneId)!;
    const edited = await mcp<AuthoringResult>(`${studio}/commands`, 'POST', {
      baseVersion: saved.baseVersion,
      actions: [{ type: 'scene.upsert', scene: { ...scene, name: 'Edited future run' } }],
    });

    await panel.getByRole('button', { name: 'Verify replay', exact: true }).click();
    await expect(panel.getByText(/^Replay verified at /)).toBeVisible();
    const uiReplay = await read();
    expect(uiReplay).toMatchObject({
      id: started.id,
      baseVersion: saved.baseVersion,
      lastReplay: { version: 1, tick: paused.tick, inputCount: 1 },
    });
    expect(uiReplay.state).toEqual(paused);
    for (const send of [rest, mcp]) {
      const verified = await send<Run>(controls, 'POST', { kind: 'replay' });
      expect(verified.lastReplay).toEqual(uiReplay.lastReplay);
      expect(verified.state).toEqual(paused);
    }

    await rest(controls, 'POST', { kind: 'play' });
    await expect.poll(async () => (await read()).status).toBe('completed');
    const final = (await read()).state!;
    expect(final.inputs).toEqual([
      ...paused.inputs,
      { tick: paused.tick + 1, sequence: 2, intent: { kind: 'signal', signal: 'first-media' } },
    ]);
    const completed = await mcp<Run>(controls, 'POST', { kind: 'replay' });
    expect(completed.state).toEqual(final);
    expect(completed.lastReplay).toMatchObject({ tick: 6000, inputCount: 2 });
    const rejectedId = (await rest<{ operationId: string }>('/operations', 'POST', {}, 201))
      .operationId;
    const hold = { kind: 'hold' };
    const rejected = await rest(controls, 'POST', hold, 409, rejectedId);
    expect(rejected).toEqual({ error: 'Reset this Studio run before sending more inputs.' });
    expect(await mcp(controls, 'POST', hold, 409, rejectedId)).toEqual(rejected);
    expect(await read()).toEqual(completed);
    const rejectedPlayId = (await mcp<{ operationId: string }>('/operations', 'POST', {}, 201))
      .operationId;
    const play = { kind: 'play' };
    const rejectedPlay = await rest(controls, 'POST', play, 409, rejectedPlayId);
    expect(rejectedPlay).toEqual({
      error: 'Reset this Studio run or start a new one before playing.',
    });
    expect(await mcp(controls, 'POST', play, 409, rejectedPlayId)).toEqual(rejectedPlay);
    expect(await read()).toEqual(completed);
    const replayAfterRejection = await rest<Run>(controls, 'POST', { kind: 'replay' });
    expect(replayAfterRejection.state).toEqual(final);
    expect(replayAfterRejection.lastReplay).toEqual(completed.lastReplay);
    expect(await readStudio()).toMatchObject({
      baseVersion: edited.baseVersion,
      activeRunId: started.id,
    });
    await rest(controls, 'POST', { kind: 'reset' });
    await expect.poll(async () => (await read()).state?.tick).toBe(0);
    expect(await read()).not.toHaveProperty('lastReplay');
    expect(await mcp(controls, 'POST', play, 409, rejectedPlayId)).toEqual(rejectedPlay);
    expect((await rest<Run>(controls, 'POST', play)).id).toBe(started.id);
    await rest(controls, 'POST', { kind: 'stop' });
  } finally {
    await request.dispose();
  }
});

test('keeps authored Score Ready while applying Explore values through Studio, REST and MCP', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const envelope: StudioEnvelope = JSON.parse(await readFile(queue, 'utf8'));
  const { graph } = envelope;
  const title = 'Explore before opening Score';
  graph.diagram.name = title;
  const project = getStudioProject(graph)!;
  const [{ id: sceneId }] = project.scenes;
  const work = graph.simulation!.nodes.find(({ type }) => type === 'work')!;
  const control: StudioExploreControl = {
    id: randomUUID(),
    label: 'Staffing',
    help: 'Change the service desk capacity.',
    unit: 'workers',
    input: { kind: 'number', initial: 1, min: 1, max: 5, step: 1 },
    target: { kind: 'work-capacity', nodeId: work.id },
  };
  const marker = { id: randomUUID(), sceneId, frame: 20, name: 'Opening jump destination' };
  const cueId = randomUUID();
  envelope.graph = withStudioProject(graph, {
    ...project,
    exploreControls: [control],
    markers: [marker],
    cues: [
      { id: cueId, sceneId, frame: 0, action: { kind: 'goto', markerId: marker.id } },
      { id: randomUUID(), sceneId, frame: 20, action: { kind: 'wait', signal: 'after-opening' } },
    ],
  });
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'explore-before-opening-score.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const runs = `${studio}/runs`;
    const saved = await rest<StudioDocument>(studio);
    const started = await rest<Run>(
      runs,
      'POST',
      { baseVersion: saved.baseVersion, durationSeconds: 30, seed: 42 },
      201,
    );
    const run = `${runs}/${started.id}`;
    const controls = `${run}/controls`;
    const read = () => rest<Run>(run);
    const panel = page.getByRole('region', { name: 'Score controls', exact: true });
    const mode = page.getByRole('group', { name: 'Studio mode', exact: true });
    const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
    const ready = {
      status: 'paused',
      score: { started: false, position: { sceneId, frame: 0 } },
      trace: [],
    };
    await expect
      .poll(async () => (await read()).state)
      .toMatchObject({ ...ready, tick: 0, inputs: [] });
    const setStaffing = (value: number) => ({ kind: 'explore-set', controlId: control.id, value });
    for (const [value, tick, send] of [
      [2, 0, undefined],
      [3, 3, rest],
      [4, 6, mcp],
    ] as const) {
      if (send) {
        await send(controls, 'POST', setStaffing(value));
      } else {
        await mode.getByRole('button', { name: 'Explore', exact: true }).click();
        const controls = inspector.getByRole('region', { name: 'Explore controls', exact: true });
        await controls
          .getByRole('spinbutton', { name: 'Staffing value', exact: true })
          .fill(String(value));
        await controls.getByRole('button', { name: 'Apply Staffing', exact: true }).click();
        await expect
          .poll(async () => (await read()).state?.explore?.values[control.id])
          .toBe(value);
        await mode.getByRole('button', { name: 'Build', exact: true }).click();
      }
      await expect(panel.getByText('Ready', { exact: true })).toBeVisible();
      const applied = await read();
      expect(applied.state).toMatchObject({
        ...ready,
        tick,
        score: { ...ready.score, nextBoundaryTick: tick + 1 },
        explore: { values: { [control.id]: value }, pendingValues: {} },
      });
      expect(applied.state?.inputs.at(-1)).toMatchObject({ tick, intent: setStaffing(value) });
      expect(await mcp<Run>(run)).toEqual(applied);
    }
    await expect(panel.getByRole('button', { name: 'Verify replay', exact: true })).toBeDisabled();
    for (const send of [rest, mcp]) await send(controls, 'POST', { kind: 'replay' }, 409);

    const play = panel.getByRole('button', { name: 'Play', exact: true });
    await play.click();
    await expect(panel.getByText('Waiting for after-opening', { exact: true })).toBeVisible();
    await panel.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect.poll(async () => (await read()).status).toBe('paused');
    const paused = (await read()).state!;
    expect(paused.score).toMatchObject({ started: true, position: { sceneId, frame: 20 } });
    expect(paused.trace).toContainEqual(
      expect.objectContaining({ kind: 'arrival', tick: 7, via: 'start' }),
    );
    expect(paused.trace).toContainEqual(expect.objectContaining({ kind: 'cue', tick: 7, cueId }));
    expect(paused.trace).toContainEqual(
      expect.objectContaining({ kind: 'arrival', tick: 7, via: 'goto', markerId: marker.id }),
    );
    for (const send of [rest, mcp]) {
      const replayed = await send<Run>(controls, 'POST', { kind: 'replay' });
      expect(replayed.state).toEqual(paused);
      expect(replayed.lastReplay).toMatchObject({ tick: paused.tick, inputCount: 3 });
    }
    const reset = await rest<Run>(controls, 'POST', { kind: 'reset' });
    expect(reset.state).toMatchObject({ ...ready, tick: 0, inputs: [] });
    expect((await rest<StudioDocument>(studio)).baseVersion).toBe(saved.baseVersion);
    await play.click();
    await expect(panel.getByText('Waiting for after-opening', { exact: true })).toBeVisible();
    expect((await read()).state?.trace[0]).toMatchObject({
      kind: 'arrival',
      tick: 0,
      via: 'start',
    });
  } finally {
    await request.dispose();
  }
});

test('keeps a started Score paused during Explore edits through Studio, REST and MCP', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const graph = createStudioExploreExample('queue');
  graph.diagram.name = 'Explore during paused playback';
  const project = getStudioProject(graph)!;
  const [load] = project.exploreControls!;
  const scene = { id: randomUUID(), name: 'Checkout', frameCount: 30 };
  const marker = { id: randomUUID(), sceneId: scene.id, name: 'Opening', frame: 0 };
  const cueId = randomUUID();
  const step = {
    id: randomUUID(),
    title: 'Pause at opening',
    instruction: 'Adjust offered load.',
    nodeIds: [],
    edgeIds: [],
    score: { markerId: marker.id, mode: 'continue' as const },
    pauseForExperiment: true,
    exploreControlIds: [load.id],
  };
  const envelope: StudioEnvelope = {
    format: 'visual-nerve-studio',
    formatVersion: 1,
    graph: withStudioProject(graph, {
      ...project,
      scenes: [scene],
      markers: [marker],
      cues: [
        { id: cueId, sceneId: scene.id, frame: 1, action: { kind: 'wait', signal: 'continue' } },
      ],
      tempoPoints: [{ id: randomUUID(), sceneId: scene.id, frame: 0, rate: 4 }],
      explainSteps: [step],
    }),
  };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'explore-during-paused-playback.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const diagramId = graph.diagram.id;
    const studio = `/diagrams/${diagramId}/studio`;
    const player = page.getByRole('region', { name: 'Diagram player', exact: true });
    const experimentPaused = player.getByText('Experiment paused', { exact: true });
    const saved = await rest<StudioDocument>(studio);
    expect(
      await rest('/presentation/open', 'POST', { diagramId, source: 'explain', stepId: step.id }),
    ).toMatchObject({
      status: 'paused',
      explainStepId: step.id,
    });
    await expect(experimentPaused).toBeVisible();
    const { activeRunId } = await rest<StudioDocument>(studio);
    expect(activeRunId).toBeDefined();
    const run = `${studio}/runs/${activeRunId}`;
    const controls = `${run}/controls`;
    const read = () => rest<Run>(run);
    const initial = (await read()).state!;
    expect(initial).toMatchObject({
      status: 'paused',
      tick: 0,
      score: {
        started: true,
        position: { sceneId: scene.id, frame: 0 },
        nextBoundaryTick: 25,
        waits: [],
      },
    });
    for (const [index, send] of [
      rest,
      mcp,
      undefined,
      rest,
      mcp,
      undefined,
      rest,
      mcp,
      undefined,
    ].entries()) {
      const value = index % 2 === 0 ? 5400 : 3600;
      const tick = (index + 1) * 3;
      const intent = { kind: 'explore-set', controlId: load.id, value };
      if (send) {
        await send(controls, 'POST', intent);
      } else {
        await player
          .getByRole('spinbutton', { name: 'Offered load value', exact: true })
          .fill(String(value));
        await player.getByRole('button', { name: 'Apply Offered load', exact: true }).click();
      }
      await expect
        .poll(async () => (await read()).state?.inputs.at(-1))
        .toMatchObject({
          tick,
          sequence: index + 1,
          intent,
        });
      const paused = (await read()).state!;
      expect(paused).toMatchObject({
        status: 'paused',
        tick,
        explore: { values: { [load.id]: value } },
      });
      expect(paused.score).toEqual({ ...initial.score, nextBoundaryTick: tick + 25 });
      expect(paused.trace).toEqual(initial.trace);
      await expect(experimentPaused).toBeVisible();
    }
    const paused = (await read()).state!;
    expect(paused.tick).toBe(27);
    for (const send of [rest, mcp]) {
      expect((await send<Run>(controls, 'POST', { kind: 'replay' })).state).toEqual(paused);
    }

    await rest(controls, 'POST', { kind: 'play' });
    await expect
      .poll(async () => (await read()).state?.score.waits)
      .toMatchObject([{ cueId, signal: 'continue' }]);
    const played = await mcp<Run>(controls, 'POST', { kind: 'pause' });
    expect(played.state?.trace.slice(initial.trace.length)).toMatchObject([
      { kind: 'arrival', tick: 52, via: 'automatic', position: { sceneId: scene.id, frame: 1 } },
      { kind: 'cue', tick: 52, cueId },
    ]);
    expect((await mcp<Run>(controls, 'POST', { kind: 'replay' })).state).toEqual(played.state);
    expect((await rest<StudioDocument>(studio)).baseVersion).toBe(saved.baseVersion);
  } finally {
    await request.dispose();
  }
});

test('keeps Stage physics paused while applying Explore values through Studio, REST and MCP', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const graph = createStudioExploreExample('queue');
  graph.diagram.name = 'Physics during paused experiment';
  const [load] = getStudioProject(graph)!.exploreControls!;
  const project = getStudioProject(createStudioPhysicsExample('bounce'))!;
  delete project.behaviorInstances;
  const [scene] = project.scenes;
  const ball = project.sprites.find(({ name }) => name === 'Ball')!;
  const body = project.bodies!.find(({ id }) => id === ball.bodyId)!;
  if (body.type !== 'dynamic') throw new Error('The Stage example requires a dynamic ball.');
  body.velocity.xMps = 12;
  const marker = { id: randomUUID(), sceneId: scene.id, name: 'Opening', frame: 0 };
  const step = {
    id: randomUUID(),
    title: 'Pause at moving ball',
    instruction: 'Adjust offered load.',
    nodeIds: [],
    edgeIds: [],
    score: { markerId: marker.id, mode: 'continue' as const },
    pauseForExperiment: true,
    exploreControlIds: [load.id],
  };
  const envelope: StudioEnvelope = {
    format: 'visual-nerve-studio',
    formatVersion: 1,
    graph: withStudioProject(graph, {
      ...project,
      markers: [marker],
      cues: [],
      exploreControls: [load],
      explainSteps: [step],
    }),
  };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'explore-during-paused-physics.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const diagramId = graph.diagram.id;
    const studio = `/diagrams/${diagramId}/studio`;
    const player = page.getByRole('region', { name: 'Diagram player', exact: true });
    const experimentPaused = player.getByText('Experiment paused', { exact: true });
    const stageBall = page.locator(
      `.studio-dock-stage .studio-stage-sprite[data-sprite-id="${ball.id}"]`,
    );
    const stageLeft = () =>
      stageBall.evaluate((element: HTMLElement) => Number.parseFloat(element.style.left));
    expect(
      await mcp('/presentation/open', 'POST', { diagramId, source: 'explain', stepId: step.id }),
    ).toMatchObject({
      status: 'paused',
      explainStepId: step.id,
    });
    await expect(experimentPaused).toBeVisible();
    await expect(stageBall).toBeVisible();
    const authoredLeft = await stageLeft();
    const { activeRunId } = await rest<StudioDocument>(studio);
    expect(activeRunId).toBeDefined();
    const run = `${studio}/runs/${activeRunId}`;
    const controls = `${run}/controls`;
    const read = () => rest<Run>(run);
    const initial = (await read()).state!;
    expect(initial).toMatchObject({
      status: 'paused',
      tick: 0,
      physics: { tick: 0, commands: [] },
    });
    const impulse = (x: number) => ({
      kind: 'physics-command',
      command: { kind: 'impulse', bodyId: body.id, x, y: 0 },
    });
    const first = await rest<Run>(controls, 'POST', impulse(1));
    expect(first.acceptedPhysicsTick).toBe(50);
    for (let index = 1; index <= 17; index++) {
      const value = index % 2 === 0 ? 3600 : 5400;
      const intent = { kind: 'explore-set', controlId: load.id, value };
      if (index % 3 === 0 || index === 17) {
        await player
          .getByRole('spinbutton', { name: 'Offered load value', exact: true })
          .fill(String(value));
        await player.getByRole('button', { name: 'Apply Offered load', exact: true }).click();
      } else {
        const send = index % 3 === 1 ? rest : mcp;
        await send(controls, 'POST', intent);
      }
      await expect.poll(async () => (await read()).state?.explore?.changes.length).toBe(index);
    }
    await expect(experimentPaused).toBeVisible();
    expect(await stageLeft()).toBe(authoredLeft);
    const second = await mcp<Run>(controls, 'POST', impulse(2));
    expect(second.acceptedPhysicsTick).toBe(50);
    const paused = (await read()).state!;
    expect(paused).toMatchObject({
      status: 'paused',
      tick: 51,
      pendingInputs: 2,
      trace: initial.trace,
    });
    expect(paused.physics).toEqual(initial.physics);
    expect((await mcp<Run>(run)).state).toEqual(paused);
    expect((await rest<Run>(controls, 'POST', { kind: 'replay' })).state).toEqual(paused);

    await rest(controls, 'POST', { kind: 'play' });
    await expect.poll(async () => (await read()).state?.physics?.commands.length).toBe(2);
    const played = await mcp<Run>(controls, 'POST', { kind: 'pause' });
    expect(played.state?.physics?.commands).toMatchObject(
      [1, 2].map((x) => ({ tick: 101, command: impulse(x).command })),
    );
    expect(played.state?.inputs.slice(-2)).toMatchObject(
      [1, 2].map((x) => ({ tick: 101, intent: impulse(x) })),
    );
    await expect.poll(stageLeft).toBeGreaterThan(authoredLeft);
    expect((await mcp<Run>(controls, 'POST', { kind: 'replay' })).state).toEqual(played.state);
    const reset = await rest<Run>(controls, 'POST', { kind: 'reset' });
    expect(reset.state).toMatchObject({
      status: 'paused',
      tick: 0,
      pendingInputs: 0,
      inputs: [],
      score: { started: false },
    });
    expect(reset.state?.physics).toEqual(initial.physics);
  } finally {
    await request.dispose();
  }
});

test('replays a markerless redundancy run exactly through REST and MCP', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const diagram = await mcp<Diagram>(
      '/diagrams',
      'POST',
      { template: 'studio-redundancy', name: 'Network redundancy replay' },
      201,
    );
    const graphPath = `/diagrams/${diagram.id}`;
    const studio = `${graphPath}/studio`;
    const saved = await rest<Graph>(graphPath);
    const document = await mcp<StudioDocument>(studio);
    const project = document.project!;
    expect(project.scenes).toEqual([]);
    expect(project.markers ?? []).toEqual([]);
    const primary = project.exploreControls!.find(({ label }) => label === 'Primary route')!;
    const reserve = project.exploreControls!.find(({ label }) => label === 'Reserve route')!;
    if (primary.target.kind !== 'edge-enabled' || reserve.target.kind !== 'edge-enabled')
      throw new Error('The redundancy example requires two route switches.');
    const primaryEdge = primary.target.edgeId;
    const reserveEdge = reserve.target.edgeId;
    const edgeState = (primaryOpen: boolean, reserveOpen: boolean) => ({
      [primaryEdge]: primaryOpen,
      [reserveEdge]: reserveOpen,
    });
    const options = { baseVersion: document.baseVersion, seed: 42, durationSeconds: 30 };
    const started = await rest<Run>(`${studio}/runs`, 'POST', options, 201);
    const path = `${studio}/runs/${started.id}`;
    const controls = `${path}/controls`;
    const read = () => rest<Run>(path);
    await expect.poll(read).toMatchObject({
      status: 'paused',
      state: { tick: 0, inputs: [], explore: { edgeEnabled: edgeState(true, true) } },
    });
    const initial = (await read()).state!;

    const routedAfter = (state: StudioRunState | undefined, edgeId: string, tick = 0) =>
      state?.model.events.some(
        (event) =>
          event.type === 'PARTICLE_ROUTED' &&
          event.edgeId === edgeId &&
          event.timeSeconds > tick / studioScoreTicksPerSecond,
      );
    await mcp(controls, 'POST', { kind: 'play' });
    await expect.poll(async () => routedAfter((await read()).state, primaryEdge)).toBe(true);
    const closePrimary = { kind: 'explore-set', controlId: primary.id, value: false } as const;
    const closeReserve = { kind: 'explore-set', controlId: reserve.id, value: false } as const;
    const reopenReserve = { ...closeReserve, value: true } as const;
    await rest(controls, 'POST', closePrimary);
    await expect
      .poll(async () => {
        const { state } = await read();
        const input = state?.inputs[0];
        return input && routedAfter(state, reserveEdge, input.tick);
      })
      .toBe(true);
    await mcp(controls, 'POST', closeReserve);
    await expect
      .poll(read)
      .toMatchObject({ state: { explore: { edgeEnabled: edgeState(false, false) } } });
    await expect
      .poll(async () => (await read()).state?.model.metrics.failed ?? 0)
      .toBeGreaterThan(0);

    await rest(controls, 'POST', { kind: 'pause' });
    await expect.poll(async () => (await read()).status).toBe('paused');
    const closedTick = (await read()).state!.tick;
    await mcp(controls, 'POST', reopenReserve);
    await expect.poll(read).toMatchObject({
      status: 'paused',
      state: {
        pendingInputs: 0,
        explore: { edgeEnabled: edgeState(false, true), pendingValues: {} },
      },
    });
    const paused = await mcp<Run>(path);
    expect(await read()).toEqual(paused);
    const state = paused.state!;
    const intents = [closePrimary, closeReserve, reopenReserve];
    expect(state.inputs).toEqual(
      intents.map((intent, index) => ({ tick: expect.any(Number), sequence: index + 1, intent })),
    );
    expect(state.explore!.changes).toEqual(
      intents.map(({ controlId, value }, index) => ({
        tick: state.inputs[index].tick,
        sequence: index + 1,
        source: 'user',
        controlId,
        value,
      })),
    );
    expect(state.inputs[0].tick).toBeLessThan(state.inputs[1].tick);
    expect(state.inputs[1].tick).toBeLessThan(state.inputs[2].tick);
    expect(state.tick).toBe(state.inputs[2].tick);
    expect(state.tick).toBeGreaterThan(closedTick);
    expect(state.model.metrics.completed).toBeGreaterThan(0);
    expect(state.model.metrics.failed).toBeGreaterThan(0);
    expect(state.model.metrics.queue.current).toBe(0);

    for (const send of [rest, mcp]) {
      const verified = await send<Run>(controls, 'POST', { kind: 'replay' });
      expect(verified).toEqual({
        ...paused,
        snapshotId: expect.any(Number),
        lastReplay: { version: 1, tick: state.tick, inputCount: 3, commandCount: 5 },
      });
      expect(verified.snapshotId).toBeGreaterThan(paused.snapshotId!);
      expect(await read()).toEqual(verified);
      expect(await mcp<Run>(path)).toEqual(verified);
    }

    await mcp(controls, 'POST', { kind: 'play' });
    await expect
      .poll(async () => routedAfter((await read()).state, reserveEdge, state.tick))
      .toBe(true);
    await expect
      .poll(async () => (await read()).state?.model.metrics.completed ?? 0)
      .toBeGreaterThan(state.model.metrics.completed);
    await rest(controls, 'POST', { kind: 'pause' });
    await expect.poll(async () => (await read()).status).toBe('paused');
    expect((await read()).state?.inputs).toEqual(state.inputs);
    await mcp(controls, 'POST', { kind: 'reset' });
    await expect.poll(async () => (await read()).state).toEqual(initial);
    expect(await read()).not.toHaveProperty('lastReplay');
    await rest(controls, 'POST', { kind: 'stop' });
    expect((await mcp<StudioDocument>(studio)).activeRunId).toBeUndefined();
    expect(await rest<Graph>(graphPath)).toEqual(saved);
    expect(await mcp<Graph>(graphPath)).toEqual(saved);
  } finally {
    await request.dispose();
  }
});

test('authors markerless redundancy from an ordinary diagram through the bridge', async ({
  page,
  playwright,
}) => {
  test.setTimeout(120_000);
  const bridge = new URL(bridgeOrigin!);
  const title = 'Redundancy from MCP';
  const options = { seed: 42, durationSeconds: 8 };
  // Use the example's model and controls as authored input, with portable aliases on the wire.
  const example = createStudioExploreExample('redundancy');
  const submittedModel = remapSimulationModel(
    { ...example.simulation!, defaults: options },
    new Map(example.nodes.map(({ id, externalId }) => [id, externalId!])),
    new Map(example.edges.map(({ id, externalId }) => [id, externalId!])),
  );
  await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    expect(await mcp<Diagram[]>('/diagrams')).toEqual([]);
    const diagram = await mcp<Diagram>(
      '/diagrams',
      'POST',
      { type: 'process-simulator', name: title },
      201,
    );
    const graphPath = `/diagrams/${diagram.id}`;
    const modelPath = `${graphPath}/simulation`;
    const studio = `${graphPath}/studio`;
    const commits = `${studio}/commands`;
    const runs = `${studio}/runs`;
    expect(diagram.metadata.studioTemplate).toBeUndefined();
    expect((await rest<StudioDocument>(studio)).project).toBeNull();
    const installed = await mcp<Graph>(modelPath, 'PUT', {
      baseVersion: diagram.version,
      model: submittedModel,
    });
    const model = installed.simulation!;
    const arrivals = installed.nodes.find(({ externalId }) => externalId === 'arrivals')!.id;
    const primaryEdge = installed.edges.find(
      ({ externalId }) => externalId === 'primary-route',
    )!.id;
    const reserveEdge = installed.edges.find(
      ({ externalId }) => externalId === 'reserve-route',
    )!.id;
    const router = model.nodes.find((node) => node.type === 'router');
    if (router?.type !== 'router') throw new Error('The saved model has no router.');
    expect(router.router).toEqual({
      mode: 'first-match',
      rules: [{ edgeId: primaryEdge }],
      fallbackEdgeId: reserveEdge,
    });
    for (const id of [arrivals, primaryEdge, reserveEdge, router.id]) {
      expect(id).toMatch(/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i);
    }
    expect(await rest(modelPath)).toEqual(model);
    const [load, primary, reserve] = getStudioProject(example)!.exploreControls!.map(
      (control, index): StudioExploreControl => ({
        ...control,
        target:
          index === 0
            ? { kind: 'source-rate', nodeId: arrivals }
            : { kind: 'edge-enabled', edgeId: index === 1 ? primaryEdge : reserveEdge },
      }),
    );
    const empty = await mcp<StudioDocument>(studio);
    expect(empty).toMatchObject({ baseVersion: installed.diagram.version, project: null });
    const batch = {
      baseVersion: empty.baseVersion,
      actions: [load, primary, reserve].map((control) => ({
        type: 'exploreControl.upsert',
        control,
      })),
    };
    expect(await rest(`${commits}/validate`, 'POST', batch)).toEqual({
      diagramId: diagram.id,
      baseVersion: empty.baseVersion,
      actionCount: 3,
    });
    expect(await mcp(studio)).toEqual(empty);
    const { operationId } = await mcp<{ operationId: string }>('/operations', 'POST', {}, 201);
    const savedBatch = await mcp<AuthoringResult>(commits, 'POST', batch, 200, operationId);
    expect(savedBatch.results).toHaveLength(3);
    expect(await rest(commits, 'POST', batch, 200, operationId)).toEqual(savedBatch);
    expect(await mcp<StudioDocument>(studio)).toMatchObject({
      project: { scenes: [], exploreControls: [load, primary, reserve] },
      definitions: [],
    });

    await page.getByRole('button', { name: title, exact: true }).click();
    await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
    const mode = page.getByRole('group', { name: 'Studio mode', exact: true });
    await mode.getByRole('button', { name: 'Explore', exact: true }).click();
    const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
    await inspector.getByText('Edit Explore controls', { exact: true }).click();
    const editor = inspector.getByRole('region', { name: 'Explore authoring', exact: true });
    await editor
      .getByRole('combobox', { name: 'Explore control', exact: true })
      .selectOption(load.id);
    const editedLoad = { ...load, label: 'Traffic demand' };
    await editor.getByLabel('Control label', { exact: true }).fill(editedLoad.label);
    await editor.getByRole('button', { name: 'Save control', exact: true }).click();
    await expect
      .poll(async () => (await rest<StudioDocument>(studio)).project?.exploreControls)
      .toEqual([editedLoad, primary, reserve]);
    await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
    const controls = inspector.getByRole('region', { name: 'Explore controls', exact: true });
    const play = inspector.getByRole('button', { name: 'Play Explore', exact: true });
    const stop = inspector.getByRole('button', { name: 'Stop Explore', exact: true });
    const route = (label: string, area = controls) =>
      area.getByRole('checkbox', { name: label, exact: true });
    const charts = page.getByRole('region', { name: 'Charts Explore readout', exact: true });
    const lastRoute = (label: string) => charts.getByText(`Last route: ${label}`, { exact: true });
    const currentRun = async () => (await rest<StudioDocument>(studio)).activeRunId;
    const saved = await rest<Graph>(graphPath);
    const start = { ...options, baseVersion: saved.diagram.version };
    const closePrimary = { kind: 'explore-set', controlId: primary.id, value: false };
    const closeReserve = { kind: 'explore-set', controlId: reserve.id, value: false };
    const openReserve = { ...closeReserve, value: true };

    await play.click();
    await expect.poll(currentRun).toBeDefined();
    const liveRunId = (await currentRun())!;
    const read = () => rest<Run>(`${runs}/${liveRunId}`);
    await expect(lastRoute(primary.label)).toBeVisible();
    await route(primary.label).click();
    await expect(lastRoute(reserve.label)).toBeVisible();
    await route(reserve.label).click();
    await expect(lastRoute('No open route')).toBeVisible();
    await expect
      .poll(async () => (await read()).state?.model.metrics.failed ?? 0)
      .toBeGreaterThan(0);
    const outage = (await read()).state!;
    await route(reserve.label).click();
    await expect(lastRoute(reserve.label)).toBeVisible();
    await expect
      .poll(async () => (await read()).state?.model.metrics.completed ?? 0)
      .toBeGreaterThan(outage.model.metrics.completed);
    const recovered = (await read()).state!;
    expect(recovered.inputs).toEqual(
      [closePrimary, closeReserve, openReserve].map((intent, index) => ({
        intent,
        sequence: index + 1,
        tick: expect.any(Number),
      })),
    );
    await stop.click();
    await expect.poll(currentRun).toBeUndefined();

    // At rest every Explore input advances to its one-millisecond boundary and pauses again.
    // Repeat the same tape before Play to compare the complete worker result at the same horizon.
    const tape = [
      { kind: 'explore-set', controlId: load.id, value: 5400 },
      closePrimary,
      closeReserve,
      openReserve,
    ];
    const expectedInputs = tape.map((intent, index) => ({
      intent,
      sequence: index + 1,
      tick: (index * studioScoreTicksPerSecond) / 1000,
    }));
    const uiInput = async (index: number, area = controls) => {
      if (index === 0) {
        const numeric = area.getByRole('article', { name: editedLoad.label, exact: true });
        await numeric.getByRole('spinbutton').fill('5400');
        await numeric
          .getByRole('button', { name: `Apply ${editedLoad.label}`, exact: true })
          .click();
      } else {
        await route(index === 1 ? primary.label : reserve.label, area).click();
      }
    };
    const completedRuns: StudioRunState[] = [];
    for (const host of ['ui', 'rest', 'mcp'] as const) {
      const send = host === 'mcp' ? mcp : rest;
      let runId: string;
      if (host === 'ui') {
        await uiInput(0);
        await expect.poll(currentRun).toBeDefined();
        runId = (await currentRun())!;
      } else {
        runId = (await send<Run>(runs, 'POST', start, 201)).id;
      }
      const path = `${runs}/${runId}`;
      const control = `${path}/controls`;
      const readRun = () => send<Run>(path);
      for (const [index, intent] of tape.entries()) {
        if (host !== 'ui') await send(control, 'POST', intent);
        else if (index > 0) await uiInput(index);
        await expect.poll(readRun).toMatchObject({
          ...start,
          status: 'paused',
          state: { tick: expectedInputs[index].tick, inputs: expectedInputs.slice(0, index + 1) },
        });
      }
      if (host === 'ui') await play.click();
      else await send(control, 'POST', { kind: 'play' });
      await expect
        .poll(async () => (await readRun()).status, { timeout: 15_000 })
        .toBe('completed');
      completedRuns.push((await readRun()).state!);
      if (host === 'ui') await stop.click();
      else await send(control, 'POST', { kind: 'stop' });
      await expect.poll(currentRun).toBeUndefined();
    }
    const [ui, restRun, mcpRun] = completedRuns;
    expect(restRun).toEqual(ui);
    expect(mcpRun).toEqual(ui);
    expect(ui.tick).toBe(options.durationSeconds * studioScoreTicksPerSecond);
    expect(ui.inputs).toEqual(expectedInputs);
    expect(ui.model.metrics).toMatchObject({ failed: 0, completed: expect.any(Number) });
    expect(ui.model.metrics.completed).toBeGreaterThan(0);
    const chosenEdges = ui.model.events
      .filter(({ type, nodeId }) => type === 'PARTICLE_ROUTED' && nodeId === router.id)
      .map(({ edgeId }) => edgeId);
    expect([...new Set(chosenEdges)]).toEqual([reserveEdge]);
    expect(await mcp<Graph>(graphPath)).toEqual(saved);

    await page.context().addInitScript(() => {
      const observed = window as Window & { redundancyState?: StudioRunState };
      window.Worker = class extends window.Worker {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);
          this.addEventListener('message', ({ data }: MessageEvent<StudioWorkerUpdate>) => {
            if (data.kind === 'studio-state') observed.redundancyState = data.state;
          });
        }
      };
    });
    const dialog = await openExport(page);
    for (const { label } of [editedLoad, primary, reserve]) {
      await dialog.getByRole('checkbox', { name: label, exact: true }).check();
    }
    const contents = await review(dialog);
    await expect(contents.getByText(/^Seed 42 · 8 s\b/)).toBeVisible();
    const { tab, player } = await preview(page.context(), dialog, title);
    try {
      const audience = player.getByRole('region', { name: 'Explore controls', exact: true });
      const readPlayer = () =>
        tab.evaluate(
          () => (window as Window & { redundancyState?: StudioRunState }).redundancyState,
        );
      for (const [index, boundary] of expectedInputs.entries()) {
        await uiInput(index, audience);
        await expect.poll(readPlayer).toMatchObject({
          status: 'paused',
          tick: boundary.tick,
          inputs: expectedInputs.slice(0, index + 1),
        });
      }
      await player.getByRole('button', { name: 'Play', exact: true }).click();
      await expect(player.getByLabel('Playback status', { exact: true })).toHaveText('Completed', {
        timeout: 15_000,
      });
      expect(await readPlayer()).toEqual(ui);
      const audienceCharts = player.getByRole('region', {
        name: 'Charts Explore readout',
        exact: true,
      });
      await expect(
        audienceCharts.getByText('Last route: Reserve route', { exact: true }),
      ).toBeVisible();
      await expect(
        audienceCharts.getByText(`Delivered: ${ui.model.metrics.completed}`, { exact: true }),
      ).toBeVisible();
    } finally {
      await tab.close();
    }
  } finally {
    await request.dispose();
  }
});

test('seeks across scenes and spans without advancing live physics or the model', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  const envelope = JSON.parse(await readFile(queue, 'utf8')) as StudioEnvelope;
  const project = getStudioProject(createStudioPhysicsExample('bounce'))!;
  const [liveScene] = project.scenes;
  const previewScene = { id: randomUUID(), name: 'Inspect the scene', frameCount: 30 };
  const channel = { id: randomUUID(), sceneId: previewScene.id, name: 'Inspection labels' };
  const [early, late] = project.sprites
    .slice(0, 2)
    .map((sprite) => ({ ...sprite, id: randomUUID() }));
  const ball = project.sprites.find(({ name }) => name === 'Ball')!;
  const body = project.bodies!.find(({ type }) => type === 'dynamic')!;
  body.restitution = 0;
  delete project.behaviorInstances;
  project.scenes.push(previewScene);
  project.channels.push(channel);
  project.sprites.push(early, late);
  project.spans.push(
    { id: randomUUID(), spriteId: early.id, channelId: channel.id, firstFrame: 0, endFrame: 10 },
    { id: randomUUID(), spriteId: late.id, channelId: channel.id, firstFrame: 10, endFrame: 30 },
  );
  const marker = {
    id: randomUUID(),
    sceneId: previewScene.id,
    frame: 12,
    name: 'Inspect the second span',
  };
  project.markers = [marker];
  project.cues = [
    {
      id: randomUUID(),
      sceneId: liveScene.id,
      frame: 12,
      action: { kind: 'wait', signal: 'live' },
    },
    ...[2, marker.frame].map((frame) => ({
      id: randomUUID(),
      sceneId: previewScene.id,
      frame,
      action: { kind: 'wait' as const, signal: `inspection-${frame}` },
    })),
  ];
  envelope.graph.diagram.name = 'Studio · Physics seek';
  envelope.graph = withStudioProject(envelope.graph, project);

  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'physics-seek.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: envelope.graph.diagram.name, level: 1 }),
  ).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${envelope.graph.diagram.id}/studio`;
    const saved = await rest<StudioDocument>(studio);
    const start = { baseVersion: saved.baseVersion, seed: 42, durationSeconds: 8 };
    const started = await rest<Run>(`${studio}/runs`, 'POST', start, 201);
    const path = `${studio}/runs/${started.id}`;
    const controls = `${path}/controls`;
    const read = () => mcp<Run>(path);
    const score = page.getByRole('region', { name: 'Score controls', exact: true });
    const play = score.getByRole('button', { name: 'Play', exact: true });
    const stage = page.locator('.studio-dock-stage .studio-stage');
    const sprite = (id: string) => stage.locator(`[data-sprite-id="${id}"]`);
    const livePosition = { sceneId: liveScene.id, frame: 12 };

    await play.click();
    await expect
      .poll(async () => (await read()).state)
      .toMatchObject({
        status: 'running',
        score: { position: livePosition, waits: [expect.objectContaining({ signal: 'live' })] },
        physics: { contacts: expect.arrayContaining([expect.objectContaining({ kind: 'begin' })]) },
      });
    await expect(sprite(ball.id)).toBeVisible();

    const seek = async (frame: number) => {
      await score.getByLabel('Preview frame', { exact: true }).fill(String(frame));
      await score.getByRole('button', { name: 'Preview', exact: true }).click();
      await expect(
        score.getByText(`Previewing ${previewScene.name}, frame ${frame}`),
      ).toBeVisible();
      const { preview, ...live } = (await read()).state!;
      expect(preview?.position).toEqual({ sceneId: previewScene.id, frame });
      return live;
    };
    await score.getByLabel('Preview scene', { exact: true }).selectOption(previewScene.id);
    const frozen = await seek(2);
    expect(frozen).toMatchObject({
      status: 'paused',
      score: { position: livePosition },
      inputs: [],
    });
    expect(frozen.tick).toBeGreaterThan(0);
    expect(frozen.model.metrics.completed).toBeGreaterThan(0);
    expect(frozen.physics!.contacts.map(({ kind }) => kind)).toContain('begin');
    expect(frozen.physics!.contacts.map(({ kind }) => kind)).not.toContain('end');
    expect(frozen.trace.every(({ position }) => position.sceneId === liveScene.id)).toBe(true);
    await expect(sprite(early.id)).toBeVisible();
    await expect(sprite(late.id)).toHaveCount(0);
    await expect(sprite(ball.id)).toHaveCount(0);

    expect(await seek(marker.frame)).toEqual(frozen);
    await expect(sprite(early.id)).toHaveCount(0);
    await expect(sprite(late.id)).toBeVisible();
    await expect(play).toBeDisabled();

    await score.getByRole('button', { name: 'Return to live Score', exact: true }).click();
    await expect.poll(async () => (await rest<Run>(path)).state).toEqual(frozen);
    await expect(sprite(ball.id)).toBeVisible();
    await expect(sprite(late.id)).toHaveCount(0);
    await play.click();
    await expect
      .poll(async () => (await read()).state?.model.metrics.completed)
      .toBeGreaterThan(frozen.model.metrics.completed);
    const resumed = (await read()).state!;
    expect(resumed.physics!.tick).toBeGreaterThan(frozen.physics!.tick);
    expect(resumed.physics!.contacts).toEqual(frozen.physics!.contacts);
    expect(resumed.score).toEqual(frozen.score);
    expect(resumed.trace).toEqual(frozen.trace);
    expect(resumed.inputs).toEqual(frozen.inputs);
    expect((await rest<StudioDocument>(studio)).project).toEqual(saved.project);

    await rest(controls, 'POST', { kind: 'stop' });
    const explicit = await mcp<Run>(
      `${studio}/runs`,
      'POST',
      { ...start, start: { markerId: marker.id } },
      201,
    );
    const explicitPath = `${studio}/runs/${explicit.id}`;
    await expect
      .poll(() => rest<Run>(explicitPath))
      .toMatchObject({
        status: 'paused',
        state: {
          tick: 0,
          score: { started: false, position: { sceneId: previewScene.id, frame: marker.frame } },
        },
      });
    await mcp(`${explicitPath}/controls`, 'POST', { kind: 'stop' });
  } finally {
    await request.dispose();
  }
});

test('REST and MCP replace the exact paused Score preview once with independent saved scenarios', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const { envelope, scenarioId, workId } = await tempoScoreFixture();
  envelope.graph.diagram.name = 'Studio · Replace live preview';
  envelope.graph.simulation!.defaults.durationSeconds = 30;
  const project = getStudioProject(createStudioPhysicsExample('impulse'))!;
  delete project.behaviorInstances;
  const scene = { id: randomUUID(), name: 'Compare scenario', frameCount: 60 };
  const position = { sceneId: scene.id, frame: 13 };
  project.scenes.push(scene);
  const marker = { id: randomUUID(), name: 'Compare marker', ...position };
  project.markers = [marker];
  const wait = (sceneId: string, frame: number, signal: string) => ({
    id: randomUUID(),
    sceneId,
    frame,
    action: { kind: 'wait' as const, signal },
  });
  const startCue = wait(scene.id, position.frame, 'wait-after-replacing');
  project.cues = [
    wait(project.scenes[0].id, 6, 'wait-in-old-run'),
    wait(scene.id, 3, 'skip-before-replacing'),
    startCue,
  ];
  const lightBodyId = project.sprites.find(({ name }) => name === 'Light ball')!.bodyId!;
  const physicsScenario = {
    id: randomUUID(),
    name: 'Light ball only',
    initialBodyIds: [lightBodyId],
  };
  project.physicsScenarios = [physicsScenario];
  envelope.graph = withStudioProject(envelope.graph, project);

  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'replace-preview-with-variants.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: envelope.graph.diagram.name, level: 1 }),
  ).toBeVisible();
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  const control = (name: string) => score.getByRole('button', { name, exact: true });
  await control('Play').click();
  await expect(score.getByText('Live frame 6', { exact: true })).toBeVisible();
  await control('Pause').click();
  await score.getByLabel('Preview scene', { exact: true }).selectOption(scene.id);
  await score.getByLabel('Preview frame', { exact: true }).fill(String(position.frame));
  await control('Preview').click();
  await expect(
    score.getByText(`Previewing ${scene.name}, frame ${position.frame}`, { exact: true }),
  ).toBeVisible();

  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const graphPath = `/diagrams/${envelope.graph.diagram.id}`;
    const studio = `${graphPath}/studio`;
    const runs = `${studio}/runs`;
    const reserve = () => rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    await bridgeAccess(page, request, 'read', bridge);
    const before = await rest<StudioDocument>(studio);
    expect(before.capabilities.replacePreview).toBe(true);
    expect(before.capabilities).toMatchObject({ replacePreview: true });
    expect(before.activeRunId).toBeTruthy();
    const old = `${runs}/${before.activeRunId}`;
    const saved = await rest<Graph>(graphPath);
    const preview = await rest<Run>(old);
    expect(preview).toMatchObject({
      status: 'paused',
      snapshotId: expect.any(Number),
      state: {
        score: { position: { sceneId: project.scenes[0].id, frame: 6 } },
        preview: { position },
      },
    });
    expect(preview.scenarioId).toBeUndefined();
    expect(preview.physicsScenarioId).toBeUndefined();
    expect(preview.state?.model.nodes[workId].capacity).toBe(1);
    expect(preview.state?.physics?.bodies).toHaveLength(2);
    const proposal = {
      baseVersion: saved.diagram.version,
      seed: 70,
      durationSeconds: 30,
      scenarioId,
      physicsScenarioId: physicsScenario.id,
      start: position,
      replacePreview: { runId: preview.id, snapshotId: preview.snapshotId! },
    };
    await rest(runs, 'POST', proposal, 403);
    await mcp(runs, 'POST', proposal, 403);
    expect(await mcp<Run>(old)).toEqual(preview);

    await bridgeAccess(page, request, 'write');
    await readGraphAfterGrant(request, graphPath);
    const { start: _start, ...missingStart } = proposal;
    const { baseVersion: _baseVersion, ...missingVersion } = proposal;
    const { replacePreview: _replacePreview, ...ordinaryStart } = proposal;
    const invalid = [
      [422, { ...proposal, start: { markerId: marker.id } }],
      [422, missingStart],
      [
        422,
        {
          ...proposal,
          replacePreview: {
            ...proposal.replacePreview,
            snapshotId: proposal.replacePreview.snapshotId + 0.5,
          },
        },
      ],
      [428, missingVersion],
      [409, ordinaryStart],
      [409, { ...proposal, baseVersion: proposal.baseVersion - 1 }],
      [409, { ...proposal, start: { ...position, frame: position.frame + 1 } }],
      [
        409,
        {
          ...proposal,
          replacePreview: {
            ...proposal.replacePreview,
            snapshotId: proposal.replacePreview.snapshotId - 1,
          },
        },
      ],
    ] as const;
    for (const [status, payload] of invalid) {
      const error = await rest(runs, 'POST', payload, status);
      expect(await mcp(runs, 'POST', payload, status)).toEqual(error);
    }
    await mcp(
      runs,
      'POST',
      {
        ...proposal,
        replacePreview: { ...proposal.replacePreview, snapshotId: preview.snapshotId! - 1 },
      },
      409,
    );
    await rest(runs, 'POST', { ...proposal, baseVersion: proposal.baseVersion - 1 }, 409);
    expect(await rest<Run>(old)).toEqual(preview);
    expect((await rest<StudioDocument>(studio)).activeRunId).toBe(preview.id);
    expect(await rest<Graph>(graphPath)).toEqual(saved);

    await test.step('revoke Write while the replacement Worker awaits its first publication', async () => {
      const { operationId } = await reserve();
      const gate = await page.evaluateHandle(() => {
        const NativeWorker = window.Worker;
        let held = false;
        window.Worker = class extends NativeWorker {
          constructor(url: string | URL, options?: WorkerOptions) {
            super(url, options);
            if (new URL(url, location.href).pathname !== '/src/simulation/worker.ts') return;
            this.addEventListener('message', (event) => {
              if (event.data?.kind !== 'studio-state') return;
              held = true;
              event.stopImmediatePropagation();
            });
          }
        };
        return {
          held: () => held,
          restore: () => {
            window.Worker = NativeWorker;
          },
        };
      });
      const pending = request.post(`/api/v1${runs}`, {
        data: proposal,
        headers: { [operationHeader]: operationId },
      });
      void pending.catch(() => undefined);
      try {
        await expect.poll(() => gate.evaluate((control) => control.held())).toBe(true);
        expect(await rest<Run>(old)).toEqual(preview);
        await bridgeAccess(page, request, 'read');
        const rejected = await pending;
        const body = await rejected.json();
        if (rejected.status() === 403) expect(body.error).toMatch(/grant was revoked/i);
        else
          expect({ status: rejected.status(), body }).toMatchObject({
            status: 503,
            body: { code: 'OPERATION_OUTCOME_UNKNOWN', operationId, state: 'unknown' },
          });
      } finally {
        await gate.evaluate((control) => control.restore());
        await gate.dispose();
      }
      expect(await readGraphAfterGrant(request, graphPath)).toEqual(saved);
      expect((await mcp<StudioDocument>(studio)).activeRunId).toBe(preview.id);
      expect(await mcp<Run>(old)).toEqual(preview);
      await bridgeAccess(page, request, 'write');
      await readGraphAfterGrant(request, graphPath);
    });

    const { operationId } = await reserve();
    const [opened, retry] = await Promise.all([
      rest<Run>(runs, 'POST', proposal, 201, operationId),
      mcp<Run>(runs, 'POST', proposal, 201, operationId),
    ]);
    expect(opened).toEqual(retry);
    expect(opened.id).not.toBe(preview.id);
    expect(opened).toMatchObject({
      status: 'paused',
      baseVersion: proposal.baseVersion,
      seed: proposal.seed,
      durationSeconds: proposal.durationSeconds,
      scenarioId,
      physicsScenarioId: physicsScenario.id,
      state: {
        status: 'paused',
        tick: 0,
        inputs: [],
        trace: [],
        score: { started: false, position },
        model: { timeSeconds: 0, nodes: { [workId]: { capacity: 2 } } },
        physics: { tick: 0, bodies: [{ id: lightBodyId }] },
      },
    });
    expect(opened.state?.preview).toBeUndefined();
    expect(await mcp(`/operations/${operationId}`)).toMatchObject({
      state: 'succeeded',
      resultAvailable: true,
      status: 201,
      result: opened,
    });
    const current = `${runs}/${opened.id}`;
    expect(await mcp<Run>(current)).toEqual(opened);
    expect((await rest<StudioDocument>(studio)).activeRunId).toBe(opened.id);
    await rest(old, 'GET', undefined, 404);
    const { operationId: staleId } = await reserve();
    await mcp(runs, 'POST', proposal, 409, staleId);
    expect(await rest<Run>(current)).toEqual(opened);
    expect(await rest(runs, 'POST', proposal, 201, operationId)).toEqual(opened);

    await mcp(`${current}/controls`, 'POST', { kind: 'play' });
    await expect
      .poll(async () =>
        (await rest<Run>(current)).state?.trace.filter(
          ({ kind }) => kind === 'arrival' || kind === 'cue',
        ),
      )
      .toMatchObject([
        { kind: 'arrival', via: 'start', tick: 0, position },
        { kind: 'cue', cueId: startCue.id, tick: 0, position },
      ]);
    expect(await rest<Graph>(graphPath)).toEqual(saved);
    await mcp(`${current}/controls`, 'POST', { kind: 'stop' });
  } finally {
    await request.dispose();
  }
});

type StudioResetProbe = Window & { holdStudioReset?: boolean; releaseStudioReset?: () => void };

async function observeStudioReset(page: Page) {
  await page.addInitScript(() => {
    const observed = window as StudioResetProbe;
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      override postMessage(
        data: { kind?: string },
        options?: Transferable[] | StructuredSerializeOptions,
      ) {
        if (data.kind === 'studio-reset' && observed.holdStudioReset) {
          observed.holdStudioReset = false;
          observed.releaseStudioReset = () => {
            observed.releaseStudioReset = undefined;
            super.postMessage(data);
          };
          return;
        }
        if (Array.isArray(options)) super.postMessage(data, options);
        else super.postMessage(data, options);
      }
    };
  });
}

test('keeps equal Studio bottlenecks in the same order across browser locales', async ({
  browser,
  baseURL,
  playwright,
}) => {
  const envelope = JSON.parse(await readFile(queue, 'utf8')) as StudioEnvelope;
  const { graph } = envelope;
  graph.diagram.name = 'Two equally loaded queues';
  const model = graph.simulation!;
  const ids = new Map([...graph.nodes, ...graph.edges].map(({ id }) => [id, randomUUID()]));
  const copyId = (id: string) => ids.get(id)!;
  graph.nodes.push(
    ...graph.nodes.map((node) => ({
      ...node,
      id: copyId(node.id),
      y: node.y + 180,
      externalId: node.externalId ? `${node.externalId}-second` : undefined,
    })),
  );
  graph.edges.push(
    ...graph.edges.map((edge) => ({
      ...edge,
      id: copyId(edge.id),
      sourceNodeId: copyId(edge.sourceNodeId),
      targetNodeId: copyId(edge.targetNodeId),
      externalId: edge.externalId ? `${edge.externalId}-second` : undefined,
    })),
  );
  model.nodes.push(...model.nodes.map((node) => ({ ...node, id: copyId(node.id) })));
  model.edges.push(
    ...model.edges.map((edge) => ({
      ...edge,
      id: copyId(edge.id),
      sourceNodeId: copyId(edge.sourceNodeId),
      targetNodeId: copyId(edge.targetNodeId),
    })),
  );
  model.resources = [
    { id: 'personal-å', name: 'Personal Å', capacity: 1, unit: 'person' },
    { id: 'personal-z', name: 'Personal Z', capacity: 1, unit: 'person' },
  ];
  const process = { id: 'shared-flow', name: 'Shared flow' };
  model.processes = [process];
  for (const node of model.nodes) node.processId = process.id;
  model.nodes
    .filter((node) => node.type === 'work')
    .forEach((node, index) => {
      node.work = {
        ...node.work,
        capacity: 24,
        resourceRequirements: [{ resourceId: model.resources[index].id, units: 1 }],
      };
    });

  const observed: StudioRunState[] = [];
  const bridge = new URL(bridgeOrigin!);
  for (const locale of ['en-US', 'sv-SE']) {
    const context = await browser.newContext({
      baseURL,
      locale,
      ignoreHTTPSErrors: true,
      serviceWorkers: 'block',
    });
    try {
      const page = await context.newPage();
      await openWorkspace(page);
      expect(await page.evaluate(() => Intl.Collator().resolvedOptions().locale)).toBe(locale);
      await page.getByLabel('Import file', { exact: true }).setInputFiles({
        name: 'two-equal-queues.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(envelope)),
      });
      await expect(
        page.getByRole('heading', { name: graph.diagram.name, exact: true }),
      ).toBeVisible();
      const request = await playwright.request.newContext({
        baseURL: bridge.origin,
        ignoreHTTPSErrors: true,
        extraHTTPHeaders: { Origin: new URL(page.url()).origin },
      });
      try {
        const rest = client(request, 'rest');
        const mcp = client(request, 'mcp');
        await bridgeAccess(page, request, 'write', bridge);
        const studio = `/diagrams/${graph.diagram.id}/studio`;
        const { baseVersion } = await rest<StudioDocument>(studio);
        const start = await rest<Run>(
          `${studio}/runs`,
          'POST',
          { baseVersion, seed: 42, durationSeconds: 1 },
          201,
        );
        const run = `${studio}/runs/${start.id}`;
        const controls = `${run}/controls`;
        await rest(controls, 'POST', { kind: 'play' });
        await expect.poll(async () => (await mcp<Run>(run)).status).toBe('completed');
        const { state } = await mcp<Run>(run);
        for (const ranked of [
          state?.model.bottlenecks,
          state?.model.processes?.[process.id]?.bottlenecks,
        ]) {
          expect(ranked?.filter(({ kind }) => kind === 'resource')).toMatchObject([
            { id: 'personal-z', score: 21 },
            { id: 'personal-å', score: 21 },
          ]);
        }
        observed.push(state!);
        await rest(controls, 'POST', { kind: 'stop' });
      } finally {
        await request.dispose();
      }
    } finally {
      await context.close();
    }
  }
  expect(observed[0]).toEqual(observed[1]);
});

async function approveOpeningFrameScript(
  page: Page,
  definition: { id: string; name: string; source: string },
) {
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Open Code', exact: true }).click();
  const code = page.getByRole('region', { name: 'Code panel', exact: true });
  const frame = code.getByRole('region', { name: /Frame Behaviors.*Frame 0/ });
  await frame
    .getByRole('combobox', { name: 'Saved Behavior', exact: true })
    .selectOption(definition.id);
  await frame.getByRole('button', { name: 'Review saved source', exact: true }).click();
  const source = frame.getByRole('group', { name: `Review ${definition.name}`, exact: true });
  expect(await source.locator('code').textContent()).toBe(definition.source);
  await source.getByRole('button', { name: 'Allow saved source', exact: true }).click();
  await expect(source).toBeHidden();
  await code.getByRole('button', { name: 'Close Code panel', exact: true }).click();
}

test('REST and MCP switch Score effects without deleting authored cues or scripts', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { sceneId, definition } = fixture;
  const project = getStudioProject(graph)!;
  definition.name = 'Release the opening cue';
  definition.source = 'on frameEntered\n  signal score "opening"\nend';
  delete project.behaviorInstances;
  project.frameBehaviors = [
    {
      id: randomUUID(),
      definitionId: definition.id,
      sceneId,
      frame: 0,
      enabled: true,
      parameters: {},
    },
  ];
  project.tempoPoints = [{ id: randomUUID(), sceneId, frame: 0, rate: 2 }];
  project.transitionPoints = [
    { id: randomUUID(), sceneId, frame: 0, durationFrames: 4, kind: 'fadeIn' },
  ];
  const day = randomUUID(),
    night = randomUUID();
  project.cast.push(
    { id: day, name: 'Day', content: { kind: 'palette', colors: ['#ffffff', '#777777'] } },
    { id: night, name: 'Night', content: { kind: 'palette', colors: ['#253342', '#eab000'] } },
  );
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
    ignoreHTTPSErrors: bridge.protocol === 'https:',
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest'),
      mcp = client(request, 'mcp');
    const studio = '/diagrams/' + graph.diagram.id + '/studio',
      commands = studio + '/commands';
    const initial = await rest<StudioDocument>(studio);
    const type = 'scoreEffects.set';
    expect(initial.capabilities.studioScoreEffects).toBe(true);
    expect(initial.capabilities.authoringActions).toContain(type);
    expect(initial.project).not.toHaveProperty('disabledScoreEffects');
    const batch = (baseVersion: number, disabled: unknown) => ({
      baseVersion,
      actions: [{ type, disabled }],
    });
    for (const disabled of [['audio', 'audio'], ['sprites'], null]) {
      const bad = batch(initial.baseVersion, disabled);
      const failed = await mcp(commands + '/validate', 'POST', bad, 422);
      expect(await rest(commands, 'POST', bad, 422)).toEqual(failed);
    }
    expect(initial.capabilities.studioPalettes).toBe(true);
    expect(initial.capabilities.studioPaletteTransitions).toBe(true);
    const opening = {
      id: randomUUID(),
      sceneId,
      frame: 0,
      castId: night,
      betweenMs: 1500,
      fadeVia: 'white',
    };
    const point = {
      id: randomUUID(),
      sceneId,
      frame: 2,
      castId: night,
      cycle: { first: 0, last: 1, intervalFrames: 2, reverse: true },
    };
    const colors = {
      baseVersion: initial.baseVersion,
      actions: [
        { type: 'palette.set', castId: day },
        { type: 'palette.upsert', point: opening },
        { type: 'palette.upsert', point },
      ],
    };
    for (const invalid of [
      { betweenMs: 0 },
      { betweenMs: 1.2 },
      { betweenMs: 3600001 },
      { fadeFrames: 2 },
      { fadeVia: 'red' },
      { cycle: point.cycle },
    ]) {
      const bad = {
        baseVersion: initial.baseVersion,
        actions: [colors.actions[0], { type: 'palette.upsert', point: { ...opening, ...invalid } }],
      };
      expect(await mcp(commands, 'POST', bad, 422)).toEqual(
        await rest(commands + '/validate', 'POST', bad, 422),
      );
    }
    const clash = {
      ...colors,
      actions: [
        ...colors.actions,
        { type: 'palette.upsert', point: { ...point, id: randomUUID() } },
      ],
    };
    const error = await rest(commands + '/validate', 'POST', clash, 422);
    expect(JSON.stringify(error)).toContain('STUDIO_PALETTE_FRAME_IN_USE');
    expect(await mcp(commands, 'POST', clash, 422)).toEqual(error);
    await mcp(commands + '/validate', 'POST', colors);
    expect(await rest(studio)).toEqual(initial);
    const colored = await rest<AuthoringResult>(commands, 'POST', colors);
    expect(colored.results).toEqual([
      { type: 'palette.set', id: graph.diagram.id },
      { type: 'palette.upsert', id: opening.id },
      { type: 'palette.upsert', id: point.id },
    ]);
    expect((await mcp<StudioDocument>(studio)).project).toEqual({
      ...initial.project,
      paletteCastId: day,
      palettePoints: [opening, point],
    });
    const silent = await mcp<AuthoringResult>(
      commands,
      'POST',
      batch(colored.baseVersion, ['frameCode']),
    );
    const running = await rest<Run>(
      studio + '/runs',
      'POST',
      { baseVersion: silent.baseVersion, durationSeconds: 30 },
      201,
    );
    const run = studio + '/runs/' + running.id,
      controls = run + '/controls';
    await mcp(controls, 'POST', { kind: 'play' });
    await expect
      .poll(async () => (await rest<Run>(run)).state?.score.paletteWait)
      .toMatchObject({
        pointId: opening.id,
        arrivalOrdinal: 1,
        fromTick: 0,
        untilTick: 4500,
      });
    await expect
      .poll(async () => (await mcp<Run>(run)).state?.trace)
      .toContainEqual(
        expect.objectContaining({ kind: 'paletteReady', pointId: opening.id, tick: 4500 }),
      );
    const settled = (await rest<Run>(run)).state!.score;
    expect(settled.paletteWait).toBeUndefined();
    expect(settled.waits[0]?.signal).toBe('opening');
    await mcp(controls, 'POST', { kind: 'pause' });
    await rest(controls, 'POST', { kind: 'replay' });
    await expect.poll(async () => (await mcp<Run>(run)).lastReplay?.inputCount).toBe(0);
    await rest(controls, 'POST', { kind: 'stop' });
    const restoredEffects = await rest<AuthoringResult>(
      commands,
      'POST',
      batch(silent.baseVersion, []),
    );
    await rest(
      commands,
      'POST',
      { baseVersion: restoredEffects.baseVersion, actions: [{ type: 'palette.set' }] },
      422,
    );
    const clear = await mcp<AuthoringResult>(commands, 'POST', {
      baseVersion: restoredEffects.baseVersion,
      actions: [
        { type: 'palette.remove', pointId: opening.id },
        { type: 'palette.remove', pointId: point.id },
        { type: 'palette.set' },
      ],
    });
    expect((await rest<StudioDocument>(studio)).project).toEqual(initial.project);
    const all = ['cues', 'frameCode', 'tempo', 'palette', 'transition', 'audio'];
    const mute = batch(clear.baseVersion, [...all].reverse());
    await rest(commands + '/validate', 'POST', mute);
    expect((await mcp<StudioDocument>(studio)).project).toEqual(initial.project);
    const muted = await mcp<AuthoringResult>(commands, 'POST', mute);
    expect(muted.results).toEqual([{ type, id: graph.diagram.id }]);
    expect((await rest<StudioDocument>(studio)).project).toEqual({
      ...initial.project,
      disabledScoreEffects: all,
    });
    const play = async (baseVersion: number) => {
      const { id } = await rest<Run>(
        studio + '/runs',
        'POST',
        { baseVersion, durationSeconds: 30 },
        201,
      );
      const route = studio + '/runs/' + id;
      await mcp(route + '/controls', 'POST', { kind: 'play' });
      return route;
    };
    const mutedRun = await play(muted.baseVersion);
    await expect
      .poll(async () => (await rest<Run>(mutedRun)).state?.score.position.frame)
      .toBeGreaterThan(0);
    expect((await mcp<Run>(mutedRun)).state?.score.waits).toEqual([]);
    await rest(mutedRun + '/controls', 'POST', { kind: 'stop' });
    const frameOff = await rest<AuthoringResult>(
      commands,
      'POST',
      batch(muted.baseVersion, ['frameCode']),
    );
    const waitingRun = await play(frameOff.baseVersion);
    await expect
      .poll(async () => (await mcp<Run>(waitingRun)).state?.score.waits[0]?.signal)
      .toBe('opening');
    await mcp(waitingRun + '/controls', 'POST', { kind: 'stop' });
    const reset = batch(frameOff.baseVersion, []);
    await mcp(commands + '/validate', 'POST', reset);
    await rest(commands, 'POST', reset);
    const restored = await mcp<StudioDocument>(studio);
    expect(restored.project).toEqual(initial.project);
    expect(restored.definitions).toEqual(initial.definitions);
    await approveOpeningFrameScript(page, definition);
    const restoredRun = await play(restored.baseVersion);
    await expect
      .poll(async () => (await rest<Run>(restoredRun)).state?.trace)
      .toContainEqual(
        expect.objectContaining({ kind: 'signal', signal: 'opening', outcome: 'matched' }),
      );
    await rest(restoredRun + '/controls', 'POST', { kind: 'stop' });
  } finally {
    await request.dispose();
  }
});

test('REST and MCP audit timed and input waits by visit, device and reset generation', async ({
  page,
  playwright,
}) => {
  await openWorkspace(page);
  const graph = blankGraph('Observed input wait');
  const sceneId = randomUUID();
  const markers = [0, 5, 10].map((frame, index) => ({
    id: randomUUID(),
    name: 'Point ' + index,
    sceneId,
    frame,
  }));
  const envelope: StudioEnvelope = {
    format: 'visual-nerve-studio',
    formatVersion: 1,
    graph: withStudioProject(graph, {
      ...emptyStudioProject(),
      scenes: [{ id: sceneId, name: 'Opening', frameCount: 30 }],
      markers,
    }),
  };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'input.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, exact: true })).toBeVisible();
  const bridge = new URL(bridgeOrigin!);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest'),
      mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = '/diagrams/' + graph.diagram.id + '/studio';
    const commands = studio + '/commands';
    const initial = await rest<StudioDocument>(studio);
    expect(initial.capabilities.studioInputWaits).toBe(true);
    const upsert = (frame: number, action: unknown) => ({
      type: 'cue.upsert',
      cue: { id: randomUUID(), sceneId, frame, action },
    });
    const key = { kind: 'waitInput', device: 'key', markerId: markers[1].id };
    const timer = { kind: 'waitTime', durationMs: 350, markerId: markers[2].id };
    const batch = {
      baseVersion: initial.baseVersion,
      actions: [
        upsert(0, key),
        upsert(5, timer),
        upsert(10, { kind: 'waitInput', markerId: markers[0].id }),
      ],
    };
    for (const action of [
      { ...key, device: 'wheel' },
      { ...key, device: null },
      { ...timer, durationMs: 0 },
      { ...timer, durationMs: 15.5 },
      { ...timer, durationMs: 3600001 },
      { kind: 'waitTime' },
      { ...timer, device: 'key' },
    ]) {
      const bad = { ...batch, actions: [upsert(0, action)] };
      const failed = await rest(commands + '/validate', 'POST', bad, 422);
      expect(await mcp(commands, 'POST', bad, 422)).toEqual(failed);
    }
    for (const duplicate of [upsert(0, { kind: 'waitInput' }), upsert(5, timer)])
      await mcp(commands, 'POST', { ...batch, actions: [...batch.actions, duplicate] }, 422);
    await mcp(commands + '/validate', 'POST', batch);
    expect(await rest(studio)).toEqual(initial);
    const saved = await rest<AuthoringResult>(commands, 'POST', batch);
    expect((await mcp<StudioDocument>(studio)).project?.cues).toEqual(
      batch.actions.map((a) => a.cue),
    );
    const created = await mcp<Run>(
      studio + '/runs',
      'POST',
      { baseVersion: saved.baseVersion, durationSeconds: 60 },
      201,
    );
    const run = studio + '/runs/' + created.id;
    const controls = run + '/controls';
    const read = () => rest<Run>(run);
    await rest(controls, 'POST', { kind: 'play' });
    await expect.poll(async () => (await read()).state?.score.inputWait?.device).toBe('key');
    const first = await read();
    const intent = {
      kind: 'wait-input',
      device: 'key',
      arrivalOrdinal: first.state!.score.inputWait!.arrivalOrdinal,
    };
    await rest(controls, 'POST', intent, 422);
    await mcp(
      controls,
      'POST',
      { kind: 'wait-input', device: 'pointer', resetRevision: first.resetRevision },
      422,
    );
    await rest(controls, 'POST', { kind: 'reset' });
    await expect.poll(async () => (await read()).resetRevision).toBe(first.resetRevision! + 1);
    await mcp(controls, 'POST', { kind: 'play' });
    await expect.poll(async () => (await read()).state?.score.inputWait?.device).toBe('key');
    await mcp(controls, 'POST', { ...intent, resetRevision: first.resetRevision }, 409);
    const resetRevision = (await read()).resetRevision;
    const observed = { ...intent, resetRevision };
    await rest(controls, 'POST', { ...observed, device: 'wheel' }, 422);
    await mcp(controls, 'POST', { ...observed, arrivalOrdinal: 0 }, 422);
    await rest(controls, 'POST', { ...observed, device: 'pointer' });
    await expect
      .poll(async () => (await read()).state?.trace)
      .toContainEqual(
        expect.objectContaining({ kind: 'waitInput', device: 'pointer', outcome: 'ignored' }),
      );
    await mcp(controls, 'POST', observed);
    await expect.poll(async () => (await read()).state?.score.position.frame).toBe(10);
    const arrived = (await mcp<Run>(run)).state!;
    expect(arrived.trace).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'waitInput', device: 'key', outcome: 'matched' }),
        expect.objectContaining({ kind: 'arrival', via: 'input', markerId: markers[1].id }),
        expect.objectContaining({ kind: 'timeReady', cueId: batch.actions[1].cue.id }),
        expect.objectContaining({ kind: 'arrival', via: 'time', markerId: markers[2].id }),
      ]),
    );
    const start = arrived.trace.find((row) => row.kind === 'arrival' && row.via === 'input')!;
    expect(arrived.trace.find((row) => row.kind === 'timeReady')!.tick - start.tick).toBe(1050);
    await rest(controls, 'POST', observed);
    await expect
      .poll(async () => (await read()).state?.trace)
      .toContainEqual(
        expect.objectContaining({ kind: 'waitInput', device: 'key', outcome: 'ignored' }),
      );
    await rest(controls, 'POST', {
      ...observed,
      device: 'pointer',
      arrivalOrdinal: arrived.score.inputWait!.arrivalOrdinal,
    });
    await expect.poll(async () => (await read()).state?.score.position.frame).toBe(0);
    await mcp(controls, 'POST', { kind: 'pause' });
    await rest(controls, 'POST', { kind: 'replay' });
    await expect.poll(async () => (await read()).lastReplay?.inputCount).toBe(4);
    await rest(controls, 'POST', { kind: 'stop' });
  } finally {
    await request.dispose();
  }
});

test('preserves exact Score wait signal names through Studio, Script, REST and MCP', async ({
  page,
  playwright,
}) => {
  await openWorkspace(page);
  const graph = blankGraph('Exact Score wait name');
  const scene = { id: randomUUID(), name: 'Opening', frameCount: 60 };
  const signal = ' ready for review ';
  const definition = {
    id: randomUUID(),
    version: 4,
    name: 'Signal ready for review',
    source: `on frameEntered\n  signal score ${JSON.stringify(signal)}\nend`,
  };
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  const envelope: StudioEnvelope = {
    format: 'visual-nerve-studio',
    formatVersion: 1,
    graph: withStudioProject(graph, {
      ...emptyStudioProject(),
      scenes: [scene],
      channels: [{ id: randomUUID(), sceneId: scene.id, name: 'Sprites' }],
      frameBehaviors: [
        {
          id: randomUUID(),
          definitionId: definition.id,
          sceneId: scene.id,
          frame: 0,
          enabled: true,
          parameters: {},
        },
      ],
    }),
  };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'exact-score-wait-name.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, exact: true })).toBeVisible();
  const bridge = new URL(bridgeOrigin!);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const score = page.getByRole('region', { name: 'Score panel', exact: true });
    await score.getByRole('button', { name: 'Add cue at playhead', exact: true }).click();
    const cueForm = page.getByRole('dialog', { name: 'Add cue', exact: true });
    const name = cueForm.getByRole('textbox', { name: 'Signal name', exact: true });
    const add = cueForm.getByRole('button', { name: 'Add cue', exact: true });
    await name.fill('   ');
    await add.click();
    expect((await rest<StudioDocument>(studio)).project?.cues ?? []).toEqual([]);
    await expect(cueForm).toBeVisible();
    await name.fill(signal);
    await add.click();
    await expect
      .poll(async () => (await rest<StudioDocument>(studio)).project?.cues)
      .toMatchObject([{ sceneId: scene.id, frame: 0, action: { kind: 'wait', signal } }]);
    const cues = (await rest<StudioDocument>(studio)).project?.cues;
    expect((await mcp<StudioDocument>(studio)).project?.cues).toEqual(cues);

    await approveOpeningFrameScript(page, definition);
    await score.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(async () => (await rest<StudioDocument>(studio)).activeRunId).toBeDefined();
    const active = (await rest<StudioDocument>(studio)).activeRunId;
    const run = `${studio}/runs/${active}`;
    await expect
      .poll(async () => (await mcp<Run>(run)).state?.trace)
      .toContainEqual(
        expect.objectContaining({ kind: 'signal', signal, outcome: 'matched', cueId: cues![0].id }),
      );
    expect((await rest<Run>(run)).state?.score.waits).toEqual([]);
  } finally {
    await request.dispose();
  }
});

test('queues a paused Score wait signal through Studio, REST and MCP', async ({
  page,
  playwright,
}) => {
  await openWorkspace(page);
  const graph = blankGraph('Pause at a Score wait');
  const scene = { id: randomUUID(), name: 'Opening', frameCount: 60 };
  const marker = { id: randomUUID(), sceneId: scene.id, frame: 20, name: 'Approved section' };
  const cue = {
    id: randomUUID(),
    sceneId: scene.id,
    frame: 0,
    action: { kind: 'wait', signal: 'continue', markerId: marker.id },
  } as const;
  const envelope: StudioEnvelope = {
    format: 'visual-nerve-studio',
    formatVersion: 1,
    graph: withStudioProject(graph, {
      ...emptyStudioProject(),
      scenes: [scene],
      markers: [marker],
      cues: [cue],
    }),
  };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'paused-score-wait.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, exact: true })).toBeVisible();
  const bridge = new URL(bridgeOrigin!);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const score = page.getByRole('region', { name: 'Score controls', exact: true });
    const play = score.getByRole('button', { name: 'Play', exact: true });
    const pause = score.getByRole('button', { name: 'Pause', exact: true });
    const reset = score.getByRole('button', { name: 'Reset', exact: true });
    const wait = score.getByText('Waiting for continue', { exact: true });
    const send = score.getByRole('button', { name: 'Send continue signal', exact: true });
    const queuedNotice = score.getByText('1 input queued for Play', { exact: true });

    for (const transport of [undefined, rest, mcp]) {
      await play.click();
      await expect(wait).toBeVisible();
      const { activeRunId } = await rest<StudioDocument>(studio);
      const run = `${studio}/runs/${activeRunId}`;
      await pause.click();
      await expect(score.getByText('Paused', { exact: true })).toBeVisible();
      await expect(queuedNotice).toBeHidden();
      const before = await rest<Run>(run);
      const [{ signal, arrivalOrdinal }] = before.state!.score.waits;
      const intent = { kind: 'signal', signal, arrivalOrdinal };
      if (transport)
        await transport(`${run}/controls`, 'POST', {
          ...intent,
          resetRevision: before.resetRevision,
        });
      else await send.click();

      await expect(queuedNotice).toBeVisible();
      await expect(wait).toBeVisible();
      const queued = (await mcp<Run>(run)).state!;
      expect(queued).toMatchObject({
        status: 'paused',
        tick: before.state!.tick,
        model: before.state!.model,
        score: before.state!.score,
        pendingInputs: 1,
        inputs: [],
      });

      await play.click();
      await expect(wait).toBeHidden();
      await expect(queuedNotice).toBeHidden();
      const resumed = (await rest<Run>(run)).state!;
      expect(resumed.inputs).toEqual([{ tick: before.state!.tick + 1, sequence: 1, intent }]);
      expect(resumed.trace).toContainEqual(
        expect.objectContaining({ kind: 'arrival', via: 'signal', markerId: marker.id }),
      );
      await reset.click();
      await expect(score.getByText('Ready', { exact: true })).toBeVisible();
      await expect(send).toBeHidden();
    }
  } finally {
    await request.dispose();
  }
});

test('queues paused Score transport commands through Studio, REST and MCP', async ({
  page,
  playwright,
}) => {
  await openWorkspace(page);
  const graph = blankGraph('Paused Score transport');
  const scene = { id: randomUUID(), name: 'Opening', frameCount: 60 };
  const marker = { id: randomUUID(), sceneId: scene.id, frame: 20, name: 'Approved section' };
  const envelope: StudioEnvelope = {
    format: 'visual-nerve-studio',
    formatVersion: 1,
    graph: withStudioProject(graph, {
      ...emptyStudioProject(),
      scenes: [scene],
      markers: [marker],
      cues: [
        {
          id: randomUUID(),
          sceneId: scene.id,
          frame: 0,
          action: { kind: 'wait', signal: 'begin' },
        },
        {
          id: randomUUID(),
          sceneId: scene.id,
          frame: marker.frame,
          action: { kind: 'wait', signal: 'arrived' },
        },
      ],
    }),
  };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'paused-score-transport.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, exact: true })).toBeVisible();
  const bridge = new URL(bridgeOrigin!);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const score = page.getByRole('region', { name: 'Score controls', exact: true });
    const button = (name: string) => score.getByRole('button', { name, exact: true });
    const play = button('Play');
    const pause = button('Pause');
    const reset = button('Reset');
    const controls = [
      { button: button('Hold Score on Play'), intent: { kind: 'hold' } },
      { button: button('Resume Score on Play'), intent: { kind: 'resume' } },
      { button: button('Next frame on Play'), intent: { kind: 'next' } },
      { button: button('Go to marker on Play'), intent: { kind: 'goto', markerId: marker.id } },
    ] as const;
    const openingWait = score.getByText('Waiting for begin', { exact: true });
    const openedRun = async () => {
      await play.click();
      await expect(openingWait).toBeVisible();
      const { activeRunId } = await rest<StudioDocument>(studio);
      expect(activeRunId).toBeDefined();
      await pause.click();
      await expect(score.getByText('Paused', { exact: true })).toBeVisible();
      return `${studio}/runs/${activeRunId}`;
    };

    for (const transport of [undefined, rest, mcp]) {
      const run = await openedRun();
      const before = (await rest<Run>(run)).state!;
      expect(before.score).toMatchObject({
        held: false,
        position: { sceneId: scene.id, frame: 0 },
      });
      await score
        .getByRole('combobox', { name: 'Score marker', exact: true })
        .selectOption(marker.id);
      for (const [index, control] of controls.entries()) {
        if (transport) await transport(`${run}/controls`, 'POST', control.intent);
        else await control.button.click();
        await expect(
          score.getByText(
            index === 0 ? '1 input queued for Play' : `${index + 1} inputs queued for Play`,
            { exact: true },
          ),
        ).toBeVisible();
      }
      const queued = { ...before, pendingInputs: controls.length };
      expect((await mcp<Run>(run)).state).toEqual(queued);

      if (!transport) {
        await score.getByLabel('Preview frame', { exact: true }).fill('12');
        await button('Preview').click();
        await expect(
          score.getByText('Previewing Opening, frame 12', { exact: true }),
        ).toBeVisible();
        await expect(play).toBeDisabled();
        for (const control of controls) await expect(control.button).toBeHidden();
        for (const label of ['Hold Score', 'Next frame', 'Go to marker'])
          await expect(button(label)).toBeDisabled();
        await rest(`${run}/controls`, 'POST', { kind: 'next' }, 409);
        await mcp(`${run}/controls`, 'POST', { kind: 'goto', markerId: marker.id }, 409);
        const { preview, ...frozen } = (await rest<Run>(run)).state!;
        expect(preview?.position).toEqual({ sceneId: scene.id, frame: 12 });
        expect(frozen).toEqual(queued);
        await button('Return to live Score').click();
        await expect(score.getByText('4 inputs queued for Play', { exact: true })).toBeVisible();
        expect((await mcp<Run>(run)).state).toEqual(queued);
      }

      await play.click();
      await expect(score.getByText('Waiting for arrived', { exact: true })).toBeVisible();
      const state = (await rest<Run>(run)).state!;
      const tick = before.tick + 1;
      expect(state.pendingInputs).toBe(0);
      expect(state.inputs).toEqual(
        controls.map(({ intent }, index) => ({ tick, sequence: index + 1, intent })),
      );
      expect(state.score).toMatchObject({
        held: false,
        position: { sceneId: scene.id, frame: marker.frame },
      });
      expect(state.trace.slice(before.trace.length, before.trace.length + 4)).toMatchObject([
        { kind: 'control', control: 'hold', tick },
        { kind: 'control', control: 'resume', tick },
        { kind: 'arrival', via: 'next', tick, position: { sceneId: scene.id, frame: 1 } },
        { kind: 'arrival', via: 'goto', tick, markerId: marker.id },
      ]);
      await reset.click();
      await expect(score.getByText('Ready', { exact: true })).toBeVisible();
    }

    const run = await openedRun();
    await controls[2].button.click();
    await expect(score.getByText('1 input queued for Play', { exact: true })).toBeVisible();
    const beforeReset = await rest<Run>(run);
    await reset.click();
    await expect(score.getByText('Ready', { exact: true })).toBeVisible();
    for (const control of controls) await expect(control.button).toBeHidden();
    const afterReset = await mcp<Run>(run);
    expect(afterReset.resetRevision).toBe(beforeReset.resetRevision! + 1);
    expect(afterReset.state).toMatchObject({
      tick: 0,
      pendingInputs: 0,
      inputs: [],
      trace: [],
      score: { started: false, position: { sceneId: scene.id, frame: 0 } },
    });
    await play.click();
    await expect(openingWait).toBeVisible();
    expect((await rest<Run>(run)).state?.inputs).toEqual([]);
  } finally {
    await request.dispose();
  }
});

test('steps a paused Score and loops captured frames over REST and MCP', async ({
  page,
  playwright,
}) => {
  await openWorkspace(page);
  const graph = blankGraph('Live Score transport');
  const scene = { id: randomUUID(), name: 'Opening', frameCount: 18 };
  const envelope: StudioEnvelope = {
    format: 'visual-nerve-studio',
    formatVersion: 1,
    graph: withStudioProject(graph, { ...emptyStudioProject(), scenes: [scene] }),
  };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'live-score-transport.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, exact: true })).toBeVisible();
  const bridge = new URL(bridgeOrigin!);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const saved = await rest<StudioDocument>(studio);
    expect(saved.capabilities.scoreTransport).toBe(true);
    const created = await rest<Run>(
      `${studio}/runs`,
      'POST',
      { baseVersion: saved.baseVersion },
      201,
    );
    const run = `${studio}/runs/${created.id}`;
    const path = `${run}/controls`;
    const loopRange = { sceneId: scene.id, firstFrame: 16, endFrame: 18 };
    const loop = { kind: 'loop-range', ...loopRange };
    const forward = { kind: 'step-forward' };
    const backward = { kind: 'step-backward' };
    const clear = { kind: 'clear-loop' };
    for (const [write, read] of [
      [rest, mcp],
      [mcp, rest],
    ]) {
      const current = async () => (await read<Run>(run)).state;
      await expect.poll(current).toMatchObject({ status: 'paused', score: { started: false } });
      for (const invalid of [
        { ...loop, firstFrame: -1 },
        { ...loop, firstFrame: 0.5 },
        { ...loop, endFrame: 16 },
        { ...loop, endFrame: 19 },
        { ...loop, sceneId: randomUUID() },
        { ...forward, frame: 2 },
      ])
        await write(path, 'POST', invalid, 422);
      await write(path, 'POST', forward, 409);
      await write(path, 'POST', clear, 409);
      await write(path, 'POST', loop);
      const paused = (frame: number) => ({
        status: 'paused',
        pendingInputs: 0,
        score: { started: true, position: { sceneId: scene.id, frame }, loopRange },
      });
      await expect.poll(current).toMatchObject(paused(16));
      const { operationId } = await write<{ operationId: string }>('/operations', 'POST', {}, 201);
      const previous = await write<Run>(path, 'POST', backward, 200, operationId);
      expect(await read<Run>(path, 'POST', backward, 200, operationId)).toEqual(previous);
      await expect.poll(current).toMatchObject(paused(17));
      await write(path, 'POST', forward);
      await expect.poll(current).toMatchObject(paused(16));
      const stepped = (await current())!;
      expect(stepped.inputs.map(({ intent }) => intent)).toEqual([loop, backward, forward]);
      expect(stepped.score.arrivalOrdinal).toBe(3);
      await write(path, 'POST', { kind: 'preview', position: { sceneId: scene.id, frame: 6 } });
      for (const input of [clear, backward, forward, loop]) await write(path, 'POST', input, 409);
      await write(path, 'POST', { kind: 'leave-preview' });
      expect(await current()).toEqual(stepped);

      await write(path, 'POST', { kind: 'play' });
      await write(path, 'POST', backward, 409);
      await expect
        .poll(async () => (await current())?.trace)
        .toContainEqual(
          expect.objectContaining({
            kind: 'arrival',
            via: 'range-loop',
            position: { sceneId: scene.id, frame: 16 },
          }),
        );
      await write(path, 'POST', { kind: 'pause' });
      const replayed = await write<Run>(path, 'POST', { kind: 'replay' });
      expect(replayed.lastReplay?.inputCount).toBe(3);
      expect(replayed.state?.score.loopRange).toEqual(loopRange);
      await write(path, 'POST', clear);
      await expect.poll(async () => (await current())?.score.loopRange).toBeUndefined();
      await write(path, 'POST', { kind: 'next' });
      await expect.poll(current).toMatchObject({ status: 'paused', pendingInputs: 1 });
      for (const input of [loop, backward]) await write(path, 'POST', input, 409);
      expect((await current())!.pendingInputs).toBe(1);
      await write(path, 'POST', { kind: 'reset' });
    }
    await rest(path, 'POST', { kind: 'stop' });
    expect((await mcp<StudioDocument>(studio)).baseVersion).toBe(saved.baseVersion);
  } finally {
    await request.dispose();
  }
});

test('rejects stale Score wait signals across Reset through REST and MCP', async ({
  page,
  playwright,
}) => {
  await openWorkspace(page);
  const graph = blankGraph('Guarded Score wait');
  const scene = { id: randomUUID(), name: 'Opening', frameCount: 60 };
  const marker = { id: randomUUID(), sceneId: scene.id, frame: 20, name: 'Approved section' };
  const cue = {
    id: randomUUID(),
    sceneId: scene.id,
    frame: 0,
    action: { kind: 'wait', signal: 'continue', markerId: marker.id },
  } as const;
  const envelope: StudioEnvelope = {
    format: 'visual-nerve-studio',
    formatVersion: 1,
    graph: withStudioProject(graph, {
      ...emptyStudioProject(),
      scenes: [scene],
      markers: [marker],
      cues: [cue],
    }),
  };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'guarded-score-wait.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, exact: true })).toBeVisible();
  const bridge = new URL(bridgeOrigin!);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const score = page.getByRole('region', { name: 'Score controls', exact: true });
    const play = score.getByRole('button', { name: 'Play', exact: true });
    const reset = score.getByRole('button', { name: 'Reset', exact: true });
    const wait = score.getByText('Waiting for continue', { exact: true });
    await play.click();
    await expect(wait).toBeVisible();
    const saved = await rest<StudioDocument>(studio);
    expect(saved.capabilities.scoreSignalResetRevision).toBe(true);
    expect(saved.activeRunId).toBeDefined();
    const run = `${studio}/runs/${saved.activeRunId}`;
    const controls = `${run}/controls`;
    const replayOpening = async () => {
      await reset.click();
      await expect(score.getByText('Ready', { exact: true })).toBeVisible();
      await play.click();
      await expect(wait).toBeVisible();
    };
    const read = () => rest<Run>(run);
    for (const transport of [rest, mcp]) {
      const observed = await read();
      const [oldWait] = observed.state!.score.waits;
      expect(oldWait).toMatchObject({ cueId: cue.id, signal: 'continue', arrivalOrdinal: 1 });
      await replayOpening();
      const current = await read();
      expect(current.resetRevision).toBe(observed.resetRevision! + 1);
      expect(current.state!.score.waits).toEqual([oldWait]);
      const { signal, arrivalOrdinal } = oldWait;
      const intent = { kind: 'signal', signal, arrivalOrdinal };
      await transport(controls, 'POST', { kind: 'signal', signal, resetRevision: 0 }, 422);
      await transport(controls, 'POST', { ...intent, resetRevision: -1 }, 422);
      await transport(controls, 'POST', { ...intent, resetRevision: observed.resetRevision }, 409);
      const stillWaiting = (await read()).state!;
      expect(stillWaiting.score.waits).toEqual([oldWait]);
      expect(stillWaiting.inputs).toEqual([]);
      expect(stillWaiting.pendingInputs).toBe(0);
      await transport(controls, 'POST', { ...intent, resetRevision: current.resetRevision });
      await expect.poll(async () => (await read()).state?.score.waits).toEqual([]);
      const reached = (await read()).state!;
      expect(reached.inputs).toEqual([{ tick: expect.any(Number), sequence: 1, intent }]);
      expect(reached.trace).toContainEqual(
        expect.objectContaining({ kind: 'arrival', via: 'signal', markerId: marker.id }),
      );
      await replayOpening();
    }
    await score.getByRole('button', { name: 'Send continue signal', exact: true }).click();
    await expect.poll(async () => (await read()).state?.score.waits).toEqual([]);
  } finally {
    await request.dispose();
  }
});

test('uses the captured marker list for live Score navigation through Studio, REST and MCP', async ({
  page,
  playwright,
}) => {
  await openWorkspace(page);
  const graph = blankGraph('Navigate a captured Score');
  const scene = { id: randomUUID(), name: 'Opening', frameCount: 60 };
  const marker = { id: randomUUID(), sceneId: scene.id, frame: 20, name: 'Captured checkpoint' };
  const revised = { ...marker, frame: 30, name: 'Revised checkpoint' };
  const envelope: StudioEnvelope = {
    format: 'visual-nerve-studio',
    formatVersion: 1,
    graph: withStudioProject(graph, {
      ...emptyStudioProject(),
      scenes: [scene],
      markers: [marker],
      cues: [
        {
          id: randomUUID(),
          sceneId: scene.id,
          frame: 0,
          action: { kind: 'wait', signal: 'begin' },
        },
        {
          id: randomUUID(),
          sceneId: scene.id,
          frame: marker.frame,
          action: { kind: 'wait', signal: 'captured' },
        },
        {
          id: randomUUID(),
          sceneId: scene.id,
          frame: 40,
          action: { kind: 'wait', signal: 'new-start' },
        },
      ],
    }),
  };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'captured-score-markers.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, exact: true })).toBeVisible();
  const bridge = new URL(bridgeOrigin!);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const score = page.getByRole('region', { name: 'Score controls', exact: true });
    const button = (name: string) => score.getByRole('button', { name, exact: true });
    const chooser = score.getByRole('combobox', { name: 'Score marker', exact: true });
    await button('Play').click();
    await expect(score.getByText('Waiting for begin', { exact: true })).toBeVisible();
    const { activeRunId } = await rest<StudioDocument>(studio);
    const run = `${studio}/runs/${activeRunId}`;
    await button('Pause').click();
    await expect(score.getByText('Paused', { exact: true })).toBeVisible();
    const captured = await rest<Run>(run);

    const timeline = page.getByRole('region', { name: 'Score panel', exact: true });
    const markers = timeline.getByRole('group', { name: 'Score markers', exact: true });
    await markers.getByRole('button', { name: 'Add marker at playhead', exact: true }).click();
    const add = page.getByRole('dialog', { name: 'Add marker', exact: true });
    await add.getByLabel('Marker name', { exact: true }).fill('New authored destination');
    await add.getByLabel('Marker frame', { exact: true }).fill('40');
    await add.getByRole('button', { name: 'Add marker', exact: true }).click();
    await markers
      .getByRole('button', { name: 'Marker Captured checkpoint at frame 20', exact: true })
      .click();
    const edit = page.getByRole('dialog', { name: 'Edit marker', exact: true });
    await edit.getByLabel('Marker name', { exact: true }).fill(revised.name);
    await edit.getByLabel('Marker frame', { exact: true }).fill(String(revised.frame));
    await edit.getByRole('button', { name: 'Save marker', exact: true }).click();
    await expect(
      markers.getByRole('button', { name: 'Marker Revised checkpoint at frame 30', exact: true }),
    ).toBeVisible();
    await button('Return to live Score').click();
    await expect(score.getByText('Waiting for begin', { exact: true })).toBeVisible();
    const saved = await rest<StudioDocument>(studio);
    const newMarker = saved.project!.markers!.find(({ frame }) => frame === 40)!;
    expect(saved.project?.markers).toEqual([revised, newMarker]);
    expect(saved.baseVersion).toBeGreaterThan(captured.baseVersion);

    await expect(chooser.locator('option')).toHaveText([
      'Choose marker',
      'Captured checkpoint · frame 20',
    ]);
    for (const transport of [rest, mcp]) {
      expect(
        await transport(`${run}/controls`, 'POST', { kind: 'goto', markerId: newMarker.id }, 422),
      ).toMatchObject({ error: 'Choose a marker captured by this Studio run.' });
    }
    expect((await rest<Run>(run)).state).toEqual(captured.state);

    await chooser.selectOption(marker.id);
    await button('Go to marker on Play').click();
    await expect(score.getByText('1 input queued for Play', { exact: true })).toBeVisible();
    await button('Play').click();
    await expect(score.getByText('Waiting for captured', { exact: true })).toBeVisible();
    const jumped = await mcp<Run>(run);
    expect(jumped.state?.score.position).toEqual({ sceneId: scene.id, frame: marker.frame });
    expect(jumped.state?.trace).toContainEqual(
      expect.objectContaining({ kind: 'arrival', via: 'goto', markerId: marker.id }),
    );

    await button('Stop run').click();
    await expect(chooser.locator('option')).toHaveText([
      'Scene start',
      'Revised checkpoint · frame 30',
      'New authored destination · frame 40',
    ]);
    await chooser.selectOption(newMarker.id);
    await button('Play').click();
    await expect(score.getByText('Waiting for new-start', { exact: true })).toBeVisible();
    const started = (await rest<StudioDocument>(studio)).activeRunId;
    expect(started).not.toBe(activeRunId);
    expect((await mcp<Run>(`${studio}/runs/${started}`)).state?.trace[0]).toMatchObject({
      kind: 'arrival',
      via: 'start',
      markerId: newMarker.id,
      position: { sceneId: scene.id, frame: 40 },
    });
  } finally {
    await request.dispose();
  }
});

test('keeps captured Score playback available after removing the last authored scene', async ({
  page,
  playwright,
}) => {
  await openWorkspace(page);
  const graph = blankGraph('Preserve captured Score playback');
  const scene = { id: randomUUID(), name: 'Captured opening', frameCount: 60 };
  const cue = {
    id: randomUUID(),
    sceneId: scene.id,
    frame: 0,
    action: { kind: 'wait', signal: 'begin' },
  } as const;
  const envelope: StudioEnvelope = {
    format: 'visual-nerve-studio',
    formatVersion: 1,
    graph: withStudioProject(graph, { ...emptyStudioProject(), scenes: [scene], cues: [cue] }),
  };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'last-authored-score-scene.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, exact: true })).toBeVisible();
  const bridge = new URL(bridgeOrigin!);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const panel = page.getByRole('region', { name: 'Score panel', exact: true });
    const score = panel.getByRole('region', { name: 'Score controls', exact: true });
    const button = (name: string) => score.getByRole('button', { name, exact: true });
    const opening = score.getByText('Waiting for begin', { exact: true });
    await button('Play').click();
    await expect(opening).toBeVisible();
    await button('Pause').click();
    await expect(score.getByText('Paused', { exact: true })).toBeVisible();
    const { activeRunId } = await rest<StudioDocument>(studio);
    const run = `${studio}/runs/${activeRunId}`;
    const captured = await rest<Run>(run);

    await panel.getByLabel('Scene settings', { exact: true }).click();
    await panel.getByRole('button', { name: 'Remove scene', exact: true }).click();
    await panel.getByRole('button', { name: 'Confirm scene removal', exact: true }).click();
    const current = panel.getByRole('group', { name: 'Current Studio run', exact: true });
    await expect(current).toBeVisible();
    await expect(opening).toBeVisible();
    await expect(score.getByText('Live frame 0 · Captured opening', { exact: true })).toBeVisible();
    await expect(score.getByText('Markers and cues', { exact: true })).toHaveCount(0);
    await expect(panel.getByLabel('Scene settings', { exact: true })).toHaveCount(0);
    await expect(panel.getByRole('region', { name: 'Score', exact: true })).toHaveCount(0);
    const saved = await rest<StudioDocument>(studio);
    expect(saved).toMatchObject({ activeRunId, project: { scenes: [] } });
    expect(saved.baseVersion).toBeGreaterThan(captured.baseVersion);
    expect(await mcp<Run>(run)).toEqual(captured);

    await score.getByLabel('Preview frame', { exact: true }).fill('12');
    await button('Preview').click();
    await expect(score.getByText('Previewing Captured opening, frame 12')).toBeVisible();
    await expect(button('Start from preview')).toHaveCount(0);
    await expect(button('Play')).toBeDisabled();
    await button('Return to live Score').click();
    await expect(opening).toBeVisible();
    expect((await rest<Run>(run)).state).toEqual(captured.state);

    await button('Reset').click();
    await expect(score.getByText('Ready', { exact: true })).toBeVisible();
    await expect(score.getByRole('combobox', { name: 'Score marker', exact: true })).toBeDisabled();
    expect(await mcp<Run>(run)).toMatchObject({
      resetRevision: captured.resetRevision! + 1,
      baseVersion: captured.baseVersion,
      state: { tick: 0, score: { started: false, position: { sceneId: scene.id, frame: 0 } } },
    });
    await button('Play').click();
    await expect(opening).toBeVisible();
    await button('Pause').click();
    await expect(score.getByText('Paused', { exact: true })).toBeVisible();
    const replayed = await rest<Run>(run);
    expect(replayed.state?.score.waits).toMatchObject([{ cueId: cue.id, signal: 'begin' }]);
    expect(await mcp<Run>(run)).toEqual(replayed);

    await rest(`${run}/controls`, 'POST', { kind: 'reset' });
    await expect(score.getByText('Ready', { exact: true })).toBeVisible();
    await mcp(`${run}/controls`, 'POST', { kind: 'play' });
    await expect(opening).toBeVisible();
    expect(await rest<StudioDocument>(studio)).toMatchObject({
      activeRunId,
      baseVersion: saved.baseVersion,
      project: { scenes: [] },
    });

    const create = panel.getByRole('button', { name: 'Create Score', exact: true });
    await button('Stop run').click();
    await expect(current).toHaveCount(0);
    await rest(run, 'GET', undefined, 404);
    await create.click();
    await expect(score.getByText('Ready', { exact: true })).toBeVisible();
    const replacement = await rest<StudioDocument>(studio);
    const [fresh] = replacement.project!.scenes;
    expect(fresh.id).not.toBe(scene.id);
    await button('Play').click();
    await expect(score.getByText('Playing', { exact: true })).toBeVisible();
    const started = (await rest<StudioDocument>(studio)).activeRunId;
    expect(started).not.toBe(activeRunId);
    expect(await mcp<Run>(`${studio}/runs/${started}`)).toMatchObject({
      baseVersion: replacement.baseVersion,
      state: { score: { position: { sceneId: fresh.id } } },
    });
  } finally {
    await request.dispose();
  }
});

test('previews captured scenes and frames after saved Score edits through Studio, REST and MCP', async ({
  page,
  playwright,
}) => {
  await openWorkspace(page);
  const graph = blankGraph('Preview the captured Score');
  const opening = { id: randomUUID(), name: 'Captured opening', frameCount: 60 };
  const closing = { id: randomUUID(), name: 'Captured closing', frameCount: 60 };
  const edited = { ...opening, name: 'Edited opening', frameCount: 12 };
  const envelope: StudioEnvelope = {
    format: 'visual-nerve-studio',
    formatVersion: 1,
    graph: withStudioProject(graph, {
      ...emptyStudioProject(),
      scenes: [opening, closing],
      cues: [
        {
          id: randomUUID(),
          sceneId: opening.id,
          frame: 0,
          action: { kind: 'wait', signal: 'begin' },
        },
        {
          id: randomUUID(),
          sceneId: opening.id,
          frame: 8,
          action: { kind: 'wait', signal: 'start-at-eight' },
        },
      ],
    }),
  };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'captured-score-preview.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, exact: true })).toBeVisible();
  const bridge = new URL(bridgeOrigin!);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const panel = page.getByRole('region', { name: 'Score panel', exact: true });
    const score = panel.getByRole('region', { name: 'Score controls', exact: true });
    const button = (name: string) => score.getByRole('button', { name, exact: true });
    const previewScene = score.getByRole('combobox', { name: 'Preview scene', exact: true });
    const frame = score.getByLabel('Preview frame', { exact: true });
    const dialog = page.getByRole('dialog', { name: 'Start from preview', exact: true });
    const preview = async (sceneId: string, value: number) => {
      await previewScene.selectOption(sceneId);
      await frame.fill(String(value));
      await button('Preview').click();
    };
    const waiting = score.getByText('Waiting for begin', { exact: true });
    await button('Play').click();
    await expect(waiting).toBeVisible();
    await button('Pause').click();
    await expect(score.getByText('Paused', { exact: true })).toBeVisible();
    const { activeRunId } = await rest<StudioDocument>(studio);
    const run = `${studio}/runs/${activeRunId}`;
    const captured = await rest<Run>(run);

    await preview(opening.id, 8);
    await button('Start from preview').click();
    await expect(
      dialog.getByText('Start at Captured opening, frame 8.', { exact: true }),
    ).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await button('Return to live Score').click();
    await expect(waiting).toBeVisible();
    await panel
      .getByRole('combobox', { name: 'Scene to edit', exact: true })
      .selectOption(closing.id);
    const settings = panel.getByLabel('Scene settings', { exact: true });
    await settings.click();
    await panel.getByRole('button', { name: 'Remove scene', exact: true }).click();
    await panel.getByRole('button', { name: 'Confirm scene removal', exact: true }).click();
    const name = panel.getByLabel('Scene name', { exact: true });
    if (!(await name.isVisible())) await settings.click();
    await name.fill(edited.name);
    await panel
      .getByLabel('Scene length in frames', { exact: true })
      .fill(String(edited.frameCount));
    await panel.getByRole('button', { name: 'Save scene', exact: true }).click();
    await expect
      .poll(async () => (await rest<StudioDocument>(studio)).project?.scenes)
      .toEqual([edited]);
    const saved = await rest<StudioDocument>(studio);
    expect(saved.baseVersion).toBeGreaterThan(captured.baseVersion);
    await expect(previewScene.locator('option')).toHaveText([opening.name, closing.name]);

    const unavailable = score.getByText('Choose a frame in the saved Score to start a new run.');
    const positions = [
      { scene: closing, frame: 24 },
      { scene: opening, frame: 30 },
    ];
    for (const target of positions) {
      const position = { sceneId: target.scene.id, frame: target.frame };
      for (const transport of [undefined, rest, mcp]) {
        if (transport) await transport(`${run}/controls`, 'POST', { kind: 'preview', position });
        else await preview(position.sceneId, position.frame);
        await expect(
          score.getByText(`Previewing ${target.scene.name}, frame ${position.frame}`, {
            exact: true,
          }),
        ).toBeVisible();
        await expect(previewScene).toHaveValue(position.sceneId);
        await expect(frame).toHaveValue(String(position.frame));
        await expect(frame).toHaveAttribute('max', '59');
        await expect(unavailable).toBeVisible();
        await expect(button('Start from preview')).toHaveCount(0);
        const { preview: published, ...frozen } = (await mcp<Run>(run)).state!;
        expect(published?.position).toEqual(position);
        expect(frozen).toEqual(captured.state);
        await button('Return to live Score').click();
        await expect(waiting).toBeVisible();
        expect((await rest<Run>(run)).state).toEqual(captured.state);
      }
    }

    await button('Reset').click();
    await expect(score.getByText('Ready', { exact: true })).toBeVisible();
    await preview(opening.id, 30);
    await expect(
      score.getByText('Previewing Captured opening, frame 30', { exact: true }),
    ).toBeVisible();
    await expect(unavailable).toBeVisible();
    await preview(opening.id, 8);
    await button('Start from preview').click();
    await expect(dialog).toHaveCount(0);
    await expect(score.getByRole('alert')).toHaveText(
      'The saved Studio or Stage content changed. Stop the captured run and preview the saved frame again.',
    );
    await button('Stop run').click();
    await rest(run, 'GET', undefined, 404);
    await expect(previewScene).toHaveCount(0);
    await expect(frame).toHaveAttribute('max', '11');
    await frame.fill('8');
    await button('Preview').click();
    await expect(
      score.getByText('Previewing Edited opening, frame 8', { exact: true }),
    ).toBeVisible();
    await expect(unavailable).toHaveCount(0);
    await button('Start from preview').click();
    await expect(
      dialog.getByText('Start at Edited opening, frame 8.', { exact: true }),
    ).toBeVisible();
    await dialog.getByRole('button', { name: 'Start new run', exact: true }).click();
    await expect(score.getByText('Waiting for start-at-eight', { exact: true })).toBeVisible();
    const started = (await rest<StudioDocument>(studio)).activeRunId;
    expect(started).not.toBe(activeRunId);
    expect(await mcp<Run>(`${studio}/runs/${started}`)).toMatchObject({
      baseVersion: saved.baseVersion,
      state: {
        score: { position: { sceneId: opening.id, frame: 8 } },
        trace: [
          { kind: 'arrival', via: 'start' },
          { kind: 'cue', action: { signal: 'start-at-eight' } },
        ],
      },
    });
  } finally {
    await request.dispose();
  }
});

type StudioResetPublicationProbe = Window & {
  holdStudioResetRevision?: number;
  releaseStudioResetStates?: () => void;
};

async function observeStudioResetPublication(page: Page) {
  await page.addInitScript(() => {
    class ObservedStudioWorker extends Worker {
      override set onmessage(listener: Worker['onmessage']) {
        const observed = window as StudioResetPublicationProbe;
        const pending: MessageEvent[] = [];
        super.onmessage = listener
          ? (event: MessageEvent) => {
              const { data } = event;
              if (
                data?.kind === 'studio-state' &&
                observed.holdStudioResetRevision !== undefined &&
                data.resetRevision >= observed.holdStudioResetRevision
              ) {
                pending.push(event);
                observed.releaseStudioResetStates ??= () => {
                  observed.holdStudioResetRevision = undefined;
                  observed.releaseStudioResetStates = undefined;
                  for (const update of pending.splice(0)) listener.call(this, update);
                };
                return;
              }
              listener.call(this, event);
            }
          : null;
      }
    }
    window.Worker = ObservedStudioWorker;
  });
}

test('rejects live inputs while Studio Reset is awaiting publication', async ({
  page,
  playwright,
}) => {
  await observeStudioResetPublication(page);
  await openWorkspace(page);
  const example = createStudioExploreExample('queue');
  example.diagram.name = 'Reset a paused Score';
  const drawn = drawStudioShape(example, 'circle', {
    xPx: 20,
    yPx: 20,
    widthPx: 40,
    heightPx: 40,
  });
  const graph = enableStudioSpritePhysics(drawn.graph, drawn.spriteId);
  const project = getStudioProject(graph)!;
  const [load] = project.exploreControls!;
  const [chartNode] = graph.nodes;
  const [body] = project.bodies!;
  const scene = { ...project.scenes[0], name: 'Opening', frameCount: 60 };
  const marker = { id: randomUUID(), sceneId: scene.id, frame: 20, name: 'Approved section' };
  const member = {
    id: randomUUID(),
    name: 'Jump button',
    content: { kind: 'button', text: 'Jump', action: { kind: 'goto', markerId: marker.id } },
  } as const;
  const sprite = {
    ...project.sprites[0],
    id: randomUUID(),
    castId: member.id,
    name: member.name,
    transform: { ...project.sprites[0].transform, xPx: 90 },
  };
  const step = {
    id: randomUUID(),
    title: 'Review the next section',
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    pauseForExperiment: true,
    score: { markerId: marker.id, mode: 'continue' as const },
  };
  const envelope: StudioEnvelope = {
    format: 'visual-nerve-studio',
    formatVersion: 1,
    graph: withStudioProject(graph, {
      ...project,
      scenes: [scene],
      markers: [marker],
      cast: [...project.cast, member],
      sprites: [...project.sprites, sprite],
      explainSteps: [step],
      chartBindings: [
        {
          id: randomUUID(),
          nodeId: chartNode.id,
          trigger: 'activate',
          action: { kind: 'goto', markerId: marker.id },
        },
      ],
      cues: [
        {
          id: randomUUID(),
          sceneId: scene.id,
          frame: 0,
          action: { kind: 'wait', signal: 'begin' },
        },
        {
          id: randomUUID(),
          sceneId: scene.id,
          frame: marker.frame,
          action: { kind: 'wait', signal: 'arrived' },
        },
      ],
    }),
  };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'score-reset-publication.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, exact: true })).toBeVisible();
  const bridge = new URL(bridgeOrigin!);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const score = page.getByRole('region', { name: 'Score controls', exact: true });
    const button = (name: string) => score.getByRole('button', { name, exact: true });
    const play = button('Play');
    const reset = button('Reset');
    const opening = score.getByText('Waiting for begin', { exact: true });
    const goto = { kind: 'goto', markerId: marker.id };
    const impulse = {
      kind: 'physics-command',
      command: { kind: 'impulse', bodyId: body.id, x: 3, y: 0 },
    };
    const explore = { kind: 'explore-set', controlId: load.id, value: 5400 };
    const chart = { kind: 'chart-activate', nodeId: chartNode.id };
    const stage = { kind: 'sprite-activate', spriteId: sprite.id };
    const explain = { source: 'explain', diagramId: graph.diagram.id, stepId: step.id };
    const resetError =
      'Studio is resetting. Wait for the rebuilt run before sending another input.';
    const playbackResetError =
      'Studio is resetting. Wait for the rebuilt run before playing or verifying replay.';
    await play.click();
    await expect(opening).toBeVisible();
    const { activeRunId } = await rest<StudioDocument>(studio);
    const run = `${studio}/runs/${activeRunId}`;
    const controls = `${run}/controls`;
    await button('Pause').click();
    await expect(score.getByText('Paused', { exact: true })).toBeVisible();
    await score
      .getByRole('combobox', { name: 'Score marker', exact: true })
      .selectOption(marker.id);
    const before = await rest<Run>(run);
    const resetRevision = before.resetRevision! + 1;
    const { operationId: pendingPlay } = await rest<{ operationId: string }>(
      '/operations',
      'POST',
      {},
      201,
    );
    await page.evaluate((revision) => {
      (window as StudioResetPublicationProbe).holdStudioResetRevision = revision;
    }, resetRevision);
    await reset.press('Enter');
    try {
      await expect
        .poll(() =>
          page.evaluate(() => !!(window as StudioResetPublicationProbe).releaseStudioResetStates),
        )
        .toBe(true);
      await expect(score.getByRole('status').filter({ hasText: /^Resetting…$/ })).toBeVisible();
      await expect(reset).toBeFocused();
      await expect(opening).toBeHidden();
      const error = 'Score was reset. Use the current Score state before sending another command.';
      await expect(play).toBeDisabled();
      await expect(button('Verify replay')).toBeDisabled();
      await expect(button('Go to marker on Play')).toBeDisabled();
      await expect(button('Stop run')).toBeEnabled();

      const stagePanel = page.getByRole('region', { name: 'Stage panel', exact: true });
      await stagePanel.getByRole('button', { name: 'Stage fullscreen', exact: true }).click();
      const stagePlayback = stagePanel.getByRole('group', { name: 'Stage playback', exact: true });
      await expect(stagePlayback.getByRole('status')).toHaveText('Resetting…');
      await expect(stagePlayback.getByRole('button', { name: 'Play Stage' })).toBeDisabled();
      await page.getByRole('button', { name: 'Exit fullscreen', exact: true }).click();

      const modes = page.getByRole('group', { name: 'Studio mode', exact: true });
      await modes.getByRole('button', { name: 'Explore', exact: true }).click();
      const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
      const explorePlayback = inspector.getByRole('group', {
        name: 'Explore playback',
        exact: true,
      });
      await expect(explorePlayback.getByRole('status')).toHaveText('Resetting…');
      await expect(explorePlayback.getByRole('button', { name: 'Play Explore' })).toBeDisabled();
      await expect(explorePlayback.getByRole('button', { name: 'Verify replay' })).toBeDisabled();
      await expect(explorePlayback.getByRole('button', { name: 'Stop Explore' })).toBeEnabled();
      await expect(
        inspector.getByRole('spinbutton', { name: 'Offered load value' }),
      ).toBeDisabled();
      await modes.getByRole('button', { name: 'Build', exact: true }).click();
      for (const transport of [rest, mcp]) {
        for (const kind of ['play', 'replay']) {
          const operationId = transport === rest && kind === 'play' ? pendingPlay : undefined;
          expect(await transport(controls, 'POST', { kind }, 409, operationId)).toMatchObject({
            error: playbackResetError,
          });
        }
        for (const command of [
          { kind: 'hold' },
          { kind: 'resume' },
          { kind: 'next' },
          goto,
          { kind: 'signal', signal: 'begin' },
        ]) {
          expect(await transport(controls, 'POST', command, 409)).toMatchObject({ error });
        }
        expect(await transport(controls, 'POST', impulse, 409)).toMatchObject({
          error:
            'Studio is resetting. Wait for the current physics state before sending another command.',
        });
        for (const command of [explore, chart, stage]) {
          expect(await transport(controls, 'POST', command, 409)).toMatchObject({
            error: resetError,
          });
        }
      }
      expect(await mcp('/presentation/open', 'POST', explain)).toMatchObject({
        status: 'error',
        message: resetError,
      });
      await rest('/presentation/close', 'POST', {});
      expect(await rest<Run>(run)).toEqual(before);
    } finally {
      await page.evaluate(() =>
        (window as StudioResetPublicationProbe).releaseStudioResetStates?.(),
      );
    }
    await expect(score.getByText('Ready', { exact: true })).toBeVisible();
    await expect(play).toBeEnabled();
    expect(await mcp<Run>(run)).toMatchObject({
      resetRevision,
      state: {
        tick: 0,
        pendingInputs: 0,
        inputs: [],
        trace: [],
        score: { started: false },
        explore: { values: { [load.id]: load.input.initial } },
      },
    });
    expect(await mcp(controls, 'POST', { kind: 'play' }, 409, pendingPlay)).toMatchObject({
      error: playbackResetError,
    });
    await play.click();
    await expect(opening).toBeVisible();
    expect((await rest<Run>(run)).state?.inputs).toEqual([]);
    const paused = await rest<Run>(controls, 'POST', { kind: 'pause' });
    const verified = await mcp<Run>(controls, 'POST', { kind: 'replay' });
    expect(verified.lastReplay).toMatchObject({ tick: paused.state?.tick, inputCount: 0 });
    expect(verified.state).toEqual(paused.state);
    await reset.click();
    await expect(score.getByText('Ready', { exact: true })).toBeVisible();

    for (const transport of [rest, mcp]) {
      await transport(controls, 'POST', goto);
      expect((await rest<Run>(run)).state).toMatchObject({ pendingInputs: 1, inputs: [] });
      await play.click();
      await expect(score.getByText('Waiting for arrived', { exact: true })).toBeVisible();
      expect((await mcp<Run>(run)).state?.inputs).toEqual([{ tick: 0, sequence: 1, intent: goto }]);
      await reset.click();
      await expect(score.getByText('Ready', { exact: true })).toBeVisible();
    }
    await rest(controls, 'POST', explore);
    await expect
      .poll(async () => (await rest<Run>(run)).state?.explore?.values[load.id])
      .toBe(5400);
    for (const activation of [chart, stage]) {
      await mcp(controls, 'POST', activation);
      await play.click();
      await expect(score.getByText('Waiting for arrived', { exact: true })).toBeVisible();
      expect((await rest<Run>(run)).state?.inputs).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ intent: expect.objectContaining(activation) }),
        ]),
      );
      await reset.click();
      await expect(score.getByText('Ready', { exact: true })).toBeVisible();
    }
    expect(await mcp('/presentation/open', 'POST', explain)).toMatchObject({
      status: 'paused',
      explainStepId: step.id,
    });
    await rest('/presentation/close', 'POST', {});
    await reset.click();
    await expect(score.getByText('Ready', { exact: true })).toBeVisible();
    await mcp(controls, 'POST', impulse);
    await play.click();
    await expect
      .poll(async () =>
        (await rest<Run>(run)).state?.physics?.commands.map(({ command }) => command),
      )
      .toEqual([impulse.command]);

    const finalRevision = (await rest<Run>(run)).resetRevision!;
    await page.evaluate((revision) => {
      (window as StudioResetPublicationProbe).holdStudioResetRevision = revision;
    }, finalRevision + 1);
    const pendingReset = mcp(controls, 'POST', { kind: 'reset' }, 409);
    void pendingReset.catch(() => undefined);
    try {
      await expect
        .poll(() =>
          page.evaluate(() => !!(window as StudioResetPublicationProbe).releaseStudioResetStates),
        )
        .toBe(true);
      await expect(score.getByRole('status').filter({ hasText: /^Resetting…$/ })).toBeVisible();
      await button('Stop run').press('Enter');
      await pendingReset;
      await expect(score.getByText('Ready', { exact: true })).toBeVisible();
      await expect(play).toBeEnabled();
      expect(await rest<StudioDocument>(studio)).not.toHaveProperty('activeRunId');
    } finally {
      await page.evaluate(() =>
        (window as StudioResetPublicationProbe).releaseStudioResetStates?.(),
      );
      await pendingReset.catch(() => undefined);
    }
    await expect(score.getByText('Ready', { exact: true })).toBeVisible();
  } finally {
    await request.dispose();
  }
});

for (const edit of ['moving a marker', 'reordering scenes'] as const) {
  test(`distinguishes captured and saved Ready starts after ${edit}`, async ({
    page,
    playwright,
  }) => {
    await openWorkspace(page);
    const graph = blankGraph(`Ready Score after ${edit}`);
    const first = { id: randomUUID(), name: 'Opening', frameCount: 60 };
    const second = { id: randomUUID(), name: 'Second scene', frameCount: 60 };
    const moveMarker = edit === 'moving a marker';
    const capturedPosition = { sceneId: first.id, frame: moveMarker ? 20 : 0 };
    const savedPosition = {
      sceneId: moveMarker ? first.id : second.id,
      frame: moveMarker ? 30 : 0,
    };
    const marker = { id: randomUUID(), name: 'Opening branch', ...capturedPosition };
    const savedChoice = moveMarker ? marker.id : '';
    const envelope: StudioEnvelope = {
      format: 'visual-nerve-studio',
      formatVersion: 1,
      graph: withStudioProject(graph, {
        ...emptyStudioProject(),
        scenes: moveMarker ? [first] : [first, second],
        markers: moveMarker ? [marker] : [],
        cues: [
          { id: randomUUID(), ...capturedPosition, action: { kind: 'wait', signal: 'captured' } },
          { id: randomUUID(), ...savedPosition, action: { kind: 'wait', signal: 'saved' } },
        ],
      }),
    };
    await page.getByLabel('Import file', { exact: true }).setInputFiles({
      name: 'ready-score-opening.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(envelope)),
    });
    await expect(
      page.getByRole('heading', { name: graph.diagram.name, exact: true }),
    ).toBeVisible();
    const bridge = new URL(bridgeOrigin!);
    const request = await playwright.request.newContext({
      baseURL: bridge.origin,
      ignoreHTTPSErrors: true,
      extraHTTPHeaders: { Origin: new URL(page.url()).origin },
    });
    try {
      const rest = client(request, 'rest');
      const mcp = client(request, 'mcp');
      await bridgeAccess(page, request, 'write', bridge);
      const studio = `/diagrams/${graph.diagram.id}/studio`;
      const panel = page.getByRole('region', { name: 'Score panel', exact: true });
      const score = panel.getByRole('region', { name: 'Score controls', exact: true });
      const button = (name: string) => score.getByRole('button', { name, exact: true });
      const choice = score.getByRole('combobox', { name: 'Score marker', exact: true });
      const selectedChoice = choice.locator('option:checked');
      const wait = score.getByText('Waiting for captured', { exact: true });
      await choice.selectOption(savedChoice);
      await button('Play').click();
      await expect(wait).toBeVisible();
      const { activeRunId } = await rest<StudioDocument>(studio);
      const run = `${studio}/runs/${activeRunId}`;
      const initial = await rest<Run>(run);
      const reset = async () => {
        await button('Reset').click();
        await expect(score.getByText('Ready', { exact: true })).toBeVisible();
      };
      await reset();
      await expect(choice).toHaveValue(savedChoice);
      await button('Play').click();
      await expect(wait).toBeVisible();
      expect((await rest<StudioDocument>(studio)).activeRunId).toBe(initial.id);
      await button('Pause').click();
      await expect(score.getByText('Paused', { exact: true })).toBeVisible();

      if (moveMarker) {
        const markers = panel.getByRole('group', { name: 'Score markers', exact: true });
        await markers
          .getByRole('button', { name: 'Marker Opening branch at frame 20', exact: true })
          .click();
        const form = page.getByRole('dialog', { name: 'Edit marker', exact: true });
        await form.getByLabel('Marker frame', { exact: true }).fill('30');
        await form.getByRole('button', { name: 'Save marker', exact: true }).click();
        await expect(
          markers.getByRole('button', { name: 'Marker Opening branch at frame 30', exact: true }),
        ).toBeVisible();
        await button('Return to live Score').click();
      } else {
        await panel
          .getByRole('combobox', { name: 'Scene to edit', exact: true })
          .selectOption(second.id);
        await panel.getByLabel('Scene settings', { exact: true }).click();
        await panel.getByRole('button', { name: 'Move scene earlier', exact: true }).click();
      }
      await expect
        .poll(async () => {
          const { project } = await rest<StudioDocument>(studio);
          return moveMarker ? project?.markers?.[0]?.frame : project?.scenes[0]?.id;
        })
        .toBe(moveMarker ? 30 : second.id);
      const saved = await rest<StudioDocument>(studio);
      expect(saved.baseVersion).toBeGreaterThan(initial.baseVersion);

      await reset();
      await expect(selectedChoice).toHaveText('Captured start');
      await choice.selectOption(savedChoice);
      await reset();
      await expect(selectedChoice).toHaveText('Captured start');
      await button('Play').click();
      await expect(wait).toBeVisible();
      expect((await rest<StudioDocument>(studio)).activeRunId).toBe(initial.id);
      expect((await mcp<Run>(run)).state?.score.position).toEqual(capturedPosition);

      await reset();
      await choice.selectOption(savedChoice);
      await expect(selectedChoice).toHaveText(
        moveMarker ? 'Opening branch · frame 30' : 'Scene start',
      );
      await button('Play').click();
      await expect(score.getByText('Waiting for saved', { exact: true })).toBeVisible();
      await button('Pause').click();
      await expect(score.getByText('Paused', { exact: true })).toBeVisible();
      const { activeRunId: replacementId } = await rest<StudioDocument>(studio);
      expect(replacementId).not.toBe(initial.id);
      const replacementPath = `${studio}/runs/${replacementId}`;
      const replacement = await rest<Run>(replacementPath);
      expect(await mcp<Run>(replacementPath)).toEqual(replacement);
      expect(replacement).toMatchObject({
        baseVersion: saved.baseVersion,
        seed: initial.seed,
        durationSeconds: initial.durationSeconds,
        state: { score: { position: savedPosition } },
      });
      expect(replacement.state?.trace[0]).toMatchObject({
        kind: 'arrival',
        via: 'start',
        position: savedPosition,
        ...(moveMarker ? { markerId: marker.id } : {}),
      });
      await rest(run, 'GET', undefined, 404);
    } finally {
      await request.dispose();
    }
  });
}

test('atomically replaces a Ready Score start through REST and MCP without losing its marker', async ({
  page,
  playwright,
}) => {
  await observeStudioReset(page);
  const bridge = new URL(bridgeOrigin!);
  await openWorkspace(page);
  const envelope = JSON.parse(await readFile(queue, 'utf8')) as StudioEnvelope;
  const { graph } = envelope;
  const project = getStudioProject(graph)!;
  const [opening, later] = project.markers!;
  const [openingCue, laterCue] = project.cues!;
  openingCue.action = { kind: 'wait', signal: 'openingOnly' };
  laterCue.action = { kind: 'wait', signal: 'laterOnly' };
  const scenarioId = 'ready-variant';
  graph.simulation!.scenarios = [{ id: scenarioId, name: 'Checkout variant', overrides: {} }];
  const physicsScenarioId = randomUUID();
  project.physics = { id: randomUUID(), pixelsPerMetre: 100, gravityMps2: 9.81 };
  project.bodies = [];
  project.physicsScenarios = [{ id: physicsScenarioId, name: 'Empty Stage', initialBodyIds: [] }];
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'bridge-ready-start.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const graphPath = `/diagrams/${graph.diagram.id}`;
    const studio = `${graphPath}/studio`;
    const runs = `${studio}/runs`;
    const token = (run: Run) => ({
      runId: run.id,
      snapshotId: run.snapshotId!,
      resetRevision: run.resetRevision!,
    });
    await score
      .getByRole('combobox', { name: 'Score scenario', exact: true })
      .selectOption(scenarioId);
    await score
      .getByRole('combobox', { name: 'Physics scenario', exact: true })
      .selectOption(physicsScenarioId);
    await score.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(score.getByText('Waiting for openingOnly', { exact: true })).toBeVisible();
    await score.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(score.getByText('Ready', { exact: true })).toBeVisible();

    await bridgeAccess(page, request, 'read', bridge);
    const document = await rest<StudioDocument>(studio);
    expect(document.capabilities.replaceReady).toBe(true);
    const original = `${runs}/${document.activeRunId}`;
    const ready = await rest<Run>(original);
    const options = {
      seed: ready.seed,
      durationSeconds: ready.durationSeconds,
      scenarioId,
      physicsScenarioId,
    };
    expect(ready).toMatchObject({
      ...options,
      resetRevision: 1,
      snapshotId: expect.any(Number),
      state: { tick: 0, pendingInputs: 0, score: { started: false, position: { frame: 0 } } },
    });
    const baseVersion = document.baseVersion;
    const proposal = { baseVersion, start: { markerId: later.id }, replaceReady: token(ready) };
    await rest(runs, 'POST', proposal, 403);
    await mcp(runs, 'POST', proposal, 403);
    expect(await mcp<Run>(original)).toEqual(ready);
    await bridgeAccess(page, request, 'write');
    const saved = await readGraphAfterGrant(request, graphPath);
    for (const transport of [rest, mcp]) {
      await transport(runs, 'POST', { ...proposal, seed: ready.seed }, 422);
      await transport(
        runs,
        'POST',
        { ...proposal, replacePreview: { runId: ready.id, snapshotId: ready.snapshotId } },
        422,
      );
      await transport(
        runs,
        'POST',
        { ...proposal, replaceReady: { runId: ready.id, snapshotId: ready.snapshotId } },
        422,
      );
      await transport(
        runs,
        'POST',
        { ...proposal, replaceReady: { ...token(ready), resetRevision: 0 } },
        409,
      );
    }
    expect(await rest<Run>(original)).toEqual(ready);
    const marker = score.getByRole('combobox', { name: 'Score marker', exact: true });
    await marker.selectOption(opening.id);

    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const [opened, retry] = await Promise.all([
      rest<Run>(runs, 'POST', proposal, 201, operationId),
      mcp<Run>(runs, 'POST', proposal, 201, operationId),
    ]);
    expect(opened).toEqual(retry);
    expect(opened.id).not.toBe(ready.id);
    expect(opened).toMatchObject({
      ...options,
      resetRevision: 0,
      status: 'paused',
      state: {
        tick: 0,
        trace: [],
        score: { started: false, position: { sceneId: later.sceneId, frame: later.frame } },
      },
    });
    await rest(original, 'GET', undefined, 404);
    const markerPath = `${runs}/${opened.id}`;
    await expect(marker).toHaveValue(later.id);
    await score.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(score.getByText('Waiting for laterOnly', { exact: true })).toBeVisible();
    const trace = (await rest<Run>(markerPath)).state!.trace;
    expect(trace.filter(({ kind }) => kind === 'arrival' || kind === 'cue')).toEqual([
      expect.objectContaining({ kind: 'arrival', via: 'start', markerId: later.id, tick: 0 }),
      expect.objectContaining({ kind: 'cue', cueId: laterCue.id, tick: 0 }),
    ]);

    const resetAtMarker = await rest<Run>(`${markerPath}/controls`, 'POST', { kind: 'reset' });
    await mcp(`${markerPath}/controls`, 'POST', { kind: 'signal', signal: 'keep queued input' });
    const queued = await rest<Run>(markerPath);
    expect(queued.state?.pendingInputs).toBe(1);
    await rest(runs, 'POST', { baseVersion, replaceReady: token(queued) }, 409);
    expect(await mcp<Run>(markerPath)).toEqual(queued);
    const reset = await mcp<Run>(`${markerPath}/controls`, 'POST', { kind: 'reset' });
    expect(reset.resetRevision).toBeGreaterThan(resetAtMarker.resetRevision!);
    const position = { sceneId: opening.sceneId, frame: 12 };
    const exact = await mcp<Run>(
      runs,
      'POST',
      { baseVersion, start: position, replaceReady: token(reset) },
      201,
    );
    expect(exact).toMatchObject({ ...options, state: { score: { position, started: false } } });
    const sceneStart = await rest<Run>(
      runs,
      'POST',
      { baseVersion, replaceReady: token(exact) },
      201,
    );
    expect(sceneStart).toMatchObject({
      ...options,
      state: {
        tick: 0,
        score: { position: { sceneId: opening.sceneId, frame: 0 }, started: false },
      },
    });
    const sceneRun = `${runs}/${sceneStart.id}`;
    await page.evaluate(() => ((window as StudioResetProbe).holdStudioReset = true));
    await score.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => !!(window as StudioResetProbe).releaseStudioReset))
      .toBe(true);
    await rest(
      runs,
      'POST',
      { baseVersion, start: position, replaceReady: token(sceneStart) },
      409,
    );
    await mcp(runs, 'POST', { baseVersion, start: position, replaceReady: token(sceneStart) }, 409);
    expect(await mcp<Run>(sceneRun)).toEqual(sceneStart);
    await page.evaluate(() => (window as StudioResetProbe).releaseStudioReset!());
    await expect.poll(async () => (await rest<Run>(sceneRun)).resetRevision).toBe(1);
    expect(await rest<Graph>(graphPath)).toEqual(saved);
    await rest(`${sceneRun}/controls`, 'POST', { kind: 'stop' });
  } finally {
    await request.dispose();
  }
});

test('restarts a completed Score run from its captured opening and respects a later Pause', async ({
  page,
  playwright,
}) => {
  await observeStudioReset(page);
  const bridge = new URL(bridgeOrigin!);
  await openWorkspace(page);
  const envelope = JSON.parse(await readFile(queue, 'utf8')) as StudioEnvelope;
  const { graph } = envelope;
  const project = getStudioProject(graph)!;
  const [opening, later] = project.markers!;
  delete project.cues;
  const scenarioId = 'restart-variant';
  graph.simulation!.scenarios = [{ id: scenarioId, name: 'Checkout variant', overrides: {} }];
  const physicsScenarioId = randomUUID();
  project.physics = { id: randomUUID(), pixelsPerMetre: 100, gravityMps2: 9.81 };
  project.bodies = [];
  project.physicsScenarios = [{ id: physicsScenarioId, name: 'Empty Stage', initialBodyIds: [] }];
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'bridge-completed-score-restart.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const graphPath = `/diagrams/${graph.diagram.id}`;
    const studio = `${graphPath}/studio`;
    const runs = `${studio}/runs`;
    const score = page.getByRole('region', { name: 'Score controls', exact: true });
    const play = score.getByRole('button', { name: 'Play', exact: true });
    const marker = score.getByRole('combobox', { name: 'Score marker', exact: true });
    const activeRunId = async () => (await rest<StudioDocument>(studio)).activeRunId;
    const readRun = async () => {
      const id = await activeRunId();
      return id ? rest<Run>(`${runs}/${id}`) : undefined;
    };
    const startArrival = ({ id, sceneId, frame }: typeof opening) => ({
      kind: 'arrival',
      via: 'start',
      markerId: id,
      tick: 0,
      position: { sceneId, frame },
    });
    await bridgeAccess(page, request, 'write', bridge);
    const saved = await rest<Graph>(graphPath);
    const options = {
      baseVersion: saved.diagram.version,
      seed: 431,
      durationSeconds: 0.3,
      scenarioId,
      physicsScenarioId,
    };
    const first = await rest<Run>(runs, 'POST', { ...options, start: { markerId: later.id } }, 201);
    const firstControls = `${runs}/${first.id}/controls`;
    await mcp(firstControls, 'POST', { kind: 'play' });
    await expect
      .poll(readRun)
      .toMatchObject({ ...options, id: first.id, status: 'completed', resetRevision: 0 });
    const before = (await readRun())!;
    expect(before.state?.trace[0]).toMatchObject(startArrival(later));
    for (const transport of [rest, mcp])
      await transport(firstControls, 'POST', { kind: 'play' }, 409);
    expect(await readRun()).toEqual(before);
    await expect(marker).toHaveValue(later.id);
    await expect(marker).toBeDisabled();
    await play.click();
    await expect
      .poll(readRun)
      .toMatchObject({ ...options, id: first.id, status: 'completed', resetRevision: 1 });
    expect((await readRun())?.state).toEqual(before.state);

    await mcp(firstControls, 'POST', { kind: 'reset' });
    await expect(marker).toBeEnabled();
    await marker.selectOption(opening.id);
    await play.click();
    await expect
      .poll(async () => {
        const id = await activeRunId();
        return !!id && id !== first.id;
      })
      .toBe(true);
    await expect.poll(readRun).toMatchObject({ ...options, status: 'completed', resetRevision: 0 });
    const changed = (await readRun())!;
    expect(changed.state?.trace[0]).toMatchObject(startArrival(opening));
    const changedControls = `${runs}/${changed.id}/controls`;
    await page.evaluate(() => ((window as StudioResetProbe).holdStudioReset = true));
    await play.click();
    await expect
      .poll(() => page.evaluate(() => !!(window as StudioResetProbe).releaseStudioReset))
      .toBe(true);
    await rest(changedControls, 'POST', { kind: 'pause' });
    await page.evaluate(() => (window as StudioResetProbe).releaseStudioReset!());
    await expect(score.getByText('Ready', { exact: true })).toBeVisible();
    expect(await readRun()).toMatchObject({
      ...options,
      id: changed.id,
      status: 'paused',
      resetRevision: 1,
      state: {
        tick: 0,
        trace: [],
        score: { started: false, position: { sceneId: opening.sceneId, frame: opening.frame } },
      },
    });
    await play.click();
    await expect
      .poll(readRun)
      .toMatchObject({ ...options, id: changed.id, status: 'completed', resetRevision: 1 });
    expect((await readRun())?.state).toEqual(changed.state);
    expect(await rest<Graph>(graphPath)).toEqual(saved);
    await mcp(changedControls, 'POST', { kind: 'stop' });
  } finally {
    await request.dispose();
  }
});

async function importExplainFixture(page: Page, withPhysics = false) {
  const envelope = JSON.parse(await readFile(queue, 'utf8')) as StudioEnvelope;
  const { graph } = envelope;
  const project = getStudioProject(graph)!;
  const [normal, rush] = project.markers!;
  delete project.cues;
  const model = graph.simulation!;
  const work = model.nodes.find(({ type }) => type === 'work')!;
  const scenarioId = 'two-checkout-staff';
  model.scenarios = [
    {
      id: scenarioId,
      name: 'Two cashiers',
      overrides: { nodes: { [work.id]: { work: { capacity: 2 } } } },
    },
  ];
  const start = {
    id: randomUUID(),
    title: 'Follow arrivals',
    instruction: 'Observe the current checkout.',
    nodeIds: [],
    edgeIds: [],
    score: { markerId: normal.id, mode: 'continue' as const },
    pauseForExperiment: true,
  };
  const compare = {
    ...start,
    id: randomUUID(),
    title: 'Inspect the queue',
    nodeIds: [work.id],
    score: { markerId: rush.id, mode: 'continue' as const },
  };
  project.explainSteps = [start, compare];
  if (withPhysics) {
    const example = getStudioProject(createStudioPhysicsExample('impulse'))!;
    project.physics = example.physics;
    project.bodies = example.bodies;
  }
  envelope.graph = withStudioProject(graph, project);
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'explain-bridge.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  return { graph: envelope.graph, normal, rush, work, scenarioId, start, compare };
}

async function readGraphAfterGrant(request: APIRequestContext, path: string): Promise<Graph> {
  let graph: Graph | undefined;
  await expect
    .poll(
      async () => {
        const response = await request.get(`/api/v1${path}`);
        const body = await response.json();
        if (response.status() === 409 && body.error === 'This workspace operation was cancelled.')
          return 409;
        expect(response.status()).toBe(200);
        graph = body as Graph;
        return 200;
      },
      { timeout: 5000 },
    )
    .toBe(200);
  return graph!;
}

test('Stop lets Explain Play start the selected step again through Studio, REST and MCP', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const { graph, normal, rush, start, compare } = await importExplainFixture(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const diagramId = graph.diagram.id;
    const graphPath = `/diagrams/${diagramId}`;
    const studio = `${graphPath}/studio`;
    const runs = `${studio}/runs`;
    const player = page.getByRole('region', { name: 'Diagram player', exact: true });
    const current = player.locator('.presentation-current');
    const score = page.getByRole('region', { name: 'Score controls', exact: true });
    await bridgeAccess(page, request, 'write', bridge);
    const saved = await rest<Graph>(graphPath);
    await rest('/presentation/open', 'POST', { diagramId, source: 'explain', stepId: compare.id });
    await expect(current).toHaveText(compare.title);
    await expect(player).toHaveAttribute('data-status', 'paused');
    const activeRunId = async () => (await rest<StudioDocument>(studio)).activeRunId;
    let active = (await activeRunId())!;

    for (const transport of ['rest', 'mcp', 'editor'] as const) {
      await test.step(`Stop and play again from the same step (${transport})`, async () => {
        if (transport === 'editor')
          await score.getByRole('button', { name: 'Stop run', exact: true }).press('Enter');
        else
          await client(request, transport)(`${runs}/${active}/controls`, 'POST', { kind: 'stop' });
        await expect(current).toHaveText(compare.title);
        await expect(player).toHaveAttribute('data-status', 'paused');
        await expect(player.getByText('Experiment paused', { exact: true })).toBeHidden();
        await expect(
          player.getByText('Run stopped. Choose Play to start this step again.', { exact: true }),
        ).toBeVisible();
        expect(await mcp('/presentation')).toMatchObject({
          explainStepId: compare.id,
          status: 'paused',
        });
        expect(await activeRunId()).toBeUndefined();
        expect((await request.get(`/api/v1${runs}/${active}`)).status()).toBe(404);

        if (transport === 'editor')
          await player
            .getByRole('button', { name: 'Play presentation', exact: true })
            .press('Enter');
        else
          expect(
            await client(request, transport === 'rest' ? 'mcp' : 'rest')(
              '/presentation/play',
              'POST',
              {},
            ),
          ).toMatchObject({ explainStepId: compare.id, status: 'playing' });
        await expect(player).toHaveAttribute('data-status', 'playing');
        const fresh = await activeRunId();
        expect(fresh).toBeTruthy();
        expect(fresh).not.toBe(active);
        active = fresh!;
        const run = await mcp<Run>(`${runs}/${active}`);
        expect(run).toMatchObject({ resetRevision: 0, status: 'running' });
        expect(
          run.state?.trace.filter((entry) => entry.kind === 'arrival' && entry.via === 'start'),
        ).toEqual([expect.objectContaining({ via: 'start', markerId: rush.id, tick: 0 })]);
        expect(run.state?.inputs).toEqual([]);
      });
    }

    await player.getByRole('button', { name: 'Restart Explain', exact: true }).press('Enter');
    await expect(current).toHaveText(start.title);
    await expect(player).toHaveAttribute('data-status', 'paused');
    expect(await mcp<Run>(`${runs}/${await activeRunId()}`)).toMatchObject({
      status: 'paused',
      state: { tick: 0, score: { position: { sceneId: normal.sceneId, frame: normal.frame } } },
    });
    expect(await rest<Graph>(graphPath)).toEqual(saved);
  } finally {
    await request.dispose();
  }
});

test('plays a completed Studio Explain run again through the editor, REST and MCP', async ({
  page,
  playwright,
}) => {
  await observeStudioReset(page);
  const bridge = new URL(bridgeOrigin!);
  const { graph, normal, rush, scenarioId, start, compare } = await importExplainFixture(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const diagramId = graph.diagram.id;
    const graphPath = `/diagrams/${diagramId}`;
    const studio = `${graphPath}/studio`;
    const runs = `${studio}/runs`;
    const player = page.getByRole('region', { name: 'Diagram player', exact: true });
    const current = player.locator('.presentation-current');
    const replay = player.getByRole('button', { name: 'Replay', exact: true });
    await bridgeAccess(page, request, 'write', bridge);
    const saved = await rest<Graph>(graphPath);
    const options = {
      baseVersion: saved.diagram.version,
      seed: 431,
      durationSeconds: 0.6,
      scenarioId,
    };
    const original = await rest<Run>(
      runs,
      'POST',
      { ...options, start: { markerId: rush.id } },
      201,
    );
    const readRun = () => mcp<Run>(`${runs}/${original.id}`);
    await mcp('/presentation/open', 'POST', { diagramId, source: 'explain', stepId: compare.id });
    await expect(current).toHaveText(compare.title);
    await rest('/presentation/play', 'POST', {});
    await expect.poll(readRun).toMatchObject({ status: 'completed', resetRevision: 0 });

    for (const [index, transport] of [rest, mcp].entries()) {
      expect(await transport('/presentation/play', 'POST', {})).toMatchObject({
        explainStepId: compare.id,
        status: 'playing',
      });
      await expect.poll(readRun).toMatchObject({
        ...options,
        id: original.id,
        status: 'completed',
        resetRevision: index + 1,
        state: {
          trace: expect.arrayContaining([
            expect.objectContaining({ kind: 'arrival', via: 'start', markerId: rush.id, tick: 0 }),
          ]),
        },
      });
    }

    await replay.press('Enter');
    await expect.poll(readRun).toMatchObject({ status: 'completed', resetRevision: 3 });
    await expect(current).toHaveText(compare.title);
    await expect(replay).toBeFocused();

    await page.evaluate(() => ((window as StudioResetProbe).holdStudioReset = true));
    await replay.press('Enter');
    await expect
      .poll(() => page.evaluate(() => !!(window as StudioResetProbe).releaseStudioReset))
      .toBe(true);
    await player.getByRole('button', { name: 'Pause presentation', exact: true }).press('Enter');
    await page.evaluate(() => (window as StudioResetProbe).releaseStudioReset!());
    await expect.poll(readRun).toMatchObject({
      status: 'paused',
      resetRevision: 4,
      state: {
        tick: 0,
        score: { started: false, position: { sceneId: rush.sceneId, frame: rush.frame } },
      },
    });
    await expect(player).toHaveAttribute('data-status', 'paused');
    await player.getByRole('button', { name: 'Restart Explain', exact: true }).press('Enter');
    await expect(current).toHaveText(start.title);
    await expect(player).toHaveAttribute('data-status', 'paused');
    expect(await mcp('/presentation')).toMatchObject({ explainStepId: start.id, status: 'paused' });
    const { activeRunId } = await rest<StudioDocument>(studio);
    expect(activeRunId).not.toBe(original.id);
    expect(await mcp<Run>(`${runs}/${activeRunId}`)).toMatchObject({
      status: 'paused',
      resetRevision: 0,
      state: { tick: 0, score: { position: { sceneId: normal.sceneId, frame: normal.frame } } },
    });
    expect(await rest<Graph>(graphPath)).toEqual(saved);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP navigate the same Explain Player and respect the captured Score markers', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  const { graph, normal, rush, work, scenarioId, start, compare } = await importExplainFixture(
    page,
    true,
  );
  const [light, heavy] = getStudioProject(graph)!.bodies!;
  const charts = page.locator('.studio-dock-charts');
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Close Charts', exact: true }).click();
  await expect(charts).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: /^Layout saved$/ })).toBeVisible();
  const other = blankGraph('Other workspace diagram');
  other.nodes.push(newNode(other.diagram.id, { title: 'Unrelated Chart node' }));
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'other-diagram.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(other)),
  });
  const otherHeading = page.getByRole('heading', { name: other.diagram.name, level: 1 });
  await expect(otherHeading).toBeVisible();

  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const diagramId = graph.diagram.id;
    const graphPath = `/diagrams/${diagramId}`;
    const studio = `${graphPath}/studio`;
    const readStudio = () => rest<StudioDocument>(studio);
    const readRun = async () => {
      const { activeRunId } = await readStudio();
      expect(activeRunId).toBeDefined();
      return mcp<Run>(`${studio}/runs/${activeRunId}`);
    };
    const player = page.getByRole('region', { name: 'Diagram player', exact: true });
    const current = player.locator('.presentation-current');
    const opening = { diagramId, source: 'explain', stepId: compare.id };

    await bridgeAccess(page, request, 'read', bridge);
    expect((await readStudio()).capabilities.explainPlayback).toBe(true);
    expect(await mcp('/presentation')).toMatchObject({ open: false });
    await rest('/presentation/open', 'POST', opening, 403);
    expect(await mcp('/presentation')).toMatchObject({ open: false });
    await bridgeAccess(page, request, 'write');
    const saved = await readGraphAfterGrant(request, graphPath);
    await mcp('/presentation/open', 'POST', { ...opening, stepId: randomUUID() }, 422);
    await rest('/presentation/open', 'POST', { ...opening, source: 'nodes' }, 422);
    await expect(otherHeading).toBeVisible();
    expect(await mcp('/presentation')).toMatchObject({ open: false });

    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const [opened, retry] = await Promise.all([
      rest<PresentationRuntimeState>('/presentation/open', 'POST', opening, 200, operationId),
      mcp<PresentationRuntimeState>('/presentation/open', 'POST', opening, 200, operationId),
    ]);
    expect(retry).toEqual(opened);
    expect(opened).toMatchObject({
      open: true,
      source: 'explain',
      diagramId,
      explainStepId: compare.id,
      status: 'paused',
      index: 1,
      total: 2,
    });
    await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
    await expect(otherHeading).toHaveCount(0);
    await expect(current).toHaveText(compare.title);
    await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
    await expect(charts.locator(`[data-id="${work.id}"].selected`)).toBeVisible();
    const original = await readRun();
    expect(original).toMatchObject({
      baseVersion: saved.diagram.version,
      status: 'paused',
      state: {
        tick: 0,
        score: { started: true, position: { sceneId: rush.sceneId, frame: rush.frame } },
      },
    });
    expect(original.scenarioId).toBeUndefined();
    expect(original.physicsScenarioId).toBeUndefined();
    expect(original.state!.physics!.bodies.map(({ id }) => id).sort()).toEqual(
      [light.id, heavy.id].sort(),
    );

    expect(await mcp('/presentation/play', 'POST', {})).toMatchObject({ status: 'playing' });
    await expect.poll(async () => (await readRun()).state!.tick).toBeGreaterThan(300);
    expect(await rest('/presentation/pause', 'POST', {})).toMatchObject({ status: 'paused' });
    const paused = await readRun();
    expect(paused.status).toBe('paused');
    expect(await mcp('/presentation/rewind', 'POST', {})).toMatchObject({
      explainStepId: start.id,
      status: 'paused',
    });
    await expect(current).toHaveText(start.title);
    const rewound = await readRun();
    expect(rewound).toMatchObject({
      id: original.id,
      state: { score: { position: { sceneId: normal.sceneId, frame: normal.frame } } },
    });
    expect(rewound.state!.tick).toBeGreaterThan(paused.state!.tick);
    expect(await mcp('/presentation/open', 'POST', opening, 200, operationId)).toEqual(opened);
    expect(await rest('/presentation')).toMatchObject({
      explainStepId: start.id,
      status: 'paused',
    });
    expect((await readRun()).state).toEqual(rewound.state);

    expect(await rest('/presentation/forward', 'POST', {})).toMatchObject({
      explainStepId: compare.id,
      status: 'paused',
      nodeIds: [work.id],
    });
    await expect(current).toHaveText(compare.title);
    const advanced = await readRun();
    expect(advanced).toMatchObject({
      id: original.id,
      status: 'paused',
      state: { score: { position: { sceneId: rush.sceneId, frame: rush.frame } } },
    });
    expect(advanced.state!.tick).toBeGreaterThan(rewound.state!.tick);
    await rest('/presentation/seek', 'POST', { stepId: randomUUID() }, 422);
    await mcp('/presentation/seek', 'POST', { index: 0, stepId: start.id }, 422);
    expect(await rest<Graph>(graphPath)).toEqual(saved);

    const laterMarker = {
      id: randomUUID(),
      sceneId: normal.sceneId,
      frame: 45,
      name: 'Late checkpoint',
    };
    const late = {
      ...start,
      id: randomUUID(),
      title: 'Continue to the newly saved marker',
      score: { mode: 'continue' as const, markerId: laterMarker.id },
    };
    const physicsScenario = {
      id: randomUUID(),
      name: 'Light ball only',
      initialBodyIds: [light.id],
    };
    const reset = {
      ...start,
      id: randomUUID(),
      title: 'Reset with two cashiers',
      score: {
        mode: 'reset' as const,
        markerId: laterMarker.id,
        scenarioId,
        physicsScenarioId: physicsScenario.id,
      },
    };
    const authored = await mcp<AuthoringResult>(`${studio}/commands`, 'POST', {
      baseVersion: saved.diagram.version,
      actions: [
        { type: 'marker.upsert', marker: laterMarker },
        { type: 'physics.scenario.upsert', scenario: physicsScenario },
        { type: 'explainStep.upsert', step: late },
        { type: 'explainStep.upsert', step: reset },
      ],
    });
    const edited = await rest<Graph>(graphPath);
    expect(edited.diagram.version).toBe(authored.baseVersion);
    expect(
      await rest(
        `${studio}/commands`,
        'POST',
        {
          baseVersion: authored.baseVersion,
          actions: [{ type: 'physics.scenario.remove', scenarioId: physicsScenario.id }],
        },
        422,
      ),
    ).toMatchObject({ code: 'STUDIO_PHYSICS_SCENARIO_IN_USE' });
    await expect.poll(() => rest('/presentation')).toMatchObject({ open: true, total: 4 });
    expect(await rest('/presentation/seek', 'POST', { index: 2 })).toMatchObject({
      explainStepId: late.id,
      status: 'error',
      message: expect.stringContaining('The marker was added after this run started.'),
    });
    await expect(charts).toBeHidden();
    expect((await readRun()).state).toEqual(advanced.state);

    expect(await mcp('/presentation/seek', 'POST', { stepId: reset.id })).toMatchObject({
      explainStepId: reset.id,
      status: 'paused',
    });
    await expect(current).toHaveText(reset.title);
    const fresh = await readRun();
    expect(fresh).toMatchObject({
      baseVersion: authored.baseVersion,
      scenarioId,
      physicsScenarioId: physicsScenario.id,
      status: 'paused',
      state: {
        tick: 0,
        score: { position: { sceneId: laterMarker.sceneId, frame: laterMarker.frame } },
        model: { nodes: { [work.id]: { capacity: 2 } } },
        physics: { bodies: [{ id: light.id }] },
      },
    });
    expect(fresh.id).not.toBe(original.id);
    expect(await rest('/presentation/seek', 'POST', { stepId: compare.id })).toMatchObject({
      explainStepId: compare.id,
      status: 'paused',
    });
    expect(await readRun()).toMatchObject({
      id: fresh.id,
      scenarioId,
      physicsScenarioId: physicsScenario.id,
      state: { physics: { bodies: [{ id: light.id }] } },
    });
    expect(await rest('/presentation/restart', 'POST', {})).toMatchObject({
      explainStepId: start.id,
      status: 'paused',
    });
    await expect(current).toHaveText(start.title);
    const restarted = await readRun();
    expect(restarted.id).not.toBe(fresh.id);
    expect(restarted.scenarioId).toBeUndefined();
    expect(restarted.physicsScenarioId).toBeUndefined();
    expect(restarted.state!.physics!.bodies.map(({ id }) => id).sort()).toEqual(
      [light.id, heavy.id].sort(),
    );
    expect(restarted.state).toMatchObject({
      tick: 0,
      score: { position: { sceneId: normal.sceneId, frame: normal.frame } },
    });
    expect(await mcp('/presentation/close', 'POST', {})).toMatchObject({ open: false });
    await expect(player).toBeHidden();
    await expect(charts).toBeHidden();
    expect(await rest<Graph>(graphPath)).toEqual(edited);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP author ordered experiment controls and change the same paused Explain run', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const { graph, start, compare, work } = await importExplainFixture(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const diagramPath = `/diagrams/${graph.diagram.id}`;
    const studio = `${diagramPath}/studio`;
    const commandPath = `${studio}/commands`;
    await bridgeAccess(page, request, 'write', bridge);
    await readGraphAfterGrant(request, diagramPath);
    const original = await rest<StudioDocument>(studio);
    const model = graph.simulation!;
    const source = model.nodes.find(({ type }) => type === 'source')!;
    const edge = model.edges.find(({ sourceNodeId }) => sourceNodeId === source.id)!;
    const connection: StudioExploreControl = {
      id: randomUUID(),
      label: 'Send arrivals to checkout',
      help: '',
      unit: '',
      target: { kind: 'edge-enabled', edgeId: edge.id },
      input: { kind: 'boolean', initial: true },
    };
    const staffing: StudioExploreControl = {
      id: randomUUID(),
      label: 'Experiment checkout staffing',
      help: '',
      unit: 'workers',
      target: { kind: 'work-capacity', nodeId: work.id },
      input: { kind: 'number', initial: 1, min: 1, max: 4, step: 1 },
    };
    const experiment = { ...start, exploreControlIds: [staffing.id, connection.id] };
    const noControls = { ...compare, exploreControlIds: [] };
    const batch = {
      baseVersion: original.baseVersion,
      actions: [
        { type: 'exploreControl.upsert', control: connection },
        { type: 'exploreControl.upsert', control: staffing },
        { type: 'explainStep.upsert', step: experiment },
        { type: 'explainStep.upsert', step: noControls },
      ],
    };
    await rest(
      `${commandPath}/validate`,
      'POST',
      {
        ...batch,
        actions: [
          ...batch.actions.slice(0, 2),
          {
            type: 'explainStep.upsert',
            step: { ...experiment, exploreControlIds: [randomUUID()] },
          },
        ],
      },
      422,
    );
    await mcp(
      `${commandPath}/validate`,
      'POST',
      {
        ...batch,
        actions: [
          ...batch.actions.slice(0, 2),
          {
            type: 'explainStep.upsert',
            step: { ...experiment, exploreControlIds: [staffing.id, staffing.id] },
          },
        ],
      },
      422,
    );
    expect(await mcp<StudioDocument>(studio)).toEqual(original);
    const authored = await rest<AuthoringResult>(commandPath, 'POST', batch);
    expect(await mcp<StudioDocument>(studio)).toMatchObject({
      baseVersion: authored.baseVersion,
      project: { explainSteps: [experiment, noControls] },
    });
    expect(
      await mcp(
        `${commandPath}/validate`,
        'POST',
        {
          baseVersion: authored.baseVersion,
          actions: [{ type: 'exploreControl.remove', controlId: staffing.id }],
        },
        422,
      ),
    ).toMatchObject({ code: 'STUDIO_EXPLORE_CONTROL_IN_USE' });
    const saved = await rest<Graph>(diagramPath);

    const runState = {
      open: true,
      source: 'explain',
      explainStepId: experiment.id,
      status: 'paused',
    };
    expect(
      await mcp('/presentation/open', 'POST', { source: 'explain', stepId: experiment.id }),
    ).toMatchObject(runState);
    const { activeRunId } = await rest<StudioDocument>(studio);
    expect(activeRunId).toBeDefined();
    const runPath = `${studio}/runs/${activeRunId}`;
    await rest(`${runPath}/controls`, 'POST', {
      kind: 'explore-set',
      controlId: connection.id,
      value: false,
    });
    await expect
      .poll(() => mcp<Run>(runPath))
      .toMatchObject({
        id: activeRunId,
        status: 'paused',
        state: { explore: { values: { [connection.id]: false }, pendingValues: {} } },
      });
    await mcp(`${runPath}/controls`, 'POST', {
      kind: 'explore-set',
      controlId: staffing.id,
      value: 3,
    });
    await expect
      .poll(() => rest<Run>(runPath))
      .toMatchObject({
        id: activeRunId,
        status: 'paused',
        state: {
          explore: {
            values: { [connection.id]: false, [staffing.id]: 3 },
            changes: [
              { controlId: connection.id, value: false, source: 'user' },
              { controlId: staffing.id, value: 3, source: 'user' },
            ],
          },
        },
      });
    expect(await rest('/presentation')).toMatchObject(runState);
    expect(await rest<Graph>(diagramPath)).toEqual(saved);
  } finally {
    await request.dispose();
  }
});

test('makes Explain controls available after Reset interrupts an Explore value awaiting publication', async ({
  page,
  playwright,
}) => {
  const graph = createStudioExploreExample('queue');
  const project = getStudioProject(graph)!;
  const [load] = project.exploreControls!;
  const previousValue = 5400;
  const nextValue = 1800;
  const step = {
    id: randomUUID(),
    title: 'Try the offered load',
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    exploreControlIds: [load.id],
    pauseForExperiment: true,
  };
  project.explainSteps = [step];
  await page.addInitScript(
    ({ controlId, value }) => {
      const observed = window as Window & { releaseExploreStates?: () => void };
      class ObservedStudioWorker extends Worker {
        override set onmessage(listener: Worker['onmessage']) {
          const held: MessageEvent[] = [];
          super.onmessage = listener
            ? (event: MessageEvent<StudioWorkerUpdate>) => {
                const update = event.data;
                if (
                  update.kind === 'studio-state' &&
                  update.resetRevision === 0 &&
                  update.state.explore?.values[controlId] === value
                ) {
                  held.push(event);
                  observed.releaseExploreStates ??= () => {
                    observed.releaseExploreStates = undefined;
                    for (const state of held.splice(0)) listener.call(this, state);
                  };
                  return;
                }
                listener.call(this, event);
              }
            : null;
        }
      }
      window.Worker = ObservedStudioWorker;
    },
    { controlId: load.id, value: previousValue },
  );
  await openWorkspace(page);
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'explain-explore-reset.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  const bridge = new URL(bridgeOrigin!);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    await bridgeAccess(page, request, 'write', bridge);
    await rest('/presentation/open', 'POST', { source: 'explain' });
    const { activeRunId } = await rest<StudioDocument>(studio);
    const run = `${studio}/runs/${activeRunId}`;
    const player = page.getByRole('region', { name: 'Diagram player', exact: true });
    const value = player.getByRole('spinbutton', { name: 'Offered load value', exact: true });
    const apply = player.getByRole('button', { name: 'Apply Offered load', exact: true });
    await value.fill(String(previousValue));
    await apply.click();
    await expect
      .poll(() =>
        page.evaluate(
          () => !!(window as Window & { releaseExploreStates?: () => void }).releaseExploreStates,
        ),
      )
      .toBe(true);
    await expect(value).toBeDisabled();
    await mcp(`${run}/controls`, 'POST', { kind: 'reset' });
    expect(await rest<Run>(run)).toMatchObject({
      resetRevision: 1,
      state: { inputs: [], explore: { values: { [load.id]: load.input.initial } } },
    });
    await expect(value).toBeEnabled({ timeout: 2000 });
    await expect(value).toHaveValue(String(load.input.initial));
    await value.fill(String(nextValue));
    await apply.click();
    await expect(player.getByText('1800 items/hour', { exact: true })).toBeVisible();
    await page.evaluate(() =>
      (window as Window & { releaseExploreStates?: () => void }).releaseExploreStates?.(),
    );
    expect(await rest<Run>(run)).toMatchObject({
      resetRevision: 1,
      state: {
        inputs: [{ intent: { kind: 'explore-set', controlId: load.id, value: nextValue } }],
        explore: { values: { [load.id]: nextValue } },
      },
    });
  } finally {
    await request.dispose();
  }
});

test('REST and MCP run markerless Explain playback on the same captured model', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  await openWorkspace(page);
  const graph = createStudioExploreExample('queue');
  const project = getStudioProject(graph)!;
  const [load] = project.exploreControls!;
  const observe = {
    id: randomUUID(),
    title: 'Run the markerless queue',
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    pauseForExperiment: false,
    exploreControlIds: [load.id],
  };
  const experiment = {
    ...observe,
    id: randomUUID(),
    title: 'Pause for offered load',
    pauseForExperiment: true,
  };
  project.explainSteps = [observe, experiment];
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'markerless-explain-bridge.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const diagramPath = `/diagrams/${graph.diagram.id}`;
    const studio = `${diagramPath}/studio`;
    await bridgeAccess(page, request, 'write', bridge);
    const saved = await readGraphAfterGrant(request, diagramPath);
    expect(await mcp<StudioDocument>(studio)).toMatchObject({ project: { scenes: [] } });
    expect(await mcp('/presentation/open', 'POST', { source: 'explain' })).toMatchObject({
      explainStepId: observe.id,
      status: 'playing',
    });
    const { activeRunId } = await rest<StudioDocument>(studio);
    expect(activeRunId).toBeDefined();
    const path = `${studio}/runs/${activeRunId}`;
    await expect.poll(async () => (await rest<Run>(path)).state?.tick).toBeGreaterThan(200);

    expect(await rest('/presentation/forward', 'POST', {})).toMatchObject({
      explainStepId: experiment.id,
      status: 'paused',
    });
    const paused = await mcp<Run>(path);
    expect(paused).toMatchObject({ id: activeRunId, status: 'paused' });
    expect(await rest<Run>(path)).toEqual(paused);
    await mcp(`${path}/controls`, 'POST', { kind: 'explore-set', controlId: load.id, value: 5400 });
    await expect
      .poll(() => rest<Run>(path))
      .toMatchObject({
        status: 'paused',
        state: { explore: { values: { [load.id]: 5400 } } },
      });
    const adjusted = await mcp<Run>(path);
    expect(adjusted.state!.tick).toBeLessThanOrEqual(paused.state!.tick + 3);
    expect(await rest<Run>(path)).toEqual(adjusted);

    expect(await mcp('/presentation/rewind', 'POST', {})).toMatchObject({
      explainStepId: observe.id,
      status: 'playing',
    });
    await expect
      .poll(() => rest<Run>(path))
      .toMatchObject({
        id: activeRunId,
        status: 'running',
        state: { explore: { values: { [load.id]: 5400 } } },
      });
    await expect
      .poll(async () => (await mcp<Run>(path)).state?.tick)
      .toBeGreaterThan(paused.state!.tick + 200);

    expect(await rest('/presentation/restart', 'POST', {})).toMatchObject({
      explainStepId: observe.id,
      status: 'playing',
    });
    await expect
      .poll(() => mcp<Run>(path))
      .toMatchObject({
        id: activeRunId,
        status: 'running',
        state: { explore: { values: { [load.id]: 3600 } }, inputs: [] },
      });
    expect((await rest<StudioDocument>(studio)).activeRunId).toBe(activeRunId);
    expect(await rest<Graph>(diagramPath)).toEqual(saved);
  } finally {
    await request.dispose();
  }
});

test('Explain navigates between a saved 3D camera and Stage in the connected browser', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const { graph, start, compare } = await importExplainFixture(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const { baseVersion } = await rest<StudioDocument>(studio);
    await rest(`${studio}/commands`, 'POST', {
      baseVersion,
      actions: [
        {
          type: 'explainStep.upsert',
          step: {
            ...compare,
            nodeIds: [],
            view: {
              mode: '3d',
              camera: { position: { x: 4, y: 3, z: 12 }, target: { x: 0, y: 0, z: 0 } },
            },
          },
        },
      ],
    });
    await page.getByRole('button', { name: '3D view', exact: true }).click();
    const charts = page.locator('.studio-dock-charts');
    const stage = page.locator('.studio-dock-stage');
    const spatial = charts.getByTestId('spatial-view');
    await expect(spatial).toHaveAttribute('data-renderer', 'ready');
    await expect(stage).toBeHidden();

    expect(
      await mcp('/presentation/open', 'POST', { source: 'explain', stepId: compare.id }),
    ).toMatchObject({ explainStepId: compare.id, status: 'paused', nodeIds: [] });
    await expect(spatial).toBeVisible();
    await expect(charts).toHaveAttribute('data-audience-target', 'true');
    expect(await rest('/presentation/rewind', 'POST', {})).toMatchObject({
      explainStepId: start.id,
      status: 'paused',
    });
    await expect(stage).toBeVisible();
    await expect(spatial).toBeHidden();
    expect(await mcp('/presentation/forward', 'POST', {})).toMatchObject({
      explainStepId: compare.id,
      status: 'paused',
    });
    await expect(spatial).toBeVisible();
    expect(await mcp('/presentation/close', 'POST', {})).toMatchObject({ open: false });
    await expect(spatial).toBeVisible();
    await expect(stage).toBeHidden();
    await expect(charts).not.toHaveAttribute('data-audience-target');
  } finally {
    await request.dispose();
  }
});

test('revoking the bridge grant during Explain camera movement prevents a run from starting', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  const { graph, compare, work } = await importExplainFixture(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  let workersStarted = 0;
  page.on('worker', (worker) => {
    if (new URL(worker.url()).pathname === '/src/simulation/worker.ts') workersStarted++;
  });
  try {
    const rest = client(request, 'rest');
    await bridgeAccess(page, request, 'write', bridge);
    const graphPath = `/diagrams/${graph.diagram.id}`;
    const studio = `${graphPath}/studio`;
    const saved = await rest<Graph>(graphPath);
    const open = { source: 'explain', stepId: compare.id };

    for (const transport of ['rest', 'mcp'] as const) {
      await test.step(`Revoke ${transport.toUpperCase()} while its camera request is pending`, async () => {
        if (transport === 'mcp') {
          await bridgeAccess(page, request, 'write');
          await readGraphAfterGrant(request, graphPath);
        }
        const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
        const gate = await page.evaluateHandle(() => {
          let focus: { nodeId: string; requestId: number } | undefined;
          const hold = (event: Event) => {
            focus = (event as CustomEvent<typeof focus>).detail;
            event.stopImmediatePropagation();
          };
          window.addEventListener('visualnerve:presentation-focus', hold, true);
          return {
            target: () => focus?.nodeId,
            release: () => {
              window.removeEventListener('visualnerve:presentation-focus', hold, true);
              if (focus)
                window.dispatchEvent(
                  new CustomEvent('visualnerve:presentation-arrived', {
                    detail: { requestId: focus.requestId },
                  }),
                );
            },
          };
        });
        const pending = (async () => {
          if (transport === 'rest') {
            const response = await request.post('/api/v1/presentation/open', {
              data: open,
              headers: { [operationHeader]: operationId },
            });
            return { status: response.status(), body: await response.json() };
          }
          const response = await request.post('/mcp', {
            data: {
              jsonrpc: '2.0',
              id: randomUUID(),
              method: 'tools/call',
              params: {
                name: 'visual_nerve_request',
                arguments: { path: '/presentation/open', method: 'POST', data: open, operationId },
              },
            },
          });
          expect(response.ok()).toBe(true);
          const envelope = await response.json();
          expect(envelope.error).toBeUndefined();
          expect(envelope.result.isError).toBe(true);
          const { status, body } = envelope.result.structuredContent;
          return { status, body };
        })();
        void pending.catch(() => undefined);
        try {
          await expect.poll(() => gate.evaluate((control) => control.target())).toBe(work.id);
          expect((await rest<StudioDocument>(studio)).activeRunId).toBeUndefined();
          await bridgeAccess(page, request, 'read');
          const reply = await pending;
          if (reply.status === 403) expect(reply.body.error).toMatch(/grant was revoked/i);
          else
            expect(reply).toMatchObject({
              status: 503,
              body: {
                code: 'OPERATION_OUTCOME_UNKNOWN',
                operationId,
                state: 'unknown',
                error: expect.stringContaining('The browser disconnected after dispatch.'),
              },
            });
        } finally {
          await gate.evaluate((control) => control.release());
          await gate.dispose();
        }
        expect(await readGraphAfterGrant(request, graphPath)).toEqual(saved);
        await client(request, transport)('/presentation/open', 'POST', open, 403);
        expect((await rest<StudioDocument>(studio)).activeRunId).toBeUndefined();
        expect(workersStarted).toBe(0);
      });
    }
  } finally {
    await request.dispose();
  }
});

test('REST and MCP preserve compressed Cast audio across import and replacement', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const graphPath = '/diagrams/' + graph.diagram.id;
    const path = graphPath + '/studio';
    const commands = path + '/commands';
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioAudioFormats).toEqual([
      'audio/wav',
      'audio/mpeg',
      'audio/ogg',
      'audio/flac',
    ]);
    const actions = await Promise.all(
      [
        ['chime.mp3', 'audio/mpeg'],
        ['chime-vorbis.ogg', 'audio/ogg'],
        ['chime-opus.ogg', 'audio/ogg'],
        ['chime.flac', 'audio/flac'],
      ].map(async ([name, mime]) => ({
        type: 'cast.media.import',
        name,
        mime,
        castId: randomUUID(),
        data: (
          await readFile(new URL('../../src/studio/template-fixtures/' + name, import.meta.url))
        ).toString('base64'),
      })),
    );
    const batch = { baseVersion: initial.baseVersion, actions };
    for (const bad of [
      { ...actions[0], mime: 'audio/flac' },
      { ...actions[1], mime: 'audio/opus' },
      { ...actions[2], data: actions[2].data.slice(0, 128) },
    ]) {
      const wrong = { ...batch, actions: [actions[3], bad] };
      const expected = await mcp(commands + '/validate', 'POST', wrong, 422);
      expect(await rest(commands, 'POST', wrong, 422)).toEqual(expected);
    }
    expect(await mcp(path)).toEqual(initial);
    const receipt = await mcp<AuthoringResult>(commands, 'POST', batch);
    const saved = await rest<StudioDocument>(path);
    const originals = getStudioProject(await rest<Graph>(graphPath))!.mediaAssets!;
    expect(originals).toHaveLength(4);
    for (const [index, action] of actions.entries()) {
      const asset = {
        id: receipt.results[index].assetId,
        kind: 'audio',
        mime: action.mime,
        durationMs: 2000,
      };
      expect(originals[index]).toMatchObject({ ...asset, data: action.data });
      expect(saved.project!.mediaAssets![index]).toMatchObject(asset);
      expect(saved.project!.mediaAssets![index]).not.toHaveProperty('data');
    }
    const original = saved.project!.cast.find((m) => m.id === actions[0].castId)!;
    const cuePoints = [{ name: 'Start', timeMs: 1200 }];
    const changed = await rest<AuthoringResult>(commands, 'POST', {
      baseVersion: receipt.baseVersion,
      actions: [
        {
          type: 'cast.upsert',
          member: { ...original, content: { ...original.content, cuePoints } },
        },
        {
          type: 'cast.media.replace',
          castId: original.id,
          mime: actions[3].mime,
          data: actions[3].data,
        },
      ],
    });
    const after = await mcp<StudioDocument>(path);
    expect(after.baseVersion).toBe(changed.baseVersion);
    expect(after.project!.cast.find((m) => m.id === original.id)?.content).toEqual({
      kind: 'media',
      assetId: receipt.results[3].assetId,
      cuePoints,
    });
    expect(after.project!.mediaAssets).toHaveLength(3);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP keep exact Score media originals and leave native run state unchanged', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  const fixture = await mediaScoreFixture();
  await openWorkspace(page);
  const wav = toneWav();
  const video = await swatchVideo(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'checkout-media.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture.envelope)),
  });
  await expect(
    page.getByRole('heading', { name: fixture.title, exact: true, level: 1 }),
  ).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
    ignoreHTTPSErrors: bridge.protocol === 'https:',
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const graphPath = `/diagrams/${fixture.envelope.graph.diagram.id}`;
    const studio = `${graphPath}/studio`;
    const commands = `${studio}/commands`;
    const validate = `${commands}/validate`;
    const readStudio = () => rest<StudioDocument>(studio);
    const runs = `${studio}/runs`;
    const runToEnd = async (send: typeof rest, inspect: typeof rest, baseVersion: number) => {
      const { seed, durationSeconds, scenarioId, sceneId } = fixture;
      const started = await send<Run>(
        runs,
        'POST',
        { baseVersion, seed, durationSeconds, scenarioId, start: { sceneId, frame: 0 } },
        201,
      );
      expect(started).toMatchObject({
        baseVersion,
        seed,
        durationSeconds,
        scenarioId,
        status: 'paused',
      });
      const path = `${runs}/${started.id}`;
      await inspect(`${path}/controls`, 'POST', { kind: 'signal', signal: 'media-probe' });
      await inspect(`${path}/controls`, 'POST', { kind: 'play' });
      await expect.poll(async () => (await send<Run>(path)).status).toBe('completed');
      return { path, state: (await send<Run>(path)).state! };
    };
    const baseline = await readStudio();
    expect(baseline.capabilities.authoringActions).toEqual(
      expect.arrayContaining([
        'cast.media.import',
        'cast.media.replace',
        'audioClip.upsert',
        'audioClip.remove',
      ]),
    );
    const native = await runToEnd(rest, mcp, baseline.baseVersion);
    expect(native.state).toMatchObject({
      tick: 3150,
      score: { position: { sceneId: fixture.sceneId, frame: 31 } },
      model: { timeSeconds: 1.05, nodes: { [fixture.workId]: { capacity: 2 } } },
      inputs: [{ tick: 0, sequence: 1, intent: { kind: 'signal', signal: 'media-probe' } }],
    });
    expect(native.state.model.events).toContainEqual(
      expect.objectContaining({ type: 'PROCESS_COMPLETED', nodeId: fixture.workId }),
    );
    await mcp(`${native.path}/controls`, 'POST', { kind: 'stop' });
    const before = await rest<Graph>(graphPath);
    const [audioCast, alias, videoCast, spriteId, spanId, clipId] = Array.from({ length: 6 }, () =>
      randomUUID(),
    );
    const media = ({ mimeType, buffer }: typeof wav) => ({
      mime: mimeType,
      data: buffer.toString('base64'),
    });
    const attach = (castId: string, name: string, file: typeof wav) => ({
      type: 'cast.media.import',
      castId,
      name,
      ...media(file),
    });
    const clip = {
      id: clipId,
      sceneId: fixture.sceneId,
      castId: audioCast,
      name: 'Clock probe',
      firstFrame: firstMediaFrame,
      endFrame: endMediaFrame,
      volume: 0.45,
    };
    const span = {
      id: spanId,
      spriteId,
      channelId: fixture.channelId,
      firstFrame: firstMediaFrame,
      endFrame: endMediaFrame,
      mediaVolume: 0.4,
    };
    const change = {
      baseVersion: baseline.baseVersion,
      actions: [
        attach(audioCast, wav.name, wav),
        attach(alias, 'Same recording', wav),
        attach(videoCast, video.name, video),
        {
          type: 'sprite.place',
          spriteId,
          castId: videoCast,
          name: video.name,
          position: { xPx: 20, yPx: 110, widthPx: 96, heightPx: 64 },
        },
        { type: 'span.upsert', span },
        { type: 'audioClip.upsert', clip },
      ],
    };
    const bad = {
      ...change,
      actions: [
        ...change.actions,
        attach(randomUUID(), 'Mismatched container', { ...wav, mimeType: video.mimeType }),
      ],
    };
    const rejection = await rest(validate, 'POST', bad, 422);
    expect(await mcp(commands, 'POST', bad, 422)).toEqual(rejection);
    expect(await rest<Graph>(graphPath)).toEqual(before);
    expect(await mcp(validate, 'POST', change)).toMatchObject({
      baseVersion: baseline.baseVersion,
      actionCount: 6,
    });
    expect(await rest<Graph>(graphPath)).toEqual(before);
    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const applied = await rest<AuthoringResult>(commands, 'POST', change, 200, operationId);
    expect(await mcp(commands, 'POST', change, 200, operationId)).toEqual(applied);
    expect(applied.baseVersion).toBe(baseline.baseVersion + 1);
    expect(applied.results[0].assetId).toBeTruthy();
    expect(applied.results[1].assetId).toBe(applied.results[0].assetId);
    const saved = await rest<Graph>(graphPath);
    const originals = getStudioProject(saved)!.mediaAssets!;
    expect(originals).toHaveLength(2);
    for (const [asset, file] of [
      [originals[0], wav],
      [originals[1], video],
    ] as const) {
      expect(asset).toMatchObject({
        ...media(file),
        byteLength: file.buffer.length,
        sha256: createHash('sha256').update(file.buffer).digest('hex'),
        durationMs: 1000,
      });
    }
    const projection = await readStudio();
    expect(projection.project?.mediaAssets).toEqual(
      originals.map(({ data: _data, ...asset }) => asset),
    );
    expect(projection.project?.audioClips).toEqual([clip]);
    expect(projection.project?.spans).toContainEqual(span);

    const replacing = { type: 'cast.media.replace', castId: alias, ...media(toneWav(10)) };
    const replaced = await mcp<AuthoringResult>(commands, 'POST', {
      baseVersion: applied.baseVersion,
      actions: [replacing],
    });
    expect(replaced.results[0].assetId).not.toBe(applied.results[0].assetId);
    expect((await readStudio()).project?.mediaAssets).toHaveLength(3);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(async () => (await readStudio()).project).toEqual(projection.project);

    const latest = await readStudio();
    const withMedia = await runToEnd(mcp, rest, latest.baseVersion);
    expect(withMedia.state).toEqual({
      ...native.state,
      score: {
        ...native.state.score,
        activeSpanIds: [...native.state.score.activeSpanIds, spanId],
        activeSpriteIds: [...native.state.score.activeSpriteIds, spriteId],
      },
      trace: native.state.trace.map((row) =>
        row.kind === 'arrival' && row.position.frame === firstMediaFrame
          ? { ...row, enteredSpanIds: [...row.enteredSpanIds, spanId] }
          : row,
      ),
    });
    const stage = page.locator(`.studio-stage [data-sprite-id="${spriteId}"] video`);
    await expect
      .poll(() => sampleSwatchVideo(stage))
      .toMatchObject({
        duration: 1,
        width: 48,
        height: 32,
        paused: true,
        volume: 0.4,
        color: 'yellow',
      });
    await expect.poll(async () => (await sampleSwatchVideo(stage)).time).toBeCloseTo(0.85, 2);
    expect((await readStudio()).project).toEqual(projection.project);
    const frozenMedia = await mcp<Run>(withMedia.path);
    const still = await rest<StageFrameExportJobStatus>(
      `${studio}/frame-exports`,
      'POST',
      {
        format: 'png',
        source: {
          kind: 'run',
          runId: frozenMedia.id,
          baseVersion: frozenMedia.baseVersion,
          snapshotId: frozenMedia.snapshotId,
        },
      },
      201,
    );
    const stillPath = `${studio}/frame-exports/${still.jobId}`;
    await expect
      .poll(() => rest<StageFrameExportJobStatus>(stillPath))
      .toMatchObject({ state: 'succeeded' });
    const { data, complete } = await mcp<{ data: string; complete: boolean }>(
      `${stillPath}/result`,
    );
    expect(complete).toBe(true);
    const [red, green, blue, alpha] = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return [...context.getImageData(68, 142, 1, 1).data];
    }, data);
    expect(red).toBeGreaterThan(210);
    expect(green).toBeGreaterThan(175);
    expect(blue).toBeLessThan(65);
    expect(alpha).toBe(255);
    expect(await mcp<Run>(withMedia.path)).toEqual(frozenMedia);
    await rest(`${withMedia.path}/controls`, 'POST', { kind: 'stop' });

    const remove = {
      baseVersion: latest.baseVersion,
      actions: [{ type: 'audioClip.remove', clipId }],
    };
    await rest(validate, 'POST', remove);
    expect((await readStudio()).project).toEqual(projection.project);
    expect(await mcp(commands, 'POST', remove)).toMatchObject({
      baseVersion: latest.baseVersion + 1,
      results: [{ type: 'audioClip.remove', id: clipId }],
    });
    const { audioClips: _clips, ...withoutClip } = projection.project!;
    expect((await readStudio()).project).toEqual(withoutClip);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(async () => (await readStudio()).project).toEqual(projection.project);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP prepare one Player package for local review of the exact saved revision', async ({
  context,
  page,
  playwright,
}) => {
  test.setTimeout(120_000);
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  type Prepared = {
    id: string;
    diagramId: string;
    baseVersion: number;
    archiveBytes: number;
    runtimeId: string;
  };
  type PlayerDiagram = StudioDocument & {
    preparedPlayerPackage?: Prepared;
    capabilities?: { preparePlayerPackage?: boolean };
  };
  type PreviewWindow = Window & { preparedPreviewArchive?: Blob };
  const browserWrites: string[] = [];
  const downloads: string[] = [];
  context.on('request', (request) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) browserWrites.push(request.url());
  });
  page.on('download', (file) => downloads.push(file.suggestedFilename()));
  await context.addInitScript(() => {
    const send = BroadcastChannel.prototype.postMessage;
    BroadcastChannel.prototype.postMessage = function (message: unknown) {
      if (
        this.name.startsWith('visual-nerve-player-preview:') &&
        message instanceof Blob &&
        message.type === 'application/zip'
      ) {
        (window as PreviewWindow).preparedPreviewArchive = message;
      }
      return send.call(this, message);
    };
  });
  const password = await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const title = 'Studio prepared publication';
    const graph = blankGraph(title);
    const includedNode = newNode(graph.diagram.id, { title: 'Linked before review' });
    const omittedNode = newNode(graph.diagram.id, { title: 'Unlinked Chart note' });
    graph.nodes.push(includedNode, omittedNode);
    const initial = await rest<Graph>('/import', 'POST', { format: 'json', data: graph }, 201);
    const graphPath = `/diagrams/${initial.diagram.id}`;
    const studio = `${graphPath}/studio`;
    const prepare = `${studio}/player-packages/prepare`;
    const [sceneId, hiddenSceneId, channelId, castId, spriteId, spanId] = Array.from(
      { length: 6 },
      () => randomUUID(),
    );
    const scene = { id: sceneId, name: 'Selected before editing', frameCount: 90 };
    const span = { id: spanId, channelId, spriteId, firstFrame: 0, endFrame: 21 };
    const audioCastId = randomUUID();
    const audio = toneWav();
    const replacementAudio = toneWav(200);
    const audioClip = {
      id: randomUUID(),
      sceneId,
      castId: audioCastId,
      name: 'Muted selected clip',
      firstFrame: 0,
      endFrame: 10,
      volume: 0,
    };
    const seeded = await mcp<AuthoringResult>(`${studio}/commands`, 'POST', {
      baseVersion: initial.diagram.version,
      actions: [
        { type: 'scene.upsert', scene },
        {
          type: 'scene.upsert',
          scene: { id: hiddenSceneId, name: 'Unpublished scene', frameCount: 15 },
        },
        { type: 'channel.upsert', channel: { id: channelId, sceneId, name: 'Publication lane' } },
        {
          type: 'cast.upsert',
          member: {
            id: castId,
            name: 'Published sketch',
            content: { kind: 'shape', shape: 'rectangle' },
          },
        },
        {
          type: 'sprite.place',
          spriteId,
          castId,
          nodeId: includedNode.id,
          position: { xPx: 20, yPx: 20, widthPx: 80, heightPx: 40 },
        },
        { type: 'span.upsert', span },
        {
          type: 'cast.media.import',
          castId: audioCastId,
          name: 'Publication recording',
          mime: audio.mimeType,
          data: audio.buffer.toString('base64'),
        },
        { type: 'audioClip.upsert', clip: audioClip },
      ],
    });
    await page.getByRole('button', { name: title, exact: true }).click();
    await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
    await expect
      .poll(async () => (await rest<Graph>(graphPath)).diagram.settings.viewport)
      .toBeDefined();
    const captured = await rest<Graph>(graphPath);
    expect(captured.diagram.version).toBeGreaterThanOrEqual(seeded.baseVersion);
    const before = await rest<PlayerDiagram>(studio);
    expect(before.capabilities?.preparePlayerPackage).toBe(true);
    expect(before.preparedPlayerPackage).toBeUndefined();
    const start = { sceneId, frame: 7 };
    const proposal = {
      baseVersion: captured.diagram.version,
      selection: { sceneIds: [sceneId], explainStepIds: [], controlIds: [] },
      options: { seed: 981, durationSeconds: 2, start },
    };
    const reserve = async () =>
      (await rest<{ operationId: string }>('/operations', 'POST', {}, 201)).operationId;
    const operationId = await reserve();
    const prepared =
      await test.step('join the reserved retry while a new operation conflicts', async () => {
        let markRequested!: () => void;
        let release!: () => void;
        const requested = new Promise<void>((resolve) => (markRequested = resolve));
        const blocked = new Promise<void>((resolve) => (release = resolve));
        await page.route(
          '**/player-runtime/runtime.json',
          async (route) => {
            markRequested();
            await blocked;
            await route.continue();
          },
          { times: 1 },
        );
        const pending = Promise.all([
          rest<Prepared>(prepare, 'POST', proposal, 200, operationId),
          mcp<Prepared>(prepare, 'POST', proposal, 200, operationId),
        ]);
        try {
          await Promise.race([
            requested,
            pending.then(() => {
              throw new Error('Preparation did not load the Player runtime.');
            }),
          ]);
          expect(
            await mcp(
              prepare,
              'POST',
              { ...proposal, options: { ...proposal.options, seed: 42 } },
              409,
            ),
          ).toMatchObject({ code: 'STUDIO_PLAYER_PREPARATION_BUSY' });
        } finally {
          release();
        }
        const [first, retried] = await pending;
        expect(retried).toEqual(first);
        expect(first).toEqual({
          id: expect.any(String),
          diagramId: initial.diagram.id,
          baseVersion: proposal.baseVersion,
          archiveBytes: expect.any(Number),
          runtimeId: expect.stringMatching(/^[\da-f]{64}$/),
        });
        expect(first.archiveBytes).toBeGreaterThan(0);
        return first;
      });
    const pendingPackage = async () => (await rest<PlayerDiagram>(studio)).preparedPlayerPackage;
    expect(await pendingPackage()).toEqual(prepared);
    expect(await mcp(`/operations/${operationId}`)).toMatchObject({
      state: 'succeeded',
      result: prepared,
    });
    await rest(`${studio}/player-packages/${prepared.id}`, 'GET', undefined, 404);
    expect(await rest<Graph>(graphPath)).toEqual(captured);
    expect(downloads).toEqual([]);
    expect(context.pages()).toEqual([page]);

    const manualManifest =
      await test.step('review the same markerless start in the author dialog', async () => {
        const manual = await openExport(page);
        const startPicker = manual.getByRole('combobox', { name: 'Score start', exact: true });
        const frame = manual.getByRole('spinbutton', { name: 'Start frame', exact: true });
        const seed = manual.getByRole('spinbutton', { name: 'Seed', exact: true });
        const duration = manual.getByRole('spinbutton', {
          name: 'Duration (seconds)',
          exact: true,
        });
        await expect(startPicker.getByRole('group', { name: 'Score markers' })).toHaveCount(0);
        await expect(frame).toHaveCount(0);
        await startPicker.selectOption(`scene:${sceneId}`);
        await expect(frame).toHaveAttribute('max', String(scene.frameCount - 1));
        await frame.fill(String(scene.frameCount));
        expect(
          await frame.evaluate((input: HTMLInputElement) => input.validity.rangeOverflow),
        ).toBe(true);
        await manual.getByRole('button', { name: 'Review package', exact: true }).click();
        await expect(
          manual.getByRole('region', { name: 'Package content', exact: true }),
        ).toHaveCount(0);
        await frame.fill(String(start.frame));
        await seed.fill(String(proposal.options.seed));
        await duration.fill(String(proposal.options.durationSeconds));
        const selectedScene = manual.getByRole('checkbox', { name: scene.name, exact: true });
        await expect(selectedScene).toBeChecked();
        await review(manual);
        await manual.getByRole('button', { name: 'Change selection', exact: true }).click();
        await expect(selectedScene).toBeChecked();
        await expect(startPicker).toHaveValue(`scene:${sceneId}`);
        await expect(frame).toHaveValue(String(start.frame));
        await expect(seed).toHaveValue(String(proposal.options.seed));
        await expect(duration).toHaveValue(String(proposal.options.durationSeconds));
        const checked = await review(manual);
        await expect(
          checked.getByText(`Score start · ${scene.name} · Frame ${start.frame}`, { exact: true }),
        ).toBeVisible();
        await checked
          .getByText('Inspect package data and manifest', { exact: true })
          .press('Enter');
        const inspected = JSON.parse((await checked.locator('pre').textContent())!);
        expect(inspected.content.options).toEqual(proposal.options);
        await manual.getByRole('button', { name: 'Cancel', exact: true }).click();
        expect(await pendingPackage()).toEqual(prepared);
        expect(await rest<Graph>(graphPath)).toEqual(captured);
        expect(downloads).toEqual([]);
        return inspected.manifest;
      });

    const editedScene = { ...scene, name: 'Edited afterward' };
    const edited = await rest<AuthoringResult>(`${studio}/commands`, 'POST', {
      baseVersion: proposal.baseVersion,
      actions: [
        { type: 'scene.upsert', scene: editedScene },
        { type: 'span.upsert', span: { ...span, firstFrame: 4, endFrame: 40 } },
        {
          type: 'cast.media.replace',
          castId: audioCastId,
          mime: replacementAudio.mimeType,
          data: replacementAudio.buffer.toString('base64'),
        },
      ],
    });
    const updatedNodeTitle = 'Linked after review';
    const capturedNode = captured.nodes.find(({ id }) => id === includedNode.id)!;
    expect(
      await mcp(`/nodes/${includedNode.id}`, 'PATCH', {
        version: capturedNode.version,
        title: updatedNodeTitle,
      }),
    ).toMatchObject({ title: updatedNodeTitle });
    expect(await mcp(prepare, 'POST', proposal, 409)).toMatchObject({ code: 'VERSION_CONFLICT' });
    expect(await pendingPackage()).toEqual(prepared);
    await page.getByRole('button', { name: title, exact: true }).click();
    await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
    await expect(
      page
        .getByRole('region', { name: 'Score', exact: true })
        .getByText(editedScene.name, { exact: true }),
    ).toBeVisible();
    const windowMenu = page.getByRole('button', { name: 'Window', exact: true });
    const reviewPackage = page.getByRole('button', {
      name: 'Review prepared Player package',
      exact: true,
    });
    await windowMenu.click();
    await reviewPackage.click();
    const dialog = page.getByRole('dialog', {
      name: 'Review prepared Player package',
      exact: true,
    });
    const preparedContent = dialog.getByRole('region', { name: 'Package content', exact: true });
    await expect(
      preparedContent.getByText(`Saved revision ${prepared.baseVersion}`, { exact: true }),
    ).toBeVisible();
    await expect(
      preparedContent.getByText(`Scenes included · ${scene.name}`, { exact: true }),
    ).toBeVisible();
    await preparedContent.getByText('Included Chart content', { exact: true }).press('Enter');
    const chart = preparedContent.getByRole('list', { name: 'Included Chart nodes', exact: true });
    await expect(chart.getByRole('listitem')).toHaveText([
      `${includedNode.title} · ${includedNode.id}`,
    ]);
    await expect(chart).not.toContainText(updatedNodeTitle);
    await expect(chart).not.toContainText(omittedNode.title);
    const searchChart = preparedContent.getByRole('searchbox', {
      name: 'Search included Chart nodes',
      exact: true,
    });
    await searchChart.fill(updatedNodeTitle);
    await expect(preparedContent.getByText('No matching Chart nodes.')).toBeVisible();
    await searchChart.fill(includedNode.id);
    await expect(chart.getByRole('listitem')).toHaveText([
      `${includedNode.title} · ${includedNode.id}`,
    ]);
    await preparedContent.getByText('Included Stage artwork (1)', { exact: true }).press('Enter');
    const artwork = preparedContent.getByText('Rectangle · Published sketch', { exact: true });
    await artwork.press('Enter');
    await expect(artwork.locator('..').getByText(/^Linked Chart node/)).toHaveText(
      `Linked Chart node · ${includedNode.title} · ${includedNode.id}`,
    );
    await preparedContent
      .getByText('Included audio and video originals (1)', { exact: true })
      .press('Enter');
    await preparedContent
      .getByText('Publication recording · WAV audio · 1 s', { exact: true })
      .press('Enter');
    const recording = preparedContent.getByLabel('Included original · Publication recording', {
      exact: true,
    });
    await expect(recording).toHaveJSProperty('duration', 1);
    await expect(recording).toHaveJSProperty('paused', true);
    const reviewedAudioHash = await reviewedMediaDigest(recording);
    expect(reviewedAudioHash).toBe(createHash('sha256').update(audio.buffer).digest('hex'));
    await preparedContent.getByText('Inspect package data and manifest', { exact: true }).click();
    const inspection = JSON.parse((await preparedContent.locator('pre').textContent())!);
    expect(inspection).toMatchObject({
      archiveBytes: prepared.archiveBytes,
      manifest: {
        revision: { diagramId: initial.diagram.id, version: prepared.baseVersion },
        runtime: { id: prepared.runtimeId },
      },
      content: { options: proposal.options },
    });
    expect(inspection.manifest).toEqual(manualManifest);
    const inspectedStudio = inspection.content.graph.diagram.settings.studio;
    expect(inspectedStudio).toMatchObject({
      scenes: [scene],
      spans: [span],
      audioClips: [audioClip],
      mediaAssets: [{ sha256: reviewedAudioHash }],
    });
    expect(inspectedStudio.mediaAssets[0]).not.toHaveProperty('data');
    expect(context.pages()).toEqual([page]);
    expect(downloads).toEqual([]);

    const audiencePromise = context.waitForEvent('page');
    await dialog.getByRole('button', { name: 'Open audience preview', exact: true }).click();
    const audience = await audiencePromise;
    const player = audience.getByRole('region', { name: 'Studio Player', exact: true });
    await expect(player.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await expect(player.getByText(`Live frame ${start.frame}`, { exact: true })).toBeVisible();
    expect(await audience.evaluate(() => window.opener)).toBeNull();
    expect(downloads).toEqual([]);
    const previewHash = await page.evaluate(async () => {
      const archive = (window as PreviewWindow).preparedPreviewArchive!;
      const digest = new Uint8Array(
        await crypto.subtle.digest('SHA-256', await archive.arrayBuffer()),
      );
      return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
    });
    const downloading = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download Player package', exact: true }).click();
    const file = await downloading;
    const bytes = await readFile((await file.path())!);
    const entries = unzipSync(bytes);
    const manifest = JSON.parse(Buffer.from(entries['manifest.json']).toString('utf8'));
    const content = JSON.parse(Buffer.from(entries['content.json']).toString('utf8'));
    expect(bytes.byteLength).toBe(prepared.archiveBytes);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(previewHash);
    expect(manifest).toEqual(inspection.manifest);
    expect(createHash('sha256').update(entries['content.json']).digest('hex')).toBe(
      manifest.content.sha256,
    );
    expect(getStudioProject(content.graph)).toMatchObject({
      scenes: [scene],
      spans: [span],
      audioClips: [audioClip],
      mediaAssets: [{ data: audio.buffer.toString('base64'), sha256: reviewedAudioHash }],
    });
    expect(content.graph.nodes.map(({ title }: { title: string }) => title)).toEqual([
      includedNode.title,
    ]);
    expect(downloads).toEqual([file.suggestedFilename()]);
    expect(browserWrites).toEqual([]);
    await expect(dialog).toBeHidden();
    expect(await pendingPackage()).toBeUndefined();
    await audience.close();

    await test.step('replace and revoke pending preparation through browser authority', async () => {
      const latest = { ...proposal, baseVersion: (await rest<PlayerDiagram>(studio)).baseVersion };
      expect(latest.baseVersion).toBeGreaterThanOrEqual(edited.baseVersion);
      const first = await rest<Prepared>(prepare, 'POST', latest);
      const newerId = await reserve();
      const second = await mcp<Prepared>(
        prepare,
        'POST',
        {
          ...latest,
          options: { ...latest.options, seed: 982 },
        },
        200,
        newerId,
      );
      expect(second.id).not.toBe(first.id);
      expect(await pendingPackage()).toEqual(second);
      await bridgeAccess(page, request, 'read');
      expect(await pendingPackage()).toBeUndefined();
      await mcp(prepare, 'POST', latest, 403);
      expect(await rest(`/operations/${newerId}`, 'GET', undefined, 409)).toMatchObject({
        code: 'OPERATION_OUTCOME_UNKNOWN',
      });
      await windowMenu.click();
      await expect(reviewPackage).toHaveCount(0);
      await windowMenu.press('Escape');

      await bridgeAccess(page, request, 'write');
      const beforeLock = await rest<Prepared>(prepare, 'POST', latest);
      expect(await pendingPackage()).toEqual(beforeLock);
      await page
        .getByRole('button', { name: 'Local only: storage and privacy', exact: true })
        .click();
      await page.getByRole('button', { name: 'Lock now', exact: true }).click();
      await expect(
        page.getByRole('dialog', { name: 'Unlock your workspace', exact: true }),
      ).toBeVisible();
      await rest(studio, 'GET', undefined, 423);
      await page.getByLabel('Workspace password', { exact: true }).fill(password);
      await page.getByRole('button', { name: 'Unlock', exact: true }).click();
      await bridgeAccess(page, request, 'read');
      expect(await pendingPackage()).toBeUndefined();
      expect(downloads).toEqual([file.suggestedFilename()]);
    });
  } finally {
    await request.dispose();
  }
});

test('prepares the same explicitly selected Chart content through REST and MCP', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const {
    envelope,
    step,
    intake,
    review: reviewNode,
    caption,
    handoff,
  } = selectedChartPackageFixture();
  const highlightedStep = {
    ...step,
    id: randomUUID(),
    title: 'Highlight the handoff',
    nodeIds: [caption.id],
    edgeIds: [handoff.id],
  };
  const project = authored(envelope);
  const scene = { id: randomUUID(), name: 'Packaged opening', frameCount: 1 };
  const channel = { id: randomUUID(), sceneId: scene.id, name: 'Intentionally empty' };
  project.scenes.push(scene);
  project.channels.push(channel);
  project.explainSteps!.push(highlightedStep);
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'selected-chart-package.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const { diagram } = envelope.graph;
  await expect(page.getByRole('heading', { name: diagram.name, level: 1 })).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${diagram.id}/studio`;
    const prepare = `${studio}/player-packages/prepare`;
    const saved = await rest<StudioDocument>(studio);
    const baseSelection = { sceneIds: [], explainStepIds: [step.id], controlIds: [] };
    const input = {
      baseVersion: saved.baseVersion,
      selection: {
        ...baseSelection,
        sceneIds: [scene.id],
        explainStepIds: [step.id, highlightedStep.id],
        nodeIds: [caption.id],
        edgeIds: [handoff.id],
      },
      options: { seed: 42, durationSeconds: 8 },
    };
    const archives = [];
    for (const [send, verify] of [
      [rest, mcp],
      [mcp, rest],
    ] as const) {
      for (const selection of [
        baseSelection,
        { ...baseSelection, edgeIds: [randomUUID()] },
        { ...baseSelection, nodeIds: [caption.id, caption.id] },
      ]) {
        await send(prepare, 'POST', { ...input, selection }, 422);
        expect(await verify<StudioDocument>(studio)).toEqual(saved);
      }
      const prepared = await send<StudioPlayerPackageSummary>(prepare, 'POST', input);
      expect(await verify<StudioDocument>(studio)).toEqual({
        ...saved,
        preparedPlayerPackage: prepared,
      });
      const title = 'Review prepared Player package';
      await page.getByRole('button', { name: 'Window', exact: true }).click();
      await page.getByRole('button', { name: title, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: title, exact: true });
      await dialog.getByText('Included Score scenes and timing', { exact: true }).press('Enter');
      const score = dialog.getByRole('region', { name: scene.name, exact: true });
      await expect(score.getByText('Frame 0', { exact: true })).toBeVisible();
      await expect(score.getByRole('listitem')).toHaveText(['Intentionally empty · 0 placements']);
      await dialog.getByText('Explain steps and Explore controls', { exact: true }).click();
      await dialog.getByText('Chart highlights', { exact: true }).click();
      await expect(
        dialog.getByRole('list', { name: 'Chart highlights', exact: true }).getByRole('listitem'),
      ).toHaveText([
        'Node · Public context',
        'Node · Intake',
        'Node · Review',
        'Connection · Handoff · Intake → Review',
      ]);
      const downloading = page.waitForEvent('download');
      await dialog.getByRole('button', { name: 'Download Player package', exact: true }).click();
      const bytes = await readFile((await (await downloading).path())!);
      expect(bytes.byteLength).toBe(prepared.archiveBytes);
      const files = unzipSync(bytes);
      const content = JSON.parse(Buffer.from(files['content.json']).toString('utf8'));
      const manifest = JSON.parse(Buffer.from(files['manifest.json']).toString('utf8'));
      expect(manifest.content.sha256).toBe(
        createHash('sha256').update(files['content.json']).digest('hex'),
      );
      expect(content.graph.nodes.map(({ id }: { id: string }) => id)).toEqual([
        intake.id,
        reviewNode.id,
        caption.id,
      ]);
      expect(content.graph.edges.map(({ id }: { id: string }) => id)).toEqual([handoff.id]);
      expect(getStudioProject(content.graph)).toMatchObject({
        scenes: [scene],
        channels: [channel],
        explainSteps: [step, highlightedStep],
      });
      expect(await verify<StudioDocument>(studio)).toEqual(saved);
      archives.push({ manifest, content });
    }
    expect(archives[1]).toEqual(archives[0]);
  } finally {
    await request.dispose();
  }
});

test('prepares the same audience model scenario scope through REST and MCP', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture: StudioEnvelope = JSON.parse(await readFile(queue, 'utf8'));
  const { graph } = fixture;
  const project = authored(fixture);
  const [opening, ...additional] = ['opening', 'average', 'surge'].map((id) => ({
    id,
    name: `Free play ${id}`,
    overrides: {},
  }));
  const guided = { id: 'guided', name: 'Guided comparison', overrides: {} };
  const omitted = { id: 'private', name: 'Private comparison', overrides: {} };
  graph.simulation!.scenarios = [opening, ...additional, guided, omitted];
  const source = graph.simulation!.nodes.find(({ type }) => type === 'source')!;
  const control: StudioExploreControl = {
    id: randomUUID(),
    label: 'Offered load',
    help: '',
    unit: 'items/hour',
    target: { kind: 'source-rate', nodeId: source.id },
    input: { kind: 'number', initial: 3600, min: 0, max: 7200, step: 1800 },
  };
  project.exploreControls = [control];
  const step = {
    id: randomUUID(),
    title: 'Run the guided comparison',
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    score: { markerId: project.markers![0].id, mode: 'reset' as const, scenarioId: guided.id },
    pauseForExperiment: true,
  };
  project.explainSteps = [step];

  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'player-model-scenario-scope.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await expect(
    page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const prepare = `${studio}/player-packages/prepare`;
    const saved = await rest<StudioDocument>(studio);
    const scenarioIds = additional.map(({ id }) => id);
    const proposal = {
      baseVersion: saved.baseVersion,
      selection: {
        sceneIds: [project.scenes[0].id],
        explainStepIds: [step.id],
        controlIds: [control.id],
        scenarioIds,
      },
      options: { seed: 42, durationSeconds: 8, scenarioId: opening.id },
    };
    const archives = [];
    for (const [send, verify] of [
      [rest, mcp],
      [mcp, rest],
    ] as const) {
      for (const invalid of [[scenarioIds[0], scenarioIds[0]], ['missing-variant']]) {
        await send(
          prepare,
          'POST',
          {
            ...proposal,
            selection: { ...proposal.selection, scenarioIds: invalid },
          },
          422,
        );
        expect(await verify<StudioDocument>(studio)).toEqual(saved);
      }
      const prepared = await send<StudioPlayerPackageSummary>(prepare, 'POST', proposal);
      expect(await verify<StudioDocument>(studio)).toEqual({
        ...saved,
        preparedPlayerPackage: prepared,
      });
      const title = 'Review prepared Player package';
      await page.getByRole('button', { name: 'Window', exact: true }).click();
      await page.getByRole('button', { name: title, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: title, exact: true });
      const controls = dialog.getByText('Viewer controls · Offered load', { exact: true });
      await controls.press('Enter');
      await expect(
        controls.locator('..').getByText(`Arrival rate · ${source.name} · ${source.id}`),
      ).toBeVisible();
      const downloading = page.waitForEvent('download');
      await dialog.getByRole('button', { name: 'Download Player package', exact: true }).click();
      const bytes = await readFile((await (await downloading).path())!);
      expect(bytes.byteLength).toBe(prepared.archiveBytes);
      const files = unzipSync(bytes);
      const manifest = JSON.parse(Buffer.from(files['manifest.json']).toString('utf8'));
      const content = JSON.parse(Buffer.from(files['content.json']).toString('utf8'));
      expect(manifest.revision.version).toBe(saved.baseVersion);
      expect(manifest.runtime.id).toBe(prepared.runtimeId);
      expect(createHash('sha256').update(files['content.json']).digest('hex')).toBe(
        manifest.content.sha256,
      );
      expect(content.exposedScenarioIds).toEqual([opening.id, ...scenarioIds]);
      expect(content.exposedControlIds).toEqual([control.id]);
      expect(content.graph.diagram.settings.studio.exploreControls).toEqual([control]);
      expect(content.graph.simulation.scenarios.map(({ id }: { id: string }) => id)).toEqual([
        opening.id,
        ...scenarioIds,
        guided.id,
      ]);
      expect(content.graph.diagram.settings.studio.explainSteps[0].score.scenarioId).toBe(
        guided.id,
      );
      expect(await verify<StudioDocument>(studio)).toEqual(saved);
      archives.push({ manifest, content });
    }
    expect(archives[1]).toEqual(archives[0]);
  } finally {
    await request.dispose();
  }
});

test('rejects a published reserve scenario through REST and MCP without discarding the prepared Player package', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  const fixture = JSON.parse(await readFile(queueBehaviors, 'utf8')) as StudioEnvelope;
  const { graph } = fixture;
  const model = graph.simulation!;
  const project = authored(fixture);
  const [{ id: sceneId }] = project.scenes;
  const workId = model.nodes.find(({ type }) => type === 'work')!.id;
  const scenario = {
    id: 'without-watchers',
    name: 'Without watchers',
    overrides: {
      behaviors: Object.fromEntries(
        graph.diagram.settings.behaviors!.bindings.map(({ id }) => [id, { enabled: false }]),
      ),
    },
  };
  model.scenarios.push(scenario);
  const step = {
    id: randomUUID(),
    title: 'Review without watchers',
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    score: { markerId: project.markers![0].id, mode: 'reset' as const, scenarioId: scenario.id },
    pauseForExperiment: true,
  };
  project.explainSteps = [step];

  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'checkout-publication-scenarios.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await expect(
    page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const path = `/diagrams/${graph.diagram.id}`;
    const studio = `${path}/studio`;
    const prepare = `${studio}/player-packages/prepare`;
    const readStudio = (send: typeof rest) =>
      send<StudioDocument & { preparedPlayerPackage?: StudioPlayerPackageSummary }>(studio);
    const saved = await rest<Graph>(path);
    const before = await readStudio(rest);
    const proposal = {
      baseVersion: saved.diagram.version,
      selection: { sceneIds: [sceneId], explainStepIds: [], controlIds: [] },
      options: {
        seed: 138,
        durationSeconds: 8,
        useModelBehaviors: true,
        queueSignals: {
          upper: 20,
          lower: 10,
          upSignal: 'rush',
          downSignal: 'normal',
          closeReserveNodeId: workId,
        },
      },
    };
    const prepared = await rest<StudioPlayerPackageSummary>(prepare, 'POST', proposal);
    expect(prepared).toMatchObject({
      id: expect.any(String),
      diagramId: saved.diagram.id,
      baseVersion: proposal.baseVersion,
    });
    expect(prepared.archiveBytes).toBeGreaterThan(0);
    const stateWithPackage = { ...before, preparedPlayerPackage: prepared };
    expect(await readStudio(mcp)).toEqual(stateWithPackage);
    const invalid = {
      ...proposal,
      selection: { ...proposal.selection, explainStepIds: [step.id] },
    };
    const diagnostic = {
      error: `Player reserve closing needs enabled native Behaviors for “${scenario.name}”.`,
    };
    for (const send of [rest, mcp]) {
      expect(await send(prepare, 'POST', invalid, 422)).toEqual(diagnostic);
      expect(await readStudio(send)).toEqual(stateWithPackage);
    }
    expect(await mcp<Graph>(path)).toEqual(saved);
  } finally {
    await request.dispose();
  }
});

test('protects a scripted Explore control across REST, MCP, and the editor until it is retargeted', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  const graph = createStudioExploreExample('redundancy');
  const project = getStudioProject(graph)!;
  const primary = project.exploreControls!.find(({ label }) => label === 'Primary route')!;
  const reserve = project.exploreControls!.find(({ label }) => label === 'Reserve route')!;
  const scene = { id: randomUUID(), name: 'Routes', frameCount: 90 };
  const definition = {
    id: randomUUID(),
    name: 'Close opening route',
    version: 4,
    source: 'parameter route as text\non frameEntered\n  set control route to false\nend',
  };
  const attachment = {
    id: randomUUID(),
    definitionId: definition.id,
    sceneId: scene.id,
    frame: 0,
    enabled: false,
    parameters: { route: primary.id },
  };
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  const fixture: StudioEnvelope = {
    format: 'visual-nerve-studio',
    formatVersion: 1,
    graph: withStudioProject(graph, { ...project, scenes: [scene], frameBehaviors: [attachment] }),
  };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'explore-script-reference.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await expect(
    page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const before = await rest<StudioDocument>(studio);
    const blocked = {
      baseVersion: before.baseVersion,
      actions: [
        { type: 'exploreControl.upsert', control: { ...reserve, label: 'Temporary label' } },
        { type: 'exploreControl.remove', controlId: primary.id },
      ],
    };
    for (const send of [rest, mcp]) {
      const error = await send(`${studio}/commands/validate`, 'POST', blocked, 422);
      expect(error).toMatchObject({
        code: 'STUDIO_EXPLORE_CONTROL_IN_USE',
        error: expect.stringContaining('Behavior “Close opening route”'),
      });
      expect(await send(`${studio}/commands`, 'POST', blocked, 422)).toEqual(error);
      expect(await send(studio)).toEqual(before);
    }

    const mode = page.getByRole('group', { name: 'Studio mode', exact: true });
    await mode.getByRole('button', { name: 'Explore', exact: true }).click();
    const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
    await inspector.getByText('Edit Explore controls', { exact: true }).click();
    const editor = inspector.getByRole('region', { name: 'Explore authoring', exact: true });
    const control = editor.getByRole('combobox', { name: 'Explore control', exact: true });
    await control.selectOption(primary.id);
    await editor.getByRole('button', { name: 'Remove control', exact: true }).click();
    await expect(editor.getByRole('alert')).toContainText('Behavior “Close opening route”');
    const confirm = editor.getByRole('button', { name: 'Confirm control removal', exact: true });
    await expect(confirm).toBeDisabled();
    await editor.getByRole('button', { name: 'Keep control', exact: true }).click();
    expect(await mcp(studio)).toEqual(before);

    await mode.getByRole('button', { name: 'Build', exact: true }).click();
    await page.getByRole('button', { name: 'Window', exact: true }).click();
    await page.getByRole('button', { name: 'Open Code', exact: true }).click();
    const code = page.getByRole('region', { name: 'Code panel', exact: true });
    const target = code.getByRole('combobox', { name: 'Explore control · route', exact: true });
    await expect(target).toHaveValue(primary.id);
    await target.selectOption({ label: reserve.label });
    await expect
      .poll(async () => (await rest<StudioDocument>(studio)).baseVersion)
      .toBe(before.baseVersion + 1);
    const retargeted = await rest<StudioDocument>(studio);
    expect(retargeted.project?.frameBehaviors).toEqual([
      { ...attachment, parameters: { route: reserve.id } },
    ]);

    const remove = {
      baseVersion: retargeted.baseVersion,
      actions: [{ type: 'exploreControl.remove', controlId: primary.id }],
    };
    expect(await mcp(`${studio}/commands/validate`, 'POST', remove)).toMatchObject({
      actionCount: 1,
    });
    await mode.getByRole('button', { name: 'Explore', exact: true }).click();
    const edit = inspector.getByText('Edit Explore controls', { exact: true });
    if (!(await editor.isVisible())) await edit.click();
    await control.selectOption(primary.id);
    await editor.getByRole('button', { name: 'Remove control', exact: true }).click();
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect
      .poll(async () => (await rest<StudioDocument>(studio)).baseVersion)
      .toBe(retargeted.baseVersion + 1);
    const updated = await mcp<StudioDocument>(studio);
    expect(updated.project?.exploreControls?.map(({ id }) => id)).not.toContain(primary.id);
    expect(updated.project?.frameBehaviors).toEqual(retargeted.project?.frameBehaviors);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP share live Explore values, reject invalid inputs, and reset authored defaults without Score', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const { graph } = JSON.parse(await readFile(queue, 'utf8')) as StudioEnvelope;
    graph.diagram.name = 'Explore bridge without Score';
    delete graph.diagram.settings.studio;
    const seedSource = graph.simulation!.nodes.find((node) => node.type === 'source')!;
    Object.assign(seedSource.source, { startSeconds: 0.2, burst: 1, maxCount: 1 });
    const imported = await rest<Graph>('/import', 'POST', { format: 'json', data: graph }, 201);
    const source = imported.simulation!.nodes.find((node) => node.type === 'source')!;
    const work = imported.simulation!.nodes.find((node) => node.type === 'work')!;
    const edge = imported.simulation!.edges.find(({ sourceNodeId }) => sourceNodeId === source.id)!;
    const graphPath = `/diagrams/${imported.diagram.id}`;
    const path = `${graphPath}/studio`;
    const original = await mcp<StudioDocument>(path);
    expect(original.project).toBeNull();
    const connection: StudioExploreControl = {
      id: randomUUID(),
      label: 'Use primary connection',
      help: 'Allow arrivals to reach Work.',
      unit: '',
      target: { kind: 'edge-enabled', edgeId: edge.id },
      input: { kind: 'boolean', initial: true },
    };
    const staffing = {
      id: randomUUID(),
      label: 'Checkout staffing',
      help: 'Choose the number of open slots.',
      unit: 'workers',
      target: { kind: 'work-capacity', nodeId: work.id },
      input: { kind: 'number', initial: 2, min: 0, max: 4, step: 2 },
    } satisfies StudioExploreControl;
    const author = (control: StudioExploreControl) => ({ type: 'exploreControl.upsert', control });
    const edits = `${path}/commands`;
    await mcp(
      edits,
      'POST',
      {
        baseVersion: original.baseVersion,
        actions: [
          author(connection),
          author({ ...staffing, input: { ...staffing.input, initial: 3 } }),
        ],
      },
      422,
    );
    expect(await rest<StudioDocument>(path)).toEqual(original);
    const authored = await rest<AuthoringResult>(edits, 'POST', {
      baseVersion: original.baseVersion,
      actions: [author(connection), author(staffing)],
    });
    expect(authored.results.map(({ id }) => id)).toEqual([connection.id, staffing.id]);
    expect(await mcp<StudioDocument>(path)).toMatchObject({
      baseVersion: authored.baseVersion,
      project: { scenes: [], exploreControls: [connection, staffing] },
    });
    const saved = await rest<Graph>(graphPath);

    const started = await mcp<Run>(
      `${path}/runs`,
      'POST',
      {
        baseVersion: authored.baseVersion,
        durationSeconds: 0.6,
        seed: 42,
      },
      201,
    );
    const run = `${path}/runs/${started.id}`;
    const controls = `${run}/controls`;
    const values = { [connection.id]: true, [staffing.id]: 2 };
    const restored = {
      status: 'paused',
      state: {
        tick: 0,
        model: { nodes: { [work.id]: { capacity: 2 } } },
        explore: { values, pendingValues: {}, edgeEnabled: { [edge.id]: true }, changes: [] },
      },
    };
    await expect.poll(() => rest<Run>(run)).toMatchObject(restored);
    const set = (controlId: string, value: number | boolean) => ({
      kind: 'explore-set',
      controlId,
      value,
    });
    await rest(controls, 'POST', set(staffing.id, 3), 422);
    await mcp(controls, 'POST', set(connection.id, 1), 422);
    expect(await mcp<Run>(run)).toMatchObject(restored);

    await rest(controls, 'POST', set(connection.id, false));
    await expect
      .poll(async () => (await mcp<Run>(run)).state?.explore?.edgeEnabled[edge.id])
      .toBe(false);
    await mcp(controls, 'POST', set(staffing.id, 4));
    await expect
      .poll(() => rest<Run>(run))
      .toMatchObject({
        status: 'paused',
        state: {
          model: { nodes: { [work.id]: { capacity: 4 } } },
          explore: {
            values: { [connection.id]: false, [staffing.id]: 4 },
            pendingValues: {},
            changes: [
              { sequence: 1, controlId: connection.id, value: false, source: 'user' },
              { sequence: 2, controlId: staffing.id, value: 4, source: 'user' },
            ],
          },
        },
      });
    await rest(controls, 'POST', { kind: 'play' });
    await expect.poll(async () => (await mcp<Run>(run)).status).toBe('completed');
    const closedEvents = (await rest<Run>(run)).state!.model.events;
    expect(closedEvents).toContainEqual(
      expect.objectContaining({ type: 'PARTICLE_CREATED', nodeId: source.id }),
    );
    expect(closedEvents).toContainEqual(
      expect.objectContaining({ type: 'PARTICLE_FAILED', nodeId: source.id }),
    );
    expect(
      closedEvents.some(({ type, edgeId }) => type === 'PARTICLE_ROUTED' && edgeId === edge.id),
    ).toBe(false);

    await mcp(controls, 'POST', { kind: 'reset' });
    await expect.poll(() => rest<Run>(run)).toMatchObject(restored);
    expect(await mcp<Graph>(graphPath)).toEqual(saved);
    await mcp(controls, 'POST', { kind: 'play' });
    await expect.poll(async () => (await rest<Run>(run)).status).toBe('completed');
    expect((await mcp<Run>(run)).state!.model.events).toContainEqual(
      expect.objectContaining({ type: 'PARTICLE_ROUTED', edgeId: edge.id }),
    );
    await rest(controls, 'POST', { kind: 'stop' });
    await mcp(run, 'GET', undefined, 404);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP discover Studio templates and make independent editable copies', async ({
  page,
  playwright,
}) => {
  test.setTimeout(120_000);
  const bridge = new URL(bridgeOrigin!);
  await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const key = 'studio-whiteboard';
    const templatePath = `/templates/${key}`;
    const data = { name: 'Checkout sketch from the bridge', template: key };
    await bridgeAccess(page, request, 'read', bridge);
    const templates = await rest<TemplateRecord[]>('/templates');
    expect(
      templates
        .filter(({ id }) => id.startsWith('studio-'))
        .map(({ id }) => id)
        .sort(),
    ).toEqual([
      'studio-blank',
      'studio-bouncing-ball',
      'studio-constellation',
      'studio-countdown',
      'studio-fields',
      'studio-handoff',
      'studio-headline',
      'studio-keyboard',
      'studio-launch-clock',
      'studio-light-trails',
      'studio-mass-and-impulse',
      'studio-matte',
      'studio-minimap',
      'studio-moveable',
      'studio-night-mix',
      'studio-orbit-lights',
      'studio-pinwheels',
      'studio-pixel-arcade',
      'studio-postcards',
      'studio-print-desk',
      'studio-proof',
      'studio-queue',
      'studio-quiz',
      'studio-redundancy',
      'studio-semaphore',
      'studio-slider',
      'studio-sunrise',
      'studio-vector-wings',
      'studio-whiteboard',
    ]);
    expect(templates.some(({ id }) => id === 'ibm-flowcharting')).toBe(true);
    const template = await mcp<TemplateRecord>(templatePath);
    expect(template).toMatchObject({ id: key, builtin: true });
    expect(template.graph.nodes).toHaveLength(2);
    const desk = await mcp<TemplateRecord>('/templates/studio-print-desk');
    expect(desk).toMatchObject({ id: 'studio-print-desk', name: 'Print desk', builtin: true });
    expect(desk.graph.nodes).toHaveLength(0);
    const keyboard = await mcp<TemplateRecord>('/templates/studio-keyboard');
    expect(keyboard).toMatchObject({ name: 'Color keys', builtin: true, graph: { nodes: [] } });
    const sounds = getStudioProject(keyboard.graph)!.mediaAssets!;
    expect(sounds.map(({ mime }) => mime)).toEqual([
      'audio/mpeg',
      'audio/ogg',
      'audio/ogg',
      'audio/flac',
    ]);
    const night = await mcp<TemplateRecord>('/templates/studio-night-mix');
    expect(night).toMatchObject({
      id: 'studio-night-mix',
      name: 'Night mix',
      builtin: true,
      graph: { nodes: [], diagram: { type: 'freeform' } },
    });
    const originals = getStudioProject(night.graph)!.mediaAssets!;
    expect(originals).toHaveLength(2);
    expect(new Set(originals.map(({ sha256 }) => sha256)).size).toBe(2);
    for (const asset of originals) {
      expect(asset).toMatchObject({
        kind: 'audio',
        mime: 'audio/wav',
        durationMs: 8000,
        byteLength: 256044,
      });
      const wav = Buffer.from(asset.data, 'base64');
      expect(wav.length).toBe(asset.byteLength);
      expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
      expect(wav.readUInt16LE(20)).toBe(1);
      expect(wav.readUInt16LE(22)).toBe(1);
      expect(wav.readUInt32LE(24)).toBe(16000);
      expect(wav.readUInt16LE(34)).toBe(16);
      expect(createHash('sha256').update(wav).digest('hex')).toBe(asset.sha256);
    }
    const mass = await mcp<TemplateRecord>('/templates/studio-mass-and-impulse');
    expect(mass).toMatchObject({ id: 'studio-mass-and-impulse', builtin: true });
    expect(getStudioProject(mass.graph)?.bodies).toMatchObject([{ massKg: 1 }, { massKg: 4 }]);
    const before = await rest<Diagram[]>('/diagrams');
    await mcp('/diagrams', 'POST', data, 403);
    await bridgeAccess(page, request, 'write');
    await rest('/diagrams', 'POST', { ...data, mode: 'example' }, 422);
    await mcp('/diagrams', 'POST', { ...data, type: 'process-simulator' }, 422);
    const directProject = {
      name: 'External Studio document',
      settings: { studio: emptyStudioProject() },
    };
    const studioWriteError = { error: 'Use Studio commands to change the Studio project.' };
    expect(await rest('/diagrams', 'POST', directProject, 422)).toMatchObject(studioWriteError);
    await mcp('/diagrams', 'POST', { ...directProject, template: 'ibm-flowcharting' }, 422);
    await rest('/diagrams', 'POST', { ...directProject, template: 'api-compute-capacity' }, 422);
    expect(
      await mcp('/diagrams', 'POST', { ...data, settings: { studio: null } }, 422),
    ).toMatchObject(studioWriteError);
    expect(await mcp<Diagram[]>('/diagrams')).toEqual(before);

    const settings = { grid: false, showRulers: true, clientPreference: 'preserved' };
    const ordinary = await mcp<Diagram>(
      '/diagrams',
      'POST',
      {
        name: 'Ordinary diagram with settings',
        settings,
      },
      201,
    );
    const ordinaryGraph = await rest<Graph>(`/diagrams/${ordinary.id}`);
    expect(ordinaryGraph.diagram.settings).toMatchObject(settings);
    expect(ordinaryGraph.diagram.settings.studio).toBeUndefined();

    const first = await rest<Diagram>('/diagrams', 'POST', data, 201);
    const second = await mcp<Diagram>('/diagrams', 'POST', { ...data, type: 'flowchart' }, 201);
    const records = await Promise.all([
      mcp<Graph>(`/diagrams/${first.id}`),
      rest<Graph>(`/diagrams/${second.id}`),
    ]);
    const ids = new Set(
      [template.graph, ...records].flatMap((copy) => copy.nodes.map(({ id }) => id)),
    );
    expect(ids.size).toBe(6);
    expect(new Set([template.graph.diagram.id, first.id, second.id]).size).toBe(3);
    for (const [index, graph] of records.entries()) {
      expect(graph.diagram.name).toBe(data.name);
      expect(graph.diagram.type).toBe('flowchart');
      expect(graph.diagram.metadata.studioTemplate).toBe(key);
      expect(graph.nodes.every(({ diagramId }) => diagramId === graph.diagram.id)).toBe(true);
      expect(
        graph.edges.every(({ sourceNodeId, targetNodeId }) =>
          [sourceNodeId, targetNodeId].every((id) => graph.nodes.some((node) => node.id === id)),
        ),
      ).toBe(true);
      const readStudio = index === 0 ? rest : mcp;
      const document = await readStudio<StudioDocument>(`/diagrams/${graph.diagram.id}/studio`);
      expect(document.project).toBeTruthy();
      expect(document.activeRunId).toBeUndefined();
    }
    for (const [templateKey, type] of [
      ['studio-blank', 'blank'],
      ['studio-queue', 'process-simulator'],
      ['studio-countdown', 'freeform'],
      ['studio-quiz', 'flowchart'],
      ['studio-slider', 'freeform'],
      ['studio-fields', 'freeform'],
      ['studio-headline', 'freeform'],
      ['studio-proof', 'freeform'],
      ['studio-print-desk', 'freeform'],
      ['studio-postcards', 'freeform'],
      ['studio-night-mix', 'freeform'],
      ['studio-keyboard', 'freeform'],
      ['studio-sunrise', 'freeform'],
      ['studio-pinwheels', 'freeform'],
      ['studio-launch-clock', 'freeform'],
      ['studio-constellation', 'freeform'],
      ['studio-pixel-arcade', 'freeform'],
      ['studio-vector-wings', 'freeform'],
      ['studio-handoff', 'freeform'],
      ['studio-moveable', 'freeform'],
      ['studio-minimap', 'freeform'],
      ['studio-matte', 'freeform'],
      ['studio-semaphore', 'freeform'],
      ['studio-orbit-lights', 'freeform'],
      ['studio-light-trails', 'freeform'],
      ['studio-redundancy', 'process-simulator'],
      ['studio-bouncing-ball', 'blank'],
      ['studio-mass-and-impulse', 'blank'],
    ] as const) {
      const created = await mcp<Diagram>(
        '/diagrams',
        'POST',
        { name: `Bridge example ${templateKey}`, template: templateKey },
        201,
      );
      expect(created).toMatchObject({ type, metadata: { studioTemplate: templateKey } });
      const document = await rest<StudioDocument>(`/diagrams/${created.id}/studio`);
      expect(document.project).toBeTruthy();
      expect(document.activeRunId).toBeUndefined();
      if (templateKey === 'studio-quiz') {
        expect(document.capabilities.studioFunctions).toBe(true);
        expect(document.project?.behaviorInstances).toHaveLength(3);
      }
      if (templateKey === 'studio-headline') {
        expect(document.capabilities.studioTextRuns).toBe(true);
        const headline = document.project?.cast.find((m) => m.name === 'Headline');
        expect(headline?.content).toMatchObject({
          kind: 'text',
          editable: true,
          text: 'A quiet morning',
          runs: [
            { start: 2, end: 7, fontWeight: 'bold', fontStyle: 'italic' },
            { start: 8, end: 15, color: '#137466' },
          ],
        });
      }
      if (templateKey === 'studio-postcards') {
        expect(document.capabilities.studioPointerEvents).toBe(true);
        const copy = await rest<Graph>(`/diagrams/${created.id}`);
        const script = copy.diagram.settings.behaviors!.definitions[0];
        expect(script).toMatchObject({ name: 'Turn card', version: 4 });
        expect(script.source).toContain('on castPointer');
        expect(script.source).toContain('go to marker target');
        const { cast, markers, castBehaviors } = document.project!;
        for (const name of ['Headland', 'Harbour']) {
          const button = cast.find((member) => member.name === `Visit ${name.toLowerCase()}`)!;
          const marker = markers!.find((item) => item.name === name)!;
          expect(castBehaviors).toContainEqual(
            expect.objectContaining({
              castId: button.id,
              definitionId: script.id,
              enabled: true,
              parameters: { target: marker.id },
            }),
          );
        }
      }
      if (templateKey === 'studio-keyboard') {
        const { mediaAssets, movieBehaviors } = document.project!;
        const play = document.definitions.find(({ name }) => name === 'Play keys')!;
        expect(play.source).toContain('on startMovie');
        expect(movieBehaviors).toMatchObject([{ definitionId: play.id, enabled: true }]);
        expect(mediaAssets).toHaveLength(4);
        for (const original of sounds) {
          const clip = mediaAssets!.find(({ sha256 }) => sha256 === original.sha256)!;
          expect(clip).toMatchObject({ durationMs: 2000, mime: original.mime });
          expect(clip.id).not.toBe(original.id);
          expect(clip).not.toHaveProperty('data');
        }
      }
      if (templateKey === 'studio-night-mix') {
        expect(created.id).not.toBe(night.graph.diagram.id);
        expect(document.capabilities).toMatchObject({
          studioMediaTransport: true,
          studioSoundMix: true,
          studioMediaRanges: true,
          studioMediaCues: true,
          studioMediaWaits: true,
          studioInputWaits: true,
          studioTempoFps: true,
          studioMediaCueReads: true,
          studioAudioFormats: ['audio/wav', 'audio/mpeg', 'audio/ogg', 'audio/flac'],
        });
        const { cast, sprites, mediaAssets, movieBehaviors, behaviorInstances } = document.project!;
        const tape = document.definitions.find(({ name }) => name === 'Tape start')!;
        const mix = document.definitions.find(({ name }) => name === 'Mix')!;
        expect(tape.version).toBe(4);
        expect(tape.source).toContain('on startMovie');
        expect(tape.source).toContain('hold score');
        expect(movieBehaviors).toMatchObject([{ definitionId: tape.id, enabled: true }]);
        expect(mediaAssets).toHaveLength(2);
        for (const [channel, name, pan] of [
          [1, 'Bass line', -100],
          [2, 'Bells', 100],
        ] as const) {
          expect(tape.source).toContain(`play sound ${channel} member "${name}"`);
          expect(tape.source).toContain(`set pan of sound ${channel} to ${pan}`);
          const members = cast.filter((member) => member.name === name);
          expect(members).toHaveLength(1);
          const { content } = members[0];
          const sound = mediaAssets!.find(
            ({ id }) => content.kind === 'media' && content.assetId === id,
          )!;
          expect(sound.sha256).toBe(originals[channel - 1].sha256);
          expect(sound.id).not.toBe(originals[channel - 1].id);
          expect(sound).not.toHaveProperty('data');
        }
        expect(mix.version).toBe(4);
        expect(mix.source).toContain('on spriteActivated');
        expect(behaviorInstances).toHaveLength(6);
        for (const choice of ['Bass', 'Bells', 'Both', 'Swap', 'Fade out', 'Fade in']) {
          const button = sprites.find(({ name }) => name === choice)!;
          expect(cast.find(({ id }) => id === button.castId)?.content).toMatchObject({
            kind: 'button',
            text: choice,
          });
          expect(behaviorInstances).toContainEqual(
            expect.objectContaining({
              spriteId: button.id,
              definitionId: mix.id,
              enabled: true,
              parameters: { choice },
            }),
          );
        }
      }
      if (templateKey === 'studio-print-desk') {
        expect(document.capabilities.studioFieldFormats).toBe(true);
        const copy = await rest<Graph>(`/diagrams/${created.id}`);
        expect(copy.nodes).toHaveLength(0);
        const definitions = copy.diagram.settings.behaviors!.definitions;
        const masthead = definitions.find(({ name }) => name === 'Masthead')!;
        const controls = definitions.find(({ name }) => name === 'Print controls')!;
        expect(masthead.source).toMatch(/on startMovie/i);
        expect(controls.source).toContain('fieldHTML');
        expect(controls.source).toContain('fieldRTF');
        const { cast, sprites, movieBehaviors, behaviorInstances } = document.project!;
        const draft = sprites.find(({ name }) => name === 'Draft')!;
        expect(movieBehaviors).toContainEqual(
          expect.objectContaining({ definitionId: masthead.id, enabled: true }),
        );
        for (const name of ['Draft', 'HTML proof', 'RTF proof']) {
          const sprite = sprites.find((item) => item.name === name)!;
          const { content } = cast.find(({ id }) => id === sprite.castId)!;
          expect(content.kind).toBe('text');
          expect(sprite.editable ?? (content.kind === 'text' && content.editable)).toBe(
            name === 'Draft',
          );
          if (name !== 'Draft') {
            expect(behaviorInstances).toContainEqual(
              expect.objectContaining({
                spriteId: sprite.id,
                definitionId: controls.id,
                enabled: true,
                parameters: { draft: draft.id, useRTF: name === 'RTF proof' },
              }),
            );
          }
        }
      }
      if (templateKey === 'studio-launch-clock') {
        expect(document.capabilities.studioTimerObjects).toBe(true);
        expect(document.project?.movieBehaviors?.length).toBeGreaterThan(0);
      }
      if (templateKey === 'studio-constellation') {
        expect(document.capabilities.studioPrimaryScripts).toBe(true);
        expect(document.project?.scenes).toMatchObject([{ name: 'Night sky' }]);
        const copy = await rest<Graph>(`/diagrams/${created.id}`);
        const script = copy.diagram.settings.behaviors?.definitions[0];
        expect(script).toMatchObject({
          name: 'Starlight',
          source: expect.stringMatching(/on startMovie/i),
        });
        expect(document.project?.movieBehaviors).toMatchObject([
          { definitionId: script?.id, enabled: true },
        ]);
      }
      if (templateKey === 'studio-fields') {
        expect(document.capabilities.studioEditableFields).toBe(true);
        expect(document.capabilities.studioRichPaste).toBe(true);
        expect(
          document.project?.cast.filter(
            ({ content }) => content.kind === 'text' && content.editable,
          ),
        ).toHaveLength(2);
      }
      if (templateKey === 'studio-slider') {
        expect(document.capabilities.studioSpriteMotion).toBe(true);
        expect(document.project?.behaviorInstances).toHaveLength(2);
      }
      if (templateKey === 'studio-semaphore') {
        expect(document.capabilities.studioSpriteRegistration).toBe(true);
        const { cast, sprites, spans, tracks, markers } = document.project!;
        const arm = cast.find((member) => member.name === 'Signal arm')!;
        expect(arm.content).toMatchObject({ kind: 'asset', regPoint: { x: 0.1, y: 0.5 } });
        const signals = sprites.filter((sprite) => sprite.castId === arm.id);
        expect(signals.map((sprite) => sprite.name).sort()).toEqual(['East signal', 'West signal']);
        expect(signals.every((sprite) => !sprite.pivot)).toBe(true);
        expect(signals[0].transform.widthPx).not.toBe(signals[1].transform.widthPx);
        expect(markers?.find((marker) => marker.name === 'Both clear')?.frame).toBe(114);
        const placements = signals.map((sprite) => spans.find((s) => s.spriteId === sprite.id)!);
        expect(placements[0].channelId).not.toBe(placements[1].channelId);
        for (const placement of placements) {
          const rotation = tracks?.find(
            (t) => t.spanId === placement.id && t.property === 'rotation',
          );
          expect(rotation?.keyframes.length).toBeGreaterThan(1);
        }
      }
      if (templateKey === 'studio-blank') {
        expect(document.project).toMatchObject({
          cast: [],
          sprites: [],
          spans: [],
          stageFrame: { widthPx: 1280, heightPx: 720, background: 'transparent' },
          scenes: [{ id: expect.any(String), name: 'Scene 1', frameCount: 120 }],
          channels: [{ sceneId: document.project?.scenes[0].id, name: 'Channel 1' }],
        });
      }
    }
    expect(await rest<TemplateRecord>(templatePath)).toEqual(template);
  } finally {
    await request.dispose();
  }
});

test('builds the documented checkout from an empty vault and runs it identically in Studio, REST and MCP', async ({
  page,
  playwright,
}) => {
  test.setTimeout(120_000);
  const bridge = new URL(bridgeOrigin!);
  const title = 'Checkout from MCP';
  const recipe = JSON.parse(await readFile(queueBehaviors, 'utf8')) as StudioEnvelope;
  const expectedProject = getStudioProject(recipe.graph)!;
  const { definitions } = recipe.graph.diagram.settings.behaviors!;
  const spriteBinding = expectedProject.behaviorInstances![0];
  const frameBinding = expectedProject.frameBehaviors![0];
  const spriteSource = definitions.find(({ id }) => id === spriteBinding.definitionId)!;
  const frameSource = definitions.find(({ id }) => id === frameBinding.definitionId)!;
  const builder = fileURLToPath(
    new URL('../../../scripts/studio-checkout-batch.mjs', import.meta.url),
  );
  const build = (...args: string[]) =>
    JSON.parse(execFileSync(process.execPath, [builder, ...args], { encoding: 'utf8' }));

  await page.addInitScript(() => {
    const observed = window as Window & { checkoutCapture?: StudioRunCapture };
    window.Worker = class extends window.Worker {
      postMessage(
        message: StudioWorkerCommand,
        options?: Transferable[] | StructuredSerializeOptions,
      ) {
        if (message.kind === 'studio-start')
          observed.checkoutCapture = structuredClone(message.capture);
        if (Array.isArray(options)) super.postMessage(message, options);
        else super.postMessage(message, options);
      }
    };
  });
  await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    expect(await mcp<Diagram[]>('/diagrams')).toEqual([]);
    const diagram = await mcp<Diagram>(
      '/diagrams',
      'POST',
      { name: title, type: 'process-simulator' },
      201,
    );
    const graphPath = `/diagrams/${diagram.id}`;
    const studio = `${graphPath}/studio`;
    const edits = `${studio}/commands`;
    const runs = `${studio}/runs`;
    const starter = await mcp<Graph>(graphPath);
    expect(starter.diagram.metadata.studioTemplate).toBeUndefined();
    expect(starter.simulation?.nodes.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['Store customers', 'Store sales']),
    );
    const emptyStudio = await mcp<StudioDocument>(studio);
    expect(emptyStudio.project).toBeNull();
    expect((await rest<StudioDocument>(studio)).capabilities).toEqual(emptyStudio.capabilities);

    const documentedActions = await documentedStudioActions(request);
    expect([...emptyStudio.capabilities.authoringActions].sort()).toEqual(documentedActions.sort());

    const installModel = async (target: Graph) => {
      const { id, version } = target.diagram;
      const submitted = build('--model', String(version)) as {
        baseVersion: number;
        model: NonNullable<Graph['simulation']>;
      };
      const installed = await mcp<Graph>(`/diagrams/${id}/simulation`, 'PUT', submitted);
      const nodeIds = new Map(installed.nodes.map(({ externalId, id }) => [externalId, id]));
      const edgeIds = new Map(installed.edges.map(({ externalId, id }) => [externalId, id]));
      expect(installed.simulation).toEqual({
        ...submitted.model,
        nodes: submitted.model.nodes.map((node) => ({ ...node, id: nodeIds.get(node.id) })),
        edges: submitted.model.edges.map((edge) => ({
          ...edge,
          id: edgeIds.get(edge.id),
          sourceNodeId: nodeIds.get(edge.sourceNodeId),
          targetNodeId: nodeIds.get(edge.targetNodeId),
        })),
      });
      expect(installed.diagram.version).toBeGreaterThan(version);
      return installed;
    };
    const modelled = await installModel(starter);
    const model = modelled.simulation!;
    const original = await mcp<StudioDocument>(studio);
    expect(original).toMatchObject({ baseVersion: modelled.diagram.version, project: null });
    const batch = build(String(original.baseVersion)) as {
      baseVersion: number;
      actions: unknown[];
    };
    expect(await mcp(`${edits}/validate`, 'POST', batch)).toEqual({
      diagramId: diagram.id,
      baseVersion: original.baseVersion,
      actionCount: batch.actions.length,
    });
    expect(await rest<StudioDocument>(studio)).toEqual(original);
    const { operationId } = await mcp<{ operationId: string }>('/operations', 'POST', {}, 201);
    const committed = await mcp<AuthoringResult>(edits, 'POST', batch, 200, operationId);
    expect(committed).toMatchObject({
      diagramId: diagram.id,
      baseVersion: original.baseVersion + 1,
    });
    expect(committed.results).toHaveLength(batch.actions.length);
    expect(await rest(edits, 'POST', batch, 200, operationId)).toEqual(committed);
    expect(await mcp(`/operations/${operationId}`)).toMatchObject({
      state: 'succeeded',
      resultAvailable: true,
      status: 200,
      result: committed,
    });
    const built = await rest<StudioDocument>(studio);
    expect(built.project).toMatchObject({ ...expectedProject });
    expect(built.definitions).toEqual([spriteSource, frameSource]);

    await page.getByRole('button', { name: title, exact: true }).click();
    await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
    const spritePicker = page.getByRole('combobox', { name: 'Stage sprite', exact: true });
    await spritePicker.selectOption(spriteBinding.spriteId);
    const staffName = page.getByLabel('Sprite name', { exact: true });
    const changedName = 'Lead checkout cashier';
    await staffName.fill(changedName);
    await staffName.press('Enter');
    await expect
      .poll(
        async () =>
          (await rest<StudioDocument>(studio)).project?.sprites.find(
            ({ id }) => id === spriteBinding.spriteId,
          )?.name,
      )
      .toBe(changedName);
    await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
    const edited = await rest<Graph>(graphPath);
    expect(edited.diagram.version).toBeGreaterThan(committed.baseVersion);
    expect(edited.simulation).toEqual(model);
    const startOptions = (baseVersion: number) => ({
      baseVersion,
      seed: model.defaults.seed,
      durationSeconds: model.defaults.durationSeconds,
      queueSignals: { upper: 20, lower: 10, upSignal: 'rush', downSignal: 'normal' },
    });
    expect(await mcp(runs, 'POST', startOptions(edited.diagram.version), 403)).toMatchObject({
      code: 'SIMULATION_BEHAVIOR_NOT_APPROVED',
    });
    const approve = async (editor: Locator, definition: typeof spriteSource) => {
      await editor
        .getByRole('combobox', { name: 'Saved Behavior', exact: true })
        .selectOption(definition.id);
      await editor.getByRole('button', { name: 'Review saved source', exact: true }).click();
      const review = editor.getByRole('group', { name: `Review ${definition.name}`, exact: true });
      expect(await review.locator('code').textContent()).toBe(definition.source);
      await review.getByRole('button', { name: 'Allow saved source', exact: true }).click();
      await expect(
        editor.getByRole('button', { name: 'Revoke execution trust', exact: true }),
      ).toBeVisible();
    };
    await approve(
      page.getByRole('region', { name: `Sprite Behaviors for ${changedName}`, exact: true }),
      spriteSource,
    );
    const firstApproval = await rest<StudioDocument>(studio);
    expect(await rest(runs, 'POST', startOptions(firstApproval.baseVersion), 403)).toMatchObject({
      code: 'SIMULATION_BEHAVIOR_NOT_APPROVED',
    });
    expect((await rest<StudioDocument>(studio)).activeRunId).toBeUndefined();

    await page.getByRole('button', { name: 'Window', exact: true }).click();
    await page.getByRole('button', { name: 'Open Code', exact: true }).click();
    const code = page.getByRole('region', { name: 'Code panel', exact: true });
    await code.getByLabel('Frame for code', { exact: true }).fill(String(frameBinding.frame));
    const frame = code.getByRole('region', { name: /Frame Behaviors.*Frame 60/ });
    await approve(frame, frameSource);
    await code.getByRole('button', { name: 'Close Code panel', exact: true }).click();

    await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
    const saved = await rest<Graph>(graphPath);
    const savedProject = getStudioProject(saved)!;
    const options = startOptions(saved.diagram.version);
    const score = page.getByRole('region', { name: 'Score controls', exact: true });
    const play = score.getByRole('button', { name: 'Play', exact: true });
    const reset = score.getByRole('button', { name: 'Reset', exact: true });
    const input = { kind: 'signal', signal: 'checkout-parity-probe' };
    const snapshots = [];
    for (const host of ['ui', 'rest', 'mcp'] as const) {
      const bridgeCall = host === 'mcp' ? mcp : rest;
      let runId: string;
      if (host === 'ui') {
        await play.click();
        await expect
          .poll(async () => (await rest<StudioDocument>(studio)).activeRunId)
          .toBeDefined();
        runId = (await rest<StudioDocument>(studio)).activeRunId!;
        // Normal UI Play starts immediately. Reset the same capture to queue the common input at tick zero.
        await reset.click();
      } else {
        runId = (await bridgeCall<Run>(runs, 'POST', options, 201)).id;
      }
      const path = `${runs}/${runId}`;
      const controls = `${path}/controls`;
      const read = () => bridgeCall<Run>(path);
      await expect.poll(read).toMatchObject({
        id: runId,
        baseVersion: options.baseVersion,
        seed: options.seed,
        durationSeconds: options.durationSeconds,
        status: 'paused',
        state: { tick: 0, pendingInputs: 0, inputs: [], score: { started: false } },
      });
      const capture = await page.evaluate(
        () => (window as Window & { checkoutCapture?: StudioRunCapture }).checkoutCapture,
      );
      expect(capture?.options).toMatchObject({
        runId,
        seed: options.seed,
        durationSeconds: options.durationSeconds,
      });
      expect(capture?.model).toEqual(model);
      expect(capture?.project).toEqual(savedProject);
      expect(capture?.behaviorSources).toEqual([spriteSource, frameSource]);
      expect(capture?.queueSignals).toEqual(options.queueSignals);
      await bridgeCall(controls, 'POST', input);
      await expect.poll(async () => (await read()).state?.pendingInputs).toBe(1);
      if (host === 'ui') await play.click();
      else await bridgeCall(controls, 'POST', { kind: 'play' });
      await expect(score.getByText('Completed', { exact: true })).toBeVisible({ timeout: 20_000 });
      const completed = await read();
      expect(completed.state?.inputs).toEqual([{ tick: 0, sequence: 1, intent: input }]);
      snapshots.push(completed.state!);
      if (host === 'ui') await score.getByRole('button', { name: 'Stop run', exact: true }).click();
      else await bridgeCall(controls, 'POST', { kind: 'stop' });
      await expect
        .poll(async () => (await rest<StudioDocument>(studio)).activeRunId)
        .toBeUndefined();
    }

    const [ui, restRun, mcpRun] = snapshots;
    expect(restRun).toEqual(ui);
    expect(mcpRun).toEqual(ui);
    expect(ui.model.metrics.completed).toBeGreaterThan(0);
    expect(ui.model.events.length).toBeGreaterThan(0);
    for (const signal of ['rush', 'present-rush', 'normal']) {
      expect(ui.trace).toContainEqual(
        expect.objectContaining({ kind: 'signal', signal, outcome: 'matched' }),
      );
    }
    expect(ui.behaviors?.trace).toEqual(
      expect.arrayContaining([
        ...expectedProject.behaviorInstances!.map(({ id, parameters }) =>
          expect.objectContaining({
            instanceId: id,
            event: expect.objectContaining({ kind: 'spriteEntered' }),
            outcome: 'applied',
            detail: expect.stringContaining(String(parameters.opacity)),
          }),
        ),
        expect.objectContaining({
          instanceId: frameBinding.id,
          event: expect.objectContaining({ kind: 'frameEntered', frame: 60 }),
          outcome: 'applied',
        }),
      ]),
    );

    await test.step('guard the authored rush cue with the same arrival identity as Score', async () => {
      const { queueSignals: _queueSignals, ...manual } = options;
      const started = await rest<Run>(runs, 'POST', manual, 201);
      const path = `${runs}/${started.id}`;
      const controls = `${path}/controls`;
      const read = () => mcp<Run>(path);
      await rest(controls, 'POST', { kind: 'play' });
      await expect.poll(async () => (await read()).state?.score.waits[0]?.signal).toBe('rush');
      const firstOrdinal = (await read()).state!.score.waits[0].arrivalOrdinal;
      const revisit = {
        kind: 'goto',
        markerId: expectedProject.markers!.find(({ name }) => name === 'Normalday')!.id,
      };
      await mcp(controls, 'POST', revisit);
      await expect
        .poll(async () => (await read()).state?.score.waits[0]?.arrivalOrdinal)
        .toBe(firstOrdinal + 1);
      await rest(controls, 'POST', { kind: 'pause' });
      await expect.poll(async () => (await read()).status).toBe('paused');
      const paused = (await read()).state!;
      const arrivalOrdinal = paused.score.waits[0].arrivalOrdinal;
      expect(paused.inputs).toMatchObject([{ intent: revisit, sequence: 1 }]);
      const stale = { kind: 'signal', signal: 'rush', arrivalOrdinal: firstOrdinal };
      const current = { ...stale, arrivalOrdinal };
      await rest(controls, 'POST', stale);
      await mcp(controls, 'POST', current);
      await expect.poll(async () => (await read()).state?.pendingInputs).toBe(2);
      await mcp(controls, 'POST', { kind: 'play' });
      await expect
        .poll(async () =>
          (await read()).state?.trace.filter(
            (row) => row.kind === 'signal' && row.signal === 'rush',
          ),
        )
        .toMatchObject([
          { outcome: 'ignored', tick: paused.tick + 1 },
          { outcome: 'matched', tick: paused.tick + 1 },
        ]);
      expect((await read()).state?.inputs).toEqual([
        ...paused.inputs,
        ...[stale, current].map((intent, index) => ({
          tick: paused.tick + 1,
          sequence: index + 2,
          intent,
        })),
      ]);
      await rest(controls, 'POST', { kind: 'stop' });
    });
    const after = await mcp<Graph>(graphPath);
    expect(after.diagram.version).toBe(saved.diagram.version);
    expect(getStudioProject(after)).toEqual(savedProject);
    expect(after.simulation).toEqual(model);

    await test.step('reuse the documented model recipe in a second simulator in the same vault', async () => {
      const repeatedTitle = 'Second checkout from MCP';
      const second = await mcp<Diagram>(
        '/diagrams',
        'POST',
        { name: repeatedTitle, type: 'process-simulator' },
        201,
      );
      const other = await installModel(await mcp<Graph>(`/diagrams/${second.id}`));
      const originalIds = new Set([...model.nodes, ...model.edges].map(({ id }) => id));
      expect(
        [...other.simulation!.nodes, ...other.simulation!.edges].some(({ id }) =>
          originalIds.has(id),
        ),
      ).toBe(false);
      await page.getByRole('button', { name: repeatedTitle, exact: true }).click();
      await expect(
        page.getByRole('heading', { name: repeatedTitle, exact: true, level: 1 }),
      ).toBeVisible();
      const charts = page.locator('.studio-dock-charts');
      for (const { name } of model.nodes)
        await expect(charts.getByText(name, { exact: true })).toBeVisible();
    });
  } finally {
    await request.dispose();
  }
});

test('REST and MCP author one editable queue project and share reviewed Studio runtime state', async ({
  page,
  playwright,
}) => {
  test.setTimeout(120_000);
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const fixture = JSON.parse(await readFile(queue, 'utf8')) as StudioEnvelope;
    const model = fixture.graph.simulation!;
    const work = model.nodes.find(({ type }) => type === 'work')!;
    const scenarioId = 'checkout-line-variant';
    model.scenarios.push({
      id: scenarioId,
      name: 'Checkout line variant',
      overrides: { nodes: { [work.id]: { work: { processingSeconds: 0.6 } } } },
    });
    await page.getByLabel('Import file', { exact: true }).setInputFiles({
      name: 'queue-with-variant.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(fixture)),
    });
    const title = 'Studio · Normalday and Rush';
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
    await bridgeAccess(page, request, 'read', bridge);
    const diagrams = await rest<Diagram[]>('/diagrams');
    const diagram = diagrams.find(({ name }) => name === title)!;
    expect(diagram.id).toBeTruthy();
    const path = `/diagrams/${diagram.id}/studio`;
    const graphPath = `/diagrams/${diagram.id}`;
    const edits = `${path}/commands`;
    const original = await mcp<StudioDocument>(path);
    const originalGraph = await rest<Graph>(graphPath);
    const sceneId = original.project!.scenes[0].id;
    const deniedMarker = {
      type: 'marker.upsert',
      marker: { id: randomUUID(), sceneId, frame: 10, name: 'Read cannot write' },
    };
    await rest(edits, 'POST', { baseVersion: original.baseVersion, actions: [deniedMarker] }, 403);
    await bridgeAccess(page, request, 'write');

    const staffCast = randomUUID();
    const ballCast = randomUUID();
    const floorCast = randomUUID();
    const cashier = randomUUID();
    const backupCashier = randomUUID();
    const ball = randomUUID();
    const floor = randomUUID();
    const channelA = randomUUID();
    const channelB = randomUUID();
    const spanA = randomUUID();
    const spanB = randomUUID();
    const marker = { id: randomUUID(), sceneId, frame: 10, name: 'Bridge checkpoint' };
    const keyframe = { id: randomUUID(), frame: 0, value: '#7799bd' };
    const definition = {
      id: randomUUID(),
      name: 'Bridge shift opacity',
      version: 4,
      source:
        'parameter percent as number\non spriteEntered\n  set opacity of sprite to percent\nend',
    };
    const binding = {
      id: randomUUID(),
      definitionId: definition.id,
      enabled: true,
      parameters: { percent: 45 },
    };
    const actions = [
      {
        type: 'cast.upsert',
        member: {
          id: staffCast,
          name: 'Bridge cashier',
          content: { kind: 'text', text: 'Cashier' },
        },
      },
      {
        type: 'cast.upsert',
        member: { id: ballCast, name: 'Bridge ball', content: { kind: 'shape', shape: 'ellipse' } },
      },
      {
        type: 'cast.upsert',
        member: {
          id: floorCast,
          name: 'Bridge floor',
          content: { kind: 'shape', shape: 'rectangle' },
        },
      },
      {
        type: 'sprite.place',
        spriteId: cashier,
        castId: staffCast,
        name: 'Bridge cashier A',
        position: { xPx: 140, yPx: 110, widthPx: 110, heightPx: 60 },
      },
      {
        type: 'sprite.place',
        spriteId: backupCashier,
        castId: staffCast,
        name: 'Bridge cashier B',
        position: { xPx: 280, yPx: 110, widthPx: 110, heightPx: 60 },
      },
      {
        type: 'sprite.place',
        spriteId: ball,
        castId: ballCast,
        position: { xPx: 320, yPx: 180, widthPx: 50, heightPx: 50 },
      },
      {
        type: 'sprite.place',
        spriteId: floor,
        castId: floorCast,
        position: { xPx: 280, yPx: 330, widthPx: 160, heightPx: 20 },
      },
      { type: 'channel.upsert', channel: { id: channelA, sceneId, name: 'Bridge shift A' } },
      { type: 'channel.upsert', channel: { id: channelB, sceneId, name: 'Bridge shift B' } },
      {
        type: 'span.upsert',
        span: { id: spanA, channelId: channelA, spriteId: cashier, firstFrame: 0, endFrame: 120 },
      },
      {
        type: 'span.upsert',
        span: {
          id: spanB,
          channelId: channelB,
          spriteId: backupCashier,
          firstFrame: 0,
          endFrame: 120,
        },
      },
      { type: 'marker.upsert', marker },
      { type: 'keyframe.upsert', spanId: spanB, property: 'color', keyframe },
      { type: 'behavior.definition.upsert', scope: 'sprite', definition },
      { type: 'behavior.binding.upsert', target: { spriteId: cashier }, binding },
      { type: 'physics.enable', spriteId: ball },
      { type: 'physics.enable', spriteId: floor },
    ];
    const payload = { baseVersion: original.baseVersion, actions };
    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const saved = await mcp<AuthoringResult>(edits, 'POST', payload, 200, operationId);
    expect(saved.baseVersion).toBe(original.baseVersion + 1);
    expect(saved.results).toHaveLength(actions.length);
    expect(await rest(edits, 'POST', payload, 200, operationId)).toEqual(saved);
    expect(await mcp(`/operations/${operationId}`)).toMatchObject({
      state: 'succeeded',
      resultAvailable: true,
      status: 200,
      result: saved,
    });
    expect(
      await rest(edits, 'POST', { ...payload, actions: [deniedMarker] }, 409, operationId),
    ).toMatchObject({ code: 'OPERATION_CONFLICT' });
    expect(await rest(edits, 'POST', { ...payload, actions: [deniedMarker] }, 409)).toMatchObject({
      code: 'VERSION_CONFLICT',
    });

    const afterBatch = await rest<StudioDocument>(path);
    const staff = afterBatch.project!.sprites.filter(({ castId }) => castId === staffCast);
    expect(staff.map(({ id }) => id)).toEqual([cashier, backupCashier]);
    expect(afterBatch.project?.markers).toContainEqual(marker);
    expect(afterBatch.project?.tracks?.find(({ spanId }) => spanId === spanB)?.keyframes).toEqual([
      keyframe,
    ]);
    expect(afterBatch.project?.behaviorInstances).toContainEqual({ ...binding, spriteId: cashier });
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect
      .poll(async () => (await rest<StudioDocument>(path)).project)
      .toEqual(original.project);
    const undoneGraph = await rest<Graph>(graphPath);
    expect(undoneGraph.nodes).toEqual(originalGraph.nodes);
    expect(undoneGraph.edges).toEqual(originalGraph.edges);
    expect(undoneGraph.simulation).toEqual(originalGraph.simulation);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect
      .poll(async () => (await rest<StudioDocument>(path)).project)
      .toEqual(afterBatch.project);
    const redone = await rest<StudioDocument>(path);
    expect(redone.definitions).toEqual(afterBatch.definitions);
    expect(
      await mcp(
        edits,
        'POST',
        {
          baseVersion: redone.baseVersion,
          actions: [
            deniedMarker,
            { type: 'physics.material.update', spriteId: ball, changes: { massKg: -1 } },
          ],
        },
        422,
      ),
    ).toMatchObject({ code: 'STUDIO_INVALID' });
    const afterFailure = await rest<StudioDocument>(path);
    expect(afterFailure.project).toEqual(afterBatch.project);
    expect(afterFailure.definitions).toEqual(afterBatch.definitions);

    const material = { massKg: 3.25, restitution: 0.82, friction: 0.28, linearDamping: 0.1 };
    const physicsEdit = await rest<AuthoringResult>(edits, 'POST', {
      baseVersion: afterFailure.baseVersion,
      actions: [
        { type: 'physics.material.update', spriteId: ball, changes: material },
        { type: 'physics.gravity.update', gravityMps2: 12 },
      ],
    });
    const physicsProject = (await mcp<StudioDocument>(path)).project!;
    const ballBody = physicsProject.bodies!.find(({ id }) => id === physicsEdit.results[0].id)!;
    expect(ballBody).toMatchObject({ ...material, type: 'dynamic' });
    expect(physicsProject.bodies).toHaveLength(2);
    expect(physicsProject.physics?.gravityMps2).toBe(12);

    const spritePicker = page.getByRole('combobox', { name: 'Stage sprite', exact: true });
    await expect(spritePicker.locator(`option[value="${ball}"]`)).toHaveText('Bridge ball');
    await spritePicker.selectOption(ball);
    await expect(page.getByLabel('Mass (kg)', { exact: true })).toHaveValue('3.25');
    await expect(page.getByLabel('Restitution (bounce)', { exact: true })).toHaveValue('0.82');
    await spritePicker.selectOption(cashier);
    const name = page.getByLabel('Sprite name', { exact: true });
    await name.fill('Bridge lead cashier');
    await name.press('Enter');
    await expect
      .poll(
        async () =>
          (await rest<StudioDocument>(path)).project?.sprites.find(({ id }) => id === cashier)
            ?.name,
      )
      .toBe('Bridge lead cashier');
    const revision = (await rest<StudioDocument>(path)).baseVersion;
    const options = {
      baseVersion: revision,
      seed: 42,
      durationSeconds: 8,
      queueSignals: { upper: 20, lower: 10, upSignal: 'rush', downSignal: 'normal' },
    };
    expect(await mcp(`${path}/runs`, 'POST', options, 403)).toMatchObject({
      code: 'SIMULATION_BEHAVIOR_NOT_APPROVED',
    });

    const editor = page.getByRole('region', {
      name: 'Sprite Behaviors for Bridge lead cashier',
      exact: true,
    });
    await editor
      .getByRole('combobox', { name: 'Saved Behavior', exact: true })
      .selectOption({ label: definition.name });
    await editor.getByRole('button', { name: 'Review saved source', exact: true }).click();
    const review = editor.getByRole('group', { name: `Review ${definition.name}`, exact: true });
    await expect(review.locator('code')).toHaveText(definition.source);
    await review.getByRole('button', { name: 'Allow saved source', exact: true }).click();
    const approved = await rest<StudioDocument>(path);

    const controls = page.getByRole('region', { name: 'Score controls', exact: true });
    await controls.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(async () => (await rest<StudioDocument>(path)).activeRunId).toBeTruthy();
    const uiRunId = (await mcp<StudioDocument>(path)).activeRunId!;
    await expect(controls.getByText('Completed', { exact: true })).toBeVisible({ timeout: 20_000 });
    const ui = await mcp<Run>(`${path}/runs/${uiRunId}`);
    expect(ui).toMatchObject({
      id: uiRunId,
      seed: options.seed,
      durationSeconds: options.durationSeconds,
      status: 'completed',
    });
    expect(ui.baseVersion).toBeGreaterThanOrEqual(approved.baseVersion);
    expect(ui.state?.behaviors?.trace).toContainEqual(
      expect.objectContaining({
        instanceId: binding.id,
        event: expect.objectContaining({ kind: 'spriteEntered' }),
        outcome: 'applied',
      }),
    );
    expect(ui.state?.physics?.contacts.length).toBeGreaterThan(0);

    await mcp(`${path}/runs/${uiRunId}/controls`, 'POST', { kind: 'reset' });
    await expect.poll(async () => (await rest<Run>(`${path}/runs/${uiRunId}`)).state?.tick).toBe(0);
    await expect(controls.getByText('Ready', { exact: true })).toBeVisible();
    const reset = (await rest<Run>(`${path}/runs/${uiRunId}`)).state!;
    expect(reset.physics?.bodies.find(({ id }) => id === ballBody.id)?.pose).toEqual(ballBody.pose);
    expect(reset.physics?.contacts).toEqual([]);
    await controls.getByRole('button', { name: 'Stop run', exact: true }).click();
    await expect.poll(async () => (await rest<StudioDocument>(path)).activeRunId).toBeUndefined();

    const replayDocument = await rest<StudioDocument>(path);
    expect(replayDocument.project).toEqual(approved.project);
    expect(replayDocument.definitions).toEqual(approved.definitions);
    const repeated = await mcp<Run>(
      `${path}/runs`,
      'POST',
      { ...options, baseVersion: replayDocument.baseVersion },
      201,
    );
    expect(repeated.id).not.toBe(uiRunId);
    expect(repeated.baseVersion).toBe(replayDocument.baseVersion);
    expect((await rest<StudioDocument>(path)).activeRunId).toBe(repeated.id);
    await rest(`${path}/runs/${repeated.id}/controls`, 'POST', { kind: 'play' });
    await expect(controls.getByText('Completed', { exact: true })).toBeVisible({ timeout: 20_000 });
    const replay = await rest<Run>(`${path}/runs/${repeated.id}`);
    expect(replay.state).toMatchObject({
      tick: ui.state!.tick,
      trace: ui.state!.trace,
      score: ui.state!.score,
      behaviors: ui.state!.behaviors,
      physics: ui.state!.physics,
      model: { metrics: ui.state!.model.metrics, events: ui.state!.model.events },
    });

    await bridgeAccess(page, request, 'read');
    await expect.poll(async () => (await rest<StudioDocument>(path)).activeRunId).toBeUndefined();
    await rest(`${path}/runs/${repeated.id}`, 'GET', undefined, 404);
    await bridgeAccess(page, request, 'write');
    const editable = await mcp<StudioDocument>(path);
    expect(editable.activeRunId).toBeUndefined();
    const extraScene = { id: randomUUID(), name: 'Checkout review', frameCount: 90 };
    const reordered = await mcp<AuthoringResult>(`${path}/commands`, 'POST', {
      baseVersion: editable.baseVersion,
      actions: [
        { type: 'scene.upsert', scene: extraScene },
        { type: 'scene.move', sceneId: extraScene.id, index: 0 },
      ],
    });
    expect((await rest<StudioDocument>(path)).project?.scenes[0]).toEqual(extraScene);
    await rest(`${path}/commands`, 'POST', {
      baseVersion: reordered.baseVersion,
      actions: [{ type: 'scene.remove', sceneId: extraScene.id }],
    });
    const restored = await mcp<StudioDocument>(path);
    expect(restored.project).toEqual(editable.project);
    const frame = { widthPx: 640, heightPx: 360, background: '#123456' };
    const framed = await rest<AuthoringResult>(edits, 'POST', {
      baseVersion: restored.baseVersion,
      actions: [{ type: 'stageFrame.set', frame }],
    });
    expect((await mcp<StudioDocument>(path)).project?.stageFrame).toEqual(frame);
    await expect(page.locator('[data-stage-frame]')).toHaveCSS(
      'background-color',
      'rgb(18, 52, 86)',
    );
    const unframed = await mcp<AuthoringResult>(edits, 'POST', {
      baseVersion: framed.baseVersion,
      actions: [{ type: 'stageFrame.set', frame: null }],
    });
    expect((await rest<StudioDocument>(path)).project).toEqual(restored.project);
    await expect(page.locator('[data-stage-frame]')).toHaveCount(0);

    const styledText = {
      id: randomUUID(),
      name: 'Checkout label',
      content: { kind: 'text', text: 'Checkout', style: { color: '#004477', fontSizePx: 22 } },
    };
    const stageButton = {
      id: randomUUID(),
      name: 'Continue to checkpoint',
      content: { kind: 'button', text: 'Continue', action: { kind: 'goto', markerId: marker.id } },
    };
    await mcp(edits, 'POST', {
      baseVersion: unframed.baseVersion,
      actions: [styledText, stageButton].map((member) => ({ type: 'cast.upsert', member })),
    });
    const styled = await rest<StudioDocument>(path);
    expect(styled.project?.cast).toEqual(expect.arrayContaining([styledText, stageButton]));

    const step = {
      id: randomUUID(),
      title: 'The checkout line',
      instruction: 'Compare the same station with the saved variant.',
      nodeIds: [work.id],
      edgeIds: [],
      score: { markerId: marker.id, mode: 'reset', scenarioId },
      pauseForExperiment: true,
    };
    const explained = await rest<AuthoringResult>(edits, 'POST', {
      baseVersion: styled.baseVersion,
      actions: [{ type: 'explainStep.upsert', step }],
    });
    expect((await mcp<StudioDocument>(path)).project?.explainSteps).toContainEqual(step);
    const scenario = await mcp<Run>(
      `${path}/runs`,
      'POST',
      {
        baseVersion: explained.baseVersion,
        scenarioId,
        start: { markerId: marker.id },
      },
      201,
    );
    expect(scenario.scenarioId).toBe(scenarioId);
    expect((await rest<Run>(`${path}/runs/${scenario.id}`)).scenarioId).toBe(scenarioId);
    await rest(`${path}/runs/${scenario.id}/controls`, 'POST', { kind: 'stop' });

    await page
      .getByRole('group', { name: 'Studio mode', exact: true })
      .getByRole('button', { name: 'Explain', exact: true })
      .click();
    await page.getByRole('button', { name: 'Preview saved step', exact: true }).click();
    await expect(
      page
        .getByRole('region', { name: 'Diagram player', exact: true })
        .getByText('Experiment paused', { exact: true }),
    ).toBeVisible();
    expect(await mcp('/presentation')).toMatchObject({
      open: true,
      source: 'explain',
      explainStepId: step.id,
    });
    expect(await rest('/presentation/forward', 'POST', {})).toMatchObject({
      source: 'explain',
      explainStepId: step.id,
      status: 'paused',
    });
  } finally {
    await request.dispose();
  }
});

test('shares atomic group sprite properties through the Studio REST and MCP bridge', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const graph = createStudioPhysicsExample('bounce');
  const project = getStudioProject(graph)!;
  const [caption] = project.sprites;
  const ball = project.sprites.find(({ name }) => name === 'Ball')!;
  const floor = project.sprites.find(({ name }) => name === 'Floor')!;
  const bindingId = randomUUID();
  project.propertyBindings = [
    {
      id: bindingId,
      spriteId: floor.id,
      source: { kind: 'body', bodyId: ball.bodyId!, metric: 'speedMps' },
      min: 0,
      max: 1,
      target: { kind: 'opacity', from: 0.3, to: 1 },
    },
  ];
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'stage-group-properties.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, exact: true })).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const commands = `${studio}/commands`;
    const validate = `${commands}/validate`;
    const initial = await rest<StudioDocument>(studio);
    expect(initial.capabilities.authoringActions).toContain('sprite.group.update');
    const update = {
      type: 'sprite.group.update',
      spriteIds: [ball.id, caption.id],
      changes: { opacity: 0.35, locked: true },
    };
    const invalid = {
      baseVersion: initial.baseVersion,
      actions: [
        { type: 'sprite.update', spriteId: caption.id, changes: { name: 'Uncommitted' } },
        { ...update, spriteIds: [ball.id, floor.id] },
      ],
    };
    const rejection = await rest(validate, 'POST', invalid, 422);
    expect(rejection).toMatchObject({
      code: 'STUDIO_INVALID_ACTION',
      issues: [
        {
          path: 'actions.1',
          message: expect.stringContaining('“Floor” has a saved opacity binding'),
        },
      ],
    });
    expect(await mcp(commands, 'POST', invalid, 422)).toEqual(rejection);
    expect(await rest(studio)).toEqual(initial);

    const batch = { baseVersion: initial.baseVersion, actions: [update] };
    const preflight = await rest(validate, 'POST', batch);
    expect(await mcp(validate, 'POST', batch)).toEqual(preflight);
    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const saved = await mcp<AuthoringResult>(commands, 'POST', batch, 200, operationId);
    expect(await rest(commands, 'POST', batch, 200, operationId)).toEqual(saved);
    expect(saved).toEqual({
      diagramId: graph.diagram.id,
      baseVersion: initial.baseVersion + 1,
      results: [{ type: update.type, id: graph.diagram.id }],
    });
    expect((await rest<StudioDocument>(studio)).project).toEqual({
      ...initial.project,
      sprites: initial.project!.sprites.map((sprite) =>
        update.spriteIds.includes(sprite.id) ? { ...sprite, ...update.changes } : sprite,
      ),
    });
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect
      .poll(async () => (await rest<StudioDocument>(studio)).project)
      .toEqual(initial.project);
    const restored = await rest<StudioDocument>(studio);
    await bridgeAccess(page, request, 'read');
    await mcp(commands, 'POST', { ...batch, baseVersion: restored.baseVersion }, 403);
    expect(await rest(studio)).toEqual(restored);
  } finally {
    await request.dispose();
  }
});

test('shares the stopped Stage sprite arrangement with REST and MCP', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const graph = blankGraph('Stage arrangement parity');
  const project = emptyStudioProject();
  project.stageFrame = { widthPx: 640, heightPx: 320, background: '#ffffff' };
  const sceneId = randomUUID();
  const position = { sceneId, frame: 10 };
  project.scenes.push({ id: sceneId, name: 'Arrangement', frameCount: 30 });
  const shapes = [
    { name: 'Left sprite', xPx: 50, yPx: 45, widthPx: 60, heightPx: 40 },
    { name: 'Middle sprite', xPx: 210, yPx: 125, widthPx: 80, heightPx: 60 },
    { name: 'Right sprite', xPx: 420, yPx: 225, widthPx: 120, heightPx: 40 },
    { name: 'Locked sprite', xPx: 550, yPx: 45, widthPx: 60, heightPx: 40 },
  ];
  shapes.forEach(({ name, ...geometry }) => {
    const id = randomUUID();
    const castId = randomUUID();
    const channelId = randomUUID();
    project.cast.push({ id: castId, name, content: { kind: 'shape', shape: 'rectangle' } });
    project.channels.push({ id: channelId, sceneId, name });
    project.sprites.push({
      id,
      castId,
      name,
      opacity: 1,
      ...(name === 'Locked sprite' ? { locked: true } : {}),
      transform: { ...geometry, rotationRad: 0 },
    });
    project.spans.push({
      id: randomUUID(),
      spriteId: id,
      channelId,
      firstFrame: 5,
      endFrame: 26,
    });
  });
  const [left, middle, right, locked] = project.sprites;
  const leftSpan = project.spans.find(({ spriteId }) => spriteId === left.id)!;
  project.tracks = [
    {
      id: randomUUID(),
      spanId: leftSpan.id,
      property: 'rotation',
      keyframes: [{ id: randomUUID(), frame: 0, value: Math.PI / 2 }],
    },
    {
      id: randomUUID(),
      spanId: leftSpan.id,
      property: 'scale',
      keyframes: [{ id: randomUUID(), frame: 0, value: 1.5 }],
    },
  ];
  const initialGraph = withStudioProject(graph, project);
  const envelope: StudioEnvelope = {
    format: 'visual-nerve-studio',
    formatVersion: 1,
    graph: initialGraph,
  };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'stage-arrangement-parity.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, exact: true })).toBeVisible();
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  await ruler.press('PageUp');
  await expect(ruler).toHaveAttribute('aria-valuenow', '10');
  const stage = page.locator('.studio-stage');
  const select = (name: string) =>
    stage.getByRole('button', { name: `Select sprite ${name}`, exact: true });

  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const commands = `${studio}/commands`;
    const validate = `${commands}/validate`;
    const initial = await rest<StudioDocument>(studio);
    expect(initial.capabilities.authoringActions).toContain('sprite.arrange');
    const align = {
      type: 'sprite.arrange',
      operation: 'align-middle',
      spriteIds: [left.id, middle.id, right.id],
      position,
    };
    const lockedAttempt = {
      baseVersion: initial.baseVersion,
      actions: [
        { type: 'sprite.update', spriteId: left.id, changes: { name: 'Uncommitted' } },
        { ...align, spriteIds: [left.id, middle.id, locked.id] },
      ],
    };
    const rejection = await rest(validate, 'POST', lockedAttempt, 422);
    expect(JSON.stringify(rejection)).toContain('Locked sprite');
    expect(await mcp(commands, 'POST', lockedAttempt, 422)).toEqual(rejection);
    expect(await rest(studio)).toEqual(initial);

    await select(left.name).press('Enter');
    await select(middle.name).press('Shift+Enter');
    await select(right.name).press('Shift+Enter');
    await page.getByRole('button', { name: 'Window', exact: true }).click();
    await page.getByText('Align', { exact: true }).click();
    await page.getByRole('button', { name: 'Align vertical centers', exact: true }).click();
    await expect
      .poll(async () => (await rest<StudioDocument>(studio)).project?.sprites[0].transform.yPx)
      .toBe(122.5);
    const arrangedInStage = (await rest<StudioDocument>(studio)).project;
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect
      .poll(async () => (await rest<StudioDocument>(studio)).project)
      .toEqual(initial.project);

    const restored = await rest<StudioDocument>(studio);
    const batch = { baseVersion: restored.baseVersion, actions: [align] };
    const checked = await rest(validate, 'POST', batch);
    expect(await mcp(validate, 'POST', batch)).toEqual(checked);
    const { operationId } = await rest<{ operationId: string }>('/operations', 'POST', {}, 201);
    const saved = await rest<AuthoringResult>(commands, 'POST', batch, 200, operationId);
    expect(await mcp(commands, 'POST', batch, 200, operationId)).toEqual(saved);
    expect(saved.results).toEqual([{ type: align.type, id: graph.diagram.id }]);
    expect((await rest<StudioDocument>(studio)).project).toEqual(arrangedInStage);

    const distributed = await mcp<AuthoringResult>(commands, 'POST', {
      baseVersion: saved.baseVersion,
      actions: [{ ...align, operation: 'distribute-centers' }],
    });
    expect(distributed.baseVersion).toBe(saved.baseVersion + 1);
    const arranged = await rest<StudioDocument>(studio);
    expect(arranged.project?.sprites[1].transform.xPx).toBe(240);
    expect(arranged.project?.tracks).toEqual(project.tracks);
    expect(arranged.project?.spans).toEqual(project.spans);
    await expect(select(middle.name).locator('..')).toHaveCSS('left', '240px');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect
      .poll(async () => (await rest<StudioDocument>(studio)).project)
      .toEqual(arrangedInStage);
    expect(await mcp(validate, 'POST', batch, 409)).toMatchObject({
      code: 'VERSION_CONFLICT',
    });
    const afterUndo = await rest<StudioDocument>(studio);
    await bridgeAccess(page, request, 'read');
    const blocked = {
      baseVersion: afterUndo.baseVersion,
      actions: [{ ...align, operation: 'distribute-centers' }],
    };
    await mcp(commands, 'POST', blocked, 403);
    await rest(validate, 'POST', blocked, 403);
    expect((await rest<StudioDocument>(studio)).project).toEqual(arrangedInStage);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP keep movie, scene and frame zero bindings separate in saved trials', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await bridgeAccess(page, request, 'write', bridge);
    const created = await rest<Diagram>(
      '/diagrams',
      'POST',
      { name: 'Opening order', template: 'studio-blank' },
      201,
    );
    const path = `/diagrams/${created.id}/studio`;
    const initial = await mcp<StudioDocument>(path);
    expect(initial.capabilities.studioLifecycle).toBe(true);
    expect(initial.capabilities.studioSharedScripts).toBe(true);
    expect(initial.capabilities.studioScriptInheritance).toBe(true);
    expect(initial.capabilities.studioGlobals).toBe(true);
    const math = {
      id: randomUUID(),
      name: 'Math',
      version: 4,
      source: 'module\nfunction increment(n as number) as number\nreturn n + 1\nend function',
    };
    const counter = {
      id: randomUUID(),
      name: 'Counter',
      version: 4,
      source: `parent
use "${math.id}" as MathLib
property total as number = 0
function bump() as number
  set total to MathLib.increment(total)
  return total
end function`,
    };
    const tracking = {
      id: randomUUID(),
      name: 'Tracked counter',
      version: 4,
      source: `parent extends "${counter.id}"
global hits as number = 0
function bump() as number
  set hits to hits + 1
  return ancestor.bump()
end function`,
    };
    const sceneId = initial.project!.scenes[0].id;
    const cases = [
      { scope: 'movie', kind: 'movieStarted', target: { movie: true } },
      { scope: 'scene', kind: 'sceneEntered', target: { sceneId } },
      { scope: 'frame', kind: 'framePrepared', target: { sceneId, frame: 0 } },
    ].map(({ scope, kind, target }, index) => ({
      scope,
      kind,
      target,
      index,
      definition: {
        id: randomUUID(),
        name: kind,
        version: 4,
        source: `instance left = new "${tracking.id}"(total = ${index})
instance right = new "${tracking.id}"
property n as number = 0
on ${kind}
  set n to left.bump() + right.bump() + event.arrivalOrdinal
end`,
      },
      bindingId: randomUUID(),
    }));
    const batch = {
      baseVersion: initial.baseVersion,
      actions: [
        { type: 'behavior.definition.upsert', scope: 'module', definition: math },
        { type: 'behavior.definition.upsert', scope: 'parent', definition: counter },
        { type: 'behavior.definition.upsert', scope: 'parent', definition: tracking },
        ...cases.flatMap(({ scope, definition, target, bindingId }) => [
          { type: 'behavior.definition.upsert', scope, definition },
          {
            type: 'behavior.binding.upsert',
            target,
            binding: { id: bindingId, definitionId: definition.id, enabled: false, parameters: {} },
          },
        ]),
      ],
    };
    await rest(path + '/commands/validate', 'POST', batch);
    await mcp(path + '/commands', 'POST', batch);
    const saved = await rest<StudioDocument>(path);
    expect(saved.project).toMatchObject({
      movieBehaviors: [{ id: cases[0].bindingId }],
      sceneBehaviors: [{ id: cases[1].bindingId, sceneId }],
      frameBehaviors: [{ id: cases[2].bindingId, sceneId, frame: 0 }],
    });
    for (const { scope, kind, definition, index } of cases) {
      const input = {
        source: {
          kind: 'saved',
          definitionId: definition.id,
          scope,
          baseVersion: saved.baseVersion,
        },
        event: { kind, frame: 0, sceneId, arrivalOrdinal: 1, tick: 0 },
      };
      const trial = await mcp(path + '/behavior-trials', 'POST', input);
      expect(trial).toMatchObject({
        result: {
          ok: true,
          initialGlobals: { hits: 0 },
          globals: { hits: 2 },
          initialProperties: { 'left.total': index, 'right.total': 0 },
          properties: { n: 3 + index, 'left.total': index + 1, 'right.total': 1 },
        },
      });
      expect(await rest(path + '/behavior-trials', 'POST', input)).toEqual(trial);
    }
    expect(await mcp(path)).toEqual(saved);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP apply GIF palette choices per frame and roll back failed imports', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { sceneId } = fixture;
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
    ignoreHTTPSErrors: bridge.protocol === 'https:',
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const path = `/diagrams/${fixture.envelope.graph.diagram.id}/studio`;
    const commands = path + '/commands';
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioGifPalettes).toBe(true);

    // Two 10×6 frames. A red block on the left becomes green on the right.
    // White margins shared by both frames leave an 8×4 crop. Blue is unused.
    const data =
      'R0lGODlhCgAGAIEAAP///wAA/wD/AP8AACH/C05FVFNDQVBFMi4wAwEBAAAh+QQADAAAACwAAAAACgAGAAACDISPMMvIfd5yMllTAAAh+QQAFwAAACwAAAAACgAGAAACCoSPKLvJrZ6TKRUAOw==';
    const type = 'cast.gif.import';
    const add = (name: string, imageOptions: object) => ({
      type,
      castId: randomUUID(),
      name,
      data,
      imageOptions,
    });
    const paletteId = randomUUID();
    const palette = (useAsMovie: boolean) =>
      add('Source', { mode: 'import', paletteId, name: 'Lights', useAsMovie });
    const index = add('Source slots', { mode: 'index' });
    const nearest = add('Nearest colors', { mode: 'nearest' });
    const convert = add('Cropped', { mode: 'convert', depth: 2, trimWhite: true, dither: true });

    // Creating a Cast palette alone cannot satisfy a later movie palette lookup.
    const invalid = { baseVersion: initial.baseVersion, actions: [palette(false), index] };
    const failure = await rest(commands + '/validate', 'POST', invalid, 422);
    expect(failure).toMatchObject({ issues: [{ path: 'actions.1.imageOptions' }] });
    expect(await mcp(commands, 'POST', invalid, 422)).toEqual(failure);
    expect(await rest(path)).toEqual(initial);

    const imported = palette(true);
    const result = await mcp<AuthoringResult>(commands, 'POST', {
      baseVersion: initial.baseVersion,
      actions: [imported],
    });
    expect(result.results).toEqual([{ type, id: imported.castId }]);
    const source = await rest<StudioDocument>(path);
    expect(source.project!.paletteCastId).toBe(paletteId);
    expect(source.project!.cast.find(({ id }) => id === paletteId)?.content).toEqual({
      kind: 'palette',
      colors: ['#ffffff', '#0000ff', '#00ff00', '#ff0000'],
    });

    // Switch slots 1 and 3, then use a darker red to distinguish conversion from mapping.
    const colors = ['#ffffff', '#e20000', '#00ff00', '#0000ff'];
    const images = [index, nearest, convert];
    const actions = [
      {
        type: 'cast.upsert',
        member: { id: paletteId, name: 'Lights', content: { kind: 'palette', colors } },
      },
      ...images,
      ...images.map(({ castId }, i) => ({
        type: 'sprite.placeAtPlayhead',
        spriteId: randomUUID(),
        castId,
        position: { xPx: 120 + 60 * i, yPx: 100, widthPx: 50, heightPx: 30 },
        sceneId,
        frame: 0,
        spanId: randomUUID(),
      })),
    ];
    const batch = { baseVersion: source.baseVersion, actions };
    await mcp(commands + '/validate', 'POST', batch);
    expect(await rest(path)).toEqual(source);
    await rest(commands, 'POST', batch);
    const saved = await mcp<StudioDocument>(path);
    const { cast, assets } = saved.project!;
    for (const { castId } of [imported, ...images]) {
      const content = cast.find(({ id }) => id === castId)!.content;
      if (content.kind !== 'animatedGif') throw new Error('Expected GIF member');
      const redSlot = castId === index.castId || castId === imported.castId ? 3 : 1;
      expect(content.loopCount).toBe(1);
      expect(content.frames).toMatchObject([
        { delayMs: 120, paletteIndices: [0, redSlot] },
        { delayMs: 230, paletteIndices: [0, 2] },
      ]);
      for (const frame of content.frames)
        expect(assets.find(({ id }) => id === frame.assetId)).toMatchObject(
          castId === convert.castId ? { widthPx: 8, heightPx: 4 } : { widthPx: 10, heightPx: 6 },
        );
    }
    const pixels = (version: number) =>
      sampleSavedFrame(page, request, path, sceneId, version, [
        [145, 115],
        [205, 115],
        [265, 115],
      ]);
    const dark = [226, 0, 0, 255];
    const red = [255, 0, 0, 255];
    expect(await pixels(saved.baseVersion)).toEqual([[0, 0, 255, 255], dark, dark]);
    const muted = await mcp<AuthoringResult>(commands, 'POST', {
      baseVersion: saved.baseVersion,
      actions: [{ type: 'scoreEffects.set', disabled: ['palette'] }],
    });
    expect(await pixels(muted.baseVersion)).toEqual([red, red, dark]);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP place runtime GIF sprites from Cast and replay independent clocks', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { definition, sceneId } = fixture;
  const project = emptyStudioProject();
  project.scenes.push({ id: sceneId, name: 'Beacons', frameCount: 90 });
  project.cues = [
    { id: randomUUID(), sceneId, frame: 0, action: { kind: 'wait', signal: 'continue' } },
  ];
  definition.name = 'Harbour lights';
  definition.source = `on startMovie
  local channel as number = 2
  place sprite 1 from member "Light" at 10, 10 size 96, 96
  pause gif sprite 1
  set gifFrame of sprite 1 to 2
  place sprite 1 from member "Light" at 12, 12 size 96, 96
  place sprite channel from member "Light" at 120, 10 size 96, 96
  pause gif sprite channel
  rewind gif sprite channel
  resume gif sprite channel
end
on moviePointer
  if event.phase == "down" then
    set gifFrame of sprite 2 to 1
    remove sprite 2
  end if
end`;
  project.movieBehaviors = [
    { id: randomUUID(), definitionId: definition.id, enabled: true, parameters: {} },
  ];
  graph.diagram.settings.studio = project;
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
    ignoreHTTPSErrors: bridge.protocol === 'https:',
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest'),
      mcp = client(request, 'mcp');
    const path = '/diagrams/' + graph.diagram.id + '/studio';
    const initial = await mcp<StudioDocument>(path);
    expect(initial.capabilities.studioRuntimeGifs).toBe(true);
    const castId = randomUUID();
    const data = (
      await readFile(new URL('../fixtures/studio/three-colors.gif', import.meta.url))
    ).toString('base64');
    await mcp(path + '/commands', 'POST', {
      baseVersion: initial.baseVersion,
      actions: [{ type: 'cast.gif.import', castId, name: 'Light', data }],
    });
    const saved = await rest<StudioDocument>(path);
    expect(saved.capabilities.studioRuntimeGifs).toBe(true);
    expect(saved.project!.sprites).toEqual([]);
    await approveMovieSource(page, definition.id);
    const run = await rest<Run>(
      path + '/runs',
      'POST',
      { baseVersion: saved.baseVersion, durationSeconds: 60 },
      201,
    );
    const route = path + '/runs/' + run.id,
      controls = route + '/controls';
    await mcp(controls, 'POST', { kind: 'play' });
    await expect.poll(async () => (await rest<Run>(route)).state?.score.gifFrames).toHaveLength(2);
    const paused = await rest<Run>(controls, 'POST', { kind: 'pause' });
    const { score, behaviors } = paused.state!;
    expect(score.position.frame).toBe(0);
    expect(behaviors!.runtimeSprites).toMatchObject([
      { channel: 1, castId, x: 12, y: 12 },
      { channel: 2, castId, x: 120, y: 10 },
    ]);
    const [still, animated] = behaviors!.runtimeSprites!;
    expect(still.spriteId).not.toBe(animated.spriteId);
    expect(score.gifFrames).toEqual(
      expect.arrayContaining([
        { spriteId: still.spriteId, frame: 2, status: 'paused' },
        { spriteId: animated.spriteId, frame: expect.any(Number), status: 'playing' },
      ]),
    );
    expect((await mcp<Run>(route)).state!.score.gifFrames).toEqual(score.gifFrames);
    const traceIndex = behaviors!.trace.findIndex(
      (row) => row.outcome === 'handled' && row.event.kind === 'movieStarted',
    );
    expect(traceIndex).toBeGreaterThanOrEqual(0);
    const source = { kind: 'captured', runId: run.id, snapshotId: paused.snapshotId, traceIndex };
    const trials = path + '/behavior-trials';
    const trial = await mcp(trials, 'POST', { source });
    expect(trial).toMatchObject({
      result: {
        ok: true,
        effects: [
          { kind: 'placeSprite', channel: 1, member: 'Light' },
          { kind: 'pauseChannelGif', channel: 1 },
          { kind: 'setChannelGifFrame', channel: 1, frame: 2 },
          { kind: 'placeSprite', channel: 1, x: 12 },
          { kind: 'placeSprite', channel: 2, member: 'Light' },
          { kind: 'pauseChannelGif', channel: 2 },
          { kind: 'rewindChannelGif', channel: 2 },
          { kind: 'resumeChannelGif', channel: 2 },
        ],
      },
    });
    expect(await rest(trials, 'POST', { source })).toEqual(trial);
    const replay = await mcp<Run>(controls, 'POST', { kind: 'replay' });
    expect(replay.lastReplay).toMatchObject({ tick: paused.state!.tick });
    expect(replay.state!.score.gifFrames).toEqual(score.gifFrames);
    expect(replay.state!.behaviors!.runtimeSprites).toEqual(behaviors!.runtimeSprites);
    // Resolve a channel that existed at handler entry but has since been removed.
    await rest(controls, 'POST', { kind: 'play' });
    await mcp(controls, 'POST', {
      kind: 'stage-pointer',
      spriteId: animated.spriteId,
      phase: 'down',
      pointerType: 'mouse',
      button: 'primary',
      x: 168,
      y: 58,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
    });
    await expect
      .poll(async () => (await rest<Run>(route)).state?.behaviors?.runtimeSprites)
      .toEqual([still]);
    const removed = await mcp<Run>(controls, 'POST', { kind: 'pause' });
    expect(removed.state!.score.gifFrames).toEqual([
      { spriteId: still.spriteId, frame: 2, status: 'paused' },
    ]);
    const trace = removed.state!.behaviors!.trace;
    const index = trace.findIndex(
      (row) => row.outcome === 'handled' && row.event.kind === 'moviePointer',
    );
    expect(index).toBeGreaterThanOrEqual(0);
    const runtimeGifSamples = [{ channel: 2, spriteId: animated.spriteId, castId }];
    expect(trace[index]).toMatchObject({ runtimeGifSamples });
    const captured = {
      kind: 'captured',
      runId: run.id,
      snapshotId: removed.snapshotId,
      traceIndex: index,
    };
    const pointerTrial = await rest(trials, 'POST', { source: captured });
    expect(pointerTrial).toMatchObject({
      result: {
        ok: true,
        effects: [
          { kind: 'setChannelGifFrame', channel: 2, frame: 1 },
          { kind: 'removeSprite', channel: 2 },
        ],
      },
    });
    expect(await mcp(trials, 'POST', { source: captured })).toEqual(pointerTrial);
    await rest(trials, 'POST', { source: captured, runtimeGifSamples }, 422);
    const reset = await rest<Run>(controls, 'POST', { kind: 'reset' });
    expect(reset.state?.behaviors?.runtimeSprites).toBeUndefined();
    expect(reset.state?.score.gifFrames ?? []).toEqual([]);
    expect((await mcp<StudioDocument>(path)).project).toEqual(saved.project);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP share one animated GIF between timed and untimed sprites', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { sceneId } = fixture;
  const project = emptyStudioProject();
  project.scenes.push({ id: sceneId, name: 'Dials', frameCount: 300 });
  project.cues = [
    { id: randomUUID(), sceneId, frame: 0, action: { kind: 'wait', signal: 'continue' } },
  ];
  graph.diagram.settings.studio = project;
  delete graph.diagram.settings.behaviors;
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
    ignoreHTTPSErrors: bridge.protocol === 'https:',
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest'),
      mcp = client(request, 'mcp');
    const path = '/diagrams/' + graph.diagram.id + '/studio',
      commands = path + '/commands';
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioAnimatedGifs).toBe(true);
    expect(initial.capabilities.authoringActions).toContain('cast.gif.import');
    const data = (
      await readFile(new URL('../fixtures/studio/three-colors.gif', import.meta.url))
    ).toString('base64');
    const castId = randomUUID(),
      left = randomUUID(),
      right = randomUUID(),
      spanId = randomUUID();
    const add = { type: 'cast.gif.import', castId, name: 'Beacon', data };
    const place = { type: 'sprite.place', spriteId: left, castId, position: { xPx: 10, yPx: 10 } };
    const timed = {
      ...place,
      type: 'sprite.placeAtPlayhead',
      spriteId: right,
      position: { xPx: 140, yPx: 10 },
      sceneId,
      frame: 0,
      spanId,
      gif: { mode: 'lockStep', startFrame: 2, loopCount: 0 },
    };
    for (const actions of [
      [{ ...add, data: data.slice(0, 128) }],
      [add, { ...place, gif: { mode: 'fixed', fixedRate: 0 } }],
      [add, { ...place, gif: { startFrame: 3 } }],
    ]) {
      const batch = { baseVersion: initial.baseVersion, actions };
      const issue = await mcp(commands + '/validate', 'POST', batch, 422);
      expect(await rest(commands, 'POST', batch, 422)).toEqual(issue);
    }
    expect(await mcp(path)).toEqual(initial);
    const batch = { baseVersion: initial.baseVersion, actions: [add, place, timed] };
    await rest(commands + '/validate', 'POST', batch);
    const receipt = await mcp<AuthoringResult>(commands, 'POST', batch);
    expect(receipt.results[0]).toMatchObject({ id: castId });
    const saved = await rest<StudioDocument>(path);
    expect(saved.project!.cast).toMatchObject([
      {
        id: castId,
        content: {
          kind: 'animatedGif',
          frames: [{ delayMs: 500 }, { delayMs: 500 }, { delayMs: 500 }],
        },
      },
    ]);
    expect(saved.project!.assets).toHaveLength(3);
    for (const asset of saved.project!.assets) expect(asset).not.toHaveProperty('data');
    const updated = await rest<AuthoringResult>(commands, 'POST', {
      baseVersion: receipt.baseVersion,
      actions: [
        {
          type: 'sprite.update',
          spriteId: left,
          changes: { gif: { mode: 'fixed', fixedRate: 2, loopCount: 1 } },
        },
      ],
    });
    const run = await mcp<Run>(
      path + '/runs',
      'POST',
      { baseVersion: updated.baseVersion, durationSeconds: 0.65, seed: 1 },
      201,
    );
    const route = path + '/runs/' + run.id;
    await rest(route + '/controls', 'POST', { kind: 'play' });
    await expect.poll(async () => (await mcp<Run>(route)).status).toBe('completed');
    const state = (await rest<Run>(route)).state!;
    expect(state.score.position.frame).toBe(0);
    expect(state.score.gifFrames).toEqual(
      expect.arrayContaining([
        { spriteId: left, frame: 1, status: 'playing' },
        { spriteId: right, frame: 2, status: 'playing' },
      ]),
    );
    await mcp(route + '/controls', 'POST', { kind: 'stop' });
    await mcp(commands, 'POST', {
      baseVersion: updated.baseVersion,
      actions: [{ type: 'sprite.update', spriteId: left, changes: { gif: null } }],
    });
    const after = await rest<StudioDocument>(path);
    expect(after.project!.sprites.find((s) => s.id === left)).not.toHaveProperty('gif');
    expect(after.project!.sprites.find((s) => s.id === right)?.gif).toEqual(timed.gif);
  } finally {
    await request.dispose();
  }
});

test('REST and MCP convert a local panorama and validate editable linked nodes', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const { sceneId } = fixture;
  const project = emptyStudioProject();
  project.scenes.push({ id: sceneId, name: 'Islands', frameCount: 300 });
  project.cues = [
    { id: randomUUID(), sceneId, frame: 0, action: { kind: 'wait', signal: 'continue' } },
  ];
  graph.diagram.settings.studio = project;
  delete graph.diagram.settings.behaviors;
  await openScriptedStage(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
    ignoreHTTPSErrors: bridge.protocol === 'https:',
  });
  try {
    await bridgeAccess(page, request, 'write', bridge);
    const rest = client(request, 'rest'),
      mcp = client(request, 'mcp');
    const path = '/diagrams/' + graph.diagram.id + '/studio',
      commands = path + '/commands';
    const initial = await rest<StudioDocument>(path);
    expect(initial.capabilities.studioPanoramas).toBe(true);
    expect(initial.capabilities.authoringActions).toContain('cast.panorama.import');
    const data = (
      await readFile(new URL('../fixtures/studio/archipelago.mov', import.meta.url))
    ).toString('base64');
    const castId = randomUUID(),
      spriteId = randomUUID();
    const add = { type: 'cast.panorama.import', castId, name: 'Archipelago', data };
    const place = { type: 'sprite.place', spriteId, castId, position: { xPx: 0, yPx: 0 } };
    const invalid = {
      baseVersion: initial.baseVersion,
      actions: [{ ...add, data: data.slice(0, 128) }, place],
    };
    const error = await mcp(commands + '/validate', 'POST', invalid, 422);
    expect(await rest(commands, 'POST', invalid, 422)).toEqual(error);
    expect(await rest(path)).toEqual(initial);
    const batch = { baseVersion: initial.baseVersion, actions: [add, place] };
    await rest(commands + '/validate', 'POST', batch);
    const receipt = await mcp<AuthoringResult>(commands, 'POST', batch);
    expect(receipt.results[0].id).toBe(castId);
    const saved = await rest<StudioDocument>(path);
    expect(saved).toEqual(await mcp(path));
    const { cast, sprites, assets } = saved.project!;
    expect(assets).toHaveLength(2);
    for (const asset of assets) expect(asset).not.toHaveProperty('data');
    expect(sprites[0]).toMatchObject({
      castId,
      id: spriteId,
      transform: { widthPx: 640, heightPx: 360 },
    });
    const content = cast[0].content;
    expect(content).toMatchObject({
      kind: 'panorama',
      startNodeId: 1,
      nodes: [
        { id: 1, hotspots: [{ targetNodeId: 2 }] },
        { id: 2, hotspots: [{ targetNodeId: 1 }] },
      ],
    });
    if (content.kind !== 'panorama') throw new Error('Panorama missing');
    const update = (startNodeId: number) => ({
      baseVersion: receipt.baseVersion,
      actions: [
        {
          type: 'cast.upsert',
          member: { id: castId, name: 'Islands', content: { ...content, startNodeId } },
        },
      ],
    });
    await mcp(commands, 'POST', update(3), 422);
    await rest(commands, 'POST', update(2));
    const after = await mcp<StudioDocument>(path);
    expect(after.project!.cast[0].content).toMatchObject({ startNodeId: 2 });
    expect(after.capabilities.studioPanoramaScripts).toBe(true);
    const run = await mcp<Run>(
      path + '/runs',
      'POST',
      { baseVersion: after.baseVersion, durationSeconds: 45, seed: 1 },
      201,
    );
    const route = path + '/runs/' + run.id,
      controls = route + '/controls';
    const camera = async () => (await rest<Run>(route)).state?.behaviors?.panoramas?.[0];
    const view = {
      kind: 'stage-panorama',
      spriteId,
      nodeId: 2,
      action: 'view',
      pan: 6.25,
      tilt: -4,
      fieldOfView: 55,
    };
    const click = { kind: 'stage-panorama', spriteId, nodeId: 2, action: 'click', hotspotId: 2 };
    await rest(controls, 'POST', { kind: 'play' });
    await expect.poll(camera).toMatchObject({ spriteId, nodeId: 2, pan: 0 });
    await rest(controls, 'POST', { ...view, tilt: 91 }, 422);
    await mcp(controls, 'POST', { ...view, nodeId: 99 }, 422);
    await rest(controls, 'POST', { ...click, hotspotId: 0 }, 422);
    await mcp(controls, 'POST', view);
    await expect.poll(camera).toMatchObject({ pan: 6.25, tilt: -4, fieldOfView: 55 });
    await rest(controls, 'POST', { ...click, action: 'hover' });
    await expect.poll(camera).toMatchObject({ hotspotId: 2 });
    await mcp(controls, 'POST', click);
    await expect.poll(camera).toMatchObject({ nodeId: 1, pan: 0, hotspotId: 0 });
    const paused = await rest<Run>(controls, 'POST', { kind: 'pause' });
    const verified = await mcp<Run>(controls, 'POST', { kind: 'replay' });
    expect(verified.lastReplay).toMatchObject({ tick: paused.state?.tick, inputCount: 3 });
    expect(verified.state).toEqual(paused.state);
    await rest(controls, 'POST', { kind: 'stop' });
  } finally {
    await request.dispose();
  }
});
