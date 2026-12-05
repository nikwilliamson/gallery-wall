import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, createFrame } from '../doc/defaults';
import { newFixtureId, newItemId } from '../doc/ids';
import type { AreaId, ItemId, WallDoc } from '../doc/types';
import { createWallEditStore, type WallEditStore } from '../wallEdit/wallEditStore';
import { runCommand } from './commands';
import { COALESCE_WINDOW_MS, createDocStore, UNDO_LIMIT, type DocStore } from './docStore';
import { addArea, addSuggestedAreas, moveArea, removeArea, resizeArea, updateArea } from './actions/areas';
import { setPositionRef } from './actions/position';
import { setConstraints } from './actions/wall';
import { changesOnlyPlan, changesWall, createHistoryModes, FIELD_MODES, historyModesFor, REFUSALS, type HistoryModes } from './historyModes';
import { createUiStore } from './uiStore';

const id = (raw: string): ItemId => newItemId(() => raw);
const PLATE = newFixtureId(() => 'switch');

function wall(): WallDoc {
  const doc = createEmptyDoc();
  const frame = createFrame(rect(inches(20), inches(40), inches(16), inches(20)), { id: id('a'), label: 'Frame a' });
  doc.items[frame.id] = frame;
  doc.itemOrder.push(frame.id);
  doc.fixtures[PLATE] = { type: 'fixture', id: PLATE, label: 'Switch', preset: 'switch-single', shape: 'rect', rect: rect(inches(100), inches(46), 44, 72) };
  return doc;
}

interface Rig {
  doc: DocStore;
  wallEdit: WallEditStore;
  history: HistoryModes;
  /** Advances the store's coalescing clock. */
  tick(ms: number): void;
}

function setup(): Rig {
  let now = 0;
  const doc = createDocStore(wall(), { nowMs: () => now });
  const wallEdit = createWallEditStore();
  return { doc, wallEdit, history: createHistoryModes(doc, wallEdit), tick: (ms) => void (now += ms) };
}

/** A planning edit: the frame moves `dx` to the right. */
const moveFrame = (doc: DocStore, dx: number, coalesceKey?: string): void =>
  doc.getState().commit('Move Frame a', (d) => {
    const frame = d.items[id('a')];
    if (frame !== undefined) frame.rect.x = (frame.rect.x + dx) as typeof frame.rect.x;
  }, coalesceKey === undefined ? {} : { coalesceKey });
/** A change to a wall feature. */
const moveSwitch = (doc: DocStore, dx: number): void =>
  doc.getState().commit('Move Switch', (d) => {
    const plate = d.fixtures[PLATE];
    if (plate?.type === 'fixture') plate.rect.x = (plate.rect.x + dx) as typeof plate.rect.x;
  });
const setWidth = (doc: DocStore, width: number): void =>
  doc.getState().commit('Set wall width', (d) => {
    d.wall.width = width as typeof d.wall.width;
  });

const modes = ({ doc, history }: Rig): string[] => doc.getState().undoStack.map((entry) => history.modeOf(entry));
const redoModes = ({ doc, history }: Rig): string[] => doc.getState().redoStack.map((entry) => history.modeOf(entry));
const frameX = (doc: DocStore): number => doc.getState().doc.items[id('a')]?.rect.x ?? NaN;
const switchX = (doc: DocStore): number => {
  const plate = doc.getState().doc.fixtures[PLATE];
  return plate?.type === 'fixture' ? plate.rect.x : NaN;
};

