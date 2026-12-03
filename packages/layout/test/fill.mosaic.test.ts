import { rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { fill, sameFill, validateFill, type FillBox, type FillRequest, type FillSuccess } from '../src';
import { STRETCH_MAX } from '../src/fill/tuning';
import { at, frame, m, obstacle, req, space } from './fill.helpers';

/**
 * The 8x10, 11x14, 16x20 and 18x24 outer sizes and four more common ones (5x7, a wider 11x14, 12x12, a wider
 * 16x20), each may hang either way up. With the first four alone a 60" x 40" mosaic closes at about 60%.
 */
const MENU = [
  m(112, 144, 1000, { turnable: true }),
  m(144, 176, 1500, { turnable: true }),
  m(176, 224, 2500, { turnable: true }),
  m(208, 256, 3000, { turnable: true }),
  m(224, 224, 2800, { turnable: true }),
  m(256, 320, 4500, { turnable: true }),
  m(288, 352, 5000, { turnable: true }),
  m(304, 400, 6000, { turnable: true }),
];
/** A clear 60" x 40" space. */
const CLEAR = req({ spaces: [space('A', rect(0, 0, 960, 640))], menu: MENU });

function ok(r: ReturnType<typeof fill>): FillSuccess {
  if (!r.ok) throw new Error(`fill failed: ${r.reason}`);
  return r;
}

/** Every frame of a fill as boxes, for sameFill. */
const boxes = (q: FillRequest, r: FillSuccess): FillBox[] => [
  ...r.placements.map((p) => {
    const f = q.mustUse.find((g) => g.id === p.id)!;
    return { x: p.x, y: p.y, w: f.w, h: f.h, added: false, sizeId: null, stretch: 0 };
  }),
  ...r.additions.map((a) => ({ x: a.x, y: a.y, w: a.w, h: a.h, added: true, sizeId: a.sizeId, stretch: 0 })),
];

describe('fill: mosaic', () => {
  it('tiles a clear 60" × 40" space with menu sizes, evenly spaced', () => {
    const r = ok(fill(CLEAR));
    expect(validateFill(CLEAR, r)).toEqual([]);
    const ids = new Set(MENU.map((s) => s.id));
    expect(r.additions.every((a) => ids.has(a.sizeId))).toBe(true);
    expect(r.spaces[0]!.coverage).toBeGreaterThanOrEqual(0.7);
    // Each cell to the nearest cell above it that shares some of its width.
    for (const a of r.additions) {
      const above = r.additions.filter((b) => b.y >= a.y + a.h && b.x < a.x + a.w && a.x < b.x + b.w).map((b) => b.y - (a.y + a.h));
      if (above.length === 0) continue;
      const gap = Math.min(...above);
      expect(gap).toBeGreaterThanOrEqual(32);
      expect(gap).toBeLessThanOrEqual(32 + STRETCH_MAX + 2);
    }
  });

  it('uses every must-use frame at its size and orientation', () => {
    const q = { ...CLEAR, mustUse: [frame('f1', 160, 200, at(100, 100)), frame('f2', 200, 160, at(500, 300))] };
    const r = ok(fill(q));
    expect(r.placements.map((p) => p.id).sort()).toEqual(['f1', 'f2']);
    expect(validateFill(q, r)).toEqual([]);
  });

  it('keeps a fill under the budget, and says the budget limited it', () => {
    const r = ok(fill({ ...CLEAR, options: { ...CLEAR.options, budgetCents: 20000 } }));
    expect(r.costCents).toBeLessThanOrEqual(20000);
    expect(r.limitedBy).toContain('budget');
  });

  it('adds at most maxAdditions', () => {
    const r = ok(fill({ ...CLEAR, options: { ...CLEAR.options, maxAdditions: 5 } }));
    expect(r.additions.length).toBeLessThanOrEqual(5);
    expect(r.limitedBy).toContain('items');
  });

  it('two spaces share a cap and a budget by size: both get frames, and the total keeps to both', () => {
    const q = req({ menu: MENU, budgetCents: 30000, maxAdditions: 8 });
    const r = ok(fill(q));
    expect(validateFill(q, r)).toEqual([]);
    expect(new Set(r.additions.map((a) => a.spaceId))).toEqual(new Set(['A', 'B']));
    expect(r.costCents).toBeLessThanOrEqual(30000);
    expect(r.additions.length).toBeLessThanOrEqual(8);
  });

  it('is deterministic and the seed picks seed mod count', () => {
    const r = ok(fill(CLEAR));
    expect(fill(CLEAR)).toEqual(r);
    const seeded = (seed: number) => fill({ ...CLEAR, options: { ...CLEAR.options, seed } });
    expect(seeded(r.variants.count + 1)).toEqual(seeded(1));
  });

  it('Shuffle: seeds 0..count-1 are pairwise different fills', () => {
    const { count } = ok(fill(CLEAR)).variants;
    expect(count).toBeGreaterThanOrEqual(2);
    const all = Array.from({ length: count }, (_, seed) => boxes(CLEAR, ok(fill({ ...CLEAR, options: { ...CLEAR.options, seed } }))));
    for (let i = 0; i < count; i++) for (let j = i + 1; j < count; j++) expect(sameFill(all[i]!, all[j]!)).toBe(false);
  });

  it('says nothing fits, and why', () => {
    expect(fill(req({ spaces: [space('A', rect(0, 0, 160, 160))], menu: [m(144, 176, 1500)] }))).toEqual({
      ok: false,
      reason: 'nothing-fits',
      largestClear: { w: 160, h: 160 },
      smallestSize: { w: 144, h: 176 },
    });
  });

  it('names the first owned frame that does not fit with the ones before it', () => {
    // Each 50" x 30" frame fits the 60" x 40" space alone; no two fit together.
    const big = ['a', 'b', 'c'].map((id) => frame(id, 800, 480, at(0, 0)));
    expect(fill({ ...CLEAR, mustUse: big })).toEqual({ ok: false, reason: 'no-room-for-frame', spaceId: 'A', frameId: 'b' });
  });

  it('an owned frame outside every area goes to the nearest area with room', () => {
    // Between A (0..800) and B (1600..2400), nearer A.
    const q = req({ menu: MENU, mustUse: [frame('f1', 160, 200, at(1000, 300))] });
    const r = ok(fill(q));
    expect(r.spaces.find((s) => s.id === 'A')!.mustUse).toEqual(['f1']);
    const p = r.placements.find((x) => x.id === 'f1')!;
    expect(p.x >= 0 && p.x + 160 <= 800).toBe(true);
    expect(validateFill(q, r)).toEqual([]);
  });

  it("kept frames are never moved, and the mosaic meets the kept group's edges", () => {
    const kept = { ...obstacle('kept', rect(640, 200, 320, 400), 32), role: 'piece' as const };
    const q = req({ spaces: [space('A', rect(0, 0, 1600, 800))], obstacles: [kept], menu: MENU });
    const r = ok(fill(q));
    expect(r.placements.some((p) => p.id === 'kept')).toBe(false);
    expect(r.additions.some((a) => a.x + a.w === 640 - 32 || a.x === 960 + 32)).toBe(true);
    expect(validateFill(q, r)).toEqual([]);
  });

  it('a floor line: no addition below it, an owned frame below it keeps its home, a space wholly below it takes nothing', () => {
    const low = frame('low', 160, 200, at(400, 64));
    const q = req({
      spaces: [space('A', rect(0, 0, 960, 960)), space('B', rect(1200, 0, 960, 300))],
      menu: MENU,
      mustUse: [low],
      maxAdditions: 40,
      floorY: sx(384),
    });
    const r = ok(fill(q));
    expect(validateFill(q, r)).toEqual([]);
    expect(r.additions.length).toBeGreaterThan(0);
    expect(r.additions.every((a) => a.y >= 384 && a.spaceId === 'A')).toBe(true);
    expect(r.placements).toContainEqual({ id: 'low', x: 400, y: 64 });
    // The only space wholly below the line: nothing fits.
    expect(fill({ ...q, spaces: [q.spaces[1]!], mustUse: [] })).toMatchObject({ ok: false, reason: 'nothing-fits' });
  });

  it('every position is on the 1/8" grid', () => {
    const odd = [m(145, 177, 1500, { turnable: true }), m(177, 225, 2500, { turnable: true })];
    const q = req({ spaces: [space('A', rect(3, 5, 961, 643))], menu: odd, mustUse: [frame('f1', 161, 201, at(101, 101))] });
    const r = ok(fill(q));
    expect([...r.placements, ...r.additions].every((p) => p.x % 2 === 0 && p.y % 2 === 0)).toBe(true);
    expect(validateFill(q, r)).toEqual([]);
  });
});
