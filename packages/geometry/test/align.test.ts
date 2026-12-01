import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { alignDeltas, centerX2, centerY2, distributeDeltas, rect, sx, translate, type AlignEdge, type Rect } from '../src';

const EDGES: readonly AlignEdge[] = ['left', 'center-x', 'right', 'top', 'center-y', 'bottom'];

/** The rects with their deltas applied. */
const moved = (rects: readonly Rect[], deltas: ReadonlyArray<{ dx: number; dy: number }>): Rect[] =>
  rects.map((r, i) => translate(r, deltas[i]?.dx ?? 0, deltas[i]?.dy ?? 0));

describe('alignDeltas', () => {
  // Three rects at different places and sizes, and a target at x 100..300, y 200..260.
  const a = rect(10, 20, 40, 60);
  const b = rect(150, 300, 80, 20);
  const c = rect(400, 90, 30, 30);
  const to = rect(100, 200, 200, 60);

  it('aligns each edge with the same edge of the target, moving one axis only', () => {
    expect(alignDeltas([a, b, c], 'left', to)).toEqual([{ dx: 90, dy: 0 }, { dx: -50, dy: 0 }, { dx: -300, dy: 0 }]);
    expect(moved([a, b, c], alignDeltas([a, b, c], 'right', to)).map((r) => r.x + r.w)).toEqual([300, 300, 300]);
    expect(moved([a, b, c], alignDeltas([a, b, c], 'bottom', to)).map((r) => r.y)).toEqual([200, 200, 200]);
    expect(moved([a, b, c], alignDeltas([a, b, c], 'top', to)).map((r) => r.y + r.h)).toEqual([260, 260, 260]);
    for (const edge of ['left', 'right', 'center-x'] as const) expect(alignDeltas([a, b, c], edge, to).every((d) => d.dy === 0)).toBe(true);
    for (const edge of ['top', 'bottom', 'center-y'] as const) expect(alignDeltas([a, b, c], edge, to).every((d) => d.dx === 0)).toBe(true);
  });

  it('aligns centers exactly when the sizes allow it', () => {
    // The target's center is (200, 230). All three have even sizes against an even target.
    const out = moved([a, b, c], alignDeltas([a, b, c], 'center-x', to));
    expect(out.map(centerX2)).toEqual([400, 400, 400]);
    expect(moved([a, b, c], alignDeltas([a, b, c], 'center-y', to)).map(centerY2)).toEqual([460, 460, 460]);
  });

  it('puts a rect that cannot be centered exactly half a unit to the left or below (A-1)', () => {
    // 41 wide against a 200-wide target: the exact corner is 179.5.
    const odd = rect(0, 0, 41, 33);
    const [dx] = alignDeltas([odd], 'center-x', to);
    expect(dx).toEqual({ dx: 179, dy: 0 });
    expect(centerX2(translate(odd, 179, 0))).toBe(399); // half a unit left of 400
    const [dy] = alignDeltas([odd], 'center-y', to);
    expect(dy).toEqual({ dx: 0, dy: 213 }); // exact 213.5
    expect(centerY2(translate(odd, 0, 213))).toBe(459);
  });

  it('rounds a center to the quantum grid, towards the left and the bottom', () => {
    // 42 wide: the exact corner is 179, which is off the 1/8" grid. It goes to 178, not 180.
    expect(alignDeltas([rect(0, 0, 42, 30)], 'center-x', to, sx(2))).toEqual([{ dx: 178, dy: 0 }]);
    // 44 wide: exact 178, on the grid.
    expect(alignDeltas([rect(0, 0, 44, 30)], 'center-x', to, sx(2))).toEqual([{ dx: 178, dy: 0 }]);
    // 34 high: exact bottom 213 → 212.
    expect(alignDeltas([rect(0, 0, 44, 34)], 'center-y', to, sx(2))).toEqual([{ dx: 0, dy: 212 }]);
    // Negative coordinates round the same way: exact -20.5 → -22.
    expect(alignDeltas([rect(0, 0, 41, 30)], 'center-x', rect(-100, 0, 200, 10), sx(2))).toEqual([{ dx: -22, dy: 0 }]);
  });

  it('leaves edges exact whatever the quantum: an edge goes where the target’s is', () => {
    const offGrid = rect(101, 201, 55, 33);
    expect(alignDeltas([a], 'left', offGrid, sx(2))).toEqual([{ dx: 91, dy: 0 }]);
    expect(alignDeltas([a], 'top', offGrid, sx(2))).toEqual([{ dx: 0, dy: 154 }]);
  });

  it('gives no deltas for no rects, and zero for a rect already there', () => {
    expect(alignDeltas([], 'left', to)).toEqual([]);
    expect(alignDeltas([to], 'center-x', to)).toEqual([{ dx: 0, dy: 0 }]);
  });

  const anyRect = fc
    .record({ x: fc.integer({ min: -500, max: 3000 }), y: fc.integer({ min: -500, max: 2000 }), w: fc.integer({ min: 1, max: 600 }), h: fc.integer({ min: 1, max: 600 }) })
    .map((r) => rect(r.x, r.y, r.w, r.h));

  it('property: is idempotent, and a center lands within one quantum left of or below the target’s', () => {
    fc.assert(
      fc.property(fc.array(anyRect, { maxLength: 8 }), anyRect, fc.constantFrom(...EDGES), fc.constantFrom(1, 2, 4), (rects, to, edge, q) => {
        const once = moved(rects, alignDeltas(rects, edge, to, sx(q)));
        const twice = alignDeltas(once, edge, to, sx(q));
        expect(twice.every((d) => d.dx === 0 && d.dy === 0)).toBe(true);
        for (const r of once) {
          if (edge === 'left') expect(r.x).toBe(to.x);
          if (edge === 'right') expect(r.x + r.w).toBe(to.x + to.w);
          if (edge === 'bottom') expect(r.y).toBe(to.y);
          if (edge === 'top') expect(r.y + r.h).toBe(to.y + to.h);
          if (edge === 'center-x') {
            const off = centerX2(to) - centerX2(r);
            expect(off).toBeGreaterThanOrEqual(0);
            expect(off).toBeLessThan(2 * q);
            expect(Math.abs(r.x % q)).toBe(0);
          }
          if (edge === 'center-y') {
            const off = centerY2(to) - centerY2(r);
            expect(off).toBeGreaterThanOrEqual(0);
            expect(off).toBeLessThan(2 * q);
            expect(Math.abs(r.y % q)).toBe(0);
          }
        }
      }),
    );
  });
});

