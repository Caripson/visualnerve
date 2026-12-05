import { useMemo, useState } from 'react';
import type { Graph } from '../model/types';

type DescriptionRow = { key: string; label: string; description: string | null };
type DescriptionOverride = { name?: string | null; description?: string | null };

function visibleDescription(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim();
}

function modelDescriptions({ simulation, nodes: chartNodes }: Graph): DescriptionRow[] {
  if (!simulation) return [];
  const { processes = [], nodes, scenarios } = simulation;
  const rows: DescriptionRow[] = [];
  const chartDescriptions = new Map(chartNodes.map(({ id, description }) => [id, description]));
  const processNames = new Map(processes.map(({ id, name }) => [id, name]));
  const nodeNames = new Map(nodes.map(({ id, name }) => [id, name]));

  for (const { id, name, description } of processes) {
    if (visibleDescription(description))
      rows.push({ key: `process:${id}`, label: `Subprocess · ${name}`, description });
  }
  for (const { id, name, description } of nodes) {
    if (visibleDescription(description) && description !== chartDescriptions.get(id))
      rows.push({ key: `node:${id}`, label: `Model node · ${name}`, description });
  }
  for (const { id, name, description, overrides } of scenarios) {
    const scenarioLabel = `Scenario · ${name}`;
    if (visibleDescription(description))
      rows.push({ key: `scenario:${id}`, label: scenarioLabel, description });
    const groups: [string, Map<string, string>, Record<string, DescriptionOverride>?][] = [
      ['Subprocess', processNames, overrides.processes],
      ['Model node', nodeNames, overrides.nodes],
    ];
    for (const [kind, names, patches] of groups) {
      for (const [hostId, patch] of Object.entries(patches ?? {})) {
        const description = patch?.description;
        if (description !== null && typeof description !== 'string') continue;
        const host = patch?.name ?? names.get(hostId) ?? hostId;
        rows.push({
          key: `scenario:${id}:${kind}:${hostId}`,
          label: `${scenarioLabel} · ${kind} override · ${host}`,
          description,
        });
      }
    }
  }
  return rows;
}

export function StudioPlayerModelContentReview({ graph }: { graph: Graph }) {
  const [open, setOpen] = useState(false);
  const rows = useMemo(() => modelDescriptions(graph), [graph]);
  if (!rows.length) return null;

  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Included model descriptions</summary>
      {open && (
        <dl style={{ whiteSpace: 'pre-wrap' }}>
          {rows.map(({ key, label, description }) => (
            <div key={key}>
              <dt>
                <strong>{label}</strong>
              </dt>
              <dd>
                {description === ''
                  ? 'Empty description'
                  : (description ?? 'Clears the description')}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </details>
  );
}
