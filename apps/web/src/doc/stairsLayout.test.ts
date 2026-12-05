import { heightOn, inches, stairsBandAbove, sx, stairsSpan, stairsTopHeight, type StairsFixture } from '@salon/geometry';
import { liftAt } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import { createStairs } from './presets';
import { selectArrangeArea } from './selectors';
import { flattenRequest, followsStairs, liftProfile, stairsOf } from './stairsLayout';
import { createSampleDoc } from './testing';
import { buildLayoutRequest, LAYOUT_QUANTUM, wallRunClimbs, type BuiltLayoutRequest, type LayoutScope } from './toLayoutRequest';
import type { AreaId, FixtureId, GroupId, LayoutMode, WallDoc } from './types';

const WALL: LayoutScope = { kind: 'wall' };
const ITEMS: LayoutScope = { kind: 'selection', ids: ['item7'] };
const grid = { mode: 'grid', seed: 0 } as const;
const salon = { mode: 'salon', seed: 0 } as const;
const row = { mode: 'row', seed: 0 } as const;

/** 13 × 7½"/10" rising right from x 40", 1" nosing, 9¼" skirt, no rail (Task 1's f13). */
const f13: StairsFixture = {
  type: 'stairs',
  id: 'stairs-1',
  label: 'Stairs',
  rises: 'right',
  x: inches(40),
  baseHeight: inches(0),
  riserHeight: inches(7.5),
  treadDepth: inches(10),
  nosing: inches(1),
  steps: 13,
  landings: [],
  skirt: { height: inches(9.25) },
  rail: null,
};

/**
 * The sample doc on a `width` × `height` wall with `stairs` added. Its layout area is taken
 * out unless `keepArea`, so a whole-wall run is the single-zone request.
 */
function stairsDoc(opts: { width?: number; height?: number; stairs?: StairsFixture | null; keepArea?: boolean } = {}): WallDoc {
  const { width = 200, height = 216, stairs = f13, keepArea = false } = opts;
  const doc = createSampleDoc();
  doc.wall = { ...doc.wall, width: inches(width), heightLeft: inches(height), heightRight: inches(height) };
  if (stairs !== null) doc.fixtures[stairs.id as FixtureId] = stairs;
  if (!keepArea) {
    const layoutAreas = doc.areaOrder.filter((id) => doc.areas[id]?.kind === 'layout');
    for (const id of layoutAreas) delete doc.areas[id];
    doc.areaOrder = doc.areaOrder.filter((id) => !layoutAreas.includes(id));
  }
  return doc;
}

const withFollow = (doc: WallDoc, followStairs: boolean): WallDoc => ({ ...doc, zone: { ...doc.zone, followStairs } });

/** The request as it is with the stairs only a keep-out: Follow the stairs off. */
function realRequest(doc: WallDoc, scope: LayoutScope = WALL, options: { mode: LayoutMode; seed: number } = salon): BuiltLayoutRequest {
  const request = buildLayoutRequest(withFollow(doc, false), scope, options);
  if (!request.ok) throw new Error(`expected a request, got ${request.reason}`);
  return request;
}

describe('followsStairs', () => {
  it('climbs only on a stairs wall, with the switch on, for a whole-wall run with no usable areas or a selected-pieces run', () => {
    const doc = stairsDoc();
    expect(stairsOf(doc)).toEqual(f13);
    expect(followsStairs(doc, WALL, 0, 'salon')).toBe(true);
    expect(followsStairs(doc, ITEMS, 0, 'salon')).toBe(true);
    expect(followsStairs(withFollow(doc, true), WALL, 0, 'salon')).toBe(true);

    expect(followsStairs(stairsDoc({ stairs: null }), WALL, 0, 'salon')).toBe(false);
    expect(stairsOf(stairsDoc({ stairs: null }))).toBeNull();
    expect(followsStairs(withFollow(doc, false), WALL, 0, 'salon')).toBe(false);
    expect(followsStairs(withFollow(doc, false), ITEMS, 0, 'salon')).toBe(false);
    expect(followsStairs(doc, { kind: 'area', id: 'area1' as AreaId }, 0, 'salon')).toBe(false);
    expect(followsStairs(doc, { kind: 'group', id: 'group1' as GroupId }, 0, 'salon')).toBe(false);
    expect(followsStairs(doc, WALL, 1, 'salon')).toBe(false);

    // Row and Salon climb; Grid and Symmetric stay level.
    expect(followsStairs(doc, WALL, 0, 'row')).toBe(true);
    expect(followsStairs(doc, WALL, 0, 'grid')).toBe(false);
    expect(followsStairs(doc, ITEMS, 0, 'symmetric')).toBe(false);
  });

  it('Organic follows the stairs; Mixed does not', () => {
    const doc = stairsDoc();
    expect(followsStairs(doc, WALL, 0, 'organic')).toBe(true);
    expect(followsStairs(doc, ITEMS, 0, 'organic')).toBe(true);
    expect(followsStairs(doc, WALL, 0, 'mixed')).toBe(false);
    expect(followsStairs(doc, ITEMS, 0, 'mixed')).toBe(false);
  });
});

