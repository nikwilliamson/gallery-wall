import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  clampZoom,
  fitToView,
  flipY,
  pan,
  rectToSvg,
  screenToWall,
  visibleSvgBox,
  wallToScreen,
  wheelZoomFactor,
  zoomAt,
  type Viewport,
  type ZoomLimits,
} from './viewport';

// 12' x 8' in sixteenths.
const WALL = { x: 0, y: 0, w: 2304, h: 1536 };
const VIEW = { width: 920, height: 800 };
const LIMITS: ZoomLimits = { min: 0.01, max: 20 };

const arbViewport = fc.record({
  centre: fc.record({ x: fc.double({ min: -5000, max: 5000, noNaN: true }), y: fc.double({ min: -5000, max: 5000, noNaN: true }) }),
  zoom: fc.double({ min: 0.02, max: 10, noNaN: true }),
});
const arbScreen = fc.record({
  x: fc.double({ min: -200, max: 1200, noNaN: true }),
  y: fc.double({ min: -200, max: 1000, noNaN: true }),
});

describe('fitToView', () => {
  it('centres the wall and leaves the padding clear on the tight axis', () => {
    const vp = fitToView(WALL, VIEW, 40);
    expect(vp.centre).toEqual({ x: 1152, y: 768 });
    // Width is the tight axis: (920 - 80) / 2304.
    expect(vp.zoom).toBeCloseTo(840 / 2304, 12);

    const bottomLeft = wallToScreen(vp, VIEW, { x: 0, y: 0 });
    const topRight = wallToScreen(vp, VIEW, { x: 2304, y: 1536 });
    expect(bottomLeft.x).toBeCloseTo(40, 9);
    expect(topRight.x).toBeCloseTo(880, 9);
    // The wall is centred vertically, with more than the padding above and below.
    expect(topRight.y).toBeCloseTo(VIEW.height - bottomLeft.y, 9);
    expect(topRight.y).toBeGreaterThan(40);
  });

  it('uses the height when that is the tight axis', () => {
    const vp = fitToView(WALL, { width: 4000, height: 500 }, 10);
    expect(vp.zoom).toBeCloseTo(480 / 1536, 12);
  });

  it('keeps the wall to scale: the on-screen aspect ratio is the wall aspect ratio', () => {
    const vp = fitToView(WALL, VIEW, 40);
    const a = wallToScreen(vp, VIEW, { x: 0, y: 0 });
    const b = wallToScreen(vp, VIEW, { x: 2304, y: 1536 });
    expect((b.x - a.x) / (a.y - b.y)).toBeCloseTo(144 / 96, 12);
  });

  it('ignores the padding when the view is smaller than it', () => {
    const vp = fitToView(WALL, { width: 60, height: 60 }, 40);
    expect(vp.zoom).toBeCloseTo(60 / 2304, 12);
  });

  it('still returns a positive, finite zoom for an empty view', () => {
    for (const view of [{ width: 0, height: 0 }, { width: 100, height: 0 }]) {
      const vp = fitToView(WALL, view, 40);
      expect(vp.zoom).toBeGreaterThan(0);
      expect(Number.isFinite(vp.zoom)).toBe(true);
    }
  });
});

describe('wall ↔ screen', () => {
  it('flips y: a higher wall point is nearer the top of the screen', () => {
    const vp = fitToView(WALL, VIEW, 40);
    const floor = wallToScreen(vp, VIEW, { x: 100, y: 0 });
    const ceiling = wallToScreen(vp, VIEW, { x: 100, y: 1536 });
    expect(ceiling.y).toBeLessThan(floor.y);
    expect(ceiling.x).toBe(floor.x);
  });

  it('puts the viewport centre at the centre of the view', () => {
    const vp: Viewport = { centre: { x: 300, y: 700 }, zoom: 0.5 };
    expect(wallToScreen(vp, VIEW, vp.centre)).toEqual({ x: 460, y: 400 });
    expect(screenToWall(vp, VIEW, { x: 460, y: 400 })).toEqual(vp.centre);
  });

  it('round-trips screen → wall → screen and wall → screen → wall', () => {
    fc.assert(
      fc.property(arbViewport, arbScreen, (vp, p) => {
        const back = wallToScreen(vp, VIEW, screenToWall(vp, VIEW, p));
        expect(back.x).toBeCloseTo(p.x, 6);
        expect(back.y).toBeCloseTo(p.y, 6);

        const wall = { x: p.x * 3, y: p.y * 3 };
        const again = screenToWall(vp, VIEW, wallToScreen(vp, VIEW, wall));
        expect(again.x).toBeCloseTo(wall.x, 6);
        expect(again.y).toBeCloseTo(wall.y, 6);
      }),
    );
  });
});

