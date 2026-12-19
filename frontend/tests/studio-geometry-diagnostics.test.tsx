import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { setBehaviorLibrary } from '../src/behaviors/document';
import { BEHAVIOR_LIMITS } from '../src/behaviors/language-contract';
import { blankGraph } from '../src/model/types';
import type { StudioRunState } from '../src/simulation/protocol';
import type { StudioSimulationView } from '../src/simulation/service';
import { withStudioProject } from '../src/studio/authoring';
import {
  defaultStudioBehaviorTrialEvent,
  evaluateStudioBehaviorTrial,
} from '../src/studio/behavior-diagnostics';
import { emptyStudioProject } from '../src/studio/document';
import { StudioBehaviorDiagnostics } from '../src/studio/StudioBehaviorDiagnostics';
import { StudioBehaviorEditor } from '../src/studio/StudioBehaviorEditor';

const source = {
  id: crypto.randomUUID(),
  name: 'Slide',
  version: 4,
  source: `parameter track as text
on spritePointer
  set constraint of sprite to track
  set position of sprite to constrainH(track, event.x), spriteY(track)
  clear constraint of sprite
end`,
};
const spriteId = crypto.randomUUID();
const track = crypto.randomUUID();
const event = { ...defaultStudioBehaviorTrialEvent('spritePointer'), spriteId, x: -40 };
const entry = { spriteId: track, x: 12, y: -3, left: -5, right: 20, top: -10, bottom: 40 };
const request = { source, scope: 'sprite' as const, event, parameters: { track } };

it('reports only the distinct geometry read during the trial, with all proposed movement effects', () => {
  expect(
    evaluateStudioBehaviorTrial({
      ...request,
      spriteGeometry: [{ ...entry, spriteId }, entry],
    }),
  ).toMatchObject({
    ok: true,
    spriteGeometry: [entry],
    effects: [
      { kind: 'setSpriteConstraint', spriteId, targetId: track },
      { kind: 'setSpritePosition', spriteId, x: -5, y: -3 },
      { kind: 'setSpriteConstraint', spriteId },
    ],
  });
  expect(evaluateStudioBehaviorTrial(request)).toMatchObject({
    ok: false,
    stage: 'evaluate',
    diagnostic: { code: 'binding', line: 4 },
  });
});

it('replays a Cast event on its captured runtime channel without a saved placement', () => {
  const spriteGeometry = [{ ...entry, spriteId, channel: 8 }];
  expect(
    evaluateStudioBehaviorTrial({
      source: {
        version: 4,
        source: 'on castPointer\n  set angle of sprite spriteChannel(event.spriteId) to 30\nend',
      },
      scope: 'cast',
      event: { ...defaultStudioBehaviorTrialEvent('castPointer'), spriteId },
      spriteGeometry,
    }),
  ).toMatchObject({
    ok: true,
    spriteGeometry,
    effects: [{ kind: 'setSpriteAngle', channel: 8, angle: 30 }],
  });
});

it('rejects malformed, oversized and accessor-based geometry before invoking the handler', () => {
  const getter = vi.fn(() => 12);
  const withGetter = Object.defineProperty({ ...entry }, 'x', { enumerable: true, get: getter });
  for (const [spriteGeometry, path] of [
    [null, 'spriteGeometry'],
    [Array(BEHAVIOR_LIMITS.parameters + 2).fill(entry), 'spriteGeometry'],
    [[{ ...entry, channel: 129 }], 'spriteGeometry.0.channel'],
    [[{ ...entry, moveable: 'true' }], 'spriteGeometry.0.moveable'],
    [[{ ...entry, moveable: null }], 'spriteGeometry.0.moveable'],
    [[{ ...entry, constraintId: 'track' }], 'spriteGeometry.0.constraintId'],
    [[{ ...entry, constraintId: '' }], 'spriteGeometry.0.constraintId'],
    [[entry, entry], 'spriteGeometry.1.spriteId'],
    [[{ ...entry, spriteId: 'missing' }], 'spriteGeometry.0.spriteId'],
    [[{ ...entry, right: -12 }], 'spriteGeometry.0'],
    [[{ ...entry, bottom: -11 }], 'spriteGeometry.0'],
    [[{ ...entry, x: 1.5 }], 'spriteGeometry.0.x'],
    [[{ ...entry, y: -1000001 }], 'spriteGeometry.0.y'],
    [[{ ...entry, extra: true }], 'spriteGeometry.0.extra'],
    [[withGetter], 'spriteGeometry.0'],
  ] as const)
    expect(evaluateStudioBehaviorTrial({ ...request, spriteGeometry })).toMatchObject({
      ok: false,
      stage: 'parameters',
      path,
    });
  expect(getter).not.toHaveBeenCalled();
});

