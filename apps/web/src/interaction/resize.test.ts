import { inches, rect, sx, type Rect } from '@salon/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createCanvas, createFrame, createMirror, createObject, createShelf, createTv } from '../doc/defaults';
import { openingFor } from '../doc/framing';
import { MAX_DIAGONAL_INCHES, MAX_LENGTH } from '../doc/limits';
import { diagonalFromOuter } from '../doc/tv';
import {
  aspectLockedByDefault,
  draggedEdges,
  handleDirection,
  HANDLES,
  isCornerHandle,
  lockAspectFor,
  maxResizeSize,
  MIN_RESIZE,
  minResizeSize,
  placeResized,
  resizeDrag,
  resizePieceOf,
  resizePieceOfArea,
  resizeRect,
  standardSizeName,
  type Handle,
  type ResizeOptions,
  type ResizePiece,
} from './resize';
import type { Scene } from './scene';
import { snapContext } from './snap';

const Q = sx(2);
const free: ResizeOptions = { lockAspect: false, minSize: sx(MIN_RESIZE), quantum: Q, fromCenter: false };
const locked: ResizeOptions = { ...free, lockAspect: true };

/** A 16 x 20 at (40", 30"): x 640..896, y 480..800. */
const start = rect(640, 480, 256, 320);
const right = (r: Rect): number => r.x + r.w;
const top = (r: Rect): number => r.y + r.h;

/** What must not move for each handle: the opposite edge(s), as `[name, value of start]`. */
const anchored = (r: Rect, handle: Handle): Record<string, number> => {
  const d = handleDirection(handle);
  return {
    ...(d.x > 0 ? { left: r.x } : d.x < 0 ? { right: right(r) } : { centerX2: 2 * r.x + r.w }),
    ...(d.y > 0 ? { bottom: r.y } : d.y < 0 ? { top: top(r) } : { centerY2: 2 * r.y + r.h }),
  };
};

describe('handles', () => {
  it('names eight, four of them corners', () => {
    expect(HANDLES).toHaveLength(8);
    expect(HANDLES.filter(isCornerHandle)).toEqual(['nw', 'ne', 'se', 'sw']);
  });

  it('knows which edges each drags: north is the top, which is the high y', () => {
    expect(draggedEdges('nw')).toEqual({ x: 'lo', y: 'hi' });
    expect(draggedEdges('se')).toEqual({ x: 'hi', y: 'lo' });
    expect(draggedEdges('n')).toEqual({ x: null, y: 'hi' });
    expect(draggedEdges('w')).toEqual({ x: 'lo', y: null });
  });
});

describe('resizeRect: free', () => {
  it('moves the dragged edges of each handle and leaves the opposite ones', () => {
    // 1" right and 2" up.
    const by = { x: 16, y: 32 };
    expect(resizeRect(start, 'e', by, free)).toEqual(rect(640, 480, 272, 320));
    expect(resizeRect(start, 'w', by, free)).toEqual(rect(656, 480, 240, 320));
    expect(resizeRect(start, 'n', by, free)).toEqual(rect(640, 480, 256, 352));
    expect(resizeRect(start, 's', by, free)).toEqual(rect(640, 512, 256, 288));
    expect(resizeRect(start, 'ne', by, free)).toEqual(rect(640, 480, 272, 352));
    expect(resizeRect(start, 'nw', by, free)).toEqual(rect(656, 480, 240, 352));
    expect(resizeRect(start, 'se', by, free)).toEqual(rect(640, 512, 272, 288));
    expect(resizeRect(start, 'sw', by, free)).toEqual(rect(656, 512, 240, 288));
  });

  it('an edge handle changes one side only, whatever the pointer does on the other axis', () => {
    expect(resizeRect(start, 'e', { x: 16, y: 500 }, free)).toEqual(rect(640, 480, 272, 320));
    expect(resizeRect(start, 'n', { x: -500, y: 16 }, free)).toEqual(rect(640, 480, 256, 336));
  });

  it('puts the dragged edge on the 1/8" grid', () => {
    expect(resizeRect(start, 'e', { x: 16.9, y: 0 }, free).w).toBe(272);
    expect(resizeRect(start, 'e', { x: 17.1, y: 0 }, free).w).toBe(274);
    expect(resizeRect(start, 'w', { x: -3.2, y: 0 }, free)).toEqual(rect(636, 480, 260, 320));
    // A piece typed off the grid: the dragged edge goes onto it, the anchored one stays off.
    const odd = rect(641, 480, 255, 320);
    expect(resizeRect(odd, 'w', { x: -4, y: 0 }, free)).toEqual(rect(638, 480, 258, 320));
    expect(resizeRect(odd, 'e', { x: 4, y: 0 }, free)).toEqual(rect(641, 480, 259, 320));
  });

  it('stops at the minimum size, with the anchor still in place', () => {
    expect(resizeRect(start, 'e', { x: -5000, y: 0 }, free)).toEqual(rect(640, 480, 16, 320));
    expect(resizeRect(start, 'w', { x: 5000, y: 0 }, free)).toEqual(rect(880, 480, 16, 320));
    expect(resizeRect(start, 'sw', { x: 5000, y: 5000 }, free)).toEqual(rect(880, 784, 16, 16));
    // A larger floor per side.
    expect(resizeRect(start, 'se', { x: -5000, y: 5000 }, { ...free, min: { w: 100, h: 200 } })).toEqual(rect(640, 600, 100, 200));
  });

  it('resizes about the centre with Alt: both sides move and the centre stays', () => {
    expect(resizeRect(start, 'e', { x: 16, y: 0 }, { ...free, fromCenter: true })).toEqual(rect(624, 480, 288, 320));
    expect(resizeRect(start, 'nw', { x: -16, y: 32 }, { ...free, fromCenter: true })).toEqual(rect(624, 448, 288, 384));
    // The minimum, still about the centre: 768 is the middle of 640..896.
    const least = resizeRect(start, 'e', { x: -5000, y: 0 }, { ...free, fromCenter: true });
    expect(least).toEqual(rect(760, 480, 16, 320));
  });
});

