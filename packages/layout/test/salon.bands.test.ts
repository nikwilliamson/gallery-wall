import { describe, expect, it } from 'vitest';
import { besideWaste, partition, shelfOrder, shelve, wasteOf, type BinRole, type Measure, type Problem, type Size } from '../src/salon/bands';
import { OVERFLOW_COST, SIDE_SHORT_COST, SLACK_COST, TOP_SPAN_COST, TWIN_COST } from '../src/salon/tuning';

const GAP = 32;
const size = (w: number, h: number): Size => ({ w, h });
const flip = (sizes: readonly Size[]): Size[] => sizes.map((s) => size(s.h, s.w));

function problem(sizes: readonly Size[], bins: readonly BinRole[], extra: Partial<Problem> = {}): Problem {
  return {
    sizes,
    flipped: flip(sizes),
    bins,
    gap: GAP,
    q: 2,
    centerW: 0,
    centerH: 0,
    maxW: 1e6,
    maxH: 1e6,
    roomAbove: 0,
    rowH: 200,
    twin: sizes.map(() => -1),
    ...extra,
  };
}

const measure = (w: number, h: number, used = (w + GAP) * (h + GAP)): Measure => ({ w, h, used });
const inBin = (members: number[][], n: number): number[] => {
  const binOf = new Array<number>(n).fill(0);
  members.forEach((ids, b) => ids.forEach((id) => (binOf[id] = b)));
  return binOf;
};
const cost = (p: Problem, members: number[][]): number =>
  wasteOf(
    p,
    members.map((ids, b) => shelve(p.bins[b] === 'top' ? p.flipped : p.sizes, ids, p.gap, p.q)),
    inBin(members, p.sizes.length),
  );

describe('shelve', () => {
  it('stacks frames tallest first, one shelf each when none fits beside another', () => {
    const sizes = [size(100, 80), size(200, 300), size(160, 160)];
    const band = shelve(sizes, [0, 1, 2], GAP, 2);
    expect(band.shelves.map((s) => s.ids)).toEqual([[1], [2], [0]]);
    expect(band.w).toBe(200);
    expect(band.h).toBe(300 + GAP + 160 + GAP + 80);
    expect(band.used).toBe(232 * 332 + 192 * 192 + 132 * 112);
  });

  it('sets two narrow frames of like height side by side, exactly the gap apart', () => {
    // 80 + 32 + 80 = 192: as wide as the 12" frame.
    const sizes = [size(192, 192), size(80, 112), size(80, 112)];
    const band = shelve(sizes, [0, 1, 2], GAP, 2);
    expect(band.shelves).toEqual([
      { ids: [0], w: 192, h: 192 },
      { ids: [1, 2], w: 192, h: 112 },
    ]);
    expect(band.h).toBe(192 + GAP + 112);
  });

  it('does not share a shelf between frames whose heights differ by more than a gap', () => {
    const sizes = [size(192, 192), size(80, 160), size(80, 112)];
    expect(shelve(sizes, [0, 1, 2], GAP, 2).shelves).toHaveLength(3);
    // Within a gap they do, and the shelf is as tall as the taller.
    const near = [size(192, 192), size(80, 140), size(80, 112)];
    expect(shelve(near, [0, 1, 2], GAP, 2).shelves[1]).toEqual({ ids: [1, 2], w: 192, h: 140 });
  });

  it('keeps offsets on the quantum grid and handles an empty band', () => {
    const band = shelve([size(81, 51), size(81, 51), size(200, 51)], [0, 1, 2], 31, 4);
    // 81 + 31 rounds up to 112, + 81 = 193 <= 200.
    expect(band.shelves[1]).toEqual({ ids: [0, 1], w: 193, h: 51 });
    expect(band.h).toBe(84 + 51);
    expect(shelve([size(1, 1)], [], GAP, 2)).toEqual({ shelves: [], w: 0, h: 0, used: 0 });
  });

  it('orders by height, then width, then input order', () => {
    const sizes = [size(10, 5), size(20, 5), size(10, 9), size(20, 5)];
    expect([0, 1, 2, 3].sort(shelfOrder(sizes))).toEqual([2, 1, 3, 0]);
  });
});

