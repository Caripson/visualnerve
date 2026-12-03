import { randomUUID } from 'node:crypto';
import { getStudioProject } from '../../src/studio/document';
import { tempoScoreFixture } from './tempo-score-fixture';

export async function transitionScoreFixture() {
  const { envelope, seed, durationSeconds, scenarioId, scenarioName, workId } =
    await tempoScoreFixture();
  const { graph } = envelope;
  const title = 'Studio · Checkout transitions';
  graph.diagram.name = title;
  const project = getStudioProject(graph)!;
  project.stageFrame = { widthPx: 240, heightPx: 160, background: '#203040' };
  project.cast = [];
  project.sprites = [];
  project.spans = [];
  delete project.tracks;
  for (const [name, fill, xPx, yPx] of [
    ['Back artwork', '#20a060', 18, 22],
    ['Front artwork', '#e06020', 34, 38],
  ] as const) {
    const castId = randomUUID();
    project.cast.push({
      id: castId,
      name,
      content: { kind: 'shape', shape: 'rectangle', style: { fill } },
    });
    project.sprites.push({
      id: randomUUID(),
      castId,
      name,
      opacity: 1,
      transform: { xPx, yPx, widthPx: 90, heightPx: 68, rotationRad: 0 },
    });
  }
  const { id: sceneId, name: sceneName } = project.scenes[0];
  const fadeIn = {
    id: randomUUID(),
    sceneId,
    frame: 4,
    durationFrames: 4,
    kind: 'fadeIn',
  } as const;
  const fadeOut = {
    id: randomUUID(),
    sceneId,
    frame: 28,
    durationFrames: 6,
    kind: 'fadeOut',
  } as const;
  return {
    envelope,
    fadeIn,
    fadeOut,
    sceneName,
    seed,
    durationSeconds,
    title,
    scenarioId,
    scenarioName,
    workId,
  };
}
