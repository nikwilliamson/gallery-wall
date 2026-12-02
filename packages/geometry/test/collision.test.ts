import { describe, expect, it } from 'vitest';
import { findCollisions } from '../src/collision';
import type { Obstacle } from '../src/keepout';
import { rect } from '../src/rect';
import { inches } from '../src/units';
import { DEFAULT_CONSTRAINTS, type Constraints } from '../src/wall';

const r = (x: number, y: number, w: number, h: number) => rect(inches(x), inches(y), inches(w), inches(h));

const wall = r(0, 0, 144, 96);
const c: Constraints = DEFAULT_CONSTRAINTS; // minGap 2", edgeMargin 3", fixtureClearance 3"
const item = (id: string, x: number, y: number, w = 10, h = 10) => ({ id, rect: r(x, y, w, h) });

// A switch plate 3" x 5" at x = 60", y = 46".
const switchPlate: Obstacle = { id: 'switch', rect: r(60, 46, 3, 5), clearance: inches(3), kind: 'fixture' };
const door: Obstacle = { id: 'door', rect: r(5, 0, 42, 83), clearance: inches(3), kind: 'opening' };
const baseboard: Obstacle = { id: 'trim:baseboard', rect: r(0, 0, 144, 5), clearance: inches(3), kind: 'trim' };

describe('findCollisions: items', () => {
  it('reports nothing for an empty wall or a lone, well-placed item', () => {
    expect(findCollisions([], [], c, wall)).toEqual([]);
    expect(findCollisions([item('a', 40, 40)], [], c, wall)).toEqual([]);
  });

  it('does not treat touching rects as a collision at minGap 0', () => {
    const items = [item('a', 40, 40), item('b', 50, 40)];
    expect(findCollisions(items, [], { ...c, minGap: inches(0) }, wall)).toEqual([]);
  });

  it('reports touching rects as an amber item-gap at minGap 2"', () => {
    const items = [item('a', 40, 40), item('b', 50, 40)];
    expect(findCollisions(items, [], c, wall)).toEqual([
      { itemId: 'a', severity: 'amber', kind: 'item-gap', otherId: 'b', separation: 0 },
      { itemId: 'b', severity: 'amber', kind: 'item-gap', otherId: 'a', separation: 0 },
    ]);
  });

  it('reports diagonal neighbors 1" apart on both axes as amber for both', () => {
    const items = [item('a', 40, 40), item('b', 51, 51)];
    expect(findCollisions(items, [], c, wall)).toEqual([
      { itemId: 'a', severity: 'amber', kind: 'item-gap', otherId: 'b', separation: inches(1) },
      { itemId: 'b', severity: 'amber', kind: 'item-gap', otherId: 'a', separation: inches(1) },
    ]);
  });

  it('accepts items exactly minGap apart, and diagonal ones far enough on one axis', () => {
    expect(findCollisions([item('a', 40, 40), item('b', 52, 40)], [], c, wall)).toEqual([]);
    expect(findCollisions([item('a', 40, 40), item('b', 51, 53)], [], c, wall)).toEqual([]);
  });

  it('reports overlapping items as red for both', () => {
    const items = [item('a', 40, 40), item('b', 45, 45)];
    expect(findCollisions(items, [], c, wall)).toEqual([
      { itemId: 'a', severity: 'red', kind: 'item-overlap', otherId: 'b', separation: inches(-5) },
      { itemId: 'b', severity: 'red', kind: 'item-overlap', otherId: 'a', separation: inches(-5) },
    ]);
  });

  it('reports every pair among three crowded items', () => {
    const items = [item('c', 61, 40), item('a', 40, 40), item('b', 50, 40)];
    expect(findCollisions(items, [], c, wall).map((x) => `${x.itemId}>${x.otherId ?? ''}:${x.kind}`)).toEqual([
      'a>b:item-gap',
      'b>a:item-gap',
      'b>c:item-gap',
      'c>b:item-gap',
    ]);
  });
});

