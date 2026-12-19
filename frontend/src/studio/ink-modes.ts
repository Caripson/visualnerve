/** Director's binary transfer modes operate on each color component. They
 * need the layers below the sprite, unlike Cast-local color effects. */
export const backdropInkLabels = {
  transparent: 'Transparent',
  reverse: 'Reverse',
  ghost: 'Ghost',
  notTransparent: 'Not Transparent',
  notReverse: 'Not Reverse',
  notGhost: 'Not Ghost',
  addPin: 'Add Pin',
  add: 'Add',
  subtractPin: 'Subtract Pin',
  subtract: 'Subtract',
  lightest: 'Lightest',
  darkest: 'Darkest',
} as const;

export type StudioBackdropInkKind = keyof typeof backdropInkLabels;

export function isStudioBackdropInkKind(kind: unknown): kind is StudioBackdropInkKind {
  return typeof kind === 'string' && Object.hasOwn(backdropInkLabels, kind);
}

export function isStudioBackdropInk(
  ink: { kind: string } | undefined,
): ink is { kind: StudioBackdropInkKind } {
  return isStudioBackdropInkKind(ink?.kind);
}
