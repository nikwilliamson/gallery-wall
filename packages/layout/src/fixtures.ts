import { rect, sx, type Rect, type Sx } from '@salon/geometry';
import type { LayoutItem, Obstacle } from './types';

export interface LayoutFixture {
  readonly name: string;
  readonly wall: Rect;
  readonly zone: Rect;
  readonly obstacles: Obstacle[];
  readonly items: LayoutItem[];
}

const IN = 16;
const sized = (prefix: string, sizes: ReadonlyArray<readonly [number, number]>): LayoutItem[] =>
  sizes.map(([w, h], i) => ({ id: `${prefix}${i + 1}`, w: sx(w * IN), h: sx(h * IN) }));

/**
 * The v0 gate wall: 12' x 8', a door at the left, a light switch beside it and
 * a supply vent high on the wall. The switch and the vent sit inside the zone.
 */
const wall = rect(0, 0, 144 * IN, 96 * IN);
const zone = rect(50 * IN, 21 * IN, 91 * IN, 72 * IN); // centered on 57"
const obstacles: Obstacle[] = [
  { id: 'door', rect: rect(5 * IN, 0, 42 * IN, 83 * IN), clearance: sx(3 * IN) }, // 36" door + 3" casing
  { id: 'switch', rect: rect(52 * IN, 46 * IN, 44, 72), clearance: sx(3 * IN) }, // 2 3/4" x 4 1/2" plate
  { id: 'vent', rect: rect(100 * IN, 84 * IN, 12 * IN, 6 * IN), clearance: sx(3 * IN) },
];

export const gateWallEqual: LayoutFixture = {
  name: 'Gate wall, 12 equal 8x10 frames',
  wall,
  zone,
  obstacles,
  items: sized('f', Array.from({ length: 12 }, () => [8, 10] as const)),
};

export const gateWallMixed: LayoutFixture = {
  name: 'Gate wall, 12 mixed frames',
  wall,
  zone,
  obstacles,
  items: sized('m', [
    [16, 20], [11, 14], [11, 14], [8, 10], [8, 10], [8, 10],
    [5, 7], [5, 7], [12, 12], [10, 8], [14, 11], [7, 5],
  ]),
};

export const gateWallMixedMedium: LayoutFixture = {
  name: 'Gate wall, 12 mixed frames up to 11x14',
  wall,
  zone,
  obstacles,
  items: sized('n', [
    [11, 14], [11, 14], [14, 11], [8, 10], [8, 10], [8, 10],
    [5, 7], [5, 7], [12, 12], [10, 8], [10, 8], [7, 5],
  ]),
};

export const gateWallSmall: LayoutFixture = {
  name: 'Gate wall, 12 small 5x7 frames',
  wall,
  zone,
  obstacles,
  items: sized('s', Array.from({ length: 12 }, () => [5, 7] as const)),
};

/**
 * The eight Salon walls (docs/spikes/S1b-salon.md). The zone is the whole usable
 * wall: the wall inset 3" at the sides and top and above a 5" baseboard. Doors,
 * the window, the TV and the sofa are obstacles inside it.
 */
const usable = (w: number, h: number): Rect => rect(3 * IN, 5 * IN, (w - 6) * IN, (h - 8) * IN);
const CLEARANCE = sx(3 * IN);
const salonZone = usable(144, 96);

const twelveMixed: ReadonlyArray<readonly [number, number]> = [
  [16, 20], [11, 14], [11, 14], [8, 10], [8, 10], [8, 10],
  [5, 7], [5, 7], [12, 12], [10, 8], [14, 11], [7, 5],
];
const nineMixed: ReadonlyArray<readonly [number, number]> = [
  [16, 20], [11, 14], [14, 11], [8, 10], [8, 10], [12, 12], [10, 8], [5, 7], [7, 5],
];
const twentyFiveMixed: ReadonlyArray<readonly [number, number]> = [
  [16, 20], [16, 20], [20, 16], [11, 14], [11, 14], [11, 14], [14, 11], [14, 11],
  [8, 10], [8, 10], [8, 10], [8, 10], [8, 10], [10, 8], [10, 8], [10, 8],
  [12, 12], [12, 12], [5, 7], [5, 7], [5, 7], [7, 5], [7, 5], [8, 8], [6, 6],
];

export const salonClear: LayoutFixture = {
  name: 'Salon: clear wall',
  wall,
  zone: salonZone,
  obstacles: [],
  items: sized('a', twelveMixed),
};

