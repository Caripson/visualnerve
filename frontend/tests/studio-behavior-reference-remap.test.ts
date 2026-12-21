import { describe, expect, it } from 'vitest';
import { getBehaviorLibrary, setBehaviorLibrary } from '../src/behaviors/document';
import { compileStudioBehavior, runBehavior } from '../src/behaviors/language';
import { blankGraph } from '../src/model/types';
import { removeStudioSprite, withStudioProject } from '../src/studio/authoring';
import { studioEventComparisonRemovalMessage } from '../src/studio/behavior-event-usage';
import {
  remapStudioBehaviorDefinitionReferences,
  remapStudioBehaviorParameter,
  StudioBehaviorReferenceRemapError,
  studioBehaviorParameterUses,
  studioFieldDependencies,
  studioFieldParameterRoles,
  studioPhysicsIdentityFilter,
} from '../src/studio/behavior-reference-remap';
import {
  studioBehaviorTargetsBody,
  studioBehaviorTargetsExploreControl,
} from '../src/studio/behavior-references';
import {
  createStudioIdMap,
  emptyStudioProject,
  getStudioProject,
  validateStudioGraph,
} from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import { createStudioPhysicsExample } from '../src/studio/physics-examples';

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
const recipientPath = 'diagram.settings.studio.frameBehaviors.0.parameters.recipient';

function definition(source: string, draftSource?: string) {
  return { id: 'my-behavior', name: 'Copied Behavior', version: 4, source, draftSource };
}

it('keeps panorama node numbers and camera readings separate from sprite IDs on copy', () => {
  const saved = definition(`on nodeEnter
  if event.spriteId == "${original}" and panoramaNode(event.spriteId) == 1 and pan(event.spriteId) == 0.0 then
    set tilt of sprite event.spriteId to 5
  end if
end`);
  const copy = remapStudioBehaviorDefinitionReferences(saved, {
    sprites: new Map([[original, sprite]]),
  });
  expect(copy.source).toBe(saved.source.replace(original, sprite));
});

function boundFrame(source: string, parameters: Record<string, string>, draftSource?: string) {
  const saved = definition(source, draftSource);
  const graph = setBehaviorLibrary(blankGraph('Behavior reference copy'), {
    definitions: [saved],
    bindings: [],
  });
  return withStudioProject(graph, {
    ...emptyStudioProject(),
    cast: [{ id: control, name: 'Actor', content: { kind: 'shape', shape: 'rectangle' } }],
    sprites: [
      {
        id: original,
        name: 'Actor 1',
        castId: control,
        opacity: 1,
        transform: { xPx: 0, yPx: 0, widthPx: 40, heightPx: 40, rotationRad: 0 },
      },
    ],
    scenes: [{ id: scene, name: 'Score', frameCount: 30 }],
    frameBehaviors: [
      { id: sender, sceneId: scene, frame: 0, definitionId: saved.id, parameters, enabled: true },
    ],
    cues: [{ id: span, sceneId: scene, frame: 1, action: { kind: 'wait', signal: original } }],
  });
}

