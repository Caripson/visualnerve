import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { emptyStudioProject } from '../src/studio/document';
import { StudioPlayerMediaReview } from '../src/studio/StudioPlayerMediaReview';
import type { StudioMediaAssetV1 } from '../src/studio/media-definition';
import type { StudioMediaPlayback } from '../src/studio/media-projection';
import {
  StudioMediaScope,
  StudioMediaStatus,
  StudioScoreAudio,
  StudioStageVideo,
  useStudioMediaUrl,
} from '../src/studio/StudioMediaPlayback';

const audio: StudioMediaAssetV1 = {
  id: 'bell-original',
  formatVersion: 1,
  kind: 'audio',
  mime: 'audio/wav',
  encoding: 'base64',
  data: 'AA==',
  byteLength: 1,
  sha256: '0'.repeat(64),
  durationMs: 2000,
};

const clip: StudioMediaPlayback = {
  id: 'bell',
  name: 'Bell',
  asset: audio,
  timeSeconds: 0.25,
  playing: true,
  playbackRate: 1.25,
  volume: 0.4,
  seekKey: 'first',
};

function mediaBrowser() {
  const create = vi.fn(() => 'blob:http://localhost/studio-audio');
  const revoke = vi.fn();
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = create;
      static revokeObjectURL = revoke;
    },
  );
  const active = new WeakSet<HTMLMediaElement>();
  const gate = { allowPlayback: true };
  vi.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    return !active.has(this);
  });
  vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(1);
  vi.spyOn(HTMLMediaElement.prototype, 'duration', 'get').mockReturnValue(2);
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    if (!gate.allowPlayback)
      return Promise.reject(new DOMException('Gesture required', 'NotAllowedError'));
    active.add(this);
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    active.delete(this);
  });
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  return { create, revoke, gate, play };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('retries only active sound channels and restarts a repeated click inside the drift tolerance', async () => {
  const { gate, play, create, revoke } = mediaBrowser();
  gate.allowPlayback = false;
  const theme = { ...clip, id: 'sound:1', soundChannel: 1 };
  const click = { ...clip, id: 'sound:2', soundChannel: 2, timeSeconds: 0.08 };
  const view = (music: StudioMediaPlayback, effect: StudioMediaPlayback) => (
    <StudioMediaScope>
      <StudioScoreAudio clips={[music, effect]} />
      <StudioMediaStatus />
    </StudioMediaScope>
  );
  const { container, rerender, unmount } = render(view(theme, click));
  const enable = await screen.findByRole('button', { name: 'Enable media playback' });
  const [music, effect] = container.querySelectorAll('audio');
  expect(play).toHaveBeenCalledTimes(2);
  expect(create).toHaveBeenCalledOnce();
  const silent = { ...theme, playing: false };
  rerender(view(silent, click));
  gate.allowPlayback = true;
  fireEvent.click(enable);
  await waitFor(() => expect(enable).not.toBeInTheDocument());
  expect(play).toHaveBeenCalledTimes(3);
  expect(music.paused).toBe(true);
  expect(effect.paused).toBe(false);
  rerender(view(silent, { ...click, timeSeconds: 0, seekKey: 'restart' }));
  expect(container.querySelectorAll('audio')).toHaveLength(2);
  expect(effect.currentTime).toBe(0);
  expect(music.currentTime).toBe(0.25);
  unmount();
  expect(revoke).toHaveBeenCalledOnce();
});

