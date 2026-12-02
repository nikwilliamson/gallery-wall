/**
 * The shopping list (PRD "Outputs"): every gallery piece that is not marked "I already have
 * this", with identical pieces merged into one line and counted. Pure TS: the doc goes in,
 * lines and totals come out, and the dialog, the clipboard text and the CSV all read those.
 *
 * Two pieces are the same line when they are the same thing to buy, whichever way up they
 * hang: an 11 × 14 frame is one product, portrait or landscape. What makes each type of
 * piece "the same" is in `identify` below. Hanging hardware is not listed here; it belongs
 * to the hang guide.
 *
 * Later, a piece will be able to name a real product from an inventory (an optional
 * `productRef` on the item). When it does: add the reference to the identity key, so pieces
 * tied to different products stay on separate lines, and carry it on `ShoppingLine` next to
 * `details`. Nothing else here needs to change, and nothing for it is built yet.
 */
import { formatDocLength, formatDocSize } from './display';
import { colorName, frameOpening, normalizeHex, type Size } from './framing';
import { ITEM_TYPE_NAMES, itemList, itemName } from './items';
import { OBJECT_SHAPE_NAMES, polygonSides } from './objects';
import { bracketSpec } from './shelves';
import { tvDiagonalName } from './tv';
import type { CanvasItem, FrameItem, GalleryItem, ItemId, ItemType, MirrorItem, ObjectItem, ShelfItem, Sx, TvItem, UnitSystem, WallDoc } from './types';

/** One thing to buy, and how many of it. */
export interface ShoppingLine {
  /** What makes this line this line. Stable for a given doc, so it can key a table row. */
  readonly key: string;
  readonly type: ItemType;
  readonly quantity: number;
  /** `11" × 14"`, `24" dia.`, `65"`: the size, in the doc's display unit. */
  readonly size: string;
  /** Everything else that tells it apart: `black, 1" moulding, bright white mat with 8" × 10" opening`. Empty when there is nothing to add. */
  readonly details: string;
  /** Type, size and details in one phrase, without the quantity: `Frame, 11" × 14", black, 1" moulding`. */
  readonly description: string;
  /** The pieces this line covers, in the order of `labels`. */
  readonly itemIds: readonly ItemId[];
  /** What those pieces are called: `Frame 2`, `Frame 5`, `Frame 7`. */
  readonly labels: readonly string[];
}

export interface ShoppingList {
  readonly lines: readonly ShoppingLine[];
  /** Pieces still to buy: the sum of the lines' quantities. */
  readonly toBuy: number;
  /** Pieces marked "I already have this". */
  readonly owned: number;
  /** Pieces still to buy, by type. Every type is present, at 0 when there are none. */
  readonly byType: Readonly<Record<ItemType, number>>;
}

/** The order the lines come in: what a wall is mostly made of first. */
export const SHOPPING_TYPE_ORDER: readonly ItemType[] = ['frame', 'canvas', 'mirror', 'shelf', 'object', 'tv'];

/** Short side first: the way a size is written when it does not matter which way up the piece hangs. */
function shortLong(size: Size): Size {
  return size.w <= size.h ? size : { w: size.h, h: size.w };
}

/** A stored colour as one value per colour: a palette id as it is, a hex string in one spelling. */
const colorKey = (value: string): string => normalizeHex(value) ?? value;

/** A stored colour in running text: `black`, `bright white`, `#aabbcc`. */
const colorWords = (value: string): string => {
  const name = colorName(value);
  return name === value ? colorKey(value) : name.toLowerCase();
};

interface Identity {
  /** The facts that make two pieces the same thing to buy, as stored values (never formatted text). */
  readonly facts: ReadonlyArray<string | number | null>;
  readonly size: string;
  readonly details: readonly string[];
}

/**
 * Frame: outer size either way up, moulding width, frame colour, and the mat: none, or its
 * colour and the opening it leaves. The opening is read with the frame stood portrait, so
 * a frame on its side matches its upright twin, while a landscape window in a portrait
 * frame stays a different thing. A mat with a weighted bottom is described by its opening.
 */
function frameIdentity(item: FrameItem, unit: UnitSystem): Identity {
  const outer = shortLong(item.rect);
  const hung = frameOpening(item);
  // Turn the opening with the frame. A square frame has no way up, so its opening is short side first too.
  const opening = hung === null ? null : item.rect.w === item.rect.h ? shortLong(hung) : item.rect.w > item.rect.h ? { w: hung.h, h: hung.w } : hung;
  const details = [colorWords(item.frameColor), `${formatDocLength(item.frameWidth, unit)} moulding`];
  const mat: Array<string | number | null> = [null];
  if (item.mat !== null) {
    mat.splice(0, 1, colorKey(item.mat.color), opening?.w ?? 0, opening?.h ?? 0);
    details.push(`${colorWords(item.mat.color)} mat${opening === null ? '' : ` with ${formatDocSize(opening.w, opening.h, unit)} opening`}`);
  }
  return { facts: [outer.w, outer.h, item.frameWidth, colorKey(item.frameColor), ...mat], size: formatDocSize(outer.w, outer.h, unit), details };
}

