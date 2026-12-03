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

/** Seed a restore's identity maps with its live graph. Archive importers add missing IDs. */
export function backupGraphIdentity(source: Graph, imported: Graph): BackupGraphIdentity {
  const pair = (before: readonly { id: string }[], after: readonly { id: string }[]) =>
    new Map(
      before.flatMap(({ id }, index) => (after[index] ? [[id, after[index].id] as const] : [])),
    );
  const identity: BackupGraphIdentity = {
    nodes: pair(source.nodes, imported.nodes),
    edges: pair(source.edges, imported.edges),
  };
  const before = getStudioProject(source);
  const after = getStudioProject(imported);
  if (before && after) {
    const studio = createStudioIdMap();
    const { keyframes, physics, colliders, ...collections } = studio;
    for (const key of Object.keys(collections) as (keyof typeof collections)[])
      for (const [from, to] of pair(before[key] ?? [], after[key] ?? [])) studio[key].set(from, to);
    for (const [index, track] of (before.tracks ?? []).entries())
      for (const [from, to] of pair(track.keyframes, after.tracks?.[index]?.keyframes ?? []))
        keyframes.set(from, to);
    if (before.physics && after.physics) physics.set(before.physics.id, after.physics.id);
    const beforeColliders = before.bodies?.map(({ collider }) => collider) ?? [];
    const afterColliders = after.bodies?.map(({ collider }) => collider) ?? [];
    for (const [from, to] of pair(beforeColliders, afterColliders)) colliders.set(from, to);
    identity.studio = studio;
  }
  return identity;
}
