import { inches, rect } from '@salon/geometry';
import { distribute, fill, type FillRequest, type FillResult } from '@salon/layout';
import { handleRequest } from '../worker/handleRequest';
import { describe, expect, it, vi } from 'vitest';
import { createArea, withArea } from '../doc/areas';
import { EMPTY_FILTER } from '../doc/catalog';
import { CATALOG } from '../doc/catalogData';
import { createEmptyDoc } from '../doc/defaults';
import { createDefaultWall } from '../doc/defaultRoom';
import { describeSummary } from '../doc/layoutMessages';
import { describeFillSummary, FILL_CATALOG_FAILED, FILL_CHANGED, FILL_INVALID } from '../doc/fillMessages';
import { corners, itemId } from '../doc/layoutTesting';
import { frameAt, withItems } from '../doc/shelfTesting';
import { densityOf } from '../doc/look';
import { DEFAULT_FILL_ANSWERS, type FillAnswers, type FillScope } from '../doc/toFillRequest';
import type { ItemId, WallDoc } from '../doc/types';
import { loadWallObjects, type WallObjectCatalog } from '../doc/wallObjects';
import type { FillJob, FillOutcome, LayoutJob } from '../worker/protocol';
import type * as FillActions from './actions/fill';
import { JobTracker } from '../worker/jobTracker';
import { createDocStore } from './docStore';
import { setLook } from './actions/look';
import { createFillSession } from './fillSession';
import { createLayoutSession } from './layoutSession';
import { readFillPrefs, writeFillPrefs } from './fillPrefs';
import type { PrefsStorage } from './scaleCuePrefs';
import { createUiStore } from './uiStore';

const WALL: FillScope = { kind: 'wall' };

/** Set `refuse.next` to have the next `applyFill` refuse ('changed'), as it does when the wall no longer holds the fill. */
const refuse = vi.hoisted(() => ({ next: false }));
vi.mock('./actions/fill', async (importOriginal) => {
  const actual = await importOriginal<typeof FillActions>();
  return {
    ...actual,
    applyFill: (...args: Parameters<typeof actual.applyFill>): ReturnType<typeof actual.applyFill> => {
      if (!refuse.next) return actual.applyFill(...args);
      refuse.next = false;
      return { ok: false, reason: 'changed' };
    },
  };
});

function memoryStorage(): PrefsStorage {
  const values = new Map<string, string>();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => void values.set(key, value), removeItem: (key) => void values.delete(key) };
}

/** A 10 ft wall with one 40" x 30" layout area: small enough for the real engine to fill quickly. */
function smallWall(): WallDoc {
  const doc = createEmptyDoc({ now: '2026-12-01T09:00:00.000Z', width: inches(120) });
  return withArea(doc, createArea(doc, 'layout', rect(inches(20), inches(40), inches(40), inches(30)), 'Small', () => 'small'));
}

interface Setup {
  readonly doc?: WallDoc;
  /** Null: nothing answered for this wall yet. */
  readonly answers?: Partial<FillAnswers> | null;
  readonly engine?: (req: FillRequest) => FillResult;
  readonly runFill?: (job: FillJob) => Promise<FillOutcome>;
  readonly loadCatalog?: () => Promise<typeof CATALOG>;
  readonly loadWallObjects?: () => Promise<WallObjectCatalog>;
}

function setup(options: Setup = {}) {
  const doc = createDocStore(options.doc ?? smallWall());
  const ui = createUiStore();
  const storage = memoryStorage();
  const wallId = doc.getState().doc.id;
  if (options.answers !== null) writeFillPrefs(storage, wallId, { answers: { ...DEFAULT_FILL_ANSWERS, ...options.answers }, seed: 0 });
  const sent: FillJob[] = [];
  const asked: FillScope[] = [];
  const invalid: string[] = [];
  const engine = options.engine ?? fill;
  const session = createFillSession({
    doc,
    ui,
    storage,
    runFill: (job) => {
      sent.push(job);
      return options.runFill?.(job) ?? Promise.resolve({ jobId: sent.length, ok: true, fill: engine(job.fill), ms: 0 });
    },
    loadCatalog: options.loadCatalog ?? (() => Promise.resolve(CATALOG)),
    ...(options.loadWallObjects === undefined ? {} : { loadWallObjects: options.loadWallObjects }),
    askAnswers: (scope) => asked.push(scope),
    reportInvalid: (message) => invalid.push(message),
  });
  const shown = () => {
    const state = ui.getState().fill;
    if (state.status !== 'done') throw new Error(`expected a fill on show, got ${state.status}`);
    return state.summary;
  };
  const failure = () => {
    const state = ui.getState().fill;
    return state.status === 'failed' ? state.message : null;
  };
  return { doc, ui, storage, wallId, sent, asked, invalid, session, shown, failure };
}

