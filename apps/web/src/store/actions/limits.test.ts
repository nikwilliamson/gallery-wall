/**
 * L1: the app never commits a wall its own import schema would refuse (`doc/limits.ts`).
 * Each guard is tested directly, and then a property: after any run of the app's own
 * add / duplicate / group / move / resize / typed-edit actions, the wall still opens.
 */
import { inches, rect, sx, wallBounds } from '@salon/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, createFrame, createTv } from '../../doc/defaults';
import { EMPTY_PICKER, setQuantity } from '../../doc/framePicker';
import { MAX_CONSTRAINT, MAX_DIAGONAL_INCHES, MAX_FIXTURES, MAX_GROUPS, MAX_ITEMS, MAX_LENGTH, MAX_POSITION } from '../../doc/limits';
import type { ParseDocResult } from '../../doc/schema';
import { exportDoc, importDoc } from '../../doc/serialize';
import { createSampleDoc } from '../../doc/testing';
import type { AreaId, FixtureId, Group, GroupId, ItemId, LayoutAreaDoc, Sx, WallDoc } from '../../doc/types';
import { checkLimit, type LengthKind } from '../../doc/validate';
import { resizeDrag, resizePieceOf, resizePieceOfArea, HANDLES } from '../../interaction/resize';
import { PLANNING } from '../../interaction/selection';
import { createWallEditStore } from '../../wallEdit/wallEditStore';
import { createDocStore, type DocStore } from '../docStore';
import { createLayoutSession } from '../layoutSession';
import { createUiStore, type UiStore } from '../uiStore';
import { addAreaAndSelect, addSuggestedAreas, moveArea, moveAreasBy, resizeArea, updateArea } from './areas';
import { addFixture, addWallFeature } from './fixtures';
import { groupSelection } from './groups';
import { addItem, addItems, addLibraryPiece, moveItem, placeLibraryPiece, updateItem } from './items';
import { addPickedPieces } from './onboarding';
import { duplicatePieces, duplicateSelection, movePieces, nudgeSelection } from './selection';
import { setConstraints, setWallHeight, setWallWidth } from './wall';

const FOOT = inches(12);
const PIECES_NOTICE = 'A wall can hold up to 500 pieces. Remove some before adding more.';
const FEATURES_NOTICE = 'A wall can hold up to 200 wall features. Remove some before adding more.';
const GROUPS_NOTICE = 'A wall can hold up to 200 groups. Remove some before adding more.';

/** A blank wall with `n` 8×10 frames on it, `piece0`…, in a grid well inside the position limits. */
function wallWith(n: number): WallDoc {
  const doc = createEmptyDoc();
  for (let i = 0; i < n; i++) {
    const id = `piece${i}` as ItemId;
    doc.items[id] = createFrame(rect(inches(10 * (i % 25)), inches(12 * Math.floor(i / 25)), inches(8), inches(10)), { id, label: `Frame ${i + 1}` });
    doc.itemOrder.push(id);
  }
  return doc;
}

/** `doc` with `n` two-piece groups made of its first `2n` pieces. */
function withGroups(doc: WallDoc, n: number): WallDoc {
  for (let g = 0; g < n; g++) {
    const id = `group${g}` as GroupId;
    const members = [doc.itemOrder[2 * g], doc.itemOrder[2 * g + 1]].filter((m): m is ItemId => m !== undefined);
    const group: Group = { id, name: `Group ${g + 1}`, memberIds: members, parentGroupId: null, locked: false, layoutMode: null, layoutSeed: 1 };
    doc.groups[id] = group;
    for (const m of members) {
      const item = doc.items[m];
      if (item !== undefined) item.groupId = id;
    }
  }
  return doc;
}

const rig = (doc: WallDoc): { store: DocStore; ui: UiStore } => ({ store: createDocStore(doc), ui: createUiStore() });
const pieces = (...raw: string[]): ItemId[] => raw.map((id) => id as ItemId);
const count = (store: DocStore): number => Object.keys(store.getState().doc.items).length;
/** The wall as the app would save and reopen it. */
const reopens = (doc: WallDoc): ParseDocResult => importDoc(exportDoc(doc));
const opens = (store: DocStore): void => {
  expect(reopens(store.getState().doc)).toMatchObject({ ok: true });
};