describe('resizeRect: aspect locked', () => {
  it('scales both sides from a corner, anchored at the opposite corner', () => {
    // 16 x 20 grown 4" wider is 20 x 25.
    expect(resizeRect(start, 'ne', { x: 64, y: 0 }, locked)).toEqual(rect(640, 480, 320, 400));
    expect(resizeRect(start, 'sw', { x: -64, y: 0 }, locked)).toEqual(rect(576, 400, 320, 400));
    expect(resizeRect(start, 'nw', { x: -64, y: 0 }, locked)).toEqual(rect(576, 480, 320, 400));
    expect(resizeRect(start, 'se', { x: 64, y: 0 }, locked)).toEqual(rect(640, 400, 320, 400));
  });

  it('follows whichever movement asks for more', () => {
    // 5" up asks for 20 x 25; 1" right asks for less.
    expect(resizeRect(start, 'ne', { x: 16, y: 80 }, locked)).toEqual(rect(640, 480, 320, 400));
    // Shrinking needs both to shrink: in on x alone changes nothing.
    expect(resizeRect(start, 'ne', { x: -64, y: 0 }, locked)).toEqual(start);
    expect(resizeRect(start, 'ne', { x: -64, y: -80 }, locked)).toEqual(rect(640, 480, 192, 240));
  });

  it('keeps the ratio to within one grid step when the exact size is off the grid', () => {
    for (let dx = -200; dx <= 400; dx += 7) {
      const r = resizeRect(start, 'ne', { x: dx, y: -1000 }, locked);
      expect(Math.abs(r.h - (r.w * 320) / 256)).toBeLessThanOrEqual(1);
      expect(r.w % 2).toBe(0);
      expect(r.h % 2).toBe(0);
    }
  });

  it('holds both sides at their minimum together', () => {
    expect(resizeRect(start, 'ne', { x: -5000, y: -5000 }, locked)).toEqual(rect(640, 480, 16, 20));
    const floored = resizeRect(start, 'ne', { x: -5000, y: -5000 }, { ...locked, min: { w: 128, h: 16 } });
    expect(floored).toEqual(rect(640, 480, 128, 160));
  });

  it('an edge handle scales the other side evenly about its middle', () => {
    const square = rect(640, 480, 384, 384);
    expect(resizeRect(square, 'e', { x: 32, y: 0 }, locked)).toEqual(rect(640, 464, 416, 416));
    expect(resizeRect(square, 'n', { x: 0, y: -32 }, locked)).toEqual(rect(656, 480, 352, 352));
    // 16 x 20 by its right edge: 2" wider is 2.5" taller, 1.25" at each end, to the grid.
    const r = resizeRect(start, 'e', { x: 32, y: 0 }, locked);
    expect(r).toEqual(rect(640, 460, 288, 360));
  });

  it('keeps a square exactly square on every handle, on the grid, with and without Alt', () => {
    const square = rect(640, 480, 384, 384);
    for (const handle of HANDLES) {
      for (const fromCenter of [false, true]) {
        for (let d = -300; d <= 300; d += 13) {
          const r = resizeRect(square, handle, { x: d, y: d * 0.4 }, { ...locked, fromCenter });
          expect(r.w).toBe(r.h);
          expect([r.x % 2, r.y % 2, r.w % 2].map(Math.abs)).toEqual([0, 0, 0]);
        }
      }
    }
  });

  it('scales about the centre with Alt', () => {
    expect(resizeRect(start, 'ne', { x: 32, y: 0 }, { ...locked, fromCenter: true })).toEqual(rect(608, 440, 320, 400));
  });
});

