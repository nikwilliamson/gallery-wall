import { inches, rect, snapLines } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createArea, withArea } from '../doc/areas';
import { createEmptyDoc, createFrame } from '../doc/defaults';
import { newFixtureId, newItemId } from '../doc/ids';
import type { ItemId, WallDoc } from '../doc/types';
import { moveLimits } from './move';
import { sceneOf, type Scene } from './scene';
import { EDITING_WALL } from './selection';
import { gapGuideSide, PIECE_SUBJECT, readoutMark, readoutsFor, restingReadouts, snapContext, snapOffset, snapSourceOf, snapThreshold, type Subject } from './snap';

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

/** The same wall with a 32" × 80" door, 2" casing, its opening's left edge at 20". */
function withDoor(doc: WallDoc): WallDoc {
  const door = newFixtureId(() => 'door');
  doc.fixtures[door] = { type: 'door', id: door, label: 'Door', x: inches(20), width: inches(32), height: inches(80), casingWidth: inches(2) };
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
    expect(source).toMatchObject({ centerlineHeight: inches(58), minGap: inches(2), fixtureClearance: inches(3) });
  });

  it('measures to everything that is not moving, pieces and wall features, and in a copy drag to the originals too', () => {
    const scene = sceneOf(wall());
    expect(context(scene, ['b']).statics.map((s) => s.id)).toEqual(['a', 'switch']);
    expect(context(scene, ['b'], true).statics.map((s) => s.id)).toEqual(['a', 'b', 'switch']);
    expect(context(scene, []).statics.map((s) => s.id)).toEqual(['a', 'b', 'switch']);
    expect(context(scene, ['b']).statics.map((s) => s.kind)).toEqual(['piece', 'feature']);
    expect(context(scene, ['b'])).toMatchObject({ subject: PIECE_SUBJECT, rules: { minGap: inches(2), fixtureClearance: inches(3) } });
  });

  it('a moving piece snaps to the other pieces (edges, centers, the standard gap) and to a wall feature’s edges', () => {
    const kinds = (ids: string[]) => {
      const lines = snapLines(context(sceneOf(wall()), ids, false).index);
      return (source: string) => [...new Set(lines.filter((l) => l.sourceId === source).map((l) => l.kind))].sort();
    };
    const of = kinds(['b']);
    expect(of('a')).toEqual(['center', 'edge', 'gap']);
    expect(of('switch')).toEqual(['fixture-edge']);
    expect(of('b')).toEqual([]);
  });

  it('a moving wall feature snaps to the other features’ edges and centers and to the pieces’ edges, with no standard gap', () => {
    const doc = withDoor(wall());
    const scene = sceneOf(doc, EDITING_WALL);
    const ctx = context(scene, ['switch']);
    const lines = snapLines(ctx.index);
    const of = (source: string) => [...new Set(lines.filter((l) => l.sourceId === source).map((l) => l.kind))].sort();
    // The door is measured and snapped to as its opening: 20" to 52" across, the floor to 80".
    expect(of('door')).toEqual(['center', 'edge']);
    expect(lines.filter((l) => l.sourceId === 'door' && l.axis === 'x').map((l) => l.pos2 / 2)).toEqual([inches(20), inches(36), inches(52)]);
    expect(of('a')).toEqual(['fixture-edge']);
    expect(of('b')).toEqual(['fixture-edge']);
    expect(of('switch')).toEqual([]);
    expect(lines.some((l) => l.kind === 'gap')).toBe(false);
    // The wall's center, the layout area and the centerline are there as for a piece.
    expect(new Set(lines.filter((l) => l.sourceId === undefined).map((l) => l.kind))).toEqual(new Set(['wall-center', 'area-edge', 'area-center', 'centerline']));
    expect(ctx.subject).toEqual({ kind: 'feature', casing: 0 });
    expect(ctx.statics.map((s) => [s.id, s.kind, s.casing])).toEqual([
      ['a', 'piece', 0],
      ['b', 'piece', 0],
      ['door', 'feature', inches(2)],
    ]);
    // A door that is moving carries its own casing; several features together carry none.
    expect(context(scene, ['door']).subject).toEqual({ kind: 'feature', casing: inches(2) });
    expect(context(scene, ['door', 'switch']).subject).toEqual({ kind: 'feature', casing: 0 });
    // A piece moving with a feature is a drag of pieces.
    expect(context(scene, ['a', 'switch']).subject).toEqual(PIECE_SUBJECT);
  });

  it('is null for a scene with nothing to snap to', () => {
    expect(snapContext({ pieces: [], wall: { x: 0, y: 0, w: 100, h: 100 }, quantum: 2 }, [], false)).toBeNull();
  });
});