describe('distributeDeltas: gaps', () => {
  /** The edge-to-edge gaps between consecutive rects, in order of leading edge. */
  const gapsOf = (rects: readonly Rect[], axis: 'x' | 'y'): number[] => {
    const pos = (r: Rect): number => (axis === 'x' ? r.x : r.y);
    const size = (r: Rect): number => (axis === 'x' ? r.w : r.h);
    const sorted = [...rects].sort((p, q) => pos(p) - pos(q));
    return sorted.slice(1).map((r, i) => pos(r) - (pos(sorted[i] as Rect) + size(sorted[i] as Rect)));
  };

  it('makes the gaps equal and leaves the outer two alone', () => {
    // 0..40, 50..90, 200..240: 160 of space less the middle one's 40 is 120, so 60 and 60.
    const rects = [rect(0, 0, 40, 40), rect(50, 10, 40, 40), rect(200, 20, 40, 40)];
    expect(distributeDeltas(rects, 'x', 'gaps')).toEqual([{ dx: 0, dy: 0 }, { dx: 50, dy: 0 }, { dx: 0, dy: 0 }]);
    expect(gapsOf(moved(rects, distributeDeltas(rects, 'x', 'gaps')), 'x')).toEqual([60, 60]);
  });

  it('works on y the same way, and takes the rects in any order', () => {
    const rects = [rect(0, 300, 30, 50), rect(0, 0, 30, 20), rect(0, 40, 30, 100), rect(0, 200, 30, 10)];
    const deltas = distributeDeltas(rects, 'y', 'gaps');
    expect(deltas.every((d) => d.dx === 0)).toBe(true);
    // Bottom edges in order: 0 (20 high), 40 (100), 200 (10), 300. Space 280 - 110 = 170 over 3 gaps.
    const out = moved(rects, deltas);
    expect(gapsOf(out, 'y')).toEqual([57, 57, 56]);
    expect(deltas[1]).toEqual({ dx: 0, dy: 0 });
    expect(deltas[0]).toEqual({ dx: 0, dy: 0 });
  });

  it('hands out what does not divide one quantum at a time from the start', () => {
    // Four rects 20 wide: 180 between the outer two, less the inner 40, is 140 over 3 gaps.
    const rects = [rect(0, 0, 20, 20), rect(30, 0, 20, 20), rect(60, 0, 20, 20), rect(200, 0, 20, 20)];
    // On a grid of 2: 48, 46, 46.
    expect(gapsOf(moved(rects, distributeDeltas(rects, 'x', 'gaps', sx(2))), 'x')).toEqual([48, 46, 46]);
    // On whole units: 47, 47, 46.
    expect(gapsOf(moved(rects, distributeDeltas(rects, 'x', 'gaps')), 'x')).toEqual([47, 47, 46]);
    // On a grid of 8 the rects themselves (20 wide) are not whole steps, so each gap is 4 more
    // than a whole number of steps, which is what puts the next rect back on the grid.
    const coarse = moved(rects, distributeDeltas(rects, 'x', 'gaps', sx(8)));
    expect(gapsOf(coarse, 'x')).toEqual([52, 44, 44]);
    expect(coarse.map((r) => r.x)).toEqual([0, 72, 136, 200]);
  });

  it('keeps moved rects on the first rect’s grid', () => {
    const rects = [rect(4, 0, 20, 20), rect(30, 0, 22, 20), rect(60, 0, 18, 20), rect(201, 0, 20, 20)];
    const out = moved(rects, distributeDeltas(rects, 'x', 'gaps', sx(2)));
    expect(out.slice(1, 3).map((r) => r.x % 2)).toEqual([0, 0]);
    // The last one is off the grid by one, and the last gap takes that.
    const gaps = gapsOf(out, 'x');
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(2);
    expect(gaps.reduce((s, g) => s + g, 0)).toBe(201 - 24 - 40);
  });

  it('computes equal negative gaps when the rects do not fit between the outer two', () => {
    // 0..100, 20..120, 60..160: the middle one's 100 does not fit in the -40 between the others.
    const rects = [rect(0, 0, 100, 10), rect(20, 0, 100, 10), rect(60, 0, 100, 10)];
    const out = moved(rects, distributeDeltas(rects, 'x', 'gaps'));
    expect(gapsOf(out, 'x')).toEqual([-70, -70]);
    expect(out.map((r) => r.x)).toEqual([0, 30, 60]);
  });

  it('breaks ties in leading edge by the order given', () => {
    const rects = [rect(0, 0, 10, 10), rect(0, 0, 30, 10), rect(100, 0, 10, 10)];
    // The first given is the outer one; the second moves.
    expect(distributeDeltas(rects, 'x', 'gaps')).toEqual([{ dx: 0, dy: 0 }, { dx: 40, dy: 0 }, { dx: 0, dy: 0 }]);
  });

  it('moves nothing with fewer than three rects', () => {
    expect(distributeDeltas([], 'x', 'gaps')).toEqual([]);
    expect(distributeDeltas([rect(0, 0, 10, 10)], 'x', 'gaps')).toEqual([{ dx: 0, dy: 0 }]);
    expect(distributeDeltas([rect(0, 0, 10, 10), rect(50, 0, 10, 10)], 'y', 'centers')).toEqual([{ dx: 0, dy: 0 }, { dx: 0, dy: 0 }]);
  });

  it('is settled after one pass', () => {
    const rects = [rect(0, 0, 20, 20), rect(30, 0, 34, 20), rect(60, 0, 20, 20), rect(200, 0, 20, 20)];
    const out = moved(rects, distributeDeltas(rects, 'x', 'gaps', sx(2)));
    expect(distributeDeltas(out, 'x', 'gaps', sx(2)).every((d) => d.dx === 0 && d.dy === 0)).toBe(true);
  });
});

