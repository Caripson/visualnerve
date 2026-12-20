import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { blankGraph, newEdge, newNode } from '../../src/model/types';
import { createSimulationGraph } from '../../src/simulation/document';
import { createBasicModel } from '../../src/simulation/examples';
import type { SimulationModel } from '../../src/simulation/types';
import {
  emptyStudioProject,
  getStudioProject,
  type StudioEnvelope,
  type StudioExplainStep,
  type StudioExploreControl,
} from '../../src/studio/document';
import { createStudioExploreExample } from '../../src/studio/explore-examples';
import { createStudioPhysicsExample } from '../../src/studio/physics-examples';
import type { StudioPlayerContent } from '../../src/studio/player/document';
import type { StudioPropertyBinding } from '../../src/studio/property-binding-definition';
import { openWorkspace, whiteboard } from './fixtures';
import { toneWav } from './media-clip-fixtures';
import {
  auditAudienceTraffic,
  button,
  openExport,
  openStudio,
  preview,
  review,
  reviewedDigest,
  reviewedMediaDigest,
  windowMenu,
  type AuditedWindow,
} from './player-preview-fixtures';

async function allowEditorSource(page: Page) {
  const panel = page.getByRole('region', { name: 'Inspector panel', exact: true });
  if (!(await panel.isVisible())) {
    await windowMenu(page).click();
    await page.getByRole('button', { name: 'Open Inspector', exact: true }).click();
  }
  await page.getByRole('combobox', { name: 'Stage sprite' }).selectOption({ label: 'Ball' });
  const sources = panel.getByRole('region', { name: 'Sprite Behaviors for Ball', exact: true });
  await sources
    .getByRole('combobox', { name: 'Saved Behavior', exact: true })
    .selectOption({ label: 'Floor contact' });
  await button(sources, 'Review saved source').click();
  await button(sources, 'Allow saved source').click();
  await expect(button(sources, 'Revoke execution trust')).toBeVisible();
}

test('searches and pages the exact Chart content of a large reviewed Player package', async ({
  page,
}) => {
  const graph = blankGraph('Large Chart package');
  const diagramId = graph.diagram.id;
  const project = emptyStudioProject();
  graph.diagram.settings.studio = project;
  const nodes = Array.from({ length: 500 }, (_, index) =>
    newNode(diagramId, {
      title: `Station ${index + 1}`,
      x: (index % 25) * 240,
      y: Math.floor(index / 25) * 120,
    }),
  );
  const edges = Array.from({ length: 748 }, (_, index) =>
    newEdge(diagramId, nodes[index % 500].id, nodes[(index + (index < 500 ? 1 : 2)) % 500].id, {
      label: `Route ${index + 1}`,
    }),
  );
  const sharedRoute = [0, 1].map(() =>
    newEdge(diagramId, nodes[0].id, nodes[1].id, {
      label: 'Shared route',
      description: 'Same label and endpoints',
    }),
  );
  nodes.at(-1)!.description = 'Reference for the receiving team';
  edges.push(...sharedRoute);
  graph.nodes = [...nodes, newNode(diagramId, { title: 'Private planning note' })];
  graph.edges = edges;
  const step = {
    id: crypto.randomUUID(),
    title: 'Review the published network',
    instruction: '',
    nodeIds: [],
    edgeIds: edges.map(({ id }) => id),
    pauseForExperiment: false,
  } satisfies StudioExplainStep;
  project.explainSteps = [step];

  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'large-chart-review.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  const dialog = await openExport(page);
  await dialog.getByRole('checkbox', { name: step.title, exact: true }).check();
  const included = await review(dialog);
  await page.setViewportSize({ width: 390, height: 844 });
  const summary = included.getByText('Included Chart content', { exact: true });
  const inventory = summary.locator('..');
  const nodeList = inventory.getByRole('list', { name: 'Included Chart nodes' });
  const nodeRows = nodeList.getByRole('listitem');
  const edgeRows = inventory
    .getByRole('list', { name: 'Included Chart connections' })
    .getByRole('listitem');
  await expect(nodeRows).toHaveCount(0);
  await summary.press('Enter');
  await expect(nodeRows).toHaveCount(100);
  await expect(edgeRows).toHaveCount(100);
  const nodePage = inventory.getByRole('combobox', { name: 'Chart node page' });
  const edgePage = inventory.getByRole('combobox', { name: 'Chart connection page' });
  await nodePage.focus();
  await page.keyboard.press('Tab');
  await expect(nodeList).toBeFocused();
  await expect(nodeList).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => nodeList.evaluate((list) => list.scrollTop)).toBeGreaterThan(0);

  await nodePage.selectOption({ label: '401–500 of 500' });
  await edgePage.selectOption({ label: '701–750 of 750' });
  await expect(nodeList).toHaveJSProperty('scrollTop', 0);
  await expect(nodeRows).toHaveCount(100);
  await expect(edgeRows).toHaveCount(50);

  const nodeSearch = inventory.getByRole('searchbox', { name: 'Search included Chart nodes' });
  const edgeSearch = inventory.getByRole('searchbox', {
    name: 'Search included Chart connections',
  });
  await nodeSearch.fill('receiving TEAM');
  await expect(nodeRows).toHaveCount(1);
  await expect(nodeRows.locator('code')).toHaveText(nodes.at(-1)!.id);
  await expect(nodeSearch).toBeFocused();
  await nodeSearch.fill('Private planning note');
  await expect(inventory.getByText('No matching Chart nodes.')).toBeVisible();
  await nodeSearch.clear();
  await expect(nodePage).toHaveValue('0');
  await expect(edgePage).toHaveValue('7');

  await edgeSearch.fill('Shared route');
  await expect(edgeRows).toHaveCount(2);
  expect(new Set(await edgeRows.locator('code').allTextContents())).toEqual(
    new Set(sharedRoute.map(({ id }) => id)),
  );
  await edgeSearch.fill(sharedRoute[1].id);
  await expect(edgeRows.locator('code')).toHaveText(sharedRoute[1].id);
  await edgeSearch.press('Enter');
  await expect(edgeSearch).toBeFocused();

  const downloading = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const archive = unzipSync(await readFile((await (await downloading).path())!));
  const downloaded = JSON.parse(
    new TextDecoder().decode(archive['content.json']),
  ) as StudioPlayerContent;
  expect(new Set(downloaded.graph.nodes.map(({ id }) => id))).toEqual(
    new Set(nodes.map(({ id }) => id)),
  );
  expect(new Set(downloaded.graph.edges.map(({ id }) => id))).toEqual(
    new Set(edges.map(({ id }) => id)),
  );
});

test('discloses a body without a sprite and deduplicated image and audio originals in Player review', async ({
  page,
}) => {
  const graph = createStudioPhysicsExample('bounce');
  graph.diagram.description = '  \n  ';
  const project = getStudioProject(graph)!;
  const floor = project.bodies!.find(({ type }) => type === 'static')!;
  const extra = {
    ...floor,
    id: crypto.randomUUID(),
    pose: { ...floor.pose, xM: 50 },
    collider: { ...floor.collider, id: crypto.randomUUID() },
  };
  project.bodies!.push(extra);
  const sources = [toneWav(), toneWav(20)];
  project.mediaAssets = sources.map(({ buffer }) => ({
    id: crypto.randomUUID(),
    kind: 'audio',
    mime: 'audio/wav',
    durationMs: 1000,
    formatVersion: 1,
    encoding: 'base64',
    byteLength: buffer.length,
    data: buffer.toString('base64'),
    sha256: createHash('sha256').update(buffer).digest('hex'),
  }));
  const members = ['Opening tone', 'Repeated tone', 'Unpublished take'].map((name, index) => ({
    id: crypto.randomUUID(),
    name,
    content: { kind: 'media' as const, assetId: project.mediaAssets![index === 2 ? 1 : 0].id },
  }));
  project.cast.push(...members);
  project.audioClips = members.slice(0, 2).map(({ id: castId, name }, index) => ({
    id: crypto.randomUUID(),
    sceneId: project.scenes[0].id,
    castId,
    name,
    firstFrame: index * 30,
    endFrame: (index + 1) * 30,
    volume: 0.5,
  }));
  await openWorkspace(page);
  const [includedImage, omittedImage] = await Promise.all([
    whiteboard(page, 'reference.png', '#c13453'),
    whiteboard(page, 'omitted.png', '#214e67'),
  ]);
  project.assets = [includedImage, omittedImage].map(({ buffer }) => ({
    id: crypto.randomUUID(),
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    byteLength: buffer.length,
    widthPx: 520,
    heightPx: 320,
    data: buffer.toString('base64'),
    sha256: createHash('sha256').update(buffer).digest('hex'),
  }));
  const privateScene = { id: crypto.randomUUID(), name: 'Private pictures', frameCount: 60 };
  const privateChannel = { id: crypto.randomUUID(), sceneId: privateScene.id, name: 'Images' };
  project.scenes.push(privateScene);
  project.channels.push(privateChannel);
  for (const [index, name] of [
    'Reference artwork',
    'Off-frame copy',
    'Unpublished image',
  ].entries()) {
    const castId = crypto.randomUUID();
    const spriteId = crypto.randomUUID();
    const asset = project.assets[index === 2 ? 1 : 0];
    project.cast.push({ id: castId, name, content: { kind: 'asset', assetId: asset.id } });
    project.sprites.push({
      id: spriteId,
      castId,
      name,
      opacity: 1,
      transform: {
        xPx: index === 1 ? 3000 : 24,
        yPx: 24,
        widthPx: 130,
        heightPx: 80,
        rotationRad: 0,
      },
    });
    if (index === 2)
      project.spans.push({
        id: crypto.randomUUID(),
        spriteId,
        channelId: privateChannel.id,
        firstFrame: 0,
        endFrame: 60,
      });
  }
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'review-bodies-and-audio.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  const dialog = await openExport(page);
  const included = await review(dialog);
  await expect(included.getByText('Model assumptions', { exact: true })).toHaveCount(0);
  await expect(included.getByText('Included Chart content', { exact: true })).toHaveCount(0);
  await expect(included.getByText(/^(Viewer|Internal) controls · /)).toHaveCount(0);
  await included.getByText('Included physics bodies (3)', { exact: true }).click();
  await expect(included.getByText(/planck@1\.4\.2 · 50 ticks per physics step/)).toContainText(
    '80 px/m · Gravity 9.81 m/s² downward',
  );
  const hidden = included
    .getByRole('listitem')
    .filter({ hasText: 'Body without a published sprite' });
  await expect(hidden).toContainText(`static · rectangle · ${extra.id}`);
  await expect(
    included.getByRole('listitem').filter({ has: page.getByText('Ball', { exact: true }) }),
  ).toContainText('dynamic · circle · 1 kg');
  await expect(
    included.getByRole('listitem').filter({ has: page.getByText('Floor', { exact: true }) }),
  ).toContainText('static · rectangle');
  await included.getByText('Included audio and video originals (1)', { exact: true }).click();
  await expect(included.getByText('Opening tone, Repeated tone', { exact: true })).toBeVisible();
  await expect(included.getByRole('listitem').filter({ hasText: 'WAV audio' })).toHaveText(
    'Opening tone, Repeated tone · WAV audio · 1 s',
  );
  await expect(included.getByText('Unpublished take', { exact: true })).toHaveCount(0);
  await included.getByText('Included image originals (1)', { exact: true }).press('Enter');
  const imageLabel = 'Reference artwork, Off-frame copy';
  const originalImage = included.getByRole('img', {
    name: `Included original · ${imageLabel}`,
    exact: true,
  });
  await expect(originalImage).toHaveCount(0);
  await included
    .getByText(`${imageLabel} · image/png · 520 × 320 px`, { exact: true })
    .press('Enter');
  await expect(originalImage).toBeVisible();
  await expect
    .poll(() => originalImage.evaluate((image) => (image as HTMLImageElement).naturalWidth))
    .toBe(520);
  const reviewedImage = await originalImage.getAttribute('src');
  await expect(included.getByText(/Unpublished image/)).toHaveCount(0);

  const download = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const files = unzipSync(await readFile((await (await download).path())!));
  const content = JSON.parse(
    new TextDecoder().decode(files['content.json']),
  ) as StudioPlayerContent;
  const published = getStudioProject(content.graph)!;
  expect(published.bodies).toContainEqual(extra);
  expect(published.sprites.some(({ bodyId }) => bodyId === extra.id)).toBe(false);
  expect(published.mediaAssets?.map(({ id }) => id)).toEqual([project.mediaAssets[0].id]);
  expect(published.assets).toEqual([project.assets[0]]);
  expect(reviewedImage).toBe(`data:image/png;base64,${published.assets[0].data}`);
});

test('discloses a hidden collider that changes the packaged physics outcome', async ({
  context,
  page,
}) => {
  const graph = createStudioPhysicsExample('bounce');
  const project = getStudioProject(graph)!;
  const floor = project.bodies!.find(({ type }) => type === 'static')!;
  floor.collision = { categoryBits: 2, maskBits: 0 };
  const hiddenPlatform = {
    ...floor,
    id: crypto.randomUUID(),
    pose: { xM: 3, yM: -1.85, rotationRad: 0 },
    collider: {
      id: crypto.randomUUID(),
      kind: 'rectangle' as const,
      widthM: 2.4,
      heightM: 0.12,
    },
    collision: { categoryBits: 2, maskBits: 1 },
    restitution: 0.37,
    friction: 0.42,
  };
  const noPlatform = {
    id: crypto.randomUUID(),
    name: 'Without hidden platform',
    initialBodyIds: project.bodies!.map(({ id }) => id),
  };
  project.bodies!.push(hiddenPlatform);
  project.physicsScenarios = [noPlatform];
  project.physics!.impactThresholdNs = 0.5;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await auditAudienceTraffic(context, page);
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'hidden-platform.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  const dialog = await openExport(page);
  await dialog.getByLabel('Duration (seconds)', { exact: true }).fill('1');
  await dialog.getByRole('checkbox', { name: noPlatform.name, exact: true }).check();
  const included = await review(dialog);
  await included.getByText('Included physics bodies (3)', { exact: true }).press('Enter');
  await expect(included.getByText('Impact threshold · 0.5 N·s', { exact: true })).toBeVisible();
  const hidden = included
    .getByRole('listitem')
    .filter({ hasText: 'Body without a published sprite' });
  await expect(hidden).toContainText(hiddenPlatform.id);
  await hidden.getByText('Body settings', { exact: true }).press('Enter');
  for (const value of [
    'X 3 m · Y -1.85 m · Rotation 0 rad',
    '2.4 × 0.12 m',
    '0.37',
    '0.42',
    'Category bits 2 · Mask bits 1',
    'Off',
  ]) {
    await expect(hidden.getByText(value, { exact: true })).toBeVisible();
  }
  await expect(hidden.getByText('Initial velocity', { exact: true })).toHaveCount(0);
  const { player, tab } = await preview(context, dialog, graph.diagram.name);
  const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
  await sources.getByText('Floor contact · v4', { exact: true }).click();
  await button(sources, 'Allow Floor contact').click();
  const results = player.getByRole('region', { name: 'Physics values', exact: true });
  const status = player.getByLabel('Playback status', { exact: true });
  await button(player, 'Play').click();
  await expect(status).toHaveText('Completed');
  await expect(results.getByText(/^Hits [1-9]\d*$/)).toBeVisible();
  await button(player, 'Stop run').click();
  await player
    .getByRole('combobox', { name: 'Physics scenario', exact: true })
    .selectOption(noPlatform.id);
  await button(player, 'Play').click();
  await expect(status).toHaveText('Completed');
  await expect(results.getByText('Hits 0', { exact: true })).toBeVisible();
  await tab.close();

  const previewArchive = await reviewedDigest(page);
  const download = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const archive = await readFile((await (await download).path())!);
  expect(createHash('sha256').update(archive).digest('hex')).toBe(previewArchive.hash);
  const data = unzipSync(archive);
  const content = JSON.parse(new TextDecoder().decode(data['content.json'])) as StudioPlayerContent;
  const published = getStudioProject(content.graph)!;
  expect(published.bodies).toContainEqual(hiddenPlatform);
  expect(published.physics?.impactThresholdNs).toBe(0.5);
  expect(published.sprites.some(({ bodyId }) => bodyId === hiddenPlatform.id)).toBe(false);
});