/** Canvas: size either way up, depth when it has one, and the floater frame (width and colour) when it has one. */
function canvasIdentity(item: CanvasItem, unit: UnitSystem): Identity {
  const size = shortLong(item.rect);
  const details: string[] = [];
  if (item.depth !== null) details.push(`${formatDocLength(item.depth, unit)} deep`);
  if (item.floater !== null) details.push(`${formatDocLength(item.floater.width, unit)} ${colorWords(item.floater.color)} floater frame`);
  return {
    facts: [size.w, size.h, item.depth, item.floater?.width ?? null, item.floater === null ? null : colorKey(item.floater.color)],
    size: formatDocSize(size.w, size.h, unit),
    details,
  };
}

const MIRROR_SHAPE_WORDS: Record<MirrorItem['shape'], string> = { rect: 'rectangular', round: 'round', oval: 'oval' };

/** Mirror: shape, size either way up (a round one by its diameter), frame width and colour. */
function mirrorIdentity(item: MirrorItem, unit: UnitSystem): Identity {
  const size = shortLong(item.rect);
  const round = item.shape === 'round' && size.w === size.h;
  // With no frame there is no frame colour to tell two mirrors apart.
  const framed = item.frameWidth > 0;
  return {
    facts: [item.shape, size.w, size.h, item.frameWidth, framed ? colorKey(item.frameColor) : null],
    size: round ? diameter(size.w, unit) : formatDocSize(size.w, size.h, unit),
    details: [MIRROR_SHAPE_WORDS[item.shape], framed ? `${formatDocLength(item.frameWidth, unit)} ${colorWords(item.frameColor)} frame` : 'no frame'],
  };
}

/** TV: the diagonal it is sold by, and the mount. The bezel is the maker's business. */
function tvIdentity(item: TvItem): Identity {
  return { facts: [item.diagonalInches, item.mount], size: tvDiagonalName(item.diagonalInches), details: [`${item.mount} mount`] };
}

/** Shelf: length × thickness as it hangs (a shelf only hangs one way), depth when it has one, and how many brackets. */
function shelfIdentity(item: ShelfItem, unit: UnitSystem): Identity {
  const brackets = bracketSpec(item).count;
  const details: string[] = [];
  if (item.depth !== null) details.push(`${formatDocLength(item.depth, unit)} deep`);
  if (brackets > 0) details.push(`${brackets} ${brackets === 1 ? 'bracket' : 'brackets'}`);
  return { facts: [item.rect.w, item.rect.h, item.depth, brackets], size: formatDocSize(item.rect.w, item.rect.h, unit), details };
}

/** Object: shape (a polygon with its number of sides), size either way up (a circle by its diameter), depth when it has one. */
function objectIdentity(item: ObjectItem, unit: UnitSystem): Identity {
  const size = shortLong(item.rect);
  const sides = item.shape === 'polygon' ? polygonSides(item) : null;
  const shape = OBJECT_SHAPE_NAMES[item.shape].toLowerCase();
  const details = [sides === null ? shape : `${sides}-sided ${shape}`];
  if (item.depth !== null) details.push(`${formatDocLength(item.depth, unit)} deep`);
  return {
    facts: [item.shape, sides, size.w, size.h, item.depth],
    size: item.shape === 'circle' && size.w === size.h ? diameter(size.w, unit) : formatDocSize(size.w, size.h, unit),
    details,
  };
}

const diameter = (d: Sx, unit: UnitSystem): string => `${formatDocLength(d, unit)} dia.`;

function identify(item: GalleryItem, unit: UnitSystem): Identity {
  switch (item.type) {
    case 'frame':
      return frameIdentity(item, unit);
    case 'canvas':
      return canvasIdentity(item, unit);
    case 'mirror':
      return mirrorIdentity(item, unit);
    case 'tv':
      return tvIdentity(item);
    case 'shelf':
      return shelfIdentity(item, unit);
    case 'object':
      return objectIdentity(item, unit);
  }
}

/** `Frame 2` before `Frame 10`, whatever the locale of the machine. */
const byLabel = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

