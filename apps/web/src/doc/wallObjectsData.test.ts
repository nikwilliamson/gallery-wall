import { describe, expect, it } from 'vitest';
import { createEmptyDoc } from './defaults';
import { parseDoc } from './schema';
import { wallObjectItem } from './wallObjects';
import { WALL_OBJECTS } from './wallObjectsData';

describe('the wall-objects catalogue', () => {
  it('lists 117 pieces in 11 categories', () => {
    expect(WALL_OBJECTS.entries).toHaveLength(117);
    expect(WALL_OBJECTS.categories).toHaveLength(11);
    expect(WALL_OBJECTS.byId.size).toBe(117);
  });

  it('reads the brass sunburst with its core', () => {
    const sun = WALL_OBJECTS.byId.get('mirror-sunburst-brass-30');
    expect(sun?.shape).toBe('radial');
    expect(sun?.coreRatio).toBeCloseTo(1 / 3);
  });

  it('gives every piece an item the schema accepts', () => {
    const doc = createEmptyDoc();
    for (const entry of WALL_OBJECTS.entries) {
      const item = wallObjectItem(doc, entry, { x: 0 as never, y: 0 as never });
      doc.items[item.id] = item;
      doc.itemOrder.push(item.id);
    }
    expect(parseDoc(doc)).toMatchObject({ ok: true });
  });
});
