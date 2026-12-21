import type { SequenceAppearance, SequenceImageOptions } from './sequence-appearance';
import type { PreparedStudioAnimatedGif } from './image-sequence';
import type { StudioImagePaletteChoice } from './images';
import type { BitmapConversion } from './bitmap-conversion';
import {
  getBehaviorLibrary,
  isBehaviorParameters,
  type BehaviorDefinition,
} from '../behaviors/document';
import { BEHAVIOR_STUDIO_VERSION, isStudioBehaviorScope } from '../behaviors/language-contract';
import { StorageError } from '../model/errors';
import { isValidNodeTitle, nodeKinds, type Graph } from '../model/types';
import { createEditorNode } from '../nodes/graph-edits';
import {
  addStudioKeyframe,
  placeStudioMember,
  placeStudioSpriteAtPlayhead,
  removeStudioKeyframe,
  removeStudioSprite,
  reorderStudioSprite,
  scaleStudioSpanRanges,
  studioSpanRangeEditLimit,
  studioSpriteGroupLimit,
  studioSpriteOrders,
  updateStudioKeyframe,
  updateStudioSpriteGroup,
  updateStudioSpan,
  updateStudioSpanVolume,
  updateStudioSpanRanges,
  withStudioProject,
  type StudioSpriteChanges,
  type StudioSpriteGroupChanges,
} from './authoring';
import {
  removeStudioBehaviorBinding,
  removeStudioBehaviorDefinition,
  saveStudioBehaviorDefinition,
  setStudioBehaviorBinding,
  type StudioBehaviorTarget,
} from './behavior-authoring';
import {
  deleteStudioCastMember,
  pruneReleasedStudioCastOriginals,
  upsertStudioCastMember,
  type StudioCastOriginalBatch,
} from './cast-authoring';
import { removeStudioChartBinding, setStudioChartBinding } from './chart-authoring';
import {
  emptyStudioProject,
  getStudioProject,
  isHexColor,
  isStudioKeyframeEasing,
  isStudioScoreEffectList,
  isStudioStageLayerOrder,
  isStudioTrackProperty,
  studioAssetLimits,
  studioCastFrameLimit,
  studioFilmLoopLimits,
  studioStageFrameFields,
  validateStudioCastContent,
  validateStudioCurvature,
  validateStudioExplainStep,
  validateStudioExploreControl,
  validateStudioFilmLoopBounds,
  validateStudioFilmLoopSource,
  validateStudioInk,
  validateStudioPhysicsScenario,
  validateStudioPositionTween,
  validateStudioQuad,
  validateStudioRegistrationPoint,
  validateStudioSkew,
  validateStudioSpriteFilmLoop,
  validateStudioGifPlayback,
  validateStudioTempoPoint,
  validateStudioPalettePoint,
  validateStudioTransitionPoint,
  type CastMember,
  type Scene,
  type ScoreChannel,
  type ScoreSpan,
  type StudioBehaviorInstance,
  type StudioAudioClip,
  type StudioFilmLoop,
  type StudioKeyframe,
  type StudioMarker,
  type StudioAssetV1,
  type StudioProjectV1,
  type StudioScoreCue,
  type StudioStageFrame,
} from './document';
import {
  moveStudioExplainStep,
  removeStudioExplainStep,
  upsertStudioExplainStep,
} from './explain-step-authoring';
import { removeStudioExploreControl, upsertStudioExploreControl } from './explore-controls';
import {
  captureStudioFilmLoop,
  restoreStudioFilmLoop,
  type StudioFilmLoopPatch,
  updateStudioFilmLoop,
  setStudioSpriteFilmLoop,
} from './film-loop';
import { StudioBridgeCommandError } from './bridge-authority';
export { assertStudioBridgeAccess, StudioBridgeCommandError } from './bridge-authority';
import {
  importStudioImage,
  setStudioImagePalette,
  prepareStudioImage,
  replaceStudioCastImage,
  type PreparedStudioImage,
} from './images';
import { projectStudioKeyframes } from './keyframes';
import { recordStudioMotion, studioMotionLimits } from './motion-recording';
import { setStudioPositionTween } from './position-tween';
import {
  importStudioMedia,
  prepareStudioMedia,
  replaceStudioCastMedia,
  type PreparedStudioMedia,
} from './media-assets';
import {
  studioAudioMimes,
  studioMediaLimits,
  studioMediaMimes,
  type StudioMediaMime,
  type StudioAudioMime,
} from './media-definition';
import {
  enableStudioSpritePhysics,
  removeStudioPhysicsBody,
  removeStudioPhysicsScenario,
  setStudioSpritePhysicsBody,
  updateStudioPhysicsBody,
  updateStudioPhysicsGravity,
  updateStudioPhysicsMaterial,
  updateStudioPhysicsSettings,
  updateStudioSpriteWithBody,
  upsertStudioPhysicsScenario,
  type StudioPhysicsBodyChange,
} from './physics-authoring';
import {
  moveStudioChannel,
  moveStudioScene,
  removeStudioAudioClip,
  removeStudioChannel,
  removeStudioCue,
  removeStudioMarker,
  removeStudioScene,
  removeStudioSpan,
  removeStudioTempoPoint,
  removeStudioPalettePoint,
  setStudioPaletteBase,
  upsertStudioPalettePoint,
  removeStudioTransitionPoint,
  setStudioScoreEffects,
  upsertStudioChannel,
  upsertStudioCue,
  upsertStudioAudioClip,
  upsertStudioMarker,
  upsertStudioScene,
  upsertStudioTempoPoint,
  upsertStudioTransitionPoint,
} from './score-authoring';
import { setStudioStageFrame, setStudioStageLayerOrder } from './stage-frame-authoring';
import {
  upsertStudioPropertyBinding,
  removeStudioPropertyBinding,
} from './property-binding-authoring';
import type { StudioPropertyBinding } from './property-binding-definition';
import { copyStudioScoreSprites, pasteStudioScoreSprites } from './score-clipboard';
import {
  copyStudioFrames,
  editStudioFrames,
  studioFrameEffects,
  type StudioFrameEffect,
} from './score-frames';
import { scoreFrameSampleLimit } from './score-frame-spans';
import { reverseStudioSpanSequence } from './score-sequence';
import { spaceToTimeStudioSpans } from './space-to-time';
import { readStudioStillSpanDuration } from './placement-preferences';
import { scoreTransitionOpacity } from './score-transitions';
import { projectStudioStage } from './stage-projection';
import {
  arrangeStudioStageSprites,
  stageSpriteArrangementTarget,
  studioStageArrangementLimit,
} from './stage-sprite-arrangement';

const actionFields = {
  'cast.upsert': ['member'],
  'cast.remove': ['castId'],
  'cast.panorama.import': ['castId', 'name', 'data'],
  'cast.gif.import': ['castId', 'name', 'data'],
  'cast.image.import': ['castId', 'name', 'data'],
  'cast.image.replace': ['castId', 'data'],
  'cast.image.palette': ['castId', 'choice'],
  'cast.image.convert': ['castId', 'name', 'depth', 'dither', 'trimWhite'],
  'cast.media.import': ['castId', 'name', 'mime', 'data'],
  'cast.media.replace': ['castId', 'mime', 'data'],
  'filmLoop.capture': ['name', 'sceneId', 'spanIds', 'firstFrame', 'endFrame'],
  'filmLoop.restore': ['castId', 'sceneId', 'firstFrame'],
  'filmLoop.update': ['castId', 'changes'],
  'sprite.filmLoop': ['spriteId', 'settings'],
  'sprite.place': ['spriteId', 'castId', 'position'],
  'sprite.placeAtPlayhead': ['spriteId', 'castId', 'position', 'sceneId', 'frame', 'spanId'],
  'sprite.scheduleAtPlayhead': ['spriteId', 'sceneId', 'frame', 'spanId'],
  'sprite.update': ['spriteId', 'changes'],
  'sprite.group.update': ['spriteIds', 'changes'],
  'sprite.arrange': ['operation', 'spriteIds'],
  'sprite.reorder': ['spriteId', 'order'],
  'sprite.remove': ['spriteId'],
  'scene.upsert': ['scene'],
  'scene.move': ['sceneId', 'index'],
  'scene.remove': ['sceneId'],
  'channel.upsert': ['channel'],
  'channel.remove': ['channelId'],
  'span.upsert': ['span'],
  'span.ranges.update': ['sceneId', 'edits'],
  'span.ranges.scale': ['sceneId', 'edits'],
  'span.remove': ['spanId'],
  'audioClip.upsert': ['clip'],
  'audioClip.remove': ['clipId'],
  'stageFrame.set': ['frame'],
  'marker.upsert': ['marker'],
  'marker.remove': ['markerId'],
  'chartBinding.set': ['nodeId', 'markerId'],
  'chartBinding.remove': ['nodeId'],
  'propertyBinding.upsert': ['binding'],
  'propertyBinding.remove': ['bindingId'],
  'explainStep.upsert': ['step'],
  'explainStep.move': ['stepId', 'index'],
  'explainStep.remove': ['stepId'],
  'exploreControl.upsert': ['control'],
  'exploreControl.remove': ['controlId'],
  'scoreEffects.set': ['disabled'],
  'cue.upsert': ['cue'],
  'cue.remove': ['cueId'],
  'tempo.upsert': ['point'],
  'palette.set': [],
  'palette.upsert': ['point'],
  'palette.remove': ['pointId'],
  'tempo.remove': ['pointId'],
  'transition.upsert': ['point'],
  'transition.remove': ['pointId'],
  'keyframe.upsert': ['spanId', 'property', 'keyframe'],
  'keyframe.remove': ['trackId', 'keyframeId'],
  'track.positionTween': ['trackId', 'tween'],
  'behavior.definition.upsert': ['scope', 'definition'],
  'behavior.definition.remove': ['definitionId'],
  'behavior.binding.upsert': ['target', 'binding'],
  'behavior.binding.remove': ['target', 'bindingId'],
  'physics.enable': ['spriteId'],
  'physics.link': ['spriteId', 'bodyId'],
  'physics.body.update': ['bodyId', 'changes'],
  'physics.body.remove': ['bodyId'],
  'physics.world.update': ['changes'],
  'physics.scenario.upsert': ['scenario'],
  'physics.scenario.remove': ['scenarioId'],
  'physics.material.update': ['spriteId', 'changes'],
  'physics.gravity.update': ['gravityMps2'],
  'span.copy': ['spanIds', 'sceneId', 'channelId', 'frame'],
  'frames.insert': ['sceneId', 'frame', 'count'],
  'frames.delete': ['sceneId', 'firstFrame', 'endFrame'],
  'frames.copy': ['sceneId', 'firstFrame', 'endFrame', 'targetSceneId', 'targetFrame'],
  'span.reverse': ['spanIds', 'sceneId'],
  'span.spaceToTime': ['sceneId', 'spanIds', 'separation'],
  'span.recordMotion': ['sceneId', 'firstFrame', 'takes'],
  'stageLayerOrder.set': ['order'],
  'channel.move': ['channelId', 'index'],
  'chartNode.create': ['nodeId', 'nodeType', 'title', 'x', 'y'],
} as const;

const spritePlacementFields = [
  'gif',
  'name',
  'nodeId',
  'matte',
  'ink',
  'trails',
  'pivot',
  'directToStage',
];

const timedPlacementFields = [
  'preferredChannelId',
  'newChannelId',
  'stillDurationFrames',
  'moveable',
];

const optionalActionFields: Partial<Record<keyof typeof actionFields, readonly string[]>> = {
  'filmLoop.capture': ['audioClipIds', 'loop', 'audio', 'framing'],
  'palette.set': ['castId'],
  'cast.image.convert': ['sourceCastId', 'data'],
  'cast.gif.import': ['imageOptions'],
  'sprite.place': spritePlacementFields,
  'sprite.placeAtPlayhead': [...spritePlacementFields, ...timedPlacementFields],
  'sprite.scheduleAtPlayhead': [...timedPlacementFields, 'allowAdditionalSpan'],
  'sprite.arrange': ['position', 'animationsEnabled'],
  'span.spaceToTime': ['exposure'],
  'frames.insert': ['channelIds', 'effects'],
  'frames.delete': ['channelIds', 'effects', 'shift'],
  'frames.copy': ['channelIds', 'effects', 'shift', 'targetChannelId', 'truncate'],
  'span.recordMotion': ['keySpacing'],
  'track.positionTween': ['segments'],
  'physics.enable': ['bodyId'],
};

