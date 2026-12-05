import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, createFrame, DEFAULT_DOC_NAME } from '../doc/defaults';
import { newDocId, sequentialIds } from '../doc/ids';
import { exportDoc } from '../doc/serialize';
import { createSampleDoc } from '../doc/testing';
import type { DocId, WallDoc } from '../doc/types';
import { startAutosave } from '../persistence/autosave';
import { createMemoryRepository } from '../persistence/memoryRepository';
import { DocLoadError, type DocRepository } from '../persistence/repository';
import { createDocStore, type DocStore } from '../store/docStore';
import {
  copyName,
  createWallManager,
  duplicateDoc,
  exportFileName,
  exportWall,
  fileBaseName,
  formatChangedAt,
  uniqueName,
  type OpenedHow,
  type WallManager,
} from './walls';

const docId = (raw: string): DocId => newDocId(() => raw);
const wall = (id: string, name: string, updatedAt: string): WallDoc => createEmptyDoc({ id: docId(id), name, now: updatedAt });

const T1 = '2026-11-01T10:00:00.000Z';
const T2 = '2026-11-10T10:00:00.000Z';
const T3 = '2026-11-20T10:00:00.000Z';
const NOW = '2026-12-02T12:00:00.000Z';

interface Rig {
  repo: DocRepository;
  store: DocStore;
  walls: WallManager;
  opened: Array<[string, OpenedHow]>;
  removed: string[];
}

/** A manager over a memory repository holding `saved`, with the first of them open, and real autosave with a timer that never fires by itself. */
function rig(saved: WallDoc[], wrap: (repo: DocRepository) => DocRepository = (r) => r): Rig {
  const repo = wrap(createMemoryRepository(saved));
  const first = saved[0];
  if (first === undefined) throw new Error('the rig needs a wall');
  const store = createDocStore(structuredClone(first), { now: () => NOW });
  const autosave = startAutosave(store, repo, { schedule: () => () => undefined });
  const ids = sequentialIds('new');
  const opened: Rig['opened'] = [];
  const removed: string[] = [];
  const walls = createWallManager({
    repo,
    store,
    flush: autosave.flush,
    now: () => NOW,
    newId: () => newDocId(ids),
    onOpened: (doc, how) => opened.push([doc.id, how]),
    onRemoved: (id) => removed.push(id),
  });
  return { repo, store, walls, opened, removed };
}

/** Like `rig`, but the autosave handle is wired in as the session wires it, and is there to drive. */
function wiredRig(saved: WallDoc[], wrap: (repo: DocRepository) => DocRepository = (r) => r) {
  const inner = createMemoryRepository(saved);
  const repo = wrap(inner);
  const first = saved[0];
  if (first === undefined) throw new Error('the rig needs a wall');
  const store = createDocStore(structuredClone(first), { now: () => NOW });
  const errors: unknown[] = [];
  const autosave = startAutosave(store, repo, { schedule: () => () => undefined, onError: (e) => errors.push(e) });
  const ids = sequentialIds('new');
  const walls = createWallManager({
    repo,
    store,
    flush: autosave.flush,
    adopt: autosave.adopt,
    discard: autosave.discard,
    now: () => NOW,
    newId: () => newDocId(ids),
  });
  return { inner, repo, store, walls, autosave, errors };
}

/** A promise and the function that settles it. */
function gate<T>(): { promise: Promise<T>; open: (value: T) => void } {
  let open: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => (open = resolve));
  return { promise, open };
}

const rename = (store: DocStore, name: string): void => {
  store.getState().commit('Rename wall', (draft) => {
    draft.name = name;
  });
};

const addFrame = (store: DocStore): void => {
  store.getState().commit('Add frame', (draft) => {
    const frame = createFrame(rect(inches(10), inches(40), inches(8), inches(10)));
    draft.items[frame.id] = frame;
    draft.itemOrder.push(frame.id);
  });
};

const summaryNames = async (repo: DocRepository): Promise<string[]> => (await repo.list()).map((s) => s.name);

