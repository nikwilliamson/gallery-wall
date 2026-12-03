import { inches, rect, sx } from '@salon/geometry';
import { checkFillRequest, FILL_ADDITIONS_DEFAULT, FILL_FLOOR_DEFAULT } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import { createArea, withArea } from './areas';
import { buildCatalog, EMPTY_FILTER } from './catalog';
import { createEmptyDoc, createFrame } from './defaults';
import type { CatalogFrame } from './frameCatalog';
import { newGroupId } from './ids';
import { itemId } from './layoutTesting';
import { selectArrangeArea } from './selectors';
import { canvasAt, frameAt, shelfAt, tvAt, withItems } from './shelfTesting';
import { buildFillRequest, DEFAULT_FILL_ANSWERS, fillPlan, type FillAnswers } from './toFillRequest';
import { intersection } from './toAreasRequest';
import { gapFromTv } from './tv';
import type { AreaId, GalleryItem, WallDoc } from './types';

function listed(line: number, w: number, h: number, price: number | null): CatalogFrame {
  return { line, retailer: 'Shop', product: 'Gallery', finish: 'Black', sizeLabel: `${w}x${h}`, art: null, matText: '', matOpening: null, frame: { w, h }, depth: null, price, regPrice: null, url: `https://example.com/${line}`, notes: '' };
}
const catalog = buildCatalog([listed(2, 9, 11, 30), listed(3, 11, 14, 40), listed(4, 12, 12, null)]);

const [L, O, P, C, T] = [itemId('L'), itemId('O'), itemId('P'), itemId('C'), itemId('T')];
const no: FillAnswers = { ...DEFAULT_FILL_ANSWERS, keepLayout: false };
const gap = sx(32);

/** A bare 144" x 96" wall: frames L (locked), O (owned), P (plain), canvas C and TV T, all at the top level. */
function wall(): WallDoc {
  const locked: GalleryItem = { ...frameAt('L', 10, 40), locked: true };
  const owned: GalleryItem = { ...frameAt('O', 30, 40), owned: true };
  return withItems(createEmptyDoc({ now: '2026-12-01T09:00:00.000Z' }), [locked, owned, frameAt('P', 50, 40), canvasAt('C', 70, 40), tvAt('T', 100, 40)]);
}

