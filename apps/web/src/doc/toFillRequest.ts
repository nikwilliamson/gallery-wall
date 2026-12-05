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
 *  - Either way, every owned frame in My frames (`unplacedFrames`, not on the wall) must be used:
 *    the fill hangs it somewhere in its scope, its home the centre of the space. One that is
 *    bigger than the space in either direction, or one the caller says to leave out (the engine
 *    found no room for it), is left out of the request and stays in My frames (`leftOut`).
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
 * own piece limit), and "Density" sets the least they hang apart (`fillGap`).
 *
 * Style, Layout, Size and Density are the wall's look (`doc.look`), not answers: the fill reads
 * them from the doc. Fill hangs only Grid, Mixed and Organic, so a Row look fills one Mixed row
 * and a Symmetric look fills as Grid. An area fill whose area has its own layout fills in that.
 */
import { inches, sx } from '@salon/geometry';
import { FILL_FLOOR_DEFAULT, type FillFrame, type FillLook, type FillRequest, type Obstacle } from '@salon/layout';
import { areaOf, itemsInArea } from './areas';
import { applyFilter, type Catalog, type CatalogEntry, type CatalogFilter } from './catalog';
import type { ColorFamily } from './colorFamilies';
import { buildFillMenu, fillFamilies, FILL_FAMILY_MIN_SIZES, hangsOnWall, photoMenu } from './fillMenu';
import { isEffectivelyLocked, parentGroupId } from './groups';
import { itemList } from './items';
import { MAX_ITEMS } from './limits';
import { unplacedFrames } from './myFrames';
import { selectArrangeArea, selectLayoutArea } from './selectors';
import { aboveCeilingMargin, intersection } from './toAreasRequest';
import { LAYOUT_QUANTUM, stayingPiece, wallObstacles } from './toLayoutRequest';
import { lookGap, runMode } from './look';
import { engineExtras } from './lookPresets';
import { gapFromTv } from './tv';
import type { AreaId, ItemId, LayoutMode, Rect, Sx, WallDoc, WallLayout } from './types';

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

/** The wizard's answers, besides the wall's look (Style, Layout, Size, Density), which the doc keeps. */
export interface FillAnswers {
  /** Yes: every piece stays where it is and the fill grows around them. */
  readonly keepLayout: boolean;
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
  readonly families: readonly ColorFamily[];
}

export const DEFAULT_FILL_ANSWERS: FillAnswers = {
  keepLayout: true,
  budgetCents: null,
  aboveFloor: false,
  contents: 'even',
  canvases: 'none',
  mirrors: 'none',
  objects: 'none',
  families: [],
};

/**
 * The least each density hangs frames apart: Airy 6", Balanced 4", Packed 2". These are floors of their own, not
 * shares of the wall's gap; a wall (or area) whose own gap is wider than the floor hangs at its own.
 */
export const FILL_DENSITY_GAP: Readonly<Record<FillDensity, Sx>> = { airy: inches(6), balanced: inches(4), packed: inches(2) };

/** The gap a fill hangs at for a density: the density's floor, or the wall's own gap when that is wider (up to the layout grid). */
export function fillGap(gap: Sx, density: FillDensity): Sx {
  return sx(Math.max(FILL_DENSITY_GAP[density], Math.ceil(gap / LAYOUT_QUANTUM) * LAYOUT_QUANTUM));
}

/** The density whose floor a fill keeps to for the wall's look: its own, else (a custom gap) Packed, so the gap itself is kept down to 2". */
export function fillDensity(doc: WallDoc): FillDensity {
  return doc.look.density ?? 'packed';
}

/** How Fill hangs a layout: its own three as they are, Row as one Mixed row, Symmetric as Grid. */
export function fillLayout(layout: WallLayout): { readonly look: FillLook; readonly maxRows?: number } {
  if (layout === 'row') return { look: 'mixed', maxRows: 1 };
  if (layout === 'symmetric') return { look: 'grid' };
  return { look: layout };
}

