import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createArea, withArea } from '../doc/areas';
import { createEmptyDoc, createFrame } from '../doc/defaults';
import { newFixtureId, newGroupId, newItemId } from '../doc/ids';
import type { ItemId, WallDoc } from '../doc/types';
import { hoverMeasure, markLines, measureBetween, type MeasureLine } from './measure';

const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

const lines = (a: ReturnType<typeof box>, b: ReturnType<typeof box>): readonly MeasureLine[] => {
  const m = measureBetween(a, b);
  if (m.kind !== 'lines') throw new Error('expected lines');
  return m.lines;
};

describe('measureBetween', () => {
  const a = box(100, 100, 40, 60); // x 100..140, y 100..160

  it('side by side: one horizontal line between the facing edges, in the middle of the shared height', () => {
    // To the right, sharing y 120..160.
    expect(lines(a, box(170, 120, 20, 80))).toEqual([{ axis: 'x', from: { x: 140, y: 140 }, to: { x: 170, y: 140 }, distance: 30, extension: null }]);
    // To the left, sharing y 100..130.
    expect(lines(a, box(50, 70, 30, 60))).toEqual([{ axis: 'x', from: { x: 100, y: 115 }, to: { x: 80, y: 115 }, distance: 20, extension: null }]);
  });

  it('stacked: one vertical line, in the middle of the shared width', () => {
    // Above, sharing x 120..140.
    expect(lines(a, box(120, 200, 50, 10))).toEqual([{ axis: 'y', from: { x: 130, y: 160 }, to: { x: 130, y: 200 }, distance: 40, extension: null }]);
    // Below, sharing x 100..110.
    expect(lines(a, box(60, 40, 50, 50))).toEqual([{ axis: 'y', from: { x: 105, y: 100 }, to: { x: 105, y: 90 }, distance: 10, extension: null }]);
  });

  it('diagonal, up and to the right: both gaps from the nearest corner, each with an extension back to the hovered corner', () => {
    expect(lines(a, box(160, 190, 30, 30))).toEqual([
      { axis: 'x', from: { x: 140, y: 160 }, to: { x: 160, y: 160 }, distance: 20, extension: { from: { x: 160, y: 190 }, to: { x: 160, y: 160 } } },
      { axis: 'y', from: { x: 140, y: 160 }, to: { x: 140, y: 190 }, distance: 30, extension: { from: { x: 160, y: 190 }, to: { x: 140, y: 190 } } },
    ]);
  });

  it('diagonal, up and to the left', () => {
    expect(lines(a, box(40, 170, 50, 20))).toEqual([
      { axis: 'x', from: { x: 100, y: 160 }, to: { x: 90, y: 160 }, distance: 10, extension: { from: { x: 90, y: 170 }, to: { x: 90, y: 160 } } },
      { axis: 'y', from: { x: 100, y: 160 }, to: { x: 100, y: 170 }, distance: 10, extension: { from: { x: 90, y: 170 }, to: { x: 100, y: 170 } } },
    ]);
  });

  it('diagonal, down and to the right', () => {
    expect(lines(a, box(150, 20, 10, 30))).toEqual([
      { axis: 'x', from: { x: 140, y: 100 }, to: { x: 150, y: 100 }, distance: 10, extension: { from: { x: 150, y: 50 }, to: { x: 150, y: 100 } } },
      { axis: 'y', from: { x: 140, y: 100 }, to: { x: 140, y: 50 }, distance: 50, extension: { from: { x: 150, y: 50 }, to: { x: 140, y: 50 } } },
    ]);
  });

  it('diagonal, down and to the left', () => {
    expect(lines(a, box(10, 10, 60, 70))).toEqual([
      { axis: 'x', from: { x: 100, y: 100 }, to: { x: 70, y: 100 }, distance: 30, extension: { from: { x: 70, y: 80 }, to: { x: 70, y: 100 } } },
      { axis: 'y', from: { x: 100, y: 100 }, to: { x: 100, y: 80 }, distance: 20, extension: { from: { x: 70, y: 80 }, to: { x: 100, y: 80 } } },
    ]);
  });

  it('touching is a distance of 0, not an overlap: along an edge, and corner to corner', () => {
    expect(lines(a, box(140, 110, 20, 20))).toEqual([{ axis: 'x', from: { x: 140, y: 120 }, to: { x: 140, y: 120 }, distance: 0, extension: null }]);
    expect(lines(a, box(110, 160, 20, 20))).toEqual([{ axis: 'y', from: { x: 120, y: 160 }, to: { x: 120, y: 160 }, distance: 0, extension: null }]);
    expect(lines(a, box(140, 160, 20, 20)).map((l) => [l.axis, l.distance])).toEqual([
      ['x', 0],
      ['y', 0],
    ]);
  });

  it('overlapping: no lines, whether partly, wholly inside, or the same box', () => {
    expect(measureBetween(a, box(130, 150, 40, 40))).toEqual({ kind: 'overlapping' });
    expect(measureBetween(a, box(110, 110, 10, 10))).toEqual({ kind: 'overlapping' });
    expect(measureBetween(a, a)).toEqual({ kind: 'overlapping' });
    // By one sixteenth.
    expect(measureBetween(a, box(139, 159, 40, 40))).toEqual({ kind: 'overlapping' });
  });

  it('odd sixteenths: the distances are exact, and the line sits on a whole unit', () => {
    const odd = box(33, 17, 51, 37); // x 33..84, y 17..54
    expect(lines(odd, box(97, 30, 11, 11))).toEqual([{ axis: 'x', from: { x: 84, y: 35 }, to: { x: 97, y: 35 }, distance: 13, extension: null }]);
    const diagonal = lines(odd, box(91, 61, 5, 5));
    expect(diagonal.map((l) => l.distance)).toEqual([7, 7]);
    for (const line of diagonal) for (const p of [line.from, line.to]) expect([Number.isInteger(p.x), Number.isInteger(p.y)]).toEqual([true, true]);
  });

  it('is the same distance whichever of the two is the selected one', () => {
    const b = box(160, 190, 30, 30);
    expect(lines(b, a).map((l) => l.distance)).toEqual(lines(a, b).map((l) => l.distance));
  });
});

