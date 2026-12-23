import { canvasJpeg } from '../canvasJpeg';

/** Twice what the server keeps: its own reduction starts from enough pixels. */
const MAX_SIDE = 1200;

/** `width` × `height` brought down to fit a square of `max`, its ratio kept, never enlarged. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * The chosen cover as a JPEG of 1200 pixels at most (#198): a phone photo leaves at a few hundred
 * kilobytes, upright, and a WebP or HEIC the browser can read arrives as a JPEG. Rejects when it
 * cannot be read.
 */
export async function prepareCover(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height, MAX_SIDE);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no canvas');
    // JPEG has no transparency: what is see-through turns white, not black.
    context.fillStyle = 'white';
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    return await canvasJpeg(canvas);
  } finally {
    bitmap.close();
  }
}
