import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { setBehaviorLibrary } from '../src/behaviors/document';
import { behaviorCompletions, highlightBehaviorSource } from '../src/behaviors/source-tools';
import { canRunBehavior, revokeBehaviorSource } from '../src/behaviors/trust';
import { blankGraph } from '../src/model/types';
import { useEditor } from '../src/state/editor';
import { withStudioProject } from '../src/studio/authoring';
import {
  attachStudioBehavior,
  removeStudioBehaviorDefinition,
  saveStudioBehaviorDefinition,
  studioBehaviorDefinitionRemovalBlocker,
} from '../src/studio/behavior-authoring';
import { studioCastBehaviors, studioScriptScope } from '../src/studio/cast-behaviors';
import { emptyStudioProject, getStudioProject } from '../src/studio/document';
import { StudioBehaviorEditor } from '../src/studio/StudioBehaviorEditor';

const persistedGraph = vi.hoisted(() => vi.fn());
vi.mock('../src/storage/workspace', () => ({
  workspace: {
    settled: async () => {},
    repo: {
      db: {
        captureOperation: async () => ({
          storage: { graph: persistedGraph },
          check: async () => {},
          dispose: () => {},
        }),
      },
    },
  },
}));

const moduleSource = {
  id: 'library',
  name: 'Math Lib',
  version: 4,
  source: `# helpers
module
function double(value as number) as number
  return value * 2
end function`,
};
const counter = {
  id: 'counter',
  name: 'Counter',
  version: 4,
  source: `parent
use "library" as MathLib
property total as number = 0
function bump(amount as number) as number
  set total to total + MathLib.double(amount)
  return total
end function`,
};
const movie = {
  id: 'movie',
  name: 'Run',
  version: 4,
  source: `instance left = new "counter"(total = 3)
on movieStarted
  local result as number = left.bump(5)
end`,
};
const unrelated = { ...moduleSource, id: 'unrelated', name: 'Other helpers' };
const definitions = [moduleSource, counter, movie, unrelated];
const project = emptyStudioProject();
const base = withStudioProject(blankGraph('Cast scripts'), project);
const graph = setBehaviorLibrary(base, { definitions, bindings: [] });

const child = {
  id: 'child',
  name: 'Derived counter',
  version: 4,
  source:
    '# cast\r\n  parent extends "counter"  # keep\r\nfunction read() as number\r\n  return 42\r\nend function',
};
const grandchild = {
  ...child,
  id: 'grandchild',
  name: 'Grandchild',
  source: 'parent extends "child"',
};

afterEach(() => {
  cleanup();
  useEditor.getState().setGraph(null);
  persistedGraph.mockReset();
});

it('allows typed reusable helpers, detects a broken caller and protects direct, indirect and draft references', () => {
  const library = saveStudioBehaviorDefinition(base, 'module', moduleSource);
  const parent = saveStudioBehaviorDefinition(library, 'parent', counter);
  const saved = saveStudioBehaviorDefinition(parent, 'movie', movie);
  const { graph: attached } = attachStudioBehavior(saved, { movie: true }, movie.id);
  expect(getStudioProject(attached)?.movieBehaviors).toHaveLength(1);
  expect(studioScriptScope(movie, definitions)).toBe('movie');
  const [moduleEntry, parentEntry, movieEntry] = studioCastBehaviors(saved, project);
  expect(moduleEntry).toMatchObject({
    type: 'Shared module',
    attachScopes: [],
    uses: [{ scriptId: 'counter' }],
  });
  expect(parentEntry).toMatchObject({
    type: 'Parent script',
    attachScopes: [],
    uses: [{ scriptId: 'movie' }],
  });
  expect(movieEntry.attachScopes).toEqual(['movie']);
  expect(() => attachStudioBehavior(saved, { movie: true }, counter.id)).toThrow(/directly/);
  expect(() => removeStudioBehaviorDefinition(saved, moduleSource.id)).toThrow(/Counter/);
  expect(() => removeStudioBehaviorDefinition(saved, counter.id)).toThrow(/Run/);
  const broken = { ...moduleSource, source: moduleSource.source.replace('double', 'triple') };
  expect(() => saveStudioBehaviorDefinition(saved, 'module', broken)).toThrow(/Counter/);
  const draft = {
    ...movie,
    source: 'on movieStarted\nend',
    draftSource: movie.source + '\n?unfinished',
  };
  const draftGraph = setBehaviorLibrary(base, {
    definitions: [moduleSource, counter, draft],
    bindings: [],
  });
  expect(studioBehaviorDefinitionRemovalBlocker(draftGraph, project, counter.id)).toMatch(
    /saved draft/,
  );
  expect(() => removeStudioBehaviorDefinition(draftGraph, counter.id)).toThrow(/saved draft/);
  const circular = {
    ...moduleSource,
    source: 'module\nuse "library" as Self\n' + moduleSource.source.split('\n').slice(2).join('\n'),
  };
  expect(() => saveStudioBehaviorDefinition(saved, 'module', circular)).toThrow(/Circular/);
});

