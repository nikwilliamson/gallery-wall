/**
 * Turns the doc into one auto-distribute request (docs/PLAN.md section 2.3, M1.9). Pure.
 *
 * The engine arranges the movable pieces inside the layout area: the wall inset by the edge
 * margin and by keep-out trim. Everything else on the wall is an obstacle: doors, windows
 * and fixtures with the fixture clearance, trim with the edge margin, and every gallery
 * piece that is staying where it is (locked, or outside the selection) with the gap in use
 * and the role 'piece', which lets Salon compose the arrangement with it.
 * Those are the same distances the collision warnings use (`doc/collisions.ts`), so a
 * layout the engine accepts shows no warning as long as the gap is at least the wall's
 * minimum gap.
 *
 * A TV never moves in an automatic arrangement (`staysPut`): a TV at the top level of the
 * wall, locked or not, is an obstacle like a staying piece, held `gapFromTv` away, and is
 * counted in `tvsInScope` when it is not locked. A TV in a group or on a shelf is the
 * exception: it goes with its block, and is held to the TV clearance where it ends up by
 * the collision warnings alone.
 *
 * Groups (A-14, A-15). What the engine moves is a BLOCK: a piece on its own, or a group
 * as one rigid rectangle, its bounding box, whose members are all moved by the amount
 * the box moves.
 *  - A whole-wall or selected-pieces run takes each outermost group in scope as one block.
 *    A group that a lock holds (the group's own lock, or a locked piece in it) stays, and
 *    each of its pieces is an obstacle.
 *  - A group run arranges one group's direct members (a nested group as a block) inside
 *    the group's bounding box as it is now, with everything else on the wall an obstacle.
 *    `recenterOnBox` then puts the result back over the old box's center.
 *
 * Shelves (LAYOUT-12). A shelf and what is on it are ONE block: its rectangle is the
 * bounding box of the shelf and its children, and the children move with it. They are
 * never blocks of their own in a run that also moves their shelf. A locked shelf stays,
 * and so does a shelf with a locked piece on it; it and its children are obstacles like
 * any other piece that is staying put, and all of them are counted in `lockedInScope`. A
 * shelf in a group is part of the group's block, children and all.
 *  - A shelf run (`scope.kind === 'shelf'`) is the other half: Row mode over the shelf's
 *    own children, in their order along it, inside a band that starts exactly on the
 *    shelf's top edge and is exactly as long as the shelf, bottoms aligned, with the
 *    shelf's own gap. The band's bottom is the shelf's top and the row is anchored there,
 *    so the engine puts every bottom edge on the shelf. The shelf itself is not an
 *    obstacle (the pieces touch it); everything else on the wall is.
 *
 * Areas (`doc/areas.ts`). Two kinds, and they work differently.
 *  - A KEEP-CLEAR area is an obstacle in every request, whatever the scope: its rectangle
 *    with no clearance and the role 'void' (an empty stretch to keep empty, not an object
 *    to build an arrangement round). Nothing the engine places lands in it. Pieces that
 *    stay where they are may overlap it; they are not moved, and `doc/collisions.ts` warns.
 *  - A LAYOUT area is a scope of its own (`scope.kind === 'area'`): the movable pieces are
 *    the units whose center is in the area (`itemsInArea`: a shelf's pieces go with the
 *    shelf, a group's with the group), taken as blocks exactly as a whole-wall run takes
 *    them: groups and shelves whole, locks respected, `lockedInScope` counted. The zone is
 *    the area's rectangle cut down to the layout area (nothing is placed in the margins or
 *    trim), the anchor height is the centerline clamped into that zone, and the gap is the
 *    area's own where it has one, else the run's, else the wall's minimum. Everything on
 *    the wall that is not moving, pieces outside the area included, is an obstacle as
 *    always, so an arrangement stops where a neighbouring area's pieces begin.
 *  - A WHOLE-WALL run on a wall with usable layout areas (`doc/toAreasRequest.ts`) moves the
 *    same pieces as ever, wherever they sit, and lets the engine send each to the area it
 *    fits best: the request carries one spec per area (`areas`) instead of one zone. With
 *    none usable it is the single-zone request, unchanged.
 *
 * The arrange zone. Where automatic arranging may put pieces is `selectArrangeArea`: the
 * layout area held `ceilingMargin` below the ceiling. Every zone here (the wall's, a
 * selection's, a group's `within: 'wall'`, an area's, the shelf band's top) is cut from it.
 * The layout area itself (`selectLayoutArea`) is still where a piece may go by hand.
 */