describe('markLines', () => {
  const rules = { minGap: 32, fixtureClearance: 48 };
  const piece = { kind: 'piece', casing: 0 } as const;
  const line = (axis: 'x' | 'y', distance: number): MeasureLine => ({ axis, from: { x: 0, y: 0 }, to: { x: 0, y: 0 }, distance, extension: null });

  it('piece to piece: accent at exactly the minimum gap, amber under it, plain over it', () => {
    expect(markLines([line('x', 32)], piece, piece, rules).map((l) => l.mark)).toEqual(['exact']);
    expect(markLines([line('x', 31)], piece, piece, rules).map((l) => l.mark)).toEqual(['under']);
    expect(markLines([line('x', 33)], piece, piece, rules).map((l) => l.mark)).toEqual(['plain']);
  });

  it('piece to wall feature: judged against the clearance, kept from the casing', () => {
    const door = { kind: 'feature', casing: 40 } as const;
    expect(markLines([line('x', 88)], piece, door, rules).map((l) => l.mark)).toEqual(['exact']);
    expect(markLines([line('x', 87)], piece, door, rules).map((l) => l.mark)).toEqual(['under']);
    expect(markLines([line('x', 89)], piece, door, rules).map((l) => l.mark)).toEqual(['plain']);
    // And the same with the wall feature as the selected one.
    expect(markLines([line('x', 88)], door, piece, rules).map((l) => l.mark)).toEqual(['exact']);
  });

  it('two wall features: no rule, so plain', () => {
    const plate = { kind: 'feature', casing: 0 } as const;
    expect(markLines([line('x', 1)], plate, plate, rules).map((l) => l.mark)).toEqual(['plain']);
  });

  it('a diagonal pair is as far apart as its larger gap', () => {
    // 1" across but 5" up: not too close.
    expect(markLines([line('x', 16), line('y', 80)], piece, piece, rules).map((l) => l.mark)).toEqual(['plain', 'plain']);
    // Both under the gap: too close, and both say so.
    expect(markLines([line('x', 16), line('y', 20)], piece, piece, rules).map((l) => l.mark)).toEqual(['under', 'under']);
    // Exactly the gap on the larger one: that line is the accent one.
    expect(markLines([line('x', 16), line('y', 32)], piece, piece, rules).map((l) => l.mark)).toEqual(['plain', 'exact']);
  });
});