describe('names', () => {
  it('keeps a free name and numbers a taken one', () => {
    expect(uniqueName('Hall', [])).toBe('Hall');
    expect(uniqueName('Hall', ['Hall'])).toBe('Hall 2');
    expect(uniqueName('Hall', ['Hall', 'Hall 2', 'Hall 3'])).toBe('Hall 4');
  });

  it('names a copy, and a copy of a copy', () => {
    expect(copyName('Hall', ['Hall'])).toBe('Hall copy');
    expect(copyName('Hall', ['Hall', 'Hall copy'])).toBe('Hall copy 2');
    expect(copyName('Hall copy', ['Hall', 'Hall copy'])).toBe('Hall copy 2');
    expect(copyName('Hall copy 2', ['Hall', 'Hall copy', 'Hall copy 2'])).toBe('Hall copy 3');
  });

  it.each([
    ['Living room', 'Living room'],
    ['  Hall / stairs: north?  ', 'Hall stairs north'],
    ['a\\b*c"d<e>f|g', 'a b c d e f g'],
    ['...', 'wall'],
    ['', 'wall'],
    ['tab\there\nnewline', 'tab here newline'],
    ['Wall.', 'Wall'],
    ['Étagère 12′', 'Étagère 12′'],
  ])('makes %j the file stem %j', (name, stem) => {
    expect(fileBaseName(name)).toBe(stem);
  });

  it('keeps a file stem to a sensible length without a trailing space', () => {
    const stem = fileBaseName(`${'word '.repeat(40)}end`);
    expect(stem.length).toBeLessThanOrEqual(80);
    expect(stem).toBe(stem.trim());
  });

  it('names the JSON export after the wall', () => {
    expect(exportFileName('Living room')).toBe('Living room.salon.json');
    expect(exportFileName('a/b')).toBe('a b.salon.json');
    const doc = createSampleDoc();
    expect(exportWall(doc)).toEqual({ fileName: 'Sample wall.salon.json', text: exportDoc(doc) });
  });
});

describe('formatChangedAt', () => {
  const now = new Date(2026, 11, 2, 12, 0, 0);
  const ago = (ms: number): string => new Date(now.getTime() - ms).toISOString();
  const MIN = 60_000;
  const HOUR = 60 * MIN;

  it.each([
    [0, 'just now'],
    [59_000, 'just now'],
    [MIN, '1 min ago'],
    [59 * MIN, '59 min ago'],
    [HOUR, '1 h ago'],
    [23 * HOUR, '23 h ago'],
    [24 * HOUR, 'yesterday'],
    [47 * HOUR, 'yesterday'],
    [48 * HOUR, '2 days ago'],
    [6 * 24 * HOUR, '6 days ago'],
  ])('%d ms ago is "%s"', (ms, text) => {
    expect(formatChangedAt(ago(ms), now)).toBe(text);
  });

  it('gives the date for anything a week old or more', () => {
    expect(formatChangedAt(new Date(2026, 10, 3, 9, 0, 0).toISOString(), now)).toBe('3 Nov 2026');
    expect(formatChangedAt(new Date(2025, 0, 31, 9, 0, 0).toISOString(), now)).toBe('31 Jan 2025');
  });

  it('says "just now" for a clock that is a little ahead, and nothing for a time it cannot read', () => {
    expect(formatChangedAt(ago(-5000), now)).toBe('just now');
    expect(formatChangedAt('', now)).toBe('');
    expect(formatChangedAt('not a time', now)).toBe('');
  });
});

describe('duplicateDoc', () => {
  it('is the same wall under a fresh id, name and time, sharing nothing with the original', () => {
    const doc = createSampleDoc();
    const copy = duplicateDoc(doc, { id: docId('copy'), name: 'Copy', now: NOW });
    expect({ ...copy, id: doc.id, name: doc.name, createdAt: doc.createdAt, updatedAt: doc.updatedAt }).toEqual(doc);
    expect(copy).toMatchObject({ id: 'copy', name: 'Copy', createdAt: NOW, updatedAt: NOW });
    expect(copy.items).not.toBe(doc.items);
  });
});

