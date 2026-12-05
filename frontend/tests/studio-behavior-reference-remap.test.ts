import { describe, expect, it } from 'vitest';
import { compileStudioBehavior } from '../src/behaviors/language';
import {
  remapStudioBehaviorDefinitionReferences,
  studioBehaviorReferenceParameters,
  StudioBehaviorReferenceRemapError,
} from '../src/studio/behavior-reference-remap';

const original = 'a0000000-0000-4000-8000-000000000001';
const body = 'b0000000-0000-4000-8000-000000000002';
const control = 'c0000000-0000-4000-8000-000000000003';
const collider = 'd0000000-0000-4000-8000-000000000004';
const sprite = 'e0000000-0000-4000-8000-000000000005';
const scene = 'f0000000-0000-4000-8000-000000000006';
const span = 'a0000000-0000-4000-8000-000000000007';
const sender = 'a0000000-0000-4000-8000-000000000008';
const originalAlternate = 'a0000000-0000-4000-8000-000000000009';
const bodyAlternate = 'b0000000-0000-4000-8000-000000000010';

function definition(source: string, draftSource?: string) {
  return { id: 'my-behavior', name: 'Copied Behavior', version: 4, source, draftSource };
}

const maps = {
  bodies: new Map([
    [original, body],
    [originalAlternate, bodyAlternate],
  ]),
  exploreControls: new Map([[original, control]]),
  colliders: new Map([[original, collider]]),
  sprites: new Map([[original, sprite]]),
  scenes: new Map([[original, scene]]),
  spans: new Map([[original, span]]),
  frameBehaviors: new Map([[original, sender]]),
};

describe('remapping Studio Behavior source references', () => {
  it('only rewrites typed literal tokens and preserves CRLF, whitespace, and UUID escape widths', () => {
    const raw = `\\u0061${original.slice(1)}`;
    const saved = [
      'on frameEntered',
      `  remove body "${raw}"  # ${original}`,
      `  set control "${original}" to false`,
      `  signal score "${raw}"`,
      'end',
      '',
    ].join('\r\n');
    const draft = `on frameEntered\r\n  remove body "${originalAlternate}"\r\nend`;
    expect(remapStudioBehaviorDefinitionReferences(definition(saved, draft), maps)).toEqual(
      definition(
        [
          'on frameEntered',
          `  remove body "\\u0062${body.slice(1)}"  # ${original}`,
          `  set control "${control}" to false`,
          `  signal score "${raw}"`,
          'end',
          '',
        ].join('\r\n'),
        `on frameEntered\r\n  remove body "${bodyAlternate}"\r\nend`,
      ),
    );
  });

  it('remaps both sides of identity comparisons using the event field type', () => {
    const source = `on spriteContactBegin
  if event.sceneId == "${original}" and "${original}" != event.spanId then
    if event.otherBodyId == "${original}" and event.bodyId != "${originalAlternate}" then
      if event.otherColliderId == "${original}" and "${original}" != event.colliderId then
        if event.spriteId == "${original}" and event.contactId == "${original}" then
          signal score "${original}"
        end if
      end if
    end if
  end if
end
on spriteMessage
  if event.senderSpriteId == "${original}" and event.senderBindingId != "${original}" then
    signal score "message"
  end if
end`;
    expect(remapStudioBehaviorDefinitionReferences(definition(source), maps).source).toBe(
      `on spriteContactBegin
  if event.sceneId == "${scene}" and "${span}" != event.spanId then
    if event.otherBodyId == "${body}" and event.bodyId != "${bodyAlternate}" then
      if event.otherColliderId == "${collider}" and "${collider}" != event.colliderId then
        if event.spriteId == "${sprite}" and event.contactId == "${original}" then
          signal score "${original}"
        end if
      end if
    end if
  end if
end
on spriteMessage
  if event.senderSpriteId == "${sprite}" and event.senderBindingId != "${sender}" then
    signal score "message"
  end if
end`,
    );
  });

  it('substitutes constant aliases at the target use while preserving ordinary reads', () => {
    const source = `property fixed as text = "${original}"
on spriteContactBegin
  local target as text = fixed
  local collided as text = event.otherBodyId
  if event.normalImpulseMilliNs > 0 then
    set collided to event.bodyId
  end if
  signal score target
  if collided == target then
    remove body target
    set control fixed to false
  end if
end`;
    const remapped = remapStudioBehaviorDefinitionReferences(definition(source), maps);
    expect(remapped.source).toBe(
      `property fixed as text = "${original}"
on spriteContactBegin
  local target as text = fixed
  local collided as text = event.otherBodyId
  if event.normalImpulseMilliNs > 0 then
    set collided to event.bodyId
  end if
  signal score target
  if collided == "${body}" then
    remove body "${body}"
    set control "${control}" to false
  end if
end`,
    );
  });

  it('remaps finite choices through shared local and persistent assignments when all uses agree', () => {
    const source = `property choice as text = "${original}"
on frameEntered
  if event.frame == 2 then
    local alternate as text = "${originalAlternate}"
    set choice to alternate
  end if
  remove body choice
end`;
    expect(remapStudioBehaviorDefinitionReferences(definition(source), maps).source).toBe(
      source.replace(original, body).replace(originalAlternate, bodyAlternate),
    );
  });

  it('attributes mixed finite targets and ordinary uses to the edited source field', () => {
    const source = `on frameEntered
  remove body "${original}"
end`;
    const draft = `on frameEntered
  local choice as text = "${original}"
  if event.frame == 2 then
    set choice to "${originalAlternate}"
  end if
  remove body choice
  set control choice to false
end`;
    for (const ambiguous of [
      draft,
      draft.replace('set control choice to false', 'signal score choice'),
    ]) {
      expect(() =>
        remapStudioBehaviorDefinitionReferences(definition(source, ambiguous), maps),
      ).toThrow(
        expect.objectContaining({
          constructor: StudioBehaviorReferenceRemapError,
          line: 6,
          column: 15,
          field: 'draftSource',
        }),
      );
    }
  });

  it('discovers typed parameters across aliases and keeps default and invalid draft source exact', () => {
    const source = `parameter floor as text = "${original}"
parameter receiver as text
parameter marker as text
parameter step as text
on spriteActivated
  send "next" to sprite receiver
  go to marker marker
  if event.sceneId == step then
    local destination as text = floor
    remove body destination
  end if
end`;
    const compiled = compileStudioBehavior(source);
    if (!compiled.ok) throw new Error(compiled.error.message);
    expect(studioBehaviorReferenceParameters(compiled.program)).toEqual(
      new Map([
        ['bodies', new Set(['floor'])],
        ['markers', new Set(['marker'])],
        ['scenes', new Set(['step'])],
        ['sprites', new Set(['receiver'])],
      ]),
    );
    const saved = definition(source, `on spriteActivated\n  go to marker "${original}"\nend`);
    expect(remapStudioBehaviorDefinitionReferences(saved, maps)).toBe(saved);
  });
});
