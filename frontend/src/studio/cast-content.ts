import type { CastContent } from './document';

export type StudioEditableCastContent = Extract<CastContent, { kind: 'text' | 'shape' | 'button' }>;

export function isEditableStudioCastContent(
  content: CastContent,
): content is StudioEditableCastContent {
  return content.kind === 'text' || content.kind === 'shape' || content.kind === 'button';
}
