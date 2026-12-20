import {
  behaviorDocumentLimits,
  getBehaviorLibrary,
  setBehaviorLibrary,
  validateBehaviorLibrary,
  type BehaviorDefinition,
} from '../behaviors/document';
import {
  BEHAVIOR_STUDIO_VERSION,
  compileBehavior,
  compileStudioBehavior,
  type BehaviorProgram,
} from '../behaviors/language';
import { stableJson } from '../history/codec';
import { StorageError } from '../model/errors';
import { blankGraph, type Graph } from '../model/types';
import { withStudioProject } from './authoring';
import {
  namedMediaReference,
  studioBehaviorMediaCatalog,
  studioBehaviorMediaReferences,
} from './behavior-media';
import {
  copyStudioDefinitions,
  remapStudioBehaviorDefinitionReferences,
  StudioBehaviorReferenceRemapError,
  studioBehaviorEventReferences,
  type StudioBehaviorEventTarget,
} from './behavior-reference-remap';
import {
  studioBehaviorStatements,
  studioBodyOperands,
  studioExploreOperands,
  studioScriptSelection,
} from './behavior-references';
import { remapFilmLoopCast } from './cast-reference-remap';
import {
  emptyStudioProject,
  getStudioProject,
  studioCastImageIds,
  studioCastImageReferences,
  studioCastMediaIds,
  studioCastMediaReferences,
  studioFilmLoopCastIds,
  studioBehaviorInstances,
  type CastMember,
  type StudioAssetV1,
  type StudioMarker,
  type StudioProjectV1,
} from './document';
import { studioMediaMetadataMatches, type StudioMediaAssetV1 } from './media-definition';

type CollectionMarker = { id: string; name: string };

export interface StudioCastCollection {
  formatVersion: 1;
  id: string;
  name: string;
  members: CastMember[];
  assets: StudioAssetV1[];
  mediaAssets: StudioMediaAssetV1[];
  behaviors: BehaviorDefinition[];
  /** Source marker labels for rebinding only. No scenes or playback state are saved. */
  markers: CollectionMarker[];
}

export interface StudioCastCollectionSelection {
  memberIds: readonly string[];
  behaviorIds: readonly string[];
}

export interface StudioCastCollectionBehaviorReference {
  kind:
    | 'node'
    | 'resource'
    | 'marker'
    | 'body'
    | 'collider'
    | 'control'
    | 'cast'
    | 'sprite'
    | 'scene'
    | 'span'
    | 'attachment'
    | 'unknown';
  name: string;
  value?: string;
  draft?: boolean;
  missing?: true;
}

export interface StudioCastCollectionImportPreview {
  members: { source: CastMember; name: string; marker?: CollectionMarker }[];
  behaviors: {
    source: BehaviorDefinition;
    name: string;
    references: StudioCastCollectionBehaviorReference[];
  }[];
}

export function studioCastCollectionImportReview(preview: StudioCastCollectionImportPreview) {
  return {
    members: preview.members.map(({ source, name, marker }) => ({
      id: source.id,
      name,
      ...(marker ? { marker } : {}),
    })),
    behaviors: preview.behaviors.map(({ source, name, references }) => ({
      id: source.id,
      name,
      references,
    })),
  };
}

export type StudioCastCollectionImportReview = ReturnType<typeof studioCastCollectionImportReview>;

export const studioCastCollectionLimits = { name: 120 } as const;
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const placeholderSceneId = '00000000-0000-0000-0000-000000000000';

function requireValue(value: unknown, message: string): asserts value {
  if (!value) throw new StorageError(422, message);
}

function readFields(value: unknown, required: readonly string[], optional: readonly string[] = []) {
  requireValue(
    value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      [Object.prototype, null].includes(Object.getPrototypeOf(value)) &&
      required.every((key) => Object.hasOwn(value, key)) &&
      Object.keys(value).every((key) => required.includes(key) || optional.includes(key)),
    'Invalid Cast collection fields.',
  );
  return value as Record<string, unknown>;
}

function collectionName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : '';
  requireValue(
    name && name.length <= studioCastCollectionLimits.name,
    `Enter a Cast collection name of up to ${studioCastCollectionLimits.name} characters.`,
  );
  return name;
}

export function studioCastCollectionNameKey(name: string) {
  return name.trim().normalize('NFC').toLowerCase();
}

