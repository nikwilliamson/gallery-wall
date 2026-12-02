import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import {
  checkAreaSide,
  checkBandFits,
  checkCasing,
  checkCenterline,
  checkDiameterFits,
  checkHeightFits,
  checkLeavesOpening,
  checkRailThickness,
  checkSpacing,
  checkTrimHeight,
  checkTvBezel,
  checkTvDiagonal,
  checkTvSide,
  checkTvUtility,
  checkWidthFits,
  parseHexColor,
  type CheckContext,
} from './validate';

const ctx: CheckContext = { wall: rect(0, 0, inches(144), inches(96)), unit: 'imperial' };
const metric: CheckContext = { ...ctx, unit: 'metric' };

describe('field checks', () => {
  it('lets trim be as tall as the wall, and no taller', () => {
    const check = checkTrimHeight('The baseboard', ctx);
    expect(check(inches(5))).toBeNull();
    expect(check(inches(96))).toBeNull();
    expect(check(inches(97))).toBe('The baseboard can\'t be taller than the wall (96")');
  });

  it('keeps a rail no thicker than it is high', () => {
    const check = checkRailThickness(inches(36), 'imperial');
    expect(check(inches(36))).toBeNull();
    expect(check(inches(37))).toBe('The rail can\'t be thicker than its height (36")');
  });

  it('refuses a door or window bigger than the wall', () => {
    expect(checkWidthFits('A door', ctx)(inches(144))).toBeNull();
    expect(checkWidthFits('A door', ctx)(inches(150))).toBe('A door can\'t be wider than the wall (144")');
    expect(checkHeightFits('A window', ctx)(inches(96))).toBeNull();
    expect(checkHeightFits('A window', ctx)(inches(100))).toBe('A window can\'t be taller than the wall (96")');
  });

  it('writes the limit in the display unit', () => {
    expect(checkWidthFits('A door', metric)(inches(150))).toBe("A door can't be wider than the wall (3658 mm)");
  });

  it('fits a circle both ways', () => {
    expect(checkDiameterFits('A fixture', ctx)(inches(96))).toBeNull();
    expect(checkDiameterFits('A fixture', ctx)(inches(97))).toBe('A fixture can\'t be bigger than the wall (144" × 96")');
  });

  it('keeps casing no wider than its opening', () => {
    expect(checkCasing(inches(36), 'imperial')(inches(3.5))).toBeNull();
    expect(checkCasing(inches(36), 'imperial')(inches(40))).toBe('Casing can\'t be wider than the opening (36")');
  });

  it('keeps the centerline below the ceiling', () => {
    expect(checkCenterline(ctx)(inches(57))).toBeNull();
    expect(checkCenterline(ctx)(inches(96))).toBe('The centerline has to be below the ceiling (96")');
  });

  it('keeps gaps and margins smaller than the wall', () => {
    expect(checkSpacing(ctx)(inches(0))).toBeNull();
    expect(checkSpacing(ctx)(inches(96))).toBeNull();
    expect(checkSpacing(ctx)(inches(97))).toBe('That is bigger than the wall (144" × 96")');
  });

  it('keeps an area at least 12" each way and no bigger than the wall', () => {
    expect(checkAreaSide('w', ctx)(inches(12))).toBeNull();
    expect(checkAreaSide('w', ctx)(inches(144))).toBeNull();
    expect(checkAreaSide('w', ctx)(inches(11))).toBe('An area is at least 12" each way');
    expect(checkAreaSide('w', ctx)(inches(145))).toBe('An area can\'t be wider than the wall (144")');
    expect(checkAreaSide('h', ctx)(inches(96))).toBeNull();
    expect(checkAreaSide('h', ctx)(inches(97))).toBe('An area can\'t be taller than the wall (96")');
  });

  it('holds the ceiling margin to the same limit: it is a margin, set like the edge margin', () => {
    expect(checkSpacing(ctx)(inches(12))).toBeNull();
    expect(checkSpacing(ctx)(inches(97))).not.toBeNull();
  });
});

