#!/usr/bin/env bash
set -euo pipefail
VN_STUDIO_TEST_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ ! -x "$VN_STUDIO_TEST_ROOT/bin/visual-nerve" || ! -s "$VN_STUDIO_TEST_ROOT/public/openapi.yaml" ]]; then
  echo 'Run ./build.sh to build the Studio test bridge and its API contract.' >&2
  exit 1
fi

export VISUAL_NERVE_STUDIO_TEST_PORT="${VISUAL_NERVE_STUDIO_TEST_PORT:-5295}"
export VISUAL_NERVE_STUDIO_TEST_BRIDGE_PORT="${VISUAL_NERVE_STUDIO_TEST_BRIDGE_PORT:-19505}"

cd "$VN_STUDIO_TEST_ROOT/frontend"
exec npm run test:e2e -- --config playwright.studio.config.ts \
  bridge-concurrency.spec.ts \
  render-visibility.spec.ts \
  bridge-lifecycle.spec.ts \
  cast.spec.ts \
  cast-collections.spec.ts \
  cast-behavior-attachments.spec.ts \
  cast-behavior-library.spec.ts \
  chart-interactions.spec.ts \
  copy-behavior-references.spec.ts \
  /control.spec.ts \
  /dock-group-names.spec.ts \
  /dock-hide-tools.spec.ts \
  /frame-navigation.spec.ts \
  /message.spec.ts \
  /player-html.spec.ts \
  dock.spec.ts \
  dock-arrangement.spec.ts \
  dock-surfaces.spec.ts \
  dock-tabs.spec.ts \
  explore.spec.ts \
  image-sequence.spec.ts \
  space-to-time.spec.ts \
  motion-recording.spec.ts \
  /film-loop.spec.ts \
  /vector-shape.spec.ts \
  /vector-wings.spec.ts \
  /registration.spec.ts \
  /matte.spec.ts \
  /ink.spec.ts \
  /shared-scripts.spec.ts \
  /lifecycle.spec.ts \
  media-score.spec.ts \
  physics-controls.spec.ts \
  property-sources.spec.ts \
  quiz.spec.ts \
  score-editor-tools.spec.ts \
  score-replay.spec.ts \
  score-timeline.spec.ts \
  /stage-camera.spec.ts \
  stage-artwork.spec.ts
