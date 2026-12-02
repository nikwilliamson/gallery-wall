import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { buildSnapIndex, gapReadouts, guidesAt, rect, separation, snapEdges, snapLines, snapMove, sx, translate, type Rect, type SnapGuide } from '../src';

// Everything here is in sixteenths. The wall is 144" x 96".
const wall = rect(0, 0, 2304, 1536);
const GAP = sx(32);
const T = sx(6);

type Box = { id: string; rect: Rect };
const box = (id: string, x: number, y: number, w: number, h: number): Box => ({ id, rect: rect(x, y, w, h) });

function index(neighbors: Box[], extra: { fixtures?: Box[]; layoutArea?: Rect | null; centerlineHeight?: number; minGap?: number } = {}) {
  return buildSnapIndex({
    neighbors,
    fixtures: extra.fixtures ?? [],
    wall,
    layoutArea: extra.layoutArea ?? null,
    centerlineHeight: sx(extra.centerlineHeight ?? 912),
    minGap: sx(extra.minGap ?? GAP),
  });
}

/** Neighbor A: x 400..560, y 400..600. */
const A = box('a', 400, 400, 160, 200);

const guideOf = (guides: SnapGuide[], kind: SnapGuide['kind'], axis: 'x' | 'y') => guides.filter((g) => g.kind === kind && g.axis === axis);

describe('buildSnapIndex', () => {
  it('lists edges, centers and gap lines for a neighbor, edges for a fixture, and the wall lines', () => {
    const lines = snapLines(index([A], { fixtures: [box('switch', 1000, 700, 48, 80)] }));
    const x = lines.filter((l) => l.axis === 'x').map((l) => `${l.kind}@${l.pos2 / 2}${l.sourceId === undefined ? '' : `:${l.sourceId}`}`);
    expect(x).toEqual([
      'gap@368:a', // left edge - minGap
      'edge@400:a',
      'center@480:a',
      'edge@560:a',
      'gap@592:a', // right edge + minGap
      'fixture-edge@1000:switch',
      'fixture-edge@1048:switch',
      'wall-center@1152',
    ]);
    const y = lines.filter((l) => l.axis === 'y').map((l) => `${l.kind}@${l.pos2 / 2}`);
    expect(y).toEqual(['gap@368', 'edge@400', 'center@500', 'edge@600', 'gap@632', 'fixture-edge@700', 'fixture-edge@780', 'centerline@912']);
  });

  it('adds the layout area’s edges and centers, and no gap lines at minGap 0', () => {
    const lines = snapLines(index([A], { layoutArea: rect(48, 128, 2208, 1360), minGap: 0 }));
    expect(lines.filter((l) => l.kind === 'gap')).toEqual([]);
    expect(lines.filter((l) => l.kind === 'area-edge').map((l) => `${l.axis}${l.pos2 / 2}`)).toEqual(['x48', 'x2256', 'y128', 'y1488']);
    expect(lines.filter((l) => l.kind === 'area-center').map((l) => `${l.axis}${l.pos2 / 2}`)).toEqual(['x1152', 'y808']);
  });

  it('adds each area given its edges and center, named by its id, and a box snaps to them', () => {
    const idx = buildSnapIndex({ neighbors: [], fixtures: [], areas: [box('area-1', 200, 300, 400, 200)], wall, layoutArea: null, centerlineHeight: sx(912), minGap: GAP });
    const lines = snapLines(idx).filter((l) => l.kind === 'area-edge' || l.kind === 'area-center');
    expect(lines.map((l) => `${l.kind}:${l.axis}${l.pos2 / 2}:${l.sourceId ?? ''}`)).toEqual([
      'area-edge:x200:area-1',
      'area-center:x400:area-1',
      'area-edge:x600:area-1',
      'area-edge:y300:area-1',
      'area-center:y400:area-1',
      'area-edge:y500:area-1',
    ]);
    // A box whose left edge is 4 short of the area's left edge goes onto it.
    const moved = snapMove(rect(196, 1000, 100, 100), idx, T, sx(2));
    expect(moved.dx).toBe(4);
    expect(guideOf(moved.guides, 'area-edge', 'x')).toHaveLength(1);
  });
});

