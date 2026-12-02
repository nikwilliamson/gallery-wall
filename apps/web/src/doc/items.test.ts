import { inches, rect, separation } from '@salon/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createCanvas, createEmptyDoc, createFrame, createTv } from './defaults';
import {
  defaultItemRect,
  gridCornerForCenter,
  itemList,
  itemName,
  nextItemLabel,
  PLACEMENT_STEP,
  resizedAboutCenter,
  rotatedItem,
  rotatedRect,
  canRotate,
} from './items';
import { createDoor, createFixtureFromPreset } from './presets';
import { createSampleDoc } from './testing';
import { TV_CLEARANCE } from './tv';
import type { Fixture, FixtureId, GalleryItem, ItemId, WallDoc } from './types';

function withItems(doc: WallDoc, items: GalleryItem[]): WallDoc {
  for (const item of items) {
    doc.items[item.id] = item;
    doc.itemOrder.push(item.id);
  }
  return doc;
}
function withFixtures(doc: WallDoc, fixtures: Fixture[]): WallDoc {
  for (const f of fixtures) doc.fixtures[f.id as FixtureId] = f;
  return doc;
}
const W = inches(16);
const H = inches(20);

describe('itemList and names', () => {
  it('lists items back to front and skips an id with nothing behind it', () => {
    const doc = createSampleDoc();
    expect(itemList(doc).map((i) => i.id)).toEqual(doc.itemOrder);
    expect(itemList({ ...doc, itemOrder: ['ghost' as ItemId, ...doc.itemOrder] })).toHaveLength(doc.itemOrder.length);
  });

  it('names an item by its label, or its type when it has none', () => {
    expect(itemName({ label: 'Print', type: 'frame' })).toBe('Print');
    expect(itemName({ label: '', type: 'mirror' })).toBe('Mirror');
    expect(itemName({ label: '', type: 'tv' })).toBe('TV');
  });

  it('numbers new labels per type, reusing the lowest free number', () => {
    const doc = createEmptyDoc();
    expect(nextItemLabel(doc, 'frame')).toBe('Frame 1');
    withItems(doc, [
      createFrame(rect(0, 0, W, H), { label: 'Frame 1' }),
      createFrame(rect(0, 0, W, H), { label: 'Frame 3' }),
      createCanvas(rect(0, 0, W, H), { label: 'Canvas 1' }),
    ]);
    expect(nextItemLabel(doc, 'frame')).toBe('Frame 2');
    expect(nextItemLabel(doc, 'canvas')).toBe('Canvas 2');
    expect(nextItemLabel(doc, 'mirror')).toBe('Mirror 1');
  });
});

