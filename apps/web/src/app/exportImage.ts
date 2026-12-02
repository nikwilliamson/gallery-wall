/**
 * The arithmetic of the PNG export (OUT-6): how big the picture is and which part of the
 * wall's svg space it shows. Pure, no DOM. Drawing it is `canvas/wallMarkup.tsx` (the SVG)
 * and `app/download.ts` (the canvas and the file).
 */
import { fileBaseName } from './walls';

export interface ImageSizeOptions {
  /** The longer side of the picture, margins included, in pixels. Default 3000. */
  longestPx?: number;
  /** The most pixels the picture may have; a bigger request is scaled down to fit. Default 16 million. */
  maxPixels?: number;
  /** The white margin on every side, as a fraction of the longer side. Default 2%. */
  margin?: number;
}

export const IMAGE_LONGEST_PX = 3000;
export const IMAGE_MAX_PIXELS = 16_000_000;
export const IMAGE_MARGIN = 0.02;

/**
 * The wall is drawn as it would be in a pane about this wide, then enlarged: hairlines and
 * labels keep the proportions they have on screen, whatever the picture's size.
 */
const REFERENCE_SCREEN_PX = 1200;

export interface ImageSize {
  /** The picture, in whole pixels, margins included. */
  readonly width: number;
  readonly height: number;
  /** The margin on every side, in pixels. */
  readonly marginPx: number;
  /** Pixels per wall unit (a sixteenth of an inch). */
  readonly scale: number;
  /** The part of svg space the picture shows: the wall with the margin around it. */
  readonly viewBox: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  /** The `pxPerUnit` to draw the wall with, so line weights and labels scale with the picture. */
  readonly detailScale: number;
}

function sizeFor(wallW: number, wallH: number, longest: number, margin: number): ImageSize {
  const marginPx = Math.round(longest * margin);
  const scale = Math.max(1, longest - 2 * marginPx) / Math.max(wallW, wallH);
  const width = Math.max(1, Math.round(wallW * scale)) + 2 * marginPx;
  const height = Math.max(1, Math.round(wallH * scale)) + 2 * marginPx;
  return {
    width,
    height,
    marginPx,
    scale,
    viewBox: { x: -marginPx / scale, y: -marginPx / scale, w: width / scale, h: height / scale },
    detailScale: scale / Math.max(1, longest / REFERENCE_SCREEN_PX),
  };
}

/**
 * The size of the picture of a wall `wallW` by `wallH` wall units: its longer side is
 * `longestPx` with a white margin inside that, shrunk as far as it takes to stay within
 * `maxPixels`. A wall with no size gets a 1 x 1 picture's worth of wall, not a division by zero.
 */
export function imageSize(wallW: number, wallH: number, opts: ImageSizeOptions = {}): ImageSize {
  const w = wallW > 0 && Number.isFinite(wallW) ? wallW : 1;
  const h = wallH > 0 && Number.isFinite(wallH) ? wallH : 1;
  const margin = Math.min(0.4, Math.max(0, opts.margin ?? IMAGE_MARGIN));
  const maxPixels = Math.max(1, opts.maxPixels ?? IMAGE_MAX_PIXELS);
  let longest = Math.max(1, Math.round(opts.longestPx ?? IMAGE_LONGEST_PX));
  let size = sizeFor(w, h, longest, margin);
  // Rounding can leave the first estimate a row over: step down until it fits.
  while (size.width * size.height > maxPixels && longest > 1) {
    longest = Math.min(longest - 1, Math.floor(longest * Math.sqrt(maxPixels / (size.width * size.height))));
    size = sizeFor(w, h, Math.max(1, longest), margin);
  }
  return size;
}

/** `Living room.png` */
export function imageFileName(name: string): string {
  return `${fileBaseName(name)}.png`;
}

/** The first eight bytes of every PNG file. */
export const PNG_SIGNATURE: readonly number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The width and height a PNG file's header gives, or null if the bytes are not a PNG. */
export function pngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24 || PNG_SIGNATURE.some((byte, i) => bytes[i] !== byte)) return null;
  // The IHDR chunk comes first: length, "IHDR", then width and height as big-endian 32-bit numbers.
  if (String.fromCharCode(...bytes.slice(12, 16)) !== 'IHDR') return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}