describe('wallRunClimbs: what the canvas centreline follows', () => {
  it("climbs only when a whole-wall Arrange in the wall's look would", () => {
    const doc = stairsDoc();
    const inLayout = (d: WallDoc, layout: WallDoc['look']['layout']): WallDoc => ({ ...d, look: { ...d.look, layout } });
    expect(wallRunClimbs(inLayout(doc, 'organic'))).toBe(true);
    expect(wallRunClimbs(inLayout(doc, 'row'))).toBe(true);
    // Mixed, the default look, and Grid hang level, so the line is straight.
    expect(wallRunClimbs(inLayout(doc, 'mixed'))).toBe(false);
    expect(wallRunClimbs(inLayout(doc, 'grid'))).toBe(false);
    expect(wallRunClimbs(withFollow(inLayout(doc, 'organic'), false))).toBe(false);
    expect(wallRunClimbs(inLayout(stairsDoc({ stairs: null }), 'organic'))).toBe(false);
    // A usable layout area: the run arranges in the area, level.
    expect(wallRunClimbs(inLayout(stairsDoc({ keepArea: true }), 'row'))).toBe(false);
  });
});

describe('liftProfile', () => {
  const asLine = (profile: ReturnType<typeof liftProfile>) => profile.map(([x, y]) => ({ x, y }));

  it('is the nosing line above the base height, uncapped on a double-height stairwell', () => {
    const doc = stairsDoc();
    const profile = liftProfile(doc, f13);
    expect(profile[0]).toEqual([0, 0]);
    expect(profile.at(-1)).toEqual([inches(200), inches(97.5)]);
    expect(Math.max(...profile.map(([, lift]) => lift))).toBe(inches(97.5));
  });

  it('stops climbing where the centreline would leave the band on a single-height wall, and stays continuous', () => {
    const doc = stairsDoc({ height: 144 });
    const { centerlineHeight, ceilingMargin, edgeMargin } = doc.constraints;
    const bandBottom = stairsTopHeight(f13) + stairsBandAbove(f13) + edgeMargin;
    const bandTop = inches(144) - ceilingMargin;
    const cap = (bandBottom + bandTop) / 2 - f13.baseHeight - centerlineHeight;
    expect(cap).toBe(inches(62.875));

    const line = asLine(liftProfile(doc, f13));
    expect(Math.max(...line.map((p) => p.y))).toBe(cap);
    for (let x = 0; x < inches(200); x++) {
      const step = heightOn(line, x + 1) - heightOn(line, x);
      expect(step, `at ${x}`).toBeGreaterThanOrEqual(0);
      expect(step, `at ${x}`).toBeLessThanOrEqual(0.75 + 1e-9);
    }
    expect(heightOn(line, inches(200))).toBe(cap);
  });
});

