import { useMemo, useState } from 'react';
import { Field } from '../components/Field';
import type { Graph } from '../model/types';
import './object-choices.css';

const searchPageSize = 25;

export function studioChartObjectChoices(nodes: Graph['nodes'], edges: Graph['edges']) {
  const nodeNames = new Map(nodes.map(({ id, title }) => [id, title || 'Untitled node']));
  return {
    nodeNames,
    nodes: [...nodeNames].map(([id, label]) => ({ id, label })),
    edges: edges.map(({ id, sourceNodeId, targetNodeId, label }) => {
      const endpoints = `${nodeNames.get(sourceNodeId) ?? 'Missing node'} → ${nodeNames.get(targetNodeId) ?? 'Missing node'}`;
      return { id, label: label ? `${label} · ${endpoints}` : endpoints };
    }),
  };
}

export function StudioObjectChoices({
  label,
  objects,
  selected,
  onToggle,
}: {
  label: string;
  objects: readonly { id: string; label: string }[];
  selected: readonly string[];
  onToggle: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(searchPageSize);
  const normalized = query.trim().toLocaleLowerCase();
  const matches = useMemo(
    () =>
      objects.filter(({ id, label }) => `${label} ${id}`.toLocaleLowerCase().includes(normalized)),
    [objects, normalized],
  );
  const picked = new Set(selected);
  return (
    <div className="studio-object-choices">
      <Field title={`Search ${label}`}>
        <input
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.currentTarget.value);
            setLimit(searchPageSize);
          }}
        />
      </Field>
      <small>{selected.length} selected</small>
      {matches.length ? (
        <ul aria-label={label}>
          {matches.slice(0, limit).map(({ id, label }) => (
            <li key={id}>
              <label>
                <input type="checkbox" checked={picked.has(id)} onChange={() => onToggle(id)} />
                <span>{label}</span>
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <p>No matching {label.toLocaleLowerCase()}.</p>
      )}
      {matches.length > limit && (
        <button type="button" onClick={() => setLimit(limit + searchPageSize)}>
          Show more {label.toLocaleLowerCase()}
        </button>
      )}
    </div>
  );
}
