import { createHash, webcrypto } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { VaultCrypto } from '../src/security/vault-crypto';
import { VaultLogicalRecordCodec } from '../src/security/vault-logical-record';
import { VaultSession } from '../src/security/vault-session';
import { VaultRecordStorage } from '../src/security/vault-storage';
import { EncryptedWorkspaceDatabase } from '../src/storage/encrypted-database';
import { migrateWorkspace } from '../src/storage/migration';
import { Repository } from '../src/storage/repository';
import { studioCastCollectionsPreference } from '../src/storage/studio-cast-collections-preference';
import { Workspace } from '../src/storage/workspace';
import { withStudioProject } from '../src/studio/authoring';
import type { StudioCastCollection } from '../src/studio/cast-collections';
import { emptyStudioProject, getStudioProject, type StudioAssetV1 } from '../src/studio/document';
import {
  drawStudioShape,
  enableStudioSpritePhysics,
  removeStudioPhysicsBody,
} from '../src/studio/physics-authoring';
import { upsertStudioPropertyBinding } from '../src/studio/property-binding-authoring';
import { decodeWorkspaceTransfer, encodeWorkspaceTransfer } from '../src/studio/transfer';

vi.mock(import('../src/studio/feature'), async (load) => ({
  ...(await load()),
  studioDevEnabled: true,
}));

const password = 'Cast collection storage test password';
const cipher = new VaultCrypto(webcrypto as unknown as Crypto);
const key = studioCastCollectionsPreference;
let vault: Awaited<ReturnType<VaultCrypto['createVault']>>;
let physical: VaultRecordStorage, session: VaultSession, db: EncryptedWorkspaceDatabase;
let repo: Repository, workspace: Workspace;

beforeAll(async () => {
  vault = await cipher.createVault(password);
});

beforeEach(async () => {
  vi.stubGlobal('crypto', webcrypto);
  physical = new VaultRecordStorage(`private-cast-collections-${crypto.randomUUID()}`);
  await physical.create(vault.header);
  session = new VaultSession(physical, cipher);
  await session.initialize();
  await session.unlock(password);
  db = new EncryptedWorkspaceDatabase(session, new VaultLogicalRecordCodec(cipher));
  repo = new Repository(db);
  workspace = new Workspace(repo);
  await db.settings.put({ key: 'storage-consent', value: true });
});

afterEach(async () => {
  workspace.stop();
  db.dispose();
  await session.dispose();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(physical.name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Encrypted fixture connection was not closed.'));
  });
  vi.unstubAllGlobals();
});

function collection(name: string, text = `Private artwork from ${name}`): StudioCastCollection {
  return {
    formatVersion: 1,
    id: crypto.randomUUID(),
    name,
    members: [
      {
        id: crypto.randomUUID(),
        name: 'Private title card',
        content: { kind: 'text', text },
      },
    ],
    assets: [],
    mediaAssets: [],
    behaviors: [],
    markers: [],
  };
}