test('discloses published property bindings and their static fallback before sharing', async ({
  context,
  page,
}) => {
  const { writes } = await auditAudienceTraffic(context, page);
  const envelope = JSON.parse(
    await readFile(new URL('../fixtures/studio/queue-score.json', import.meta.url), 'utf8'),
  ) as StudioEnvelope;
  const { graph } = envelope;
  const project = getStudioProject(graph)!;
  const [scene] = project.scenes;
  const work = graph.simulation!.nodes.find(({ type }) => type === 'work')!;
  const physics = getStudioProject(createStudioPhysicsExample('bounce'))!;
  const floor = physics.bodies!.find(({ type }) => type === 'static')!;
  const body = { ...floor, id: crypto.randomUUID(), pose: { ...floor.pose, xM: 5 } };
  project.physics = physics.physics;
  project.bodies = [body];
  project.stageFrame = { widthPx: 320, heightPx: 180, background: '#ffffff' };

  const castId = crypto.randomUUID();
  const gauge = {
    id: crypto.randomUUID(),
    castId,
    name: 'Published queue gauge',
    opacity: 1,
    color: '#224466',
    transform: { xPx: 16, yPx: 105, widthPx: 48, heightPx: 32, rotationRad: 0 },
  };
  const privateGauge = { ...gauge, id: crypto.randomUUID(), name: 'Private queue gauge' };
  const privateScene = { ...scene, id: crypto.randomUUID(), name: 'Private binding scene' };
  const privateChannel = {
    id: crypto.randomUUID(),
    sceneId: privateScene.id,
    name: 'Private gauge',
  };
  project.cast.push({
    id: castId,
    name: 'Gauge artwork',
    content: { kind: 'shape', shape: 'rectangle' },
  });
  project.sprites.push(gauge, privateGauge);
  project.scenes.push(privateScene);
  project.channels.push(privateChannel);
  project.spans.push({
    id: crypto.randomUUID(),
    channelId: privateChannel.id,
    spriteId: privateGauge.id,
    firstFrame: 0,
    endFrame: 60,
  });
  const position: StudioPropertyBinding = {
    id: crypto.randomUUID(),
    spriteId: gauge.id,
    source: { kind: 'body', bodyId: body.id, metric: 'xM' },
    min: -10,
    max: 10,
    target: { kind: 'position', from: { xPx: 20, yPx: 105 }, to: { xPx: 100, yPx: 105 } },
  };
  const color: StudioPropertyBinding = {
    id: crypto.randomUUID(),
    spriteId: gauge.id,
    source: { kind: 'work', nodeId: work.id, metric: 'queueLength' },
    min: 0,
    max: 7.25,
    target: { kind: 'color', from: '#118844', to: '#FF9944' },
  };
  project.propertyBindings = [
    position,
    color,
    { ...color, id: crypto.randomUUID(), spriteId: privateGauge.id },
  ];
  const behavior = {
    id: crypto.randomUUID(),
    name: 'Gauge ready',
    version: 4,
    source: 'on spriteActivated\n  signal score "gauge ready"\nend',
  };
  graph.diagram.settings.behaviors = { definitions: [behavior], bindings: [] };
  project.behaviorInstances = [
    {
      id: crypto.randomUUID(),
      spriteId: gauge.id,
      definitionId: behavior.id,
      enabled: true,
      parameters: {},
    },
  ];

  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'review-property-bindings.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, exact: true })).toBeVisible();
  const dialog = await openExport(page);
  const included = await review(dialog);
  const bindings = included.getByText('Included property bindings (2)', { exact: true });
  await bindings.press('Enter');
  const rows = bindings.locator('..').getByRole('listitem');
  const positionRow = rows.filter({ hasText: `${gauge.name} · Position` });
  await expect(positionRow).toContainText(gauge.id);
  await expect(positionRow).toContainText(
    `Body without a published sprite · static rectangle · X (m) · ${body.id}`,
  );
  await expect(positionRow).toContainText('-10 → 10');
  await expect(positionRow).toContainText('X 20 px, Y 105 px → X 100 px, Y 105 px');
  await expect(positionRow).toContainText('Authored fallbackX 16 px, Y 105 px');
  const colorRow = rows.filter({ hasText: `${gauge.name} · Fill or tint` });
  await expect(colorRow).toContainText(`Work · ${work.name} · Queue length · ${work.id}`);
  await expect(colorRow).toContainText('0 → 7.25');
  await expect(colorRow).toContainText('#118844 → #FF9944');
  await expect(colorRow).toContainText('Authored fallback#224466');
  await expect(included.getByText(privateGauge.name, { exact: false })).toHaveCount(0);

  const { tab, player } = await preview(context, dialog, graph.diagram.name);
  const artwork = player.locator(`[data-sprite-id="${gauge.id}"]`);
  await expect(artwork).toHaveCSS('left', '16px');
  await expect(artwork.locator('.studio-stage-shape')).toHaveCSS(
    'background-color',
    'rgb(34, 68, 102)',
  );
  await expect(button(player, 'Play')).toBeDisabled();
  const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
  await sources.getByText('Gauge ready · v4', { exact: true }).click();
  await button(sources, 'Allow Gauge ready').click();
  await button(player, 'Play').click();
  await expect(artwork).toHaveCSS('left', '80px');
  expect(writes).toEqual([]);

  const transferred = await reviewedDigest(page);
  const downloading = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const bytes = await readFile((await (await downloading).path())!);
  expect({
    bytes: bytes.byteLength,
    hash: createHash('sha256').update(bytes).digest('hex'),
  }).toEqual(transferred);
  const archive = unzipSync(bytes);
  const content = JSON.parse(
    new TextDecoder().decode(archive['content.json']),
  ) as StudioPlayerContent;
  const published = getStudioProject(content.graph)!;
  expect(published.propertyBindings).toEqual([position, color]);
  expect(published.bodies).toEqual([body]);
  expect(
    published.sprites.some(
      ({ id, bodyId, nodeId }) =>
        id === privateGauge.id || bodyId === body.id || nodeId === work.id,
    ),
  ).toBe(false);
  expect(published.sprites.find(({ id }) => id === gauge.id)).toEqual(gauge);
  expect(writes).toEqual([]);
  await tab.close();
});

test('reviews packaged sprite, span, frame and model Behavior assignments and values', async ({
  page,
}) => {
  const envelope = JSON.parse(
    await readFile(new URL('../fixtures/studio/queue-score.json', import.meta.url), 'utf8'),
  ) as StudioEnvelope;
  const { graph } = envelope;
  const project = getStudioProject(graph)!;
  const [scene] = project.scenes;
  const [span] = project.spans;
  const [node] = graph.simulation!.nodes.filter(({ type }) => type === 'work');

  const spriteSource = {
    id: crypto.randomUUID(),
    name: 'Audience badge',
    version: 4,
    source: `parameter note as text
parameter strength as number = 80
parameter visible as boolean = true
on spriteActivated
  if visible then
    set opacity of sprite to strength
    signal score note
  end if
end`,
  };
  const frameSource = {
    id: crypto.randomUUID(),
    name: 'Frame annotation',
    version: 4,
    source: 'parameter note as text\non frameEntered\n  signal score note\nend',
  };
  const modelSource = {
    id: crypto.randomUUID(),
    name: 'Queue notification',
    version: 1,
    source: `parameter target as node
parameter note as text
on queueChanged
  if note == "dispatch" then
    send "audited" to node target
  end if
end`,
  };
  const spriteNote = 'Visible order\nSecond line';
  const spriteBinding = {
    id: crypto.randomUUID(),
    definitionId: spriteSource.id,
    spriteId: span.spriteId,
    parameters: { note: spriteNote },
    enabled: true,
  };
  const spanBinding = {
    ...spriteBinding,
    id: crypto.randomUUID(),
    spanId: span.id,
    parameters: { note: 'Included span note', strength: 42, visible: false },
  };
  const frameBinding = {
    id: crypto.randomUUID(),
    definitionId: frameSource.id,
    sceneId: scene.id,
    frame: 3,
    parameters: { note: 'Included frame note' },
    enabled: true,
  };
  const modelBinding = {
    id: crypto.randomUUID(),
    definitionId: modelSource.id,
    nodeId: node.id,
    parameters: { target: node.id, note: 'Saved queue note' },
    enabled: true,
  };
  graph.diagram.settings.behaviors = {
    definitions: [spriteSource, frameSource, modelSource],
    bindings: [modelBinding],
  };
  project.behaviorInstances = [
    spriteBinding,
    spanBinding,
    {
      ...spriteBinding,
      id: crypto.randomUUID(),
      spriteId: project.sprites[1].id,
      enabled: false,
      parameters: { note: 'Excluded disabled sprite note' },
    },
  ];
  const excludedScene = { ...scene, id: crypto.randomUUID(), name: 'Unpublished take' };
  project.scenes.push(excludedScene);
  project.frameBehaviors = [
    frameBinding,
    {
      ...frameBinding,
      id: crypto.randomUUID(),
      sceneId: excludedScene.id,
      parameters: { note: 'Excluded frame note' },
    },
  ];
  graph.simulation!.scenarios = [
    {
      id: 'scenario-review',
      name: 'Reviewed model scenario',
      overrides: { behaviors: { [modelBinding.id]: { parameters: { note: 'Scenario note' } } } },
    },
    {
      id: 'scenario-disabled',
      name: 'Quiet model scenario',
      overrides: {
        behaviors: {
          [modelBinding.id]: { enabled: false, parameters: { note: 'Excluded scenario note' } },
        },
      },
    },
  ];
  const compare: StudioExplainStep = {
    id: crypto.randomUUID(),
    title: 'Compare without the notification',
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    score: {
      mode: 'reset',
      markerId: project.markers![0].id,
      scenarioId: 'scenario-disabled',
    },
    pauseForExperiment: true,
  };
  project.explainSteps = [compare];

  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'review-behavior-assignments.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  const dialog = await openExport(page);
  await dialog.getByRole('checkbox', { name: compare.title, exact: true }).check();
  await dialog
    .getByRole('checkbox', { name: 'Include saved model Behaviors', exact: true })
    .check();
  await dialog
    .getByRole('combobox', { name: 'Start scenario', exact: true })
    .selectOption('scenario-review');
  const included = await review(dialog);
  await included.getByText('Included Behavior sources', { exact: true }).press('Enter');
  await included.getByText('Audience badge · Version 4', { exact: true }).press('Enter');
  const stageSprite = included.getByText('Stage sprite · Normalday', { exact: true });
  await expect(stageSprite).toBeVisible({ timeout: 5000 });
  await stageSprite.press('Enter');
  const spriteAssignment = stageSprite.locator('..');
  await expect(
    spriteAssignment.getByText(JSON.stringify(spriteNote), { exact: true }),
  ).toBeVisible();
  await expect(
    spriteAssignment.getByText('Events · Sprite activated', { exact: true }),
  ).toBeVisible();
  await expect(spriteAssignment.getByText('80 · Source default', { exact: true })).toBeVisible();
  await included.getByText('Score span · Normalday', { exact: true }).click();
  await expect(
    included.getByText('Checkout · Queue status · Frames 0–29', { exact: true }),
  ).toBeVisible();
  await expect(included.getByText('"Included span note"', { exact: true })).toBeVisible();
  await expect(included.getByText('42', { exact: true })).toBeVisible();
  await expect(included.getByText('false', { exact: true })).toBeVisible();
  await included.getByText('Frame annotation · Version 4', { exact: true }).click();
  await included.getByText('Score frame · Checkout · Frame 3', { exact: true }).click();
  await expect(included.getByText('Events · Frame entered', { exact: true })).toBeVisible();
  await expect(included.getByText('"Included frame note"', { exact: true })).toBeVisible();
  await included.getByText('Queue notification · Version 1', { exact: true }).click();
  await included.getByText('Model node · Work', { exact: true }).click();
  await expect(included.getByText('Events · Queue changed', { exact: true })).toBeVisible();
  await expect(included.getByText('Base scenario · Enabled', { exact: true })).toBeVisible();
  await expect(included.getByText('"Saved queue note"', { exact: true })).toBeVisible();
  await included.getByText('Reviewed model scenario · Enabled', { exact: true }).click();
  await expect(included.getByText('"Scenario note"', { exact: true })).toBeVisible();
  await expect(
    included.getByText('Quiet model scenario · Disabled', { exact: true }),
  ).toBeVisible();
  await expect(included.getByText(/Excluded .* note/)).toHaveCount(0);

  const downloading = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const archive = unzipSync(await readFile((await (await downloading).path())!));
  const data = new TextDecoder().decode(archive['content.json']);
  const published = JSON.parse(data) as StudioPlayerContent;
  expect(getStudioProject(published.graph)?.behaviorInstances).toEqual([
    spriteBinding,
    spanBinding,
  ]);
  expect(getStudioProject(published.graph)?.frameBehaviors).toEqual([frameBinding]);
  expect(published.graph.diagram.settings.behaviors?.bindings).toEqual([modelBinding]);
  expect(published.graph.simulation?.scenarios.map(({ overrides }) => overrides.behaviors)).toEqual(
    [
      { [modelBinding.id]: { parameters: { note: 'Scenario note' } } },
      { [modelBinding.id]: { enabled: false } },
    ],
  );
  expect(data).not.toMatch(/Excluded .* note/);
});

test('reviews and plays script-only Cast members from a movie with no saved sprites', async ({
  context,
  page,
}) => {
  const graph = blankGraph('Runtime title card');
  const project = emptyStudioProject();
  graph.diagram.settings.studio = project;
  project.scenes.push({ id: crypto.randomUUID(), name: 'Opening', frameCount: 900 });
  project.stageFrame = { widthPx: 360, heightPx: 220, background: '#ffffff' };
  project.cast.push(
    {
      id: crypto.randomUUID(),
      name: 'Badge',
      content: { kind: 'shape', shape: 'ellipse', style: { fill: '#125466' } },
    },
    { id: crypto.randomUUID(), name: 'Greeting', content: { kind: 'text', text: 'Welcome home' } },
    { id: crypto.randomUUID(), name: 'Spare', content: { kind: 'text', text: 'Private note' } },
  );
  const movie = {
    id: crypto.randomUUID(),
    name: 'Title card',
    version: 4,
    source: `on startMovie
  place sprite 1 from member "Badge" at 40, 50 size 60, 60
  place sprite 2 from member "Greeting" at 120, 60 size 180, 40
end
on moviePointer
  if event.phase == "down" and spriteChannel(event.spriteId) == 1 then
    remove sprite 1
  end if
  if event.phase == "upOutside" then
    set text of sprite 2 to "Unexpected release"
  end if
end`,
  };
  project.movieBehaviors = [
    { id: crypto.randomUUID(), definitionId: movie.id, enabled: true, parameters: {} },
  ];
  graph.diagram.settings.behaviors = { bindings: [], definitions: [movie] };
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'title-card.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, exact: true })).toBeVisible();
  const dialog = await openExport(page);
  const included = await review(dialog);
  for (const label of [
    'Included Stage artwork (1)',
    'Ellipse · Badge',
    'Included Stage text (1)',
    'Cast text · Greeting',
  ])
    await included.getByText(label, { exact: true }).press('Enter');
  await expect(included.getByText('Welcome home', { exact: true })).toBeVisible();
  await expect(included.getByText('Cast style · Fill #125466')).toBeVisible();
  await expect(included.getByText(/No saved Stage placement/)).toHaveCount(2);
  await expect(included.getByText('Private note')).toHaveCount(0);

  const { tab, player } = await preview(context, dialog, graph.diagram.name);
  await expect(player.locator('[data-runtime-channel]')).toHaveCount(0);
  await expect(button(player, 'Play')).toBeDisabled();
  const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
  await sources.getByText('Title card · v4', { exact: true }).click();
  await button(sources, 'Allow Title card').click();
  await button(player, 'Play').click();
  const badge = player.locator('[data-runtime-channel="1"]');
  await expect(badge).toHaveCSS('left', '40px');
  await expect(badge.locator('.studio-stage-shape')).toHaveCSS(
    'background-color',
    'rgb(18, 84, 102)',
  );
  const greeting = player.locator('[data-runtime-channel="2"]');
  await expect(greeting).toHaveText('Welcome home');
  await badge.hover();
  await tab.mouse.down();
  await expect(badge).toHaveCount(0);
  await tab.mouse.up();
  // Wait for the worker to process the release before checking for an input error.
  const currentFrame = async () =>
    Number((await player.getByText(/^Live frame \d+$/).innerText()).split(' ').at(-1));
  const releasedAt = await currentFrame();
  await expect.poll(currentFrame).toBeGreaterThan(releasedAt + 1);
  await expect(tab.getByRole('alert')).toHaveCount(0);
  await expect(greeting).toHaveText('Welcome home');
  await button(player, 'Reset').click();
  await expect(player.locator('[data-runtime-channel]')).toHaveCount(0);
  await tab.close();
});

