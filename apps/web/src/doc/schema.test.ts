import { describe, expect, it } from 'vitest';
import { inches, rect } from '@salon/geometry';
import { createEmptyDoc, createFrame } from './defaults';
import { newItemId } from './ids';
import { createStairs } from './presets';
import { MAX_AREAS, MAX_BAND, MAX_CONSTRAINT, MAX_DIAGONAL_INCHES, MAX_FIXTURES, MAX_GROUPS, MAX_ITEMS, MAX_LABEL_LENGTH, MAX_LENGTH, MAX_POSITION } from './limits';
import { parseDoc } from './schema';
import { createSampleDoc } from './testing';

type Json = Record<string, unknown>;

function jsonOf(doc: unknown): Json {
  const copy: unknown = JSON.parse(JSON.stringify(doc));
  if (typeof copy !== 'object' || copy === null) throw new Error('not an object');
  return { ...copy };
}

/** A plain-JSON copy of the sample doc that tests can damage freely. */
const raw = (): Json => jsonOf(createSampleDoc());

/** The object holding the last key of a dotted path, plus that key. */
function locate(root: Json, path: string): [Json, string] {
  const keys = path.split('.');
  const last = keys.pop();
  if (last === undefined) throw new Error('empty path');
  let node: unknown = root;
  for (const key of keys) {
    if (typeof node !== 'object' || node === null) throw new Error(`nothing at ${key} in ${path}`);
    node = Reflect.get(node, key);
  }
  if (typeof node !== 'object' || node === null) throw new Error(`nothing at ${path}`);
  return [node as Json, last];
}

function put(root: Json, path: string, value: unknown): void {
  const [parent, key] = locate(root, path);
  parent[key] = value;
}

function drop(root: Json, path: string): void {
  const [parent, key] = locate(root, path);
  delete parent[key];
}

function listAt(root: Json, path: string): unknown[] {
  const [parent, key] = locate(root, path);
  const value = parent[key];
  if (!Array.isArray(value)) throw new Error(`${path} is not an array`);
  return value;
}

function errorsOf(input: unknown): string[] {
  const result = parseDoc(input);
  if (result.ok) throw new Error('expected the doc to be rejected');
  return result.errors;
}

describe('the wall look', () => {
  it('is accepted on a v8 doc', () => {
    expect(parseDoc(raw()).ok).toBe(true);
  });

  it('is required', () => {
    const doc = raw();
    drop(doc, 'look');
    expect(errorsOf(doc).join('\n')).toMatch(/look/);
  });

  it('refuses an unknown layout or style', () => {
    const doc = raw();
    put(doc, 'look.layout', 'spiral');
    expect(parseDoc(doc).ok).toBe(false);
    put(doc, 'look.layout', 'organic');
    put(doc, 'look.styleId', 'nope');
    expect(parseDoc(doc).ok).toBe(false);
  });
});

describe('parseDoc accepts', () => {
  it('an empty doc', () => {
    const doc = createEmptyDoc();
    expect(parseDoc(doc)).toEqual({ ok: true, doc });
  });

  it('a doc with every item type, a group, a nested group and a shelf with a child', () => {
    const doc = createSampleDoc();
    expect(new Set(Object.values(doc.items).map((i) => i.type))).toEqual(
      new Set(['frame', 'canvas', 'mirror', 'tv', 'shelf', 'object']),
    );
    const result = parseDoc(jsonOf(doc));
    expect(result).toEqual({ ok: true, doc });
  });
});