describe('the count limits: nothing is added past them, and the user is told', () => {
  it('a library click adds the 500th piece and refuses the 501st', () => {
    const { store, ui } = rig(wallWith(MAX_ITEMS - 1));
    expect(addLibraryPiece(store, ui, 'frame:8x10', 'portrait')).not.toBeNull();
    expect(count(store)).toBe(MAX_ITEMS);
    expect(ui.getState().notice).toBeNull();
    const steps = store.getState().undoStack.length;
    const selection = ui.getState().selection;

    expect(addLibraryPiece(store, ui, 'frame:8x10', 'portrait')).toBeNull();
    expect(count(store)).toBe(MAX_ITEMS);
    expect(store.getState().undoStack).toHaveLength(steps);
    expect(ui.getState().notice).toBe(PIECES_NOTICE);
    expect(ui.getState().selection).toEqual(selection);
    opens(store);
  });

  it('a drag from the library is refused the same way', () => {
    const { store, ui } = rig(wallWith(MAX_ITEMS));
    expect(placeLibraryPiece(store, ui, 'frame:8x10', 'portrait', { x: inches(300), y: inches(40) })).toBeNull();
    expect(count(store)).toBe(MAX_ITEMS);
    expect(ui.getState().notice).toBe(PIECES_NOTICE);
  });

  it('addItem and addItems add nothing past the cap, all or nothing', () => {
    const store = createDocStore(wallWith(MAX_ITEMS - 1));
    const frame = (raw: string) => createFrame(rect(inches(0), inches(0), inches(8), inches(10)), { id: raw as ItemId, label: raw });
    expect(addItems(store, [frame('a'), frame('b')], 'Add 2 pieces')).toEqual([]);
    expect(count(store)).toBe(MAX_ITEMS - 1);
    expect(addItem(store, frame('a'))).toBe(true);
    expect(addItem(store, frame('b'))).toBe(false);
    expect(count(store)).toBe(MAX_ITEMS);
    opens(store);
  });

  it('Cmd/Ctrl+D and Alt-drag copy nothing when the copies would not all fit', () => {
    const { store, ui } = rig(wallWith(MAX_ITEMS - 1));
    ui.getState().setSelection(pieces('piece0', 'piece1'));
    expect(duplicateSelection(store, ui)).toEqual([]);
    expect(count(store)).toBe(MAX_ITEMS - 1);
    expect(store.getState().canUndo).toBe(false);
    expect(ui.getState().notice).toBe(PIECES_NOTICE);
    expect(ui.getState().selection).toEqual(['piece0', 'piece1']);
    expect(ui.getState().lastDuplicateOffset).toBeNull();

    // One copy still fits.
    expect(duplicatePieces(store, ui, ['piece0'], { x: 16, y: 16 })).toHaveLength(1);
    expect(count(store)).toBe(MAX_ITEMS);
    expect(ui.getState().notice).toBeNull();
    expect(duplicatePieces(store, ui, ['piece0'], { x: 16, y: 16 })).toEqual([]);
    expect(ui.getState().notice).toBe(PIECES_NOTICE);
    opens(store);
  });

  it('duplicating a group is refused at the group cap', () => {
    const { store, ui } = rig(withGroups(wallWith(2 * MAX_GROUPS), MAX_GROUPS));
    expect(duplicatePieces(store, ui, ['group0'], { x: 16, y: 0 })).toEqual([]);
    expect(Object.keys(store.getState().doc.groups)).toHaveLength(MAX_GROUPS);
    expect(count(store)).toBe(2 * MAX_GROUPS);
    expect(ui.getState().notice).toBe(GROUPS_NOTICE);
    opens(store);
  });

  it('a copy that would land beyond the position limit is not made', () => {
    const { store, ui } = rig(wallWith(1));
    expect(duplicatePieces(store, ui, ['piece0'], { x: MAX_POSITION + 16, y: 0 })).toEqual([]);
    expect(count(store)).toBe(1);
    expect(ui.getState().notice).toMatch(/200 ft/);
    // Repeating Cmd/Ctrl+D walks the copies away from the wall, and stops at the limit.
    ui.getState().setSelection(pieces('piece0'));
    ui.getState().setLastDuplicateOffset({ x: 30 * FOOT, y: 0 });
    for (let i = 0; i < 10; i++) duplicateSelection(store, ui);
    expect(count(store)).toBeLessThan(11);
    opens(store);
  });

  it('grouping is refused at the group cap', () => {
    const { store, ui } = rig(withGroups(wallWith(2 * MAX_GROUPS + 2), MAX_GROUPS));
    ui.getState().setSelection(pieces(`piece${2 * MAX_GROUPS}`, `piece${2 * MAX_GROUPS + 1}`));
    expect(groupSelection(store, ui)).toEqual({ ok: false, reason: 'limit', message: GROUPS_NOTICE });
    expect(Object.keys(store.getState().doc.groups)).toHaveLength(MAX_GROUPS);
    expect(store.getState().canUndo).toBe(false);
    expect(ui.getState().notice).toBe(GROUPS_NOTICE);
    opens(store);
  });

  it('a wall feature is refused past 200, by click or directly', () => {
    const doc = createEmptyDoc();
    for (let i = 0; i < MAX_FIXTURES - 1; i++) {
      const id = `fixture${i}` as FixtureId;
      doc.fixtures[id] = { type: 'fixture', id, label: `Switch ${i}`, preset: 'switch-single', shape: 'rect', rect: rect(inches(i % 100), inches(40), 44, 72) };
    }
    const { store, ui } = rig(doc);
    expect(addWallFeature(store, ui, 'window')).not.toBeNull();
    const selection = ui.getState().selection;
    expect(addWallFeature(store, ui, 'door')).toBeNull();
    expect(Object.keys(store.getState().doc.fixtures)).toHaveLength(MAX_FIXTURES);
    expect(ui.getState().notice).toBe(FEATURES_NOTICE);
    expect(ui.getState().selection).toEqual(selection);
    expect(addFixture(store, { type: 'fixture', id: 'one-more', label: 'One more', preset: 'switch-single', shape: 'rect', rect: rect(0, 0, 44, 72) })).toBe(false);
    expect(Object.keys(store.getState().doc.fixtures)).toHaveLength(MAX_FIXTURES);
    opens(store);
  });

  it("the frame picker's Add to wall holds the wall total as well as its own cap", async () => {
    const store = createDocStore(wallWith(MAX_ITEMS - 5));
    const ui = createUiStore();
    const wallEdit = createWallEditStore();
    const session = createLayoutSession({ doc: store, ui, runLayout: () => Promise.reject(new Error('not run')), now: () => 1000, reportInvalid: () => undefined });
    wallEdit.getState().startOnboarding();
    wallEdit.getState().showStep('frames');
    wallEdit.getState().setPicker(setQuantity(EMPTY_PICKER, 'frame:8x10', 6));
    const stores = { doc: store, ui, wallEdit, session };

    expect(await addPickedPieces(stores)).toEqual({ ids: [], arranged: null });
    expect(count(store)).toBe(MAX_ITEMS - 5);
    expect(ui.getState().notice).toBe(PIECES_NOTICE);
    // Onboarding stays open: the picker is still there to be turned down.
    expect(wallEdit.getState().mode).toBe('onboarding');

    wallEdit.getState().setPicker(setQuantity(EMPTY_PICKER, 'frame:8x10', 5));
    wallEdit.getState().setArrange(false);
    expect((await addPickedPieces(stores)).ids).toHaveLength(5);
    expect(count(store)).toBe(MAX_ITEMS);
    opens(store);
  });
});

