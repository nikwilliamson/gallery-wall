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
 * The spaces: a whole-wall fill fills the whole wall as one space, `'wall'`: the layout area
 * (`selectLayoutArea`, the wall inside its edge margin and trim), so it also uses the band under
 * the ceiling that arranging keeps clear. Layout areas do not divide it. An area fill fills that
 * layout area cut down to the arrange area. The request is always well formed for
 * `checkFillRequest`: space ids are unique, every space and must-use frame has a positive
 * size, and the menu leaves out unpriced sizes under a budget (`buildFillMenu`).
 *
 * The person never gives a number of frames: the fill adds as many as fit (up to the wall's
 * own piece limit), and "Density" sets how far apart they hang (`fillGap`).
 */
import { FILL_FLOOR_DEFAULT, type FillFrame, type FillLook, type FillRequest, type Obstacle, type SizePreference } from '@salon/layout';
import { areaOf, itemsInArea } from './areas';
import { applyFilter, type Catalog, type CatalogEntry, type CatalogFilter, type FinishFamily } from './catalog';
import { buildFillMenu, fillFamilies, FILL_FAMILY_MIN_SIZES, hangsOnWall, photoMenu } from './fillMenu';
import { isEffectivelyLocked, parentGroupId } from './groups';
import { itemList } from './items';
import { MAX_ITEMS } from './limits';
import { selectArrangeArea, selectLayoutArea } from './selectors';
import { aboveCeilingMargin, intersection } from './toAreasRequest';
import { LAYOUT_QUANTUM, stayingPiece, wallObstacles } from './toLayoutRequest';
import { gapFromTv } from './tv';
import type { AreaId, ItemId, Rect, Sx, WallDoc } from './types';

/** What a fill covers: the whole wall, or one layout area. */
export type FillScope = { readonly kind: 'wall' } | { readonly kind: 'area'; readonly id: AreaId };

/** How far apart a fill hangs its frames. */
export type FillDensity = 'airy' | 'balanced' | 'packed';
/** What the added frames are for, from every one a photograph to every one a piece of art. */
export type FillContents = 'photos' | 'mostly-photos' | 'even' | 'mostly-art' | 'art';
/** How much of a kind of piece a fill adds. Never a count: nobody knows how many pieces a fill will have. */
export type FillAmount = 'none' | 'few' | 'some' | 'many';

export const FILL_DENSITIES: readonly FillDensity[] = ['airy', 'balanced', 'packed'];
export const FILL_CONTENTS: readonly FillContents[] = ['photos', 'mostly-photos', 'even', 'mostly-art', 'art'];
export const FILL_AMOUNTS: readonly FillAmount[] = ['none', 'few', 'some', 'many'];

/** The wizard's answers. */
export interface FillAnswers {
  /** Yes: every piece stays where it is and the fill grows around them. */
  readonly keepLayout: boolean;
  readonly sizePreference: SizePreference;
  /** How regular the fill looks: a grid, an organic hang, or between the two. */
  readonly look: FillLook;
  readonly density: FillDensity;
  /** A hard cap on what the additions cost, in whole cents, or null for none. */
  readonly budgetCents: number | null;
  /** Yes: no added frame hangs lower than `FILL_FLOOR_DEFAULT` above the floor. No: the fill runs down to the foot of the layout area, just above the baseboard. */
  readonly aboveFloor: boolean;
  readonly contents: FillContents;
  /** How many of the fill's places take a generic canvas, mirror or object in place of a frame. */
  readonly canvases: FillAmount;
  readonly mirrors: FillAmount;
  readonly objects: FillAmount;
  /**
   * The frame colours, the main one first (about two thirds of the frames) and the accents
   * after it. Empty: Salon chooses one (`chooseFillFamily`).
   */
  readonly families: readonly FinishFamily[];
}

export const DEFAULT_FILL_ANSWERS: FillAnswers = {
  keepLayout: true,
  sizePreference: 'larger',
  look: 'mixed',
  density: 'balanced',
  budgetCents: null,
  aboveFloor: false,
  contents: 'even',
  canvases: 'none',
  mirrors: 'none',
  objects: 'none',
  families: [],
};

/**
 * What each density makes of the wall's gap. The wall's gap is the closest two pieces may hang
 * without a "too close" warning, so Packed hangs at it and the others open it up; a fill is
 * never closer than 1". Airy stops at half as much again: on the example room a wider gap
 * (3 1/2" and up, from 2") leaves the strips above the doors bare, and a fill fills the wall.
 */
export const FILL_DENSITY_GAP: Readonly<Record<FillDensity, number>> = { airy: 1.5, balanced: 1.25, packed: 1 };
const FILL_GAP_LEAST = 16;

