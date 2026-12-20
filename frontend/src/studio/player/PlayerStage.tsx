import { studioPaletteAt } from '../score-palettes';
import { paletteProject } from '../stage-palette';
import { ReactFlowProvider } from '@xyflow/react';
import { MousePointerClick } from 'lucide-react';
import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Graph, GraphNode } from '../../model/types';
import type { StoryboardView } from '../../presentation/storyboard';
import type { StudioRunState } from '../../simulation/protocol';
import {
  studioSpriteActivationIdsAt,
  type StudioSpriteActivationIndex,
} from '../behavior-references';
import type { StudioProjectV1 } from '../document';
import { projectStudioKeyframes } from '../keyframes';
import { projectStudioPropertyBindings } from '../property-bindings';
import type { StudioMediaPlayback } from '../media-projection';
import type { StudioPhysicsSnapshot } from '../physics-runtime';
import type { StudioScorePosition } from '../score-runtime';
import { scoreTransitionOpacity } from '../score-transitions';
import { withRuntimeSprites } from '../runtime-sprites';
import { projectStudioPictureTransition, projectStudioStage } from '../stage-projection';
import type { StagePointerRoute } from '../stage-pointer';
import type { StageFields } from '../stage-fields';
import { StudioPhysicsReadouts } from '../StudioPhysicsReadouts';
import { StudioStageSprites, type StageActivationInput } from '../StudioStageSprites';
import { StudioStageViewport, type StudioStageCoordinates } from '../StudioStageViewport';
import { studioPlayerChartHighlights } from './chart-focus';
import {
  findAvailableChartAction,
  PlayerChartText,
  type ChartTextNavigation,
} from './PlayerChartText';
import '@xyflow/react/dist/style.css';
import './player.css';

const noEdit = () => {};

export function PlayerStage({
  graph,
  project,
  position,
  state,
  initialPhysics,
  media,
  spriteActivationIndex,
  panoramaRoute,
  pointers,
  keyTargets,
  fields,
  onActivate,
  enabled,
}: {
  graph: Graph;
  project: StudioProjectV1;
  position?: StudioScorePosition;
  state?: StudioRunState;
  initialPhysics?: StudioPhysicsSnapshot;
  media?: ReadonlyMap<string, StudioMediaPlayback>;
  spriteActivationIndex: StudioSpriteActivationIndex;
  panoramaRoute?: import('../panorama').StudioPanoramaRoute;
  pointers?: StagePointerRoute;
  keyTargets?: ReadonlySet<string>;
  fields?: StageFields;
  onActivate: (spriteId: string, input: StageActivationInput) => void;
  enabled: boolean;
}) {
  const coordinates = useRef<StudioStageCoordinates>(null);
  const sceneId = position?.sceneId;
  const frame = position?.frame;
  const transitionOpacity = scoreTransitionOpacity(project, position);
  const transition = useMemo(
    () =>
      projectStudioPictureTransition(
        project,
        sceneId !== undefined && frame !== undefined ? { sceneId, frame } : undefined,
      ),
    [project, sceneId, frame],
  );
  const physics = state?.physics ?? initialPhysics;
  const { sprites: boundProperties } = projectStudioPropertyBindings(
    project.propertyBindings,
    state?.model,
    physics,
  );
  const puppetChannels = state?.preview ? undefined : state?.behaviors?.puppetChannels;
  const advanceFilmLoops = !!state?.score.started && !state.preview;
  const gifFrames = advanceFilmLoops ? state.score.gifFrames : undefined;
  const pose = useMemo(
    () =>
      sceneId !== undefined && frame !== undefined
        ? projectStudioKeyframes(
            project,
            { sceneId, frame },
            true,
            puppetChannels,
            advanceFilmLoops,
            gifFrames,
          )
        : undefined,
    [project, sceneId, frame, puppetChannels, advanceFilmLoops, gifFrames],
  );
  const placements = state?.preview ? undefined : state?.behaviors?.runtimeSprites;
  const bitmaps = state?.behaviors?.runtimeBitmaps;
  const vectors = state?.behaviors?.runtimeVectors;
  const directToStage = state?.behaviors?.directToStage;
  const spriteDirectToStage = state?.behaviors?.spriteDirectToStage;
  const visible = useMemo(
    () =>
      withRuntimeSprites(
        projectStudioStage(project, pose),
        placements,
        bitmaps,
        vectors,
        directToStage,
        spriteDirectToStage,
        gifFrames,
      ),
    [project, pose, placements, bitmaps, vectors, directToStage, spriteDirectToStage, gifFrames],
  );
  const paletteWait = state?.preview ? undefined : state?.score.paletteWait;
  const paletteTick = paletteWait ? state?.tick : undefined;
  const palette = useMemo(
    () =>
      studioPaletteAt(
        project,
        sceneId !== undefined && frame !== undefined ? { sceneId, frame } : undefined,
        paletteWait && paletteTick !== undefined
          ? { ...paletteWait, tick: paletteTick }
          : undefined,
      ),
    [project, sceneId, frame, paletteWait, paletteTick],
  );
  const picture = useMemo(() => paletteProject(visible, palette, pose), [visible, palette, pose]);
  const spriteActivationIds = useMemo(
    () => studioSpriteActivationIdsAt(spriteActivationIndex, pose),
    [pose, spriteActivationIndex],
  );
  return (
    <>
      <ReactFlowProvider>
        <div className="standalone-stage-surface" data-studio-stage-surface>
          <StudioStageViewport
            coordinates={coordinates}
            pointers={pointers}
            sprites={placements ? visible.sprites : project.sprites}
            stageOnly
            frame={picture.stageFrame}
            drawing={false}
            presentation
          />
        </div>
        <StudioStageSprites
          graph={graph}
          project={picture}
          palette={palette}
          selection=""
          choose={noEdit}
          interactive={false}
          animation={pose}
          boundProperties={boundProperties}
          media={media}
          positionOverrides={state?.behaviors?.spritePosition}
          opacityOverrides={state?.behaviors?.spriteOpacity}
          colorOverrides={state?.behaviors?.spriteColor}
          drawings={state?.behaviors?.drawings}
          spriteHighlights={state?.behaviors?.spriteHighlights}
          transitionOpacity={transitionOpacity}
          transition={transition}
          trails={state?.preview ? undefined : state?.trails}
          physics={physics}
          spriteActivationIds={spriteActivationIds}
          panoramaRoute={panoramaRoute}
          pointerTargets={pointers?.targets}
          moveableSprites={pointers?.moveable}
          keyTargets={keyTargets}
          fields={fields}
          onActivateSprite={onActivate}
          buttonAvailable={() => enabled}
          audienceFrame={project.stageFrame}
          showHighlightStatus
          showActionFocus
        />
      </ReactFlowProvider>
      {project.bodies?.length ? (
        <StudioPhysicsReadouts
          project={project}
          live={physics}
          properties={state?.behaviors?.instanceProperties}
        />
      ) : null}
    </>
  );
}

