import { DEFAULT_CONSTRAINTS, fixtureRect, inches, rect, wallBounds } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { areaList, areaOfItem, layoutAreas } from './areas';
import { selectCollisions } from './collisions';
import { createDefaultWall } from './defaultRoom';
import { createEmptyDoc, DEFAULT_DOC_NAME, DEFAULT_WALL_COLOR } from './defaults';
import { fixtureBody } from './fixtures';
import { newDocId } from './ids';
import { parseDoc } from './schema';
import { exportDoc, importDoc } from './serialize';
import { selectArrangeArea, selectLayoutArea } from './selectors';
import type { Fixture, WallDoc } from './types';

const byLabel = (doc: WallDoc, label: string): Fixture => {
  const found = Object.values(doc.fixtures).find((f) => f.label === label);
  if (found === undefined) throw new Error(`no fixture called ${label}`);
  return found;
};

describe('createDefaultWall', () => {
  it('is a valid document: the wall, its baseboard, the default spacing and a 58" centerline', () => {
    const doc = createDefaultWall();
    expect(parseDoc(doc)).toEqual({ ok: true, doc });
    expect(doc.name).toBe(DEFAULT_DOC_NAME);
    expect(doc.createdAt).toBe(doc.updatedAt);
    expect(wallBounds(doc.wall)).toEqual(rect(0, 0, inches(280), inches(99)));
    expect(doc.wall.color).toBe(DEFAULT_WALL_COLOR);
    expect(doc.wall.trim).toEqual({ baseboard: { height: inches(6), keepOut: true }, crown: null, chairRail: null });
    expect(doc.constraints).toEqual({ minGap: inches(2), edgeMargin: inches(3), ceilingMargin: inches(12), fixtureClearance: inches(3), centerlineHeight: inches(58) });
    expect(doc.constraints).toEqual(DEFAULT_CONSTRAINTS);
    expect(doc.displayUnit).toBe('imperial');
  });

  it('has the room’s five wall features, each where it is in the room', () => {
    const doc = createDefaultWall();
    expect(Object.values(doc.fixtures).map((f) => f.label)).toEqual(['Door', 'Single switch', 'Thermostat', 'Folding doors', 'Return vent']);
    // A 32" × 80" door with 2" casing, its opening 145 1/2" along.
    expect(byLabel(doc, 'Door')).toMatchObject({ type: 'door', x: inches(145.5), width: inches(32), height: inches(80), casingWidth: inches(2) });
    expect(byLabel(doc, 'Door')).not.toHaveProperty('style');
    // Double folding doors, 48" × 80" with 2" casing, the opening 20 3/4" along.
    expect(byLabel(doc, 'Folding doors')).toMatchObject({ type: 'door', style: 'double-folding', x: inches(20.75), width: inches(48), height: inches(80), casingWidth: inches(2) });
    expect(fixtureRect(byLabel(doc, 'Folding doors'))).toEqual(rect(inches(18.75), 0, inches(52), inches(82)));
    expect(byLabel(doc, 'Single switch')).toMatchObject({ type: 'fixture', preset: 'switch-single', shape: 'rect', rect: rect(1848, 770, 44, 72) });
    // 3 3/8" square.
    expect(byLabel(doc, 'Thermostat')).toMatchObject({ type: 'fixture', preset: 'thermostat', shape: 'rect', rect: rect(2162, 896, 54, 54) });
    expect(fixtureBody(byLabel(doc, 'Return vent'))).toEqual(rect(inches(98), 100, inches(20), inches(20)));
    expect(byLabel(doc, 'Return vent')).toMatchObject({ preset: 'vent-return' });
    // Each is filed under its own id.
    for (const [id, fixture] of Object.entries(doc.fixtures)) expect(fixture.id).toBe(id);
  });

  it('has the TV as its only gallery piece, locked where it hangs, and no frames', () => {
    const doc = createDefaultWall();
    const items = Object.values(doc.items);
    expect(items).toHaveLength(1);
    expect(doc.itemOrder).toEqual([items[0]?.id]);
    expect(items[0]).toMatchObject({
      type: 'tv',
      label: 'TV 1',
      rect: rect(2936, 462, 778, 446),
      diagonalInches: 54.7,
      bezel: 8,
      mount: 'flat',
      utility: null,
      locked: true,
      mountFixed: false,
      depth: 32,
      rotation: 0,
      groupId: null,
      parentId: null,
      hangPoints: [],
    });
    expect(doc.groups).toEqual({});
  });

  it('ships with its two suggested layout areas: between the doors, and right of the door', () => {
    const doc = createDefaultWall();
    expect(areaList(doc).map((a) => ({ name: a.name, kind: a.kind, rect: a.rect, layoutMode: a.layoutMode, gap: a.gap }))).toEqual([
      // 73 3/4" to 140 1/2" across, from the layout area's bottom (9") to its top (87").
      { name: 'Between the doors', kind: 'layout', rect: { x: 1180, y: 144, w: 1068, h: 1248 }, layoutMode: null, gap: null },
      // 182 1/2" to 277".
      { name: 'Right of the door', kind: 'layout', rect: { x: 2920, y: 144, w: 1512, h: 1248 }, layoutMode: null, gap: null },
    ]);
    const [between, right] = areaList(doc);
    expect(between?.rect).toEqual(rect(inches(73.75), inches(9), inches(66.75), inches(78)));
    expect(right?.rect).toEqual(rect(inches(182.5), inches(9), inches(94.5), inches(78)));
    // Both run the arrange area's height, which is 9" to 87" (12" below the ceiling; the layout area itself runs to 96").
    const area = selectArrangeArea(doc);
    for (const a of [between, right]) expect([a?.rect.y, (a?.rect.y ?? 0) + (a?.rect.h ?? 0)]).toEqual([area?.y, (area?.y ?? 0) + (area?.h ?? 0)]);
    expect(doc.areaOrder).toEqual([between?.id, right?.id]);
    for (const [id, a] of Object.entries(doc.areas)) expect(a.id).toBe(id);
    // The TV is inside the second one, not a cut in it.
    expect(layoutAreas(doc)).toHaveLength(2);
    expect(areaOfItem(doc, doc.itemOrder[0] ?? '')).toBe(right?.id);
  });

  it('starts with nothing in collision, and room to hang in', () => {
    const doc = createDefaultWall();
    expect(selectCollisions(doc)).toEqual([]);
    // 3" in from each side and the ceiling, and 3" above the 6" baseboard; auto-arrange stops 12" below the ceiling.
    expect(selectLayoutArea(doc)).toEqual(rect(inches(3), inches(9), inches(274), inches(87)));
    expect(selectArrangeArea(doc)).toEqual(rect(inches(3), inches(9), inches(274), inches(78)));
  });

  it('carries nothing over from the wall it was drawn from: no position references, no layout history', () => {
    const doc = createDefaultWall();
    expect(doc.positionRefs).toBeUndefined();
    expect(doc.zone).toEqual(createEmptyDoc().zone);
    expect(doc.zone.lastMode).toBeNull();
    expect(doc.hangGuide).toEqual(createEmptyDoc().hangGuide);
  });

  it('makes a new document each time: its own ids and its own objects', () => {
    const a = createDefaultWall();
    const b = createDefaultWall();
    expect(a.id).not.toBe(b.id);
    expect(Object.keys(a.fixtures)).toHaveLength(5);
    for (const id of [...Object.keys(a.fixtures), ...Object.keys(a.items)]) {
      expect(Object.keys(b.fixtures)).not.toContain(id);
      expect(Object.keys(b.items)).not.toContain(id);
    }
    expect(a.wall).not.toBe(b.wall);
    expect(a.constraints).not.toBe(b.constraints);
    // The shared default is not handed out.
    expect(a.constraints).not.toBe(DEFAULT_CONSTRAINTS);
    expect(Object.keys(a.areas)).toHaveLength(2);
    for (const id of Object.keys(a.areas)) expect(Object.keys(b.areas)).not.toContain(id);
    // The same room otherwise.
    const noId = <T extends { id: string }>(thing: T): Omit<T, 'id'> & { id: null } => ({ ...thing, id: null });
    const shape = (doc: WallDoc) => ({ wall: doc.wall, constraints: doc.constraints, fixtures: Object.values(doc.fixtures).map(noId), items: Object.values(doc.items).map(noId), areas: Object.values(doc.areas).map(noId) });
    expect(shape(a)).toEqual(shape(b));
  });

  it('takes the id, name, time and unit it is given', () => {
    const doc = createDefaultWall({ id: newDocId(() => 'room'), name: 'Hall', now: '2026-12-02T10:00:00.000Z', displayUnit: 'metric' });
    expect(doc).toMatchObject({ id: 'room', name: 'Hall', createdAt: '2026-12-02T10:00:00.000Z', updatedAt: '2026-12-02T10:00:00.000Z', displayUnit: 'metric' });
    expect(wallBounds(doc.wall).w).toBe(inches(280));
  });

  it('survives an export and import unchanged', () => {
    const doc = createDefaultWall();
    expect(importDoc(exportDoc(doc))).toEqual({ ok: true, doc });
  });
});

describe('createEmptyDoc', () => {
  it('is still the blank 12′ × 8′ wall, now with the 58" centerline', () => {
    const doc = createEmptyDoc();
    expect(wallBounds(doc.wall)).toEqual(rect(0, 0, inches(144), inches(96)));
    expect(doc.fixtures).toEqual({});
    expect(doc.items).toEqual({});
    expect(doc.areas).toEqual({});
    expect(doc.areaOrder).toEqual([]);
    expect(doc.constraints.centerlineHeight).toBe(inches(58));
  });
});
