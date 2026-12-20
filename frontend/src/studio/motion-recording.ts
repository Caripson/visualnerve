import { isStudioScoreEffectEnabled } from './score-effects';
import type { Graph } from '../model/types';
import { withStudioProject } from './authoring';
import {
  getStudioProject,
  StudioDocumentError,
  type StudioProjectV1,
  type StudioTrack,
  type StudioKeyframe,
} from './document';
import { canAnimateStudioProperty, projectStudioKeyframes } from './keyframes';
import {
  indexStudioTempoPoints,
  studioTempoRateAt,
  studioScoreTicksPerSecond,
  studioScoreFrameTicks,
} from './score-tempo';

export const studioMotionLimits = { spans: 256, frames: 3600, positions: 20000 } as const;
export type StudioMotionPoint = { xPx: number; yPx: number };
export interface StudioMotionInput {
  sceneId: string;
  firstFrame: number;
  takes: readonly { spanId: string; positions: readonly StudioMotionPoint[] }[];
  keySpacing?: number;
}

function invalid(path: string, message: string): never {
  throw new StudioDocumentError(422, 'STUDIO_INVALID_INPUT', path, message);
}

/** Match selected spans at one playhead and find the first frame we cannot write. */
export function planStudioMotion(
  project: StudioProjectV1,
  sceneId: string,
  firstFrame: number,
  spanIds: readonly string[],
  path = 'motion',
) {
  const scene = project.scenes.find((s) => s.id === sceneId);
  if (!scene) invalid(path + '.sceneId', 'Choose a saved Score scene.');
  if (!Number.isSafeInteger(firstFrame) || firstFrame < 0 || firstFrame >= scene.frameCount)
    invalid(path + '.firstFrame', 'Choose a start frame in this scene.');
  const ids = new Set(spanIds);
  if (!ids.size || ids.size > studioMotionLimits.spans || ids.size !== spanIds.length)
    invalid(path + '.takes', 'Choose 1–256 distinct Score spans.');
  const channels = new Set(project.channels.filter((c) => c.sceneId === sceneId).map((c) => c.id));
  const spans = new Map(
    project.spans.filter((s) => channels.has(s.channelId)).map((s) => [s.id, s]),
  );
  const sprites = new Map(project.sprites.map((s) => [s.id, s]));
  const members = new Map(project.cast.map((m) => [m.id, m]));
  const poses = projectStudioKeyframes(project, { sceneId, frame: firstFrame });
  const targets = spanIds.map((id, i) => {
    const at = path + '.takes.' + i + '.spanId';
    const span = spans.get(id);
    if (!span) invalid(at, 'Choose a span in the selected scene.');
    if (firstFrame < span.firstFrame || firstFrame >= span.endFrame)
      invalid(at, 'Move the playhead to a frame shared by all selected spans.');
    const sprite = sprites.get(span.spriteId)!;
    if (sprite.locked || !canAnimateStudioProperty(project, sprite, 'position'))
      invalid(at, 'Choose unlocked sprites without physics bodies or position bindings.');
    if (members.get(sprite.castId)?.content.kind === 'media')
      invalid(at, 'Choose still artwork instead of a video sprite.');
    return { span, sprite, position: poses.get(sprite.id)!.position };
  });
  const changingChannels = new Set(targets.map((t) => t.span.channelId));
  const changingSprites = new Set(targets.map((t) => t.sprite.id));
  let lastExclusive = Number.MAX_SAFE_INTEGER;
  for (const s of spans.values()) {
    if (
      !ids.has(s.id) &&
      s.firstFrame > firstFrame &&
      (changingChannels.has(s.channelId) || changingSprites.has(s.spriteId))
    )
      lastExclusive = Math.min(lastExclusive, s.firstFrame);
  }
  const maxFrames = Math.min(
    studioMotionLimits.frames,
    Math.floor(studioMotionLimits.positions / ids.size),
    lastExclusive - firstFrame,
  );
  const existingFrames = Math.min(...targets.map((t) => t.span.endFrame)) - firstFrame;
  return { targets, scene, firstFrame, maxFrames, existingFrames, lastExclusive };
}

export type StudioMotionPlan = ReturnType<typeof planStudioMotion>;

export function extendMotionSpans(
  project: StudioProjectV1,
  plan: StudioMotionPlan,
  length: number,
): StudioProjectV1 {
  const endFrame = plan.firstFrame + length;
  if (length <= plan.existingFrames) return project;
  const ids = new Set(plan.targets.map((t) => t.span.id));
  return {
    ...project,
    scenes: project.scenes.map((s) =>
      s.id === plan.scene.id && s.frameCount < endFrame ? { ...s, frameCount: endFrame } : s,
    ),
    spans: project.spans.map((s) =>
      ids.has(s.id) && s.endFrame < endFrame ? { ...s, endFrame } : s,
    ),
  };
}

