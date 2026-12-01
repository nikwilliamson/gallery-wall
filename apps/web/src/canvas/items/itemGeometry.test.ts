import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { canvasGeometry, fitLabel, FLOATER_GAP, frameGeometry, insetBox, mirrorGeometry, tvGeometry } from './itemGeometry';

const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

describe('insetBox', () => {
  it('shrinks each side by its own amount', () => {
    expect(insetBox(box(10, 20, 100, 200), 1, 2, 3, 4)).toEqual(box(11, 22, 96, 194));
  });

  it('never goes negative, and ignores negative insets', () => {
    expect(insetBox(box(10, 20, 100, 200), 80, 0, 80, 0)).toEqual(box(90, 20, 0, 200));
    expect(insetBox(box(10, 20, 100, 200), 500, 500, 0, 0)).toEqual(box(110, 220, 0, 0));
    expect(insetBox(box(10, 20, 100, 200), -5, -5, -5, -5)).toEqual(box(10, 20, 100, 200));
  });
});

describe('frameGeometry', () => {
  const outer = rect(inches(10), inches(30), inches(16), inches(20));

  it('nests moulding, mat and opening, taking the mat top off the top edge', () => {
    const g = frameGeometry({
      rect: outer,
      frameWidth: inches(1),
      mat: { color: 'bright-white', top: inches(2), side: inches(2), bottom: inches(3) },
    });
    expect(g.outer).toEqual(outer);
    expect(g.sight).toEqual(box(inches(11), inches(31), inches(14), inches(18)));
    // 10" x 13", sitting 3" above the sight's bottom edge and 2" below its top.
    expect(g.opening).toEqual(box(inches(13), inches(34), inches(10), inches(13)));
    expect(g.hasMat).toBe(true);
  });

  it('has the opening fill the sight when there is no mat', () => {
    const g = frameGeometry({ rect: outer, frameWidth: inches(1.5), mat: null });
    expect(g.opening).toEqual(g.sight);
    expect(g.sight).toEqual(box(inches(11.5), inches(31.5), inches(13), inches(17)));
    expect(g.hasMat).toBe(false);
  });

  it('clamps impossible numbers to empty boxes instead of negative ones', () => {
    const thick = frameGeometry({ rect: outer, frameWidth: inches(30), mat: null });
    expect(thick.sight).toEqual(box(inches(18), inches(38), 0, inches(4)));
    const matted = frameGeometry({ rect: outer, frameWidth: inches(1), mat: { color: 'black', top: inches(20), side: inches(20), bottom: 0 as never } });
    expect(matted.opening.w).toBe(0);
    expect(matted.opening.h).toBe(0);
  });
});

describe('canvasGeometry', () => {
  const outer = rect(inches(10), inches(30), inches(12), inches(16));

  it('is all face without a floater', () => {
    expect(canvasGeometry({ rect: outer, floater: null })).toEqual({ outer, recess: null, face: outer });
  });

  it('puts a thin frame, then a small gap, then the face', () => {
    const g = canvasGeometry({ rect: outer, floater: { width: inches(0.25), color: 'black' } });
    expect(g.recess).toEqual(box(inches(10.25), inches(30.25), inches(11.5), inches(15.5)));
    expect(g.face).toEqual(box(inches(10.25) + FLOATER_GAP, inches(30.25) + FLOATER_GAP, inches(11.5) - 2 * FLOATER_GAP, inches(15.5) - 2 * FLOATER_GAP));
  });

  it('gives way on the gap before the face disappears', () => {
    const g = canvasGeometry({ rect: rect(0, 0, 20, 20), floater: { width: 4 as never, color: 'black' } });
    expect(g.recess).toEqual(box(4, 4, 12, 12));
    expect(g.face).toEqual(box(7, 7, 6, 6));
  });
});

