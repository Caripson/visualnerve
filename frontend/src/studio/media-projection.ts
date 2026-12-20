import type { StudioMonitorRate, StudioRunState } from '../simulation/protocol';
import type { StudioAudioClip, StudioProjectV1 } from './document';
import { studioFilmIndex, studioFilmSample } from './film-loop-time';
import type { StudioMediaAssetV1 } from './media-definition';
import {
  currentStudioTextCue,
  trackSelection,
  type StudioVideoTracks,
  type VideoContent,
} from './media-tracks';
import { puppetSamples } from './score-puppets';
import { isStudioScoreEffectEnabled } from './score-effects';
import type { StudioScorePosition } from './score-runtime';
import {
  indexStudioTempoPoints,
  startsStudioFrameInterval,
  studioScoreFrameTicks,
  studioScoreTicksPerSecond,
  studioTempoRateAt,
} from './score-tempo';

type MediaClock = Pick<
  StudioRunState,
  'status' | 'tick' | 'score' | 'trace' | 'preview' | 'behaviorFault' | 'behaviors'
>;

export interface StudioMediaPlayback {
  id: string;
  name: string;
  asset: StudioMediaAssetV1;
  timeSeconds: number;
  /** Absolute stop in the original, independent of the run or Score clock. */
  endTimeSeconds?: number;
  playing: boolean;
  playbackRate: number;
  volume: number;
  soundChannel?: number;
  /** Stereo position in Director units from -100 (left) to +100 (right). */
  pan?: number;
  fade?: { to: number; remainingSeconds: number };
  /** Changes at discrete repositioning boundaries so even a short jump seeks exactly. */
  seekKey: string;
  audioTrack?: number;
  textTrack?: number;
  caption?: string;
  frozenTimeMs?: number;
  /** Mounted with the video so a retired placement never leaves a soundtrack running. */
  detachedAudio?: StudioMediaPlayback;
}

interface StudioMediaProjection {
  audio: StudioMediaPlayback[];
  videos: ReadonlyMap<string, StudioMediaPlayback>;
}

const emptyMedia: StudioMediaProjection = { audio: [], videos: new Map() };
const framesPerSecond = studioScoreTicksPerSecond / studioScoreFrameTicks;

function lastDirectArrival(trace: MediaClock['trace'] | undefined) {
  if (!trace) return 0;
  for (let index = trace.length - 1; index >= 0; index--) {
    const row = trace[index];
    if (row.kind === 'arrival' && row.via !== 'automatic') return row.sequence;
  }
  return 0;
}

function intervalStart(trace: MediaClock['trace'] | undefined, arrivalOrdinal: number) {
  if (!trace) return;
  for (let index = trace.length - 1; index >= 0; index--) {
    const row = trace[index];
    if (row.arrivalOrdinal === arrivalOrdinal && startsStudioFrameInterval(row)) return row.tick;
  }
}

