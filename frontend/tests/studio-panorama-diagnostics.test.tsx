import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { StudioBehaviorDiagnostics } from '../src/studio/StudioBehaviorDiagnostics';
import { panoramaTrialProject } from './studio-panorama-trial-fixture';

it('fills trial IDs and camera angles from the chosen panorama sprite', () => {
  const project = panoramaTrialProject();
  const other = structuredClone(project.cast[0]);
  if (other.content.kind !== 'panorama') throw new Error('Panorama missing');
  other.id = 'lighthouse';
  other.content.startNodeId = 2;
  other.content.nodes[1].pan = -20.25;
  project.cast.push(other);
  project.sprites.push({ ...project.sprites[0], id: 'other', name: 'Other', castId: other.id });
  const source = {
    id: 'tour',
    name: 'Tour',
    version: 4,
    source: 'on spriteHotspotClick\n  set pan of sprite event.spriteId to pan(event.spriteId)\nend',
  };
  render(
    <StudioBehaviorDiagnostics
      open
      definitions={[source]}
      project={project}
      onOpenTarget={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Handler trial' }));
  fireEvent.change(screen.getByLabelText('Trial source'), { target: { value: 'saved:tour' } });
  expect(screen.getByLabelText('Sprite ID')).toHaveValue('test-sprite');
  expect(screen.getByLabelText('Panorama node ID')).toHaveValue(1);
  fireEvent.change(screen.getByLabelText('Tick'), { target: { value: '12' } });
  fireEvent.change(screen.getByLabelText('Sprite ID'), { target: { value: 'other' } });
  expect(screen.getByLabelText('Tick')).toHaveValue(12);
  expect(screen.getByLabelText('Panorama node ID')).toHaveValue(2);
  expect(screen.getByLabelText('Destination node ID')).toHaveValue(1);
  expect(screen.getByLabelText('Hotspot ID')).toHaveValue(2);
  expect(screen.getByLabelText('Pan (°)')).toHaveValue(-20.25);
  fireEvent.click(screen.getByRole('button', { name: 'Run isolated trial' }));
  const result = screen.getByRole('region', { name: 'Trial result' });
  expect(result).toHaveTextContent('setPan');
  expect(result).toHaveTextContent('"value": -20.25');
});