it.each(['module', 'parent'] as const)(
  'creates a working %s starter and inserts a saved module after its header',
  async (scope) => {
    const save = vi.fn();
    const close = vi.fn();
    render(
      <StudioBehaviorEditor
        graph={graph}
        scope="sprite"
        sourceOnly={{ close }}
        targetLabel="Cast"
        bindings={[]}
        onSaveDefinition={save}
      />,
    );
    fireEvent.change(screen.getByLabelText('Script scope'), { target: { value: scope } });
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'My script' } });
    const picker = screen.getByLabelText('Shared script');
    expect(within(picker).queryByRole('option', { name: /Counter/ })).toBeNull();
    fireEvent.change(picker, { target: { value: moduleSource.id } });
    expect(screen.getByLabelText('Module alias')).toHaveValue('MathLib');
    fireEvent.click(screen.getByRole('button', { name: 'Insert reference' }));
    const input = screen.getByLabelText<HTMLTextAreaElement>('Visual Nerve Script · v4');
    expect(input.value).toContain(scope + '\nuse "library" as MathLib\n');
    if (scope === 'parent') expect(input.value).toContain('set total to total + amount');
    fireEvent.click(screen.getByRole('button', { name: 'Save source' }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ source: input.value }),
      scope,
      undefined,
    );
  },
);

it('inserts multiple instances of one parent and suggests methods only in handlers', () => {
  render(
    <StudioBehaviorEditor
      graph={graph}
      scope="movie"
      targetLabel="Movie"
      bindings={[]}
      onSaveDefinition={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'New Behavior' }));
  for (const name of ['Counter', 'Counter2']) {
    fireEvent.change(screen.getByLabelText('Shared script'), { target: { value: counter.id } });
    expect(screen.getByLabelText('Instance name')).toHaveValue(name);
    fireEvent.click(screen.getByRole('button', { name: 'Insert reference' }));
  }
  const input = screen.getByLabelText<HTMLTextAreaElement>('Visual Nerve Script · v4');
  expect(input.value).toBe(
    'instance Counter = new "counter"\ninstance Counter2 = new "counter"\non startMovie\nend',
  );
  const calls = (source: string) =>
    behaviorCompletions(source, 4, source.length, 'movie', definitions).map(({ label }) => label);
  expect(calls(input.value.replace('\nend', '\n  local n as number = Counter2.'))).toEqual([
    'Counter2.bump()',
  ]);
  expect(calls('instance c = new "counter"\nfunction f() as number\n  return c.')).toEqual([]);
  expect(calls('use "library" as M\nfunction f() as number\n  return M.')).toEqual(['M.double()']);
  const property =
    'parent\nproperty total as number = 0\nfunction bump(amount as number) as number\n  set to';
  expect(
    behaviorCompletions(property, 4, property.length, 'parent').map(({ label }) => label),
  ).toEqual(['total']);
  expect(highlightBehaviorSource(input.value, 4)[0]).toContainEqual({
    kind: 'keyword',
    text: 'new',
  });
});

it('changes and clears a base parent in Cast without losing comments or creating a circular chain', async () => {
  const second = { ...counter, id: 'other', name: 'Another parent' };
  const scripts = setBehaviorLibrary(base, {
    definitions: [...definitions, second, child, grandchild],
    bindings: [],
  });
  const save = vi.fn();
  render(
    <StudioBehaviorEditor
      graph={scripts}
      scope="parent"
      sourceOnly={{ definition: child, close: vi.fn() }}
      targetLabel="Cast"
      bindings={[]}
      onSaveDefinition={save}
    />,
  );
  const picker = screen.getByRole('combobox', { name: 'Base parent' });
  const editor = screen.getByLabelText<HTMLTextAreaElement>('Visual Nerve Script · v4');
  expect(picker).toHaveValue(counter.id);
  expect(within(picker).queryByRole('option', { name: child.name })).toBeNull();
  expect(within(picker).getByRole('option', { name: /Grandchild/ })).toBeDisabled();
  fireEvent.change(picker, { target: { value: '' } });
  expect(editor.value).toBe(
    child.source.replace(' extends "counter"', '').replaceAll('\r\n', '\n'),
  );
  fireEvent.change(picker, { target: { value: counter.id } });
  fireEvent.change(picker, { target: { value: second.id } });
  expect(picker).toHaveValue(second.id);
  fireEvent.click(screen.getByRole('button', { name: 'Save source' }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ source: child.source.replace('"counter"', '"other"') }),
      'parent',
      child,
    ),
  );
  expect(() =>
    saveStudioBehaviorDefinition(scripts, 'parent', {
      ...child,
      source: 'parent extends "grandchild"',
    }),
  ).toThrow(/Circular script import/);
});