describe('parseDoc rejects, with the path in the message', () => {
  it('a float coordinate', () => {
    const doc = raw();
    put(doc, 'items.item1.rect.x', 960.5);
    expect(errorsOf(doc)).toEqual(['items.item1.rect.x: expected a whole number of sixteenths']);
  });

  it('a coordinate that is not a number', () => {
    const doc = raw();
    put(doc, 'items.item1.rect.y', '48');
    expect(errorsOf(doc)).toEqual(['items.item1.rect.y: expected a whole number of sixteenths']);
  });

  it('an unknown item type', () => {
    const doc = raw();
    put(doc, 'items.item2.type', 'poster');
    expect(errorsOf(doc)).toEqual([
      'items.item2.type: unknown item type "poster"; expected one of frame, canvas, mirror, tv, shelf, object',
    ]);
  });

  it('an unknown fixture type', () => {
    const doc = raw();
    put(doc, 'fixtures.fixture1.type', 'arch');
    expect(errorsOf(doc)).toEqual([
      'fixtures.fixture1.type: unknown fixture type "arch"; expected one of door, window, fixture, stairs',
    ]);
  });

  it('a negative width', () => {
    const doc = raw();
    put(doc, 'items.item1.rect.w', -16);
    expect(errorsOf(doc)).toEqual(['items.item1.rect.w: must be greater than zero']);
  });

  it('a negative wall size', () => {
    const doc = raw();
    put(doc, 'wall.width', -1);
    expect(errorsOf(doc)).toEqual(['wall.width: must be greater than zero']);
  });

  it('a rotation other than 0 or 90', () => {
    const doc = raw();
    put(doc, 'items.item7.rotation', 45);
    expect(errorsOf(doc)).toEqual(['items.item7.rotation: expected 0 or 90']);
  });

  it('an itemOrder that is missing an id', () => {
    const doc = raw();
    put(doc, 'itemOrder', listAt(doc, 'itemOrder').filter((id) => id !== 'item7'));
    expect(errorsOf(doc)).toEqual(['itemOrder: is missing item "item7"']);
  });

  it('an itemOrder with a repeated or unknown id', () => {
    const doc = raw();
    listAt(doc, 'itemOrder').push('item7', 'ghost');
    expect(errorsOf(doc)).toEqual([
      'itemOrder[8]: refers to "ghost", which is not an item',
      'itemOrder: lists item "item7" more than once',
    ]);
  });

  it('a dangling groupId', () => {
    const doc = raw();
    put(doc, 'items.item7.groupId', 'nope');
    expect(errorsOf(doc)).toEqual(['items.item7.groupId: refers to group "nope", which does not exist']);
  });

  it('a groupId the group does not agree with, in either direction', () => {
    const a = raw();
    put(a, 'items.item7.groupId', 'group1');
    expect(errorsOf(a)).toEqual(['items.item7.groupId: group "group1" does not list "item7" as a member']);

    const b = raw();
    put(b, 'items.item1.groupId', null);
    expect(errorsOf(b)).toEqual([
      'groups.group1.memberIds[0]: item "item1" is listed here but its groupId is null',
    ]);
  });

  it('a group member that does not exist', () => {
    const doc = raw();
    listAt(doc, 'groups.group2.memberIds').push('ghost');
    expect(errorsOf(doc)).toEqual([
      'groups.group2.memberIds[2]: refers to "ghost", which is neither an item nor a group',
    ]);
  });

  it('a three-level group nest', () => {
    const doc = raw();
    // outer (group1) > inner (group2) > group3
    put(doc, 'groups.group3', {
      id: 'group3',
      name: 'Too deep',
      memberIds: ['item7'],
      parentGroupId: 'group2',
      locked: false,
      layoutMode: null,
      layoutSeed: 1,
    });
    put(doc, 'items.item7.groupId', 'group3');
    listAt(doc, 'groups.group2.memberIds').push('group3');
    expect(errorsOf(doc)).toEqual([
      'groups.group2.memberIds[2]: group "group2" is inside group "group1" and so cannot contain group "group3" (groups nest one level only)',
    ]);
  });

  it('a record key that does not match its id', () => {
    const doc = raw();
    put(doc, 'items.item7.id', 'item99');
    expect(errorsOf(doc)).toEqual(['items.item7.id: id "item99" does not match its key "item7"']);

    const g = raw();
    put(g, 'fixtures.fixture3.id', 'other');
    expect(errorsOf(g)).toEqual(['fixtures.fixture3.id: id "other" does not match its key "fixture3"']);
  });

  it('a shelf child that does not point back, and a parent that is not a shelf', () => {
    const a = raw();
    put(a, 'items.item6.parentId', null);
    expect(errorsOf(a)).toEqual([
      'items.item5.childIds[0]: item "item6" is listed here but its parentId is null',
    ]);

    const b = raw();
    put(b, 'items.item7.parentId', 'item1');
    expect(errorsOf(b)).toEqual(['items.item7.parentId: refers to "item1", which is a frame, not a shelf']);
  });

  it('an unknown key and a missing field', () => {
    const doc = raw();
    put(doc, 'items.item1.zIndex', 3);
    drop(doc, 'constraints.minGap');
    const errors = errorsOf(doc);
    expect(errors).toHaveLength(2);
    expect(errors).toContainEqual(expect.stringMatching(/^items\.item1: .*zIndex/));
    expect(errors).toContainEqual(expect.stringMatching(/^constraints\.minGap: /));
  });

  it('something that is not a doc at all', () => {
    expect(errorsOf(null)[0]).toMatch(/^document: /);
    expect(errorsOf([])[0]).toMatch(/^document: /);
  });

  it('reports every problem, not just the first', () => {
    const doc = raw();
    put(doc, 'items.item1.rect.x', 0.5);
    put(doc, 'items.item3.rect.h', -4);
    put(doc, 'name', 12);
    expect(errorsOf(doc)).toHaveLength(3);
  });
});

