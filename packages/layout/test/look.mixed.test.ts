/**
 * Arrange in Mixed: a fixed set of pieces hung in the fill's Mixed look, rows of differing heights whose joints do not
 * line up. The pieces are the 34 a default Mixed fill hangs on the example room at a 4" gap, so a whole-wall run has
 * to spread them over the room's panels as the fill did.
 */
import { sx, type Rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { distribute, validatePlacements, type LayoutItem, type LayoutOptions, type LayoutSuccess, type Placement } from '../src';
import { gridness } from '../src/fill/score';
import { clearMixedCache } from '../src/look/mixed';
import { FILL_WALLS, fillRequestFor, runFill } from './fillHarness';
import { FILL_MENU_BLACK } from './fillMenu';

const room = FILL_WALLS.find((w) => w.name === 'example-room')!;
const zone = room.spaces[0]!.rect;
const obstacles = room.obstacles;
const door = obstacles.find((o) => o.id === 'door')!.rect;
const GAP = sx(64);
const opts = (seed: number, more: Partial<LayoutOptions> = {}): LayoutOptions => ({ mode: 'mixed', gap: GAP, seed, spread: true, anchorY: sx(928), ...more });

/** What a default Mixed fill hangs on the example room, as pieces to arrange. */
const items: LayoutItem[] = (() => {
  const base = fillRequestFor(room, 'mosaic', 'larger', FILL_MENU_BLACK);
  const { result } = runFill({ ...base, options: { ...base.options, look: 'mixed', gap: GAP } });
  if (!result.ok) throw new Error(`fill failed: ${result.reason}`);
  return result.additions.map((a) => ({ id: a.id, w: a.w, h: a.h }));
})();

function arranged(list: readonly LayoutItem[], o: LayoutOptions): LayoutSuccess {
  const result = distribute(list, obstacles, zone, o);
  if (!result.ok) throw new Error(`mixed failed: ${result.reason}`);
  expect(validatePlacements(list, result.placements, obstacles, zone, o.gap)).toEqual([]);
  return result;
}

const boxes = (list: readonly LayoutItem[], placements: readonly Placement[]): Rect[] => {
  const size = new Map(list.map((i) => [i.id, i]));
  return placements.map((p) => ({ x: p.x, y: p.y, w: size.get(p.id)!.w, h: size.get(p.id)!.h }));
};

/** The rows: pieces centred on one line (to within 1/4"), each row as tall as its tallest piece. */
function rowHeights(bs: readonly Rect[]): number[] {
  const rows: { c: number; h: number }[] = [];
  for (const b of [...bs].sort((p, q) => 2 * p.y + p.h - (2 * q.y + q.h))) {
    const c = 2 * b.y + b.h;
    const row = rows.find((r) => Math.abs(r.c - c) <= 8);
    if (row === undefined) rows.push({ c, h: b.h });
    else row.h = Math.max(row.h, b.h);
  }
  return rows.map((r) => r.h);
}

describe('Arrange in Mixed', () => {
  it('places every piece once, validly, with nothing added', () => {
    const result = arranged(items, opts(0));
    expect(result.placements).toHaveLength(items.length);
    expect(new Set(result.placements.map((p) => p.id))).toEqual(new Set(items.map((i) => i.id)));
  });

  it('hangs on both sides of the door, as the fill did', () => {
    const bs = boxes(items, arranged(items, opts(0)).placements);
    expect(bs.some((b) => b.x + b.w <= door.x)).toBe(true);
    expect(bs.some((b) => b.x >= door.x + door.w)).toBe(true);
  });

  it('reads as rows that do not line up', () => {
    const bs = boxes(items, arranged(items, opts(0)).placements);
    expect(new Set(rowHeights(bs)).size).toBeGreaterThanOrEqual(3);
    expect(gridness(bs, GAP)).toBeLessThan(0.5);
  });

  it('has a counted pool, and Shuffle moves most pieces', () => {
    const first = arranged(items, opts(0));
    expect(first.variants?.count).toBeGreaterThanOrEqual(8);
    let moved = 0;
    let before = new Map(first.placements.map((p) => [p.id, p]));
    for (let seed = 1; seed <= 6; seed++) {
      const next = arranged(items, opts(seed));
      moved += next.placements.filter((p) => before.get(p.id)!.x !== p.x || before.get(p.id)!.y !== p.y).length / items.length;
      before = new Map(next.placements.map((p) => [p.id, p]));
    }
    expect(moved / 6).toBeGreaterThanOrEqual(0.5);
  });

  it('with spread off, keeps the pieces together in the zone', () => {
    // A selection's worth, its ten smallest: the whole fill's pieces need the whole wall, so cannot hang as one group
    // under half its width.
    const few = [...items].sort((a, b) => a.w * a.h - b.w * b.h || (a.id < b.id ? -1 : 1)).slice(0, 10);
    const result = arranged(few, opts(0, { spread: false }));
    const bs = boxes(few, result.placements);
    for (const b of bs) {
      expect(b.x).toBeGreaterThanOrEqual(zone.x);
      expect(b.y).toBeGreaterThanOrEqual(zone.y);
      expect(b.x + b.w).toBeLessThanOrEqual(zone.x + zone.w);
      expect(b.y + b.h).toBeLessThanOrEqual(zone.y + zone.h);
    }
    const left = Math.min(...bs.map((b) => b.x));
    const right = Math.max(...bs.map((b) => b.x + b.w));
    expect(right - left).toBeLessThan(zone.w / 2);
  });

  it('fails with a reason, placing nothing, when a piece cannot hang', () => {
    const huge: LayoutItem = { id: 'huge', w: sx(zone.w + 16), h: sx(320) };
    const result = distribute([...items.slice(0, 5), huge], obstacles, zone, opts(0));
    expect(result).toMatchObject({ ok: false, reason: 'overflow', unplaced: ['huge'] });
  });

  it('a full wall with positions falls back to swaps and places every piece', () => {
    // The 48 pieces of a default Organic fill, each where the fill hung it: too full to lay out afresh at the same gap
    // (look/swap.ts), so the run swaps them among their places.
    const base = fillRequestFor(room, 'mosaic', 'larger', FILL_MENU_BLACK);
    const { result: fill } = runFill({ ...base, options: { ...base.options, look: 'organic', gap: GAP } });
    if (!fill.ok) throw new Error(`fill failed: ${fill.reason}`);
    const full: LayoutItem[] = fill.additions.map((a) => ({ id: a.id, w: a.w, h: a.h, at: { x: a.x, y: a.y, w: a.w, h: a.h } }));
    clearMixedCache();
    const result = arranged(full, opts(0));
    expect(result.placements).toHaveLength(full.length);
    expect(new Set(result.placements.map((p) => p.id))).toEqual(new Set(full.map((i) => i.id)));
    const was = new Map(full.map((i) => [i.id, i.at!]));
    expect(result.placements.filter((p) => p.x !== was.get(p.id)!.x || p.y !== was.get(p.id)!.y).length).toBeGreaterThanOrEqual(full.length / 2);
  });

  it('a full wall less three pieces, plus an 11x14 and an 8x10 with no place, makes room by moving pieces along and places all', () => {
    // The owner's case: a fill, three of its pieces deleted, two new ones added. The 11x14 fits none of the holes the
    // three small pieces left, so a piece whose slot it fits moves out, into a hole or another slot (look/swap.ts).
    const base = fillRequestFor(room, 'mosaic', 'larger', FILL_MENU_BLACK);
    const { result: fill } = runFill({ ...base, options: { ...base.options, look: 'organic', gap: GAP } });
    if (!fill.ok) throw new Error(`fill failed: ${fill.reason}`);
    const full: LayoutItem[] = fill.additions.map((a) => ({ id: a.id, w: a.w, h: a.h, at: { x: a.x, y: a.y, w: a.w, h: a.h } }));
    const smallest = [...full].sort((a, b) => a.w * a.h - b.w * b.h || (a.id < b.id ? -1 : 1)).slice(0, 3).map((i) => i.id);
    const list: LayoutItem[] = [...full.filter((i) => !smallest.includes(i.id)), { id: 'new-11x14', w: sx(176), h: sx(224) }, { id: 'new-8x10', w: sx(128), h: sx(160) }];
    clearMixedCache();
    const result = arranged(list, opts(0));
    expect(new Set(result.placements.map((p) => p.id))).toEqual(new Set(list.map((i) => i.id)));
  });

  it('is the same for the same pieces in any order', () => {
    const sorted = (r: LayoutSuccess): Placement[] => [...r.placements].sort((a, b) => (a.id < b.id ? -1 : 1));
    // Each call builds: the memo is cleared first, so the answer comes from the build, not from a cached run.
    clearMixedCache();
    const reversed = sorted(arranged([...items].reverse(), opts(3)));
    clearMixedCache();
    expect(reversed).toEqual(sorted(arranged(items, opts(3))));
  });
});