describe('resizeRect: properties', () => {
  const handle = fc.constantFrom(...HANDLES);
  const startRect = fc
    .record({ x: fc.integer({ min: -200, max: 2000 }), y: fc.integer({ min: -200, max: 1500 }), w: fc.integer({ min: 16, max: 800 }), h: fc.integer({ min: 16, max: 800 }) })
    .map((r) => rect(r.x, r.y, r.w, r.h));
  const delta = fc.record({ x: fc.double({ min: -1500, max: 1500, noNaN: true }), y: fc.double({ min: -1500, max: 1500, noNaN: true }) });
  const options = fc.record({ lockAspect: fc.boolean(), fromCenter: fc.boolean() });

  it('never moves the anchor, whatever the handle, the lock or the pointer', () => {
    fc.assert(
      fc.property(startRect, handle, delta, options, (r, h, by, o) => {
        const out = resizeRect(r, h, by, { ...free, ...o });
        if (o.fromCenter) {
          expect([2 * out.x + out.w, 2 * out.y + out.h]).toEqual([2 * r.x + r.w, 2 * r.y + r.h]);
        } else {
          expect(anchored(out, h)).toEqual(anchored(r, h));
        }
      }),
    );
  });

  it('never goes under the minimum size, and stays on the grid when it started there', () => {
    const onGrid = startRect.map((r) => rect(r.x * 2, r.y * 2, r.w * 2, r.h * 2));
    fc.assert(
      fc.property(onGrid, handle, delta, options, (r, h, by, o) => {
        const out = resizeRect(r, h, by, { ...free, ...o });
        expect(out.w).toBeGreaterThanOrEqual(MIN_RESIZE);
        expect(out.h).toBeGreaterThanOrEqual(MIN_RESIZE);
        expect([out.x % 2, out.y % 2, out.w % 2, out.h % 2].map(Math.abs)).toEqual([0, 0, 0, 0]);
      }),
    );
  });

  it('a free edge handle leaves the other side alone', () => {
    fc.assert(
      fc.property(startRect, fc.constantFrom<Handle>('n', 'e', 's', 'w'), delta, (r, h, by) => {
        const out = resizeRect(r, h, by, free);
        if (h === 'e' || h === 'w') expect([out.y, out.h]).toEqual([r.y, r.h]);
        else expect([out.x, out.w]).toEqual([r.x, r.w]);
      }),
    );
  });
});

describe('placeResized', () => {
  it('keeps what the handle anchors', () => {
    expect(placeResized(start, 'ne', false, 100, 100, 2)).toEqual(rect(640, 480, 100, 100));
    expect(placeResized(start, 'sw', false, 100, 100, 2)).toEqual(rect(796, 700, 100, 100));
    expect(placeResized(start, 'e', false, 100, 320, 2)).toEqual(rect(640, 480, 100, 320));
  });

  it('about the centre, an odd change goes to the grid, 1/32" off centre', () => {
    // 256 → 187 leaves 34.5 each side: the corner goes to 674, which is on the grid.
    expect(placeResized(start, 'ne', true, 187, 320, 2)).toEqual(rect(674, 480, 187, 320));
    expect(placeResized(rect(-11, 0, 20, 20), 'e', true, 17, 20, 2).x).toBe(-10);
  });
});

describe('what each type locks', () => {
  it('frames, mirrors and TVs keep their proportions by default; canvases, objects and shelves do not', () => {
    expect((['frame', 'mirror', 'tv', 'canvas', 'object', 'shelf'] as const).map(aspectLockedByDefault)).toEqual([true, true, true, false, false, false]);
  });

  it('Shift flips the default on a corner; an edge handle never locks; a round mirror always does', () => {
    const frame = { lockByDefault: true, uniform: false };
    const canvas = { lockByDefault: false, uniform: false };
    const round = { lockByDefault: true, uniform: true };
    expect([lockAspectFor(frame, 'ne', false), lockAspectFor(frame, 'ne', true)]).toEqual([true, false]);
    expect([lockAspectFor(canvas, 'sw', false), lockAspectFor(canvas, 'sw', true)]).toEqual([false, true]);
    expect([lockAspectFor(frame, 'e', false), lockAspectFor(frame, 'n', true), lockAspectFor(canvas, 'e', true)]).toEqual([false, false, false]);
    expect(HANDLES.map((h) => lockAspectFor(round, h, true))).toEqual(HANDLES.map(() => true));
  });
});

