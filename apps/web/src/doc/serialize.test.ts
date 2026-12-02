import type { DoorStyle } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc } from './defaults';
import { createMigrator, CURRENT_SCHEMA_VERSION, migrate, MigrationError, type MigrationStep } from './migrations';
import { exportDoc, importDoc, readDoc } from './serialize';
import { createSampleDoc } from './testing';
import type { FixtureId, WallDoc } from './types';

/** A made-up version 0 that called the wall's name `title`. */
const v0ToV1: MigrationStep = {
  from: 0,
  migrate: ({ title, ...rest }) => ({ ...rest, name: title }),
};
const migrateFromV0 = createMigrator([v0ToV1], 1);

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
    ];
    const run = createMigrator(steps, 3);
    expect(run({ schemaVersion: 0 })).toEqual({ schemaVersion: 3, trail: ['0→1', '1→2', '2→3'] });
    expect(run({ schemaVersion: 2, trail: [] })).toEqual({ schemaVersion: 3, trail: ['2→3'] });
    expect(run({ schemaVersion: 3, trail: [] })).toEqual({ schemaVersion: 3, trail: [] });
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
    const future = { ...createSampleDoc(), schemaVersion: 3 };
    const result = importDoc(JSON.stringify(future));
    expect(result).toEqual({
      ok: false,
      errors: ['This wall was saved by a newer version of Salon (schemaVersion 3; this version reads up to 2)'],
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
    const { name, ...rest } = createSampleDoc();
    const v0 = { ...rest, schemaVersion: 0, title: name };

    // Without the step, version 0 can't be opened; with it, the doc comes back whole.
    expect(importDoc(JSON.stringify(v0)).ok).toBe(false);
    // The made-up 0 → 1 step, then the real steps from 1 on.
    expect(importDoc(JSON.stringify(v0), { migrate: (raw) => migrate(migrateFromV0(raw)) })).toEqual({
      ok: true,
      doc: createSampleDoc(),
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
  const asV1 = (doc: WallDoc): Record<string, unknown> => ({ ...structuredClone(doc), schemaVersion: 1 });

  it('is the current version, and what a new wall and an export say', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(2);
    expect(createSampleDoc().schemaVersion).toBe(2);
    expect(JSON.parse(exportDoc(createSampleDoc()))).toMatchObject({ schemaVersion: 2 });
  });

  it('opens a version 1 wall that has none of the fields added since, changing only the version', () => {
    const doc = createSampleDoc();
    const v1 = asV1(doc);
    expect(JSON.stringify(v1)).not.toMatch(/positionRefs|"style"|"owned"/);
    expect(readDoc(v1)).toEqual({ ok: true, doc });
    expect(importDoc(JSON.stringify(v1))).toEqual({ ok: true, doc });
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
    expect(result.doc).toEqual({ ...v1, schemaVersion: 2 });
    // Saved again, it is a version 2 wall.
    expect(JSON.parse(exportDoc(result.doc))).toMatchObject({ schemaVersion: 2, positionRefs: { [itemId]: { x: 'right', y: 'ceiling' } } });
  });

  it('does not change the object it was given', () => {
    const v1 = Object.freeze(asV1(createSampleDoc()));
    expect(migrate(v1)).toMatchObject({ schemaVersion: 2 });
    expect(v1['schemaVersion']).toBe(1);
  });

  it('says a version 3 wall is from a newer Salon, not that it is damaged', () => {
    const result = readDoc({ ...createSampleDoc(), schemaVersion: 3, somethingNew: true });
    expect(result).toEqual({
      ok: false,
      errors: ['This wall was saved by a newer version of Salon (schemaVersion 3; this version reads up to 2)'],
    });
  });
});
