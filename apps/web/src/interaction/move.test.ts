import { describe, expect, it } from 'vitest';
import { boundsOf, dragDelta, limitDelta, MIN_ON_WALL, movedRect, moveLimits } from './move';
import { createEmptyDoc } from '../doc/defaults';
import { createWallFeature } from '../doc/fixtures';
import type { FixtureId } from '../doc/types';
import { sceneOf, type ScenePiece } from './scene';
import { EDITING_WALL } from './selection';

const wall = { x: 0, y: 0, w: 2000, h: 1500 };
const item = (x: number, y: number, w = 100, h = 100): ScenePiece => ({ id: `i${x}`, kind: 'item', rect: { x, y, w, h }, locked: false, axes: 'xy' });
const fixture = (x: number, y: number, w: number, h: number, axes: 'x' | 'xy' = 'xy'): ScenePiece => ({
  id: `f${x}`,
  kind: 'fixture',
  rect: { x, y, w, h },
  locked: false,
  axes,
});

describe('boundsOf', () => {
  it('is the smallest box round them all, and null for none', () => {
    expect(boundsOf([])).toBeNull();
    expect(boundsOf([{ x: 10, y: 20, w: 30, h: 40 }])).toEqual({ x: 10, y: 20, w: 30, h: 40 });
    expect(
      boundsOf([
        { x: 100, y: 200, w: 100, h: 100 },
        { x: 50, y: 250, w: 20, h: 300 },
        { x: 500, y: 0, w: 10, h: 10 },
      ]),
    ).toEqual({ x: 50, y: 0, w: 460, h: 550 });
  });
});

describe('movedRect', () => {
  it('moves a piece both ways, and a door along the floor only', () => {
    expect(movedRect(item(100, 200), { x: 5, y: -7 })).toEqual({ x: 105, y: 193, w: 100, h: 100 });
    expect(movedRect(fixture(100, 0, 480, 1280, 'x'), { x: 5, y: -7 })).toEqual({ x: 105, y: 0, w: 480, h: 1280 });
  });
});

describe('moveLimits', () => {
  it('keeps 1" of an item on the wall', () => {
    expect(moveLimits([item(100, 200)], wall)).toEqual({
      min: { x: -100 - 100 + MIN_ON_WALL, y: -200 - 100 + MIN_ON_WALL },
      max: { x: 2000 - MIN_ON_WALL - 100, y: 1500 - MIN_ON_WALL - 200 },
    });
  });

  it('keeps all of a piece smaller than 1" on the wall', () => {
    expect(moveLimits([item(100, 200, 8, 8)], wall)).toEqual({ min: { x: -100, y: -200 }, max: { x: 1892, y: 1292 } });
  });

  it('treats several pieces as one box', () => {
    const limits = moveLimits([item(100, 200), item(500, 600)], wall);
    // The box is 500 x 500 at (100, 200).
    expect(limits).toEqual({ min: { x: -584, y: -684 }, max: { x: 1884, y: 1284 } });
  });

  it('keeps a fixture wholly on the wall, alone or in a selection', () => {
    expect(moveLimits([fixture(220, 230, 40, 60)], wall)).toEqual({ min: { x: -220, y: -230 }, max: { x: 1740, y: 1210 } });
    const mixed = moveLimits([item(100, 200), fixture(220, 230, 40, 60)], wall);
    // The switch's left edge reaches the wall's before the pair's box runs out of wall.
    expect(mixed.min).toEqual({ x: -220, y: -230 });
    expect(mixed.max).toEqual({ x: 1740, y: 1210 });
  });

  it('holds a flight of stairs by its first riser, not the flight, which may run off the wall', () => {
    // Default stairs on the default 12' x 8' wall: first riser at 48", the flight runs 100" right, past the edge.
    const doc = createEmptyDoc();
    const stairs = createWallFeature(doc, 'stairs');
    doc.fixtures[stairs.id as FixtureId] = stairs;
    const scene = sceneOf(doc, EDITING_WALL);
    const piece = scene.pieces.find((p) => p.id === stairs.id)!;
    const limits = moveLimits([piece], scene.wall);
    // Right until the first riser is at the edge, less the 1" of the flight that stays on; left until it is at 0.
    expect(limits.max.x).toBe(scene.wall.w - MIN_ON_WALL - 48 * 16);
    expect(limits.min.x).toBe(-48 * 16);
  });

  it('does not let a door hold the rest of a selection to the floor, but a selection of doors stays on it', () => {
    const door = fixture(1200, 0, 480, 1280, 'x');
    expect(moveLimits([door], wall)).toEqual({ min: { x: -1200, y: 0 }, max: { x: 320, y: 0 } });
    const mixed = moveLimits([item(100, 200), door], wall);
    expect(mixed.min.x).toBe(-1200);
    expect(mixed.max).toMatchObject({ x: 320 });
    expect(mixed.max.y).toBeGreaterThan(0);
    expect(mixed.min.y).toBeLessThan(0);
  });

  it('always allows staying put, even for a piece already past a limit', () => {
    // A fixture typed half off the wall: it may come back, and may stay, but goes no further out.
    expect(moveLimits([fixture(-30, 100, 40, 60)], wall)).toEqual({ min: { x: 0, y: -100 }, max: { x: 1990, y: 1340 } });
    // A fixture wider than the wall has nowhere to go sideways.
    expect(moveLimits([fixture(0, 0, 2400, 60)], wall)).toMatchObject({ min: { x: 0 }, max: { x: 0 } });
  });

  it('allows nothing for no pieces, and never returns -0', () => {
    expect(moveLimits([], wall)).toEqual({ min: { x: 0, y: 0 }, max: { x: 0, y: 0 } });
    const limits = moveLimits([fixture(0, 0, 40, 60)], wall);
    expect(Object.is(limits.min.x, 0) && Object.is(limits.min.y, 0)).toBe(true);
  });
});

describe('limitDelta and dragDelta', () => {
  const limits = { min: { x: -10, y: -20 }, max: { x: 30, y: 40 } };

  it('holds an offset inside the limits', () => {
    expect(limitDelta(limits, { x: 5, y: -5 })).toEqual({ x: 5, y: -5 });
    expect(limitDelta(limits, { x: -99, y: 99 })).toEqual({ x: -10, y: 40 });
    expect(limitDelta(limits, { x: 99, y: -99 })).toEqual({ x: 30, y: -20 });
  });

  it('snaps the anchor to the grid, then limits', () => {
    expect(dragDelta(limits, { x: 100, y: 200 }, { x: 1.25, y: 0.9 }, 2)).toEqual({ x: 2, y: 0 });
    expect(dragDelta(limits, { x: 101, y: 200 }, { x: 4.2, y: 0 }, 2)).toEqual({ x: 5, y: 0 });
    expect(dragDelta(limits, { x: 100, y: 200 }, { x: 500, y: -500 }, 2)).toEqual({ x: 30, y: -20 });
    const still = dragDelta(limits, { x: 100, y: 200 }, { x: -0.4, y: -0.4 }, 2);
    expect(Object.is(still.x, 0) && Object.is(still.y, 0)).toBe(true);
  });
});
