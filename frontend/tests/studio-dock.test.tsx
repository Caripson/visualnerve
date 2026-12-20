import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import {
  defaultStudioPanelLayout,
  parseStudioPanelLayout,
  StudioDock,
  type StudioPanelLayoutV1,
} from '../src/studio/StudioDock';

function Demo({
  initial = defaultStudioPanelLayout(),
  onChange,
  stageOnly = false,
  chartsOnly = false,
  desk = false,
  secondScore = false,
  castHost,
  windowHost,
  panelRequest,
  audienceSurface,
}: {
  initial?: StudioPanelLayoutV1;
  onChange: (layout: StudioPanelLayoutV1) => void;
  stageOnly?: boolean;
  chartsOnly?: boolean;
  desk?: boolean;
  secondScore?: boolean;
  castHost?: HTMLElement | null;
  windowHost?: HTMLElement | null;
  panelRequest?: { id: 'inspector' | 'code' | 'score' | 'paint' };
  audienceSurface?: 'charts' | 'stage';
}) {
  const [layout, setLayout] = useState(initial);
  return (
    <StudioDock
      layout={layout}
      onChange={(next) => {
        onChange(next);
        setLayout(next);
      }}
      charts={desk ? <input aria-label="Chart selection" defaultValue="Chart A" /> : undefined}
      stage={<input aria-label="Stage selection" defaultValue="Node A" />}
      panels={{
        cast: <input aria-label="Cast search" defaultValue="" />,
        inspector: <p>Inspector content</p>,
        score: <p>Score content</p>,
        score2: secondScore ? <input aria-label="Score 2 zoom" /> : undefined,
        code: desk ? <input aria-label="Code draft" /> : undefined,
        paint: desk ? <input aria-label="Paint draft" /> : undefined,
      }}
      castHost={castHost}
      windowHost={windowHost}
      panelRequest={panelRequest}
      audienceSurface={audienceSurface}
      stageOnly={stageOnly}
      chartsOnly={chartsOnly}
    />
  );
}

