/**
 * What Fill the wall may add, as the engine sees it: the menu of outer sizes the catalogue
 * offers in one finish family (`buildFillMenu`), and which family that is for a wall
 * (`chooseFillFamily`). The engine works in sizes; `fillMatch.ts` turns the sizes it adds
 * back into products. Pure TS: it reads only the entries it is given. Lengths are
 * sixteenths of an inch; prices are whole cents.
 */
import type { MenuSize } from '@salon/layout';
import { FINISH_FAMILIES, sizeKey, type CatalogEntry, type FinishFamily } from './catalog';
import { frameFamily } from './product';
import type { WallDoc } from './types';

/**
 * A family the fill may pick by itself (no finish on the wall to follow) offers at least
 * this many sizes: fewer and a fill in it is a few sizes repeated; more and fewer families
 * qualify, so walls get less variety of finish.
 */
export const FILL_FAMILY_MIN_SIZES = 6;

/** FNV-1a over the text's UTF-16 code units, 32-bit, unsigned. */
export function hashString(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

const inFamily = (family: FinishFamily | 'mixed') => (e: CatalogEntry): boolean => family === 'mixed' || e.family === family;

const keyOf = (e: CatalogEntry): string => sizeKey(e.item.rect.w, e.item.rect.h);

/** The entries a product match may choose from for one size: the priced ones when any is priced, else all of them. */
export function choosable(sameSize: readonly CatalogEntry[]): CatalogEntry[] {
  const priced = sameSize.filter((e) => e.priceCents !== null);
  return priced.length > 0 ? priced : [...sameSize];
}

/**
 * The menu of sizes for a fill in `family` (every family when `'mixed'`): one size per outer
 * size (`sizeKey`, short side first) the family's entries come in. `offers` is how many
 * entries the match may choose from for it (`choosable`: the priced ones when any is, so
 * the engine's "many products offer this" means many the match can actually take);
 * `priceCents` the cheapest priced, or null when none is priced, and then the size is left
 * out when a budget is set (the engine cannot cost it). A square size may not turn. By area,
 * then id. Independent of the order of `entries`.
 */
export function buildFillMenu(entries: readonly CatalogEntry[], family: FinishFamily | 'mixed', budgetSet: boolean): MenuSize[] {
  const bySize = new Map<string, CatalogEntry[]>();
  for (const e of entries.filter(inFamily(family))) {
    const list = bySize.get(keyOf(e));
    if (list === undefined) bySize.set(keyOf(e), [e]);
    else list.push(e);
  }
  const menu: MenuSize[] = [];
  for (const [id, sameSize] of bySize) {
    const offered = choosable(sameSize);
    const prices = offered.flatMap((e) => (e.priceCents === null ? [] : [e.priceCents]));
    const priceCents = prices.length > 0 ? Math.min(...prices) : null;
    if (budgetSet && priceCents === null) continue;
    const { w: a, h: b } = (sameSize[0] as CatalogEntry).item.rect;
    const [w, h] = a <= b ? [a, b] : [b, a];
    menu.push({ id, w, h, offers: offered.length, priceCents, turnable: w !== h });
  }
  return menu.sort((p, q) => p.w * p.h - q.w * q.h || (p.id < q.id ? -1 : p.id > q.id ? 1 : 0));
}

/** How many distinct sizes each family's entries come in. */
function sizesPerFamily(entries: readonly CatalogEntry[]): Map<FinishFamily, number> {
  const sizes = new Map<FinishFamily, Set<string>>();
  for (const e of entries) sizes.set(e.family, (sizes.get(e.family) ?? new Set()).add(keyOf(e)));
  return new Map([...sizes].map(([family, set]) => [family, set.size]));
}

/**
 * The finish family a fill adds frames in, so the additions read as a set. `'mixed'` when
 * the person allows mixed finishes. Else the family most frames on the wall are in
 * (`frameFamily`; generic frames count by their palette colour), among the families the
 * entries offer, ties by `FINISH_FAMILIES` order. With none on the wall, one of the families
 * offering at least `FILL_FAMILY_MIN_SIZES` sizes, picked by the wall's id (`hashString`) in
 * `FINISH_FAMILIES` order, so a wall keeps its family from one fill to the next; with none
 * that large, the family with most sizes (ties by `FINISH_FAMILIES` order, and the first
 * family when there are no entries at all, whose menu is then empty).
 */
export function chooseFillFamily(doc: WallDoc, entries: readonly CatalogEntry[], mixed: boolean): FinishFamily | 'mixed' {
  if (mixed) return 'mixed';
  const sizes = sizesPerFamily(entries);
  const onWall = new Map<FinishFamily, number>();
  for (const item of Object.values(doc.items)) {
    if (item.type !== 'frame') continue;
    const family = frameFamily(item);
    if (family !== null && sizes.has(family)) onWall.set(family, (onWall.get(family) ?? 0) + 1);
  }
  const most = (count: (f: FinishFamily) => number): FinishFamily =>
    FINISH_FAMILIES.reduce((best, f) => (count(f) > count(best) ? f : best), FINISH_FAMILIES[0] as FinishFamily);
  if (onWall.size > 0) return most((f) => onWall.get(f) ?? 0);
  const eligible = FINISH_FAMILIES.filter((f) => (sizes.get(f) ?? 0) >= FILL_FAMILY_MIN_SIZES);
  if (eligible.length > 0) return eligible[hashString(doc.id) % eligible.length] as FinishFamily;
  return most((f) => sizes.get(f) ?? 0);
}
