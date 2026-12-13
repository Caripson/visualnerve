import { webcrypto } from 'node:crypto';
import { beforeAll, expect, it, vi } from 'vitest';
import { bridgeSessionToken } from '../src/integration/session-token';
import { blankGraph } from '../src/model/types';
import { VaultCrypto } from '../src/security/vault-crypto';
import { VaultLogicalRecordCodec } from '../src/security/vault-logical-record';
import { VaultRecordStorage } from '../src/security/vault-storage';
import { VaultSession } from '../src/security/vault-session';
import { useEditor } from '../src/state/editor';
import type { WorkspaceBackup } from '../src/storage/database';
import { EncryptedWorkspaceDatabase } from '../src/storage/encrypted-database';
import { migrateWorkspace, verifyPendingMigration } from '../src/storage/migration';
import { WORKSPACE_MIGRATION_SETTING } from '../src/storage/migration-settings';
import { Repository } from '../src/storage/repository';
import { Workspace } from '../src/storage/workspace';

const password = 'Two independent encrypted workspace sessions';
const cipher = new VaultCrypto(webcrypto as unknown as Crypto);
const address = 'wss://localhost:9443/bridge';
let vault: Awaited<ReturnType<VaultCrypto['createVault']>>;

beforeAll(async () => {
  vault = await cipher.createVault(password);
});

