import { inches, rect, sx } from '@salon/geometry';
import { distributeAreas, type AreasSuccess, type LayoutItem, type Obstacle } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import { createArea, withArea } from './areas';
import { createDefaultWall } from './defaultRoom';
import { addFrames, doorWall, pile } from './layoutTesting';
import { areaOutcomes, areaRuns, skippedOverlapping, usableAreas, validateAreasResult } from './toAreasRequest';
import { buildLayoutRequest } from './toLayoutRequest';
import type { AreaId, WallDoc } from './types';

const r = (x: number, y: number, w: number, h: number) => rect(inches(x), inches(y), inches(w), inches(h));
function withAreaAt(doc: WallDoc, id: string, at: ReturnType<typeof r>, kind: 'layout' | 'clear' = 'layout'): WallDoc {
  return withArea(doc, createArea(doc, kind, at, id, () => id));
}

describe('usableAreas', () => {
  it('is empty without layout areas, and keep-clear areas are not layout areas', () => {
    expect(usableAreas(doorWall())).toEqual([]);
    expect(usableAreas(withAreaAt(doorWall(), 'hole', r(50, 10, 20, 20), 'clear'))).toEqual([]);
  });

  it('is the layout areas in areaOrder, each cut to the arrange area', () => {
    // The arrange area of the door wall: 3" to 141" across, 7" to 84" up.
    const doc = withAreaAt(withAreaAt(doorWall(), 'b', r(100, 0, 60, 96)), 'a', r(20, 20, 30, 30));
    expect(usableAreas(doc).map(({ area, rect: clipped }) => [area.id, clipped])).toEqual([
      ['b', r(100, 7, 41, 77)],
      ['a', r(20, 20, 30, 30)],
    ]);
  });

  it('leaves out overlapping layout areas and an area with nothing inside the arrange area', () => {
    let doc = withAreaAt(withAreaAt(doorWall(), 'one', r(20, 20, 40, 30)), 'two', r(50, 20, 40, 30));
    doc = withAreaAt(withAreaAt(doc, 'touch', r(90, 20, 10, 30)), 'top', r(20, 85, 40, 10));
    expect(usableAreas(doc).map(({ area }) => area.id)).toEqual(['touch']);
    expect(skippedOverlapping(doc)).toBe(2);
  });

  it('the default room has its two areas, both at the arrange area’s height', () => {
    const doc = createDefaultWall();
    const usable = usableAreas(doc);
    expect(usable.map(({ area }) => area.name)).toEqual(['Between the doors', 'Right of the door']);
    for (const { area, rect: clipped } of usable) expect(clipped).toEqual(area.rect);
  });
});

describe('areaRuns', () => {
  it('gives each area its mode, gap, seed and a centerline held inside it', () => {
    const doc = withAreaAt(withAreaAt(doorWall(), 'a', r(20, 10, 30, 20)), 'b', r(60, 10, 30, 60));
    const own = { ...doc, areas: { ...doc.areas, ['a' as AreaId]: { ...doc.areas['a' as AreaId]!, layoutMode: 'row' as const, gap: sx(24) } } };
    const runs = areaRuns(usableAreas(own), { mode: 'salon', seed: 5, seeds: { a: 2 }, runMinGap: sx(32), centerline: sx(inches(58)) });
    expect(runs.map((run) => run.spec)).toEqual([
      { id: 'a', rect: r(20, 10, 30, 20), mode: 'row', gap: sx(24), seed: 2, anchorY: sx(inches(30)) },
      // A run asked for in Salon (a stored mode, from an older doc) runs as Organic.
      { id: 'b', rect: r(60, 10, 30, 60), mode: 'organic', seed: 5, anchorY: sx(inches(58)) },
    ]);
    expect(runs.map((run) => [run.minGap, run.ownMode])).toEqual([
      [24, true],
      [32, false],
    ]);
  });
});

