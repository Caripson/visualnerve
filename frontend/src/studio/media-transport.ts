import type { BehaviorAction, StudioMediaAction } from '../behaviors/language';
import { studioBehaviorMediaCatalog } from './behavior-media';
import type { StudioProjectV1 } from './document';
import { studioScoreFrameTicks, studioScoreTicksPerSecond } from './score-tempo';

const movieUnit = studioScoreTicksPerSecond / 60;
const ticksPerMs = studioScoreTicksPerSecond / 1000;
export const studioSoundQueueLimit = 32;

export function isMediaAction(action: BehaviorAction): action is StudioMediaAction {
  switch (action.kind) {
    case 'setMovieStartTime':
    case 'setMovieStopTime':
    case 'setMovieRate':
    case 'setMovieTime':
    case 'playSound':
    case 'queueSound':
    case 'pauseSound':
    case 'resumeSound':
    case 'stopSound':
    case 'setSoundVolume':
    case 'setSoundPan':
    case 'fadeInSound':
    case 'fadeOutSound':
    case 'fadeSoundTo':
    case 'setSoundLoop':
    case 'setSoundMute':
      return true;
    default:
      return false;
  }
}

interface Anchor {
  tick: number;
  offset: number;
  revision: number;
}

interface Movie extends Anchor {
  spriteId: string;
  duration: number;
  startTime?: number;
  stopTime?: number;
  movieRate: number;
}

interface SoundRange {
  startTimeMs?: number;
  endTimeMs?: number;
}

interface SoundClip extends SoundRange {
  castId: string;
}

interface Sound extends Anchor {
  channel: number;
  clip?: SoundClip;
  status: 'playing' | 'paused' | 'stopped' | 'ended';
  queue: SoundClip[];
  volume: number;
  pan: number;
  pendingPan?: number;
  fade?: { from: number; to: number; startTick: number; endTick: number };
  muted: boolean;
  loop: boolean;
}

export interface StudioMediaSnapshot {
  videos: {
    spriteId: string;
    startTime?: number;
    stopTime?: number;
    movieTime: number;
    movieRate: number;
    timeSeconds: number;
    status: 'playing' | 'paused' | 'ended';
    revision: number;
  }[];
  sounds: (Omit<Sound, 'tick' | 'offset' | 'clip' | 'queue'> &
    Partial<SoundClip> & {
      queue: string[];
      queueRanges?: SoundRange[];
      timeSeconds: number;
    })[];
}

// A channel retains its stereo position until the fade ends, including when
// a later level command cuts that fade short.
function endFade(sound: Sound) {
  if (sound.pendingPan !== undefined) sound.pan = sound.pendingPan;
  delete sound.pendingPan;
  delete sound.fade;
}

function movieEnd(movie: Movie) {
  return movie.stopTime === undefined ? movie.duration : movie.stopTime * movieUnit;
}

function movieAt(movie: Movie, tick: number): Movie {
  const end = movieEnd(movie);
  const offset = Math.min(end, movie.offset + (tick - movie.tick) * movie.movieRate);
  return { ...movie, tick, offset, movieRate: offset >= end ? 0 : movie.movieRate };
}

function soundStart(clip?: SoundClip) {
  return (clip?.startTimeMs ?? 0) * ticksPerMs;
}

// Only commands write anchors. Sampling at different browser frame rates must
// never change a queue, the number of loops, or the result of a verified replay.
export class StudioMediaTransport {
  private readonly movies = new Map<string, Movie>();
  private readonly sounds = new Map<number, Sound>();
  private readonly durations = new Map<string, number>();
  private readonly catalog: ReturnType<typeof studioBehaviorMediaCatalog>;
  private revision = 0;

  constructor(project: StudioProjectV1) {
    this.catalog = studioBehaviorMediaCatalog(project.cast, project.mediaAssets);
    const assets = new Map(project.mediaAssets?.map((asset) => [asset.id, asset]));
    for (const { id, content } of project.cast) {
      if (content.kind !== 'media') continue;
      const asset = assets.get(content.assetId);
      if (asset && asset.durationMs > 0) this.durations.set(id, asset.durationMs * ticksPerMs);
    }
  }