type Viewport = { x: number; y: number; width: number; height: number };
type ChartFocus = { nodeIds: readonly string[]; edgeIds: readonly string[]; view?: StoryboardView };

function fitNodes(nodes: readonly GraphNode[]): Viewport {
  if (!nodes.length) return { x: 0, y: 0, width: 640, height: 380 };
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const { x, y, width, height } of nodes) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + width);
    bottom = Math.max(bottom, y + height);
  }
  const w = right - left;
  const h = bottom - top;
  const padding = Math.max(28, Math.min(120, Math.max(w, h) * 0.075));
  return { x: left - padding, y: top - padding, width: w + padding * 2, height: h + padding * 2 };
}

function edgeGeometry(source: GraphNode, target: GraphNode) {
  const x = source.x + source.width / 2;
  const y = source.y + source.height / 2;
  const tx = target.x + target.width / 2;
  const ty = target.y + target.height / 2;
  const dx = tx - x;
  const dy = ty - y;
  if (dx === 0 && dy === 0) {
    const right = source.x + source.width;
    return {
      path: `M ${right} ${y} C ${right + 35} ${y} ${right + 35} ${source.y - 20} ${x} ${source.y}`,
      x: right + 26,
      y: source.y - 8,
    };
  }
  const trim = ({ width, height }: GraphNode) =>
    Math.min(
      dx ? width / (2 * Math.abs(dx)) : Infinity,
      dy ? height / (2 * Math.abs(dy)) : Infinity,
      0.49,
    );
  const start = trim(source);
  const end = trim(target);
  return {
    path: `M ${x + dx * start} ${y + dy * start} L ${tx - dx * end} ${ty - dy * end}`,
    x: (x + tx) / 2,
    y: (y + ty) / 2 - 7,
  };
}

function safeColor(value?: string) {
  return value && /^#[\da-f]{6}$/i.test(value) ? value : undefined;
}

