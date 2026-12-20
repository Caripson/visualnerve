import { describe, expect, it } from 'vitest';
import type { StudioBehaviorFault } from '../src/studio/behavior-runtime';
import {
  StudioScoreRuntime,
  studioScoreFrameTicks,
  studioScoreLimits,
  studioScoreTicksPerSecond,
  type StudioScoreIntent,
  type StudioScoreProgram,
  type StudioScoreTraceRow,
} from '../src/studio/score-runtime';
import { suggestedStudioScoreDurationSeconds, studioTempoRates } from '../src/studio/score-tempo';

const normal = (frame: number) => ({ sceneId: 'normal', frame });
const rush = (frame: number) => ({ sceneId: 'rush', frame });

function program(cues: StudioScoreProgram['cues'] = []): StudioScoreProgram {
  return {
    scenes: [
      { id: 'normal', name: 'Normaldag', frameCount: 6 },
      { id: 'rush', name: 'Rusning', frameCount: 4 },
    ],
    markers: [
      { ...normal(0), id: 'start', name: 'Normaldag' },
      { ...normal(1), id: 'queue', name: 'Kö' },
      { ...normal(4), id: 'counter', name: 'Kassa' },
      { ...rush(2), id: 'peak', name: 'Rusning' },
    ],
    channels: [
      { id: 'bg', sceneId: 'normal', name: 'Background' },
      { id: 'front', sceneId: 'normal', name: 'Front' },
      { id: 'rush', sceneId: 'rush', name: 'Rush hour' },
    ],
    spans: [
      { id: 'skipped', channelId: 'front', spriteId: 'customer', firstFrame: 2, endFrame: 3 },
      { id: 'always', channelId: 'bg', spriteId: 'ground', firstFrame: 0, endFrame: 6 },
      { id: 'counter', channelId: 'front', spriteId: 'cashier', firstFrame: 4, endFrame: 6 },
      { id: 'occupied', channelId: 'rush', spriteId: 'line', firstFrame: 1, endFrame: 3 },
    ],
    cues,
  };
}

function arrivals(rows: StudioScoreTraceRow[]) {
  return rows.filter((row) => row.kind === 'arrival');
}

