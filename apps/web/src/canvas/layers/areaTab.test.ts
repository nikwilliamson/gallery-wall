import { describe, expect, it } from 'vitest';
import { areaTabTop } from './areaTab';

describe('areaTabTop', () => {
  it('puts the tab just above the outline, its bottom on the outline’s top edge', () => {
    expect(areaTabTop(200, 18)).toEqual({ y: 182, outside: true });
    // Exactly room for it under the ceiling: still above.
    expect(areaTabTop(18, 18)).toEqual({ y: 0, outside: true });
  });

  it('puts it just inside, at the outline’s top edge, when above would run off the top of the wall', () => {
    expect(areaTabTop(10, 18)).toEqual({ y: 10, outside: false });
    expect(areaTabTop(0, 18)).toEqual({ y: 0, outside: false });
    // A wall whose top is not at 0.
    expect(areaTabTop(110, 18, 100)).toEqual({ y: 110, outside: false });
    expect(areaTabTop(130, 18, 100)).toEqual({ y: 112, outside: true });
  });
});
