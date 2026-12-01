import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, createFrame } from '../doc/defaults';
import { itemDragSpec, MIN_ON_WALL } from './itemDrag';
import { dragPosition } from './machine';

const doc = createEmptyDoc(); // 144" x 96"

describe('itemDragSpec', () => {
  const frame = createFrame(rect(inches(60), inches(40), inches(16), inches(20)));

  it('moves an unlocked item from its left/bottom corner, both ways, on the 1/8" grid', () => {
    expect(itemDragSpec(doc, frame)).toMatchObject({ origin: { x: inches(60), y: inches(40) }, axes: 'xy', quantum: 2 });
  });

  it('lets it hang off the wall but keeps an inch of it on', () => {
    const spec = itemDragSpec(doc, frame);
    expect(spec?.min).toEqual({ x: MIN_ON_WALL - inches(16), y: MIN_ON_WALL - inches(20) });
    expect(spec?.max).toEqual({ x: inches(144) - MIN_ON_WALL, y: inches(96) - MIN_ON_WALL });
    if (spec === null) throw new Error('expected a spec');
    expect(dragPosition(spec, { x: 0, y: 0 }, { x: -100000, y: 100000 })).toEqual({
      x: MIN_ON_WALL - inches(16),
      y: inches(96) - MIN_ON_WALL,
    });
  });

  it('keeps all of an item smaller than an inch on the wall', () => {
    const sliver = createFrame(rect(inches(10), inches(10), 8, 8));
    expect(itemDragSpec(doc, sliver)).toMatchObject({ min: { x: 0, y: 0 }, max: { x: inches(144) - 8, y: inches(96) - 8 } });
  });

  it('gives a locked item no drag at all', () => {
    expect(itemDragSpec(doc, { ...frame, locked: true })).toBeNull();
  });
});
