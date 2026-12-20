import { fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { StudioMasterVolume } from '../src/studio/StudioMasterVolume';
import { StudioMediaScope, StudioScoreAudio } from '../src/studio/StudioMediaPlayback';
import type { StudioMediaPlayback } from '../src/studio/media-projection';

const tone: StudioMediaPlayback = {
  id: 'bell',
  name: 'Bell',
  asset: {
    id: 'bell-original',
    formatVersion: 1,
    kind: 'audio',
    mime: 'audio/wav',
    encoding: 'base64',
    data: 'AA==',
    byteLength: 1,
    sha256: '0'.repeat(64),
    durationMs: 2000,
  },
  timeSeconds: 0.25,
  playing: true,
  playbackRate: 1.25,
  volume: 0.4,
  seekKey: 'first',
};

function mediaBrowser() {
  const create = vi.fn(() => 'blob:http://localhost/studio-audio');
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = create;
      static revokeObjectURL = vi.fn();
    },
  );
  const media = HTMLMediaElement.prototype;
  vi.spyOn(media, 'readyState', 'get').mockReturnValue(1);
  const play = vi.spyOn(media, 'play').mockResolvedValue();
  const pause = vi.spyOn(media, 'pause').mockImplementation(() => {});
  vi.spyOn(media, 'load').mockImplementation(() => {});
  return { create, play, pause };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('mixes playing clips immediately without loading, seeking, pausing or restarting media', () => {
  const { create, play, pause } = mediaBrowser();
  const { container, unmount } = render(
    <StudioMediaScope>
      <StudioMasterVolume />
      <StudioScoreAudio clips={[tone]} />
      <StudioMediaScope>
        <StudioScoreAudio clips={[{ ...tone, volume: 0.7 }]} />
      </StudioMediaScope>
    </StudioMediaScope>,
  );
  const [first, nested] = container.querySelectorAll('audio');
  const slider = container.querySelector('input')!;
  const mute = container.querySelector('button[aria-label="Mute"]')!;
  expect(first.currentTime).toBe(0.25);
  first.currentTime = 0.9;
  fireEvent.change(slider, { target: { value: '50' } });
  expect(first.volume).toBe(0.2);
  expect(nested.volume).toBe(0.35);
  fireEvent.click(mute);
  expect(first.muted).toBe(true);
  expect(nested.muted).toBe(true);
  fireEvent.click(mute);
  expect(first.volume).toBe(0.2);
  expect(first.muted).toBe(false);
  expect(nested.muted).toBe(false);
  expect(first.currentTime).toBe(0.9);
  expect(first.playbackRate).toBe(1.25);
  expect(create).toHaveBeenCalledOnce();
  expect(play).toHaveBeenCalledTimes(2);
  expect(pause).not.toHaveBeenCalled();
  unmount();
});

it('keeps new clips muted, preserves their saved levels and isolates separate workspaces', () => {
  mediaBrowser();
  const view = (clips: StudioMediaPlayback[]) => (
    <>
      <StudioMediaScope>
        <StudioMasterVolume />
        <StudioMasterVolume />
        <StudioScoreAudio clips={clips} />
      </StudioMediaScope>
      <StudioMediaScope>
        <StudioScoreAudio clips={[tone]} />
      </StudioMediaScope>
    </>
  );
  const { container, rerender, unmount } = render(view([]));
  const [first, second] = container.querySelectorAll('input');
  fireEvent.change(first, { target: { value: '30' } });
  expect(second).toHaveValue('30');
  fireEvent.change(second, { target: { value: '0' } });
  expect(first).toHaveValue('0');
  const silent = { ...tone, id: 'silent', volume: 0 };
  rerender(view([tone, silent]));
  const [active, silentClip, separate] = container.querySelectorAll('audio');
  expect(active.muted).toBe(true);
  expect(separate.volume).toBe(0.4);
  expect(separate.muted).toBe(false);
  fireEvent.click(container.querySelector('button[aria-label="Mute"]')!);
  expect(active.volume).toBe(0.12);
  expect(active.muted).toBe(false);
  expect(silentClip.muted).toBe(true);
  expect(second).toHaveValue('30');
  expect(tone.volume).toBe(0.4);
  unmount();
});
