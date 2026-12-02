import { inches, rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createArea, withArea } from './areas';
import { createDefaultWall } from './defaultRoom';
import { createEmptyDoc, createTv } from './defaults';
import { selectArrangeArea, selectLayoutArea } from './selectors';
import { MAX_SUGGESTED, MIN_SUGGESTED_SIDE, suggestAreas } from './suggestAreas';
import type { DoorFixture, Fixture, FixtureId, WallDoc, WindowFixture } from './types';

const r = (x: number, y: number, w: number, h: number) => rect(inches(x), inches(y), inches(w), inches(h));
const door = (id: string, x: number, width = 32, casing = 2): DoorFixture => ({ type: 'door', id, label: id, x: inches(x), width: inches(width), height: inches(80), casingWidth: inches(casing) });
const window_ = (id: string, x: number, width = 24, casing = 3): WindowFixture => ({
  type: 'window',
  id,
  label: id,
  x: inches(x),
  sillHeight: inches(36),
  width: inches(width),
  height: inches(36),
  casingWidth: inches(casing),
});

/** The blank 12' x 8' wall (layout area 3".."141" across, 3".."84" up) with these fixtures. */
function wallWith(...fixtures: Fixture[]): WallDoc {
  const doc = createEmptyDoc();
  for (const f of fixtures) doc.fixtures[f.id as FixtureId] = f;
  return doc;
}

describe('suggestAreas: the default room', () => {
  it('suggests the stretch between the doors and the one right of the door', () => {
    const doc = createDefaultWall();
    // The areas it ships with are the suggestions on the room without them.
    const bare: WallDoc = { ...doc, areas: {}, areaOrder: [] };
    expect(suggestAreas(bare)).toEqual([
      // 73 3/4" to 140 1/2" across: from the folding doors' casing and clearance to the door's. 9" to 87" up: the layout area.
      { name: 'Between the doors', rect: { x: 1180, y: 144, w: 1068, h: 1248 } },
      // 182 1/2" to 277": from the door's clearance to the edge margin.
      { name: 'Right of the door', rect: { x: 2920, y: 144, w: 1512, h: 1248 } },
    ]);
    expect(suggestAreas(bare)[0]?.rect).toEqual(r(73.75, 9, 66.75, 78));
    expect(suggestAreas(bare)[1]?.rect).toEqual(r(182.5, 9, 94.5, 78));
  });

  it('suggests nothing more once those are in the doc', () => {
    expect(suggestAreas(createDefaultWall())).toEqual([]);
  });

  it('does not cut at the TV, the switch, the thermostat, the vent or the baseboard: they stay inside the area', () => {
    const doc: WallDoc = { ...createDefaultWall(), areas: {}, areaOrder: [] };
    const tv = Object.values(doc.items)[0];
    expect(tv?.type).toBe('tv');
    expect(tv?.locked).toBe(true);
    const second = suggestAreas(doc)[1];
    // The TV (183 1/2" to 247 1/2" along) is in the middle of the second area.
    expect(second?.rect.x).toBeLessThan(tv?.rect.x ?? 0);
    expect((second?.rect.x ?? 0) + (second?.rect.w ?? 0)).toBeGreaterThan((tv?.rect.x ?? 0) + (tv?.rect.w ?? 0));
  });
});

