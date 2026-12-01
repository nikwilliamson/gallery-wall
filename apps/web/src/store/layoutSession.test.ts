import { inches, sx } from '@salon/geometry';
import { distribute, type LayoutResult, type LayoutSuccess } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import { selectCollisions } from '../doc/collisions';
import { addFrames, corners, doorWall, itemId, mixedDozen, pile } from '../doc/layoutTesting';
import type { LayoutScope } from '../doc/toLayoutRequest';
import type { ItemId, WallDoc } from '../doc/types';
import { handleRequest } from '../worker/handleRequest';
import type { LayoutJob, LayoutOutcome } from '../worker/protocol';
import { createDocStore, type DocStore } from './docStore';
import { createLayoutSession, INVALID_LAYOUT, NO_LAYOUT_AREA, NOTHING_SELECTED_TO_ARRANGE, NOTHING_TO_ARRANGE, seedFor, type LayoutSession } from './layoutSession';
import { setWallWidth } from './actions/wall';
import { createUiStore, type UiStore } from './uiStore';

const WALL: LayoutScope = { kind: 'wall' };

/** A fake engine: each job waits until the test answers it. */
function manualEngine() {
  const jobs: Array<{ job: LayoutJob; resolve: (outcome: LayoutOutcome) => void }> = [];
  return {
    jobs,
    runLayout: (job: LayoutJob): Promise<LayoutOutcome> => new Promise((resolve) => jobs.push({ job, resolve })),
    /** Answers job `i` with a layout result. */
    answer(i: number, result: LayoutResult): void {
      jobs[i]?.resolve({ jobId: i + 1, ok: true, result, ms: 1 });
    },
    /** Answers job `i` with the real engine's result. */
    answerForReal(i: number): void {
      const entry = jobs[i];
      if (entry !== undefined) entry.resolve(handleRequest({ jobId: i + 1, ...entry.job }, distribute));
    },
  };
}

/** The real engine, run at once: what the worker does, without the worker. */
const realEngine = (job: LayoutJob): Promise<LayoutOutcome> => Promise.resolve(handleRequest({ jobId: 1, ...job }, distribute));

function setup(doc: WallDoc, runLayout: (job: LayoutJob) => Promise<LayoutOutcome>) {
  const store: DocStore = createDocStore(doc);
  const ui: UiStore = createUiStore();
  const invalid: Array<{ message: string; details: unknown }> = [];
  const session: LayoutSession = createLayoutSession({
    doc: store,
    ui,
    runLayout,
    now: () => 1000,
    reportInvalid: (message, details) => invalid.push({ message, details }),
  });
  return { store, ui, session, invalid };
}

const labels = (store: DocStore): string[] => store.getState().undoStack.map((e) => e.label);
/** Placements that put the request's items in a row along y = 60", 12" apart from x = 50". */
const inARow = (job: LayoutJob): LayoutSuccess => ({
  ok: true,
  placements: job.items.map((item, i) => ({ id: item.id, x: sx(inches(50) + i * inches(12)), y: inches(60) })),
  warnings: [],
});

describe('seedFor', () => {
  it('repeats the stored seed for the mode last used, and starts another mode at 0', () => {
    expect(seedFor({ lastMode: 'salon', seed: 5 }, 'salon', false)).toBe(5);
    expect(seedFor({ lastMode: 'grid', seed: 5 }, 'salon', false)).toBe(0);
    expect(seedFor({ lastMode: null, seed: 1 }, 'grid', false)).toBe(0);
  });

  it('Shuffle is the stored seed plus one in the same mode, and a plain first run otherwise', () => {
    expect(seedFor({ lastMode: 'salon', seed: 5 }, 'salon', true)).toBe(6);
    expect(seedFor({ lastMode: 'grid', seed: 5 }, 'salon', true)).toBe(0);
    expect(seedFor({ lastMode: null, seed: 1 }, 'salon', true)).toBe(0);
  });
});

