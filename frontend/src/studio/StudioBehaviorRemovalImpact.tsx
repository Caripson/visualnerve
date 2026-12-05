import { getBehaviorLibrary } from '../behaviors/document';
import type { Graph } from '../model/types';
import type { StudioProjectV1 } from './document';

export function StudioBehaviorRemovalImpact({
  graph,
  project,
  definitionId,
}: {
  graph: Graph;
  project?: StudioProjectV1;
  definitionId: string;
}) {
  if (graph.diagram.settings.studio !== undefined && !project)
    return <p>Update Visual Nerve to see this definition’s Studio attachments.</p>;

  const stageAttachments =
    project?.behaviorInstances?.filter((instance) => instance.definitionId === definitionId) ?? [];
  const spanCount = stageAttachments.filter(({ spanId }) => spanId !== undefined).length;
  const frameCount =
    project?.frameBehaviors?.filter((instance) => instance.definitionId === definitionId).length ??
    0;
  const nativeCount = getBehaviorLibrary(graph).bindings.filter(
    (binding) => binding.definitionId === definitionId,
  ).length;
  const counts = [
    { label: 'Stage sprites', count: stageAttachments.length - spanCount },
    { label: 'Score spans', count: spanCount },
    { label: 'Score frames', count: frameCount },
    { label: 'Diagram or model', count: nativeCount },
  ].filter(({ count }) => count > 0);

  return counts.length ? (
    <ul aria-label="Behavior attachments to remove">
      {counts.map(({ label, count }) => (
        <li key={label}>
          {label} ({count})
        </li>
      ))}
    </ul>
  ) : (
    <p>No saved attachments.</p>
  );
}
