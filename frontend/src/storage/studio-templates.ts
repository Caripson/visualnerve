import { StorageError } from '../model/errors';
import { studioTemplateInfo, studioTemplates } from '../studio/template-catalog';
import { createStudioTemplateGraph } from '../studio/template-graphs';
import type { TemplateRecord } from './database';

const previews = new Map<string, TemplateRecord>();

/** These read-only catalog previews have no workspace records or execution approval. */
export function studioTemplateRecords(id?: string): TemplateRecord[] {
  const requested =
    id === undefined ? studioTemplates : studioTemplates.filter(({ key }) => key === id);
  return requested.map(({ key, name }) => {
    let record = previews.get(key);
    if (!record) {
      record = { id: key, name, builtin: true, graph: createStudioTemplateGraph(key, name) };
      previews.set(key, record);
    }
    return structuredClone(record);
  });
}

export function studioTemplateCreation(data: Record<string, unknown>) {
  const template = studioTemplateInfo(data.template);
  if (!template) throw new StorageError(422, 'Choose a Studio template listed by GET /templates.');
  if (
    typeof data.name !== 'string' ||
    !data.name.trim() ||
    data.name.length > 500 ||
    Object.keys(data).some((key) => !['name', 'template', 'type'].includes(key))
  )
    throw new StorageError(
      422,
      'Provide a diagram name and Studio template, with an optional type.',
    );
  if (data.type !== undefined && data.type !== template.type)
    throw new StorageError(422, `This Studio template uses type ${template.type}.`);
  return createStudioTemplateGraph(template.key, data.name.trim());
}
