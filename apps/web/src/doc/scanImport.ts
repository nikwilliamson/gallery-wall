/**
 * Frames measured by the Frame Scanner phone app, brought into the open wall. The phone
 * exports one JSON file of sizes in inches (`format: "salon-scan"`); this reads it and
 * makes a piece for each frame, marked as owned and set down in free spots on the wall
 * the way pieces clicked in the library are. Pure.
 *
 * The scan knows a frame's outer size and the opening inside it. It does not know whether
 * the strip between them is moulding alone or moulding and mat, nor how wide the moulding
 * is under a mat. The person can say both on the phone. Where they did not, a narrow strip
 * is read as moulding with no mat and a wide one as the default moulding with a mat making
 * up the rest. Both can be changed on the piece.
 */
import { inchesRounded, type Sx } from '@salon/geometry';
import { z } from 'zod';
import { photoSchema } from './schema';
import { createFrame, createTv } from './defaults';
import { finishColor } from './frameCatalog';
import { matForOpening, sizePresetFor } from './framing';
import { newItemId, type IdGenerator } from './ids';
import { defaultItemRect, nextItemLabel } from './items';
import { MAX_ITEMS, MAX_LABEL_LENGTH, MAX_LENGTH } from './limits';
import type { GalleryItem, WallDoc } from './types';

export const SCAN_FORMAT = 'salon-scan';
export const SCAN_VERSION = 1;

/** A strip up to this wide between the outer edge and the opening is moulding with no mat: 1 3/4". */
export const WIDEST_BARE_MOULDING: Sx = inchesRounded(1.75);

const MAX_INCHES = MAX_LENGTH / 16;
const length = z.number().positive().max(MAX_INCHES);
const size = z.object({ w: length, h: length });

const scannedFrame = z.object({
  label: z.string().max(MAX_LABEL_LENGTH).optional(),
  kind: z.enum(['frame', 'tv']).optional(),
  outer: size,
  opening: size.nullable().optional(),
  /** Whether there is a mat, as the person said on the phone. Absent: not asked, so it is guessed. */
  matted: z.boolean().optional(),
  /** The moulding's width, as the person typed it. */
  moulding: length.optional(),
  /** A colour photo of what is in the opening, as a JPEG data URL. */
  photo: photoSchema.optional(),
  /** The frame's finish: a matched listing's ("Soft Black"), or the colour the camera saw ("wood"). */
  finish: z.string().max(MAX_LABEL_LENGTH).optional(),
  /** How far the front stands off the wall. */
  depth: z.number().positive().max(MAX_INCHES).nullable().optional(),
});

const scanFile = z.object({
  format: z.literal(SCAN_FORMAT),
  version: z.number().int().min(1),
  frames: z.array(scannedFrame).min(1).max(MAX_ITEMS),
});

export type ScannedFrame = z.infer<typeof scannedFrame>;

export type ScanResult = { readonly ok: true; readonly frames: readonly ScannedFrame[] } | { readonly ok: false; readonly errors: readonly string[] };

/** True for anything that says it is a scan file, well formed or not: it is then never tried as a wall. */
export function isScanFile(raw: unknown): boolean {
  return typeof raw === 'object' && raw !== null && (raw as { format?: unknown }).format === SCAN_FORMAT;
}

export function readScan(raw: unknown): ScanResult {
  if (isScanFile(raw)) {
    const version = (raw as { version?: unknown }).version;
    if (typeof version === 'number' && version > SCAN_VERSION) {
      return { ok: false, errors: [`This file was made by a newer Frame Scanner (version ${version}; this version of Salon reads up to ${SCAN_VERSION}).`] };
    }
  }
  const parsed = scanFile.safeParse(raw);
  if (parsed.success) return { ok: true, frames: parsed.data.frames };
  return { ok: false, errors: parsed.error.issues.map((issue) => `${issue.path.join('.') || 'file'}: ${issue.message}`) };
}

function pieceFor(doc: WallDoc, scanned: ScannedFrame, newId: IdGenerator | undefined): GalleryItem {
  const w = inchesRounded(scanned.outer.w);
  const h = inchesRounded(scanned.outer.h);
  const box = defaultItemRect(doc, w, h);
  const kind = scanned.kind ?? 'frame';
  const label = scanned.label?.trim() || nextItemLabel(doc, kind);
  const shared = { id: newItemId(newId), label, owned: true, ...(scanned.depth == null ? {} : { depth: inchesRounded(scanned.depth) }) };
  if (kind === 'tv') return createTv(box, shared);

  // A finish Salon knows a colour for is drawn in it; any other leaves the default.
  const colour = scanned.finish === undefined ? null : finishColor(scanned.finish);
  const plain = createFrame(box, { ...shared, sizePreset: sizePresetFor(w, h), ...(colour?.known ? { frameColor: colour.hex } : {}) });
  if (scanned.opening == null) return plain;
  // The photo is of the opening, so it goes with one.
  const frame = scanned.photo === undefined ? plain : { ...plain, photo: scanned.photo };
  const opening = { w: inchesRounded(scanned.opening.w), h: inchesRounded(scanned.opening.h) };
  const strip = Math.floor(Math.min(w - opening.w, h - opening.h) / 2);
  // An opening as big as the frame, or bigger, is a bad reading: the outer size stands alone.
  if (strip <= 0) return plain;
  const matted = scanned.matted ?? strip > WIDEST_BARE_MOULDING;
  const typed = scanned.moulding === undefined ? frame.frameWidth : Math.max(1, inchesRounded(scanned.moulding));
  const frameWidth = (matted ? Math.min(typed, strip) : strip) as Sx;
  return { ...frame, frameWidth, mat: matForOpening({ w, h }, frameWidth, opening) };
}

/**
 * A piece for each scanned frame, in the file's order. Each is placed with the ones before
 * it already on the wall, so they tile outward from the middle and none starts on another.
 */
export function scannedPieces(doc: WallDoc, frames: readonly ScannedFrame[], newId?: IdGenerator): GalleryItem[] {
  let working = doc;
  const pieces: GalleryItem[] = [];
  for (const scanned of frames) {
    const piece = pieceFor(working, scanned, newId);
    pieces.push(piece);
    working = { ...working, items: { ...working.items, [piece.id]: piece }, itemOrder: [...working.itemOrder, piece.id] };
  }
  return pieces;
}

/** True when the frame's moulding width is a guess: it has a mat, or may have, and no width was typed. */
export function mouldingGuessed(scanned: ScannedFrame): boolean {
  if ((scanned.kind ?? 'frame') !== 'frame' || scanned.opening == null || scanned.moulding !== undefined) return false;
  if (scanned.matted !== undefined) return scanned.matted;
  return true;
}
