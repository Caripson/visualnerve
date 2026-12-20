import { indexedPngColors } from './indexed-png';
import {
  getBehaviorLibrary,
  isBehaviorParameters,
  validateBehaviorLibrary,
  type BehaviorParameters,
} from '../behaviors/document';
import {
  BEHAVIOR_STUDIO_VERSION,
  compileBehavior,
  compileStudioBehavior,
  validateBehaviorBindings,
  type BehaviorStudioScope,
} from '../behaviors/language';
import {
  BEHAVIOR_LIMITS,
  isStudioCuePointName,
  isStudioFieldText,
  STUDIO_CUE_POINT_LIMIT,
  STUDIO_FIELD_LIMIT,
} from '../behaviors/language-contract';
import { studioScriptKind } from '../behaviors/studio-scripts';
import {
  isStudioTextRuns,
  studioFontSizeLimits,
  studioTextRunLimit,
  type StudioRunStyle,
  type StudioTextRun,
} from '../behaviors/text-runs';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import {
  STORYBOARD_NARRATION_LIMIT,
  STORYBOARD_REFERENCE_LIMIT,
  STORYBOARD_SCENE_LIMIT,
  validateStoryboardView,
  type StoryboardView,
} from '../presentation/storyboard';
import { jsonBytes } from '../security/vault-codec';
import { VaultCryptoError } from '../security/vault-errors';
import {
  isStudioTextCueText,
  studioMediaLimits,
  studioMediaTrackLimits,
  studioAudioMimes,
  type StudioMediaAssetV1,
  type StudioMediaCuePoint,
  type StudioMediaTrack,
} from './media-definition';
import { isStudioBackdropInkKind, type StudioBackdropInkKind } from './ink-modes';
import { studioMatteError, studioInkError } from './sprite-matte';
import {
  studioPhysicsAdapterVersion,
  studioPhysicsBodyLimit,
  studioPhysicsLimits,
  studioPhysicsScenarioLimit,
  studioPhysicsScenarioNameLimit,
  studioPhysicsStepTicks,
  type StudioPhysicsBody,
  type StudioPhysicsScenario,
  type StudioPhysicsSettings,
} from './physics-definition';
import type { StudioMarker, StudioScoreCue } from './score-runtime';
import { studioScoreEffects, type StudioScoreEffect } from './score-effects';
import { studioPaletteLimit, type StudioPalette, type StudioPalettePoint } from './score-palettes';
export type { StudioPalette, StudioPalettePoint } from './score-palettes';
import { createMediaWaitResolver } from './score-media-waits';
import {
  isStudioTempoFps,
  isStudioTempoRate,
  studioScoreWaitDurationLimitMs,
  studioTempoMaxFps,
  studioTempoMinFps,
  type StudioTempoPoint,
} from './score-tempo';
import {
  studioTransitionDirections,
  studioTransitionKinds,
  type StudioTransitionPoint,
} from './score-transitions';
import {
  studioBodyBindingMetrics,
  studioWorkBindingMetrics,
  type StudioPropertyBinding,
} from './property-binding-definition';
import {
  studioBehaviorBindingGroups,
  studioMarkerParameters,
  studioMessageTargetParameters,
  validateStudioMessageTargets,
  type StudioBehaviorCollections,
} from './behavior-references';
import {
  handlesAudioCastEvent,
  studioBehaviorMediaCatalog,
  studioBehaviorMediaReferences,
  validateStudioBehaviorMedia,
} from './behavior-media';
import { studioFieldCastIds } from './field-placements';

export { studioBehaviorBindingGroups, studioFieldCastIds };

export type {
  StudioPhysicsBody,
  StudioPhysicsScenario,
  StudioPhysicsSettings,
} from './physics-definition';
export type { StudioMarker, StudioScoreCue } from './score-runtime';

type UUID = string;

export interface StudioAssetV1 {
  id: UUID;
  formatVersion: 1;
  mime: 'image/png' | 'image/jpeg' | 'image/webp';
  encoding: 'base64';
  data: string;
  byteLength: number;
  widthPx: number;
  heightPx: number;
  sha256: string;
}

export interface StudioTextStyle extends StudioRunStyle {
  background?: string;
  textAlign?: 'left' | 'center' | 'right';
}

export interface StudioShapeStyle {
  fill?: string;
  stroke?: string;
  strokeWidthPx?: number;
}

interface StudioCastIntrinsicSize {
  widthPx: number;
  heightPx: number;
}

export const studioCastStyleLimits = {
  ...studioFontSizeLimits,
  maxStrokeWidthPx: 64,
} as const;

/** Fractions of the untransformed artwork size, measured from its top left. */
export interface StudioRegistrationPoint {
  x: number;
  y: number;
}

export const studioRegistrationLimits = { min: -8, max: 9 } as const;

export interface StudioVectorPoint {
  x: number;
  y: number;
}

/** Coordinates use the intrinsic artwork size. Handles are relative to the vertex. */
export interface StudioVectorVertex extends StudioVectorPoint {
  in?: StudioVectorPoint;
  out?: StudioVectorPoint;
}

export interface StudioVectorPath {
  closed: boolean;
  vertices: StudioVectorVertex[];
}

export type StudioVectorFill =
  | { kind: 'none' }
  | { kind: 'solid'; color: string }
  | {
      kind: 'linear' | 'radial';
      start: string;
      end: string;
      angle: number;
      cycles: number;
      spread: number;
      offsetX: number;
      offsetY: number;
    };

export interface StudioVector {
  kind: 'vector';
  intrinsicSize: StudioCastIntrinsicSize;
  regPoint?: StudioRegistrationPoint;
  paths: StudioVectorPath[];
  fill: StudioVectorFill;
  stroke: string;
  strokeWidthPx: number;
}

export const studioVectorLimits = {
  paths: 64,
  verticesPerPath: 1024,
  vertices: 2048,
  coordinate: 32768,
  cycles: 16,
} as const;

/** A self-contained, frame-zero Score. Only Cast IDs refer to the parent project. */
export interface StudioFilmLoopSource {
  scene: Scene;
  channels: ScoreChannel[];
  sprites: SpriteInstance[];
  spans: ScoreSpan[];
  tracks: StudioTrack[];
  audioClips: StudioAudioClip[];
  stageLayerOrder: StudioStageLayerOrder;
}

export interface StudioFilmLoop {
  kind: 'filmLoop';
  source: StudioFilmLoopSource;
  bounds: { xPx: number; yPx: number; widthPx: number; heightPx: number };
  loop: boolean;
  audio: boolean;
  framing: 'scale' | 'crop' | 'center';
}

export const studioFilmLoopLimits = {
  frames: 3600,
  spans: 256,
  samples: 20_000,
  audioClips: 256,
  placements: 4096,
} as const;

export function studioFilmLoopCastIds(source: StudioFilmLoopSource): Set<string> {
  const ids = new Set(source.sprites.map((sprite) => sprite.castId));
  for (const { ink } of source.sprites) if (ink?.kind === 'mask') ids.add(ink.castId);
  for (const span of source.spans) for (const key of span.castFrames ?? []) ids.add(key.castId);
  for (const clip of source.audioClips) ids.add(clip.castId);
  return ids;
}

/** Fully composited frames share the same verified PNG assets as other Cast images. */
export interface StudioAnimatedGif {
  kind: 'animatedGif';
  /** Show every placement of this member in the foreground. Defaults to false. */
  directToStage?: boolean;
  /** Each composited PNG can have its own embedded color table and movie slot mapping. */
  frames: { assetId: UUID; delayMs: number; paletteIndices?: number[] }[];
  /** GIF repeat extension. Omitted plays once, zero forever, positive values repeat after the first play. */
  loopCount?: number;
}

export interface StudioGifPlayback {
  mode?: 'normal' | 'fixed' | 'lockStep';
  fixedRate?: number;
  startFrame?: number;
  /** Overrides the file with a total number of plays. Zero means forever. */
  loopCount?: number;
  paused?: boolean;
}

/** A spherical rectangle, centred at (pan, tilt). All angles are in degrees. */
export interface StudioPanoramaHotspot {
  id: number;
  name: string;
  pan: number;
  tilt: number;
  width: number;
  height: number;
  targetNodeId: number;
  disabled?: boolean;
}

export interface StudioPanoramaNode {
  id: number;
  name: string;
  assetId: UUID;
  pan: number;
  tilt: number;
  /** Vertical angle of the camera when entering the node. */
  fieldOfView: number;
  hotspots: StudioPanoramaHotspot[];
}

/** Node and hotspot IDs belong to the panorama, independent of Chart node IDs. */
export interface StudioPanorama {
  kind: 'panorama';
  widthPx: number;
  heightPx: number;
  startNodeId: number;
  nodes: StudioPanoramaNode[];
}

export type CastContent =
  | StudioPalette
  | StudioAnimatedGif
  | StudioPanorama
  | StudioFilmLoop
  | StudioVector
  | { kind: 'asset'; assetId: UUID; regPoint?: StudioRegistrationPoint; paletteIndices?: number[] }
  | {
      kind: 'media';
      assetId: UUID;
      /** Video only. A shared foreground setting, independent of the selected tracks. */
      directToStage?: boolean;
      cuePoints?: StudioMediaCuePoint[];
      /** Video tracks 1 and 2 are the picture and original sound. Added tracks start at 3. */
      tracks?: StudioMediaTrack[];
      /** Defaults to 2. Use 0 for silence. */
      audioTrack?: number;
      /** Defaults to 0 (off). */
      textTrack?: number;
    }
  | {
      kind: 'shape';
      shape: 'rectangle' | 'ellipse';
      intrinsicSize?: StudioCastIntrinsicSize;
      style?: StudioShapeStyle;
    }
  | {
      kind: 'text';
      text: string;
      intrinsicSize?: StudioCastIntrinsicSize;
      style?: StudioTextStyle;
      runs?: readonly StudioTextRun[];
      editable?: boolean;
      autoTab?: boolean;
    }
  | {
      kind: 'button';
      text: string;
      intrinsicSize?: StudioCastIntrinsicSize;
      action?: { kind: 'goto'; markerId: UUID };
    }
  | { kind: 'chartNode' };

export function isStudioCastFrameContent(
  content: CastContent,
): content is Extract<CastContent, { kind: 'shape' | 'asset' }> {
  return content.kind === 'shape' || content.kind === 'asset';
}

export function isStudioSpriteColorEditable(content: CastContent): boolean {
  // Only video media can be placed as a Stage sprite.
  return isStudioCastFrameContent(content) || content.kind === 'media';
}

export function supportsStudioColorAnimation(content: CastContent): boolean {
  return (
    content.kind !== 'filmLoop' &&
    content.kind !== 'vector' &&
    content.kind !== 'animatedGif' &&
    content.kind !== 'panorama'
  );
}

/** Remap these references only on cloned content. Node IDs and hotspot links
 * stay local to the panorama, even across Studio and Cast collection copies. */
export function studioCastImageReferences(content: CastContent): readonly { assetId: UUID }[] {
  if (content.kind === 'animatedGif') return content.frames;
  if (content.kind === 'panorama') return content.nodes;
  return content.kind === 'asset' ? [content] : [];
}

export function studioCastImageIds(content: CastContent): string[] {
  return studioCastImageReferences(content).map(({ assetId }) => assetId);
}

/** Alternate soundtracks share originals with Cast members. Retain them even
 * when muted, and only rewrite asset IDs when operating on cloned content. */
export function studioCastMediaReferences(content: CastContent): readonly { assetId: UUID }[] {
  if (content.kind !== 'media') return [];
  return [content, ...(content.tracks?.filter((track) => track.kind === 'audio') ?? [])];
}

export function studioCastMediaIds(content: CastContent): string[] {
  return studioCastMediaReferences(content).map(({ assetId }) => assetId);
}

/** Compare the selected mask original when saving an Inspector draft across tabs. */
export function studioInkMaskSource(project: StudioProjectV1 | undefined, value: unknown) {
  if (
    !value ||
    typeof value !== 'object' ||
    !('kind' in value) ||
    value.kind !== 'mask' ||
    !('castId' in value)
  )
    return;
  return project?.cast.find((m) => m.id === value.castId)?.content;
}

/** Pixel inks consume original PNG pixels. Blend is independent of the artwork. */
export function supportsStudioInk(content: CastContent, asset?: Pick<StudioAssetV1, 'mime'>) {
  return content.kind === 'asset' && asset?.mime === 'image/png';
}
export function supportsStudioMatte(content: CastContent, asset?: Pick<StudioAssetV1, 'mime'>) {
  return content.kind === 'shape' || (content.kind === 'asset' && asset?.mime === 'image/png');
}

export interface CastMember {
  id: UUID;
  name: string;
  content: CastContent;
}

/** Destination of the original TL, TR, BR and BL corners, in local box fractions. */
export type SpriteQuad = [
  StudioVectorPoint,
  StudioVectorPoint,
  StudioVectorPoint,
  StudioVectorPoint,
];
export type SpriteOrientation = {
  flipH?: boolean;
  flipV?: boolean;
  skewDeg?: number;
  quad?: SpriteQuad;
};

export { isStudioBackdropInk, type StudioBackdropInkKind } from './ink-modes';

export type StudioSpriteInk =
  | { kind: StudioBackdropInkKind }
  | { kind: 'mask'; castId: UUID; colorMode?: 'rgb' }
  | { kind: 'lighten' | 'darken'; foreground: string; background: string }
  | { kind: 'backgroundTransparent'; color: string }
  | { kind: 'notCopy' }
  | { kind: 'blend' };

export interface SpriteInstance {
  id: UUID;
  castId: UUID;
  name: string;
  nodeId?: string;
  bodyId?: UUID;
  locked?: boolean;
  editable?: boolean;
  matte?: boolean;
  trails?: boolean;
  /** Vector artwork only. This placement can play above composited sprites. */
  directToStage?: boolean;
  ink?: StudioSpriteInk;
  pivot?: StudioRegistrationPoint;
  filmLoop?: { startFrame?: number; loop?: boolean; audio?: boolean };
  gif?: StudioGifPlayback;
  color?: string;
  transform: SpriteOrientation & {
    xPx: number;
    yPx: number;
    widthPx: number;
    heightPx: number;
    rotationRad: number;
  };
  opacity: number;
}

export interface Scene {
  id: UUID;
  name: string;
  frameCount: number;
}

export interface ScoreChannel {
  id: UUID;
  sceneId: UUID;
  name: string;
}

export interface StudioCastFrame {
  /** Offset from the start of the span, held until the next change. */
  frame: number;
  castId: UUID;
  /** Relative to the placement's saved dimensions, about its center. */
  widthScale?: number;
  heightScale?: number;
}

export const studioCastFrameLimit = 256;

export interface ScoreSpan {
  castFrames?: StudioCastFrame[];
  id: UUID;
  channelId: UUID;
  spriteId: UUID;
  firstFrame: number;
  endFrame: number;
  mediaVolume?: number;
  /** Source frames already played before this piece of a video, GIF or Film Loop span. */
  sourceOffsetFrames?: number;
  /** Allow the audience to drag this placement during playback. Defaults to false. */
  moveable?: boolean;
}

export interface StudioAudioClip {
  id: UUID;
  sceneId: UUID;
  castId: UUID;
  name: string;
  firstFrame: number;
  endFrame: number;
  /** Source audio frames skipped before the start of this clip. */
  offsetFrames?: number;
  volume: number;
}

export const studioTrackProperties = ['position', 'scale', 'rotation', 'color', 'opacity'] as const;
export const studioKeyframeEasings = ['linear', 'ease-in', 'ease-out', 'ease-in-out'] as const;

export type StudioTrackProperty = (typeof studioTrackProperties)[number];
export type StudioKeyframeEasing = (typeof studioKeyframeEasings)[number];
export type StudioKeyframeValue = number | string | { xPx: number; yPx: number };

export interface StudioPositionTween {
  /** 0 follows a straight segment, 1 uses normal tangents, 2 exaggerates the curve. */
  curvature: number;
  /** Match tangents when the last position coincides with the first. */
  continuous?: boolean;
  /** Weight the tangents by the number of frames between positions. */
  smoothChanges?: boolean;
}

export interface StudioKeyframe {
  id: UUID;
  /** Frame offset from the containing span's first frame. */
  frame: number;
  value: StudioKeyframeValue;
  /** Progress from this key to the next key in time. Defaults to linear. */
  easing?: StudioKeyframeEasing;
  /** Overrides the position track's curvature from this key to the next one. */
  curvature?: number;
}

export interface StudioTrack {
  id: UUID;
  spanId: UUID;
  property: StudioTrackProperty;
  keyframes: StudioKeyframe[];
  positionTween?: StudioPositionTween;
  /** Reversed curves hold the first key and return to the authored value after the last key. */
  reversedSampling?: true;
}

export function isStudioTrackProperty(value: unknown): value is StudioTrackProperty {
  return studioTrackProperties.some((property) => property === value);
}

export function isStudioKeyframeEasing(value: unknown): value is StudioKeyframeEasing {
  return studioKeyframeEasings.some((easing) => easing === value);
}

export function studioBodyOwnsTrack(property: StudioTrackProperty): boolean {
  return property === 'position' || property === 'scale' || property === 'rotation';
}

export interface StudioMovieBehaviorInstance {
  id: UUID;
  definitionId: string;
  enabled: boolean;
  parameters: BehaviorParameters;
}

export interface StudioBehaviorInstance extends StudioMovieBehaviorInstance {
  spriteId: UUID;
  spanId?: UUID;
}

export interface StudioCastBehaviorInstance extends StudioMovieBehaviorInstance {
  castId: UUID;
}

export interface StudioSceneBehaviorInstance extends StudioMovieBehaviorInstance {
  sceneId: UUID;
}

export interface StudioFrameBehaviorInstance extends StudioSceneBehaviorInstance {
  frame: number;
}

export interface StudioChartBinding {
  id: UUID;
  nodeId: UUID;
  trigger: 'activate';
  action: { kind: 'goto'; markerId: UUID };
}

export interface StudioExplainStep {
  id: UUID;
  title: string;
  instruction: string;
  nodeIds: UUID[];
  edgeIds: UUID[];
  view?: StoryboardView;
  score?: {
    markerId: UUID;
    mode: 'continue' | 'reset';
    scenarioId?: string;
    physicsScenarioId?: UUID | null;
  };
  pauseForExperiment: boolean;
  exploreControlIds?: UUID[];
}

export interface StudioExploreControl {
  id: UUID;
  label: string;
  help: string;
  unit: string;
  target:
    | { kind: 'edge-enabled'; edgeId: UUID }
    | { kind: 'source-rate'; nodeId: UUID }
    | { kind: 'work-capacity'; nodeId: UUID };
  input:
    | { kind: 'boolean'; initial: boolean }
    | { kind: 'number'; initial: number; min: number; max: number; step: number }
    | { kind: 'choice'; initial: number; options: { label: string; value: number }[] };
}

export interface StudioStageFrame {
  widthPx: number;
  heightPx: number;
  background: string;
}

export const studioStageFrameMaxPixels = 8192;
export const defaultStudioStageFrame = {
  widthPx: 1280,
  heightPx: 720,
  background: 'transparent',
} as const satisfies StudioStageFrame;
export const studioStageFrameFields = ['widthPx', 'heightPx', 'background'] as const;

export type StudioStageLayerOrder = 'sprite' | 'score';

export function isStudioStageLayerOrder(value: unknown): value is StudioStageLayerOrder {
  return value === 'sprite' || value === 'score';
}

export function getStudioStageLayerOrder(project?: StudioProjectV1): StudioStageLayerOrder {
  return project?.stageLayerOrder ?? 'sprite';
}

export function isStudioScoreEffectList(value: unknown): value is StudioScoreEffect[] {
  return (
    Array.isArray(value) &&
    value.length <= studioScoreEffects.length &&
    new Set(value).size === value.length &&
    Array.from(value).every((effect) => studioScoreEffects.includes(effect))
  );
}

