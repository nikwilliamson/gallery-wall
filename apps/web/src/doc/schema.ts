/**
 * Runtime validation for `WallDoc`. Everything entering the app from outside (JSON import,
 * IndexedDB) goes through `parseDoc`, which checks both the shape and the cross-references
 * (ids, z-order, groups, shelves) that the rest of the app relies on.
 */
import { z } from 'zod';
import type {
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

// ── Primitives ────────────────────────────────────────────────────

const isWholeNumber = (v: unknown): boolean => typeof v === 'number' && Number.isSafeInteger(v);

/** A coordinate: any whole number of sixteenths. */
const sxSchema = z.custom<Sx>(isWholeNumber, { error: 'expected a whole number of sixteenths' });

/** A size or distance: a whole number of sixteenths that is not negative. */
const sizeSchema = sxSchema.refine((v) => v >= 0, { error: 'must not be negative' });

const idSchema = <T extends string>() =>
  z.custom<T>((v) => typeof v === 'string' && v.length > 0, { error: 'expected a non-empty id string' });

const docIdSchema = idSchema<DocId>();
const itemIdSchema = idSchema<ItemId>();
const fixtureIdSchema = idSchema<FixtureId>();
const groupIdSchema = idSchema<GroupId>();

const rectSchema = z.strictObject({ x: sxSchema, y: sxSchema, w: sizeSchema, h: sizeSchema });

const timestampSchema = z.iso.datetime({ error: 'expected an ISO 8601 UTC timestamp' });
const seedSchema = z.int({ error: 'expected a whole number' });
const layoutModeSchema = z.enum(['grid', 'row', 'salon', 'symmetric']);

// ── Wall, constraints, fixtures ───────────────────────────────────

const wallSchema = z.strictObject({
  width: sizeSchema,
  heightLeft: sizeSchema,
  heightRight: sizeSchema,
  color: z.string(),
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
  minGap: sizeSchema,
  edgeMargin: sizeSchema,
  fixtureClearance: sizeSchema,
  centerlineHeight: sizeSchema,
});

// Geometry's `Fixture.id` is a plain string; the record key is what carries the `FixtureId` brand.
const fixtureOwnIdSchema = z.string().min(1, { error: 'expected a non-empty id string' });

const FIXTURE_TYPES = ['door', 'window', 'fixture'] as const;
const DOOR_STYLES = ['hinged', 'folding', 'double-folding'] as const;

const fixtureSchema = z.discriminatedUnion(
  'type',
  [
    z.strictObject({
      type: z.literal('door'),
      id: fixtureOwnIdSchema,
      label: z.string(),
      x: sxSchema,
      width: sizeSchema,
      height: sizeSchema,
      casingWidth: sizeSchema,
      // Additive and optional: a door saved before folding doors existed has no `style`.
      style: z.enum(DOOR_STYLES, { error: `expected one of ${DOOR_STYLES.join(', ')}` }).optional(),
    }),
    z.strictObject({
      type: z.literal('window'),
      id: fixtureOwnIdSchema,
      label: z.string(),
      x: sxSchema,
      sillHeight: sizeSchema,
      width: sizeSchema,
      height: sizeSchema,
      casingWidth: sizeSchema,
    }),
    z.strictObject({
      type: z.literal('fixture'),
      id: fixtureOwnIdSchema,
      label: z.string(),
      preset: z.string(),
      shape: z.enum(['rect', 'circle']),
      rect: rectSchema,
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
  label: z.string(),
  depth: sizeSchema.nullable(),
  hangPoints: z.array(hangPointSchema),
  // Additive and optional: a piece saved before the shopping list existed has no `owned`.
  owned: z.boolean({ error: 'expected true or false' }).optional(),
};

const matSchema = z.strictObject({
  color: z.string(),
  top: sizeSchema,
  side: sizeSchema,
  bottom: sizeSchema,
});

const unitFraction = z.number().min(0).max(1);

const ITEM_TYPES = ['frame', 'canvas', 'mirror', 'tv', 'shelf', 'object'] as const;

const itemSchema = z.discriminatedUnion(
  'type',
  [
    z.strictObject({
      ...itemBase,
      type: z.literal('frame'),
      frameWidth: sizeSchema,
      frameColor: z.string(),
      mat: matSchema.nullable(),
      sizePreset: z.string().nullable(),
    }),
    z.strictObject({
      ...itemBase,
      type: z.literal('canvas'),
      floater: z.strictObject({ width: sizeSchema, color: z.string() }).nullable(),
    }),
    z.strictObject({
      ...itemBase,
      type: z.literal('mirror'),
      shape: z.enum(['rect', 'round', 'oval']),
      frameWidth: sizeSchema,
      frameColor: z.string(),
    }),
    z.strictObject({
      ...itemBase,
      type: z.literal('tv'),
      diagonalInches: z.number().positive(),
      bezel: sizeSchema,
      mount: z.enum(['flat', 'tilt']),
      utility: z
        .strictObject({ kind: z.enum(['outlet', 'cableBox']), offset: rectSchema })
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
      shape: z.enum(['rect', 'circle', 'ellipse', 'roundedRect', 'polygon']),
      cornerRadius: sizeSchema.nullable(),
      points: z.array(z.tuple([unitFraction, unitFraction]).readonly()).readonly().nullable(),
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
  name: z.string(),
  // Item and group ids are both plain strings at runtime; which one each is gets resolved
  // against the doc in `integrityIssues`.
  memberIds: z.array(idSchema<ItemId | GroupId>()),
  parentGroupId: groupIdSchema.nullable(),
  locked: z.boolean(),
  layoutMode: layoutModeSchema.nullable(),
  layoutSeed: seedSchema,
});

const zoneSchema = z.strictObject({
  source: z.enum(['auto', 'manual']),
  rect: rectSchema.nullable(),
  lastMode: layoutModeSchema.nullable(),
  seed: seedSchema,
  gridGap: z.strictObject({ x: sizeSchema, y: sizeSchema }).nullable(),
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
  schemaVersion: z.literal(1),
  id: docIdSchema,
  name: z.string(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  displayUnit: z.enum(['imperial', 'metric']),
  wall: wallSchema,
  constraints: constraintsSchema,
  fixtures: z.record(fixtureIdSchema, fixtureSchema),
  items: z.record(itemIdSchema, itemSchema),
  itemOrder: z.array(itemIdSchema),
  groups: z.record(groupIdSchema, groupSchema),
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
  for (const name of ['fixtures', 'items', 'groups'] as const) {
    for (const [key, entry] of Object.entries(doc[name])) {
      if (entry.id !== key) {
        add([name, key, 'id'], `id "${entry.id}" does not match its key "${key}"`);
      }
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
