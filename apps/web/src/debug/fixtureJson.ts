import { sx, type Rect, type Sx } from '@salon/geometry';
import type { LayoutFixture, LayoutItem, Obstacle } from '@salon/layout';

export type ParseResult =
  | { readonly ok: true; readonly fixture: LayoutFixture }
  | { readonly ok: false; readonly error: string };

/** Thrown internally with the path of the offending value; `parseFixtureJson` turns it into a result. */
class ShapeError extends Error {}

function fail(path: string, expected: string, got: unknown): never {
  const shown = got === undefined ? 'nothing' : JSON.stringify(got);
  throw new ShapeError(`${path}: expected ${expected}, got ${shown}`);
}

function asObject(v: unknown, path: string): Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(path, 'an object', v);
  return v as Record<string, unknown>;
}

function asArray(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) fail(path, 'an array', v);
  return v;
}

function asString(v: unknown, path: string): string {
  if (typeof v !== 'string' || v === '') fail(path, 'a non-empty string', v);
  return v;
}

function asInt(v: unknown, path: string, min?: number): Sx {
  if (typeof v !== 'number' || !Number.isInteger(v)) fail(path, 'a whole number of sixteenths', v);
  if (min !== undefined && v < min) fail(path, `a whole number of at least ${min}`, v);
  return sx(v);
}

function asRect(v: unknown, path: string): Rect {
  const o = asObject(v, path);
  return {
    x: asInt(o.x, `${path}.x`),
    y: asInt(o.y, `${path}.y`),
    w: asInt(o.w, `${path}.w`, 0),
    h: asInt(o.h, `${path}.h`, 0),
  };
}

function uniqueIds(list: ReadonlyArray<{ readonly id: string }>, path: string): void {
  const seen = new Set<string>();
  for (const { id } of list) {
    if (seen.has(id)) throw new ShapeError(`${path}: duplicate id "${id}"`);
    seen.add(id);
  }
}

function asFixture(v: unknown): LayoutFixture {
  const o = asObject(v, 'fixture');
  const items = asArray(o.items, 'items').map((raw, i): LayoutItem => {
    const path = `items[${i}]`;
    const item = asObject(raw, path);
    const base = {
      id: asString(item.id, `${path}.id`),
      w: asInt(item.w, `${path}.w`, 1),
      h: asInt(item.h, `${path}.h`, 1),
    };
    return item.pairKey === undefined ? base : { ...base, pairKey: asString(item.pairKey, `${path}.pairKey`) };
  });
  const obstacles = asArray(o.obstacles, 'obstacles').map((raw, i): Obstacle => {
    const path = `obstacles[${i}]`;
    const obstacle = asObject(raw, path);
    const base = {
      id: asString(obstacle.id, `${path}.id`),
      rect: asRect(obstacle.rect, `${path}.rect`),
      clearance: asInt(obstacle.clearance, `${path}.clearance`, 0),
    };
    if (obstacle.role === undefined) return base;
    if (obstacle.role !== 'void' && obstacle.role !== 'piece') fail(`${path}.role`, '"void" or "piece"', obstacle.role);
    return { ...base, role: obstacle.role };
  });
  uniqueIds(items, 'items');
  uniqueIds(obstacles, 'obstacles');
  return {
    name: o.name === undefined ? 'Custom' : asString(o.name, 'name'),
    wall: asRect(o.wall, 'wall'),
    zone: asRect(o.zone, 'zone'),
    obstacles,
    items,
  };
}

/** Parses and shape-checks fixture JSON. All lengths are integer sixteenths of an inch. */
export function parseFixtureJson(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { ok: false, error: `Invalid JSON: ${e instanceof Error ? e.message : String(e)}` };
  }
  try {
    return { ok: true, fixture: asFixture(raw) };
  } catch (e) {
    if (e instanceof ShapeError) return { ok: false, error: `Invalid fixture: ${e.message}` };
    throw e;
  }
}

/** Fixture as JSON with one obstacle or item per line, which keeps the textarea scannable. */
export function serializeFixture(fixture: LayoutFixture): string {
  const list = (values: readonly unknown[]): string =>
    values.length === 0 ? '[]' : `[\n${values.map((v) => `    ${JSON.stringify(v)}`).join(',\n')}\n  ]`;
  return [
    '{',
    `  "name": ${JSON.stringify(fixture.name)},`,
    `  "wall": ${JSON.stringify(fixture.wall)},`,
    `  "zone": ${JSON.stringify(fixture.zone)},`,
    `  "obstacles": ${list(fixture.obstacles)},`,
    `  "items": ${list(fixture.items)}`,
    '}',
  ].join('\n');
}
