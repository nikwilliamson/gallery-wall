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

/**
 * Whether a fill may hang this entry on a wall. A tabletop frame (named "…Tabletop…" or
 * "…Table Frame…", e.g. "Wood Gallery Tabletop Frames", "Double Matted Table Frame") is made to
 * stand on a table, so it is left out of every fill's menu and matching; the Library still lists it.
 */
export function hangsOnWall(entry: CatalogEntry): boolean {
  const name = entry.row.product.toLowerCase();
  return !name.includes('tabletop') && !name.includes('table frame');
}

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
 * The entries whose price stands for a size: the priced ones with their own listing when
 * any, else every priced one. A shared listing's price is another finish's and may be wrong
 * for this one, so it never undercuts an own listing. Empty when none is priced.
 */
export function priceSetters(sameSize: readonly CatalogEntry[]): CatalogEntry[] {
  const priced = sameSize.filter((e) => e.priceCents !== null);
  const own = priced.filter((e) => !e.sharedListing);
  return own.length > 0 ? own : priced;
}

/**
 * The menu of sizes for a fill in `family` (every family when `'mixed'`): one size per outer
 * size (`sizeKey`, short side first) the family's entries come in. `offers` is how many
 * product lines (`lineKey`) the match may choose from for it (among `choosable`: the priced
 * ones when any is), so one product in five finishes counts once; `priceCents` the cheapest
 * of `priceSetters` (an own listing before a cheaper shared one), or null when none is
 * priced, and then the size is left out when a budget is set (the engine cannot cost it). A
 * square size may not turn. By area, then id. Independent of the order of `entries`.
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
    const prices = priceSetters(sameSize).map((e) => e.priceCents as number);
    const priceCents = prices.length > 0 ? Math.min(...prices) : null;
    if (budgetSet && priceCents === null) continue;
    const { w: a, h: b } = (sameSize[0] as CatalogEntry).item.rect;
    const [w, h] = a <= b ? [a, b] : [b, a];
    const offers = new Set(choosable(sameSize).map((e) => e.lineKey)).size;
    menu.push({ id, w, h, offers, priceCents, turnable: w !== h });
  }
  return menu.sort((p, q) => p.w * p.h - q.w * q.h || (p.id < q.id ? -1 : p.id > q.id ? 1 : 0));
}

/** Families a fill picks by itself only when no other qualifies: a catch-all (gray, acrylic, marble…) and assorted colours are not one look. */
const LAST_RESORT: ReadonlySet<FinishFamily> = new Set(['colour', 'other']);

/**
 * The finish family a fill adds frames in, so the additions read as a set. `'mixed'` when
 * the person allows mixed finishes. A family's size count is its menu's length
 * (`buildFillMenu` with `budgetSet`, so under a budget only priced sizes count).
 *  - The family most frames on the wall are in (`frameFamily`; generic frames count by
 *    their palette colour), ties by `FINISH_FAMILIES` order, among those with any size, or
 *    under a budget at least `FILL_FAMILY_MIN_SIZES`.
 *  - Else (nothing on the wall, or its families too thin under the budget) one of the
 *    families with at least `FILL_FAMILY_MIN_SIZES` sizes, picked by the wall's id
 *    (`hashString`) in `FINISH_FAMILIES` order, so a wall keeps its family from one fill to
 *    the next; colour and other only when no other family qualifies.
 *  - Else the family with most sizes (ties by `FINISH_FAMILIES` order; the first family
 *    when there are none, whose menu is then empty).
 */
export function chooseFillFamily(doc: WallDoc, entries: readonly CatalogEntry[], mixed: boolean, budgetSet: boolean): FinishFamily | 'mixed' {
  if (mixed) return 'mixed';
  const sizes = new Map(FINISH_FAMILIES.map((f) => [f, buildFillMenu(entries, f, budgetSet).length]));
  const count = (f: FinishFamily): number => sizes.get(f) ?? 0;
  const enough = (f: FinishFamily): boolean => count(f) >= FILL_FAMILY_MIN_SIZES;
  const onWall = new Map<FinishFamily, number>();
  for (const item of Object.values(doc.items)) {
    if (item.type !== 'frame') continue;
    const family = frameFamily(item);
    if (family !== null && (budgetSet ? enough(family) : count(family) > 0)) onWall.set(family, (onWall.get(family) ?? 0) + 1);
  }
  const most = (score: (f: FinishFamily) => number): FinishFamily =>
    FINISH_FAMILIES.reduce((best, f) => (score(f) > score(best) ? f : best), FINISH_FAMILIES[0] as FinishFamily);
  if (onWall.size > 0) return most((f) => onWall.get(f) ?? 0);
  const preferred = FINISH_FAMILIES.filter((f) => enough(f) && !LAST_RESORT.has(f));
  const eligible = preferred.length > 0 ? preferred : FINISH_FAMILIES.filter(enough);
  if (eligible.length > 0) return eligible[hashString(doc.id) % eligible.length] as FinishFamily;
  return most(count);
}
