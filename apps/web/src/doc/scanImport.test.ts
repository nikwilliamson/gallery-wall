import { inches } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc } from './defaults';
import { finishColor } from './frameCatalog';
import { frameOpening } from './framing';
import { sequentialIds } from './ids';
import { parseDoc } from './schema';
import { isScanFile, mouldingGuessed, readScan, scannedPieces, SCAN_FORMAT } from './scanImport';
import type { FrameItem, WallDoc } from './types';

const file = (frames: unknown[], extra: object = {}): unknown => ({ format: SCAN_FORMAT, version: 1, frames, ...extra });
const black = { label: 'Black', outer: { w: 18.26, h: 14.37 }, opening: { w: 9.52, h: 7.49 }, depth: 0.8 };
const silver = { label: 'Silver', outer: { w: 16.13, h: 20.09 }, opening: { w: 14.56, h: 18.56 } };

function withPieces(doc: WallDoc, frames: unknown[]): WallDoc {
  const read = readScan(file(frames));
  if (!read.ok) throw new Error(read.errors.join('; '));
  const pieces = scannedPieces(doc, read.frames, sequentialIds('scan'));
  return { ...doc, items: { ...doc.items, ...Object.fromEntries(pieces.map((p) => [p.id, p])) }, itemOrder: [...doc.itemOrder, ...pieces.map((p) => p.id)] };
}

describe('reading a scan file', () => {
  it('knows a scan file from a wall', () => {
    expect(isScanFile(file([black]))).toBe(true);
    expect(isScanFile(createEmptyDoc())).toBe(false);
    expect(isScanFile(null)).toBe(false);
  });

  it('accepts frames with and without an opening, a label or a depth', () => {
    expect(readScan(file([black, silver, { outer: { w: 10, h: 8 } }]))).toMatchObject({ ok: true });
  });

  it('refuses an empty file, a bad size and a newer version, saying why', () => {
    expect(readScan(file([]))).toMatchObject({ ok: false });
    const bad = readScan(file([{ outer: { w: -1, h: 8 } }]));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors[0]).toContain('frames.0.outer.w');
    const newer = readScan(file([black], { version: 2 }));
    expect(newer.ok).toBe(false);
    if (!newer.ok) expect(newer.errors[0]).toContain('newer Frame Scanner');
  });
});

