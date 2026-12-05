import { inches, rect, sx } from '@salon/geometry';
import type { FillAddition, FillSuccess } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import type { WallObject } from '../../../../../items/types';
import { buildCatalog, EMPTY_FILTER } from '../../doc/catalog';
import { createEmptyDoc, createFrame } from '../../doc/defaults';
import { matchFill, type FrameMatch } from '../../doc/fillMatch';
import type { OtherPiece } from '../../doc/fillMix';
import type { CatalogFrame } from '../../doc/frameCatalog';
import { newGroupId } from '../../doc/ids';
import { itemId } from '../../doc/layoutTesting';
import { turnedMat } from '../../doc/productEdit';
import { expectValid, frameAt, shelfAt, withItems } from '../../doc/shelfTesting';
import { buildFillRequest, DEFAULT_FILL_ANSWERS, type BuiltFillRequest } from '../../doc/toFillRequest';
import type { FrameItem, GalleryItem, WallDoc } from '../../doc/types';
import { buildWallObjects } from '../../doc/wallObjects';
import { createDocStore, type DocStore } from '../docStore';
import { moveItem } from './items';
import { applyFill, fillApplication, fillCommitLabel, fillGrowthProblem, type FillApplication } from './fill';

function listed(line: number, finish: string, w: number, h: number): CatalogFrame {
  return { line, retailer: 'Shop', product: 'Gallery', finish, sizeLabel: `${w}x${h}`, sizeClass: null, art: null, matText: '', matOpening: { w: w - 4, h: h - 6 }, frame: { w, h }, depth: null, price: 40, regPrice: null, url: `https://example.com/${line}`, notes: '', colorFamilies: [], signature: [], worksWith: [] };
}
// Black is the second finish of each row: a shared listing.
const catalog = buildCatalog([listed(2, 'White, Black', 9, 11), listed(3, 'White, Black', 11, 14)]);

const [L, O, P, G1, G2, S, onShelf] = [itemId('L'), itemId('O'), itemId('P'), itemId('G1'), itemId('G2'), itemId('S'), itemId('onShelf')];

/** Locked L, owned O, plain P; a grouped pair G1 G2; shelf S with a frame on it. All black frames. */
function wall(): WallDoc {
  const base = withItems(createEmptyDoc({ now: '2026-12-01T09:00:00.000Z' }), [
    { ...frameAt('L', 10, 40), locked: true },
    { ...frameAt('O', 30, 40), owned: true },
    frameAt('P', 50, 40),
    createFrame(rect(inches(110), inches(40), inches(5), inches(7)), { id: G1, label: 'Frame G1' }),
    createFrame(rect(inches(120), inches(40), inches(5), inches(7)), { id: G2, label: 'Frame G2', owned: true }),
    shelfAt('S', 10, 70),
    frameAt('onShelf', 12, 70),
  ]);
  const group = newGroupId(() => 'pair');
  return {
    ...base,
    items: { ...base.items, [G1]: { ...base.items[G1]!, groupId: group }, [G2]: { ...base.items[G2]!, groupId: group } },
    groups: { [group]: { id: group, name: 'Pair', memberIds: [G1, G2], parentGroupId: null, locked: false, layoutMode: null, layoutSeed: 0 } },
  };
}

const addition = (k: number, w: number, h: number, x: number, y: number): FillAddition => ({ id: `add-wall-${k}`, sizeId: `${Math.min(w, h)}x${Math.max(w, h)}`, w: sx(w), h: sx(h), x: sx(x), y: sx(y), spaceId: 'wall' });

function filled(store: DocStore): { built: BuiltFillRequest; application: FillApplication } {
  const { doc, revision } = store.getState();
  const built = buildFillRequest(doc, { kind: 'wall' }, { ...DEFAULT_FILL_ANSWERS, keepLayout: false }, catalog, EMPTY_FILTER, 0);
  if (!built.ok) throw new Error(built.reason);
  // A landscape 11 x 9 and a portrait 11 x 14, and O moved up.
  const additions = [addition(0, inches(11), inches(9), inches(60), inches(20)), addition(1, inches(11), inches(14), inches(80), inches(20))];
  const result: FillSuccess = {
    ok: true,
    placements: [{ id: O, x: inches(30), y: inches(52) }],
    additions,
    costCents: 8000,
    unpriced: 0,
    variants: { index: 0, count: 1 },
    spaces: [],
    limitedBy: [],
  };
  const matches = matchFill(additions, built.entries, built.families, 1, 0, null) as FrameMatch[];
  return { built, application: fillApplication(doc, built, result, matches, [], revision) };
}

