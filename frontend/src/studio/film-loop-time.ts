import type { SpriteInstance, StudioFilmLoop, StudioProjectV1 } from './document';

/** An empty channel or a span in a different scene is not an untimed placement. */
export function studioFilmIndex(project: StudioProjectV1) {
  const members = new Map<string, StudioFilmLoop>();
  for (const { id, content } of project.cast)
    if (content.kind === 'filmLoop') members.set(id, content);
  if (!members.size) return;
  return { members, scheduled: new Set(project.spans.map(({ spriteId }) => spriteId)) };
}

/** Visuals and audio both sample the placement's local Score. A one-shot holds
 * its final image beyond the last frame, but its audio must end. */
export function studioFilmSample(loop: StudioFilmLoop, sprite: SpriteInstance, elapsed: number) {
  const count = loop.source.scene.frameCount;
  const start = sprite.filmLoop?.startFrame ?? 0;
  if (!(sprite.filmLoop?.loop ?? loop.loop)) {
    const ended = elapsed >= count - start;
    return { frame: ended ? count - 1 : start + elapsed, cycle: 0, ended };
  }
  // Reduce before adding the phase, also for very long host scenes.
  const local = (elapsed % count) + start;
  return {
    frame: local % count,
    cycle: Math.floor(elapsed / count) + Math.floor(local / count),
    ended: false,
  };
}
