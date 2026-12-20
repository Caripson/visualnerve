import { paletteColor, type StudioPaletteMap } from './score-palettes';
import {
  assertExportActive,
  checkExportActive,
  waitForExport,
  type ExportGuard,
} from '../export/guard';
import { attrs, SVG_FONT, svgPaint, SvgTextLayout, SvgWriter, xml } from '../export/svg-native';
import { svgColor } from '../export/vector-svg';
import { studioTextRanges, type StudioTextRun } from '../behaviors/text-runs';
import type { StudioDrawing, StudioSpriteHighlight } from './behavior-runtime';
import { isStudioDirectToStage } from './direct-to-stage';
import { runtimeSpriteContent, runtimeSpritePng } from './runtime-sprites';
import {
  studioTransitionLayers,
  type StudioTransitionLayer,
  type StudioTransitionSample,
} from './score-transitions';
import { matteClipPath, studioMattePath } from './sprite-matte';
import { inkTintMatrix, studioInkArtwork } from './sprite-ink-artwork';
import { isStudioBackdropInk } from './ink-modes';
import { studioTrailSlots, trailLayerId, type StudioTrailLayer } from './sprite-trails';
import { liveTrailRaster } from './trail-raster';
import {
  renderInkStack,
  type StageInkLayer,
  type InkEntry,
  type InkWindow,
} from './stage-ink-raster';
import { spriteCorners } from './sprite-quad';
import {
  quadAffineMatrix,
  tiledStageQuad,
  type StageQuadArtwork,
  stageQuadPlacement,
  filmQuadPlacement,
} from './stage-quad-export';
import { studioDrawingShape } from './stage-drawing';
import { filmLoopLayout, projectStudioFilmLoop } from './film-loop-projection';
import { studioVectorDrawing } from './vector-artwork';
import {
  studioStageFrameMaxPixels,
  type CastContent,
  type CastMember,
  type SpriteInstance,
  type SpriteQuad,
  type StudioAssetV1,
  type StudioProjectV1,
  type StudioStageFrame,
  type StudioTextStyle,
  type StudioVector,
} from './document';
import type { StudioSpriteKeyframeProjection } from './keyframes';
import { studioMediaBlob, studioMediaLimits, type StudioMediaAssetV1 } from './media-definition';
import type { StudioMediaPlayback } from './media-projection';
import { videoCaptionLayout } from './video-caption';
import type { StudioPhysicsSnapshot } from './physics-runtime';
import type { StudioBoundSpriteProperties } from './property-bindings';
import {
  projectStudioSpriteProperties,
  type StudioRenderedSpriteProperties,
  type StudioSpriteColorOverride,
  type StudioSpriteOpacityOverride,
  type StudioSpritePositionOverride,
} from './sprite-properties';
import {
  stageButtonFontWeight,
  stageSpriteHighlightStrokePx,
  stageSpriteIntersectsFrame,
  stageSpriteMatrix,
  stageSpritePaint,
} from './stage-sprite-rendering';
import type { captureStudioStageTheme, StudioStageChart } from './stage-projection';

export type { StageInkLayer } from './stage-ink-raster';

export interface StudioStageFrameExportSource {
  palette?: StudioPaletteMap;
  panoramaViews?: ReadonlyMap<string, import('./panorama').PanoramaView>;
  /** Optional top-left world coordinate of a live editing viewport. */
  origin?: { x: number; y: number };
  trails?: readonly StudioTrailLayer[];
  drawings?: readonly StudioDrawing[];
  frame: StudioStageFrame;
  /** Stage projection whose sprites have already been filtered to the displayed frame. */
  project: StudioProjectV1;
  chart: StudioStageChart;
  theme: ReturnType<typeof captureStudioStageTheme>;
  animation?: ReadonlyMap<string, StudioSpriteKeyframeProjection>;
  boundProperties?: ReadonlyMap<string, StudioBoundSpriteProperties>;
  media?: ReadonlyMap<string, StudioMediaPlayback>;
  positionOverrides?: readonly StudioSpritePositionOverride[];
  opacityOverrides?: readonly StudioSpriteOpacityOverride[];
  colorOverrides?: readonly StudioSpriteColorOverride[];
  spriteHighlights?: readonly StudioSpriteHighlight[];
  transitionOpacity?: number;
  transition?: { sample: StudioTransitionSample; outgoing?: StudioStageFrameExportSource };
  physics?: StudioPhysicsSnapshot;
}