describe('Studio Score runtime', () => {
  it('limits nested sequences independently of the jump budget and clears them on Reset', () => {
    const score = new StudioScoreRuntime(program(), {
      onArrival: ({ position }) => ({
        signals: [{ kind: 'play', markerId: 'start', resumeAt: { ...position, frame: 1 } }],
      }),
    });
    const { snapshot } = score.step(0);
    expect(snapshot).toMatchObject({
      sequenceDepth: studioScoreLimits.sequenceDepth,
      fault: { code: 'sequence-limit', markerId: 'start' },
    });
    expect(score.replayReturns()).toHaveLength(studioScoreLimits.sequenceDepth);
    expect(score.reset()).not.toHaveProperty('sequenceDepth');
    expect(score.replayReturns()).toEqual([]);
  });

  it('leaves the outer return intact when a frame script calls from its last frame', () => {
    const score = new StudioScoreRuntime(program(), {
      onArrival: ({ position }) => ({
        signals:
          position.sceneId === 'normal' && position.frame === 5
            ? [{ kind: 'play', markerId: 'peak', resumeAt: normal(6) }]
            : [],
      }),
    });
    score.step(0);
    score.step(1, [], [{ kind: 'play', markerId: 'counter', resumeAt: normal(0) }]);
    const nested = score.step(2, [{ kind: 'next' }]);
    expect(nested.snapshot).toMatchObject({ sequenceDepth: 1, position: rush(2) });
    expect(score.replayReturns()).toEqual([normal(0)]);
    expect(score.step(3, [], [{ kind: 'return' }]).snapshot.position).toEqual(normal(0));
  });

  it('charges frame calls and returns to the same per-tick budget without recursive dispatch', () => {
    const score = new StudioScoreRuntime(program(), {
      onArrival: ({ position }) => ({
        signals:
          position.sceneId === 'normal'
            ? [{ kind: 'play', markerId: 'peak', resumeAt: normal(0) }]
            : [{ kind: 'return' }],
      }),
    });
    const { snapshot } = score.step(0);
    expect(snapshot.fault?.code).toBe('cue-hop-limit');
    expect(snapshot.arrivalOrdinal).toBe(1 + studioScoreLimits.cueHopsPerTick);
    expect(snapshot).not.toHaveProperty('sequenceDepth');
  });

  it('keeps the active return valid when a call has no matching marker', () => {
    const score = new StudioScoreRuntime(program());
    score.step(0);
    score.step(1, [], [{ kind: 'play', markerId: 'peak', resumeAt: normal(0) }]);
    const { snapshot } = score.step(
      2,
      [],
      [{ kind: 'play', markerId: 'unknown', resumeAt: rush(2) }],
    );
    expect(snapshot.fault?.code).toBe('invalid-marker');
    expect(score.replayReturns()).toEqual([normal(0)]);
  });

  it.each(studioTempoRates)('uses an integral automatic delay at %sx', (rate) => {
    const tempoPoints = [{ id: 'start-tempo', ...normal(0), rate }];
    const runtime = new StudioScoreRuntime({ ...program(), tempoPoints });
    const delay = 100 / rate;

    expect(Number.isInteger(delay)).toBe(true);
    expect(runtime.step(0).snapshot.nextBoundaryTick).toBe(delay);
    expect(runtime.step(delay - 1).snapshot.position).toEqual(normal(0));
    expect(runtime.step(delay).events).toMatchObject([
      { kind: 'arrival', via: 'automatic', tick: delay, position: normal(1) },
    ]);
  });

  it('uses the captured current-frame tempo after a hold, wait and cross-scene jump', () => {
    const score = program([
      { id: 'await-confirmation', ...normal(2), action: { kind: 'wait', signal: 'confirmed' } },
    ]);
    score.tempoPoints = [
      { id: 'slow', ...normal(2), rate: 0.5 },
      { id: 'slower', ...rush(1), rate: 0.25 },
      { id: 'faster', ...normal(1), rate: 2 },
    ];
    const runtime = new StudioScoreRuntime(score);
    score.tempoPoints[2].rate = 4;

    const play = () => {
      expect(runtime.step(0).snapshot.nextBoundaryTick).toBe(100);
      expect(runtime.step(100).snapshot.nextBoundaryTick).toBe(150);
      const held = runtime.step(150, [{ kind: 'hold' }]).snapshot;
      expect(held).toMatchObject({ held: true, position: normal(1) });
      expect(held.nextBoundaryTick).toBeUndefined();
      expect(runtime.step(180, [{ kind: 'resume' }]).snapshot.nextBoundaryTick).toBe(230);
      const waiting = runtime.step(230).snapshot;
      expect(waiting.position).toEqual(normal(2));
      expect(waiting.nextBoundaryTick).toBeUndefined();
      expect(
        runtime.step(250, [{ kind: 'signal', signal: 'confirmed' }]).snapshot.nextBoundaryTick,
      ).toBe(450);
      expect(runtime.step(260, [{ kind: 'goto', markerId: 'peak' }]).snapshot).toMatchObject({
        position: rush(2),
        nextBoundaryTick: 660,
      });
      expect(runtime.step(660).snapshot.position).toEqual(rush(3));
      expect(runtime.nextBoundaryTick()).toBeUndefined();
      return runtime.trace();
    };

    const first = play();
    expect(arrivals(first).map(({ tick }) => tick)).toEqual([0, 100, 230, 260, 660]);
    runtime.reset();
    expect(play()).toEqual(first);
  });

  it('only carries contact attribution to one automatic arrival and its immediate work', () => {
    const observed: number[] = [];
    const runtime = new StudioScoreRuntime(
      program([
        { id: 'await-contact', ...normal(0), action: { kind: 'wait', signal: 'contact' } },
        { id: 'await-again', ...normal(1), action: { kind: 'wait', signal: 'continue' } },
      ]),
      {
        onArrival: ({ position }, _depth, contactCause) => {
          if (contactCause) observed.push(position.frame);
          return { signals: position.frame === 1 ? ['continue'] : [] };
        },
      },
    );
    runtime.step(0);
    expect(
      runtime.step(
        50,
        [],
        [
          {
            signal: 'contact',
            cause: {
              depth: 1,
              contact: {
                kind: 'end',
                tick: 50,
                id: 'ball-floor',
                bodyAId: 'ball',
                colliderAId: 'circle',
                bodyBId: 'floor',
                colliderBId: 'rectangle',
              },
            },
          },
        ],
      ).snapshot.nextBoundaryTick,
    ).toBe(150);
    expect(runtime.step(150).snapshot.nextBoundaryTick).toBe(250);
    expect(runtime.step(250).snapshot.position).toEqual(normal(2));
    expect(observed).toEqual([1]);
  });

  it('suggests enough model-free time for the authored tempo and the last frames', () => {
    const scenes = [
      { id: 'normal', frameCount: 60 },
      { id: 'rush', frameCount: 60 },
    ];
    expect(suggestedStudioScoreDurationSeconds(scenes)).toBe(4);
    expect(suggestedStudioScoreDurationSeconds([])).toBe(1);
    expect(
      suggestedStudioScoreDurationSeconds(scenes, [
        { id: 'faster', ...normal(30), rate: 1.25 },
        { id: 'slower', ...normal(0), rate: 0.25 },
        { id: 'closing', ...rush(59), rate: 0.5 },
      ]),
    ).toBe((30 * 400 + 30 * 80 + 59 * 100 + 200) / 3000);
  });

  it('uses the 30 Hz worker clock, skips intervening cues on a jump and orders visual span changes', () => {
    const runtime = new StudioScoreRuntime(
      program([
        { ...normal(2), id: 'skipped-cue', action: { kind: 'goto', markerId: 'peak' } },
        { ...normal(4), id: 'destination-cue', action: { kind: 'wait', signal: 'open' } },
      ]),
    );

    expect(studioScoreTicksPerSecond / studioScoreFrameTicks).toBe(30);
    expect(runtime.nextBoundaryTick()).toBe(0);
    expect(runtime.step(0).events).toMatchObject([
      { kind: 'arrival', tick: 0, via: 'start', position: normal(0), enteredSpanIds: ['always'] },
    ]);
    expect(runtime.nextBoundaryTick()).toBe(100);
    expect(runtime.step(99).events).toEqual([]);

    expect(runtime.step(100, [{ kind: 'goto', markerId: 'counter' }]).events).toMatchObject([
      {
        kind: 'arrival',
        tick: 100,
        via: 'goto',
        markerId: 'counter',
        position: normal(4),
        enteredSpanIds: ['counter'],
        exitedSpanIds: [],
      },
      { kind: 'cue', cueId: 'destination-cue' },
    ]);
    expect(runtime.snapshot().activeSpriteIds).toEqual(['ground', 'cashier']);
    expect(runtime.nextBoundaryTick()).toBeUndefined();
    expect(runtime.trace().some((row) => row.position.frame === 2)).toBe(false);

    expect(runtime.step(160, [{ kind: 'signal', signal: 'open' }]).snapshot.nextBoundaryTick).toBe(
      260,
    );
    expect(runtime.step(260).snapshot).toMatchObject({ tick: 260, position: normal(5) });
    expect(runtime.nextBoundaryTick()).toBeUndefined();
    expect(runtime.step(300, [{ kind: 'next' }]).events).toEqual([]);
  });

  it('handles manual Next and matching cross-scene signals during independent Hold', () => {
    const runtime = new StudioScoreRuntime(
      program([
        {
          ...normal(1),
          id: 'wait-rush',
          action: { kind: 'wait', signal: 'rush', markerId: 'peak' },
        },
      ]),
    );
    runtime.step(0);
    expect(runtime.step(100, [{ kind: 'hold' }]).snapshot).toMatchObject({
      held: true,
      position: normal(0),
    });
    expect(runtime.nextBoundaryTick()).toBeUndefined();
    expect(runtime.step(150).snapshot.position).toEqual(normal(0));
    expect(runtime.step(201, [{ kind: 'next' }]).events).toMatchObject([
      { kind: 'arrival', via: 'next', position: normal(1), arrivalOrdinal: 2 },
      { kind: 'cue', cueId: 'wait-rush' },
    ]);
    expect(runtime.step(240, [{ kind: 'signal', signal: 'other' }]).events).toMatchObject([
      { kind: 'signal', outcome: 'ignored' },
    ]);
    const triggered = runtime.step(250, [{ kind: 'signal', signal: 'rush', arrivalOrdinal: 2 }]);
    expect(triggered.snapshot).toMatchObject({
      tick: 250,
      held: true,
      position: rush(2),
      waits: [],
    });
    expect(triggered.events).toMatchObject([
      { kind: 'signal', outcome: 'matched', cueId: 'wait-rush' },
      {
        kind: 'arrival',
        via: 'signal',
        position: rush(2),
        exitedSpanIds: ['always'],
        enteredSpanIds: ['occupied'],
      },
    ]);
    expect(runtime.nextBoundaryTick()).toBeUndefined();

    expect(runtime.step(410, [{ kind: 'resume' }]).snapshot.nextBoundaryTick).toBe(510);
    expect(runtime.step(509).events).toEqual([]);
    expect(runtime.step(510).events).toMatchObject([
      {
        kind: 'arrival',
        tick: 510,
        via: 'automatic',
        position: rush(3),
        exitedSpanIds: ['occupied'],
      },
    ]);
  });

  it('scopes waits to distinct visits, including a deliberate reentry of the same frame', () => {
    const runtime = new StudioScoreRuntime(
      program([{ ...normal(1), id: 'wait', action: { kind: 'wait', signal: 'continue' } }]),
      { start: { markerId: 'queue' } },
    );
    const original = runtime.step(0).snapshot.waits[0];
    expect(original).toEqual({ cueId: 'wait', signal: 'continue', arrivalOrdinal: 1 });
    const reentry = runtime.step(10, [
      { kind: 'goto', markerId: 'queue' },
      { kind: 'signal', signal: 'continue', arrivalOrdinal: original.arrivalOrdinal },
    ]);
    expect(reentry.events).toMatchObject([
      { kind: 'arrival', via: 'goto', position: normal(1), arrivalOrdinal: 2 },
      { kind: 'cue', cueId: 'wait', arrivalOrdinal: 2 },
      { kind: 'signal', outcome: 'ignored', arrivalOrdinal: 2 },
    ]);
    expect(reentry.snapshot.waits).toEqual([{ ...original, arrivalOrdinal: 2 }]);

    expect(
      runtime.step(12, [{ kind: 'signal', signal: 'continue', arrivalOrdinal: 2 }]).events,
    ).toMatchObject([{ kind: 'signal', outcome: 'matched', cueId: 'wait', arrivalOrdinal: 2 }]);
    expect(runtime.nextBoundaryTick()).toBe(112);
    expect(arrivals(runtime.trace()).map((row) => row.arrivalOrdinal)).toEqual([1, 2]);
  });

  it('preserves ordered cue activation and appends loop hops without rewinding the model tick', () => {
    const runtime = new StudioScoreRuntime(
      program([
        { ...normal(1), id: 'z-first', action: { kind: 'goto', markerId: 'peak' } },
        { ...normal(1), id: 'a-second', action: { kind: 'goto', markerId: 'counter' } },
        { ...rush(2), id: 'back', action: { kind: 'loop', markerId: 'start' } },
      ]),
    );
    runtime.step(0);
    const result = runtime.step(100);
    expect(result.events).toMatchObject([
      { kind: 'arrival', via: 'automatic', position: normal(1), arrivalOrdinal: 2 },
      { kind: 'cue', cueId: 'z-first' },
      { kind: 'cue', cueId: 'a-second' },
      { kind: 'arrival', via: 'goto', cueId: 'z-first', position: rush(2), arrivalOrdinal: 3 },
      { kind: 'cue', cueId: 'back' },
      { kind: 'arrival', via: 'goto', cueId: 'a-second', position: normal(4), arrivalOrdinal: 4 },
      { kind: 'arrival', via: 'loop', cueId: 'back', position: normal(0), arrivalOrdinal: 5 },
    ]);
    expect(result.events.map((row) => row.tick)).toEqual(Array(7).fill(100));
    expect(runtime.trace().map((row) => row.sequence)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(result.snapshot.nextBoundaryTick).toBe(200);
  });

  it('projects a paused preview without dispatch and replays the same trace after reset', () => {
    const saved = program([
      { ...rush(2), id: 'loop', action: { kind: 'loop', markerId: 'counter' } },
    ]);
    const runtime = new StudioScoreRuntime(saved, { start: { markerId: 'peak' }, held: true });
    saved.scenes[1].frameCount = 1;
    if (saved.cues?.[0].action.kind === 'loop') saved.cues[0].action.markerId = 'start';

    const before = runtime.snapshot();
    expect(before).toMatchObject({ position: rush(2), started: false, tick: 0, held: true });
    expect(runtime.seekPreview(normal(2))).toEqual({
      position: normal(2),
      activeSpanIds: ['always', 'skipped'],
      activeSpriteIds: ['ground', 'customer'],
    });
    expect(runtime.trace()).toEqual([]);
    expect(runtime.snapshot()).toEqual(before);

    const input: StudioScoreIntent[] = [{ kind: 'resume' }, { kind: 'goto', markerId: 'queue' }];
    const first = runtime.step(0);
    expect(first.snapshot).toMatchObject({ position: normal(4), held: true });
    const second = runtime.step(40, input);
    const replayTrace = runtime.trace();
    runtime.seekPreview(rush(2)).activeSpanIds.length = 0;
    runtime.trace()[0].position.frame = 99;
    expect(runtime.trace()).toEqual(replayTrace);

    expect(runtime.reset()).toEqual(before);
    expect(runtime.trace()).toEqual([]);
    expect(runtime.step(0)).toEqual(first);
    expect(runtime.step(40, input)).toEqual(second);
    expect(runtime.trace()).toEqual(replayTrace);
  });

  it('rejects invalid authored markers and refuses to skip automatic deadlines', () => {
    expect(() => new StudioScoreRuntime(program(), { start: { markerId: 'missing' } })).toThrow(
      'Unknown Score start marker "missing".',
    );
    expect(
      () =>
        new StudioScoreRuntime(
          program([{ ...normal(1), id: 'bad', action: { kind: 'loop', markerId: 'missing' } }]),
        ),
    ).toThrow('Score cue "bad" points to unknown marker "missing".');
    const runtime = new StudioScoreRuntime(program());
    expect(() => runtime.step(100)).toThrow('Score boundary 0 is still due.');
    expect(runtime.step(0)).not.toHaveProperty('processedIntents');
    expect(() => runtime.step(101)).toThrow('Score boundary 100 is still due.');
    expect(() => runtime.step(0)).toThrow('integer boundary tick');
    expect(() => runtime.step(0.5)).toThrow('integer boundary tick');
    expect(() => runtime.seekPreview(normal(7))).toThrow('outside Score scene');
    expect(runtime.snapshot().tick).toBe(0);
    const failed = runtime.step(20, [
      { kind: 'hold' },
      { kind: 'goto', markerId: 'unknown' },
      { kind: 'resume' },
    ]);
    expect(failed.snapshot.position).toEqual(normal(0));
    expect(failed.snapshot.held).toBe(true);
    expect(failed.snapshot.fault).toMatchObject({ code: 'invalid-marker', markerId: 'unknown' });
    expect(failed.events).toMatchObject([
      { kind: 'control', control: 'hold' },
      { kind: 'error', tick: 20 },
    ]);
    expect(failed.processedIntents).toBe(2);
    expect(runtime.step(1000, [{ kind: 'resume' }])).toEqual({
      snapshot: failed.snapshot,
      events: [],
      processedIntents: 0,
    });
  });

  it('bounds same-timestamp cue loops and retains a readable fault through the pause', () => {
    const runtime = new StudioScoreRuntime(
      program([{ ...normal(0), id: 'cycle', action: { kind: 'loop', markerId: 'start' } }]),
    );
    const intents = [{ kind: 'hold' }] as const;
    const result = runtime.step(0, intents);
    expect(arrivals(result.events)).toHaveLength(studioScoreLimits.cueHopsPerTick + 1);
    expect(result.events.at(-1)).toMatchObject({ kind: 'error', tick: 0 });
    expect(result.snapshot.fault).toMatchObject({
      code: 'cue-hop-limit',
      markerId: 'start',
      cueId: 'cycle',
    });
    expect(result.processedIntents).toBe(1);
    expect(runtime.nextBoundaryTick()).toBeUndefined();
    expect(runtime.step(1).events).toEqual([]);
    runtime.reset();
    expect(runtime.step(0, intents)).toEqual(result);
  });

  it.each(['frameEntered', 'spriteActivated'] as const)(
    'retains the first typed %s fault and isolates it from observers',
    (kind) => {
      const position = { ...normal(0), tick: 0, arrivalOrdinal: 1 };
      const behavior: StudioBehaviorFault = {
        instanceId: 'binding',
        definitionId: 'definition',
        name: 'Example',
        line: 3,
        column: 7,
        event:
          kind === 'frameEntered'
            ? { ...position, kind }
            : { ...position, kind, spriteId: 'ground', spanId: 'always', bodyId: '', input: 'api' },
        message: 'Example (3:7): Invalid Behavior value.',
      };
      const runtime = new StudioScoreRuntime(program(), {
        onArrival: () =>
          kind === 'frameEntered' ? { signals: ['ignored'], fault: behavior } : { signals: [] },
        onSpriteActivation: () => ({
          activated: true,
          scoreIntents: [{ kind: 'goto', markerId: 'peak' }],
          fault: behavior,
        }),
      });
      const result = runtime.step(0, [
        { kind: 'sprite-activate', spriteId: 'ground', input: 'api' },
        { kind: 'goto', markerId: 'peak' },
      ]);
      const expected = {
        code: 'behavior-limit',
        message: behavior.message,
        behavior: structuredClone(behavior),
      };
      expect(result.snapshot.fault).toEqual(expected);
      expect(result.processedIntents).toBe(kind === 'frameEntered' ? 0 : 1);
      expect(result.events.map((row) => row.kind)).toEqual(
        kind === 'frameEntered' ? ['arrival', 'error'] : ['arrival', 'spriteActivation', 'error'],
      );
      expect(result.events.at(-1)).toMatchObject({ kind: 'error', fault: expected });
      expect(result.snapshot.position).toEqual(normal(0));
      expect(runtime.nextBoundaryTick()).toBeUndefined();

      behavior.event.frame = 99;
      result.snapshot.fault!.behavior!.event.frame = 98;
      expect(runtime.snapshot().fault).toEqual(expected);
      expect(runtime.trace().at(-1)).toMatchObject({ kind: 'error', fault: expected });
      expect(runtime.reset().fault).toBeUndefined();
    },
  );

  it('bounds retained observations without resetting the event sequence', () => {
    const runtime = new StudioScoreRuntime(program(), { held: true });
    const total = studioScoreLimits.traceRows + 5;
    runtime.step(0);
    for (let tick = 1; tick < total; tick++)
      runtime.step(tick, [{ kind: 'signal', signal: 'ignored' }]);
    const trace = runtime.trace();
    expect(trace).toHaveLength(studioScoreLimits.traceRows);
    expect(trace[0].sequence).toBe(6);
    expect(trace.at(-1)).toMatchObject({ sequence: total, tick: total - 1 });
  });
});
