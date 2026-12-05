/**
 * The shopping list (PRD "Outputs"): every gallery piece that is not marked "I have this",
 * with identical pieces merged into one line and counted. Pure TS: the doc goes in,
 * lines and totals come out, and the dialog, the clipboard text and the CSV all read those.
 *
 * Two pieces are the same line when they are the same thing to buy, whichever way up they
 * hang: an 11 × 14 frame is one product, portrait or landscape. What makes each type of
 * piece "the same" is in `identify` below. Hanging hardware is not listed here; it belongs
 * to the hang guide.
 *
 * A frame that is a retailer's product (it carries a `productRef`) is a line of its own: the
 * same product in the same finish and size merges, a generic frame of the same size does not,
 * and the line carries what to buy (retailer, product, finish, the size it is sold as), its
 * price and its link. Prices are the ones the frame saved, in whole cents; the lines that have
 * one add up to a total, which is only approximate while a piece has no price or is a finish
 * of a listing shared with other finishes (`shoppingPriceTotal`, `shoppingPriceNote`).
 *
 * Frames that say what they are for (`holds`: Fill the wall's photo and art frames) also give
 * the list its prints: how many photographs and how many pieces of art to have printed, at
 * which sizes (`ShoppingList.prints`).
 */
import { formatPrice } from './catalog';
import { formatDocLength, formatDocSize } from './display';
import { colorName, frameOpening, framePrint, normalizeHex, type Size } from './framing';
import { ITEM_TYPE_NAMES, itemList, itemName } from './items';
import { OBJECT_SHAPE_NAMES, polygonSides } from './objects';
import { productLink, sharedListingNote } from './product';
import { chipLabel, finishLabel } from './productPicker';
import { bracketSpec } from './shelves';
import { tvDiagonalName } from './tv';
import type { CanvasItem, FrameHolds, FrameItem, GalleryItem, ItemId, ItemType, MirrorItem, ObjectItem, ProductRef, ShelfItem, Sx, TvItem, UnitSystem, WallDoc } from './types';

/** The retailer's product a line is, as it reads: finish and size in the picker's words, the link only when it is a safe one. */
export interface ShoppingProduct {
  readonly retailer: string;
  readonly product: string;
  /** `Black`, `Dark walnut`; empty when the list gives none. */
  readonly finish: string;
  /** The size it is sold as, short side first: `8 × 10`. */
  readonly sizeLabel: string;
  /** Whole cents, or null when the list has no price. */
  readonly unitPriceCents: number | null;
  /** The retailer's page (`productLink`), or null when what was saved is not an https:// link. */
  readonly url: string | null;
  /** The price and link are those of a listing shared with other finishes, so the price may differ for this one. */
  readonly sharedListing: boolean;
  /** What to tell a shopper about a shared listing (`sharedListingNote`); null otherwise. */
  readonly note: string | null;
}

/** One thing to buy, and how many of it. */
export interface ShoppingLine {
  /** What makes this line this line. Stable for a given doc, so it can key a table row. */
  readonly key: string;
  readonly type: ItemType;
  /** What the line is called in place of its type (a catalogue piece's name); null for the rest. */
  readonly name: string | null;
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
  /** The retailer's product this line is; null for a generic piece. */
  readonly product: ShoppingProduct | null;
  /** The unit price times the quantity, in cents; null when the line has no price. */
  readonly lineTotalCents: number | null;
}

/** One size of print to have made, for the frames that say what they hold. */
export interface ShoppingPrint {
  readonly key: string;
  readonly holds: FrameHolds;
  readonly quantity: number;
  /** The print's size, short side first, in the doc's display unit: `8" × 10"`. */
  readonly size: string;
  /** `Photo print, 8" × 10"`, `Art print, 16" × 20"`. */
  readonly description: string;
  /** The frames it is for, by name. */
  readonly labels: readonly string[];
}

export interface ShoppingList {
  readonly lines: readonly ShoppingLine[];
  /** The prints for the frames still to buy that say what they hold: photographs first, then the bigger print first. Empty on a wall no fill has added to. */
  readonly prints: readonly ShoppingPrint[];
  /** Pieces still to buy: the sum of the lines' quantities. */
  readonly toBuy: number;
  /** Pieces marked "I have this". */
  readonly owned: number;
  /** Pieces still to buy, by type. Every type is present, at 0 when there are none. */
  readonly byType: Readonly<Record<ItemType, number>>;
  /** What the priced lines add up to, in cents. A line without a price adds nothing. */
  readonly totalCents: number;
  /** Lines without a price: every one, the generic pieces included. */
  readonly unpricedLines: number;
  /** Frames (pieces) with a price: product frames the list prices. Only frames are ever priced. */
  readonly pricedFrames: number;
  /** Frames (pieces) with no price, generic ones included. Other pieces (a TV, a shelf) are never counted: they are not sold from a list here. */
  readonly unpricedFrames: number;
  /** Frames that are a finish of a listing shared with other finishes. */
  readonly sharedPieces: number;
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
  /** Set when the piece is a retailer's product: its line carries it. */
  readonly product?: ProductRef;
  /** What the description names after the size: the retailer's product. */
  readonly title?: string;
  /** What the line is called in place of its type: a catalogue piece's name. */
  readonly name?: string;
}