describe('applying a fill', () => {
  it('frames say what they hold, and places given to a canvas, a mirror or an object become generic pieces in the same undo step', () => {
    const doc = wall();
    const store = createDocStore(doc);
    const { built } = filled(store);
    const additions = [0, 1, 2, 3].map((k) => addition(k, inches(11), inches(14), inches(60 + 20 * k), inches(20)));
    const result: FillSuccess = { ok: true, placements: [], additions, costCents: 0, unpriced: 0, variants: { index: 0, count: 1 }, spaces: [], limitedBy: [] };
    const cell = (k: number) => rect(additions[k]!.x, additions[k]!.y, additions[k]!.w, additions[k]!.h);
    const others: OtherPiece[] = [
      { additionId: 'add-wall-1', kind: 'canvas', rect: cell(1) },
      { additionId: 'add-wall-2', kind: 'mirror', shape: 'oval', rect: cell(2) },
      { additionId: 'add-wall-3', kind: 'object', shape: 'ellipse', rect: cell(3) },
    ];
    const matches = matchFill(additions.slice(0, 1), built.entries, built.families, 1, 0, null) as FrameMatch[];
    const application = fillApplication(doc, built, result, matches, others, store.getState().revision);
    const applied = applyFill(store, application, fillCommitLabel(4, undefined, false));
    if (!applied.ok) throw new Error(applied.reason);
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['Fill the wall with 4 pieces']);
    const after = store.getState().doc;
    expectValid(after);
    const made = applied.added.map((id) => after.items[id] as GalleryItem);
    expect(made.map((item) => [item.type, item.label, item.rect.x])).toEqual([
      ['frame', 'Frame 1', inches(60)],
      ['canvas', 'Canvas 1', inches(80)],
      ['mirror', 'Mirror 1', inches(100)],
      ['object', 'Object 1', inches(120)],
    ]);
    const frame = made[0] as FrameItem;
    expect([frame.holds, frame.productRef !== undefined]).toEqual(['photo', true]);
    // Generic pieces: no product on any of them.
    for (const item of made.slice(1)) expect('productRef' in item).toBe(false);
    // The frames already on the wall, and every other frame ever made, say nothing.
    for (const item of Object.values(doc.items)) expect('holds' in item).toBe(false);
    store.getState().undo();
    expect(store.getState().doc).toEqual({ ...doc, updatedAt: expect.any(String) });
  });

  it('a place given to a catalogue piece becomes that piece: an object named after it, at the given corner, its own size', () => {
    const doc = wall();
    const store = createDocStore(doc);
    const { built } = filled(store);
    const additions = [0, 1].map((k) => addition(k, inches(16), inches(20), inches(60 + 20 * k), inches(20)));
    const result: FillSuccess = { ok: true, placements: [], additions, costCents: 0, unpriced: 0, variants: { index: 0, count: 1 }, spaces: [], limitedBy: [] };
    const row = (id: string, name: string, category: WallObject['category'], shape: WallObject['shape']): WallObject => ({
      id,
      name,
      category,
      shape,
      sizeInches: { w: 14, h: 18, d: 2 },
      placement: 'wall',
      colorFamilies: ['Natural Fiber'],
      signature: [],
      worksWith: [],
    });
    const [mirror, basket] = buildWallObjects({ version: 2, units: 'inches', notes: '', categories: [], items: [row('m-arch', 'Arched mirror', 'mirror', 'arch'), row('b-round', 'Seagrass basket', 'basket', 'freeform')] }).entries;
    const others: OtherPiece[] = [
      { additionId: 'add-wall-0', kind: 'mirror', shape: 'rect', rect: rect(inches(61), inches(21), inches(14), inches(18)), entry: mirror! },
      { additionId: 'add-wall-1', kind: 'object', shape: 'ellipse', rect: rect(inches(81), inches(21), inches(14), inches(18)), entry: basket! },
    ];
    const application = fillApplication(doc, built, result, [], others, store.getState().revision);
    const applied = applyFill(store, application, fillCommitLabel(2, undefined, false));
    if (!applied.ok) throw new Error(applied.reason);
    const after = store.getState().doc;
    expectValid(after);
    const made = applied.added.map((id) => after.items[id] as GalleryItem);
    expect(made.map((item) => [item.type, item.label, item.rect])).toEqual([
      ['object', 'Arched mirror', rect(inches(61), inches(21), inches(14), inches(18))],
      ['object', 'Seagrass basket', rect(inches(81), inches(21), inches(14), inches(18))],
    ]);
    expect(made.map((item) => (item.type === 'object' ? [item.shape, item.catalogRef?.id, item.catalogRef?.category, item.colorFamily] : null))).toEqual([
      ['arch', 'm-arch', 'mirror', 'Natural Fiber'],
      ['freeform', 'b-round', 'basket', 'Natural Fiber'],
    ]);
  });

  it('lands as one undo step: frames moved, removed and added; undo restores the wall and redo reapplies it', () => {
    const doc = wall();
    const store = createDocStore(doc);
    const { application } = filled(store);
    expect(application.removals).toEqual([P]);
    expect(application.moves).toEqual([{ id: O, x: inches(30), y: inches(52) }]);

    const applied = applyFill(store, application, fillCommitLabel(2));
    if (!applied.ok) throw new Error(applied.reason);
    const ids = applied.added;
    expect(store.getState().undoStack.map((e) => e.label)).toEqual(['Fill the wall with 2 frames']);
    const after = store.getState().doc;
    expectValid(after);
    expect(after.items[P]).toBeUndefined();
    expect(after.items[O]?.rect).toMatchObject({ x: inches(30), y: inches(52) });
    expect(after.itemOrder.slice(-2)).toEqual(ids);
    const [wide, tall] = ids.map((id) => after.items[id] as FrameItem);
    expect([wide, tall].map((f) => [f!.label, f!.rect.w, f!.rect.h, f!.owned === true, f!.locked])).toEqual([
      ['Frame 1', inches(11), inches(9), false, false],
      ['Frame 2', inches(11), inches(14), false, false],
    ]);
    // The black finish is the row's second, so the frame says the listing is shared; the mat turns with a landscape frame.
    expect(wide!.productRef).toMatchObject({ finish: 'Black', sharedListing: true });
    const listedAs = catalog.byId.get(wide!.productRef!.id)!.item;
    expect(wide!.mat).toEqual(turnedMat(listedAs.rect, listedAs.frameWidth, listedAs.mat));
    expect(wide!.mat).not.toEqual(listedAs.mat);
    // Nothing locked, grouped, on a shelf or owned-elsewhere moved or went.
    for (const id of [L, G1, G2, S, onShelf]) expect(after.items[id]).toBe(doc.items[id]);
    expect(after.groups).toBe(doc.groups);

    store.getState().undo();
    expect(store.getState().doc).toEqual({ ...doc, updatedAt: expect.any(String) });
    store.getState().redo();
    expect(store.getState().doc).toEqual({ ...after, updatedAt: expect.any(String) });
  });

  it('refuses the whole fill when any part would remove or move a piece it may not, leaving the wall untouched', () => {
    const doc = wall();
    const store = createDocStore(doc);
    const { application } = filled(store);
    const asked: FillApplication[] = [
      ...[L, G1, onShelf, S, O].map((id) => ({ ...application, removals: [...application.removals, id] })),
      ...[L, G2, onShelf, P].map((id) => ({ ...application, moves: [...application.moves, { id, x: sx(0), y: sx(0) }] })),
      { ...application, additions: [...application.additions, { ...application.additions[0]!, id: L }] },
      { ...application, removals: [itemId('gone')] },
    ];
    for (const a of asked) expect(applyFill(store, a, fillCommitLabel(2))).toEqual({ ok: false, reason: 'changed' });
    expect(store.getState().doc).toBe(doc);
  });

  it('refuses a fill worked out before the wall changed', () => {
    const store = createDocStore(wall());
    const { application } = filled(store);
    moveItem(store, P, { x: inches(52), y: inches(40) });
    const moved = store.getState().doc;
    expect(applyFill(store, application, fillCommitLabel(2))).toEqual({ ok: false, reason: 'changed' });
    expect(applyFill(store, { ...application, revision: store.getState().revision, wallId: 'another' }, fillCommitLabel(2))).toEqual({ ok: false, reason: 'changed' });
    expect(store.getState().doc).toBe(moved);
  });

  it('commits nothing past the piece limit, and says why', () => {
    const many: GalleryItem[] = Array.from({ length: 492 }, (_, i) => ({ ...frameAt(`f${i}`, 1 + (i % 20) * 6, 10 + Math.floor(i / 20) * 3, 1, 1), locked: true }));
    const doc = withItems(wall(), many);
    const store = createDocStore(doc);
    const { application } = filled(store);
    // 499 pieces, one removed, two added: 500.
    expect(fillGrowthProblem(doc, application)).toBeNull();
    const over: FillApplication = { ...application, removals: [] };
    expect(fillGrowthProblem(doc, over)).toBe('A wall can hold up to 500 pieces. Remove some before adding more.');
    expect(applyFill(store, over, fillCommitLabel(2))).toEqual({ ok: false, reason: 'limit' });
    expect(store.getState().undoStack).toHaveLength(0);
    expect(applyFill(store, application, fillCommitLabel(2))).toMatchObject({ ok: true, added: [expect.any(String), expect.any(String)] });
    expect(Object.keys(store.getState().doc.items)).toHaveLength(500);
  });

  it('names the fill in the undo list', () => {
    expect([fillCommitLabel(14), fillCommitLabel(1, 'Above the sofa')]).toEqual(['Fill the wall with 14 frames', 'Fill Above the sofa with 1 frame']);
  });
});