import { sx, union, wallBounds } from '@salon/geometry';
import { validatePlacements, type LayoutItem, type LayoutOptions, type Obstacle, type Placement } from '@salon/layout';
import { groupOf, isGroupLocked, lockingGroup, memberUnits, parentGroupId, selectionUnits, unitOf, wallUnits, type Unit } from './groups';
import { itemList } from './items';
import { areaOf, itemsInArea } from './areas';
import { aboveCeilingMargin, areaRuns, intersection, skippedAboveCeiling, skippedOverlapping, usableAreas, type AreaRun } from './toAreasRequest';
import { selectArrangeArea, selectClearAreas, selectKeepOuts } from './selectors';
import { shelfChildren, shelfOf, withCarried } from './shelves';
import { gapFromTv } from './tv';
import type { AreaId, GalleryItem, GroupId, ItemId, LayoutMode, Rect, Sx, WallDoc } from './types';

export type LayoutScope =
  | { readonly kind: 'wall' }
  /** Items and groups, by id. */
  | { readonly kind: 'selection'; readonly ids: readonly string[] }
  /**
   * One group's members. `within` says where they may go: the group's own bounding box
   * (the default), or the whole layout area, which is what the fit failure offers when the
   * box is too tight.
   */
  | { readonly kind: 'group'; readonly id: GroupId; readonly within?: 'box' | 'wall' }
  /** The pieces on one shelf, along it (LAYOUT-12). Always Row, bottoms on the shelf. */
  | { readonly kind: 'shelf'; readonly id: ItemId }
  /** The pieces whose center is in one layout area, arranged inside it. A keep-clear area has none. */
  | { readonly kind: 'area'; readonly id: AreaId };

export type RowAlign = 'top' | 'center' | 'bottom';

/** Salon: how much rows and columns that line up count when its layouts are ranked ("Straight lines"). */
export type StraightLines = 'fewer' | 'some' | 'more';

/**
 * The engine's `lineWeight` for each "Straight lines" choice. `more` is how Salon ranked before there was a choice;
 * `some`, the default, and `fewer` were measured on the example room so that each changes which layouts lead.
 */
export const LINE_WEIGHTS: Readonly<Record<StraightLines, number>> = { fewer: 0, some: 0.4, more: 1 };

export interface LayoutRequestOptions {
  readonly mode: LayoutMode;
  readonly seed: number;
  /** The gap between pieces. Left out: the wall's minimum gap. */
  readonly gap?: Sx;
  /** Grid only: a different gap across and up. Ignored by the other modes. */
  readonly gapX?: Sx;
  readonly gapY?: Sx;
  /** Row only. */
  readonly rowAlign?: RowAlign;
  /** Salon (and so any Salon area of a run): the engine's `lineWeight`. Left out: the engine's own, 1. */
  readonly lineWeight?: number;
  /**
   * An area run only: the gap to use in place of the area's own (the fit failure's "Use a
   * N gap", which the session then saves as the area's own). Ignored by other runs.
   */
  readonly areaGap?: Sx;
  /**
   * A whole-wall run over layout areas: the seed each area uses, by area id. An area not
   * listed uses `seed`. Ignored when the wall has no usable layout area.
   */
  readonly areaSeeds?: Readonly<Record<string, number>>;
}

/** One thing the engine moves: a piece, or a group as a rigid rectangle. */
export interface LayoutBlock {
  /** The item's or group's id; the engine's item id. */
  readonly id: string;
  /** Where the block is now: the piece's rect, or the group's bounding box. */
  readonly rect: Rect;
  /** The items that move with it, each by as much as the block does. */
  readonly members: readonly ItemId[];
}