describe('layout session with a fake engine', () => {
  it('commits a valid result as one undo step, with the mode, seed and selection', async () => {
    const engine = manualEngine();
    const { store, ui, session } = setup(addFrames(doorWall(), pile(4)), engine.runLayout);
    const before = corners(store.getState().doc);

    const running = session.run(WALL, 'grid');
    expect(ui.getState().layout).toEqual({ status: 'running', mode: 'grid', since: 1000 });
    expect(engine.jobs).toHaveLength(1);
    const job = engine.jobs[0]?.job;
    if (job === undefined) throw new Error('no job');
    expect(job.opts).toMatchObject({ mode: 'grid', seed: 0, gap: inches(2) });
    // Nothing moves until the answer is in.
    expect(corners(store.getState().doc)).toEqual(before);

    engine.answer(0, { ...inARow(job), warnings: [{ code: 'off-centerline', detail: 'moved' }] });
    expect(await running).toBe('committed');

    const { doc, revision } = store.getState();
    expect(labels(store)).toEqual(['Arrange 4 pieces: Grid']);
    expect(job.items.map((item) => doc.items[item.id as ItemId]?.rect.x)).toEqual([50, 62, 74, 86].map((n) => inches(n)));
    expect(doc.zone).toEqual({ source: 'auto', rect: null, lastMode: 'grid', seed: 0, gridGap: null });
    expect(ui.getState().selection).toEqual(job.items.map((item) => item.id));
    expect(ui.getState().layout).toEqual({
      status: 'done',
      revision,
      summary: {
        mode: 'grid',
        seed: 0,
        pieces: 4,
        lockedLeft: 0,
        gap: inches(2),
        minGap: inches(2),
        centerlineHeight: inches(57),
        warnings: [{ code: 'off-centerline', detail: 'moved' }],
      },
    });

    // One undo puts every piece, and the zone's record, back.
    store.getState().undo();
    expect(corners(store.getState().doc)).toEqual(before);
    expect(store.getState().doc.zone).toEqual({ source: 'auto', rect: null, lastMode: null, seed: 1, gridGap: null });
    expect(store.getState().canUndo).toBe(false);
  });

  it('drops a result that arrives after the doc changed', async () => {
    const engine = manualEngine();
    const { store, ui, session } = setup(addFrames(doorWall(), pile(4)), engine.runLayout);
    const running = session.run(WALL, 'grid');
    const job = engine.jobs[0]?.job;
    if (job === undefined) throw new Error('no job');

    // The wall is edited while the engine is working.
    setWallWidth(store, inches(120));
    const edited = corners(store.getState().doc);
    engine.answer(0, inARow(job));

    expect(await running).toBe('stale');
    expect(corners(store.getState().doc)).toEqual(edited);
    expect(labels(store)).toEqual(['Set wall width']);
    expect(ui.getState().layout).toEqual({ status: 'idle' });
    expect(ui.getState().selection).toEqual([]);
  });

  it('drops a result that arrives after an undo, too', async () => {
    const engine = manualEngine();
    const { store, session } = setup(addFrames(doorWall(), pile(4)), engine.runLayout);
    setWallWidth(store, inches(130));
    const running = session.run(WALL, 'grid');
    const job = engine.jobs[0]?.job;
    if (job === undefined) throw new Error('no job');
    store.getState().undo();
    engine.answer(0, inARow(job));
    expect(await running).toBe('stale');
    expect(store.getState().undoStack).toHaveLength(0);
  });

  it('a newer run supersedes an older one, whose late answer changes nothing', async () => {
    const engine = manualEngine();
    const { store, ui, session } = setup(addFrames(doorWall(), pile(4)), engine.runLayout);
    const first = session.run(WALL, 'grid');
    const second = session.run(WALL, 'row');
    const [a, b] = engine.jobs;
    if (a === undefined || b === undefined) throw new Error('expected two jobs');

    // The first answer comes back although a newer run is out: it is not committed and the panel still shows the newer run.
    engine.answer(0, inARow(a.job));
    expect(await first).toBe('superseded');
    expect(labels(store)).toEqual([]);
    expect(ui.getState().layout).toMatchObject({ status: 'running', mode: 'row' });

    engine.answer(1, inARow(b.job));
    expect(await second).toBe('committed');
    expect(labels(store)).toEqual(['Arrange 4 pieces: Row']);
  });

  it('treats the client’s own superseded outcome the same way', async () => {
    const { store, ui, session } = setup(addFrames(doorWall(), pile(2)), () => Promise.resolve({ jobId: 1, superseded: true }));
    expect(await session.run(WALL, 'grid')).toBe('superseded');
    expect(labels(store)).toEqual([]);
    expect(ui.getState().layout.status).toBe('running');
  });

  it('refuses a result that breaks the contract, and reports it loudly', async () => {
    const engine = manualEngine();
    const { store, ui, session, invalid } = setup(addFrames(doorWall(), pile(3)), engine.runLayout);
    const before = corners(store.getState().doc);
    const running = session.run(WALL, 'grid');
    const job = engine.jobs[0]?.job;
    if (job === undefined) throw new Error('no job');

    // Every piece on the same spot: they overlap each other.
    engine.answer(0, { ok: true, placements: job.items.map((item) => ({ id: item.id, x: inches(60), y: inches(50) })), warnings: [] });
    expect(await running).toBe('invalid');
    expect(corners(store.getState().doc)).toEqual(before);
    expect(labels(store)).toEqual([]);
    expect(ui.getState().layout).toMatchObject({ status: 'error', mode: 'grid', message: INVALID_LAYOUT });
    expect(invalid).toHaveLength(1);
    expect(invalid[0]?.details).toMatchObject({ violations: expect.arrayContaining([expect.objectContaining({ kind: 'item-gap' })]) });
  });

  it.each([
    ['on the door', { x: inches(10), y: inches(20) }, 'obstacle-clearance'],
    ['outside the layout area', { x: inches(0), y: inches(50) }, 'outside-zone'],
  ])('refuses a piece placed %s', async (_name, at, kind) => {
    const engine = manualEngine();
    const { store, session, invalid } = setup(addFrames(doorWall(), pile(1)), engine.runLayout);
    const running = session.run(WALL, 'grid');
    engine.answer(0, { ok: true, placements: [{ id: 'f1', ...at }], warnings: [] });
    expect(await running).toBe('invalid');
    expect(labels(store)).toEqual([]);
    expect(invalid[0]?.details).toMatchObject({ violations: expect.arrayContaining([expect.objectContaining({ kind })]) });
  });

  it('refuses a result that leaves a piece out', async () => {
    const engine = manualEngine();
    const { store, session } = setup(addFrames(doorWall(), pile(2)), engine.runLayout);
    const running = session.run(WALL, 'grid');
    engine.answer(0, { ok: true, placements: [{ id: 'f1', x: inches(60), y: inches(50) }], warnings: [] });
    expect(await running).toBe('invalid');
    expect(labels(store)).toEqual([]);
  });

  it('a fit failure moves nothing and is kept, typed, for the panel', async () => {
    const engine = manualEngine();
    const { store, ui, session } = setup(addFrames(doorWall(), pile(4)), engine.runLayout);
    const before = corners(store.getState().doc);
    const scope: LayoutScope = { kind: 'selection', ids: [itemId('f1'), itemId('f2')] };
    const running = session.run(scope, 'row', { gap: inches(3), rowAlign: 'top' });
    engine.answer(0, {
      ok: false,
      reason: 'overflow',
      overflowW: inches(14),
      overflowH: inches(0),
      unplaced: ['f2'],
      suggestion: { gapThatFits: inches(1.25), zoneGrowth: { w: inches(14), h: inches(0) } },
    });
    expect(await running).toBe('failed');
    expect(corners(store.getState().doc)).toEqual(before);
    expect(labels(store)).toEqual([]);
    expect(ui.getState().selection).toEqual([]);
    expect(ui.getState().layout).toEqual({
      status: 'failed',
      revision: 0,
      failure: {
        mode: 'row',
        scope,
        gaps: { gap: inches(3), rowAlign: 'top' },
        pieces: 2,
        reason: 'overflow',
        overflowW: inches(14),
        overflowH: inches(0),
        gapThatFits: inches(1.25),
      },
    });
  });

  it('shows an engine error in plain words and moves nothing', async () => {
    const { store, ui, session } = setup(addFrames(doorWall(), pile(3)), () =>
      Promise.resolve({ jobId: 1, ok: false, error: 'Layout mode "salon" arrives in v1' }),
    );
    expect(await session.run(WALL, 'salon')).toBe('error');
    expect(labels(store)).toEqual([]);
    expect(ui.getState().layout).toEqual({
      status: 'error',
      mode: 'salon',
      message: 'Salon isn’t available yet: Layout mode "salon" arrives in v1.',
      revision: 0,
    });
  });

  it('with nothing to arrange, or no layout area, it says so and never calls the engine', async () => {
    const engine = manualEngine();
    const locked = setup(addFrames(doorWall(), [{ id: 'a', x: 60, y: 30, w: 8, h: 10, locked: true }]), engine.runLayout);
    expect(await locked.session.run(WALL, 'grid')).toBe('nothing');
    expect(locked.ui.getState().layout).toMatchObject({ status: 'error', message: NOTHING_TO_ARRANGE });
    expect(await locked.session.run({ kind: 'selection', ids: [itemId('a')] }, 'grid')).toBe('nothing');
    expect(locked.ui.getState().layout).toMatchObject({ status: 'error', message: NOTHING_SELECTED_TO_ARRANGE });

    const doc = addFrames(doorWall(), pile(2));
    doc.constraints = { ...doc.constraints, edgeMargin: inches(80) };
    const cramped = setup(doc, engine.runLayout);
    expect(await cramped.session.run(WALL, 'grid')).toBe('nothing');
    expect(cramped.ui.getState().layout).toMatchObject({ status: 'error', message: NO_LAYOUT_AREA });
    expect(engine.jobs).toHaveLength(0);
  });

  it('seeds: a mode’s first run is 0, a re-run repeats it, Shuffle adds one, another mode starts over', async () => {
    const seeds: number[] = [];
    const { store, session } = setup(addFrames(doorWall(), pile(3)), (job) => {
      seeds.push(job.opts.seed);
      // Each seed lands somewhere different, so each run is a commit.
      const shifted = inARow(job);
      return Promise.resolve({
        jobId: 1,
        ok: true,
        ms: 1,
        result: { ...shifted, placements: shifted.placements.map((p) => ({ ...p, y: sx(p.y - job.opts.seed * 32) })) },
      });
    });
    const zone = () => ({ lastMode: store.getState().doc.zone.lastMode, seed: store.getState().doc.zone.seed });

    await session.run(WALL, 'salon');
    expect(zone()).toEqual({ lastMode: 'salon', seed: 0 });
    await session.run(WALL, 'salon', { shuffle: true });
    await session.run(WALL, 'salon', { shuffle: true });
    expect(zone()).toEqual({ lastMode: 'salon', seed: 2 });
    // A plain run of the same mode reproduces the stored seed.
    await session.run(WALL, 'salon');
    expect(zone()).toEqual({ lastMode: 'salon', seed: 2 });
    await session.run(WALL, 'grid');
    expect(zone()).toEqual({ lastMode: 'grid', seed: 0 });
    await session.run(WALL, 'salon');
    expect(seeds).toEqual([0, 1, 2, 2, 0, 0]);

    // Shuffle ×2 and the runs around them are one undo step each.
    expect(labels(store)).toEqual([
      'Arrange 3 pieces: Salon',
      'Arrange 3 pieces: Salon',
      'Arrange 3 pieces: Salon',
      'Arrange 3 pieces: Grid',
      'Arrange 3 pieces: Salon',
    ]);
    // Undo walks the seed back with the pieces.
    store.getState().undo();
    expect(zone()).toEqual({ lastMode: 'grid', seed: 0 });
    store.getState().undo();
    expect(zone()).toEqual({ lastMode: 'salon', seed: 2 });
  });

  it('records a grid’s two gaps with the run, and clears them for the next mode', async () => {
    const engine = manualEngine();
    const { store, session } = setup(addFrames(doorWall(), pile(2)), engine.runLayout);
    const first = session.run(WALL, 'grid', { gap: inches(2), gapX: inches(1), gapY: inches(3) });
    const job = engine.jobs[0]?.job;
    if (job === undefined) throw new Error('no job');
    expect(job.opts).toMatchObject({ gap: inches(1), gapX: inches(1), gapY: inches(3) });
    engine.answer(0, inARow(job));
    await first;
    expect(store.getState().doc.zone.gridGap).toEqual({ x: inches(1), y: inches(3) });

    const second = session.run(WALL, 'row', { gap: inches(2), gapX: inches(1), gapY: inches(3) });
    const next = engine.jobs[1]?.job;
    if (next === undefined) throw new Error('no job');
    engine.answer(1, { ...inARow(next), placements: next.items.map((item, i) => ({ id: item.id, x: sx(inches(60) + i * inches(12)), y: inches(40) })) });
    await second;
    expect(store.getState().doc.zone).toMatchObject({ lastMode: 'row', gridGap: null });
  });

  it('validates a per-axis grid against the smaller of its gaps', async () => {
    const engine = manualEngine();
    const { session } = setup(addFrames(doorWall(), pile(2)), engine.runLayout);
    const running = session.run(WALL, 'grid', { gapX: inches(1), gapY: inches(3) });
    const job = engine.jobs[0]?.job;
    if (job === undefined) throw new Error('no job');
    // Side by side, 1" apart: under the plain 2" gap, but what this grid asked for.
    engine.answer(0, { ok: true, placements: [{ id: 'f1', x: inches(60), y: inches(50) }, { id: 'f2', x: inches(69), y: inches(50) }], warnings: [] });
    expect(await running).toBe('committed');
  });
});

