/**
 * Several layout areas on one wall (distributeAreas): the split, the arrangement and the repair.
 * The main wall is the app's default room with its two suggested areas (fixtures.ts,
 * `defaultRoomAreas`). Lengths are whole sixteenths unless a name says inches.
 */
import { rect, separation, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import {
  areaOptions,
  defaultRoomAreas as room,
  distribute,
  distributeAreas,
  salonThirty,
  validatePlacements,
  type AreasResult,
  type AreasSuccess,
  type LayoutAreaSpec,
  type LayoutItem,
  type LayoutOptions,
  type Obstacle,
} from '../src';
import { distributeAreasTraced, type RepairMove } from '../src/areas/distributeAreas';
import { keepOuts, roomOf } from '../src/areas/room';
import { boundsOf } from '../src/salon/box';
import { compositionCentreY } from '../src/salon/centre';
import { makeUnits, mixScale, type Unit } from '../src/areas/split';
import { SMALL_FRAME_SHARE } from '../src/salon/tuning';
import { pairUp } from '../src/symmetric/pairing';

declare const console: { log(...args: unknown[]): void };

const IN = 16;
const GAP = sx(2 * IN);
const [BETWEEN, RIGHT] = room.areas as [LayoutAreaSpec, LayoutAreaSpec];

const opts = (extra: Partial<LayoutOptions> = {}): LayoutOptions => ({
  mode: 'salon',
  gap: GAP,
  anchorY: room.anchorY,
  seed: 0,
  quantum: sx(2),
  ...extra,
});

const item = (id: string, wIn: number, hIn: number, pairKey?: string): LayoutItem => ({
  id,
  w: sx(wIn * IN),
  h: sx(hIn * IN),
  ...(pairKey === undefined ? {} : { pairKey }),
});

/** The first `n` of the 30 mixed timing frames: 16x20 down to 5x7, with matching sets among them. */
const mixed = (n: number): LayoutItem[] => salonThirty.items.slice(0, n);

const inches = (it: LayoutItem): string => `${it.w / IN}x${it.h / IN}`;

/**
 * Everything a success promises: one placement per item in input order, on the quantum grid;
 * each piece inside its own area and valid there (obstacles, the area's gap); pieces of
 * different areas at least the smaller of the two gaps apart; summaries that agree.
 */
function expectValid(
  items: readonly LayoutItem[],
  obstacles: readonly Obstacle[],
  areas: readonly LayoutAreaSpec[],
  result: AreasResult,
  o: LayoutOptions,
): AreasSuccess {
  expect(result.ok, result.ok ? '' : JSON.stringify(result)).toBe(true);
  const r = result as AreasSuccess;
  expect(r.placements.map((p) => p.id)).toEqual(items.map((it) => it.id));
  const q = o.quantum ?? 2;
  for (const p of r.placements) expect([p.x % q, p.y % q]).toEqual([0, 0]);
  expect(r.areas.map((a) => a.id)).toEqual(areas.map((a) => a.id));

  const gapOf = new Map(areas.map((a) => [a.id, a.gap ?? o.gap]));
  for (const area of areas) {
    const mine = items.filter((it) => r.assignment[it.id] === area.id);
    expect(r.areas.find((a) => a.id === area.id)!.itemIds).toEqual(mine.map((it) => it.id));
    const at = r.placements.filter((p) => r.assignment[p.id] === area.id);
    expect(validatePlacements(mine, at, obstacles, area.rect, gapOf.get(area.id)!)).toEqual([]);
  }
  const box = new Map(items.map((it) => [it.id, it]));
  const rects = r.placements.map((p) => ({ id: p.id, r: rect(p.x, p.y, box.get(p.id)!.w, box.get(p.id)!.h) }));
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = r.assignment[rects[i]!.id]!;
      const b = r.assignment[rects[j]!.id]!;
      if (a === b) continue;
      expect(separation(rects[i]!.r, rects[j]!.r)).toBeGreaterThanOrEqual(Math.min(gapOf.get(a)!, gapOf.get(b)!));
    }
  }
  return r;
}

