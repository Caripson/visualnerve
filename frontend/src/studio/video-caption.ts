import { SVG_FONT, SvgTextLayout } from '../export/svg-native';

// Use the same coordinates and wrapping on Stage, in the standalone Player
// and in a still export. Scale long cues to fit instead of clipping the text.
export function videoCaptionLayout(text: string) {
  const size = 34;
  const leading = 44;
  const measure =
    typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1).getContext('2d') : undefined;
  if (measure) measure.font = `600 ${size}px ${SVG_FONT}`;
  const width = (value: string) =>
    measure ? measure.measureText(value).width : Array.from(value).length * size;
  const layout = new SvgTextLayout({ measure: width });
  const lines = layout.wrap(text, 848, size, 600);
  const height = leading * lines.length + 16;
  const viewHeight = Math.max(360, height + 48);
  const top = viewHeight - height - 24;
  const boxWidth = Math.min(912, Math.max(...lines.map(width)) + 44);
  return {
    viewBox: `0 0 960 ${viewHeight}`,
    panel: { x: 480 - boxWidth / 2, y: top, width: boxWidth, height, rx: 10 },
    size,
    lines: lines.map((value, i) => ({ value, y: top + 8 + leading * (i + 0.5) })),
  };
}
