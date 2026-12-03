import { contains, inches, wallBounds } from '@salon/geometry';
import { distribute } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import { selectCollisions } from '../../doc/collisions';
import { createDefaultWall } from '../../doc/defaultRoom';
import { suggestAreas } from '../../doc/suggestAreas';
import { createEmptyDoc } from '../../doc/defaults';
import { loadCatalog } from '../../doc/catalog';
import { addCustomRow, EMPTY_PICKER, setOrientation, setProductQuantity, setQuantity, type PickerState } from '../../doc/framePicker';
import { newDocId } from '../../doc/ids';
import { parseDoc } from '../../doc/schema';
import type { AreaId, FixtureId, Pt, WallDoc } from '../../doc/types';
import { createWallEditStore } from '../../wallEdit/wallEditStore';
import { handleRequest } from '../../worker/handleRequest';
import type { LayoutJob, LayoutOutcome } from '../../worker/protocol';
import { createDocStore } from '../docStore';
import { createLayoutSession } from '../layoutSession';
import { createUiStore } from '../uiStore';
import { addArea, moveArea, removeArea, updateArea } from './areas';
import { removeFixture } from './fixtures';
import { setWallWidth } from './wall';
import { addPickedPieces, addPiecesLabel, restartWall, startingDoc, startingPointNeedsConfirm } from './onboarding';

/** The real engine, run at once: what the worker does, without the worker. */
const realEngine = (job: LayoutJob): Promise<LayoutOutcome> => Promise.resolve(handleRequest({ jobId: 1, ...job }, distribute));

/** 3 × 8×10, 2 × 11×14 landscape and one custom 13" × 19". */
const six = (): PickerState =>
  addCustomRow(setOrientation(setQuantity(setQuantity(EMPTY_PICKER, 'frame:8x10', 3), 'frame:11x14', 2), 'frame:11x14', 'landscape'), inches(13), inches(19));

function rig(doc: WallDoc, runLayout: (job: LayoutJob) => Promise<LayoutOutcome> = realEngine) {
  const store = createDocStore(doc);
  const ui = createUiStore();
  const wallEdit = createWallEditStore();
  const session = createLayoutSession({ doc: store, ui, runLayout, now: () => 1000, reportInvalid: () => undefined });
  wallEdit.getState().startOnboarding();
  wallEdit.getState().showStep('frames');
  return { doc: store, ui, wallEdit, session };
}

const labels = (stores: { doc: ReturnType<typeof createDocStore> }): string[] => stores.doc.getState().undoStack.map((e) => e.label);
const frames = (doc: WallDoc) => Object.values(doc.items).filter((item) => item.type === 'frame');
const tvOf = (doc: WallDoc) => Object.values(doc.items).find((item) => item.type === 'tv');