it('round trips known preferences and falls back from unknown or invalid layouts', () => {
  const saved = defaultStudioPanelLayout();
  saved.panels.cast.placement = 'floating';
  saved.panels.cast.floating.x = 3000;
  saved.panels.inspector.open = false;
  saved.panels.code.open = true;
  saved.stageOpen = false;
  expect(parseStudioPanelLayout(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  const { cast, inspector, score } = saved.panels;
  expect(parseStudioPanelLayout({ schemaVersion: 1, panels: { cast, inspector, score } })).toEqual({
    ...saved,
    stageOpen: true,
    panels: { ...saved.panels, code: defaultStudioPanelLayout().panels.code },
  });
  expect(parseStudioPanelLayout({ ...saved, schemaVersion: 8 })).toEqual(
    defaultStudioPanelLayout(),
  );
  expect(parseStudioPanelLayout({ schemaVersion: 1, panels: [] })).toEqual(
    defaultStudioPanelLayout(),
  );
  expect(parseStudioPanelLayout({ ...saved, chartsOpen: false }).chartsOpen).toBe(true);
  saved.panels.cast.floating.width = -10;
  expect(parseStudioPanelLayout(saved)).toEqual(defaultStudioPanelLayout());
});

it('round trips Top and custom panel order alongside older layout preferences', () => {
  const layout = defaultStudioPanelLayout();
  layout.panels.code.placement = 'top';
  layout.order = [
    'code',
    'paint',
    'score',
    'diagnostics',
    'cast',
    'score2',
    'inspector',
    'vector',
    'control',
    'message',
  ];
  expect(parseStudioPanelLayout(JSON.parse(JSON.stringify(layout)))).toEqual(layout);
  const repeated = ['code', 'score', 'cast', 'cast'];
  expect(parseStudioPanelLayout({ ...layout, order: repeated }).order).toBeUndefined();
  expect(parseStudioPanelLayout(defaultStudioPanelLayout()).order).toBeUndefined();
});

it('keeps damaged group names from hiding panels or colliding in Window', () => {
  const groups = [
    { panels: ['score', 'code'], active: 'code', name: '  Scripts ', closed: true },
    { panels: ['inspector', 'cast'], active: 'cast', name: 'scripts', closed: true },
    { panels: ['vector', 'paint'], active: 'paint', name: 'a'.repeat(49), closed: true },
    { panels: ['control', 'diagnostics'], active: 'control', name: 'a\nb', closed: true },
  ];
  const layout = parseStudioPanelLayout({
    ...defaultStudioPanelLayout(),
    tabGroups: groups,
    stageControls: 'true',
  });
  expect(layout.tabGroups).toEqual([
    { ...groups[0], name: 'Scripts' },
    ...groups.slice(1).map(({ panels, active }) => ({ panels, active })),
  ]);
  expect(layout.stageControls).toBeUndefined();
});

it('round trips independent floating positions and retains the existing dock layout', () => {
  const docked: StudioPanelLayoutV1 = {
    ...defaultStudioPanelLayout(),
    surfaceLayout: { stagePlacement: 'bottom', stageSize: 45 },
    stageToolsVisible: false,
  };
  const floating = {
    ...docked,
    floatingSurfaces: {
      stage: { x: 26.5, y: 80, width: 420, height: 310 },
      charts: { x: -18, y: 0, width: 610, height: 465 },
    },
  };
  expect(parseStudioPanelLayout(JSON.parse(JSON.stringify(docked)))).toEqual(docked);
  expect(parseStudioPanelLayout(JSON.parse(JSON.stringify(floating)))).toEqual(floating);
});

it('retains the saved foreground only for a surface with a valid floating position', () => {
  const layout = defaultStudioPanelLayout();
  const charts = { x: 32, y: 40, width: 420, height: 310 };
  const foreground = {
    ...layout,
    floatingSurfaces: { charts },
    floatingSurfaceFront: 'charts',
  };
  expect(parseStudioPanelLayout(JSON.parse(JSON.stringify(foreground)))).toEqual(foreground);
  expect(parseStudioPanelLayout({ ...foreground, chartsOpen: false })).toEqual({
    ...foreground,
    chartsOpen: false,
  });
  for (const candidate of ['inspector', 'stage', {}, null])
    expect(parseStudioPanelLayout({ ...foreground, floatingSurfaceFront: candidate })).toEqual({
      ...layout,
      floatingSurfaces: { charts },
    });
  expect(
    parseStudioPanelLayout({
      ...foreground,
      floatingSurfaces: { charts: { ...charts, width: 0 } },
    }),
  ).toEqual(layout);
});

it('saves explicit floating foreground without saving which window takes focus', () => {
  const layout = defaultStudioPanelLayout();
  layout.floatingSurfaces = {
    stage: { x: 180, y: 64, width: 460, height: 330 },
    charts: { x: 32, y: 40, width: 420, height: 310 },
  };
  layout.panels.inspector.placement = 'floating';
  const onChange = vi.fn();
  const { container } = render(<Demo desk initial={layout} onChange={onChange} />);
  const charts = container.querySelector('.studio-dock-charts');
  const stage = container.querySelector('.studio-dock-stage');
  const window = screen.getByRole('button', { name: 'Window' });

  fireEvent.click(window);
  fireEvent.click(screen.getByText('Arrange surfaces', { selector: 'summary' }));
  fireEvent.click(screen.getByRole('button', { name: 'Bring Charts to front' }));
  expect(onChange).toHaveBeenLastCalledWith({ ...layout, floatingSurfaceFront: 'charts' });
  expect(charts).toHaveAttribute('data-floating-raised', 'true');
  expect(window).toHaveFocus();

  fireEvent.focus(screen.getByRole('textbox', { name: 'Stage selection' }));
  expect(stage).toHaveAttribute('data-floating-raised', 'true');
  expect(charts).not.toHaveAttribute('data-floating-raised');
  expect(onChange).toHaveBeenCalledTimes(1);

  fireEvent.click(window);
  fireEvent.click(screen.getByRole('button', { name: 'Close Stage' }));
  expect(charts).toHaveAttribute('data-floating-raised', 'true');
  expect(onChange).toHaveBeenLastCalledWith({
    ...layout,
    floatingSurfaceFront: 'charts',
    stageOpen: false,
  });

  fireEvent.click(window);
  fireEvent.click(screen.getByText('Arrange panels', { selector: 'summary' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Panel to arrange' }), {
    target: { value: 'inspector' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Bring panel to front' }));
  expect(onChange).toHaveBeenLastCalledWith({ ...layout, stageOpen: false });
  expect(charts).not.toHaveAttribute('data-floating-raised');
  expect(window).toHaveFocus();

  fireEvent.click(window);
  fireEvent.click(screen.getByRole('button', { name: 'Bring Charts to front' }));
  fireEvent.keyDown(screen.getByRole('button', { name: 'Move Charts panel' }), {
    key: 'ArrowLeft',
    altKey: true,
  });
  expect(onChange.mock.lastCall?.[0].floatingSurfaceFront).toBeUndefined();
  expect(charts).toHaveAttribute('data-surface-placement', 'left');
});

it.each([
  ['infinite x', { x: Infinity }],
  ['NaN y', { y: NaN }],
  ['string y', { y: '40' }],
  ['zero width', { width: 0 }],
  ['infinite width', { width: Infinity }],
  ['negative height', { height: -30 }],
  ['missing height', { height: undefined }],
  ['invalid centering', { centered: 'true' }],
] as const)('discards a floating rectangle with %s and retains the other surface', (_, invalid) => {
  const layout = defaultStudioPanelLayout();
  const stage = { x: 32, y: 40, width: 420, height: 310 };
  const charts = { x: 500, y: 60, width: 610, height: 465 };
  expect(
    parseStudioPanelLayout({
      ...layout,
      floatingSurfaces: { stage: { ...stage, ...invalid }, charts, score: charts },
    }),
  ).toEqual({ ...layout, floatingSurfaces: { charts } });
  expect(
    parseStudioPanelLayout({
      ...layout,
      floatingSurfaces: { stage, charts: { ...charts, ...invalid }, score: stage },
    }),
  ).toEqual({ ...layout, floatingSurfaces: { stage } });
});

it('preserves panel order and grouping from before Behavior diagnostics was added', () => {
  const { cast, inspector, score, code } = defaultStudioPanelLayout().panels;
  const tabGroups = [{ panels: ['code', 'inspector'], active: 'code' }];
  const remembered = parseStudioPanelLayout({
    schemaVersion: 1,
    panels: { cast, inspector, score, code },
    order: ['code', 'score', 'cast', 'inspector'],
    tabGroups,
  });
  expect(remembered.order).toEqual([
    'code',
    'score',
    'cast',
    'inspector',
    'diagnostics',
    'paint',
    'vector',
    'score2',
    'control',
    'message',
  ]);
  expect(remembered.tabGroups).toEqual(tabGroups);
  expect(remembered.panels.diagnostics.open).toBe(false);
  expect(remembered.panels.paint.open).toBe(false);
  expect(remembered.panels.vector.open).toBe(false);
  expect(remembered.panels.score2.open).toBe(false);
  expect(remembered.panels.control.open).toBe(false);
  expect(
    parseStudioPanelLayout({
      schemaVersion: 1,
      panels: { cast, inspector, score },
      order: ['score', 'cast', 'inspector'],
    }).order,
  ).toEqual([
    'score',
    'cast',
    'inspector',
    'code',
    'diagnostics',
    'paint',
    'vector',
    'score2',
    'control',
    'message',
  ]);
});

it('puts Score below Charts and stacks Stage above Inspector in an independent column', () => {
  const { container } = render(<Demo desk onChange={vi.fn()} />);
  const charts = container.querySelector('.studio-dock-charts');
  const stage = container.querySelector('.studio-dock-stage');
  const inspector = screen.getByRole('region', { name: 'Inspector panel' });
  const score = screen.getByRole('region', { name: 'Score panel' });
  expect(charts).toHaveStyle({ gridColumn: '2', gridRow: '1' });
  expect(score).toHaveStyle({ gridColumn: '2', gridRow: '2' });
  expect(stage).toHaveStyle({ gridColumn: '3', gridRow: '1 / -1', height: '307px' });
  expect(inspector).toHaveStyle({ gridColumn: '3', gridRow: '1 / -1', marginTop: '307px' });
});

it('gives the main canvas to Stage when Charts closes and recovers Charts if Stage closes', () => {
  const onChange = vi.fn();
  const { container, rerender } = render(<Demo desk onChange={onChange} />);
  const charts = container.querySelector('.studio-dock-charts');
  const stage = container.querySelector('.studio-dock-stage');
  const score = screen.getByRole('region', { name: 'Score panel' });
  const chartSelection = screen.getByLabelText('Chart selection');
  fireEvent.change(chartSelection, { target: { value: 'Chosen chart' } });

  fireEvent.click(screen.getByRole('button', { name: 'Window' }));
  fireEvent.click(screen.getByRole('button', { name: 'Close Charts' }));
  expect(onChange.mock.lastCall?.[0]).toMatchObject({ chartsOpen: false, stageOpen: true });
  expect(charts).toHaveAttribute('inert');
  expect(stage).not.toHaveAttribute('inert');
  expect(stage).toHaveStyle({ gridColumn: '2', gridRow: '1' });
  expect(score).toHaveStyle({ gridColumn: '2', gridRow: '2' });

  rerender(<Demo desk chartsOnly onChange={onChange} />);
  expect(charts).not.toHaveAttribute('inert');
  expect(charts).toHaveStyle({ gridColumn: '1', gridRow: '1' });
  expect(stage).toHaveAttribute('inert');
  expect(chartSelection).toHaveValue('Chosen chart');
  rerender(<Demo desk onChange={onChange} />);
  expect(charts).toHaveAttribute('inert');

  fireEvent.click(screen.getByRole('button', { name: 'Window' }));
  fireEvent.click(screen.getByRole('button', { name: 'Close Stage' }));
  expect(onChange.mock.lastCall?.[0]).toMatchObject({ chartsOpen: true, stageOpen: false });
  expect(stage).toHaveAttribute('inert');
  expect(charts).not.toHaveAttribute('inert');
  expect(chartSelection).toHaveValue('Chosen chart');
  expect(score).toBeVisible();
});

it.each(['Stage', 'Charts'] as const)(
  'maximizes %s inside Studio and restores both floating windows with Escape',
  async (name) => {
    const onChange = vi.fn();
    const initial: StudioPanelLayoutV1 = {
      ...defaultStudioPanelLayout(),
      surfaceLayout: { stagePlacement: 'bottom', stageSize: 45 },
      floatingSurfaces: {
        stage: { x: 470, y: 80, width: 420, height: 310 },
        charts: { x: 32, y: 40, width: 600, height: 450 },
      },
    };
    const { container } = render(<Demo desk initial={initial} onChange={onChange} />);
    const stage = container.querySelector<HTMLElement>('.studio-dock-stage')!;
    const charts = container.querySelector<HTMLElement>('.studio-dock-charts')!;
    const [expanded, covered] = name === 'Stage' ? [stage, charts] : [charts, stage];
    const stageInput = screen.getByLabelText('Stage selection');
    const chartInput = screen.getByLabelText('Chart selection');
    fireEvent.change(stageInput, { target: { value: 'Stage draft' } });
    fireEvent.change(chartInput, { target: { value: 'Chart draft' } });
    const originalGeometry = [stage.style.cssText, charts.style.cssText];

    const maximizeLabel = `Maximize ${name} panel`;
    const maximize = screen.getByRole('button', { name: maximizeLabel });
    maximize.focus();
    fireEvent.click(maximize);
    expect(expanded).toHaveAttribute('data-expanded', 'true');
    expect(covered).toHaveAttribute('inert');
    expect(screen.getByText('Score content')).not.toBeVisible();

    const restore = screen.getByRole('button', { name: `Restore ${name} panel` });
    fireEvent.keyDown(restore, { key: 'Escape' });
    await waitFor(() => expect(screen.getByRole('button', { name: maximizeLabel })).toHaveFocus());
    expect(expanded).not.toHaveAttribute('data-expanded', 'true');
    expect(covered).not.toHaveAttribute('inert');
    expect([stage.style.cssText, charts.style.cssText]).toEqual(originalGeometry);
    expect(screen.getByLabelText('Stage selection')).toBe(stageInput);
    expect(screen.getByLabelText('Chart selection')).toBe(chartInput);
    expect(stageInput).toHaveValue('Stage draft');
    expect(chartInput).toHaveValue('Chart draft');
    expect(screen.getByText('Score content')).toBeVisible();
    expect(onChange).not.toHaveBeenCalled();
  },
);

it('returns focus to Window after restoring a surface maximized from Arrange surfaces', async () => {
  const onChange = vi.fn();
  render(<Demo desk onChange={onChange} />);
  const windowButton = screen.getByRole('button', { name: 'Window' });
  fireEvent.click(windowButton);
  fireEvent.click(screen.getByText('Arrange surfaces', { selector: 'summary' }));
  const maximize = screen.getByRole('button', { name: 'Maximize Stage' });
  maximize.focus();
  fireEvent.click(maximize);

  const restore = screen.getByRole('button', { name: 'Restore Stage panel' });
  fireEvent.click(restore);
  await waitFor(() => expect(windowButton).toHaveFocus());
  expect(windowButton).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByRole('button', { name: 'Maximize Stage panel' })).toBeVisible();
  expect(onChange).not.toHaveBeenCalled();
});

it('reveals a saved-closed Explain surface through utility and surface maximization', () => {
  const onChange = vi.fn();
  const initial = { ...defaultStudioPanelLayout(), chartsOpen: false };
  const { container, rerender } = render(<Demo desk initial={initial} onChange={onChange} />);
  const charts = container.querySelector('.studio-dock-charts');
  const stage = container.querySelector('.studio-dock-stage');
  const score = screen.getByRole('region', { name: 'Score panel' });
  const stageInput = screen.getByLabelText('Stage selection');
  fireEvent.change(stageInput, { target: { value: 'Draft before Explain' } });
  expect(charts).toHaveAttribute('inert');

  fireEvent.click(screen.getByRole('button', { name: 'Maximize Score panel' }));
  expect(score).toHaveAttribute('data-expanded', 'true');
  rerender(<Demo desk audienceSurface="charts" initial={initial} onChange={onChange} />);
  expect(charts).toHaveAttribute('data-audience-target', 'true');
  expect(charts).not.toHaveAttribute('inert');
  expect(stage).not.toHaveAttribute('inert');
  expect(score).toHaveAttribute('data-expanded', 'false');
  expect(screen.getByLabelText('Stage selection')).toBe(stageInput);
  expect(stageInput).toHaveValue('Draft before Explain');
  rerender(<Demo desk initial={initial} onChange={onChange} />);
  expect(score).toHaveAttribute('data-expanded', 'true');
  expect(charts).toHaveAttribute('inert');

  fireEvent.click(screen.getByRole('button', { name: 'Restore Score panel' }));
  fireEvent.click(screen.getByRole('button', { name: 'Maximize Stage panel' }));
  expect(stage).toHaveAttribute('data-expanded', 'true');
  rerender(<Demo desk audienceSurface="charts" initial={initial} onChange={onChange} />);
  expect(charts).not.toHaveAttribute('inert');
  expect(stage).toHaveAttribute('data-expanded', 'false');
  rerender(<Demo desk initial={initial} onChange={onChange} />);
  expect(stage).toHaveAttribute('data-expanded', 'true');
  expect(charts).toHaveAttribute('inert');
  expect(onChange).not.toHaveBeenCalled();
});

it('restores floating panes after keeping both desktop surfaces visible for Explain', () => {
  const onChange = vi.fn();
  const initial: StudioPanelLayoutV1 = {
    ...defaultStudioPanelLayout(),
    floatingSurfaces: {
      stage: { x: 470, y: 80, width: 420, height: 310 },
      charts: { x: 32, y: 40, width: 600, height: 450 },
    },
  };
  const { container, rerender } = render(<Demo desk initial={initial} onChange={onChange} />);
  const stage = container.querySelector<HTMLElement>('.studio-dock-stage')!;
  const charts = container.querySelector<HTMLElement>('.studio-dock-charts')!;
  const geometry = () =>
    [stage, charts].map(({ style: { left, top, width, height } }) => ({
      left,
      top,
      width,
      height,
    }));
  const originalGeometry = geometry();
  rerender(<Demo desk audienceSurface="stage" initial={initial} onChange={onChange} />);
  expect(stage).toHaveAttribute('data-audience-target', 'true');
  expect(stage).not.toHaveAttribute('inert');
  expect(charts).not.toHaveAttribute('inert');
  expect(stage).not.toHaveAttribute('data-surface-placement', 'floating');
  expect(charts).not.toHaveAttribute('data-surface-placement', 'floating');
  rerender(<Demo desk initial={initial} onChange={onChange} />);
  expect(stage).toHaveAttribute('data-surface-placement', 'floating');
  expect(charts).toHaveAttribute('data-surface-placement', 'floating');
  expect(geometry()).toEqual(originalGeometry);
  expect(onChange).not.toHaveBeenCalled();
});

it('gives Explain a horizontal split in a wide workspace too short for stacking', () => {
  const dimensions = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue(DOMRect.fromRect({ width: 1024, height: 170 }));
  try {
    const onChange = vi.fn();
    const initial: StudioPanelLayoutV1 = {
      ...defaultStudioPanelLayout(),
      stageOpen: false,
      surfaceLayout: { stagePlacement: 'top', stageSize: 45 },
    };
    const { container, rerender } = render(<Demo desk initial={initial} onChange={onChange} />);
    const stage = container.querySelector('.studio-dock-stage');
    const charts = container.querySelector('.studio-dock-charts');
    expect(stage).toHaveAttribute('inert');

    rerender(<Demo desk audienceSurface="stage" initial={initial} onChange={onChange} />);
    expect(stage).not.toHaveAttribute('inert');
    expect(charts).not.toHaveAttribute('inert');
    expect(screen.getByRole('separator', { name: 'Resize Stage and Charts' })).toHaveAttribute(
      'aria-orientation',
      'vertical',
    );

    rerender(<Demo desk initial={initial} onChange={onChange} />);
    expect(stage).toHaveAttribute('inert');
    expect(charts).not.toHaveAttribute('inert');
    expect(onChange).not.toHaveBeenCalled();
  } finally {
    dimensions.mockRestore();
  }
});

it('restores the compact panel and Stage choice after temporary Explain step switches', () => {
  const dimensions = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue(DOMRect.fromRect({ width: 600, height: 450 }));
  try {
    const onChange = vi.fn();
    const { container, rerender } = render(<Demo desk onChange={onChange} />);
    const stage = container.querySelector('.studio-dock-stage');
    const charts = container.querySelector('.studio-dock-charts');
    fireEvent.click(screen.getByRole('button', { name: /^Stage$/ }));
    expect(stage).not.toHaveAttribute('inert');
    fireEvent.click(screen.getByRole('button', { name: /^Window$/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Open Score$/ }));
    expect(screen.getByRole('region', { name: 'Score panel' })).toBeVisible();

    rerender(<Demo desk audienceSurface="stage" onChange={onChange} />);
    expect(stage).not.toHaveAttribute('inert');
    expect(charts).toHaveAttribute('inert');
    expect(screen.queryByRole('region', { name: 'Score panel' })).not.toBeInTheDocument();
    rerender(<Demo desk audienceSurface="charts" onChange={onChange} />);
    expect(charts).not.toHaveAttribute('inert');
    expect(stage).toHaveAttribute('inert');

    rerender(<Demo desk onChange={onChange} />);
    expect(screen.getByRole('region', { name: 'Score panel' })).toBeVisible();
    fireEvent.keyDown(screen.getByRole('region', { name: 'Score panel' }), { key: 'Escape' });
    expect(stage).not.toHaveAttribute('inert');
    expect(charts).toHaveAttribute('inert');
    expect(onChange).not.toHaveBeenCalled();
  } finally {
    dimensions.mockRestore();
  }
});

it('restores focus to a utility panel’s maximize button and keeps its floating layout', async () => {
  const onChange = vi.fn();
  const initial = defaultStudioPanelLayout();
  initial.panels.code.open = true;
  initial.panels.code.placement = 'floating';
  const { container } = render(<Demo desk initial={initial} onChange={onChange} />);
  const code = screen.getByRole('region', { name: 'Code panel' });
  const editor = within(code).getByRole('textbox', { name: 'Code draft' });
  const maximize = within(code).getByRole('button', { name: 'Maximize Code panel' });
  const geometry = () => ({
    left: code.style.left,
    top: code.style.top,
    width: code.style.width,
    height: code.style.height,
  });
  const originalGeometry = geometry();
  fireEvent.change(editor, { target: { value: 'Keep this draft' } });

  maximize.focus();
  fireEvent.click(maximize);
  const restore = within(code).getByRole('button', { name: 'Restore Code panel' });
  expect(restore).toHaveFocus();
  expect(code).toHaveAttribute('data-expanded', 'true');
  expect(container.querySelector('.studio-dock-charts')).toHaveAttribute('inert');
  fireEvent.keyDown(restore, { key: 'Escape' });

  await waitFor(() => expect(maximize).toHaveFocus());
  expect(code).toHaveAttribute('data-expanded', 'false');
  expect(code).toHaveAttribute('data-dock', 'floating');
  expect(geometry()).toEqual(originalGeometry);
  expect(within(code).getByRole('textbox', { name: 'Code draft' })).toBe(editor);
  expect(editor).toHaveValue('Keep this draft');
  expect(container.querySelector('.studio-dock-charts')).not.toHaveAttribute('inert');
  expect(onChange).not.toHaveBeenCalled();
});

it('moves Cast between the left workspace and the dock while preserving its DOM and input', () => {
  const castHost = document.createElement('div');
  document.body.appendChild(castHost);
  const onChange = vi.fn();
  const { rerender, unmount } = render(<Demo desk castHost={castHost} onChange={onChange} />);
  const cast = within(castHost).getByRole('region', { name: 'Cast panel' });
  const search = within(cast).getByRole('textbox', { name: 'Cast search' });
  const placement = within(cast).getByRole('combobox', { name: 'Dock Cast panel' });
  expect(cast).toHaveAttribute('data-inline', 'true');
  expect(within(cast).queryByRole('separator')).not.toBeInTheDocument();
  fireEvent.change(search, { target: { value: 'blueprint' } });
  placement.focus();
  fireEvent.change(placement, { target: { value: 'floating' } });
  expect(castHost).not.toContainElement(cast);
  expect(cast).toHaveAttribute('data-dock', 'floating');
  expect(placement).toHaveFocus();
  fireEvent.change(placement, { target: { value: 'left' } });
  expect(castHost).toContainElement(cast);
  expect(placement).toHaveFocus();

  rerender(<Demo desk castHost={null} onChange={onChange} />);
  expect(castHost).not.toContainElement(cast);
  expect(cast).toHaveAttribute('data-inline', 'false');
  expect(placement).toHaveFocus();
  expect(search).toHaveValue('blueprint');
  rerender(<Demo desk castHost={castHost} onChange={onChange} />);
  expect(castHost).toContainElement(cast);
  unmount();
  expect(castHost).toBeEmptyDOMElement();
  castHost.remove();
});

it('hosts a single Window picker at the top and moves it back with its state and focus', () => {
  const header = document.createElement('header');
  document.body.appendChild(header);
  const props = { desk: true, onChange: vi.fn() };
  const { rerender, unmount } = render(<Demo {...props} windowHost={header} />);

  const picker = within(header).getByRole('button', { name: 'Window' });
  expect(screen.getAllByRole('button', { name: 'Window' })).toEqual([picker]);
  expect(screen.queryByRole('navigation', { name: 'Studio panels' })).not.toBeInTheDocument();
  fireEvent.click(picker);
  const openCode = within(header).getByRole('button', { name: 'Open Code' });
  expect(within(header).getByRole('button', { name: 'Open Paint' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  openCode.focus();
  rerender(<Demo {...props} windowHost={null} />);
  expect(
    within(screen.getByRole('navigation', { name: 'Studio panels' })).getByRole('button', {
      name: 'Window',
    }),
  ).toBe(picker);
  expect(picker).toHaveAttribute('aria-expanded', 'true');
  expect(openCode).toHaveFocus();

  fireEvent.keyDown(openCode, { key: 'Escape' });
  expect(picker).toHaveFocus();
  expect(picker).toHaveAttribute('aria-expanded', 'false');
  rerender(<Demo {...props} windowHost={header} />);
  expect(within(header).getByRole('button', { name: 'Window' })).toBe(picker);
  expect(picker).toHaveFocus();
  unmount();
  expect(header).toBeEmptyDOMElement();
  header.remove();
});

it('keeps Paint mounted when floating, moving, resizing, docking and hiding it', () => {
  const initial = defaultStudioPanelLayout();
  initial.panels.code.open = true;
  initial.panels.code.placement = 'floating';
  const props = { desk: true, initial, onChange: vi.fn() };
  const { rerender } = render(<Demo {...props} />);
  const openPaint = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Window' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open Paint' }));
  };
  expect(screen.queryByRole('region', { name: 'Paint panel' })).not.toBeInTheDocument();
  openPaint();
  const paint = screen.getByRole('region', { name: 'Paint panel' });
  const code = screen.getByRole('region', { name: 'Code panel' });
  const draft = within(paint).getByRole('textbox', { name: 'Paint draft' });
  fireEvent.change(draft, { target: { value: 'Unsaved artwork' } });
  expect(paint).toHaveAttribute('data-dock', 'floating');
  expect(paint).toHaveStyle({ left: '182px', top: '70px', width: '660px', height: '500px' });
  fireEvent.focus(code);
  expect(Number(code.style.zIndex)).toBeGreaterThan(Number(paint.style.zIndex));
  rerender(<Demo {...props} panelRequest={{ id: 'paint' }} />);
  expect(paint).toHaveFocus();
  expect(Number(paint.style.zIndex)).toBeGreaterThan(Number(code.style.zIndex));
  const grip = within(paint).getByRole('button', { name: 'Move floating Paint panel' });
  fireEvent.keyDown(grip, { key: 'ArrowRight' });
  fireEvent.keyDown(within(paint).getByRole('button', { name: 'Resize floating Paint panel' }), {
    key: 'ArrowDown',
  });
  expect(props.onChange.mock.lastCall?.[0].panels.paint.floating).toEqual({
    x: 192,
    y: 70,
    width: 660,
    height: 510,
  });
  fireEvent.keyDown(grip, { key: 'ArrowLeft', altKey: true });
  expect(paint).toHaveAttribute('data-dock', 'left');
  fireEvent.click(within(paint).getByRole('button', { name: 'Close Paint panel' }));
  expect(draft).not.toBeVisible();
  openPaint();
  expect(paint).toHaveAttribute('data-dock', 'left');
  fireEvent.keyDown(within(paint).getByRole('button', { name: 'Move Paint panel' }), {
    key: 'f',
    altKey: true,
  });
  expect(paint).toHaveStyle({ left: '192px', top: '70px', height: '510px' });
  expect(within(paint).getByRole('textbox', { name: 'Paint draft' })).toBe(draft);
  expect(draft).toHaveValue('Unsaved artwork');
});

it('brings back a Paint draft in a folded tab group on request', () => {
  const initial = defaultStudioPanelLayout();
  initial.panels.paint.open = true;
  initial.panels.code.open = true;
  initial.tabGroups = [{ panels: ['paint', 'code'], active: 'paint' }];
  const props = { desk: true, initial: parseStudioPanelLayout(initial), onChange: vi.fn() };
  const { rerender } = render(<Demo {...props} />);
  const draft = screen.getByRole('textbox', { name: 'Paint draft' });
  fireEvent.change(draft, { target: { value: 'Keep the bitmap' } });
  fireEvent.click(screen.getByRole('tab', { name: 'Code' }));
  fireEvent.click(screen.getByRole('button', { name: 'Fold tab group' }));
  expect(draft).not.toBeVisible();
  rerender(<Demo {...props} panelRequest={{ id: 'paint' }} />);
  expect(screen.getByRole('region', { name: 'Paint panel' })).toHaveFocus();
  expect(screen.getByRole('textbox', { name: 'Paint draft' })).toBe(draft);
  expect(draft).toHaveValue('Keep the bitmap');
});

it('reveals an already-open requested panel in compact mode and keeps its current contents', () => {
  const measured = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue({ width: 650, height: 600 } as DOMRect);
  try {
    const initial = defaultStudioPanelLayout();
    initial.panels.code.open = true;
    const props = { desk: true, initial, onChange: vi.fn() };
    const request = { id: 'code' } as const;
    const { rerender } = render(<Demo {...props} />);
    const editor = screen.getByLabelText('Code draft');
    expect(editor).not.toBeVisible();
    rerender(<Demo {...props} panelRequest={request} />);
    const code = screen.getByRole('region', { name: 'Code panel' });
    expect(code).toBeVisible();
    expect(code).toHaveFocus();
    expect(screen.getByLabelText('Code draft')).toBe(editor);
    fireEvent.change(editor, { target: { value: 'Draft persists' } });

    rerender(<Demo {...props} panelRequest={{ id: 'score' }} />);
    expect(screen.getByRole('region', { name: 'Score panel' })).toHaveFocus();
    expect(code).not.toBeVisible();
    rerender(<Demo {...props} panelRequest={{ id: 'code' }} />);
    expect(code).toHaveFocus();
    expect(editor).toHaveValue('Draft persists');
    expect(props.onChange).not.toHaveBeenCalled();
  } finally {
    measured.mockRestore();
  }
});

it('brings a requested editor forward from behind a desktop panel overlay', () => {
  const initial = defaultStudioPanelLayout();
  initial.panels.code.open = true;
  const props = { desk: true, initial, onChange: vi.fn() };
  const { rerender } = render(<Demo {...props} />);
  const editor = screen.getByLabelText('Code draft');
  fireEvent.click(screen.getByRole('button', { name: 'Maximize Inspector panel' }));
  expect(editor).not.toBeVisible();
  rerender(<Demo {...props} panelRequest={{ id: 'code' }} />);
  expect(screen.getByRole('region', { name: 'Code panel' })).toHaveFocus();
  expect(screen.getByLabelText('Code draft')).toBe(editor);
  expect(screen.getByRole('region', { name: 'Inspector panel' })).toBeVisible();
  expect(props.onChange).not.toHaveBeenCalled();
});

it('toggles independent windows and preserves Stage and Code through visibility transitions', () => {
  const onChange = vi.fn();
  const { container, rerender } = render(<Demo desk onChange={onChange} />);
  const stage = container.querySelector('.studio-dock-stage');
  const score = screen.getByRole('region', { name: 'Score panel' });
  const invoke = (name: string) => {
    const windowButton = screen.getByRole('button', { name: 'Window' });
    fireEvent.click(windowButton);
    fireEvent.click(screen.getByRole('button', { name }));
    expect(windowButton).toHaveFocus();
    expect(windowButton).toHaveAttribute('aria-expanded', 'false');
  };
  expect(stage).not.toHaveAttribute('inert');
  expect(screen.queryByRole('button', { name: 'Open Code' })).not.toBeInTheDocument();
  invoke('Open Code');
  const code = screen.getByRole('region', { name: 'Code panel' });
  const draft = within(code).getByRole('textbox', { name: 'Code draft' });
  fireEvent.change(draft, { target: { value: 'a draft' } });
  expect(score).toBeVisible();
  invoke('Close Stage');
  expect(onChange.mock.lastCall?.[0].stageOpen).toBe(false);
  expect(stage).toHaveAttribute('inert');
  expect(score).toBeVisible();
  expect(code).toBeVisible();

  rerender(<Demo desk stageOnly onChange={onChange} />);
  expect(stage).not.toHaveAttribute('inert');
  expect(code).not.toBeVisible();
  rerender(<Demo desk onChange={onChange} />);
  expect(stage).toHaveAttribute('inert');
  invoke('Close Code');
  expect(code).not.toBeVisible();
  invoke('Open Code');
  expect(draft).toHaveValue('a draft');
  invoke('Open Stage');
  expect(stage).not.toHaveAttribute('inert');
  expect(draft).toBeVisible();
  expect(score).toBeVisible();

  rerender(<Demo desk chartsOnly onChange={onChange} />);
  expect(stage).toHaveAttribute('inert');
  expect(screen.queryByRole('button', { name: 'Window' })).not.toBeInTheDocument();
  expect(score).not.toBeVisible();
  expect(screen.getByLabelText('Chart selection')).toBeVisible();
  rerender(<Demo desk onChange={onChange} />);
  expect(stage).not.toHaveAttribute('inert');
  expect(score).toBeVisible();

  const returnedWindow = screen.getByRole('button', { name: 'Window' });
  fireEvent.click(returnedWindow);
  const closeStage = screen.getByRole('button', { name: 'Close Stage' });
  closeStage.focus();
  fireEvent.keyDown(closeStage, { key: 'Escape' });
  expect(returnedWindow).toHaveFocus();
  expect(returnedWindow).toHaveAttribute('aria-expanded', 'false');
});

it('defaults to Charts in a compact desk and keeps mounted surfaces when switching', () => {
  const dimensions = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue(DOMRect.fromRect({ width: 600, height: 450 }));
  try {
    const { container } = render(<Demo desk onChange={vi.fn()} />);
    const charts = container.querySelector('.studio-dock-charts');
    const stage = container.querySelector('.studio-dock-stage');
    const chartSelection = screen.getByLabelText('Chart selection');
    const stageSelection = screen.getByLabelText('Stage selection');
    expect(charts).not.toHaveAttribute('inert');
    expect(stage).toHaveAttribute('inert');
    fireEvent.click(screen.getByRole('button', { name: 'Window' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open Stage' }));
    fireEvent.change(stageSelection, { target: { value: 'Node B' } });
    expect(charts).toHaveAttribute('inert');
    expect(stage).not.toHaveAttribute('inert');
    fireEvent.click(screen.getByRole('button', { name: 'Window' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open Score' }));
    expect(stage).toHaveAttribute('inert');
    expect(screen.getByRole('region', { name: 'Score panel' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /^Charts$/ }));
    expect(screen.queryByRole('region', { name: 'Score panel' })).not.toBeInTheDocument();
    expect(charts).not.toHaveAttribute('inert');
    expect(stage).toHaveAttribute('inert');
    expect(chartSelection).toHaveValue('Chart A');
    expect(stageSelection).toHaveValue('Node B');
  } finally {
    dimensions.mockRestore();
  }
});

it('docks, floats and reopens panels without remounting Stage or panel content', () => {
  const onChange = vi.fn();
  const { rerender } = render(<Demo onChange={onChange} />);
  const stage = screen.getByRole('textbox', { name: 'Stage selection' });
  const nav = screen.getByRole('navigation', { name: 'Studio panels' });
  const cast = screen.getByRole('region', { name: 'Cast panel' });
  const castSearch = within(cast).getByRole('textbox', { name: 'Cast search' });
  expect(cast).toHaveAttribute('data-dock', 'left');
  expect(screen.getByRole('region', { name: 'Inspector panel' })).toHaveAttribute(
    'data-dock',
    'right',
  );
  expect(screen.getByRole('region', { name: 'Score panel' })).toHaveAttribute(
    'data-dock',
    'bottom',
  );
  fireEvent.change(castSearch, { target: { value: 'blueprint' } });
  fireEvent.change(within(cast).getByRole('combobox', { name: 'Dock Cast panel' }), {
    target: { value: 'right' },
  });
  expect(cast).toHaveAttribute('data-dock', 'right');
  fireEvent.change(within(cast).getByRole('combobox', { name: 'Dock Cast panel' }), {
    target: { value: 'floating' },
  });
  expect(cast).toHaveAttribute('data-dock', 'floating');
  expect(within(cast).getByRole('textbox', { name: 'Cast search' })).toBe(castSearch);
  fireEvent.click(within(cast).getByRole('button', { name: 'Close Cast panel' }));
  expect(cast).toHaveAttribute('hidden');
  const reopen = within(nav).getByRole('button', { name: 'Open Cast' });
  expect(reopen).toHaveFocus();
  fireEvent.click(reopen);
  expect(within(cast).getByRole('textbox', { name: 'Cast search' })).toHaveValue('blueprint');
  rerender(<Demo onChange={onChange} stageOnly />);
  expect(screen.queryByRole('navigation', { name: 'Studio panels' })).not.toBeInTheDocument();
  expect(cast).toHaveAttribute('hidden');
  expect(screen.getByRole('textbox', { name: 'Stage selection' })).toBe(stage);
  rerender(<Demo onChange={onChange} />);
  expect(cast).not.toHaveAttribute('hidden');
  expect(cast).toHaveAttribute('data-dock', 'floating');
});

it('resizes docked panels with pointer previews and arrow keys', () => {
  const onChange = vi.fn();
  const { container } = render(<Demo onChange={onChange} />);
  const body = container.querySelector<HTMLElement>('.studio-dock-body')!;
  vi.spyOn(body, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1024, 640));
  const grip = screen.getByRole('separator', { name: 'Resize Cast panel' });
  expect(grip).toHaveAttribute('aria-valuenow', '244');
  fireEvent.pointerDown(grip, {
    pointerId: 7,
    button: 0,
    isPrimary: true,
    clientX: 244,
    clientY: 100,
  });
  fireEvent.pointerMove(grip, { pointerId: 7, clientX: 308, clientY: 100 });
  expect(grip).toHaveAttribute('aria-valuenow', '308');
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.pointerUp(grip, { pointerId: 7, clientX: 308, clientY: 100 });
  expect(onChange).toHaveBeenCalledOnce();
  expect(onChange.mock.lastCall?.[0].panels.cast.size).toBe(308);
  fireEvent.keyDown(grip, { key: 'ArrowLeft' });
  expect(onChange.mock.lastCall?.[0].panels.cast.size).toBe(298);
  const score = screen.getByRole('separator', { name: 'Resize Score panel' });
  fireEvent.keyDown(score, { key: 'ArrowUp' });
  expect(onChange.mock.lastCall?.[0].panels.score.size).toBe(242);
});

it('keeps floating positions in the workspace and cancels abandoned resizes', () => {
  const initial = defaultStudioPanelLayout();
  initial.panels.cast.placement = 'floating';
  initial.panels.cast.floating.x = 3000;
  const onChange = vi.fn();
  const { container } = render(<Demo initial={initial} onChange={onChange} />);
  const body = container.querySelector<HTMLElement>('.studio-dock-body')!;
  vi.spyOn(body, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1024, 640));
  const cast = screen.getByRole('region', { name: 'Cast panel' });
  expect(cast).toHaveStyle({ left: '752px', top: '24px', width: '272px' });
  const move = within(cast).getByRole('button', { name: 'Move floating Cast panel' });
  fireEvent.pointerDown(move, {
    pointerId: 8,
    button: 0,
    isPrimary: true,
    clientX: 800,
    clientY: 45,
  });
  fireEvent.pointerMove(move, { pointerId: 8, clientX: 690, clientY: 65 });
  expect(cast).toHaveStyle({ left: '642px', top: '44px' });
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.pointerUp(move, { pointerId: 8, clientX: 690, clientY: 65 });
  expect(onChange.mock.lastCall?.[0].panels.cast.floating).toEqual({
    x: 642,
    y: 44,
    width: 272,
    height: 320,
  });
  fireEvent.keyDown(move, { key: 'ArrowUp' });
  expect(cast).toHaveStyle({ top: '34px' });
  const resize = within(cast).getByRole('button', { name: 'Resize floating Cast panel' });
  fireEvent.pointerDown(resize, {
    pointerId: 9,
    button: 0,
    isPrimary: true,
    clientX: 914,
    clientY: 354,
  });
  fireEvent.pointerMove(resize, { pointerId: 9, clientX: 950, clientY: 390 });
  expect(cast).toHaveStyle({ width: '308px', height: '356px' });
  fireEvent.pointerCancel(resize, { pointerId: 9 });
  expect(cast).toHaveStyle({ width: '272px', height: '320px' });
  expect(onChange).toHaveBeenCalledTimes(2);
  fireEvent.keyDown(resize, { key: 'ArrowRight' });
  expect(cast).toHaveStyle({ width: '282px' });
});

it('previews a dock target and commits only a completed pointer movement', () => {
  const onChange = vi.fn();
  const { container } = render(<Demo desk onChange={onChange} />);
  const body = container.querySelector<HTMLElement>('.studio-dock-body')!;
  vi.spyOn(body, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 50, 1024, 640));
  const score = screen.getByRole('region', { name: 'Score panel' });
  const grip = within(score).getByRole('button', { name: 'Move Score panel' });
  const top = () => container.querySelector('[data-dock-zone="top"]');

  for (const cancel of ['pointerCancel', 'lostPointerCapture'] as const) {
    fireEvent.pointerDown(grip, {
      pointerId: 7,
      button: 0,
      isPrimary: true,
      clientX: 500,
      clientY: 550,
    });
    fireEvent.pointerMove(grip, { pointerId: 7, clientX: 612, clientY: 60 });
    expect(top()).toHaveAttribute('data-active', 'true');
    expect(score).toHaveAttribute('data-dock', 'bottom');
    expect(onChange).not.toHaveBeenCalled();
    fireEvent[cancel](grip, { pointerId: 7 });
    expect(top()).not.toBeInTheDocument();
    fireEvent.pointerUp(grip, { pointerId: 7, clientX: 612, clientY: 60 });
    expect(onChange).not.toHaveBeenCalled();
  }

  fireEvent.pointerDown(grip, {
    pointerId: 8,
    button: 0,
    isPrimary: true,
    clientX: 500,
    clientY: 550,
  });
  fireEvent.pointerMove(grip, { pointerId: 8, clientX: 612, clientY: 60 });
  fireEvent.pointerUp(grip, { pointerId: 8, clientX: 612, clientY: 60 });
  expect(top()).not.toBeInTheDocument();
  expect(onChange).toHaveBeenCalledOnce();
  expect(score).toHaveAttribute('data-dock', 'top');
  expect(score).toHaveStyle({ gridRow: 1 });
  expect(container.querySelector('.studio-dock-charts')).toHaveStyle({ gridRow: 2 });

  const resize = within(score).getByRole('separator', { name: 'Resize Score panel' });
  fireEvent.keyDown(resize, { key: 'ArrowDown' });
  expect(onChange.mock.lastCall?.[0].panels.score.size).toBe(242);
  fireEvent.keyDown(grip, { key: 'ArrowRight', altKey: true });
  expect(score).toHaveAttribute('data-dock', 'right');
  expect(grip).toHaveFocus();
});

it('opens a movable second Score beside the first, then restores its own docking from Window', () => {
  const onChange = vi.fn();
  const { rerender } = render(<Demo desk onChange={onChange} />);
  const menu = screen.getByRole('button', { name: 'Window' });
  fireEvent.click(menu);
  expect(screen.queryByRole('button', { name: 'New Score Window' })).not.toBeInTheDocument();
  fireEvent.click(menu);
  rerender(<Demo desk secondScore onChange={onChange} />);
  const first = screen.getByRole('region', { name: 'Score panel' });
  fireEvent.click(within(first).getByRole('button', { name: 'Maximize Score panel' }));
  expect(first).toHaveAttribute('data-expanded', 'true');
  const open = () => {
    fireEvent.click(menu);
    fireEvent.click(screen.getByRole('button', { name: 'New Score Window' }));
  };
  open();
  const second = screen.getByRole('region', { name: 'Score 2 panel' });
  expect(first).toBeVisible();
  expect(first).toHaveAttribute('data-expanded', 'false');
  expect(second).toHaveAttribute('data-dock', 'floating');
  expect(second).toHaveStyle({ left: '32px', top: '24px', width: '816px', height: '344px' });
  const grip = within(second).getByRole('button', { name: 'Move floating Score 2 panel' });
  fireEvent.keyDown(grip, { key: 'ArrowRight' });
  fireEvent.keyDown(within(second).getByRole('button', { name: 'Resize floating Score 2 panel' }), {
    key: 'ArrowDown',
  });
  expect(second).toHaveStyle({ left: '42px', height: '354px' });
  fireEvent.keyDown(grip, { key: 'ArrowUp', altKey: true });
  expect(second).toHaveAttribute('data-dock', 'top');
  expect(first).toHaveAttribute('data-dock', 'bottom');
  fireEvent.click(menu);
  fireEvent.click(screen.getByRole('button', { name: 'Close Score 2' }));
  expect(second).not.toBeVisible();
  expect(first).toBeVisible();
  expect(menu).toHaveFocus();
  open();
  expect(second).toHaveAttribute('data-dock', 'top');
  expect(onChange.mock.lastCall?.[0].panels.score).toEqual(defaultStudioPanelLayout().panels.score);
});

it('fits the new Score above the primary dock and starts a resize at its displayed dimensions', () => {
  const dimensions = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue(DOMRect.fromRect({ width: 1100, height: 502 }));
  try {
    const initial = defaultStudioPanelLayout();
    initial.panels.score2.open = true;
    const onChange = vi.fn();
    render(<Demo desk secondScore initial={initial} onChange={onChange} />);
    const second = screen.getByRole('region', { name: 'Score 2 panel' });
    expect(second).toHaveStyle({ top: '0px', height: '270px' });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(
      within(second).getByRole('button', { name: 'Resize floating Score 2 panel' }),
      {
        key: 'ArrowDown',
      },
    );
    expect(second).toHaveStyle({ top: '0px', height: '280px' });
    expect(onChange.mock.lastCall?.[0].panels.score2.floating.height).toBe(280);
  } finally {
    dimensions.mockRestore();
  }
});

it('reveals the workspace if a maximized second Score loses its scene', () => {
  const initial = defaultStudioPanelLayout();
  initial.panels.score2.open = true;
  const onChange = vi.fn();
  const { rerender } = render(<Demo desk secondScore initial={initial} onChange={onChange} />);
  const menu = screen.getByRole('button', { name: 'Window' });
  fireEvent.click(menu);
  fireEvent.click(screen.getByText('Arrange panels', { exact: true }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Panel to arrange' }), {
    target: { value: 'score2' },
  });
  fireEvent.click(menu);
  fireEvent.click(screen.getByRole('button', { name: 'Maximize Score 2 panel' }));
  expect(screen.queryByRole('region', { name: 'Score panel' })).not.toBeInTheDocument();
  rerender(<Demo desk initial={initial} onChange={onChange} />);
  expect(screen.getByRole('region', { name: 'Score panel' })).toBeVisible();
  fireEvent.click(menu);
  expect(screen.getByRole('combobox', { name: 'Panel to arrange' })).toHaveValue('cast');
  fireEvent.change(screen.getByRole('combobox', { name: 'Panel placement' }), {
    target: { value: 'top' },
  });
  expect(onChange.mock.lastCall?.[0].panels.cast.placement).toBe('top');
  expect(onChange.mock.lastCall?.[0].panels.score2.placement).toBe('floating');
});

it('switches between Score views on a compact desktop and returns focus to Window on close', () => {
  const dimensions = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue(DOMRect.fromRect({ width: 600, height: 450 }));
  try {
    render(<Demo desk secondScore onChange={vi.fn()} />);
    const menu = screen.getByRole('button', { name: 'Window' });
    const choose = (name: string) => {
      fireEvent.click(menu);
      fireEvent.click(screen.getByRole('button', { name }));
    };
    choose('New Score Window');
    const second = screen.getByRole('region', { name: 'Score 2 panel' });
    expect(second).toHaveAttribute('data-expanded', 'true');
    choose('Open Score');
    expect(second).not.toBeVisible();
    expect(screen.getByRole('region', { name: 'Score panel' })).toBeVisible();
    choose('Open Score 2');
    expect(second).toBeVisible();
    fireEvent.click(within(second).getByRole('button', { name: 'Close Score 2 panel' }));
    expect(second).not.toBeVisible();
    expect(menu).toHaveFocus();
    choose('New Score Window');
    expect(second).toBeVisible();
  } finally {
    dimensions.mockRestore();
  }
});

it('restores a folded Score tab group and switches the two views without mixing panel state', () => {
  const initial = defaultStudioPanelLayout();
  initial.panels.score2.open = true;
  initial.tabGroups = [{ panels: ['score', 'score2'], active: 'score', folded: true }];
  render(<Demo desk secondScore initial={parseStudioPanelLayout(initial)} onChange={vi.fn()} />);
  const first = screen.getByRole('region', { name: 'Score panel' });
  const menu = screen.getByRole('button', { name: 'Window' });
  fireEvent.click(menu);
  fireEvent.click(screen.getByRole('button', { name: 'Open Score 2' }));
  const second = screen.getByRole('region', { name: 'Score 2 panel' });
  expect(second).toHaveAttribute('data-dock', 'bottom');
  expect(first).not.toBeVisible();
  const input = within(second).getByRole('textbox', { name: 'Score 2 zoom' });
  fireEvent.change(input, { target: { value: '150' } });
  fireEvent.click(screen.getByRole('tab', { name: 'Score' }));
  expect(first).toBeVisible();
  expect(second).not.toBeVisible();
  fireEvent.click(screen.getByRole('tab', { name: 'Score 2' }));
  expect(input).toHaveValue('150');
  expect(second).toBeVisible();
});

it('arranges stacked and floating panels from Window without remounting their contents', () => {
  const initial = defaultStudioPanelLayout();
  initial.panels.code.open = true;
  const { container } = render(<Demo desk initial={initial} onChange={vi.fn()} />);
  const score = screen.getByRole('region', { name: 'Score panel' });
  const code = screen.getByRole('region', { name: 'Code panel' });
  const editor = within(code).getByRole('textbox', { name: 'Code draft' });
  fireEvent.change(editor, { target: { value: 'Keep this draft' } });

  fireEvent.click(screen.getByRole('button', { name: 'Window' }));
  fireEvent.click(screen.getByText('Arrange panels', { exact: true }));
  const arrange = screen.getByRole('combobox', { name: 'Panel to arrange' });
  const placement = screen.getByRole('combobox', { name: 'Panel placement' });
  fireEvent.change(arrange, { target: { value: 'code' } });
  fireEvent.change(placement, { target: { value: 'top' } });
  fireEvent.change(arrange, { target: { value: 'score' } });
  fireEvent.change(placement, { target: { value: 'top' } });
  expect(score).toHaveStyle({ gridRow: 1 });
  expect(code).toHaveStyle({ gridRow: 2 });
  fireEvent.click(screen.getByRole('button', { name: 'Move panel down' }));
  expect(score).toHaveStyle({ gridRow: 2 });
  expect(code).toHaveStyle({ gridRow: 1 });
  expect(container.querySelector('.studio-dock-charts')).toHaveStyle({ gridRow: 3 });

  fireEvent.change(placement, { target: { value: 'floating' } });
  fireEvent.change(arrange, { target: { value: 'code' } });
  fireEvent.change(placement, { target: { value: 'floating' } });
  fireEvent.click(screen.getByRole('button', { name: 'Bring panel to front' }));
  expect(Number(code.style.zIndex)).toBeGreaterThan(Number(score.style.zIndex));
  fireEvent.click(screen.getByRole('button', { name: 'Send panel to back' }));
  expect(Number(code.style.zIndex)).toBeLessThan(Number(score.style.zIndex));
  expect(within(code).getByRole('textbox', { name: 'Code draft' })).toBe(editor);
  expect(editor).toHaveValue('Keep this draft');
});

it('maximizes temporarily, then restores the chosen docking even after Stage-only mode', () => {
  const onChange = vi.fn();
  const { rerender, container } = render(<Demo onChange={onChange} />);
  const cast = screen.getByRole('region', { name: 'Cast panel' });
  fireEvent.click(within(cast).getByRole('button', { name: 'Maximize Cast panel' }));
  expect(cast).toHaveAttribute('data-expanded', 'true');
  expect(container.querySelector('.studio-dock-stage')).toHaveAttribute('inert');
  expect(screen.queryByRole('region', { name: 'Score panel' })).not.toBeInTheDocument();
  rerender(<Demo onChange={onChange} stageOnly />);
  expect(container.querySelector('.studio-dock-stage')).not.toHaveAttribute('inert');
  rerender(<Demo onChange={onChange} />);
  expect(cast).toHaveAttribute('data-expanded', 'true');
  fireEvent.click(within(cast).getByRole('button', { name: 'Restore Cast panel' }));
  expect(cast).toHaveAttribute('data-dock', 'left');
  expect(cast).toHaveAttribute('data-expanded', 'false');
  expect(onChange).not.toHaveBeenCalled();
});

it('switches panels in compact workspaces and offers keyboard recovery and reset', () => {
  const dimensions = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue(DOMRect.fromRect({ width: 600, height: 450 }));
  try {
    const onChange = vi.fn();
    render(<Demo onChange={onChange} />);
    const nav = screen.getByRole('navigation', { name: 'Studio panels' });
    expect(within(nav).getByRole('button', { name: 'Stage' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.queryByRole('region', { name: 'Score panel' })).not.toBeInTheDocument();
    fireEvent.click(within(nav).getByRole('button', { name: 'Open Score' }));
    const score = screen.getByRole('region', { name: 'Score panel' });
    expect(score).toHaveAttribute('data-expanded', 'true');
    fireEvent.keyDown(within(score).getByRole('button', { name: 'Close Score panel' }), {
      key: 'Escape',
    });
    expect(score).toHaveAttribute('hidden');
    expect(within(nav).getByRole('button', { name: 'Open Score' })).toHaveFocus();
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(within(nav).getByRole('button', { name: 'Reset panels' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(defaultStudioPanelLayout());
  } finally {
    dimensions.mockRestore();
  }
});
