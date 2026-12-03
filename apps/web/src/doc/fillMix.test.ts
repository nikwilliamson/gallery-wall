import { sx } from '@salon/geometry';
import type { FillAddition } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import { chooseOtherPieces, otherCounts, type OtherAmounts } from './fillMix';

const NONE: OtherAmounts = { canvases: 'none', mirrors: 'none', objects: 'none' };

/** Forty places in four rows of ten across a wall: 16" x 20" in the upper rows, 8" x 10" along the bottom. */
const places: FillAddition[] = Array.from({ length: 40 }, (_, k) => {
  const [row, col] = [Math.floor(k / 10), k % 10];
  const [w, h] = row === 3 ? [128, 160] : [256, 320];
  return { id: `add-wall-${k}`, sizeId: `${w}x${h}`, w: sx(w), h: sx(h), x: sx(col * 288), y: sx(1100 - row * 352), spaceId: 'wall' };
});
const pick = (amounts: Partial<OtherAmounts>, seed = 0) => chooseOtherPieces(places, { ...NONE, ...amounts }, seed, 928, 2);
const kinds = (pieces: ReturnType<typeof pick>) => pieces.map((p) => p.kind).sort();

describe('canvases, mirrors and objects in a fill', () => {
  it('appear only when asked for, in the amount asked: a share of the places, never a count', () => {
    expect(pick({})).toEqual([]);
    expect(kinds(pick({ canvases: 'few' }))).toEqual(['canvas', 'canvas']);
    expect(pick({ canvases: 'some' })).toHaveLength(5);
    expect(pick({ canvases: 'many' })).toHaveLength(10);
    expect(kinds(pick({ objects: 'few' }))).toEqual(['object', 'object']);
    // Mirrors are few: a smaller share than the other kinds, but at least one.
    expect(pick({ mirrors: 'few' })).toHaveLength(1);
    expect(pick({ mirrors: 'many' })).toHaveLength(4);
    // On a small fill "a few" is still one piece, and all three kinds together leave at least half the places to frames.
    expect(otherCounts(6, { canvases: 'few', mirrors: 'none', objects: 'none' })).toEqual({ canvas: 1, mirror: 0, object: 0 });
    const crowded = otherCounts(6, { canvases: 'many', mirrors: 'many', objects: 'many' });
    expect(crowded.canvas + crowded.mirror + crowded.object).toBeLessThanOrEqual(3);
  });

  it('each takes a place that suits it, in that place, no two the same place, the same every time for a seed', () => {
    const pieces = pick({ canvases: 'some', mirrors: 'some', objects: 'some' }, 4);
    expect(new Set(pieces.map((p) => p.additionId)).size).toBe(pieces.length);
    for (const p of pieces) {
      const place = places.find((a) => a.id === p.additionId) as FillAddition;
      const small = place.w === 128;
      // Objects go in the small places, canvases and mirrors in the roomier ones.
      expect(small, `${p.kind} in ${p.additionId}`).toBe(p.kind === 'object');
      expect(p.rect.x >= place.x && p.rect.y >= place.y && p.rect.x + p.rect.w <= place.x + place.w && p.rect.y + p.rect.h <= place.y + place.h).toBe(true);
      if (p.kind === 'canvas') expect(p.rect).toEqual({ x: place.x, y: place.y, w: place.w, h: place.h });
    }
    expect(pick({ canvases: 'some', mirrors: 'some', objects: 'some' }, 4)).toEqual(pieces);
  });

  it('spreads them over the wall, and hangs a lone mirror near the middle at eye level', () => {
    const canvases = pick({ canvases: 'some' }, 1);
    const columns = canvases.map((p) => Number(p.additionId.replace('add-wall-', '')) % 10);
    // Five canvases over ten columns: not bunched into one side of the wall.
    expect(Math.max(...columns) - Math.min(...columns)).toBeGreaterThanOrEqual(6);
    expect(new Set(columns).size).toBeGreaterThanOrEqual(4);
    const [mirror] = pick({ mirrors: 'few' });
    const place = places.find((a) => a.id === mirror?.additionId) as FillAddition;
    // The row whose centre is nearest the 58" centerline, in one of the two middle columns.
    expect([4, 5]).toContain(Number(place.id.replace('add-wall-', '')) % 10);
    expect(Math.abs(place.y + place.h / 2 - 928)).toBeLessThanOrEqual(320);
  });
});
