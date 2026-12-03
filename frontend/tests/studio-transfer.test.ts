import { webcrypto } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { parseImport } from '../src/export/semantic';
import { blankGraph, newNode } from '../src/model/types';
import { VaultCrypto } from '../src/security/vault-crypto';
import { createSimulationGraph } from '../src/simulation/document';
import { createBasicModel } from '../src/simulation/examples';
import type { WorkspaceBackup } from '../src/storage/database';
import { emptyStudioProject } from '../src/studio/document';
import {
  decodeProjectTransfer,
  decodeWorkspaceTransfer,
  encodeProjectTransfer,
  encodeWorkspaceTransfer,
  isWorkspaceTransfer,
  workspaceBackupContainsStudio,
} from '../src/studio/transfer';

const feature = vi.hoisted(() => ({ enabled: false }));
vi.mock('../src/studio/feature', () => ({
  get studioDevEnabled() {
    return feature.enabled;
  },
}));

function studioGraph() {
  const graph = blankGraph('Portable Studio project');
  const node = newNode(graph.diagram.id);
  graph.nodes = [node];
  const studio = emptyStudioProject();
  const castId = crypto.randomUUID();
  const sceneId = crypto.randomUUID();
  const channelId = crypto.randomUUID();
  studio.cast.push({ id: castId, name: 'Shared node', content: { kind: 'chartNode' } });
  studio.scenes.push({ id: sceneId, name: 'Opening', frameCount: 30 });
  studio.channels.push({ id: channelId, sceneId, name: 'Channel A' });
  for (const [index, name] of ['First view', 'Second view'].entries()) {
    const spriteId = crypto.randomUUID();
    studio.sprites.push({
      id: spriteId,
      castId,
      name,
      nodeId: node.id,
      transform: { xPx: index * 64, yPx: 20, widthPx: 40, heightPx: 36, rotationRad: 0 },
      opacity: 1,
    });
    studio.spans.push({
      id: crypto.randomUUID(),
      channelId,
      spriteId,
      firstFrame: index * 15,
      endFrame: (index + 1) * 15,
    });
  }
  graph.diagram.settings.studio = studio;
  return { graph, studio };
}

function workspaceBackup(graph = blankGraph('Portable ordinary workspace')): WorkspaceBackup {
  return {
    format: 'visual-nerve-workspace',
    formatVersion: 1,
    diagrams: [graph.diagram],
    nodes: graph.nodes,
    edges: graph.edges,
    owners: graph.owners,
    settings: [],
    templates: [],
  };
}

function legacyAccepts(value: { format: string; formatVersion: number }, format: string) {
  return value.format === format && value.formatVersion === 1;
}

it('round-trips an Explain reset using its diagram’s saved simulation scenario', () => {
  feature.enabled = true;
  const model = createBasicModel();
  const scenarioId = 'lunch-rush';
  model.scenarios.push({ id: scenarioId, name: 'Lunch rush', overrides: {} });
  const graph = createSimulationGraph('Explain lunch rush', model);
  const sceneId = crypto.randomUUID();
  const markerId = crypto.randomUUID();
  const studio = emptyStudioProject();
  studio.scenes.push({ id: sceneId, name: 'Checkout', frameCount: 20 });
  studio.markers = [{ id: markerId, sceneId, name: 'Lunch', frame: 2 }];
  studio.explainSteps = [
    {
      id: crypto.randomUUID(),
      title: 'Try the lunch rush',
      instruction: '',
      nodeIds: [],
      edgeIds: [],
      pauseForExperiment: true,
      score: { markerId, mode: 'reset', scenarioId },
    },
  ];
  graph.diagram.settings.studio = studio;
  const backup = workspaceBackup(graph);
  backup.simulationModels = [
    {
      diagramId: graph.diagram.id,
      diagramVersion: graph.diagram.version,
      model: graph.simulation!,
    },
  ];

  const encoded = encodeWorkspaceTransfer(backup);
  expect(decodeWorkspaceTransfer(JSON.parse(JSON.stringify(encoded)))).toEqual(backup);

  const stale = structuredClone(backup);
  stale.simulationModels![0].model.scenarios = [];
  const wrapper = { format: 'visual-nerve-studio-workspace', formatVersion: 1 };
  expect(() => encodeWorkspaceTransfer(stale)).toThrow('missing simulation scenario');
  expect(() => decodeWorkspaceTransfer({ ...wrapper, backup: stale })).toThrow(
    'missing simulation scenario',
  );

  const wrongProject = structuredClone(backup);
  const otherDiagram = blankGraph('Different diagram').diagram;
  wrongProject.diagrams.push(otherDiagram);
  wrongProject.simulationModels![0].diagramId = otherDiagram.id;
  expect(() => encodeWorkspaceTransfer(wrongProject)).toThrow('missing simulation scenario');

  studio.markers = [];
  expect(() => encodeWorkspaceTransfer(backup)).toThrow('missing Score marker');
});

