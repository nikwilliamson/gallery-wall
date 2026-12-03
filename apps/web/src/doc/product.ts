/**
 * A frame on the wall that is a retailer's product: the reference it keeps (`ProductRef`),
 * the frame made from a catalogue entry, when a hand edit makes it something else, and the
 * finishes a wall already has. Pure TS; the catalogue's own list is not read here, only the
 * entries it is given. Lengths are sixteenths of an inch; prices are whole cents.
 */
import { rect } from '@salon/geometry';
import { rowFamily, sizeKey, type CatalogEntry, type FinishFamily } from './catalog';
import { matForOpening, openingFor, oriented, sizePresetFor, type Orientation } from './framing';
import { newItemId } from './ids';
import { nextItemLabel } from './items';
import type { FrameItem, MatSpec, ProductRef, Pt, Rect, Sx, WallDoc } from './types';

/** What a frame keeps of the catalogue entry it was made from. */
export function productRefOf(entry: CatalogEntry): ProductRef {
  const { retailer, product, finish, sizeLabel, url } = entry.row;
  return { id: entry.id, retailer, product, finish, sizeLabel, priceCents: entry.priceCents, url };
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
  const opening = listed.mat === null ? null : openingFor(listed.rect, listed.frameWidth, listed.mat);
  const mat =
    !turned || listed.mat === null || opening === null
      ? listed.mat
      : matForOpening(size, listed.frameWidth, { w: opening.h, h: opening.w }, listed.mat.color);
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

const sameMat = (a: MatSpec | null, b: MatSpec | null): boolean =>
  a === b || (a !== null && b !== null && a.color === b.color && a.top === b.top && a.side === b.side && a.bottom === b.bottom);

/**
 * Whether a hand edit makes a product frame something else, so it stops naming its product:
 * the size changes as a set (a move, or width and height swapped, is not a change), or the
 * moulding, the colour or the mat differs. A name, a place, a lock, "owned" and a rotation
 * are not edits to the frame.
 */
export function detachesProduct(
  current: FrameItem,
  change: { readonly rect?: Rect; readonly frameWidth?: Sx; readonly frameColor?: string; readonly mat?: MatSpec | null },
): boolean {
  const { rect: next, frameWidth, frameColor, mat } = change;
  if (next !== undefined && sizeKey(next.w, next.h) !== sizeKey(current.rect.w, current.rect.h)) return true;
  if (frameWidth !== undefined && frameWidth !== current.frameWidth) return true;
  if (frameColor !== undefined && frameColor !== current.frameColor) return true;
  return mat !== undefined && !sameMat(mat, current.mat);
}

/** The finish family of each palette frame colour. */
const PALETTE_FAMILY: Readonly<Record<string, FinishFamily>> = {
  black: 'black',
  white: 'white',
  'natural-oak': 'natural-wood',
  walnut: 'dark-wood',
  gold: 'brass-gold',
  silver: 'silver-chrome',
};

/**
 * The finish family a frame reads as: its product's (a blank finish reads the product name,
 * as the catalogue does), or its palette colour's. A custom colour has none.
 */
export function frameFamily(item: FrameItem): FinishFamily | null {
  if (item.productRef !== undefined) return rowFamily(item.productRef);
  return PALETTE_FAMILY[item.frameColor] ?? null;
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