describe('centre and orientation helpers', () => {
  it('puts the corner on the 1/8" grid, never at -0', () => {
    expect(gridCornerForCenter({ x: 100, y: 200 }, inches(1), inches(2))).toEqual({ x: 92, y: 184 });
    expect(gridCornerForCenter({ x: 100.5, y: 100 }, 93 as typeof W, 93 as typeof W)).toEqual({ x: 54, y: 54 });
    const origin = gridCornerForCenter({ x: 0.2, y: 0.2 }, 1 as typeof W, 1 as typeof W);
    expect(Object.is(origin.x, 0) && Object.is(origin.y, 0)).toBe(true);
  });

  it('rotates about the centre, swapping width and height', () => {
    const tall = rect(inches(60), inches(40), W, H);
    const wide = rotatedRect(tall, 90);
    expect(wide).toEqual(rect(inches(58), inches(42), H, W));
    expect(rotatedRect(wide, 0)).toEqual(tall);
  });

  it('keeps the exact corner whenever it is a whole sixteenth, on the 1/8" grid or off it', () => {
    // Sides that differ by a multiple of 1/4" turn exactly: x 98, y 202.
    const piece = rect(100, 200, 160, 164);
    expect(rotatedRect(piece, 90)).toEqual(rect(98, 202, 164, 160));
    // Sides that differ by 1/8": the exact corner (x 99, y 201) is a whole sixteenth, so it is kept, off the grid.
    const eighth = rect(100, 200, 160, 162);
    const turnedEighth = rotatedRect(eighth, 90);
    expect(turnedEighth).toEqual(rect(99, 201, 162, 160));
    expect(rotatedRect(turnedEighth, 0)).toEqual(eighth);
  });

  it('m14a: a piece at an odd-sixteenth position comes back exactly after two turns', () => {
    // Was: (101, 200) -> (98, 202) -> (100, 200), 1/16" from where it started.
    const odd = rect(101, 200, 160, 164);
    const turned = rotatedRect(odd, 90);
    expect(turned).toEqual(rect(99, 202, 164, 160));
    expect(rotatedRect(turned, 0)).toEqual(odd);
    const frame = createFrame(odd);
    expect(rotatedItem(rotatedItem(frame))).toEqual(frame);
  });

  it('rounds only a corner that would be at a half-sixteenth: down on the way to 90°, back up on the way to 0° (A-series)', () => {
    const a4 = rect(10, 10, 132, 187);
    const turned = rotatedRect(a4, 90);
    expect(turned.w).toBe(187);
    expect(turned.h).toBe(132);
    // Exact corner: x -17.5, y 37.5.
    expect(turned).toEqual(rect(-18, 37, 187, 132));
    expect(rotatedRect(turned, 0)).toEqual(a4);
  });

  it('m14a: two rotations always return exactly to the start, whatever the position, size and way round', () => {
    const rectArb = fc.record({
      x: fc.integer({ min: -4000, max: 4000 }),
      y: fc.integer({ min: -4000, max: 4000 }),
      w: fc.integer({ min: 1, max: 3000 }),
      h: fc.integer({ min: 1, max: 3000 }),
    });
    fc.assert(
      fc.property(rectArb, fc.constantFrom(0 as const, 90 as const), (r, from) => {
        const start = rect(r.x, r.y, r.w, r.h);
        const first = from === 0 ? 90 : 0;
        const turned = rotatedRect(start, first);
        expect([turned.w, turned.h]).toEqual([start.h, start.w]);
        // A whole number of sixteenths, and never more than half a sixteenth from the exact centre.
        expect(Number.isInteger(turned.x) && Number.isInteger(turned.y)).toBe(true);
        expect(Math.abs(2 * turned.x + turned.w - (2 * start.x + start.w))).toBeLessThanOrEqual(1);
        expect(Math.abs(2 * turned.y + turned.h - (2 * start.y + start.h))).toBeLessThanOrEqual(1);
        expect(rotatedRect(turned, from)).toEqual(start);
        // And four turns, and six.
        let again = start;
        for (let i = 0; i < 3; i++) again = rotatedRect(rotatedRect(again, first), from);
        expect(again).toEqual(start);
      }),
      { numRuns: 2000, seed: 14 },
    );
  });

  it('rotatedItem flips rotation between 0 and 90 and keeps everything else', () => {
    const frame = createFrame(rect(inches(60), inches(40), W, H), { sizePreset: '16x20', mat: { color: 'black', top: inches(2), side: inches(2), bottom: inches(3) } });
    const turned = rotatedItem(frame);
    expect(turned).toEqual({ ...frame, rect: rect(inches(58), inches(42), H, W), rotation: 90 });
    expect(rotatedItem(turned)).toEqual(frame);
    expect(canRotate(frame)).toBe(true);
    expect(canRotate({ type: 'shelf' })).toBe(false);
    // A TV stays landscape.
    expect(canRotate({ type: 'tv' })).toBe(false);
  });

  it('resizes about the centre onto the grid', () => {
    expect(resizedAboutCenter(rect(100, 100, 40, 40), inches(1), inches(1))).toEqual(rect(112, 112, 16, 16));
  });
});

