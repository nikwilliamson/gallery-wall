import { describe, expect, it } from 'vitest';
import { keepOuts, type Obstacle } from '../src/keepout';
import { rect } from '../src/rect';
import { inches } from '../src/units';
import { defaultZone, MIN_SYMMETRIC_ZONE } from '../src/zone';
import { DEFAULT_CONSTRAINTS, wallBounds, type Fixture, type Wall } from '../src/wall';

const r = (x: number, y: number, w: number, h: number) => rect(inches(x), inches(y), inches(w), inches(h));

const wall = r(0, 0, 144, 96);
const margin = inches(3);
const centerline = inches(57);

const opening = (id: string, x: number, y: number, w: number, h: number): Obstacle => ({
  id,
  rect: r(x, y, w, h),
  clearance: inches(3),
  kind: 'opening',
});
const trim = (id: string, x: number, y: number, w: number, h: number): Obstacle => ({
  id,
  rect: r(x, y, w, h),
  clearance: inches(3),
  kind: 'trim',
});
const baseboard = trim('trim:baseboard', 0, 0, 144, 5);

describe('defaultZone: symmetric about the centerline', () => {
  it('has a 24" minimum', () => {
    expect(MIN_SYMMETRIC_ZONE).toBe(384);
  });

  it('on a bare wall is the margin-inset wall, cut to be symmetric', () => {
    // Clear span is 3"..93"; 36" each side of 57" fits, so 21"..93".
    expect(defaultZone(wall, [], centerline, margin)).toEqual(r(3, 21, 138, 72));
  });

  it('is limited by the floor side when the centerline is low', () => {
    // 3"..93" clear; 27" below a 30" centerline, so 3"..57".
    expect(defaultZone(wall, [], inches(30), margin)).toEqual(r(3, 3, 138, 54));
  });

  it('starts right of a door at the left, clear of its casing plus clearance', () => {
    // Door 36"x80" with 3" casing at x = 8": body 5"..47" x 0"..83"; inflated to 2"..50" x ..86".
    // Baseboard 5" + 3" margin puts the floor of the zone at 8"; the ceiling margin at 93".
    // Symmetric about 57": min(57 - 8, 93 - 57) = 36" each way, so 21"..93".
    const zone = defaultZone(wall, [baseboard, opening('door', 5, 0, 42, 83)], centerline, margin);
    expect(zone).toEqual(r(50, 21, 91, 72));
    expect(zone).toEqual({ x: 800, y: 336, w: 1456, h: 1152 });
  });

  it('gives the same door zone from real wall data, leaving small fixtures inside it', () => {
    const wallData: Wall = {
      width: inches(144),
      heightLeft: inches(96),
      heightRight: inches(96),
      color: '#ffffff',
      trim: { baseboard: { height: inches(5), keepOut: true }, crown: null, chairRail: null },
    };
    const fixtures: Fixture[] = [
      {
        type: 'door',
        id: 'door',
        label: 'Door',
        x: inches(8),
        width: inches(36),
        height: inches(80),
        casingWidth: inches(3),
      },
      { type: 'fixture', id: 'switch', label: 'Switch', preset: 'switch', shape: 'rect', rect: r(54, 46, 3, 5) },
    ];
    // The 57" centerline the first case uses, whatever the default is.
    const c = { ...DEFAULT_CONSTRAINTS, centerlineHeight: centerline };
    const blockers = keepOuts(wallData, fixtures, c).filter((o) => o.kind !== 'fixture');
    const zone = defaultZone(wallBounds(wallData), blockers, c.centerlineHeight, c.edgeMargin);
    expect(zone).toEqual(r(50, 21, 91, 72));
  });

  it('is limited by a crown when the crown is closer than the floor', () => {
    // Crown 6" deep + 3": ceiling of the zone at 87", so 30" each side of 57".
    const crown = trim('trim:crown', 0, 90, 144, 6);
    expect(defaultZone(wall, [baseboard, crown], centerline, margin)).toEqual(r(3, 27, 138, 60));
  });

  it('still avoids a floor strip that stops short of the full width', () => {
    // The strip (inflated top at 4") does not cover the floor, so the floor margin stays at 3",
    // but the best rectangle is the full width above the strip: 16" each side of 20".
    const partial = trim('strip', 0, 0, 60, 1);
    expect(defaultZone(wall, [partial], inches(20), margin)).toEqual(r(3, 4, 138, 32));
  });

  it('lets a full-width baseboard set the floor of the zone, even below the edge margin', () => {
    const low: Obstacle = { id: 'trim:baseboard', rect: r(0, 0, 144, 1), clearance: inches(0), kind: 'trim' };
    expect(defaultZone(wall, [low], inches(20), margin)).toEqual(r(3, 1, 138, 38));
  });

  it('picks the larger side of a wide window that straddles the centerline', () => {
    // Window body 60"..110" x 30"..80"; inflated 57"..113" x 27"..83".
    // Left of it: 3"..57" (54" wide). Right: 113"..141" (28" wide).
    const win = opening('window', 60, 30, 50, 50);
    expect(defaultZone(wall, [win], centerline, margin)).toEqual(r(3, 21, 54, 72));
    // Mirrored: the larger side is now on the right.
    const mirrored = opening('window', 34, 30, 50, 50);
    expect(defaultZone(wall, [mirrored], centerline, margin)).toEqual(r(87, 21, 54, 72));
  });

  it('breaks a tie between equal sides of a centered window by taking the smaller x', () => {
    // Inflated window 60"..84": both sides are 57" wide and equally far from the wall center.
    const win = opening('window', 63, 30, 18, 50);
    expect(defaultZone(wall, [win], centerline, margin)).toEqual(r(3, 21, 57, 72));
  });

  it('breaks a tie on area by taking the side nearer the wall center, even at a larger x', () => {
    // Inflated windows at 43"..53" and 93"..150": clear spans 3"..43" and 53"..93", both 40" wide.
    const a = opening('w1', 46, 30, 4, 50);
    const b = opening('w2', 96, 30, 51, 50);
    expect(defaultZone(wall, [a, b], centerline, margin)).toEqual(r(53, 21, 40, 72));
    expect(defaultZone(wall, [b, a], centerline, margin)).toEqual(r(53, 21, 40, 72));
  });

  it('ignores a blocker with no area', () => {
    const nothing: Obstacle = { id: 'none', rect: r(70, 57, 0, 0), clearance: inches(0), kind: 'opening' };
    expect(defaultZone(wall, [nothing], centerline, margin)).toEqual(r(3, 21, 138, 72));
  });
});

