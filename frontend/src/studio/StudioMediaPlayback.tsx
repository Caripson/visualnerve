import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { SVG_FONT } from '../export/svg-native';
import { studioMediaBlob, type StudioMediaAssetV1 } from './media-definition';
import type { StudioMediaPlayback } from './media-projection';
import { StudioSoundMixer, type MediaIssue } from './sound-mixer';
import { videoCaptionLayout } from './video-caption';
import './media-playback.css';

type ReportIssue = (source: symbol, issue?: MediaIssue) => void;
const MediaContext = createContext<
  | { mixer: StudioSoundMixer; report: ReportIssue; issues: ReadonlyMap<symbol, MediaIssue> }
  | undefined
>(undefined);

type MasterVolume = { level: number; muted: boolean };
const VolumeContext = createContext<
  { volume: MasterVolume; setVolume: (volume: MasterVolume) => void } | undefined
>(undefined);

export function useStudioMasterVolume() {
  return useContext(VolumeContext);
}

const sources = new Map<string, { url: string; references: number }>();

function localSource(asset: StudioMediaAssetV1) {
  const key = `${asset.mime}:${asset.sha256}`;
  let source = sources.get(key);
  if (!source) {
    source = { url: URL.createObjectURL(studioMediaBlob(asset)), references: 0 };
    sources.set(key, source);
  }
  source.references++;
  return {
    url: source.url,
    release() {
      if (--source.references > 0) return;
      sources.delete(key);
      URL.revokeObjectURL(source.url);
    },
  };
}

export function useStudioMediaUrl(asset?: StudioMediaAssetV1): string | undefined {
  const [source, setSource] = useState<{ asset: StudioMediaAssetV1; url: string }>();
  useLayoutEffect(() => {
    if (!asset) {
      setSource(undefined);
      return;
    }
    const url = localSource(asset);
    setSource({ asset, url: url.url });
    return url.release;
  }, [asset]);
  return source?.asset === asset ? source?.url : undefined;
}

type LocalClip = StudioMediaPlayback & { preloading?: true };

