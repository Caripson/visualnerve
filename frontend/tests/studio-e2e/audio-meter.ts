import { expect, type Page } from '@playwright/test';

// Measure the audio element used by Stage. The offline Player intentionally
// prevents the test from fetching a second copy of the media blob.
export async function observeAudio(page: Page, selector: string) {
  const sound = page.locator(selector);
  const meter = await page.evaluateHandle((selector) => {
    const context = new AudioContext();
    // Score creates a new element for each clip. Keep both ends of each
    // connection alive through playback, including briefly overlapping loads.
    const connections = new Map<
      HTMLAudioElement,
      {
        source: MediaElementAudioSourceNode;
        analyser: AnalyserNode;
        event: string;
        seeks: number;
      }
    >();
    const samples = new Float32Array(2048);
    const resume = () => void context.resume();
    function listen(event: Event) {
      const element = event.target;
      if (!(element instanceof HTMLAudioElement) || !element.matches(selector)) return;
      if (!connections.has(element)) {
        const analyser = context.createAnalyser();
        analyser.fftSize = 2 * samples.length;
        analyser.smoothingTimeConstant = 0;
        const source = context.createMediaElementSource(element);
        source.connect(analyser);
        analyser.connect(context.destination);
        const entry = { source, analyser, event: event.type, seeks: 0 };
        element.addEventListener('seeking', () => entry.seeks++);
        connections.set(element, entry);
      }
      if (context.state !== 'running') resume();
    }
    // Unlock Web Audio in the Play click and attach before the first note
    // starts. A queue can replace the source on the same element.
    document.addEventListener('click', resume, { capture: true, once: true });
    document.addEventListener('loadstart', listen, true);
    document.addEventListener('playing', listen, true);
    return {
      sample() {
        const audio = document.querySelector<HTMLAudioElement>(selector);
        const connection = audio && connections.get(audio);
        samples.fill(-Infinity);
        connection?.analyser.getFloatFrequencyData(samples);
        let peak = 0;
        for (let i = 1; i < samples.length; i++) if (samples[i] > samples[peak]) peak = i;
        return {
          hz: (peak * context.sampleRate) / (2 * samples.length),
          peakDb: Number.isFinite(samples[peak]) ? samples[peak] : 'silent',
          context: context.state,
          contextTime: context.currentTime,
          attached: connection?.event ?? false,
          connections: connections.size,
          seeks: connection?.seeks,
          seeking: audio?.seeking,
          readyState: audio?.readyState,
          time: audio?.currentTime,
          paused: audio?.paused,
          muted: audio?.muted,
          volume: audio?.volume,
          error: audio?.error?.message,
        };
      },
      close() {
        document.removeEventListener('click', resume, true);
        document.removeEventListener('loadstart', listen, true);
        document.removeEventListener('playing', listen, true);
        for (const { source, analyser } of connections.values()) {
          source.disconnect();
          analyser.disconnect();
        }
        connections.clear();
        return context.close();
      },
    };
  }, selector);
  const sample = () => meter.evaluate((m) => m.sample());
  return {
    sound,
    async expectTone(file: string, hz: number) {
      const message = 'Expected ' + file + ' at ' + hz + ' Hz';
      let last: Awaited<ReturnType<typeof sample>> | undefined;
      try {
        await expect(sound, message).toHaveJSProperty('paused', false);
        await expect(sound, message).toHaveJSProperty('muted', false);
        await expect
          .poll(async () => (last = await sample()).time ?? 0, { message, intervals: [50] })
          .toBeGreaterThan(0.2);
        await expect
          .poll(async () => Math.abs((last = await sample()).hz - hz), {
            message,
            intervals: [50],
            timeout: 1200,
          })
          .toBeLessThan(12);
      } catch (error) {
        throw new Error(
          message + '\nLast playback sample ' + JSON.stringify(last ?? (await sample())),
          { cause: error },
        );
      }
    },
    close: () => meter.evaluate((m) => m.close()),
  };
}
