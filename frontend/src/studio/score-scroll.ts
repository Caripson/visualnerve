function scrollEndGutter(scrollport: HTMLElement) {
  return (
    parseFloat(getComputedStyle(scrollport).getPropertyValue('--score-scroll-end-gutter')) || 0
  );
}

export function revealScoreRange(
  scrollport: HTMLElement,
  range: Pick<DOMRect, 'left' | 'right'>,
  labelWidth: number,
) {
  const origin = scrollport.getBoundingClientRect().left + scrollport.clientLeft;
  const left = origin + labelWidth;
  // Keep the last frame clear of overlay scrollbars, even at the end of the grid.
  const gutter = Math.min(
    scrollEndGutter(scrollport),
    Math.max(0, scrollport.clientWidth - labelWidth - 2),
  );
  const right = origin + scrollport.clientWidth - gutter;
  if (right <= left) return;

  const end = Math.min(range.right, range.left + right - left);
  if (range.left < left) scrollport.scrollLeft += range.left - left;
  else if (end > right) scrollport.scrollLeft += end - right;
}

function revealVertically(scrollport: HTMLElement, element: HTMLElement, inset = 0, endGutter = 0) {
  const origin = scrollport.getBoundingClientRect().top + scrollport.clientTop;
  const top = origin + inset;
  const bottom = origin + scrollport.clientHeight - endGutter;
  const target = element.getBoundingClientRect();
  if (bottom <= top) return;
  if (target.top < top) scrollport.scrollTop += target.top - top;
  else if (target.bottom > bottom) scrollport.scrollTop += target.bottom - bottom;
}

export function revealScorePlacement(scrollport: HTMLElement, placement: HTMLElement) {
  const channel = placement
    .closest('.studio-score-row')
    ?.querySelector('.studio-score-channel-header');
  const ruler = scrollport.querySelector('.studio-score-ruler');
  revealScoreRange(
    scrollport,
    placement.getBoundingClientRect(),
    channel?.getBoundingClientRect().width ?? 0,
  );
  revealVertically(
    scrollport,
    placement,
    ruler?.getBoundingClientRect().height,
    scrollEndGutter(scrollport),
  );
  const workspace = scrollport.closest<HTMLElement>('.studio-score-workspace');
  if (workspace) revealVertically(workspace, placement);
}
