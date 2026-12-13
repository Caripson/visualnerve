import { expect, test, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { acknowledge } from './fixtures';

const publicURL = 'https://public-app.test:4340';
const publicApp = `${publicURL}/app/`;

async function saved(page: Page) {
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
}
async function createMap(page: Page, name: string) {
  await page.getByRole('button', { name: /New diagram/ }).click();
  await page.getByLabel('New diagram name').fill(name);
  await page.getByRole('button', { name: 'Mind Map', exact: false }).click();
  await page.getByRole('button', { name: 'Create diagram', exact: true }).click();
  await saved(page);
}

test('opens the compiled Studio staging preview in an independent encrypted workspace', async ({
  browser,
}, testInfo) => {
  test.skip(
    process.env.VITE_VISUAL_NERVE_STUDIO_PREVIEW !== '1',
    'Requires a Studio staging build',
  );
  const staging = 'https://visualnerve.caripson.com';
  const build = new URL('../../../public/', import.meta.url);
  const context = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: 'block' });
  try {
    const studioModules: string[] = [];
    // Serve the build locally while the browser sees the exact staging HTTPS origin.
    await context.route(`${staging}/**`, async (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname.startsWith('/editor/assets/StudioWorkspace-')) studioModules.push(pathname);
      const path = fileURLToPath(
        new URL(`.${pathname}${pathname.endsWith('/') ? 'index.html' : ''}`, build),
      );
      try {
        await route.fulfill({ path });
      } catch (cause) {
        if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause;
        await route.fulfill({ status: 404 });
      }
    });
    const page = await context.newPage();
    await page.goto(`${staging}/app/`);
    await acknowledge(page);
    await createMap(page, 'Ordinary staging diagram');
    await expect(page.getByRole('region', { name: 'Studio', exact: true })).toHaveCount(0);
    expect(studioModules).toEqual([]);

    await page.goto(staging);
    await page.getByRole('link', { name: 'Open the Studio preview' }).click();
    await expect(page).toHaveURL(`${staging}/app/?studio=1`);
    const password = randomBytes(24).toString('base64url');
    await page.getByLabel('New workspace password', { exact: true }).fill(password);
    expect(studioModules).toEqual([]);
    await page.getByLabel('Confirm new password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Create encrypted workspace', exact: true }).click();
    await page.getByLabel('I have saved my recovery key in a protected location.').check();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await acknowledge(page);
    await expect(page.getByText('Ordinary staging diagram', { exact: true })).toHaveCount(0);
    await expect.poll(() => studioModules.length).toBe(1);

    await page
      .getByRole('button', { name: /^New diagram\b/ })
      .first()
      .click();
    const create = page.getByRole('dialog', { name: 'New diagram', exact: true });
    await create.getByLabel('Template collection', { exact: true }).selectOption('studio');
    await create.getByRole('button', { name: /^Bouncing ball\b/ }).click();
    await create.getByLabel('New diagram name', { exact: true }).fill('Staging ball');
    await create.getByRole('button', { name: 'Create diagram', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Staging ball', exact: true })).toBeVisible();

    const site = page.getByRole('navigation', { name: 'Site', exact: true });
    const siteLinks = [
      ['Workspace', '/app/'],
      ['Guide', '/help/'],
      ['API reference', '/api/docs/'],
      ['Privacy', '/privacy/'],
      ['Johan Caripson · MPL-2.0', '/license/'],
      ['Report an issue on GitHub', 'https://github.com/Caripson/visualnerve/issues/new/choose'],
    ];
    await page.setViewportSize({ width: 1024, height: 900 });
    for (const [name, href] of siteLinks) {
      const link = site.getByRole('link', { name, exact: true });
      await expect(link).toHaveAttribute('href', href);
      await link.click({ trial: true });
    }
    await site.screenshot({ path: testInfo.outputPath('studio-site-navigation.png') });

    await page.setViewportSize({ width: 650, height: 900 });
    for (const name of ['Guide', 'Privacy', 'Report an issue on GitHub'])
      await site.getByRole('link', { name, exact: true }).click({ trial: true });
    const more = site.getByRole('button', { name: 'Site', exact: true });
    const overflow = site.locator('#workspace-site-more');
    await more.press('Enter');
    for (const name of ['Workspace', 'API reference', 'Johan Caripson · MPL-2.0'])
      await overflow.getByRole('link', { name, exact: true }).click({ trial: true });
    await more.press('Escape');
    await expect(more).toBeFocused();
    await expect(overflow).toBeHidden();
    await page.setViewportSize({ width: 1440, height: 900 });

    await page
      .getByRole('combobox', { name: 'Stage sprite', exact: true })
      .selectOption({ label: 'Ball' });
    const behavior = page.getByRole('region', { name: 'Sprite Behaviors for Ball', exact: true });
    await behavior
      .getByRole('combobox', { name: 'Saved Behavior', exact: true })
      .selectOption({ label: 'Floor contact' });
    await behavior.getByRole('button', { name: 'Review saved source', exact: true }).click();
    await behavior.getByRole('button', { name: 'Allow saved source', exact: true }).click();
    const score = page.getByRole('region', { name: 'Score controls', exact: true });
    const physics = page.getByRole('region', { name: 'Physics values', exact: true });
    await score.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(physics.getByText(/^Hits [1-9]\d*$/)).toBeVisible();
    await score.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(physics.getByText('Hits 0', { exact: true })).toBeVisible();
    await saved(page);
    expect(studioModules).toHaveLength(1);

    await page
      .getByRole('button', { name: 'Local only: storage and privacy', exact: true })
      .click();
    await page.getByText('Local connection details', { exact: true }).click();
    await page
      .getByLabel('Local bridge address', { exact: true })
      .fill('wss://127.0.0.1:4329/bridge');
    await page.getByRole('button', { name: 'Save connection', exact: true }).click();
    const access = page.getByLabel('MCP access', { exact: true });
    await expect(access).toHaveValue('off');
    await context.grantPermissions(['local-network-access'], { origin: staging });
    await access.selectOption('read');
    await expect(page.getByText('MCP connection: Connected', { exact: true })).toBeVisible();
    const bridge = 'https://127.0.0.1:4329';
    const diagrams = await context.request.get(`${bridge}/api/v1/diagrams`);
    expect(diagrams.ok()).toBe(true);
    const [{ id, name }] = await diagrams.json();
    expect(name).toBe('Staging ball');
    const path = `/diagrams/${id}/studio`;
    const rest = await context.request.get(`${bridge}/api/v1${path}`);
    expect(rest.ok()).toBe(true);
    const mcp = await context.request.post(`${bridge}/mcp`, {
      data: {
        jsonrpc: '2.0',
        id: 'staging-studio-read',
        method: 'tools/call',
        params: { name: 'visual_nerve_request', arguments: { path, method: 'GET' } },
      },
    });
    expect(mcp.ok()).toBe(true);
    expect((await mcp.json()).result.structuredContent).toMatchObject({
      status: 200,
      body: await rest.json(),
    });

    await page.goto(`${staging}/app/`);
    await expect(page.getByText('Ordinary staging diagram', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Staging ball', { exact: true })).toHaveCount(0);
    await page.goto(`${staging}/app/?studio=1`);
    await page.getByLabel('Workspace password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Staging ball', exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

async function workspace(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{
        version: number;
        settings: { key: string; value: unknown }[];
        diagrams: { id: string; name: string; type: string }[];
        nodes: {
          id: string;
          diagramId: string;
          title: string;
          parentId?: string;
          description: string;
          status?: string;
        }[];
        simulationModels: {
          diagramId: string;
          model: {
            type: string;
            schemaVersion: number;
            nodes: unknown[];
            particleTypes: unknown[];
          };
        }[];
      }>((resolve, reject) => {
        const request = indexedDB.open('visual-nerve-cache');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const result: any = { version: db.version };
          const names = ['settings', 'diagrams', 'nodes', 'simulationModels'];
          const transaction = db.transaction(names, 'readonly');
          for (const name of names) {
            const read = transaction.objectStore(name).getAll();
            read.onsuccess = () => {
              result[name] = read.result;
            };
          }
          transaction.oncomplete = () => {
            db.close();
            resolve(result);
          };
          transaction.onerror = () => {
            db.close();
            reject(transaction.error);
          };
        };
      }),
  );
}
function retained(data: Awaited<ReturnType<typeof workspace>>) {
  return {
    version: data.version,
    workspaceId: data.settings.find((setting) => setting.key === 'workspace-id')?.value,
    theme: data.settings.find((setting) => setting.key === 'theme')?.value,
    diagrams: data.diagrams.map(({ id, name, type }) => ({ id, name, type })),
    nodes: data.nodes.map(({ id, diagramId, title, parentId, description, status }) => ({
      id,
      diagramId,
      title,
      parentId,
      description,
      status,
    })),
  };
}

test('public home introduces the product without creating a workspace; its app CTA opens the editor', async ({
  browser,
}) => {
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  const editorRequests: string[] = [];
  context.on('request', (request) => {
    if (new URL(request.url()).pathname === '/editor/app.js') editorRequests.push(request.url());
  });
  try {
    await page.goto(publicURL);
    await expect(page.locator('#visual-nerve')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Your work stays in this browser' })).toHaveCount(
      0,
    );
    expect(
      await page.evaluate(async () => (await indexedDB.databases()).map((db) => db.name)),
    ).not.toContain('visual-nerve-cache');
    expect(
      await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length),
    ).toBe(0);
    expect(editorRequests).toEqual([]);
    await page.locator('a[href="/app/"]').first().click();
    await expect(page).toHaveURL(publicApp);
    const siteNavigation = page.getByRole('navigation', { name: 'Site', exact: true });
    for (const name of [
      'Workspace',
      'Guide',
      'API reference',
      'Privacy',
      'Johan Caripson · MPL-2.0',
      'Report an issue on GitHub',
    ]) {
      await expect(siteNavigation.getByRole('link', { name, exact: true })).toBeVisible();
    }
    await expect(
      page.getByRole('dialog', { name: 'Your work stays in this browser' }),
    ).toBeVisible();
    await acknowledge(page);
    await createMap(page, 'Opened from public home');
    expect((await workspace(page)).diagrams.map((diagram) => diagram.name)).toEqual([
      'Opened from public home',
    ]);
  } finally {
    await context.close();
  }
});

test('moving a real saved root workspace to /app/ retains identities, content, status and settings without reacceptance', async ({
  browser,
  request,
}) => {
  const editorResponse = await request.get('/app/');
  expect(editorResponse.ok()).toBe(true);
  const editorHTML = await editorResponse.text();
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  try {
    // Run the real editor at its former URL, using the same origin and actual native UI.
    // Non-navigation root fetches remain public, including the new worker's precache.
    await page.route(`${publicURL}/`, async (route) => {
      if (route.request().isNavigationRequest())
        await route.fulfill({ contentType: 'text/html', body: editorHTML });
      else await route.continue();
    });
    await page.goto(publicURL);
    await acknowledge(page);
    await createMap(page, 'Saved before the route move');
    await page.locator('.mindmap-root').dblclick();
    await page.getByLabel('Edit topic').fill('My existing root idea');
    await page.getByLabel('Edit topic').press('Enter');
    await page.getByLabel('Choose status', { exact: true }).click();
    await page.getByLabel('Selection status', { exact: true }).selectOption('done');
    await saved(page);
    await page
      .getByRole('button', { name: 'Local only: storage and privacy', exact: true })
      .click();
    await page.getByLabel('Theme', { exact: true }).selectOption('dark');
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await saved(page);
    const before = retained(await workspace(page));
    expect(before.nodes).toHaveLength(13);
    expect(before.workspaceId).toBeTruthy();
    expect(before.nodes.find((node) => node.title === 'My existing root idea')?.status).toBe(
      'done',
    );
    await page.unroute(`${publicURL}/`);
    await page.goto(publicURL);
    await expect(page.locator('#visual-nerve')).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.locator('a[href="/app/"]').first().click();
    await saved(page);
    await expect(page.getByRole('dialog', { name: 'Your work stays in this browser' })).toHaveCount(
      0,
    );
    await expect(
      page.getByRole('heading', { name: 'Saved before the route move', exact: true, level: 1 }),
    ).toBeVisible();
    await expect(page.locator('.mindmap-root')).toContainText('My existing root idea');
    await expect(page.locator('.mindmap-root')).toHaveAttribute('data-node-status', 'done');
    expect(retained(await workspace(page))).toEqual(before);
    await page.reload();
    await saved(page);
    expect(retained(await workspace(page))).toEqual(before);
  } finally {
    await context.close();
  }
});

test('accepted users can move between public home and all editor aliases offline without losing diagrams', async ({
  browser,
}) => {
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  try {
    await page.goto(publicApp);
    await acknowledge(page);
    await createMap(page, 'Offline workspace');
    const before = retained(await workspace(page));
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller)
        await new Promise<void>((resolve) =>
          navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
            once: true,
          }),
        );
    });
    await context.setOffline(true);
    await page.goto(publicURL);
    await expect(page.locator('#visual-nerve')).toHaveCount(0);
    await expect(page.locator('a[href="/app/"]').first()).toBeVisible();
    expect(
      await page.locator('h1').evaluate((element) => getComputedStyle(element).fontFamily),
    ).not.toBe('"Times New Roman"');
    for (const path of ['/app/', '/app', '/app/index.html']) {
      await page.goto(publicURL + path);
      await saved(page);
      await expect(
        page.getByRole('heading', { name: 'Offline workspace', exact: true, level: 1 }),
      ).toBeVisible();
      await expect(
        page.getByRole('dialog', { name: 'Your work stays in this browser' }),
      ).toHaveCount(0);
      expect(retained(await workspace(page))).toEqual(before);
    }
  } finally {
    await context.close();
  }
});

