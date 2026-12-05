import { inches, rect, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { buildCatalog, type CatalogEntry } from './catalog';
import { createEmptyDoc } from './defaults';
import { inventoryRows } from './inventory';
import { inventory } from './inventoryData';
import { FRAME_SIZES, frameOpening } from './framing';
import {
  CANVAS_PIECES,
  createPiece,
  FRAME_PIECES,
  LIBRARY_PIECES,
  libraryPiece,
  MIRROR_PIECES,
  pieceName,
  pieceSize,
  pieceOutline,
  productPiece,
  wallObjectPiece,
  TV_PIECES,
  type LibraryPiece,
} from './library';
import { parseDoc } from './schema';
import { buildWallObjects } from './wallObjects';
import type { WallObjectInventory } from '../../../../items/types';

const piece = (id: string): LibraryPiece => {
  const found = libraryPiece(id);
  if (found === null) throw new Error(`no piece ${id}`);
  return found;
};
const at = { x: inches(10), y: inches(20) };

describe('library pieces', () => {
  it('offers every standard size as a frame and as a canvas, and three mirrors', () => {
    expect(FRAME_PIECES.map((p) => p.sizeId)).toEqual(FRAME_SIZES.map((s) => s.id));
    expect(CANVAS_PIECES.map((p) => p.id)).toEqual(FRAME_SIZES.map((s) => `canvas:${s.id}`));
    expect(MIRROR_PIECES.map((p) => [p.shape, p.w, p.h])).toEqual([
      ['rect', inches(24), inches(36)],
      ['round', inches(24), inches(24)],
      ['oval', inches(20), inches(30)],
    ]);
    expect(new Set(LIBRARY_PIECES.map((p) => p.id)).size).toBe(LIBRARY_PIECES.length);
    expect(libraryPiece('frame:nope')).toBeNull();
  });

  it('turns sizes and names with the orientation', () => {
    expect(pieceSize(piece('frame:16x20'), 'landscape')).toEqual({ w: inches(20), h: inches(16) });
    expect(pieceName(piece('frame:16x20'), 'landscape')).toBe('20 × 16');
    expect(pieceName(piece('frame:16x20'), 'portrait')).toBe('16 × 20');
    expect(pieceName(piece('frame:a4'), 'landscape')).toBe('A4');
    expect(pieceName(piece('mirror:oval'), 'landscape')).toBe('Oval');
    expect(pieceSize(piece('mirror:oval'), 'landscape')).toEqual({ w: inches(30), h: inches(20) });
  });
});

describe('createPiece', () => {
  it('makes a frame at the corner, with its preset, a numbered label and the common mat', () => {
    const frame = createPiece(createEmptyDoc(), piece('frame:16x20'), 'portrait', at);
    expect(frame).toMatchObject({
      type: 'frame',
      rect: rect(inches(10), inches(20), inches(16), inches(20)),
      sizePreset: '16x20',
      label: 'Frame 1',
      frameWidth: inches(1),
      mat: { color: 'bright-white', top: inches(2), side: inches(1.5), bottom: inches(2) },
      hangPoints: [],
    });
    expect(frame.type === 'frame' && frameOpening(frame)).toEqual({ w: inches(11), h: inches(14) });
  });

  it('turns the mat with a landscape frame', () => {
    const frame = createPiece(createEmptyDoc(), piece('frame:16x20'), 'landscape', at);
    expect(frame.rect).toEqual(rect(inches(10), inches(20), inches(20), inches(16)));
    expect(frame.type === 'frame' && frameOpening(frame)).toEqual({ w: inches(14), h: inches(11) });
  });

  it('leaves the mat off where the common opening does not fit, or there is none', () => {
    expect(createPiece(createEmptyDoc(), piece('frame:6x8'), 'portrait', at)).toMatchObject({ mat: null, sizePreset: '6x8' });
  });

  it('makes canvases and mirrors of the right shape', () => {
    expect(createPiece(createEmptyDoc(), piece('canvas:12x16'), 'portrait', at)).toMatchObject({
      type: 'canvas',
      label: 'Canvas 1',
      floater: null,
      rect: { w: inches(12), h: inches(16) },
    });
    expect(createPiece(createEmptyDoc(), piece('mirror:round'), 'landscape', at)).toMatchObject({
      type: 'mirror',
      shape: 'round',
      label: 'Mirror 1',
      rect: { w: inches(24), h: inches(24) },
    });
  });

  it('gives every piece, both ways up, a frame with an opening and a doc the schema accepts', () => {
    for (const orientation of ['portrait', 'landscape'] as const) {
      const doc = createEmptyDoc();
      for (const p of LIBRARY_PIECES) {
        const item = createPiece(doc, p, orientation, at);
        doc.items[item.id] = item;
        doc.itemOrder.push(item.id);
        if (item.type === 'frame') expect(frameOpening(item)).not.toBeNull();
      }
      expect(parseDoc(doc)).toMatchObject({ ok: true });
      expect(new Set(Object.values(doc.items).map((i) => i.label)).size).toBe(LIBRARY_PIECES.length);
    }
  });
});

describe('TV pieces', () => {
  it('offers one TV per preset, at its outer size with a 1/2" bezel', () => {
    expect(TV_PIECES.map((p) => [p.id, p.name, p.w, p.h])).toEqual([
      ['tv:43', '43"', 616, 353],
      ['tv:50', '50"', 713, 408],
      ['tv:55', '55"', 783, 447],
      ['tv:65', '65"', 922, 526],
      ['tv:75', '75"', 1062, 604],
      ['tv:85', '85"', 1201, 683],
    ]);
    expect(LIBRARY_PIECES).toEqual(expect.arrayContaining([...TV_PIECES]));
  });

  it('is landscape whichever way the library is turned', () => {
    const tv = piece('tv:65');
    expect(pieceSize(tv, 'portrait')).toEqual({ w: 922, h: 526 });
    expect(pieceSize(tv, 'landscape')).toEqual({ w: 922, h: 526 });
    expect(pieceName(tv, 'landscape')).toBe('65"');
  });

  it('makes an unlocked, flat-mounted TV numbered like any other piece', () => {
    const doc = createEmptyDoc();
    const first = createPiece(doc, piece('tv:65'), 'portrait', at);
    expect(first).toMatchObject({
      type: 'tv',
      label: 'TV 1',
      rect: rect(at.x, at.y, 922, 526),
      rotation: 0,
      diagonalInches: 65,
      bezel: 8,
      mount: 'flat',
      utility: null,
      locked: false,
      mountFixed: false,
      hangPoints: [],
    });
    doc.items[first.id] = first;
    doc.itemOrder.push(first.id);
    expect(createPiece(doc, piece('tv:43'), 'landscape', at)).toMatchObject({ label: 'TV 2', diagonalInches: 43 });
    expect(parseDoc(doc)).toMatchObject({ ok: true });
  });
});

describe('product pieces', () => {
  const catalog = buildCatalog(inventoryRows(inventory));
  const entry = (id: string): CatalogEntry => {
    const found = catalog.byId.get(id);
    if (found === undefined) throw new Error(`no catalogue entry ${id}`);
    return found;
  };
  const abel8x10 = entry('cb2|abel black picture frame|black|8x10');
  const doc = createEmptyDoc();

  it('a product piece makes that product, turned with the library', () => {
    const item = createPiece(doc, productPiece(abel8x10), 'landscape', { x: sx(0), y: sx(0) });
    expect([item.rect.w, item.rect.h]).toEqual([176, 144]);
    expect(item.type === 'frame' && item.productRef?.id).toBe(abel8x10.id);
    expect(productPiece(abel8x10).id).toBe('product:cb2|abel black picture frame|black|8x10');
    // Drawn as the catalogue draws it: its moulding, colour and mat (turned with it).
    expect(item).toMatchObject({ type: 'frame', frameColor: abel8x10.item.frameColor, frameWidth: abel8x10.item.frameWidth, label: 'Frame 1' });
    const portrait = createPiece(doc, productPiece(abel8x10), 'portrait', at);
    expect(portrait.rect).toEqual(rect(at.x, at.y, 144, 176));
    expect(portrait.type === 'frame' && portrait.mat).toEqual(abel8x10.item.mat);
  });

  it('is named by its size label, labelled with its product, and portrait whichever way it is listed', () => {
    expect(productPiece(abel8x10)).toMatchObject({
      kind: 'frame',
      name: '8x10',
      label: 'Abel Black Picture Frame, 8x10',
      w: 144,
      h: 176,
      sizeId: null,
      shape: null,
      product: abel8x10,
    });
    const listedLandscape = catalog.entries.find((e) => e.item.rect.w > e.item.rect.h);
    if (listedLandscape === undefined) throw new Error('no frame listed landscape');
    const p = productPiece(listedLandscape);
    expect([p.w, p.h]).toEqual([listedLandscape.item.rect.h, listedLandscape.item.rect.w]);
    expect(pieceSize(p, 'landscape')).toEqual({ w: listedLandscape.item.rect.w, h: listedLandscape.item.rect.h });
  });

  it('a size of one finish of a row that lists several makes that finish: its colour and its name on the frame', () => {
    const walnut = entry('pottery barn|wood gallery frames|dark walnut|9x11');
    const natural = entry('pottery barn|wood gallery frames|natural|9x11');
    const frame = createPiece(doc, productPiece(walnut), 'portrait', at);
    expect(frame.type === 'frame' && [frame.frameColor, frame.productRef?.finish, frame.productRef?.id]).toEqual([
      '#5c3d2a',
      'Dark Walnut',
      'pottery barn|wood gallery frames|dark walnut|9x11',
    ]);
    const other = createPiece(doc, productPiece(natural), 'portrait', at);
    expect(other.type === 'frame' && [other.frameColor, other.productRef?.finish]).toEqual(['#c8a36e', 'Natural']);
  });

  it('gives every entry, both ways up, a frame the schema accepts', () => {
    // A wall holds up to 500 pieces, so the catalogue goes up a few hundred at a time.
    for (const orientation of ['portrait', 'landscape'] as const) {
      for (let from = 0; from < catalog.entries.length; from += 300) {
        const wall = createEmptyDoc();
        for (const e of catalog.entries.slice(from, from + 300)) {
          const item = createPiece(wall, productPiece(e), orientation, at);
          wall.items[item.id] = item;
          wall.itemOrder.push(item.id);
        }
        expect(parseDoc(wall)).toMatchObject({ ok: true });
      }
    }
  });
});

describe('wall-object pieces', () => {
  const inventory: WallObjectInventory = {
    version: 2,
    units: 'inches',
    notes: '',
    categories: ['mirror'],
    items: [
      { id: 'm-sun', name: 'Sun mirror', category: 'mirror', shape: 'radial', sizeInches: { w: 30, h: 30, d: 1 }, placement: 'wall', colorFamilies: ['Gold'], signature: [], worksWith: [], innerDiameterInches: 10 },
    ],
  };
  const entry = buildWallObjects(inventory).entries[0]!;

  it('makes an object that carries its catalogue reference', () => {
    const lp = wallObjectPiece(entry);
    expect(lp.id).toBe('catalogue:m-sun');
    const item = createPiece(createEmptyDoc(), lp, 'landscape', at);
    expect(item).toMatchObject({ type: 'object', shape: 'radial', label: 'Sun mirror', colorFamily: 'Gold', catalogRef: { id: 'm-sun', category: 'mirror', name: 'Sun mirror', coreRatio: 1 / 3 } });
    expect(item.rect.w).toBe(inches(30));
  });

  it('draws the new shapes as their outline', () => {
    const outline = (objectShape: NonNullable<LibraryPiece['objectShape']>) => pieceOutline({ ...wallObjectPiece(entry), objectShape });
    expect(outline('circle')).toBe('round');
    expect(outline('radial')).toBe('oval');
    expect(outline('freeform')).toBe('oval');
    expect(outline('ellipse')).toBe('oval');
    expect(outline('arch')).toBe('rect');
    expect(outline('capsule')).toBe('rect');
  });
});
