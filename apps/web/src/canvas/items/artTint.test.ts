import { describe, expect, it } from 'vitest';
import { canvasTheme } from '../theme';
import { artTint } from './artTint';

const T = canvasTheme.artTints;
const ids100 = Array.from({ length: 100 }, (_, i) => `item-${i}`);

/** WCAG relative luminance of a `#rrggbb` colour. */
function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe('artTint', () => {
  it('is stable for an id', () => expect(artTint('abc', T)).toBe(artTint('abc', T)));

  it('uses every tint across many ids', () => expect(new Set(ids100.map((id) => artTint(id, T))).size).toBe(4));

  it('returns a tint for an empty id', () => expect(T).toContain(artTint('', T)));

  it.each(T)('keeps the item label at 4.5:1 or better on %s', (tint) => {
    expect(contrast(canvasTheme.itemLabelFill, tint)).toBeGreaterThanOrEqual(4.5);
  });
});
