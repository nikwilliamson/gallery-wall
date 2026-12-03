/**
 * The frame picker of onboarding's second step ("Choose your frames"): how many of each
 * library piece, which way up each frame size hangs, any custom sizes, and the retailers' real
 * frames chosen from the catalogue (by id, each with its own way up). This is its
 * state and every rule about it: quantities, the total and its cap, and the items a filled-in
 * picker turns into. Pure TS; the panel only draws it.
 */
import { rect } from '@salon/geometry';
import type { Catalog, CatalogEntry } from './catalog';
import { createFrame } from './defaults';
import { defaultMat, oriented, sizePresetFor, type Orientation } from './framing';
import { defaultItemRect, nextItemLabel } from './items';
import {
  CANVAS_PIECES,
  createPiece,
  FRAME_PIECES,
  MIRROR_PIECES,
  OBJECT_PIECES,
  pieceSize,
  SHELF_PIECES,
  TV_PIECES,
  type LibraryPiece,
} from './library';
import { productFrameItem } from './product';
import type { GalleryItem, Sx, WallDoc } from './types';

/** The most of one row: the stepper stops here. */
export const PICKER_MAX_QUANTITY = 20;
/** The most pieces one "Add to wall" makes. */
export const PICKER_MAX_PIECES = 60;

export interface PickerSection {
  readonly id: 'frames' | 'canvases' | 'mirrors' | 'tvs' | 'shelves' | 'objects';
  readonly title: string;
  /** What one of its pieces is called, after its name: `8 × 10 frame`, `Round mirror`. */
  readonly noun: string;
  readonly pieces: readonly LibraryPiece[];
  /** Folded away under "More pieces" until asked for. */
  readonly more: boolean;
  /** Whether each row has a portrait/landscape toggle: the frame sizes do. */
  readonly turnable: boolean;
}

/** The picker's rows, grouped as the library groups them: frames first, the rest under "More pieces". */
export const PICKER_SECTIONS: readonly PickerSection[] = [
  { id: 'frames', noun: 'frame', title: 'Frames', pieces: FRAME_PIECES, more: false, turnable: true },
  { id: 'canvases', noun: 'canvas', title: 'Canvases', pieces: CANVAS_PIECES, more: true, turnable: false },
  { id: 'mirrors', noun: 'mirror', title: 'Mirrors', pieces: MIRROR_PIECES, more: true, turnable: false },
  { id: 'tvs', noun: 'TV', title: 'TV', pieces: TV_PIECES, more: true, turnable: false },
  { id: 'shelves', noun: 'shelf', title: 'Shelves', pieces: SHELF_PIECES, more: true, turnable: false },
  { id: 'objects', noun: 'object', title: 'Objects', pieces: OBJECT_PIECES, more: true, turnable: false },
];

/** A frame of a size the library does not list. */
export interface CustomRow {
  /** Stable for the row's life: `custom-1`, `custom-2`… */
  readonly key: string;
  readonly w: Sx;
  readonly h: Sx;
  readonly quantity: number;
}

export interface PickerState {
  /** How many of each library piece, by piece id. A piece with no entry is none. */
  readonly quantities: Readonly<Record<string, number>>;
  /** Which way up a frame size hangs, by piece id. No entry is portrait. */
  readonly orientations: Readonly<Record<string, Orientation>>;
  /** How many of each real frame, by catalogue id, in the order they were first chosen. A product with no entry is none. A real frame's way up is in `orientations` under `productRowKey`. */
  readonly products: Readonly<Record<string, number>>;
  readonly custom: readonly CustomRow[];
  /** Counts the custom rows ever added, for their keys. */
  readonly customSerial: number;
}

export const EMPTY_PICKER: PickerState = { quantities: {}, orientations: {}, products: {}, custom: [], customSerial: 0 };

