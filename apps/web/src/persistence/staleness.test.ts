import 'fake-indexeddb/auto';
import { createStore, get, set } from 'idb-keyval';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc } from '../doc/defaults';
import { newDocId } from '../doc/ids';
import { exportDoc } from '../doc/serialize';
import { createSampleDoc } from '../doc/testing';
import type { WallDoc } from '../doc/types';
import { createIdbRepository, STAMP_KEY, stampOf } from './idbRepository';
import { createMemoryRepository } from './memoryRepository';
import { mayWrite, newSessionId, StaleDocError, UNSTAMPED, type DocRepository } from './repository';

const docId = (raw: string) => newDocId(() => raw);
const wall = (id: string, name: string): WallDoc => createEmptyDoc({ id: docId(id), name, now: '2026-12-01T10:00:00.000Z' });
const renamed = (doc: WallDoc, name: string): WallDoc => ({ ...doc, name });

let dbCount = 0;

/** Two tabs (sessions) over the same, empty, storage. */
const pairs: Array<[string, () => [DocRepository, DocRepository]]> = [
  [
    'memory',
    () => {
      const a = createMemoryRepository();
      return [a, a.openTab()];
    },
  ],
  [
    'idb',
    () => {
      const dbName = `salon-stale-${++dbCount}`;
      return [createIdbRepository({ dbName }), createIdbRepository({ dbName })];
    },
  ],
];

const refused = async (save: Promise<void>): Promise<StaleDocError> => {
  const e: unknown = await save.then(
    () => null,
    (err: unknown) => err,
  );
  if (!(e instanceof StaleDocError)) throw new Error(`expected a StaleDocError, got ${String(e)}`);
  return e;
};

describe.each(pairs)('two tabs on one wall: %s repository', (_name, open) => {
  it('gives each tab a session of its own', () => {
    const [a, b] = open();
    expect(a.session).not.toBe(b.session);
    expect(a.session.length).toBeGreaterThan(0);
  });

  it('counts revisions as one tab saves', async () => {
    const [a] = open();
    const doc = wall('w', 'Hall');
    expect(a.revOf(doc.id)).toBeNull();
    await a.save(doc);
    expect(a.revOf(doc.id)).toBe(1);
    await a.save(renamed(doc, 'Hall 2'));
    await a.save(renamed(doc, 'Hall 3'));
    expect(a.revOf(doc.id)).toBe(3);
    expect((await a.load(doc.id))?.name).toBe('Hall 3');
  });

  it('refuses a stale tab’s save and leaves the other tab’s work alone (the B2 scenario)', async () => {
    const [a, b] = open();
    const doc = wall('w', 'Hall');
    await a.save(doc);
    // Tab B opens the wall, then tab A carries on and saves three more times.
    const inB = await b.load(doc.id);
    if (inB === null) throw new Error('not saved');
    await a.save(renamed(doc, 'One frame'));
    await a.save(renamed(doc, 'Two frames'));
    await a.save(renamed(doc, 'Three frames'));

    // Tab B nudges one piece of its old copy: refused, nothing written.
    const error = await refused(b.save(renamed(inB, 'Stale nudge')));
    expect(error.id).toBe(doc.id);
    expect(error.stored).toEqual({ rev: 4, by: a.session });
    expect(error.message).toContain('changed in another tab');
    expect((await a.load(doc.id))?.name).toBe('Three frames');
    // And it stays refused: B has still not seen the stored revision.
    await refused(b.save(renamed(inB, 'Stale nudge 2')));
    // Tab A is not disturbed.
    await a.save(renamed(doc, 'Four frames'));
    expect(a.revOf(doc.id)).toBe(5);
  });

  it('works the same in the other direction', async () => {
    const [a, b] = open();
    const doc = wall('w', 'Hall');
    await a.save(doc);
    const inB = await b.load(doc.id);
    if (inB === null) throw new Error('not saved');
    await b.save(renamed(inB, 'B was here'));

    await refused(a.save(renamed(doc, 'A, stale')));
    expect((await b.load(doc.id))?.name).toBe('B was here');
  });

  it('“Reload”: loading again makes the tab current', async () => {
    const [a, b] = open();
    const doc = wall('w', 'Hall');
    await a.save(doc);
    await b.load(doc.id);
    await a.save(renamed(doc, 'Newer'));
    await refused(b.save(renamed(doc, 'Stale')));

    const latest = await b.load(doc.id);
    expect(latest?.name).toBe('Newer');
    if (latest === null) return;
    await b.save(renamed(latest, 'B on top of newer'));
    expect((await a.load(doc.id))?.name).toBe('B on top of newer');
  });

  it('“Keep my version”: overwrite writes anyway, and then the other tab is the stale one', async () => {
    const [a, b] = open();
    const doc = wall('w', 'Hall');
    await a.save(doc);
    const inB = await b.load(doc.id);
    if (inB === null) throw new Error('not saved');
    await a.save(renamed(doc, 'A newer'));
    await refused(b.save(renamed(inB, 'B stale')));

    await b.save(renamed(inB, 'B kept'), { overwrite: true });
    expect((await b.load(doc.id))?.name).toBe('B kept');
    expect(b.revOf(doc.id)).toBe(3);
    // B saves normally from here on.
    await b.save(renamed(inB, 'B again'));
    // A did not see that revision.
    await refused(a.save(renamed(doc, 'A, now stale')));
    expect((await a.load(doc.id))?.name).toBe('B again');
  });

  it('refuses to bring back a wall another tab deleted, and to write over one another tab created', async () => {
    const [a, b] = open();
    const doc = wall('w', 'Hall');
    await a.save(doc);
    await b.load(doc.id);
    await b.remove(doc.id);

    const error = await refused(a.save(renamed(doc, 'Back from the dead')));
    expect(error.stored).toBeNull();
    expect(await b.load(doc.id)).toBeNull();

    // A wall this tab has never loaded, already stored by the other: not ours to overwrite.
    const other = wall('x', 'Made in B');
    await b.save(other);
    await refused(a.save(renamed(other, 'Clobbered')));
    expect((await b.load(other.id))?.name).toBe('Made in B');
  });

  it('a tab can delete a wall and make it again', async () => {
    const [a] = open();
    const doc = wall('w', 'Hall');
    await a.save(doc);
    await a.remove(doc.id);
    expect(a.revOf(doc.id)).toBeNull();
    await a.save(doc);
    expect(a.revOf(doc.id)).toBe(1);
  });

  it('`when` replaces the check and sees what is stored', async () => {
    const [a, b] = open();
    const doc = wall('w', 'Hall');
    const seen: unknown[] = [];
    await b.save(doc, { when: (stored) => (seen.push(stored), stored === null) });
    await a.save(renamed(doc, 'By A'), { when: (stored) => (seen.push(stored), stored?.by === b.session) });
    await refused(b.save(renamed(doc, 'No'), { when: (stored) => (seen.push(stored), false) }));
    expect(seen).toEqual([null, { rev: 1, by: b.session }, { rev: 2, by: a.session }]);
    expect((await a.load(doc.id))?.name).toBe('By A');
  });
});