test('discloses packaged Cast text outside the frame and before its Score placement is visible', async ({
  context,
  page,
}) => {
  const { writes } = await auditAudienceTraffic(context, page);
  const envelope = JSON.parse(
    await readFile(new URL('../fixtures/studio/queue-score.json', import.meta.url), 'utf8'),
  ) as StudioEnvelope;
  const project = getStudioProject(envelope.graph)!;
  const [scene] = project.scenes;
  const [marker] = project.markers!;
  const annotated = { id: crypto.randomUUID(), sceneId: scene.id, name: 'Annotations' };
  project.stageFrame = { widthPx: 360, heightPx: 220, background: '#ffffff' };
  const text = 'Printed only when scheduled.\n  This spacing belongs in the package.';
  const privateText = 'Unpublished-only Cast note';
  const note = {
    id: crypto.randomUUID(),
    name: 'Shared annotation',
    content: {
      kind: 'text' as const,
      text,
      style: { color: '#124c59', fontSizePx: 21, fontWeight: 'bold' as const },
    },
  };
  const control = {
    id: crypto.randomUUID(),
    name: 'Return button',
    content: {
      kind: 'button' as const,
      text: 'Return to opening',
      action: { kind: 'goto' as const, markerId: marker.id },
    },
  };
  const privateNote = {
    id: crypto.randomUUID(),
    name: 'Private annotation',
    content: { kind: 'text' as const, text: privateText },
  };
  const sprite = (castId: string, name: string, xPx: number, yPx: number) => ({
    id: crypto.randomUUID(),
    castId,
    name,
    opacity: 1,
    transform: { xPx, yPx, widthPx: 140, heightPx: 42, rotationRad: 0 },
  });
  const offFrame = sprite(note.id, 'Off-frame copy', 540, 140);
  const timed = sprite(note.id, 'Timed copy', 24, 136);
  const returnButton = sprite(control.id, 'Return control', 24, 12);
  const unpublished = sprite(privateNote.id, 'Private copy', 24, 136);
  const privateScene = { id: crypto.randomUUID(), name: 'Private take', frameCount: 90 };
  const privateChannel = { id: crypto.randomUUID(), sceneId: privateScene.id, name: 'Notes' };
  const timedSpan = {
    id: crypto.randomUUID(),
    spriteId: timed.id,
    channelId: annotated.id,
    firstFrame: 40,
    endFrame: 65,
  };
  project.cast.push(note, control, privateNote);
  project.sprites.push(offFrame, timed, returnButton, unpublished);
  project.scenes.push(privateScene);
  project.channels.push(annotated, privateChannel);
  project.spans.push(timedSpan, {
    id: crypto.randomUUID(),
    spriteId: unpublished.id,
    channelId: privateChannel.id,
    firstFrame: 0,
    endFrame: 80,
  });

  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'review-stage-text.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: envelope.graph.diagram.name, level: 1 }),
  ).toBeVisible();
  const dialog = await openExport(page);
  const included = await review(dialog);
  const disclosure = included.getByText('Included Stage text (4)', { exact: true });
  await expect(disclosure).toBeVisible({ timeout: 5000 });
  await disclosure.press('Enter');
  const noteReview = included.getByText('Cast text · Shared annotation', { exact: true });
  await noteReview.press('Enter');
  const noteDetails = noteReview.locator('..');
  expect(await noteDetails.locator('pre').textContent()).toBe(text);
  await expect(
    noteDetails.getByText('Saved typography · Color #124c59 · Font size 21 px · Weight bold'),
  ).toBeVisible();
  await expect(
    noteDetails.getByText('Saved pose · X 540 px · Y 140 px · Rotation 0 rad'),
  ).toBeVisible();
  await expect(noteDetails.getByText('Off-frame copy', { exact: true })).toBeVisible();
  await expect(noteDetails.getByText('Untimed Stage placement', { exact: true })).toBeVisible();
  await expect(
    noteDetails.getByText('Saved position outside Stage frame', { exact: true }),
  ).toBeVisible();
  await expect(noteDetails.getByText('Timed copy', { exact: true })).toBeVisible();
  await expect(
    noteDetails.getByText('Checkout · Annotations · Frames 40–64', { exact: true }),
  ).toBeVisible();
  const buttonReview = included.getByText('Button title · Return button', { exact: true });
  await buttonReview.click();
  const buttonDetails = buttonReview.locator('..');
  await expect(buttonDetails.getByText('Return to opening', { exact: true })).toBeVisible();
  await expect(
    buttonDetails.getByText('Go to marker · Normalday · Checkout · Frame 0', { exact: true }),
  ).toBeVisible();
  await expect(included.getByText(/Private annotation|Unpublished-only Cast note/)).toHaveCount(0);

  const { tab, player } = await preview(context, dialog, envelope.graph.diagram.name);
  const stage = player.getByRole('region', { name: 'Stage', exact: true });
  const clipped = stage.locator(`[data-sprite-id="${offFrame.id}"]`);
  await expect(clipped).toHaveCount(1);
  await expect(clipped.locator('.studio-stage-text-content')).toHaveCSS('font-size', '21px');
  await expect(clipped.locator('.studio-stage-text-content')).toHaveCSS('color', 'rgb(18, 76, 89)');
  await expect(stage.locator(`[data-sprite-id="${timed.id}"]`)).toHaveCount(0);
  await expect(button(stage, control.content.text)).toBeVisible();
  await expect
    .poll(async () => {
      const [frame, position] = await Promise.all([
        stage.locator('[data-stage-frame]').boundingBox(),
        clipped.boundingBox(),
      ]);
      return !!frame && !!position && position.x > frame.x + frame.width;
    })
    .toBe(true);
  const digest = await reviewedDigest(page);
  const downloading = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const bytes = await readFile((await (await downloading).path())!);
  expect(digest).toEqual({
    bytes: bytes.length,
    hash: createHash('sha256').update(bytes).digest('hex'),
  });
  const data = new TextDecoder().decode(unzipSync(bytes)['content.json']);
  const published = getStudioProject((JSON.parse(data) as StudioPlayerContent).graph)!;
  expect(published.cast).toContainEqual(note);
  expect(published.cast).toContainEqual(control);
  expect(published.sprites).toEqual(expect.arrayContaining([offFrame, timed, returnButton]));
  expect(published.spans).toContainEqual(timedSpan);
  expect(data).not.toContain(privateText);
  expect(writes).toEqual([]);
  await tab.close();
});

test('discloses off-frame and later Stage artwork in a reviewed Player package', async ({
  context,
  page,
}) => {
  const { writes } = await auditAudienceTraffic(context, page);
  const title = 'Artwork disclosure';
  const graph = blankGraph(title);
  const project = emptyStudioProject();
  graph.diagram.settings.studio = project;
  project.stageFrame = { widthPx: 320, heightPx: 180, background: '#ffffff' };
  const opening = { id: crypto.randomUUID(), name: 'Public opening', frameCount: 60 };
  const omitted = { id: crypto.randomUUID(), name: 'Private take', frameCount: 60 };
  const background = { id: crypto.randomUUID(), sceneId: opening.id, name: 'Background layer' };
  const layer = { id: crypto.randomUUID(), sceneId: opening.id, name: 'Published layer' };
  const omittedLayer = { id: crypto.randomUUID(), sceneId: omitted.id, name: 'Private layer' };
  const member = {
    id: crypto.randomUUID(),
    name: 'Reviewed shapes',
    content: {
      kind: 'shape' as const,
      shape: 'rectangle' as const,
      style: { fill: '#bb4411', stroke: '#27394a', strokeWidthPx: 3 },
    },
  };
  const excludedMember = { ...member, id: crypto.randomUUID(), name: 'Excluded shapes' };
  const clipped = {
    id: crypto.randomUUID(),
    castId: member.id,
    name: 'Internal preparation rectangle',
    opacity: 1,
    transform: { xPx: 500, yPx: 25, widthPx: 90, heightPx: 50, rotationRad: 0 },
  };
  const later = {
    ...clipped,
    id: crypto.randomUUID(),
    name: 'Later scheduled rectangle',
    color: '#1144bb',
    transform: { ...clipped.transform, xPx: 20 },
  };
  const transparent = {
    ...clipped,
    id: crypto.randomUUID(),
    name: 'Transparent guide rectangle',
    opacity: 0,
    transform: { ...clipped.transform, xPx: 130, yPx: 60, rotationRad: 0.25 },
  };
  const excluded = {
    ...later,
    id: crypto.randomUUID(),
    castId: excludedMember.id,
    name: 'Excluded rectangle',
  };
  const laterSpan = {
    id: crypto.randomUUID(),
    spriteId: later.id,
    channelId: layer.id,
    firstFrame: 12,
    endFrame: 24,
  };
  project.scenes.push(opening, omitted);
  project.channels.push(omittedLayer, background, layer);
  project.cast.push(member, excludedMember);
  project.sprites.push(clipped, excluded, later, transparent);
  project.spans.push(laterSpan, {
    ...laterSpan,
    id: crypto.randomUUID(),
    spriteId: excluded.id,
    channelId: omittedLayer.id,
  });
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'artwork-review.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  const dialog = await openExport(page);
  const included = await review(dialog);
  await page.setViewportSize({ width: 390, height: 844 });
  const scoreSummary = included.getByText('Included Score scenes and timing', { exact: true });
  await expect(scoreSummary).toBeVisible();
  await scoreSummary.press('Enter');
  const scene = included.getByRole('region', { name: opening.name, exact: true });
  await expect(scene.getByText('Frames 0–59', { exact: true })).toBeVisible();
  await expect(
    scene.getByRole('list', { name: `${opening.name} Score channels` }).getByRole('listitem'),
  ).toHaveText(['Background layer · 0 placements', 'Published layer · 1 placement']);
  await expect(included.getByText(omittedLayer.name, { exact: true })).toHaveCount(0);
  await expect(included.getByText(/Stage layer order · Lower active Score rows/)).toBeVisible();
  const artwork = included.getByText('Included Stage artwork (1)', { exact: true });
  await expect(artwork).toBeVisible();
  await artwork.press('Enter');
  const castSummary = included.getByText('Rectangle · Reviewed shapes', { exact: true });
  await expect(included.getByText(clipped.name, { exact: true })).toHaveCount(0);
  await castSummary.press('Enter');
  const cast = castSummary.locator('..');
  const clippedPlacement = cast.getByText(clipped.name, { exact: true }).locator('..');
  await expect(clippedPlacement.getByText('Saved size · 90 × 50 px · Fill #bb4411')).toBeVisible();
  await expect(clippedPlacement.getByText('Saved layer 1 · Opacity 100%')).toBeVisible();
  await expect(clippedPlacement.getByText('Saved position outside Stage frame')).toBeVisible();
  await expect(clippedPlacement.getByText('Untimed Stage placement')).toBeVisible();
  const laterPlacement = cast.getByText(later.name, { exact: true }).locator('..');
  await expect(laterPlacement.getByText('Saved size · 90 × 50 px · Fill #1144bb')).toBeVisible();
  await expect(laterPlacement.getByText('Saved layer 2 · Opacity 100%')).toBeVisible();
  await expect(
    laterPlacement.getByText('Public opening · Published layer · Frames 12–23'),
  ).toBeVisible();
  await expect(laterPlacement.getByText('· Score row 2', { exact: true })).toBeVisible();
  const transparentPlacement = cast.getByText(transparent.name, { exact: true }).locator('..');
  await expect(transparentPlacement.getByText('Saved layer 3 · Opacity 0%')).toBeVisible();
  await expect(
    transparentPlacement.getByText('Saved pose · X 130 px · Y 60 px · Rotation 0.25 rad'),
  ).toBeVisible();
  await expect(transparentPlacement.getByText('Saved outline · #27394a · 3 px')).toBeVisible();
  await expect(included.getByText(/Excluded shapes|Excluded rectangle/)).toHaveCount(0);
  expect(await included.evaluate((section) => section.scrollWidth)).toBeLessThanOrEqual(
    await included.evaluate((section) => section.clientWidth),
  );

  const { tab, player } = await preview(context, dialog, title);
  const stage = player.getByRole('region', { name: 'Stage', exact: true });
  const cropped = stage.locator(`[data-sprite-id="${clipped.id}"]`);
  await expect(cropped).toHaveCount(1);
  await expect(stage.locator(`[data-sprite-id="${later.id}"]`)).toHaveCount(0);
  const hidden = stage.locator(`[data-sprite-id="${transparent.id}"]`);
  await expect(hidden).toHaveAttribute('aria-hidden', 'true');
  await expect(hidden).toHaveCSS('opacity', '0');
  await expect(hidden).toHaveCSS('left', '130px');
  await expect(hidden.locator('.studio-stage-shape')).toHaveCSS('border-top-width', '3px');
  await expect
    .poll(async () => {
      const [frame, position] = await Promise.all([
        stage.locator('[data-stage-frame]').boundingBox(),
        cropped.boundingBox(),
      ]);
      return !!frame && !!position && position.x > frame.x + frame.width;
    })
    .toBe(true);
  const digest = await reviewedDigest(page);
  const downloading = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const bytes = await readFile((await (await downloading).path())!);
  expect(digest).toEqual({
    bytes: bytes.length,
    hash: createHash('sha256').update(bytes).digest('hex'),
  });
  const data = JSON.parse(
    new TextDecoder().decode(unzipSync(bytes)['content.json']),
  ) as StudioPlayerContent;
  const published = getStudioProject(data.graph)!;
  expect(published.cast).toEqual([member]);
  expect(published.sprites).toEqual([clipped, later, transparent]);
  expect(published.scenes).toEqual([opening]);
  expect(published.channels).toEqual([background, layer]);
  expect(published.spans).toEqual([laterSpan]);
  expect(writes).toEqual([]);
  await tab.close();
});

test('discloses the Chart target of each published Stage sprite', async ({ context, page }) => {
  const { writes } = await auditAudienceTraffic(context, page);
  const graph = blankGraph('Stage Chart links');
  const project = emptyStudioProject();
  graph.diagram.settings.studio = project;
  const scene = { id: crypto.randomUUID(), name: 'Opening', frameCount: 48 };
  const privateScene = { id: crypto.randomUUID(), name: 'Outtake', frameCount: 48 };
  project.scenes.push(scene, privateScene);
  const firstLayer = { id: crypto.randomUUID(), name: 'First row', sceneId: scene.id };
  const secondLayer = { id: crypto.randomUUID(), name: 'Second row', sceneId: scene.id };
  const privateLayer = { id: crypto.randomUUID(), name: 'Outtake row', sceneId: privateScene.id };
  project.channels.push(firstLayer, secondLayer, privateLayer);
  const member = {
    id: crypto.randomUUID(),
    name: 'Work card',
    content: { kind: 'chartNode' as const },
  };
  project.cast.push(member);
  const targets = [
    newNode(graph.diagram.id, { title: 'Review', description: 'Intake process' }),
    newNode(graph.diagram.id, { title: 'Review', description: 'Approval process', x: 275 }),
    newNode(graph.diagram.id, { title: 'Internal access review', x: 550 }),
  ];
  graph.nodes.push(...targets);
  const sprites = ['Intake card', 'Approval card', 'Internal card'].map((name, index) => ({
    id: crypto.randomUUID(),
    castId: member.id,
    nodeId: targets[index].id,
    name,
    opacity: 1,
    transform: { xPx: 20 + 150 * index, yPx: 40, widthPx: 120, heightPx: 65, rotationRad: 0 },
  }));
  project.sprites.push(...sprites);
  project.spans.push(
    ...[firstLayer, secondLayer, privateLayer].map(({ id: channelId }, index) => ({
      id: crypto.randomUUID(),
      channelId,
      spriteId: sprites[index].id,
      firstFrame: 0,
      endFrame: 30,
    })),
  );
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'stage-chart-links.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();

  const dialog = await openExport(page);
  const included = await review(dialog);
  await page.setViewportSize({ width: 390, height: 844 });
  await included.getByText('Included Stage artwork (1)', { exact: true }).press('Enter');
  const artwork = included.getByText(`Chart object · ${member.name}`, { exact: true });
  await artwork.press('Enter');
  for (const [index, sprite] of sprites.slice(0, 2).entries()) {
    const placement = artwork.locator('..').getByText(sprite.name, { exact: true }).locator('..');
    await expect(placement.getByText(/Linked Chart node · Review/)).toBeVisible();
    await expect(placement.locator('code')).toHaveText(targets[index].id);
  }
  await included.getByText('Included Chart content', { exact: true }).press('Enter');
  const chartNodes = included.getByRole('list', { name: 'Included Chart nodes', exact: true });
  for (const node of targets.slice(0, 2)) {
    const entry = chartNodes.getByRole('listitem').filter({ hasText: node.description! });
    await expect(entry.locator('code')).toHaveText(node.id);
  }
  await expect(included.getByText(sprites[2].name, { exact: true })).toHaveCount(0);
  await expect(chartNodes.getByText(targets[2].title, { exact: true })).toHaveCount(0);
  const bounds = await included.evaluate(({ clientWidth, scrollWidth }) => ({
    clientWidth,
    scrollWidth,
  }));
  expect(bounds.scrollWidth).toBeLessThanOrEqual(bounds.clientWidth);

  const { tab, player } = await preview(context, dialog, graph.diagram.name);
  const stage = player.getByRole('region', { name: 'Stage', exact: true });
  for (const sprite of sprites.slice(0, 2))
    await expect(stage.locator(`[data-sprite-id="${sprite.id}"]`)).toHaveText('Review');
  await expect(stage.locator(`[data-sprite-id="${sprites[2].id}"]`)).toHaveCount(0);
  const digest = await reviewedDigest(page);
  const downloading = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const bytes = await readFile((await (await downloading).path())!);
  expect(digest).toEqual({
    bytes: bytes.length,
    hash: createHash('sha256').update(bytes).digest('hex'),
  });
  const data = JSON.parse(
    new TextDecoder().decode(unzipSync(bytes)['content.json']),
  ) as StudioPlayerContent;
  expect(getStudioProject(data.graph)?.sprites).toEqual(sprites.slice(0, 2));
  expect(data.graph.nodes.map(({ id }) => id)).toEqual(targets.slice(0, 2).map(({ id }) => id));
  expect(writes).toEqual([]);
  await tab.close();
});

