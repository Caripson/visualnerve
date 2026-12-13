import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { blankGraph, newNode, type Graph } from '../../src/model/types';
import { authored, exportStudio, unlockStudioWorkspace } from '../studio-e2e/fixtures';
import { openExport, review } from '../studio-e2e/player-preview-fixtures';
import { acknowledge } from './fixtures';

const staging = 'https://visualnerve.caripson.com';
const app = 'https://app.visualnerve.com';
const audience = 'https://studio-rollback-audience.test';
const oldEditorSha = '185249db1efef302de5131949bea5e5632d8b941f27499b7769485a25cdfa714';
const studioVaultName = 'visual-nerve-studio-dev-vault';
const audienceTypes: Record<string, string> = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  json: 'application/json',
};

const sha256 = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex');
const heading = (page: Page, name: string) =>
  page.getByRole('heading', { name, exact: true, level: 1 });
const picker = (page: Page) => page.getByLabel('Import file', { exact: true });
const saved = (page: Page) => page.getByRole('status').filter({ hasText: /^Saved$/ });

async function vaultRecordsDigest(page: Page) {
  const { count, records } = await page.evaluate(
    (name) =>
      new Promise<{ count: number; records: string }>((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onupgradeneeded = () => request.transaction!.abort();
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const read = db.transaction('records', 'readonly').objectStore('records').getAll();
          read.onerror = () => {
            db.close();
            reject(read.error);
          };
          read.onsuccess = () => {
            db.close();
            resolve({ count: read.result.length, records: JSON.stringify(read.result) });
          };
        };
      }),
    studioVaultName,
  );
  expect(count).toBeGreaterThan(0);
  return sha256(records);
}

async function exportOrdinary(page: Page): Promise<Graph> {
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export diagram', exact: true });
  await dialog.getByRole('combobox', { name: 'Export format' }).selectOption('json');
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  return JSON.parse(await readFile((await (await download).path())!, 'utf8')) as Graph;
}