function fixture(
  definition = source,
  geometry: typeof entry & { moveable?: boolean; constraintId?: string } = entry,
) {
  const project = emptyStudioProject();
  const castId = crypto.randomUUID();
  project.cast.push({ id: castId, name: 'Track', content: { kind: 'shape', shape: 'rectangle' } });
  project.sprites.push(
    ...[spriteId, track].map((id) => ({
      id,
      castId,
      name: id === track ? 'Track' : 'Slider',
      opacity: 1,
      transform: { xPx: 10, yPx: 20, widthPx: 120, heightPx: 40, rotationRad: 0 },
    })),
  );
  const binding = {
    id: crypto.randomUUID(),
    definitionId: source.id,
    enabled: true,
    spriteId,
    parameters: { track },
  };
  project.behaviorInstances = [binding];
  const state: Partial<StudioRunState> = {
    status: 'paused',
    tick: 0,
    behaviors: {
      spriteOpacity: [],
      spriteColor: [],
      instanceProperties: [],
      trace: [
        {
          instanceId: binding.id,
          definitionId: source.id,
          name: source.name,
          event,
          outcome: 'applied',
          line: 2,
          column: 1,
          spriteGeometry: [geometry],
        },
      ],
    },
  };
  const run: Pick<StudioSimulationView, 'diagramVersion' | 'project' | 'behaviorSources'> & {
    state: Partial<StudioRunState>;
  } = { diagramVersion: 4, project, state, behaviorSources: [definition] };
  return { run: run as StudioSimulationView, project, binding };
}

it('replays captured drag permission and constraint, including manual edits and defaults', () => {
  const definition = {
    ...source,
    source: `parameter track as text
on spritePointer
  if spriteConstraint(event.spriteId) == track then
    set moveableSprite of sprite to moveableSprite(event.spriteId)
  end if
  if spriteConstraint(event.spriteId) == "" then
    set moveableSprite of channel 2 to moveableSprite(event.spriteId)
  end if
end`,
  };
  const geometry = { ...entry, spriteId, moveable: true, constraintId: track };
  const { run, project } = fixture(definition, geometry);
  render(
    <StudioBehaviorDiagnostics
      open
      definitions={[definition]}
      run={run}
      project={project}
      onOpenTarget={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByText('Sprite geometry (1)'));
  expect(screen.getByText(/Moveable true/)).toHaveTextContent(`Constraint ${track}`);
  fireEvent.click(screen.getByRole('button', { name: 'Use event in trial' }));
  const moveable = screen.getByLabelText('Moveable · event.spriteId');
  const constraint = screen.getByLabelText('Constraint ID · event.spriteId');
  expect(moveable).toHaveValue('true');
  expect(constraint).toHaveValue(track);
  const submit = screen.getByRole('button', { name: 'Run isolated trial' });
  const effects = () => screen.getByRole('list', { name: 'Proposed effects' });
  fireEvent.click(submit);
  expect(effects()).toHaveTextContent('"enabled": true');
  expect(effects()).not.toHaveTextContent('scoreChannel');
  fireEvent.change(moveable, { target: { value: 'false' } });
  fireEvent.click(submit);
  expect(effects()).toHaveTextContent('"enabled": false');
  fireEvent.change(moveable, { target: { value: '' } });
  fireEvent.change(constraint, { target: { value: '' } });
  fireEvent.click(submit);
  expect(effects()).toHaveTextContent('"enabled": false');
  expect(effects()).toHaveTextContent('"scoreChannel": 2');
  expect(geometry).toMatchObject({ moveable: true, constraintId: track });
  fireEvent.change(screen.getByLabelText('Load saved sprite · event.spriteId'), {
    target: { value: track },
  });
  expect(screen.getByLabelText('Left · event.spriteId')).toHaveValue(10);
  expect(screen.getByLabelText('Moveable · event.spriteId')).toHaveValue('');
  expect(screen.getByLabelText('Constraint ID · event.spriteId')).toHaveValue('');
  fireEvent.click(submit);
  expect(effects()).toHaveTextContent('"scoreChannel": 2');
});

it('binds a movement parameter from the Stage sprite picker by saved ID', () => {
  const { project, binding } = fixture();
  const graph = withStudioProject(
    setBehaviorLibrary(blankGraph('Slider'), {
      definitions: [source],
      bindings: [],
    }),
    project,
  );
  const onEditBinding = vi.fn();
  render(
    <StudioBehaviorEditor
      graph={graph}
      scope="sprite"
      targetLabel="Slider"
      bindings={[binding]}
      onSaveDefinition={vi.fn()}
      onEditBinding={onEditBinding}
    />,
  );
  const picker = screen.getByRole('combobox', { name: 'Stage sprite · track' });
  expect(picker).toHaveValue(track);
  fireEvent.change(picker, { target: { value: spriteId } });
  expect(onEditBinding).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: 'parameter',
      name: 'track',
      value: spriteId,
    }),
  );
});