/**
 * Frame: outer size either way up, moulding width, frame colour, and the mat: none, or its
 * colour and the opening it leaves. The opening is read with the frame stood portrait, so
 * a frame on its side matches its upright twin, while a landscape window in a portrait
 * frame stays a different thing. A mat with a weighted bottom is described by its opening.
 */
function frameIdentity(item: FrameItem, unit: UnitSystem): Identity {
  const outer = shortLong(item.rect);
  if (item.productRef !== undefined) return productIdentity(item.productRef, outer, unit);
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

/** The retailer's name before the product's, unless the product's own name starts with it (`West Elm Metal Gallery Frames`). */
export function productTitle(ref: Pick<ProductRef, 'retailer' | 'product'>): string {
  return ref.product.toLowerCase().startsWith(ref.retailer.toLowerCase()) ? ref.product : `${ref.retailer} ${ref.product}`;
}

/** The size a product is sold as, short side first (`8 × 10`); on a metric wall, where nothing else says inches, `8 × 10 in`. */
function soldSize(ref: ProductRef, unit: UnitSystem): string {
  const size = chipLabel(ref.sizeLabel, 'portrait');
  return unit === 'metric' ? `${size} in` : size;
}

/**
 * A product frame is the product itself: its catalogue id and the facts it saved (so frames
 * saved from an older list do not take one another's price or link). A generic frame of the
 * same size is another line. The size is the outside, either way up.
 */
function productIdentity(ref: ProductRef, outer: Size, unit: UnitSystem): Identity {
  const finish = finishLabel(ref.finish);
  const sold = soldSize(ref, unit);
  return {
    facts: ['product', ref.id, ref.retailer, ref.product, ref.finish, ref.sizeLabel, ref.priceCents, ref.url, ref.sharedListing === true ? 1 : 0],
    size: formatDocSize(outer.w, outer.h, unit),
    // `Black, sold as 8 × 10`; with no finish, `Sold as 8 × 10`.
    details: finish === '' ? [`Sold as ${sold}`] : [finish, `sold as ${sold}`],
    product: ref,
    title: productTitle(ref),
  };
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
  const ref = item.catalogRef;
  if (ref !== null) {
    // A catalogue piece is its catalogue id and size; the name is the snapshot, so a renamed label does not split it.
    return {
      facts: ['catalogue', ref.id, size.w, size.h],
      size: item.shape === 'circle' && size.w === size.h ? diameter(size.w, unit) : formatDocSize(size.w, size.h, unit),
      details: item.depth === null ? [] : [`${formatDocLength(item.depth, unit)} deep`],
      name: ref.name,
    };
  }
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

/** What a print is called, by what its frame holds. */
export const PRINT_NAMES: Readonly<Record<FrameHolds, string>> = { photo: 'Photo print', art: 'Art print' };

/** The heading over the prints, in the dialog and in the text. */
export const SHOPPING_PRINTS_TITLE = 'Prints for the frames';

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

  const printsFound = new Map<string, { holds: FrameHolds; size: Size; items: FrameItem[] }>();
  for (const item of itemList(doc)) {
    if (item.type !== 'frame' || item.owned === true || item.holds === undefined) continue;
    const size = framePrint(item);
    if (size === null) continue;
    const key = `${item.holds}:${size.w}x${size.h}`;
    const print = printsFound.get(key);
    if (print === undefined) printsFound.set(key, { holds: item.holds, size, items: [item] });
    else print.items.push(item);
  }
  const prints = [...printsFound.entries()]
    .sort(([, a], [, b]) => Number(b.holds === 'photo') - Number(a.holds === 'photo') || b.size.w * b.size.h - a.size.w * a.size.h || a.size.w - b.size.w)
    .map(([key, { holds, size, items }]): ShoppingPrint => {
      const said = formatDocSize(size.w, size.h, unit);
      return {
        key,
        holds,
        quantity: items.length,
        size: said,
        description: `${PRINT_NAMES[holds]}, ${said}`,
        labels: items.map(itemName).sort(byLabel.compare),
      };
    });

  const lines = [...found.entries()].map(([key, { type, identity, area, items }]) => {
    // By name, so the list reads "Frame 2, Frame 5, Frame 7"; pieces of one name keep their z-order.
    const pieces = [...items].sort((a, b) => byLabel.compare(itemName(a), itemName(b)));
    const details = identity.details.join(', ');
    const ref = identity.product;
    const product: ShoppingProduct | null =
      ref === undefined
        ? null
        : {
            retailer: ref.retailer,
            product: ref.product,
            finish: finishLabel(ref.finish),
            sizeLabel: soldSize(ref, unit),
            unitPriceCents: ref.priceCents,
            url: productLink(ref),
            sharedListing: ref.sharedListing === true,
            note: sharedListingNote(ref),
          };
    const line: ShoppingLine = {
      key,
      type,
      name: identity.name ?? null,
      quantity: pieces.length,
      size: identity.size,
      details,
      // In running text a product with no finish reads `…, sold as 9 × 11`, not `…, Sold as 9 × 11`.
      description: [identity.name ?? ITEM_TYPE_NAMES[type], identity.size, identity.title ?? '', details.replace(/^Sold as /, 'sold as ')].filter((part) => part !== '').join(', '),
      itemIds: pieces.map((item) => item.id),
      labels: pieces.map(itemName),
      product,
      lineTotalCents: product === null || product.unitPriceCents === null ? null : product.unitPriceCents * pieces.length,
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
  const sorted = lines.map((entry) => entry.line);
  const frames = sorted.filter((line) => line.type === 'frame');
  const piecesOf = (of: readonly ShoppingLine[]): number => of.reduce((sum, line) => sum + line.quantity, 0);
  return {
    lines: sorted,
    prints,
    toBuy,
    owned,
    byType,
    totalCents: sorted.reduce((sum, line) => sum + (line.lineTotalCents ?? 0), 0),
    unpricedLines: sorted.filter((line) => line.lineTotalCents === null).length,
    pricedFrames: piecesOf(frames.filter((line) => line.lineTotalCents !== null)),
    unpricedFrames: piecesOf(frames.filter((line) => line.lineTotalCents === null)),
    sharedPieces: sorted.reduce((sum, line) => sum + (line.product?.sharedListing === true ? line.quantity : 0), 0),
  };
}

/** `9 to buy · 4 already have`: the dialog's heading and the last line of the text. */
export function shoppingTotals(list: Pick<ShoppingList, 'toBuy' | 'owned'>): string {
  return `${list.toBuy} to buy · ${list.owned} already have`;
}

/** What to say in place of the lines when there are none; null when there are some. */
export function shoppingEmptyMessage(list: ShoppingList): string | null {
  if (list.lines.length > 0) return null;
  return list.owned > 0 ? 'Nothing to buy: you have every piece.' : 'No pieces on this wall yet.';
}

/** A line's price as the dialog says it: `$63`, or `$63 × 2 = $126` for several; null when it has none. */
export function shoppingLinePrice(line: ShoppingLine): string | null {
  const unit = line.product?.unitPriceCents ?? null;
  if (unit === null || line.lineTotalCents === null) return null;
  return line.quantity === 1 ? formatPrice(unit) : `${formatPrice(unit)} × ${line.quantity} = ${formatPrice(line.lineTotalCents)}`;
}

/**
 * What the priced frames come to, said as honestly as the list allows. Only frames count
 * towards what is missing (a TV or a shelf is not something this list prices):
 * - every frame priced, none shared: `Total $412`;
 * - a finish of a shared listing (its price may differ), no frame unpriced: `About $412`;
 * - a frame with no price, none shared: `At least $190.99`;
 * - both: `About $190.99 so far`.
 * Null when no frame is priced, so a wall of generic frames says nothing.
 */
export function shoppingPriceTotal(list: ShoppingList): string | null {
  if (list.pricedFrames === 0) return null;
  const price = formatPrice(list.totalCents);
  const unpriced = list.unpricedFrames > 0;
  const shared = list.sharedPieces > 0;
  if (unpriced && shared) return `About ${price} so far`;
  if (unpriced) return `At least ${price}`;
  return shared ? `About ${price}` : `Total ${price}`;
}

/**
 * Why a total is not the whole story, from what is the case: `3 frames have no listed
 * price; 2 are listed with other finishes and may cost more or less.` Null when the total
 * is exact, or when there is none.
 */
export function shoppingPriceNote(list: ShoppingList): string | null {
  if (shoppingPriceTotal(list) === null) return null;
  const { unpricedFrames: none, sharedPieces: shared } = list;
  const parts: string[] = [];
  if (none > 0) parts.push(`${none} ${none === 1 ? 'frame has' : 'frames have'} no listed price`);
  if (shared > 0) {
    const who = none > 0 ? (shared === 1 ? 'is' : 'are') : shared === 1 ? 'frame is' : 'frames are';
    parts.push(`${shared} ${who} listed with other finishes and may cost more or less`);
  }
  return parts.length === 0 ? null : `${parts.join('; ')}.`;
}

/**
 * `3 × Frame, 11" × 14", black, 1" moulding`. A product's ends with its price, `$63 each,
 * $126`, then its link on a line of its own, indented, and a shared listing's note on another.
 */
export function shoppingLineText(line: ShoppingLine): string {
  const { product } = line;
  const text = `${line.quantity} × ${line.description}`;
  if (product === null) return text;
  const unit = product.unitPriceCents;
  const price = unit === null || line.lineTotalCents === null ? 'no price' : line.quantity === 1 ? formatPrice(unit) : `${formatPrice(unit)} each, ${formatPrice(line.lineTotalCents)}`;
  return [`${text}, ${price}`, ...(product.url === null ? [] : [`  ${product.url}`]), ...(product.note === null ? [] : [`  ${product.note}`])].join('\n');
}

/**
 * The list as plain text, for the clipboard: one line per thing to buy, then what the priced
 * ones come to (and why that is approximate), then the totals, then the prints for the frames
 * when there are any (`6 × Photo print, 8" × 10"`). With nothing to buy it is the
 * sentence that says so. Lines end with `\n`, the last included.
 */
export function shoppingListText(list: ShoppingList): string {
  const empty = shoppingEmptyMessage(list);
  if (empty !== null) return `${empty}\n`;
  const price = shoppingPriceTotal(list);
  const note = shoppingPriceNote(list);
  const prints = list.prints.length === 0 ? [] : ['', `${SHOPPING_PRINTS_TITLE}:`, ...list.prints.map((p) => `${p.quantity} × ${p.description}`)];
  return [...list.lines.map(shoppingLineText), ...(price === null ? [] : [price]), ...(note === null ? [] : [note]), shoppingTotals(list), ...prints].map((line) => `${line}\n`).join('');
}

export const SHOPPING_CSV_COLUMNS = ['Quantity', 'Type', 'Size', 'Details', 'Retailer', 'Product', 'Finish', 'Size label', 'Unit price', 'Line total', 'Link', 'Pieces', 'Note'] as const;

/** Whole cents as a spreadsheet number: `63.00`. */
const centsField = (cents: number | null): string => (cents === null ? '' : `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`);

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
 * header row, then one row per thing to buy (a generic piece leaves the product columns
 * blank), then a row per print for the frames (its type `Photo print` or `Art print`), then,
 * when something is priced, a last row that says what it comes to. With nothing to buy it is
 * the header alone.
 */
export function shoppingListCsv(list: ShoppingList): string {
  const blank = (n: number): string[] => Array.from({ length: n }, () => '');
  const total = shoppingPriceTotal(list);
  const note = shoppingPriceNote(list);
  const rows: string[][] = [
    [...SHOPPING_CSV_COLUMNS],
    ...list.lines.map((line) => {
      const p = line.product;
      return [
        String(line.quantity),
        ITEM_TYPE_NAMES[line.type],
        line.size,
        [line.name, line.details].filter((part) => part !== null && part !== '').join(', '),
        ...(p === null
          ? blank(7)
          : [p.retailer, p.product, p.finish, p.sizeLabel, centsField(p.unitPriceCents), centsField(line.lineTotalCents), p.url ?? '']),
        line.labels.join(', '),
        p?.note ?? '',
      ];
    }),
    ...list.prints.map((p) => [String(p.quantity), PRINT_NAMES[p.holds], p.size, '', ...blank(7), p.labels.join(', '), '']),
    // The wording and its note in Details, the number in Line total, so a spreadsheet can read it.
    ...(total === null ? [] : [['', '', '', note === null ? total : `${total}. ${note}`, '', '', '', '', '', centsField(list.totalCents), '', '', '']]),
  ];
  return rows.map((row) => `${row.map(csvField).join(',')}\r\n`).join('');
}

/** `Living room shopping list.csv`, from the wall's name made safe for a file name (`fileBaseName`). */
export function shoppingListFileName(baseName: string): string {
  return `${baseName} shopping list.csv`;
}
