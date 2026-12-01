import { inches } from '@salon/geometry';
import { distribute } from '@salon/layout';
import { describe, expect, it } from 'vitest';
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
    expect(scopeChoice(doc, [])).toEqual({ selectionAvailable: false, selectedIds: [], defaultKind: 'wall', wallCount: 4 });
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

  it('starts on the whole wall when every unlocked piece is selected: it is the same run', () => {
    expect(scopeChoice(doc, ['f1', 'f2', 'f3', 'f4'])).toMatchObject({ selectionAvailable: true, defaultKind: 'wall', wallCount: 4 });
  });
});

describe('panelOptions', () => {
  const ui = { layoutGap: inches(3), layoutGridGaps: { x: inches(1), y: inches(4) }, layoutRowAlign: 'bottom' } as const;

  it('gives each mode the settings that are its own', () => {
    expect(panelOptions(ui, 'grid')).toEqual({ gap: inches(3), gapX: inches(1), gapY: inches(4) });
    expect(panelOptions(ui, 'row')).toEqual({ gap: inches(3), rowAlign: 'bottom' });
    expect(panelOptions(ui, 'salon')).toEqual({ gap: inches(3) });
    // No gap set in the panel: the wall's minimum gap is used.
    expect(panelOptions({ ...ui, layoutGap: null, layoutGridGaps: null }, 'grid')).toEqual({});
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

  it('there is nothing to retry without a gap that fits', () => {
    const store = createDocStore(addFrames(doorWall(), pile(2)));
    const ui = createUiStore();
    const session = createLayoutSession({ doc: store, ui, runLayout: realEngine });
    const failure = { mode: 'row', scope: { kind: 'wall' }, gaps: { gap: inches(2) }, pieces: 2, reason: 'blocked', overflowW: inches(0), overflowH: inches(0), gapThatFits: null } as const;
    expect(retryWithGapThatFits(session, ui, failure)).toBeNull();
    expect(ui.getState().layoutGap).toBeNull();
  });
});