describe('pieces from scanned frames', () => {
  it('makes owned frames at the scanned size, to the sixteenth, that the schema accepts', () => {
    const doc = withPieces(createEmptyDoc(), [black, silver]);
    expect(parseDoc(JSON.parse(JSON.stringify(doc)))).toMatchObject({ ok: true });
    const [a, b] = Object.values(doc.items) as FrameItem[];
    expect(a).toMatchObject({ type: 'frame', label: 'Black', owned: true, depth: 13 });
    expect([a!.rect.w, a!.rect.h]).toEqual([292, 230]);
    expect([b!.rect.w, b!.rect.h]).toEqual([258, 321]);
  });

  it('reads a wide strip as the default moulding and a mat that leaves the scanned opening', () => {
    const [a] = Object.values(withPieces(createEmptyDoc(), [black]).items) as FrameItem[];
    expect(a!.frameWidth).toBe(inches(1));
    expect(a!.mat).not.toBeNull();
    expect(frameOpening(a!)).toEqual({ w: 152, h: 120 });
  });

  it('reads a narrow strip as moulding with no mat', () => {
    const [b] = Object.values(withPieces(createEmptyDoc(), [silver]).items) as FrameItem[];
    expect(b!.frameWidth).toBe(12);
    // The strip is 12 1/2 sixteenths across: the odd sixteenth goes to the opening.
    expect(frameOpening(b!)).toEqual({ w: 234, h: 297 });
  });

  it('uses what the person said on the phone: a mat or none, and the moulding width', () => {
    const [typed] = Object.values(withPieces(createEmptyDoc(), [{ ...black, matted: true, moulding: 0.375 }]).items) as FrameItem[];
    expect(typed!.frameWidth).toBe(6);
    expect(frameOpening(typed!)).toEqual({ w: 152, h: 120 });
    // A narrow strip the person says is matted keeps a mat; a wide one they say is bare is all moulding.
    const [thin] = Object.values(withPieces(createEmptyDoc(), [{ ...silver, matted: true, moulding: 0.25 }]).items) as FrameItem[];
    expect(thin!.frameWidth).toBe(4);
    expect(thin!.mat).not.toBeNull();
    const [wide] = Object.values(withPieces(createEmptyDoc(), [{ ...black, matted: false }]).items) as FrameItem[];
    expect(wide!.frameWidth).toBe(55);
    // A typed width wider than the strip is held to the strip.
    const [over] = Object.values(withPieces(createEmptyDoc(), [{ ...silver, matted: true, moulding: 3 }]).items) as FrameItem[];
    expect(over!.frameWidth).toBe(12);
  });

  it('carries a photo onto a frame with an opening, and refuses one that is not a picture held in the file', () => {
    const photo = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    const doc = withPieces(createEmptyDoc(), [{ ...black, photo }, { outer: { w: 10, h: 8 }, photo }]);
    expect(parseDoc(JSON.parse(JSON.stringify(doc)))).toMatchObject({ ok: true });
    const [withOpening, bare] = Object.values(doc.items) as FrameItem[];
    expect(withOpening!.photo).toBe(photo);
    expect(bare!.photo).toBeUndefined();
    for (const bad of ['https://example.com/a.jpg', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:text/html;base64,PGI+']) {
      expect(readScan(file([{ ...black, photo: bad }]))).toMatchObject({ ok: false });
    }
  });

  it('draws the frame in its finish when Salon knows a colour for it', () => {
    const pieces = Object.values(withPieces(createEmptyDoc(), [{ ...black, finish: 'silver' }, { ...black, finish: 'Polished Brass' }, { ...black, finish: 'tartan' }, black]).items) as FrameItem[];
    expect(pieces[0]!.frameColor).toBe(finishColor('silver').hex);
    expect(pieces[1]!.frameColor).toBe(finishColor('Polished Brass').hex);
    expect(pieces[2]!.frameColor).toBe('black');
    expect(pieces[3]!.frameColor).toBe('black');
    expect(parseDoc(JSON.parse(JSON.stringify(withPieces(createEmptyDoc(), [{ ...black, finish: 'wood' }])))).ok).toBe(true);
  });

  it('says which mouldings were guessed', () => {
    expect(mouldingGuessed(black)).toBe(true);
    expect(mouldingGuessed({ ...black, matted: true })).toBe(true);
    expect(mouldingGuessed({ ...black, matted: true, moulding: 0.375 })).toBe(false);
    expect(mouldingGuessed({ ...silver, matted: false })).toBe(false);
    expect(mouldingGuessed({ outer: { w: 10, h: 8 } })).toBe(false);
    expect(mouldingGuessed({ kind: 'tv', outer: { w: 48, h: 28 } })).toBe(false);
  });

  it('ignores an opening that does not fit inside the frame', () => {
    const [c] = Object.values(withPieces(createEmptyDoc(), [{ outer: { w: 10, h: 8 }, opening: { w: 12, h: 9 } }]).items) as FrameItem[];
    expect(c!.mat).toBeNull();
    expect(c!.frameWidth).toBe(inches(1));
  });

  it('numbers frames that have no label, makes a TV a TV, and sets no two pieces on each other', () => {
    const doc = withPieces(createEmptyDoc(), [{ outer: { w: 10, h: 8 } }, { outer: { w: 10, h: 8 } }, { kind: 'tv', outer: { w: 48, h: 28 } }]);
    const pieces = Object.values(doc.items);
    expect(pieces.map((p) => p.label)).toEqual(['Frame 1', 'Frame 2', 'TV 1']);
    expect(pieces[2]!.type).toBe('tv');
    for (const p of pieces) for (const q of pieces) {
      if (p === q) continue;
      const apart = p.rect.x + p.rect.w <= q.rect.x || q.rect.x + q.rect.w <= p.rect.x || p.rect.y + p.rect.h <= q.rect.y || q.rect.y + q.rect.h <= p.rect.y;
      expect(apart).toBe(true);
    }
  });
});