describe('wasteOf', () => {
  const sizes = [size(100, 100)];

  it('is zero for full bands of equal length', () => {
    const p = problem(sizes, [0, 0]);
    expect(wasteOf(p, [measure(100, 300), measure(200, 300)], [])).toBe(0);
  });

  it('charges empty area beside narrow frames at SLACK_COST', () => {
    const p = problem(sizes, [0]);
    expect(wasteOf(p, [measure(100, 300, 132 * 332 - 1000)], [])).toBe(SLACK_COST * 1000);
  });

  it('charges a short band its shortfall times the mean band width, however thin it is', () => {
    const p = problem(sizes, [0, 0]);
    const thin = wasteOf(p, [measure(40, 200), measure(360, 300)], []);
    const wide = wasteOf(p, [measure(360, 200), measure(40, 300)], []);
    expect(thin).toBe(100 * ((72 + 392) / 2));
    expect(wide).toBe(thin);
  });

  it('charges overflow across and along', () => {
    const p = problem(sizes, [0, 0], { maxW: 300, maxH: 250 });
    // Across: 132 + 232 - 32 = 332, 32 over. Along: 300, 50 over.
    expect(wasteOf(p, [measure(100, 300), measure(200, 300)], [])).toBe(OVERFLOW_COST * (32 + 50));
  });

  it('around a centerpiece: columns short of it, or taller than it, cost SIDE_SHORT_COST', () => {
    const p = problem(sizes, [-1, 1], { centerW: 500, centerH: 300 });
    const level = wasteOf(p, [measure(100, 300), measure(100, 300)], [0]);
    expect(level).toBe(0);
    const short = wasteOf(p, [measure(100, 240), measure(100, 300)], [0]);
    // Three "columns" (two bands and the centerpiece), one 60 short; mean band width 132 * 2 / 3. Plus the lighter side.
    expect(short).toBe((SIDE_SHORT_COST * 60 * 264) / 3 + 0.5 * 132 * 60);
    const tall = wasteOf(p, [measure(100, 360), measure(100, 360)], [0]);
    expect(tall).toBe((SIDE_SHORT_COST * 60 * 264) / 3);
  });

  it('around a centerpiece: unequal column widths, unequal mass and twins on one side all cost', () => {
    const two = [size(100, 300), size(100, 300)];
    const p = problem(two, [-1, 1], { centerW: 500, twin: [1, 0] });
    const even = [measure(100, 300), measure(100, 300)];
    expect(wasteOf(p, even, [0, 1])).toBe(0);
    expect(wasteOf(p, even, [0, 0])).toBe(2 * TWIN_COST * 100 * 300);
    // One column 60 wider: its width against the other's, over the height plus a gap; and its extra mass.
    const lop = wasteOf(p, [measure(160, 300), measure(100, 300)], [0, 1]);
    expect(lop).toBe(60 * 332 + 0.5 * (192 * 332 - 132 * 332));
    // Two columns against one: the second is compared with nothing.
    const p3 = problem(two, [-1, -1, 1], { centerW: 500 });
    expect(wasteOf(p3, [measure(100, 300), measure(100, 300), measure(100, 300)], [0, 1])).toBe(100 * 332 + 0.5 * 132 * 332);
  });

  it('a row above: as long as everything under it or as the centerpiece, and no taller than the room', () => {
    const p = problem(sizes, [-1, 1, 'top'], { centerW: 500, centerH: 300, roomAbove: 150 });
    const sides = [measure(100, 300), measure(100, 300)];
    // Under it: 132 + 132 + 500 - 32 = 732 across; the centerpiece's keep-out is 532.
    expect(wasteOf(p, [...sides, measure(100, 732)], [0])).toBe(0);
    expect(wasteOf(p, [...sides, measure(100, 532)], [0])).toBe(0);
    expect(wasteOf(p, [...sides, measure(100, 500)], [0])).toBe(TOP_SPAN_COST * 32 * p.rowH);
    expect(wasteOf(p, [...sides, measure(170, 732)], [0])).toBe(OVERFLOW_COST * 20);
    expect(wasteOf(p, [...sides, measure(100, 732, 132 * 764 - 500)], [0])).toBe(SLACK_COST * 500);
  });
});

