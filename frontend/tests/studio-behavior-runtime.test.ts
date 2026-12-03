import { describe, expect, it } from 'vitest';
import { createBasicModel } from '../src/simulation/examples';
import type { StudioRunCapture } from '../src/simulation/protocol';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import {
  compileStudioBehaviorBindings,
  studioBehaviorBindingLimit,
  StudioBehaviorRuntime,
} from '../src/studio/behavior-runtime';
import { emptyStudioProject } from '../src/studio/document';

const spriteSource = {
  id: 'dim',
  name: 'Dim sprite',
  version: 4,
  source: `parameter amount as number
property visits as number = 0
on spriteEntered
  set visits to visits + 1
  set opacity of sprite to amount + visits
end
on spriteExited
  set opacity of sprite to 0
end`,
};
const frameSource = {
  id: 'announce',
  name: 'Announce frame',
  version: 4,
  source: `parameter name as text
on frameEntered
  signal score name
end`,
};

function fixture(): StudioRunCapture {
  const project = emptyStudioProject();
  project.scenes = [{ id: 'checkout', name: 'Checkout', frameCount: 6 }];
  project.markers = [
    { id: 'normal', name: 'Normalday', sceneId: 'checkout', frame: 0 },
    { id: 'rush', name: 'Rush', sceneId: 'checkout', frame: 3 },
  ];
  project.channels = ['status', 'background'].map((id) => ({
    id,
    sceneId: 'checkout',
    name: id,
  }));
  project.cast = [{ id: 'cast', name: 'Shared', content: { kind: 'text', text: 'Checkout' } }];
  project.sprites = ['a', 'b'].map((id) => ({
    id,
    name: id,
    castId: 'cast',
    opacity: 1,
    transform: { xPx: 0, yPx: 0, widthPx: 20, heightPx: 20, rotationRad: 0 },
  }));
  project.spans = [
    { id: 'a-span', spriteId: 'a', channelId: 'status', firstFrame: 0, endFrame: 3 },
    { id: 'b-span', spriteId: 'b', channelId: 'background', firstFrame: 0, endFrame: 6 },
  ];
  project.behaviorInstances = [19, 79].map((amount, index) => ({
    id: `binding-${index}`,
    spriteId: project.sprites[index].id,
    definitionId: spriteSource.id,
    enabled: true,
    parameters: { amount },
  }));
  project.frameBehaviors = [
    {
      id: 'announce-rush',
      sceneId: 'checkout',
      frame: 3,
      definitionId: frameSource.id,
      enabled: true,
      parameters: { name: 'rush-appeared' },
    },
  ];
  project.cues = [
    {
      id: 'busy',
      sceneId: 'checkout',
      frame: 0,
      action: { kind: 'wait', signal: 'rush', markerId: 'rush' },
    },
    {
      id: 'quiet',
      sceneId: 'checkout',
      frame: 3,
      action: { kind: 'wait', signal: 'normal', markerId: 'normal' },
    },
  ];
  const model = createBasicModel({ particles: 6, processingSeconds: 0.1 });
  const source = model.nodes[0];
  if (source.type !== 'source') throw new Error('Missing seed fixture source.');
  source.source.startSeconds = 0.05;
  return {
    project,
    model,
    options: { durationSeconds: 1, seed: 42, runId: 'same-seed' },
    queueSignals: { upper: 3, lower: 2, upSignal: 'rush', downSignal: 'normal' },
    behaviorSources: [spriteSource, frameSource],
  };
}

