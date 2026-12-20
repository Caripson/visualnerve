import type { StudioMediaPlayback } from './media-projection';

export type MediaIssue = { name: string; retry?: () => void; centered?: boolean };
type Report = (issue?: MediaIssue) => void;

function channelNodes(context: AudioContext, element: HTMLMediaElement) {
  // Create the source last. Once bound, the element cannot be routed back
  // through native audio or used to create another MediaElementSource.
  const gain = context.createGain();
  const panner = context.createStereoPanner();
  const source = context.createMediaElementSource(element);
  return { source, gain, panner };
}

export class StudioSoundMixer {
  private context?: AudioContext;
  private readonly channels = new WeakMap<HTMLMediaElement, ReturnType<typeof channelNodes>>();
  private connections = 0;

  hasSource(element: HTMLMediaElement) {
    return this.channels.has(element);
  }

  private closeIfIdle(context: AudioContext) {
    if (this.connections || this.context !== context) return;
    this.context = undefined;
    void context.close().catch(() => {});
  }

  // A Score clip or a plain recording needs no Web Audio context. Attach a channel
  // lazily when the first stereo position or continuous fade reaches the output.
  connect(element: HTMLMediaElement, report: Report) {
    const context = (this.context ??= new AudioContext());
    let nodes = this.channels.get(element);
    try {
      nodes ??= channelNodes(context, element);
    } catch (error) {
      this.closeIfIdle(context);
      throw error;
    }
    this.channels.set(element, nodes);
    const { source, gain, panner } = nodes;
    source.connect(gain);
    gain.connect(panner);
    panner.connect(context.destination);
    this.connections++;
    let lastVolume: number | undefined;
    let lastPan: number | undefined;
    let blocked = false;
    let clip: StudioMediaPlayback | undefined;

    function retry() {
      if (!clip?.playing || context.state === 'closed') return;
      // Browsers can keep resume() pending until a user gesture. Offer
      // the same retry button as native playback without waiting for it.
      void context.resume().then(checkPermission, () => {
        if (clip?.playing && context.state !== 'running') report({ name: clip.name, retry });
      });
    }

    function checkPermission() {
      const needsGesture = !!clip?.playing && context.state !== 'running';
      if (blocked === needsGesture) return;
      blocked = needsGesture;
      if (blocked && clip) {
        report({ name: clip.name, retry });
        retry();
      } else report();
    }
    context.addEventListener('statechange', checkPermission);

    return {
      update(next: StudioMediaPlayback, master: number) {
        clip = next;
        const now = context.currentTime;
        const pan = (next.pan ?? 0) / 100;
        if (pan !== lastPan) {
          panner.pan.setValueAtTime(pan, now);
          lastPan = pan;
        }
        // The worker is authoritative. Schedule the remaining slope in
        // audio time between snapshots. A pause, seek or monitor change
        // cancels the previous endpoint before applying the new sample.
        const level = next.volume * master;
        if (next.fade || level !== lastVolume) {
          gain.gain.cancelScheduledValues(now);
          gain.gain.setValueAtTime(level, now);
          if (next.fade && next.playing && next.fade.remainingSeconds > 0) {
            gain.gain.linearRampToValueAtTime(
              next.fade.to * master,
              now + next.fade.remainingSeconds,
            );
          }
          lastVolume = next.fade ? undefined : level;
        }
        checkPermission();
      },
      disconnect: () => {
        clip = undefined;
        context.removeEventListener('statechange', checkPermission);
        source.disconnect();
        gain.disconnect();
        panner.disconnect();
        report();
        this.connections--;
        // A queue transition or React Strict Mode can synchronously reattach
        // this very element. Keep its one source and context for that handoff.
        queueMicrotask(() => this.closeIfIdle(context));
      },
    };
  }
}
