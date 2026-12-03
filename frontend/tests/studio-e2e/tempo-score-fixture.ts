import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { getStudioProject, type StudioEnvelope } from '../../src/studio/document';

export async function tempoScoreFixture() {
  const file = new URL('../fixtures/studio/queue-score.json', import.meta.url);
  const envelope = JSON.parse(await readFile(file, 'utf8')) as StudioEnvelope;
  const { graph } = envelope;
  const title = 'Studio · Checkout tempo';
  const seed = 42;
  const durationSeconds = 1.05;
  const scenarioId = 'two-checkout-staff';
  const scenarioName = 'Two checkout staff';
  const { id: workId } = graph.simulation!.nodes.find(({ type }) => type === 'work')!;
  graph.diagram.name = title;
  graph.simulation!.defaults = { ...graph.simulation!.defaults, seed, durationSeconds };
  graph.simulation!.scenarios = [
    {
      id: scenarioId,
      name: scenarioName,
      overrides: { nodes: { [workId]: { work: { capacity: 2 } } } },
    },
  ];
  const project = getStudioProject(graph)!;
  delete project.cues;
  const point = { id: randomUUID(), sceneId: project.scenes[0].id, frame: 4, rate: 2 } as const;
  return { envelope, point, seed, durationSeconds, title, scenarioId, scenarioName, workId };
}
