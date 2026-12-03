/**
 * What Fill the wall may add, as the engine sees it: the menu of outer sizes the catalogue
 * offers (`buildFillMenu`), which finish families a wall's fill is in (`fillFamilies`: the
 * person's colours, or the one `chooseFillFamily` picks), and which frames suit a photograph
 * (`isPhotoEntry`). The engine works in sizes; `fillMatch.ts` turns the sizes it adds
 * back into products. Pure TS: it reads only the entries it is given. Lengths are
 * sixteenths of an inch; prices are whole cents.
 */
import type { MenuSize, SizeBand } from '@salon/layout';
import { FINISH_FAMILIES, SIZE_CLASS_BAND, sizeKey, type CatalogEntry, type FinishFamily } from './catalog';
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
 * The band the list's size classes put one outer size in (`SIZE_CLASS_BAND`: extra small and
 * small are small): the band most of its product lines (`lineKey`) are classed in, each line
 * counted once, in the band most of its entries are in. Undefined when none is classed, or
 * when two bands tie, and then the engine goes by the long side.
 */
export function classBand(sameSize: readonly CatalogEntry[]): SizeBand | undefined {
  const byLine = new Map<string, Map<SizeBand, number>>();
  for (const e of sameSize) {
    if (e.sizeClass === null) continue;
    const band = SIZE_CLASS_BAND[e.sizeClass];
    const tally = byLine.get(e.lineKey) ?? new Map<SizeBand, number>();
    tally.set(band, (tally.get(band) ?? 0) + 1);
    byLine.set(e.lineKey, tally);
  }
  const votes = new Map<SizeBand, number>();
  for (const tally of byLine.values()) {
    const band = leader(tally);
    if (band !== undefined) votes.set(band, (votes.get(band) ?? 0) + 1);
  }
  return leader(votes);
}

/** The key with the most, or undefined when there is none or two share the most. */
function leader<K>(tally: ReadonlyMap<K, number>): K | undefined {
  const most = Math.max(...tally.values());
  const leaders = [...tally].filter(([, n]) => n === most);
  return leaders.length === 1 ? leaders[0]?.[0] : undefined;
}

/**
 * The menu of sizes for a fill in `family` (every family when `'mixed'`): one size per outer
 * size (`sizeKey`, short side first) the family's entries come in. `offers` is how many
 * product lines (`lineKey`) the match may choose from for it (among `choosable`: the priced
 * ones when any is), so one product in five finishes counts once; `priceCents` the cheapest
 * of `priceSetters` (an own listing before a cheaper shared one), or null when none is
 * priced, and then the size is left out when a budget is set (the engine cannot cost it). A
 * square size may not turn. `band` is the list's size classes' (`classBand`), when they agree. By area, then id. Independent of the order of `entries`.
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
    const band = classBand(sameSize);
    menu.push({ id, w, h, offers, priceCents, turnable: w !== h, ...(band === undefined ? {} : { band }) });
  }
  return menu.sort((p, q) => p.w * p.h - q.w * q.h || (p.id < q.id ? -1 : p.id > q.id ? 1 : 0));
}

/** Families a fill picks by itself only when no other qualifies: a catch-all (gray, acrylic, marble…) and assorted colours are not one look. */
const LAST_RESORT: ReadonlySet<FinishFamily> = new Set(['colour', 'other']);

/**
 * The finish family a fill adds frames in when the person has picked no colours, so the
 * additions read as a set. A family's size count is its menu's length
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
export function chooseFillFamily(doc: WallDoc, entries: readonly CatalogEntry[], budgetSet: boolean): FinishFamily {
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

/**
 * The finish families a fill is in, the main one first: the person's colours, in the order
 * they picked them, less any `entries` has no frame in (the Library's filter may leave a
 * colour out); with none left, the one `chooseFillFamily` picks.
 */
export function fillFamilies(doc: WallDoc, entries: readonly CatalogEntry[], picked: readonly FinishFamily[], budgetSet: boolean): FinishFamily[] {
  const offered = new Set(entries.filter((e) => !budgetSet || e.priceCents !== null).map((e) => e.family));
  const families = [...new Set(picked)].filter((f) => offered.has(f));
  return families.length > 0 ? families : [chooseFillFamily(doc, entries, budgetSet)];
}

/** The proportions a photograph is printed in, short side over long: 2:3, 3:4, 4:5 and 5:7. Any size, large prints included. */
const PHOTO_PROPORTIONS: readonly number[] = [2 / 3, 3 / 4, 4 / 5, 5 / 7];
/** How far a size may be from a photo proportion and still count: 8.5 × 11 does not, 11 × 14 (close to 4:5) does. */
const PHOTO_PROPORTION_SLACK = 0.02;

/**
 * Whether an entry suits a photograph: it has a mat, and it holds a print in a photo
 * proportion (an art size as `artSizes` writes it, `8x10`). Size does not come into it: a
 * 24 × 36 print is a photograph as much as a 4 × 6 is.
 */
export function isPhotoEntry(entry: CatalogEntry): boolean {
  if (entry.item.mat === null) return false;
  return entry.artSizes.some((key) => {
    const [a, b] = key.split('x').map(Number);
    if (a === undefined || b === undefined || !(a > 0 && b > 0)) return false;
    const ratio = Math.min(a, b) / Math.max(a, b);
    return PHOTO_PROPORTIONS.some((p) => Math.abs(ratio - p) <= PHOTO_PROPORTION_SLACK);
  });
}

/**
 * `menu` cut down to the sizes some entry suits a photograph in (`isPhotoEntry`), for a wall of
 * photographs. A fill has to close rows and corners, so the whole menu comes back when that
 * would leave fewer than `FILL_FAMILY_MIN_SIZES` sizes or none of the menu's smaller half.
 */
export function photoMenu(menu: readonly MenuSize[], entries: readonly CatalogEntry[]): MenuSize[] {
  const suited = new Set(entries.filter(isPhotoEntry).map(keyOf));
  const narrowed = menu.filter((m) => suited.has(m.id));
  const middle = menu[Math.floor(menu.length / 2)];
  const hasSmall = middle !== undefined && narrowed.some((m) => m.w * m.h <= middle.w * middle.h);
  return narrowed.length >= FILL_FAMILY_MIN_SIZES && hasSmall ? narrowed : [...menu];
}
