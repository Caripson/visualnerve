import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { StudioPlayerEconomicsReview } from '../src/studio/StudioPlayerEconomicsReview';
import { getStudioProject } from '../src/studio/document';
import { createStudioExploreExample } from '../src/studio/explore-examples';
import { projectStudioPlayer, validateStudioPlayerContent } from '../src/studio/player/document';

it('omits empty economics and reviews a retained scenario from legacy package content', () => {
  const graph = createStudioExploreExample('queue');
  const model = graph.simulation!;
  const project = getStudioProject(graph)!;
  const { container, rerender } = render(<StudioPlayerEconomicsReview model={model} />);
  expect(container).toBeEmptyDOMElement();

  model.scenarios = [
    { id: 'legacy', name: 'Archived budget', overrides: { economics: { maximumBudget: 0 } } },
    { id: 'omitted', name: 'Private budget', overrides: { economics: { maximumBudget: 20 } } },
  ];
  const { content } = projectStudioPlayer(
    graph,
    { sceneIds: [], explainStepIds: [], controlIds: [project.exploreControls![0].id] },
    { seed: 42, durationSeconds: 30, scenarioId: 'legacy' },
  );
  delete content.exposedScenarioIds;
  const legacy = validateStudioPlayerContent(content);
  rerender(<StudioPlayerEconomicsReview model={legacy.graph.simulation!} />);

  const open = (label: string) => {
    const details = screen.getByText(label, { exact: true }).closest('details')!;
    details.open = true;
    fireEvent(details, new Event('toggle'));
  };
  open('Included model budget and costs');
  expect(screen.queryByText('Base scenario costs')).toBeNull();
  expect(screen.queryByText('Scenario cost overrides · Private budget')).toBeNull();
  open('Scenario cost overrides · Archived budget');
  expect(screen.getByText('Maximum budget')).toBeVisible();
  expect(screen.getByText('0 SEK')).toBeVisible();
});
