import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { emptyStudioProject, type StudioProjectV1 } from '../src/studio/document';
import { projectStudioStageEffects } from '../src/studio/stage-projection';
import { PlayerStage } from '../src/studio/player/PlayerStage';
import {
  studioPictureTransition,
  studioTransitionLayers,
  studioTransitionOpacity,
  type StudioTransitionPoint,
} from '../src/studio/score-transitions';
import { StudioStageSprites } from '../src/studio/StudioStageSprites';

vi.mock('@xyflow/react', () => ({
  ReactFlowProvider: ({ children }: { children: ReactNode }) => children,
  ViewportPortal: ({ children }: { children: ReactNode }) => children,
  useStore: () => 1,
  useReactFlow: () => ({ screenToFlowPosition: vi.fn() }),
}));

vi.mock('../src/studio/StudioStageViewport', () => ({
  StudioStageViewport: ({ children }: { children: ReactNode }) => children,
}));

const opening = (frame: number) => ({ sceneId: 'opening', frame });
const afterward = (frame: number) => ({ sceneId: 'afterward', frame });
const points: StudioTransitionPoint[] = [
  { ...opening(12), id: 'exit', kind: 'fadeOut', durationFrames: 4 },
  { ...afterward(0), id: 'next', kind: 'fadeIn', durationFrames: 2 },
  { ...opening(2), id: 'enter', kind: 'fadeIn', durationFrames: 4 },
];

function stageProject(): StudioProjectV1 {
  const project = emptyStudioProject();
  project.scenes = [
    { id: 'opening', name: 'Opening', frameCount: 20 },
    { id: 'afterward', name: 'Afterward', frameCount: 8 },
  ];
  project.cast = [
    {
      id: 'action',
      name: 'Continue',
      content: { kind: 'button', text: 'Continue', action: { kind: 'goto', markerId: 'next' } },
    },
    { id: 'actor', name: 'Tile', content: { kind: 'shape', shape: 'rectangle' } },
  ];
  project.sprites = project.cast.map(({ id, name }, index) => ({
    id,
    name,
    castId: id,
    opacity: 0.8,
    transform: { xPx: index * 30, yPx: 0, widthPx: 40, heightPx: 30, rotationRad: 0 },
  }));
  project.transitionPoints = points;
  return project;
}

it('samples unordered fades by scene and frame with stable endpoints on scrub and revisit', () => {
  const sample = (frame: number) => studioTransitionOpacity(points, opening(frame));
  expect([1, 2, 4, 6, 11, 12, 14, 16, 19, 4].map(sample)).toEqual([
    1, 0, 0.5, 1, 1, 1, 0.5, 0, 0, 0.5,
  ]);
  expect(studioTransitionOpacity(points, afterward(1))).toBe(0.5);
  expect(studioTransitionOpacity(points, { sceneId: 'unaffected', frame: 19 })).toBe(1);
  expect(studioTransitionOpacity(undefined, opening(4))).toBe(1);
  expect(studioTransitionOpacity(points, undefined)).toBe(1);
});

it('fades the Stage layer without remounting artwork and suppresses invisible controls', () => {
  const graph = blankGraph('Faded Stage');
  const project = stageProject();
  const props = {
    graph,
    project,
    selection: '',
    interactive: false,
    choose: vi.fn(),
    move: vi.fn(),
    spriteActivationIds: new Set(['actor']),
    onActivateSprite: vi.fn(),
  };
  const { container, rerender } = render(<StudioStageSprites {...props} />);
  const artwork = container.querySelector('.studio-stage-artwork')!;
  const sprite = artwork.querySelector('[data-sprite-id="action"]')!;
  const action = screen.getByRole('button', { name: 'Continue' });
  expect(artwork).not.toHaveAttribute('style');
  expect(sprite).toHaveStyle({ opacity: '0.8' });

  rerender(<StudioStageSprites {...props} transitionOpacity={0.5} />);
  expect(artwork).toHaveStyle({ opacity: '0.5' });
  expect(sprite).toHaveStyle({ opacity: '0.8' });
  expect(screen.getByRole('button', { name: 'Continue' })).toBe(action);
  fireEvent.click(screen.getByRole('button', { name: 'Activate Tile' }));
  expect(props.onActivateSprite).toHaveBeenCalledExactlyOnceWith('actor', 'keyboard');

  rerender(<StudioStageSprites {...props} transitionOpacity={0} />);
  expect(artwork).toHaveStyle({ opacity: '0' });
  expect(artwork).toHaveAttribute('inert');
  expect(action).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Activate Tile' })).toBeNull();
  fireEvent.click(action);
  expect(props.onActivateSprite).toHaveBeenCalledOnce();

  rerender(<StudioStageSprites {...props} interactive transitionOpacity={0} />);
  expect(screen.queryByRole('button', { name: 'Select sprite Continue' })).toBeNull();
  rerender(<StudioStageSprites {...props} interactive />);
  expect(artwork).not.toHaveAttribute('inert');
  expect(screen.getByRole('button', { name: 'Select sprite Continue' })).toBeEnabled();
});

