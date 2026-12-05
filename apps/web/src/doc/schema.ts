/**
 * Runtime validation for `WallDoc`. Everything entering the app from outside (JSON import,
 * IndexedDB) goes through `parseDoc`, which checks the shape, the bounds every number and
 * string is held to (`doc/limits.ts`) and the cross-references (ids, z-order, groups,
 * shelves) that the rest of the app relies on.
 *
 * Three rules a reader might expect are deliberately NOT here, because the app itself
 * saves walls that break them, and a saved wall must always open again:
 *  - trim no taller than the wall: lowering the wall's height does not touch the trim;
 *  - `mountFixed` implies `locked`: a piece marked "already hung" can be unlocked;
 *  - a group has two members or more: one made before one-member groups were dissolved,
 *    or one in an import, still loads, and is left as it is.
 */
import { z } from 'zod';
import { COLOR_FAMILIES, WALL_OBJECT_CATEGORIES } from '../../../../items/types';
import { FRAME_COLORS, MAT_COLORS } from './framing';
import { MAX_BAND, MAX_CONSTRAINT, MAX_DIAGONAL_INCHES, MAX_AREAS, MAX_FIXTURES, MAX_GROUPS, MAX_ITEMS, MAX_LABEL_LENGTH, MAX_LENGTH, MAX_PHOTO_LENGTH, MAX_POSITION, STAIRS_LIMITS } from './limits';
import type {
  AreaId,
  DocId,
  FixtureId,
  GalleryItem,
  Group,
  GroupId,
  ItemId,
  ReferenceEdge,
  Sx,
  WallDoc,
} from './types';

/**
 * Zod compiles object schemas with `new Function` when it may, and finds out whether it may
 * by trying. The page's Content-Security-Policy (index.html) has no 'unsafe-eval', so the
 * attempt would be refused, and reported as a violation, on every page load. Say so up front:
 * the interpreted path is the one that runs under the policy anyway.
 */
z.config({ jitless: true });

// ── Primitives ────────────────────────────────────────────────────

const isWholeNumber = (v: unknown): boolean => typeof v === 'number' && Number.isSafeInteger(v);

const wholeSx = z.custom<Sx>(isWholeNumber, { error: 'expected a whole number of sixteenths' });

/** `19200 sixteenths (100 ft)`. */
const inFeet = (limit: number): string => `${limit} sixteenths (${limit / 192} ft)`;

/**
 * A coordinate: a whole number of sixteenths, within `MAX_POSITION` of the wall's corner
 * either way. Checks stop at the first that fails, so one bad number gives one message.
 */
const sxSchema = wholeSx.superRefine((v, ctx) => {
  if (Math.abs(v) > MAX_POSITION) ctx.addIssue({ code: 'custom', message: `must be within ${inFeet(MAX_POSITION)} of the wall’s corner` });
});

/** A whole number of sixteenths from `min` (0, or 1 for "above zero") up to `max`. */
const boundedSx = (min: 0 | 1, max: number) =>
  wholeSx.superRefine((v, ctx) => {
    if (v < min) ctx.addIssue({ code: 'custom', message: min === 0 ? 'must not be negative' : 'must be greater than zero' });
    else if (v > max) ctx.addIssue({ code: 'custom', message: `must be at most ${inFeet(max)}` });
  });

/** A distance that may be zero: trim, a casing, a depth, a gap. */
const sizeSchema = boundedSx(0, MAX_LENGTH);
/** The size of something that is there: a wall, a piece, a wall feature. */
const extentSchema = boundedSx(1, MAX_LENGTH);
/** A band round a piece: moulding, mat border, floater frame, bezel. */
const bandSchema = boundedSx(0, MAX_BAND);
/** A spacing rule. */
const constraintSchema = boundedSx(0, MAX_CONSTRAINT);

/** A piece's or wall feature's label, a group's name, the wall's name. */
const labelSchema = z.string().max(MAX_LABEL_LENGTH, { error: `must be at most ${MAX_LABEL_LENGTH} characters` });

