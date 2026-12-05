import { inches } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc } from '../doc/defaults';
import { newDocId } from '../doc/ids';
import { createSampleDoc } from '../doc/testing';
import type { WallDoc } from '../doc/types';
import { createMemoryRepository, type MemoryRepository } from './memoryRepository';
import {
  createPendingStore,
  holdTabLock,
  PENDING_PREFIX,
  pendingApplies,
  pendingKey,
  recoverPending,
  tabIsAlive,
  tabLockName,
  type PendingCopy,
  type PendingStorage,
  type TabLocks,
} from './pending';
import type { DocRepository } from './repository';

const docId = (raw: string) => newDocId(() => raw);
const wall = (id: string, name: string): WallDoc => createEmptyDoc({ id: docId(id), name, now: '2026-12-01T10:00:00.000Z' });
const renamed = (doc: WallDoc, name: string): WallDoc => ({ ...doc, name });

/** A localStorage stand-in that can be told to refuse writes. */
function memoryStorage(): PendingStorage & { map: Map<string, string>; refuse: boolean } {
  const map = new Map<string, string>();
  const storage = {
    map,
    refuse: false,
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (storage.refuse) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      map.set(k, v);
    },
    removeItem: (k: string) => void map.delete(k),
  };
  return storage;
}

const dead = { isAlive: async () => false };
const copyOf = (storage: { map: Map<string, string> }, key: string): PendingCopy => JSON.parse(storage.map.get(key) ?? 'null') as PendingCopy;

describe('the pending store', () => {
  it('writes the doc under the wall and session, replacing the copy before it', () => {
    const storage = memoryStorage();
    const pending = createPendingStore(storage, 'tab-1', { now: () => 1234 });
    const doc = wall('a', 'Hall');
    expect(pending.write(doc, 3)).toBe(true);
    expect(pending.write(renamed(doc, 'Hall 2'), 3)).toBe(true);

    expect([...storage.map.keys()]).toEqual([`${PENDING_PREFIX}a:tab-1`]);
    expect(copyOf(storage, pendingKey('a', 'tab-1'))).toEqual({ v: 1, id: 'a', session: 'tab-1', baseRev: 3, at: 1234, doc: renamed(doc, 'Hall 2') });
  });

  it('keeps one copy per wall', () => {
    const storage = memoryStorage();
    const pending = createPendingStore(storage, 'tab-1');
    pending.write(wall('a', 'A'), 1);
    pending.write(wall('b', 'B'), null);
    expect(storage.map.size).toBe(2);
    pending.clear(docId('a'));
    expect([...storage.map.keys()]).toEqual([pendingKey('b', 'tab-1')]);
  });

  it('drops the copy when that very doc has landed, and not when a later one is waiting', () => {
    const storage = memoryStorage();
    const pending = createPendingStore(storage, 'tab-1');
    const first = wall('a', 'First');
    const second = renamed(first, 'Second');
    pending.write(first, 1);
    pending.write(second, 1);
    pending.landed(first);
    expect(copyOf(storage, pendingKey('a', 'tab-1')).doc).toEqual(second);
    pending.landed(second);
    expect(storage.map.size).toBe(0);
  });

  it('on a quota error says so and leaves no older copy to be mistaken for the latest', () => {
    const storage = memoryStorage();
    const pending = createPendingStore(storage, 'tab-1');
    const doc = wall('a', 'Fits');
    expect(pending.write(doc, 1)).toBe(true);
    storage.refuse = true;
    expect(pending.write(renamed(doc, 'Does not fit'), 1)).toBe(false);
    expect(storage.map.size).toBe(0);
    // Landing the old doc later is harmless.
    pending.landed(doc);
    storage.refuse = false;
    expect(pending.write(renamed(doc, 'Fits again'), 1)).toBe(true);
  });

  it('skips a doc over the size threshold, removing the copy before it', () => {
    const storage = memoryStorage();
    const doc = wall('a', 'Small');
    const pending = createPendingStore(storage, 'tab-1', { maxChars: JSON.stringify(doc).length + 200 });
    expect(pending.write(doc, 1)).toBe(true);
    expect(pending.write(renamed(doc, 'x'.repeat(400)), 1)).toBe(false);
    expect(storage.map.size).toBe(0);
  });

  it('does nothing without storage, or with storage that throws on everything', () => {
    expect(createPendingStore(null, 'tab-1').write(wall('a', 'A'), 1)).toBe(false);
    const hostile: PendingStorage = {
      length: 0,
      key: () => null,
      getItem: () => {
        throw new Error('no');
      },
      setItem: () => {
        throw new Error('no');
      },
      removeItem: () => {
        throw new Error('no');
      },
    };
    const pending = createPendingStore(hostile, 'tab-1');
    expect(pending.write(wall('a', 'A'), 1)).toBe(false);
    expect(() => pending.clear(docId('a'))).not.toThrow();
  });

  it('is cheap for a wall at the schema’s limit of 500 pieces', () => {
    const doc = createSampleDoc();
    const template = Object.values(doc.items)[0];
    if (template === undefined) throw new Error('sample doc changed');
    for (let i = 0; i < 500; i++) (doc.items as Record<string, unknown>)[`piece${i}`] = { ...template, id: `piece${i}` };
    const storage = memoryStorage();
    const pending = createPendingStore(storage, 'tab-1');
    const started = performance.now();
    for (let n = 0; n < 20; n++) expect(pending.write(doc, 1)).toBe(true);
    const each = (performance.now() - started) / 20;
    const chars = [...storage.map.values()][0]?.length ?? 0;
    // Well inside the threshold, and far from a frame's worth of time. (Measured: about 0.3 ms and 170 KB.)
    expect(chars).toBeLessThan(500_000);
    expect(each).toBeLessThan(25);
  });
});

