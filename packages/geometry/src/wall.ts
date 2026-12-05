import { rect, type Rect } from './rect';
import { inches, type Sx } from './units';

export interface BaseboardTrim {
  readonly height: Sx;
  readonly keepOut: boolean;
}

export interface CrownTrim {
  /** How far the crown comes down from the ceiling. */
  readonly depth: Sx;
  readonly keepOut: boolean;
}

export interface ChairRailTrim {
  /** Height of the top of the rail (or of the wainscot) above the floor. */
  readonly height: Sx;
  /** Rail band thickness. Ignored in 'wainscot' mode. */
  readonly thickness: Sx;
  /** 'rail' keeps out a band; 'wainscot' keeps out everything from the floor up to `height` (A-11). */
  readonly mode: 'rail' | 'wainscot';
  readonly keepOut: boolean;
}

export interface Wall {
  readonly width: Sx;
  /** Ceiling height at the left and right ends. Equal in v1; sloped ceilings come later. */
  readonly heightLeft: Sx;
  readonly heightRight: Sx;
  readonly color: string;
  readonly trim: {
    readonly baseboard: BaseboardTrim | null;
    readonly crown: CrownTrim | null;
    readonly chairRail: ChairRailTrim | null;
  };
}

export interface Constraints {
  /** Minimum separation between two gallery items. */
  readonly minGap: Sx;
  /** Minimum distance from items to the wall sides, ceiling and trim (A-10). */
  readonly edgeMargin: Sx;
  /**
   * How far auto-arrange keeps the top of an arrangement below the ceiling. Manual
   * placement is not held to it: only `edgeMargin` is.
   */
  readonly ceilingMargin: Sx;
  /** Minimum distance from items to doors, windows and fixtures. */
  readonly fixtureClearance: Sx;
  /** Preferred height of the arrangement's vertical center above the floor. */
  readonly centerlineHeight: Sx;
}

export const DEFAULT_CONSTRAINTS: Constraints = {
  minGap: inches(2),
  edgeMargin: inches(3),
  ceilingMargin: inches(12),
  fixtureClearance: inches(3),
  centerlineHeight: inches(58),
};

/**
 * How a door's leaves open. It only changes how the door is drawn and named: every style
 * is the same opening-plus-casing rectangle on the floor.
 */
export type DoorStyle = 'hinged' | 'folding' | 'double-folding';

export interface DoorFixture {
  readonly type: 'door';
  readonly id: string;
  readonly label: string;
  /** Left edge of the door itself, not of its casing. A door always sits on the floor. */
  readonly x: Sx;
  readonly width: Sx;
  readonly height: Sx;
  readonly casingWidth: Sx;
  /** Absent means 'hinged', so walls saved before folding doors existed still load. */
  readonly style?: DoorStyle;
}

/** The door's effective style: a door saved without one is hinged. */
export function doorStyle(f: DoorFixture): DoorStyle {
  return f.style ?? 'hinged';
}

export interface WindowFixture {
  readonly type: 'window';
  readonly id: string;
  readonly label: string;
  /** Left edge of the window itself, not of its casing. */
  readonly x: Sx;
  /** Bottom edge of the window itself above the floor. */
  readonly sillHeight: Sx;
  readonly width: Sx;
  readonly height: Sx;
  readonly casingWidth: Sx;
}

export interface SmallFixture {
  readonly type: 'fixture';
  readonly id: string;
  readonly label: string;
  /** A preset id (switch, outlet, vent, thermostat, ...) or 'custom'. */
  readonly preset: string;
  readonly shape: 'rect' | 'circle';
  /** Bounding box in wall coordinates. For a circle this is the enclosing square (A-23). */
  readonly rect: Rect;
}

/**
 * A straight flight of stairs seen in elevation. Its geometry (profile, nosing line,
 * keep-out) lives in `stairs.ts`. At most one per wall.
 */
export interface StairsFixture {
  readonly type: 'stairs';
  readonly id: string;
  readonly label: string;
  /** Which way the stairs go up, seen facing the wall. */
  readonly rises: 'right' | 'left';
  /** x of the bottom step's riser face (the first riser), in wall coordinates. */
  readonly x: Sx;
  /** Floor height at the foot of the stairs. 0 unless the wall starts partway up. */
  readonly baseHeight: Sx;
  readonly riserHeight: Sx;
  readonly treadDepth: Sx;
  /** How far each tread's front edge sticks out past the riser. Drawn only. */
  readonly nosing: Sx;
  /** Total risers, landings excluded. */
  readonly steps: number;
  /** Flat stretches part-way up: after riser `afterStep` (1..steps-1), flat for `depth`. Sorted, unique afterStep. */
  readonly landings: ReadonlyArray<{ readonly afterStep: number; readonly depth: Sx }>;
  /** Board running along the stair line; its top is `height` above the nosing line. */
  readonly skirt: { readonly height: Sx } | null;
  /** Optional. When set, everything from the nosing line up to `height` above it is kept clear. */
  readonly rail: { readonly height: Sx } | null;
}

export type Fixture = DoorFixture | WindowFixture | SmallFixture | StairsFixture;

/**
 * The wall as a rectangle in wall coordinates: width x the lower of the two ceiling heights.
 *
 * This is the single seam for sloped ceilings: v1 treats every wall as a rectangle, and
 * everything downstream (keep-outs, collision, default zone) takes the wall from here.
 * When sloped ceilings arrive, this is the function to replace.
 */
export function wallBounds(wall: Wall): Rect {
  return rect(0, 0, wall.width, Math.min(wall.heightLeft, wall.heightRight));
}
