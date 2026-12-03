import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import type { WorkspaceBackup } from '../storage/database';
import { studioCastCollectionsPreference } from '../storage/studio-cast-collections-preference';
import { studioDevEnabled } from './feature';
import {
  getStudioProject,
  validateStudioGraph,
  type StudioEnvelope,
  type StudioProjectV1,
} from './document';

const projectFormat = 'visual-nerve-studio';
const workspaceFormat = 'visual-nerve-studio-workspace';

interface StudioWorkspaceFile {
  format: typeof workspaceFormat;
  formatVersion: 1;
  backup: WorkspaceBackup;
}

export class StudioTransferError extends StorageError {
  constructor(message: string) {
    super(422, message);
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasStudio(diagram: unknown): boolean {
  return record(diagram) && record(diagram.settings) && Object.hasOwn(diagram.settings, 'studio');
}

export function projectTransferHasStudioOriginals(diagram: unknown): boolean {
  const project = record(diagram) && record(diagram.settings) && diagram.settings.studio;
  return (
    record(project) &&
    project.schemaVersion === 1 &&
    [project.assets, project.mediaAssets].some((assets) => Array.isArray(assets) && assets.length)
  );
}

export async function verifyStudioTransferOriginals(
  collections: readonly Pick<StudioProjectV1, 'assets' | 'mediaAssets'>[],
  signal?: AbortSignal,
) {
  const images = collections.flatMap(({ assets }) => assets);
  if (images.length) {
    const { verifyStudioImageAssets } = await import('./images');
    await verifyStudioImageAssets(images, signal);
  }
  const media = collections.flatMap(({ mediaAssets }) => mediaAssets ?? []);
  if (media.length) {
    const { verifyStudioMediaAssets } = await import('./media-assets');
    await verifyStudioMediaAssets(media, signal);
  }
  signal?.throwIfAborted();
}

export async function verifyStudioProjectTransferOriginals(graph: Graph, signal?: AbortSignal) {
  validateStudioGraph(graph);
  const project = getStudioProject(graph);
  if (project) await verifyStudioTransferOriginals([project], signal);
}

function requireStudioDev() {
  if (!studioDevEnabled)
    throw new StudioTransferError(
      'Open this file in the Visual Nerve Studio development workspace.',
    );
}

function nativeGraph(value: unknown): Graph {
  if (
    !record(value) ||
    value.format !== 'visual-nerve' ||
    value.formatVersion !== 1 ||
    !Array.isArray(value.nodes) ||
    !Array.isArray(value.edges) ||
    !Array.isArray(value.owners)
  )
    throw new StorageError(422, 'Choose a Visual Nerve JSON export (formatVersion 1).');
  return value as unknown as Graph;
}

export function encodeProjectTransfer(graph: Graph): Graph | StudioEnvelope {
  if (!hasStudio(graph.diagram)) return graph;
  requireStudioDev();
  validateStudioGraph(graph);
  return { format: projectFormat, formatVersion: 1, graph };
}

export function decodeProjectTransfer(value: unknown): Graph {
  if (record(value) && value.format === projectFormat) {
    requireStudioDev();
    if (
      value.formatVersion !== 1 ||
      Object.keys(value).length !== 3 ||
      !Object.hasOwn(value, 'graph')
    )
      throw new StudioTransferError('Choose a supported Visual Nerve Studio project file.');
    const graph = nativeGraph(value.graph);
    if (!hasStudio(graph.diagram))
      throw new StudioTransferError('The Studio project file has no Studio project data.');
    validateStudioGraph(graph);
    return graph;
  }
  const graph = nativeGraph(value);
  if (hasStudio(graph.diagram))
    throw new StudioTransferError(
      'Import Studio project data from a Visual Nerve Studio project file.',
    );
  return graph;
}

function nativeBackup(value: unknown): WorkspaceBackup {
  if (
    !record(value) ||
    value.format !== 'visual-nerve-workspace' ||
    value.formatVersion !== 1 ||
    !['diagrams', 'nodes', 'edges', 'owners', 'settings', 'templates'].every((field) =>
      Array.isArray(value[field]),
    )
  )
    throw new StorageError(422, 'Choose a valid Visual Nerve workspace backup.');
  return value as unknown as WorkspaceBackup;
}

function embeddedGraphs(backup: WorkspaceBackup): Graph[] {
  return [
    ...backup.templates.flatMap((template) => (template?.graph ? [template.graph] : [])),
    ...(Array.isArray(backup.history?.contents)
      ? backup.history.contents.flatMap((content) => (content?.graph ? [content.graph] : []))
      : []),
  ];
}

export function workspaceBackupContainsStudio(backup: WorkspaceBackup): boolean {
  return (
    backup.diagrams.some(hasStudio) ||
    backup.settings.some((setting) => setting?.key === studioCastCollectionsPreference) ||
    embeddedGraphs(backup).some((graph) => hasStudio(graph.diagram))
  );
}

export function workspaceBackupHasStudioOriginals(backup: WorkspaceBackup): boolean {
  return (
    backup.diagrams.some(projectTransferHasStudioOriginals) ||
    embeddedGraphs(backup).some((graph) => projectTransferHasStudioOriginals(graph.diagram))
  );
}

function validateStudioBackup(backup: WorkspaceBackup) {
  const graphs = new Map<string, Graph>();
  for (const diagram of backup.diagrams) {
    if (!hasStudio(diagram)) continue;
    graphs.set(diagram.id, {
      format: 'visual-nerve',
      formatVersion: 1,
      diagram,
      nodes: [],
      edges: [],
      owners: [],
    });
  }
  for (const node of backup.nodes) {
    if (node) graphs.get(node.diagramId)?.nodes.push(node);
  }
  if (Array.isArray(backup.simulationModels)) {
    for (const simulation of backup.simulationModels) {
      const graph = simulation && graphs.get(simulation.diagramId);
      if (graph) graph.simulation = simulation.model;
    }
  }
  const studioGraphs = [
    ...graphs.values(),
    ...embeddedGraphs(backup)
      .filter((graph) => hasStudio(graph.diagram))
      .map(nativeGraph),
  ];
  for (const graph of studioGraphs) validateStudioGraph(graph);
  return studioGraphs;
}

export async function verifyStudioWorkspaceTransferOriginals(
  backup: WorkspaceBackup,
  signal?: AbortSignal,
) {
  const projects = validateStudioBackup(backup).flatMap((graph) => getStudioProject(graph) ?? []);
  await verifyStudioTransferOriginals(projects, signal);
}

export function isWorkspaceTransfer(value: unknown): boolean {
  return (
    record(value) && (value.format === 'visual-nerve-workspace' || value.format === workspaceFormat)
  );
}

export function encodeWorkspaceTransfer(
  backup: WorkspaceBackup,
): WorkspaceBackup | StudioWorkspaceFile {
  if (!workspaceBackupContainsStudio(backup)) return backup;
  requireStudioDev();
  validateStudioBackup(backup);
  return { format: workspaceFormat, formatVersion: 1, backup };
}

export function decodeWorkspaceTransfer(value: unknown): WorkspaceBackup {
  if (record(value) && value.format === workspaceFormat) {
    requireStudioDev();
    if (
      value.formatVersion !== 1 ||
      Object.keys(value).length !== 3 ||
      !Object.hasOwn(value, 'backup')
    )
      throw new StudioTransferError('Choose a supported Visual Nerve Studio workspace backup.');
    const backup = nativeBackup(value.backup);
    if (!workspaceBackupContainsStudio(backup))
      throw new StudioTransferError('The Studio workspace backup has no Studio project data.');
    validateStudioBackup(backup);
    return backup;
  }
  const backup = nativeBackup(value);
  if (workspaceBackupContainsStudio(backup))
    throw new StudioTransferError(
      'Restore Studio data from a Visual Nerve Studio workspace backup.',
    );
  return backup;
}
