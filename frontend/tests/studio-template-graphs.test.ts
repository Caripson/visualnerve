import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getBehaviorLibrary } from '../src/behaviors/document';
import type { Graph } from '../src/model/types';
import { validateGraph } from '../src/model/validation';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { getStudioProject } from '../src/studio/document';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import { StudioPhysicsRuntime } from '../src/studio/physics-runtime';
import {
  studioScoreTicksPerSecond,
  suggestedStudioScoreDurationSeconds,
} from '../src/studio/score-tempo';
import { studioTemplates } from '../src/studio/template-catalog';
import { createStudioTemplateGraph } from '../src/studio/template-graphs';

const keys = [
  'studio-blank',
  'studio-whiteboard',
  'studio-queue',
  'studio-countdown',
  'studio-quiz',
  'studio-slider',
  'studio-fields',
  'studio-headline',
  'studio-proof',
  'studio-print-desk',
  'studio-postcards',
  'studio-night-mix',
  'studio-keyboard',
  'studio-sunrise',
  'studio-pinwheels',
  'studio-launch-clock',
  'studio-constellation',
  'studio-pixel-arcade',
  'studio-vector-wings',
  'studio-handoff',
  'studio-moveable',
  'studio-minimap',
  'studio-matte',
  'studio-semaphore',
  'studio-orbit-lights',
  'studio-light-trails',
  'studio-redundancy',
  'studio-bouncing-ball',
  'studio-mass-and-impulse',
] as const;

function templateIds(graph: Graph) {
  const project = getStudioProject(graph)!;
  return [
    graph.diagram,
    ...graph.nodes,
    ...graph.edges,
    ...(graph.simulation?.scenarios ?? []),
    ...getBehaviorLibrary(graph).definitions,
    ...project.assets,
    ...(project.mediaAssets ?? []),
    ...project.cast,
    ...project.sprites,
    ...project.scenes,
    ...project.channels,
    ...project.spans,
    ...(project.markers ?? []),
    ...(project.cues ?? []),
    ...(project.exploreControls ?? []),
    ...(project.behaviorInstances ?? []),
    ...(project.movieBehaviors ?? []),
    ...(project.castBehaviors ?? []),
    ...(project.tracks ?? []),
    ...(project.tracks?.flatMap(({ keyframes }) => keyframes) ?? []),
    ...(project.physics ? [project.physics] : []),
    ...(project.bodies ?? []),
    ...(project.bodies?.map(({ collider }) => collider) ?? []),
  ].map(({ id }) => id);
}

function advance(run: StudioWorkerRun, tick: number) {
  while (!run.advance(tick)) {}
  return run.state();
}