export function appendStudioCastCollection(
  collections: StudioCastCollection[],
  saved: StudioCastCollection,
) {
  const key = studioCastCollectionNameKey(saved.name);
  if (collections.some((item) => studioCastCollectionNameKey(item.name) === key))
    throw new StorageError(409, 'A Cast collection with this name already exists.');
  return [...collections, saved];
}

function destinationName(source: string, names: Set<string>, limit?: number) {
  const base = source.trim();
  let candidate = base;
  for (let index = 2; names.has(studioCastCollectionNameKey(candidate)); index++) {
    const suffix = ` (${index})`;
    const stem =
      limit === undefined
        ? base
        : base
            .slice(0, limit - suffix.length)
            .replace(/[\uD800-\uDBFF]$/, '')
            .trimEnd();
    candidate = stem + suffix;
  }
  names.add(studioCastCollectionNameKey(candidate));
  return candidate;
}

export function uniqueStudioCastCollectionName(name: string, usedKeys: Set<string>) {
  return destinationName(name, usedKeys, studioCastCollectionLimits.name);
}

function supportedProject(graph: Graph): StudioProjectV1 {
  if (!Object.hasOwn(graph.diagram.settings, 'studio')) return emptyStudioProject();
  const project = getStudioProject(graph);
  requireValue(project, 'Open a supported Studio project first.');
  return project;
}

function requireSelection<T extends { id: string }>(
  available: readonly T[],
  selection: readonly string[],
  label: string,
): T[] {
  const ids = new Set(selection);
  const chosen = available.filter(({ id }) => ids.has(id));
  requireValue(chosen.length === ids.size, `A selected ${label} is no longer available.`);
  return chosen;
}

function selectedCastMembers(
  members: readonly CastMember[],
  selection: readonly string[],
  definitions: readonly BehaviorDefinition[],
  mediaAssets: readonly StudioMediaAssetV1[] = [],
) {
  const chosen = requireSelection(members, selection, 'Cast member');
  const ids = new Set(selection);
  for (const { content } of chosen)
    if (content.kind === 'filmLoop')
      for (const id of studioFilmLoopCastIds(content.source)) ids.add(id);
  let media: ReturnType<typeof studioBehaviorMediaCatalog> | undefined;
  for (const definition of definitions) {
    if (definition.version !== BEHAVIOR_STUDIO_VERSION) continue;
    for (const text of new Set([definition.source, definition.draftSource])) {
      if (!text) continue;
      const result = compileStudioBehavior(text, definition.version, undefined, definitions);
      if (!result.ok) continue;
      for (const reference of studioBehaviorMediaReferences(result.program)) {
        if (!('member' in reference)) continue;
        media ??= studioBehaviorMediaCatalog(members, mediaAssets);
        const { member, description } = namedMediaReference(media, reference);
        requireValue(
          member,
          `“${definition.name}” needs ${description} Cast member uniquely named “${reference.member}”.`,
        );
        ids.add(member.id);
      }
    }
  }
  return requireSelection(members, [...ids], 'Cast member');
}

function readDependencyIds(members: readonly CastMember[]) {
  const assets = new Set<string>();
  const mediaAssets = new Set<string>();
  const markers = new Set<string>();
  for (const { content } of members) {
    for (const id of studioCastImageIds(content)) assets.add(id);
    for (const id of studioCastMediaIds(content)) mediaAssets.add(id);
    if (content.kind === 'button' && content.action) markers.add(content.action.markerId);
  }
  return { assets, mediaAssets, markers };
}