describe('the length limits: no action stores a number the schema refuses', () => {
  const tooFar = sx(MAX_POSITION + 16);

  it('updateItem drops a rect that is too big or too far, and keeps the rest of the change', () => {
    const { store } = rig(wallWith(1));
    const id = 'piece0' as ItemId;
    const before = store.getState().doc.items[id]?.rect;
    updateItem(store, id, { rect: rect(0, 0, sx(MAX_LENGTH + 2), inches(10)), label: 'Big' });
    expect(store.getState().doc.items[id]).toMatchObject({ rect: before, label: 'Big' });
    updateItem(store, id, { rect: rect(tooFar, 0, inches(8), inches(10)) });
    updateItem(store, id, { rect: rect(0, sx(-tooFar), inches(8), inches(10)) });
    expect(store.getState().doc.items[id]?.rect).toEqual(before);
    // Right at the limits is fine.
    updateItem(store, id, { rect: rect(sx(-MAX_POSITION), sx(MAX_POSITION), sx(MAX_LENGTH), sx(MAX_LENGTH)) });
    expect(store.getState().doc.items[id]?.rect).toEqual(rect(sx(-MAX_POSITION), sx(MAX_POSITION), sx(MAX_LENGTH), sx(MAX_LENGTH)));
    opens(store);
  });

  it('a TV is not resized past a 200" screen', () => {
    const doc = createEmptyDoc();
    const tv = createTv(rect(inches(20), inches(40), inches(49), inches(28)), { id: 'tv' as ItemId, label: 'TV 1' });
    doc.items[tv.id] = tv;
    doc.itemOrder.push(tv.id);
    const { store } = rig(doc);
    updateItem(store, tv.id, { rect: rect(inches(20), inches(40), inches(400), inches(225)) });
    expect(store.getState().doc.items[tv.id]).toMatchObject({ rect: tv.rect, diagonalInches: tv.diagonalInches });
    updateItem(store, tv.id, { rect: rect(inches(20), inches(40), inches(160), inches(90)) });
    const resized = store.getState().doc.items[tv.id];
    expect(resized?.rect.w).toBe(inches(160));
    expect(resized?.type === 'tv' && resized.diagonalInches <= MAX_DIAGONAL_INCHES).toBe(true);
    opens(store);
  });

  it('moveItem, movePieces and a library drop keep to the position limit', () => {
    const { store, ui } = rig(wallWith(2));
    const id = 'piece0' as ItemId;
    const before = store.getState().doc.items[id]?.rect;
    moveItem(store, id, { x: tooFar, y: sx(0) });
    expect(store.getState().doc.items[id]?.rect).toEqual(before);
    expect(movePieces(store, ['piece0', 'piece1'], { x: 0, y: -(MAX_POSITION + 12 * FOOT) }, PLANNING)).toEqual([]);
    expect(store.getState().canUndo).toBe(false);

    const dropped = placeLibraryPiece(store, ui, 'frame:8x10', 'portrait', { x: sx(10 * MAX_POSITION), y: sx(-10 * MAX_POSITION) });
    expect(dropped).not.toBeNull();
    expect(store.getState().doc.items[dropped as ItemId]?.rect).toMatchObject({ x: MAX_POSITION, y: -MAX_POSITION });
    opens(store);
  });

  it('the wall and its spacing rules stay inside their bounds', () => {
    const { store } = rig(createEmptyDoc());
    const wall = wallBounds(store.getState().doc.wall);
    const rules = store.getState().doc.constraints;
    setWallWidth(store, sx(MAX_LENGTH + 1));
    setWallHeight(store, sx(MAX_LENGTH + 1));
    setWallWidth(store, sx(0));
    setConstraints(store, { minGap: sx(MAX_CONSTRAINT + 1), centerlineHeight: sx(MAX_CONSTRAINT + 1), edgeMargin: sx(-1), ceilingMargin: sx(MAX_CONSTRAINT + 1) });
    expect(wallBounds(store.getState().doc.wall)).toEqual(wall);
    expect(store.getState().doc.constraints).toEqual(rules);
    expect(store.getState().canUndo).toBe(false);

    setWallWidth(store, sx(MAX_LENGTH));
    setWallHeight(store, sx(MAX_LENGTH));
    setConstraints(store, { minGap: sx(MAX_CONSTRAINT), edgeMargin: sx(-1), ceilingMargin: sx(MAX_CONSTRAINT) });
    expect(wallBounds(store.getState().doc.wall)).toMatchObject({ w: MAX_LENGTH, h: MAX_LENGTH });
    // The part of a change that is in range still goes through.
    expect(store.getState().doc.constraints).toEqual({ ...rules, minGap: MAX_CONSTRAINT, ceilingMargin: MAX_CONSTRAINT });
    opens(store);
  });
});

