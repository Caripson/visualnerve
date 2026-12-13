import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { authored, openWorkspace } from './fixtures';
import { tempoScoreFixture } from './tempo-score-fixture';

export async function presentationBindingFixture() {
  const { envelope, workId, seed, durationSeconds, scenarioId, scenarioName } =
    await tempoScoreFixture();
  const project = authored(envelope);
  const title = 'Studio · Checkout presentation bindings';
  envelope.graph.diagram.name = title;
  project.stageFrame = { widthPx: 360, heightPx: 220, background: '#ffffff' };
  const addArtwork = (name: string, xPx: number, yPx: number, opacity: number) => {
    const id = randomUUID();
    const castId = randomUUID();
    project.cast.push({
      id: castId,
      name,
      content: { kind: 'shape', shape: 'rectangle', style: { fill: '#226688' } },
    });
    project.sprites.push({
      id,
      castId,
      name,
      opacity,
      transform: { xPx, yPx, widthPx: 64, heightPx: 42, rotationRad: 0 },
    });
    return id;
  };
  const queueSprite = addArtwork('Checkout queue meter', 30, 104, 0.85);
  const bodySprite = addArtwork('Physics position meter', 40, 166, 1);
  const bodyId = randomUUID();
  project.physics = { id: randomUUID(), pixelsPerMetre: 20, gravityMps2: 0 };
  // There is no sprite linked to this body; the binding is its dependency in the package.
  project.bodies = [
    {
      id: bodyId,
      type: 'kinematic',
      pose: { xM: 1.5, yM: -2, rotationRad: 0 },
      velocity: { xMps: 0.4, yMps: 0, angularRadps: 0 },
      collider: { id: randomUUID(), kind: 'rectangle', widthM: 1, heightM: 1 },
      restitution: 0,
      friction: 0,
    },
  ];
  const queueBinding = {
    id: randomUUID(),
    spriteId: queueSprite,
    source: { kind: 'work', nodeId: workId, metric: 'queueLength' },
    min: 0,
    max: 24,
    target: { kind: 'opacity', from: 0, to: 1 },
  } as const;
  const bodyBinding = {
    id: randomUUID(),
    spriteId: bodySprite,
    source: { kind: 'body', bodyId, metric: 'xM' },
    min: 1,
    max: 3,
    target: { kind: 'position', from: { xPx: 80, yPx: 166 }, to: { xPx: 280, yPx: 166 } },
  } as const;
  return {
    envelope,
    title,
    sceneId: project.scenes[0].id,
    workId,
    bodyId,
    queueSprite,
    bodySprite,
    queueBinding,
    bodyBinding,
    seed,
    durationSeconds,
    scenarioId,
    scenarioName,
  };
}

export async function openPresentationBindingFixture(
  page: Page,
  { envelope, title }: Awaited<ReturnType<typeof presentationBindingFixture>>,
) {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'checkout-presentation-bindings.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  return password;
}
