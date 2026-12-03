import { describe, expect, it } from 'vitest';
import { areaCombo, comboCount, comboIndex, comboSeeds } from './shuffleCombos';

describe('shuffleCombos', () => {
  it('walks every combination once, whatever the pool sizes, and comboIndex inverts it', () => {
    expect([0, 1, 2, 3, 4, 5].map((k) => comboSeeds(k, [3, 2]))).toEqual([[0, 0], [1, 1], [2, 0], [0, 1], [1, 0], [2, 1]]);
    expect(comboCount([5, 1, 4])).toBe(20);
    for (const pools of [[5, 1, 4], [3, 2], [1, 1], [4]]) {
      const n = comboCount(pools);
      const seen = new Set<string>();
      for (let k = 0; k < n; k++) {
        const seeds = comboSeeds(k, pools);
        expect(comboIndex(seeds, pools)).toBe(k);
        seen.add(seeds.join(','));
      }
      expect(seen.size).toBe(n);
    }
  });

  it('knows the pools only when every area says its own', () => {
    const area = (count: number, index = 0, pieces = 3) => ({ pieces, variants: { index, count } });
    expect(areaCombo([area(3, 1), area(2, 1)], 'salon')).toEqual({ pools: [3, 2], indices: [1, 1] });
    expect(areaCombo([area(3), { pieces: 0 }, { pieces: 2, mode: 'row' as const }], 'salon')).toEqual({ pools: [3, 1, 1], indices: [0, 0, 0] });
    expect(areaCombo([area(3), { pieces: 2 }], 'salon')).toBeNull();
  });
});