describe('findCollisions: fixtures and openings', () => {
  it('reports an item overlapping a switch plate as red fixture-overlap', () => {
    expect(findCollisions([item('a', 55, 40)], [switchPlate], c, wall)).toEqual([
      { itemId: 'a', severity: 'red', kind: 'fixture-overlap', otherId: 'switch', separation: inches(-4) },
    ]);
  });

  it('reports an item 2" from the switch (clearance 3") as amber fixture-clearance', () => {
    expect(findCollisions([item('a', 65, 44)], [switchPlate], c, wall)).toEqual([
      { itemId: 'a', severity: 'amber', kind: 'fixture-clearance', otherId: 'switch', separation: inches(2) },
    ]);
  });

  it('reports nothing for an item 3" from the switch', () => {
    expect(findCollisions([item('a', 66, 44)], [switchPlate], c, wall)).toEqual([]);
  });

  it('treats touching a fixture as inside its clearance, not as an overlap', () => {
    expect(findCollisions([item('a', 63, 44)], [switchPlate], c, wall)).toEqual([
      { itemId: 'a', severity: 'amber', kind: 'fixture-clearance', otherId: 'switch', separation: 0 },
    ]);
  });

  it('uses the obstacle clearance, so zero clearance never gives amber', () => {
    const bare = { ...switchPlate, clearance: inches(0) };
    expect(findCollisions([item('a', 63, 44)], [bare], c, wall)).toEqual([]);
  });

  it('reports openings with the fixture kinds', () => {
    expect(findCollisions([item('a', 40, 40)], [door], c, wall)).toEqual([
      { itemId: 'a', severity: 'red', kind: 'fixture-overlap', otherId: 'door', separation: inches(-7) },
    ]);
    expect(findCollisions([item('a', 49, 40)], [door], c, wall)).toEqual([
      { itemId: 'a', severity: 'amber', kind: 'fixture-clearance', otherId: 'door', separation: inches(2) },
    ]);
  });
});

describe('findCollisions: trim', () => {
  it('reports an item overlapping the baseboard as red trim-overlap', () => {
    expect(findCollisions([item('a', 60, 3)], [baseboard], c, wall)).toEqual([
      { itemId: 'a', severity: 'red', kind: 'trim-overlap', otherId: 'trim:baseboard', separation: inches(-2) },
    ]);
  });

  it('reports an item inside the trim clearance as amber edge-margin naming the trim', () => {
    expect(findCollisions([item('a', 60, 6)], [baseboard], c, wall)).toEqual([
      { itemId: 'a', severity: 'amber', kind: 'edge-margin', otherId: 'trim:baseboard', separation: inches(1) },
    ]);
  });

  it('reports nothing at the trim clearance', () => {
    expect(findCollisions([item('a', 60, 8)], [baseboard], c, wall)).toEqual([]);
  });
});

describe('findCollisions: wall', () => {
  it('reports an item poking past the right edge as red outside-wall only', () => {
    expect(findCollisions([item('a', 140, 40)], [], c, wall)).toEqual([
      { itemId: 'a', severity: 'red', kind: 'outside-wall' },
    ]);
  });

  it('reports items past the left, top and floor as outside-wall', () => {
    for (const it of [item('a', -1, 40), item('a', 40, 87), item('a', 40, -1)]) {
      expect(findCollisions([it], [], c, wall)).toEqual([{ itemId: 'a', severity: 'red', kind: 'outside-wall' }]);
    }
  });

  it('reports an item 1" from the right edge (edgeMargin 3") as amber edge-margin', () => {
    expect(findCollisions([item('a', 133, 40)], [], c, wall)).toEqual([
      { itemId: 'a', severity: 'amber', kind: 'edge-margin', separation: inches(1) },
    ]);
  });

  it('applies the edge margin to the left and top edges too', () => {
    expect(findCollisions([item('a', 2, 40)], [], c, wall)).toEqual([
      { itemId: 'a', severity: 'amber', kind: 'edge-margin', separation: inches(2) },
    ]);
    expect(findCollisions([item('a', 40, 86)], [], c, wall)).toEqual([
      { itemId: 'a', severity: 'amber', kind: 'edge-margin', separation: 0 },
    ]);
  });

  it('does not apply the edge margin to the floor', () => {
    expect(findCollisions([item('a', 40, 0)], [], c, wall)).toEqual([]);
  });

  it('reports nothing exactly at the edge margin', () => {
    expect(findCollisions([item('a', 131, 83)], [], c, wall)).toEqual([]);
  });
});

