// @vitest-environment node
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { describe, expect, test } from 'vitest';

// The home-screen icons were once solid green squares with no artwork (#795): this locks
// that every raster icon the PWA ships has its size and actually draws the book mark.
const publicDir = fileURLToPath(new URL('../../public/', import.meta.url));

const icons = [
  { file: 'apple-touch-icon.png', size: 180 },
  { file: 'pwa-192x192.png', size: 192 },
  { file: 'pwa-512x512.png', size: 512 },
  { file: 'pwa-maskable-512x512.png', size: 512 },
];

describe('PWA icons', () => {
  test.each(icons)('$file is $size px square and not a blank fill', async ({ file, size }) => {
    const image = sharp(publicDir + file);
    const { width, height } = await image.metadata();
    expect([width, height]).toEqual([size, size]);

    const { channels } = await image.stats();
    const drawsSomething = channels.some((channel) => channel.max - channel.min > 32);
    expect(drawsSomething).toBe(true);
  });

  test.each(['apple-touch-icon.png', 'pwa-maskable-512x512.png'])(
    '%s is opaque, since iOS and maskable launchers fill transparency with black',
    async (file) => {
      const { isOpaque } = await sharp(publicDir + file).stats();
      expect(isOpaque).toBe(true);
    },
  );

  test('the maskable icon keeps the mark inside the 80 % safe zone', async () => {
    const size = 512;
    const { data, info } = await sharp(publicDir + 'pwa-maskable-512x512.png')
      .raw()
      .toBuffer({ resolveWithObject: true });
    const pixel = (x: number, y: number) =>
      Array.from(data.subarray((y * size + x) * info.channels, (y * size + x) * info.channels + 3));
    const background = pixel(0, 0);

    // Every pixel outside the centred circle of radius 0.4 × size is plain background,
    // so no launcher mask can crop the artwork.
    for (let y = 0; y < size; y += 4) {
      for (let x = 0; x < size; x += 4) {
        const outside = Math.hypot(x - size / 2, y - size / 2) > size * 0.4;
        if (outside) expect(pixel(x, y)).toEqual(background);
      }
    }
  });
});
