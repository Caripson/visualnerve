import { STUDIO_MEDIA_TRACK_LIMIT } from '../behaviors/language-contract';
import type { BehaviorRunOptions } from '../behaviors/language';
import type { CastContent, StudioProjectV1 } from './document';
import type { StudioTextCue } from './media-definition';

export type VideoContent = Extract<CastContent, { kind: 'media' }>;
export interface StudioVideoTracks {
  spriteId: string;
  castId: string;
  audioTrack: number;
  textTrack: number;
  /** Only the picture stops. Audio and captions keep following the source clock. */
  frozenTimeMs?: number;
}
export interface StudioTrackSample extends StudioVideoTracks {
  timeMs: number;
}
export interface StudioTrackIntent {
  kind: 'stage-track';
  spriteId: string;
  track: number;
  enabled: boolean;
}

export function isStudioTrackIntent(value: unknown): value is StudioTrackIntent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const data = value as Record<string, unknown>;
  return (
    Object.keys(data).length === 4 &&
    ['kind', 'spriteId', 'track', 'enabled'].every((key) => Object.hasOwn(data, key)) &&
    data.kind === 'stage-track' &&
    typeof data.spriteId === 'string' &&
    !!data.spriteId.trim() &&
    typeof data.enabled === 'boolean' &&
    typeof data.track === 'number' &&
    Number.isInteger(data.track) &&
    data.track >= 1 &&
    data.track <= STUDIO_MEDIA_TRACK_LIMIT
  );
}

export function currentStudioTextCue(
  cues: readonly StudioTextCue[],
  timeMs: number,
): StudioTextCue | undefined {
  let lo = 0,
    hi = cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cues[mid].startMs <= timeMs) lo = mid + 1;
    else hi = mid;
  }
  const cue = cues[lo - 1];
  return cue && timeMs < cue.endMs ? cue : undefined;
}

export function trackNumberValid(content: VideoContent, track: number) {
  return Number.isInteger(track) && track >= 1 && track <= 2 + (content.tracks?.length ?? 0);
}

function trackKind(content: VideoContent, track: number) {
  if (!trackNumberValid(content, track)) throw new Error('Choose a track in this video.');
  if (track === 1) return 'video';
  return content.tracks?.[track - 3]?.kind === 'text' ? 'text' : 'sound';
}

export function trackSelection(
  spriteId: string,
  castId: string,
  content: VideoContent,
): StudioVideoTracks {
  return {
    spriteId,
    castId,
    audioTrack: content.audioTrack ?? 2,
    textTrack: content.textTrack ?? 0,
  };
}

export function changeVideoTrack(
  content: VideoContent,
  before: StudioVideoTracks,
  track: number,
  enabled: boolean,
  timeMs: number,
): StudioVideoTracks {
  const next = { ...before };
  const kind = trackKind(content, track);
  if (kind === 'video') {
    if (enabled) delete next.frozenTimeMs;
    else next.frozenTimeMs ??= timeMs;
  } else {
    const field = kind === 'sound' ? 'audioTrack' : 'textTrack';
    if (enabled) next[field] = track;
    else if (next[field] === track) next[field] = 0;
  }
  return next;
}

type TrackProject = Pick<StudioProjectV1, 'cast' | 'mediaAssets' | 'sprites'>;
export function defaultTrackSample(
  project: TrackProject,
  spriteId: string,
  timeMs: number,
): StudioTrackSample | undefined {
  const castId = project.sprites.find(({ id }) => id === spriteId)?.castId;
  const content = project.cast.find(({ id }) => id === castId)?.content;
  if (
    !castId ||
    content?.kind !== 'media' ||
    !project.mediaAssets?.some((a) => a.id === content.assetId && a.kind === 'video')
  )
    return;
  return { ...trackSelection(spriteId, castId, content), timeMs };
}

export function mediaTrackReader(
  project: TrackProject,
  sample: (spriteId: string) => StudioTrackSample | undefined,
): NonNullable<BehaviorRunOptions['mediaTracks']> {
  return (reader, spriteId, track) => {
    const current = sample(spriteId);
    const content = current && project.cast.find((m) => m.id === current.castId)?.content;
    if (!current || content?.kind !== 'media')
      throw new Error('Choose a video sprite on the current Stage.');
    if (reader === 'trackCount') return (content.tracks?.length ?? 0) + 2;
    if (track === undefined) throw new Error('Choose a video track.');
    const kind = trackKind(content, track);
    const source = content.tracks?.[track - 3];
    switch (reader) {
      case 'trackType':
        return kind;
      case 'trackEnabled':
        return kind === 'video'
          ? current.frozenTimeMs === undefined
          : kind === 'sound'
            ? current.audioTrack === track
            : current.textTrack === track;
      case 'trackText':
        if (source?.kind !== 'text') throw new Error('Choose a text track to read its captions.');
        return currentStudioTextCue(source.cues, current.timeMs)?.text ?? '';
      case 'trackStartTime':
        return source?.kind === 'text' ? Math.floor((source.cues[0].startMs * 60) / 1000) : 0;
      case 'trackStopTime': {
        const duration = (id: string) =>
          project.mediaAssets?.find((a) => a.id === id)?.durationMs ?? 0;
        const ms =
          source?.kind === 'text'
            ? source.cues[source.cues.length - 1].endMs
            : source?.kind === 'audio'
              ? Math.min(duration(source.assetId), duration(content.assetId))
              : duration(content.assetId);
        return Math.floor((ms * 60) / 1000);
      }
      default:
        throw new Error('Choose a video track reader.');
    }
  };
}
