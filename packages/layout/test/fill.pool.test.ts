/**
 * Shuffle's pool: each step shows a fill that changes most of the wall, not one that differs from the last in a corner.
 */
import { rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import type { FillLook } from '../src';
import { FILL_WALLS, fillRequestFor, runFill } from './fillHarness';
import { FILL_MENU_BLACK } from './fillMenu';

const plain = FILL_WALLS.find((w) => w.name === 'example-room')!;
/** The example room as the app sends it: with its TV, a piece the fill keeps 6" clear of. */
const room = { ...plain, obstacles: [...plain.obstacles, { id: 'tv', rect: rect(2936, 462, 778, 446), clearance: sx(96), role: 'piece' as const }] };
/** At 4", the app's default gap: the example room's panels are then too narrow for two large frames side by side. */
const GAP = sx(64);
const STEPS = 6;

/** The share of a step's frames that hang where a frame hung in the fill before it, on average over the first STEPS steps. */
function keptPerStep(look: FillLook): number {
  const base = fillRequestFor(room, 'mosaic', 'larger', FILL_MENU_BLACK);
  const key = (a: { x: number; y: number; w: number; h: number }): string => `${a.x},${a.y},${a.w},${a.h}`;
  let before: Set<string> | null = null;
  let kept = 0;
  for (let seed = 0; seed <= STEPS; seed++) {
    const { result } = runFill({ ...base, options: { ...base.options, look, gap: GAP, seed } });
    if (!result.ok) throw new Error(result.reason);
    if (before !== null) kept += result.additions.filter((a) => before!.has(key(a))).length / result.additions.length;
    before = new Set(result.additions.map(key));
  }
  return kept / STEPS;
}

describe('Shuffle on the example room', () => {
  for (const look of ['mixed', 'organic'] as const) {
    it(`${look}: each fill moves almost every frame of the one before`, () => {
      // Each candidate taking its own outline keeps this low; with one outline for all, about a fifth of the frames stay
      // put. 'larger' holds to frames 14" or more on the long side (LOOSE_SMALLEST), and on these narrow panels so few
      // sizes leave fewer outlines to differ: mixed keeps about 0.14 and organic about 0.19, against near 0 with all sizes.
      expect(keptPerStep(look)).toBeLessThan(0.25);
    }, 120_000);
  }
});
