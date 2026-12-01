import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, createFrame } from '../doc/defaults';
import { newFixtureId, newItemId } from '../doc/ids';
import { selectLayoutArea } from '../doc/selectors';
import type { ItemId, WallDoc } from '../doc/types';
import { ALIGN_EDGES, ALIGN_NAMES, alignPlan, alignReference, alignTargetRect, distributePlan, keyObject } from './arrange';

const id = (raw: string): ItemId => newItemId(() => raw);

/**
 * A 144" x 96" wall (margins 3") with three 8 x 10 frames: `a` at (20, 30), `b` at
 * (40, 50), `c` at (90, 40), and a switch. In sixteenths: a 320..448 x 480..640,
 * b 640..768 x 800..960, c 1440..1568 x 640..800.
 */
function wall(locked: readonly string[] = []): WallDoc {
  const doc = createEmptyDoc();
  for (const [name, x, y] of [
    ['a', 20, 30],
    ['b', 40, 50],
    ['c', 90, 40],
  ] as const) {
    const frame = createFrame(rect(inches(x), inches(y), inches(8), inches(10)), { id: id(name), label: `Frame ${name}`, locked: locked.includes(name) });
    doc.items[frame.id] = frame;
    doc.itemOrder.push(frame.id);
  }
  const plate = newFixtureId(() => 'switch');
  doc.fixtures[plate] = { type: 'fixture', id: plate, label: 'Switch', preset: 'switch-single', shape: 'rect', rect: rect(inches(120), inches(46), 44, 72) };
  return doc;
}

const ALL = ['a', 'b', 'c'];
const movesOf = (plan: ReturnType<typeof alignPlan>): Record<string, [number, number]> => {
  if (!plan.ok) throw new Error(plan.reason);
  return Object.fromEntries(plan.moves.map((m) => [m.id, [m.dx, m.dy]]));
};

describe('alignReference', () => {
  it('is the selection’s bounds for several pieces, fixtures left out', () => {
    expect(alignReference(wall(), [...ALL, 'switch'], null, 'area')).toEqual({ kind: 'bounds', rect: rect(320, 480, 1248, 480) });
  });

  it('is the key object when one is set among several', () => {
    const doc = wall();
    expect(alignReference(doc, ALL, 'b', 'area')).toEqual({ kind: 'key', rect: doc.items[id('b')]?.rect });
    // A key that is not selected, not an item, or stale is no key.
    expect(alignReference(doc, ['a', 'c'], 'b', 'area')?.kind).toBe('bounds');
    expect(alignReference(doc, [...ALL, 'switch'], 'switch', 'area')?.kind).toBe('bounds');
    expect(keyObject(doc, ALL, 'ghost')).toBeNull();
    expect(keyObject(doc, ['a'], 'a')).toBeNull();
  });

  it('is the wall or the layout area for one piece, and the wall where no area is left', () => {
    const doc = wall();
    expect(alignReference(doc, ['a'], null, 'wall')).toEqual({ kind: 'wall', rect: rect(0, 0, inches(144), inches(96)) });
    expect(alignReference(doc, ['a', 'switch'], null, 'area')).toEqual({ kind: 'area', rect: rect(48, 48, inches(138), inches(90)) });
    expect(alignTargetRect(doc, 'area')).toEqual(selectLayoutArea(doc));
    const cramped: WallDoc = { ...doc, constraints: { ...doc.constraints, edgeMargin: inches(80) } };
    expect(alignTargetRect(cramped, 'area')).toEqual(rect(0, 0, inches(144), inches(96)));
  });

  it('is nothing without a gallery piece', () => {
    expect(alignReference(wall(), ['switch'], null, 'area')).toBeNull();
    expect(alignReference(wall(), [], null, 'area')).toBeNull();
  });
});

