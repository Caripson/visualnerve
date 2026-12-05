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
  { workflow: 'pending transfer observed', observePending: true, staleGrant: false },
  { workflow: 'verified transfer observed', observePending: false, staleGrant: false },
  { workflow: 'grant from stale Settings before adoption', observePending: true, staleGrant: true },
])('keeps the previous tab Off after $workflow', async ({ observePending, staleGrant }) => {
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
    vi.spyOn(oldDb, 'subscribe').mockReturnValue(() => {});
    useEditor.getState().setGraph(null);
    const old = await repo.saveGraph(blankGraph('Previous diagram'), 0);
    await previous.start();
    await previous.open(old.diagram.id);
    await previous.setPreference('mcp-access', 'write');
    await previous.refresh();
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
    await transferDb.settings.put({ key: 'mcp-access', value: 'off' });

    if (observePending) {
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
    } else {
      await migrateWorkspace(transferDb, backup, { replaceExisting: true });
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
