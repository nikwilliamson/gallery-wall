/**
 * The split: which area each piece goes to, before anything is arranged.
 *
 * Pieces are handled as units. A unit is one piece, or in Symmetric mode a mirror pair (the
 * pairing Symmetric itself uses, `pairUp`), so a pair is never split across areas. Units of the
 * same size and pair key form a set: matching frames.
 *
 *  1. Each area's fair share is the frames' total area (each with half a gap around it,
 *     `haloArea`) times the area's capacity over the total capacity. Its remaining share is the
 *     fair share less what it has been given.
 *  2. Units go largest first (ties: the set that comes first in the input, then input order), so
 *     a set's members are taken together. A set goes whole to the area with the largest remaining
 *     share among those that could take all of it within that share plus `SET_SHARE_SLACK` of
 *     its fair share. Only when no area can is it split: as many as fit go to the area with the
 *     largest remaining share, then the rest by the same rule. Only areas that can hold the frame
 *     at all (it fits one of their clear rectangles) are considered.
 *
 *     Largest first with the largest remaining share is what gives every area its own anchor: the
 *     largest frame goes to the area with the most room, which then has less left than the next
 *     area, so the next-largest frame goes there.
 *  3. Stragglers: an area left with fewer than `MIN_AREA_PIECES` pieces (but some) hands them to
 *     the other area with most slack that already has pieces, can hold them, and stays under
 *     `MAX_PLANNED_FILL` of its capacity.
 *  4. Scale mix (`mixScale`). Each group should have a large piece and some small ones (the
 *     design guide: one commanding piece, a few medium, the rest small). A piece is small at or
 *     under `SMALL_FRAME_SHARE` of the largest piece's area (Salon's measure; "at" so that an
 *     8x10 counts as small beside a 16x20).
 *     - An area of at least `MIN_AREA_PIECES` pieces with no small piece takes small pieces from
 *       the area with most of them, smallest set first, the whole set when it can, as long as the
 *       giver keeps at least as many small pieces as the taker then has, the giver keeps
 *       `MIN_AREA_PIECES` pieces and its own largest, and the taker's planned fill stays under
 *       `MAX_PLANNED_FILL`. One gift per area.
 *     - An area whose pieces are all small takes one large piece from the area with most large
 *       pieces (at least two), the largest it can hold other than the giver's own largest, under
 *       the same limits.
 *     Skipped with one area or when every piece is the same size.
 *
 * Ties between areas go to the earlier area in the input. Nothing here is random.
 */
import { haloArea } from '../salon/targets';
import { pairUp } from '../symmetric/pairing';
import type { LayoutItem } from '../types';
import { holds, type Room } from './room';
import { SMALL_FRAME_SHARE } from '../salon/tuning';
import { MAX_PLANNED_FILL, MIN_AREA_PIECES, SET_SHARE_SLACK } from './tuning';

export interface Unit {
  /** One piece, or the two pieces of a mirror pair. */
  readonly items: readonly LayoutItem[];
  /** Size of each piece (the pieces of a unit are the same size). */
  readonly w: number;
  readonly h: number;
  /** Same key: same set. */
  readonly key: string;
  /** Input index of the unit's first piece. */
  readonly index: number;
  /** Frame area with half a gap around each piece. */
  readonly halo: number;
}

export function makeUnits(items: readonly LayoutItem[], pairs: boolean, gap: number): Unit[] {
  const index = new Map(items.map((it, i) => [it, i]));
  const groups: LayoutItem[][] = pairs
    ? (() => {
        const p = pairUp(items);
        return [...p.pairs.map((pr) => [pr.left, pr.right]), ...p.singles.map((s) => [s])];
      })()
    : items.map((it) => [it]);
  return groups
    .map((g) => {
      const first = g[0]!;
      return {
        items: g,
        w: first.w,
        h: first.h,
        key: `${first.pairKey === undefined ? '-' : `key ${first.pairKey}`} ${first.w}x${first.h}`,
        index: Math.min(...g.map((it) => index.get(it)!)),
        halo: haloArea(g, gap),
      };
    })
    .sort((a, b) => a.index - b.index);
}

/** Units largest first; a set's members together, sets in the order they first appear. */
export function largestFirst(units: readonly Unit[]): Unit[] {
  const firstOfSet = new Map<string, number>();
  for (const u of units) if (!firstOfSet.has(u.key)) firstOfSet.set(u.key, u.index);
  return [...units].sort((a, b) => b.w * b.h - a.w * a.h || firstOfSet.get(a.key)! - firstOfSet.get(b.key)! || a.index - b.index);
}

export interface Split {
  /** Units per area, in the order given. */
  readonly byArea: Unit[][];
  /** Units that fit no area at all. */
  readonly unfit: Unit[];
}

const pieces = (units: readonly Unit[]): number => units.reduce((n, u) => n + u.items.length, 0);
const haloOf = (units: readonly Unit[]): number => units.reduce((n, u) => n + u.halo, 0);

/** The index with the largest value; ties go to the earlier index. -1 when `of` is empty. */
function best(of: readonly number[], value: (a: number) => number): number {
  let pick = -1;
  for (const a of of) if (pick === -1 || value(a) > value(pick)) pick = a;
  return pick;
}