it.each([
  { workflow: 'pending transfer observed', observePending: true, staleGrant: false, request: '' },
  { workflow: 'verified transfer observed', observePending: false, staleGrant: false, request: '' },
  {
    workflow: 'grant from stale Settings before adoption',
    observePending: true,
    staleGrant: true,
    request: '',
  },
  { workflow: 'stale content read', observePending: false, staleGrant: false, request: 'read' },
  { workflow: 'stale content write', observePending: false, staleGrant: false, request: 'write' },
  {
    workflow: 'transfer between content write admission and storage',
    observePending: false,
    staleGrant: false,
    request: 'in-flight',
  },
  {
    workflow: 'stale receipt authorization',
    observePending: false,
    staleGrant: false,
    request: 'receipt',
  },
  { workflow: 'stale workspace lock', observePending: false, staleGrant: false, request: 'lock' },
])('keeps the previous tab Off after $workflow', async (testCase) => {
  const { observePending, staleGrant, request } = testCase;
  vi.stubGlobal('crypto', webcrypto);
  const initialEditor = useEditor.getState();
  const name = `migration-bridge-${crypto.randomUUID()}`;
  const oldStorage = new VaultRecordStorage(name);
  const transferStorage = new VaultRecordStorage(name);
  const oldSession = new VaultSession(oldStorage, cipher);
  const transferSession = new VaultSession(transferStorage, cipher);
  const oldDb = new EncryptedWorkspaceDatabase(oldSession, new VaultLogicalRecordCodec(cipher));
  const transferDb = new EncryptedWorkspaceDatabase(
    transferSession,
    new VaultLogicalRecordCodec(cipher),
  );
  const repo = new Repository(oldDb);
  const previous = new Workspace(repo);
  try {
    await oldStorage.create(vault.header);
    for (const session of [oldSession, transferSession]) {
      await session.initialize();
      await session.unlock(password);
    }
    const workspaceId = crypto.randomUUID();
    await oldDb.settings.bulkPut([
      { key: 'workspace-id', value: workspaceId },
      { key: 'bridge-url', value: address },
      { key: 'storage-consent', value: true },
    ]);
    // Choose precisely when the sibling receives each committed storage state.
    vi.spyOn(EncryptedWorkspaceDatabase.prototype, 'subscribe').mockReturnValue(() => {});
    useEditor.getState().setGraph(null);
    const old = await repo.saveGraph(blankGraph('Previous diagram'), 0);
    const startupRefresh = vi.spyOn(previous, 'refresh');
    await previous.start();
    await previous.open(old.diagram.id);
    const refreshesBeforeGrant = startupRefresh.mock.calls.length;
    await previous.setPreference('mcp-access', 'write');
    await vi.waitFor(() =>
      expect(startupRefresh.mock.calls.length).toBeGreaterThan(refreshesBeforeGrant),
    );
    await Promise.all(startupRefresh.mock.results.map(({ value }) => value));
    startupRefresh.mockRestore();
    bridgeSessionToken().save(address, 'fixture-tab-token');
    expect(useEditor.getState()).toMatchObject({
      workspaceId,
      bridgeUrl: address,
      mcpAccess: 'write',
    });

    const { diagram } = blankGraph('Transferred diagram');
    const backup: WorkspaceBackup = {
      format: 'visual-nerve-workspace',
      formatVersion: 1,
      diagrams: [diagram],
      nodes: [],
      edges: [],
      owners: [],
      settings: [{ key: 'storage-consent', value: true }],
      templates: [],
    };
    const replaceWorkspace = async () => {
      await transferDb.settings.put({ key: 'mcp-access', value: 'off' });
      await migrateWorkspace(transferDb, backup, { replaceExisting: true });
    };

    if (observePending) {
      await transferDb.settings.put({ key: 'mcp-access', value: 'off' });
      const commit = transferStorage.commit.bind(transferStorage);
      let writes = 0;
      const interrupt = vi.spyOn(transferStorage, 'commit').mockImplementation(async (...args) => {
        if (++writes === 2) throw new Error('Verification was interrupted.');
        return commit(...args);
      });
      try {
        await expect(
          migrateWorkspace(transferDb, backup, { replaceExisting: true }),
        ).rejects.toThrow('Verification was interrupted.');
      } finally {
        interrupt.mockRestore();
      }
      expect((await transferDb.settings.get(WORKSPACE_MIGRATION_SETTING))?.value).toMatchObject({
        state: 'pending-verification',
      });
      await previous.refresh();
      expect(useEditor.getState().graph?.diagram.id).toBe(old.diagram.id);
      expect(useEditor.getState().mcpAccess).toBe('off');
      await previous.refresh();
      expect(useEditor.getState().mcpAccess).toBe('off');
      await verifyPendingMigration(transferDb);
      if (staleGrant) {
        expect(useEditor.getState().graph?.diagram.id).toBe(old.diagram.id);
        await expect(previous.setPreference('mcp-access', 'write')).rejects.toMatchObject({
          status: 409,
          message: expect.stringContaining('workspace changed'),
        });
        expect((await transferDb.settings.get('mcp-access'))?.value).toBe('off');
        expect(useEditor.getState().mcpAccess).toBe('off');
      }
    } else if (request !== 'in-flight') await replaceWorkspace();
    if (request) {
      const save = Repository.prototype.saveGraph;
      const duringWrite =
        request === 'in-flight'
          ? vi.spyOn(Repository.prototype, 'saveGraph').mockImplementationOnce(async function (
              this: Repository,
              ...args: Parameters<Repository['saveGraph']>
            ) {
              await replaceWorkspace();
              await transferDb.settings.put({ key: 'mcp-access', value: 'write' });
              return save.apply(this, args);
            })
          : undefined;
      if (!duringWrite) await transferDb.settings.put({ key: 'mcp-access', value: 'write' });
      expect(useEditor.getState().graph?.diagram.id).toBe(old.diagram.id);
      expect(useEditor.getState().mcpAccess).toBe('write');
      const staleWorkspace = {
        status: 403,
        message: expect.stringContaining('workspace changed'),
      };
      expect(await previous.external('/workspace/security', 'GET')).toMatchObject({
        state: 'unlocked',
      });
      if (request === 'receipt') {
        const operation = await oldDb.captureOperation();
        try {
          await expect(
            previous.authorizeExternal('/diagrams', 'GET', operation),
          ).rejects.toMatchObject(staleWorkspace);
        } finally {
          operation.dispose();
        }
      } else if (request === 'lock') {
        await expect(previous.external('/workspace/lock', 'POST')).rejects.toMatchObject(
          staleWorkspace,
        );
        expect(await previous.external('/workspace/security', 'GET')).toMatchObject({
          state: 'unlocked',
        });
      } else {
        const method = request === 'write' || duringWrite ? 'POST' : 'GET';
        const input = method === 'POST' ? { name: 'Stale content write' } : undefined;
        await expect(previous.external('/diagrams', method, input)).rejects.toMatchObject(
          staleWorkspace,
        );
      }
      if (duringWrite) {
        expect(duringWrite).toHaveBeenCalledOnce();
        duringWrite.mockRestore();
      }
      expect(useEditor.getState().mcpAccess).toBe('off');
      expect((await transferDb.diagrams.toArray()).map(({ id }) => id)).toEqual([diagram.id]);
    }
    await previous.refresh();
    expect(useEditor.getState()).toMatchObject({
      workspaceId,
      bridgeUrl: address,
      mcpAccess: 'off',
    });
    expect(useEditor.getState().diagrams.map(({ id }) => id)).toEqual([diagram.id]);
    expect(useEditor.getState().graph).toBeNull();
    if (staleGrant) {
      await previous.retryPreference('mcp-access');
      expect((await transferDb.settings.get('mcp-access'))?.value).toBe('off');
      expect(useEditor.getState().mcpAccess).toBe('off');
    }

    // This is the durable result of the transfer tab's new explicit grant.
    await transferDb.settings.put({ key: 'mcp-access', value: 'write' });
    await previous.refresh();
    expect(useEditor.getState().mcpAccess).toBe('off');
    expect(bridgeSessionToken().read(address)).toBe('fixture-tab-token');
    await previous.setPreference('mcp-access', 'write');
    await previous.refresh();
    expect(useEditor.getState()).toMatchObject({
      workspaceId,
      bridgeUrl: address,
      mcpAccess: 'write',
    });
    expect(await previous.external('/diagrams', 'GET')).toMatchObject([{ id: diagram.id }]);
  } finally {
    previous.stop();
    bridgeSessionToken().clear();
    useEditor.setState(initialEditor);
    vi.restoreAllMocks();
    oldDb.dispose();
    transferDb.dispose();
    await Promise.all([oldSession.dispose(), transferSession.dispose()]);
    await new Promise<void>((resolve, reject) => {
      const remove = indexedDB.deleteDatabase(name);
      remove.onsuccess = () => resolve();
      remove.onerror = () => reject(remove.error);
      remove.onblocked = () => reject(new Error('Encrypted bridge fixture remained open.'));
    });
    vi.unstubAllGlobals();
  }
});
