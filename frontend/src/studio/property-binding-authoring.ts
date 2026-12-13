import { stableJson } from '../history/codec';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { withStudioProject } from './authoring';
import { getStudioProject, StudioDocumentError, validateStudioPropertyBinding } from './document';
import {
  hasStudioPropertyBindingSource,
  type StudioPropertyBinding,
} from './property-binding-definition';

const bindingPath = 'diagram.settings.studio.propertyBindings';

export type StudioPropertyBindingEdit =
  | { kind: 'save'; binding: StudioPropertyBinding; original?: StudioPropertyBinding }
  | { kind: 'remove'; binding: StudioPropertyBinding };

export function upsertStudioPropertyBinding(
  graph: Graph,
  value: unknown,
  path = bindingPath,
): Graph {
  const project = getStudioProject(graph);
  if (!project) throw new StorageError(422, 'Open a supported Studio project first.');
  validateStudioPropertyBinding(value, path);
  const entries = project.propertyBindings ?? [];
  const previous = entries.find(({ id }) => id === value.id);
  if (previous && previous.spriteId !== value.spriteId)
    throw new StudioDocumentError(
      409,
      'STUDIO_ID_CONFLICT',
      `${path}.spriteId`,
      'This binding already belongs to another sprite.',
    );
  if (!hasStudioPropertyBindingSource(value.source, graph.simulation, project.bodies))
    throw new StudioDocumentError(
      422,
      'STUDIO_INVALID',
      `${path}.source`,
      'Choose a saved Work node or physics body in this project.',
    );
  if (previous && JSON.stringify(previous) === JSON.stringify(value)) return graph;
  const binding = structuredClone(value);
  return withStudioProject(graph, {
    ...project,
    propertyBindings: previous
      ? entries.map((entry) => (entry === previous ? binding : entry))
      : [...entries, binding],
  });
}

export function removeStudioPropertyBinding(graph: Graph, bindingId: string): Graph {
  const project = getStudioProject(graph);
  if (!project) return graph;
  const { propertyBindings = [], ...rest } = project;
  const remaining = propertyBindings.filter(({ id }) => id !== bindingId);
  if (remaining.length === propertyBindings.length) return graph;
  return withStudioProject(graph, {
    ...rest,
    ...(remaining.length ? { propertyBindings: remaining } : {}),
  });
}

export function applyReviewedStudioPropertyBinding(
  graph: Graph,
  edit: StudioPropertyBindingEdit,
): Graph {
  const saved = getStudioProject(graph)?.propertyBindings?.find(({ id }) => id === edit.binding.id);
  const revision = stableJson(saved);
  if (edit.kind === 'remove') {
    if (!saved) return graph;
    if (revision !== stableJson(edit.binding))
      throw new StorageError(409, 'This binding changed. Discard the removal and review it again.');
    return removeStudioPropertyBinding(graph, saved.id);
  }
  if (revision === stableJson(edit.binding)) return graph;
  if (revision !== stableJson(edit.original))
    throw new StorageError(
      409,
      'This binding changed. Cancel and reopen it to edit the saved values.',
    );
  return upsertStudioPropertyBinding(graph, edit.binding);
}