describe('minResizeSize', () => {
  const at = rect(640, 480, 256, 320);

  it('is 1" for a plain piece', () => {
    expect(minResizeSize(createObject(at), 2)).toEqual({ w: 16, h: 16 });
    expect(minResizeSize(createCanvas(at), 2)).toEqual({ w: 16, h: 16 });
    expect(minResizeSize(createShelf(at), 2)).toEqual({ w: 16, h: 16 });
    // A TV keeps a 1" screen inside its 1/2" bezel.
    expect(minResizeSize(createTv(at), 2)).toEqual({ w: 32, h: 32 });
  });

  it('is the smallest frame whose moulding and mat still leave an opening', () => {
    // 1" moulding, mat 2" top and sides, 3" bottom: 6" + across, 7" + up.
    const frame = createFrame(at, { mat: { color: 'black', top: inches(2), side: inches(2), bottom: inches(3) } });
    const min = minResizeSize(frame, 2);
    expect(min).toEqual({ w: 98, h: 114 });
    expect(openingFor({ w: sx(min.w), h: sx(min.h) }, frame.frameWidth, frame.mat)).toEqual({ w: 2, h: 2 });
    expect(openingFor({ w: sx(min.w - 2), h: sx(min.h) }, frame.frameWidth, frame.mat)).toBeNull();
    expect(openingFor({ w: sx(min.w), h: sx(min.h - 2) }, frame.frameWidth, frame.mat)).toBeNull();
    // Turned a quarter turn, the mat turns with it.
    expect(minResizeSize({ ...frame, rect: rect(640, 480, 320, 256), rotation: 90 }, 2)).toEqual({ w: 114, h: 98 });
    // With no mat it is just over twice the moulding.
    expect(minResizeSize(createFrame(at), 2)).toEqual({ w: 34, h: 34 });
  });

  it('leaves a mirror some glass and a floated canvas some face, and a round mirror square', () => {
    expect(minResizeSize(createMirror(at, { frameWidth: inches(1.5) }), 2)).toEqual({ w: 50, h: 50 });
    expect(minResizeSize(createMirror(rect(0, 0, 384, 384), { shape: 'round' }), 2)).toEqual({ w: 34, h: 34 });
    expect(minResizeSize(createCanvas(at, { floater: { width: inches(0.25), color: 'black' } }), 2)).toEqual({ w: 18, h: 18 });
  });

  it('never asks a piece that is already too small to grow', () => {
    const tiny = createFrame(rect(0, 0, 20, 400), { frameWidth: inches(1) });
    expect(minResizeSize(tiny, 2)).toEqual({ w: 20, h: 34 });
  });
});