function frameActions(graph: ReturnType<typeof boundFrame>) {
  const project = getStudioProject(graph)!;
  const saved = getBehaviorLibrary(graph).definitions[0];
  const compiled = compileStudioBehavior(saved.source, saved.version, 'frame');
  if (!compiled.ok) throw new Error(compiled.error.message);
  const frame = project.frameBehaviors![0];
  return runBehavior(compiled.program, frame.parameters, {
    kind: 'frameEntered',
    sceneId: frame.sceneId,
    frame: frame.frame,
    tick: 0,
    arrivalOrdinal: 1,
  });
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
  it('updates case labels and inline conditions in a cloned frame without changing the displayed text', () => {
    const source = `on frameEntered
  case event.sceneId of
    "${original}", "${scene}": if event.sceneId = "${scene}" then signal score "${scene}"
    otherwise: signal score "unexpected"
  end case
end`;
    const graph = boundFrame(source, {});
    const copy = remapStudioGraph(graph, new Map(), { clone: true });
    const destination = getStudioProject(copy)!.scenes[0].id;
    expect(destination).not.toBe(scene);
    expect(getBehaviorLibrary(copy).definitions[0].source).toContain(
      `"${destination}": if event.sceneId = "${destination}" then signal score "${scene}"`,
    );
    expect(frameActions(copy)).toMatchObject({ ok: true, actions: [{ signal: scene }] });
  });

  it('reaches ID targets behind symbol labels, fallbacks and else if branches', () => {
    const source = `on frameEntered
  case #north of
    #north: remove body "${original}"
    otherwise:
      if false then remove body "${originalAlternate}"
      else if true then set control "${original}" to false
      end if
  end case
end`;
    const saved = definition(source, source);
    const copy = remapStudioBehaviorDefinitionReferences(saved, maps);
    expect(copy.source).toBe(
      source
        .replace(original, body)
        .replace(originalAlternate, bodyAlternate)
        .replace(original, control),
    );
    expect(copy.draftSource).toBe(copy.source);
    const compiled = compileStudioBehavior(source, 4, 'frame');
    if (!compiled.ok) throw Error(compiled.error.message);
    expect(studioBehaviorTargetsBody(compiled.program, {}, originalAlternate)).toBe(true);
    expect(studioBehaviorTargetsExploreControl(compiled.program, {}, original)).toBe(true);
  });

  it('considers all labels together before rewriting a shared case selector', () => {
    const source = (labels: string) =>
      definition(`on spriteContactBegin
  case "${original}" of
    ${labels}: put "same"
  end case
end`);
    const two = source('event.bodyId, event.otherBodyId');
    expect(remapStudioBehaviorDefinitionReferences(two, maps).source).toBe(
      two.source.replace(original, body),
    );
    for (const labels of [
      'event.bodyId, event.sceneId',
      'event.sceneId, event.bodyId',
      `event.bodyId, "${original}"`,
      'event.bodyId, lower("literal")',
    ])
      expect(() => remapStudioBehaviorDefinitionReferences(source(labels), maps)).toThrow(
        StudioBehaviorReferenceRemapError,
      );
  });

  it('keeps repeat while scene guards live when copying a frame and preserves its display text', () => {
    const source = `on frameEntered
  repeat while event.sceneId = "${scene}"
    signal score "${scene}"
    exit repeat
  end repeat
end`;
    const graph = boundFrame(source, {});
    const copy = remapStudioGraph(graph, new Map(), { clone: true });
    const destination = getStudioProject(copy)!.scenes[0].id;
    expect(destination).not.toBe(scene);
    expect(getBehaviorLibrary(copy).definitions[0].source).toBe(source.replace(scene, destination));
    expect(frameActions(copy)).toMatchObject({ ok: true, actions: [{ signal: scene }] });
  });

  it('maps only values through list aliases, loop properties and inferred loop variables', () => {
    const source = `property selected as text = ""
on frameEntered
  local choices as list of text = ["${original}", "${originalAlternate}"]
  repeat with selected in choices
    remove body selected
  end repeat
  repeat with place in ["${original}": "${original}", #other: "${originalAlternate}"]
    remove body place
  end repeat
  repeat with location in [event.sceneId]
    if location = "${original}" then exit repeat
  end repeat
end`;
    const expected = source
      .replace(`["${original}", "${originalAlternate}"]`, `["${body}", "${bodyAlternate}"]`)
      .replace(
        `: "${original}", #other: "${originalAlternate}"`,
        `: "${body}", #other: "${bodyAlternate}"`,
      )
      .replace(`location = "${original}"`, `location = "${scene}"`);
    const copy = remapStudioBehaviorDefinitionReferences(definition(source), maps);
    expect(copy.source).toBe(expected);
  });

  it.each([
    ['list of text', `["${original}", "${originalAlternate}"]`],
    ['list', `["${original}", "${originalAlternate}"]`],
    ['propList', `["${original}": "${original}", #second: "${originalAlternate}"]`],
  ])('remaps item values in a stored %s without changing keys', (type, items) => {
    const source = `property choices as ${type} = ${items}
on frameEntered
  repeat with selected in choices
    remove body selected
  end repeat
end`;
    const expected = source
      .replace(`"${original}",`, `"${body}",`)
      .replace(originalAlternate, bodyAlternate);
    expect(remapStudioBehaviorDefinitionReferences(definition(source), maps).source).toBe(expected);
  });

  it('forwards a parameter through list values unless the loop displays it too', () => {
    function destination(extra: string) {
      const source = `parameter recipient as text
on frameEntered
  repeat with item in [recipient]
    if item == event.sceneId then next repeat
    ${extra}
  end repeat
end`;
      const compiled = compileStudioBehavior(source);
      if (!compiled.ok) throw new Error(compiled.error.message);
      const use = studioBehaviorParameterUses(compiled.program).get('recipient');
      return remapStudioBehaviorParameter(original, use, undefined, maps);
    }
    expect(destination('')).toBe(scene);
    expect(() => destination('put item')).toThrow(/ordinary text/);
  });

  it('protects a parameter used as both a property key and an iterated value', () => {
    const source = `parameter recipient as text
on frameEntered
  local choices as propList = [recipient: recipient]
  repeat with item in choices
    if item == event.sceneId then next repeat
  end repeat
end`;
    const compiled = compileStudioBehavior(source);
    if (!compiled.ok) throw new Error(compiled.error.message);
    const use = studioBehaviorParameterUses(compiled.program).get('recipient');
    expect(() => remapStudioBehaviorParameter(original, use, undefined, maps)).toThrow(
      /ordinary text/,
    );
  });

  it.each([
    `repeat while event.sceneId = lower("${original}")\n    exit repeat`,
    `repeat with selected in [lower("${original}")]\n    remove body selected`,
    `local ids as list of text = ["${original}"]\n  append ids, "${originalAlternate}"\n  repeat with selected in ids\n    remove body selected`,
  ])('rejects computed loop references in %s', (loop) => {
    const saved = definition(`on frameEntered\n  ${loop}\n  end repeat\nend`);
    expect(() => remapStudioBehaviorDefinitionReferences(saved, maps)).toThrow(/computed ID/);
    expect(remapStudioBehaviorDefinitionReferences(saved, { sprites: maps.sprites })).toBe(saved);
  });

  it.each(['put choices', 'put selected'])('protects ordinary text in %s', (extra) => {
    const source = `on frameEntered
  local choices as list of text = ["${original}", "${originalAlternate}"]
  repeat with selected in choices
    remove body selected
    ${extra}
  end repeat
end`;
    expect(() => remapStudioBehaviorDefinitionReferences(definition(source), maps)).toThrow(
      /shares a value/,
    );
  });

  it('remaps both sides of logical assignments and guards, preserving ordinary text', () => {
    const source = `property seen as boolean = false
on spriteContactBegin
  local hit as boolean = event.otherBodyId == "${original}" or not "${original}" != event.colliderId
  set seen to not event.sceneId == "${original}" and "${original}" == event.spanId
  if not hit or event.spriteId == "${original}" and event.contactId == "${original}" then
    signal score "${original}"
  end if
end`;
    const compiled = compileStudioBehavior(source);
    if (!compiled.ok) throw new Error(compiled.error.message);
    expect(studioPhysicsIdentityFilter(compiled.program, original, collider)({})).toBe(true);
    expect(studioPhysicsIdentityFilter(compiled.program, body, original)({})).toBe(true);
    expect(studioPhysicsIdentityFilter(compiled.program, body, collider)({})).toBe(false);
    const copy = remapStudioBehaviorDefinitionReferences(definition(source, source), maps);
    expect(copy.source).toBe(`property seen as boolean = false
on spriteContactBegin
  local hit as boolean = event.otherBodyId == "${body}" or not "${collider}" != event.colliderId
  set seen to not event.sceneId == "${scene}" and "${span}" == event.spanId
  if not hit or event.spriteId == "${sprite}" and event.contactId == "${original}" then
    signal score "${original}"
  end if
end`);
    expect(copy.draftSource).toBe(copy.source);
  });

  it('rewrites nested comparisons at each use of a shared text alias', () => {
    const source = `on spriteContactBegin
  local label as text = "${original}"
  local hit as boolean = not ((label == event.sceneId or event.spanId == label) and not (event.spriteId == label))
  if hit or not (event.bodyId == label and (label == event.otherColliderId)) then
    signal score label
  end if
end`;
    const copy = remapStudioBehaviorDefinitionReferences(definition(source), maps);
    expect(copy.source).toBe(`on spriteContactBegin
  local label as text = "${original}"
  local hit as boolean = not (("${scene}" == event.sceneId or event.spanId == "${span}") and not (event.spriteId == "${sprite}"))
  if hit or not (event.bodyId == "${body}" and ("${collider}" == event.otherColliderId)) then
    signal score label
  end if
end`);
  });

  it('follows comparisons in call arguments and returns without treating the boolean as an ID', () => {
    const source = `parameter destination as text
function allowed(ready as boolean) as boolean
  return ready and not (fieldFocus() == "${original}")
end function
on spriteEntered
  local matched as boolean = allowed(event.sceneId == destination or not (event.spriteId == "${original}"))
  if matched then
    signal score "${original}"
  end if
end`;
    const copy = remapStudioBehaviorDefinitionReferences(definition(source), maps);
    expect(copy.source).toContain(`not (fieldFocus() == "${sprite}")`);
    expect(copy.source).toContain(
      `allowed(event.sceneId == destination or not (event.spriteId == "${sprite}"))`,
    );
    expect(copy.source).toContain(`signal score "${original}"`);
    const compiled = compileStudioBehavior(copy.source);
    if (!compiled.ok) throw new Error(compiled.error.message);
    const uses = studioBehaviorParameterUses(compiled.program);
    expect(remapStudioBehaviorParameter(original, uses.get('destination'), undefined, maps)).toBe(
      scene,
    );
  });

  it('protects ID parameters also compared with ordinary text inside a stored boolean', () => {
    const source = `parameter destination as text
on frameEntered
  local current as boolean = event.sceneId == destination or not destination == "default"
end`;
    const compiled = compileStudioBehavior(source);
    if (!compiled.ok) throw new Error(compiled.error.message);
    const uses = studioBehaviorParameterUses(compiled.program);
    expect(() =>
      remapStudioBehaviorParameter(original, uses.get('destination'), undefined, maps),
    ).toThrow(/ordinary text/);
  });

  it('protects computed comparisons on the short-circuited side even outside an if', () => {
    const source = `on frameEntered
  local current as boolean = true or event.sceneId == lower("${original}")
end`;
    const graph = boundFrame(source, {});
    const after = getStudioProject(graph)!;
    const before = {
      ...after,
      scenes: [...after.scenes, { id: original, name: 'Old', frameCount: 1 }],
    };
    expect(studioEventComparisonRemovalMessage(graph, before, after)).toContain('Copied Behavior');
    expect(() => remapStudioBehaviorDefinitionReferences(definition(source), maps)).toThrow(
      /computed ID/,
    );
  });

  it('updates constraint comparisons while keeping drag permission and unrelated text intact', () => {
    const source = `on spritePointer
  local rail as text = spriteConstraint(event.spriteId)
  if moveableSprite(event.spriteId) and rail == "${original}" then
    set moveableSprite of sprite to false
    signal score "${original}"
  end if
end`;
    const copy = remapStudioBehaviorDefinitionReferences(definition(source, source), maps);
    expect(copy.source).toBe(source.replace(original, sprite));
    expect(copy.draftSource).toBe(copy.source);
  });

  it('remaps both a geometry source and a parameter compared with its constraint', () => {
    const compiled = compileStudioBehavior(`parameter card as text
parameter rail as text
on frameEntered
  if moveableSprite(card) and spriteConstraint(card) == rail then
    set moveableSprite of channel 1 to false
  end if
end`);
    if (!compiled.ok) throw new Error(compiled.error.message);
    const uses = studioBehaviorParameterUses(compiled.program);
    for (const name of ['card', 'rail'])
      expect(remapStudioBehaviorParameter(original, uses.get(name), undefined, maps)).toBe(sprite);
  });

  it('updates literal field IDs, focus comparisons and aliases without rewriting the field contents', () => {
    const source = `property destination as text = "${original}"
on spriteEntered
  if fieldFocus() == "${original}" then
    set fieldFocus to destination
  end if
  if fieldText(event.spriteId) == "${original}" then
    set fieldText of sprite to fieldText("${original}")
    set selectedText of sprite to selectedText("${original}")
    local weight as text = selectionStyle("${original}", "fontWeight")
  end if
end`;
    const saved = definition(source);
    const copy = remapStudioBehaviorDefinitionReferences(saved, { sprites: maps.sprites });
    expect(copy.source).toContain(`if fieldFocus() == "${sprite}"`);
    expect(copy.source).toContain(`set fieldFocus to "${sprite}"`);
    expect(copy.source).toContain(`if fieldText(event.spriteId) == "${original}"`);
    expect(copy.source).toContain(`set fieldText of sprite to fieldText("${sprite}")`);
    expect(copy.source).toContain(`set selectedText of sprite to selectedText("${sprite}")`);
    expect(copy.source).toContain(`selectionStyle("${sprite}", "fontWeight")`);
    const compiled = compileStudioBehavior(copy.source);
    if (!compiled.ok) throw new Error(compiled.error.message);
    expect(studioFieldDependencies(compiled.program)({})).toEqual({
      ids: new Set([sprite]),
      computed: false,
    });
  });

  it.each([
    ['lineCount', ''],
    ['lineHeight', ', 1'],
    ['pageHeight', ''],
    ['linePosToLocV', ', 2'],
    ['locVToLinePos', ', 25'],
  ])('tracks %s even when it is the only field dependency', (reader, position) => {
    const source = `parameter page as text
on frameEntered
  local target as text = "${original}"
  local n as number = ${reader}(target${position}) + ${reader}(page${position})
  signal score "${original}"
end`;
    const copy = remapStudioBehaviorDefinitionReferences(definition(source), {
      sprites: maps.sprites,
    });
    expect(copy.source).toContain(`${reader}("${sprite}"${position})`);
    expect(copy.source).toContain(`signal score "${original}"`);
    const compiled = compileStudioBehavior(copy.source);
    if (!compiled.ok) throw new Error(compiled.error.message);
    const uses = studioBehaviorParameterUses(compiled.program);
    expect(remapStudioBehaviorParameter(original, uses.get('page'), undefined, maps)).toBe(sprite);
    expect(studioFieldDependencies(compiled.program)({ page: originalAlternate })).toEqual({
      ids: new Set([sprite, originalAlternate]),
      computed: false,
    });
  });

  it('remaps point targets through aliases and keeps ordinary field IDs distinct', () => {
    const source = `parameter caption as text
parameter field as text
on frameEntered
  local target as text = "${original}"
  local n as number = pointToWord(target,point(1,2))
  local name as text = pointToLink(caption,point(1,2))
  local label as text = fieldText(field)
  signal score "${original}"
end`;
    const copy = remapStudioBehaviorDefinitionReferences(definition(source), {
      sprites: maps.sprites,
    });
    expect(copy.source).toContain(`pointToWord("${sprite}",point(1,2))`);
    expect(copy.source).toContain(`signal score "${original}"`);
    const compiled = compileStudioBehavior(copy.source);
    if (!compiled.ok) throw new Error(compiled.error.message);
    expect(studioFieldParameterRoles(compiled.program)).toEqual(
      new Map([
        ['field', 'read'],
        ['caption', 'point'],
      ]),
    );
    expect(
      studioFieldDependencies(compiled.program)({ caption: originalAlternate, field: body }),
    ).toEqual({
      ids: new Set([sprite, originalAlternate, body]),
      pointIds: new Set([sprite, originalAlternate]),
      computed: false,
    });
  });

  it.each(['event.spriteId', 'fieldFocus()', 'concat("abc","def")'])(
    'observes dynamic point targets for %s',
    (target) => {
      const compiled = compileStudioBehavior(`on spriteEntered
  local n as number = locToCharPos(${target},point(1,2))
end`);
      if (!compiled.ok) throw new Error(compiled.error.message);
      expect(studioFieldDependencies(compiled.program)({})).toEqual({
        ids: new Set(),
        computed: target.startsWith('concat'),
        allTextPoints: true,
      });
    },
  );

  it('observes point targets through shared readers and inherited timer handlers', () => {
    const source = `parent
function tick() as number
  return pointToChar("${original}",point(1,2))
end function`;
    for (const action of [
      'call "tick", box',
      'start timer "step" after 1 ms to instance box handler "tick"',
    ]) {
      const compiled = compileStudioBehavior(
        `instance box = new "child"
on startMovie
  ${action}
end`,
        4,
        'movie',
        [
          { id: 'base', source, version: 4 },
          { id: 'child', source: 'parent extends "base"', version: 4 },
        ],
      );
      if (!compiled.ok) throw new Error(compiled.error.message);
      expect(studioFieldDependencies(compiled.program)({})).toMatchObject({
        allTextPoints: true,
        computed: true,
      });
    }
  });

  it('updates all scroll targets, including aliased and saved references, without replacing ordinary text', () => {
    const source = `parameter page as text
on frameEntered
  local target as text = "${original}"
  scrollByLine target, 1
  scrollByPage page, 2
  set scrollTop of "${original}" to scrollTop("${original}") + 12
  signal score "${original}"
end`;
    const copy = remapStudioBehaviorDefinitionReferences(definition(source), {
      sprites: maps.sprites,
    });
    expect(copy.source).toContain(`scrollByLine "${sprite}", 1`);
    expect(copy.source).toContain(`set scrollTop of "${sprite}" to scrollTop("${sprite}") + 12`);
    expect(copy.source).toContain(`signal score "${original}"`);
    const compiled = compileStudioBehavior(copy.source);
    if (!compiled.ok) throw new Error(compiled.error.message);
    const uses = studioBehaviorParameterUses(compiled.program);
    expect(remapStudioBehaviorParameter(original, uses.get('page'), undefined, maps)).toBe(sprite);
    expect(studioFieldDependencies(compiled.program)({ page: originalAlternate })).toEqual({
      ids: new Set([sprite, originalAlternate]),
      computed: false,
    });
  });

  it('does not silently rewrite ordinary text when the field ID parameter has two uses', () => {
    const graph = boundFrame(
      `parameter next as text
on frameEntered
  set fieldFocus to next
  signal score next
end`,
      { next: original },
    );
    expect(() => remapStudioGraph(graph, new Map(), { clone: true })).toThrow(/ordinary text/);
  });

  it('accounts for scroll reads in inherited timer callbacks without sampling overridden methods', () => {
    const base = {
      id: 'base',
      version: 4,
      source: `parent
function tick() as number
  return scrollTop("${original}")
end function
function unrelated(value as number) as number
  return scrollTop("${original}") + value
end function`,
    };
    for (const overridden of [false, true]) {
      const child = {
        id: 'child',
        version: 4,
        source:
          'parent extends "base"\n' +
          (overridden ? 'function tick() as number\n return 0\nend function' : ''),
      };
      const compiled = compileStudioBehavior(
        `instance box = new "child"
on startMovie
  start timer "tick" every 10 ms to instance box handler "tick"
end`,
        4,
        'movie',
        [base, child],
      );
      if (!compiled.ok) throw new Error(compiled.error.message);
      expect(!!compiled.program.usesFieldScroll).toBe(!overridden);
      expect(studioFieldDependencies(compiled.program)({}).computed).toBe(!overridden);
    }
  });

  it('tracks field reads in inherited methods without widening the selection for overrides', () => {
    const base = {
      id: 'base',
      version: 4,
      name: 'Base',
      source: `parent
function label(id as text) as text
  return fieldText(id)
end function`,
    };
    const child = {
      id: 'child',
      version: 4,
      source: `parent extends "base"
function label(id as text) as text
  return "hidden"
end function`,
    };
    for (const command of ['call', 'callAncestor']) {
      const compiled = compileStudioBehavior(
        `instance box = new "child"
on spriteEntered
  set fieldText of sprite to fieldText(event.spriteId)
  ${command} "label", box, "${original}"
end`,
        4,
        'sprite',
        [base, child],
      );
      if (!compiled.ok) throw new Error(compiled.error.message);
      expect(studioFieldDependencies(compiled.program)({}).computed).toBe(
        command === 'callAncestor',
      );
    }
    expect(() => remapStudioBehaviorDefinitionReferences(base, { sprites: maps.sprites })).toThrow(
      /computed ID/,
    );
  });

  it('protects computed body and control targets, without changing unrelated IDs', () => {
    const source = `parameter destination as text
function selectId(value as text) as text
  return value
end function
on frameEntered
  apply force 1 -2 to body selectId(destination)
  local selected as text = concat("${original}", "")
  set control selected to false
end`;
    const saved = definition(source);
    const compiled = compileStudioBehavior(source);
    if (!compiled.ok) throw new Error(compiled.error.message);
    const bindings = { destination: original };
    expect(studioBehaviorTargetsBody(compiled.program, bindings, original)).toBe(true);
    expect(studioBehaviorTargetsExploreControl(compiled.program, bindings, original)).toBe(true);
    expect(studioBehaviorParameterUses(compiled.program).get('destination')!.targets.size).toBe(0);
    expect(() => remapStudioBehaviorDefinitionReferences(saved, { bodies: maps.bodies })).toThrow(
      expect.objectContaining({ line: 6, message: expect.stringContaining('computed ID') }),
    );
    expect(() =>
      remapStudioBehaviorDefinitionReferences(saved, { exploreControls: maps.exploreControls }),
    ).toThrow(expect.objectContaining({ line: 7 }));
    expect(
      remapStudioBehaviorDefinitionReferences(saved, {
        sprites: maps.sprites,
        bodies: new Map([[original, original]]),
      }),
    ).toBe(saved);
  });

  it('treats globals as computed targets even through local aliases and properties', () => {
    const saved = definition(`global destination as text = ""
property remembered as text = ""
on frameEntered
  local selected as text = destination
  set remembered to selected
  remove body selected
  set control remembered to false
end`);
    const compiled = compileStudioBehavior(saved.source);
    if (!compiled.ok) throw new Error(compiled.error.message);
    expect(studioBehaviorTargetsBody(compiled.program, {}, body)).toBe(true);
    expect(studioBehaviorTargetsExploreControl(compiled.program, {}, control)).toBe(true);
    for (const domain of [{ bodies: maps.bodies }, { exploreControls: maps.exploreControls }])
      expect(() => remapStudioBehaviorDefinitionReferences(saved, domain)).toThrow(/computed ID/);
    expect(remapStudioBehaviorDefinitionReferences(saved, { sprites: maps.sprites })).toBe(saved);
  });

  it.each([
    'local current as text = event.sceneId\n  set previous to current',
    'if event.sceneId == previous then\n    signal score "again"\n  end if',
  ])('protects scene identity flowing through shared globals in %s', (body) => {
    const source = `global previous as text = ""
on frameEntered
  ${body}
end`;
    const graph = boundFrame(source, {});
    const after = getStudioProject(graph)!;
    const before = {
      ...after,
      scenes: [...after.scenes, { id: original, name: 'Old', frameCount: 2 }],
    };
    expect(studioEventComparisonRemovalMessage(graph, before, after)).toContain('Copied Behavior');
    expect(() => remapStudioGraph(graph, new Map(), { clone: true })).toThrow(/computed ID/);
  });

  it('allows ordinary counters but protects recipient parameters also stored as global text', () => {
    const safe = definition(
      'global visits as number = 0\non frameEntered\n  set visits to visits + 1\nend',
    );
    expect(compileStudioBehavior(safe.source).ok).toBe(true);
    expect(remapStudioBehaviorDefinitionReferences(safe, maps)).toBe(safe);
    const graph = boundFrame(
      `parameter recipient as text
global lastRecipient as text = ""
on frameEntered
  set lastRecipient to recipient
  send "ready" to sprite recipient
end`,
      { recipient: original },
    );
    expect(() => remapStudioGraph(graph, new Map(), { clone: true })).toThrow(/ordinary text/);
  });

  it.each([
    'call "label", [left, right], current',
    'call current, left, "label"',
    'callAncestor "label", left, current',
    'signal score left.ancestor.label(current)',
  ])('guards scene IDs passed to inherited methods via %s', (command) => {
    const base = {
      id: 'base',
      name: 'Base',
      version: 4,
      source: `parent
function label(value as text) as text
  if value == "${scene}" then
    return "start"
  end if
  return "stop"
end function`,
    };
    const child = {
      id: 'child',
      name: 'Child',
      version: 4,
      source: 'parent extends "base"\nfunction title() as text\n  return "Title"\nend function',
    };
    const saved = definition(`instance left = new "child"
instance right = new "child"
on frameEntered
  local current as text = event.sceneId
  ${command}
end`);
    const definitions = [saved, child, base];
    const compiled = compileStudioBehavior(saved.source, 4, 'frame', definitions);
    if (!compiled.ok) throw new Error(compiled.error.message);
    expect(() => remapStudioBehaviorDefinitionReferences(saved, maps, false, definitions)).toThrow(
      /computed ID/,
    );
    expect(
      remapStudioBehaviorDefinitionReferences(saved, { sprites: maps.sprites }, false, definitions),
    ).toBe(saved);
  });

  it('does not replace a mixed computed target with its property initializer', () => {
    const draft = `property choice as text = "${original}"
on frameEntered
  if event.frame == 2 then
    set choice to lower("${originalAlternate}")
  end if
  remove body choice
end`;
    const saved = definition('on frameEntered\nend', draft);
    expect(() => remapStudioBehaviorDefinitionReferences(saved, maps)).toThrow(
      expect.objectContaining({ field: 'draftSource', line: 4 }),
    );
  });

  it('tracks computed comparisons through collections and across event domains', () => {
    const source = `property seen as map of boolean = {}
on spriteContactBegin
  set seen to put(seen, event.otherColliderId, true)
  local known as boolean = has(seen, "${original}")
  if known then
    signal score "again"
  end if
end`;
    const saved = definition(source);
    const compiled = compileStudioBehavior(source);
    if (!compiled.ok) throw new Error(compiled.error.message);
    expect(studioPhysicsIdentityFilter(compiled.program, body, original)({})).toBe(true);
    expect(() => remapStudioBehaviorDefinitionReferences(saved, maps)).toThrow(
      expect.objectContaining({ line: 4 }),
    );
    expect(remapStudioBehaviorDefinitionReferences(saved, { bodies: maps.bodies })).toBe(saved);
  });

  it('protects scene comparisons during removal and copy, leaving ordinary text untouched', () => {
    const source = `on frameEntered
  if event.sceneId == lower("${original}") then
    signal score "current"
  end if
end`;
    const graph = boundFrame(source, {});
    const after = getStudioProject(graph)!;
    const before = {
      ...after,
      scenes: [...after.scenes, { id: original, name: 'Old', frameCount: 1 }],
    };
    expect(studioEventComparisonRemovalMessage(graph, before, after)).toContain('Copied Behavior');
    expect(() => remapStudioBehaviorDefinitionReferences(definition(source), maps)).toThrow(
      expect.objectContaining({ line: 2 }),
    );
    const ordinary = definition(source.replace('event.sceneId', '"a label"'));
    expect(remapStudioBehaviorDefinitionReferences(ordinary, maps)).toBe(ordinary);
  });

  it('finds comparisons inside nested helpers without running them', () => {
    const saved = definition(`function choose(value as text) as text
  if value == "${original}" then
    return "start"
  end if
  return "stop"
end function
function route(id as text) as text
  return choose(id)
end function
on frameEntered
  signal score route(event.sceneId)
end`);
    expect(() => remapStudioBehaviorDefinitionReferences(saved, maps)).toThrow(
      expect.objectContaining({ line: 8, message: expect.stringContaining('computed ID') }),
    );
    expect(remapStudioBehaviorDefinitionReferences(saved, { sprites: maps.sprites })).toBe(saved);
  });

  it('guards event IDs passed through a local helper to an imported function during copy and removal', () => {
    const shared = {
      id: 'shared',
      name: 'Filter',
      version: 4,
      source: `module
function label(value as text) as text
  if value == "${scene}" then
    return "start"
  end if
  return "stop"
end function`,
    };
    const source = `use "shared" as Filter
function route(id as text) as text
  return Filter.label(id)
end function
on frameEntered
  signal score route(event.sceneId)
end`;
    const graph = setBehaviorLibrary(boundFrame(source, {}), {
      definitions: [definition(source), shared],
      bindings: [],
    });
    const after = getStudioProject(graph)!;
    const before = {
      ...after,
      scenes: [...after.scenes, { id: original, name: 'Old', frameCount: 2 }],
    };
    expect(studioEventComparisonRemovalMessage(graph, before, after)).toContain('Copied Behavior');
    expect(() => remapStudioGraph(graph, new Map(), { clone: true })).toThrow(/computed ID/);
    after.frameBehaviors![0].definitionId = shared.id;
    expect(() => validateStudioGraph(graph)).toThrow(/attaching it directly/);
  });

  it('remaps direct IDs and checks message recipients in scripts using a shared module', () => {
    const shared = {
      id: 'shared',
      name: 'Labels',
      version: 4,
      source: 'module\nfunction title() as text\n  return "Title"\nend function',
    };
    const source = `use "shared" as Labels
parameter recipient as text
on frameEntered
  if event.sceneId == "${scene}" then
    send "ready" to sprite recipient
    signal score Labels.title()
  end if
end`;
    const graph = setBehaviorLibrary(boundFrame(source, { recipient: original }), {
      definitions: [definition(source, source + '\n'), shared],
      bindings: [],
    });
    const cloned = remapStudioGraph(graph, new Map(), { clone: true });
    const clone = getStudioProject(cloned)!;
    const updated = source.replace(scene, clone.scenes[0].id);
    expect(clone.frameBehaviors![0].parameters.recipient).toBe(clone.sprites[0].id);
    expect(getBehaviorLibrary(cloned).definitions).toEqual([
      definition(updated, updated + '\n'),
      shared,
    ]);
    clone.frameBehaviors![0].parameters.recipient = original;
    expect(() => validateStudioGraph(cloned)).toThrow(/message recipient/);
  });

  it('remaps every grouped recipient in order, preserving a separate text payload', () => {
    const graph = boundFrame('on frameEntered\nend', {});
    const project = getStudioProject(graph)!;
    project.sprites.push({ ...project.sprites[0], id: originalAlternate, name: 'Actor 2' });
    const binding = project.frameBehaviors![0];
    binding.parameters = { left: original, right: originalAlternate, detail: original };
    const source = `parameter left as text
parameter right as text
parameter detail as text
on frameEntered
  if event.frame == 0 then
    send "ready" to sprites [right, left, right] with detail after 10 ticks
  end if
end`;
    const saved = setBehaviorLibrary(graph, { definitions: [definition(source)], bindings: [] });
    const copy = remapStudioGraph(saved, new Map(), { clone: true });
    const cloned = getStudioProject(copy)!;
    const [left, right] = cloned.sprites;
    expect(cloned.frameBehaviors![0].parameters).toEqual({
      left: left.id,
      right: right.id,
      detail: original,
    });
    expect(frameActions(copy)).toMatchObject({
      ok: true,
      actions: [right, left, right].map(({ id }) => ({
        kind: 'spriteSend',
        spriteId: id,
        delayTicks: 10,
        payload: { type: 'text', value: original },
      })),
    });
    for (const recipient of [left, right])
      expect(() => removeStudioSprite(copy, recipient.id)).toThrow(/sends messages/);
    cloned.frameBehaviors![0].parameters.left = original;
    expect(() => validateStudioGraph(copy)).toThrow(/message recipient.*left/);
  });

  it('keeps message targets separate from opaque payloads across saved code and drafts', () => {
    const source = `parameter recipient as text
on frameEntered
  send "ready" to sprite recipient with 2
end`;
    const draft = source.replace('with 2', 'with recipient');
    const graph = boundFrame(source, { recipient: original }, draft);
    expect(() => remapStudioGraph(graph, new Map(), { clone: true })).toThrow(/ordinary text/);
    const shared = boundFrame(source.replace('with 2', 'with event.sceneId'), {
      recipient: original,
    });
    const after = getStudioProject(shared)!;
    const before = {
      ...after,
      scenes: [...after.scenes, { id: originalAlternate, name: 'Old', frameCount: 2 }],
    };
    expect(studioEventComparisonRemovalMessage(shared, before, after)).toContain('Copied Behavior');
    expect(() => remapStudioGraph(shared, new Map(), { clone: true })).toThrow(/computed ID/);
  });

  it('tracks event identities in every broadcast argument without creating fixed recipients', () => {
    const saved = definition(`property heard as boolean = false
on frameEntered
  local id as text = event.sceneId
  send "ready" to all sprites with 2, id, true after 5 ticks into heard
end`);
    const result = compileStudioBehavior(saved.source, 4, 'frame');
    if (!result.ok) throw new Error(result.error.message);
    expect(() => remapStudioBehaviorDefinitionReferences(saved, { scenes: maps.scenes })).toThrow(
      /computed ID/,
    );
    expect(remapStudioBehaviorDefinitionReferences(saved, { sprites: maps.sprites })).toBe(saved);
    const graph = boundFrame(saved.source, {});
    expect(() => removeStudioSprite(graph, original)).not.toThrow();
  });

  it.each(['event.textValue', 'textArgument(2)'])(
    'protects ID targets read through %s and allows ordinary message text',
    (argument) => {
      const saved = definition(`on spriteMessage
  local target as text = ${argument}
  if target == event.senderSpriteId then
    signal score "again"
  end if
  remove body target
  set control target to false
end`);
      const result = compileStudioBehavior(saved.source, 4, 'sprite');
      if (!result.ok) throw new Error(result.error.message);
      expect(studioBehaviorTargetsBody(result.program, {}, body)).toBe(true);
      expect(studioBehaviorTargetsExploreControl(result.program, {}, control)).toBe(true);
      for (const domain of [
        { sprites: maps.sprites },
        { bodies: maps.bodies },
        { exploreControls: maps.exploreControls },
      ])
        expect(() => remapStudioBehaviorDefinitionReferences(saved, domain)).toThrow(/computed ID/);
      const label = definition(`on spriteMessage\n  signal score ${argument}\nend`);
      expect(remapStudioBehaviorDefinitionReferences(label, maps)).toBe(label);
    },
  );

  it('remaps nested geometry readers, validates their IDs and preserves ordinary text', () => {
    const source = `parameter track as text
on frameEntered
  local x as number = constrainH(track, spriteX(track) + 1)
  if x < spriteRight(track) then
    signal score "ready"
  end if
end`;
    const graph = boundFrame(source, { track: original });
    const copy = remapStudioGraph(graph, new Map(), { clone: true });
    const project = getStudioProject(copy)!;
    expect(project.sprites[0].id).not.toBe(original);
    expect(project.frameBehaviors![0].parameters.track).toBe(project.sprites[0].id);
    expect(() => removeStudioSprite(graph, original)).toThrow(/Copied Behavior/);
    project.frameBehaviors![0].parameters.track = original;
    expect(() => validateStudioGraph(copy)).toThrow(/Stage sprite.*track/);
    const ambiguous = boundFrame(source.replace('"ready"', 'track'), { track: original });
    expect(() => remapStudioGraph(ambiguous, new Map(), { clone: true })).toThrow(/ordinary text/);
    const shadowed = boundFrame(
      `parameter track as text
function spriteX(name as text) as number
  return 3
end function
on frameEntered
  local x as number = spriteX(track)
end`,
      { track: original },
    );
    expect(
      getStudioProject(remapStudioGraph(shadowed, new Map(), { clone: true }))!.frameBehaviors![0]
        .parameters.track,
    ).toBe(original);
  });

  it('retargets a named timer to the copied sprite and preserves its ordinary name', () => {
    const source = `parameter recipient as text
on frameEntered
  start timer "${original}" every 250 ms to sprite recipient
end`;
    const graph = boundFrame(source, { recipient: original });
    const copy = remapStudioGraph(graph, new Map(), { clone: true });
    const copiedId = getStudioProject(copy)!.sprites[0].id;
    expect(copiedId).not.toBe(original);
    expect(frameActions(copy)).toMatchObject({
      ok: true,
      actions: [{ kind: 'startTimer', name: original, spriteId: copiedId, periodMs: 250 }],
    });
    expect(() => removeStudioSprite(graph, original)).toThrow();
    const ambiguous = boundFrame(source.replace(`"${original}"`, 'recipient'), {
      recipient: original,
    });
    expect(() => remapStudioGraph(ambiguous, new Map(), { clone: true })).toThrow(
      /ordinary text|separate/,
    );
  });

  it('rejects a copied sprite target that also supplies a saved Score signal', () => {
    const graph = boundFrame(
      `parameter recipient as text
on frameEntered
  send "ready" to sprite recipient
  local signalName as text = recipient
  signal score signalName
end`,
      { recipient: original },
    );
    const snapshot = structuredClone(graph);
    expect(frameActions(graph)).toMatchObject({
      ok: true,
      actions: [
        { kind: 'spriteSend', spriteId: original },
        { kind: 'signalScore', signal: original },
      ],
    });
    const identity = createStudioIdMap();
    expect(() => remapStudioGraph(graph, new Map(), { clone: true, idMap: identity })).toThrow(
      expect.objectContaining({
        status: 409,
        code: 'STUDIO_BEHAVIOR_REFERENCE_AMBIGUOUS',
        issues: [expect.objectContaining({ path: recipientPath })],
        message: expect.stringContaining('separate'),
      }),
    );
    expect(graph).toEqual(snapshot);
    expect(identity).toEqual(createStudioIdMap());
    const unrelated = createStudioIdMap();
    unrelated.scenes.set(scene, originalAlternate);
    expect(frameActions(remapStudioGraph(graph, new Map(), { idMap: unrelated }))).toEqual(
      frameActions(graph),
    );
  });

  it('updates a dedicated target and preserves separately bound Score text with the same value', () => {
    const source = `parameter recipient as text
parameter signalName as text
on frameEntered
  send "ready" to sprite recipient
  signal score signalName
end`;
    const graph = boundFrame(source, { recipient: original, signalName: original });
    const copied = remapStudioGraph(graph, new Map(), { clone: true });
    const project = getStudioProject(copied)!;
    const newRecipient = project.sprites[0].id;
    expect(newRecipient).not.toBe(original);
    expect(project.frameBehaviors![0].parameters).toEqual({
      recipient: newRecipient,
      signalName: original,
    });
    expect(getBehaviorLibrary(copied).definitions[0].source).toBe(source);
    expect(project.cues![0].action).toEqual({ kind: 'wait', signal: original });
    expect(frameActions(copied)).toMatchObject({
      ok: true,
      actions: [
        { kind: 'spriteSend', spriteId: newRecipient },
        { kind: 'signalScore', signal: original },
      ],
    });
  });

  it('rejects a remapped default whose value also flows through instance state to a signal', () => {
    const source = `parameter floor as text = "${originalAlternate}"
property signalName as text = "ready"
on frameEntered
  set signalName to floor
  remove body floor
  signal score signalName
end`;
    const graph = boundFrame(source, {});
    const withBody = withStudioProject(graph, {
      ...getStudioProject(graph)!,
      physics: { id: body, pixelsPerMetre: 10, gravityMps2: 0 },
      bodies: [
        {
          id: originalAlternate,
          type: 'static',
          pose: { xM: 0, yM: 0, rotationRad: 0 },
          collider: { id: collider, kind: 'rectangle', widthM: 1, heightM: 1 },
          restitution: 0,
          friction: 0,
        },
      ],
    });
    expect(() => remapStudioGraph(withBody, new Map(), { clone: true })).toThrow(
      expect.objectContaining({
        code: 'STUDIO_BEHAVIOR_REFERENCE_AMBIGUOUS',
        issues: [
          expect.objectContaining({
            path: 'diagram.settings.studio.frameBehaviors.0.parameters.floor',
          }),
        ],
        message: expect.stringContaining('(6:16)'),
      }),
    );
  });

  it('rejects a binding change which would alter ordinary text in a compatible draft', () => {
    const source = `parameter recipient as text
on frameEntered
  send "ready" to sprite recipient
end`;
    const draft = `parameter recipient as text
on frameEntered
  if recipient == "${original}" then
    signal score "ready"
  end if
end`;
    const graph = boundFrame(source, { recipient: original }, draft);
    expect(() => remapStudioGraph(graph, new Map(), { clone: true })).toThrow(
      expect.objectContaining({
        code: 'STUDIO_BEHAVIOR_REFERENCE_AMBIGUOUS',
        issues: [expect.objectContaining({ path: recipientPath })],
        message: expect.stringContaining('draft (3:6)'),
      }),
    );
  });

  it('updates a safely bound target used by a compatible draft alone', () => {
    const source = `parameter recipient as text
on frameEntered
  signal score "ready"
end`;
    const draft = `parameter recipient as text
on frameEntered
  send "ready" to sprite recipient
end`;
    const graph = boundFrame(source, { recipient: original }, draft);
    const copied = remapStudioGraph(graph, new Map(), { clone: true });
    const project = getStudioProject(copied)!;
    expect(project.frameBehaviors![0].parameters.recipient).toBe(project.sprites[0].id);
    expect(getBehaviorLibrary(copied).definitions[0]).toMatchObject({ source, draftSource: draft });
    expect(frameActions(copied)).toEqual(frameActions(graph));
  });

  it('rejects a moving draft-only target declaration without adding a saved binding', () => {
    const source = 'on frameEntered\n  signal score "ready"\nend';
    const draft = `parameter activeScene as text = "${scene}"
on frameEntered
  if event.sceneId == activeScene then
    signal score "ready"
  end if
end`;
    const graph = boundFrame(source, {}, draft);
    expect(() => remapStudioGraph(graph, new Map(), { clone: true })).toThrow(
      expect.objectContaining({
        code: 'STUDIO_BEHAVIOR_REFERENCE_AMBIGUOUS',
        issues: [
          expect.objectContaining({
            path: 'diagram.settings.studio.frameBehaviors.0.parameters.activeScene',
          }),
        ],
        message: expect.stringContaining('needs a parameter in the saved source'),
      }),
    );
    expect(getStudioProject(graph)?.frameBehaviors?.[0].parameters).toEqual({});

    const referenceMaps = createStudioIdMap();
    referenceMaps.sprites.set(original, sprite);
    const copied = remapStudioGraph(graph, new Map(), { idMap: referenceMaps });
    expect(getStudioProject(copied)?.frameBehaviors?.[0].parameters).toEqual({});
    expect(getBehaviorLibrary(copied).definitions[0].draftSource).toBe(draft);
  });

  it('rejects a parameter whose remapped identity disagrees with an unchanged typed use', () => {
    const source = `parameter recipient as text
on frameEntered
  if event.sceneId == recipient then
    send "ready" to sprite recipient
  end if
end`;
    const referenceMaps = createStudioIdMap();
    referenceMaps.sprites.set(original, sprite);
    const graph = boundFrame(source, { recipient: original });
    expect(() => remapStudioGraph(graph, new Map(), { idMap: referenceMaps })).toThrow(
      expect.objectContaining({
        code: 'STUDIO_BEHAVIOR_REFERENCE_AMBIGUOUS',
        issues: [expect.objectContaining({ path: recipientPath })],
        message: expect.stringContaining('incompatible'),
      }),
    );
  });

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

  it('updates a comparison with a finite ordinary fallback and leaves unrelated text intact', () => {
    const source = `property contact as text = "no contact"
on spriteContactBegin
  if event.tick < 3000 then
    set contact to event.otherColliderId
  end if
  if "${original}" == contact then
    signal score "${original}"
  end if
end`;
    expect(remapStudioBehaviorDefinitionReferences(definition(source), maps).source).toBe(
      source.replace(`"${original}" == contact`, `"${collider}" == contact`),
    );
  });

  it.each([original, collider])('blocks a comparison whose fallback can match %s', (fallback) => {
    const source = `on spriteContactBegin
  local contact as text = event.otherColliderId
  if event.tick > 3000 then
    set contact to "${fallback}"
  end if
  if contact != "${original}" then
    signal score "contact"
  end if
end`;
    expect(() => remapStudioBehaviorDefinitionReferences(definition(source), maps)).toThrow(
      expect.objectContaining({ field: 'source', line: 6, column: 17 }),
    );
  });

  it('allows several event identity domains only when they agree on the replacement', () => {
    const source = `on spriteContactBegin
  local contact as text = event.otherColliderId
  if event.tick > 3000 then
    set contact to event.otherBodyId
  end if
  if contact == "${original}" then
    signal score "contact"
  end if
end`;
    expect(() => remapStudioBehaviorDefinitionReferences(definition(source), maps)).toThrow(
      expect.objectContaining({ field: 'source', line: 6, column: 17 }),
    );
    expect(
      remapStudioBehaviorDefinitionReferences(definition(source), {
        ...maps,
        bodies: maps.colliders,
      }).source,
    ).toBe(source.replace(original, collider));

    const disjoint = { ...maps, bodies: new Map([[originalAlternate, body]]) };
    expect(() => remapStudioBehaviorDefinitionReferences(definition(source), disjoint)).toThrow(
      expect.objectContaining({ field: 'source', line: 6, column: 17 }),
    );
    expect(remapStudioBehaviorDefinitionReferences(definition(source), disjoint, true).source).toBe(
      source.replace(original, collider),
    );
    const collision = { ...disjoint, bodies: new Map([[originalAlternate, collider]]) };
    expect(() =>
      remapStudioBehaviorDefinitionReferences(definition(source), collision, true),
    ).toThrow(expect.objectContaining({ field: 'source', line: 6, column: 17 }));
  });

  it('protects direct cross-domain comparisons when their known equality would change', () => {
    const saved = definition(`on spriteContactBegin
  if event.bodyId == event.colliderId then
    signal score "same ID"
  end if
end`);
    const bodies = new Map([[original, body]]);
    for (const colliderIds of [
      new Map([[original, collider]]),
      new Map([[originalAlternate, body]]),
    ]) {
      expect(() =>
        remapStudioBehaviorDefinitionReferences(saved, { bodies, colliders: colliderIds }),
      ).toThrow(expect.objectContaining({ field: 'source', line: 2, column: 6 }));
    }
    expect(
      remapStudioBehaviorDefinitionReferences(saved, {
        bodies,
        colliders: new Map([[originalAlternate, collider]]),
      }),
    ).toBe(saved);
  });

  it('uses the entire project identity map when a contact alias can hold either kind of ID', () => {
    const graph = createStudioPhysicsExample('bounce');
    const floor = getStudioProject(graph)!.bodies!.find(({ type }) => type === 'static')!;
    const library = getBehaviorLibrary(graph);
    const source = `on spriteContactBegin
  local contact as text = event.otherColliderId
  if event.tick > 3000 then
    set contact to event.otherBodyId
  end if
  if contact == "${floor.collider.id}" then
    signal score "${floor.collider.id}"
  end if
end`;
    const saved = setBehaviorLibrary(graph, {
      ...library,
      definitions: [{ ...library.definitions[0], source }],
    });
    const copied = remapStudioGraph(saved, new Map(), { clone: true });
    const copiedFloor = getStudioProject(copied)!.bodies!.find(({ type }) => type === 'static')!;
    expect(copiedFloor.collider.id).not.toBe(floor.collider.id);
    expect(getBehaviorLibrary(copied).definitions[0].source).toBe(
      source.replace(`== "${floor.collider.id}"`, `== "${copiedFloor.collider.id}"`),
    );
  });

  it('remaps a saved binding in a mixed comparison and attributes a conflicting draft', () => {
    const source = `parameter recipient as text
on frameEntered
  local current as text = event.sceneId
  if event.tick > 3000 then
    set current to "later"
  end if
  if current == recipient then
    signal score "${scene}"
  end if
end`;
    const identity = createStudioIdMap();
    identity.scenes.set(scene, originalAlternate);
    const safe = boundFrame(source, { recipient: scene });
    const copied = remapStudioGraph(safe, new Map(), { idMap: identity });
    expect(getStudioProject(copied)!.frameBehaviors![0].parameters.recipient).toBe(
      originalAlternate,
    );
    expect(getBehaviorLibrary(copied).definitions[0].source).toBe(source);

    const draft = source.replace('"later"', `"${scene}"`);
    const unsafe = boundFrame(source, { recipient: scene }, draft);
    expect(() => remapStudioGraph(unsafe, new Map(), { idMap: identity })).toThrow(
      expect.objectContaining({
        status: 409,
        code: 'STUDIO_BEHAVIOR_REFERENCE_AMBIGUOUS',
        issues: [expect.objectContaining({ path: recipientPath })],
        message: expect.stringContaining('draft'),
      }),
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
    const uses = studioBehaviorParameterUses(compiled.program);
    expect(
      Object.fromEntries(
        [...uses].map(([name, { targets }]) => [
          name,
          [...targets.keys()].flatMap((use) =>
            typeof use === 'string' ? [use] : [...use.targets],
          ),
        ]),
      ),
    ).toEqual({
      floor: ['bodies'],
      marker: ['markers'],
      step: ['scenes'],
      receiver: ['sprites'],
    });
    const saved = definition(source, `on spriteActivated\n  go to marker "${original}"\nend`);
    expect(remapStudioBehaviorDefinitionReferences(saved, maps)).toBe(saved);
  });
});
