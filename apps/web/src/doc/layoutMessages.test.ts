import { inches } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { newGroupId } from './ids';
import {
  ARRANGE_WITHIN_WALL,
  describeEngineError,
  describeFailure,
  describeSalonSeed,
  describeSummary,
  describeWarning,
  layoutCommitLabel,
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

  it('uses the display unit', () => {
    const warning = { code: 'off-centerline', detail: '' } as const;
    expect(describeWarning(warning, summary, 'metric')).toBe("Couldn't center on 1448 mm; moved to fit.");
  });

  it('counts one skipped position, and copes with a detail it cannot read', () => {
    expect(describeWarning({ code: 'cells-skipped', detail: '1 grid cell was skipped to keep clear of obstacles.' }, summary, 'imperial')).toBe(
      'Skipped 1 grid position blocked by fixtures.',
    );
    expect(describeWarning({ code: 'cells-skipped', detail: 'some' }, summary, 'imperial')).toBe('Skipped grid positions blocked by fixtures.');
    expect(describeWarning({ code: 'symmetric-fallback', detail: '' }, summary, 'imperial')).toContain('Salon');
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