it('loads a saved vector at its registration point with the reflected and skewed Stage bounds', () => {
  const { run, project } = fixture();
  project.cast[0].content = {
    kind: 'vector',
    intrinsicSize: { widthPx: 120, heightPx: 40 },
    regPoint: { x: 0, y: 0 },
    fill: { kind: 'none' },
    stroke: '#c07020',
    strokeWidthPx: 2,
    paths: [
      {
        closed: false,
        vertices: [
          { x: 0, y: 0 },
          { x: 120, y: 40 },
        ],
      },
    ],
  };
  const sprite = project.sprites.find(({ id }) => id === track)!;
  sprite.transform.flipH = true;
  sprite.transform.skewDeg = (-Math.atan2(3, 4) * 180) / Math.PI;
  render(
    <StudioBehaviorDiagnostics
      open
      definitions={[source]}
      run={run}
      project={project}
      onOpenTarget={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Use event in trial' }));
  fireEvent.change(screen.getByLabelText('Load saved sprite · track'), {
    target: { value: track },
  });
  expect(screen.getByLabelText('X · track')).toHaveValue(70);
  expect(screen.getByLabelText('Y · track')).toHaveValue(40);
  expect(screen.getByLabelText('Left · track')).toHaveValue(-50);
  expect(screen.getByLabelText('Right · track')).toHaveValue(94);
  expect(screen.getByLabelText('Top · track')).toHaveValue(40);
  expect(screen.getByLabelText('Bottom · track')).toHaveValue(72);
});

it('loads the moved corner and projected extents for an isolated constraint trial', () => {
  const { run, project } = fixture();
  const sprite = project.sprites.find(({ id }) => id === track)!;
  sprite.transform.quad = [
    { x: 0.25, y: 0.25 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: -0.5, y: 1 },
  ];
  render(
    <StudioBehaviorDiagnostics
      open
      definitions={[source]}
      run={run}
      project={project}
      onOpenTarget={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Use event in trial' }));
  fireEvent.change(screen.getByLabelText('Load saved sprite · track'), {
    target: { value: track },
  });
  expect(screen.getByLabelText('X · track')).toHaveValue(40);
  expect(screen.getByLabelText('Y · track')).toHaveValue(30);
  expect(screen.getByLabelText('Left · track')).toHaveValue(-50);
  expect(screen.getByLabelText('Right · track')).toHaveValue(130);
  fireEvent.click(screen.getByRole('button', { name: 'Run isolated trial' }));
  const effects = screen.getByRole('list', { name: 'Proposed effects' });
  expect(effects).toHaveTextContent('"x": -40');
  expect(effects).toHaveTextContent('"y": 30');
});

it('replays captured geometry, edits it independently, and can load a saved sprite layout', () => {
  const { run, project } = fixture();
  render(
    <StudioBehaviorDiagnostics
      open
      definitions={[source]}
      run={run}
      project={project}
      onOpenTarget={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByText('Sprite geometry (1)'));
  expect(screen.getByText(/Registration \(12, -3\) px/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Use event in trial' }));
  expect(screen.getByLabelText('X · track')).toHaveValue(12);
  const submit = screen.getByRole('button', { name: 'Run isolated trial' });
  fireEvent.click(submit);
  expect(screen.getByRole('list', { name: 'Proposed effects' })).toHaveTextContent('"x": -5');
  fireEvent.change(screen.getByLabelText('Left · track'), { target: { value: '-20' } });
  fireEvent.click(submit);
  expect(screen.getByRole('list', { name: 'Proposed effects' })).toHaveTextContent('"x": -20');
  expect(entry.left).toBe(-5);
  fireEvent.change(screen.getByLabelText('Parameter track'), { target: { value: spriteId } });
  expect(screen.getByLabelText('Left · track')).toHaveValue(null);
  fireEvent.click(submit);
  expect(screen.getByRole('region', { name: 'Trial result' })).toHaveTextContent(
    /no available geometry/,
  );
  fireEvent.change(screen.getByLabelText('Load saved sprite · track'), {
    target: { value: track },
  });
  expect(screen.getByLabelText('Parameter track')).toHaveValue(track);
  expect(screen.getByLabelText('Left · track')).toHaveValue(10);
  expect(screen.getByLabelText('Right · track')).toHaveValue(130);
  fireEvent.click(submit);
  expect(screen.getByRole('list', { name: 'Proposed effects' })).toHaveTextContent('"x": 10');
});