it('reuses a paused button sound for its first script channel and isolates overlapping plays', async () => {
  const { create, play, revoke } = mediaBrowser();
  const button = { ...audio, durationMs: 150 };
  const assets = [button];
  const click = (n: number): StudioMediaPlayback => ({
    ...clip,
    asset: { ...button },
    id: 'sound:' + n,
    soundChannel: n,
    timeSeconds: 0.03,
    playbackRate: 1,
  });
  const view = (...clips: StudioMediaPlayback[]) => (
    <StudioMediaScope>
      <StudioScoreAudio clips={clips} soundAssets={assets} />
    </StudioMediaScope>
  );
  const { container, rerender, unmount } = render(view());
  const byChannel = (channel: number) =>
    container.querySelector<HTMLAudioElement>(`[data-sound-channel="${channel}"]`);
  const prepared = container.querySelector('audio')!;
  expect(prepared.getAttribute('src')).toBe('blob:http://localhost/studio-audio');
  fireEvent.loadedMetadata(prepared);
  fireEvent.loadedData(prepared);
  expect(prepared.muted).toBe(true);
  expect(play).not.toHaveBeenCalled();
  const second = click(2);
  rerender(view(second));
  expect(byChannel(2)).toBe(prepared);
  expect(prepared.muted).toBe(false);
  expect(prepared.paused).toBe(false);
  expect(create).toHaveBeenCalledOnce();
  expect(revoke).not.toHaveBeenCalled();
  const first = click(1);
  rerender(view(first, second));
  const other = byChannel(1)!;
  expect(other).not.toBe(prepared);
  expect(byChannel(2)).toBe(prepared);
  expect(other.paused).toBe(false);
  rerender(view(first));
  expect(byChannel(1)).toBe(other);
  expect(prepared.paused).toBe(true);
  expect(play).toHaveBeenCalledTimes(2);
  rerender(view());
  expect(other.paused).toBe(true);
  expect(revoke).not.toHaveBeenCalled();
  rerender(view(first));
  expect(byChannel(1)).toBe(prepared);
  unmount();
  expect(revoke).toHaveBeenCalledOnce();
});

it('retries a failed preload when a script actually plays the sound', () => {
  mediaBrowser();
  const effect = { ...audio, durationMs: 150 };
  const assets = [effect];
  const view = (clips: StudioMediaPlayback[]) => (
    <StudioMediaScope>
      <StudioScoreAudio clips={clips} soundAssets={assets} />
      <StudioMediaStatus />
    </StudioMediaScope>
  );
  const { container, rerender, unmount } = render(view([]));
  const element = container.querySelector('audio')!;
  fireEvent.error(element);
  expect(screen.queryByRole('alert')).toBeNull();
  rerender(view([{ ...clip, asset: effect, timeSeconds: 0, soundChannel: 2 }]));
  expect(HTMLMediaElement.prototype.load).toHaveBeenCalledOnce();
  expect(element.paused).toBe(false);
  fireEvent.error(element);
  expect(screen.getByRole('alert')).toHaveTextContent('Could not play Bell.');
  unmount();
});

it('limits silent preparation to eight small WAV originals and releases all on Stop', () => {
  const { create, play, revoke } = mediaBrowser();
  const short = { ...audio, durationMs: 250 };
  const assets: StudioMediaAssetV1[] = [
    audio,
    { ...short, mime: 'audio/mpeg' },
    { ...short, byteLength: 256 * 1024 + 1 },
    ...Array.from({ length: 10 }, (_, i) => ({
      ...short,
      id: 'effect-' + i,
      sha256: String(i + 1).padStart(64, '0'),
    })),
  ];
  const { container, rerender, unmount } = render(
    <StudioScoreAudio clips={[]} soundAssets={assets} />,
  );
  expect(container.querySelectorAll('audio')).toHaveLength(8);
  expect(play).not.toHaveBeenCalled();
  expect(create).toHaveBeenCalledTimes(8);
  rerender(<StudioScoreAudio clips={[]} />);
  expect(revoke).toHaveBeenCalledTimes(8);
  expect(container.querySelectorAll('audio')).toHaveLength(0);
  unmount();
});

