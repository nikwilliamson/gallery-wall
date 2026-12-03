/** The visual centre of a Salon arrangement and the height it aims for (salon/centre.ts). */
import { rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import type { Box } from '../src/salon/box';
import { centreTarget, compositionCentreY, focalObject } from '../src/salon/centre';
import { choosePlan, type Fixture, type Plan } from '../src/salon/plan';
import { FOCAL_PIECE_WEIGHT } from '../src/salon/tuning';
import { envOf, IN, item, obstacle, piece, SQUARE } from './salon.helpers';

const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h });
/** A TV-sized staying object at `b`, as `makeEnv` would make it (no role: a plain large obstacle). */
const tvFixture = (b: Box): Fixture => ({ id: 'tv', box: b, clearance: 96, large: true, void: false });

describe('compositionCentreY', () => {
  it('is the area-weighted centre of the frames', () => {
    expect(compositionCentreY([box(0, 0, 160, 160), box(0, 320, 160, 480)], null)).toBe((25600 * 80 + 76800 * 560) / 102400); // 440
  });

  it('leaves the focal staying piece out: FOCAL_PIECE_WEIGHT is 0 by the owner-level ruling', () => {
    expect(FOCAL_PIECE_WEIGHT).toBe(0);
    const focal = { ...tvFixture(box(320, 640, 160, 320)), piece: true };
    expect(compositionCentreY([box(0, 0, 160, 160)], focal)).toBe(80);
    expect(compositionCentreY([box(0, 0, 160, 160)], focal)).toBe(compositionCentreY([box(0, 0, 160, 160)], null));
  });

  it('counts the focal piece at `weight` times its own area when a weight is given', () => {
    const focal = { ...tvFixture(box(320, 640, 160, 320)), piece: true };
    expect(compositionCentreY([box(0, 0, 160, 160)], focal, 1)).toBe((25600 * 80 + 51200 * 800) / 76800); // 560
    expect(compositionCentreY([box(0, 0, 160, 160)], focal, 0.5)).toBe((25600 * 80 + 25600 * 800) / 51200); // 440
    expect(compositionCentreY([box(0, 0, 160, 160)], null, 1)).toBe(80);
  });

  it('falls back to the plain mean of the centres when the frames have no area', () => {
    expect(compositionCentreY([box(0, 100, 0, 40), box(0, 300, 50, 0)], null)).toBe((120 + 300) / 2);
  });
});

describe('focalObject', () => {
  const frames = [item('a', 160, 200)];

  it('is null in a region plan', () => {
    const env = envOf([], SQUARE, { anchorY: 57 * IN });
    expect(focalObject(env, choosePlan(env, frames), frames)).toBeNull();
  });

  it('is the staying piece the cluster stands beside', () => {
    const tv = piece('tv', rect(10 * IN, 34 * IN, 40 * IN, 22 * IN), 96);
    const env = envOf([tv], SQUARE, { anchorY: 57 * IN });
    const plan = choosePlan(env, frames);
    expect(plan.mode).toBe('beside');
    expect(focalObject(env, plan, frames)?.id).toBe('tv');
  });

  it('is a short centerpiece such as a TV, even one that is a plain obstacle', () => {
    const tv = obstacle('tv', rect(30 * IN, 45 * IN, 40 * IN, 22 * IN), 6 * IN);
    const env = envOf([tv], SQUARE, { anchorY: 57 * IN });
    const plan = choosePlan(env, frames);
    expect(plan.mode).toBe('centerpiece');
    expect(focalObject(env, plan, frames)?.id).toBe('tv');
  });

  it('is never a door: a tall centerpiece is not one', () => {
    const door = obstacle('door', rect(40 * IN, 0, 20 * IN, 80 * IN), 2 * IN);
    const env = envOf([door], SQUARE, { anchorY: 57 * IN });
    const plan = choosePlan(env, frames);
    expect(plan.mode).toBe('centerpiece');
    expect(focalObject(env, plan, frames)).toBeNull();
  });
});

describe('centreTarget', () => {
  const env = envOf([], SQUARE, { anchorY: 58 * IN });
  const base: Plan = { mode: 'region', region: rect(0, 0, 1600, 800), axisX: 800, anchorY: 800, center: null };

  it('is the plan\'s anchor height in a region plan: the centerline, clamped into the region', () => {
    expect(centreTarget(env, base)).toBe(800);
  });

  it('is the centerline itself around or beside a staying object, not the object\'s own height', () => {
    const tv = tvFixture(box(600, 400, 400, 300));
    expect(centreTarget(env, { ...base, mode: 'centerpiece', region: SQUARE, anchorY: 550, center: tv })).toBe(58 * IN);
    expect(centreTarget(env, { ...base, mode: 'beside', anchorY: 550, center: tv, side: 1 })).toBe(58 * IN);
  });
});
