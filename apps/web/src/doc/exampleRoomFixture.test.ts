/**
 * Pins the layout package's example room (`defaultRoomAreas`, which the Salon harness in
 * packages/layout/test/exampleRoom.ts runs against) to the request this app really sends for the
 * default room. If the room, its areas or the ceiling margin change, this fails, and the fixture
 * (packages/layout/src/fixtures.ts) has to follow.
 */
import { sx } from '@salon/geometry';
import { defaultRoomAreas, type Obstacle, type Placement } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import { EXAMPLE_OPTS, EXAMPLE_SPECS, exampleItems, readingOrderOf } from '../../../../packages/layout/test/exampleRoom';
import { createDefaultWall } from './defaultRoom';
import { addFrames, pile } from './layoutTesting';
import { buildLayoutRequest, readingOrder } from './toLayoutRequest';

/** What the engine sees of an obstacle that matters here: its rect, clearance and role, in a fixed order, without ids. */
function norm(obstacles: readonly Obstacle[]) {
  return obstacles
    .map((o) => ({ rect: o.rect, clearance: o.clearance, role: o.role ?? null }))
    .sort((a, b) => a.rect.x - b.rect.x || a.rect.y - b.rect.y || a.rect.w - b.rect.w || a.rect.h - b.rect.h);
}

/** The whole-wall Salon request on the default room. It needs something to arrange; the pieces do not matter to what is checked. */
function wallRequest() {
  const doc = addFrames(createDefaultWall(), pile(12));
  const req = buildLayoutRequest(doc, { kind: 'wall' }, { mode: 'salon', seed: 0 });
  if (!req.ok) throw new Error(`no request: ${req.reason}`);
  return req;
}

describe('the example room', () => {
  it('defaultRoomAreas is the request the example room sends', () => {
    const req = wallRequest();

    expect(req.areas!.map((a) => a.spec.rect)).toEqual(defaultRoomAreas.areas.map((a) => a.rect));
    expect(norm(req.obstacles)).toEqual(norm(defaultRoomAreas.obstacles)); // rect, clearance, role, sorted, ids dropped
    expect(req.opts.anchorY).toBe(defaultRoomAreas.anchorY);
  });

  it('the harness runs the engine with the options and area specs the app sends (ids aside)', () => {
    const req = wallRequest();
    const withoutId = <T extends { id: string }>(spec: T) => ({ ...spec, id: undefined });

    // The app runs a Salon request as Organic now, which spreads; the Salon harness keeps the rest of the request.
    expect({ ...EXAMPLE_OPTS, spread: true }).toEqual({ ...req.opts, mode: 'salon' });
    expect(EXAMPLE_SPECS.map(withoutId)).toEqual(req.areas!.map((a) => withoutId({ ...a.spec, mode: 'salon' as const })));
  });

  it('readingOrderOf lists pieces in the app’s reading order', () => {
    const IN = 16;
    const items = exampleItems({ '5x7': 3, '8x10': 3, '11x14': 3 });
    // Scattered over uneven rows.
    const placements: Placement[] = items.map((it, i) => ({
      id: it.id,
      x: sx(((i * 7) % 9) * 14 * IN),
      y: sx((20 + ((i * 5) % 4) * 11 + (i % 3)) * IN),
    }));
    const pieces = items.map((it, i) => ({ id: it.id, rect: { x: placements[i]!.x, y: placements[i]!.y, w: it.w, h: it.h } }));
    expect(readingOrderOf(items, placements).map((it) => it.id)).toEqual(readingOrder(pieces).map((p) => p.id));
  });
});