// ── The property ──────────────────────────────────────────────────

/** A length as a user might type it: mostly sane, sometimes absurd, sometimes exactly on a bound. */
const lengthArb = fc.oneof(
  fc.integer({ min: 1, max: 40 * 16 }),
  fc.integer({ min: -3 * MAX_POSITION, max: 3 * MAX_POSITION }),
  fc.constantFrom(0, 1, MAX_LENGTH, MAX_LENGTH + 1, MAX_POSITION, MAX_POSITION + 1, -MAX_POSITION, -MAX_POSITION - 1, MAX_CONSTRAINT, MAX_CONSTRAINT + 1),
);
const pick = fc.nat({ max: 1000 });

type Step =
  | { kind: 'add'; piece: string }
  | { kind: 'drop'; x: number; y: number }
  | { kind: 'feature'; feature: 'door' | 'window' | 'switch-single' | 'custom-rect' }
  | { kind: 'duplicate'; which: number; many: number; x: number; y: number }
  | { kind: 'repeat'; which: number; times: number }
  | { kind: 'group'; a: number; b: number }
  | { kind: 'move'; which: number; x: number; y: number }
  | { kind: 'nudge'; which: number; x: number; y: number }
  | { kind: 'resize'; which: number; handle: number; x: number; y: number; shift: boolean; alt: boolean }
  | { kind: 'typedRect'; which: number; field: 'x' | 'y' | 'w' | 'h'; value: number }
  | { kind: 'typedBand'; which: number; value: number }
  | { kind: 'typedWall'; field: 'width' | 'height'; value: number }
  | { kind: 'typedSpacing'; field: 'minGap' | 'edgeMargin' | 'ceilingMargin' | 'fixtureClearance' | 'centerlineHeight'; value: number }
  | { kind: 'area'; clear: boolean }
  | { kind: 'suggestAreas' }
  | { kind: 'areaMove'; which: number; x: number; y: number }
  | { kind: 'areaResize'; which: number; handle: number; x: number; y: number }
  | { kind: 'areaTyped'; which: number; field: 'x' | 'y' | 'w' | 'h' | 'gap'; value: number };

