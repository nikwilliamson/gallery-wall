import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createArea, withArea } from '../doc/areas';
import { collisionsWith, severityByItem } from '../doc/collisions';
import { createEmptyDoc, createFrame, createTv } from '../doc/defaults';
import { itemMovedBy } from '../doc/items';
import { newFixtureId, newItemId } from '../doc/ids';
import type { ItemId, WallDoc } from '../doc/types';
import { collisionPreviewer, previewCollisions, previewCopyId, previewPieces, resizeCollisionPreviewer } from './preview';

const id = (raw: string): ItemId => newItemId(() => raw);

/** Two 8 x 10 frames well apart, and a switch plate centred 72" along and 48" up. */
function wall(): WallDoc {
  const doc = createEmptyDoc();
  for (const [name, x] of [
    ['a', 20],
    ['b', 100],
  ] as const) {
    const frame = createFrame(rect(inches(x), inches(43), inches(8), inches(10)), { id: id(name), label: name });
    doc.items[frame.id] = frame;
    doc.itemOrder.push(frame.id);
  }
  const plate = newFixtureId(() => 'switch');
  doc.fixtures[plate] = { type: 'fixture', id: plate, label: 'Switch', preset: 'switch-single', shape: 'rect', rect: rect(inches(70.625), inches(45.75), 44, 72) };
  const door = newFixtureId(() => 'door');
  doc.fixtures[door] = { type: 'door', id: door, label: 'Door', x: inches(120), width: inches(20), height: inches(80), casingWidth: inches(2) };
  return doc;
}

describe('previewPieces', () => {
  it('moves the named items and fixtures and leaves the rest as they are', () => {
    const doc = wall();
    const { items, fixtures } = previewPieces(doc, { ids: ['a', 'switch', 'door'], copy: false }, { x: 32, y: 16 });
    expect(items.map((item) => [item.id, item.rect.x, item.rect.y])).toEqual([
      ['a', inches(22), inches(44)],
      ['b', inches(100), inches(43)],
    ]);
    expect(items[1]).toBe(doc.items[id('b')]);
    expect(fixtures.find((f) => f.id === 'switch')).toMatchObject({ rect: { x: inches(72.625), y: inches(46.75) } });
    // The door moves along the floor only.
    expect(fixtures.find((f) => f.id === 'door')).toMatchObject({ x: inches(122), height: inches(80) });
  });

  it('in a copy drag keeps the originals and adds an unlocked stand-in after each; fixtures stay', () => {
    const doc = wall();
    const original = doc.items[id('a')];
    if (original !== undefined) original.locked = true;
    const { items, fixtures } = previewPieces(doc, { ids: ['a', 'switch'], copy: true }, { x: 32, y: 0 });
    expect(items.map((item) => item.id)).toEqual(['a', previewCopyId('a'), 'b']);
    expect(items[0]).toBe(doc.items[id('a')]);
    expect(items[1]).toMatchObject({ locked: false, rect: { x: inches(22), y: inches(43) } });
    expect(fixtures).toEqual(Object.values(doc.fixtures));
    expect(previewCopyId('a')).toBe('copy:a');
  });
});

describe('previewCollisions', () => {
  it('is the doc as it stands when nothing is moving', () => {
    expect(previewCollisions(wall(), null, { x: 0, y: 0 })).toEqual(new Map());
    expect(previewCollisions(wall(), { ids: [], copy: false }, { x: 99, y: 0 })).toEqual(new Map());
  });

  it('turns a frame red over the switch and amber inside its clearance, before anything is committed', () => {
    const doc = wall();
    const before = structuredClone(doc);
    // `a` is at 20": 48" right puts it at 68"..76", over the plate.
    expect(previewCollisions(doc, { ids: ['a'], copy: false }, { x: inches(48), y: 0 })).toEqual(new Map([['a', 'red']]));
    // 54 3/4" right puts its left edge 1 1/2" past the plate's right edge (73 3/8"): inside the 3" clearance.
    expect(previewCollisions(doc, { ids: ['a'], copy: false }, { x: inches(54.875), y: 0 })).toEqual(new Map([['a', 'amber']]));
    expect(previewCollisions(doc, { ids: ['a'], copy: false }, { x: inches(4), y: 0 })).toEqual(new Map());
    expect(doc).toEqual(before);
  });

  it('marks both pieces when one of a moving pair lands on a piece that stays', () => {
    const doc = wall();
    // `a` and the switch move 78" right together: `a` ends up at 98", on top of `b` at 100".
    const marks = previewCollisions(doc, { ids: ['a'], copy: false }, { x: inches(78), y: 0 });
    expect(marks).toEqual(
      new Map([
        ['a', 'red'],
        ['b', 'red'],
      ]),
    );
  });

  it('follows a moving fixture: a switch dragged onto a frame turns the frame red', () => {
    const doc = wall();
    expect(previewCollisions(doc, { ids: ['switch'], copy: false }, { x: inches(32), y: 0 })).toEqual(new Map([['b', 'red']]));
  });

  it('in a copy drag, marks the copy against its own original', () => {
    const doc = wall();
    expect(previewCollisions(doc, { ids: ['a'], copy: true }, { x: inches(4), y: 0 })).toEqual(
      new Map([
        ['a', 'red'],
        [previewCopyId('a'), 'red'],
      ]),
    );
    expect(previewCollisions(doc, { ids: ['a'], copy: true }, { x: inches(12), y: 0 })).toEqual(new Map());
  });
});

