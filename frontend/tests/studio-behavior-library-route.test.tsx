import { ReactFlowProvider } from '@xyflow/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { BehaviorLibraryRequest } from '../src/behaviors/BehaviorLibrary';
import { setBehaviorLibrary } from '../src/behaviors/document';
import { behaviorTrust, canRunBehavior } from '../src/behaviors/trust';
import { Toolbar } from '../src/components/Toolbar';
import { blankGraph } from '../src/model/types';
import { useEditor } from '../src/state/editor';

const settings = vi.hoisted(() => ({ compact: false, native: false, studio: true }));

vi.mock(import('../src/hooks/useCompactLayout'), async (importOriginal) => ({
  ...(await importOriginal()),
  useCompactLayout: () => settings.compact,
}));
vi.mock(import('../src/behaviors/feature'), async (importOriginal) => ({
  ...(await importOriginal()),
  get behaviorsEnabled() {
    return settings.native;
  },
}));
vi.mock(import('../src/studio/feature'), async (importOriginal) => ({
  ...(await importOriginal()),
  get studioEnabled() {
    return settings.studio;
  },
}));

const first = {
  id: 'editor-legacy-a',
  name: 'Set status',
  version: 2,
  source: 'on connectionAdded\n  set status of event.target to "planned"\nend',
};
const second = {
  ...first,
  id: 'editor-legacy-b',
  source: 'on connectionAdded\n  set status of event.target to "done"\nend',
};

function openTestDiagram() {
  const graph = setBehaviorLibrary(blankGraph('Cast routes'), {
    definitions: [first, second],
    bindings: [],
  });
  useEditor.getState().setGraph(graph);
  return graph;
}

function toolbar(request?: BehaviorLibraryRequest) {
  return (
    <ReactFlowProvider>
      <Toolbar
        open={vi.fn()}
        showFilters={false}
        toggleFilters={vi.fn()}
        behaviorLibraryRequest={request}
      />
    </ReactFlowProvider>
  );
}

afterEach(() => {
  cleanup();
  useEditor.getState().setGraph(null);
  Object.assign(settings, { compact: false, native: false, studio: true });
});

it.each([false, true])(
  'opens the exact saved definition on demand with compact toolbar = %s',
  async (compact) => {
    settings.compact = compact;
    const graph = openTestDiagram();
    const editRevision = useEditor.getState().editRevision;
    const grants = behaviorTrust.getState().grants;
    const request = { diagramId: graph.diagram.id, definitionId: second.id };
    const { rerender } = render(toolbar());
    expect(screen.queryByRole('button', { name: 'Behavior library' })).not.toBeInTheDocument();

    rerender(toolbar({ ...request, diagramId: 'different-diagram' }));
    expect(screen.queryByRole('button', { name: 'Behavior library' })).not.toBeInTheDocument();
    rerender(toolbar(request));
    // The first valid request loads the editor chunk before the dialog can mount.
    const dialog = await screen.findByRole(
      'dialog',
      { name: 'Behavior library menu' },
      { timeout: 4000 },
    );
    const trigger = screen.getByRole('button', { name: 'Behavior library' });
    expect(trigger.closest('.compact-editor-toolbar') !== null).toBe(compact);
    expect(within(dialog).getByLabelText('Behavior source')).toHaveValue(second.source);
    expect(within(dialog).getByLabelText('Behavior name')).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    rerender(toolbar(request));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    rerender(toolbar({ ...request }));
    expect(screen.getByLabelText('Behavior source')).toHaveValue(second.source);
    rerender(toolbar({ ...request, definitionId: first.id }));
    expect(screen.getByLabelText('Behavior source')).toHaveValue(first.source);

    rerender(toolbar({ diagramId: graph.diagram.id }));
    expect(screen.getByRole('dialog', { name: 'Behavior library menu' })).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Edit Set status' })).toHaveLength(2);
    expect(useEditor.getState().editRevision).toBe(editRevision);
    expect(useEditor.getState().graph).toBe(graph);
    expect(behaviorTrust.getState().grants).toBe(grants);
    expect(canRunBehavior(graph.diagram.id, second)).toBe(false);
  },
);

it('preserves direct library access and ignores Studio requests outside the dev surface', async () => {
  settings.studio = false;
  const graph = openTestDiagram();
  const request = { diagramId: graph.diagram.id, definitionId: first.id };
  const { rerender } = render(toolbar(request));
  expect(screen.queryByRole('button', { name: 'Behavior library' })).not.toBeInTheDocument();

  settings.native = true;
  rerender(toolbar(request));
  const trigger = await screen.findByRole('button', { name: 'Behavior library' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(trigger);
  expect(screen.getAllByRole('button', { name: 'Edit Set status' })).toHaveLength(2);
  expect(screen.queryByLabelText('Behavior source')).not.toBeInTheDocument();
});
