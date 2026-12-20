import type {
  BehaviorBindings,
  BehaviorDiagnostic,
  BehaviorProgram,
  BehaviorStudioScope,
  StudioGifAction,
  StudioChannelGifAction,
} from '../behaviors/language';
import { isStudioPanoramaEvent } from '../behaviors/language-contract';
import { studioBehaviorStatements } from './behavior-references';
import type { CastMember, SpriteInstance, StudioProjectV1 } from './document';
import type { StudioMediaAssetV1 } from './media-definition';

type Statement = BehaviorProgram['handlers'][number]['body'][number];
type MediaReference =
  | {
      kind: 'panoramaTarget' | 'videoTrackTarget' | 'vectorSpriteTarget';
      target: { kind: 'parameter' | 'field'; name: string; line: number; column: number };
    }
  | NonNullable<BehaviorProgram['mediaCueMembers']>[number]
  | NonNullable<BehaviorProgram['directToStageMembers']>[number]
  | Extract<
      Statement,
      {
        kind:
          | StudioGifAction['kind']
          | 'setMovieRate'
          | 'setMovieTime'
          | 'setMovieStartTime'
          | 'setMovieStopTime'
          | 'playSound'
          | 'queueSound';
      }
    >;

export interface StudioMediaBindingTarget {
  scope: BehaviorStudioScope;
  spriteId?: string;
  castId?: string;
}

export function isStudioGifCommand<T extends { kind: string }>(
  command: T,
): command is Extract<T, { kind: StudioGifAction['kind'] }> {
  return (
    command.kind === 'pauseGif' ||
    command.kind === 'resumeGif' ||
    command.kind === 'rewindGif' ||
    command.kind === 'setGifFrame'
  );
}

export function isChannelGifCommand<T extends { kind: string }>(
  command: T,
): command is Extract<T, { kind: StudioChannelGifAction['kind'] }> {
  return (
    command.kind === 'pauseChannelGif' ||
    command.kind === 'resumeChannelGif' ||
    command.kind === 'rewindChannelGif' ||
    command.kind === 'setChannelGifFrame'
  );
}

export function targetChannelGif(
  action: StudioChannelGifAction,
  spriteId: string,
): StudioGifAction {
  const { line, column } = action;
  if (action.kind === 'setChannelGifFrame')
    return { line, column, spriteId, kind: 'setGifFrame', frame: action.frame };
  const kind = (
    {
      pauseChannelGif: 'pauseGif',
      resumeChannelGif: 'resumeGif',
      rewindChannelGif: 'rewindGif',
    } as const
  )[action.kind];
  return { line, column, kind, spriteId };
}

export function isAudioCastEvent(kind: string) {
  return kind === 'castCuePassed' || kind === 'castMediaEnded';
}

export function handlesAudioCastEvent(program: BehaviorProgram) {
  return program.handlers.some(({ kind }) => isAudioCastEvent(kind));
}

/** Match literal names across the whole Cast. A shape with the same name as a sound
 * makes the sound ambiguous too, even if a Player export would omit the shape. */
export function studioBehaviorMediaCatalog(
  cast: Iterable<CastMember> = [],
  assets: Iterable<StudioMediaAssetV1> = [],
  sprites: Iterable<SpriteInstance> = [],
) {
  const kinds = new Map<string, 'video' | 'audio'>();
  for (const asset of assets) kinds.set(asset.id, asset.kind);
  const members = new Map<string, CastMember | undefined>();
  const directMembers = new Map<string, CastMember | undefined>();
  const byId = new Map<string, CastMember>();
  const sounds = new Map<string, CastMember | undefined>();
  // Include frame counts so trials can check seeks without decoding the images.
  const panoramaMembers = new Set<string>();
  const gifMembers = new Map<string, number>();
  const videoMembers = new Set<string>();
  const vectorMembers = new Set<string>();
  for (const member of cast) {
    const { name, content } = member;
    const kind = content.kind === 'media' && kinds.get(content.assetId);
    if (content.kind === 'panorama') panoramaMembers.add(member.id);
    if (content.kind === 'animatedGif') gifMembers.set(member.id, content.frames.length);
    if (kind === 'video') videoMembers.add(member.id);
    if (content.kind === 'vector') vectorMembers.add(member.id);
    directMembers.set(
      name,
      (kind === 'video' || content.kind === 'animatedGif') && !members.has(name)
        ? member
        : undefined,
    );
    members.set(name, kind && !members.has(name) ? member : undefined);
    if (kind) byId.set(member.id, member);
    sounds.set(name, kind === 'audio' && !sounds.has(name) ? member : undefined);
  }
  const videoSprites = new Set<string>();
  const vectorSprites = new Map<string, boolean>();
  const panoramaSprites = new Set<string>();
  const gifSprites = new Map<string, number>();
  for (const { id, castId, directToStage } of sprites) {
    if (vectorMembers.has(castId)) vectorSprites.set(id, directToStage ?? false);
    if (panoramaMembers.has(castId)) panoramaSprites.add(id);
    if (videoMembers.has(castId)) videoSprites.add(id);
    const frameCount = gifMembers.get(castId);
    if (frameCount) gifSprites.set(id, frameCount);
  }
  return {
    members,
    directMembers,
    byId,
    sounds,
    videoMembers,
    videoSprites,
    vectorMembers,
    vectorSprites,
    gifMembers,
    gifSprites,
    panoramaMembers,
    panoramaSprites,
  };
}

