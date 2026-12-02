import { inches, rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import {
  areaList,
  areaMovedTo,
  areaOfItem,
  areaResized,
  clearAreas,
  createArea,
  defaultAreaRect,
  itemsInArea,
  layoutAreas,
  MIN_AREA_SIDE,
  overlappingAreas,
  removeArea,
  renameArea,
  setAreaKind,
  setAreaLayout,
  uniqueAreaName,
  withArea,
} from './areas';
import { createEmptyDoc, createFrame } from './defaults';
import { sequentialIds } from './ids';
import { wallDocSchema } from './schema';
import { selectLayoutArea } from './selectors';
import { createSampleDoc } from './testing';
import type { AreaId, ItemId, WallDoc } from './types';

const r = (x: number, y: number, w: number, h: number) => rect(inches(x), inches(y), inches(w), inches(h));
const aid = (raw: string): AreaId => raw as AreaId;
const valid = (doc: WallDoc): boolean => wallDocSchema.safeParse(doc).success;

/** A 144" x 96" wall (layout area 3".."141" across, 3".."84" up) with frames, given by their rects. */
function wallWith(frames: Record<string, ReturnType<typeof r>> = {}): WallDoc {
  const doc = createEmptyDoc();
  for (const [id, area] of Object.entries(frames)) {
    const frame = createFrame(area, { id: id as ItemId });
    doc.items[frame.id] = frame;
    doc.itemOrder.push(frame.id);
  }
  return doc;
}

/** The doc with areas added in order, ids a1, a2, ... */
function withAreas(doc: WallDoc, ...specs: Array<['layout' | 'clear', ReturnType<typeof r>]>): WallDoc {
  const ids = sequentialIds('a');
  return specs.reduce((acc, [kind, area]) => withArea(acc, createArea(acc, kind, area, undefined, ids)), doc);
}

describe('defaultAreaRect', () => {
  it('is 48" x 36", centered across the wall on the centerline', () => {
    expect(defaultAreaRect(createEmptyDoc())).toEqual(r(48, 40, 48, 36));
  });

  it('is on the grid on a wall an odd number of sixteenths wide, or with a centerline off it', () => {
    const doc = createEmptyDoc({ width: sx(3841) });
    doc.constraints = { ...doc.constraints, centerlineHeight: sx(913) };
    const area = defaultAreaRect(doc);
    expect([area.x % 2, area.y % 2]).toEqual([0, 0]);
    expect(Math.abs(area.x + area.w / 2 - 3841 / 2)).toBeLessThanOrEqual(1);
  });

  it('is moved down to lie inside the layout area when the centerline is high', () => {
    const doc = createEmptyDoc();
    doc.constraints = { ...doc.constraints, centerlineHeight: inches(90) };
    const area = defaultAreaRect(doc);
    // The layout area's top is 93": the area's top edge sits on it.
    expect(area).toEqual(r(48, 57, 48, 36));
  });

  it('shrinks to a small wall', () => {
    const doc = createEmptyDoc({ width: inches(40), height: inches(40) });
    const layout = selectLayoutArea(doc);
    expect(defaultAreaRect(doc)).toEqual(r(3, 3, 34, 34));
    expect(layout).toEqual(r(3, 3, 34, 34));
  });

  it('falls back to the wall when the margins leave no layout area', () => {
    const doc = createEmptyDoc({ width: inches(5), height: inches(5) });
    expect(selectLayoutArea(doc)).toBeNull();
    expect(defaultAreaRect(doc)).toEqual(r(0, 0, 5, 5));
  });
});

describe('createArea and the lists', () => {
  it('names layout areas "Area 1", "Area 2" and keep-clear areas "Keep clear 1", each counting on its own', () => {
    const doc = withAreas(createEmptyDoc(), ['layout', r(10, 10, 20, 20)], ['clear', r(50, 10, 20, 20)], ['layout', r(80, 10, 20, 20)]);
    expect(areaList(doc).map((a) => a.name)).toEqual(['Area 1', 'Keep clear 1', 'Area 2']);
  });

  it('takes the first number nobody uses, so a removed name is reused', () => {
    let doc = withAreas(createEmptyDoc(), ['layout', r(10, 10, 20, 20)], ['layout', r(40, 10, 20, 20)]);
    doc = removeArea(doc, 'a1');
    expect(uniqueAreaName(doc, 'layout')).toBe('Area 1');
    expect(uniqueAreaName(doc, 'clear')).toBe('Keep clear 1');
  });

  it('uses the name given, trimmed, and falls back to the default for a blank one', () => {
    const doc = createEmptyDoc();
    expect(createArea(doc, 'layout', undefined, '  Between the doors ').name).toBe('Between the doors');
    expect(createArea(doc, 'layout', undefined, '   ').name).toBe('Area 1');
  });

  it('starts with no mode, seed 1 and no gap of its own, at the default rect', () => {
    const area = createArea(createEmptyDoc(), 'layout');
    expect(area).toMatchObject({ kind: 'layout', layoutMode: null, layoutSeed: 0, gap: null, rect: defaultAreaRect(createEmptyDoc()) });
  });

  it('puts a given rect on the 1/8" grid, at least 12" each way and on the wall', () => {
    const doc = createEmptyDoc();
    expect(createArea(doc, 'clear', rect(35, 51, 101, 99)).rect).toEqual(rect(36, 52, 192, 192));
    // Cut off at the corner it is 10" square, which is under the minimum: so 12", kept on the wall.
    expect(createArea(doc, 'clear', r(-10, -10, 20, 20)).rect).toEqual(r(0, 0, 12, 12));
  });

  it('lists in areaOrder, split by kind', () => {
    const doc = createSampleDoc();
    expect(areaList(doc).map((a) => a.id)).toEqual(['area1', 'area2']);
    expect(layoutAreas(doc).map((a) => a.id)).toEqual(['area1']);
    expect(clearAreas(doc).map((a) => a.id)).toEqual(['area2']);
    expect(areaList({ ...doc, areaOrder: [aid('area2'), aid('area1')] }).map((a) => a.id)).toEqual(['area2', 'area1']);
  });

  it('refuses to add an area whose id is taken', () => {
    const doc = createSampleDoc();
    const area = doc.areas[aid('area1')];
    if (area === undefined) throw new Error('sample doc changed');
    expect(withArea(doc, { ...area, name: 'Again' })).toBe(doc);
  });
});

describe('areaMovedTo', () => {
  const doc = withAreas(createEmptyDoc(), ['layout', r(20, 20, 40, 30)]);

  it('puts the corner at the point, on the 1/8" grid, and keeps the size', () => {
    const moved = areaMovedTo(doc, 'a1', { x: sx(inches(50) + 1), y: inches(10) });
    expect(moved.areas[aid('a1')]?.rect).toEqual(rect(inches(50) + 2, inches(10), inches(40), inches(30)));
    expect(valid(moved)).toBe(true);
  });

  it('keeps the area on the wall, at each edge', () => {
    expect(areaMovedTo(doc, 'a1', { x: inches(-30), y: inches(-5) }).areas[aid('a1')]?.rect).toEqual(r(0, 0, 40, 30));
    expect(areaMovedTo(doc, 'a1', { x: inches(500), y: inches(500) }).areas[aid('a1')]?.rect).toEqual(r(104, 66, 40, 30));
  });

  it('is the same doc when nothing changes, or the id is unknown', () => {
    expect(areaMovedTo(doc, 'a1', { x: inches(20), y: inches(20) })).toBe(doc);
    expect(areaMovedTo(doc, 'nope', { x: sx(0), y: sx(0) })).toBe(doc);
  });

  it('does not move the pieces inside', () => {
    const withFrame = withAreas(wallWith({ f: r(30, 30, 8, 10) }), ['layout', r(20, 20, 40, 30)]);
    const moved = areaMovedTo(withFrame, 'a1', { x: inches(80), y: inches(20) });
    expect(moved.items).toBe(withFrame.items);
  });
});

describe('areaResized', () => {
  const doc = withAreas(createEmptyDoc(), ['layout', r(20, 20, 40, 30)]);

  it('takes the new rect, on the grid', () => {
    expect(areaResized(doc, 'a1', rect(inches(10) + 1, inches(10), inches(60), inches(50) + 1)).areas[aid('a1')]?.rect).toEqual(
      rect(inches(10) + 2, inches(10), inches(60), inches(50) + 2),
    );
  });

  it('never goes below the minimum side, in either direction', () => {
    expect(MIN_AREA_SIDE).toBe(inches(12));
    expect(areaResized(doc, 'a1', r(20, 20, 3, 4)).areas[aid('a1')]?.rect).toEqual(r(20, 20, 12, 12));
    expect(areaResized(doc, 'a1', r(20, 20, 0, 0)).areas[aid('a1')]?.rect).toEqual(r(20, 20, 12, 12));
  });

  it('keeps the area on the wall: it is cut off at an edge, and the minimum is still honoured there', () => {
    expect(areaResized(doc, 'a1', r(-10, -10, 60, 60)).areas[aid('a1')]?.rect).toEqual(r(0, 0, 50, 50));
    expect(areaResized(doc, 'a1', r(100, 60, 200, 200)).areas[aid('a1')]?.rect).toEqual(r(100, 60, 44, 36));
    expect(areaResized(doc, 'a1', r(140, 90, 4, 3)).areas[aid('a1')]?.rect).toEqual(r(132, 84, 12, 12));
  });

  it('is the same doc when nothing changes', () => {
    expect(areaResized(doc, 'a1', r(20, 20, 40, 30))).toBe(doc);
    expect(areaResized(doc, 'nope', r(20, 20, 40, 30))).toBe(doc);
  });

  it('leaves a doc the schema accepts', () => {
    expect(valid(areaResized(doc, 'a1', r(-10, -10, 400, 400)))).toBe(true);
  });
});

describe('renaming, changing kind and layout, removing', () => {
  const doc = withAreas(createEmptyDoc(), ['layout', r(20, 20, 40, 30)], ['clear', r(80, 20, 20, 20)]);

  it('renames, trimmed; a blank or unchanged name changes nothing', () => {
    expect(renameArea(doc, 'a1', '  Over the sofa ').areas[aid('a1')]?.name).toBe('Over the sofa');
    expect(renameArea(doc, 'a1', '   ')).toBe(doc);
    expect(renameArea(doc, 'a1', 'Area 1')).toBe(doc);
    expect(renameArea(doc, 'nope', 'x')).toBe(doc);
  });

  it('turns an area into the other kind, keeping its layout settings', () => {
    const set = setAreaLayout(doc, 'a1', { mode: 'row', seed: 5, gap: inches(3) });
    const flipped = setAreaKind(set, 'a1', 'clear');
    expect(flipped.areas[aid('a1')]).toMatchObject({ kind: 'clear', layoutMode: 'row', layoutSeed: 5, gap: inches(3) });
    expect(setAreaKind(flipped, 'a1', 'layout').areas[aid('a1')]?.kind).toBe('layout');
    expect(setAreaKind(doc, 'a1', 'layout')).toBe(doc);
  });

  it('sets mode, seed and gap, leaves out what is not given, and nulls mean "the run’s"', () => {
    const set = setAreaLayout(doc, 'a1', { mode: 'salon', seed: 9 });
    expect(set.areas[aid('a1')]).toMatchObject({ layoutMode: 'salon', layoutSeed: 9, gap: null });
    expect(setAreaLayout(set, 'a1', { gap: inches(1) }).areas[aid('a1')]).toMatchObject({ layoutMode: 'salon', layoutSeed: 9, gap: inches(1) });
    expect(setAreaLayout(set, 'a1', { mode: null }).areas[aid('a1')]?.layoutMode).toBeNull();
    expect(setAreaLayout(set, 'a1', { mode: 'salon', seed: 9 })).toBe(set);
    expect(setAreaLayout(set, 'a1', {})).toBe(set);
  });

  it('removes the area from the record and the order, and its position reference', () => {
    const refs = { ...doc, positionRefs: { a1: { x: 'right' as const }, other: { y: 'center' as const } } };
    const gone = removeArea(refs, 'a1');
    expect(gone.areaOrder).toEqual(['a2']);
    expect(Object.keys(gone.areas)).toEqual(['a2']);
    expect(gone.positionRefs).toEqual({ other: { y: 'center' } });
    expect(valid(gone)).toBe(true);
    const last = removeArea({ ...doc, positionRefs: { a1: { x: 'right' as const } } }, 'a1');
    expect(last.positionRefs).toBeUndefined();
    expect(removeArea(doc, 'nope')).toBe(doc);
  });

  it('leaves the pieces alone', () => {
    const withFrame = withAreas(wallWith({ f: r(30, 30, 8, 10) }), ['layout', r(20, 20, 40, 30)]);
    expect(removeArea(withFrame, 'a1').items).toBe(withFrame.items);
  });
});

describe('which pieces an area holds', () => {
  it('goes by the center of the piece, not by overlap', () => {
    const doc = withAreas(wallWith({ inside: r(30, 30, 8, 10), straddling: r(56, 30, 10, 10), outside: r(100, 30, 8, 10) }), ['layout', r(20, 20, 40, 40)]);
    // `straddling` has its center at 61", just beyond the area's right edge at 60".
    expect(itemsInArea(doc, 'a1')).toEqual(['inside']);
    expect(areaOfItem(doc, 'inside')).toBe('a1');
    expect(areaOfItem(doc, 'straddling')).toBeNull();
    expect(areaOfItem(doc, 'outside')).toBeNull();
  });

  it('counts a center on the area’s edge as inside', () => {
    const doc = withAreas(wallWith({ edge: r(56, 30, 8, 10) }), ['layout', r(20, 20, 40, 40)]);
    expect(areaOfItem(doc, 'edge')).toBe('a1');
  });

  it('lists back to front, and gives nothing for a keep-clear area or an unknown id', () => {
    const doc = withAreas(wallWith({ back: r(30, 30, 8, 10), front: r(40, 30, 8, 10) }), ['layout', r(20, 20, 40, 40)], ['clear', r(20, 20, 40, 40)]);
    expect(itemsInArea(doc, 'a1')).toEqual(['back', 'front']);
    expect(itemsInArea(doc, 'a2')).toEqual([]);
    expect(itemsInArea(doc, 'nope')).toEqual([]);
    expect(areaOfItem(doc, 'nope')).toBeNull();
  });

  it('turning an area into a keep-clear area releases its pieces', () => {
    const doc = withAreas(wallWith({ f: r(30, 30, 8, 10) }), ['layout', r(20, 20, 40, 40)]);
    expect(areaOfItem(setAreaKind(doc, 'a1', 'clear'), 'f')).toBeNull();
  });

  it('gives a piece in two overlapping areas to the earlier one, and follows a change of order', () => {
    const doc = withAreas(wallWith({ f: r(46, 30, 8, 10) }), ['layout', r(20, 20, 40, 40)], ['layout', r(40, 20, 40, 40)]);
    expect(areaOfItem(doc, 'f')).toBe('a1');
    const swapped: WallDoc = { ...doc, areaOrder: [aid('a2'), aid('a1')] };
    expect(areaOfItem(swapped, 'f')).toBe('a2');
    expect(itemsInArea(swapped, 'a1')).toEqual([]);
    expect(itemsInArea(swapped, 'a2')).toEqual(['f']);
  });

  it('skips a keep-clear area that comes first', () => {
    const doc = withAreas(wallWith({ f: r(30, 30, 8, 10) }), ['clear', r(20, 20, 40, 40)], ['layout', r(20, 20, 40, 40)]);
    expect(areaOfItem(doc, 'f')).toBe('a2');
  });

  describe('with a group', () => {
    // The sample wall's outer group holds item1 (60,48 16x20) and, through the inner group, item2 and item3 (80,48 and 80,62, 12x12).
    // The outer group's box is 60".."92" x 48".."74": center (76", 61").
    const base = createSampleDoc();
    const holding = (area: ReturnType<typeof r>): WallDoc => withAreas({ ...base, areas: {}, areaOrder: [] }, ['layout', area]);

    it('goes with the outermost group’s box: a member whose own center is elsewhere comes along', () => {
      const doc = holding(r(72, 50, 28, 20));
      // item1's own center is (68", 58"), outside; the group's is inside.
      expect(areaOfItem(doc, 'item1')).toBe('a1');
      expect(itemsInArea(doc, 'a1')).toEqual(['item1', 'item2', 'item3']);
    });

    it('stays out when the group’s center is outside, even if a member’s center is inside', () => {
      const doc = holding(r(82, 50, 20, 20));
      // item3's own center is (86", 68"), inside; the group's (76", 61") is not.
      expect(areaOfItem(doc, 'item3')).toBeNull();
      expect(areaOfItem(doc, 'item2')).toBeNull();
    });
  });

  describe('with a shelf', () => {
    // The sample wall's shelf is 36".."60" x 30"; item6 sits on it at 42".., 31".."40", its center (44.5", 35.5").
    const base = { ...createSampleDoc(), areas: {}, areaOrder: [] } satisfies Partial<WallDoc>;

    it('goes with the shelf, whatever the piece’s own center is', () => {
      const doc = withAreas(base, ['layout', r(30, 28, 20, 5)]);
      expect(areaOfItem(doc, 'item5')).toBe('a1');
      expect(areaOfItem(doc, 'item6')).toBe('a1');
      expect(itemsInArea(doc, 'a1')).toEqual(['item5', 'item6']);
    });

    it('stays out of an area that holds only the piece’s center', () => {
      const doc = withAreas(base, ['layout', r(40, 33, 10, 10)]);
      expect(areaOfItem(doc, 'item6')).toBeNull();
      expect(areaOfItem(doc, 'item5')).toBeNull();
    });
  });
});

describe('overlappingAreas', () => {
  it('names the layout areas that overlap another, in order', () => {
    const doc = withAreas(createEmptyDoc(), ['layout', r(10, 10, 40, 40)], ['layout', r(40, 20, 40, 40)], ['layout', r(100, 10, 20, 20)]);
    expect(overlappingAreas(doc)).toEqual(['a1', 'a2']);
  });

  it('does not count edges that only touch', () => {
    const doc = withAreas(createEmptyDoc(), ['layout', r(10, 10, 40, 40)], ['layout', r(50, 10, 40, 40)], ['layout', r(10, 50, 40, 20)]);
    expect(overlappingAreas(doc)).toEqual([]);
  });

  it('ignores keep-clear areas, which may overlap anything', () => {
    const doc = withAreas(createEmptyDoc(), ['layout', r(10, 10, 40, 40)], ['clear', r(20, 20, 40, 40)], ['clear', r(30, 30, 40, 40)]);
    expect(overlappingAreas(doc)).toEqual([]);
  });

  it('is empty with no areas', () => {
    expect(overlappingAreas(createEmptyDoc())).toEqual([]);
  });
});