export function validateStudioCastCollection(
  value: unknown,
): asserts value is StudioCastCollection {
  const collection = readFields(value, [
    'formatVersion',
    'id',
    'name',
    'members',
    'assets',
    'mediaAssets',
    'behaviors',
    'markers',
  ]);
  requireValue(collection.formatVersion === 1, 'Unsupported Cast collection version.');
  requireValue(
    typeof collection.id === 'string' && uuid.test(collection.id),
    'Invalid Cast collection ID.',
  );
  collectionName(collection.name);
  const { members, behaviors, assets, mediaAssets, markers } = collection;
  requireValue(
    Array.isArray(members) &&
      Array.isArray(behaviors) &&
      Array.isArray(assets) &&
      Array.isArray(mediaAssets) &&
      Array.isArray(markers),
    'Invalid Cast collection contents.',
  );
  requireValue(members.length || behaviors.length, 'Choose at least one Cast member or Behavior.');
  validateBehaviorLibrary({ definitions: behaviors, bindings: [] });
  for (const definition of behaviors)
    readFields(definition, ['id', 'name', 'version', 'source'], ['draftSource']);
  studioScriptSelection(
    behaviors,
    behaviors.map(({ id }) => id),
  );
  const markerEntries = markers.map((entry) => {
    const { id, name } = readFields(entry, ['id', 'name']);
    requireValue(
      typeof id === 'string' && uuid.test(id) && typeof name === 'string' && name.trim(),
      'Invalid source marker in Cast collection.',
    );
    return { id, name: id, sceneId: placeholderSceneId, frame: 0 };
  });

  // Use the canonical Studio schema for Cast content, original size/shape and dependency validation.
  // Marker labels are validated with a temporary scene that never leaves this check.
  const graph = blankGraph('Cast collection');
  graph.diagram.settings.studio = {
    ...emptyStudioProject(),
    assets,
    mediaAssets,
    cast: members,
    scenes: [{ id: placeholderSceneId, name: 'Source markers', frameCount: 1 }],
    markers: markerEntries,
  };
  const project = getStudioProject(graph);
  requireValue(project, 'The Cast collection has an invalid member, original or source marker.');
  const used = readDependencyIds(project.cast);
  requireValue(
    used.assets.size === assets.length &&
      used.mediaAssets.size === mediaAssets.length &&
      used.markers.size === markers.length,
    'The Cast collection includes an unused original or source marker.',
  );
}

export function readStudioCastCollections(value: unknown): StudioCastCollection[] {
  if (value === undefined) return [];
  const { formatVersion, collections } = readFields(value, ['formatVersion', 'collections']);
  requireValue(
    formatVersion === 1 && Array.isArray(collections),
    'Unsupported Cast collections format.',
  );
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const entry of collections) {
    validateStudioCastCollection(entry);
    const name = studioCastCollectionNameKey(entry.name);
    if (ids.has(entry.id) || names.has(name))
      throw new StorageError(409, 'Choose a unique Cast collection name and ID.');
    ids.add(entry.id);
    names.add(name);
  }
  return collections;
}

export function createStudioCastCollection(
  graph: Graph,
  name: string,
  selection: StudioCastCollectionSelection,
): StudioCastCollection {
  const project = supportedProject(graph);
  const definitions = studioScriptSelection(
    getBehaviorLibrary(graph).definitions,
    selection.behaviorIds,
  );
  const members = selectedCastMembers(
    project.cast,
    selection.memberIds,
    definitions,
    project.mediaAssets,
  );
  const used = readDependencyIds(members);
  const collection: StudioCastCollection = {
    formatVersion: 1,
    id: crypto.randomUUID(),
    name: collectionName(name),
    members: structuredClone(members),
    assets: structuredClone(project.assets.filter(({ id }) => used.assets.has(id))),
    mediaAssets: structuredClone(
      (project.mediaAssets ?? []).filter(({ id }) => used.mediaAssets.has(id)),
    ),
    behaviors: definitions.map(({ id, name, version, source, draftSource }) => ({
      id,
      name,
      version,
      source,
      ...(draftSource === undefined ? {} : { draftSource }),
    })),
    markers: (project.markers ?? [])
      .filter(({ id }) => used.markers.has(id))
      .map(({ id, name }) => ({ id, name })),
  };
  validateStudioCastCollection(collection);
  return collection;
}

type ReferenceKind = Exclude<StudioCastCollectionBehaviorReference['kind'], 'unknown'>;
const eventReferenceKinds = {
  bodies: 'body',
  colliders: 'collider',
  cast: 'cast',
  sprites: 'sprite',
  scenes: 'scene',
  spans: 'span',
  senderBindings: 'attachment',
} as const satisfies Record<StudioBehaviorEventTarget, ReferenceKind>;

type Operand = Extract<
  BehaviorProgram['handlers'][number]['body'][number],
  { kind: 'rename' }
>['target'];