const HEX_COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const PALETTE_IDS: readonly string[] = [...new Set([...FRAME_COLORS, ...MAT_COLORS].map((c) => c.id))];

/**
 * A frame, mat or floater colour as `resolveColor` reads it (`doc/framing.ts`): a palette
 * id, or the hex string of a custom colour. Anything else would be drawn grey, silently.
 */
const colorSchema = z.string().refine((v) => PALETTE_IDS.includes(v) || HEX_COLOR.test(v), {
  error: `expected a palette colour (${PALETTE_IDS.join(', ')}) or a hex colour like #8a6f4d`,
});

/**
 * The wall's colour. It is not looked up in a palette: the canvas and the PNG export use
 * the stored string as the fill, so only a hex colour is let through.
 */
const wallColorSchema = z.string().refine((v) => HEX_COLOR.test(v), { error: 'expected a hex colour like #f4f1ea' });

/** At most `max` entries, said in the app's words. */
const atMost = (max: number, what: string) => (record: Record<string, unknown>, ctx: z.RefinementCtx): void => {
  const n = Object.keys(record).length;
  if (n > max) ctx.addIssue({ code: 'custom', message: `has ${n} ${what}; a wall holds at most ${max}` });
};

const idSchema = <T extends string>() =>
  z.custom<T>((v) => typeof v === 'string' && v.length > 0, { error: 'expected a non-empty id string' });

const docIdSchema = idSchema<DocId>();
const itemIdSchema = idSchema<ItemId>();
const fixtureIdSchema = idSchema<FixtureId>();
const groupIdSchema = idSchema<GroupId>();
const areaIdSchema = idSchema<AreaId>();

/** Where a piece or a wall feature is, and its size: it has one. */
const rectSchema = z.strictObject({ x: sxSchema, y: sxSchema, w: extentSchema, h: extentSchema });
/** A rect that may be empty: the unused layout zone, a marker behind a TV. */
const looseRectSchema = z.strictObject({ x: sxSchema, y: sxSchema, w: sizeSchema, h: sizeSchema });

const timestampSchema = z.iso.datetime({ error: 'expected an ISO 8601 UTC timestamp' });
const seedSchema = z.int({ error: 'expected a whole number' });
const layoutModeSchema = z.enum(['grid', 'row', 'salon', 'symmetric', 'mixed', 'organic']);
const lookIdSchema = z.enum(['mid-century-modern', 'minimal', 'japandi', 'organic-modern', 'eclectic-salon', 'industrial', 'boho', 'traditional-grandmillennial', 'modern-farmhouse']);
const wallLookSchema = z.strictObject({
  styleId: lookIdSchema.nullable(),
  layout: z.enum(['grid', 'mixed', 'organic', 'row', 'symmetric']),
  size: z.enum(['smaller', 'medium', 'larger']),
  density: z.enum(['airy', 'balanced', 'packed']).nullable(),
  gap: sxSchema,
});

// ── Wall, constraints, fixtures ───────────────────────────────────

const wallSchema = z.strictObject({
  width: extentSchema,
  heightLeft: extentSchema,
  heightRight: extentSchema,
  color: wallColorSchema,
  trim: z.strictObject({
    baseboard: z.strictObject({ height: sizeSchema, keepOut: z.boolean() }).nullable(),
    crown: z.strictObject({ depth: sizeSchema, keepOut: z.boolean() }).nullable(),
    chairRail: z
      .strictObject({
        height: sizeSchema,
        thickness: sizeSchema,
        mode: z.enum(['rail', 'wainscot']),
        keepOut: z.boolean(),
      })
      .nullable(),
  }),
});

const constraintsSchema = z.strictObject({
  minGap: constraintSchema,
  edgeMargin: constraintSchema,
  ceilingMargin: constraintSchema,
  fixtureClearance: constraintSchema,
  centerlineHeight: constraintSchema,
});

