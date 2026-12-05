import { fixtureRect, rect, sx, type Rect, type StairsFixture, type Sx } from '@salon/geometry';
import { clampStairs } from '../../doc/limits';
import { STAIRS_DEFAULTS } from '../../doc/presets';
import type { FixtureChange } from '../../store/actions/fixtures';

/** The fields of a flight the inspector edits. */
const EDITED = ['baseHeight', 'riserHeight', 'treadDepth', 'nosing', 'steps', 'landings', 'skirt', 'rail'] as const;

/**
 * What `patch` changes about `stairs` once the result is held to its limits on a wall
 * `wallHeight` high (`clampStairs`): only the fields that end up different. A riser typed
 * as 12" comes back as 9", and one that leaves too little headroom comes back with fewer steps.
 */
export function stairsChange(stairs: StairsFixture, wallHeight: Sx, patch: Partial<StairsFixture>): FixtureChange {
  const next = clampStairs({ ...stairs, ...patch }, wallHeight);
  const change: Record<string, unknown> = {};
  for (const key of EDITED) {
    if (JSON.stringify(next[key]) !== JSON.stringify(stairs[key])) change[key] = next[key];
  }
  return change as FixtureChange;
}

/** The rail switched on (at its default height) or off. */
export function railChange(stairs: StairsFixture, on: boolean): FixtureChange {
  return { rail: on ? (stairs.rail ?? { height: STAIRS_DEFAULTS.rail.height }) : null };
}

/** The skirt switched on (at its default height) or off. */
export function skirtChange(stairs: StairsFixture, on: boolean): FixtureChange {
  return { skirt: on ? (stairs.skirt ?? { height: STAIRS_DEFAULTS.skirt.height }) : null };
}

/**
 * A landing added: after half the steps, a tread deep, or after the next step up that has
 * none. Null when every step already has one.
 */
export function addLandingChange(stairs: StairsFixture, wallHeight: Sx): FixtureChange | null {
  const taken = new Set(stairs.landings.map((l) => l.afterStep));
  let afterStep = Math.max(1, Math.floor(stairs.steps / 2));
  while (afterStep < stairs.steps && taken.has(afterStep)) afterStep++;
  if (afterStep >= stairs.steps || taken.has(afterStep)) return null;
  const change = stairsChange(stairs, wallHeight, { landings: [...stairs.landings, { afterStep, depth: sx(stairs.treadDepth) }] });
  return change.landings === undefined ? null : change;
}

/** Landing `index` removed. */
export function removeLandingChange(stairs: StairsFixture, index: number): FixtureChange {
  return { landings: stairs.landings.filter((_, i) => i !== index) };
}

/**
 * Landing `index` given a new depth or step, held to its limits. Nothing when the step is
 * another landing's: two landings never share a step, and neither one is dropped for it.
 */
export function landingChange(stairs: StairsFixture, wallHeight: Sx, index: number, patch: { afterStep?: number; depth?: Sx }): FixtureChange {
  if (patch.afterStep !== undefined && stairs.landings.some((l, i) => i !== index && l.afterStep === patch.afterStep)) return {};
  return stairsChange(stairs, wallHeight, { landings: stairs.landings.map((l, i) => (i === index ? { ...l, ...patch } : l)) });
}

/**
 * What the position row measures: the first riser, as a line of no width at the flight's x and
 * as tall as the flight, so left, centre and right all read the riser itself, whichever way it rises.
 */
export function stairsPositionRect(stairs: StairsFixture): Rect {
  return rect(stairs.x, 0, 0, fixtureRect(stairs).h);
}

/** The flight moved so its first riser is where `stairsPositionRect` was put. */
export function stairsMoveChange(to: Rect): FixtureChange {
  return { x: to.x };
}

/** How far the last riser is from the first: a tread for each step after the first, or a landing's depth. */
function flightRun(stairs: StairsFixture): number {
  const landingAfter = new Map(stairs.landings.map((l) => [l.afterStep, l.depth]));
  let run = 0;
  for (let k = 1; k < stairs.steps; k++) run += landingAfter.get(k) ?? stairs.treadDepth;
  return run;
}

/**
 * The flight turned to rise the other way where it stands: the old last riser becomes the
 * first, so it covers the same stretch of wall. Steps now count from the other end, so each
 * landing's step is counted again from there (after step k of n becomes after step n - k) and
 * stays over the same stretch. Nothing when it already rises that way.
 */
export function risesChange(stairs: StairsFixture, rises: StairsFixture['rises']): FixtureChange {
  if (rises === stairs.rises) return {};
  const run = flightRun(stairs);
  const x = sx(stairs.rises === 'right' ? stairs.x + run : stairs.x - run);
  if (stairs.landings.length === 0) return { rises, x };
  const landings = stairs.landings.map((l) => ({ ...l, afterStep: stairs.steps - l.afterStep })).sort((a, b) => a.afterStep - b.afterStep);
  return { rises, x, landings };
}