test('kiosk demo CTA waits for acceptance, creates the standard editable simulation and never duplicates on reload', async ({
  browser,
}) => {
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  try {
    await page.goto(publicURL);
    await page.getByRole('link', { name: 'Open the kiosk example', exact: true }).click();
    await expect(page).toHaveURL(`${publicApp}?demo=kiosk`);
    await expect(
      page.getByRole('dialog', { name: 'Your work stays in this browser' }),
    ).toBeVisible();
    expect((await workspace(page)).diagrams).toEqual([]);
    await acknowledge(page);
    await expect(page).toHaveURL(publicApp);
    await saved(page);
    await expect(
      page.getByRole('heading', { name: 'Kiosk package pickup', exact: true, level: 1 }),
    ).toBeVisible();
    const first = await workspace(page);
    expect(first.diagrams).toHaveLength(1);
    expect(first.diagrams[0].type).toBe('process-simulator');
    expect(first.simulationModels).toHaveLength(1);
    expect(first.simulationModels[0].model.type).toBe('process-simulator');
    expect(first.simulationModels[0].model.schemaVersion).toBe(1);
    expect(first.simulationModels[0].model.particleTypes).toHaveLength(2);
    await page.reload();
    await saved(page);
    expect((await workspace(page)).diagrams.map((diagram) => diagram.id)).toEqual([
      first.diagrams[0].id,
    ]);
    await page.goto(`${publicApp}?demo=kiosk&source=public-home#example`);
    await expect(page).toHaveURL(`${publicApp}?source=public-home#example`);
    await saved(page);
    const second = await workspace(page);
    expect(second.diagrams).toHaveLength(2);
    expect(new Set(second.diagrams.map((diagram) => diagram.id)).size).toBe(2);
    await page.reload();
    await saved(page);
    expect((await workspace(page)).diagrams.map((diagram) => diagram.id)).toEqual(
      second.diagrams.map((diagram) => diagram.id),
    );
  } finally {
    await context.close();
  }
});
