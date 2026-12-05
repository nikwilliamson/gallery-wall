/**
 * Arrange in Grid and Row: counted pools, and Grid spread over a wall's panels. Seed 0 is the layout Grid and Row have
 * always given; later seeds walk other orders of the pieces in the same cells (Grid) or along the same line (Row).
 */
import { rect, sx, type Rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { distribute, validatePlacements, type LayoutItem, type LayoutOptions, type LayoutResult, type LayoutSuccess, type Placement } from '../src';
import { gateWallEqual, gateWallMixedMedium, gateWallSmall } from '../src/fixtures';
import { clearGridCache } from '../src/look/grid';
import { FILL_WALLS, fillRequestFor, runFill } from './fillHarness';
import { FILL_MENU_BLACK } from './fillMenu';

declare const performance: { now(): number };

const room = FILL_WALLS.find((w) => w.name === 'example-room')!;
const zone = room.spaces[0]!.rect;
const obstacles = room.obstacles;
const door = obstacles.find((o) => o.id === 'door')!.rect;
const GAP = sx(64);

/** What a default Mixed fill hangs on the example room (Task 2's pieces), each carrying where the fill hung it. */
const fillAt: LayoutItem[] = (() => {
  const base = fillRequestFor(room, 'mosaic', 'larger', FILL_MENU_BLACK);
  const { result } = runFill({ ...base, options: { ...base.options, look: 'mixed', gap: GAP } });
  if (!result.ok) throw new Error(`fill failed: ${result.reason}`);
  return result.additions.map((a) => ({ id: a.id, w: a.w, h: a.h, at: { x: a.x, y: a.y, w: a.w, h: a.h } }));
})();
/** The same pieces with no places. */
const fillItems: LayoutItem[] = fillAt.map(({ id, w, h }) => ({ id, w, h }));

function ok(result: LayoutResult, list: readonly LayoutItem[], obs: Parameters<typeof distribute>[1], z: Rect, gap: number): LayoutSuccess {
  if (!result.ok) throw new Error(`layout failed: ${result.reason}`);
  expect(validatePlacements(list, result.placements, obs, z, sx(gap))).toEqual([]);
  return result;
}

const boxes = (list: readonly LayoutItem[], placements: readonly Placement[]): Rect[] => {
  const size = new Map(list.map((i) => [i.id, i]));
  return placements.map((p) => ({ x: p.x, y: p.y, w: size.get(p.id)!.w, h: size.get(p.id)!.h }));
};

/** The share of `b`'s placements that are not where `a` has them. */
const changed = (a: LayoutSuccess, b: LayoutSuccess): number => {
  const at = new Map(a.placements.map((p) => [p.id, p]));
  return b.placements.filter((p) => at.get(p.id)!.x !== p.x || at.get(p.id)!.y !== p.y).length / b.placements.length;
};

/** Placements as one line, in the order they come: what the layout was before Grid and Row had pools. */
const line = (r: LayoutResult): string => (r.ok ? r.placements.map((p) => `${p.id}:${p.x},${p.y}`).join(' ') : `fail:${r.reason}`);

const item = (id: string, w: number, h: number): LayoutItem => ({ id, w: sx(w), h: sx(h) });
const six: LayoutItem[] = [item('a', 160, 224), item('b', 128, 160), item('c', 256, 320), item('d', 80, 112), item('e', 176, 176), item('f', 224, 288)];
const mixedSix: LayoutItem[] = [
  item('a', 256, 160),
  item('b', 80, 320),
  item('c', 128, 128),
  item('d', 176, 224),
  item('e', 77, 113),
  item('f', 255, 319),
];
const clearZone = rect(100, 200, 1600, 800);

describe('Arrange in Grid and Row', () => {
  it('Grid with spread hangs on both sides of the door', () => {
    // Task 2's 37 pieces fill the clear panels to 0.93 (look/swap.ts `padDensity`): no grid of max-size cells laid out
    // afresh holds them all, so, carrying where the fill hung them as the app passes them, they are swapped among
    // their places (look/swap.ts `withSwaps`). A wall with room (the first 25 of them, no places) is laid out afresh:
    // today's grid in each panel.
    const o: LayoutOptions = { mode: 'grid', gap: GAP, seed: 0, spread: true, anchorY: sx(928) };
    for (const list of [fillAt, fillItems.slice(0, 25)]) {
      clearGridCache();
      const result = ok(distribute(list, obstacles, zone, o), list, obstacles, zone, GAP);
      expect(result.placements).toHaveLength(list.length);
      expect(new Set(result.placements.map((p) => p.id))).toEqual(new Set(list.map((i) => i.id)));
      const bs = boxes(list, result.placements);
      expect(bs.some((b) => b.x + b.w <= door.x)).toBe(true);
      expect(bs.some((b) => b.x >= door.x + door.w)).toBe(true);
      expect(result.variants?.count).toBeGreaterThanOrEqual(4);
    }
  });

  it('Grid with spread is the same for the same pieces in any order', () => {
    const few = fillItems.slice(0, 25);
    const o: LayoutOptions = { mode: 'grid', gap: GAP, seed: 2, spread: true, anchorY: sx(928) };
    const sorted = (r: LayoutResult): Placement[] => (r.ok ? [...r.placements].sort((a, b) => (a.id < b.id ? -1 : 1)) : []);
    clearGridCache();
    const reversed = sorted(distribute([...few].reverse(), obstacles, zone, o));
    clearGridCache();
    expect(reversed).toEqual(sorted(distribute(few, obstacles, zone, o)));
    expect(reversed).toHaveLength(25);
  });

  it('Grid with spread remembers a failure: a second identical press costs almost nothing', () => {
    // Task 2's 37 pieces with no places: no fresh grid holds them all (0.93 full), so the spread fails.
    const o: LayoutOptions = { mode: 'grid', gap: GAP, seed: 0, spread: true, anchorY: sx(928) };
    clearGridCache();
    const first = distribute(fillItems, obstacles, zone, o);
    expect(first.ok).toBe(false);
    const t0 = performance.now();
    const again = distribute(fillItems, obstacles, zone, { ...o, seed: 1 });
    const ms = performance.now() - t0;
    expect(again).toEqual(first);
    expect(ms).toBeLessThan(50);
  });

  it('Grid has a pool that varies which pieces share a row', () => {
    const { items, obstacles: obs, zone: z } = gateWallMixedMedium;
    const o = (seed: number): LayoutOptions => ({ mode: 'grid', gap: sx(32), seed, anchorY: sx(912) });
    const first = ok(distribute(items, obs, z, o(0)), items, obs, z, 32);
    const second = ok(distribute(items, obs, z, o(1)), items, obs, z, 32);
    expect(first.variants?.count).toBeGreaterThanOrEqual(4);
    expect(first.variants?.index).toBe(0);
    expect(second.variants?.index).toBe(1);
    expect(changed(first, second)).toBeGreaterThanOrEqual(0.25);
    // `seed mod count` picks the layout.
    expect(distribute(items, obs, z, o(first.variants!.count + 1))).toEqual(second);
  });

  it('Row has a pool that varies the order', () => {
    const o = (seed: number): LayoutOptions => ({ mode: 'row', gap: sx(32), seed });
    const first = ok(distribute(six, [], clearZone, o(0)), six, [], clearZone, 32);
    const second = ok(distribute(six, [], clearZone, o(1)), six, [], clearZone, 32);
    expect(first.variants?.count).toBeGreaterThanOrEqual(4);
    const order = (r: LayoutSuccess): string[] => [...r.placements].sort((a, b) => a.x - b.x).map((p) => p.id);
    expect(order(first)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(order(second)).not.toEqual(order(first));
    expect(distribute(six, [], clearZone, o(first.variants!.count + 1))).toEqual(second);
  });

  it("seed 0 is today's layout", () => {
    const grid = (items: readonly LayoutItem[], obs: Parameters<typeof distribute>[1], z: Rect, more: Partial<LayoutOptions> = {}): string =>
      line(distribute(items, obs, z, { mode: 'grid', gap: sx(32), seed: 0, ...more }));
    const row = (items: readonly LayoutItem[], obs: Parameters<typeof distribute>[1], z: Rect, more: Partial<LayoutOptions> = {}): string =>
      line(distribute(items, obs, z, { mode: 'row', gap: sx(32), seed: 0, ...more }));
    expect(grid(gateWallMixedMedium.items, gateWallMixedMedium.obstacles, gateWallMixedMedium.zone, { anchorY: sx(912) })).toMatchInlineSnapshot(`"n1:1056,1056 n2:1312,1056 n3:1544,1080 n4:1848,1088 n5:1080,832 n6:1336,832 n7:1616,856 n8:1872,856 n9:1048,560 n10:1320,592 n11:1576,592 n12:1856,616"`);
    expect(grid(gateWallEqual.items, gateWallEqual.obstacles, gateWallEqual.zone, { anchorY: sx(912) })).toMatchInlineSnapshot(`"f1:1224,1024 f2:1384,1024 f3:1544,1024 f4:1704,1024 f5:1224,832 f6:1384,832 f7:1544,832 f8:1704,832 f9:1224,640 f10:1384,640 f11:1544,640 f12:1704,640"`);
    expect(grid(mixedSix, [], rect(0, 0, 1000, 800))).toMatchInlineSnapshot(`"a:84,496 b:460,416 c:724,512 d:124,112 e:460,166 f:660,64"`);
    expect(row(six.slice(0, 5), [], clearZone)).toMatchInlineSnapshot(`"a:436,488 b:628,520 c:788,440 d:1076,544 e:1188,512"`);
    expect(row(gateWallSmall.items, gateWallSmall.obstacles, gateWallSmall.zone, { anchorY: sx(912) })).toMatchInlineSnapshot(`"s1:872,856 s2:984,856 s3:1096,856 s4:1208,856 s5:1320,856 s6:1432,856 s7:1544,856 s8:1656,856 s9:1768,856 s10:1880,856 s11:1992,856 s12:2104,856"`);
    expect(row(six, [{ id: 't', rect: rect(880, 560, 56, 72), clearance: sx(48) }], clearZone)).toMatchInlineSnapshot(`"a:224,488 b:416,520 c:576,440 d:984,544 e:1096,512 f:1304,456"`);
  });
});