describe('collisionPreviewer', () => {
  /** A 6 x 4 block of frames 2" apart, some overlapping the switch and the door, on the `wall()` above. */
  function crowded(): WallDoc {
    const doc = wall();
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 6; col++) {
        const frame = createFrame(rect(inches(30 + col * 10), inches(20 + row * 12), inches(8), inches(10)), { id: id(`g${row}${col}`) });
        doc.items[frame.id] = frame;
        doc.itemOrder.push(frame.id);
      }
    }
    return doc;
  }
  const sorted = (map: Map<string, unknown>) => [...map].sort(([a], [b]) => (a < b ? -1 : 1));

  it('agrees with previewCollisions on every frame of a drag, a copy drag and a fixture drag', () => {
    const doc = crowded();
    const sets = [
      { ids: ['a'], copy: false },
      { ids: ['a', 'g00', 'g23'], copy: false },
      { ids: ['a', 'g11'], copy: true },
      { ids: ['a', 'switch'], copy: false },
      { ids: ['a', 'switch'], copy: true },
      { ids: [], copy: false },
    ];
    for (const set of sets) {
      const preview = collisionPreviewer(doc, set);
      for (let step = 0; step < 60; step++) {
        const delta = { x: step * 34 - 300, y: ((step * 7) % 23) * 16 - 160 };
        expect(sorted(preview(delta))).toEqual(sorted(previewCollisions(doc, set, delta)));
      }
    }
  });

  it('marks both a moving piece and the piece it lands on', () => {
    const preview = collisionPreviewer(wall(), { ids: ['a'], copy: false });
    expect(preview({ x: 0, y: 0 }).size).toBe(0);
    // 80" right puts `a` on top of `b`; 71" right leaves them 1" apart.
    expect(sorted(preview({ x: inches(80), y: 0 }))).toEqual([['a', 'red'], ['b', 'red']]);
    expect(sorted(preview({ x: inches(71), y: 0 }))).toEqual([['a', 'amber'], ['b', 'amber']]);
  });
});

describe('resizeCollisionPreviewer', () => {
  it('follows the piece as it is resized, and matches the collisions of a doc with that rect', () => {
    const doc = wall();
    const at = resizeCollisionPreviewer(doc, 'a');
    const a = doc.items[id('a')];
    if (a === undefined) throw new Error('no a');
    expect(at(a.rect).size).toBe(0);
    // Stretched right until it is under the gap from `b` (100"), then onto it.
    const near = rect(inches(20), inches(43), inches(79), inches(10));
    expect(at(near)).toEqual(previewCollisions({ ...doc, items: { ...doc.items, [a.id]: { ...a, rect: near } } }, null, { x: 0, y: 0 }));
    expect(at(near).get('a')).toBe('red'); // across the switch
    const over = rect(inches(20), inches(43), inches(84), inches(10));
    expect(at(over).get('b')).toBe('red');
    // Back at its own size, nothing collides again.
    expect(at(a.rect).size).toBe(0);
  });

  it('gives the doc’s own collisions for an id it does not have', () => {
    const doc = wall();
    expect(resizeCollisionPreviewer(doc, 'ghost')(rect(0, 0, 16, 16))).toEqual(previewCollisions(doc, null, { x: 0, y: 0 }));
  });
});

describe('collision previews while an area is dragged or resized', () => {
  /** The wall above with a keep-clear area `kc` (40".."60" x 40".."60") and a layout area `la` round `a`; nothing in either yet. */
  function withAreas(): WallDoc {
    const base = wall();
    const clear = withArea(base, createArea(base, 'clear', rect(inches(40), inches(40), inches(20), inches(20)), 'KC', () => 'kc'));
    return withArea(clear, createArea(clear, 'layout', rect(inches(10), inches(30), inches(30), inches(40)), 'LA', () => 'la'));
  }

  it('a keep-clear area dragged over a piece marks it amber on that frame, before anything is committed', () => {
    const doc = withAreas();
    const at = collisionPreviewer(doc, { ids: ['kc'], copy: false });
    expect(at({ x: 0, y: 0 }).get('a')).toBeUndefined();
    // 25" left: the area (15".."35") now covers `a` (20".."28").
    expect(at({ x: -inches(25), y: 0 }).get('a')).toBe('amber');
  });

  it('a layout area changes no warning when dragged or resized', () => {
    const doc = withAreas();
    expect(collisionPreviewer(doc, { ids: ['la'], copy: false })({ x: inches(60), y: 0 })).toEqual(previewCollisions(doc, null, { x: 0, y: 0 }));
    expect(resizeCollisionPreviewer(doc, 'la')(rect(0, 0, inches(140), inches(90)))).toEqual(previewCollisions(doc, null, { x: 0, y: 0 }));
  });

  it('a keep-clear area resized over a piece marks it', () => {
    const doc = withAreas();
    const at = resizeCollisionPreviewer(doc, 'kc');
    expect(at(rect(inches(40), inches(40), inches(20), inches(20))).get('a')).toBeUndefined();
    expect(at(rect(inches(25), inches(40), inches(35), inches(20))).get('a')).toBe('amber');
  });
});

