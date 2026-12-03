import { inches, rect } from '@salon/geometry';
import { distribute } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import { createArea, withArea } from '../../doc/areas';
import { createTv } from '../../doc/defaults';
import { groupItems } from '../../doc/groups';
import { addFrames, doorWall, itemId, pile } from '../../doc/layoutTesting';
import { handleRequest } from '../../worker/handleRequest';
import type { LayoutJob, LayoutOutcome } from '../../worker/protocol';
import { createDocStore } from '../docStore';
import { createLayoutSession } from '../layoutSession';
import { createUiStore } from '../uiStore';
import { panelOptions, retryWithGapThatFits, runAutoLayout, scopeChoice } from './layout';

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
  const ui = { layoutGap: inches(3), layoutGridGaps: { x: inches(1), y: inches(4) }, layoutRowAlign: 'bottom', layoutStraightLines: 'fewer' } as const;

  it('gives each mode the settings that are its own, and every mode "Straight lines" (an area may be Salon)', () => {
    expect(panelOptions(ui, 'grid')).toEqual({ gap: inches(3), gapX: inches(1), gapY: inches(4), lineWeight: 0 });
    expect(panelOptions(ui, 'row')).toEqual({ gap: inches(3), rowAlign: 'bottom', lineWeight: 0 });
    expect(panelOptions(ui, 'salon')).toEqual({ gap: inches(3), lineWeight: 0 });
    // No gap set in the panel: the wall's minimum gap is used.
    expect(panelOptions({ ...ui, layoutGap: null, layoutGridGaps: null }, 'grid')).toEqual({ lineWeight: 0 });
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

  it('runs with the panel’s gap, fails to fit, and the retry sets the gap that fits without touching the wall’s', async () => {
    const store = createDocStore(addFrames(doorWall(), pile(5, 16, 20)));
    const ui = createUiStore();
    const session = createLayoutSession({ doc: store, ui, runLayout: realEngine });
    ui.getState().setLayoutGap(inches(4));
    ui.getState().setLayoutGridGaps({ x: inches(4), y: inches(4) });
    const ids = ['f1', 'f2', 'f3', 'f4', 'f5'].map(itemId);

    expect(await runAutoLayout(session, ui, { kind: 'selection', ids }, 'row')).toBe('failed');
    const { layout } = ui.getState();
    if (layout.status !== 'failed') throw new Error('expected a failure');
    expect(layout.failure).toMatchObject({ mode: 'row', scope: { kind: 'selection', ids }, gaps: { gap: inches(4), rowAlign: 'center' } });

    expect(await retryWithGapThatFits(session, ui, layout.failure)).toBe('committed');
    expect(ui.getState().layoutGap).toBe(layout.failure.gapThatFits);
    expect(ui.getState().layoutGridGaps).toBeNull();
    expect(store.getState().doc.constraints.minGap).toBe(inches(2));
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['Arrange 5 pieces: Row']);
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
    expect(ui.getState().layoutGap).toBeNull();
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
    expect(ui.getState().layoutGap).toBeNull();
  });
});