describe('door style', () => {
  // The sample doc's door is fixture1, saved the old way: with no `style`.
  it('accepts a door saved without a style, and leaves it without one', () => {
    const doc = raw();
    expect(Reflect.get(Reflect.get(doc['fixtures'] as object, 'fixture1') as object, 'style')).toBeUndefined();
    const result = parseDoc(doc);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.doc.fixtures).toHaveProperty('fixture1', expect.not.objectContaining({ style: expect.anything() }));
  });

  it.each(['hinged', 'folding', 'double-folding'])('accepts a %s door', (style) => {
    const doc = raw();
    put(doc, 'fixtures.fixture1.style', style);
    const result = parseDoc(doc);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.doc.fixtures).toHaveProperty('fixture1.style', style);
  });

  it('rejects any other style, naming the door and the choices', () => {
    for (const bad of ['sliding', '', 7, null]) {
      const doc = raw();
      put(doc, 'fixtures.fixture1.style', bad);
      expect(errorsOf(doc)).toEqual(['fixtures.fixture1.style: expected one of hinged, folding, double-folding']);
    }
  });

  it('does not accept a style on a window', () => {
    const doc = raw();
    put(doc, 'fixtures.fixture2.style', 'folding');
    expect(errorsOf(doc).join()).toMatch(/^fixtures\.fixture2: /);
  });
});

describe('positionRefs', () => {
  it('is optional: a doc saved before it existed loads unchanged', () => {
    const doc = raw();
    expect(Object.hasOwn(doc, 'positionRefs')).toBe(false);
    const result = parseDoc(doc);
    expect(result).toMatchObject({ ok: true });
    if (result.ok) expect(Object.hasOwn(result.doc, 'positionRefs')).toBe(false);
  });

  it('accepts any of the three references on either axis, for items and fixtures', () => {
    const doc = raw();
    doc.positionRefs = {
      item1: { x: 'right', y: 'ceiling' },
      item2: { x: 'center' },
      item3: { y: 'center' },
      fixture1: { x: 'left', y: 'floor' },
      item4: {},
    };
    const result = parseDoc(doc);
    expect(result).toMatchObject({ ok: true });
    if (result.ok) expect(result.doc.positionRefs).toEqual(doc.positionRefs);
    expect(parseDoc({ ...raw(), positionRefs: {} })).toMatchObject({ ok: true });
  });

  it('tolerates an entry for an id nothing has any more', () => {
    expect(parseDoc({ ...raw(), positionRefs: { gone: { x: 'right' } } })).toMatchObject({ ok: true });
  });

  it('rejects a bad value, saying where it is', () => {
    const errorsFor = (positionRefs: unknown): string[] => {
      const result = parseDoc({ ...raw(), positionRefs });
      return result.ok ? [] : result.errors;
    };
    expect(errorsFor({ item1: { x: 'middle' } })).toEqual(['positionRefs.item1.x: expected "left", "right" or "center"']);
    expect(errorsFor({ item1: { y: 'left' } })).toEqual(['positionRefs.item1.y: expected "floor", "ceiling" or "center"']);
    expect(errorsFor({ item1: { x: 'ceiling' } })).toEqual(['positionRefs.item1.x: expected "left", "right" or "center"']);
    expect(errorsFor({ item1: { x: 'left', z: 'front' } })[0]).toMatch(/^positionRefs\.item1: .*"z"/);
    expect(errorsFor({ item1: 'right' })[0]).toMatch(/^positionRefs\.item1: /);
    expect(errorsFor(['right'])[0]).toMatch(/^positionRefs: /);
    expect(errorsFor(null)[0]).toMatch(/^positionRefs: /);
  });
});

