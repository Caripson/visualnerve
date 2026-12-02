import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBehaviorDemo } from '../src/behaviors/demo';
import { getBehaviorLibrary, setBehaviorLibrary } from '../src/behaviors/document';
import { allowReviewedBehaviorSource } from '../src/behaviors/interaction';
import { behaviorLanguageContracts } from '../src/behaviors/language-contract';
import { canRunBehavior } from '../src/behaviors/trust';
import { collaborationPermissions, type SharedRole } from '../src/collaboration/access';
import { assertMcpAccess } from '../src/integration/access';
import { bridgeError, bridgeResponseStatus } from '../src/integration/bridge';
import { blankGraph, newNode, type Graph } from '../src/model/types';
import { useEditor } from '../src/state/editor';
import type { WorkspaceScope, WorkspaceStoreName } from '../src/storage/contracts';
import { LegacyWorkspaceStorage, WorkspaceDatabase } from '../src/storage/database';
import { Repository } from '../src/storage/repository';
import { Workspace } from '../src/storage/workspace';

vi.mock('../src/behaviors/feature', () => ({ behaviorsEnabled: true }));

const source = `parameter title as text = "Quality check"
on connectionAdded
  rename event.target to title
end`;
const current = () => useEditor.getState().graph!;
const documentPath = (graph = current()) => `/diagrams/${graph.diagram.id}/behaviors`;
let db: WorkspaceDatabase;
let repo: Repository;
let workspace: Workspace;

beforeEach(async () => {
  useEditor.getState().setGraph(null);
  db = new WorkspaceDatabase(`behavior-api-${crypto.randomUUID()}`);
  vi.spyOn(db.asStorage(), 'subscribe').mockReturnValue(() => {});
  await db.settings.bulkPut([
    { key: 'storage-consent', value: true },
    { key: 'mcp-access', value: 'write' },
  ]);
  repo = new Repository(db);
  workspace = new Workspace(repo);
  await workspace.start();
  const graph = blankGraph('Behavior API example');
  graph.nodes = ['From', 'To', 'Another node'].map((title) => newNode(graph.diagram.id, { title }));
  await workspace.create(graph);
});

afterEach(async () => {
  workspace.stop();
  useEditor.getState().setGraph(null);
  vi.restoreAllMocks();
  await db.delete();
});

function send(action: Record<string, unknown>, version = current().diagram.version) {
  return workspace.external<Graph>(`${documentPath()}/actions`, 'POST', {
    baseVersion: version,
    action,
  });
}

