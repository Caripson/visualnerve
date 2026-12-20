interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export function StageBoundsReadout({ bounds, rulers }: { bounds: Bounds; rulers: boolean }) {
  const { left, top, right, bottom } = bounds;
  const px = (value: number) => Math.round(value * 100) / 100;
  return (
    <output
      className="studio-stage-sprite-bounds"
      aria-label="Sprite bounds"
      data-rulers={rulers || undefined}
    >
      <span>X {px(left)}</span> <span>Y {px(top)}</span> <span>W {px(right - left)}</span>{' '}
      <span>H {px(bottom - top)} px</span>
    </output>
  );
}