describe('snapMove: edges', () => {
  it('snaps exactly to a neighbor’s left edge within the threshold and returns that guide', () => {
    const moving = rect(404, 700, 100, 100);
    const out = snapMove(moving, index([A]), T);
    expect(out).toEqual({ dx: -4, dy: 0, guides: [{ axis: 'x', pos2: 800, kind: 'edge', from: 400, to: 800 }] });
  });

  it('does not snap outside the threshold', () => {
    expect(snapMove(rect(408, 700, 100, 100), index([A]), T)).toEqual({ dx: 0, dy: 0, guides: [] });
    // Exactly at the threshold still snaps.
    expect(snapMove(rect(406, 700, 100, 100), index([A]), T).dx).toBe(-6);
  });

  it('snaps either edge of the box to either edge of the neighbor', () => {
    // Right edge of the box to the neighbor's right edge, and its top to the neighbor's bottom.
    const out = snapMove(rect(462, 298, 100, 100), index([A], { minGap: 0 }), T);
    expect(out.dx).toBe(-2);
    expect(out.dy).toBe(2);
    expect(guideOf(out.guides, 'edge', 'x')).toEqual([{ axis: 'x', pos2: 1120, kind: 'edge', from: 300, to: 600 }]);
    expect(guideOf(out.guides, 'edge', 'y')).toEqual([{ axis: 'y', pos2: 800, kind: 'edge', from: 400, to: 560 }]);
  });

  it('takes the nearer of two candidates in range', () => {
    const B = box('b', 406, 1000, 160, 200);
    expect(snapMove(rect(404, 700, 100, 100), index([A, B]), T).dx).toBe(2);
    expect(snapMove(rect(402, 700, 100, 100), index([A, B]), T).dx).toBe(-2);
  });

  it('snaps to fixture edges, but not to a fixture’s center or a gap from it', () => {
    const fixtures = [box('switch', 1000, 700, 48, 80)];
    const idx = index([], { fixtures });
    const out = snapMove(rect(1050, 300, 100, 100), idx, T);
    expect(out.dx).toBe(-2);
    expect(out.guides).toEqual([{ axis: 'x', pos2: 2096, kind: 'fixture-edge', from: 300, to: 780 }]);
    // Centered on the switch (x center 1024), 2 off: nothing pulls.
    expect(snapMove(rect(976, 300, 100, 100), idx, T).dx).toBe(0);
    // minGap right of the switch, 2 off, level with it: nothing pulls.
    expect(snapMove(rect(1082, 700, 100, 80), idx, T).dx).toBe(0);
  });

  it('snaps to the layout area’s edges and center', () => {
    const idx = index([], { layoutArea: rect(48, 128, 2208, 1360) });
    const out = snapMove(rect(50, 130, 100, 100), idx, T);
    expect(out).toMatchObject({ dx: -2, dy: -2 });
    expect(out.guides.map((g) => g.kind)).toEqual(['area-edge', 'area-edge']);
    expect(snapMove(rect(700, 760, 100, 100), idx, T).guides).toEqual([{ axis: 'y', pos2: 1616, kind: 'area-center', from: 48, to: 2256 }]);
  });
});

describe('snapMove: centers', () => {
  it('snaps the box’s center to a neighbor’s center, never its edge to it', () => {
    // A's center is x 480. A 100-wide box centered there has its left edge at 430.
    const out = snapMove(rect(434, 700, 100, 100), index([A]), T);
    expect(out.dx).toBe(-4);
    expect(out.guides).toEqual([{ axis: 'x', pos2: 960, kind: 'center', from: 400, to: 800 }]);
    // Left edge 2 from A's center line: no snap.
    expect(snapMove(rect(482, 700, 60, 100), index([A]), sx(1)).dx).toBe(0);
  });

  it('snaps to the wall’s vertical center line and to the centerline height', () => {
    const out = snapMove(rect(1098, 866, 100, 100), index([]), T);
    expect(out).toEqual({
      dx: 4,
      dy: -4,
      guides: [
        { axis: 'x', pos2: 2304, kind: 'wall-center', from: 0, to: 1536 },
        { axis: 'y', pos2: 1824, kind: 'centerline', from: 0, to: 2304 },
      ],
    });
  });

  it('does not snap an edge to the centerline height', () => {
    expect(snapMove(rect(300, 914, 100, 100), index([]), T).dy).toBe(0);
  });
});