export const salonTv: LayoutFixture = {
  name: 'Salon: TV at center',
  wall,
  zone: salonZone,
  // 65" TV, 56.7" x 31.9" rounded to 908 x 510 sixteenths, centered on (72", 57"). Its clearance is the gap.
  // A TV is a gallery piece that stays put (the app sends it with the role 'piece'); on the wall's center it
  // is the centerpiece exactly as any large obstacle there would be.
  obstacles: [{ id: 'tv', rect: rect(72 * IN - 454, 57 * IN - 255, 908, 510), clearance: sx(2 * IN), role: 'piece' }],
  items: sized('b', [
    [16, 20], [11, 14], [11, 14], [14, 11], [8, 10], [8, 10], [12, 12], [10, 8], [5, 7], [7, 5],
  ]),
};

export const salonDoorLeft: LayoutFixture = {
  name: 'Salon: door at left',
  wall,
  zone: salonZone,
  obstacles: [
    // 36" x 80" door at x = 8" with 3.5" casing on three sides.
    { id: 'door', rect: rect(4.5 * IN, 0, 43 * IN, 83.5 * IN), clearance: CLEARANCE },
    { id: 'switch', rect: rect(52 * IN, 46 * IN, 44, 72), clearance: CLEARANCE }, // 2 3/4" x 4 1/2" plate
    { id: 'vent', rect: rect(100 * IN, 84 * IN, 12 * IN, 6 * IN), clearance: CLEARANCE },
  ],
  items: sized('m', twelveMixed),
};

export const salonSwitch: LayoutFixture = {
  name: 'Salon: switch mid-wall',
  wall,
  zone: salonZone,
  obstacles: [{ id: 'switch', rect: rect(72 * IN - 22, 48 * IN - 36, 44, 72), clearance: CLEARANCE }],
  items: sized('d', nineMixed),
};

export const salonNarrow: LayoutFixture = {
  name: 'Salon: narrow wall',
  wall: rect(0, 0, 36 * IN, 96 * IN),
  zone: rect(3 * IN, 8 * IN, 30 * IN, 80 * IN),
  obstacles: [],
  items: sized('e', [[16, 20], [11, 14], [11, 14], [8, 10], [8, 10], [12, 12], [5, 7], [7, 5]]),
};

export const salonWindow: LayoutFixture = {
  name: 'Salon: window, 25 frames',
  wall: rect(0, 0, 192 * IN, 108 * IN),
  zone: usable(192, 108),
  // 48" x 48" window at x = 30", sill at 36", 3.5" casing all round.
  obstacles: [{ id: 'window', rect: rect(26.5 * IN, 32.5 * IN, 55 * IN, 55 * IN), clearance: CLEARANCE }],
  items: sized('g', twentyFiveMixed),
};

export const salonDoorMid: LayoutFixture = {
  name: 'Salon: door mid-wall',
  wall: rect(0, 0, 168 * IN, 96 * IN),
  zone: usable(168, 96),
  // 36" x 80" door centered on a 14' wall, 3.5" casing.
  obstacles: [{ id: 'door', rect: rect(62.5 * IN, 0, 43 * IN, 83.5 * IN), clearance: CLEARANCE }],
  items: sized('h', [
    [16, 20], [16, 20], [11, 14], [11, 14], [14, 11], [14, 11], [8, 10],
    [8, 10], [8, 10], [10, 8], [12, 12], [12, 12], [5, 7], [7, 5],
  ]),
};

export const salonSofa: LayoutFixture = {
  name: 'Salon: sofa',
  wall,
  zone: salonZone,
  // 84" x 34" sofa-height keep-out along the floor, centered.
  obstacles: [{ id: 'sofa', rect: rect(30 * IN, 0, 84 * IN, 34 * IN), clearance: CLEARANCE }],
  items: sized('s', nineMixed),
};

/** The eight Salon walls, in the order the spike notes number them. */
export const salonWalls: LayoutFixture[] = [
  salonClear,
  salonTv,
  salonDoorLeft,
  salonSwitch,
  salonNarrow,
  salonWindow,
  salonDoorMid,
  salonSofa,
];

/** Timing only: the window wall with 30 frames, the size the 100 ms budget is set for. */
export const salonThirty: LayoutFixture = {
  name: 'Salon: timing, 30 frames',
  wall: salonWindow.wall,
  zone: salonWindow.zone,
  obstacles: salonWindow.obstacles,
  items: sized('t', [...twentyFiveMixed, [8, 10], [10, 8], [11, 14], [5, 7], [12, 12]]),
};

/**
 * Four more Salon walls (docs/spikes/salon-r3.md). Nothing in Salon was tuned on these: they are
 * the check that the eight walls above were not overfitted.
 */