describe('defaultItemRect', () => {
  it('centres on the layout area across the wall and on the centerline up it', () => {
    // 144" wall, 3" margins: the area is centred on 72"; the centerline is 58".
    expect(defaultItemRect(createEmptyDoc(), W, H)).toEqual(rect(inches(64), inches(48), W, H));
  });

  it('holds a tall piece inside the layout area', () => {
    const doc = createEmptyDoc({ height: inches(80) });
    doc.wall = { ...doc.wall, trim: { ...doc.wall.trim, baseboard: { height: inches(6), keepOut: true } } };
    // Area runs 9" to 77"; a 60" piece centred on 58" would reach 88", so it is held to top out at 77".
    expect(defaultItemRect(doc, W, inches(60))).toEqual(rect(inches(64), inches(17), W, inches(60)));
  });

  it('steps right off a piece already sitting there, and on again for the next', () => {
    const doc = createEmptyDoc();
    const first = defaultItemRect(doc, W, H);
    withItems(doc, [createFrame(first)]);
    const second = defaultItemRect(doc, W, H);
    expect(second).toEqual(rect(first.x + PLACEMENT_STEP, first.y, W, H));
    withItems(doc, [createFrame(second)]);
    expect(defaultItemRect(doc, W, H).x).toBe(first.x + 2 * PLACEMENT_STEP);
    // A different size centred on either of them would hide it (or be hidden): it steps past both.
    expect(defaultItemRect(doc, inches(8), inches(10)).x).toBe(inches(68) + 2 * PLACEMENT_STEP);
  });

  it('does not land on a switch: it steps right until it is outside the clearance', () => {
    const plate = createFixtureFromPreset('switch-single', { x: inches(72), y: inches(58) });
    const doc = withFixtures(createEmptyDoc(), [plate]);
    const at = defaultItemRect(doc, W, H);
    expect(at.y).toBe(inches(48));
    expect(at.x).toBeGreaterThan(inches(64));
    expect(separation(at, plate.rect)).toBeGreaterThanOrEqual(doc.constraints.fixtureClearance);
    expect(separation(rect(at.x - PLACEMENT_STEP, at.y, W, H), plate.rect)).toBeLessThan(doc.constraints.fixtureClearance);
  });

  it('keeps the minimum gap from a locked piece, which is already hanging, and only steps off an unlocked one', () => {
    const doc = createEmptyDoc();
    const first = defaultItemRect(doc, W, H);
    // A locked piece where the new one would go: the new one lands 2" to its right.
    withItems(doc, [createFrame(first, { locked: true })]);
    expect(defaultItemRect(doc, W, H)).toEqual(rect(first.x + W + doc.constraints.minGap, first.y, W, H));
    // The same piece unlocked is only stepped off.
    const loose = createEmptyDoc();
    withItems(loose, [createFrame(first)]);
    expect(defaultItemRect(loose, W, H).x).toBe(first.x + PLACEMENT_STEP);
  });

  it('keeps the TV clearance, not just the minimum gap, from a locked TV', () => {
    const doc = createEmptyDoc();
    const first = defaultItemRect(doc, W, H);
    withItems(doc, [createTv(first, { locked: true })]);
    const at = defaultItemRect(doc, W, H);
    expect(at).toEqual(rect(first.x + W + TV_CLEARANCE, first.y, W, H));
    expect(separation(at, first)).toBe(TV_CLEARANCE);
  });

  it('wraps to the left of the area when everything to the right is taken', () => {
    // A door covering the wall from 60" to the right end.
    const door = createDoor(inches(63), { id: 'door', width: inches(78), casingWidth: inches(3) });
    const doc = withFixtures(createEmptyDoc(), [door]);
    const at = defaultItemRect(doc, W, H);
    expect(at).toEqual(rect(inches(3), inches(48), W, H));
    expect(at.x + at.w + doc.constraints.fixtureClearance).toBeLessThanOrEqual(inches(60));
  });

  it('settles for being off the fixture when no spot is outside its clearance', () => {
    // A 30" wall: the area runs 3" to 27". With a switch at 22", a 16" piece fits beside it only at
    // the far left, 1 5/8" away: off the switch, but inside its 3" clearance.
    const plate = createFixtureFromPreset('switch-single', { x: inches(22), y: inches(58) });
    const doc = withFixtures(createEmptyDoc({ width: inches(30) }), [plate]);
    const at = defaultItemRect(doc, W, H);
    expect(at.x).toBe(inches(3));
    expect(separation(at, plate.rect)).toBe(inches(1.625));
    expect(separation(at, plate.rect)).toBeLessThan(doc.constraints.fixtureClearance);
  });

  it('goes at the starting spot when the whole row is covered', () => {
    const door = createDoor(inches(3), { id: 'door', width: inches(138), casingWidth: inches(3) });
    const doc = withFixtures(createEmptyDoc(), [door]);
    expect(defaultItemRect(doc, W, H)).toEqual(rect(inches(64), inches(48), W, H));
  });

  it('still gives a spot on a wall too small for the piece or its margins', () => {
    const tiny = createEmptyDoc({ width: inches(5), height: inches(5) });
    const at = defaultItemRect(tiny, W, H);
    expect(at.w).toBe(W);
    expect(Number.isInteger(at.x) && Number.isInteger(at.y)).toBe(true);
  });
});
