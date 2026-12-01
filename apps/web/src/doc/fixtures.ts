/**
 * Reading and placing fixtures. Pure functions over the doc; the store actions and the
 * canvas both build on these.
 */
import { fixtureRect, inches, rect, separation, sx, wallBounds } from '@salon/geometry';
import {
  createCustomFixture,
  createDoor,
  createFixtureFromPreset,
  createWindow,
  CUSTOM_FIXTURE_NAMES,
  CUSTOM_FIXTURE_SIZE,
  cornerForCenter,
  DOOR_DEFAULTS,
  fixturePreset,
  WINDOW_DEFAULTS,
  type FixturePresetId,
  type WallFeatureId,
} from './presets';
import type { Fixture, Pt, Rect, SmallFixture, Sx, WallDoc } from './types';

/** Positions typed, dragged or defaulted land on this grid: 1/8". */
export const POSITION_QUANTUM = 2;

export function snapToQuantum(n: number, quantum: number = POSITION_QUANTUM): Sx {
  return sx(Math.round(n / quantum) * quantum);
}

/** The doc's fixtures in the order they were added. */
export function fixtureList(doc: WallDoc): Fixture[] {
  return Object.values(doc.fixtures);
}

/**
 * The fixture itself, without casing: the door or window opening, or a small fixture's
 * bounding box. `fixtureRect` from geometry is the same thing with the casing included.
 */
export function fixtureBody(f: Fixture): Rect {
  switch (f.type) {
    case 'door':
      return rect(f.x, 0, f.width, f.height);
    case 'window':
      return rect(f.x, f.sillHeight, f.width, f.height);
    case 'fixture':
      return f.rect;
  }
}

/** The left/bottom corner of `fixtureBody`: the point a move changes. */
export function fixtureOrigin(f: Fixture): Pt {
  const body = fixtureBody(f);
  return { x: body.x, y: body.y };
}

/** The same fixture with its body's left/bottom corner at `to`. A door ignores `to.y`. */
export function withOrigin(f: Fixture, to: Pt): Fixture {
  switch (f.type) {
    case 'door':
      return { ...f, x: to.x };
    case 'window':
      return { ...f, x: to.x, sillHeight: to.y };
    case 'fixture':
      return { ...f, rect: { ...f.rect, x: to.x, y: to.y } };
  }
}

/** The same fixture `delta` away (wall units, +y up). A door stays on the floor: only `delta.x` moves it. */
export function fixtureMovedBy(f: Fixture, delta: { readonly x: number; readonly y: number }): Fixture {
  const from = fixtureOrigin(f);
  return withOrigin(f, { x: sx(from.x + delta.x), y: sx(from.y + delta.y) });
}

/** A small fixture's center, on the whole sixteenth `cornerForCenter` inverts (A-1). */
export function fixtureCenter(f: SmallFixture): Pt {
  return { x: sx(f.rect.x + Math.floor(f.rect.w / 2)), y: sx(f.rect.y + Math.floor(f.rect.h / 2)) };
}

/** A small fixture's rect resized to `w` x `h` about its center. */
export function resizedAboutCenter(f: SmallFixture, w: Sx, h: Sx): Rect {
  const corner = cornerForCenter(fixtureCenter(f), w, h);
  return rect(corner.x, corner.y, w, h);
}

/**
 * The dashed clearance halo: the fixture (with casing) grown by `fixtureClearance`, cut
 * off at the wall's edges. Null when nothing of it is on the wall.
 */
export function clearanceHalo(f: Fixture, clearance: Sx, wall: Rect): Rect | null {
  const body = fixtureRect(f);
  const x0 = Math.max(wall.x, body.x - clearance);
  const y0 = Math.max(wall.y, body.y - clearance);
  const x1 = Math.min(wall.x + wall.w, body.x + body.w + clearance);
  const y1 = Math.min(wall.y + wall.h, body.y + body.h + clearance);
  return x1 > x0 && y1 > y0 ? rect(x0, y0, x1 - x0, y1 - y0) : null;
}

// ── Default placement for a newly added fixture ───────────────────

/** A new door or window keeps its casing this far from the corner and from other openings. */
export const OPENING_SPACING: Sx = inches(4);
/** A new small fixture is nudged right until it is this far from every other fixture. */
export const FIXTURE_SPACING: Sx = inches(2);
/** A vent, which has no conventional height, starts this far above the baseboard (or floor). */
export const LOW_FIXTURE_RISE: Sx = inches(2);

/**
 * The x for a new door or window: scanning from the left corner, the first position where
 * its casing is `OPENING_SPACING` clear of the corner and of every existing opening.
 * If the wall has no such gap, the rightmost position that keeps it on the wall.
 */
