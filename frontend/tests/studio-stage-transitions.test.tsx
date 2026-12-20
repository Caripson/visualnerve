import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { emptyStudioProject, type StudioProjectV1 } from '../src/studio/document';
import { projectStudioStageEffects } from '../src/studio/stage-projection';
import { PlayerStage } from '../src/studio/player/PlayerStage';
import {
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