const actionLimit = 32;
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

export interface StudioBridgeActionResult {
  type: keyof typeof actionFields;
  id: string;
  trackId?: string;
  assetId?: string;
  spanId?: string;
  channelId?: string;
  spanIds?: string[];
  audioClipIds?: string[];
  rewrittenBehaviorCount?: number;
}

export interface StudioBridgeProjection {
  diagramId: string;
  baseVersion: number;
  capabilities: {
    authoringActions: string[];
    maxBatchActions: number;
    validateBatch: boolean;
    duplicateProject?: boolean;
    castCollections?: boolean;
    projectTransfers?: boolean;
    behaviorTrials?: boolean;
    preparePlayerPackage: boolean;
    stageFrameExport?: boolean;
    stageFrameExportAnimationToggle?: boolean;
    explainPlayback?: boolean;
    chartActivation: boolean;
    spriteActivation: boolean;
    spanBehaviorBindings: boolean;
    behaviorFaultPause: boolean;
    studioMessages: boolean;
    studioMessagePayloads?: boolean;
    studioMessageGroups?: boolean;
    studioMessageArguments?: boolean;
    studioMessageBroadcast?: boolean;
    studioMessagePropagation?: boolean;
    studioMath?: boolean;
    studioRandom?: boolean;
    studioFloatPrecision?: boolean;
    studioValueExpressions?: boolean;
    studioDecimalState?: boolean;
    studioLingoClock?: boolean;
    studioDateObjects?: boolean;
    studioNumericConversions?: boolean;
    studioMessageOutput?: boolean;
    studioShowVariables?: boolean;
    studioScriptTrace?: boolean;
    studioTimers?: boolean;
    studioLingoTimeouts?: boolean;
    studioTimerObjects?: boolean;
    studioPointerEvents?: boolean;
    studioPlaySequences?: boolean;
    studioMediaTransport?: boolean;
    studioSoundMix?: boolean;
    studioMediaRanges?: boolean;
    studioMediaCues?: boolean;
    studioMediaWaits?: boolean;
    studioInputWaits?: boolean;
    studioTempoFps?: boolean;
    studioVideoTracks?: boolean;
    studioDirectToStage?: boolean;
    studioVectorDirectToStage?: boolean;
    studioMediaCueReads?: boolean;
    studioPanoramas?: boolean;
    studioPanoramaScripts?: boolean;
    studioAnimatedGifs?: boolean;
    studioGifPalettes?: boolean;
    studioRuntimeGifs?: boolean;
    studioAudioFormats?: StudioAudioMime[];
    studioScoreEffects?: boolean;
    studioPictureTransitions?: boolean;
    studioPalettes?: boolean;
    studioPaletteTransitions?: boolean;
    studioIndexedPng?: boolean;
    studioBitmapConversion?: boolean;
    studioScoreTransport?: boolean;
    studioFrameNavigation?: boolean;
    studioPlayContinuations?: boolean;
    studioInputState?: boolean;
    studioPrimaryScripts?: boolean;
    studioKeyboardEvents?: boolean;
    studioLingoKeyHandlers?: boolean;
    studioKeyNavigation?: boolean;
    studioLingoKeys?: boolean;
    studioLingoBranches?: boolean;
    studioLingoLoops?: boolean;
    studioEditableFields?: boolean;
    studioRichPaste?: boolean;
    studioFieldFormats?: boolean;
    studioEditShortCuts?: boolean;
    studioTextHits?: boolean;
    studioTextChunks?: boolean;
    studioRichTextChunks?: boolean;
    studioListCommands?: boolean;
    studioPropertyLists?: boolean;
    studioFieldScroll?: boolean;
    studioFieldMetrics?: boolean;
    studioTextPoints?: boolean;
    studioBooleanExpressions?: boolean;
    studioSpriteEditability?: boolean;
    studioDrawings?: boolean;
    studioRuntimeSprites?: boolean;
    studioRuntimeBitmaps?: boolean;
    studioRuntimeVectors?: boolean;
    studioScorePuppets?: boolean;
    studioMoveableSprites?: boolean;
    studioGeometryValues?: boolean;
    studioSpriteHits?: boolean;
    studioSpriteRegistration?: boolean;
    studioSpriteTransforms?: boolean;
    studioSpriteQuad?: boolean;
    studioSpriteInk?: boolean;
    studioSpriteBackdropInk?: boolean;
    studioSpriteColorInk?: boolean;
    studioSpriteTrails?: boolean;
    studioVectorShapes?: boolean;
    studioCastFrames?: boolean;
    studioTextRuns?: boolean;
    studioSpriteMotion?: boolean;
    studioFunctions?: boolean;
    studioLifecycle?: boolean;
    studioSharedScripts?: boolean;
    studioScriptInheritance?: boolean;
    studioGlobals?: boolean;
    spriteHighlights: boolean;
    replacePreview: boolean;
    replaceReady?: boolean;
    scoreSignalResetRevision?: boolean;
    scoreTransport?: boolean;
    physicsEnableBodyId?: boolean;
    exploreAdmission?: boolean;
    decimalExploreValues?: boolean;
    decimalPhysicsVectors?: boolean;
    scheduleAdditionalSpan?: boolean;
  };
  project:
    | (Omit<StudioProjectV1, 'assets' | 'mediaAssets'> & {
        assets: Omit<StudioProjectV1['assets'][number], 'data'>[];
        mediaAssets?: Omit<NonNullable<StudioProjectV1['mediaAssets']>[number], 'data'>[];
      })
    | null;
  definitions: BehaviorDefinition[];
}

function invalid(path: string, message: string): never {
  throw new StudioBridgeCommandError(422, 'STUDIO_INVALID_INPUT', path, message);
}

function object(value: unknown, path: string): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  )
    invalid(path, 'Provide a JSON object.');
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || !descriptor?.enumerable || !('value' in descriptor))
      invalid(path, 'Provide a JSON object with data fields.');
  }
  return value as Record<string, unknown>;
}

function fields(
  value: unknown,
  path: string,
  required: readonly string[],
  optional: readonly string[] = [],
) {
  const record = object(value, path);
  for (const key of required)
    if (!Object.hasOwn(record, key)) invalid(`${path}.${key}`, 'Provide this field.');
  for (const key of Object.keys(record))
    if (!required.includes(key) && !optional.includes(key))
      invalid(`${path}.${key}`, 'Unknown field.');
  return record;
}

function stableId(value: unknown, path: string): string {
  if (typeof value !== 'string' || !uuid.test(value)) invalid(path, 'Provide a stable UUID.');
  return value;
}

function readSavedIds(
  value: unknown,
  path: string,
  label: string,
  minimum: number,
  maximum: number,
) {
  if (!Array.isArray(value) || value.length < minimum || value.length > maximum)
    invalid(path, `Provide ${minimum}–${maximum} saved ${label} IDs.`);
  const ids = Array.from(value, (id, index) => stableId(id, `${path}.${index}`));
  if (new Set(ids).size !== ids.length) invalid(path, `Use distinct ${label} IDs.`);
  return ids;
}

function readSpanIds(value: unknown, path: string, minimum = 1): string[] {
  return readSavedIds(value, path, 'span', minimum, studioSpanRangeEditLimit);
}

function filmLoopOptions(input: Record<string, unknown>, path: string) {
  const options: Partial<Pick<StudioFilmLoop, 'loop' | 'audio' | 'framing'>> = {};
  for (const key of ['loop', 'audio'] as const) {
    if (!Object.hasOwn(input, key)) continue;
    const value = input[key];
    if (typeof value !== 'boolean') invalid(`${path}.${key}`, 'Choose true or false.');
    options[key] = value;
  }
  if (Object.hasOwn(input, 'framing')) {
    const { framing } = input;
    if (framing !== 'scale' && framing !== 'crop' && framing !== 'center')
      invalid(`${path}.framing`, 'Choose scale, crop or center.');
    options.framing = framing;
  }
  return options;
}

function filmLoopChanges(value: unknown, path: string) {
  const keys = ['name', 'source', 'bounds', 'loop', 'audio', 'framing'];
  const input = fields(value, path, [], keys);
  if (!Object.keys(input).length) invalid(path, 'Provide at least one Film Loop change.');
  const patch: StudioFilmLoopPatch = filmLoopOptions(input, path);
  if (Object.hasOwn(input, 'name')) patch.name = text(input.name, `${path}.name`);
  if (Object.hasOwn(input, 'source')) {
    validateStudioFilmLoopSource(input.source, `${path}.source`, fields);
    patch.source = input.source;
  }
  if (Object.hasOwn(input, 'bounds')) {
    validateStudioFilmLoopBounds(input.bounds, `${path}.bounds`, fields);
    patch.bounds = input.bounds;
  }
  return patch;
}

function identifier(value: unknown, path: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 200)
    invalid(path, 'Provide an ID of 1–200 characters.');
  return value;
}

function text(value: unknown, path: string): string {
  if (typeof value !== 'string' || !value.trim()) invalid(path, 'Provide nonempty text.');
  return value;
}

function number(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value))
    invalid(path, 'Provide a finite number.');
  return value;
}

function chartCoordinate(value: unknown, path: string): number {
  const coordinate = number(value, path);
  if (Math.abs(coordinate) > 1e8) invalid(path, 'Choose a chart coordinate within ±100000000.');
  return coordinate;
}

function motionTakes(value: unknown, path: string) {
  const { spans, frames, positions } = studioMotionLimits;
  if (!Array.isArray(value) || !value.length || value.length > spans)
    invalid(path, `Provide 1–${spans} motion takes.`);
  let count = 0;
  return Array.from(value, (take, index) => {
    const at = `${path}.${index}`;
    const input = fields(take, at, ['spanId', 'positions']);
    const spanId = stableId(input.spanId, `${at}.spanId`);
    const samples = input.positions;
    if (!Array.isArray(samples) || !samples.length || samples.length > frames)
      invalid(`${at}.positions`, `Provide 1–${frames} consecutive frames.`);
    count += samples.length;
    if (count > positions) invalid(path, `Use at most ${positions} positions in one recording.`);
    return {
      spanId,
      positions: Array.from(samples, (sample, i) => {
        const pointPath = `${at}.positions.${i}`;
        const point = fields(sample, pointPath, ['xPx', 'yPx']);
        return {
          xPx: number(point.xPx, `${pointPath}.xPx`),
          yPx: number(point.yPx, `${pointPath}.yPx`),
        };
      }),
    };
  });
}

function positionSegments(value: unknown, path: string) {
  if (!Array.isArray(value)) invalid(path, 'Provide a list of position segments.');
  return Array.from(value, (edit, index) => {
    const at = `${path}.${index}`;
    const { keyframeId, curvature } = fields(edit, at, ['keyframeId', 'curvature']);
    if (curvature !== null) validateStudioCurvature(curvature, `${at}.curvature`);
    return { keyframeId: stableId(keyframeId, `${at}.keyframeId`), curvature };
  });
}

function registrationPoint(value: unknown, path: string) {
  validateStudioRegistrationPoint(value, path, fields);
  return value;
}

function spriteInk(input: Record<string, unknown>, path: string) {
  const inkPath = `${path}.ink`;
  const ink = object(input.ink, inkPath);
  validateStudioInk(ink, inkPath, fields);
  if (input.matte === true) invalid(inkPath, 'Choose either Ink or Matte for this sprite.');
  return { ...ink };
}

function savedScorePosition(
  input: Record<string, unknown>,
  path: string,
  project: StudioProjectV1,
) {
  const sceneId = stableId(input.sceneId, `${path}.sceneId`);
  const scene = project.scenes.find(({ id }) => id === sceneId);
  if (!scene) invalid(`${path}.sceneId`, 'Choose a saved Score scene in this project.');
  const frame = number(input.frame, `${path}.frame`);
  if (!Number.isSafeInteger(frame) || frame < 0 || frame >= scene.frameCount)
    invalid(`${path}.frame`, 'Choose a whole frame number within the Score scene.');
  return { sceneId, frame };
}

