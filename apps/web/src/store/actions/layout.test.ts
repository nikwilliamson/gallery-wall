import { inches, rect } from '@salon/geometry';
import { distribute } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import { createArea, withArea } from '../../doc/areas';
import { createTv } from '../../doc/defaults';
import { groupItems } from '../../doc/groups';
import { densityOf } from '../../doc/look';
import { addFrames, doorWall, fixtureId, itemId, pile } from '../../doc/layoutTesting';
import { createStairs } from '../../doc/presets';
import { handleRequest } from '../../worker/handleRequest';
import type { LayoutJob, LayoutOutcome } from '../../worker/protocol';
import { createDocStore } from '../docStore';
import { createLayoutSession } from '../layoutSession';
import { createUiStore } from '../uiStore';
import { setDensity, setLook } from './look';
import { followStairsSwitch, panelOptions, rearrangeAfterLookEdit, retryWithGapThatFits, runAutoLayout, scopeChoice } from './layout';

describe('scopeChoice', () => {
  const doc = addFrames(doorWall(), [...pile(4), { id: 'locked', x: 100, y: 30, w: 8, h: 10, locked: true }]);

  it('offers "Selected pieces" for two or more unlocked selected pieces, and starts on it', () => {
    expect(scopeChoice(doc, [])).toEqual({ selectionAvailable: false, selectedIds: [], defaultKind: 'wall', wallCount: 4, wallTvs: 0 });
    expect(scopeChoice(doc, ['f1'])).toMatchObject({ selectionAvailable: false, defaultKind: 'wall' });
    expect(scopeChoice(doc, ['f1', 'locked', 'door'])).toMatchObject({ selectionAvailable: false, defaultKind: 'wall' });
    const two = scopeChoice(doc, ['f3', 'f1', 'locked']);
    expect(two).toMatchObject({ selectionAvailable: true, defaultKind: 'selection' });
    expect([...two.selectedIds].sort()).toEqual(['f1', 'f3']);
  });

  it('counts a group as one piece, and leaves out a group a lock holds', () => {
    const made = groupItems(doc, ['f1', 'f2'], () => 'g');
    if (!made.ok) throw new Error(made.message);
    expect(scopeChoice(made.doc, [])).toMatchObject({ wallCount: 3 });
    expect(scopeChoice(made.doc, ['g'])).toMatchObject({ selectionAvailable: false, selectedIds: ['g'] });
    expect(scopeChoice(made.doc, ['g', 'f3'])).toMatchObject({ selectionAvailable: true, selectedIds: ['g', 'f3'], defaultKind: 'selection' });
    expect(scopeChoice(made.doc, ['g', 'f3', 'f4'])).toMatchObject({ defaultKind: 'wall' });
    const group = made.doc.groups[made.groupId];
    if (group === undefined) throw new Error('no group');
    const held = { ...made.doc, groups: { [group.id]: { ...group, locked: true } } };
    expect(scopeChoice(held, ['g', 'f3'])).toMatchObject({ selectionAvailable: false, selectedIds: ['f3'], wallCount: 2 });
  });

  it('leaves a TV out: it is not counted, nor offered as a selection to arrange, whether or not it is locked', () => {
    const tv = createTv(rect(inches(100), inches(40), inches(40), inches(24)), { id: itemId('tv'), label: 'TV 1' });
    const withTv = { ...doc, items: { ...doc.items, [tv.id]: tv }, itemOrder: [...doc.itemOrder, tv.id] };
    expect(scopeChoice(withTv, [])).toMatchObject({ wallCount: 4, wallTvs: 1 });
    expect(scopeChoice(withTv, ['f1', 'tv'])).toMatchObject({ selectionAvailable: false, selectedIds: ['f1'] });
    // Everything but the TV selected is every piece that moves: the whole wall by another name.
    expect(scopeChoice(withTv, ['f1', 'f2', 'f3', 'f4', 'tv'])).toMatchObject({ selectionAvailable: true, defaultKind: 'wall' });
    const only = { ...doorWall(), items: { [tv.id]: tv }, itemOrder: [tv.id] };
    expect(scopeChoice(only, ['tv'])).toMatchObject({ selectionAvailable: false, selectedIds: [], wallCount: 0, wallTvs: 1 });
    const locked = { ...withTv, items: { ...withTv.items, [tv.id]: { ...tv, locked: true } } };
    expect(scopeChoice(locked, [])).toMatchObject({ wallCount: 4, wallTvs: 0 });
  });

  it('starts on the whole wall when every unlocked piece is selected: it is the same run', () => {
    expect(scopeChoice(doc, ['f1', 'f2', 'f3', 'f4'])).toMatchObject({ selectionAvailable: true, defaultKind: 'wall', wallCount: 4 });
  });
});

