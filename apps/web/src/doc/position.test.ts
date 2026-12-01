import { inches, rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc } from './defaults';
import { fixtureBody } from './fixtures';
import {
  fixtureMovedTo,
  HORIZONTAL_REF_LABELS,
  HORIZONTAL_REFS,
  placeAt,
  positionRefOf,
  readFixturePosition,
  readPosition,
  VERTICAL_REF_LABELS,
  VERTICAL_REFS,
  type HorizontalRef,
  type VerticalRef,
} from './position';
import { createCustomFixture, createDoor, createFixtureFromPreset, createWindow } from './presets';
import type { FixtureId } from './types';

/** 144" × 96". */
const WALL = rect(0, 0, inches(144), inches(96));
/** A 16" × 20" frame, left edge 40", bottom edge 30". */
const FRAME = rect(inches(40), inches(30), inches(16), inches(20));

const whole = (value: number) => ({ value, half: false });

describe('readPosition', () => {
  it('reads the left and bottom edges by default', () => {
    expect(readPosition(FRAME, WALL)).toEqual({ x: whole(inches(40)), y: whole(inches(30)) });
    expect(readPosition(FRAME, WALL, {})).toEqual(readPosition(FRAME, WALL, { x: 'left', y: 'floor' }));
  });

  it('reads the right edge from the right wall edge and the top edge from the ceiling', () => {
    // 144 − 40 − 16 = 88; 96 − 30 − 20 = 46.
    expect(readPosition(FRAME, WALL, { x: 'right', y: 'ceiling' })).toEqual({ x: whole(inches(88)), y: whole(inches(46)) });
  });

  it('reads the center from the left wall edge and from the floor', () => {
    expect(readPosition(FRAME, WALL, { x: 'center', y: 'center' })).toEqual({ x: whole(inches(48)), y: whole(inches(40)) });
  });

  it('each axis has its own reference', () => {
    expect(readPosition(FRAME, WALL, { x: 'right' })).toEqual({ x: whole(inches(88)), y: whole(inches(30)) });
    expect(readPosition(FRAME, WALL, { y: 'center' })).toEqual({ x: whole(inches(40)), y: whole(inches(40)) });
  });

  it('rounds the center of an odd size down to the whole sixteenth, toward the left edge and the floor, and says so', () => {
    // 5 1/16" wide at 40": the center is at 42 17/32", shown as 42 1/2".
    const odd = rect(inches(40), inches(30), 81, 83);
    const at = readPosition(odd, WALL, { x: 'center', y: 'center' });
    expect(at.x).toEqual({ value: inches(40) + 40, half: true });
    expect(at.y).toEqual({ value: inches(30) + 41, half: true });
    // Edges of an odd size are still exact.
    expect(readPosition(odd, WALL, { x: 'right', y: 'ceiling' })).toEqual({
      x: whole(inches(144) - inches(40) - 81),
      y: whole(inches(96) - inches(30) - 83),
    });
  });

  it('rounds down, not toward zero, for a center left of the corner', () => {
    expect(readPosition(rect(-90, 0, 81, 16), WALL, { x: 'center' }).x).toEqual({ value: -50, half: true });
  });

  it('reads a piece past the corner as negative', () => {
    const past = rect(-inches(2), -inches(1), inches(16), inches(20));
    expect(readPosition(past, WALL)).toEqual({ x: whole(-inches(2)), y: whole(-inches(1)) });
    const beyond = rect(inches(140), inches(90), inches(16), inches(20));
    expect(readPosition(beyond, WALL, { x: 'right', y: 'ceiling' })).toEqual({ x: whole(-inches(12)), y: whole(-inches(14)) });
  });

  it('measures from the wall rect it is given, wherever that starts', () => {
    const offset = rect(inches(10), inches(5), inches(100), inches(80));
    expect(readPosition(FRAME, offset, { x: 'left', y: 'floor' })).toEqual({ x: whole(inches(30)), y: whole(inches(25)) });
    expect(readPosition(FRAME, offset, { x: 'right', y: 'ceiling' })).toEqual({ x: whole(inches(54)), y: whole(inches(35)) });
    expect(readPosition(FRAME, offset, { x: 'center', y: 'center' })).toEqual({ x: whole(inches(38)), y: whole(inches(35)) });
  });
});

