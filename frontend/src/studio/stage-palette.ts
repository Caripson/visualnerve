import type { CastContent, StudioAssetV1, StudioProjectV1, StudioStageFrame } from './document';
import { projectIndexedPng } from './indexed-png';
import { paletteColor, type StudioPaletteMap } from './score-palettes';

export function paletteFrame(frame: StudioStageFrame, palette?: StudioPaletteMap) {
  return palette ? { ...frame, background: paletteColor(frame.background, palette) } : frame;
}

function paletteContent(content: CastContent, palette: StudioPaletteMap): CastContent {
  const color = (rgb: string) => paletteColor(rgb, palette);
  switch (content.kind) {
    case 'shape': {
      const { style } = content;
      if (!style) return content;
      return {
        ...content,
        style: {
          ...style,
          ...(style.fill && { fill: color(style.fill) }),
          ...(style.stroke && { stroke: color(style.stroke) }),
        },
      };
    }
    case 'text': {
      const { style, runs } = content;
      return {
        ...content,
        ...(style && {
          style: {
            ...style,
            ...(style.color && { color: color(style.color) }),
            ...(style.background && { background: color(style.background) }),
          },
        }),
        ...(runs && {
          runs: runs.map((run) => (run.color ? { ...run, color: color(run.color) } : run)),
        }),
      };
    }
    case 'vector': {
      const { fill } = content;
      return {
        ...content,
        stroke: color(content.stroke),
        fill:
          fill.kind === 'none'
            ? fill
            : fill.kind === 'solid'
              ? { ...fill, color: color(fill.color) }
              : { ...fill, start: color(fill.start), end: color(fill.end) },
      };
    }
    default:
      return content;
  }
}

// Apply only at the presentation boundary. Saved Cast colors, script reads and
// the editing project keep their RGB values even while a cycle is running.
export function paletteProject(
  project: StudioProjectV1,
  palette?: StudioPaletteMap,
): StudioProjectV1 {
  if (!palette) return project;
  const movie = project.cast.find((m) => m.id === project.paletteCastId)?.content;
  let colors: string[] | undefined;
  let assets: Map<string, StudioAssetV1> | undefined;
  const cast = project.cast.map((member) => {
    const source = member.content;
    if (source.kind === 'asset' && source.paletteIndices && movie?.kind === 'palette') {
      assets ??= new Map(project.assets.map((asset) => [asset.id, asset]));
      const asset = assets.get(source.assetId);
      if (!asset) return member;
      colors ??= movie.colors.map((rgb) => paletteColor(rgb, palette));
      const image = projectIndexedPng(asset, source.paletteIndices, colors);
      if (image === asset) return member;
      // Another Cast member (or a panorama) may still need the raw image.
      assets.set(image.id, image);
      return { ...member, content: { ...source, assetId: image.id } };
    }
    const content = paletteContent(source, palette);
    return content === source ? member : { ...member, content };
  });
  return {
    ...project,
    ...(project.stageFrame && { stageFrame: paletteFrame(project.stageFrame, palette) }),
    cast,
    assets: assets && assets.size > project.assets.length ? [...assets.values()] : project.assets,
  };
}