it('waits for a user playback gesture and seeks or silences the shared Score clip', async () => {
  const browser = mediaBrowser();
  browser.gate.allowPlayback = false;
  const view = (value: StudioMediaPlayback) => (
    <StudioMediaScope>
      <StudioScoreAudio clips={[value]} />
      <StudioMediaStatus />
    </StudioMediaScope>
  );
  const { container, rerender, unmount } = render(view(clip));
  const element = container.querySelector('audio')!;
  const enable = await screen.findByRole('button', { name: 'Enable media playback' });
  expect(element.src).toBe('blob:http://localhost/studio-audio');
  expect(element.playbackRate).toBe(1.25);
  expect(element.volume).toBe(0.4);
  expect(browser.play).toHaveBeenCalledOnce();
  rerender(view({ ...clip, timeSeconds: 0.3 }));
  expect(browser.play).toHaveBeenCalledOnce();

  browser.gate.allowPlayback = true;
  fireEvent.click(enable);
  expect(element.paused).toBe(false);
  expect(element.currentTime).toBe(0.3);
  await waitFor(() => expect(enable).not.toBeInTheDocument());
  rerender(view({ ...clip, timeSeconds: 0.32, seekKey: 'marker-jump' }));
  expect(element.currentTime).toBe(0.32);
  rerender(view({ ...clip, timeSeconds: 0.31, seekKey: 'marker-jump', playing: false }));
  expect(element.paused).toBe(true);
  expect(element.currentTime).toBe(0.31);
  unmount();
  expect(element).not.toHaveAttribute('src');
  expect(browser.revoke).toHaveBeenCalledExactlyOnceWith('blob:http://localhost/studio-audio');
});

it.each(['reject', 'clamp'])(
  'seeks silently when a browser would %s the script tempo, then resumes at a supported speed',
  (mode) => {
    const browser = mediaBrowser();
    const prototype = HTMLMediaElement.prototype;
    const setRate = Object.getOwnPropertyDescriptor(prototype, 'playbackRate')!.set!;
    const rate = vi.spyOn(prototype, 'playbackRate', 'set').mockImplementation(function (
      this: HTMLMediaElement,
      value: number,
    ) {
      if (value === 100 && mode === 'reject') throw new DOMException('Rate', 'NotSupportedError');
      setRate.call(this, value === 100 ? 16 : value);
    });
    const view = (playbackRate: number, timeSeconds: number) => (
      <StudioMediaScope>
        <StudioScoreAudio clips={[{ ...clip, playbackRate, timeSeconds }]} />
        <StudioMediaStatus />
      </StudioMediaScope>
    );
    const { container, rerender, unmount } = render(view(0.2, 0.25));
    const element = container.querySelector('audio')!;
    expect(element.paused).toBe(false);
    expect(element.playbackRate).toBe(0.2);
    rerender(view(100, 0.28));
    expect(element.paused).toBe(true);
    expect(element.currentTime).toBe(0.28);
    rerender(view(100, 0.32));
    expect(element.currentTime).toBe(0.32);
    expect(rate).toHaveBeenCalledTimes(2);
    expect(browser.play).toHaveBeenCalledOnce();
    expect(screen.queryByRole('alert')).toBeNull();
    rerender(view(0.8, 0.35));
    expect(element.paused).toBe(false);
    expect(element.currentTime).toBe(0.35);
    expect(element.playbackRate).toBe(0.8);
    expect(browser.play).toHaveBeenCalledTimes(2);
    unmount();
  },
);

it('shares local bytes with Cast controls and releases them after the last consumer closes', () => {
  const browser = mediaBrowser();
  function CastPreview() {
    const url = useStudioMediaUrl(audio);
    return <audio aria-label="Cast preview" controls src={url} />;
  }
  const view = (showPreview: boolean) => (
    <StudioMediaScope>
      <StudioScoreAudio clips={[{ ...clip, playing: false }]} />
      {showPreview && <CastPreview />}
    </StudioMediaScope>
  );
  const { rerender, unmount } = render(view(true));
  expect(screen.getByLabelText('Cast preview')).toHaveAttribute(
    'src',
    'blob:http://localhost/studio-audio',
  );
  expect(browser.create).toHaveBeenCalledExactlyOnceWith(expect.any(Blob));
  rerender(view(false));
  expect(browser.revoke).not.toHaveBeenCalled();
  unmount();
  expect(browser.revoke).toHaveBeenCalledExactlyOnceWith('blob:http://localhost/studio-audio');
});

