/**
 * Schema migrations. A saved doc carries `schemaVersion`; `migrate` brings it up to
 * `CURRENT_SCHEMA_VERSION` one step at a time before it is validated.
 *
 * To change the doc shape: bump `CURRENT_SCHEMA_VERSION`, append a step to `MIGRATIONS`
 * and add a fixture test (docs/PLAN.md section 3).
 */

export const CURRENT_SCHEMA_VERSION = 10;

/** A raw, not yet validated document object. */
export type RawDoc = Record<string, unknown>;

export interface MigrationStep {
  /** The version this step reads. It produces version `from + 1`. */
  readonly from: number;
  readonly migrate: (raw: RawDoc) => RawDoc;
}

/**
 * Ordered by `from`.
 *
 * 1 → 2 changes no data. Three optional fields were added to version 1 without a bump:
 * `positionRefs` on the doc (which edge a position field measures from), `style` on a door
 * (hinged, folding, double-folding) and `owned` on a piece (the shopping list). The schema
 * is strict, so a build from before a field existed called a wall that had it "damaged".
 * Version 2 is the first that names all three: from here on such a build says "saved by a
 * newer version of Salon" instead. A version 1 wall may hold any of the three or none of
 * them, and is valid as version 2 either way, so the step only moves the number.
 *
 * 2 → 3 adds layout areas: `areas` and `areaOrder` on the doc, both empty, and
 * `constraints.ceilingMargin` (how far auto-arrange keeps clear of the ceiling), set to the
 * wall's own `edgeMargin` so a saved wall is arranged exactly as it was before.
 *
 * 3 → 4 adds `productRef` on a frame, optional: no data changes. It names the retailer
 * product the frame came from, and inside it `sharedListing` (true, or absent) for a finish whose
 * price and link are a listing shared with other finishes (version 4 had not shipped when that
 * was added). A version 3 wall has neither, and is valid as version 4 as it stands, so the
 * step only moves the number.
 * Any later addition to the doc, optional or not, takes a version of its own.
 *
 * 4 → 5 adds `holds` (photo or art) and `printSize` on a frame, both optional: no data
 * changes. Fill the wall sets them on the frames it adds. A version 4 wall has neither, and
 * is valid as version 5 as it stands, so the step only moves the number.
 *
 * 5 → 6 adds the stairs wall feature (a `stairs` fixture) and `followStairs` on the layout
 * zone, both optional: no data changes. A version 5 wall has neither, and is valid as version
 * 6 as it stands. The step only moves the number so that a build from before stairs says
 * "saved by a newer version of Salon" on a stairs wall, instead of calling it damaged.
 *
 * 6 → 7 adds the wall-objects catalogue to an object: `catalogRef` (the catalogue piece it
 * is, a snapshot) and `colorFamily`, both required and nullable, and four shapes (`arch`,
 * `capsule`, `radial`, `freeform`). Every object in a version 6 wall is generic, so the step
 * gives each one `catalogRef: null` and `colorFamily: null`; no other item changes.
 *
 * 7 → 8 adds `look` on the doc (Style, Layout, Size, Density and the gap) and renames the
 * `salon` layout to `organic`. The look starts from what the wall already says: its layout is
 * the zone's last mode, its gap the constraints' `minGap` (a preset's density when it equals
 * one, otherwise none). Style is unset and size is `larger`.
 *
 * 8 → 9 adds `setup` on the doc: `pending` while the wall is still being set up (it opens in
 * onboarding), `done` once it has been. Every wall saved before this was planned without
 * setup, so the step gives it `done`.
 *
 * 9 → 10 adds `unplaced` and `unplacedOrder` on the doc, the pieces a person owns that are not
 * on the wall (My frames). They are one addition. Every wall saved before this kept only what
 * was on it, so the step gives it none.
 */
export const MIGRATIONS: readonly MigrationStep[] = [
  { from: 1, migrate: (raw) => raw },
  { from: 2, migrate: addAreas },
  { from: 3, migrate: (raw) => raw },
  { from: 4, migrate: (raw) => raw },
  { from: 5, migrate: (raw) => raw },
  { from: 6, migrate: addObjectCatalogFields },
  { from: 7, migrate: addWallLook },
  { from: 8, migrate: (raw) => ({ ...raw, setup: 'done' }) },
  { from: 9, migrate: (raw) => ({ ...raw, unplaced: {}, unplacedOrder: [] }) },
];

/** A constraints value that is not an object is left for the schema to refuse. */
function addAreas(raw: RawDoc): RawDoc {
  const constraints = raw['constraints'];
  const next: RawDoc = { ...raw, areas: {}, areaOrder: [] };
  if (isRawDoc(constraints)) next['constraints'] = { ...constraints, ceilingMargin: constraints['edgeMargin'] };
  return next;
}

