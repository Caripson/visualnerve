import { createHash, webcrypto } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { VaultCrypto } from '../src/security/vault-crypto';
import { VaultLogicalRecordCodec } from '../src/security/vault-logical-record';
import { VaultRecordStorage } from '../src/security/vault-storage';
import { VaultSession } from '../src/security/vault-session';
import { EncryptedWorkspaceDatabase } from '../src/storage/encrypted-database';
import { Repository } from '../src/storage/repository';
import type { WorkspaceStorage } from '../src/storage/contracts';
import { migrateWorkspace, verifyPendingMigration } from '../src/storage/migration';
import { readWorkspaceIdentity } from '../src/storage/migration-settings';
import { blankGraph, newNode } from '../src/model/types';
import { StorageError } from '../src/model/errors';
import { ibmSymbols } from '../src/flowchart/ibm-symbols';
import { parseCsv } from '../src/data/csv';
import { HistoryStore } from '../src/history/store';
import * as historyCodec from '../src/history/codec';
import { SimulationService } from '../src/simulation/service';
import { SimulationRunStore } from '../src/simulation/run-store';
import { createSimulationGraph } from '../src/simulation/document';
import { createBasicModel } from '../src/simulation/examples';
import { SimulationEngine } from '../src/simulation/engine';
import type { WorkerCommand, WorkerUpdate } from '../src/simulation/protocol';
import { withStudioProject } from '../src/studio/authoring';
import { emptyStudioProject, getStudioProject, type StudioAssetV1 } from '../src/studio/document';

const password = 'test-only history and simulation vault password';
const cipher = new VaultCrypto(webcrypto as unknown as Crypto);
let created: Awaited<ReturnType<VaultCrypto['createVault']>>;
let physical: VaultRecordStorage, session: VaultSession, db: EncryptedWorkspaceDatabase;
let codec: VaultLogicalRecordCodec, repo: Repository, service: SimulationService;

function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

class HeldWorker {
  static instances: HeldWorker[] = [];
  onmessage?: (event: MessageEvent<WorkerUpdate>) => void;
  onerror?: (event: ErrorEvent) => void;
  engine?: SimulationEngine;
  commands: WorkerCommand[] = [];
  terminated = false;
  constructor() {
    HeldWorker.instances.push(this);
  }
  postMessage(command: WorkerCommand) {
    this.commands.push(structuredClone(command));
    if (command.kind === 'start')
      this.engine = new SimulationEngine(command.model, command.options);
  }
  emit(update: WorkerUpdate) {
    if (!this.terminated)
      this.onmessage?.({ data: structuredClone(update) } as MessageEvent<WorkerUpdate>);
  }
  finish() {
    this.engine!.advance(this.engine!.options.durationSeconds);
    this.emit({ kind: 'state', state: this.engine!.state(), result: this.engine!.result() });
  }
  terminate() {
    this.terminated = true;
  }
}
const latest = () => HeldWorker.instances.at(-1)!;

beforeAll(async () => {
  created = await cipher.createVault(password);
});
beforeEach(async () => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('Worker', HeldWorker);
  HeldWorker.instances = [];
  physical = new VaultRecordStorage(`vault-history-simulation-${crypto.randomUUID()}`);
  await physical.create(created.header);
  session = new VaultSession(physical, cipher);
  await session.initialize();
  await session.unlock(password);
  codec = new VaultLogicalRecordCodec(cipher, webcrypto as unknown as Crypto);
  db = new EncryptedWorkspaceDatabase(session, codec);
  repo = new Repository(db);
  service = new SimulationService(db);
  await db.settings.bulkPut([
    { key: 'storage-consent', value: true },
    { key: 'mcp-access', value: 'write' },
  ]);
});
afterEach(async () => {
  service.dispose();
  vi.restoreAllMocks();
  db.dispose();
  await session.dispose();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(physical.name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Encrypted history fixture remained open.'));
  });
  vi.unstubAllGlobals();
});
afterAll(() => cipher.destroyKeys(created.keys));

async function diagram(withSource = false) {
  const graph = blankGraph('Confidential workflow');
  graph.nodes = [newNode(graph.diagram.id, { title: 'Private original step' })];
  if (withSource)
    graph.dataset = {
      ...parseCsv('Customer,Amount\nPrivate customer,17\n', 'Private source.csv'),
      diagramId: graph.diagram.id,
    };
  return repo.saveGraph(graph, 0);
}
async function simulator() {
  const graph = await repo.saveGraph(
    createSimulationGraph('Private simulation', createBasicModel({ particles: 1 })),
    0,
  );
  return { diagramId: graph.diagram.id, model: graph.simulation! };
}

