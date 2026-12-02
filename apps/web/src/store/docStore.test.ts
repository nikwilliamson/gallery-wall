import { rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createFrame } from '../doc/defaults';
import { newItemId, sequentialIds } from '../doc/ids';
import { parseDoc } from '../doc/schema';
import { createSampleDoc, SAMPLE_TIME } from '../doc/testing';
import type { WallDoc } from '../doc/types';
import { COALESCE_WINDOW_MS, createDocStore, UNDO_LIMIT, type DocStore } from './docStore';

/** A clock that advances one second per reading. */
function tickingClock(): () => string {
  let t = Date.parse(SAMPLE_TIME);
  return () => new Date((t += 1000)).toISOString();
}

/** mulberry32: a small seeded PRNG, so the "random" edits are the same on every run. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const snapshot = (doc: WallDoc): WallDoc => structuredClone(doc);

/** Makes one random edit that is guaranteed to change the doc: move, add, remove or rename. */
function randomCommit(store: DocStore, random: () => number, ids: () => string, n: number): void {
  const pick = <T>(list: readonly T[]): T | undefined => list[Math.floor(random() * list.length)];
  const int = (min: number, max: number): number => min + Math.floor(random() * (max - min + 1));

  // Only loose items are moved or removed, so groups and shelves stay consistent.
  const loose = Object.values(store.getState().doc.items).filter(
    (item) => item.groupId === null && item.parentId === null && item.type !== 'shelf',
  );
  const target = pick(loose);
  const roll = random();

  if (target === undefined || roll < 0.3) {
    const item = createFrame(rect(int(0, 2000), int(0, 1200), int(64, 400), int(64, 400)), {
      id: newItemId(ids),
      label: `Added ${n}`,
    });
    store.getState().commit('Add frame', (draft) => {
      draft.items[item.id] = item;
      draft.itemOrder.push(item.id);
    });
  } else if (roll < 0.65) {
    const dx = int(1, 80) * (random() < 0.5 ? -1 : 1);
    const dy = int(-80, 80);
    store.getState().commit('Move', (draft) => {
      const item = draft.items[target.id];
      if (item === undefined) throw new Error('target vanished');
      item.rect.x = sx(item.rect.x + dx);
      item.rect.y = sx(item.rect.y + dy);
    });
  } else if (roll < 0.85) {
    store.getState().commit('Rename', (draft) => {
      const item = draft.items[target.id];
      if (item === undefined) throw new Error('target vanished');
      item.label = `Renamed ${n}`;
    });
  } else {
    store.getState().commit('Remove', (draft) => {
      delete draft.items[target.id];
      draft.itemOrder.splice(draft.itemOrder.indexOf(target.id), 1);
    });
  }
}

