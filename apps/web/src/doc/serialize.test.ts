import { inches, sx, type DoorStyle } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc } from './defaults';
import { createMigrator, CURRENT_SCHEMA_VERSION, migrate, MigrationError, type MigrationStep } from './migrations';
import { exportDoc, importDoc, readDoc } from './serialize';
import { createStairs } from './presets';
import { createSampleDoc } from './testing';
import { densityOf } from './look';
import type { FixtureId, WallDoc, WallLook } from './types';

/** A made-up version 0 that called the wall's name `title`. */
const v0ToV1: MigrationStep = {
  from: 0,
  migrate: ({ title, ...rest }) => ({ ...rest, name: title }),
};
const migrateFromV0 = createMigrator([v0ToV1], 1);

/**
 * What a wall written before version 3 holds, as the steps make it: no areas, and a ceiling
 * margin equal to its own edge margin.
 */
function asMigrated(doc: WallDoc): WallDoc {
  return { ...doc, setup: 'done', look: lookFromV7(doc), areas: {}, areaOrder: [], constraints: { ...doc.constraints, ceilingMargin: doc.constraints.edgeMargin } };
}

/** The look the 7 → 8 step gives a wall: its layout from the last mode, its gap from the minimum gap. */
function lookFromV7(doc: WallDoc): WallLook {
  const last = doc.zone.lastMode;
  const gap = doc.constraints.minGap;
  return {
    styleId: null,
    layout: last === null ? 'mixed' : last === 'salon' ? 'organic' : last,
    size: 'larger',
    density: densityOf(gap),
    gap,
  };
}

/** `doc` as `version` (1 or 2) wrote it: without the fields version 3 added. */
function asOld(doc: WallDoc, version: number): Record<string, unknown> {
  const old: Record<string, unknown> = { ...structuredClone(doc) };
  delete old['areas'];
  delete old['areaOrder'];
  delete old['look'];
  const constraints: Record<string, unknown> = { ...doc.constraints };
  delete constraints['ceilingMargin'];
  return { ...old, constraints, schemaVersion: version };
}

describe('migrate', () => {
  it('leaves a current doc alone', () => {
    const doc = createSampleDoc();
    expect(migrate(doc)).toEqual(doc);
  });

  it('rejects a version newer than this build understands', () => {
    expect(() => migrate({ schemaVersion: CURRENT_SCHEMA_VERSION + 1 })).toThrow(MigrationError);
    expect(() => migrate({ schemaVersion: CURRENT_SCHEMA_VERSION + 1 })).toThrow(/newer version of Salon/);
  });

  it('rejects input with no usable schemaVersion', () => {
    for (const bad of [null, 'text', [], {}, { schemaVersion: '1' }, { schemaVersion: 1.5 }]) {
      expect(() => migrate(bad)).toThrow(MigrationError);
    }
  });

  it('rejects a version older than the oldest step', () => {
    expect(() => migrate({ schemaVersion: 0 })).toThrow(/too old/);
  });

  it('runs the steps a doc needs, in order, and stamps the version', () => {
    const steps: MigrationStep[] = [
      { from: 1, migrate: (d) => ({ ...d, trail: [...(d['trail'] as string[]), '1→2'] }) },
      { from: 0, migrate: (d) => ({ ...d, trail: ['0→1'] }) },
      { from: 2, migrate: (d) => ({ ...d, trail: [...(d['trail'] as string[]), '2→3'] }) },
      { from: 3, migrate: (d) => ({ ...d, trail: [...(d['trail'] as string[]), '3→4'] }) },
    ];
    const run = createMigrator(steps, 4);
    expect(run({ schemaVersion: 0 })).toEqual({ schemaVersion: 4, trail: ['0→1', '1→2', '2→3', '3→4'] });
    expect(run({ schemaVersion: 2, trail: [] })).toEqual({ schemaVersion: 4, trail: ['2→3', '3→4'] });
    expect(run({ schemaVersion: 3, trail: [] })).toEqual({ schemaVersion: 4, trail: ['3→4'] });
    expect(run({ schemaVersion: 4, trail: [] })).toEqual({ schemaVersion: 4, trail: [] });
  });

  it('does not mutate its input', () => {
    const input = Object.freeze({ schemaVersion: 0, title: 'Hall' });
    expect(migrateFromV0(input)).toEqual({ schemaVersion: 1, name: 'Hall' });
  });

  it('refuses a step list with a gap or one that stops short', () => {
    const step = (from: number): MigrationStep => ({ from, migrate: (d) => d });
    expect(() => createMigrator([step(0), step(2)], 3)).toThrow(/not contiguous/);
    expect(() => createMigrator([step(0)], 2)).toThrow(/end at version 1/);
  });
});

