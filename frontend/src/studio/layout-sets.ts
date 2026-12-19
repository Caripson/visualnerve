import {
  defaultStudioPanelLayout,
  parseStudioPanelLayout,
  type StudioPanelLayoutV1,
} from './StudioDock';

export interface StudioLayoutSet {
  id: string;
  name: string;
  layout: StudioPanelLayoutV1;
  builtIn?: boolean;
}

export const studioLayoutSetConflictMessage =
  'This saved layout changed. Cancel and reopen the edit to review it again.';

const diagram = defaultStudioPanelLayout();
diagram.stageOpen = false;
diagram.panels.cast.open = false;
diagram.panels.score.open = false;

const explanation = defaultStudioPanelLayout();
explanation.panels.code.open = true;
explanation.tabGroups = [{ panels: ['inspector', 'code'], active: 'inspector' }];

const animation = defaultStudioPanelLayout();
animation.chartsOpen = false;
animation.panels.score.size = 280;

const scripting = defaultStudioPanelLayout();
scripting.chartsOpen = false;
scripting.panels.code.open = true;
scripting.panels.code.size = 596;
scripting.panels.score.size = 232;
scripting.tabGroups = [{ panels: ['code', 'inspector'], active: 'code' }];

export const builtInStudioLayoutSets: readonly StudioLayoutSet[] = [
  { id: 'diagram', name: 'Diagram', layout: diagram, builtIn: true },
  { id: 'explanation', name: 'Interactive explanation', layout: explanation, builtIn: true },
  { id: 'animation', name: 'Animation', layout: animation, builtIn: true },
  { id: 'movie-scripting', name: 'Movie scripting', layout: scripting, builtIn: true },
];

export function readStudioLayoutSets(value: unknown): StudioLayoutSet[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set(builtInStudioLayoutSets.map(({ id }) => id));
  const sets: StudioLayoutSet[] = [];
  for (const entry of value) {
    if (
      !entry ||
      typeof entry.id !== 'string' ||
      !entry.id ||
      ids.has(entry.id) ||
      typeof entry.name !== 'string' ||
      !entry.name.trim() ||
      entry.name.length > 80 ||
      entry.layout?.schemaVersion !== 1
    )
      continue;
    ids.add(entry.id);
    sets.push({
      id: entry.id,
      name: entry.name.trim(),
      layout: parseStudioPanelLayout(entry.layout),
    });
  }
  return sets;
}

export function studioLayoutSetName(name: string, existing: StudioLayoutSet[], id?: string) {
  const clean = name.trim();
  if (!clean || clean.length > 80) throw new Error('Enter a layout name of up to 80 characters.');
  if (
    [...builtInStudioLayoutSets, ...existing].some(
      (layout) => layout.id !== id && layout.name.toLowerCase() === clean.toLowerCase(),
    )
  )
    throw new Error('A layout already has that name.');
  return clean;
}