/** "between-doors: 8 (20x16 11x14 ...)" per area, for the log. */
function describeSplit(items: readonly LayoutItem[], r: AreasSuccess): string {
  const size = new Map(items.map((it) => [it.id, it]));
  return r.areas.map((a) => `${a.id}: ${a.itemIds.length} (${a.itemIds.map((id) => inches(size.get(id)!)).join(' ')})`).join('; ');
}

describe('distributeAreas: the default room', () => {
  for (const n of [12, 20, 30]) {
    it(`${n} mixed frames in Salon: every piece placed in its area, nothing too close`, () => {
      const items = mixed(n);
      const r = expectValid(items, room.obstacles, room.areas, distributeAreas(items, room.obstacles, room.areas, opts()), opts());
      console.log(`areas, default room, ${n} frames: ${describeSplit(items, r)}`);
      // Both areas are used, and each gets a real group, not a straggler.
      for (const a of r.areas) expect(a.itemIds.length).toBeGreaterThanOrEqual(2);
      for (const a of r.areas) expect(a.variants?.count).toBeGreaterThanOrEqual(1);
      // A mix of scale in each group: at least one small piece (at most a quarter of the largest
      // piece's area, an 8x10 beside a 16x20) and at least one larger one.
      const largest = Math.max(...items.map((it) => it.w * it.h));
      const small = new Set(items.filter((it) => it.w * it.h <= SMALL_FRAME_SHARE * largest).map((it) => it.id));
      for (const a of r.areas) {
        expect(a.itemIds.some((id) => small.has(id)), a.id).toBe(true);
        expect(a.itemIds.some((id) => !small.has(id)), a.id).toBe(true);
      }
    });
  }

  it('is deterministic: the same input gives the same output', () => {
    const items = mixed(20);
    const a = distributeAreas(items, room.obstacles, room.areas, opts({ seed: 4 }));
    const b = distributeAreas(items, room.obstacles, room.areas, opts({ seed: 4 }));
    expect(b).toEqual(a);
  });

  it('gives each area an anchor: the two largest pieces go to different areas', () => {
    const items = [
      item('s1', 8, 10), item('big', 24, 30), item('m1', 11, 14), item('next', 20, 24), item('m2', 12, 12),
      item('s2', 5, 7), item('m3', 14, 11), item('s3', 10, 8), item('s4', 7, 5),
    ];
    const r = expectValid(items, room.obstacles, room.areas, distributeAreas(items, room.obstacles, room.areas, opts()), opts());
    expect(r.assignment.big).not.toBe(r.assignment.next);
    // The largest goes to the area with the most clear room: right of the door, even with the TV.
    expect(r.assignment.big).toBe(RIGHT.id);
  });

  it('keeps a matching set of six frames together in one area', () => {
    const six = Array.from({ length: 6 }, (_, i) => item(`set${i}`, 8, 10));
    const items = [
      item('a', 20, 24), six[0]!, item('b', 16, 20), six[1]!, item('c', 11, 14), six[2]!, six[3]!,
      item('d', 12, 12), item('e', 14, 11), six[4]!, item('f', 5, 7), six[5]!, item('g', 7, 5),
    ];
    const r = expectValid(items, room.obstacles, room.areas, distributeAreas(items, room.obstacles, room.areas, opts()), opts());
    expect(new Set(six.map((it) => r.assignment[it.id])).size).toBe(1);
    // Not by sending everything to one place: the other area has pieces too.
    expect(r.areas.every((a) => a.itemIds.length > 0)).toBe(true);
  });

  it('never splits a Symmetric pair across areas', () => {
    const items = [
      item('a1', 16, 20), item('b1', 11, 14), item('anchor', 24, 36), item('c1', 8, 10), item('a2', 16, 20),
      item('c2', 8, 10), item('b2', 11, 14), item('d1', 12, 12), item('c3', 8, 10), item('d2', 12, 12),
      item('c4', 8, 10), item('k1', 10, 8, 'blue'), item('k2', 10, 8, 'blue'), item('top', 20, 16),
    ];
    const o = opts({ mode: 'symmetric' });
    const r = expectValid(items, room.obstacles, room.areas, distributeAreas(items, room.obstacles, room.areas, o), o);
    const { pairs } = pairUp(items);
    expect(pairs.length).toBe(6);
    for (const p of pairs) expect(r.assignment[p.left.id]).toBe(r.assignment[p.right.id]);
    expect(r.areas.every((a) => a.itemIds.length > 0)).toBe(true);
  });

  it('keeps Symmetric pairs whole even in an area whose own mode is Symmetric and the run is Salon', () => {
    const items = Array.from({ length: 10 }, (_, i) => item(`p${i}`, 11, 14));
    const areas: LayoutAreaSpec[] = [{ ...BETWEEN, mode: 'symmetric' }, RIGHT];
    const r = expectValid(items, room.obstacles, areas, distributeAreas(items, room.obstacles, areas, opts()), opts());
    // Equal pieces pair up in input order: p0 with p1, p2 with p3 and so on.
    for (let i = 0; i < 10; i += 2) expect(r.assignment[`p${i}`]).toBe(r.assignment[`p${i + 1}`]);
  });

  it('keeps a keep-clear (void) area inside a layout area clear', () => {
    // A 30" x 40" stretch in the middle of the area between the doors.
    const keepClear: Obstacle = { id: 'clear', rect: rect(92 * IN, 30 * IN, 30 * IN, 40 * IN), clearance: sx(0), role: 'void' };
    const obstacles = [...room.obstacles, keepClear];
    const items = mixed(16);
    const r = expectValid(items, obstacles, room.areas, distributeAreas(items, obstacles, room.areas, opts()), opts());
    expect(r.areas.find((a) => a.id === BETWEEN.id)!.itemIds.length).toBeGreaterThan(0);
  });

  it('composes the area right of the door with its TV: the frames stand against it and share one of its lines (salon-locked)', () => {
    const tv = room.obstacles.find((o) => o.id === 'tv')!;
    expect(tv.role).toBe('piece');
    // The onboarding's sixteen frames and the panel's thirty: two 16x20 and the 8x10s go right of the door.
    for (const counts of [[2, 4, 6, 4], [2, 6, 12, 10]] as const) {
      const sizes: Array<readonly [number, number]> = [[16, 20], [11, 14], [8, 10], [5, 7]];
      const items = sizes.flatMap(([w, h], k) => Array.from({ length: counts[k]! }, (_, i) => item(`${w}x${h}-${i}`, w, h)));
      const r = expectValid(items, room.obstacles, room.areas, distributeAreas(items, room.obstacles, room.areas, opts()), opts());
      const size = new Map(items.map((it) => [it.id, it]));
      const right = r.placements.filter((p) => r.assignment[p.id] === RIGHT.id).map((p) => ({ x: p.x, y: p.y, w: size.get(p.id)!.w, h: size.get(p.id)!.h }));
      const besideTv = right.filter((f) => f.x >= tv.rect.x + tv.rect.w + tv.clearance);
      expect(Math.min(...besideTv.map((f) => f.x))).toBe(tv.rect.x + tv.rect.w + tv.clearance);
      // Task 7: the block may stand on the TV's bottom line, have its middle or top on the TV's, or (the fourth level)
      // have the frames' visual centre on the centerline; the score chooses.
      const block = boundsOf(besideTv)!;
      const q = opts().quantum ?? 2;
      const lineOff = Math.min(
        Math.abs(block.y - tv.rect.y),
        Math.abs(2 * block.y + block.h - 2 * tv.rect.y - tv.rect.h) / 2,
        Math.abs(block.y + block.h - tv.rect.y - tv.rect.h),
        Math.abs(compositionCentreY(right) - room.anchorY),
      );
      expect(lineOff).toBeLessThanOrEqual(q);
    }
  });

  it('honours each area’s own mode, gap and seed', () => {
    const items = mixed(14);
    const areas: LayoutAreaSpec[] = [
      { ...BETWEEN, mode: 'grid', gap: sx(3 * IN) },
      { ...RIGHT, seed: 3 },
    ];
    const o = opts({ gapX: sx(5 * IN) });
    const r = expectValid(items, room.obstacles, areas, distributeAreas(items, room.obstacles, areas, o), o);
    // The two areas are far apart, so each area's layout is exactly the engine's on that area alone.
    for (const area of areas) {
      const mine = items.filter((it) => r.assignment[it.id] === area.id);
      const own = distribute(mine, room.obstacles, area.rect, areaOptions(area, o));
      expect(own.ok).toBe(true);
      if (own.ok) expect(r.placements.filter((p) => r.assignment[p.id] === area.id)).toEqual(own.placements);
    }
    const right = r.areas.find((a) => a.id === RIGHT.id)!;
    expect(right.variants!.index).toBe(3 % right.variants!.count);
    // Grid's seed came from the run (0): its pool's first layout, today's grid.
    expect(r.areas.find((a) => a.id === BETWEEN.id)!.variants?.index).toBe(0);
  });
});