it('suggests inherited methods, explicit ancestor calls and only locally declared globals', () => {
  const scripts = [
    {
      ...counter,
      source: counter.source.replace(
        'property total',
        'global hidden as number = 0\nproperty total',
      ),
    },
    child,
    grandchild,
  ];
  const labels = (source: string, scope: 'movie' | 'parent' | 'module' = 'movie') =>
    behaviorCompletions(source, 4, source.length, scope, scripts).map(({ label }) => label);
  const method =
    'parent extends "counter"\nglobal score as number = 1\nfunction read() as number\n  ';
  expect(labels(method + 'set ', 'parent')).toEqual(['the', 'total', 'score']);
  expect(labels(method + 'set the ', 'parent')).toEqual(['trace', 'traceLoad', 'traceLogFile']);
  expect(labels(method + 'return an', 'parent')).toEqual(['ancestor.bump()']);
  expect(labels(method + 'return bu', 'parent')).toEqual(['bump()']);
  expect(labels(method + 'cl', 'parent')).toEqual(['clearGlobals']);
  expect(labels('module\ngl', 'module')).toEqual([]);
  expect(labels('global scores as map of number = ')).toEqual(['{}']);
  const handler =
    'instance left = new "child"\ninstance right = new "grandchild"\nglobal score as number = 0\non movieStarted\n  ';
  expect(labels(handler + 'set score to right.b')).toEqual(['right.bump()']);
  expect(labels(handler + 'set score to left.ancestor.')).toEqual(['left.ancestor.bump()']);
  expect(labels(handler + 'set sc')).toEqual(['scrollTop', 'score']);
  expect(labels(handler + 'set sco')).toEqual(['score']);
  expect(labels(handler + 'ca')).toEqual([
    'cancel timer',
    'cancel timeout',
    'case',
    'call',
    'callAncestor',
  ]);
  expect(labels(handler + 'cas')).toEqual(['case']);
  expect(labels(handler + 'cal')).toEqual(['call', 'callAncestor']);
  expect(labels(handler + 'callAncestor "read", ')).toEqual(['right']);
  expect(labels(handler + 'call "bump", [left, ')).toEqual(['right']);
  expect(labels(handler + 'call "bump", [left, right], sc')).toEqual(['score', 'scrollTop()']);
  expect(labels(handler + 'call "bump", [left, right], sco')).toEqual(['score']);
  expect(
    labels('instance ancestor = new "counter"\non movieStarted\n  local n as number = ancestor.'),
  ).toEqual(['ancestor.bump()']);
  const highlighted = highlightBehaviorSource(method + 'clearGlobals', 4);
  expect(highlighted[0]).toContainEqual({ kind: 'keyword', text: 'extends' });
  expect(highlighted[1]).toContainEqual({ kind: 'keyword', text: 'global' });
  expect(highlighted[3]).toContainEqual({ kind: 'keyword', text: 'clearGlobals' });
});

it('requires the complete saved dependency snapshot, grants only reviewed scripts and respects revocation', async () => {
  useEditor.getState().setGraph(graph);
  const binding = { id: 'attached', definitionId: movie.id, enabled: false, parameters: {} };
  render(
    <StudioBehaviorEditor
      graph={graph}
      scope="movie"
      targetLabel="Movie"
      bindings={[binding]}
      onSaveDefinition={vi.fn()}
    />,
  );
  const picker = screen.getByLabelText('Saved Behavior');
  expect(within(picker).queryByRole('option', { name: 'Counter' })).toBeNull();
  fireEvent.change(picker, { target: { value: movie.id } });
  fireEvent.click(screen.getByRole('button', { name: 'Review saved source' }));
  const review = screen.getByRole('group', { name: 'Review Run' });
  expect(within(review).getByRole('group', { name: 'Shared script · Math Lib' })).toHaveTextContent(
    'return value * 2',
  );
  expect(within(review).getByRole('group', { name: 'Shared script · Counter' })).toHaveTextContent(
    'MathLib.double',
  );
  expect(within(review).queryByText('Other helpers')).toBeNull();
  const changed = { ...moduleSource, source: moduleSource.source.replace('* 2', '* 3') };
  persistedGraph.mockResolvedValueOnce(
    setBehaviorLibrary(graph, { definitions: [changed, counter, movie], bindings: [] }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Allow reviewed sources' }));
  await screen.findByText(/saved source or workspace changed/);
  const allowed = () =>
    definitions.filter((item) => canRunBehavior(graph.diagram.id, item)).map(({ id }) => id);
  expect(allowed()).toEqual([]);
  expect(screen.getByLabelText('Enabled')).toBeDisabled();
  persistedGraph.mockResolvedValueOnce(graph);
  fireEvent.click(screen.getByRole('button', { name: 'Allow reviewed sources' }));
  await waitFor(() => expect(screen.getByLabelText('Enabled')).toBeEnabled());
  expect(allowed()).toEqual(['library', 'counter', 'movie']);
  act(() => revokeBehaviorSource(graph.diagram.id, moduleSource.id));
  expect(screen.getByLabelText('Enabled')).toBeDisabled();
});