describe('flattenRequest', () => {
  it('centres the arrangement 58" above the nosing line and flattens the stairs to one band', () => {
    const doc = stairsDoc();
    const real = realRequest(doc);
    const flat = flattenRequest(doc, real);
    if (!flat.ok) throw new Error('expected a request');
    expect(flat.opts.anchorY).toBe(f13.baseHeight + doc.constraints.centerlineHeight);

    const realStairs = real.obstacles.filter((o) => o.id.startsWith('stairs:'));
    const flatStairs = flat.obstacles.filter((o) => o.id.startsWith('stairs:'));
    expect(flatStairs.map((o) => o.id)).toEqual(realStairs.map((o) => o.id));
    const span = stairsSpan(f13, doc.wall.width);
    const band = f13.baseHeight + stairsBandAbove(f13);
    const inSpan = flatStairs.filter((o) => o.rect.x >= span.x0 && o.rect.x + o.rect.w <= span.x1);
    expect(inSpan.length).toBeGreaterThan(10);
    for (const o of inSpan) expect(Math.abs(o.rect.y + o.rect.h - band), o.id).toBeLessThanOrEqual(LAYOUT_QUANTUM);

    // The tilt carries the real frame, for the lift back.
    expect(flat.tilt).toEqual({ profile: liftProfile(doc, f13), obstacles: real.obstacles, zone: real.zone, gap: real.minItemGap, quantum: LAYOUT_QUANTUM });
    // What moves is unchanged.
    expect(flat.items).toEqual(real.items);
    expect(flat.blocks).toEqual(real.blocks);
  });

  it('maps an obstacle where the stairs have not started yet unchanged, and others conservatively', () => {
    const doc = stairsDoc();
    // The door's casing runs 0..30": the nosing line leaves the floor one tread before the first riser, at 30".
    doc.fixtures['fixture1' as FixtureId] = { type: 'door', id: 'fixture1', label: 'Door', x: inches(3), width: inches(24), height: inches(80), casingWidth: inches(3) };
    const real = realRequest(doc);
    const flat = flattenRequest(doc, real);
    const byId = (r: BuiltLayoutRequest, id: string) => r.obstacles.find((o) => o.id === id);
    const door = byId(real, 'fixture1');
    expect(door?.rect.x).toBe(0);
    expect(door?.rect.w).toBe(inches(30));
    expect(byId(flat, 'fixture1')).toEqual(door);

    // The window (147..177" across) sits over the flight: sliced per column, its flat slices span every height it could take after lifting.
    const profile = liftProfile(doc, f13);
    const window = byId(real, 'fixture2')!;
    const slices = flat.obstacles.filter((o) => o.id.startsWith('fixture2#'));
    expect(slices.length).toBeGreaterThan(1);
    expect(slices[0]!.rect.x).toBe(window.rect.x);
    expect(slices.reduce((w, o) => w + o.rect.w, 0)).toBe(window.rect.w);
    for (let x = window.rect.x; x <= window.rect.x + window.rect.w; x++) {
      const lift = liftAt(profile, x);
      const at = slices.filter((o) => o.rect.x <= x && x <= o.rect.x + o.rect.w);
      expect(at.length, `at ${x}`).toBeGreaterThan(0);
      for (const o of at) {
        expect(o.rect.y).toBeLessThanOrEqual(window.rect.y - lift);
        expect(o.rect.y + o.rect.h).toBeGreaterThanOrEqual(window.rect.y + window.rect.h - lift);
        expect(o.clearance).toBe(window.clearance);
      }
    }
  
    // A staying piece (the locked TV, 96..145" across the treads) is mapped whole, never sliced.
    const tv = byId(real, 'item4')!;
    const flatTv = byId(flat, 'item4')!;
    expect(tv.role).toBe('piece');
    expect(flat.obstacles.some((o) => o.id.startsWith('item4#'))).toBe(false);
    expect(flatTv.rect.x).toBe(tv.rect.x);
    expect(flatTv.rect.w).toBe(tv.rect.w);
    expect(flatTv.rect.y).toBe(Math.floor(tv.rect.y - liftAt(profile, tv.rect.x + tv.rect.w)));
    expect(flatTv.rect.y + flatTv.rect.h).toBe(Math.ceil(tv.rect.y + tv.rect.h - liftAt(profile, tv.rect.x)));
  });

  it('slices a wide obstacle per keep-out column, so each slice is lowered by its own column’s lift', () => {
    const doc = stairsDoc();
    doc.wall = { ...doc.wall, trim: { ...doc.wall.trim, crown: { depth: inches(3), keepOut: true } } };
    const real = realRequest(doc);
    const flat = flattenRequest(doc, real);
    const profile = liftProfile(doc, f13);
    const crown = real.obstacles.find((o) => o.id === 'trim:crown')!;
    expect(crown.rect.w).toBe(inches(200));
    const slices = flat.obstacles.filter((o) => o.id.startsWith('trim:crown#'));
    // Lower floor (0..30"), the climb to the first nosing, 12 treads, the upper floor.
    expect(slices).toHaveLength(15);
    expect(slices[0]).toEqual({ ...crown, id: 'trim:crown#0', rect: { ...crown.rect, x: 0, w: inches(30) } });
    const span = stairsSpan(f13, doc.wall.width);
    const treads = slices.filter((o) => o.rect.x >= span.x0 && o.rect.x + o.rect.w <= span.x1);
    expect(treads).toHaveLength(12);
    for (const o of treads) {
      const expected = crown.rect.y - liftAt(profile, o.rect.x + o.rect.w / 2);
      expect(Math.abs(o.rect.y - expected), o.id).toBeLessThanOrEqual(f13.riserHeight);
    }
  });

  it('centres the zone over the flight, narrowed evenly to stay inside the real zone', () => {
    // Over the middle of the wall: the flight's midpoint is the wall's, so the zone is the real one.
    const doc = stairsDoc();
    const real = realRequest(doc);
    expect(flattenRequest(doc, real).zone).toEqual(real.zone);

    // Right of centre: centred on the flight's midpoint, as wide as the real zone allows.
    const right = { ...f13, x: inches(70) };
    const doc2 = stairsDoc({ stairs: right });
    const real2 = realRequest(doc2);
    const zone = flattenRequest(doc2, real2).zone;
    const span = stairsSpan(right, doc2.wall.width);
    expect(Math.abs(2 * zone.x + zone.w - (span.x0 + span.x1))).toBeLessThanOrEqual(1);
    expect(zone.x).toBeGreaterThanOrEqual(real2.zone.x);
    expect(zone.x + zone.w).toBe(real2.zone.x + real2.zone.w);
    expect(zone.w).toBeLessThan(real2.zone.w);
    expect(zone.y).toBe(real2.zone.y);
    expect(zone.h).toBe(real2.zone.h);

    // Near the wall's end: never narrowed below two-thirds of the real zone.
    const doc3 = stairsDoc({ stairs: { ...f13, x: inches(180) } });
    const real3 = realRequest(doc3);
    const zone3 = flattenRequest(doc3, real3).zone;
    expect(3 * zone3.w).toBeGreaterThanOrEqual(2 * real3.zone.w);
    expect(zone3.x).toBeGreaterThanOrEqual(real3.zone.x);
    expect(zone3.x + zone3.w).toBeLessThanOrEqual(real3.zone.x + real3.zone.w);
  });

  it('steps the ceiling down by the lift, so nothing lifted ends above the ceiling margin', () => {
    const doc = stairsDoc({ height: 144 });
    const real = realRequest(doc);
    const flat = flattenRequest(doc, real);
    const profile = liftProfile(doc, f13);
    const top = real.zone.y + real.zone.h;
    const voids = flat.obstacles.filter((o) => o.role === 'void' && o.id.startsWith('stairs-ceiling:'));
    expect(voids.length).toBeGreaterThan(10);
    for (const v of voids) expect(v.rect.y + v.rect.h).toBe(top);
    // Each step down is on the quantum, as the tilt rounds a piece's lift: a flush piece lands on the zone's top, not past it.
    // A riser of 7 9/16" puts every other nosing off the 1/8" grid.
    const odd = stairsDoc({ height: 144, stairs: { ...f13, riserHeight: sx(121) } });
    const oddFlat = flattenRequest(odd, realRequest(odd));
    const oddVoids = oddFlat.obstacles.filter((o) => o.id.startsWith('stairs-ceiling:'));
    expect(oddVoids.length).toBeGreaterThan(10);
    for (const v of oddVoids) expect(v.rect.h % oddFlat.tilt!.quantum, v.id).toBe(0);
    for (let x = flat.zone.x; x <= flat.zone.x + flat.zone.w; x++) {
      const lift = liftAt(profile, x);
      const covering = voids.filter((v) => v.rect.x <= x && x <= v.rect.x + v.rect.w);
      if (lift <= 0) continue;
      expect(covering.length, `at ${x}`).toBeGreaterThan(0);
      expect(Math.min(...covering.map((v) => v.rect.y)), `at ${x}`).toBeLessThanOrEqual(top - lift);
    }
  });
});