/** Project media against the same captured Score clock and half-open ranges used by Stage. */
export function projectStudioMedia(
  project: StudioProjectV1 | undefined,
  options: {
    position?: StudioScorePosition;
    state?: MediaClock;
    preview?: boolean;
    monitorRate?: StudioMonitorRate;
  },
): StudioMediaProjection {
  if (!project?.mediaAssets?.length) return emptyMedia;
  const { position, state } = options;
  const preview = options.preview || !!state?.preview;
  const score =
    !preview &&
    position &&
    state?.score.position.sceneId === position.sceneId &&
    state.score.position.frame === position.frame
      ? state.score
      : undefined;
  // Script tempo changes the clock, while offsets in the source clip still
  // refer to the authored 30 fps timeline. A scrub preview has no live override.
  const playbackRate =
    score?.scriptTempoFps !== undefined
      ? score.scriptTempoFps / framesPerSecond
      : position && isStudioScoreEffectEnabled(project, 'tempo')
        ? studioTempoRateAt(
            indexStudioTempoPoints(project.tempoPoints).get(position.sceneId),
            position.frame,
          )
        : 1;
  const frameTicks = studioScoreFrameTicks / playbackRate;
  const hasMovingScore =
    !!score?.started &&
    !score.held &&
    !score.inputWait &&
    !score.timeWait &&
    !score.paletteWait &&
    !score.mediaWait &&
    score.waits.length === 0 &&
    !score.fault &&
    !state?.behaviorFault;
  const lastFrame =
    hasMovingScore &&
    score.nextBoundaryTick === undefined &&
    project.scenes.some(
      ({ id, frameCount }) =>
        id === score.position.sceneId && frameCount === score.position.frame + 1,
    );
  const start =
    hasMovingScore && (lastFrame || !Number.isInteger(frameTicks))
      ? intervalStart(state?.trace, score.arrivalOrdinal)
      : undefined;
  // The final visible frame has one residence interval even though no automatic frame follows it.
  const nextTick =
    score?.nextBoundaryTick ?? (start === undefined ? undefined : start + frameTicks);
  const tick = state?.tick ?? 0;
  // Fractional periods use alternating whole-tick intervals. Anchor the
  // sample to the actual arrival unless a script rescheduled mid-frame.
  const interval = start !== undefined && nextTick !== undefined ? nextTick - start : frameTicks;
  const duration = Math.abs(interval - frameTicks) < 1 ? interval : frameTicks;
  // A paused model retains the elapsed fraction. A wait deadline doesn't advance the frame.
  const fraction =
    hasMovingScore && nextTick !== undefined
      ? Math.max(0, Math.min(1, (tick - (nextTick - duration)) / duration))
      : lastFrame
        ? 1
        : 0;
  const playing =
    hasMovingScore && nextTick !== undefined && tick < nextTick && state?.status === 'running';
  const seekKey = score
    ? `live:${score.position.sceneId}:${score.started}:${lastDirectArrival(state?.trace)}`
    : `editor:${position?.sceneId ?? ''}:${position?.frame ?? 0}`;
  const media = new Map(project.mediaAssets.map((asset) => [asset.id, asset]));
  const castMedia = new Map(
    project.cast.flatMap((member) => {
      if (member.content.kind !== 'media') return [];
      const asset = media.get(member.content.assetId);
      return asset
        ? [[member.id, { asset, name: member.name, content: member.content }] as const]
        : [];
    }),
  );
  const channels = new Set(
    project.channels.filter(({ sceneId }) => sceneId === position?.sceneId).map(({ id }) => id),
  );
  const pins = score ? state?.behaviors?.puppetChannels : undefined;
  const sample = position && puppetSamples(pins, position.sceneId);
  const pinnedFrames = pins && new Map(pins.map((pin) => [pin.spanId, pin.frame]));
  const activeSpans = new Map(
    position
      ? project.spans
          .filter((span) => {
            const frame = sample ? sample(span, position.frame) : position.frame;
            return (
              frame !== undefined &&
              channels.has(span.channelId) &&
              span.firstFrame <= frame &&
              frame < span.endFrame
            );
          })
          .map((span) => [span.spriteId, span])
      : [],
  );
  const playback = (
    id: string,
    name: string,
    asset: StudioMediaAssetV1,
    elapsed: number | undefined,
    volume: number,
    pinnedFrame?: number,
  ): StudioMediaPlayback => {
    const duration = asset.durationMs / 1000;
    const offset =
      elapsed === undefined
        ? 0
        : (elapsed + (pinnedFrame === undefined ? fraction : 0)) / framesPerSecond;
    return {
      id,
      name,
      asset,
      timeSeconds: Math.min(offset, duration),
      playing: pinnedFrame === undefined && playing && elapsed !== undefined && offset < duration,
      playbackRate,
      volume,
      seekKey: pinnedFrame === undefined ? seekKey : `${seekKey}:pinned:${pinnedFrame}`,
    };
  };
  const running = state?.status === 'running' && !state.behaviorFault && !score?.fault;
  const offsets =
    score?.mediaOffsets &&
    new Map(
      score.mediaOffsets.map(({ target, targetId, extraTicks }) => [
        target + ':' + targetId,
        extraTicks,
      ]),
    );
  // Only the chosen Score placement advances during a media wait. After
  // release it rejoins the timeline at the source time already reached.
  function followWait(clip: StudioMediaPlayback, target: 'audio' | 'video') {
    const wait = score?.mediaWait;
    const extra = offsets?.get(target + ':' + clip.id);
    const end = clip.endTimeSeconds ?? clip.asset.durationMs / 1000;
    if (wait && wait.target === target && wait.targetId === clip.id) {
      const elapsed = Math.max(0, tick - wait.fromTick);
      const stopTick = Math.max(wait.sourceTick, wait.targetTick);
      clip.timeSeconds = Math.min(wait.sourceTick + elapsed, stopTick) / studioScoreTicksPerSecond;
      clip.playbackRate = 1;
      clip.playing = running && tick < wait.untilTick && wait.sourceTick < wait.targetTick;
      if (stopTick > 0) clip.endTimeSeconds = stopTick / studioScoreTicksPerSecond;
      clip.seekKey += ':wait:' + wait.arrivalOrdinal;
    } else if (extra) {
      clip.timeSeconds = Math.min(end, clip.timeSeconds + extra / studioScoreTicksPerSecond);
      clip.playing &&= clip.timeSeconds < end;
      if (target === 'video' && clip.timeSeconds >= end) return true;
    }
    return false;
  }
  const audio: StudioMediaPlayback[] = [];
  function addAudio(
    clip: StudioAudioClip,
    frame: number,
    film?: { id: string; cycle: number; pinned?: number },
  ) {
    if (frame < clip.firstFrame || frame >= clip.endFrame || clip.volume === 0) return;
    const entry = castMedia.get(clip.castId);
    if (entry?.asset.kind !== 'audio') return;
    const sound = playback(
      film ? `film:${film.id}:${clip.id}` : clip.id,
      clip.name,
      entry.asset,
      frame - clip.firstFrame + (clip.offsetFrames ?? 0),
      clip.volume,
      film?.pinned,
    );
    const end = ((clip.offsetFrames ?? 0) + (clip.endFrame - clip.firstFrame)) / framesPerSecond;
    if (end < entry.asset.durationMs / 1000) sound.endTimeSeconds = end;
    // Keep the element mounted, but force a seek even when a short loop
    // rewinds by less than the media player's normal drift allowance.
    if (film) sound.seekKey += `:cycle:${film.cycle}`;
    else followWait(sound, 'audio');
    audio.push(sound);
  }
  const films = score?.started ? studioFilmIndex(project) : undefined;
  if (position && score?.started && isStudioScoreEffectEnabled(project, 'audio'))
    for (const clip of project.audioClips ?? [])
      if (clip.sceneId === position.sceneId) addAudio(clip, position.frame);
  const script = score?.started ? state?.behaviors?.media : undefined;
  for (const sound of script?.sounds ?? []) {
    const entry = sound.castId && castMedia.get(sound.castId);
    if (!entry || entry.asset.kind !== 'audio') continue;
    audio.push({
      asset: entry.asset,
      name: entry.name,
      id: 'sound:' + sound.channel,
      soundChannel: sound.channel,
      pan: sound.pan,
      ...(running &&
        sound.fade &&
        !sound.muted && {
          fade: {
            to: sound.fade.to,
            remainingSeconds: (sound.fade.endTick - tick) / studioScoreTicksPerSecond,
          },
        }),
      timeSeconds: sound.timeSeconds,
      ...(sound.endTimeMs !== undefined && { endTimeSeconds: sound.endTimeMs / 1000 }),
      playing: running && sound.status === 'playing',
      playbackRate: 1,
      volume: sound.muted ? 0 : sound.volume,
      seekKey: 'sound:' + sound.revision,
    });
  }
  const movies = script && new Map(script.videos.map((movie) => [movie.spriteId, movie]));
  const overrides = new Map(script?.tracks?.map((selection) => [selection.spriteId, selection]));
  const videos = new Map<string, StudioMediaPlayback>();
  for (const sprite of project.sprites) {
    const span = activeSpans.get(sprite.id);
    const pinned = span && pinnedFrames?.get(span.id);
    const elapsed =
      position &&
      (pinned ?? position.frame) - (span?.firstFrame ?? 0) + (span?.sourceOffsetFrames ?? 0);
    const film = films?.members.get(sprite.castId);
    if (film && elapsed !== undefined) {
      if (!(sprite.filmLoop?.audio ?? film.audio) || (!span && films?.scheduled.has(sprite.id)))
        continue;
      const sample = studioFilmSample(film, sprite, elapsed);
      if (sample.ended) continue;
      for (const clip of film.source.audioClips)
        addAudio(clip, sample.frame, {
          id: `${sprite.id}:${span?.id ?? ''}`,
          cycle: sample.cycle,
          pinned,
        });
      continue;
    }
    const entry = castMedia.get(sprite.castId);
    if (entry?.asset.kind !== 'video') continue;
    const clip = playback(
      span?.id ?? sprite.id,
      sprite.name,
      entry.asset,
      span ? elapsed : undefined,
      span?.mediaVolume ?? 1,
      pinned,
    );
    const movie = movies?.get(sprite.id);
    let holdLastFrame = false;
    if (movie) {
      clip.timeSeconds = movie.timeSeconds;
      if (movie.stopTime !== undefined) {
        clip.endTimeSeconds = movie.stopTime / 60;
        holdLastFrame = movie.status === 'ended';
      }
      clip.playing = running && movie.status === 'playing';
      clip.playbackRate = movie.movieRate || 1;
      clip.seekKey = 'movie:' + movie.revision;
    } else if (span) {
      const end =
        ((span.sourceOffsetFrames ?? 0) + (span.endFrame - span.firstFrame)) / framesPerSecond;
      if (end < entry.asset.durationMs / 1000) clip.endTimeSeconds = end;
      holdLastFrame = followWait(clip, 'video');
    }
    const selection = overrides.get(sprite.id);
    applyVideoTracks(
      clip,
      entry.content,
      media,
      selection?.castId === sprite.castId
        ? selection
        : trackSelection(sprite.id, sprite.castId, entry.content),
    );
    // At a hard cut only the picture holds the last included frame.
    // Sound and text use the actual clock at the exclusive end above.
    if (holdLastFrame && clip.frozenTimeMs === undefined)
      clip.timeSeconds = Math.max(0, clip.timeSeconds - 0.001);
    videos.set(sprite.id, clip);
  }
  // Apply the monitor speed after sampling the original media clocks. Offsets and
  // trims stay in source time, while decoders and Web Audio fades follow wall time.
  const { monitorRate = 1 } = options;
  if (monitorRate !== 1) {
    for (const clip of [...audio, ...videos.values()]) {
      if (clip.detachedAudio?.playing) clip.detachedAudio.playbackRate *= monitorRate;
      if (!clip.playing) continue;
      clip.playbackRate *= monitorRate;
      if (clip.fade) clip.fade.remainingSeconds /= monitorRate;
    }
  }
  return { audio, videos };
}