describe('bounds (M5): accepted at the limit, rejected just past it', () => {
  const TRIM = {
    baseboard: { height: 64, keepOut: true },
    crown: { depth: 64, keepOut: true },
    chairRail: { height: 576, thickness: 32, mode: 'rail', keepOut: true },
  };
  const trimmed = (): Json => {
    const doc = raw();
    put(doc, 'wall.trim', structuredClone(TRIM));
    return doc;
  };
  const check = (path: string, ok: number, bad: number, message: RegExp): void => {
    const fine = trimmed();
    put(fine, path, ok);
    const accepted = parseDoc(fine);
    expect(accepted.ok ? [] : accepted.errors, `${path} = ${ok}`).toEqual([]);
    const broken = trimmed();
    put(broken, path, bad);
    const errors = errorsOf(broken);
    expect(errors, `${path} = ${bad}`).toHaveLength(1);
    expect(errors[0]?.startsWith(`${path}: `), errors[0]).toBe(true);
    expect(errors[0]).toMatch(message);
  };
  const TOO_LONG = /at most 19200 sixteenths \(100 ft\)/;
  const TOO_FAR = /within 38400 sixteenths \(200 ft\) of the wall’s corner/;
  const POSITIVE = /greater than zero/;
  const NOT_NEGATIVE = /must not be negative/;

  it('the limits are the documented ones', () => {
    expect([MAX_LENGTH, MAX_POSITION, MAX_CONSTRAINT, MAX_BAND, MAX_DIAGONAL_INCHES]).toEqual([19200, 38400, 3840, 1920, 200]);
    expect([MAX_ITEMS, MAX_FIXTURES, MAX_GROUPS, MAX_LABEL_LENGTH]).toEqual([500, 200, 200, 200]);
  });

  it.each(['wall.width', 'wall.heightLeft', 'wall.heightRight'])('%s: above zero, at most 100 ft', (path) => {
    check(path, MAX_LENGTH, MAX_LENGTH + 1, TOO_LONG);
    check(path, 1, 0, POSITIVE);
  });

  it.each([
    'items.item1.rect.w',
    'items.item1.rect.h',
    'items.item5.rect.h',
    'fixtures.fixture1.width',
    'fixtures.fixture1.height',
    'fixtures.fixture2.width',
    'fixtures.fixture2.height',
    'fixtures.fixture3.rect.w',
    'fixtures.fixture3.rect.h',
  ])('%s: a size above zero, at most 100 ft', (path) => {
    check(path, MAX_LENGTH, MAX_LENGTH + 1, TOO_LONG);
    check(path, 1, 0, POSITIVE);
  });

  it.each(['items.item1.rect.x', 'items.item1.rect.y', 'fixtures.fixture1.x', 'fixtures.fixture2.x', 'fixtures.fixture3.rect.x', 'fixtures.fixture3.rect.y'])(
    '%s: a position within 200 ft either way',
    (path) => {
      check(path, MAX_POSITION, MAX_POSITION + 1, TOO_FAR);
      check(path, -MAX_POSITION, -MAX_POSITION - 1, TOO_FAR);
    },
  );

  it.each(['wall.trim.baseboard.height', 'wall.trim.crown.depth', 'wall.trim.chairRail.height', 'wall.trim.chairRail.thickness', 'fixtures.fixture2.sillHeight', 'fixtures.fixture1.casingWidth'])(
    '%s: zero to 100 ft',
    (path) => {
      check(path, MAX_LENGTH, MAX_LENGTH + 1, TOO_LONG);
      check(path, 0, -1, NOT_NEGATIVE);
    },
  );

  it.each(['constraints.minGap', 'constraints.edgeMargin', 'constraints.ceilingMargin', 'constraints.fixtureClearance', 'constraints.centerlineHeight'])('%s: zero to 20 ft', (path) => {
    check(path, MAX_CONSTRAINT, MAX_CONSTRAINT + 1, /at most 3840 sixteenths \(20 ft\)/);
    check(path, 0, -1, NOT_NEGATIVE);
  });

  it.each(['items.item4.bezel', 'items.item1.frameWidth', 'items.item3.frameWidth', 'items.item1.mat.top', 'items.item1.mat.side', 'items.item1.mat.bottom', 'items.item2.floater.width'])(
    '%s: zero to 10 ft',
    (path) => {
      check(path, MAX_BAND, MAX_BAND + 1, /at most 1920 sixteenths \(10 ft\)/);
      check(path, 0, -1, NOT_NEGATIVE);
    },
  );

  it('a TV diagonal: above zero, at most 200 inches', () => {
    check('items.item4.diagonalInches', MAX_DIAGONAL_INCHES, MAX_DIAGONAL_INCHES + 0.5, /at most 200 inches/);
    check('items.item4.diagonalInches', 0.5, 0, POSITIVE);
  });

  it('a shelf’s gap: zero or more', () => {
    check('items.item5.childGap', 0, -1, NOT_NEGATIVE);
    check('items.item5.childGap', MAX_LENGTH, MAX_LENGTH + 1, TOO_LONG);
  });

  it('labels and names: at most 200 characters', () => {
    const long = 'x'.repeat(MAX_LABEL_LENGTH);
    for (const path of ['name', 'items.item1.label', 'fixtures.fixture1.label', 'groups.group1.name']) {
      const fine = raw();
      put(fine, path, long);
      expect(parseDoc(fine).ok, path).toBe(true);
      const broken = raw();
      put(broken, path, `${long}x`);
      expect(errorsOf(broken)).toEqual([`${path}: must be at most 200 characters`]);
    }
  });

  /** An empty wall with `n` frames, each in a group of its own when `grouped`. */
  const crowd = (n: number, grouped = false): Json => {
    const doc = createEmptyDoc();
    for (let i = 0; i < n; i++) {
      const groupId = grouped ? (`g${i}` as keyof typeof doc.groups) : null;
      const frame = createFrame(rect(inches(i % 100), inches(10), inches(8), inches(10)), { id: newItemId(() => `f${i}`), groupId });
      doc.items[frame.id] = frame;
      doc.itemOrder.push(frame.id);
      if (groupId !== null) doc.groups[groupId] = { id: groupId, name: `Group ${i}`, memberIds: [frame.id], parentGroupId: null, locked: false, layoutMode: null, layoutSeed: 0 };
    }
    return jsonOf(doc);
  };

  it('at most 500 items', () => {
    expect(parseDoc(crowd(MAX_ITEMS)).ok).toBe(true);
    expect(errorsOf(crowd(MAX_ITEMS + 1))).toEqual(['items: has 501 pieces; a wall holds at most 500']);
  });

  it('at most 200 groups', () => {
    expect(parseDoc(crowd(MAX_GROUPS, true)).ok).toBe(true);
    expect(errorsOf(crowd(MAX_GROUPS + 1, true))).toEqual(['groups: has 201 groups; a wall holds at most 200']);
  });

  it('at most 200 fixtures', () => {
    const withFixtures = (n: number): Json => {
      const doc = jsonOf(createEmptyDoc());
      doc['fixtures'] = Object.fromEntries(
        Array.from({ length: n }, (_, i) => [`x${i}`, { type: 'fixture', id: `x${i}`, label: 'Outlet', preset: 'outlet', shape: 'rect', rect: { x: i * 16, y: 160, w: 44, h: 72 } }]),
      );
      return doc;
    };
    expect(parseDoc(withFixtures(MAX_FIXTURES)).ok).toBe(true);
    expect(errorsOf(withFixtures(MAX_FIXTURES + 1))).toEqual(['fixtures: has 201 wall features; a wall holds at most 200']);
  });
});