describe('startingDoc and restartWall', () => {
  const current = { ...createDefaultWall({ id: newDocId(() => 'wall'), name: 'Hall', now: '2026-12-01T09:00:00.000Z', displayUnit: 'metric' }) };

  it('gives the same saved wall the other starting point: a blank 12′ × 8′ wall at the 58" centerline', () => {
    const blank = startingDoc(current, 'blank', '2026-12-02T10:00:00.000Z');
    expect(blank).toMatchObject({ id: 'wall', name: 'Hall', displayUnit: 'metric', createdAt: '2026-12-01T09:00:00.000Z', updatedAt: '2026-12-02T10:00:00.000Z' });
    expect(wallBounds(blank.wall)).toMatchObject({ w: inches(144), h: inches(96) });
    expect(blank.fixtures).toEqual({});
    expect(blank.items).toEqual({});
    expect(blank.wall.trim).toEqual({ baseboard: null, crown: null, chairRail: null });
    expect(blank.constraints.centerlineHeight).toBe(inches(58));
    expect(parseDoc(blank).ok).toBe(true);
  });

  it('and back to the example room, with ids of its own', () => {
    const again = startingDoc(startingDoc(current, 'blank'), 'example');
    expect(again).toMatchObject({ id: 'wall', name: 'Hall', displayUnit: 'metric', createdAt: current.createdAt });
    expect(wallBounds(again.wall).w).toBe(inches(280));
    expect(Object.keys(again.fixtures)).toHaveLength(5);
    expect(Object.keys(again.fixtures)).not.toEqual(Object.keys(current.fixtures));
    expect(Object.values(again.items).map((item) => item.type)).toEqual(['tv']);
  });

  it('asks first only once the wall has been changed', () => {
    const stores = rig(createDefaultWall());
    expect(startingPointNeedsConfirm(stores.doc)).toBe(false);
    setWallWidth(stores.doc, inches(200));
    expect(startingPointNeedsConfirm(stores.doc)).toBe(true);
    // An undone change can still be redone: that is work too.
    stores.doc.getState().undo();
    expect(startingPointNeedsConfirm(stores.doc)).toBe(true);
  });

  it('replaces the wall, drops the selection and the history, and remembers the starting point', () => {
    const stores = rig(createDefaultWall());
    stores.wallEdit.getState().showStep('room');
    const tv = tvOf(stores.doc.getState().doc);
    if (tv === undefined) throw new Error('no TV');
    stores.ui.getState().setSelection([tv.id]);
    setWallWidth(stores.doc, inches(200));
    const id = stores.doc.getState().doc.id;

    restartWall(stores, 'blank');
    expect(stores.doc.getState().doc.id).toBe(id);
    expect(wallBounds(stores.doc.getState().doc.wall).w).toBe(inches(144));
    expect(stores.ui.getState().selection).toEqual([]);
    expect(stores.doc.getState()).toMatchObject({ canUndo: false, canRedo: false });
    expect(stores.wallEdit.getState()).toMatchObject({ mode: 'onboarding', step: 'room', startingPoint: 'blank', open: true });
    expect(startingPointNeedsConfirm(stores.doc)).toBe(false);

    restartWall(stores, 'example');
    expect(wallBounds(stores.doc.getState().doc.wall).w).toBe(inches(280));
    expect(stores.wallEdit.getState().startingPoint).toBe('example');
  });
});