describe('Behavior semantic API', () => {
  it('uses the language registry, previews as Read only, and allocates no document version', async () => {
    const graph = current();
    await workspace.setPreference('mcp-access', 'read');
    const capabilities = await workspace.external<{ languageVersions: { version: number }[] }>(
      '/behaviors/capabilities',
      'GET',
    );
    expect(capabilities.languageVersions.map(({ version }) => version)).toEqual(
      behaviorLanguageContracts().map(({ version }) => version),
    );
    expect(capabilities).toMatchObject({
      languageVersions: expect.arrayContaining(
        [
          {
            version: 1,
            events: expect.objectContaining({ connectionAdded: expect.anything() }),
            actions: expect.anything(),
          },
          { version: 2, actions: expect.objectContaining({ setStatus: expect.anything() }) },
          {
            version: 3,
            events: expect.objectContaining({ run: expect.anything() }),
            keywords: expect.arrayContaining(['run']),
          },
        ].map((entry) => expect.objectContaining(entry)),
      ),
      execution: { previewEnabled: true, authorization: 'local-review', sharedDiagrams: false },
    });
    expect(
      await workspace.external('/behaviors/validate', 'POST', { source, version: 2 }),
    ).toMatchObject({
      valid: true,
      version: 2,
      contexts: ['editor'],
      parameters: [{ name: 'title', type: 'text', defaultValue: 'Quality check' }],
      properties: [],
    });
    const invalidVersion = await workspace
      .external('/behaviors/validate', 'POST', { source, version: 999 })
      .catch((error: unknown) => error);
    expect(invalidVersion).toMatchObject({ status: 422 });
    expect(bridgeError(invalidVersion)).toMatchObject({
      code: 'BEHAVIOR_LANGUAGE_INVALID',
      issues: [{ code: 'version', line: 1, column: 1 }],
    });
    const badSource = await workspace
      .external('/behaviors/validate', 'POST', {
        source: 'on connectionAdded\n  nope\nend',
        version: 2,
      })
      .catch((error: unknown) => error);
    expect(bridgeError(badSource)).toMatchObject({
      code: 'BEHAVIOR_LANGUAGE_INVALID',
      issues: [{ path: 'source', code: 'syntax', line: 2, column: 3 }],
    });
    expect(await workspace.external(documentPath(), 'GET')).toEqual({
      diagramId: graph.diagram.id,
      baseVersion: graph.diagram.version,
      definitions: [],
      bindings: [],
    });
    await expect(
      send({ type: 'definition.create', name: 'No write', version: 2, source }),
    ).rejects.toMatchObject({ status: 403 });
    expect(() => assertMcpAccess('read', '/behaviors/validate?unexpected=true', 'POST')).toThrow();
    expect(() => assertMcpAccess('read', '/behaviors/validate/extra', 'POST')).toThrow();
    expect(bridgeResponseStatus('/behaviors/validate', 'POST')).toBe(200);
    expect(bridgeResponseStatus(`${documentPath()}/actions`, 'POST')).toBe(200);
    expect((await repo.getGraph(graph.diagram.id)).diagram.version).toBe(graph.diagram.version);
    await workspace.setPreference('mcp-access', 'off');
    await expect(workspace.external('/behaviors/capabilities', 'GET')).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      workspace.external('/behaviors/validate', 'POST', { source, version: 2 }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(workspace.external(documentPath(), 'GET')).rejects.toMatchObject({ status: 403 });
  });

  it('applies versioned actions with opaque IDs and independent, ordered binding edits', async () => {
    const original = blankGraph('Restored legacy Behavior IDs');
    const node = newNode(original.diagram.id);
    const other = newNode(original.diagram.id);
    original.nodes = [node, other];
    const definitionId = 'historic/source?test#%';
    const bindingId = 'historic mapping/with ? and #';
    await workspace.create(
      setBehaviorLibrary(original, {
        definitions: [{ id: definitionId, name: 'Restored rule', version: 1, source }],
        bindings: [{ id: bindingId, definitionId, nodeId: node.id, enabled: true, parameters: {} }],
      }),
    );
    await send({
      type: 'definition.update',
      definitionId,
      name: 'Edited legacy definition',
      draftSource: 'an incomplete draft',
    });
    expect(getBehaviorLibrary(current()).definitions[0]).toMatchObject({
      id: definitionId,
      source,
      draftSource: 'an incomplete draft',
    });
    await send({ type: 'definition.create', name: 'Second rule', version: 2, source });
    const { id: second } = getBehaviorLibrary(current()).definitions[1];
    await send({
      type: 'binding.attach',
      definitionId: second,
      nodeId: node.id,
      parameters: { title: 'Independent' },
    });
    await send({ type: 'binding.attach', definitionId: second, nodeId: other.id });
    const [, firstSecond, last] = getBehaviorLibrary(current()).bindings;
    await send({ type: 'binding.move', bindingId: firstSecond.id, direction: 'up' });
    await send({
      type: 'binding.update',
      bindingId,
      enabled: false,
      parameters: { title: 'First only' },
    });
    expect(getBehaviorLibrary(current()).bindings).toEqual([
      firstSecond,
      {
        id: bindingId,
        nodeId: node.id,
        definitionId,
        enabled: false,
        parameters: { title: 'First only' },
      },
      last,
    ]);
    await send({ type: 'binding.remove', bindingId: last.id });
    await send({ type: 'definition.remove', definitionId: second });
    expect(getBehaviorLibrary(current())).toMatchObject({
      definitions: [{ id: definitionId }],
      bindings: [{ id: bindingId }],
    });
    expect(await repo.getGraph(current().diagram.id)).toEqual(current());
  });

  it('stores a manual workflow source without executing it or attaching it to a card', async () => {
    const graph = current();
    const manualSource = 'on run\n  set diagram "grid" to false\nend';
    await expect(
      workspace.external('/behaviors/validate', 'POST', { source: manualSource, version: 3 }),
    ).resolves.toMatchObject({ valid: true, version: 3 });
    const saved = await send({
      type: 'definition.create',
      name: 'Hide grid manually',
      version: 3,
      source: manualSource,
    });
    const [definition] = getBehaviorLibrary(saved).definitions;
    expect(definition).toMatchObject({ source: manualSource, version: 3 });
    expect(saved.diagram.settings.grid).toBe(graph.diagram.settings.grid);
    expect(canRunBehavior(graph.diagram.id, definition)).toBe(false);
    await expect(
      send({ type: 'binding.attach', definitionId: definition.id, nodeId: graph.nodes[0].id }),
    ).rejects.toMatchObject({ status: 422, code: 'BEHAVIOR_INCOMPATIBLE_NODE' });
    expect(await repo.getGraph(saved.diagram.id)).toEqual(saved);
  });

  it('uses current stable graph references and rolls back denied or conflicting writes', async () => {
    const original = current();
    const graph = await send({
      type: 'definition.create',
      name: 'Typed reference',
      version: 2,
      source: `parameter receiver as node\non connectionAdded\n  rename receiver to "Label"\nend`,
    });
    const [definition] = getBehaviorLibrary(graph).definitions;
    const nodeId = graph.nodes[0].id;
    const endpoint = `${documentPath()}/actions`;
    await expect(
      workspace.external(endpoint, 'POST', {
        action: { type: 'definition.remove', definitionId: definition.id },
      }),
    ).rejects.toMatchObject({ status: 428, code: 'VERSION_REQUIRED' });
    await expect(
      send({ type: 'definition.remove', definitionId: definition.id }, original.diagram.version),
    ).rejects.toMatchObject({ status: 409, code: 'VERSION_CONFLICT' });
    await expect(
      send({ type: 'definition.update', definitionId: definition.id, version: 1 }),
    ).rejects.toMatchObject({ status: 422, code: 'BEHAVIOR_LANGUAGE_VERSION_IMMUTABLE' });
    await expect(
      send({ type: 'binding.attach', definitionId: definition.id, nodeId: 'unknown-node' }),
    ).rejects.toMatchObject({ status: 404, code: 'BEHAVIOR_REFERENCE_NOT_FOUND' });
    await expect(
      send({
        type: 'binding.attach',
        definitionId: definition.id,
        nodeId,
        enabled: false,
        parameters: { receiver: 'unknown-node' },
      }),
    ).rejects.toMatchObject({
      status: 422,
      code: 'BEHAVIOR_INVALID_BINDING',
      issues: [{ line: 1, code: 'binding' }],
    });
    await expect(
      send({ type: 'binding.attach', definitionId: definition.id, nodeId, enabled: true }),
    ).rejects.toMatchObject({ status: 422, code: 'BEHAVIOR_INVALID_BINDING' });
    await expect(
      send({
        type: 'binding.attach',
        definitionId: definition.id,
        nodeId,
        parameters: { unused: 'forged' },
      }),
    ).rejects.toMatchObject({ status: 422, code: 'BEHAVIOR_INVALID_INPUT' });
    expect(await repo.getGraph(graph.diagram.id)).toEqual(graph);
    await send({ type: 'binding.attach', definitionId: definition.id, nodeId });
    const [binding] = getBehaviorLibrary(current()).bindings;
    expect(binding.enabled).toBe(false);
    await send({
      type: 'binding.update',
      bindingId: binding.id,
      enabled: true,
      parameters: { receiver: graph.nodes[1].id },
    });
    expect(getBehaviorLibrary(current()).bindings[0]).toMatchObject({
      id: binding.id,
      enabled: true,
    });
  });

  it('keeps script source and enabled flags portable and cannot grant trust by writing them', async () => {
    const first = current();
    await send({ type: 'definition.create', name: 'Needs review', source, version: 2 });
    const [definition] = getBehaviorLibrary(current()).definitions;
    const [from, to, other] = first.nodes;
    await send({
      type: 'binding.attach',
      definitionId: definition.id,
      nodeId: from.id,
      enabled: true,
    });
    expect(canRunBehavior(first.diagram.id, definition)).toBe(false);
    useEditor.getState().connect(from.id, to.id);
    await workspace.settled();
    expect(current().nodes.find(({ id }) => id === to.id)?.title).toBe(to.title);
    expect(allowReviewedBehaviorSource(first.diagram.id, definition)).toBe(true);
    const [binding] = getBehaviorLibrary(current()).bindings;
    await send({
      type: 'binding.update',
      bindingId: binding.id,
      parameters: { title: 'Changed by API' },
    });
    expect(canRunBehavior(first.diagram.id, definition)).toBe(false);
    useEditor.getState().connect(from.id, other.id);
    await workspace.settled();
    expect(current().nodes.find(({ id }) => id === other.id)?.title).toBe(other.title);
    await expect(
      send({ type: 'definition.update', definitionId: definition.id, approve: true }),
    ).rejects.toMatchObject({ status: 422, code: 'BEHAVIOR_INVALID_INPUT' });
  });

  it.each<SharedRole>(['owner', 'editor', 'viewer'])(
    'keeps Behavior document actions out of an active room for %s',
    async (role) => {
      const graph = current();
      const release = collaborationPermissions.bind(graph.diagram.id, {
        role,
        check() {},
        hasSharedChanges: () => false,
      });
      try {
        await expect(workspace.external(documentPath(), 'GET')).rejects.toMatchObject({
          status: 403,
          code: 'BEHAVIOR_SHARED_UNSUPPORTED',
        });
        await expect(
          send({ type: 'definition.create', name: 'Local only', version: 2, source }),
        ).rejects.toMatchObject({ status: 403, code: 'BEHAVIOR_SHARED_UNSUPPORTED' });
        expect((await repo.getGraph(graph.diagram.id)).diagram.version).toBe(graph.diagram.version);
      } finally {
        release();
      }
    },
  );

  it('rechecks the original write grant after waiting to enter the save transaction', async () => {
    const graph = current();
    const atomic = LegacyWorkspaceStorage.prototype.atomic;
    let pauseOnce = true;
    let enter!: () => void;
    let release!: () => void;
    const entered = new Promise<void>((resolve) => (enter = resolve));
    const held = new Promise<void>((resolve) => (release = resolve));
    vi.spyOn(LegacyWorkspaceStorage.prototype, 'atomic').mockImplementation(async function <T>(
      this: LegacyWorkspaceStorage,
      mode: 'r' | 'rw',
      stores: readonly WorkspaceStoreName[],
      work: (scope: WorkspaceScope) => Promise<T>,
    ) {
      if (pauseOnce && this.name === db.name && mode === 'rw' && stores.includes('diagrams')) {
        pauseOnce = false;
        enter();
        await held;
      }
      return atomic.call(this, mode, stores, work) as Promise<T>;
    });
    const pending = send({
      type: 'definition.create',
      name: 'Revoked grant',
      version: 2,
      source,
    }).catch((error: unknown) => error);
    await entered;
    try {
      await workspace.setPreference('mcp-access', 'off');
    } finally {
      release();
    }
    expect(await pending).toMatchObject({ status: 403 });
    expect(await repo.getGraph(graph.diagram.id)).toEqual(graph);
  });

  it('returns a localized diagnostic for an unavailable simulation resource', async () => {
    await workspace.create(createBehaviorDemo('behaviors-cashier'));
    const graph = current();
    const reserve = getBehaviorLibrary(graph).bindings.find(({ parameters }) =>
      Object.hasOwn(parameters, 'staffing'),
    )!;
    await expect(
      send({
        type: 'binding.update',
        bindingId: reserve.id,
        parameters: { staffing: 'not-this-diagram' },
      }),
    ).rejects.toMatchObject({
      status: 422,
      code: 'BEHAVIOR_INVALID_BINDING',
      issues: [{ code: 'binding', line: 1, column: expect.any(Number) }],
    });
    expect(await repo.getGraph(graph.diagram.id)).toEqual(graph);
  });
});