describe('colours (M5)', () => {
  const PATHS = ['items.item1.frameColor', 'items.item1.mat.color', 'items.item2.floater.color', 'items.item3.frameColor'];

  it('a piece’s colour is a palette id or a #rgb / #rrggbb hex', () => {
    for (const path of PATHS) {
      for (const value of ['black', 'walnut', 'natural-oak', 'bright-white', 'off-white', '#abc', '#8a6f4d', '#8A6F4D']) {
        const doc = raw();
        put(doc, path, value);
        expect(parseDoc(doc).ok, `${path} = ${value}`).toBe(true);
      }
      for (const value of ['chartreuse', '', 'abc', '#12345', '#1234567', 'url(#x)', 'rgb(0,0,0)', ' #abc']) {
        const doc = raw();
        put(doc, path, value);
        expect(errorsOf(doc), `${path} = ${value}`).toEqual([`${path}: expected a palette colour (black, white, natural-oak, walnut, gold, silver, bright-white, off-white) or a hex colour like #8a6f4d`]);
      }
    }
  });

  it('the wall’s colour is drawn as it is stored, so it is a hex colour and nothing else', () => {
    for (const value of ['#f4f1ea', '#FFF', '#abc']) {
      const doc = raw();
      put(doc, 'wall.color', value);
      expect(parseDoc(doc).ok, value).toBe(true);
    }
    for (const value of ['red', 'walnut', '', 'url(#x)', '#12345', 'javascript:alert(1)']) {
      const doc = raw();
      put(doc, 'wall.color', value);
      expect(errorsOf(doc), value).toEqual(['wall.color: expected a hex colour like #f4f1ea']);
    }
  });
});