describe('snapMove: the standard gap', () => {
  it('sticks at neighbor edge + minGap on all four sides', () => {
    const idx = index([A]);
    // Right of A: left edge to 560 + 32.
    const right = snapMove(rect(596, 450, 100, 100), idx, T);
    expect(right.dx).toBe(-4);
    expect(guideOf(right.guides, 'gap', 'x')).toEqual([{ axis: 'x', pos2: 1184, kind: 'gap', from: 450, to: 550, sourceId: 'a', edge: 560 }]);
    // Left of A: right edge to 400 - 32.
    const left = snapMove(rect(264, 450, 100, 100), idx, T);
    expect(left.dx).toBe(4);
    expect(guideOf(left.guides, 'gap', 'x')).toEqual([{ axis: 'x', pos2: 736, kind: 'gap', from: 450, to: 550, sourceId: 'a', edge: 400 }]);
    // Above A: bottom edge to 600 + 32. The box only partly overlaps A across.
    const above = snapMove(rect(500, 636, 100, 100), idx, T);
    expect(above.dy).toBe(-4);
    expect(guideOf(above.guides, 'gap', 'y')).toEqual([{ axis: 'y', pos2: 1264, kind: 'gap', from: 500, to: 560, sourceId: 'a', edge: 600 }]);
    // Below A: top edge to 400 - 32.
    const below = snapMove(rect(450, 262, 100, 100), idx, T);
    expect(below.dy).toBe(6);
    expect(guideOf(below.guides, 'gap', 'y')).toEqual([{ axis: 'y', pos2: 736, kind: 'gap', from: 450, to: 550, sourceId: 'a', edge: 400 }]);
    // Each lands exactly minGap away.
    expect(separation(translate(rect(596, 450, 100, 100), right.dx, 0), A.rect)).toBe(GAP);
    expect(separation(translate(rect(450, 262, 100, 100), 0, below.dy), A.rect)).toBe(GAP);
  });

  it('matches only the facing edge', () => {
    // The box's RIGHT edge is 2 from A's right edge + gap (592): not a gap, so nothing pulls.
    expect(snapMove(rect(494, 450, 100, 100), index([A]), sx(1)).dx).toBe(0);
    // Its LEFT edge is 2 from A's left edge - gap (368): likewise.
    expect(snapMove(rect(370, 450, 300, 100), index([A]), sx(1)).dx).toBe(0);
  });

  it('is not applied when the boxes do not overlap on the other axis', () => {
    // 4 from the gap line, but wholly above A.
    expect(snapMove(rect(596, 700, 100, 100), index([A]), T)).toEqual({ dx: 0, dy: 0, guides: [] });
    // Touching corners is not an overlap.
    expect(snapMove(rect(596, 600, 100, 100), index([A], { minGap: 34 }), sx(1)).dx).toBe(0);
  });

  it('drops a gap that the other axis’s snap takes out of overlap', () => {
    // The box overlaps A by 2 down the wall, and B's bottom edge pulls it up by exactly 2.
    const B = box('b', 1500, 600, 100, 100);
    const out = snapMove(rect(596, 598, 100, 100), index([A, B], { minGap: 34 }), T);
    expect(out.dy).toBe(2);
    expect(out.dx).toBe(0);
    expect(guideOf(out.guides, 'gap', 'x')).toEqual([]);
  });

  it('drops both gaps when each depended on the other', () => {
    // On a 1/4" grid. A's gap pulls the box right by 4, which is what makes it overlap C;
    // C's gap pulls it up by 4, which takes it out of A's span. Neither holds without the
    // other. (A's top edge and C's left edge are off this grid by 2, so they are skipped.)
    const a = box('a', 0, 2, 100, 100);
    const c = box('c', 230, 236, 100, 100);
    const moving = rect(128, 100, 100, 100);
    expect(snapMove(moving, index([a, c]), T, sx(4))).toEqual({ dx: 0, dy: 0, guides: [] });
    // With C far enough left to overlap anyway, its gap survives and only A's is dropped.
    const c2 = box('c', 200, 236, 100, 100);
    const out = snapMove(moving, index([a, c2]), T, sx(4));
    expect(out).toMatchObject({ dx: 0, dy: 4 });
    expect(out.guides.map((g) => `${g.kind}:${g.sourceId}`)).toEqual(['gap:c']);
  });
});

describe('snapMove: ties', () => {
  // A 100-wide box at x 1100 has its center 2 left of the wall's center line (1152).
  const moving = rect(1100, 300, 100, 100);

  it('prefers an edge over a center at the same distance', () => {
    expect(snapMove(moving, index([]), T).dx).toBe(2);
    const edge = box('d', 1048, 1200, 50, 50); // right edge at 1098
    expect(snapMove(moving, index([edge], { minGap: 0 }), T).dx).toBe(-2);
  });

  it('prefers a gap over a center, and an edge over a gap', () => {
    const gap = box('e', 966, 300, 100, 100); // right edge 1066, + gap = 1098
    expect(snapMove(moving, index([gap]), T).dx).toBe(-2);
    const edge = box('d', 1102, 1200, 500, 50); // left edge at 1102
    expect(snapMove(moving, index([gap, edge]), T).dx).toBe(2);
  });

  it('then prefers the source nearer on the other axis, then the lower id', () => {
    const near = box('z', 398, 900, 60, 60); // left edge 398, 100 above the box
    const far = box('b', 402, 1100, 60, 60); // left edge 402, 300 above
    const box400 = rect(400, 700, 100, 100);
    expect(snapMove(box400, index([near, far], { minGap: 0 }), T).dx).toBe(-2);
    const level = box('b', 402, 900, 60, 60);
    expect(snapMove(box400, index([near, level], { minGap: 0 }), T).dx).toBe(2);
    expect(snapMove(box400, index([level, near], { minGap: 0 }), T).dx).toBe(2);
  });

  it('prefers the lower line when everything else is equal', () => {
    // The area's center line is at 1150 and the wall's at 1152; the box's center is at 1151.
    const idx = index([], { layoutArea: rect(50, 128, 2200, 1360) });
    const out = snapMove(rect(1101, 300, 100, 100), idx, T, sx(1));
    expect(out.dx).toBe(-1);
    expect(out.guides.map((g) => g.kind)).toEqual(['area-center']);
  });
});

