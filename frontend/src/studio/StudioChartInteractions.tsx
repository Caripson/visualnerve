import type { GraphNode } from '../model/types';
import type { StudioProjectV1 } from './document';

export function StudioChartInteractions({
  node,
  project,
  onChange,
}: {
  node: GraphNode;
  project?: StudioProjectV1;
  onChange: (markerId: string) => void;
}) {
  const binding = project?.chartBindings?.find(({ nodeId }) => nodeId === node.id);
  const markers = project?.markers ?? [];
  const scenes = new Map(project?.scenes.map(({ id, name }) => [id, name]));
  return (
    <section className="studio-chart-behaviors" aria-label={`Behaviors for ${node.title}`}>
      <h3>Behaviors</h3>
      {markers.length ? (
        <label>
          <span>On click</span>
          <select
            aria-label="Go to marker"
            value={binding?.action.markerId ?? ''}
            onChange={(event) => onChange(event.currentTarget.value)}
          >
            <option value="">No action</option>
            {markers.map(({ id, name, sceneId }) => (
              <option value={id} key={id}>
                Go to {name}
                {scenes.size > 1 ? ` · ${scenes.get(sceneId)}` : ''}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p>Add a marker in Score to give this node a click action.</p>
      )}
    </section>
  );
}
