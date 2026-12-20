import type {
  BehaviorBindings,
  BehaviorDiagnostic,
  BehaviorProgram,
  BehaviorStudioScope,
  StudioGifAction,
} from '../behaviors/language';
import { studioBehaviorStatements } from './behavior-references';
import type { CastMember, SpriteInstance, StudioProjectV1 } from './document';
import type { StudioMediaAssetV1 } from './media-definition';

type Statement = BehaviorProgram['handlers'][number]['body'][number];
type MediaReference =
  | NonNullable<BehaviorProgram['mediaCueMembers']>[number]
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
  const byId = new Map<string, CastMember>();
  const sounds = new Map<string, CastMember | undefined>();
  // Include frame counts so trials can check seeks without decoding the images.
  const gifMembers = new Map<string, number>();
  const videoMembers = new Set<string>();
  for (const member of cast) {
    const { name, content } = member;
    const kind = content.kind === 'media' && kinds.get(content.assetId);
    if (content.kind === 'animatedGif') gifMembers.set(member.id, content.frames.length);
    if (kind === 'video') videoMembers.add(member.id);
    members.set(name, kind && !members.has(name) ? member : undefined);
    if (kind) byId.set(member.id, member);
    sounds.set(name, kind === 'audio' && !sounds.has(name) ? member : undefined);
  }
  const videoSprites = new Set<string>();
  const gifSprites = new Map<string, number>();
  for (const { id, castId } of sprites) {
    if (videoMembers.has(castId)) videoSprites.add(id);
    const frameCount = gifMembers.get(castId);
    if (frameCount) gifSprites.set(id, frameCount);
  }
  return { members, byId, sounds, videoMembers, videoSprites, gifMembers, gifSprites };
}

export function resolveStudioSound(
  project: Pick<StudioProjectV1, 'cast' | 'mediaAssets'>,
  name: string,
): CastMember | undefined {
  return studioBehaviorMediaCatalog(project.cast, project.mediaAssets).sounds.get(name);
}

export function studioBehaviorMediaReferences(program: BehaviorProgram): MediaReference[] {
  const references: MediaReference[] = [...(program.mediaCueMembers ?? [])];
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
      const cue = statement.kind === 'mediaCueMember';
      if ((cue ? catalog.members : catalog.sounds).get(statement.member)) continue;
      return {
        diagnostic: {
          code: 'binding',
          line: statement.memberLocation.line,
          column: statement.memberLocation.column,
          message: `Choose an ${cue ? 'audio or video' : 'audio'} Cast member uniquely named “${statement.member}”.`,
        },
      };
    }
    const gif = isStudioGifCommand(statement);
    const sprites = gif ? catalog.gifSprites : catalog.videoSprites;
    const members = gif ? catalog.gifMembers : catalog.videoMembers;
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
        message: `Choose ${gif ? 'an animated GIF' : 'a video'} sprite for “${target.name}”.`,
      },
    };
  }
}
