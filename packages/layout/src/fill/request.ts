/**
 * The checks a fill request passes before any generator runs, and which space each must-use frame goes to.
 */
import { keepOuts, holds, roomOf, type Room } from '../areas/room';
import { right, top } from '../salon/box';
import type { FillFailure, FillFrame, FillRequest } from './types';

function positive(what: string, w: number, h: number): void {
  if (!(w > 0 && h > 0)) throw new RangeError(`${what}: size must be positive, got ${w}x${h}`);
}

function unique(what: string, ids: readonly string[]): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) throw new RangeError(`duplicate ${what} id ${id}`);
    seen.add(id);
  }
}

/** Throws on a request no caller should build: a bug in the app, not something to tell the person. */
function assertWellFormed(req: FillRequest): void {
  const budgeted = req.options.budgetCents !== null;
  for (const s of req.menu) {
    positive(`menu size ${s.id}`, s.w, s.h);
    if (s.w > s.h) throw new RangeError(`menu size ${s.id}: w must not exceed h`);
    if (budgeted && s.priceCents === null) throw new RangeError(`menu size ${s.id} has no price while a budget is set`);
  }
  for (const f of req.mustUse) positive(`frame ${f.id}`, f.w, f.h);
  for (const s of req.spaces) positive(`space ${s.id}`, s.rect.w, s.rect.h);
  unique('menu', req.menu.map((s) => s.id));
  unique('space', req.spaces.map((s) => s.id));
  const { maxRows, rowSpan } = req.options;
  if (maxRows !== undefined && !(Number.isInteger(maxRows) && maxRows >= 1)) throw new RangeError(`maxRows must be a whole number of at least 1, got ${maxRows}`);
  if (rowSpan !== undefined && !(rowSpan > 0 && rowSpan <= 1)) throw new RangeError(`rowSpan must be over 0 and at most 1, got ${rowSpan}`);
}

/**
 * Null when a fill may run; else the first reason it cannot, in this order: no spaces, an empty menu, no
 * additions allowed, every size over the budget. Throws on a malformed request (see `assertWellFormed`).
 */
export function checkFillRequest(req: FillRequest): FillFailure | null {
  assertWellFormed(req);
  if (req.spaces.length === 0) return { ok: false, reason: 'no-space' };
  if (req.menu.length === 0) return { ok: false, reason: 'no-menu' };
  if (req.options.maxAdditions <= 0) return { ok: false, reason: 'no-items-left' };
  const budget = req.options.budgetCents;
  if (budget !== null) {
    // Every price is set here: assertWellFormed refuses a null price under a budget.
    const cheapestCents = Math.min(...req.menu.map((s) => s.priceCents!));
    if (cheapestCents > budget) return { ok: false, reason: 'over-budget', cheapestCents };
  }
  return null;
}

/** Squared distance from (px, py) to the rectangle; 0 inside or on its edge. */
function distance2(px: number, py: number, r: { x: number; y: number; w: number; h: number }): number {
  const dx = Math.max(r.x - px, 0, px - right(r));
  const dy = Math.max(r.y - py, 0, py - top(r));
  return dx * dx + dy * dy;
}

/**
 * Which space each must-use frame goes to. A frame goes to the space holding its home centre when that space's
 * room holds it, else to the nearest space (centre-to-rect distance, ties by space order) whose room holds it.
 * No space can take it: 'no-room-for-frame'. Frames keep their request order within a space.
 */
export function assignSpaces(req: FillRequest): { readonly bySpace: Readonly<Record<string, readonly FillFrame[]>> } | FillFailure {
  const blocks = keepOuts(req.obstacles);
  const rooms: Room[] = req.spaces.map((s) => roomOf(s.rect, blocks));
  const bySpace: Record<string, FillFrame[]> = {};
  for (const s of req.spaces) bySpace[s.id] = [];
  for (const f of req.mustUse) {
    // Twice the centre, so odd sizes stay whole.
    const cx2 = 2 * f.home.x + f.home.w;
    const cy2 = 2 * f.home.y + f.home.h;
    let best = -1;
    let bestD = Infinity;
    req.spaces.forEach((s, i) => {
      if (!holds(rooms[i]!, f)) return;
      const r = s.rect;
      const d = distance2(cx2, cy2, { x: 2 * r.x, y: 2 * r.y, w: 2 * r.w, h: 2 * r.h });
      if (d < bestD) {
        best = i;
        bestD = d;
      }
    });
    if (best < 0) return { ok: false, reason: 'no-room-for-frame', frameId: f.id };
    bySpace[req.spaces[best]!.id]!.push(f);
  }
  return { bySpace };
}