describe('placeAt', () => {
  it('puts an edge exactly at the distance, sixteenths included', () => {
    expect(placeAt(FRAME, WALL, 'x', 'left', sx(161))).toEqual({ ...FRAME, x: 161 });
    // Right edge 10" from the right wall edge: left edge at 144 − 10 − 16 = 118".
    expect(placeAt(FRAME, WALL, 'x', 'right', inches(10))).toEqual({ ...FRAME, x: inches(118) });
    expect(placeAt(FRAME, WALL, 'y', 'floor', sx(7))).toEqual({ ...FRAME, y: 7 });
    // Top edge 12" below the ceiling: bottom edge at 96 − 12 − 20 = 64".
    expect(placeAt(FRAME, WALL, 'y', 'ceiling', inches(12))).toEqual({ ...FRAME, y: inches(64) });
  });

  it('centers an even size exactly', () => {
    expect(placeAt(FRAME, WALL, 'x', 'center', inches(72))).toEqual({ ...FRAME, x: inches(64) });
    expect(placeAt(FRAME, WALL, 'y', 'center', inches(57))).toEqual({ ...FRAME, y: inches(47) });
    // Off the 1/8" grid too: a 5 1/8" piece centered at 48" starts at 45 7/16".
    expect(placeAt(rect(0, 0, 82, 16), WALL, 'x', 'center', inches(48)).x).toBe(inches(48) - 41);
  });

  it('puts an odd size where its center reads back as the distance: 1/32" beyond it', () => {
    const odd = rect(0, 0, 81, 83);
    const placed = placeAt(placeAt(odd, WALL, 'x', 'center', inches(48)), WALL, 'y', 'center', inches(40));
    expect(placed).toEqual(rect(inches(48) - 40, inches(40) - 41, 81, 83));
    expect(readPosition(placed, WALL, { x: 'center', y: 'center' })).toEqual({
      x: { value: inches(48), half: true },
      y: { value: inches(40), half: true },
    });
  });

  it('moves along one axis only and never resizes', () => {
    for (const ref of HORIZONTAL_REFS) {
      const moved = placeAt(FRAME, WALL, 'x', ref, inches(3));
      expect([moved.y, moved.w, moved.h]).toEqual([FRAME.y, FRAME.w, FRAME.h]);
    }
    for (const ref of VERTICAL_REFS) {
      const moved = placeAt(FRAME, WALL, 'y', ref, inches(3));
      expect([moved.x, moved.w, moved.h]).toEqual([FRAME.x, FRAME.w, FRAME.h]);
    }
  });

  it('takes a negative distance: past the corner', () => {
    expect(placeAt(FRAME, WALL, 'x', 'left', sx(-32)).x).toBe(-32);
    expect(placeAt(FRAME, WALL, 'x', 'right', sx(-32)).x).toBe(inches(144) + 32 - inches(16));
  });
});

describe('read → place → read', () => {
  // Even and odd sizes, on and off the 1/8" grid, on and past the wall.
  const sizes = [inches(16), inches(20), 82, 81, 83, 1, 2];
  const starts = [0, 1, 2, 3, inches(40), inches(40) + 1, -5, -8, inches(143)];
  const typed = [0, 1, 7, inches(10), inches(48), inches(48) + 1, -3, -16];
  const xRefs: readonly HorizontalRef[] = HORIZONTAL_REFS;
  const yRefs: readonly VerticalRef[] = VERTICAL_REFS;

  it('typing back the value shown leaves the rect where it is, for every reference', () => {
    for (const w of sizes) {
      for (const h of sizes) {
        for (const start of starts) {
          const r = rect(start, start, w, h);
          for (const ref of xRefs) {
            const shown = readPosition(r, WALL, { x: ref }).x.value;
            expect(placeAt(r, WALL, 'x', ref, shown), `x ${ref} w=${w} x=${start}`).toEqual(r);
          }
          for (const ref of yRefs) {
            const shown = readPosition(r, WALL, { y: ref }).y.value;
            expect(placeAt(r, WALL, 'y', ref, shown), `y ${ref} h=${h} y=${start}`).toEqual(r);
          }
        }
      }
    }
  });

  it('a typed distance reads back as typed, and placing it again changes nothing', () => {
    for (const size of sizes) {
      const r = rect(inches(12) + 1, inches(9) + 1, size, size);
      for (const distance of typed) {
        for (const ref of xRefs) {
          const once = placeAt(r, WALL, 'x', ref, sx(distance));
          const shown = readPosition(once, WALL, { x: ref }).x.value;
          expect(shown, `x ${ref} size=${size} d=${distance}`).toBe(distance);
          expect(placeAt(once, WALL, 'x', ref, shown)).toEqual(once);
        }
        for (const ref of yRefs) {
          const once = placeAt(r, WALL, 'y', ref, sx(distance));
          const shown = readPosition(once, WALL, { y: ref }).y.value;
          expect(shown, `y ${ref} size=${size} d=${distance}`).toBe(distance);
          expect(placeAt(once, WALL, 'y', ref, shown)).toEqual(once);
        }
      }
    }
  });

  it('switching reference and back reads the same edge distance', () => {
    const odd = rect(inches(40), inches(30), 81, 83);
    const viaRight = placeAt(odd, WALL, 'x', 'right', readPosition(odd, WALL, { x: 'right' }).x.value);
    const viaCenter = placeAt(viaRight, WALL, 'x', 'center', readPosition(viaRight, WALL, { x: 'center' }).x.value);
    expect(readPosition(viaCenter, WALL).x).toEqual(whole(inches(40)));
  });
});

