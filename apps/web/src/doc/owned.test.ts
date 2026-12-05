/** "I already have this" (`owned`) in the document: loading, saving and copying. The list made from it is in `shopping.test.ts`. */
import { inches } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { duplicateItems } from './duplicate';
import { sequentialIds } from './ids';
import { CURRENT_SCHEMA_VERSION } from './migrations';
import { parseDoc } from './schema';
import { exportDoc, importDoc } from './serialize';
import { createSampleDoc } from './testing';
import type { GalleryItem, ItemId, WallDoc } from './types';

const item = (doc: WallDoc, id: string): GalleryItem => {
  const found = doc.items[id as ItemId];
  if (found === undefined) throw new Error(`no item ${id}`);
  return found;
};

/** The sample doc with `owned` set on the items named. */
function withOwned(owned: Record<string, unknown>): WallDoc {
  const doc = createSampleDoc();
  for (const [id, value] of Object.entries(owned)) Reflect.set(item(doc, id), 'owned', value);
  return doc;
}

describe('owned in the schema', () => {
  it('a doc saved before the field existed loads as it is, with nothing added', () => {
    const doc = createSampleDoc();
    expect(Object.values(doc.items).some((i) => 'owned' in i)).toBe(false);
    const result = parseDoc(JSON.parse(JSON.stringify(doc)));
    expect(result).toEqual({ ok: true, doc });
    if (result.ok) expect(Object.values(result.doc.items).some((i) => 'owned' in i)).toBe(false);
  });

  it('accepts true and false on any type of piece', () => {
    const ids = ['item1', 'item2', 'item3', 'item4', 'item5', 'item6'];
    for (const value of [true, false]) {
      const result = parseDoc(withOwned(Object.fromEntries(ids.map((id) => [id, value]))));
      expect(result.ok).toBe(true);
      if (result.ok) for (const id of ids) expect(item(result.doc, id).owned).toBe(value);
    }
  });

  it('rejects anything that is not a boolean, naming the piece', () => {
    for (const bad of ['yes', 1, null, {}]) {
      expect(parseDoc(withOwned({ item3: bad }))).toEqual({ ok: false, errors: ['items.item3.owned: expected true or false'] });
    }
  });

  it('is part of schema version 2, and so of every version since', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(10);
  });
});

describe('owned through export and import', () => {
  it('round-trips, each piece with its own answer', () => {
    // A frame in a group, a shelf, and the object standing on that shelf.
    const doc = withOwned({ item1: true, item5: true, item6: false });
    const text = exportDoc(doc);
    expect(text).toContain('"owned": true');
    const result = importDoc(text);
    expect(result).toEqual({ ok: true, doc });
    if (!result.ok) return;
    expect(item(result.doc, 'item1').owned).toBe(true);
    expect(item(result.doc, 'item5').owned).toBe(true);
    expect(item(result.doc, 'item6').owned).toBe(false);
    expect('owned' in item(result.doc, 'item2')).toBe(false);
    expect(result.doc.schemaVersion).toBe(10);
  });

  it('a doc without it exports without it', () => {
    expect(exportDoc(createSampleDoc())).not.toContain('owned');
  });

  it('reports a bad value with its path', () => {
    const text = exportDoc(createSampleDoc()).replace('"mountFixed": true', '"mountFixed": true, "owned": "true"');
    expect(importDoc(text)).toEqual({ ok: false, errors: ['items.item4.owned: expected true or false'] });
  });
});

describe('owned on a duplicate', () => {
  const offset = { x: inches(20), y: 0 };

  it('a copy of an owned piece is owned, and a copy of one that is not is not', () => {
    const doc = withOwned({ item7: true });
    const { doc: next, copies } = duplicateItems(doc, ['item7', 'item4'], offset, sequentialIds('copy'));
    expect(copies).toHaveLength(2);
    const made = copies.map((id) => item(next, id));
    expect(made.find((i) => i.type === 'frame')).toMatchObject({ owned: true });
    const tv = made.find((i) => i.type === 'tv');
    expect(tv).toBeDefined();
    expect(tv?.owned).toBeUndefined();
    expect(parseDoc(next).ok).toBe(true);
  });

  it('a copied shelf and what stands on it each keep their own answer', () => {
    const doc = withOwned({ item5: true });
    const { doc: next, copies } = duplicateItems(doc, ['item5'], offset, sequentialIds('copy'));
    const made = copies.map((id) => item(next, id));
    expect(made.find((i) => i.type === 'shelf')?.owned).toBe(true);
    expect(made.find((i) => i.type === 'object')).toBeDefined();
    expect(made.find((i) => i.type === 'object')?.owned).toBeUndefined();
  });

  it('a copied group keeps each member’s answer', () => {
    const doc = withOwned({ item2: true });
    const { doc: next, copies } = duplicateItems(doc, ['group1'], offset, sequentialIds('copy'));
    const made = copies.map((id) => item(next, id));
    expect(made.map((i) => [i.type, i.owned === true])).toEqual([
      ['frame', false],
      ['canvas', true],
      ['mirror', false],
    ]);
  });
});