describe('the fill session', () => {
  it('with no answers saved, it asks and runs nothing', async () => {
    const { session, asked, sent } = setup({ answers: null });
    expect(await session.run(WALL)).toBe('unanswered');
    expect(asked).toEqual([WALL]);
    expect(sent).toEqual([]);
  });

  it('a fill is one undo step; one undo restores the wall exactly', async () => {
    const { doc, ui, session, shown } = setup();
    const before = doc.getState().doc;
    expect(await session.run(WALL)).toBe('committed');
    const summary = shown();
    expect(summary.added).toBeGreaterThan(0);
    expect(summary.addedIds).toHaveLength(summary.added);
    expect(doc.getState().undoStack.map((e) => e.label)).toEqual([`Fill the wall with ${summary.added} ${summary.added === 1 ? 'frame' : 'frames'}`]);
    expect(ui.getState().selection).toEqual(summary.addedIds);
    for (const id of summary.addedIds) {
      const item = doc.getState().doc.items[id as ItemId];
      expect(item?.type === 'frame' && item.productRef !== undefined).toBe(true);
    }
    // The summary's cost is what the added frames' products cost.
    const prices = summary.addedIds.map((id) => {
      const item = doc.getState().doc.items[id as ItemId];
      return item?.type === 'frame' ? (item.productRef?.priceCents ?? 0) : 0;
    });
    expect(summary.costCents).toBe(prices.reduce((sum, cents) => sum + cents, 0));
    doc.getState().undo();
    expect(doc.getState().doc.items).toEqual(before.items);
    expect(doc.getState().doc.itemOrder).toEqual(before.itemOrder);
  });

  it('Shuffle replaces the fill on show: still one undo step, and one undo returns to the wall before the first fill', async () => {
    const { doc, storage, wallId, sent, session, shown } = setup();
    const before = doc.getState().doc;
    await session.run(WALL);
    const first = doc.getState().doc.items;
    expect(await session.run(WALL, { shuffle: true })).toBe('committed');
    expect(sent.map((job) => job.fill.options.seed)).toEqual([0, 1]);
    // Built from the wall before the first fill, whose frames are not in the way of the second.
    expect(sent[1]?.fill.obstacles).toEqual(sent[0]?.fill.obstacles);
    expect(doc.getState().undoStack).toHaveLength(1);
    expect(doc.getState().doc.items).not.toEqual(first);
    expect(shown().variants.index).toBe(1);
    expect(describeFillSummary(shown())).toContain(`Fill 2 of ${shown().variants.count}.`);
    expect(readFillPrefs(storage, wallId)?.seed).toBe(1);
    doc.getState().undo();
    expect(doc.getState().doc.items).toEqual(before.items);
  });

  it('a Shuffle refused after the undo keeps the fill on show: one undo step, the same frames, the panel as it was with a notice', async () => {
    const { doc, ui, session, shown } = setup();
    await session.run(WALL);
    const items = doc.getState().doc.items;
    const summary = shown();
    refuse.next = true;
    expect(await session.run(WALL, { shuffle: true })).toBe('stale');
    expect(doc.getState().undoStack).toHaveLength(1);
    expect(doc.getState().doc.items).toEqual(items);
    expect(ui.getState().fill).toEqual({ status: 'done', revision: doc.getState().revision, summary });
    expect(ui.getState().notice).toBe(FILL_CHANGED);
  });

  it('Shuffle with Keep layout off: the removed frame returns on the undo and is removed again; one Undo restores the wall exactly', async () => {
    const original = withItems(smallWall(), [frameAt('P', 30, 50)]);
    const P = itemId('P');
    const { doc, sent, session, shown } = setup({ doc: { ...original, look: { ...original.look, layout: 'organic', size: 'smaller' } }, answers: { keepLayout: false } });
    expect(await session.run(WALL)).toBe('committed');
    // The wall's layout and size go to the engine.
    expect([sent[0]?.fill.options.look, sent[0]?.fill.options.sizePreference]).toEqual(['organic', 'smaller']);
    expect(doc.getState().doc.items[P]).toBeUndefined();
    expect(await session.run(WALL, { shuffle: true })).toBe('committed');
    expect(shown().removed).toBe(1);
    expect(doc.getState().doc.items[P]).toBeUndefined();
    expect(doc.getState().undoStack).toHaveLength(1);
    doc.getState().undo();
    expect(doc.getState().doc.items).toEqual(original.items);
    expect(doc.getState().doc.itemOrder).toEqual(original.itemOrder);
  });

  it('a Look change with a fill on show refills in its place: one undo step, and one undo returns to the wall and look before the fill', async () => {
    const { doc, sent, session, shown } = setup();
    const before = doc.getState().doc;
    await session.run(WALL);
    setLook(doc, { layout: 'grid' });
    setLook(doc, { size: 'smaller' });
    expect(await session.run(WALL, { refill: true })).toBe('committed');
    expect(sent.map((job) => [job.fill.options.seed, job.fill.options.look, job.fill.options.sizePreference])).toEqual([
      [0, 'mixed', 'larger'],
      [0, 'grid', 'smaller'],
    ]);
    // Built from the wall before the first fill, whose frames are not in the way of the new one.
    expect(sent[1]?.fill.obstacles).toEqual(sent[0]?.fill.obstacles);
    expect(doc.getState().doc.look).toMatchObject({ layout: 'grid', size: 'smaller' });
    expect(doc.getState().undoStack).toHaveLength(1);
    expect(shown().variants.index).toBe(0);
    doc.getState().undo();
    expect(doc.getState().doc.items).toEqual(before.items);
    expect(doc.getState().doc.look).toEqual(before.look);
  });

  it('a refill refused keeps the fill on show and the Look change', async () => {
    const { doc, ui, session, shown } = setup();
    await session.run(WALL);
    const items = doc.getState().doc.items;
    const summary = shown();
    setLook(doc, { layout: 'organic' });
    refuse.next = true;
    expect(await session.run(WALL, { refill: true })).toBe('stale');
    expect(doc.getState().undoStack.map((e) => e.label)).toEqual([expect.stringMatching(/^Fill the wall/), 'Set layout']);
    expect(doc.getState().doc.items).toEqual(items);
    expect(doc.getState().doc.look.layout).toBe('organic');
    expect(ui.getState().fill).toEqual({ status: 'done', revision: doc.getState().revision, summary });
    // Still on show: the next refill replaces it, the Look change with it, in one step.
    expect(await session.run(WALL, { refill: true })).toBe('committed');
    expect(doc.getState().undoStack).toHaveLength(1);
    expect(doc.getState().doc.look.layout).toBe('organic');
  });

  it('a refill after another edit than the Look fills the wall as it is, and undoes nothing', async () => {
    const { doc, session, shown } = setup();
    await session.run(WALL);
    const added = shown().addedIds as ItemId[];
    doc.getState().commit('Move', (draft) => {
      draft.items[added[0]!]!.rect.x = inches(80);
    });
    setLook(doc, { layout: 'grid' });
    expect(await session.run(WALL, { refill: true })).toBe('committed');
    expect(doc.getState().undoStack.map((e) => e.label).slice(0, 3)).toEqual([expect.stringMatching(/^Fill the wall/), 'Move', 'Set layout']);
    for (const id of added) expect(doc.getState().doc.items[id]).toBeDefined();
  });

  it('answers kept as v3 give a wall still in its migrated look their layout and size, as a step before the fill', async () => {
    const empty = smallWall();
    const { minGap } = empty.constraints;
    const migrated: WallDoc = { ...empty, look: { styleId: null, layout: 'mixed', size: 'larger', density: densityOf(minGap), gap: minGap } };
    const { doc, storage, wallId, sent, session } = setup({ doc: migrated, answers: null });
    storage.setItem(`salon:fill:v3:${wallId}`, JSON.stringify({ answers: { ...DEFAULT_FILL_ANSWERS, sizePreference: 'smaller', look: 'grid', density: 'balanced', styleId: null }, seed: 0 }));
    expect(await session.run(WALL)).toBe('committed');
    expect([sent[0]?.fill.options.look, sent[0]?.fill.options.sizePreference]).toEqual(['grid', 'smaller']);
    expect(doc.getState().doc.look).toMatchObject({ layout: 'grid', size: 'smaller', density: 'balanced' });
    expect(doc.getState().undoStack.map((e) => e.label)).toEqual(['Set look', expect.stringMatching(/^Fill the wall/)]);
    // Once: the answers are v4 now.
    expect(readFillPrefs(storage, wallId)?.adopt).toBeUndefined();
  });

  it('two runs overlapping: the older is superseded and leaves the state to the newer', async () => {
    let release = (): void => undefined;
    const t = setup({
      runFill: (job) => {
        const answer: FillOutcome = { jobId: t.sent.length, ok: true, fill: fill(job.fill), ms: 0 };
        return t.sent.length > 1 ? Promise.resolve(answer) : new Promise((resolve) => (release = () => resolve(answer)));
      },
    });
    const older = t.session.run(WALL);
    await vi.waitFor(() => expect(t.sent).toHaveLength(1));
    expect(await t.session.run(WALL)).toBe('committed');
    const newer = t.ui.getState().fill;
    release();
    expect(await older).toBe('superseded');
    expect(t.ui.getState().fill).toBe(newer);
    expect(t.doc.getState().undoStack).toHaveLength(1);
  });

  it('Shuffle after the person moved a piece keeps the move and undoes nothing', async () => {
    const { doc, sent, session, shown } = setup();
    await session.run(WALL);
    const added = shown().addedIds as ItemId[];
    const moved = added[0]!;
    doc.getState().commit('Move', (draft) => {
      draft.items[moved]!.rect.x = inches(80);
    });
    await session.run(WALL, { shuffle: true });
    expect(sent[1]?.fill.options.seed).toBe(1);
    expect(doc.getState().undoStack.slice(0, 2).map((e) => e.label)).toEqual([expect.stringMatching(/^Fill the wall/), 'Move']);
    expect(doc.getState().doc.items[moved]?.rect.x).toBe(inches(80));
    for (const id of added) expect(doc.getState().doc.items[id]).toBeDefined();
  });

  it('a result that lands too late changes nothing: the wall changed meanwhile, or an arrange took the worker', async () => {
    let release = (): void => undefined;
    const late = setup({
      runFill: (job) =>
        new Promise((resolve) => {
          release = () => resolve({ jobId: 1, ok: true, fill: fill(job.fill), ms: 0 });
        }),
    });
    const pending = late.session.run(WALL);
    await vi.waitFor(() => expect(late.sent).toHaveLength(1));
    expect(late.ui.getState().fill.status).toBe('running');
    late.doc.getState().commit('Rename', (draft) => {
      draft.name = 'Renamed';
    });
    release();
    expect(await pending).toBe('stale');
    expect(late.doc.getState().undoStack.map((e) => e.label)).toEqual(['Rename']);
    expect(late.ui.getState().fill.status).toBe('idle');
    expect(late.ui.getState().notice).toBe(FILL_CHANGED);

    const replaced = setup({ runFill: () => Promise.resolve({ jobId: 1, superseded: true }) });
    expect(await replaced.session.run(WALL)).toBe('superseded');
    expect(replaced.ui.getState().fill.status).toBe('idle');
    expect(replaced.doc.getState().undoStack).toEqual([]);

    // One worker slot: a fill takes it from an arrange in flight, and the arrange goes idle.
    const tracker = new JobTracker(() => undefined);
    const shared = setup({ doc: withItems(smallWall(), [frameAt('A', 80, 40)]), runFill: (job) => tracker.runLatest(job) });
    const arrange = createLayoutSession({ doc: shared.doc, ui: shared.ui, runLayout: (job) => tracker.runLatest(job) });
    const arranging = arrange.run({ kind: 'wall' }, 'salon');
    expect(shared.ui.getState().layout.status).toBe('running');
    const filling = shared.session.run(WALL);
    expect(await arranging).toBe('superseded');
    expect(shared.ui.getState().layout.status).toBe('idle');
    tracker.failAll('the test is over');
    expect(await filling).toBe('failed');
  });

  it('an invalid result changes nothing and is reported', async () => {
    const { doc, invalid, session, failure } = setup({
      engine: (req) => {
        const result = fill(req);
        return result.ok ? { ...result, costCents: result.costCents + 1 } : result;
      },
    });
    expect(await session.run(WALL)).toBe('invalid');
    expect(invalid).toHaveLength(1);
    expect(failure()).toBe(FILL_INVALID);
    expect(doc.getState().undoStack).toEqual([]);
  });

  it('a near-full wall: the summary says fewer were added', async () => {
    // 499 small frames to the right of the area; the fill may add 1.
    const pieces = Array.from({ length: 499 }, (_, i) => frameAt(`n${i}`, 64 + (i % 24) * 2.25, 4 + Math.floor(i / 24) * 2.25, 2, 2));
    const near = withItems(smallWall(), pieces);
    const { session, shown, sent } = setup({ doc: { ...near, look: { ...near.look, size: 'medium' } } });
    expect(await session.run(WALL)).toBe('committed');
    expect(sent[0]?.fill.options.maxAdditions).toBe(1);
    expect(describeFillSummary(shown())).toContain('Fewer frames were added than would fit: a wall holds at most 500 pieces.');
  });

  it('a filter that matches nothing says so, naming the filter', async () => {
    const { ui, session, failure } = setup();
    ui.getState().setCatalogFilter({ ...EMPTY_FILTER, text: 'zzzz' });
    expect(await session.run(WALL)).toBe('failed');
    expect(failure()).toBe('No frames match the pool you are choosing from (matching "zzzz": 0 products). Widen the filter in the Library.');
  });

  it('a catalogue that did not load is a failure, and the next fill asks for it again', async () => {
    const loadCatalog = vi.fn<() => Promise<typeof CATALOG>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(CATALOG);
    const { session, failure, sent } = setup({ loadCatalog });
    expect(await session.run(WALL)).toBe('failed');
    expect(failure()).toBe(FILL_CATALOG_FAILED);
    expect(sent).toEqual([]);
    expect(await session.run(WALL)).toBe('committed');
    expect(loadCatalog).toHaveBeenCalledTimes(2);
  });

  it('mirrors and objects asked for come from the wall-objects catalogue where a piece fits; it is not loaded when none are asked for', async () => {
    const quiet = vi.fn(loadWallObjects);
    expect(await setup({ loadWallObjects: quiet }).session.run(WALL)).toBe('committed');
    expect(quiet).not.toHaveBeenCalled();

    const load = vi.fn(loadWallObjects);
    const { doc, session, shown } = setup({ loadWallObjects: load, answers: { objects: 'many' } });
    expect(await session.run(WALL)).toBe('committed');
    expect(load).toHaveBeenCalledTimes(1);
    const made = shown().addedIds.map((id) => doc.getState().doc.items[id as ItemId]);
    const real = made.filter((item) => item?.type === 'object' && item.catalogRef !== null);
    expect(real.length).toBeGreaterThan(0);
    // Each piece once, named after it.
    const named = real.map((item) => (item?.type === 'object' ? [item.catalogRef?.id, item.label, item.catalogRef?.name] : []));
    expect(new Set(named.map(([id]) => id)).size).toBe(named.length);
    for (const [, label, name] of named) expect(label).toBe(name);
  });

  it('a wall-objects catalogue that does not load only means generic pieces', async () => {
    const { doc, session, shown } = setup({ loadWallObjects: () => Promise.reject(new Error('offline')), answers: { objects: 'many' } });
    expect(await session.run(WALL)).toBe('committed');
    const made = shown().addedIds.map((id) => doc.getState().doc.items[id as ItemId]);
    expect(made.some((item) => item?.type === 'object')).toBe(true);
    expect(made.every((item) => item?.type !== 'object' || item.catalogRef === null)).toBe(true);
  });
});

