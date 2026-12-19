import type { StudioBehaviorProperties } from './behavior-runtime';
import type { StudioProjectV1 } from './document';
import type { StudioPhysicsSnapshot } from './physics-runtime';

export function StudioPhysicsReadouts({
  project,
  live,
  properties,
}: {
  project: StudioProjectV1;
  live?: StudioPhysicsSnapshot;
  properties?: readonly StudioBehaviorProperties[];
}) {
  const states = new Map(live?.bodies.map((body) => [body.id, body]));
  return (
    <section className="studio-physics-readouts" aria-label="Physics values">
      {project.bodies?.map((body) => {
        if (body.type === 'static' || (live && !states.has(body.id))) return null;
        const sprite = project.sprites.find(({ bodyId }) => bodyId === body.id);
        const { velocity } = states.get(body.id) ?? body;
        const propertiesForSprite = sprite
          ? properties?.filter(({ spriteId }) => spriteId === sprite.id)
          : undefined;
        return (
          <div key={body.id}>
            <strong>{sprite?.name ?? 'Physics body'}</strong>
            {body.type === 'dynamic' && <span>{body.massKg} kg</span>}
            <span>Speed {Math.hypot(velocity.xMps, velocity.yMps).toFixed(2)} m/s</span>
            {propertiesForSprite?.flatMap(({ instanceId, values }) =>
              Object.entries(values).map(([name, value]) => (
                <span key={`${instanceId}:${name}`}>
                  {name[0]?.toUpperCase()}
                  {name.slice(1)}{' '}
                  {typeof value === 'object' ? JSON.stringify(value) : String(value)}
                </span>
              )),
            )}
          </div>
        );
      })}
    </section>
  );
}