describe('exportDoc / importDoc', () => {
  it('round-trips to a deep-equal doc', () => {
    for (const doc of [createEmptyDoc(), createSampleDoc()]) {
      expect(importDoc(exportDoc(doc))).toEqual({ ok: true, doc });
    }
  });

  it('exports pretty JSON that does not depend on key order', () => {
    const doc = createSampleDoc();
    const reversed = Object.fromEntries(Object.entries(doc).reverse());
    const text = exportDoc(doc);
    expect(exportDoc(reversed as typeof doc)).toBe(text);
    expect(text).toContain('\n  "id": "doc1",\n');
    expect(text.endsWith('}\n')).toBe(true);
    // Array order is meaning (z-order), so it is kept.
    const parsed: unknown = JSON.parse(text);
    expect(parsed).toMatchObject({ itemOrder: doc.itemOrder });
  });

  it('reports invalid JSON', () => {
    const result = importDoc('{ "schemaVersion": 1, ');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatch(/^Not valid JSON: /);
  });

  it('reports a future schemaVersion', () => {
    const future = { ...createSampleDoc(), schemaVersion: 11 };
    const result = importDoc(JSON.stringify(future));
    expect(result).toEqual({
      ok: false,
      errors: ['This wall was saved by a newer version of Salon (schemaVersion 11; this version reads up to 10)'],
    });
  });

  it('reports JSON that is not a doc', () => {
    expect(importDoc('[1, 2, 3]')).toEqual({
      ok: false,
      errors: ['This is not a Salon wall: expected a JSON object'],
    });
    expect(importDoc('{"hello": "world"}').ok).toBe(false);
  });

  it('reports validation errors with their paths', () => {
    const text = exportDoc(createSampleDoc());
    const damaged = text.replace('"x": 960', '"x": 1.25');
    expect(damaged).not.toBe(text);
    expect(importDoc(damaged)).toEqual({
      ok: false,
      errors: ['items.item1.rect.x: expected a whole number of sixteenths'],
    });
  });

  it('applies migration steps before validating', () => {
    const { name, ...rest } = asOld(createSampleDoc(), 0);
    const v0 = { ...rest, title: name };

    // Without the step, version 0 can't be opened; with it, the doc comes back whole.
    expect(importDoc(JSON.stringify(v0)).ok).toBe(false);
    // The made-up 0 → 1 step, then the real steps from 1 on.
    expect(importDoc(JSON.stringify(v0), { migrate: (raw) => migrate(migrateFromV0(raw)) })).toEqual({
      ok: true,
      doc: asMigrated(createSampleDoc()),
    });
  });

  it('never throws, even when a migration step does', () => {
    const boom = createMigrator([{ from: 0, migrate: () => { throw new Error('step exploded'); } }], 1);
    expect(importDoc('{"schemaVersion": 0}', { migrate: boom })).toEqual({
      ok: false,
      errors: ['step exploded'],
    });
  });
});