describe('svg space', () => {
  it('flipY is its own inverse', () => {
    expect(flipY(0, 1536)).toBe(1536);
    expect(flipY(1536, 1536)).toBe(0);
    expect(flipY(flipY(912, 1536), 1536)).toBe(912);
  });

  it('rectToSvg gives the top-left corner measured down from the top of the wall', () => {
    // A 4" baseboard on an 8' wall sits at the bottom of the svg box.
    expect(rectToSvg({ x: 0, y: 0, w: 2304, h: 64 }, 1536)).toEqual({ x: 0, y: 1472, width: 2304, height: 64 });
    expect(rectToSvg({ x: 100, y: 1000, w: 200, h: 300 }, 1536)).toEqual({ x: 100, y: 236, width: 200, height: 300 });
  });

  it('visibleSvgBox has the aspect ratio of the view and agrees with wallToScreen', () => {
    fc.assert(
      fc.property(arbViewport, arbScreen, (vp, p) => {
        const box = visibleSvgBox(vp, VIEW, WALL.h);
        expect(box.w / box.h).toBeCloseTo(VIEW.width / VIEW.height, 9);

        // Drawing a wall point through the viewBox lands where wallToScreen says it does.
        const wall = { x: p.x * 3, y: p.y * 3 };
        const viaBox = {
          x: ((wall.x - box.x) / box.w) * VIEW.width,
          y: ((flipY(wall.y, WALL.h) - box.y) / box.h) * VIEW.height,
        };
        const direct = wallToScreen(vp, VIEW, wall);
        expect(viaBox.x).toBeCloseTo(direct.x, 5);
        expect(viaBox.y).toBeCloseTo(direct.y, 5);
      }),
    );
  });

  it('a fitted wall fills the viewBox less the padding', () => {
    const box = visibleSvgBox(fitToView(WALL, VIEW, 40), VIEW, WALL.h);
    const pad = 40 / (840 / 2304);
    expect(box.x).toBeCloseTo(-pad, 9);
    expect(box.w).toBeCloseTo(2304 + 2 * pad, 9);
  });
});