describe('collision previews agree with the rules at rest: the TV clearance and keep-clear areas', () => {
  /** An empty wall with a TV (60".."100" x 40".."60"), a keep-clear area (120".."140" x 40".."60") and frame `f` (20".."28" x 43".."53"). */
  function withTvAndClear(): WallDoc {
    const base = createEmptyDoc();
    const tv = createTv(rect(inches(60), inches(40), inches(40), inches(20)), { id: id('tv') });
    const frame = createFrame(rect(inches(20), inches(43), inches(8), inches(10)), { id: id('f') });
    const withItems: WallDoc = { ...base, items: { [tv.id]: tv, [frame.id]: frame }, itemOrder: [tv.id, frame.id] };
    return withArea(withItems, createArea(withItems, 'clear', rect(inches(120), inches(40), inches(20), inches(20)), 'KC', () => 'kc'));
  }
  const atRest = (doc: WallDoc) => severityByItem(collisionsWith(doc, {}));
  const sorted = (map: Map<string, unknown>) => [...map].sort(([a], [b]) => (a < b ? -1 : 1));

  it('a frame moved to 4" from the TV is amber on that frame, and a frame moved into the keep-clear area too', () => {
    const doc = withTvAndClear();
    const preview = collisionPreviewer(doc, { ids: ['f'], copy: false });
    // The frame's right edge 28" -> 56": 4" from the TV, under its 6" and over the wall's 2".
    const nearTv = { x: inches(28), y: 0 };
    expect(preview(nearTv).get('f')).toBe('amber');
    expect(preview(nearTv).get('tv')).toBe('amber');
    // Into the keep-clear area.
    const inClear = { x: inches(105), y: 0 };
    expect(preview(inClear).get('f')).toBe('amber');
    expect(preview({ x: 0, y: 0 }).size).toBe(0);
  });

  it('a move, a copy move and a resize give what the doc has at rest once it is released', () => {
    const doc = withTvAndClear();
    const frame = doc.items[id('f')];
    if (frame === undefined) throw new Error('no f');
    const deltas = [{ x: 0, y: 0 }, { x: inches(28), y: 0 }, { x: inches(31), y: 0 }, { x: inches(105), y: 0 }, { x: inches(95), y: 0 }, { x: inches(60), y: inches(30) }];
    for (const delta of deltas) {
      const released: WallDoc = { ...doc, items: { ...doc.items, [frame.id]: itemMovedBy(frame, delta) } };
      expect(sorted(collisionPreviewer(doc, { ids: ['f'], copy: false })(delta))).toEqual(sorted(atRest(released)));
      // A copy dropped there: the doc then has the frame and its copy.
      const copy = { ...itemMovedBy(frame, delta), id: id(previewCopyId('f')) };
      const copied: WallDoc = { ...doc, items: { ...doc.items, [copy.id]: copy }, itemOrder: [...doc.itemOrder, copy.id] };
      expect(sorted(collisionPreviewer(doc, { ids: ['f'], copy: true })(delta))).toEqual(sorted(atRest(copied)));
    }
    const resizes = [rect(inches(20), inches(43), inches(34), inches(10)), rect(inches(20), inches(43), inches(38), inches(10)), rect(inches(20), inches(43), inches(8), inches(10)), rect(inches(110), inches(43), inches(15), inches(10))];
    for (const to of resizes) {
      const released: WallDoc = { ...doc, items: { ...doc.items, [frame.id]: { ...frame, rect: to } } };
      expect(sorted(resizeCollisionPreviewer(doc, 'f')(to))).toEqual(sorted(atRest(released)));
    }
  });

  it('a TV dragged beside a frame is judged by the TV clearance too', () => {
    const doc = withTvAndClear();
    const tv = doc.items[id('tv')];
    if (tv === undefined) throw new Error('no tv');
    // The TV's left edge 60" -> 32": 4" from the frame's right edge (28").
    const delta = { x: -inches(28), y: 0 };
    const released: WallDoc = { ...doc, items: { ...doc.items, [tv.id]: itemMovedBy(tv, delta) } };
    const preview = collisionPreviewer(doc, { ids: ['tv'], copy: false })(delta);
    expect(sorted(preview)).toEqual(sorted(atRest(released)));
    expect(preview.get('f')).toBe('amber');
  });
});
