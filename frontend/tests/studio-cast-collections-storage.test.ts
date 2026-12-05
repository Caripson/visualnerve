import { createHash, webcrypto } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { blankGraph, newEdge, newNode } from '../src/model/types';
import { VaultCrypto } from '../src/security/vault-crypto';
import { VaultLogicalRecordCodec } from '../src/security/vault-logical-record';
import { VaultSession } from '../src/security/vault-session';
import { VaultRecordStorage } from '../src/security/vault-storage';
import { createSimulationGraph } from '../src/simulation/document';
import { createBasicModel } from '../src/simulation/examples';
import { EncryptedWorkspaceDatabase } from '../src/storage/encrypted-database';
import { migrateWorkspace, verifyPendingMigration } from '../src/storage/migration';
import { WORKSPACE_MIGRATION_SETTING } from '../src/storage/migration-settings';
import { Repository } from '../src/storage/repository';
import { studioCastCollectionsPreference } from '../src/storage/studio-cast-collections-preference';
import { Workspace } from '../src/storage/workspace';
import { withStudioProject } from '../src/studio/authoring';
import type { StudioCastCollection } from '../src/studio/cast-collections';
import { emptyStudioProject, getStudioProject, type StudioAssetV1 } from '../src/studio/document';
import { upsertStudioExplainStep } from '../src/studio/explain-step-authoring';
import {
  getStudioExploreTargetIssue,
  upsertStudioExploreControl,
} from '../src/studio/explore-controls';
import {
  drawStudioShape,
  enableStudioSpritePhysics,
  removeStudioPhysicsBody,
} from '../src/studio/physics-authoring';
import { upsertStudioPropertyBinding } from '../src/studio/property-binding-authoring';
import { hasStudioPropertyBindingSource } from '../src/studio/property-binding-definition';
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

async function readCollections(): Promise<StudioCastCollection[]> {
  return (await workspace.readStudioCastCollections()).collections;
}

async function updateCollections(
  change: (stored: StudioCastCollection[]) => StudioCastCollection[],
): Promise<StudioCastCollection[]> {
  const { workspaceIdentity } = await workspace.readStudioCastCollections();
  return workspace.updateStudioCastCollections(workspaceIdentity, change);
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
    updateCollections((current) => [...current, first]),
    updateCollections((current) => [...current, second]),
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
  const reopened = await readCollections();
  expect(reopened).toHaveLength(2);
  expect(reopened).toEqual(expect.arrayContaining([first, second]));
  await updateCollections(() => []);
  expect(await db.settings.get(key)).toBeUndefined();
});

it('rejects invalid writes and changes from a locked attempt without altering the prior catalog', async () => {
  const first = collection('Design library');
  await updateCollections(() => [first]);
  await expect(
    updateCollections((current) => [...current, collection('DESIGN library')]),
  ).rejects.toMatchObject({ status: 409 });
  let locked: Promise<void> | undefined;
  await expect(
    updateCollections((current) => {
      locked = session.lock();
      return [...current, collection('Did not save')];
    }),
  ).rejects.toMatchObject({ code: 'WORKSPACE_LOCKED' });
  await locked;
  await session.unlock(password);
  expect(await readCollections()).toEqual([first]);
});