describe('changesWall', () => {
  it('is true for the wall, its trim, the spacing rules and wall features, and false for pieces, the name and the unit', () => {
    const at = (...path: Array<string | number>) => ({ patches: [{ op: 'replace' as const, path, value: 0 }] });
    expect(changesWall(at('wall', 'width'))).toBe(true);
    expect(changesWall(at('wall', 'trim', 'baseboard', 'height'))).toBe(true);
    expect(changesWall(at('constraints', 'minGap'))).toBe(true);
    expect(changesWall(at('fixtures', 'f1', 'x'))).toBe(true);
    expect(changesWall(at('items', 'a', 'rect', 'x'))).toBe(false);
    expect(changesWall(at('itemOrder', 0))).toBe(false);
    expect(changesWall(at('name'))).toBe(false);
    expect(changesWall(at('displayUnit'))).toBe(false);
    expect(changesWall(at('updatedAt'))).toBe(false);
    expect(changesWall(at('positionRefs', 'f1'))).toBe(false);
    // One wall patch among others is enough.
    expect(changesWall({ patches: [...at('items', 'a').patches, ...at('fixtures', 'f1').patches] })).toBe(true);
  });
});

describe('tagging', () => {
  it('a commit made while the wall is open is a wall edit if it touches the wall, and a planning edit if it touches only pieces', () => {
    const rig = setup();
    moveFrame(rig.doc, 16);
    rig.wallEdit.getState().openEdit('features');
    moveFrame(rig.doc, 16);
    moveSwitch(rig.doc, 16);
    rig.wallEdit.getState().close();
    moveFrame(rig.doc, 16);
    expect(modes(rig)).toEqual(['planning', 'planning', 'wall', 'planning']);
  });

  it('onboarding: the room step tags wall changes as wall, and a piece moved there is still planning', () => {
    const rig = setup();
    rig.wallEdit.getState().startOnboarding();
    moveSwitch(rig.doc, 16);
    moveFrame(rig.doc, 16);
    rig.wallEdit.getState().showStep('pieces');
    moveFrame(rig.doc, 16);
    expect(modes(rig)).toEqual(['wall', 'planning', 'planning']);
  });

  it('a commit that changes the wall, its trim, the spacing or a wall feature is a wall edit even from planning', () => {
    const rig = setup();
    setWidth(rig.doc, inches(120));
    moveSwitch(rig.doc, 16);
    rig.doc.getState().commit('Set minimum gap', (d) => {
      d.constraints.minGap = 48 as typeof d.constraints.minGap;
    });
    rig.doc.getState().commit('Rename wall', (d) => {
      d.name = 'Hall';
    });
    expect(modes(rig)).toEqual(['wall', 'wall', 'wall', 'planning']);
  });

  it('the tag goes with the entry through undo and redo', () => {
    const rig = setup();
    rig.wallEdit.getState().openEdit('features');
    moveSwitch(rig.doc, 16);
    // A wall edit only by when it was made: nothing in its patches says so.
    moveFrame(rig.doc, 16);
    rig.doc.getState().undo();
    rig.doc.getState().undo();
    expect(modes(rig)).toEqual([]);
    expect(redoModes(rig)).toEqual(['planning', 'wall']);
    // Redone after the wall has closed: still the tags they were made with.
    rig.wallEdit.getState().close();
    rig.doc.getState().redo();
    rig.doc.getState().redo();
    expect(modes(rig)).toEqual(['wall', 'planning']);
    expect(redoModes(rig)).toEqual([]);
  });

  it('a run of nudges folded into one step keeps one tag, and is a wall edit if any part of it was', () => {
    const rig = setup();
    moveFrame(rig.doc, 2, 'nudge');
    rig.tick(100);
    moveFrame(rig.doc, 2, 'nudge');
    expect(rig.doc.getState().undoStack).toHaveLength(1);
    expect(modes(rig)).toEqual(['planning']);

    // The same run carried on with the wall just opened: one step still, and a piece alone is still a planning edit.
    rig.wallEdit.getState().openEdit('features');
    rig.tick(100);
    moveFrame(rig.doc, 2, 'nudge');
    expect(rig.doc.getState().undoStack).toHaveLength(1);
    expect(modes(rig)).toEqual(['planning']);

    // A wall feature nudged into the same run makes the whole step a wall edit.
    rig.tick(100);
    rig.doc.getState().commit('Move Switch', (d) => {
      const plate = d.fixtures[PLATE];
      if (plate?.type === 'fixture') plate.rect.x = (plate.rect.x + 2) as typeof plate.rect.x;
    }, { coalesceKey: 'nudge' });
    expect(rig.doc.getState().undoStack).toHaveLength(1);
    expect(modes(rig)).toEqual(['wall']);

    // And a wall run carried on after closing stays a wall edit.
    rig.wallEdit.getState().close();
    rig.tick(100);
    moveFrame(rig.doc, 2, 'nudge');
    expect(modes(rig)).toEqual(['wall']);
    // Past the window it is a step of its own, in the mode of its own time.
    rig.tick(COALESCE_WINDOW_MS + 1);
    moveFrame(rig.doc, 2, 'nudge');
    expect(modes(rig)).toEqual(['wall', 'planning']);
  });

  it('mergeLast: the merged step is planning when every part was (onboarding’s "Add and arrange"), and a wall edit if one was', () => {
    const rig = setup();
    rig.wallEdit.getState().startOnboarding();
    moveSwitch(rig.doc, 16);
    rig.wallEdit.getState().showStep('pieces');
    moveFrame(rig.doc, 16);
    rig.wallEdit.getState().close();
    moveFrame(rig.doc, 16);
    rig.doc.getState().mergeLast(2, 'Add and arrange 6 pieces');
    expect(rig.doc.getState().undoStack.map((e) => e.label)).toEqual(['Move Switch', 'Add and arrange 6 pieces']);
    expect(modes(rig)).toEqual(['wall', 'planning']);

    // Merged while the wall happens to be open: nothing was committed, so the parts decide.
    moveFrame(rig.doc, 16);
    rig.wallEdit.getState().openEdit('features');
    rig.doc.getState().mergeLast(2, 'Two moves');
    expect(modes(rig)).toEqual(['wall', 'planning']);
    // A wall edit among the parts makes the whole a wall edit.
    rig.doc.getState().mergeLast(2, 'Everything');
    expect(modes(rig)).toEqual(['wall']);
  });

  it('replaceDoc (another wall opened) leaves nothing tagged, and the next wall starts clean', () => {
    const rig = setup();
    rig.wallEdit.getState().openEdit('features');
    moveSwitch(rig.doc, 16);
    rig.wallEdit.getState().close();
    moveFrame(rig.doc, 16);
    rig.doc.getState().undo();
    rig.doc.getState().replaceDoc(wall());
    expect(modes(rig)).toEqual([]);
    expect(redoModes(rig)).toEqual([]);
    expect(rig.history.nextMode('undo')).toBeNull();
    expect(rig.history.nextMode('redo')).toBeNull();
    expect(rig.history.canUndoNow()).toBe(false);
    expect(rig.history.whyNot('undo')).toBeNull();
    moveFrame(rig.doc, 16);
    expect(modes(rig)).toEqual(['planning']);
  });

  it('holds past the undo limit: the oldest entry falling off does not disturb the tags', () => {
    const rig = setup();
    rig.wallEdit.getState().openEdit('features');
    moveSwitch(rig.doc, 1);
    rig.wallEdit.getState().close();
    for (let i = 0; i < UNDO_LIMIT; i++) moveFrame(rig.doc, 1);
    expect(rig.doc.getState().undoStack).toHaveLength(UNDO_LIMIT);
    expect(new Set(modes(rig))).toEqual(new Set(['planning']));
    rig.wallEdit.getState().openEdit('features');
    moveSwitch(rig.doc, 1);
    expect(modes(rig).slice(-2)).toEqual(['planning', 'wall']);
  });

  it('an entry made before anyone was watching is judged by what it changes', () => {
    const doc = createDocStore(wall());
    const wallEdit = createWallEditStore();
    moveFrame(doc, 16);
    moveSwitch(doc, 16);
    const history = historyModesFor(doc, wallEdit);
    expect(doc.getState().undoStack.map((e) => history.modeOf(e))).toEqual(['planning', 'wall']);
    // The same instance every time for the same stores.
    expect(historyModesFor(doc, wallEdit)).toBe(history);
  });
});

