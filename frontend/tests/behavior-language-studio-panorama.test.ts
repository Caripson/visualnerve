import { expect, it, vi } from 'vitest';
import {
  compileBehavior,
  compileStudioBehavior,
  isStudioPanoramaAction,
  runBehavior,
  type StudioPanoramaEvent,
} from '../src/behaviors/language';
import { studioPanoramaEvents } from '../src/behaviors/language-contract';
import { behaviorCompletions, highlightBehaviorSource } from '../src/behaviors/source-tools';

const start = {
  kind: 'movieStarted',
  sceneId: 'intro',
  frame: 0,
  tick: 0,
  arrivalOrdinal: 1,
} as const;
const view = '0bd7dc4b-979e-4978-b7cc-5ecfc51fdcac';
const movie = (body: string) => `parameter view as text
on startMovie
  ${body}
end`;

function program(source: string, scope: 'movie' | 'sprite' = 'movie') {
  const result = compileStudioBehavior(source, 4, scope);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.program;
}

it('reads one entry snapshot in Stage space and writes typed camera, node and link commands', () => {
  const source = movie(`set pan of sound 1 to 25
  set pan of sprite view to pan(view) + 2.5
  set tilt of sprite view to tilt(view)
  set fieldOfView of sprite view to fieldOfView(view)
  local link as number = ptToHotSpotID(view, point(50, 20))
  if link > 0 and getHotSpotRect(view, link) == rect(40, 10, 70, 30) then
    enableHotspot sprite view link false
    set panoramaNode of sprite view to panoramaNode(view) + 1
  end if`);
  const code = program(source);
  expect(code.panoramaParameters).toEqual(['view']);
  expect(code.spriteGeometryParameters).toBeUndefined();
  const values = {
    pan: -10,
    tilt: 5.25,
    fieldOfView: 52.75,
    panoramaNode: 2,
    ptToHotSpotID: 8,
    getHotSpotRect: { left: 40, top: 10, right: 70, bottom: 30 },
  };
  const panorama = vi.fn((name: keyof typeof values) => values[name]);
  const result = runBehavior(code, { view }, start, { panorama });
  expect(result).toMatchObject({
    ok: true,
    actions: [
      { kind: 'setSoundPan', channel: 1, pan: 25 },
      { kind: 'setPan', spriteId: view, value: -7.5 },
      { kind: 'setTilt', spriteId: view, value: 5.25 },
      { kind: 'setFieldOfView', spriteId: view, value: 52.75 },
      { kind: 'enableHotspot', spriteId: view, hotspotId: 8, enabled: false },
      { kind: 'setPanoramaNode', spriteId: view, value: 3 },
    ],
  });
  if (result.ok) expect(result.actions.filter(isStudioPanoramaAction)).toHaveLength(5);
  expect(panorama.mock.calls).toEqual([
    ['pan', view],
    ['tilt', view],
    ['fieldOfView', view],
    ['ptToHotSpotID', view, { x: 50, y: 20 }],
    ['getHotSpotRect', view, 8],
    ['panoramaNode', view],
  ]);
  expect(runBehavior(code, { view }, start)).toMatchObject({
    ok: false,
    error: { code: 'binding', line: 4 },
  });
  expect(runBehavior(code, { view }, start, { panorama: () => NaN })).toMatchObject({
    ok: false,
    error: { code: 'limit', line: 4 },
  });
  for (const version of [1, 2, 3]) expect(compileBehavior(source, version).ok).toBe(false);
});

it.each(studioPanoramaEvents)('exposes the camera, target and propagation in %s', (kind) => {
  const scope = kind.startsWith('sprite') ? 'sprite' : 'movie';
  const cancellable = /hotspotClick|nodeExit/i.test(kind);
  const event: StudioPanoramaEvent = {
    ...start,
    kind,
    spriteId: view,
    castId: 'tour',
    spanId: 'front',
    bodyId: '',
    panoramaNode: 3,
    targetNodeId: 4,
    hotspotId: kind.endsWith('Enter') && /node/i.test(kind) ? 0 : 7,
    pan: 14.5,
    tilt: -6,
    fieldOfView: 80.25,
  };
  const source = `on ${kind}
  if event.castId == "tour" and event.panoramaNode == 3 and event.hotspotId == ${event.hotspotId} then
    if event.pan == 14.5 and event.tilt == -6.0 and event.fieldOfView == 80.25 then
      set panoramaNode of sprite event.spriteId to event.targetNodeId
      pass
    end if
  end if
  hold score
end`;
  const code = program(source, scope);
  expect(code.eventPanorama).toBe(true);
  expect(runBehavior(code, {}, event)).toMatchObject({
    ok: true,
    propagation: 'pass',
    actions: [{ kind: 'setPanoramaNode', spriteId: view, value: 4 }],
  });
  expect(compileStudioBehavior(source, 4, scope === 'sprite' ? 'movie' : 'sprite').ok).toBe(false);
  const cancel = `on ${kind}\n  cancelNavigation\n  stopEvent\nend`;
  expect(compileStudioBehavior(cancel, 4, scope).ok).toBe(cancellable);
  if (cancellable)
    expect(runBehavior(program(cancel, scope), {}, event)).toMatchObject({
      ok: true,
      propagation: 'stopEvent',
      actions: [{ kind: 'cancelNavigation' }],
    });
});