  clear(tick: number) {
    // Loop turns and queue advances are computed when sampled. Carry the
    // latest revision across scene changes even if the same channel and
    // original are immediately reused before the next browser paint.
    for (const sound of this.sounds.values())
      this.revision = Math.max(this.revision, this.soundAt(sound, tick).revision);
    this.movies.clear();
    this.sounds.clear();
  }

  release(spriteId: string) {
    this.movies.delete(spriteId);
  }

  video(
    action: Extract<StudioMediaAction, { spriteId: string }>,
    tick: number,
    castId: string | undefined,
    initial: () => { frame: number; rate: number },
  ) {
    const { spriteId } = action;
    const duration = castId && this.durations.get(castId);
    if (!duration || !this.catalog.videoMembers.has(castId))
      throw new Error('Choose a video sprite on the current Stage.');
    let anchor = this.movies.get(spriteId);
    if (!anchor) {
      const { frame, rate } = initial();
      anchor = {
        spriteId,
        duration,
        offset: frame * studioScoreFrameTicks,
        movieRate: rate,
        tick,
        revision: 0,
      };
    }
    const movie = movieAt(anchor, tick);
    const start = (movie.startTime ?? 0) * movieUnit;
    switch (action.kind) {
      case 'setMovieStartTime':
        if (action.time * movieUnit >= movieEnd(movie))
          throw new Error('Choose a startTime before the video ends or its stopTime.');
        movie.startTime = action.time;
        movie.offset = action.time * movieUnit;
        break;
      case 'setMovieStopTime':
        if (action.time * movieUnit <= start || action.time * movieUnit > duration)
          throw new Error('Choose a stopTime after startTime and within the video.');
        movie.stopTime = action.time;
        movie.offset = Math.min(movie.offset, movieEnd(movie));
        break;
      case 'setMovieTime':
        movie.offset = Math.max(start, Math.min(movieEnd(movie), action.time * movieUnit));
        break;
      case 'setMovieRate':
        if (movie.offset < movieEnd(movie)) movie.movieRate = action.rate;
        break;
    }
    if (movie.offset >= movieEnd(movie)) movie.movieRate = 0;
    movie.revision = ++this.revision;
    this.movies.set(spriteId, movie);
    return spriteId + ' · ' + action.kind + ' ' + ('time' in action ? action.time : action.rate);
  }

  private soundAt(anchor: Sound, tick: number): Sound {
    const sound = { ...anchor, tick, queue: [...anchor.queue] };
    // The envelope belongs to the channel, not the current Cast member.
    // Always sample from its original endpoints, even after pause or a loop.
    if (anchor.fade) {
      const { from, to, startTick, endTick } = anchor.fade;
      if (tick >= endTick) {
        sound.volume = to;
        endFade(sound);
      } else {
        sound.volume = from + (to - from) * ((tick - startTick) / (endTick - startTick));
        sound.fade = { ...anchor.fade };
      }
    }
    if (sound.status !== 'playing') return sound;
    sound.offset += tick - anchor.tick;
    while (sound.clip) {
      const { castId, endTimeMs } = sound.clip;
      const end = endTimeMs === undefined ? this.durations.get(castId)! : endTimeMs * ticksPerMs;
      if (sound.offset < end) break;
      const overrun = sound.offset - end;
      if (sound.loop) {
        const start = soundStart(sound.clip);
        const length = end - start;
        sound.revision += 1 + Math.floor(overrun / length);
        sound.offset = start + (overrun % length);
        break;
      }
      const next = sound.queue.shift();
      if (!next) {
        sound.offset = end;
        sound.status = 'ended';
        break;
      }
      sound.clip = next;
      sound.revision++;
      sound.offset = soundStart(next) + overrun;
    }
    return sound;
  }

