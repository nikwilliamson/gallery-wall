/**
 * Turns the wall and the person's answers into one Fill the wall request for the engine
 * (`@salon/layout`'s fill). Pure. What a fill keeps, removes and must use:
 *
 *  - A fill touches FRAMES only, and only those at the top level of the wall: a frame in a
 *    group or on a shelf stays where it is, whatever the answers. Canvases, mirrors, TVs,
 *    shelves (with what is on them) and objects always stay and are obstacles. An area fill
 *    touches only the frames in that area (`itemsInArea`).
 *  - Keep layout, yes: nothing moves and nothing goes. Every piece is an obstacle.
 *  - Keep layout, no: of the frames a fill may touch, a locked one, or one marked "already on
 *    the wall" (`mountFixed`, even if since unlocked), stays (an obstacle); an owned one ("I
 *    have this") must be used and may move; any other is removed and replaced by the fill.
 *    Everything else on the wall is an obstacle.
 *  - Obstacles are held `gap` away (a TV `gapFromTv(gap)`), and the keep-outs and keep-clear
 *    areas are carried as every arrange run carries them (`wallObstacles`).
 *
 * The spaces: a whole-wall fill fills each usable layout area (`usableAreas`, in `areaOrder`:
 * no layout area that overlaps another, each cut down to the arrange area, so each has a
 * positive size); with none, the arrange area as one space, `'wall'`. An area fill fills that
 * layout area cut down to the arrange area. The request is always well formed for
 * `checkFillRequest`: space ids are unique, every space and must-use frame has a positive
 * size, and the menu leaves out unpriced sizes under a budget (`buildFillMenu`).
 */
import { FILL_ADDITIONS_DEFAULT, FILL_FLOOR_DEFAULT, type FillFrame, type FillRequest, type FillStyle, type Obstacle, type SizePreference } from '@salon/layout';
import { areaOf, areaOfItem, itemsInArea, layoutAreas } from './areas';
import { applyFilter, type Catalog, type CatalogEntry, type CatalogFilter, type FinishFamily } from './catalog';
import { buildFillMenu, chooseFillFamily, FILL_FAMILY_MIN_SIZES, hangsOnWall } from './fillMenu';
import { isEffectivelyLocked, parentGroupId } from './groups';
import { itemList } from './items';
import { MAX_ITEMS } from './limits';
import { selectArrangeArea } from './selectors';
import { aboveCeilingMargin, intersection, usableAreas } from './toAreasRequest';
import { LAYOUT_QUANTUM, stayingPiece, wallObstacles } from './toLayoutRequest';
import { gapFromTv } from './tv';
import type { AreaId, ItemId, Rect, Sx, WallDoc } from './types';

/** What a fill covers: the whole wall, or one layout area. */
export type FillScope = { readonly kind: 'wall' } | { readonly kind: 'area'; readonly id: AreaId };

/** The setup step's answers. */
export interface FillAnswers {
  /** Yes: every piece stays where it is and the fill grows around them. */
  readonly keepLayout: boolean;
  readonly sizePreference: SizePreference;
  readonly style: FillStyle;
  /** A hard cap on what the additions cost, in whole cents, or null for none. */
  readonly budgetCents: number | null;
  readonly mixedFinishes: boolean;
  /** Yes: no added frame hangs lower than `FILL_FLOOR_DEFAULT` above the floor. No: the fill runs down to the arrange area's foot. */
  readonly aboveFloor: boolean;
  /** The most frames the fill adds, or null for no limit but the wall's own (`MAX_ITEMS`). */
  readonly maxFrames: number | null;
}

export const DEFAULT_FILL_ANSWERS: FillAnswers = {
  keepLayout: true,
  sizePreference: 'larger',
  style: 'mosaic',
  budgetCents: null,
  mixedFinishes: false,
  aboveFloor: true,
  maxFrames: FILL_ADDITIONS_DEFAULT,
};

