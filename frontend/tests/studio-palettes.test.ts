import { projectStudioKeyframes } from '../src/studio/keyframes';
import { projectStudioMedia } from '../src/studio/media-projection';
import { it, expect } from 'vitest';
import {
  getStudioProject,
  validateStudioGraph,
  validateStudioProject,
  type StudioPalettePoint,
} from '../src/studio/document';
import { studioPaletteAt, paletteColor } from '../src/studio/score-palettes';
import { paletteProject } from '../src/studio/stage-palette';
import { StudioScoreRuntime, studioScoreFrameTicks } from '../src/studio/score-runtime';
import { projectStudioStageEffects, stageFrameExportAt } from '../src/studio/stage-projection';
import { projectStudioSpriteProperties } from '../src/studio/sprite-properties';
import { studioStageFrameSVG } from '../src/studio/stage-frame-export';
import { harborMovie } from './studio-e2e/palette-movie';

function fixture() {
  const { graph } = harborMovie();
  const project = getStudioProject(graph)!;
  const sceneId = project.scenes[0].id;
  const points = project.palettePoints!;
  const at = (frame: number) => ({ sceneId, frame });
  return { graph, project, points, at };
}

it('rejects invalid Cast palettes and prevents dangling or conflicting Score changes', () => {
  const { project, graph, points } = fixture();
  const check = (patch: object) =>
    expect(() => validateStudioProject({ ...project, ...patch }, graph)).toThrow(
      expect.objectContaining({ status: 422 }),
    );
  const [day] = project.cast;
  for (const colors of [
    null,
    [],
    ['#ffeeff'],
    ['#ffeeff', '#FFEEff'],
    ['red', '#ffffff'],
    Array.from({ length: 257 }, (_, i) => '#' + i.toString(16).padStart(6, '0')),
  ]) {
    check({ cast: [{ ...day, content: { kind: 'palette', colors } }, ...project.cast.slice(1)] });
  }
  const { paletteCastId, ...missing } = project;
  expect(() => validateStudioProject(missing, graph)).toThrow(/movie palette/);
  check({ paletteCastId: project.sprites[0].castId });
  check({
    sprites: [{ ...project.sprites[0], castId: paletteCastId }, ...project.sprites.slice(1)],
  });
  // Extension fields are preserved but not interpreted by an older reader.
  expect(
    validateStudioProject({ ...project, palettePoints: [{ ...points[0], extra: true }] }, graph),
  ).toBeUndefined();
  expect(
    validateStudioProject(
      { ...project, palettePoints: [{ ...points[3], cycle: { ...points[3].cycle, extra: true } }] },
      graph,
    ),
  ).toBeUndefined();
  const invalid = (patch: object) => check({ palettePoints: [{ ...points[2], ...patch }] });
  for (const patch of [
    { castId: crypto.randomUUID() },
    { frame: -1 },
    { frame: 1800 },
    { frame: 2.5 },

    { betweenMs: null },
    { betweenMs: 0 },
    { betweenMs: 0.1 },
    { betweenMs: '1' },
    { betweenMs: 3600001 },
    { betweenMs: 5, cycle: points[3].cycle },
    { betweenMs: 500, fadeFrames: 4 },
    { fadeVia: 'black' },
    { fadeFrames: 1, fadeVia: 'white' },
    { fadeFrames: 4, fadeVia: 'red' },
    { betweenMs: 1, fadeVia: null },
    { fadeFrames: 0 },
    { fadeFrames: 1800 },
    { fadeFrames: 3, cycle: points[3].cycle },
  ])
    invalid(patch);
  for (const cycle of [
    null,
    {},
    ...[{ first: -1 }, { last: 6 }, { last: 9 }, { intervalFrames: 0 }, { reverse: 2 }].map(
      (change) => ({ ...points[3].cycle, ...change }),
    ),
  ])
    invalid({ cycle });
  check({ palettePoints: [{ ...points[2], frame: 71 }, points[1]] });
  expect(() =>
    validateStudioProject(
      { ...project, palettePoints: [{ ...points[2], frame: 72 }, points[1]] },
      graph,
    ),
  ).not.toThrow();
  expect(() =>
    validateStudioProject(
      { ...project, palettePoints: [{ ...points[2], frame: 24 }, points[1]] },
      graph,
    ),
  ).toThrow(expect.objectContaining({ code: 'STUDIO_PALETTE_FRAME_IN_USE' }));
});