afterEach(() => {
  feature.enabled = false;
});

it('preserves the native graph and ordinary backup byte shape even inside Studio dev', () => {
  feature.enabled = true;
  const graph = blankGraph('Ordinary diagram');
  const backup = workspaceBackup(graph);
  const projectText = JSON.stringify(graph, null, 2);
  expect(JSON.stringify(encodeProjectTransfer(graph), null, 2)).toBe(projectText);
  expect(parseImport('json', projectText)).toEqual(graph);
  expect(JSON.stringify(encodeWorkspaceTransfer(backup))).toBe(JSON.stringify(backup));
  expect(decodeWorkspaceTransfer(backup)).toBe(backup);
});

it('wraps a complete Studio project and rejects native-v1 lookalikes and disabled readers', () => {
  feature.enabled = true;
  const { graph, studio } = studioGraph();
  const encoded = encodeProjectTransfer(graph);
  const text = JSON.stringify(encoded);
  expect(legacyAccepts(encoded, 'visual-nerve')).toBe(false);
  expect(encoded).toEqual({ format: 'visual-nerve-studio', formatVersion: 1, graph });
  const imported = parseImport('json', text);
  expect(imported).toEqual(graph);
  expect(imported.diagram.settings.studio?.sprites).toEqual(studio.sprites);
  expect(() => decodeProjectTransfer(graph)).toThrow('Visual Nerve Studio project file');
  feature.enabled = false;
  expect(() => parseImport('json', text)).toThrow('Visual Nerve Studio development workspace');
  expect(() => encodeProjectTransfer(graph)).toThrow('Visual Nerve Studio development workspace');
});

it('validates wrapper and supported references and preserves opaque future Studio payloads', () => {
  feature.enabled = true;
  const { graph } = studioGraph();
  const encoded = encodeProjectTransfer(graph);
  expect(() => decodeProjectTransfer({ ...encoded, formatVersion: 2 })).toThrow('supported');
  expect(() => decodeProjectTransfer({ ...encoded, unknown: true })).toThrow('supported');
  const dangling = structuredClone(graph);
  dangling.nodes = [];
  expect(() => decodeProjectTransfer({ ...encoded, graph: dangling })).toThrow('node');
  expect(() => encodeProjectTransfer(dangling)).toThrow('node');
  graph.diagram.settings.studio = { schemaVersion: 7, opaque: { references: ['future'], n: 8 } };
  expect(parseImport('json', JSON.stringify(encodeProjectTransfer(graph)))).toEqual(graph);
});

