/**
 * The retailer frame list (`items/frameInventory.csv`) as data, and each of its rows as the
 * frame the planner would draw. Nothing in a wall refers to the list yet: this feeds the
 * `#/frames` QA page, and holds the rules a "choose a real frame" feature will need.
 * Pure TS. Sizes in a `CatalogFrame` are inches as the retailer lists them; a `FrameItem`
 * is in sixteenths like every other.
 */
import { inches, inchesRounded, rect, sx } from '@salon/geometry';
import { createFrame } from './defaults';
import { matForOpening, orientationOf, oriented, UNKNOWN_COLOR_HEX } from './framing';
import type { FrameItem, Sx } from './types';

// ── Reading the file ──────────────────────────────────────────────

/** CSV text as rows of fields: quoted fields, doubled quotes, LF or CRLF. Blank lines are dropped. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const endRow = () => {
    row.push(field);
    field = '';
    if (row.length > 1 || row[0] !== '') rows.push(row);
    row = [];
  };
  const src = text.startsWith('﻿') ? text.slice(1) : text;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (src[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') endRow();
    else if (c !== '\r') field += c;
  }
  if (field !== '' || row.length > 0) endRow();
  return rows;
}

const FRACTIONS: Readonly<Record<string, number>> = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875 };
const NUMBER = String.raw`\d+(?:\.\d+)?[¼½¾⅛⅜⅝⅞]?|[¼½¾⅛⅜⅝⅞]`;
const INCHES = new RegExp(`^(?:${NUMBER})$`);
const SIZE_PAIR = new RegExp(`(${NUMBER})\\s*[x×]\\s*(${NUMBER})`, 'i');

/** A positive length in inches: `5`, `10.375`, `12½`. Null for anything else. */
export function parseInches(text: string): number | null {
  const t = text.trim();
  if (!INCHES.test(t)) return null;
  const last = t.slice(-1);
  const fraction = FRACTIONS[last];
  const value = fraction === undefined ? Number(t) : (t.length > 1 ? Number(t.slice(0, -1)) : 0) + fraction;
  return value > 0 ? value : null;
}

/** Inches, width then height as written. */
export interface InchSize {
  readonly w: number;
  readonly h: number;
}

/** The first `W x H` in `text`, which may have words around it. Null when there is none. */
export function parseSizePair(text: string): InchSize | null {
  const match = SIZE_PAIR.exec(text);
  if (match === null) return null;
  const w = parseInches(match[1] ?? '');
  const h = parseInches(match[2] ?? '');
  return w === null || h === null ? null : { w, h };
}

/** A single dollar price. Null for a blank or a range. */
export function parsePrice(text: string): number | null {
  const match = /^\$([\d,]+(?:\.\d+)?)$/.exec(text.trim());
  return match?.[1] === undefined ? null : Number(match[1].replaceAll(',', ''));
}

/** The list's size classes, smallest first. */
export const SIZE_CLASSES = ['xs', 'sm', 'md', 'lg'] as const;
export type SizeClass = (typeof SIZE_CLASSES)[number];

/** A `Size class` cell as a class: case and spaces ignored; anything else is null. */
export function parseSizeClass(text: string): SizeClass | null {
  const t = text.trim().toLowerCase();
  return SIZE_CLASSES.find((c) => c === t) ?? null;
}

/** One row of the retailer list. */
export interface CatalogFrame {
  /** Line in the CSV file, the header being line 1. */
  readonly line: number;
  readonly retailer: string;
  readonly product: string;
  readonly finish: string;
  /** The size the retailer sells it as, as written: `8x10`, `19¾x27½`, `3 round`. */
  readonly sizeLabel: string;
  /**
   * The list's own size class for the art it takes (`Size class`): `xs` about 4x6 and 5x7,
   * `sm` about 8x10, `md` 11x14 to about 20x28, `lg` 20x30 and up. Null when blank, when the
   * value is none of those, or when the list has no such column.
   */
  readonly sizeClass: SizeClass | null;
  /** The art it holds with no mat. */
  readonly art: InchSize | null;
  /** What the retailer says about the included mat, usually the art size it shows. */
  readonly matText: string;
  readonly matOpening: InchSize | null;
  /** The outside of the frame. */
  readonly frame: InchSize | null;
  readonly depth: number | null;
  readonly price: number | null;
  /** The full price when `price` is a sale price. */
  readonly regPrice: number | null;
  readonly url: string;
  readonly notes: string;
}

const COLUMNS = {
  retailer: 'Retailer',
  product: 'Product',
  finish: 'Finish',
  size: 'Size (in)',
  artW: 'Art W (no mat)',
  artH: 'Art H (no mat)',
  matText: 'Art size with included mat(s)',
  matOpening: 'Mat opening',
  frameW: 'Frame W',
  frameH: 'Frame H',
  depth: 'Frame D',
  price: 'Price',
  regPrice: 'Reg. price',
  url: 'URL',
  notes: 'Notes',
} as const;

/** Columns a list may leave out: an older list has no `Size class`. */
const OPTIONAL_COLUMNS = {
  sizeClass: 'Size class',
} as const;

