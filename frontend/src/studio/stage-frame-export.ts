import {
  assertExportActive,
  checkExportActive,
  waitForExport,
  type ExportGuard,
} from '../export/guard';
import { attrs, SVG_FONT, svgPaint, SvgTextLayout, SvgWriter, xml } from '../export/svg-native';
import { svgColor } from '../export/vector-svg';
import type { Graph } from '../model/types';
import {
  studioStageFrameMaxPixels,
  type StudioAssetV1,
  type StudioProjectV1,
  type StudioStageFrame,
  type StudioTextStyle,
} from './document';
import type { StudioSpriteKeyframeProjection } from './keyframes';
import { studioMediaBlob, studioMediaLimits, type StudioMediaAssetV1 } from './media-definition';
import type { StudioMediaPlayback } from './media-projection';
import { projectStudioBodySprite } from './physics-authoring';
import type { StudioPhysicsSnapshot } from './physics-runtime';
import type { StudioSpriteColorOverride, StudioSpriteOpacityOverride } from './StudioStageSprites';
import {
  stageButtonFontWeight,
  stageSpriteIntersectsFrame,
  stageSpritePaint,
} from './stage-sprite-rendering';

export interface StudioStageFrameExportSource {
  frame: StudioStageFrame;
  /** Stage projection whose sprites have already been filtered to the displayed frame. */
  project: StudioProjectV1;
  graph: Graph;
  animation?: ReadonlyMap<string, StudioSpriteKeyframeProjection>;
  media?: ReadonlyMap<string, StudioMediaPlayback>;
  opacityOverrides?: readonly StudioSpriteOpacityOverride[];
  colorOverrides?: readonly StudioSpriteColorOverride[];
  transitionOpacity?: number;
  physics?: StudioPhysicsSnapshot;
  themeSource?: HTMLElement;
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

function stageTheme(source?: HTMLElement) {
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

function embeddedAsset(asset: StudioAssetV1): string {
  if (
    !['image/png', 'image/jpeg', 'image/webp'].includes(asset.mime) ||
    !/^[a-z\d+/]+={0,2}$/i.test(asset.data)
  )
    throw new Error('The Stage contains an unsupported raster asset.');
  return `data:${asset.mime};base64,${asset.data}`;
}

function* visibleArtwork(source: StudioStageFrameExportSource) {
  const { project, animation, opacityOverrides, colorOverrides, physics } = source;
  const casts = new Map(project.cast.map((member) => [member.id, member]));
  const bodies = new Map(project.bodies?.map((body) => [body.id, body]));
  const liveBodies = new Map(physics?.bodies.map((body) => [body.id, body]));
  const behaviorOpacity = new Map(opacityOverrides?.map((change) => [change.spriteId, change]));
  const behaviorColor = new Map(colorOverrides?.map((change) => [change.spriteId, change]));
  for (const sprite of project.sprites) {
    const member = casts.get(sprite.castId);
    if (!member) continue;
    const pose = animation?.get(sprite.id);
    const body = sprite.bodyId ? bodies.get(sprite.bodyId) : undefined;
    const liveBody = body && liveBodies.get(body.id);
    if (physics && body && !liveBody) continue;
    const bodyTransform =
      body && liveBody && project.physics
        ? projectStudioBodySprite(
            sprite.transform,
            body,
            liveBody.pose,
            project.physics.pixelsPerMetre,
          )
        : undefined;
    const { xPx, yPx } = bodyTransform ?? pose?.position ?? sprite.transform;
    const { widthPx: w, heightPx: h } = bodyTransform ?? sprite.transform;
    const rotationRad = body
      ? (bodyTransform ?? sprite.transform).rotationRad
      : (pose?.rotationRad ?? sprite.transform.rotationRad);
    const scale = body ? 1 : (pose?.scale ?? 1);
    const effect = behaviorOpacity.get(sprite.id);
    const opacity =
      effect && (pose?.spanId ?? '') === effect.spanId && !pose?.drivers.opacity
        ? effect.percent / 100
        : (pose?.opacity ?? sprite.opacity);

    if (
      opacity <= 0 ||
      !stageSpriteIntersectsFrame(
        source.frame,
        { xPx, yPx, widthPx: w, heightPx: h, rotationRad },
        scale,
      )
    )
      continue;

    const cx = xPx + w / 2;
    const cy = yPx + h / 2;
    const transform = `translate(${cx} ${cy}) rotate(${((rotationRad % (2 * Math.PI)) * 180) / Math.PI}) scale(${scale}) translate(${-w / 2} ${-h / 2})`;
    const colorEffect = behaviorColor.get(sprite.id);
    const color = svgPaint(
      colorEffect && (pose?.spanId ?? '') === colorEffect.spanId && !pose?.drivers.color
        ? colorEffect.color
        : pose?.color,
      '',
    );
    yield { sprite, content: member.content, w, h, opacity, transform, color };
  }
}

/** Snapshot the authored frame in world units. The editor camera and its controls are never sampled. */
export function studioStageFrameSVG(
  source: StudioStageFrameExportSource,
  videoFrames?: ReadonlyMap<string, string>,
): string {
  const { graph, project, transitionOpacity = 1 } = source;
  const { width, height, background } = frameSize(source.frame);
  const theme = stageTheme(source.themeSource);
  const assets = new Map(project.assets.map((asset) => [asset.id, asset]));
  const mediaAssets = new Map(project.mediaAssets?.map((asset) => [asset.id, asset]));
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const embedded = new Map<string, string>();
  const tints = new Map<string, string>();
  const defs = new SvgWriter();
  const art = new SvgWriter();
  let textContext: CanvasRenderingContext2D | null | undefined;
  const textLayouts = new Map<string, SvgTextLayout>();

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

  const tintReference = (color: string) => {
    const saved = tints.get(color);
    if (saved) return saved;
    const id = `tint-${tints.size}`;
    tints.set(color, id);
    defs.add(
      `<filter ${attrs({ id, x: 0, y: 0, width: 1, height: 1, 'color-interpolation-filters': 'sRGB' })}>`,
    );
    defs.add(
      `<feFlood ${attrs({ 'flood-color': color, result: 'tint' })}/><feComposite in="tint" in2="SourceAlpha" operator="in" result="masked"/><feBlend in="masked" in2="SourceGraphic" mode="multiply"/></filter>`,
    );
    return id;
  };

  const drawText = (
    text: string,
    w: number,
    h: number,
    style?: StudioTextStyle,
    button = false,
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
    let layout = textLayouts.get(fontStyle);
    if (!layout) {
      textContext ??=
        typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
      layout = new SvgTextLayout({
        measure: (text, size, weight) => {
          if (!textContext) return Array.from(text).length * size * 0.6;
          textContext.font = `${fontStyle} ${weight} ${size}px ${SVG_FONT}`;
          return textContext.measureText(text).width;
        },
      });
      textLayouts.set(fontStyle, layout);
    }
    const lines = layout.wrap(
      text.replace(/[\t\n\f\r ]+/g, ' ').trim(),
      textWidth,
      fontSize,
      fontWeight,
    );
    const top = (h - (lines.length - 1) * lineHeight) / 2;
    art.add(
      `<text ${attrs({ x, 'font-size': fontSize, 'font-weight': fontWeight, 'font-style': style?.fontStyle, 'font-family': SVG_FONT, fill: svgPaint(style?.color, theme.text), 'text-anchor': anchor, 'dominant-baseline': 'central' })}>`,
    );
    for (const [index, line] of lines.entries()) {
      const y = top + index * lineHeight;
      art.add(`<tspan ${attrs({ x, y })}>${xml(line)}</tspan>`);
    }
    art.add('</text>');
  };

  for (const { sprite, content, w, h, opacity, transform, color } of visibleArtwork(source)) {
    let raster: string | undefined;
    if (content.kind === 'asset') {
      const asset = assets.get(content.assetId);
      if (!asset) throw new Error('A visible Stage image is missing.');
      raster = assetReference(asset.id, () => embeddedAsset(asset));
    } else if (content.kind === 'media') {
      if (transitionOpacity <= 0) continue;
      const asset = mediaAssets.get(content.assetId);
      if (!asset) throw new Error('A visible Stage video is missing.');
      if (asset.kind === 'audio') continue;
      const png = videoFrames?.get(sprite.id);
      if (!png || !/^data:image\/png;base64,[a-z\d+/]+={0,2}$/i.test(png))
        throw new Error('A visible Stage video has no decoded frame.');
      raster = assetReference(png, () => png);
    }

    art.add(
      `<g ${attrs({ transform, opacity })}><svg ${attrs({ width: w, height: h, overflow: 'hidden' })}>`,
    );
    if (raster) {
      const filter = color ? `url(#${tintReference(color)})` : undefined;
      art.add(`<use ${attrs({ href: `#${raster}`, transform: `scale(${w} ${h})`, filter })}/>`);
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
          : `<rect ${attrs({ ...paint, x: inset, y: inset, width: Math.max(0, w - strokeWidth), height: Math.max(0, h - strokeWidth), rx: 5 })}/>`,
      );
      if (content.kind === 'text' || button)
        drawText(content.text, w, h, appearance.textStyle, button);
      else if (content.kind === 'chartNode')
        drawText(nodes.get(sprite.nodeId ?? '')?.title ?? '', w, h);
    }
    art.add('</svg></g>');
  }

  const svg = new SvgWriter();
  svg.add(
    `<svg ${attrs({ xmlns: 'http://www.w3.org/2000/svg', width, height, viewBox: `0 0 ${width} ${height}`, overflow: 'hidden' })}>`,
  );
  svg.add(`<defs><clipPath id="frame"><rect ${attrs({ width, height })}/></clipPath>`);
  svg.add(defs.finish());
  svg.add('</defs><g clip-path="url(#frame)">');
  if (background !== 'transparent')
    svg.add(`<rect ${attrs({ width, height, fill: background })}/>`);
  const artwork = art.finish();
  svg.add(
    transitionOpacity === 1
      ? artwork
      : `<g ${attrs({ opacity: transitionOpacity })}>${artwork}</g>`,
  );
  svg.add('</g></svg>');
  return svg.finish();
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

async function sampleVisibleVideos(source: StudioStageFrameExportSource, guard?: ExportGuard) {
  if (!source.project.mediaAssets?.length || (source.transitionOpacity ?? 1) <= 0) return;
  const assets = new Map(source.project.mediaAssets.map((asset) => [asset.id, asset]));
  const samples = new Map<string, string>();
  const frames = new Map<string, string>();
  for (const { sprite, content } of visibleArtwork(source)) {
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

export async function renderStudioStageFrame(
  format: 'svg' | 'png',
  source: StudioStageFrameExportSource,
  guard?: ExportGuard,
): Promise<Blob> {
  assertExportActive(guard);
  const { width, height } = frameSize(source.frame);
  const videoFrames = await sampleVisibleVideos(source, guard);
  assertExportActive(guard);
  const svg = new Blob([studioStageFrameSVG(source, videoFrames)], {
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
