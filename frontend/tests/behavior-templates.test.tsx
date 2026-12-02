import { webcrypto } from 'node:crypto';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BehaviorLibrary } from '../src/behaviors/BehaviorLibrary';
import { createBehaviorDemo } from '../src/behaviors/demo';
import { getBehaviorLibrary, setBehaviorLibrary } from '../src/behaviors/document';
import { BEHAVIOR_DEVELOPMENT_VERSION, compileBehavior } from '../src/behaviors/language';
import {
  BEHAVIOR_TEMPLATE_SETTING,
  builtInBehaviorTemplates,
  copyBehaviorTemplate,
  listUserBehaviorTemplates,
  saveUserBehaviorTemplate,
  starterBehaviorSource,
} from '../src/behaviors/templates';
import { canRunBehavior } from '../src/behaviors/trust';
import { VaultCrypto } from '../src/security/vault-crypto';
import { VaultLogicalRecordCodec } from '../src/security/vault-logical-record';
import { VaultRecordStorage } from '../src/security/vault-storage';
import { VaultSession } from '../src/security/vault-session';
import { useEditor } from '../src/state/editor';
import { WorkspaceDatabase, type Setting } from '../src/storage/database';
import { EncryptedWorkspaceDatabase } from '../src/storage/encrypted-database';
import { prepareWorkspaceMigration } from '../src/storage/migration-preflight';
import { Repository } from '../src/storage/repository';
import { workspace } from '../src/storage/workspace';

vi.mock('../src/behaviors/feature', () => ({ behaviorsEnabled: true }));

const editor = useEditor.getState;
const originalRepository = workspace.repo;
afterEach(() => {
  cleanup();
  editor().setGraph(null);
  workspace.repo = originalRepository;
  vi.unstubAllGlobals();
});

it('registers compile-checked, independent catalog revisions and copies without execution authority', () => {
  for (const template of builtInBehaviorTemplates) {
    expect(new Set(template.revisions.map(({ revision }) => revision)).size).toBe(
      template.revisions.length,
    );
    for (const version of template.revisions) {
      expect(compileBehavior(version.source, version.languageVersion).ok).toBe(true);
      const copy = copyBehaviorTemplate(template.name, version);
      expect(copy).toMatchObject({
        version: version.languageVersion,
        source: '',
        draftSource: version.source,
      });
      expect(copy.id).not.toBe(copyBehaviorTemplate(template.name, version).id);
    }
  }
});