function applyVideoTracks(
  clip: StudioMediaPlayback,
  member: VideoContent,
  media: ReadonlyMap<string, StudioMediaAssetV1>,
  { audioTrack, textTrack, frozenTimeMs }: StudioVideoTracks,
) {
  clip.audioTrack = audioTrack;
  clip.textTrack = textTrack;
  const subtitles = member.tracks?.[textTrack - 3];
  if (subtitles?.kind === 'text') {
    // Recover exact millisecond boundaries after converting from seconds
    // (for example 1.001 * 1000 can round down to 1000.9999999999999).
    const timeMs = clip.timeSeconds * 1000;
    const cue = currentStudioTextCue(subtitles.cues, timeMs + timeMs * Number.EPSILON);
    if (cue) clip.caption = cue.text;
  }

  // Follow the exact source clock, including trims, waits, seeks and rate
  // changes. A frozen picture needs a separate decoder for embedded sound.
  if (audioTrack !== 2 || frozenTimeMs !== undefined) {
    const track = member.tracks?.[audioTrack - 3];
    const asset =
      audioTrack === 2 ? clip.asset : track?.kind === 'audio' && media.get(track.assetId);
    if (asset && clip.volume > 0) {
      const end = Math.min(
        asset.durationMs / 1000,
        clip.asset.durationMs / 1000,
        clip.endTimeSeconds ?? Infinity,
      );
      clip.detachedAudio = {
        id: clip.id + ':audio:' + audioTrack,
        name: track?.name ?? clip.name,
        asset,
        audioTrack,
        playing: clip.playing && clip.timeSeconds < end,
        timeSeconds: Math.min(clip.timeSeconds, end),
        endTimeSeconds: end,
        volume: clip.volume,
        playbackRate: clip.playbackRate,
        seekKey: clip.seekKey,
      };
    }
    clip.volume = 0;
  }
  if (frozenTimeMs !== undefined) {
    clip.frozenTimeMs = frozenTimeMs;
    clip.timeSeconds = frozenTimeMs / 1000;
    clip.playing = false;
    delete clip.endTimeSeconds;
    clip.seekKey += ':frozen:' + frozenTimeMs;
  }
}