const stepArb: fc.Arbitrary<Step> = fc.oneof(
  fc.record({ kind: fc.constant('add' as const), piece: fc.constantFrom('frame:8x10', 'frame:24x36', 'tv:65', 'tv:85', 'mirror:round', 'shelf:36', 'canvas:16x20') }),
  fc.record({ kind: fc.constant('drop' as const), x: lengthArb, y: lengthArb }),
  fc.record({ kind: fc.constant('feature' as const), feature: fc.constantFrom('door' as const, 'window' as const, 'switch-single' as const, 'custom-rect' as const) }),
  fc.record({ kind: fc.constant('duplicate' as const), which: pick, many: fc.integer({ min: 1, max: 4 }), x: lengthArb, y: lengthArb }),
  fc.record({ kind: fc.constant('repeat' as const), which: pick, times: fc.integer({ min: 1, max: 12 }) }),
  fc.record({ kind: fc.constant('group' as const), a: pick, b: pick }),
  fc.record({ kind: fc.constant('move' as const), which: pick, x: lengthArb, y: lengthArb }),
  fc.record({ kind: fc.constant('nudge' as const), which: pick, x: lengthArb, y: lengthArb }),
  fc.record({ kind: fc.constant('resize' as const), which: pick, handle: fc.nat({ max: 7 }), x: lengthArb, y: lengthArb, shift: fc.boolean(), alt: fc.boolean() }),
  fc.record({ kind: fc.constant('typedRect' as const), which: pick, field: fc.constantFrom('x' as const, 'y' as const, 'w' as const, 'h' as const), value: lengthArb }),
  fc.record({ kind: fc.constant('typedBand' as const), which: pick, value: lengthArb }),
  fc.record({ kind: fc.constant('typedWall' as const), field: fc.constantFrom('width' as const, 'height' as const), value: lengthArb }),
  fc.record({
    kind: fc.constant('typedSpacing' as const),
    field: fc.constantFrom('minGap' as const, 'edgeMargin' as const, 'ceilingMargin' as const, 'fixtureClearance' as const, 'centerlineHeight' as const),
    value: lengthArb,
  }),
  fc.record({ kind: fc.constant('area' as const), clear: fc.boolean() }),
  fc.record({ kind: fc.constant('suggestAreas' as const) }),
  fc.record({ kind: fc.constant('areaMove' as const), which: pick, x: lengthArb, y: lengthArb }),
  fc.record({ kind: fc.constant('areaResize' as const), which: pick, handle: fc.nat({ max: 7 }), x: lengthArb, y: lengthArb }),
  fc.record({ kind: fc.constant('areaTyped' as const), which: pick, field: fc.constantFrom('x' as const, 'y' as const, 'w' as const, 'h' as const, 'gap' as const), value: lengthArb }),
);