describe('validateAreasResult', () => {
  /** A real run over the door wall with two areas and some frames. */
  function real() {
    const doc = withAreaAt(withAreaAt(addFrames(doorWall(), pile(8)), 'left', r(46, 10, 40, 60)), 'right', r(96, 10, 40, 60));
    const built = buildLayoutRequest(doc, { kind: 'wall' }, { mode: 'grid', seed: 0 });
    if (!built.ok || built.areas === undefined) throw new Error('expected an areas request');
    const result = distributeAreas(built.items, built.obstacles, built.areas.map((run) => run.spec), built.opts);
    if (!result.ok) throw new Error('expected a layout');
    return { built, runs: built.areas, result };
  }
  const check = (x: ReturnType<typeof real>, result: Pick<AreasSuccess, 'placements' | 'assignment'> = x.result) =>
    validateAreasResult(x.built.items, x.built.obstacles, x.runs, result);

  it('accepts what the engine returns', () => {
    const x = real();
    expect(new Set(Object.values(x.result.assignment))).toEqual(new Set(['left', 'right']));
    expect(check(x)).toEqual([]);
  });

  it('refuses a piece outside the area it was assigned to', () => {
    const x = real();
    const first = x.result.placements[0];
    if (first === undefined) throw new Error('no placements');
    const from = x.result.assignment[first.id];
    const other = from === 'left' ? 'right' : 'left';
    const moved = { ...x.result, placements: x.result.placements.map((p) => (p.id === first.id ? { ...p, x: sx(p.x + (other === 'right' ? inches(50) : -inches(50))) } : p)) };
    expect(check(x, moved).map((v) => [v.kind, 'id' in v ? v.id : ''])).toContainEqual(['outside-zone', first.id]);
  });

  it('refuses pieces of different areas closer than the smaller of their gaps', () => {
    // Two areas that touch: a piece against the shared edge on each side is 0 apart.
    const doc = withAreaAt(withAreaAt(doorWall(), 'left', r(20, 10, 40, 60)), 'right', r(60, 10, 40, 60));
    const items: LayoutItem[] = [
      { id: 'a', w: sx(inches(8)), h: sx(inches(10)) },
      { id: 'b', w: sx(inches(8)), h: sx(inches(10)) },
    ];
    const runs = areaRuns(usableAreas(doc), { mode: 'grid', seed: 0, runMinGap: sx(inches(2)), centerline: sx(inches(58)) });
    const result = {
      placements: [
        { id: 'a', x: sx(inches(52)), y: sx(inches(30)) },
        { id: 'b', x: sx(inches(60)), y: sx(inches(30)) },
      ],
      assignment: { a: 'left', b: 'right' },
    };
    expect(validateAreasResult(items, [], runs, result)).toEqual([{ kind: 'item-gap', a: 'a', b: 'b', separation: 0 }]);
    // 2" apart is the gap.
    const apart = { ...result, placements: [{ id: 'a', x: sx(inches(50)), y: sx(inches(30)) }, result.placements[1]!] };
    expect(validateAreasResult(items, [], runs, apart)).toEqual([]);
  });

  it('refuses a piece too close to an obstacle, one missing from the assignment, and an unknown one', () => {
    const doc = withAreaAt(doorWall(), 'only', r(20, 10, 60, 60));
    const items: LayoutItem[] = [
      { id: 'a', w: sx(inches(8)), h: sx(inches(10)) },
      { id: 'b', w: sx(inches(8)), h: sx(inches(10)) },
    ];
    const runs = areaRuns(usableAreas(doc), { mode: 'grid', seed: 0, runMinGap: sx(inches(2)), centerline: sx(inches(58)) });
    const obstacles: Obstacle[] = [{ id: 'wall-bit', rect: r(40, 30, 4, 4), clearance: sx(inches(3)) }];
    const result = {
      placements: [
        { id: 'a', x: sx(inches(45)), y: sx(inches(30)) },
        { id: 'ghost', x: sx(inches(30)), y: sx(inches(30)) },
      ],
      assignment: { a: 'only' },
    };
    const kinds = validateAreasResult(items, obstacles, runs, result).map((v) => v.kind);
    expect(kinds).toEqual(expect.arrayContaining(['obstacle-clearance', 'missing', 'unknown']));
  });

  it('judges each area by its own gap', () => {
    const doc = withAreaAt(withAreaAt(doorWall(), 'a', r(10, 10, 60, 60)), 'b', r(90, 10, 40, 60));
    const own = { ...doc, areas: { ...doc.areas, ['a' as AreaId]: { ...doc.areas['a' as AreaId]!, gap: sx(inches(5)) } } };
    const items: LayoutItem[] = ['p', 'q'].map((id) => ({ id, w: sx(inches(8)), h: sx(inches(10)) }));
    const runs = areaRuns(usableAreas(own), { mode: 'grid', seed: 0, runMinGap: sx(inches(1)), centerline: sx(inches(58)) });
    const tight = { placements: [{ id: 'p', x: sx(inches(10)), y: sx(inches(30)) }, { id: 'q', x: sx(inches(20)), y: sx(inches(30)) }], assignment: { p: 'a', q: 'a' } };
    // Two inches apart in area a, whose gap is 5".
    expect(validateAreasResult(items, [], runs, tight).map((v) => v.kind)).toEqual(['item-gap']);
    const loose = { ...tight, assignment: { p: 'b', q: 'b' }, placements: [{ id: 'p', x: sx(inches(90)), y: sx(inches(30)) }, { id: 'q', x: sx(inches(100)), y: sx(inches(30)) }] };
    // The same distance in area b, whose gap is the run's 1".
    expect(validateAreasResult(items, [], runs, loose)).toEqual([]);
  });
});

describe('areaOutcomes', () => {
  it('is one entry per area of the run, with how many pieces each got', () => {
    const doc = withAreaAt(withAreaAt(addFrames(doorWall(), pile(4)), 'left', r(46, 10, 40, 60)), 'right', r(96, 10, 40, 60));
    const built = buildLayoutRequest(doc, { kind: 'wall' }, { mode: 'salon', seed: 0 });
    if (!built.ok || built.areas === undefined) throw new Error('expected an areas request');
    const result = distributeAreas(built.items, built.obstacles, built.areas.map((run) => run.spec), built.opts);
    if (!result.ok) throw new Error('expected a layout');
    const outcomes = areaOutcomes(built.areas, result);
    expect(outcomes.map((o) => o.id)).toEqual(['left', 'right']);
    expect(outcomes.reduce((n, o) => n + o.pieces, 0)).toBe(4);
    expect(outcomes.map((o) => o.name)).toEqual(built.areas.map((run) => run.name));
  });
});