describe('idb repository: the stamp beside the doc', () => {
  it('is stored in the record, and is not in the loaded doc or its export', async () => {
    const dbName = `salon-stale-${++dbCount}`;
    const repo = createIdbRepository({ dbName, session: 'tab-1' });
    const doc = createSampleDoc();
    await repo.save(doc);
    await repo.save(doc);

    const record: unknown = await get(doc.id, createStore(dbName, 'docs'));
    expect(record).toMatchObject({ [STAMP_KEY]: { rev: 2, by: 'tab-1' }, name: doc.name });

    const loaded = await repo.load(doc.id);
    expect(loaded).toEqual(doc);
    expect(loaded === null ? [] : Object.keys(loaded)).not.toContain(STAMP_KEY);
    expect(loaded === null ? '' : exportDoc(loaded)).not.toContain('$salon');
    expect(exportDoc(doc)).toBe(loaded === null ? '' : exportDoc(loaded));
  });

  it('opens a record saved before stamps existed, and stamps it on its first save', async () => {
    const dbName = `salon-stale-${++dbCount}`;
    const doc = createSampleDoc();
    await set(doc.id, doc, createStore(dbName, 'docs'));

    const a = createIdbRepository({ dbName });
    const b = createIdbRepository({ dbName });
    const inA = await a.load(doc.id);
    const inB = await b.load(doc.id);
    expect(inA).toEqual(doc);
    expect(a.revOf(doc.id)).toBe(0);
    if (inA === null || inB === null) throw new Error('not loaded');

    await a.save(renamed(inA, 'First stamped save'));
    expect(a.revOf(doc.id)).toBe(1);
    // The other tab, which also loaded the unstamped record, is stale now.
    await refused(b.save(renamed(inB, 'Stale')));
  });

  it('reads a missing, old or mangled stamp', () => {
    expect(stampOf(undefined)).toBeNull();
    expect(stampOf({ name: 'x' })).toBe(UNSTAMPED);
    expect(stampOf('junk')).toBe(UNSTAMPED);
    expect(stampOf({ [STAMP_KEY]: { rev: '3', by: 'x' } })).toBe(UNSTAMPED);
    expect(stampOf({ [STAMP_KEY]: { rev: 3, by: 'x', extra: 1 } })).toEqual({ rev: 3, by: 'x' });
  });

  it('two tabs saving at the same moment: exactly one wins', async () => {
    const dbName = `salon-stale-${++dbCount}`;
    const a = createIdbRepository({ dbName });
    const b = createIdbRepository({ dbName });
    const doc = wall('w', 'Hall');
    await a.save(doc);
    await b.load(doc.id);

    const results = await Promise.allSettled([a.save(renamed(doc, 'A')), b.save(renamed(doc, 'B'))]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    const winner = results[0]?.status === 'fulfilled' ? 'A' : 'B';
    expect((await createIdbRepository({ dbName }).load(doc.id))?.name).toBe(winner);
  });

  it('still reports a damaged record as damaged, stamp or no stamp', async () => {
    const dbName = `salon-stale-${++dbCount}`;
    await set('bad', { ...createSampleDoc(), wall: 'none', [STAMP_KEY]: { rev: 2, by: 'x' } }, createStore(dbName, 'docs'));
    await expect(createIdbRepository({ dbName }).load(docId('bad'))).rejects.toThrow(/could not be opened/);
  });
});

describe('mayWrite and session ids', () => {
  it('follows the rule', () => {
    expect(mayWrite(undefined, null)).toBe(true);
    expect(mayWrite(3, null)).toBe(false);
    expect(mayWrite(3, { rev: 3, by: 'x' })).toBe(true);
    expect(mayWrite(3, { rev: 4, by: 'x' })).toBe(false);
    expect(mayWrite(undefined, { rev: 1, by: 'x' })).toBe(false);
  });

  it('makes ids that do not repeat', () => {
    const ids = new Set(Array.from({ length: 200 }, newSessionId));
    expect(ids.size).toBe(200);
  });
});
