import { fixtureRect, inches, rect, separation } from '@salon/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createCanvas, createEmptyDoc, createFrame, createTv } from './defaults';
import {
  defaultItemRect,
  gridCornerForCenter,
  itemList,
  itemName,
  nextItemLabel,
  nextNamedLabel,
  PLACEMENT_STEP,
  resizedAboutCenter,
  rotatedItem,
  rotatedRect,
  canRotate,
} from './items';
import { newItemId } from './ids';
import { createDoor, createFixtureFromPreset, createStairs, createWindow } from './presets';
import { selectKeepOuts } from './selectors';
import { createSampleDoc } from './testing';
import { TV_CLEARANCE } from './tv';
import type { Fixture, FixtureId, GalleryItem, ItemId, Rect, WallDoc } from './types';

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
const head = <T,>(list: readonly T[]): T => {
  const [only] = list;
  if (only === undefined) throw new Error('empty');
  return only;
};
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

describe('nextNamedLabel', () => {
  it('keeps a free name and numbers a taken one from 2', () => {
    const doc = createEmptyDoc();
    expect(nextNamedLabel(doc, 'Brass mirror')).toBe('Brass mirror');
    withItems(doc, [createFrame(rect(0, 0, W, H), { label: 'Brass mirror' })]);
    expect(nextNamedLabel(doc, 'Brass mirror')).toBe('Brass mirror 2');
    withItems(doc, [createFrame(rect(0, 0, W, H), { label: 'Brass mirror 2' })]);
    expect(nextNamedLabel(doc, 'Brass mirror')).toBe('Brass mirror 3');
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
  it('steps a new piece off a flight of stairs, though their keep-outs are kind trim', () => {
    // A flight from 40" in the middle of the 144" wall: the centred start is on the stairs.
    const doc = withFixtures(createEmptyDoc(), [createStairs(inches(40))]);
    const at = defaultItemRect(doc, W, H);
    for (const o of selectKeepOuts(doc).filter((k) => k.id.startsWith('stairs:'))) expect(separation(at, o.rect), o.id).toBeGreaterThanOrEqual(o.clearance);
  });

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

  it('puts the second piece beside the first and the third on its other side, each at exactly the minimum gap (L2)', () => {
    const doc = createEmptyDoc();
    const { minGap } = doc.constraints;
    const first = defaultItemRect(doc, W, H);
    expect(first).toEqual(rect(inches(64), inches(48), W, H));
    withItems(doc, [createFrame(first)]);
    // A tie between left and right goes right.
    const second = defaultItemRect(doc, W, H);
    expect(second).toEqual(rect(first.x + W + minGap, first.y, W, H));
    expect(separation(second, first)).toBe(minGap);
    withItems(doc, [createFrame(second)]);
    const third = defaultItemRect(doc, W, H);
    expect(third).toEqual(rect(first.x - W - minGap, first.y, W, H));
    expect(separation(third, first)).toBe(minGap);
    withItems(doc, [createFrame(third)]);
    // A different size goes to the nearer end of the row of three; for an 8" piece the two are as near, so right again.
    const small = defaultItemRect(doc, inches(8), inches(10));
    expect(small).toEqual(rect(second.x + W + minGap, inches(53), inches(8), inches(10)));
    expect(separation(small, second)).toBe(minGap);
  });

  it('tiles twelve pieces outward with no two closer than the minimum gap, all inside the layout area (L2)', () => {
    const doc = createEmptyDoc();
    const placed: Rect[] = [];
    for (let i = 0; i < 12; i++) {
      const at = defaultItemRect(doc, W, H);
      for (const other of placed) expect(separation(at, other), `${i}`).toBeGreaterThanOrEqual(doc.constraints.minGap);
      expect(at.x).toBeGreaterThanOrEqual(inches(3));
      expect(at.x + at.w).toBeLessThanOrEqual(inches(141));
      expect(at.y).toBeGreaterThanOrEqual(inches(3));
      expect(at.y + at.h).toBeLessThanOrEqual(inches(93));
      placed.push(at);
      withItems(doc, [createFrame(at, { id: newItemId(() => `p${i}`) })]);
    }
    // Seven fit along the centerline row (16" wide, 2" apart, in 138"); the rest go to the row above, from the middle out.
    expect(placed.filter((r) => r.y === inches(48))).toHaveLength(7);
    expect(placed[7]).toEqual(rect(inches(64), inches(48) + H + doc.constraints.minGap, W, H));
    // Each one is no further from the middle than the next on its row.
    const off = (r: Rect): number => Math.abs(r.x - inches(64));
    for (let i = 1; i < 7; i++) expect(off(placed[i] ?? head(placed))).toBeGreaterThanOrEqual(off(placed[i - 1] ?? head(placed)));
  });

  it('keeps the gap from an unlocked piece that is off the grid or of another size', () => {
    const doc = createEmptyDoc();
    // A piece at an odd sixteenth, covering the start: the new one goes to the first grid line that leaves the gap.
    const odd = rect(inches(60) + 1, inches(40), inches(30), inches(40));
    withItems(doc, [createFrame(odd)]);
    const at = defaultItemRect(doc, W, H);
    expect(at.x % 2).toBe(0);
    expect(separation(at, odd)).toBeGreaterThanOrEqual(doc.constraints.minGap);
    expect(separation(at, odd)).toBeLessThan(doc.constraints.minGap + 2);
  });

  it('falls back to the old rules, in order, on a wall with no room left (L2)', () => {
    // A 40" x 40" wall: the area is 34" square, and one 16" x 20" piece in the middle leaves no spot 2" from it.
    const doc = createEmptyDoc({ width: inches(40), height: inches(40) });
    doc.constraints = { ...doc.constraints, centerlineHeight: inches(20) };
    const first = defaultItemRect(doc, W, H);
    expect(first).toEqual(rect(inches(12), inches(10), W, H));
    withItems(doc, [createFrame(first)]);
    // Rule 2: only stepped off the unlocked piece.
    const second = defaultItemRect(doc, W, H);
    expect(second).toEqual(rect(first.x + PLACEMENT_STEP, first.y, W, H));
    // The same piece locked, and an 8" x 10" one to place: there is 9" either side of it, so rule 2 finds
    // no spot 2" from it, and rule 3 puts the new one right against it.
    const lockedDoc = createEmptyDoc({ width: inches(40), height: inches(40) });
    lockedDoc.constraints = { ...lockedDoc.constraints, centerlineHeight: inches(20) };
    withItems(lockedDoc, [createFrame(first, { locked: true })]);
    const beside = defaultItemRect(lockedDoc, inches(8), inches(10));
    expect(beside).toEqual(rect(first.x + W, inches(15), inches(8), inches(10)));
    expect(separation(beside, first)).toBe(0);
    // And when the locked piece fills the wall, the starting spot.
    const full = createEmptyDoc({ width: inches(40), height: inches(40) });
    full.constraints = { ...full.constraints, centerlineHeight: inches(20) };
    withItems(full, [createFrame(rect(inches(3), inches(3), inches(34), inches(34)), { locked: true })]);
    expect(defaultItemRect(full, W, H)).toEqual(first);
  });

  it('is deterministic: the same wall gives the same spot, whatever order the pieces are held in', () => {
    const build = (order: number[]): WallDoc => {
      const doc = createEmptyDoc();
      const rects = [rect(inches(64), inches(48), W, H), rect(inches(82), inches(48), W, H), rect(inches(46), inches(48), W, H), rect(inches(20), inches(60), inches(8), inches(10))];
      withItems(doc, order.map((i) => createFrame(rects[i] ?? head(rects), { id: newItemId(() => `p${i}`) })));
      return doc;
    };
    const a = defaultItemRect(build([0, 1, 2, 3]), W, H);
    expect(defaultItemRect(build([0, 1, 2, 3]), W, H)).toEqual(a);
    expect(defaultItemRect(build([3, 2, 1, 0]), W, H)).toEqual(a);
    expect(defaultItemRect(build([2, 0, 3, 1]), W, H)).toEqual(a);
  });

  it('stays fast: the 60th piece is placed in a few milliseconds (L2)', () => {
    const doc = createEmptyDoc({ width: inches(280), height: inches(108) });
    const sizes: Array<[number, number]> = [
      [5, 7],
      [8, 10],
      [11, 14],
    ];
    for (let i = 0; i < 59; i++) {
      const [pw, ph] = sizes[i % 3] ?? [8, 10];
      const at = defaultItemRect(doc, inches(pw), inches(ph));
      withItems(doc, [createFrame(at, { id: newItemId(() => `p${i}`) })]);
    }
    // Warm, then the best of a few runs: a loose bound that a walk over every inch for every piece would not meet on a slow machine.
    defaultItemRect(doc, inches(8), inches(10));
    let best = Infinity;
    for (let run = 0; run < 5; run++) {
      const t0 = performance.now();
      defaultItemRect(doc, inches(8), inches(10));
      best = Math.min(best, performance.now() - t0);
    }
    expect(best).toBeLessThan(5);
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

  it('keeps the minimum gap from a piece already there, locked or not (L2)', () => {
    for (const locked of [true, false]) {
      const doc = createEmptyDoc();
      const first = defaultItemRect(doc, W, H);
      withItems(doc, [createFrame(first, { locked })]);
      expect(defaultItemRect(doc, W, H)).toEqual(rect(first.x + W + doc.constraints.minGap, first.y, W, H));
    }
  });

  it('keeps the TV clearance, not just the minimum gap, from a TV, locked or not', () => {
    for (const locked of [true, false]) {
      const doc = createEmptyDoc();
      const first = defaultItemRect(doc, W, H);
      withItems(doc, [createTv(first, { locked })]);
      const at = defaultItemRect(doc, W, H);
      expect(at).toEqual(rect(first.x + W + TV_CLEARANCE, first.y, W, H));
      expect(separation(at, first)).toBe(TV_CLEARANCE);
    }
  });

  it('keeps the TV clearance from a locked TV in the fallback too, when the wall has no room at the gap', () => {
    // A 40" x 40" wall (area 3" to 37") filled by one unlocked piece, so rule 1 finds nothing. A locked
    // 8" x 5" TV sits at 28" on the centerline row: at the 2" gap the new piece would go at 17" (one
    // step off the big piece's centre); held at the TV clearance it wraps to the area's left edge.
    const doc = createEmptyDoc({ width: inches(40), height: inches(40) });
    doc.constraints = { ...doc.constraints, centerlineHeight: inches(20) };
    const tv = rect(inches(28), inches(15), inches(8), inches(5));
    withItems(doc, [createFrame(rect(inches(3), inches(3), inches(34), inches(34))), createTv(tv, { locked: true })]);
    const at = defaultItemRect(doc, inches(8), inches(10));
    expect(at).toEqual(rect(inches(3), inches(15), inches(8), inches(10)));
    expect(separation(at, tv)).toBeGreaterThanOrEqual(TV_CLEARANCE);
  });

  it('goes left when everything to the right is taken, as near the middle as the clearance lets it (L2)', () => {
    // A door covering the wall from 60" to the right end.
    const door = createDoor(inches(63), { id: 'door', width: inches(78), casingWidth: inches(3) });
    const doc = withFixtures(createEmptyDoc(), [door]);
    const at = defaultItemRect(doc, W, H);
    // Exactly the clearance from the casing: 60" less 3" less its own 16".
    expect(at).toEqual(rect(inches(41), inches(48), W, H));
    expect(at.x + at.w + doc.constraints.fixtureClearance).toBe(inches(60));
  });

  it('goes to a row above or below when the centerline row has no spot outside a clearance (G8)', () => {
    // A 30" wall: the area runs 3" to 27". With a switch at 22", a 16" piece on the centerline
    // row is never outside its 3" clearance. The next row up (the piece's height and the gap
    // higher) is clear of it.
    const plate = createFixtureFromPreset('switch-single', { x: inches(22), y: inches(58) });
    const doc = withFixtures(createEmptyDoc({ width: inches(30) }), [plate]);
    const at = defaultItemRect(doc, W, H);
    expect(at).toEqual(rect(inches(7), inches(48) + H + doc.constraints.minGap, W, H));
    expect(separation(at, plate.rect)).toBeGreaterThanOrEqual(doc.constraints.fixtureClearance);
  });

  it('settles for being off the fixture when no row has a spot outside its clearance', () => {
    // The same wall, 60" high: there is no room for a row above or below (the area runs 3" to 57").
    const plate = createFixtureFromPreset('switch-single', { x: inches(22), y: inches(30) });
    const doc = withFixtures(createEmptyDoc({ width: inches(30), height: inches(60) }), [plate]);
    doc.constraints = { ...doc.constraints, centerlineHeight: inches(30) };
    const at = defaultItemRect(doc, W, H);
    expect(at.x).toBe(inches(3));
    expect(separation(at, plate.rect)).toBe(inches(1.625));
    expect(separation(at, plate.rect)).toBeLessThan(doc.constraints.fixtureClearance);
  });

  it('on a wall with a door, a window and a TV across the centerline, new pieces go above them, clear of all three (G8)', () => {
    // Along the centerline row there is nowhere outside a clearance: the door and its casing to
    // 45 1/2", the window and its casing from 49" to 95", and a mounted (locked) TV from 100".
    const door = createDoor(inches(6), { id: 'door', width: inches(36), casingWidth: inches(3.5) });
    const window = createWindow(inches(52), { id: 'window', width: inches(40), height: inches(40), sillHeight: inches(36), casingWidth: inches(3) });
    const doc = withFixtures(createEmptyDoc(), [door, window]);
    const tv = createFrame(rect(inches(100), inches(40), inches(40), inches(24)), { id: newItemId(() => 'tv'), label: 'TV', locked: true });
    doc.items[tv.id] = tv;
    doc.itemOrder.push(tv.id);
    const { fixtureClearance, minGap } = doc.constraints;

    const placed: Rect[] = [];
    for (let i = 0; i < 3; i++) {
      const at = defaultItemRect(doc, W, H);
      placed.push(at);
      // Not on the centerline row, and clear of every wall feature and of the TV.
      expect(at.y).not.toBe(inches(48));
      for (const f of [door, window]) expect(separation(at, fixtureRect(f)), `${i}: ${f.id}`).toBeGreaterThanOrEqual(fixtureClearance);
      expect(separation(at, tv.rect), `${i}: tv`).toBeGreaterThanOrEqual(minGap);
      // And the minimum gap from the ones added before it.
      for (const earlier of placed.slice(0, -1)) expect(separation(at, earlier), `${i}: earlier`).toBeGreaterThanOrEqual(minGap);
      // Wholly inside the layout area.
      expect(at.y + at.h).toBeLessThanOrEqual(inches(96 - 3));
      expect(at.x + at.w).toBeLessThanOrEqual(inches(144 - 3));
      const frame = createFrame(at, { id: newItemId(() => `new${i}`), label: `New ${i}` });
      doc.items[frame.id] = frame;
      doc.itemOrder.push(frame.id);
    }
    // The first one: above the TV, just right of the window's clearance.
    expect(placed[0]).toEqual(rect(inches(98), inches(70), W, H));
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