describe('panelOptions', () => {
  const ui = { layoutGridGaps: { x: inches(1), y: inches(4) }, layoutRowAlign: 'bottom', layoutStraightLines: 'fewer' } as const;

  it('gives each mode the settings that are its own, and every mode "Straight lines" (an area may be Salon)', () => {
    // The panel's gap is not passed: the session arranges at the wall's look gap.
    expect(panelOptions(ui, 'grid')).toEqual({ gapX: inches(1), gapY: inches(4), lineWeight: 0 });
    expect(panelOptions(ui, 'row')).toEqual({ rowAlign: 'bottom', lineWeight: 0 });
    expect(panelOptions(ui, 'salon')).toEqual({ lineWeight: 0 });
    expect(panelOptions({ ...ui, layoutGridGaps: null }, 'grid')).toEqual({ lineWeight: 0 });
  });

  it('hands the "Straight lines" choice to the engine on a whole-wall run, a selection run and a Shuffle', async () => {
    const jobs: LayoutJob[] = [];
    const engine = (job: LayoutJob): Promise<LayoutOutcome> => {
      jobs.push(job);
      return Promise.resolve(handleRequest({ jobId: jobs.length, ...job }, distribute));
    };
    const store = createDocStore(addFrames(doorWall(), pile(4)));
    const ui = createUiStore();
    expect(ui.getState().layoutStraightLines).toBe('some');
    const session = createLayoutSession({ doc: store, ui, runLayout: engine });
    await runAutoLayout(session, ui, { kind: 'wall' }, 'salon');
    ui.getState().setLayoutStraightLines('more');
    await runAutoLayout(session, ui, { kind: 'wall' }, 'salon', { shuffle: true });
    ui.getState().setLayoutStraightLines('fewer');
    await runAutoLayout(session, ui, { kind: 'selection', ids: ['f1', 'f2'].map(itemId) }, 'salon');
    // A preference: opening another wall keeps it.
    ui.getState().reset();
    expect(jobs.map((j) => j.opts.lineWeight)).toEqual([0.4, 1, 0]);
    expect(ui.getState().layoutStraightLines).toBe('fewer');
  });
});