describe('wall manager', () => {
  it('lists the saved walls most recent first, counting an edit not yet autosaved', async () => {
    const { walls, store } = rig([wall('a', 'Older', T1), wall('b', 'Newer', T2)]);
    expect((await walls.list()).map((s) => s.name)).toEqual(['Newer', 'Older']);
    // The open wall (a) is edited: the list is asked for before the debounce has fired.
    rename(store, 'Renamed');
    expect(await walls.list()).toEqual([
      { id: 'a', name: 'Renamed', updatedAt: NOW },
      { id: 'b', name: 'Newer', updatedAt: T2 },
    ]);
  });

  it('makes a new wall, saves it and opens it, after saving the wall that was open', async () => {
    const { walls, store, repo, opened } = rig([wall('a', DEFAULT_DOC_NAME, T1)]);
    addFrame(store);
    const result = await walls.newWall();
    if (!result.ok) throw new Error(result.errors.join());
    expect(result.doc).toMatchObject({ id: 'new1', name: 'Untitled wall 2', createdAt: NOW });
    // A new wall is blank (12' by 8'), still to be set up: no pieces.
    expect(result.doc.wall.width).toBe(inches(144));
    expect(result.doc.setup).toBe('pending');
    expect(Object.values(result.doc.items)).toEqual([]);
    expect(store.getState().doc).toBe(result.doc);
    expect(opened).toEqual([['new1', 'new']]);
    // The first wall kept its frame; both are saved.
    expect(Object.keys((await repo.load(docId('a')))?.items ?? {})).toHaveLength(1);
    expect(await repo.load(docId('new1'))).toEqual(result.doc);
    // A switch clears the undo history: it belonged to the other wall.
    expect(store.getState().canUndo).toBe(false);
  });

  it('gives a new wall the unit the open wall is shown in', async () => {
    const metric = createEmptyDoc({ id: docId('a'), name: 'Metric', now: T1, displayUnit: 'metric' });
    const { walls } = rig([metric]);
    const result = await walls.newWall();
    expect(result.ok && result.doc.displayUnit).toBe('metric');
  });

  it('opens a saved wall, and each wall keeps its own pieces', async () => {
    const { walls, store, repo, opened } = rig([wall('a', 'First', T1), wall('b', 'Second', T2)]);
    addFrame(store);
    const second = await walls.open(docId('b'));
    expect(second.ok && second.doc.name).toBe('Second');
    expect(store.getState().doc.itemOrder).toEqual([]);
    addFrame(store);
    addFrame(store);
    const first = await walls.open(docId('a'));
    expect(first.ok && first.doc.itemOrder).toHaveLength(1);
    expect((await repo.load(docId('b')))?.itemOrder).toHaveLength(2);
    expect(opened).toEqual([
      ['b', 'opened'],
      ['a', 'opened'],
    ]);
  });

  it('does nothing when asked to open the wall that is open', async () => {
    const { walls, store, opened } = rig([wall('a', 'First', T1)]);
    addFrame(store);
    const result = await walls.open(docId('a'));
    expect(result.ok && result.doc).toBe(store.getState().doc);
    expect(store.getState().canUndo).toBe(true);
    expect(opened).toEqual([]);
  });

  it('refuses a wall that is gone or damaged, and leaves the open wall alone', async () => {
    const { walls, store, opened } = rig([wall('a', 'First', T1), wall('bad', 'Bad', T2)], (repo) => ({
      ...repo,
      load: (id) => (id === 'bad' ? Promise.reject(new DocLoadError(id, ['items.x.rect.w: must be a whole number'])) : repo.load(id)),
    }));
    const before = store.getState().doc;
    expect(await walls.open(docId('gone'))).toEqual({ ok: false, errors: ['That wall is no longer saved in this browser.'] });
    const damaged = await walls.open(docId('bad'));
    // A damaged wall says what is wrong with it, not which internal id it has.
    expect(damaged).toEqual({ ok: false, errors: ['items.x.rect.w: must be a whole number'] });
    expect(store.getState().doc).toBe(before);
    expect(opened).toEqual([]);
  });

  it('duplicates the open wall under a new id and name, and opens the copy', async () => {
    const sample = createSampleDoc();
    const { walls, store, repo, opened } = rig([sample]);
    const result = await walls.duplicate();
    if (!result.ok) throw new Error(result.errors.join());
    expect(result.doc).toMatchObject({ id: 'new1', name: 'Sample wall copy', createdAt: NOW, updatedAt: NOW });
    expect(result.doc.items).toEqual(sample.items);
    expect(store.getState().doc).toBe(result.doc);
    expect(opened).toEqual([['new1', 'duplicated']]);
    expect(await summaryNames(repo)).toEqual(['Sample wall copy', 'Sample wall']);
    // Editing the copy leaves the original as it was.
    rename(store, 'Changed');
    await walls.list();
    expect(await repo.load(sample.id)).toEqual(sample);
    // A second copy of the original gets the next free name.
    await walls.open(sample.id);
    const again = await walls.duplicate();
    expect(again.ok && again.doc.name).toBe('Sample wall copy');
    await walls.open(sample.id);
    const third = await walls.duplicate();
    expect(third.ok && third.doc.name).toBe('Sample wall copy 2');
  });

  it('deletes another wall and stays where it is', async () => {
    const { walls, store, repo, opened, removed } = rig([wall('a', 'First', T1), wall('b', 'Second', T2)]);
    const before = store.getState().doc;
    const result = await walls.remove(docId('b'));
    expect(result.ok && result.doc).toBe(before);
    expect(await summaryNames(repo)).toEqual(['First']);
    expect(removed).toEqual(['b']);
    expect(opened).toEqual([]);
  });

  it('deletes the open wall and opens the next most recent', async () => {
    const { walls, store, repo, opened, removed } = rig([wall('a', 'Open', T3), wall('b', 'Middle', T2), wall('c', 'Oldest', T1)]);
    // An edit still waiting on autosave must not bring the deleted wall back.
    rename(store, 'Open, edited');
    const result = await walls.remove(docId('a'));
    expect(result.ok && result.doc.name).toBe('Middle');
    expect(store.getState().doc.id).toBe('b');
    expect(opened).toEqual([['b', 'opened']]);
    expect(removed).toEqual(['a']);
    await walls.list();
    expect(await summaryNames(repo)).toEqual(['Middle', 'Oldest']);
    expect(await repo.load(docId('a'))).toBeNull();
  });

  it('skips a damaged wall when choosing what to open after a delete', async () => {
    const { walls, store } = rig([wall('a', 'Open', T3), wall('bad', 'Bad', T2), wall('c', 'Oldest', T1)], (repo) => ({
      ...repo,
      load: (id) => (id === 'bad' ? Promise.reject(new DocLoadError(id, ['broken'])) : repo.load(id)),
    }));
    const result = await walls.remove(docId('a'));
    expect(result.ok && result.doc.name).toBe('Oldest');
    expect(store.getState().doc.id).toBe('c');
  });

  it('deletes the last wall and starts a new one', async () => {
    const { walls, store, repo, opened } = rig([wall('a', DEFAULT_DOC_NAME, T1)]);
    const result = await walls.remove(docId('a'));
    expect(result.ok && result.doc).toMatchObject({ id: 'new1', name: DEFAULT_DOC_NAME });
    expect(store.getState().doc.id).toBe('new1');
    expect(opened).toEqual([['new1', 'new']]);
    expect(await repo.list()).toEqual([{ id: 'new1', name: DEFAULT_DOC_NAME, updatedAt: NOW }]);
  });

  it('imports an exported wall as a new wall and opens it, leaving the original untouched', async () => {
    const sample = createSampleDoc();
    const { walls, store, repo, opened } = rig([sample]);
    const result = await walls.importJson(exportDoc(sample));
    if (!result.ok) throw new Error(result.errors.join());
    // Identical but for the id, the name (taken already) and when it was last changed.
    expect(result.doc).toEqual({ ...sample, id: 'new1', name: 'Sample wall 2', updatedAt: NOW });
    expect(store.getState().doc).toBe(result.doc);
    expect(opened).toEqual([['new1', 'imported']]);
    expect(await repo.load(sample.id)).toEqual(sample);
    expect(await summaryNames(repo)).toEqual(['Sample wall 2', 'Sample wall']);
    // Importing the same file again makes another wall, never an overwrite.
    const again = await walls.importJson(exportDoc(sample));
    expect(again.ok && [again.doc.id, again.doc.name]).toEqual(['new2', 'Sample wall 3']);
    expect(await repo.list()).toHaveLength(3);
  });

  it('imports a version 3 file as a wall of the current version, with nothing else changed', async () => {
    const sample = createSampleDoc();
    const { walls } = rig([wall('a', 'Mine', T1)]);
    const result = await walls.importJson(JSON.stringify({ ...sample, schemaVersion: 3 }));
    if (!result.ok) throw new Error(result.errors.join());
    expect(result.doc).toEqual({ ...sample, id: 'new1', schemaVersion: 10, setup: 'done', updatedAt: NOW });
  });

  it('keeps an imported wall\'s name when no saved wall has it', async () => {
    const { walls } = rig([wall('a', 'Mine', T1)]);
    const result = await walls.importJson(exportDoc(createSampleDoc()));
    expect(result.ok && result.doc.name).toBe('Sample wall');
  });

  it.each([
    ['text that is not JSON', 'not json', /^Not valid JSON/],
    ['JSON that is not a wall', '{"hello": "world"}', /./],
    ['a wall with a coordinate that is not a whole number', exportDoc(createSampleDoc()).replace('"width": 2880', '"width": 2880.5'), /width/],
  ])('refuses %s with readable errors and changes nothing', async (_name, text, pattern) => {
    const { walls, store, repo, opened } = rig([wall('a', 'Mine', T1)]);
    addFrame(store);
    const before = store.getState();
    const result = await walls.importJson(text);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors.join('\n')).toMatch(pattern);
    expect(store.getState().doc).toBe(before.doc);
    expect(store.getState().canUndo).toBe(true);
    expect(opened).toEqual([]);
    expect(await repo.list()).toHaveLength(1);
  });

  it('reports a repository that refuses, and leaves the open wall open', async () => {
    const { walls, store } = rig([wall('a', 'Mine', T1)], (repo) => ({
      ...repo,
      save: (doc) => (doc.id === 'a' ? repo.save(doc) : Promise.reject(new Error('The disk is full'))),
      remove: () => Promise.reject(new Error('The disk is read-only')),
    }));
    const before = store.getState().doc;
    expect(await walls.newWall()).toEqual({ ok: false, errors: ['The new wall could not be saved. The disk is full'] });
    expect(await walls.duplicate()).toEqual({ ok: false, errors: ['The copy could not be saved. The disk is full'] });
    expect(await walls.importJson(exportDoc(createSampleDoc()))).toEqual({ ok: false, errors: ['The imported wall could not be saved. The disk is full'] });
    expect(await walls.remove(docId('other'))).toEqual({ ok: false, errors: ['That wall could not be deleted. The disk is read-only'] });
    expect(store.getState().doc).toBe(before);
  });
});

