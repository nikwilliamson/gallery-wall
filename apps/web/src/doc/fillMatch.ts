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
 *  2. Preference, so the additions read as one range: lines (`lineKey`, one retailer's
 *     product name) are taken one at a time, each time the line offering most of the
 *     distinct sizes still to match (then the one with an own listing for most of them,
 *     then the line first in the seeded order), and it supplies all of those sizes. Within
 *     the line, a size takes an entry with its own listing over a shared one (a shared
 *     listing's price is another finish's and may be wrong), then the finish (`productKey`)
 *     offering most of the line's sizes, then the finish and the entry first in the seeded
 *     order. The seeded order is the candidates' ids, sorted, shuffled by `createRng(seed)`:
 *     the same additions, entries and seed give the same matches, whatever order the entries
 *     come in.
 *  3. No budget: every addition takes its preferred candidate. A budget:
 *     - The cheapest pick of a size is the cheapest of `priceSetters` (an own listing before
 *       a cheaper shared one, then the seeded order): the menu's price, so the cheapest
 *       total is what the engine costed. Over the budget: `{ overBudget }`.
 *     - The preferred matches, when their total is within the budget.
 *     - Else a single line supplying every size it offers at its cheapest, the rest at their
 *       cheapest: the line offering most sizes (at least two) whose total is within the
 *       budget, the cheapest of those; with none, every addition at its cheapest.
 *     - Then, largest addition first (ties by the additions' order), each addition the line
 *       does not supply upgrades to its preferred candidate while the total stays within
 *       the budget. The total never exceeds the budget.
 * Lengths are sixteenths of an inch; prices are whole cents.
 */
import { createRng, type FillAddition } from '@salon/layout';
import { sizeKey, type CatalogEntry, type FinishFamily } from './catalog';
import { choosable, priceSetters } from './fillMenu';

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

export type MatchResult = ProductMatch[] | { readonly missing: string } | { readonly overBudget: number };

/** How many product lines a set of matches buys from: fewer reads more as one set. */
export function distinctLines(matches: readonly ProductMatch[]): number {
  return new Set(matches.map((m) => m.entry.lineKey)).size;
}

/**
 * The product for each addition, in the additions' order, by the rules above; or the first
 * addition (in their order) no entry can be matched to (`missing`); or, under a budget,
 * what the cheapest matches cost when even that is over it (`overBudget`), which cannot
 * happen when the engine was given `buildFillMenu(entries, family, true)`. `entries` are the
 * ones the fill may draw from (the picker's filter), the same the menu was built from.
 */
export function matchProducts(
  additions: readonly FillAddition[],
  entries: readonly CatalogEntry[],
  family: FinishFamily | 'mixed',
  seed: number,
  budgetCents: number | null,
): MatchResult {
  const bySize = new Map<string, CatalogEntry[]>();
  for (const e of entries) {
    if (family !== 'mixed' && e.family !== family) continue;
    const list = bySize.get(keyOf(e));
    if (list === undefined) bySize.set(keyOf(e), [e]);
    else list.push(e);
  }

  // The candidates of each needed size, and each addition's size.
  const keys = additions.map((a) => sizeKey(a.w, a.h));
  const candidates = new Map<string, CatalogEntry[]>();
  for (const [k, a] of additions.map((a, i) => [keys[i] as string, a] as const)) {
    const list = candidates.get(k) ?? choosable(bySize.get(k) ?? []);
    if (list.length === 0 || (budgetCents !== null && list[0]?.priceCents === null)) return { missing: a.id };
    candidates.set(k, list);
  }
  const needed = [...candidates.keys()];
  const all = [...candidates.values()].flat();

  const rank = seededRanks(all.map((e) => e.id), seed);
  const r = (e: CatalogEntry): number => rank.get(e.id) ?? 0;
  // Each line's candidates by size, and where each line and each finish first comes in the seeded order.
  const lines = new Map<string, Map<string, CatalogEntry[]>>();
  const lineRank = new Map<string, number>();
  const finishRank = new Map<string, number>();
  for (const e of all) {
    const byKey = lines.get(e.lineKey) ?? new Map<string, CatalogEntry[]>();
    byKey.set(keyOf(e), [...(byKey.get(keyOf(e)) ?? []), e]);
    lines.set(e.lineKey, byKey);
    lineRank.set(e.lineKey, Math.min(lineRank.get(e.lineKey) ?? Infinity, r(e)));
    finishRank.set(e.productKey, Math.min(finishRank.get(e.productKey) ?? Infinity, r(e)));
  }
  const lr = (line: string): number => lineRank.get(line) ?? 0;
  const ownFirst = (a: CatalogEntry, b: CatalogEntry): number => Number(a.sharedListing) - Number(b.sharedListing);

  // Rule 2: lines one at a time, each the one covering most of the sizes still to match.
  const preferredOf = new Map<string, CatalogEntry>();
  const remaining = new Set(needed);
  while (remaining.size > 0) {
    let top: { line: string; cover: number; own: number } | null = null;
    for (const [line, byKey] of lines) {
      const offered = [...remaining].filter((k) => byKey.has(k));
      if (offered.length === 0) continue;
      const own = offered.filter((k) => byKey.get(k)?.some((e) => !e.sharedListing)).length;
      const here = { line, cover: offered.length, own };
      if (top === null || (here.cover - top.cover || here.own - top.own || lr(top.line) - lr(line)) > 0) top = here;
    }
    // Every needed size has a candidate, so some line covers what remains.
    const byKey = lines.get((top as { line: string }).line) as Map<string, CatalogEntry[]>;
    const covered = [...remaining].filter((k) => byKey.has(k));
    const finishCover = new Map<string, number>();
    for (const k of covered) for (const f of new Set(byKey.get(k)?.map((e) => e.productKey))) finishCover.set(f, (finishCover.get(f) ?? 0) + 1);
    const fc = (e: CatalogEntry): number => finishCover.get(e.productKey) ?? 0;
    const fr = (e: CatalogEntry): number => finishRank.get(e.productKey) ?? 0;
    for (const k of covered) {
      preferredOf.set(k, best(byKey.get(k) as CatalogEntry[], (a, b) => ownFirst(a, b) || fc(b) - fc(a) || fr(a) - fr(b) || r(a) - r(b)));
      remaining.delete(k);
    }
  }
  const preferred = keys.map((k) => preferredOf.get(k) as CatalogEntry);
  const matched = (chosen: readonly CatalogEntry[]): ProductMatch[] => additions.map((a, k) => ({ additionId: a.id, entry: chosen[k] as CatalogEntry }));
  if (budgetCents === null) return matched(preferred);

  // Rule 3. Under a budget every candidate is priced (rule 1).
  const price = (e: CatalogEntry): number => e.priceCents ?? 0;
  const total = (chosen: readonly CatalogEntry[]): number => chosen.reduce((sum, e) => sum + price(e), 0);
  const cheapestOf = (list: readonly CatalogEntry[]): CatalogEntry => best(priceSetters(list), (a, b) => price(a) - price(b) || r(a) - r(b));
  const cheapest = keys.map((k) => cheapestOf(candidates.get(k) as CatalogEntry[]));
  if (total(cheapest) > budgetCents) return { overBudget: total(cheapest) };
  if (total(preferred) <= budgetCents) return matched(preferred);

  const single = [...lines]
    .map(([line, byKey]) => {
      const chosen = keys.map((k, i) => (byKey.has(k) ? cheapestOf(byKey.get(k) as CatalogEntry[]) : (cheapest[i] as CatalogEntry)));
      return { line, byKey, cover: needed.filter((k) => byKey.has(k)).length, chosen, cost: total(chosen) };
    })
    .filter((o) => o.cover >= 2 && o.cost <= budgetCents)
    .sort((a, b) => b.cover - a.cover || a.cost - b.cost || lr(a.line) - lr(b.line))[0];
  const chosen = single === undefined ? [...cheapest] : [...single.chosen];
  let spent = total(chosen);
  const largestFirst = additions.map((_, k) => k).sort((p, q) => {
    const a = additions[p] as FillAddition;
    const b = additions[q] as FillAddition;
    return b.w * b.h - a.w * a.h || p - q;
  });
  for (const k of largestFirst) {
    if (single?.byKey.has(keys[k] as string)) continue;
    const delta = price(preferred[k] as CatalogEntry) - price(chosen[k] as CatalogEntry);
    if (spent + delta <= budgetCents) {
      chosen[k] = preferred[k] as CatalogEntry;
      spent += delta;
    }
  }
  return matched(chosen);
}
