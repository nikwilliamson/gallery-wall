import 'fake-indexeddb/auto';
import { createStore, set } from 'idb-keyval';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc } from '../doc/defaults';
import { newDocId, newItemId } from '../doc/ids';
import { createSampleDoc } from '../doc/testing';
import type { WallDoc } from '../doc/types';
import { createIdbRepository, UNREADABLE_NAME } from './idbRepository';
import { createMemoryRepository } from './memoryRepository';
import { DocLoadError, type DocRepository } from './repository';

const docId = (raw: string) => newDocId(() => raw);

function wall(id: string, name: string, updatedAt: string): WallDoc {
  return createEmptyDoc({ id: docId(id), name, now: updatedAt });
}

let dbCount = 0;
/** Each test gets its own database, so nothing leaks between them. */
const freshDbName = (): string => `salon-test-${++dbCount}`;

const implementations: Array<[string, () => DocRepository]> = [
  ['memory', () => createMemoryRepository()],
  ['idb', () => createIdbRepository({ dbName: freshDbName() })],
];

describe.each(implementations)('%s repository', (_name, create) => {
  it('starts empty', async () => {
    const repo = create();
    expect(await repo.list()).toEqual([]);
    expect(await repo.load(docId('missing'))).toBeNull();
  });

  it('saves and loads a deep-equal copy', async () => {
    const repo = create();
    const doc = createSampleDoc();
    await repo.save(doc);

    const loaded = await repo.load(doc.id);
    expect(loaded).toEqual(doc);
    expect(loaded).not.toBe(doc);
  });

  it('save overwrites the record with the same id', async () => {
    const repo = create();
    await repo.save(wall('a', 'First', '2026-12-01T10:00:00.000Z'));
    await repo.save(wall('a', 'Second', '2026-12-01T11:00:00.000Z'));

    expect(await repo.list()).toEqual([
      { id: 'a', name: 'Second', updatedAt: '2026-12-01T11:00:00.000Z' },
    ]);
    expect((await repo.load(docId('a')))?.name).toBe('Second');
  });

  it('lists summaries, most recently updated first', async () => {
    const repo = create();
    await repo.save(wall('a', 'Oldest', '2026-12-01T10:00:00.000Z'));
    await repo.save(wall('b', 'Newest', '2026-12-03T10:00:00.000Z'));
    await repo.save(wall('c', 'Middle', '2026-12-02T10:00:00.000Z'));

    expect(await repo.list()).toEqual([
      { id: 'b', name: 'Newest', updatedAt: '2026-12-03T10:00:00.000Z' },
      { id: 'c', name: 'Middle', updatedAt: '2026-12-02T10:00:00.000Z' },
      { id: 'a', name: 'Oldest', updatedAt: '2026-12-01T10:00:00.000Z' },
    ]);
  });

  it('removes a record, and removing a missing one is fine', async () => {
    const repo = create();
    await repo.save(wall('a', 'Keep', '2026-12-01T10:00:00.000Z'));
    await repo.save(wall('b', 'Drop', '2026-12-01T11:00:00.000Z'));

    await repo.remove(docId('b'));
    await repo.remove(docId('never-existed'));

    expect((await repo.list()).map((s) => s.id)).toEqual(['a']);
    expect(await repo.load(docId('b'))).toBeNull();
  });

  it('is not affected by later changes to an object it was given', async () => {
    const repo = create();
    const doc = wall('a', 'Before', '2026-12-01T10:00:00.000Z');
    await repo.save(doc);
    doc.name = 'After';
    expect((await repo.load(doc.id))?.name).toBe('Before');
  });
});

describe('idb repository', () => {
  it('keeps data across repository instances on the same database', async () => {
    const dbName = freshDbName();
    const doc = createSampleDoc();
    await createIdbRepository({ dbName }).save(doc);
    expect(await createIdbRepository({ dbName }).load(doc.id)).toEqual(doc);
  });

  it('rejects when a stored record fails validation, naming the problems', async () => {
    const dbName = freshDbName();
    const repo = createIdbRepository({ dbName });
    const good = createSampleDoc();
    const frame = good.items[newItemId(() => 'item1')];
    const canvas = good.items[newItemId(() => 'item2')];
    if (frame === undefined || canvas === undefined) throw new Error('sample doc changed');
    const corrupted: unknown = {
      ...good,
      items: {
        ...good.items,
        item1: { ...frame, rect: { ...frame.rect, x: 12.5 } },
        item2: { ...canvas, type: 'poster' },
      },
    };
    await set(good.id, corrupted, createStore(dbName, 'docs'));

    const failure: unknown = await repo.load(good.id).then(
      () => null,
      (e: unknown) => e,
    );
    expect(failure).toBeInstanceOf(DocLoadError);
    if (!(failure instanceof DocLoadError)) return;
    expect(failure.id).toBe(good.id);
    expect(failure.errors).toHaveLength(2);
    expect(failure.message).toMatch(/^The saved wall "doc1" could not be opened: /);
    expect(failure.message).toContain('items.item1.rect.x: expected a whole number of sixteenths');
    expect(failure.message).toContain('items.item2.type: unknown item type "poster"');
  });

  it('opens a stored version 3 wall as the current version, with nothing else changed', async () => {
    const dbName = freshDbName();
    const repo = createIdbRepository({ dbName });
    const raw = createStore(dbName, 'docs');
    const doc = createSampleDoc();
    await set('old', { ...structuredClone(doc), id: 'old', schemaVersion: 3 }, raw);
    expect(await repo.load(docId('old'))).toEqual({ ...doc, id: 'old', schemaVersion: 10, setup: 'done' });
  });

  it('rejects a record from a newer version, or one that is not a doc at all', async () => {
    const dbName = freshDbName();
    const repo = createIdbRepository({ dbName });
    const raw = createStore(dbName, 'docs');
    await set('future', { ...createSampleDoc(), schemaVersion: 99 }, raw);
    await set('junk', 'not a doc', raw);

    await expect(repo.load(docId('future'))).rejects.toThrow(/newer version of Salon/);
    await expect(repo.load(docId('junk'))).rejects.toThrow(/could not be opened: This is not a Salon wall/);
  });

  it('still lists a damaged record, so it can be seen and removed', async () => {
    const dbName = freshDbName();
    const repo = createIdbRepository({ dbName });
    const raw = createStore(dbName, 'docs');
    await repo.save(wall('ok', 'Fine', '2026-12-01T10:00:00.000Z'));
    await set('junk', 42, raw);
    await set('half', { name: 'Half a wall', updatedAt: '2026-12-02T10:00:00.000Z' }, raw);

    expect(await repo.list()).toEqual([
      { id: 'half', name: 'Half a wall', updatedAt: '2026-12-02T10:00:00.000Z' },
      { id: 'ok', name: 'Fine', updatedAt: '2026-12-01T10:00:00.000Z' },
      { id: 'junk', name: UNREADABLE_NAME, updatedAt: '' },
    ]);

    await repo.remove(docId('junk'));
    expect((await repo.list()).map((s) => s.id)).toEqual(['half', 'ok']);
  });
});
