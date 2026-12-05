/**
 * The look options (Task 4 of the look-led Fill): a single row (`maxRows: 1`) under 'mixed', its centred share of the
 * width (`rowSpan`), and a focal frame (`focal`) under 'organic'. A 144" x 96" space, the centerline at 57", the black
 * family's menu. Absent, the options change nothing: fill.harness.test.ts and the other fill tests pin that.
 */
import { rect, sx } from '@salon/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { checkFillRequest, fill, validateFill, type FillAddition, type FillOptions, type FillRequest, type FillSuccess, type MenuSize } from '../src';
import { FOCAL_REACH, SIZE_BAND_SMALL_BELOW } from '../src/fill/tuning';
import { m, req, space } from './fill.helpers';
import { FILL_WALLS } from './fillHarness';
import { FILL_MENU_BLACK } from './fillMenu';

const W = 2304; // 144"
const H = 1536; // 96"
const ANCHOR = 912; // 57"
const CENTRE = W / 2;

/** The 144" x 96" space at a 2" gap, the black menu, up to 40 additions, with `options` on top. */
const wall = (options: Partial<FillOptions> = {}, menu: readonly MenuSize[] = FILL_MENU_BLACK): FillRequest =>
  req({ spaces: [space('wall', rect(0, 0, W, H))], menu, anchorY: sx(ANCHOR), maxAdditions: 40, ...options });

function filled(r: FillRequest): FillSuccess {
  const result = fill(r);
  if (!result.ok) throw new Error(`fill failed: ${result.reason}`);
  expect(validateFill(r, result)).toEqual([]);
  return result;
}

const area = (a: FillAddition): number => a.w * a.h;
const ONE_ROW: Partial<FillOptions> = { look: 'mixed', maxRows: 1 };

describe('maxRows: 1 under mixed', () => {
  it('hangs one row on the centerline, frames of differing heights side by side', () => {
    const heights = new Set<number>();
    for (const seed of [0, 1, 2, 3]) {
      const result = filled(wall({ ...ONE_ROW, seed }));
      expect(result.additions.length, `seed ${seed}`).toBeGreaterThan(1);
      for (const a of result.additions) {
        expect(a.y <= ANCHOR && a.y + a.h >= ANCHOR, `seed ${seed}: ${a.id} crosses the centerline`).toBe(true);
        heights.add(a.h);
      }
      const byX = [...result.additions].sort((a, b) => a.x - b.x);
      for (let k = 1; k < byX.length; k++) expect(byX[k]!.x, `seed ${seed}`).toBeGreaterThanOrEqual(byX[k - 1]!.x + byX[k - 1]!.w);
    }
    expect(heights.size).toBeGreaterThan(1);
  });

  it('with rowSpan 0.5, keeps the row to the middle half of the width', () => {
    for (const seed of [0, 1, 2, 3]) {
      const result = filled(wall({ ...ONE_ROW, rowSpan: 0.5, seed }));
      expect(result.additions.length, `seed ${seed}`).toBeGreaterThan(0);
      const left = Math.min(...result.additions.map((a) => a.x));
      const right = Math.max(...result.additions.map((a) => a.x + a.w));
      expect(right - left, `seed ${seed}`).toBeLessThanOrEqual(W / 2);
      expect(Math.abs((left + right) / 2 - CENTRE), `seed ${seed}`).toBeLessThanOrEqual(16);
      for (const a of result.additions) expect(a.y <= ANCHOR && a.y + a.h >= ANCHOR, `seed ${seed}: ${a.id}`).toBe(true);
    }
  });

  it('with rowSpan 0.5 in a 20"-wide space, places something or says nothing fits, never throws', () => {
    const narrow = req({ spaces: [space('wall', rect(0, 0, 320, H))], menu: FILL_MENU_BLACK, anchorY: sx(ANCHOR), maxAdditions: 40, ...ONE_ROW, rowSpan: 0.5 });
    const result = fill(narrow);
    if (result.ok) expect(result.additions.length).toBeGreaterThan(0);
    else expect(result.reason).toBe('nothing-fits');
  });

  it('with a menu too large for the band, says nothing fits', () => {
    const narrow = req({ spaces: [space('wall', rect(0, 0, 320, H))], menu: [m(200, 260, 1000)], anchorY: sx(ANCHOR), ...ONE_ROW, rowSpan: 0.5 });
    expect(fill(narrow)).toMatchObject({ ok: false, reason: 'nothing-fits' });
  });
});