describe('door style', () => {
  const withDoorStyle = (style: DoorStyle | undefined) => {
    const doc = createSampleDoc();
    for (const [key, f] of Object.entries(doc.fixtures)) {
      if (f.type !== 'door') continue;
      const { type, id, label, x, width, height, casingWidth } = f;
      const bare = { type, id, label, x, width, height, casingWidth };
      doc.fixtures[key as FixtureId] = style === undefined ? bare : { ...bare, style };
    }
    return doc;
  };

  it.each(['hinged', 'folding', 'double-folding'] as const)('round-trips a %s door through export and import', (style) => {
    const doc = withDoorStyle(style);
    const text = exportDoc(doc);
    expect(text).toContain(`"style": "${style}"`);
    expect(importDoc(text)).toEqual({ ok: true, doc });
  });

  it('round-trips a door saved without a style, at the same schema version, adding nothing', () => {
    const doc = withDoorStyle(undefined);
    const text = exportDoc(doc);
    expect(text).not.toContain('"style"');
    expect(doc.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    const result = importDoc(text);
    expect(result).toEqual({ ok: true, doc });
    if (result.ok) expect(exportDoc(result.doc)).toBe(text);
  });
});

describe('position references', () => {
  it('a doc without them exports without the field and imports as it was', () => {
    const doc = createSampleDoc();
    const text = exportDoc(doc);
    expect(text).not.toContain('positionRefs');
    expect(importDoc(text)).toEqual({ ok: true, doc });
  });

  it('round-trip through export and import, at the same schema version', () => {
    const doc = { ...createSampleDoc(), positionRefs: { item1: { x: 'right', y: 'ceiling' }, fixture1: { y: 'center' } } } satisfies WallDoc;
    const text = exportDoc(doc);
    expect(text).toContain('"positionRefs"');
    const result = importDoc(text);
    expect(result).toEqual({ ok: true, doc });
    if (result.ok) expect(result.doc.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(exportDoc(result.ok ? result.doc : doc)).toBe(text);
  });

  it('reports a bad reference with its path', () => {
    const text = exportDoc({ ...createSampleDoc(), positionRefs: { item1: { x: 'right' } } });
    expect(importDoc(text.replace('"x": "right"', '"x": "far"'))).toEqual({
      ok: false,
      errors: ['positionRefs.item1.x: expected "left", "right" or "center"'],
    });
  });
});

describe('schema version 2', () => {
  /** The sample wall as version 1 wrote it. */
  const asV1 = (doc: WallDoc): Record<string, unknown> => asOld(doc, 1);

  it('opens a version 1 wall that has none of the fields added since, changing only the version', () => {
    const doc = createSampleDoc();
    const v1 = asV1(doc);
    expect(JSON.stringify(v1)).not.toMatch(/positionRefs|"style"|"owned"/);
    expect(readDoc(v1)).toEqual({ ok: true, doc: asMigrated(doc) });
    expect(importDoc(JSON.stringify(v1))).toEqual({ ok: true, doc: asMigrated(doc) });
  });

  it('opens a version 1 wall that already holds positionRefs, a door style and owned, keeping them', () => {
    const base = createSampleDoc();
    const [itemId] = Object.keys(base.items);
    const [fixtureId, fixture] = Object.entries(base.fixtures).find(([, f]) => f.type === 'door') ?? [];
    if (itemId === undefined || fixtureId === undefined || fixture === undefined) throw new Error('sample doc changed');
    const v1 = asV1(base);
    v1['positionRefs'] = { [itemId]: { x: 'right', y: 'ceiling' } };
    v1['items'] = { ...base.items, [itemId]: { ...base.items[itemId as keyof typeof base.items], owned: true } };
    v1['fixtures'] = { ...base.fixtures, [fixtureId]: { ...fixture, style: 'folding' } };

    const result = importDoc(JSON.stringify(v1));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.doc).toEqual({ ...asMigrated(base), ...v1, schemaVersion: 10, setup: 'done', areas: {}, areaOrder: [], constraints: asMigrated(base).constraints });
    // Saved again, it is a wall of the current version.
    expect(JSON.parse(exportDoc(result.doc))).toMatchObject({ schemaVersion: 10, positionRefs: { [itemId]: { x: 'right', y: 'ceiling' } } });
  });

  it('does not change the object it was given', () => {
    const v1 = Object.freeze(asV1(createSampleDoc()));
    expect(migrate(v1)).toMatchObject({ schemaVersion: 10 });
    expect(v1['schemaVersion']).toBe(1);
  });
});

describe('schema version 3', () => {

  it('opens a version 2 wall with no areas and a ceiling margin equal to its edge margin', () => {
    const doc = createSampleDoc();
    doc.constraints = { ...doc.constraints, edgeMargin: sx(80) };
    const v2 = asOld(doc, 2);
    const result = importDoc(JSON.stringify(v2));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.doc.areas).toEqual({});
    expect(result.doc.areaOrder).toEqual([]);
    expect(result.doc.constraints.ceilingMargin).toBe(80);
    expect(result.doc.constraints.ceilingMargin).toBe(result.doc.constraints.edgeMargin);
    expect(result.doc.schemaVersion).toBe(10);
    expect(result.doc).toEqual({ ...doc, setup: 'done', areas: {}, areaOrder: [], constraints: { ...doc.constraints, ceilingMargin: 80 } });
  });

  it('does not change the version 2 object it was given', () => {
    const v2 = Object.freeze(asOld(createSampleDoc(), 2));
    expect(migrate(v2)).toMatchObject({ schemaVersion: 10, areas: {}, areaOrder: [] });
    expect(v2['schemaVersion']).toBe(2);
    expect(v2).not.toHaveProperty('areas');
  });

  it('round-trips a wall with layout and keep-clear areas', () => {
    const doc = createSampleDoc();
    expect(doc.areaOrder).toEqual(['area1', 'area2']);
    const text = exportDoc(doc);
    expect(text).toContain('"areaOrder"');
    expect(importDoc(text)).toEqual({ ok: true, doc });
  });

  it('refuses an areaOrder that does not match the areas', () => {
    const base = JSON.parse(exportDoc(createSampleDoc())) as { areaOrder: string[] };
    const refused = (areaOrder: string[]): string[] => {
      const result = importDoc(JSON.stringify({ ...base, areaOrder }));
      return result.ok ? [] : result.errors;
    };
    expect(refused(['area1'])).toEqual(['areaOrder: is missing area "area2"']);
    expect(refused(['area1', 'area2', 'area2'])).toEqual(['areaOrder: lists area "area2" more than once']);
    expect(refused(['area1', 'area2', 'ghost'])).toEqual(['areaOrder[2]: refers to "ghost", which is not an area']);
  });

});