describe('Studio starter projects', () => {
  it('lists every starter project in gallery order', () => {
    expect(studioTemplates.map(({ key }) => key)).toEqual(keys);
  });

  it.each(keys)('creates independent validated copies of %s', (key) => {
    const first = createStudioTemplateGraph(key, 'My first example');
    const second = createStudioTemplateGraph(key, 'Another copy');
    validateGraph(first);
    validateGraph(second);
    expect(first.diagram).toMatchObject({
      name: 'My first example',
      metadata: { studioTemplate: key },
    });
    expect(second.diagram.name).toBe('Another copy');
    expect(getStudioProject(first)).toBeDefined();
    expect(getStudioProject(second)).toBeDefined();
    const ids = templateIds(first);
    expect(ids).toHaveLength(new Set(ids).size);
    expect(templateIds(second)).toHaveLength(ids.length);
    expect(templateIds(second).filter((id) => ids.includes(id))).toEqual([]);

    if (first.nodes.length) {
      first.nodes[0].title = 'My edit';
      expect(second.nodes[0].title).not.toBe('My edit');
    }
    if (first.simulation?.scenarios.length) {
      first.simulation.scenarios[0].name = 'My scenario edit';
      expect(second.simulation?.scenarios[0].name).not.toBe('My scenario edit');
    }
    const rootProject = getStudioProject(first)!;
    if (rootProject.cast.length) {
      rootProject.cast[0].name = 'My member edit';
      expect(getStudioProject(second)?.cast[0].name).not.toBe('My member edit');
    }
  });

  it('starts the blank Studio with an empty Stage and Cast and a ready Score scene', () => {
    const graph = createStudioTemplateGraph('studio-blank', 'First artwork');
    const project = getStudioProject(graph)!;
    expect(graph.nodes).toEqual([]);
    expect(graph.edges).toEqual([]);
    expect(graph.simulation).toBeUndefined();
    expect(project).toMatchObject({
      assets: [],
      cast: [],
      sprites: [],
      spans: [],
      scenes: [{ name: 'Scene 1', frameCount: 120 }],
      channels: [{ name: 'Channel 1', sceneId: project.scenes[0].id }],
      stageFrame: { widthPx: 1280, heightPx: 720, background: 'transparent' },
    });
  });

  it('generates two intact PCM originals and runs Night mix through repeated reel turns and a complete crossfade', () => {
    const graph = createStudioTemplateGraph('studio-night-mix', 'Tape deck');
    const project = getStudioProject(graph)!;
    expect(project.mediaAssets).toHaveLength(2);
    for (const asset of project.mediaAssets!) {
      const bytes = Buffer.from(asset.data, 'base64');
      expect(asset).toMatchObject({
        kind: 'audio',
        mime: 'audio/wav',
        byteLength: 256044,
        durationMs: 8000,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      });
      expect(bytes.length).toBe(asset.byteLength);
      expect(bytes.readUInt16LE(22)).toBe(1);
      expect(bytes.readUInt32LE(24)).toBe(16000);
      expect(bytes.readUInt16LE(34)).toBe(16);
      expect(bytes.readUInt32LE(40)).toBe(bytes.length - 44);
    }
    const behaviorSources = getBehaviorLibrary(graph).definitions;
    expect(behaviorSources.map((d) => d.name)).toEqual(['Tape start', 'Mix']);
    const run = new StudioWorkerRun({
      project,
      behaviorSources,
      model: createEmptySimulationModel(),
      options: { durationSeconds: 60, seed: 1, runId: 'tape' },
    });
    run.play();
    const start = advance(run, 0);
    expect(start.score.held).toBe(true);
    expect(start.behaviors?.runtimeSprites).toHaveLength(4);
    expect(start.behaviors?.media?.sounds).toMatchObject([
      { channel: 1, volume: 0.6, pan: -100, loop: true },
      { channel: 2, volume: 0.6, pan: 100, loop: true },
    ]);
    const press = (choice: string) => {
      const { spriteId } = project.behaviorInstances!.find(
        (item) => item.parameters.choice === choice,
      )!;
      return advance(run, run.input({ kind: 'sprite-activate', spriteId, input: 'api' }));
    };
    const crossfade = press('Bells');
    press('Swap');
    const midway = advance(run, crossfade.tick + 3000);
    expect(midway.behaviors?.media?.sounds).toMatchObject([
      { volume: 0.3, pan: -100, pendingPan: 100 },
      { volume: 0.8, pan: 100, pendingPan: -100 },
    ]);
    const mixed = advance(run, crossfade.tick + 6000);
    expect(mixed.behaviors?.media?.sounds).toMatchObject([
      { volume: 0, pan: 100 },
      { volume: 1, pan: -100 },
    ]);
    const end = advance(run, 180000);
    expect(end.behaviorFault).toBeUndefined();
    expect(end.tick).toBe(180000);
    expect(end.behaviors?.media?.sounds.map((s) => s.timeSeconds)).toEqual([4, 4]);
  });

  it('draws Color keys at movie start and queues four original Cast sounds in pitch order', () => {
    const graph = createStudioTemplateGraph('studio-keyboard', 'Piano');
    const project = getStudioProject(graph)!;
    expect(project.mediaAssets).toHaveLength(4);
    const notes = [
      ['A4', 'chime.mp3', 'audio/mpeg', 'MP3'],
      ['C♯5', 'chime-vorbis.ogg', 'audio/ogg', 'Ogg Vorbis'],
      ['E5', 'chime-opus.ogg', 'audio/ogg', 'Ogg Opus'],
      ['A5', 'chime.flac', 'audio/flac', 'FLAC'],
    ];
    const ids = notes.map(([pitch, file, mime]) => {
      const { id, content } = project.cast.find(({ name }) => name === pitch)!;
      if (content.kind !== 'media') throw new Error(`Missing sound for ${pitch}`);
      const asset = project.mediaAssets!.find((item) => item.id === content.assetId)!;
      const bytes = readFileSync(
        new URL('../src/studio/template-fixtures/' + file, import.meta.url),
      );
      expect(asset).toMatchObject({
        kind: 'audio',
        mime,
        byteLength: bytes.length,
        durationMs: 2000,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      });
      expect(asset.data).toBe(bytes.toString('base64'));
      return id;
    });
    const behaviorSources = getBehaviorLibrary(graph).definitions;
    expect(behaviorSources.map((d) => d.name)).toEqual(['Play keys']);
    const run = new StudioWorkerRun({
      project,
      behaviorSources,
      model: createEmptySimulationModel(),
      options: { durationSeconds: 60, seed: 1, runId: 'piano' },
    });
    run.play();
    const start = advance(run, 0);
    expect(start.behaviorFault).toBeUndefined();
    expect(start.score.held).toBe(true);
    const keyboard = start.behaviors!.drawings!;
    expect(keyboard.filter((shape) => shape.kind === 'drawRectangle')).toHaveLength(13);
    const dots = keyboard.filter((shape) => shape.kind === 'drawEllipse');
    expect(dots).toHaveLength(4);
    // Sample just inside each two-second clip, after its opening cue has fired.
    const afterCue = (index: number) => advance(run, index * 2 * studioScoreTicksPerSecond + 100);
    notes.forEach(([pitch, , , codec], index) => {
      const state = afterCue(index);
      expect(state.behaviorFault).toBeUndefined();
      expect(state.behaviors?.media?.sounds).toMatchObject([
        { castId: ids[index], queue: ids.slice(index + 1), status: 'playing' },
      ]);
      const text = state.behaviors?.runtimeSprites?.[0].text;
      expect(text).toContain(pitch);
      expect(text).toContain(codec);
      const pulse = state.behaviors!.drawings!.find((d) => d.name === 'Pulse');
      if (pulse?.kind !== 'drawEllipse') throw new Error(`Missing highlight for ${pitch}`);
      const dot = dots[index];
      expect(pulse.color).toBe(dot.color);
      expect(pulse.x + pulse.width / 2).toBe(dot.x + dot.width / 2);
      expect(pulse.y + pulse.height / 2).toBe(dot.y + dot.height / 2);
    });
    const end = afterCue(notes.length);
    expect(end.behaviorFault).toBeUndefined();
    expect(end.behaviors?.runtimeSprites?.[0].text).toBe('Ready to play');
    expect(end.behaviors?.drawings).toEqual(keyboard);
  });

  it('turns the two postcards using one Cast script and opposite marker bindings', () => {
    const graph = createStudioTemplateGraph('studio-postcards', 'A weekend away');
    const project = getStudioProject(graph)!;
    const [harbour, headland] = project.scenes;
    const durationSeconds = suggestedStudioScoreDurationSeconds(project.scenes);
    expect(durationSeconds).toBe(60);
    expect(project.cues ?? []).toHaveLength(0);
    const behaviorSources = getBehaviorLibrary(graph).definitions;
    expect(behaviorSources).toHaveLength(1);
    const run = new StudioWorkerRun({
      project,
      behaviorSources,
      model: createEmptySimulationModel(),
      options: { durationSeconds, seed: 1, runId: 'postcards' },
    });
    run.play();
    expect(advance(run, 3_000).score.position).toEqual({ sceneId: harbour.id, frame: 30 });
    for (const destination of [headland, harbour]) {
      const sprite = project.sprites.find(
        ({ name }) => name === `Visit ${destination.name.toLowerCase()}`,
      )!;
      const before = run.state().score;
      expect(before.activeSpriteIds).toContain(sprite.id);
      const markerId = project.markers!.find(({ sceneId }) => sceneId === destination.id)!.id;
      expect(project.cast.find(({ id }) => id === sprite.castId)?.content).toMatchObject({
        kind: 'button',
        action: { kind: 'goto', markerId },
      });
      const { xPx, yPx, widthPx, heightPx } = sprite.transform;
      const pointer = {
        kind: 'stage-pointer',
        spriteId: sprite.id,
        pointerType: 'mouse',
        x: xPx + widthPx / 2,
        y: yPx + heightPx / 2,
        shift: false,
        ctrl: false,
        meta: false,
        alt: false,
      } as const;
      const secondary = run.input({ ...pointer, phase: 'up', button: 'secondary' });
      expect(advance(run, secondary).score.position).toEqual(before.position);
      const primary = run.input({ ...pointer, phase: 'up', button: 'primary' });
      const state = advance(run, primary);
      expect(state.behaviorFault).toBeUndefined();
      expect(state.score.position).toEqual({ sceneId: destination.id, frame: 0 });
      expect(state.score.arrivalOrdinal).toBe(before.arrivalOrdinal + 1);
      expect(state.behaviors?.trace).toContainEqual(
        expect.objectContaining({
          event: expect.objectContaining({ kind: 'castPointer', spriteId: sprite.id }),
          outcome: 'applied',
          detail: `Score marker: ${markerId}`,
        }),
      );
    }
  });

  it('starts the whiteboard with an editable two-node flow and the exact sketch original', () => {
    const graph = createStudioTemplateGraph('studio-whiteboard', 'Sketch');
    const project = getStudioProject(graph)!;
    const [intake, review] = graph.nodes;
    expect([intake.title, review.title]).toEqual(['Intake', 'Review']);
    expect(graph.edges).toMatchObject([{ sourceNodeId: intake.id, targetNodeId: review.id }]);
    expect(project.scenes).toEqual([]);
    expect(project.stageFrame).toMatchObject({ widthPx: 750, heightPx: 310 });
    const [image] = project.assets;
    const bytes = Buffer.from(image.data, 'base64');
    expect(bytes.length).toBe(image.byteLength);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(image.sha256);
    expect(project.cast).toMatchObject([
      { name: 'Checkout sketch', content: { kind: 'asset', assetId: image.id } },
    ]);
    expect(project.sprites).toMatchObject([{ castId: project.cast[0].id }]);
  });

  it('uses the saved demand scenarios and follows the actual queue across Score markers', () => {
    const graph = createStudioTemplateGraph('studio-queue', 'Checkout');
    const model = graph.simulation!;
    const project = getStudioProject(graph)!;
    const workId = model.nodes.find(({ type }) => type === 'work')!.id;
    const createRun = (name: string) => {
      const scenarioId = model.scenarios.find((scenario) => scenario.name === name)!.id;
      return new StudioWorkerRun({
        project,
        model,
        options: { ...model.defaults, scenarioId },
        queueSignals: { upper: 20, lower: 10, upSignal: 'rush', downSignal: 'normal' },
      });
    };

    const normal = createRun('Normal day');
    normal.play();
    const normalState = advance(normal, 300);
    expect(normalState.model).toMatchObject({
      nodes: { [workId]: { queue: { current: 5 } } },
      metrics: { created: 6 },
    });
    expect(normalState.score.position.frame).toBe(0);

    const rush = createRun('Rush hour');
    const initial = rush.state();
    rush.play();
    const rushState = advance(rush, 300);
    expect(rushState.model).toMatchObject({
      nodes: { [workId]: { queue: { current: 23 } } },
      metrics: { created: 24 },
    });
    expect(rushState.score.position.frame).toBe(30);
    const recovered = advance(rush, 12_000);
    expect(recovered.model.nodes[workId].queue.current).toBeLessThanOrEqual(10);
    expect(recovered.score.position.frame).toBe(0);
    rush.reset();
    expect(rush.state()).toEqual(initial);
  });

  it('preserves the countdown Score phases and keyframes without adding a simulation model', () => {
    const graph = createStudioTemplateGraph('studio-countdown', 'Ready, set, go');
    const project = getStudioProject(graph)!;
    expect(graph.simulation).toBeUndefined();
    expect(project.scenes).toMatchObject([{ name: 'Countdown', frameCount: 150 }]);
    const run = new StudioWorkerRun({
      project,
      model: createEmptySimulationModel(),
      options: { durationSeconds: 5, seed: 42, runId: 'countdown-template' },
    });
    const ready = run.state();
    run.play();
    for (const [seconds, text] of [
      [1, '3'],
      [2, '2'],
      [3, '1'],
      [4, 'Go!'],
    ] as const) {
      const { score } = advance(run, seconds * 3000);
      expect(score.position.frame).toBe(seconds * 30);
      const pose = projectStudioKeyframes(project, score.position);
      expect(project.sprites.filter(({ id }) => pose.has(id)).map(({ name }) => name)).toEqual([
        'Countdown card',
        text,
      ]);
    }
    run.reset();
    expect(run.state()).toEqual(ready);
    expect(project.tracks).toEqual(
      expect.arrayContaining([expect.objectContaining({ property: 'position' })]),
    );
  });

  it('draws the Light trails rosette and keeps both tools active after it closes', () => {
    const graph = createStudioTemplateGraph('studio-light-trails', 'Drawing machine');
    const project = getStudioProject(graph)!;
    expect(getBehaviorLibrary(graph).definitions).toEqual([]);
    expect(project.assets).toEqual([]);
    const sprite = (name: string) => project.sprites.find((s) => s.name === name)!;
    const pen = sprite('Light pen'),
      eraser = sprite('Eraser');
    const durationSeconds = suggestedStudioScoreDurationSeconds(project.scenes);
    const run = new StudioWorkerRun({
      project,
      model: createEmptySimulationModel(),
      options: { durationSeconds, seed: 42, runId: 'trails-template' },
    });
    run.play();
    const start = advance(run, 0);
    expect(start.trails).toBeUndefined();
    expect(start.behaviors?.moveableSprites).toEqual([pen.id, eraser.id]);
    const end = advance(run, 36_000);
    expect(end.score.waits).toMatchObject([{ signal: 'finish' }]);
    expect(end.trails?.map((layer) => layer.spriteId)).toEqual([
      sprite('Aurora').id,
      sprite('Ember').id,
    ]);
    const poses = projectStudioKeyframes(project, end.score.position);
    for (const { spriteId, marks } of end.trails!) {
      expect(marks).toHaveLength(360);
      const { position, color } = poses.get(spriteId)!;
      expect(marks[0]).toMatchObject({ sprite: { transform: position, color } });
      expect(marks[90]).not.toMatchObject({ sprite: { color } });
    }

    function drag(spriteId: string, x: number, y: number) {
      const { xPx, yPx, widthPx, heightPx } = project.sprites.find(
        (s) => s.id === spriteId,
      )!.transform;
      for (const phase of ['down', 'drag', 'up'] as const) {
        advance(
          run,
          run.input({
            kind: 'stage-pointer',
            spriteId,
            phase,
            button: 'primary',
            pointerType: 'mouse',
            x: phase === 'down' ? xPx + widthPx / 2 : x,
            y: phase === 'down' ? yPx + heightPx / 2 : y,
            alt: false,
            shift: false,
            ctrl: false,
            meta: false,
          }),
        );
      }
    }
    drag(pen.id, 760, 240);
    expect(run.state().trails?.at(-1)).toMatchObject({
      spriteId: pen.id,
      marks: [{ sprite: { id: pen.id } }],
    });
    drag(eraser.id, 680, 410);
    expect(run.state().trails?.at(-1)?.marks.at(-1)).toHaveProperty('erase');
    expect(run.state().score.position.frame).toBe(360);
    run.reset();
    expect(run.state().trails).toBeUndefined();
  });

  it('holds the sun through the gap and hands control back to the second Score span', () => {
    const graph = createStudioTemplateGraph('studio-handoff', 'Solar arc');
    const project = getStudioProject(graph)!;
    const [first, second, cursor] = project.spans;
    const durationSeconds = suggestedStudioScoreDurationSeconds(
      project.scenes,
      project.tempoPoints,
    );
    expect(durationSeconds).toBe(60);
    const run = new StudioWorkerRun({
      project,
      model: createEmptySimulationModel(),
      behaviorSources: getBehaviorLibrary(graph).definitions,
      options: { durationSeconds, seed: 42, runId: 'handoff-template' },
    });
    const initial = run.state();
    const at = (tick: number) => {
      const { score, behaviors, behaviorFault } = advance(run, tick);
      expect(behaviorFault).toBeUndefined();
      const pose = projectStudioKeyframes(project, score.position, true, behaviors?.puppetChannels);
      return { score, sun: pose.get(first.spriteId), cursor: pose.get(cursor.spriteId) };
    };
    run.play();
    const start = at(3000);
    expect(start.score.waits).toMatchObject([{ signal: 'hold' }]);
    const modifiers = { shift: false, alt: false, meta: false, ctrl: false };
    run.input({
      kind: 'stage-pointer',
      spriteId: first.spriteId,
      phase: 'down',
      pointerType: 'mouse',
      button: 'primary',
      x: 200,
      y: 92,
      ...modifiers,
    });
    const gap = at(6100);
    expect(projectStudioKeyframes(project, gap.score.position).has(first.spriteId)).toBe(false);
    expect(gap.score.activeSpanIds).toEqual([first.id, cursor.id]);
    const held = { spanId: first.id, color: '#ffda54', position: { xPx: 168, yPx: 60 } };
    expect(gap.sun).toMatchObject(held);
    const release = at(9500);
    expect(release.score.waits).toMatchObject([{ signal: 'release' }]);
    expect(release.cursor?.position.xPx).toBe(429);
    expect(release.sun).toMatchObject(held);
    run.input({
      kind: 'stage-key',
      spriteId: '',
      phase: 'down',
      key: 'Enter',
      code: 'Enter',
      repeat: false,
      ...modifiers,
    });
    expect(at(run.tick + 1).sun).toMatchObject({ spanId: second.id, position: { xPx: 408 } });
    const finish = at(13000);
    expect(finish.score.waits).toMatchObject([{ signal: 'again' }]);
    expect(finish.sun).toMatchObject({
      spanId: second.id,
      color: '#ff805b',
      position: { xPx: 528 },
    });
    run.reset();
    expect(run.state()).toEqual(initial);
  });

  it('maps a shared harbor marker into the larger frame and constrains both to their maps', () => {
    const graph = createStudioTemplateGraph('studio-minimap', 'Harbor');
    const project = getStudioProject(graph)!;
    const [image] = project.assets;
    expect(createHash('sha256').update(Buffer.from(image.data, 'base64')).digest('hex')).toBe(
      image.sha256,
    );
    const [small, large, dot, mirror] = project.sprites.slice(-4);
    expect(small.castId).toBe(large.castId);
    expect(dot.castId).toBe(mirror.castId);
    const run = new StudioWorkerRun({
      project,
      model: createEmptySimulationModel(),
      behaviorSources: getBehaviorLibrary(graph).definitions,
      options: { durationSeconds: 60, seed: 42, runId: 'mini-map' },
    });
    const pose = () => {
      const state = advance(run, run.tick + 100);
      expect(state.behaviorFault).toBeUndefined();
      return state.behaviors!.spritePosition!.find(({ spriteId }) => spriteId === mirror.id);
    };
    run.play();
    expect(pose()).toMatchObject({ xPx: 336, yPx: 156, widthPx: 48, heightPx: 48 });
    const target = { spriteId: dot.id, shift: false, ctrl: false, meta: false, alt: false };
    run.input({
      ...target,
      kind: 'stage-key',
      phase: 'down',
      key: 'ArrowRight',
      code: 'ArrowRight',
      repeat: false,
    });
    expect(pose()).toMatchObject({ xPx: 344, yPx: 156 });
    const pointer = {
      ...target,
      kind: 'stage-pointer',
      button: 'primary',
      pointerType: 'mouse',
    } as const;
    run.input({ ...pointer, phase: 'down', x: 86, y: 174 });
    advance(run, run.tick + 100);
    run.input({ ...pointer, phase: 'drag', x: 310, y: 300 });
    expect(pose()).toMatchObject({ xPx: 564, yPx: 280, widthPx: 48, heightPx: 48 });
    run.input({ ...pointer, phase: 'cancel', x: 310, y: 300 });
    expect(pose()).toMatchObject({ xPx: 344, yPx: 156 });
  });

  it('keeps canonical redundancy controls attached to the generated routes', () => {
    const graph = createStudioTemplateGraph('studio-redundancy', 'Network');
    const project = getStudioProject(graph)!;
    const model = graph.simulation!;
    const primary = graph.edges.find(({ externalId }) => externalId === 'primary-route')!.id;
    const reserve = graph.nodes.find(({ externalId }) => externalId === 'reserve')!.id;
    const control = project.exploreControls!.find(({ label }) => label === 'Primary route')!;
    expect(control.target).toEqual({ kind: 'edge-enabled', edgeId: primary });
    const run = new StudioWorkerRun({ project, model, options: model.defaults });
    run.play();
    advance(run, 9375);
    expect(run.state().model.nodes[reserve].started).toBe(0);
    run.input({ kind: 'explore-set', controlId: control.id, value: false });
    expect(advance(run, 15_375).model.nodes[reserve].started).toBe(2);
  });

  it('keeps the existing live bounce, complete with the first-contact Behavior and Score jump', () => {
    const graph = createStudioTemplateGraph('studio-bouncing-ball', 'Physics test');
    const project = getStudioProject(graph)!;
    const model = createEmptySimulationModel();
    const run = new StudioWorkerRun(
      {
        project,
        model,
        behaviorSources: getBehaviorLibrary(graph).definitions,
        options: { durationSeconds: 4, seed: 42, runId: 'bounce-template' },
      },
      StudioPhysicsRuntime,
    );
    const ball = project.sprites.find(({ name }) => name === 'Ball')!;
    expect(project.bodies).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: ball.bodyId, massKg: 1, restitution: 0.75 }),
      ]),
    );
    run.play();
    expect(advance(run, 1800).score.waits).toMatchObject([{ signal: 'floor-hit' }]);
    const afterContact = advance(run, 2550);
    expect(afterContact.score.waits).toEqual([]);
    expect(afterContact.behaviors?.spriteColor).toContainEqual(
      expect.objectContaining({ spriteId: ball.id, color: '#e05d32' }),
    );
  });
});

