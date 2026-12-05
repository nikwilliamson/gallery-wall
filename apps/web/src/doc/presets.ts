/**
 * Real-world default sizes for the things already on a wall (FIX-1, OPEN-1, OPEN-2), and the
 * factories that turn them into fixtures. Every size is a whole number of sixteenths.
 * A preset is only a starting point: each fixture is editable once added.
 */
import { inches, rect, sx, type DoorStyle } from '@salon/geometry';
import { newFixtureId } from './ids';
import type { DoorFixture, FixtureId, Pt, Rect, SmallFixture, StairsFixture, Sx, WindowFixture } from './types';

/** Where a preset conventionally goes on the wall, or null when there is no convention. */
export type PresetMount =
  /** Height of the fixture's center above the floor. */
  | { readonly from: 'floor'; readonly center: Sx }
  /** Distance from the ceiling down to the fixture's top edge. */
  | { readonly from: 'ceiling'; readonly top: Sx };

export interface FixturePreset {
  readonly id: string;
  /** Sentence case; used as the new fixture's label. */
  readonly name: string;
  readonly shape: 'rect' | 'circle';
  /** For a circle, width and height are both the diameter. */
  readonly width: Sx;
  readonly height: Sx;
  readonly mount: PresetMount | null;
}

const preset = <Id extends string>(
  id: Id,
  name: string,
  shape: 'rect' | 'circle',
  width: Sx,
  height: Sx,
  mount: PresetMount | null,
): FixturePreset & { readonly id: Id } => ({ id, name, shape, width, height, mount });

const centerAt = (n: number): PresetMount => ({ from: 'floor', center: inches(n) });

export const FIXTURE_PRESETS = [
  // A standard one-gang wall plate; switches are boxed with their center 48" up.
  preset('switch-single', 'Single switch', 'rect', inches(2.75), inches(4.5), centerAt(48)),
  // A standard two-gang plate is 4 9/16" wide, which is a whole sixteenth (73).
  preset('switch-double', 'Double switch', 'rect', sx(73), inches(4.5), centerAt(48)),
  // Same one-gang plate as a switch, centered 14" up (bottom of the box about 12").
  preset('outlet', 'Outlet', 'rect', inches(2.75), inches(4.5), centerAt(14)),
  // Square programmable thermostats run roughly 4" to 4 3/4" a side; 4 1/2" is the stand-in.
  // A round one is closer to 3 1/4": edit the size or add a custom circle.
  preset('thermostat', 'Thermostat', 'rect', inches(4.5), inches(4.5), centerAt(60)),
  // Vents are named by duct opening. The faceplate overhangs that by an inch or so each
  // way, so measure the plate if a piece will hang close to it. No conventional height.
  preset('vent-supply', 'Supply vent', 'rect', inches(12), inches(6), null),
  preset('vent-return', 'Return vent', 'rect', inches(20), inches(20), null),
  // A typical backplate-plus-shade envelope; sconces sit at about eye level.
  preset('sconce', 'Sconce', 'rect', inches(5), inches(12), centerAt(66)),
  // A wall-mounted alarm goes high: its top edge within a foot of the ceiling.
  preset('smoke-detector', 'Smoke detector', 'circle', inches(5.5), inches(5.5), { from: 'ceiling', top: inches(6) }),
  // A mechanical chime box, usually high on a hallway wall.
  preset('doorbell-chime', 'Doorbell chime', 'rect', inches(8), inches(5.5), centerAt(80)),
] as const;

export type FixturePresetId = (typeof FIXTURE_PRESETS)[number]['id'];

export function fixturePreset(id: FixturePresetId): FixturePreset {
  const found = FIXTURE_PRESETS.find((p) => p.id === id);
  // Unreachable through the types; guards a stale id from outside.
  if (found === undefined) throw new RangeError(`Unknown fixture preset "${String(id)}"`);
  return found;
}

/** A standard interior door slab, with 3 1/2" casing. */
export const DOOR_DEFAULTS = {
  label: 'Door',
  width: inches(36),
  height: inches(80),
  casingWidth: inches(3.5),
} as const;