describe('distributeDeltas: centers', () => {
  /** Twice the spacing between consecutive centers, in order of center. */
  const spacings2 = (rects: readonly Rect[], axis: 'x' | 'y'): number[] => {
    const c2 = (r: Rect): number => (axis === 'x' ? centerX2(r) : centerY2(r));
    const sorted = rects.map(c2).sort((p, q) => p - q);
    return sorted.slice(1).map((c, i) => c - (sorted[i] as number));
  };

  it('spaces the centers equally and leaves the outer two alone', () => {
    // Centers at 20, 60 and 220; the middle goes to 120.
    const rects = [rect(0, 0, 40, 40), rect(50, 0, 20, 40), rect(200, 0, 40, 40)];
    expect(distributeDeltas(rects, 'x', 'centers')).toEqual([{ dx: 0, dy: 0 }, { dx: 60, dy: 0 }, { dx: 0, dy: 0 }]);
    expect(spacings2(moved(rects, distributeDeltas(rects, 'x', 'centers')), 'x')).toEqual([200, 200]);
  });

  it('orders by center, not by leading edge', () => {
    // The wide one starts first but its center (150) is the last.
    const rects = [rect(0, 0, 300, 10), rect(10, 0, 20, 10), rect(40, 0, 20, 10)];
    const deltas = distributeDeltas(rects, 'x', 'centers');
    expect(deltas[0]).toEqual({ dx: 0, dy: 0 });
    expect(deltas[1]).toEqual({ dx: 0, dy: 0 });
    // Centers 20 and 150: the middle one goes to 85.
    expect(deltas[2]).toEqual({ dx: 35, dy: 0 });
  });

  it('hands out what does not divide one quantum at a time from the start', () => {
    // Four equal rects with centers 10 and 210 at the ends: 200 over 3 on a grid of 2 is 68, 66, 66.
    const rects = [rect(0, 0, 20, 20), rect(30, 0, 20, 20), rect(60, 0, 20, 20), rect(200, 0, 20, 20)];
    expect(spacings2(moved(rects, distributeDeltas(rects, 'x', 'centers', sx(2))), 'x').map((s) => s / 2)).toEqual([68, 66, 66]);
    expect(spacings2(moved(rects, distributeDeltas(rects, 'x', 'centers')), 'x').map((s) => s / 2)).toEqual([67, 67, 66]);
  });

  it('keeps mixed sizes on the grid with spacings within one quantum of each other', () => {
    const rects = [rect(0, 0, 20, 20), rect(30, 0, 26, 20), rect(60, 0, 14, 20), rect(90, 0, 22, 20), rect(300, 0, 20, 20)];
    const out = moved(rects, distributeDeltas(rects, 'x', 'centers', sx(2)));
    expect(out.map((r) => r.x % 2)).toEqual([0, 0, 0, 0, 0]);
    const s = spacings2(out, 'x');
    expect(Math.max(...s) - Math.min(...s)).toBeLessThanOrEqual(4);
    expect([out[0]?.x, out[4]?.x]).toEqual([0, 300]);
  });

  it('works on y', () => {
    const rects = [rect(0, 0, 10, 40), rect(0, 50, 10, 20), rect(0, 200, 10, 40)];
    expect(distributeDeltas(rects, 'y', 'centers')).toEqual([{ dx: 0, dy: 0 }, { dx: 0, dy: 60 }, { dx: 0, dy: 0 }]);
  });
});