describe('Arrange after a whole-wall fill', () => {
  /** The example room, filled in Organic: full enough that Arrange swaps the pieces among the fill's places. */
  async function filledRoom(staleSeed = 0) {
    const room = createDefaultWall({ now: '2026-12-01T09:00:00.000Z' });
    room.look = { ...room.look, layout: 'organic' };
    room.zone = { ...room.zone, lastMode: 'grid', seed: staleSeed };
    const filled = setup({ doc: room, answers: { families: ['Black'] } });
    expect(await filled.session.run(WALL)).toBe('committed');
    const jobs: LayoutJob[] = [];
    const arrange = createLayoutSession({
      doc: filled.doc,
      ui: filled.ui,
      runLayout: (job) => {
        jobs.push(job);
        return Promise.resolve(handleRequest({ jobId: jobs.length, ...job }, distribute));
      },
    });
    const variants = () => {
      const state = filled.ui.getState().layout;
      if (state.status !== 'done') throw new Error(`expected an arrangement on show, got ${state.status}`);
      return state.summary.variants;
    };
    return { ...filled, arrange, jobs, variants };
  }

  it('Shuffle walks one pool: each starts from where the series started, so the engine is handed the same pieces at the same places', async () => {
    const { doc, ui, arrange, jobs, variants } = await filledRoom();
    const time = async (shuffle: boolean): Promise<number> => {
      const t = performance.now();
      expect(await arrange.run({ kind: 'wall' }, 'organic', shuffle ? { shuffle: true } : {})).toBe('committed');
      return performance.now() - t;
    };
    const firstMs = await time(false);
    const pool = variants();
    expect(pool?.index).toBe(0);
    // The example room's areas are left out: the fill packed the wall between and beyond them.
    const done = ui.getState().layout;
    expect(done.status === 'done' && describeSummary(done.summary, 'imperial')).toContain('Arranged across the whole wall, as the fill hung it.');
    expect(pool?.count ?? 0).toBeGreaterThanOrEqual(4);
    const layouts = [corners(doc.getState().doc)];
    const steps = doc.getState().undoStack.length;
    const shuffleMs: number[] = [];
    for (const index of [1, 2, 3]) {
      shuffleMs.push(await time(true));
      expect(variants()).toEqual({ index, count: pool?.count });
      layouts.push(corners(doc.getState().doc));
    }
    // Three distinct layouts, each one undo step of its own.
    expect(new Set(layouts.map((layout) => JSON.stringify(layout))).size).toBe(4);
    expect(doc.getState().undoStack).toHaveLength(steps + 3);
    // The same request each time, so the pool is the first run's and the engine's memo answers the Shuffles.
    for (const job of jobs.slice(1)) expect(job.items).toEqual(jobs[0]?.items);
    expect(Math.max(...shuffleMs)).toBeLessThan(firstMs);
    // One undo goes back to the layout before, moved from where the series started.
    doc.getState().undo();
    expect(corners(doc.getState().doc)).toEqual(layouts[2]);
    // A plain Arrange starts from the wall as it is now.
    const now = doc.getState().doc.items;
    await arrange.run({ kind: 'wall' }, 'organic');
    for (const item of jobs.at(-1)?.items ?? []) expect(item.at).toMatchObject({ x: now[item.id as ItemId]?.rect.x, y: now[item.id as ItemId]?.rect.y });
  }, 60_000);

  it('the fill resets the wall’s seed with its layout: the next plain Arrange is layout 1, not a seed left from an older layout', async () => {
    const { doc, arrange, variants } = await filledRoom(5);
    expect(doc.getState().doc.zone).toMatchObject({ lastMode: 'organic', seed: 0 });
    expect(await arrange.run({ kind: 'wall' }, 'organic')).not.toBe('failed');
    expect(variants()?.index).toBe(0);
  }, 60_000);
});