const plain = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The wall's shopping list. Every gallery piece counts, including those in groups and on
 * shelves, each by its own `owned`. Lines are sorted by type (`SHOPPING_TYPE_ORDER`), then
 * the bigger piece first, then by description, so the same wall always lists the same way.
 * Lengths are written in the doc's display unit.
 */
export function shoppingList(doc: WallDoc): ShoppingList {
  const unit = doc.displayUnit;
  const byType: Record<ItemType, number> = { frame: 0, canvas: 0, mirror: 0, tv: 0, shelf: 0, object: 0 };
  const found = new Map<string, { type: ItemType; identity: Identity; area: number; items: GalleryItem[] }>();
  let owned = 0;
  let toBuy = 0;

  for (const item of itemList(doc)) {
    if (item.owned === true) {
      owned++;
      continue;
    }
    toBuy++;
    byType[item.type]++;
    const identity = identify(item, unit);
    const key = JSON.stringify([item.type, ...identity.facts]);
    const line = found.get(key);
    if (line === undefined) found.set(key, { type: item.type, identity, area: item.rect.w * item.rect.h, items: [item] });
    else line.items.push(item);
  }

  const lines = [...found.entries()].map(([key, { type, identity, area, items }]) => {
    // By name, so the list reads "Frame 2, Frame 5, Frame 7"; pieces of one name keep their z-order.
    const pieces = [...items].sort((a, b) => byLabel.compare(itemName(a), itemName(b)));
    const details = identity.details.join(', ');
    const line: ShoppingLine = {
      key,
      type,
      quantity: pieces.length,
      size: identity.size,
      details,
      description: [ITEM_TYPE_NAMES[type], identity.size, details].filter((part) => part !== '').join(', '),
      itemIds: pieces.map((item) => item.id),
      labels: pieces.map(itemName),
    };
    return { line, area };
  });

  lines.sort(
    (a, b) =>
      SHOPPING_TYPE_ORDER.indexOf(a.line.type) - SHOPPING_TYPE_ORDER.indexOf(b.line.type) ||
      b.area - a.area ||
      plain(a.line.description, b.line.description) ||
      plain(a.line.key, b.line.key),
  );
  return { lines: lines.map((entry) => entry.line), toBuy, owned, byType };
}

/** `9 to buy · 4 already have`: the dialog's heading and the last line of the text. */
export function shoppingTotals(list: Pick<ShoppingList, 'toBuy' | 'owned'>): string {
  return `${list.toBuy} to buy · ${list.owned} already have`;
}

/** What to say in place of the lines when there are none; null when there are some. */
export function shoppingEmptyMessage(list: ShoppingList): string | null {
  if (list.lines.length > 0) return null;
  return list.owned > 0 ? 'Nothing to buy: every piece is marked as owned.' : 'No pieces on this wall yet.';
}

/** `3 × Frame, 11" × 14", black, 1" moulding` */
export function shoppingLineText(line: ShoppingLine): string {
  return `${line.quantity} × ${line.description}`;
}

/**
 * The list as plain text, for the clipboard: one line per thing to buy, then the totals.
 * With nothing to buy it is the sentence that says so. Lines end with `\n`, the last included.
 */
export function shoppingListText(list: ShoppingList): string {
  const empty = shoppingEmptyMessage(list);
  if (empty !== null) return `${empty}\n`;
  return [...list.lines.map(shoppingLineText), shoppingTotals(list)].map((line) => `${line}\n`).join('');
}

export const SHOPPING_CSV_COLUMNS = ['Quantity', 'Type', 'Size', 'Details', 'Pieces'] as const;

/**
 * One CSV field (RFC 4180): quoted when it holds a comma, a quote or a line break, with
 * quotes doubled. A field that a spreadsheet would run as a formula (a piece labelled
 * `=SUM(…)`) is given a leading apostrophe, so it is read as the text it is.
 */
function csvField(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/**
 * The list as CSV (RFC 4180: comma-separated, CRLF line ends, the last line included): a
 * header row, then one row per thing to buy. With nothing to buy it is the header alone.
 */
export function shoppingListCsv(list: ShoppingList): string {
  const rows: string[][] = [
    [...SHOPPING_CSV_COLUMNS],
    ...list.lines.map((line) => [String(line.quantity), ITEM_TYPE_NAMES[line.type], line.size, line.details, line.labels.join(', ')]),
  ];
  return rows.map((row) => `${row.map(csvField).join(',')}\r\n`).join('');
}

/** `Living room shopping list.csv`, from the wall's name made safe for a file name (`fileBaseName`). */
export function shoppingListFileName(baseName: string): string {
  return `${baseName} shopping list.csv`;
}