it('previews, copies, reviews and updates a built-in draft, then runs the bound template', async () => {
  const graph = setBehaviorLibrary(createBehaviorDemo('behaviors-editor'), {
    definitions: [],
    bindings: [],
  });
  const [first, second, target] = graph.nodes;
  editor().setGraph(graph);
  render(<BehaviorLibrary />);
  fireEvent.click(screen.getByRole('button', { name: 'Behavior library' }));
  fireEvent.click(screen.getByText('Reusable templates'));
  fireEvent.change(screen.getByLabelText('Template version'), { target: { value: '1' } });
  fireEvent.click(screen.getByText('Preview template source'));
  expect(screen.getByText('Connection rules')).toBeVisible();
  expect(screen.getByText('Cards in editing diagrams')).toBeVisible();
  expect(screen.getByText('nextName (text, default "Quality check")')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Copy as editable draft' }));
  expect(screen.getByLabelText('Behavior source')).toHaveValue(starterBehaviorSource);
  const [copy] = getBehaviorLibrary(editor().graph!).definitions;
  expect(copy.source).toBe('');
  expect(canRunBehavior(graph.diagram.id, copy)).toBe(false);

  fireEvent.click(screen.getByRole('button', { name: 'Activate source' }));
  fireEvent.click(screen.getByRole('button', { name: `Edit ${copy.name}` }));
  fireEvent.click(screen.getByText('Reusable templates'));
  fireEvent.change(screen.getByLabelText('Template version'), { target: { value: '2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Load this version as draft' }));
  expect(screen.getByLabelText('Behavior source')).toHaveValue(
    builtInBehaviorTemplates[0].revisions[1].source,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  const [saved] = getBehaviorLibrary(editor().graph!).definitions;
  expect(saved).toMatchObject({
    id: copy.id,
    source: starterBehaviorSource,
    draftSource: builtInBehaviorTemplates[0].revisions[1].source,
  });
  expect(canRunBehavior(graph.diagram.id, saved)).toBe(true);

  // The card action is a native button usable with keyboard, click or touch.
  fireEvent.click(screen.getByRole('button', { name: 'Behavior library' }));
  act(() => editor().select([first.id]));
  fireEvent.click(screen.getByRole('button', { name: 'Behavior library' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Add to selected node' }));
  fireEvent.click(screen.getByRole('button', { name: 'Behavior library' }));
  act(() => editor().select([second.id]));
  fireEvent.click(screen.getByRole('button', { name: 'Behavior library' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Add to selected node' }));
  const options = getBehaviorLibrary(editor().graph!).bindings;
  expect(options.map(({ definitionId, nodeId }) => ({ definitionId, nodeId }))).toEqual([
    { definitionId: copy.id, nodeId: first.id },
    { definitionId: copy.id, nodeId: second.id },
  ]);
  act(() => editor().connect(first.id, target.id));
  await waitFor(() =>
    expect(editor().graph!.nodes.find(({ id }) => id === target.id)?.title).toBe('Quality check'),
  );
});

it('saves and reopens user catalog versions, keeping the generic settings API out of the library', async () => {
  const db = new WorkspaceDatabase(`behavior-template-user-${crypto.randomUUID()}`);
  workspace.repo = new Repository(db);
  const storage = workspace.repo.db;
  await storage.settings.put({ key: 'storage-consent', value: true });
  try {
    editor().setGraph(
      setBehaviorLibrary(createBehaviorDemo('behaviors-editor'), { definitions: [], bindings: [] }),
    );
    render(<BehaviorLibrary />);
    fireEvent.click(screen.getByRole('button', { name: 'Behavior library' }));
    fireEvent.click(screen.getByRole('button', { name: 'New behavior' }));
    expect(screen.getByLabelText('Language version')).toHaveValue(
      String(BEHAVIOR_DEVELOPMENT_VERSION),
    );
    fireEvent.change(screen.getByLabelText('Behavior name'), {
      target: { value: 'Archive handoff' },
    });
    fireEvent.click(screen.getByText('Reusable templates'));
    const save = screen.getByRole('button', { name: 'Save source as new template' });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    expect(await screen.findByText('Saved a new reusable template.')).toBeVisible();
    fireEvent.change(screen.getByLabelText('Behavior source'), {
      target: { value: starterBehaviorSource.replace('Quality check', 'Archive-ready') },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save source as next template version' }));
    expect(await screen.findByText('Saved a new template version.')).toBeVisible();
    expect(getBehaviorLibrary(editor().graph!).definitions).toEqual([]);
    cleanup();
    storage.close();
    await storage.open();
    const [reopened] = (await listUserBehaviorTemplates(storage)).templates;
    expect(reopened).toMatchObject({
      name: 'Archive handoff',
      revisions: [
        { revision: 1, source: starterBehaviorSource },
        { revision: 2, source: expect.stringContaining('Archive-ready') },
      ],
    });
    expect(await workspace.repo.request<Setting[]>('/settings')).not.toContainEqual(
      expect.objectContaining({ key: BEHAVIOR_TEMPLATE_SETTING }),
    );
    await expect(
      workspace.repo.request(`/settings/${BEHAVIOR_TEMPLATE_SETTING}`),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      workspace.repo.request(`/settings/${BEHAVIOR_TEMPLATE_SETTING}`, 'PUT', { value: {} }),
    ).rejects.toMatchObject({ status: 404 });
    render(<BehaviorLibrary />);
    fireEvent.click(screen.getByRole('button', { name: 'Behavior library' }));
    fireEvent.click(screen.getByText('Reusable templates'));
    expect(await screen.findByRole('option', { name: 'Archive handoff' })).toBeVisible();
    fireEvent.change(screen.getByLabelText('Behavior template'), {
      target: { value: reopened.id },
    });
    fireEvent.change(screen.getByLabelText('Template version'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Copy as editable draft' }));
    expect(screen.getByLabelText('Behavior source')).toHaveValue(starterBehaviorSource);
    const [copy] = getBehaviorLibrary(editor().graph!).definitions;
    expect(copy).toMatchObject({ name: reopened.name, version: 2, source: '' });
    expect(copy.id).not.toBe(reopened.id);
  } finally {
    cleanup();
    await db.delete();
  }
});

it('retains user template history in encrypted storage across lock and reopen', async () => {
  const cryptoPort = webcrypto as unknown as Crypto;
  vi.stubGlobal('crypto', cryptoPort);
  const cipher = new VaultCrypto(cryptoPort);
  const vault = await cipher.createVault('Synthetic Behavior template vault');
  const physical = new VaultRecordStorage(`behavior-template-vault-${crypto.randomUUID()}`);
  await physical.create(vault.header);
  cipher.destroyKeys(vault.keys);
  const session = new VaultSession(physical, cipher);
  const storage = new EncryptedWorkspaceDatabase(
    session,
    new VaultLogicalRecordCodec(cipher, cryptoPort),
  );
  try {
    await session.initialize();
    await session.unlock('Synthetic Behavior template vault');
    await storage.settings.put({ key: 'storage-consent', value: true });
    const input = {
      name: 'Private reusable source',
      languageVersion: 1,
      source: starterBehaviorSource,
    };
    const { templateId } = await saveUserBehaviorTemplate(storage, input);
    const { catalog } = await saveUserBehaviorTemplate(storage, {
      ...input,
      templateId,
      source: input.source.replace('Quality check', 'Second version'),
    });
    await session.lock();
    await expect(listUserBehaviorTemplates(storage)).rejects.toMatchObject({ status: 423 });
    storage.close();
    await session.unlock('Synthetic Behavior template vault');
    expect(await listUserBehaviorTemplates(storage)).toEqual(catalog);
  } finally {
    storage.dispose();
    await session.dispose();
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(physical.name);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Behavior template vault fixture remained open.'));
    });
  }
});

it('validates portable template catalogs during explicit merge and encrypted transfer preparation', async () => {
  const db = new WorkspaceDatabase(`behavior-template-restore-${crypto.randomUUID()}`);
  const storage = db.asStorage();
  const repo = new Repository(storage);
  await storage.settings.put({ key: 'storage-consent', value: true });
  try {
    const saved = await saveUserBehaviorTemplate(storage, {
      name: 'Portable source',
      languageVersion: 2,
      source: starterBehaviorSource,
    });
    const backup = await storage.backup();
    const transferred = await prepareWorkspaceMigration(backup, async () => {});
    expect(
      transferred.records.settings.find(({ key }) => key === BEHAVIOR_TEMPLATE_SETTING)?.value,
    ).toEqual(saved.catalog);
    const imported = structuredClone(backup);
    const [existing] = saved.catalog.templates;
    const incoming = {
      ...existing,
      revisions: [
        {
          ...existing.revisions[0],
          source: starterBehaviorSource.replace('Quality check', 'A diverging source'),
        },
      ],
    };
    imported.settings.find(({ key }) => key === BEHAVIOR_TEMPLATE_SETTING)!.value = {
      formatVersion: 1,
      templates: [incoming],
    };
    await repo.restore(imported, 'merge');
    const merged = await listUserBehaviorTemplates(storage);
    expect(merged.templates).toMatchObject([existing, { ...incoming, id: expect.any(String) }]);
    expect(merged.templates[1].id).not.toBe(existing.id);
    const invalid = structuredClone(imported);
    invalid.settings.find(({ key }) => key === BEHAVIOR_TEMPLATE_SETTING)!.value = {
      formatVersion: 1,
      templates: [incoming, incoming],
    };
    await expect(repo.restore(invalid, 'merge')).rejects.toMatchObject({ status: 422 });
    await expect(prepareWorkspaceMigration(invalid, async () => {})).rejects.toMatchObject({
      status: 422,
    });
    expect(await listUserBehaviorTemplates(storage)).toEqual(merged);
  } finally {
    await db.delete();
  }
});