describe('alignPlan', () => {
  it('aligns to the bounds: top goes to the highest top, and the piece already there does not move', () => {
    expect(movesOf(alignPlan(wall(), ALL, null, 'top', 'area'))).toEqual({ a: [0, 320], c: [0, 160] });
    expect(movesOf(alignPlan(wall(), ALL, null, 'left', 'area'))).toEqual({ b: [-320, 0], c: [-1120, 0] });
    expect(movesOf(alignPlan(wall(), ALL, null, 'right', 'area'))).toEqual({ a: [1120, 0], b: [800, 0] });
    expect(movesOf(alignPlan(wall(), ALL, null, 'bottom', 'area'))).toEqual({ b: [0, -320], c: [0, -160] });
  });

  it('aligns centers to the middle of the bounds', () => {
    // Bounds 320..1568 across: center 944, so each 128-wide frame goes to 880.
    expect(movesOf(alignPlan(wall(), ALL, null, 'center-x', 'area'))).toEqual({ a: [560, 0], b: [240, 0], c: [-560, 0] });
    // Bounds 480..960 up: center 720, so each 160-high frame goes to 640.
    expect(movesOf(alignPlan(wall(), ALL, null, 'center-y', 'area'))).toEqual({ a: [0, 160], b: [0, -160] });
  });

  it('aligns to the key object, which does not move', () => {
    expect(movesOf(alignPlan(wall(), ALL, 'b', 'left', 'area'))).toEqual({ a: [320, 0], c: [-800, 0] });
    expect(movesOf(alignPlan(wall(), ALL, 'b', 'center-y', 'area'))).toEqual({ a: [0, 320], c: [0, 160] });
  });

  it('never moves a locked piece, but counts it in the bounds and lets it be the key object', () => {
    // `a` is locked and has the lowest bottom and the leftmost edge.
    const doc = wall(['a']);
    expect(movesOf(alignPlan(doc, ALL, null, 'left', 'area'))).toEqual({ b: [-320, 0], c: [-1120, 0] });
    expect(movesOf(alignPlan(doc, ALL, null, 'top', 'area'))).toEqual({ c: [0, 160] });
    expect(movesOf(alignPlan(doc, ALL, 'a', 'bottom', 'area'))).toEqual({ b: [0, -320], c: [0, -160] });
  });

  it('aligns one piece to the wall or to the layout area', () => {
    const doc = wall();
    // Wall 2304 x 1536: center (1152, 768). The 128 x 160 frame goes to (1088, 688).
    expect(movesOf(alignPlan(doc, ['a'], null, 'center-x', 'wall'))).toEqual({ a: [768, 0] });
    expect(movesOf(alignPlan(doc, ['a'], null, 'center-y', 'wall'))).toEqual({ a: [0, 208] });
    expect(movesOf(alignPlan(doc, ['a'], null, 'left', 'wall'))).toEqual({ a: [-320, 0] });
    expect(movesOf(alignPlan(doc, ['a'], null, 'top', 'wall'))).toEqual({ a: [0, 896] });
    // Layout area 48..2256 x 48..1488.
    expect(movesOf(alignPlan(doc, ['a'], null, 'left', 'area'))).toEqual({ a: [-272, 0] });
    expect(movesOf(alignPlan(doc, ['a'], null, 'right', 'area'))).toEqual({ a: [1808, 0] });
    expect(movesOf(alignPlan(doc, ['a'], null, 'top', 'area'))).toEqual({ a: [0, 848] });
    expect(movesOf(alignPlan(doc, ['a'], null, 'bottom', 'area'))).toEqual({ a: [0, -432] });
    // A fixture selected with it changes nothing: it is still one piece.
    expect(movesOf(alignPlan(doc, ['a', 'switch'], null, 'left', 'wall'))).toEqual({ a: [-320, 0] });
  });

  it('keeps a center on the 1/8" grid, to the left and below when it cannot be exact', () => {
    const doc = wall();
    const odd = doc.items[id('a')];
    if (odd === undefined) throw new Error('no a');
    // 8 1/8" wide: the exact corner for the wall's center is 1087, which goes to 1086.
    doc.items[odd.id] = { ...odd, rect: rect(320, 480, 130, 162) };
    expect(movesOf(alignPlan(doc, ['a'], null, 'center-x', 'wall'))).toEqual({ a: [766, 0] });
    expect(movesOf(alignPlan(doc, ['a'], null, 'center-y', 'wall'))).toEqual({ a: [0, 206] });
  });

  it('is an empty plan when everything is already there', () => {
    const doc = wall();
    expect(alignPlan(doc, ['a', 'b'], 'a', 'left', 'area')).toMatchObject({ ok: true });
    const aligned = alignPlan({ ...doc, items: { ...doc.items, [id('b')]: { ...doc.items[id('b')]!, rect: rect(320, 800, 128, 160) } } }, ['a', 'b'], null, 'left', 'area');
    expect(aligned).toEqual({ ok: true, moves: [] });
  });

  it('says why it cannot align', () => {
    expect(alignPlan(wall(), ['switch'], null, 'left', 'area')).toEqual({ ok: false, reason: 'Select a gallery piece' });
    expect(alignPlan(wall(['a']), ['a'], null, 'left', 'area')).toEqual({ ok: false, reason: 'Unlock the piece to move it' });
    expect(alignPlan(wall(['a', 'b']), ['a', 'b'], null, 'left', 'area')).toEqual({ ok: false, reason: 'Every other piece is locked' });
    expect(alignPlan(wall(['b']), ['a', 'b'], 'a', 'left', 'area')).toEqual({ ok: false, reason: 'Every other piece is locked' });
  });

  it('names every edge', () => {
    expect(ALIGN_EDGES.map((edge) => ALIGN_NAMES[edge])).toEqual(['left', 'centre', 'right', 'top', 'middle', 'bottom']);
  });
});

