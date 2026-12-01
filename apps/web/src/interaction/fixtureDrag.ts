/** How each kind of fixture may be dragged on the canvas (FIX-4). Pure. */
import { wallBounds } from '@salon/geometry';
import { fixtureBody, POSITION_QUANTUM } from '../doc/fixtures';
import type { Fixture, WallDoc } from '../doc/types';
import type { DragSpec } from './machine';

/**
 * A fixture can be dragged anywhere on the wall; nothing on the wall blocks it (A-7). The
 * only limit is the wall itself: the fixture's body stays on it. A door moves along the
 * floor only; a window's vertical position is its sill height.
 */
export function fixtureDragSpec(doc: WallDoc, fixture: Fixture): DragSpec {
  const wall = wallBounds(doc.wall);
  const body = fixtureBody(fixture);
  return {
    origin: { x: body.x, y: body.y },
    axes: fixture.type === 'door' ? 'x' : 'xy',
    min: { x: wall.x, y: wall.y },
    max: { x: wall.x + wall.w - body.w, y: wall.y + wall.h - body.h },
    quantum: POSITION_QUANTUM,
  };
}
