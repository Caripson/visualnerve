import { memo } from 'react';
import type { GraphNode } from '../model/types';

export const StudioChartNodeOptions = memo(function StudioChartNodeOptions({
  nodes,
}: {
  nodes: readonly Pick<GraphNode, 'id' | 'title' | 'x' | 'y'>[];
}) {
  const counts = new Map<string, number>();
  for (const { title } of nodes) counts.set(title, (counts.get(title) ?? 0) + 1);
  return nodes.map(({ id, title, x, y }, index) => (
    <option key={id} value={id}>
      {title}
      {(counts.get(title) ?? 0) > 1 && ` · X ${Math.round(x)}, Y ${Math.round(y)} (${index + 1})`}
    </option>
  ));
});