export function defaultOpeningX(doc: WallDoc, width: Sx, casingWidth: Sx): Sx {
  const wall = wallBounds(doc.wall);
  const outer = width + 2 * casingWidth;
  const taken = fixtureList(doc)
    .filter((f) => f.type !== 'fixture')
    .map(fixtureRect)
    .sort((a, b) => a.x - b.x);

  let left = wall.x + OPENING_SPACING;
  for (const other of taken) {
    if (left + outer + OPENING_SPACING <= other.x) break;
    left = Math.max(left, other.x + other.w + OPENING_SPACING);
  }
  if (left + outer > wall.x + wall.w) left = Math.max(wall.x, wall.x + wall.w - outer);
  return snapToQuantum(left + casingWidth);
}

/** The height a preset's center goes at on this wall. */
function presetCenterY(doc: WallDoc, presetId: FixturePresetId): number {
  const { mount, height } = fixturePreset(presetId);
  const wall = wallBounds(doc.wall);
  if (mount === null) return (doc.wall.trim.baseboard?.height ?? 0) + LOW_FIXTURE_RISE + height / 2;
  if (mount.from === 'ceiling') return wall.h - mount.top - height / 2;
  return mount.center;
}

/**
 * Slides a `w` x `h` box right from `corner` until it is `FIXTURE_SPACING` clear of every
 * fixture already on the wall. If it runs out of wall, the starting spot is used after all.
 */
function nudgeRight(doc: WallDoc, corner: Pt, w: Sx, h: Sx): Pt {
  const wall = wallBounds(doc.wall);
  const others = fixtureList(doc).map(fixtureRect);
  let x: number = corner.x;
  // Each pass clears at least one fixture for good, so this ends within `others.length` passes.
  for (let pass = 0; pass <= others.length; pass++) {
    const here = rect(x, corner.y, w, h);
    const blocker = others.find((o) => separation(here, o) < FIXTURE_SPACING);
    if (blocker === undefined) return { x: sx(x), y: corner.y };
    x = Math.ceil((blocker.x + blocker.w + FIXTURE_SPACING) / POSITION_QUANTUM) * POSITION_QUANTUM;
    if (x + w > wall.x + wall.w) break;
  }
  return corner;
}

/**
 * Where a newly added preset goes: at its conventional height, centered on the wall's
 * horizontal center, nudged right if that spot is taken. Returns the center point.
 */
export function defaultPresetCenter(doc: WallDoc, presetId: FixturePresetId): Pt {
  const p = fixturePreset(presetId);
  const wall = wallBounds(doc.wall);
  const center = { x: snapToQuantum(wall.x + wall.w / 2), y: snapToQuantum(presetCenterY(doc, presetId)) };
  const corner = nudgeRight(doc, cornerForCenter(center, p.width, p.height), p.width, p.height);
  return { x: sx(corner.x + Math.floor(p.width / 2)), y: sx(corner.y + Math.floor(p.height / 2)) };
}

/** Where a new custom fixture goes: centered on the centerline, nudged right if taken. */
export function defaultCustomRect(doc: WallDoc): Rect {
  const wall = wallBounds(doc.wall);
  const size = CUSTOM_FIXTURE_SIZE;
  const center = { x: snapToQuantum(wall.x + wall.w / 2), y: snapToQuantum(doc.constraints.centerlineHeight) };
  const corner = nudgeRight(doc, cornerForCenter(center, size, size), size, size);
  return rect(corner.x, corner.y, size, size);
}

/** `base`, or `base 2`, `base 3`… if fixtures with that label already exist. */
export function uniqueFixtureLabel(doc: WallDoc, base: string): string {
  const used = new Set(fixtureList(doc).map((f) => f.label));
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/** A new fixture for a library entry, at its default position on this wall. */
export function createWallFeature(doc: WallDoc, feature: WallFeatureId): Fixture {
  switch (feature) {
    case 'door':
      return createDoor(defaultOpeningX(doc, DOOR_DEFAULTS.width, DOOR_DEFAULTS.casingWidth), {
        label: uniqueFixtureLabel(doc, DOOR_DEFAULTS.label),
      });
    case 'window':
      return createWindow(defaultOpeningX(doc, WINDOW_DEFAULTS.width, WINDOW_DEFAULTS.casingWidth), {
        label: uniqueFixtureLabel(doc, WINDOW_DEFAULTS.label),
      });
    case 'custom-rect':
      return createCustomFixture('rect', defaultCustomRect(doc), uniqueFixtureLabel(doc, CUSTOM_FIXTURE_NAMES.rect));
    case 'custom-circle':
      return createCustomFixture('circle', defaultCustomRect(doc), uniqueFixtureLabel(doc, CUSTOM_FIXTURE_NAMES.circle));
    default:
      return createFixtureFromPreset(feature, defaultPresetCenter(doc, feature), {
        label: uniqueFixtureLabel(doc, fixturePreset(feature).name),
      });
  }
}
