/**
 * Side columns: how one member of each pair is stacked on the right of the
 * axis. The left side is the mirror image, so this decides the whole shape.
 *
 * The rule is first-fit, largest first. Pairs are taken in order of area and
 * each goes into the first column (counting outward from the axis) that it
 * still fits in: the column's height with the piece and a gap added must not
 * pass the target height by more than the slack. A piece that fits no column
 * starts a new one further out. So the big pieces end up next to the axis,
 * each column reads largest at the top to smallest at the bottom, and small
 * pieces fill the room left under big ones.
 *
 * The only free choice is the target height, and each target is a "recipe".
 * The targets tried, in order:
 *
 *  1. the reference height, when there is one: the center column's height, or
 *     the centerpiece's (columns level with the anchor or the TV);
 *  2. the height of a box of Salon's favourite shape (1.6 wide to 1 high) with
 *     the area of all the pieces;
 *  3. the height of the first 1, 2, 3, ... pairs stacked: every column count
 *     from "all in a row" to "one column a side".
 *
 * Targets that give the same columns are dropped, and at most MAX_RECIPES are
 * kept.
 */
import { stackHeight, type Pair } from './pairing';
import { COLUMN_SLACK_GAPS, MAX_RECIPES, TARGET_ASPECT } from './tuning';

export interface Column {
  /** Top to bottom. */
  readonly pairs: Pair[];
  /** The widest piece. */
  readonly w: number;
  /** The pieces stacked at the gap. */
  readonly h: number;
}

/** First-fit columns for one target height. `pairs` must be largest first. */
export function fillColumns(pairs: readonly Pair[], target: number, gap: number): Column[] {
  const limit = target + COLUMN_SLACK_GAPS * gap;
  const columns: Array<{ pairs: Pair[]; w: number; h: number }> = [];
  for (const pair of pairs) {
    const home = columns.find((c) => c.h + gap + pair.h <= limit);
    if (home === undefined) {
      columns.push({ pairs: [pair], w: pair.w, h: pair.h });
    } else {
      home.pairs.push(pair);
      home.w = Math.max(home.w, pair.w);
      home.h += gap + pair.h;
    }
  }
  return columns;
}

/** Which pairs are in which column, as text: two recipes with the same key are the same arrangement. */
export function recipeKey(columns: readonly Column[], pairs: readonly Pair[]): string {
  return columns.map((c) => c.pairs.map((p) => pairs.indexOf(p)).join(' ')).join(',');
}

/**
 * The distinct column arrangements to try, in the order above. `reference` is the height the
 * columns should match, or null; `area` is the area of everything in the arrangement.
 * With no pairs there is one recipe: no columns.
 */
export function columnRecipes(pairs: readonly Pair[], reference: number | null, gap: number, area: number): Column[][] {
  const targets = reference === null ? [] : [reference];
  targets.push(Math.sqrt(area / TARGET_ASPECT));
  for (let k = 1; k <= pairs.length; k++) targets.push(stackHeight(pairs.slice(0, k), gap));

  const recipes: Column[][] = [];
  const seen = new Set<string>();
  for (const target of targets) {
    if (recipes.length >= MAX_RECIPES) break;
    const columns = fillColumns(pairs, target, gap);
    const key = recipeKey(columns, pairs);
    if (seen.has(key)) continue;
    seen.add(key);
    recipes.push(columns);
  }
  return recipes;
}