  sound(action: Extract<StudioMediaAction, { channel: number }>, tick: number) {
    const { channel } = action;
    const anchor = this.sounds.get(channel);
    const sound: Sound = anchor
      ? this.soundAt(anchor, tick)
      : {
          channel,
          tick,
          offset: 0,
          status: 'stopped',
          queue: [],
          volume: 1,
          pan: 0,
          muted: false,
          loop: false,
          revision: 0,
        };
    switch (action.kind) {
      case 'playSound':
      case 'queueSound': {
        const id = this.catalog.sounds.get(action.member)?.id;
        const duration = id && this.durations.get(id);
        if (!id || !duration) throw new Error('Choose a unique audio Cast member.');
        const { startTimeMs, endTimeMs } = action;
        const clip = {
          castId: id,
          ...(startTimeMs !== undefined && { startTimeMs }),
          ...(endTimeMs !== undefined && { endTimeMs }),
        };
        const end = endTimeMs === undefined ? duration : endTimeMs * ticksPerMs;
        if (soundStart(clip) >= end || end > duration)
          throw new Error(
            'Choose a nonempty interval within “' +
              action.member +
              '” (0–' +
              duration / ticksPerMs +
              ' ms).',
          );
        if (
          action.kind === 'queueSound' &&
          (sound.status === 'playing' || sound.status === 'paused')
        ) {
          if (sound.queue.length >= studioSoundQueueLimit)
            throw new Error(
              'A sound channel can queue up to ' + studioSoundQueueLimit + ' sounds.',
            );
          sound.queue.push(clip);
        } else {
          sound.clip = clip;
          sound.status = 'playing';
          sound.offset = soundStart(sound.clip);
          sound.queue = [];
          sound.revision = Math.max(sound.revision + 1, ++this.revision);
        }
        break;
      }
      case 'pauseSound':
        if (sound.status === 'playing') sound.status = 'paused';
        break;
      case 'resumeSound':
        if (sound.clip && sound.status !== 'ended') sound.status = 'playing';
        break;
      case 'stopSound':
        sound.status = 'stopped';
        sound.offset = soundStart(sound.clip);
        sound.queue = [];
        sound.revision++;
        break;
      case 'setSoundPan':
        if (sound.fade) sound.pendingPan = action.pan;
        else sound.pan = action.pan;
        break;
      case 'setSoundVolume':
        endFade(sound);
        sound.volume = action.volume;
        break;
      case 'fadeInSound':
      case 'fadeOutSound':
      case 'fadeSoundTo': {
        endFade(sound);
        const from = action.kind === 'fadeInSound' ? 0 : sound.volume;
        const to =
          action.kind === 'fadeSoundTo'
            ? action.volume
            : action.kind === 'fadeOutSound'
              ? 0
              : sound.volume;
        sound.fade = {
          from,
          to,
          startTick: tick,
          endTick: tick + action.durationMs * ticksPerMs,
        };
        sound.volume = from;
        break;
      }
      case 'setSoundLoop':
        sound.loop = action.enabled;
        break;
      case 'setSoundMute':
        sound.muted = action.enabled;
        break;
    }
    this.sounds.set(channel, sound);
    return (
      'Sound ' + channel + ' · ' + action.kind + ('member' in action ? ' · ' + action.member : '')
    );
  }

  snapshot(tick: number): StudioMediaSnapshot | undefined {
    if (!this.movies.size && !this.sounds.size) return;
    return {
      videos: Array.from(this.movies.values(), (anchor) => {
        const movie = movieAt(anchor, tick);
        const { spriteId, offset, startTime, stopTime, movieRate, revision } = movie;
        return {
          spriteId,
          ...(startTime !== undefined && { startTime }),
          ...(stopTime !== undefined && { stopTime }),
          movieTime: Math.floor(offset / movieUnit),
          movieRate,
          revision,
          timeSeconds: offset / studioScoreTicksPerSecond,
          status: offset >= movieEnd(movie) ? 'ended' : movieRate ? 'playing' : 'paused',
        };
      }),
      sounds: Array.from(this.sounds.values(), (anchor) => {
        const { tick: _tick, offset, clip, queue, ...sound } = this.soundAt(anchor, tick);
        const ranged = queue.some(
          ({ startTimeMs, endTimeMs }) => startTimeMs !== undefined || endTimeMs !== undefined,
        );
        return {
          ...sound,
          ...clip,
          queue: queue.map(({ castId }) => castId),
          ...(ranged && { queueRanges: queue.map(({ castId: _id, ...range }) => range) }),
          timeSeconds: offset / studioScoreTicksPerSecond,
        };
      }),
    };
  }
}