it('restores valid Studio backups atomically and preserves divergent copies with new IDs and names', async () => {
  const original = collection('Drawing kit');
  await updateCollections(() => [original]);
  const backup = await db.backup();
  const transfer = encodeWorkspaceTransfer(backup);
  expect(transfer.format).toBe('visual-nerve-studio-workspace');
  await expect(repo.request('/workspace/import', 'POST', transfer)).rejects.toMatchObject({
    status: 422,
  });
  await repo.restore(decodeWorkspaceTransfer(transfer));
  expect(await readCollections()).toEqual([original]);

  const incoming = { ...collection('DRAWING KIT', 'Updated source'), id: original.id };
  const settings = backup.settings.find((entry) => entry.key === key)!;
  settings.value = { formatVersion: 1, collections: [incoming] };
  await repo.restore(backup);
  const merged = await readCollections();
  expect(merged).toHaveLength(2);
  expect(merged[0]).toEqual(original);
  expect(merged[1]).toEqual({ ...incoming, id: expect.any(String), name: 'DRAWING KIT (2)' });
  expect(merged[1].id).not.toBe(original.id);

  settings.value = { formatVersion: 1, collections: [{ ...incoming, approved: true }] };
  await expect(repo.restore(backup, 'replace')).rejects.toMatchObject({ status: 422 });
  expect(await readCollections()).toEqual(merged);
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

it.each(['copy', 'foreign identities', 'replace'] as const)(
  'keeps missing Work and Chart edge references consistent with history through an encrypted backup (%s)',
  async (operation) => {
    const process = createSimulationGraph('Work-linked artwork', createBasicModel());
    const model = process.simulation!;
    const workId = model.nodes.find(({ type }) => type === 'work')!.id;
    const routeId = model.edges.find(({ targetNodeId }) => targetNodeId === workId)!.id;
    const { graph, spriteId } = drawStudioShape(process, 'rectangle', {
      xPx: 15,
      yPx: 25,
      widthPx: 90,
      heightPx: 65,
    });
    const bound = upsertStudioPropertyBinding(graph, {
      id: crypto.randomUUID(),
      spriteId,
      source: { kind: 'work', nodeId: workId, metric: 'busy' },
      min: 0,
      max: 1,
      target: { kind: 'opacity', from: 0, to: 1 },
    });
    const configured = upsertStudioExploreControl(bound, {
      id: crypto.randomUUID(),
      label: 'Incoming route',
      help: '',
      unit: '',
      target: { kind: 'edge-enabled', edgeId: routeId },
      input: { kind: 'boolean', initial: true },
    });
    const explained = upsertStudioExplainStep(configured, {
      id: crypto.randomUUID(),
      title: 'The Work card and its connection',
      instruction: workId,
      nodeIds: [workId],
      edgeIds: [routeId],
      pauseForExperiment: false,
    });
    const original = await repo.importGraph(explained);
    await repo.history.create(original.diagram.id, {
      baseVersion: original.diagram.version,
      name: 'With Work',
    });
    const without = await repo.saveGraph(
      {
        ...original,
        nodes: original.nodes.filter(({ id }) => id !== workId),
        edges: original.edges.filter(
          ({ sourceNodeId, targetNodeId }) => sourceNodeId !== workId && targetNodeId !== workId,
        ),
      },
      original.diagram.version,
    );
    await repo.history.create(original.diagram.id, {
      baseVersion: without.diagram.version,
      name: 'Without Work',
    });

    const exportBytes = new TextEncoder().encode(
      JSON.stringify(encodeWorkspaceTransfer(await db.backup())),
    );
    const backup = await cipher.encryptBackup(vault.header, vault.keys, exportBytes);
    exportBytes.fill(0);
    let foreignId: string | undefined;
    if (operation === 'foreign identities') {
      await repo.removeDiagram(original.diagram.id);
      const unrelated = blankGraph('Another diagram');
      const foreign = newNode(unrelated.diagram.id, { id: workId, title: 'Unrelated card' });
      const peer = newNode(unrelated.diagram.id);
      unrelated.nodes.push(foreign, peer);
      unrelated.edges.push(newEdge(unrelated.diagram.id, peer.id, foreign.id, { id: routeId }));
      foreignId = (await repo.importGraph(unrelated)).diagram.id;
    }
    const decrypted = await cipher.decryptBackup(vault.keys, JSON.parse(JSON.stringify(backup)));
    const portable = decodeWorkspaceTransfer(JSON.parse(new TextDecoder().decode(decrypted)));
    decrypted.fill(0);
    const [imported] = await repo.restore(portable, operation === 'replace' ? 'replace' : 'merge');

    await session.lock();
    await session.unlock(password);
    const live = await repo.getGraph(imported.diagram.id);
    if (operation === 'copy') expect(live.diagram.id).not.toBe(original.diagram.id);
    else expect(live.diagram.id).toBe(original.diagram.id);
    const project = getStudioProject(live)!;
    const [binding] = project.propertyBindings!;
    const [control] = project.exploreControls!;
    const [step] = project.explainSteps!;
    const copiedWork = step.nodeIds[0];
    const copiedRoute = step.edgeIds[0];
    if (operation === 'replace') expect([copiedWork, copiedRoute]).toEqual([workId, routeId]);
    else {
      expect(copiedWork).not.toBe(workId);
      expect(copiedRoute).not.toBe(routeId);
    }
    expect(binding.source).toEqual({ kind: 'work', nodeId: copiedWork, metric: 'busy' });
    expect(control.target).toEqual({ kind: 'edge-enabled', edgeId: copiedRoute });
    expect(step.instruction).toBe(workId);
    expect(hasStudioPropertyBindingSource(binding.source, live.simulation, project.bodies)).toBe(
      false,
    );
    expect(getStudioExploreTargetIssue(live, control)).toContain('needs a simulation connection');

    const history = await repo.history.list(live.diagram.id);
    const before = history.find(({ name }) => name === 'With Work')!;
    const after = history.find(({ name }) => name === 'Without Work')!;
    const archived = (await repo.history.read(live.diagram.id, before.id)).graph;
    expect(archived.nodes.map(({ id }) => id)).toContain(copiedWork);
    expect(archived.edges.map(({ id }) => id)).toContain(copiedRoute);
    for (const snapshot of [before, after]) {
      const archive = getStudioProject(
        (await repo.history.read(live.diagram.id, snapshot.id)).graph,
      )!;
      expect(archive.propertyBindings).toEqual([binding]);
      expect(archive.exploreControls).toEqual([control]);
      expect(archive.explainSteps).toEqual([step]);
    }
    const restored = await repo.history.restore(live.diagram.id, before.id, {
      baseVersion: live.diagram.version,
    });
    const restoredProject = getStudioProject(restored.graph)!;
    expect(
      getStudioExploreTargetIssue(restored.graph, restoredProject.exploreControls![0]),
    ).toBeUndefined();
    expect(
      hasStudioPropertyBindingSource(
        binding.source,
        restored.graph.simulation,
        restoredProject.bodies,
      ),
    ).toBe(true);
    expect(
      getStudioProject(
        (await repo.history.read(live.diagram.id, restored.safetySnapshot.id)).graph,
      ),
    ).toEqual(project);
    if (foreignId) {
      const unrelated = await repo.getGraph(foreignId);
      expect(unrelated.nodes.find(({ id }) => id === workId)?.title).toBe('Unrelated card');
      expect(unrelated.edges.find(({ id }) => id === routeId)?.targetNodeId).toBe(workId);
    }
  },
);

it('treats a Cast-only workspace as existing work and validates catalog migration before replacement', async () => {
  const original = collection('Destination title cards');
  const incoming = collection('Source title cards');
  await updateCollections(() => [original]);
  const backup = await db.backup();
  const setting = backup.settings.find((entry) => entry.key === key)!;
  setting.value = { formatVersion: 1, collections: [incoming] };
  await expect(migrateWorkspace(db, backup)).rejects.toMatchObject({
    code: 'MIGRATION_REPLACE_CONFIRMATION_REQUIRED',
  });
  expect(await readCollections()).toEqual([original]);

  setting.value = { formatVersion: 2, collections: [incoming] };
  await expect(migrateWorkspace(db, backup, { replaceExisting: true })).rejects.toMatchObject({
    status: 422,
  });
  expect(await readCollections()).toEqual([original]);

  setting.value = { formatVersion: 1, collections: [incoming] };
  await expect(migrateWorkspace(db, backup, { replaceExisting: true })).resolves.toMatchObject({
    status: 'verified',
  });
  expect(await readCollections()).toEqual([incoming]);
});

it('blocks sibling Cast reads and writes during transfer and rejects a catalog captured before replacement', async () => {
  const workspaceId = crypto.randomUUID();
  await db.settings.put({ key: 'workspace-id', value: workspaceId });
  const graph = await repo.importGraph(blankGraph('Project with stable identity'));
  const original = collection('Original title cards');
  const incoming = collection('Transferred title cards');
  const addition = collection('New title cards');
  await updateCollections(() => [original]);
  const backup = await db.backup();
  backup.settings.find((entry) => entry.key === key)!.value = {
    formatVersion: 1,
    collections: [incoming],
  };
  const siblingSession = new VaultSession(new VaultRecordStorage(physical.name), cipher);
  const siblingDb = new EncryptedWorkspaceDatabase(
    siblingSession,
    new VaultLogicalRecordCodec(cipher),
  );
  const sibling = new Workspace(new Repository(siblingDb));
  try {
    await siblingSession.initialize();
    await siblingSession.unlock(password);
    expect(siblingSession.getSnapshot().epoch).toBe(session.getSnapshot().epoch);
    const before = await sibling.readStudioCastCollections();
    expect(before.collections).toEqual([original]);

    const commit = physical.commit.bind(physical);
    let commits = 0;
    const interrupted = vi.spyOn(physical, 'commit').mockImplementation((...args) => {
      if (++commits === 2) throw new Error('Interrupted before transfer verification.');
      return commit(...args);
    });
    try {
      await expect(migrateWorkspace(db, backup, { replaceExisting: true })).rejects.toThrow(
        'Interrupted before transfer verification.',
      );
    } finally {
      interrupted.mockRestore();
    }

    const marker = await db.settings.get(WORKSPACE_MIGRATION_SETTING);
    expect(marker?.value).toMatchObject({ state: 'pending-verification' });
    await expect(sibling.readStudioCastCollections()).rejects.toMatchObject({ status: 409 });
    const append = vi.fn((current: StudioCastCollection[]) => [...current, addition]);
    await expect(
      sibling.updateStudioCastCollections(before.workspaceIdentity, append),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Wait for the encrypted transfer to be verified before using Cast collections.',
    });
    expect(append).not.toHaveBeenCalled();
    expect(await db.settings.get(WORKSPACE_MIGRATION_SETTING)).toEqual(marker);
    expect(await db.settings.get(key)).toEqual({
      key,
      value: { formatVersion: 1, collections: [incoming] },
    });

    await expect(verifyPendingMigration(db)).resolves.toMatchObject({
      status: 'verified',
      firstDiagramId: graph.diagram.id,
    });
    expect(await db.settings.get('workspace-id')).toEqual({
      key: 'workspace-id',
      value: workspaceId,
    });
    await expect(repo.getGraph(graph.diagram.id)).resolves.toEqual(graph);
    await expect(
      sibling.updateStudioCastCollections(before.workspaceIdentity, append),
    ).rejects.toMatchObject({
      status: 409,
      message: 'The workspace changed. Reopen Cast collections before saving.',
    });
    expect(append).not.toHaveBeenCalled();

    const fresh = await sibling.readStudioCastCollections();
    expect(fresh.collections).toEqual([incoming]);
    expect(fresh.workspaceIdentity).not.toBe(before.workspaceIdentity);
    await expect(
      sibling.updateStudioCastCollections(fresh.workspaceIdentity, append),
    ).resolves.toEqual([incoming, addition]);
    expect(await readCollections()).toEqual([incoming, addition]);
  } finally {
    sibling.stop();
    siblingDb.dispose();
    await siblingSession.dispose();
  }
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
  await updateCollections(() => [catalog]);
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
  expect(await readCollections()).toEqual([catalog]);
});