/**
 * A single bifold: two panels hinged together that fold to one side. US bifolds are sold by
 * the opening they fill: 24", 30", 32" and 36" wide, 80" tall. 30" is the usual reach-in
 * closet; pick another width in the inspector. Closet openings are trimmed with a narrower
 * 2 1/4" casing more often than the 3 1/2" of a passage door.
 */
export const FOLDING_DOOR_DEFAULTS = {
  label: 'Folding door',
  width: inches(30),
  height: inches(80),
  casingWidth: inches(2.25),
  style: 'folding',
} as const;

/**
 * A four-panel bifold pair: two panels fold to each side and the two pairs meet in the
 * middle. Sold for 48", 60" and 72" openings, 80" tall; 60" (a pair of 30" bifolds) is
 * the common wide closet.
 */
export const DOUBLE_FOLDING_DOOR_DEFAULTS = {
  label: 'Folding doors',
  width: inches(60),
  height: inches(80),
  casingWidth: inches(2.25),
  style: 'double-folding',
} as const;

/** The size and name a new door of each style starts with. */
export const DOOR_STYLE_DEFAULTS = {
  hinged: DOOR_DEFAULTS,
  folding: FOLDING_DOOR_DEFAULTS,
  'double-folding': DOUBLE_FOLDING_DOOR_DEFAULTS,
} as const satisfies Record<DoorStyle, Pick<DoorFixture, 'label' | 'width' | 'height' | 'casingWidth' | 'style'>>;

/** What a door of each style is called, in the inspector's Type control and its header. */
export const DOOR_STYLE_NAMES: Record<DoorStyle, { readonly option: string; readonly kind: string }> = {
  hinged: { option: 'Hinged', kind: DOOR_DEFAULTS.label },
  folding: { option: 'Folding', kind: FOLDING_DOOR_DEFAULTS.label },
  'double-folding': { option: 'Double folding', kind: DOUBLE_FOLDING_DOOR_DEFAULTS.label },
};

/** A common double-hung window, with 3 1/2" casing and the sill 36" up. */
export const WINDOW_DEFAULTS = {
  label: 'Window',
  width: inches(36),
  height: inches(48),
  sillHeight: inches(36),
  casingWidth: inches(3.5),
} as const;

/** Side (or diameter) of a new custom fixture, before the user sizes it. */
export const CUSTOM_FIXTURE_SIZE: Sx = inches(6);

export const CUSTOM_FIXTURE_NAMES = { rect: 'Custom rectangle', circle: 'Custom circle' } as const;

/** A straight flight as built: 7 1/2" risers, 10" treads with a 1" nosing, 13 steps, a 9 1/4" skirt and a 34" rail. */
export const STAIRS_DEFAULTS = {
  label: 'Stairs',
  rises: 'right',
  baseHeight: sx(0),
  riserHeight: inches(7.5),
  treadDepth: inches(10),
  nosing: inches(1),
  steps: 13,
  landings: [],
  skirt: { height: inches(9.25) },
  rail: { height: inches(34) },
} as const satisfies Omit<StairsFixture, 'type' | 'id' | 'x'>;

/** Everything the library offers to add while the wall is open for editing, in display order. */
export type WallFeatureId =
  | 'door'
  | 'folding-door'
  | 'double-folding-door'
  | 'window'
  | 'stairs'
  | FixturePresetId
  | 'custom-rect'
  | 'custom-circle';

export interface WallFeature {
  readonly id: WallFeatureId;
  readonly name: string;
  readonly shape: 'rect' | 'circle';
  readonly width: Sx;
  readonly height: Sx;
}

