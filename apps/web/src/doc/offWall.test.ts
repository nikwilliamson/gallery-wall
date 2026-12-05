import { inches, rect, sx, wallBounds } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { moveLimits } from '../interaction/move';
import { sceneOf } from '../interaction/scene';
import { EDITING_WALL } from '../interaction/selection';
import { createDefaultWall } from './defaultRoom';
import { createEmptyDoc, createFrame } from './defaults';
import { newFixtureId, newItemId } from './ids';
import { createStairs } from './presets';
import { describeOffWall, isFeatureOffWall, leavesWall, offWallCounts, offWallFeatureIds } from './offWall';
import type { WallDoc } from './types';
import { checkFeatureOnWall, checkWallHeight } from './validate';

const WALL = rect(0, 0, inches(144), inches(96));
const DOOR = newFixtureId(() => 'door');
const WINDOW = newFixtureId(() => 'window');
const TV = newFixtureId(() => 'tv');

/** A 144" × 96" wall with a door (opening 100..136, 3 1/2" casing), a window and a small fixture, and one frame. */
function wall(): WallDoc {
  const doc = createEmptyDoc();
  doc.fixtures[DOOR] = { type: 'door', id: DOOR, label: 'Door', x: inches(100), width: inches(36), height: inches(80), casingWidth: inches(3.5) };
  doc.fixtures[WINDOW] = { type: 'window', id: WINDOW, label: 'Window', x: inches(20), sillHeight: inches(36), width: inches(30), height: inches(40), casingWidth: inches(3) };
  doc.fixtures[TV] = { type: 'fixture', id: TV, label: 'Thermostat', preset: 'thermostat', shape: 'rect', rect: rect(inches(70), inches(56), inches(4), inches(4)) };
  const frame = createFrame(rect(inches(60), inches(20), inches(16), inches(20)), { id: newItemId(() => 'a'), label: 'Frame a' });
  doc.items[frame.id] = frame;
  doc.itemOrder.push(frame.id);
  return doc;
}

const narrowed = (doc: WallDoc, width: number, height = 96): WallDoc => ({ ...doc, wall: { ...doc.wall, width: inches(width), heightLeft: inches(height), heightRight: inches(height) } });

describe('leavesWall', () => {
  it('is null for a rect on the wall, edges included, and says which way one leaves it', () => {
    expect(leavesWall(rect(0, 0, inches(144), inches(96)), WALL)).toBeNull();
    expect(leavesWall(rect(inches(140), 0, inches(4), inches(10)), WALL)).toBeNull();
    expect(leavesWall(rect(inches(140), 0, inches(4) + 1, inches(10)), WALL)).toBe('x');
    expect(leavesWall(rect(-1, 0, inches(4), inches(10)), WALL)).toBe('x');
    expect(leavesWall(rect(0, inches(90), inches(4), inches(6) + 1), WALL)).toBe('y');
    expect(leavesWall(rect(0, -1, inches(4), inches(6)), WALL)).toBe('y');
    // Both: across is reported.
    expect(leavesWall(rect(inches(9999), inches(9999), inches(4), inches(6)), WALL)).toBe('x');
  });
});

describe('features off the wall', () => {
  it('none on a wall that holds them all, casing included', () => {
    expect(offWallFeatureIds(wall())).toEqual([]);
    expect(offWallCounts(wall())).toEqual({ features: 0, pieces: 0 });
    expect(describeOffWall(offWallCounts(wall()))).toBeNull();
  });

  it('a door counts with its casing: an opening that fits is still off the wall when the casing does not', () => {
    // The opening ends at 136", the casing at 139 1/2".
    expect(offWallFeatureIds(narrowed(wall(), 139.5))).toEqual([]);
    expect(offWallFeatureIds(narrowed(wall(), 139))).toEqual([DOOR]);
    expect(isFeatureOffWall(narrowed(wall(), 137).fixtures[DOOR]!, wallBounds(narrowed(wall(), 137).wall))).toBe(true);
  });

  it('shrinking the wall flags every feature that no longer fits, and counts the pieces outside too', () => {
    // 72" wide: the door (100") is off it, the thermostat (70..74) hangs over the end, and so does the frame (60..76).
    const doc = narrowed(wall(), 72);
    expect(offWallFeatureIds(doc)).toEqual([DOOR, TV]);
    expect(offWallCounts(doc)).toEqual({ features: 2, pieces: 1 });
    expect(describeOffWall(offWallCounts(doc))).toBe('2 wall features and 1 piece are now outside the wall. Nothing was moved.');
    // Lower: the door's casing (83 1/2") and the window's (79") come through the ceiling at 78".
    expect(offWallFeatureIds(narrowed(wall(), 144, 78))).toEqual([DOOR, WINDOW]);
    // Nothing was moved or deleted: this is only a reading of the doc.
    expect(Object.keys(doc.fixtures)).toHaveLength(3);
  });

  it('words the count for one of each and for one thing alone', () => {
    expect(describeOffWall({ features: 1, pieces: 0 })).toBe('1 wall feature is now outside the wall. Nothing was moved.');
    expect(describeOffWall({ features: 0, pieces: 1 })).toBe('1 piece is now outside the wall. Nothing was moved.');
    expect(describeOffWall({ features: 1, pieces: 1 })).toBe('1 wall feature and 1 piece are now outside the wall. Nothing was moved.');
    expect(describeOffWall({ features: 0, pieces: 4 })).toBe('4 pieces are now outside the wall. Nothing was moved.');
  });

  it('the example room starts with every feature on the wall', () => {
    expect(offWallCounts(createDefaultWall())).toEqual({ features: 0, pieces: 0 });
  });
});

