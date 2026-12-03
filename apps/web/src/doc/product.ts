/**
 * A frame on the wall that is a retailer's product: the reference it keeps (`ProductRef`),
 * the frame made from a catalogue entry, when a hand edit makes it something else, and the
 * finishes a wall already has. Pure TS; the catalogue's own list is not read here, only the
 * entries it is given. Lengths are sixteenths of an inch; prices are whole cents.
 */
import { rect } from '@salon/geometry';
import { rowFamily, type CatalogEntry, type FinishFamily } from './catalog';
import { FRAME_COLORS, oriented, resolveColor, sizePresetFor, type Orientation } from './framing';
import { newItemId } from './ids';
import { nextItemLabel } from './items';
import { productRefOf, turnedMat } from './productEdit';
import { finishName } from './productPicker';
import type { FrameItem, ProductRef, Pt, WallDoc } from './types';

export { detachesProduct, productRefOf } from './productEdit';

/**
 * What to tell a shopper whose frame is a finish of a shared listing (one page, one price,
 * several finishes): which finish to choose there, and that the price may differ. Null for
 * a product with its own listing.
 */
export function sharedListingNote(ref: ProductRef): string | null {
  if (ref.sharedListing !== true) return null;
  return `Listed with other finishes. Choose ${finishName(ref.finish)} on the retailer's page; the price may differ.`;
}

/** The key the catalogue groups a product by: one retailer's frame in one finish (`CatalogEntry.productKey`). */
export function productKeyOf(ref: ProductRef): string {
  return `${ref.retailer}\u0000${ref.product}\u0000${ref.finish}`;
}

/** Where a person goes to buy it. Today the listed link; the one place tracking parameters will go. */
export function productLink(ref: ProductRef): string {
  return ref.url;
}

/**
 * A new frame for a catalogue entry with its left/bottom corner at `corner`: the entry's
 * drawing turned to `orientation` (a square stays as listed), the mat turned with it so the
 * same opening shows, labelled with the next free number, with a fresh id and the product.
 */
export function productFrameItem(doc: WallDoc, entry: CatalogEntry, orientation: Orientation, corner: Pt): FrameItem {
  const listed = entry.item;
  const size = oriented(listed.rect, orientation);
  const turned = size.w !== listed.rect.w;
  const mat = turned ? turnedMat(listed.rect, listed.frameWidth, listed.mat) : listed.mat;
  return {
    ...listed,
    id: newItemId(),
    rect: rect(corner.x, corner.y, size.w, size.h),
    label: nextItemLabel(doc, 'frame'),
    sizePreset: sizePresetFor(size.w, size.h),
    mat,
    productRef: productRefOf(entry),
  };
}

const PALETTE_FAMILY: Readonly<Record<string, FinishFamily>> = {
  black: 'black',
  white: 'white',
  'natural-oak': 'natural-wood',
  walnut: 'dark-wood',
  gold: 'brass-gold',
  silver: 'silver-chrome',
};

/** The finish family of each palette frame colour, by the colour it draws: a palette id and the same colour as hex are one. */
const FAMILY_OF_COLOR: ReadonlyMap<string, FinishFamily> = new Map(
  FRAME_COLORS.flatMap((c): Array<[string, FinishFamily]> => {
    const family = PALETTE_FAMILY[c.id];
    return family === undefined ? [] : [[c.hex, family]];
  }),
);

/**
 * The finish family a frame reads as: its product's (a blank finish reads the product name,
 * as the catalogue does), or else that of the palette colour it is drawn in, whether stored
 * as the palette id or as its hex (a product frame that has been detached keeps its hex). Any
 * other colour has none.
 */
export function frameFamily(item: FrameItem): FinishFamily | null {
  if (item.productRef !== undefined) return rowFamily(item.productRef);
  return FAMILY_OF_COLOR.get(resolveColor(item.frameColor)) ?? null;
}

/** The products (by `productKeyOf`) and finish families the frames on the wall already have. */
export function wallFinishes(doc: WallDoc): { readonly productKeys: ReadonlySet<string>; readonly families: ReadonlySet<FinishFamily> } {
  const productKeys = new Set<string>();
  const families = new Set<FinishFamily>();
  for (const item of Object.values(doc.items)) {
    if (item.type !== 'frame') continue;
    if (item.productRef !== undefined) productKeys.add(productKeyOf(item.productRef));
    const family = frameFamily(item);
    if (family !== null) families.add(family);
  }
  return { productKeys, families };
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The entries a frame of this product can be swapped for: `sameSize` (the entries of its outer
 * size, see `entriesOfSize`) in the order a shopper wants them. The product's own other
 * finishes first, in the order the list gives them; then those in the same finish family;
 * then the cheapest first, unpriced last; then by id. The product itself is among them, in
 * its place (the caller marks it). Works from what the frame saved, so a product that has left
 * the list still gets its choices.
 */
export function swapOptions(sameSize: readonly CatalogEntry[], current: ProductRef): CatalogEntry[] {
  const line = `${current.retailer}\u0000${current.product}`;
  const family = rowFamily(current);
  const rank = (e: CatalogEntry): number => (e.lineKey === line ? 0 : e.family === family ? 1 : 2);
  const order = new Map(sameSize.map((e, i) => [e.id, i]));
  return [...sameSize].sort((a, b) => {
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    if (rank(a) === 0) return (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0);
    if (a.priceCents !== b.priceCents) {
      if (a.priceCents === null) return 1;
      if (b.priceCents === null) return -1;
      return a.priceCents - b.priceCents;
    }
    return compare(a.id, b.id);
  });
}