describe('mirrorGeometry', () => {
  it('insets the glass of a rectangular mirror by the frame', () => {
    const g = mirrorGeometry({ rect: rect(0, 0, inches(24), inches(36)), shape: 'rect', frameWidth: inches(1) });
    expect(g).toEqual({ shape: 'rect', outer: box(0, 0, inches(24), inches(36)), glass: box(16, 16, inches(22), inches(34)) });
  });

  it('inscribes a round mirror in its bounding box, centred', () => {
    const g = mirrorGeometry({ rect: rect(inches(10), inches(20), inches(24), inches(24)), shape: 'round', frameWidth: inches(1) });
    expect(g).toEqual({
      shape: 'round',
      outer: { cx: inches(22), cy: inches(32), rx: inches(12), ry: inches(12) },
      glass: { cx: inches(22), cy: inches(32), rx: inches(11), ry: inches(11) },
    });
    // Even in a box that is not square, it is the circle that fits.
    const squat = mirrorGeometry({ rect: rect(0, 0, inches(30), inches(20)), shape: 'round', frameWidth: 0 as never });
    expect(squat.outer).toEqual({ cx: inches(15), cy: inches(10), rx: inches(10), ry: inches(10) });
  });

  it('fills the box with an ellipse for an oval', () => {
    const g = mirrorGeometry({ rect: rect(0, 0, inches(20), inches(30)), shape: 'oval', frameWidth: inches(1) });
    expect(g.outer).toEqual({ cx: inches(10), cy: inches(15), rx: inches(10), ry: inches(15) });
    expect(g.glass).toEqual({ cx: inches(10), cy: inches(15), rx: inches(9), ry: inches(14) });
  });

  it('never gives the glass a negative radius', () => {
    const g = mirrorGeometry({ rect: rect(0, 0, inches(20), inches(30)), shape: 'oval', frameWidth: inches(50) });
    expect(g.shape !== 'rect' && g.glass.rx).toBe(0);
    expect(g.shape !== 'rect' && g.glass.ry).toBe(inches(5));
  });
});

describe('fitLabel', () => {
  it('shows a label that fits', () => {
    expect(fitLabel('Frame 1', 120, 60, 11)).toBe('Frame 1');
    expect(fitLabel('  Frame 1 ', 120, 60, 11)).toBe('Frame 1');
  });

  it('cuts a long label short with an ellipsis', () => {
    const cut = fitLabel('Wedding photograph, 1987', 80, 60, 11);
    expect(cut).toMatch(/^Wedding.*…$/);
    expect((cut ?? '').length).toBeLessThan('Wedding photograph, 1987'.length);
    expect(fitLabel('Print one', 44, 60, 11)).toBe('Print…');
    expect(fitLabel('Print one', 60, 60, 11)).toBe('Print one');
  });

  it('hides the label when the space is too small on screen', () => {
    expect(fitLabel('Frame 1', 120, 12, 11)).toBeNull();
    expect(fitLabel('Frame 1', 24, 60, 11)).toBeNull();
    expect(fitLabel('', 200, 60, 11)).toBeNull();
    expect(fitLabel('   ', 200, 60, 11)).toBeNull();
  });
});