describe('resizeDrag', () => {
  const wall = { x: 0, y: 0, w: 2304, h: 1536 };
  const piece = (over: Partial<ResizePiece> = {}): ResizePiece => ({
    rect: start,
    lockByDefault: true,
    uniform: false,
    min: { w: 16, h: 16 },
    standardSizes: true,
    ...over,
  });
  const noKeys = { shift: false, alt: false };
  const off = { context: null, threshold: null };
  const on = (threshold = 10) => ({ context: null, threshold });
  /** A neighbor 16 x 20 whose left edge is at 1000 and top at 900. */
  const scene: Scene = {
    pieces: [
      { id: 'me', kind: 'item', rect: start, locked: false, axes: 'xy' },
      { id: 'n', kind: 'item', rect: { x: 1000, y: 580, w: 256, h: 320 }, locked: false, axes: 'xy' },
    ],
    wall,
    quantum: 2,
    snap: { fixtures: [], layoutArea: null, centerlineHeight: sx(912), minGap: sx(32), fixtureClearance: sx(48) },
  };
  const context = snapContext(scene, ['me'], false);

  it('a frame keeps its proportions from a corner, and Shift releases them', () => {
    expect(resizeDrag(piece(), 'ne', { x: 64, y: 0 }, noKeys, off, 2).rect).toEqual(rect(640, 480, 320, 400));
    expect(resizeDrag(piece(), 'ne', { x: 64, y: 0 }, { shift: true, alt: false }, off, 2).rect).toEqual(rect(640, 480, 320, 320));
    // A canvas is the other way round.
    const canvas = piece({ lockByDefault: false });
    expect(resizeDrag(canvas, 'ne', { x: 64, y: 0 }, noKeys, off, 2).rect).toEqual(rect(640, 480, 320, 320));
    expect(resizeDrag(canvas, 'ne', { x: 64, y: 0 }, { shift: true, alt: false }, off, 2).rect).toEqual(rect(640, 480, 320, 400));
  });

  it('Alt resizes about the centre', () => {
    expect(resizeDrag(piece(), 'e', { x: 16, y: 0 }, { shift: false, alt: true }, off, 2).rect).toEqual(rect(624, 480, 288, 320));
  });

  it('snaps to a standard size within the threshold and names it', () => {
    // Shrunk towards 11 x 14 (176 x 224) with the ratio locked: 178 x 222 is within 10 on both sides.
    const near = resizeDrag(piece(), 'ne', { x: -78, y: -500 }, noKeys, on(), 2);
    expect(near.rect).toEqual(rect(640, 480, 176, 224));
    expect(near.sizeName).toBe('11 × 14');
    // Out of range, the size is the dragged one and has no name.
    const far = resizeDrag(piece(), 'ne', { x: -40, y: -500 }, noKeys, on(), 2);
    expect(far.rect).toEqual(rect(640, 480, 216, 270));
    expect(far.sizeName).toBeNull();
    // With snapping off it stays where the drag put it.
    expect(resizeDrag(piece(), 'ne', { x: -78, y: -500 }, noKeys, off, 2).rect).toEqual(rect(640, 480, 178, 222));
  });

  it('snaps to a standard size on its side, named that way', () => {
    const wide = resizeDrag(piece({ rect: rect(640, 480, 320, 256) }), 'ne', { x: -92, y: -500 }, noKeys, on(), 2);
    expect(wide.rect).toEqual(rect(640, 480, 224, 176));
    expect(wide.sizeName).toBe('14 × 11');
  });

  it('an edge handle snaps only when the side it leaves alone already matches', () => {
    // 16 x 20 by its top edge: 16 x 24 is not a standard size, so nothing pulls.
    expect(resizeDrag(piece(), 'n', { x: 0, y: 66 }, noKeys, on(), 2).rect.h).toBe(386);
    // 18 x 20 by its top edge towards 18 x 24.
    const r = resizeDrag(piece({ rect: rect(640, 480, 288, 320) }), 'n', { x: 0, y: 60 }, noKeys, on(), 2);
    expect(r.rect).toEqual(rect(640, 480, 288, 384));
    expect(r.sizeName).toBe('18 × 24');
  });

  it('names a standard size reached without snapping, and none for a piece that has no standard sizes', () => {
    expect(resizeDrag(piece(), 'e', { x: 0, y: 0 }, noKeys, off, 2).sizeName).toBe('16 × 20');
    expect(resizeDrag(piece({ standardSizes: false }), 'e', { x: 0, y: 0 }, noKeys, off, 2).sizeName).toBeNull();
    expect(standardSizeName(sx(320), sx(256))).toBe('20 × 16');
    expect(standardSizeName(sx(322), sx(256))).toBeNull();
  });

  it('does not snap to a standard size the piece is too small-floored for', () => {
    const floored = piece({ min: { w: 200, h: 16 } });
    expect(resizeDrag(floored, 'ne', { x: -78, y: -500 }, noKeys, on(), 2).rect).toEqual(rect(640, 480, 200, 250));
  });

  it('a standard size anchors at the opposite corner, or the centre with Alt', () => {
    expect(resizeDrag(piece(), 'sw', { x: 78, y: 500 }, noKeys, on(), 2).rect).toEqual(rect(720, 576, 176, 224));
    expect(resizeDrag(piece(), 'ne', { x: -39, y: -500 }, { shift: false, alt: true }, on(), 2).rect).toEqual(rect(680, 528, 176, 224));
  });

  it('snaps a dragged edge to a neighbor’s edge and reports the guide', () => {
    // Free (Shift), right edge dragged to 6 short of the neighbor's left edge at 1000.
    const r = resizeDrag(piece({ standardSizes: false }), 'e', { x: 98, y: 0 }, noKeys, { context, threshold: 10 }, 2);
    expect(r.rect).toEqual(rect(640, 480, 360, 320));
    expect(r.guides).toEqual([{ axis: 'x', pos2: 2000, kind: 'edge', from: 480, to: 900 }]);
  });

  it('snaps the dragged edge to the standard gap from a neighbor', () => {
    // 32 short of the neighbor's left edge is 968.
    const r = resizeDrag(piece({ standardSizes: false }), 'e', { x: 74, y: 0 }, noKeys, { context, threshold: 10 }, 2);
    expect(r.rect.w).toBe(328);
    expect(r.guides.map((g) => g.kind)).toEqual(['gap']);
  });

  it('only the dragged edges snap: the left handle ignores a line at the right edge', () => {
    const atNeighbor = piece({ rect: rect(640, 480, 354, 320), standardSizes: false });
    const r = resizeDrag(atNeighbor, 'w', { x: -20, y: 0 }, noKeys, { context, threshold: 10 }, 2);
    expect(r.rect).toEqual(rect(620, 480, 374, 320));
    expect(r.guides).toEqual([]);
  });

  it('with the ratio locked, snaps the nearer edge and scales the other side to match', () => {
    // Top edge to the neighbor's top at 900 (2 away; the gap line on x is 6 away): 420 high, so 336 wide.
    const r = resizeDrag(piece({ standardSizes: false }), 'ne', { x: 0, y: 98 }, noKeys, { context, threshold: 10 }, 2);
    expect(r.rect).toEqual(rect(640, 480, 336, 420));
    expect(r.guides.map((g) => `${g.axis}:${g.kind}`)).toEqual(['y:edge']);
  });

  it('snaps both edges on their own when free', () => {
    const r = resizeDrag(piece({ standardSizes: false }), 'ne', { x: 98, y: 96 }, { shift: true, alt: false }, { context, threshold: 10 }, 2);
    expect(r.rect).toEqual(rect(640, 480, 360, 420));
    expect(r.guides.map((g) => g.axis)).toEqual(['x', 'y']);
  });

  it('a standard size wins over a guide', () => {
    // 18 x 24 (288 x 384) is in range, and so is the neighbor's left edge for a wider piece.
    const wide = piece({ rect: rect(700, 480, 288, 320) });
    const r = resizeDrag(wide, 'n', { x: 0, y: 60 }, noKeys, { context, threshold: 40 }, 2);
    expect(r.rect).toEqual(rect(700, 480, 288, 384));
    expect(r.sizeName).toBe('18 × 24');
  });

  it('a guide snap about the centre moves both edges', () => {
    const r = resizeDrag(piece({ standardSizes: false }), 'e', { x: 98, y: 0 }, { shift: false, alt: true }, { context, threshold: 10 }, 2);
    expect(r.rect).toEqual(rect(536, 480, 464, 320));
  });

  it('refuses a guide that would take the piece under its floor', () => {
    const floored = piece({ rect: rect(1010, 100, 64, 64), min: { w: 60, h: 16 }, standardSizes: false });
    // The right edge dragged in towards the neighbor's left edge at 1000: 1000 is left of the piece.
    const r = resizeDrag(floored, 'e', { x: -5000, y: 0 }, noKeys, { context, threshold: 80 }, 2);
    expect(r.rect.w).toBe(60);
  });

  it('a round mirror scales as a whole from any handle and does not snap to frame sizes', () => {
    const round = piece({ rect: rect(640, 480, 384, 384), uniform: true });
    const r = resizeDrag(round, 'e', { x: 32, y: 0 }, { shift: true, alt: false }, on(100), 2);
    expect(r.rect).toEqual(rect(640, 464, 416, 416));
  });

  it('resizePieceOf reads the piece from the item', () => {
    const frame = createFrame(start, { sizePreset: '16x20' });
    expect(resizePieceOf(frame, 2)).toEqual({ rect: start, lockByDefault: true, uniform: false, min: { w: 34, h: 34 }, max: { w: 19200, h: 19200 }, standardSizes: true });
    expect(resizePieceOf(createMirror(rect(0, 0, 384, 384), { shape: 'round' }), 2)).toMatchObject({ uniform: true, standardSizes: false });
    expect(resizePieceOf(createCanvas(start), 2)).toMatchObject({ lockByDefault: false, standardSizes: true });
  });
});