/** A quantity held to a whole number from 0 to `PICKER_MAX_QUANTITY`. Anything that is not a number is 0. */
export function clampQuantity(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(PICKER_MAX_QUANTITY, Math.trunc(n)));
}

/** What was typed into a quantity box, as a quantity: digits only, held to the range. Null for anything else. */
export function parseQuantity(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return 0;
  return /^\d+$/.test(trimmed) ? clampQuantity(Number(trimmed)) : null;
}

export function quantityOf(picker: PickerState, pieceId: string): number {
  return picker.quantities[pieceId] ?? 0;
}

export function orientationOfRow(picker: PickerState, pieceId: string): Orientation {
  return picker.orientations[pieceId] ?? 'portrait';
}

export function setQuantity(picker: PickerState, pieceId: string, quantity: number): PickerState {
  const next = clampQuantity(quantity);
  if (next === quantityOf(picker, pieceId)) return picker;
  const quantities = { ...picker.quantities };
  if (next === 0) delete quantities[pieceId];
  else quantities[pieceId] = next;
  return { ...picker, quantities };
}

/** Where a real frame's way up is kept among the picker's `orientations`. */
export const productRowKey = (id: string): string => `product:${id}`;

export function productQuantityOf(picker: PickerState, id: string): number {
  return picker.products[id] ?? 0;
}

/** Sets how many of a catalogue entry. None removes it, and the way up it was turned to with it. */
export function setProductQuantity(picker: PickerState, id: string, quantity: number): PickerState {
  const next = clampQuantity(quantity);
  if (next === productQuantityOf(picker, id)) return picker;
  if (next > 0) return { ...picker, products: { ...picker.products, [id]: next } };
  const products = { ...picker.products };
  delete products[id];
  return { ...setOrientation(picker, productRowKey(id), 'portrait'), products };
}

export function setOrientation(picker: PickerState, pieceId: string, orientation: Orientation): PickerState {
  if (orientation === orientationOfRow(picker, pieceId)) return picker;
  const orientations = { ...picker.orientations };
  if (orientation === 'portrait') delete orientations[pieceId];
  else orientations[pieceId] = orientation;
  return { ...picker, orientations };
}

/** Adds a custom frame size. A size that is not above zero each way adds nothing. */
export function addCustomRow(picker: PickerState, w: Sx, h: Sx, quantity = 1): PickerState {
  if (!(w > 0) || !(h > 0)) return picker;
  const customSerial = picker.customSerial + 1;
  const row: CustomRow = { key: `custom-${customSerial}`, w, h, quantity: Math.max(1, clampQuantity(quantity)) };
  return { ...picker, custom: [...picker.custom, row], customSerial };
}

export function setCustomQuantity(picker: PickerState, key: string, quantity: number): PickerState {
  const next = clampQuantity(quantity);
  return { ...picker, custom: picker.custom.map((row) => (row.key === key ? { ...row, quantity: next } : row)) };
}

export function removeCustomRow(picker: PickerState, key: string): PickerState {
  return { ...picker, custom: picker.custom.filter((row) => row.key !== key) };
}

/** How many pieces the picker stands for. */
export function pickerTotal(picker: PickerState): number {
  let total = 0;
  for (const quantity of Object.values(picker.quantities)) total += quantity;
  for (const quantity of Object.values(picker.products)) total += quantity;
  for (const row of picker.custom) total += row.quantity;
  return total;
}

/** `14 pieces`, `1 piece`, `No pieces yet`. */
export function describeTotal(total: number): string {
  if (total === 0) return 'No pieces yet';
  return `${total} ${total === 1 ? 'piece' : 'pieces'}`;
}

/** Why the picker cannot be added as it stands, as a sentence for the user; null when it can. */
export function pickerProblem(picker: PickerState): string | null {
  const total = pickerTotal(picker);
  if (total <= PICKER_MAX_PIECES) return null;
  return `That is ${total} pieces. Up to ${PICKER_MAX_PIECES} can be added at once: take ${total - PICKER_MAX_PIECES} off, and add the rest from the library afterwards.`;
}

