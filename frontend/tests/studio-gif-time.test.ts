import { describe, it, expect } from 'vitest';
import type { StudioAnimatedGif, StudioGifPlayback, SpriteInstance } from '../src/studio/document';
import { studioGifFrameCount, studioGifSample, studioGifSeekTicks } from '../src/studio/gif-time';
import { StudioScoreRuntime, type StudioScoreProgram } from '../src/studio/score-runtime';
import { emptyStudioProject } from '../src/studio/document';
import { projectStudioKeyframes } from '../src/studio/keyframes';

const gif: StudioAnimatedGif = {
  kind: 'animatedGif',
  frames: [0, 40, 60].map((delayMs, i) => ({ delayMs, assetId: String(i) })),
};

function runtime(settings: StudioGifPlayback = {}) {
  const sprite = (id: string, playback: StudioGifPlayback): SpriteInstance => ({
    id,
    castId: 'dials',
    name: id,
    opacity: 1,
    gif: playback,
    transform: { xPx: 0, yPx: 0, widthPx: 10, heightPx: 10, rotationRad: 0 },
  });
  const sceneId = 'one';
  const program: StudioScoreProgram = {
    cast: [{ id: 'dials', name: 'Dials', content: { ...gif, loopCount: 0 } }],
    sprites: [
      sprite('left', settings),
      sprite('right', { mode: 'lockStep', startFrame: 1 }),
      sprite('fixed', { mode: 'fixed', fixedRate: 10 }),
    ],
    scenes: [{ id: sceneId, name: 'Dials', frameCount: 15 }],
    channels: [{ id: 'channel', sceneId, name: 'Left' }],
    spans: [{ id: 'span', spriteId: 'left', channelId: 'channel', firstFrame: 0, endFrame: 10 }],
    markers: [
      { id: 'cut', name: 'Cut', sceneId, frame: 5 },
      { id: 'out', name: 'Out', sceneId, frame: 10 },
    ],
    tempoPoints: [{ id: 'half', sceneId, frame: 2, rate: 0.5 }],
  };
  return new StudioScoreRuntime(program);
}
const target = { spriteId: 'left', line: 1, column: 1 };
const get = (score: StudioScoreRuntime, tick: number, sprite = 'left') =>
  score.snapshot(tick).gifFrames?.find(({ spriteId }) => spriteId === sprite);

