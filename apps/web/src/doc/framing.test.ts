import { inches, rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createFrame } from './defaults';
import {
  colorName,
  contentSize,
  frameSizeName,
  matInsets,
  nearestFrameSize,
  defaultMat,
  FRAME_COLORS,
  FRAME_SIZES,
  frameOpening,
  frameSize,
  isUniformMat,
  MAT_COLORS,
  matForOpening,
  normalizeHex,
  openingFor,
  orientationOf,
  oriented,
  paletteColor,
  resolveColor,
  sizePresetFor,
  UNKNOWN_COLOR_HEX,
} from './framing';

const size = (w: number, h: number) => ({ w: inches(w), h: inches(h) });

describe('palettes', () => {
  it('offers the PRD frame and mat colours', () => {
    expect(FRAME_COLORS.map((c) => c.id)).toEqual(['black', 'white', 'natural-oak', 'walnut', 'gold', 'silver']);
    expect(MAT_COLORS.map((c) => c.id)).toEqual(['bright-white', 'off-white', 'black']);
    for (const c of [...FRAME_COLORS, ...MAT_COLORS]) expect(c.hex).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('resolves a palette id to its hex and a custom hex to itself', () => {
    expect(resolveColor('walnut')).toBe('#5c3d2a');
    expect(resolveColor('bright-white')).toBe('#ffffff');
    expect(resolveColor('#A1B2C3')).toBe('#a1b2c3');
    expect(resolveColor('#abc')).toBe('#aabbcc');
    expect(resolveColor('black')).toBe(resolveColor('black'));
    expect(resolveColor('no such colour')).toBe(UNKNOWN_COLOR_HEX);
  });

  it('normalizes typed hex colours and rejects anything else', () => {
    expect(normalizeHex(' #ABCDEF ')).toBe('#abcdef');
    expect(normalizeHex('abcdef')).toBe('#abcdef');
    expect(normalizeHex('#f80')).toBe('#ff8800');
    for (const bad of ['', '#12', '#12345', '#1234567', 'red', '#ggg', 'rgb(0,0,0)']) expect(normalizeHex(bad)).toBeNull();
  });

  it('names a stored colour', () => {
    expect(colorName('natural-oak')).toBe('Natural oak');
    expect(colorName('off-white')).toBe('Off-white');
    expect(colorName('#123456')).toBe('#123456');
    expect(paletteColor(MAT_COLORS, 'gold')).toBeNull();
    expect(paletteColor(FRAME_COLORS, 'gold')?.label).toBe('Gold');
  });
});

describe('standard sizes', () => {
  it('lists 6 × 8 through 28 × 40, then the A-series', () => {
    expect(FRAME_SIZES.map((s) => s.id)).toEqual([
      '6x8', '8x10', '8x12', '12x12', '11x14', '12x16', '12x18', '16x16', '16x20', '20x20', '18x24',
      '20x28', '24x32', '24x36', '28x28', '28x40',
      'a4', 'a3', 'a2', 'a1', 'a0',
    ]);
    expect(new Set(FRAME_SIZES.map((s) => s.id)).size).toBe(FRAME_SIZES.length);
  });

  it('stores every size portrait, in whole sixteenths', () => {
    for (const s of FRAME_SIZES) {
      expect(Number.isInteger(s.w) && Number.isInteger(s.h)).toBe(true);
      expect(s.w).toBeLessThanOrEqual(s.h);
      if (s.opening !== null) {
        expect(s.opening.w).toBeLessThan(s.w);
        expect(s.opening.h).toBeLessThan(s.h);
      }
    }
    expect(frameSize('16x20')).toMatchObject({ name: '16 × 20', w: inches(16), h: inches(20) });
  });

  it('rounds A-series millimetres to the nearest sixteenth and keeps the true size in the label', () => {
    const a4 = frameSize('a4');
    expect(a4).toMatchObject({ name: 'A4', label: 'A4 (210 × 297 mm)', w: sx(132), h: sx(187) });
    // Within half a sixteenth (0.8 mm) of the ISO size.
    for (const [id, mm] of [['a3', [297, 420]], ['a2', [420, 594]], ['a1', [594, 841]], ['a0', [841, 1189]]] as const) {
      const s = frameSize(id);
      expect(Math.abs((s?.w ?? 0) * 1.5875 - mm[0])).toBeLessThanOrEqual(0.8);
      expect(Math.abs((s?.h ?? 0) * 1.5875 - mm[1])).toBeLessThanOrEqual(0.8);
    }
    // A4 is matted for A5, which is not a size of its own.
    expect(frameSize('a4')?.opening).toEqual({ w: sx(93), h: sx(132) });
    expect(frameSize('a0')?.opening).toEqual({ w: frameSize('a1')?.w, h: frameSize('a1')?.h });
    expect(frameSize('a5')).toBeNull();
    expect(frameSize('28x40')?.label).toBe('28 × 40 (70 × 100 cm)');
  });

  it('carries the conventional mat openings', () => {
    const openings = Object.fromEntries(FRAME_SIZES.map((s) => [s.id, s.opening]));
    expect(openings['8x10']).toEqual(size(5, 7));
    expect(openings['11x14']).toEqual(size(8, 10));
    expect(openings['16x20']).toEqual(size(11, 14));
    expect(openings['18x24']).toEqual(size(12, 18));
    expect(openings['20x28']).toEqual(size(16, 20));
    expect(openings['28x40']).toEqual(size(20, 28));
    expect(openings['24x36']).toEqual(size(20, 30));
  });

  it('finds the preset for a size either way up', () => {
    expect(sizePresetFor(inches(16), inches(20))).toBe('16x20');
    expect(sizePresetFor(inches(20), inches(16))).toBe('16x20');
    expect(sizePresetFor(sx(132), sx(187))).toBe('a4');
    expect(sizePresetFor(inches(16), inches(21))).toBeNull();
    expect(frameSize(null)).toBeNull();
    expect(frameSize('nope')).toBeNull();
  });

  it('turns a size portrait or landscape', () => {
    expect(oriented(size(16, 20), 'landscape')).toEqual(size(20, 16));
    expect(oriented(size(20, 16), 'portrait')).toEqual(size(16, 20));
    expect(oriented(size(12, 12), 'landscape')).toEqual(size(12, 12));
    expect(orientationOf(size(20, 16))).toBe('landscape');
    expect(orientationOf(size(12, 12))).toBe('portrait');
  });
});

describe('frameOpening', () => {
  const frame = (mat: Parameters<typeof createFrame>[1]) => createFrame(rect(0, 0, inches(16), inches(20)), mat);

  it('is 10 × 13 for a 16 × 20 frame with 1" moulding and a 2" / 2" / 3" mat', () => {
    const item = frame({
      frameWidth: inches(1),
      mat: { color: 'bright-white', top: inches(2), side: inches(2), bottom: inches(3) },
    });
    expect(frameOpening(item)).toEqual(size(10, 13));
  });

  it('is the size inside the moulding when there is no mat', () => {
    expect(frameOpening(frame({ frameWidth: inches(0.75), mat: null }))).toEqual(size(14.5, 18.5));
  });

  it('is null when moulding and mat leave nothing, in either direction', () => {
    expect(frameOpening(frame({ frameWidth: inches(8), mat: null }))).toBeNull();
    expect(
      frameOpening(frame({ frameWidth: inches(1), mat: { color: 'black', top: inches(2), side: inches(7), bottom: inches(2) } })),
    ).toBeNull();
    expect(
      frameOpening(frame({ frameWidth: inches(1), mat: { color: 'black', top: inches(9), side: inches(1), bottom: inches(9.5) } })),
    ).toBeNull();
  });
});

describe('matForOpening', () => {
  it('splits the spare width between the sides and the spare height between top and bottom', () => {
    expect(matForOpening(size(16, 20), inches(1), size(11, 14))).toEqual({
      color: 'bright-white',
      top: inches(2),
      side: inches(1.5),
      bottom: inches(2),
    });
  });

  it('is uniform when frame and opening differ by the same amount both ways', () => {
    const mat = matForOpening(size(20, 24), inches(1), size(16, 20), 'off-white');
    expect(mat).toEqual({ color: 'off-white', top: inches(1), side: inches(1), bottom: inches(1) });
    expect(mat !== null && isUniformMat(mat)).toBe(true);
  });

  it('round-trips through openingFor, giving an odd sixteenth to the bottom', () => {
    const outer = { w: sx(265), h: sx(374) }; // A2
    const opening = { w: sx(187), h: sx(265) }; // A3
    const mat = matForOpening(outer, inches(1), opening);
    expect(mat).toEqual({ color: 'bright-white', top: sx(38), side: sx(23), bottom: sx(39) });
    expect(openingFor(outer, inches(1), mat)).toEqual(opening);
  });

  it('lets the opening keep a sixteenth the two sides cannot share', () => {
    const mat = matForOpening(size(8, 10), sx(8), { w: sx(81), h: inches(7) });
    expect(mat?.side).toBe(15);
    expect(openingFor(size(8, 10), sx(8), mat)).toEqual({ w: sx(82), h: inches(7) });
  });

  it('is null when the opening does not fit, or leaves no mat', () => {
    expect(matForOpening(size(5, 7), inches(1), size(3.5, 5))).toBeNull();
    expect(matForOpening(size(8, 10), inches(1), size(6, 8))).toBeNull();
    expect(matForOpening(size(8, 10), inches(1), { w: sx(0), h: inches(5) })).toBeNull();
    expect(matForOpening(size(8, 10), inches(1), size(6, 9))).toBeNull();
  });
});

describe('defaultMat', () => {
  it("uses the standard size's common opening, turned the way the frame hangs", () => {
    expect(defaultMat(size(16, 20), inches(1), '16x20')).toMatchObject({ top: inches(2), side: inches(1.5), bottom: inches(2) });
    expect(defaultMat(size(20, 16), inches(1), '16x20', 'black')).toEqual({
      color: 'black',
      top: inches(1.5),
      side: inches(2),
      bottom: inches(1.5),
    });
  });

  it('falls back to a uniform 2" mat for a custom size', () => {
    expect(defaultMat(size(17, 23), inches(1), null)).toEqual({
      color: 'bright-white',
      top: inches(2),
      side: inches(2),
      bottom: inches(2),
    });
  });

  it('narrows the fallback so an inch of opening is left, and gives up when none fits', () => {
    // 5 × 7 with 1" moulding: 3" inside, so 6 × 8's common 4" opening cannot fit.
    const mat = defaultMat(size(5, 7), inches(1), '6x8');
    expect(mat).toEqual({ color: 'bright-white', top: inches(1), side: inches(1), bottom: inches(1) });
    expect(openingFor(size(5, 7), inches(1), mat)).toEqual(size(1, 3));
    expect(defaultMat(size(3, 3), inches(1), null)).toBeNull();
  });
});

describe('rotation', () => {
  const mat = { color: 'bright-white', top: inches(2), side: inches(1.5), bottom: inches(3) };

  it('turns the mat with the frame: at 90° the bottom is on the left and the top on the right', () => {
    expect(matInsets(mat)).toEqual({ left: inches(1.5), right: inches(1.5), top: inches(2), bottom: inches(3) });
    expect(matInsets(mat, 90)).toEqual({ left: inches(3), right: inches(2), top: inches(1.5), bottom: inches(1.5) });
    expect(matInsets(null, 90)).toEqual({ left: 0, right: 0, top: 0, bottom: 0 });
  });

  it('gives a rotated frame the same opening, on its side', () => {
    // 16 x 20, 1" moulding: 11 x 13 unrotated.
    expect(openingFor(size(16, 20), inches(1), mat)).toEqual(size(11, 13));
    expect(openingFor(size(20, 16), inches(1), mat, 90)).toEqual(size(13, 11));
    const frame = createFrame(rect(0, 0, inches(20), inches(16)), { mat, rotation: 90 });
    expect(frameOpening(frame)).toEqual(size(13, 11));
    // A mat that only fits one way round.
    const heavy = { color: 'black', top: inches(4), side: inches(1), bottom: inches(5) };
    expect(openingFor(size(10, 12), inches(1), heavy)).toEqual(size(6, 1));
    expect(openingFor(size(10, 12), inches(1), heavy, 90)).toBeNull();
  });

  it('swaps a size between as hung and as made', () => {
    expect(contentSize(size(20, 16))).toEqual(size(20, 16));
    expect(contentSize(size(20, 16), 90)).toEqual(size(16, 20));
  });
});

describe('nearestFrameSize', () => {
  it('finds a standard size within the threshold on both sides, either way up', () => {
    expect(nearestFrameSize(178, 220, 6)).toMatchObject({ size: { id: '11x14' }, w: 176, h: 224 });
    expect(nearestFrameSize(220, 178, 6)).toMatchObject({ size: { id: '11x14' }, w: 224, h: 176 });
    expect(nearestFrameSize(178, 216, 6)).toBeNull();
    expect(nearestFrameSize(192, 192, 0)).toMatchObject({ size: { id: '12x12' }, w: 192, h: 192 });
  });

  it('takes the nearest when two are in range', () => {
    // Between 11 x 14 (176 x 224) and 12 x 16 (192 x 256), nearer the first.
    expect(nearestFrameSize(182, 236, 20)?.size.id).toBe('11x14');
    expect(nearestFrameSize(188, 246, 20)?.size.id).toBe('12x16');
  });

  it('needs a side that is not free to match exactly', () => {
    // 18" wide: 18 x 24 is the only size with that side.
    expect(nearestFrameSize(288, 380, 6, { w: false, h: true })).toMatchObject({ size: { id: '18x24' }, h: 384 });
    expect(nearestFrameSize(286, 380, 6, { w: false, h: true })).toBeNull();
    expect(nearestFrameSize(380, 288, 6, { w: true, h: false })).toMatchObject({ size: { id: '18x24' }, w: 384 });
  });

  it('names a size the way the piece hangs', () => {
    const s = frameSize('11x14');
    if (s === null) throw new Error('no 11x14');
    expect(frameSizeName(s, 176, 224)).toBe('11 × 14');
    expect(frameSizeName(s, 224, 176)).toBe('14 × 11');
    const a4 = frameSize('a4');
    if (a4 === null) throw new Error('no A4');
    expect(frameSizeName(a4, 187, 132)).toBe('A4');
  });
});
