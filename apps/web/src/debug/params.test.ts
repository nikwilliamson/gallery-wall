import { sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import {
  badgeText,
  DEFAULT_PARAMS,
  describeViolation,
  fmtInches,
  isRepeat,
  parseParams,
  variantLabel,
  violatingIds,
} from './params';

describe('parseParams', () => {
  it('converts the defaults to sixteenths', () => {
    expect(parseParams(DEFAULT_PARAMS)).toEqual({
      ok: true,
      value: { gap: 32, anchorY: 912, rowAlign: 'center', seed: 0, seeds: 1 },
    });
  });

  it('rounds inches to the nearest sixteenth', () => {
    const result = parseParams({ ...DEFAULT_PARAMS, gap: '1.3' });
    expect(result.ok && result.value.gap).toBe(21);
  });

  it('rejects blanks, negatives and out-of-range counts', () => {
    expect(parseParams({ ...DEFAULT_PARAMS, gap: '' })).toMatchObject({ ok: false });
    expect(parseParams({ ...DEFAULT_PARAMS, gap: '-1' })).toMatchObject({ ok: false });
    expect(parseParams({ ...DEFAULT_PARAMS, anchorY: 'abc' })).toMatchObject({ ok: false });
    expect(parseParams({ ...DEFAULT_PARAMS, seed: '1.5' })).toMatchObject({ ok: false });
    expect(parseParams({ ...DEFAULT_PARAMS, seeds: '0' })).toMatchObject({ ok: false });
    expect(parseParams({ ...DEFAULT_PARAMS, seeds: '65' })).toMatchObject({ ok: false });
  });
});

describe('formatting', () => {
  it('formats sixteenths as inches', () => {
    expect(fmtInches(40)).toBe('2.5"');
    expect(fmtInches(0)).toBe('0"');
    expect(fmtInches(1)).toBe('0.0625"');
  });

  it('writes the badge text', () => {
    expect(badgeText(0)).toBe('0 overlaps');
    expect(badgeText(1)).toBe('1 violation');
    expect(badgeText(3)).toBe('3 violations');
  });

  it('describes violations and collects the ids involved', () => {
    const overlap = { kind: 'item-gap', a: 'a', b: 'b', separation: sx(-8) } as const;
    const near = { kind: 'obstacle-clearance', id: 'c', obstacle: 'vent', separation: sx(16) } as const;
    expect(describeViolation(overlap)).toBe('a and b overlap by 0.5"');
    expect(describeViolation(near)).toBe('c is only 1" from vent');
    expect(violatingIds([overlap, near, { kind: 'missing', id: 'd' }])).toEqual(new Set(['a', 'b', 'c', 'd']));
  });
});

describe('Salon variants', () => {
  it('labels a ranked layout counting from one', () => {
    expect(variantLabel({ index: 0, count: 16 })).toBe('layout 1 of 16');
    expect(variantLabel({ index: 15, count: 16 })).toBe('layout 16 of 16');
    expect(variantLabel(undefined)).toBe('');
  });

  it('flags a seed that wraps around to a layout already shown', () => {
    const indexes = [0, 1, 2, 0, undefined, 1, undefined];
    expect(indexes.map((_, i) => isRepeat(indexes, i))).toEqual([false, false, false, true, false, true, false]);
  });
});