function frameSize(frame: StudioStageFrame) {
  const { widthPx: width, heightPx: height, background } = frame;
  if (
    [width, height].some(
      (value) => !Number.isSafeInteger(value) || value < 1 || value > studioStageFrameMaxPixels,
    )
  )
    throw new Error('Invalid Stage frame dimensions.');
  if (background !== 'transparent' && !/^#[\da-f]{6}$/i.test(background))
    throw new Error('Invalid Stage frame background.');
  return { width, height, background };
}

function embeddedAsset(asset: Pick<StudioAssetV1, 'mime' | 'data'>): string {
  if (
    !['image/png', 'image/jpeg', 'image/webp'].includes(asset.mime) ||
    !/^[a-z\d+/]+={0,2}$/i.test(asset.data)
  )
    throw new Error('The Stage contains an unsupported raster asset.');
  return `data:${asset.mime};base64,${asset.data}`;
}

function spriteArtwork(
  sprite: SpriteInstance,
  content: CastContent,
  rendered: Pick<StudioRenderedSpriteProperties, 'transform' | 'scale' | 'opacity' | 'color'>,
  pose?: Pick<StudioSpriteKeyframeProjection, 'spanId' | 'filmFrame'>,
  place?: ReturnType<typeof filmQuadPlacement>['place'],
) {
  const { transform: bounds, scale, opacity } = rendered;
  const { xPx, yPx, widthPx: w, heightPx: h, rotationRad } = bounds;
  const cx = xPx + w / 2;
  const cy = yPx + h / 2;
  // SVG has no portable projective transform. Only a genuine perspective
  // needs special handling, since any parallelogram is still affine.
  const corners = spriteCorners(bounds, scale);
  const projection = place || bounds.quad ? (place ?? stageQuadPlacement)(corners) : undefined;
  let transform: string | undefined;
  if (projection) {
    transform = quadAffineMatrix(projection, w, h);
  } else {
    const axes =
      stageSpriteMatrix(bounds, scale) ??
      `rotate(${((rotationRad % (2 * Math.PI)) * 180) / Math.PI}) scale(${scale})`;
    transform = `translate(${cx} ${cy}) ${axes} translate(${-w / 2} ${-h / 2})`;
  }
  return {
    sprite,
    content,
    spanId: pose?.spanId ?? '',
    filmFrame: pose?.filmFrame ?? sprite.filmLoop?.startFrame ?? 0,
    w,
    h,
    opacity,
    transform,
    corners: projection?.corners ?? corners,
    placement: projection,
    perspective: transform ? undefined : projection,
    color: svgPaint(rendered.color, ''),
  };
}

function* visibleArtwork(
  source: StudioStageFrameExportSource,
  casts: ReadonlyMap<string, CastMember> = new Map(
    source.project.cast.map((member) => [member.id, member]),
  ),
) {
  const { project, animation, positionOverrides, opacityOverrides, colorOverrides, physics } =
    source;
  const bodies = new Map(project.bodies?.map((body) => [body.id, body]));
  const liveBodies = new Map(physics?.bodies.map((body) => [body.id, body]));
  const behaviorPosition = new Map(positionOverrides?.map((change) => [change.spriteId, change]));
  const behaviorOpacity = new Map(opacityOverrides?.map((change) => [change.spriteId, change]));
  const behaviorColor = new Map(colorOverrides?.map((change) => [change.spriteId, change]));
  for (const sprite of project.sprites) {
    const member = casts.get(sprite.castId);
    if (!member) continue;
    const body = sprite.bodyId ? bodies.get(sprite.bodyId) : undefined;
    const bodyPose = body && liveBodies.get(body.id)?.pose;
    const pose = animation?.get(sprite.id);
    const rendered = projectStudioSpriteProperties(sprite, member.content, {
      animation: pose,
      palette: source.palette,
      binding: source.boundProperties?.get(sprite.id),
      body,
      physics: physics ? { bodyPose, pixelsPerMetre: project.physics?.pixelsPerMetre } : undefined,
      positionOverride: behaviorPosition.get(sprite.id),
      opacityOverride: behaviorOpacity.get(sprite.id),
      colorOverride: behaviorColor.get(sprite.id),
    });
    if (!rendered) continue;
    const { transform: bounds, scale, opacity } = rendered;
    if (source.origin) {
      bounds.xPx -= source.origin.x;
      bounds.yPx -= source.origin.y;
    }
    if (opacity <= 0 || !stageSpriteIntersectsFrame(source.frame, bounds, scale)) continue;

    yield spriteArtwork(
      sprite,
      runtimeSpriteContent(sprite, member.content, pose?.gifFrame),
      rendered,
      pose,
    );
  }
}

// Insert a history at its Score slot before dropping off-screen or invisible
// sprites. The same order drives backdrop sampling and the final SVG.
function* stageArtwork(
  source: StudioStageFrameExportSource,
  casts: ReadonlyMap<string, CastMember> = new Map(source.project.cast.map((m) => [m.id, m])),
  direct?: Artwork[],
): Generator<Artwork | StudioTrailLayer> {
  // The ink backdrop contains only composited artwork. Save direct members
  // for the final pass, after script drawings and before focus highlights.
  function* composited() {
    for (const item of visibleArtwork(source, casts)) {
      const member = casts.get(item.sprite.castId);
      if (member && isStudioDirectToStage(member.content, item.sprite)) direct?.push(item);
      else yield item;
    }
  }
  if (!source.trails?.length) {
    yield* composited();
    return;
  }
  const slots = studioTrailSlots(source.project.sprites, source.trails);
  const visible = new Map(Array.from(composited(), (a) => [a.sprite.id, a]));
  for (const { id } of source.project.sprites) {
    yield* slots.get(id) ?? [];
    const artwork = visible.get(id);
    if (artwork) yield artwork;
  }
  yield* slots.get(undefined) ?? [];
}

/** Keep an entire word together when a style boundary falls in the middle.
 * The line height follows the largest font used on that line. */
function styledLines(
  text: string,
  runs: readonly StudioTextRun[],
  width: number,
  fontSize: number,
  measure: (label: string, run: StudioTextRun) => number,
) {
  const ranges = studioTextRanges(runs, 0, text.length);
  const line = () => ({
    height: fontSize * 1.5,
    parts: [] as { text: string; run: StudioTextRun }[],
  });
  let current = line();
  const lines = [current];
  let used = 0;
  const next = () => {
    current = line();
    lines.push(current);
    used = 0;
  };
  const append = (part: string, run: StudioTextRun, size: number) => {
    const last = current.parts.at(-1);
    if (last?.run === run) last.text += part;
    else current.parts.push({ text: part, run });
    current.height = Math.max(current.height, (run.fontSizePx ?? fontSize) * 1.5);
    used += size;
  };
  let index = 0;
  for (const token of text.matchAll(/\n|[^\S\n]+|\S+/gu)) {
    if (token[0] === '\n') {
      next();
      continue;
    }
    const parts = [];
    let wordWidth = 0;
    const end = token.index + token[0].length;
    for (let at = token.index; at < end; ) {
      while (ranges[index].end <= at) index++;
      const run = ranges[index];
      const part = text.slice(at, Math.min(end, run.end));
      const size = measure(part, run);
      parts.push({ part, run, size });
      wordWidth += size;
      at += part.length;
    }
    const space = /\s/u.test(token[0][0]);
    if (!space && used && used + wordWidth > width) next();
    for (const { part, run, size } of parts) {
      if (space || used + size <= width) append(part, run, size);
      else {
        // A single unbroken identifier can be wider than the sprite. Never
        // slice a surrogate pair or drop the remainder of an oversized word.
        for (const character of part) {
          const unit = measure(character, run);
          if (used && used + unit > width) next();
          append(character, run, unit);
        }
      }
    }
  }
  return lines;
}

/** Snapshot the authored frame in world units. The editor camera and its controls are never sampled. */
export function studioStageFrameSVG(
  source: StudioStageFrameExportSource,
  rasterFrames?: ReadonlyMap<string, string>,
  outgoingRasterFrames?: ReadonlyMap<string, string>,
): string {
  const frame = frameComposition(source);
  for (const [picture, pose] of frame.pictures) {
    if (needsInk(pose))
      throw new Error('Backdrop Ink and Trails need the asynchronous Stage renderer.');
    const stills = picture === 'outgoing' ? outgoingRasterFrames : rasterFrames;
    const snapshot = stageFrameLayers('snapshot', pose, frame.resources, stills);
    let layer = snapshot.next();
    while (!layer.done) layer = snapshot.next(tiledStageQuad(layer.value));
    frame.add(picture, layer.value);
  }
  return frame.finish();
}

function frameResources() {
  const embedded = new Map<string, string>();
  const mattes = new Map<string, string>();
  const vectors = new Map<StudioVector, { id: string; viewBox: string }>();
  const tints = new Map<string, string>();
  const defs = new SvgWriter();

  const assetReference = (key: string, href: () => string) => {
    const saved = embedded.get(key);
    if (saved) return saved;
    const id = `asset-${embedded.size}`;
    embedded.set(key, id);
    defs.add(
      `<image ${attrs({ id, width: 1, height: 1, preserveAspectRatio: 'none', href: href() })}/>`,
    );
    return id;
  };

  const tintReference = (color: string, ink = false) => {
    const key = ink ? 'ink:' + color : color;
    const saved = tints.get(key);
    if (saved) return saved;
    const id = `tint-${tints.size}`;
    tints.set(key, id);
    defs.add(
      `<filter ${attrs({ id, x: 0, y: 0, width: 1, height: 1, 'color-interpolation-filters': 'sRGB' })}>`,
    );
    if (ink) defs.add(`<feColorMatrix type="matrix" values="${inkTintMatrix(color)}"/></filter>`);
    else
      defs.add(
        `<feFlood ${attrs({ 'flood-color': color, result: 'tint' })}/><feComposite in="tint" in2="SourceAlpha" operator="in" result="masked"/><feBlend in="masked" in2="SourceGraphic" mode="multiply"/></filter>`,
      );
    return id;
  };

  // Reuse the same source geometry at every placement size, including Film
  // Loop layers. IDs are local to this SVG, not authored Cast identifiers.
  const vectorReference = (content: StudioVector) => {
    const saved = vectors.get(content);
    if (saved) return saved;
    const id = `vector-${vectors.size}`;
    const { viewBox, gradient, stroke, strokeWidth, paths } = studioVectorDrawing(
      content,
      id + '-paint',
    );
    if (gradient) {
      defs.add(
        `<${gradient.tag} ${attrs({ id: gradient.id, gradientUnits: 'userSpaceOnUse', ...gradient.coords })}>`,
      );
      for (const { offset, color } of gradient.stops)
        defs.add(`<stop ${attrs({ offset, 'stop-color': svgPaint(color, 'none') })}/>`);
      defs.add(`</${gradient.tag}>`);
    }
    defs.add(
      `<g ${attrs({ id, stroke: svgPaint(stroke, 'none'), 'stroke-width': strokeWidth, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })}>`,
    );
    for (const { d, fill, fillRule } of paths)
      defs.add(
        `<path ${attrs({ d, fill: gradient && fillRule ? fill : svgPaint(fill, 'none'), 'fill-rule': fillRule })}/>`,
      );
    defs.add('</g>');
    const vector = { id, viewBox };
    vectors.set(content, vector);
    return vector;
  };

  return { defs, mattes, assetReference, vectorReference, tintReference, quadId: 0 };
}

// Each pose has its own video times and Ink backdrop. Share just the SVG
// resources and ID space, and draw the background once behind both pictures.
function frameComposition(source: StudioStageFrameExportSource) {
  const { width, height, background } = frameSize(source.frame);
  const resources = frameResources();
  const layers =
    source.transition &&
    studioTransitionLayers(source.transition.sample, source.frame).filter(
      (layer) => layer.opacity > 0 && layer.clip,
    );
  type Picture = StudioTransitionLayer['picture'];
  const pictures = new Map<Picture, StudioStageFrameExportSource>();
  if (!layers || layers.some((layer) => layer.picture === 'incoming'))
    pictures.set('incoming', source);
  if (source.transition?.outgoing && layers?.some((layer) => layer.picture === 'outgoing')) {
    frameSize(source.transition.outgoing.frame);
    pictures.set('outgoing', source.transition.outgoing);
  }

  const art = new SvgWriter();
  function add(picture: Picture, markup: string) {
    if (!layers) art.add(markup);
    else resources.defs.add(`<g id="${picture}">${markup}</g>`);
  }
  function finish() {
    if (layers) {
      // Isolate additive dissolves so only the two weighted foregrounds mix.
      // A partial transition can use the incoming picture twice, with a
      // stationary copy outside the region and a translated copy inside.
      art.add('<g style="isolation:isolate">');
      for (const [i, layer] of layers.entries()) {
        const { picture, clip, dx, dy, opacity, additive } = layer;
        if (!pictures.has(picture)) continue;
        const id = `transition-${i}`;
        resources.defs.add(
          `<clipPath id="${id}"><path ${attrs({ d: clip, 'clip-rule': 'evenodd' })}/></clipPath>`,
        );
        art.add(
          `<g ${attrs({ 'clip-path': `url(#${id})`, opacity, style: additive ? 'mix-blend-mode:plus-lighter' : undefined })}>`,
        );
        art.add(
          `<use ${attrs({ href: `#${picture}`, transform: dx || dy ? `translate(${dx} ${dy})` : undefined })}/></g>`,
        );
      }
      art.add('</g>');
    }
    const svg = new SvgWriter();
    svg.add(
      `<svg ${attrs({ xmlns: 'http://www.w3.org/2000/svg', width, height, viewBox: `0 0 ${width} ${height}`, overflow: 'hidden' })}>`,
    );
    svg.add(`<defs><clipPath id="frame"><rect ${attrs({ width, height })}/></clipPath>`);
    svg.add(resources.defs.finish());
    svg.add('</defs><g clip-path="url(#frame)">');
    if (background !== 'transparent')
      svg.add(`<rect ${attrs({ width, height, fill: background })}/>`);
    svg.add(art.finish());
    svg.add('</g></svg>');
    return svg.finish();
  }
  return { resources, pictures, add, finish };
}

type Artwork = ReturnType<typeof spriteArtwork>;
interface InkBatch {
  layers: Artwork[];
  bounds: InkWindow;
}

// Normal layers below an Ink sprite pass through this same renderer in
// order. During that pass omit transitions, overlays and the frame color.
function* stageFrameLayers(
  mode: 'snapshot' | 'download',
  source: StudioStageFrameExportSource,
  shared: ReturnType<typeof frameResources>,
  rasterFrames?: ReadonlyMap<string, string>,
  inkLayers?: ReadonlyMap<string, StageInkLayer>,
  batch?: InkBatch,
): Generator<StageQuadArtwork, string, string> {
  const { chart, project, theme, transitionOpacity = 1 } = source;
  const assets = new Map(project.assets.map((asset) => [asset.id, asset]));
  const casts = new Map(project.cast.map((member) => [member.id, member]));
  const mediaAssets = new Map(project.mediaAssets?.map((asset) => [asset.id, asset]));
  const { nodeTitles } = chart;
  const art = new SvgWriter();
  const outlines = new SvgWriter();
  const highlights = new Map(source.spriteHighlights?.map((change) => [change.spriteId, change]));
  let textContext: CanvasRenderingContext2D | null | undefined;
  const textLayouts = new Map<string, SvgTextLayout>();

  const drawText = (
    art: SvgWriter,
    text: string,
    w: number,
    h: number,
    style?: StudioTextStyle,
    button = false,
    runs?: readonly StudioTextRun[],
  ) => {
    const inset = 9;
    const textWidth = w - inset * 2;
    if (textWidth <= 0 || !text.trim()) return;
    const fontSize = style?.fontSizePx ?? theme.fontSize;
    const fontWeight =
      style?.fontWeight === 'bold'
        ? 700
        : style?.fontWeight === 'normal'
          ? 400
          : button
            ? stageButtonFontWeight
            : theme.fontWeight;
    const fontStyle = style?.fontStyle ?? 'normal';
    const lineHeight = style || button ? fontSize * 1.5 : theme.lineHeight;
    const align = style?.textAlign ?? 'center';
    const x = align === 'left' ? inset : align === 'right' ? w - inset : w / 2;
    const anchor = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle';
    const measure = (text: string, size: number, weight: number, slant = fontStyle) => {
      if (textContext === undefined)
        textContext =
          typeof document === 'undefined'
            ? null
            : document.createElement('canvas').getContext('2d');
      if (!textContext) return Array.from(text).length * size * 0.6;
      textContext.font = `${slant} ${weight} ${size}px ${SVG_FONT}`;
      return textContext.measureText(text).width;
    };
    const fill = svgPaint(style?.color, theme.text);
    art.add(
      `<text ${attrs({ x, 'font-size': fontSize, 'font-weight': fontWeight, 'font-style': style?.fontStyle, 'font-family': SVG_FONT, fill, 'text-anchor': anchor, 'dominant-baseline': 'central', 'xml:space': runs ? 'preserve' : undefined })}>`,
    );
    if (runs?.length) {
      const lines = styledLines(text, runs, textWidth, fontSize, (label, run) =>
        measure(
          label,
          run.fontSizePx ?? fontSize,
          run.fontWeight === 'bold' ? 700 : run.fontWeight === 'normal' ? 400 : fontWeight,
          run.fontStyle,
        ),
      );
      let y = (h - lines.reduce((total, line) => total + line.height, 0)) / 2;
      for (const { height, parts } of lines) {
        art.add(`<tspan ${attrs({ x, y: y + height / 2 })}>`);
        for (const { text: label, run } of parts) {
          const marks = attrs({
            'font-size': run.fontSizePx,
            'font-weight': run.fontWeight,
            'font-style': run.fontStyle,
            'text-decoration': run.link ? 'underline' : undefined,
            fill: run.color && svgPaint(run.color, fill),
          });
          art.add(marks ? `<tspan ${marks}>${xml(label)}</tspan>` : xml(label));
        }
        art.add('</tspan>');
        y += height;
      }
      art.add('</text>');
      return;
    }
    let layout = textLayouts.get(fontStyle);
    if (!layout) {
      layout = new SvgTextLayout({ measure: (text, size, weight) => measure(text, size, weight) });
      textLayouts.set(fontStyle, layout);
    }
    const lines = layout.wrap(
      text.replace(/[\t\n\f\r ]+/g, ' ').trim(),
      textWidth,
      fontSize,
      fontWeight,
    );
    const top = (h - (lines.length - 1) * lineHeight) / 2;
    for (const [index, line] of lines.entries()) {
      const y = top + index * lineHeight;
      art.add(`<tspan ${attrs({ x, y })}>${xml(line)}</tspan>`);
    }
    art.add('</text>');
  };

  function* drawArtwork(
    output: SvgWriter,
    {
      sprite,
      content,
      filmFrame,
      w,
      h,
      opacity,
      transform,
      corners,
      perspective,
      color,
    }: ReturnType<typeof spriteArtwork>,
  ): Generator<StageQuadArtwork, void, string> {
    if (
      content.kind === 'filmLoop' &&
      corners &&
      (perspective || content.source.sprites.some((s) => s.transform.quad))
    ) {
      const film = projectStudioFilmLoop(content, filmFrame, w, h, casts, source.palette);
      const { clip, place } = filmQuadPlacement(corners, w, h, film, content.bounds);
      const clipId = 'film-clip-' + shared.quadId++;
      shared.defs.add(
        `<clipPath id="${clipId}"><polygon points="${clip.map((p) => p.x + ',' + p.y).join(' ')}"/></clipPath>`,
      );
      output.add(`<g ${attrs({ opacity, 'clip-path': 'url(#' + clipId + ')' })}>`);
      for (const layer of film.layers) {
        yield* drawArtwork(
          output,
          spriteArtwork(layer.sprite, layer.member.content, layer.rendered, undefined, place),
        );
      }
      output.add('</g>');
      return;
    }
    const art = perspective ? new SvgWriter() : output;
    // A projected download decodes a temporary, self-contained sprite.
    // Avoid copying unrelated assets into it or unused originals into the result.
    const { defs, mattes, assetReference, tintReference, vectorReference } =
      perspective && mode === 'download' ? frameResources() : shared;
    let raster: string | undefined;
    let matte: string | undefined;
    let ink: ReturnType<typeof studioInkArtwork>;
    const png = runtimeSpritePng(sprite);
    if (png) {
      raster = assetReference('bitmap-' + sprite.castId, () =>
        embeddedAsset({ mime: 'image/png', data: png }),
      );
    } else if (content.kind === 'asset') {
      const asset = assets.get(content.assetId);
      if (!asset) throw new Error('A visible Stage image is missing.');
      ink = studioInkArtwork(sprite, asset, casts, assets);
      raster = ink
        ? assetReference('ink:' + asset.id + JSON.stringify(sprite.ink), () =>
            embeddedAsset({ mime: 'image/png', data: ink!.png }),
          )
        : assetReference(asset.id, () => embeddedAsset(asset));
      if (sprite.matte || ink?.outline) {
        const key = `${raster}/${w}/${h}`;
        matte = mattes.get(key);
        if (!matte) {
          matte = `matte-${mattes.size}`;
          mattes.set(key, matte);
          defs.add(
            `<clipPath id="${matte}"><path ${attrs({ d: ink?.outline ? matteClipPath(ink.outline, w, h) : studioMattePath(asset, w, h) })}/></clipPath>`,
          );
        }
      }
    } else if (content.kind === 'panorama' || content.kind === 'media') {
      if (transitionOpacity <= 0) return;
      if (content.kind === 'media') {
        const asset = mediaAssets.get(content.assetId);
        if (!asset) throw new Error('A visible Stage video is missing.');
        if (asset.kind === 'audio') return;
      }
      const png = rasterFrames?.get(sprite.id);
      if (!png || !/^data:image\/png;base64,[a-z\d+/]+={0,2}$/i.test(png))
        throw new Error(
          content.kind === 'panorama'
            ? 'A visible Stage panorama has no decoded frame.'
            : 'A visible Stage video has no decoded frame.',
        );
      raster = assetReference(png, () => png);
    }

    const vector = content.kind === 'vector' ? vectorReference(content) : undefined;
    art.add(
      `<g ${attrs({ transform, opacity: perspective ? undefined : opacity, 'clip-path': matte && `url(#${matte})` })}><svg ${attrs({ width: w, height: h, overflow: 'hidden', viewBox: vector?.viewBox, preserveAspectRatio: vector && 'none' })}>`,
    );
    if (vector) {
      art.add(`<use href="#${vector.id}"/>`);
    } else if (raster) {
      const filter = color ? `url(#${tintReference(color, !!ink)})` : undefined;
      const caption = content.kind === 'media' && source.media?.get(sprite.id)?.caption;
      // Tint the picture and its caption together, just as on Stage.
      if (caption && filter) art.add(`<g ${attrs({ filter })}>`);
      art.add(
        `<use ${attrs({ href: `#${raster}`, transform: `scale(${w} ${h})`, filter: caption ? undefined : filter, 'image-rendering': (matte || png) && 'pixelated' })}/>`,
      );
      if (caption) {
        const { viewBox, panel, size, lines } = videoCaptionLayout(caption);
        art.add(
          `<svg ${attrs({ width: w, height: h, viewBox, preserveAspectRatio: 'xMidYMax meet', 'font-family': SVG_FONT, 'font-size': size, 'font-weight': 600, 'text-anchor': 'middle', fill: 'white' })}>`,
        );
        art.add(`<rect ${attrs({ ...panel, fill: 'black', 'fill-opacity': 0.82 })}/>`);
        for (const { value, y } of lines)
          art.add(
            `<text x="480" y="${y}" dominant-baseline="central" xml:space="preserve">${xml(value)}</text>`,
          );
        art.add('</svg>');
        if (filter) art.add('</g>');
      }
    } else if (content.kind === 'filmLoop') {
      const { x, y, scaleX, scaleY, layers } = projectStudioFilmLoop(
        content,
        filmFrame,
        w,
        h,
        casts,
        source.palette,
      );
      art.add(
        `<g transform="translate(${x} ${y}) scale(${scaleX} ${scaleY})"><svg ${attrs({ width: content.bounds.widthPx, height: content.bounds.heightPx, overflow: 'hidden' })}>`,
      );
      for (const layer of layers)
        yield* drawArtwork(art, spriteArtwork(layer.sprite, layer.member.content, layer.rendered));
      art.add('</svg></g>');
    } else {
      const appearance = stageSpritePaint(content, w, h, color || undefined);
      const button = content.kind === 'button';
      const strokeWidth = appearance.strokeWidthPx ?? 1;
      const inset = strokeWidth / 2;
      const paint = {
        fill: svgPaint(appearance.fill, button ? theme.buttonFill : theme.fill),
        stroke: svgPaint(appearance.stroke, button ? theme.buttonBorder : theme.border),
        'stroke-width': appearance.strokeWidthPx,
      };
      art.add(
        content.kind === 'shape' && content.shape === 'ellipse'
          ? `<ellipse ${attrs({ ...paint, cx: w / 2, cy: h / 2, rx: Math.max(0, w / 2 - inset), ry: Math.max(0, h / 2 - inset) })}/>`
          : `<rect ${attrs({ ...paint, x: inset, y: inset, width: Math.max(0, w - strokeWidth), height: Math.max(0, h - strokeWidth), rx: sprite.matte ? 0 : 5 })}/>`,
      );
      if (content.kind === 'text' || button)
        drawText(
          art,
          content.text,
          w,
          h,
          appearance.textStyle,
          button,
          content.kind === 'text' ? content.runs : undefined,
        );
      else if (content.kind === 'chartNode')
        drawText(art, nodeTitles.get(sprite.nodeId ?? '') ?? '', w, h, appearance.textStyle);
    }
    art.add('</svg></g>');
    if (perspective) {
      const projected = yield {
        id: 'quad-' + shared.quadId++,
        ...perspective,
        w,
        h,
        viewport: source.frame,
        art: art.finish(),
        defs,
      };
      output.add(`<g ${attrs({ opacity })}>${projected}</g>`);
    }
  }
  function highlightSprite({
    sprite,
    spanId,
    w,
    h,
    transform,
    perspective,
  }: ReturnType<typeof spriteArtwork>) {
    const highlight = highlights.get(sprite.id);
    if (highlight?.spanId === spanId) {
      const stroke = stageSpriteHighlightStrokePx;
      if (perspective) {
        outlines.add(
          `<polygon ${attrs({
            'data-highlight-sprite': sprite.id,
            points: perspective.corners.map((p) => p.x + ',' + p.y).join(' '),
            fill: 'none',
            stroke: svgPaint(highlight.color, 'none'),
            'stroke-width': stroke,
          })}/>`,
        );
        return;
      }
      outlines.add(
        `<rect ${attrs({
          'data-highlight-sprite': sprite.id,
          transform,
          x: -stroke / 2,
          y: -stroke / 2,
          width: w + stroke,
          height: h + stroke,
          fill: 'none',
          stroke: svgPaint(highlight.color, 'none'),
          'stroke-width': stroke,
        })}/>`,
      );
    }
  }
  if (batch) {
    const { x, y, width, height } = batch.bounds;
    for (const artwork of batch.layers) yield* drawArtwork(art, artwork);
    const svg = new SvgWriter();
    svg.add(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}"><defs>`,
    );
    svg.add(shared.defs.finish());
    svg.add('</defs>');
    svg.add(art.finish());
    svg.add('</svg>');
    return svg.finish();
  }
  const drawInkLayer = (id: string) => {
    const layer = inkLayers?.get(id);
    if (!layer) return;
    const { canvas, x, y } = layer;
    const href = canvas.toDataURL('image/png');
    if (!href.startsWith('data:image/png;base64,'))
      throw new Error('Could not encode the Stage Ink layer.');
    art.add(
      `<image ${attrs({ x, y, width: canvas.width, height: canvas.height, preserveAspectRatio: 'none', href })}/>`,
    );
  };
  const direct: Artwork[] = [];
  for (const artwork of stageArtwork(source, casts, direct)) {
    if ('marks' in artwork) {
      drawInkLayer(trailLayerId(artwork.spriteId));
      continue;
    }
    if (isStudioBackdropInk(artwork.sprite.ink) || hasFilmInk(artwork.content))
      drawInkLayer(artwork.sprite.id);
    else yield* drawArtwork(art, artwork);
    highlightSprite(artwork);
  }

  for (const drawing of source.drawings ?? []) {
    const { tag, geometry, fill, stroke, strokeWidth } = studioDrawingShape(
      drawing,
      source.palette,
    );
    art.add(
      `<${tag} ${attrs({
        ...geometry,
        fill: fill && svgPaint(fill, 'none'),
        stroke: stroke && svgPaint(stroke, 'none'),
        'stroke-width': strokeWidth,
      })}/>`,
    );
  }

  for (const artwork of direct) {
    yield* drawArtwork(art, artwork);
    highlightSprite(artwork);
  }
  const artwork = art.finish() + outlines.finish();
  return transitionOpacity === 1
    ? artwork
    : `<g ${attrs({ opacity: transitionOpacity })}>${artwork}</g>`;
}

type StageVideoAsset = Extract<StudioMediaAssetV1, { kind: 'video' }>;
const videoDecodeTimeoutMs = 10_000;

async function sampleVideoFrame(
  asset: StageVideoAsset,
  timeSeconds: number,
  guard?: ExportGuard,
): Promise<string> {
  assertExportActive(guard);
  if (!Number.isFinite(timeSeconds) || timeSeconds < 0)
    throw new Error('The Stage video has an invalid captured time.');
  const video = document.createElement('video');
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  const url = URL.createObjectURL(studioMediaBlob(asset));
  const listeners = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const decoded = new Promise<void>((resolve, reject) => {
      let requested = false;
      const options = { signal: listeners.signal };
      const fail = () => reject(new Error('Could not decode the Stage video.'));
      const ready = () => {
        if (requested && !video.seeking && video.readyState >= 2) resolve();
      };
      video.addEventListener(
        'loadedmetadata',
        () => {
          try {
            if (!Number.isFinite(video.duration) || video.duration <= 0) return fail();
            // On some decoders the exact end timestamp has no current image. Read its final still.
            const time =
              timeSeconds >= video.duration ? Math.max(0, video.duration - 0.001) : timeSeconds;
            if (time !== video.currentTime) video.currentTime = time;
            requested = true;
            ready();
          } catch {
            fail();
          }
        },
        options,
      );
      video.addEventListener('loadeddata', ready, options);
      video.addEventListener('seeked', ready, options);
      video.addEventListener('error', fail, options);
      timeout = setTimeout(
        () => reject(new Error('Timed out while decoding the Stage video.')),
        videoDecodeTimeoutMs,
      );
      video.src = url;
    });
    await waitForExport(decoded, guard);
    const { videoWidth: width, videoHeight: height } = video;
    if (
      [width, height].some(
        (value) =>
          !Number.isSafeInteger(value) || value < 1 || value > studioMediaLimits.sidePixels,
      ) ||
      width * height > studioMediaLimits.decodedPixels
    )
      throw new Error('The Stage video has unsupported frame dimensions.');

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    try {
      const context = canvas.getContext('2d');
      if (!context) throw new Error('This browser could not allocate a Stage video frame.');
      context.drawImage(video, 0, 0);
      const frame = canvas.toDataURL('image/png');
      if (!frame.startsWith('data:image/png;base64,'))
        throw new Error('Could not encode the Stage video frame as PNG.');
      return frame;
    } finally {
      canvas.width = canvas.height = 0;
    }
  } finally {
    clearTimeout(timeout);
    listeners.abort();
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

async function sampleVisibleFrames(
  source: StudioStageFrameExportSource,
  guard?: ExportGuard,
  layers: Iterable<Artwork> = visibleArtwork(source),
  samples = new Map<string, string>(),
) {
  if (
    (!source.project.mediaAssets?.length &&
      !source.project.cast.some((m) => m.content.kind === 'panorama')) ||
    (source.transitionOpacity ?? 1) <= 0
  )
    return;
  const assets = new Map(source.project.mediaAssets?.map((asset) => [asset.id, asset]));
  const frames = new Map<string, string>();
  for (const { sprite, content, w, h } of layers) {
    if (content.kind === 'panorama') {
      const [{ panoramaNode, panoramaView }, { panoramaPng }] = await waitForExport(
        Promise.all([import('./panorama'), import('./panorama-render')]),
        guard,
      );
      const view = source.panoramaViews?.get(sprite.id) ?? panoramaView(panoramaNode(content));
      const node = panoramaNode(content, view.nodeId);
      const asset = source.project.assets.find((a) => a.id === node.assetId);
      if (!asset) throw new Error('A visible Stage panorama is missing.');
      const key = JSON.stringify([asset.id, view, w, h]);
      let frame = samples.get(key);
      if (!frame) {
        frame = await waitForExport(panoramaPng(asset, view, w, h), guard);
        samples.set(key, frame);
      }
      frames.set(sprite.id, frame);
      continue;
    }
    if (content.kind !== 'media') continue;
    const asset = assets.get(content.assetId);
    if (!asset) throw new Error('A visible Stage video is missing.');
    if (asset.kind === 'audio') continue;
    const clip = source.media?.get(sprite.id);
    if (clip && (clip.asset.id !== asset.id || clip.asset.sha256 !== asset.sha256))
      throw new Error('A visible Stage video changed after its frame was captured.');
    const time = clip?.timeSeconds ?? 0;
    const key = `${asset.id}:${time}`;
    let frame = samples.get(key);
    if (!frame) {
      frame = await sampleVideoFrame(asset, time, guard);
      samples.set(key, frame);
    }
    frames.set(sprite.id, frame);
  }
  return frames;
}

function hasFilmInk(content: CastContent) {
  return (
    content.kind === 'filmLoop' && content.source.sprites.some((s) => isStudioBackdropInk(s.ink))
  );
}

function needsInk({ project, trails }: StudioStageFrameExportSource) {
  if (trails?.length) return true;
  if (project.sprites.some((s) => isStudioBackdropInk(s.ink))) return true;
  const loops = new Set(project.cast.filter((m) => hasFilmInk(m.content)).map((m) => m.id));
  return loops.size > 0 && project.sprites.some((s) => loops.has(s.castId));
}

async function downloadSVG(
  snapshot: Generator<StageQuadArtwork, string, string>,
  guard?: ExportGuard,
) {
  assertExportActive(guard);
  let layer = snapshot.next();
  if (!layer.done) {
    const { rasterStageQuad } = await waitForExport(import('./stage-quad-raster'), guard);
    while (!layer.done) layer = snapshot.next(await rasterStageQuad(layer.value, guard));
  }
  return layer.value;
}

async function composeInk(
  source: StudioStageFrameExportSource,
  rasterFrames?: ReadonlyMap<string, string>,
  guard?: ExportGuard,
  cache?: ReturnType<typeof liveTrailRaster>,
) {
  assertExportActive(guard);
  const casts = new Map(source.project.cast.map((m) => [m.id, m]));
  const assets = new Map(source.project.assets.map((a) => [a.id, a]));
  function prepare(artwork: Artwork): InkEntry<Artwork> {
    const { sprite, content, corners, opacity, color, filmFrame, w, h } = artwork;
    if (isStudioBackdropInk(sprite.ink)) {
      const asset = content.kind === 'asset' && assets.get(content.assetId);
      if (!asset || asset.mime !== 'image/png')
        throw new Error('A visible Ink sprite needs its original PNG.');
      return {
        type: 'bitmap',
        id: sprite.id,
        placement: artwork.placement ?? stageQuadPlacement(corners),
        asset,
        opacity,
        color,
        ink: sprite.ink.kind,
      };
    }
    if (content.kind === 'filmLoop' && hasFilmInk(content)) {
      const layout = filmLoopLayout(content, w, h);
      const { clip, place } = filmQuadPlacement(corners, w, h, layout, content.bounds);
      return {
        type: 'film',
        id: sprite.id,
        clip,
        opacity,
        // Bounds only need the clip. Project the local Score when the rasterizer
        // reaches this stamp so a long trail never retains every frame's layers.
        get layers() {
          const film = projectStudioFilmLoop(content, filmFrame, w, h, casts, source.palette);
          return film.layers.map((layer) =>
            prepare(
              spriteArtwork(layer.sprite, layer.member.content, layer.rendered, undefined, place),
            ),
          );
        },
      };
    }
    const original =
      content.kind === 'asset' &&
      !color &&
      !artwork.perspective &&
      !sprite.matte &&
      (!sprite.ink || sprite.ink.kind === 'blend') &&
      !runtimeSpritePng(sprite)
        ? assets.get(content.assetId)
        : undefined;
    return {
      type: 'ordinary',
      artwork,
      corners,
      image: original?.mime === 'image/png' ? { asset: original, opacity } : undefined,
    };
  }
  const {
    origin,
    project: { stageFrame },
  } = source;
  function prepareLayer(artwork: Artwork | StudioTrailLayer): InkEntry<Artwork> {
    if (!('marks' in artwork)) return prepare(artwork);
    const { seed, marks } = cache?.reuse(artwork) ?? { seed: undefined, marks: artwork.marks };
    const layers: InkEntry<Artwork>[] = [];
    for (const mark of marks) {
      if ('erase' in mark) {
        const corners = origin
          ? (mark.erase.map(({ x, y }) => ({ x: x - origin.x, y: y - origin.y })) as SpriteQuad)
          : mark.erase;
        layers.push({ type: 'erase', corners });
        continue;
      }
      // Stamps already include registration, physics, and behavior overrides.
      // Only shift to viewport coordinates; never mutate recorded world poses.
      const { sprite, scale, filmFrame } = mark;
      const { opacity, color } = sprite;
      const content = casts.get(sprite.castId)?.content;
      if (!content || opacity <= 0) continue;
      const transform = { ...sprite.transform };
      if (origin) {
        transform.xPx -= origin.x;
        transform.yPx -= origin.y;
      }
      if (!stageSpriteIntersectsFrame(source.frame, transform, scale)) continue;
      layers.push(
        prepare(
          spriteArtwork(
            sprite,
            runtimeSpriteContent(sprite, content),
            { transform, scale, color: paletteColor(color, source.palette), opacity },
            { spanId: '', filmFrame },
          ),
        ),
      );
    }
    return { type: 'trail', id: trailLayerId(artwork.spriteId), seed, layers };
  }
  return renderInkStack(
    source.frame,
    Array.from(stageArtwork(source, casts), prepareLayer),
    (layers, bounds) =>
      downloadSVG(
        stageFrameLayers('download', source, frameResources(), rasterFrames, undefined, {
          layers,
          bounds,
        }),
        guard,
      ),
    guard,
    // Outside an authored Stage, the Build viewport has no background.
    origin && {
      x: -origin.x,
      y: -origin.y,
      width: stageFrame?.widthPx ?? 0,
      height: stageFrame?.heightPx ?? 0,
    },
  );
}

/** Render the transformed foreground at Stage resolution, before transitions.
 * The caller owns the returned canvases and places them at world coordinates. */
export async function renderStudioInkLayers(
  source: StudioStageFrameExportSource,
  guard?: ExportGuard,
): Promise<Map<string, StageInkLayer>> {
  assertExportActive(guard);
  frameSize(source.frame);
  if (!needsInk(source)) return new Map();
  // Videos above the last affected sprite play in their own media elements.
  // Film Loop contents are isolated, so they don't read Stage video either.
  let frames: ReadonlyMap<string, string> | undefined;
  if (
    source.project.mediaAssets?.length ||
    source.project.cast.some((m) => m.content.kind === 'panorama')
  ) {
    const visible: Artwork[] = [];
    let end = 0;
    for (const item of stageArtwork(source)) {
      if ('marks' in item) {
        if (item.marks.some((m) => 'sprite' in m && isStudioBackdropInk(m.sprite.ink)))
          end = visible.length;
      } else {
        if (isStudioBackdropInk(item.sprite.ink)) end = visible.length;
        visible.push(item);
      }
    }
    if (end) frames = await sampleVisibleFrames(source, guard, visible.slice(0, end));
  }
  const cache = guard && liveTrailRaster(source, guard.signal);
  const layers = await composeInk(source, frames, guard, cache);
  cache?.save(layers);
  if (source.origin)
    for (const layer of layers.values()) {
      layer.x += source.origin.x;
      layer.y += source.origin.y;
    }
  return layers;
}

export async function renderStudioStageFrame(
  format: 'svg' | 'png',
  source: StudioStageFrameExportSource,
  guard?: ExportGuard,
): Promise<Blob> {
  assertExportActive(guard);
  const frame = frameComposition(source);
  const { widthPx: width, heightPx: height } = source.frame;
  // Two poses may use the same video at the same time. Cache by media and
  // time, but keep the sprite-to-still lookup separate for each picture.
  const samples = new Map<string, string>();
  for (const [picture, pose] of frame.pictures) {
    assertExportActive(guard);
    const rasterFrames = await sampleVisibleFrames(pose, guard, visibleArtwork(pose), samples);
    assertExportActive(guard);
    const inkLayers = needsInk(pose) ? await composeInk(pose, rasterFrames, guard) : undefined;
    try {
      const markup = await downloadSVG(
        stageFrameLayers('download', pose, frame.resources, rasterFrames, inkLayers),
        guard,
      );
      frame.add(picture, markup);
    } finally {
      if (inkLayers) for (const { canvas } of inkLayers.values()) canvas.width = canvas.height = 0;
    }
  }
  const svg = new Blob([frame.finish()], {
    type: 'image/svg+xml;charset=utf-8',
  });
  if (format === 'svg') {
    await checkExportActive(guard);
    return svg;
  }

  const url = URL.createObjectURL(svg);
  try {
    const image = new Image();
    const loaded = new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Could not decode the Stage frame.'));
    });
    image.src = url;
    await waitForExport(loaded, guard);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser could not allocate the Stage image.');
    try {
      context.drawImage(image, 0, 0);
      const png = await waitForExport(
        new Promise<Blob>((resolve, reject) => {
          canvas.toBlob((blob) => {
            if (blob) resolve(blob);
            else reject(new Error('Could not encode the Stage frame as PNG.'));
          }, 'image/png');
        }),
        guard,
      );
      await checkExportActive(guard);
      return png;
    } finally {
      canvas.width = canvas.height = 0;
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}
