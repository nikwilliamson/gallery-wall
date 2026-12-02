import { inches } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { newGroupId } from './ids';
import type { AreaId } from './types';
import {
  ARRANGE_WITHIN_WALL,
  describeEngineError,
  describeFailure,
  describeSalonSeed,
  describeSummary,
  describeSymmetricSeed,
  describeWarning,
  layoutCommitLabel,
  SHUFFLE_ONE_LAYOUT,
  SHUFFLE_STEPS_AREAS,
  shuffleBlockedReason,
  type LayoutFitFailure,
  type LayoutSummary,
} from './layoutMessages';

const summary: LayoutSummary = {
  mode: 'grid',
  seed: 0,
  pieces: 12,
  lockedLeft: 0,
  gap: inches(2),
  minGap: inches(2),
  centerlineHeight: inches(57),
  warnings: [],
};

const failure: LayoutFitFailure = {
  mode: 'grid',
  scope: { kind: 'wall' },
  gaps: { gap: inches(2) },
  pieces: 12,
  reason: 'overflow',
  overflowW: inches(14),
  overflowH: inches(0),
  gapThatFits: inches(1.25),
};

describe('layoutCommitLabel', () => {
  it('names the count and the mode', () => {
    expect(layoutCommitLabel(12, 'grid')).toBe('Arrange 12 pieces: Grid');
    expect(layoutCommitLabel(1, 'salon')).toBe('Arrange 1 piece: Salon');
  });

  it('names the group of a group run, and the area of an area run', () => {
    expect(layoutCommitLabel(3, 'row', 'Group 1')).toBe('Arrange Group 1: Row');
    expect(layoutCommitLabel(6, 'salon', undefined, 'Between the doors')).toBe('Arrange 6 pieces in Between the doors: Salon');
    expect(layoutCommitLabel(1, 'grid', undefined, 'Wall')).toBe('Arrange 1 piece in Wall: Grid');
  });
});