function pair(w: string, h: string): InchSize | null {
  const pw = parseInches(w);
  const ph = parseInches(h);
  return pw === null || ph === null ? null : { w: pw, h: ph };
}

/** The retailer list from its CSV text. Columns are found by name; a missing one throws, except an optional one (`OPTIONAL_COLUMNS`), which reads as blank. */
export function parseFrameCatalog(csv: string): CatalogFrame[] {
  const [header, ...lines] = parseCsv(csv);
  if (header === undefined) throw new Error('The frame list is empty');
  const names = header.map((h) => h.trim());
  const at = {} as Record<keyof typeof COLUMNS, number>;
  for (const key of Object.keys(COLUMNS) as (keyof typeof COLUMNS)[]) {
    const index = names.indexOf(COLUMNS[key]);
    if (index < 0) throw new Error(`The frame list has no "${COLUMNS[key]}" column`);
    at[key] = index;
  }
  const classAt = names.indexOf(OPTIONAL_COLUMNS.sizeClass);
  return lines.map((fields, i): CatalogFrame => {
    const get = (key: keyof typeof COLUMNS) => (fields[at[key]] ?? '').trim();
    return {
      line: i + 2,
      retailer: get('retailer'),
      product: get('product'),
      finish: get('finish'),
      sizeLabel: get('size'),
      sizeClass: classAt < 0 ? null : parseSizeClass(fields[classAt] ?? ''),
      art: pair(get('artW'), get('artH')),
      matText: get('matText'),
      matOpening: parseSizePair(get('matOpening')),
      frame: pair(get('frameW'), get('frameH')),
      depth: parseInches(get('depth')),
      price: parsePrice(get('price')),
      regPrice: parsePrice(get('regPrice')),
      url: get('url'),
      notes: get('notes'),
    };
  });
}

// ── Finish to colour ──────────────────────────────────────────────

/** The first keyword a finish contains, as whole words, decides its colour, so the more specific come first. */
const FINISH_HEX: readonly (readonly [keyword: string, hex: string])[] = [
  ['graphite', '#45474b'],
  ['black', '#1f1f1f'],
  ['white marble', '#eceae6'],
  ['green marble', '#4d6b57'],
  ['marble', '#e3d6bd'],
  ['travertine', '#d9cbb4'],
  ['white', '#f6f5f1'],
  ['ivory', '#f1ecdf'],
  ['cream', '#f1ecdf'],
  ['bone', '#e6dfd0'],
  ['bronze', '#6b5136'],
  ['brass', '#b5924c'],
  ['gold', '#b9974f'],
  ['silver', '#b7babf'],
  ['light walnut', '#9a7250'],
  ['walnut', '#5c3d2a'],
  ['dark oak', '#6e5235'],
  ['dark ash', '#5a5148'],
  ['dark brown', '#4a3527'],
  ['oak', '#c8a36e'],
  ['ash', '#d8c6a5'],
  ['birch', '#dcc9a3'],
  ['pine', '#d9bf8c'],
  ['acacia', '#a87b4f'],
  ['rattan', '#c9a876'],
  ['burlwood', '#8a5a34'],
  ['wheat', '#d6bd8f'],
  ['natural', '#c8a36e'],
  ['light wood', '#d8c6a5'],
  ['lightwood', '#d8c6a5'],
  ['brown', '#6b4a32'],
  ['tan', '#c2a27c'],
  ['gray-blue', '#5b6876'],
  ['gray-green', '#aab5a6'],
  ['olive', '#6f7148'],
  ['green', '#4d6b57'],
  ['red', '#a8322d'],
  ['gray', '#8f9296'],
  ['grey', '#8f9296'],
  ['acrylic', '#e8eef0'],
  ['clear', '#e8eef0'],
];

/**
 * The colour to draw a retailer's finish in. A list of finishes (`brass, black, silver`,
 * `Black/Brass`) is drawn as its first; `known` is false when nothing in it is recognised.
 */
export function finishColor(finish: string): { hex: string; known: boolean } {
  const first = (finish.split(/[,/&]/)[0] ?? '').trim().toLowerCase();
  const hex = first === '' ? undefined : FINISH_HEX.find(([keyword]) => new RegExp(`\\b${keyword}\\b`).test(first))?.[1];
  return hex === undefined ? { hex: UNKNOWN_COLOR_HEX, known: false } : { hex, known: true };
}

// ── A row as a frame ──────────────────────────────────────────────

/** Something about a drawn row that a person should look at. */
export type CatalogFlag =
  | 'Art larger than frame'
  | 'Mat does not fit'
  | 'Mat opening unknown'
  | 'Moulding assumed'
  | 'Uneven moulding'
  | 'Wide moulding'
  | 'Unknown finish'
  | 'Not rectangular';

export type CatalogDrawing =
  | { readonly ok: true; readonly item: FrameItem; readonly flags: readonly CatalogFlag[] }
  | { readonly ok: false; readonly reason: string };

const ASSUMED_MOULDING: Sx = inches(1);
/** A moulding worked out wider than this is more likely a mat the list does not mention. */
const WIDE_MOULDING: Sx = inches(3);
/** How far the moulding may differ between the two axes before it is called uneven. */
const UNEVEN_BY = 4;

