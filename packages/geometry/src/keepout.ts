import { rect, type Rect } from './rect';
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

/** The body of a fixture as a rect, including door/window casing. */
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
  }
}

/**
 * Every keep-out on a wall: one obstacle per fixture (in input order, id = fixture id),
 * then the trim obstacles whose `keepOut` is on, in the order baseboard, chair rail, crown.
 */
export function keepOuts(wall: Wall, fixtures: readonly Fixture[], c: Constraints): Obstacle[] {
  const out: Obstacle[] = fixtures.map((f) => ({
    id: f.id,
    rect: fixtureRect(f),
    clearance: c.fixtureClearance,
    kind: f.type === 'fixture' ? 'fixture' : 'opening',
  }));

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
