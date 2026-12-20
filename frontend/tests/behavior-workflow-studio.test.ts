import { afterEach, expect, it, vi } from 'vitest';
import { setBehaviorLibrary } from '../src/behaviors/document';
import { allowReviewedBehaviorSource } from '../src/behaviors/interaction';
import { builtInBehaviorTemplates } from '../src/behaviors/templates';
import { revokeBehaviorSource } from '../src/behaviors/trust';
import {
  applyWorkflowReview,
  cancelWorkflow,
  dismissWorkflowReview,
  runApprovedWorkflow,
  workflowRuns,
} from '../src/behaviors/workflow-runner';
import { blankGraph } from '../src/model/types';
import { useEditor } from '../src/state/editor';
import { workspace } from '../src/storage/workspace';
import { withStudioProject } from '../src/studio/authoring';
import { emptyStudioProject, getStudioProject } from '../src/studio/document';
import { projectStudioKeyframes } from '../src/studio/keyframes';

vi.mock('../src/behaviors/feature', () => ({ behaviorsEnabled: true }));
vi.mock(import('../src/studio/feature'), async (original) => ({
  ...(await original()),
  studioEnabled: true,
}));

afterEach(() => {
  useEditor.getState().setGraph(null);
  useEditor.setState({ privacyAcknowledged: false });
  vi.restoreAllMocks();
});

const template = builtInBehaviorTemplates.find(({ id }) => id === 'builtin:animate-chart-node')!;
const revision = template.revisions.at(-1)!;
const report = () => workflowRuns.getState().report;
const appendAction = (action: string) => revision.source.replace(/\nend$/, `\n  ${action}\nend`);

function openWorkflow(source = revision.source, graph = blankGraph('Launch rehearsal')) {
  const definition = {
    id: 'animate',
    name: template.name,
    version: revision.languageVersion,
    source,
  };
  const diagramId = graph.diagram.id;
  useEditor
    .getState()
    .setGraph(setBehaviorLibrary(graph, { definitions: [definition], bindings: [] }));
  useEditor.setState({ privacyAcknowledged: true });
  expect(allowReviewedBehaviorSource(diagramId, definition)).toBe(true);
  return {
    original: useEditor.getState().graph!,
    run: () => runApprovedWorkflow(diagramId, definition.id, {}),
  };
}

async function review(source = revision.source) {
  const { original, run } = openWorkflow(source);
  const pending = run();
  await vi.waitFor(() => expect(report()?.status).toBe('review'), { interval: 5 });
  return { original, pending, ...report()! };
}

it('reviews the template and applies two placements on separate layers as one undoable edit', async () => {
  const save = vi
    .spyOn(workspace, 'applyStudioWorkflow')
    .mockImplementation(async (label, original, planned, checkPlan) => {
      checkPlan();
      expect(useEditor.getState().graph).toBe(original);
      useEditor.getState().command(label, () => planned);
    });
  expect(template).toMatchObject({ category: 'workflow', studioOnly: true });
  const { original, pending, id, trace } = await review(
    appendAction('place node card in scene "Launch" from 0 for 60 frames at 330 210 as "Echo"'),
  );
  expect(report()?.review).toEqual({ changes: true });
  expect(trace).toHaveLength(6);
  expect(trace.every(({ outcome }) => outcome === 'ready')).toBe(true);
  expect(useEditor.getState().graph).toBe(original);
  expect(useEditor.getState().history).toHaveLength(0);
  expect(save).not.toHaveBeenCalled();

  applyWorkflowReview('wrong-review-id');
  dismissWorkflowReview(original.diagram.id, 'another-definition');
  await Promise.resolve();
  expect(report()?.status).toBe('review');
  applyWorkflowReview(id);
  await pending;
  expect(save).toHaveBeenCalledOnce();
  expect(report()?.status).toBe('complete');
  expect(report()?.trace.every(({ outcome }) => outcome === 'applied')).toBe(true);
  const { graph, history } = useEditor.getState();
  expect(history).toHaveLength(1);
  expect(graph!.nodes).toMatchObject([{ title: 'Lift off', x: 40, y: 60 }]);
  const project = getStudioProject(graph!)!;
  expect(project.scenes).toMatchObject([{ name: 'Launch', frameCount: 90 }]);
  expect(project.cast).toMatchObject([{ name: 'Lift off', content: { kind: 'chartNode' } }]);
  const shared = { nodeId: graph!.nodes[0].id, castId: project.cast[0].id };
  expect(project.sprites).toMatchObject([
    { ...shared, name: 'Fly in' },
    { ...shared, name: 'Echo' },
  ]);
  expect(project.channels).toMatchObject([{ name: 'Fly in' }, { name: 'Echo' }]);
  expect(project.spans).toMatchObject(
    project.sprites.map(({ id }, index) => ({
      spriteId: id,
      channelId: project.channels[index].id,
    })),
  );
  const at = (frame: number) =>
    projectStudioKeyframes(project, { sceneId: project.scenes[0].id, frame });
  const [fly, echo] = project.sprites;
  expect(at(9).has(fly.id)).toBe(false);
  expect(at(10).get(fly.id)?.position).toEqual({ xPx: 120, yPx: 160 });
  expect(at(40).get(echo.id)?.position).toEqual({ xPx: 330, yPx: 210 });
  expect(at(69).get(fly.id)?.position).toEqual({ xPx: 450, yPx: 250 });
  expect(at(70).size).toBe(0);

  useEditor.getState().undo();
  expect(useEditor.getState().graph?.nodes).toEqual([]);
  expect(useEditor.getState().graph?.diagram.settings).toEqual(original.diagram.settings);
  useEditor.getState().redo();
  expect(useEditor.getState().graph?.nodes).toEqual(graph!.nodes);
  expect(getStudioProject(useEditor.getState().graph!)).toEqual(project);
});

