import { useMemo, useState } from 'react';
import { Field } from '../components/Field';
import { useI18n } from '../i18n';
import { routingModeLabel } from '../simulation/display';
import { resolveScenario } from '../simulation/schema';
import type {
  RoutingCondition,
  SimulationEdge,
  SimulationModel,
  SimulationNode,
} from '../simulation/types';
import {
  StudioPlayerReviewPagePicker,
  studioPlayerReviewPageSize,
} from './StudioPlayerReviewPagePicker';

const comparison: Record<RoutingCondition['operator'], string> = {
  eq: '=',
  neq: '≠',
  gt: '>',
  gte: '≥',
  lt: '<',
  lte: '≤',
};

const fieldName: Record<RoutingCondition['field'], string> = {
  particleTypeId: 'Particle type',
  complexity: 'Complexity',
  priority: 'Priority',
  revenue: 'Revenue',
  attribute: 'Attribute',
  queue: 'Queue',
  availableCapacity: 'Available capacity',
  utilization: 'Utilization',
};

function nameIndex(entries: readonly { id: string; name: string }[]) {
  return new Map(entries.map(({ id, name }) => [id, name]));
}

function routingIndex(model: SimulationModel) {
  return {
    nodes: nameIndex(model.nodes),
    particles: nameIndex(model.particleTypes),
    resources: nameIndex(model.resources),
    edges: new Map(model.edges.map((edge) => [edge.id, edge])),
  };
}

type RoutingIndex = ReturnType<typeof routingIndex>;

function conditionLabel(condition: RoutingCondition, names: RoutingIndex) {
  const { field, operator, value } = condition;
  let subject = fieldName[field];
  if (field === 'attribute') subject += ` ${JSON.stringify(condition.key)}`;
  if (field === 'queue' || field === 'availableCapacity' || field === 'utilization') {
    const { nodeId, resourceId } = condition;
    if (nodeId) subject += ` for ${names.nodes.get(nodeId) ?? nodeId}`;
    if (resourceId) subject += ` for ${names.resources.get(resourceId) ?? resourceId} (resource)`;
  }
  const literal = JSON.stringify(value);
  const particleName =
    field === 'particleTypeId' ? names.particles.get(condition.value) : undefined;
  return `${subject} ${comparison[operator]} ${particleName ? `${particleName} (${literal})` : literal}`;
}

function routeLabel(id: string, names: RoutingIndex) {
  const edge = names.edges.get(id);
  return edge ? `${names.nodes.get(edge.targetNodeId) ?? edge.targetNodeId} (${id})` : id;
}

function workRouting(node: SimulationNode) {
  return node.type === 'work' &&
    (node.work.acceptedParticleTypeIds?.length || node.work.overflowNodeId)
    ? node.work
    : undefined;
}

function availablePage(page: number, count: number) {
  return Math.min(page, Math.max(0, Math.ceil(count / studioPlayerReviewPageSize) - 1));
}