describe('snapMove: several guides at once', () => {
  it('merges two neighbors on one line into a guide that reaches both', () => {
    const B = box('b', 400, 1000, 80, 80);
    const out = snapMove(rect(404, 700, 100, 100), index([A, B]), T);
    expect(out.dx).toBe(-4);
    expect(out.guides).toEqual([{ axis: 'x', pos2: 800, kind: 'edge', from: 400, to: 1080 }]);
  });

  it('reports every line the snapped box sits on, on both axes', () => {
    // Same width as A and directly above it at the gap: both edges, the center and the gap line.
    const out = snapMove(rect(402, 634, 160, 100), index([A]), T);
    expect(out).toMatchObject({ dx: -2, dy: -2 });
    expect(out.guides.map((g) => `${g.axis}:${g.kind}@${g.pos2 / 2}`)).toEqual(['x:edge@400', 'x:center@480', 'x:edge@560', 'y:gap@632']);
  });

  it('guidesAt reports the lines of a box at rest', () => {
    expect(guidesAt(rect(400, 700, 100, 100), index([A]))).toEqual([{ axis: 'x', pos2: 800, kind: 'edge', from: 400, to: 800 }]);
    expect(guidesAt(rect(310, 700, 100, 100), index([A]))).toEqual([]);
  });
});

describe('snapMove: the grid', () => {
  it('leaves a snapped box on the quantum grid', () => {
    const out = snapMove(rect(404, 700, 100, 100), index([A]), T, sx(4));
    expect((404 + out.dx) % 4).toBe(0);
    expect(out.dx).toBe(-4);
  });

  it('uses an off-grid line when rounding leaves it within one unit, without claiming a guide', () => {
    const odd = box('odd', 401, 400, 160, 200);
    // 401 is off the 1/8" grid: the box stops at 402, the grid position nearer to where it was.
    const out = snapMove(rect(404, 700, 100, 100), index([odd], { minGap: 0 }), T);
    expect(out).toEqual({ dx: -2, dy: 0, guides: [] });
    expect(snapMove(rect(398, 700, 100, 100), index([odd], { minGap: 0 }), T).dx).toBe(2);
    // On a 1/16" grid it is exact.
    expect(snapMove(rect(404, 700, 100, 100), index([odd], { minGap: 0 }), T, sx(1)).guides).toHaveLength(1);
    // On a 1/4" grid 401 rounds to 400, one unit off: used.
    expect(snapMove(rect(404, 700, 100, 100), index([odd], { minGap: 0 }), T, sx(4)).dx).toBe(-4);
  });

  it('skips a line that rounding would leave more than one unit away', () => {
    const off = box('off', 402, 400, 160, 200);
    expect(snapMove(rect(404, 700, 100, 100), index([off], { minGap: 0 }), sx(3), sx(4))).toEqual({ dx: 0, dy: 0, guides: [] });
  });

  it('prefers an exact line over a rounded one at the same distance', () => {
    const odd = box('odd', 397, 900, 30, 60); // off-grid left edge, 3 left of the box
    const even = box('even', 370, 900, 36, 60); // right edge at 406, 3 right of an odd box
    expect(snapMove(rect(400, 700, 100, 100), index([odd], { minGap: 0 }), T).dx).toBe(-2);
    const out = snapMove(rect(403, 700, 100, 100), index([box('odd', 400, 900, 30, 60), even], { minGap: 0 }), T, sx(1));
    expect([-3, 3]).toContain(out.dx);
    expect(out.guides).toHaveLength(1);
  });

  it('rounds an off-grid gap away from the neighbor, so it is never under minGap', () => {
    const odd = box('odd', 401, 400, 160, 200); // right edge 561, gap line 593; left edge 401, gap line 369
    const idx = index([odd]);
    for (const x of [590, 592, 594, 596]) {
      const moved = translate(rect(x, 450, 100, 100), snapMove(rect(x, 450, 100, 100), idx, T).dx, 0);
      expect(moved.x).toBe(594);
      expect(separation(moved, odd.rect)).toBe(33);
    }
    const leftOf = translate(rect(270, 450, 100, 100), snapMove(rect(270, 450, 100, 100), idx, T).dx, 0);
    expect(leftOf.x).toBe(268);
    expect(separation(leftOf, odd.rect)).toBe(33);
  });

  it('centers an odd-sized box to within 1/32" and shows the guide (A-1)', () => {
    // 101 wide: centered on x 1152 would put the left edge at 1101.5.
    const out = snapMove(rect(1098, 300, 101, 100), index([]), T);
    expect(out.dx).toBe(4);
    expect(out.guides).toEqual([{ axis: 'x', pos2: 2304, kind: 'wall-center', from: 0, to: 1536 }]);
    // On a 1/16" grid it stays half a unit off too: 1101 or 1102, whichever is nearer.
    expect(snapMove(rect(1099, 300, 101, 100), index([]), T, sx(1)).dx).toBe(2);
    expect(snapMove(rect(1104, 300, 101, 100), index([]), T, sx(1)).dx).toBe(-2);
    expect(snapMove(rect(1104, 300, 101, 100), index([]), T, sx(1)).guides).toHaveLength(1);
  });

  it('leaves an axis with nothing in range where it was', () => {
    expect(snapMove(rect(405, 701, 100, 100), index([A]), sx(1)).dy).toBe(0);
  });
});

