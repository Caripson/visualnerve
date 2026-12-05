import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { getStudioProject } from '../src/studio/document';
import { createStudioExploreExample } from '../src/studio/explore-examples';
import { projectStudioPlayer } from '../src/studio/player/document';
import { StudioPlayerModelContentReview } from '../src/studio/StudioPlayerModelContentReview';

it('discloses a retained model node description when it differs from its Chart description', async () => {
  const graph = createStudioExploreExample('queue');
  const project = getStudioProject(graph)!;
  const scene = { id: crypto.randomUUID(), name: 'Published', frameCount: 60 };
  project.scenes.push(scene);
  const { nodes } = graph.simulation!;
  const modelNode = nodes.find(({ type }) => type === 'source')!;
  const mirrored = nodes.find(({ type }) => type === 'work')!;
  modelNode.description = 'Model-only text.\n  Indented operating note.';
  graph.nodes.find(({ id }) => id === modelNode.id)!.description = 'Different Chart description.';
  mirrored.description = graph.nodes.find(({ id }) => id === mirrored.id)!.description =
    'Shared Chart and model description.';
  const { content } = projectStudioPlayer(
    graph,
    { sceneIds: [scene.id], explainStepIds: [], controlIds: [] },
    { seed: 1, durationSeconds: 2 },
  );
  const { container } = render(<StudioPlayerModelContentReview graph={content.graph} />);
  fireEvent.click(screen.getByText('Included model descriptions', { exact: true }));
  expect(await screen.findByText(`Model node · ${modelNode.name}`)).toBeVisible();
  expect(container.querySelector('dd')?.textContent).toBe(modelNode.description);
  expect(screen.queryByText(`Model node · ${mirrored.name}`)).not.toBeInTheDocument();
});