it('rejects reserved non-JSON Studio fields instead of dropping them as ordinary data', () => {
  feature.enabled = true;
  const graph = blankGraph('Invalid Studio metadata');
  const backup = workspaceBackup(graph);
  graph.diagram.settings.studio = undefined;
  expect(workspaceBackupContainsStudio(backup)).toBe(true);
  expect(() => encodeProjectTransfer(graph)).toThrow('Expected a Studio project object');
  expect(() => encodeWorkspaceTransfer(backup)).toThrow('Expected a Studio project object');
  expect(() => decodeProjectTransfer(graph)).toThrow('Visual Nerve Studio project file');
  expect(() => decodeWorkspaceTransfer(backup)).toThrow('Visual Nerve Studio workspace backup');

  const get = vi.fn(() => emptyStudioProject());
  Object.defineProperty(graph.diagram.settings, 'studio', { enumerable: true, get });
  expect(() => encodeProjectTransfer(graph)).toThrow('Expected a Studio project object');
  expect(() => encodeWorkspaceTransfer(backup)).toThrow('Expected a Studio project object');
  expect(get).not.toHaveBeenCalled();
});

it('protects Studio data in workspace graphs, templates and history, including archive-only data', () => {
  feature.enabled = true;
  const { graph } = studioGraph();
  const direct = workspaceBackup(graph);
  const archive = workspaceBackup();
  const contents = [
    { id: 'snapshot-content', diagramId: graph.diagram.id, digest: '', bytes: 0, graph },
  ];
  archive.history = { version: 1, snapshots: [], contents, sources: [], rows: [] };
  const template = workspaceBackup();
  template.templates.push({
    id: 'studio-template',
    name: 'Studio template',
    graph,
    builtin: false,
  });
  for (const backup of [direct, archive, template]) {
    const encoded = encodeWorkspaceTransfer(backup);
    expect(legacyAccepts(encoded, 'visual-nerve-workspace')).toBe(false);
    expect(isWorkspaceTransfer(encoded)).toBe(true);
    expect(encoded).toEqual({ format: 'visual-nerve-studio-workspace', formatVersion: 1, backup });
    expect(decodeWorkspaceTransfer(JSON.parse(JSON.stringify(encoded)))).toEqual(backup);
    expect(() => decodeWorkspaceTransfer(backup)).toThrow('Visual Nerve Studio workspace backup');
  }
  const broken = workspaceBackup(graph);
  broken.nodes = [];
  expect(() => encodeWorkspaceTransfer(broken)).toThrow('node');
  graph.diagram.settings.studio = { schemaVersion: 7, opaque: { list: [1, 'kept'] } };
  const future = encodeWorkspaceTransfer(archive);
  expect(decodeWorkspaceTransfer(JSON.parse(JSON.stringify(future)))).toEqual(archive);
  feature.enabled = false;
  expect(() => decodeWorkspaceTransfer(future)).toThrow(
    'Visual Nerve Studio development workspace',
  );
});

it('retains the existing encrypted container and authenticates a Studio-aware inner backup', async () => {
  feature.enabled = true;
  const { graph } = studioGraph();
  const backup = workspaceBackup(graph);
  const cipher = new VaultCrypto(webcrypto as unknown as Crypto);
  const { header, keys } = await cipher.createVault('A dedicated Studio test passphrase');
  const plain = new TextEncoder().encode(JSON.stringify(encodeWorkspaceTransfer(backup)));
  try {
    const encrypted = await cipher.encryptBackup(header, keys, plain);
    expect(encrypted.format).toBe('visualnerve-backup');
    expect(JSON.stringify(encrypted)).not.toContain(graph.diagram.name);
    const output = await cipher.decryptBackup(keys, encrypted);
    try {
      const inner = JSON.parse(new TextDecoder().decode(output));
      expect(inner.format).toBe('visual-nerve-studio-workspace');
      expect(decodeWorkspaceTransfer(inner)).toEqual(backup);
      feature.enabled = false;
      expect(() => decodeWorkspaceTransfer(inner)).toThrow(
        'Visual Nerve Studio development workspace',
      );
    } finally {
      output.fill(0);
    }
  } finally {
    plain.fill(0);
    cipher.destroyKeys(keys);
  }
});