function studioOriginal(): StudioAssetV1 {
  const data =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
  const bytes = Buffer.from(data, 'base64');
  return {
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
}

async function archivedStudioImage(asset: StudioAssetV1) {
  const graph = withStudioProject(blankGraph('Archived Cast'), {
    ...emptyStudioProject(),
    assets: [asset],
    cast: [
      {
        id: crypto.randomUUID(),
        name: 'Image from a previous editor',
        content: { kind: 'asset', assetId: asset.id },
      },
    ],
  });
  const saved = await repo.saveGraph(graph, 0);
  const snapshot = await repo.history.create(saved.diagram.id, {
    name: 'Earlier Cast',
    baseVersion: saved.diagram.version,
  });
  return { saved, snapshot };
}

describe('history and simulation retain their originating encrypted scope', () => {
  it('leaves the live graph and history intact when an archived Cast original fails verification', async () => {
    const asset = studioOriginal();
    const { saved, snapshot } = await archivedStudioImage({ ...asset, sha256: '0'.repeat(64) });
    const studio = getStudioProject(saved)!;
    const current = await repo.saveGraph(
      withStudioProject(saved, { ...studio, assets: [asset] }),
      saved.diagram.version,
    );
    const close = vi.fn();
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 1, height: 1, close }));

    await expect(
      repo.history.restore(saved.diagram.id, snapshot.id, { baseVersion: current.diagram.version }),
    ).rejects.toMatchObject({ status: 422 });

    expect(close).toHaveBeenCalledOnce();
    await session.lock();
    await session.unlock(password);
    expect(await repo.getGraph(saved.diagram.id)).toEqual(current);
    expect(await repo.history.list(saved.diagram.id)).toEqual([snapshot]);
  });

  it('pins the verified archive and live revision while preparing an encrypted Studio restore', async () => {
    const asset = studioOriginal();
    const { saved, snapshot } = await archivedStudioImage(asset);
    const diagramId = saved.diagram.id;
    const edited = await repo.saveGraph(
      { ...saved, diagram: { ...saved.diagram, name: 'Current Cast' } },
      saved.diagram.version,
    );
    const newerSnapshot = await repo.history.create(diagramId, {
      name: 'Current Cast',
      baseVersion: edited.diagram.version,
    });
    const bitmap = { width: 1, height: 1, close: vi.fn() };
    const decode = vi.fn().mockResolvedValue(bitmap);
    vi.stubGlobal('createImageBitmap', decode);
    const restore = () =>
      repo.history.restore(diagramId, snapshot.id, {
        baseVersion: edited.diagram.version,
      });

    const archiveGate = gate();
    decode.mockImplementationOnce(async () => {
      await archiveGate.promise;
      return bitmap;
    });
    const changedArchive = expect(restore()).rejects.toMatchObject({ status: 409 });
    await vi.waitFor(() => expect(decode).toHaveBeenCalledOnce());
    await db.historySnapshots.put({ ...snapshot, contentId: newerSnapshot.contentId });
    archiveGate.release();
    await changedArchive;
    expect(await repo.getGraph(diagramId)).toEqual(edited);
    expect(await db.historySnapshots.count()).toBe(2);

    await db.historySnapshots.put(snapshot);
    const graphGate = gate();
    decode.mockImplementationOnce(async () => {
      await graphGate.promise;
      return bitmap;
    });
    const changedGraph = expect(restore()).rejects.toMatchObject({ status: 409 });
    await vi.waitFor(() => expect(decode).toHaveBeenCalledTimes(2));
    const newer = await repo.saveGraph(
      { ...edited, diagram: { ...edited.diagram, name: 'Edited during restore' } },
      edited.diagram.version,
    );
    graphGate.release();
    await changedGraph;
    expect(await repo.getGraph(diagramId)).toEqual(newer);
    expect(await db.historySnapshots.count()).toBe(2);

    const restored = await repo.history.restore(diagramId, snapshot.id, {
      baseVersion: newer.diagram.version,
    });
    expect(restored.safetySnapshot.kind).toBe('pre-restore');
    expect(getStudioProject(restored.graph)?.assets).toEqual([asset]);
    expect(await db.historySnapshots.count()).toBe(3);
  });

  it.each(['lock', 'request revocation'] as const)(
    'cancels a Studio restore during decode on %s and disposes its late bitmap',
    async (cancel) => {
      const { saved, snapshot } = await archivedStudioImage(studioOriginal());
      const written = await repo.saveGraph(
        { ...saved, diagram: { ...saved.diagram, name: 'Current file' } },
        saved.diagram.version,
      );
      const release = gate();
      const close = vi.fn();
      const decode = vi.fn(async () => {
        await release.promise;
        return { width: 1, height: 1, close };
      });
      vi.stubGlobal('createImageBitmap', decode);
      const controller = new AbortController();
      const pending = repo.request(
        `/diagrams/${saved.diagram.id}/history/${snapshot.id}/restore`,
        'POST',
        { baseVersion: written.diagram.version },
        { signal: controller.signal },
      );
      const cancelled = expect(pending).rejects.toMatchObject({
        status: cancel === 'lock' ? 423 : 403,
      });
      await vi.waitFor(() => expect(decode).toHaveBeenCalledOnce());
      if (cancel === 'lock') await session.lock();
      else controller.abort(new StorageError(403, 'The authorizing request was revoked.'));
      await cancelled;
      release.release();
      await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
      if (cancel === 'lock') await session.unlock(password);
      expect(await repo.getGraph(saved.diagram.id)).toEqual(written);
      expect(await repo.history.list(saved.diagram.id)).toEqual([snapshot]);
    },
  );
  it('preserves all IBM stencil appearances through encryption, snapshots and backup restoration', async () => {
    const source = blankGraph('Private IBM stencil catalog', 'flowchart');
    source.nodes = ibmSymbols.map((symbol, index) =>
      newNode(source.diagram.id, {
        title: symbol.label,
        nodeType: symbol.nodeType,
        flowchartSymbol: symbol.id,
        backgroundColor: index % 2 ? '#112233' : '#fFeEdD',
        color: '#567890',
      }),
    );
    const original = await repo.saveGraph(source, 0);
    const appearance = (graph: typeof source) =>
      graph.nodes.map(({ flowchartSymbol, backgroundColor, color }) => ({
        flowchartSymbol,
        backgroundColor,
        color,
      }));
    expect(appearance(await repo.getGraph(original.diagram.id))).toEqual(appearance(source));
    expect(
      (await repo.getGraph(original.diagram.id)).nodes.map((node) => node.flowchartSymbol),
    ).toEqual(source.nodes.map((node) => node.flowchartSymbol));
    const snapshot = await repo.history.create(original.diagram.id, {
      name: 'All original and revised appearances',
      baseVersion: original.diagram.version,
    });
    const archived = await repo.history.read(original.diagram.id, snapshot.id);
    expect(appearance(archived.graph)).toEqual(appearance(original));
    expect(archived.graph.nodes.map((node) => node.flowchartSymbol)).toEqual(
      original.nodes.map((node) => node.flowchartSymbol),
    );
    const backup = await db.backup();
    await repo.request(`/nodes/${original.nodes[0].id}`, 'PATCH', {
      version: original.nodes[0].version,
      flowchartSymbol: null,
      backgroundColor: null,
    });
    const restored = await repo.restore(backup, 'replace');
    expect(appearance(restored.find((graph) => graph.diagram.id === original.diagram.id)!)).toEqual(
      appearance(original),
    );
    expect(
      restored
        .find((graph) => graph.diagram.id === original.diagram.id)!
        .nodes.map((node) => node.flowchartSymbol),
    ).toEqual(original.nodes.map((node) => node.flowchartSymbol));
    const restoredSnapshot = (await repo.history.list(original.diagram.id)).find(
      (item) => item.name === snapshot.name,
    )!;
    expect(
      appearance((await repo.history.read(original.diagram.id, restoredSnapshot.id)).graph),
    ).toEqual(appearance(original));
    expect(
      (await repo.history.read(original.diagram.id, restoredSnapshot.id)).graph.nodes.map(
        (node) => node.flowchartSymbol,
      ),
    ).toEqual(original.nodes.map((node) => node.flowchartSymbol));
  });

  it('rolls back the safety snapshot and graph together when the scoped restore saver fails', async () => {
    const original = await diagram();
    const snapshot = await repo.history.create(original.diagram.id, {
      name: 'Baseline',
      baseVersion: original.diagram.version,
    });
    const current = await repo.saveGraph(
      { ...original, nodes: [{ ...original.nodes[0], title: 'Keep current draft' }] },
      original.diagram.version,
    );
    let guardedScope: WorkspaceStorage | undefined;
    const failing = new HistoryStore(db, async (graph, version, scope) => {
      expect(scope === guardedScope).toBe(true);
      expect(scope === db).toBe(false);
      expect(scope.inTransaction).toBe(true);
      await new Repository(scope).saveGraph(graph, version);
      throw new Error('Fail after staging the restored graph');
    });
    await expect(
      failing.restore(original.diagram.id, snapshot.id, {
        baseVersion: current.diagram.version,
        beforeWrite: async (scope) => {
          guardedScope = scope;
          expect((await scope.settings.get('mcp-access'))?.value).toBe('write');
        },
      }),
    ).rejects.toThrow('Fail after staging the restored graph');
    expect(await repo.getGraph(original.diagram.id)).toEqual(current);
    expect((await repo.history.list(original.diagram.id)).map((item) => item.id)).toEqual([
      snapshot.id,
    ]);
    expect(await db.historyContents.count()).toBe(1);
  });

  it('uses metadata for history capacity and unchanged archived rows across source renames', async () => {
    const original = await diagram(true);
    await repo.history.create(original.diagram.id, {
      name: 'Original source',
      baseVersion: original.diagram.version,
    });
    const renamed = await repo.saveGraph(
      { ...original, dataset: { ...original.dataset!, name: 'Renamed source.csv' } },
      original.diagram.version,
    );
    const read = vi.spyOn(codec, 'read');
    await repo.history.create(renamed.diagram.id, {
      name: 'Renamed source',
      baseVersion: renamed.diagram.version,
    });
    expect(read.mock.calls.filter((call) => call[1].store === 'historyRows')).toEqual([]);
    read.mockClear();
    const backup = await db.backup();
    expect(backup.history!.rows).toHaveLength(1);
    expect(backup.history!.rows[0].datasetRef).toEqual({
      id: renamed.dataset!.id,
      version: renamed.dataset!.version,
    });
    expect(backup.history!.rows[0].rows).toBeUndefined();
    expect(read.mock.calls.filter((call) => call[1].store === 'historyRows')).toEqual([]);
  });

  it('rejects a snapshot hash that finishes after lock and a later unlock without adding history', async () => {
    const original = await diagram();
    const paused = gate(),
      entered = gate();
    const digest = historyCodec.historyDigest;
    vi.spyOn(historyCodec, 'historyDigest').mockImplementationOnce(async (value) => {
      entered.release();
      await paused.promise;
      return digest(value);
    });
    const pending = expect(
      repo.history.create(original.diagram.id, {
        name: 'Old session',
        baseVersion: original.diagram.version,
      }),
    ).rejects.toMatchObject({ status: 423 });
    await entered.promise;
    try {
      await session.lock();
      await session.unlock(password);
    } finally {
      paused.release();
    }
    await pending;
    expect(await db.historySnapshots.count()).toBe(0);
    expect(await db.historyContents.count()).toBe(0);
    expect(await repo.getGraph(original.diagram.id)).toEqual(original);
  });

  it.each([
    ['named', 'backup restore'],
    ['pre-restore', 'backup restore'],
    ['named', 'verified transfer'],
    ['pre-restore', 'verified transfer'],
  ] as const)(
    'rejects a pending %s checkpoint after %s replaces its workspace',
    async (kind, mode) => {
      const workspaceId = crypto.randomUUID();
      await db.settings.put({ key: 'workspace-id', value: workspaceId });
      await db.settings.put({ key: 'mcp-access', value: 'off' });
      const original = await diagram(true);
      const id = original.diagram.id;
      const common = await repo.history.create(id, {
        name: 'Common checkpoint',
        baseVersion: original.diagram.version,
      });
      const branchStorage = new VaultRecordStorage(`vault-history-branch-${crypto.randomUUID()}`);
      await branchStorage.create(created.header);
      const branchSession = new VaultSession(branchStorage, cipher);
      const branch = new EncryptedWorkspaceDatabase(branchSession, codec);
      try {
        await branchSession.initialize();
        await branchSession.unlock(password);
        await migrateWorkspace(branch, await db.backup(), { replaceExisting: true });
        const branchRepo = new Repository(branch);
        const copied = await branchRepo.getGraph(id);
        const first = await repo.saveGraph(
          {
            ...original,
            nodes: [{ ...original.nodes[0], title: 'First draft' }],
            dataset: { ...original.dataset!, name: 'First source', rows: [['Example', '30']] },
          },
          original.diagram.version,
        );
        const second = await branchRepo.saveGraph(
          {
            ...copied,
            nodes: [{ ...copied.nodes[0], title: 'Second draft' }],
            dataset: { ...copied.dataset!, name: 'Second source', rows: [['Example', '45']] },
          },
          copied.diagram.version,
        );
        const backup = await branch.backup();
        const originalIdentity = await db.atomic('r', ['settings'], readWorkspaceIdentity);
        expect(second.diagram.id).toBe(id);
        expect(second.diagram.version).toBe(first.diagram.version);
        expect(second.dataset!.version).toBe(first.dataset!.version);
        expect(await branchRepo.history.list(id)).toEqual([common]);

        const hashing = gate(),
          resumeHash = gate();
        const digest = historyCodec.historyDigest;
        vi.spyOn(historyCodec, 'historyDigest').mockImplementationOnce(async (input) => {
          hashing.release();
          await resumeHash.promise;
          return digest(input);
        });
        const baseVersion = first.diagram.version;
        const pending = (
          kind === 'named'
            ? repo.history.create(id, { name: 'Pending checkpoint', baseVersion })
            : repo.history.restore(id, common.id, { baseVersion })
        ).then(
          () => undefined,
          (error: unknown) => error,
        );
        await hashing.promise;
        let restored: Awaited<ReturnType<Repository['getGraph']>>;
        try {
          if (mode === 'backup restore') await repo.restore(backup, 'replace');
          else {
            await expect(
              migrateWorkspace(db, backup, { replaceExisting: true }),
            ).resolves.toMatchObject({
              status: 'verified',
              firstDiagramId: id,
            });
            expect((await db.settings.get('workspace-id'))?.value).toBe(workspaceId);
          }
          expect(await db.atomic('r', ['settings'], readWorkspaceIdentity)).not.toEqual(
            originalIdentity,
          );
          restored = await repo.getGraph(id);
          expect(restored.diagram.version).toBe(baseVersion);
          expect(restored.nodes[0].title).toBe('Second draft');
          expect(restored.dataset).toMatchObject({
            name: 'Second source',
            rows: [['Example', '45']],
          });
        } finally {
          resumeHash.release();
        }

        expect(await pending).toMatchObject({
          status: 409,
          message: expect.stringMatching(/workspace changed/i),
        });
        expect(await repo.getGraph(id)).toEqual(restored);
        expect(await repo.history.list(id)).toMatchObject([{ name: 'Common checkpoint' }]);
        expect(await db.historyContents.count()).toBe(1);
        expect(await db.historySources.count()).toBe(1);
        expect(await db.historyRows.count()).toBe(1);

        // The authoring tab can still hold same-version source rows before its change notice.
        db.rememberDataset(first.diagram, first.dataset, first.datasets);
        const fresh = await repo.history.create(id, { name: 'Current checkpoint', baseVersion });
        const safe = await repo.history.read(id, fresh.id);
        expect(safe.graph.nodes[0].title).toBe('Second draft');
        expect(safe.graph.dataset).toMatchObject({
          name: 'Second source',
          rows: [['Example', '45']],
        });
      } finally {
        branch.dispose();
        await branchSession.dispose();
        await new Promise<void>((resolve, reject) => {
          const request = indexedDB.deleteDatabase(branchStorage.name);
          request.onsuccess = () => resolve();
          request.onerror = () => reject(request.error);
          request.onblocked = () => reject(new Error('Encrypted history branch remained open.'));
        });
      }
    },
  );

  it('guards archive writes in their actual scope and excludes callbacks from worker and stored options', async () => {
    const { diagramId, model } = await simulator();
    const beforeWrite = vi.fn(async (scope: WorkspaceStorage) => {
      expect(scope.inTransaction).toBe(true);
      expect((await scope.settings.get('mcp-access'))?.value).toBe('write');
    });
    const run = await service.start(diagramId, model, { origin: 'api', beforeWrite });
    expect(beforeWrite).toHaveBeenCalledOnce();
    expect(run.options).not.toHaveProperty('beforeWrite');
    expect(run.options).not.toHaveProperty('origin');
    expect((await db.simulationRuns.get(run.id))!.options).toEqual(run.options);
    expect(latest().commands[0]).toMatchObject({ kind: 'start', options: run.options });
    const deny = vi.fn(async (scope: WorkspaceStorage) => {
      expect(scope.inTransaction).toBe(true);
      throw new Error('Grant revoked in actual scope');
    });
    const commandCount = latest().commands.length;
    await expect(service.setSpeed(run.id, 10, deny)).rejects.toThrow(
      'Grant revoked in actual scope',
    );
    expect(latest().commands).toHaveLength(commandCount);
    expect((await service.get(run.id)).options.speed).toBe(1);
  });

  it('does not start a worker or persist a run when a paused scoped grant outlives its session', async () => {
    const { diagramId, model } = await simulator();
    const paused = gate(),
      entered = gate();
    const pending = expect(
      service.start(diagramId, model, {
        beforeWrite: async (scope) => {
          entered.release();
          await paused.promise;
          await scope.settings.get('mcp-access');
        },
      }),
    ).rejects.toMatchObject({ status: 423 });
    await entered.promise;
    try {
      await session.lock();
      service.dispose();
      await session.unlock(password);
    } finally {
      paused.release();
    }
    await pending;
    expect(await db.simulationRuns.count()).toBe(0);
    expect(HeldWorker.instances).toEqual([]);
  });

  it('rolls back the final run and checkpoint together if checkpoint persistence fails', async () => {
    const { diagramId, model } = await simulator();
    const run = await service.start(diagramId, model);
    vi.spyOn(SimulationRunStore.prototype, 'putCheckpoint').mockRejectedValueOnce(
      new Error('Checkpoint write rejected'),
    );
    latest().finish();
    await expect(service.result(run.id)).rejects.toMatchObject({ status: 500 });
    expect((await db.simulationRuns.get(run.id))!.status).toBe('running');
    expect((await db.simulationRuns.get(run.id))!.result).toBeUndefined();
    expect(await db.simulationCheckpoints.count()).toBe(0);
  });

  it.each(['omitted', 'same ID', 'pending transfer'] as const)(
    'leaves a replaced archive (%s) untouched by an old Process worker',
    async (scenario) => {
      const { diagramId, model } = await simulator();
      const workspaceId = crypto.randomUUID();
      await db.settings.put({ key: 'workspace-id', value: workspaceId });
      const beforeRun = await db.backup();
      const atomic = vi.spyOn(db, 'atomic');
      // Exercise the journal fence even before a tab has received the change notification.
      vi.spyOn(db, 'subscribe').mockReturnValue(() => {});
      const run = await service.start(diagramId, model, { startPaused: true });
      const worker = latest();
      const observerRead = atomic.mock.calls.findIndex(
        ([mode, stores]) => mode === 'r' && stores.join(',') === 'settings,diagrams',
      );
      expect(observerRead).toBeGreaterThanOrEqual(0);
      await atomic.mock.results[observerRead].value;
      const backup = scenario === 'omitted' ? beforeRun : await db.backup();
      if (scenario === 'same ID') {
        // A terminal snapshot is independently reusable without polling for a worker owner.
        backup.simulationRuns = [{ ...run, status: 'stopped' }];
      }

      const siblingStorage = new VaultRecordStorage(physical.name);
      const siblingSession = new VaultSession(siblingStorage, cipher);
      const sibling = new EncryptedWorkspaceDatabase(siblingSession, codec);
      try {
        await siblingSession.initialize();
        await siblingSession.unlock(password);
        if (scenario === 'same ID') {
          await sibling.settings.put({ key: 'mcp-access', value: 'off' });
          await expect(
            migrateWorkspace(sibling, backup, { replaceExisting: true }),
          ).resolves.toMatchObject({
            status: 'verified',
            firstDiagramId: diagramId,
          });
          expect((await sibling.settings.get('workspace-id'))?.value).toBe(workspaceId);
        } else if (scenario === 'pending transfer') {
          await sibling.settings.put({ key: 'mcp-access', value: 'off' });
          const commit = siblingStorage.commit.bind(siblingStorage);
          let commits = 0;
          const interrupted = vi.spyOn(siblingStorage, 'commit').mockImplementation((...args) => {
            if (++commits === 2) throw new Error('Interrupted before transfer verification.');
            return commit(...args);
          });
          try {
            await expect(
              migrateWorkspace(sibling, backup, { replaceExisting: true }),
            ).rejects.toThrow('Interrupted before transfer verification.');
          } finally {
            interrupted.mockRestore();
          }
          expect((await sibling.settings.get('workspace-id'))?.value).toBe(workspaceId);
        } else {
          const restored = await new Repository(sibling).restore(backup, 'replace');
          expect(restored[0].diagram.id).toBe(diagramId);
          expect((await sibling.settings.get('workspace-id'))?.value).not.toBe(workspaceId);
        }

        const archive = await sibling.simulationRuns.get(run.id);
        expect(archive?.id).toBe(scenario === 'omitted' ? undefined : run.id);
        expect(worker.terminated).toBe(false);
        expect(service.current(diagramId)?.run.id).toBe(run.id);
        await expect(service.control(run.id, 'reset')).rejects.toMatchObject({ status: 409 });
        expect(HeldWorker.instances).toHaveLength(1);
        worker.finish();
        await service.list(diagramId);
        expect(await sibling.simulationRuns.get(run.id)).toEqual(archive);
        expect(await sibling.simulationCheckpoints.count()).toBe(0);
        expect(service.current(diagramId)).toBeUndefined();

        if (scenario === 'pending transfer')
          await expect(verifyPendingMigration(sibling)).resolves.toMatchObject({
            status: 'verified',
            firstDiagramId: diagramId,
          });
        if (scenario === 'same ID') {
          expect(await service.get(run.id)).toMatchObject({
            id: run.id,
            diagramId,
            status: 'stopped',
          });
          const reset = await service.control(run.id, 'reset');
          expect(reset).toMatchObject({ diagramId, status: 'paused' });
          expect(reset.id).not.toBe(run.id);
        }
      } finally {
        sibling.dispose();
        await siblingSession.dispose();
      }
    },
  );

  it('rejects old queued results after lock/unlock and can restart the same service cleanly', async () => {
    const { diagramId, model } = await simulator();
    const run = await service.start(diagramId, model);
    const oldWorker = latest();
    const paused = gate(),
      entered = gate();
    const put = SimulationRunStore.prototype.put;
    vi.spyOn(SimulationRunStore.prototype, 'put').mockImplementationOnce(async function (
      this: SimulationRunStore,
      value,
      beforeWrite,
    ) {
      entered.release();
      await paused.promise;
      return put.call(this, value, beforeWrite);
    });
    oldWorker.finish();
    const pendingResult = expect(service.result(run.id)).rejects.toMatchObject({ status: 423 });
    await entered.promise;
    try {
      await session.lock();
      service.dispose();
      expect(service.current(diagramId)).toBeUndefined();
      expect(service.view(run.id)).toBeUndefined();
      expect(oldWorker.terminated).toBe(true);
      await session.unlock(password);
    } finally {
      paused.release();
    }
    await pendingResult;
    expect((await db.simulationRuns.get(run.id))!.status).toBe('running');
    expect((await db.simulationRuns.get(run.id))!.result).toBeUndefined();
    expect(await db.simulationCheckpoints.count()).toBe(0);
    const restarted = await service.start(diagramId, model);
    expect(restarted.id).not.toBe(run.id);
    latest().finish();
    expect((await service.result(restarted.id)).status).toBe('completed');
    expect((await db.simulationRuns.get(restarted.id))!.status).toBe('completed');
    expect(await db.simulationCheckpoints.count()).toBe(1);
  });

  it('cancels a held replay and ignores late worker states when the vault locks', async () => {
    const { diagramId, model } = await simulator();
    const run = await service.start(diagramId, model);
    latest().finish();
    await service.result(run.id);
    const count = HeldWorker.instances.length;
    const replay = expect(service.seek(run.id, 1)).rejects.toMatchObject({ status: 423 });
    await expect.poll(() => HeldWorker.instances.length).toBe(count + 1);
    const worker = latest();
    const lateHandler = worker.onmessage;
    await session.lock();
    await replay;
    expect(worker.terminated).toBe(true);
    expect(service.view(run.id)).toBeUndefined();
    await session.unlock(password);
    lateHandler?.({
      data: { kind: 'state', state: worker.engine!.state() },
    } as MessageEvent<WorkerUpdate>);
    expect(service.view(run.id)).toBeUndefined();
    expect(await db.simulationCheckpoints.count()).toBe(1);
  });
});