describe('describeSummary', () => {
  it('says how many pieces were arranged', () => {
    expect(describeSummary(summary, 'imperial')).toEqual(['Arranged 12 pieces.']);
    expect(describeSummary({ ...summary, pieces: 1 }, 'imperial')).toEqual(['Arranged 1 piece.']);
  });

  it('translates the engine’s warnings and counts the locked pieces left in place', () => {
    const lines = describeSummary(
      {
        ...summary,
        lockedLeft: 2,
        warnings: [
          { code: 'cells-skipped', detail: '2 grid cells were skipped to keep clear of obstacles.' },
          { code: 'off-centerline', detail: 'The grid was moved off the centerline to stay inside the layout zone.' },
        ],
      },
      'imperial',
    );
    expect(lines).toEqual(['Arranged 12 pieces.', 'Skipped 2 grid positions blocked by fixtures.', 'Couldn\'t center on 57"; moved to fit.', '2 locked pieces stayed put.']);
    expect(describeSummary({ ...summary, lockedLeft: 1 }, 'imperial')[1]).toBe('1 locked piece stayed put.');
  });

  it('over layout areas says where the pieces went, leaving out an area with none, and names each area’s warnings', () => {
    const areas = {
      ...summary,
      pieces: 14,
      areas: [
        { id: 'a' as AreaId, name: 'Between the doors', pieces: 8, warnings: [{ code: 'off-centerline' as const, detail: 'moved' }] },
        { id: 'b' as AreaId, name: 'Right of the door', pieces: 6, warnings: [] },
        { id: 'c' as AreaId, name: 'Hall', pieces: 0, warnings: [{ code: 'cells-skipped' as const, detail: '2 cells' }] },
      ],
    };
    expect(describeSummary(areas, 'imperial')).toEqual([
      'Arranged 14 pieces.',
      '8 in Between the doors, 6 in Right of the door.',
      "Between the doors: Couldn't center on 57\"; moved to fit.",
      'Hall: Skipped 2 grid positions blocked by fixtures.',
    ]);
  });

  it('over one area that got everything, still names it', () => {
    const one = { ...summary, pieces: 4, areas: [{ id: 'a' as AreaId, name: 'Wall', pieces: 4, warnings: [] }] };
    expect(describeSummary(one, 'imperial')).toEqual(['Arranged 4 pieces.', '4 in Wall.']);
  });

  it('says when overlapping areas were skipped, with or without areas used', () => {
    expect(describeSummary({ ...summary, skippedAreas: true }, 'imperial')).toEqual(['Arranged 12 pieces.', 'Overlapping areas were skipped.']);
    const used = { ...summary, skippedAreas: true, areas: [{ id: 'a' as AreaId, name: 'Left', pieces: 12, warnings: [] }] };
    expect(describeSummary(used, 'imperial')).toEqual(['Arranged 12 pieces.', '12 in Left.', 'Overlapping areas were skipped.']);
  });

  it('uses the display unit', () => {
    const warning = { code: 'off-centerline', detail: '' } as const;
    expect(describeWarning(warning, summary, 'metric')).toBe("Couldn't center on 1448 mm; moved to fit.");
  });

  it('counts one skipped position, and copes with a detail it cannot read', () => {
    expect(describeWarning({ code: 'cells-skipped', detail: '1 grid cell was skipped to keep clear of obstacles.' }, summary, 'imperial')).toBe(
      'Skipped 1 grid position blocked by fixtures.',
    );
    expect(describeWarning({ code: 'cells-skipped', detail: 'some' }, summary, 'imperial')).toBe('Skipped grid positions blocked by fixtures.');
  });

  it('says why a mirrored layout could not be made, in the engine’s words, and what was done instead', () => {
    const fallback = (detail: string): string => describeWarning({ code: 'symmetric-fallback', detail }, summary, 'imperial');
    expect(fallback('3 pieces have no matching partner.')).toBe("Couldn't make a mirrored layout: 3 pieces have no matching partner. Arranged as Salon instead.");
    // The reason follows a colon, so its first letter is lowered.
    expect(fallback('A fixture on the left breaks the mirror.')).toBe("Couldn't make a mirrored layout: a fixture on the left breaks the mirror. Arranged as Salon instead.");
    expect(fallback('Not enough room for a mirrored layout')).toBe("Couldn't make a mirrored layout: not enough room for a mirrored layout. Arranged as Salon instead.");
    expect(fallback('  ')).toBe("Couldn't make a mirrored layout. Arranged as Salon instead.");
    expect(
      describeSummary({ ...summary, mode: 'symmetric', pieces: 5, warnings: [{ code: 'symmetric-fallback', detail: '5 pieces have no matching partner.' }] }, 'imperial'),
    ).toEqual(['Arranged 5 pieces.', "Couldn't make a mirrored layout: 5 pieces have no matching partner. Arranged as Salon instead."]);
  });

  it('explains the marks when the gap is under the wall’s minimum', () => {
    const lines = describeSummary({ ...summary, gap: inches(1.25) }, 'imperial');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('under the wall’s minimum of 2"');
  });
});

