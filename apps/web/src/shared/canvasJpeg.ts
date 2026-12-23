/** The canvas as a JPEG, to send to the API: it checks and re-encodes everything it receives. */
export function canvasJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('encode'))), 'image/jpeg', 0.9),
  );
}
