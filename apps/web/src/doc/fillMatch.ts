/**
 * From the sizes Fill the wall adds back to products a person can buy. The engine places
 * menu sizes (`buildFillMenu`); each addition is matched here to a catalogue entry of
 * exactly that outer size. What is matched is what the shopping list sells, so a match
 * never invents: no entry, no match.
 *
 * The rules (the app's settings for product matching, with `FILL_FAMILY_MIN_SIZES` in
 * `fillMenu.ts`, which decides the family when the wall has none):
 *  1. Candidates for an addition: the entries in the fill's family (every family when
 *     mixed) whose outer size is the addition's, either way up; the priced ones only when
 *     any is priced (`choosable`, as the menu counts them). None, or under a budget none
 *     priced (the total could not be kept to the cap): the fill fails with that addition.
 *  2. Preference: the line (`lineKey`, one retailer's product name) offering most of the
 *     distinct sizes the fill needs, so the additions read as one range; then an entry with
 *     its own listing over a shared one (a shared listing's price is another finish's and
 *     may be wrong); then the line first in the seeded order; then, within the line, the
 *     finish (`productKey`) offering most of the sizes, and the one first in the seeded
 *     order; then the entry first in the seeded order. The seeded order is the candidates'
 *     ids, sorted, shuffled by `createRng(seed)`: the same additions, entries and seed give
 *     the same matches, whatever order the entries come in.
 *  3. No budget: every addition takes its preferred candidate. A budget: each starts from
 *     its cheapest candidate (ties: own listing, then the seeded order), which is the menu's
 *     price, so the engine's total is the starting total; then, largest addition first
 *     (ties by the additions' order), each upgrades to its preferred candidate while the
 *     total stays within the budget.
 * Lengths are sixteenths of an inch; prices are whole cents.
 */
import { createRng, type FillAddition } from '@salon/layout';
import { sizeKey, type CatalogEntry, type FinishFamily } from './catalog';
import { choosable } from './fillMenu';

export interface ProductMatch {
  readonly additionId: string;
  /** The product to buy; its `sharedListing` says whether the price and link are another finish's. */
  readonly entry: CatalogEntry;
}

const keyOf = (e: CatalogEntry): string => sizeKey(e.item.rect.w, e.item.rect.h);

/** The seeded order of a set of ids: sorted, so the input order does not matter, then shuffled (Fisher–Yates). */
function seededRanks(ids: readonly string[], seed: number): Map<string, number> {
  const order = [...new Set(ids)].sort();
  const rng = createRng(seed);
  for (let i = order.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [order[i], order[j]] = [order[j] as string, order[i] as string];
  }
  return new Map(order.map((id, i) => [id, i]));
}

/** The first of `list` by `before`. */
function best<T>(list: readonly T[], before: (a: T, b: T) => number): T {
  return list.reduce((top, x) => (before(x, top) < 0 ? x : top));
}

/**
 * The product for each addition, in the additions' order, by the rules above; or the first
 * addition (in their order) no entry can be matched to. `entries` are the ones the fill may
 * draw from (the picker's filter), the same the menu was built from. Throws when the
 * cheapest matches already exceed the budget, which cannot happen when the engine was given
 * `buildFillMenu(entries, family, true)`: a bug, not something to tell the person.
 */
export function matchProducts(
  additions: readonly FillAddition[],
  entries: readonly CatalogEntry[],
  family: FinishFamily | 'mixed',
  seed: number,
  budgetCents: number | null,
): ProductMatch[] | { readonly missing: string } {
  const bySize = new Map<string, CatalogEntry[]>();
  for (const e of entries) {
    if (family !== 'mixed' && e.family !== family) continue;
    const list = bySize.get(keyOf(e));
    if (list === undefined) bySize.set(keyOf(e), [e]);
    else list.push(e);
  }

  const candidates: CatalogEntry[][] = [];
  for (const a of additions) {
    const list = choosable(bySize.get(sizeKey(a.w, a.h)) ?? []);
    if (list.length === 0 || (budgetCents !== null && list[0]?.priceCents === null)) return { missing: a.id };
    candidates.push(list);
  }

  const rank = seededRanks(candidates.flat().map((e) => e.id), seed);
  const r = (e: CatalogEntry): number => rank.get(e.id) ?? 0;
  // The distinct needed sizes each line and each finish of a line offers, and where each first comes in the seeded order.
  const lineSizes = new Map<string, Set<string>>();
  const finishSizes = new Map<string, Set<string>>();
  const lineRank = new Map<string, number>();
  const finishRank = new Map<string, number>();
  for (const e of candidates.flat()) {
    lineSizes.set(e.lineKey, (lineSizes.get(e.lineKey) ?? new Set()).add(keyOf(e)));
    finishSizes.set(e.productKey, (finishSizes.get(e.productKey) ?? new Set()).add(keyOf(e)));
    lineRank.set(e.lineKey, Math.min(lineRank.get(e.lineKey) ?? Infinity, r(e)));
    finishRank.set(e.productKey, Math.min(finishRank.get(e.productKey) ?? Infinity, r(e)));
  }
  const ownFirst = (a: CatalogEntry, b: CatalogEntry): number => Number(a.sharedListing) - Number(b.sharedListing);
  const preferredFirst = (a: CatalogEntry, b: CatalogEntry): number =>
    (lineSizes.get(b.lineKey)?.size ?? 0) - (lineSizes.get(a.lineKey)?.size ?? 0) ||
    ownFirst(a, b) ||
    (lineRank.get(a.lineKey) ?? 0) - (lineRank.get(b.lineKey) ?? 0) ||
    (finishSizes.get(b.productKey)?.size ?? 0) - (finishSizes.get(a.productKey)?.size ?? 0) ||
    (finishRank.get(a.productKey) ?? 0) - (finishRank.get(b.productKey) ?? 0) ||
    r(a) - r(b);
  const preferred = candidates.map((list) => best(list, preferredFirst));
  const matched = (chosen: readonly CatalogEntry[]): ProductMatch[] => additions.map((a, k) => ({ additionId: a.id, entry: chosen[k] as CatalogEntry }));
  if (budgetCents === null) return matched(preferred);

  // Under a budget every candidate is priced (rule 1).
  const price = (e: CatalogEntry): number => e.priceCents ?? 0;
  const chosen = candidates.map((list) => best(list, (a, b) => price(a) - price(b) || ownFirst(a, b) || r(a) - r(b)));
  let total = chosen.reduce((sum, e) => sum + price(e), 0);
  if (total > budgetCents) throw new RangeError(`the cheapest products cost ${total} cents, over the budget of ${budgetCents}`);
  const largestFirst = additions.map((_, k) => k).sort((p, q) => {
    const a = additions[p] as FillAddition;
    const b = additions[q] as FillAddition;
    return b.w * b.h - a.w * a.h || p - q;
  });
  for (const k of largestFirst) {
    const up = preferred[k] as CatalogEntry;
    const delta = price(up) - price(chosen[k] as CatalogEntry);
    if (total + delta <= budgetCents) {
      chosen[k] = up;
      total += delta;
    }
  }
  return matched(chosen);
}