function behaviorTarget(value: unknown, path: string): StudioBehaviorTarget {
  const raw = object(value, path);
  if (Object.hasOwn(raw, 'castId'))
    return { castId: stableId(fields(raw, path, ['castId']).castId, `${path}.castId`) };
  if (Object.hasOwn(raw, 'spriteId'))
    return { spriteId: stableId(fields(raw, path, ['spriteId']).spriteId, `${path}.spriteId`) };
  if (Object.hasOwn(raw, 'spanId'))
    return { spanId: stableId(fields(raw, path, ['spanId']).spanId, `${path}.spanId`) };
  if (Object.hasOwn(raw, 'movie')) {
    if (fields(raw, path, ['movie']).movie !== true)
      invalid(`${path}.movie`, 'Choose the movie with true.');
    return { movie: true };
  }
  if (!Object.hasOwn(raw, 'frame'))
    return { sceneId: stableId(fields(raw, path, ['sceneId']).sceneId, `${path}.sceneId`) };
  const target = fields(raw, path, ['sceneId', 'frame']);
  const frame = number(target.frame, `${path}.frame`);
  if (!Number.isSafeInteger(frame) || frame < 0)
    invalid(`${path}.frame`, 'Use a nonnegative whole frame number.');
  return { sceneId: stableId(target.sceneId, `${path}.sceneId`), frame };
}

function entity<T extends { id: string }>(
  value: unknown,
  path: string,
  required: readonly string[],
  optional?: readonly string[],
): T {
  const record = fields(value, path, ['id', ...required], optional);
  stableId(record.id, `${path}.id`);
  return record as T;
}

function studioProject(graph: Graph): StudioProjectV1 | undefined {
  const project = getStudioProject(graph);
  if (!project && graph.diagram.settings.studio !== undefined)
    throw new StudioBridgeCommandError(
      409,
      'STUDIO_UNSUPPORTED_VERSION',
      'project',
      'Open a supported Studio project version.',
    );
  return project;
}

export function readStudioBridgeProjection(graph: Graph): StudioBridgeProjection {
  const project = studioProject(graph);
  return structuredClone({
    diagramId: graph.diagram.id,
    baseVersion: graph.diagram.version,
    capabilities: {
      authoringActions: Object.keys(actionFields),
      maxBatchActions: actionLimit,
      validateBatch: true,
      duplicateProject: true,
      castCollections: true,
      projectTransfers: true,
      behaviorTrials: true,
      preparePlayerPackage: true,
      stageFrameExport: true,
      stageFrameExportAnimationToggle: true,
      explainPlayback: true,
      chartActivation: true,
      spriteActivation: true,
      spanBehaviorBindings: true,
      behaviorFaultPause: true,
      studioMessages: true,
      studioMessagePayloads: true,
      studioMessageGroups: true,
      studioMessageArguments: true,
      studioMessageBroadcast: true,
      studioMessagePropagation: true,
      studioMath: true,
      studioRandom: true,
      studioFloatPrecision: true,
      studioValueExpressions: true,
      studioDecimalState: true,
      studioLingoClock: true,
      studioDateObjects: true,
      studioNumericConversions: true,
      studioMessageOutput: true,
      studioShowVariables: true,
      studioScriptTrace: true,
      studioTimers: true,
      studioLingoTimeouts: true,
      studioTimerObjects: true,
      studioPointerEvents: true,
      studioPlaySequences: true,
      studioMediaTransport: true,
      studioSoundMix: true,
      studioMediaRanges: true,
      studioMediaCues: true,
      studioMediaWaits: true,
      studioInputWaits: true,
      studioTempoFps: true,
      studioVideoTracks: true,
      studioDirectToStage: true,
      studioVectorDirectToStage: true,
      studioMediaCueReads: true,
      studioPanoramas: true,
      studioPanoramaScripts: true,
      studioAnimatedGifs: true,
      studioGifPalettes: true,
      studioRuntimeGifs: true,
      studioAudioFormats: [...studioAudioMimes],
      studioScoreEffects: true,
      studioPictureTransitions: true,
      studioPalettes: true,
      studioPaletteTransitions: true,
      studioIndexedPng: true,
      studioBitmapConversion: true,
      studioScoreTransport: true,
      studioFrameNavigation: true,
      studioPlayContinuations: true,
      studioInputState: true,
      studioPrimaryScripts: true,
      studioKeyboardEvents: true,
      studioLingoKeyHandlers: true,
      studioKeyNavigation: true,
      studioLingoKeys: true,
      studioLingoBranches: true,
      studioLingoLoops: true,
      studioEditableFields: true,
      studioRichPaste: true,
      studioFieldFormats: true,
      studioEditShortCuts: true,
      studioTextHits: true,
      studioTextChunks: true,
      studioRichTextChunks: true,
      studioListCommands: true,
      studioPropertyLists: true,
      studioFieldScroll: true,
      studioFieldMetrics: true,
      studioTextPoints: true,
      studioBooleanExpressions: true,
      studioSpriteEditability: true,
      studioDrawings: true,
      studioRuntimeSprites: true,
      studioRuntimeBitmaps: true,
      studioRuntimeVectors: true,
      studioScorePuppets: true,
      studioMoveableSprites: true,
      studioGeometryValues: true,
      studioSpriteHits: true,
      studioSpriteRegistration: true,
      studioSpriteTransforms: true,
      studioSpriteQuad: true,
      studioSpriteInk: true,
      studioSpriteBackdropInk: true,
      studioSpriteColorInk: true,
      studioSpriteTrails: true,
      studioVectorShapes: true,
      studioCastFrames: true,
      studioTextRuns: true,
      studioSpriteMotion: true,
      studioFunctions: true,
      studioLifecycle: true,
      studioSharedScripts: true,
      studioScriptInheritance: true,
      studioGlobals: true,
      spriteHighlights: true,
      replacePreview: true,
      replaceReady: true,
      scoreSignalResetRevision: true,
      scoreTransport: true,
      physicsEnableBodyId: true,
      exploreAdmission: true,
      decimalExploreValues: true,
      decimalPhysicsVectors: true,
      scheduleAdditionalSpan: true,
    },
    project: project
      ? {
          ...project,
          assets: project.assets.map(({ data: _data, ...asset }) => asset),
          ...(project.mediaAssets
            ? { mediaAssets: project.mediaAssets.map(({ data: _data, ...asset }) => asset) }
            : {}),
        }
      : null,
    definitions: getBehaviorLibrary(graph).definitions.filter(
      ({ version }) => version === BEHAVIOR_STUDIO_VERSION,
    ),
  });
}

type OriginalMime = StudioMediaMime | 'image/gif' | 'video/quicktime';
type PreparedStudioOriginal =
  | {
      kind: 'gif';
      animation: PreparedStudioAnimatedGif;
      data: string;
      apply: (graph: Graph, name: string, castId: string, appearance?: SequenceAppearance) => Graph;
    }
  | {
      kind: 'panorama';
      data: string;
      apply: (graph: Graph, name: string, castId: string) => Graph;
    }
  | { kind: 'image'; asset: PreparedStudioImage }
  | { kind: 'media'; asset: PreparedStudioMedia };

function bitmapOptions(input: Record<string, unknown>, path: string): BitmapConversion {
  const { depth, dither, trimWhite } = input;
  if (depth !== 1 && depth !== 2 && depth !== 4 && depth !== 8 && depth !== 'rgba')
    invalid(path + '.depth', 'Choose 1, 2, 4, 8 or rgba.');
  if (typeof dither !== 'boolean' || (depth === 'rgba' && dither))
    invalid(path + '.dither', 'Enable dithering only for indexed color.');
  if (typeof trimWhite !== 'boolean')
    invalid(path + '.trimWhite', 'Choose whether to trim white margins.');
  return { depth, dither, trimWhite };
}
function paletteChoice(
  project: StudioProjectV1,
  value: unknown,
  scope: string,
  newId?: string,
): StudioImagePaletteChoice {
  const choice = object(value, scope);
  const mode = choice.mode;
  if (mode === 'import') {
    fields(choice, scope, ['mode', 'paletteId', 'name', 'useAsMovie']);
    const paletteId = stableId(choice.paletteId, scope + '.paletteId');
    const name = text(choice.name, scope + '.name');
    const { useAsMovie } = choice;
    if (typeof useAsMovie !== 'boolean')
      invalid(scope + '.useAsMovie', 'Choose whether to use the imported palette for this movie.');
    if (paletteId === newId || project.cast.some((item) => item.id === paletteId))
      throw new StudioBridgeCommandError(
        409,
        'STUDIO_ID_CONFLICT',
        scope + '.paletteId',
        'This Cast palette ID is already in use.',
      );
    return { mode, paletteId, name, useAsMovie };
  }
  fields(choice, scope, ['mode']);
  if (mode !== 'index' && mode !== 'nearest' && mode !== 'original')
    invalid(
      scope + '.mode',
      newId
        ? 'Choose original, import, index, nearest or convert.'
        : 'Choose original, import, index or nearest.',
    );
  return { mode };
}

interface GifConversionRequest {
  animation: PreparedStudioAnimatedGif;
  data: string;
  options: SequenceImageOptions;
  colors?: readonly string[];
}

interface ConversionRequest {
  source: StudioAssetV1;
  options: BitmapConversion;
  colors?: readonly string[];
}

function conversionRequest(
  project: StudioProjectV1,
  input: Record<string, unknown>,
  path: string,
  original?: PreparedStudioOriginal,
): ConversionRequest {
  const options = bitmapOptions(input, path);
  const { depth } = options;
  if (Object.hasOwn(input, 'data') === Object.hasOwn(input, 'sourceCastId'))
    invalid(path, 'Supply exactly one of data or sourceCastId.');
  let source: StudioAssetV1;
  if (Object.hasOwn(input, 'data')) {
    if (original?.kind !== 'image' || original.asset.data !== input.data)
      invalid(path + '.data', 'Read and verify a local image before conversion.');
    source = { ...original.asset, id: crypto.randomUUID() };
  } else {
    const sourceId = stableId(input.sourceCastId, path + '.sourceCastId');
    const member = project.cast.find(({ id }) => id === sourceId)?.content;
    const asset =
      member?.kind === 'asset' ? project.assets.find((a) => a.id === member.assetId) : undefined;
    if (!asset) invalid(path + '.sourceCastId', 'Choose a static Cast image.');
    source = asset;
  }
  const movie = project.cast.find(({ id }) => id === project.paletteCastId)?.content;
  const colors = depth !== 'rgba' && movie?.kind === 'palette' ? movie.colors : undefined;
  if (depth !== 'rgba' && !colors)
    invalid(path + '.depth', 'Choose a movie palette before converting to indexed color.');
  return { source, options, colors };
}

type AppliedAction = { graph: Graph; result: StudioBridgeActionResult };
type PendingConversion = {
  conversion: ConversionRequest | GifConversionRequest;
  finish: (appearance: SequenceAppearance) => AppliedAction;
};