/** The layout a fill of `scope` hangs in: the area's own when it has one, else the wall's look. */
export function fillScopeLayout(doc: WallDoc, scope: FillScope): WallLayout {
  const own: LayoutMode | null = scope.kind === 'area' ? (areaOf(doc, scope.id)?.layoutMode ?? null) : null;
  const mode = runMode(own);
  return mode === null || mode === 'salon' ? doc.look.layout : mode;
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
 * shelf), not locked (`isEffectivelyLocked`) and not marked "already hung" (`mountFixed`).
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
  /** The frames from My frames the request must use: each goes onto the wall where the fill hangs it. */
  readonly fromMyFrames: readonly ItemId[];
  /** The frames in My frames the request leaves out (too big for the space, or left out by the caller): they stay there. */
  readonly leftOut: readonly ItemId[];
  /** The colour families the additions are matched in, the main one first (`fillFamilies`). */
  readonly families: readonly ColorFamily[];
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
 * The fill's request for `scope` under `answers` and the wall's look, drawing on the catalogue
 * entries `filter` leaves, or why no fill can run there. The gap is the look's (never under the
 * wall's minimum; an area fill uses the area's own gap where it has one), which the density's own
 * least gap replaces unless it is narrower (`fillGap`); `seed` picks among equally good fills.
 * `leaveOut`: frames in My frames to keep out of the request (the engine found no room for them).
 */
export function buildFillRequest(
  doc: WallDoc,
  scope: FillScope,
  answers: FillAnswers,
  catalog: Catalog,
  filter: CatalogFilter,
  seed: number,
  leaveOut: ReadonlySet<ItemId> = new Set(),
): BuiltFillRequest | FillRequestProblem {
  const found = spacesOf(doc, scope, lookGap(doc.look, doc.constraints.minGap));
  if ('ok' in found) return found;
  const where = { spaces: found.spaces, gap: fillGap(found.gap, fillDensity(doc)) };
  const layout = fillScopeLayout(doc, scope);
  const hang = fillLayout(layout);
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
  // The frames in My frames, after those on the wall, each at home in the middle of the space (on the layout grid).
  // The engine puts a frame only inside a space, so one bigger than the space can never hang: it is left out here.
  const space = where.spaces[0]!.rect;
  const centred = (from: Sx, room: Sx, size: Sx): Sx => sx(Math.max(from, Math.min(from + room - size, Math.round((from + (room - size) / 2) / LAYOUT_QUANTUM) * LAYOUT_QUANTUM)));
  const fromMyFrames: ItemId[] = [];
  const leftOut: ItemId[] = [];
  for (const frame of unplacedFrames(doc)) {
    const { w, h } = frame.rect;
    if (leaveOut.has(frame.id) || w > space.w || h > space.h) {
      leftOut.push(frame.id);
      continue;
    }
    fromMyFrames.push(frame.id);
    mustUse.push({ id: frame.id, w, h, home: { x: centred(space.x, space.w, w), y: centred(space.y, space.h, h), w, h } });
  }

  const budgetSet = answers.budgetCents !== null;
  const filtered = applyFilter(catalog, filter).filter(hangsOnWall);
  const families = fillFamilies(doc, filtered, answers.families, budgetSet, catalog);
  const entries = filtered.filter((e) => e.families.some((f) => families.includes(f)));
  // Priced sizes first, budget or not, so the summary and the shopping list can total the
  // fill; unpriced sizes come in only when the colours have too few priced ones to vary.
  const priced = buildFillMenu(entries, 'mixed', true);
  const all = budgetSet || priced.length >= FILL_FAMILY_MIN_SIZES ? priced : buildFillMenu(entries, 'mixed', false);
  // A wall of photographs is offered only the sizes that suit one, while there are enough of them.
  const menu = answers.contents === 'photos' ? photoMenu(all, entries) : all;
  // Pieces in My frames count towards the wall's limit already, whether the fill hangs them or not.
  const count = Object.keys(doc.items).length + Object.keys(doc.unplaced).length - plan.removals.length;

  const request: FillRequest = {
    spaces: where.spaces,
    obstacles,
    mustUse,
    menu,
    options: {
      style: 'mosaic',
      look: hang.look,
      sizePreference: doc.look.size,
      gap: where.gap,
      anchorY: doc.constraints.centerlineHeight,
      seed,
      budgetCents: answers.budgetCents,
      // No limit from the person: only the pieces the wall has left.
      maxAdditions: Math.max(0, MAX_ITEMS - count),
      quantum: LAYOUT_QUANTUM,
      // Wall coordinates run up from the floor, as `anchorY` does.
      ...(answers.aboveFloor ? { floorY: FILL_FLOOR_DEFAULT } : {}),
      // The style's row cap or focal frame, only while the layout is still the style's.
      ...engineExtras({ styleId: doc.look.styleId, layout }),
      // Row: one row.
      ...(hang.maxRows === undefined ? {} : { maxRows: hang.maxRows }),
    },
  };
  return { ok: true, request, scope, removals: plan.removals, fromMyFrames, leftOut, families, entries };
}