describe('describeFailure', () => {
  it('overflow: how much more room at this gap, and the gap that fits', () => {
    expect(describeFailure(failure, 'imperial')).toEqual({
      text: 'These pieces need 14" more width and 0" more height at a 2" gap.',
      advice: 'Use a smaller gap, or select fewer pieces.',
      gapAction: 'Use a 1 1/4" gap',
      wallAction: null,
    });
  });

  it('overflow with no gap that fits offers no gap', () => {
    const message = describeFailure({ ...failure, overflowH: inches(3.5), gapThatFits: null }, 'imperial');
    expect(message.text).toBe('These pieces need 14" more width and 3 1/2" more height at a 2" gap.');
    expect(message.gapAction).toBeNull();
    expect(message.advice).toBe('Select fewer pieces, or try another layout.');
  });

  it('a gap of zero that fits is still offered', () => {
    expect(describeFailure({ ...failure, gapThatFits: inches(0) }, 'imperial').gapAction).toBe('Use a 0" gap');
  });

  it('names both gaps of a grid that has two', () => {
    const message = describeFailure({ ...failure, gaps: { gap: inches(1), gapX: inches(1), gapY: inches(3) } }, 'imperial');
    expect(message.text).toBe('These pieces need 14" more width and 0" more height at gaps of 1" across and 3" up.');
  });

  it('blocked: fixtures are in the way, and it never offers to grow anything', () => {
    const message = describeFailure({ ...failure, reason: 'blocked', overflowW: inches(0), gapThatFits: null }, 'imperial');
    expect(message).toEqual({
      text: 'They’d fit an empty wall, but fixtures leave too little clear space.',
      advice: 'Select fewer pieces, or lock some in place and arrange the rest.',
      gapAction: null,
      wallAction: null,
    });
    // Blocked, but a smaller gap would get the pieces past what is in the way: the gap is offered.
    expect(describeFailure({ ...failure, reason: 'blocked', overflowW: inches(0) }, 'imperial')).toMatchObject({
      advice: 'Use a smaller gap, or select fewer pieces.',
      gapAction: 'Use a 1 1/4" gap',
    });
    for (const m of [message, describeFailure(failure, 'imperial')]) expect(`${m.text} ${m.advice} ${m.gapAction}`).not.toMatch(/zone|grow|bigger/i);
  });

  it('an area run names the area, never offers the whole wall, and says where else the pieces can go', () => {
    const scope = { kind: 'area', id: 'area1' } as LayoutFitFailure['scope'];
    const inArea = { ...failure, scope, areaName: 'Between the doors' };
    expect(describeFailure(inArea, 'imperial')).toEqual({
      text: 'These pieces need 14" more width and 0" more height at a 2" gap than Between the doors has.',
      advice: 'Use a smaller gap, move some pieces to another area, or enlarge the area.',
      gapAction: 'Use a 1 1/4" gap',
      wallAction: null,
    });
    expect(describeFailure({ ...inArea, gapThatFits: null, pieces: 1 }, 'imperial')).toMatchObject({
      text: 'This piece needs 14" more width and 0" more height at a 2" gap than Between the doors has.',
      advice: 'Move some pieces to another area, or enlarge the area.',
      gapAction: null,
    });
    expect(describeFailure({ ...inArea, reason: 'blocked', overflowW: inches(0), gapThatFits: null }, 'imperial')).toEqual({
      text: 'They’d fit Between the doors if it were empty, but what else is there leaves too little clear space.',
      advice: 'Move some pieces to another area, or enlarge the area.',
      gapAction: null,
      wallAction: null,
    });
    expect(describeFailure({ ...inArea, areaName: undefined }, 'imperial').text).toMatch(/than this area has\.$/);
  });

  it('a whole-wall run over layout areas names the area it could not arrange, and offers the gap but not the wall', () => {
    const wholeWall = { ...failure, areaName: 'Right of the door', pieces: 5 };
    expect(describeFailure(wholeWall, 'imperial')).toEqual({
      text: 'These pieces need 14" more width and 0" more height at a 2" gap than Right of the door has.',
      advice: 'Use a smaller gap, select fewer pieces, or enlarge the area.',
      gapAction: 'Use a 1 1/4" gap',
      wallAction: null,
    });
    expect(describeFailure({ ...wholeWall, gapThatFits: null }, 'imperial').advice).toBe('Select fewer pieces, or enlarge the area.');
    expect(describeFailure({ ...wholeWall, reason: 'blocked', gapThatFits: null }, 'imperial')).toEqual({
      text: 'They’d fit Right of the door if it were empty, but what else is there leaves too little clear space.',
      advice: 'Select fewer pieces, or enlarge the area.',
      gapAction: null,
      wallAction: null,
    });
  });

  it('a piece that fits no layout area says so plainly, and offers neither a gap nor the wall', () => {
    expect(describeFailure({ ...failure, tooBigForAnyArea: 3, gapThatFits: null }, 'imperial')).toEqual({
      text: '3 pieces are too big for any layout area.',
      advice: 'Enlarge an area, or remove the areas to arrange across the whole wall.',
      gapAction: null,
      wallAction: null,
    });
    expect(describeFailure({ ...failure, tooBigForAnyArea: 1, gapThatFits: null }, 'imperial').text).toBe('1 piece is too big for any layout area.');
  });

  it('speaks of one piece as one', () => {
    expect(describeFailure({ ...failure, pieces: 1 }, 'imperial').text).toBe('This piece needs 14" more width and 0" more height at a 2" gap.');
    expect(describeFailure({ ...failure, pieces: 1, reason: 'blocked' }, 'imperial').text).toMatch(/^It’d fit/);
  });

  it('uses the display unit', () => {
    expect(describeFailure(failure, 'metric').text).toBe('These pieces need 356 mm more width and 0 mm more height at a 51 mm gap.');
  });
});

