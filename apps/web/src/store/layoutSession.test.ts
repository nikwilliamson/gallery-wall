import { inches, rect, sx } from '@salon/geometry';
import { distribute, type LayoutResult, type LayoutSuccess } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import { selectCollisions } from '../doc/collisions';
import { groupBounds, groupItems } from '../doc/groups';
import { newGroupId } from '../doc/ids';
import { describeFailure, shownFor, shuffleHints } from '../doc/layoutMessages';
import { addFrames, corners, doorWall, itemId, mixedDozen, pile } from '../doc/layoutTesting';
import { parseDoc } from '../doc/schema';
import type { LayoutScope } from '../doc/toLayoutRequest';
import type { Group, GroupId, ItemId, WallDoc } from '../doc/types';
import { retryWithinWall } from './actions/layout';
import { handleRequest } from '../worker/handleRequest';
import type { LayoutJob, LayoutOutcome } from '../worker/protocol';
import { createDocStore, type DocStore } from './docStore';
import {
  blockersOf,
  createLayoutSession,
  gapUsed,
  layoutScopeKey,
  GROUP_LOCKED,
  INVALID_LAYOUT,
  NO_LAYOUT_AREA,
  NOTHING_IN_GROUP_TO_ARRANGE,
  NOTHING_SELECTED_TO_ARRANGE,
  NOTHING_TO_ARRANGE,
  seedFor,
  type LayoutSession,
} from './layoutSession';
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

describe('gapUsed (G8)', () => {
  const box = (x: number, w = 16) => rect(sx(x), sx(0), sx(w), sx(16));

  it('a gap off the grid is rounded up to it: 1 15/16" on the 1/8" grid is 2"', () => {
    // Pieces on the grid end 2" apart.
    expect(gapUsed(sx(31), 2, [box(0), box(48), box(96)])).toEqual({ gap: 32, roundedFrom: 31 });
    // With one piece there is nothing to measure: the rounded gap stands.
    expect(gapUsed(sx(31), 2, [box(0)])).toEqual({ gap: 32, roundedFrom: 31 });
  });

  it('a gap on the grid is the gap used, however far apart the pieces ended', () => {
    expect(gapUsed(sx(32), 2, [box(0), box(48)])).toEqual({ gap: 32 });
    expect(gapUsed(sx(32), 2, [box(0), box(480)])).toEqual({ gap: 32 });
    expect(gapUsed(sx(0), 2, [box(0), box(16)])).toEqual({ gap: 0 });
  });

  it('pieces of an odd size that ended closer than the rounded gap: the gap between them is the one used', () => {
    // A 15/16"-wide piece then a gap of exactly 1 15/16": nothing was rounded.
    expect(gapUsed(sx(31), 2, [box(0, 15), box(46)])).toEqual({ gap: 31 });
  });

  it('on a 1/16" grid nothing is rounded', () => {
    expect(gapUsed(sx(31), 1, [box(0), box(47)])).toEqual({ gap: 31 });
  });
});