function behaviorReferences(
  { name, source, draftSource, version }: BehaviorDefinition,
  definitions: readonly BehaviorDefinition[],
  destinationIds: Record<StudioBehaviorEventTarget, ReadonlySet<string>> & {
    exploreControls: ReadonlySet<string>;
  },
) {
  const references = new Map<string, StudioCastCollectionBehaviorReference>();
  for (const [text, draft] of [
    [source, false],
    [draftSource, true],
  ] as const) {
    if (!text?.trim()) continue;
    const result =
      version === BEHAVIOR_STUDIO_VERSION
        ? compileStudioBehavior(text, version, undefined, definitions)
        : compileBehavior(text, version);
    const add = (
      kind: StudioCastCollectionBehaviorReference['kind'],
      name: string,
      value?: string,
      missing = false,
    ) => {
      references.set(JSON.stringify([kind, name, value, draft]), {
        kind,
        name,
        ...(value === undefined ? {} : { value }),
        ...(draft ? { draft } : {}),
        ...(missing ? { missing: true } : {}),
      });
    };
    if (!result.ok) {
      add('unknown', name, result.error.message);
      continue;
    }
    const { program } = result;
    const parameters = new Map(program.parameters.map((parameter) => [parameter.name, parameter]));
    const stringDefault = (name: string) => {
      const value = parameters.get(name)?.defaultValue;
      return typeof value === 'string' ? value : undefined;
    };
    const operand = (kind: ReferenceKind, target: Operand, destinations?: ReadonlySet<string>) => {
      const report = (name: string, value?: string) =>
        add(
          kind,
          name,
          value,
          destinations !== undefined &&
            value !== undefined &&
            uuid.test(value) &&
            !destinations.has(value),
        );
      if (target.kind === 'parameter') report(target.name, stringDefault(target.name));
      else if (target.kind === 'literal' && typeof target.value === 'string')
        report(target.value, target.value);
      else if (target.kind === 'property') {
        const initial = destinations
          ? program.properties?.find(({ name }) => name === target.name)?.initialValue
          : undefined;
        report(target.name, typeof initial === 'string' ? initial : undefined);
      } else if (
        target.kind === 'local' ||
        target.kind === 'call' ||
        target.kind === 'global' ||
        target.kind === 'messageArgument'
      )
        report('Computed value');
      else if (target.kind === 'field' && destinations) report(target.name);
    };
    for (const { name, type } of program.parameters)
      if (type === 'node' || type === 'resource') add(type, name, stringDefault(name));
    for (const { member } of program.mediaCueMembers ?? []) add('cast', member);
    for (const { member } of program.directToStageMembers ?? []) add('cast', member);
    for (const name of program.spriteDirectToStageParameters ?? []) add('sprite', name);
    for (const name of program.mediaTrackParameters ?? []) add('sprite', name);
    for (const name of program.panoramaParameters ?? []) add('sprite', name);
    for (const name of program.spriteGeometryParameters ?? []) add('sprite', name);
    for (const { body } of program.handlers) {
      for (const statement of studioBehaviorStatements(body)) {
        switch (statement.kind) {
          case 'playSound':
          case 'queueSound':
            add('cast', statement.member);
            break;
          case 'gotoScoreMarker':
          case 'playScoreMarker':
            add('marker', statement.target.name, stringDefault(statement.target.name));
            break;
          case 'startTimer':
            if (statement.target) add('sprite', statement.target.name);
            break;
          case 'spriteSend':
            for (const target of statement.targets) add('sprite', target.name);
            break;
          case 'openReserve':
            operand('resource', statement.resource);
            break;
          case 'rename':
          case 'setStatus':
          case 'send':
            operand('node', statement.target);
            break;
          case 'connectNodes':
            operand('node', statement.source);
            operand('node', statement.target);
            break;
        }
      }
    }
    for (const target of studioBodyOperands(program))
      operand('body', target, destinationIds.bodies);
    for (const target of studioExploreOperands(program))
      operand('control', target, destinationIds.exploreControls);
    if (version === BEHAVIOR_STUDIO_VERSION)
      for (const { target, literals, parameters, computed } of studioBehaviorEventReferences(
        program,
      )) {
        const kind = eventReferenceKinds[target];
        if (computed) add(kind, 'Computed value');
        for (const { value } of literals)
          if (uuid.test(value)) add(kind, value, value, !destinationIds[target].has(value));
        for (const name of parameters) {
          const value = stringDefault(name);
          add(
            kind,
            name,
            value,
            value !== undefined && uuid.test(value) && !destinationIds[target].has(value),
          );
        }
      }
  }
  return [...references.values()];
}