export function splitUnits(units: readonly Unit[], rooms: readonly Room[]): Split {
  const totalCap = rooms.reduce((s, r) => s + r.capacity, 0);
  const totalHalo = haloOf(units);
  const share = rooms.map((r) => (totalCap > 0 ? (totalHalo * r.capacity) / totalCap : 0));
  const given = rooms.map(() => 0);
  const byArea: Unit[][] = rooms.map(() => []);
  const unfit: Unit[] = [];
  const remaining = (a: number): number => share[a]! - given[a]!;
  const allowance = (a: number): number => remaining(a) + SET_SHARE_SLACK * share[a]!;
  const give = (a: number, us: readonly Unit[]): void => {
    byArea[a]!.push(...us);
    given[a] = given[a]! + haloOf(us);
  };

  const sorted = largestFirst(units);
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j < sorted.length && sorted[j]!.key === sorted[i]!.key) j++;
    let rest = sorted.slice(i, j);
    i = j;
    // Every unit of a set is the same size, so the same areas can hold them all.
    const holders = rooms.flatMap((room, a) => (holds(room, rest[0]!) ? [a] : []));
    if (holders.length === 0) {
      unfit.push(...rest);
      continue;
    }
    while (rest.length > 0) {
      const need = haloOf(rest);
      const whole = holders.filter((a) => need <= allowance(a));
      const a = best(whole.length > 0 ? whole : holders, remaining);
      let take = rest.length;
      if (whole.length === 0) {
        take = 1;
        let sum = rest[0]!.halo;
        while (take < rest.length && sum + rest[take]!.halo <= allowance(a)) sum += rest[take++]!.halo;
      }
      give(a, rest.slice(0, take));
      rest = rest.slice(take);
    }
  }

  // Stragglers, fewest pieces first (ties: the smaller area, then input order).
  const order = rooms
    .map((_, a) => a)
    .sort((a, b) => pieces(byArea[a]!) - pieces(byArea[b]!) || rooms[a]!.capacity - rooms[b]!.capacity || a - b);
  for (const a of order) {
    const mine = byArea[a]!;
    const n = pieces(mine);
    if (n === 0 || n >= MIN_AREA_PIECES) continue;
    const load = haloOf(mine);
    const takers = rooms.flatMap((room, b) =>
      b !== a &&
      byArea[b]!.length > 0 &&
      mine.every((u) => holds(room, u)) &&
      given[b]! + load <= MAX_PLANNED_FILL * room.capacity
        ? [b]
        : [],
    );
    const b = best(takers, (t) => rooms[t]!.capacity - given[t]!);
    if (b === -1) continue;
    give(b, mine);
    given[a] = 0;
    byArea[a] = [];
  }
  mixScale(byArea, rooms);
  return { byArea, unfit };
}

const area = (u: Unit): number => u.w * u.h;
/** Largest first, ties in input order. */
const bySizeDown = (p: Unit, q: Unit): number => area(q) - area(p) || p.index - q.index;

/** Step 4 of the split: gives every group small pieces and an anchor where another can spare them. */
export function mixScale(byArea: Unit[][], rooms: readonly Room[]): void {
  const all = byArea.flat();
  if (rooms.length < 2 || all.every((u) => u.w === all[0]!.w && u.h === all[0]!.h)) return;
  const limit = SMALL_FRAME_SHARE * Math.max(...all.map(area));
  const small = (u: Unit): boolean => area(u) <= limit;
  const count = (a: number, which: (u: Unit) => boolean): number => pieces(byArea[a]!.filter(which));
  const fits = (to: number, us: readonly Unit[]): boolean =>
    us.every((u) => holds(rooms[to]!, u)) && haloOf(byArea[to]!) + haloOf(us) <= MAX_PLANNED_FILL * rooms[to]!.capacity;
  const leaves = (from: number, us: readonly Unit[]): boolean =>
    pieces(byArea[from]!) - pieces(us) >= MIN_AREA_PIECES && !us.includes([...byArea[from]!].sort(bySizeDown)[0]!);
  const move = (from: number, to: number, us: readonly Unit[]): void => {
    byArea[from] = byArea[from]!.filter((u) => !us.includes(u));
    byArea[to]!.push(...us);
  };
  /** Other areas, the one with most `which` pieces first (ties: input order). */
  const givers = (to: number, which: (u: Unit) => boolean): number[] =>
    rooms
      .map((_, a) => a)
      .filter((a) => a !== to)
      .sort((p, q) => count(q, which) - count(p, which) || p - q);

  for (let to = 0; to < rooms.length; to++) {
    if (pieces(byArea[to]!) < MIN_AREA_PIECES || count(to, small) > 0) continue;
    gift: for (const from of givers(to, small)) {
      // The giver's small sets, smallest first; within a set the later pieces go first.
      const sets = new Map<string, Unit[]>();
      for (const u of byArea[from]!.filter(small).sort((p, q) => area(p) - area(q) || p.index - q.index)) {
        sets.set(u.key, [...(sets.get(u.key) ?? []), u]);
      }
      for (const set of sets.values()) {
        for (let k = set.length; k > 0; k--) {
          const us = set.slice(set.length - k);
          // The giver keeps at least as many small pieces as the taker ends up with.
          if (count(from, small) - pieces(us) < pieces(us) || !fits(to, us) || !leaves(from, us)) continue;
          move(from, to, us);
          break gift;
        }
      }
    }
  }

  const large = (u: Unit): boolean => !small(u);
  for (let to = 0; to < rooms.length; to++) {
    if (byArea[to]!.length === 0 || count(to, large) > 0) continue;
    gift: for (const from of givers(to, large)) {
      if (count(from, large) < 2) break;
      for (const u of byArea[from]!.filter(large).sort(bySizeDown)) {
        if (!fits(to, [u]) || !leaves(from, [u])) continue;
        move(from, to, [u]);
        break gift;
      }
    }
  }
}