describe('runAutoLayout and the gap that fits', () => {
  const realEngine = (job: LayoutJob): Promise<LayoutOutcome> => Promise.resolve(handleRequest({ jobId: 1, ...job }, distribute));

  it('runs at the look’s gap, fails to fit, and the retry keeps the gap that fits as the look’s, in the same undo step', async () => {
    const doc = addFrames(doorWall(), pile(5, 16, 20));
    doc.look = { ...doc.look, density: 'balanced', gap: inches(4) };
    const store = createDocStore(doc);
    const ui = createUiStore();
    const jobs: LayoutJob[] = [];
    const session = createLayoutSession({
      doc: store,
      ui,
      runLayout: (job) => {
        jobs.push(job);
        return realEngine(job);
      },
    });
    // Arrange uses the wall's look gap.
    ui.getState().setLayoutGridGaps({ x: inches(4), y: inches(4) });
    const ids = ['f1', 'f2', 'f3', 'f4', 'f5'].map(itemId);
    const scope = { kind: 'selection', ids } as const;

    expect(await runAutoLayout(session, ui, scope, 'row')).toBe('failed');
    const { layout } = ui.getState();
    if (layout.status !== 'failed') throw new Error('expected a failure');
    expect(layout.failure).toMatchObject({ mode: 'row', scope, gaps: { gap: inches(4), rowAlign: 'center' } });
    const fits = layout.failure.gapThatFits;
    if (fits === null) throw new Error('expected a gap that fits');

    expect(await retryWithGapThatFits(session, ui, layout.failure)).toBe('committed');
    expect(jobs.at(-1)?.opts.gap).toBe(fits);
    expect(store.getState().doc.look).toMatchObject({ gap: fits, density: densityOf(fits) });
    expect(ui.getState().layoutGridGaps).toBeNull();
    expect(store.getState().doc.constraints.minGap).toBe(inches(2));
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['Arrange 5 pieces: Row']);

    // The next Shuffle is at the kept gap, not the look's old one.
    await runAutoLayout(session, ui, scope, 'row', { shuffle: true });
    expect(jobs.at(-1)?.opts.gap).toBe(fits);

    // Undo takes the look's gap back with the arrangement (the retry was one step, above).
    while (store.getState().undoStack.length > 0) store.getState().undo();
    expect(store.getState().doc.look.gap).toBe(inches(4));
  });

  it('the retry runs at a gap under the wall’s minimum, as offered, but never keeps a look gap under it', async () => {
    const store = createDocStore(addFrames(doorWall(), pile(3)));
    const ui = createUiStore();
    const jobs: LayoutJob[] = [];
    const session = createLayoutSession({
      doc: store,
      ui,
      runLayout: (job) => {
        jobs.push(job);
        return realEngine(job);
      },
    });
    const failure = { mode: 'row', scope: { kind: 'wall' }, gaps: { gap: inches(4) }, pieces: 3, reason: 'overflow', overflowW: inches(1), overflowH: inches(0), gapThatFits: inches(1) } as const;
    expect(await retryWithGapThatFits(session, ui, failure)).toBe('committed');
    expect(jobs.at(-1)?.opts.gap).toBe(inches(1));
    expect(store.getState().doc.look).toMatchObject({ gap: inches(2), density: 'packed' });
  });

  it('in a layout area with a gap of its own, the retry sets the area’s gap, not the panel’s, in the same undo step', async () => {
    const base = addFrames(doorWall(), [
      { id: 'a', x: 55, y: 30, w: 16, h: 20 },
      { id: 'b', x: 70, y: 45, w: 16, h: 20 },
    ]);
    const area = { ...createArea(base, 'layout', rect(inches(50), inches(10), inches(40), inches(60)), 'Left area', () => 'left'), gap: inches(12) };
    const store = createDocStore(withArea(base, area));
    const ui = createUiStore();
    const session = createLayoutSession({ doc: store, ui, runLayout: realEngine });
    const scope = { kind: 'area', id: area.id } as const;

    // 16" + 12" + 16" is wider than the 40" area.
    expect(await runAutoLayout(session, ui, scope, 'row')).toBe('failed');
    const { layout } = ui.getState();
    if (layout.status !== 'failed') throw new Error('expected a failure');
    expect(layout.groupId).toBe(area.id);
    const fits = layout.failure.gapThatFits;
    if (fits === null) throw new Error('expected a gap that fits');
    expect(fits).toBeLessThanOrEqual(inches(8));

    expect(await retryWithGapThatFits(session, ui, layout.failure)).toBe('committed');
    expect(store.getState().doc.areas[area.id]).toMatchObject({ gap: fits, layoutMode: 'row' });
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['Arrange 2 pieces in Left area: Row']);
    // Undo takes the gap back with the arrangement.
    store.getState().undo();
    expect(store.getState().doc.areas[area.id]?.gap).toBe(inches(12));
  });

  it('there is nothing to retry without a gap that fits', () => {
    const store = createDocStore(addFrames(doorWall(), pile(2)));
    const ui = createUiStore();
    const session = createLayoutSession({ doc: store, ui, runLayout: realEngine });
    const failure = { mode: 'row', scope: { kind: 'wall' }, gaps: { gap: inches(2) }, pieces: 2, reason: 'blocked', overflowW: inches(0), overflowH: inches(0), gapThatFits: null } as const;
    expect(retryWithGapThatFits(session, ui, failure)).toBeNull();
  });
});