describe('snapMove: determinism', () => {
  const neighbors = [A, box('b', 700, 420, 120, 160), box('c', 404, 900, 96, 96), box('d', 1000, 380, 200, 240)];
  const fixtures = [box('switch', 900, 700, 48, 80), box('door', 1800, 0, 608, 1328)];

  it('gives the same answer for the same input, whatever order the neighbors come in', () => {
    const forward = index(neighbors, { fixtures, layoutArea: rect(48, 128, 2208, 1360) });
    const backward = index([...neighbors].reverse(), { fixtures: [...fixtures].reverse(), layoutArea: rect(48, 128, 2208, 1360) });
    expect(snapLines(backward)).toEqual(snapLines(forward));
    for (let x = 300; x < 1300; x += 14) {
      for (const y of [300, 398, 636, 866]) {
        const moving = rect(x, y, 100, 100);
        const first = snapMove(moving, forward, T);
        expect(snapMove(moving, forward, T)).toEqual(first);
        expect(snapMove(moving, backward, T)).toEqual(first);
      }
    }
  });
});

describe('snapMove: property', () => {
  const coordinate = fc.integer({ min: 0, max: 600 }).map((n) => n * 2);
  const size = fc.integer({ min: 8, max: 200 });
  const anyRect = fc.tuple(coordinate, coordinate, size, size).map(([x, y, w, h]) => rect(x, y, w, h));

  it('reports only guides that hold at the snapped position, which is on the grid and within reach', () => {
    fc.assert(
      fc.property(
        fc.array(anyRect, { maxLength: 12 }),
        fc.array(anyRect, { maxLength: 3 }),
        anyRect,
        fc.integer({ min: 1, max: 24 }),
        fc.constantFrom(1, 2),
        (rects, fixtureRects, moving, threshold, quantum) => {
          const neighbors = rects.map((r, i) => ({ id: `n${i}`, rect: r }));
          const fixtures = fixtureRects.map((r, i) => ({ id: `f${i}`, rect: r }));
          const area = rect(48, 128, 2208, 1360);
          const idx = buildSnapIndex({ neighbors, fixtures, wall, layoutArea: area, centerlineHeight: sx(912), minGap: GAP });
          const { dx, dy, guides } = snapMove(moving, idx, sx(threshold), sx(quantum));

          // The box started on the grid (even coordinates) and stays on it.
          expect(Math.abs(moving.x + dx) % quantum).toBe(0);
          expect(Math.abs(moving.y + dy) % quantum).toBe(0);
          // Rounding to the grid adds at most one unit to the reach.
          expect(Math.abs(dx)).toBeLessThanOrEqual(threshold + 1);
          expect(Math.abs(dy)).toBeLessThanOrEqual(threshold + 1);

          const at = translate(moving, dx, dy);
          for (const g of guides) {
            const [lo, size, otherLo, otherHi] = g.axis === 'x' ? [at.x, at.w, at.y, at.y + at.h] : [at.y, at.h, at.x, at.x + at.w];
            const edges = [2 * lo, 2 * (lo + size)];
            const center = 2 * lo + size;
            const along = (r: Rect) => (g.axis === 'x' ? { lo: r.x, hi: r.x + r.w, oLo: r.y, oHi: r.y + r.h } : { lo: r.y, hi: r.y + r.h, oLo: r.x, oHi: r.x + r.w });
            if (g.kind === 'gap') {
              const source = neighbors.find((n) => n.id === g.sourceId);
              expect(source).toBeDefined();
              if (source === undefined) continue;
              expect(separation(at, source.rect)).toBe(GAP);
              const s = along(source.rect);
              expect(g.from).toBe(Math.max(s.oLo, otherLo));
              expect(g.to).toBe(Math.min(s.oHi, otherHi));
              expect(g.to).toBeGreaterThan(g.from);
              expect([s.lo, s.hi]).toContain(g.edge);
              expect(Math.abs(g.pos2 / 2 - (g.edge ?? 0))).toBe(GAP);
              expect(edges).toContain(g.pos2);
              continue;
            }
            // The line reaches across the box.
            expect(g.from).toBeLessThanOrEqual(otherLo);
            expect(g.to).toBeGreaterThanOrEqual(otherHi);
            const centerKind = g.kind === 'center' || g.kind === 'wall-center' || g.kind === 'area-center' || g.kind === 'centerline';
            if (centerKind) expect(Math.abs(g.pos2 - center)).toBeLessThanOrEqual(1);
            else expect(edges).toContain(g.pos2);
            // And some source really has that line.
            const has = (rs: Rect[], pick: (s: ReturnType<typeof along>) => number[]) => rs.some((r) => pick(along(r)).includes(g.pos2));
            const edgeLines = (s: ReturnType<typeof along>) => [2 * s.lo, 2 * s.hi];
            const centerLine = (s: ReturnType<typeof along>) => [s.lo + s.hi];
            if (g.kind === 'edge') expect(has(neighbors.map((n) => n.rect), edgeLines)).toBe(true);
            if (g.kind === 'center') expect(has(neighbors.map((n) => n.rect), centerLine)).toBe(true);
            if (g.kind === 'fixture-edge') expect(has(fixtures.map((f) => f.rect), edgeLines)).toBe(true);
            if (g.kind === 'area-edge') expect(has([area], edgeLines)).toBe(true);
            if (g.kind === 'area-center') expect(has([area], centerLine)).toBe(true);
            if (g.kind === 'wall-center') expect(g).toMatchObject({ axis: 'x', pos2: 2304 });
            if (g.kind === 'centerline') expect(g).toMatchObject({ axis: 'y', pos2: 1824 });
          }
        },
      ),
      { numRuns: 400, seed: 20261201 },
    );
  });
});

