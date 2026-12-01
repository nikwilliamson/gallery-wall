/**
 * Schema migrations. A saved doc carries `schemaVersion`; `migrate` brings it up to
 * `CURRENT_SCHEMA_VERSION` one step at a time before it is validated.
 *
 * To change the doc shape: bump `CURRENT_SCHEMA_VERSION`, append a step to `MIGRATIONS`
 * and add a fixture test (docs/PLAN.md section 3).
 */

export const CURRENT_SCHEMA_VERSION = 1;

/** A raw, not yet validated document object. */
export type RawDoc = Record<string, unknown>;

export interface MigrationStep {
  /** The version this step reads. It produces version `from + 1`. */
  readonly from: number;
  readonly migrate: (raw: RawDoc) => RawDoc;
}

/** Ordered by `from`. Empty while version 1 is the only version there has been. */
export const MIGRATIONS: readonly MigrationStep[] = [];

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
