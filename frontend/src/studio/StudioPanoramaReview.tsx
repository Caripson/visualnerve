import type { StudioPanorama } from './document';

const degrees = (value: number) => +value.toFixed(2) + '°';

export function StudioPanoramaReview({ content }: { content: StudioPanorama }) {
  const views = new Map(content.nodes.map(({ id, name }) => [id, name]));
  return (
    <>
      <p>
        Starts in {views.get(content.startNodeId)} · {content.widthPx} × {content.heightPx} px
      </p>
      {content.nodes.map((node) => (
        <details key={node.id}>
          <summary>
            View {node.id} · {node.name} · Hotspots ({node.hotspots.length})
          </summary>
          <p>
            Pan {degrees(node.pan)} · Tilt {degrees(node.tilt)} · Field of view{' '}
            {degrees(node.fieldOfView)}
          </p>
          {!!node.hotspots.length && (
            <ul>
              {node.hotspots.map((spot) => (
                <li key={spot.id}>
                  {spot.id} · {spot.name} → {views.get(spot.targetNodeId)} (view {spot.targetNodeId}
                  ){spot.disabled && ' · Disabled'}
                  <p>
                    Pan {degrees(spot.pan)} · Tilt {degrees(spot.tilt)} · {degrees(spot.width)} ×{' '}
                    {degrees(spot.height)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </details>
      ))}
    </>
  );
}