/** What a fill does to the pieces on the wall now, each list back to front (`itemOrder`). */
export interface FillPlan {
  /** Frames the fill takes off the wall: neither locked nor owned, with "Keep layout" off. */
  readonly removals: readonly ItemId[];
  /** Owned frames the fill must use and may move. */
  readonly mustUse: readonly ItemId[];
  /** Everything else: it stays where it is, as an obstacle. */
  readonly staying: readonly ItemId[];
  /**
   * Of `removals`, the frames a whole-wall fill over layout areas takes off although they hang
   * outside every area it fills, so the setup step can say so. Empty for an area fill, and
   * when the fill covers the whole arrange area.
   */
  readonly outsideAreas: readonly ItemId[];
}

/**
 * A frame a fill may move or remove: a frame at the top level of the wall (in no group, on no
 * shelf), not locked (`isEffectivelyLocked`) and not marked "already on the wall" (`mountFixed`).
 */
export function fillMayTouch(doc: WallDoc, id: ItemId): boolean {
  const item = doc.items[id];
  return item !== undefined && item.type === 'frame' && item.parentId === null && parentGroupId(doc, id) === null && !isEffectivelyLocked(doc, id) && !item.mountFixed;
}

/** A frame a fill (with "Keep layout" off) must use and may move: one it may touch that is owned. */
export const fillMustUse = (doc: WallDoc, id: ItemId): boolean => fillMayTouch(doc, id) && doc.items[id]?.owned === true;

/** A frame a fill (with "Keep layout" off) takes off the wall: one it may touch that is not owned. */
export const fillRemoves = (doc: WallDoc, id: ItemId): boolean => fillMayTouch(doc, id) && doc.items[id]?.owned !== true;

export function fillPlan(doc: WallDoc, scope: FillScope, keepLayout: boolean): FillPlan {
  const all = itemList(doc).map((item) => item.id);
  if (keepLayout) return { removals: [], mustUse: [], staying: all, outsideAreas: [] };
  const inScope = new Set<ItemId>(scope.kind === 'wall' ? all : itemsInArea(doc, scope.id));
  const removals: ItemId[] = [];
  const mustUse: ItemId[] = [];
  const staying: ItemId[] = [];
  for (const id of all) {
    if (inScope.has(id) && fillMustUse(doc, id)) mustUse.push(id);
    else if (inScope.has(id) && fillRemoves(doc, id)) removals.push(id);
    else staying.push(id);
  }
  // The areas a whole-wall fill fills; none when it fills the arrange area.
  const filled = new Set<string>(scope.kind === 'wall' ? usableAreas(doc).map(({ area }) => area.id) : []);
  const outsideAreas = filled.size === 0 ? [] : removals.filter((id) => !filled.has(areaOfItem(doc, id) ?? ''));
  return { removals, mustUse, staying, outsideAreas };
}

export interface BuiltFillRequest {
  readonly ok: true;
  readonly request: FillRequest;
  readonly scope: FillScope;
  /** The frames to take off the wall when the fill lands (`FillPlan.removals`). */
  readonly removals: readonly ItemId[];
  /** The finish family the additions are matched in (`chooseFillFamily`). */
  readonly family: FinishFamily | 'mixed';
  /** The entries the additions may be matched to: the filter's, in `family` (all of them when mixed). */
  readonly entries: readonly CatalogEntry[];
  /** A whole-wall fill on a wall with layout areas, none of them usable (overlapping, or above the ceiling margin): it fills the whole arrange area instead. */
  readonly usedWholeWall: boolean;
}

export type FillRequestProblem = {
  readonly ok: false;
  /**
   * 'no-layout-area': the margins and trim leave nowhere to fill, or the area lies wholly outside
   * that; 'area-above-ceiling': the area lies wholly in the band under the ceiling arranging keeps
   * clear; 'not-a-layout-area': the id names no layout area (a keep-clear area, or none).
   */
  readonly reason: 'no-layout-area' | 'area-above-ceiling' | 'not-a-layout-area';
};