function applyAction(
  graph: Graph,
  value: unknown,
  path: string,
  castOriginals: StudioCastOriginalBatch,
  original?: PreparedStudioOriginal,
): AppliedAction | PendingConversion {
  const raw = object(value, path);
  if (typeof raw.type !== 'string' || !Object.hasOwn(actionFields, raw.type))
    invalid(`${path}.type`, 'Choose a supported Studio command.');
  const type = raw.type as keyof typeof actionFields;
  const input = fields(raw, path, ['type', ...actionFields[type]], optionalActionFields[type]);
  const project = studioProject(graph) ?? emptyStudioProject();
  if (
    graph.diagram.settings.studio === undefined &&
    !type.endsWith('.remove') &&
    type !== 'stageFrame.set' &&
    type !== 'scoreEffects.set' &&
    type !== 'palette.set' &&
    type !== 'stageLayerOrder.set'
  )
    graph = withStudioProject(graph, project);
  const done = (next: Graph, id: string, trackId?: string) => ({
    graph: next,
    result: { type, id, ...(trackId ? { trackId } : {}) } satisfies StudioBridgeActionResult,
  });

  switch (type) {
    case 'chartNode.create': {
      const id = stableId(input.nodeId, `${path}.nodeId`);
      if (graph.nodes.some((node) => node.id === id))
        throw new StudioBridgeCommandError(
          409,
          'STUDIO_ID_CONFLICT',
          `${path}.nodeId`,
          'This chart node ID already exists.',
        );
      const nodeType = nodeKinds.find((kind) => kind === input.nodeType);
      if (!nodeType) invalid(`${path}.nodeType`, 'Choose a supported node type.');
      if (!isValidNodeTitle(input.title))
        invalid(`${path}.title`, 'Node title is required and limited to 1000 characters.');
      const node = createEditorNode(graph, {
        id,
        nodeType,
        title: input.title.trim(),
        x: chartCoordinate(input.x, `${path}.x`),
        y: chartCoordinate(input.y, `${path}.y`),
      });
      return done({ ...graph, nodes: [...graph.nodes, node] }, id);
    }
    case 'stageFrame.set': {
      const { frame } = input;
      if (frame !== null) fields(frame, `${path}.frame`, studioStageFrameFields);
      return done(
        setStudioStageFrame(graph, frame === null ? undefined : (frame as StudioStageFrame)),
        graph.diagram.id,
      );
    }
    case 'scoreEffects.set': {
      const { disabled } = input;
      if (!isStudioScoreEffectList(disabled))
        invalid(`${path}.disabled`, 'Choose each supported Score effect at most once.');
      return done(setStudioScoreEffects(graph, disabled), graph.diagram.id);
    }
    case 'stageLayerOrder.set': {
      const { order } = input;
      if (!isStudioStageLayerOrder(order))
        invalid(`${path}.order`, 'Choose sprite or score layer order.');
      return done(setStudioStageLayerOrder(graph, order), graph.diagram.id);
    }
    case 'cast.upsert': {
      const member = entity<CastMember>(input.member, `${path}.member`, ['name', 'content']);
      const contentPath = `${path}.member.content`;
      validateStudioCastContent(member.content, contentPath, fields);
      const { content } = member;
      if (
        content.kind === 'button' &&
        content.action &&
        !project.markers?.some(({ id }) => id === content.action?.markerId)
      )
        invalid(`${contentPath}.action.markerId`, 'Choose a saved Score marker in this project.');
      return done(upsertStudioCastMember(graph, member, castOriginals), member.id);
    }
    case 'cast.remove': {
      const id = stableId(input.castId, `${path}.castId`);
      return done(deleteStudioCastMember(graph, id), id);
    }
    case 'filmLoop.capture': {
      const { spans, audioClips } = studioFilmLoopLimits;
      const capture = captureStudioFilmLoop(
        graph,
        {
          name: text(input.name, `${path}.name`),
          sceneId: stableId(input.sceneId, `${path}.sceneId`),
          spanIds: readSavedIds(input.spanIds, `${path}.spanIds`, 'span', 1, spans),
          firstFrame: number(input.firstFrame, `${path}.firstFrame`),
          endFrame: number(input.endFrame, `${path}.endFrame`),
          ...(Object.hasOwn(input, 'audioClipIds') && {
            audioClipIds: readSavedIds(
              input.audioClipIds,
              `${path}.audioClipIds`,
              'audio clip',
              0,
              audioClips,
            ),
          }),
          ...filmLoopOptions(input, path),
        },
        path,
      );
      return done(capture.graph, capture.castId);
    }
    case 'filmLoop.restore': {
      const castId = stableId(input.castId, `${path}.castId`);
      const sceneId = stableId(input.sceneId, `${path}.sceneId`);
      const firstFrame = number(input.firstFrame, `${path}.firstFrame`);
      const {
        graph: next,
        spanIds,
        audioClipIds,
      } = restoreStudioFilmLoop(graph, castId, sceneId, firstFrame, path);
      return {
        graph: next,
        result: { type, id: spanIds[0], spanIds, audioClipIds } satisfies StudioBridgeActionResult,
      };
    }
    case 'filmLoop.update': {
      const id = stableId(input.castId, `${path}.castId`);
      const changes = filmLoopChanges(input.changes, `${path}.changes`);
      return done(updateStudioFilmLoop(graph, id, changes, path), id);
    }
    case 'sprite.filmLoop': {
      const id = stableId(input.spriteId, `${path}.spriteId`);
      const { settings } = input;
      if (settings !== null) validateStudioSpriteFilmLoop(settings, `${path}.settings`, fields);
      return done(setStudioSpriteFilmLoop(graph, id, settings, path), id);
    }
    case 'cast.panorama.import':
    case 'cast.gif.import': {
      const id = stableId(input.castId, path + '.castId');
      const panorama = type === 'cast.panorama.import';
      if (original?.kind !== (panorama ? 'panorama' : 'gif') || original.data !== input.data)
        invalid(
          path + '.data',
          panorama
            ? 'Read and verify a local QTVR movie before applying this action.'
            : 'Read and verify a local GIF before applying this action.',
        );
      if (project.cast.some((member) => member.id === id))
        throw new StudioBridgeCommandError(
          409,
          'STUDIO_ID_CONFLICT',
          path + '.castId',
          'This Cast member ID already exists.',
        );
      const name = text(input.name, path + '.name');
      if (original.kind === 'gif' && Object.hasOwn(input, 'imageOptions')) {
        const scope = path + '.imageOptions';
        const raw = object(input.imageOptions, scope);
        const options: SequenceImageOptions =
          raw.mode === 'convert'
            ? {
                mode: 'convert',
                ...bitmapOptions(
                  fields(raw, scope, ['mode', 'depth', 'dither', 'trimWhite']),
                  scope,
                ),
              }
            : paletteChoice(project, raw, scope, id);
        if (options.mode !== 'original') {
          const needsMovie =
            options.mode === 'index' ||
            options.mode === 'nearest' ||
            (options.mode === 'convert' && options.depth !== 'rgba');
          const movie = project.cast.find((member) => member.id === project.paletteCastId)?.content;
          const colors = needsMovie && movie?.kind === 'palette' ? movie.colors : undefined;
          if (needsMovie && !colors) invalid(scope, 'Choose a movie palette first.');
          return {
            conversion: { animation: original.animation, data: original.data, options, colors },
            finish: (appearance) => done(original.apply(graph, name, id, appearance), id),
          };
        }
      }
      return done(original.apply(graph, name, id), id);
    }
    case 'cast.image.convert': {
      const id = stableId(input.castId, path + '.castId');
      const name = text(input.name, path + '.name');
      if (project.cast.some((item) => item.id === id))
        throw new StudioBridgeCommandError(
          409,
          'STUDIO_ID_CONFLICT',
          path + '.castId',
          'This Cast member ID already exists.',
        );
      const conversion = conversionRequest(project, input, path, original);
      return {
        conversion,
        finish: ({ images: [image] }) => {
          const imported = importStudioImage(graph, image, { castId: id, name });
          return {
            graph: imported.graph,
            result: { type, id, assetId: imported.assetId } satisfies StudioBridgeActionResult,
          };
        },
      };
    }
    case 'cast.image.palette': {
      const id = stableId(input.castId, path + '.castId');
      const scope = path + '.choice';
      const choice = paletteChoice(project, input.choice, scope);
      return done(setStudioImagePalette(graph, id, choice), id);
    }
    case 'cast.image.import':
    case 'cast.image.replace':
    case 'cast.media.import':
    case 'cast.media.replace': {
      const id = stableId(input.castId, `${path}.castId`);
      const importing = type.endsWith('.import');
      const isMedia = type.startsWith('cast.media.');
      if (
        !original ||
        'apply' in original ||
        original.asset.data !== input.data ||
        (isMedia
          ? original.kind !== 'media' || original.asset.mime !== input.mime
          : original.kind !== 'image')
      )
        invalid(`${path}.data`, 'Read and verify a local original before applying this action.');
      if (importing && project.cast.some((member) => member.id === id))
        throw new StudioBridgeCommandError(
          409,
          'STUDIO_ID_CONFLICT',
          `${path}.castId`,
          'This Cast member ID already exists.',
        );
      const options = importing
        ? { castId: id, name: text(input.name, `${path}.name`) }
        : undefined;
      const { graph: next, assetId } =
        original.kind === 'media'
          ? options
            ? importStudioMedia(graph, original.asset, options)
            : replaceStudioCastMedia(graph, id, original.asset)
          : options
            ? importStudioImage(graph, original.asset, options)
            : replaceStudioCastImage(graph, id, original.asset);
      return { graph: next, result: { type, id, assetId } satisfies StudioBridgeActionResult };
    }
    case 'sprite.place':
    case 'sprite.placeAtPlayhead':
    case 'sprite.scheduleAtPlayhead': {
      const id = stableId(input.spriteId, `${path}.spriteId`);
      const exists = project.sprites.some((sprite) => sprite.id === id);
      if (type === 'sprite.scheduleAtPlayhead') {
        if (!exists) invalid(`${path}.spriteId`, 'Choose a saved Studio sprite.');
      } else {
        if (exists)
          throw new StudioBridgeCommandError(
            409,
            'STUDIO_ID_CONFLICT',
            `${path}.spriteId`,
            'This sprite ID already exists.',
          );
        const position = fields(
          input.position,
          `${path}.position`,
          ['xPx', 'yPx'],
          ['widthPx', 'heightPx'],
        );
        for (const key of ['matte', 'trails', 'directToStage'] as const) {
          if (Object.hasOwn(input, key) && typeof input[key] !== 'boolean')
            invalid(`${path}.${key}`, 'Choose on or off.');
        }
        let gif: StudioSpriteChanges['gif'];
        if (Object.hasOwn(input, 'gif')) {
          validateStudioGifPlayback(input.gif, path + '.gif', fields);
          gif = input.gif;
        }
        const next = placeStudioMember(
          graph,
          stableId(input.castId, `${path}.castId`),
          {
            xPx: number(position.xPx, `${path}.position.xPx`),
            yPx: number(position.yPx, `${path}.position.yPx`),
            ...(Object.hasOwn(position, 'widthPx')
              ? { widthPx: number(position.widthPx, `${path}.position.widthPx`) }
              : {}),
            ...(Object.hasOwn(position, 'heightPx')
              ? { heightPx: number(position.heightPx, `${path}.position.heightPx`) }
              : {}),
          },
          {
            id,
            ...(Object.hasOwn(input, 'name') ? { name: text(input.name, `${path}.name`) } : {}),
            ...(gif && { gif }),
            ...(typeof input.matte === 'boolean' && { matte: input.matte }),
            ...(typeof input.trails === 'boolean' && { trails: input.trails }),
            ...(typeof input.directToStage === 'boolean' && { directToStage: input.directToStage }),
            ...(Object.hasOwn(input, 'ink') && { ink: spriteInk(input, path) }),
            ...(Object.hasOwn(input, 'pivot') && {
              pivot: registrationPoint(input.pivot, `${path}.pivot`),
            }),
            ...(Object.hasOwn(input, 'nodeId')
              ? { nodeId: identifier(input.nodeId, `${path}.nodeId`) }
              : {}),
          },
        );
        if (type === 'sprite.place') return done(next.graph, next.spriteId);
        graph = next.graph;
      }

      const { sceneId, frame } = savedScorePosition(input, path, project);
      const preferredChannelId = Object.hasOwn(input, 'preferredChannelId')
        ? stableId(input.preferredChannelId, `${path}.preferredChannelId`)
        : undefined;
      if (
        preferredChannelId &&
        !project.channels.some(
          ({ id, sceneId: channelScene }) => id === preferredChannelId && channelScene === sceneId,
        )
      )
        invalid(`${path}.preferredChannelId`, 'Choose an existing channel in the selected scene.');
      const newChannelId = Object.hasOwn(input, 'newChannelId')
        ? stableId(input.newChannelId, `${path}.newChannelId`)
        : undefined;
      if (newChannelId && project.channels.some(({ id }) => id === newChannelId))
        throw new StudioBridgeCommandError(
          409,
          'STUDIO_ID_CONFLICT',
          `${path}.newChannelId`,
          'This Score channel ID already exists.',
        );
      const spanId = stableId(input.spanId, `${path}.spanId`);
      if (project.spans.some(({ id }) => id === spanId))
        throw new StudioBridgeCommandError(
          409,
          'STUDIO_ID_CONFLICT',
          `${path}.spanId`,
          'This Score span ID already exists.',
        );
      const stillDurationFrames = readStudioStillSpanDuration(input.stillDurationFrames);
      if (Object.hasOwn(input, 'stillDurationFrames') && stillDurationFrames === undefined)
        invalid(`${path}.stillDurationFrames`, 'Provide a positive whole number of frames.');
      const { allowAdditionalSpan, moveable } = input;
      if (allowAdditionalSpan !== undefined && typeof allowAdditionalSpan !== 'boolean')
        invalid(`${path}.allowAdditionalSpan`, 'Provide a boolean.');
      if (moveable !== undefined && typeof moveable !== 'boolean')
        invalid(`${path}.moveable`, 'Provide a boolean.');

      const placed = placeStudioSpriteAtPlayhead(
        graph,
        id,
        {
          sceneId,
          frame,
          channelId: preferredChannelId,
          stillDurationFrames,
          allowAdditionalSpan,
          moveable,
        },
        { spanId, newChannelId },
      );
      return {
        graph: placed.graph,
        result: {
          type,
          id,
          spanId,
          channelId: placed.channelId,
        } satisfies StudioBridgeActionResult,
      };
    }
    case 'sprite.update': {
      const id = stableId(input.spriteId, `${path}.spriteId`);
      const sprite = project.sprites.find((item) => item.id === id);
      if (!sprite) invalid(`${path}.spriteId`, 'Choose a saved Studio sprite.');
      const changesPath = `${path}.changes`;
      const raw = fields(
        input.changes,
        changesPath,
        [],
        [
          'castId',
          'name',
          'locked',
          'editable',
          'matte',
          'gif',
          'ink',
          'trails',
          'directToStage',
          'pivot',
          'opacity',
          'color',
          'nodeId',
          'transform',
        ],
      );
      if (!Object.keys(raw).length) invalid(changesPath, 'Provide at least one sprite change.');
      const changes: StudioSpriteChanges = {};
      if (Object.hasOwn(raw, 'castId'))
        changes.castId = stableId(raw.castId, `${changesPath}.castId`);
      if (Object.hasOwn(raw, 'nodeId')) {
        const nodePath = `${changesPath}.nodeId`;
        const nodeId = raw.nodeId === null ? null : stableId(raw.nodeId, nodePath);
        if (nodeId !== null && !graph.nodes.some(({ id }) => id === nodeId))
          invalid(nodePath, 'Choose a saved Chart node in this diagram.');
        changes.nodeId = nodeId;
      }
      if (Object.hasOwn(raw, 'name')) changes.name = text(raw.name, `${changesPath}.name`);
      if (Object.hasOwn(raw, 'opacity'))
        changes.opacity = number(raw.opacity, `${changesPath}.opacity`);
      if (Object.hasOwn(raw, 'color')) {
        if (raw.color !== null && !isHexColor(raw.color))
          invalid(`${changesPath}.color`, 'Use a six-digit hexadecimal color or null to clear it.');
        changes.color = raw.color;
      }
      for (const key of ['locked', 'matte', 'trails', 'directToStage'] as const) {
        if (!Object.hasOwn(raw, key)) continue;
        const value = raw[key];
        if (typeof value !== 'boolean') invalid(`${changesPath}.${key}`, 'Choose on or off.');
        changes[key] = value;
      }
      if (Object.hasOwn(raw, 'gif')) {
        const gif = raw.gif;
        if (gif !== null) validateStudioGifPlayback(gif, changesPath + '.gif', fields);
        changes.gif = gif;
      }
      if (Object.hasOwn(raw, 'ink'))
        changes.ink = raw.ink === null ? null : spriteInk(raw, changesPath);
      if (Object.hasOwn(raw, 'pivot'))
        changes.pivot =
          raw.pivot === null ? null : registrationPoint(raw.pivot, `${changesPath}.pivot`);
      if (Object.hasOwn(raw, 'editable')) {
        if (typeof raw.editable !== 'boolean' && raw.editable !== null)
          invalid(`${changesPath}.editable`, 'Choose editable, read-only or null to use Cast.');
        changes.editable = raw.editable;
      }
      if (Object.hasOwn(raw, 'transform')) {
        const transformPath = `${changesPath}.transform`;
        const dimensions = ['xPx', 'yPx', 'widthPx', 'heightPx', 'rotationRad'] as const;
        const flips = ['flipH', 'flipV'] as const;
        const transform = fields(
          raw.transform,
          transformPath,
          [],
          [...dimensions, ...flips, 'skewDeg', 'quad'],
        );
        if (!Object.keys(transform).length)
          invalid(transformPath, 'Provide at least one geometry change.');
        changes.transform = { ...sprite.transform };
        for (const key of dimensions)
          if (Object.hasOwn(transform, key))
            changes.transform[key] = number(transform[key], `${transformPath}.${key}`);
        for (const key of flips) {
          if (!Object.hasOwn(transform, key)) continue;
          const value = transform[key];
          if (typeof value !== 'boolean') invalid(`${transformPath}.${key}`, 'Choose on or off.');
          changes.transform[key] = value;
        }
        if (Object.hasOwn(transform, 'skewDeg')) {
          validateStudioSkew(transform.skewDeg, `${transformPath}.skewDeg`);
          changes.transform.skewDeg = transform.skewDeg;
        }
        if (Object.hasOwn(transform, 'quad')) {
          if (transform.quad === null) delete changes.transform.quad;
          else {
            validateStudioQuad(transform.quad, `${transformPath}.quad`, fields);
            changes.transform.quad = structuredClone(transform.quad);
          }
        }
      }
      return done(updateStudioSpriteWithBody(graph, id, changes), id);
    }
    case 'sprite.group.update': {
      const idsPath = `${path}.spriteIds`;
      const { spriteIds } = input;
      if (
        !Array.isArray(spriteIds) ||
        spriteIds.length < 2 ||
        spriteIds.length > studioSpriteGroupLimit
      )
        invalid(idsPath, `Provide 2–${studioSpriteGroupLimit} saved sprite IDs.`);
      const ids = Array.from(spriteIds, (value, index) => stableId(value, `${idsPath}.${index}`));
      if (new Set(ids).size !== ids.length) invalid(idsPath, 'Use distinct sprite IDs.');
      const saved = new Set(project.sprites.map(({ id }) => id));
      ids.forEach((id, index) => {
        if (!saved.has(id)) invalid(`${idsPath}.${index}`, 'Choose a saved Studio sprite.');
      });

      const changesPath = `${path}.changes`;
      const raw = fields(input.changes, changesPath, [], ['locked', 'opacity']);
      if (!Object.keys(raw).length) invalid(changesPath, 'Provide at least one sprite change.');
      const changes: StudioSpriteGroupChanges = {};
      if (Object.hasOwn(raw, 'locked')) {
        if (typeof raw.locked !== 'boolean') invalid(`${changesPath}.locked`, 'Choose on or off.');
        changes.locked = raw.locked;
      }
      if (Object.hasOwn(raw, 'opacity')) {
        const opacityPath = `${changesPath}.opacity`;
        const opacity = number(raw.opacity, opacityPath);
        if (opacity < 0 || opacity > 1) invalid(opacityPath, 'Enter an opacity from 0 to 1.');
        changes.opacity = opacity;
      }
      return done(updateStudioSpriteGroup(graph, ids, changes), graph.diagram.id);
    }
    case 'sprite.arrange': {
      const { operation, spriteIds, animationsEnabled } = input;
      if (operation !== 'align-middle' && operation !== 'distribute-centers')
        invalid(`${path}.operation`, 'Choose align-middle or distribute-centers.');
      const minimum = operation === 'align-middle' ? 2 : 3;
      const idsPath = `${path}.spriteIds`;
      if (
        !Array.isArray(spriteIds) ||
        spriteIds.length < minimum ||
        spriteIds.length > studioStageArrangementLimit
      )
        invalid(idsPath, `Provide ${minimum}–${studioStageArrangementLimit} saved sprite IDs.`);
      const ids = Array.from(spriteIds, (value, index) => stableId(value, `${idsPath}.${index}`));
      if (new Set(ids).size !== ids.length) invalid(idsPath, 'Use distinct sprite IDs.');
      if (Object.hasOwn(input, 'animationsEnabled') && typeof animationsEnabled !== 'boolean')
        invalid(`${path}.animationsEnabled`, 'Choose on or off.');

      const positionPath = `${path}.position`;
      const position = Object.hasOwn(input, 'position')
        ? savedScorePosition(
            fields(input.position, positionPath, ['sceneId', 'frame']),
            positionPath,
            project,
          )
        : undefined;
      if (!scoreTransitionOpacity(project, position))
        invalid(positionPath, 'Choose a saved Score position where the Stage is visible.');
      const pose =
        position && projectStudioKeyframes(project, position, animationsEnabled !== false);
      const stage = projectStudioStage(project, pose);
      const targets = ids.map((id, index) => {
        const target = stageSpriteArrangementTarget(stage, id, pose, pose);
        if (!target)
          invalid(
            `${idsPath}.${index}`,
            position
              ? 'Choose a sprite visible at the saved Score position.'
              : 'Choose a visible untimed sprite or provide a saved Score position.',
          );
        return target;
      });
      return done(arrangeStudioStageSprites(graph, operation, targets, position), graph.diagram.id);
    }
    case 'sprite.reorder': {
      const id = stableId(input.spriteId, `${path}.spriteId`);
      if (!project.sprites.some((sprite) => sprite.id === id))
        invalid(`${path}.spriteId`, 'Choose a saved Studio sprite.');
      const order = studioSpriteOrders.find((choice) => choice === input.order);
      if (!order) invalid(`${path}.order`, 'Choose forward, backward, front or back.');
      return done(reorderStudioSprite(graph, id, order), id);
    }
    case 'sprite.remove': {
      const id = stableId(input.spriteId, `${path}.spriteId`);
      return done(removeStudioSprite(graph, id), id);
    }
    case 'scene.upsert': {
      const scene = entity<Scene>(input.scene, `${path}.scene`, ['name', 'frameCount']);
      return done(upsertStudioScene(graph, scene), scene.id);
    }
    case 'scene.move': {
      const sceneId = stableId(input.sceneId, `${path}.sceneId`);
      return done(moveStudioScene(graph, sceneId, number(input.index, `${path}.index`)), sceneId);
    }
    case 'scene.remove': {
      const sceneId = stableId(input.sceneId, `${path}.sceneId`);
      return done(removeStudioScene(graph, sceneId), sceneId);
    }
    case 'channel.upsert': {
      const channel = entity<ScoreChannel>(input.channel, `${path}.channel`, ['name', 'sceneId']);
      return done(upsertStudioChannel(graph, channel), channel.id);
    }
    case 'channel.move': {
      const channelId = stableId(input.channelId, `${path}.channelId`);
      return done(
        moveStudioChannel(graph, channelId, number(input.index, `${path}.index`)),
        channelId,
      );
    }
    case 'channel.remove': {
      const id = stableId(input.channelId, `${path}.channelId`);
      return done(removeStudioChannel(graph, id), id);
    }
    case 'span.upsert': {
      const span = entity<ScoreSpan>(
        input.span,
        `${path}.span`,
        ['channelId', 'spriteId', 'firstFrame', 'endFrame'],
        ['mediaVolume', 'moveable', 'castFrames', 'sourceOffsetFrames'],
      );
      if (Object.hasOwn(span, 'moveable') && typeof span.moveable !== 'boolean')
        invalid(`${path}.span.moveable`, 'Provide a boolean.');
      if (Object.hasOwn(span, 'castFrames')) {
        const framesPath = `${path}.span.castFrames`;
        if (!Array.isArray(span.castFrames))
          invalid(framesPath, 'Provide an array of Cast frames.');
        if (span.castFrames.length > studioCastFrameLimit)
          throw new StudioBridgeCommandError(
            413,
            'STUDIO_LIMIT',
            framesPath,
            `Use at most ${studioCastFrameLimit} Cast changes per span.`,
          );
        const scales = ['widthScale', 'heightScale'] as const;
        for (const [index, entry] of span.castFrames.entries()) {
          const entryPath = `${framesPath}.${index}`;
          const change = fields(entry, entryPath, ['frame', 'castId'], scales);
          for (const field of scales) {
            if (Object.hasOwn(change, field) && number(change[field], `${entryPath}.${field}`) <= 0)
              invalid(`${entryPath}.${field}`, 'Use a positive size multiplier.');
          }
        }
      }
      const previous = project.spans.find(({ id }) => span.id === id);
      if (previous && previous.spriteId !== span.spriteId)
        throw new StudioBridgeCommandError(
          409,
          'STUDIO_ID_CONFLICT',
          `${path}.span.spriteId`,
          'This span already belongs to another sprite.',
        );
      const next = previous
        ? updateStudioSpan(graph, span.id, {
            channelId: span.channelId,
            firstFrame: span.firstFrame,
            endFrame: span.endFrame,
            moveable: span.moveable,
            sourceOffsetFrames: span.sourceOffsetFrames,
            castFrames: span.castFrames,
          })
        : withStudioProject(graph, { ...project, spans: [...project.spans, span] });
      const volume = Object.hasOwn(span, 'mediaVolume')
        ? number(span.mediaVolume, `${path}.span.mediaVolume`)
        : undefined;
      return done(
        previous && volume !== undefined ? updateStudioSpanVolume(next, span.id, volume) : next,
        span.id,
      );
    }
    case 'frames.insert':
    case 'frames.delete':
    case 'frames.copy': {
      const sceneId = stableId(input.sceneId, path + '.sceneId');
      const firstFrame =
        type === 'frames.insert'
          ? number(input.frame, path + '.frame')
          : number(input.firstFrame, path + '.firstFrame');
      const endFrame =
        type === 'frames.insert' ? firstFrame + 1 : number(input.endFrame, path + '.endFrame');
      const channelIds = Object.hasOwn(input, 'channelIds')
        ? readSavedIds(
            input.channelIds,
            path + '.channelIds',
            'channel',
            1,
            Number.MAX_SAFE_INTEGER,
          )
        : undefined;
      const effects = input.effects;
      if (
        Object.hasOwn(input, 'effects') &&
        (!Array.isArray(effects) ||
          !effects.length ||
          effects.some((value) => !studioFrameEffects.includes(value)))
      )
        invalid(path + '.effects', 'Choose named Score effects rows.');
      const selection = {
        sceneId,
        firstFrame,
        endFrame,
        channelIds,
        effects: effects as StudioFrameEffect[] | undefined,
      };
      if (type === 'frames.insert')
        return done(
          editStudioFrames(graph, {
            kind: 'insert',
            selection,
            count: number(input.count, path + '.count'),
          }).graph,
          sceneId,
        );
      const truncate =
        type === 'frames.copy' && Object.hasOwn(input, 'truncate') ? input.truncate : false;
      if (typeof truncate !== 'boolean') invalid(path + '.truncate', 'Provide a boolean.');
      const shift = Object.hasOwn(input, 'shift') ? input.shift : !truncate;
      if (typeof shift !== 'boolean') invalid(path + '.shift', 'Provide a boolean.');
      if (type === 'frames.delete')
        return done(editStudioFrames(graph, { kind: 'delete', selection, shift }).graph, sceneId);
      const budget = { remaining: scoreFrameSampleLimit };
      const copied = copyStudioFrames(graph, selection, budget);
      const targetSceneId = stableId(input.targetSceneId, path + '.targetSceneId');
      const channelId = Object.hasOwn(input, 'targetChannelId')
        ? stableId(input.targetChannelId, path + '.targetChannelId')
        : undefined;
      const pasted = editStudioFrames(
        graph,
        {
          kind: 'paste',
          sceneId: targetSceneId,
          frame: number(input.targetFrame, path + '.targetFrame'),
          channelId,
          shift,
          truncate,
        },
        copied,
        budget,
      );
      return done(pasted.graph, targetSceneId);
    }
    case 'span.copy': {
      const ids = readSpanIds(input.spanIds, `${path}.spanIds`);
      const target = {
        sceneId: stableId(input.sceneId, `${path}.sceneId`),
        channelId: stableId(input.channelId, `${path}.channelId`),
        frame: number(input.frame, `${path}.frame`),
      };
      const pasted = pasteStudioScoreSprites(graph, copyStudioScoreSprites(graph, ids), target);
      return {
        graph: pasted.graph,
        result: {
          type,
          id: pasted.spanId,
          spanIds: pasted.spanIds,
          ...(pasted.rewrittenBehaviorCount
            ? { rewrittenBehaviorCount: pasted.rewrittenBehaviorCount }
            : {}),
        } satisfies StudioBridgeActionResult,
      };
    }
    case 'span.reverse': {
      const sceneId = stableId(input.sceneId, `${path}.sceneId`);
      const spanIds = readSpanIds(input.spanIds, `${path}.spanIds`);
      return done(reverseStudioSpanSequence(graph, sceneId, spanIds, path), sceneId);
    }
    case 'span.spaceToTime': {
      const sceneId = stableId(input.sceneId, `${path}.sceneId`);
      const spanIds = readSpanIds(input.spanIds, `${path}.spanIds`, 2);
      const separation = number(input.separation, `${path}.separation`);
      const exposure = Object.hasOwn(input, 'exposure')
        ? number(input.exposure, `${path}.exposure`)
        : undefined;
      const sequence = spaceToTimeStudioSpans(
        graph,
        { sceneId, spanIds, separation, exposure },
        path,
      );
      return done(sequence.graph, sequence.spanId);
    }
    case 'span.recordMotion': {
      const sceneId = stableId(input.sceneId, `${path}.sceneId`);
      const firstFrame = number(input.firstFrame, `${path}.firstFrame`);
      const keySpacing = Object.hasOwn(input, 'keySpacing')
        ? number(input.keySpacing, `${path}.keySpacing`)
        : undefined;
      const takes = motionTakes(input.takes, `${path}.takes`);
      const next = recordStudioMotion(graph, { sceneId, firstFrame, takes, keySpacing }, path);
      return done(next, takes[0].spanId);
    }
    case 'span.ranges.update':
    case 'span.ranges.scale': {
      const sceneId = stableId(input.sceneId, `${path}.sceneId`);
      const edits = input.edits;
      if (!Array.isArray(edits) || edits.length < 1 || edits.length > studioSpanRangeEditLimit)
        invalid(`${path}.edits`, `Provide 1–${studioSpanRangeEditLimit} span range edits.`);
      const ranges = Array.from(edits, (edit, index) => {
        const editPath = `${path}.edits.${index}`;
        const range = fields(edit, editPath, ['spanId', 'channelId', 'firstFrame', 'endFrame']);
        return {
          spanId: stableId(range.spanId, `${editPath}.spanId`),
          channelId: stableId(range.channelId, `${editPath}.channelId`),
          firstFrame: number(range.firstFrame, `${editPath}.firstFrame`),
          endFrame: number(range.endFrame, `${editPath}.endFrame`),
        };
      });
      const update = type === 'span.ranges.scale' ? scaleStudioSpanRanges : updateStudioSpanRanges;
      return done(update(graph, sceneId, ranges, path), sceneId);
    }
    case 'span.remove': {
      const id = stableId(input.spanId, `${path}.spanId`);
      return done(removeStudioSpan(graph, id), id);
    }
    case 'audioClip.upsert': {
      const clip = entity<StudioAudioClip>(
        input.clip,
        `${path}.clip`,
        ['sceneId', 'castId', 'name', 'firstFrame', 'endFrame', 'volume'],
        ['offsetFrames'],
      );
      return done(upsertStudioAudioClip(graph, clip), clip.id);
    }
    case 'audioClip.remove': {
      const id = stableId(input.clipId, `${path}.clipId`);
      return done(removeStudioAudioClip(graph, id), id);
    }
    case 'marker.upsert': {
      const marker = entity<StudioMarker>(input.marker, `${path}.marker`, [
        'sceneId',
        'frame',
        'name',
      ]);
      return done(upsertStudioMarker(graph, marker), marker.id);
    }
    case 'marker.remove': {
      const markerId = stableId(input.markerId, `${path}.markerId`);
      return done(removeStudioMarker(graph, markerId), markerId);
    }
    case 'chartBinding.set': {
      const nodeId = stableId(input.nodeId, `${path}.nodeId`);
      const markerId = stableId(input.markerId, `${path}.markerId`);
      if (!graph.nodes.some(({ id }) => id === nodeId))
        invalid(`${path}.nodeId`, 'Choose a Chart node in this diagram.');
      if (!project.markers?.some(({ id }) => id === markerId))
        invalid(`${path}.markerId`, 'Choose a saved Score marker in this project.');
      const next = setStudioChartBinding(graph, nodeId, markerId);
      const binding = studioProject(next)?.chartBindings?.find((item) => item.nodeId === nodeId);
      return done(next, binding!.id);
    }
    case 'chartBinding.remove': {
      const nodeId = stableId(input.nodeId, `${path}.nodeId`);
      if (!graph.nodes.some(({ id }) => id === nodeId))
        invalid(`${path}.nodeId`, 'Choose a Chart node in this diagram.');
      const binding = project.chartBindings?.find((item) => item.nodeId === nodeId);
      return done(removeStudioChartBinding(graph, nodeId), binding?.id ?? nodeId);
    }
    case 'propertyBinding.upsert': {
      const binding = entity<StudioPropertyBinding>(input.binding, `${path}.binding`, [
        'spriteId',
        'source',
        'min',
        'max',
        'target',
      ]);
      return done(upsertStudioPropertyBinding(graph, binding, `${path}.binding`), binding.id);
    }
    case 'propertyBinding.remove': {
      const id = stableId(input.bindingId, `${path}.bindingId`);
      return done(removeStudioPropertyBinding(graph, id), id);
    }
    case 'explainStep.upsert': {
      const step = input.step;
      validateStudioExplainStep(step, `${path}.step`, fields);
      return done(upsertStudioExplainStep(graph, step), step.id);
    }
    case 'explainStep.move': {
      const stepId = stableId(input.stepId, `${path}.stepId`);
      return done(
        moveStudioExplainStep(graph, stepId, number(input.index, `${path}.index`)),
        stepId,
      );
    }
    case 'explainStep.remove': {
      const stepId = stableId(input.stepId, `${path}.stepId`);
      return done(removeStudioExplainStep(graph, stepId), stepId);
    }
    case 'exploreControl.upsert': {
      const control = input.control;
      validateStudioExploreControl(control, `${path}.control`, fields);
      return done(upsertStudioExploreControl(graph, control), control.id);
    }
    case 'exploreControl.remove': {
      const controlId = stableId(input.controlId, `${path}.controlId`);
      return done(removeStudioExploreControl(graph, controlId), controlId);
    }
    case 'cue.upsert': {
      const cue = entity<StudioScoreCue>(input.cue, `${path}.cue`, ['sceneId', 'frame', 'action']);
      const actionPath = `${path}.cue.action`;
      const action = object(cue.action, actionPath);
      if (action.kind === 'wait') fields(action, actionPath, ['kind', 'signal'], ['markerId']);
      else if (action.kind === 'waitInput')
        fields(action, actionPath, ['kind'], ['device', 'markerId']);
      else if (action.kind === 'waitTime')
        fields(action, actionPath, ['kind', 'durationMs'], ['markerId']);
      else if (action.kind === 'waitMedia')
        fields(
          action,
          actionPath,
          ['kind', 'target', 'targetId'],
          ['cuePointMs', 'nextCue', 'markerId'],
        );
      else if (action.kind === 'goto' || action.kind === 'loop')
        fields(action, actionPath, ['kind', 'markerId']);
      else
        invalid(`${actionPath}.kind`, 'Choose goto, loop, wait, waitInput, waitTime or waitMedia.');
      return done(upsertStudioCue(graph, cue), cue.id);
    }
    case 'cue.remove': {
      const cueId = stableId(input.cueId, `${path}.cueId`);
      return done(removeStudioCue(graph, cueId), cueId);
    }
    case 'palette.set': {
      const castId = Object.hasOwn(input, 'castId')
        ? stableId(input.castId, `${path}.castId`)
        : undefined;
      return done(setStudioPaletteBase(graph, castId), graph.diagram.id);
    }
    case 'palette.upsert': {
      const point = input.point;
      validateStudioPalettePoint(point, `${path}.point`, fields);
      return done(upsertStudioPalettePoint(graph, point), point.id);
    }
    case 'palette.remove': {
      const pointId = stableId(input.pointId, `${path}.pointId`);
      return done(removeStudioPalettePoint(graph, pointId), pointId);
    }
    case 'tempo.upsert': {
      const point = input.point;
      validateStudioTempoPoint(point, `${path}.point`, fields);
      return done(upsertStudioTempoPoint(graph, point), point.id);
    }
    case 'tempo.remove': {
      const pointId = stableId(input.pointId, `${path}.pointId`);
      return done(removeStudioTempoPoint(graph, pointId), pointId);
    }
    case 'transition.upsert': {
      const point = input.point;
      validateStudioTransitionPoint(point, `${path}.point`, fields);
      return done(upsertStudioTransitionPoint(graph, point), point.id);
    }
    case 'transition.remove': {
      const pointId = stableId(input.pointId, `${path}.pointId`);
      return done(removeStudioTransitionPoint(graph, pointId), pointId);
    }
    case 'keyframe.upsert': {
      const spanId = stableId(input.spanId, `${path}.spanId`);
      const property = input.property;
      if (!isStudioTrackProperty(property))
        invalid(`${path}.property`, 'Choose position, scale, rotation, color or opacity.');
      const keyframe = entity<StudioKeyframe>(
        input.keyframe,
        `${path}.keyframe`,
        ['frame', 'value'],
        ['easing', 'curvature'],
      );
      if (Object.hasOwn(keyframe, 'easing') && !isStudioKeyframeEasing(keyframe.easing))
        invalid(`${path}.keyframe.easing`, 'Choose linear, ease-in, ease-out or ease-in-out.');
      if (Object.hasOwn(keyframe, 'curvature')) {
        if (property !== 'position')
          invalid(`${path}.keyframe.curvature`, 'Only position keys support curvature.');
        validateStudioCurvature(keyframe.curvature, `${path}.keyframe.curvature`);
      }
      if (property === 'position') fields(keyframe.value, `${path}.keyframe.value`, ['xPx', 'yPx']);
      const track = project.tracks?.find(
        (item) => item.spanId === spanId && item.property === property,
      );
      const next = track?.keyframes.some(({ id }) => id === keyframe.id)
        ? updateStudioKeyframe(graph, track.id, keyframe.id, keyframe)
        : addStudioKeyframe(graph, spanId, property, keyframe, keyframe.id);
      const trackId =
        track?.id ??
        studioProject(next)?.tracks?.find(
          (item) => item.spanId === spanId && item.property === property,
        )?.id;
      return done(next, keyframe.id, trackId);
    }
    case 'keyframe.remove': {
      const trackId = stableId(input.trackId, `${path}.trackId`);
      const id = stableId(input.keyframeId, `${path}.keyframeId`);
      return done(removeStudioKeyframe(graph, trackId, id), id, trackId);
    }
    case 'track.positionTween': {
      const trackId = stableId(input.trackId, `${path}.trackId`);
      const { tween } = input;
      if (tween !== null) validateStudioPositionTween(tween, `${path}.tween`, fields);
      const segments = Object.hasOwn(input, 'segments')
        ? positionSegments(input.segments, `${path}.segments`)
        : undefined;
      return done(setStudioPositionTween(graph, trackId, tween, segments, path), trackId);
    }
    case 'behavior.definition.upsert': {
      const scope = input.scope;
      if (!isStudioBehaviorScope(scope) && scope !== 'module' && scope !== 'parent')
        invalid(`${path}.scope`, 'Choose sprite, cast, frame, movie, scene, module or parent.');
      const definition = fields(input.definition, `${path}.definition`, [
        'id',
        'name',
        'version',
        'source',
      ]);
      if (definition.version !== BEHAVIOR_STUDIO_VERSION)
        invalid(`${path}.definition.version`, 'Choose Studio language version 4.');
      const id = identifier(definition.id, `${path}.definition.id`);
      if (typeof definition.source !== 'string')
        invalid(`${path}.definition.source`, 'Provide Behavior source text.');
      const next = saveStudioBehaviorDefinition(graph, scope, {
        id,
        version: definition.version,
        name: text(definition.name, `${path}.definition.name`),
        source: definition.source,
      });
      return done(next, id);
    }
    case 'behavior.definition.remove': {
      const id = identifier(input.definitionId, `${path}.definitionId`);
      return done(removeStudioBehaviorDefinition(graph, id), id);
    }
    case 'behavior.binding.upsert': {
      const target = behaviorTarget(input.target, `${path}.target`);
      const binding = entity<Omit<StudioBehaviorInstance, 'spriteId' | 'spanId'>>(
        input.binding,
        `${path}.binding`,
        ['definitionId', 'enabled', 'parameters'],
      );
      identifier(binding.definitionId, `${path}.binding.definitionId`);
      if (typeof binding.enabled !== 'boolean')
        invalid(`${path}.binding.enabled`, 'Provide a boolean.');
      if (!isBehaviorParameters(binding.parameters, 'studio'))
        invalid(`${path}.binding.parameters`, 'Provide valid Behavior parameters.');
      return done(setStudioBehaviorBinding(graph, target, binding), binding.id);
    }
    case 'behavior.binding.remove': {
      const target = behaviorTarget(input.target, `${path}.target`);
      const id = stableId(input.bindingId, `${path}.bindingId`);
      return done(removeStudioBehaviorBinding(graph, target, id), id);
    }
    case 'physics.enable': {
      const spriteId = stableId(input.spriteId, `${path}.spriteId`);
      const bodyIdPath = `${path}.bodyId`;
      const bodyId = Object.hasOwn(input, 'bodyId')
        ? stableId(input.bodyId, bodyIdPath)
        : undefined;
      const next = enableStudioSpritePhysics(graph, spriteId, { bodyId, bodyIdPath });
      const id = studioProject(next)?.sprites.find((sprite) => sprite.id === spriteId)?.bodyId;
      if (!id) invalid(`${path}.spriteId`, 'Choose a sprite that can use physics.');
      return done(next, id);
    }
    case 'physics.link': {
      const spriteId = stableId(input.spriteId, `${path}.spriteId`);
      const bodyId = input.bodyId === null ? null : stableId(input.bodyId, `${path}.bodyId`);
      return done(setStudioSpritePhysicsBody(graph, spriteId, bodyId), spriteId);
    }
    case 'physics.body.update': {
      const bodyId = stableId(input.bodyId, `${path}.bodyId`);
      const body = project.bodies?.find(({ id }) => id === bodyId);
      if (!body) invalid(`${path}.bodyId`, 'Choose a saved physics body.');
      const changesPath = `${path}.changes`;
      const numbers = [
        'massKg',
        'restitution',
        'friction',
        'linearDamping',
        'angularDamping',
      ] as const;
      const changes = fields(
        input.changes,
        changesPath,
        [],
        ['type', 'collider', 'collision', 'pose', 'velocity', ...numbers],
      );
      if (!Object.keys(changes).length) invalid(changesPath, 'Provide at least one body change.');
      const result: StudioPhysicsBodyChange = {};
      if (Object.hasOwn(changes, 'type')) {
        const { type } = changes;
        if (type !== 'dynamic' && type !== 'static' && type !== 'kinematic')
          invalid(`${changesPath}.type`, 'Choose a dynamic, static or kinematic body.');
        result.type = type;
      }
      for (const key of numbers)
        if (Object.hasOwn(changes, key))
          result[key] = number(changes[key], `${changesPath}.${key}`);
      if (Object.hasOwn(changes, 'collider')) {
        const colliderPath = `${changesPath}.collider`;
        const { kind } = object(changes.collider, colliderPath);
        if (kind !== 'circle' && kind !== 'rectangle')
          invalid(`${colliderPath}.kind`, 'Choose a circle or rectangle.');
        const dimensions = fields(
          changes.collider,
          colliderPath,
          ['kind'],
          kind === 'circle' ? ['radiusM'] : ['widthM', 'heightM'],
        );
        if (kind === 'circle') {
          result.collider = { kind };
          if (Object.hasOwn(dimensions, 'radiusM'))
            result.collider.radiusM = number(dimensions.radiusM, `${colliderPath}.radiusM`);
        } else {
          result.collider = { kind };
          for (const key of ['widthM', 'heightM'] as const)
            if (Object.hasOwn(dimensions, key))
              result.collider[key] = number(dimensions[key], `${colliderPath}.${key}`);
        }
      }
      if (Object.hasOwn(changes, 'velocity')) {
        const velocityPath = `${changesPath}.velocity`;
        const keys = ['xMps', 'yMps', 'angularRadps'] as const;
        const velocity = fields(changes.velocity, velocityPath, [], keys);
        result.velocity = {};
        for (const key of keys)
          if (Object.hasOwn(velocity, key))
            result.velocity[key] = number(velocity[key], `${velocityPath}.${key}`);
      }
      if (Object.hasOwn(changes, 'pose')) {
        const posePath = `${changesPath}.pose`;
        const keys = ['xM', 'yM', 'rotationRad'] as const;
        const pose = fields(changes.pose, posePath, [], keys);
        if (!Object.keys(pose).length) invalid(posePath, 'Provide at least one pose change.');
        result.pose = {};
        for (const key of keys)
          if (Object.hasOwn(pose, key)) result.pose[key] = number(pose[key], `${posePath}.${key}`);
      }
      if (Object.hasOwn(changes, 'collision')) {
        const filterPath = `${changesPath}.collision`;
        const filter = fields(
          changes.collision,
          filterPath,
          [],
          ['categoryBits', 'maskBits', 'sensor'],
        );
        result.collision = {};
        for (const key of ['categoryBits', 'maskBits'] as const)
          if (Object.hasOwn(filter, key))
            result.collision[key] = number(filter[key], `${filterPath}.${key}`);
        if (Object.hasOwn(filter, 'sensor')) {
          if (typeof filter.sensor !== 'boolean')
            invalid(`${filterPath}.sensor`, 'Choose on or off.');
          result.collision.sensor = filter.sensor;
        }
      }
      return done(updateStudioPhysicsBody(graph, bodyId, result), bodyId);
    }
    case 'physics.body.remove': {
      const bodyId = stableId(input.bodyId, `${path}.bodyId`);
      return done(removeStudioPhysicsBody(graph, bodyId), bodyId);
    }
    case 'physics.scenario.upsert': {
      validateStudioPhysicsScenario(input.scenario, `${path}.scenario`);
      return done(upsertStudioPhysicsScenario(graph, input.scenario), input.scenario.id);
    }
    case 'physics.scenario.remove': {
      const id = stableId(input.scenarioId, `${path}.scenarioId`);
      return done(removeStudioPhysicsScenario(graph, id), id);
    }
    case 'physics.world.update': {
      if (!project.physics) invalid(`${path}.changes`, 'Enable physics on a sprite first.');
      const changesPath = `${path}.changes`;
      const changes = fields(input.changes, changesPath, [], ['gravityMps2', 'impactThresholdNs']);
      if (!Object.keys(changes).length) invalid(changesPath, 'Provide at least one world change.');
      const values = Object.fromEntries(
        Object.entries(changes).map(([key, value]) => [
          key,
          number(value, `${changesPath}.${key}`),
        ]),
      );
      return done(updateStudioPhysicsSettings(graph, values), project.physics.id);
    }
    case 'physics.material.update': {
      const spriteId = stableId(input.spriteId, `${path}.spriteId`);
      const bodyId = project.sprites.find(({ id }) => id === spriteId)?.bodyId;
      const body = project.bodies?.find(({ id }) => id === bodyId);
      if (!body) invalid(`${path}.spriteId`, 'Choose a sprite with a physics body.');
      const changesPath = `${path}.changes`;
      const changes = fields(
        input.changes,
        changesPath,
        [],
        body.type === 'dynamic'
          ? ['massKg', 'restitution', 'friction', 'linearDamping']
          : ['restitution', 'friction'],
      );
      if (!Object.keys(changes).length)
        invalid(changesPath, 'Provide at least one material change.');
      const material = Object.fromEntries(
        Object.entries(changes).map(([key, value]) => [
          key,
          number(value, `${changesPath}.${key}`),
        ]),
      );
      return done(updateStudioPhysicsMaterial(graph, body.id, material), body.id);
    }
    case 'physics.gravity.update': {
      if (!project.physics) invalid(`${path}.gravityMps2`, 'Enable physics on a sprite first.');
      return done(
        updateStudioPhysicsGravity(graph, number(input.gravityMps2, `${path}.gravityMps2`)),
        project.physics.id,
      );
    }
  }
}