function attachMedia(
  element: HTMLMediaElement,
  asset: StudioMediaAssetV1,
  onIssue: (issue?: MediaIssue) => void,
  mixer: StudioSoundMixer | undefined,
  onMixIssue: (issue?: MediaIssue) => void,
) {
  let output: ReturnType<StudioSoundMixer['connect']> | undefined;
  let nativeOnly = false;
  let panWarning = false;
  const source = localSource(asset);
  let clip: LocalClip | undefined;
  let seekKey: string | undefined;
  let lastSeekTime = 0;
  let rejectedRate: number | undefined;
  let pending = false;
  let blocked = false;
  let failed = false;
  let closed = false;
  let generation = 0;
  let stopTimer: ReturnType<typeof setTimeout> | undefined;
  let finishedKey: string | undefined;
  const retry = () => sync(true);

  function reportFailure() {
    if (closed || failed || !clip) return;
    cancelStop();
    failed = true;
    if (!clip.preloading) onIssue({ name: clip.name });
  }

  // Native playback limits vary by browser. Keep seeking the paused element
  // if it rejects or clamps the requested tempo, then retry on a rate change.
  function applyRate(rate: number) {
    if (rejectedRate === rate) return false;
    rejectedRate = undefined;
    try {
      if (element.playbackRate !== rate) element.playbackRate = rate;
      if (element.playbackRate === rate) return true;
    } catch {
      // Unsupported speed does not mean the underlying media failed to load.
    }
    rejectedRate = rate;
    return false;
  }

  // The decoder keeps playing between worker snapshots. Stop the old
  // interval even if the next snapshot arrives late. A loop or a queue
  // handoff gets a new seek key, even when reusing the very same original.
  function cancelStop() {
    clearTimeout(stopTimer);
    stopTimer = undefined;
  }

  function sync(force = false) {
    if (closed || !clip || failed) return;
    cancelStop();
    const key = `${clip.id}:${clip.seekKey}:${clip.playbackRate}`;
    // Compressed audio decoders can report encoder padding after the
    // last sample. End on the same stream boundary as Score and VNS.
    const streamEnd =
      asset.kind === 'audio' && asset.mime !== 'audio/wav' ? asset.durationMs / 1000 : undefined;
    const duration = Math.min(
      streamEnd ?? Infinity,
      Number.isFinite(element.duration) ? element.duration : Infinity,
      clip.endTimeSeconds ?? Infinity,
    );
    // Seeking to the exact EOF of a WAV can make Firefox reject every
    // later seek on the same element. Park inside the last packet while
    // keeping the logical stop at the exact exclusive boundary.
    const lastSeek =
      asset.kind === 'video'
        ? Math.max(0, duration - 0.001)
        : duration === element.duration
          ? Math.max(0, duration - 0.0001)
          : duration;
    const time = Math.min(clip.timeSeconds, duration);
    if (finishedKey === key && clip.playing && time < duration) return;
    finishedKey = undefined;
    const shouldPlay = applyRate(clip.playbackRate) && clip.playing && time < duration;
    if (!shouldPlay && (pending || blocked || !element.paused)) {
      generation++;
      pending = false;
      blocked = false;
      onIssue();
      element.pause();
    }

    let position = time;
    try {
      if (element.readyState >= 1) {
        const paired =
          clip.detachedAudio || clip.textTrack || (clip.audioTrack !== undefined && element.hidden);
        const tolerance = !shouldPlay
          ? 0.002
          : paired
            ? 0.07
            : clip.endTimeSeconds !== undefined
              ? 0.04
              : 0.125;
        // A track switch or compressed audio seek can take several frames
        // to settle. Re-seeking on each tick can keep WebKit silent for the
        // whole clip. Pauses, cuts, jumps and large drifts still seek now.
        const drift = Math.abs(element.currentTime - time);
        const settling =
          (paired || streamEnd !== undefined) &&
          shouldPlay &&
          drift <= 0.25 &&
          (element.seeking || pending || Math.abs(time - lastSeekTime) < 0.4 * clip.playbackRate);
        if (key !== seekKey || force || (!settling && drift > tolerance)) {
          element.currentTime = Math.min(time, lastSeek);
          lastSeekTime = time;
        } else if (!element.seeking) {
          // A decoder may still report the previous interval while seeking
          // backwards. Use its position only after the new seek has landed.
          position = Math.max(time, element.currentTime);
        }
        seekKey = key;
      } else if (time > 0) {
        // Wait for metadata so an excerpt never starts at the head of the file.
        return;
      }
    } catch {
      element.pause();
      reportFailure();
      return;
    }

    if (!shouldPlay || (blocked && !force)) return;
    if (clip.endTimeSeconds !== undefined || streamEnd !== undefined) {
      const remaining = duration - position;
      stopTimer = setTimeout(
        () => {
          finishedKey = key;
          generation++;
          pending = false;
          element.pause();
          try {
            element.currentTime = lastSeek;
          } catch {
            reportFailure();
          }
        },
        Math.max(0, (remaining * 1000) / clip.playbackRate),
      );
    }
    if (pending || !element.paused) return;
    const retrying = blocked;
    blocked = false;
    if (!retrying) onIssue();
    pending = true;
    const attempt = ++generation;
    void Promise.resolve(element.play()).then(
      () => {
        if (closed || attempt !== generation) return;
        pending = false;
        if (retrying && !failed) onIssue();
      },
      (error: unknown) => {
        if (closed || attempt !== generation) return;
        pending = false;
        cancelStop();
        if (error instanceof DOMException && error.name === 'NotAllowedError' && clip) {
          blocked = true;
          onIssue({ name: clip.name, retry });
        } else if (error instanceof DOMException && error.name === 'AbortError') {
          if (retrying) onIssue();
        } else {
          reportFailure();
        }
      },
    );
  }

  const loaded = () => {
    rejectedRate = undefined;
    sync();
  };
  element.addEventListener('loadedmetadata', loaded);
  element.addEventListener('error', reportFailure);
  element.src = source.url;
  return {
    update(next: LocalClip, gain: number) {
      const mixOnly = clip === next;
      const resumed = !clip?.playing && next.playing;
      const retryPreload = failed && clip?.preloading && !next.preloading;
      clip = next;
      // Mix at the output so changing the monitor level never seeks or restarts a clip.
      try {
        // Only a failed playback request should report a named Cast error.
        if (retryPreload) {
          failed = false;
          element.load();
        }
        if (
          !output &&
          !nativeOnly &&
          mixer &&
          next.soundChannel &&
          (next.pan || next.fade || mixer.hasSource(element))
        ) {
          try {
            output = mixer.connect(element, onMixIssue);
          } catch {
            // Keep native playback and the sampled fade on browsers without Web Audio.
            nativeOnly = true;
          }
        }
        const warn = nativeOnly && !!next.pan && next.playing;
        if (warn !== panWarning) {
          panWarning = warn;
          onMixIssue(warn ? { name: next.name, centered: true } : undefined);
        }
        if (output) {
          output.update(next, gain);
          element.volume = 1;
          element.muted = gain === 0 || (next.volume === 0 && !next.fade?.to);
        } else {
          const volume = next.volume * gain;
          element.volume = volume;
          element.muted = volume === 0;
        }
      } catch {
        element.pause();
        reportFailure();
        return;
      }
      if (!mixOnly) sync(resumed);
    },
    disconnect() {
      closed = true;
      cancelStop();
      element.removeEventListener('loadedmetadata', loaded);
      element.removeEventListener('error', reportFailure);
      element.pause();
      element.removeAttribute('src');
      element.load();
      source.release();
      output?.disconnect();
      if (panWarning) onMixIssue();
      onIssue();
    },
  };
}

