import type { Scene, StudioMarker } from './document';

/** A marker's ID is stable across renames. Names are unique only within a scene. */
export function scoreMarkerOptions(
  markers: readonly StudioMarker[] = [],
  scenes: readonly Pick<Scene, 'id' | 'name'>[] = [],
) {
  const counts = new Map<string, number>();
  for (const { name } of markers) counts.set(name, (counts.get(name) ?? 0) + 1);
  const sceneNames = new Map(scenes.map(({ id, name }) => [id, name]));
  return new Map(
    markers.map(({ id, name, sceneId, frame }) => [
      id,
      counts.get(name)! > 1
        ? `${name} · ${sceneNames.get(sceneId) ?? 'Scene'} · Frame ${frame}`
        : name,
    ]),
  );
}
