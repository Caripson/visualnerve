import {
  changeVideoTrack,
  trackSelection,
  type StudioTrackSample,
  type StudioVideoTracks,
} from './media-tracks';
import type { BehaviorAction, StudioMediaAction } from '../behaviors/language';
import { studioBehaviorMediaCatalog } from './behavior-media';
import type { StudioMediaCuePoint } from './media-definition';
import type { StudioProjectV1 } from './document';
import { studioScoreFrameTicks, studioScoreTicksPerSecond } from './score-tempo';

const movieUnit = studioScoreTicksPerSecond / 60;
const ticksPerMs = studioScoreTicksPerSecond / 1000;
export const studioSoundQueueLimit = 32;

export function isMediaAction(action: BehaviorAction): action is StudioMediaAction {
  switch (action.kind) {
    case 'setTrackEnabled':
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
  castId: string;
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

interface MediaNotice {
  castId: string;
  timeMs: number;
  cue?: { cuePointNumber: number; cuePointName: string };
}

interface Deadline {
  tick: number;
  notices: MediaNotice[];
}

function passed(castId: string, point: StudioMediaCuePoint, index: number): MediaNotice {
  return {
    castId,
    timeMs: point.timeMs,
    cue: { cuePointNumber: index + 1, cuePointName: point.name },
  };
}

export interface StudioMediaSnapshot {
  tracks?: StudioVideoTracks[];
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
  private readonly trackChoices = new Map<string, StudioVideoTracks>();
  private readonly movies = new Map<string, Movie>();
  private readonly sounds = new Map<number, Sound>();
  private readonly durations = new Map<string, number>();
  readonly catalog: ReturnType<typeof studioBehaviorMediaCatalog>;
  private revision = 0;

  private readonly points = new Map<string, StudioMediaCuePoint[]>();
  // Sound channel numbers and video sprite ids occupy separate key spaces.
  private readonly deadlines = new Map<number | string, Deadline>();
  private readonly atStart = new Set<number | string>();

  constructor(
    project: StudioProjectV1,
    private readonly observe = true,
  ) {
    this.catalog = studioBehaviorMediaCatalog(project.cast, project.mediaAssets);
    const assets = new Map(project.mediaAssets?.map((asset) => [asset.id, asset]));
    for (const { id, content } of project.cast) {
      if (content.kind !== 'media') continue;
      if (content.cuePoints?.length) this.points.set(id, content.cuePoints);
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
    this.trackChoices.clear();
    this.movies.clear();
    this.sounds.clear();
    this.deadlines.clear();
    this.atStart.clear();
  }

  release(spriteId: string) {
    this.trackChoices.delete(spriteId);
    this.movies.delete(spriteId);
    this.deadlines.delete(spriteId);
    this.atStart.delete(spriteId);
  }

  trackSample(spriteId: string, castId: string, timeMs: number): StudioTrackSample | undefined {
    const content = this.catalog.byId.get(castId)?.content;
    if (content?.kind !== 'media' || !this.catalog.videoMembers.has(castId)) return;
    const state = this.trackChoices.get(spriteId);
    return {
      ...(state?.castId === castId ? state : trackSelection(spriteId, castId, content)),
      timeMs,
    };
  }

  // Selection never takes over the video clock. Score waits, loops and a
  // scripted movieRate keep advancing exactly as before the switch.
  selectTrack(spriteId: string, castId: string, track: number, enabled: boolean, timeMs: number) {
    const content = this.catalog.byId.get(castId)?.content;
    const sample = this.trackSample(spriteId, castId, timeMs);
    if (!sample || content?.kind !== 'media')
      throw new Error('Choose a video sprite on the current Stage.');
    const { timeMs: time, ...previous } = sample;
    const next = changeVideoTrack(content, previous, track, enabled, time);
    this.trackChoices.set(spriteId, next);
    return 'Track ' + track + (enabled ? ' enabled.' : ' disabled.');
  }

  video(
    action: Exclude<Extract<StudioMediaAction, { spriteId: string }>, { kind: 'setTrackEnabled' }>,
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
        castId,
        duration,
        offset: frame * studioScoreFrameTicks,
        movieRate: rate,
        tick,
        revision: 0,
      };
    }
    const movie = movieAt(anchor, tick);
    const includeStart =
      !this.movies.has(spriteId) ||
      action.kind === 'setMovieStartTime' ||
      action.kind === 'setMovieTime' ||
      (this.atStart.has(spriteId) && anchor.offset === movie.offset);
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
    if (this.observe) this.schedule(movie, includeStart);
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
    let includeStart =
      this.atStart.has(channel) &&
      anchor?.offset === sound.offset &&
      anchor.revision === sound.revision;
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
          includeStart = true;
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
        includeStart = true;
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
    if (this.observe) this.schedule(sound, includeStart);
    return (
      'Sound ' + channel + ' · ' + action.kind + ('member' in action ? ' · ' + action.member : '')
    );
  }

  // Calculate the next crossing from the immutable playback anchor. A seek
  // starts a new interval. Deliver a cue exactly at its start one tick later
  // so a callback restarting the clip can never re-enter this same boundary.
  private movieDeadline(movie: Movie, includeStart: boolean): Deadline | undefined {
    const { castId, tick, offset, movieRate } = movie;
    if (!movieRate) return;
    const end = movieEnd(movie);
    const anchor = this.movies.get(movie.spriteId)!;
    const due = (position: number) => {
      const candidate = Math.max(
        tick + 1,
        anchor.tick + Math.ceil((position - anchor.offset) / movieRate),
      );
      // Fractional rates can round a quotient either side of an exact tick.
      const at = (t: number) => anchor.offset + (t - anchor.tick) * movieRate;
      if (candidate > tick + 1 && at(candidate - 1) >= position) return candidate - 1;
      return at(candidate) < position ? candidate + 1 : candidate;
    };
    let next = due(end);
    const notices: MediaNotice[] = [];
    const points = this.points.get(castId) ?? [];
    for (const [index, point] of points.entries()) {
      const position = point.timeMs * ticksPerMs;
      if (position < offset || (position === offset && !includeStart)) continue;
      if (position >= end) break;
      const crossing = due(position);
      if (crossing > next) break;
      next = crossing;
      notices.push(passed(castId, point, index));
    }
    if (next === due(end)) notices.push({ castId, timeMs: Math.round(end / ticksPerMs) });
    return { tick: next, notices };
  }

  private soundDeadline(sound: Sound, includeStart: boolean): Deadline | undefined {
    if (!sound.clip || sound.status !== 'playing') return;
    const { castId, endTimeMs } = sound.clip;
    const end = endTimeMs === undefined ? this.durations.get(castId)! : endTimeMs * ticksPerMs;
    const start = soundStart(sound.clip);
    const points = this.points.get(castId) ?? [];
    const untilEnd = sound.tick + end - sound.offset;
    let loop: Deadline | undefined;
    for (const [index, point] of points.entries()) {
      const position = point.timeMs * ticksPerMs;
      if (position < start) continue;
      if (position >= end) break;
      if (position > sound.offset || (includeStart && position === sound.offset))
        return {
          tick: sound.tick + Math.max(1, position - sound.offset),
          notices: [passed(castId, point, index)],
        };
      if (sound.loop && !loop)
        loop = { tick: untilEnd + position - start, notices: [passed(castId, point, index)] };
    }
    // A continuous loop never ends. A queue advances to a distinct clip and
    // can deliver its first cue at the same tick as the outgoing clip's end.
    if (sound.loop) return loop;
    const notices: MediaNotice[] = [{ castId, timeMs: end / ticksPerMs }];
    const next = sound.queue[0];
    if (next) {
      const cues = this.points.get(next.castId);
      const index = cues?.findIndex((point) => point.timeMs * ticksPerMs === soundStart(next));
      if (cues && index !== undefined && index >= 0)
        notices.push(passed(next.castId, cues[index], index));
    }
    return { tick: untilEnd, notices };
  }

  private schedule(source: Movie | Sound, includeStart: boolean) {
    const key = 'spriteId' in source ? source.spriteId : source.channel;
    if (includeStart) this.atStart.add(key);
    else this.atStart.delete(key);
    const deadline =
      'spriteId' in source
        ? this.movieDeadline(source, includeStart)
        : this.soundDeadline(source, includeStart);
    if (deadline) this.deadlines.set(key, deadline);
    else this.deadlines.delete(key);
  }

  nextTick() {
    let next = Infinity;
    for (const { tick } of this.deadlines.values()) next = Math.min(next, tick);
    return next;
  }

  // Snapshot simultaneous crossings before any script can replace a channel.
  takeDue(tick: number) {
    const batch: (MediaNotice & { source: string | number })[] = [];
    for (const [source, deadline] of this.deadlines) {
      if (deadline.tick !== tick) continue;
      for (const notice of deadline.notices) batch.push({ ...notice, source });
      const now =
        typeof source === 'string'
          ? movieAt(this.movies.get(source)!, tick)
          : this.soundAt(this.sounds.get(source)!, tick);
      this.schedule(now, false);
    }
    return batch;
  }

  defer(elapsed: number) {
    for (const movie of this.movies.values()) movie.tick += elapsed;
    for (const sound of this.sounds.values()) {
      sound.tick += elapsed;
      if (sound.fade) {
        sound.fade.startTick += elapsed;
        sound.fade.endTick += elapsed;
      }
    }
    for (const deadline of this.deadlines.values()) deadline.tick += elapsed;
  }

  cuePosition(target: string | number, tick: number) {
    if (typeof target === 'number') {
      const anchor = this.sounds.get(target);
      if (!anchor || anchor.status === 'stopped') return;
      const sound = this.soundAt(anchor, tick);
      if (sound.clip)
        return {
          channel: target,
          castId: sound.clip.castId,
          timeMs: Math.floor(sound.offset / ticksPerMs),
        };
    } else {
      const anchor = this.movies.get(target);
      if (anchor)
        return {
          spriteId: target,
          castId: anchor.castId,
          timeMs: Math.floor(movieAt(anchor, tick).offset / ticksPerMs),
        };
    }
  }

  snapshot(tick: number): StudioMediaSnapshot | undefined {
    if (!this.movies.size && !this.sounds.size && !this.trackChoices.size) return;
    return {
      ...(this.trackChoices.size && {
        tracks: Array.from(this.trackChoices.values(), (value) => ({ ...value })),
      }),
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