it('samples unordered points from their scene, including reverse cycles, wraps, interrupted cycles and shorter targets', () => {
  const { project, at, points } = fixture();
  const cycle: StudioPalettePoint = { ...points[3], cycle: { ...points[3].cycle!, reverse: true } };
  project.palettePoints = [
    { ...points[0], ...at(149), fadeFrames: 10 },
    points[1],
    cycle,
    points[2],
  ];
  const color = (frame: number) => paletteColor('#FFE58C', studioPaletteAt(project, at(frame)));
  expect([132, 139, 140, 148, 149, 154, 159, 140].map(color)).toEqual([
    '#2df9e7',
    '#2df9e7',
    '#f74698',
    '#ffca50',
    '#ffca50',
    '#ffd86e',
    '#FFE58C',
    '#f74698',
  ]);
  expect(studioPaletteAt(project, { sceneId: 'different', frame: 140 })).toBeUndefined();
  expect(studioPaletteAt(project, at(12))).toBeUndefined();
  project.palettePoints = [points[2]];
  project.cast[2].content = { kind: 'palette', colors: ['#fffbcc', '#73D3ED'] };
  const swap = studioPaletteAt(project, at(100));
  expect(paletteColor('#73d3ed', swap)).toBe('#fffbcc');
  expect(paletteColor('#fffbcc', swap)).toBe('#73D3ED');
  expect(paletteColor('#123456', swap)).toBe('#123456');
  expect(color(100)).toBe('#FFE58C');
  project.disabledScoreEffects = ['palette'];
  expect(studioPaletteAt(project, at(100))).toBeUndefined();
  expect(paletteProject(project, undefined)).toBe(project);
});

it('maps displayed colors once across Cast styles, mapped fills, keyframes, script overrides and bindings', () => {
  const { project, at } = fixture();
  project.cast[2].content = { kind: 'palette', colors: ['#fffbcc', '#73d3ed'] };
  const text = project.cast.find((member) => member.content.kind === 'text')!;
  text.content = {
    kind: 'text',
    text: 'Sky',
    style: { color: '#73d3ed', background: 'transparent' },
    runs: [{ start: 0, end: 3, color: '#fffbcc' }],
  };
  const vector = project.cast.find((member) => member.content.kind === 'vector')!;
  if (vector.content.kind !== 'vector') throw new Error('Missing artwork');
  vector.content.fill = {
    kind: 'linear',
    start: '#73d3ed',
    end: '#fffbcc',
    angle: 0,
    cycles: 1,
    spread: 1,
    offsetX: 0,
    offsetY: 0,
  };
  const snapshot = structuredClone(project);
  const palette = studioPaletteAt(project, at(96));
  const visible = paletteProject(project, palette);
  expect(visible.stageFrame?.background).toBe('#fffbcc');
  expect(visible.cast.find((m) => m.id === text.id)?.content).toMatchObject({
    style: { color: '#fffbcc', background: 'transparent' },
    runs: [{ color: '#73d3ed' }],
  });
  expect(visible.cast.find((m) => m.id === vector.id)?.content).toMatchObject({
    fill: { start: '#fffbcc', end: '#73d3ed' },
  });
  const sprite = visible.sprites[0];
  const shape = visible.cast.find((m) => m.id === sprite.castId)!.content;
  expect(shape).toMatchObject({ style: { fill: '#fffbcc', stroke: '#fffbcc' } });
  expect(projectStudioSpriteProperties(sprite, shape, { palette })?.color).toBe('#fffbcc');
  const animation = projectStudioKeyframes(project, at(96)).get(sprite.id)!;
  for (const input of [
    { animation: { ...animation, color: '#FFFBCC' } },
    { binding: { color: { id: 'binding', value: '#fffbcc' } } },
    {
      animation,
      colorOverride: {
        spanId: animation.spanId,
        spriteId: sprite.id,
        instanceId: 'i',
        color: '#fffbcc',
      },
    },
  ])
    expect(projectStudioSpriteProperties(sprite, shape, { palette, ...input })?.color).toBe(
      '#73d3ed',
    );
  expect(project).toEqual(snapshot);
});

it('preserves both pictures of a partial wipe, even when they use identical Cast IDs', () => {
  const { graph, project, at } = fixture();
  const before = JSON.stringify(graph);
  const source = stageFrameExportAt(graph, { kind: 'saved', position: at(108) });
  expect(source.frame.background).toBe('#232657');
  expect(source.transition?.outgoing?.frame.background).toBe('#f79578');
  const svg = studioStageFrameSVG(source);
  for (const color of ['#232657', '#f79578', '#2df9e7', '#ffcc7b'])
    expect(svg.toLowerCase()).toContain(color);
  expect(JSON.stringify(graph)).toEqual(before);
  project.disabledScoreEffects = ['palette'];
  const rgb = stageFrameExportAt(graph, { kind: 'saved', position: at(108) });
  expect(rgb.frame.background).toBe('#73d3ed');
  expect(rgb.transition?.outgoing?.palette).toBeUndefined();
  validateStudioGraph(graph);
});