test('opens Studio in the existing production vault and recovers it after rollback', async ({
  playwright,
  browserName,
}) => {
  const release = process.env.VN_STUDIO_APP_RELEASE_DIR;
  const previous = process.env.VN_STUDIO_APP_PREVIOUS_DIR;
  test.skip(!release || !previous, 'Requires both audited isolated app packages');
  const [oldEntry, newEntry] = await Promise.all([
    readFile(join(previous!, 'editor/app.js')),
    readFile(join(release!, 'editor/app.js')),
  ]);
  expect(sha256(oldEntry)).toBe(oldEditorSha);
  const releaseEditorSha = sha256(newEntry);
  expect(releaseEditorSha).not.toBe(oldEditorSha);
  const profile = await mkdtemp(join(tmpdir(), 'vn-studio-app-rollback-'));
  const externalRequests: string[] = [];
  let context: BrowserContext | undefined;
  async function openBuild(root: string, editorSha: string) {
    await context?.close();
    const restarted = await playwright[browserName].launchPersistentContext(profile, {
      serviceWorkers: 'block',
      viewport: { width: 1440, height: 980 },
    });
    context = restarted;
    restarted.setDefaultTimeout(12_000);
    await restarted.route(/^https?:\/\//, async (route) => {
      const { origin, pathname } = new URL(route.request().url());
      if (origin !== app || route.request().method() !== 'GET') {
        externalRequests.push(origin);
        return route.abort();
      }
      const file = pathname.slice(1) + (pathname.endsWith('/') ? 'index.html' : '');
      try {
        await route.fulfill({
          path: join(root, file),
          headers: { 'Cache-Control': 'no-store' },
        });
      } catch (cause) {
        if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause;
        await route.fulfill({ status: 404 });
      }
    });
    const page = restarted.pages()[0];
    const served = page.waitForResponse(`${app}/editor/app.js`);
    await page.goto(app);
    expect(sha256(await (await served).body())).toBe(editorSha);
    return page;
  }

  try {
    let page = await openBuild(previous!, oldEditorSha);
    const ordinary = blankGraph('Saved before Studio was available', 'process');
    ordinary.nodes.push(newNode(ordinary.diagram.id, { title: 'Existing Chart node' }));
    const password = randomBytes(24).toString('base64url');
    await page.getByLabel('New workspace password', { exact: true }).fill(password);
    await page.getByLabel('Confirm new password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Create encrypted workspace', exact: true }).click();
    await page.getByLabel('I have saved my recovery key in a protected location.').check();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await acknowledge(page);
    await picker(page).setInputFiles({
      name: 'original-graph.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(ordinary)),
    });
    await expect(heading(page, ordinary.diagram.name)).toBeVisible();
    await expect(saved(page)).toBeVisible();
    const original = await exportOrdinary(page);

    page = await openBuild(release!, releaseEditorSha);
    await unlockStudioWorkspace(page, password);
    await expect(heading(page, ordinary.diagram.name)).toBeVisible();
    const reopened = await exportOrdinary(page);
    expect(reopened.diagram.id).toBe(original.diagram.id);
    expect(reopened.nodes).toEqual(original.nodes);

    await page
      .getByRole('button', { name: /^New diagram\b/ })
      .first()
      .click();
    const create = page.getByRole('dialog', { name: 'New diagram', exact: true });
    await create.getByLabel('Template collection', { exact: true }).selectOption('studio');
    await create.getByRole('button', { name: /^Bouncing ball\b/ }).click();
    const studioName = 'Production Studio physics';
    await create.getByLabel('New diagram name', { exact: true }).fill(studioName);
    await create.getByRole('button', { name: 'Create diagram', exact: true }).click();
    await expect(heading(page, studioName)).toBeVisible();
    const project = await exportStudio(page);
    expect(authored(project).bodies).toHaveLength(2);

    await page.getByRole('combobox', { name: 'Stage sprite', exact: true }).selectOption({
      label: 'Ball',
    });
    const behavior = page.getByRole('region', { name: 'Sprite Behaviors for Ball', exact: true });
    await behavior
      .getByRole('combobox', { name: 'Saved Behavior', exact: true })
      .selectOption({ label: 'Floor contact' });
    await behavior.getByRole('button', { name: 'Review saved source', exact: true }).click();
    await behavior.getByRole('button', { name: 'Allow saved source', exact: true }).click();
    const controls = page.getByRole('region', { name: 'Score controls', exact: true });
    await controls.getByRole('button', { name: 'Play', exact: true }).click();
    const physics = page.getByRole('region', { name: 'Physics values', exact: true });
    await expect(physics.getByText(/^Hits [1-9]\d*$/)).toBeVisible();
    await controls.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(physics.getByText('Hits 0', { exact: true })).toBeVisible();

    page = await openBuild(previous!, oldEditorSha);
    await unlockStudioWorkspace(page, password);
    await page.getByRole('button', { name: ordinary.diagram.name, exact: true }).click();
    await expect(heading(page, ordinary.diagram.name)).toBeVisible();
    await page.getByRole('button', { name: 'Add node', exact: true }).click();
    await expect(saved(page)).toBeVisible();
    const edited = await exportOrdinary(page);
    expect(edited.nodes).toHaveLength(original.nodes.length + 1);

    page = await openBuild(release!, releaseEditorSha);
    await unlockStudioWorkspace(page, password);
    await expect(heading(page, ordinary.diagram.name)).toBeVisible();
    expect((await exportOrdinary(page)).nodes).toEqual(edited.nodes);
    await page.getByRole('button', { name: studioName, exact: true }).click();
    await expect(heading(page, studioName)).toBeVisible();
    const recovered = await exportStudio(page);
    expect(recovered.graph.diagram.id).toBe(project.graph.diagram.id);
    expect(authored(recovered)).toEqual(authored(project));
    expect(recovered.graph.nodes).toEqual(project.graph.nodes);
    expect(recovered.graph.edges).toEqual(project.graph.edges);
    expect(recovered.graph.diagram.settings.behaviors).toEqual(
      project.graph.diagram.settings.behaviors,
    );
    expect((await page.evaluate(() => indexedDB.databases())).map(({ name }) => name)).toEqual([
      'visual-nerve-vault',
    ]);
    expect(externalRequests).toEqual([]);
  } finally {
    try {
      await context?.close();
    } finally {
      await rm(profile, { recursive: true, force: true });
    }
  }
});

