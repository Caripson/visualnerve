import type { StudioDirectToStage } from './behavior-direct-to-stage';
import type { CastContent, StudioProjectV1 } from './document';

export function isStudioDirectToStage(content: CastContent) {
  return (
    (content.kind === 'media' || content.kind === 'animatedGif') && content.directToStage === true
  );
}

// Direct to Stage belongs to the member. Resolve it before turning an animated
// GIF into the PNG for this frame, including when a script turns a saved flag off.
export function withStageLayerOverrides(
  project: StudioProjectV1,
  overrides?: readonly StudioDirectToStage[],
): StudioProjectV1 {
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