export const salonSixLarge: LayoutFixture = {
  name: 'Salon: six large frames',
  wall,
  zone: salonZone,
  obstacles: [],
  items: sized('k', [[24, 36], [20, 24], [20, 24], [18, 24], [16, 20], [16, 20]]),
};

export const salonEighteenSmall: LayoutFixture = {
  name: 'Salon: eighteen small frames',
  wall,
  zone: salonZone,
  obstacles: [],
  items: sized('p', [
    [11, 14], [8, 10], [8, 10], [8, 10], [10, 8], [10, 8], [8, 8], [8, 8], [5, 7],
    [5, 7], [5, 7], [5, 7], [7, 5], [7, 5], [4, 6], [4, 6], [6, 4], [6, 6],
  ]),
};

export const salonTwoWindows: LayoutFixture = {
  name: 'Salon: two windows',
  wall: rect(0, 0, 216 * IN, 96 * IN),
  zone: usable(216, 96),
  // Two 36" x 48" windows with 3.5" casing, 64" of wall between them.
  obstacles: [
    { id: 'window-left', rect: rect(36.5 * IN, 32.5 * IN, 43 * IN, 55 * IN), clearance: CLEARANCE },
    { id: 'window-right', rect: rect(136.5 * IN, 32.5 * IN, 43 * IN, 55 * IN), clearance: CLEARANCE },
  ],
  items: sized('w', nineMixed),
};

export const salonLockedFrame: LayoutFixture = {
  name: 'Salon: locked frame off-center',
  wall,
  zone: salonZone,
  // A 30" x 40" piece the user has locked, left of center. Its clearance is the gap.
  obstacles: [{ id: 'locked', rect: rect(30 * IN, 37 * IN, 30 * IN, 40 * IN), clearance: sx(2 * IN), role: 'piece' }],
  items: sized('q', twelveMixed),
};

/** The four walls Salon was checked on but not tuned on. */
export const salonExtraWalls: LayoutFixture[] = [salonSixLarge, salonEighteenSmall, salonTwoWindows, salonLockedFrame];


/**
 * The seven Symmetric walls (docs/spikes/M1.13-symmetric.md), all 12' x 8' with the usable wall
 * as the zone. "Anchor" is a 24" x 36" piece with no partner; the three pairs are 16x20, 11x14
 * and 8x10. Pairs are listed apart from each other, as a user's pieces would be.
 */
const anchorAndThreePairs: ReadonlyArray<readonly [number, number]> = [
  [16, 20], [11, 14], [24, 36], [8, 10], [16, 20], [8, 10], [11, 14],
];

export const symmetricClear: LayoutFixture = {
  name: 'Symmetric: clear wall',
  wall,
  zone: salonZone,
  obstacles: [],
  items: sized('y', anchorAndThreePairs),
};

export const symmetricNoAnchor: LayoutFixture = {
  name: 'Symmetric: four pairs, no anchor',
  wall,
  zone: salonZone,
  obstacles: [],
  items: sized('p', [[16, 20], [11, 14], [12, 12], [8, 10], [8, 10], [12, 12], [11, 14], [16, 20]]),
};

export const symmetricTv: LayoutFixture = {
  name: 'Symmetric: TV at center',
  wall,
  zone: salonZone,
  obstacles: salonTv.obstacles,
  // The 24" x 12" piece has no partner: it goes above the TV.
  items: sized('t', [[16, 20], [11, 14], [8, 10], [24, 12], [8, 10], [11, 14], [16, 20]]),
};

export const symmetricDoorLeft: LayoutFixture = {
  name: 'Symmetric: door at left',
  wall,
  zone: salonZone,
  obstacles: salonDoorLeft.obstacles,
  items: sized('d', anchorAndThreePairs),
};

export const symmetricSwitchSide: LayoutFixture = {
  name: 'Symmetric: switch on one side',
  wall,
  zone: salonZone,
  // A switch plate at eye level left of center: it sits where the left side of the mirror would go.
  obstacles: [{ id: 'switch', rect: rect(50 * IN, 54 * IN, 44, 72), clearance: CLEARANCE }],
  items: sized('w', anchorAndThreePairs),
};

export const symmetricCenterColumn: LayoutFixture = {
  name: 'Symmetric: three singles and two pairs',
  wall,
  zone: salonZone,
  obstacles: [],
  items: sized('c', [[11, 14], [12, 12], [8, 10], [16, 20], [8, 10], [10, 8], [11, 14]]),
};

export const symmetricUnmatched: LayoutFixture = {
  name: 'Symmetric: five unmatched pieces',
  wall,
  zone: salonZone,
  obstacles: [],
  items: sized('u', [[16, 20], [11, 14], [12, 12], [8, 10], [5, 7]]),
};