describe('fixtures', () => {
  const fid = (raw: string): FixtureId => raw as FixtureId;

  it('reads a switch plate by its bottom edge by default, and by its center when asked', () => {
    // 2 3/4" × 4 1/2", centered 72" along and 48" up.
    const plate = createFixtureFromPreset('switch-single', { x: inches(72), y: inches(48) }, { id: fid('plate') });
    expect(readFixturePosition(plate, WALL)).toEqual({ x: whole(inches(70.625)), y: whole(inches(45.75)) });
    expect(readFixturePosition(plate, WALL, { x: 'center', y: 'center' })).toEqual({ x: whole(inches(72)), y: whole(inches(48)) });
    expect(readFixturePosition(plate, WALL, { x: 'right', y: 'ceiling' })).toEqual({
      x: whole(inches(144 - 72 - 1.375)),
      y: whole(inches(96 - 48 - 2.25)),
    });
  });

  it('measures a door and a window to the opening, not the casing', () => {
    const door = createDoor(inches(8), { id: 'door' });
    expect(door.casingWidth).toBeGreaterThan(0);
    expect(readFixturePosition(door, WALL).x).toEqual(whole(inches(8)));
    expect(readFixturePosition(door, WALL, { x: 'right' }).x).toEqual(whole(inches(144) - inches(8) - door.width));
    expect(readFixturePosition(door, WALL, { x: 'center' }).x).toEqual(whole(inches(8) + door.width / 2));

    const win = createWindow(inches(60), { id: 'win' });
    // Bottom edge from the floor is the sill height.
    expect(readFixturePosition(win, WALL).y).toEqual(whole(win.sillHeight));
    expect(readFixturePosition(win, WALL, { y: 'ceiling' }).y).toEqual(whole(inches(96) - win.sillHeight - win.height));
  });

  it('moves a fixture by its opening; a door stays on the floor', () => {
    const door = createDoor(inches(8), { id: 'door' });
    const movedDoor = fixtureMovedTo(door, placeAt(fixtureBody(door), WALL, 'x', 'right', inches(10)));
    expect(movedDoor).toEqual({ ...door, x: inches(144 - 10) - door.width });
    expect(fixtureBody(fixtureMovedTo(door, { ...fixtureBody(door), y: inches(5) })).y).toBe(0);

    const win = createWindow(inches(60), { id: 'win' });
    const movedWin = fixtureMovedTo(win, placeAt(fixtureBody(win), WALL, 'y', 'ceiling', inches(12)));
    expect(movedWin).toEqual({ ...win, sillHeight: inches(96 - 12) - win.height });
  });

  it('treats a circle as its bounding box', () => {
    const circle = createCustomFixture('circle', rect(inches(69), inches(54), inches(6), inches(6)), 'Porthole');
    expect(readFixturePosition(circle, WALL, { x: 'center', y: 'center' })).toEqual({ x: whole(inches(72)), y: whole(inches(57)) });
    expect(readFixturePosition(circle, WALL)).toEqual({ x: whole(inches(69)), y: whole(inches(54)) });
  });
});

describe('positionRefOf', () => {
  it('fills in the defaults for a doc, an object or an axis with nothing saved', () => {
    const doc = createEmptyDoc();
    expect(positionRefOf(doc, 'a')).toEqual({ x: 'left', y: 'floor' });
    doc.positionRefs = { a: { x: 'right' }, b: { y: 'center' } };
    expect(positionRefOf(doc, 'a')).toEqual({ x: 'right', y: 'floor' });
    expect(positionRefOf(doc, 'b')).toEqual({ x: 'left', y: 'center' });
    expect(positionRefOf(doc, 'c')).toEqual({ x: 'left', y: 'floor' });
    // An id that happens to name something every object inherits.
    expect(positionRefOf(doc, 'constructor')).toEqual({ x: 'left', y: 'floor' });
  });
});

describe('labels', () => {
  it('say which edge and which wall edge in full', () => {
    expect(HORIZONTAL_REFS.map((r) => HORIZONTAL_REF_LABELS[r])).toEqual([
      'Left edge, from left wall',
      'Center, from left wall',
      'Right edge, from right wall',
    ]);
    expect(VERTICAL_REFS.map((r) => VERTICAL_REF_LABELS[r])).toEqual([
      'Bottom edge, from floor',
      'Center, from floor',
      'Top edge, from ceiling',
    ]);
  });
});