describe('distributeDeltas: properties', () => {
  const anyRect = fc
    .record({ x: fc.integer({ min: -300, max: 2500 }), y: fc.integer({ min: -300, max: 1800 }), w: fc.integer({ min: 1, max: 500 }), h: fc.integer({ min: 1, max: 500 }) })
    .map((r) => rect(r.x, r.y, r.w, r.h));
  const rects = fc.array(anyRect, { minLength: 3, maxLength: 9 });
  const axis = fc.constantFrom<'x' | 'y'>('x', 'y');
  const quantum = fc.constantFrom(1, 2, 4);

  const pos = (r: Rect, a: 'x' | 'y'): number => (a === 'x' ? r.x : r.y);
  const size = (r: Rect, a: 'x' | 'y'): number => (a === 'x' ? r.w : r.h);
  /** Indices in the order the function takes the rects. */
  const ranked = (list: readonly Rect[], key: (r: Rect) => number): number[] =>
    list.map((_, i) => i).sort((p, q) => key(list[p] as Rect) - key(list[q] as Rect) || p - q);

  it('gaps: the gaps differ by at most one quantum, and the outer rects and the other axis do not move', () => {
    fc.assert(
      fc.property(rects, axis, quantum, (list, a, q) => {
        const deltas = distributeDeltas(list, a, 'gaps', sx(q));
        const order = ranked(list, (r) => pos(r, a));
        const out = moved(list, deltas);
        const first = order[0] as number;
        const last = order[order.length - 1] as number;
        expect(deltas[first]).toEqual({ dx: 0, dy: 0 });
        expect(deltas[last]).toEqual({ dx: 0, dy: 0 });
        expect(deltas.every((d) => (a === 'x' ? d.dy === 0 : d.dx === 0))).toBe(true);
        const gaps = order.slice(1).map((i, k) => {
          const before = out[order[k] as number] as Rect;
          return pos(out[i] as Rect, a) - (pos(before, a) + size(before, a));
        });
        expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(q);
        // Every rect that was placed is on the first one's grid.
        for (const i of order.slice(1, -1)) expect(Math.abs((pos(out[i] as Rect, a) - pos(list[first] as Rect, a)) % q)).toBe(0);
      }),
    );
  });

  it('centers: the center spacings differ by at most one quantum, and the outer rects do not move', () => {
    fc.assert(
      fc.property(rects, axis, quantum, (list, a, q) => {
        const c2 = (r: Rect): number => 2 * pos(r, a) + size(r, a);
        const deltas = distributeDeltas(list, a, 'centers', sx(q));
        const order = ranked(list, c2);
        const out = moved(list, deltas);
        const first = order[0] as number;
        expect(deltas[first]).toEqual({ dx: 0, dy: 0 });
        expect(deltas[order[order.length - 1] as number]).toEqual({ dx: 0, dy: 0 });
        expect(deltas.every((d) => (a === 'x' ? d.dy === 0 : d.dx === 0))).toBe(true);
        // Doubled spacings, so one quantum is `2 * q`.
        const spacings = order.slice(1).map((i, k) => c2(out[i] as Rect) - c2(out[order[k] as number] as Rect));
        expect(Math.max(...spacings) - Math.min(...spacings)).toBeLessThanOrEqual(2 * q);
        for (const i of order.slice(1, -1)) expect(Math.abs((pos(out[i] as Rect, a) - pos(list[first] as Rect, a)) % q)).toBe(0);
      }),
    );
  });

  it('rects on the grid stay on the grid', () => {
    fc.assert(
      fc.property(rects, axis, fc.constantFrom<'gaps' | 'centers'>('gaps', 'centers'), (list, a, by) => {
        const onGrid = list.map((r) => rect(r.x * 2, r.y * 2, r.w * 2, r.h * 2));
        const out = moved(onGrid, distributeDeltas(onGrid, a, by, sx(2)));
        expect(out.every((r) => r.x % 2 === 0 && r.y % 2 === 0)).toBe(true);
      }),
    );
  });
});
