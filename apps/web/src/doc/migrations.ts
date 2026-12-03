/**
 * Schema migrations. A saved doc carries `schemaVersion`; `migrate` brings it up to
 * `CURRENT_SCHEMA_VERSION` one step at a time before it is validated.
 *
 * To change the doc shape: bump `CURRENT_SCHEMA_VERSION`, append a step to `MIGRATIONS`
 * and add a fixture test (docs/PLAN.md section 3).
 */

export const CURRENT_SCHEMA_VERSION = 5;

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
 */
export const MIGRATIONS: readonly MigrationStep[] = [
  { from: 1, migrate: (raw) => raw },
  { from: 2, migrate: addAreas },
  { from: 3, migrate: (raw) => raw },
  { from: 4, migrate: (raw) => raw },
];

/** A constraints value that is not an object is left for the schema to refuse. */
function addAreas(raw: RawDoc): RawDoc {
  const constraints = raw['constraints'];
  const next: RawDoc = { ...raw, areas: {}, areaOrder: [] };
  if (isRawDoc(constraints)) next['constraints'] = { ...constraints, ceilingMargin: constraints['edgeMargin'] };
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