describe('gapReadouts', () => {
  const moving = rect(1000, 600, 200, 200); // x 1000..1200, y 600..800

  it('measures to the wall edges when nothing is level with the box', () => {
    expect(gapReadouts(moving, [], wall)).toEqual({
      left: { distance: 1000, toId: 'wall', from: { x: 1000, y: 700 }, to: { x: 0, y: 700 } },
      right: { distance: 1104, toId: 'wall', from: { x: 1200, y: 700 }, to: { x: 2304, y: 700 } },
      top: { distance: 736, toId: 'wall', from: { x: 1100, y: 800 }, to: { x: 1100, y: 1536 } },
      bottom: { distance: 600, toId: 'wall', from: { x: 1100, y: 600 }, to: { x: 1100, y: 0 } },
    });
  });

  it('measures to the nearest box on each side, mid-way along the shared span, and matches separation', () => {
    const others = [
      box('l-far', 100, 600, 100, 200),
      box('l', 700, 500, 200, 200), // right edge 900; shares y 600..700
      box('r', 1232, 700, 100, 400), // shares y 700..800
      box('t', 1100, 900, 400, 100), // shares x 1100..1200
      box('b', 900, 300, 200, 250), // top edge 550; shares x 1000..1100
      box('diagonal', 1300, 900, 100, 100), // level with nothing
    ];
    const out = gapReadouts(moving, others, wall);
    expect(out).toEqual({
      left: { distance: 100, toId: 'l', from: { x: 1000, y: 650 }, to: { x: 900, y: 650 } },
      right: { distance: 32, toId: 'r', from: { x: 1200, y: 750 }, to: { x: 1232, y: 750 } },
      top: { distance: 100, toId: 't', from: { x: 1150, y: 800 }, to: { x: 1150, y: 900 } },
      bottom: { distance: 50, toId: 'b', from: { x: 1050, y: 600 }, to: { x: 1050, y: 550 } },
    });
    for (const side of ['left', 'right', 'top', 'bottom'] as const) {
      const other = others.find((o) => o.id === out[side]?.toId);
      expect(other).toBeDefined();
      if (other !== undefined) expect(out[side]?.distance).toBe(separation(moving, other.rect));
    }
  });

  it('skips boxes that overlap the moving box, and counts a touching one as distance 0', () => {
    const others = [
      box('over', 900, 650, 200, 100), // overlaps the box: on neither side
      box('straddle', 1150, 500, 300, 100), // shares x 1150..1200, touches from below
      box('touch', 1200, 600, 50, 50),
    ];
    const out = gapReadouts(moving, others, wall);
    expect(out.left?.toId).toBe('wall');
    expect(out.right).toMatchObject({ distance: 0, toId: 'touch' });
    expect(out.bottom).toMatchObject({ distance: 0, toId: 'straddle' });
    expect(out.top?.toId).toBe('wall');
  });

  it('breaks a tie by the lower id, and a box at the wall edge beats the wall', () => {
    const others = [box('b', 800, 600, 100, 50), box('a', 800, 700, 100, 50), box('c', 800, 760, 100, 20)];
    expect(gapReadouts(moving, others, wall).left).toMatchObject({ distance: 100, toId: 'a' });
    expect(gapReadouts(moving, [...others].reverse(), wall).left).toMatchObject({ distance: 100, toId: 'a' });
    const atWall = [box('edge', -50, 600, 50, 50)];
    expect(gapReadouts(rect(0, 600, 100, 100), atWall, wall).left).toMatchObject({ distance: 0, toId: 'edge' });
  });

  it('leaves out a side where the box is past the wall edge', () => {
    const out = gapReadouts(rect(-20, 1500, 100, 100), [], wall);
    expect(out.left).toBeUndefined();
    expect(out.top).toBeUndefined();
    expect(out.right?.distance).toBe(2224);
    expect(out.bottom?.distance).toBe(1500);
    const far = gapReadouts(rect(2250, -10, 100, 100), [], wall);
    expect(far.right).toBeUndefined();
    expect(far.bottom).toBeUndefined();
  });
});

