import { inches, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { describeWall, formatDocLength, formatDocSize, formatShapeSize, parseDistance, parsePosition, parseSize } from './display';

describe('formatDocLength', () => {
  it('shows imperial lengths to the sixteenth, so nothing stored is hidden', () => {
    expect(formatDocLength(inches(144), 'imperial')).toBe('144"');
    expect(formatDocLength(sx(915), 'imperial')).toBe('57 3/16"');
  });

  it('shows metric lengths in whole millimetres', () => {
    expect(formatDocLength(inches(144), 'metric')).toBe('3658 mm');
    expect(formatDocLength(inches(96), 'metric')).toBe('2438 mm');
  });

  it('formats a size as width × height', () => {
    expect(formatDocSize(inches(144), inches(96), 'imperial')).toBe('144" × 96"');
    expect(formatDocSize(inches(144), inches(96), 'metric')).toBe('3658 mm × 2438 mm');
  });
});

describe('parseSize', () => {
  it('reads a bare number in the display unit', () => {
    expect(parseSize('120', 'imperial')).toEqual({ ok: true, value: inches(120) });
    expect(parseSize('2540', 'metric')).toEqual({ ok: true, value: inches(100) });
  });

  it('reads explicit units whatever the display unit', () => {
    expect(parseSize("10'", 'imperial')).toEqual({ ok: true, value: inches(120) });
    expect(parseSize("10'", 'metric')).toEqual({ ok: true, value: inches(120) });
    expect(parseSize('3 m', 'imperial')).toEqual({ ok: true, value: sx(1890) });
  });

  it('round-trips what formatDocLength shows', () => {
    for (const unit of ['imperial', 'metric'] as const) {
      const shown = formatDocLength(inches(120), unit);
      expect(parseSize(shown, unit)).toEqual({ ok: true, value: inches(120) });
    }
  });

  it('rejects zero, negative values and anything that rounds to zero', () => {
    for (const input of ['0', '-12', '-1/16', '0.01', '0 mm']) {
      expect(parseSize(input, 'imperial')).toEqual({ ok: false, error: 'Enter a size greater than zero' });
    }
  });

  it('passes parse errors through', () => {
    expect(parseSize('', 'imperial')).toEqual({ ok: false, error: 'Enter a length' });
    expect(parseSize('abc', 'imperial').ok).toBe(false);
  });
});

describe('parseDistance', () => {
  it('accepts zero and positive values', () => {
    expect(parseDistance('0', 'imperial')).toEqual({ ok: true, value: 0 });
    expect(parseDistance('3 1/2', 'imperial')).toEqual({ ok: true, value: 56 });
  });

  it('rejects negatives and nonsense', () => {
    expect(parseDistance('-1', 'imperial')).toEqual({ ok: false, error: 'Enter a value that is not negative' });
    expect(parseDistance('far', 'imperial').ok).toBe(false);
  });
});

describe('formatShapeSize', () => {
  it('gives a rectangle as width by height and a circle as a diameter', () => {
    expect(formatShapeSize('rect', sx(44), sx(72), 'imperial')).toBe('2 3/4" × 4 1/2"');
    expect(formatShapeSize('circle', sx(88), sx(88), 'imperial')).toBe('5 1/2" dia.');
    expect(formatShapeSize('circle', sx(88), sx(88), 'metric')).toBe('140 mm dia.');
  });
});

describe('parsePosition', () => {
  it('takes any length, negative included', () => {
    expect(parsePosition('-3 1/2', 'imperial')).toEqual({ ok: true, value: inches(-3.5) });
    expect(parsePosition('0', 'imperial')).toEqual({ ok: true, value: 0 });
    expect(parsePosition('left', 'imperial').ok).toBe(false);
  });
});

describe('describeWall', () => {
  it('names an empty wall by its name and size', () => {
    expect(describeWall('Hall', inches(144), inches(96), 'imperial', 0, 0)).toBe('Hall: wall 144" wide by 96" high');
    expect(describeWall('Hall', inches(144), inches(96), 'metric', 0, 0)).toBe('Hall: wall 3658 mm wide by 2438 mm high');
  });

  it('adds how many pieces there are, and how many have a collision warning', () => {
    expect(describeWall('Hall', inches(144), inches(96), 'imperial', 1, 0)).toBe('Hall: wall 144" wide by 96" high, 1 piece');
    expect(describeWall('Hall', inches(144), inches(96), 'imperial', 12, 0)).toBe('Hall: wall 144" wide by 96" high, 12 pieces');
    expect(describeWall('Hall', inches(144), inches(96), 'imperial', 12, 2)).toBe('Hall: wall 144" wide by 96" high, 12 pieces, 2 with a collision warning');
  });
});
