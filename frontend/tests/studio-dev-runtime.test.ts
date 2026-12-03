import { webcrypto } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { mcpSetupNote } from '../src/integration/setup';
import type { StudioWorkerCommand } from '../src/simulation/protocol';

const studioUrl = 'http://127.0.0.1:5183/?studio=1';

function configure(dev: boolean, flag: string | undefined, url: string | undefined) {
  vi.resetModules();
  vi.stubEnv('DEV', dev);
  vi.stubEnv('VITE_VISUAL_NERVE_STUDIO_DEV', flag);
  vi.stubGlobal('location', url === undefined ? undefined : new URL(url));
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each([
  'http://localhost:5183/?studio=1',
  'http://127.0.0.1:6197/?studio=1',
  'https://[::1]:5183/?studio=1',
])('allows explicitly opted-in dev at %s', async (url) => {
  configure(true, '1', url);
  expect((await import('../src/studio/feature')).studioDevEnabled).toBe(true);
});

it.each([
  [false, '1', studioUrl],
  [true, undefined, studioUrl],
  [true, 'true', studioUrl],
  [true, '1', 'http://127.0.0.1:5183/'],
  [true, '1', 'http://localhost:5183/?studio=0'],
  [true, '1', 'http://localhost.example.test:5183/?studio=1'],
  [true, '1', 'http://192.168.0.2:5183/?studio=1'],
  [true, '1', 'https://visualnerve.caripson.com/app/?studio=1'],
  [true, '1', 'https://app.visualnerve.com/?studio=1'],
  [true, '1', 'ftp://localhost:5183/?studio=1'],
  [true, '1', undefined],
] as const)('leaves Studio off with dev=%s, flag=%s and URL %s', async (dev, flag, url) => {
  configure(dev, flag, url);
  expect((await import('../src/studio/feature')).studioDevEnabled).toBe(false);
});

it('opens and revokes an encrypted Studio vault independently of the ordinary workspace', async () => {
  configure(true, '1', studioUrl);
  vi.stubGlobal('crypto', webcrypto);
  const { database } = await import('../src/storage/database');
  const legacyValue = { key: 'isolation-probe', value: 'Ordinary workspace' };
  await database.settings.put(legacyValue);
  database.close();
  const open = vi.spyOn(indexedDB, 'open');
  const { vaultSession, workspaceStorage } = await import('../src/storage/runtime');
  try {
    expect(vaultSession).toBeDefined();
    expect(workspaceStorage.name).toBe('visual-nerve-studio-dev-vault');
    await vaultSession!.initialize();
    await expect(workspaceStorage.settings.get(legacyValue.key)).rejects.toMatchObject({
      code: 'WORKSPACE_LOCKED',
    });
    const password = 'Disposable Studio workspace password';
    await vaultSession!.setup(password);
    expect(await workspaceStorage.settings.get(legacyValue.key)).toBeUndefined();
    const studioValue = { key: legacyValue.key, value: 'Studio workspace' };
    await workspaceStorage.settings.put(studioValue);
    await vaultSession!.lock();
    await expect(workspaceStorage.settings.get(legacyValue.key)).rejects.toMatchObject({
      code: 'WORKSPACE_LOCKED',
    });
    await vaultSession!.unlock(password);
    expect(await workspaceStorage.settings.get(legacyValue.key)).toEqual(studioValue);
    expect(new Set(open.mock.calls.map(([name]) => name))).toEqual(
      new Set(['visual-nerve-studio-dev-vault']),
    );
    await database.open();
    expect(await database.settings.get(legacyValue.key)).toEqual(legacyValue);
    const { usesEncryptedWorkspace, isEncryptedWorkspaceSurface } =
      await import('../src/security/surface');
    expect(usesEncryptedWorkspace()).toBe(true);
    expect(isEncryptedWorkspaceSurface()).toBe(false);
  } finally {
    workspaceStorage.close();
    await vaultSession?.dispose();
    open.mockRestore();
    await database.delete();
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase('visual-nerve-studio-dev-vault');
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Studio vault fixture was left open.'));
    });
  }
});

it('links the MCP setup instructions to the opted-in Studio workspace on the same origin', () => {
  const instructions = mcpSetupNote(studioUrl, 'ws://127.0.0.1:47417/bridge', true, '?studio=1');
  expect(instructions).toContain(`Browser workspace: ${studioUrl}`);
  expect(instructions).toContain('Required bridge origin: --allowed-origin http://127.0.0.1:5183');
});

it('admits only captured Chart activations without writing the diagram', async () => {
  configure(true, '1', studioUrl);
  const { blankGraph, newNode } = await import('../src/model/types');
  const { WorkspaceDatabase } = await import('../src/storage/database');
  const { SimulationService } = await import('../src/simulation/service');
  const { emptyStudioProject } = await import('../src/studio/document');
  const commands: StudioWorkerCommand[] = [];
  vi.stubGlobal(
    'Worker',
    class {
      postMessage(command: StudioWorkerCommand) {
        commands.push(structuredClone(command));
      }
      terminate() {}
    },
  );
  const db = new WorkspaceDatabase(`studio-activation-runtime-${crypto.randomUUID()}`);
  const service = new SimulationService(db);
  try {
    await db.initialize();
    await db.settings.put({ key: 'storage-consent', value: true });
    const graph = blankGraph('Chart activation', 'flowchart');
    const source = newNode(graph.diagram.id);
    const unbound = newNode(graph.diagram.id);
    graph.nodes = [source, unbound];
    const sceneId = crypto.randomUUID();
    const markerId = crypto.randomUUID();
    graph.diagram.settings.studio = {
      ...emptyStudioProject(),
      scenes: [{ id: sceneId, name: 'Intro', frameCount: 20 }],
      markers: [{ id: markerId, sceneId, frame: 4, name: 'Reveal' }],
      chartBindings: [
        {
          id: crypto.randomUUID(),
          nodeId: source.id,
          trigger: 'activate',
          action: { kind: 'goto', markerId },
        },
      ],
    };
    await db.diagrams.put(graph.diagram);
    await db.nodes.bulkPut(graph.nodes);
    const before = await db.graph(graph.diagram.id);
    const live = await service.startStudio(graph);

    await expect(
      service.controlStudio(graph.diagram.id, live.id, {
        kind: 'studio-input',
        intent: { kind: 'chart-activate', nodeId: unbound.id },
      }),
    ).rejects.toMatchObject({
      status: 422,
      message: expect.stringContaining('no Score activation binding'),
    });
    expect(commands.map(({ kind }) => kind)).toEqual(['studio-start']);

    const activate = {
      kind: 'studio-input',
      intent: { kind: 'chart-activate', nodeId: source.id },
    } as const;
    await service.controlStudio(graph.diagram.id, live.id, activate);
    expect(commands.at(-1)).toEqual(activate);
    expect(await db.graph(graph.diagram.id)).toEqual(before);
  } finally {
    service.dispose();
    await db.delete();
  }
});
