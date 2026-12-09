/**
 * Renders the PWA's raster icons into `public/` from their SVG sources (#795), so changing
 * the artwork is editing a file rather than reopening an image editor:
 *
 * - `pwa-192x192.png`, `pwa-512x512.png`: the rounded `favicon.svg`, transparent corners;
 * - `apple-touch-icon.png`: `icons/pwa-icon.svg`, full bleed and opaque for iOS;
 * - `pwa-maskable-512x512.png`: `icons/pwa-icon-maskable.svg`, the mark inside the safe zone.
 *
 * `src/pwa/icons.test.ts` checks the result.
 */
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const web = fileURLToPath(new URL('../', import.meta.url));

const images = [
  { source: 'public/favicon.svg', output: 'pwa-192x192.png', size: 192 },
  { source: 'public/favicon.svg', output: 'pwa-512x512.png', size: 512 },
  { source: 'icons/pwa-icon.svg', output: 'apple-touch-icon.png', size: 180, opaque: true },
  { source: 'icons/pwa-icon-maskable.svg', output: 'pwa-maskable-512x512.png', size: 512, opaque: true },
];

for (const { source, output, size, opaque } of images) {
  let image = sharp(web + source, { density: 768 }).resize(size, size);
  if (opaque) image = image.flatten({ background: '#f3ede3' });
  // A few flat colours: a palette PNG is a fraction of the size, and the whole build has a
  // gzip budget (scripts/check-bundle-size.mjs).
  await image.png({ palette: true, compressionLevel: 9, effort: 10 }).toFile(`${web}public/${output}`);
  console.log(`${output}: ${size} × ${size}`);
}
