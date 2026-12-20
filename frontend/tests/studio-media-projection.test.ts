import { expect, it } from 'vitest';
import { emptyStudioProject } from '../src/studio/document';
import type { StudioMediaAssetV1 } from '../src/studio/media-definition';
import { projectStudioMedia } from '../src/studio/media-projection';

type Clock = NonNullable<Parameters<typeof projectStudioMedia>[1]['state']>;

const sound: StudioMediaAssetV1 = {
  id: 'audio-asset',
  formatVersion: 1,
  encoding: 'base64',
  data: 'AA==',
  byteLength: 1,
  sha256: '0'.repeat(64),
  durationMs: 2000,
  kind: 'audio',
  mime: 'audio/wav',
};
const movie: StudioMediaAssetV1 = {
  ...sound,
  id: 'video-asset',
  sha256: '1'.repeat(64),
  kind: 'video',
  mime: 'video/webm',
  widthPx: 40,
  heightPx: 30,
};

function fixture() {
  const project = emptyStudioProject();
  project.scenes = [{ id: 'scene', name: 'Scene', frameCount: 20 }];
  project.channels = [{ id: 'channel', sceneId: 'scene', name: 'Video' }];
  project.mediaAssets = [sound, movie];
  project.cast = [
    { id: 'sound', name: 'Bell', content: { kind: 'media', assetId: sound.id } },
    { id: 'movie', name: 'Film', content: { kind: 'media', assetId: movie.id } },
  ];
  project.audioClips = [
    {
      id: 'audio',
      name: 'Bell',
      castId: 'sound',
      sceneId: 'scene',
      firstFrame: 5,
      endFrame: 12,
      volume: 0.6,
    },
  ];
  project.sprites = ['scheduled', 'unscheduled'].map((id) => ({
    id,
    name: id,
    castId: 'movie',
    transform: { xPx: 0, yPx: 0, widthPx: 40, heightPx: 30, rotationRad: 0 },
    opacity: 1,
  }));
  project.spans = [
    {
      id: 'span',
      spriteId: 'scheduled',
      channelId: 'channel',
      firstFrame: 5,
      endFrame: 12,
      mediaVolume: 0.4,
    },
  ];
  project.tempoPoints = [{ id: 'speed', sceneId: 'scene', frame: 5, rate: 2 }];
  return project;
}

function clock(frame: number, tick: number, nextBoundaryTick?: number): Clock {
  return {
    status: 'running',
    tick,
    score: {
      position: { sceneId: 'scene', frame },
      activeSpanIds: [],
      activeSpriteIds: [],
      tick,
      arrivalOrdinal: frame + 1,
      started: true,
      held: false,
      waits: [],
      nextBoundaryTick,
    },
    trace: [],
  };
}

it('uses moving Score intervals and only plays each media instance inside its own range', () => {
  const project = fixture();
  const activeClock = clock(7, 575, 600);
  const read = (state: Clock) =>
    projectStudioMedia(project, { position: state.score.position, state });
  let actual = read(activeClock);
  const audio = actual.audio[0];
  const video = actual.videos.get('scheduled');
  expect(audio).toMatchObject({ id: 'audio', playing: true, playbackRate: 2, volume: 0.6 });
  expect(video).toMatchObject({ id: 'span', playing: true, playbackRate: 2, volume: 0.4 });
  expect(audio.timeSeconds).toBeCloseTo(2.5 / 30);
  expect(video?.timeSeconds).toBeCloseTo(audio.timeSeconds);
  expect(actual.videos.get('unscheduled')).toMatchObject({ playing: false, timeSeconds: 0 });

  actual = read({ ...activeClock, status: 'paused' });
  expect(actual.audio[0]).toMatchObject({ playing: false, timeSeconds: audio.timeSeconds });
  actual = read({ ...activeClock, tick: 1500, score: { ...activeClock.score, held: true } });
  expect(actual.audio[0]).toMatchObject({ playing: false, timeSeconds: 2 / 30 });
  actual = read({
    ...activeClock,
    tick: 2000,
    score: {
      ...activeClock.score,
      waits: [{ cueId: 'wait', signal: 'resume', arrivalOrdinal: 8 }],
    },
  });
  expect(actual.videos.get('scheduled')).toMatchObject({ playing: false, timeSeconds: 2 / 30 });

  actual = read(clock(12, 850, 900));
  expect(actual.audio).toEqual([]);
  expect(actual.videos.get('scheduled')).toMatchObject({ playing: false, timeSeconds: 0 });
});

