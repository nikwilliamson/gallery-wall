/** One variant packed: the re-packs (at most two) a region-plan cluster gets when a small fixture keeps it off the line (salon/pack.ts). */
import { describe, expect, it } from 'vitest';
import { grow, roundQ, separation, top } from '../src/salon/box';
import { centreTarget, compositionCentreY } from '../src/salon/centre';
import { canonicalOrder } from '../src/salon/layout';
import { pack, packOnce } from '../src/salon/pack';
import { scoreLayout } from '../src/salon/score';
import { REPACK_FILL_SLACK, REPACK_OFF, REPACKS } from '../src/salon/tuning';
import { makeVariants, variantCount } from '../src/salon/variants';
import { EXAMPLE_MIXES, exampleItems, exampleRuns } from './exampleRoom';

const IN = 16;

describe('pack: re-packs for a region cluster left off the line', () => {
  // Between the doors of the example room, the fixed 12-frame mix: a switch sits mid-area just under the 58" line.
  const run = exampleRuns(exampleItems(EXAMPLE_MIXES[12][0]!)).find((r) => r.id === 'between-doors')!;
  const { env, plan } = run;
  const variants = makeVariants(env, plan, canonicalOrder(run.items), variantCount(run.items.length));
  const off = (frames: Parameters<typeof compositionCentreY>[0]): number => compositionCentreY(frames) - centreTarget(env, plan);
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
    const variant = variants[2]!;
    const once = packOnce(env, plan, variant, 1e9);
    expect(Math.abs(off(once.frames))).toBeLessThanOrEqual(REPACK_OFF);
    // The same packing, with the score `pack` computed carried along for the pool.
    expect(pack(env, plan, variant, 1e9)).toEqual({ ...once, score: scoreLayout(once.frames, env, plan) });
  });

  it('keeps the first packing when the re-pack scores no better', () => {
    // Variant 35 ends 1.46" low; its re-pack does not beat it, so the first frames come back (with both packings' evaluations).
    const variant = variants[35]!;
    const once = packOnce(env, plan, variant, 1e9);
    expect(Math.abs(off(once.frames))).toBeGreaterThan(REPACK_OFF);
    const packed = pack(env, plan, variant, 1e9);
    expect(packed.frames).toEqual(once.frames);
    expect(packed.evaluations).toBeGreaterThan(once.evaluations);
  });

  it('keeps the first packing when the re-pack scores higher but is less compact (fill lower by more than the slack)', () => {
    // Variant 15 ends 3.66" high; its re-pack (targets and focal point lowered) is nearer the line and scores higher, but
    // its fill is 0.10 lower, more than REPACK_FILL_SLACK, so it is not kept.
    const variant = variants[15]!;
    const once = packOnce(env, plan, variant, 1e9);
    expect(off(once.frames)).toBeGreaterThan(3 * IN);
    const dy = roundQ(off(once.frames), env.q);
    const lowered = { ...variant, targets: variant.targets.map((t) => ({ ...t, y: t.y - dy })), lift: variant.lift - dy };
    const again = packOnce(env, plan, lowered, 1e9);
    const [was, now] = [scoreLayout(once.frames, env, plan), scoreLayout(again.frames, env, plan)];
    expect(Math.abs(off(again.frames))).toBeLessThan(Math.abs(off(once.frames)));
    expect(now.total).toBeGreaterThan(was.total);
    expect(now.fill).toBeLessThan(was.fill - REPACK_FILL_SLACK);
    expect(pack(env, plan, variant, 1e9).frames).toEqual(once.frames);
  });

  it('a kept re-pack left more than 1" off is re-packed once more, from where it ended', () => {
    // Variant 30 ends 4.37" high on the switch; under gravity its re-pack grows upward again and ends 2.30" high (kept: it
    // scores higher); the second re-pack, lowered by those 2.30" more, ends 0.61" high and scores higher still.
    const variant = variants[30]!;
    const once = packOnce(env, plan, variant, 1e9);
    const lower = (v: typeof variant, dy: number) => ({ ...v, targets: v.targets.map((t) => ({ ...t, y: t.y - dy })), lift: v.lift - dy });
    const v1 = lower(variant, roundQ(off(once.frames), env.q));
    const r1 = packOnce(env, plan, v1, 1e9);
    const v2 = lower(v1, roundQ(off(r1.frames), env.q));
    const r2 = packOnce(env, plan, v2, 1e9);
    expect(off(once.frames) / IN).toBeCloseTo(4.37, 2);
    expect(off(r1.frames) / IN).toBeCloseTo(2.3, 2);
    expect(off(r2.frames) / IN).toBeCloseTo(0.61, 2);
    const [s0, s1, s2] = [once, r1, r2].map((p) => scoreLayout(p.frames, env, plan));
    expect(s1!.total).toBeGreaterThan(s0!.total);
    expect(s2!.total).toBeGreaterThan(s1!.total);
    const packed = pack(env, plan, variant, 1e9);
    expect(packed.frames).toEqual(r2.frames);
    expect(packed.evaluations).toBe(once.evaluations + r1.evaluations + r2.evaluations);
    // Never a third: REPACKS is 2.
    expect(REPACKS).toBe(2);
  });

  it('keeps the first packing when the re-pack runs out of budget', () => {
    const variant = variants[0]!;
    const once = packOnce(env, plan, variant, 1e9);
    const packed = pack(env, plan, variant, once.evaluations);
    expect(packed.frames).toEqual(once.frames);
  });
});
