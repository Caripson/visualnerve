import { StorageError } from '../model/errors';
import type { WorkspaceStorage } from '../storage/contracts';
import { behaviorDocumentLimits, type BehaviorDefinition } from './document';
import {
  BEHAVIOR_DEVELOPMENT_VERSION,
  BEHAVIOR_PREVIEW_VERSION,
  BEHAVIOR_WORKFLOW_VERSION,
  compileBehavior,
  type BehaviorProgram,
} from './language';

export const BEHAVIOR_TEMPLATE_SETTING = 'behavior-template-library';
export const behaviorTemplateLimits = { templates: 24, revisions: 8, sourceUnits: 131_072 };

export type BehaviorTemplateCategory = 'connections' | 'simulation' | 'multiple' | 'workflow';
export interface BehaviorTemplateRevision {
  revision: number;
  languageVersion: number;
  source: string;
}
export interface BehaviorTemplate {
  id: string;
  name: string;
  category: BehaviorTemplateCategory;
  guideAnchor?: string;
  studioOnly?: boolean;
  revisions: readonly BehaviorTemplateRevision[];
}
export interface UserBehaviorTemplates {
  formatVersion: 1;
  templates: readonly BehaviorTemplate[];
}

export const starterBehaviorSource = `parameter nextName as text = "Quality check"

on connectionAdded
  rename event.target to nextName
end`;

export const builtInBehaviorTemplates: readonly BehaviorTemplate[] = [
  {
    id: 'builtin:rename-connected-node',
    name: 'Name a connected card',
    category: 'connections',
    guideAnchor: 'rename-a-connected-card',
    revisions: [
      { revision: 1, languageVersion: BEHAVIOR_PREVIEW_VERSION, source: starterBehaviorSource },
      {
        revision: 2,
        languageVersion: BEHAVIOR_PREVIEW_VERSION,
        source: `parameter nextName as text = "Quality check"
parameter renameOnConnect as boolean = true

on connectionAdded
  if renameOnConnect == true then
    rename event.target to nextName
  end if
end`,
      },
    ],
  },
  {
    id: 'builtin:status-on-connect',
    name: 'Set status on connection',
    category: 'connections',
    guideAnchor: 'set-status-on-connection',
    revisions: [
      {
        revision: 1,
        languageVersion: BEHAVIOR_DEVELOPMENT_VERSION,
        source: `parameter nextStatus as text = "in-progress"

on connectionAdded
  set status of event.target to nextStatus
end`,
      },
    ],
  },
  {
    id: 'builtin:shared-capacity-threshold',
    name: 'Open shared checkout capacity',
    category: 'simulation',
    guideAnchor: 'open-shared-checkout-capacity',
    revisions: [
      {
        revision: 1,
        languageVersion: BEHAVIOR_PREVIEW_VERSION,
        source: `parameter threshold as number = 15
parameter receiver as node
parameter staffing as resource

on queueChanged
  if queue.previousLength <= threshold and queue.length > threshold then
    send "open checkout" to node receiver
  end if
end

on "open checkout"
  open reserve slot using resource staffing
end`,
      },
    ],
  },
  {
    id: 'builtin:delayed-reserve',
    name: 'Delay a reserve request',
    category: 'simulation',
    guideAnchor: 'delay-a-reserve-request',
    revisions: [
      {
        revision: 1,
        languageVersion: BEHAVIOR_DEVELOPMENT_VERSION,
        source: `parameter threshold as number = 15
parameter delay as number = 5
parameter receiver as node
parameter staffing as resource

on queueChanged
  if queue.previousLength <= threshold and queue.length > threshold then
    send "open checkout" to node receiver after delay
  end if
end

on "open checkout"
  open reserve slot using resource staffing
end`,
      },
    ],
  },
  {
    id: 'builtin:independent-queue-counter',
    name: 'Count queue increases per binding',
    category: 'simulation',
    guideAnchor: 'count-queue-increases-per-binding',
    revisions: [
      {
        revision: 1,
        languageVersion: BEHAVIOR_DEVELOPMENT_VERSION,
        source: `parameter receiver as node
parameter staffing as resource
property increases as number = 0

on queueChanged
  if queue.length > queue.previousLength then
    set increases to increases + 1
    if increases == 2 then
      send "open checkout" to node receiver
    end if
  end if
end

on "open checkout"
  open reserve slot using resource staffing
end`,
      },
    ],
  },
  {
    id: 'builtin:animate-chart-node',
    name: 'Animate a Chart node',
    category: 'workflow',
    guideAnchor: 'animate-a-chart-node',
    studioOnly: true,
    revisions: [
      {
        revision: 1,
        languageVersion: BEHAVIOR_WORKFLOW_VERSION,
        source: `on run
  create scene "Launch" frames 90
  create node "note" named "Lift off" at 40 60 as card
  place node card in scene "Launch" from 10 for 60 frames at 120 160 as "Fly in"
  keyframe "Fly in" at 0 position 120 160
  keyframe "Fly in" at 59 position 450 250
end`,
      },
    ],
  },
];

