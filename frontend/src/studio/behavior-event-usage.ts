import { getBehaviorLibrary, type BehaviorDefinition } from '../behaviors/document';
import type { Graph } from '../model/types';
import {
  studioBehaviorEventReferences,
  studioPointTextIds,
  type StudioBehaviorEventTarget,
} from './behavior-reference-remap';
import {
  studioBehaviorBindingGroups,
  studioEditableFieldIds,
  studioScopedPrograms,
  type StudioBehaviorCollections,
} from './behavior-references';
import { studioBehaviorInstances, type StudioProjectV1 } from './document';

function removedIds(before: readonly { id: string }[], after: readonly { id: string }[]) {
  const surviving = new Set(after.map(({ id }) => id));
  return new Set(before.map(({ id }) => id).filter((id) => !surviving.has(id)));
}

type Attachment = NonNullable<StudioBehaviorCollections[keyof StudioBehaviorCollections]>[number];

export function studioBehaviorReferenceLabel(
  project: StudioProjectV1,
  definitions: readonly BehaviorDefinition[],
) {
  const names = new Map(definitions.map(({ id, name }) => [id, name]));
  const cast = new Map(project.cast.map(({ id, name }) => [id, name]));
  const sprites = new Map(project.sprites.map(({ id, name }) => [id, name]));
  const scenes = new Map(project.scenes.map(({ id, name }) => [id, name]));
  return (attachment: Attachment) => {
    const { definitionId } = attachment;
    const location =
      'spriteId' in attachment
        ? `on sprite “${sprites.get(attachment.spriteId) ?? attachment.spriteId}”`
        : 'sceneId' in attachment
          ? `${'frame' in attachment ? `at frame ${attachment.frame} ` : ''}in “${scenes.get(attachment.sceneId) ?? attachment.sceneId}”`
          : 'castId' in attachment
            ? `on Cast member “${cast.get(attachment.castId) ?? attachment.castId}”`
            : 'on the movie';
    return `Behavior “${names.get(definitionId) ?? definitionId}” ${location}`;
  };
}

export function studioEventComparisonRemovalMessage(
  graph: Graph,
  before: StudioProjectV1,
  after: StudioProjectV1,
): string | undefined {
  const references = new Set<string>();
  const remaining = studioBehaviorInstances(after);
  if (!remaining.length) return;
  const removed: Partial<Record<StudioBehaviorEventTarget, ReadonlySet<string>>> = {
    cast: removedIds(before.cast, after.cast),
    scenes: removedIds(before.scenes, after.scenes),
    sprites: removedIds(before.sprites, after.sprites),
    spans: removedIds(before.spans, after.spans),
    senderBindings: removedIds(studioBehaviorInstances(before), remaining),
  };
  // The last override can be on a different placement than the field a script reads.
  const removedFields = studioEditableFieldIds(before);
  for (const id of studioEditableFieldIds(after)) removedFields.delete(id);
  const removedText = studioPointTextIds(before);
  for (const id of studioPointTextIds(after)) removedText.delete(id);
  if (!removedFields.size && !removedText.size && !Object.values(removed).some(({ size }) => size))
    return;
  const affectedCast = new Set(
    after.sprites.filter(({ id }) => removedFields.has(id)).map(({ castId }) => castId),
  );
  const affectedTextCast = new Set(
    after.sprites.filter(({ id }) => removedText.has(id)).map(({ castId }) => castId),
  );
  let usesPoint = false;
  let usesField = false;

  const definitions = getBehaviorLibrary(graph).definitions;
  const label = studioBehaviorReferenceLabel(after, definitions);
  for (const [scope, key] of studioBehaviorBindingGroups) {
    const attachments = after[key];
    if (!attachments?.length) continue;
    const programs = studioScopedPrograms(attachments, definitions, scope);
    const byDefinition = new Map(
      [...programs].map(([id, program]) => [
        id,
        {
          defaults: new Map(
            program.parameters.map(({ name, defaultValue }) => [name, defaultValue]),
          ),
          comparisons: [...studioBehaviorEventReferences(program)].filter(
            ({ target, field, point }) =>
              (point && removedText.size) ||
              (field && removedFields.size) ||
              (!point && !field && removed[target]?.size),
          ),
        },
      ]),
    );
    for (const attachment of attachments) {
      const { definitionId, parameters } = attachment;
      const program = byDefinition.get(definitionId);
      if (!program) continue;
      const hasReference = program.comparisons.some((reference) => {
        if (reference.computed) {
          if (reference.point && removedText.size) usesPoint = true;
          else if (reference.field) usesField = true;
          return true;
        }
        const { target, literals, parameters: used } = reference;
        const ids = reference.point
          ? removedText
          : reference.field
            ? removedFields
            : removed[target]!;
        const affected = reference.point ? affectedTextCast : affectedCast;
        const found =
          (reference.self &&
            (('spriteId' in attachment && ids.has(attachment.spriteId)) ||
              ('castId' in attachment && affected.has(attachment.castId)))) ||
          [...literals].some(({ value }) => ids.has(value)) ||
          [...used].some((name) => {
            const value = Object.hasOwn(parameters, name)
              ? parameters[name]
              : program.defaults.get(name);
            return typeof value === 'string' && ids.has(value);
          });
        if (found && reference.point) usesPoint = true;
        else if (found && reference.field) usesField = true;
        return found;
      });
      if (hasReference) references.add(label(attachment));
    }
  }
  if (references.size)
    return `This removal could break ${usesPoint ? 'a text sprite reference' : usesField ? 'an editable field reference' : 'an event comparison or a shared event ID'} in ${[...references].join(', ')}. Update those references or detach the Behaviors first.`;
}