describe('snapping with areas', () => {
  /** The wall above with a layout area `la` (30".."70" x 30".."60") and a keep-clear area `kc` (80".."92" x 10".."30"). */
  function withAreas(): WallDoc {
    const base = wall();
    const one = withArea(base, createArea(base, 'layout', rect(inches(30), inches(30), inches(40), inches(30)), 'LA', () => 'la'));
    return withArea(one, createArea(one, 'clear', rect(inches(80), inches(10), inches(12), inches(20)), 'KC', () => 'kc'));
  }
  const xLines = (ctx: ReturnType<typeof context>, kind: string) =>
    snapLines(ctx.index)
      .filter((l) => l.axis === 'x' && l.kind === kind)
      .map((l) => `${l.pos2 / 32}${l.sourceId === undefined ? '' : `:${l.sourceId}`}`);

  it('gives the doc’s areas, of both kinds, to the snap source', () => {
    expect(snapSourceOf(withAreas()).areas).toEqual([
      { id: 'la', rect: rect(inches(30), inches(30), inches(40), inches(30)), kind: 'layout' },
      { id: 'kc', rect: rect(inches(80), inches(10), inches(12), inches(20)), kind: 'clear' },
    ]);
  });

  it('a moving piece snaps to a layout area’s edges and center, not to a keep-clear area', () => {
    const ctx = context(sceneOf(withAreas()), ['a']);
    expect(xLines(ctx, 'area-edge')).toEqual(['3', '30:la', '70:la', '141']);
    expect(xLines(ctx, 'area-center')).toEqual(['50:la', '72']);
    expect(snapLines(ctx.index).some((l) => l.sourceId === 'kc')).toBe(false);
  });

  it('a moving area snaps to the wall’s edges, the features’ edges and the other areas, and never to a piece', () => {
    const ctx = context(sceneOf(withAreas()), ['la']);
    expect(xLines(ctx, 'fixture-edge')).toEqual(['0:wall', '100:switch', expect.stringMatching(/^102\.75/), '144:wall']);
    expect(xLines(ctx, 'area-edge')).toEqual(['3', '80:kc', '92:kc', '141']);
    expect(snapLines(ctx.index).some((l) => l.sourceId === 'a' || l.sourceId === 'b' || l.sourceId === 'la' || l.kind === 'gap' || l.kind === 'edge')).toBe(false);
    // Its readouts measure to the wall alone, and are judged by no rule.
    expect(ctx.statics).toEqual([]);
    expect(readoutsFor({ x: inches(30), y: inches(30), w: inches(40), h: inches(30) }, ctx).left).toMatchObject({ distance: inches(30), toKind: 'wall', mark: 'plain' });
  });

  it('an area is never the nearest thing a gap readout measures to, moving or at rest, and has no readouts of its own', () => {
    // Frame a (20".."28" x 44".."54") with a keep-clear area 2" to its right and a layout area 2" above it.
    const base = wall();
    const one = withArea(base, createArea(base, 'clear', rect(inches(30), inches(40), inches(12), inches(20)), 'KC', () => 'kc'));
    const doc = withArea(one, createArea(one, 'layout', rect(inches(16), inches(56), inches(20), inches(10)), 'LA', () => 'la'));
    const ctx = context(sceneOf(doc), ['a']);
    expect(ctx.statics.map((t) => t.id).sort()).toEqual(['b', 'switch']);
    const moving = readoutsFor(doc.items[id('a')]!.rect, ctx);
    const resting = restingReadouts(doc, 'a');
    for (const out of [moving, resting]) {
      expect(out?.right).toMatchObject({ toId: 'wall' });
      expect(out?.top).toMatchObject({ toId: 'wall' });
      expect(Object.values(out ?? {}).some((r) => r?.toId === 'kc' || r?.toId === 'la')).toBe(false);
    }
    expect(restingReadouts(doc, 'kc')).toBeNull();
  });

  it('an area is no obstacle to moving a piece: the limits are the wall\'s alone', () => {
    const base = wall();
    const doc = withArea(base, createArea(base, 'clear', rect(inches(30), inches(40), inches(12), inches(20)), 'KC', () => 'kc'));
    const piece = sceneOf(doc).pieces.filter((p) => p.id === 'a');
    expect(moveLimits(piece, sceneOf(doc).wall)).toEqual(moveLimits(sceneOf(base).pieces.filter((p) => p.id === 'a'), sceneOf(base).wall));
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

  it('a wall feature snaps to another feature’s edge and center; a door only across the wall', () => {
    const doc = withDoor(wall());
    const scene = sceneOf(doc, EDITING_WALL);
    const plate = { x: inches(100), y: inches(64), w: 44, h: 72 };
    // The switch dragged to 1/4" right of the door opening's right edge (52"): its left edge is pulled onto it.
    const beside = snapOffset(context(scene, ['switch']), plate, { x: inches(-47.75), y: inches(-30) }, 20, 2);
    expect(plate.x + beside.offset.x).toBe(inches(52));
    expect(beside.guides.map((g) => `${g.axis}:${g.kind}`)).toContain('x:edge');
    // Up the wall, its center comes onto the door's (40" up): 72 units tall, so its bottom edge sits 36 below.
    const level = snapOffset(context(scene, ['switch']), plate, { x: inches(-30), y: inches(-26) + 4 }, 20, 2);
    expect(plate.y + level.offset.y + 36).toBe(inches(40));
    // A door slides along the floor: across the wall it snaps (its left edge onto frame `b`'s right, 68"), up it never.
    const opening = { x: inches(20), y: 0, w: inches(32), h: inches(80) };
    const slid = snapOffset(context(scene, ['door']), opening, { x: inches(48) + 6, y: 0 }, 20, 2, undefined, 'x');
    expect(slid.offset).toEqual({ x: inches(48), y: 0 });
    expect(slid.guides.length).toBeGreaterThan(0);
    expect(slid.guides.every((g) => g.axis === 'x')).toBe(true);
    // The same drag with nothing in reach across the wall is left alone, whatever is in reach up it.
    const free = snapOffset(context(scene, ['door']), opening, { x: inches(30) + 6, y: 0 }, 4, 2, undefined, 'x');
    expect(free.offset).toEqual({ x: inches(30) + 6, y: 0 });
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
    const out = readoutsFor(box, ctx);
    expect(out.left).toMatchObject({ distance: inches(2), toId: 'a', toKind: 'piece', mark: 'exact' });
    expect(out.right).toMatchObject({ distance: inches(106), toId: 'wall', toKind: 'wall', mark: 'plain' });
    expect(out.top).toMatchObject({ distance: inches(39), toId: 'wall' });
    expect(out.bottom).toMatchObject({ distance: inches(47), toId: 'wall' });
  });

  it('measure to the nearest thing of any kind: a frame beside a switch reads its distance to the switch', () => {
    // The switch is at 100", 64" (2 3/4" × 4 1/2"). A frame whose right edge is 2" short of it, level with it.
    const beside = { x: inches(90), y: inches(60), w: inches(8), h: inches(10) };
    const out = readoutsFor(beside, ctx);
    expect(out.right).toMatchObject({ distance: inches(2), toId: 'switch', toKind: 'feature', mark: 'under' });
    // At exactly the 3" fixture clearance it is marked like the standard gap is; beyond it, plain.
    expect(readoutsFor({ ...beside, x: inches(89) }, ctx).right).toMatchObject({ distance: inches(3), toId: 'switch', mark: 'exact' });
    expect(readoutsFor({ ...beside, x: inches(80) }, ctx).right).toMatchObject({ distance: inches(12), toId: 'switch', mark: 'plain' });
    // A piece nearer than the switch on the same side wins, whatever its kind.
    expect(readoutsFor({ ...beside, x: inches(40), y: inches(47) }, ctx).left).toMatchObject({ distance: inches(12), toId: 'a', toKind: 'piece', mark: 'plain' });
  });

  it('measure to a door’s opening, and judge the clearance from its casing', () => {
    const withTheDoor = context(sceneOf(withDoor(wall())), ['b']);
    // The opening runs 20" to 52" with 2" casing. A frame 5" right of the opening is 3" clear of the casing: exact.
    const at = (x: number) => readoutsFor({ x: inches(x), y: inches(10), w: inches(8), h: inches(10) }, withTheDoor).left;
    expect(at(57)).toMatchObject({ distance: inches(5), toId: 'door', toKind: 'feature', mark: 'exact' });
    expect(at(56)).toMatchObject({ distance: inches(4), mark: 'under' });
    expect(at(60)).toMatchObject({ distance: inches(8), mark: 'plain' });
    // Over the casing but off the opening: the distance is to the opening, and it is under the clearance.
    expect(at(53)).toMatchObject({ distance: inches(1), toId: 'door', mark: 'under' });
  });

  it('leave out a side that a gap guide to the same piece already draws', () => {
    const { guides } = snapOffset(ctx, box, { x: 0, y: 0 }, 20, 2);
    expect(guides.map(gapGuideSide)).toEqual(['left']);
    const out = readoutsFor(box, ctx, guides);
    expect(out.left).toBeUndefined();
    expect(Object.keys(out).sort()).toEqual(['bottom', 'right', 'top']);
    // A gap guide to some other piece leaves the readout in place.
    const other = [{ ...guides[0], sourceId: 'zz' }] as typeof guides;
    expect(readoutsFor(box, ctx, other).left).toBeDefined();
  });

  it('name the side a gap guide is on, and none for other guides', () => {
    const gap = { kind: 'gap', from: inches(0), to: inches(1) } as const;
    expect(gapGuideSide({ ...gap, axis: 'x', pos2: 200, edge: inches(10) })).toBe('right');
    expect(gapGuideSide({ ...gap, axis: 'y', pos2: 200, edge: inches(1) })).toBe('bottom');
    expect(gapGuideSide({ ...gap, axis: 'y', pos2: 200, edge: inches(10) })).toBe('top');
    expect(gapGuideSide({ ...gap, axis: 'x', pos2: 200 })).toBeNull();
    expect(gapGuideSide({ ...gap, kind: 'edge', axis: 'x', pos2: 200 })).toBeNull();
  });

  it('mark a gap by the rule that governs it: the minimum gap between pieces, the clearance to a wall feature, nothing to the wall', () => {
    const rules = { minGap: inches(2), fixtureClearance: inches(3) };
    const piece = { kind: 'piece', casing: 0 } as const;
    const plate = { kind: 'feature', casing: 0 } as const;
    const door = { kind: 'feature', casing: inches(2) } as const;
    const mark = (d: number, subject: Subject, target: typeof piece | typeof plate | typeof door | undefined) => readoutMark(inches(d), subject, target, rules);
    // Piece to piece: the minimum gap.
    expect([mark(2, PIECE_SUBJECT, piece), mark(1.5, PIECE_SUBJECT, piece), mark(3, PIECE_SUBJECT, piece)]).toEqual(['exact', 'under', 'plain']);
    // Piece to a wall feature: the fixture clearance, not the gap.
    expect([mark(3, PIECE_SUBJECT, plate), mark(2, PIECE_SUBJECT, plate), mark(4, PIECE_SUBJECT, plate)]).toEqual(['exact', 'under', 'plain']);
    // To a door the distance is to the opening and the clearance is from the casing.
    expect([mark(5, PIECE_SUBJECT, door), mark(4.5, PIECE_SUBJECT, door), mark(6, PIECE_SUBJECT, door)]).toEqual(['exact', 'under', 'plain']);
    // A wall feature that is itself moving is judged against the pieces the same way, by its own casing.
    expect([mark(3, plate, piece), mark(1, plate, piece), mark(5, door, piece), mark(4, door, piece)]).toEqual(['exact', 'under', 'exact', 'under']);
    // No rule between two wall features, or to a wall edge.
    expect([mark(0, plate, door), mark(3, door, plate), mark(2, PIECE_SUBJECT, undefined), mark(0, plate, undefined)]).toEqual(['plain', 'plain', 'plain', 'plain']);
  });

  it('are given for a single item at rest, against everything else on the wall', () => {
    const out = restingReadouts(doc, 'a');
    // `a` (20", 44") has nothing level with it: all four go to the wall.
    expect(out).toMatchObject({ left: { distance: inches(20), toId: 'wall' }, bottom: { distance: inches(44), toId: 'wall' } });
    doc.items[id('b')] = { ...doc.items[id('b')]!, rect: rect(inches(40), inches(44), inches(8), inches(10)) };
    expect(restingReadouts(doc, 'a')?.right).toMatchObject({ distance: inches(12), toId: 'b', toKind: 'piece', mark: 'plain' });
    expect(restingReadouts(doc, 'gone')).toBeNull();
  });

  it('are given for a wall feature at rest too, measured from its body', () => {
    const room = withDoor(wall());
    // The switch (100", 64") has nothing level with it but the door's opening to its left: 52" to 100".
    expect(restingReadouts(room, 'switch')).toMatchObject({
      left: { distance: inches(48), toId: 'door', toKind: 'feature', mark: 'plain' },
      right: { distance: inches(144 - 102.75), toId: 'wall' },
    });
    // The door, from its opening: 20" from the left corner, and to frame `b` (60", 20") on its right, 8" away, 6" clear of the casing.
    expect(restingReadouts(room, 'door')).toMatchObject({ left: { distance: inches(20), toId: 'wall' }, right: { distance: inches(8), toId: 'b', toKind: 'piece', mark: 'plain' } });
    // 3" clear of the casing is exactly the clearance.
    room.items[id('b')] = { ...room.items[id('b')]!, rect: rect(inches(57), inches(20), inches(8), inches(10)) };
    expect(restingReadouts(room, 'door')?.right).toMatchObject({ distance: inches(5), mark: 'exact' });
  });
});