/** The spaces to fill and the gap to fill them at, or why there are none. */
function spacesOf(doc: WallDoc, scope: FillScope, gap: Sx): { spaces: { id: string; rect: Rect }[]; gap: Sx; usedWholeWall: boolean } | FillRequestProblem {
  const arrange = selectArrangeArea(doc);
  if (scope.kind === 'area') {
    const area = areaOf(doc, scope.id);
    if (area === undefined || area.kind !== 'layout') return { ok: false, reason: 'not-a-layout-area' };
    if (aboveCeilingMargin(doc, area.rect)) return { ok: false, reason: 'area-above-ceiling' };
    const rect = arrange === null ? null : intersection(area.rect, arrange);
    if (rect === null) return { ok: false, reason: 'no-layout-area' };
    return { spaces: [{ id: area.id, rect }], gap: area.gap ?? gap, usedWholeWall: false };
  }
  if (arrange === null) return { ok: false, reason: 'no-layout-area' };
  const usable = usableAreas(doc);
  const spaces = usable.length === 0 ? [{ id: 'wall', rect: arrange }] : usable.map(({ area, rect }) => ({ id: area.id as string, rect }));
  return { spaces, gap, usedWholeWall: usable.length === 0 && layoutAreas(doc).length > 0 };
}

/**
 * The fill's request for `scope` under `answers`, drawing on the catalogue entries `filter`
 * leaves, or why no fill can run there. `gap` is the gap between frames (an area fill uses
 * the area's own gap where it has one); `seed` picks among equally good fills.
 */
export function buildFillRequest(
  doc: WallDoc,
  scope: FillScope,
  answers: FillAnswers,
  catalog: Catalog,
  filter: CatalogFilter,
  seed: number,
  gap: Sx,
): BuiltFillRequest | FillRequestProblem {
  const where = spacesOf(doc, scope, gap);
  if ('ok' in where) return where;
  const plan = fillPlan(doc, scope, answers.keepLayout);

  const obstacles: Obstacle[] = wallObstacles(doc);
  for (const id of plan.staying) {
    const item = doc.items[id];
    if (item !== undefined) obstacles.push(stayingPiece(item, item.type === 'tv' ? gapFromTv(where.gap) : where.gap));
  }
  const mustUse: FillFrame[] = plan.mustUse.flatMap((id) => {
    const item = doc.items[id];
    return item === undefined ? [] : [{ id, w: item.rect.w, h: item.rect.h, home: item.rect }];
  });

  const budgetSet = answers.budgetCents !== null;
  const filtered = applyFilter(catalog, filter).filter(hangsOnWall);
  const family = chooseFillFamily(doc, filtered, answers.mixedFinishes, budgetSet);
  // Priced sizes first, budget or not, so the summary and the shopping list can total the
  // fill; unpriced sizes come in only when the family has too few priced ones to vary.
  const priced = buildFillMenu(filtered, family, true);
  const menu = budgetSet || priced.length >= FILL_FAMILY_MIN_SIZES ? priced : buildFillMenu(filtered, family, false);
  const entries = family === 'mixed' ? filtered : filtered.filter((e) => e.family === family);
  const count = Object.keys(doc.items).length - plan.removals.length;
  const room = Math.max(0, MAX_ITEMS - count);

  const request: FillRequest = {
    spaces: where.spaces,
    obstacles,
    mustUse,
    menu,
    options: {
      style: answers.style,
      sizePreference: answers.sizePreference,
      gap: where.gap,
      anchorY: doc.constraints.centerlineHeight,
      seed,
      budgetCents: answers.budgetCents,
      maxAdditions: answers.maxFrames === null ? room : Math.min(answers.maxFrames, room),
      quantum: LAYOUT_QUANTUM,
      // Wall coordinates run up from the floor, as `anchorY` does.
      ...(answers.aboveFloor ? { floorY: FILL_FLOOR_DEFAULT } : {}),
    },
  };
  return { ok: true, request, scope, removals: plan.removals, family, entries, usedWholeWall: where.usedWholeWall };
}

