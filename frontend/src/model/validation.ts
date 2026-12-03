import { diagramTypes, isValidNodeTitle, nodeKinds, type Graph, type Owner } from './types';
import type { CsvDataset } from '../data/types';
import {
  analysisForDataset,
  graphDatasets,
  isGeneratedCsvNode,
  validateDataModel,
} from '../data/model';
import {
  validateExploration,
  validateNamedAnalysisViews,
  validateFilters,
} from '../analysis/types';
import { getCsvNode, validateAnalysis, validateCsvNode, validateDataset } from '../data/csv';
import { drawingLimits, type DrawingLayer } from '../drawing/types';
import { validateSpatialGraph } from '../spatial/types';
import { validateSqlQueryGraph } from '../sql/query-schema';
import { validateCodeGraph } from '../code/schema';
import { StorageError } from './errors';
import { validatePresentation } from '../presentation/types';
import { validateStoryboard } from '../presentation/storyboard';
import { validateOverviewConfig } from '../overview/types';
import { validateBuildSpecification } from '../export/build-specification';
import { validateBehaviorLibrary } from '../behaviors/document';
import { validateStudioGraph } from '../studio/document';
import { validateSimulationGraph } from '../simulation/document';
import { getIbmSymbol } from '../flowchart/ibm-symbols';
import { canvasGuideLimit, isCanvasGuide, isRulerOrigin } from './canvas-guides';
import { validateNodeBackgroundColor } from './node-appearance';
import {
  validateNodeNotation,
  validateEdgeNotation,
  validateNotationProfile,
  validateNotationGraph,
  NotationValidationError,
} from '../notation/validation';