it('counts down to the actual ignition deadline and changes the display timer into a flight timer', () => {
  const graph = createStudioTemplateGraph('studio-launch-clock', 'Aurora');
  const run = new StudioWorkerRun({
    project: getStudioProject(graph)!,
    model: createEmptySimulationModel(),
    options: { durationSeconds: 30, seed: 1, runId: 'launch' },
    behaviorSources: getBehaviorLibrary(graph).definitions,
  });
  run.play();
  const sprite = (channel: number) =>
    run.state().behaviors?.runtimeSprites?.find((s) => s.channel === channel);
  expect(advance(run, 0).behaviorFault).toBeUndefined();
  expect(sprite(21)?.text).toBe('T − 08');
  expect(advance(run, 23999).behaviorFault).toBeUndefined();
  expect(sprite(21)?.text).toBe('T − 01');
  expect(advance(run, 24000).behaviors?.timers).toMatchObject([
    { name: 'Display', handler: 'climb', periodMs: 40, dueTick: 24120 },
  ]);
  expect(sprite(21)?.text).toBe('Lift-off');
  expect(advance(run, 27000).behaviorFault).toBeUndefined();
  expect(sprite(12)?.y).toBe(-5);
  expect(advance(run, 30000).behaviors?.timers).toBeUndefined();
  expect(sprite(21)?.text).toBe('In orbit');
  expect(sprite(10)).toBeUndefined();
});

