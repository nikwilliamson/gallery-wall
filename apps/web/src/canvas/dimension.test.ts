import { describe, expect, it } from 'vitest';
import { labelHeightPx, labelWidthPx, layoutDimension } from './dimension';

const style = { fontPx: 10, tickPx: 6, minPx: 4 };
// 2" on a wall at 0.25 px per unit is 8 px; `2"` is about 19 px wide and 15 px high.
const zoom = 0.25;
const w = labelWidthPx('2"', 10) / zoom;
const h = labelHeightPx(10) / zoom;

describe('layoutDimension', () => {
  it('puts the label on the line when the gap has room for it', () => {
    const out = layoutDimension({ x: 1000, y: 500 }, { x: 600, y: 500 }, '2"', zoom, style);
    expect(out).toMatchObject({ inside: true, line: { x1: 1000, y1: 500, x2: 600, y2: 500 } });
    expect(out?.label).toEqual({ x: 800 - w / 2, y: 500 - h / 2, w, h });
    expect(out?.ticks).toEqual([
      { x1: 1000, y1: 488, x2: 1000, y2: 512 },
      { x1: 600, y1: 488, x2: 600, y2: 512 },
    ]);
    const down = layoutDimension({ x: 300, y: 500 }, { x: 300, y: 900 }, '2"', zoom, style);
    expect(down).toMatchObject({ inside: true, label: { x: 300 - w / 2, y: 700 - h / 2 } });
    expect(down?.ticks[0]).toEqual({ x1: 288, y1: 500, x2: 312, y2: 500 });
  });

  it('moves the label off a narrow gap: clear of the line and of the piece it measures from', () => {
    // A 32-unit (8 px) gap to the left of a piece whose left edge is at x 1000.
    const left = layoutDimension({ x: 1000, y: 500 }, { x: 968, y: 500 }, '2"', zoom, style);
    expect(left?.inside).toBe(false);
    // Wholly left of the piece's edge, and wholly above the line.
    expect((left?.label.x ?? 0) + w).toBeLessThan(1000);
    expect((left?.label.y ?? 0) + h).toBeLessThan(500);
    const right = layoutDimension({ x: 1000, y: 500 }, { x: 1032, y: 500 }, '2"', zoom, style);
    expect(right?.label.x).toBeGreaterThan(1000);

    // Above a piece (svg y decreases upward): wholly above its top edge, right of the line.
    const above = layoutDimension({ x: 300, y: 500 }, { x: 300, y: 468 }, '2"', zoom, style);
    expect(above?.inside).toBe(false);
    expect((above?.label.y ?? 0) + h).toBeLessThan(500);
    expect(above?.label.x).toBeGreaterThan(300);
    const below = layoutDimension({ x: 300, y: 500 }, { x: 300, y: 532 }, '2"', zoom, style);
    expect(below?.label.y).toBeGreaterThan(500);
  });

  it('draws nothing for a gap under the minimum on screen', () => {
    expect(layoutDimension({ x: 1000, y: 500 }, { x: 990, y: 500 }, '5/8"', zoom, style)).toBeNull();
    expect(layoutDimension({ x: 1000, y: 500 }, { x: 1000, y: 500 }, '0"', zoom, style)).toBeNull();
    expect(layoutDimension({ x: 1000, y: 500 }, { x: 984, y: 500 }, '1"', zoom, style)).not.toBeNull();
  });
});