describe('focal under organic', () => {
  /** Whether some addition of the largest area hangs centred: within FOCAL_REACH of the space's centre and the centerline. */
  const focalOf = (result: FillSuccess): FillAddition | undefined => {
    const most = Math.max(...result.additions.map(area));
    return result.additions.find((a) => area(a) === most && Math.abs(a.x + a.w / 2 - CENTRE) <= FOCAL_REACH && Math.abs(a.y + a.h / 2 - ANCHOR) <= FOCAL_REACH);
  };
  const bandOf = (menu: readonly MenuSize[], id: string): MenuSize['band'] => menu.find((s) => s.id === id)!.band;

  it('hangs a large frame at the centre, the largest added, across 20 seeds', () => {
    for (let seed = 0; seed < 20; seed++) {
      const focal = focalOf(filled(wall({ look: 'organic', focal: true, sizePreference: 'larger', seed })));
      expect(focal, `seed ${seed}`).toBeDefined();
      expect(bandOf(FILL_MENU_BLACK, focal!.sizeId), `seed ${seed}`).toBe('large');
    }
  });

  it('takes the largest size that fits when the menu has no large one', () => {
    const menu = FILL_MENU_BLACK.filter((s) => s.band !== 'large');
    for (const seed of [0, 7]) expect(focalOf(filled(wall({ look: 'organic', focal: true, seed }, menu))), `seed ${seed}`).toBeDefined();
  });

  it('hangs a large size that fits when the largest does not', () => {
    // 34" tall: the 36" x 48" size fits neither way up, the 30" x 40" one fits lying down.
    const low = req({ spaces: [space('wall', rect(0, 0, W, 544))], menu: FILL_MENU_BLACK, anchorY: sx(272), maxAdditions: 40, look: 'organic', focal: true });
    const result = filled(low);
    const most = Math.max(...result.additions.map(area));
    const focal = result.additions.find((a) => area(a) === most && Math.abs(a.x + a.w / 2 - CENTRE) <= FOCAL_REACH)!;
    expect(focal).toBeDefined();
    expect(bandOf(FILL_MENU_BLACK, focal.sizeId)).toBe('large');
    expect(focal.sizeId).toBe('480x640');
  });
});

describe('the options and owned frames', () => {
  const owned = FILL_WALLS.find((w) => w.name === 'owned')!.mustUse;
  const cases: readonly [string, Partial<FillOptions>][] = [
    ['one row', ONE_ROW],
    ['one row, half the width', { ...ONE_ROW, rowSpan: 0.5 }],
    ['focal', { look: 'organic', focal: true }],
  ];

  it('every owned frame still hangs under each option', () => {
    for (const [name, options] of cases) {
      const result = filled({ ...wall(options), mustUse: owned });
      expect(result.placements.map((p) => p.id).sort(), name).toEqual(owned.map((f) => f.id).sort());
      expect(result.additions.length, name).toBeGreaterThan(0);
    }
  });

  it('one row, half the width: owned frames too wide for the band still hang', () => {
    const wide = [{ id: 'w1', w: sx(1024), h: sx(512), home: rect(640, 640, 1024, 512) }];
    const r = { ...wall({ ...ONE_ROW, rowSpan: 0.25 }), mustUse: wide };
    expect(filled(r).placements.map((p) => p.id)).toEqual(['w1']);
  });
});

