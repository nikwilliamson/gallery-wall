import { inches, rect, sx } from '@salon/geometry';
import { checkFillRequest, FILL_FLOOR_DEFAULT } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import { createArea, withArea } from './areas';
import { buildCatalog, EMPTY_FILTER } from './catalog';
import { createEmptyDoc, createFrame } from './defaults';
import { createStairs } from './presets';
import type { CatalogFrame } from './frameCatalog';
import { newGroupId } from './ids';
import { itemId } from './layoutTesting';
import { selectArrangeArea, selectKeepOuts, selectLayoutArea } from './selectors';
import { canvasAt, frameAt, shelfAt, tvAt, withItems } from './shelfTesting';
import { buildFillRequest, DEFAULT_FILL_ANSWERS, fillPlan, type FillAnswers } from './toFillRequest';
import { intersection } from './toAreasRequest';
import { gapFromTv } from './tv';
import type { AreaId, FixtureId, GalleryItem, WallDoc, WallLook } from './types';

function listed(line: number, w: number, h: number, price: number | null): CatalogFrame {
  return { line, retailer: 'Shop', product: 'Gallery', finish: 'Black', sizeLabel: `${w}x${h}`, sizeClass: null, art: null, matText: '', matOpening: null, frame: { w, h }, depth: null, price, regPrice: null, url: `https://example.com/${line}`, notes: '', colorFamilies: [], signature: [], worksWith: [] };
}
const catalog = buildCatalog([listed(2, 9, 11, 30), listed(3, 11, 14, 40), listed(4, 12, 12, null)]);

const [L, O, P, C, T] = [itemId('L'), itemId('O'), itemId('P'), itemId('C'), itemId('T')];
const no: FillAnswers = { ...DEFAULT_FILL_ANSWERS, keepLayout: false };
/** The wall's look gap below: Packed, 2", so a fill hangs at it. */
const gap = sx(32);

/** The doc with its look changed. */
const withLook = (doc: WallDoc, change: Partial<WallLook>): WallDoc => ({ ...doc, look: { ...doc.look, ...change } });

/** A bare 144" x 96" wall, its look Packed: frames L (locked), O (owned), P (plain), canvas C and TV T, all at the top level. */
function wall(): WallDoc {
  const locked: GalleryItem = { ...frameAt('L', 10, 40), locked: true };
  const owned: GalleryItem = { ...frameAt('O', 30, 40), owned: true };
  const doc = withItems(createEmptyDoc({ now: '2026-12-01T09:00:00.000Z' }), [locked, owned, frameAt('P', 50, 40), canvasAt('C', 70, 40), tvAt('T', 100, 40)]);
  return withLook(doc, { density: 'packed', gap });
}