describe('describeSalonSeed', () => {
  it('seed 0 is the first layout, and the pool wraps at 16', () => {
    expect(describeSalonSeed(0)).toBe('Layout 1 of up to 16');
    expect(describeSalonSeed(2)).toBe('Layout 3 of up to 16');
    expect(describeSalonSeed(16)).toBe('Layout 1 of up to 16');
    expect(describeSalonSeed(-1)).toBe('Layout 16 of up to 16');
  });

  it('uses the engine’s own count when it gives one', () => {
    expect(describeSalonSeed(18, { index: 2, count: 11 })).toBe('Layout 3 of 11');
    expect(describeSalonSeed(2, { index: 0, count: 0 })).toBe('Layout 3 of up to 16');
  });
});

describe('describeSymmetricSeed', () => {
  it('uses the engine’s count when it gives one, and the seed alone otherwise', () => {
    expect(describeSymmetricSeed(1, { index: 1, count: 3 })).toBe('Layout 2 of 3');
    expect(describeSymmetricSeed(0)).toBe('Layout 1');
    expect(describeSymmetricSeed(2, { index: 0, count: 0 })).toBe('Layout 3');
    expect(describeSymmetricSeed(-4)).toBe('Layout 1');
  });
});

describe('shuffleBlockedReason', () => {
  it('the hint after a run over layout areas makes no "Layout N of M" claim', () => {
    expect(SHUFFLE_STEPS_AREAS).toBe('Shuffle steps each area to its next layout.');
  });

  const never = 'Arrange first.';

  it('Salon always has another layout; nothing arranged yet has none', () => {
    expect(shuffleBlockedReason('salon', undefined, never)).toBeNull();
    expect(shuffleBlockedReason('salon', { index: 0, count: 1 }, never)).toBeNull();
    expect(shuffleBlockedReason(null, undefined, never)).toBe(never);
  });

  it('Symmetric has another unless the engine said there is only one', () => {
    expect(shuffleBlockedReason('symmetric', { index: 0, count: 3 }, never)).toBeNull();
    // After a reload the count is not known: Shuffle is offered, and the engine wraps.
    expect(shuffleBlockedReason('symmetric', undefined, never)).toBeNull();
    expect(shuffleBlockedReason('symmetric', { index: 0, count: 1 }, never)).toBe(SHUFFLE_ONE_LAYOUT);
  });

  it('Grid and Row have one result', () => {
    expect(shuffleBlockedReason('grid', undefined, never)).toMatch(/Grid and Row have one result/);
    expect(shuffleBlockedReason('row', undefined, never)).toMatch(/Salon and Symmetric/);
  });
});

describe('describeFailure for a group run', () => {
  const group = newGroupId(() => 'g');
  const inBox = { ...failure, scope: { kind: 'group', id: group } as const };

  it('held to the group’s box, it offers the whole wall', () => {
    expect(describeFailure(inBox, 'imperial')).toEqual({
      text: 'These pieces need 14" more width and 0" more height at a 2" gap than the group’s box has.',
      advice: 'Arrange them within the whole wall, or use a smaller gap.',
      gapAction: 'Use a 1 1/4" gap',
      wallAction: 'Arrange within the whole wall instead',
    });
    expect(describeFailure({ ...inBox, gapThatFits: null }, 'imperial').advice).toBe('Arrange them within the whole wall, or try another layout.');
    expect(describeFailure({ ...inBox, reason: 'blocked', gapThatFits: null }, 'imperial')).toMatchObject({
      text: 'The group’s pieces would fit its box if it were empty, but what else is there leaves too little clear space.',
      wallAction: ARRANGE_WITHIN_WALL,
    });
  });

  it('already given the whole wall, it reads like any other failure and offers nothing more', () => {
    const onWall = { ...failure, scope: { kind: 'group', id: group, within: 'wall' } as const };
    expect(describeFailure(onWall, 'imperial')).toMatchObject({ text: 'These pieces need 14" more width and 0" more height at a 2" gap.', wallAction: null });
  });

  it('labels the undo step with the group’s name', () => {
    expect(layoutCommitLabel(3, 'row', 'Sofa cluster')).toBe('Arrange Sofa cluster: Row');
    expect(layoutCommitLabel(3, 'row')).toBe('Arrange 3 pieces: Row');
  });
});

describe('describeEngineError', () => {
  it('names the mode and passes the engine’s own sentence on', () => {
    expect(describeEngineError('salon', 'boom')).toBe('Salon couldn’t run: boom');
    expect(describeEngineError('grid', 'Layout worker failed: boom')).toBe('Grid couldn’t run: Layout worker failed: boom');
  });
});