// Geometry's `Fixture.id` is a plain string; the record key is what carries the `FixtureId` brand.
const fixtureOwnIdSchema = z.string().min(1, { error: 'expected a non-empty id string' });

const FIXTURE_TYPES = ['door', 'window', 'fixture', 'stairs'] as const;
const DOOR_STYLES = ['hinged', 'folding', 'double-folding'] as const;

const fixtureSchema = z.discriminatedUnion(
  'type',
  [
    z.strictObject({
      type: z.literal('door'),
      id: fixtureOwnIdSchema,
      label: labelSchema,
      x: sxSchema,
      width: extentSchema,
      height: extentSchema,
      casingWidth: sizeSchema,
      // Additive and optional: a door saved before folding doors existed has no `style`.
      style: z.enum(DOOR_STYLES, { error: `expected one of ${DOOR_STYLES.join(', ')}` }).optional(),
    }),
    z.strictObject({
      type: z.literal('window'),
      id: fixtureOwnIdSchema,
      label: labelSchema,
      x: sxSchema,
      sillHeight: sizeSchema,
      width: extentSchema,
      height: extentSchema,
      casingWidth: sizeSchema,
    }),
    z.strictObject({
      type: z.literal('fixture'),
      id: fixtureOwnIdSchema,
      label: labelSchema,
      preset: z.string(),
      shape: z.enum(['rect', 'circle']),
      rect: rectSchema,
    }),
    z.strictObject({
      type: z.literal('stairs'),
      id: fixtureOwnIdSchema,
      label: labelSchema,
      rises: z.enum(['right', 'left']),
      x: sxSchema,
      baseHeight: sizeSchema,
      riserHeight: extentSchema,
      treadDepth: extentSchema,
      nosing: sizeSchema,
      steps: z.int({ error: 'expected a whole number' }).min(1).max(STAIRS_LIMITS.steps.max),
      landings: z
        .array(z.strictObject({ afterStep: z.int({ error: 'expected a whole number' }).min(1), depth: extentSchema }))
        .max(STAIRS_LIMITS.steps.max)
        .readonly(),
      skirt: z.strictObject({ height: extentSchema }).nullable(),
      rail: z.strictObject({ height: extentSchema }).nullable(),
    }),
  ],
  { error: (issue) => unknownTypeMessage('fixture', FIXTURE_TYPES, issue) },
);

// ── Items ─────────────────────────────────────────────────────────

const hangPointSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.enum(['wire', 'sawtooth', 'dring', 'keyhole', 'bracket']),
    x: sxSchema,
    drop: sxSchema,
    nailRise: sxSchema,
  }),
  z.strictObject({ kind: z.literal('cleat'), x: sxSchema, drop: sxSchema, length: sizeSchema }),
  z.strictObject({
    kind: z.literal('mount'),
    x: sxSchema,
    drop: sxSchema,
    plateW: sizeSchema,
    plateH: sizeSchema,
  }),
]);

const itemBase = {
  id: itemIdSchema,
  rect: rectSchema,
  rotation: z.union([z.literal(0), z.literal(90)], { error: 'expected 0 or 90' }),
  locked: z.boolean(),
  mountFixed: z.boolean(),
  groupId: groupIdSchema.nullable(),
  parentId: itemIdSchema.nullable(),
  label: labelSchema,
  depth: sizeSchema.nullable(),
  hangPoints: z.array(hangPointSchema),
  // Additive and optional: a piece saved before the shopping list existed has no `owned`.
  owned: z.boolean({ error: 'expected true or false' }).optional(),
};

const matSchema = z.strictObject({
  color: colorSchema,
  top: bandSchema,
  side: bandSchema,
  bottom: bandSchema,
});