export function readStudioBridgeBatch(input: unknown) {
  const body = fields(input, 'body', ['actions'], ['baseVersion']);
  const version = body.baseVersion;
  if (!Object.hasOwn(body, 'baseVersion'))
    throw new StudioBridgeCommandError(
      428,
      'VERSION_REQUIRED',
      'baseVersion',
      'Read the current Studio diagram version before applying commands.',
    );
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1)
    invalid('baseVersion', 'Use a positive safe integer.');
  if (!Array.isArray(body.actions) || !body.actions.length || body.actions.length > actionLimit)
    invalid('actions', `Supply 1–${actionLimit} ordered Studio commands.`);
  return { baseVersion: version, actions: body.actions as unknown[] };
}

export function assertStudioBridgeVersion(graph: Graph, version: number) {
  if (version !== graph.diagram.version)
    throw new StudioBridgeCommandError(
      409,
      'VERSION_CONFLICT',
      'baseVersion',
      'The diagram changed. Read the current version and review the commands again.',
    );
}

export function studioBridgeOriginalRequests(actions: readonly unknown[]) {
  const requests: { index: number; data: string; mime?: OriginalMime }[] = [];
  for (const [index, raw] of actions.entries()) {
    const type: unknown =
      raw && typeof raw === 'object' && Object.getOwnPropertyDescriptor(raw, 'type')?.value;
    if (
      type !== 'cast.panorama.import' &&
      type !== 'cast.gif.import' &&
      type !== 'cast.image.convert' &&
      type !== 'cast.image.import' &&
      type !== 'cast.image.replace' &&
      type !== 'cast.media.import' &&
      type !== 'cast.media.replace'
    )
      continue;
    const path = `actions.${index}`;
    const input = fields(raw, path, ['type', ...actionFields[type]], optionalActionFields[type]);
    if (type === 'cast.image.convert') {
      if (Object.hasOwn(input, 'data') === Object.hasOwn(input, 'sourceCastId'))
        invalid(path, 'Supply exactly one of data or sourceCastId.');
      if (!Object.hasOwn(input, 'data')) continue;
    }
    stableId(input.castId, `${path}.castId`);
    if (type.endsWith('.import')) text(input.name, `${path}.name`);
    if (typeof input.data !== 'string')
      invalid(`${path}.data`, 'Provide original bytes as base64.');
    const mime =
      type === 'cast.panorama.import'
        ? 'video/quicktime'
        : type === 'cast.gif.import'
          ? 'image/gif'
          : studioMediaMimes.find((value) => value === input.mime);
    if (type.startsWith('cast.media.') && !mime)
      invalid(
        `${path}.mime`,
        'Choose audio/wav, audio/mpeg, audio/ogg, audio/flac, video/mp4 or video/webm.',
      );
    requests.push({ index, data: input.data, mime });
  }
  return requests;
}