describe('distributeAreas: degenerate cases', () => {
  it('throws when there are no areas, or two areas share an id', () => {
    expect(() => distributeAreas(mixed(3), [], [], opts())).toThrow(RangeError);
    expect(() => distributeAreas(mixed(3), [], [BETWEEN, { ...RIGHT, id: BETWEEN.id }], opts())).toThrow(RangeError);
  });

  it('no pieces: an empty success that lists every area', () => {
    expect(distributeAreas([], room.obstacles, room.areas, opts())).toEqual({
      ok: true,
      placements: [],
      assignment: {},
      areas: room.areas.map((a) => ({ id: a.id, itemIds: [], warnings: [] })),
    });
    const one = distributeAreas([], room.obstacles, [BETWEEN], opts());
    expect(one).toMatchObject({ ok: true, placements: [], areas: [{ id: BETWEEN.id, itemIds: [] }] });
  });

  for (const mode of ['salon', 'grid', 'row', 'symmetric'] as const) {
    it(`one area is exactly distribute on it (${mode})`, () => {
      const items =
        mode === 'grid'
          ? Array.from({ length: 6 }, (_, i) => item(`g${i}`, 8, 10))
          : mode === 'row'
            ? [item('r1', 11, 14), item('r2', 8, 10), item('r3', 12, 12), item('r4', 8, 10)]
            : mixed(12);
      const o = opts({ mode, seed: 2 });
      const direct = distribute(items, room.obstacles, BETWEEN.rect, o);
      const r = distributeAreas(items, room.obstacles, [BETWEEN], o);
      expect(direct.ok).toBe(true);
      if (!direct.ok || !r.ok) return;
      expect(r.placements).toEqual(direct.placements);
      expect(r.areas).toEqual([
        { id: BETWEEN.id, itemIds: items.map((it) => it.id), warnings: direct.warnings, ...(direct.variants ? { variants: direct.variants } : {}) },
      ]);
      expect(Object.values(r.assignment)).toEqual(items.map(() => BETWEEN.id));
    });
  }

  it('one area that cannot hold the pieces: distribute’s own failure, naming the area', () => {
    const items = Array.from({ length: 40 }, (_, i) => item(`f${i}`, 16, 20));
    const direct = distribute(items, room.obstacles, BETWEEN.rect, opts());
    const r = distributeAreas(items, room.obstacles, [BETWEEN], opts());
    expect(direct.ok).toBe(false);
    expect(r).toEqual({ ...direct, areaId: BETWEEN.id });
  });

  it('an area that gets nothing is still reported, with no pieces', () => {
    // A third area too small for any of the frames.
    const tiny: LayoutAreaSpec = { id: 'tiny', rect: rect(3 * IN, 70 * IN, 6 * IN, 6 * IN) };
    const areas = [BETWEEN, tiny, RIGHT];
    const items = mixed(12);
    const r = expectValid(items, room.obstacles, areas, distributeAreas(items, room.obstacles, areas, opts()), opts());
    expect(r.areas[1]).toEqual({ id: 'tiny', itemIds: [], warnings: [] });
  });

  it('two pieces make one group, not a stray frame in each area', () => {
    const items = [item('a', 16, 20), item('b', 11, 14)];
    const r = expectValid(items, room.obstacles, room.areas, distributeAreas(items, room.obstacles, room.areas, opts()), opts());
    expect(r.assignment.a).toBe(r.assignment.b);
    expect(r.areas.filter((a) => a.itemIds.length === 0)).toHaveLength(1);
  });
});

