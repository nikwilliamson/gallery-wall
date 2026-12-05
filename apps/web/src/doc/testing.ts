/** Test support: a deterministic doc that exercises every part of the model. Not used by the app. */
import { inches, rect } from '@salon/geometry';
import {
  createCanvas,
  createEmptyDoc,
  createFrame,
  createMirror,
  createObject,
  createShelf,
  createTv,
} from './defaults';
import { newAreaId, newDocId, newFixtureId, newGroupId, newItemId, sequentialIds } from './ids';
import type { GalleryItem, WallDoc } from './types';

export const SAMPLE_TIME = '2026-12-01T09:00:00.000Z';

/**
 * A wall with a door, a window and a switch; one item of every type; a shelf with a child;
 * and a group ("outer") that contains a frame and a nested group ("inner").
 *
 * Ids are `item1`…, `group1`…, `fixture1`…, so tests can refer to them by name:
 * item1 frame, item2 canvas, item3 mirror, item4 tv, item5 shelf, item6 object (on the shelf),
 * item7 frame; group1 outer = [item1, group2], group2 inner = [item2, item3];
 * area1 a layout area ("Area 1") and area2 a keep-clear area ("Keep clear 1").
 */
export function createSampleDoc(): WallDoc {
  const itemIds = sequentialIds('item');
  const groupIds = sequentialIds('group');
  const fixtureIds = sequentialIds('fixture');
  const areaIds = sequentialIds('area');

  const doc = createEmptyDoc({
    id: newDocId(() => 'doc1'),
    name: 'Sample wall',
    now: SAMPLE_TIME,
    width: inches(180),
  });
  doc.wall = {
    ...doc.wall,
    trim: { baseboard: { height: inches(4), keepOut: true }, crown: null, chairRail: null },
  };

  const outer = newGroupId(groupIds);
  const inner = newGroupId(groupIds);

  const frame = createFrame(rect(inches(60), inches(48), inches(16), inches(20)), {
    id: newItemId(itemIds),
    label: 'Print',
    groupId: outer,
    mat: { color: 'bright-white', top: inches(2), side: inches(2), bottom: inches(3) },
    sizePreset: '16x20',
  });
  const canvas = createCanvas(rect(inches(80), inches(48), inches(12), inches(12)), {
    id: newItemId(itemIds),
    groupId: inner,
    floater: { width: inches(0.25), color: 'black' },
  });
  const mirror = createMirror(rect(inches(80), inches(62), inches(12), inches(12)), {
    id: newItemId(itemIds),
    groupId: inner,
    shape: 'round',
  });
  const tv = createTv(rect(inches(96), inches(40), inches(49), inches(28)), {
    id: newItemId(itemIds),
    locked: true,
    mountFixed: true,
    utility: { kind: 'outlet', offset: rect(inches(20), inches(10), inches(3), inches(5)) },
  });
  const shelfId = newItemId(itemIds);
  const vase = createObject(rect(inches(42), inches(31), inches(5), inches(9)), {
    id: newItemId(itemIds),
    parentId: shelfId,
    shape: 'polygon',
    points: [
      [0.5, 0],
      [1, 1],
      [0, 1],
    ],
    depth: inches(5),
  });
  const shelf = createShelf(rect(inches(36), inches(30), inches(24), inches(1)), {
    id: shelfId,
    childIds: [vase.id],
  });
  const loose = createFrame(rect(inches(40), inches(60), inches(8), inches(10)), {
    id: newItemId(itemIds),
    rotation: 90,
  });

  const items: GalleryItem[] = [frame, canvas, mirror, tv, shelf, vase, loose];
  for (const item of items) {
    doc.items[item.id] = item;
    doc.itemOrder.push(item.id);
  }

  doc.groups[outer] = {
    id: outer,
    name: 'Outer',
    memberIds: [frame.id, inner],
    parentGroupId: null,
    locked: false,
    layoutMode: 'organic',
    layoutSeed: 7,
  };
  doc.groups[inner] = {
    id: inner,
    name: 'Inner',
    memberIds: [canvas.id, mirror.id],
    parentGroupId: outer,
    locked: false,
    layoutMode: null,
    layoutSeed: 1,
  };

  const door = newFixtureId(fixtureIds);
  const window = newFixtureId(fixtureIds);
  const light = newFixtureId(fixtureIds);
  doc.fixtures[door] = {
    type: 'door',
    id: door,
    label: 'Door',
    x: inches(4),
    width: inches(30),
    height: inches(80),
    casingWidth: inches(3),
  };
  doc.fixtures[window] = {
    type: 'window',
    id: window,
    label: 'Window',
    x: inches(150),
    sillHeight: inches(36),
    width: inches(24),
    height: inches(36),
    casingWidth: inches(3),
  };
  doc.fixtures[light] = {
    type: 'fixture',
    id: light,
    label: 'Switch',
    preset: 'switch-single',
    shape: 'rect',
    rect: rect(inches(40), inches(46), 44, 72),
  };

  const layoutArea = newAreaId(areaIds);
  const clearArea = newAreaId(areaIds);
  doc.areas[layoutArea] = {
    id: layoutArea,
    name: 'Area 1',
    rect: rect(inches(30), inches(24), inches(80), inches(60)),
    kind: 'layout',
    layoutMode: 'grid',
    layoutSeed: 4,
    gap: inches(2),
  };
  doc.areas[clearArea] = {
    id: clearArea,
    name: 'Keep clear 1',
    rect: rect(inches(120), inches(20), inches(24), inches(30)),
    kind: 'clear',
    layoutMode: null,
    layoutSeed: 1,
    gap: null,
  };
  doc.areaOrder = [layoutArea, clearArea];

  doc.zone = {
    source: 'manual',
    rect: rect(inches(40), inches(24), inches(100), inches(60)),
    lastMode: 'grid',
    seed: 3,
    gridGap: { x: inches(2), y: inches(3) },
  };
  // What the 7 → 8 migration makes of this wall: its last mode (grid) and its minimum gap (2").
  doc.look = { styleId: null, layout: 'grid', size: 'larger', density: 'packed', gap: inches(2) };
  doc.hangGuide = { reference: `${door}:casing-right`, overrides: { [frame.id]: 'wall:left' }, precision: 16 };

  return doc;
}
