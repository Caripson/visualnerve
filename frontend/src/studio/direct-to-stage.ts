import type { StudioDirectToStage, StudioSpriteDirectToStage } from './behavior-direct-to-stage';
import type { CastContent, SpriteInstance, StudioProjectV1 } from './document';

export function isStudioDirectToStage(content: CastContent, sprite: SpriteInstance) {
  if (content.kind === 'vector') return sprite.directToStage === true;
  return (
    (content.kind === 'media' || content.kind === 'animatedGif') && content.directToStage === true
  );
}

// Resolve movie and GIF settings before a GIF becomes a frame PNG.
// Vector sprites keep independent settings even when sharing one original.
export function withStageLayerOverrides(
  project: StudioProjectV1,
  overrides?: readonly StudioDirectToStage[],
  spriteOverrides?: readonly StudioSpriteDirectToStage[],
): StudioProjectV1 {
  if (spriteOverrides?.length) {
    const modes = new Map(spriteOverrides.map(({ spriteId, enabled }) => [spriteId, enabled]));
    project = {
      ...project,
      sprites: project.sprites.map((sprite) => {
        const enabled = modes.get(sprite.id);
        if (enabled === undefined || enabled === !!sprite.directToStage) return sprite;
        return { ...sprite, directToStage: enabled };
      }),
    };
  }
  if (!overrides?.length) return project;
  const modes = new Map(overrides.map(({ castId, enabled }) => [castId, enabled]));
  return {
    ...project,
    cast: project.cast.map((member) => {
      const enabled = modes.get(member.id);
      const content = member.content;
      if (enabled === undefined || (content.kind !== 'media' && content.kind !== 'animatedGif'))
        return member;
      return { ...member, content: { ...content, directToStage: enabled } };
    }),
  };
}