describe('rearrangeAfterLookEdit', () => {
  const WALL = { kind: 'wall' } as const;
  const realEngine = (job: LayoutJob): Promise<LayoutOutcome> => Promise.resolve(handleRequest({ jobId: 1, ...job }, distribute));
  const setup = () => {
    const store = createDocStore(addFrames(doorWall(), pile(5)));
    const ui = createUiStore();
    const jobs: LayoutJob[] = [];
    const session = createLayoutSession({
      doc: store,
      ui,
      runLayout: (job) => {
        jobs.push(job);
        return realEngine(job);
      },
    });
    return { store, ui, jobs, session };
  };
  const positions = (store: ReturnType<typeof createDocStore>) => Object.values(store.getState().doc.items).map((item) => [item.id, item.rect.x, item.rect.y]);

  it('with the wall’s arrangement on show, arranges again in the new layout in its place: one undo returns to before the first Arrange', async () => {
    const { store, ui, jobs, session } = setup();
    setLook(store, { layout: 'organic' });
    const before = positions(store);
    expect(await runAutoLayout(session, ui, { kind: 'wall' }, store.getState().doc.look.layout)).toBe('committed');

    setLook(store, { layout: 'grid' });
    expect(await rearrangeAfterLookEdit(session, ui, store, WALL)).toBe('committed');
    expect(jobs.map((j) => j.opts.mode)).toEqual(['organic', 'grid']);
    expect(store.getState().doc.zone.lastMode).toBe('grid');
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['Set layout', 'Arrange 5 pieces: Grid']);

    // A density change re-runs it at the new gap, still in place.
    setDensity(store, 'airy');
    expect(await rearrangeAfterLookEdit(session, ui, store, WALL)).toBe('committed');
    expect(jobs.at(-1)?.opts).toMatchObject({ mode: 'grid', gap: inches(6) });
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['Set layout', 'Arrange 5 pieces: Grid']);

    store.getState().undo();
    expect(positions(store)).toEqual(before);
    expect(store.getState().doc.look).toMatchObject({ layout: 'organic', density: 'balanced' });
  });

  it('a second Look change before the first re-run lands: the re-run comes back stale and runs once more, at the latest look, in place', async () => {
    const store = createDocStore(addFrames(doorWall(), pile(5)));
    const ui = createUiStore();
    const jobs: LayoutJob[] = [];
    // Each job waits until it is answered, with the real engine's result.
    const waiting: Array<() => void> = [];
    const session = createLayoutSession({
      doc: store,
      ui,
      runLayout: (job) =>
        new Promise((resolve) => {
          jobs.push(job);
          waiting.push(() => resolve(handleRequest({ jobId: jobs.length, ...job }, distribute)));
        }),
    });
    const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
    setLook(store, { layout: 'grid' });
    const before = positions(store);
    const arranged = runAutoLayout(session, ui, WALL, 'grid');
    waiting.shift()?.();
    expect(await arranged).toBe('committed');

    setDensity(store, 'airy');
    const first = rearrangeAfterLookEdit(session, ui, store, WALL);
    setDensity(store, 'packed');
    // The second joins the re-run in flight: it starts nothing of its own.
    expect(await rearrangeAfterLookEdit(session, ui, store, WALL)).toBeNull();
    expect(jobs).toHaveLength(2);
    expect(jobs[1]?.opts.gap).toBe(inches(6));

    // The first re-run lands on a wall that has moved on: stale, so it runs again at the latest look.
    waiting.shift()?.();
    await settle();
    expect(jobs).toHaveLength(3);
    expect(jobs[2]?.opts).toMatchObject({ mode: 'grid', gap: inches(2) });
    waiting.shift()?.();
    expect(await first).toBe('committed');
    expect(ui.getState().layout).toMatchObject({ status: 'done', revision: store.getState().revision });

    // The arrangement, both Look changes and the re-run are one step: undo returns to before the Arrange.
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['Set layout', 'Arrange 5 pieces: Grid']);
    store.getState().undo();
    expect(positions(store)).toEqual(before);
    expect(store.getState().doc.look).toMatchObject({ layout: 'grid', density: 'balanced', gap: inches(4) });
  });

  it('a Size change while a re-run is out joins it: the re-run runs again, at Airy’s gap, and the size is kept; with none out it starts none', async () => {
    const store = createDocStore(addFrames(doorWall(), pile(5)));
    const ui = createUiStore();
    const jobs: LayoutJob[] = [];
    const waiting: Array<() => void> = [];
    const session = createLayoutSession({
      doc: store,
      ui,
      runLayout: (job) =>
        new Promise((resolve) => {
          jobs.push(job);
          waiting.push(() => resolve(handleRequest({ jobId: jobs.length, ...job }, distribute)));
        }),
    });
    const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
    setLook(store, { layout: 'grid' });
    const arranged = runAutoLayout(session, ui, WALL, 'grid');
    waiting.shift()?.();
    expect(await arranged).toBe('committed');

    setDensity(store, 'airy');
    const first = rearrangeAfterLookEdit(session, ui, store, WALL);
    setLook(store, { size: 'medium' });
    expect(await rearrangeAfterLookEdit(session, ui, store, WALL, { joinOnly: true })).toBeNull();
    expect(jobs).toHaveLength(2);
    waiting.shift()?.();
    await settle();
    expect(jobs).toHaveLength(3);
    expect(jobs[2]?.opts).toMatchObject({ mode: 'grid', gap: inches(6) });
    waiting.shift()?.();
    expect(await first).toBe('committed');
    expect(store.getState().doc.look).toMatchObject({ density: 'airy', gap: inches(6), size: 'medium' });
    // The arrangement, Airy, the size and the re-run are one step.
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['Set layout', 'Arrange 5 pieces: Grid']);

    // With no re-run out, a Size change starts none.
    setLook(store, { size: 'larger' });
    expect(await rearrangeAfterLookEdit(session, ui, store, WALL, { joinOnly: true })).toBeNull();
    expect(jobs).toHaveLength(3);
  });

  it('a Size change with nothing out, then a Layout change: the Layout change still arranges again in place, the size folded in with it', async () => {
    const { store, ui, jobs, session } = setup();
    setLook(store, { layout: 'organic', size: 'smaller' });
    const before = positions(store);
    expect(await runAutoLayout(session, ui, WALL, 'organic')).toBe('committed');
    setLook(store, { size: 'medium' });
    expect(await rearrangeAfterLookEdit(session, ui, store, WALL, { joinOnly: true })).toBeNull();
    setLook(store, { layout: 'grid' });
    expect(await rearrangeAfterLookEdit(session, ui, store, WALL)).toBe('committed');
    expect(jobs.map((j) => j.opts.mode)).toEqual(['organic', 'grid']);
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['Set look', 'Arrange 5 pieces: Grid']);
    // And again: the folded step is the arrangement on show, and a Size change on it still lets a Density change re-run.
    setLook(store, { size: 'larger' });
    expect(await rearrangeAfterLookEdit(session, ui, store, WALL, { joinOnly: true })).toBeNull();
    setDensity(store, 'airy');
    expect(await rearrangeAfterLookEdit(session, ui, store, WALL)).toBe('committed');
    expect(jobs).toHaveLength(3);
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['Set look', 'Arrange 5 pieces: Grid']);
    store.getState().undo();
    expect(positions(store)).toEqual(before);
    expect(store.getState().doc.look).toMatchObject({ layout: 'organic', size: 'smaller', density: 'balanced' });
  });

  it('an arrangement that moved nothing committed no step: a Look change after it does not fold the step under it', async () => {
    const { store, ui, session } = setup();
    setLook(store, { layout: 'grid' });
    await runAutoLayout(session, ui, WALL, 'grid');
    setLook(store, { size: 'smaller' });
    // The same layout again: nothing moves, so nothing is committed, and the size step is still on top.
    expect(await runAutoLayout(session, ui, WALL, 'grid')).toBe('committed');
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['Set layout', 'Arrange 5 pieces: Grid', 'Set size']);
    setDensity(store, 'airy');
    expect(await rearrangeAfterLookEdit(session, ui, store, WALL)).toBe('committed');
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['Set layout', 'Arrange 5 pieces: Grid', 'Set size', 'Set density', 'Arrange 5 pieces: Grid']);
  });

  it('does nothing when no arrangement is on show: none yet, or the wall changed since', async () => {
    const { store, ui, jobs, session } = setup();
    setLook(store, { layout: 'grid' });
    expect(await rearrangeAfterLookEdit(session, ui, store, WALL)).toBeNull();
    await runAutoLayout(session, ui, { kind: 'wall' }, 'grid');
    store.getState().commit('Move', (draft) => {
      const item = draft.items[itemId('f1')];
      if (item !== undefined) item.rect.x = inches(1);
    });
    setLook(store, { layout: 'row' });
    expect(await rearrangeAfterLookEdit(session, ui, store, WALL)).toBeNull();
    expect(jobs).toHaveLength(1);
  });

  it('re-runs only an arrangement on show for the scope the panel is on, in that scope', async () => {
    const { store, ui, jobs, session } = setup();
    const selection = { kind: 'selection', ids: ['f1', 'f2', 'f3'].map(itemId) } as const;
    const before = positions(store);
    await runAutoLayout(session, ui, selection, 'grid');
    // The panel is on the whole wall: the selection's arrangement is not that scope's.
    setLook(store, { layout: 'row' });
    expect(await rearrangeAfterLookEdit(session, ui, store, WALL)).toBeNull();
    expect(jobs).toHaveLength(1);

    // On "Selected pieces", the same pieces: arranged again in its place.
    await runAutoLayout(session, ui, selection, 'row');
    setLook(store, { layout: 'grid' });
    expect(await rearrangeAfterLookEdit(session, ui, store, selection)).toBe('committed');
    expect(jobs.at(-1)?.opts.mode).toBe('grid');
    expect(jobs.at(-1)?.items.map((item) => item.id).sort()).toEqual(['f1', 'f2', 'f3']);
    // The wall's own record is not touched by a selection run.
    expect(store.getState().doc.zone.lastMode).toBeNull();
    store.getState().undo();
    expect(store.getState().doc.look.layout).toBe('row');
    store.getState().undo();
    store.getState().undo();
    expect(positions(store)).toEqual(before);

    // And the whole wall's arrangement is not re-run while the panel is on a selection.
    await runAutoLayout(session, ui, WALL, 'grid');
    setLook(store, { layout: 'mixed' });
    const count = jobs.length;
    expect(await rearrangeAfterLookEdit(session, ui, store, selection)).toBeNull();
    expect(jobs).toHaveLength(count);
  });

  it('does not fold a step it did not commit itself: an arrangement merged into another step since runs as a new step', async () => {
    const { store, ui, session } = setup();
    store.getState().commit('Move', (draft) => {
      const item = draft.items[itemId('f1')];
      if (item !== undefined) item.rect.x = inches(1);
    });
    await runAutoLayout(session, ui, WALL, 'grid');
    // As onboarding does: the add and the arrangement become one step.
    store.getState().mergeLast(2, 'Add and arrange');
    setLook(store, { layout: 'row' });
    expect(await rearrangeAfterLookEdit(session, ui, store, WALL)).toBe('committed');
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['Add and arrange', 'Set layout', 'Arrange 5 pieces: Row']);
  });
});

describe('followStairsSwitch', () => {
  it('is shown only on a wall with stairs, on unless turned off', () => {
    const plain = doorWall();
    expect(followStairsSwitch(plain)).toBeNull();
    const stairs = doorWall();
    stairs.fixtures[fixtureId('stairs')] = createStairs(inches(60), { id: fixtureId('stairs') });
    expect(followStairsSwitch(stairs)).toBe(true);
    expect(followStairsSwitch({ ...stairs, zone: { ...stairs.zone, followStairs: true } })).toBe(true);
    expect(followStairsSwitch({ ...stairs, zone: { ...stairs.zone, followStairs: false } })).toBe(false);
  });
});
