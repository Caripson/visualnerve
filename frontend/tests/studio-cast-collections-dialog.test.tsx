import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { StorageError } from '../src/model/errors';
import { blankGraph } from '../src/model/types';
import { workspace } from '../src/storage/workspace';
import { createStudioCastCollection } from '../src/studio/cast-collections';
import { emptyStudioProject } from '../src/studio/document';
import { StudioCastCollections } from '../src/studio/StudioCastCollections';

vi.mock('../src/storage/workspace', () => ({
  workspace: {
    readStudioCastCollections: vi.fn(),
    updateStudioCastCollections: vi.fn(),
  },
}));

it('keeps the catalog identity on save and allows a fresh save after reopening', async () => {
  const graph = blankGraph('Storyboard');
  const project = emptyStudioProject();
  const member = {
    id: crypto.randomUUID(),
    name: 'Title',
    content: { kind: 'text' as const, text: 'Storyboard opening' },
  };
  project.cast.push(member);
  graph.diagram.settings.studio = project;
  const readCatalog = vi.mocked(workspace.readStudioCastCollections);
  const updateCatalog = vi.mocked(workspace.updateStudioCastCollections);
  readCatalog
    .mockResolvedValueOnce({ workspaceIdentity: 'original-workspace', collections: [] })
    .mockResolvedValueOnce({ workspaceIdentity: 'replaced-workspace', collections: [] });
  updateCatalog
    .mockRejectedValueOnce(
      new StorageError(409, 'The workspace changed. Reopen Cast collections before saving.'),
    )
    .mockImplementationOnce(async (_identity, change) => change([]));
  const dialog = (
    <StudioCastCollections
      graph={graph}
      project={project}
      selectedCastId={member.id}
      close={vi.fn()}
      onImport={vi.fn()}
    />
  );
  const submit = async () => {
    const name = await screen.findByRole('textbox', { name: 'Collection name' });
    fireEvent.change(name, { target: { value: 'Title cards' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save collection' }));
  };

  const stale = render(dialog);
  await submit();
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The workspace changed. Reopen Cast collections before saving.',
  );
  expect(updateCatalog).toHaveBeenNthCalledWith(1, 'original-workspace', expect.any(Function));
  expect(readCatalog).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('textbox', { name: 'Collection name' })).toHaveValue('Title cards');

  stale.unmount();
  render(dialog);
  await submit();
  expect(await screen.findByText('Saved Title cards.')).toBeInTheDocument();
  expect(updateCatalog).toHaveBeenNthCalledWith(2, 'replaced-workspace', expect.any(Function));
  expect(readCatalog).toHaveBeenCalledTimes(2);
});

it('keeps the collection open when its original workspace rejects an import', async () => {
  const graph = blankGraph('Storyboard');
  const project = emptyStudioProject();
  const member = {
    id: crypto.randomUUID(),
    name: 'Title',
    content: { kind: 'text' as const, text: 'Storyboard opening' },
  };
  project.cast.push(member);
  graph.diagram.settings.studio = project;
  const selection = { memberIds: [member.id], behaviorIds: [] };
  const collection = createStudioCastCollection(graph, 'Title cards', selection);
  vi.mocked(workspace.readStudioCastCollections).mockResolvedValueOnce({
    workspaceIdentity: 'original-workspace',
    collections: [collection],
  });
  const close = vi.fn();
  const message = 'The workspace changed. Reopen Cast collections before importing.';
  const onImport = vi.fn().mockRejectedValueOnce(new StorageError(409, message));
  render(
    <StudioCastCollections graph={graph} project={project} close={close} onImport={onImport} />,
  );

  fireEvent.click(await screen.findByRole('button', { name: 'Import selected' }));

  expect(onImport).toHaveBeenCalledOnce();
  expect(onImport).toHaveBeenCalledWith(
    'original-workspace',
    collection,
    selection,
    {},
    {
      members: [{ id: member.id, name: 'Title (2)' }],
      behaviors: [],
    },
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(message);
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Import selected' })).toBeEnabled();
});