describe('besideWaste (columns on one side of a staying piece)', () => {
  const sizes = [size(100, 100)];
  // A 400 x 300 piece with a 96 clearance: columns are measured against 300 + 96 less a gap (over) or plus the row (beside).
  const over = problem(sizes, [1, 1, 'top'], { centerW: 400 + 96, centerH: 300, roomAbove: 300, beside: { over: true, clearance: 96 } });
  const beside = problem(sizes, [1, 1, 'top'], { centerW: 400 + 96, centerH: 300, roomAbove: 300, beside: { over: false, clearance: 96 } });

  it('is what wasteOf returns for a problem beside a piece', () => {
    const bands = [measure(100, 364), measure(100, 364), measure(100, 760)];
    expect(wasteOf(over, bands, [0])).toBe(besideWaste(over, over.beside!, bands));
  });

  it('over: columns end a gap under the row, and the row runs over the piece and the columns alike', () => {
    // Columns 300 + 96 - 32 = 364 long; across the piece, its clearance and two 132-wide columns, less a gap: 496 + 264 - 32 = 728.
    expect(besideWaste(over, over.beside!, [measure(100, 364), measure(100, 364), measure(100, 728)])).toBe(0);
    // A column 64 short: SIDE_SHORT_COST times the shortfall times the mean band width, counting the piece as a column.
    expect(besideWaste(over, over.beside!, [measure(100, 300), measure(100, 364), measure(100, 728)])).toBe((SIDE_SHORT_COST * 64 * 264) / 3);
    // A row 32 short of everything under it.
    expect(besideWaste(over, over.beside!, [measure(100, 364), measure(100, 364), measure(100, 696)])).toBe(TOP_SPAN_COST * 32 * over.rowH);
  });

  it('beside: columns end level with the row\'s top, and the row runs from the piece\'s far edge to a gap short of them', () => {
    // A 100-tall row: columns 300 + 96 + 100 = 496; the row 400 + 96 - 32 = 464 long.
    expect(besideWaste(beside, beside.beside!, [measure(100, 496), measure(100, 496), measure(100, 464)])).toBe(0);
    expect(besideWaste(beside, beside.beside!, [measure(100, 496), measure(100, 496), measure(100, 728)])).toBe(TOP_SPAN_COST * 264 * beside.rowH);
  });

  it('without a row the columns are as long as the piece; overflow is charged as everywhere', () => {
    const plain = problem(sizes, [1, 1], { centerW: 496, centerH: 300, beside: { over: false, clearance: 96 } });
    expect(besideWaste(plain, plain.beside!, [measure(100, 300), measure(100, 300)])).toBe(0);
    // Across: 496 + 264 - 32 = 728, 28 more than the room beside the piece.
    expect(besideWaste({ ...plain, maxW: 700 }, plain.beside!, [measure(100, 300), measure(100, 300)])).toBe(OVERFLOW_COST * 28);
    // A row taller than the room above.
    expect(besideWaste({ ...over, roomAbove: 80 }, over.beside!, [measure(100, 364), measure(100, 364), measure(100, 728)])).toBe(OVERFLOW_COST * 20);
  });
});

describe('besideWaste, the capped shape (Task 8)', () => {
  const sizes = [size(100, 100)];
  // The same 400 x 300 piece: columns may be at most 300 + 96 - 32 = 364 long; rows run over the piece and the columns.
  const capped = (rows: number, roomAbove = 300) =>
    problem(sizes, [1, 1, ...new Array<BinRole>(rows).fill('top')], { centerW: 496, centerH: 300, roomAbove, beside: { over: true, clearance: 96, capped: true } });

  it('charges a column past the cap as overflow, and nothing for one under it beyond the shortfall', () => {
    const one = capped(1);
    expect(besideWaste(one, one.beside!, [measure(100, 364), measure(100, 364), measure(100, 728)])).toBe(0);
    expect(besideWaste(one, one.beside!, [measure(100, 380), measure(100, 380), measure(100, 728)])).toBe(2 * OVERFLOW_COST * 16);
    // Two short columns of one length: no shortfall between them, and no charge against the cap.
    expect(besideWaste(one, one.beside!, [measure(100, 200), measure(100, 200), measure(100, 728)])).toBe(0);
  });

  it('takes two rows, each as long as the piece and the columns, their heights and the gap between within the room', () => {
    const two = capped(2);
    expect(besideWaste(two, two.beside!, [measure(100, 364), measure(100, 364), measure(100, 728), measure(100, 728)])).toBe(0);
    expect(besideWaste(two, two.beside!, [measure(100, 364), measure(100, 364), measure(100, 728), measure(100, 696)])).toBe(TOP_SPAN_COST * 32 * two.rowH);
    // 150 + 32 + 150 = 332 against 300 of room above.
    expect(besideWaste(two, two.beside!, [measure(100, 364), measure(100, 364), measure(150, 728), measure(150, 728)])).toBe(OVERFLOW_COST * 32);
  });
});