describe('animated GIF clocks', () => {
  it('uses the normal tempo in both scrub and runtime GIF samples when the tempo channel is off', () => {
    const project = emptyStudioProject();
    project.scenes = [{ id: 'scene', name: 'Dials', frameCount: 15 }];
    project.cast = [{ id: 'dial', name: 'Dial', content: { ...gif, loopCount: 0 } }];
    project.sprites = [
      {
        id: 'left',
        castId: 'dial',
        name: 'Left',
        opacity: 1,
        transform: { xPx: 0, yPx: 0, widthPx: 10, heightPx: 10, rotationRad: 0 },
      },
    ];
    project.tempoPoints = [{ id: 'half', sceneId: 'scene', frame: 2, rate: 0.5 }];
    const start = { sceneId: 'scene', frame: 5 };
    const sample = () => {
      const score = new StudioScoreRuntime(project, { start });
      score.step(0);
      return [projectStudioKeyframes(project, start).get('left')?.gifFrame, get(score, 0)?.frame];
    };
    expect(sample()).toEqual([0, 0]); // 800 ticks elapsed
    project.disabledScoreEffects = ['tempo'];
    expect(sample()).toEqual([2, 2]); // 500 ticks elapsed
  });

  it('uses the original delays, the zero-delay fallback and exact end boundaries', () => {
    const sample = (tick: number) => studioGifSample(gif, undefined, tick, 0);
    expect([0, 299, 300, 419, 420, 599, 600].map((t) => sample(t).frame)).toEqual([
      0, 0, 1, 1, 2, 2, 2,
    ]);
    expect(sample(599).status).toBe('playing');
    expect(sample(600).status).toBe('ended');
    expect(studioGifFrameCount(gif)).toBe(6);
    expect(studioGifFrameCount({ ...gif, loopCount: 2 }, { startFrame: 1 })).toBe(15);
    expect(studioGifFrameCount({ ...gif, loopCount: 0 })).toBe(90);
    expect(studioGifFrameCount(gif, { mode: 'lockStep', loopCount: 3, startFrame: 2 })).toBe(7);
    expect(studioGifFrameCount(gif, { mode: 'fixed', fixedRate: 7, loopCount: 2 })).toBe(26);
  });

  it('counts GIF repeats separately from the overridden total and avoids fixed-rate drift', () => {
    const twice = { ...gif, loopCount: 1 };
    expect(studioGifSample(twice, undefined, 600, 0)).toEqual({
      frame: 0,
      cycle: 1,
      status: 'playing',
    });
    expect(studioGifSample(twice, undefined, 1200, 0)).toMatchObject({ frame: 2, status: 'ended' });
    expect(studioGifSample(twice, { loopCount: 1 }, 600, 0).status).toBe('ended');
    const fixed = { mode: 'fixed', fixedRate: 7, loopCount: 0 } as const;
    expect(
      [428, 429, 2999, 3000, 30000000].map((t) => studioGifSample(twice, fixed, t, 0).frame),
    ).toEqual([0, 1, 0, 1, 1]);
  });

  it('keeps elapsed time through Hold, seeks from saved tempo on a jump, and clears at exit', () => {
    const s = runtime();
    s.step(0);
    s.step(50, [{ kind: 'hold' }]);
    expect(get(s, 330)).toMatchObject({ frame: 1 });
    expect(get(s, 330, 'fixed')).toMatchObject({ frame: 1 });
    expect(get(s, 330, 'right')).toMatchObject({ frame: 1 });
    expect(get(s, 510)).toMatchObject({ frame: 2 });
    expect(get(s, 510, 'right')).toMatchObject({ frame: 1 });
    s.step(550, [{ kind: 'goto', markerId: 'cut' }]);
    // 2 ordinary and 3 half-speed Score intervals sum to 800 ticks.
    expect(get(s, 550)).toMatchObject({ frame: 0 });
    expect(get(s, 650)).toMatchObject({ frame: 1 });
    expect(get(s, 550, 'right')).toMatchObject({ frame: 0 });
    expect(studioGifSeekTicks([{ id: 'half', sceneId: 'one', frame: 2, rate: 0.5 }], 0, 5, 3)).toBe(
      1100,
    );
    s.step(700, [{ kind: 'goto', markerId: 'out' }]);
    expect(get(s, 700)).toBeUndefined();
    expect(s.gifs!.control({ ...target, kind: 'pauseGif' }, 700, 10)).toBeUndefined();
    s.reset();
    expect(s.snapshot().gifFrames).toBeUndefined();
    s.step(0);
    expect(get(s, 0)).toMatchObject({ frame: 0, status: 'playing' });
  });

  it('resumes on the next image and does not replenish repeats by pausing', () => {
    const s = runtime({ loopCount: 2, startFrame: 1, paused: true });
    s.step(0);
    const clocks = s.gifs!;
    expect(get(s, 600)).toMatchObject({ frame: 1, status: 'paused' });
    clocks.control({ ...target, kind: 'resumeGif' }, 600, 0);
    expect(get(s, 600)).toMatchObject({ frame: 2, status: 'playing' });
    clocks.control({ ...target, kind: 'resumeGif' }, 610, 0);
    expect(get(s, 780)).toMatchObject({ frame: 0, status: 'playing' });
    clocks.control({ ...target, kind: 'pauseGif' }, 1090, 0);
    expect(get(s, 1500)).toMatchObject({ frame: 1, status: 'paused' });
    clocks.control({ ...target, kind: 'resumeGif' }, 1500, 0);
    expect(get(s, 1679)).toMatchObject({ frame: 2, status: 'playing' });
    expect(get(s, 1680)).toMatchObject({ frame: 2, status: 'ended' });
    clocks.control({ ...target, kind: 'rewindGif' }, 1700, 0);
    expect(get(s, 1700)).toMatchObject({ frame: 0, status: 'playing' });
    clocks.control({ ...target, kind: 'pauseGif' }, 1800, 0);
    clocks.control({ ...target, kind: 'setGifFrame', frame: 2 }, 1850, 0);
    expect(get(s, 2000)).toMatchObject({ frame: 2, status: 'paused' });
    expect(() => clocks.control({ ...target, kind: 'setGifFrame', frame: 3 }, 2000, 0)).toThrow(
      '0 to 2',
    );
    clocks.control({ ...target, kind: 'rewindGif' }, 2050, 0);
    expect(get(s, 3000)).toMatchObject({ frame: 0, status: 'paused' });
  });
});