describe('addPickedPieces', () => {
  it('names its step by what it did', () => {
    expect(addPiecesLabel(1, false)).toBe('Add 1 piece');
    expect(addPiecesLabel(6, false)).toBe('Add 6 pieces');
    expect(addPiecesLabel(6, true)).toBe('Add and arrange 6 pieces');
  });

  it('with arranging on: adds the pieces, arranges them around the locked TV and the wall features, as ONE undo step', async () => {
    const stores = rig(createDefaultWall());
    const before = stores.doc.getState().doc;
    const tvBefore = tvOf(before);
    stores.wallEdit.getState().setPicker(six());

    const result = await addPickedPieces(stores);
    const after = stores.doc.getState().doc;
    expect(result.arranged).toBe('committed');
    expect(result.ids).toHaveLength(6);
    expect(frames(after)).toHaveLength(6);
    expect(frames(after).map((f) => `${f.rect.w / 16}x${f.rect.h / 16}`).sort()).toEqual(['13x19', '14x11', '14x11', '8x10', '8x10', '8x10']);
    // Nothing collides, and the TV has not moved.
    expect(selectCollisions(after)).toEqual([]);
    expect(tvOf(after)).toEqual(tvBefore);
    expect(after.zone.lastMode).toBe('salon');
    expect(parseDoc(after).ok).toBe(true);
    // Onboarding is over, with the new pieces selected and the result on show.
    expect(stores.wallEdit.getState()).toMatchObject({ mode: 'planning', open: false });
    expect([...stores.ui.getState().selection].sort()).toEqual([...result.ids].sort());
    expect(stores.ui.getState().layout).toMatchObject({ status: 'done', revision: stores.doc.getState().revision, summary: { mode: 'salon', pieces: 6 } });

    // One step: undo takes the pieces and the arrangement away together, redo puts both back.
    expect(labels(stores)).toEqual(['Add and arrange 6 pieces']);
    stores.doc.getState().undo();
    expect(stores.doc.getState().doc.items).toEqual(before.items);
    expect(stores.doc.getState().doc.zone).toEqual(before.zone);
    expect(stores.doc.getState().canUndo).toBe(false);
    stores.doc.getState().redo();
    expect(stores.doc.getState().doc.items).toEqual(after.items);
    expect(stores.doc.getState().doc.zone.lastMode).toBe('salon');
  });

  it('arranging on the example room splits the pieces across its two layout areas, as ONE undo step', async () => {
    const stores = rig(createDefaultWall());
    const before = stores.doc.getState().doc;
    const picked = [
      ['frame:16x20', 2],
      ['frame:11x14', 4],
      ['frame:8x10', 6],
      ['frame:6x8', 4],
    ].reduce((p, [id, n]) => setQuantity(p, id as string, n as number), EMPTY_PICKER);
    stores.wallEdit.getState().setPicker(picked);

    const result = await addPickedPieces(stores);
    const after = stores.doc.getState().doc;
    expect(result.arranged).toBe('committed');
    expect(frames(after)).toHaveLength(16);
    // Every frame is wholly inside one layout area, and both areas have some.
    const areas = after.areaOrder.map((id) => after.areas[id] as WallDoc['areas'][AreaId]);
    expect(areas.map((area) => area.name)).toEqual(['Between the doors', 'Right of the door']);
    const inArea = frames(after).map((frame) => areas.findIndex((area) => contains(area.rect, frame.rect)));
    expect(inArea.every((i) => i >= 0)).toBe(true);
    expect(new Set(inArea)).toEqual(new Set([0, 1]));
    expect(selectCollisions(after)).toEqual([]);
    expect(tvOf(after)).toEqual(tvOf(before));
    expect(after.zone.lastMode).toBe('salon');
    // Each area's seed is written, and the summary says where the pieces went.
    const layout = stores.ui.getState().layout;
    if (layout.status !== 'done') throw new Error('expected a result');
    expect(layout.summary.areas?.map((a) => a.name)).toEqual(['Between the doors', 'Right of the door']);
    expect(layout.summary.areas?.reduce((n, a) => n + a.pieces, 0)).toBe(16);
    for (const entry of layout.summary.areas ?? []) expect(after.areas[entry.id]?.layoutSeed).toBe(entry.variants?.index);

    // One step: undo takes the pieces and the arrangement away together (areas and their seeds included), redo puts both back.
    expect(labels(stores)).toEqual(['Add and arrange 16 pieces']);
    stores.doc.getState().undo();
    expect(stores.doc.getState().doc.items).toEqual(before.items);
    expect(stores.doc.getState().doc.areas).toEqual(before.areas);
    expect(stores.doc.getState().doc.zone).toEqual(before.zone);
    expect(stores.doc.getState().canUndo).toBe(false);
    stores.doc.getState().redo();
    expect(stores.doc.getState().doc.items).toEqual(after.items);
    expect(stores.doc.getState().doc.areas).toEqual(after.areas);
  });

  describe('the example room’s shipped areas after edits in the room step', () => {
    const areasOf = (doc: WallDoc) => doc.areaOrder.map((id) => doc.areas[id] as WallDoc['areas'][AreaId]);
    const shape = (doc: WallDoc) => areasOf(doc).map((area) => [area.name, area.rect, area.kind, area.layoutMode, area.gap]);
    const doorOf = (doc: WallDoc) => Object.values(doc.fixtures).find((f) => f.label === 'Door');
    /** The suggestions for `doc` as it is, with its own areas taken away: what fresh areas would be. */
    const fresh = (doc: WallDoc) => suggestAreas({ ...doc, areas: {}, areaOrder: [] });

    it('a door deleted before "Arrange for me": the areas are worked out again for the room, in the same undo step', async () => {
      const stores = rig(createDefaultWall());
      const shipped = stores.doc.getState().doc;
      const door = doorOf(shipped);
      if (door === undefined) throw new Error('no door');
      removeFixture(stores.doc, door.id as FixtureId);
      const edited = stores.doc.getState().doc;
      // The shipped areas no longer match what the room would suggest.
      expect(areasOf(edited).map((a) => [a.name, a.rect])).not.toEqual(fresh(edited).map((a) => [a.name, a.rect]));
      stores.wallEdit.getState().setPicker(six());

      const result = await addPickedPieces(stores);
      const after = stores.doc.getState().doc;
      expect(result.arranged).toBe('committed');
      expect(areasOf(after).map((a) => [a.name, a.rect])).toEqual(fresh(edited).map((a) => [a.name, a.rect]));
      expect(areasOf(after).every((a) => a.kind === 'layout' && a.layoutMode === null)).toBe(true);
      // Every frame landed wholly in one of the new areas, with nothing marked.
      expect(frames(after).every((f) => areasOf(after).some((a) => contains(a.rect, f.rect)))).toBe(true);
      expect(selectCollisions(after)).toEqual([]);
      expect(parseDoc(after).ok).toBe(true);
      // One step: undo gives back the pieces and the areas as the room had them, but not the deleted door.
      expect(labels(stores)).toEqual(['Remove Door', 'Add and arrange 6 pieces']);
      stores.doc.getState().undo();
      expect(stores.doc.getState().doc.areas).toEqual(edited.areas);
      expect(stores.doc.getState().doc.areaOrder).toEqual(edited.areaOrder);
      expect(stores.doc.getState().doc.items).toEqual(edited.items);
    });

    it('a resized wall: the areas follow the wall, and the unfitting shipped ones go', async () => {
      const stores = rig(createDefaultWall());
      setWallWidth(stores.doc, inches(200));
      const edited = stores.doc.getState().doc;
      stores.wallEdit.getState().setPicker(six());
      expect((await addPickedPieces(stores)).arranged).toBe('committed');
      const after = stores.doc.getState().doc;
      expect(areasOf(after).map((a) => [a.name, a.rect])).toEqual(fresh(edited).map((a) => [a.name, a.rect]));
      for (const area of areasOf(after)) expect(contains(wallBounds(after.wall), area.rect)).toBe(true);
    });

    it('the room as it came: its areas are kept as they are, with no extra step', async () => {
      const stores = rig(createDefaultWall());
      const shipped = stores.doc.getState().doc;
      stores.wallEdit.getState().setPicker(six());
      expect((await addPickedPieces(stores)).arranged).toBe('committed');
      expect(stores.doc.getState().doc.areas).toEqual(shipped.areas);
      expect(labels(stores)).toEqual(['Add and arrange 6 pieces']);
    });

    it('an area the user moved, one they drew and one with its own layout are left alone, door deleted or not', async () => {
      const edits: Array<[string, (stores: ReturnType<typeof rig>) => void]> = [
        ['moved', (stores) => moveArea(stores.doc, stores.doc.getState().doc.areaOrder[0] as AreaId, { x: inches(100), y: inches(20) } as Pt)],
        ['drawn', (stores) => void addArea(stores.doc, 'clear')],
        ['own layout', (stores) => updateArea(stores.doc, stores.doc.getState().doc.areaOrder[1] as AreaId, { gap: inches(4) })],
        ['removed', (stores) => removeArea(stores.doc, stores.doc.getState().doc.areaOrder[1] as AreaId)],
        ['renamed', (stores) => updateArea(stores.doc, stores.doc.getState().doc.areaOrder[0] as AreaId, { name: 'Over the sofa' })],
      ];
      for (const [what, edit] of edits) {
        const stores = rig(createDefaultWall());
        edit(stores);
        const door = doorOf(stores.doc.getState().doc);
        if (door === undefined) throw new Error('no door');
        removeFixture(stores.doc, door.id as FixtureId);
        const edited = stores.doc.getState().doc;
        stores.wallEdit.getState().setPicker(six());
        await addPickedPieces(stores);
        const after = stores.doc.getState().doc;
        expect(shape(after), what).toEqual(shape(edited));
        expect(after.areaOrder, what).toEqual(edited.areaOrder);
      }
    });
  });

  it('with arranging off: adds them by the default placement, selected, as one step, and runs nothing', async () => {
    const jobs: LayoutJob[] = [];
    const stores = rig(createDefaultWall(), (job) => {
      jobs.push(job);
      return realEngine(job);
    });
    stores.wallEdit.getState().setPicker(six());
    stores.wallEdit.getState().setArrange(false);
    const result = await addPickedPieces(stores);
    expect(result).toMatchObject({ arranged: null });
    expect(result.ids).toHaveLength(6);
    expect(jobs).toEqual([]);
    expect(frames(stores.doc.getState().doc)).toHaveLength(6);
    expect(stores.ui.getState().selection).toEqual(result.ids);
    expect(labels(stores)).toEqual(['Add 6 pieces']);
    expect(stores.wallEdit.getState().mode).toBe('planning');
    expect(stores.ui.getState().layout).toEqual({ status: 'idle' });
    // They sit in a staggered row on the centerline, no two square on each other.
    const corners = frames(stores.doc.getState().doc).map((f) => `${f.rect.x},${f.rect.y + f.rect.h}`);
    expect(new Set(corners).size).toBe(6);
  });

  it('with real frames: loads the catalogue, adds them with their product beside the generic sizes, as one undo step, the products remembered', async () => {
    const catalog = await loadCatalog();
    const abel = 'cb2|abel black picture frame|black|8x10';
    const stores = rig(createDefaultWall());
    stores.wallEdit.getState().setPicker(setQuantity(setProductQuantity(setProductQuantity(EMPTY_PICKER, abel, 2), 'nobody|no such frame||1x1', 1), 'frame:8x10', 1));
    stores.wallEdit.getState().setArrange(false);
    const result = await addPickedPieces(stores);
    // The product the catalogue lacks is dropped; the rest are three frames, two of them Abel.
    expect(result.ids).toHaveLength(3);
    const added = frames(stores.doc.getState().doc);
    expect(added.filter((f) => f.productRef?.id === abel)).toHaveLength(2);
    expect(added.find((f) => f.productRef?.id === abel)?.productRef).toMatchObject({ retailer: 'CB2', product: 'Abel Black Picture Frame', id: catalog.byId.get(abel)?.id });
    expect(labels(stores)).toEqual(['Add 3 pieces']);
    stores.doc.getState().undo();
    expect(frames(stores.doc.getState().doc)).toHaveLength(0);
  });

  it('when the pieces do not fit: still adds them, one step, and shows the fit failure in the unfolded panel', async () => {
    // A 30" × 30" wall cannot take six frames.
    const stores = rig(createEmptyDoc({ width: inches(30), height: inches(30) }));
    stores.wallEdit.getState().setPicker(six());
    const result = await addPickedPieces(stores);
    expect(result.arranged).toBe('failed');
    expect(frames(stores.doc.getState().doc)).toHaveLength(6);
    expect(labels(stores)).toEqual(['Add 6 pieces']);
    expect(stores.ui.getState().selection).toEqual(result.ids);
    expect(stores.ui.getState().layout).toMatchObject({ status: 'failed', revision: stores.doc.getState().revision, failure: { mode: 'salon', pieces: 6 } });
    expect(stores.ui.getState().layoutPanelOpen).toBe(true);
    expect(stores.wallEdit.getState().mode).toBe('planning');
  });

  it('leaves the two steps apart when the wall changed while the engine was working', async () => {
    let answer: (() => void) | null = null;
    const stores = rig(createDefaultWall(), (job) => new Promise((resolve) => (answer = () => resolve(handleRequest({ jobId: 1, ...job }, distribute)))));
    stores.wallEdit.getState().setPicker(six());
    const pending = addPickedPieces(stores);
    setWallWidth(stores.doc, inches(300));
    (answer as (() => void) | null)?.();
    expect((await pending).arranged).toBe('stale');
    expect(labels(stores)).toEqual(['Add 6 pieces', 'Set wall width']);
  });

  it('adds nothing for an empty picker or one over the cap, and an empty one still ends onboarding', async () => {
    const over = rig(createDefaultWall());
    over.wallEdit.getState().setPicker(['frame:6x8', 'frame:8x10', 'frame:11x14', 'frame:16x20'].reduce((p, id) => setQuantity(p, id, 20), EMPTY_PICKER));
    expect(await addPickedPieces(over)).toEqual({ ids: [], arranged: null });
    expect(over.doc.getState().canUndo).toBe(false);
    // Over the cap the panel stays, with its message.
    expect(over.wallEdit.getState()).toMatchObject({ mode: 'onboarding', step: 'frames' });

    const empty = rig(createDefaultWall());
    expect(await addPickedPieces(empty)).toEqual({ ids: [], arranged: null });
    expect(empty.doc.getState().canUndo).toBe(false);
    expect(empty.wallEdit.getState().mode).toBe('planning');
  });
});