export interface StudioProjectV1 {
  schemaVersion: 1;
  assets: StudioAssetV1[];
  cast: CastMember[];
  sprites: SpriteInstance[];
  scenes: Scene[];
  channels: ScoreChannel[];
  spans: ScoreSpan[];
  mediaAssets?: StudioMediaAssetV1[];
  audioClips?: StudioAudioClip[];
  stageFrame?: StudioStageFrame;
  stageLayerOrder?: StudioStageLayerOrder;
  disabledScoreEffects?: StudioScoreEffect[];
  tracks?: StudioTrack[];
  markers?: StudioMarker[];
  cues?: StudioScoreCue[];
  tempoPoints?: StudioTempoPoint[];
  paletteCastId?: UUID;
  palettePoints?: StudioPalettePoint[];
  transitionPoints?: StudioTransitionPoint[];
  chartBindings?: StudioChartBinding[];
  propertyBindings?: StudioPropertyBinding[];
  explainSteps?: StudioExplainStep[];
  exploreControls?: StudioExploreControl[];
  behaviorInstances?: StudioBehaviorInstance[];
  frameBehaviors?: StudioFrameBehaviorInstance[];
  movieBehaviors?: StudioMovieBehaviorInstance[];
  sceneBehaviors?: StudioSceneBehaviorInstance[];
  castBehaviors?: StudioCastBehaviorInstance[];
  physics?: StudioPhysicsSettings;
  bodies?: StudioPhysicsBody[];
  physicsScenarios?: StudioPhysicsScenario[];
}

/** Index once per sprite even when an original is held or repeated across spans. */
export function studioCastSpriteUses(project?: Pick<StudioProjectV1, 'sprites' | 'spans'>) {
  const uses = new Map<string, SpriteInstance[]>();
  const sequenceUses = new Map<string, Set<string>>();
  for (const span of project?.spans ?? []) {
    if (!span.castFrames?.length) continue;
    const ids = sequenceUses.get(span.spriteId) ?? new Set<string>();
    for (const { castId } of span.castFrames) ids.add(castId);
    sequenceUses.set(span.spriteId, ids);
  }
  for (const sprite of project?.sprites ?? []) {
    const ids = sequenceUses.get(sprite.id) ?? new Set<string>();
    ids.add(sprite.castId);
    if (sprite.ink?.kind === 'mask') ids.add(sprite.ink.castId);
    for (const id of ids) {
      const instances = uses.get(id);
      if (instances) instances.push(sprite);
      else uses.set(id, [sprite]);
    }
  }
  return uses;
}

export function studioBehaviorInstances(project: StudioBehaviorCollections) {
  return [
    ...(project.behaviorInstances ?? []),
    ...(project.frameBehaviors ?? []),
    ...(project.movieBehaviors ?? []),
    ...(project.sceneBehaviors ?? []),
    ...(project.castBehaviors ?? []),
  ];
}

export type StudioProjectExtension =
  | StudioProjectV1
  | { schemaVersion: number; [key: string]: unknown };

export interface StudioEnvelope {
  format: 'visual-nerve-studio';
  formatVersion: 1;
  graph: Graph;
}

export type StudioProjectFileV1 = StudioEnvelope;

export const studioAssetLimits = {
  assetBytes: 2 * 1024 * 1024,
  projectBytes: 8 * 1024 * 1024,
  sidePixels: 4096,
  decodedPixels: 16_000_000,
} as const;

const projectPath = 'diagram.settings.studio';
const requiredCollections = ['assets', 'cast', 'sprites', 'scenes', 'channels', 'spans'] as const;
const optionalCollections = [
  'mediaAssets',
  'audioClips',
  ...studioBehaviorBindingGroups.map(([, key]) => key),
  'markers',
  'cues',
  'tempoPoints',
  'palettePoints',
  'transitionPoints',
  'chartBindings',
  'propertyBindings',
  'explainSteps',
  'exploreControls',
  'tracks',
  'bodies',
  'physicsScenarios',
] as const;
export const studioCollections = [...requiredCollections, ...optionalCollections] as const;
export const studioIdentityCollections = [
  ...studioCollections,
  'keyframes',
  'physics',
  'colliders',
] as const;
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const explainStepTargetLimit = 20_000;

export class StudioDocumentError extends StorageError {
  readonly issues: { path: string; code: string; message: string }[];

  constructor(
    status: number,
    readonly code: string,
    path: string,
    message: string,
  ) {
    super(status, message);
    this.issues = [{ path, code, message }];
  }
}

function requireValue(condition: unknown, path: string, message: string): asserts condition {
  if (!condition) throw new StudioDocumentError(422, 'STUDIO_INVALID', path, message);
}

function limit(path: string, message: string): never {
  throw new StudioDocumentError(413, 'STUDIO_LIMIT', path, message);
}

function record(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value))
  );
}

type FieldCheck = (
  value: unknown,
  path: string,
  required: readonly string[],
  optional?: readonly string[],
) => Record<string, unknown>;

function studioFields(onUnknownField: (key: string, path: string) => void): FieldCheck {
  return (input, path, required, optional = []) => {
    requireValue(record(input), path, 'Expected a Studio object.');
    requireValue(
      required.every((key) => Object.hasOwn(input, key)),
      path,
      `Expected ${required.join(', ')}.`,
    );
    for (const key of Object.keys(input))
      if (!required.includes(key) && !optional.includes(key)) onUnknownField(key, path);
    return input;
  };
}

const strictStudioFields = studioFields((key, path) =>
  requireValue(false, `${path}.${key}`, 'Unknown Studio field.'),
);

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
}

function identity(value: unknown, path: string): asserts value is UUID {
  requireValue(typeof value === 'string' && uuid.test(value), path, 'Expected a stable UUID.');
}

function name(value: unknown, path: string) {
  requireValue(typeof value === 'string' && value.trim().length > 0, path, 'Enter a name.');
}

function integer(value: unknown, minimum: number, path: string): asserts value is number {
  requireValue(
    typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum,
    path,
    `Expected a safe integer of at least ${minimum}.`,
  );
}

