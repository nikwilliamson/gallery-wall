/**
 * From Fill to Arrange: a wall Fill hung, then arranged, shuffled or edited in the same look. Fill and Arrange are two
 * engines (fill/ tiles a wall with sizes it picks; look/ hangs a set of pieces it is given), so these pin what a person
 * sees when one hands over to the other: every piece placed once, validly, and every press of Arrange or Shuffle
 * changing the wall, unless the wall is too full to hang any other way. And that both lay a wall out by the same rules:
 * neighbours share an edge (layoutRules.ts `sharedEdges`) as often under Arrange as a person would expect from Fill.
 */
import { sx, type Sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { distribute, validatePlacements, type LayoutItem, type LayoutOptions, type LayoutSuccess, type Placement } from '../src';
import { moved } from '../src/look/pool';
import type { Layout } from '../src/look/stacks';
import { FILL_WALLS, fillRequestFor, runFill, type FillWall } from './fillHarness';
import { FILL_MENU_BLACK } from './fillMenu';
import { sharedEdges } from './layoutRules';

const GAP = sx(64);
const LOOKS = ['mixed', 'organic'] as const;
type Look = (typeof LOOKS)[number];

/** The pieces a fill of `wall` in `look` hangs, owned frames included, each carrying its place, as the app sends them. */
function filled(wall: FillWall, look: Look, seed: number): { items: LayoutItem[]; anchorY: Sx } {
  const base = fillRequestFor(wall, 'mosaic', 'larger', FILL_MENU_BLACK);
  const req = { ...base, options: { ...base.options, look, gap: GAP, seed } };
  const { result } = runFill(req);
  if (!result.ok) throw new Error(`fill failed: ${result.reason}`);
  const owned = new Map(req.mustUse.map((f) => [f.id, f]));
  const items: LayoutItem[] = [
    ...result.placements.map((p) => {
      const f = owned.get(p.id)!;
      return { id: p.id, w: f.w, h: f.h, at: { x: p.x, y: p.y, w: f.w, h: f.h } };
    }),
    ...result.additions.map((a) => ({ id: a.id, w: a.w, h: a.h, at: { x: a.x, y: a.y, w: a.w, h: a.h } })),
  ];
  return { items, anchorY: req.options.anchorY };
}

function arranged(wall: FillWall, items: readonly LayoutItem[], look: Look, seed: number, anchorY: Sx): LayoutSuccess {
  const opts: LayoutOptions = { mode: look, gap: GAP, seed, spread: true, anchorY };
  const zone = wall.spaces[0]!.rect;
  const result = distribute(items, wall.obstacles, zone, opts);
  if (!result.ok) throw new Error(`${look} failed: ${result.reason}`);
  expect(validatePlacements(items, result.placements, wall.obstacles, zone, GAP)).toEqual([]);
  expect(new Set(result.placements.map((p) => p.id))).toEqual(new Set(items.map((i) => i.id)));
  return result;
}

/** Placements as a layout `moved` can compare: a piece's size where it hangs. */
const asLayout = (items: readonly LayoutItem[], placements: readonly Placement[]): Layout => {
  const size = new Map(items.map((i) => [i.id, i]));
  return placements.map((p) => ({ item: size.get(p.id)!, x: p.x, y: p.y, w: size.get(p.id)!.w, h: size.get(p.id)!.h }));
};
const asFilled = (items: readonly LayoutItem[]): Layout => items.map((i) => ({ item: i, x: i.at!.x, y: i.at!.y, w: i.w, h: i.h }));

describe('Arrange and Shuffle after a fill', () => {
  for (const wall of FILL_WALLS) {
    for (const look of LOOKS) {
      it(`${wall.name}, ${look}: each press places every piece and changes the wall`, () => {
        for (const fillSeed of [0, 1]) {
          const { items, anchorY } = filled(wall, look, fillSeed);
          const fill = asFilled(items);
          let before: Layout | null = null;
          for (let seed = 0; seed < 4; seed++) {
            const result = arranged(wall, items, look, seed, anchorY);
            const now = asLayout(items, result.placements);
            // Arrange on the filled wall changes it, and so does every Shuffle after; unchanged only when no other layout
            // places every piece (the app then says so: layoutMessages `unchanged`).
            if (moved(fill, now) === 0) expect(result.variants?.count, `fill ${fillSeed}, seed ${seed}: moves nothing, with others to show`).toBe(1);
            if (before !== null && (result.variants?.count ?? 1) > 1) expect(moved(before, now), `fill ${fillSeed}, seed ${seed}: same as the press before`).toBeGreaterThan(0);
            before = now;
          }
        }
      }, 120_000);
    }
  }

  for (const look of LOOKS) {
    it(`example room, ${look}: a fill less its three smallest pieces, plus an 8x10, places every piece`, () => {
      const wall = FILL_WALLS.find((w) => w.name === 'example-room')!;
      const { items, anchorY } = filled(wall, look, 0);
      const gone = new Set([...items].sort((a, b) => a.w * a.h - b.w * b.h || (a.id < b.id ? -1 : 1)).slice(0, 3).map((i) => i.id));
      // A piece no larger than those taken off. A larger one may find no room on a wall this full: under Mixed an 11x14
      // needs four of the smallest gone (look/swap.ts `chained` reaches LOOK_CHAIN_DEPTH moves deep).
      const edited: LayoutItem[] = [...items.filter((i) => !gone.has(i.id)), { id: 'new-8x10', w: sx(128), h: sx(160) }];
      for (const seed of [0, 1]) arranged(wall, edited, look, seed, anchorY);
    }, 120_000);
  }
});

/** A real set of frames (a staircase wall's, 34 of them, in inches), for Arrange to lay out fresh. */
const OWNED_INCHES: readonly (readonly [number, number])[] = [
  [19, 15], [13, 15], [16.75, 12.75], [16.75, 12.75], [12.5, 14.75], ...Array<[number, number]>(7).fill([12.5, 10.5]), [31, 21], [31, 21], [11, 9],
  ...Array<[number, number]>(5).fill([7, 9]), [13, 11], [13, 11], [13, 11], [11, 13], [20, 16], [20, 16], [9, 9], [14.75, 12.5], [16, 12], [25, 25],
  [25, 25], [25, 37], [30, 30], [29.25, 23.25],
];

describe('Fill and Arrange lay out by the same rules', () => {
  it('neighbours share an edge under Arrange about as often as under Fill, on every wall and in both looks', () => {
    const owned: LayoutItem[] = OWNED_INCHES.map(([w, h], i) => ({ id: `o${i}`, w: sx(w * 16), h: sx(h * 16) }));
    const fills: number[] = [];
    const arranges: number[] = [];
    for (const wall of FILL_WALLS)
      for (const look of LOOKS) {
        const { items } = filled(wall, look, 0);
        fills.push(sharedEdges(items.map((i) => i.at!), GAP));
        // As many of the set as take up 30% of the wall, each with a gap round it: room to lay out afresh.
        const zone = wall.spaces[0]!.rect;
        let used = 0;
        const some = owned.filter((i) => (used += (i.w + GAP) * (i.h + GAP)) <= 0.3 * zone.w * zone.h);
        const anchorY = fillRequestFor(wall, 'mosaic', 'larger', FILL_MENU_BLACK).options.anchorY;
        const size = new Map(some.map((i) => [i.id, i]));
        let sum = 0;
        for (let seed = 0; seed < 4; seed++) {
          const result = arranged(wall, some, look, seed, anchorY);
          sum += sharedEdges(result.placements.map((p) => ({ x: p.x, y: p.y, w: size.get(p.id)!.w, h: size.get(p.id)!.h })), GAP);
        }
        const mean = sum / 4;
        arranges.push(mean);
        // Fixed sizes cannot always close as Fill's chosen ones do, but every wall keeps most of its edges in line.
        expect(mean, `${wall.name}, ${look}`).toBeGreaterThanOrEqual(0.4);
      }
    const avg = (vs: readonly number[]): number => vs.reduce((a, v) => a + v, 0) / vs.length;
    // Fill's walls share most edges (the measure means something), and Arrange's nearly as many (before closed blocks, 0.4).
    expect(avg(fills)).toBeGreaterThanOrEqual(0.8);
    expect(avg(arranges)).toBeGreaterThanOrEqual(0.65);
  }, 120_000);
});
