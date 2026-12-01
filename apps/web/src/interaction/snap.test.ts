import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, createFrame } from '../doc/defaults';
import { newFixtureId, newItemId } from '../doc/ids';
import type { ItemId, WallDoc } from '../doc/types';
import { moveLimits } from './move';
import { sceneOf, type Scene } from './scene';
import { gapGuideSide, readoutsFor, readoutState, restingReadouts, snapContext, snapOffset, snapSourceOf, snapThreshold } from './snap';

const id = (raw: string): ItemId => newItemId(() => raw);

/** A 144" x 96" wall with frame `a` at 20", 44" and frame `b` at 60", 20" (both 8 x 10), and a switch. */
function wall(): WallDoc {
  const doc = createEmptyDoc();
  for (const [name, x, y] of [
    ['a', 20, 44],
    ['b', 60, 20],
  ] as const) {
    const frame = createFrame(rect(inches(x), inches(y), inches(8), inches(10)), { id: id(name), label: name });
    doc.items[frame.id] = frame;
    doc.itemOrder.push(frame.id);
  }
  const plate = newFixtureId(() => 'switch');
  doc.fixtures[plate] = { type: 'fixture', id: plate, label: 'Switch', preset: 'switch-single', shape: 'rect', rect: rect(inches(100), inches(64), 44, 72) };
  return doc;
}

const context = (scene: Scene, ids: string[], copy = false) => {
  const ctx = snapContext(scene, ids, copy);
  if (ctx === null) throw new Error('the scene has nothing to snap to');
  return ctx;
};

describe('snapThreshold', () => {
  it('is 6 screen pixels in wall units, and never under one unit', () => {
    expect(snapThreshold(0.3)).toBe(20);
    expect(snapThreshold(1)).toBe(6);
    expect(snapThreshold(4)).toBe(2);
    expect(snapThreshold(40)).toBe(1);
    expect(snapThreshold(0)).toBe(1);
  });
});

describe('snapSourceOf and snapContext', () => {
  it('takes the fixtures, the layout area and the constraints from the doc', () => {
    const source = snapSourceOf(wall());
    expect(source.fixtures).toEqual([{ id: 'switch', rect: rect(inches(100), inches(64), 44, 72) }]);
    expect(source.layoutArea).toEqual(rect(inches(3), inches(3), inches(138), inches(90)));
    expect(source).toMatchObject({ centerlineHeight: inches(57), minGap: inches(2) });
  });

  it('snaps to everything that is not moving, and in a copy drag to the originals too', () => {
    const scene = sceneOf(wall());
    expect(context(scene, ['b']).statics.map((s) => s.id)).toEqual(['a']);
    expect(context(scene, ['b'], true).statics.map((s) => s.id)).toEqual(['a', 'b']);
    expect(context(scene, []).statics.map((s) => s.id)).toEqual(['a', 'b']);
  });

  it('is null for a scene with nothing to snap to', () => {
    expect(snapContext({ pieces: [], wall: { x: 0, y: 0, w: 100, h: 100 }, quantum: 2 }, [], false)).toBeNull();
  });
});

describe('snapOffset', () => {
  const scene = sceneOf(wall());
  const b = { x: inches(60), y: inches(20), w: inches(8), h: inches(10) };

  it('pulls the box onto the standard gap and reports the guide', () => {
    // 0.5" short of 2" right of `a` (right edge 28"), 3" higher than it.
    const offset = { x: inches(-29.5), y: inches(27) };
    const out = snapOffset(context(scene, ['b']), b, offset, 20, 2);
    expect(out.offset).toEqual({ x: inches(-30), y: inches(27) });
    expect(out.guides).toEqual([{ axis: 'x', pos2: 2 * inches(30), kind: 'gap', from: inches(47), to: inches(54), sourceId: 'a', edge: inches(28) }]);
  });

  it('leaves the offset alone when nothing is in range, and still reports lines the box is already on', () => {
    const ctx = context(scene, ['b']);
    // Dragged 1/8" along a line it is already on: nothing to correct.
    expect(snapOffset(ctx, b, { x: inches(31), y: 0 }, 1, 2)).toEqual({ offset: { x: inches(31), y: 0 }, guides: [] });
    const level = snapOffset(ctx, b, { x: inches(20), y: inches(24) }, 1, 2);
    expect(level.offset).toEqual({ x: inches(20), y: inches(24) });
    expect(level.guides.map((g) => g.kind)).toEqual(['edge', 'center', 'edge']);
  });

  it('does not apply a correction the move limits would refuse', () => {
    const ctx = context(scene, ['b']);
    const offset = { x: inches(-29.5), y: inches(27) };
    const open = moveLimits([{ id: 'b', kind: 'item', rect: b, locked: false, axes: 'xy' }], scene.wall);
    expect(snapOffset(ctx, b, offset, 20, 2, open).offset.x).toBe(inches(-30));
    const tight = { min: { x: inches(-29.5), y: -9999 }, max: { x: 9999, y: 9999 } };
    expect(snapOffset(ctx, b, offset, 20, 2, tight)).toEqual({ offset, guides: [] });
  });

  it('snaps a box that is off the 1/8" grid on a 1/16" grid, so its edge can meet a line', () => {
    const odd = { ...b, x: b.x + 1 };
    // Its left edge is 5 units right of the gap line (30").
    const out = snapOffset(context(scene, ['b']), odd, { x: inches(-30) + 4, y: inches(27) }, 20, 2);
    expect(odd.x + out.offset.x).toBe(inches(30));
  });
});