it('places the controls from Cast, draws six stars and re-arms the primary handlers', () => {
  const graph = createStudioTemplateGraph('studio-constellation', 'Orion');
  const run = new StudioWorkerRun({
    project: getStudioProject(graph)!,
    model: createEmptySimulationModel(),
    options: { durationSeconds: 30, seed: 1, runId: 'stars' },
    behaviorSources: getBehaviorLibrary(graph).definitions,
  });
  run.play();
  expect(advance(run, 0).behaviorFault).toBeUndefined();
  const scripts = { mouseDownScript: 'plot', mouseUpScript: 'light', keyUpScript: 'reset' };
  const state = () => run.state().behaviors!;
  expect(state().primaryScripts).toMatchObject(scripts);
  expect(state().runtimeSprites?.map(({ channel }) => channel)).toEqual([1, 2, 3]);
  const modifiers = { shift: false, alt: false, meta: false, ctrl: false };
  const click = (x: number) => {
    for (const phase of ['down', 'up'] as const) {
      run.input({
        kind: 'stage-pointer',
        spriteId: '',
        pointerType: 'mouse',
        button: 'primary',
        x,
        y: 200,
        phase,
        ...modifiers,
      });
    }
    expect(advance(run, run.tick + 10).behaviorFault).toBeUndefined();
  };
  click(40);
  click(40);
  expect(state().drawings).toHaveLength(4);
  for (let i = 1; i < 6; i++) click(40 + 90 * i);
  expect(state().primaryScripts).toMatchObject({ mouseDownScript: '', mouseUpScript: '' });
  const result = state().drawings;
  expect(result).toHaveLength(24);
  click(640);
  expect(state().drawings).toEqual(result);
  for (const phase of ['down', 'up'] as const) {
    run.input({
      kind: 'stage-key',
      spriteId: '',
      key: 'r',
      code: 'KeyR',
      phase,
      repeat: false,
      ...modifiers,
    });
  }
  expect(advance(run, run.tick + 10).behaviorFault).toBeUndefined();
  expect(state().primaryScripts).toMatchObject(scripts);
  expect(state().drawings).toHaveLength(1);
  click(120);
  expect(state().drawings).toHaveLength(4);
});
