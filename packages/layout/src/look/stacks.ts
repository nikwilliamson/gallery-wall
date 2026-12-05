/**
 * Stacks: two or three pieces one above the other at the gap, each centred in the stack's width, that a row takes as one
 * unit. Mixed (look/mixed.ts) builds rows of units and turns a layout of units back into pieces with `expand`.
 */
import { sx } from '@salon/geometry';
import { LOOSE_RAGGED } from '../fill/tuning';
import type { PlacedItem } from '../salon/blocks';
import { ceilQ, floorQ, type Box } from '../salon/box';
import { canonicalOrder } from '../salon/layout';
import type { LayoutItem } from '../types';

/** A placed piece; `stacked` when it hangs in a stack. */
export type Spot = PlacedItem & { readonly stacked?: boolean };
export type Layout = readonly Spot[];

/** The members of each stack unit, bottom first. */
const STACKED = new WeakMap<LayoutItem, readonly LayoutItem[]>();

/** Where each member of a stack sits above its foot: one above the other at the gap, on the quantum. */
function stackOffsets(members: readonly LayoutItem[], gap: number, q: number): number[] {
  const offs = [0];
  for (let i = 1; i < members.length; i++) offs.push(ceilQ(offs[i - 1]! + members[i - 1]!.h + gap, q));
  return offs;
}

/** A stack of `members` (bottom first) as one unit: as wide as the widest, as tall as the column. */
function stackOf(members: readonly LayoutItem[], gap: number, q: number): LayoutItem {
  const offs = stackOffsets(members, gap, q);
  const unit: LayoutItem = {
    id: `stack:${members.map((m) => m.id).join('+')}`,
    w: sx(Math.max(...members.map((m) => m.w))),
    h: sx(offs[offs.length - 1]! + members[members.length - 1]!.h),
  };
  STACKED.set(unit, members);
  return unit;
}

/** A layout of units turned back into pieces: each stack's members one above the other, each centred in its width. */
export function expand(lay: Layout, gap: number, q: number): Layout {
  const out: Spot[] = [];
  for (const f of lay) {
    const members = STACKED.get(f.item);
    if (members === undefined) {
      out.push(f);
      continue;
    }
    const offs = stackOffsets(members, gap, q);
    members.forEach((m, i) => out.push({ item: m, x: f.x + floorQ((f.w - m.w) / 2, q), y: f.y + offs[i]!, w: m.w, h: m.h, stacked: true }));
  }
  return out;
}

const memberCount = (u: LayoutItem): number => STACKED.get(u)?.length ?? 1;

/** Lexicographic order of merge keys: within LOOSE_RAGGED first, then nearer widths, then shorter, then by id. */
const keyLess = (a: readonly [number, number, number, string], b: readonly [number, number, number, string]): boolean =>
  a[0] !== b[0] ? a[0] < b[0] : a[1] !== b[1] ? a[1] < b[1] : a[2] !== b[2] ? a[2] < b[2] : a[3] < b[3];

/**
 * The unit sets with 1, 2, ... stacks, each one more merge than the last. A merge joins a single piece to a unit of at
 * most two (stacks are two or three high) and must fit the region. Preferred: widths within LOOSE_RAGGED, then the
 * nearer widths, then the shorter result, ties by id. Widest member at the bottom.
 */
export function stackSets(pieces: readonly LayoutItem[], region: Box, gap: number, q: number): LayoutItem[][] {
  let units = canonicalOrder(pieces);
  const sets: LayoutItem[][] = [];
  for (;;) {
    let best: { a: number; b: number; key: [number, number, number, string] } | null = null;
    for (let a = 0; a < units.length; a++) {
      const ua = units[a]!;
      if (memberCount(ua) >= 3) continue;
      for (let b = 0; b < units.length; b++) {
        const ub = units[b]!;
        if (a === b || memberCount(ub) !== 1 || (memberCount(ua) === 1 && b < a)) continue;
        const h = ua.h + gap + ub.h + q;
        if (h > region.h || Math.max(ua.w, ub.w) > region.w) continue;
        const dw = Math.abs(ua.w - ub.w);
        const key: [number, number, number, string] = [dw <= LOOSE_RAGGED ? 0 : 1, dw, h, `${ua.id}|${ub.id}`];
        if (best === null || keyLess(key, best.key)) best = { a, b, key };
      }
    }
    if (best === null) break;
    const { a, b } = best;
    const members = [...(STACKED.get(units[a]!) ?? [units[a]!]), units[b]!].sort((m, n) => n.w - m.w || n.h - m.h || (m.id < n.id ? -1 : 1));
    const merged = stackOf(members, gap, q);
    units = canonicalOrder([...units.filter((_, i) => i !== a && i !== b), merged]);
    sets.push(units);
  }
  return sets;
}