describe('integrity (M5)', () => {
  it('rejects stairs whose landings break their rules, and a second flight', () => {
    const withStairs = (landings: Array<{ afterStep: number; depth: number }>, flights = 1): Json => {
      const doc = raw();
      const fixtures = doc['fixtures'] as Json;
      for (let n = 0; n < flights; n++) fixtures[`stairs${n}`] = jsonOf({ ...createStairs(inches(40), { steps: 5, landings: landings.map((l) => ({ afterStep: l.afterStep, depth: inches(l.depth) })) }), id: `stairs${n}` });
      return doc;
    };
    expect(parseDoc(withStairs([{ afterStep: 2, depth: 30 }])).ok).toBe(true);
    expect(errorsOf(withStairs([{ afterStep: 5, depth: 30 }]))).toEqual(['fixtures.stairs0.landings[0].afterStep: a landing comes after step 1 to 4 of 5']);
    expect(errorsOf(withStairs([{ afterStep: 2, depth: 30 }, { afterStep: 2, depth: 12 }]))).toEqual(['fixtures.stairs0.landings[1].afterStep: two landings after step 2']);
    expect(errorsOf(withStairs([], 2))).toEqual(['fixtures.stairs1: a wall has at most one flight of stairs']);
  });

  it('rejects an id used by two kinds of thing, naming both', () => {
    const doc = raw();
    const fixtures = doc['fixtures'] as Json;
    fixtures['item1'] = { ...(fixtures['fixture1'] as Json), id: 'item1' };
    expect(errorsOf(doc)).toEqual(['fixtures.item1.id: "item1" is also the id of a piece; ids must be unique across pieces, wall features, groups and areas']);

    const grouped = raw();
    const groups = grouped['groups'] as Json;
    const items = grouped['items'] as Json;
    // A group whose id is a piece's id: `memberIds` and `positionRefs` could not tell them apart.
    groups['item7'] = { id: 'item7', name: 'Clash', memberIds: ['item7'], parentGroupId: null, locked: false, layoutMode: null, layoutSeed: 0 };
    (items['item7'] as Json)['groupId'] = 'item7';
    expect(errorsOf(grouped)).toContain('groups.item7.id: "item7" is also the id of a piece; ids must be unique across pieces, wall features, groups and areas');
  });

  it('rejects a group with no members', () => {
    const doc = raw();
    (doc['groups'] as Json)['empty'] = { id: 'empty', name: 'Empty', memberIds: [], parentGroupId: null, locked: false, layoutMode: null, layoutSeed: 0 };
    expect(errorsOf(doc)).toEqual(['groups.empty.memberIds: a group must have at least one member']);
  });

  it('still loads a group with one member (m13): the app no longer makes one, but an import may hold one', () => {
    const doc = raw();
    put(doc, 'items.item3.groupId', null);
    put(doc, 'groups.group2.memberIds', ['item2']);
    expect(parseDoc(doc).ok).toBe(true);
  });

  it('accepts a piece that is "already on the wall" but unlocked: the app makes these (unlock after ticking it)', () => {
    const doc = raw();
    put(doc, 'items.item4.locked', false);
    expect((doc['items'] as Record<string, Json>)['item4']?.['mountFixed']).toBe(true);
    expect(parseDoc(doc).ok).toBe(true);
  });

  it('accepts trim taller than the wall: lowering the wall’s height can leave it so, and such a wall must still open', () => {
    const doc = raw();
    put(doc, 'wall.heightLeft', 32);
    put(doc, 'wall.heightRight', 32);
    expect(parseDoc(doc).ok).toBe(true);
  });
});