interface SxSize {
  readonly w: Sx;
  readonly h: Sx;
}

const toSx = (s: InchSize): SxSize => ({ w: inchesRounded(s.w), h: inchesRounded(s.h) });

/**
 * The frame the planner would draw for a row, at the origin, with what was guessed or looks
 * wrong as flags. The outside is the listed frame size. The opening is the mat opening, or
 * the art size the mat text names. The moulding is half of what the frame adds to the
 * unmatted art size; when the list does not say (no unmatted size, or one no bigger than
 * the opening), it is assumed, and thinned on a small frame so the mat still shows.
 * A row with no outside dimensions cannot be drawn.
 */
export function catalogFrameItem(row: CatalogFrame): CatalogDrawing {
  if (row.frame === null) return { ok: false, reason: 'No outer dimensions' };
  const outer = toSx(row.frame);
  if (outer.w <= 0 || outer.h <= 0) return { ok: false, reason: 'No outer dimensions' };
  const way = orientationOf(outer);
  const turned = (s: InchSize | null): SxSize | null => (s === null ? null : oriented(toSx(s), way));
  const flags = new Set<CatalogFlag>();

  const hasMat = row.matOpening !== null || row.matText !== '';
  let opening = hasMat ? turned(row.matOpening ?? parseSizePair(row.matText)) : null;
  if (hasMat && opening === null) flags.add('Mat opening unknown');
  if (opening !== null && (opening.w >= outer.w || opening.h >= outer.h)) {
    flags.add('Mat does not fit');
    opening = null;
  }

  // The unmatted art size is the inside of the moulding, unless it only repeats the opening.
  const art = turned(row.art);
  const sight = art !== null && (opening === null || (art.w > opening.w && art.h > opening.h)) ? art : null;
  let frameWidth: Sx | null = null;
  if (sight !== null) {
    const dw = (outer.w - sight.w) / 2;
    const dh = (outer.h - sight.h) / 2;
    const band = Math.floor(Math.min(dw, dh));
    if (dw < 0 || dh < 0) flags.add('Art larger than frame');
    else if (band >= 1) {
      frameWidth = sx(band);
      if (Math.abs(dw - dh) > UNEVEN_BY) flags.add('Uneven moulding');
      if (band > WIDE_MOULDING) flags.add('Wide moulding');
    }
  }
  if (frameWidth === null) {
    flags.add('Moulding assumed');
    // At most half of what the frame adds round the opening (or a quarter of a bare frame).
    const room = opening === null ? Math.min(outer.w, outer.h) / 2 : Math.min(outer.w - opening.w, outer.h - opening.h) / 2;
    frameWidth = sx(Math.max(1, Math.min(ASSUMED_MOULDING, Math.floor(room / 2))));
  }

  const color = finishColor(row.finish);
  if (!color.known) flags.add('Unknown finish');
  if (/round|oval|circle/i.test(row.sizeLabel)) flags.add('Not rectangular');

  const matColor = /off-white|cream|ivory/i.test(row.matText) ? 'off-white' : /black mat/i.test(row.matText) ? 'black' : 'bright-white';
  const mat = opening === null ? null : matForOpening(outer, frameWidth, opening, matColor);
  if (opening !== null && mat === null) flags.add('Mat does not fit');

  const item = createFrame(rect(0, 0, outer.w, outer.h), { label: '', frameWidth, frameColor: color.hex, mat });
  return { ok: true, item, flags: FLAG_ORDER.filter((f) => flags.has(f)) };
}

const FLAG_ORDER: readonly CatalogFlag[] = [
  'Art larger than frame',
  'Mat does not fit',
  'Mat opening unknown',
  'Moulding assumed',
  'Uneven moulding',
  'Wide moulding',
  'Unknown finish',
  'Not rectangular',
];

// ── Grouping ──────────────────────────────────────────────────────

export interface CatalogProduct {
  readonly product: string;
  readonly finish: string;
  readonly frames: readonly CatalogFrame[];
}

export interface CatalogRetailer {
  readonly retailer: string;
  /** How many rows, over all its products. */
  readonly count: number;
  readonly products: readonly CatalogProduct[];
}

/** Rows by retailer, then by product and finish, each in the order it first appears. */
export function groupCatalog(rows: readonly CatalogFrame[]): CatalogRetailer[] {
  const retailers = new Map<string, Map<string, { product: string; finish: string; frames: CatalogFrame[] }>>();
  for (const row of rows) {
    let products = retailers.get(row.retailer);
    if (products === undefined) retailers.set(row.retailer, (products = new Map()));
    const key = `${row.product}\u0000${row.finish}`;
    let entry = products.get(key);
    if (entry === undefined) products.set(key, (entry = { product: row.product, finish: row.finish, frames: [] }));
    entry.frames.push(row);
  }
  return [...retailers].map(([retailer, products]) => {
    const list = [...products.values()];
    return { retailer, count: list.reduce((n, p) => n + p.frames.length, 0), products: list };
  });
}
