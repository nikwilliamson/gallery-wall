/**
 * Turns the doc into one auto-distribute request (docs/PLAN.md section 2.3, M1.9). Pure.
 *
 * The engine arranges the movable pieces inside the layout area: the wall inset by the edge
 * margin and by keep-out trim. Everything else on the wall is an obstacle: doors, windows
 * and fixtures with the fixture clearance, trim with the edge margin, and every gallery
 * piece that is staying where it is (locked, or outside the selection) with the gap in use.
 * Those are the same distances the collision warnings use (`doc/collisions.ts`), so a
 * layout the engine accepts shows no warning as long as the gap is at least the wall's
 * minimum gap.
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
 */

import { sx, union, wallBounds } from '@salon/geometry';
import { validatePlacements, type LayoutItem, type LayoutOptions, type Obstacle, type Placement } from '@salon/layout';
import { groupOf, isGroupLocked, lockingGroup, memberUnits, selectionUnits, unitOf, wallUnits, type Unit } from './groups';
import { itemList } from './items';
import { selectKeepOuts, selectLayoutArea } from './selectors';
import { shelfChildren, shelfOf, withCarried } from './shelves';
import type { GroupId, ItemId, LayoutMode, Rect, Sx, WallDoc } from './types';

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
  | { readonly kind: 'shelf'; readonly id: ItemId };

export type RowAlign = 'top' | 'center' | 'bottom';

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
  /** The movable blocks in reading order: top row first, each row left to right. */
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
  /** A group run: the group's bounding box before the run, which the result is centered on. */
  readonly groupBox: Rect | null;
}

export type LayoutRequestProblem =
  /** No unlocked piece in scope. */
  | { readonly ok: false; readonly reason: 'nothing-to-arrange'; readonly lockedInScope: number }
  /** A group run on a group that is locked, or inside a locked group. */
  | { readonly ok: false; readonly reason: 'group-locked' }
  /** The margins and trim leave no layout area. */
  | { readonly ok: false; readonly reason: 'no-layout-area' }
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
 * The blocks a run over `scope` may move, and how many pieces in scope a lock holds. A
 * block is a unit that no lock holds; a pinned unit's pieces are counted and left alone.
 */