describe('layout session with the real engine', () => {
  const marks = (store: DocStore, ids: readonly string[]) => selectCollisions(store.getState().doc).filter((c) => ids.includes(c.itemId));

  it.each(['grid', 'row'] as const)('%s: twelve frames around a door, a switch and a vent end with no collision mark, and one undo restores them', async (mode) => {
    const { store, ui, session } = setup(addFrames(doorWall(), pile(12, mode === 'row' ? 5 : 8, mode === 'row' ? 7 : 10)), realEngine);
    const before = corners(store.getState().doc);
    // The pile starts as a mess of overlaps.
    expect(selectCollisions(store.getState().doc).length).toBeGreaterThan(0);

    expect(await session.run(WALL, mode)).toBe('committed');
    expect(selectCollisions(store.getState().doc)).toEqual([]);
    expect(ui.getState().selection).toHaveLength(12);
    expect(store.getState().undoStack).toHaveLength(1);

    store.getState().undo();
    expect(corners(store.getState().doc)).toEqual(before);
  });

  it('agrees with the collision rules on every kind of trim', async () => {
    const doc = addFrames(doorWall(), pile(10));
    doc.wall = {
      ...doc.wall,
      trim: {
        baseboard: { height: inches(5), keepOut: true },
        crown: { depth: inches(4), keepOut: true },
        chairRail: { height: inches(34), thickness: inches(3), mode: 'rail', keepOut: true },
      },
    };
    const { store, session } = setup(doc, realEngine);
    expect(await session.run(WALL, 'grid')).toBe('committed');
    expect(selectCollisions(store.getState().doc)).toEqual([]);
  });

  it('agrees with the collision rules above a wainscot', async () => {
    const doc = addFrames(doorWall(), pile(8));
    doc.wall = { ...doc.wall, trim: { baseboard: null, crown: null, chairRail: { height: inches(36), thickness: inches(3), mode: 'wainscot', keepOut: true } } };
    const { store, session } = setup(doc, realEngine);
    expect(await session.run(WALL, 'grid')).toBe('committed');
    expect(selectCollisions(store.getState().doc)).toEqual([]);
    for (const item of Object.values(store.getState().doc.items)) expect(item.rect.y).toBeGreaterThanOrEqual(inches(39));
  });

  it('a locked piece does not move and nothing lands within the gap of it', async () => {
    const doc = addFrames(doorWall(), [...pile(8), { id: 'tv', x: 70, y: 44, w: 40, h: 24, locked: true }]);
    const { store, ui, session } = setup(doc, realEngine);
    expect(await session.run(WALL, 'grid')).toBe('committed');
    const after = store.getState().doc;
    expect(after.items[itemId('tv')]?.rect).toEqual(doc.items[itemId('tv')]?.rect);
    expect(selectCollisions(after)).toEqual([]);
    expect(ui.getState().selection).not.toContain('tv');
    expect(ui.getState().layout).toMatchObject({ status: 'done', summary: { pieces: 8, lockedLeft: 1 } });
  });

  it('selection scope moves only the selected pieces and keeps clear of the rest', async () => {
    // Eight frames already in a tidy row low on the wall; four of them are then arranged.
    const tidy = Array.from({ length: 8 }, (_, i) => ({ id: `f${i + 1}`, x: 48 + i * 11, y: 12, w: 8, h: 10 }));
    const { store, ui, session } = setup(addFrames(doorWall(), tidy), realEngine);
    const before = corners(store.getState().doc);
    const ids = ['f1', 'f3', 'f5', 'f7'].map(itemId);
    expect(await session.run({ kind: 'selection', ids }, 'grid')).toBe('committed');
    const after = corners(store.getState().doc);
    for (const id of ['f2', 'f4', 'f6', 'f8']) expect(after[id]).toEqual(before[id]);
    for (const id of ids) expect(after[id]).not.toEqual(before[id]);
    expect(marks(store, ids)).toEqual([]);
    expect([...ui.getState().selection].sort()).toEqual(ids);
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['Arrange 4 pieces: Grid']);
  });

  it('Row puts five small frames’ centers on the centerline', async () => {
    const { store, session } = setup(addFrames(doorWall(), pile(5, 5, 7)), realEngine);
    expect(await session.run(WALL, 'row', { rowAlign: 'center' })).toBe('committed');
    const centers = Object.values(store.getState().doc.items).map((item) => item.rect.y + item.rect.h / 2);
    expect(new Set(centers)).toEqual(new Set([inches(57)]));
  });

  it('too many frames: a typed failure, nothing moved; the gap that fits then fits', async () => {
    // Five 16" frames in a row at a 4" gap need 5 x 16 + 4 x 4 = 96"; right of the door there is 95".
    const { store, ui, session } = setup(addFrames(doorWall(), pile(5, 16, 20)), realEngine);
    const before = corners(store.getState().doc);
    expect(await session.run(WALL, 'row', { gap: inches(4) })).toBe('failed');
    expect(corners(store.getState().doc)).toEqual(before);
    const { layout } = ui.getState();
    if (layout.status !== 'failed') throw new Error('expected a failure');
    expect(layout.failure.reason).toBe('overflow');
    expect(layout.failure.overflowW).toBeGreaterThan(0);
    const fits = layout.failure.gapThatFits;
    if (fits === null) throw new Error('expected a gap that fits');
    expect(fits).toBeLessThan(inches(4));
    expect(await session.run(WALL, 'row', { gap: fits })).toBe('committed');
  });

  it('blocked: frames that would fit an empty wall but not around what is locked there', async () => {
    // A locked piece across the middle leaves 19" above and below it: too little for a 20" frame.
    const doc = addFrames(doorWall(), [...pile(3, 16, 20), { id: 'bar', x: 46, y: 28, w: 95, h: 44, locked: true }]);
    const { store, ui, session } = setup(doc, realEngine);
    expect(await session.run(WALL, 'grid')).toBe('failed');
    expect(ui.getState().layout).toMatchObject({ status: 'failed', failure: { reason: 'blocked', gapThatFits: null, pieces: 3 } });
    expect(store.getState().undoStack).toHaveLength(0);
  });

  it('a gap under the wall’s minimum is honoured, and the summary carries both so the panel can explain the marks', async () => {
    const { store, ui, session } = setup(addFrames(doorWall(), pile(6)), realEngine);
    expect(await session.run(WALL, 'grid', { gap: inches(1) })).toBe('committed');
    expect(ui.getState().layout).toMatchObject({ status: 'done', summary: { gap: inches(1), minGap: inches(2) } });
    // The wall's own rule still says 2", so these are amber, never red.
    const found = selectCollisions(store.getState().doc);
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((c) => c.severity === 'amber' && c.kind === 'item-gap')).toBe(true);
  });

  it('Salon: arranges twelve mixed frames with no collision mark, or says plainly that it is not built yet', async () => {
    const { store, ui, session } = setup(addFrames(doorWall(), mixedDozen()), realEngine);
    const outcome = await session.run(WALL, 'salon');
    if (outcome === 'error') {
      expect(ui.getState().layout).toMatchObject({ status: 'error', message: expect.stringContaining('Salon isn’t available yet') });
      expect(store.getState().undoStack).toHaveLength(0);
      return;
    }
    expect(outcome).toBe('committed');
    expect(selectCollisions(store.getState().doc)).toEqual([]);
    const first = corners(store.getState().doc);
    expect(await session.run(WALL, 'salon', { shuffle: true })).toBe('committed');
    expect(store.getState().doc.zone).toMatchObject({ lastMode: 'salon', seed: 1 });
    expect(corners(store.getState().doc)).not.toEqual(first);
    expect(selectCollisions(store.getState().doc)).toEqual([]);
    store.getState().undo();
    expect(corners(store.getState().doc)).toEqual(first);
  });
});