export interface BuiltLayoutRequest {
  readonly ok: true;
  readonly scope: LayoutScope;
  /** The movable blocks in reading order: top row first, each row left to right (by id for an areas run with any area in Salon or Symmetric). */
  readonly items: LayoutItem[];
  readonly obstacles: Obstacle[];
  readonly zone: Rect;
  readonly opts: LayoutOptions;
  /** What `items` stand for, in the same order. */
  readonly blocks: LayoutBlock[];
  /** The ids of `blocks`, in the same order: items, and groups that move as one. */
  readonly movable: string[];
  /** The smallest gap the engine was asked to keep between two pieces: what to validate against. */
  readonly minItemGap: Sx;
  /** Pieces in scope that a lock holds, so they stay where they are. */
  readonly lockedInScope: number;
  /** TVs in scope that are not locked but stay where they are all the same: arranging never moves a TV. */
  readonly tvsInScope: number;
  /** A group run: the group's bounding box before the run, which the result is centered on. */
  readonly groupBox: Rect | null;
  /**
   * A whole-wall run over the wall's usable layout areas: one per area, in `areaOrder`. The
   * job then carries their specs instead of `zone` (which is the arrange area, for reference)
   * and the engine says where each block went. Left out when the run is one zone.
   */
  readonly areas?: readonly AreaRun[];
  /** A whole-wall run that left out this many layout areas because they overlap another. Left out when none. */
  readonly skippedAreas?: number;
  /** A whole-wall run that left out these layout areas, by name, because they lie wholly above the ceiling margin. Left out when none. */
  readonly areasAboveCeiling?: readonly string[];
}

export type LayoutRequestProblem =
  /** No piece in scope that can move: all are locked, or TVs. */
  | { readonly ok: false; readonly reason: 'nothing-to-arrange'; readonly lockedInScope: number; readonly tvsInScope: number }
  /** A group run on a group that is locked, or inside a locked group. */
  | { readonly ok: false; readonly reason: 'group-locked' }
  /** The margins and trim leave no layout area. */
  | { readonly ok: false; readonly reason: 'no-layout-area' }
  /** An area run on a layout area that lies wholly above the ceiling margin, where nothing is arranged. */
  | { readonly ok: false; readonly reason: 'area-above-ceiling' }
  /** A shelf run on a shelf that a lock holds. */
  | { readonly ok: false; readonly reason: 'shelf-locked' };

export type LayoutRequestResult = BuiltLayoutRequest | LayoutRequestProblem;

/** Placements land on the 1/8" grid (A-21). */
export const LAYOUT_QUANTUM = sx(2);

/**
 * Reading order: pieces are taken top to bottom by their centers; a piece whose center is
 * within the height of the first piece of a row belongs to that row; each row then reads
 * left to right. Ties fall back to the id, so the order never depends on `itemOrder`.
 */
export function readingOrder<T extends { readonly id: string; readonly rect: Rect }>(pieces: readonly T[]): T[] {
  const byId = (a: T, b: T): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  // Doubled coordinates, so centers stay whole numbers (A-1).
  const cx2 = (p: T): number => 2 * p.rect.x + p.rect.w;
  const cy2 = (p: T): number => 2 * p.rect.y + p.rect.h;
  const left = [...pieces].sort((a, b) => cy2(b) - cy2(a) || cx2(a) - cx2(b) || byId(a, b));
  const out: T[] = [];
  while (left.length > 0) {
    const head = left[0];
    if (head === undefined) break;
    const bottom2 = 2 * head.rect.y;
    const row = left.filter((p) => cy2(p) >= bottom2);
    out.push(...row.sort((a, b) => cx2(a) - cx2(b) || cy2(b) - cy2(a) || byId(a, b)));
    for (const p of row) left.splice(left.indexOf(p), 1);
  }
  return out;
}

/**
 * The units at wall level whose center is in layout area `id`: a group, or a shelf with
 * what is on it, counts by its own box (`areaOfItem`), the others by the piece. Back to front.
 */
