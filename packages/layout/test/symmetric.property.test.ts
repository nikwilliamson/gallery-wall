/**
 * Symmetric's contract as a property. For walls built to mirror (pieces in pairs, sizes on the
 * grid, up to three spares) and for walls that are not: the result is a layout that passes
 * `validatePlacements` or a failure; the same input gives the same output; and a layout that
 * does not carry the `symmetric-fallback` warning is exactly mirror-symmetric about a vertical
 * axis, with every unmatched piece centered on it.
 */
import { rect, sx } from '@salon/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { distribute, validatePlacements, type LayoutItem, type LayoutOptions, type Obstacle } from '../src';
import { pairUp } from '../src/symmetric/pairing';
import { mirrorAxis2, placedFrames, sides } from './symmetric.helpers';

declare const console: { log(...args: unknown[]): void };

const quantumArb = fc.constantFrom(1, 2, 4);

/** Pieces in pairs plus a few spares. Most sizes are whole half inches, so on every grid; some are anything. */
const scenarioArb = quantumArb.chain((quantum) => {
  const onGrid = fc.integer({ min: 2, max: 40 }).map((n) => n * 8);
  const anySize = fc.oneof({ weight: 6, arbitrary: onGrid }, { weight: 1, arbitrary: fc.integer({ min: 0, max: 480 }) });
  const size = fc.record({ w: anySize, h: anySize });
  return fc.record({
    quantum: fc.constant(quantum),
    pairs: fc.array(fc.record({ size, copies: fc.integer({ min: 1, max: 2 }) }), { maxLength: 6 }),
    spares: fc.array(size, { maxLength: 4 }),
    keyed: fc.boolean(),
    zone: fc
      .record({
        x: fc.integer({ min: -200, max: 800 }),
        y: fc.integer({ min: -200, max: 800 }),
        w: fc.integer({ min: 300, max: 4800 }),
        h: fc.integer({ min: 300, max: 2400 }),
      })
      .map((z) => rect(z.x, z.y, z.w, z.h)),
    obstacles: fc.array(
      fc.record({
        x: fc.integer({ min: -400, max: 4000 }),
        y: fc.integer({ min: -400, max: 2400 }),
        // Up to TV and door size, so centerpieces and split walls come up.
        w: fc.integer({ min: 1, max: 1000 }),
        h: fc.integer({ min: 1, max: 1400 }),
        clearance: fc.integer({ min: 0, max: 96 }),
      }),
      { maxLength: 3 },
    ),
    gap: fc.integer({ min: -8, max: 96 }),
    seed: fc.integer({ min: -3, max: 40 }),
    anchorY: fc.option(fc.integer({ min: -200, max: 2400 }), { nil: undefined }),
  });
});

type Scenario = typeof scenarioArb extends fc.Arbitrary<infer T> ? T : never;

function itemsOf(s: Scenario): LayoutItem[] {
  const items: LayoutItem[] = [];
  s.pairs.forEach(({ size, copies }, i) => {
    for (let c = 0; c < 2 * copies; c++) {
      items.push({ id: `p${i}-${c}`, w: sx(size.w), h: sx(size.h), ...(s.keyed ? { pairKey: `k${i}` } : {}) });
    }
  });
  s.spares.forEach((size, i) => items.push({ id: `s${i}`, w: sx(size.w), h: sx(size.h) }));
  // Deal them into five hands, so partners are not neighbours in the input. The sort is stable.
  return items.map((it, i) => ({ it, hand: (i * 7) % 5 })).sort((a, b) => a.hand - b.hand).map(({ it }) => it);
}

describe('symmetric: an exact mirror, a Salon fallback or a failure', () => {
  it('holds for walls built to mirror and for walls that are not', { timeout: 240_000 }, () => {
    const seen = { mirrors: 0, fallbacks: 0, failures: 0, centerpieces: 0, columns: 0 };
    fc.assert(
      fc.property(scenarioArb, (s) => {
        const items = itemsOf(s);
        const obstacles: Obstacle[] = s.obstacles.map((o, i) => ({ id: `o${i}`, rect: rect(o.x, o.y, o.w, o.h), clearance: sx(o.clearance) }));
        const opts: LayoutOptions = {
          mode: 'symmetric',
          gap: sx(s.gap),
          seed: s.seed,
          quantum: sx(s.quantum),
          ...(s.anchorY === undefined ? {} : { anchorY: sx(s.anchorY) }),
        };
        const result = distribute(items, obstacles, s.zone, opts);
        expect(distribute(items, obstacles, s.zone, opts)).toEqual(result);
        if (!result.ok) {
          seen.failures++;
          expect(result.unplaced.length + result.overflowW + result.overflowH).toBeGreaterThan(0);
          return;
        }
        expect(result.placements.map((p) => p.id)).toEqual(items.map((it) => it.id));
        // The engine treats a negative gap as zero and promises that much.
        expect(validatePlacements(items, result.placements, obstacles, s.zone, sx(Math.max(0, s.gap)))).toEqual([]);
        for (const p of result.placements) expect([Math.abs(p.x % s.quantum), Math.abs(p.y % s.quantum)]).toEqual([0, 0]);
        expect(result.variants!.index).toBeLessThan(result.variants!.count);

        if (result.warnings.length > 0) {
          seen.fallbacks++;
          // Salon's own warnings come first: an `off-centerline` when the fallback layout is not centred on the line.
          const salonWarnings = result.warnings.slice(0, -1);
          expect(salonWarnings.every((w) => w.code === 'off-centerline')).toBe(true);
          expect(salonWarnings.length).toBeLessThanOrEqual(1);
          expect(result.warnings.at(-1)).toEqual({ code: 'symmetric-fallback', detail: expect.stringMatching(/\.$/) });
          return;
        }
        if (items.length === 0) return;
        seen.mirrors++;
        const frames = placedFrames(items, result.placements);
        const a2 = mirrorAxis2(frames);
        expect(a2).not.toBeNull();
        const { center, left, right } = sides(frames, a2!);
        expect(left).toHaveLength(right.length);
        // Each pair straddles the axis; the pieces on the axis are the unmatched ones (a zero-width pair can sit on it too).
        const pairing = pairUp(items);
        for (const pair of pairing.pairs) {
          const [l, r] = [frames.find((f) => f.id === pair.left.id)!, frames.find((f) => f.id === pair.right.id)!];
          expect([l.x + r.x + pair.w, l.y]).toEqual([a2, r.y]);
          expect(l.x).toBeLessThanOrEqual(r.x);
        }
        for (const single of pairing.singles) expect(center.map((f) => f.id)).toContain(single.id);
        if (pairing.singles.length > 1) seen.columns++;
        if (obstacles.some((o) => 2 * o.rect.x + o.rect.w === a2 && o.rect.w * o.rect.h >= 144 * 256)) seen.centerpieces++;
      }),
      { numRuns: 300, seed: 20261201 },
    );
    console.log(`symmetric property: ${JSON.stringify(seen)}`);
    // The generator must exercise every outcome, or the property proves little.
    expect(seen.mirrors).toBeGreaterThan(60);
    expect(seen.fallbacks).toBeGreaterThan(40);
    expect(seen.failures).toBeGreaterThan(15);
    expect(seen.columns).toBeGreaterThan(15);
  });
});
