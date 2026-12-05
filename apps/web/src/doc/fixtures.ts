/**
 * Reading and placing fixtures. Pure functions over the doc; the store actions and the
 * canvas both build on these.
 */
import { doorStyle, fixtureRect, inches, rect, separation, sx, wallBounds, type DoorStyle } from '@salon/geometry';
import { clampStairs } from './limits';
import {
  createCustomFixture,
  createDoor,
  createFixtureFromPreset,
  createStairs,
  createWindow,
  CUSTOM_FIXTURE_NAMES,
  CUSTOM_FIXTURE_SIZE,
  cornerForCenter,
  DOOR_STYLE_DEFAULTS,
  fixturePreset,
  STAIRS_DEFAULTS,
  WINDOW_DEFAULTS,
  type FixturePresetId,
  type WallFeatureId,
} from './presets';
import type { DoorFixture, Fixture, Pt, Rect, SmallFixture, Sx, WallDoc } from './types';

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
    case 'stairs':
      // The flight from its first riser to its last (a tread wide with one step).
      return fixtureRect(f);
  }
}

/** The left/bottom corner of `fixtureBody`: the point a move changes. */
export function fixtureOrigin(f: Fixture): Pt {
  const body = fixtureBody(f);
  return { x: body.x, y: body.y };
}

/** The same fixture with its body's left/bottom corner at `to`. A door and stairs ignore `to.y`. */
export function withOrigin(f: Fixture, to: Pt): Fixture {
  switch (f.type) {
    case 'door':
      return { ...f, x: to.x };
    case 'window':
      return { ...f, x: to.x, sillHeight: to.y };
    case 'fixture':
      return { ...f, rect: { ...f.rect, x: to.x, y: to.y } };
    case 'stairs':
      // `f.x` is the first riser, which is the body's right edge when the flight rises left: it moves by as much.
      return { ...f, x: sx(f.x + (to.x - fixtureBody(f).x)) };
  }
}

/** The same fixture `delta` away (wall units, +y up). A door or stairs stays on the floor: only `delta.x` moves it. */
export function fixtureMovedBy(f: Fixture, delta: { readonly x: number; readonly y: number }): Fixture {
  const from = fixtureOrigin(f);
  return withOrigin(f, { x: sx(from.x + delta.x), y: sx(from.y + delta.y) });
}

// ── Door panels ───────────────────────────────────────────────────

/** A pull sits this far above the floor where the door is tall enough, like a knob. */
const PULL_HEIGHT: Sx = inches(36);
/** A hinged door's knob is this far in from its edge, where the door is wide enough... */
const KNOB_INSET: Sx = inches(3);
/** ...and a folding panel's pull this far from its fold: on the stile, clear of the recessed panel. */
const PULL_INSET: Sx = inches(2);

export interface DoorPanels {
  /** The door's leaves, left to right. Together they tile the opening exactly. */
  readonly panels: readonly Rect[];
  /** x of each hinge line between two panels that fold together. */
  readonly folds: readonly Sx[];
  /** x of the line where the two pairs of a double folding door meet; null otherwise. */
  readonly meeting: Sx | null;
  /** Where each knob or pull goes, in wall coordinates. */
  readonly pulls: readonly Pt[];
}

const PANEL_COUNT: Record<DoorStyle, number> = { hinged: 1, folding: 2, 'double-folding': 4 };

/**
 * How a door's opening divides into panels, as seen in elevation with the door shut.
 *  - hinged: one leaf, with its knob near the right edge;
 *  - folding: two equal panels folding to the left, with the pull on the leading (right)
 *    panel beside the fold;
 *  - double-folding: four equal panels, two folding to each side, with a pull on each
 *    inner panel beside the line where they meet.
 * Panel widths are whole sixteenths; a remainder the opening does not divide by goes to
 * the last panel, so the widths always add up to the opening.
 */
export function doorPanels(opening: Rect, style: DoorStyle): DoorPanels {
  const count = PANEL_COUNT[style];
  const each = Math.floor(opening.w / count);
  const panels: Rect[] = [];
  for (let i = 0; i < count; i++) {
    const w = i === count - 1 ? opening.w - each * (count - 1) : each;
    panels.push(rect(opening.x + each * i, opening.y, w, opening.h));
  }
  const edge = (i: number): Sx => sx(opening.x + each * i);
  const inset = Math.min(style === 'hinged' ? KNOB_INSET : PULL_INSET, Math.floor(each / 4));
  const y = sx(opening.y + Math.min(PULL_HEIGHT, Math.floor(opening.h / 2)));
  const pull = (x: number): Pt => ({ x: sx(x), y });

  switch (style) {
    case 'hinged':
      return { panels, folds: [], meeting: null, pulls: [pull(opening.x + opening.w - inset)] };
    case 'folding':
      return { panels, folds: [edge(1)], meeting: null, pulls: [pull(edge(1) + inset)] };
    case 'double-folding':
      return {
        panels,
        folds: [edge(1), edge(3)],
        meeting: edge(2),
        pulls: [pull(edge(2) - inset), pull(edge(2) + inset)],
      };
  }
}

/** `doorPanels` for a door fixture. */
export function panelsOfDoor(door: DoorFixture): DoorPanels {
  return doorPanels(fixtureBody(door), doorStyle(door));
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
  // Stairs have a stepped no-zone of their own, which the canvas draws from the keep-outs.
  if (f.type === 'stairs') return null;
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

/** A new door of `style` at its default size, in the first clear spot along the wall. */
function createStyledDoor(doc: WallDoc, style: DoorStyle): DoorFixture {
  const defaults = DOOR_STYLE_DEFAULTS[style];
  return createDoor(defaultOpeningX(doc, defaults.width, defaults.casingWidth), {
    label: uniqueFixtureLabel(doc, defaults.label),
    // A hinged door stays as it has always been saved: with no `style` at all.
    ...(style === 'hinged' ? {} : { style }),
  });
}

/** A new fixture for a library entry, at its default position on this wall. */
export function createWallFeature(doc: WallDoc, feature: WallFeatureId): Fixture {
  switch (feature) {
    case 'door':
      return createStyledDoor(doc, 'hinged');
    case 'folding-door':
      return createStyledDoor(doc, 'folding');
    case 'double-folding-door':
      return createStyledDoor(doc, 'double-folding');
    case 'window':
      return createWindow(defaultOpeningX(doc, WINDOW_DEFAULTS.width, WINDOW_DEFAULTS.casingWidth), {
        label: uniqueFixtureLabel(doc, WINDOW_DEFAULTS.label),
      });
    case 'stairs': {
      const x = snapToQuantum(wallBounds(doc.wall).w / 3);
      // The default flight is taller than a low ceiling allows: it comes in with as many steps as fit.
      return clampStairs(createStairs(x, { label: uniqueFixtureLabel(doc, STAIRS_DEFAULTS.label) }), wallBounds(doc.wall).h);
    }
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