describe('areas', () => {
  const sampleArea = (): Json => ({ ...((raw()['areas'] as Json)['area1'] as Json) });

  it('accepts the sample wall’s layout and keep-clear areas', () => {
    expect(parseDoc(createSampleDoc()).ok).toBe(true);
  });

  it('requires areas, areaOrder and ceilingMargin', () => {
    for (const path of ['areas', 'areaOrder', 'constraints.ceilingMargin']) {
      const doc = raw();
      drop(doc, path);
      expect(parseDoc(doc).ok, path).toBe(false);
    }
  });

  it('holds an area to the same bounds as a piece’s rect, a name, a gap and a seed', () => {
    const bad = (path: string, value: unknown): string[] => {
      const doc = raw();
      put(doc, `areas.area1.${path}`, value);
      return errorsOf(doc);
    };
    expect(bad('rect.w', 0)).toHaveLength(1);
    expect(bad('rect.x', 1.5)).toEqual(['areas.area1.rect.x: expected a whole number of sixteenths']);
    expect(bad('name', 'x'.repeat(MAX_LABEL_LENGTH + 1))).toHaveLength(1);
    expect(bad('gap', MAX_CONSTRAINT + 1)).toHaveLength(1);
    expect(bad('kind', 'zone')).toHaveLength(1);
    expect(bad('layoutMode', 'masonry')).toHaveLength(1);
    expect(bad('layoutSeed', 1.5)).toHaveLength(1);
    expect(parseDoc((() => { const d = raw(); put(d, 'areas.area1.gap', null); put(d, 'areas.area1.layoutMode', null); return d; })()).ok).toBe(true);
  });

  it('refuses an area key that is not the area’s id', () => {
    const doc = raw();
    put(doc, 'areas.area1.id', 'other');
    expect(errorsOf(doc)).toEqual(['areas.area1.id: id "other" does not match its key "area1"']);
  });

  it('refuses an area id that is also a piece, a wall feature or a group', () => {
    for (const [kind, taken, plural] of [['a piece', 'item1', 'items'], ['a wall feature', 'fixture1', 'fixtures'], ['a group', 'group1', 'groups']] as const) {
      const doc = raw();
      const areas = doc['areas'] as Json;
      areas[taken] = { ...sampleArea(), id: taken };
      (doc['areaOrder'] as unknown[]).push(taken);
      expect(errorsOf(doc), plural).toEqual([`areas.${taken}.id: "${taken}" is also the id of ${kind}; ids must be unique across pieces, wall features, groups and areas`]);
    }
  });

  it('requires areaOrder to list the areas exactly once each', () => {
    const missing = raw();
    put(missing, 'areaOrder', ['area1']);
    expect(errorsOf(missing)).toEqual(['areaOrder: is missing area "area2"']);
    const repeated = raw();
    put(repeated, 'areaOrder', ['area1', 'area2', 'area1']);
    expect(errorsOf(repeated)).toEqual(['areaOrder: lists area "area1" more than once']);
    const stray = raw();
    put(stray, 'areaOrder', ['area1', 'area2', 'nope']);
    expect(errorsOf(stray)).toEqual(['areaOrder[2]: refers to "nope", which is not an area']);
  });

  it('allows at most 20 areas, in the app’s words', () => {
    const doc = raw();
    const areas: Json = {};
    const order: string[] = [];
    for (let i = 0; i < MAX_AREAS + 1; i++) {
      areas[`a${i}`] = { ...sampleArea(), id: `a${i}` };
      order.push(`a${i}`);
    }
    put(doc, 'areas', areas);
    put(doc, 'areaOrder', order);
    expect(errorsOf(doc)).toEqual(['areas: has 21 areas; a wall holds at most 20']);
  });
});