export function areaUnits(doc: WallDoc, id: string): Unit[] {
  const held = new Set<string>(itemsInArea(doc, id));
  return wallUnits(doc).filter((unit) => unit.leaves.some((leaf) => held.has(leaf.id)));
}

/**
 * A TV that automatic arranging leaves where it is: one hanging at the top level of the wall,
 * in no group and on no shelf, whether or not it is locked. A TV in a group or on a shelf
 * moves with its block (a group run or a shelf run, too, takes its members as they come).
 */
export function staysPut(doc: WallDoc, unit: Unit): boolean {
  return unit.kind === 'item' && unit.item.type === 'tv' && unit.item.parentId === null && parentGroupId(doc, unit.id) === null;
}

/**
 * The blocks a run over `scope` may move, how many pieces in scope a lock holds, and how many
 * TVs in scope stay put without being locked (`staysPut`). A block is a unit that no lock holds
 * and that is not such a TV; a pinned unit's pieces are counted and left alone.
 */
export function movablePieces(doc: WallDoc, scope: LayoutScope): { movable: Unit[]; lockedInScope: number; tvsInScope: number } {
  if (scope.kind === 'shelf') {
    // The shelf's own pieces, left to right. One that is locked itself stays where it is.
    const children = shelfChildren(doc, scope.id).flatMap((child) => unitOf(doc, child.id) ?? []);
    return { movable: children.filter((unit) => !unit.locked), lockedInScope: children.filter((unit) => unit.locked).length, tvsInScope: 0 };
  }
  const all =
    scope.kind === 'wall'
      ? wallUnits(doc)
      : scope.kind === 'selection'
        ? selectionUnits(doc, scope.ids)
        : scope.kind === 'area'
          ? areaUnits(doc, scope.id)
          : memberUnits(doc, scope.id);
  const inScope = withoutCarried(doc, all);
  // A group run takes the group's members as they are: a TV in it is a block of the run.
  const tvs = scope.kind === 'group' ? [] : inScope.filter((unit) => !unit.pinned && staysPut(doc, unit));
  const movable = inScope.filter((unit) => !unit.pinned && !tvs.includes(unit));
  const lockedInScope = inScope.filter((unit) => unit.pinned).reduce((n, unit) => n + blockOf(doc, unit).members.length, 0);
  return { movable, lockedInScope, tvsInScope: tvs.length };
}

/**
 * The units without the pieces a shelf among them carries: a piece on a shelf is part of
 * its shelf's block, so it is not a block of its own when its shelf is in the same run.
 */
export function withoutCarried(doc: WallDoc, units: readonly Unit[]): Unit[] {
  const leaves = new Set<string>(units.flatMap((unit) => unit.leaves.map((leaf) => leaf.id)));
  return units.filter((unit) => unit.kind !== 'item' || unit.item.parentId === null || !leaves.has(unit.item.parentId));
}

/** A unit as the block the engine moves: its pieces and what their shelves carry, and the box around them all. */
export function blockOf(doc: WallDoc, unit: Unit): LayoutBlock {
  const members = withCarried(doc, unit.leaves);
  return { id: unit.id, rect: union(members.map((member) => member.rect)) ?? unit.rect, members: members.map((member) => member.id) };
}

/**
 * A gallery piece that stays where it is in this run, as the engine sees it: an obstacle at
 * `clearance` with the role 'piece', so Salon composes the arrangement with it (around it, or
 * beside it sharing its lines) instead of only avoiding it. Every staying piece counts, locked
 * or merely outside the run's scope: either way it is on the wall next to what the run places,
 * and the two will be seen as one group.
 */
export function stayingPiece(item: GalleryItem, clearance: Sx): Obstacle {
  return { id: item.id, rect: item.rect, clearance, role: 'piece' };
}

/** The keep-outs (doors, windows, fixtures, trim) and the keep-clear areas: what is on the wall whichever way a run is scoped. */
export function wallObstacles(doc: WallDoc): Obstacle[] {
  const obstacles: Obstacle[] = selectKeepOuts(doc).map((o) => ({ id: o.id, rect: o.rect, clearance: o.clearance }));
  for (const area of selectClearAreas(doc)) obstacles.push({ id: area.id, rect: area.rect, clearance: sx(0), role: 'void' });
  return obstacles;
}

