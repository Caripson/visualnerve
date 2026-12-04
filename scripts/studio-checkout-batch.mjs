import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const modelOnly = args[0] === "--model";
const [version, ...extra] = modelOnly ? args.slice(1) : args;
const baseVersion = Number(version);
if (extra.length || !Number.isSafeInteger(baseVersion) || baseVersion < 1) {
  process.stderr.write(
    "Pass a positive baseVersion to node scripts/studio-checkout-batch.mjs [--model] <baseVersion>.\n",
  );
  process.exit(1);
}

const fixture = new URL(
  "../frontend/tests/fixtures/studio/queue-behaviors.json",
  import.meta.url,
);
const { graph } = JSON.parse(readFileSync(fixture, "utf8"));

function checkoutModel(model) {
  // The model endpoint assigns each diagram its own canonical IDs for these aliases.
  const nodeIds = new Map(
    model.nodes.map(({ id }, index) => [id, `checkout-node-${index + 1}`]),
  );
  return {
    ...model,
    nodes: model.nodes.map((node) => ({ ...node, id: nodeIds.get(node.id) })),
    edges: model.edges.map((edge, index) => ({
      ...edge,
      id: `checkout-edge-${index + 1}`,
      sourceNodeId: nodeIds.get(edge.sourceNodeId),
      targetNodeId: nodeIds.get(edge.targetNodeId),
    })),
  };
}

function checkoutActions({ studio: project, behaviors }) {
  const frameDefinitions = new Set(
    project.frameBehaviors.map(({ definitionId }) => definitionId),
  );
  return [
    ...project.cast.map((member) => ({ type: "cast.upsert", member })),
    ...project.sprites.map(({ id: spriteId, castId, name, transform }) => {
      const { xPx, yPx, widthPx, heightPx } = transform;
      return {
        type: "sprite.place",
        spriteId,
        castId,
        name,
        position: { xPx, yPx, widthPx, heightPx },
      };
    }),
    ...project.scenes.map((scene) => ({ type: "scene.upsert", scene })),
    ...project.channels.map((channel) => ({ type: "channel.upsert", channel })),
    ...project.spans.map((span) => ({ type: "span.upsert", span })),
    ...project.markers.map((marker) => ({ type: "marker.upsert", marker })),
    ...project.cues.map((cue) => ({ type: "cue.upsert", cue })),
    ...behaviors.definitions
      .filter(({ version }) => version === 4)
      .map((definition) => ({
        type: "behavior.definition.upsert",
        scope: frameDefinitions.has(definition.id) ? "frame" : "sprite",
        definition,
      })),
    ...project.behaviorInstances.map(({ spriteId, spanId, ...binding }) => ({
      type: "behavior.binding.upsert",
      target: spanId ? { spanId } : { spriteId },
      binding,
    })),
    ...project.frameBehaviors.map(({ sceneId, frame, ...binding }) => ({
      type: "behavior.binding.upsert",
      target: { sceneId, frame },
      binding,
    })),
  ];
}

const payload = modelOnly
  ? { baseVersion, model: checkoutModel(graph.simulation) }
  : { baseVersion, actions: checkoutActions(graph.diagram.settings) };
process.stdout.write(JSON.stringify(payload));