describe('hoverMeasure', () => {
  const id = (raw: string): ItemId => newItemId(() => raw);

  /** Frames a (20,40), b (60,40) and c (100,70), each 16 x 20; a door at 120" and a switch at (50,10). b and c are a group. */
  function wall(): WallDoc {
    const doc = createEmptyDoc();
    const group = newGroupId(() => 'g');
    for (const [name, x, y] of [
      ['a', 20, 40],
      ['b', 60, 40],
      ['c', 100, 70],
    ] as const) {
      const frame = createFrame(rect(inches(x), inches(y), inches(16), inches(20)), { id: id(name), label: name, groupId: name === 'a' ? null : group });
      doc.items[frame.id] = frame;
      doc.itemOrder.push(frame.id);
    }
    doc.groups[group] = { id: group, name: 'Pair', memberIds: [id('b'), id('c')], parentGroupId: null, locked: false, layoutMode: null, layoutSeed: 0 };
    const door = newFixtureId(() => 'door');
    doc.fixtures[door] = { type: 'door', id: door, label: 'Door', x: inches(120), width: inches(20), height: inches(80), casingWidth: inches(2.5) };
    const plate = newFixtureId(() => 'switch');
    doc.fixtures[plate] = { type: 'fixture', id: plate, label: 'Switch', preset: 'switch-single', shape: 'rect', rect: rect(inches(50), inches(10), 44, 72) };
    return doc;
  }

  it('is nothing with nothing selected, nothing hovered, or an id the doc does not have', () => {
    const doc = wall();
    expect(hoverMeasure(doc, [], 'b')).toBeNull();
    expect(hoverMeasure(doc, ['a'], null)).toBeNull();
    expect(hoverMeasure(doc, ['a'], 'gone')).toBeNull();
    expect(hoverMeasure(doc, ['a'], 'toString')).toBeNull();
  });

  it('is nothing when the hovered object is selected, or is a piece of a selected group', () => {
    const doc = wall();
    expect(hoverMeasure(doc, ['a'], 'a')).toBeNull();
    expect(hoverMeasure(doc, ['g'], 'b')).toBeNull();
    expect(hoverMeasure(doc, ['a', 'switch'], 'switch')).toBeNull();
  });

  it('measures from the one selected piece to the hovered piece itself, even when that is in a group', () => {
    const m = hoverMeasure(wall(), ['a'], 'b');
    expect(m?.hoveredKind).toBe('piece');
    expect(m?.lines?.map((l) => [l.axis, l.distance])).toEqual([['x', inches(24)]]);
    expect(m?.to).toEqual(rect(inches(60), inches(40), inches(16), inches(20)));
  });

  it('measures from the bounding box of several, and of a group', () => {
    // b and c together span x 60..116, y 40..90: a is 24" to the left of that.
    for (const selection of [['g'], ['b', 'c']]) {
      const m = hoverMeasure(wall(), selection, 'a');
      expect(m?.from).toEqual({ x: inches(60), y: inches(40), w: inches(56), h: inches(50) });
      expect(m?.lines?.map((l) => [l.axis, l.distance])).toEqual([['x', inches(24)]]);
    }
  });

  it('measures to a door by its opening, and judges the clearance from its casing', () => {
    // c ends at 116"; the opening starts at 120", the casing at 117.5": 1.5" clear, under the 3" clearance.
    const m = hoverMeasure(wall(), ['c'], 'door');
    expect(m?.hoveredKind).toBe('feature');
    expect(m?.to).toEqual(rect(inches(120), 0, inches(20), inches(80)));
    expect(m?.lines?.map((l) => [l.axis, l.distance, l.mark])).toEqual([['x', inches(4), 'under']]);
  });

  it('a selected wall feature measures to a hovered piece, diagonally here', () => {
    const m = hoverMeasure(wall(), ['switch'], 'b');
    // The switch spans x 50"..52 3/4", y 10"..14 1/2"; b starts at x 60", y 40".
    expect(m?.lines?.map((l) => [l.axis, l.distance])).toEqual([
      ['x', inches(60) - (inches(50) + 44)],
      ['y', inches(40) - (inches(10) + 72)],
    ]);
  });

  it('says two that overlap overlap', () => {
    const doc = wall();
    const a = doc.items[id('a')];
    if (a === undefined) throw new Error('no a');
    a.rect = rect(inches(55), inches(45), inches(16), inches(20));
    expect(hoverMeasure(doc, ['a'], 'b')?.lines).toBeNull();
  });

  it('an area is never measured to, nor from: it is not a thing on the wall', () => {
    const base = wall();
    const one = withArea(base, createArea(base, 'clear', rect(inches(40), inches(40), inches(10), inches(20)), 'KC', () => 'kc'));
    const doc = withArea(one, createArea(one, 'layout', rect(inches(0), inches(0), inches(80), inches(30)), 'LA', () => 'la'));
    // Hovering an area (its outline or its name tab) while a piece is selected.
    expect(hoverMeasure(doc, ['a'], 'kc')).toBeNull();
    expect(hoverMeasure(doc, ['a'], 'la')).toBeNull();
    // An area selected (it is always selected alone) and a piece hovered.
    expect(hoverMeasure(doc, ['kc'], 'a')).toBeNull();
    // A piece to a piece is measured as ever, the area between them notwithstanding.
    expect(hoverMeasure(doc, ['a'], 'b')?.lines?.[0]).toMatchObject({ distance: inches(24) });
  });
});