function buildShelfRequest(doc: WallDoc, shelfId: ItemId, options: LayoutRequestOptions): LayoutRequestResult {
  const shelf = shelfOf(doc, shelfId);
  if (shelf === undefined) return { ok: false, reason: 'nothing-to-arrange', lockedInScope: 0, tvsInScope: 0 };
  // The shelf's own lock, or a locked group round it. A locked piece on it holds the shelf
  // in place, but not the other pieces along it: those are still arranged.
  if (shelf.locked || lockingGroup(doc, shelf.id) !== null) return { ok: false, reason: 'shelf-locked' };
  const scope: LayoutScope = { kind: 'shelf', id: shelf.id };
  const { movable, lockedInScope, tvsInScope } = movablePieces(doc, scope);
  if (movable.length === 0) return { ok: false, reason: 'nothing-to-arrange', lockedInScope, tvsInScope };

  // From the shelf's top up to the top of the layout area; of the wall, if the shelf is above that.
  const top = shelf.rect.y + shelf.rect.h;
  const wall = wallBounds(doc.wall);
  const area = selectArrangeArea(doc);
  const areaTop = area === null ? 0 : area.y + area.h;
  const ceiling = areaTop > top ? areaTop : wall.y + wall.h;
  if (ceiling <= top) return { ok: false, reason: 'no-layout-area' };
  const zone: Rect = { x: shelf.rect.x, y: sx(top), w: shelf.rect.w, h: sx(ceiling - top) };

  const gap = options.gap ?? shelf.childGap;
  const moving = new Set<string>(movable.map((unit) => unit.id));
  const obstacles = wallObstacles(doc);
  for (const item of itemList(doc)) {
    if (moving.has(item.id) || item.id === shelf.id) continue;
    // A locked piece on the same shelf keeps the shelf's gap; anything else, the wall's too.
    const base = item.parentId === shelf.id ? gap : sx(Math.max(gap, doc.constraints.minGap));
    obstacles.push(stayingPiece(item, item.type === 'tv' ? gapFromTv(base) : base));
  }
  const opts: LayoutOptions = {
    mode: 'row',
    gap,
    rowAlign: 'bottom',
    // At the band's bottom edge: the row is held there, so every bottom is on the shelf.
    anchorY: sx(top),
    seed: 0,
    // A shelf whose top is off the 1/8" grid (a typed thickness) is met on the 1/16" grid.
    quantum: top % LAYOUT_QUANTUM === 0 ? LAYOUT_QUANTUM : sx(1),
  };
  return {
    ok: true,
    scope,
    items: movable.map((unit) => ({ id: unit.id, w: unit.rect.w, h: unit.rect.h })),
    obstacles,
    zone,
    opts,
    blocks: movable.map((unit) => ({ id: unit.id, rect: unit.rect, members: [unit.id as ItemId] })),
    movable: movable.map((unit) => unit.id),
    minItemGap: gap,
    lockedInScope,
    tvsInScope,
    groupBox: null,
  };
}

