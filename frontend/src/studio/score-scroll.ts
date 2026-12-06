export function revealScoreRange(
  scrollport: HTMLElement,
  range: Pick<DOMRect, 'left' | 'right'>,
  labelWidth: number,
) {
  const origin = scrollport.getBoundingClientRect().left + scrollport.clientLeft;
  const left = origin + labelWidth;
  const right = origin + scrollport.clientWidth;
  if (right <= left) return;

  const end = Math.min(range.right, range.left + right - left);
  if (range.left < left) scrollport.scrollLeft += range.left - left;
  else if (end > right) scrollport.scrollLeft += end - right;
}