describe('readouts', () => {
  const doc = wall();
  const scene = sceneOf(doc);
  const ctx = context(scene, ['b']);
  // `b` 2" right of `a`, 3" higher.
  const box = { x: inches(30), y: inches(47), w: inches(8), h: inches(10) };

  it('measure all four sides of the moving box', () => {
    const out = readoutsFor(box, ctx.statics, ctx.wall);
    expect(out.left).toMatchObject({ distance: inches(2), toId: 'a' });
    expect(out.right).toMatchObject({ distance: inches(106), toId: 'wall' });
    expect(out.top).toMatchObject({ distance: inches(39), toId: 'wall' });
    expect(out.bottom).toMatchObject({ distance: inches(47), toId: 'wall' });
  });

  it('leave out a side that a gap guide to the same piece already draws', () => {
    const { guides } = snapOffset(ctx, box, { x: 0, y: 0 }, 20, 2);
    expect(guides.map(gapGuideSide)).toEqual(['left']);
    const out = readoutsFor(box, ctx.statics, ctx.wall, guides);
    expect(out.left).toBeUndefined();
    expect(Object.keys(out).sort()).toEqual(['bottom', 'right', 'top']);
    // A gap guide to some other piece leaves the readout in place.
    const other = [{ ...guides[0], sourceId: 'zz' }] as typeof guides;
    expect(readoutsFor(box, ctx.statics, ctx.wall, other).left).toBeDefined();
  });

  it('name the side a gap guide is on, and none for other guides', () => {
    const gap = { kind: 'gap', from: inches(0), to: inches(1) } as const;
    expect(gapGuideSide({ ...gap, axis: 'x', pos2: 200, edge: inches(10) })).toBe('right');
    expect(gapGuideSide({ ...gap, axis: 'y', pos2: 200, edge: inches(1) })).toBe('bottom');
    expect(gapGuideSide({ ...gap, axis: 'y', pos2: 200, edge: inches(10) })).toBe('top');
    expect(gapGuideSide({ ...gap, axis: 'x', pos2: 200 })).toBeNull();
    expect(gapGuideSide({ ...gap, kind: 'edge', axis: 'x', pos2: 200 })).toBeNull();
  });

  it('mark a gap to a piece as exact or under the standard gap, and never a gap to the wall', () => {
    const to = (toId: string, distance: number) => ({ distance: inches(distance), toId, from: { x: inches(0), y: inches(0) }, to: { x: inches(0), y: inches(0) } });
    expect(readoutState(to('a', 2), inches(2))).toBe('exact');
    expect(readoutState(to('a', 1.5), inches(2))).toBe('under');
    expect(readoutState(to('a', 3), inches(2))).toBe('plain');
    expect(readoutState(to('wall', 2), inches(2))).toBe('plain');
    expect(readoutState(to('wall', 1), inches(2))).toBe('plain');
  });

  it('are given for a single item at rest, against every other item', () => {
    const out = restingReadouts(doc, 'a');
    // `a` (20", 44") has nothing level with it: all four go to the wall.
    expect(out).toMatchObject({ left: { distance: inches(20), toId: 'wall' }, bottom: { distance: inches(44), toId: 'wall' } });
    doc.items[id('b')] = { ...doc.items[id('b')]!, rect: rect(inches(40), inches(44), inches(8), inches(10)) };
    expect(restingReadouts(doc, 'a')?.right).toMatchObject({ distance: inches(12), toId: 'b' });
    expect(restingReadouts(doc, 'switch')).toBeNull();
    expect(restingReadouts(doc, 'gone')).toBeNull();
  });
});