describe('zoomAt', () => {
  it('leaves the pointed-at wall point at the same screen position', () => {
    fc.assert(
      fc.property(arbViewport, arbScreen, fc.double({ min: 0.2, max: 5, noNaN: true }), (vp, cursor, factor) => {
        const under = screenToWall(vp, VIEW, cursor);
        const next = zoomAt(vp, VIEW, cursor, factor, LIMITS);
        const after = wallToScreen(next, VIEW, under);
        expect(after.x).toBeCloseTo(cursor.x, 5);
        expect(after.y).toBeCloseTo(cursor.y, 5);
        expect(next.zoom).toBeCloseTo(clampZoom(vp.zoom * factor, LIMITS), 12);
      }),
    );
  });

  it('zooming in at a corner moves the centre toward that corner', () => {
    const vp = fitToView(WALL, VIEW, 40);
    const next = zoomAt(vp, VIEW, { x: 0, y: 0 }, 2, LIMITS);
    expect(next.zoom).toBeCloseTo(vp.zoom * 2, 12);
    // Screen top-left is wall top-left: smaller x, larger y.
    expect(next.centre.x).toBeLessThan(vp.centre.x);
    expect(next.centre.y).toBeGreaterThan(vp.centre.y);
  });

  it('zooming at the centre of the view does not move the centre', () => {
    const vp: Viewport = { centre: { x: 300, y: 700 }, zoom: 0.5 };
    const next = zoomAt(vp, VIEW, { x: 460, y: 400 }, 3, LIMITS);
    expect(next.centre.x).toBeCloseTo(300, 9);
    expect(next.centre.y).toBeCloseTo(700, 9);
  });

  it('clamps to the limits and still keeps the cursor point fixed', () => {
    const vp: Viewport = { centre: { x: 300, y: 700 }, zoom: 0.5 };
    const limits = { min: 0.25, max: 1 };
    const cursor = { x: 120, y: 650 };
    const under = screenToWall(vp, VIEW, cursor);

    const zoomedIn = zoomAt(vp, VIEW, cursor, 100, limits);
    expect(zoomedIn.zoom).toBe(1);
    expect(wallToScreen(zoomedIn, VIEW, under).x).toBeCloseTo(cursor.x, 9);
    expect(wallToScreen(zoomedIn, VIEW, under).y).toBeCloseTo(cursor.y, 9);

    const zoomedOut = zoomAt(vp, VIEW, cursor, 0.001, limits);
    expect(zoomedOut.zoom).toBe(0.25);
  });

  it('returns the same viewport when already at a limit', () => {
    const vp: Viewport = { centre: { x: 300, y: 700 }, zoom: 1 };
    expect(zoomAt(vp, VIEW, { x: 10, y: 10 }, 2, { min: 0.25, max: 1 })).toBe(vp);
  });

  it('zooming in then out by the same factor returns to the start', () => {
    const vp = fitToView(WALL, VIEW, 40);
    const cursor = { x: 700, y: 150 };
    const back = zoomAt(zoomAt(vp, VIEW, cursor, 1.7, LIMITS), VIEW, cursor, 1 / 1.7, LIMITS);
    expect(back.zoom).toBeCloseTo(vp.zoom, 12);
    expect(back.centre.x).toBeCloseTo(vp.centre.x, 6);
    expect(back.centre.y).toBeCloseTo(vp.centre.y, 6);
  });
});

describe('pan', () => {
  it('moves the wall with the pointer', () => {
    const vp: Viewport = { centre: { x: 300, y: 700 }, zoom: 0.5 };
    const grabbed = screenToWall(vp, VIEW, { x: 200, y: 300 });
    const next = pan(vp, 30, -12);
    const now = wallToScreen(next, VIEW, grabbed);
    expect(now.x).toBeCloseTo(230, 9);
    expect(now.y).toBeCloseTo(288, 9);
    expect(next.zoom).toBe(0.5);
  });

  it('dragging right and down moves the centre left and up in wall terms', () => {
    const next = pan({ centre: { x: 0, y: 0 }, zoom: 2 }, 10, 10);
    expect(next.centre).toEqual({ x: -5, y: 5 });
  });

  it('a zero delta returns the same viewport', () => {
    const vp: Viewport = { centre: { x: 300, y: 700 }, zoom: 0.5 };
    expect(pan(vp, 0, 0)).toBe(vp);
  });
});

describe('wheelZoomFactor', () => {
  it('zooms in when scrolling up and out when scrolling down, symmetrically', () => {
    const zoomIn = wheelZoomFactor(-100, 0, false);
    const zoomOut = wheelZoomFactor(100, 0, false);
    expect(zoomIn).toBeGreaterThan(1);
    expect(zoomOut).toBeLessThan(1);
    expect(zoomIn * zoomOut).toBeCloseTo(1, 12);
    expect(wheelZoomFactor(0, 0, false)).toBe(1);
  });

  it('treats line and page deltas as larger steps than pixel deltas', () => {
    expect(wheelZoomFactor(-3, 1, false)).toBeCloseTo(wheelZoomFactor(-48, 0, false), 12);
    expect(wheelZoomFactor(-1, 2, false)).toBeGreaterThan(wheelZoomFactor(-3, 1, false));
  });

  it('is more sensitive for pinch gestures', () => {
    expect(wheelZoomFactor(-5, 0, true)).toBeGreaterThan(wheelZoomFactor(-5, 0, false));
  });

  it('caps a single event at 2x either way', () => {
    expect(wheelZoomFactor(-100000, 0, false)).toBe(2);
    expect(wheelZoomFactor(100000, 0, false)).toBe(0.5);
  });
});