/** The product a frame came from (`ProductRef`). The link is shown and followed, so only https is let through. */
const productRefSchema = z.strictObject({
  id: z.string().min(1, { error: 'must not be empty' }).max(1000, { error: 'must be at most 1000 characters' }),
  retailer: labelSchema,
  product: labelSchema,
  finish: labelSchema,
  sizeLabel: labelSchema,
  priceCents: z
    .number({ error: 'expected a whole number of cents, or null' })
    .int({ error: 'expected a whole number of cents' })
    .min(0, { error: 'must not be negative' })
    .max(10_000_000, { error: 'must be at most 10000000 cents' })
    .nullable(),
  url: z
    .string({ error: 'expected a link' })
    .max(2000, { error: 'must be at most 2000 characters' })
    .regex(/^https:\/\//, { error: 'expected an https:// link' }),
  // Additive and optional: present only when true.
  sharedListing: z.literal(true, { error: 'expected true, or leave it out' }).optional(),
});

/** A frame's photo: only a JPEG or PNG held in the document itself, never a link to anywhere. */
export const photoSchema = z
  .string()
  .max(MAX_PHOTO_LENGTH, { error: 'the photo is too large' })
  .regex(/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/]+=*$/, { error: 'expected a JPEG or PNG photo' });

const unitFraction = z.number().min(0).max(1);

const ITEM_TYPES = ['frame', 'canvas', 'mirror', 'tv', 'shelf', 'object'] as const;

const itemSchema = z.discriminatedUnion(
  'type',
  [
    z.strictObject({
      ...itemBase,
      type: z.literal('frame'),
      frameWidth: bandSchema,
      frameColor: colorSchema,
      mat: matSchema.nullable(),
      sizePreset: z.string().nullable(),
      // Additive and optional: a frame is generic unless it names the product it came from.
      productRef: productRefSchema.optional(),
      // Additive and optional (version 5): what a frame Fill the wall added is for, and the print it takes.
      holds: z.enum(['photo', 'art'], { error: 'expected photo or art' }).optional(),
      printSize: z.strictObject({ w: extentSchema, h: extentSchema }).optional(),
      photo: photoSchema.nullable().optional(),
    }),
    z.strictObject({
      ...itemBase,
      type: z.literal('canvas'),
      floater: z.strictObject({ width: bandSchema, color: colorSchema }).nullable(),
    }),
    z.strictObject({
      ...itemBase,
      type: z.literal('mirror'),
      shape: z.enum(['rect', 'round', 'oval']),
      frameWidth: bandSchema,
      frameColor: colorSchema,
    }),
    z.strictObject({
      ...itemBase,
      type: z.literal('tv'),
      diagonalInches: z
        .number()
        .positive({ error: 'must be greater than zero' })
        .max(MAX_DIAGONAL_INCHES, { error: `must be at most ${MAX_DIAGONAL_INCHES} inches` }),
      bezel: bandSchema,
      mount: z.enum(['flat', 'tilt']),
      utility: z
        .strictObject({ kind: z.enum(['outlet', 'cableBox']), offset: looseRectSchema })
        .nullable(),
    }),
    z.strictObject({
      ...itemBase,
      type: z.literal('shelf'),
      childIds: z.array(itemIdSchema),
      childGap: sizeSchema,
    }),
    z.strictObject({
      ...itemBase,
      type: z.literal('object'),
      shape: z.enum(['rect', 'circle', 'ellipse', 'roundedRect', 'polygon', 'arch', 'capsule', 'radial', 'freeform']),
      cornerRadius: sizeSchema.nullable(),
      points: z.array(z.tuple([unitFraction, unitFraction]).readonly()).readonly().nullable(),
      catalogRef: z
        .strictObject({
          id: z.string().min(1).max(200),
          category: z.enum(WALL_OBJECT_CATEGORIES),
          name: labelSchema,
          coreRatio: z.number().min(0).max(1).nullable(),
        })
        .nullable(),
      colorFamily: z.enum(COLOR_FAMILIES).nullable(),
    }),
  ],
  { error: (issue) => unknownTypeMessage('item', ITEM_TYPES, issue) },
);

