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
import { studioMediaBlob, type StudioMediaAssetV1 } from './media-definition';
import type { StudioMediaPlayback } from './media-projection';
import { StudioSoundMixer, type MediaIssue } from './sound-mixer';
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
  let clip: StudioMediaPlayback | undefined;
  let seekKey: string | undefined;
  let rejectedRate: number | undefined;
  let pending = false;
  let blocked = false;
  let failed = false;
  let closed = false;
  let generation = 0;
  const retry = () => sync(true);

  function reportFailure() {
    if (closed || failed || !clip) return;
    failed = true;
    onIssue({ name: clip.name });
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

  function sync(force = false) {
    if (closed || !clip || failed) return;
    const duration = Number.isFinite(element.duration) ? element.duration : Infinity;
    const time = Math.min(clip.timeSeconds, duration);
    const shouldPlay = applyRate(clip.playbackRate) && clip.playing && time < duration;
    if (!shouldPlay && (pending || blocked || !element.paused)) {
      generation++;
      pending = false;
      blocked = false;
      onIssue();
      element.pause();
    }

    try {
      if (element.readyState >= 1) {
        const key = `${clip.id}:${clip.seekKey}:${clip.playbackRate}`;
        const tolerance = shouldPlay ? 0.125 : 0.002;
        if (key !== seekKey || force || Math.abs(element.currentTime - time) > tolerance)
          element.currentTime = time;
        seekKey = key;
      }
    } catch {
      element.pause();
      reportFailure();
      return;
    }

    if (!shouldPlay || pending || !element.paused || (blocked && !force)) return;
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
    update(next: StudioMediaPlayback, gain: number) {
      const mixOnly = clip === next;
      const resumed = !clip?.playing && next.playing;
      clip = next;
      // Mix at the output so changing the monitor level never seeks or restarts a clip.
      try {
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
  return <audio ref={ref} data-sound-channel={clip.soundChannel} hidden preload="auto" />;
}

export function StudioScoreAudio({ clips }: { clips: readonly StudioMediaPlayback[] }) {
  return clips.map((clip) => (
    <StudioAudioElement
      clip={clip}
      key={clip.soundChannel ? 'channel:' + clip.soundChannel : 'score:' + clip.id}
    />
  ));
}

export function StudioStageVideo({ clip }: { clip: StudioMediaPlayback }) {
  const ref = useLocalPlayback<HTMLVideoElement>(clip);
  return (
    <video
      ref={ref}
      aria-label={clip.name}
      playsInline
      preload="auto"
      style={{ width: '100%', height: '100%', objectFit: 'fill', display: 'block' }}
    />
  );
}
