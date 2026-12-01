import { inches } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc } from '../doc/defaults';
import { createDoor, createFixtureFromPreset, createWindow } from '../doc/presets';
import { fixtureDragSpec } from './fixtureDrag';

const doc = createEmptyDoc(); // 144" x 96"

describe('fixtureDragSpec', () => {
  it('lets a small fixture go anywhere its body stays on the wall, on the 1/8" grid', () => {
    const plate = createFixtureFromPreset('switch-single', { x: inches(72), y: inches(48) });
    expect(fixtureDragSpec(doc, plate)).toEqual({
      origin: { x: plate.rect.x, y: plate.rect.y },
      axes: 'xy',
      min: { x: 0, y: 0 },
      max: { x: inches(144) - 44, y: inches(96) - 72 },
      quantum: 2,
    });
  });

  it('moves a door in x only', () => {
    const spec = fixtureDragSpec(doc, createDoor(inches(8)));
    expect(spec.axes).toBe('x');
    expect(spec.origin).toEqual({ x: inches(8), y: 0 });
    expect(spec.max.x).toBe(inches(108));
  });

  it('moves a window in x and in sill height', () => {
    const spec = fixtureDragSpec(doc, createWindow(inches(50)));
    expect(spec.axes).toBe('xy');
    expect(spec.origin).toEqual({ x: inches(50), y: inches(36) });
    expect(spec.max).toEqual({ x: inches(108), y: inches(48) });
  });
});