export function movablePieces(doc: WallDoc, scope: LayoutScope): { movable: Unit[]; lockedInScope: number } {
  if (scope.kind === 'shelf') {
    // The shelf's own pieces, left to right. One that is locked itself stays where it is.
    const children = shelfChildren(doc, scope.id).flatMap((child) => unitOf(doc, child.id) ?? []);
    return { movable: children.filter((unit) => !unit.locked), lockedInScope: children.filter((unit) => unit.locked).length };
  }
  const all = scope.kind === 'wall' ? wallUnits(doc) : scope.kind === 'selection' ? selectionUnits(doc, scope.ids) : memberUnits(doc, scope.id);
  const inScope = withoutCarried(doc, all);
  const movable = inScope.filter((unit) => !unit.pinned);
  const lockedInScope = inScope.filter((unit) => unit.pinned).reduce((n, unit) => n + blockOf(doc, unit).members.length, 0);
  return { movable, lockedInScope };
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

function buildShelfRequest(doc: WallDoc, shelfId: ItemId, options: LayoutRequestOptions): LayoutRequestResult {
  const shelf = shelfOf(doc, shelfId);
  if (shelf === undefined) return { ok: false, reason: 'nothing-to-arrange', lockedInScope: 0 };
  // The shelf's own lock, or a locked group round it. A locked piece on it holds the shelf
  // in place, but not the other pieces along it: those are still arranged.
  if (shelf.locked || lockingGroup(doc, shelf.id) !== null) return { ok: false, reason: 'shelf-locked' };
  const scope: LayoutScope = { kind: 'shelf', id: shelf.id };
  const { movable, lockedInScope } = movablePieces(doc, scope);
  if (movable.length === 0) return { ok: false, reason: 'nothing-to-arrange', lockedInScope };

  // From the shelf's top up to the top of the layout area; of the wall, if the shelf is above that.
  const top = shelf.rect.y + shelf.rect.h;
  const wall = wallBounds(doc.wall);
  const area = selectLayoutArea(doc);
  const areaTop = area === null ? 0 : area.y + area.h;
  const ceiling = areaTop > top ? areaTop : wall.y + wall.h;
  if (ceiling <= top) return { ok: false, reason: 'no-layout-area' };
  const zone: Rect = { x: shelf.rect.x, y: sx(top), w: shelf.rect.w, h: sx(ceiling - top) };

  const gap = options.gap ?? shelf.childGap;
  const moving = new Set<string>(movable.map((unit) => unit.id));
  const obstacles: Obstacle[] = selectKeepOuts(doc).map((o) => ({ id: o.id, rect: o.rect, clearance: o.clearance }));
  for (const item of itemList(doc)) {
    if (moving.has(item.id) || item.id === shelf.id) continue;
    // A locked piece on the same shelf keeps the shelf's gap; anything else, the wall's too.
    const clearance = item.parentId === shelf.id ? gap : sx(Math.max(gap, doc.constraints.minGap));
    obstacles.push({ id: item.id, rect: item.rect, clearance });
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
    groupBox: null,
  };
}

export function buildLayoutRequest(doc: WallDoc, scope: LayoutScope, options: LayoutRequestOptions): LayoutRequestResult {
  if (scope.kind === 'shelf') return buildShelfRequest(doc, scope.id, options);
  if (scope.kind === 'group' && (groupOf(doc, scope.id) === undefined || isGroupLocked(doc, scope.id))) {
    return groupOf(doc, scope.id) === undefined ? { ok: false, reason: 'nothing-to-arrange', lockedInScope: 0 } : { ok: false, reason: 'group-locked' };
  }
  const { movable: unordered, lockedInScope } = movablePieces(doc, scope);
  if (unordered.length === 0) return { ok: false, reason: 'nothing-to-arrange', lockedInScope };
  const area = selectLayoutArea(doc);
  // A group run keeps to the group's own box: the pieces in it now, held or not.
  const groupBox = scope.kind === 'group' ? union(memberUnits(doc, scope.id).map((unit) => blockOf(doc, unit).rect)) : null;
  const zone = scope.kind === 'group' && scope.within !== 'wall' ? groupBox : area;
  if (zone === null) return { ok: false, reason: 'no-layout-area' };

  const gap = options.gap ?? doc.constraints.minGap;
  const perAxis = options.mode === 'grid' && (options.gapX !== undefined || options.gapY !== undefined);
  const gapX = perAxis ? (options.gapX ?? gap) : gap;
  const gapY = perAxis ? (options.gapY ?? gap) : gap;
  // Between two pieces the engine keeps at least the smaller of the two; from a piece that
  // is staying put, which may be beside or above, the larger.
  const minItemGap = sx(Math.min(gapX, gapY));
  const stayGap = sx(Math.max(gapX, gapY));

  // A shelf is one block with what is on it: the box around them all.
  const movable = readingOrder(unordered.map((unit) => blockOf(doc, unit)));
  const moving = new Set<string>(movable.flatMap((block) => block.members));
  const obstacles: Obstacle[] = selectKeepOuts(doc).map((o) => ({ id: o.id, rect: o.rect, clearance: o.clearance }));
  for (const item of itemList(doc)) {
    if (!moving.has(item.id)) obstacles.push({ id: item.id, rect: item.rect, clearance: stayGap });
  }

  const opts: LayoutOptions = {
    mode: options.mode,
    // With per-axis gaps the engine's own check uses `gap`, so it is the smaller of the two.
    gap: perAxis ? minItemGap : gap,
    ...(perAxis ? { gapX, gapY } : {}),
    ...(options.mode === 'row' && options.rowAlign !== undefined ? { rowAlign: options.rowAlign } : {}),
    // The wall's pieces gather round the centerline; a group's members stay at the group's own height.
    anchorY: groupBox === null ? doc.constraints.centerlineHeight : sx(groupBox.y + Math.floor(groupBox.h / 2)),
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
    groupBox,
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
