import { studioPaletteAt } from './score-palettes';
import { paletteFrame, paletteProject } from './stage-palette';
import { svgPaint } from '../export/svg-native';
import { svgColor } from '../export/vector-svg';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import type { StudioMonitorRate, StudioRunState } from '../simulation/protocol';
import type { StudioSimulationView } from '../simulation/service';
import {
  getStudioProject,
  getStudioStageLayerOrder,
  type StudioProjectV1,
  type StudioStageFrame,
} from './document';
import { projectStudioKeyframes, type StudioSpriteKeyframeProjection } from './keyframes';
import { withRuntimeSprites } from './runtime-sprites';
import { projectStudioMedia } from './media-projection';
import type { StudioPhysicsSnapshot } from './physics-runtime';
import { projectStudioPropertyBindings } from './property-bindings';
import type { StudioScorePosition } from './score-runtime';
import { scoreTransitionOpacity, studioPictureTransition } from './score-transitions';
import type { StudioStageFrameExportSource } from './stage-frame-export';

export interface StudioStageChart {
  diagramName: string;
  nodeTitles: ReadonlyMap<string, string>;
}

export interface StudioStageCollider {
  bodyId: string;
  kind: 'circle' | 'rectangle';
  sensor: boolean;
  centerX: number;
  centerY: number;
  width: number;
  height: number;
  rotationRad: number;
}

export function projectStudioStageCollider(
  project: StudioProjectV1 | undefined,
  physics: StudioPhysicsSnapshot | undefined,
  bodyId: string | undefined,
): StudioStageCollider | undefined {
  if (!project?.physics || !bodyId) return;
  const body = project.bodies?.find(({ id }) => id === bodyId);
  if (!body) return;
  const pose = physics ? physics.bodies.find(({ id }) => id === bodyId)?.pose : body.pose;
  if (!pose) return;
  const { pixelsPerMetre } = project.physics;
  const { collider, collision } = body;
  return {
    bodyId,
    kind: collider.kind,
    sensor: collision?.sensor === true,
    centerX: pixelsPerMetre * pose.xM,
    centerY: -pixelsPerMetre * pose.yM,
    width: pixelsPerMetre * (collider.kind === 'circle' ? 2 * collider.radiusM : collider.widthM),
    height: pixelsPerMetre * (collider.kind === 'circle' ? 2 * collider.radiusM : collider.heightM),
    rotationRad: -pose.rotationRad,
  };
}

export function studioStageLinkedNodeIds(project: StudioProjectV1): Set<string> {
  return new Set(project.sprites.flatMap(({ nodeId }) => (nodeId ? [nodeId] : [])));
}

export function captureStudioStageChart(
  graph: Pick<Graph, 'diagram' | 'nodes'>,
  project: StudioProjectV1,
): StudioStageChart {
  const linkedNodes = studioStageLinkedNodeIds(project);
  const nodeTitles = new Map<string, string>();
  for (const { id, title } of graph.nodes) if (linkedNodes.has(id)) nodeTitles.set(id, title);
  return { diagramName: graph.diagram.name, nodeTitles };
}

export interface StudioChannelVisibility {
  hiddenChannelIds: ReadonlySet<string>;
  soloChannelId?: string;
}

function orderStageLayers(sprites: StudioProjectV1['sprites'], ranks: ReadonlyMap<string, number>) {
  if (ranks.size < 2) return sprites;
  const timed = sprites
    .filter(({ id }) => ranks.has(id))
    .sort((a, b) => ranks.get(a.id)! - ranks.get(b.id)!);
  if (timed.length < 2) return sprites;
  let index = 0;
  // Only interchange the slots occupied by active scheduled sprites.
  const ordered = sprites.map((sprite) => (ranks.has(sprite.id) ? timed[index++] : sprite));
  return ordered.some((sprite, index) => sprite !== sprites[index]) ? ordered : sprites;
}