describe('productRef', () => {
  const ref = {
    id: 'cb2|abel black picture frame|black|8x10',
    retailer: 'CB2',
    product: 'Abel Black Picture Frame',
    finish: 'Black',
    sizeLabel: '8x10',
    priceCents: 6300,
    url: 'https://www.cb2.com/abel-black-picture-frame-8x10/s453702',
  };
  const withRef = (productRef: unknown): unknown => {
    const frame = createFrame(rect(0, 0, inches(11), inches(9)), { id: newItemId(() => 'f1'), label: 'Frame 1' });
    return { ...createEmptyDoc(), items: { f1: { ...frame, productRef } }, itemOrder: ['f1'] };
  };
  const errorsFor = (value: unknown): string[] => {
    const result = parseDoc(withRef(value));
    return result.ok ? [] : result.errors;
  };

  it('a frame may name its product; the link must be https', () => {
    expect(errorsFor({ ...ref, url: 'javascript:alert(1)' })[0]).toMatch(/items\.f1\.productRef\.url.*expected an https:\/\/ link/);
    expect(errorsFor({ ...ref, url: 'http://www.cb2.com/x' })[0]).toMatch(/expected an https:\/\/ link/);
    expect(errorsFor({ ...ref, priceCents: -1 })).not.toEqual([]);
    expect(errorsFor({ ...ref, priceCents: 1.5 })).not.toEqual([]);
    expect(errorsFor({ ...ref, priceCents: 10_000_001 })).not.toEqual([]);
    expect(errorsFor({ ...ref, extra: 1 })).not.toEqual([]);
    expect(errorsFor(ref)).toEqual([]);
    expect(errorsFor({ ...ref, priceCents: null })).toEqual([]);
    expect(errorsFor({ ...ref, priceCents: 0 })).toEqual([]);
    expect(errorsFor({ ...ref, priceCents: 10_000_000 })).toEqual([]);
  });

  it('may say it is a shared listing, which is true or absent', () => {
    expect(errorsFor({ ...ref, sharedListing: true })).toEqual([]);
    expect(errorsFor({ ...ref, sharedListing: false })).not.toEqual([]);
    expect(errorsFor({ ...ref, sharedListing: 'yes' })).not.toEqual([]);
  });

  it('holds every field to its limit', () => {
    expect(errorsFor({ ...ref, id: '' })).not.toEqual([]);
    expect(errorsFor({ ...ref, id: 'x'.repeat(1000) })).toEqual([]);
    expect(errorsFor({ ...ref, id: 'x'.repeat(1001) })).not.toEqual([]);
    expect(errorsFor({ ...ref, url: `https://${'a'.repeat(1992)}` })).toEqual([]);
    expect(errorsFor({ ...ref, url: `https://${'a'.repeat(1993)}` })).not.toEqual([]);
    for (const key of ['retailer', 'product', 'finish', 'sizeLabel']) {
      expect(errorsFor({ ...ref, [key]: 'x'.repeat(MAX_LABEL_LENGTH) })).toEqual([]);
      expect(errorsFor({ ...ref, [key]: 'x'.repeat(MAX_LABEL_LENGTH + 1) })).not.toEqual([]);
    }
    for (const key of Object.keys(ref)) {
      expect(errorsFor(Object.fromEntries(Object.entries(ref).filter(([name]) => name !== key)))).not.toEqual([]);
    }
  });

  it('is only for a frame', () => {
    const sample = raw();
    const items = sample['items'] as Record<string, { type: string }>;
    const canvasId = Object.keys(items).find((key) => items[key]?.type === 'canvas');
    if (canvasId === undefined) throw new Error('the sample has no canvas');
    put(sample, `items.${canvasId}.productRef`, ref);
    expect(parseDoc(sample).ok).toBe(false);
  });

  it('is optional: a wall without one loads exactly as it was', () => {
    const doc = createSampleDoc();
    expect(Object.values(doc.items).some((item) => 'productRef' in item)).toBe(false);
    expect(parseDoc(JSON.parse(JSON.stringify(doc)))).toEqual({ ok: true, doc });
  });
});

describe('object catalogue fields (version 7)', () => {
  const ref = { id: 'mirror-sunburst-gold-30', category: 'mirror', name: 'Gold sunburst mirror', coreRatio: 0.4 };

  /** A plain copy of the sample doc and the id of its object. */
  function withObject(): [Json, string] {
    const sample = raw();
    const items = sample['items'] as Record<string, { type: string }>;
    const objectId = Object.keys(items).find((key) => items[key]?.type === 'object');
    if (objectId === undefined) throw new Error('the sample has no object');
    return [sample, objectId];
  }

  it('refuses an unknown catalogue category', () => {
    const [doc, id] = withObject();
    put(doc, `items.${id}.catalogRef`, { ...ref, category: 'vase' });
    expect(errorsOf(doc)).toEqual([expect.stringMatching(new RegExp(`^items\\.${id}\\.catalogRef\\.category: `))]);
  });

  it('refuses an unknown colour family', () => {
    const [doc, id] = withObject();
    put(doc, `items.${id}.colorFamily`, 'Mauve');
    expect(errorsOf(doc)).toEqual([expect.stringMatching(new RegExp(`^items\\.${id}\\.colorFamily: `))]);
  });

  it('refuses a core ratio above 1', () => {
    const [doc, id] = withObject();
    put(doc, `items.${id}.catalogRef`, { ...ref, coreRatio: 1.5 });
    expect(errorsOf(doc)).toEqual([expect.stringMatching(new RegExp(`^items\\.${id}\\.catalogRef\\.coreRatio: `))]);
  });

  it('refuses an object with no catalogRef key at version 7', () => {
    const [doc, id] = withObject();
    drop(doc, `items.${id}.catalogRef`);
    expect(errorsOf(doc)).toEqual([expect.stringMatching(new RegExp(`^items\\.${id}\\.catalogRef: `))]);
  });

  it('accepts a catalogue reference and a colour family', () => {
    const [doc, id] = withObject();
    put(doc, `items.${id}.catalogRef`, ref);
    put(doc, `items.${id}.colorFamily`, 'Gold');
    expect(parseDoc(doc).ok).toBe(true);
  });

  it.each(['rect', 'circle', 'ellipse', 'roundedRect', 'polygon', 'arch', 'capsule', 'radial', 'freeform'])('accepts the %s shape', (shape) => {
    const [doc, id] = withObject();
    put(doc, `items.${id}.shape`, shape);
    expect(parseDoc(doc).ok).toBe(true);
  });
});
