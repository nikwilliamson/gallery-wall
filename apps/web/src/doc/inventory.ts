/**
 * The generated frame inventory (`items/frameInventory.json`, from the owner's CSV by
 * `items/convert.ts`) as the rows the catalogue is built from: one `CatalogFrame` per variant,
 * in the CSV's line order. Pure TS with no file in it, so tests can feed it any inventory.
 */
import type { Dimensions, FrameInventory, Product, Variant } from '../../../../items/types';
import type { CatalogFrame, InchSize } from './frameCatalog';

const size = (d: Dimensions | { diameter: number } | undefined): InchSize | null => {
  if (d === undefined) return null;
  return 'diameter' in d ? { w: d.diameter, h: d.diameter } : { w: d.width, h: d.height };
};

/** A frame's outside, or null when either side is missing. */
const outside = (f: Variant['frame']): InchSize | null => (f?.width === undefined || f.height === undefined ? null : { w: f.width, h: f.height });

function toRow(inventory: FrameInventory, product: Product, v: Variant): CatalogFrame {
  const finish = v.finish ?? product.finish ?? v.finishOptions?.join(', ') ?? '';
  return {
    line: v.line,
    retailer: inventory.retailers[product.retailer].name,
    product: product.name,
    finish,
    sizeLabel: v.size.label ?? '',
    sizeClass: v.size.class,
    art: size(v.art),
    matText: v.matText ?? '',
    matOpening: size(v.matOpening),
    frame: outside(v.frame),
    depth: v.frame?.depth ?? null,
    price: v.price.current,
    regPrice: v.price.regular ?? null,
    url: v.url ?? product.url ?? '',
    notes: (v.issues ?? []).map((i) => i.note).join('; '),
    colorFamilies: v.colorFamilies ?? product.colorFamilies ?? [],
    signature: v.signature ?? product.signature ?? [],
    worksWith: v.worksWith ?? product.worksWith ?? [],
  };
}

/** One catalogue row per variant, in the order of the CSV it came from. */
export function inventoryRows(inventory: FrameInventory): CatalogFrame[] {
  return inventory.products
    .flatMap((product) => product.variants.map((v) => toRow(inventory, product, v)))
    .sort((a, b) => a.line - b.line);
}