describe('gating', () => {
  /** Wall edits made in Edit wall, then a planning edit on top. */
  function planned(): Rig {
    const rig = setup();
    rig.wallEdit.getState().openEdit('features');
    setWidth(rig.doc, inches(120));
    moveSwitch(rig.doc, 16);
    rig.wallEdit.getState().close();
    moveFrame(rig.doc, 16);
    return rig;
  }

  it('in planning, Undo steps through planning entries and is refused at a wall edit, with the reason', () => {
    const rig = planned();
    const { history, doc } = rig;
    expect(history.canUndoNow()).toBe(true);
    expect(history.whyNot('undo')).toBeNull();
    expect(history.undo()).toBe(true);
    expect(frameX(doc)).toBe(inches(20));

    // The next step is the switch's move: a wall edit.
    expect(history.canUndoNow()).toBe(false);
    expect(history.whyNot('undo')).toBe('Open Room or Wall features to undo changes to the wall.');
    const before = doc.getState();
    expect(history.undo()).toBe(false);
    expect(doc.getState()).toBe(before);
    expect(switchX(doc)).toBe(inches(100) + 16);
    expect(doc.getState().doc.wall.width).toBe(inches(120));
    // The store itself still has steps: it is this that refuses.
    expect(doc.getState().canUndo).toBe(true);

    // Redo of the planning step is allowed.
    expect(history.canRedoNow()).toBe(true);
    expect(history.redo()).toBe(true);
    expect(frameX(doc)).toBe(inches(20) + 16);
  });

  it('with the wall open, Undo steps through wall entries and is refused at a planning entry', () => {
    const rig = planned();
    const { history, doc, wallEdit } = rig;
    wallEdit.getState().openEdit('features');
    // The planning edit on top touches only a piece, so it can be undone with the wall open too.
    expect(history.canUndoNow()).toBe(true);
    expect(history.whyNot('undo')).toBeNull();
    expect(history.undo()).toBe(true);
    expect(frameX(doc)).toBe(inches(20));

    // Then the wall edits are reachable from the wall step, newest first.
    expect(history.whyNot('undo')).toBeNull();
    expect(history.undo()).toBe(true);
    expect(switchX(doc)).toBe(inches(100));
    expect(history.undo()).toBe(true);
    expect(doc.getState().doc.wall.width).toBe(inches(144));
    expect(history.canUndoNow()).toBe(false);
    // Nothing left at all: no reason to give.
    expect(history.whyNot('undo')).toBeNull();
  });

  it('Redo mirrors it: refused when the next step to redo belongs to the other mode', () => {
    const rig = planned();
    const { history, doc, wallEdit } = rig;
    history.undo();
    wallEdit.getState().openEdit('features');
    history.undo();
    history.undo();
    // Redo stack, next first: width, switch, frame.
    expect(redoModes(rig)).toEqual(['planning', 'wall', 'wall']);
    wallEdit.getState().close();
    expect(history.canRedoNow()).toBe(false);
    expect(history.whyNot('redo')).toBe('Open Room or Wall features to redo changes to the wall.');
    expect(history.redo()).toBe(false);
    expect(doc.getState().doc.wall.width).toBe(inches(144));

    wallEdit.getState().openEdit('features');
    expect(history.redo()).toBe(true);
    expect(history.redo()).toBe(true);
    expect(switchX(doc)).toBe(inches(100) + 16);
    // The frame's move touches only a piece: it can be redone with the wall open too.
    expect(history.canRedoNow()).toBe(true);
    expect(history.whyNot('redo')).toBeNull();
    expect(history.redo()).toBe(true);
    expect(frameX(doc)).toBe(inches(20) + 16);
  });

  it('a planning edit that is more than a piece (an area) is refused with the wall open, with the reason', () => {
    const rig = setup();
    const { history, doc, wallEdit } = rig;
    const area = addArea(doc, 'clear');
    if (area === null) throw new Error('expected an area');
    expect(modes(rig)).toEqual(['planning']);
    wallEdit.getState().openEdit('features');
    expect(history.canUndoNow()).toBe(false);
    expect(history.whyNot('undo')).toBe('Leave this step to undo changes made outside it.');
    expect(history.undo()).toBe(false);
    wallEdit.getState().close();
    expect(history.undo()).toBe(true);
    wallEdit.getState().openEdit('features');
    expect(history.canRedoNow()).toBe(false);
    expect(history.whyNot('redo')).toBe('Leave this step to redo changes made outside it.');
    expect(history.redo()).toBe(false);
  });

  it('never reorders: whatever is pressed in whichever mode, the edits applied are always the oldest ones, in order', () => {
    const rig = planned();
    const { history, doc, wallEdit } = rig;
    const depths = new Set<number>();
    // Every button in both modes, many times over, in a fixed scrambled order.
    for (let i = 0; i < 120; i++) {
      if ((i * 7) % 5 < 2) {
        if (wallEdit.getState().open) wallEdit.getState().close();
        else wallEdit.getState().openEdit('features');
      }
      if ((i * 11) % 3 === 0) history.redo();
      else history.undo();
      const s = doc.getState();
      // The three edits, oldest first: once one is not applied, none after it is.
      const applied = [s.doc.wall.width === inches(120), switchX(doc) === inches(100) + 16, frameX(doc) === inches(20) + 16];
      const count = applied.filter(Boolean).length;
      expect(applied).toEqual([0, 1, 2].map((n) => n < count));
      expect(s.undoStack).toHaveLength(count);
      expect(s.redoStack).toHaveLength(3 - count);
      depths.add(count);
    }
    // And it is not stuck: every depth of the history was reached.
    expect([...depths].sort()).toEqual([0, 1, 2, 3]);
  });

  it('the sentences', () => {
    expect(REFUSALS.wall.undo).toBe('Open Room or Wall features to undo changes to the wall.');
    expect(REFUSALS.planning.undo).toBe('Leave this step to undo changes made outside it.');
  });
});