function webAudio() {
  const parameter = () => ({
    setValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
  });
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
  const sources = new WeakSet<HTMLMediaElement>();
  const context = Object.assign(new EventTarget(), {
    state: 'running',
    currentTime: 9,
    destination: node(),
    resume: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    createMediaElementSource: vi.fn((element: HTMLMediaElement) => {
      if (sources.has(element)) throw new Error('Already attached');
      sources.add(element);
      return node();
    }),
    createGain: vi.fn(() => ({ ...node(), gain: parameter() })),
    createStereoPanner: vi.fn(() => ({ ...node(), pan: parameter() })),
  });
  const created = vi.fn();
  vi.stubGlobal(
    'AudioContext',
    class {
      constructor() {
        created();
        return context;
      }
    },
  );
  return { context, created };
}

function output(...clips: StudioMediaPlayback[]) {
  return (
    <StudioMediaScope>
      <StudioScoreAudio clips={clips} />
      <StudioMediaStatus />
    </StudioMediaScope>
  );
}

it('shares a lazy output graph, reuses the element source through queued members and releases it after the last channel', async () => {
  mediaBrowser();
  const { context, created } = webAudio();
  const first = { ...clip, soundChannel: 1, pan: 0 };
  const { container, rerender, unmount } = render(output(first));
  expect(created).not.toHaveBeenCalled();
  const left = { ...first, pan: -100 };
  const right = { ...first, soundChannel: 8, pan: 40 };
  rerender(output(left, right));
  expect(created).toHaveBeenCalledOnce();
  expect(context.createMediaElementSource).toHaveBeenCalledTimes(2);
  const [a, b] = context.createStereoPanner.mock.results.map((result) => result.value);
  expect(a.pan.setValueAtTime).toHaveBeenCalledWith(-1, 9);
  expect(b.pan.setValueAtTime).toHaveBeenCalledWith(0.4, 9);
  expect(a.connect).toHaveBeenCalledWith(context.destination);
  expect(container.querySelector('audio')!.volume).toBe(1);
  const next = { ...first, asset: { ...audio, id: 'next', sha256: '2'.repeat(64) } };
  rerender(output(next));
  expect(context.createMediaElementSource).toHaveBeenCalledTimes(2);
  expect(a.pan.setValueAtTime).toHaveBeenLastCalledWith(0, 9);
  expect(b.disconnect).toHaveBeenCalledOnce();
  await Promise.resolve();
  expect(context.close).not.toHaveBeenCalled();
  unmount();
  await waitFor(() => expect(context.close).toHaveBeenCalledOnce());
});

it('schedules the remaining ramp between snapshots and cancels it on Pause without seeking on a mix change', async () => {
  const { play } = mediaBrowser();
  const { context } = webAudio();
  const start = { ...clip, soundChannel: 4, volume: 0, fade: { to: 0.6, remainingSeconds: 2 } };
  const { container, rerender, unmount } = render(output(start));
  const audio = container.querySelector('audio')!;
  expect(audio.muted).toBe(false);
  const { gain } = context.createGain.mock.results[0].value;
  expect(gain.setValueAtTime).toHaveBeenCalledWith(0, 9);
  expect(gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.6, 11);
  context.currentTime = 9.5;
  rerender(
    output({ ...start, volume: 0.15, fade: { to: 0.6, remainingSeconds: 1.5 }, timeSeconds: 0.26 }),
  );
  expect(gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0.6, 11);
  expect(audio.currentTime).toBe(0.25);
  expect(play).toHaveBeenCalledOnce();
  context.currentTime = 10;
  rerender(output({ ...start, volume: 0.3, fade: undefined, playing: false }));
  expect(gain.cancelScheduledValues).toHaveBeenLastCalledWith(10);
  expect(gain.setValueAtTime).toHaveBeenLastCalledWith(0.3, 10);
  expect(gain.linearRampToValueAtTime).toHaveBeenCalledTimes(2);
  expect(audio.paused).toBe(true);
  unmount();
});