/** One kind of piece the picker asks for, and how many. */
export type PickedEntry =
  | { readonly kind: 'library'; readonly piece: LibraryPiece; readonly orientation: Orientation; readonly quantity: number }
  | { readonly kind: 'product'; readonly entry: CatalogEntry; readonly orientation: Orientation; readonly quantity: number }
  | { readonly kind: 'custom'; readonly w: Sx; readonly h: Sx; readonly quantity: number };

/**
 * What the picker asks for, in the order the rows are listed: each section's pieces, the real
 * frames chosen right after the frame sizes, then the custom sizes. Rows at zero are left out,
 * and so is a real frame the catalogue does not have (or has not loaded yet: with no `catalog`
 * there are none).
 */
export function pickedEntries(picker: PickerState, catalog: Catalog | null = null): PickedEntry[] {
  const out: PickedEntry[] = [];
  for (const section of PICKER_SECTIONS) {
    for (const piece of section.pieces) {
      const quantity = quantityOf(picker, piece.id);
      if (quantity > 0) out.push({ kind: 'library', piece, orientation: section.turnable ? orientationOfRow(picker, piece.id) : 'portrait', quantity });
    }
    if (section.id !== 'frames' || catalog === null) continue;
    for (const [id, quantity] of Object.entries(picker.products)) {
      const entry = catalog.byId.get(id);
      if (entry !== undefined && quantity > 0) out.push({ kind: 'product', entry, orientation: orientationOfRow(picker, productRowKey(id)), quantity });
    }
  }
  for (const row of picker.custom) {
    if (row.quantity > 0) out.push({ kind: 'custom', w: row.w, h: row.h, quantity: row.quantity });
  }
  return out;
}

/**
 * The items a filled-in picker adds to `doc`, in row order. Each goes where a click on the
 * library would put it (`defaultItemRect`: on the centerline, clear of wall features where
 * it can be, and the minimum gap from every piece), worked out one after another, so each
 * sees the ones before it and they tile outward from the middle while the wall has room. Labels are numbered on from the doc's.
 * A real frame is the catalogue's frame in its way up, carrying its product (`productFrameItem`). A custom size is a frame, matted like any frame of no standard size. Nothing is made
 * when the picker is over the cap (`pickerProblem`).
 */
export function createPickedItems(doc: WallDoc, picker: PickerState, catalog: Catalog | null = null): GalleryItem[] {
  if (pickerProblem(picker) !== null) return [];
  const out: GalleryItem[] = [];
  let working = doc;
  const add = (item: GalleryItem): void => {
    out.push(item);
    working = { ...working, items: { ...working.items, [item.id]: item }, itemOrder: [...working.itemOrder, item.id] };
  };
  for (const entry of pickedEntries(picker, catalog)) {
    for (let i = 0; i < entry.quantity; i++) {
      if (entry.kind === 'library') {
        const size = pieceSize(entry.piece, entry.orientation);
        const at = defaultItemRect(working, size.w, size.h);
        add(createPiece(working, entry.piece, entry.orientation, { x: at.x, y: at.y }));
      } else if (entry.kind === 'product') {
        const size = oriented(entry.entry.item.rect, entry.orientation);
        const at = defaultItemRect(working, size.w, size.h);
        add(productFrameItem(working, entry.entry, entry.orientation, { x: at.x, y: at.y }));
      } else {
        const at = defaultItemRect(working, entry.w, entry.h);
        const sizePreset = sizePresetFor(entry.w, entry.h);
        const frame = createFrame(rect(at.x, at.y, entry.w, entry.h), { label: nextItemLabel(working, 'frame'), sizePreset });
        add({ ...frame, mat: defaultMat({ w: entry.w, h: entry.h }, frame.frameWidth, sizePreset) });
      }
    }
  }
  return out;
}