/** What a `LengthField` does with a typed value before it commits: the sign, then the bound for its kind. */
function typed(kind: LengthKind, value: number, sign: 'size' | 'distance' | 'position'): Sx | null {
  if (sign === 'size' && value <= 0) return null;
  if (sign === 'distance' && value < 0) return null;
  return checkLimit(kind, 'imperial')(sx(value)) === null ? sx(value) : null;
}

function apply(store: DocStore, ui: UiStore, step: Step): void {
  const doc = store.getState().doc;
  const ids = doc.itemOrder;
  const at = (n: number): ItemId | undefined => ids[n % Math.max(1, ids.length)];
  const areaAt = (n: number): LayoutAreaDoc | undefined => doc.areas[doc.areaOrder[n % Math.max(1, doc.areaOrder.length)] ?? ('' as AreaId)];
  switch (step.kind) {
    case 'add':
      addLibraryPiece(store, ui, step.piece, 'portrait');
      return;
    case 'drop':
      placeLibraryPiece(store, ui, 'frame:8x10', 'landscape', { x: sx(step.x), y: sx(step.y) });
      return;
    case 'feature':
      addWallFeature(store, ui, step.feature);
      return;
    case 'duplicate': {
      const chosen = Array.from({ length: step.many }, (_, i) => at(step.which + i)).filter((id): id is ItemId => id !== undefined);
      duplicatePieces(store, ui, chosen, { x: step.x, y: step.y });
      return;
    }
    case 'repeat': {
      const id = at(step.which);
      if (id === undefined) return;
      ui.getState().setSelection([id]);
      for (let i = 0; i < step.times; i++) duplicateSelection(store, ui);
      return;
    }
    case 'group': {
      const [a, b] = [at(step.a), at(step.b)];
      if (a === undefined || b === undefined) return;
      ui.getState().setSelection([a, b]);
      groupSelection(store, ui);
      return;
    }
    case 'move': {
      const id = at(step.which);
      if (id !== undefined) movePieces(store, [id], { x: step.x, y: step.y }, PLANNING);
      return;
    }
    case 'nudge': {
      const id = at(step.which);
      if (id === undefined) return;
      ui.getState().setSelection([id]);
      nudgeSelection(store, ui, { x: step.x, y: step.y }, PLANNING);
      return;
    }
    case 'resize': {
      const id = at(step.which);
      const item = id === undefined ? undefined : doc.items[id];
      const handle = HANDLES[step.handle];
      if (item === undefined || handle === undefined) return;
      const resized = resizeDrag(resizePieceOf(item, 2), handle, { x: step.x, y: step.y }, { shift: step.shift, alt: step.alt }, { context: null, threshold: null }, 2);
      updateItem(store, item.id, { rect: resized.rect });
      return;
    }
    case 'typedRect': {
      const id = at(step.which);
      const item = id === undefined ? undefined : doc.items[id];
      if (item === undefined) return;
      const position = step.field === 'x' || step.field === 'y';
      const value = typed(position ? 'position' : 'length', step.value, position ? 'position' : 'size');
      if (value !== null) updateItem(store, item.id, { rect: { ...item.rect, [step.field]: value } });
      return;
    }
    case 'typedBand': {
      const id = at(step.which);
      const value = typed('band', step.value, 'distance');
      if (id !== undefined && value !== null) updateItem(store, id, { frameWidth: value, bezel: value, depth: value });
      return;
    }
    case 'typedWall': {
      const value = typed('length', step.value, 'size');
      if (value === null) return;
      if (step.field === 'width') setWallWidth(store, value);
      else setWallHeight(store, value);
      return;
    }
    case 'typedSpacing': {
      const value = typed('spacing', step.value, 'distance');
      if (value !== null) setConstraints(store, { [step.field]: value });
      return;
    }
    case 'area':
      addAreaAndSelect(store, ui, step.clear ? 'clear' : 'layout');
      return;
    case 'suggestAreas':
      addSuggestedAreas(store, ui);
      return;
    case 'areaMove': {
      const area = areaAt(step.which);
      if (area !== undefined) moveAreasBy(store, [area.id], { x: step.x, y: step.y });
      return;
    }
    case 'areaResize': {
      const area = areaAt(step.which);
      const handle = HANDLES[step.handle];
      if (area === undefined || handle === undefined) return;
      const resized = resizeDrag(resizePieceOfArea(area, wallBounds(doc.wall)), handle, { x: step.x, y: step.y }, { shift: false, alt: false }, { context: null, threshold: null }, 2);
      resizeArea(store, area.id, resized.rect);
      return;
    }
    case 'areaTyped': {
      // As the area's inspector types them: its position, its size, its own gap.
      const area = areaAt(step.which);
      if (area === undefined) return;
      if (step.field === 'gap') {
        const value = typed('spacing', step.value, 'distance');
        if (value !== null) updateArea(store, area.id, { gap: value });
      } else if (step.field === 'x' || step.field === 'y') {
        const value = typed('position', step.value, 'position');
        if (value !== null) moveArea(store, area.id, { ...area.rect, [step.field]: value });
      } else {
        const value = typed('length', step.value, 'size');
        if (value !== null) resizeArea(store, area.id, { ...area.rect, [step.field]: value });
      }
      return;
    }
  }
}

describe('whatever the app does to a wall, the wall still opens', () => {
  const startArb = fc.constantFrom('empty', 'sample', 'nearly-full', 'groups-full') as fc.Arbitrary<'empty' | 'sample' | 'nearly-full' | 'groups-full'>;
  const start = (name: 'empty' | 'sample' | 'nearly-full' | 'groups-full'): WallDoc => {
    if (name === 'empty') return createEmptyDoc();
    if (name === 'sample') return createSampleDoc();
    if (name === 'nearly-full') return wallWith(MAX_ITEMS - 3);
    return withGroups(wallWith(2 * MAX_GROUPS + 4), MAX_GROUPS - 1);
  };

  it('parseDoc(exportDoc(doc)) succeeds after any sequence of add, duplicate, group, move, resize and typed-edit actions, areas included', () => {
    fc.assert(
      fc.property(startArb, fc.array(stepArb, { minLength: 1, maxLength: 25 }), (name, steps) => {
        const { store, ui } = rig(start(name));
        for (const step of steps) apply(store, ui, step);
        const result = reopens(store.getState().doc);
        expect(result.ok ? [] : result.errors).toEqual([]);
      }),
      { numRuns: 150 },
    );
  });
});