it('retries a suspended Web Audio output on a gesture and removes its warning after playback resumes', async () => {
  mediaBrowser();
  const { context } = webAudio();
  context.state = 'suspended';
  const channel = { ...clip, soundChannel: 3, pan: -65 };
  const { rerender, unmount } = render(output(channel));
  const button = await screen.findByRole('button', { name: 'Enable media playback' });
  rerender(output({ ...channel, timeSeconds: 0.32 }));
  expect(context.resume).toHaveBeenCalledOnce();
  context.resume.mockImplementationOnce(async () => {
    context.state = 'running';
  });
  fireEvent.click(button);
  await waitFor(() => expect(button).not.toBeInTheDocument());
  expect(context.resume).toHaveBeenCalledTimes(2);
  unmount();
});

it('keeps sampled levels and reports centered playback when stereo output is unavailable', () => {
  mediaBrowser();
  vi.stubGlobal('AudioContext', undefined);
  const channel = { ...clip, soundChannel: 2, pan: 100 };
  const { container, rerender, unmount } = render(output(channel));
  const element = container.querySelector('audio')!;
  expect(screen.getByRole('status')).toHaveTextContent('Stereo pan unavailable');
  expect(element.paused).toBe(false);
  rerender(output({ ...channel, volume: 0.32, pan: 0, fade: { to: 0, remainingSeconds: 1 } }));
  expect(element.volume).toBe(0.32);
  expect(screen.queryByRole('status')).toBeNull();
  unmount();
});

it('waits for metadata and stops a ranged clip even when the worker is late', async () => {
  vi.useFakeTimers();
  try {
    const { play } = mediaBrowser();
    const ready = vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(0);
    const first = {
      ...clip,
      soundChannel: 1,
      timeSeconds: 1.5,
      endTimeSeconds: 1.75,
      playbackRate: 1,
    };
    const view = (value: StudioMediaPlayback) => (
      <StudioMediaScope>
        <StudioScoreAudio clips={[value]} />
      </StudioMediaScope>
    );
    const { container, rerender, unmount } = render(view(first));
    const element = container.querySelector('audio')!;
    expect(play).not.toHaveBeenCalled();
    ready.mockReturnValue(2);
    fireEvent.loadedMetadata(element);
    expect(element.currentTime).toBe(1.5);
    await vi.advanceTimersByTimeAsync(249);
    expect(element.paused).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(element.paused).toBe(true);
    expect(element.currentTime).toBe(1.75);
    rerender(view({ ...first, timeSeconds: 1.745 }));
    expect(play).toHaveBeenCalledTimes(1);

    // A previous decoder position can survive until the backward seek has landed.
    const seek = vi.spyOn(element, 'currentTime', 'get').mockReturnValue(1.75);
    rerender(view({ ...first, timeSeconds: 0.125, endTimeSeconds: 0.375, seekKey: 'next' }));
    seek.mockRestore();
    await vi.advanceTimersByTimeAsync(10);
    expect(element.paused).toBe(false);
    expect(play).toHaveBeenCalledTimes(2);
    rerender(
      view({
        ...first,
        timeSeconds: 0.135,
        endTimeSeconds: 0.375,
        seekKey: 'next',
        playing: false,
      }),
    );
    await vi.advanceTimersByTimeAsync(1000);
    expect(element.currentTime).toBe(0.135);
    unmount();
  } finally {
    vi.useRealTimers();
  }
});

it('parks a finished WAV before EOF so the same decoder can start a new excerpt', () => {
  mediaBrowser();
  const view = (value: StudioMediaPlayback) => (
    <StudioMediaScope>
      <StudioScoreAudio clips={[value]} />
    </StudioMediaScope>
  );
  const { container, rerender, unmount } = render(view(clip));
  const audio = container.querySelector('audio')!;
  rerender(view({ ...clip, playing: false, timeSeconds: 2 }));
  expect(audio.currentTime).toBeLessThan(audio.duration);
  expect(audio.currentTime).toBeCloseTo(audio.duration, 3);
  rerender(view({ ...clip, timeSeconds: 0.9, endTimeSeconds: 1.1, seekKey: 'excerpt' }));
  expect(audio.currentTime).toBe(0.9);
  expect(audio.paused).toBe(false);
  unmount();
});