function chartWorkValues(state: StudioRunState | undefined, nodeId: string) {
  const work = state?.model.nodes[nodeId];
  return work && `Queue ${work.queue.current} · in service ${work.busy}`;
}

function chartNodeArea(
  node: GraphNode,
  bounds: Viewport,
  size: Pick<Viewport, 'width' | 'height'>,
) {
  // Match the SVG's centered aspect-ratio fit, including the space around the viewBox.
  const scale = Math.min(size.width / bounds.width, size.height / bounds.height);
  const x = (size.width - bounds.width * scale) / 2 + (node.x - bounds.x) * scale;
  const y = (size.height - bounds.height * scale) / 2 + (node.y - bounds.y) * scale;
  const left = Math.max(0, x);
  const top = Math.max(0, y);
  const width = Math.min(size.width, x + node.width * scale) - left;
  const height = Math.min(size.height, y + node.height * scale) - top;
  if (width > 0 && height > 0) return { left, top, width, height };
}

function paintedChartNode(chart: SVGSVGElement | null, x: number, y: number) {
  for (const element of document.elementsFromPoint(x, y)) {
    const node = element.closest<SVGGElement>('.standalone-chart-node');
    if (node && chart?.contains(node)) return node.dataset.nodeId;
  }
}

export function PlayerCharts({
  graph,
  focus,
  state,
  edgeEnabled,
  chartActivationIds,
  enabled = true,
  onActivate,
}: {
  graph: Graph;
  focus?: ChartFocus;
  state?: StudioRunState;
  edgeEnabled?: Readonly<Record<string, boolean>>;
  chartActivationIds?: ReadonlySet<string>;
  enabled?: boolean;
  onActivate?: (nodeId: string) => void;
}) {
  const arrow = useId();
  const chartText = useId();
  const chart = useRef<SVGSVGElement>(null);
  const chartActions = useRef<HTMLDivElement>(null);
  const chartTextNavigation = useRef<ChartTextNavigation>(null);
  const [size, setSize] = useState({ width: 640, height: 380 });
  const keepChartActionFocus = useCallback((button: HTMLButtonElement | null) => {
    if (!button) return;
    return () => {
      const { ownerDocument, dataset } = button;
      const id = dataset.chartActivationId;
      if (!id || ownerDocument.activeElement !== button) return;
      // Wait until the updated diagram and the text alternative have committed.
      requestAnimationFrame(() => {
        if (button.isConnected || ownerDocument.activeElement !== ownerDocument.body) return;
        const visible = findAvailableChartAction(chartActions.current, id);
        if (visible) visible.focus();
        else chartTextNavigation.current?.focusAction(id);
      });
    };
  }, []);
  useLayoutEffect(() => {
    const element = chart.current;
    if (!element) return;
    const updateSize = ({ width, height }: Pick<Viewport, 'width' | 'height'>) => {
      if (width > 0 && height > 0)
        setSize((before) =>
          before.width === width && before.height === height ? before : { width, height },
        );
    };
    const measure = () => updateSize(element.getBoundingClientRect());
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(([entry]) => updateSize(entry.contentRect));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const nodes = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph.nodes]);
  const edges = useMemo(() => new Map(graph.edges.map((edge) => [edge.id, edge])), [graph.edges]);
  const workNodes = useMemo(
    () =>
      new Set(graph.simulation?.nodes.filter(({ type }) => type === 'work').map(({ id }) => id)),
    [graph.simulation],
  );
  const { nodeIds: focusNodes, edgeIds: focusEdges } = useMemo(
    () => studioPlayerChartHighlights(edges, focus),
    [edges, focus],
  );
  const highlighted = graph.nodes.filter(({ id }) => focusNodes.has(id));
  const saved = focus?.view?.mode === '2d' ? focus.view.viewport : undefined;
  const bounds =
    saved && size.width >= 480
      ? {
          x: -saved.x / saved.zoom,
          y: -saved.y / saved.zoom,
          width: size.width / saved.zoom,
          height: size.height / saved.zoom,
        }
      : fitNodes(highlighted.length ? highlighted : graph.nodes);
  return (
    <>
      <div className="standalone-chart-frame">
        <svg
          ref={chart}
          className="standalone-chart-surface"
          viewBox={`${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`}
          role="img"
          aria-label="Chart diagram"
          aria-details={chartText}
        >
          <defs>
            <marker
              id={arrow}
              viewBox="0 0 8 8"
              refX="8"
              refY="4"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 0 L 8 4 L 0 8 z" fill="context-stroke" />
            </marker>
          </defs>
          {graph.edges.map((edge) => {
            const source = nodes.get(edge.sourceNodeId);
            const target = nodes.get(edge.targetNodeId);
            if (!source || !target) return null;
            const geometry = edgeGeometry(source, target);
            const closed = edgeEnabled?.[edge.id] === false;
            const selected = focusEdges.has(edge.id);
            return (
              <g
                key={edge.id}
                data-edge-id={edge.id}
                data-enabled={!closed}
                data-highlighted={selected || undefined}
              >
                <path
                  d={geometry.path}
                  className="standalone-chart-edge"
                  data-dimmed={(focusEdges.size > 0 && !selected) || undefined}
                  strokeDasharray={
                    closed || edge.style === 'dashed'
                      ? '6 5'
                      : edge.style === 'dotted'
                        ? '2 4'
                        : undefined
                  }
                  markerEnd={
                    edge.direction === 'forward' || edge.direction === 'both'
                      ? `url(#${arrow})`
                      : undefined
                  }
                  markerStart={
                    edge.direction === 'backward' || edge.direction === 'both'
                      ? `url(#${arrow})`
                      : undefined
                  }
                />
                {edge.label && (
                  <text x={geometry.x} y={geometry.y} className="standalone-chart-edge-label">
                    {edge.label}
                  </text>
                )}
              </g>
            );
          })}
          {graph.nodes.map((node) => {
            const selected = focusNodes.has(node.id);
            const values = workNodes.has(node.id) ? chartWorkValues(state, node.id) : undefined;
            return (
              <g
                key={node.id}
                data-node-id={node.id}
                data-highlighted={selected || undefined}
                className="standalone-chart-node"
                data-dimmed={(focusNodes.size > 0 && !selected) || undefined}
              >
                <title>{node.title}</title>
                <rect
                  x={node.x}
                  y={node.y}
                  width={node.width}
                  height={node.height}
                  rx={8}
                  style={{
                    fill: safeColor(node.backgroundColor),
                    stroke: selected ? undefined : safeColor(node.color),
                  }}
                />
                <svg
                  x={node.x + 5}
                  y={node.y}
                  width={Math.max(1, node.width - 10)}
                  height={node.height}
                >
                  <text x="50%" y={values ? '40%' : '50%'}>
                    {node.title}
                  </text>
                  {values && (
                    <text x="50%" y="69%" className="standalone-chart-node-value">
                      {values}
                    </text>
                  )}
                </svg>
              </g>
            );
          })}
        </svg>
        {onActivate && !!chartActivationIds?.size && (
          <div className="standalone-chart-actions" ref={chartActions}>
            {graph.nodes.map((node) => {
              if (!chartActivationIds.has(node.id)) return null;
              const area = chartNodeArea(node, bounds, size);
              if (!area) return null;
              return (
                <button
                  key={node.id}
                  ref={keepChartActionFocus}
                  type="button"
                  className="standalone-chart-action"
                  data-chart-activation-id={node.id}
                  aria-label={`Activate Chart node ${node.title}`}
                  style={area}
                  aria-disabled={!enabled}
                  tabIndex={enabled ? undefined : -1}
                  onClick={(event) => {
                    if (
                      enabled &&
                      (event.detail === 0 ||
                        paintedChartNode(chart.current, event.clientX, event.clientY) === node.id)
                    )
                      onActivate(node.id);
                  }}
                >
                  {area.width >= 24 && area.height >= 24 && (
                    <MousePointerClick aria-hidden="true" size={14} />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
      {state && graph.simulation && (
        <dl className="standalone-player-metrics" aria-label="Live model values">
          <div>
            <dt>Queue length</dt>
            <dd>
              <output aria-label="Queue length" aria-live="off">
                {state.model.metrics.queue.current}
              </output>
            </dd>
          </div>
          <div>
            <dt>Completed</dt>
            <dd>{state.model.metrics.completed}</dd>
          </div>
          <div>
            <dt>Failed</dt>
            <dd>{state.model.metrics.failed}</dd>
          </div>
        </dl>
      )}
      <PlayerChartText
        id={chartText}
        graph={graph}
        nodes={nodes}
        focusedNodes={focusNodes}
        focusedEdges={focusEdges}
        edgeEnabled={edgeEnabled}
        workValues={(id) => (workNodes.has(id) ? chartWorkValues(state, id) : undefined)}
        actionIds={chartActivationIds}
        enabled={enabled}
        onActivate={onActivate}
        ref={chartTextNavigation}
      />
    </>
  );
}