describe('defaultZone: fallback', () => {
  it('drops symmetry when the symmetric rectangle is under 24" tall', () => {
    // Wainscot to 48" + 3": clear span 51"..93". Symmetric about 57" would be only 12" tall,
    // so take the largest clear rectangle that spans the centerline instead.
    const wainscot = trim('trim:chair-rail', 0, 0, 144, 48);
    expect(defaultZone(wall, [wainscot], centerline, margin)).toEqual(r(3, 51, 138, 42));
  });

  it('drops symmetry when the symmetric rectangle is under 24" wide', () => {
    // 60" wall; inflated door 2"..40" x ..86". The slot right of it is 17" wide.
    const narrow = r(0, 0, 60, 96);
    const door = opening('door', 5, 0, 32, 83);
    expect(defaultZone(narrow, [door], centerline, margin)).toEqual(r(40, 3, 17, 90));
  });

  it('keeps the symmetric rectangle at exactly 24"', () => {
    // Clear span 45"..93": 12" each side of 57".
    const wainscot = trim('trim:chair-rail', 0, 0, 144, 42);
    expect(defaultZone(wall, [wainscot], centerline, margin)).toEqual(r(3, 45, 138, 24));
  });

  it('takes the largest clear rectangle anywhere when the centerline is blocked across the wall', () => {
    // A full-width band 50"..60", inflated to 47"..63". Below: 3"..47" (44"). Above: 63"..93" (30").
    const band = trim('band', 0, 50, 144, 10);
    expect(defaultZone(wall, [band], centerline, margin)).toEqual(r(3, 3, 138, 44));
  });

  it('takes the largest clear rectangle anywhere when the centerline is outside the wall', () => {
    expect(defaultZone(wall, [], inches(120), margin)).toEqual(r(3, 3, 138, 90));
  });

  it('prefers a small rectangle spanning the centerline to a bigger one that does not', () => {
    // Inflated window 0"..120" x 40"..70" leaves an 21" slot at the right that spans 57",
    // and much larger bands above and below that do not.
    const win = opening('window', 0, 43, 117, 24);
    expect(defaultZone(wall, [win], centerline, margin)).toEqual(r(120, 3, 21, 90));
  });
});

describe('defaultZone: nothing clear', () => {
  it('is null when a blocker covers the whole wall', () => {
    expect(defaultZone(wall, [opening('all', 0, 0, 144, 96)], centerline, margin)).toBeNull();
  });

  it('is null when several blockers together cover the wall', () => {
    const blockers = [opening('l', 0, 0, 72, 96), opening('r', 72, 0, 72, 96)];
    expect(defaultZone(wall, blockers, centerline, margin)).toBeNull();
  });

  it('is null when the wall is no bigger than its margins', () => {
    expect(defaultZone(r(0, 0, 6, 96), [], centerline, margin)).toBeNull();
    expect(defaultZone(r(0, 0, 144, 5), [], inches(2), margin)).toBeNull();
  });
});