/** Add all tracks to one candidate graph. Never discard keys or timing outside a take. */
export function recordStudioMotion(graph: Graph, input: StudioMotionInput, path = 'motion'): Graph {
  const project = getStudioProject(graph);
  if (!project) invalid(path, 'Open a Studio project first.');
  const { sceneId, firstFrame, takes, keySpacing = 1 } = input;
  if (!Number.isSafeInteger(keySpacing) || keySpacing < 1 || keySpacing > studioMotionLimits.frames)
    invalid(path + '.keySpacing', 'Choose a key spacing between 1 and 3600 frames.');
  if (!Array.isArray(takes) || !takes.length || takes.length > studioMotionLimits.spans)
    invalid(path + '.takes', 'Choose 1–256 distinct Score spans.');
  const plan = planStudioMotion(
    project,
    sceneId,
    firstFrame,
    takes.map((take) => take?.spanId),
    path,
  );
  const length = takes[0].positions?.length;
  if (!length || length > plan.maxFrames)
    invalid(
      path + '.takes.0.positions',
      length > plan.lastExclusive - firstFrame
        ? 'Another span starts at frame ' +
            plan.lastExclusive +
            '. Shorten the take or move the later span first.'
        : 'Record between 1 and ' + plan.maxFrames + ' frames for this selection.',
    );
  const bySpan = new Map(
    project.tracks?.filter((t) => t.property === 'position').map((t) => [t.spanId, t]),
  );
  const edits = new Map<string, StudioTrack>();
  for (const [index, { span }] of plan.targets.entries()) {
    const { positions } = takes[index];
    const at = path + '.takes.' + index + '.positions';
    if (!Array.isArray(positions) || positions.length !== length)
      invalid(at, 'Provide the same number of frames for each sprite.');
    const track = bySpan.get(span.id);
    const start = firstFrame - span.firstFrame;
    const keys = new Map<number, StudioKeyframe>(track?.keyframes.map((k) => [k.frame, k]));
    let changed = false;
    for (let i = 0; i < length; i++) {
      const point = positions[i];
      if (!Number.isFinite(point?.xPx) || !Number.isFinite(point?.yPx))
        invalid(at + '.' + i, 'Provide finite Stage coordinates.');
      const frame = start + i;
      const key = keys.get(frame);
      if (!key && i % keySpacing !== 0 && i !== length - 1) continue;
      if (
        key &&
        typeof key.value === 'object' &&
        key.value.xPx === point.xPx &&
        key.value.yPx === point.yPx
      )
        continue;
      const value = { xPx: point.xPx, yPx: point.yPx };
      keys.set(frame, key ? { ...key, value } : { id: crypto.randomUUID(), frame, value });
      changed = true;
    }
    if (changed)
      edits.set(span.id, {
        ...(track ?? { id: crypto.randomUUID(), spanId: span.id, property: 'position' }),
        keyframes: [...keys.values()].sort((a, b) => a.frame - b.frame),
      });
  }
  if (!edits.size) return graph;
  const tracks = (project.tracks ?? []).map((t) =>
    t.property === 'position' ? (edits.get(t.spanId) ?? t) : t,
  );
  for (const [id, track] of edits) if (!bySpan.has(id)) tracks.push(track);
  return withStudioProject(graph, { ...extendMotionSpans(project, plan, length), tracks });
}

/** Milliseconds at the start of each recorded frame, plus the exclusive end. */
export function motionTimes(project: StudioProjectV1, plan: StudioMotionPlan) {
  const tempo = indexStudioTempoPoints(
    isStudioScoreEffectEnabled(project, 'tempo') ? project.tempoPoints : undefined,
  ).get(plan.scene.id);
  const times = [0];
  let ticks = 0;
  for (let i = 0; i < plan.maxFrames; i++) {
    const rate = studioTempoRateAt(tempo, plan.firstFrame + i);
    ticks += studioScoreFrameTicks / rate;
    times.push((1000 * ticks) / studioScoreTicksPerSecond);
  }
  return times;
}

export function motionFrameAt(times: readonly number[], milliseconds: number, limit: number) {
  let lo = 0,
    hi = limit;
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (times[mid] <= milliseconds) lo = mid;
    else hi = mid;
  }
  return lo;
}

export type MotionPose = readonly StudioMotionPoint[];
export function shiftedPose(
  base: MotionPose,
  delta: StudioMotionPoint,
  onlyIndex?: number,
): MotionPose {
  return base.map((point, index) =>
    onlyIndex === undefined || onlyIndex === index
      ? { xPx: point.xPx + delta.xPx, yPx: point.yPx + delta.yPx }
      : point,
  );
}

/** Sample on the Score clock, not the display refresh or pointer event rate.
 * Sparse events bracket intermediate frames. An idle pointer holds its last pose. */
export class MotionCapture {
  readonly frames: MotionPose[];
  private previous: StudioMotionPoint = { xPx: 0, yPx: 0 };
  private lastTime = 0;
  constructor(
    private readonly origin: MotionPose,
    private readonly times: readonly number[],
    private readonly limit: number,
  ) {
    this.frames = [origin];
  }
  sample(ms: number, delta: StudioMotionPoint, release = false) {
    const time = Math.max(ms, this.lastTime);
    const frame = motionFrameAt(this.times, time, this.limit);
    for (let i = this.frames.length; i <= frame; i++) {
      const progress = (this.times[i] - this.lastTime) / (time - this.lastTime);
      this.frames.push(
        shiftedPose(this.origin, {
          xPx: this.previous.xPx + (delta.xPx - this.previous.xPx) * progress,
          yPx: this.previous.yPx + (delta.yPx - this.previous.yPx) * progress,
        }),
      );
    }
    this.previous = delta;
    this.lastTime = time;
    if (release) {
      // A quick flick still needs a start and end, unless only one frame is available.
      const last = Math.max(frame, Math.min(1, this.limit - 1));
      this.frames[last] = shiftedPose(this.origin, delta);
    }
    return frame;
  }
}