describe('schema version 4, and 5 after it', () => {
  const REF = {
    id: 'cb2|abel black picture frame|black|8x10',
    retailer: 'CB2',
    product: 'Abel Black Picture Frame',
    finish: 'Black',
    sizeLabel: '8x10',
    priceCents: 6300,
    url: 'https://www.cb2.com/abel-black-picture-frame-8x10/s453702',
  } as const;

  /** The sample wall as version 3 wrote it. */
  const asV3 = (doc: WallDoc): Record<string, unknown> => ({ ...structuredClone(doc), schemaVersion: 3 });

  /** The sample wall with its first frame naming a product. */
  function withProduct(shared = false): WallDoc {
    const doc = createSampleDoc();
    const frame = Object.values(doc.items).find((item) => item.type === 'frame');
    if (frame === undefined) throw new Error('the sample has no frame');
    Reflect.set(frame, 'productRef', shared ? { ...REF, sharedListing: true } : { ...REF });
    return doc;
  }

  it('is the current version, and what a new wall and an export say', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(10);
    expect(createSampleDoc().schemaVersion).toBe(10);
    expect(createEmptyDoc().schemaVersion).toBe(10);
    expect(JSON.parse(exportDoc(createSampleDoc()))).toMatchObject({ schemaVersion: 10 });
  });

  it('a version 3 wall opens as the current version with nothing else changed', () => {
    const doc = createSampleDoc();
    const v3 = asV3(doc);
    expect(migrate(v3)).toEqual({ ...v3, schemaVersion: 10, setup: 'done' });
    expect(readDoc(v3)).toEqual({ ok: true, doc: { ...doc, setup: 'done' } });
    expect(importDoc(JSON.stringify(v3))).toEqual({ ok: true, doc: { ...doc, setup: 'done' } });
    // As text, the only differences are the version line and the setup mark.
    const result = importDoc(JSON.stringify(v3));
    if (!result.ok) throw new Error('did not open');
    expect(exportDoc(result.doc)).toBe(exportDoc(v3 as unknown as WallDoc).replace('"schemaVersion": 3', '"schemaVersion": 10').replace('"setup": "pending"', '"setup": "done"'));
    expect(Object.values(result.doc.items).some((item) => 'productRef' in item)).toBe(false);
  });

  it('does not change the version 3 object it was given', () => {
    const v3 = Object.freeze(asV3(createSampleDoc()));
    expect(migrate(v3)).toMatchObject({ schemaVersion: 10 });
    expect(v3['schemaVersion']).toBe(3);
  });

  it('a wall round-trips byte for byte, with a product on a frame and without', () => {
    for (const doc of [createSampleDoc(), withProduct(), withProduct(true)]) {
      const text = exportDoc(doc);
      const result = importDoc(text);
      expect(result).toEqual({ ok: true, doc });
      if (result.ok) expect(exportDoc(result.doc)).toBe(text);
    }
    expect(exportDoc(withProduct())).toContain('"productRef"');
    expect(exportDoc(createSampleDoc())).not.toContain('productRef');
    expect(exportDoc(withProduct(true))).toContain('"sharedListing": true');
    expect(exportDoc(withProduct())).not.toContain('sharedListing');
  });

  it('an unknown key inside productRef is refused, naming the frame', () => {
    const doc = withProduct();
    const frame = Object.values(doc.items).find((item) => 'productRef' in item);
    if (frame === undefined) throw new Error('no product frame');
    Reflect.set(frame, 'productRef', { ...REF, stock: 4 });
    const result = importDoc(JSON.stringify(doc));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join('\n')).toContain(`items.${frame.id}.productRef`);
  });

  it('version 5: a frame says what it holds and the print it takes, through export and import; a version 4 wall has neither and opens unchanged', () => {
    const doc = createSampleDoc();
    const frame = Object.values(doc.items).find((item) => item.type === 'frame');
    if (frame === undefined) throw new Error('the sample has no frame');
    const v4 = { ...structuredClone(doc), schemaVersion: 4 };
    expect(importDoc(JSON.stringify(v4))).toEqual({ ok: true, doc: { ...doc, setup: 'done' } });
    expect(exportDoc(doc)).not.toMatch(/"holds"|"printSize"/);

    Reflect.set(frame, 'holds', 'photo');
    Reflect.set(frame, 'printSize', { w: 128, h: 160 });
    const text = exportDoc(doc);
    expect(text).toContain('"holds": "photo"');
    const result = importDoc(text);
    expect(result).toEqual({ ok: true, doc });
    if (result.ok) expect(exportDoc(result.doc)).toBe(text);

    Reflect.set(frame, 'holds', 'poster');
    const bad = importDoc(JSON.stringify(doc));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.join('\n')).toContain(`items.${frame.id}.holds`);
  });

  it('says a version 11 wall is from a newer Salon, not that it is damaged', () => {
    const result = readDoc({ ...createSampleDoc(), schemaVersion: 11, somethingNew: true });
    expect(result).toEqual({
      ok: false,
      errors: ['This wall was saved by a newer version of Salon (schemaVersion 11; this version reads up to 10)'],
    });
  });
});

