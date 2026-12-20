import type { RuntimeSprite } from './runtime-sprites';
import type { StudioGifAction } from '../behaviors/language';
import type { StudioAnimatedGif, StudioGifPlayback } from './document';
import type { StudioScoreProgram, StudioScoreProjection } from './score-runtime';
import type { StudioTempoPoint } from './score-tempo';
import type { ScorePuppets } from './score-puppets';
import { studioGifSample, studioGifSeekTicks, type StudioGifFrame } from './gif-time';

interface Placement {
  gif: StudioAnimatedGif;
  settings?: StudioGifPlayback;
}

interface Clock {
  spanId?: string;
  origin: number;
  override?: StudioGifPlayback;
  cycle?: number;
  firstFrame: number;
}

/** One source clock per placement. The run tick keeps advancing during a Score
 * hold. A direct jump or a new span samples the destination's authored time. */
export function createScoreGifs(
  program: StudioScoreProgram,
  tempos: ReadonlyMap<string, readonly StudioTempoPoint[]>,
  pins?: ScorePuppets,
) {
  const sources = new Map<string, StudioAnimatedGif>();
  for (const { id, content } of program.cast ?? []) {
    if (content.kind === 'animatedGif') sources.set(id, content);
  }
  if (!sources.size) return;
  const placements = new Map<string, Placement>();
  for (const sprite of program.sprites ?? []) {
    const gif = sources.get(sprite.castId);
    if (gif) placements.set(sprite.id, { gif, settings: sprite.gif });
  }
  // A movie script can be the only source of placements for this Cast.
  const runtime = new Map<string, Clock>();
  const untimed = new Set(placements.keys());
  const spans = new Map<
    string,
    { spriteId: string; firstFrame: number; sourceOffsetFrames?: number }
  >();
  for (const span of program.spans ?? []) {
    if (!placements.has(span.spriteId)) continue;
    untimed.delete(span.spriteId);
    spans.set(span.id, span);
  }

  let active = new Map<string, Clock>();
  // Placement time belongs to the new sprite, independently of playhead
  // jumps and Score holds. Repositioning the same occupant keeps its clock.
  function changePlacement(
    before: RuntimeSprite | undefined,
    after: RuntimeSprite | undefined,
    tick: number,
    scoreFrame: number,
  ) {
    if (before?.spriteId === after?.spriteId) return;
    if (before && runtime.delete(before.spriteId)) placements.delete(before.spriteId);
    if (!after) return;
    const gif = sources.get(after.castId);
    if (!gif) return;
    placements.set(after.spriteId, { gif });
    runtime.set(after.spriteId, { origin: tick, firstFrame: scoreFrame });
  }
  function arrive(
    { position, activeSpanIds }: StudioScoreProjection,
    tick: number,
    continuous: boolean,
  ) {
    const next = new Map<string, Clock>();
    function visit(id: string, firstFrame: number, spanId?: string, offset = 0) {
      const current = active.get(id);
      if (continuous && current && current.spanId === spanId) {
        next.set(id, current);
        return;
      }
      const frame = pins?.get(id)?.frame ?? position.frame;
      const elapsed = studioGifSeekTicks(tempos.get(position.sceneId), firstFrame, frame, offset);
      next.set(id, { spanId, firstFrame: firstFrame - offset, origin: tick - elapsed });
    }
    for (const id of untimed) visit(id, 0);
    for (const spanId of activeSpanIds) {
      const span = spans.get(spanId);
      if (span) visit(span.spriteId, span.firstFrame, spanId, span.sourceOffsetFrames);
    }
    active = next;
  }
  function read(spriteId: string, clock: Clock, tick: number, scoreFrame: number) {
    const { gif, settings } = placements.get(spriteId)!;
    const frame = pins?.get(spriteId)?.frame ?? scoreFrame;
    return studioGifSample(
      gif,
      clock.override ?? settings,
      tick - clock.origin,
      Math.max(0, frame - clock.firstFrame),
      clock.cycle,
    );
  }

  function control(action: StudioGifAction, tick: number, scoreFrame: number) {
    const { spriteId } = action;
    const placement = placements.get(spriteId);
    if (!placement) throw new Error('Choose an animated GIF sprite.');
    const clock = active.get(spriteId) ?? runtime.get(spriteId);
    if (!clock) return;
    const { frame, cycle, status } = read(spriteId, clock, tick, scoreFrame);
    const length = placement.gif.frames.length;
    let startFrame = 0;
    let firstCycle = 0;
    let paused = status === 'paused';
    switch (action.kind) {
      case 'setGifFrame':
        if (action.frame < 0 || action.frame >= length || !Number.isSafeInteger(action.frame))
          throw new Error('Choose a GIF frame from 0 to ' + (length - 1) + '.');
        startFrame = action.frame;
        break;
      case 'rewindGif':
        break;
      case 'pauseGif':
        if (status !== 'playing') return 'GIF is already stationary.';
        paused = true;
        startFrame = frame;
        firstCycle = cycle;
        break;
      case 'resumeGif':
        if (!paused) return 'GIF is not paused.';
        // Director resumes at the following image, retaining the repeat budget.
        paused = false;
        startFrame = (frame + 1) % length;
        firstCycle = cycle + Number(startFrame === 0);
        break;
    }
    clock.origin = tick;
    clock.firstFrame = pins?.get(spriteId)?.frame ?? scoreFrame;
    clock.override = { ...placement.settings, startFrame, paused };
    clock.cycle = firstCycle;
    return 'GIF frame ' + read(spriteId, clock, tick, scoreFrame).frame + '.';
  }

  function sample(tick: number, scoreFrame: number): StudioGifFrame[] {
    const frames: StudioGifFrame[] = [];
    for (const clocks of [active, runtime])
      for (const [spriteId, clock] of clocks) {
        const { frame, status } = read(spriteId, clock, tick, scoreFrame);
        frames.push({ spriteId, frame, status });
      }
    return frames;
  }
  return {
    arrive,
    sample,
    control,
    changePlacement,
    hasRuntimeSprite: (id: string) => runtime.has(id),
    reset: () => {
      active.clear();
      for (const id of runtime.keys()) placements.delete(id);
      runtime.clear();
    },
    replay: () => structuredClone([...active, ...runtime]),
  };
}
