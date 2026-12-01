import { describe, expect, it } from 'vitest';
import { createEmptyDoc } from './defaults';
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
      'fixtures.fixture1.type: unknown fixture type "arch"; expected one of door, window, fixture',
    ]);
  });

  it('a negative width', () => {
    const doc = raw();
    put(doc, 'items.item1.rect.w', -16);
    expect(errorsOf(doc)).toEqual(['items.item1.rect.w: must not be negative']);
  });

  it('a negative wall size', () => {
    const doc = raw();
    put(doc, 'wall.width', -1);
    expect(errorsOf(doc)).toEqual(['wall.width: must not be negative']);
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