export function previewStudioCastCollectionImport(
  graph: Graph,
  collection: StudioCastCollection,
  selection: StudioCastCollectionSelection,
): StudioCastCollectionImportPreview {
  const project = supportedProject(graph);
  const library = getBehaviorLibrary(graph);
  const memberNames = new Set(project.cast.map(({ name }) => studioCastCollectionNameKey(name)));
  const behaviorNames = new Set(
    library.definitions.map(({ name }) => studioCastCollectionNameKey(name)),
  );
  const markers = new Map(collection.markers.map((marker) => [marker.id, marker]));
  const definitions = studioScriptSelection(collection.behaviors, selection.behaviorIds);
  const members = selectedCastMembers(
    collection.members,
    selection.memberIds,
    definitions,
    collection.mediaAssets,
  );
  const destinationIds = {
    bodies: new Set(project.bodies?.map(({ id }) => id)),
    exploreControls: new Set(project.exploreControls?.map(({ id }) => id)),
    colliders: new Set(project.bodies?.map(({ collider }) => collider.id)),
    cast: new Set([...project.cast.map(({ id }) => id), ...members.map((m) => m.id)]),
    sprites: new Set(project.sprites.map(({ id }) => id)),
    scenes: new Set(project.scenes.map(({ id }) => id)),
    spans: new Set(project.spans.map(({ id }) => id)),
    senderBindings: new Set(studioBehaviorInstances(project).map(({ id }) => id)),
  };
  return {
    members: members.map((source) => {
      const marker =
        source.content.kind === 'button' && source.content.action
          ? markers.get(source.content.action.markerId)
          : undefined;
      return {
        source,
        name: destinationName(source.name, memberNames),
        ...(marker ? { marker } : {}),
      };
    }),
    behaviors: definitions.map((source) => ({
      source,
      name: destinationName(source.name, behaviorNames, behaviorDocumentLimits.name),
      references: behaviorReferences(source, collection.behaviors, destinationIds),
    })),
  };
}

function copyOriginals<T extends StudioAssetV1 | StudioMediaAssetV1>(
  originals: readonly T[],
  used: ReadonlySet<string>,
  destination: T[],
  nextId: () => string,
) {
  const copied = new Map<string, string>();
  for (const original of originals) {
    if (!used.has(original.id)) continue;
    const existing = destination.find(
      ({ sha256, data }) =>
        sha256.toLowerCase() === original.sha256.toLowerCase() || data === original.data,
    );
    if (existing) {
      const matchingMedia =
        'kind' in existing && 'kind' in original && studioMediaMetadataMatches(existing, original);
      requireValue(
        Object.keys(existing).length === Object.keys(original).length &&
          (Object.keys(original) as (keyof T)[]).every((key) => {
            if (key === 'id') return true;
            if (key === 'sha256')
              return existing.sha256.toLowerCase() === original.sha256.toLowerCase();
            if (matchingMedia && (key === 'durationMs' || key === 'widthPx' || key === 'heightPx'))
              return true;
            return existing[key] === original[key];
          }),
        'An existing Studio original has inconsistent data or metadata.',
      );
      copied.set(original.id, existing.id);
    } else {
      const id = nextId();
      destination.push({ ...original, id });
      copied.set(original.id, id);
    }
  }
  return copied;
}

export function matchesStudioCastMarker(saved: StudioMarker | undefined, reviewed: StudioMarker) {
  return (
    saved?.id === reviewed.id &&
    saved.name === reviewed.name &&
    saved.sceneId === reviewed.sceneId &&
    saved.frame === reviewed.frame
  );
}