describe('docStore undo/redo', () => {
  it('100 random commits, 100 undos and 100 redos land exactly on the start and end docs', () => {
    const store = createDocStore(createSampleDoc(), { now: tickingClock() });
    const initial = snapshot(store.getState().doc);
    const random = prng(20261201);
    const ids = sequentialIds('new');

    const labels = new Set<string>();
    for (let n = 0; n < 100; n++) {
      randomCommit(store, random, ids, n);
      const last = store.getState().undoStack.at(-1);
      if (last !== undefined) labels.add(last.label);
      // Every random doc along the way is still a valid doc.
      expect(parseDoc(store.getState().doc).ok).toBe(true);
    }
    expect(store.getState().undoStack).toHaveLength(100);
    expect(store.getState().revision).toBe(100);
    expect(labels).toEqual(new Set(['Add frame', 'Move', 'Rename', 'Remove']));
    const final = snapshot(store.getState().doc);
    expect(final).not.toEqual(initial);

    for (let n = 0; n < 100; n++) store.getState().undo();
    expect(store.getState().doc).toEqual(initial);
    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().redoStack).toHaveLength(100);

    for (let n = 0; n < 100; n++) store.getState().redo();
    expect(store.getState().doc).toEqual(final);
    expect(store.getState().canRedo).toBe(false);
    expect(store.getState().undoStack).toHaveLength(100);
    expect(store.getState().revision).toBe(300);
  });

  it('stamps updatedAt in the same step, so undo restores it', () => {
    const store = createDocStore(createSampleDoc(), { now: () => '2027-01-01T00:00:00.000Z' });
    store.getState().commit('Rename wall', (draft) => {
      draft.name = 'Hallway';
    });
    expect(store.getState().doc.updatedAt).toBe('2027-01-01T00:00:00.000Z');
    expect(store.getState().undoStack).toHaveLength(1);
    expect(store.getState().undoStack[0]?.label).toBe('Rename wall');

    store.getState().undo();
    expect(store.getState().doc.updatedAt).toBe(SAMPLE_TIME);
    expect(store.getState().doc.name).toBe('Sample wall');

    store.getState().redo();
    expect(store.getState().doc.updatedAt).toBe('2027-01-01T00:00:00.000Z');
    expect(store.getState().doc.name).toBe('Hallway');
  });

  it('a commit after an undo clears redo', () => {
    const store = createDocStore(createSampleDoc(), { now: tickingClock() });
    const rename = (name: string): void => {
      store.getState().commit('Rename wall', (draft) => {
        draft.name = name;
      });
    };
    rename('A');
    rename('B');
    store.getState().undo();
    expect(store.getState().canRedo).toBe(true);

    rename('C');
    expect(store.getState().redoStack).toHaveLength(0);
    expect(store.getState().canRedo).toBe(false);
    store.getState().redo();
    expect(store.getState().doc.name).toBe('C');

    store.getState().undo();
    expect(store.getState().doc.name).toBe('A');
  });

  it('a recipe that changes nothing adds no undo entry', () => {
    const store = createDocStore(createSampleDoc(), { now: tickingClock() });
    const before = store.getState();

    store.getState().commit('Nothing', () => {});
    store.getState().commit('Same value', (draft) => {
      draft.name = before.doc.name;
    });

    const after = store.getState();
    expect(after.doc).toBe(before.doc);
    expect(after.undoStack).toHaveLength(0);
    expect(after.revision).toBe(0);
    expect(after.canUndo).toBe(false);
  });

  it('a no-op commit leaves redo alone', () => {
    const store = createDocStore(createSampleDoc(), { now: tickingClock() });
    store.getState().commit('Rename wall', (draft) => {
      draft.name = 'A';
    });
    store.getState().undo();
    store.getState().commit('Nothing', () => {});
    expect(store.getState().canRedo).toBe(true);
  });

  it('a recipe that throws leaves the store untouched', () => {
    const store = createDocStore(createSampleDoc(), { now: tickingClock() });
    const before = store.getState();
    expect(() =>
      store.getState().commit('Broken', (draft) => {
        draft.name = 'half done';
        throw new Error('recipe failed');
      }),
    ).toThrow('recipe failed');
    expect(store.getState()).toBe(before);
  });

  it(`keeps at most ${UNDO_LIMIT} undo entries, dropping the oldest`, () => {
    const store = createDocStore(createSampleDoc(), { now: tickingClock() });
    for (let n = 1; n <= UNDO_LIMIT + 50; n++) {
      store.getState().commit(`Rename ${n}`, (draft) => {
        draft.name = `Wall ${n}`;
      });
    }
    const { undoStack } = store.getState();
    expect(undoStack).toHaveLength(UNDO_LIMIT);
    expect(undoStack[0]?.label).toBe('Rename 51');
    expect(undoStack.at(-1)?.label).toBe(`Rename ${UNDO_LIMIT + 50}`);

    for (let n = 0; n < UNDO_LIMIT + 50; n++) store.getState().undo();
    // The 50 oldest steps are gone, so undo bottoms out at the state after step 50.
    expect(store.getState().doc.name).toBe('Wall 50');
    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().redoStack).toHaveLength(UNDO_LIMIT);
  });

  it('undo and redo with nothing to do are no-ops', () => {
    const store = createDocStore(createSampleDoc());
    const before = store.getState();
    store.getState().undo();
    store.getState().redo();
    expect(store.getState()).toBe(before);
  });

  it('replaceDoc swaps the doc and resets both stacks', () => {
    const store = createDocStore(createSampleDoc(), { now: tickingClock() });
    store.getState().commit('Rename wall', (draft) => {
      draft.name = 'A';
    });
    store.getState().commit('Rename wall', (draft) => {
      draft.name = 'B';
    });
    store.getState().undo();

    const other = { ...createSampleDoc(), name: 'Imported' };
    store.getState().replaceDoc(other);

    const state = store.getState();
    expect(state.doc).toBe(other);
    expect(state.undoStack).toHaveLength(0);
    expect(state.redoStack).toHaveLength(0);
    expect(state.canUndo).toBe(false);
    expect(state.canRedo).toBe(false);
    expect(state.revision).toBe(4);
  });

  it('notifies subscribers once per change', () => {
    const store = createDocStore(createSampleDoc(), { now: tickingClock() });
    let calls = 0;
    store.subscribe(() => calls++);
    store.getState().commit('Lock', (draft) => {
      const item = draft.items[newItemId(() => 'item7')];
      if (item !== undefined) item.locked = true;
    });
    store.getState().commit('Nothing', () => {});
    store.getState().undo();
    expect(calls).toBe(2);
  });
});