describe('Studio Behavior run admission', () => {
  it('uses the exact scope and reports the first saved binding error with source coordinates', () => {
    const { project } = fixture();
    const [sprite] = project.behaviorInstances!;
    const [frame] = project.frameBehaviors!;
    project.behaviorInstances = [
      { ...sprite, id: 'disabled', enabled: false, definitionId: frameSource.id },
      { ...sprite, definitionId: frameSource.id, spanId: 'a-span' },
    ];
    project.frameBehaviors = [{ ...frame, parameters: {} }];

    const check = () => compileStudioBehaviorBindings(project, [frameSource]);
    expect(check).toThrow(
      expect.objectContaining({
        status: 422,
        code: 'STUDIO_BEHAVIOR_INVALID_SOURCE',
        definitionId: frameSource.id,
        bindingId: sprite.id,
        target: { scope: 'sprite', spriteId: 'a', spanId: 'a-span' },
        issues: [
          expect.objectContaining({
            path: 'diagram.settings.studio.behaviorInstances.1.definitionId',
            line: 2,
            column: expect.any(Number),
          }),
        ],
      }),
    );
    expect(check).toThrow(/Announce frame.*binding-0.*sprite a, span a-span/);
    expect(() => new StudioBehaviorRuntime(project, [frameSource])).toThrow(
      /Announce frame.*binding-0.*sprite a, span a-span/,
    );

    project.behaviorInstances[1].enabled = false;
    expect(check).toThrow(
      expect.objectContaining({
        status: 422,
        code: 'STUDIO_BEHAVIOR_INVALID_PARAMETERS',
        bindingId: frame.id,
        target: { scope: 'frame', sceneId: 'checkout', frame: 3 },
        issues: [
          expect.objectContaining({
            path: 'diagram.settings.studio.frameBehaviors.0.parameters',
            line: 1,
            column: expect.any(Number),
          }),
        ],
      }),
    );
    expect(check).toThrow(/scene checkout, frame 3.*Set a value for parameter "name"/);
  });

  it('shares each scoped program, resolves its defaults and leaves uncaptured records inert', () => {
    const { project } = fixture();
    const [first, second] = project.behaviorInstances!;
    const withDefault = {
      ...spriteSource,
      source: spriteSource.source.replace('amount as number', 'amount as number = 30'),
    };
    const legacy = { ...withDefault, id: 'legacy', version: 1, source: 'legacy source' };
    const defaulted = { ...first, parameters: {} };
    project.behaviorInstances = [
      defaulted,
      second,
      { ...first, id: 'uncaptured', definitionId: 'missing' },
      { ...first, id: 'legacy', definitionId: legacy.id },
    ];

    const entries = compileStudioBehaviorBindings(project, [withDefault, frameSource, legacy]);
    expect(entries).toHaveLength(3);
    expect(entries[0]).toMatchObject({ scope: 'sprite', parameters: { amount: 30 } });
    expect(entries[0].binding).toBe(defaulted);
    expect(entries[0].program).toBe(entries[1].program);
    expect(entries[1].parameters).toEqual({ amount: 79 });
    expect(entries[2]).toMatchObject({ scope: 'frame', parameters: { name: 'rush-appeared' } });
    expect(defaulted.parameters).toEqual({});
    expect(compileStudioBehaviorBindings(project, [])).toEqual([]);
  });

  it('checks a shared definition separately when the next binding targets a frame', () => {
    const { project } = fixture();
    const [frame] = project.frameBehaviors!;
    project.frameBehaviors = [
      { ...frame, definitionId: spriteSource.id, parameters: { amount: 25 } },
    ];

    expect(() => compileStudioBehaviorBindings(project, [spriteSource])).toThrow(
      expect.objectContaining({
        code: 'STUDIO_BEHAVIOR_INVALID_SOURCE',
        bindingId: frame.id,
        issues: [
          expect.objectContaining({
            path: 'diagram.settings.studio.frameBehaviors.0.definitionId',
          }),
        ],
      }),
    );
  });

  it('caps combined executable sprite and frame bindings at the shared limit', () => {
    const { project } = fixture();
    const [sprite] = project.behaviorInstances!;
    const [frame] = project.frameBehaviors!;
    project.behaviorInstances = Array.from({ length: studioBehaviorBindingLimit - 1 }, (_, i) => ({
      ...sprite,
      id: `sprite-${i}`,
    }));
    project.frameBehaviors = [
      frame,
      { ...frame, id: 'disabled', enabled: false },
      { ...frame, id: 'uncaptured', definitionId: 'missing' },
    ];
    const sources = [spriteSource, frameSource];
    expect(compileStudioBehaviorBindings(project, sources)).toHaveLength(
      studioBehaviorBindingLimit,
    );

    project.frameBehaviors.push({ ...frame, id: 'over-limit' });
    const failure = expect.objectContaining({
      status: 422,
      code: 'STUDIO_BEHAVIOR_BINDING_LIMIT',
      bindingId: 'over-limit',
      issues: [
        expect.objectContaining({
          path: 'diagram.settings.studio.frameBehaviors.3',
          message: expect.stringContaining('500 enabled Behavior bindings'),
        }),
      ],
    });
    expect(() => compileStudioBehaviorBindings(project, sources)).toThrow(failure);
    expect(() => new StudioBehaviorRuntime(project, sources)).toThrow(failure);
  });
});

