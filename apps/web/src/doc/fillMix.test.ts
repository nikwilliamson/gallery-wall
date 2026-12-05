import { sx } from '@salon/geometry';
import type { FillAddition } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import type { WallObject } from '../../../../items/types';
import { CATALOGUE_MIN_SHARE, chooseOtherPieces, fillCandidates, otherCounts, type FillObjectSource, type OtherAmounts, type OtherPiece } from './fillMix';
import { buildWallObjects, type WallObjectEntry } from './wallObjects';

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
    // The row whose centre is nearest the 58" centerline, in one of the middle columns.
    expect([3, 4, 5, 6]).toContain(Number(place.id.replace('add-wall-', '')) % 10);
    expect(Math.abs(place.y + place.h / 2 - 928)).toBeLessThanOrEqual(320);
  });

  it('moves them with the seed, so a Shuffle over the same places does not leave them where they were', () => {
    const at = (seed: number): string => pick({ canvases: 'some', mirrors: 'few', objects: 'some' }, seed).map((p) => p.additionId).sort().join();
    const seeds = Array.from({ length: 6 }, (_, seed) => at(seed));
    expect(new Set(seeds).size).toBeGreaterThanOrEqual(5);
  });
});

describe('catalogue pieces', () => {
  const row = (over: Partial<WallObject> & Pick<WallObject, 'id'>): WallObject => ({
    name: over.id,
    category: 'mirror',
    shape: 'rect',
    sizeInches: { w: 14, h: 18, d: 1 },
    placement: 'wall',
    colorFamilies: ['Gold'],
    signature: [],
    worksWith: [],
    ...over,
  });
  const entries = (...rows: WallObject[]): readonly WallObjectEntry[] => buildWallObjects({ version: 2, units: 'inches', notes: '', categories: [], items: rows }).entries;
  const source = (list: readonly WallObjectEntry[], over: Partial<FillObjectSource> = {}): FillObjectSource => ({ entries: list, look: null, families: ['Gold'], ...over });
  const pickFrom = (amounts: Partial<OtherAmounts>, from: FillObjectSource, seed = 0) => chooseOtherPieces(places, { ...NONE, ...amounts }, seed, 928, 2, from);
  const placeOf = (p: OtherPiece) => places.find((a) => a.id === p.additionId) as FillAddition;
  const entryOf = (p: OtherPiece | undefined) => (p === undefined || p.kind === 'canvas' ? undefined : p.entry?.id);

  it('hangs only pieces that go on a wall or a rod: no lighting, shelf objects or pieces that attach to a frame', () => {
    const list = entries(
      row({ id: 'mirror' }),
      row({ id: 'plate', category: 'plate' }),
      row({ id: 'quilt', category: 'textile', placement: 'rod' }),
      row({ id: 'sconce', category: 'lighting' }),
      row({ id: 'vase', category: 'surface-object', placement: 'surface' }),
      row({ id: 'shelf-mirror', placement: 'surface' }),
      row({ id: 'picture-light', category: 'found-object', attachesTo: 'frame' }),
    );
    const { mirrors, objects } = fillCandidates(list);
    expect([mirrors.map((e) => e.id), objects.map((e) => e.id)]).toEqual([['mirror'], ['plate', 'quilt']]);
  });

  it('a mirror place takes a catalogue mirror, its own size, centred in the place on the grid', () => {
    const [mirror] = pickFrom({ mirrors: 'few' }, source(entries(row({ id: 'm' }))));
    const place = placeOf(mirror!);
    expect(mirror).toMatchObject({ kind: 'mirror', entry: { id: 'm' } });
    // 14" x 18" in a 16" x 20" place: an inch in from each side.
    expect(mirror!.rect).toEqual({ x: place.x + 16, y: place.y + 16, w: 224, h: 288 });
    // The same place as without a catalogue: mirrors' places are chosen the same way.
    expect(mirror!.additionId).toBe(pick({ mirrors: 'few' })[0]!.additionId);
  });

  it('the look comes first, then the fill’s colours, then the seed', () => {
    const list = entries(
      row({ id: 'signature', signature: ['boho'], colorFamilies: ['Black'] }),
      row({ id: 'suits', worksWith: ['boho'], colorFamilies: ['Gold'] }),
      row({ id: 'other', colorFamilies: ['Gold'] }),
    );
    const first = (from: FillObjectSource, seed: number) => entryOf(pickFrom({ mirrors: 'few' }, from, seed)[0]);
    for (let seed = 0; seed < 6; seed++) {
      expect(first(source(list, { look: 'boho' }), seed)).toBe('signature');
      expect(first(source(list.slice(1), { look: 'boho' }), seed)).toBe('suits');
      // No look: every piece suits it, and a piece in the fill's colours comes first.
      expect(first(source(list), seed)).not.toBe('signature');
    }
    // Two pieces alike in look and colour: the seed picks between them.
    const twins = entries(row({ id: 'a' }), row({ id: 'b' }));
    expect(new Set(Array.from({ length: 8 }, (_, seed) => first(source(twins), seed))).size).toBe(2);
  });

  it('never hangs the same catalogue piece twice in a fill', () => {
    const pieces = pickFrom({ mirrors: 'many' }, source(entries(row({ id: 'only' }))));
    expect(pieces).toHaveLength(4);
    expect(pieces.filter((p) => entryOf(p) === 'only')).toHaveLength(1);
    // The rest are the generic mirrors.
    expect(pieces.filter((p) => entryOf(p) === undefined)).toHaveLength(3);
  });

  it('a piece must fit its place un-turned and cover enough of it', () => {
    expect(CATALOGUE_MIN_SHARE).toBe(0.45);
    // In a 16" x 20" place: 9" x 15" covers 42%, 20" x 14" is too wide, 9" x 16" covers 45%.
    const short = row({ id: 'short', sizeInches: { w: 9, h: 15, d: 1 } });
    const wide = row({ id: 'wide', sizeInches: { w: 20, h: 14, d: 1 } });
    expect(entryOf(pickFrom({ mirrors: 'few' }, source(entries(short, wide)))[0])).toBeUndefined();
    expect(entryOf(pickFrom({ mirrors: 'few' }, source(entries(short, wide, row({ id: 'enough', sizeInches: { w: 9, h: 16, d: 1 } }))))[0])).toBe('enough');
  });

  it('objects may take medium places with a catalogue piece; a small place none fits stays generic, a medium one is passed over', () => {
    // 12" x 16" fits a 16" x 20" place, not an 8" x 10" one; 30" x 30" fits neither.
    const pieces = pickFrom({ objects: 'few' }, source(entries(row({ id: 'basket', category: 'basket', sizeInches: { w: 12, h: 16, d: 4 } }), row({ id: 'huge', category: 'plate', sizeInches: { w: 30, h: 30, d: 1 } }))));
    expect(pieces).toHaveLength(2);
    const real = pieces.find((p) => entryOf(p) === 'basket');
    const generic = pieces.find((p) => entryOf(p) === undefined);
    expect(placeOf(real!).w).toBe(256);
    expect(placeOf(generic!).w).toBe(128);
    // Nothing fits anywhere: every object is generic, in a small place.
    const none = pickFrom({ objects: 'some' }, source(entries(row({ id: 'huge', category: 'plate', sizeInches: { w: 30, h: 30, d: 1 } }))));
    expect(none).toHaveLength(5);
    for (const p of none) expect([entryOf(p), placeOf(p).w]).toEqual([undefined, 128]);
  });

  it('the same inputs give the same pieces; another seed may give others', () => {
    const list = entries(...Array.from({ length: 6 }, (_, k) => row({ id: `mirror-${k}` })), ...Array.from({ length: 6 }, (_, k) => row({ id: `plate-${k}`, category: 'plate', sizeInches: { w: 7, h: 9, d: 1 } })));
    const at = (seed: number) => pickFrom({ mirrors: 'some', objects: 'some' }, source(list), seed);
    expect(at(3)).toEqual(at(3));
    const ids = (seed: number) => at(seed).map((p) => `${p.additionId}:${entryOf(p) ?? '-'}`).join();
    expect(new Set(Array.from({ length: 6 }, (_, seed) => ids(seed))).size).toBeGreaterThan(1);
  });

  it('with no catalogue entries, or none of a kind, the pieces are those without a catalogue', () => {
    const amounts: Partial<OtherAmounts> = { canvases: 'some', mirrors: 'few', objects: 'some' };
    for (const seed of [0, 1, 4]) {
      expect(pickFrom(amounts, source([]), seed)).toEqual(pick(amounts, seed));
      // Only mirrors in the catalogue: the objects are where and what they were.
      const mirrorsOnly = pickFrom(amounts, source(entries(row({ id: 'm', sizeInches: { w: 30, h: 30, d: 1 } }))), seed);
      expect(mirrorsOnly).toEqual(pick(amounts, seed));
    }
  });
});