it.each([1, 6, 12, 24, 3000])('projects audio and video on the live %i fps script clock', (fps) => {
  const project = fixture();
  const interval = 3000 / fps;
  const remaining = Math.ceil(interval / 2);
  const state = clock(7, 1500 - remaining, 1500);
  state.score.scriptTempoFps = fps;
  const position = state.score.position;
  const live = projectStudioMedia(project, { position, state });
  for (const clip of [live.audio[0], live.videos.get('scheduled')!]) {
    expect(clip.playing).toBe(true);
    expect(clip.playbackRate).toBeCloseTo(fps / 30);
    expect(clip.timeSeconds).toBeCloseTo((3 - remaining / interval) / 30, 8);
  }
  const held = projectStudioMedia(project, {
    position,
    state: { ...state, score: { ...state.score, held: true } },
  });
  expect(held.audio[0]).toMatchObject({ playing: false, timeSeconds: 2 / 30 });
  const preview = projectStudioMedia(project, { position, state, preview: true });
  expect(preview.videos.get('scheduled')).toMatchObject({
    playing: false,
    playbackRate: 2,
    timeSeconds: 2 / 30,
  });
});

it('seeks to preview silently and bounds the terminal frame by its own tempo interval', () => {
  const project = fixture();
  project.spans[0].endFrame = 20;
  project.audioClips![0].endFrame = 20;
  const state = clock(19, 1525);
  state.trace = [
    {
      kind: 'arrival',
      via: 'goto',
      markerId: 'last',
      tick: 1500,
      sequence: 14,
      position: state.score.position,
      arrivalOrdinal: state.score.arrivalOrdinal,
      exitedSpanIds: [],
      enteredSpanIds: [],
    },
  ];
  const position = state.score.position;
  const live = projectStudioMedia(project, { position, state });
  expect(live.audio[0]).toMatchObject({
    playing: true,
    playbackRate: 2,
    seekKey: 'live:scene:true:14',
  });
  expect(live.audio[0].timeSeconds).toBeCloseTo(14.5 / 30);
  const terminal = projectStudioMedia(project, { position, state: { ...state, tick: 1600 } });
  expect(terminal.audio[0]).toMatchObject({ playing: false, timeSeconds: 15 / 30 });
  const slower = { ...state, tick: 1625, score: { ...state.score, scriptTempoFps: 12 } };
  const finalFrame = projectStudioMedia(project, { position, state: slower });
  expect(finalFrame.audio[0]).toMatchObject({ playing: true, playbackRate: 0.4 });
  expect(finalFrame.audio[0].timeSeconds).toBeCloseTo(14.5 / 30);
  expect(
    projectStudioMedia(project, { position, state: { ...slower, tick: 1750 } }).audio[0],
  ).toMatchObject({ playing: false, timeSeconds: 15 / 30 });
  const preview = projectStudioMedia(project, { position, state, preview: true });
  expect(preview.audio).toHaveLength(0);
  expect(preview.videos.get('scheduled')).toMatchObject({
    playing: false,
    timeSeconds: 14 / 30,
    seekKey: 'editor:scene:19',
  });
  const reset = projectStudioMedia(project, {
    position,
    state: {
      ...state,
      status: 'paused',
      tick: 0,
      score: { ...state.score, started: false },
      trace: [],
    },
  });
  expect(reset.audio).toHaveLength(0);
  expect(reset.videos.get('scheduled')).toMatchObject({
    playing: false,
    timeSeconds: 14 / 30,
    seekKey: 'live:scene:false:0',
  });
});

it('samples video on a pinned channel without freezing separate Score audio or a preview', () => {
  const project = fixture();
  const read = (frame: number, preview = false) => {
    const state = clock(frame, 600, 650);
    state.behaviors = {
      spriteColor: [],
      spriteOpacity: [],
      instanceProperties: [],
      trace: [],
      puppetChannels: [
        {
          sceneId: 'scene',
          scoreChannel: 1,
          channelId: 'channel',
          spanId: 'span',
          spriteId: 'scheduled',
          frame: 6,
        },
      ],
    };
    return projectStudioMedia(project, { position: state.score.position, state, preview });
  };
  const pinned = read(9);
  expect(pinned.videos.get('scheduled')).toMatchObject({
    playing: false,
    timeSeconds: 1 / 30,
    id: 'span',
  });
  expect(pinned.audio[0]).toMatchObject({ playing: true, timeSeconds: 4 / 30 });
  expect(read(14).videos.get('scheduled')).toMatchObject({
    playing: false,
    timeSeconds: 1 / 30,
    id: 'span',
  });
  expect(read(14, true).videos.get('scheduled')).toMatchObject({
    playing: false,
    timeSeconds: 0,
    id: 'scheduled',
  });
});

it('guards the original out point of each trimmed Score clip at any playback rate', () => {
  const project = fixture();
  project.spans[0].sourceOffsetFrames = 7;
  project.audioClips![0].offsetFrames = 20;
  const state = clock(7, 575, 600);
  const position = state.score.position;
  const result = projectStudioMedia(project, { state, position });
  expect(result.audio[0]).toMatchObject({ endTimeSeconds: 27 / 30, playbackRate: 2 });
  expect(result.videos.get('scheduled')).toMatchObject({
    endTimeSeconds: 14 / 30,
    playbackRate: 2,
  });
  expect(result.videos.get('unscheduled')).not.toHaveProperty('endTimeSeconds');
});
