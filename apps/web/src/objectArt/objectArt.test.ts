import { describe, expect, it } from 'vitest';
import { artTransform } from '../canvas/items/ObjectArtView';
import { WALL_OBJECTS } from '../doc/wallObjectsData';
import { OBJECT_ART } from './all';

const COLOR = /^(body|glass|none|#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6})$/;

describe('the catalogue drawings', () => {
  it('has one drawing for every catalogue piece, and none for anything else', () => {
    const ids = WALL_OBJECTS.entries.map((e) => e.id).sort();
    expect(Object.keys(OBJECT_ART).sort()).toEqual(ids);
  });

  it.each(WALL_OBJECTS.entries.map((e) => [e.id, e] as const))('%s is drawn in its listed box, in known paints', (id, entry) => {
    const art = OBJECT_ART[id];
    expect(art).toBeDefined();
    if (art === undefined) return;
    expect({ w: art.w, h: art.h }).toEqual({ w: entry.row.sizeInches.w, h: entry.row.sizeInches.h });
    expect(art.parts.length).toBeGreaterThan(0);
    for (const part of art.parts) {
      if (part.fill !== undefined) expect(part.fill).toMatch(COLOR);
      if (part.stroke !== undefined) expect(part.stroke).toMatch(COLOR);
      if (part.type === 'line') expect(part.stroke ?? 'none').not.toBe('none');
      if (part.opacity !== undefined) expect(part.opacity).toBeGreaterThan(0);
      if (part.strokeWidth !== undefined) expect(part.strokeWidth).toBeGreaterThan(0);
      for (const value of Object.values(part)) if (typeof value === 'number') expect(Number.isFinite(value)).toBe(true);
      if (part.type === 'path') expect(part.d).not.toMatch(/NaN|undefined|Infinity/);
    }
  });
});

describe('artTransform', () => {
  it('scales the drawing to the box', () => {
    expect(artTransform({ w: 10, h: 20 }, { x: 5, y: 7, width: 160, height: 320, rotation: 0 })).toBe('translate(5 7) scale(16 16)');
  });

  it('turns it a quarter turn clockwise with the piece', () => {
    expect(artTransform({ w: 10, h: 20 }, { x: 0, y: 0, width: 320, height: 160, rotation: 90 })).toBe('translate(0 0) scale(16 16) translate(20 0) rotate(90)');
  });
});