describe('distributePlan', () => {
  it('equalizes the gaps between three pieces and leaves the outer two', () => {
    // Across: a 320..448, b 640..768, c 1440..1568. Space 992 - 128 = 864: gaps of 432.
    expect(movesOf(distributePlan(wall(), ALL, 'x', 'gaps'))).toEqual({ b: [240, 0] });
    // Up: a 480..640, c 640..800, b 800..960: already touching, gaps 0 and 0.
    expect(distributePlan(wall(), ALL, 'y', 'gaps')).toEqual({ ok: true, moves: [] });
  });

  it('equalizes center spacing', () => {
    // Centers across 384, 704, 1504: the middle one goes to 944.
    expect(movesOf(distributePlan(wall(), ALL, 'x', 'centers'))).toEqual({ b: [240, 0] });
  });

  it('needs three unlocked pieces: locked ones and fixtures do not count', () => {
    expect(distributePlan(wall(), ['a', 'b'], 'x', 'gaps')).toEqual({ ok: false, reason: 'Select three or more pieces' });
    expect(distributePlan(wall(), ['a', 'b', 'switch'], 'x', 'gaps')).toEqual({ ok: false, reason: 'Select three or more pieces' });
    expect(distributePlan(wall(['b']), ALL, 'x', 'gaps')).toEqual({ ok: false, reason: 'Select three or more unlocked pieces' });
    expect(distributePlan(wall(), [], 'x', 'gaps')).toEqual({ ok: false, reason: 'Select three or more pieces' });
  });

  it('leaves a locked piece out and distributes the rest', () => {
    const doc = wall(['c']);
    const d = createFrame(rect(inches(60), inches(30), inches(8), inches(10)), { id: id('d'), label: 'Frame d' });
    const e = createFrame(rect(inches(120), inches(30), inches(8), inches(10)), { id: id('e'), label: 'Frame e' });
    doc.items[d.id] = d;
    doc.items[e.id] = e;
    // Unlocked: a 320..448, b 640..768, d 960..1088, e 1920..2048. Space 1472 - 256 = 1216 over 3: 406, 406, 404.
    expect(movesOf(distributePlan(doc, ['a', 'b', 'c', 'd', 'e'], 'x', 'gaps'))).toEqual({ b: [214, 0], d: [428, 0] });
  });
});