test('discloses the reviewed queue contract and how included Explain steps enter playback', async ({
  context,
  page,
}) => {
  const { writes } = await auditAudienceTraffic(context, page);
  const envelope = JSON.parse(
    await readFile(new URL('../fixtures/studio/queue-score.json', import.meta.url), 'utf8'),
  ) as StudioEnvelope;
  const { graph } = envelope;
  const project = getStudioProject(graph)!;
  const model = graph.simulation!;
  const [normal, rush] = project.markers!;
  const work = model.nodes.find(({ type }) => type === 'work')!;
  const initialScenario = { id: 'initial-scenario', name: 'Package default', overrides: {} };
  const resetScenario = { id: 'reset-scenario', name: 'Experiment variant', overrides: {} };
  const excludedScenario = {
    id: 'private-scenario',
    name: 'Unused scenario variant',
    overrides: {},
  };
  model.scenarios = [initialScenario, resetScenario, excludedScenario];
  const definition = {
    id: crypto.randomUUID(),
    name: 'Monitor queue',
    version: 1,
    source:
      'parameter target as node\non queueChanged\n  if queue.length > 999 then\n    send "notified" to node target\n  end if\nend',
  };
  graph.diagram.settings.behaviors = {
    definitions: [definition],
    bindings: [
      {
        id: crypto.randomUUID(),
        definitionId: definition.id,
        nodeId: work.id,
        parameters: { target: work.id },
        enabled: true,
      },
    ],
  };
  const reset: StudioExplainStep = {
    id: crypto.randomUUID(),
    title: 'Run the experiment',
    instruction: 'Observe the queue.\n  Resume when ready.',
    nodeIds: [],
    edgeIds: [],
    score: { markerId: rush.id, mode: 'reset', scenarioId: resetScenario.id },
    pauseForExperiment: true,
  };
  const proceed: StudioExplainStep = {
    ...reset,
    id: crypto.randomUUID(),
    title: 'Resume at opening',
    instruction: 'Compare the same items after the marker.',
    score: { markerId: normal.id, mode: 'continue' },
    pauseForExperiment: false,
  };
  const baseReset: StudioExplainStep = {
    ...proceed,
    id: crypto.randomUUID(),
    title: 'Restart from the base model',
    instruction: '',
    score: { markerId: normal.id, mode: 'reset' },
  };
  const excluded = {
    ...reset,
    id: crypto.randomUUID(),
    title: 'Excluded briefing',
    instruction: 'Unpublished-only experiment instructions',
    score: { ...reset.score!, scenarioId: excludedScenario.id },
  };
  const sharedSteps = [reset, proceed, baseReset];
  project.explainSteps = [...sharedSteps, excluded];
  const queueSignals = {
    upper: 37,
    lower: 16,
    upSignal: 'rush',
    downSignal: 'normal',
    closeReserveNodeId: work.id,
  };

  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'review-playback-settings.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  await score
    .getByRole('spinbutton', { name: 'Rush above', exact: true })
    .fill(String(queueSignals.upper));
  await score
    .getByRole('spinbutton', { name: 'Normal below', exact: true })
    .fill(String(queueSignals.lower));
  await score.getByText('Model Behaviors', { exact: true }).click();
  await score.getByRole('checkbox', { name: 'Run saved model Behaviors', exact: true }).check();
  await score
    .getByRole('combobox', { name: 'Close reserve below the return threshold', exact: true })
    .selectOption(work.id);

  const dialog = await openExport(page);
  for (const { title } of sharedSteps) {
    await dialog.getByRole('checkbox', { name: title, exact: true }).check();
  }
  await dialog
    .getByRole('combobox', { name: 'Start scenario', exact: true })
    .selectOption(initialScenario.id);
  await dialog
    .getByRole('combobox', { name: 'Score start', exact: true })
    .selectOption(`marker:${normal.id}`);
  const included = await review(dialog);
  await expect(
    included.getByText('Score start · Checkout · Frame 0 · Marker Normalday', { exact: true }),
  ).toBeVisible();
  await expect(included.getByText(/^Seed .* · Package default$/)).toBeVisible();
  const options = included.getByText('Included playback settings', { exact: true });
  await expect(options).toBeVisible({ timeout: 5000 });
  await options.press('Enter');
  await expect(
    included.getByText('Native model Behaviors · Enabled', { exact: true }),
  ).toBeVisible();
  await expect(included.getByText('Queue above 37 · Signal rush', { exact: true })).toBeVisible();
  await expect(included.getByText('Queue below 16 · Signal normal', { exact: true })).toBeVisible();
  await expect(included.getByText('Close reserve on return · Work', { exact: true })).toBeVisible();
  await included.getByText('Explain steps and Explore controls', { exact: true }).click();
  const resetReview = included.getByText(reset.title, { exact: true }).locator('..');
  await expect(
    resetReview.getByText('Score action · Reset at marker Rush · Checkout · Frame 30', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(resetReview.getByText('Pause for experiment · On', { exact: true })).toBeVisible();
  await expect(
    resetReview.getByText('Reset model scenario · Experiment variant', { exact: true }),
  ).toBeVisible();
  expect(await resetReview.getByText(reset.instruction, { exact: true }).textContent()).toBe(
    reset.instruction,
  );
  const continueReview = included.getByText(proceed.title, { exact: true }).locator('..');
  await expect(
    continueReview.getByText('Score action · Continue at marker Normalday · Checkout · Frame 0', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    continueReview.getByText('Pause for experiment · Off', { exact: true }),
  ).toBeVisible();
  const baseReview = included.getByText(baseReset.title, { exact: true }).locator('..');
  await expect(
    baseReview.getByText('Reset model scenario · Base scenario', { exact: true }),
  ).toBeVisible();
  await expect(
    included.getByText(/Unused scenario variant|Unpublished-only experiment instructions/),
  ).toHaveCount(0);

  const { tab, player } = await preview(context, dialog, graph.diagram.name);
  const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
  await sources.getByText('Monitor queue · v1', { exact: true }).click();
  await button(sources, 'Allow Monitor queue').click();
  await button(player, 'Explain').click();
  const step = player.getByRole('region', { name: 'Current Explain step', exact: true });
  await expect(step.getByRole('heading', { name: reset.title, exact: true })).toBeVisible();
  await expect(step.getByText(reset.instruction, { exact: true })).toBeVisible();
  const activeScenario = player.getByLabel('Active scenario', { exact: true });
  await expect(activeScenario).toHaveText(resetScenario.name);
  await expect(player.getByLabel('Playback status', { exact: true })).toHaveText('Paused');
  await button(player, 'Next step').click();
  await expect(step.getByRole('heading', { name: proceed.title, exact: true })).toBeVisible();
  await expect(activeScenario).toHaveText(resetScenario.name);
  await button(player, 'Next step').click();
  await expect(step.getByRole('heading', { name: baseReset.title, exact: true })).toBeVisible();
  await expect(activeScenario).toHaveText('Base scenario');
  const digest = await reviewedDigest(page);
  const downloading = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const bytes = await readFile((await (await downloading).path())!);
  expect(digest).toEqual({
    bytes: bytes.length,
    hash: createHash('sha256').update(bytes).digest('hex'),
  });
  const data = new TextDecoder().decode(unzipSync(bytes)['content.json']);
  const packaged = JSON.parse(data) as StudioPlayerContent;
  expect(packaged.options).toMatchObject({
    start: { markerId: normal.id },
    scenarioId: initialScenario.id,
    useModelBehaviors: true,
    queueSignals,
  });
  expect(getStudioProject(packaged.graph)?.explainSteps).toEqual(sharedSteps);
  expect(data).not.toContain(excluded.instruction);
  expect(data).not.toContain(excludedScenario.id);
  expect(writes).toEqual([]);
  await tab.close();
});

test('previews the reviewed Player ZIP in a detached tab and downloads the same bytes', async ({
  context,
  page,
}) => {
  const { writes, runtimeRequests } = await auditAudienceTraffic(context, page);
  await openStudio(page);
  await windowMenu(page).click();
  await page.getByText('Physics examples', { exact: true }).click();
  await page.getByRole('button', { name: 'Open bouncing ball example', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Bouncing ball', level: 1 })).toBeVisible();
  await allowEditorSource(page);
  const dialog = await openExport(page);
  const included = await review(dialog);
  const revision = Number(
    (await included.getByText(/^Saved revision \d+$/).textContent())!.split(' ').at(-1),
  );
  const packageDetails = included.locator('details').filter({
    has: page.getByText('Inspect package data and manifest', { exact: true }),
  });
  const inspect = packageDetails.locator('summary');
  await inspect.click();
  const inspection = JSON.parse((await packageDetails.locator('pre').textContent())!);
  expect(inspection.content.graph.diagram.name).toBe('Bouncing ball');
  await inspect.click();
  const { tab, player } = await preview(context, dialog, 'Bouncing ball');
  await expect(player.getByLabel('Playback status', { exact: true })).toHaveText('Ready');
  await expect(player.getByText('Simulation 0.000 s', { exact: true })).toBeVisible();
  await expect(button(player, 'Play')).toBeDisabled();
  const facts = player.getByRole('region', { name: 'Physics values', exact: true });
  await expect(facts.getByText('Speed 0.00 m/s', { exact: true })).toBeVisible();
  const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
  await sources.getByText(/^Floor contact · v\d+$/).click();
  await expect(sources.getByLabel('Source for Floor contact')).toContainText(
    'on spriteContactBegin',
  );
  await button(sources, 'Allow Floor contact').click();
  await button(player, 'Play').click();
  await expect(facts.getByText(/^Hits [1-9]\d*$/)).toBeVisible();
  expect(await tab.evaluate(() => (window as unknown as AuditedWindow).previewDatabaseOpens)).toBe(
    0,
  );

  await expect
    .poll(() => page.evaluate(() => (window as unknown as AuditedWindow).previewArchives.length))
    .toBe(1);
  const transferred = await reviewedDigest(page);
  expect(
    runtimeRequests.some((url) => new URL(url).pathname === '/player-runtime/runtime.json'),
  ).toBe(true);
  const before = [...runtimeRequests];
  await page.route('**/player-runtime/**', (route) => route.abort());
  const downloading = page.waitForEvent('download', { timeout: 10_000 });
  await button(dialog, 'Download Player package').click();
  const download = await downloading;
  const bytes = await readFile((await download.path())!);
  const manifest = JSON.parse(new TextDecoder().decode(unzipSync(bytes)['manifest.json']));
  expect(manifest.revision.version).toBe(revision);
  expect(manifest).toEqual(inspection.manifest);
  expect(bytes.byteLength).toBe(inspection.archiveBytes);
  expect({
    bytes: bytes.byteLength,
    hash: createHash('sha256').update(bytes).digest('hex'),
  }).toEqual(transferred);
  expect(runtimeRequests).toEqual(before);
  expect(writes).toEqual([]);
  await expect(dialog).toBeHidden();
  await tab.close();
});

test('reports a rejected audience preview and retries the same reviewed package', async ({
  context,
  page,
}) => {
  const { writes } = await auditAudienceTraffic(context, page);
  await openStudio(page);
  const dialog = await openExport(page);
  const title = 'Studio · Normalday and Rush';
  const included = await review(dialog);
  const revision = await included.getByText(/^Saved revision \d+$/).textContent();

  const runtimePath = '**/player-runtime/runtime.json';
  await context.route(runtimePath, async (route) => {
    const response = await route.fetch();
    const descriptor = await response.json();
    descriptor.files[0].sha256 = 'f'.repeat(64);
    descriptor.id = createHash('sha256').update(JSON.stringify(descriptor.files)).digest('hex');
    await route.fulfill({ json: descriptor });
  });
  const opened = context.waitForEvent('page');
  const previewButton = button(dialog, 'Open audience preview');
  await previewButton.focus();
  await page.keyboard.press('Enter');
  const failed = await opened;
  const mismatch = 'This package needs its included Player runtime.';
  await expect(failed.getByRole('alert')).toContainText(mismatch);
  await expect(failed.getByRole('region', { name: 'Studio Player', exact: true })).toHaveCount(0);
  await expect(dialog.getByRole('alert')).toContainText(mismatch, { timeout: 3500 });
  const rejected = await reviewedDigest(page);
  await expect(included.getByText(revision!, { exact: true })).toBeVisible();
  await expect(button(dialog, 'Download Player package')).toBeEnabled();
  await page.bringToFront();
  await expect(previewButton).toBeFocused();
  await failed.close();

  await context.unroute(runtimePath);
  let markRequest!: () => void;
  const requested = new Promise<void>((resolve) => (markRequest = resolve));
  let releaseRuntime!: () => void;
  const ready = new Promise<void>((resolve) => (releaseRuntime = resolve));
  await context.route(runtimePath, async (route) => {
    markRequest();
    await ready;
    await route.continue();
  });
  const retry = context.waitForEvent('page');
  await previewButton.press('Enter');
  const cancel = button(dialog, 'Cancel');
  try {
    await requested;
    await page.bringToFront();
    await cancel.focus();
  } finally {
    releaseRuntime();
  }
  const tab = await retry;
  await expect(tab.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await context.unroute(runtimePath);
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(button(dialog, 'Download Player package')).toBeEnabled();
  await expect(cancel).toBeFocused();
  expect(await reviewedDigest(page)).toEqual(rejected);
  const downloading = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const bytes = await readFile((await (await downloading).path())!);
  expect({
    bytes: bytes.byteLength,
    hash: createHash('sha256').update(bytes).digest('hex'),
  }).toEqual(rejected);
  expect(writes).toEqual([]);
  await tab.close();
});

test('cancels an audience preview before the Player requests any reviewed bytes', async ({
  context,
  page,
}) => {
  const { writes } = await auditAudienceTraffic(context, page);
  await openStudio(page);
  const title = 'Studio · Normalday and Rush';
  const dialog = await openExport(page);
  await review(dialog);

  let markRequest!: () => void;
  const requested = new Promise<void>((resolve) => (markRequest = resolve));
  let releaseRuntime!: () => void;
  const runtimeReady = new Promise<void>((resolve) => (releaseRuntime = resolve));
  const runtimePath = '**/player-runtime/runtime.json';
  await context.route(runtimePath, async (route) => {
    markRequest();
    await runtimeReady;
    await route.continue();
  });
  const opened = context.waitForEvent('page');
  await button(dialog, 'Open audience preview').click();
  const waiting = await opened;
  try {
    await requested;
    await expect(dialog.getByRole('status')).toHaveText('Connecting to the Player tab…');
    await expect(button(dialog, 'Download Player package')).toBeDisabled();
    await button(dialog, 'Cancel').click();
    await expect(dialog).toBeHidden();
  } finally {
    releaseRuntime();
  }
  await expect(waiting.getByLabel('Open Player package', { exact: true })).toBeEnabled();
  await context.unroute(runtimePath);

  const renewed = await openExport(page);
  await review(renewed);
  const { tab } = await preview(context, renewed, title);
  await expect(button(renewed, 'Download Player package')).toBeEnabled();
  expect(
    await page.evaluate(() => (window as unknown as AuditedWindow).previewArchives.length),
  ).toBe(1);
  await expect(waiting.getByRole('region', { name: 'Studio Player', exact: true })).toHaveCount(0);
  expect(writes).toEqual([]);
  await button(renewed, 'Cancel').click();
  const completed = tab.getByRole('region', { name: 'Studio Player', exact: true });
  await expect(completed.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(button(completed, 'Play')).toBeEnabled();
  await waiting.close();
  await tab.close();
});

test('cancels the audience tab before installing an already transferred ZIP', async ({
  context,
  page,
}) => {
  type CheckingPreview = Window & {
    releasePreviewZip?: () => void;
    releasePreviewCancel?: () => void;
    verifiedPreview?: boolean;
  };
  const { writes } = await auditAudienceTraffic(context, page);
  await context.addInitScript(() => {
    if (!location.hash.startsWith('#preview=')) return;
    const state = window as CheckingPreview;
    const read = Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer = async function () {
      if (this.type === 'application/zip') {
        Blob.prototype.arrayBuffer = read;
        await new Promise<void>((release) => {
          state.releasePreviewZip = release;
        });
      }
      return read.call(this);
    };
    const Channel = window.BroadcastChannel;
    window.BroadcastChannel = class extends Channel {
      constructor(name: string) {
        super(name);
        if (!name.startsWith('visual-nerve-player-preview:')) return;
        this.addEventListener('message', (message) => {
          if (message.data !== 'canceled-reviewed-player-package' || state.releasePreviewCancel)
            return;
          message.stopImmediatePropagation();
          state.releasePreviewCancel = () =>
            this.dispatchEvent(new MessageEvent('message', { data: message.data }));
        });
      }

      postMessage(message: unknown) {
        if (message === 'verified-reviewed-player-package') state.verifiedPreview = true;
        super.postMessage(message);
      }
    };
  });

  await openStudio(page);
  const dialog = await openExport(page);
  await review(dialog);
  const opened = context.waitForEvent('page');
  await button(dialog, 'Open audience preview').click();
  const waiting = await opened;
  await expect
    .poll(() => waiting.evaluate(() => typeof (window as CheckingPreview).releasePreviewZip))
    .toBe('function');
  expect(
    await page.evaluate(() => (window as unknown as AuditedWindow).previewArchives.length),
  ).toBe(1);
  await expect(dialog.getByRole('status')).toHaveText('Connecting to the Player tab…');
  try {
    await button(dialog, 'Cancel').click();
    await expect(dialog).toBeHidden();
    await expect
      .poll(() => waiting.evaluate(() => typeof (window as CheckingPreview).releasePreviewCancel))
      .toBe('function');
    await waiting.evaluate(() => (window as CheckingPreview).releasePreviewZip?.());
    await expect
      .poll(() => waiting.evaluate(() => (window as CheckingPreview).verifiedPreview))
      .toBe(true);
    await expect(waiting.getByRole('status')).toHaveText('Checking Player files…');
    await expect(waiting.getByRole('region', { name: 'Studio Player', exact: true })).toHaveCount(
      0,
    );
  } finally {
    await waiting.evaluate(() => {
      (window as CheckingPreview).releasePreviewZip?.();
      (window as CheckingPreview).releasePreviewCancel?.();
    });
  }

  await expect(waiting.getByRole('alert')).toHaveText('Studio canceled this audience preview.');
  await expect(waiting.getByRole('region', { name: 'Studio Player', exact: true })).toHaveCount(0);
  await expect(waiting.getByLabel('Open Player package', { exact: true })).toBeEnabled();
  expect(writes).toEqual([]);
  await waiting.close();
});

test('changes the audience selection and cancels review without downloading or uploading', async ({
  context,
  page,
}) => {
  const { writes } = await auditAudienceTraffic(context, page);
  await openStudio(page);
  await page
    .getByRole('group', { name: 'Studio mode', exact: true })
    .getByRole('button', { name: 'Explore', exact: true })
    .click();
  await page.getByRole('button', { name: 'Open redundancy example', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Redundancy example', level: 1 })).toBeVisible();
  const downloads: string[] = [];
  page.on('download', (file) => downloads.push(file.suggestedFilename()));
  const dialog = await openExport(page);
  const primary = dialog.getByRole('checkbox', { name: 'Primary route', exact: true });
  const reserve = dialog.getByRole('checkbox', { name: 'Reserve route', exact: true });
  await primary.check();
  const firstReview = await review(dialog);
  await expect(
    firstReview.getByText('Viewer controls · Primary route', { exact: true }),
  ).toBeVisible();
  await expect(firstReview.getByText(/^Score start · /)).toHaveCount(0);
  const previewButton = button(dialog, 'Open audience preview');
  const opened = context.waitForEvent('page');
  await previewButton.press('Enter');
  const first = await opened;
  await expect(
    first.getByRole('heading', { name: 'Redundancy example', exact: true }),
  ).toBeVisible();
  const firstControls = first.getByRole('region', { name: 'Explore controls', exact: true });
  await expect(
    firstControls.getByRole('checkbox', { name: 'Primary route', exact: true }),
  ).toBeVisible();
  await expect(
    firstControls.getByRole('checkbox', { name: 'Reserve route', exact: true }),
  ).toHaveCount(0);

  await page.bringToFront();
  await expect(previewButton).toBeFocused();
  const changeSelection = button(dialog, 'Change selection');
  await changeSelection.focus();
  await page.keyboard.press('Enter');
  const selection = dialog.getByRole('group', { name: 'Package selection', exact: true });
  const firstOption = selection.getByRole('checkbox').first();
  await expect(firstOption).toBeFocused();
  await page.keyboard.press('Space');
  await expect(firstOption).toBeChecked();
  await page.keyboard.press('Space');
  await expect(button(dialog, 'Open audience preview')).toHaveCount(0);
  await expect(button(dialog, 'Download Player package')).toHaveCount(0);
  await primary.uncheck();
  await reserve.check();
  await expect(
    (await review(dialog)).getByText('Viewer controls · Reserve route', { exact: true }),
  ).toBeVisible();
  const second = await preview(context, dialog, 'Redundancy example');
  const secondControls = second.player.getByRole('region', {
    name: 'Explore controls',
    exact: true,
  });
  await expect(
    secondControls.getByRole('checkbox', { name: 'Reserve route', exact: true }),
  ).toBeVisible();
  await expect(
    secondControls.getByRole('checkbox', { name: 'Primary route', exact: true }),
  ).toHaveCount(0);
  await expect(
    firstControls.getByRole('checkbox', { name: 'Primary route', exact: true }),
  ).toBeVisible();
  await button(dialog, 'Cancel').click();
  await expect(dialog).toBeHidden();
  expect(downloads).toEqual([]);
  expect(writes).toEqual([]);
  await first.close();
  await second.tab.close();
});

test('discloses the Chart actions with the exact Score destinations in the reviewed Player ZIP', async ({
  context,
  page,
}) => {
  await auditAudienceTraffic(context, page);
  const graph = blankGraph('Reviewed Chart actions');
  const project = emptyStudioProject();
  const destinations = [
    { title: 'Review intake', scene: 'Intake', marker: 'Review', frame: 7 },
    { title: 'Review outcome', scene: 'Outcome', marker: 'Review', frame: 23 },
    { title: 'Private review', scene: 'Internal', marker: 'Staff approval', frame: 41 },
  ];
  project.chartBindings = destinations.map(({ title, scene, marker, frame }, index) => {
    const node = newNode(graph.diagram.id, { title, y: index * 110 });
    const sceneId = crypto.randomUUID();
    const markerId = crypto.randomUUID();
    graph.nodes.push(node);
    project.scenes.push({ id: sceneId, name: scene, frameCount: 60 });
    (project.markers ??= []).push({ id: markerId, name: marker, sceneId, frame });
    return {
      id: crypto.randomUUID(),
      nodeId: node.id,
      trigger: 'activate',
      action: { kind: 'goto', markerId },
    };
  });
  const explainTitle = 'Public review route';
  project.explainSteps = [
    {
      id: crypto.randomUUID(),
      title: explainTitle,
      instruction: '',
      nodeIds: graph.nodes.slice(0, 2).map(({ id }) => id),
      edgeIds: [],
      pauseForExperiment: true,
    },
  ];
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'chart-actions-review.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  const dialog = await openExport(page);
  for (const { scene } of destinations.slice(1))
    await expect(dialog.getByRole('checkbox', { name: scene, exact: true })).not.toBeChecked();
  await dialog.getByRole('checkbox', { name: explainTitle, exact: true }).check();
  const included = await review(dialog);
  await expect(included.getByText('Referenced scenes included · Outcome')).toBeVisible();
  const disclosure = included.getByText('Chart actions', { exact: true });
  await expect(disclosure).toBeVisible();
  await disclosure.press('Enter');
  const actions = included.getByRole('list', { name: 'Included Chart actions', exact: true });
  await expect(actions.getByRole('listitem')).toHaveCount(2);
  for (const { title, scene, marker, frame } of destinations.slice(0, 2)) {
    const row = actions.getByRole('listitem').filter({ hasText: title });
    await expect(row.getByText(title, { exact: true })).toBeVisible();
    await expect(
      row.getByText(`On click · Go to marker ${marker} · ${scene} · Frame ${frame}`),
    ).toBeVisible();
  }
  await expect(actions).not.toContainText('Private review');
  await expect(actions).not.toContainText('Staff approval');

  const { tab } = await preview(context, dialog, graph.diagram.name);
  const digest = await reviewedDigest(page);
  const downloading = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const bytes = await readFile((await (await downloading).path())!);
  expect({ bytes: bytes.length, hash: createHash('sha256').update(bytes).digest('hex') }).toEqual(
    digest,
  );
  const content = JSON.parse(
    new TextDecoder().decode(unzipSync(bytes)['content.json']),
  ) as StudioPlayerContent;
  const packed = getStudioProject(content.graph)!;
  expect(content.graph.nodes.map(({ title }) => title)).toEqual(
    destinations.slice(0, 2).map(({ title }) => title),
  );
  expect(packed.chartBindings).toEqual(project.chartBindings.slice(0, 2));
  expect(packed.markers).toEqual(project.markers!.slice(0, 2));
  expect(packed.scenes).toEqual(project.scenes.slice(0, 2));
  await tab.close();
});

test('discloses Score cues, markers, tempo and fades from the exact published scenes', async ({
  context,
  page,
}) => {
  const { writes } = await auditAudienceTraffic(context, page);
  const graph = blankGraph('Reviewed Score cues');
  const project = emptyStudioProject();
  const opening = { id: crypto.randomUUID(), name: 'Published Opening', frameCount: 48 };
  const outro = { id: crypto.randomUUID(), name: 'Referenced Outro', frameCount: 48 };
  const draft = { id: crypto.randomUUID(), name: 'Unpublished Draft', frameCount: 48 };
  const landing = { id: crypto.randomUUID(), name: 'Audience outro', sceneId: outro.id, frame: 6 };
  const repeat = { id: crypto.randomUUID(), name: 'Repeat passage', sceneId: outro.id, frame: 16 };
  const excludedMarker = {
    id: crypto.randomUUID(),
    name: 'Private draft marker',
    sceneId: draft.id,
    frame: 43,
  };
  const openingCue = {
    id: crypto.randomUUID(),
    sceneId: opening.id,
    frame: 0,
    action: { kind: 'wait', signal: 'release opening', markerId: landing.id },
  } as const;
  const outroCues = [
    {
      id: crypto.randomUUID(),
      sceneId: outro.id,
      frame: landing.frame,
      action: { kind: 'wait', signal: 'outro arrived' },
    },
    {
      id: crypto.randomUUID(),
      sceneId: outro.id,
      frame: 12,
      action: { kind: 'goto', markerId: repeat.id },
    },
    {
      id: crypto.randomUUID(),
      sceneId: outro.id,
      frame: 24,
      action: { kind: 'loop', markerId: repeat.id },
    },
  ] as const;
  const excludedCue = {
    id: crypto.randomUUID(),
    sceneId: draft.id,
    frame: 0,
    action: { kind: 'wait', signal: 'private-draft-signal' },
  } as const;
  const tempoPoints = [
    { id: crypto.randomUUID(), sceneId: opening.id, frame: 20, rate: 2 },
    { id: crypto.randomUUID(), sceneId: opening.id, frame: 0, rate: 0.5 },
  ] as const;
  const excludedTempo = { id: crypto.randomUUID(), sceneId: draft.id, frame: 33, rate: 4 } as const;
  const transitionPoints = [
    { id: crypto.randomUUID(), sceneId: outro.id, frame: 35, kind: 'fadeOut', durationFrames: 8 },
    { id: crypto.randomUUID(), sceneId: outro.id, frame: 0, kind: 'fadeIn', durationFrames: 12 },
  ] as const;
  const excludedTransition = {
    id: crypto.randomUUID(),
    sceneId: draft.id,
    frame: 6,
    kind: 'fadeIn',
    durationFrames: 40,
  } as const;
  const definition = {
    id: crypto.randomUUID(),
    name: 'Release the opening',
    version: 4,
    source: 'on spriteActivated\n  signal score "release opening"\nend',
  };
  const channelId = crypto.randomUUID();
  const castId = crypto.randomUUID();
  const spriteId = crypto.randomUUID();
  project.scenes.push(opening, outro, draft);
  project.markers = [landing, repeat, excludedMarker];
  project.cues = [openingCue, ...outroCues, excludedCue];
  project.tempoPoints = [...tempoPoints, excludedTempo];
  project.transitionPoints = [...transitionPoints, excludedTransition];
  project.stageFrame = { widthPx: 320, heightPx: 180, background: '#ffffff' };
  project.cast.push({
    id: castId,
    name: 'Continue',
    content: { kind: 'button', text: 'Continue' },
  });
  project.sprites.push({
    id: spriteId,
    castId,
    name: 'Continue',
    opacity: 1,
    transform: { xPx: 30, yPx: 45, widthPx: 145, heightPx: 44, rotationRad: 0 },
  });
  project.channels.push({ id: channelId, sceneId: opening.id, name: 'Opening actions' });
  project.spans.push({ id: crypto.randomUUID(), channelId, spriteId, firstFrame: 0, endFrame: 48 });
  project.behaviorInstances = [
    {
      id: crypto.randomUUID(),
      spriteId,
      definitionId: definition.id,
      enabled: true,
      parameters: {},
    },
  ];
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };

  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'review-score-cues.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  const dialog = await openExport(page);
  await expect(dialog.getByRole('checkbox', { name: opening.name, exact: true })).toBeChecked();
  for (const { name } of [outro, draft])
    await expect(dialog.getByRole('checkbox', { name, exact: true })).not.toBeChecked();
  const included = await review(dialog);
  await expect(
    included.getByText('Referenced scenes included · Referenced Outro', { exact: true }),
  ).toBeVisible();
  const summary = included.getByText('Included Score scenes and timing', { exact: true });
  await expect(summary).toBeVisible();
  const scoreTiming = summary.locator('..');
  const sceneItems = (name: string, category: string) =>
    scoreTiming.getByRole('list', { name: `${name} ${category}`, exact: true });
  await expect(sceneItems(opening.name, 'cues')).toBeHidden();
  await summary.press('Enter');
  const outroReview = scoreTiming.getByRole('region', { name: outro.name, exact: true });
  await expect(outroReview.getByText('Frames 0–47', { exact: true })).toBeVisible();
  await expect(outroReview.getByText('No Score channels', { exact: true })).toBeVisible();
  await expect(sceneItems(opening.name, 'cues').getByRole('listitem')).toHaveText([
    'Frame 0 · Wait for signal release opening · Then go to marker Audience outro · Referenced Outro · Frame 6',
  ]);
  await expect(sceneItems(outro.name, 'cues').getByRole('listitem')).toHaveText([
    'Frame 6 · Wait for signal outro arrived · Then continue',
    'Frame 12 · Go to marker Repeat passage · Referenced Outro · Frame 16',
    'Frame 24 · Loop to marker Repeat passage · Referenced Outro · Frame 16',
  ]);
  await expect(sceneItems(outro.name, 'markers').getByRole('listitem')).toHaveText([
    'Frame 6 · Marker Audience outro',
    'Frame 16 · Marker Repeat passage',
  ]);
  await expect(sceneItems(opening.name, 'tempo').getByRole('listitem')).toHaveText([
    'Frame 0 · 0.5× Score speed',
    'Frame 20 · 2× Score speed',
  ]);
  await expect(sceneItems(outro.name, 'transitions').getByRole('listitem')).toHaveText([
    'Frame 0 · Fade in over 12 frames',
    'Frame 35 · Fade out over 8 frames',
  ]);
  await expect(scoreTiming).not.toContainText(excludedCue.action.signal);
  await expect(scoreTiming).not.toContainText(draft.name);
  await expect(scoreTiming).not.toContainText(excludedMarker.name);

  const { tab, player } = await preview(context, dialog, graph.diagram.name);
  await tab.emulateMedia({ reducedMotion: 'no-preference' });
  const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
  await sources.getByText(`${definition.name} · v4`, { exact: true }).click();
  await button(sources, `Allow ${definition.name}`).click();
  await button(player, 'Play').click();
  await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();
  await expect(player.getByText('Live frame 0', { exact: true })).toBeVisible();
  await expect(button(player, 'Send release opening signal')).toHaveCount(0);
  await button(player.getByRole('region', { name: 'Stage', exact: true }), 'Continue').click();
  await expect(player.getByLabel('Live scene', { exact: true })).toHaveText(outro.name);
  await expect(player.getByText('Live frame 6', { exact: true })).toBeVisible();
  await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();
  await expect(player.locator('.studio-stage-artwork')).toHaveCSS('opacity', '0.5');

  const digest = await reviewedDigest(page);
  const downloading = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const bytes = await readFile((await (await downloading).path())!);
  expect(digest).toEqual({
    bytes: bytes.length,
    hash: createHash('sha256').update(bytes).digest('hex'),
  });
  const data = new TextDecoder().decode(unzipSync(bytes)['content.json']);
  const { graph: published } = JSON.parse(data) as StudioPlayerContent;
  expect(getStudioProject(published)).toMatchObject({
    scenes: [opening, outro],
    cues: [openingCue, ...outroCues],
    markers: [landing, repeat],
    tempoPoints,
    transitionPoints,
  });
  expect(data).not.toContain(excludedCue.action.signal);
  expect(writes).toEqual([]);
  await tab.close();
});

test('reviews and previews the selected Explore controls and readout for each Explain step', async ({
  context,
  page,
}) => {
  const graph = createStudioExploreExample('redundancy');
  const assumptions = graph.simulation!.description!;
  const diagramDescription = 'Project notes included in the ZIP.\nSecond line.';
  const nodeDescription = 'Describes when a checkout item arrives.';
  const connectionDescription = 'Describes the path into the route decision.';
  graph.diagram.description = diagramDescription;
  const arrivals = graph.nodes.find(({ title }) => title === 'Arrivals')!;
  arrivals.description = nodeDescription;
  graph.simulation!.nodes.find(({ id }) => id === arrivals.id)!.description = nodeDescription;
  const routing = graph.nodes.find(({ title }) => title === 'Route arrivals')!;
  routing.description = ' \n ';
  const connection = graph.edges.find(({ sourceNodeId }) => sourceNodeId === arrivals.id)!;
  connection.label = 'Check-in';
  connection.description = connectionDescription;
  const excluded = newNode(graph.diagram.id, {
    nodeType: 'note',
    title: 'Unpublished review note',
    description: 'Private text on a Chart node outside the publication.',
    x: 900,
    y: 430,
  });
  graph.nodes.push(excluded);
  const project = getStudioProject(graph)!;
  const [load, primary, reserve] = project.exploreControls!;
  const primaryTarget = primary.target;
  if (primaryTarget.kind !== 'edge-enabled')
    throw new Error('The redundancy example needs its primary route toggle.');
  graph.edges.find(({ id }) => id === primaryTarget.edgeId)!.label = 'Preferred connection';
  const staffingHelp = 'Compare checkout capacity at different staffing levels.';
  const reserveHelp = 'Internal reserve route notes.\nUse the base scenario.';
  reserve.help = reserveHelp;
  const staffing: StudioExploreControl = {
    id: crypto.randomUUID(),
    label: 'Staffing',
    help: staffingHelp,
    unit: 'workers',
    target: {
      kind: 'work-capacity',
      nodeId: graph.nodes.find(({ title }) => title === 'Primary path')!.id,
    },
    input: {
      kind: 'choice',
      initial: 2,
      options: [
        { label: 'One worker', value: 1 },
        { label: 'Two workers', value: 2 },
      ],
    },
  };
  project.exploreControls!.push(staffing);
  const step = (title: string, exploreControlIds?: string[]): StudioExplainStep => ({
    id: crypto.randomUUID(),
    title,
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    pauseForExperiment: true,
    ...(exploreControlIds === undefined ? {} : { exploreControlIds }),
  });
  const steps = [
    step('Try the routes', [reserve.id, primary.id, load.id, staffing.id]),
    step('Observe only', []),
    step('Inspect the model'),
  ];
  project.explainSteps = steps;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  const traffic = await auditAudienceTraffic(context, page);
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'explain-controls.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  await expect(
    page.locator('.studio-dock-charts').getByText(excluded.title, { exact: true }),
  ).toBeVisible();

  const dialog = await openExport(page);
  for (const { title } of steps)
    await dialog.getByRole('checkbox', { name: title, exact: true }).check();
  for (const { label } of [load, primary, staffing])
    await dialog.getByRole('checkbox', { name: label, exact: true }).check();
  const included = await review(dialog);
  const viewerSummary = 'Viewer controls · Offered load, Primary route, Staffing';
  const internalSummary = 'Internal controls · Reserve route';
  const viewerReview = included.getByText(viewerSummary, { exact: true }).locator('..');
  const internalReview = included.getByText(internalSummary, { exact: true }).locator('..');
  const values = (section: typeof viewerReview) => section.locator('dd > p:first-child > span');
  await expect(values(viewerReview).first()).toBeHidden();
  await expect(values(internalReview).first()).toBeHidden();
  await included.getByText(viewerSummary, { exact: true }).press('Enter');
  await included.getByText(internalSummary, { exact: true }).press('Enter');
  await expect(values(viewerReview).first()).toBeVisible();
  await expect(values(internalReview).first()).toBeVisible();
  await expect(values(viewerReview)).toHaveText([
    '3600 items/hour',
    'On',
    'Two workers (2 workers)',
  ]);
  await expect(values(internalReview)).toHaveText(['On']);
  await expect(viewerReview.getByText('Arrival rate · Arrivals', { exact: false })).toBeVisible();
  await expect(
    viewerReview.getByText(
      'Connection toggle · Preferred connection · Route arrivals → Primary path',
      {
        exact: false,
      },
    ),
  ).toBeVisible();
  await expect(
    viewerReview.getByText('Work capacity · Primary path', { exact: false }),
  ).toBeVisible();
  await expect(
    internalReview.getByText('Connection toggle · Route arrivals → Reserve path', { exact: false }),
  ).toBeVisible();
  const viewerTargetIds = await viewerReview.locator('dd code').allTextContents();
  const internalTargetIds = await internalReview.locator('dd code').allTextContents();
  await expect(viewerReview.getByText(staffingHelp, { exact: true })).toBeVisible();
  await expect(internalReview.getByText(reserveHelp, { exact: true })).toHaveJSProperty(
    'textContent',
    reserveHelp,
  );
  await expect(
    viewerReview.getByText('Range · 0 items/hour to 7200 items/hour · Increment 1800 items/hour'),
  ).toBeVisible();
  await expect(
    viewerReview.getByRole('list', { name: 'Staffing choices' }).getByRole('listitem'),
  ).toHaveText(['One worker (1 workers)', 'Two workers (2 workers)']);
  const reviewedAssumptions = included.getByText(assumptions, { exact: true });
  await expect(reviewedAssumptions).toBeHidden();
  await included.getByText('Model assumptions', { exact: true }).press('Enter');
  await expect(reviewedAssumptions).toBeVisible();
  const chartSummary = included.getByText('Included Chart content', { exact: true });
  const inventory = chartSummary.locator('..');
  const chartNodes = inventory.getByRole('list', { name: 'Included Chart nodes', exact: true });
  const chartConnections = inventory.getByRole('list', {
    name: 'Included Chart connections',
    exact: true,
  });
  await expect(chartNodes).toHaveCount(0);
  await chartSummary.press('Enter');
  await expect(chartNodes.getByText(routing.title, { exact: true })).toBeVisible();
  await expect(chartNodes.getByText(nodeDescription, { exact: true })).toBeVisible();
  await expect(
    chartConnections.getByText(`${connection.label} · ${arrivals.title} → ${routing.title}`, {
      exact: true,
    }),
  ).toBeVisible();
  await expect(chartConnections.getByText(connectionDescription, { exact: true })).toBeVisible();
  await expect(inventory.getByText(diagramDescription, { exact: true })).toHaveJSProperty(
    'textContent',
    diagramDescription,
  );
  await expect(inventory).not.toContainText(excluded.description!);
  await expect(inventory).not.toContainText(excluded.title);
  const reviewedChartTitles = await chartNodes.locator('li > strong').allTextContents();
  await included.getByText('Explain steps and Explore controls', { exact: true }).click();
  const stepDetails = (title: string) =>
    included.getByRole('listitem').filter({ has: page.getByText(title, { exact: true }) });
  await expect(stepDetails(steps[0].title)).toContainText(
    'Explore controls and readout · Primary route, Offered load, Staffing',
  );
  await expect(stepDetails(steps[0].title)).toContainText(
    'Retained as internal controls · Reserve route',
  );
  await expect(stepDetails(steps[1].title)).toContainText('No viewer Explore controls');
  await expect(stepDetails(steps[1].title)).toContainText(
    'Hidden in this step · Offered load, Primary route, Staffing',
  );
  await expect(stepDetails(steps[2].title)).toContainText(
    'Explore controls and readout · Offered load, Primary route, Staffing',
  );

  const { tab, player } = await preview(context, dialog, graph.diagram.name);
  await player.getByText('Model assumptions', { exact: true }).click();
  await expect(player.getByText(assumptions, { exact: true })).toBeVisible();
  const controls = player.getByRole('region', { name: 'Explore controls', exact: true });
  const headings = controls.getByRole('heading', { level: 3 });
  const readout = player.getByRole('region', { name: 'Charts Explore readout', exact: true });
  await expect(headings).toHaveText([load.label, primary.label, staffing.label]);
  await expect(controls.getByText(staffingHelp, { exact: true })).toBeVisible();
  await expect(controls.getByText(reserveHelp, { exact: true })).toHaveCount(0);
  const numeric = controls.getByRole('spinbutton', { name: 'Offered load value', exact: true });
  await expect(numeric).toHaveValue('3600');
  await expect(numeric).toHaveAttribute('min', '0');
  await expect(numeric).toHaveAttribute('max', '7200');
  await expect(numeric).toHaveAttribute('step', '1800');
  await expect(controls.getByRole('checkbox', { name: primary.label, exact: true })).toBeChecked();
  const choice = controls.getByRole('combobox', { name: staffing.label, exact: true });
  await expect(choice).toHaveValue('2');
  await button(player, 'Explain').click();
  const currentStep = player.getByRole('region', { name: 'Current Explain step', exact: true });
  const status = player.getByLabel('Playback status', { exact: true });
  const clock = player.getByText(/^Simulation /);
  await expect(currentStep.getByRole('heading')).toHaveText(steps[0].title);
  await expect(currentStep.getByText('Experiment paused', { exact: true })).toBeVisible();
  await expect(headings).toHaveText([primary.label, load.label, staffing.label]);
  await expect(readout).toContainText('Primary route: On');
  await expect(readout).not.toContainText('Reserve route:');
  await expect(status).toHaveText('Paused');
  await expect(clock).toHaveText('Simulation 0.000 s');
  await button(player, 'Play').click();
  await expect(status).toHaveText('Playing');
  await expect(clock).not.toHaveText('Simulation 0.000 s');
  await expect(readout).toContainText('Offered load: 3600 items/hour');
  await expect(readout).toContainText('Staffing: Two workers (2 workers)');
  await button(player, 'Pause').click();
  await expect(status).toHaveText('Paused');
  await choice.selectOption({ label: 'One worker' });
  await expect(readout).toContainText('Staffing: One worker (1 workers)');
  await controls.getByRole('checkbox', { name: primary.label, exact: true }).click();
  await expect(readout).toContainText('Primary route: Off');
  await button(player, 'Play').click();
  await expect(readout).toContainText('Last route: Route arrivals → Reserve path');
  await button(player, 'Pause').click();

  await button(player, 'Next step').click();
  await expect(currentStep.getByRole('heading')).toHaveText(steps[1].title);
  await expect(controls).toHaveCount(0);
  await expect(readout).toHaveCount(0);
  await expect(player.getByText(assumptions, { exact: true })).toBeVisible();
  await player
    .getByRole('combobox', { name: 'Explain step', exact: true })
    .selectOption({ label: steps[2].title });
  await expect(currentStep.getByRole('heading')).toHaveText(steps[2].title);
  await expect(headings).toHaveText([load.label, primary.label, staffing.label]);
  await expect(readout).toContainText('Primary route: Off');
  await expect(readout).not.toContainText('Reserve route:');
  await button(player, 'Reset').click();
  await expect(currentStep.getByRole('heading')).toHaveText(steps[0].title);
  await expect(currentStep.getByText('Experiment paused', { exact: true })).toBeVisible();
  await expect(status).toHaveText('Paused');
  await expect(clock).toHaveText('Simulation 0.000 s');
  await expect(readout).toContainText('Primary route: On');

  const downloading = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const archive = await readFile((await (await downloading).path())!);
  expect(await reviewedDigest(page)).toEqual({
    bytes: archive.length,
    hash: createHash('sha256').update(archive).digest('hex'),
  });
  const files = unzipSync(archive);
  const content = JSON.parse(
    new TextDecoder().decode(files['content.json']),
  ) as StudioPlayerContent;
  expect(content.graph.simulation?.description).toBe(assumptions);
  expect(content.graph.diagram.description).toBe(diagramDescription);
  expect(content.graph.nodes.find(({ title }) => title === arrivals.title)?.description).toBe(
    nodeDescription,
  );
  expect(content.graph.edges.find(({ label }) => label === connection.label)?.description).toBe(
    connectionDescription,
  );
  expect(content.graph.nodes.some(({ title }) => title === excluded.title)).toBe(false);
  expect(reviewedChartTitles).toEqual(content.graph.nodes.map(({ title }) => title));
  const packed = getStudioProject(content.graph)!;
  expect(packed.scenes).toEqual([]);
  const [packedLoad, packedPrimary, packedReserve, packedStaffing] = packed.exploreControls!;
  expect(packedReserve.help).toBe(reserveHelp);
  expect(packedStaffing.help).toBe(staffingHelp);
  expect(packedStaffing.input).toEqual(staffing.input);
  const targetId = ({ target }: StudioExploreControl) =>
    target.kind === 'edge-enabled' ? target.edgeId : target.nodeId;
  expect(viewerTargetIds).toEqual([packedLoad, packedPrimary, packedStaffing].map(targetId));
  expect(internalTargetIds).toEqual([targetId(packedReserve)]);
  expect(packed.exploreControls!.map(({ input }) => input.initial)).toEqual([3600, true, true, 2]);
  expect(content.exposedControlIds).toEqual([packedLoad.id, packedPrimary.id, packedStaffing.id]);
  expect(packed.explainSteps?.map(({ exploreControlIds }) => exploreControlIds)).toEqual([
    [packedReserve.id, packedPrimary.id, packedLoad.id, packedStaffing.id],
    [],
    undefined,
  ]);
  await tab.close();
  expect(traffic.writes).toEqual([]);
});

test('discloses the saved model descriptions and scenario overrides in the Player ZIP', async ({
  page,
}) => {
  const graph = createStudioExploreExample('queue');
  const project = getStudioProject(graph)!;
  project.scenes.push({ id: crypto.randomUUID(), name: 'Published Score scene', frameCount: 60 });
  const model = graph.simulation!;
  const subprocess = {
    id: crypto.randomUUID(),
    name: 'Staging',
    description: 'Subprocess review text.\n  Indented operating note.',
  };
  const source = model.nodes.find(({ type }) => type === 'source')!;
  const mirrored = model.nodes.find(({ type }) => type === 'work')!;
  const chartSource = graph.nodes.find(({ id }) => id === source.id)!;
  const chartMirror = graph.nodes.find(({ id }) => id === mirrored.id)!;
  source.processId = subprocess.id;
  source.description = chartSource.description = 'Source node description.';
  mirrored.description = chartMirror.description = 'Shared Chart and model description.';
  model.processes = [subprocess];
  const scenario = {
    id: 'public-staffing',
    name: 'Public staffing',
    description: 'Scenario description.\n  Keep this indentation.',
    overrides: {
      processes: {
        [subprocess.id]: { name: 'Staging override', description: 'Scenario subprocess text.' },
      },
      nodes: {
        [source.id]: { description: 'Scenario node text.\n  With indentation.' },
        [mirrored.id]: { description: null },
      },
    },
  };
  const excluded = {
    id: 'private-staffing',
    name: 'Private staffing',
    description: 'Unpublished private scenario description.',
    overrides: {
      processes: { [subprocess.id]: { description: 'Unpublished subprocess override.' } },
      nodes: { [source.id]: { description: 'Unpublished node override.' } },
    },
  };
  model.scenarios = [scenario, excluded];

  await openWorkspace(page);
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'model-description-review.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  const dialog = await openExport(page);
  await dialog
    .getByRole('combobox', { name: 'Start scenario', exact: true })
    .selectOption(scenario.id);
  const included = await review(dialog);
  const heading = included.getByText('Included model descriptions', { exact: true });
  await heading.press('Enter');
  const descriptions = included.locator('details[open]').filter({
    has: page.getByText('Included model descriptions', { exact: true }),
  });
  await expect(descriptions.locator('dt')).toHaveText([
    `Subprocess · ${subprocess.name}`,
    `Scenario · ${scenario.name}`,
    `Scenario · ${scenario.name} · Subprocess override · Staging override`,
    `Scenario · ${scenario.name} · Model node override · ${source.name}`,
    `Scenario · ${scenario.name} · Model node override · ${mirrored.name}`,
  ]);
  const values = [
    subprocess.description,
    scenario.description,
    scenario.overrides.processes[subprocess.id].description,
    scenario.overrides.nodes[source.id].description!,
    'Clears the description',
  ];
  for (const [index, value] of values.entries()) {
    await expect(descriptions.locator('dd').nth(index)).toHaveJSProperty('textContent', value);
  }
  await expect(descriptions).not.toContainText(chartMirror.description);
  await expect(descriptions).not.toContainText(chartSource.description);
  await expect(descriptions).not.toContainText(/Unpublished/);
  const chartContent = included.getByText('Included Chart content', { exact: true });
  await expect(chartContent).toBeVisible();
  await chartContent.press('Enter');
  await expect(included.getByText(chartMirror.description, { exact: true })).toBeVisible();
  await expect(included.getByText(chartSource.description, { exact: true })).toBeVisible();
  await included.getByText('Model assumptions', { exact: true }).press('Enter');
  await expect(included.getByText(model.description!, { exact: true })).toBeVisible();

  const downloading = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const files = unzipSync(await readFile((await (await downloading).path())!));
  const content = JSON.parse(
    new TextDecoder().decode(files['content.json']),
  ) as StudioPlayerContent;
  const packed = content.graph.simulation!;
  expect(packed.processes).toEqual([subprocess]);
  expect(packed.nodes.find(({ id }) => id === source.id)?.description).toBe(source.description);
  expect(packed.scenarios).toEqual([scenario]);
  expect(content.graph.nodes.find(({ id }) => id === mirrored.id)?.description).toBe(
    chartMirror.description,
  );
});

test('reviews the exact routing of published scenarios and follows it in the audience Player', async ({
  context,
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { writes } = await auditAudienceTraffic(context, page);
  const graph = createStudioExploreExample('redundancy');
  const model = graph.simulation!;
  const router = model.nodes.find((node) => node.type === 'router')!;
  const reserve = model.nodes.find(({ name }) => name === 'Reserve path')!;
  const [primaryRule] = router.router.rules!;
  const primary = model.edges.find(({ id }) => id === primaryRule.edgeId)!;
  const fallback = model.edges.find(({ id }) => id === router.router.fallbackEdgeId)!;
  const [particle] = model.particleTypes;
  particle.attributes = { 'service-grade': 'express' };
  primaryRule.condition = {
    field: 'attribute',
    key: 'service-grade',
    operator: 'eq',
    value: 'express',
  };
  router.router.rules!.push({
    edgeId: fallback.id,
    condition: { field: 'queue', nodeId: reserve.id, operator: 'gte', value: 10 },
  });
  primary.weight = 2;
  primary.particleTypeIds = [particle.id];
  const scenario = {
    id: 'public-reserve',
    name: 'Public reserve',
    overrides: {
      nodes: {
        [router.id]: {
          router: {
            mode: 'weighted' as const,
            rules: [{ ...primaryRule, weight: 0 }],
          },
        },
      },
      edges: {
        [primary.id]: { weight: null, particleTypeIds: null },
        [fallback.id]: { travelSeconds: 0.6 },
      },
    },
  };
  model.scenarios = [scenario, { id: 'private-test', name: 'Private test', overrides: {} }];

  await openWorkspace(page);
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'published-routing.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  const dialog = await openExport(page);
  for (const name of ['Primary route', 'Reserve route'])
    await dialog.getByRole('checkbox', { name, exact: true }).check();
  await dialog
    .getByRole('combobox', { name: 'Start scenario', exact: true })
    .selectOption(scenario.id);
  const included = await review(dialog);
  const summary = included.getByText('Included model routing', { exact: true });
  await expect(summary).toBeVisible();
  await summary.press('Enter');
  const details = summary.locator('..');
  const selection = details.getByRole('combobox', { name: 'Routing scenario', exact: true });
  await expect(selection.getByRole('option')).toHaveText(['Base scenario', scenario.name]);
  const routerSummary = details.getByText(router.name, { exact: true });
  await routerSummary.press('Enter');
  const reviewedRouter = routerSummary.locator('..');
  await expect(reviewedRouter).toContainText('first-match');
  await expect(
    reviewedRouter.getByRole('list', { name: 'Routing rules' }).getByRole('listitem'),
  ).toHaveText([
    /Primary path.*Attribute "service-grade" = "express"/s,
    /Reserve path.*Queue for Reserve path ≥ 10/s,
  ]);
  const connections = reviewedRouter.getByRole('list', { name: 'Outgoing model connections' });
  await expect(connections.getByRole('listitem').first()).toContainText('Particle types · Item');
  await expect(connections.getByRole('listitem').first()).toContainText('Weight · 2');
  await expect(reviewedRouter).toContainText('Fallback · Reserve path');

  await selection.selectOption(scenario.id);
  await expect(reviewedRouter).toHaveAttribute('open');
  await expect(reviewedRouter).toContainText('weighted');
  await expect(
    reviewedRouter.getByRole('list', { name: 'Routing rules' }).getByRole('listitem'),
  ).toHaveText([/Primary path.*Attribute "service-grade" = "express".*Weight · 0/s]);
  await expect(connections.getByRole('listitem').first()).not.toContainText(
    /Particle types|Weight/,
  );
  await expect(connections.getByRole('listitem').last()).toContainText('Travel time · 0.6 s');
  await expect(reviewedRouter).toContainText('Fallback · Reserve path');
  expect(await details.evaluate((section) => section.scrollWidth - section.clientWidth)).toBe(0);

  const { tab, player } = await preview(context, dialog, graph.diagram.name);
  const scenarioControl = player.getByRole('combobox', { name: 'Scenario', exact: true });
  const readout = player.getByRole('region', { name: 'Charts Explore readout', exact: true });
  await expect(scenarioControl).toHaveValue(scenario.id);
  await button(player, 'Play').click();
  await expect(readout).toContainText('Last route: Reserve route');
  await button(player, 'Stop run').click();
  await scenarioControl.selectOption('');
  await button(player, 'Play').click();
  await expect(readout).toContainText('Last route: Primary route');
  const audience = await reviewedDigest(page);
  await tab.close();

  const downloading = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const bytes = await readFile((await (await downloading).path())!);
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(audience.hash);
  const files = unzipSync(bytes);
  const content = JSON.parse(
    new TextDecoder().decode(files['content.json']),
  ) as StudioPlayerContent;
  const packed = content.graph.simulation!;
  expect(packed.scenarios).toEqual([scenario]);
  expect(packed.nodes.find(({ id }) => id === router.id)).toEqual(router);
  expect(packed.edges.find(({ id }) => id === primary.id)).toEqual(primary);
  expect(writes).toEqual([]);
});

test('reviews published arrivals and capacity and plays the matching model scenario', async ({
  context,
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { writes } = await auditAudienceTraffic(context, page);
  const graph = createStudioExploreExample('queue');
  const model = graph.simulation!;
  const source = model.nodes.find((node) => node.type === 'source')!;
  const desk = model.nodes.find((node) => node.type === 'work')!;
  const staff = {
    id: 'checkout-staff',
    name: 'Checkout staff',
    capacity: 2,
    unit: 'staff',
    scaling: { maxCapacity: 4, utilizationAbove: 0.65, startupSeconds: 2 },
  };
  model.resources = [staff];
  Object.assign(source.source, {
    ratePerHour: 1200,
    burst: 1,
    maxCount: 8,
    startSeconds: 1,
    schedule: [{ startSeconds: 0, endSeconds: 10, repeatSeconds: 30 }],
  });
  desk.work.queueLimit = 6;
  desk.work.resourceRequirements = [{ resourceId: staff.id, units: 1 }];
  const published = {
    id: 'evening-shift',
    name: 'Evening shift',
    demandMultiplier: 2,
    overrides: {
      nodes: {
        [source.id]: { source: { ratePerHour: 5400 } },
        [desk.id]: {
          work: {
            capacity: 3,
            processingSeconds: 0.6,
            queueLimit: null,
            queueDiscipline: 'priority' as const,
            resourceRequirements: [{ resourceId: staff.id, units: 2 }],
          },
        },
      },
      resources: { [staff.id]: { name: 'Evening staff', capacity: 3 } },
    },
  };
  model.scenarios = [published, { id: 'private-shift', name: 'Private shift', overrides: {} }];
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'published-capacity.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  const dialog = await openExport(page);
  // The unselected Offered load control still initializes the captured model.
  await dialog.getByRole('checkbox', { name: 'Staffing', exact: true }).check();
  await dialog.getByRole('spinbutton', { name: 'Duration (seconds)', exact: true }).fill('3');
  await dialog
    .getByRole('combobox', { name: 'Start scenario', exact: true })
    .selectOption(published.id);
  const reviewRegion = await review(dialog);
  const summary = reviewRegion.getByText('Included arrivals and capacity', { exact: true });
  await expect(summary).toBeVisible();
  await summary.press('Enter');
  const capacityReview = summary.locator('..');
  const scenario = capacityReview.getByRole('combobox', { name: 'Capacity scenario', exact: true });
  await expect(scenario.getByRole('option')).toHaveText(['Base scenario', published.name]);

  async function settings(label: string) {
    const heading = capacityReview.getByText(label, { exact: true });
    await heading.press('Enter');
    return heading.locator('..');
  }
  const arrivals = await settings(`Arrivals · ${source.name}`);
  const work = await settings(`Work · ${desk.name}`);
  const resource = await settings(`Resource · ${staff.name}`);
  const value = (section: typeof capacityReview, label: string) =>
    section.getByText(label, { exact: true }).locator('xpath=following-sibling::dd[1]');
  await expect(value(arrivals, 'Arrival rate')).toHaveText('1200 items/hour');
  await expect(value(arrivals, 'Explore starting rate')).toHaveText(
    'Offered load · 3600 items/hour',
  );
  await expect(value(arrivals, 'Opening hours')).toHaveText('0–10 s · Repeats every 30 s');
  await expect(value(work, 'Work capacity')).toHaveText('1');
  await expect(value(work, 'Explore starting capacity')).toHaveText('Staffing · 1 worker (1)');
  await expect(value(work, 'Queue limit')).toHaveText('6');
  await expect(value(work, 'Required resources')).toHaveText('Checkout staff · 1 staff');
  await expect(value(resource, 'Resource capacity')).toHaveText('2 staff');
  await expect(value(resource, 'Automatic scaling').getByRole('listitem')).toHaveText([
    'Maximum capacity · 4',
    'Scale up above 65% utilization',
    'Startup delay · 2 s',
  ]);

  await scenario.selectOption(published.id);
  await expect(capacityReview.getByText('Demand multiplier · 2×', { exact: true })).toBeVisible();
  await expect(value(arrivals, 'Arrival rate')).toHaveText('10800 items/hour');
  await expect(value(arrivals, 'Initial burst')).toHaveText('2');
  await expect(value(arrivals, 'Maximum arrivals')).toHaveText('16');
  await expect(value(work, 'Work capacity')).toHaveText('3');
  await expect(value(work, 'Base processing time')).toHaveText('0.6 s');
  await expect(value(work, 'Queue order')).toHaveText('Priority');
  await expect(value(work, 'Queue limit')).toHaveText('Unlimited');
  await expect(value(work, 'Required resources')).toHaveText('Evening staff · 2 staff');
  const eveningResource = capacityReview
    .getByText('Resource · Evening staff', { exact: true })
    .locator('..');
  await expect(value(eveningResource, 'Resource capacity')).toBeVisible();
  await expect(value(eveningResource, 'Resource capacity')).toHaveText('3 staff');
  expect(
    await capacityReview.evaluate((section) => section.scrollWidth - section.clientWidth),
  ).toBe(0);

  const { tab, player } = await preview(context, dialog, graph.diagram.name);
  const viewerScenario = player.getByRole('combobox', { name: 'Scenario', exact: true });
  const status = player.getByLabel('Playback status', { exact: true });
  const readout = player.getByRole('region', { name: 'Charts Explore readout', exact: true });
  await expect(viewerScenario).toHaveValue(published.id);
  await button(player, 'Play').click();
  await expect(status).toHaveText('Completed');
  await expect(readout).toContainText('Delivered: 2');
  await button(player, 'Stop run').click();
  await viewerScenario.selectOption('');
  await button(player, 'Play').click();
  await expect(status).toHaveText('Completed');
  await expect(readout).toContainText('Delivered: 0');
  const audience = await reviewedDigest(page);
  await tab.close();

  const downloading = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const bytes = await readFile((await (await downloading).path())!);
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(audience.hash);
  const files = unzipSync(bytes);
  const content = JSON.parse(
    new TextDecoder().decode(files['content.json']),
  ) as StudioPlayerContent;
  expect(content.graph.simulation?.scenarios).toEqual([published]);
  expect(content.graph.simulation?.resources).toEqual([staff]);
  expect(writes).toEqual([]);
});

test('reviews included infrastructure and follows its constraints in the audience Player', async ({
  context,
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { writes } = await auditAudienceTraffic(context, page);
  const generation = Array.from({ length: 101 }, (_, index) => ({
    startSeconds: 10 + index * 2,
    endSeconds: 11 + index * 2,
    powerKW: 2,
  }));
  const model: SimulationModel = {
    type: 'process-simulator',
    schemaVersion: 2,
    infrastructure: { schemaVersion: 1 },
    currency: 'SEK',
    particleTypes: [
      {
        id: 'item',
        name: 'Item',
        color: '#2563eb',
        priority: 1,
        revenue: 0,
        complexity: { min: 1, max: 1 },
      },
    ],
    nodes: [
      {
        id: 'arrivals',
        name: 'Arrivals',
        type: 'source',
        source: { particleTypeId: 'item', burst: 1, maxCount: 1 },
      },
      {
        id: 'compute',
        name: 'Compute request',
        type: 'work',
        work: {
          processingSeconds: 0,
          capacity: 1,
          infrastructure: {
            cpu: { resourceId: 'cpu', coreSeconds: 0.5, cores: 1 },
            memory: [
              { resourceId: 'ram', amountMiB: 64, scope: 'case' },
              { resourceId: 'ram', amountMiB: 16, scope: 'stage' },
            ],
          },
        },
      },
      {
        id: 'charge',
        name: 'Charge device',
        type: 'work',
        work: {
          processingSeconds: 0,
          capacity: 1,
          infrastructure: {
            energy: { resourceId: 'power', powerKW: 2, energyKWh: 0.0005 },
            releaseMemoryResourceIds: ['ram'],
          },
        },
      },
      {
        id: 'done',
        name: 'Delivered',
        type: 'outcome',
        outcome: { status: 'completed', revenue: false },
      },
    ],
    edges: [
      { id: 'receive', sourceNodeId: 'arrivals', targetNodeId: 'compute' },
      {
        id: 'transfer',
        sourceNodeId: 'compute',
        targetNodeId: 'charge',
        infrastructure: { transfer: { resourceId: 'link', bytes: 125000 } },
      },
      { id: 'send', sourceNodeId: 'charge', targetNodeId: 'done' },
    ],
    resources: [
      {
        id: 'cpu',
        name: 'Compute pool',
        capacity: 2,
        unit: 'cores',
        infrastructure: { kind: 'cpu', unit: 'cores' },
      },
      {
        id: 'ram',
        name: 'Request memory',
        capacity: 128,
        unit: 'MiB',
        infrastructure: { kind: 'memory', unit: 'MiB' },
      },
      {
        id: 'link',
        name: 'Transfer link',
        capacity: 8,
        unit: 'Mbps',
        infrastructure: { kind: 'bandwidth', unit: 'Mbps' },
      },
      {
        id: 'power',
        name: 'Power supply',
        capacity: 3,
        unit: 'kW',
        infrastructure: {
          kind: 'energy',
          unit: 'kW',
          generation,
          battery: {
            capacityKWh: 1,
            initialKWh: 0,
            maxChargeKW: 0.75,
            maxDischargeKW: 1.5,
            chargeEfficiency: 0.8,
            dischargeEfficiency: 0.9,
          },
        },
      },
    ],
    scenarios: [
      {
        id: 'grid-connected',
        name: 'Grid-connected',
        overrides: {
          nodes: { charge: { work: { infrastructure: { energy: { powerKW: 1.8 } } } } },
          resources: {
            power: { infrastructure: { generation: [], gridImportLimitKW: 1.5, battery: null } },
          },
        },
      },
      { id: 'private-infrastructure', name: 'Private infrastructure', overrides: {} },
    ],
    improvements: [],
    defaults: { durationSeconds: 4, seed: 42 },
  };
  const graph = createSimulationGraph('Reviewed infrastructure', model);
  graph.diagram.settings.studio = {
    ...emptyStudioProject(),
    scenes: [{ id: crypto.randomUUID(), name: 'Published flow', frameCount: 120 }],
  };
  await openWorkspace(page);
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'reviewed-infrastructure.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  const dialog = await openExport(page);
  await dialog.getByRole('spinbutton', { name: 'Duration (seconds)', exact: true }).fill('4');
  await dialog
    .getByRole('combobox', { name: 'Start scenario', exact: true })
    .selectOption('grid-connected');
  const included = await review(dialog);
  const heading = included.getByText('Included arrivals and capacity', { exact: true });
  await heading.press('Enter');
  const reviewRegion = heading.locator('..');
  const chooser = reviewRegion.getByRole('combobox', { name: 'Capacity scenario', exact: true });
  await expect(chooser.getByRole('option')).toHaveText(['Base scenario', 'Grid-connected']);
  const setting = (section: typeof included, label: string) =>
    section.getByText(label, { exact: true }).locator('xpath=following-sibling::dd[1]');
  async function openItem(label: string) {
    const item = reviewRegion.getByText(label, { exact: true });
    await item.press('Enter');
    return item.locator('..');
  }
  const compute = await openItem('Work · Compute request');
  await expect(setting(compute, 'CPU pool')).toHaveText('Compute pool');
  await expect(setting(compute, 'CPU work')).toHaveText('0.5 core-seconds');
  await expect(setting(compute, 'Reserved cores')).toHaveText('1');
  await expect(setting(compute, 'Memory reservations').getByRole('listitem')).toHaveText([
    'Request memory · 64 MiB · For the case',
    'Request memory · 16 MiB · During this Work step',
  ]);
  const charge = await openItem('Work · Charge device');
  await expect(setting(charge, 'Energy pool')).toHaveText('Power supply');
  await expect(setting(charge, 'Base energy per item')).toHaveText('0.0005 kWh');
  await expect(setting(charge, 'Requested power')).toHaveText('2 kW');
  await expect(setting(charge, 'Release case memory on completion')).toHaveText('Request memory');
  const link = await openItem('Resource · Transfer link');
  await expect(setting(link, 'Resource type')).toHaveText('Bandwidth');
  await expect(setting(link, 'Resource capacity')).toHaveText('8 Mbps');
  const power = await openItem('Resource · Power supply');
  await expect(setting(power, 'Grid import limit')).toHaveText('0 kW');
  await expect(setting(power, 'Battery capacity')).toHaveText('1 kWh');
  await expect(setting(power, 'Initially stored energy')).toHaveText('0 kWh');
  await expect(setting(power, 'Maximum charge rate')).toHaveText('0.75 kW');
  await expect(setting(power, 'Maximum discharge rate')).toHaveText('1.5 kW');
  await expect(setting(power, 'Charge efficiency')).toHaveText('80%');
  await expect(setting(power, 'Discharge efficiency')).toHaveText('90%');
  const windows = setting(power, 'Generation schedule');
  const generationPage = windows.getByRole('combobox', { name: 'Generation window page' });
  await expect(windows.getByRole('listitem')).toHaveCount(100);
  await generationPage.selectOption('1');
  await expect(windows.getByRole('listitem')).toHaveText(['210–211 s · 2 kW']);
  await chooser.selectOption('grid-connected');
  await expect(windows).toHaveText('None scheduled');
  await expect(setting(power, 'Grid import limit')).toHaveText('1.5 kW');
  await expect(setting(power, 'Battery')).toHaveText('No battery');
  await expect(setting(charge, 'Requested power')).toHaveText('1.8 kW');
  expect(await reviewRegion.evaluate((region) => region.scrollWidth - region.clientWidth)).toBe(0);

  const routing = included.getByText('Included model routing', { exact: true });
  await routing.press('Enter');
  await routing.locator('..').getByText('Compute request', { exact: true }).press('Enter');
  await expect(
    included.getByText('Transfer · 125000 bytes via Transfer link', { exact: true }),
  ).toBeVisible();

  const { tab, player } = await preview(context, dialog, graph.diagram.name);
  const scenario = player.getByRole('combobox', { name: 'Scenario', exact: true });
  const status = player.getByLabel('Playback status', { exact: true });
  const readout = player.getByRole('region', { name: 'Charts Explore readout', exact: true });
  await expect(scenario).toHaveValue('grid-connected');
  await button(player, 'Play').click();
  await expect(status).toHaveText('Completed');
  await expect(readout).toContainText('Delivered: 1');
  await button(player, 'Stop run').click();
  await scenario.selectOption('');
  await button(player, 'Play').click();
  await expect(status).toHaveText('Completed');
  await expect(readout).toContainText('Delivered: 0');
  const audience = await reviewedDigest(page);
  await tab.close();

  const downloading = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const bytes = await readFile((await (await downloading).path())!);
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(audience.hash);
  const files = unzipSync(bytes);
  const content = JSON.parse(
    new TextDecoder().decode(files['content.json']),
  ) as StudioPlayerContent;
  expect(content.graph.simulation?.resources).toEqual(graph.simulation?.resources);
  expect(content.graph.simulation?.scenarios).toEqual(graph.simulation?.scenarios.slice(0, 1));
  expect(writes).toEqual([]);
});

test('discloses packaged item defaults, outcome rules and enabled improvements before sharing', async ({
  context,
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { writes } = await auditAudienceTraffic(context, page);
  const model = createBasicModel({ particles: 1, processingSeconds: 0.4, revenue: 60 });
  Object.assign(model.particleTypes[0], {
    name: 'Order',
    shape: 'square',
    priority: 2,
    patienceSeconds: 12,
    complexity: { min: 1, max: 1.5 },
  });
  const outcome = model.nodes.find((node) => node.type === 'outcome')!;
  outcome.name = 'Accepted order';
  outcome.outcome.revenueOverride = 80;
  model.nodes.push({
    id: 'rejected',
    name: 'Rejected order',
    type: 'outcome',
    outcome: { status: 'rejected', revenue: false, revenueOverride: 12 },
  });
  model.edges.push({
    id: 'work-rejected',
    sourceNodeId: 'work',
    targetNodeId: 'rejected',
    weight: 0,
  });
  model.resources = [{ id: 'reserve-staff', name: 'Reserve staff', capacity: 1, unit: 'staff' }];
  model.improvements = [
    {
      id: 'inspection',
      name: 'Quality inspection',
      nodeId: 'work',
      enabled: false,
      investmentCost: 15,
      operatingCostPerHour: 6,
      processingTimeMultiplier: 0.5,
      resourceUnitsMultiplier: 0.75,
      capacityIncrease: 1,
      costMultiplier: 1.1,
      revenueMultiplier: 1.25,
      failureProbability: 1,
      failureNodeId: 'rejected',
    },
    {
      id: 'staffing',
      name: 'Reserve staffing',
      enabled: false,
      resourceId: 'reserve-staff',
      capacityIncrease: 2,
      investmentCost: 0,
    },
  ];
  model.scenarios = [
    {
      id: 'inspection-active',
      name: 'Inspection active',
      overrides: {
        nodes: {
          source: { name: 'Inspection orders' },
          work: { name: 'Final inspection' },
          outcome: { outcome: { revenueOverride: null } },
        },
        particleTypes: {
          'work-item': { name: 'Priority order', shape: null, priority: 5, patienceSeconds: null },
        },
        resources: { 'reserve-staff': { name: 'On-call staff' } },
        improvements: { inspection: { enabled: true, capacityIncrease: null } },
      },
    },
    {
      id: 'private-inspection',
      name: 'Private inspection',
      overrides: { improvements: { inspection: { name: 'Unpublished inspection' } } },
    },
  ];
  const graph = createSimulationGraph('Reviewed result rules', model);
  graph.diagram.settings.studio = {
    ...emptyStudioProject(),
    scenes: [{ id: crypto.randomUUID(), name: 'Published flow', frameCount: 60 }],
  };
  await openWorkspace(page);
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'reviewed-result-rules.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  const dialog = await openExport(page);
  await dialog.getByRole('spinbutton', { name: 'Duration (seconds)', exact: true }).fill('2');
  await dialog
    .getByRole('combobox', { name: 'Start scenario', exact: true })
    .selectOption('inspection-active');
  const included = await review(dialog);
  const heading = included.getByText('Included item types, outcomes and improvements', {
    exact: true,
  });
  await expect(heading).toBeVisible();
  await heading.press('Enter');
  const rules = heading.locator('..');
  const chooser = rules.getByRole('combobox', { name: 'Rules scenario', exact: true });
  await expect(chooser.getByRole('option')).toHaveText(['Base scenario', 'Inspection active']);
  const fields = (name: string) =>
    rules.locator('details').filter({ has: page.getByText(name, { exact: true }) });
  const value = (section: typeof rules, label: string) =>
    section.getByText(label, { exact: true }).locator('xpath=following-sibling::dd[1]');
  for (const label of [
    'Item type · Order',
    'Outcome · Accepted order',
    'Outcome · Rejected order',
    'Improvement · Quality inspection',
    'Improvement · Reserve staffing',
  ])
    await rules.getByText(label, { exact: true }).press('Enter');
  const item = fields('Item type · Order');
  await expect(value(item, 'Source nodes')).toHaveText('Arrivals');
  await expect(value(item, 'Shape')).toHaveText('square');
  await expect(value(item, 'Color')).toHaveText('#2563eb');
  await expect(value(item, 'Complexity')).toHaveText('1–1.5');
  await expect(value(item, 'Priority')).toHaveText('2');
  await expect(value(item, 'Queue patience')).toHaveText('12 s');
  await expect(value(item, 'Revenue per item')).toHaveText('60 SEK');
  const accepted = fields('Outcome · Accepted order');
  const rejected = fields('Outcome · Rejected order');
  await expect(value(accepted, 'Status')).toHaveText('completed');
  await expect(value(accepted, 'Revenue on completion')).toHaveText('80 SEK');
  await expect(value(rejected, 'Status')).toHaveText('rejected');
  await expect(value(rejected, 'Revenue on completion')).toHaveText('Disabled');
  await expect(value(rejected, 'Saved revenue override')).toHaveText('12 SEK');
  const improvement = fields('Improvement · Quality inspection');
  await expect(value(improvement, 'Activation')).toHaveText('Disabled');
  await expect(value(improvement, 'Target node')).toHaveText('Work');
  await expect(value(improvement, 'Capacity increase')).toHaveText('1');
  await expect(value(improvement, 'Processing time multiplier')).toHaveText('0.5×');
  await expect(value(improvement, 'Required resource units multiplier')).toHaveText('0.75×');
  await expect(value(improvement, 'Cost multiplier')).toHaveText('1.1×');
  await expect(value(improvement, 'Revenue multiplier')).toHaveText('1.25×');
  await expect(value(improvement, 'Investment cost')).toHaveText('15 SEK');
  await expect(value(improvement, 'Operating cost per hour')).toHaveText('6 SEK');
  await expect(value(improvement, 'Failure probability')).toHaveText('100%');
  await expect(value(improvement, 'Failure destination')).toHaveText('Rejected order');
  const staffing = fields('Improvement · Reserve staffing');
  await expect(value(staffing, 'Target resource')).toHaveText('Reserve staff');
  await expect(value(staffing, 'Capacity increase')).toHaveText('2');
  await expect(value(staffing, 'Investment cost')).toHaveText('0 SEK');

  await chooser.selectOption('inspection-active');
  const priorityItem = fields('Item type · Priority order');
  await expect(value(priorityItem, 'Source nodes')).toHaveText('Inspection orders');
  await expect(value(priorityItem, 'Shape')).toHaveText('circle');
  await expect(value(priorityItem, 'Priority')).toHaveText('5');
  await expect(value(priorityItem, 'Queue patience')).toHaveText('Unlimited');
  await expect(value(accepted, 'Revenue on completion')).toHaveText('Uses expected revenue');
  await expect(value(improvement, 'Activation')).toHaveText('Enabled');
  await expect(value(improvement, 'Target node')).toHaveText('Final inspection');
  await expect(value(improvement, 'Capacity increase')).toHaveCount(0);
  await expect(value(staffing, 'Target resource')).toHaveText('On-call staff');
  expect(await rules.evaluate((region) => region.scrollWidth - region.clientWidth)).toBe(0);

  const { tab, player } = await preview(context, dialog, graph.diagram.name);
  const scenario = player.getByRole('combobox', { name: 'Scenario', exact: true });
  const status = player.getByLabel('Playback status', { exact: true });
  const readout = player.getByRole('region', { name: 'Charts Explore readout', exact: true });
  await expect(scenario).toHaveValue('inspection-active');
  await button(player, 'Play').click();
  await expect(status).toHaveText('Completed');
  await expect(readout).toContainText('Delivered: 0');
  await expect(readout).toContainText('Failed deliveries: 1');
  await button(player, 'Stop run').click();
  await scenario.selectOption('');
  await button(player, 'Play').click();
  await expect(status).toHaveText('Completed');
  await expect(readout).toContainText('Delivered: 1');
  await expect(readout).toContainText('Failed deliveries: 0');
  const audience = await reviewedDigest(page);
  await tab.close();

  const downloading = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const bytes = await readFile((await (await downloading).path())!);
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(audience.hash);
  const files = unzipSync(bytes);
  const content = JSON.parse(
    new TextDecoder().decode(files['content.json']),
  ) as StudioPlayerContent;
  const packaged = content.graph.simulation!;
  expect(packaged.particleTypes).toEqual(graph.simulation?.particleTypes);
  expect(packaged.nodes.filter(({ type }) => type === 'outcome')).toEqual(
    graph.simulation?.nodes.filter(({ type }) => type === 'outcome'),
  );
  expect(packaged.improvements).toEqual(graph.simulation?.improvements);
  expect(packaged.scenarios).toEqual(graph.simulation?.scenarios.slice(0, 1));
  expect(writes).toEqual([]);
});

test('previews the complete included recordings before downloading the same original bytes', async ({
  context,
  page,
}) => {
  const { writes } = await auditAudienceTraffic(context, page);
  await openWorkspace(page);
  const graph = createStudioExploreExample('queue');
  const project = getStudioProject(graph)!;
  const [sceneId, hiddenSceneId, channelId, spriteId] = Array.from({ length: 4 }, () =>
    crypto.randomUUID(),
  );
  const audio = toneWav();
  const video = await readFile(new URL('../fixtures/studio/cast-original.webm', import.meta.url));
  const excluded = toneWav(200);
  const original = (buffer: Buffer, mime: 'audio/wav' | 'video/webm') => ({
    id: crypto.randomUUID(),
    formatVersion: 1 as const,
    encoding: 'base64' as const,
    byteLength: buffer.length,
    durationMs: 1000,
    data: buffer.toString('base64'),
    sha256: createHash('sha256').update(buffer).digest('hex'),
    ...(mime === 'audio/wav'
      ? { kind: 'audio' as const, mime }
      : { kind: 'video' as const, mime, widthPx: 160, heightPx: 96 }),
  });
  const recording = original(audio.buffer, 'audio/wav');
  const footage = original(video, 'video/webm');
  const hidden = original(excluded.buffer, 'audio/wav');
  const [recordingId, footageId, hiddenId] = Array.from({ length: 3 }, () => crypto.randomUUID());
  project.scenes.push(
    { id: sceneId, name: 'Published media', frameCount: 90 },
    { id: hiddenSceneId, name: 'Private recording', frameCount: 90 },
  );
  const start = { id: crypto.randomUUID(), sceneId, frame: 15, name: 'Media overlap' };
  project.markers = [start];
  project.channels.push({ id: channelId, sceneId, name: 'Video' });
  project.mediaAssets = [recording, footage, hidden];
  project.cast.push(
    {
      id: recordingId,
      name: 'Published recording',
      content: { kind: 'media', assetId: recording.id },
    },
    { id: footageId, name: 'Published footage', content: { kind: 'media', assetId: footage.id } },
    { id: hiddenId, name: 'Private take', content: { kind: 'media', assetId: hidden.id } },
  );
  project.sprites.push({
    id: spriteId,
    castId: footageId,
    name: 'Muted video clip',
    transform: { xPx: 10, yPx: 10, widthPx: 96, heightPx: 64, rotationRad: 0 },
    opacity: 1,
  });
  project.spans.push(
    {
      id: crypto.randomUUID(),
      channelId,
      spriteId,
      firstFrame: 15,
      endFrame: 21,
      mediaVolume: 0,
      sourceOffsetFrames: 12,
    },
    { id: crypto.randomUUID(), channelId, spriteId, firstFrame: 35, endFrame: 41 },
  );
  project.audioClips = [
    {
      id: crypto.randomUUID(),
      sceneId,
      castId: recordingId,
      name: 'Trimmed recording',
      offsetFrames: 5,
      firstFrame: 10,
      endFrame: 20,
      volume: 0.3,
    },
    {
      id: crypto.randomUUID(),
      sceneId,
      castId: recordingId,
      name: 'Silent later cue',
      firstFrame: 45,
      endFrame: 51,
      volume: 0,
    },
    {
      id: crypto.randomUUID(),
      sceneId: hiddenSceneId,
      castId: recordingId,
      name: 'Unpublished use of shared recording',
      firstFrame: 20,
      endFrame: 26,
      volume: 0.1,
    },
    {
      id: crypto.randomUUID(),
      sceneId: hiddenSceneId,
      castId: hiddenId,
      name: 'Private recording',
      firstFrame: 10,
      endFrame: 16,
      volume: 1,
    },
  ];
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'review-complete-recordings.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  const dialog = await openExport(page);
  await dialog
    .getByRole('combobox', { name: 'Score start', exact: true })
    .selectOption(`marker:${start.id}`);
  await dialog.getByLabel('Duration (seconds)', { exact: true }).fill('0.075');
  const included = await review(dialog);
  await included
    .getByText('Included audio and video originals (2)', { exact: true })
    .press('Enter');
  await expect(included.getByText(/The package includes the full original files/)).toBeVisible();
  await expect(included.getByText('Private take', { exact: true })).toHaveCount(0);
  await expect(included.locator('audio, video')).toHaveCount(0);

  const recordingDisclosure = included.getByText('Published recording · WAV audio · 1 s', {
    exact: true,
  });
  await recordingDisclosure.press('Enter');
  const clips = included.getByRole('list', { name: 'Score audio clips', exact: true });
  await expect(clips.getByRole('listitem')).toHaveCount(2);
  await expect(clips.getByText('Source frames 5–14 of 30', { exact: true })).toBeVisible();
  await expect(clips.getByText('Trimmed recording', { exact: true })).toBeVisible();
  await expect(
    clips.getByText('Published media · Frames 10–19 · Volume 30%', { exact: true }),
  ).toBeVisible();
  await expect(clips.getByText('Silent later cue', { exact: true })).toBeVisible();
  await expect(
    clips.getByText('Published media · Frames 45–50 · Volume 0%', { exact: true }),
  ).toBeVisible();
  await expect(
    included.getByText('Unpublished use of shared recording', { exact: true }),
  ).toHaveCount(0);
  const audioPreview = included.getByLabel('Included original · Published recording', {
    exact: true,
  });
  await expect(audioPreview).toHaveJSProperty('duration', 1);
  await expect(audioPreview).toHaveJSProperty('paused', true);
  expect(await reviewedMediaDigest(audioPreview)).toBe(recording.sha256);
  const audioUrl = await audioPreview.evaluate((element: HTMLAudioElement) => element.currentSrc);
  await recordingDisclosure.press('Enter');
  await expect(audioPreview).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(async (url) => {
        try {
          return (await fetch(url)).ok;
        } catch {
          return false;
        }
      }, audioUrl),
    )
    .toBe(false);

  const footageDisclosure = included.getByText(
    'Published footage · WebM video · 1 s · 160 × 96 px',
    { exact: true },
  );
  await footageDisclosure.press('Enter');
  const videoSpans = included.getByRole('list', { name: 'Score video spans', exact: true });
  await expect(videoSpans.getByRole('listitem')).toHaveCount(2);
  await expect(videoSpans.getByText('Source frames 12–17 of 30', { exact: true })).toBeVisible();
  await expect(
    videoSpans.getByText('Published media · Video · Frames 15–20 · Volume 0%', { exact: true }),
  ).toBeVisible();
  await expect(
    videoSpans.getByText('Published media · Video · Frames 35–40 · Volume 100%', { exact: true }),
  ).toBeVisible();
  const videoPreview = included.getByLabel('Included original · Published footage', {
    exact: true,
  });
  await expect(videoPreview).toHaveJSProperty('duration', 1);
  await expect(videoPreview).toHaveJSProperty('paused', true);
  expect(await reviewedMediaDigest(videoPreview)).toBe(footage.sha256);
  await videoPreview.evaluate((element: HTMLVideoElement) => {
    element.currentTime = 0.75;
  });
  await expect(videoPreview).toHaveJSProperty('currentTime', 0.75);

  const { tab, player } = await preview(context, dialog, graph.diagram.name);
  await button(player, 'Play').click();
  await expect(player.getByLabel('Playback status', { exact: true })).toHaveText('Completed');
  const film = player.getByRole('region', { name: 'Stage', exact: true }).locator('video');
  const sound = player.locator(':scope > audio');
  await expect(film).toHaveJSProperty('volume', 0);
  await expect(sound).toHaveJSProperty('volume', 0.3);
  await tab.close();

  const downloading = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const archive = await readFile((await (await downloading).path())!);
  expect(await reviewedDigest(page)).toEqual({
    bytes: archive.length,
    hash: createHash('sha256').update(archive).digest('hex'),
  });
  const files = unzipSync(archive);
  const content = JSON.parse(
    new TextDecoder().decode(files['content.json']),
  ) as StudioPlayerContent;
  const exported = getStudioProject(content.graph)!;
  expect(exported.mediaAssets).toEqual([recording, footage]);
  expect(exported.spans).toEqual(project.spans);
  expect(exported.audioClips).toEqual(project.audioClips.slice(0, 2));
  await expect(videoPreview).toHaveCount(0);
  expect(writes).toEqual([]);
});
