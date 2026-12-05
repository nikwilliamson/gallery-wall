import { inches } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc } from './defaults';
import { DEFAULT_LOOK, densityGap, densityOf, lookGap } from './look';

describe('the wall look', () => {
  it('has a gap for each density', () => {
    expect(densityGap('airy')).toBe(inches(6));
    expect(densityGap('balanced')).toBe(inches(4));
    expect(densityGap('packed')).toBe(inches(2));
  });

  it('names the density a gap stands for, or none', () => {
    expect(densityOf(inches(4))).toBe('balanced');
    expect(densityOf(inches(6))).toBe('airy');
    expect(densityOf(inches(2))).toBe('packed');
    expect(densityOf(inches(3))).toBeNull();
  });

  it('never gives a gap under the minimum gap', () => {
    expect(lookGap({ ...DEFAULT_LOOK, gap: inches(1) }, inches(2))).toBe(inches(2));
    expect(lookGap({ ...DEFAULT_LOOK, gap: inches(5) }, inches(2))).toBe(inches(5));
  });

  it('is balanced and mixed by default, and a new wall starts with it', () => {
    expect(DEFAULT_LOOK).toEqual({ styleId: null, layout: 'mixed', size: 'larger', density: 'balanced', gap: inches(4) });
    expect(createEmptyDoc().look).toEqual(DEFAULT_LOOK);
  });
});