describe('buildFillRequest', () => {
  it('keep layout no: removes plain frames, must use owned ones, keeps locked frames and other pieces as obstacles', () => {
    const doc = wall();
    const built = buildFillRequest(doc, { kind: 'wall' }, no, catalog, EMPTY_FILTER, 0, gap);
    if (!built.ok) throw new Error(built.reason);
    expect(built.removals).toEqual([P]);
    expect(built.request.mustUse).toEqual([{ id: O, w: doc.items[O]!.rect.w, h: doc.items[O]!.rect.h, home: doc.items[O]!.rect }]);
    const pieces = built.request.obstacles.filter((o) => o.role === 'piece').map((o) => [o.id, o.clearance]);
    expect(pieces).toEqual([[L, 32], [C, 32], [T, gapFromTv(gap)]]);
    expect(built.request.spaces).toEqual([{ id: 'wall', rect: selectArrangeArea(doc) }]);
    expect(built.request.options).toMatchObject({ gap: 32, anchorY: doc.constraints.centerlineHeight, maxAdditions: FILL_ADDITIONS_DEFAULT, floorY: FILL_FLOOR_DEFAULT, quantum: 2, budgetCents: null });
    expect(built.request.menu.map((m) => m.id)).toHaveLength(3);
    expect(checkFillRequest(built.request)).toBeNull();
    expect(fillPlan(doc, { kind: 'wall' }, false)).toEqual({ removals: [P], mustUse: [O], staying: [L, C, T], outsideAreas: [] });
    expect(built.usedWholeWall).toBe(false);
  });

  it('keep layout yes: nothing removed or used, every piece an obstacle; a budget leaves unpriced sizes off the menu', () => {
    const built = buildFillRequest(wall(), { kind: 'wall' }, { ...DEFAULT_FILL_ANSWERS, budgetCents: 10000 }, catalog, EMPTY_FILTER, 0, gap);
    if (!built.ok) throw new Error(built.reason);
    expect([built.removals, built.request.mustUse]).toEqual([[], []]);
    expect(built.request.obstacles.filter((o) => o.role === 'piece').map((o) => o.id)).toEqual([L, O, P, C, T]);
    expect(built.request.menu.every((m) => m.priceCents !== null)).toBe(true);
    expect(built.request.options.maxAdditions).toBe(FILL_ADDITIONS_DEFAULT);
    expect(checkFillRequest(built.request)).toBeNull();
    // Floor to ceiling, no limit: no floor line, and as many frames as the wall has room for.
    const open = buildFillRequest(wall(), { kind: 'wall' }, { ...DEFAULT_FILL_ANSWERS, aboveFloor: false, maxFrames: null }, catalog, EMPTY_FILTER, 0, gap);
    expect(open.ok && [open.request.options.maxAdditions, 'floorY' in open.request.options]).toEqual([495, false]);
  });

  it('without a budget the menu keeps to priced sizes when the family has enough, and never offers a tabletop frame', () => {
    const named = (line: number, product: string, w: number, h: number, price: number | null): CatalogFrame => ({ ...listed(line, w, h, price), product });
    const rows = [5, 7, 8, 9, 11, 12].map((s, i) => named(2 + i, 'Gallery', s, s + 2, 20 + i));
    const many = buildCatalog([...rows, named(20, 'Gallery', 13, 15, null), named(21, 'Wood Gallery Tabletop Frames', 14, 16, 30), named(22, 'Double Matted Table Frame', 15, 17, 30)]);
    const built = buildFillRequest(wall(), { kind: 'wall' }, DEFAULT_FILL_ANSWERS, many, EMPTY_FILTER, 0, gap);
    if (!built.ok) throw new Error(built.reason);
    // Six priced sizes: the unpriced 13 x 15 and both tabletop frames are left out.
    expect(built.request.menu.map((m) => [m.w / 16, m.h / 16])).toEqual([[5, 7], [7, 9], [8, 10], [9, 11], [11, 13], [12, 14]]);
    expect(built.entries.some((e) => /table/i.test(e.row.product))).toBe(false);
  });

  it('a frame in a group, on a shelf or marked already on the wall stays put whatever the answers', () => {
    const base = withItems(wall(), [{ ...frameAt('H', 90, 40), owned: true, mountFixed: true }, shelfAt('S', 10, 70), frameAt('onShelf', 12, 70), createFrame(rect(inches(110), inches(70), inches(5), inches(7)), { id: itemId('G1') }), createFrame(rect(inches(120), inches(70), inches(5), inches(7)), { id: itemId('G2'), owned: true })]);
    const group = newGroupId(() => 'grp');
    const doc: WallDoc = {
      ...base,
      items: { ...base.items, [itemId('G1')]: { ...base.items[itemId('G1')]!, groupId: group }, [itemId('G2')]: { ...base.items[itemId('G2')]!, groupId: group } },
      groups: { [group]: { id: group, name: 'Pair', memberIds: [itemId('G1'), itemId('G2')], parentGroupId: null, locked: false, layoutMode: null, layoutSeed: 0 } },
    };
    expect(doc.items[itemId('onShelf')]?.parentId).toBe(itemId('S'));
    const plan = fillPlan(doc, { kind: 'wall' }, false);
    expect(plan.removals).toEqual([P]);
    expect(plan.mustUse).toEqual([O]);
    expect(plan.staying).toEqual(expect.arrayContaining([itemId('H'), itemId('S'), itemId('onShelf'), itemId('G1'), itemId('G2')]));
  });

  it('two usable areas are two spaces in areaOrder; an area fill touches only its frames and uses its own gap', () => {
    let doc = wall();
    const right = createArea(doc, 'layout', rect(inches(90), inches(20), inches(50), inches(60)), 'Right', () => 'right');
    doc = withArea(doc, right);
    const left = { ...createArea(doc, 'layout', rect(inches(4), inches(20), inches(60), inches(60)), 'Left', () => 'left'), gap: sx(48) };
    doc = withArea(doc, left);
    const arrange = selectArrangeArea(doc)!;
    const whole = buildFillRequest(doc, { kind: 'wall' }, no, catalog, EMPTY_FILTER, 0, gap);
    if (!whole.ok) throw new Error(whole.reason);
    expect(whole.request.spaces.map((s) => s.id)).toEqual(['right', 'left']);
    expect(fillPlan(withItems(doc, [frameAt('X', 75, 40)]), { kind: 'wall' }, false).outsideAreas).toEqual([itemId('X')]);
    expect(checkFillRequest(whole.request)).toBeNull();

    const one = buildFillRequest(doc, { kind: 'area', id: 'left' as AreaId }, no, catalog, EMPTY_FILTER, 0, gap);
    if (!one.ok) throw new Error(one.reason);
    expect(one.request.spaces).toEqual([{ id: 'left', rect: intersection(left.rect, arrange) }]);
    expect(one.request.options.gap).toBe(48);
    expect(one.removals).toEqual([P]);
    // The canvas and TV are in the right-hand area or nowhere; they and L stay.
    const inRight = buildFillRequest(doc, { kind: 'area', id: 'right' as AreaId }, no, catalog, EMPTY_FILTER, 0, gap);
    expect(inRight.ok && [inRight.removals, inRight.request.mustUse]).toEqual([[], []]);
  });

  it('reports a scope it cannot fill', () => {
    let doc = wall();
    const clear = createArea(doc, 'clear', rect(inches(10), inches(10), inches(20), inches(20)), 'Clear', () => 'clear');
    doc = withArea(doc, clear);
    const arrange = selectArrangeArea(doc)!;
    const high = createArea(doc, 'layout', rect(inches(10), arrange.y + arrange.h, inches(20), sx(8)), 'High', () => 'high');
    doc = withArea(doc, high);
    const at = (id: string): unknown => buildFillRequest(doc, { kind: 'area', id: id as AreaId }, no, catalog, EMPTY_FILTER, 0, gap);
    expect(at('clear')).toEqual({ ok: false, reason: 'not-a-layout-area' });
    expect(at('nope')).toEqual({ ok: false, reason: 'not-a-layout-area' });
    expect(at('high')).toEqual({ ok: false, reason: 'area-above-ceiling' });
    // The area above the ceiling margin is left out of a whole-wall fill, which falls back to the arrange area.
    const whole = buildFillRequest(doc, { kind: 'wall' }, no, catalog, EMPTY_FILTER, 0, gap);
    expect(whole.ok && [whole.request.spaces.map((s) => s.id), whole.usedWholeWall]).toEqual([['wall'], true]);
  });

  it('a wall at 500 pieces with keep layout asks for 0 additions', () => {
    const frames = Array.from({ length: 495 }, (_, i) => frameAt(`f${i}`, 1 + (i % 20) * 6, 10 + Math.floor(i / 20) * 3, 1, 1));
    const doc = withItems(wall(), frames);
    const built = buildFillRequest(doc, { kind: 'wall' }, DEFAULT_FILL_ANSWERS, catalog, EMPTY_FILTER, 0, gap);
    expect(built.ok && built.request.options.maxAdditions).toBe(0);
    expect(built.ok && checkFillRequest(built.request)).toEqual({ ok: false, reason: 'no-items-left' });
  });
});
