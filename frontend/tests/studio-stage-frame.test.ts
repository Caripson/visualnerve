import { expect, it } from 'vitest';
import { blankGraph, newNode, type Graph } from '../src/model/types';
import { withStudioProject } from '../src/studio/authoring';
import { emptyStudioProject, getStudioProject, validateStudioGraph } from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import { setStudioStageFrame } from '../src/studio/stage-frame-authoring';

const frame = { widthPx: 1280, heightPx: 720, background: '#FaFaFa' };

it('preserves freely fitted Stage for older projects and sets or clears only the authored frame', () => {
  const graph = blankGraph('Stage layout');
  graph.nodes.push(newNode(graph.diagram.id));
  expect(setStudioStageFrame(graph, undefined)).toBe(graph);
  const introduced = setStudioStageFrame(graph, frame);
  expect(getStudioProject(introduced)).toEqual({ ...emptyStudioProject(), stageFrame: frame });
  expect(introduced.nodes).toBe(graph.nodes);

  const older = withStudioProject(graph, {
    ...emptyStudioProject(),
    scenes: [{ id: crypto.randomUUID(), name: 'Opening', frameCount: 30 }],
  });
  expect(getStudioProject(older)?.stageFrame).toBeUndefined();
  expect(setStudioStageFrame(older, undefined)).toBe(older);
  const input = { ...frame };
  const changed = setStudioStageFrame(older, input);
  input.widthPx = 64;
  expect(getStudioProject(changed)?.stageFrame).toEqual(frame);
  expect(setStudioStageFrame(changed, frame)).toBe(changed);
  const reopened: Graph = JSON.parse(JSON.stringify(changed));
  validateStudioGraph(reopened);
  expect(getStudioProject(reopened)?.stageFrame).toEqual(frame);
  expect(
    getStudioProject(remapStudioGraph(reopened, new Map(), { clone: true }))?.stageFrame,
  ).toEqual(frame);
  expect(setStudioStageFrame(changed, undefined)).toEqual(older);
});

it('validates exact Stage dimensions and background while keeping future project fields inert', () => {
  const graph = withStudioProject(blankGraph('Stage layout'), emptyStudioProject());
  const test = (patch: Record<string, unknown>, key: string) => {
    const invalid = { ...frame, ...patch };
    expect(() => setStudioStageFrame(graph, invalid)).toThrow(
      expect.objectContaining({
        status: 422,
        issues: [expect.objectContaining({ path: `diagram.settings.studio.stageFrame.${key}` })],
      }),
    );
  };
  for (const widthPx of [0, -1, 8193, 10.1, '1280', Number.MAX_SAFE_INTEGER + 1])
    test({ widthPx }, 'widthPx');
  test({ heightPx: 8193 }, 'heightPx');
  for (const background of ['red', '#abc', '#abcdabcd', 'Transparent', '#ffffff\n', null])
    test({ background }, 'background');
  const valid = { widthPx: 1, heightPx: 8192, background: 'transparent' };
  expect(getStudioProject(setStudioStageFrame(graph, valid))?.stageFrame).toEqual(valid);
  const withOrigin = { ...frame, xPx: 12 };
  expect(() => setStudioStageFrame(graph, withOrigin)).toThrow(
    'only the width, height and background',
  );

  const future = structuredClone(graph);
  future.diagram.settings.studio = { ...emptyStudioProject(), stageFrame: withOrigin };
  validateStudioGraph(future);
  expect(getStudioProject(future)).toBeUndefined();
  expect(remapStudioGraph(future, new Map())).toBe(future);
  expect(() => setStudioStageFrame(future, undefined)).toThrow('Open a supported Studio project');
});
