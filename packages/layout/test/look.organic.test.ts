/**
 * Arrange in Organic: a fixed set of pieces hung as a salon hang, the largest pieces as anchors with the smaller ones
 * gathered into blocks around them, and no rows across the wall. The pieces are those a default Organic fill hangs on
 * the example room at a 4" gap, each with where the fill hung it (`at`): the owner fills in a look, then rearranges in
 * the same look. A wall that full cannot be laid out afresh at the same gap, so the run swaps the pieces among their
 * places (look/swap.ts). With slack and no places, it lays out afresh as anchors and blocks.
 */
import { sx, type Rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';

import { distribute, validatePlacements, type LayoutItem, type LayoutOptions, type LayoutSuccess, type Placement } from '../src';
import { gridness } from '../src/fill/score';
import { arrangeOrganic, clearOrganicCache } from '../src/look/organic';
import { sharePieces } from '../src/look/share';
import { padDensity } from '../src/look/swap';
import { LOOK_SWAP_DENSITY } from '../src/look/tuning';
import { FILL_WALLS, fillRequestFor, runFill } from './fillHarness';
import { FILL_MENU_BLACK } from './fillMenu';

const room = FILL_WALLS.find((w) => w.name === 'example-room')!;
const zone = room.spaces[0]!.rect;
const obstacles = room.obstacles;
const door = obstacles.find((o) => o.id === 'door')!.rect;
const GAP = sx(64);
const ANCHOR_Y = sx(928);
const opts = (seed: number, more: Partial<LayoutOptions> = {}): LayoutOptions => ({ mode: 'organic', gap: GAP, seed, spread: true, anchorY: ANCHOR_Y, ...more });

/** What a default Organic fill hangs on the example room, as pieces to arrange, each where the fill hung it. */
const items: LayoutItem[] = (() => {
  const base = fillRequestFor(room, 'mosaic', 'larger', FILL_MENU_BLACK);
  const { result } = runFill({ ...base, options: { ...base.options, look: 'organic', gap: GAP } });
  if (!result.ok) throw new Error(`fill failed: ${result.reason}`);
  return result.additions.map((a) => ({ id: a.id, w: a.w, h: a.h, at: { x: a.x, y: a.y, w: a.w, h: a.h } }));
})();

/**
 * The same fill less its SLACK smallest pieces, with no places: a wall with slack, laid out afresh. Twelve leaves its
 * padded density (0.795) well under LOOK_SWAP_DENSITY; eight left it at 0.845, a hair under.
 */
const SLACK = 12;
const roomy: LayoutItem[] = [...items]
  .sort((a, b) => b.w * b.h - a.w * a.h || (a.id < b.id ? -1 : 1))
  .slice(0, items.length - SLACK)
  .map(({ id, w, h }) => ({ id, w, h }));

function arranged(list: readonly LayoutItem[], o: LayoutOptions): LayoutSuccess {
  const result = distribute(list, obstacles, zone, o);
  if (!result.ok) throw new Error(`organic failed: ${result.reason}`);
  expect(validatePlacements(list, result.placements, obstacles, zone, o.gap)).toEqual([]);
  return result;
}

const boxes = (list: readonly LayoutItem[], placements: readonly Placement[]): Rect[] => {
  const size = new Map(list.map((i) => [i.id, i]));
  return placements.map((p) => ({ x: p.x, y: p.y, w: size.get(p.id)!.w, h: size.get(p.id)!.h }));
};

/** The room's clear panels, as the run shares the pieces among them, each with the placed boxes inside it. */
function byPanel(bs: readonly Rect[], list: readonly LayoutItem[] = items): { panel: Rect; boxes: Rect[] }[] {
  const share = sharePieces(list, obstacles, zone, GAP);
  const panels = share.kind === 'one' ? [share.region] : share.panels.filter((p) => !(p.x === zone.x && p.y === zone.y && p.w === zone.w && p.h === zone.h));
  return panels
    .map((panel) => ({ panel, boxes: bs.filter((b) => b.x >= panel.x && b.y >= panel.y && b.x + b.w <= panel.x + panel.w && b.y + b.h <= panel.y + panel.h) }))
    .filter((p) => p.boxes.length > 0);
}

/**
 * The longest horizontal line through the gaps of `bs`, as a share of their placed width. A line at height y runs
 * where nothing crosses y and pieces lie both below and above it, across holes no wider than two gaps (the joints
 * between neighbours), and stops at a piece that crosses it. It counts only where it runs between two or more pieces
 * side by side below it and two or more above it (pieces each the nearest on its side along half its width), as the line
 * between two rows does. A line along one piece's edge is that piece's edge: pieces hung above a large one, or one
 * above another in a column, are not rows. Sampled every 1/4".
 */
function longestRowLine(bs: readonly Rect[], gap: number): number {
  const lo = Math.min(...bs.map((b) => b.x));
  const hi = Math.max(...bs.map((b) => b.x + b.w));
  const ys = new Set(bs.flatMap((b) => [b.y - gap / 2, b.y + b.h + gap / 2]));
  let longest = 0;
  for (const y of ys) {
    let run: { from: number; to: number; below: Map<Rect, number>; above: Map<Rect, number> } | null = null;
    let lastSep = -Infinity;
    const close = (): void => {
      const sides = (m: Map<Rect, number>): number => [...m].filter(([b, len]) => 2 * len >= b.w).length;
      if (run !== null && sides(run.below) >= 2 && sides(run.above) >= 2) longest = Math.max(longest, run.to - run.from);
      run = null;
    };
    for (let x = lo + 2; x < hi; x += 4) {
      const at = bs.filter((b) => b.x <= x && x <= b.x + b.w);
      if (at.some((b) => b.y < y && y < b.y + b.h)) {
        close();
        continue;
      }
      const below = at.filter((b) => b.y + b.h <= y).sort((a, b) => b.y + b.h - (a.y + a.h))[0];
      const above = at.filter((b) => b.y >= y).sort((a, b) => a.y - b.y)[0];
      if (below === undefined || above === undefined) {
        if (x - lastSep > 2 * gap) close();
        continue;
      }
      if (run === null) run = { from: x, to: x, below: new Map(), above: new Map() };
      run.to = x;
      run.below.set(below, (run.below.get(below) ?? 0) + 4);
      run.above.set(above, (run.above.get(above) ?? 0) + 4);
      lastSep = x;
    }
    close();
  }
  return longest / (hi - lo);
}

describe('Arrange in Organic', () => {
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

  // Swaps keep the fill's places, and the Organic fill itself hangs some panels in rows of three (its longest line is
  // the whole panel in three of them). So on the swap path no panel's longest line may run further than where the
  // pieces hung; laid out afresh (the slack test), no line may run across more than 60% of a panel.
  it('is not rows across the wall, nor more rows than the fill hung', () => {
    const count = arranged(items, opts(0)).variants!.count;
    for (let seed = 0; seed < count; seed++) {
      const bs = boxes(items, arranged(items, opts(seed)).placements);
      const before = byPanel(items.map((i) => i.at!));
      for (const { panel, boxes: inPanel } of byPanel(bs)) {
        const was = before.find((p) => p.panel.x === panel.x && p.panel.y === panel.y)?.boxes ?? [];
        expect(longestRowLine(inPanel, GAP)).toBeLessThanOrEqual(Math.max(0.6, longestRowLine(was, GAP)));
      }
      expect(gridness(bs, GAP)).toBeLessThan(0.35);
    }
  });

  it('swaps a full wall among its places, the largest piece no further off the centerline than it hung', () => {
    expect(arrangeOrganic(items, obstacles, zone, opts(0))).toMatchObject({ ok: true, path: 'swaps' });
    const at = new Map(items.map((i) => [i.id, i.at!]));
    const largest = Math.max(...items.map((i) => i.w * i.h));
    const off = (r: { y: number; h: number }): number => Math.abs(r.y + r.h / 2 - ANCHOR_Y);
    for (let seed = 0; seed < 4; seed++) {
      const bs = arranged(items, opts(seed)).placements;
      for (const p of bs) {
        const was = at.get(p.id)!;
        if (was.w * was.h === largest) expect(off({ y: p.y, h: was.h })).toBeLessThanOrEqual(off(was));
      }
    }
  });

  it('with slack, Organic lays out afresh', () => {
    const result = arranged(roomy, opts(0));
    expect(result.placements).toHaveLength(roomy.length);
    const run = arrangeOrganic(roomy, obstacles, zone, opts(0));
    expect(run).toMatchObject({ ok: true, path: 'anchors' });
    // In each panel of three or more pieces laid out as anchors and blocks, the largest is its anchor: its centre in
    // the middle third of the panel's width, and at least as near the centerline as the median piece's. (This replaced
    // "the largest is the nearest of all to the panel's centre": in a panel above or below the centerline a tall
    // piece's centre cannot get near it.) Panels that fell back to Mixed's rows are left out.
    const rows = new Set(run.ok ? run.inRows : []);
    const result2 = boxes(roomy, result.placements);
    const ids = new Map(result2.map((b, i) => [b, result.placements[i]!.id]));
    for (const { panel, boxes: inPanel } of byPanel(result2, roomy)) {
      if (inPanel.length < 3 || inPanel.some((b) => rows.has(ids.get(b)!))) continue;
      // Of pieces tied for largest, the one nearest the centerline.
      const offOf = (b: Rect): number => Math.abs(b.y + b.h / 2 - ANCHOR_Y);
      const most = Math.max(...inPanel.map((b) => b.w * b.h));
      const big = inPanel.filter((b) => b.w * b.h === most).sort((a, b) => offOf(a) - offOf(b))[0]!;
      const cx = big.x + big.w / 2;
      expect(cx).toBeGreaterThanOrEqual(panel.x + panel.w / 3);
      expect(cx).toBeLessThanOrEqual(panel.x + (2 * panel.w) / 3);
      const offs = inPanel.map(offOf).sort((a, b) => a - b);
      expect(offOf(big)).toBeLessThanOrEqual(offs[Math.floor(offs.length / 2)]!);
      expect(longestRowLine(inPanel, GAP)).toBeLessThanOrEqual(0.6);
    }
  });

  it('with slack, every layout in the pool looks different: a mirror image that lands on another layout is not counted twice', () => {
    // Three sizes, three of each: mirrors of like pieces are where a duplicate would come from.
    const like: LayoutItem[] = Array.from({ length: 9 }, (_, i) => ({ id: `m${i}`, w: sx([176, 256, 128][i % 3]!), h: sx([224, 320, 160][i % 3]!) }));
    for (const list of [roomy, like]) {
      const count = arranged(list, opts(0)).variants?.count ?? 0;
      expect(count).toBeGreaterThan(1);
      const keys = Array.from({ length: count }, (_, seed) =>
        boxes(list, arranged(list, opts(seed)).placements)
          .map((b) => `${b.x},${b.y},${b.w},${b.h}`)
          .sort()
          .join(';'),
      );
      expect(new Set(keys).size).toBe(count);
    }
  });

  it('a wall with room lays out afresh even when pieces have positions', () => {
    // The app always passes positions: a wall under LOOK_SWAP_DENSITY still gets fresh anchors and blocks.
    const placed = items.filter((i) => roomy.some((r) => r.id === i.id));
    expect(padDensity(items, obstacles, zone, GAP)).toBeGreaterThan(LOOK_SWAP_DENSITY);
    expect(padDensity(placed, obstacles, zone, GAP)).toBeLessThanOrEqual(LOOK_SWAP_DENSITY - 0.05);
    expect(arranged(placed, opts(0)).placements).toHaveLength(placed.length);
    expect(arrangeOrganic(placed, obstacles, zone, opts(0))).toMatchObject({ ok: true, path: 'anchors' });
  });

  it('fails with a reason, placing nothing, when a piece cannot hang', () => {
    const huge: LayoutItem = { id: 'huge', w: sx(zone.w + 16), h: sx(320) };
    const result = distribute([...items.slice(0, 5), huge], obstacles, zone, opts(0));
    expect(result).toMatchObject({ ok: false, reason: 'overflow', unplaced: ['huge'] });
  });

  it('is the same for the same pieces in any order', () => {
    const sorted = (r: LayoutSuccess): Placement[] => [...r.placements].sort((a, b) => (a.id < b.id ? -1 : 1));
    // Each call builds: the memo is cleared first, so the answer comes from the build, not from a cached run.
    clearOrganicCache();
    const reversed = sorted(arranged([...items].reverse(), opts(3)));
    clearOrganicCache();
    expect(reversed).toEqual(sorted(arranged(items, opts(3))));
  });
});