describe('resizing a TV', () => {
  // A 65": a 906 x 510 screen in a 1/2" bezel.
  const tv = createTv(rect(692, 650, 922, 526), { label: 'TV 1' });
  const held = resizePieceOf(tv, 2);
  const noKeys = { shift: false, alt: false };
  const off = { context: null, threshold: null };
  const snapAt = (threshold: number) => ({ context: null, threshold });

  it('locks its proportions by default, scales the screen inside a fixed bezel and snaps to the TV presets', () => {
    expect(aspectLockedByDefault('tv')).toBe(true);
    expect(held).toMatchObject({ lockByDefault: true, uniform: false, standardSizes: false, inset: 8, min: { w: 32, h: 32 } });
    expect(held.presets?.map((p) => [p.name, p.w, p.h])).toEqual([
      ['43"', 616, 353],
      ['50"', 713, 408],
      ['55"', 783, 447],
      ['65"', 922, 526],
      ['75"', 1062, 604],
      ['85"', 1201, 683],
    ]);
  });

  it('needs a 1" screen, and room for what is behind it', () => {
    expect(minResizeSize(tv, 2)).toEqual({ w: 32, h: 32 });
    expect(minResizeSize({ ...tv, bezel: sx(5) }, 2)).toEqual({ w: 26, h: 26 });
    const marked = { ...tv, utility: { kind: 'cableBox', offset: rect(0, 0, 192, 128) } as const };
    expect(minResizeSize(marked, 2)).toEqual({ w: 192, h: 128 });
  });

  it('a corner keeps the screen 16:9 with the bezel unchanged, and names no size in between', () => {
    // Half the screen's width: 453 wide, which the grid makes 454; 454 x 510/906 is 255.6, so 256.
    const r = resizeDrag(held, 'ne', { x: -453, y: -255 }, noKeys, off, 2);
    expect(r.rect).toEqual(rect(692, 650, 470, 272));
    expect(r.sizeName).toBeNull();
    // The screen is 454 x 256: 16:9 to within a sixteenth.
    expect(Math.abs((r.rect.w - 16) - ((r.rect.h - 16) * 16) / 9)).toBeLessThanOrEqual(2);
    // Scaling the outline instead would have given 470 x 268, a 454 x 252 screen.
  });

  it('snaps to a preset within the threshold and names it', () => {
    // Dragged in by 140: a 766-wide screen, 782 outside. The 55" is 783 x 447.
    const near = resizeDrag(held, 'ne', { x: -140, y: -79 }, noKeys, snapAt(6), 2);
    expect(near.rect).toEqual(rect(692, 650, 783, 447));
    expect(near.sizeName).toBe('55"');
    // With snapping off the same drag stays on the grid, at no preset.
    const loose = resizeDrag(held, 'ne', { x: -140, y: -79 }, noKeys, off, 2);
    expect(loose.rect).toEqual(rect(692, 650, 782, 448));
    expect(loose.sizeName).toBeNull();
    // Out of reach of every preset.
    expect(resizeDrag(held, 'ne', { x: -100, y: -56 }, noKeys, snapAt(6), 2).sizeName).toBeNull();
    // The far corner is what stays put when another handle is dragged.
    expect(resizeDrag(held, 'sw', { x: 140, y: 79 }, noKeys, snapAt(6), 2).rect).toEqual(rect(692 + 922 - 783, 650 + 526 - 447, 783, 447));
  });

  it('never snaps to a frame size', () => {
    // 384 x 480 is a 24 x 30 frame; a TV dragged to it with Shift is just a TV that size.
    const r = resizeDrag(held, 'ne', { x: 384 - 922, y: 480 - 526 }, { shift: true, alt: false }, snapAt(6), 2);
    expect(r.rect).toEqual(rect(692, 650, 384, 480));
    expect(r.sizeName).toBeNull();
  });

  it('Shift releases the proportions, and an edge handle changes one side', () => {
    expect(resizeDrag(held, 'ne', { x: 64, y: 0 }, { shift: true, alt: false }, off, 2).rect).toEqual(rect(692, 650, 986, 526));
    expect(resizeDrag(held, 'e', { x: 64, y: 0 }, noKeys, off, 2).rect).toEqual(rect(692, 650, 986, 526));
  });

  it('is at its preset as the drag starts', () => {
    expect(resizeDrag(held, 'ne', { x: 0, y: 0 }, noKeys, off, 2)).toMatchObject({ rect: tv.rect, sizeName: '65"' });
  });

  it('stops at a 1" screen', () => {
    const r = resizeDrag(held, 'ne', { x: -5000, y: -5000 }, noKeys, off, 2);
    expect(r.rect.h).toBe(32);
    expect(r.rect.w).toBeGreaterThanOrEqual(32);
  });

  it('a TV with no bezel, or no screen, resizes as its outline', () => {
    expect(resizePieceOf({ ...tv, bezel: sx(0) }, 2).inset).toBeUndefined();
    expect(resizePieceOf({ ...tv, rect: rect(0, 0, 16, 16) }, 2).inset).toBeUndefined();
  });
});