describe('buildFillRequest', () => {
  it('keep layout no: removes plain frames, must use owned ones, keeps locked frames and other pieces as obstacles', () => {
    const doc = wall();
    const built = buildFillRequest(doc, { kind: 'wall' }, no, catalog, EMPTY_FILTER, 0);
    if (!built.ok) throw new Error(built.reason);
    expect(built.removals).toEqual([P]);
    expect(built.request.mustUse).toEqual([{ id: O, w: doc.items[O]!.rect.w, h: doc.items[O]!.rect.h, home: doc.items[O]!.rect }]);
    const pieces = built.request.obstacles.filter((o) => o.role === 'piece').map((o) => [o.id, o.clearance]);
    expect(pieces).toEqual([[L, 32], [C, 32], [T, gapFromTv(gap)]]);
    expect(built.request.spaces).toEqual([{ id: 'wall', rect: selectLayoutArea(doc) }]);
    expect(built.request.options).toMatchObject({ gap: 32, anchorY: doc.constraints.centerlineHeight, quantum: 2, budgetCents: null, style: 'mosaic', look: 'mixed' });
    const organic = buildFillRequest(withLook(doc, { layout: 'organic' }), { kind: 'wall' }, DEFAULT_FILL_ANSWERS, catalog, EMPTY_FILTER, 0);
    expect(organic.ok && organic.request.options.look).toBe('organic');
    expect(built.request.menu.map((m) => m.id)).toHaveLength(3);
    expect(checkFillRequest(built.request)).toBeNull();
    expect(fillPlan(doc, { kind: 'wall' }, false)).toEqual({ removals: [P], mustUse: [O], staying: [L, C, T] });
  });

  it('keep layout yes: nothing removed or used, every piece an obstacle; a budget leaves unpriced sizes off the menu', () => {
    const built = buildFillRequest(wall(), { kind: 'wall' }, { ...DEFAULT_FILL_ANSWERS, budgetCents: 10000 }, catalog, EMPTY_FILTER, 0);
    if (!built.ok) throw new Error(built.reason);
    expect([built.removals, built.request.mustUse]).toEqual([[], []]);
    expect(built.request.obstacles.filter((o) => o.role === 'piece').map((o) => o.id)).toEqual([L, O, P, C, T]);
    expect(built.request.menu.every((m) => m.priceCents !== null)).toBe(true);
    expect(checkFillRequest(built.request)).toBeNull();
    // Above 24" is still a choice; there is no frame limit to give.
    const held = buildFillRequest(wall(), { kind: 'wall' }, { ...DEFAULT_FILL_ANSWERS, aboveFloor: true }, catalog, EMPTY_FILTER, 0);
    expect(held.ok && [held.request.options.maxAdditions, held.request.options.floorY]).toEqual([495, FILL_FLOOR_DEFAULT]);
  });

  it('the gap is the look\'s, never under the density\'s floor', () => {
    const at = (change: Partial<WallLook>, minGap = sx(0)): number | false => {
      const doc = withLook(wall(), change);
      const built = buildFillRequest({ ...doc, constraints: { ...doc.constraints, minGap } }, { kind: 'wall' }, DEFAULT_FILL_ANSWERS, catalog, EMPTY_FILTER, 0);
      return built.ok && built.request.options.gap;
    };
    // Each density at its own gap: packed 2", balanced 4", airy 6".
    expect([at({ density: 'packed', gap: sx(32) }), at({ density: 'balanced', gap: sx(64) }), at({ density: 'airy', gap: sx(96) })]).toEqual([32, 64, 96]);
    // A gap under the density's floor hangs at the floor; a wider one at its own (up to the layout grid).
    expect([at({ density: 'airy', gap: sx(32) }), at({ density: 'packed', gap: sx(80) }), at({ density: 'balanced', gap: sx(81) })]).toEqual([96, 80, 82]);
    // A custom gap (no density) is kept as it is, down to Packed's 2" floor: 3" fills at 3", 1" at 2".
    expect([at({ density: null, gap: sx(48) }), at({ density: null, gap: sx(16) }), at({ density: null, gap: sx(112) })]).toEqual([48, 32, 112]);
    // The look's gap is never under the wall's minimum gap.
    expect(at({ density: 'packed', gap: sx(32) }, sx(48))).toBe(48);
  });

  it('reads the wall\'s look: Row fills one Mixed row, Symmetric fills as Grid', () => {
    const options = (change: Partial<WallLook>) => {
      const built = buildFillRequest(withLook(wall(), change), { kind: 'wall' }, DEFAULT_FILL_ANSWERS, catalog, EMPTY_FILTER, 0);
      if (!built.ok) throw new Error(built.reason);
      return built.request.options;
    };
    expect(options({ layout: 'grid', size: 'smaller' })).toMatchObject({ look: 'grid', sizePreference: 'smaller' });
    expect(options({ layout: 'organic', size: 'medium' })).toMatchObject({ look: 'organic', sizePreference: 'medium' });
    expect(options({ layout: 'mixed' })).not.toHaveProperty('maxRows');
    expect(options({ layout: 'row' })).toMatchObject({ look: 'mixed', maxRows: 1 });
    const symmetric = options({ layout: 'symmetric' });
    expect(symmetric).toMatchObject({ look: 'grid' });
    expect(symmetric).not.toHaveProperty('maxRows');
    // The style's extras come with its own layout only.
    expect(options({ styleId: 'mid-century-modern', layout: 'organic' })).toMatchObject({ focal: true });
    expect(options({ styleId: 'mid-century-modern', layout: 'grid' })).not.toHaveProperty('focal');
  });

  it('an area with its own layout fills in that layout', () => {
    let doc = withLook(wall(), { layout: 'organic' });
    const left = { ...createArea(doc, 'layout', rect(inches(4), inches(20), inches(60), inches(60)), 'Left', () => 'left'), layoutMode: 'row' as const };
    doc = withArea(doc, left);
    const plain = createArea(doc, 'layout', rect(inches(80), inches(20), inches(60), inches(60)), 'Right', () => 'right');
    doc = withArea(doc, plain);
    const options = (id: string) => {
      const built = buildFillRequest(doc, { kind: 'area', id: id as AreaId }, no, catalog, EMPTY_FILTER, 0);
      if (!built.ok) throw new Error(built.reason);
      return built.request.options;
    };
    expect(options('left')).toMatchObject({ look: 'mixed', maxRows: 1 });
    expect(options('right')).toMatchObject({ look: 'organic' });
    expect(options('right')).not.toHaveProperty('maxRows');
    // A stored Salon runs as Organic.
    doc = { ...doc, areas: { ...doc.areas, [left.id]: { ...left, layoutMode: 'salon' } } };
    expect(options('left')).toMatchObject({ look: 'organic' });
  });

  it('by default sends no floor line and no frame limit below the piece limit', () => {
    const built = buildFillRequest(wall(), { kind: 'wall' }, DEFAULT_FILL_ANSWERS, catalog, EMPTY_FILTER, 0);
    expect(built.ok && [built.request.options.maxAdditions, 'floorY' in built.request.options]).toEqual([495, false]);
  });

  it('without a budget the menu keeps to priced sizes when the family has enough, and never offers a tabletop frame', () => {
    const named = (line: number, product: string, w: number, h: number, price: number | null): CatalogFrame => ({ ...listed(line, w, h, price), product });
    const rows = [5, 7, 8, 9, 11, 12].map((s, i) => named(2 + i, 'Gallery', s, s + 2, 20 + i));
    const many = buildCatalog([...rows, named(20, 'Gallery', 13, 15, null), named(21, 'Wood Gallery Tabletop Frames', 14, 16, 30), named(22, 'Double Matted Table Frame', 15, 17, 30)]);
    const built = buildFillRequest(wall(), { kind: 'wall' }, DEFAULT_FILL_ANSWERS, many, EMPTY_FILTER, 0);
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

  it('a whole-wall fill is one space, the layout area, even over layout areas; an area fill touches only its frames and uses its own gap', () => {
    let doc = wall();
    const right = createArea(doc, 'layout', rect(inches(90), inches(20), inches(50), inches(60)), 'Right', () => 'right');
    doc = withArea(doc, right);
    const left = { ...createArea(doc, 'layout', rect(inches(4), inches(20), inches(60), inches(60)), 'Left', () => 'left'), gap: sx(48) };
    doc = withArea(doc, left);
    const arrange = selectArrangeArea(doc)!;
    const whole = buildFillRequest(doc, { kind: 'wall' }, no, catalog, EMPTY_FILTER, 0);
    if (!whole.ok) throw new Error(whole.reason);
    expect(whole.request.spaces).toEqual([{ id: 'wall', rect: selectLayoutArea(doc) }]);
    expect(checkFillRequest(whole.request)).toBeNull();

    const one = buildFillRequest(doc, { kind: 'area', id: 'left' as AreaId }, no, catalog, EMPTY_FILTER, 0);
    if (!one.ok) throw new Error(one.reason);
    expect(one.request.spaces).toEqual([{ id: 'left', rect: intersection(left.rect, arrange) }]);
    expect(one.request.options.gap).toBe(48);
    expect(one.removals).toEqual([P]);
    // The canvas and TV are in the right-hand area or nowhere; they and L stay.
    const inRight = buildFillRequest(doc, { kind: 'area', id: 'right' as AreaId }, no, catalog, EMPTY_FILTER, 0);
    expect(inRight.ok && [inRight.removals, inRight.request.mustUse]).toEqual([[], []]);
  });

  it('reports a scope it cannot fill', () => {
    let doc = wall();
    const clear = createArea(doc, 'clear', rect(inches(10), inches(10), inches(20), inches(20)), 'Clear', () => 'clear');
    doc = withArea(doc, clear);
    const arrange = selectArrangeArea(doc)!;
    const high = createArea(doc, 'layout', rect(inches(10), arrange.y + arrange.h, inches(20), sx(8)), 'High', () => 'high');
    doc = withArea(doc, high);
    const at = (id: string): unknown => buildFillRequest(doc, { kind: 'area', id: id as AreaId }, no, catalog, EMPTY_FILTER, 0);
    expect(at('clear')).toEqual({ ok: false, reason: 'not-a-layout-area' });
    expect(at('nope')).toEqual({ ok: false, reason: 'not-a-layout-area' });
    expect(at('high')).toEqual({ ok: false, reason: 'area-above-ceiling' });
  });

  it('a wall at 500 pieces with keep layout asks for 0 additions', () => {
    const frames = Array.from({ length: 495 }, (_, i) => frameAt(`f${i}`, 1 + (i % 20) * 6, 10 + Math.floor(i / 20) * 3, 1, 1));
    const doc = withItems(wall(), frames);
    const built = buildFillRequest(doc, { kind: 'wall' }, DEFAULT_FILL_ANSWERS, catalog, EMPTY_FILTER, 0);
    expect(built.ok && built.request.options.maxAdditions).toBe(0);
    expect(built.ok && checkFillRequest(built.request)).toEqual({ ok: false, reason: 'no-items-left' });
  });
});

describe('buildFillRequest on a stairs wall', () => {
  it('carries every stairs keep-out as an obstacle and does not climb', () => {
    const doc = wall();
    doc.fixtures['stairs' as FixtureId] = createStairs(inches(48), { id: 'stairs', steps: 6 });
    const built = buildFillRequest(doc, { kind: 'wall' }, no, catalog, EMPTY_FILTER, 0);
    if (!built.ok) throw new Error(built.reason);
    const expected = selectKeepOuts(doc).filter((o) => o.id.startsWith('stairs:stairs:'));
    expect(expected.length).toBeGreaterThan(1);
    expect(built.request.obstacles.filter((o) => o.id.startsWith('stairs:stairs:')).map((o) => o.id)).toEqual(expected.map((o) => o.id));
    expect('tilt' in built.request).toBe(false);
  });
});