describe('item field checks', () => {
  const outer = { w: inches(16), h: inches(20) };
  const mat = { color: 'bright-white', top: inches(2), side: inches(2), bottom: inches(3) };

  it('lets moulding and mat through while they leave an opening', () => {
    const check = checkLeavesOpening('that moulding width', (frameWidth) => ({ outer, frameWidth, mat }));
    expect(check(inches(1))).toBeNull();
    expect(check(inches(5.5))).toBeNull();
    expect(check(inches(6))).toBe('The moulding and mat leave no opening at that moulding width');
  });

  it('words it for a frame with no mat', () => {
    const check = checkLeavesOpening('that width', (w) => ({ outer: { w, h: outer.h }, frameWidth: inches(1), mat: null }));
    expect(check(inches(3))).toBeNull();
    expect(check(inches(2))).toBe('The moulding leaves no opening at that width');
  });

  it('wants a band all round to leave a middle', () => {
    const check = checkBandFits('The frame leaves no glass', (band) => ({ size: { w: inches(24), h: inches(36) }, band }));
    expect(check(inches(11.5))).toBeNull();
    expect(check(inches(12))).toBe('The frame leaves no glass');
  });

  it('reads a custom hex colour or says how to write one', () => {
    expect(parseHexColor('#8A6F4D')).toEqual({ ok: true, value: '#8a6f4d' });
    expect(parseHexColor('abc')).toEqual({ ok: true, value: '#aabbcc' });
    expect(parseHexColor('oak')).toEqual({ ok: false, error: 'Enter a hex colour like #8a6f4d' });
  });
});


describe('TV checks', () => {
  const box = { kind: 'cableBox', offset: rect(100, 40, inches(12), inches(8)) } as const;
  const outer = { w: inches(40), h: inches(24) };

  it('a diagonal is above zero, at most 150", and covers what is behind the TV', () => {
    const check = checkTvDiagonal(inches(0.5), 16 / 9, null);
    expect(check(65)).toBeNull();
    expect(check(150)).toBeNull();
    expect(check(0)).toBe('Enter a diagonal greater than zero');
    expect(check(-3)).toBe('Enter a diagonal greater than zero');
    expect(check(Number.NaN)).toBe('Enter a diagonal greater than zero');
    expect(check(150.1)).toBe('A TV can\'t be bigger than 150"');
    expect(check(0.1)).toBeNull();
    // A shape so wide that the screen rounds to no height.
    expect(checkTvDiagonal(inches(0.5), 10, null)(0.1)).toBe('Enter a bigger diagonal');
    // 13": 12.3" x 7.4" with the bezel, not tall enough for an 8" box. 15": 14.1" x 8.4".
    expect(checkTvDiagonal(inches(0.5), 16 / 9, box)(13)).toBe("A TV that small doesn't cover the cable box");
    expect(checkTvDiagonal(inches(0.5), 16 / 9, box)(15)).toBeNull();
  });

  it('a width or height leaves a screen and covers what is behind the TV', () => {
    const width = checkTvSide(inches(0.5), null, (w) => ({ w, h: inches(24) }));
    expect(width(inches(40))).toBeNull();
    expect(width(inches(1))).toBe('The bezel leaves no screen at that size');
    expect(width(inches(1.0625))).toBeNull();
    const marked = checkTvSide(inches(0.5), box, (h) => ({ w: inches(40), h }));
    expect(marked(inches(8))).toBeNull();
    expect(marked(inches(7))).toBe("A TV that small doesn't cover the cable box");
  });

  it('a bezel leaves a screen', () => {
    const lockedOutline = checkTvBezel(() => outer);
    expect(lockedOutline(inches(0))).toBeNull();
    expect(lockedOutline(inches(11.9375))).toBeNull();
    expect(lockedOutline(inches(12))).toBe('A bezel that wide leaves no screen');
  });

  it('the marker stays within the outline', () => {
    const fromLeft = checkTvUtility(box, outer, 'imperial', (x) => ({ ...box.offset, x }));
    expect(fromLeft(inches(0))).toBeNull();
    expect(fromLeft(inches(28))).toBeNull();
    expect(fromLeft(inches(28.0625))).toBe('Cable box (12" × 8") has to stay behind the TV (40" × 24")');
    const fromBottom = checkTvUtility(box, outer, 'imperial', (y) => ({ ...box.offset, y }));
    expect(fromBottom(inches(16))).toBeNull();
    expect(fromBottom(inches(17))).toBe('Cable box (12" × 8") has to stay behind the TV (40" × 24")');
  });
});