describe('distributeAreas: failures', () => {
  it('a piece that fits no area: areaId null, that piece unplaced, nothing arranged', () => {
    // 70" x 70": wider than the area between the doors and than the clear wall beside the TV.
    const items = [...mixed(6), item('huge1', 70, 70), item('huge2', 70, 70)];
    const r = distributeAreas(items, room.obstacles, room.areas, opts());
    expect(r).toMatchObject({
      ok: false,
      areaId: null,
      reason: 'overflow',
      unplaced: ['huge1', 'huge2'],
      suggestion: { gapThatFits: null, zoneGrowth: null },
    });
    if (!r.ok) {
      expect(r.overflowW + r.overflowH).toBeGreaterThan(0);
      expect(r.overflowW).toBeLessThanOrEqual(70 * IN);
    }
    expect(r).not.toHaveProperty('placements');
  });

  it('a piece with no clear wall at all reports its whole size as the overflow', () => {
    const wall: Obstacle = { id: 'wall', rect: rect(0, 0, 300 * IN, 100 * IN), clearance: sx(0) };
    const r = distributeAreas([item('a', 8, 10)], [wall], room.areas, opts());
    expect(r).toMatchObject({ ok: false, areaId: null, unplaced: ['a'], overflowW: 8 * IN, overflowH: 10 * IN });
  });

  it('more pieces than all the areas hold: a failure naming an area, never a partial layout', () => {
    const items = Array.from({ length: 40 }, (_, i) => item(`f${i}`, 16, 20));
    const r = distributeAreas(items, room.obstacles, room.areas, opts());
    expect(r.ok).toBe(false);
    if (r.ok) return;
    // Right of the door has the more clear room, so it is arranged first, cannot hold its share of
    // the 40 frames, finds no room to spare in the other area either, and is the one named.
    expect(r.areaId).toBe(RIGHT.id);
    expect(r.unplaced.length).toBeGreaterThan(0);
    expect(r).not.toHaveProperty('placements');
  });
});