test('rolls back the staging editor to the archived b1b1c21 client and recovers Studio data', async ({
  browserName,
  playwright,
}, testInfo) => {
  const candidate = process.env.VN_STUDIO_ROLLBACK_CANDIDATE_DIR;
  const older = process.env.VN_STUDIO_ROLLBACK_OLDER_DIR;
  test.skip(
    !candidate || !older,
    'Requires the staged candidate and archived b1b1c21 static roots',
  );
  const [candidateEntry, oldEntry] = await Promise.all([
    readFile(join(candidate!, 'editor/app.js')),
    readFile(join(older!, 'editor/app.js')),
  ]);
  const candidateEditorSha = sha256(candidateEntry);
  expect(sha256(oldEntry)).toBe(oldEditorSha);
  expect(candidateEditorSha).not.toBe(oldEditorSha);

  const profile = await mkdtemp(join(tmpdir(), 'vn-studio-rollback-profile-'));
  let context: BrowserContext | undefined;
  let playerFiles: Record<string, Uint8Array> = {};
  const unexpectedRequests: string[] = [];
  async function start(shell: string) {
    await context?.close();
    context = undefined;
    const restarted = await playwright[browserName].launchPersistentContext(profile, {
      serviceWorkers: 'block',
      viewport: { width: 1440, height: 980 },
    });
    context = restarted;
    restarted.setDefaultTimeout(12_000);
    await restarted.route(/^https?:\/\//, async (route) => {
      const { origin, pathname } = new URL(route.request().url());
      const file = pathname.slice(1) + (pathname.endsWith('/') ? 'index.html' : '');
      if (route.request().method() !== 'GET' || (origin !== staging && origin !== audience)) {
        unexpectedRequests.push(route.request().url());
        return route.abort();
      }
      if (origin === audience) {
        const body = playerFiles[file];
        if (!body) return route.fulfill({ status: 404 });
        const contentType = audienceTypes[file.split('.').at(-1)!] ?? 'application/octet-stream';
        return route.fulfill({ contentType, body: Buffer.from(body) });
      }
      try {
        await route.fulfill({
          path: join(shell, file),
          headers: { 'Cache-Control': 'no-store' },
        });
      } catch (cause) {
        if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause;
        await route.fulfill({ status: 404 });
      }
    });
    return restarted;
  }

  try {
    let editor = await start(candidate!);
    let page = editor.pages()[0];
    const ordinary = blankGraph('Ordinary rollback diagram', 'process');
    const originalNode = newNode(ordinary.diagram.id, { title: 'Saved before rollback' });
    ordinary.nodes.push(originalNode);
    await page.goto(`${staging}/app/`);
    await acknowledge(page);
    await picker(page).setInputFiles({
      name: 'ordinary.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(ordinary)),
    });
    await expect(heading(page, ordinary.diagram.name)).toBeVisible();
    await expect(saved(page)).toBeVisible();
    const ordinaryBefore = await exportOrdinary(page);

    await page.goto(`${staging}/app/?studio=1`);
    const password = randomBytes(24).toString('base64url');
    await page.getByLabel('New workspace password', { exact: true }).fill(password);
    await page.getByLabel('Confirm new password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Create encrypted workspace', exact: true }).click();
    await page.getByLabel('I have saved my recovery key in a protected location.').check();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await acknowledge(page);
    await page
      .getByRole('button', { name: /^New diagram\b/ })
      .first()
      .click();
    const create = page.getByRole('dialog', { name: 'New diagram', exact: true });
    await create.getByLabel('Template collection', { exact: true }).selectOption('studio');
    await create.getByRole('button', { name: /^Bouncing ball\b/ }).click();
    const studioName = 'Studio rollback physics';
    await create.getByLabel('New diagram name', { exact: true }).fill(studioName);
    await create.getByRole('button', { name: 'Create diagram', exact: true }).click();
    await expect(heading(page, studioName)).toBeVisible();
    const project = await exportStudio(page);
    expect(authored(project).bodies).toHaveLength(2);
    const dialog = await openExport(page);
    await review(dialog);
    const download = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download Player package', exact: true }).click();
    const zip = await readFile((await (await download).path())!);
    playerFiles = unzipSync(zip);
    const manifest = JSON.parse(new TextDecoder().decode(playerFiles['manifest.json'])) as {
      runtime: { id: string };
    };
    const before = await vaultRecordsDigest(page);

    editor = await start(older!);
    page = editor.pages()[0];
    const servedOld = page.waitForResponse(`${staging}/editor/app.js`);
    await page.goto(`${staging}/app/?studio=1`);
    expect(sha256(await (await servedOld).body())).toBe(oldEditorSha);
    await expect(heading(page, ordinary.diagram.name)).toBeVisible();
    await expect(page.getByRole('region', { name: 'Studio', exact: true })).toHaveCount(0);
    await expect(page.getByText(studioName, { exact: true })).toHaveCount(0);
    await picker(page).setInputFiles({
      name: 'studio-project.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(project)),
    });
    await expect(page.getByText(/Import failed: Choose a Visual Nerve JSON export/)).toBeVisible();
    expect((await exportOrdinary(page)).nodes).toEqual(ordinaryBefore.nodes);
    await page.getByRole('button', { name: 'Add node', exact: true }).click();
    await expect(saved(page)).toBeVisible();
    const ordinaryEdited = await exportOrdinary(page);
    expect(ordinaryEdited.nodes).toHaveLength(ordinaryBefore.nodes.length + 1);
    expect(ordinaryEdited.nodes).toContainEqual(ordinaryBefore.nodes[0]);
    expect(await vaultRecordsDigest(page)).toBe(before);
    expect(
      await page.evaluate(async () => (await fetch('/player-runtime/index.html')).status),
    ).toBe(404);

    const standalone = await editor.newPage();
    await standalone.goto(audience);
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    await expect(player.getByRole('heading', { name: studioName, exact: true })).toBeVisible();
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    const play = player.getByRole('button', { name: 'Play', exact: true });
    await expect(play).toBeDisabled();
    await sources.getByText(/^Floor contact · v\d+$/).click();
    await sources.getByRole('button', { name: 'Allow Floor contact', exact: true }).click();
    await play.click();
    await expect(player.getByText(/^Hits [1-9]\d*$/)).toBeVisible();
    expect(await standalone.evaluate(() => indexedDB.databases())).toEqual([]);
    await standalone.close();

    editor = await start(candidate!);
    page = editor.pages()[0];
    await page.goto(`${staging}/app/`);
    await expect(heading(page, ordinary.diagram.name)).toBeVisible();
    expect((await exportOrdinary(page)).nodes).toEqual(ordinaryEdited.nodes);
    await page.goto(`${staging}/app/?studio=1`);
    await page.getByLabel('Workspace password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(heading(page, studioName)).toBeVisible();
    const recovered = await exportStudio(page);
    expect(recovered.graph.diagram.id).toBe(project.graph.diagram.id);
    expect(authored(recovered)).toEqual(authored(project));
    expect(recovered.graph.nodes).toEqual(project.graph.nodes);
    expect(recovered.graph.edges).toEqual(project.graph.edges);
    expect(unexpectedRequests).toEqual([]);
    await testInfo.attach('artifact-identities', {
      contentType: 'application/json',
      body: JSON.stringify({
        previousEditorSha256: oldEditorSha,
        candidateEditorSha256: candidateEditorSha,
        playerZipSha256: sha256(zip),
        playerRuntimeId: manifest.runtime.id,
      }),
    });
  } finally {
    try {
      await context?.close();
    } finally {
      await rm(profile, { recursive: true, force: true });
    }
  }
});
