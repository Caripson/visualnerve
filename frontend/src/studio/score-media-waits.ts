import type {
  CastMember,
  ScoreChannel,
  ScoreSpan,
  SpriteInstance,
  StudioAudioClip,
} from './document';
import type { StudioMediaAssetV1, StudioMediaCuePoint } from './media-definition';
import type { StudioScoreMediaWaitAction, StudioScorePosition } from './score-runtime';
import { studioScoreFrameTicks, studioScoreTicksPerSecond } from './score-tempo';

export interface StudioMediaWaitProject {
  cast?: readonly CastMember[];
  mediaAssets?: readonly StudioMediaAssetV1[];
  sprites?: readonly SpriteInstance[];
  audioClips?: readonly StudioAudioClip[];
  channels?: readonly ScoreChannel[];
  spans?: readonly ScoreSpan[];
}

export interface StudioMediaWaitChoice {
  target: StudioScoreMediaWaitAction['target'];
  targetId: string;
  castId: string;
  name: string;
  /** Absolute source ticks, from the current frame up to the exclusive end. */
  sourceTick: number;
  endTick: number;
  cuePoints: StudioMediaCuePoint[];
}

const ticksPerMs = studioScoreTicksPerSecond / 1000;

function index<T extends { id: string }>(entries?: readonly T[]) {
  return new Map(entries?.map((item) => [item.id, item]));
}

/** Reuse the placement indexes while validating or running a whole Score. */
export function createMediaWaitResolver(project: StudioMediaWaitProject) {
  const members = index(project.cast);
  const originals = index(project.mediaAssets);
  const sounds = index(project.audioClips);
  const spans = index(project.spans);
  const sprites = index(project.sprites);
  const channels = index(project.channels);

  return (
    { sceneId, frame }: StudioScorePosition,
    { target, targetId }: Pick<StudioScoreMediaWaitAction, 'target' | 'targetId'>,
  ): StudioMediaWaitChoice | undefined => {
    const placement = target === 'audio' ? sounds.get(targetId) : spans.get(targetId);
    if (
      !placement ||
      !Number.isSafeInteger(frame) ||
      frame < placement.firstFrame ||
      frame >= placement.endFrame
    )
      return;
    const audio = 'castId' in placement;
    if ((audio ? placement.sceneId : channels.get(placement.channelId)?.sceneId) !== sceneId)
      return;
    const source = audio ? placement : sprites.get(placement.spriteId);
    if (!source) return;
    const { castId, name } = source;
    const content = members.get(castId)?.content;
    if (content?.kind !== 'media') return;
    const asset = originals.get(content.assetId);
    if (!asset || asset.kind !== target) return;

    // Keep fractional milliseconds at frame boundaries until after the comparison.
    const offset = (audio ? placement.offsetFrames : placement.sourceOffsetFrames) ?? 0;
    const at = (frame: number) => (offset + (frame - placement.firstFrame)) * studioScoreFrameTicks;
    const sourceTick = at(frame);
    const endTick = Math.min(asset.durationMs * ticksPerMs, at(placement.endFrame));
    if (sourceTick >= endTick) return;
    const cuePoints = (content.cuePoints ?? []).filter(
      ({ timeMs }) => sourceTick <= timeMs * ticksPerMs && timeMs * ticksPerMs < endTick,
    );
    return { target, targetId, castId, name, sourceTick, endTick, cuePoints };
  };
}

export function mediaWaitChoices(
  project: StudioMediaWaitProject,
  position: StudioScorePosition,
): StudioMediaWaitChoice[] {
  const resolve = createMediaWaitResolver(project);
  const choices: StudioMediaWaitChoice[] = [];
  for (const { id } of project.audioClips ?? []) {
    const choice = resolve(position, { target: 'audio', targetId: id });
    if (choice) choices.push(choice);
  }
  for (const { id } of project.spans ?? []) {
    const choice = resolve(position, { target: 'video', targetId: id });
    if (choice) choices.push(choice);
  }
  return choices;
}
