import { rect, type Rect } from './rect';
import { stairsBandAbove, stairsObstacles, stairsTopHeight } from './stairs';
import type { Sx } from './units';
import { wallBounds, type Constraints, type Fixture, type Wall } from './wall';

/**
 * Something gallery items must stay `clearance` away from.
 * Structurally compatible with the layout package's `Obstacle { id, rect, clearance }`.
 */
export interface Obstacle {
  readonly id: string;
  readonly rect: Rect;
  readonly clearance: Sx;
  readonly kind: 'opening' | 'fixture' | 'trim';
}

/**
 * The body of a fixture as a rect, including door/window casing. For stairs it is the
 * flight itself, unclipped: first riser to last riser across, and from the floor up to the
 * top height plus the skirt or rail. The lower- and upper-floor stretches are not part of
 * it; `keepOuts`, which knows the wall's width, covers them.
 */
export function fixtureRect(f: Fixture): Rect {
  switch (f.type) {
    case 'door':
      // On the floor; casing on the left, right and top.
      return rect(f.x - f.casingWidth, 0, f.width + 2 * f.casingWidth, f.height + f.casingWidth);
    case 'window':
      // Casing on all four sides.
      return rect(
        f.x - f.casingWidth,
        f.sillHeight - f.casingWidth,
        f.width + 2 * f.casingWidth,
        f.height + 2 * f.casingWidth,
      );
    case 'fixture':
      // A circle collides as its bounding box (A-23).
      return f.rect;
    case 'stairs': {
      // First to last riser; each step is one tread deep, or a landing's depth. A single step has
      // no run at all, so it keeps its one tread, on the side it rises to: never a rect of no width.
      const landingAfter = new Map(f.landings.map((l) => [l.afterStep, l.depth]));
      let run = 0;
      for (let k = 1; k < f.steps; k++) run += landingAfter.get(k) ?? f.treadDepth;
      const w = Math.max(run, f.treadDepth);
      const x = f.rises === 'right' ? f.x : f.x - w;
      return rect(x, 0, w, stairsTopHeight(f) + stairsBandAbove(f));
    }
  }
}

/**
 * Every keep-out on a wall: one obstacle per fixture (in input order, id = fixture id),
 * then the trim obstacles whose `keepOut` is on, in the order baseboard, chair rail, crown.
 * Stairs give their stepped `stairsObstacles` (kind 'trim', `edgeMargin` clearance) in
 * their place in the fixture order, instead of a single obstacle.
 */
export function keepOuts(wall: Wall, fixtures: readonly Fixture[], c: Constraints): Obstacle[] {
  const out: Obstacle[] = fixtures.flatMap((f): Obstacle[] =>
    f.type === 'stairs'
      ? stairsObstacles(f, wall.width, c.edgeMargin)
      : [
          {
            id: f.id,
            rect: fixtureRect(f),
            clearance: c.fixtureClearance,
            kind: f.type === 'fixture' ? 'fixture' : 'opening',
          },
        ],
  );

  const bounds = wallBounds(wall);
  const trim = (id: string, r: Rect): void => {
    out.push({ id, rect: r, clearance: c.edgeMargin, kind: 'trim' });
  };

  const { baseboard, chairRail, crown } = wall.trim;
  if (baseboard?.keepOut) {
    trim('trim:baseboard', rect(bounds.x, bounds.y, bounds.w, baseboard.height));
  }
  if (chairRail?.keepOut) {
    // 'rail': a band whose top is at `height`. 'wainscot': everything from the floor to `height`.
    const bandBottom = chairRail.mode === 'rail' ? Math.max(0, chairRail.height - chairRail.thickness) : 0;
    trim('trim:chair-rail', rect(bounds.x, bandBottom, bounds.w, chairRail.height - bandBottom));
  }
  if (crown?.keepOut) {
    trim('trim:crown', rect(bounds.x, bounds.y + bounds.h - crown.depth, bounds.w, crown.depth));
  }
  return out;
}