describe('the options elsewhere', () => {
  it('the grid look ignores them all', () => {
    const base = wall({ look: 'grid' });
    expect(fill({ ...base, options: { ...base.options, maxRows: 1, rowSpan: 0.5, focal: true } })).toEqual(fill(base));
  });

  it('mixed ignores focal, and organic ignores maxRows and rowSpan', () => {
    const mixed = wall({ look: 'mixed' });
    expect(fill({ ...mixed, options: { ...mixed.options, focal: true } })).toEqual(fill(mixed));
    const organic = wall({ look: 'organic' });
    expect(fill({ ...organic, options: { ...organic.options, maxRows: 1, rowSpan: 0.5 } })).toEqual(fill(organic));
  });

  it('every fill of a random space with the options validates', () => {
    const arb = fc.record({
      w: fc.integer({ min: 200, max: 2400 }),
      h: fc.integer({ min: 200, max: 1400 }),
      anchor: fc.double({ min: 0.2, max: 0.8, noNaN: true }),
      option: fc.constantFrom<Partial<FillOptions>>(ONE_ROW, { ...ONE_ROW, rowSpan: 0.5 }, { ...ONE_ROW, rowSpan: 0.2 }, { look: 'organic', focal: true }),
      owned: fc.option(fc.record({ w: fc.integer({ min: 96, max: 400 }), h: fc.integer({ min: 96, max: 400 }) }), { nil: undefined }),
      maxAdditions: fc.integer({ min: 1, max: 40 }),
      seed: fc.integer({ min: 0, max: 20 }),
    });
    fc.assert(
      fc.property(arb, (s) => {
        const r = req({
          spaces: [space('A', rect(0, 0, s.w, s.h))],
          menu: FILL_MENU_BLACK,
          anchorY: sx(Math.round(s.anchor * s.h)),
          mustUse: s.owned === undefined ? [] : [{ id: 'f1', w: sx(s.owned.w), h: sx(s.owned.h), home: rect(0, 0, s.owned.w, s.owned.h) }],
          maxAdditions: s.maxAdditions,
          seed: s.seed,
          ...s.option,
        });
        const result = fill(r);
        if (result.ok) expect(validateFill(r, result)).toEqual([]);
        else expect(['nothing-fits', 'no-room-for-frame']).toContain(result.reason);
      }),
      { numRuns: 25, seed: 4 },
    );
  });
});

describe('checkFillRequest and the options', () => {
  it('refuses a row cap that is not a whole number of at least 1, and a row span outside (0, 1]', () => {
    expect(() => checkFillRequest(wall({ maxRows: 0 }))).toThrow(RangeError);
    expect(() => checkFillRequest(wall({ maxRows: 1.5 }))).toThrow(/maxRows/);
    expect(() => checkFillRequest(wall({ rowSpan: 1.5 }))).toThrow(RangeError);
    expect(() => checkFillRequest(wall({ rowSpan: 0 }))).toThrow(/rowSpan/);
    expect(() => checkFillRequest(wall({ rowSpan: Number.NaN }))).toThrow(/rowSpan/);
    expect(checkFillRequest(wall({ maxRows: 1, rowSpan: 1, focal: true }))).toBeNull();
  });
});

describe("'larger' under the looser looks", () => {
  it('hangs no small frames (long side under 14") on an open wall, and still covers over half of it', () => {
    for (const look of ['mixed', 'organic'] as const) {
      for (const seed of [0, 1, 2, 3]) {
        const result = filled(wall({ look, sizePreference: 'larger', maxAdditions: 500, seed }));
        const small = result.additions.filter((a) => Math.max(a.w, a.h) < SIZE_BAND_SMALL_BELOW);
        expect(small, `${look} seed ${seed}`).toEqual([]);
        expect(result.spaces[0]?.coverage ?? 0, `${look} seed ${seed}`).toBeGreaterThan(0.5);
      }
    }
  });
});