describe('docStore coalescing', () => {
  /** A store on a hand-wound clock, and a commit that moves item7 right by `dx`. */
  function setup() {
    let ms = 1000;
    const store = createDocStore(createSampleDoc(), { now: tickingClock(), nowMs: () => ms });
    const id = newItemId(() => 'item7');
    const nudge = (dx: number, key: string | null = 'nudge:item7'): void =>
      store.getState().commit(
        'Nudge',
        (draft) => {
          const item = draft.items[id];
          if (item !== undefined) item.rect.x = sx(item.rect.x + dx);
        },
        key === null ? undefined : { coalesceKey: key },
      );
    const x = (): number => store.getState().doc.items[id]?.rect.x ?? NaN;
    return { store, nudge, x, wait: (by: number) => (ms += by) };
  }

  it('folds commits with the same key into one undo step while each follows the last in time', () => {
    const { store, nudge, x, wait } = setup();
    const start = x();
    const before = snapshot(store.getState().doc);
    for (let n = 0; n < 5; n++) {
      nudge(2);
      wait(COALESCE_WINDOW_MS);
    }
    expect(x()).toBe(start + 10);
    expect(store.getState().undoStack).toHaveLength(1);
    expect(store.getState().revision).toBe(5);
    const after = snapshot(store.getState().doc);

    store.getState().undo();
    expect(store.getState().doc).toEqual(before);
    expect(store.getState().canUndo).toBe(false);
    store.getState().redo();
    expect(store.getState().doc).toEqual(after);
  });

  it('starts a new step once the window has passed', () => {
    const { store, nudge, x, wait } = setup();
    const start = x();
    nudge(2);
    wait(COALESCE_WINDOW_MS + 1);
    nudge(2);
    expect(store.getState().undoStack).toHaveLength(2);
    store.getState().undo();
    expect(x()).toBe(start + 2);
  });

  it('measures the window from the latest commit, not the first', () => {
    const { store, nudge, wait } = setup();
    nudge(2);
    wait(400);
    nudge(2);
    wait(400);
    nudge(2);
    expect(store.getState().undoStack).toHaveLength(1);
  });

  it('does not fold different keys, or a commit with no key', () => {
    const { store, nudge } = setup();
    nudge(2, 'nudge:item7');
    nudge(2, 'nudge:item1');
    nudge(2, null);
    nudge(2, null);
    nudge(2, 'nudge:item7');
    expect(store.getState().undoStack).toHaveLength(5);
  });

  it('does not fold across another commit, even one with the same key before it', () => {
    const { store, nudge } = setup();
    nudge(2);
    store.getState().commit('Rename wall', (draft) => {
      draft.name = 'Hallway';
    });
    nudge(2);
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['Nudge', 'Rename wall', 'Nudge']);
  });

  it('does not fold into a step that has been undone', () => {
    const { store, nudge, x } = setup();
    const start = x();
    nudge(2);
    store.getState().undo();
    nudge(4);
    expect(store.getState().undoStack).toHaveLength(1);
    expect(store.getState().canRedo).toBe(false);
    store.getState().undo();
    expect(x()).toBe(start);
  });

  it('does not fold across replaceDoc', () => {
    const { store, nudge } = setup();
    nudge(2);
    store.getState().replaceDoc(createSampleDoc());
    nudge(2);
    expect(store.getState().undoStack).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().doc).toEqual(createSampleDoc());
  });

  it('a folded commit that changes nothing leaves the step as it was', () => {
    const { store, nudge } = setup();
    nudge(2);
    const entry = store.getState().undoStack.at(-1);
    nudge(0);
    expect(store.getState().undoStack.at(-1)).toBe(entry);
  });

  it('keeps the first label and clears redo like any commit', () => {
    const { store, nudge } = setup();
    store.getState().commit('Rename wall', (draft) => {
      draft.name = 'Hallway';
    });
    store.getState().undo();
    store.getState().commit('First', (draft) => void (draft.name = 'A'), { coalesceKey: 'k' });
    store.getState().commit('Second', (draft) => void (draft.name = 'B'), { coalesceKey: 'k' });
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['First']);
    expect(store.getState().canRedo).toBe(false);
    expect(store.getState().doc.name).toBe('B');
    nudge(2);
    expect(store.getState().undoStack).toHaveLength(2);
  });
});