describe('schema version 6', () => {
  const stairsDoc = (): WallDoc => {
    const doc = createSampleDoc();
    doc.fixtures['f13' as FixtureId] = createStairs(inches(48), {
      id: 'f13',
      steps: 8,
      landings: [{ afterStep: 4, depth: inches(36) }],
      rail: null,
    });
    doc.zone = { ...doc.zone, followStairs: false };
    return doc;
  };

  it('round-trips a wall with stairs through export and import', () => {
    const doc = stairsDoc();
    expect(importDoc(exportDoc(doc))).toEqual({ ok: true, doc });
  });

  it('opens a version 5 wall as the current version with only the number changed', () => {
    const doc = createSampleDoc();
    const v5 = { ...structuredClone(doc), schemaVersion: 5 };
    expect(migrate(v5)).toEqual({ ...v5, schemaVersion: 10, setup: 'done' });
    expect(importDoc(JSON.stringify(v5))).toEqual({ ok: true, doc: { ...doc, setup: 'done' } });
  });
});

describe('schema version 7', () => {
  /** The sample wall as version 6 wrote it: its object has no catalogue reference or colour. */
  function asV6(doc: WallDoc): Record<string, unknown> {
    const v6 = structuredClone(doc) as unknown as Record<string, unknown> & { items: Record<string, Record<string, unknown>> };
    for (const item of Object.values(v6.items)) {
      if (item['type'] !== 'object') continue;
      delete item['catalogRef'];
      delete item['colorFamily'];
    }
    return { ...v6, schemaVersion: 6 };
  }

  it('opens a version 6 wall, giving each object no catalogue piece and no colour', () => {
    const doc = createSampleDoc();
    const v6 = asV6(doc);
    const [item6] = Object.values(v6['items'] as Record<string, Record<string, unknown>>).filter((item) => item['type'] === 'object');
    expect(item6).toBeDefined();
    expect(item6).not.toHaveProperty('catalogRef');
    expect(item6).not.toHaveProperty('colorFamily');
    expect(importDoc(JSON.stringify(v6))).toEqual({ ok: true, doc: { ...doc, setup: 'done' } });
    expect(readDoc(v6)).toEqual({ ok: true, doc: { ...doc, setup: 'done' } });
  });

  it('leaves every item that is not an object exactly as it was', () => {
    const v6 = asV6(createSampleDoc());
    const before = v6['items'] as Record<string, Record<string, unknown>>;
    const after = (migrate(v6) as { items: Record<string, Record<string, unknown>> }).items;
    for (const [id, item] of Object.entries(before)) {
      if (item['type'] === 'object') continue;
      expect(JSON.stringify(after[id])).toBe(JSON.stringify(item));
    }
  });

  it('round-trips an object that is a catalogue piece, with its colour and a sunburst shape', () => {
    const doc = createSampleDoc();
    const object = Object.values(doc.items).find((item) => item.type === 'object');
    if (object === undefined) throw new Error('the sample has no object');
    Object.assign(object, {
      shape: 'radial',
      catalogRef: { id: 'mirror-sunburst-gold-30', category: 'mirror', name: 'Gold sunburst mirror', coreRatio: 0.4 },
      colorFamily: 'Gold',
    });
    const text = exportDoc(doc);
    expect(text).toContain('"catalogRef"');
    const result = importDoc(text);
    expect(result).toEqual({ ok: true, doc });
    if (result.ok) expect(exportDoc(result.doc)).toBe(text);
  });

  it('refuses version 11 as saved by a newer version', () => {
    const result = importDoc(JSON.stringify({ ...createSampleDoc(), schemaVersion: 11 }));
    expect(result).toEqual({
      ok: false,
      errors: ['This wall was saved by a newer version of Salon (schemaVersion 11; this version reads up to 10)'],
    });
  });
});