describe('distributeAreas: repair', () => {
  // Area B is 48" square, cut by four thin keep-clear bars into one 12" column and four 9"
  // ones: it counts as nearly 48" x 48" of room but holds only one column of 10" frames (four).
  const A: LayoutAreaSpec = { id: 'A', rect: rect(0, 0, 100 * IN, 60 * IN) };
  const B: LayoutAreaSpec = { id: 'B', rect: rect(120 * IN, 0, 48 * IN, 48 * IN) };
  const bars: Obstacle[] = [12, 22, 32, 42].map((x) => ({
    id: `bar${x}`,
    rect: rect((120 + x) * IN, 0, IN, 48 * IN),
    clearance: sx(0),
    role: 'void',
  }));
  // Distinct pair keys: equal sizes but no matching set, so the split shares them out freely.
  const squares = (n: number): LayoutItem[] => Array.from({ length: n }, (_, i) => item(`p${i}`, 10, 10, `k${i}`));
  const o = opts({ anchorY: sx(30 * IN) });

  it('moves pieces out of an area that cannot hold its share, and succeeds', () => {
    const items = squares(26);
    const r = expectValid(items, bars, [A, B], distributeAreas(items, bars, [A, B], o), o);
    // B's share by its room is about seven frames; it holds four.
    expect(r.areas[1]!.itemIds).toHaveLength(4);
    expect(r.areas[0]!.itemIds).toHaveLength(22);
  });

  it('never moves a piece back to an area it was moved out of', () => {
    // B hands four frames to C (34" x 22": six frames). C then holds seven and fails. Of C's
    // pieces, the four that came from B may not go back there; only C's own are tried in B
    // (and undone, B being full). The tiny third area only raises the move budget to six.
    const C: LayoutAreaSpec = { id: 'C', rect: rect(0, 0, 34 * IN, 22 * IN) };
    const D: LayoutAreaSpec = { id: 'D', rect: rect(300 * IN, 0, 6 * IN, 6 * IN) };
    const moves: RepairMove[] = [];
    const r = distributeAreasTraced(squares(11), bars, [B, C, D], o, (m) => moves.push(m));
    expect(r).toMatchObject({ ok: false, areaId: 'C' });
    const left = new Map<string, Set<string>>();
    for (const m of moves) {
      for (const id of m.ids) expect(left.get(id)?.has(m.to) ?? false, `${id} back to ${m.to}`).toBe(false);
      if (m.kept) for (const id of m.ids) left.set(id, (left.get(id) ?? new Set()).add(m.from));
    }
    // The case really comes up: pieces moved B to C, then moves were tried out of C.
    expect(moves.filter((m) => m.from === 'B' && m.kept).length).toBeGreaterThan(0);
    expect(moves.filter((m) => m.from === 'C').length).toBeGreaterThan(0);
    expect(moves.map((m) => m.ids[0])).toEqual(['p9', 'p7', 'p5', 'p4', 'p10', 'p8']);
  });

  it('gives up after its move budget and returns the failing area’s own report', () => {
    const items = squares(34);
    const r = distributeAreas(items, bars, [A, B], o);
    expect(r).toMatchObject({ ok: false, areaId: 'B' });
    if (!r.ok) expect(r.unplaced.length).toBeGreaterThan(0);
  });

  it('does not keep a move into an area that then fails', () => {
    // 54 frames: A's share is 40, exactly the 8 x 5 grid it holds, and B gets 14. Every move from
    // B into A makes A fail, so each is undone: B ends with all 14 and reports the 10 it cannot hold.
    const items = squares(54);
    const r = distributeAreas(items, bars, [A, B], o);
    expect(r).toMatchObject({ ok: false, areaId: 'B' });
    if (!r.ok) expect(r.unplaced).toHaveLength(10);
  });

  it('fails at once when no other area can take any of the failing area’s pieces', () => {
    const tiny: LayoutAreaSpec = { id: 'T', rect: rect(200 * IN, 0, 6 * IN, 6 * IN) };
    const r = distributeAreas(squares(8), bars, [B, tiny], o);
    expect(r).toMatchObject({ ok: false, areaId: 'B' });
    if (!r.ok) expect(r.unplaced).toHaveLength(4);
  });

  it('with three areas, a moved piece goes to the area with most room to spare', () => {
    const C: LayoutAreaSpec = { id: 'C', rect: rect(0, 80 * IN, 40 * IN, 30 * IN) };
    const items = squares(30);
    const r = expectValid(items, bars, [A, B, C], distributeAreas(items, bars, [A, B, C], o), o);
    expect(r.areas.map((a) => a.itemIds.length)).toEqual([expect.any(Number), 4, expect.any(Number)]);
  });

  it('a lone piece stays where it is when no other area can take it', () => {
    // A tall narrow area and a wide low one: each piece fits only one of them.
    const tall: LayoutAreaSpec = { id: 'tall', rect: rect(0, 0, 12 * IN, 60 * IN) };
    const wide: LayoutAreaSpec = { id: 'wide', rect: rect(40 * IN, 0, 60 * IN, 12 * IN) };
    const items = [item('post', 8, 40), item('beam', 40, 8)];
    const r = expectValid(items, [], [tall, wide], distributeAreas(items, [], [tall, wide], o), o);
    expect(r.assignment).toEqual({ post: 'tall', beam: 'wide' });
  });

  it('adjacent areas: pieces either side of the shared edge stay a gap apart', () => {
    const left: LayoutAreaSpec = { id: 'L', rect: rect(0, 0, 60 * IN, 50 * IN), gap: sx(3 * IN) };
    const right: LayoutAreaSpec = { id: 'R', rect: rect(60 * IN, 0, 60 * IN, 50 * IN) };
    const items = mixed(24);
    const r = expectValid(items, [], [left, right], distributeAreas(items, [], [left, right], opts({ anchorY: sx(25 * IN) })), opts());
    expect(r.areas.every((a) => a.itemIds.length > 0)).toBe(true);
  });
});

