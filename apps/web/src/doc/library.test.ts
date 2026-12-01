import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc } from './defaults';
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
  type LibraryPiece,
} from './library';
import { parseDoc } from './schema';

const piece = (id: string): LibraryPiece => {
  const found = libraryPiece(id);
  if (found === null) throw new Error(`no piece ${id}`);
  return found;
};
const at = { x: inches(10), y: inches(20) };

describe('library pieces', () => {
  it('offers every standard frame size, three canvases and three mirrors', () => {
    expect(FRAME_PIECES.map((p) => p.sizeId)).toEqual(FRAME_SIZES.map((s) => s.id));
    expect(CANVAS_PIECES.map((p) => p.id)).toEqual(['canvas:12x16', 'canvas:16x20', 'canvas:24x36']);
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
    expect(createPiece(createEmptyDoc(), piece('frame:5x7'), 'portrait', at)).toMatchObject({ mat: null, sizePreset: '5x7' });
    expect(createPiece(createEmptyDoc(), piece('frame:a5'), 'portrait', at)).toMatchObject({ mat: null });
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