export function projectStudioStage(
  project: StudioProjectV1,
  pose: ReadonlyMap<string, StudioSpriteKeyframeProjection> | undefined,
  visibility?: StudioChannelVisibility & { sceneId: string },
  layerPosition?: StudioScorePosition,
): StudioProjectV1 {
  // Before scrubbing, show all artwork belonging to the editing scene, including
  // later placements. Frame zero only supplies layer order, not an animation sample.
  const editingScene =
    !pose && project.scenes.length > 1
      ? (layerPosition?.sceneId ?? visibility?.sceneId)
      : undefined;
  const layerPose =
    getStudioStageLayerOrder(project) === 'score'
      ? (pose ?? (layerPosition && projectStudioKeyframes(project, layerPosition, false)))
      : undefined;
  if (!pose && !visibility && !editingScene && !layerPose?.size) return project;

  const currentScene = editingScene ?? visibility?.sceneId;
  const sceneChannels = new Set(
    currentScene
      ? project.channels.filter(({ sceneId }) => sceneId === currentScene).map(({ id }) => id)
      : [],
  );
  const solo = visibility?.soloChannelId;
  const soloChannel = solo && sceneChannels.has(solo) ? solo : undefined;
  const scheduled = new Set<string>();
  const shown = new Map<string, boolean>();
  const channelRanks = layerPose?.size
    ? new Map(project.channels.map(({ id }, index) => [id, index]))
    : undefined;
  const spriteRanks = new Map<string, number>();

  for (const { id, spriteId, channelId } of project.spans) {
    if (channelRanks && layerPose?.get(spriteId)?.spanId === id) {
      const rank = channelRanks.get(channelId);
      if (rank !== undefined) spriteRanks.set(spriteId, rank);
    }
    if (pose || editingScene) scheduled.add(spriteId);
    if (!sceneChannels.has(channelId) || (pose && pose.get(spriteId)?.spanId !== id)) continue;
    const visible = soloChannel
      ? channelId === soloChannel
      : !visibility?.hiddenChannelIds.has(channelId);
    // At rest a sprite may be scheduled on more than one channel in this scene.
    shown.set(spriteId, visible || shown.get(spriteId) === true);
  }

  // Hide and solo remove artwork from the layer order without moving the remaining layers.
  const ordered = orderStageLayers(project.sprites, spriteRanks);
  const sprites = ordered.filter(({ id }) => {
    if (scheduled.has(id) && !(pose ? pose.has(id) : shown.has(id))) return false;
    return soloChannel ? shown.get(id) === true : shown.get(id) !== false;
  });
  let projected = ordered !== project.sprites || sprites.length !== project.sprites.length;
  if (pose) {
    for (const [index, sprite] of sprites.entries()) {
      const castId = pose.get(sprite.id)?.castId;
      if (castId && castId !== sprite.castId) {
        sprites[index] = { ...sprite, castId };
        projected = true;
      }
    }
  }
  return projected ? { ...project, sprites } : project;
}

/** Sample only the authored placements at the source. Never execute scripts,
 * inherit the destination's puppets or follow another transition backwards. */
export function projectStudioPictureTransition(
  project: StudioProjectV1 | undefined,
  position: StudioScorePosition | undefined,
  animationsEnabled = true,
  visibility?: StudioChannelVisibility & { sceneId: string },
) {
  const sample = studioPictureTransition(project, position);
  if (!project || !sample) return;
  const { from } = sample;
  if (!from) return { sample };
  const animation = projectStudioKeyframes(project, from, animationsEnabled);
  const palette = studioPaletteAt(project, from);
  return {
    sample,
    outgoing: {
      palette,
      project: paletteProject(
        projectStudioStage(
          project,
          animation,
          visibility?.sceneId === from.sceneId ? visibility : undefined,
          from,
        ),
        palette,
        animation,
      ),
      animation,
      media: projectStudioMedia(project, { position: from, preview: true }).videos,
    },
  };
}

export type StudioPictureTransition = NonNullable<
  ReturnType<typeof projectStudioPictureTransition>
>;

export function projectStudioStageEffects(
  project: StudioProjectV1 | undefined,
  {
    position,
    live,
    monitorRate,
    preview,
    recording,
    animationsEnabled = true,
  }: {
    position?: StudioScorePosition;
    live?: StudioRunState;
    monitorRate?: StudioMonitorRate;
    preview: boolean;
    animationsEnabled?: boolean;
    recording?: { position: StudioScorePosition; project?: StudioProjectV1 };
  },
) {
  const media = projectStudioMedia(project, { position, state: live, preview, monitorRate });
  const bindings = projectStudioPropertyBindings(
    project?.propertyBindings,
    live?.model,
    live?.physics,
  );
  return {
    media,
    bindings,
    boundProperties: recording ? undefined : bindings.sprites,
    videos: recording
      ? projectStudioMedia(recording.project, { position: recording.position, preview: true })
          .videos
      : media.videos,
    palette: recording
      ? undefined
      : studioPaletteAt(
          project,
          position,
          !preview && !live?.preview && live?.score.paletteWait
            ? { ...live.score.paletteWait, tick: live.tick }
            : undefined,
        ),
    transitionOpacity: recording ? 1 : scoreTransitionOpacity(project, position),
    transition: recording
      ? undefined
      : projectStudioPictureTransition(project, position, animationsEnabled),
    trails: preview || recording || !animationsEnabled ? undefined : live?.trails,
    gifFrames: preview || recording ? undefined : live?.score.gifFrames,
    behavior: preview || recording ? undefined : live?.behaviors,
    physics: preview || recording ? undefined : live?.physics,
  };
}

