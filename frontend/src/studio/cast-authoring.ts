import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { withStudioProject } from './authoring';
import { getStudioProject } from './document';
import { removeUnusedStudioAsset } from './images';

function castMember(graph: Graph, id: string) {
  const project = getStudioProject(graph);
  const member = project?.cast.find((item) => item.id === id);
  if (!project || !member) throw new StorageError(422, 'Choose a member from this project’s Cast.');
  return { project, member };
}

export function renameStudioCastMember(graph: Graph, id: string, name: string): Graph {
  const { project, member } = castMember(graph, id);
  const nextName = name.trim();
  if (!nextName) throw new StorageError(422, 'Enter a Cast member name.');
  if (nextName === member.name) return graph;
  return withStudioProject(graph, {
    ...project,
    cast: project.cast.map((item) => (item === member ? { ...item, name: nextName } : item)),
  });
}

export function deleteStudioCastMember(graph: Graph, id: string): Graph {
  const { project, member } = castMember(graph, id);
  if (project.sprites.some(({ castId }) => castId === id))
    throw new StorageError(422, 'Remove the sprites that use this Cast member before deleting it.');

  const cast = project.cast.filter((item) => item !== member);
  const assets =
    member.content.kind === 'asset'
      ? removeUnusedStudioAsset(project.assets, cast, member.content.assetId)
      : project.assets;
  return withStudioProject(graph, { ...project, cast, assets });
}