export function resolveStudioSound(
  project: Pick<StudioProjectV1, 'cast' | 'mediaAssets'>,
  name: string,
): CastMember | undefined {
  return studioBehaviorMediaCatalog(project.cast, project.mediaAssets).sounds.get(name);
}

export function namedMediaReference(
  catalog: ReturnType<typeof studioBehaviorMediaCatalog>,
  reference: Extract<MediaReference, { member: string }>,
) {
  const cue = reference.kind === 'mediaCueMember';
  const direct = reference.kind === 'directToStageMember';
  const names = direct ? catalog.directMembers : cue ? catalog.members : catalog.sounds;
  return {
    member: names.get(reference.member),
    description: direct ? 'a video or animated GIF' : cue ? 'an audio or video' : 'an audio',
  };
}

export function studioBehaviorMediaReferences(program: BehaviorProgram): MediaReference[] {
  const references: MediaReference[] = [
    ...(program.mediaCueMembers ?? []),
    ...(program.directToStageMembers ?? []),
  ];
  // Readers can occur anywhere in an expression. The compiler indexes both
  // command and reader targets, including branches that did not execute.
  for (const name of program.spriteDirectToStageParameters ?? []) {
    const param = program.parameters.find((p) => p.name === name);
    if (param)
      references.push({
        kind: 'vectorSpriteTarget',
        target: { kind: 'parameter', name, line: param.line, column: param.column },
      });
  }
  if (program.eventSpriteDirectToStage) {
    const handler = program.handlers[0];
    references.push({
      kind: 'vectorSpriteTarget',
      target: { kind: 'field', name: 'event.spriteId', line: handler.line, column: handler.column },
    });
  }
  for (const name of program.mediaTrackParameters ?? []) {
    const param = program.parameters.find((p) => p.name === name);
    if (param)
      references.push({
        kind: 'videoTrackTarget',
        target: { kind: 'parameter', name, line: param.line, column: param.column },
      });
  }
  if (program.eventMediaTrack) {
    const handler = program.handlers[0];
    references.push({
      kind: 'videoTrackTarget',
      target: { kind: 'field', name: 'event.spriteId', line: handler.line, column: handler.column },
    });
  }
  for (const name of program.panoramaParameters ?? []) {
    const param = program.parameters.find((p) => p.name === name);
    if (param)
      references.push({
        kind: 'panoramaTarget',
        target: { kind: 'parameter', name, line: param.line, column: param.column },
      });
  }
  const callback = program.handlers.find(
    ({ kind }) => isStudioPanoramaEvent(kind) && kind.startsWith('sprite'),
  );
  if (program.eventPanorama || callback) {
    const location = callback ?? program.handlers[0];
    references.push({
      kind: 'panoramaTarget',
      target: {
        kind: 'field',
        name: 'event.spriteId',
        line: location?.line ?? 1,
        column: location?.column ?? 1,
      },
    });
  }
  for (const { body } of program.handlers)
    for (const statement of studioBehaviorStatements(body))
      if (
        isStudioGifCommand(statement) ||
        statement.kind === 'playSound' ||
        statement.kind === 'queueSound' ||
        statement.kind === 'setMovieRate' ||
        statement.kind === 'setMovieStartTime' ||
        statement.kind === 'setMovieStopTime' ||
        statement.kind === 'setMovieTime'
      )
        references.push(statement);
  return references;
}

export function validateStudioBehaviorMedia(
  references: readonly MediaReference[],
  parameters: BehaviorBindings,
  catalog: ReturnType<typeof studioBehaviorMediaCatalog>,
  owner?: StudioMediaBindingTarget,
  allowUnbound = false,
): { parameter?: string; diagnostic: BehaviorDiagnostic } | undefined {
  for (const statement of references) {
    if ('member' in statement) {
      const { member, description } = namedMediaReference(catalog, statement);
      if (member) continue;
      return {
        diagnostic: {
          code: 'binding',
          line: statement.memberLocation.line,
          column: statement.memberLocation.column,
          message: `Choose ${description} Cast member uniquely named “${statement.member}”.`,
        },
      };
    }
    const [sprites, members, label] =
      statement.kind === 'vectorSpriteTarget'
        ? ([catalog.vectorSprites, catalog.vectorMembers, 'a vector'] as const)
        : statement.kind === 'panoramaTarget'
          ? ([catalog.panoramaSprites, catalog.panoramaMembers, 'a panorama'] as const)
          : isStudioGifCommand(statement)
            ? ([catalog.gifSprites, catalog.gifMembers, 'an animated GIF'] as const)
            : ([catalog.videoSprites, catalog.videoMembers, 'a video'] as const);
    const target = statement.target;
    if (target.kind === 'parameter') {
      const id = Object.hasOwn(parameters, target.name) ? parameters[target.name] : undefined;
      if ((allowUnbound && id === undefined) || (typeof id === 'string' && sprites.has(id)))
        continue;
    } else if (owner?.scope === 'sprite') {
      if (owner.spriteId && sprites.has(owner.spriteId)) continue;
    } else if (owner?.scope === 'cast') {
      if (owner.castId && members.has(owner.castId)) continue;
    } else {
      // Movie and frame handlers can receive a different sprite on every input.
      continue;
    }
    return {
      ...(target.kind === 'parameter' && { parameter: target.name }),
      diagnostic: {
        code: 'binding',
        line: target.line,
        column: target.column,
        message: `Choose ${label} sprite for “${target.name}”.`,
      },
    };
  }
}