/** The gap a fill hangs at for a density, from the wall's gap, on the layout grid. */
export function fillGap(gap: Sx, density: FillDensity): Sx {
  const scaled = Math.round((gap * FILL_DENSITY_GAP[density]) / LAYOUT_QUANTUM) * LAYOUT_QUANTUM;
  return Math.max(scaled, FILL_GAP_LEAST) as Sx;
}

/** What a fill does to the pieces on the wall now, each list back to front (`itemOrder`). */
export interface FillPlan {
  /** Frames the fill takes off the wall: neither locked nor owned, with "Keep layout" off. */
  readonly removals: readonly ItemId[];
  /** Owned frames the fill must use and may move. */
  readonly mustUse: readonly ItemId[];
  /** Everything else: it stays where it is, as an obstacle. */
  readonly staying: readonly ItemId[];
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
  if (keepLayout) return { removals: [], mustUse: [], staying: all };
  const inScope = new Set<ItemId>(scope.kind === 'wall' ? all : itemsInArea(doc, scope.id));
  const removals: ItemId[] = [];
  const mustUse: ItemId[] = [];
  const staying: ItemId[] = [];
  for (const id of all) {
    if (inScope.has(id) && fillMustUse(doc, id)) mustUse.push(id);
    else if (inScope.has(id) && fillRemoves(doc, id)) removals.push(id);
    else staying.push(id);
  }
  return { removals, mustUse, staying };
}

export interface BuiltFillRequest {
  readonly ok: true;
  readonly request: FillRequest;
  readonly scope: FillScope;
  /** The frames to take off the wall when the fill lands (`FillPlan.removals`). */
  readonly removals: readonly ItemId[];
  /** The finish families the additions are matched in, the main one first (`fillFamilies`). */
  readonly families: readonly FinishFamily[];
  /** The entries the additions may be matched to: the filter's, in `families`. */
  readonly entries: readonly CatalogEntry[];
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
function spacesOf(doc: WallDoc, scope: FillScope, gap: Sx): { spaces: { id: string; rect: Rect }[]; gap: Sx } | FillRequestProblem {
  if (scope.kind === 'area') {
    const area = areaOf(doc, scope.id);
    if (area === undefined || area.kind !== 'layout') return { ok: false, reason: 'not-a-layout-area' };
    if (aboveCeilingMargin(doc, area.rect)) return { ok: false, reason: 'area-above-ceiling' };
    const arrange = selectArrangeArea(doc);
    const rect = arrange === null ? null : intersection(area.rect, arrange);
    if (rect === null) return { ok: false, reason: 'no-layout-area' };
    return { spaces: [{ id: area.id, rect }], gap: area.gap ?? gap };
  }
  const whole = selectLayoutArea(doc);
  if (whole === null) return { ok: false, reason: 'no-layout-area' };
  return { spaces: [{ id: 'wall', rect: whole }], gap };
}

/**
 * The fill's request for `scope` under `answers`, drawing on the catalogue entries `filter`
 * leaves, or why no fill can run there. `gap` is the wall's gap between frames (an area fill
 * uses the area's own gap where it has one), which the density opens up (`fillGap`); `seed`
 * picks among equally good fills.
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
  const found = spacesOf(doc, scope, gap);
  if ('ok' in found) return found;
  const where = { spaces: found.spaces, gap: fillGap(found.gap, answers.density) };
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
  const families = fillFamilies(doc, filtered, answers.families, budgetSet);
  const entries = filtered.filter((e) => families.includes(e.family));
  // Priced sizes first, budget or not, so the summary and the shopping list can total the
  // fill; unpriced sizes come in only when the colours have too few priced ones to vary.
  const priced = buildFillMenu(entries, 'mixed', true);
  const all = budgetSet || priced.length >= FILL_FAMILY_MIN_SIZES ? priced : buildFillMenu(entries, 'mixed', false);
  // A wall of photographs is offered only the sizes that suit one, while there are enough of them.
  const menu = answers.contents === 'photos' ? photoMenu(all, entries) : all;
  const count = Object.keys(doc.items).length - plan.removals.length;

  const request: FillRequest = {
    spaces: where.spaces,
    obstacles,
    mustUse,
    menu,
    options: {
      style: 'mosaic',
      look: answers.look,
      sizePreference: answers.sizePreference,
      gap: where.gap,
      anchorY: doc.constraints.centerlineHeight,
      seed,
      budgetCents: answers.budgetCents,
      // No limit from the person: only the pieces the wall has left.
      maxAdditions: Math.max(0, MAX_ITEMS - count),
      quantum: LAYOUT_QUANTUM,
      // Wall coordinates run up from the floor, as `anchorY` does.
      ...(answers.aboveFloor ? { floorY: FILL_FLOOR_DEFAULT } : {}),
    },
  };
  return { ok: true, request, scope, removals: plan.removals, families, entries };
}