function readOriginalBase64(data: string, path: string, mime?: OriginalMime) {
  const maxBytes =
    mime === 'image/gif'
      ? studioAssetLimits.projectBytes
      : mime
        ? studioMediaLimits.assetBytes
        : studioAssetLimits.assetBytes;
  const tooLarge = () =>
    new StudioBridgeCommandError(
      413,
      mime && mime !== 'image/gif' ? 'STUDIO_MEDIA_TOO_LARGE' : 'STUDIO_IMAGE_TOO_LARGE',
      path,
      mime === 'image/gif'
        ? 'A GIF file can be at most 8 MiB.'
        : mime
          ? 'A Studio audio or video original can be at most 8 MiB.'
          : 'A Studio image can be at most 2 MiB.',
    );
  if (data.length > 4 * Math.ceil(maxBytes / 3)) throw tooLarge();
  const invalidBase64 = () =>
    invalid(
      path,
      mime
        ? 'Provide padded standard base64 of the original media bytes.'
        : 'Provide padded standard base64 of the original image bytes.',
    );
  if (!data.length || data.length % 4) invalidBase64();
  let decoded: string;
  try {
    decoded = atob(data);
  } catch {
    return invalidBase64();
  }
  if (btoa(decoded) !== data) return invalidBase64();
  if (decoded.length > maxBytes) throw tooLarge();
  return Uint8Array.from(decoded, (value) => value.charCodeAt(0));
}