/** Tab 1 has `Hall` saved (rev 1) and an edit to it in a pending copy; the page then went away. Tab 2 is the next page load. */
function scene(): { tab1: MemoryRepository; tab2: MemoryRepository; storage: ReturnType<typeof memoryStorage>; doc: WallDoc; edited: WallDoc } {
  const doc = wall('a', 'Hall');
  const tab1 = createMemoryRepository([doc]);
  const storage = memoryStorage();
  const edited = renamed(doc, 'Hall, edited');
  createPendingStore(storage, tab1.session, { now: () => 1000 }).write(edited, tab1.revOf(doc.id));
  return { tab1, tab2: tab1.openTab(), storage, doc, edited };
}

describe('recoverPending', () => {
  it('writes a copy that is newer than the stored wall, and removes it', async () => {
    const { tab2, storage, doc, edited } = scene();
    const result = await recoverPending(tab2, storage, dead);
    expect(result).toEqual({ recovered: [doc.id], discarded: 0, left: 0, unsaved: [] });
    expect(await tab2.load(doc.id)).toEqual(edited);
    expect(storage.map.size).toBe(0);
    // It is an ordinary saved wall now: the tab that recovered it can go on saving it.
    await tab2.save(renamed(edited, 'And again'));
  });

  it('writes a copy whose own tab’s save landed but which was never cleared (same session wrote last)', async () => {
    const { tab1, tab2, storage, doc, edited } = scene();
    // The first edit's save landed (rev 2); a second edit only reached the copy, still marked as based on rev 1.
    await tab1.save(renamed(doc, 'Hall, first edit'));
    const result = await recoverPending(tab2, storage, dead);
    expect(result.recovered).toEqual([doc.id]);
    expect(await tab2.load(doc.id)).toEqual(edited);
  });

  it('drops a copy that is older than the stored wall: another tab has saved since', async () => {
    const { tab1, tab2, storage, doc } = scene();
    const other = tab1.openTab();
    const seen = await other.load(doc.id);
    if (seen === null) throw new Error('not saved');
    await other.save(renamed(seen, 'Changed in another tab'));

    const result = await recoverPending(tab2, storage, dead);
    expect(result).toEqual({ recovered: [], discarded: 1, left: 0, unsaved: [] });
    expect((await tab2.load(doc.id))?.name).toBe('Changed in another tab');
    expect(storage.map.size).toBe(0);
  });

  it('drops a corrupt copy: not JSON, not a copy, or not a valid wall', async () => {
    const { tab2, storage, doc } = scene();
    storage.map.clear();
    const good: PendingCopy = { v: 1, id: 'a', session: 's', baseRev: 1, at: 5, doc };
    storage.map.set(pendingKey('a', 's1'), '{"v":1,"id":"a", truncated');
    storage.map.set(pendingKey('a', 's2'), JSON.stringify({ ...good, session: 's2', v: 2 }));
    storage.map.set(pendingKey('a', 's3'), JSON.stringify({ ...good, session: 's3', doc: { ...doc, wall: { width: 'wide' } } }));
    storage.map.set(pendingKey('a', 's4'), JSON.stringify({ ...good, session: 's4', doc: { ...doc, id: 'someone-else' } }));
    storage.map.set(pendingKey('a', 's5'), JSON.stringify({ ...good, session: 'not-the-key' }));
    storage.map.set(pendingKey('a', 's6'), JSON.stringify({ ...good, session: 's6', baseRev: 'one' }));
    storage.map.set(pendingKey('a', 's7'), 'null');
    storage.map.set('unrelated', 'left alone');

    const result = await recoverPending(tab2, storage, dead);
    expect(result).toEqual({ recovered: [], discarded: 7, left: 0, unsaved: [] });
    expect([...storage.map.keys()]).toEqual(['unrelated']);
    expect((await tab2.load(doc.id))?.name).toBe('Hall');
  });

  it('recovers a copy for a wall other than the one that would open, without touching the others', async () => {
    const a = wall('a', 'Hall');
    const b = wall('b', 'Stairs');
    const tab1 = createMemoryRepository([a, b]);
    const storage = memoryStorage();
    createPendingStore(storage, tab1.session).write(renamed(b, 'Stairs, edited'), tab1.revOf(b.id));
    const tab2 = tab1.openTab();

    const result = await recoverPending(tab2, storage, dead);
    expect(result.recovered).toEqual([b.id]);
    expect((await tab2.load(a.id))?.name).toBe('Hall');
    expect((await tab2.load(b.id))?.name).toBe('Stairs, edited');
  });

  it('drops a copy for a wall that has been deleted, and writes one for a wall that was never stored', async () => {
    const { tab1, tab2, storage, doc } = scene();
    await tab1.remove(doc.id);
    const fresh = wall('new', 'Never stored');
    createPendingStore(storage, 'tab-x').write(fresh, null);

    const result = await recoverPending(tab2, storage, dead);
    expect(result).toMatchObject({ recovered: [fresh.id], discarded: 1 });
    expect(await tab2.load(doc.id)).toBeNull();
    expect(await tab2.load(fresh.id)).toEqual(fresh);
  });

  it('of two tabs’ copies made on the same revision, keeps the later edit', async () => {
    const { tab2, storage, doc } = scene();
    createPendingStore(storage, 'tab-later', { now: () => 2000 }).write(renamed(doc, 'The later edit'), 1);
    const result = await recoverPending(tab2, storage, dead);
    expect(result).toMatchObject({ recovered: [doc.id], discarded: 1 });
    expect((await tab2.load(doc.id))?.name).toBe('The later edit');
    expect(storage.map.size).toBe(0);
  });

  // The 7 → 8 step reads the look from the wall's minimum gap (2") and its last mode (none).
  const migratedLook = { styleId: null, layout: 'mixed', size: 'larger', density: 'packed', gap: inches(2) } as const;

  it('migrates a copy written by an older version', async () => {
    const { tab2, storage, doc, edited } = scene();
    const key = [...storage.map.keys()][0] ?? '';
    const copy = copyOf(storage, key);
    storage.map.set(key, JSON.stringify({ ...copy, doc: { ...edited, schemaVersion: 1 } }));
    await recoverPending(tab2, storage, dead);
    // Version 2 → 3 gives the wall a ceiling margin equal to its own edge margin.
    expect(await tab2.load(doc.id)).toEqual({ ...edited, setup: 'done', look: migratedLook, constraints: { ...edited.constraints, ceilingMargin: edited.constraints.edgeMargin } });
  });

  it('migrates a version 2 copy (no areas, no ceiling margin) through migrate + parse', async () => {
    const { tab2, storage, doc, edited } = scene();
    const key = [...storage.map.keys()][0] ?? '';
    const copy = copyOf(storage, key);
    // As version 2 wrote it: no areas, no area order, no ceiling margin.
    const v2: Record<string, unknown> = { ...edited, schemaVersion: 2, constraints: { ...edited.constraints } };
    delete v2['areas'];
    delete v2['areaOrder'];
    delete (v2['constraints'] as Record<string, unknown>)['ceilingMargin'];
    storage.map.set(key, JSON.stringify({ ...copy, doc: v2 }));
    const result = await recoverPending(tab2, storage, dead);
    expect(result.recovered).toEqual([doc.id]);
    expect(await tab2.load(doc.id)).toEqual({ ...edited, setup: 'done', look: migratedLook, areas: {}, areaOrder: [], constraints: { ...edited.constraints, ceilingMargin: edited.constraints.edgeMargin } });
  });

  it('recovers a version 3 copy with areas and its own ceiling margin as it is', async () => {
    const { tab2, storage, doc, edited } = scene();
    const key = [...storage.map.keys()][0] ?? '';
    const copy = copyOf(storage, key);
    const sample = createSampleDoc();
    const withAreas: WallDoc = { ...edited, areas: sample.areas, areaOrder: sample.areaOrder, constraints: { ...edited.constraints, ceilingMargin: 96 as WallDoc['constraints']['ceilingMargin'] } };
    expect(withAreas.areaOrder.length).toBeGreaterThan(0);
    storage.map.set(key, JSON.stringify({ ...copy, doc: withAreas }));
    expect((await recoverPending(tab2, storage, dead)).recovered).toEqual([doc.id]);
    expect(await tab2.load(doc.id)).toEqual(withAreas);
  });

  it('leaves a copy alone while the tab that wrote it is open', async () => {
    const { tab1, tab2, storage, doc } = scene();
    const waits: number[] = [];
    const result = await recoverPending(tab2, storage, {
      isAlive: async (session) => session === tab1.session,
      attempts: 3,
      pollMs: 100,
      wait: async (ms) => void waits.push(ms),
    });
    expect(result).toEqual({ recovered: [], discarded: 0, left: 1, unsaved: [] });
    expect(waits).toEqual([100, 100, 100]);
    expect(storage.map.size).toBe(1);
    expect((await tab2.load(doc.id))?.name).toBe('Hall');
  });

  it('recovers once the tab that wrote it turns out to be gone (a reload: its lock is released a moment later)', async () => {
    const { tab2, storage, doc, edited } = scene();
    let asked = 0;
    const result = await recoverPending(tab2, storage, { isAlive: async () => ++asked < 3, wait: async () => undefined });
    expect(result.recovered).toEqual([doc.id]);
    expect(await tab2.load(doc.id)).toEqual(edited);
  });

  it('leaves it to the other tab when that tab saves and removes the copy while we wait', async () => {
    const { tab2, storage } = scene();
    const result = await recoverPending(tab2, storage, { isAlive: async () => true, wait: async () => void storage.map.clear() });
    expect(result).toEqual({ recovered: [], discarded: 0, left: 1, unsaved: [] });
  });

  it('without Web Locks, waits out the grace period and then recovers', async () => {
    const { tab2, storage, doc } = scene();
    let clock = 1200;
    const result = await recoverPending(tab2, storage, { now: () => clock, graceMs: 1500, wait: async (ms) => void (clock += ms) });
    expect(result.recovered).toEqual([doc.id]);
    // Written at 1000: it was 1500 ms old, and so nobody's, at 2500.
    expect(clock).toBe(2500);
  });

  it('keeps the copy and hands the doc back when the repository cannot store it', async () => {
    const { tab2, storage, edited } = scene();
    const broken: DocRepository = { ...tab2, save: async () => Promise.reject(new Error('disk full')) };
    const result = await recoverPending(broken, storage, dead);
    expect(result).toEqual({ recovered: [], discarded: 0, left: 0, unsaved: [edited] });
    expect(storage.map.size).toBe(1);
  });

  it('never rejects: no storage, or storage that throws', async () => {
    const { tab2 } = scene();
    expect(await recoverPending(tab2, null)).toEqual({ recovered: [], discarded: 0, left: 0, unsaved: [] });
    const hostile: PendingStorage = {
      get length(): number {
        throw new Error('blocked');
      },
      key: () => null,
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
    };
    expect(await recoverPending(tab2, hostile)).toEqual({ recovered: [], discarded: 0, left: 0, unsaved: [] });
  });
});