it('starts finite GIFs at placement time, independent of Score jumps, siblings, layers and replacement', () => {
  const sceneId = 'one';
  const score = new StudioScoreRuntime({
    scenes: [{ id: sceneId, name: 'Sky', frameCount: 50 }],
    cast: [{ id: 'airship', name: 'Airship', content: { ...gif, loopCount: 1 } }],
    sprites: [],
    spans: [],
    channels: [],
    markers: [{ id: 'cut', sceneId, name: 'Elsewhere', frame: 31 }],
  });
  score.step(0);
  score.step(100, [{ kind: 'hold' }]);
  const clocks = score.gifs!;
  const left = {
    spriteId: 'a',
    castId: 'airship',
    channel: 1,
    layer: 1,
    x: 4,
    y: 4,
    width: 30,
    height: 30,
    visible: true,
    angle: 0,
  };
  const right = { ...left, spriteId: 'b', channel: 2, layer: 2 };
  clocks.changePlacement(undefined, left, 200, 1);
  clocks.changePlacement(undefined, right, 460, 1);
  expect(get(score, 500, 'a')).toMatchObject({ frame: 1, status: 'playing' });
  expect(get(score, 500, 'b')).toMatchObject({ frame: 0, status: 'playing' });
  const hidden = { ...left, visible: false, layer: 3 };
  clocks.changePlacement(left, hidden, 520, 1);
  score.step(650, [{ kind: 'goto', markerId: 'cut' }]);
  expect(get(score, 650, 'a')).toMatchObject({ frame: 2, status: 'playing' });
  expect(get(score, 650, 'b')).toMatchObject({ frame: 0, status: 'playing' });
  clocks.changePlacement(hidden, left, 765, 32);
  expect(get(score, 800, 'a')).toMatchObject({ frame: 0, status: 'playing' });
  expect(get(score, 800, 'b')).toMatchObject({ frame: 1, status: 'playing' });
  expect(get(score, 1400, 'a')).toMatchObject({ frame: 2, status: 'ended' });
  expect(get(score, 1400, 'b')).toMatchObject({ status: 'playing' });
  clocks.changePlacement(left, undefined, 1400, 38);
  expect(() => clocks.control({ ...target, spriteId: 'a', kind: 'resumeGif' }, 1400, 38)).toThrow(
    'animated GIF',
  );
  const next = { ...left, spriteId: 'new' };
  clocks.changePlacement(undefined, next, 1470, 39);
  expect(get(score, 1660, 'new')).toMatchObject({ frame: 0, status: 'playing' });
  expect(get(score, 1660, 'b')).toMatchObject({ frame: 2, status: 'ended' });
  expect(get(score, 1660, 'a')).toBeUndefined();
  clocks.reset();
  expect(clocks.replay()).toEqual([]);
  expect(clocks.sample(0, 0)).toEqual([]);
  expect(clocks.hasRuntimeSprite('b')).toBe(false);
});