describe('Studio Behavior worker integration', () => {
  it('uses the existing native reserve handler and drains at the return threshold with the same model trace', () => {
    const capture = fixture();
    capture.model = createBasicModel({ particles: 24, processingSeconds: 0.1 });
    const work = capture.model.nodes.find((node) => node.type === 'work')!;
    capture.model.resources = [
      { id: 'staff', name: 'Checkout staff', capacity: 2, unit: 'person' },
    ];
    work.work.resourceRequirements = [{ resourceId: 'staff', units: 1 }];
    capture.options.durationSeconds = 3;
    capture.options.behaviors = {
      definitions: [
        {
          id: 'queue',
          name: 'Watch checkout queue',
          version: 1,
          source: `parameter checkout as node
on queueChanged
  if queue.previousLength <= 20 and queue.length > 20 then
    send "add staff" to node checkout
  end if
end`,
        },
        {
          id: 'reserve',
          name: 'Open reserve checkout',
          version: 1,
          source: `parameter staff as resource
on "add staff"
  open reserve slot using resource staff
end`,
        },
      ],
      bindings: [
        { id: 'queue', definitionId: 'queue', nodeId: work.id, parameters: { checkout: work.id } },
        { id: 'reserve', definitionId: 'reserve', nodeId: work.id, parameters: { staff: 'staff' } },
      ],
    };
    capture.queueSignals = {
      upper: 20,
      lower: 10,
      upSignal: 'rush',
      downSignal: 'normal',
      closeReserveNodeId: work.id,
    };
    const run = new StudioWorkerRun(capture);
    run.play();
    while (!run.advance(0)) {}
    expect(run.state().model.reserveSlots?.[work.id].status).toBe('open');
    expect(run.state().score.position.frame).toBe(3);
    while (!run.advance(9_000)) {}
    const final = run.state();
    expect(final.model.nodes[work.id].capacity).toBe(1);
    expect(final.model.metrics.completed).toBe(24);
    expect(final.score.position.frame).toBe(0);
    expect(final.model.behaviorTrace?.filter(({ kind }) => kind === 'reserve')).toMatchObject([
      { decision: 'opened-and-allocated' },
      { decision: 'closing-after-current' },
      { decision: 'closed' },
    ]);

    const plain = new StudioWorkerRun({
      ...capture,
      behaviorSources: undefined,
      project: { ...capture.project, behaviorInstances: [], frameBehaviors: [] },
    });
    plain.play();
    while (!plain.advance(9_000)) {}
    expect(plain.state().model).toEqual(final.model);
  });

  it('keeps sprite state local through exit and reentry and records frame code separately', () => {
    const capture = fixture();
    const run = new StudioWorkerRun(capture);
    run.play();
    run.advance(0);
    const initial = run.state().behaviors!;
    expect(initial.spriteOpacity).toMatchObject([
      { instanceId: 'binding-0', spriteId: 'a', percent: 20 },
      { instanceId: 'binding-1', spriteId: 'b', percent: 80 },
    ]);
    run.advance(150);
    const rush = run.state();
    expect(rush.score.position.frame).toBe(3);
    expect(rush.behaviors?.spriteOpacity).toMatchObject([{ spriteId: 'b', percent: 80 }]);
    expect(rush.behaviors?.trace.slice(-4)).toMatchObject([
      { event: { kind: 'spriteExited', spriteId: 'a', frame: 3, tick: 150 }, outcome: 'handled' },
      { event: { kind: 'spriteExited' }, outcome: 'conflict', line: 8, column: 3 },
      { event: { kind: 'frameEntered' }, instanceId: 'announce-rush', outcome: 'handled' },
      {
        event: { kind: 'frameEntered' },
        detail: 'Score signal: rush-appeared',
        line: 3,
        column: 3,
      },
    ]);
    run.seekPreview({ sceneId: 'checkout', frame: 1 });
    expect(run.state().behaviors).toEqual(rush.behaviors);
    run.leavePreview();
    run.play();
    while (!run.advance(3_000)) {}
    const returned = run.state();
    expect(returned.score.position.frame).toBe(0);
    expect(returned.behaviors?.spriteOpacity).toMatchObject([
      { spriteId: 'b', percent: 80 },
      { spriteId: 'a', percent: 21 },
    ]);
    expect(
      returned.trace.filter((item) => item.kind === 'signal' && item.outcome === 'matched'),
    ).toMatchObject([{ signal: 'rush' }, { signal: 'normal' }]);

    run.reset();
    expect(run.state().behaviors).toEqual({
      spriteOpacity: [],
      spriteColor: [],
      instanceProperties: [
        { instanceId: 'binding-0', spriteId: 'a', values: { visits: 0 } },
        { instanceId: 'binding-1', spriteId: 'b', values: { visits: 0 } },
      ],
      trace: [],
    });
    run.play();
    for (let tick = 30; tick <= 3_000; tick += 30) while (!run.advance(tick)) {}
    expect(run.state()).toEqual(returned);

    const withoutVisualEffects = new StudioWorkerRun({
      ...capture,
      project: { ...capture.project, behaviorInstances: [] },
    });
    withoutVisualEffects.play();
    while (!withoutVisualEffects.advance(3_000)) {}
    expect(withoutVisualEffects.state().model).toEqual(returned.model);
  });

  it('respects opacity ownership and retains the authored model and tracks', () => {
    const capture = fixture();
    capture.project.behaviorInstances!.push({
      id: 'competing',
      spriteId: 'b',
      definitionId: spriteSource.id,
      enabled: true,
      parameters: { amount: 13 },
    });
    capture.project.tracks = [
      { id: 'opacity', property: 'opacity', spanId: 'a-span', keyframes: [] },
    ];
    const run = new StudioWorkerRun(capture);
    run.play();
    run.advance(0);
    expect(run.state().behaviors).toMatchObject({
      spriteOpacity: [{ spriteId: 'b', instanceId: 'binding-1', percent: 80 }],
      trace: expect.arrayContaining([
        {
          definitionId: 'dim',
          name: 'Dim sprite',
          event: {
            sceneId: 'checkout',
            frame: 0,
            tick: 0,
            arrivalOrdinal: 1,
            kind: 'spriteEntered',
            spriteId: 'a',
            spanId: 'a-span',
            bodyId: '',
          },
          instanceId: 'binding-0',
          outcome: 'conflict',
          detail: 'A Score keyframe track controls opacity in this span.',
          line: 5,
          column: 3,
        },
        expect.objectContaining({
          instanceId: 'competing',
          outcome: 'conflict',
          detail: 'Another Behavior instance controls opacity in this span.',
        }),
      ]),
    });
    expect(capture.project.sprites.map(({ opacity }) => opacity)).toEqual([1, 1]);
  });

  it('bounds a feedback loop through live waits at one tick and permits reset and preview', () => {
    const capture = fixture();
    capture.project.cues = [
      {
        id: 'again',
        sceneId: 'checkout',
        frame: 0,
        action: { kind: 'wait', signal: 'again', markerId: 'normal' },
      },
    ];
    capture.project.frameBehaviors![0] = {
      ...capture.project.frameBehaviors![0],
      frame: 0,
      parameters: { name: 'again' },
    };
    const run = new StudioWorkerRun(capture);
    run.play();
    expect(run.advance(0)).toBe(true);
    expect(run.state()).toMatchObject({
      status: 'paused',
      score: { arrivalOrdinal: 17, fault: { code: 'behavior-limit' } },
      behaviorFault: {
        instanceId: 'announce-rush',
        definitionId: frameSource.id,
        line: 3,
        column: 3,
      },
      message: 'Announce frame (3:3): Score signal chain is too deep.',
    });
    expect(run.state().behaviors?.trace.at(-1)).toMatchObject({
      outcome: 'error',
      line: 3,
      column: 3,
    });
    const frozen = run.state();
    expect(() => run.play()).toThrow('Studio is paused on a Behavior fault.');
    expect(() => run.input({ kind: 'hold' })).toThrow(expect.objectContaining({ status: 409 }));
    expect(run.advance(300)).toBe(true);
    expect(run.state()).toEqual(frozen);

    run.seekPreview({ sceneId: 'checkout', frame: 1 });
    expect(run.state()).toMatchObject({
      tick: frozen.tick,
      behaviorFault: frozen.behaviorFault,
      preview: { position: { frame: 1 } },
    });
    run.leavePreview();
    expect(run.state()).toEqual(frozen);
    run.reset();
    run.seekPreview({ sceneId: 'checkout', frame: 1 });
    expect(run.state()).toMatchObject({
      status: 'paused',
      preview: { position: { frame: 1 } },
      behaviors: { spriteOpacity: [], trace: [] },
    });
    expect(run.state()).not.toHaveProperty('behaviorFault');
  });

  it('pauses at a failing activation and journals only inputs that reached Score', () => {
    const capture = fixture();
    capture.behaviorSources = [
      {
        ...spriteSource,
        source:
          'parameter amount as number\non spriteActivated\n  set opacity of sprite to amount + 1\nend',
      },
    ];
    capture.project.behaviorInstances![0].parameters.amount = 100;
    const run = new StudioWorkerRun(capture);
    run.input({ kind: 'hold' });
    const activation = { kind: 'sprite-activate', spriteId: 'a', input: 'api' } as const;
    run.input(activation);
    run.input({ kind: 'next' });
    run.play();
    expect(run.advance(900)).toBe(true);

    const frozen = run.state();
    expect(frozen).toMatchObject({
      status: 'paused',
      tick: 0,
      pendingInputs: 0,
      behaviorFault: {
        instanceId: 'binding-0',
        definitionId: spriteSource.id,
        event: { kind: 'spriteActivated', spriteId: 'a', spanId: 'a-span', input: 'api' },
        line: 3,
      },
      score: { held: true, position: { frame: 0 } },
    });
    expect(frozen.inputs).toEqual([
      { tick: 0, sequence: 1, intent: { kind: 'hold' } },
      { tick: 0, sequence: 2, intent: activation },
    ]);
    expect(frozen.score.fault?.behavior).toEqual(frozen.behaviorFault);
    expect(() => run.enterExplainMarker('rush', false)).toThrow(
      expect.objectContaining({ status: 409 }),
    );
    expect(run.state()).toEqual(frozen);
    run.reset();
    expect(run.state()).toEqual(new StudioWorkerRun(capture).state());
  });

  it('keeps an unrelated Score cue fault terminal', () => {
    const capture = fixture();
    capture.project.cues = [
      {
        id: 'loop',
        sceneId: 'checkout',
        frame: 0,
        action: { kind: 'loop', markerId: 'normal' },
      },
    ];
    capture.behaviorSources = [];
    const run = new StudioWorkerRun(capture);
    run.play();
    expect(run.advance(0)).toBe(true);
    expect(run.state()).toMatchObject({
      status: 'failed',
      score: { fault: { code: 'cue-hop-limit' } },
    });
    expect(run.state()).not.toHaveProperty('behaviorFault');
  });
});