/** Decode off the storage transaction. Equal inputs share one verified original per request. */
export async function prepareStudioBridgeOriginals(
  requests: ReturnType<typeof studioBridgeOriginalRequests>,
  signal: AbortSignal,
) {
  const prepared = new Map<number, PreparedStudioOriginal>();
  const byMime = new Map<OriginalMime | undefined, Map<string, PreparedStudioOriginal>>();
  for (const { index, data, mime } of requests) {
    signal.throwIfAborted();
    const path = `actions.${index}.data`;
    let byData = byMime.get(mime);
    if (!byData) byMime.set(mime, (byData = new Map()));
    let original = byData.get(data);
    if (!original) {
      try {
        const bytes = readOriginalBase64(data, path, mime);
        if (mime === 'video/quicktime') {
          const [{ prepareStudioPanorama }, { applyStudioPanorama }] = await Promise.all([
            import('./panorama-import'),
            import('./panorama-authoring'),
          ]);
          const prepared = await prepareStudioPanorama(
            new File([bytes], 'Panorama.mov', { type: mime }),
            signal,
          );
          original = {
            kind: 'panorama',
            data,
            apply: (graph, name, castId) =>
              applyStudioPanorama(graph, { ...prepared, name }, castId).graph,
          };
        } else if (mime === 'image/gif') {
          const { prepareStudioAnimatedGif, applyStudioAnimatedGif } =
            await import('./image-sequence');
          const animation = await prepareStudioAnimatedGif(
            new File([bytes], 'Animation.gif', { type: mime }),
            signal,
          );
          original = {
            kind: 'gif',
            data,
            animation,
            apply: (graph, name, castId, appearance) =>
              applyStudioAnimatedGif(graph, animation, name, castId, appearance).graph,
          };
        } else
          original = mime
            ? {
                kind: 'media',
                asset: await prepareStudioMedia(
                  new File([bytes], 'Studio media', { type: mime }),
                  signal,
                ),
              }
            : {
                kind: 'image',
                asset: await prepareStudioImage(new File([bytes], 'Studio image'), signal),
              };
        if (mime && original.kind === 'media' && original.asset.mime !== mime)
          invalid(
            `actions.${index}.mime`,
            `The original is ${original.asset.mime}. Set mime to match the file.`,
          );
        byData.set(data, original);
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof StorageError && !('code' in error))
          throw new StudioBridgeCommandError(
            error.status,
            'STUDIO_INVALID_ACTION',
            path,
            error.message,
          );
        throw error;
      }
    }
    prepared.set(index, original);
  }
  return prepared;
}