describe('snapEdges: resizing', () => {
  /** A box left of A whose right edge is 6 short of A's left edge (400), level with it. */
  const mine = rect(200, 420, 194, 100);

  it('moves only the dragged edge onto a line in range', () => {
    expect(snapEdges(mine, { x: 'hi' }, index([A], { minGap: 0 }), T)).toEqual({ dx: 6, dy: 0 });
    // The left edge has nothing near it, and the right edge is not being dragged.
    expect(snapEdges(mine, { x: 'lo' }, index([A], { minGap: 0 }), T)).toEqual({ dx: 0, dy: 0 });
    expect(snapEdges(mine, {}, index([A]), T)).toEqual({ dx: 0, dy: 0 });
    expect(snapEdges(mine, { x: null, y: null }, index([A]), T)).toEqual({ dx: 0, dy: 0 });
  });

  it('does not snap outside the threshold', () => {
    expect(snapEdges(rect(200, 420, 190, 100), { x: 'hi' }, index([A], { minGap: 0 }), T)).toEqual({ dx: 0, dy: 0 });
  });

  it('never snaps an edge to a center line', () => {
    // A's center is at x 480; the wall's at 1152.
    expect(snapEdges(rect(200, 700, 278, 100), { x: 'hi' }, index([A]), T)).toEqual({ dx: 0, dy: 0 });
    expect(snapEdges(rect(1000, 700, 150, 100), { x: 'hi' }, index([]), T)).toEqual({ dx: 0, dy: 0 });
  });

  it('snaps the facing edge to the standard gap, only while level with the neighbor', () => {
    // A's left edge less the gap is 368.
    expect(snapEdges(rect(200, 420, 164, 100), { x: 'hi' }, index([A]), T)).toEqual({ dx: 4, dy: 0 });
    expect(snapEdges(rect(200, 700, 164, 100), { x: 'hi' }, index([A]), T)).toEqual({ dx: 0, dy: 0 });
    // The low edge does not take a gap meant for the high one.
    expect(snapEdges(rect(370, 420, 10, 100), { x: 'lo' }, index([A]), T)).toEqual({ dx: 0, dy: 0 });
  });

  it('snaps both dragged edges, the y edge against the box as the x snap leaves it', () => {
    // Top edge 4 short of A's top (600), right edge 6 short of A's left.
    expect(snapEdges(rect(200, 420, 194, 176), { x: 'hi', y: 'hi' }, index([A], { minGap: 0 }), T)).toEqual({ dx: 6, dy: 4 });
    expect(snapEdges(rect(200, 404, 194, 100), { x: 'lo', y: 'lo' }, index([A], { minGap: 0 }), T)).toEqual({ dx: 0, dy: -4 });
    // A gap above A (632) counts for the bottom edge only once the x snap has brought the box level with A.
    const beside = rect(200, 636, 194, 100);
    expect(snapEdges(beside, { x: 'hi', y: 'lo' }, index([A]), T)).toEqual({ dx: 6, dy: 0 });
    expect(snapEdges(rect(300, 636, 106, 100), { x: 'hi', y: 'lo' }, index([A]), T)).toEqual({ dx: -6, dy: 0 });
    expect(snapEdges(rect(300, 636, 200, 100), { x: 'lo', y: 'lo' }, index([A]), T)).toEqual({ dx: 0, dy: -4 });
  });

  it('keeps the snapped edge on the quantum grid', () => {
    const odd = box('odd', 401, 400, 160, 200);
    // 401 is off the 1/8" grid: the edge goes to 400 or 402, within one unit of the line.
    const { dx } = snapEdges(rect(200, 420, 196, 100), { x: 'hi' }, index([odd], { minGap: 0 }), T);
    expect((396 + dx) % 2).toBe(0);
    expect(Math.abs(396 + dx - 401)).toBe(1);
    // On a 1/16" grid it is exact.
    expect(snapEdges(rect(200, 420, 196, 100), { x: 'hi' }, index([odd], { minGap: 0 }), T, sx(1))).toEqual({ dx: 5, dy: 0 });
  });

  it('guidesAt with edges reports only the lines those edges are on', () => {
    // Same box as A, moved right: every horizontal line matches, but only the top one is dragged.
    const level = rect(700, 400, 160, 200);
    const idx = index([A], { minGap: 0 });
    expect(guidesAt(level, idx).map((g) => `${g.axis}:${g.kind}:${g.pos2 / 2}`)).toEqual(['y:edge:400', 'y:center:500', 'y:edge:600']);
    expect(guidesAt(level, idx, { y: 'hi' }).map((g) => `${g.axis}:${g.kind}:${g.pos2 / 2}`)).toEqual(['y:edge:600']);
    expect(guidesAt(level, idx, { y: 'lo' }).map((g) => `${g.axis}:${g.kind}:${g.pos2 / 2}`)).toEqual(['y:edge:400']);
    expect(guidesAt(level, idx, { x: 'hi' })).toEqual([]);
    expect(guidesAt(level, idx, {})).toEqual([]);
  });

  it('drops a gap snap on x that the y snap takes out of overlap', () => {
    // Found by the property below. Dragging the top-right corner of a 20 x 18 box at the origin:
    // n0's left edge less the gap (50 - 32 = 18) is 2 from the right edge, but the top edge
    // snaps down to n1's top (16), after which the box no longer faces n0 on y. The right
    // edge must then take n1's right edge (16), a line that still holds, not the lost gap.
    const idx = index([box('n0', 50, 16, 16, 16), box('n1', 0, 0, 16, 16)]);
    const start = rect(0, 0, 20, 18);
    const { dx, dy } = snapEdges(start, { x: 'hi', y: 'hi' }, idx, T);
    expect(dy).toBe(-2);
    expect(dx).toBe(-4);
    const guides = guidesAt(rect(0, 0, 20 + dx, 18 + dy), idx, { x: 'hi', y: 'hi' });
    expect(guides.some((g) => g.axis === 'x')).toBe(true);
  });

  it('property: a snapped edge is on the grid, within the threshold, and on a line it reports', () => {
    const neighbors = fc.array(
      fc.record({ x: fc.integer({ min: 0, max: 1000 }), y: fc.integer({ min: 0, max: 700 }), w: fc.integer({ min: 8, max: 200 }), h: fc.integer({ min: 8, max: 200 }) }),
      { minLength: 1, maxLength: 6 },
    );
    const moving = fc.record({ x: fc.integer({ min: 0, max: 500 }), y: fc.integer({ min: 0, max: 350 }), w: fc.integer({ min: 8, max: 150 }), h: fc.integer({ min: 8, max: 150 }) });
    const side = fc.constantFrom<'lo' | 'hi'>('lo', 'hi');
    fc.assert(
      fc.property(neighbors, moving, side, side, (ns, m, ex, ey) => {
        const idx = index(ns.map((n, i) => box(`n${i}`, n.x * 2, n.y * 2, n.w * 2, n.h * 2)));
        const start = rect(m.x * 2, m.y * 2, m.w * 2, m.h * 2);
        const { dx, dy } = snapEdges(start, { x: ex, y: ey }, idx, T);
        expect(Math.abs(dx)).toBeLessThanOrEqual(T);
        expect(Math.abs(dy)).toBeLessThanOrEqual(T);
        expect(Math.abs(dx % 2)).toBe(0);
        expect(Math.abs(dy % 2)).toBe(0);
        // Applied to the box, each edge that moved sits on a guide.
        const x0 = start.x + (ex === 'lo' ? dx : 0);
        const x1 = start.x + start.w + (ex === 'hi' ? dx : 0);
        const y0 = start.y + (ey === 'lo' ? dy : 0);
        const y1 = start.y + start.h + (ey === 'hi' ? dy : 0);
        if (x1 <= x0 || y1 <= y0) return;
        const guides = guidesAt(rect(x0, y0, x1 - x0, y1 - y0), idx, { x: ex, y: ey });
        if (dx !== 0) expect(guides.some((g) => g.axis === 'x')).toBe(true);
        if (dy !== 0) expect(guides.some((g) => g.axis === 'y')).toBe(true);
      }),
      { numRuns: 2000, seed: 1541250709 },
    );
  });
});