it('registers read-only panorama targets and handles misses without asking for a hotspot rectangle', () => {
  const code = program(
    movie('if ptToHotSpotID(view, point(5, 6)) == 0 then\n    hold score\n  end if'),
  );
  expect(code.panoramaParameters).toEqual(['view']);
  expect(runBehavior(code, { view }, start, { panorama: () => 0 })).toMatchObject({
    ok: true,
    actions: [{ kind: 'holdScore' }],
  });
  expect(runBehavior(code, { view: 'wrong' }, start, { panorama: () => 0 }).ok).toBe(false);
  const event = {
    ...start,
    kind: 'spriteActivated',
    spriteId: view,
    spanId: 'front',
    input: 'pointer',
  } as const;
  const reader = program(
    'on spriteActivated\n  local x as decimal = pan(event.spriteId)\nend',
    'sprite',
  );
  expect(reader.eventPanorama).toBe(true);
  const panorama = vi.fn(() => 5);
  expect(runBehavior(reader, {}, event, { panorama }).ok).toBe(true);
  expect(panorama).toHaveBeenCalledWith('pan', view);
});

it('checks literal and dynamic camera bounds and one-based IDs before publishing any actions', () => {
  for (const [command, type, valid, invalid] of [
    ['set pan of sprite view to', 'decimal', [-180, 0.125, 180], [-180.01, 180.01]],
    ['set tilt of sprite view to', 'decimal', [-90, -0.5, 90], [-91, 91]],
    ['set fieldOfView of sprite view to', 'decimal', [20, 35.5, 110], [19.9, 110.1]],
    ['set panoramaNode of sprite view to', 'number', [1, 2147483647], [0, 2147483648]],
    ['enableHotspot sprite view', 'number', [1, 2147483647], [0, 2147483648]],
  ] as const) {
    const tail = command.startsWith('enable') ? ' true' : '';
    const code = program(
      `parameter value as ${type}\n` + movie(`hold score\n  ${command} value${tail}`),
    );
    for (const value of valid) expect(runBehavior(code, { view, value }, start).ok).toBe(true);
    for (const value of invalid) {
      expect(
        compileStudioBehavior(movie(`${command} ${value}${tail}`)),
        command + ' ' + value,
      ).toMatchObject({ ok: false, error: { code: 'limit', line: 3 } });
      const result = runBehavior(code, { view, value }, start);
      expect(result).toMatchObject({ ok: false, error: { code: 'limit', line: 5 } });
      expect(result).not.toHaveProperty('actions');
    }
  }
  for (const body of [
    'set pan of sprite "test" to 10',
    'set pan of sound 1 to 25.25',
    'cancelNavigation',
    'enableHotspot sprite view -1 true',
    'enableHotspot sprite view 2 1',
    'set panoramaNode of sprite view to 2.5',
    'local box as rect = getHotSpotRect(view, 0)',
    'local n as number = ptToHotSpotID(view, 4)',
    'local n as decimal = pan("view")',
    'local n as decimal = tilt(view, 1)',
  ])
    expect(compileStudioBehavior(movie(body)).ok, body).toBe(false);
});

it('preserves local function names and confines camera reads to Studio handlers', () => {
  const code = program(`property tilt as number = 0
function pan(n as number) as number
  return n + 4
end function
on startMovie
  set tilt to pan(3)
end`);
  expect(code.panoramaParameters).toBeUndefined();
  expect(runBehavior(code, {}, start)).toMatchObject({ ok: true, state: { tilt: 7 } });
  const read =
    'parameter view as text\nfunction camera() as decimal\n  return pan(view)\nend function\n';
  expect(compileStudioBehavior(read + 'on startMovie\n  hold score\nend')).toMatchObject({
    ok: false,
    error: { code: 'context', line: 3 },
  });
  const required = movie('set tilt of sprite view to 0');
  expect(compileStudioBehavior(required.replace('as text', 'as text = "default"')).ok).toBe(false);
});

it('completes panorama targets and arguments separately from sound pan', () => {
  const suggestions = (prefix: string, kind = 'hotspotClick') => {
    const source = `parameter view as text\nparameter angle as decimal\non ${kind}\n  ${prefix}`;
    return behaviorCompletions(source, 4, source.length).map(({ label }) => label);
  };
  expect(suggestions('')).toEqual(
    expect.arrayContaining(['pass', 'stopEvent', 'cancelNavigation']),
  );
  expect(suggestions('', 'hotspotEnter')).not.toContain('cancelNavigation');
  expect(suggestions('set pan of sprite ')).toEqual(
    expect.arrayContaining(['event.spriteId', 'view']),
  );
  expect(suggestions('set pan of sprite view to ')).toContain('angle');
  expect(suggestions('set pan of sound 1 to ')).not.toContain('angle');
  expect(suggestions('set fieldOfView of sprite view to ')).toContain('60');
  expect(suggestions('if pan(')).toContain('view');
  expect(suggestions('if event.')).toEqual(
    expect.arrayContaining(['event.hotspotId', 'event.targetNodeId', 'event.pan']),
  );
  const lines = highlightBehaviorSource(movie('set pan of sprite view to pan(view)'), 4);
  expect(lines[2]).toContainEqual({ text: 'pan', kind: 'keyword' });
  expect(lines[2]).toContainEqual({ text: 'pan', kind: 'function' });
});