function RoutingNode({
  node,
  edges,
  names,
}: {
  node: SimulationNode;
  edges: readonly SimulationEdge[];
  names: RoutingIndex;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [requestedRulePage, setRulePage] = useState(0);
  const [edgePage, setEdgePage] = useState(0);
  const router = node.type === 'router' ? node.router : undefined;
  const work = workRouting(node);
  const rules = router?.rules;
  const rulePage = availablePage(requestedRulePage, rules?.length ?? 0);
  const firstRule = rulePage * studioPlayerReviewPageSize;
  const firstEdge = edgePage * studioPlayerReviewPageSize;
  const particleLabels = (ids: readonly string[]) =>
    ids.map((id) => names.particles.get(id) ?? id).join(', ');
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{node.name}</summary>
      {open && (
        <>
          {router && <p>Routing mode · {routingModeLabel(t, router.mode)}</p>}
          {router?.fallbackEdgeId && <p>Fallback · {routeLabel(router.fallbackEdgeId, names)}</p>}
          {!!rules?.length && (
            <>
              <h4>Routing rules</h4>
              <StudioPlayerReviewPagePicker
                label="Routing rule page"
                count={rules.length}
                page={rulePage}
                onChange={setRulePage}
              />
              <ol aria-label="Routing rules" start={firstRule + 1}>
                {rules
                  .slice(firstRule, firstRule + studioPlayerReviewPageSize)
                  .map((rule, index) => (
                    <li key={firstRule + index}>
                      <strong>{routeLabel(rule.edgeId, names)}</strong>
                      <p>
                        {rule.condition
                          ? conditionLabel(rule.condition, names)
                          : 'Unconditional rule'}
                      </p>
                      {rule.weight !== undefined && <p>Weight · {rule.weight}</p>}
                    </li>
                  ))}
              </ol>
            </>
          )}
          {!!work?.acceptedParticleTypeIds?.length && (
            <p>Accepted particle types · {particleLabels(work.acceptedParticleTypeIds)}</p>
          )}
          {work?.overflowNodeId && (
            <p>Overflow · {names.nodes.get(work.overflowNodeId) ?? work.overflowNodeId}</p>
          )}
          {node.type === 'fork' && (
            <>
              <p>Paired join · {names.nodes.get(node.fork.joinNodeId) ?? node.fork.joinNodeId}</p>
              <ol aria-label="Parallel branches">
                {node.fork.branchEdgeIds.map((id) => (
                  <li key={id}>{routeLabel(id, names)}</li>
                ))}
              </ol>
            </>
          )}
          {edges.length > 0 && (
            <>
              <h4>Outgoing connections</h4>
              <StudioPlayerReviewPagePicker
                label="Connection page"
                count={edges.length}
                page={edgePage}
                onChange={setEdgePage}
              />
              <ul aria-label="Outgoing model connections">
                {edges.slice(firstEdge, firstEdge + studioPlayerReviewPageSize).map((edge) => {
                  const transfer = edge.infrastructure?.transfer;
                  return (
                    <li key={edge.id}>
                      <strong>{routeLabel(edge.id, names)}</strong>
                      {edge.travelSeconds !== undefined && (
                        <p>Travel time · {edge.travelSeconds} s</p>
                      )}
                      {!!edge.particleTypeIds?.length && (
                        <p>Particle types · {particleLabels(edge.particleTypeIds)}</p>
                      )}
                      {edge.weight !== undefined && <p>Weight · {edge.weight}</p>}
                      {transfer && (
                        <p>
                          Transfer · {transfer.bytes} bytes via{' '}
                          {names.resources.get(transfer.resourceId) ?? transfer.resourceId}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </>
      )}
    </details>
  );
}

function ScenarioRouting({ model }: { model: SimulationModel }) {
  const [requestedPage, setPage] = useState(0);
  const { names, nodes, outgoing } = useMemo(() => {
    const outgoing = new Map<string, SimulationEdge[]>();
    for (const edge of model.edges) {
      const edges = outgoing.get(edge.sourceNodeId);
      if (edges) edges.push(edge);
      else outgoing.set(edge.sourceNodeId, [edge]);
    }
    const nodes = model.nodes.filter(
      (node) =>
        outgoing.has(node.id) ||
        node.type === 'router' ||
        node.type === 'fork' ||
        workRouting(node),
    );
    return { names: routingIndex(model), nodes, outgoing };
  }, [model]);
  const page = availablePage(requestedPage, nodes.length);
  const start = page * studioPlayerReviewPageSize;
  return (
    <>
      <StudioPlayerReviewPagePicker
        label="Routing node page"
        count={nodes.length}
        page={page}
        onChange={setPage}
      />
      {nodes.slice(start, start + studioPlayerReviewPageSize).map((node) => (
        <RoutingNode key={node.id} node={node} edges={outgoing.get(node.id) ?? []} names={names} />
      ))}
    </>
  );
}

export function StudioPlayerRoutingReview({ model }: { model: SimulationModel }) {
  const [open, setOpen] = useState(false);
  const [scenarioId, setScenarioId] = useState('');
  const resolved = useMemo(() => {
    if (!open) return;
    return scenarioId ? resolveScenario(model, scenarioId) : model;
  }, [open, model, scenarioId]);
  if (
    !model.edges.length &&
    !model.nodes.some((node) => node.type === 'router' || workRouting(node))
  )
    return null;

  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Included model routing</summary>
      {resolved && (
        <>
          {model.scenarios.length > 0 && (
            <Field title="Routing scenario">
              <select
                value={scenarioId}
                onChange={(event) => setScenarioId(event.currentTarget.value)}
              >
                <option value="">Base scenario</option>
                {model.scenarios.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <ScenarioRouting model={resolved} />
        </>
      )}
    </details>
  );
}