function unknownTypeMessage(
  what: string,
  known: readonly string[],
  issue: { code?: string; input?: unknown },
): string | undefined {
  // Only the "no member has this discriminator" case; anything else keeps zod's own message.
  if (issue.code !== 'invalid_union' || !isPlainObject(issue.input)) return undefined;
  const got = issue.input['type'];
  const shown = got === undefined ? 'missing' : JSON.stringify(got);
  return `unknown ${what} type ${shown}; expected one of ${known.join(', ')}`;
}

// ── Groups, zone, hang guide ──────────────────────────────────────

const groupSchema = z.strictObject({
  id: groupIdSchema,
  name: labelSchema,
  // Item and group ids are both plain strings at runtime; which one each is gets resolved
  // against the doc in `integrityIssues`. One member is let through (see the top of this file).
  memberIds: z.array(idSchema<ItemId | GroupId>()).min(1, { error: 'a group must have at least one member' }),
  parentGroupId: groupIdSchema.nullable(),
  locked: z.boolean(),
  layoutMode: layoutModeSchema.nullable(),
  layoutSeed: seedSchema,
});

const areaSchema = z.strictObject({
  id: areaIdSchema,
  name: labelSchema,
  rect: rectSchema,
  kind: z.enum(['layout', 'clear']),
  layoutMode: layoutModeSchema.nullable(),
  layoutSeed: seedSchema,
  gap: constraintSchema.nullable(),
});

const zoneSchema = z.strictObject({
  source: z.enum(['auto', 'manual']),
  rect: looseRectSchema.nullable(),
  lastMode: layoutModeSchema.nullable(),
  seed: seedSchema,
  gridGap: z.strictObject({ x: sizeSchema, y: sizeSchema }).nullable(),
  followStairs: z.boolean().optional(),
});

const REFERENCE_EDGE = /^(wall:(left|right)|.+:casing-(left|right))$/;
const referenceEdgeSchema = z.custom<ReferenceEdge>(
  (v) => typeof v === 'string' && REFERENCE_EDGE.test(v),
  { error: 'expected "wall:left", "wall:right" or "<fixture id>:casing-left|right"' },
);

const hangGuideSchema = z.strictObject({
  reference: z.union([z.literal('auto'), referenceEdgeSchema]),
  overrides: z.record(itemIdSchema, referenceEdgeSchema),
  precision: z.union([z.literal(8), z.literal(16)], { error: 'expected 8 or 16' }),
});

/** Per-object position references, keyed by item or fixture id. An id nothing has is tolerated. */
const positionRefsSchema = z.record(
  idSchema<string>(),
  z.strictObject({
    x: z.optional(z.enum(['left', 'right', 'center'], { error: 'expected "left", "right" or "center"' })),
    y: z.optional(z.enum(['floor', 'ceiling', 'center'], { error: 'expected "floor", "ceiling" or "center"' })),
  }),
);

// ── Document ──────────────────────────────────────────────────────

const docShape = z.strictObject({
  schemaVersion: z.literal(10),
  setup: z.enum(['pending', 'done'], { error: 'expected "pending" or "done"' }),
  id: docIdSchema,
  name: labelSchema,
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  displayUnit: z.enum(['imperial', 'metric']),
  look: wallLookSchema,
  wall: wallSchema,
  constraints: constraintsSchema,
  fixtures: z.record(fixtureIdSchema, fixtureSchema).superRefine(atMost(MAX_FIXTURES, 'wall features')),
  items: z.record(itemIdSchema, itemSchema).superRefine(atMost(MAX_ITEMS, 'pieces')),
  itemOrder: z.array(itemIdSchema),
  unplaced: z.record(itemIdSchema, itemSchema).superRefine(atMost(MAX_ITEMS, 'pieces')),
  unplacedOrder: z.array(itemIdSchema),
  groups: z.record(groupIdSchema, groupSchema).superRefine(atMost(MAX_GROUPS, 'groups')),
  areas: z.record(areaIdSchema, areaSchema).superRefine(atMost(MAX_AREAS, 'areas')),
  areaOrder: z.array(areaIdSchema),
  zone: zoneSchema,
  hangGuide: hangGuideSchema,
  positionRefs: z.optional(positionRefsSchema),
});

