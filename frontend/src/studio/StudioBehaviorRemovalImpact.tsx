import type { StudioBehaviorRemovalReview } from './behavior-authoring';

export function StudioBehaviorRemovalImpact({ review }: { review: StudioBehaviorRemovalReview }) {
  if (review.unsupportedProject)
    return <p>Update Visual Nerve to see this definition’s Studio attachments.</p>;

  const { spriteBindings, frameBindings, sceneBindings, movieBindings, diagramBindings } = review;
  const spanCount = spriteBindings.filter(({ spanId }) => spanId !== undefined).length;
  const counts = [
    { label: 'Cast members', count: review.castBindings.length },
    { label: 'Stage sprites', count: spriteBindings.length - spanCount },
    { label: 'Score spans', count: spanCount },
    { label: 'Score frames', count: frameBindings.length },
    { label: 'Scenes', count: sceneBindings.length },
    { label: 'Movie', count: movieBindings.length },
    { label: 'Diagram or model', count: diagramBindings.length },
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
