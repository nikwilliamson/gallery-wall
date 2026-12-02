import { describe, expect, it } from 'vitest';
import { layerRowAt } from './order';

describe('layerRowAt', () => {
  it('is the row under the pointer, held inside the list', () => {
    expect(layerRowAt(0, 28, 5)).toBe(0);
    expect(layerRowAt(27.9, 28, 5)).toBe(0);
    expect(layerRowAt(28, 28, 5)).toBe(1);
    expect(layerRowAt(130, 28, 5)).toBe(4);
    expect(layerRowAt(999, 28, 5)).toBe(4);
    expect(layerRowAt(-40, 28, 5)).toBe(0);
  });

  it('is row 0 for an empty list or a row with no height', () => {
    expect(layerRowAt(50, 28, 0)).toBe(0);
    expect(layerRowAt(50, 0, 5)).toBe(0);
  });
});