export const wallDocSchema = docShape.superRefine((doc, ctx) => {
  for (const issue of integrityIssues(doc)) {
    ctx.addIssue({ code: 'custom', path: issue.path, message: issue.message });
  }
});

// Compile-time check that the schema and the hand-written model describe the same thing.
type Assert<T extends true> = T;
export type SchemaMatchesWallDoc = Assert<z.infer<typeof wallDocSchema> extends WallDoc ? true : false>;
export type WallDocMatchesSchema = Assert<WallDoc extends z.infer<typeof wallDocSchema> ? true : false>;

// ── Cross-reference checks ────────────────────────────────────────

interface IntegrityIssue {
  path: Array<string | number>;
  message: string;
}

/** Own-property lookup, so an id such as "constructor" can't resolve to something inherited. */
function lookup<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

function duplicates(ids: readonly string[]): Set<string> {
  const seen = new Set<string>();
  const dupes = new Set<string>();
  for (const id of ids) (seen.has(id) ? dupes : seen).add(id);
  return dupes;
}

/**
 * Checks the references between parts of a structurally valid doc. Exported for callers that
 * build docs in code and want the same guarantees without a full parse.
 */
export function integrityIssues(doc: WallDoc): IntegrityIssue[] {
  const issues: IntegrityIssue[] = [];
  const add = (path: Array<string | number>, message: string): void => {
    issues.push({ path, message });
  };

  const items: Readonly<Record<string, GalleryItem>> = doc.items;
  const groups: Readonly<Record<string, Group>> = doc.groups;

  // Record keys repeat each entry's id.
  for (const name of ['fixtures', 'items', 'unplaced', 'groups', 'areas'] as const) {
    for (const [key, entry] of Object.entries(doc[name])) {
      if (entry.id !== key) {
        add([name, key, 'id'], `id "${entry.id}" does not match its key "${key}"`);
      }
    }
  }

  // Stairs: at most one flight on a wall, and its landings each on a step of their own between the first and the last.
  const flights = Object.entries(doc.fixtures).filter(([, f]) => f.type === 'stairs');
  for (const [key] of flights.slice(1)) add(['fixtures', key], 'a wall has at most one flight of stairs');
  for (const [key, f] of flights) {
    if (f.type !== 'stairs') continue;
    const seen = new Set<number>();
    f.landings.forEach((l, i) => {
      if (l.afterStep >= f.steps) add(['fixtures', key, 'landings', i, 'afterStep'], `a landing comes after step 1 to ${f.steps - 1} of ${f.steps}`);
      else if (seen.has(l.afterStep)) add(['fixtures', key, 'landings', i, 'afterStep'], `two landings after step ${l.afterStep}`);
      seen.add(l.afterStep);
    });
  }

  // One id names one thing: `positionRefs` and a group's `memberIds` are keyed by an id of
  // any kind, and could not tell a piece from a wall feature or a group that shared one.
  const KINDS = { items: 'a piece', unplaced: 'a piece', fixtures: 'a wall feature', groups: 'a group' } as const;
  for (const name of ['fixtures', 'groups', 'areas', 'unplaced'] as const) {
    for (const key of Object.keys(doc[name])) {
      const others =
        name === 'areas'
          ? (['items', 'unplaced', 'fixtures', 'groups'] as const)
          : name === 'unplaced'
            ? (['fixtures', 'groups'] as const)
            : (['items', 'unplaced', 'fixtures'] as const);
      const clash = others.find((other) => other !== name && Object.hasOwn(doc[other], key));
      if (clash !== undefined) add([name, key, 'id'], `"${key}" is also the id of ${KINDS[clash]}; ids must be unique across pieces, wall features, groups and areas`);
    }
  }

  // itemOrder is exactly the item ids, once each.
  const inOrder = new Set<string>(doc.itemOrder);
  const repeated = duplicates(doc.itemOrder);
  doc.itemOrder.forEach((id, i) => {
    if (lookup(items, id) === undefined) add(['itemOrder', i], `refers to "${id}", which is not an item`);
  });
  for (const id of repeated) add(['itemOrder'], `lists item "${id}" more than once`);
  for (const id of Object.keys(items)) {
    if (!inOrder.has(id)) add(['itemOrder'], `is missing item "${id}"`);
  }

  // My frames: a piece is on the wall or not, never both; each one not on the wall is owned,
  // in no group, on no shelf and not locked; unplacedOrder is exactly the unplaced ids, once
  // each; and pieces on and off the wall are counted together against the limit.
  for (const [key, item] of Object.entries(doc.unplaced)) {
    if (lookup(items, key) !== undefined) add(['unplaced', key], `"${key}" is also on the wall; a piece is in items or unplaced, not both`);
    if (item.owned !== true) add(['unplaced', key, 'owned'], 'a piece that is not on the wall must be owned');
    if (item.groupId !== null) add(['unplaced', key, 'groupId'], 'a piece that is not on the wall cannot be in a group');
    if (item.parentId !== null) add(['unplaced', key, 'parentId'], 'a piece that is not on the wall cannot stand on a shelf');
    if (item.locked) add(['unplaced', key, 'locked'], 'a piece that is not on the wall cannot be locked');
  }
  const heldCount = Object.keys(items).length + Object.keys(doc.unplaced).length;
  if (heldCount > MAX_ITEMS && Object.keys(items).length <= MAX_ITEMS && Object.keys(doc.unplaced).length <= MAX_ITEMS) {
    add(['unplaced'], `a wall holds at most ${MAX_ITEMS} pieces, on the wall and off it together`);
  }
  const unplacedIds = new Set<string>(doc.unplacedOrder);
  doc.unplacedOrder.forEach((id, i) => {
    if (lookup(doc.unplaced, id) === undefined) add(['unplacedOrder', i], `refers to "${id}", which is not an unplaced piece`);
  });
  for (const id of duplicates(doc.unplacedOrder)) add(['unplacedOrder'], `lists unplaced piece "${id}" more than once`);
  for (const id of Object.keys(doc.unplaced)) {
    if (!unplacedIds.has(id)) add(['unplacedOrder'], `is missing unplaced piece "${id}"`);
  }

  // areaOrder is exactly the area ids, once each.
  const areaIds = new Set<string>(doc.areaOrder);
  doc.areaOrder.forEach((id, i) => {
    if (!Object.hasOwn(doc.areas, id)) add(['areaOrder', i], `refers to "${id}", which is not an area`);
  });
  for (const id of duplicates(doc.areaOrder)) add(['areaOrder'], `lists area "${id}" more than once`);
  for (const id of Object.keys(doc.areas)) {
    if (!areaIds.has(id)) add(['areaOrder'], `is missing area "${id}"`);
  }

  // Groups: members exist, appear once, point back at the group, and nest one level at most.
  for (const [gid, group] of Object.entries(groups)) {
    for (const id of duplicates(group.memberIds)) {
      add(['groups', gid, 'memberIds'], `lists member "${id}" more than once`);
    }
    group.memberIds.forEach((memberId, i) => {
      const path = ['groups', gid, 'memberIds', i];
      const memberItem = lookup(items, memberId);
      const memberGroup = lookup(groups, memberId);
      if (memberGroup !== undefined) {
        if (memberId === gid) {
          add(path, 'a group cannot contain itself');
        } else if (group.parentGroupId !== null) {
          add(
            path,
            `group "${gid}" is inside group "${group.parentGroupId}" and so cannot contain group "${memberId}" (groups nest one level only)`,
          );
        }
        if (memberGroup.parentGroupId !== gid) {
          add(path, `group "${memberId}" is listed here but its parentGroupId is ${show(memberGroup.parentGroupId)}`);
        }
      } else if (memberItem !== undefined) {
        if (memberItem.groupId !== gid) {
          add(path, `item "${memberId}" is listed here but its groupId is ${show(memberItem.groupId)}`);
        }
      } else {
        add(path, `refers to "${memberId}", which is neither an item nor a group`);
      }
    });

    if (group.parentGroupId !== null) {
      const parent = lookup(groups, group.parentGroupId);
      if (parent === undefined) {
        add(['groups', gid, 'parentGroupId'], `refers to group "${group.parentGroupId}", which does not exist`);
      } else if (!parent.memberIds.some((id) => id === gid)) {
        add(['groups', gid, 'parentGroupId'], `group "${group.parentGroupId}" does not list "${gid}" as a member`);
      }
    }
  }

  // Items: groupId and parentId agree with the group or shelf that lists them.
  for (const [id, item] of Object.entries(items)) {
    if (item.groupId !== null) {
      const group = lookup(groups, item.groupId);
      if (group === undefined) {
        add(['items', id, 'groupId'], `refers to group "${item.groupId}", which does not exist`);
      } else if (!group.memberIds.some((m) => m === id)) {
        add(['items', id, 'groupId'], `group "${item.groupId}" does not list "${id}" as a member`);
      }
    }

    if (item.parentId !== null) {
      const parent = lookup(items, item.parentId);
      if (parent === undefined) {
        add(['items', id, 'parentId'], `refers to item "${item.parentId}", which does not exist`);
      } else if (parent.type !== 'shelf') {
        add(['items', id, 'parentId'], `refers to "${item.parentId}", which is a ${parent.type}, not a shelf`);
      } else if (!parent.childIds.includes(item.id)) {
        add(['items', id, 'parentId'], `shelf "${item.parentId}" does not list "${id}" as a child`);
      }
      if (item.type === 'shelf') {
        add(['items', id, 'parentId'], 'a shelf cannot sit on another shelf');
      }
    }

    if (item.type === 'shelf') {
      for (const childId of duplicates(item.childIds)) {
        add(['items', id, 'childIds'], `lists child "${childId}" more than once`);
      }
      item.childIds.forEach((childId, i) => {
        const child = lookup(items, childId);
        if (child === undefined) {
          add(['items', id, 'childIds', i], `refers to "${childId}", which is not an item`);
        } else if (child.parentId !== id) {
          add(
            ['items', id, 'childIds', i],
            `item "${childId}" is listed here but its parentId is ${show(child.parentId)}`,
          );
        }
      });
    }
  }

  return issues;
}

const show = (id: string | null): string => (id === null ? 'null' : `"${id}"`);

// ── parseDoc ──────────────────────────────────────────────────────

export type ParseDocResult = { ok: true; doc: WallDoc } | { ok: false; errors: string[] };

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** `items.abc.rect.x`, `itemOrder[2]`; `document` for the root. */
function formatPath(path: readonly PropertyKey[]): string {
  let out = '';
  for (const key of path) {
    if (typeof key === 'number') out += `[${key}]`;
    else out += out === '' ? String(key) : `.${String(key)}`;
  }
  return out === '' ? 'document' : out;
}

/** Validates an already-migrated value. Never throws. */
export function parseDoc(input: unknown): ParseDocResult {
  const result = wallDocSchema.safeParse(input);
  if (result.success) return { ok: true, doc: result.data };
  const errors = result.error.issues.map((issue) => `${formatPath(issue.path)}: ${issue.message}`);
  return { ok: false, errors: [...new Set(errors)] };
}
