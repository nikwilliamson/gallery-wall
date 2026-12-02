import { inches, rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createTv } from './defaults';
import {
  clampTvUtility,
  DEFAULT_TV_BEZEL,
  gapFromTv,
  TV_CLEARANCE,
  defaultTvUtility,
  diagonalFromOuter,
  parseDiagonal,
  TV_PRESETS,
  TV_UTILITY_SIZES,
  tvAspectOf,
  tvAtDiagonal,
  tvOuterSize,
  tvPresetFor,
  tvPresetSizes,
  tvScreenOf,
  tvScreenSize,
  tvUtilityFits,
  tvWithBezel,
} from './tv';

describe('TV sizes', () => {
  it('offers 43" to 85"', () => {
    expect(TV_PRESETS).toEqual([43, 50, 55, 65, 75, 85]);
    expect(DEFAULT_TV_BEZEL).toBe(8);
  });

  it('turns a diagonal into a 16:9 screen in whole sixteenths', () => {
    // 65": 56.65" x 31.87", which is 906.4 x 509.9 sixteenths.
    expect(tvScreenSize(65)).toEqual({ w: 906, h: 510 });
    expect(TV_PRESETS.map((d) => tvScreenSize(d))).toEqual([
      { w: 600, h: 337 },
      { w: 697, h: 392 },
      { w: 767, h: 431 },
      { w: 906, h: 510 },
      { w: 1046, h: 588 },
      { w: 1185, h: 667 },
    ]);
    // Another shape: a 34" 21:9 ultrawide is about 31.25" x 13.39".
    expect(tvScreenSize(34, 21 / 9)).toEqual({ w: 500, h: 214 });
  });

  it('adds the bezel on every side', () => {
    expect(TV_PRESETS.map((d) => tvOuterSize(d, DEFAULT_TV_BEZEL))).toEqual([
      { w: 616, h: 353 },
      { w: 713, h: 408 },
      { w: 783, h: 447 },
      { w: 922, h: 526 },
      { w: 1062, h: 604 },
      { w: 1201, h: 683 },
    ]);
    expect(tvOuterSize(65, sx(0))).toEqual(tvScreenSize(65));
    expect(tvOuterSize(65, inches(1))).toEqual({ w: 938, h: 542 });
  });

  it('reads the diagonal back off an outline, to one decimal', () => {
    for (const bezel of [sx(0), DEFAULT_TV_BEZEL, sx(5), inches(2)]) {
      for (const d of TV_PRESETS) {
        const outer = tvOuterSize(d, bezel);
        expect(diagonalFromOuter(outer.w, outer.h, bezel)).toBe(d);
        expect(tvPresetFor(outer.w, outer.h, bezel)).toBe(d);
      }
    }
    expect(diagonalFromOuter(inches(41), inches(31), inches(0.5))).toBe(50);
    expect(diagonalFromOuter(inches(42), inches(31), inches(0.5))).toBe(50.8);
    // No screen left: still a diagonal the doc accepts.
    expect(diagonalFromOuter(16, 16, 8)).toBe(0.1);
    expect(tvScreenOf(16, 40, 8)).toBeNull();
    expect(tvScreenOf(922, 526, 8)).toEqual({ w: 906, h: 510 });
  });

  it('a TV that is no preset, or a preset at another bezel, is custom', () => {
    expect(tvPresetFor(922, 526, sx(8))).toBe(65);
    expect(tvPresetFor(922, 526, sx(16))).toBeNull();
    expect(tvPresetFor(920, 526, sx(8))).toBeNull();
    expect(tvPresetSizes(sx(8)).find((p) => p.name === '65"')).toEqual({ name: '65"', w: 922, h: 526 });
  });

  it('treats a screen near 16:9 as 16:9 and keeps any other shape', () => {
    expect(tvAspectOf(922, 526, 8)).toBe(16 / 9);
    expect(tvAspectOf(461, 271, 8)).toBe(16 / 9);
    expect(tvAspectOf(516, 230, 8)).toBeCloseTo(500 / 214, 6);
    expect(tvAspectOf(10, 10, 8)).toBe(16 / 9);
  });

  it('parses a typed diagonal', () => {
    expect(parseDiagonal('65')).toBe(65);
    expect(parseDiagonal(' 64.5" ')).toBe(64.5);
    expect(parseDiagonal('54.96 in')).toBe(55);
    expect(parseDiagonal('.5')).toBe(0.5);
    expect(parseDiagonal('')).toBeNull();
    expect(parseDiagonal('big')).toBeNull();
    expect(parseDiagonal('-5')).toBeNull();
    expect(parseDiagonal('5 ft')).toBeNull();
  });
});

