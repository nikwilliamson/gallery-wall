// node convert.ts frameInventory.csv > frameInventory.json
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { COLOR_FAMILIES, LOOKS, type ColorFamily, type Look } from './types.ts';
import type { Dimensions, FrameInventory, Issue, IssueType, Mat, Price, Product, RetailerId, Shape, SizeClass, Variant } from './types.ts';

/**
 * A frame's size class by its outer long side, in inches: under 10 extra small, under 14 small, over 24 large,
 * else medium. The 14 and 24 lines are the fill's bands (apps/web `SIZE_BAND_SMALL_BELOW`, `SIZE_BAND_LARGE_ABOVE`),
 * so a class says how big the frame hangs. Retailers class by print size, which puts a 16x20 print in a 21x27
 * frame in medium. Undefined without both sides; the CSV's `Size class` stands in then.
 */
function classOfFrame(width: number | undefined, height: number | undefined): SizeClass | undefined {
  if (width === undefined || height === undefined) return undefined;
  const long = Math.max(width, height);
  return long < 10 ? 'xs' : long < 14 ? 'sm' : long > 24 ? 'lg' : 'md';
}

const RETAILERS: Record<string, { id: RetailerId; name: string; domain: string }> = {
  CB2: { id: 'cb2', name: 'CB2', domain: 'cb2.com' },
  'Crate & Barrel': { id: 'crate-and-barrel', name: 'Crate & Barrel', domain: 'crateandbarrel.com' },
  IKEA: { id: 'ikea', name: 'IKEA', domain: 'ikea.com' },
  'Pottery Barn': { id: 'pottery-barn', name: 'Pottery Barn', domain: 'potterybarn.com' },
  Target: { id: 'target', name: 'Target', domain: 'target.com' },
  'West Elm': { id: 'west-elm', name: 'West Elm', domain: 'westelm.com' },
};

type Row = Record<string, string>;

// ---------- CSV ----------

function parseCsv(text: string): Row[] {
  const rows: string[][] = [];
  let field = '';
  let row: string[] = [];
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }

  const [header, ...body] = rows.filter((r) => r.some((v) => v.trim()));
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

// ---------- value parsers ----------

const FRACTIONS: Record<string, number> = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875 };

const num = (s: string | undefined): number | undefined => {
  if (!s) return undefined;
  const m = s.trim().match(/^(\d+(?:\.\d+)?)?([¼½¾⅛⅜⅝⅞])?$/);
  if (!m || (!m[1] && !m[2])) return undefined;
  return Number(m[1] ?? 0) + (m[2] ? FRACTIONS[m[2]] : 0);
};

const DIM = String.raw`(\d+(?:\.\d+)?[¼½¾⅛⅜⅝⅞]?|[¼½¾⅛⅜⅝⅞])\s*["”']*\s*x\s*(\d+(?:\.\d+)?[¼½¾⅛⅜⅝⅞]?|[¼½¾⅛⅜⅝⅞])`;

function dims(s: string | undefined): Dimensions | undefined {
  const m = s?.match(new RegExp(`^${DIM}$`, 'i'));
  if (!m) return undefined;
  const [width, height] = [num(m[1]), num(m[2])];
  return width && height ? { width, height } : undefined;
}

const money = (s: string | undefined) => (s ? Number(s.replace(/[$,]/g, '')) || undefined : undefined);