function useLocalPlayback<Element extends HTMLMediaElement>(clip: StudioMediaPlayback) {
  const ref = useRef<Element>(null);
  const controller = useRef<ReturnType<typeof attachMedia>>(undefined);
  const key = useRef(Symbol('Studio media element'));
  const { report, mixer } = useContext(MediaContext) ?? {};
  const master = useStudioMasterVolume()?.volume;
  const gain = master?.muted ? 0 : (master?.level ?? 100) / 100;
  const { asset } = clip;
  useLayoutEffect(() => {
    if (!ref.current) return;
    const id = key.current;
    const mixId = Symbol('Studio sound output');
    const playback = attachMedia(
      ref.current,
      asset,
      (issue) => report?.(id, issue),
      mixer,
      (issue) => report?.(mixId, issue),
    );
    controller.current = playback;
    return () => {
      controller.current = undefined;
      playback.disconnect();
    };
  }, [asset, report, mixer]);
  useLayoutEffect(() => controller.current?.update(clip, gain), [clip, gain]);
  return ref;
}

export function StudioMediaScope({ children }: { children: ReactNode }) {
  // Nested Film Loop previews have their own issue reporting but share the workspace mix.
  const inherited = useStudioMasterVolume();
  const [volume, setVolume] = useState({ level: 100, muted: false });
  const master = useMemo(() => inherited ?? { volume, setVolume }, [inherited, volume]);
  const [mixer] = useState(() => new StudioSoundMixer());
  const [issues, setIssues] = useState<ReadonlyMap<symbol, MediaIssue>>(() => new Map());
  const report = useCallback<ReportIssue>((id, issue) => {
    setIssues((current) => {
      const previous = current.get(id);
      if (
        previous?.name === issue?.name &&
        previous?.retry === issue?.retry &&
        previous?.centered === issue?.centered
      )
        return current;
      const next = new Map(current);
      if (issue) next.set(id, issue);
      else next.delete(id);
      return next;
    });
  }, []);
  const value = useMemo(() => ({ mixer, report, issues }), [mixer, report, issues]);
  return (
    <VolumeContext.Provider value={master}>
      <MediaContext.Provider value={value}>{children}</MediaContext.Provider>
    </VolumeContext.Provider>
  );
}

export function StudioMediaStatus({
  focusFallback,
}: {
  focusFallback?: RefObject<HTMLElement | null>;
}) {
  const status = useContext(MediaContext);
  const retryFocus = useCallback(
    (button: HTMLButtonElement | null) => {
      if (!button || !focusFallback) return;
      return () => {
        const doc = button.ownerDocument;
        if (doc.activeElement !== button) return;
        // Move focus after React removes the retry action.
        requestAnimationFrame(() => {
          if (doc.activeElement === doc.body) focusFallback.current?.focus();
        });
      };
    },
    [focusFallback],
  );
  if (!status?.issues.size) return null;
  const issues = [...status.issues.values()];
  const blocked = issues.flatMap(({ retry }) => (retry ? [retry] : []));
  const centered = issues.filter((issue) => issue.centered).map((issue) => issue.name);
  const failed = issues
    .filter(({ retry, centered }) => !retry && !centered)
    .map(({ name }) => name);
  return (
    <div className="studio-media-status" role="group" aria-label="Score media playback">
      {centered.length > 0 && (
        <span role="status">
          Stereo pan unavailable. Playing {centered.join(', ')} in the center.
        </span>
      )}
      {failed.length > 0 && <span role="alert">Could not play {failed.join(', ')}.</span>}
      {blocked.length > 0 && (
        <>
          <span role="status">Allow the browser to play this Score media.</span>
          <button
            ref={retryFocus}
            type="button"
            onClick={() => blocked.forEach((retry) => retry())}
          >
            Enable media playback
          </button>
        </>
      )}
    </div>
  );
}

function StudioAudioElement({ clip }: { clip: StudioMediaPlayback }) {
  const ref = useLocalPlayback<HTMLAudioElement>(clip);
  return (
    <audio
      ref={ref}
      data-sound-channel={clip.soundChannel}
      data-video-audio-track={clip.audioTrack}
      hidden
      preload="auto"
    />
  );
}