describe('blockersOf (G8)', () => {
  const zone = rect(inches(3), inches(3), inches(138), inches(90));
  const doc = addFrames(doorWall(), pile(2));
  const piece = Object.keys(doc.items)[0] ?? '';
  const feature = { id: 'door', rect: rect(inches(100), 0, inches(30), inches(80)), clearance: inches(3) };
  const locked = { id: piece, rect: rect(inches(40), inches(40), inches(20), inches(20)), clearance: inches(2) };
  // The baseboard: a band under the zone, which does not reach into it.
  const trim = { id: 'trim:baseboard', rect: rect(0, 0, inches(144), inches(1)), clearance: inches(1) };

  it('tells wall features from pieces that are staying put, by what the doc has under the id', () => {
    expect(blockersOf(doc, { zone, obstacles: [feature] })).toBe('features');
    expect(blockersOf(doc, { zone, obstacles: [locked] })).toBe('pieces');
    expect(blockersOf(doc, { zone, obstacles: [feature, locked] })).toBe('both');
  });

  it('leaves out what does not reach into the zone, and says nothing when nothing does', () => {
    expect(blockersOf(doc, { zone, obstacles: [trim, locked] })).toBe('pieces');
    expect(blockersOf(doc, { zone, obstacles: [trim] })).toBeUndefined();
    expect(blockersOf(doc, { zone, obstacles: [] })).toBeUndefined();
  });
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

  it('a first Salon run is seed 0 whatever seed was left behind', () => {
    expect(seedFor({ lastMode: null, seed: 9 }, 'salon', false)).toBe(0);
    expect(seedFor({ lastMode: 'row', seed: 9 }, 'salon', false)).toBe(0);
  });

  it('Shuffle wraps on the size of the pool the last result reported', () => {
    expect(seedFor({ lastMode: 'salon', seed: 3 }, 'salon', true, 11)).toBe(4);
    expect(seedFor({ lastMode: 'salon', seed: 10 }, 'salon', true, 11)).toBe(0);
    // A seed left past a pool that has since shrunk comes back inside it.
    expect(seedFor({ lastMode: 'salon', seed: 20 }, 'salon', true, 4)).toBe(1);
    expect(seedFor({ lastMode: 'salon', seed: -1 }, 'salon', true, 4)).toBe(0);
    // No pool size known (after a reload, say): the seed counts on and the engine wraps it.
    expect(seedFor({ lastMode: 'salon', seed: 10 }, 'salon', true)).toBe(11);
    expect(seedFor({ lastMode: 'salon', seed: 10 }, 'salon', true, 0)).toBe(11);
    // A plain run never steps.
    expect(seedFor({ lastMode: 'salon', seed: 10 }, 'salon', false, 11)).toBe(10);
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
        centerlineHeight: inches(58),
        warnings: [{ code: 'off-centerline', detail: 'moved' }],
        scope: { kind: 'wall', key: '' },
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

  it('drops a result that arrives while a pointer gesture is in flight, and goes back to idle (G1)', async () => {
    const engine = manualEngine();
    const store: DocStore = createDocStore(addFrames(doorWall(), pile(4)));
    const ui: UiStore = createUiStore();
    let dragging = false;
    const session = createLayoutSession({ doc: store, ui, runLayout: engine.runLayout, now: () => 1000, gestureInFlight: () => dragging });
    const before = corners(store.getState().doc);
    const running = session.run(WALL, 'grid');
    const job = engine.jobs[0]?.job;
    if (job === undefined) throw new Error('no job');
    expect(ui.getState().layout.status).toBe('running');

    // The pointer goes down on a piece while the engine is working; the doc itself has not changed.
    dragging = true;
    engine.answer(0, inARow(job));

    expect(await running).toBe('stale');
    expect(corners(store.getState().doc)).toEqual(before);
    expect(store.getState().undoStack).toHaveLength(0);
    expect(ui.getState().layout).toEqual({ status: 'idle' });

    // The drag over, the same run goes through.
    dragging = false;
    const again = session.run(WALL, 'grid');
    const second = engine.jobs[1]?.job;
    if (second === undefined) throw new Error('no job');
    engine.answer(1, inARow(second));
    expect(await again).toBe('committed');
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
      Promise.resolve({ jobId: 1, ok: false, error: 'Layout worker failed: boom' }),
    );
    expect(await session.run(WALL, 'salon')).toBe('error');
    expect(labels(store)).toEqual([]);
    expect(ui.getState().layout).toEqual({
      status: 'error',
      mode: 'salon',
      message: 'Salon couldn’t run: Layout worker failed: boom',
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
    expect(new Set(centers)).toEqual(new Set([inches(58)]));
  });

  it('too many frames: a typed failure, nothing moved; the gap that fits then fits', async () => {
    // Five 16" frames in a row at a 4" gap need 5 x 16 + 4 x 4 = 96"; right of the door there is 95".
    const { store, ui, session } = setup(addFrames(doorWall(), pile(5, 16, 20)), realEngine);
    const before = corners(store.getState().doc);
    expect(await session.run(WALL, 'row', { gap: inches(4) })).toBe('failed');
    expect(corners(store.getState().doc)).toEqual(before);
    const { layout } = ui.getState();
    if (layout.status !== 'failed') throw new Error('expected a failure');
    // They would fit the wall if the door were not in it: blocked, with nothing to add to the wall.
    expect(layout.failure).toMatchObject({ reason: 'blocked', overflowW: 0, overflowH: 0 });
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

  it('Salon: arranges twelve mixed frames with no collision mark, and Shuffle gives another layout', async () => {
    const { store, session } = setup(addFrames(doorWall(), mixedDozen()), realEngine);
    expect(await session.run(WALL, 'salon')).toBe('committed');
    expect(store.getState().doc.zone).toMatchObject({ lastMode: 'salon', seed: 0 });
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

describe('Shuffle and the pool', () => {
  /** An engine that says every result is layout `seed mod count` of `count`. */
  const pooled =
    (count: number) =>
    (job: LayoutJob): Promise<LayoutOutcome> =>
      Promise.resolve({ jobId: 1, ok: true, ms: 1, result: { ...inARow(job), variants: { index: ((job.opts.seed % count) + count) % count, count } } });

  it('a first Salon run is seed 0, and Shuffle steps through the pool and wraps to the start', async () => {
    const { store, ui, session } = setup(addFrames(doorWall(), pile(3)), pooled(3));
    // A seed left over from another mode does not carry into Salon.
    store.getState().commit('seed', (draft) => {
      draft.zone.lastMode = 'grid';
      draft.zone.seed = 7;
    });
    expect(await session.run(WALL, 'salon')).toBe('committed');
    expect(store.getState().doc.zone).toMatchObject({ lastMode: 'salon', seed: 0 });
    const seen: number[] = [];
    for (let i = 0; i < 5; i++) {
      // The doc does not change between shuffles here, so keep the result current by hand.
      expect(await session.run(WALL, 'salon', { shuffle: true })).toBe('committed');
      seen.push(store.getState().doc.zone.seed);
      const { layout } = ui.getState();
      if (layout.status !== 'done') throw new Error('expected a result');
      expect(layout.summary.variants?.index).toBeLessThan(3);
      expect(layout.summary.seed).toBe(layout.summary.variants?.index);
    }
    expect(seen).toEqual([1, 2, 0, 1, 2]);
  });

  it('a seed saved past the pool is stored back inside it, and a plain run repeats it', async () => {
    const { store, session } = setup(addFrames(doorWall(), pile(3)), pooled(4));
    store.getState().commit('seed', (draft) => {
      draft.zone.lastMode = 'salon';
      draft.zone.seed = 9;
    });
    // No result yet in this session (a reload): the seed counts on, and the engine's index is what is kept.
    expect(await session.run(WALL, 'salon', { shuffle: true })).toBe('committed');
    expect(store.getState().doc.zone.seed).toBe(2);
    expect(await session.run(WALL, 'salon')).toBe('committed');
    expect(store.getState().doc.zone.seed).toBe(2);
  });

  /**
   * As `pooled`, with each run's row at a height of its own, so a selection's pieces are not
   * put on top of the ones staying put: two pieces at 30", a run led by `f4` at 75", the rest at 60".
   */
  const apart =
    (countOf: (job: LayoutJob) => number) =>
    (job: LayoutJob): Promise<LayoutOutcome> => {
      const count = countOf(job);
      const y = job.items.length < 3 ? inches(30) : job.items[0]?.id === 'f4' ? inches(75) : inches(60);
      const placements = inARow(job).placements.map((p) => ({ ...p, y }));
      return Promise.resolve({ jobId: 1, ok: true, ms: 1, result: { ok: true, warnings: [], placements, variants: { index: ((job.opts.seed % count) + count) % count, count } } });
    };
  /** Sixteen layouts for three pieces or more, one for fewer: a small selection has a pool of 1. */
  const bySize = apart((job) => (job.items.length >= 3 ? 16 : 1));
  const summaryOf = (ui: UiStore) => {
    const { layout } = ui.getState();
    if (layout.status !== 'done') throw new Error('expected a result');
    return layout.summary;
  };

  it('m8: arranging a selection leaves the wall’s mode, seed and grid gaps alone, and the wall’s Shuffle carries on', async () => {
    const { store, ui, session } = setup(addFrames(doorWall(), pile(5)), bySize);
    store.getState().commit('seed', (draft) => {
      draft.zone.lastMode = 'salon';
      draft.zone.seed = 3;
      draft.zone.gridGap = { x: sx(48), y: sx(64) };
    });
    expect(await session.run(WALL, 'salon', { shuffle: true })).toBe('committed');
    expect(summaryOf(ui).variants).toEqual({ index: 4, count: 16 });
    const zone = store.getState().doc.zone;
    expect(zone).toMatchObject({ lastMode: 'salon', seed: 4 });

    // Two pieces, Salon: a pool of one, at seed 0.
    const two: LayoutScope = { kind: 'selection', ids: [itemId('f1'), itemId('f2')] };
    expect(await session.run(two, 'salon')).toBe('committed');
    expect(summaryOf(ui)).toMatchObject({ seed: 0, variants: { index: 0, count: 1 } });
    expect(store.getState().doc.zone).toEqual(zone);
    // Nor does another mode on a selection change what the wall remembers.
    expect(await session.run(two, 'grid', { gapX: sx(32), gapY: sx(80) })).toBe('committed');
    expect(store.getState().doc.zone).toEqual(zone);

    // The wall's Shuffle goes on from 4, and does not wrap on the selection's pool of one.
    expect(await session.run(two, 'salon')).toBe('committed');
    expect(await session.run(WALL, 'salon', { shuffle: true })).toBe('committed');
    expect(summaryOf(ui).variants).toEqual({ index: 5, count: 16 });
    expect(store.getState().doc.zone).toMatchObject({ lastMode: 'salon', seed: 5 });
  });

  it('m8: Shuffle on a selection steps through the selection’s own pool, and starts again for another selection', async () => {
    const { store, ui, session } = setup(addFrames(doorWall(), pile(6)), apart(() => 3));
    store.getState().commit('seed', (draft) => {
      draft.zone.lastMode = 'salon';
      draft.zone.seed = 2;
    });
    const three: LayoutScope = { kind: 'selection', ids: [itemId('f1'), itemId('f2'), itemId('f3')] };
    const seen: number[] = [];
    // The wall's stored seed is not where a selection starts.
    expect(await session.run(three, 'salon')).toBe('committed');
    seen.push(summaryOf(ui).seed);
    for (let i = 0; i < 4; i++) {
      expect(await session.run(three, 'salon', { shuffle: true })).toBe('committed');
      seen.push(summaryOf(ui).seed);
    }
    expect(seen).toEqual([0, 1, 2, 0, 1]);
    // A plain run of the same selection repeats the layout it is showing.
    expect(await session.run(three, 'salon')).toBe('committed');
    expect(summaryOf(ui).seed).toBe(1);
    // Other pieces: nothing to follow on from.
    expect(await session.run({ kind: 'selection', ids: [itemId('f4'), itemId('f5'), itemId('f6')] }, 'salon', { shuffle: true })).toBe('committed');
    expect(summaryOf(ui).seed).toBe(0);
    expect(store.getState().doc.zone).toMatchObject({ lastMode: 'salon', seed: 2 });
  });

  it('G7: the panel’s Shuffle and "Layout N of M" follow the scope it is on, and go after an undo', async () => {
    const NEVER = 'never';
    const { store, ui, session } = setup(addFrames(doorWall(), pile(5)), apart(() => 3));
    const three: LayoutScope = { kind: 'selection', ids: [itemId('f1'), itemId('f2'), itemId('f3')] };
    const others: LayoutScope = { kind: 'selection', ids: [itemId('f4'), itemId('f5')] };
    /** What the panel would show with `scope` chosen, read the way the panel reads it. */
    const hintsFor = (scope: LayoutScope) => {
      const { doc, revision } = store.getState();
      const shown = shownFor(ui.getState().layout, revision, { kind: scope.kind, key: layoutScopeKey(doc, scope) });
      return shuffleHints(scope.kind === 'selection' ? 'selection' : 'wall', doc.zone, shown, NEVER);
    };

    // The wall was last arranged with Grid: that is what it remembers.
    store.getState().commit('seed', (draft) => {
      draft.zone.lastMode = 'grid';
    });
    expect(hintsFor(WALL)).toMatchObject({ lastMode: 'grid', layoutHint: null });
    expect(hintsFor(WALL).shuffleBlocked).toMatch(/Grid and Row/);

    // Three pieces, Salon: the result carries what it was run on, and the selection's hints read it.
    expect(await session.run(three, 'salon')).toBe('committed');
    expect(summaryOf(ui).scope).toEqual({ kind: 'selection', key: layoutScopeKey(store.getState().doc, three) });
    expect(hintsFor(three)).toEqual({ lastMode: 'salon', shuffleMode: 'salon', shuffleBlocked: null, layoutHint: 'Layout 1 of 3' });
    // The wall's own are untouched by it: still Grid, no Shuffle, no layout count borrowed from the selection.
    expect(hintsFor(WALL)).toMatchObject({ lastMode: 'grid', layoutHint: null });
    expect(hintsFor(WALL).shuffleBlocked).toMatch(/Grid and Row/);
    // Other pieces selected: that result is not theirs.
    expect(hintsFor(others)).toEqual({ lastMode: null, shuffleMode: 'salon', shuffleBlocked: NEVER, layoutHint: null });

    // Shuffle steps the selection's own pool, and the hint with it.
    expect(await session.run(three, 'salon', { shuffle: true })).toBe('committed');
    expect(hintsFor(three).layoutHint).toBe('Layout 2 of 3');

    // After an undo there is no layout hint at all, for either scope, until the next run.
    store.getState().undo();
    expect(hintsFor(three)).toEqual({ lastMode: null, shuffleMode: 'salon', shuffleBlocked: NEVER, layoutHint: null });
    expect(hintsFor(WALL).layoutHint).toBeNull();
    expect(await session.run(three, 'salon')).toBe('committed');
    expect(hintsFor(three).layoutHint).toBe('Layout 1 of 3');
  });

  it('G7: a wall Salon run shows its count, and after an undo the wall keeps Shuffle but shows no count', async () => {
    const { store, ui, session } = setup(addFrames(doorWall(), pile(5)), apart(() => 7));
    const hints = () => {
      const { doc, revision } = store.getState();
      return shuffleHints('wall', doc.zone, shownFor(ui.getState().layout, revision, { kind: 'wall', key: '' }), 'never');
    };
    expect(await session.run(WALL, 'salon')).toBe('committed');
    expect(hints().layoutHint).toBe('Layout 1 of 7');
    expect(await session.run(WALL, 'salon', { shuffle: true })).toBe('committed');
    expect(hints().layoutHint).toBe('Layout 2 of 7');
    // Undo the shuffle: the wall is on layout 1 again, and the panel does not guess a count for it.
    store.getState().undo();
    expect(store.getState().doc.zone).toMatchObject({ lastMode: 'salon', seed: 0 });
    expect(hints()).toEqual({ lastMode: 'salon', shuffleMode: 'salon', shuffleBlocked: null, layoutHint: null });
  });

  it('m8: the pool size comes only from a result of the same kind of run', async () => {
    // The wall's pool is 16; a selection's result says 1. Neither is used to wrap the other.
    const { store, ui, session } = setup(addFrames(doorWall(), pile(5)), bySize);
    store.getState().commit('seed', (draft) => {
      draft.zone.lastMode = 'salon';
      draft.zone.seed = 15;
    });
    expect(await session.run(WALL, 'salon')).toBe('committed');
    expect(summaryOf(ui).variants).toEqual({ index: 15, count: 16 });
    // The last result is the wall's, pool 16: the wall's Shuffle wraps on it.
    expect(await session.run(WALL, 'salon', { shuffle: true })).toBe('committed');
    expect(store.getState().doc.zone.seed).toBe(0);
    // After a selection's result the wall's Shuffle has no pool size to go by: it counts on.
    expect(await session.run({ kind: 'selection', ids: [itemId('f1'), itemId('f2')] }, 'salon')).toBe('committed');
    const jobs: number[] = [];
    const spy = setup(store.getState().doc, (job) => {
      jobs.push(job.opts.seed);
      return bySize(job);
    });
    spy.ui.getState().setLayout(ui.getState().layout);
    expect(await spy.session.run(WALL, 'salon', { shuffle: true })).toBe('committed');
    expect(jobs).toEqual([1]);
  });

  it('the real engine: the hint’s layout number never passes the pool’s size', async () => {
    const { store, ui, session } = setup(addFrames(doorWall(), pile(3)), realEngine);
    expect(await session.run(WALL, 'salon')).toBe('committed');
    const first = ui.getState().layout;
    if (first.status !== 'done' || first.summary.variants === undefined) throw new Error('expected variants');
    const { count } = first.summary.variants;
    expect(first.summary.variants.index).toBe(0);
    for (let i = 1; i <= count + 1; i++) {
      await session.run(WALL, 'salon', { shuffle: true });
      const { layout } = ui.getState();
      if (layout.status !== 'done' || layout.summary.variants === undefined) throw new Error('expected variants');
      expect(layout.summary.variants.index).toBe(i % count);
      expect(store.getState().doc.zone.seed).toBe(i % count);
    }
  });
});

describe('layout session with groups', () => {
  const gid = (raw: string): GroupId => newGroupId(() => raw);
  /** Twelve 8" x 10" frames piled up; the three named `ids` are first set out as a tidy cluster and grouped as `g`. */
  function wallWithGroup(change: Partial<Group> = {}): WallDoc {
    const doc = addFrames(doorWall(), [
      { id: 'a', x: 60, y: 20, w: 8, h: 10 },
      { id: 'b', x: 70, y: 20, w: 8, h: 10 },
      { id: 'c', x: 60, y: 32, w: 11, h: 14 },
      ...pile(6),
    ]);
    const made = groupItems(doc, ['a', 'b', 'c'], () => 'g');
    if (!made.ok) throw new Error(made.message);
    const group = made.doc.groups[gid('g')];
    if (group === undefined) throw new Error('no group');
    return { ...made.doc, groups: { [group.id]: { ...group, ...change } } };
  }
  /** The same cluster grouped as `g`, with two tidy frames well away from it and nothing else. */
  function clusterWall(change: Partial<Group> = {}): WallDoc {
    const doc = addFrames(doorWall(), [
      { id: 'a', x: 60, y: 20, w: 8, h: 10 },
      { id: 'b', x: 70, y: 20, w: 8, h: 10 },
      { id: 'c', x: 60, y: 32, w: 11, h: 14 },
      { id: 'f1', x: 110, y: 60, w: 8, h: 10 },
      { id: 'f2', x: 124, y: 60, w: 8, h: 10 },
    ]);
    const made = groupItems(doc, ['a', 'b', 'c'], () => 'g');
    if (!made.ok) throw new Error(made.message);
    const group = made.doc.groups[gid('g')];
    if (group === undefined) throw new Error('no group');
    return { ...made.doc, groups: { [group.id]: { ...group, ...change } } };
  }
  const offsets = (doc: WallDoc): Array<[number, number]> => {
    const at = (name: string) => doc.items[itemId(name)]?.rect ?? { x: NaN, y: NaN };
    return ['b', 'c'].map((name) => [at(name).x - at('a').x, at(name).y - at('a').y]);
  };

  it('a whole-wall run moves an unlocked group as one rigid block, with no collision afterwards (A-14)', async () => {
    const { store, ui, session } = setup(wallWithGroup(), realEngine);
    const before = store.getState().doc;
    expect(await session.run(WALL, 'grid')).toBe('committed');
    const after = store.getState().doc;
    // The members keep their places relative to each other, to the unit.
    expect(offsets(after)).toEqual(offsets(before));
    expect(after.items[itemId('a')]?.rect).not.toEqual(before.items[itemId('a')]?.rect);
    expect(selectCollisions(after)).toEqual([]);
    expect(parseDoc(after)).toMatchObject({ ok: true });
    // The group is one piece of the seven arranged, and is what is left selected.
    expect(ui.getState().selection).toHaveLength(7);
    expect(ui.getState().selection).toContain('g');
    expect(labels(store)).toEqual(['Arrange 7 pieces: Grid']);
    expect(ui.getState().layout).toMatchObject({ status: 'done', summary: { pieces: 7 } });
    // The group's own mode is not the wall's.
    expect(after.groups[gid('g')]).toMatchObject({ layoutMode: null });
    store.getState().undo();
    expect(corners(store.getState().doc)).toEqual(corners(before));
  });

  it('Salon and Row treat it the same way', async () => {
    for (const mode of ['salon', 'row'] as const) {
      const { store, session } = setup(wallWithGroup(), realEngine);
      const before = store.getState().doc;
      const outcome = await session.run(WALL, mode);
      if (outcome !== 'committed') continue;
      expect(offsets(store.getState().doc)).toEqual(offsets(before));
      expect(selectCollisions(store.getState().doc)).toEqual([]);
    }
  });

  it('a locked group stays exactly where it is and the rest goes round it', async () => {
    const { store, ui, session } = setup(wallWithGroup({ locked: true }), realEngine);
    const before = store.getState().doc;
    expect(await session.run(WALL, 'grid')).toBe('committed');
    const after = store.getState().doc;
    for (const name of ['a', 'b', 'c']) expect(after.items[itemId(name)]?.rect).toEqual(before.items[itemId(name)]?.rect);
    expect(selectCollisions(after)).toEqual([]);
    expect(ui.getState().layout).toMatchObject({ status: 'done', summary: { pieces: 6, lockedLeft: 3 } });
  });

  it('a group run lines the members up over the old center, and saves the mode and seed on the group (A-15)', async () => {
    const { store, ui, session } = setup(clusterWall(), realEngine);
    const before = store.getState().doc;
    const box = groupBounds(before, 'g');
    if (box === null) throw new Error('no box');
    ui.getState().setSelection([gid('g')]);

    expect(await session.run({ kind: 'group', id: gid('g'), within: 'wall' }, 'row')).toBe('committed');
    const after = store.getState().doc;
    const row = groupBounds(after, 'g');
    if (row === null) throw new Error('no box');
    // One row: every member's center on one line, the standard gap between neighbours.
    const members = ['a', 'b', 'c'].map((name) => after.items[itemId(name)]?.rect ?? rect(0, 0, 0, 0));
    expect(new Set(members.map((r) => 2 * r.y + r.h)).size).toBe(1);
    expect(row.w).toBe(inches(8 + 8 + 11 + 4));
    // Centered on the old box, within 1/8".
    expect(Math.abs(2 * row.x + row.w - (2 * box.x + box.w))).toBeLessThanOrEqual(4);
    expect(Math.abs(2 * row.y + row.h - (2 * box.y + box.h))).toBeLessThanOrEqual(4);
    expect(selectCollisions(after)).toEqual([]);
    // Saved on the group, in the same step; the wall's own mode is untouched.
    expect(after.groups[gid('g')]).toMatchObject({ layoutMode: 'row', layoutSeed: 0 });
    expect(after.zone.lastMode).toBeNull();
    expect(labels(store).at(-1)).toBe('Arrange Group 1: Row');
    expect(ui.getState().selection).toEqual(['g']);
    expect(ui.getState().layout).toMatchObject({ status: 'done', groupId: 'g', summary: { mode: 'row', pieces: 3, groupId: 'g' } });
    // Pieces outside the group have not moved.
    expect(after.items[itemId('f1')]?.rect).toEqual(before.items[itemId('f1')]?.rect);
    expect(parseDoc(after)).toMatchObject({ ok: true });
    store.getState().undo();
    expect(store.getState().doc.groups[gid('g')]).toMatchObject({ layoutMode: null });
    expect(corners(store.getState().doc)).toEqual(corners(before));
  });

  it('a group run held to a box that is too tight fails with the box as its scope, and the whole wall then works', async () => {
    const { store, ui, session } = setup(clusterWall(), realEngine);
    // The box is 18" wide; a row of the three needs 31".
    const before = corners(store.getState().doc);
    expect(await session.run({ kind: 'group', id: gid('g') }, 'row')).toBe('failed');
    expect(corners(store.getState().doc)).toEqual(before);
    const { layout } = ui.getState();
    if (layout.status !== 'failed') throw new Error('expected a failure');
    expect(layout).toMatchObject({ groupId: 'g', failure: { scope: { kind: 'group', id: 'g' }, pieces: 3, reason: 'overflow' } });
    expect(layout.failure.overflowW).toBe(inches(13));
    expect(describeFailure(layout.failure, 'imperial').wallAction).toBe('Arrange within the whole wall instead');
    expect(store.getState().doc.groups[gid('g')]).toMatchObject({ layoutMode: null });

    expect(await retryWithinWall(session, ui, layout.failure)).toBe('committed');
    expect(store.getState().doc.groups[gid('g')]).toMatchObject({ layoutMode: 'row' });
    expect(selectCollisions(store.getState().doc)).toEqual([]);
    // Nothing more to offer once the wall has been tried, or for a run that was not a group's.
    expect(retryWithinWall(session, ui, { ...layout.failure, scope: { kind: 'group', id: gid('g'), within: 'wall' } })).toBeNull();
    expect(retryWithinWall(session, ui, { ...layout.failure, scope: WALL })).toBeNull();
  });

  it('a group run that fits its own box stays inside it', async () => {
    // Three 4" x 4" pieces in a box 20" wide: a row fits.
    const doc = addFrames(doorWall(), [
      { id: 'a', x: 60, y: 20, w: 4, h: 4 },
      { id: 'b', x: 76, y: 30, w: 4, h: 4 },
      { id: 'c', x: 66, y: 40, w: 4, h: 4 },
    ]);
    const made = groupItems(doc, ['a', 'b', 'c'], () => 'g');
    if (!made.ok) throw new Error(made.message);
    const { store, session } = setup(made.doc, realEngine);
    const box = groupBounds(made.doc, 'g');
    expect(await session.run({ kind: 'group', id: gid('g') }, 'row')).toBe('committed');
    const row = groupBounds(store.getState().doc, 'g');
    if (box === null || row === null) throw new Error('no box');
    expect(row.x).toBeGreaterThanOrEqual(box.x);
    expect(row.x + row.w).toBeLessThanOrEqual(box.x + box.w);
    expect(Math.abs(2 * row.x + row.w - (2 * box.x + box.w))).toBeLessThanOrEqual(4);
    expect(Math.abs(2 * row.y + row.h - (2 * box.y + box.h))).toBeLessThanOrEqual(4);
  });

  it('a group’s Shuffle follows the group’s own seed and pool, not the wall’s', async () => {
    const pooled = (job: LayoutJob): Promise<LayoutOutcome> =>
      Promise.resolve({
        jobId: 1,
        ok: true,
        ms: 1,
        // A row in clear wall, so the fake result is valid.
        result: { ok: true, warnings: [], variants: { index: job.opts.seed % 2, count: 2 }, placements: job.items.map((item, i) => ({ id: item.id, x: sx(inches(62) + i * inches(14)), y: inches(24) })) },
      });
    const { store, ui, session } = setup(clusterWall({ layoutMode: 'salon', layoutSeed: 0 }), pooled);
    store.getState().commit('seed', (draft) => {
      draft.zone.lastMode = 'salon';
      draft.zone.seed = 5;
    });
    const scope = { kind: 'group', id: gid('g'), within: 'wall' } as const;
    expect(await session.run(scope, 'salon', { shuffle: true })).toBe('committed');
    expect(store.getState().doc.groups[gid('g')]).toMatchObject({ layoutMode: 'salon', layoutSeed: 1 });
    expect(await session.run(scope, 'salon', { shuffle: true })).toBe('committed');
    expect(store.getState().doc.groups[gid('g')]).toMatchObject({ layoutSeed: 0 });
    expect(store.getState().doc.zone).toMatchObject({ lastMode: 'salon', seed: 5 });
    expect(ui.getState().layout).toMatchObject({ status: 'done', groupId: 'g' });
  });

  it('a locked group, or one whose members are all locked, says why and never calls the engine', async () => {
    const engine = manualEngine();
    const locked = setup(wallWithGroup({ locked: true }), engine.runLayout);
    expect(await locked.session.run({ kind: 'group', id: gid('g') }, 'row')).toBe('nothing');
    expect(locked.ui.getState().layout).toMatchObject({ status: 'error', message: GROUP_LOCKED, groupId: 'g' });
    const doc = wallWithGroup();
    const pinned: WallDoc = { ...doc, items: Object.fromEntries(Object.entries(doc.items).map(([key, item]) => [key, item.groupId === null ? item : { ...item, locked: true }])) };
    const members = setup(pinned, engine.runLayout);
    expect(await members.session.run({ kind: 'group', id: gid('g') }, 'row')).toBe('nothing');
    expect(members.ui.getState().layout).toMatchObject({ status: 'error', message: NOTHING_IN_GROUP_TO_ARRANGE });
    expect(engine.jobs).toHaveLength(0);
  });
});