export const WALL_FEATURES: readonly WallFeature[] = [
  { id: 'door', name: DOOR_DEFAULTS.label, shape: 'rect', width: DOOR_DEFAULTS.width, height: DOOR_DEFAULTS.height },
  { id: 'folding-door', name: 'Single folding door', shape: 'rect', width: FOLDING_DOOR_DEFAULTS.width, height: FOLDING_DOOR_DEFAULTS.height },
  { id: 'double-folding-door', name: 'Double folding doors', shape: 'rect', width: DOUBLE_FOLDING_DOOR_DEFAULTS.width, height: DOUBLE_FOLDING_DOOR_DEFAULTS.height },
  { id: 'window', name: WINDOW_DEFAULTS.label, shape: 'rect', width: WINDOW_DEFAULTS.width, height: WINDOW_DEFAULTS.height },
  { id: 'stairs', name: STAIRS_DEFAULTS.label, shape: 'rect', width: sx((STAIRS_DEFAULTS.steps - 1) * STAIRS_DEFAULTS.treadDepth), height: sx(STAIRS_DEFAULTS.steps * STAIRS_DEFAULTS.riserHeight) },
  ...FIXTURE_PRESETS.map(({ id, name, shape, width, height }) => ({ id, name, shape, width, height })),
  { id: 'custom-rect', name: CUSTOM_FIXTURE_NAMES.rect, shape: 'rect', width: CUSTOM_FIXTURE_SIZE, height: CUSTOM_FIXTURE_SIZE },
  { id: 'custom-circle', name: CUSTOM_FIXTURE_NAMES.circle, shape: 'circle', width: CUSTOM_FIXTURE_SIZE, height: CUSTOM_FIXTURE_SIZE },
];

export function isFixturePresetId(id: string): id is FixturePresetId {
  return FIXTURE_PRESETS.some((p) => p.id === id);
}

// ── Factories ─────────────────────────────────────────────────────

/**
 * A door whose own left edge (not its casing's) is at `x`. `overrides.style` picks which
 * style's default size and name it starts from; with none it is a hinged door.
 */
export function createDoor(x: Sx, overrides: Partial<Omit<DoorFixture, 'type'>> = {}): DoorFixture {
  return { type: 'door', id: newFixtureId(), ...DOOR_STYLE_DEFAULTS[overrides.style ?? 'hinged'], x, ...overrides };
}

/** A window whose own left edge (not its casing's) is at `x`. */
export function createWindow(x: Sx, overrides: Partial<Omit<WindowFixture, 'type'>> = {}): WindowFixture {
  return { type: 'window', id: newFixtureId(), ...WINDOW_DEFAULTS, x, ...overrides };
}

/** A flight of stairs whose first riser is at `x`. Its landings and finishes are copied, so no two flights share them. */
export function createStairs(x: Sx, overrides: Partial<Omit<StairsFixture, 'type'>> = {}): StairsFixture {
  return {
    type: 'stairs',
    id: newFixtureId(),
    ...STAIRS_DEFAULTS,
    landings: [],
    skirt: { ...STAIRS_DEFAULTS.skirt },
    rail: { ...STAIRS_DEFAULTS.rail },
    x,
    ...overrides,
  };
}

/**
 * The left/bottom corner that puts a `w` x `h` box's center on `at`. An odd size can't be
 * centered on a whole sixteenth, so it sits 1/32" left of / below true center (A-1).
 */
export function cornerForCenter(at: Pt, w: Sx, h: Sx): Pt {
  return { x: sx(at.x - Math.floor(w / 2)), y: sx(at.y - Math.floor(h / 2)) };
}

/** A preset fixture at its real default size, centered on `at`. */
export function createFixtureFromPreset(
  presetId: FixturePresetId,
  at: Pt,
  overrides: { id?: FixtureId; label?: string } = {},
): SmallFixture {
  const p = fixturePreset(presetId);
  const corner = cornerForCenter(at, p.width, p.height);
  return {
    type: 'fixture',
    id: overrides.id ?? newFixtureId(),
    label: overrides.label ?? p.name,
    preset: p.id,
    shape: p.shape,
    rect: rect(corner.x, corner.y, p.width, p.height),
  };
}

/** A named rectangle or circle (FIX-2). A circle's rect is its enclosing square. */
export function createCustomFixture(
  shape: 'rect' | 'circle',
  r: Rect,
  name: string,
  id: FixtureId = newFixtureId(),
): SmallFixture {
  const side = Math.max(r.w, r.h);
  return {
    type: 'fixture',
    id,
    label: name,
    preset: 'custom',
    shape,
    rect: shape === 'circle' ? rect(r.x, r.y, side, side) : { ...r },
  };
}
