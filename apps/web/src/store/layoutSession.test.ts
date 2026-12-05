import { contains, heightOn, inches, pitchLine, rect, stairsBandAbove, sx, type StairsFixture } from '@salon/geometry';
import { distribute, type AreasResult, type LayoutResult, type LayoutSuccess } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import { createArea, withArea } from '../doc/areas';
import { createTv } from '../doc/defaults';
import { selectCollisions } from '../doc/collisions';
import { groupBounds, groupItems } from '../doc/groups';
import { newGroupId } from '../doc/ids';
import { createDefaultWall } from '../doc/defaultRoom';
import { describeFailure, describeSummary, shownFor, SHUFFLE_STEPS_AREAS, shuffleHints } from '../doc/layoutMessages';
import { addFrames, corners, doorWall, fixtureId, itemId, mixedDozen, pile } from '../doc/layoutTesting';
import { createEmptyDoc } from '../doc/defaults';
import { densityOf } from '../doc/look';
import { createStairs } from '../doc/presets';
import { parseDoc } from '../doc/schema';
import { comboCount, comboSeeds } from '../doc/shuffleCombos';
import { selectLayoutArea } from '../doc/selectors';
import { areasCanCombine } from '../doc/toAreasRequest';
import { buildLayoutRequest, type LayoutScope } from '../doc/toLayoutRequest';
import type { AreaId, GalleryItem, Group, GroupId, ItemId, WallDoc } from '../doc/types';
import { retryWithGapThatFits, retryWithinWall, setFollowStairs } from './actions/layout';
import { handleRequest } from '../worker/handleRequest';
import { isAreasDone, isSuperseded, type LayoutJob, type LayoutOutcome } from '../worker/protocol';
import { createDocStore, type DocStore } from './docStore';
import {
  areaSeedsFor,
  blockersOf,
  createLayoutSession,
  gapUsed,
  keepClearOf,
  layoutScopeKey,
  AREA_ABOVE_CEILING_MARGIN,
  GROUP_LOCKED,
  INVALID_LAYOUT,
  NO_LAYOUT_AREA,
  NOTHING_IN_AREA_TO_ARRANGE,
  NOTHING_IN_GROUP_TO_ARRANGE,
  NOTHING_SELECTED_TO_ARRANGE,
  NOTHING_SELECTED_TO_ARRANGE_TV,
  NOTHING_TO_ARRANGE,
  NOTHING_TO_ARRANGE_TV,
  seedFor,
  type LayoutSession,
} from './layoutSession';
import { addSuggestedAreas, removeArea, updateArea } from './actions/areas';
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

/**
 * A session on `doc`. The wall's look gap is set to the wall's minimum gap first, which is what these tests were written
 * for (the look's own gap has its own tests); `keepLook` leaves the look as the doc has it.
 */
function setup(doc: WallDoc, runLayout: (job: LayoutJob) => Promise<LayoutOutcome>, keepLook = false) {
  if (!keepLook) doc.look = { ...doc.look, gap: doc.constraints.minGap, density: densityOf(doc.constraints.minGap) };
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

  it('a keep-clear area is neither a wall feature nor a piece: keepClearOf names it', () => {
    const keepClear = { id: 'area-k', rect: rect(inches(60), inches(40), inches(20), inches(20)), clearance: sx(0), role: 'void' as const };
    expect(blockersOf(doc, { zone, obstacles: [keepClear] })).toBeUndefined();
    expect(blockersOf(doc, { zone, obstacles: [keepClear, feature] })).toBe('features');
    expect(keepClearOf({ zone, obstacles: [keepClear, feature] })).toBe(true);
    expect(keepClearOf({ zone, obstacles: [feature, locked] })).toBe(false);
    // One outside the zone does not count.
    expect(keepClearOf({ zone, obstacles: [{ ...keepClear, rect: rect(inches(200), 0, inches(10), inches(10)) }] })).toBe(false);
  });

  it('does not take the ceiling steps of a climbing run for keep-clear areas', () => {
    const climbing = createEmptyDoc();
    climbing.wall = { ...climbing.wall, width: inches(200), heightLeft: inches(144), heightRight: inches(144) };
    climbing.fixtures[fixtureId('s')] = createStairs(inches(40), { id: 's', rail: null });
    addFrames(climbing, [{ id: 'a', x: 4, y: 100, w: 10, h: 10 }, { id: 'b', x: 20, y: 100, w: 10, h: 10 }]);
    const request = buildLayoutRequest(climbing, { kind: 'wall' }, { mode: 'organic', seed: 0 });
    if (!request.ok) throw new Error(request.reason);
    expect(request.tilt).toBeDefined();
    expect(request.obstacles.some((o) => o.id.startsWith('stairs-ceiling:'))).toBe(true);
    expect(Object.keys(climbing.areas)).toEqual([]);
    expect(keepClearOf(request)).toBe(false);
  });
});