function validateStageFrame(value: unknown, path: string, fields: FieldCheck) {
  const frame = fields(value, path, studioStageFrameFields);
  for (const key of ['widthPx', 'heightPx'] as const) {
    const dimension = frame[key];
    requireValue(
      typeof dimension === 'number' &&
        Number.isSafeInteger(dimension) &&
        dimension >= 1 &&
        dimension <= studioStageFrameMaxPixels,
      `${path}.${key}`,
      `Enter a whole Stage frame dimension from 1 to ${studioStageFrameMaxPixels} pixels.`,
    );
  }
  requireValue(
    typeof frame.background === 'string' &&
      (frame.background === 'transparent' || /^#[0-9a-f]{6}$/i.test(frame.background)),
    `${path}.background`,
    'Choose transparent or a six-digit hexadecimal Stage background.',
  );
}

function finite(value: unknown, path: string): asserts value is number {
  requireValue(
    typeof value === 'number' && Number.isFinite(value),
    path,
    'Expected a finite number.',
  );
}

type Validate<T> = (value: unknown, path: string, fields: FieldCheck) => asserts value is T;

function readCollection<T extends { id: UUID }>(
  value: unknown,
  key: string,
  validate: Validate<T>,
  fields: FieldCheck,
  root = projectPath,
) {
  const path = `${root}.${key}`;
  requireValue(Array.isArray(value), path, 'Expected a Studio collection.');
  const items = new Map<UUID, T>();
  for (const [index, item] of value.entries()) {
    const itemPath = `${path}.${index}`;
    validate(item, itemPath, fields);
    requireValue(
      !items.has(item.id),
      `${itemPath}.id`,
      'Studio IDs must be unique in a collection.',
    );
    items.set(item.id, item);
  }
  return items;
}

function asset(value: unknown, path: string, fields: FieldCheck): asserts value is StudioAssetV1 {
  const item = fields(value, path, [
    'id',
    'formatVersion',
    'mime',
    'encoding',
    'data',
    'byteLength',
    'widthPx',
    'heightPx',
    'sha256',
  ]);
  identity(item.id, `${path}.id`);
  requireValue(
    item.formatVersion === 1,
    `${path}.formatVersion`,
    'Expected asset format version 1.',
  );
  requireValue(
    item.mime === 'image/png' || item.mime === 'image/jpeg' || item.mime === 'image/webp',
    `${path}.mime`,
    'Choose a PNG, JPEG or WebP asset.',
  );
  requireValue(item.encoding === 'base64', `${path}.encoding`, 'Expected base64 image data.');
  integer(item.byteLength, 1, `${path}.byteLength`);
  if (item.byteLength > studioAssetLimits.assetBytes)
    limit(path, 'Studio assets support at most 2 MiB per image.');
  integer(item.widthPx, 1, `${path}.widthPx`);
  integer(item.heightPx, 1, `${path}.heightPx`);
  if (
    item.widthPx > studioAssetLimits.sidePixels ||
    item.heightPx > studioAssetLimits.sidePixels ||
    item.widthPx * item.heightPx > studioAssetLimits.decodedPixels
  )
    limit(path, 'Studio images support at most 4096 pixels per side and 16 million pixels.');
  validateAssetBytes(item, item.byteLength, path);
}

function validateAssetBytes(item: Record<string, unknown>, byteLength: number, path: string) {
  requireValue(
    typeof item.sha256 === 'string' && /^[\da-f]{64}$/i.test(item.sha256),
    `${path}.sha256`,
    'Expected a hexadecimal SHA-256 digest.',
  );
  requireValue(
    typeof item.data === 'string' &&
      item.data.length === 4 * Math.ceil(byteLength / 3) &&
      /^[A-Za-z0-9+/]+={0,2}$/.test(item.data),
    `${path}.data`,
    'Expected base64 data with the declared byte length.',
  );
  const padding = (3 - (byteLength % 3)) % 3;
  requireValue(
    padding === 0
      ? !item.data.endsWith('=')
      : padding === 1
        ? /[AEIMQUYcgkosw048]=$/.test(item.data)
        : /[AQgw]==$/.test(item.data),
    `${path}.data`,
    'Asset data must use canonical base64 padding for the declared byte length.',
  );
}

function mediaAsset(
  value: unknown,
  path: string,
  fields: FieldCheck,
): asserts value is StudioMediaAssetV1 {
  const isVideo = record(value) && value.kind === 'video';
  const item = fields(value, path, [
    'id',
    'kind',
    'formatVersion',
    'mime',
    'encoding',
    'data',
    'byteLength',
    'durationMs',
    'sha256',
    ...(isVideo ? ['widthPx', 'heightPx'] : []),
  ]);
  identity(item.id, `${path}.id`);
  requireValue(
    item.formatVersion === 1 && item.encoding === 'base64',
    path,
    'Use version 1 base64 media data.',
  );
  requireValue(
    isVideo
      ? item.mime === 'video/mp4' || item.mime === 'video/webm'
      : item.kind === 'audio' && studioAudioMimes.some((mime) => mime === item.mime),
    `${path}.mime`,
    'Choose WAV, MP3, Ogg or FLAC audio, or MP4/WebM video.',
  );
  integer(item.byteLength, 1, `${path}.byteLength`);
  if (item.byteLength > studioMediaLimits.assetBytes)
    limit(path, 'A Studio audio or video original can be at most 8 MiB.');
  integer(item.durationMs, 1, `${path}.durationMs`);
  if (isVideo) {
    integer(item.widthPx, 1, `${path}.widthPx`);
    integer(item.heightPx, 1, `${path}.heightPx`);
    if (
      item.widthPx > studioMediaLimits.sidePixels ||
      item.heightPx > studioMediaLimits.sidePixels ||
      item.widthPx * item.heightPx > studioMediaLimits.decodedPixels
    )
      limit(path, 'Studio videos support at most 4096 pixels per side and 16 million pixels.');
  }
  validateAssetBytes(item, item.byteLength, path);
}

function textStyle(value: unknown, path: string, fields: FieldCheck) {
  const style = fields(
    value,
    path,
    [],
    ['color', 'background', 'fontSizePx', 'fontWeight', 'fontStyle', 'textAlign'],
  );
  if (Object.hasOwn(style, 'color'))
    requireValue(
      isHexColor(style.color),
      `${path}.color`,
      'Use a six-digit hexadecimal text color.',
    );
  if (Object.hasOwn(style, 'background'))
    requireValue(
      style.background === 'transparent' || isHexColor(style.background),
      `${path}.background`,
      'Choose transparent or a six-digit hexadecimal text background.',
    );
  if (Object.hasOwn(style, 'fontSizePx')) {
    const { minFontSizePx, maxFontSizePx } = studioCastStyleLimits;
    finite(style.fontSizePx, `${path}.fontSizePx`);
    requireValue(
      style.fontSizePx >= minFontSizePx && style.fontSizePx <= maxFontSizePx,
      `${path}.fontSizePx`,
      `Choose a text size from ${minFontSizePx} to ${maxFontSizePx} pixels.`,
    );
  }
  if (Object.hasOwn(style, 'fontWeight'))
    requireValue(
      style.fontWeight === 'normal' || style.fontWeight === 'bold',
      `${path}.fontWeight`,
      'Choose normal or bold text.',
    );
  if (Object.hasOwn(style, 'fontStyle'))
    requireValue(
      style.fontStyle === 'normal' || style.fontStyle === 'italic',
      `${path}.fontStyle`,
      'Choose normal or italic text.',
    );
  if (Object.hasOwn(style, 'textAlign'))
    requireValue(
      style.textAlign === 'left' || style.textAlign === 'center' || style.textAlign === 'right',
      `${path}.textAlign`,
      'Choose left, center or right alignment.',
    );
}

function shapeStyle(value: unknown, path: string, fields: FieldCheck) {
  const style = fields(value, path, [], ['fill', 'stroke', 'strokeWidthPx']);
  for (const key of ['fill', 'stroke'] as const) {
    if (Object.hasOwn(style, key))
      requireValue(
        style[key] === 'transparent' || isHexColor(style[key]),
        `${path}.${key}`,
        'Use transparent or a six-digit hexadecimal color.',
      );
  }
  if (Object.hasOwn(style, 'strokeWidthPx')) {
    const { maxStrokeWidthPx } = studioCastStyleLimits;
    finite(style.strokeWidthPx, `${path}.strokeWidthPx`);
    requireValue(
      style.strokeWidthPx >= 0 && style.strokeWidthPx <= maxStrokeWidthPx,
      `${path}.strokeWidthPx`,
      `Choose a stroke width from 0 to ${maxStrokeWidthPx} pixels.`,
    );
  }
}

function markerAction(value: unknown, path: string, fields: FieldCheck) {
  const action = fields(value, path, ['kind', 'markerId']);
  requireValue(action.kind === 'goto', `${path}.kind`, 'Choose Go to marker.');
  identity(action.markerId, `${path}.markerId`);
}

function castIntrinsicSize(content: Record<string, unknown>, path: string, fields: FieldCheck) {
  if (!Object.hasOwn(content, 'intrinsicSize')) return;
  const sizePath = `${path}.intrinsicSize`;
  const dimensions = ['widthPx', 'heightPx'] as const;
  const size = fields(content.intrinsicSize, sizePath, dimensions);
  for (const dimension of dimensions) {
    const dimensionPath = `${sizePath}.${dimension}`;
    const value = size[dimension];
    finite(value, dimensionPath);
    requireValue(value > 0, dimensionPath, 'Cast dimensions must be positive.');
  }
}

function validateFieldText(text: unknown, path: string) {
  requireValue(
    isStudioFieldText(text),
    path,
    `Editable text requires valid Unicode, LF line breaks and at most ${BEHAVIOR_LIMITS.sourceLength} UTF-16 units.`,
  );
}

export function validateStudioRegistrationPoint(
  value: unknown,
  path: string,
  fields: FieldCheck = strictStudioFields,
): asserts value is StudioRegistrationPoint {
  const point = fields(value, path, ['x', 'y']);
  const { min, max } = studioRegistrationLimits;
  for (const key of ['x', 'y'] as const) {
    const coordinate = point[key];
    finite(coordinate, `${path}.${key}`);
    requireValue(
      coordinate >= min && coordinate <= max,
      `${path}.${key}`,
      `Use a registration coordinate from ${min} to ${max}.`,
    );
  }
}

export function validateStudioFilmLoopBounds(
  value: unknown,
  path: string,
  fields: FieldCheck = strictStudioFields,
): asserts value is StudioFilmLoop['bounds'] {
  const keys = ['xPx', 'yPx', 'widthPx', 'heightPx'] as const;
  const bounds = fields(value, path, keys);
  for (const key of keys) finite(bounds[key], path + '.' + key);
  for (const key of ['widthPx', 'heightPx'] as const)
    requireValue(
      (bounds[key] as number) > 0,
      path + '.' + key,
      'Film Loop dimensions must be positive.',
    );
}

export function validateStudioGifPlayback(
  value: unknown,
  path: string,
  fields: FieldCheck = strictStudioFields,
): asserts value is StudioGifPlayback {
  const settings = fields(
    value,
    path,
    [],
    ['mode', 'fixedRate', 'startFrame', 'loopCount', 'paused'],
  );
  if (Object.hasOwn(settings, 'mode'))
    requireValue(
      settings.mode === 'normal' || settings.mode === 'fixed' || settings.mode === 'lockStep',
      path + '.mode',
      'Choose normal, fixed or lockStep GIF playback.',
    );
  if (Object.hasOwn(settings, 'fixedRate')) {
    integer(settings.fixedRate, 1, path + '.fixedRate');
    requireValue(
      settings.fixedRate <= 120,
      path + '.fixedRate',
      'Choose at most 120 frames per second.',
    );
  }
  if (Object.hasOwn(settings, 'startFrame')) {
    integer(settings.startFrame, 0, path + '.startFrame');
    requireValue(
      settings.startFrame < studioCastFrameLimit,
      path + '.startFrame',
      'Choose a frame within the animated GIF.',
    );
  }
  if (Object.hasOwn(settings, 'loopCount')) {
    integer(settings.loopCount, 0, path + '.loopCount');
    requireValue(
      settings.loopCount <= 65536,
      path + '.loopCount',
      'Choose up to 65536 plays or zero for continuous playback.',
    );
  }
  if (Object.hasOwn(settings, 'paused'))
    requireValue(typeof settings.paused === 'boolean', path + '.paused', 'Choose on or off.');
}

export function validateStudioSpriteFilmLoop(
  value: unknown,
  path: string,
  fields: FieldCheck = strictStudioFields,
): asserts value is NonNullable<SpriteInstance['filmLoop']> {
  const settings = fields(value, path, [], ['startFrame', 'loop', 'audio']);
  if (Object.hasOwn(settings, 'startFrame')) {
    integer(settings.startFrame, 0, path + '.startFrame');
    requireValue(
      settings.startFrame < studioFilmLoopLimits.frames,
      path + '.startFrame',
      'Choose a frame within the Film Loop.',
    );
  }
  for (const key of ['loop', 'audio'] as const)
    if (Object.hasOwn(settings, key))
      requireValue(typeof settings[key] === 'boolean', path + '.' + key, 'Choose on or off.');
}

export function validateStudioFilmLoopSource(
  value: unknown,
  path: string,
  fields: FieldCheck = strictStudioFields,
): asserts value is StudioFilmLoopSource {
  const source = fields(value, path, [
    'scene',
    'channels',
    'sprites',
    'spans',
    'tracks',
    'audioClips',
    'stageLayerOrder',
  ]);
  requireValue(
    isStudioStageLayerOrder(source.stageLayerOrder),
    path + '.stageLayerOrder',
    'Choose sprite or score layer order.',
  );
  scene(source.scene, path + '.scene', fields);
  const { frames, spans: maxSpans, samples, audioClips: maxAudio } = studioFilmLoopLimits;
  if (source.scene.frameCount > frames)
    limit(path + '.scene.frameCount', 'A Film Loop supports up to ' + frames + ' frames.');
  for (const key of ['channels', 'sprites', 'spans', 'tracks', 'audioClips'] as const) {
    const rows = source[key];
    requireValue(Array.isArray(rows), path + '.' + key, 'Expected a Film Loop collection.');
    if (key !== 'tracks' && key !== 'audioClips')
      requireValue(rows.length > 0, path + '.' + key, 'Choose at least one visual Score span.');
    const max =
      key === 'audioClips'
        ? maxAudio
        : key === 'tracks'
          ? maxSpans * studioTrackProperties.length
          : maxSpans;
    if (rows.length > max)
      limit(path + '.' + key, 'A Film Loop supports up to ' + max + ' ' + key + '.');
  }
  const channels = readCollection<ScoreChannel>(source.channels, 'channels', channel, fields, path);
  const sprites = readCollection<SpriteInstance>(source.sprites, 'sprites', sprite, fields, path);
  const spans = readCollection<ScoreSpan>(source.spans, 'spans', span, fields, path);
  const tracks = readCollection<StudioTrack>(source.tracks, 'tracks', track, fields, path);
  const clips = readCollection<StudioAudioClip>(
    source.audioClips,
    'audioClips',
    validateStudioAudioClip,
    fields,
    path,
  );
  for (const [index, item] of [...sprites.values()].entries()) {
    requireValue(
      item.nodeId === undefined &&
        item.bodyId === undefined &&
        item.editable === undefined &&
        item.filmLoop === undefined &&
        item.gif === undefined,
      path + '.sprites.' + index,
      'Film Loop sprites cannot contain Chart links, bodies, fields, animated GIFs or nested Film Loops.',
    );
  }
  const usedChannels = new Set<string>();
  const usedSprites = new Set<string>();
  let total = 0;
  for (const [index, item] of [...spans.values()].entries()) {
    const at = path + '.spans.' + index;
    total += item.endFrame - item.firstFrame;
    if (total > samples)
      limit(at, 'A Film Loop supports up to ' + samples + ' active sprite frames.');
    requireValue(
      !item.moveable && item.mediaVolume === undefined && !item.sourceOffsetFrames,
      at,
      'Film Loops cannot contain draggable or video spans.',
    );
    requireValue(
      channels.get(item.channelId)?.sceneId === source.scene.id,
      at + '.channelId',
      'Choose a channel in this Film Loop.',
    );
    requireValue(
      sprites.has(item.spriteId),
      at + '.spriteId',
      'Choose a sprite in this Film Loop.',
    );
    requireValue(
      item.endFrame <= source.scene.frameCount,
      at + '.endFrame',
      'The span must fit within this Film Loop.',
    );
    usedChannels.add(item.channelId);
    usedSprites.add(item.spriteId);
  }
  requireValue(
    channels.size === usedChannels.size,
    path + '.channels',
    'Remove unused channels from this Film Loop.',
  );
  requireValue(
    sprites.size === usedSprites.size,
    path + '.sprites',
    'Remove unused sprites from this Film Loop.',
  );
  validateKeyframeTracks(tracks, spans, new Set(), path);
  for (const [index, clip] of [...clips.values()].entries()) {
    const at = path + '.audioClips.' + index;
    requireValue(
      clip.sceneId === source.scene.id,
      at + '.sceneId',
      'Choose the local Film Loop scene.',
    );
    requireValue(
      clip.endFrame <= source.scene.frameCount,
      at + '.endFrame',
      'The audio clip must fit within this Film Loop.',
    );
  }
}

function vectorPoint(value: unknown, path: string, fields: FieldCheck, vertex = false) {
  const point = fields(value, path, ['x', 'y'], vertex ? ['in', 'out'] : []);
  const { coordinate } = studioVectorLimits;
  for (const axis of ['x', 'y'] as const)
    physicalValue(point[axis], path + '.' + axis, [-coordinate, coordinate]);
  if (vertex)
    for (const key of ['in', 'out'] as const)
      if (Object.hasOwn(point, key)) vectorPoint(point[key], path + '.' + key, fields);
}

function vectorFill(value: unknown, path: string, fields: FieldCheck) {
  requireValue(record(value), path, 'Choose a vector fill.');
  if (value.kind === 'none') {
    fields(value, path, ['kind']);
    return;
  }
  if (value.kind === 'solid') {
    fields(value, path, ['kind', 'color']);
    requireValue(isHexColor(value.color), path + '.color', 'Use a six-digit hexadecimal color.');
    return;
  }
  requireValue(
    value.kind === 'linear' || value.kind === 'radial',
    path + '.kind',
    'Choose none, solid, linear or radial.',
  );
  fields(value, path, ['kind', 'start', 'end', 'angle', 'cycles', 'spread', 'offsetX', 'offsetY']);
  for (const key of ['start', 'end'] as const)
    requireValue(isHexColor(value[key]), path + '.' + key, 'Use a six-digit hexadecimal color.');
  physicalValue(value.angle, path + '.angle', [-360, 360]);
  integer(value.cycles, 1, path + '.cycles');
  requireValue(
    value.cycles <= studioVectorLimits.cycles,
    path + '.cycles',
    'Use 1–16 gradient cycles.',
  );
  physicalValue(value.spread, path + '.spread', [1, 100]);
  for (const key of ['offsetX', 'offsetY'] as const)
    physicalValue(value[key], path + '.' + key, [-100, 100]);
}

function vectorContent(content: Record<string, unknown>, path: string, fields: FieldCheck) {
  fields(
    content,
    path,
    ['kind', 'intrinsicSize', 'paths', 'fill', 'stroke', 'strokeWidthPx'],
    ['regPoint'],
  );
  castIntrinsicSize(content, path, fields);
  if (Object.hasOwn(content, 'regPoint'))
    validateStudioRegistrationPoint(content.regPoint, path + '.regPoint', fields);
  vectorFill(content.fill, path + '.fill', fields);
  requireValue(isHexColor(content.stroke), path + '.stroke', 'Use a six-digit hexadecimal color.');
  physicalValue(content.strokeWidthPx, path + '.strokeWidthPx', [
    0,
    studioCastStyleLimits.maxStrokeWidthPx,
  ]);
  const items = content.paths;
  requireValue(
    Array.isArray(items) && items.length > 0,
    path + '.paths',
    'Provide at least one vector path.',
  );
  if (items.length > studioVectorLimits.paths) limit(path + '.paths', 'Use up to 64 vector paths.');
  let total = 0;
  for (const [index, item] of items.entries()) {
    const at = path + '.paths.' + index;
    const { closed, vertices } = fields(item, at, ['closed', 'vertices']);
    requireValue(typeof closed === 'boolean', at + '.closed', 'Choose an open or closed path.');
    requireValue(
      Array.isArray(vertices) && vertices.length >= (closed ? 3 : 2),
      at + '.vertices',
      closed
        ? 'A closed path needs at least three vertices.'
        : 'An open path needs at least two vertices.',
    );
    if (vertices.length > studioVectorLimits.verticesPerPath)
      limit(at + '.vertices', 'Use up to 1024 vertices per path.');
    total += vertices.length;
    if (total > studioVectorLimits.vertices)
      limit(at + '.vertices', 'Use up to 2048 vertices per vector.');
    for (const [i, vertex] of vertices.entries())
      vectorPoint(vertex, at + '.vertices.' + i, fields, true);
  }
}

function mediaCuePoints(value: unknown, path: string, fields: FieldCheck) {
  requireValue(Array.isArray(value), path, 'Expected a list of media cue points.');
  if (value.length > STUDIO_CUE_POINT_LIMIT)
    limit(path, 'A Cast member can have up to 256 cue points.');
  let previous = -1;
  for (const [index, item] of value.entries()) {
    const at = path + '.' + index;
    const { name, timeMs } = fields(item, at, ['name', 'timeMs']);
    requireValue(
      isStudioCuePointName(name),
      at + '.name',
      'Leave the cue unnamed or use up to 80 characters without surrounding spaces or control characters.',
    );
    integer(timeMs, 0, at + '.timeMs');
    requireValue(
      timeMs <= studioMediaLimits.cueTimeMs,
      at + '.timeMs',
      'Choose a cue time up to 604800000 ms.',
    );
    requireValue(timeMs > previous, at + '.timeMs', 'Use distinct cue times in increasing order.');
    previous = timeMs;
  }
}

function validateTextCues(value: unknown, path: string, fields: FieldCheck) {
  requireValue(Array.isArray(value) && value.length, path, 'Include at least one text cue.');
  if (value.length > studioMediaTrackLimits.cues)
    limit(path, 'A text track can have up to 1000 cues.');
  let end = 0;
  for (const [index, raw] of value.entries()) {
    const at = path + '.' + index;
    const { startMs, endMs, text } = fields(raw, at, ['startMs', 'endMs', 'text']);
    integer(startMs, 0, at + '.startMs');
    integer(endMs, 1, at + '.endMs');
    requireValue(startMs >= end, at + '.startMs', 'Order text cues by time without overlaps.');
    requireValue(endMs > startMs, at + '.endMs', 'End a text cue after its start.');
    requireValue(
      isStudioTextCueText(text),
      at + '.text',
      'Use 1–512 characters of plain text. Use LF for line breaks.',
    );
    end = endMs;
  }
}

function mediaTracks(content: Record<string, unknown>, path: string, fields: FieldCheck) {
  const tracks = Object.hasOwn(content, 'tracks') ? content.tracks : [];
  requireValue(Array.isArray(tracks), path + '.tracks', 'Expected a list of video tracks.');
  if (tracks.length > studioMediaTrackLimits.tracks)
    limit(path + '.tracks', 'A video can have up to 16 additional tracks.');
  const names = new Set<string>();
  for (const [index, track] of tracks.entries()) {
    const at = path + '.tracks.' + index;
    requireValue(
      record(track) && (track.kind === 'audio' || track.kind === 'text'),
      at + '.kind',
      'Choose an audio or text track.',
    );
    const audio = track.kind === 'audio';
    const { name, assetId, cues } = fields(track, at, ['kind', 'name', audio ? 'assetId' : 'cues']);
    requireValue(
      isStudioCuePointName(name) && name.length > 0 && !names.has(name),
      at + '.name',
      'Give each track a distinct name of 1–80 characters without surrounding spaces or control characters.',
    );
    names.add(name);
    if (audio) identity(assetId, at + '.assetId');
    else validateTextCues(cues, at + '.cues', fields);
  }
  for (const kind of ['audio', 'text'] as const) {
    const key = kind + 'Track';
    if (!Object.hasOwn(content, key)) continue;
    const selected = content[key];
    integer(selected, 0, path + '.' + key);
    if (selected === 0 || (selected === 2 && kind === 'audio')) continue;
    requireValue(
      selected >= 3 && tracks[selected - 3]?.kind === kind,
      path + '.' + key,
      `Choose an available ${kind} track or turn it off.`,
    );
  }
}

function panoramaContent(content: Record<string, unknown>, path: string, fields: FieldCheck) {
  const { nodes, startNodeId } = fields(content, path, [
    'kind',
    'widthPx',
    'heightPx',
    'startNodeId',
    'nodes',
  ]);
  for (const key of ['widthPx', 'heightPx'] as const) {
    const size = content[key];
    integer(size, 64, path + '.' + key);
    requireValue(
      size <= 2048,
      path + '.' + key,
      'Choose a panorama viewport of at most 2048 pixels per side.',
    );
  }
  requireValue(
    Array.isArray(nodes) && nodes.length > 0,
    path + '.nodes',
    'Include at least one panorama node.',
  );
  if (nodes.length > 32) limit(path + '.nodes', 'Use up to 32 panorama nodes.');
  const directions = ['id', 'name', 'pan', 'tilt'];
  function checkDirection(item: Record<string, unknown>, at: string, ids: Set<number>) {
    const { id } = item;
    integer(id, 1, at + '.id');
    requireValue(
      id <= 2147483647 && !ids.has(id),
      at + '.id',
      'Use distinct IDs from 1 to 2147483647.',
    );
    ids.add(id);
    name(item.name, at + '.name');
    physicalValue(item.pan, at + '.pan', [-180, 180]);
    physicalValue(item.tilt, at + '.tilt', [-90, 90]);
  }
  const nodeIds = new Set<number>();
  const views = Array.from(nodes, (node, i) => {
    const at = path + '.nodes.' + i;
    const item = fields(node, at, [...directions, 'assetId', 'fieldOfView', 'hotspots']);
    checkDirection(item, at, nodeIds);
    identity(item.assetId, at + '.assetId');
    physicalValue(item.fieldOfView, at + '.fieldOfView', [20, 110]);
    const { hotspots } = item;
    requireValue(
      Array.isArray(hotspots),
      at + '.hotspots',
      'Expected a list of panorama hotspots.',
    );
    if (hotspots.length > 64) limit(at + '.hotspots', 'Use up to 64 hotspots per panorama node.');
    return { at, hotspots };
  });
  function checkDestination(id: unknown, at: string) {
    integer(id, 1, at);
    requireValue(nodeIds.has(id), at, 'Choose a node in this panorama.');
  }
  checkDestination(startNodeId, path + '.startNodeId');
  for (const { at, hotspots } of views) {
    const hotspotIds = new Set<number>();
    for (const [j, hotspot] of hotspots.entries()) {
      const key = at + '.hotspots.' + j;
      const item = fields(
        hotspot,
        key,
        [...directions, 'width', 'height', 'targetNodeId'],
        ['disabled'],
      );
      checkDirection(item, key, hotspotIds);
      physicalValue(item.width, key + '.width', [0.1, 180]);
      physicalValue(item.height, key + '.height', [0.1, 180]);
      checkDestination(item.targetNodeId, key + '.targetNodeId');
      if (Object.hasOwn(item, 'disabled'))
        requireValue(typeof item.disabled === 'boolean', key + '.disabled', 'Choose on or off.');
    }
  }
}

function validatePaletteIndices(slots: unknown, key: string) {
  requireValue(
    Array.isArray(slots) && slots.length >= 1 && slots.length <= studioPaletteLimit,
    key,
    'Choose one movie slot per indexed PNG color.',
  );
  for (const [index, slot] of slots.entries()) {
    integer(slot, 0, key + '.' + index);
    requireValue(slot < studioPaletteLimit, key + '.' + index, 'Choose an index below 256.');
  }
}

export function validateStudioCastContent(
  content: unknown,
  path: string,
  fields: FieldCheck = strictStudioFields,
): asserts content is CastContent {
  requireValue(record(content), path, 'Choose a Cast content type.');
  requireValue(
    content.kind === 'asset' || content.kind === 'vector' || !Object.hasOwn(content, 'regPoint'),
    `${path}.regPoint`,
    'Only Cast images and vectors can define a registration point.',
  );
  if (Object.hasOwn(content, 'directToStage')) {
    requireValue(
      content.kind === 'media' || content.kind === 'animatedGif',
      `${path}.directToStage`,
      'Only videos and animated GIFs support Direct to Stage.',
    );
    requireValue(
      typeof content.directToStage === 'boolean',
      `${path}.directToStage`,
      'Choose true or false for Direct to Stage.',
    );
  }
  switch (content.kind) {
    case 'palette': {
      fields(content, path, ['kind', 'colors']);
      const { colors } = content;
      requireValue(
        Array.isArray(colors) && colors.length >= 2 && colors.length <= studioPaletteLimit,
        `${path}.colors`,
        'Choose from 2 to 256 ordered colors.',
      );
      const seen = new Set<string>();
      for (const [index, color] of colors.entries()) {
        requireValue(
          isHexColor(color) && !seen.has(color.toLowerCase()),
          `${path}.colors.${index}`,
          'Use distinct six-digit hexadecimal palette colors.',
        );
        seen.add(color.toLowerCase());
      }
      return;
    }
    case 'panorama':
      panoramaContent(content, path, fields);
      return;
    case 'animatedGif': {
      fields(content, path, ['kind', 'frames'], ['loopCount', 'directToStage']);
      if (Object.hasOwn(content, 'loopCount')) {
        integer(content.loopCount, 0, path + '.loopCount');
        requireValue(
          content.loopCount <= 65535,
          path + '.loopCount',
          'A GIF supports up to 65535 repeats.',
        );
      }
      const { frames } = content;
      requireValue(
        Array.isArray(frames) && frames.length > 0,
        path + '.frames',
        'Include at least one GIF frame.',
      );
      if (frames.length > studioCastFrameLimit)
        limit(path + '.frames', 'A GIF supports up to ' + studioCastFrameLimit + ' frames.');
      for (const [index, frame] of frames.entries()) {
        const at = path + '.frames.' + index;
        const item = fields(frame, at, ['assetId', 'delayMs'], ['paletteIndices']);
        if (Object.hasOwn(item, 'paletteIndices'))
          validatePaletteIndices(item.paletteIndices, at + '.paletteIndices');
        identity(item.assetId, at + '.assetId');
        integer(item.delayMs, 0, at + '.delayMs');
        requireValue(
          item.delayMs <= 655350 && item.delayMs % 10 === 0,
          at + '.delayMs',
          'Use a GIF delay between 0 and 655350 ms in steps of 10 ms.',
        );
      }
      return;
    }
    case 'vector':
      vectorContent(content, path, fields);
      return;
    case 'filmLoop':
      fields(content, path, ['kind', 'source', 'bounds', 'loop', 'audio', 'framing']);
      validateStudioFilmLoopSource(content.source, path + '.source', fields);
      validateStudioFilmLoopBounds(content.bounds, path + '.bounds', fields);
      for (const key of ['loop', 'audio'] as const)
        requireValue(typeof content[key] === 'boolean', path + '.' + key, 'Choose on or off.');
      requireValue(
        content.framing === 'scale' || content.framing === 'crop' || content.framing === 'center',
        path + '.framing',
        'Choose scale, crop or center.',
      );
      return;
    case 'asset':
      fields(content, path, ['kind', 'assetId'], ['regPoint', 'paletteIndices']);
      if (Object.hasOwn(content, 'paletteIndices'))
        validatePaletteIndices(content.paletteIndices, path + '.paletteIndices');
      identity(content.assetId, `${path}.assetId`);
      if (Object.hasOwn(content, 'regPoint'))
        validateStudioRegistrationPoint(content.regPoint, `${path}.regPoint`, fields);
      return;
    case 'media':
      fields(
        content,
        path,
        ['kind', 'assetId'],
        ['cuePoints', 'tracks', 'audioTrack', 'textTrack', 'directToStage'],
      );
      identity(content.assetId, `${path}.assetId`);
      if (Object.hasOwn(content, 'cuePoints'))
        mediaCuePoints(content.cuePoints, path + '.cuePoints', fields);
      mediaTracks(content, path, fields);
      return;
    case 'shape':
      fields(content, path, ['kind', 'shape'], ['intrinsicSize', 'style']);
      requireValue(
        content.shape === 'rectangle' || content.shape === 'ellipse',
        `${path}.shape`,
        'Choose a rectangle or ellipse.',
      );
      castIntrinsicSize(content, path, fields);
      if (Object.hasOwn(content, 'style')) shapeStyle(content.style, `${path}.style`, fields);
      return;
    case 'text':
      fields(
        content,
        path,
        ['kind', 'text'],
        ['intrinsicSize', 'style', 'runs', 'editable', 'autoTab'],
      );
      if (Object.hasOwn(content, 'editable'))
        requireValue(
          typeof content.editable === 'boolean',
          `${path}.editable`,
          'Choose whether this is an editable text field.',
        );
      if (Object.hasOwn(content, 'autoTab'))
        requireValue(
          content.editable === true && typeof content.autoTab === 'boolean',
          `${path}.autoTab`,
          'Set automatic Tab navigation only on editable text.',
        );
      if (content.editable !== undefined) validateFieldText(content.text, `${path}.text`);
      requireValue(typeof content.text === 'string', `${path}.text`, 'Expected text.');
      if (Object.hasOwn(content, 'runs'))
        requireValue(
          isStudioTextRuns(content.text, content.runs),
          `${path}.runs`,
          `Use 1–${studioTextRunLimit} ordered, non-overlapping text ranges with a style or internal link, valid character boundaries and LF line breaks.`,
        );
      castIntrinsicSize(content, path, fields);
      if (Object.hasOwn(content, 'style')) textStyle(content.style, `${path}.style`, fields);
      return;
    case 'button':
      fields(content, path, ['kind', 'text'], ['intrinsicSize', 'action']);
      requireValue(
        typeof content.text === 'string' && content.text.trim().length > 0,
        `${path}.text`,
        'Enter a button label.',
      );
      castIntrinsicSize(content, path, fields);
      if (Object.hasOwn(content, 'action')) markerAction(content.action, `${path}.action`, fields);
      return;
    case 'chartNode':
      fields(content, path, ['kind']);
      return;
    default:
      requireValue(false, `${path}.kind`, 'Unknown Cast content type.');
  }
}

function castMember(value: unknown, path: string, fields: FieldCheck): asserts value is CastMember {
  const item = fields(value, path, ['id', 'name', 'content']);
  identity(item.id, `${path}.id`);
  name(item.name, `${path}.name`);
  validateStudioCastContent(item.content, `${path}.content`, fields);
}

export function validateStudioInk(
  value: unknown,
  path: string,
  fields: FieldCheck = strictStudioFields,
): asserts value is StudioSpriteInk {
  requireValue(record(value), path, 'Choose a sprite Ink effect.');
  if (isStudioBackdropInkKind(value.kind)) {
    fields(value, path, ['kind']);
    return;
  }
  switch (value.kind) {
    case 'mask':
      fields(value, path, ['kind', 'castId'], ['colorMode']);
      identity(value.castId, path + '.castId');
      if ('colorMode' in value)
        requireValue(value.colorMode === 'rgb', path + '.colorMode', 'Use rgb for a color mask.');
      break;
    case 'lighten':
    case 'darken':
      fields(value, path, ['kind', 'foreground', 'background']);
      for (const key of ['foreground', 'background'] as const)
        requireValue(
          isHexColor(value[key]),
          path + '.' + key,
          'Use a six-digit hexadecimal color.',
        );
      break;
    case 'backgroundTransparent':
      fields(value, path, ['kind', 'color']);
      requireValue(isHexColor(value.color), path + '.color', 'Use a six-digit hexadecimal color.');
      break;
    case 'notCopy':
    case 'blend':
      fields(value, path, ['kind']);
      break;
    default:
      requireValue(false, path + '.kind', 'Choose a supported sprite Ink effect.');
  }
}

function sprite(value: unknown, path: string, fields: FieldCheck): asserts value is SpriteInstance {
  const item = fields(
    value,
    path,
    ['id', 'castId', 'name', 'transform', 'opacity'],
    [
      'nodeId',
      'bodyId',
      'locked',
      'editable',
      'matte',
      'ink',
      'trails',
      'directToStage',
      'pivot',
      'color',
      'filmLoop',
      'gif',
    ],
  );
  identity(item.id, `${path}.id`);
  identity(item.castId, `${path}.castId`);
  name(item.name, `${path}.name`);
  if (item.nodeId !== undefined)
    requireValue(
      typeof item.nodeId === 'string' && item.nodeId.length > 0,
      `${path}.nodeId`,
      'Expected a Chart node ID.',
    );
  if (item.bodyId !== undefined) identity(item.bodyId, `${path}.bodyId`);
  if (Object.hasOwn(item, 'locked'))
    requireValue(
      typeof item.locked === 'boolean',
      `${path}.locked`,
      'Sprite lock must be a boolean.',
    );
  if (Object.hasOwn(item, 'editable'))
    requireValue(
      typeof item.editable === 'boolean',
      `${path}.editable`,
      'Sprite playback editing must be a boolean.',
    );
  if (Object.hasOwn(item, 'trails'))
    requireValue(typeof item.trails === 'boolean', `${path}.trails`, 'Trails must be a boolean.');
  if (Object.hasOwn(item, 'directToStage'))
    requireValue(
      typeof item.directToStage === 'boolean',
      path + '.directToStage',
      'Choose true or false for Direct to Stage.',
    );
  if (Object.hasOwn(item, 'matte'))
    requireValue(typeof item.matte === 'boolean', `${path}.matte`, 'Matte must be a boolean.');
  if (Object.hasOwn(item, 'ink')) {
    validateStudioInk(item.ink, path + '.ink', fields);
    requireValue(!item.matte, path + '.ink', 'Choose either Matte or another Ink effect.');
  }
  if (Object.hasOwn(item, 'pivot'))
    validateStudioRegistrationPoint(item.pivot, `${path}.pivot`, fields);
  if (Object.hasOwn(item, 'filmLoop'))
    validateStudioSpriteFilmLoop(item.filmLoop, path + '.filmLoop', fields);
  if (Object.hasOwn(item, 'gif')) validateStudioGifPlayback(item.gif, path + '.gif', fields);
  if (Object.hasOwn(item, 'color'))
    requireValue(isHexColor(item.color), `${path}.color`, 'Use a six-digit hexadecimal color.');
  finite(item.opacity, `${path}.opacity`);
  requireValue(
    item.opacity >= 0 && item.opacity <= 1,
    `${path}.opacity`,
    'Opacity must be between 0 and 1.',
  );

  const transformPath = `${path}.transform`;
  const keys = ['xPx', 'yPx', 'widthPx', 'heightPx', 'rotationRad'] as const;
  const transform = fields(item.transform, transformPath, keys, [
    'flipH',
    'flipV',
    'skewDeg',
    'quad',
  ]);
  for (const key of ['flipH', 'flipV'] as const) {
    if (Object.hasOwn(transform, key))
      requireValue(
        typeof transform[key] === 'boolean',
        transformPath + '.' + key,
        'Choose on or off.',
      );
  }
  if (Object.hasOwn(transform, 'quad'))
    validateStudioQuad(transform.quad, transformPath + '.quad', fields);
  if (Object.hasOwn(transform, 'skewDeg'))
    validateStudioSkew(transform.skewDeg, transformPath + '.skewDeg');
  for (const key of keys) finite(transform[key], `${transformPath}.${key}`);
  for (const key of ['widthPx', 'heightPx'] as const)
    requireValue(
      (transform[key] as number) > 0,
      `${transformPath}.${key}`,
      'Sprite dimensions must be positive.',
    );
}

/** A consistent winding keeps the horizon outside the sprite. A minimum
 * area at every corner avoids division by zero for almost collinear edges. */
export function validStudioQuad(points: StudioVectorPoint[]) {
  return (
    points.length === 4 &&
    points.every(({ x, y }, i) => {
      const b = points[(i + 1) % 4];
      const c = points[(i + 2) % 4];
      return (
        x >= -16 &&
        x <= 17 &&
        y >= -16 &&
        y <= 17 &&
        (b.x - x) * (c.y - y) - (b.y - y) * (c.x - x) >= 0.0001
      );
    })
  );
}

export function validateStudioQuad(
  value: unknown,
  path: string,
  fields: FieldCheck = strictStudioFields,
): asserts value is SpriteQuad {
  requireValue(Array.isArray(value) && value.length === 4, path, 'Use four sprite corners.');
  for (let i = 0; i < 4; i++) {
    const p = fields(value[i], path + '.' + i, ['x', 'y']);
    for (const axis of ['x', 'y'] as const) {
      const n = p[axis];
      const field = path + '.' + i + '.' + axis;
      finite(n, field);
      requireValue(n >= -16 && n <= 17, field, 'Use a corner coordinate from −16 to 17.');
    }
  }
  requireValue(validStudioQuad(value), path, 'Keep the four corners clockwise, convex and apart.');
}

// Director Score stores a signed 32-bit count of hundredths of a degree.
export const studioSkewRange = { min: -21_474_836.48, max: 21_474_836.47 };
export function validateStudioSkew(value: unknown, path: string): asserts value is number {
  finite(value, path);
  requireValue(
    value >= studioSkewRange.min && value <= studioSkewRange.max,
    path,
    'Use a skew between −21474836.48° and 21474836.47°.',
  );
}

function physicalValue(value: unknown, path: string, [min, max]: readonly [number, number]) {
  finite(value, path);
  requireValue(value >= min && value <= max, path, `Expected a number from ${min} to ${max}.`);
}

function validatePhysicsSettings(value: unknown, path: string, fields: FieldCheck) {
  const settings = fields(
    value,
    path,
    ['id', 'pixelsPerMetre', 'gravityMps2'],
    ['engine', 'stepTicks', 'impactThresholdNs'],
  );
  identity(settings.id, `${path}.id`);
  physicalValue(
    settings.pixelsPerMetre,
    `${path}.pixelsPerMetre`,
    studioPhysicsLimits.pixelsPerMetre,
  );
  physicalValue(settings.gravityMps2, `${path}.gravityMps2`, studioPhysicsLimits.gravityMps2);
  if (Object.hasOwn(settings, 'engine'))
    requireValue(
      settings.engine === studioPhysicsAdapterVersion,
      `${path}.engine`,
      'Choose the supported Studio physics engine.',
    );
  if (Object.hasOwn(settings, 'stepTicks'))
    requireValue(
      settings.stepTicks === studioPhysicsStepTicks,
      `${path}.stepTicks`,
      `Studio physics uses ${studioPhysicsStepTicks} ticks per step.`,
    );
  if (Object.hasOwn(settings, 'impactThresholdNs'))
    physicalValue(
      settings.impactThresholdNs,
      `${path}.impactThresholdNs`,
      studioPhysicsLimits.impactThresholdNs,
    );
}

export function validateStudioPhysicsScenario(
  value: unknown,
  path = `${projectPath}.physicsScenarios`,
  fields = strictStudioFields,
): asserts value is StudioPhysicsScenario {
  const item = fields(value, path, ['id', 'name', 'initialBodyIds']);
  identity(item.id, `${path}.id`);
  requireValue(
    typeof item.name === 'string' &&
      !!item.name.trim() &&
      item.name.length <= studioPhysicsScenarioNameLimit,
    `${path}.name`,
    `Enter a physics scenario name of at most ${studioPhysicsScenarioNameLimit} characters.`,
  );
  const ids = item.initialBodyIds;
  requireValue(Array.isArray(ids), `${path}.initialBodyIds`, 'Choose the starting bodies.');
  if (ids.length > studioPhysicsBodyLimit)
    limit(`${path}.initialBodyIds`, `Choose up to ${studioPhysicsBodyLimit} starting bodies.`);
  const chosen = new Set<string>();
  for (const [index, id] of ids.entries()) {
    const bodyPath = `${path}.initialBodyIds.${index}`;
    identity(id, bodyPath);
    requireValue(!chosen.has(id), bodyPath, 'Choose each starting body only once.');
    chosen.add(id);
  }
}

function physicsBody(
  value: unknown,
  path: string,
  fields: FieldCheck,
): asserts value is StudioPhysicsBody {
  requireValue(record(value), path, 'Expected a physics body.');
  const { type } = value;
  requireValue(
    type === 'dynamic' || type === 'static' || type === 'kinematic',
    `${path}.type`,
    'Choose a dynamic, static or kinematic body.',
  );
  const base = ['id', 'type', 'pose', 'collider', 'restitution', 'friction'];
  const item = fields(
    value,
    path,
    [
      ...base,
      ...(type === 'static' ? [] : ['velocity']),
      ...(type === 'dynamic' ? ['massKg', 'linearDamping', 'angularDamping'] : []),
    ],
    ['collision'],
  );
  identity(item.id, `${path}.id`);
  const limits = studioPhysicsLimits;
  const pose = fields(item.pose, `${path}.pose`, ['xM', 'yM', 'rotationRad']);
  physicalValue(pose.xM, `${path}.pose.xM`, limits.positionM);
  physicalValue(pose.yM, `${path}.pose.yM`, limits.positionM);
  physicalValue(pose.rotationRad, `${path}.pose.rotationRad`, limits.rotationRad);
  physicalValue(item.restitution, `${path}.restitution`, limits.restitution);
  physicalValue(item.friction, `${path}.friction`, limits.friction);

  const colliderPath = `${path}.collider`;
  requireValue(record(item.collider), colliderPath, 'Choose a circle or rectangle.');
  const { kind } = item.collider;
  requireValue(
    kind === 'circle' || kind === 'rectangle',
    `${colliderPath}.kind`,
    'Choose a circle or rectangle.',
  );
  const collider = fields(item.collider, colliderPath, [
    'id',
    'kind',
    ...(kind === 'circle' ? ['radiusM'] : ['widthM', 'heightM']),
  ]);
  identity(collider.id, `${colliderPath}.id`);
  if (kind === 'circle')
    physicalValue(collider.radiusM, `${colliderPath}.radiusM`, limits.colliderM);
  else {
    physicalValue(collider.widthM, `${colliderPath}.widthM`, limits.colliderM);
    physicalValue(collider.heightM, `${colliderPath}.heightM`, limits.colliderM);
  }
  if (Object.hasOwn(item, 'collision')) {
    const filterPath = `${path}.collision`;
    const filter = fields(item.collision, filterPath, ['categoryBits', 'maskBits'], ['sensor']);
    const [min, max] = limits.collisionBits;
    for (const key of ['categoryBits', 'maskBits'] as const) {
      integer(filter[key], min, `${filterPath}.${key}`);
      requireValue(filter[key] <= max, `${filterPath}.${key}`, `Expected a mask up to ${max}.`);
    }
    if (Object.hasOwn(filter, 'sensor'))
      requireValue(typeof filter.sensor === 'boolean', `${filterPath}.sensor`, 'Choose on or off.');
  }
  if (type === 'dynamic') {
    physicalValue(item.massKg, `${path}.massKg`, limits.massKg);
    physicalValue(item.linearDamping, `${path}.linearDamping`, limits.damping);
    physicalValue(item.angularDamping, `${path}.angularDamping`, limits.damping);
  }
  if (type === 'static') return;
  const velocity = fields(item.velocity, `${path}.velocity`, ['xMps', 'yMps', 'angularRadps']);
  physicalValue(velocity.xMps, `${path}.velocity.xMps`, limits.linearVelocityMps);
  physicalValue(velocity.yMps, `${path}.velocity.yMps`, limits.linearVelocityMps);
  physicalValue(
    velocity.angularRadps,
    `${path}.velocity.angularRadps`,
    limits.angularVelocityRadps,
  );
}

function scene(value: unknown, path: string, fields: FieldCheck): asserts value is Scene {
  const item = fields(value, path, ['id', 'name', 'frameCount']);
  identity(item.id, `${path}.id`);
  name(item.name, `${path}.name`);
  integer(item.frameCount, 1, `${path}.frameCount`);
}

function channel(value: unknown, path: string, fields: FieldCheck): asserts value is ScoreChannel {
  const item = fields(value, path, ['id', 'sceneId', 'name']);
  identity(item.id, `${path}.id`);
  identity(item.sceneId, `${path}.sceneId`);
  name(item.name, `${path}.name`);
}

function span(value: unknown, path: string, fields: FieldCheck): asserts value is ScoreSpan {
  const item = fields(
    value,
    path,
    ['id', 'channelId', 'spriteId', 'firstFrame', 'endFrame'],
    ['mediaVolume', 'moveable', 'castFrames', 'sourceOffsetFrames'],
  );
  identity(item.id, `${path}.id`);
  identity(item.channelId, `${path}.channelId`);
  identity(item.spriteId, `${path}.spriteId`);
  integer(item.firstFrame, 0, `${path}.firstFrame`);
  integer(item.endFrame, 1, `${path}.endFrame`);
  requireValue(
    item.firstFrame < item.endFrame,
    `${path}.endFrame`,
    'A span must end after it starts.',
  );
  if (Object.hasOwn(item, 'castFrames')) {
    const changes = item.castFrames;
    const keyPath = path + '.castFrames';
    requireValue(Array.isArray(changes), keyPath, 'Use an ordered list of Cast changes.');
    if (changes.length > studioCastFrameLimit)
      limit(keyPath, `Use at most ${studioCastFrameLimit} Cast changes per span.`);
    let previous = -1;
    for (const [index, entry] of changes.entries()) {
      const at = keyPath + '.' + index;
      const change = fields(entry, at, ['frame', 'castId'], ['widthScale', 'heightScale']);
      integer(change.frame, 0, at + '.frame');
      requireValue(
        change.frame > previous && change.frame < item.endFrame - item.firstFrame,
        at + '.frame',
        'Use increasing frame offsets within this span. Move or remove later Cast changes before shortening it.',
      );
      identity(change.castId, at + '.castId');
      for (const key of ['widthScale', 'heightScale'] as const) {
        if (!Object.hasOwn(change, key)) continue;
        const ratio = change[key];
        finite(ratio, at + '.' + key);
        requireValue(ratio > 0, at + '.' + key, 'Cast frame size ratios must be positive.');
      }
      previous = change.frame;
    }
  }
  if (Object.hasOwn(item, 'sourceOffsetFrames')) {
    integer(item.sourceOffsetFrames, 0, path + '.sourceOffsetFrames');
    requireValue(
      Number.isSafeInteger(item.sourceOffsetFrames + (item.endFrame - item.firstFrame)),
      path + '.sourceOffsetFrames',
      'The media offset and duration must fit within the supported frame range.',
    );
  }
  if (Object.hasOwn(item, 'mediaVolume'))
    validateStudioMediaVolume(item.mediaVolume, `${path}.mediaVolume`);
  if (Object.hasOwn(item, 'moveable'))
    requireValue(typeof item.moveable === 'boolean', `${path}.moveable`, 'Choose on or off.');
}

export function validateStudioMediaVolume(value: unknown, path: string): asserts value is number {
  finite(value, path);
  requireValue(value >= 0 && value <= 1, path, 'Choose a volume from 0 to 1.');
}

export function validateStudioAudioClip(
  value: unknown,
  path: string,
  fields: FieldCheck = strictStudioFields,
): asserts value is StudioAudioClip {
  const item = fields(
    value,
    path,
    ['id', 'sceneId', 'castId', 'name', 'firstFrame', 'endFrame', 'volume'],
    ['offsetFrames'],
  );
  identity(item.id, `${path}.id`);
  identity(item.sceneId, `${path}.sceneId`);
  identity(item.castId, `${path}.castId`);
  name(item.name, `${path}.name`);
  integer(item.firstFrame, 0, `${path}.firstFrame`);
  integer(item.endFrame, 1, `${path}.endFrame`);
  requireValue(
    item.firstFrame < item.endFrame,
    `${path}.endFrame`,
    'An audio clip must end after it starts.',
  );
  validateStudioMediaVolume(item.volume, `${path}.volume`);
  if (Object.hasOwn(item, 'offsetFrames')) {
    integer(item.offsetFrames, 0, path + '.offsetFrames');
    requireValue(
      Number.isSafeInteger(item.offsetFrames + (item.endFrame - item.firstFrame)),
      path + '.offsetFrames',
      'Choose a smaller audio offset.',
    );
  }
}

function validateKeyframeValue(
  value: unknown,
  property: StudioTrackProperty,
  path: string,
  fields: FieldCheck,
) {
  switch (property) {
    case 'position': {
      const position = fields(value, path, ['xPx', 'yPx']);
      finite(position.xPx, `${path}.xPx`);
      finite(position.yPx, `${path}.yPx`);
      return;
    }
    case 'scale':
      finite(value, path);
      requireValue(value > 0, path, 'Scale must be positive.');
      return;
    case 'rotation':
      finite(value, path);
      return;
    case 'color':
      requireValue(isHexColor(value), path, 'Use a six-digit hexadecimal color.');
      return;
    case 'opacity':
      finite(value, path);
      requireValue(value >= 0 && value <= 1, path, 'Opacity must be between 0 and 1.');
  }
}

export function validateStudioPropertyBinding(
  value: unknown,
  path: string,
  fields: FieldCheck = strictStudioFields,
): asserts value is StudioPropertyBinding {
  const binding = fields(value, path, ['id', 'spriteId', 'source', 'min', 'max', 'target']);
  identity(binding.id, `${path}.id`);
  identity(binding.spriteId, `${path}.spriteId`);
  finite(binding.min, `${path}.min`);
  finite(binding.max, `${path}.max`);
  requireValue(binding.min < binding.max, `${path}.max`, 'Source maximum must exceed its minimum.');
  const sourcePath = `${path}.source`;
  const source = binding.source;
  requireValue(record(source), sourcePath, 'Choose a Work metric or physics body value.');
  if (source.kind === 'work') {
    fields(source, sourcePath, ['kind', 'nodeId', 'metric']);
    requireValue(
      typeof source.nodeId === 'string' &&
        source.nodeId.trim().length > 0 &&
        source.nodeId.length <= 300,
      `${sourcePath}.nodeId`,
      'Choose a saved Work node ID.',
    );
    requireValue(
      studioWorkBindingMetrics.some((metric) => metric === source.metric),
      `${sourcePath}.metric`,
      'Choose a published Work metric.',
    );
  } else {
    requireValue(source.kind === 'body', `${sourcePath}.kind`, 'Choose Work or a physics body.');
    fields(source, sourcePath, ['kind', 'bodyId', 'metric']);
    identity(source.bodyId, `${sourcePath}.bodyId`);
    requireValue(
      studioBodyBindingMetrics.some((metric) => metric === source.metric),
      `${sourcePath}.metric`,
      'Choose a published physics value.',
    );
  }
  const targetPath = `${path}.target`;
  const { kind, from, to } = fields(binding.target, targetPath, ['kind', 'from', 'to']);
  requireValue(isStudioTrackProperty(kind), `${targetPath}.kind`, 'Choose a sprite property.');
  validateKeyframeValue(from, kind, `${targetPath}.from`, fields);
  validateKeyframeValue(to, kind, `${targetPath}.to`, fields);
}

function validatePropertyBindingDestinations(
  bindings: ReadonlyMap<UUID, StudioPropertyBinding>,
  sprites: ReadonlyMap<UUID, SpriteInstance>,
  spans: ReadonlyMap<UUID, ScoreSpan>,
  tracks: ReadonlyMap<UUID, StudioTrack> | undefined,
) {
  const animated = new Set(
    [...(tracks?.values() ?? [])].map(
      ({ spanId, property }) => `${spans.get(spanId)?.spriteId}:${property}`,
    ),
  );
  const bound = new Set<string>();
  for (const [index, binding] of [...bindings.values()].entries()) {
    const { spriteId, target } = binding;
    const path = `${projectPath}.propertyBindings.${index}`;
    const sprite = sprites.get(spriteId);
    requireValue(sprite, `${path}.spriteId`, 'Choose a sprite in this project.');
    const key = `${spriteId}:${target.kind}`;
    const error = bound.has(key)
      ? 'This sprite already has a binding for this property.'
      : animated.has(key)
        ? 'A Score animation track already controls this property on the sprite.'
        : sprite.bodyId !== undefined && studioBodyOwnsTrack(target.kind)
          ? 'Physics controls position, rotation and scale for a sprite with a body.'
          : undefined;
    if (error)
      throw new StudioDocumentError(
        422,
        'STUDIO_PROPERTY_BINDING_CONFLICT',
        `${path}.target`,
        error,
      );
    bound.add(key);
  }
}

export function validateStudioCurvature(value: unknown, path: string): asserts value is number {
  finite(value, path);
  requireValue(value >= 0 && value <= 2, path, 'Choose a curvature from 0 to 2.');
}

export function validateStudioPositionTween(
  value: unknown,
  path: string,
  fields: FieldCheck = strictStudioFields,
): asserts value is StudioPositionTween {
  const tween = fields(value, path, ['curvature'], ['continuous', 'smoothChanges']);
  validateStudioCurvature(tween.curvature, `${path}.curvature`);
  for (const key of ['continuous', 'smoothChanges'] as const) {
    if (Object.hasOwn(tween, key))
      requireValue(typeof tween[key] === 'boolean', `${path}.${key}`, 'Choose true or false.');
  }
}

function track(value: unknown, path: string, fields: FieldCheck): asserts value is StudioTrack {
  const item = fields(
    value,
    path,
    ['id', 'spanId', 'property', 'keyframes'],
    ['reversedSampling', 'positionTween'],
  );
  identity(item.id, `${path}.id`);
  identity(item.spanId, `${path}.spanId`);
  const property = item.property;
  requireValue(
    isStudioTrackProperty(property),
    `${path}.property`,
    'Choose a position, scale, rotation, color or opacity track.',
  );
  requireValue(
    Array.isArray(item.keyframes),
    `${path}.keyframes`,
    'Expected a keyframe collection.',
  );
  if (Object.hasOwn(item, 'reversedSampling'))
    requireValue(
      item.reversedSampling === true,
      `${path}.reversedSampling`,
      'Use true for reversed sampling.',
    );
  if (Object.hasOwn(item, 'positionTween')) {
    requireValue(
      property === 'position',
      `${path}.positionTween`,
      'Choose a position track for tweening.',
    );
    validateStudioPositionTween(item.positionTween, `${path}.positionTween`, fields);
  }
  for (const [index, entry] of item.keyframes.entries()) {
    const keyframePath = `${path}.keyframes.${index}`;
    const keyframe = fields(entry, keyframePath, ['id', 'frame', 'value'], ['easing', 'curvature']);
    identity(keyframe.id, `${keyframePath}.id`);
    integer(keyframe.frame, 0, `${keyframePath}.frame`);
    validateKeyframeValue(keyframe.value, property, `${keyframePath}.value`, fields);
    if (Object.hasOwn(keyframe, 'curvature')) {
      requireValue(
        property === 'position',
        `${keyframePath}.curvature`,
        'Choose a position keyframe for curvature.',
      );
      validateStudioCurvature(keyframe.curvature, `${keyframePath}.curvature`);
    }
    if (Object.hasOwn(keyframe, 'easing'))
      requireValue(
        isStudioKeyframeEasing(keyframe.easing),
        `${keyframePath}.easing`,
        'Choose linear, ease-in, ease-out or ease-in-out.',
      );
  }
}

function validateKeyframeTracks(
  tracks: ReadonlyMap<UUID, StudioTrack>,
  spans: ReadonlyMap<UUID, ScoreSpan>,
  physicalSprites: ReadonlySet<UUID>,
  root = projectPath,
) {
  const spanProperties = new Set<string>();
  const keyframeIds = new Set<UUID>();
  for (const [index, item] of [...tracks.values()].entries()) {
    const path = `${root}.tracks.${index}`;
    const span = spans.get(item.spanId);
    requireValue(span, `${path}.spanId`, 'Choose a Score span in this project.');
    requireValue(
      !physicalSprites.has(span.spriteId) || !studioBodyOwnsTrack(item.property),
      `${path}.property`,
      'Physics owns position, scale and rotation for a sprite with a body. Use an opacity or color track.',
    );
    const spanProperty = `${item.spanId}:${item.property}`;
    requireValue(
      !spanProperties.has(spanProperty),
      `${path}.property`,
      'A span may contain only one track for each property.',
    );
    spanProperties.add(spanProperty);

    const duration = span.endFrame - span.firstFrame;
    const frames = new Set<number>();
    for (const [index, keyframe] of item.keyframes.entries()) {
      const keyframePath = `${path}.keyframes.${index}`;
      requireValue(
        !keyframeIds.has(keyframe.id),
        `${keyframePath}.id`,
        'Keyframe IDs must be unique in the project.',
      );
      requireValue(
        keyframe.frame < duration,
        `${keyframePath}.frame`,
        'Choose a frame within the span duration.',
      );
      requireValue(
        !frames.has(keyframe.frame),
        `${keyframePath}.frame`,
        'A track can have only one keyframe per frame.',
      );
      keyframeIds.add(keyframe.id);
      frames.add(keyframe.frame);
    }
  }
}

function marker(value: unknown, path: string, fields: FieldCheck): asserts value is StudioMarker {
  const item = fields(value, path, ['id', 'sceneId', 'name', 'frame']);
  identity(item.id, `${path}.id`);
  identity(item.sceneId, `${path}.sceneId`);
  name(item.name, `${path}.name`);
  integer(item.frame, 0, `${path}.frame`);
}

function cue(value: unknown, path: string, fields: FieldCheck): asserts value is StudioScoreCue {
  const item = fields(value, path, ['id', 'sceneId', 'frame', 'action']);
  identity(item.id, `${path}.id`);
  identity(item.sceneId, `${path}.sceneId`);
  integer(item.frame, 0, `${path}.frame`);

  const action = item.action;
  const actionPath = `${path}.action`;
  requireValue(record(action), actionPath, 'Choose a Score cue action.');
  switch (action.kind) {
    case 'goto':
    case 'loop':
      fields(action, actionPath, ['kind', 'markerId']);
      identity(action.markerId, `${actionPath}.markerId`);
      return;
    case 'wait':
      fields(action, actionPath, ['kind', 'signal'], ['markerId']);
      requireValue(
        typeof action.signal === 'string' &&
          action.signal.trim().length > 0 &&
          action.signal.length <= BEHAVIOR_LIMITS.messageLength &&
          !/\p{Cc}/u.test(action.signal),
        `${actionPath}.signal`,
        `A signal name must use 1–${BEHAVIOR_LIMITS.messageLength} printable characters.`,
      );
      if (Object.hasOwn(action, 'markerId')) identity(action.markerId, `${actionPath}.markerId`);
      return;
    case 'waitInput':
      fields(action, actionPath, ['kind'], ['device', 'markerId']);
      if (Object.hasOwn(action, 'device'))
        requireValue(
          action.device === 'pointer' || action.device === 'key',
          `${actionPath}.device`,
          'Choose a click or a key press, or omit the device to accept either.',
        );
      if (Object.hasOwn(action, 'markerId')) identity(action.markerId, `${actionPath}.markerId`);
      return;
    case 'waitTime':
      fields(action, actionPath, ['kind', 'durationMs'], ['markerId']);
      integer(action.durationMs, 1, `${actionPath}.durationMs`);
      requireValue(
        action.durationMs <= studioScoreWaitDurationLimitMs,
        `${actionPath}.durationMs`,
        `Choose a duration of at most ${studioScoreWaitDurationLimitMs} ms.`,
      );
      if (Object.hasOwn(action, 'markerId')) identity(action.markerId, `${actionPath}.markerId`);
      return;
    case 'waitMedia':
      fields(
        action,
        actionPath,
        ['kind', 'target', 'targetId'],
        ['cuePointMs', 'nextCue', 'markerId'],
      );
      requireValue(
        action.target === 'audio' || action.target === 'video',
        `${actionPath}.target`,
        'Choose an audio clip or a video span.',
      );
      identity(action.targetId, `${actionPath}.targetId`);
      if (Object.hasOwn(action, 'markerId')) identity(action.markerId, `${actionPath}.markerId`);
      if (Object.hasOwn(action, 'nextCue'))
        requireValue(
          action.nextCue === true && !Object.hasOwn(action, 'cuePointMs'),
          `${actionPath}.nextCue`,
          'Set nextCue to true on its own or select a specific cue point.',
        );
      if (Object.hasOwn(action, 'cuePointMs')) {
        integer(action.cuePointMs, 0, `${actionPath}.cuePointMs`);
        requireValue(
          action.cuePointMs <= studioMediaLimits.cueTimeMs,
          `${actionPath}.cuePointMs`,
          `Choose a cue time up to ${studioMediaLimits.cueTimeMs} ms.`,
        );
      }
      return;
    default:
      requireValue(false, `${actionPath}.kind`, 'Unknown Score cue action.');
  }
}

function chartBinding(
  value: unknown,
  path: string,
  fields: FieldCheck,
): asserts value is StudioChartBinding {
  const item = fields(value, path, ['id', 'nodeId', 'trigger', 'action']);
  identity(item.id, `${path}.id`);
  identity(item.nodeId, `${path}.nodeId`);
  requireValue(item.trigger === 'activate', `${path}.trigger`, 'Choose Chart activation.');
  markerAction(item.action, `${path}.action`, fields);
}

function explainView(value: unknown, path: string, fields: FieldCheck) {
  requireValue(record(value), path, 'Choose a saved 2D viewport or 3D camera.');
  let view: unknown = value;
  if (value.mode === '2d') {
    const { viewport } = fields(value, path, ['mode', 'viewport']);
    const { x, y, zoom } = fields(viewport, `${path}.viewport`, ['x', 'y', 'zoom']);
    view = { mode: value.mode, viewport: { x, y, zoom } };
  } else if (value.mode === '3d') {
    const input = fields(value, path, ['mode', 'camera']);
    const cameraPath = `${path}.camera`;
    const camera = fields(input.camera, cameraPath, ['position', 'target'], ['up']);
    const point = (key: 'position' | 'target' | 'up') => {
      const { x, y, z } = fields(camera[key], `${cameraPath}.${key}`, ['x', 'y', 'z']);
      return { x, y, z };
    };
    view = {
      mode: value.mode,
      camera: {
        position: point('position'),
        target: point('target'),
        ...(Object.hasOwn(camera, 'up') ? { up: point('up') } : {}),
      },
    };
  }
  try {
    validateStoryboardView(view);
  } catch (error) {
    if (!(error instanceof StorageError)) throw error;
    requireValue(false, path, error.message);
  }
}

export function validateStudioExplainStep(
  value: unknown,
  path: string,
  fields: FieldCheck = strictStudioFields,
): asserts value is StudioExplainStep {
  const step = fields(
    value,
    path,
    ['id', 'title', 'instruction', 'nodeIds', 'edgeIds', 'pauseForExperiment'],
    ['view', 'score', 'exploreControlIds'],
  );
  identity(step.id, `${path}.id`);
  requireValue(
    typeof step.title === 'string' && step.title.trim().length > 0 && step.title.length <= 200,
    `${path}.title`,
    'Enter an Explain step title of 1–200 characters.',
  );
  requireValue(
    typeof step.instruction === 'string' && step.instruction.length <= STORYBOARD_NARRATION_LIMIT,
    `${path}.instruction`,
    `Explain instructions support up to ${STORYBOARD_NARRATION_LIMIT} characters.`,
  );
  requireValue(
    typeof step.pauseForExperiment === 'boolean',
    `${path}.pauseForExperiment`,
    'Choose whether the Explain step pauses for an experiment.',
  );
  for (const key of ['nodeIds', 'edgeIds', 'exploreControlIds'] as const) {
    if (!Object.hasOwn(step, key)) continue;
    const ids = step[key];
    const idsPath = `${path}.${key}`;
    requireValue(
      Array.isArray(ids) && ids.length <= explainStepTargetLimit,
      idsPath,
      'Choose up to 20,000 references.',
    );
    const uniqueIds = new Set<UUID>();
    for (const [index, id] of ids.entries()) {
      const idPath = `${idsPath}.${index}`;
      identity(id, idPath);
      requireValue(!uniqueIds.has(id), idPath, 'Choose each reference only once.');
      uniqueIds.add(id);
    }
  }
  if (Object.hasOwn(step, 'view')) explainView(step.view, `${path}.view`, fields);
  if (!Object.hasOwn(step, 'score')) return;
  const scorePath = `${path}.score`;
  const score = fields(
    step.score,
    scorePath,
    ['mode', 'markerId'],
    ['scenarioId', 'physicsScenarioId'],
  );
  identity(score.markerId, `${scorePath}.markerId`);
  requireValue(
    score.mode === 'continue' || score.mode === 'reset',
    `${scorePath}.mode`,
    'Choose whether the step continues or resets the Score run.',
  );
  if (Object.hasOwn(score, 'scenarioId'))
    requireValue(
      score.mode === 'reset' &&
        typeof score.scenarioId === 'string' &&
        score.scenarioId.length > 0 &&
        score.scenarioId.length <= 300,
      `${scorePath}.scenarioId`,
      'Choose a saved simulation scenario only when resetting the run.',
    );
  if (Object.hasOwn(score, 'physicsScenarioId')) {
    const scenarioPath = `${scorePath}.physicsScenarioId`;
    requireValue(
      score.mode === 'reset',
      scenarioPath,
      'Choose a physics scenario only when resetting the run.',
    );
    if (score.physicsScenarioId !== null) identity(score.physicsScenarioId, scenarioPath);
  }
}

function validateExplainSteps(
  project: Record<string, unknown>,
  graph: Graph,
  markers: ReadonlyMap<UUID, StudioMarker> | undefined,
  exploreControls: ReadonlyMap<UUID, StudioExploreControl> | undefined,
  physicsScenarios: ReadonlyMap<UUID, StudioPhysicsScenario> | undefined,
  fields: FieldCheck,
) {
  if (!Object.hasOwn(project, 'explainSteps')) return;
  const stepsPath = `${projectPath}.explainSteps`;
  if (Array.isArray(project.explainSteps) && project.explainSteps.length > STORYBOARD_SCENE_LIMIT)
    limit(stepsPath, `Studio supports up to ${STORYBOARD_SCENE_LIMIT} Explain steps.`);
  const steps = readCollection(
    project.explainSteps,
    'explainSteps',
    validateStudioExplainStep,
    fields,
  );
  let references = 0;
  for (const [index, step] of [...steps.values()].entries()) {
    const controlIds = step.exploreControlIds ?? [];
    references += step.nodeIds.length + step.edgeIds.length + controlIds.length;
    for (const [controlIndex, id] of controlIds.entries())
      requireValue(
        exploreControls?.has(id),
        `${stepsPath}.${index}.exploreControlIds.${controlIndex}`,
        `Explore control missing from step “${step.title}”.`,
      );
    if (!step.score) continue;
    const { markerId, scenarioId, physicsScenarioId } = step.score;
    requireValue(
      markers?.has(markerId),
      `${stepsPath}.${index}.score.markerId`,
      `Explain step “${step.title}” references a missing Score marker. Choose another marker or clear the Score target.`,
    );
    requireValue(
      scenarioId === undefined ||
        (Array.isArray(graph.simulation?.scenarios) &&
          graph.simulation.scenarios.some((scenario) => scenario?.id === scenarioId)),
      `${stepsPath}.${index}.score.scenarioId`,
      `Explain step “${step.title}” references a missing simulation scenario. Choose another scenario or use the default.`,
    );
    requireValue(
      typeof physicsScenarioId !== 'string' || physicsScenarios?.has(physicsScenarioId),
      `${stepsPath}.${index}.score.physicsScenarioId`,
      `Explain step “${step.title}” references a missing physics scenario. Choose another starting set.`,
    );
  }
  if (references > STORYBOARD_REFERENCE_LIMIT)
    limit(stepsPath, `Studio supports up to ${STORYBOARD_REFERENCE_LIMIT} Explain references.`);
}

function nativeExploreNumber(
  value: unknown,
  capacity: boolean,
  path: string,
): asserts value is number {
  requireValue(
    typeof value === 'number' &&
      Number.isFinite(value) &&
      value >= 0 &&
      (!capacity || Number.isSafeInteger(value)),
    path,
    capacity
      ? 'Enter a nonnegative safe integer for work capacity.'
      : 'Enter a finite nonnegative arrival rate.',
  );
}

/** Range increments are measured from min using decimal values, with room for arithmetic rounding. */
function matchesExploreIncrement(value: number, min: number, step: number): boolean {
  if ([value, min, step].every(Number.isSafeInteger)) return (value - min) % step === 0;
  const precision = value * Number.EPSILON;
  if (precision <= step * 1e-8) {
    const increments = Math.round((value - min) / step);
    const rounded = min + increments * step;
    if (Math.abs(rounded - value) <= precision * 2) return true;
  }
  const decimals = [value, min, step].map((number) => {
    const [significand, exponent = '0'] = String(number).split('e');
    const [whole, fraction = ''] = significand.split('.');
    return { digits: BigInt(whole + fraction), scale: Number(exponent) - fraction.length };
  });
  const commonScale = Math.min(...decimals.map(({ scale }) => scale));
  const [amount, origin, increment] = decimals.map(
    ({ digits, scale }) => digits * 10n ** BigInt(scale - commonScale),
  );
  return (amount - origin) % increment === 0n;
}

export function validateStudioExploreValue(
  control: StudioExploreControl,
  value: unknown,
  path = 'value',
): boolean | number {
  const { input, target } = control;
  if (input.kind === 'boolean') {
    requireValue(typeof value === 'boolean', path, 'Choose on or off.');
    return value;
  }
  nativeExploreNumber(value, target.kind === 'work-capacity', path);
  if (input.kind === 'choice') {
    requireValue(
      input.options.some((option) => option.value === value),
      path,
      'Choose a saved option.',
    );
    return value;
  }
  requireValue(
    value >= input.min && value <= input.max,
    path,
    `Choose a value from ${input.min} to ${input.max}.`,
  );
  requireValue(
    matchesExploreIncrement(value, input.min, input.step),
    path,
    `Choose increments of ${input.step} from ${input.min}.`,
  );
  return value;
}

export function validateStudioExploreControl(
  value: unknown,
  path: string,
  fields: FieldCheck = strictStudioFields,
): asserts value is StudioExploreControl {
  const control = fields(value, path, ['id', 'label', 'help', 'unit', 'target', 'input']);
  identity(control.id, `${path}.id`);
  name(control.label, `${path}.label`);
  for (const key of ['help', 'unit'] as const)
    requireValue(typeof control[key] === 'string', `${path}.${key}`, 'Enter text.');

  const targetPath = `${path}.target`;
  const target = control.target;
  requireValue(record(target), targetPath, 'Choose an Explore model target.');
  if (target.kind === 'edge-enabled') {
    fields(target, targetPath, ['kind', 'edgeId']);
    identity(target.edgeId, `${targetPath}.edgeId`);
  } else {
    requireValue(
      target.kind === 'source-rate' || target.kind === 'work-capacity',
      `${targetPath}.kind`,
      'Choose a simulation connection, source rate or work capacity.',
    );
    fields(target, targetPath, ['kind', 'nodeId']);
    identity(target.nodeId, `${targetPath}.nodeId`);
  }

  const inputPath = `${path}.input`;
  const input = control.input;
  requireValue(record(input), inputPath, 'Choose an Explore input type.');
  const capacity = target.kind === 'work-capacity';
  if (target.kind === 'edge-enabled') {
    requireValue(
      input.kind === 'boolean',
      `${inputPath}.kind`,
      'Simulation connections require an on/off input.',
    );
    fields(input, inputPath, ['kind', 'initial']);
  } else if (input.kind === 'number') {
    fields(input, inputPath, ['kind', 'initial', 'min', 'max', 'step']);
    const { min, max, step } = input;
    nativeExploreNumber(min, capacity, `${inputPath}.min`);
    nativeExploreNumber(max, capacity, `${inputPath}.max`);
    nativeExploreNumber(step, capacity, `${inputPath}.step`);
    requireValue(max >= min, `${inputPath}.max`, 'Maximum must be at least the minimum.');
    requireValue(step > 0, `${inputPath}.step`, 'Enter an increment greater than zero.');
  } else {
    requireValue(
      input.kind === 'choice',
      `${inputPath}.kind`,
      'Rates and capacities require a number or a choice.',
    );
    fields(input, inputPath, ['kind', 'initial', 'options']);
    requireValue(
      Array.isArray(input.options) && input.options.length > 0,
      `${inputPath}.options`,
      'Add at least one choice.',
    );
    const values = new Set<number>();
    for (const [index, raw] of input.options.entries()) {
      const optionPath = `${inputPath}.options.${index}`;
      const { label, value } = fields(raw, optionPath, ['label', 'value']);
      name(label, `${optionPath}.label`);
      nativeExploreNumber(value, capacity, `${optionPath}.value`);
      requireValue(
        !values.has(value),
        `${optionPath}.value`,
        'Each choice needs a distinct value.',
      );
      values.add(value);
    }
  }
  validateStudioExploreValue(
    control as unknown as StudioExploreControl,
    input.initial,
    `${inputPath}.initial`,
  );
}

function validateExploreControls(project: Record<string, unknown>, fields: FieldCheck) {
  if (!Object.hasOwn(project, 'exploreControls')) return;
  const controls = readCollection(
    project.exploreControls,
    'exploreControls',
    validateStudioExploreControl,
    fields,
  );
  const targets = new Set<string>();
  for (const [index, { target }] of [...controls.values()].entries()) {
    const id = target.kind === 'edge-enabled' ? target.edgeId : target.nodeId;
    const key = `${target.kind}:${id}`;
    requireValue(
      !targets.has(key),
      `${projectPath}.exploreControls.${index}.target`,
      'A model target can have only one Explore control.',
    );
    targets.add(key);
  }
  return controls;
}

function requireScoreFrame(
  item: Pick<StudioMarker, 'sceneId' | 'frame'>,
  scenes: ReadonlyMap<UUID, Scene>,
  path: string,
) {
  const scene = scenes.get(item.sceneId);
  requireValue(scene, `${path}.sceneId`, 'Choose a scene in this project.');
  requireValue(item.frame < scene.frameCount, `${path}.frame`, 'Choose a frame within the scene.');
}

export function validateStudioTempoPoint(
  value: unknown,
  path: string,
  fields: FieldCheck,
): asserts value is StudioTempoPoint {
  const point = fields(value, path, ['id', 'sceneId', 'frame'], ['rate', 'fps']);
  identity(point.id, `${path}.id`);
  identity(point.sceneId, `${path}.sceneId`);
  integer(point.frame, 0, `${path}.frame`);
  requireValue(
    Object.hasOwn(point, 'rate') !== Object.hasOwn(point, 'fps'),
    path,
    'Choose either a tempo preset or a frame rate.',
  );
  if (Object.hasOwn(point, 'fps'))
    requireValue(
      isStudioTempoFps(point.fps),
      `${path}.fps`,
      `Choose a Score tempo between ${studioTempoMinFps} and ${studioTempoMaxFps} frames per second.`,
    );
  else
    requireValue(isStudioTempoRate(point.rate), `${path}.rate`, 'Choose a supported Score tempo.');
}

function validateTempoPoints(
  project: Record<string, unknown>,
  scenes: ReadonlyMap<UUID, Scene>,
  fields: FieldCheck,
) {
  if (!Object.hasOwn(project, 'tempoPoints')) return;
  const points = readCollection(
    project.tempoPoints,
    'tempoPoints',
    validateStudioTempoPoint,
    fields,
  );
  const positions = new Set<string>();
  for (const [index, point] of [...points.values()].entries()) {
    const path = `${projectPath}.tempoPoints.${index}`;
    requireScoreFrame(point, scenes, path);
    const position = `${point.sceneId}:${point.frame}`;
    if (positions.has(position))
      throw new StudioDocumentError(
        422,
        'STUDIO_TEMPO_FRAME_IN_USE',
        `${path}.frame`,
        'This frame already has a tempo point in the scene. Edit that point or choose another frame.',
      );
    positions.add(position);
  }
}

export function validateStudioPalettePoint(
  value: unknown,
  path: string,
  fields: FieldCheck,
): asserts value is StudioPalettePoint {
  const point = fields(
    value,
    path,
    ['id', 'sceneId', 'frame', 'castId'],
    ['fadeFrames', 'betweenMs', 'fadeVia', 'cycle'],
  );
  identity(point.id, `${path}.id`);
  identity(point.sceneId, `${path}.sceneId`);
  identity(point.castId, `${path}.castId`);
  integer(point.frame, 0, `${path}.frame`);
  if (Object.hasOwn(point, 'fadeFrames')) integer(point.fadeFrames, 1, `${path}.fadeFrames`);
  if (Object.hasOwn(point, 'betweenMs')) {
    integer(point.betweenMs, 1, `${path}.betweenMs`);
    requireValue(
      point.betweenMs <= studioScoreWaitDurationLimitMs,
      `${path}.betweenMs`,
      `Choose a duration of at most ${studioScoreWaitDurationLimitMs} ms.`,
    );
    requireValue(
      !point.fadeFrames,
      `${path}.betweenMs`,
      'Choose a duration in frames or milliseconds.',
    );
  }
  if (Object.hasOwn(point, 'fadeVia')) {
    requireValue(
      !!point.betweenMs || (typeof point.fadeFrames === 'number' && point.fadeFrames >= 2),
      `${path}.fadeVia`,
      'Choose a duration of at least two frames or use Between frames.',
    );
    requireValue(
      point.fadeVia === 'black' || point.fadeVia === 'white',
      `${path}.fadeVia`,
      'Fade through black or white.',
    );
  }
  if (Object.hasOwn(point, 'cycle')) {
    const scope = `${path}.cycle`;
    requireValue(!point.fadeFrames && !point.betweenMs, scope, 'Choose a fade or a cycle.');
    const { first, last, intervalFrames, ...options } = fields(
      point.cycle,
      scope,
      ['first', 'last', 'intervalFrames'],
      ['reverse'],
    );
    integer(first, 0, `${scope}.first`);
    integer(last, first + 1, `${scope}.last`);
    requireValue(last < studioPaletteLimit, `${scope}.last`, 'Choose an index below 256.');
    integer(intervalFrames, 1, `${scope}.intervalFrames`);
    if (Object.hasOwn(options, 'reverse'))
      requireValue(
        typeof options.reverse === 'boolean',
        `${scope}.reverse`,
        'Choose true or false.',
      );
  }
}

function validatePalettePoints(
  project: Record<string, unknown>,
  scenes: ReadonlyMap<UUID, Scene>,
  cast: ReadonlyMap<UUID, CastMember>,
  fields: FieldCheck,
) {
  const base = project.paletteCastId;
  if (Object.hasOwn(project, 'paletteCastId')) {
    identity(base, `${projectPath}.paletteCastId`);
    requireValue(
      cast.get(base)?.content.kind === 'palette',
      `${projectPath}.paletteCastId`,
      'Choose a Cast palette for the movie.',
    );
  }
  if (!Object.hasOwn(project, 'palettePoints')) return;
  const points = readCollection<StudioPalettePoint>(
    project.palettePoints,
    'palettePoints',
    validateStudioPalettePoint,
    fields,
  );
  requireValue(
    base || !points.size,
    `${projectPath}.paletteCastId`,
    'Choose a movie palette before adding palette points.',
  );
  const latest = new Map<string, StudioPalettePoint>();
  const ordered = Array.from(points.values(), (point, index) => ({ point, index }));
  ordered.sort((a, b) => a.point.frame - b.point.frame);
  for (const { point, index } of ordered) {
    const path = `${projectPath}.palettePoints.${index}`;
    requireScoreFrame(point, scenes, path);
    const target = cast.get(point.castId)?.content;
    requireValue(
      target?.kind === 'palette',
      `${path}.castId`,
      'Choose a Cast palette for this point.',
    );
    if (point.cycle)
      requireValue(
        point.cycle.last < target.colors.length,
        `${path}.cycle.last`,
        'Cycle within the selected palette.',
      );
    if (point.fadeFrames)
      requireValue(
        point.frame + point.fadeFrames < scenes.get(point.sceneId)!.frameCount,
        `${path}.fadeFrames`,
        'Finish the palette fade within this scene.',
      );
    const previous = latest.get(point.sceneId);
    if (previous?.frame === point.frame)
      throw new StudioDocumentError(
        422,
        'STUDIO_PALETTE_FRAME_IN_USE',
        `${path}.frame`,
        'This frame already has a palette point. Edit it or choose another frame.',
      );
    requireValue(
      !previous?.fadeFrames || previous.frame + previous.fadeFrames <= point.frame,
      `${path}.frame`,
      'Let the previous palette fade finish before starting another change.',
    );
    latest.set(point.sceneId, point);
  }
}

export function validateStudioTransitionPoint(
  value: unknown,
  path: string,
  fields: FieldCheck,
): asserts value is StudioTransitionPoint {
  const point = fields(
    value,
    path,
    ['id', 'sceneId', 'frame', 'durationFrames', 'kind'],
    ['direction', 'area', 'from'],
  );
  identity(point.id, `${path}.id`);
  identity(point.sceneId, `${path}.sceneId`);
  integer(point.frame, 0, `${path}.frame`);
  integer(point.durationFrames, 1, `${path}.durationFrames`);
  requireValue(
    studioTransitionKinds.some((kind) => kind === point.kind),
    `${path}.kind`,
    'Choose a supported Score transition.',
  );
  const picture = point.kind === 'dissolve' || point.kind === 'wipe' || point.kind === 'push';
  if (Object.hasOwn(point, 'direction'))
    requireValue(
      (point.kind === 'wipe' || point.kind === 'push') &&
        studioTransitionDirections.some((direction) => direction === point.direction),
      `${path}.direction`,
      'Choose left, right, up or down for a wipe or push.',
    );
  if (Object.hasOwn(point, 'from')) {
    const sourcePath = `${path}.from`;
    requireValue(picture, sourcePath, 'A fade does not use a source picture.');
    const source = fields(point.from, sourcePath, ['sceneId', 'frame']);
    identity(source.sceneId, `${sourcePath}.sceneId`);
    integer(source.frame, 0, `${sourcePath}.frame`);
  }
  if (Object.hasOwn(point, 'area')) {
    const areaPath = `${path}.area`;
    requireValue(picture, areaPath, 'A fade always covers the whole Stage.');
    const area = fields(point.area, areaPath, ['x', 'y', 'width', 'height']);
    for (const [origin, size] of [
      ['x', 'width'],
      ['y', 'height'],
    ] as const) {
      const start = area[origin];
      const length = area[size];
      finite(start, `${areaPath}.${origin}`);
      finite(length, `${areaPath}.${size}`);
      requireValue(
        start >= 0 && start < 100,
        `${areaPath}.${origin}`,
        'Start the transition area within the Stage, from 0% to below 100%.',
      );
      requireValue(
        length > 0 && start + length <= 100,
        `${areaPath}.${size}`,
        'Choose a positive size that fits within the Stage.',
      );
    }
  }
}

function validateTransitionPoints(
  project: Record<string, unknown>,
  scenes: ReadonlyMap<UUID, Scene>,
  fields: FieldCheck,
) {
  if (!Object.hasOwn(project, 'transitionPoints')) return;
  const points = readCollection(
    project.transitionPoints,
    'transitionPoints',
    validateStudioTransitionPoint,
    fields,
  );
  const byScene = new Map<string, { point: StudioTransitionPoint; path: string }[]>();
  for (const [index, point] of [...points.values()].entries()) {
    const path = `${projectPath}.transitionPoints.${index}`;
    requireScoreFrame(point, scenes, path);
    if (point.from) requireScoreFrame(point.from, scenes, `${path}.from`);
    requireValue(
      point.durationFrames < scenes.get(point.sceneId)!.frameCount - point.frame,
      `${path}.durationFrames`,
      'The transition must finish within its Score scene.',
    );
    const entries = byScene.get(point.sceneId) ?? [];
    entries.push({ point, path });
    byScene.set(point.sceneId, entries);
  }
  for (const entries of byScene.values()) {
    entries.sort((a, b) => a.point.frame - b.point.frame);
    for (let index = 1; index < entries.length; index++) {
      const { point: previous } = entries[index - 1];
      const { point, path } = entries[index];
      if (point.frame - previous.frame < previous.durationFrames)
        throw new StudioDocumentError(
          422,
          'STUDIO_TRANSITION_OVERLAP',
          `${path}.frame`,
          'Transitions in one scene cannot overlap. Change the frame or duration.',
        );
    }
  }
}

function validateScoreControls(
  project: Record<string, unknown>,
  scenes: ReadonlyMap<UUID, Scene>,
  fields: FieldCheck,
  nodeIds?: ReadonlySet<UUID>,
) {
  const markers = Object.hasOwn(project, 'markers')
    ? readCollection(project.markers, 'markers', marker, fields)
    : undefined;
  const names = new Set<string>();
  for (const [index, item] of [...(markers?.values() ?? [])].entries()) {
    const path = `${projectPath}.markers.${index}`;
    requireScoreFrame(item, scenes, path);
    const key = `${item.sceneId}:${item.name.trim()}`;
    requireValue(!names.has(key), `${path}.name`, 'Marker names must be unique within a scene.');
    names.add(key);
  }
  if (Object.hasOwn(project, 'chartBindings')) {
    const bindings = readCollection(project.chartBindings, 'chartBindings', chartBinding, fields);
    const boundNodes = new Set<UUID>();
    for (const [index, binding] of [...bindings.values()].entries()) {
      const path = `${projectPath}.chartBindings.${index}`;
      requireValue(
        !nodeIds || nodeIds.has(binding.nodeId),
        `${path}.nodeId`,
        'The Chart binding references a missing node. Restore the node or remove its binding.',
      );
      requireValue(
        !boundNodes.has(binding.nodeId),
        `${path}.nodeId`,
        'A Chart node can have only one activation binding.',
      );
      requireValue(
        markers?.has(binding.action.markerId),
        `${path}.action.markerId`,
        'The Chart binding references a missing Score marker. Choose another marker or remove the binding.',
      );
      boundNodes.add(binding.nodeId);
    }
  }
  const cues = Object.hasOwn(project, 'cues')
    ? readCollection(project.cues, 'cues', cue, fields)
    : undefined;
  const frameWaits = new Set<string>();
  let resolve: ReturnType<typeof createMediaWaitResolver> | undefined;
  for (const [index, item] of [...(cues?.values() ?? [])].entries()) {
    const path = `${projectPath}.cues.${index}`;
    requireScoreFrame(item, scenes, path);
    requireValue(
      item.action.markerId === undefined || markers?.has(item.action.markerId),
      `${path}.action.markerId`,
      'Choose a marker in this project.',
    );
    const { action, sceneId, frame } = item;
    if (action.kind !== 'waitInput' && action.kind !== 'waitTime' && action.kind !== 'waitMedia')
      continue;
    const key = `${sceneId}:${frame}:${action.kind}`;
    const kind =
      action.kind === 'waitInput' ? 'input' : action.kind === 'waitTime' ? 'timed' : 'media';
    requireValue(!frameWaits.has(key), `${path}.frame`, `Use only one ${kind} wait per frame.`);
    frameWaits.add(key);
    if (action.kind !== 'waitMedia') continue;
    resolve ??= createMediaWaitResolver(project as unknown as StudioProjectV1);
    const placement = resolve(item, action);
    const location = `Media wait at frame ${frame} in “${scenes.get(sceneId)!.name}”`;
    requireValue(
      placement,
      `${path}.action.targetId`,
      `${location} needs its original placement. Choose an audio clip or video span playing at this frame. Edit or remove the wait before removing its target.`,
    );
    if (action.cuePointMs !== undefined)
      requireValue(
        placement.cuePoints.some(({ timeMs }) => timeMs === action.cuePointMs),
        `${path}.action.cuePointMs`,
        `${location} cannot reach ${action.cuePointMs} ms in “${placement.name}”. Choose a cue point at or after this frame and before the clip ends.`,
      );
  }
  return markers;
}

const behaviorConfigurationFields = ['id', 'definitionId', 'enabled', 'parameters'] as const;

function validateBehaviorConfiguration(item: Record<string, unknown>, path: string) {
  identity(item.id, `${path}.id`);
  requireValue(
    typeof item.definitionId === 'string' && item.definitionId.length > 0,
    `${path}.definitionId`,
    'Expected a Behavior definition ID.',
  );
  requireValue(typeof item.enabled === 'boolean', `${path}.enabled`, 'Expected a boolean.');
  requireValue(
    isBehaviorParameters(item.parameters, 'studio'),
    `${path}.parameters`,
    'Expected valid Behavior parameters.',
  );
}

function movieBehaviorInstance(
  value: unknown,
  path: string,
  fields: FieldCheck,
): asserts value is StudioMovieBehaviorInstance {
  validateBehaviorConfiguration(fields(value, path, behaviorConfigurationFields), path);
}

function sceneBehaviorInstance(
  value: unknown,
  path: string,
  fields: FieldCheck,
): asserts value is StudioSceneBehaviorInstance {
  const item = fields(value, path, [...behaviorConfigurationFields, 'sceneId']);
  identity(item.sceneId, `${path}.sceneId`);
  validateBehaviorConfiguration(item, path);
}

function castBehaviorInstance(
  value: unknown,
  path: string,
  fields: FieldCheck,
): asserts value is StudioCastBehaviorInstance {
  const item = fields(value, path, [...behaviorConfigurationFields, 'castId']);
  identity(item.castId, `${path}.castId`);
  validateBehaviorConfiguration(item, path);
}

function behaviorInstance(
  value: unknown,
  path: string,
  fields: FieldCheck,
): asserts value is StudioBehaviorInstance {
  const item = fields(value, path, [...behaviorConfigurationFields, 'spriteId'], ['spanId']);
  identity(item.spriteId, `${path}.spriteId`);
  if (Object.hasOwn(item, 'spanId')) identity(item.spanId, `${path}.spanId`);
  validateBehaviorConfiguration(item, path);
}

function frameBehaviorInstance(
  value: unknown,
  path: string,
  fields: FieldCheck,
): asserts value is StudioFrameBehaviorInstance {
  const item = fields(value, path, [...behaviorConfigurationFields, 'sceneId', 'frame']);
  identity(item.sceneId, `${path}.sceneId`);
  integer(item.frame, 0, `${path}.frame`);
  validateBehaviorConfiguration(item, path);
}

function validateBehaviorInstances(
  project: Record<string, unknown>,
  cast: ReadonlyMap<UUID, CastMember>,
  mediaAssets: ReadonlyMap<UUID, StudioMediaAssetV1> | undefined,
  sprites: ReadonlyMap<UUID, SpriteInstance>,
  spans: ReadonlyMap<UUID, ScoreSpan>,
  scenes: ReadonlyMap<UUID, Scene>,
  markers: ReadonlyMap<UUID, StudioMarker> | undefined,
  graph: Graph,
  fields: FieldCheck,
  nodeIds?: ReadonlySet<string>,
) {
  const spriteInstances = Object.hasOwn(project, 'behaviorInstances')
    ? readCollection(project.behaviorInstances, 'behaviorInstances', behaviorInstance, fields)
    : undefined;
  const frameInstances = Object.hasOwn(project, 'frameBehaviors')
    ? readCollection(project.frameBehaviors, 'frameBehaviors', frameBehaviorInstance, fields)
    : undefined;
  const movieInstances = Object.hasOwn(project, 'movieBehaviors')
    ? readCollection(project.movieBehaviors, 'movieBehaviors', movieBehaviorInstance, fields)
    : undefined;
  const sceneInstances = Object.hasOwn(project, 'sceneBehaviors')
    ? readCollection(project.sceneBehaviors, 'sceneBehaviors', sceneBehaviorInstance, fields)
    : undefined;
  const castInstances = Object.hasOwn(project, 'castBehaviors')
    ? readCollection(project.castBehaviors, 'castBehaviors', castBehaviorInstance, fields)
    : undefined;
  if (
    !spriteInstances?.size &&
    !frameInstances?.size &&
    !movieInstances?.size &&
    !sceneInstances?.size &&
    !castInstances?.size
  )
    return;
  const instanceIds = new Set<UUID>();
  const library = getBehaviorLibrary(graph);
  validateBehaviorLibrary(library);
  const definitions = new Map(library.definitions.map((definition) => [definition.id, definition]));
  const programs = new Map<string, ReturnType<typeof compileBehavior>>();
  const markerParameters = new Map<string, ReadonlySet<string>>();
  const mediaReferences = new Map<string, ReturnType<typeof studioBehaviorMediaReferences>>();
  let media: ReturnType<typeof studioBehaviorMediaCatalog> | undefined;
  const validateDefinition = (
    instance: StudioMovieBehaviorInstance,
    path: string,
    scope: BehaviorStudioScope,
  ) => {
    requireValue(
      !instanceIds.has(instance.id),
      `${path}.id`,
      'Behavior instance IDs must be unique across all Studio attachments.',
    );
    instanceIds.add(instance.id);
    const definition = definitions.get(instance.definitionId);
    requireValue(
      definition,
      `${path}.definitionId`,
      'Choose a Behavior definition in this diagram.',
    );
    const key = `${scope}:${definition.id}`;
    if (!programs.has(key) && definition.version === BEHAVIOR_STUDIO_VERSION)
      requireValue(
        !studioScriptKind(definition.source),
        `${path}.definitionId`,
        'Use a module or parent from a Behavior script instead of attaching it directly.',
      );
    const compiled =
      programs.get(key) ??
      (definition.version === BEHAVIOR_STUDIO_VERSION
        ? compileStudioBehavior(definition.source, definition.version, scope, library.definitions)
        : compileBehavior(definition.source, definition.version));
    programs.set(key, compiled);
    // Keep saved instances portable while their source cannot run in this scope.
    if (!compiled.ok) return;
    const recipient = validateStudioMessageTargets(
      compiled.program,
      instance.parameters,
      sprites,
      !instance.enabled,
    );
    if (recipient)
      requireValue(false, `${path}.parameters.${recipient.name}`, recipient.diagnostic.message);
    const referencesToMedia =
      mediaReferences.get(key) ?? studioBehaviorMediaReferences(compiled.program);
    mediaReferences.set(key, referencesToMedia);
    if (referencesToMedia.length) {
      media ??= studioBehaviorMediaCatalog(cast.values(), mediaAssets?.values(), sprites.values());
      const issue = validateStudioBehaviorMedia(
        referencesToMedia,
        instance.parameters,
        media,
        { scope, ...instance },
        !instance.enabled,
      );
      if (issue) {
        const field = issue.parameter ? `parameters.${issue.parameter}` : 'definitionId';
        requireValue(
          false,
          `${path}.${field}`,
          `“${definition.name}” — ${issue.diagnostic.message}`,
        );
      }
    }
    const references = markerParameters.get(key) ?? studioMarkerParameters(compiled.program);
    markerParameters.set(key, references);
    for (const name of references) {
      const target = instance.parameters[name];
      requireValue(
        (target === undefined && !instance.enabled) ||
          (typeof target === 'string' && markers?.has(target)),
        `${path}.parameters.${name}`,
        `Choose a Score marker in this project for “${name}”.`,
      );
    }
    const program = {
      ...compiled.program,
      parameters: compiled.program.parameters.filter(({ name }) =>
        Object.hasOwn(instance.parameters, name),
      ),
    };
    const result = validateBehaviorBindings(program, instance.parameters, {
      nodeExists: (id) => nodeIds?.has(id) ?? true,
    });
    if (!result.ok) requireValue(false, `${path}.parameters`, result.error.message);
    return compiled.program;
  };
  for (const [index, instance] of [...(spriteInstances?.values() ?? [])].entries()) {
    const path = `${projectPath}.behaviorInstances.${index}`;
    requireValue(
      sprites.has(instance.spriteId),
      `${path}.spriteId`,
      'Choose a sprite in this project.',
    );
    if (instance.spanId !== undefined)
      requireValue(
        spans.get(instance.spanId)?.spriteId === instance.spriteId,
        `${path}.spanId`,
        'Choose a saved Score span for this sprite.',
      );
    validateDefinition(instance, path, 'sprite');
  }
  for (const [index, instance] of [...(frameInstances?.values() ?? [])].entries()) {
    const path = `${projectPath}.frameBehaviors.${index}`;
    requireScoreFrame(instance, scenes, path);
    validateDefinition(instance, path, 'frame');
  }
  for (const [index, instance] of [...(movieInstances?.values() ?? [])].entries())
    validateDefinition(instance, `${projectPath}.movieBehaviors.${index}`, 'movie');
  for (const [index, instance] of [...(sceneInstances?.values() ?? [])].entries()) {
    const path = `${projectPath}.sceneBehaviors.${index}`;
    requireValue(
      scenes.has(instance.sceneId),
      `${path}.sceneId`,
      'Choose a scene in this project.',
    );
    validateDefinition(instance, path, 'scene');
  }
  for (const [index, instance] of [...(castInstances?.values() ?? [])].entries()) {
    const path = `${projectPath}.castBehaviors.${index}`;
    const content = cast.get(instance.castId)?.content;
    requireValue(content, `${path}.castId`, 'Choose a Cast member in this project.');
    requireValue(
      content.kind !== 'palette',
      `${path}.castId`,
      'Palette members cannot receive Cast events.',
    );
    const program = validateDefinition(instance, path, 'cast');
    if (program && content.kind === 'media' && mediaAssets?.get(content.assetId)?.kind === 'audio')
      requireValue(
        handlesAudioCastEvent(program),
        `${path}.castId`,
        'Use castCuePassed or castMediaEnded for audio, or choose a Cast member that can be placed on Stage.',
      );
  }
}

type Interval = { span: ScoreSpan; path: string };

function addInterval(groups: Map<string, Interval[]>, key: string, interval: Interval) {
  const previous = groups.get(key);
  if (previous) previous.push(interval);
  else groups.set(key, [interval]);
}

function requireDisjoint(groups: Map<string, Interval[]>, message: string) {
  for (const intervals of groups.values()) {
    intervals.sort((a, b) => a.span.firstFrame - b.span.firstFrame);
    let previousEnd = 0;
    for (const { span, path } of intervals) {
      requireValue(span.firstFrame >= previousEnd, `${path}.firstFrame`, message);
      previousEnd = span.endFrame;
    }
  }
}

interface FilmLoopOriginals {
  cast: Map<UUID, CastMember>;
  assets: Map<UUID, StudioAssetV1>;
  mediaAssets: Map<UUID, StudioMediaAssetV1>;
}

/** Reuse the Score validator with a local ID scope. Only the already-validated,
 * referenced originals cross this boundary. In particular, never recurse into
 * a second Film Loop, nor decode the same source assets again for each loop. */
function validateFilmLoopReferences(
  source: StudioFilmLoopSource,
  path: string,
  graph: Graph,
  cast: ReadonlyMap<UUID, CastMember>,
  assets: ReadonlyMap<UUID, StudioAssetV1>,
  mediaAssets?: ReadonlyMap<UUID, StudioMediaAssetV1>,
) {
  const local: FilmLoopOriginals = { cast: new Map(), assets: new Map(), mediaAssets: new Map() };
  for (const id of studioFilmLoopCastIds(source)) {
    const member = cast.get(id);
    requireValue(
      member,
      path,
      'A Film Loop references a missing Cast member. Restore the original first.',
    );
    const { content } = member;
    if (content.kind === 'asset') {
      const asset = assets.get(content.assetId);
      requireValue(asset, path, 'A Film Loop image is missing its original.');
      local.assets.set(asset.id, asset);
    } else if (content.kind === 'media') {
      const original = mediaAssets?.get(content.assetId);
      requireValue(
        original?.kind === 'audio',
        path,
        'A Film Loop can reference audio, but not video.',
      );
      local.mediaAssets.set(original.id, original);
    } else {
      requireValue(
        content.kind === 'shape' ||
          content.kind === 'vector' ||
          (content.kind === 'text' && content.editable === undefined),
        path,
        'Choose shapes, vectors, images or static text. Film Loops cannot contain fields, buttons, Charts, panoramas or other Film Loops.',
      );
    }
    local.cast.set(member.id, member);
  }
  const { scene, channels, sprites, spans, tracks, audioClips, stageLayerOrder } = source;
  try {
    readStudioProject(
      {
        schemaVersion: 1,
        assets: [],
        cast: [],
        scenes: [scene],
        channels,
        sprites,
        spans,
        tracks,
        audioClips,
        stageLayerOrder,
      },
      graph,
      false,
      local,
    );
  } catch (error) {
    if (!(error instanceof StudioDocumentError)) throw error;
    const at = error.issues[0].path.replace(projectPath, path).replace('.scenes.0', '.scene');
    throw new StudioDocumentError(error.status, error.code, at, error.message);
  }
}

export function validateStudioProject(
  value: unknown,
  graph: Graph,
  verifyChartNodes = true,
): StudioProjectV1 | undefined {
  return readStudioProject(value, graph, verifyChartNodes);
}

function validatePaletteImage(image: StudioAssetV1, slots: number[] | undefined, path: string) {
  if (!slots) return;
  let count: number | undefined;
  try {
    if (image.mime === 'image/png') count = indexedPngColors(image)?.length;
  } catch {
    /* Report a malformed indexed PNG at the member, alongside other validation errors. */
  }
  requireValue(
    count === slots.length,
    path + '.paletteIndices',
    'Use a valid indexed PNG and map each embedded color once.',
  );
}

function readStudioProject(
  value: unknown,
  graph: Graph,
  verifyChartNodes: boolean,
  originals?: FilmLoopOriginals,
): StudioProjectV1 | undefined {
  const nodeIds = verifyChartNodes ? new Set(graph.nodes.map(({ id }) => id)) : undefined;
  let recognized = true;
  const fields = studioFields(() => {
    recognized = false;
  });
  const project = fields(
    value,
    projectPath,
    ['schemaVersion', ...requiredCollections],
    [
      ...optionalCollections,
      'physics',
      'stageFrame',
      'stageLayerOrder',
      'disabledScoreEffects',
      'paletteCastId',
    ],
  );
  if (Object.hasOwn(project, 'stageFrame'))
    validateStageFrame(project.stageFrame, `${projectPath}.stageFrame`, fields);
  if (Object.hasOwn(project, 'disabledScoreEffects'))
    requireValue(
      isStudioScoreEffectList(project.disabledScoreEffects) &&
        project.disabledScoreEffects.length > 0,
      `${projectPath}.disabledScoreEffects`,
      'Choose distinct Score effects or omit disabledScoreEffects to enable all.',
    );
  if (Object.hasOwn(project, 'stageLayerOrder'))
    requireValue(
      isStudioStageLayerOrder(project.stageLayerOrder),
      `${projectPath}.stageLayerOrder`,
      'Choose sprite or score layer order.',
    );
  const assets =
    originals?.assets ?? readCollection<StudioAssetV1>(project.assets, 'assets', asset, fields);
  const mediaAssets = originals
    ? originals.mediaAssets
    : Object.hasOwn(project, 'mediaAssets')
      ? readCollection<StudioMediaAssetV1>(project.mediaAssets, 'mediaAssets', mediaAsset, fields)
      : undefined;
  const cast =
    originals?.cast ?? readCollection<CastMember>(project.cast, 'cast', castMember, fields);
  const sprites = readCollection<SpriteInstance>(project.sprites, 'sprites', sprite, fields);
  const fieldCastIds = studioFieldCastIds({ cast: cast.values(), sprites: sprites.values() });
  let fieldCount = 0;
  for (const { castId } of sprites.values()) {
    if (fieldCastIds.has(castId) && ++fieldCount > STUDIO_FIELD_LIMIT)
      limit(
        `${projectPath}.sprites`,
        `Studio supports up to ${STUDIO_FIELD_LIMIT} editable text sprites.`,
      );
  }
  const scenes = readCollection<Scene>(project.scenes, 'scenes', scene, fields);
  const channels = readCollection<ScoreChannel>(project.channels, 'channels', channel, fields);
  const spans = readCollection<ScoreSpan>(project.spans, 'spans', span, fields);
  const audioClips = Object.hasOwn(project, 'audioClips')
    ? readCollection<StudioAudioClip>(
        project.audioClips,
        'audioClips',
        validateStudioAudioClip,
        fields,
      )
    : undefined;
  const markers = validateScoreControls(project, scenes, fields, nodeIds);
  validateTempoPoints(project, scenes, fields);
  validatePalettePoints(project, scenes, cast, fields);
  validateTransitionPoints(project, scenes, fields);
  const exploreControls = validateExploreControls(project, fields);
  validateBehaviorInstances(
    project,
    cast,
    mediaAssets,
    sprites,
    spans,
    scenes,
    markers,
    graph,
    fields,
    nodeIds,
  );
  const hasPhysics = Object.hasOwn(project, 'physics');
  const hasBodies = Object.hasOwn(project, 'bodies');
  const opaqueBodies = hasBodies && !hasPhysics;
  if (opaqueBodies) recognized = false;
  if (hasPhysics) validatePhysicsSettings(project.physics, `${projectPath}.physics`, fields);
  const bodies =
    hasPhysics && hasBodies
      ? readCollection(project.bodies, 'bodies', physicsBody, fields)
      : undefined;
  if (bodies && bodies.size > studioPhysicsBodyLimit)
    limit(
      `${projectPath}.bodies`,
      `Studio supports up to ${studioPhysicsBodyLimit} physics bodies.`,
    );
  const colliderIds = new Set<UUID>();
  for (const [index, body] of [...(bodies?.values() ?? [])].entries()) {
    const id = body.collider.id;
    requireValue(
      !colliderIds.has(id),
      `${projectPath}.bodies.${index}.collider.id`,
      'Collider IDs must be unique in the project.',
    );
    colliderIds.add(id);
  }
  let physicsScenarios: Map<UUID, StudioPhysicsScenario> | undefined;
  if (Object.hasOwn(project, 'physicsScenarios')) {
    const path = `${projectPath}.physicsScenarios`;
    requireValue(hasPhysics, path, 'A physics scenario requires a Studio physics world.');
    physicsScenarios = readCollection(
      project.physicsScenarios,
      'physicsScenarios',
      validateStudioPhysicsScenario,
      fields,
    );
    if (physicsScenarios.size > studioPhysicsScenarioLimit)
      limit(path, `Studio supports up to ${studioPhysicsScenarioLimit} physics scenarios.`);
    for (const [index, scenario] of [...physicsScenarios.values()].entries())
      for (const [bodyIndex, id] of scenario.initialBodyIds.entries())
        requireValue(
          bodies?.has(id),
          `${path}.${index}.initialBodyIds.${bodyIndex}`,
          'Choose a body in this Studio project.',
        );
  }
  validateExplainSteps(project, graph, markers, exploreControls, physicsScenarios, fields);

  let total = 0;
  for (const { byteLength } of assets.values()) total += byteLength;
  if (total > studioAssetLimits.projectBytes)
    limit(`${projectPath}.assets`, 'Studio projects support at most 8 MiB of original images.');
  let totalMedia = 0;
  for (const [index, { id, byteLength }] of [...(mediaAssets?.values() ?? [])].entries()) {
    requireValue(
      !assets.has(id),
      `${projectPath}.mediaAssets.${index}.id`,
      'Image and media originals must have distinct IDs.',
    );
    totalMedia += byteLength;
  }
  if (totalMedia > studioMediaLimits.projectBytes)
    limit(
      `${projectPath}.mediaAssets`,
      'Studio projects support at most 16 MiB of original audio and video.',
    );

  const mediaByMember = new Map<string, StudioMediaAssetV1>();
  for (const [index, member] of [...cast.values()].entries()) {
    if (member.content.kind === 'filmLoop') {
      const path = projectPath + '.cast.' + index + '.content.source';
      requireValue(!originals, path, 'Film Loops cannot contain other Film Loops.');
      validateFilmLoopReferences(member.content.source, path, graph, cast, assets, mediaAssets);
    }
    if (member.content.kind === 'asset') {
      const image = assets.get(member.content.assetId);
      const path = `${projectPath}.cast.${index}.content`;
      requireValue(image, path + '.assetId', 'Choose an asset in this project.');
      validatePaletteImage(image, member.content.paletteIndices, path);
    }
    if (member.content.kind === 'panorama') {
      for (const [i, node] of member.content.nodes.entries()) {
        const image = assets.get(node.assetId);
        requireValue(
          (image?.mime === 'image/png' || image?.mime === 'image/jpeg') &&
            image.widthPx === 2 * image.heightPx,
          `${projectPath}.cast.${index}.content.nodes.${i}.assetId`,
          'Choose a 2:1 equirectangular PNG or JPEG from this project for each panorama node.',
        );
      }
    }
    if (member.content.kind === 'animatedGif') {
      const path = `${projectPath}.cast.${index}.content.frames`;
      const { frames } = member.content;
      const first = assets.get(frames[0].assetId);
      for (const [i, frame] of frames.entries()) {
        const image = assets.get(frame.assetId);
        requireValue(
          image?.mime === 'image/png' &&
            image.widthPx === first?.widthPx &&
            image.heightPx === first.heightPx,
          path + '.' + i + '.assetId',
          'Choose PNG images of the same size from this project for every GIF frame.',
        );
        if (image.widthPx * image.heightPx * frames.length > studioAssetLimits.decodedPixels)
          limit(path, 'Choose a GIF with at most 16 million pixels across all frames.');
        validatePaletteImage(image, frame.paletteIndices, path + '.' + i);
      }
    }
    if (member.content.kind === 'media') {
      const original = mediaAssets?.get(member.content.assetId);
      requireValue(
        original,
        `${projectPath}.cast.${index}.content.assetId`,
        'Choose an audio or video original in this project.',
      );
      const points = member.content.cuePoints;
      const last = points?.at(-1);
      if (points && last)
        requireValue(
          last.timeMs < original.durationMs,
          `${projectPath}.cast.${index}.content.cuePoints.${points.length - 1}.timeMs`,
          `The cue at ${last.timeMs} ms must be before the end of the ${original.durationMs} ms recording. Move or remove the cue or choose a longer recording.`,
        );
      const { tracks, audioTrack, textTrack } = member.content;
      const path = `${projectPath}.cast.${index}.content`;
      requireValue(
        original.kind === 'video' || member.content.directToStage === undefined,
        path + '.directToStage',
        'Only videos and animated GIFs support Direct to Stage.',
      );
      requireValue(
        original.kind === 'video' ||
          (tracks === undefined && audioTrack === undefined && textTrack === undefined),
        path,
        'Only video members support audio and text tracks.',
      );
      for (const [i, track] of (tracks ?? []).entries()) {
        const at = path + '.tracks.' + i;
        if (track.kind === 'audio') {
          requireValue(
            mediaAssets?.get(track.assetId)?.kind === 'audio',
            at + '.assetId',
            'Choose an audio original in this project for the soundtrack.',
          );
        } else {
          requireValue(
            track.cues.at(-1)!.endMs <= original.durationMs,
            at + '.cues.' + (track.cues.length - 1) + '.endMs',
            `End the last cue in “${track.name}” by the end of the video (${original.durationMs} ms).`,
          );
        }
      }
      mediaByMember.set(member.id, original);
    }
    if (member.content.kind === 'button' && member.content.action)
      requireValue(
        markers?.has(member.content.action.markerId),
        `${projectPath}.cast.${index}.content.action.markerId`,
        'The Cast button references a missing Score marker. Choose another marker or remove the button.',
      );
  }
  for (const [index, clip] of [...(audioClips?.values() ?? [])].entries()) {
    const path = `${projectPath}.audioClips.${index}`;
    const scene = scenes.get(clip.sceneId);
    requireValue(scene, `${path}.sceneId`, 'Choose a scene in this project.');
    requireValue(
      mediaByMember.get(clip.castId)?.kind === 'audio',
      `${path}.castId`,
      'Choose an audio member from this Cast.',
    );
    requireValue(
      clip.endFrame <= scene.frameCount,
      `${path}.endFrame`,
      'An audio clip must fit within its scene.',
    );
  }
  // Validate both the saved original and every exposure. A mask is a stable
  // Cast reference, so moving members in the library cannot retarget it.
  function checkInk(
    ink: StudioSpriteInk | undefined,
    castId: UUID,
    content: CastContent,
    path: string,
  ) {
    if (!ink || ink.kind === 'blend') return;
    const image = content.kind === 'asset' ? assets.get(content.assetId) : undefined;
    requireValue(
      image && image.mime === 'image/png',
      path,
      'This Ink requires PNG images throughout the sprite and its Score frames.',
    );
    let mask: StudioAssetV1 | undefined;
    if (ink.kind === 'mask') {
      requireValue(
        ink.castId !== castId,
        path + '.castId',
        'Choose a different Cast member as the mask.',
      );
      const source = cast.get(ink.castId)?.content;
      mask = source?.kind === 'asset' ? assets.get(source.assetId) : undefined;
      requireValue(
        mask?.mime === 'image/png',
        path + '.castId',
        'Choose a PNG mask from this Cast.',
      );
    }
    const error = studioInkError(image, ink, mask);
    if (error) requireValue(false, path, error);
  }
  const colorRestrictions = new Map<UUID, string>();
  let totalLoopItems = 0,
    totalLoopAudio = 0;
  for (const [index, item] of [...sprites.values()].entries()) {
    const path = `${projectPath}.sprites.${index}`;
    const member = cast.get(item.castId);
    if (item.bodyId !== undefined && !opaqueBodies) {
      requireValue(
        hasPhysics,
        `${path}.bodyId`,
        'A sprite body reference requires a Studio physics catalog.',
      );
      requireValue(
        bodies?.has(item.bodyId),
        `${path}.bodyId`,
        'Choose a body in this Studio project.',
      );
    }
    requireValue(member, `${path}.castId`, 'Choose a Cast member in this project.');
    requireValue(
      member.content.kind !== 'palette',
      `${path}.castId`,
      'Place palettes on the Palette channel in Score.',
    );
    requireValue(
      item.directToStage === undefined || member.content.kind === 'vector',
      path + '.directToStage',
      'Only vector sprites support Direct to Stage per placement.',
    );
    if (!supportsStudioColorAnimation(member.content)) {
      const message =
        member.content.kind === 'vector'
          ? 'Change color on the vector Cast member.'
          : member.content.kind === 'animatedGif'
            ? 'Animated GIF sprites do not support color overrides.'
            : member.content.kind === 'panorama'
              ? 'Panorama sprites do not support color overrides.'
              : 'Change color on the artwork inside the Film Loop.';
      colorRestrictions.set(item.id, message);
      requireValue(item.color === undefined, path + '.color', message);
    }
    if (member.content.kind === 'filmLoop') {
      const { source } = member.content;
      totalLoopItems += source.sprites.length + source.audioClips.length;
      totalLoopAudio += source.audioClips.length;
      if (totalLoopItems > studioFilmLoopLimits.placements)
        limit(
          path + '.castId',
          'Film Loop placements support up to ' +
            studioFilmLoopLimits.placements +
            ' inner sprites and audio clips in total.',
        );
      if (totalLoopAudio > studioFilmLoopLimits.audioClips)
        limit(
          path + '.castId',
          'Film Loop placements support up to ' +
            studioFilmLoopLimits.audioClips +
            ' inner audio clips in total.',
        );
      requireValue(
        (item.filmLoop?.startFrame ?? 0) < source.scene.frameCount,
        path + '.filmLoop.startFrame',
        'Choose a start frame within this Film Loop.',
      );
    } else
      requireValue(
        item.filmLoop === undefined,
        path + '.filmLoop',
        'Only Film Loop sprites have playback settings.',
      );
    if (member.content.kind === 'panorama') {
      requireValue(!item.trails, path + '.trails', 'Panorama sprites do not support Trails.');
      requireValue(
        !item.transform.quad,
        path + '.transform.quad',
        'A panorama needs a rectangular viewport. Reset its corners.',
      );
    }
    if (member.content.kind === 'animatedGif') {
      requireValue(
        (item.gif?.startFrame ?? 0) < member.content.frames.length,
        path + '.gif.startFrame',
        'Choose a start frame within this animated GIF.',
      );
      requireValue(!item.trails, path + '.trails', 'Animated GIF sprites do not support Trails.');
    } else
      requireValue(
        item.gif === undefined,
        path + '.gif',
        'Only animated GIF sprites have GIF playback settings.',
      );
    if (item.trails)
      requireValue(
        member.content.kind !== 'media',
        path + '.trails',
        'Video sprites do not support Trails.',
      );
    checkInk(item.ink, item.castId, member.content, path + '.ink');
    if (item.matte !== undefined) {
      const { content } = member;
      const asset = content.kind === 'asset' ? assets.get(content.assetId) : undefined;
      requireValue(
        supportsStudioMatte(content, asset),
        `${path}.matte`,
        'Matte requires a shape or PNG image.',
      );
      if (item.matte && asset) {
        const error = studioMatteError(asset);
        if (error) requireValue(false, `${path}.matte`, error);
      }
    }
    if (item.editable !== undefined) {
      requireValue(
        member.content.kind === 'text',
        `${path}.editable`,
        'Only text sprites support playback editing.',
      );
      if (member.content.editable === undefined)
        validateFieldText(member.content.text, `${path}.editable`);
    }
    requireValue(
      mediaByMember.get(item.castId)?.kind !== 'audio',
      `${path}.castId`,
      'Place audio on Score and video on Stage.',
    );
    requireValue(
      (member.content.kind !== 'chartNode' || item.nodeId !== undefined) &&
        (item.nodeId === undefined || !nodeIds || nodeIds.has(item.nodeId)),
      `${path}.nodeId`,
      'Choose a Chart node in this diagram.',
    );
  }
  for (const [index, item] of [...channels.values()].entries())
    requireValue(
      scenes.has(item.sceneId),
      `${projectPath}.channels.${index}.sceneId`,
      'Choose a scene in this project.',
    );

  const byChannel = new Map<string, Interval[]>();
  const bySpriteAndScene = new Map<string, Interval[]>();
  for (const [index, item] of [...spans.values()].entries()) {
    const path = `${projectPath}.spans.${index}`;
    const row = channels.get(item.channelId);
    requireValue(row, `${path}.channelId`, 'Choose a Score channel in this project.');
    const sprite = sprites.get(item.spriteId);
    requireValue(sprite, `${path}.spriteId`, 'Choose a sprite in this project.');
    if (item.castFrames?.length) {
      const base = cast.get(sprite.castId)?.content;
      requireValue(
        base && isStudioCastFrameContent(base),
        path + '.castFrames',
        'Choose a shape or image sprite for a Cast sequence.',
      );
      for (const [i, change] of item.castFrames.entries()) {
        const keyPath = `${path}.castFrames.${i}`;
        const at = keyPath + '.castId';
        for (const key of ['widthScale', 'heightScale'] as const) {
          const ratio = change[key];
          if (ratio === undefined || ratio === 1) continue;
          requireValue(
            !sprite.bodyId,
            keyPath + '.' + key,
            'A physics sprite cannot change size between Cast frames.',
          );
          const size =
            ratio * (key === 'widthScale' ? sprite.transform.widthPx : sprite.transform.heightPx);
          requireValue(
            Number.isFinite(size) && size > 0,
            keyPath + '.' + key,
            'The scaled Cast frame needs a finite, positive size.',
          );
        }
        const content = cast.get(change.castId)?.content;
        requireValue(
          content && isStudioCastFrameContent(content),
          at,
          'Choose a Cast image or shape from this project for each frame.',
        );
        checkInk(sprite.ink, change.castId, content, keyPath);
        if (sprite.matte !== undefined && content.kind === 'asset') {
          const image = assets.get(content.assetId)!;
          requireValue(
            image.mime === 'image/png',
            at,
            'Matte requires shapes or PNG images throughout the sequence.',
          );
          if (sprite.matte) {
            const error = studioMatteError(image);
            if (error) requireValue(false, at, error);
          }
        }
      }
    }
    if (item.sourceOffsetFrames)
      requireValue(
        mediaByMember.get(sprite.castId)?.kind === 'video' ||
          cast.get(sprite.castId)?.content.kind === 'animatedGif' ||
          cast.get(sprite.castId)?.content.kind === 'filmLoop',
        path + '.sourceOffsetFrames',
        'Only video, animated GIF and Film Loop spans can start partway through their source.',
      );
    if (item.mediaVolume !== undefined)
      requireValue(
        mediaByMember.get(sprite.castId)?.kind === 'video',
        `${path}.mediaVolume`,
        'Only a video span has media volume.',
      );
    const scene = scenes.get(row.sceneId)!;
    requireValue(
      item.endFrame <= scene.frameCount,
      `${path}.endFrame`,
      'A span must fit within its scene.',
    );
    addInterval(byChannel, row.id, { span: item, path });
    addInterval(bySpriteAndScene, `${scene.id}:${item.spriteId}`, { span: item, path });
  }
  requireDisjoint(byChannel, 'Spans in one Score channel cannot overlap.');
  requireDisjoint(bySpriteAndScene, 'A sprite cannot occupy overlapping spans in one scene.');
  const tracks = Object.hasOwn(project, 'tracks')
    ? readCollection(project.tracks, 'tracks', track, fields)
    : undefined;
  if (tracks)
    validateKeyframeTracks(
      tracks,
      spans,
      new Set(
        [...sprites.values()]
          .filter(({ bodyId }) => bodyId !== undefined && !opaqueBodies)
          .map(({ id }) => id),
      ),
    );
  if (Object.hasOwn(project, 'propertyBindings'))
    validatePropertyBindingDestinations(
      readCollection(
        project.propertyBindings,
        'propertyBindings',
        validateStudioPropertyBinding,
        fields,
      ),
      sprites,
      spans,
      tracks,
    );
  if (colorRestrictions.size) {
    function checkColor(spriteId: UUID, path: string) {
      const message = colorRestrictions.get(spriteId);
      if (message) requireValue(false, path, message);
    }
    for (const [index, item] of [...(tracks?.values() ?? [])].entries())
      if (item.property === 'color')
        checkColor(
          spans.get(item.spanId)!.spriteId,
          projectPath + '.tracks.' + index + '.property',
        );
    const bindings = (project as unknown as StudioProjectV1).propertyBindings;
    for (const [index, binding] of (bindings ?? []).entries())
      if (binding.target.kind === 'color')
        checkColor(binding.spriteId, projectPath + '.propertyBindings.' + index + '.target');
  }
  return recognized ? (project as unknown as StudioProjectV1) : undefined;
}

function readExtension(graph: Graph): StudioProjectExtension | undefined {
  const property = Object.getOwnPropertyDescriptor(graph.diagram.settings, 'studio');
  if (!property) return;
  requireValue(
    property.enumerable && 'value' in property && record(property.value),
    projectPath,
    'Expected a Studio project object.',
  );
  const value = property.value as Record<string, unknown>;
  try {
    // At most 24 MiB of originals plus base64, authored metadata and portable JSON overhead.
    jsonBytes(value, Object.hasOwn(value, 'mediaAssets') ? 50 * 1024 * 1024 : undefined);
  } catch (error) {
    if (error instanceof VaultCryptoError && error.code === 'LIMIT_EXCEEDED')
      limit(projectPath, 'Studio project exceeds the workspace JSON limits.');
    requireValue(false, projectPath, 'Studio projects must contain portable JSON data.');
  }
  requireValue(
    Object.hasOwn(value, 'schemaVersion'),
    `${projectPath}.schemaVersion`,
    'Provide a Studio schema version.',
  );
  integer(value.schemaVersion, 1, `${projectPath}.schemaVersion`);
  return value as StudioProjectExtension;
}

export function emptyStudioProject(): StudioProjectV1 {
  return {
    schemaVersion: 1,
    assets: [],
    cast: [],
    sprites: [],
    scenes: [],
    channels: [],
    spans: [],
    stageLayerOrder: 'score',
  };
}

/** Read the supported projection of a previously validated graph. */
export function getStudioProject(graph: Graph): StudioProjectV1 | undefined {
  const value = graph.diagram.settings.studio;
  if (!record(value) || value.schemaVersion !== 1) return;
  try {
    return validateStudioProject(value, graph);
  } catch (error) {
    if (!(error instanceof StudioDocumentError)) throw error;
  }
}

export const studioCastOriginalChangedMessage =
  'This Cast original changed. Select the replacement file again.';

export function studioCastOriginalKey(
  studio: StudioProjectExtension | undefined,
  castId: string,
): string | undefined {
  if (studio?.schemaVersion !== 1 || !Array.isArray(studio.cast)) return;
  const member = studio.cast.find((entry) => record(entry) && entry.id === castId);
  const content: unknown = member?.content;
  if (
    record(content) &&
    (content.kind === 'asset' || content.kind === 'media') &&
    typeof content.assetId === 'string'
  )
    return `${content.kind}:${content.assetId}`;
}

export function validateStudioGraph(graph: Graph): void {
  const value = readExtension(graph);
  if (value?.schemaVersion === 1) validateStudioProject(value, graph);
}

/** Remove node-owned actions during a Chart edit and protect separately authored Stage sprites. */
export function reconcileDeletedStudioChartNodes(graph: Graph, previous: Graph): Graph {
  const project = graph.diagram.settings.studio;
  const saved = previous.diagram.settings.studio;
  if (project?.schemaVersion !== 1 || saved?.schemaVersion !== 1 || graph.nodes === previous.nodes)
    return graph;
  const sprites = Array.isArray(project.sprites) ? project.sprites : [];
  const bindings = Array.isArray(project.chartBindings) ? project.chartBindings : [];
  if (!sprites.length && !bindings.length) return graph;

  const nodes = new Set(graph.nodes.map(({ id }) => id));
  const removed = new Map(
    previous.nodes.filter(({ id }) => !nodes.has(id)).map((node) => [node.id, node]),
  );
  if (!removed.size) return graph;

  for (const [index, sprite] of sprites.entries()) {
    if (!record(sprite) || typeof sprite.nodeId !== 'string') continue;
    const node = removed.get(sprite.nodeId);
    if (node)
      throw new StudioDocumentError(
        422,
        'STUDIO_CHART_NODE_IN_USE',
        `${projectPath}.sprites.${index}.nodeId`,
        `“${node.title}” is used on Stage by “${sprite.name}”. Relink or remove its sprites on Stage before deleting this Chart node.`,
      );
  }

  if (!bindings.length || !Array.isArray(saved.chartBindings)) return graph;
  const deletedBindings = new Map(
    saved.chartBindings
      .filter(
        (entry) => record(entry) && typeof entry.nodeId === 'string' && removed.has(entry.nodeId),
      )
      .map((entry) => [entry.id, entry]),
  );
  if (!deletedBindings.size) return graph;
  const retained = bindings.filter((entry) => {
    const binding = record(entry) && deletedBindings.get(entry.id);
    return !binding || (entry !== binding && JSON.stringify(entry) !== JSON.stringify(binding));
  });
  if (retained.length === bindings.length) return graph;
  const studio = { ...project };
  if (retained.length) studio.chartBindings = retained;
  else delete studio.chartBindings;
  return {
    ...graph,
    diagram: { ...graph.diagram, settings: { ...graph.diagram.settings, studio } },
  };
}

export type StudioIdMap = Record<(typeof studioIdentityCollections)[number], Map<UUID, UUID>>;

export function createStudioIdMap(): StudioIdMap {
  return {
    assets: new Map(),
    mediaAssets: new Map(),
    audioClips: new Map(),
    cast: new Map(),
    sprites: new Map(),
    scenes: new Map(),
    channels: new Map(),
    spans: new Map(),
    behaviorInstances: new Map(),
    frameBehaviors: new Map(),
    movieBehaviors: new Map(),
    sceneBehaviors: new Map(),
    castBehaviors: new Map(),
    markers: new Map(),
    cues: new Map(),
    tempoPoints: new Map(),
    palettePoints: new Map(),
    transitionPoints: new Map(),
    chartBindings: new Map(),
    propertyBindings: new Map(),
    explainSteps: new Map(),
    exploreControls: new Map(),
    tracks: new Map(),
    keyframes: new Map(),
    physics: new Map(),
    bodies: new Map(),
    physicsScenarios: new Map(),
    colliders: new Map(),
  };
}

/** Validate before updating references to Chart objects that already received their copied IDs. */
export function readStudioRemapSource(
  graph: Graph,
  remapping: boolean,
  relatedIdsChanged: boolean,
): StudioProjectV1 | undefined {
  const value = readExtension(graph);
  if (value === undefined) return;
  const project =
    value.schemaVersion === 1 ? validateStudioProject(value, graph, !remapping) : undefined;
  if (!project && (remapping || relatedIdsChanged))
    throw new StudioDocumentError(
      409,
      'STUDIO_UNSUPPORTED_VERSION',
      `${projectPath}.schemaVersion`,
      'This Studio version must be preserved without remapping.',
    );
  return remapping ? project : undefined;
}