describe('partition', () => {
  it('finds the columns a person would: equal widths together, equal heights overall', () => {
    // Two 11x14, a 16x20 with a 10x8, in two columns: [11x14, 11x14] and [16x20, 10x8], both 30" tall.
    const sizes = [size(256, 320), size(176, 224), size(176, 224), size(160, 128)];
    const p = problem(sizes, [0, 0]);
    const members = partition(p, [0, 1, 2, 3], { left: 1e6 });
    expect(members.map((m) => [...m].sort()).sort()).toEqual([
      [0, 3],
      [1, 2],
    ]);
  });

  it('never makes the cost worse than the largest-first deal, and gives every bin a frame', () => {
    const sizes = [size(256, 320), size(176, 224), size(176, 224), size(128, 160), size(128, 160), size(128, 160), size(80, 112), size(80, 112), size(192, 192), size(160, 128), size(224, 176), size(112, 80)];
    const order = sizes.map((_, i) => i);
    for (const k of [2, 3, 4, 5]) {
      const p = problem(sizes, new Array<BinRole>(k).fill(0));
      const dealt = partition(p, order, { left: 0 });
      const searched = partition(p, order, { left: 1e6 });
      expect(cost(p, searched)).toBeLessThanOrEqual(cost(p, dealt));
      expect(searched.every((m) => m.length > 0)).toBe(true);
      expect(searched.flat().sort((a, b) => a - b)).toEqual(order);
    }
  });

  it('around a centerpiece with a row above: improves on the deal and keeps the row within the room', () => {
    // The TV wall's ten frames.
    const sizes = [size(256, 320), size(176, 224), size(176, 224), size(224, 176), size(128, 160), size(128, 160), size(192, 192), size(160, 128), size(80, 112), size(112, 80)];
    const order = sizes.map((_, i) => i);
    const p = problem(sizes, [-1, 1, 'top'], { centerW: 940, centerH: 510, roomAbove: 288, rowH: 189 });
    const dealt = partition(p, order, { left: 0 });
    const members = partition(p, order, { left: 1e6 });
    expect(cost(p, members)).toBeLessThan(cost(p, dealt));
    expect(members[2]).not.toContain(0);
    expect(members.flat().sort((a, b) => a - b)).toEqual(order);
  });

  it('keeps a frame too tall for the room out of the row above when it is dealt', () => {
    const sizes = [size(100, 400), size(100, 100), size(100, 100), size(100, 100)];
    const p = problem(sizes, [-1, 1, 'top'], { centerW: 500, centerH: 300, roomAbove: 150 });
    const members = partition(p, [0, 1, 2, 3], { left: 0 });
    expect(members[2]).not.toContain(0);
    // With nowhere else to go it still gets a bin.
    const only = partition(problem(sizes, ['top'], { roomAbove: 150 }), [0, 1, 2, 3], { left: 1e6 });
    expect(only).toEqual([[1, 2, 3, 0].sort((a, b) => flip(sizes)[b]!.h - flip(sizes)[a]!.h || a - b)]);
  });

  it('stops when the budget runs out, wherever it is', () => {
    const sizes = Array.from({ length: 10 }, (_, i) => size(80 + 16 * (i % 5), 100 + 24 * (i % 4)));
    const order = sizes.map((_, i) => i);
    const p = problem(sizes, [0, 0, 0]);
    const full = { left: 1e6 };
    partition(p, order, full);
    const spent = 1e6 - full.left;
    expect(spent).toBeGreaterThan(20);
    for (let cap = 0; cap <= spent; cap++) {
      const budget = { left: cap };
      const members = partition(p, order, budget);
      expect(budget.left).toBeGreaterThanOrEqual(0);
      expect(members.flat().sort((a, b) => a - b)).toEqual(order);
    }
  });

  it('past PAIR_MOVES_UNTIL frames tries single moves and swaps only', () => {
    const few = Array.from({ length: 16 }, (_, i) => size(80 + 16 * (i % 5), 100 + 24 * (i % 4)));
    const many = [...few, size(96, 124)];
    const spent = (sizes: Size[]): number => {
      const budget = { left: 1e7 };
      partition(problem(sizes, [0, 0, 0]), sizes.map((_, i) => i), budget);
      return 1e7 - budget.left;
    };
    expect(spent(many)).toBeLessThan(spent(few));
  });
});