describe('seedFor', () => {
  it('repeats the stored seed for the mode last used, and starts another mode at 0', () => {
    expect(seedFor({ lastMode: 'organic', seed: 5 }, 'organic', false)).toBe(5);
    expect(seedFor({ lastMode: 'grid', seed: 5 }, 'organic', false)).toBe(0);
    expect(seedFor({ lastMode: null, seed: 1 }, 'grid', false)).toBe(0);
  });

  it('Shuffle is the stored seed plus one in the same mode, and a plain first run otherwise', () => {
    expect(seedFor({ lastMode: 'organic', seed: 5 }, 'organic', true)).toBe(6);
    expect(seedFor({ lastMode: 'grid', seed: 5 }, 'organic', true)).toBe(0);
    expect(seedFor({ lastMode: null, seed: 1 }, 'organic', true)).toBe(0);
  });

  it('a first Salon run is seed 0 whatever seed was left behind', () => {
    expect(seedFor({ lastMode: null, seed: 9 }, 'organic', false)).toBe(0);
    expect(seedFor({ lastMode: 'row', seed: 9 }, 'organic', false)).toBe(0);
  });

  it('Shuffle wraps on the size of the pool the last result reported', () => {
    expect(seedFor({ lastMode: 'organic', seed: 3 }, 'organic', true, 11)).toBe(4);
    expect(seedFor({ lastMode: 'organic', seed: 10 }, 'organic', true, 11)).toBe(0);
    // A seed left past a pool that has since shrunk comes back inside it.
    expect(seedFor({ lastMode: 'organic', seed: 20 }, 'organic', true, 4)).toBe(1);
    expect(seedFor({ lastMode: 'organic', seed: -1 }, 'organic', true, 4)).toBe(0);
    // No pool size known (after a reload, say): the seed counts on and the engine wraps it.
    expect(seedFor({ lastMode: 'organic', seed: 10 }, 'organic', true)).toBe(11);
    expect(seedFor({ lastMode: 'organic', seed: 10 }, 'organic', true, 0)).toBe(11);
    // A plain run never steps.
    expect(seedFor({ lastMode: 'organic', seed: 10 }, 'organic', false, 11)).toBe(10);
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

  it('a run that leaves every piece where it hung says nothing moved, and one that moves them does not', async () => {
    const engine = manualEngine();
    const { ui, session } = setup(addFrames(doorWall(), pile(4)), engine.runLayout);
    const first = session.run(WALL, 'grid');
    engine.answer(0, inARow(engine.jobs[0]!.job));
    expect(await first).toBe('committed');
    const moved = ui.getState().layout;
    expect(moved.status === 'done' && moved.summary.unchanged).toBeUndefined();
    // The same layout again: every piece is where it already hangs.
    const again = session.run(WALL, 'grid');
    engine.answer(1, inARow(engine.jobs[1]!.job));
    expect(await again).toBe('committed');
    const still = ui.getState().layout;
    expect(still.status === 'done' && still.summary.unchanged).toBe(true);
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

  it('a job the client superseded for one this session did not start (a fill) moves nothing and goes idle', async () => {
    const { store, ui, session } = setup(addFrames(doorWall(), pile(2)), () => Promise.resolve({ jobId: 1, superseded: true }));
    expect(await session.run(WALL, 'grid')).toBe('superseded');
    expect(labels(store)).toEqual([]);
    expect(ui.getState().layout.status).toBe('idle');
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
    expect(await session.run(WALL, 'organic')).toBe('error');
    expect(labels(store)).toEqual([]);
    expect(ui.getState().layout).toEqual({
      status: 'error',
      mode: 'organic',
      message: 'Organic couldn’t run: Layout worker failed: boom',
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

    await session.run(WALL, 'organic');
    expect(zone()).toEqual({ lastMode: 'organic', seed: 0 });
    await session.run(WALL, 'organic', { shuffle: true });
    await session.run(WALL, 'organic', { shuffle: true });
    expect(zone()).toEqual({ lastMode: 'organic', seed: 2 });
    // A plain run of the same mode reproduces the stored seed.
    await session.run(WALL, 'organic');
    expect(zone()).toEqual({ lastMode: 'organic', seed: 2 });
    await session.run(WALL, 'grid');
    expect(zone()).toEqual({ lastMode: 'grid', seed: 0 });
    await session.run(WALL, 'organic');
    expect(seeds).toEqual([0, 1, 2, 2, 0, 0]);

    // Shuffle ×2 and the runs around them are one undo step each.
    expect(labels(store)).toEqual([
      'Arrange 3 pieces: Organic',
      'Arrange 3 pieces: Organic',
      'Arrange 3 pieces: Organic',
      'Arrange 3 pieces: Grid',
      'Arrange 3 pieces: Organic',
    ]);
    // Undo walks the seed back with the pieces.
    store.getState().undo();
    expect(zone()).toEqual({ lastMode: 'grid', seed: 0 });
    store.getState().undo();
    expect(zone()).toEqual({ lastMode: 'organic', seed: 2 });
  });

  it("arranges at the look's gap", async () => {
    const engine = manualEngine();
    const doc = addFrames(doorWall(), pile(3));
    doc.look = { ...doc.look, density: 'airy', gap: inches(6) };
    const { session } = setup(doc, engine.runLayout, true);
    void session.run(WALL, 'mixed');
    expect(engine.jobs[0]?.job.opts.gap).toBe(inches(6));
    // Never under the wall's minimum gap.
    const tight = addFrames(doorWall(), pile(3));
    tight.look = { ...tight.look, density: null, gap: inches(1) };
    const second = manualEngine();
    void setup(tight, second.runLayout, true).session.run(WALL, 'mixed');
    expect(second.jobs[0]?.job.opts.gap).toBe(tight.constraints.minGap);
  });

  it("Grid's own horizontal and vertical gaps are never under the wall's minimum gap", async () => {
    const engine = manualEngine();
    const { session } = setup(addFrames(doorWall(), pile(3)), engine.runLayout, true);
    void session.run(WALL, 'grid', { gapX: inches(1), gapY: inches(5) });
    expect(engine.jobs[0]?.job.opts).toMatchObject({ gapX: inches(2), gapY: inches(5) });
  });

  it('Mixed with nothing movable says there is nothing to arrange', async () => {
    const engine = manualEngine();
    const { ui, session } = setup(addFrames(doorWall(), [{ id: 'a', x: 60, y: 30, w: 8, h: 10, locked: true }]), engine.runLayout);
    expect(await session.run(WALL, 'mixed')).toBe('nothing');
    expect(ui.getState().layout).toMatchObject({ status: 'error', message: NOTHING_TO_ARRANGE });
    expect(engine.jobs).toHaveLength(0);
  });

  it('Shuffle wraps on the pool of any mode, and a stored Salon is followed as Organic', async () => {
    const seeds: number[] = [];
    const { store, session } = setup(addFrames(doorWall(), pile(3)), (job) => {
      seeds.push(job.opts.seed);
      const shifted = inARow(job);
      const index = job.opts.seed % 2;
      return Promise.resolve({
        jobId: 1,
        ok: true,
        ms: 1,
        result: { ...shifted, placements: shifted.placements.map((p) => ({ ...p, y: sx(p.y - index * 32) })), variants: { index, count: 2 } },
      });
    });
    await session.run(WALL, 'grid');
    await session.run(WALL, 'grid', { shuffle: true });
    await session.run(WALL, 'grid', { shuffle: true });
    expect(seeds).toEqual([0, 1, 0]);
    // A wall last arranged in Salon (an older doc) repeats its seed when arranged in Organic.
    store.getState().commit('Old doc', (draft) => {
      draft.zone.lastMode = 'salon';
      draft.zone.seed = 1;
    });
    await session.run(WALL, 'organic');
    expect(seeds.at(-1)).toBe(1);
    expect(store.getState().doc.zone.lastMode).toBe('organic');
  });

  it('records a grid’s two gaps with the run, and clears them for the next mode', async () => {
    const engine = manualEngine();
    // A 1" minimum, so a 1" grid gap is allowed: grid gaps are never under the wall's minimum.
    const wall = addFrames(doorWall(), pile(2));
    wall.constraints = { ...wall.constraints, minGap: inches(1) };
    const { store, session } = setup(wall, engine.runLayout);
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
    // A 1" minimum, and the look's 2" gap.
    const wall = addFrames(doorWall(), pile(2));
    wall.constraints = { ...wall.constraints, minGap: inches(1) };
    wall.look = { ...wall.look, gap: inches(2), density: 'packed' };
    const { session } = setup(wall, engine.runLayout, true);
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
    expect(await session.run(WALL, 'organic')).toBe('committed');
    expect(store.getState().doc.zone).toMatchObject({ lastMode: 'organic', seed: 0 });
    expect(selectCollisions(store.getState().doc)).toEqual([]);
    const first = corners(store.getState().doc);
    expect(await session.run(WALL, 'organic', { shuffle: true })).toBe('committed');
    expect(store.getState().doc.zone).toMatchObject({ lastMode: 'organic', seed: 1 });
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
    expect(await session.run(WALL, 'organic')).toBe('committed');
    expect(store.getState().doc.zone).toMatchObject({ lastMode: 'organic', seed: 0 });
    const seen: number[] = [];
    for (let i = 0; i < 5; i++) {
      // The doc does not change between shuffles here, so keep the result current by hand.
      expect(await session.run(WALL, 'organic', { shuffle: true })).toBe('committed');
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
      draft.zone.lastMode = 'organic';
      draft.zone.seed = 9;
    });
    // No result yet in this session (a reload): the seed counts on, and the engine's index is what is kept.
    expect(await session.run(WALL, 'organic', { shuffle: true })).toBe('committed');
    expect(store.getState().doc.zone.seed).toBe(2);
    expect(await session.run(WALL, 'organic')).toBe('committed');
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
      draft.zone.lastMode = 'organic';
      draft.zone.seed = 3;
      draft.zone.gridGap = { x: sx(48), y: sx(64) };
    });
    expect(await session.run(WALL, 'organic', { shuffle: true })).toBe('committed');
    expect(summaryOf(ui).variants).toEqual({ index: 4, count: 16 });
    const zone = store.getState().doc.zone;
    expect(zone).toMatchObject({ lastMode: 'organic', seed: 4 });

    // Two pieces, Salon: a pool of one, at seed 0.
    const two: LayoutScope = { kind: 'selection', ids: [itemId('f1'), itemId('f2')] };
    expect(await session.run(two, 'organic')).toBe('committed');
    expect(summaryOf(ui)).toMatchObject({ seed: 0, variants: { index: 0, count: 1 } });
    expect(store.getState().doc.zone).toEqual(zone);
    // Nor does another mode on a selection change what the wall remembers.
    expect(await session.run(two, 'grid', { gapX: sx(32), gapY: sx(80) })).toBe('committed');
    expect(store.getState().doc.zone).toEqual(zone);

    // The wall's Shuffle goes on from 4, and does not wrap on the selection's pool of one.
    expect(await session.run(two, 'organic')).toBe('committed');
    expect(await session.run(WALL, 'organic', { shuffle: true })).toBe('committed');
    expect(summaryOf(ui).variants).toEqual({ index: 5, count: 16 });
    expect(store.getState().doc.zone).toMatchObject({ lastMode: 'organic', seed: 5 });
  });

  it('m8: Shuffle on a selection steps through the selection’s own pool, and starts again for another selection', async () => {
    // The fake engine puts a row at 75" (top 85"): the ceiling margin is set to the edge margin so that stays inside the area.
    const wall = addFrames(doorWall(), pile(6));
    wall.constraints = { ...wall.constraints, ceilingMargin: wall.constraints.edgeMargin };
    const { store, ui, session } = setup(wall, apart(() => 3));
    store.getState().commit('seed', (draft) => {
      draft.zone.lastMode = 'organic';
      draft.zone.seed = 2;
    });
    const three: LayoutScope = { kind: 'selection', ids: [itemId('f1'), itemId('f2'), itemId('f3')] };
    const seen: number[] = [];
    // The wall's stored seed is not where a selection starts.
    expect(await session.run(three, 'organic')).toBe('committed');
    seen.push(summaryOf(ui).seed);
    for (let i = 0; i < 4; i++) {
      expect(await session.run(three, 'organic', { shuffle: true })).toBe('committed');
      seen.push(summaryOf(ui).seed);
    }
    expect(seen).toEqual([0, 1, 2, 0, 1]);
    // A plain run of the same selection repeats the layout it is showing.
    expect(await session.run(three, 'organic')).toBe('committed');
    expect(summaryOf(ui).seed).toBe(1);
    // Other pieces: nothing to follow on from.
    expect(await session.run({ kind: 'selection', ids: [itemId('f4'), itemId('f5'), itemId('f6')] }, 'organic', { shuffle: true })).toBe('committed');
    expect(summaryOf(ui).seed).toBe(0);
    expect(store.getState().doc.zone).toMatchObject({ lastMode: 'organic', seed: 2 });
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
    // Grid has a pool too: with no count known, Shuffle is offered and the engine wraps.
    expect(hintsFor(WALL).shuffleBlocked).toBeNull();

    // Three pieces, Salon: the result carries what it was run on, and the selection's hints read it.
    expect(await session.run(three, 'organic')).toBe('committed');
    expect(summaryOf(ui).scope).toEqual({ kind: 'selection', key: layoutScopeKey(store.getState().doc, three) });
    expect(hintsFor(three)).toEqual({ lastMode: 'organic', shuffleMode: 'organic', shuffleBlocked: null, layoutHint: 'Layout 1 of 3' });
    // The wall's own are untouched by it: still Grid, no Shuffle, no layout count borrowed from the selection.
    expect(hintsFor(WALL)).toMatchObject({ lastMode: 'grid', shuffleMode: 'grid', layoutHint: null });
    // Other pieces selected: that result is not theirs.
    expect(hintsFor(others)).toEqual({ lastMode: null, shuffleMode: 'organic', shuffleBlocked: NEVER, layoutHint: null });

    // Shuffle steps the selection's own pool, and the hint with it.
    expect(await session.run(three, 'organic', { shuffle: true })).toBe('committed');
    expect(hintsFor(three).layoutHint).toBe('Layout 2 of 3');

    // After an undo there is no layout hint at all, for either scope, until the next run.
    store.getState().undo();
    expect(hintsFor(three)).toEqual({ lastMode: null, shuffleMode: 'organic', shuffleBlocked: NEVER, layoutHint: null });
    expect(hintsFor(WALL).layoutHint).toBeNull();
    expect(await session.run(three, 'organic')).toBe('committed');
    expect(hintsFor(three).layoutHint).toBe('Layout 1 of 3');
  });

  it('G7: a wall Salon run shows its count, and after an undo the wall keeps Shuffle but shows no count', async () => {
    const { store, ui, session } = setup(addFrames(doorWall(), pile(5)), apart(() => 7));
    const hints = () => {
      const { doc, revision } = store.getState();
      return shuffleHints('wall', doc.zone, shownFor(ui.getState().layout, revision, { kind: 'wall', key: '' }), 'never');
    };
    expect(await session.run(WALL, 'organic')).toBe('committed');
    expect(hints().layoutHint).toBe('Layout 1 of 7');
    expect(await session.run(WALL, 'organic', { shuffle: true })).toBe('committed');
    expect(hints().layoutHint).toBe('Layout 2 of 7');
    // Undo the shuffle: the wall is on layout 1 again, and the panel does not guess a count for it.
    store.getState().undo();
    expect(store.getState().doc.zone).toMatchObject({ lastMode: 'organic', seed: 0 });
    expect(hints()).toEqual({ lastMode: 'organic', shuffleMode: 'organic', shuffleBlocked: null, layoutHint: null });
  });

  it('m8: the pool size comes only from a result of the same kind of run', async () => {
    // The wall's pool is 16; a selection's result says 1. Neither is used to wrap the other.
    const { store, ui, session } = setup(addFrames(doorWall(), pile(5)), bySize);
    store.getState().commit('seed', (draft) => {
      draft.zone.lastMode = 'organic';
      draft.zone.seed = 15;
    });
    expect(await session.run(WALL, 'organic')).toBe('committed');
    expect(summaryOf(ui).variants).toEqual({ index: 15, count: 16 });
    // The last result is the wall's, pool 16: the wall's Shuffle wraps on it.
    expect(await session.run(WALL, 'organic', { shuffle: true })).toBe('committed');
    expect(store.getState().doc.zone.seed).toBe(0);
    // After a selection's result the wall's Shuffle has no pool size to go by: it counts on.
    expect(await session.run({ kind: 'selection', ids: [itemId('f1'), itemId('f2')] }, 'organic')).toBe('committed');
    const jobs: number[] = [];
    const spy = setup(store.getState().doc, (job) => {
      jobs.push(job.opts.seed);
      return bySize(job);
    });
    spy.ui.getState().setLayout(ui.getState().layout);
    expect(await spy.session.run(WALL, 'organic', { shuffle: true })).toBe('committed');
    expect(jobs).toEqual([1]);
  });

  it('the real engine: the hint’s layout number never passes the pool’s size', async () => {
    const { store, ui, session } = setup(addFrames(doorWall(), pile(3)), realEngine);
    expect(await session.run(WALL, 'organic')).toBe('committed');
    const first = ui.getState().layout;
    if (first.status !== 'done' || first.summary.variants === undefined) throw new Error('expected variants');
    const { count } = first.summary.variants;
    expect(first.summary.variants.index).toBe(0);
    for (let i = 1; i <= count + 1; i++) {
      await session.run(WALL, 'organic', { shuffle: true });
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
    for (const mode of ['organic', 'row'] as const) {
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
    const { store, ui, session } = setup(clusterWall({ layoutMode: 'organic', layoutSeed: 0 }), pooled);
    store.getState().commit('seed', (draft) => {
      draft.zone.lastMode = 'organic';
      draft.zone.seed = 5;
    });
    const scope = { kind: 'group', id: gid('g'), within: 'wall' } as const;
    expect(await session.run(scope, 'organic', { shuffle: true })).toBe('committed');
    expect(store.getState().doc.groups[gid('g')]).toMatchObject({ layoutMode: 'organic', layoutSeed: 1 });
    expect(await session.run(scope, 'organic', { shuffle: true })).toBe('committed');
    expect(store.getState().doc.groups[gid('g')]).toMatchObject({ layoutSeed: 0 });
    expect(store.getState().doc.zone).toMatchObject({ lastMode: 'organic', seed: 5 });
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

describe('layout session with areas', () => {
  const aid = (raw: string): AreaId => raw as AreaId;
  const areaScope = (raw: string) => ({ kind: 'area', id: aid(raw) }) as const;
  const r = (x: number, y: number, w: number, h: number) => rect(inches(x), inches(y), inches(w), inches(h));
  const withLayoutArea = (doc: WallDoc, id: string, name: string, at: ReturnType<typeof r>, kind: 'layout' | 'clear' = 'layout'): WallDoc => withArea(doc, createArea(doc, kind, at, name, () => id));

  /** Area `left` (50".."90" x 10".."70") holds `a` and `b`; `right` (100".."140") holds `c`; `out` is in neither. */
  function twoAreas(): WallDoc {
    const doc = addFrames(doorWall(), [
      { id: 'a', x: 55, y: 30, w: 8, h: 10 },
      { id: 'b', x: 70, y: 45, w: 11, h: 14 },
      { id: 'c', x: 110, y: 30, w: 8, h: 10 },
      { id: 'out', x: 92, y: 72, w: 8, h: 10 },
    ]);
    return withLayoutArea(withLayoutArea(doc, 'left', 'Left area', r(50, 10, 40, 60)), 'right', 'Right area', r(100, 10, 40, 60));
  }
  const rectOf = (doc: WallDoc, name: string) => doc.items[itemId(name)]?.rect ?? rect(0, 0, 0, 0);

  it('arranges the pieces in one area in one undo step, and saves the mode and seed on the area, not the wall', async () => {
    const { store, ui, session } = setup(twoAreas(), realEngine);
    const before = store.getState().doc;
    expect(await session.run(areaScope('left'), 'row')).toBe('committed');
    const after = store.getState().doc;
    // Only the area's own pieces moved, and they are inside it.
    for (const name of ['c', 'out']) expect(rectOf(after, name)).toEqual(rectOf(before, name));
    for (const name of ['a', 'b']) {
      expect(rectOf(after, name)).not.toEqual(rectOf(before, name));
      const piece = rectOf(after, name);
      expect(piece.x).toBeGreaterThanOrEqual(inches(50));
      expect(piece.x + piece.w).toBeLessThanOrEqual(inches(90));
    }
    expect(selectCollisions(after)).toEqual([]);
    expect(parseDoc(after)).toMatchObject({ ok: true });
    // One step, naming the area.
    expect(labels(store)).toEqual(['Arrange 2 pieces in Left area: Row']);
    // The area remembers; the wall's saved arrange state is untouched, and so is the other area.
    expect(after.areas[aid('left')]).toMatchObject({ layoutMode: 'row', layoutSeed: 0 });
    expect(after.areas[aid('right')]).toMatchObject({ layoutMode: null });
    expect(after.zone).toEqual(before.zone);
    expect(after.zone.lastMode).toBeNull();
    // The status is the area's, for its inspector; the selection is left alone.
    expect(ui.getState().layout).toMatchObject({ status: 'done', groupId: 'left', summary: { mode: 'row', pieces: 2, areaId: 'left', scope: { kind: 'area', key: 'left' } } });
    // The area's inspector shows it (G7); the panel's wall scope does not.
    const shown = ui.getState().layout;
    expect(shownFor(shown, store.getState().revision, { kind: 'area', key: 'left' })).not.toBeNull();
    expect(shownFor(shown, store.getState().revision, { kind: 'area', key: 'right' })).toBeNull();
    expect(shownFor(shown, store.getState().revision, { kind: 'wall', key: '' })).toBeNull();
    expect(ui.getState().selection).toEqual([]);
    store.getState().undo();
    expect(store.getState().doc.areas[aid('left')]).toMatchObject({ layoutMode: null, layoutSeed: 0 });
    expect(corners(store.getState().doc)).toEqual(corners(before));
  });

  it('keeps clear of keep-clear areas and of the pieces that stay in other areas', async () => {
    const doc = withLayoutArea(twoAreas(), 'hole', 'Hole', r(60, 30, 20, 20), 'clear');
    const { store, session } = setup(doc, realEngine);
    expect(await session.run(areaScope('left'), 'grid')).toBe('committed');
    const after = store.getState().doc;
    for (const name of ['a', 'b']) {
      const piece = rectOf(after, name);
      const apart = Math.max(piece.x - inches(80), inches(60) - (piece.x + piece.w), piece.y - inches(50), inches(30) - (piece.y + piece.h));
      expect(apart).toBeGreaterThanOrEqual(0);
    }
    expect(selectCollisions(after).filter((c) => c.kind === 'keep-clear')).toEqual([]);
  });

  it('a plain re-run repeats the area’s layout; Shuffle steps through its pool and advances the area’s seed only', async () => {
    const frames = mixedDozen().slice(0, 6).map((f, i) => ({ ...f, x: 30 + i * 3, y: 15 + i * 2 }));
    const doc = withLayoutArea(addFrames(doorWall(), frames), 'big', 'Big area', r(20, 10, 100, 70));
    const { store, ui, session } = setup(doc, realEngine);
    const wallZone = store.getState().doc.zone;
    expect(await session.run(areaScope('big'), 'organic')).toBe('committed');
    const first = store.getState().doc;
    const done = ui.getState().layout;
    if (done.status !== 'done') throw new Error('expected a result');
    const count = done.summary.variants?.count ?? 1;
    expect(first.areas[aid('big')]).toMatchObject({ layoutMode: 'organic', layoutSeed: 0 });
    // Again, not shuffled: the stored seed is used again.
    expect(await session.run(areaScope('big'), 'organic')).toBe('committed');
    expect(store.getState().doc.areas[aid('big')]?.layoutSeed).toBe(0);
    // Shuffle: the next layout in the area's pool.
    const arranged = store.getState().doc;
    expect(await session.run(areaScope('big'), 'organic', { shuffle: true })).toBe('committed');
    const shuffled = store.getState().doc;
    expect(count).toBeGreaterThan(1);
    expect(shuffled.areas[aid('big')]?.layoutSeed).toBe(1 % count);
    expect(corners(shuffled)).not.toEqual(corners(arranged));
    expect(shuffled.zone).toEqual(wallZone);
    // One undo step for the first run and one for Shuffle. The plain re-run left none: the pool no longer depends on the
    // order the app hands the pieces over in, so the same seed gives the same layout and nothing changed.
    expect(labels(store)).toEqual(['Arrange 6 pieces in Big area: Organic', 'Arrange 6 pieces in Big area: Organic']);
    expect(selectCollisions(shuffled)).toEqual([]);
  });

  it('a run in another mode starts from the best layout again', async () => {
    const { store, session } = setup(twoAreas(), realEngine);
    await session.run(areaScope('left'), 'row');
    await session.run(areaScope('left'), 'row', { shuffle: true });
    expect(await session.run(areaScope('left'), 'grid')).toBe('committed');
    expect(store.getState().doc.areas[aid('left')]).toMatchObject({ layoutMode: 'grid', layoutSeed: 0 });
  });

  it('reports pieces that do not fit under the area, names it, and moves nothing', async () => {
    const doc = withLayoutArea(addFrames(doorWall(), [{ id: 'a', x: 52, y: 20, w: 8, h: 10 }, { id: 'b', x: 52, y: 40, w: 8, h: 10 }, { id: 'c', x: 52, y: 55, w: 8, h: 10 }]), 'tight', 'Tight spot', r(50, 10, 14, 60));
    const { store, ui, session } = setup(doc, realEngine);
    const before = store.getState().doc;
    expect(await session.run(areaScope('tight'), 'row')).toBe('failed');
    expect(store.getState().doc).toBe(before);
    expect(store.getState().undoStack).toHaveLength(0);
    const state = ui.getState().layout;
    if (state.status !== 'failed') throw new Error('expected a failure');
    expect(state.groupId).toBe('tight');
    expect(state.failure).toMatchObject({ scope: { kind: 'area', id: 'tight' }, areaName: 'Tight spot', pieces: 3 });
    expect(describeFailure(state.failure, 'imperial').text).toMatch(/ than Tight spot has\.$/);
    // There is no "within the whole wall" for an area.
    expect(retryWithinWall(session, ui, state.failure)).toBeNull();
    expect(describeFailure(state.failure, 'imperial').wallAction).toBeNull();
  });

  it('says so when there is nothing in the area to arrange, and for an area that is gone or keeps clear', async () => {
    const doc = withLayoutArea(withLayoutArea(twoAreas(), 'empty', 'Empty area', r(10, 10, 20, 20)), 'hole', 'Hole', r(60, 30, 20, 20), 'clear');
    const { store, ui, session } = setup(doc, realEngine);
    for (const id of ['empty', 'hole', 'gone']) {
      expect(await session.run(areaScope(id), 'grid')).toBe('nothing');
      expect(ui.getState().layout).toMatchObject({ status: 'error', message: NOTHING_IN_AREA_TO_ARRANGE, groupId: id });
    }
    expect(store.getState().undoStack).toHaveLength(0);
  });

  it('a locked piece in the area stays, and is counted', async () => {
    const doc = twoAreas();
    const locked = { ...doc, items: { ...doc.items, [itemId('a')]: { ...(doc.items[itemId('a')] as GalleryItem), locked: true } } };
    const { store, ui, session } = setup(locked, realEngine);
    expect(await session.run(areaScope('left'), 'row')).toBe('committed');
    expect(rectOf(store.getState().doc, 'a')).toEqual(rectOf(locked, 'a'));
    expect(ui.getState().layout).toMatchObject({ status: 'done', summary: { pieces: 1, lockedLeft: 1 } });
  });

  it('is dropped when the doc changed while the engine worked', async () => {
    const engine = manualEngine();
    const { store, ui, session } = setup(twoAreas(), engine.runLayout);
    const run = session.run(areaScope('left'), 'row');
    store.getState().commit('Edit', (draft) => {
      draft.name = 'Renamed';
    });
    engine.answerForReal(0);
    expect(await run).toBe('stale');
    expect(ui.getState().layout).toEqual({ status: 'idle' });
    expect(store.getState().doc.areas[aid('left')]).toMatchObject({ layoutMode: null });
  });
});

describe('layout session: the whole wall over layout areas', () => {
  const r = (x: number, y: number, w: number, h: number) => rect(inches(x), inches(y), inches(w), inches(h));
  const withLayoutArea = (doc: WallDoc, id: string, name: string, at: ReturnType<typeof r>): WallDoc => withArea(doc, createArea(doc, 'layout', at, name, () => id));
  const BETWEEN = 'Between the doors';
  const RIGHT = 'Right of the door';

  /** The default room (two layout areas, a locked TV) with twelve mixed frames piled up on it. */
  const room = (): WallDoc => addFrames(createDefaultWall(), mixedDozen());
  const areasOf = (doc: WallDoc) => doc.areaOrder.map((id) => doc.areas[id] as WallDoc['areas'][AreaId]);
  const frames = (doc: WallDoc) => doc.itemOrder.map((id) => doc.items[id] as GalleryItem).filter((item) => item.type === 'frame');
  const tvOf = (doc: WallDoc) => doc.itemOrder.map((id) => doc.items[id] as GalleryItem).find((item) => item.type === 'tv') as GalleryItem;
  const summaryOf = (ui: UiStore) => {
    const { layout } = ui.getState();
    if (layout.status !== 'done') throw new Error(`expected a result, got ${layout.status}`);
    return layout.summary;
  };
  /** Which area (by name) holds each frame, or null for one in none. */
  const homes = (doc: WallDoc): Array<string | null> =>
    frames(doc).map((frame) => areasOf(doc).find((area) => contains(area.rect, frame.rect))?.name ?? null);
  /**
   * The frames' rectangles, sorted: the layout, without saying which of two equal frames is where
   * (a re-run reads the pieces in the order they now sit in, so equal ones may swap places).
   */
  const layoutOf = (doc: WallDoc): string[] => frames(doc).map((frame) => JSON.stringify(frame.rect)).sort();
  /** A real engine that remembers the jobs it was given. */
  function recording() {
    const jobs: LayoutJob[] = [];
    return {
      jobs,
      runLayout: (job: LayoutJob): Promise<LayoutOutcome> => {
        jobs.push(job);
        return realEngine(job);
      },
    };
  }

  it('Salon on the default room with twelve mixed frames: both areas used, the TV where it was, one undo step', async () => {
    const engine = recording();
    const { store, session, invalid } = setup(room(), engine.runLayout);
    const before = store.getState().doc;
    expect(await session.run(WALL, 'organic')).toBe('committed');
    expect(invalid).toEqual([]);

    const after = store.getState().doc;
    // One job, over both areas.
    expect(engine.jobs).toHaveLength(1);
    expect(engine.jobs[0]?.areas?.map((area) => area.id)).toEqual(after.areaOrder);
    expect(engine.jobs[0]?.zone).toBeUndefined();
    // Every frame is wholly inside one of the two areas, and each area has some.
    const where = homes(after);
    expect(where.every((name) => name === BETWEEN || name === RIGHT)).toBe(true);
    expect(new Set(where)).toEqual(new Set([BETWEEN, RIGHT]));
    // The locked TV did not move, and nothing is marked as colliding.
    expect(tvOf(after).rect).toEqual(tvOf(before).rect);
    expect(selectCollisions(after)).toEqual([]);
    // One undo step puts everything back.
    expect(labels(store)).toEqual(['Arrange 12 pieces: Organic']);
    store.getState().undo();
    expect(corners(store.getState().doc)).toEqual(corners(before));
  });

  it('writes each area’s seed (the layout it is at in its own pool) and the wall’s mode, seed and gaps', async () => {
    const { store, ui, session } = setup(room(), realEngine);
    expect(await session.run(WALL, 'organic')).toBe('committed');
    const summary = summaryOf(ui);
    const doc = store.getState().doc;
    expect(summary.areas?.map((area) => area.name)).toEqual([BETWEEN, RIGHT]);
    // It is the wall's run, shown beside the wall scope, and its hint counts the combinations of the areas' layouts.
    expect(summary.scope).toEqual({ kind: 'wall', key: '' });
    const hints = shuffleHints('wall', doc.zone, shownFor(ui.getState().layout, store.getState().revision, summary.scope), 'never', true);
    expect(hints.shuffleBlocked).toBeNull();
    expect(hints.layoutHint).toMatch(/^Layout 1 of \d+$/);
    for (const entry of summary.areas ?? []) {
      expect(entry.pieces).toBeGreaterThan(0);
      expect(entry.variants).toBeDefined();
      expect(doc.areas[entry.id]?.layoutSeed).toBe(entry.variants?.index);
    }
    // The areas keep following the run's mode: nothing is written to layoutMode.
    expect(areasOf(doc).map((area) => area.layoutMode)).toEqual([null, null]);
    expect(doc.zone).toMatchObject({ lastMode: 'organic', gridGap: null });
    // The summary says where the pieces went, and has no "Layout N of M" of its own.
    expect(summary.variants).toBeUndefined();
    expect(summary.pieces).toBe(12);
    const lines = describeSummary(summary, 'imperial');
    expect(lines[0]).toBe('Arranged 12 pieces.');
    const placed = (summary.areas ?? []).map((area) => `${area.pieces} in ${area.name}`).join(', ');
    expect(lines).toContain(`${placed}.`);
    expect(placed).toContain(BETWEEN);
    expect(placed).toContain(RIGHT);
    expect(summary.areas?.reduce((n, area) => n + area.pieces, 0)).toBe(12);
  });

  it('a plain re-run repeats each area’s layout; Shuffle changes at least one placement and sets the seeds of the next combination', async () => {
    const { store, ui, session } = setup(room(), realEngine);
    expect(await session.run(WALL, 'organic')).toBe('committed');
    const first = layoutOf(store.getState().doc);
    const pools = Object.fromEntries((summaryOf(ui).areas ?? []).map((area) => [area.id, area.variants?.count ?? 0]));
    const seeds = (): number[] => areasOf(store.getState().doc).map((area) => area.layoutSeed);
    const seeded = seeds();

    expect(await session.run(WALL, 'organic')).toBe('committed');
    expect(layoutOf(store.getState().doc)).toEqual(first);
    expect(seeds()).toEqual(seeded);

    expect(await session.run(WALL, 'organic', { shuffle: true })).toBe('committed');
    expect(layoutOf(store.getState().doc)).not.toEqual(first);
    // Shuffle steps to the next combination of the two areas' layouts.
    const poolList = areasOf(store.getState().doc).map((area) => pools[area.id] ?? 0);
    poolList.forEach((pool) => expect(pool).toBeGreaterThan(1));
    expect(seeded).toEqual(comboSeeds(0, poolList));
    expect(seeds()).toEqual(comboSeeds(1, poolList));
    // One undo step for the first run and one for Shuffle; the repeat changed nothing, so it left none.
    expect(labels(store)).toEqual(['Arrange 12 pieces: Organic', 'Arrange 12 pieces: Organic']);
    expect(store.getState().doc.zone.lastMode).toBe('organic');
    // Every frame is still in an area.
    expect(homes(store.getState().doc).every((name) => name !== null)).toBe(true);
  });

  it('Shuffle over the areas shows every combination of their layouts once before the first comes back', async () => {
    const { store, ui, session } = setup(room(), realEngine);
    expect(await session.run(WALL, 'organic')).toBe('committed');
    const pools = (summaryOf(ui).areas ?? []).map((area) => area.variants?.count ?? 1);
    const count = comboCount(pools);
    const seen: string[] = [areasOf(store.getState().doc).map((area) => area.layoutSeed).join(',')];
    for (let i = 0; i < count; i++) {
      expect(await session.run(WALL, 'organic', { shuffle: true })).toBe('committed');
      seen.push(areasOf(store.getState().doc).map((area) => area.layoutSeed).join(','));
    }
    expect(new Set(seen.slice(0, count)).size).toBe(count);
    expect(seen[count]).toBe(seen[0]);
  });

  it('areas close enough to affect each other: Shuffle steps each area by one, and the hint claims no count', async () => {
    // The first area widened to end 1" short of the second: within the 2" gap, so pieces placed in one are obstacles for
    // the other, and the second area's pool depends on the first's layout.
    const base = room();
    const [first, second] = base.areaOrder as [AreaId, AreaId];
    const a = base.areas[first] as WallDoc['areas'][AreaId];
    const b = base.areas[second] as WallDoc['areas'][AreaId];
    const doc = { ...base, areas: { ...base.areas, [first]: { ...a, rect: { ...a.rect, w: sx(b.rect.x - a.rect.x - inches(1)) } } } };
    expect(areasCanCombine(base)).toBe(true);
    expect(areasCanCombine(doc)).toBe(false);
    const { store, ui, session } = setup(doc, realEngine);
    expect(await session.run(WALL, 'organic')).toBe('committed');
    const shown = shownFor(ui.getState().layout, store.getState().revision, summaryOf(ui).scope);
    expect(shuffleHints('wall', store.getState().doc.zone, shown, 'never', true, areasCanCombine(store.getState().doc)).layoutHint).toBe(SHUFFLE_STEPS_AREAS);
    // Each Shuffle moves each area one on in its own pool (the pools of the result on show). Walked past the first
    // area's wrap, where the next combination would instead step the second area by its own digit.
    const steps = (summaryOf(ui).areas?.[0]?.variants?.count ?? 1) + 1;
    for (let s = 0; s < steps; s++) {
      const pools = (summaryOf(ui).areas ?? []).map((area) => Math.max(1, area.variants?.count ?? 1));
      const before = areasOf(store.getState().doc).map((area) => area.layoutSeed);
      expect(await session.run(WALL, 'organic', { shuffle: true })).toBe('committed');
      expect(areasOf(store.getState().doc).map((area) => area.layoutSeed), `step ${s}`).toEqual(before.map((seed, i) => (seed + 1) % pools[i]!));
      expect(selectCollisions(store.getState().doc)).toEqual([]);
    }
  });

  it("the run's own gap decides whether areas can combine: a gap wider than the space between them steps each area by one", async () => {
    const base = room();
    const [first, second] = base.areaOrder as [AreaId, AreaId];
    const a = base.areas[first] as WallDoc['areas'][AreaId];
    const b = base.areas[second] as WallDoc['areas'][AreaId];
    const wide = sx(b.rect.x - (a.rect.x + a.rect.w) + inches(1));
    expect(areasCanCombine(base)).toBe(true);
    expect(areasCanCombine(base, wide)).toBe(false);
    const { store, ui, session } = setup(base, realEngine);
    expect(await session.run(WALL, 'organic')).toBe('committed');
    const doc = store.getState().doc;
    const shown = summaryOf(ui).areas?.map((entry) => ({ ...entry }));
    expect(shown).toBeDefined();
    const pools = Object.fromEntries((shown ?? []).map((entry) => [entry.id, entry.variants?.count ?? 1]));
    expect(areaSeedsFor(doc, 'organic', true, pools, shown, wide)).toEqual(areaSeedsFor(doc, 'organic', true, pools));
    expect(shuffleHints('wall', doc.zone, shownFor(ui.getState().layout, store.getState().revision, summaryOf(ui).scope), 'never', true, areasCanCombine(doc, wide)).layoutHint).toBe(SHUFFLE_STEPS_AREAS);
  });

  it('another mode starts every area from its first layout again', async () => {
    const { store, session } = setup(room(), realEngine);
    await session.run(WALL, 'organic');
    await session.run(WALL, 'organic', { shuffle: true });
    expect(await session.run(WALL, 'grid')).toBe('committed');
    expect(areasOf(store.getState().doc).map((area) => area.layoutSeed)).toEqual([0, 0]);
    expect(store.getState().doc.zone).toMatchObject({ lastMode: 'grid', seed: 0 });
  });

  it('an area with its own mode and gap is arranged that way, and keeps its mode', async () => {
    const engine = recording();
    const base = room();
    const [first] = base.areaOrder;
    const doc = { ...base, areas: { ...base.areas, [first as AreaId]: { ...(base.areas[first as AreaId] as WallDoc['areas'][AreaId]), layoutMode: 'grid' as const, gap: inches(3) } } };
    const { store, ui, session } = setup(doc, engine.runLayout);
    expect(await session.run(WALL, 'organic')).toBe('committed');
    expect(engine.jobs[0]?.areas?.map((area) => [area.mode, area.gap])).toEqual([
      ['grid', inches(3)],
      ['organic', undefined],
    ]);
    expect(store.getState().doc.areas[first as AreaId]?.layoutMode).toBe('grid');
    expect(summaryOf(ui).gap).toBeLessThanOrEqual(inches(3));
    expect(selectCollisions(store.getState().doc)).toEqual([]);
  });

  it("a whole-wall Mixed run over layout areas runs each area in its own mode, or the wall's layout", async () => {
    const engine = manualEngine();
    const base = room();
    const [first] = base.areaOrder;
    // An area saved in Salon, before the look (an older doc), runs as Organic.
    const doc = { ...base, areas: { ...base.areas, [first as AreaId]: { ...(base.areas[first as AreaId] as WallDoc['areas'][AreaId]), layoutMode: 'salon' as const } } };
    const { session } = setup(doc, engine.runLayout);
    void session.run(WALL, 'mixed');
    const job = engine.jobs[0]?.job;
    expect(job?.areas?.map((area) => area.mode)).toEqual(['organic', 'mixed']);
    expect(job?.opts).toMatchObject({ mode: 'mixed', spread: true });
  });

  it('a piece too big for any area: failed with the no-area message, nothing moved, nothing to undo', async () => {
    // Alone outside the areas: among many outside, as a fill hangs them, the wall would be arranged as one space.
    const doc = addFrames(createDefaultWall(), [
      { id: 'a', x: 20, y: 40, w: 8, h: 10 },
      { id: 'huge', x: 60, y: 20, w: 120, h: 70 },
    ]);
    const { store, ui, session } = setup(doc, realEngine);
    const before = corners(store.getState().doc);
    expect(await session.run(WALL, 'organic')).toBe('failed');
    expect(corners(store.getState().doc)).toEqual(before);
    expect(store.getState().undoStack).toHaveLength(0);
    const state = ui.getState().layout;
    if (state.status !== 'failed') throw new Error('expected a failure');
    expect(state.failure).toMatchObject({ scope: { kind: 'wall' }, tooBigForAnyArea: 1 });
    expect(describeFailure(state.failure, 'imperial')).toEqual({
      text: '1 piece is too big for any layout area.',
      advice: 'Enlarge an area, or remove the areas to arrange across the whole wall.',
      gapAction: null,
      wallAction: null,
    });
  });

  it('an area that cannot be arranged is named, and the gap that fits re-runs the whole wall at that gap', async () => {
    const jobs: LayoutJob[] = [];
    const failing: AreasResult = {
      ok: false,
      reason: 'overflow',
      overflowW: sx(inches(10)),
      overflowH: sx(0),
      unplaced: ['m1', 'm2'],
      suggestion: { gapThatFits: sx(inches(1)), zoneGrowth: null },
      areaId: null,
    };
    const named = (id: string | null): AreasResult => ({ ...failing, areaId: id });
    let answer: AreasResult = named('x');
    const doc = room();
    const rightId = doc.areaOrder[1] as string;
    answer = named(rightId);
    const engine = (job: LayoutJob): Promise<LayoutOutcome> => {
      jobs.push(job);
      return jobs.length === 1 ? Promise.resolve({ jobId: 1, ok: true, areas: answer, ms: 1 }) : realEngine(job);
    };
    const { store, ui, session } = setup(doc, engine);
    expect(await session.run(WALL, 'organic')).toBe('failed');
    const state = ui.getState().layout;
    if (state.status !== 'failed') throw new Error('expected a failure');
    expect(state.failure).toMatchObject({ areaName: RIGHT, pieces: 2, scope: { kind: 'wall' } });
    expect(describeFailure(state.failure, 'imperial').text).toMatch(/than Right of the door has\.$/);
    expect(describeFailure(state.failure, 'imperial').wallAction).toBeNull();
    expect(store.getState().undoStack).toHaveLength(0);

    await retryWithGapThatFits(session, ui, state.failure);
    expect(jobs[1]?.opts.gap).toBe(inches(1));
    expect(jobs[1]?.areas).toHaveLength(2);
    expect(labels(store)).toEqual(['Arrange 12 pieces: Organic']);
  });

  it('a gap that fits is not offered when the failing area has a gap of its own, which would overrule it', async () => {
    const base = room();
    const [, second] = base.areaOrder;
    const doc = { ...base, areas: { ...base.areas, [second as AreaId]: { ...(base.areas[second as AreaId] as WallDoc['areas'][AreaId]), gap: inches(2) } } };
    const failing: AreasResult = { ok: false, reason: 'overflow', overflowW: sx(8), overflowH: sx(0), unplaced: ['m1'], suggestion: { gapThatFits: sx(inches(1)), zoneGrowth: null }, areaId: second as string };
    const { ui, session } = setup(doc, () => Promise.resolve({ jobId: 1, ok: true, areas: failing, ms: 1 }));
    expect(await session.run(WALL, 'organic')).toBe('failed');
    const state = ui.getState().layout;
    if (state.status !== 'failed') throw new Error('expected a failure');
    expect(state.failure.gapThatFits).toBeNull();
  });

  it('refuses a result with a piece outside its area, and moves nothing', async () => {
    const { store, ui, session, invalid } = setup(room(), (job) =>
      realEngine(job).then((outcome) => {
        if (isSuperseded(outcome) || !isAreasDone(outcome) || !outcome.areas.ok) return outcome;
        const [first, ...rest] = outcome.areas.placements;
        if (first === undefined) return outcome;
        return { ...outcome, areas: { ...outcome.areas, placements: [{ ...first, x: sx(first.x + inches(300)) }, ...rest] } };
      }),
    );
    const before = corners(store.getState().doc);
    expect(await session.run(WALL, 'organic')).toBe('invalid');
    expect(invalid).toHaveLength(1);
    expect(ui.getState().layout).toMatchObject({ status: 'error', message: INVALID_LAYOUT });
    expect(corners(store.getState().doc)).toEqual(before);
    expect(store.getState().undoStack).toHaveLength(0);
  });

  it('a worker that answers an areas job with a zone result is an error', async () => {
    const { store, ui, session } = setup(room(), () => Promise.resolve({ jobId: 1, ok: true, result: { ok: true, placements: [], warnings: [] }, ms: 1 }));
    expect(await session.run(WALL, 'organic')).toBe('error');
    expect(ui.getState().layout).toMatchObject({ status: 'error' });
    expect(store.getState().undoStack).toHaveLength(0);
  });

  it('overlapping layout areas are skipped, the rest are used, and the summary says so', async () => {
    const base = room();
    // A third area on top of "Between the doors": both are left out, "Right of the door" is used.
    const doc = withLayoutArea(base, 'over', 'Overlap', r(80, 12, 40, 40));
    const engine = recording();
    const { store, ui, session } = setup(doc, engine.runLayout);
    expect(await session.run(WALL, 'organic')).toBe('committed');
    expect(engine.jobs[0]?.areas?.map((area) => area.id)).toEqual([base.areaOrder[1]]);
    const summary = summaryOf(ui);
    expect(summary.skippedAreas).toBe(true);
    expect(summary.areas?.map((area) => area.name)).toEqual([RIGHT]);
    const lines = describeSummary(summary, 'imperial');
    expect(lines).toContain('Overlapping areas were skipped.');
    expect(lines).toContain('12 in Right of the door.');
    expect(homes(store.getState().doc).every((name) => name === RIGHT)).toBe(true);
  });

  it('with every layout area overlapped it is the single-zone run, with the warning line', async () => {
    const doc = withLayoutArea(withLayoutArea(addFrames(doorWall(), mixedDozen()), 'one', 'One', r(20, 10, 60, 60)), 'two', 'Two', r(60, 10, 60, 60));
    const engine = recording();
    const { store, ui, session } = setup(doc, engine.runLayout);
    expect(await session.run(WALL, 'organic')).toBe('committed');
    expect(engine.jobs[0]?.areas).toBeUndefined();
    // One zone: an Organic run spreads, in the layout area.
    expect(engine.jobs[0]?.zone).toEqual(selectLayoutArea(doc));
    const summary = summaryOf(ui);
    expect(summary.areas).toBeUndefined();
    expect(summary.variants).toBeDefined();
    expect(describeSummary(summary, 'imperial')).toContain('Overlapping areas were skipped.');
    // The areas' own seeds are not touched, and the wall's are written as ever.
    expect(areasOf(store.getState().doc).map((area) => area.layoutSeed)).toEqual(areasOf(doc).map((area) => area.layoutSeed));
    expect(store.getState().doc.zone).toMatchObject({ lastMode: 'organic', seed: summary.variants?.index });
  });

  it('a wall with no layout areas is arranged exactly as before: one zone, the wall’s own seed, no areas in the summary', async () => {
    const doc = addFrames(doorWall(), mixedDozen());
    const engine = recording();
    const { store, ui, session } = setup(doc, engine.runLayout);
    expect(await session.run(WALL, 'organic')).toBe('committed');
    expect(engine.jobs[0]).toMatchObject({ zone: selectLayoutArea(doc) });
    expect(engine.jobs[0]?.areas).toBeUndefined();
    const summary = summaryOf(ui);
    expect(summary.areas).toBeUndefined();
    expect(summary.skippedAreas).toBeUndefined();
    expect(summary.variants).toEqual({ index: 0, count: expect.any(Number) });
    expect(describeSummary(summary, 'imperial')).toEqual(['Arranged 12 pieces.']);
    expect(labels(store)).toEqual(['Arrange 12 pieces: Organic']);
    // The same pieces, the same engine call by hand, the same places.
    const built = buildLayoutRequest(doc, WALL, { mode: 'organic', seed: 0 });
    if (!built.ok) throw new Error('expected a request');
    const direct = distribute(built.items, built.obstacles, built.zone, built.opts);
    if (!direct.ok) throw new Error('expected a layout');
    const moved = corners(store.getState().doc);
    for (const p of direct.placements) expect(moved[p.id]).toEqual([p.x / 16, p.y / 16]);
  });

  it('a selection run on a wall with layout areas is one zone and leaves the areas’ seeds alone', async () => {
    const engine = recording();
    const start = room();
    const { store, session } = setup(start, engine.runLayout);
    expect(await session.run({ kind: 'selection', ids: [itemId('m1'), itemId('m2'), itemId('m3')] }, 'organic')).toBe('committed');
    expect(engine.jobs[0]?.areas).toBeUndefined();
    expect(areasOf(store.getState().doc).map((area) => area.layoutSeed)).toEqual(areasOf(start).map((area) => area.layoutSeed));
  });

  it('a new area on a wall already arranged in that mode starts from layout 0, not 1', async () => {
    const engine = recording();
    const { store, ui, session } = setup(addFrames(doorWall(), mixedDozen()), engine.runLayout);
    expect(await session.run(WALL, 'organic')).toBe('committed');
    expect(store.getState().doc.zone).toMatchObject({ lastMode: 'organic', seed: 0 });
    const added = addSuggestedAreas(store);
    expect(added.length).toBeGreaterThan(0);
    expect(areasOf(store.getState().doc).map((area) => area.layoutSeed)).toEqual(added.map(() => 0));
    expect(await session.run(WALL, 'organic')).toBe('committed');
    const job = engine.jobs[1];
    expect(job?.areas?.map((area) => area.id)).toEqual(added);
    expect(job?.areas?.map((area) => area.seed)).toEqual(added.map(() => 0));
    for (const entry of summaryOf(ui).areas ?? []) expect(entry.variants?.index).toBe(0);
  });

  describe('a TV in the run never moves', () => {
    const tvAt = (doc: WallDoc, locked: boolean): WallDoc => {
      const tv = createTv(rect(inches(100), inches(40), inches(40), inches(24)), { id: itemId('tv'), label: 'TV 1', locked });
      return { ...doc, items: { ...doc.items, [tv.id]: tv }, itemOrder: [...doc.itemOrder, tv.id] };
    };

    it('an unlocked TV stays, frames keep the TV clearance from it, and the summary counts it as a TV, not a locked piece', async () => {
      const start = tvAt(addFrames(doorWall(), mixedDozen()), false);
      const { store, ui, session } = setup(start, realEngine);
      expect(await session.run(WALL, 'organic')).toBe('committed');
      const after = store.getState().doc;
      expect(tvOf(after).rect).toEqual(tvOf(start).rect);
      expect(selectCollisions(after)).toEqual([]);
      const summary = summaryOf(ui);
      expect(summary).toMatchObject({ pieces: 12, lockedLeft: 0, tvsLeft: 1 });
      const lines = describeSummary(summary, 'imperial');
      expect(lines).toContain('1 TV stayed put.');
      expect(lines.join(' ')).not.toContain('locked');
      expect(labels(store)).toEqual(['Arrange 12 pieces: Organic']);
    });

    it('a locked TV is still counted as a locked piece', async () => {
      const { ui, session } = setup(tvAt(addFrames(doorWall(), mixedDozen()), true), realEngine);
      expect(await session.run(WALL, 'organic')).toBe('committed');
      expect(summaryOf(ui)).toMatchObject({ lockedLeft: 1 });
      expect(summaryOf(ui).tvsLeft).toBeUndefined();
      expect(describeSummary(summaryOf(ui), 'imperial')).toContain('1 locked piece stayed put.');
    });

    it('over layout areas it stays too', async () => {
      const start = tvAt(room(), false);
      const { store, ui, session } = setup(start, realEngine);
      expect(await session.run(WALL, 'organic')).toBe('committed');
      expect(tvOf(store.getState().doc).rect).toEqual(tvOf(start).rect);
      expect(summaryOf(ui).tvsLeft).toBe(1);
    });

    it('a TV alone is nothing to arrange, and the message says why', async () => {
      const { store, ui, session } = setup(tvAt(doorWall(), false), realEngine);
      expect(await session.run(WALL, 'organic')).toBe('nothing');
      expect(ui.getState().layout).toMatchObject({ status: 'error', message: NOTHING_TO_ARRANGE_TV });
      expect(await session.run({ kind: 'selection', ids: [itemId('tv')] }, 'organic')).toBe('nothing');
      expect(ui.getState().layout).toMatchObject({ status: 'error', message: NOTHING_SELECTED_TO_ARRANGE_TV });
      expect(store.getState().undoStack).toHaveLength(0);
    });
  });

  it('when areas are arranged in different modes the summary and the undo label say so', async () => {
    const base = room();
    const [first] = base.areaOrder;
    const doc = { ...base, areas: { ...base.areas, [first as AreaId]: { ...(base.areas[first as AreaId] as WallDoc['areas'][AreaId]), layoutMode: 'grid' as const } } };
    const { store, ui, session } = setup(doc, realEngine);
    expect(await session.run(WALL, 'organic')).toBe('committed');
    const summary = summaryOf(ui);
    expect(summary.areas?.map((area) => area.mode)).toEqual(['grid', 'organic']);
    const [one, two] = summary.areas ?? [];
    expect(describeSummary(summary, 'imperial')).toContain(`${one?.pieces} in ${BETWEEN} (Grid), ${two?.pieces} in ${RIGHT}.`);
    expect(labels(store)).toEqual(['Arrange 12 pieces: Grid and Organic']);
  });

  it('an area’s own mode, set by an area run, goes back to following the wall in one undo step', async () => {
    const engine = recording();
    const base = room();
    const [first] = base.areaOrder as [AreaId, AreaId];
    const { store, ui, session } = setup(base, engine.runLayout);
    expect(await session.run({ kind: 'area', id: first }, 'grid')).toBe('committed');
    expect(store.getState().doc.areas[first]?.layoutMode).toBe('grid');
    // The whole wall keeps arranging that area in its own mode, and says so.
    expect(await session.run(WALL, 'organic')).toBe('committed');
    expect(engine.jobs.at(-1)?.areas?.map((area) => area.mode)).toEqual(['grid', 'organic']);
    expect(describeSummary(summaryOf(ui), 'imperial').some((line) => line.includes('(Grid)'))).toBe(true);

    const steps = store.getState().undoStack.length;
    updateArea(store, first, { mode: null });
    expect(store.getState().doc.areas[first]?.layoutMode).toBeNull();
    expect(store.getState().undoStack.length).toBe(steps + 1);
    // One undo brings the area's own mode back, one redo clears it again.
    store.getState().undo();
    expect(store.getState().doc.areas[first]?.layoutMode).toBe('grid');
    store.getState().redo();
    expect(store.getState().doc.areas[first]?.layoutMode).toBeNull();
    expect(await session.run(WALL, 'organic')).toBe('committed');
    expect(engine.jobs.at(-1)?.areas?.map((area) => area.mode)).toEqual(['organic', 'organic']);
    expect(describeSummary(summaryOf(ui), 'imperial').some((line) => line.includes('(Grid)'))).toBe(false);
  });

  it('an area above the ceiling margin: the area run says so, and a whole-wall run skips it and names it', async () => {
    const doc = withLayoutArea(room(), 'strip', 'Ceiling strip', r(100, 88, 30, 11));
    const { store, ui, session } = setup(doc, realEngine);
    expect(await session.run({ kind: 'area', id: 'strip' as AreaId }, 'organic')).toBe('nothing');
    expect(ui.getState().layout).toMatchObject({ status: 'error', message: AREA_ABOVE_CEILING_MARGIN });
    expect(AREA_ABOVE_CEILING_MARGIN).toBe('This area is above the ceiling margin. Move it down or make the ceiling margin smaller.');

    expect(await session.run(WALL, 'organic')).toBe('committed');
    const summary = summaryOf(ui);
    expect(summary.skippedAboveCeiling).toEqual(['Ceiling strip']);
    expect(summary.areas?.map((area) => area.name)).toEqual([BETWEEN, RIGHT]);
    expect(describeSummary(summary, 'imperial')).toContain('Skipped Ceiling strip: it is above the ceiling margin.');
    expect(store.getState().undoStack).toHaveLength(1);
  });

  it('Shuffle over areas does not advance the wall’s own seed, so removing the areas leaves layout 0', async () => {
    const { store, ui, session } = setup(room(), realEngine);
    expect(await session.run(WALL, 'organic')).toBe('committed');
    for (let i = 0; i < 3; i++) {
      expect(await session.run(WALL, 'organic', { shuffle: true })).toBe('committed');
      expect(store.getState().doc.zone).toMatchObject({ lastMode: 'organic', seed: 0 });
    }
    // The areas go; the first plain run repeats the wall's seed, which is the best layout.
    for (const id of [...store.getState().doc.areaOrder]) removeArea(store, id);
    expect(await session.run(WALL, 'organic')).toBe('committed');
    expect(summaryOf(ui).variants?.index).toBe(0);
    expect(store.getState().doc.zone.seed).toBe(0);
  });

  it('the pieces in each area add up to the headline: a group counts as one, in the headline and in its area', async () => {
    const made = groupItems(room(), ['m1', 'm2', 'm3'], () => 'g');
    if (!made.ok) throw new Error(made.message);
    const { ui, session } = setup(made.doc, realEngine);
    expect(await session.run(WALL, 'organic')).toBe('committed');
    const summary = summaryOf(ui);
    // Nine frames and one group of three: ten blocks, and a group is one in the headline and in its area.
    expect(summary.pieces).toBe(10);
    expect(summary.areas?.reduce((n, area) => n + area.pieces, 0)).toBe(summary.pieces);
    expect(describeSummary(summary, 'imperial')[0]).toBe('Arranged 10 pieces.');
  });
});

describe('layout session on a stairs wall', () => {
  /** A `width` x `height` wall with the default stairs (34" rail) rising right from 40", and `frames`. */
  function stairsWall(width: number, height: number, frames: ReadonlyArray<readonly [number, number]>, x = 40): { doc: WallDoc; stairs: StairsFixture } {
    const doc = createEmptyDoc({ now: '2026-12-03T09:00:00.000Z' });
    doc.wall = { ...doc.wall, width: inches(width), heightLeft: inches(height), heightRight: inches(height) };
    const stairs = createStairs(inches(x), { id: fixtureId('stairs') });
    doc.fixtures[fixtureId('stairs')] = stairs;
    addFrames(doc, frames.map(([w, h], i) => ({ id: `s${i + 1}`, x: 4 + i * 2, y: 150 + i, w, h })));
    return { doc, stairs };
  }
  /** The spike's ten frames. */
  const TEN: ReadonlyArray<readonly [number, number]> = [[8, 10], [11, 14], [16, 20], [12, 16], [18, 24], [20, 24], [24, 36], [11, 14], [16, 20], [12, 16]];

  it('commits a climbing Salon run in one undo step, every piece above the stairs band', async () => {
    const { doc, stairs } = stairsWall(200, 216, TEN);
    const { store, session, invalid } = setup(doc, realEngine);
    expect(await session.run(WALL, 'organic')).toBe('committed');
    expect(invalid).toEqual([]);
    expect(labels(store)).toHaveLength(1);
    const after = store.getState().doc;
    const line = pitchLine(stairs, after.wall.width);
    const band = stairsBandAbove(stairs);
    for (const item of Object.values(after.items)) {
      for (let x = item.rect.x; x <= item.rect.x + item.rect.w; x++) {
        expect(item.rect.y, `${item.id} at ${x}`).toBeGreaterThanOrEqual(heightOn(line, x) + band);
      }
    }
    // It climbs: the pieces over the top of the flight hang higher than those at its foot.
    const items = Object.values(after.items).sort((a, b) => a.rect.x - b.rect.x);
    expect((items.at(-1)?.rect.y ?? 0) > (items[0]?.rect.y ?? 0)).toBe(true);
  });

  /** Waits until the engine has been handed job `i`. */
  async function jobAt(engine: ReturnType<typeof manualEngine>, i: number): Promise<LayoutJob> {
    for (let tries = 0; tries < 50 && engine.jobs[i] === undefined; tries++) await Promise.resolve();
    const job = engine.jobs[i]?.job;
    if (job === undefined) throw new Error(`no job ${i}`);
    return job;
  }

  it('hangs the pieces level, clear of the stairs, when the stairs leave too little room above them to climb', async () => {
    const six = Array.from({ length: 6 }, () => [16, 20] as const);
    // The whole flight on the wall (20" to 140"), so its top, 97½" up, leaves too little room above it.
    const { doc } = stairsWall(144, 144, six, 20);
    const engine = manualEngine();
    const { store, ui, session } = setup(doc, engine.runLayout);
    const running = session.run(WALL, 'organic');
    const job = await jobAt(engine, 0);
    // Level from the start: no lift, and the pieces shared among the clear panels as any Organic whole-wall run is.
    expect(job.tilt).toBeUndefined();
    expect(job.opts.spread).toBe(true);
    engine.answerForReal(0);
    expect(await running).toBe('committed');
    expect(labels(store)).toHaveLength(1);
    const layout = ui.getState().layout;
    if (layout.status !== 'done') throw new Error(layout.status);
    expect(layout.summary.leveled).toBe(true);
    expect(describeSummary(layout.summary, 'imperial')).toContain('Too many pieces to climb with the stairs, so they hang level, clear of the stairs.');
  });

  it('hangs them level when the climbing run cannot place them, and its Shuffles stay level', async () => {
    const engine = manualEngine();
    const { store, ui, session } = setup(stairsWall(200, 216, TEN).doc, engine.runLayout);
    const running = session.run(WALL, 'organic');
    expect((await jobAt(engine, 0)).tilt).toBeDefined();
    // As one group they do not fit: the same run once more, level.
    engine.answer(0, { ok: false, reason: 'blocked', overflowW: sx(0), overflowH: sx(0), unplaced: ['s1'], suggestion: { gapThatFits: null, zoneGrowth: null } });
    const level = await jobAt(engine, 1);
    expect(level.tilt).toBeUndefined();
    expect(level.opts.spread).toBe(true);
    engine.answerForReal(1);
    expect(await running).toBe('committed');
    // One undo step for the two tries.
    expect(labels(store)).toHaveLength(1);
    const layout = ui.getState().layout;
    expect(layout.status === 'done' && layout.summary.leveled).toBe(true);

    // A Shuffle of it does not try to climb first.
    const shuffled = session.run(WALL, 'organic', { shuffle: true });
    expect((await jobAt(engine, 2)).tilt).toBeUndefined();
    engine.answerForReal(2);
    expect(await shuffled).toBe('committed');
    expect(engine.jobs).toHaveLength(3);
  });

  it('does the same when no layout survives the lift', async () => {
    const engine = manualEngine();
    const { session } = setup(stairsWall(200, 216, TEN).doc, engine.runLayout);
    const running = session.run(WALL, 'row');
    await jobAt(engine, 0);
    engine.answer(0, { ok: false, reason: 'stairs', overflowW: sx(0), overflowH: sx(0), unplaced: [], suggestion: { gapThatFits: null, zoneGrowth: null } });
    expect((await jobAt(engine, 1)).tilt).toBeUndefined();
    engine.answerForReal(1);
    expect(await running).toBe('committed');
  });

  it('a climbing run that commits says nothing about hanging level', async () => {
    const { ui, session } = setup(stairsWall(200, 216, TEN).doc, realEngine);
    expect(await session.run(WALL, 'organic')).toBe('committed');
    const layout = ui.getState().layout;
    expect(layout.status === 'done' && layout.summary.leveled).toBeFalsy();
  });

  it('climbs only while Follow the stairs is on', async () => {
    const engine = manualEngine();
    const { store, session } = setup(stairsWall(200, 216, TEN).doc, engine.runLayout);
    void session.run(WALL, 'organic');
    expect(engine.jobs[0]?.job.tilt).toBeDefined();

    setFollowStairs(store, false);
    expect(store.getState().doc.zone.followStairs).toBe(false);
    expect(labels(store)).toEqual(['Stop following the stairs']);
    void session.run(WALL, 'organic');
    expect(engine.jobs[1]?.job.tilt).toBeUndefined();

    store.getState().undo();
    expect(store.getState().doc.zone.followStairs).toBeUndefined();
  });
});