it('lets a compressed clip settle without losing exact jumps, pauses or the stop time', async () => {
  vi.useFakeTimers();
  try {
    mediaBrowser();
    const sound: StudioMediaPlayback = {
      ...clip,
      asset: { ...audio, kind: 'audio', mime: 'audio/ogg' },
      playbackRate: 1,
      timeSeconds: 0,
      endTimeSeconds: 1.75,
    };
    const view = (timeSeconds: number, seekKey = 'first', playing = true) => (
      <StudioMediaScope>
        <StudioScoreAudio clips={[{ ...sound, timeSeconds, seekKey, playing }]} />
      </StudioMediaScope>
    );
    const { container, rerender, unmount } = render(view(0));
    const element = container.querySelector('audio')!;
    await vi.advanceTimersByTimeAsync(0);
    // The decoder is still at the original seek point while ticks arrive.
    const seek = vi.spyOn(element, 'currentTime', 'set');
    for (const time of [0.06, 0.12, 0.18, 0.24]) rerender(view(time));
    expect(seek).not.toHaveBeenCalled();
    rerender(view(0.35));
    expect(seek).toHaveBeenLastCalledWith(0.35);
    rerender(view(0.38, 'jump'));
    expect(seek).toHaveBeenLastCalledWith(0.38);
    rerender(view(0.39, 'jump', false));
    expect(element.paused).toBe(true);
    expect(seek).toHaveBeenLastCalledWith(0.39);
    rerender(view(0.4, 'restart'));
    await vi.advanceTimersByTimeAsync(90);
    rerender(view(0.49, 'restart'));
    expect(seek).toHaveBeenLastCalledWith(0.4);
    await vi.advanceTimersByTimeAsync(1259);
    expect(element.paused).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(element.paused).toBe(true);
    expect(element.currentTime).toBe(1.75);
    unmount();
  } finally {
    vi.useRealTimers();
  }
});

it('stops MP3 playback before native decoder padding and restarts the same Cast original', async () => {
  vi.useFakeTimers();
  try {
    mediaBrowser();
    vi.spyOn(HTMLMediaElement.prototype, 'duration', 'get').mockReturnValue(2.029);
    const sound: StudioMediaPlayback = {
      ...clip,
      asset: { ...audio, kind: 'audio', mime: 'audio/mpeg' },
      playbackRate: 1,
      timeSeconds: 1.75,
    };
    const view = (value: StudioMediaPlayback) => (
      <StudioMediaScope>
        <StudioScoreAudio clips={[value]} />
      </StudioMediaScope>
    );
    const { container, rerender, unmount } = render(view(sound));
    const element = container.querySelector('audio')!;
    await vi.advanceTimersByTimeAsync(249);
    expect(element.paused).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(element.paused).toBe(true);
    expect(element.currentTime).toBe(2);
    rerender(view({ ...sound, timeSeconds: 0, seekKey: 'loop 2' }));
    expect(element.currentTime).toBe(0);
    expect(element.paused).toBe(false);
    unmount();
  } finally {
    vi.useRealTimers();
  }
});

const movieAsset: StudioMediaAssetV1 = {
  ...audio,
  id: 'film',
  kind: 'video',
  widthPx: 160,
  heightPx: 90,
  mime: 'video/webm',
  sha256: '1'.repeat(64),
};