describe('mergeLast', () => {
  const rename = (store: DocStore, name: string): void => store.getState().commit(`Rename to ${name}`, (d) => void (d.name = name));

  it('folds the last steps into one: one undo takes them all back, one redo puts them all on', () => {
    const store = createDocStore(createSampleDoc(), { now: tickingClock() });
    const start = snapshot(store.getState().doc);
    rename(store, 'A');
    const afterA = snapshot(store.getState().doc);
    rename(store, 'B');
    rename(store, 'C');
    const afterC = snapshot(store.getState().doc);
    const revision = store.getState().revision;

    store.getState().mergeLast(2, 'B and C');
    // The doc is untouched, and so is its revision: nothing on screen changed.
    expect(store.getState().doc).toEqual(afterC);
    expect(store.getState().revision).toBe(revision);
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['Rename to A', 'B and C']);

    store.getState().undo();
    expect(store.getState().doc).toEqual(afterA);
    store.getState().redo();
    expect(store.getState().doc).toEqual(afterC);
    store.getState().undo();
    store.getState().undo();
    expect(store.getState().doc).toEqual(start);
    expect(store.getState().canUndo).toBe(false);
  });

  it('does nothing with fewer than two steps asked for, or fewer on the stack than asked for', () => {
    const store = createDocStore(createSampleDoc(), { now: tickingClock() });
    rename(store, 'A');
    const stack = store.getState().undoStack;
    store.getState().mergeLast(2, 'nope');
    store.getState().mergeLast(1, 'nope');
    store.getState().mergeLast(0, 'nope');
    store.getState().mergeLast(1.5, 'nope');
    expect(store.getState().undoStack).toBe(stack);
  });

  it('a merged step does not take a later coalescing commit into it', () => {
    let ms = 0;
    const store = createDocStore(createSampleDoc(), { now: tickingClock(), nowMs: () => ms });
    store.getState().commit('Nudge', (d) => void (d.name = 'A'), { coalesceKey: 'k' });
    store.getState().commit('Nudge', (d) => void (d.name = 'B'));
    store.getState().mergeLast(2, 'Both');
    ms += 10;
    store.getState().commit('Nudge', (d) => void (d.name = 'C'), { coalesceKey: 'k' });
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['Both', 'Nudge']);
  });
});