describe('resizing an area', () => {
  const wallBox = { x: 0, y: 0, w: inches(144), h: inches(96) };
  const area = { rect: rect(inches(20), inches(20), inches(40), inches(30)) };
  const piece = resizePieceOfArea(area, wallBox);
  const plain = { shift: false, alt: false };
  const noSnap = { context: null, threshold: null };

  it('is free with every handle, 12" at least each way, has no standard sizes and stops at the wall', () => {
    expect(piece).toEqual({ rect: area.rect, lockByDefault: false, uniform: false, min: { w: inches(12), h: inches(12) }, standardSizes: false, within: wallBox });
    // An area already under 12" is not made to grow.
    expect(resizePieceOfArea({ rect: rect(0, 0, inches(8), inches(30)) }, wallBox).min).toEqual({ w: inches(8), h: inches(12) });
  });

  it('a corner drag changes the two sides on their own, never under 12", never past the wall', () => {
    expect(resizeDrag(piece, 'ne', { x: inches(5), y: inches(1) }, plain, noSnap, 2).rect).toEqual(rect(inches(20), inches(20), inches(45), inches(31)));
    expect(resizeDrag(piece, 'ne', { x: -inches(100), y: -inches(100) }, plain, noSnap, 2).rect).toEqual(rect(inches(20), inches(20), inches(12), inches(12)));
    expect(resizeDrag(piece, 'sw', { x: -inches(100), y: -inches(100) }, plain, noSnap, 2).rect).toEqual(rect(0, 0, inches(60), inches(50)));
    expect(resizeDrag(piece, 'ne', { x: inches(500), y: inches(500) }, plain, noSnap, 2).rect).toEqual(rect(inches(20), inches(20), inches(124), inches(76)));
  });

  it('never names a standard size, even at one', () => {
    // 40" x 30" taken down to exactly 16" x 20", a standard frame size: it stays a plain size.
    const at = resizeDrag(piece, 'ne', { x: -inches(24), y: -inches(10) }, plain, { context: null, threshold: 10 }, 2);
    expect(at.rect).toEqual(rect(inches(20), inches(20), inches(16), inches(20)));
    expect(at.sizeName).toBeNull();
  });
});