export function buildLayoutRequest(doc: WallDoc, scope: LayoutScope, options: LayoutRequestOptions): LayoutRequestResult {
  if (scope.kind === 'shelf') return buildShelfRequest(doc, scope.id, options);
  if (scope.kind === 'group' && (groupOf(doc, scope.id) === undefined || isGroupLocked(doc, scope.id))) {
    return groupOf(doc, scope.id) === undefined ? { ok: false, reason: 'nothing-to-arrange', lockedInScope: 0, tvsInScope: 0 } : { ok: false, reason: 'group-locked' };
  }
  const layoutArea = scope.kind === 'area' ? areaOf(doc, scope.id) : undefined;
  const usable = scope.kind === 'wall' ? usableAreas(doc) : [];
  const skipped = scope.kind === 'wall' ? skippedOverlapping(doc) : 0;
  const aboveCeiling = scope.kind === 'wall' ? skippedAboveCeiling(doc) : [];
  if (scope.kind === 'area' && layoutArea?.kind !== 'layout') return { ok: false, reason: 'nothing-to-arrange', lockedInScope: 0, tvsInScope: 0 };
  // An area in the band under the ceiling that arranging keeps clear has nowhere to put anything: say that, not "no pieces".
  if (layoutArea !== undefined && aboveCeilingMargin(doc, layoutArea.rect)) return { ok: false, reason: 'area-above-ceiling' };
  const { movable: unordered, lockedInScope, tvsInScope } = movablePieces(doc, scope);
  if (unordered.length === 0) return { ok: false, reason: 'nothing-to-arrange', lockedInScope, tvsInScope };
  const area = selectArrangeArea(doc);
  // A group run keeps to the group's own box: the pieces in it now, held or not.
  const groupBox = scope.kind === 'group' ? union(memberUnits(doc, scope.id).map((unit) => blockOf(doc, unit).rect)) : null;
  // An area run keeps to the area, and to the layout area inside it: not into the margins or the trim.
  const zone = scope.kind === 'group' && scope.within !== 'wall' ? groupBox : scope.kind === 'area' ? (area === null || layoutArea === undefined ? null : intersection(layoutArea.rect, area)) : area;
  if (zone === null) return { ok: false, reason: 'no-layout-area' };

  const gap = (layoutArea === undefined ? undefined : options.areaGap) ?? layoutArea?.gap ?? options.gap ?? doc.constraints.minGap;
  const perAxis = options.mode === 'grid' && (options.gapX !== undefined || options.gapY !== undefined);
  const gapX = perAxis ? (options.gapX ?? gap) : gap;
  const gapY = perAxis ? (options.gapY ?? gap) : gap;
  // With layout areas, an area's own gap holds in that area; a staying piece has one clearance, the largest.
  const ownGaps = usable.flatMap(({ area }) => (area.gap === null ? [] : [area.gap]));
  // Between two pieces the engine keeps at least the smaller of the two; from a piece that
  // is staying put, which may be beside or above, the larger.
  const runMinGap = sx(Math.min(gapX, gapY));
  const areas =
    usable.length === 0
      ? undefined
      : areaRuns(usable, { mode: options.mode, seed: options.seed, ...(options.areaSeeds === undefined ? {} : { seeds: options.areaSeeds }), runMinGap, centerline: doc.constraints.centerlineHeight });
  const minItemGap = sx(Math.min(runMinGap, ...ownGaps));
  const stayGap = sx(Math.max(gapX, gapY, ...ownGaps));

  // A shelf is one block with what is on it: the box around them all.
  const blocksNow = unordered.map((unit) => blockOf(doc, unit));
  // Over areas in a size-driven mode, which block goes where is settled by size, with ties (equal frames) by the order they
  // are handed over. In reading order that would follow where the pieces happen to sit, so a re-run of the layout just made
  // would split them differently. Sorted by id instead, the same pieces give the same job whatever they were doing before.
  // An areas run in which every area is Grid or Row keeps reading order, which is how those decide the order of what they lay out.
  // The order is one for the whole job, though: when ANY area is Salon or Symmetric, a Grid or Row area in the same run is handed
  // its blocks by id too, not in reading order.
  const byId = areas?.some((run) => run.spec.mode === 'salon' || run.spec.mode === 'symmetric') === true;
  const movable = byId ? [...blocksNow].sort((p, q) => (p.id < q.id ? -1 : p.id > q.id ? 1 : 0)) : readingOrder(blocksNow);
  const moving = new Set<string>(movable.flatMap((block) => block.members));
  const obstacles = wallObstacles(doc);
  for (const item of itemList(doc)) {
    if (!moving.has(item.id)) obstacles.push(stayingPiece(item, item.type === 'tv' ? gapFromTv(stayGap) : stayGap));
  }

  const opts: LayoutOptions = {
    mode: options.mode,
    // With per-axis gaps the engine's own check uses `gap`, so it is the smaller of the two.
    gap: perAxis ? runMinGap : gap,
    ...(perAxis ? { gapX, gapY } : {}),
    ...(options.mode === 'row' && options.rowAlign !== undefined ? { rowAlign: options.rowAlign } : {}),
    // Every mode: a whole-wall run hands an area its own mode, which may be Salon, and Symmetric can fall back to Salon.
    ...(options.lineWeight === undefined ? {} : { lineWeight: options.lineWeight }),
    // The wall's pieces gather round the centerline, held inside the area for an area run; a group's members stay at the group's own height.
    anchorY: groupBox !== null ? sx(groupBox.y + Math.floor(groupBox.h / 2)) : scope.kind === 'area' ? sx(Math.min(Math.max(doc.constraints.centerlineHeight, zone.y), zone.y + zone.h)) : doc.constraints.centerlineHeight,
    seed: options.seed,
    quantum: LAYOUT_QUANTUM,
  };

  return {
    ok: true,
    scope,
    items: movable.map((block) => ({ id: block.id, w: block.rect.w, h: block.rect.h })),
    obstacles,
    zone,
    opts,
    blocks: movable,
    movable: movable.map((block) => block.id),
    minItemGap,
    lockedInScope,
    tvsInScope,
    groupBox,
    ...(areas === undefined ? {} : { areas }),
    ...(skipped === 0 ? {} : { skippedAreas: skipped }),
    ...(aboveCeiling.length === 0 ? {} : { areasAboveCeiling: aboveCeiling }),
  };
}