export function captureStudioStageTheme(source?: HTMLElement) {
  const element =
    source ?? (typeof document === 'undefined' ? undefined : document.documentElement);
  const style = element && getComputedStyle(element);
  const fontSize = parseFloat(style?.fontSize ?? '') || 14;
  const fontWeight = Number(style?.fontWeight) || 400;
  const lineHeight = parseFloat(style?.lineHeight ?? '') || fontSize * 1.5;
  const color = (property: string, fallback: string) =>
    svgPaint(svgColor(style?.getPropertyValue(property).trim() ?? ''), fallback);
  return {
    fontSize,
    fontWeight,
    lineHeight,
    fill: color('--surface', '#ffffff'),
    border: color('--border', '#d2d7de'),
    text: color('--text', '#22252a'),
    buttonFill: color('--accent-bg', '#e7f0e9'),
    buttonBorder: color('--accent', '#23664d'),
  };
}

export function captureStudioStageFrameExport(
  project: StudioProjectV1,
  {
    frame,
    chart,
    animation,
    layerPosition,
    panoramaViews,
    effects,
    themeSource,
  }: {
    frame: StudioStageFrame;
    chart: StudioStageChart;
    animation?: ReadonlyMap<string, StudioSpriteKeyframeProjection>;
    layerPosition?: StudioScorePosition;
    panoramaViews?: StudioStageFrameExportSource['panoramaViews'];
    effects: ReturnType<typeof projectStudioStageEffects>;
    themeSource?: HTMLElement;
  },
): StudioStageFrameExportSource {
  const theme = captureStudioStageTheme(themeSource);
  const transition = effects.transition;
  const palette = effects.palette;
  return {
    palette,
    frame: paletteFrame(frame, palette),
    chart,
    panoramaViews: effects.behavior?.panoramas?.length
      ? new Map(effects.behavior.panoramas.map((camera) => [camera.spriteId, camera]))
      : panoramaViews,
    project: paletteProject(
      withRuntimeSprites(
        projectStudioStage(project, animation, undefined, layerPosition),
        effects.behavior?.runtimeSprites,
        effects.behavior?.runtimeBitmaps,
        effects.behavior?.runtimeVectors,
        effects.behavior?.directToStage,
        effects.behavior?.spriteDirectToStage,
        effects.gifFrames,
      ),
      palette,
      animation,
    ),
    animation,
    boundProperties: effects.boundProperties,
    media: effects.videos,
    transitionOpacity: effects.transitionOpacity,
    ...(transition && {
      transition: {
        sample: transition.sample,
        outgoing: transition.outgoing && {
          ...transition.outgoing,
          frame: paletteFrame(frame, transition.outgoing.palette),
          chart,
          theme,
        },
      },
    }),
    trails: effects.trails,
    positionOverrides: effects.behavior?.spritePosition,
    opacityOverrides: effects.behavior?.spriteOpacity,
    colorOverrides: effects.behavior?.spriteColor,
    drawings: effects.behavior?.drawings,
    spriteHighlights: effects.behavior?.spriteHighlights,
    physics: effects.physics,
    theme,
  };
}

/** Freeze the authorized saved Stage or run snapshot before the renderer awaits asset decoding. */
export function stageFrameExportAt(
  graph: Graph,
  source:
    | { kind: 'saved'; position?: StudioScorePosition }
    | { kind: 'run'; run: StudioSimulationView },
  animationsEnabled = true,
): StudioStageFrameExportSource {
  const run = source.kind === 'run' ? source.run : undefined;
  const live = run?.state;
  if (run && (!live || run.error))
    throw new StorageError(409, 'The Studio run has no published Stage frame to export.');

  const project = run ? run.project : getStudioProject(graph);
  if (!project?.stageFrame)
    throw new StorageError(422, 'Create a Stage frame before exporting it.');

  let position: StudioScorePosition | undefined;
  if (source.kind === 'saved') {
    const saved = source.position;
    const valid = saved
      ? Number.isSafeInteger(saved.frame) &&
        saved.frame >= 0 &&
        project.scenes.some(
          ({ id, frameCount }) => id === saved.sceneId && saved.frame < frameCount,
        )
      : project.scenes.length === 0;
    if (!valid) throw new StorageError(422, 'Choose a frame within an existing Studio scene.');
    position = saved;
  } else if (project.scenes.length) {
    position = live?.preview?.position ?? live?.score.position;
  }

  return captureStudioStageFrameExport(project, {
    frame: project.stageFrame,
    chart: run?.stageChart ?? captureStudioStageChart(graph, project),
    animation:
      position &&
      projectStudioKeyframes(
        project,
        position,
        animationsEnabled,
        live?.preview ? undefined : live?.behaviors?.puppetChannels,
        !!live?.score.started && !live.preview,
        live?.preview ? undefined : live?.score.gifFrames,
      ),
    effects: projectStudioStageEffects(project, {
      position,
      live,
      preview: !!live?.preview,
      animationsEnabled,
    }),
  });
}