async function physicalRecords() {
  const connection = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(physical.name);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<unknown[]>((resolve, reject) => {
      const request = connection.transaction('records').objectStore('records').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    connection.close();
  }
}

it('retains encrypted, personal collections after lock without exposing their setting to the bridge', async () => {
  const first = collection('Private team artwork');
  const second = collection('Storyboard cards');
  await Promise.all([
    workspace.updateStudioCastCollections((current) => [...current, first]),
    workspace.updateStudioCastCollections((current) => [...current, second]),
  ]);
  const records = JSON.stringify(await physicalRecords());
  expect(records).not.toContain(key);
  expect(records).not.toContain(first.name);
  expect(records).not.toContain(first.members[0].name);
  expect(records).not.toContain(first.id);
  expect(await repo.request('/settings')).toEqual([{ key: 'storage-consent', value: true }]);
  await expect(repo.request(`/settings/${key}`)).rejects.toMatchObject({ status: 404 });
  await expect(repo.request(`/settings/${key}`, 'PUT', { value: [] })).rejects.toMatchObject({
    status: 404,
  });
  await expect(repo.request('/workspace/export')).rejects.toMatchObject({ status: 422 });

  await session.lock();
  await expect(workspace.readStudioCastCollections()).rejects.toMatchObject({
    code: 'WORKSPACE_LOCKED',
  });
  await session.unlock(password);
  const reopened = await workspace.readStudioCastCollections();
  expect(reopened).toHaveLength(2);
  expect(reopened).toEqual(expect.arrayContaining([first, second]));
  await workspace.updateStudioCastCollections(() => []);
  expect(await db.settings.get(key)).toBeUndefined();
});

it('rejects invalid writes and changes from a locked attempt without altering the prior catalog', async () => {
  const first = collection('Design library');
  await workspace.updateStudioCastCollections(() => [first]);
  await expect(
    workspace.updateStudioCastCollections((current) => [...current, collection('DESIGN library')]),
  ).rejects.toMatchObject({ status: 409 });
  let locked: Promise<void> | undefined;
  await expect(
    workspace.updateStudioCastCollections((current) => {
      locked = session.lock();
      return [...current, collection('Did not save')];
    }),
  ).rejects.toMatchObject({ code: 'WORKSPACE_LOCKED' });
  await locked;
  await session.unlock(password);
  expect(await workspace.readStudioCastCollections()).toEqual([first]);
});

it('restores valid Studio backups atomically and preserves divergent copies with new IDs and names', async () => {
  const original = collection('Drawing kit');
  await workspace.updateStudioCastCollections(() => [original]);
  const backup = await db.backup();
  const transfer = encodeWorkspaceTransfer(backup);
  expect(transfer.format).toBe('visual-nerve-studio-workspace');
  await expect(repo.request('/workspace/import', 'POST', transfer)).rejects.toMatchObject({
    status: 422,
  });
  await repo.restore(decodeWorkspaceTransfer(transfer));
  expect(await workspace.readStudioCastCollections()).toEqual([original]);

  const incoming = { ...collection('DRAWING KIT', 'Updated source'), id: original.id };
  const settings = backup.settings.find((entry) => entry.key === key)!;
  settings.value = { formatVersion: 1, collections: [incoming] };
  await repo.restore(backup);
  const merged = await workspace.readStudioCastCollections();
  expect(merged).toHaveLength(2);
  expect(merged[0]).toEqual(original);
  expect(merged[1]).toEqual({ ...incoming, id: expect.any(String), name: 'DRAWING KIT (2)' });
  expect(merged[1].id).not.toBe(original.id);

  settings.value = { formatVersion: 1, collections: [{ ...incoming, approved: true }] };
  await expect(repo.restore(backup, 'replace')).rejects.toMatchObject({ status: 422 });
  expect(await workspace.readStudioCastCollections()).toEqual(merged);
});

it('keeps archive-only body identity consistent with unavailable live bindings through backup merge', async () => {
  const drawn = drawStudioShape(blankGraph('Archived physics binding'), 'rectangle', {
    xPx: 20,
    yPx: 30,
    widthPx: 60,
    heightPx: 40,
  });
  const withBody = enableStudioSpritePhysics(drawn.graph, drawn.spriteId);
  const bodyId = getStudioProject(withBody)!.bodies![0].id;
  const bindingId = crypto.randomUUID();
  const original = await repo.importGraph(
    upsertStudioPropertyBinding(withBody, {
      id: bindingId,
      spriteId: drawn.spriteId,
      source: { kind: 'body', bodyId, metric: 'xM' },
      min: 0,
      max: 1,
      target: { kind: 'opacity', from: 0, to: 1 },
    }),
  );
  await repo.history.create(original.diagram.id, {
    baseVersion: original.diagram.version,
    name: 'With physics body',
  });
  const removed = await repo.saveGraph(
    removeStudioPhysicsBody(original, bodyId),
    original.diagram.version,
  );
  const transfer = encodeWorkspaceTransfer(await db.backup());
  const [copy] = await repo.restore(
    decodeWorkspaceTransfer(JSON.parse(JSON.stringify(transfer))),
    'merge',
  );

  await session.lock();
  await session.unlock(password);
  expect(getStudioProject(await repo.getGraph(original.diagram.id))).toEqual(
    getStudioProject(removed),
  );
  const live = await repo.getGraph(copy.diagram.id);
  const current = getStudioProject(live)!;
  expect(current.bodies).toEqual([]);
  const [binding] = current.propertyBindings!;
  expect(binding.id).not.toBe(bindingId);
  const source = binding.source;
  expect(source).toMatchObject({ kind: 'body', bodyId: expect.any(String) });
  if (source.kind !== 'body') throw new Error('Expected the saved physics source.');
  expect(source.bodyId).not.toBe(bodyId);

  const [archived] = await repo.history.list(copy.diagram.id);
  const saved = getStudioProject((await repo.history.read(copy.diagram.id, archived.id)).graph)!;
  expect(saved.bodies?.map(({ id }) => id)).toEqual([source.bodyId]);
  expect(saved.propertyBindings).toEqual([binding]);
  expect(saved.sprites[0].bodyId).toBe(source.bodyId);

  const restored = await repo.history.restore(copy.diagram.id, archived.id, {
    baseVersion: live.diagram.version,
  });
  expect(getStudioProject(restored.graph)).toEqual(saved);
  expect(
    getStudioProject((await repo.history.read(copy.diagram.id, restored.safetySnapshot.id)).graph),
  ).toEqual(current);
});

it('treats a Cast-only workspace as existing work and validates catalog migration before replacement', async () => {
  const original = collection('Destination title cards');
  const incoming = collection('Source title cards');
  await workspace.updateStudioCastCollections(() => [original]);
  const backup = await db.backup();
  const setting = backup.settings.find((entry) => entry.key === key)!;
  setting.value = { formatVersion: 1, collections: [incoming] };
  await expect(migrateWorkspace(db, backup)).rejects.toMatchObject({
    code: 'MIGRATION_REPLACE_CONFIRMATION_REQUIRED',
  });
  expect(await workspace.readStudioCastCollections()).toEqual([original]);

  setting.value = { formatVersion: 2, collections: [incoming] };
  await expect(migrateWorkspace(db, backup, { replaceExisting: true })).rejects.toMatchObject({
    status: 422,
  });
  expect(await workspace.readStudioCastCollections()).toEqual([original]);

  setting.value = { formatVersion: 1, collections: [incoming] };
  await expect(migrateWorkspace(db, backup, { replaceExisting: true })).resolves.toMatchObject({
    status: 'verified',
  });
  expect(await workspace.readStudioCastCollections()).toEqual([incoming]);
});

it('verifies raster originals before writing an imported project, backup or migration', async () => {
  const data =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
  const bytes = Buffer.from(data, 'base64');
  const asset: StudioAssetV1 = {
    id: crypto.randomUUID(),
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    data,
    byteLength: bytes.length,
    widthPx: 1,
    heightPx: 1,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => ({ width: 1, height: 1, close: vi.fn() })),
  );
  const member = {
    id: crypto.randomUUID(),
    name: 'Original artwork',
    content: { kind: 'asset' as const, assetId: asset.id },
  };
  const graph = withStudioProject(blankGraph('Drawing'), {
    ...emptyStudioProject(),
    assets: [asset],
    cast: [member],
  });
  const saved = await repo.importGraph(graph);
  const catalog = { ...collection('Drawing kit'), assets: [asset], members: [member] };
  await workspace.updateStudioCastCollections(() => [catalog]);
  const backup = decodeWorkspaceTransfer(encodeWorkspaceTransfer(await db.backup()));

  const forged = structuredClone(saved);
  getStudioProject(forged)!.assets[0].widthPx = 2;
  const beforeWrite = vi.fn();
  await expect(repo.importGraph(forged, beforeWrite)).rejects.toMatchObject({ status: 422 });

  const invalidProjectBackup = structuredClone(backup);
  invalidProjectBackup.diagrams = [forged.diagram];
  await expect(repo.restore(invalidProjectBackup, 'replace', beforeWrite)).rejects.toMatchObject({
    status: 422,
  });
  await expect(
    migrateWorkspace(db, invalidProjectBackup, { replaceExisting: true, beforeWrite }),
  ).rejects.toMatchObject({ status: 422 });

  const invalidCatalogBackup = structuredClone(backup);
  invalidCatalogBackup.settings.find((entry) => entry.key === key)!.value = {
    formatVersion: 1,
    collections: [{ ...catalog, assets: [{ ...asset, sha256: '0'.repeat(64) }] }],
  };
  await expect(repo.restore(invalidCatalogBackup, 'replace', beforeWrite)).rejects.toMatchObject({
    status: 422,
  });
  await expect(
    migrateWorkspace(db, invalidCatalogBackup, { replaceExisting: true, beforeWrite }),
  ).rejects.toMatchObject({ status: 422 });
  expect(beforeWrite).not.toHaveBeenCalled();

  await session.lock();
  await session.unlock(password);
  expect(await repo.getGraph(saved.diagram.id)).toEqual(saved);
  expect(await workspace.readStudioCastCollections()).toEqual([catalog]);
});