describe('snapMove: a shelf’s top', () => {
  /** A shelf 36" long and 3/4" thick: x 400..976, top at 612. */
  const SHELF = box('shelf', 400, 600, 576, 12);
  const shelfIndex = (neighbors: Box[] = []) =>
    buildSnapIndex({ neighbors, fixtures: [], shelves: [SHELF], wall, layoutArea: null, centerlineHeight: sx(912), minGap: GAP });

  it('lists one line per shelf, on the y axis, at its top', () => {
    const lines = snapLines(shelfIndex()).filter((l) => l.kind === 'shelf-top');
    expect(lines).toEqual([{ axis: 'y', pos2: 1224, kind: 'shelf-top', sourceId: 'shelf' }]);
  });

  it('sets the bottom edge of a box over the shelf down on it, and reports the guide', () => {
    const moved = snapMove(rect(500, 616, 80, 112), shelfIndex(), T);
    expect(moved.dy).toBe(-4);
    expect(guideOf(moved.guides, 'shelf-top', 'y')).toEqual([{ axis: 'y', pos2: 1224, kind: 'shelf-top', from: 400, to: 976 }]);
  });

  it('never matches the top edge or the center of the box', () => {
    // Top edge 4 units under the shelf's top; center nowhere near.
    expect(snapMove(rect(500, 504, 80, 112), shelfIndex(), T).dy).toBe(0);
    expect(snapMove(rect(500, 558, 80, 112), shelfIndex(), T).dy).toBe(0);
  });

  it('does not pull a box that is beside the shelf, not over it', () => {
    const moved = snapMove(rect(1100, 616, 80, 112), shelfIndex(), T);
    expect(moved.dy).toBe(0);
    expect(moved.guides).toEqual([]);
    expect(guidesAt(rect(1100, 612, 80, 112), shelfIndex())).toEqual([]);
  });

  it('wins a tie with an ordinary edge at the same distance', () => {
    // A neighbor whose bottom edge is at 620: the box's bottom at 616 is 4 from both.
    const moved = snapMove(rect(500, 616, 80, 112), shelfIndex([box('n', 1200, 620, 80, 80)]), T);
    expect(moved.dy).toBe(-4);
  });

  it('loses to a nearer line', () => {
    const moved = snapMove(rect(500, 617, 80, 112), shelfIndex([box('n', 1200, 618, 80, 80)]), T);
    expect(moved.dy).toBe(1);
  });

  it('does not snap a resized edge other than the bottom one', () => {
    expect(snapEdges(rect(500, 500, 80, 108), { y: 'hi' }, shelfIndex(), T).dy).toBe(0);
    expect(snapEdges(rect(500, 616, 80, 108), { y: 'lo' }, shelfIndex(), T).dy).toBe(-4);
  });
});
