import { afterEach, expect, it, vi } from 'vitest';
import { getStudioProject } from '../src/studio/document';
import { createStudioPhysicsExample } from '../src/studio/physics-examples';
import { projectStudioPlayer } from '../src/studio/player/document';
import {
  discardPreparedStudioPlayerPackage,
  getPreparedStudioPlayerPackage,
  stageStudioPlayerPackage,
  subscribePreparedStudioPlayerPackage,
} from '../src/studio/player/preparations';
import type { ReviewedStudioPlayerPackage } from '../src/studio/player/review';

const runtimeId = 'c'.repeat(64);

function review(): ReviewedStudioPlayerPackage {
  const graph = createStudioPhysicsExample('bounce');
  const [scene] = getStudioProject(graph)!.scenes;
  return {
    ...projectStudioPlayer(
      graph,
      { sceneIds: [scene.id], explainStepIds: [], controlIds: [] },
      { seed: 1, durationSeconds: 2 },
    ),
    archive: new Blob(['archive'], { type: 'application/zip' }),
    manifest: {
      format: 'visual-nerve-player',
      formatVersion: 1,
      hostVersion: 1,
      studioSchemaVersion: 1,
      revision: { diagramId: graph.diagram.id, version: graph.diagram.version },
      languageVersions: [],
      runtime: {
        format: 'visual-nerve-player-runtime',
        formatVersion: 1,
        id: runtimeId,
        files: [],
      },
      content: { path: 'content.json', bytes: 1, sha256: 'a'.repeat(64) },
      media: [],
    },
  };
}

function authorityFixture() {
  const life = new AbortController();
  const guard = {
    signal: life.signal,
    check: vi.fn(async () => life.signal.throwIfAborted()),
    assertCurrent: () => life.signal.throwIfAborted(),
  };
  const dispose = vi.fn(() => life.abort());
  return { life, guard, dispose, create: vi.fn(async () => ({ guard, dispose })) };
}

afterEach(() => {
  const current = getPreparedStudioPlayerPackage();
  if (current) discardPreparedStudioPlayerPackage(current.summary.id);
});

it('retains the archive after the POST lease ends and drops it when the originating grant ends', async () => {
  const archive = review();
  const authority = authorityFixture();
  const grant = new AbortController();
  const request = new AbortController();
  const observed = vi.fn();
  const unsubscribe = subscribePreparedStudioPlayerPackage(observed);
  try {
    const summary = await stageStudioPlayerPackage(
      authority.create,
      grant.signal,
      request.signal,
      async () => archive,
    );
    expect(summary).toEqual({
      id: expect.any(String),
      diagramId: archive.manifest.revision.diagramId,
      baseVersion: archive.manifest.revision.version,
      archiveBytes: archive.archive.size,
      runtimeId,
    });
    const opened = getPreparedStudioPlayerPackage()!;
    expect(opened.reviewed).toBe(archive);
    request.abort();
    expect(opened.signal.aborted).toBe(false);
    await opened.check();
    grant.abort();
    expect(opened.signal.aborted).toBe(true);
    expect(getPreparedStudioPlayerPackage()).toBeUndefined();
    expect(authority.dispose).toHaveBeenCalledOnce();
    expect(observed).toHaveBeenCalledTimes(2);
  } finally {
    unsubscribe();
  }
});

it('stages one build at a time and replaces an existing proposal only after success', async () => {
  const original = authorityFixture();
  const replacement = authorityFixture();
  const rejected = authorityFixture();
  const grant = new AbortController();
  const build = async () => review();
  const originalId = (
    await stageStudioPlayerPackage(original.create, grant.signal, undefined, build)
  ).id;
  const opened = getPreparedStudioPlayerPackage()!;
  await expect(
    stageStudioPlayerPackage(rejected.create, grant.signal, undefined, async () => {
      throw new Error('Artifact unavailable');
    }),
  ).rejects.toThrow('Artifact unavailable');
  expect(getPreparedStudioPlayerPackage()).toBe(opened);
  expect(rejected.dispose).toHaveBeenCalledOnce();

  const replacementReady = stageStudioPlayerPackage(
    replacement.create,
    grant.signal,
    undefined,
    build,
  );
  await expect(
    stageStudioPlayerPackage(rejected.create, grant.signal, undefined, build),
  ).rejects.toMatchObject({ status: 409, code: 'STUDIO_PLAYER_PREPARATION_BUSY' });
  const newId = (await replacementReady).id;
  expect(opened.signal.aborted).toBe(true);
  expect(discardPreparedStudioPlayerPackage(originalId)).toBe(false);
  expect(getPreparedStudioPlayerPackage()?.summary.id).toBe(newId);
  replacement.life.abort();
  expect(getPreparedStudioPlayerPackage()).toBeUndefined();
  expect(replacement.dispose).toHaveBeenCalledOnce();
});
