import type { BehaviorAction, StudioMediaAction } from '../behaviors/language';
import { studioBehaviorMediaCatalog } from './behavior-media';
import type { StudioProjectV1 } from './document';
import { studioScoreFrameTicks, studioScoreTicksPerSecond } from './score-tempo';

const movieUnit = studioScoreTicksPerSecond / 60;
export const studioSoundQueueLimit = 32;

export function isMediaAction(action: BehaviorAction): action is StudioMediaAction {
  switch (action.kind) {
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
  movieRate: number;
}

interface Sound extends Anchor {
  channel: number;
  castId?: string;
  status: 'playing' | 'paused' | 'stopped' | 'ended';
  queue: string[];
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
    movieTime: number;
    movieRate: number;
    timeSeconds: number;
    status: 'playing' | 'paused' | 'ended';
    revision: number;
  }[];
  sounds: (Omit<Sound, 'tick' | 'offset'> & { timeSeconds: number })[];
}

// A channel retains its stereo position until the fade ends, including when
// a later level command cuts that fade short.
function endFade(sound: Sound) {
  if (sound.pendingPan !== undefined) sound.pan = sound.pendingPan;
  delete sound.pendingPan;
  delete sound.fade;
}

function movieAt(movie: Movie, tick: number): Movie {
  const offset = Math.min(movie.duration, movie.offset + (tick - movie.tick) * movie.movieRate);
  return { ...movie, tick, offset, movieRate: offset >= movie.duration ? 0 : movie.movieRate };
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
      if (asset && asset.durationMs > 0)
        this.durations.set(id, asset.durationMs * (studioScoreTicksPerSecond / 1000));
    }
  }

  clear() {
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
    if (action.kind === 'setMovieTime') movie.offset = Math.min(duration, action.time * movieUnit);
    else if (movie.offset < duration) movie.movieRate = action.rate;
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
    while (sound.castId) {
      const duration = this.durations.get(sound.castId)!;
      if (sound.offset < duration) break;
      if (sound.loop) {
        sound.revision += Math.floor(sound.offset / duration);
        sound.offset %= duration;
        break;
      }
      const next = sound.queue.shift();
      if (!next) {
        sound.offset = duration;
        sound.status = 'ended';
        break;
      }
      sound.castId = next;
      sound.revision++;
      sound.offset -= duration;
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
        if (!id || !this.durations.has(id)) throw new Error('Choose a unique audio Cast member.');
        if (
          action.kind === 'queueSound' &&
          (sound.status === 'playing' || sound.status === 'paused')
        ) {
          if (sound.queue.length >= studioSoundQueueLimit)
            throw new Error(
              'A sound channel can queue up to ' + studioSoundQueueLimit + ' sounds.',
            );
          sound.queue.push(id);
        } else {
          sound.castId = id;
          sound.status = 'playing';
          sound.offset = 0;
          sound.queue = [];
          sound.revision = Math.max(sound.revision + 1, ++this.revision);
        }
        break;
      }
      case 'pauseSound':
        if (sound.status === 'playing') sound.status = 'paused';
        break;
      case 'resumeSound':
        if (sound.castId && sound.status !== 'ended') sound.status = 'playing';
        break;
      case 'stopSound':
        sound.status = 'stopped';
        sound.offset = 0;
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
          endTick: tick + action.durationMs * (studioScoreTicksPerSecond / 1000),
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
        const { spriteId, offset, duration, movieRate, revision } = movieAt(anchor, tick);
        return {
          spriteId,
          movieTime: Math.floor(offset / movieUnit),
          movieRate,
          revision,
          timeSeconds: offset / studioScoreTicksPerSecond,
          status: offset >= duration ? 'ended' : movieRate ? 'playing' : 'paused',
        };
      }),
      sounds: Array.from(this.sounds.values(), (anchor) => {
        const { tick: _tick, offset, ...sound } = this.soundAt(anchor, tick);
        return { ...sound, timeSeconds: offset / studioScoreTicksPerSecond };
      }),
    };
  }
}