describe('suggestAreas: other walls', () => {
  it('suggests the whole layout area on a blank wall, named Wall', () => {
    const doc = createEmptyDoc();
    // The arrange area: the layout area (3" to 93") held 12" below the ceiling.
    const area = selectArrangeArea(doc);
    expect(area).toEqual(r(3, 3, 138, 81));
    expect(suggestAreas(doc)).toEqual([{ name: 'Wall', rect: area }]);
  });

  it('splits a wall with one centered door into two', () => {
    // The opening is 56" to 88", its casing 54" to 90", its clearance 51" to 93".
    expect(suggestAreas(wallWith(door('d', 56)))).toEqual([
      { name: 'Left of the door', rect: r(3, 3, 48, 81) },
      { name: 'Right of the door', rect: r(93, 3, 48, 81) },
    ]);
  });

  it('names a stretch between two windows, and between a door and a window', () => {
    // 12" windows at 39" and 93": their clearance runs 33" to 57" and 87" to 111", so 57" to 87" lies between.
    const windows = suggestAreas(wallWith(window_('a', 39, 12), window_('b', 93, 12)));
    expect(windows.map((a) => a.name)).toEqual(['Left of the window', 'Between the windows', 'Right of the window']);
    expect(windows[1]?.rect).toEqual(r(57, 3, 30, 81));
    const mixed = suggestAreas(wallWith(door('d', 10, 30, 3), window_('w', 100)));
    expect(mixed.map((a) => a.name)).toEqual(['Between the door and the window']);
  });

  it('does not suggest a stretch narrower than 24"', () => {
    expect(MIN_SUGGESTED_SIDE).toBe(inches(24));
    // The door's clearance runs 19" to 61": 16" is left of it, 80" right of it.
    expect(suggestAreas(wallWith(door('d', 24)))).toEqual([{ name: 'Right of the door', rect: r(61, 3, 80, 81) }]);
    // Exactly 24" is enough: clearance 27" to 69" leaves 24" on the left.
    const exact = suggestAreas(wallWith(door('d', 32)));
    expect(exact.map((a) => a.rect.w)).toEqual([inches(24), inches(72)]);
    // Nor is a stretch under 24" tall: this wall's layout area is 15" high.
    const short = createEmptyDoc({ height: inches(30) });
    expect(suggestAreas(short)).toEqual([]);
  });

  it('does not suggest a stretch that misses the centerline', () => {
    // A tall window: its clearance cuts the wall from 30" to 78" and nothing above or below spans the 58" centerline.
    const doc = wallWith({ ...window_('w', 40, 60), sillHeight: inches(36), height: inches(36) });
    const names = suggestAreas(doc).map((a) => a.name);
    expect(names).toEqual(['Left of the window', 'Right of the window']);
  });

  it('suppresses a suggestion that overlaps a layout area the wall has, but not one that only touches', () => {
    const doc = createDefaultWall();
    const bare: WallDoc = { ...doc, areas: {}, areaOrder: [] };
    const over = withArea(bare, createArea(bare, 'layout', r(100, 20, 20, 20), 'Mine'));
    expect(suggestAreas(over).map((a) => a.name)).toEqual(['Right of the door']);
    const touching = withArea(bare, createArea(bare, 'layout', r(3, 9, 70.75, 78), 'Left'));
    expect(suggestAreas(touching).map((a) => a.name)).toEqual(['Between the doors', 'Right of the door']);
  });

  it('is not held back by a keep-clear area', () => {
    const doc = wallWith();
    const clear = withArea(doc, createArea(doc, 'clear', r(40, 20, 30, 30)));
    expect(suggestAreas(clear).map((a) => a.name)).toEqual(['Wall']);
  });

  it('keeps names unique among the wall’s areas and its own suggestions', () => {
    const doc = wallWith(door('d', 56));
    const named = withArea(doc, createArea(doc, 'clear', r(60, 20, 10, 10), 'Left of the door'));
    expect(suggestAreas(named).map((a) => a.name)).toEqual(['Left of the door 2', 'Right of the door']);
    // Two stretches between windows: the second has the first one's name, so it is numbered.
    const same = wallWith(window_('a', 9, 6), window_('b', 51, 6), window_('c', 93, 6));
    expect(suggestAreas(same).map((a) => a.name)).toEqual(['Between the windows', 'Between the windows 2', 'Right of the window']);
  });

  it('gives at most four, the largest first, ordered left to right', () => {
    // Five 6" windows split a 420" layout area into six stretches, 30" to 80" wide: the four widest are kept.
    const doc = createEmptyDoc({ width: inches(426) });
    for (const f of [window_('a', 39, 6), window_('b', 97, 6), window_('c', 165, 6), window_('d', 243, 6), window_('e', 331, 6)]) doc.fixtures[f.id as FixtureId] = f;
    const found = suggestAreas(doc);
    expect(MAX_SUGGESTED).toBe(4);
    expect(found.map((a) => a.rect.w)).toEqual([inches(50), inches(60), inches(70), inches(80)]);
    expect(found.map((a) => a.rect.x)).toEqual([inches(109), inches(177), inches(255), inches(343)]);
  });

  it('is empty when the margins leave no layout area', () => {
    const doc = createEmptyDoc();
    expect(suggestAreas({ ...doc, constraints: { ...doc.constraints, edgeMargin: inches(80) } })).toEqual([]);
  });

  it('keeps every rect on the 1/8" grid and inside the layout area, even where an edge falls between', () => {
    // A door at 56 1/16" has a clearance edge off the 1/8" grid.
    const doc = wallWith({ ...door('d', 56), x: sx(inches(56) + 1) });
    const area = selectLayoutArea(doc);
    for (const a of suggestAreas(doc)) {
      for (const n of [a.rect.x, a.rect.y, a.rect.w, a.rect.h]) expect(n % 2).toBe(0);
      expect(a.rect.x).toBeGreaterThanOrEqual(area?.x ?? 0);
      expect(a.rect.x + a.rect.w).toBeLessThanOrEqual((area?.x ?? 0) + (area?.w ?? 0));
    }
    const [left, right] = suggestAreas(doc);
    // The left stretch ends at or before the clearance (51" + 1/16"), the right begins at or after it.
    expect((left?.rect.x ?? 0) + (left?.rect.w ?? 0)).toBeLessThanOrEqual(inches(51) + 1);
    expect(right?.rect.x).toBeGreaterThanOrEqual(inches(93) + 1);
  });

  it('does not let a locked TV split an area', () => {
    const doc = createEmptyDoc();
    const tv = createTv(r(50, 30, 48, 28), { locked: true });
    doc.items[tv.id] = tv;
    doc.itemOrder.push(tv.id);
    expect(suggestAreas(doc)).toEqual([{ name: 'Wall', rect: r(3, 3, 138, 81) }]);
  });
});