describe('pendingApplies', () => {
  it('follows the rule', () => {
    const copy = { baseRev: 4, session: 's' };
    expect(pendingApplies(copy, { rev: 4, by: 'other' })).toBe(true);
    expect(pendingApplies(copy, { rev: 5, by: 's' })).toBe(true);
    expect(pendingApplies(copy, { rev: 5, by: 'other' })).toBe(false);
    expect(pendingApplies(copy, null)).toBe(false);
    expect(pendingApplies({ baseRev: null, session: 's' }, null)).toBe(true);
    // An unstamped record was written by nobody in particular: only the revision can match.
    expect(pendingApplies({ baseRev: 0, session: '' }, { rev: 0, by: '' })).toBe(true);
    expect(pendingApplies({ baseRev: 2, session: '' }, { rev: 0, by: '' })).toBe(false);
  });
});

describe('tab locks', () => {
  it('holds a lock named after the session, and finds it', async () => {
    const held: string[] = [];
    const locks: TabLocks = {
      request: (name) => {
        held.push(name);
        return new Promise(() => undefined);
      },
      query: async () => ({ held: held.map((name) => ({ name })) }),
    };
    holdTabLock(locks, 'tab-1');
    expect(held).toEqual([tabLockName('tab-1')]);
    expect(await tabIsAlive(locks)('tab-1')).toBe(true);
    expect(await tabIsAlive(locks)('tab-2')).toBe(false);
    expect(await tabIsAlive({ ...locks, query: async () => ({}) })('tab-1')).toBe(false);
  });

  it('a lock request that is refused is not an error', async () => {
    const locks: TabLocks = { request: () => Promise.reject(new Error('no')), query: async () => ({}) };
    expect(() => holdTabLock(locks, 'tab-1')).not.toThrow();
    await Promise.resolve();
  });
});