it('routes just one sound per video across language selection, picture freeze, pause and exit', () => {
  const browser = mediaBrowser();
  const film = { ...clip, id: 'video', name: 'Movie', asset: movieAsset };
  const dub = { ...clip, id: 'dub', audioTrack: 3 };
  const alternate = {
    ...film,
    audioTrack: 3,
    caption: 'Two lines\n<speak>',
    textTrack: 4,
    volume: 0,
    detachedAudio: dub,
  };
  const present = (frame: StudioMediaPlayback) => (
    <StudioMediaScope>
      <StudioStageVideo clip={frame} />
    </StudioMediaScope>
  );
  const { container, rerender, unmount } = render(present(film));
  const video = container.querySelector('video')!;
  expect(video.muted).toBe(false);
  expect(video.paused).toBe(false);
  expect(container.querySelector('audio')).toBeNull();
  rerender(present(alternate));
  const sound = container.querySelector('audio')!;
  expect(sound).toHaveAttribute('data-video-audio-track', '3');
  expect(video.muted).toBe(true);
  expect(video.currentTime).toBe(sound.currentTime);
  expect(sound.volume).toBe(0.4);
  expect(sound.paused).toBe(false);
  // Both decoders are still settling. Do not restart them for a small delay.
  rerender(
    present({ ...alternate, timeSeconds: 0.34, detachedAudio: { ...dub, timeSeconds: 0.34 } }),
  );
  expect(video.currentTime).toBe(0.25);
  expect(sound.currentTime).toBe(0.25);
  rerender(
    present({
      ...alternate,
      timeSeconds: 0.34,
      seekKey: 'jump',
      detachedAudio: { ...dub, timeSeconds: 0.34, seekKey: 'jump' },
    }),
  );
  expect(video.currentTime).toBe(0.34);
  expect(sound.currentTime).toBe(0.34);
  const subtitle = container.querySelector('[data-video-caption="4"]')!;
  expect(subtitle.querySelector('speak')).toBeNull();
  expect([...subtitle.querySelectorAll('text')].map((line) => line.textContent)).toEqual([
    'Two lines',
    '<speak>',
  ]);
  const frozen = {
    ...film,
    volume: 0,
    audioTrack: 2,
    frozenTimeMs: 250,
    timeSeconds: 0.25,
    playing: false,
    detachedAudio: { ...film, audioTrack: 2, timeSeconds: 0.82 },
  };
  rerender(present(frozen));
  expect(video.muted).toBe(true);
  expect(video.paused).toBe(true);
  expect(video.currentTime).toBe(0.25);
  expect(sound.paused).toBe(true);
  expect(container.querySelector('audio')).toBeNull();
  const original = container.querySelector<HTMLVideoElement>('[data-video-audio-track="2"]')!;
  expect(original).toHaveAttribute('hidden');
  expect(original.paused).toBe(false);
  expect(original.currentTime).toBe(0.82);
  expect(container.querySelector('[data-video-caption]')).toBeNull();
  rerender(present({ ...frozen, detachedAudio: { ...frozen.detachedAudio, playing: false } }));
  expect(original.paused).toBe(true);
  rerender(present({ ...film, timeSeconds: 0.82 }));
  expect(video.paused).toBe(false);
  expect(video.muted).toBe(false);
  expect(video.currentTime).toBe(0.82);
  expect(container.querySelector('audio')).toBeNull();
  rerender(present(alternate));
  const active = container.querySelector('audio')!;
  unmount();
  expect(active.paused).toBe(true);
  expect(active).not.toHaveAttribute('src');
  expect(browser.create).toHaveBeenCalledTimes(3);
  expect(browser.revoke).toHaveBeenCalledTimes(3);
});

it('reviews every included soundtrack and caption even when disabled by default', async () => {
  mediaBrowser();
  const project = emptyStudioProject();
  project.mediaAssets = [audio, movieAsset];
  project.cast.push({
    id: 'm',
    name: 'Film',
    content: {
      kind: 'media',
      assetId: movieAsset.id,
      audioTrack: 0,
      tracks: [
        { kind: 'audio', assetId: audio.id, name: 'Voice-over' },
        {
          kind: 'text',
          name: 'Swedish',
          cues: [{ startMs: 0, endMs: 1000, text: 'I hamnen\n<länk>' }],
        },
      ],
    },
  });
  const { container, unmount } = render(<StudioPlayerMediaReview project={project} />);
  fireEvent.click(screen.getByText('Included audio and video originals (2)'));
  expect(await screen.findByText('Film · track 3 · Voice-over')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Film'));
  expect(await screen.findByText('Initial sound · Muted')).toBeVisible();
  expect(screen.getByText('Initial captions · Off')).toBeVisible();
  fireEvent.click(screen.getByText('Swedish · 1 caption'));
  expect(await screen.findByText('I hamnen <länk>')).toBeVisible();
  expect(container.querySelector('länk')).toBeNull();
  unmount();
});