describe('frameGeometry: rotation 90', () => {
  const mat = { color: 'bright-white', top: inches(2), side: inches(2), bottom: inches(3) };
  // The 16 x 20 above, turned: 20 x 16 about the same centre.
  const outer = rect(inches(8), inches(32), inches(20), inches(16));

  it('puts the heavy bottom of the mat on the left and its top on the right', () => {
    const g = frameGeometry({ rect: outer, frameWidth: inches(1), mat, rotation: 90 });
    expect(g.sight).toEqual(box(inches(9), inches(33), inches(18), inches(14)));
    // 13" x 10": 3" in from the sight's left edge, 2" from its right, 2" top and bottom.
    expect(g.opening).toEqual(box(inches(12), inches(35), inches(13), inches(10)));
    expect(g.opening.x - g.sight.x).toBe(inches(3));
    expect(g.sight.x + g.sight.w - (g.opening.x + g.opening.w)).toBe(inches(2));
  });

  it('is the unrotated opening turned a quarter turn: same size, sides swapped', () => {
    const upright = frameGeometry({ rect: rect(inches(10), inches(30), inches(16), inches(20)), frameWidth: inches(1), mat, rotation: 0 });
    const turned = frameGeometry({ rect: outer, frameWidth: inches(1), mat, rotation: 90 });
    expect([turned.opening.w, turned.opening.h]).toEqual([upright.opening.h, upright.opening.w]);
  });

  it('changes nothing for a frame without a mat or with a uniform one', () => {
    const plain = { rect: outer, frameWidth: inches(1), mat: null };
    expect(frameGeometry({ ...plain, rotation: 90 })).toEqual(frameGeometry(plain));
    const even = { rect: outer, frameWidth: inches(1), mat: { color: 'black', top: inches(2), side: inches(2), bottom: inches(2) } };
    expect(frameGeometry({ ...even, rotation: 90 })).toEqual(frameGeometry(even));
  });
});

describe('mirrorGeometry: a rotated oval', () => {
  it('follows its as-hung box, so its axes swap with the rect', () => {
    const tall = mirrorGeometry({ rect: rect(0, 0, inches(20), inches(30)), shape: 'oval', frameWidth: inches(1) });
    const wide = mirrorGeometry({ rect: rect(0, 0, inches(30), inches(20)), shape: 'oval', frameWidth: inches(1) });
    if (tall.shape === 'rect' || wide.shape === 'rect') throw new Error('not an oval');
    expect([wide.outer.rx, wide.outer.ry]).toEqual([tall.outer.ry, tall.outer.rx]);
  });
});

describe('tvGeometry', () => {
  const outer = rect(1000, 600, 922, 526);

  it('is a screen inside a bezel of the bezel width, with the label on the screen', () => {
    const g = tvGeometry({ rect: outer, bezel: inches(0.5), utility: null });
    expect(g).toEqual({ outer, screen: box(1008, 608, 906, 510), utility: null, labelBox: box(1008, 608, 906, 510), captionBox: null });
    expect(tvGeometry({ rect: outer, bezel: inches(0), utility: null }).screen).toEqual(box(1000, 600, 922, 526));
  });

  it('never draws a negative screen', () => {
    expect(tvGeometry({ rect: rect(0, 0, 100, 40), bezel: inches(4), utility: null }).screen).toEqual(box(20, 20, 60, 0));
  });

  it('puts the marker at its offset from the left and bottom edges, the label on the taller side of it', () => {
    const low = tvGeometry({ rect: outer, bezel: inches(0.5), utility: { kind: 'outlet', offset: rect(440, 96, 44, 72) } });
    expect(low.utility).toEqual(box(1440, 696, 44, 72));
    // Above the marker: from its top (768) to the screen's top (1118). The caption gets the strip under it.
    expect(low.labelBox).toEqual(box(1008, 768, 906, 350));
    expect(low.captionBox).toEqual(box(1008, 608, 906, 88));

    const high = tvGeometry({ rect: outer, bezel: inches(0.5), utility: { kind: 'cableBox', offset: rect(100, 380, 192, 128) } });
    expect(high.utility).toEqual(box(1100, 980, 192, 128));
    expect(high.labelBox).toEqual(box(1008, 608, 906, 372));
    expect(high.captionBox).toEqual(box(1008, 1108, 906, 10));
  });

  it('cuts a marker that pokes out to the outline, and gives no caption strip where there is no room', () => {
    const g = tvGeometry({ rect: outer, bezel: inches(0.5), utility: { kind: 'cableBox', offset: rect(800, 0, 192, 128) } });
    expect(g.utility).toEqual(box(1800, 600, 122, 128));
    expect(g.captionBox).toBeNull();
    expect(g.labelBox).toEqual(box(1008, 728, 906, 390));
  });
});
