import type { StudioRunState } from '../simulation/protocol';
import type { SimulationModel } from '../simulation/types';
import type { StudioExploreControl } from './document';
import { formatStudioExploreValue } from './explore-controls';
import { studioScoreTicksPerSecond } from './score-runtime';
import './explore.css';

type ExploreFact = { id: string; label: string; value: string | number };

export function studioExploreReadout(
  controls: readonly StudioExploreControl[],
  model: SimulationModel | undefined,
  live: StudioRunState | undefined,
) {
  const explore = live?.explore;
  const links = new Map<string, StudioExploreControl>();
  const edgeEnabled = { ...explore?.edgeEnabled };
  const facts: ExploreFact[] = [];
  for (const control of controls) {
    const value = explore?.values[control.id] ?? control.input.initial;
    facts.push({
      id: control.id,
      label: control.label,
      value: formatStudioExploreValue(control, value),
    });
    if (control.target.kind === 'edge-enabled' && typeof value === 'boolean') {
      links.set(control.target.edgeId, control);
      edgeEnabled[control.target.edgeId] = value;
    }
    if (control.target.kind === 'work-capacity') {
      const work = live?.model.nodes[control.target.nodeId];
      if (work) {
        facts.push(
          { id: `${control.id}-waiting`, label: 'Waiting', value: work.queue.current },
          { id: `${control.id}-busy`, label: 'In service', value: work.busy },
        );
      }
    }
  }
  if (links.size) {
    const controlledSources = new Set(
      model?.edges.filter(({ id }) => links.has(id)).map(({ sourceNodeId }) => sourceNodeId),
    );
    const sourcesWithOpenLinks = new Set(
      model?.edges
        .filter(({ id }) => edgeEnabled[id] !== false)
        .map(({ sourceNodeId }) => sourceNodeId),
    );
    const closedRoutes = [...controlledSources].some((id) => !sourcesWithOpenLinks.has(id));
    const lastLinkChange =
      explore?.changes.reduce(
        (tick, change) => (typeof change.value === 'boolean' ? change.tick : tick),
        -1,
      ) ?? -1;
    const after = lastLinkChange / studioScoreTicksPerSecond;
    const events = live?.model.events ?? [];
    let lastRoute: string | undefined;
    for (let index = events.length - 1; index >= 0; index--) {
      const { type, edgeId, timeSeconds } = events[index];
      if (timeSeconds < after) break;
      if (type === 'PARTICLE_ROUTED' && edgeId && edgeEnabled[edgeId] !== false) {
        lastRoute = links.get(edgeId)?.label;
        if (lastRoute) break;
      }
    }
    facts.unshift({
      id: 'route',
      label: 'Last route',
      value: closedRoutes ? 'No open route' : (lastRoute ?? 'Waiting for traffic'),
    });
  }
  if (live) {
    facts.push(
      { id: 'delivered', label: 'Delivered', value: live.model.metrics.completed },
      { id: 'failed', label: 'Failed deliveries', value: live.model.metrics.failed },
    );
  }
  return { facts, edgeEnabled };
}

export function StudioExploreReadout({
  surface,
  facts,
}: {
  surface: 'Charts' | 'Stage';
  facts: readonly ExploreFact[];
}) {
  if (!facts.length) return null;
  return (
    <section aria-label={`${surface} Explore readout`} className="studio-explore-readout">
      <ul>
        {facts.map(({ id, label, value }) => (
          <li key={id}>
            {label}: <strong>{value}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}
