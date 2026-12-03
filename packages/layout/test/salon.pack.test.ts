/** One variant packed: the one re-pack a region-plan cluster gets when a small fixture keeps it off the line (salon/pack.ts). */
import { describe, expect, it } from 'vitest';
import { grow, roundQ, separation, top } from '../src/salon/box';
import { centreTarget, compositionCentreY } from '../src/salon/centre';
import { canonicalOrder } from '../src/salon/layout';
import { pack, packOnce } from '../src/salon/pack';
import { scoreLayout } from '../src/salon/score';
import { REPACK_FILL_SLACK, REPACK_OFF } from '../src/salon/tuning';
import { makeVariants, variantCount } from '../src/salon/variants';
import { EXAMPLE_MIXES, exampleItems, exampleRuns } from './exampleRoom';

const IN = 16;

describe('pack: one re-pack for a region cluster left off the line', () => {
  // Between the doors of the example room, the fixed 12-frame mix: a switch sits mid-area just under the 58" line.
  const run = exampleRuns(exampleItems(EXAMPLE_MIXES[12][0]!)).find((r) => r.id === 'between-doors')!;
  const { env, plan } = run;
  const variants = makeVariants(env, plan, canonicalOrder(run.items), variantCount(run.items.length));
  const off = (frames: Parameters<typeof compositionCentreY>[0]): number => compositionCentreY(frames, null) - centreTarget(env, plan);
  const sw = env.fixtures.find((f) => f.id === 'switch')!;

  it('a cluster resting on the switch\'s keep-out ends within 1" of the line after the re-pack', () => {
    expect(plan.mode).toBe('region');
    const variant = variants[4]!;
    const first = packOnce(env, plan, variant, 1e9);
    // Packed once, a frame stands on the switch's keep-out and the visual centre is over 4" high: recenter cannot slide it down.
    expect(first.frames.some((f) => f.y === top(grow(sw.box, sw.clearance)) && separation(f, sw.box) === sw.clearance)).toBe(true);
    expect(off(first.frames)).toBeGreaterThan(4 * IN);
    const packed = pack(env, plan, variant, 1e9);
    expect(Math.abs(off(packed.frames))).toBeLessThanOrEqual(IN);
    // The re-pack spent its own evaluations, won on the score the pool ranks by, and is no less compact.
    expect(packed.evaluations).toBeGreaterThan(first.evaluations);
    expect(scoreLayout(packed.frames, env, plan).total).toBeGreaterThan(scoreLayout(first.frames, env, plan).total);
    expect(scoreLayout(packed.frames, env, plan).fill).toBeGreaterThanOrEqual(scoreLayout(first.frames, env, plan).fill);
    expect(pack(env, plan, variant, 1e9)).toEqual(packed);
  });

  it('a variant already within 1" is not re-packed', () => {
    const variant = variants[1]!;
    const once = packOnce(env, plan, variant, 1e9);
    expect(Math.abs(off(once.frames))).toBeLessThanOrEqual(REPACK_OFF);
    expect(pack(env, plan, variant, 1e9)).toEqual(once);
  });

  it('keeps the first packing when the re-pack scores no better', () => {
    // Variant 5 ends 3.95" low; its re-pack does not beat it, so the first frames come back (with both packings' evaluations).
    const variant = variants[5]!;
    const once = packOnce(env, plan, variant, 1e9);
    expect(Math.abs(off(once.frames))).toBeGreaterThan(REPACK_OFF);
    const packed = pack(env, plan, variant, 1e9);
    expect(packed.frames).toEqual(once.frames);
    expect(packed.evaluations).toBeGreaterThan(once.evaluations);
  });

  it('keeps the first packing when the re-pack scores higher but is less compact (fill lower by more than the slack)', () => {
    // Variant 3 ends 4.52" high; its re-pack (targets and focal point lowered) is nearer the line and scores higher, but
    // its fill is 0.08 lower, more than REPACK_FILL_SLACK, so it is not kept.
    const variant = variants[3]!;
    const once = packOnce(env, plan, variant, 1e9);
    expect(off(once.frames)).toBeGreaterThan(4 * IN);
    const dy = roundQ(off(once.frames), env.q);
    const lowered = { ...variant, targets: variant.targets.map((t) => ({ ...t, y: t.y - dy })), lift: variant.lift - dy };
    const again = packOnce(env, plan, lowered, 1e9);
    const [was, now] = [scoreLayout(once.frames, env, plan), scoreLayout(again.frames, env, plan)];
    expect(Math.abs(off(again.frames))).toBeLessThan(Math.abs(off(once.frames)));
    expect(now.total).toBeGreaterThan(was.total);
    expect(now.fill).toBeLessThan(was.fill - REPACK_FILL_SLACK);
    expect(pack(env, plan, variant, 1e9).frames).toEqual(once.frames);
  });

  it('keeps the first packing when the re-pack runs out of budget', () => {
    const variant = variants[0]!;
    const once = packOnce(env, plan, variant, 1e9);
    const packed = pack(env, plan, variant, once.evaluations);
    expect(packed.frames).toEqual(once.frames);
  });
});
