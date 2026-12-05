import type { Graph } from '../model/types';
import { createStudioIdMap, getStudioProject, type StudioIdMap } from '../studio/document';

interface BackupGraphIdentity {
  nodes: Map<string, string>;
  edges: Map<string, string>;
  studio?: StudioIdMap;
}

export interface BackupGraphMapping {
  sourceGraph: Graph;
  importedGraph: Graph;
  identity?: BackupGraphIdentity;
}

function pair(before: readonly { id: string }[], after: readonly { id: string }[]) {
  const unmatched = new Set(after.map(({ id }) => id));
  const pairs = new Map<string, string>();
  for (const { id } of before) if (unmatched.delete(id)) pairs.set(id, id);
  // Graph cloning changes IDs while preserving collection order.
  const copies = unmatched.values();
  for (const { id } of before) {
    if (pairs.has(id)) continue;
    const copy = copies.next();
    if (copy.done) break;
    pairs.set(id, copy.value);
  }
  return pairs;
}

/** Seed a restore's identity maps with its live graph. Archive importers add missing IDs. */
export function backupGraphIdentity(
  source: Graph,
  imported: Graph,
  studioIds?: StudioIdMap,
): BackupGraphIdentity {
  const identity: BackupGraphIdentity = {
    nodes: pair(source.nodes, imported.nodes),
    edges: pair(source.edges, imported.edges),
  };
  // The actual live map can include IDs that are currently present only in references.
  if (studioIds) return { ...identity, studio: studioIds };
  const before = getStudioProject(source);
  const after = getStudioProject(imported);
  if (before && after) {
    const studio = createStudioIdMap();
    const { keyframes, physics, colliders, ...collections } = studio;
    for (const key of Object.keys(collections) as (keyof typeof collections)[])
      for (const [from, to] of pair(before[key] ?? [], after[key] ?? [])) studio[key].set(from, to);
    const tracks = new Map(after.tracks?.map((track) => [track.id, track]));
    for (const track of before.tracks ?? []) {
      const importedTrack = tracks.get(studio.tracks.get(track.id) ?? '');
      for (const [from, to] of pair(track.keyframes, importedTrack?.keyframes ?? []))
        keyframes.set(from, to);
    }
    if (before.physics && after.physics) physics.set(before.physics.id, after.physics.id);
    const bodies = new Map(after.bodies?.map((body) => [body.id, body]));
    for (const body of before.bodies ?? []) {
      const importedBody = bodies.get(studio.bodies.get(body.id) ?? '');
      if (importedBody) colliders.set(body.collider.id, importedBody.collider.id);
    }
    identity.studio = studio;
  }
  return identity;
}
