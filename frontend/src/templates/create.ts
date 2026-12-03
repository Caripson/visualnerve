import { workspaceStorage } from '../storage/runtime';
import { workspace } from '../storage/workspace';
import { prepareTemplateFactory } from './factory';
import { studioDevEnabled } from '../studio/feature';

/** Template creation is shared by the normal dialog and public example links. */
export async function createTemplateDiagram(
  template: string,
  name: string,
  mode: 'example' | 'import' = 'example',
) {
  const operation = await workspaceStorage.captureOperation();
  try {
    if (import.meta.env.DEV && studioDevEnabled && template.startsWith('studio-')) {
      const { studioTemplateInfo } = await import('../studio/template-catalog');
      const info = studioTemplateInfo(template);
      if (info) {
        const { createStudioTemplateGraph } = await import('../studio/template-graphs');
        await operation.check();
        await workspace.create(createStudioTemplateGraph(info.key, name.trim()), operation);
        return;
      }
    }
    const stored = await operation.storage.templates.get(template);
    await operation.check();
    const instantiate = await prepareTemplateFactory();
    await operation.check();
    const graph = instantiate(template, name.trim(), stored?.graph);
    if (template === 'time-series-analysis' && mode === 'example' && stored?.builtin !== false) {
      const { createAnalyticsExample } = await import('../analytics/example');
      const { remapAnalytics } = await import('../analytics/remap');
      graph.diagram.analytics = remapAnalytics(await createAnalyticsExample(operation.signal));
    }
    await operation.check();
    await workspace.create(graph, operation);
  } finally {
    operation.dispose();
  }
}
