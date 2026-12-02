/**
 * The browser side of the File menu's exports: handing a file to the user, and turning the
 * wall's SVG into a PNG. DOM only; the decisions are in `walls.ts` and `exportImage.ts`.
 */

/** Saves `blob` as a file called `fileName`, the way a download link would. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.append(link);
  link.click();
  link.remove();
  // The download has the blob by now; a moment's grace costs nothing.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function downloadText(text: string, fileName: string, type: string): void {
  downloadBlob(new Blob([text], { type }), fileName);
}

/**
 * Draws a standalone SVG document onto a white canvas of the given size and returns it as
 * a PNG. The SVG is loaded as an image, so it must carry everything it needs in itself.
 */
export async function svgToPng(markup: string, width: number, height: number): Promise<Blob> {
  const image = new Image();
  image.decoding = 'async';
  const loaded = new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('The wall could not be drawn as an image.'));
  });
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
  await loaded;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('This browser could not make a canvas that size.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob === null ? reject(new Error('This browser could not encode the image.')) : resolve(blob)), 'image/png');
  });
}
