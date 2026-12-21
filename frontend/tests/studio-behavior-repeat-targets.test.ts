import { expect, it } from 'vitest';
import { compileStudioBehavior } from '../src/behaviors/language';
import {
  studioBehaviorTargetsBody,
  studioBehaviorTargetsExploreControl,
  studioExploreParameters,
} from '../src/studio/behavior-references';

const first = crypto.randomUUID();
const second = crypto.randomUUID();
const other = crypto.randomUUID();
function script(source: string) {
  const built = compileStudioBehavior(source, 4, 'movie');
  if (!built.ok) throw Error(JSON.stringify(built.error));
  return built.program;
}

it('protects bodies reached through a list bound to either a typed or inferred loop variable', () => {
  for (const declaration of ['', 'local id as text = ""']) {
    const program = script(`parameter peer as text
on movieStopped
  ${declaration}
  names = ["${first}", peer]
  repeat with id in names
    remove body id
  end repeat
end`);
    for (const id of [first, second, other])
      expect(studioBehaviorTargetsBody(program, { peer: second }, id)).toBe(id !== other);
  }
});

it('tracks iterator writes to a property across handlers and ignores keys and unrelated list variables', () => {
  const program = script(`property selected as text = ""
parameter route as text
on startMovie
  unused = ["${other}"]
  repeat with selected in ["${other}":route,#west:"${second}"]
    put selected
  end repeat
end
on movieStopped
  set control selected to false
end`);
  expect(studioExploreParameters(program).map(({ name }) => name)).toEqual(['route']);
  for (const id of [first, second, other])
    expect(studioBehaviorTargetsExploreControl(program, { route: first }, id)).toBe(id !== other);
});

it.each([
  `list of text = ["${first}", "${second}"]`,
  `list = ["${first}", "${second}"]`,
  `propList = ["${other}":"${first}",#next:"${second}"]`,
])('checks saved string values in %s', (definition) => {
  const program = script(`property controls as ${definition}
on startMovie
  repeat with id in controls
    set control id to false
  end repeat
end`);
  for (const id of [first, second, other])
    expect(studioBehaviorTargetsExploreControl(program, {}, id)).toBe(id !== other);
  const copy = structuredClone(program);
  expect(studioBehaviorTargetsExploreControl(copy, {}, first)).toBe(true);
  expect(studioBehaviorTargetsExploreControl(copy, {}, other)).toBe(false);
});
