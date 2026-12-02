/** Symmetric end to end through `distribute`: when it mirrors, when it falls back and what it says. */
import { rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { distribute, validatePlacements, type LayoutItem, type LayoutResult, type LayoutSuccess, type Obstacle } from '../src';
import { GAP, IN, item, obstacle, salonOpts } from './salon.helpers';
import { mirrorAxis2, placedFrames, sides, symmetricOpts } from './symmetric.helpers';

const ZONE = rect(0, 0, 144 * IN, 96 * IN);
const inches = (id: string, w: number, h: number): LayoutItem => item(id, w * IN, h * IN);
const pair = (id: string, w: number, h: number): LayoutItem[] => [inches(`${id}-l`, w, h), inches(`${id}-r`, w, h)];
const anchorAndPairs: LayoutItem[] = [inches('anchor', 24, 36), ...pair('big', 16, 20), ...pair('mid', 11, 14), ...pair('small', 8, 10)];

const layout = (items: readonly LayoutItem[], obstacles: readonly Obstacle[] = [], zone = ZONE, seed = 0, extra = {}): LayoutResult =>
  distribute(items, obstacles, zone, symmetricOpts(seed, extra));
function ok(result: LayoutResult): LayoutSuccess {
  if (!result.ok) throw new Error('expected a layout');
  return result;
}
const fallbackDetail = (result: LayoutResult): string | undefined => ok(result).warnings.find((w) => w.code === 'symmetric-fallback')?.detail;
const axisOf = (items: readonly LayoutItem[], result: LayoutResult): number | null => mirrorAxis2(placedFrames(items, ok(result).placements));

describe('layoutSymmetric: what it returns', () => {
  it('no pieces: an empty layout', () => {
    expect(layout([])).toEqual({ ok: true, placements: [], warnings: [], variants: { index: 0, count: 1 } });
  });

  it('one piece: centered on the zone and the anchor height', () => {
    expect(layout([inches('only', 24, 36)])).toEqual({
      ok: true,
      placements: [{ id: 'only', x: 60 * IN, y: 39 * IN }],
      warnings: [],
      variants: { index: 0, count: 1 },
    });
  });

  it('returns the placements in the order of the items, whatever order they were laid in', () => {
    const shuffled = [anchorAndPairs[6]!, anchorAndPairs[0]!, anchorAndPairs[3]!, anchorAndPairs[1]!, anchorAndPairs[5]!, anchorAndPairs[2]!, anchorAndPairs[4]!];
    expect(ok(layout(shuffled)).placements.map((p) => p.id)).toEqual(shuffled.map((it) => it.id));
  });

  it('puts the earlier piece of a pair on the left', () => {
    const at = new Map(ok(layout(anchorAndPairs)).placements.map((p) => [p.id, p.x]));
    for (const name of ['big', 'mid', 'small']) expect(at.get(`${name}-l`)!).toBeLessThan(at.get(`${name}-r`)!);
  });

  it('defaults: the zone’s middle height as the anchor height and the 1/8" grid', () => {
    const result = distribute([item('only', 100, 100)], [], rect(0, 0, 301, 301), { mode: 'symmetric', gap: GAP, seed: 0 });
    // Centered would be at 100 1/2 sixteenths both ways: the nearest eighth is 100.
    expect(ok(result).placements).toEqual([{ id: 'only', x: 100, y: 100 }]);
  });

  it('uses pair keys: equal sizes with different keys are not partners', () => {
    const keyed = (id: string, pairKey: string): LayoutItem => ({ ...inches(id, 8, 10), pairKey });
    // Four 8x10s. Unkeyed they are two pairs; keyed A, A, B, C they are one pair and two singles on the axis.
    const plain = [inches('a', 8, 10), inches('b', 8, 10), inches('c', 8, 10), inches('d', 8, 10)];
    const withKeys = [keyed('a', 'A'), keyed('b', 'A'), keyed('c', 'B'), keyed('d', 'C')];
    const onAxis = (items: LayoutItem[]): string[] => {
      const frames = placedFrames(items, ok(layout(items)).placements);
      return sides(frames, mirrorAxis2(frames)!).center.map((f) => f.id).sort();
    };
    expect(onAxis(plain)).toEqual([]);
    expect(onAxis(withKeys)).toEqual(['c', 'd']);
  });
});

describe('layoutSymmetric: seeds', () => {
  it('seed 0 is the best-scored layout and each seed a different one, wrapping at the count', () => {
    const results = [0, 1, 2, 3, -1, 2.5, NaN].map((seed) => ok(layout(anchorAndPairs, [], ZONE, seed)));
    expect(results.map((r) => r.variants)).toEqual([
      { index: 0, count: 3 },
      { index: 1, count: 3 },
      { index: 2, count: 3 },
      { index: 0, count: 3 },
      { index: 2, count: 3 },
      { index: 2, count: 3 },
      { index: 0, count: 3 },
    ]);
    expect(new Set(results.slice(0, 3).map((r) => JSON.stringify(r.placements))).size).toBe(3);
  });

  it('does not count the same picture twice', () => {
    // Two pairs of one size: "A over B" and "B over A" are the same rectangles.
    const twins = [...pair('a', 8, 10), ...pair('b', 8, 10)];
    const result = ok(layout(twins));
    const pictures = new Set<string>();
    for (let seed = 0; seed < result.variants!.count; seed++) {
      const frames = placedFrames(twins, ok(layout(twins, [], ZONE, seed)).placements);
      pictures.add(frames.map((f) => `${f.x},${f.y},${f.w},${f.h}`).sort().join(' '));
    }
    expect(pictures.size).toBe(result.variants!.count);
  });
});

describe('layoutSymmetric: falling back to Salon', () => {
  const salonFor = (items: readonly LayoutItem[], obstacles: readonly Obstacle[], zone = ZONE): LayoutResult =>
    distribute(items, obstacles, zone, salonOpts(0));

  it('four or more unmatched pieces', () => {
    const items = [inches('a', 16, 20), inches('b', 11, 14), inches('c', 12, 12), inches('d', 8, 10), ...pair('p', 5, 7)];
    const result = layout(items);
    expect(fallbackDetail(result)).toBe('4 pieces have no matching partner.');
    expect(validatePlacements(items, ok(result).placements, [], ZONE, GAP)).toEqual([]);
    const salon = ok(salonFor(items, []));
    expect(ok(result)).toEqual({ ...salon, warnings: [{ code: 'symmetric-fallback', detail: '4 pieces have no matching partner.' }] });
  });

  it('two or three unmatched pieces that are too tall to stack', () => {
    const zone = rect(0, 0, 144 * IN, 40 * IN);
    const two = [inches('a', 16, 20), inches('b', 11, 20)];
    // 20 + 2 + 20 = 42" in a 40" zone.
    expect(fallbackDetail(layout(two, [], zone))).toBe('2 pieces have no matching partner.');
    // In a taller zone the same two are a center column.
    expect(fallbackDetail(layout(two))).toBeUndefined();
    expect(axisOf(two, layout(two))).toBe(2 * 72 * IN);
    const three = [...two, inches('c', 8, 10)];
    expect(fallbackDetail(layout(three, [], zone))).toBe('3 pieces have no matching partner.');
    expect(fallbackDetail(layout(three))).toBeUndefined();
  });

  it('widths that cannot share a center line on the grid', () => {
    // An A3 print is 187 sixteenths wide; an odd width cannot be mirrored about the line an even anchor centers on.
    const items = [inches('anchor', 24, 36), item('a3-l', 187, 264), item('a3-r', 187, 264)];
    expect(fallbackDetail(layout(items))).toBe('The pieces’ widths cannot share one center line on the placement grid.');
    // On a grid of sixteenths they can.
    expect(fallbackDetail(layout(items, [], ZONE, 0, { quantum: sx(1) }))).toBeUndefined();
    expect(axisOf(items, layout(items, [], ZONE, 0, { quantum: sx(1) }))).not.toBeNull();
  });

  it('a fixture that breaks the mirror, named by the side it is on', () => {
    // A pipe from floor to ceiling. The anchor and a 16" piece either side need 60"; no clear stretch has that.
    const column = (x: number): Obstacle[] => [obstacle('pipe', rect(x * IN, 0, 2 * IN, 96 * IN), 3 * IN)];
    const zone = rect(0, 0, 80 * IN, 96 * IN);
    const items = [inches('anchor', 24, 36), ...pair('big', 16, 20)];
    expect(fallbackDetail(layout(items, column(24), zone))).toBe('A fixture on the left breaks the mirror.');
    expect(fallbackDetail(layout(items, column(54), zone))).toBe('A fixture on the right breaks the mirror.');
    expect(fallbackDetail(layout(items, column(39), zone))).toBe('A fixture in the middle breaks the mirror.');
    for (const x of [24, 54, 39]) {
      const result = ok(layout(items, column(x), zone));
      expect(validatePlacements(items, result.placements, column(x), zone, GAP)).toEqual([]);
      expect(result.placements).toEqual(ok(salonFor(items, column(x), zone)).placements);
    }
  });

  it('not enough room for the mirror, though Salon can pack the pieces', () => {
    // 30" wide: the anchor and a 16" piece either side need 60".
    const zone = rect(0, 0, 30 * IN, 96 * IN);
    const items = [inches('anchor', 24, 36), ...pair('big', 16, 20)];
    const result = layout(items, [], zone);
    expect(fallbackDetail(result)).toBe('Not enough room for a mirrored layout.');
    expect(validatePlacements(items, ok(result).placements, [], zone, GAP)).toEqual([]);
  });

  it('not enough height for the anchor at all: Salon’s failure, as it stands', () => {
    const zone = rect(0, 0, 144 * IN, 30 * IN);
    const result = layout(anchorAndPairs, [], zone);
    expect(result.ok).toBe(false);
    expect(result).toEqual(salonFor(anchorAndPairs, [], zone));
    if (!result.ok) expect(result.unplaced).toEqual(['anchor']);
  });

  it('when Salon fails too, the failure is Salon’s, with its reason and suggestion', () => {
    // Five unmatched pieces in a zone far too small for them.
    const items = [inches('a', 16, 20), inches('b', 11, 14), inches('c', 12, 12), inches('d', 8, 10), inches('e', 5, 7)];
    const zone = rect(0, 0, 20 * IN, 24 * IN);
    const result = layout(items, [], zone);
    expect(result.ok).toBe(false);
    expect(result).toEqual(salonFor(items, [], zone));
  });
});

describe('layoutSymmetric: obstacles it works around', () => {
  it('a door in mid-wall with pairs only: the door is the centerpiece and the pairs flank it at the anchor height', () => {
    const zone = rect(3 * IN, 5 * IN, 162 * IN, 88 * IN);
    const door = [obstacle('door', rect(62.5 * IN, 0, 43 * IN, 83.5 * IN), 3 * IN)];
    const items = [...pair('big', 16, 20), ...pair('mid', 11, 14)];
    const result = layout(items, door, zone);
    expect(fallbackDetail(result)).toBeUndefined();
    expect(validatePlacements(items, ok(result).placements, door, zone, GAP)).toEqual([]);
    expect(axisOf(items, result)).toBe(2 * 84 * IN);
    const frames = placedFrames(items, ok(result).placements);
    const inner = Math.min(...frames.filter((f) => f.x > 84 * IN).map((f) => f.x));
    expect(inner).toBe((62.5 + 43 + 3) * IN);
  });

  it('a sofa under the wall: mirrored about the sofa’s middle, above it', () => {
    const sofa = [obstacle('sofa', rect(40 * IN, 0, 84 * IN, 34 * IN), 3 * IN)];
    const result = layout(anchorAndPairs, sofa);
    expect(fallbackDetail(result)).toBeUndefined();
    expect(axisOf(anchorAndPairs, result)).toBe(2 * 82 * IN);
    expect(validatePlacements(anchorAndPairs, ok(result).placements, sofa, ZONE, GAP)).toEqual([]);
  });

  it('a group run: a tight zone the size of the arrangement still mirrors', () => {
    // 80" x 36" is exactly the best layout's bounding box.
    const zone = rect(20 * IN, 30 * IN, 80 * IN, 36 * IN);
    const result = layout(anchorAndPairs, [], zone, 0, { anchorY: sx(48 * IN) });
    expect(fallbackDetail(result)).toBeUndefined();
    expect(ok(result).variants).toEqual({ index: 0, count: 1 });
    expect(axisOf(anchorAndPairs, result)).toBe(2 * 60 * IN);
  });
});
