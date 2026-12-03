import { inches, rect } from '@salon/geometry';
import { fill, type FillRequest, type FillResult } from '@salon/layout';
import { describe, expect, it, vi } from 'vitest';
import { createArea, withArea } from '../doc/areas';
import { EMPTY_FILTER } from '../doc/catalog';
import { CATALOG } from '../doc/catalogData';
import { createEmptyDoc } from '../doc/defaults';
import { describeFillSummary, FILL_CATALOG_FAILED, FILL_CHANGED, FILL_INVALID } from '../doc/fillMessages';
import { itemId } from '../doc/layoutTesting';
import { frameAt, withItems } from '../doc/shelfTesting';
import { DEFAULT_FILL_ANSWERS, type FillAnswers, type FillScope } from '../doc/toFillRequest';
import type { ItemId, WallDoc } from '../doc/types';
import type { FillJob, FillOutcome } from '../worker/protocol';
import type * as FillActions from './actions/fill';
import { JobTracker } from '../worker/jobTracker';
import { createDocStore } from './docStore';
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
    const { doc, sent, session, shown } = setup({ doc: original, answers: { keepLayout: false, style: 'salon', sizePreference: 'smaller' } });
    expect(await session.run(WALL)).toBe('committed');
    // Dense salon is not built yet: it fills as mosaic. 'Mostly smaller' is not offered: it fills as medium.
    expect([sent[0]?.fill.options.style, sent[0]?.fill.options.sizePreference]).toEqual(['mosaic', 'medium']);
    expect(doc.getState().doc.items[P]).toBeUndefined();
    expect(await session.run(WALL, { shuffle: true })).toBe('committed');
    expect(shown().removed).toBe(1);
    expect(doc.getState().doc.items[P]).toBeUndefined();
    expect(doc.getState().undoStack).toHaveLength(1);
    doc.getState().undo();
    expect(doc.getState().doc.items).toEqual(original.items);
    expect(doc.getState().doc.itemOrder).toEqual(original.itemOrder);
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
    // 499 small frames to the right of the area; the fill may add 1. ('Mostly smaller', which
    // packed more frames into the area, now fills as medium, so the room left is one frame.)
    const pieces = Array.from({ length: 499 }, (_, i) => frameAt(`n${i}`, 64 + (i % 24) * 2.25, 4 + Math.floor(i / 24) * 2.25, 2, 2));
    const { session, shown, sent } = setup({ doc: withItems(smallWall(), pieces), answers: { sizePreference: 'medium' } });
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
});