/** The seven Symmetric walls, in the order the spike notes number them. */
export const symmetricWalls: LayoutFixture[] = [
  symmetricClear,
  symmetricNoAnchor,
  symmetricTv,
  symmetricDoorLeft,
  symmetricSwitchSide,
  symmetricCenterColumn,
  symmetricUnmatched,
];

/**
 * Realistic walls (docs/spikes/row-grid-fallback.md): the zone is the whole usable wall and the
 * doors, windows, switches, vents and locked pieces are obstacles inside it. Row and Grid must find
 * the clear space a person would use; the centerline is 58".
 */
const qaWall = rect(0, 0, 168 * IN, 108 * IN);
const qaObstacles: Obstacle[] = [
  // 36" x 80" door, opening at x = 5.5", with 3.5" casing: in the left third.
  { id: 'door', rect: rect(2 * IN, 0, 43 * IN, 83.5 * IN), clearance: CLEARANCE },
  // 48" x 48" window right of center (opening x = 96"), sill at 36", 3.5" casing all round.
  { id: 'window', rect: rect(92.5 * IN, 32.5 * IN, 55 * IN, 55 * IN), clearance: CLEARANCE },
  { id: 'switch-door', rect: rect(50 * IN, 46 * IN, 44, 72), clearance: CLEARANCE },
  { id: 'switch-window', rect: rect(153 * IN, 46 * IN, 44, 72), clearance: CLEARANCE },
  // A supply vent high on the wall, between the door and the window.
  { id: 'vent', rect: rect(60 * IN, 96 * IN, 12 * IN, 6 * IN), clearance: CLEARANCE },
];

export const realisticQaSix: LayoutFixture = {
  name: "Realistic: 14' x 9' wall, door, window, switches and vent, six 8x10 frames",
  wall: qaWall,
  zone: usable(168, 108),
  obstacles: qaObstacles,
  items: sized('q', Array.from({ length: 6 }, () => [8, 10] as const)),
};

export const realisticQaMixed: LayoutFixture = {
  name: "Realistic: 14' x 9' wall, door, window, switches and vent, 12 mixed frames",
  wall: qaWall,
  zone: usable(168, 108),
  obstacles: qaObstacles,
  items: sized('r', twelveMixed),
};

export const realisticTv: LayoutFixture = {
  name: "Realistic: 12' x 8' wall, 65\" TV on the centerline, three 11x14 frames",
  wall,
  zone: salonZone,
  // 56.75" x 31.875" centered on (72", 58"); a locked piece, so its clearance is the gap.
  obstacles: [{ id: 'tv', rect: rect(72 * IN - 454, 58 * IN - 255, 908, 510), clearance: sx(2 * IN) }],
  items: sized('v', [[11, 14], [11, 14], [11, 14]]),
};

export const realisticOwnerRoom: LayoutFixture = {
  name: 'Realistic: the example room, 280" x 99", eight mixed frames',
  wall: rect(0, 0, 4480, 1584),
  // Inset 3" at the sides and top, above the 6" baseboard.
  zone: rect(3 * IN, 6 * IN, 274 * IN, 90 * IN),
  obstacles: [
    // 32" x 80" door at 145.5" with 2" casing.
    { id: 'door', rect: rect(2328 - 32, 0, 512 + 64, 1280 + 32), clearance: CLEARANCE },
    { id: 'switch', rect: rect(1848, 770, 44, 72), clearance: CLEARANCE },
    { id: 'thermostat', rect: rect(2162, 896, 54, 54), clearance: CLEARANCE },
    // Double folding doors, 48" x 80" at 20.75" with 2" casing.
    { id: 'folding-doors', rect: rect(332 - 32, 0, 768 + 64, 1280 + 32), clearance: CLEARANCE },
    // 20" x 20" return vent at x = 98", 6.25" up.
    { id: 'vent', rect: rect(1568, 100, 320, 320), clearance: CLEARANCE },
    { id: 'trim:baseboard', rect: rect(0, 0, 4480, 96), clearance: CLEARANCE },
    // The locked 55" TV: 48.625" x 27.875" at (183.5", 28.875"). Its clearance is the gap.
    { id: 'tv', rect: rect(2936, 462, 778, 446), clearance: sx(2 * IN) },
  ],
  items: sized('o', [[11, 14], [11, 14], [8, 10], [8, 10], [12, 12], [10, 8], [5, 7], [7, 5]]),
};

/** The four realistic walls, in the order the spike notes list them. */
export const realisticWalls: LayoutFixture[] = [realisticQaSix, realisticQaMixed, realisticTv, realisticOwnerRoom];