export function importStudioCastCollection(
  graph: Graph,
  collection: StudioCastCollection,
  selection: StudioCastCollectionSelection,
  // The editor passes reviewed markers. Bridge callers pass IDs at a checked baseVersion.
  markerTargets: Readonly<Record<string, string | StudioMarker>> = {},
  reviewed?: StudioCastCollectionImportReview,
): { graph: Graph; memberIds: string[]; behaviorIds: string[] } {
  validateStudioCastCollection(collection);
  const project = supportedProject(graph);
  const library = getBehaviorLibrary(graph);
  const preview = previewStudioCastCollectionImport(graph, collection, selection);
  requireValue(
    preview.members.length || preview.behaviors.length,
    'Choose at least one Cast member or Behavior.',
  );
  const markers = new Map(project.markers?.map((marker) => [marker.id, marker]));
  const assignedMarkers = new Map<string, string>();
  for (const { source, marker } of preview.members) {
    if (!marker) continue;
    const target = Object.hasOwn(markerTargets, source.id) ? markerTargets[source.id] : undefined;
    const markerId = typeof target === 'string' ? target : target?.id;
    const saved = markerId === undefined ? undefined : markers.get(markerId);
    if (target && typeof target !== 'string' && !matchesStudioCastMarker(saved, target))
      throw new StorageError(
        409,
        `The destination Score marker for “${source.name}” changed. Choose it again.`,
      );
    if (!saved)
      throw new StorageError(422, `Choose a destination Score marker for “${source.name}”.`);
    assignedMarkers.set(source.id, saved.id);
  }
  requireValue(
    Object.keys(markerTargets).every((id) => assignedMarkers.has(id)),
    'Map destination markers only for selected Cast buttons with a source Score marker.',
  );
  if (reviewed && stableJson(reviewed) !== stableJson(studioCastCollectionImportReview(preview)))
    throw new StorageError(
      409,
      'The Cast import preview changed. Review the current names and references before importing.',
    );

  const used = readDependencyIds(preview.members.map(({ source }) => source));
  const ids = new Set(
    [
      ...project.cast,
      ...project.assets,
      ...(project.mediaAssets ?? []),
      ...library.definitions,
      ...collection.members,
      ...collection.assets,
      ...collection.mediaAssets,
      ...collection.behaviors,
    ].map(({ id }) => id),
  );
  const nextId = () => {
    let id = crypto.randomUUID();
    while (ids.has(id)) id = crypto.randomUUID();
    ids.add(id);
    return id;
  };
  const assets = [...project.assets];
  const mediaAssets = [...(project.mediaAssets ?? [])];
  const images = copyOriginals(collection.assets, used.assets, assets, nextId);
  const media = copyOriginals(collection.mediaAssets, used.mediaAssets, mediaAssets, nextId);
  const cast = preview.members.map(({ source, name }): CastMember => {
    const content = structuredClone(source.content);
    for (const reference of studioCastImageReferences(content))
      reference.assetId = images.get(reference.assetId)!;
    for (const reference of studioCastMediaReferences(content))
      reference.assetId = media.get(reference.assetId)!;
    if (content.kind === 'button' && content.action)
      content.action.markerId = assignedMarkers.get(source.id)!;
    return { id: nextId(), name, content };
  });
  const memberIds = new Map(
    preview.members.map(({ source }, index) => [source.id, cast[index].id]),
  );
  const soundNames = new Map<string, string>();
  for (const { source, name } of preview.members)
    if (
      source.name !== name &&
      (source.content.kind === 'media' || source.content.kind === 'animatedGif')
    )
      soundNames.set(source.name, name);
  for (const { content } of cast)
    if (content.kind === 'filmLoop') remapFilmLoopCast(content.source, (id) => memberIds.get(id)!);
  const definitions = copyStudioDefinitions(
    preview.behaviors.map(({ source, name }) => {
      try {
        return remapStudioBehaviorDefinitionReferences(
          { ...source, name },
          { cast: memberIds, soundNames },
          false,
          collection.behaviors,
          'defaults',
        );
      } catch (issue) {
        if (!(issue instanceof StudioBehaviorReferenceRemapError)) throw issue;
        throw new StorageError(409, `“${name}” (${issue.line}:${issue.column}): ${issue.message}`);
      }
    }),
    new Map(preview.behaviors.map(({ source }) => [source.id, nextId()])),
  );
  const nextLibrary = { ...library, definitions: [...library.definitions, ...definitions] };
  validateBehaviorLibrary(nextLibrary);
  return {
    graph: withStudioProject(definitions.length ? setBehaviorLibrary(graph, nextLibrary) : graph, {
      ...project,
      cast: [...project.cast, ...cast],
      assets,
      ...(project.mediaAssets || mediaAssets.length ? { mediaAssets } : {}),
    }),
    memberIds: cast.map(({ id }) => id),
    behaviorIds: definitions.map(({ id }) => id),
  };
}