describe('checkFeatureOnWall: a typed position', () => {
  const ctx = { wall: rect(0, 0, inches(24), inches(96)), unit: 'imperial' as const };

  it('refuses 9999" on a 24" wall, in words', () => {
    const check = checkFeatureOnWall('Single switch', false, ctx);
    expect(check(rect(inches(9999), inches(46), 44, 72))).toBe("That puts Single switch off the wall. It has to stay between the wall's two ends (24\" apart).");
    expect(check(rect(inches(10), inches(9999), 44, 72))).toBe('That puts Single switch off the wall. It has to stay between the floor and the ceiling (96").');
    expect(check(rect(inches(10), inches(46), 44, 72))).toBeNull();
    // Flush with either end is on the wall.
    expect(check(rect(0, 0, 44, 72))).toBeNull();
    expect(check(rect(inches(24) - 44, inches(96) - 72, 44, 72))).toBeNull();
    expect(check(rect(inches(24) - 43, inches(46), 44, 72))).not.toBeNull();
  });

  it('counts the casing of a door or window, and says so', () => {
    const check = checkFeatureOnWall('Door', true, { wall: WALL, unit: 'imperial' });
    // The rect handed in is the feature with its casing.
    expect(check(rect(-1, 0, inches(43), inches(83.5)))).toBe("That puts Door off the wall. It has to stay between the wall's two ends (144\" apart), casing included.");
    expect(check(rect(0, 0, inches(43), inches(83.5)))).toBeNull();
  });
});

describe('checkWallHeight: the wall against its trim', () => {
  const trim = {
    baseboard: { height: inches(6), keepOut: true },
    chairRail: { mode: 'rail' as const, height: inches(36), thickness: inches(3), keepOut: true },
    crown: { depth: inches(4), keepOut: true },
  };

  it('a height that clears every trim is fine, down to exactly the tallest', () => {
    const check = checkWallHeight(trim, 'imperial');
    expect(check(inches(96))).toBeNull();
    expect(check(inches(36))).toBeNull();
  });

  it('a height under a piece of trim is refused, naming the tallest one in the way', () => {
    const check = checkWallHeight(trim, 'imperial');
    expect(check(inches(35))).toBe('The wall cannot be lower than its chair rail (36")');
    expect(check(inches(3))).toBe('The wall cannot be lower than its chair rail (36")');
    expect(checkWallHeight({ ...trim, chairRail: null }, 'imperial')(inches(5))).toBe('The wall cannot be lower than its baseboard (6")');
    expect(checkWallHeight({ baseboard: null, chairRail: null, crown: trim.crown }, 'imperial')(inches(3))).toBe('The wall cannot be lower than its crown (4")');
    expect(checkWallHeight({ ...trim, chairRail: { ...trim.chairRail, mode: 'wainscot' } }, 'imperial')(inches(30))).toBe('The wall cannot be lower than its wainscot (36")');
  });

  it('a wall with no trim can be any height', () => {
    expect(checkWallHeight({ baseboard: null, chairRail: null, crown: null }, 'imperial')(inches(1))).toBeNull();
  });
});

describe('dragging a wall feature keeps its casing on the wall', () => {
  it('a door stops with its casing at the wall’s end, not its opening', () => {
    const doc = wall();
    const scene = sceneOf(doc, EDITING_WALL);
    const door = scene.pieces.find((p) => p.id === DOOR);
    if (door === undefined) throw new Error('no door');
    expect(door.outer).toEqual(rect(inches(96.5), 0, inches(43), inches(83.5)));
    const limits = moveLimits([door], scene.wall);
    // Right: the casing's edge (139 1/2") may reach 144". Left: its other edge (96 1/2") may reach 0.
    expect(limits.max.x).toBe(inches(4.5));
    expect(limits.min.x).toBe(-inches(96.5));
    // A small fixture has no casing: its own box is the limit.
    const plate = scene.pieces.find((p) => p.id === TV);
    if (plate === undefined) throw new Error('no fixture');
    expect(plate.outer).toBeUndefined();
    expect(moveLimits([plate], scene.wall).max).toEqual({ x: inches(144 - 74), y: inches(96 - 60) });
  });

  it('one already off the wall can stay where it is and come back, and is never pushed further out', () => {
    const doc = narrowed(wall(), 120);
    const scene = sceneOf(doc, EDITING_WALL);
    const door = scene.pieces.find((p) => p.id === DOOR);
    if (door === undefined) throw new Error('no door');
    const limits = moveLimits([door], scene.wall);
    expect(limits.max.x).toBe(0);
    expect(limits.min.x).toBe(-inches(96.5));
  });
});

describe('stairs', () => {
  it('are off the wall only when the first riser is, however far the flight and its rail run past the edge or the ceiling', () => {
    const wall = rect(0, 0, inches(144), inches(96));
    // 13 steps from 120" run past the right edge; the top and rail reach past the ceiling.
    expect(isFeatureOffWall(createStairs(inches(120), { baseHeight: inches(80) }), wall)).toBe(false);
    expect(isFeatureOffWall(createStairs(inches(144)), wall)).toBe(false);
    expect(isFeatureOffWall(createStairs(sx(inches(144) + 1)), wall)).toBe(true);
    expect(isFeatureOffWall(createStairs(sx(-1)), wall)).toBe(true);
  });
});