it.each(['cancel', 'dismiss', 'revoke'])(
  'discards the entire pending plan on %s',
  async (action) => {
    const { original, pending, id, diagramId, definitionId } = await review();
    if (action === 'cancel') cancelWorkflow();
    if (action === 'dismiss') dismissWorkflowReview(diagramId, definitionId);
    if (action === 'revoke') revokeBehaviorSource(diagramId, definitionId);
    await pending;
    applyWorkflowReview(id);
    expect(report()?.status).toBe('cancelled');
    expect(useEditor.getState().graph).toBe(original);
    expect(useEditor.getState().history).toHaveLength(0);
  },
);

it('preserves intervening edits and refuses to apply a stale review', async () => {
  const { pending, id } = await review();
  useEditor.getState().command('Rename', (graph) => ({
    ...graph,
    diagram: { ...graph.diagram, name: 'New title' },
  }));
  const edited = useEditor.getState().graph;
  applyWorkflowReview(id);
  await pending;
  expect(report()).toMatchObject({
    status: 'error',
    message: expect.stringMatching(/diagram changed/i),
  });
  expect(useEditor.getState().graph).toBe(edited);
  expect(useEditor.getState().history).toHaveLength(1);
});

it.each([
  ['span overflow', revision.source.replace('from 10', 'from 31'), 4, /entire placement must fit/],
  ['invalid offset', revision.source.replace('at 59', 'at 60'), 6, /frame offset from 0 to 59/],
  [
    'duplicate scene',
    appendAction('create scene "Launch" frames 2'),
    7,
    /different name for each scene/,
  ],
  [
    'duplicate placement',
    appendAction('place node card in scene "Launch" from 0 for 3 frames at 0 0 as "Fly in"'),
    7,
    /different name for each placement/,
  ],
] as const)('rejects %s without applying earlier actions', async (_, source, line, message) => {
  const { original, run } = openWorkflow(source);
  await run();
  expect(report()).toMatchObject({
    status: 'error',
    location: { line, column: 3, message: expect.stringMatching(message) },
    trace: [{ line, outcome: 'rejected' }],
  });
  expect(useEditor.getState().graph).toBe(original);
  expect(useEditor.getState().history).toHaveLength(0);
});

it('does not resolve a placement against a pre-existing scene of the same name', async () => {
  const graph = withStudioProject(blankGraph('Previous launch'), {
    ...emptyStudioProject(),
    scenes: [{ id: crypto.randomUUID(), name: 'Launch', frameCount: 90 }],
  });
  const { original, run } = openWorkflow(
    revision.source.replace('  create scene "Launch" frames 90\n', ''),
    graph,
  );
  await run();
  expect(report()).toMatchObject({
    status: 'error',
    location: { line: 3, message: expect.stringMatching(/Create the named scene earlier/) },
  });
  expect(useEditor.getState().graph).toBe(original);
  expect(useEditor.getState().history).toHaveLength(0);
});
