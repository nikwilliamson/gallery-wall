/**
 * Test support: catalogue rows written as CSV lines, for the cases a test makes up that the
 * real inventory does not have (a blank finish, a finish listed twice). The app itself reads
 * the inventory JSON (`inventory.ts`); this reads a small CSV with the owner's column names.
 */
import { SIZE_CLASSES, parseInches, parseSizePair, type CatalogFrame, type InchSize, type SizeClass } from './frameCatalog';

export const CSV_HEADER =
  'Retailer,Product,Finish,Size (in),Art W (no mat),Art H (no mat),Art size with included mat(s),Mat opening,Frame W,Frame H,Frame D,Price,Reg. price,URL,Notes';

/** CSV text as rows of fields: quoted fields, doubled quotes, LF or CRLF. Blank lines are dropped. */
function splitCsv(text: string): string[][] {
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
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    }
    else if (c === '\n') endRow();
    else if (c !== '\r') field += c;
  }
  if (field !== '' || row.length > 0) endRow();
  return rows;
}

const pair = (w: string, h: string): InchSize | null => {
  const pw = parseInches(w);
  const ph = parseInches(h);
  return pw === null || ph === null ? null : { w: pw, h: ph };
};

const dollars = (text: string): number | null => {
  const match = /^\$([\d,]+(?:\.\d+)?)$/.exec(text.trim());
  return match?.[1] === undefined ? null : Number(match[1].replaceAll(',', ''));
};

/** Rows from CSV text with a header line (`CSV_HEADER`, with an optional `Size class` column). Line numbers count from the header as 1. */
export function rowsFromCsv(csv: string): CatalogFrame[] {
  const [header, ...lines] = splitCsv(csv);
  if (header === undefined) throw new Error('No header');
  const names = header.map((h) => h.trim());
  return lines.map((fields, i): CatalogFrame => {
    const get = (name: string) => (fields[names.indexOf(name)] ?? '').trim();
    const sizeClass = SIZE_CLASSES.find((c): c is SizeClass => c === get('Size class').toLowerCase()) ?? null;
    return {
      line: i + 2,
      retailer: get('Retailer'),
      product: get('Product'),
      finish: get('Finish'),
      sizeLabel: get('Size (in)'),
      sizeClass,
      art: pair(get('Art W (no mat)'), get('Art H (no mat)')),
      matText: get('Art size with included mat(s)'),
      matOpening: parseSizePair(get('Mat opening')),
      frame: pair(get('Frame W'), get('Frame H')),
      depth: parseInches(get('Frame D')),
      price: dollars(get('Price')),
      regPrice: dollars(get('Reg. price')),
      url: get('URL'),
      notes: get('Notes'),
      colorFamilies: [],
      signature: [],
      worksWith: [],
    };
  });
}

/** Rows from lines in `CSV_HEADER`'s columns. */
export const rowsFromLines = (...lines: string[]): CatalogFrame[] => rowsFromCsv([CSV_HEADER, ...lines].join('\r\n'));
