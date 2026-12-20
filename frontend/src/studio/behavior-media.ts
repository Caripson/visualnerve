import type {
  BehaviorBindings,
  BehaviorDiagnostic,
  BehaviorProgram,
  BehaviorStudioScope,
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
  const videoMembers = new Set<string>();
  for (const member of cast) {
    const { name, content } = member;
    const kind = content.kind === 'media' && kinds.get(content.assetId);
    if (kind === 'video') videoMembers.add(member.id);
    members.set(name, kind && !members.has(name) ? member : undefined);
    if (kind) byId.set(member.id, member);
    sounds.set(name, kind === 'audio' && !sounds.has(name) ? member : undefined);
  }
  const videoSprites = new Set<string>();
  for (const { id, castId } of sprites) if (videoMembers.has(castId)) videoSprites.add(id);
  return { members, byId, sounds, videoMembers, videoSprites };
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
    const target = statement.target;
    if (target.kind === 'parameter') {
      const id = Object.hasOwn(parameters, target.name) ? parameters[target.name] : undefined;
      if (
        (allowUnbound && id === undefined) ||
        (typeof id === 'string' && catalog.videoSprites.has(id))
      )
        continue;
    } else if (owner?.scope === 'sprite') {
      if (owner.spriteId && catalog.videoSprites.has(owner.spriteId)) continue;
    } else if (owner?.scope === 'cast') {
      if (owner.castId && catalog.videoMembers.has(owner.castId)) continue;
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
        message: `Choose a video sprite for “${target.name}”.`,
      },
    };
  }
}