// Keep decoding the original source while its visible picture is frozen.
// In Firefox a video-only WebM fails to load in <audio>, even though a
// silent original is valid. The native video decoder handles both cases.
function StudioEmbeddedSound({ clip }: { clip: StudioMediaPlayback }) {
  const ref = useLocalPlayback<HTMLVideoElement>(clip);
  return (
    <video ref={ref} data-video-audio-track={clip.audioTrack} hidden playsInline preload="auto" />
  );
}

// The first native load can outlast an entire button sound. Keep one
// paused decoder ready per short original during scripted playback.
function ShortSound({
  asset,
  clips,
}: {
  asset: StudioMediaAssetV1;
  clips: readonly StudioMediaPlayback[];
}) {
  const idle = useMemo<LocalClip>(
    () => ({
      id: 'preload:' + asset.id,
      preloading: true,
      name: '',
      asset,
      timeSeconds: 0,
      playing: false,
      playbackRate: 1,
      volume: 0,
      seekKey: 'preload',
    }),
    [asset],
  );
  // Once a channel claims the ready decoder, another simultaneous play
  // of the same original must not take it away, even if it sorts first.
  const [owner, setOwner] = useState<number>();
  const channel = clips.length ? (owner ?? clips[0].soundChannel) : undefined;
  if (owner !== channel) setOwner(channel);
  const first = clips.find((c) => c.soundChannel === channel);
  // A run owns a snapshot of the workspace. Do not reload the same bytes
  // just because its media descriptor was cloned.
  const primary = first && first.asset !== asset ? { ...first, asset } : first;
  return (
    <>
      <StudioAudioElement clip={primary ?? idle} />
      {clips.map((c) => c !== first && <StudioAudioElement key={c.soundChannel} clip={c} />)}
    </>
  );
}

export function StudioScoreAudio({
  clips,
  soundAssets,
}: {
  clips: readonly StudioMediaPlayback[];
  soundAssets?: readonly StudioMediaAssetV1[];
}) {
  // At most eight 256 KiB originals, matching the eight script channels.
  const ready = useMemo(
    () =>
      new Map(
        soundAssets
          ?.filter(
            (a) => a.mime === 'audio/wav' && a.durationMs <= 250 && a.byteLength <= 256 * 1024,
          )
          .slice(0, 8)
          .map((a) => [a.id, a]),
      ),
    [soundAssets],
  );
  const preparedId = (c: StudioMediaPlayback) =>
    c.soundChannel && ready.get(c.asset.id)?.sha256 === c.asset.sha256 ? c.asset.id : undefined;
  return (
    <>
      {clips.map((clip) =>
        preparedId(clip) ? null : (
          <StudioAudioElement
            clip={clip}
            key={clip.soundChannel ? 'channel:' + clip.soundChannel : 'score:' + clip.id}
          />
        ),
      )}
      {Array.from(ready, ([id, asset]) => (
        <ShortSound key={id} asset={asset} clips={clips.filter((c) => preparedId(c) === id)} />
      ))}
    </>
  );
}

export function StudioVideoCaption({
  text,
  track,
  className,
}: {
  text: string;
  track: number;
  className?: string;
}) {
  const { viewBox, panel, size, lines } = useMemo(() => videoCaptionLayout(text), [text]);
  return (
    <svg
      role="img"
      aria-label={text}
      className={'studio-video-caption' + (className ? ' ' + className : '')}
      data-video-caption={track}
      viewBox={viewBox}
      preserveAspectRatio="xMidYMax meet"
      fontFamily={SVG_FONT}
      fontWeight={600}
      fontSize={size}
      textAnchor="middle"
      fill="white"
    >
      <rect {...panel} fill="black" fillOpacity={0.82} />
      {lines.map(({ value, y }) => (
        <text key={y} x={480} y={y} dominantBaseline="central" xmlSpace="preserve">
          {value}
        </text>
      ))}
    </svg>
  );
}

export function StudioStageVideo({ clip }: { clip: StudioMediaPlayback }) {
  const ref = useLocalPlayback<HTMLVideoElement>(clip);
  return (
    <div className="studio-video-playback">
      <video
        ref={ref}
        aria-label={clip.name}
        data-audio-track={clip.audioTrack ?? 2}
        data-text-track={clip.textTrack ?? 0}
        data-frozen-time-ms={clip.frozenTimeMs}
        playsInline
        preload="auto"
        style={{ width: '100%', height: '100%', objectFit: 'fill', display: 'block' }}
      />
      {clip.detachedAudio &&
        (clip.detachedAudio.asset.kind === 'video' ? (
          <StudioEmbeddedSound clip={clip.detachedAudio} />
        ) : (
          <StudioAudioElement clip={clip.detachedAudio} />
        ))}
      {clip.caption && clip.textTrack !== undefined && (
        <StudioVideoCaption text={clip.caption} track={clip.textTrack} />
      )}
    </div>
  );
}
