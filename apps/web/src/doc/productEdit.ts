/**
 * What the store needs to know about a product frame being edited: whether the edit makes
 * it something else (`detachesProduct`), and how a mat turns when the frame's width and
 * height swap. Kept apart from `product.ts` on purpose: this file imports no catalogue code,
 * so the store, which is in the app's first screen, does not pull the catalogue in with it.
 * Lengths are sixteenths of an inch.
 */
import { matForOpening, openingFor, resolveColor, type Size } from './framing';
import type { CatalogEntry } from './catalog';
import type { FrameItem, MatSpec, ProductRef, Rect, Sx } from './types';

/** Two stored colours that draw the same: the palette id `black` and the hex `#1f1f1f` are one colour. */
const sameColor = (a: string, b: string): boolean => a === b || resolveColor(a) === resolveColor(b);

const sameMat = (a: MatSpec | null, b: MatSpec | null): boolean =>
  a === b || (a !== null && b !== null && sameColor(a.color, b.color) && a.top === b.top && a.side === b.side && a.bottom === b.bottom);

/** Whether two outer sizes are the same size, turned or not. */
export const sameSize = (a: Size, b: Size): boolean => Math.min(a.w, a.h) === Math.min(b.w, b.h) && Math.max(a.w, a.h) === Math.max(b.w, b.h);

/**
 * Whether a hand edit makes a product frame something else, so it stops naming its product:
 * the size changes as a set (a move, or width and height swapped, is not a change), or the
 * moulding, the colour or the mat differs. A colour is compared as drawn: choosing the
 * palette colour a catalogue hex already is changes nothing to the eye. A name, a place, a
 * lock, "owned" and a rotation are not edits to the frame.
 */
export function detachesProduct(
  current: FrameItem,
  change: { readonly rect?: Rect; readonly frameWidth?: Sx; readonly frameColor?: string; readonly mat?: MatSpec | null },
): boolean {
  const { rect: next, frameWidth, frameColor, mat } = change;
  if (next !== undefined && !sameSize(next, current.rect)) return true;
  if (frameWidth !== undefined && frameWidth !== current.frameWidth) return true;
  if (frameColor !== undefined && !sameColor(frameColor, current.frameColor)) return true;
  return mat !== undefined && !sameMat(mat, current.mat);
}

/**
 * A frame's mat after its outer size is turned a quarter (width and height swapped): the
 * opening the frame shows is swapped with it, and the mat is worked out afresh for it, so
 * what was the top and bottom is now the sides. `made` is the frame's size as it was made
 * (`contentSize`; the same as hung when it is not rotated). The mat as it was when there is
 * none, or when the turned one cannot be worked out.
 */
export function turnedMat(made: Size, frameWidth: Sx, mat: MatSpec | null): MatSpec | null {
  if (mat === null) return null;
  const opening = openingFor(made, frameWidth, mat);
  if (opening === null) return mat;
  return matForOpening({ w: made.h, h: made.w }, frameWidth, { w: opening.h, h: opening.w }, mat.color) ?? mat;
}

/** What a frame keeps of the catalogue entry it was made from. */
export function productRefOf(entry: CatalogEntry): ProductRef {
  const { retailer, product, finish, sizeLabel, url } = entry.row;
  const ref: ProductRef = { id: entry.id, retailer, product, finish, sizeLabel, priceCents: entry.priceCents, url };
  return entry.sharedListing ? { ...ref, sharedListing: true } : ref;
}

/**
 * The print a catalogue entry takes, short side first, in sixteenths: through its mat when it
 * has one, else the art it holds with none. Undefined when the list does not say (the frame's
 * own opening then stands for it, `framePrint`).
 */
export function printSizeOf(entry: CatalogEntry): { w: Sx; h: Sx } | undefined {
  const sizes = entry.artSizes;
  // `artSizes` lists the unmatted art first, then the art the mat shows.
  const key = entry.item.mat === null ? sizes[0] : entry.row.art === null || sizes.length > 1 ? sizes[sizes.length - 1] : undefined;
  const [w, h] = (key ?? '').split('x').map((n) => Math.round(Number(n) * 16));
  return w !== undefined && h !== undefined && w > 0 && h > 0 ? { w: w as Sx, h: h as Sx } : undefined;
}

/** A finish as it is read out and shown: `dark-walnut` is `dark walnut`. */
export function finishName(finish: string): string {
  return finish.replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * What a swap of a product frame is called in the undo list: `Swap Frame 1 for Abel Brass
 * Picture Frame`, and when the product is the same name in another finish, which finish:
 * `Swap Frame 1 for Wood Gallery Frames, dark walnut`.
 */
export function swapLabel(frameName: string, from: ProductRef | undefined, to: Pick<ProductRef, 'product' | 'finish'>): string {
  const finish = finishName(to.finish);
  const sameName = from !== undefined && from.product === to.product && finishName(from.finish) !== finish;
  return `Swap ${frameName} for ${to.product}${sameName && finish !== '' ? `, ${finish}` : ''}`;
}
