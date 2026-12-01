import { inches, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { formatDocLength, formatDocSize, parseSize } from './display';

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
