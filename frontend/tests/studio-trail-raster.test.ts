import { expect, it } from 'vitest';
import { emptyStudioProject, type SpriteInstance } from '../src/studio/document';
import { withRuntimeSprites } from '../src/studio/runtime-sprites';
import { trailLayerId } from '../src/studio/sprite-trails';
import { captureStudioStageTheme } from '../src/studio/stage-projection';
import { liveTrailRaster } from '../src/studio/trail-raster';

it('reuses Film Loop trails across script draws but invalidates their local artwork and masks', () => {
  const project = emptyStudioProject();
  const sprite: SpriteInstance = {
    id: 'host',
    name: 'Host',
    castId: 'film',
    opacity: 1,
    transform: { xPx: 0, yPx: 0, widthPx: 2, heightPx: 2, rotationRad: 0 },
  };
  project.cast = [
    { id: 'image', name: 'Image', content: { kind: 'asset', assetId: 'a' } },
    { id: 'mask', name: 'Mask', content: { kind: 'asset', assetId: 'b' } },
    {
      id: 'film',
      name: 'Film',
      content: {
        kind: 'filmLoop',
        framing: 'scale',
        loop: true,
        audio: false,
        bounds: { xPx: 0, yPx: 0, widthPx: 2, heightPx: 2 },
        source: {
          scene: { id: 'local', name: 'Loop', frameCount: 2 },
          stageLayerOrder: 'score',
          channels: [{ id: 'ch', name: 'Picture', sceneId: 'local' }],
          spans: [{ id: 'span', channelId: 'ch', spriteId: 'pic', firstFrame: 0, endFrame: 2 }],
          sprites: [
            { ...sprite, id: 'pic', castId: 'image', ink: { kind: 'mask', castId: 'mask' } },
          ],
          tracks: [],
          audioClips: [],
        },
      },
    },
  ];
  const signal = new AbortController().signal;
  const trail = { spriteId: sprite.id, marks: [{ sprite, scale: 1 }] };
  const placement = {
    spriteId: 'script',
    castId: 'bitmap',
    channel: 4,
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    angle: 0,
    visible: true,
    layer: 0,
  };
  const layer = { canvas: document.createElement('canvas'), x: 0, y: 0 };
  function draw(pngBase64: string) {
    const cache = liveTrailRaster(
      {
        project: withRuntimeSprites(
          project,
          [placement],
          [{ castId: 'bitmap', name: 'Script image', width: 1, height: 1, pngBase64 }],
        ),
        trails: [trail],
        frame: { widthPx: 2, heightPx: 2, background: 'transparent' },
        theme: captureStudioStageTheme(),
        chart: { diagramName: 'Stage', nodeTitles: new Map() },
      },
      signal,
    )!;
    const reuse = cache.reuse(trail);
    cache.save(new Map([[trailLayerId(sprite.id), layer]]));
    return reuse;
  }
  expect(draw('AAAA')).toBeUndefined();
  expect(draw('BBBB')).toEqual({ seed: layer, marks: [] });
  project.cast[0] = { ...project.cast[0], content: { kind: 'asset', assetId: 'c' } };
  expect(draw('BBBB')).toBeUndefined();
  project.cast[1] = { ...project.cast[1], content: { kind: 'asset', assetId: 'd' } };
  expect(draw('BBBB')).toBeUndefined();
});