export const behaviorTemplateCategories: Record<BehaviorTemplateCategory, string> = {
  connections: 'Connection rules',
  simulation: 'Simulation rules',
  multiple: 'Combined rules',
  workflow: 'Manual editor actions',
};

export function behaviorTemplateCategory(program: BehaviorProgram): BehaviorTemplateCategory {
  if (program.handlers.every(({ kind }) => kind === 'run')) return 'workflow';
  if (program.contexts.length > 1) return 'multiple';
  return program.contexts.includes('simulation') ? 'simulation' : 'connections';
}

function record(input: unknown): input is Record<string, unknown> {
  return !!input && typeof input === 'object' && !Array.isArray(input);
}

function validRevision(value: unknown, index: number): value is BehaviorTemplateRevision {
  return (
    record(value) &&
    value.revision === index + 1 &&
    typeof value.languageVersion === 'number' &&
    Number.isSafeInteger(value.languageVersion) &&
    value.languageVersion > 0 &&
    typeof value.source === 'string' &&
    value.source.length <= behaviorDocumentLimits.source &&
    !!value.source.trim()
  );
}

function validTemplate(value: unknown): value is BehaviorTemplate {
  return (
    record(value) &&
    typeof value.id === 'string' &&
    /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value.id) &&
    typeof value.name === 'string' &&
    value.name.length <= behaviorDocumentLimits.name &&
    !!value.name.trim() &&
    typeof value.category === 'string' &&
    Object.hasOwn(behaviorTemplateCategories, value.category) &&
    Array.isArray(value.revisions) &&
    value.revisions.length > 0 &&
    value.revisions.length <= behaviorTemplateLimits.revisions &&
    value.revisions.every(validRevision)
  );
}

export function readUserBehaviorTemplates(value: unknown): UserBehaviorTemplates {
  if (value === undefined) return { formatVersion: 1, templates: [] };
  if (
    !record(value) ||
    value.formatVersion !== 1 ||
    !Array.isArray(value.templates) ||
    value.templates.length > behaviorTemplateLimits.templates ||
    !value.templates.every(validTemplate) ||
    new Set(value.templates.map(({ id }) => id)).size !== value.templates.length
  )
    throw new StorageError(422, 'Invalid saved Behavior templates.');
  const templates: BehaviorTemplate[] = value.templates.map(
    ({ id, name, category, revisions }) => ({
      id,
      name,
      category,
      revisions: revisions.map(({ revision, languageVersion, source }) => ({
        revision,
        languageVersion,
        source,
      })),
    }),
  );
  const sourceUnits = templates.reduce(
    (total, template) =>
      total + template.revisions.reduce((size, item) => size + item.source.length, 0),
    0,
  );
  if (sourceUnits > behaviorTemplateLimits.sourceUnits)
    throw new StorageError(413, 'The saved Behavior templates exceed the source storage limit.');
  return { formatVersion: 1, templates };
}