describe('buildLayoutRequest on a stairs wall', () => {
  it('flattens a whole-wall and a selected-pieces Row or Salon run as its last step', () => {
    const doc = stairsDoc();
    // Level, an Organic run (as a stored Salon runs) spreads in the layout area and says where each piece hangs now.
    // Climbing, it is one group in the arrange area, and the pieces' real rects mean nothing in the flattened frame.
    const asOneGroup = (request: BuiltLayoutRequest): BuiltLayoutRequest => {
      const opts = { ...request.opts };
      delete opts.spread;
      return { ...request, opts, zone: selectArrangeArea(doc) ?? request.zone, items: request.items.map((item) => ({ id: item.id, w: item.w, h: item.h })) };
    };
    for (const options of [row, salon]) {
      for (const scope of [WALL, ITEMS]) {
        const built = buildLayoutRequest(doc, scope, options);
        expect(built).toEqual(flattenRequest(doc, asOneGroup(realRequest(doc, scope, options))));
        expect(built.ok && built.tilt !== undefined).toBe(true);
      }
    }
  });

  it('keeps a Grid or Symmetric run level: no tilt, the stairs keep-outs as they are', () => {
    const doc = stairsDoc();
    for (const options of [grid, { mode: 'symmetric', seed: 0 } as const]) {
      for (const scope of [WALL, ITEMS]) {
        const built = buildLayoutRequest(doc, scope, options);
        if (!built.ok) throw new Error(`expected a request, got ${built.reason}`);
        expect('tilt' in built).toBe(false);
        expect(built).toEqual(realRequest(doc, scope, options));
        const stairs = built.obstacles.filter((o) => o.id.startsWith('stairs:'));
        expect(stairs.length).toBeGreaterThan(10);
        // The real keep-out: the top tread column reaches the upper floor plus the skirt.
        expect(Math.max(...stairs.map((o) => o.rect.y + o.rect.h))).toBe(Math.ceil(stairsTopHeight(f13) + stairsBandAbove(f13)));
        expect(built.obstacles.some((o) => o.id.startsWith('stairs-ceiling:'))).toBe(false);
      }
    }
  });

  it('leaves a wall without stairs exactly as it was: no tilt key', () => {
    const doc = createSampleDoc();
    for (const scope of [WALL, ITEMS]) {
      const built = buildLayoutRequest(doc, scope, grid);
      expect(built.ok).toBe(true);
      expect('tilt' in built).toBe(false);
      expect(buildLayoutRequest(withFollow(doc, true), scope, grid)).toEqual(built);
      expect(buildLayoutRequest(withFollow(doc, false), scope, grid)).toEqual(built);
    }
  });

  it('says the stairs leave no room when nothing fits above the top of the flight', () => {
    const doc = stairsDoc({ height: 110 });
    expect(buildLayoutRequest(doc, WALL, salon)).toEqual({ ok: false, reason: 'stairs-no-room' });
    expect(buildLayoutRequest(doc, WALL, row)).toEqual({ ok: false, reason: 'stairs-no-room' });
    // Level, the stairs are only a keep-out and the run goes ahead: Follow off, or a Grid run.
    expect(buildLayoutRequest(withFollow(doc, false), WALL, salon).ok).toBe(true);
    expect(buildLayoutRequest(doc, WALL, grid).ok).toBe(true);
  });

  it('judges the room by the flight as far as it is on the wall, not its top off past the edge', () => {
    // 200" x 130", the default flight (rail 34") from 170": its top would be 97½" up, but at the wall’s edge the nosing line is 30" up.
    const doc = stairsDoc({ height: 130, stairs: createStairs(inches(170), { id: 'stairs-1' }) });
    for (const options of [row, salon]) {
      const built = buildLayoutRequest(doc, WALL, options);
      expect(built.ok ? 'ok' : built.reason).toBe('ok');
    }
  });
});