export { StorageError } from './errors';
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const requireValue = (condition: unknown, message: string) => {
  if (!condition) throw new StorageError(422, message);
};
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
function validateFields(entity: object, label: string, textFields: string[], tags = false) {
  requireValue(object(entity), `Invalid ${label.toLowerCase()}.`);
  const fields = entity as Record<string, unknown>;
  requireValue(object(fields.metadata), `${label} metadata must be an object.`);
  if (tags)
    requireValue(
      Array.isArray(fields.tags) && fields.tags.every((tag) => typeof tag === 'string'),
      `${label} tags must be an array of strings.`,
    );
  for (const field of textFields)
    requireValue(
      fields[field] === undefined || typeof fields[field] === 'string',
      `${label} ${field} must be text.`,
    );
}
export function validateDrawingLayer(value: unknown): asserts value is DrawingLayer {
  requireValue(
    value && typeof value === 'object' && !Array.isArray(value),
    'Invalid drawing layer.',
  );
  const layer = value as DrawingLayer;
  requireValue(
    layer.version === 1 && typeof layer.visible === 'boolean' && Array.isArray(layer.strokes),
    'Unsupported or invalid drawing layer.',
  );
  requireValue(layer.strokes.length <= drawingLimits.strokes, 'Drawing has too many strokes.');
  const ids = new Set<string>();
  let points = 0;
  for (const stroke of layer.strokes) {
    requireValue(
      stroke && typeof stroke === 'object' && !Array.isArray(stroke),
      'Invalid drawing stroke.',
    );
    requireValue(
      typeof stroke.id === 'string' && uuid.test(stroke.id),
      'Drawing stroke id must be a UUID.',
    );
    requireValue(!ids.has(stroke.id), 'Duplicate drawing stroke id.');
    ids.add(stroke.id);
    requireValue(
      typeof stroke.color === 'string' &&
        /^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(stroke.color),
      'Drawing color must use a hex color.',
    );
    requireValue(
      Number.isFinite(stroke.width) && stroke.width >= 1 && stroke.width <= 32,
      'Drawing width must be between 1 and 32.',
    );
    requireValue(
      Array.isArray(stroke.points) &&
        stroke.points.length > 0 &&
        stroke.points.length <= drawingLimits.pointsPerStroke,
      'Drawing stroke must contain between 1 and 20,000 points.',
    );
    points += stroke.points.length;
    requireValue(points <= drawingLimits.points, 'Drawing has too many points.');
    requireValue(
      stroke.points.every(
        (point) =>
          Array.isArray(point) &&
          point.length === 2 &&
          point.every((coordinate) => Number.isFinite(coordinate) && Math.abs(coordinate) <= 1e8),
      ),
      'Invalid drawing coordinates.',
    );
  }
}
function validateBase(entity: { version: number; createdAt: string; updatedAt: string }) {
  requireValue(
    Number.isSafeInteger(entity.version) &&
      entity.version > 0 &&
      typeof entity.createdAt === 'string' &&
      typeof entity.updatedAt === 'string' &&
      Number.isFinite(Date.parse(entity.createdAt)) &&
      Number.isFinite(Date.parse(entity.updatedAt)),
    'Invalid entity version or timestamps.',
  );
}
export function validateOwner(owner: Owner) {
  validateFields(owner, 'Owner', ['externalId', 'email', 'team', 'role']);
  validateBase(owner);
  requireValue(typeof owner.color === 'string', 'Owner color must be text.');
  requireValue(uuid.test(owner.id), 'Owner id must be a UUID.');
  requireValue(
    typeof owner.name === 'string' && owner.name.trim() && owner.name.length <= 300,
    'Owner name is required and limited to 300 characters.',
  );
  requireValue(
    ['person', 'team', 'department', 'system', 'organization', 'external'].includes(owner.kind),
    'Unsupported owner kind.',
  );
}
/** Safe field shapes before repository normalization or diagram projections. */
export function validateGraphFields(graph: Graph) {
  requireValue(
    object(graph) &&
      object(graph.diagram) &&
      [graph.nodes, graph.edges, graph.owners].every(Array.isArray),
    'Invalid graph structure.',
  );
  validateBase(graph.diagram);
  validateFields(graph.diagram, 'Diagram', ['description', 'folder'], true);
  requireValue(typeof graph.diagram.favorite === 'boolean', 'Invalid diagram favorite flag.');
  requireValue(object(graph.diagram.settings), 'Invalid diagram settings.');
  const { canvasGuides, rulerOrigin, showRulers } = graph.diagram.settings;
  if (canvasGuides !== undefined)
    requireValue(
      Array.isArray(canvasGuides) &&
        canvasGuides.length <= canvasGuideLimit &&
        canvasGuides.every(isCanvasGuide) &&
        new Set(canvasGuides.map((guide) => guide.id)).size === canvasGuides.length,
      'Invalid canvas guides.',
    );
  if (rulerOrigin !== undefined) requireValue(isRulerOrigin(rulerOrigin), 'Invalid ruler origin.');
  if (showRulers !== undefined)
    requireValue(typeof showRulers === 'boolean', 'Invalid ruler visibility.');
  if (graph.diagram.collaboration !== undefined) validateCollaboration(graph.diagram.collaboration);
  if (graph.diagram.analytics !== undefined) validateAnalytics(graph.diagram.analytics);
  if (graph.diagram.notation !== undefined) validateNotationProfile(graph.diagram.notation);
  // Validate native JSON fields before specialized projections inspect metadata
  // or the UI assumes tags/text are safe to render.
  for (const [index, node] of graph.nodes.entries()) {
    validateFields(
      node,
      'Node',
      [
        'externalId',
        'description',
        'notes',
        'url',
        'status',
        'color',
        'startDate',
        'endDate',
        'dueDate',
      ],
      true,
    );
    requireValue(typeof node.collapsed === 'boolean', 'Invalid node collapsed flag.');
    if (node.flowchartSymbol !== undefined && node.notation !== undefined)
      throw new NotationValidationError(
        `nodes.${index}.notation`,
        'Notation and an IBM flowchart symbol cannot be set on the same node.',
      );
    requireValue(
      node.flowchartSymbol === undefined || !!getIbmSymbol(node.flowchartSymbol),
      'Unsupported IBM flowchart symbol.',
    );
    if (node.notation !== undefined) validateNodeNotation(node.notation);
    validateNodeBackgroundColor(node.backgroundColor, `nodes.${index}.backgroundColor`);
    // API null aliases clear ownership or detach a parent before normalization.
    for (const field of ['ownerId', 'parentId'] as const)
      requireValue(
        node[field] == null || typeof node[field] === 'string',
        `Node ${field} must be text.`,
      );
    requireValue(
      Array.isArray(node.ownerIds) && node.ownerIds.every((id) => typeof id === 'string'),
      'Invalid owner references.',
    );
  }
  for (const edge of graph.edges) {
    validateFields(edge, 'Connection', ['externalId', 'label', 'description']);
    if (edge.notation !== undefined) validateEdgeNotation(edge.notation);
  }
  for (const owner of graph.owners) validateOwner(owner);
}
export function validateGraph(graph: Graph, trustedDataset?: CsvDataset | CsvDataset[]) {
  validateGraphFields(graph);
  requireValue(
    graph.format === 'visual-nerve' && graph.formatVersion === 1,
    'Unsupported graph format.',
  );
  requireValue(uuid.test(graph.diagram.id), 'Diagram id must be a UUID.');
  requireValue(
    typeof graph.diagram.name === 'string' &&
      graph.diagram.name.trim() &&
      graph.diagram.name.length <= 500,
    'Diagram name is required and limited to 500 characters.',
  );
  requireValue(diagramTypes.includes(graph.diagram.type), 'Unsupported diagram mode.');
  requireValue(
    graph.diagram.settings &&
      typeof graph.diagram.settings === 'object' &&
      !Array.isArray(graph.diagram.settings),
    'Invalid diagram settings.',
  );
  const drawing = graph.diagram.settings.drawing;
  // Settings have always allowed custom keys. Only recognizable drawing-layer
  // contracts reserve this field; older freeform values remain intact.
  if (drawing && typeof drawing === 'object' && !Array.isArray(drawing)) {
    const candidate = drawing as unknown as Record<string, unknown>;
    if (
      (candidate.version === 1 && ('visible' in candidate || 'strokes' in candidate)) ||
      ('visible' in candidate && 'strokes' in candidate)
    )
      validateDrawingLayer(drawing);
  }
  const sources = graphDatasets(graph);
  if (graph.diagram.settings.presentation !== undefined)
    validatePresentation(graph.diagram.settings.presentation, graph);
  if (graph.diagram.settings.storyboard !== undefined)
    validateStoryboard(graph.diagram.settings.storyboard, graph);
  if (graph.diagram.settings.overview !== undefined)
    validateOverviewConfig(graph.diagram.settings.overview);
  if (graph.diagram.settings.buildSpecification !== undefined)
    validateBuildSpecification(graph.diagram.settings.buildSpecification);
  if (graph.diagram.settings.behaviors !== undefined)
    validateBehaviorLibrary(graph.diagram.settings.behaviors);
  validateStudioGraph(graph);
  const trusted = new Set(
    Array.isArray(trustedDataset) ? trustedDataset : trustedDataset ? [trustedDataset] : [],
  );
  try {
    validateNotationGraph(graph);
    validateSpatialGraph(graph);
    validateSimulationGraph(graph);
    validateSqlQueryGraph(graph);
    validateCodeGraph(graph);
    validateDataModel(graph);
    for (const dataset of sources) {
      if (!trusted.has(dataset)) validateDataset(dataset);
      requireValue(
        dataset.diagramId === graph.diagram.id,
        'CSV dataset belongs to another diagram.',
      );
    }
    if (graph.diagram.settings.csvAnalysis !== undefined) {
      requireValue(graph.dataset, 'CSV analysis requires its source dataset.');
      validateAnalysis(graph.dataset!, graph.diagram.settings.csvAnalysis);
    }
    if (graph.diagram.settings.analysisFilters !== undefined)
      validateFilters(graph.diagram.settings.analysisFilters);
    if (graph.diagram.settings.relationshipExploration !== undefined)
      validateExploration(graph.diagram.settings.relationshipExploration);
    if (graph.diagram.settings.namedAnalysisViews !== undefined)
      validateNamedAnalysisViews(
        graph,
        graph.diagram.settings.namedAnalysisViews,
        validateDataModel,
      );
  } catch (error) {
    if (error instanceof StorageError) throw error;
    throw new StorageError(422, (error as Error).message);
  }
  const owners = new Set<string>();
  for (const owner of graph.owners) {
    validateOwner(owner);
    requireValue(!owners.has(owner.id), 'Duplicate owner id.');
    owners.add(owner.id);
  }
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  requireValue(nodes.size === graph.nodes.length, 'Duplicate node id.');
  const externalNodes = new Set<string>();
  for (const node of graph.nodes) {
    validateBase(node);
    requireValue(Array.isArray(node.ownerIds), 'Invalid owner references.');
    requireValue(
      uuid.test(node.id) && node.diagramId === graph.diagram.id,
      'Node must belong to its diagram and have a UUID.',
    );
    requireValue(
      isValidNodeTitle(node.title),
      'Node title is required and limited to 1000 characters.',
    );
    requireValue(nodeKinds.includes(node.nodeType), 'Unsupported node type.');
    requireValue(
      [node.x, node.y, node.width, node.height].every(
        (value) => Number.isFinite(value) && Math.abs(value) <= 1e8,
      ) &&
        node.width >= 40 &&
        node.height >= 30,
      'Invalid node coordinates or dimensions.',
    );
    requireValue(
      node.ownerIds.every((id) => owners.has(id)),
      'Unknown owner.',
    );
    for (const date of [node.startDate, node.endDate, node.dueDate]) {
      if (!date) continue;
      requireValue(
        /^\d{4}-\d{2}-\d{2}$/.test(date) &&
          Number.isFinite(Date.parse(date)) &&
          new Date(date).toISOString().slice(0, 10) === date,
        'Dates must use valid YYYY-MM-DD values.',
      );
    }
    requireValue(
      !node.startDate || !node.endDate || node.startDate <= node.endDate,
      'End date cannot precede start date.',
    );
    if (node.url) {
      let valid = false;
      try {
        const url = new URL(node.url);
        valid = ['http:', 'https:'].includes(url.protocol) && !!url.host;
      } catch {
        /* Invalid URL. */
      }
      requireValue(valid, 'URL must be an absolute http or https URL.');
    }
    if (node.externalId) {
      requireValue(!externalNodes.has(node.externalId), 'Duplicate external node id.');
      externalNodes.add(node.externalId);
    }
    const csv = node.metadata?.csv !== undefined ? getCsvNode(node) : undefined;
    if (
      node.metadata?.csv !== undefined &&
      (sources.length || graph.diagram.settings.csvAnalysis !== undefined || csv)
    ) {
      const dataset = sources.find((source) => source.id === csv?.datasetId);
      const analysis = dataset ? analysisForDataset(graph, dataset.id) : undefined;
      requireValue(csv && dataset && analysis, 'CSV node requires a valid source and analysis.');
      try {
        validateCsvNode(csv!);
      } catch (error) {
        throw new StorageError(422, (error as Error).message);
      }
      requireValue(csv!.datasetId === dataset!.id, 'CSV node refers to another dataset.');
      requireValue(csv!.groupKey === JSON.stringify(csv!.path), 'Invalid CSV group key.');
      requireValue(
        csv!.path.length <= 8 &&
          new Set(csv!.path.map((entry) => entry.columnId)).size === csv!.path.length &&
          csv!.path.every((entry) =>
            dataset!.columns.some((column) => column.id === entry.columnId),
          ) &&
          (!isGeneratedCsvNode(node) ||
            csv!.visible === false ||
            (csv!.path.length <= analysis!.levels.length &&
              csv!.path.every((entry, index) => entry.columnId === analysis!.levels[index]))) &&
          Number.isSafeInteger(csv!.rowCount) &&
          csv!.rowCount >= 0 &&
          csv!.rowCount <= dataset!.rows.length,
        'Invalid CSV group path or row count.',
      );
      requireValue(
        (!csv!.displayColumns ||
          csv!.displayColumns.every((id) => dataset!.columns.some((column) => column.id === id))) &&
          csv!.measures.every(
            (measure) =>
              (measure.columnId === undefined
                ? measure.operation === 'count'
                : dataset!.columns.some((column) => column.id === measure.columnId)) &&
              measure.numericCount + measure.missingCount + measure.invalidCount <= csv!.rowCount &&
              (measure.operation !== 'count' || measure.value === csv!.rowCount),
          ),
        'CSV measure counts do not match their group.',
      );
    }
  }
  const visited = new Set<string>();
  for (const node of graph.nodes) {
    const path = new Set<string>();
    let id: string | undefined = node.id;
    while (id && !visited.has(id)) {
      requireValue(!path.has(id), 'Parent cycle.');
      path.add(id);
      const parent = nodes.get(id);
      requireValue(parent, 'Unknown parent.');
      id = parent!.parentId;
    }
    path.forEach((id) => visited.add(id));
  }
  const edges = new Set<string>(),
    externalEdges = new Set<string>();
  for (const edge of graph.edges) {
    validateBase(edge);
    requireValue(typeof edge.edgeType === 'string', 'Connection type must be text.');
    requireValue(
      uuid.test(edge.id) &&
        edge.diagramId === graph.diagram.id &&
        nodes.has(edge.sourceNodeId) &&
        nodes.has(edge.targetNodeId),
      'Connection must refer to nodes in the same diagram.',
    );
    requireValue(!edges.has(edge.id), 'Duplicate connection id.');
    requireValue(
      ['forward', 'backward', 'both', 'none'].includes(edge.direction) &&
        ['solid', 'dashed', 'dotted'].includes(edge.style),
      'Invalid connection direction or style.',
    );
    edges.add(edge.id);
    if (edge.externalId) {
      requireValue(!externalEdges.has(edge.externalId), 'Duplicate external connection id.');
      externalEdges.add(edge.externalId);
    }
  }
}
import { validateCollaboration } from '../collaboration/model/validation';
import { validateAnalytics } from '../analytics/validation';