/**
 * Where each item ends up when every block goes to its placement: the block's move,
 * applied to each of its members, so a group's pieces keep their places relative to each
 * other (A-14). Members of a block the placements leave out are not listed.
 */
export function memberPlacements(request: Pick<BuiltLayoutRequest, 'blocks'>, placements: readonly Placement[]): Array<{ id: ItemId; dx: number; dy: number }> {
  const at = new Map(placements.map((p) => [p.id, p]));
  return request.blocks.flatMap((block) => {
    const p = at.get(block.id);
    if (p === undefined) return [];
    const dx = p.x - block.rect.x;
    const dy = p.y - block.rect.y;
    return block.members.map((id) => ({ id, dx, dy }));
  });
}

/**
 * A group run's result, put back where the group was (A-15). The engine arranges the
 * members inside the group's old bounding box, or the whole layout area, and the
 * arrangement is rarely the size the box was. The whole result is slid, as one, so that
 * its bounding box is centered on the old box's center: to the 1/8" grid, and where the
 * center cannot be matched exactly, to the grid position to the left or below.
 *
 * The slid result is checked again with `validatePlacements`, against the same obstacles
 * and gap, inside the layout area. If it would come too close to anything, or leave the
 * layout area, the slide is dropped and the engine's own result is returned as it is:
 * that one is valid by the engine's contract. So are a result that is already centered,
 * and a request that is not a group run.
 */
export function recenterOnBox(request: BuiltLayoutRequest, placements: readonly Placement[], layoutArea: Rect | null): Placement[] {
  const kept = [...placements];
  const { groupBox, items } = request;
  if (groupBox === null) return kept;
  const size = new Map(items.map((item) => [item.id, item]));
  const result = union(
    placements.flatMap((p) => {
      const item = size.get(p.id);
      return item === undefined ? [] : [{ x: sx(p.x), y: sx(p.y), w: item.w, h: item.h }];
    }),
  );
  if (result === null) return kept;
  const q = request.opts.quantum ?? LAYOUT_QUANTUM;
  // Twice the centers, so half-units stay whole; then down to the grid.
  const slide = (old: number, oldSize: number, now: number, nowSize: number): number => Math.floor((2 * old + oldSize - (2 * now + nowSize)) / (2 * q)) * q + 0;
  const dx = slide(groupBox.x, groupBox.w, result.x, result.w);
  const dy = slide(groupBox.y, groupBox.h, result.y, result.h);
  if (dx === 0 && dy === 0) return kept;
  const slid = placements.map((p) => ({ id: p.id, x: sx(p.x + dx), y: sx(p.y + dy) }));
  const bounds = layoutArea ?? request.zone;
  return validatePlacements(items, slid, request.obstacles, bounds, request.minItemGap).length === 0 ? slid : kept;
}
