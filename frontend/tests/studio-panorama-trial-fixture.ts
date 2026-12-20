import { emptyStudioProject } from '../src/studio/document';

export function panoramaTrialProject() {
  const project = emptyStudioProject();
  const link = { name: 'Path', pan: 0, tilt: 0, width: 20, height: 30 };
  const view = { pan: 0, tilt: 0, fieldOfView: 60 };
  project.cast.push({
    id: 'test-cast',
    name: 'Tour',
    content: {
      kind: 'panorama',
      widthPx: 640,
      heightPx: 360,
      startNodeId: 1,
      nodes: [
        {
          ...view,
          id: 1,
          name: 'Home',
          assetId: 'home',
          hotspots: [{ ...link, id: 1, targetNodeId: 2 }],
        },
        {
          ...view,
          id: 2,
          name: 'Beach',
          assetId: 'beach',
          hotspots: [{ ...link, id: 2, targetNodeId: 1 }],
        },
      ],
    },
  });
  project.sprites.push({
    id: 'test-sprite',
    name: 'Stage tour',
    castId: 'test-cast',
    opacity: 1,
    transform: { xPx: 40, yPx: 60, widthPx: 640, heightPx: 360, rotationRad: 0 },
  });
  return project;
}