describe('schema version 8', () => {
  /** The sample wall as version 7 wrote it: no look, and `salon` where a mode is named. */
  function asV7(doc: WallDoc): Record<string, unknown> & { zone: Record<string, unknown>; constraints: Record<string, unknown>; areas: Record<string, Record<string, unknown>>; groups: Record<string, Record<string, unknown>> } {
    const v7 = structuredClone(doc) as unknown as ReturnType<typeof asV7>;
    delete (v7 as Record<string, unknown>)['look'];
    return { ...v7, schemaVersion: 7 };
  }
  const lookOf = (raw: unknown): unknown => (raw as { look: unknown }).look;

  it('7 → 8 adds the look from the last mode and the minimum gap', () => {
    const v7 = asV7(createSampleDoc());
    v7.zone['lastMode'] = 'salon';
    v7.constraints['minGap'] = inches(2);
    expect(lookOf(migrate(v7))).toEqual({ styleId: null, layout: 'organic', size: 'larger', density: 'packed', gap: inches(2) });

    v7.zone['lastMode'] = null;
    expect(lookOf(migrate(v7))).toMatchObject({ layout: 'mixed' });

    v7.constraints['minGap'] = inches(3);
    expect(lookOf(migrate(v7))).toMatchObject({ density: null, gap: inches(3) });
  });

  it('7 → 8 rewrites salon in the zone, areas and groups to organic', () => {
    const v7 = asV7(createSampleDoc());
    v7.zone['lastMode'] = 'salon';
    const [areaId] = Object.keys(v7.areas);
    const [groupId] = Object.keys(v7.groups);
    if (areaId === undefined || groupId === undefined) throw new Error('sample changed');
    v7.areas[areaId] = { ...v7.areas[areaId], layoutMode: 'salon' };
    v7.groups[groupId] = { ...v7.groups[groupId], layoutMode: 'salon' };
    const out = migrate(v7) as ReturnType<typeof asV7>;
    expect(out.zone['lastMode']).toBe('organic');
    expect(out.areas[areaId]?.['layoutMode']).toBe('organic');
    expect(out.groups[groupId]?.['layoutMode']).toBe('organic');
    expect(importDoc(JSON.stringify(v7)).ok).toBe(true);
    // Other modes, and the input, are left alone.
    expect(v7.zone['lastMode']).toBe('salon');
  });

  it('opens a version 7 wall with its look, and round-trips a v8 wall', () => {
    const doc = createSampleDoc();
    expect(importDoc(JSON.stringify(asV7(doc)))).toEqual({ ok: true, doc: { ...doc, setup: 'done' } });
    expect(importDoc(exportDoc(doc))).toEqual({ ok: true, doc });
  });
});
