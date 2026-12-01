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
 */
import { sx } from '@salon/geometry';
import type { LayoutItem, LayoutOptions, Obstacle } from '@salon/layout';
import { itemList } from './items';
import { selectKeepOuts, selectLayoutArea } from './selectors';
import type { GalleryItem, ItemId, LayoutMode, Rect, Sx, WallDoc } from './types';

export type LayoutScope = { readonly kind: 'wall' } | { readonly kind: 'selection'; readonly ids: readonly ItemId[] };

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

export interface BuiltLayoutRequest {
  readonly ok: true;
  /** The movable pieces in reading order: top row first, each row left to right. */
  readonly items: LayoutItem[];
  readonly obstacles: Obstacle[];
  readonly zone: Rect;
  readonly opts: LayoutOptions;
  /** The ids of `items`, in the same order. */
  readonly movable: ItemId[];
  /** The smallest gap the engine was asked to keep between two pieces: what to validate against. */
  readonly minItemGap: Sx;
  /** Pieces in scope that are locked, so they stay where they are. */
  readonly lockedInScope: number;
}

export type LayoutRequestProblem =
  /** No unlocked piece in scope. */
  | { readonly ok: false; readonly reason: 'nothing-to-arrange'; readonly lockedInScope: number }
  /** The margins and trim leave no layout area. */
  | { readonly ok: false; readonly reason: 'no-layout-area' };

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

/** The pieces a run over `scope` may move, and how many in scope are locked. */
export function movablePieces(doc: WallDoc, scope: LayoutScope): { movable: GalleryItem[]; lockedInScope: number } {
  const all = itemList(doc);
  const wanted = scope.kind === 'wall' ? null : new Set<string>(scope.ids);
  const inScope = wanted === null ? all : all.filter((item) => wanted.has(item.id));
  const movable = inScope.filter((item) => !item.locked);
  return { movable, lockedInScope: inScope.length - movable.length };
}

export function buildLayoutRequest(doc: WallDoc, scope: LayoutScope, options: LayoutRequestOptions): LayoutRequestResult {
  const { movable: unordered, lockedInScope } = movablePieces(doc, scope);
  if (unordered.length === 0) return { ok: false, reason: 'nothing-to-arrange', lockedInScope };
  const zone = selectLayoutArea(doc);
  if (zone === null) return { ok: false, reason: 'no-layout-area' };

  const gap = options.gap ?? doc.constraints.minGap;
  const perAxis = options.mode === 'grid' && (options.gapX !== undefined || options.gapY !== undefined);
  const gapX = perAxis ? (options.gapX ?? gap) : gap;
  const gapY = perAxis ? (options.gapY ?? gap) : gap;
  // Between two pieces the engine keeps at least the smaller of the two; from a piece that
  // is staying put, which may be beside or above, the larger.
  const minItemGap = sx(Math.min(gapX, gapY));
  const stayGap = sx(Math.max(gapX, gapY));

  const movable = readingOrder(unordered);
  const moving = new Set<string>(movable.map((item) => item.id));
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
    anchorY: doc.constraints.centerlineHeight,
    seed: options.seed,
    quantum: LAYOUT_QUANTUM,
  };

  return {
    ok: true,
    items: movable.map((item) => ({ id: item.id, w: item.rect.w, h: item.rect.h })),
    obstacles,
    zone,
    opts,
    movable: movable.map((item) => item.id),
    minItemGap,
    lockedInScope,
  };
}