it('uses the same scene sample when a detached Player changes position', () => {
  const props = {
    graph: blankGraph('Player fade'),
    project: stageProject(),
    spriteActivationIndex: { bySprite: new Map(), scheduledSprites: new Set<string>() },
    onActivate: vi.fn(),
    enabled: true,
  };
  const { container, rerender } = render(<PlayerStage {...props} position={opening(16)} />);
  const artwork = container.querySelector('.studio-stage-artwork')!;
  expect(artwork).toHaveStyle({ opacity: '0' });
  expect(artwork).toHaveAttribute('inert');
  const muted: StudioProjectV1 = { ...props.project, disabledScoreEffects: ['transition'] };
  const preview = { preview: true, position: opening(16) };
  expect(projectStudioStageEffects(muted, preview).transitionOpacity).toBe(1);
  expect(projectStudioStageEffects(props.project, preview).transitionOpacity).toBe(0);
  rerender(<PlayerStage {...props} project={muted} position={opening(16)} />);
  expect((artwork as HTMLElement).style.opacity).toBe('');
  expect(artwork).not.toHaveAttribute('inert');
  rerender(<PlayerStage {...props} position={afterward(1)} />);
  expect(artwork).toHaveStyle({ opacity: '0.5' });
  expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
  rerender(<PlayerStage {...props} position={afterward(2)} />);
  expect((artwork as HTMLElement).style.opacity).toBe('');
  expect(artwork).not.toHaveAttribute('inert');
});

it.each([
  ['left', -50, 0],
  ['right', 50, 0],
  ['up', 0, -25],
  ['down', 0, 25],
] as const)(
  'slides both pictures %s while clipping to the selected Stage area',
  (direction, dx, dy) => {
    const point: StudioTransitionPoint = {
      ...opening(4),
      id: 'slide',
      durationFrames: 4,
      kind: 'push',
      direction,
      area: { x: 25, y: 25, width: 50, height: 50 },
    };
    const project = { transitionPoints: [point] };
    const sample = studioPictureTransition(project, opening(6))!;
    expect(sample).toMatchObject({ progress: 0.5, from: opening(3) });
    const [outside, prior, inside] = studioTransitionLayers(sample, {
      widthPx: 200,
      heightPx: 100,
    });
    expect(outside).toMatchObject({ picture: 'incoming', dx: 0, dy: 0 });
    expect(outside.regions).toHaveLength(4);
    expect(prior).toMatchObject({ picture: 'outgoing', dx, dy });
    expect(inside.picture).toBe('incoming');
    expect(inside.dx).toBeCloseTo(-dx);
    expect(inside.dy).toBeCloseTo(-dy);
    for (const layer of [prior, inside]) {
      const [region] = layer.regions;
      expect(region.width * region.height).toBe(2500);
      expect(region.x).toBeGreaterThanOrEqual(50);
      expect(region.y).toBeGreaterThanOrEqual(25);
      expect(region.x + region.width).toBeLessThanOrEqual(150);
      expect(region.y + region.height).toBeLessThanOrEqual(75);
    }
    expect(studioPictureTransition(project, opening(8))).toBeUndefined();
    expect(studioTransitionOpacity([point], opening(15))).toBe(1);
  },
);

it('keeps outgoing pictures inert and clips covered keyboard targets without replacing the live controls', () => {
  const project = stageProject();
  project.stageFrame = { widthPx: 100, heightPx: 100, background: 'transparent' };
  project.transitionPoints = [
    {
      id: 'wipe',
      ...opening(2),
      durationFrames: 4,
      kind: 'wipe',
      direction: 'left',
      from: afterward(0),
    },
  ];
  const props = {
    graph: blankGraph('Wipe'),
    project,
    spriteActivationIndex: { bySprite: new Map(), scheduledSprites: new Set<string>() },
    onActivate: vi.fn(),
    enabled: true,
  };
  const { container, rerender } = render(<PlayerStage {...props} position={opening(1)} />);
  const live = screen.getByRole('button', { name: 'Continue' });
  rerender(<PlayerStage {...props} position={opening(2)} />);
  expect(container.querySelector('[data-transition-picture="outgoing"]')).toHaveAttribute('inert');
  expect(container.querySelector('.studio-stage-artwork')).toHaveAttribute('inert');
  rerender(<PlayerStage {...props} position={opening(4)} />);
  expect(container.querySelector('.studio-stage-artwork')).not.toHaveAttribute('inert');
  expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
  rerender(<PlayerStage {...props} position={opening(5)} />);
  expect(screen.getByRole('button', { name: 'Continue' })).toBe(live);
  rerender(<PlayerStage {...props} position={opening(6)} />);
  expect(container.querySelector('[data-transition-picture]')).toBeNull();
  expect(screen.getByRole('button', { name: 'Continue' })).toBe(live);
  fireEvent.click(live);
  expect(props.onActivate).toHaveBeenCalledOnce();
});

it('replicates current field values for a partial dissolve without mounting a second editor', () => {
  const project = stageProject();
  project.stageFrame = { widthPx: 100, heightPx: 100, background: 'transparent' };
  project.cast[1].content = { kind: 'text', text: 'Original' };
  project.transitionPoints = [
    {
      id: 'mix',
      ...opening(0),
      durationFrames: 4,
      kind: 'dissolve',
      area: { x: 50, y: 0, width: 50, height: 100 },
    },
  ];
  const fields = {
    values: new Map([['actor', { spriteId: 'actor', text: 'Live value', start: 0, end: 0 }]]),
    scrollTops: new Map<string, number>(),
    editor: undefined,
    disabled: false,
    pointOnly: undefined,
    warning: '',
  };
  const { container } = render(
    <PlayerStage
      graph={blankGraph('Dissolve')}
      project={project}
      spriteActivationIndex={{ bySprite: new Map(), scheduledSprites: new Set<string>() }}
      onActivate={vi.fn()}
      enabled
      position={opening(2)}
      fields={fields}
    />,
  );
  expect(container.querySelector('[data-transition-picture="outgoing"]')).toBeNull();
  expect(screen.getAllByText('Live value')).toHaveLength(2);
  expect(container.querySelectorAll('[data-sprite-id="actor"]')).toHaveLength(1);
  expect(container.querySelector('[data-transition-picture="incoming"][inert]')).toHaveTextContent(
    'Live value',
  );
});