type BatchResult = { graph: Graph; results: StudioBridgeActionResult[] };
type ConversionStep = (ConversionRequest | GifConversionRequest) & { index: number };
type Converted = ConversionStep & { appearance: SequenceAppearance };

/** Walk the ordered edits identically before and inside the write transaction.
 * Only conversion pauses this walk. Its source may come from an earlier edit. */
function* evaluateStudioCommands(
  graph: Graph,
  input: unknown,
  preparedOriginals?: ReadonlyMap<number, PreparedStudioOriginal>,
): Generator<ConversionStep, BatchResult, SequenceAppearance> {
  const { baseVersion, actions } = readStudioBridgeBatch(input);
  assertStudioBridgeVersion(graph, baseVersion);

  let next = graph;
  const results: StudioBridgeActionResult[] = [];
  let sourceProject: StudioProjectV1 | undefined;
  const castOriginals: StudioCastOriginalBatch = {
    source: () => (sourceProject ??= getStudioProject(graph)),
    releasedOriginals: [],
  };
  for (const [index, raw] of actions.entries()) {
    const path = `actions.${index}`;
    try {
      const action = applyAction(next, raw, path, castOriginals, preparedOriginals?.get(index));
      const applied =
        'conversion' in action ? action.finish(yield { ...action.conversion, index }) : action;
      next = applied.graph;
      results.push(applied.result);
    } catch (error) {
      if (error instanceof StorageError && !('code' in error))
        throw new StudioBridgeCommandError(
          error.status,
          'STUDIO_INVALID_ACTION',
          path,
          error.message,
        );
      throw error;
    }
  }
  return {
    graph: pruneReleasedStudioCastOriginals(next, castOriginals.releasedOriginals),
    results,
  };
}

export function hasBitmapConversions(actions: readonly unknown[]) {
  return actions.some((raw) => {
    if (!raw || typeof raw !== 'object') return false;
    const type = Object.getOwnPropertyDescriptor(raw, 'type')?.value;
    return (
      type === 'cast.image.convert' ||
      (type === 'cast.gif.import' && Object.hasOwn(raw, 'imageOptions'))
    );
  });
}

export async function prepareStudioBridgeConversions(
  graph: Graph,
  input: unknown,
  originals: ReadonlyMap<number, PreparedStudioOriginal>,
  signal: AbortSignal,
) {
  const converted = new Map<number, Converted>();
  const steps = evaluateStudioCommands(graph, input, originals);
  let step = steps.next();
  while (!step.done) {
    signal.throwIfAborted();
    const request = step.value;
    let appearance: SequenceAppearance;
    try {
      if ('animation' in request) {
        const { prepareSequenceAppearance } = await import('./sequence-appearance');
        appearance = await prepareSequenceAppearance(
          request.animation.frames,
          request.options,
          request.colors,
          signal,
        );
      } else {
        const { prepareConvertedImage } = await import('./convert-image');
        appearance = {
          images: [
            await prepareConvertedImage(request.source, request.options, request.colors, signal),
          ],
        };
      }
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof StorageError)
        throw new StudioBridgeCommandError(
          error.status,
          'STUDIO_INVALID_ACTION',
          'actions.' + request.index,
          error.message,
        );
      throw error;
    }
    converted.set(request.index, { ...request, appearance });
    step = steps.next(appearance);
  }
  return converted;
}

/** Apply only decoded, verified originals. No worker or file reads while storage is locked. */
export function applyStudioBridgeCommands(
  graph: Graph,
  input: unknown,
  originals?: ReadonlyMap<number, PreparedStudioOriginal>,
  converted?: ReadonlyMap<number, Converted>,
): BatchResult {
  const steps = evaluateStudioCommands(graph, input, originals);
  let step = steps.next();
  while (!step.done) {
    const request = step.value;
    const { index, options, colors } = request;
    const prepared = converted?.get(index);
    if (
      !prepared ||
      ('source' in request
        ? !('source' in prepared) ||
          prepared.source.data !== request.source.data ||
          prepared.source.mime !== request.source.mime
        : !('animation' in prepared) || prepared.data !== request.data) ||
      JSON.stringify(prepared.options) !== JSON.stringify(options) ||
      prepared.colors?.join() !== colors?.join()
    )
      invalid('actions.' + index, 'Prepare this conversion with the current original and palette.');
    step = steps.next(prepared.appearance);
  }
  return step.value;
}
