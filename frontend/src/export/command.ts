import type { Graph } from '../model/types';
import { StorageError } from '../model/errors';
import { SvgExportError } from './svg-job-types';
import { markdown } from './semantic';
import { checkExportActive, waitForExport, type ExportGuard } from './guard';

/** Read-only export: SVG rendering is lazy and never opens or changes a project. */
export async function exportCommand(
  graph: Graph,
  data: Record<string, unknown>,
  guard?: ExportGuard,
) {
  await checkExportActive(guard);
  if (typeof data.format !== 'string' || !['json', 'markdown', 'svg'].includes(data.format))
    throw new StorageError(422, 'Choose json, markdown or svg for diagram export.');
  if (data.format !== 'svg') {
    if (Object.keys(data).some((key) => !['diagramId', 'format'].includes(key)))
      throw new StorageError(422, 'Export options are available only for SVG.');
    if (data.format === 'json' && graph.diagram.settings.studio !== undefined)
      throw new StorageError(
        422,
        'Use Studio or POST /studio/project-exports to export the complete project JSON.',
      );
    return data.format === 'markdown' ? markdown(graph) : graph;
  }
  if (
    Object.keys(data).some(
      (key) => !['diagramId', 'format', 'scope', 'nodeIds', 'transparentBackground'].includes(key),
    )
  )
    throw new StorageError(422, 'Unsupported SVG export option.');
  const transparentBackground = data.transparentBackground;
  if (transparentBackground !== undefined && typeof transparentBackground !== 'boolean')
    throw new StorageError(422, 'SVG transparentBackground must be a boolean.');
  const scope = data.scope === undefined ? 'complete' : data.scope;
  if (scope !== 'complete' && scope !== 'viewport' && scope !== 'selected')
    throw new StorageError(422, 'SVG scope must be complete, viewport or selected.');
  const nodes = new Set(graph.nodes.map((node) => node.id));
  if (data.nodeIds !== undefined && scope !== 'selected')
    throw new StorageError(422, 'SVG nodeIds requires selected scope.');
  if (
    scope === 'selected' &&
    (!Array.isArray(data.nodeIds) ||
      !data.nodeIds.length ||
      data.nodeIds.length > 20000 ||
      data.nodeIds.some((id) => typeof id !== 'string' || !nodes.has(id)) ||
      new Set(data.nodeIds).size !== data.nodeIds.length)
  )
    throw new StorageError(422, 'Choose unique existing node UUIDs for selected SVG export.');
  const { shouldUseBackgroundSVG } = await waitForExport(import('./svg-jobs'), guard);
  if (shouldUseBackgroundSVG(graph))
    throw new SvgExportError(
      'SVG_BACKGROUND_REQUIRED',
      'This diagram needs a background SVG export. Start POST /exports/svg, poll its status, and retrieve the complete result in chunks.',
      409,
    );
  const { graphSVG } = await waitForExport(import('./svg'), guard);
  await checkExportActive(guard);
  const svg = await graphSVG(
    graph,
    scope,
    (data.nodeIds ?? []) as string[],
    guard,
    undefined,
    transparentBackground,
  );
  if (new TextEncoder().encode(svg).byteLength > 16 * 1024 * 1024)
    throw new SvgExportError(
      'SVG_BACKGROUND_REQUIRED',
      'The synchronous SVG exceeds 16 MiB. Use POST /exports/svg and retrieve its result in chunks.',
      409,
    );
  await checkExportActive(guard);
  return svg;
}