describe('edits made during a wall switch (m7)', () => {
  it('an edit made while the next wall is being read is saved to the wall it was made on, and the next wall is untouched', async () => {
    const a = wall('a', 'Wall A', T2);
    const b = wall('b', 'Wall B', T1);
    const loading = gate<void>();
    const r = wiredRig([a, b], (inner) => ({
      ...inner,
      async load(id) {
        // Reading wall B takes a while.
        if (id === b.id) await loading.promise;
        return inner.load(id);
      },
    }));

    const opening = r.walls.open(b.id);
    // Let the switch get as far as the read (its flush has settled), then edit wall A.
    await Promise.resolve();
    await Promise.resolve();
    rename(r.store, 'Wall A, edited mid-switch');
    loading.open();
    const result = await opening;

    expect(result.ok).toBe(true);
    expect(r.store.getState().doc.id).toBe(b.id);
    expect(r.store.getState().doc.name).toBe('Wall B');
    await r.autosave.flush();
    expect((await r.inner.load(a.id))?.name).toBe('Wall A, edited mid-switch');
    // Wall B: not overwritten with A's doc, not renamed, not even re-saved.
    expect(await r.inner.load(b.id)).toEqual(b);
    expect(r.inner.revOf(b.id)).toBe(1);
    expect(r.errors).toEqual([]);
  });

  it('an edit made while the outgoing wall is being flushed is saved too', async () => {
    const a = wall('a', 'Wall A', T2);
    const b = wall('b', 'Wall B', T1);
    const saving = gate<void>();
    let slow = true;
    const r = wiredRig([a, b], (inner) => ({
      ...inner,
      async save(doc, options) {
        if (slow) await saving.promise;
        return inner.save(doc, options);
      },
    }));

    rename(r.store, 'Wall A, first edit');
    const opening = r.walls.open(b.id);
    await Promise.resolve();
    // The flush of the first edit is in flight. A second edit lands now.
    rename(r.store, 'Wall A, second edit');
    slow = false;
    saving.open();
    await opening;

    expect(r.store.getState().doc.id).toBe(b.id);
    await r.autosave.flush();
    expect((await r.inner.load(a.id))?.name).toBe('Wall A, second edit');
    expect(await r.inner.load(b.id)).toEqual(b);
  });

  it('opening a wall does not write it: no new revision for another tab to trip over', async () => {
    const a = wall('a', 'Wall A', T2);
    const b = wall('b', 'Wall B', T1);
    const r = wiredRig([a, b]);
    const otherTab = r.inner.openTab();
    const theirs = await otherTab.load(b.id);
    if (theirs === null) throw new Error('not saved');

    await r.walls.open(b.id);
    await r.autosave.flush();
    // The other tab, which loaded B before we opened it, can still save.
    await otherTab.save({ ...theirs, name: 'Edited in the other tab' });
    expect((await r.inner.load(b.id))?.name).toBe('Edited in the other tab');
  });

  it('an edit made to a wall while it is being deleted does not bring it back', async () => {
    const a = wall('a', 'Wall A', T2);
    const b = wall('b', 'Wall B', T1);
    const loading = gate<void>();
    const r = wiredRig([a, b], (inner) => ({
      ...inner,
      async load(id) {
        if (id === b.id) await loading.promise;
        return inner.load(id);
      },
    }));

    const removing = r.walls.remove(a.id);
    for (let n = 0; n < 6; n++) await Promise.resolve();
    rename(r.store, 'Wall A, edited while being deleted');
    loading.open();
    const result = await removing;

    expect(result.ok).toBe(true);
    expect(r.store.getState().doc.id).toBe(b.id);
    await r.autosave.flush();
    expect((await r.inner.list()).map((s) => s.id)).toEqual([b.id]);
    expect(r.errors).toEqual([]);
  });
});