describe('what is behind a TV', () => {
  const outer = { w: 922, h: 526 };

  it('has a fixed marker size per kind', () => {
    expect(TV_UTILITY_SIZES).toEqual({ outlet: { w: 44, h: 72 }, cableBox: { w: inches(12), h: inches(8) } });
  });

  it('starts centred across the TV, in its lower half, on the 1/8" grid', () => {
    const outlet = defaultTvUtility('outlet', outer);
    expect(outlet).toEqual({ kind: 'outlet', offset: rect(440, 96, 44, 72) });
    expect(tvUtilityFits(outlet.offset, outer)).toBe(true);
    // 43": the lower half is 11" tall, the box 8".
    expect(defaultTvUtility('cableBox', { w: 616, h: 353 })).toEqual({ kind: 'cableBox', offset: rect(212, 24, 192, 128) });
    // Too short for the lower half: it sits on the bottom edge.
    expect(defaultTvUtility('cableBox', { w: 400, h: 200 }).offset).toEqual(rect(104, 0, 192, 128));
  });

  it('fits only when it is wholly inside the outline', () => {
    expect(tvUtilityFits(rect(0, 0, 44, 72), outer)).toBe(true);
    expect(tvUtilityFits(rect(878, 454, 44, 72), outer)).toBe(true);
    expect(tvUtilityFits(rect(879, 454, 44, 72), outer)).toBe(false);
    expect(tvUtilityFits(rect(878, 455, 44, 72), outer)).toBe(false);
    expect(tvUtilityFits(rect(-1, 0, 44, 72), outer)).toBe(false);
  });

  it('is brought back inside an outline that shrank, and left alone otherwise', () => {
    const marker = { kind: 'outlet', offset: rect(800, 400, 44, 72) } as const;
    expect(clampTvUtility(marker, outer)).toBe(marker);
    expect(clampTvUtility(marker, { w: 616, h: 353 })).toEqual({ kind: 'outlet', offset: rect(572, 281, 44, 72) });
    expect(clampTvUtility(marker, { w: 20, h: 20 }).offset).toEqual(rect(0, 0, 44, 72));
  });
});

describe('edits that change a TV’s size', () => {
  // A 65" centred on (1153, 913).
  const tv = createTv(rect(692, 650, 922, 526), { label: 'TV 1' });

  it('creates a TV with the diagonal of its screen', () => {
    expect(tv).toMatchObject({ type: 'tv', diagonalInches: 65, bezel: 8, mount: 'flat', utility: null, locked: false, hangPoints: [] });
  });

  it('a new diagonal resizes about the centre, corner on the 1/8" grid, bezel kept', () => {
    // 55": 783 x 447. The exact corner would be (761.5, 689.5).
    expect(tvAtDiagonal(tv, 55)).toEqual({ rect: rect(762, 690, 783, 447), diagonalInches: 55 });
    expect(tvAtDiagonal(tv, 64.5)).toEqual({ rect: rect(696, 652, 915, 522), diagonalInches: 64.5 });
  });

  it('a new diagonal keeps a shape that is not 16:9', () => {
    const wide = createTv(rect(0, 0, 516, 230), {});
    const { rect: r } = tvAtDiagonal(wide, 68);
    // Twice the 34" ultrawide's screen, give or take the rounding of its shape.
    expect(r).toMatchObject({ w: 1016, h: 444 });
  });

  it('a new diagonal brings the marker with it', () => {
    const marked = { ...tv, utility: { kind: 'outlet', offset: rect(860, 440, 44, 72) } as const };
    expect(tvAtDiagonal(marked, 43).utility).toEqual({ kind: 'outlet', offset: rect(572, 281, 44, 72) });
    expect(tvAtDiagonal(marked, 75)).not.toHaveProperty('utility');
  });

  it('a new bezel changes the outline about the centre and leaves the screen', () => {
    expect(tvWithBezel(tv, inches(1))).toEqual({ bezel: 16, rect: rect(684, 642, 938, 542) });
    expect(tvWithBezel(tv, sx(0))).toEqual({ bezel: 0, rect: rect(700, 658, 906, 510) });
  });

  it('a locked TV keeps its outline: the screen gives way, and the diagonal with it', () => {
    const locked = { ...tv, locked: true };
    expect(tvWithBezel(locked, inches(1))).toEqual({ bezel: 16, diagonalInches: 63.6 });
    expect(tvWithBezel(locked, sx(263))).toBeNull();
    expect(tvWithBezel(locked, sx(262))).toEqual({ bezel: 262, diagonalInches: 24.9 });
  });
});

describe('TV clearance', () => {
  it('is 6 inches', () => {
    expect(TV_CLEARANCE).toBe(inches(6));
  });

  it('is the larger of the gap and the clearance', () => {
    expect(gapFromTv(inches(2))).toBe(inches(6));
    expect(gapFromTv(inches(6))).toBe(inches(6));
    expect(gapFromTv(inches(8))).toBe(inches(8));
  });
});