/**
 * Gives every object item `catalogRef: null` and `colorFamily: null`, each only where the key
 * is absent. An items value that is not an object is left for the schema to refuse.
 */
function addObjectCatalogFields(raw: RawDoc): RawDoc {
  const items = raw['items'];
  if (!isRawDoc(items)) return raw;
  const nextItems: RawDoc = {};
  for (const [id, item] of Object.entries(items)) {
    if (isRawDoc(item) && item['type'] === 'object') {
      nextItems[id] = {
        ...item,
        ...(!('catalogRef' in item) && { catalogRef: null }),
        ...(!('colorFamily' in item) && { colorFamily: null }),
      };
    } else {
      nextItems[id] = item;
    }
  }
  return { ...raw, items: nextItems };
}

const DENSITY_BY_GAP_INCHES: Readonly<Record<number, string>> = { 6: 'airy', 4: 'balanced', 2: 'packed' };
const LOOK_LAYOUTS: ReadonlySet<unknown> = new Set(['grid', 'mixed', 'organic', 'row', 'symmetric']);

const unsalon = (mode: unknown): unknown => (mode === 'salon' ? 'organic' : mode);

function renameSalon(record: unknown): unknown {
  if (!isRawDoc(record)) return record;
  const next: RawDoc = {};
  for (const [id, entry] of Object.entries(record)) {
    next[id] = isRawDoc(entry) && 'layoutMode' in entry ? { ...entry, layoutMode: unsalon(entry['layoutMode']) } : entry;
  }
  return next;
}

/** Adds `look`, and rewrites `salon` to `organic` in the zone, every area and every group. */
function addWallLook(raw: RawDoc): RawDoc {
  const zone = raw['zone'];
  const constraints = raw['constraints'];
  const lastMode = isRawDoc(zone) ? unsalon(zone['lastMode']) : null;
  const minGap = isRawDoc(constraints) ? constraints['minGap'] : undefined;
  const gap = typeof minGap === 'number' ? minGap : 64;
  const density = DENSITY_BY_GAP_INCHES[gap / 16] ?? null;
  const next: RawDoc = {
    ...raw,
    look: {
      styleId: null,
      layout: LOOK_LAYOUTS.has(lastMode) ? lastMode : 'mixed',
      size: 'larger',
      density,
      gap,
    },
  };
  if (isRawDoc(zone)) next['zone'] = { ...zone, ...('lastMode' in zone && { lastMode }) };
  if ('areas' in raw) next['areas'] = renameSalon(raw['areas']);
  if ('groups' in raw) next['groups'] = renameSalon(raw['groups']);
  return next;
}

export class MigrationError extends Error {
  override readonly name = 'MigrationError';
}

function isRawDoc(v: unknown): v is RawDoc {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Builds a `migrate` function for a list of steps. The steps must be contiguous and end at
 * `currentVersion`; that is checked here, once, so a gap is a startup error and not a
 * surprise when an old wall is opened.
 */
export function createMigrator(
  steps: readonly MigrationStep[],
  currentVersion: number,
): (raw: unknown) => unknown {
  const ordered = [...steps].sort((a, b) => a.from - b.from);
  const oldest = ordered[0]?.from ?? currentVersion;
  ordered.forEach((step, i) => {
    if (step.from !== oldest + i) {
      throw new MigrationError(`Migration steps are not contiguous: expected a step from version ${oldest + i}`);
    }
  });
  if (oldest + ordered.length !== currentVersion) {
    throw new MigrationError(
      `Migration steps end at version ${oldest + ordered.length}, but the current version is ${currentVersion}`,
    );
  }

  return (raw) => {
    if (!isRawDoc(raw)) throw new MigrationError('This is not a Salon wall: expected a JSON object');
    const version = raw['schemaVersion'];
    if (typeof version !== 'number' || !Number.isInteger(version)) {
      throw new MigrationError('This is not a Salon wall: schemaVersion is missing or not a whole number');
    }
    if (version > currentVersion) {
      throw new MigrationError(
        `This wall was saved by a newer version of Salon (schemaVersion ${version}; this version reads up to ${currentVersion})`,
      );
    }
    if (version < oldest) {
      throw new MigrationError(`schemaVersion ${version} is too old to open (oldest supported is ${oldest})`);
    }

    let doc = raw;
    for (const step of ordered.slice(version - oldest)) {
      doc = { ...step.migrate(doc), schemaVersion: step.from + 1 };
    }
    return doc;
  };
}

const migrateCurrent = createMigrator(MIGRATIONS, CURRENT_SCHEMA_VERSION);

/**
 * Upgrades a raw doc to the current schema version. Throws `MigrationError` when the input
 * is not a doc, has no usable `schemaVersion`, or comes from a newer version of the app.
 * The result is still unvalidated; pass it to `parseDoc`.
 */
export function migrate(raw: unknown): unknown {
  return migrateCurrent(raw);
}