describe('a resize stops at what a saved wall may hold (L1)', () => {
  const noKeys = { shift: false, alt: false };
  const off = { context: null, threshold: null };
  const far = { x: 50 * MAX_LENGTH, y: 50 * MAX_LENGTH };

  it('resizeRect holds each side to `max`, on the grid, with the anchor where it was', () => {
    const max = { w: 1000, h: 700 };
    const east = resizeRect(start, 'e', { x: 99999, y: 0 }, { ...free, max });
    expect(east).toEqual(rect(640, 480, 1000, 320));
    const corner = resizeRect(start, 'nw', { x: -99999, y: 99999 }, { ...free, max });
    expect(corner).toMatchObject({ w: 1000, h: 700 });
    expect([right(corner), corner.y]).toEqual([right(start), start.y]);
    // About the centre both ends move, two grid steps at a time, and the middle stays.
    const centred = resizeRect(start, 'e', { x: 99999, y: 0 }, { ...free, fromCenter: true, max });
    expect(centred.w).toBe(1000);
    expect(2 * centred.x + centred.w).toBe(2 * start.x + start.w);
    // Locked: the scale stops where the first side meets its maximum.
    const kept = resizeRect(start, 'se', { x: 99999, y: -99999 }, { ...locked, max });
    expect(kept.h).toBe(700);
    expect(kept.w).toBe(560);
    // With no maximum nothing changes.
    expect(resizeRect(start, 'e', { x: 99999, y: 0 }, free).w).toBeGreaterThan(99000);
  });

  it('no piece is dragged past 100 ft a side, whichever handle and keys', () => {
    for (const item of [createFrame(start), createCanvas(start), createObject(start), createShelf(rect(640, 480, 576, 12)), createMirror(rect(0, 0, 384, 384), { shape: 'round' })]) {
      const held = resizePieceOf(item, 2);
      expect(held.max).toEqual({ w: MAX_LENGTH, h: MAX_LENGTH });
      for (const handle of HANDLES) {
        for (const mods of [noKeys, { shift: true, alt: false }, { shift: false, alt: true }]) {
          const d = handleDirection(handle);
          const { rect: r } = resizeDrag(held, handle, { x: d.x * far.x, y: d.y * far.y }, mods, off, 2);
          expect(r.w).toBeLessThanOrEqual(MAX_LENGTH);
          expect(r.h).toBeLessThanOrEqual(MAX_LENGTH);
        }
      }
    }
  });

  it('a TV stops at a 200" screen, proportions held or not', () => {
    const tv = createTv(rect(692, 650, 922, 526), { label: 'TV 1' });
    const held = resizePieceOf(tv, 2);
    expect(maxResizeSize(tv, 2)).toEqual(held.max);
    expect(Math.hypot(held.max?.w ?? 0, held.max?.h ?? 0)).toBeLessThanOrEqual(MAX_DIAGONAL_INCHES * 16);
    for (const handle of HANDLES) {
      for (const mods of [noKeys, { shift: true, alt: false }, { shift: true, alt: true }]) {
        const d = handleDirection(handle);
        const { rect: r } = resizeDrag(held, handle, { x: d.x * far.x, y: d.y * far.y }, mods, off, 2);
        expect(diagonalFromOuter(r.w, r.h, tv.bezel)).toBeLessThanOrEqual(MAX_DIAGONAL_INCHES);
      }
    }
    // Held to its proportions it gets most of the way there.
    const { rect: big } = resizeDrag(held, 'ne', far, noKeys, off, 2);
    expect(diagonalFromOuter(big.w, big.h, tv.bezel)).toBeGreaterThan(195);
  });

  it('a piece that is already past the limit is not forced to shrink: its own size is the ceiling', () => {
    const huge = createCanvas(rect(0, 0, MAX_LENGTH + 320, 320));
    expect(maxResizeSize(huge, 2)).toEqual({ w: MAX_LENGTH + 320, h: MAX_LENGTH });
  });
});