describe('the Undo and Redo keys', () => {
  it('do nothing when refused, and say why over the canvas', () => {
    const doc = createDocStore(wall());
    const wallEdit = createWallEditStore();
    const ui = createUiStore();
    const stores = { doc, ui, wallEdit };
    historyModesFor(doc, wallEdit);
    wallEdit.getState().openEdit('features');
    moveSwitch(doc, 16);
    wallEdit.getState().close();
    moveFrame(doc, 16);

    expect(runCommand('undo', stores)).toBe(true);
    expect(frameX(doc)).toBe(inches(20));
    expect(ui.getState().notice).toBeNull();
    // The switch's move is next, and the wall is closed.
    expect(runCommand('undo', stores)).toBe(true);
    expect(switchX(doc)).toBe(inches(100) + 16);
    expect(ui.getState().notice).toBe('Open Room or Wall features to undo changes to the wall.');
    ui.getState().setNotice(null);

    wallEdit.getState().openEdit('features');
    // The frame's move touches only a piece: with the wall open it redoes, with nothing to say.
    expect(runCommand('redo', stores)).toBe(true);
    expect(frameX(doc)).toBe(inches(20) + 16);
    expect(ui.getState().notice).toBeNull();
    expect(runCommand('undo', stores)).toBe(true);
    expect(runCommand('undo', stores)).toBe(true);
    expect(switchX(doc)).toBe(inches(100));
  });
});