// "8x10 (off-white mat)" | "4x6 or 5x7" | "White mat (floats 5x7 art)" | '8x10 or 20" round'
function parseMats(s: string | undefined): Mat[] | undefined {
  if (!s) return undefined;
  const color = s.match(/\(?(off-white|white|black|cream)\s+mat/i)?.[1]?.toLowerCase();
  const mats: Mat[] = [];
  for (const m of s.matchAll(new RegExp(`${DIM}|(\\d+(?:\\.\\d+)?)\\s*["”]?\\s*round`, 'gi'))) {
    const art = m[3] ? { diameter: Number(m[3]) } : dims(`${m[1]}x${m[2]}`);
    if (art) mats.push(color ? { art, color } : { art });
  }
  return mats.length ? mats : undefined;
}

const titleCase = (s: string) => (s === s.toLowerCase() ? s.replace(/(^|[\s/-])\p{L}/gu, (c) => c.toUpperCase()) : s);

const slug = (s: string) =>
  s
    .replace(/[™®©]/g, '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

function skuFromUrl(retailer: RetailerId, url: string): string | null {
  const patterns: Partial<Record<RetailerId, RegExp>> = {
    cb2: /\/s(\d+)\/?$/,
    'crate-and-barrel': /\/s(\d+)\/?$/,
    ikea: /-(\d{8})\/?$/,
    target: /\/A-(\d+)/,
  };
  return url.match(patterns[retailer] ?? /$^/)?.[1] ?? null;
}

// ---------- notes -> issues ----------

const ISSUE_RULES: [RegExp, IssueType][] = [
  [/^not captured — site blocked/i, 'blocked'],
  [/likely a site data error|overall size equal to photo size|same 25x37 overall|\(other .+ finishes:/i, 'site-data-error'],
  [/per-size price not (captured|shown)|price range on page/i, 'price-range-only'],
  [/price not shown/i, 'price-missing'],
  [/dimensions (not shown|only for the default)|not published|lists only height and depth|dimensions not captured/i, 'dimensions-missing'],
  [/W and H swapped|landscape orientation/i, 'orientation'],
  [/not currently selectable|only size currently selectable|in-store only/i, 'availability'],
  [/duplicate listing/i, 'duplicate-listing'],
];

const classify = (note: string): IssueType => ISSUE_RULES.find(([re]) => re.test(note))?.[1] ?? 'info';

// Notes are "; "-joined. A lowercase fragment continues the previous note when that note
// means nothing on its own ("Listing shows $15–$20 across sizes; per-size price not captured")
const parseIssues = (notes: string | undefined): Issue[] | undefined => {
  const parts = (notes ?? '').split(/;\s*/).filter(Boolean);
  const merged = parts.reduce<string[]>((acc, part) => {
    const prev = acc.at(-1);
    if (prev && /^[a-z(]/.test(part) && classify(prev) === 'info') acc[acc.length - 1] = `${prev}; ${part}`;
    else acc.push(part);
    return acc;
  }, []);
  const issues = merged.map((note) => ({ type: classify(note), note }));
  return issues.length ? issues : undefined;
};

// "$15.00–$20.00" | "($135–$329 range)" | "$89.50–$249"
function priceRange(notes: string | undefined): Price['range'] {
  const m = notes?.match(/\$([\d,.]+)\s*[–-]\s*\$([\d,.]+)/);
  return m ? { min: money(m[1])!, max: money(m[2])! } : undefined;
}

// "Black; Gold" -> ['Black', 'Gold']; throws on a value outside `allowed`, so a typo in the sheet fails the build
function tagList<T extends string>(row: Row, column: string, allowed: readonly T[]): T[] | undefined {
  const values = (row[column] ?? '').split(/;\s*/).map((s) => s.trim()).filter(Boolean);
  for (const v of values) if (!allowed.includes(v as T)) throw new Error(`Unknown ${column} "${v}" (${row.Retailer}, ${row.Product}, ${row['Size (in)']})`);
  return values.length ? (values as T[]) : undefined;
}

// ---------- row -> variant ----------

function shapeOf(row: Row, art?: Variant['art']): Shape {
  const text = `${row['Size (in)']} ${row.Notes} ${row.Product}`;
  if (/oval/i.test(text)) return 'oval';
  if (/round/i.test(row['Size (in)']) || /round frame|\bround picture frame/i.test(text)) return 'round';
  if (art && 'width' in art && art.width === art.height) return 'square';
  return 'rectangle';
}

function toVariant(row: Row, retailer: RetailerId, line: number): Variant {
  const label = row['Size (in)'] || null;
  const roundDiameter = label?.match(/^(\d+(?:\.\d+)?)\s*round$/i)?.[1];
  const art: Variant['art'] = roundDiameter
    ? { diameter: Number(roundDiameter) }
    : num(row['Art W (no mat)']) && num(row['Art H (no mat)'])
      ? { width: num(row['Art W (no mat)'])!, height: num(row['Art H (no mat)'])! }
      : undefined;

  const frame = Object.fromEntries(
    (['width', 'height', 'depth'] as const)
      .map((k) => [k, num(row[`Frame ${k[0].toUpperCase()}`])])
      .filter(([, v]) => v !== undefined),
  );

  const sizeClass = classOfFrame(frame.width, frame.height) ?? ((row['Size class'] as SizeClass) || null);

  const current = money(row.Price) ?? null;
  const regular = money(row['Reg. price']);
  const range = current === null ? priceRange(row.Notes) : undefined;

  const finishRaw = row.Finish || undefined;
  const finishOptions = finishRaw?.includes(',') ? finishRaw.split(/,\s*/).map(titleCase) : undefined;

  const sku = skuFromUrl(retailer, row.URL);
  const id = sku
    ? `${retailer}:${sku}`
    : [retailer, slug(new URL(row.URL).pathname.split('/').filter(Boolean).at(-1)!), slug(label ?? 'default')].join(':');

  return {
    id,
    line,
    sku,
    url: row.URL,
    finish: finishOptions ? undefined : finishRaw && titleCase(finishRaw),
    finishOptions,
    colorFamilies: tagList<ColorFamily>(row, 'Color family', COLOR_FAMILIES),
    signature: tagList<Look>(row, 'Signature', LOOKS),
    worksWith: tagList<Look>(row, 'Works with', LOOKS),
    shape: shapeOf(row, art),
    size: { label, class: sizeClass },
    art,
    mats: parseMats(row['Art size with included mat(s)']),
    matText: row['Art size with included mat(s)'] || undefined,
    matOpening: dims(row['Mat opening']),
    frame: Object.keys(frame).length ? frame : undefined,
    price: { current, ...(regular && regular !== current ? { regular } : {}), ...(range ? { range } : {}) },
    issues: parseIssues(row.Notes),
  };
}

// ---------- grouping ----------

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// Moves a variant field up to the product when every variant has the same value
type Hoisted = 'url' | 'finish' | 'colorFamilies' | 'signature' | 'worksWith';
function hoist<K extends Hoisted>(product: Product, key: K) {
  const [first, ...rest] = product.variants.map((v) => v[key]);
  if (first === undefined || !rest.every((v) => same(v, first))) return;
  (product as Record<K, unknown>)[key] = first;
  for (const v of product.variants) delete v[key];
}

function dedupeIds(variants: Variant[]) {
  const seen = new Map<string, number>();
  for (const v of variants) {
    const n = seen.get(v.id) ?? 0;
    seen.set(v.id, n + 1);
    if (n) v.id = `${v.id}:${n + 1}`;
  }
}

// ---------- main ----------

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error('Usage: node convert.ts frameInventory.csv > frameInventory.json');
  const rows = parseCsv(await readFile(file, 'utf8'));

  const products = new Map<string, Product>();
  for (const [index, row] of rows.entries()) {
    const r = RETAILERS[row.Retailer];
    if (!r) throw new Error(`Unknown retailer "${row.Retailer}"`);
    const id = `${r.id}/${slug(row.Product)}`;
    const product = products.get(id) ?? { id, retailer: r.id, name: row.Product, variants: [] };
    product.variants.push(toVariant(row, r.id, index + 2));
    products.set(id, product);
  }

  const list = [...products.values()].map((p) => {
    (['url', 'finish', 'colorFamilies', 'signature', 'worksWith'] as const).forEach((k) => hoist(p, k));
    // Key order: identity, shared fields, then variants
    const { id, retailer, name, url, finish, colorFamilies, signature, worksWith, variants } = p;
    return { id, retailer, name, url, finish, colorFamilies, signature, worksWith, variants };
  });
  dedupeIds(list.flatMap((p) => p.variants));

  const retailers = Object.fromEntries(Object.values(RETAILERS).map(({ id, name, domain }) => [id, { name, domain }])) as FrameInventory['retailers'];
  const byRetailer = Object.fromEntries(
    Object.keys(retailers).map((id) => {
      const ps = list.filter((p) => p.retailer === id);
      return [id, { products: ps.length, variants: ps.reduce((n, p) => n + p.variants.length, 0) }];
    }),
  ) as FrameInventory['counts']['byRetailer'];

  const inventory: FrameInventory = {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    source: basename(file),
    units: { length: 'in', currency: 'USD' },
    retailers,
    counts: { products: list.length, variants: rows.length, byRetailer },
    products: list,
  };
  process.stdout.write(JSON.stringify(inventory, null, 2) + '\n');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
