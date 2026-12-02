import { inches, sx } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { newGroupId } from './ids';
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
  shownFor,
  shuffleBlockedReason,
  shuffleHints,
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
  scope: { kind: 'wall', key: '' },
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

describe('the gap a run used (G8)', () => {
  it('a gap that was rounded up to the grid is reported as the gap used, and that is what is held against the wall’s minimum', () => {
    // 1 15/16" was typed; the pieces were placed 2" apart, which is the wall's minimum: nothing is too close.
    const lines = describeSummary({ ...summary, gap: inches(2), roundedFrom: sx(31), minGap: inches(2) }, 'imperial');
    expect(lines).toEqual(['Arranged 12 pieces.', 'Used a 2" gap (rounded up from 1 15/16").']);
    expect(lines.join(' ')).not.toMatch(/under the wall/);
  });

  it('a gap really under the minimum still says so, after the rounding', () => {
    // 1 7/16" typed, 1 1/2" used, 2" minimum.
    const lines = describeSummary({ ...summary, gap: inches(1.5), roundedFrom: sx(23), minGap: inches(2) }, 'imperial');
    expect(lines[1]).toBe('Used a 1 1/2" gap (rounded up from 1 7/16").');
    expect(lines[2]).toMatch(/^This gap is under the wall’s minimum of 2"/);
  });

  it('a gap on the grid says nothing about rounding', () => {
    expect(describeSummary({ ...summary, gap: inches(2) }, 'imperial')).toEqual(['Arranged 12 pieces.']);
    expect(describeSummary({ ...summary, gap: inches(2), roundedFrom: inches(2) }, 'imperial')).toEqual(['Arranged 12 pieces.']);
  });
});

describe('describeFailure', () => {
  it('overflow: how much more room at this gap, and the gap that fits', () => {
    expect(describeFailure(failure, 'imperial')).toEqual({
      text: 'These pieces need 14" more width at a 2" gap.',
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
    expect(message.text).toBe('These pieces need 14" more width at gaps of 1" across and 3" up.');
  });

  it('never prints a dimension that is not short (G8)', () => {
    const tall = describeFailure({ ...failure, overflowW: inches(0), overflowH: inches(124.6875), gapThatFits: null }, 'imperial');
    expect(tall.text).toBe('These pieces need 124 11/16" more height at a 2" gap.');
    expect(describeFailure({ ...failure, overflowH: inches(3.5) }, 'imperial').text).toBe('These pieces need 14" more width and 3 1/2" more height at a 2" gap.');
    // Neither is short by a measurable amount: it still reads as a sentence.
    expect(describeFailure({ ...failure, overflowW: inches(0), overflowH: inches(0) }, 'imperial').text).toBe('These pieces need more room at a 2" gap.');
    for (const overflowW of [0, 14]) {
      for (const overflowH of [0, 3.5]) {
        const { text, advice } = describeFailure({ ...failure, overflowW: inches(overflowW), overflowH: inches(overflowH) }, 'imperial');
        expect(`${text} ${advice}`).not.toMatch(/(^|\s)0" more/);
      }
    }
  });

  it('one piece that does not fit is larger than the wall: it is named, and nobody is told to select fewer (G8)', () => {
    const one = describeFailure({ ...failure, pieces: 1, pieceLabel: 'Big canvas', overflowW: inches(0), overflowH: inches(124.6875), gapThatFits: null }, 'imperial');
    expect(one).toEqual({
      text: 'Big canvas is larger than the wall.',
      advice: 'It needs 124 11/16" more height inside the wall’s margins. Make it smaller, or change the wall’s size in Edit wall.',
      gapAction: null,
      wallAction: null,
    });
    expect(`${one.text} ${one.advice}`).not.toMatch(/fewer|0" more/);
    // Without a name it is still one piece, and still not "select fewer".
    expect(describeFailure({ ...failure, pieces: 1 }, 'imperial').text).toBe('This piece is larger than the wall.');
    expect(describeFailure({ ...failure, pieces: 1 }, 'imperial').advice).toBe('It needs 14" more width inside the wall’s margins. Make it smaller, or change the wall’s size in Edit wall.');
  });

  it('blocked: says what is in the way, wall features or locked pieces (G8)', () => {
    const blocked = { ...failure, reason: 'blocked', overflowW: inches(0), gapThatFits: null } as const;
    expect(describeFailure({ ...blocked, blockers: 'features' }, 'imperial').text).toBe('They’d fit an empty wall, but wall features leave too little clear space.');
    expect(describeFailure({ ...blocked, blockers: 'pieces' }, 'imperial')).toMatchObject({
      text: 'They’d fit an empty wall, but locked pieces leave too little clear space.',
      advice: 'Unlock or move the locked pieces, or select fewer pieces.',
    });
    expect(describeFailure({ ...blocked, blockers: 'both' }, 'imperial').text).toBe('They’d fit an empty wall, but wall features and locked pieces leave too little clear space.');
    // Not known: worded neutrally.
    expect(describeFailure(blocked, 'imperial').text).toBe('They’d fit an empty wall, but wall features or locked pieces leave too little clear space.');
    // A run on a selection: what stays put is not only what is locked.
    const selection = { ...blocked, scope: { kind: 'selection', ids: ['a', 'b'] } } as const;
    expect(describeFailure({ ...selection, blockers: 'pieces' }, 'imperial')).toMatchObject({
      text: 'They’d fit an empty wall, but the pieces staying put leave too little clear space.',
      advice: 'Move the pieces that are staying put, or select fewer pieces.',
    });
    // One piece: "it", and no "select fewer".
    expect(describeFailure({ ...blocked, pieces: 1, blockers: 'pieces' }, 'imperial')).toMatchObject({
      text: 'It’d fit an empty wall, but locked pieces leave too little clear space.',
      advice: 'Unlock or move the locked pieces, or place it by hand.',
    });
    expect(describeFailure({ ...blocked, pieces: 1, blockers: 'features' }, 'imperial').advice).toBe('Clear some space for it, or place it by hand.');
  });

  it('blocked: something is in the way, and it never offers to grow anything', () => {
    const message = describeFailure({ ...failure, reason: 'blocked', overflowW: inches(0), gapThatFits: null, blockers: 'features' }, 'imperial');
    expect(message).toEqual({
      text: 'They’d fit an empty wall, but wall features leave too little clear space.',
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
    expect(describeFailure({ ...failure, pieces: 1 }, 'imperial').text).toBe('This piece is larger than the wall.');
    // Held to a group's box, one piece is short of the box, not of the wall.
    const boxed = { ...failure, pieces: 1, scope: { kind: 'group', id: newGroupId(() => 'g') } } as const;
    expect(describeFailure(boxed, 'imperial').text).toBe('This piece needs 14" more width at a 2" gap than the group’s box has.');
    expect(describeFailure({ ...failure, pieces: 1, reason: 'blocked' }, 'imperial').text).toMatch(/^It’d fit/);
  });

  it('uses the display unit', () => {
    expect(describeFailure(failure, 'metric').text).toBe('These pieces need 356 mm more width at a 51 mm gap.');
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
      text: 'These pieces need 14" more width at a 2" gap than the group’s box has.',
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
    expect(describeFailure(onWall, 'imperial')).toMatchObject({ text: 'These pieces need 14" more width at a 2" gap.', wallAction: null });
  });

  it('labels the undo step with the group’s name', () => {
    expect(layoutCommitLabel(3, 'row', 'Sofa cluster')).toBe('Arrange Sofa cluster: Row');
    expect(layoutCommitLabel(3, 'row')).toBe('Arrange 3 pieces: Row');
  });
});

describe('shuffleHints (G7)', () => {
  const NEVER = 'Arrange with Salon or Symmetric first, then shuffle for another layout.';
  const salonRun = { mode: 'salon', seed: 2, variants: { index: 2, count: 7 } } as const;

  it('a selection reads everything off the result on show: its mode, and the engine’s own count', () => {
    // The wall's stored values are another run's and are not looked at.
    expect(shuffleHints('selection', { lastMode: 'grid', seed: 9 }, salonRun, NEVER)).toEqual({
      lastMode: 'salon',
      shuffleMode: 'salon',
      shuffleBlocked: null,
      layoutHint: 'Layout 3 of 7',
    });
    expect(shuffleHints('selection', { lastMode: 'salon', seed: 9 }, { mode: 'grid', seed: 0 }, NEVER)).toEqual({
      lastMode: 'grid',
      shuffleMode: 'salon',
      shuffleBlocked: 'Grid and Row have one result. Shuffle is for Salon and Symmetric.',
      layoutHint: null,
    });
  });

  it('a selection with no result of its own on show knows nothing, whatever the wall was last arranged with', () => {
    expect(shuffleHints('selection', { lastMode: 'salon', seed: 4 }, null, NEVER)).toEqual({
      lastMode: null,
      shuffleMode: 'salon',
      shuffleBlocked: NEVER,
      layoutHint: null,
    });
  });

  it('the whole wall falls back to its stored mode for Shuffle, and gives no layout hint without a result', () => {
    // After an undo of an arrange, or a reload: Shuffle can still follow on, but there is no count to show.
    expect(shuffleHints('wall', { lastMode: 'salon', seed: 0 }, null, NEVER)).toEqual({ lastMode: 'salon', shuffleMode: 'salon', shuffleBlocked: null, layoutHint: null });
    expect(shuffleHints('wall', { lastMode: 'symmetric', seed: 1 }, null, NEVER)).toMatchObject({ shuffleMode: 'symmetric', shuffleBlocked: null, layoutHint: null });
    expect(shuffleHints('wall', { lastMode: null, seed: 0 }, null, NEVER)).toMatchObject({ lastMode: null, shuffleBlocked: NEVER, layoutHint: null });
    // With its own result on show, the count is the engine's: never "of up to 16".
    expect(shuffleHints('wall', { lastMode: 'salon', seed: 2 }, salonRun, NEVER).layoutHint).toBe('Layout 3 of 7');
    for (const stored of [0, 1, 5, 17]) expect(shuffleHints('wall', { lastMode: 'salon', seed: stored }, null, NEVER).layoutHint).toBeNull();
  });

  it('a group likewise: its own stored mode for Shuffle, a count only from its own result', () => {
    expect(shuffleHints('group', { lastMode: 'salon', seed: 3 }, null, NEVER)).toEqual({ lastMode: 'salon', shuffleMode: 'salon', shuffleBlocked: null, layoutHint: null });
    expect(shuffleHints('group', { lastMode: 'salon', seed: 3 }, { mode: 'salon', seed: 3, variants: { index: 3, count: 5 } }, NEVER).layoutHint).toBe('Layout 4 of 5');
    expect(shuffleHints('group', null, null, NEVER)).toMatchObject({ lastMode: null, shuffleBlocked: NEVER });
  });

  it('Symmetric: its count when the engine gave one, the one layout it has blocks Shuffle, and Salon without a count says nothing', () => {
    expect(shuffleHints('selection', null, { mode: 'symmetric', seed: 1, variants: { index: 1, count: 3 } }, NEVER)).toMatchObject({ shuffleMode: 'symmetric', shuffleBlocked: null, layoutHint: 'Layout 2 of 3' });
    expect(shuffleHints('selection', null, { mode: 'symmetric', seed: 0, variants: { index: 0, count: 1 } }, NEVER)).toMatchObject({ shuffleBlocked: SHUFFLE_ONE_LAYOUT, layoutHint: 'Layout 1 of 1' });
    expect(shuffleHints('selection', null, { mode: 'symmetric', seed: 1 }, NEVER).layoutHint).toBe('Layout 2');
    expect(shuffleHints('wall', { lastMode: 'salon', seed: 4 }, { mode: 'salon', seed: 4 }, NEVER).layoutHint).toBeNull();
    expect(shuffleHints('wall', { lastMode: 'salon', seed: 4 }, { mode: 'salon', seed: 4, variants: { index: 0, count: 0 } }, NEVER).layoutHint).toBeNull();
  });
});

describe('shownFor (G7)', () => {
  const selectionRun: LayoutSummary = { ...summary, mode: 'salon', scope: { kind: 'selection', key: 'a\nb' } };
  const done = { status: 'done', summary: selectionRun, revision: 7 } as const;

  it('is the result when it came from a run on this same scope and the wall has not changed since', () => {
    expect(shownFor(done, 7, { kind: 'selection', key: 'a\nb' })).toBe(selectionRun);
  });

  it('is null for another scope, other pieces, a wall that has moved on, or no finished run', () => {
    expect(shownFor(done, 7, { kind: 'wall', key: '' })).toBeNull();
    expect(shownFor(done, 7, { kind: 'selection', key: 'a\nc' })).toBeNull();
    expect(shownFor(done, 7, { kind: 'group', key: 'a\nb' })).toBeNull();
    // After an undo the revision is another one.
    expect(shownFor(done, 8, { kind: 'selection', key: 'a\nb' })).toBeNull();
    expect(shownFor({ status: 'idle' }, 7, { kind: 'selection', key: 'a\nb' })).toBeNull();
    expect(shownFor({ status: 'running' }, 7, { kind: 'selection', key: 'a\nb' })).toBeNull();
  });
});

describe('describeEngineError', () => {
  it('names the mode and passes the engine’s own sentence on', () => {
    expect(describeEngineError('salon', 'boom')).toBe('Salon couldn’t run: boom');
    expect(describeEngineError('grid', 'Layout worker failed: boom')).toBe('Grid couldn’t run: Layout worker failed: boom');
  });
});