describe('areas and the ceiling margin', () => {
  const at = (...path: Array<string | number>) => ({ op: 'replace' as const, path, value: 0 });

  it('every field of the doc is placed: the areas are either, the wall, its spacing and its features are wall', () => {
    expect(FIELD_MODES).toMatchObject({ areas: 'either', areaOrder: 'either', wall: 'wall', constraints: 'wall', fixtures: 'wall', items: 'either' });
    expect(changesWall({ patches: [at('areas', 'a1', 'rect', 'x')] })).toBe(false);
    expect(changesWall({ patches: [at('areaOrder', 0)] })).toBe(false);
    expect(changesWall({ patches: [at('constraints', 'ceilingMargin')] })).toBe(true);
    // No field is `planning` now: an area edit takes the mode it was made in, so this is false for everything.
    expect(changesOnlyPlan({ patches: [at('areas', 'a1', 'name'), at('areaOrder', 0), at('updatedAt')] })).toBe(false);
    expect(changesOnlyPlan({ patches: [at('areas', 'a1', 'name'), at('items', 'a', 'rect')] })).toBe(false);
    expect(changesOnlyPlan({ patches: [at('updatedAt')] })).toBe(false);
    expect(changesOnlyPlan({ patches: [at('positionRefs', 'a1')] }, (key) => key === 'a1')).toBe(false);
    expect(changesOnlyPlan({ patches: [at('positionRefs', 'f1')] }, (key) => key === 'a1')).toBe(false);
  });

  it('every kind of area edit is a planning edit, and undoes step by step while planning', () => {
    const rig = setup();
    const area = addArea(rig.doc, 'layout');
    if (area === null) throw new Error('expected an area');
    moveArea(rig.doc, area, { x: inches(10), y: inches(30) });
    resizeArea(rig.doc, area, rect(inches(10), inches(30), inches(40), inches(30)));
    updateArea(rig.doc, area, { name: 'Left' });
    updateArea(rig.doc, area, { mode: 'salon', seed: 2, gap: inches(3) });
    setPositionRef(rig.doc, area, 'x', 'right');
    addSuggestedAreas(rig.doc);
    removeArea(rig.doc, area);
    const steps = rig.doc.getState().undoStack.length;
    expect(steps).toBeGreaterThanOrEqual(7);
    expect(modes(rig).every((mode) => mode === 'planning')).toBe(true);
    for (let i = 0; i < steps; i++) expect(rig.history.undo()).toBe(true);
    expect(rig.doc.getState().doc.areaOrder).toEqual([]);
  });

  it('an area edit made with the wall open is a wall edit: it waits for the wall step to be undone', () => {
    const rig = setup();
    rig.wallEdit.getState().openEdit('features');
    const area = addArea(rig.doc, 'clear');
    if (area === null) throw new Error('expected an area');
    moveSwitch(rig.doc, 16);
    expect(modes(rig)).toEqual(['wall', 'wall']);
    expect(rig.history.undo()).toBe(true);
    expect(rig.history.undo()).toBe(true);
    expect(rig.doc.getState().doc.areas[area as AreaId]).toBeUndefined();
    rig.history.redo();
    rig.history.redo();
    rig.wallEdit.getState().close();
    expect(rig.history.undo()).toBe(false);
    expect(rig.history.whyNot('undo')).toBe(REFUSALS.wall.undo);
    rig.wallEdit.getState().openEdit('features');
    rig.history.undo();
    expect(rig.history.undo()).toBe(true);
    expect(rig.doc.getState().doc.areas[area as AreaId]).toBeUndefined();
  });

  it('a ceiling margin change is a wall edit, like the other spacing rules, from wherever it is made', () => {
    const rig = setup();
    setConstraints(rig.doc, { ceilingMargin: inches(6) });
    expect(modes(rig)).toEqual(['wall']);
    expect(rig.history.undo()).toBe(false);
    expect(rig.history.whyNot('undo')).toBe(REFUSALS.wall.undo);
  });
});