/** Preserve saved revisions. Divergent copies from another workspace stay independent. */
export function mergeUserBehaviorTemplates(
  current: unknown,
  incoming: unknown,
): UserBehaviorTemplates {
  const templates = new Map(
    readUserBehaviorTemplates(current).templates.map((item) => [item.id, item]),
  );
  for (const template of readUserBehaviorTemplates(incoming).templates) {
    const previous = templates.get(template.id);
    if (!previous) {
      templates.set(template.id, template);
      continue;
    }
    const sharedRevisions = Math.min(previous.revisions.length, template.revisions.length);
    const sameHistory =
      previous.name === template.name &&
      previous.category === template.category &&
      previous.revisions.slice(0, sharedRevisions).every(({ source, languageVersion }, index) => {
        const other = template.revisions[index];
        return source === other.source && languageVersion === other.languageVersion;
      });
    if (sameHistory) {
      if (previous.revisions.length < template.revisions.length)
        templates.set(template.id, template);
    } else {
      const id = crypto.randomUUID();
      templates.set(id, { ...template, id });
    }
  }
  return readUserBehaviorTemplates({ formatVersion: 1, templates: [...templates.values()] });
}

export function copyBehaviorTemplate(
  name: string,
  version: BehaviorTemplateRevision,
): BehaviorDefinition {
  return {
    id: crypto.randomUUID(),
    name,
    version: version.languageVersion,
    source: '',
    draftSource: version.source,
  };
}

export async function listUserBehaviorTemplates(
  storage: WorkspaceStorage,
): Promise<UserBehaviorTemplates> {
  const operation = await storage.captureOperation();
  try {
    const setting = await operation.storage.settings.get(BEHAVIOR_TEMPLATE_SETTING);
    await operation.check();
    return readUserBehaviorTemplates(setting?.value);
  } finally {
    operation.dispose();
  }
}

async function updateTemplates(
  storage: WorkspaceStorage,
  change: (catalog: UserBehaviorTemplates) => UserBehaviorTemplates,
  checkCurrent?: () => void,
): Promise<UserBehaviorTemplates> {
  const operation = await storage.captureOperation();
  try {
    const updated = await operation.storage.atomic('rw', ['settings'], async (scope) => {
      if ((await scope.settings.get('storage-consent'))?.value !== true)
        throw new StorageError(403, 'Accept local browser storage before saving templates.');
      const current = readUserBehaviorTemplates(
        (await scope.settings.get(BEHAVIOR_TEMPLATE_SETTING))?.value,
      );
      const next = readUserBehaviorTemplates(change(current));
      checkCurrent?.();
      await scope.settings.put({ key: BEHAVIOR_TEMPLATE_SETTING, value: next });
      return next;
    });
    await operation.check();
    return updated;
  } finally {
    operation.dispose();
  }
}

export async function saveUserBehaviorTemplate(
  storage: WorkspaceStorage,
  input: { templateId?: string; name: string; languageVersion: number; source: string },
  checkCurrent?: () => void,
): Promise<{ catalog: UserBehaviorTemplates; templateId: string }> {
  const { templateId, languageVersion, source } = input;
  const compiled = compileBehavior(source, languageVersion);
  if (!compiled.ok) throw new StorageError(422, compiled.error.message);
  const id = templateId ?? crypto.randomUUID();
  const catalog = await updateTemplates(
    storage,
    (catalog) => {
      const existing = templateId
        ? catalog.templates.find((item) => item.id === templateId)
        : undefined;
      if (templateId && !existing) throw new StorageError(404, 'The saved template was removed.');
      if (existing && existing.revisions.length >= behaviorTemplateLimits.revisions)
        throw new StorageError(413, 'This template has reached its version limit.');
      if (!existing && catalog.templates.length >= behaviorTemplateLimits.templates)
        throw new StorageError(413, 'The saved Behavior template library is full.');
      const revision = { revision: (existing?.revisions.length ?? 0) + 1, languageVersion, source };
      const template: BehaviorTemplate = {
        id,
        name: existing?.name ?? input.name.trim(),
        category: existing?.category ?? behaviorTemplateCategory(compiled.program),
        revisions: [...(existing?.revisions ?? []), revision],
      };
      return {
        formatVersion: 1,
        templates: existing
          ? catalog.templates.map((item) => (item.id === id ? template : item))
          : [...catalog.templates, template],
      };
    },
    checkCurrent,
  );
  return { catalog, templateId: id };
}

export function removeUserBehaviorTemplate(
  storage: WorkspaceStorage,
  id: string,
  checkCurrent?: () => void,
): Promise<UserBehaviorTemplates> {
  return updateTemplates(
    storage,
    (catalog) => ({
      formatVersion: 1,
      templates: catalog.templates.filter((template) => template.id !== id),
    }),
    checkCurrent,
  );
}
