import type { Page } from '@playwright/test';

export async function sample(
  page: Page,
  bytes: Buffer,
  points: number[][],
  width: number,
  height: number,
  mime = 'png',
) {
  return page.evaluate(
    async ({ data, points, width, height }) => {
      const image = new Image();
      image.src = data;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      return points.map(([x, y]) =>
        Array.from(
          ctx.getImageData(
            Math.floor((x * canvas.width) / width),
            Math.floor((y * canvas.height) / height),
            1,
            1,
          ).data,
        ).slice(0, 3),
      );
    },
    { data: 'data:image/' + mime + ';base64,' + bytes.toString('base64'), points, width, height },
  );
}
