import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { StudioMediaAssetV1 } from '../src/studio/media-definition';
import type { StudioMediaPlayback } from '../src/studio/media-projection';
import {
  StudioMediaScope,
  StudioMediaStatus,
  StudioScoreAudio,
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