describe('mixScale', () => {
  const big = rect(0, 0, 100 * IN, 80 * IN);
  const rooms = [roomOf(big, []), roomOf(rect(200 * IN, 0, 100 * IN, 80 * IN), keepOuts([]))];
  const ids = (byArea: Unit[][]): string[][] => byArea.map((us) => us.flatMap((u) => u.items.map((it) => it.id)).sort());
  const unitsOf = (items: LayoutItem[]): Map<string, Unit> => new Map(makeUnits(items, false, GAP).map((u) => [u.items[0]!.id, u]));

  it('gives an area with no small piece some of another area’s small ones, smallest set first', () => {
    const u = unitsOf([
      item('L', 20, 24), item('M1', 11, 14), item('M2', 14, 11),
      item('L2', 16, 20), item('s1', 8, 10), item('s2', 8, 10), item('t1', 5, 7), item('t2', 5, 7),
    ]);
    const byArea = [['L', 'M1', 'M2'], ['L2', 's1', 's2', 't1', 't2']].map((a) => a.map((id) => u.get(id)!));
    mixScale(byArea, rooms);
    // The smallest set, both 5x7s: the giver keeps as many small pieces as the taker gets.
    expect(ids(byArea)).toEqual([['L', 'M1', 'M2', 't1', 't2'], ['L2', 's1', 's2']]);
  });

  it('gives an area of only small pieces an anchor: a large piece, never the giver’s own largest', () => {
    const u = unitsOf([item('L', 20, 24), item('M1', 16, 20), item('M2', 11, 14), item('s1', 5, 7), item('s2', 7, 5)]);
    const byArea = [['L', 'M1', 'M2'], ['s1', 's2']].map((a) => a.map((id) => u.get(id)!));
    mixScale(byArea, rooms);
    expect(ids(byArea)).toEqual([['L', 'M2'], ['M1', 's1', 's2']]);
  });

  it('does nothing with one area, with pieces all one size, or when the giver cannot spare them', () => {
    const u = unitsOf([
      item('L', 20, 24), item('M', 16, 20), item('M2', 14, 18), item('N2', 12, 16),
      item('s1', 5, 7), item('s2', 7, 5), item('e1', 8, 10), item('e2', 8, 10),
    ]);
    const one = [['L', 'M', 's1', 's2'].map((id) => u.get(id)!)];
    mixScale(one, [rooms[0]!]);
    expect(ids(one)).toEqual([['L', 'M', 's1', 's2']]);
    const same = [['e1'], ['e2']].map((a) => a.map((id) => u.get(id)!));
    mixScale(same, rooms);
    expect(ids(same)).toEqual([['e1'], ['e2']]);
    // Each side would give one of its two pieces and drop below MIN_AREA_PIECES.
    const tight = [['L', 'M'], ['s1', 's2']].map((a) => a.map((id) => u.get(id)!));
    mixScale(tight, rooms);
    expect(ids(tight)).toEqual([['L', 'M'], ['s1', 's2']]);
    // A single small piece cannot be given: the giver would keep fewer than the taker gets.
    const lone = [['L', 'M'], ['M2', 'N2', 'e1']].map((a) => a.map((id) => u.get(id)!));
    mixScale(lone, rooms);
    expect(ids(lone)).toEqual([['L', 'M'], ['M2', 'N2', 'e1']]);
  });
});

describe('areaOptions', () => {
  const base = opts({ gapX: sx(48), gapY: sx(40), anchorY: sx(200 * IN) });

  it('clamps the run’s anchor height into the area and takes the run’s settings by default', () => {
    expect(areaOptions(BETWEEN, base)).toEqual({ ...base, anchorY: BETWEEN.rect.y + BETWEEN.rect.h });
    expect(areaOptions(BETWEEN, opts({ anchorY: sx(0) })).anchorY).toBe(BETWEEN.rect.y);
    expect(areaOptions(BETWEEN, { mode: 'grid', gap: GAP, seed: 0 }).anchorY).toBeUndefined();
  });

  it('lets the area override mode, seed and anchor; its own gap replaces gapX and gapY', () => {
    const area: LayoutAreaSpec = { ...BETWEEN, mode: 'row', gap: sx(64), seed: 9, anchorY: sx(50 * IN) };
    const out = areaOptions(area, base);
    expect(out).toMatchObject({ mode: 'row', gap: 64, seed: 9, anchorY: 50 * IN });
    expect(out.gapX).toBeUndefined();
    expect(out.gapY).toBeUndefined();
  });
});