/**
 * Walls with a staying piece the cluster is composed with (docs/spikes/salon-locked.md). The first two
 * are the app's default room as an area run sees "Right of the door" (`defaultRoomAreas` below): the
 * area is the zone, the locked TV stands hard against its left end at its 6" clearance, and the frames
 * are the ones a whole-wall run sends there for 16 and for 30 onboarding frames.
 * The other two are on the 12' wall: a piece on its center line, and one near its left end.
 */
const rightOfDoor = rect(182.5 * IN, 9 * IN, 94.5 * IN, 78 * IN);
// The right 12' of the room, from just left of the door: what the debug page draws. The engine never sees it.
const roomRight = rect(136 * IN, 0, 144 * IN, 1584);
// The default room's obstacles as an arrange run sends them: the locked TV is a staying piece at its 6" clearance.
const roomObstacles = (): Obstacle[] => [
  ...realisticOwnerRoom.obstacles.filter((o) => o.id !== 'tv'),
  { id: 'tv', rect: rect(2936, 462, 778, 446), clearance: sx(6 * IN), role: 'piece' },
];

export const salonRoomTvEight: LayoutFixture = {
  name: 'Salon: default room, TV and 8 frames beside it',
  wall: roomRight,
  zone: rightOfDoor,
  obstacles: roomObstacles(),
  items: sized('r', [[16, 20], [16, 20], [8, 10], [8, 10], [8, 10], [8, 10], [8, 10], [8, 10]]),
};

export const salonRoomTvFourteen: LayoutFixture = {
  name: 'Salon: default room, TV and 14 frames beside it',
  wall: roomRight,
  zone: rightOfDoor,
  obstacles: roomObstacles(),
  items: sized('t', [[16, 20], [16, 20], ...Array.from({ length: 12 }, () => [8, 10] as const)]),
};

export const salonPieceCentered: LayoutFixture = {
  name: 'Salon: locked 24x36 centered, 10 frames',
  wall,
  zone: salonZone,
  // A 24" x 36" piece the user has locked on the wall's center line, centered on 60". Its clearance is the gap.
  obstacles: [{ id: 'locked', rect: rect(60 * IN, 42 * IN, 24 * IN, 36 * IN), clearance: sx(2 * IN), role: 'piece' }],
  items: sized('c', [[16, 20], [11, 14], [11, 14], [14, 11], [8, 10], [8, 10], [12, 12], [10, 8], [5, 7], [7, 5]]),
};

export const salonPieceAtEnd: LayoutFixture = {
  name: 'Salon: locked 24x36 near the left end, 9 frames',
  wall,
  zone: salonZone,
  // A 24" x 36" piece the user has locked 5" from the left end of the usable wall, centered on 57".
  obstacles: [{ id: 'locked', rect: rect(8 * IN, 39 * IN, 24 * IN, 36 * IN), clearance: sx(2 * IN), role: 'piece' }],
  items: sized('e', nineMixed),
};

/** The walls with a staying piece, after the twelve above. */
export const salonPieceWalls: LayoutFixture[] = [salonRoomTvEight, salonRoomTvFourteen, salonPieceCentered, salonPieceAtEnd];

export const fixtures: LayoutFixture[] = [
  gateWallEqual,
  gateWallMixed,
  gateWallMixedMedium,
  gateWallSmall,
  ...salonWalls,
  salonThirty,
  ...salonExtraWalls,
  ...symmetricWalls,
  ...realisticWalls,
  ...salonPieceWalls,
];

/**
 * Layout areas: the example room (`realisticOwnerRoom`) as the app's default room ships it, with its
 * two suggested areas, "between the doors" and "right of the door", and the locked TV as a staying
 * piece at its 6" clearance. Not in `fixtures`: it has areas instead of one zone. Its pieces are chosen by each test.
 */
export interface AreasFixture {
  readonly name: string;
  readonly wall: Rect;
  readonly obstacles: Obstacle[];
  readonly areas: ReadonlyArray<{ readonly id: string; readonly rect: Rect }>;
  readonly anchorY: Sx;
}

export const defaultRoomAreas: AreasFixture = {
  name: 'Areas: the default room, two layout areas',
  wall: realisticOwnerRoom.wall,
  obstacles: roomObstacles(),
  areas: [
    { id: 'between-doors', rect: rect(73.75 * IN, 9 * IN, 66.75 * IN, 78 * IN) },
    { id: 'right-of-door', rect: rect(182.5 * IN, 9 * IN, 94.5 * IN, 78 * IN) },
  ],
  anchorY: sx(58 * IN),
};
