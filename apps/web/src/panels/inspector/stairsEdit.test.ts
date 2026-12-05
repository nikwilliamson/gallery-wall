import { inches, rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { placeAt, readPosition } from '../../doc/position';
import { createStairs } from '../../doc/presets';
import { addLandingChange, landingChange, railChange, risesChange, stairsChange, stairsMoveChange, stairsPositionRect } from './stairsEdit';

const WALL_HEIGHT = inches(144);
const stairs = createStairs(inches(48));

describe('stairsChange', () => {
  it('names only what changed: steps 13 to 15', () => {
    expect(stairsChange(stairs, WALL_HEIGHT, { steps: 15 })).toEqual({ steps: 15 });
  });

  it('clamps a typed riser of 12" to 9"', () => {
    expect(stairsChange(stairs, WALL_HEIGHT, { riserHeight: inches(12) })).toMatchObject({ riserHeight: inches(9) });
  });

  it('carries the knock-on: a taller riser under a low ceiling takes steps off', () => {
    const change = stairsChange(stairs, inches(100), { riserHeight: inches(9) });
    expect(change.riserHeight).toBe(inches(9));
    expect(change.steps).toBe(9);
  });
});

describe('railChange', () => {
  it('switches the rail off, and back on at 34"', () => {
    expect(railChange(stairs, false)).toEqual({ rail: null });
    expect(railChange({ ...stairs, rail: null }, true)).toEqual({ rail: { height: inches(34) } });
  });
});

describe('addLandingChange', () => {
  it('lands after half the steps, one tread deep', () => {
    expect(addLandingChange(stairs, WALL_HEIGHT)).toEqual({ landings: [{ afterStep: 6, depth: stairs.treadDepth }] });
  });

  it('takes the next free step when that one has a landing', () => {
    const taken = { ...stairs, landings: [{ afterStep: 6, depth: inches(30) }] };
    expect(addLandingChange(taken, WALL_HEIGHT)?.landings).toEqual([{ afterStep: 6, depth: inches(30) }, { afterStep: 7, depth: stairs.treadDepth }]);
  });

  it('adds nothing when every step has one', () => {
    const one = { ...stairs, steps: 2, landings: [{ afterStep: 1, depth: sx(160) }] };
    expect(addLandingChange(one, WALL_HEIGHT)).toBeNull();
  });
});

describe('the position row', () => {
  const wall = rect(0, 0, inches(200), WALL_HEIGHT);
  it.each(['right', 'left'] as const)('shows and takes the first riser’s x, rising %s', (rises) => {
    const flight = createStairs(inches(150), { rises });
    const at = stairsPositionRect(flight);
    expect(readPosition(at, wall, {}).x.value).toBe(inches(150));
    expect(stairsMoveChange(placeAt(at, wall, 'x', 'left', inches(90)))).toEqual({ x: inches(90) });
  });
});

describe('risesChange', () => {
  it('keeps a landing over the same stretch of wall', () => {
    // Rising right from 100", 3 steps of 10" and a 30" landing after step 1: risers at 100, 130, 140, landing over 100..130.
    const flight = createStairs(inches(100), { steps: 3, treadDepth: inches(10), landings: [{ afterStep: 1, depth: inches(30) }] });
    // Rising left from 140": risers at 140, 130, 100, so the landing is after step 2, still over 100..130.
    expect(risesChange(flight, 'left')).toEqual({ rises: 'left', x: inches(140), landings: [{ afterStep: 2, depth: inches(30) }] });
  });

  it('turns the flight round where it stands: the new first riser is the old last one', () => {
    const flight = createStairs(inches(40), { landings: [{ afterStep: 6, depth: inches(36) }] });
    // 11 treads of 10" and one 36" landing: the last riser is 146" on.
    // 13 steps: the landing after step 6 from the bottom is after step 7 from the new bottom.
    expect(risesChange(flight, 'left')).toEqual({ rises: 'left', x: inches(186), landings: [{ afterStep: 7, depth: inches(36) }] });
    const back = { ...flight, rises: 'left' as const, x: inches(186), landings: [{ afterStep: 7, depth: inches(36) }] };
    expect(risesChange(back, 'right')).toEqual({ rises: 'right', x: inches(40), landings: [{ afterStep: 6, depth: inches(36) }] });
    expect(risesChange(createStairs(inches(40), { steps: 1 }), 'left')).toEqual({ rises: 'left', x: inches(40) });
  });
});

describe('landingChange', () => {
  it("refuses another landing's step, and drops neither landing", () => {
    const flight = createStairs(inches(40), { landings: [{ afterStep: 3, depth: inches(20) }, { afterStep: 6, depth: inches(30) }] });
    expect(landingChange(flight, WALL_HEIGHT, 1, { afterStep: 3 })).toEqual({});
    expect(landingChange(flight, WALL_HEIGHT, 1, { afterStep: 8 })).toEqual({ landings: [{ afterStep: 3, depth: inches(20) }, { afterStep: 8, depth: inches(30) }] });
  });
});