it('repeats the palette, wipe and audio sample at the same Score position after looping', () => {
  const { project, at } = fixture();
  const castId = crypto.randomUUID(),
    assetId = crypto.randomUUID();
  project.cast.push({ id: castId, name: 'Wind', content: { kind: 'media', assetId } });
  // The media projection uses metadata only. No sound device or file decoder is involved.
  project.mediaAssets = [
    {
      id: assetId,
      kind: 'audio',
      mime: 'audio/wav',
      formatVersion: 1,
      encoding: 'base64',
      durationMs: 1000,
      byteLength: 1,
      data: 'AA==',
      sha256: '0'.repeat(64),
    },
  ];
  project.audioClips = [
    {
      id: crypto.randomUUID(),
      sceneId: at(0).sceneId,
      castId,
      name: 'Wind',
      firstFrame: 96,
      endFrame: 126,
      volume: 1,
    },
  ];
  const clock = new StudioScoreRuntime(project);
  function sample(tick: number) {
    const { snapshot: score } = clock.step(
      tick,
      tick === 0
        ? [{ kind: 'loop-range', sceneId: at(0).sceneId, firstFrame: 107, endFrame: 110 }]
        : [],
    );
    const { position } = score;
    const media = projectStudioMedia(project, {
      position,
      state: { status: 'running', tick, score, trace: [] },
    });
    const { palette, transition } = projectStudioStageEffects(project, {
      position,
      preview: true,
    });
    return {
      position,
      color: paletteColor('#73d3ed', palette),
      progress: transition?.sample.progress,
      time: media.audio[0]?.timeSeconds,
    };
  }
  const samples = [0, 1, 2, 3, 4, 5].map((i) => sample(i * studioScoreFrameTicks));
  expect(samples[1]).toEqual({ position: at(108), color: '#232657', progress: 0.5, time: 0.4 });
  expect(samples.slice(3)).toEqual(samples.slice(0, 3));
});

it('samples all original slots through black or white including the middle of an odd fade', () => {
  const { project, points, at, graph } = fixture();
  const color = (frame: number, rgb = '#73d3ed') =>
    paletteColor(rgb, studioPaletteAt(project, at(frame)));
  project.palettePoints = [{ ...points[1], fadeFrames: 5, fadeVia: 'black' }];
  validateStudioGraph(graph);
  expect([24, 26, 27, 28, 29].map((f) => color(f))).toEqual([
    '#73d3ed',
    '#26464f',
    '#000000',
    '#7c4b3c',
    '#f79578',
  ]);
  expect(color(27, '#0d172b')).toBe('#0d172b');
  expect(color(27, '#fffbcc')).toBe('#000000');
  expect(stageFrameExportAt(graph, { kind: 'saved', position: at(27) }).frame.background).toBe(
    '#000000',
  );
  project.palettePoints = [{ ...points[1], fadeFrames: 4, fadeVia: 'white' }];
  expect([24, 25, 26, 27, 28].map((f) => color(f))).toEqual([
    '#73d3ed',
    '#b9e9f6',
    '#ffffff',
    '#fbcabc',
    '#f79578',
  ]);
  expect(color(26, '#fffbcc')).toBe('#ffffff');
  expect(color(26, '#0d172b')).toBe('#0d172b');
});

it('samples a timed change from the last cycle slot only on the active visit, and settles on scrub', () => {
  const { project, points, at, graph } = fixture();
  const point = { ...points[0], ...at(149), betweenMs: 2000, fadeVia: 'black' as const };
  project.palettePoints = [point, points[3]];
  validateStudioGraph(graph);
  const sample = (tick: number, frame = 149, pointId = point.id) =>
    paletteColor(
      '#ffe58c',
      studioPaletteAt(project, at(frame), { pointId, fromTick: 100, untilTick: 6100, tick }),
    );
  expect([100, 1600, 3100, 4600, 6100].map((t) => sample(t))).toEqual([
    '#f74698',
    '#7c234c',
    '#000000',
    '#807346',
    '#ffe58c',
  ]);
  expect(sample(3100, 150)).toBe('#ffe58c');
  expect(sample(3100, 149, 'stale')).toBe('#ffe58c');
  expect(paletteColor('#ffe58c', studioPaletteAt(project, at(149)))).toBe('#ffe58c');
  project.palettePoints = [{ ...point, fadeVia: 'white' }, points[3]];
  expect(sample(3100)).toBe('#ffffff');
  project.palettePoints = [{ ...points[0], ...at(149), betweenMs: 2000 }, points[3]];
  expect(sample(3100)).toBe('#fb9692');
  project.disabledScoreEffects = ['palette'];
  expect(sample(3100)).toBe('#ffe58c');
});