describe('findCollisions: ordering', () => {
  it('sorts by itemId, then kind, then otherId', () => {
    // 'a' sits low in the top-right corner region: near the wall edge, on the switch,
    // overlapping 'b' and close to two trims.
    const crown: Obstacle = { id: 'trim:crown', rect: r(0, 92, 144, 4), clearance: inches(3), kind: 'trim' };
    const rail: Obstacle = { id: 'trim:chair-rail', rect: r(0, 67, 144, 3), clearance: inches(3), kind: 'trim' };
    const sw: Obstacle = { ...switchPlate, rect: r(138, 78, 3, 5) };
    const items = [item('b', 125, 75), item('a', 132, 72, 10, 18)];
    const result = findCollisions(items, [crown, sw, rail], c, wall);
    expect(result.map((x) => [x.itemId, x.kind, x.otherId, x.severity])).toEqual([
      ['a', 'edge-margin', undefined, 'amber'],
      ['a', 'edge-margin', 'trim:chair-rail', 'amber'],
      ['a', 'edge-margin', 'trim:crown', 'amber'],
      ['a', 'fixture-overlap', 'switch', 'red'],
      ['a', 'item-overlap', 'b', 'red'],
      ['b', 'item-overlap', 'a', 'red'],
    ]);
  });

  it('does not depend on input order', () => {
    const items = [item('a', 40, 40), item('b', 50, 40), item('c', 45, 45)];
    const forward = findCollisions(items, [switchPlate], c, wall);
    const backward = findCollisions([...items].reverse(), [switchPlate], c, wall);
    expect(backward).toEqual(forward);
  });
});

describe('findCollisions: pairGap', () => {
  // b sits on a's top edge; c is 1" to b's right; d is 3" to c's right.
  const items = [item('a', 40, 40, 30, 1), item('b', 42, 41, 5, 7), item('c', 48, 41, 5, 7), item('d', 56, 41, 5, 7)];

  it('skips a pair the hook answers null for, and nothing else', () => {
    const asked: string[] = [];
    const found = findCollisions(items, [], c, wall, {
      pairGap: (a, b) => {
        asked.push(`${a}-${b}`);
        return a === 'a' || b === 'a' ? null : undefined;
      },
    });
    // b and c are still 1" apart under the 2" minGap; nothing names the shelf.
    expect(found.map((f) => `${f.itemId}:${f.kind}:${f.otherId}`)).toEqual(['b:item-gap:c', 'c:item-gap:b']);
    expect(asked).toEqual(['a-b', 'a-c', 'a-d', 'b-c', 'b-d', 'c-d']);
  });

  it('uses the gap the hook gives in place of minGap: smaller clears a pair, larger flags one', () => {
    const quiet = findCollisions(items.slice(1), [], c, wall, { pairGap: () => inches(1) });
    expect(quiet).toEqual([]);
    const strict = findCollisions(items.slice(1), [], c, wall, { pairGap: () => inches(4) });
    expect(strict.map((f) => `${f.itemId}:${f.kind}:${f.otherId}`)).toEqual(['b:item-gap:c', 'c:item-gap:b', 'c:item-gap:d', 'd:item-gap:c']);
  });

  it('still reports an overlap as red whatever the gap', () => {
    const found = findCollisions([item('b', 42, 41, 5, 7), item('c', 46, 41, 5, 7)], [], c, wall, { pairGap: () => inches(0) });
    expect(found.map((f) => `${f.itemId}:${f.severity}:${f.kind}`)).toEqual(['b:red:item-overlap', 'c:red:item-overlap']);
  });

  it('is the same as no hook when the hook answers undefined', () => {
    expect(findCollisions(items, [], c, wall, { pairGap: () => undefined })).toEqual(findCollisions(items, [], c, wall));
  });
});
