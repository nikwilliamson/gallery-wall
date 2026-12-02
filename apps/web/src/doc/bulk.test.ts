import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { bulkKind, bulkUpdate, MIXED, sharedOr, sharedValue, type BulkChange } from './bulk';
import { createCanvas, createFrame, createMirror, createObject, createTv } from './defaults';
import { frameOpening } from './framing';
import { newItemId } from './ids';
import type { CanvasItem, FrameItem, GalleryItem, ItemId, MirrorItem } from './types';

const id = (raw: string): ItemId => newItemId(() => raw);
const mat = (color: string, top: number, side = top, bottom = top) => ({ color, top: inches(top), side: inches(side), bottom: inches(bottom) });

/** A 16 x 20, an 11 x 14 and a 5 x 7, each with 1" moulding. */
const frames = (): FrameItem[] => [
  createFrame(rect(0, 0, inches(16), inches(20)), { id: id('big'), mat: mat('bright-white', 2), frameColor: 'black' }),
  createFrame(rect(400, 0, inches(11), inches(14)), { id: id('mid'), mat: mat('off-white', 2, 2, 3), frameColor: 'black', locked: true }),
  createFrame(rect(800, 0, inches(5), inches(7)), { id: id('small'), mat: null, frameColor: 'walnut' }),
];
const mirrors = (): MirrorItem[] => [
  createMirror(rect(0, 0, inches(24), inches(36)), { id: id('m1'), frameColor: 'gold' }),
  createMirror(rect(600, 0, inches(6), inches(6)), { id: id('m2'), shape: 'round', frameColor: 'silver' }),
];
const canvases = (): CanvasItem[] => [
  createCanvas(rect(0, 0, inches(12), inches(16)), { id: id('c1'), floater: { width: inches(0.25), color: 'black' } }),
  createCanvas(rect(400, 0, inches(1), inches(16)), { id: id('c2') }),
];

/** The items with a successful result's patches applied. */
function applied<T extends GalleryItem>(items: readonly T[], change: BulkChange): T[] {
  const result = bulkUpdate(items, change);
  if (!result.ok) throw new Error(result.message);
  return items.map((item) => ({ ...item, ...result.updates.find((u) => u.id === item.id)?.patch }));
}

describe('sharedValue', () => {
  it('is the value when every entry agrees, and mixed when they differ', () => {
    expect(sharedValue([2, 2, 2])).toEqual({ kind: 'same', value: 2 });
    expect(sharedValue(['a', 'b'])).toEqual({ kind: 'mixed' });
    expect(sharedValue([null, null])).toEqual({ kind: 'same', value: null });
    expect(sharedValue([undefined, undefined])).toEqual({ kind: 'same', value: undefined });
    expect(sharedValue([7])).toEqual({ kind: 'same', value: 7 });
  });

  it('is mixed for no values, and compares with the function given', () => {
    expect(sharedValue([])).toBe(MIXED);
    const sameSize = (a: { w: number }, b: { w: number }): boolean => a.w === b.w;
    expect(sharedValue([{ w: 1 }, { w: 1 }])).toEqual({ kind: 'mixed' });
    expect(sharedValue([{ w: 1 }, { w: 1 }], sameSize)).toEqual({ kind: 'same', value: { w: 1 } });
    expect(sharedValue([{ w: 1 }, { w: 2 }], sameSize)).toEqual({ kind: 'mixed' });
  });

  it('sharedOr gives a fallback for mixed', () => {
    expect(sharedOr(sharedValue([3, 3]), null)).toBe(3);
    expect(sharedOr(sharedValue([3, 4]), null)).toBeNull();
  });
});

describe('bulkKind', () => {
  it('names what a selection has in common', () => {
    expect(bulkKind(frames())).toBe('frames');
    expect(bulkKind(mirrors())).toBe('mirrors');
    expect(bulkKind(canvases())).toBe('canvases');
    expect(bulkKind([...frames(), ...mirrors()])).toBe('framed');
    expect(bulkKind([...frames(), ...canvases()])).toBe('none');
    expect(bulkKind([...mirrors(), ...canvases()])).toBe('none');
    expect(bulkKind([createObject(rect(0, 0, 16, 16)), createObject(rect(0, 0, 16, 16))])).toBe('objects');
    expect(bulkKind([createObject(rect(0, 0, 16, 16)), ...canvases()])).toBe('none');
    expect(bulkKind(frames().slice(0, 1))).toBe('none');
    expect(bulkKind([])).toBe('none');
  });
});

describe('bulkUpdate: frames', () => {
  it('sets the frame colour on every frame, patching only those that change', () => {
    const result = bulkUpdate(frames(), { field: 'frameColor', value: 'walnut' });
    expect(result).toEqual({
      ok: true,
      label: 'Set frame colour on 3 pieces',
      updates: [
        { id: 'big', patch: { frameColor: 'walnut' } },
        { id: 'mid', patch: { frameColor: 'walnut' } },
      ],
    });
  });

  it('sets the mat colour on the frames that have a mat and leaves their widths alone', () => {
    const after = applied(frames(), { field: 'matColor', value: 'black' });
    expect(after.map((f) => f.mat)).toEqual([mat('black', 2), mat('black', 2, 2, 3), null]);
    expect(bulkUpdate(frames(), { field: 'matColor', value: 'black' })).toMatchObject({ label: 'Set mat colour on 2 pieces' });
  });

  it('sets the moulding on every frame, locked ones too, and every opening follows', () => {
    const after = applied(frames(), { field: 'frameWidth', value: inches(0.5) });
    expect(after.map((f) => f.frameWidth)).toEqual([8, 8, 8]);
    expect(after.map(frameOpening)).toEqual([
      { w: inches(11), h: inches(15) },
      { w: inches(6), h: inches(8) },
      { w: inches(4), h: inches(6) },
    ]);
    expect(bulkUpdate(frames(), { field: 'frameWidth', value: inches(0.5) })).toMatchObject({ label: 'Set moulding on 3 pieces' });
  });

  it('sets one mat width, or all three, and leaves the other fields as they were', () => {
    expect(applied(frames(), { field: 'matBottom', value: inches(4) }).map((f) => f.mat)).toEqual([mat('bright-white', 2, 2, 4), mat('off-white', 2, 2, 4), null]);
    expect(applied(frames(), { field: 'matTop', value: inches(1) }).map((f) => f.mat?.top)).toEqual([16, 16, undefined]);
    expect(applied(frames(), { field: 'matSide', value: inches(1) }).map((f) => f.mat?.side)).toEqual([16, 16, undefined]);
    expect(applied(frames(), { field: 'matWidth', value: inches(1.5) }).map((f) => f.mat)).toEqual([mat('bright-white', 1.5), mat('off-white', 1.5), null]);
  });

  it('refuses a value that would break some frames, for all of them, and says how many', () => {
    // A 5" mat: the 16 x 20 keeps 4" x 8"; the 11 x 14 would have nothing.
    const result = bulkUpdate(frames(), { field: 'matWidth', value: inches(5) });
    expect(result).toEqual({ ok: false, broken: 1, message: 'Not applied: 1 of the 2 frames would be left with no opening' });
    // A 3 1/2" moulding closes the 11 x 14 (with its mat) and the 5 x 7.
    expect(bulkUpdate(frames(), { field: 'frameWidth', value: inches(3.5) })).toEqual({
      ok: false,
      broken: 2,
      message: 'Not applied: 2 of the 3 frames would be left with no opening',
    });
  });

  it('turns mats on for the frames without one, and off for all', () => {
    const on = applied(frames(), { field: 'mat', on: true });
    expect(on[0]?.mat).toEqual(mat('bright-white', 2));
    expect(on[2]?.mat).not.toBeNull();
    expect(frameOpening(on[2] as FrameItem)).not.toBeNull();
    expect(applied(frames(), { field: 'mat', on: false }).map((f) => f.mat)).toEqual([null, null, null]);
    expect(bulkUpdate(frames(), { field: 'mat', on: false })).toMatchObject({ label: 'Set mat on 3 pieces' });
    // A frame too small for any mat stops it for all.
    const tiny = createFrame(rect(0, 0, inches(2.5), inches(2.5)), { id: id('tiny') });
    expect(bulkUpdate([...frames(), tiny], { field: 'mat', on: true })).toEqual({
      ok: false,
      broken: 1,
      message: 'Not applied: 1 of the 4 frames is too small to take a mat',
    });
  });

  it('gives a rotated frame the mat for its size as made', () => {
    const turned = createFrame(rect(0, 0, inches(20), inches(16)), { id: id('turned'), rotation: 90, sizePreset: '16x20' });
    const [after] = applied([turned, ...frames()], { field: 'mat', on: true });
    // The 16 x 20's usual 11 x 14 opening, on its side.
    expect(frameOpening(after as FrameItem)).toEqual({ w: inches(14), h: inches(11) });
  });

  it('changes nothing, and still succeeds, when every piece already has the value', () => {
    expect(bulkUpdate(frames().slice(0, 2), { field: 'frameColor', value: 'black' })).toEqual({ ok: true, label: 'Set frame colour on 2 pieces', updates: [] });
    expect(bulkUpdate(frames(), { field: 'matTop', value: inches(2) })).toMatchObject({ ok: true, updates: [] });
    expect(bulkUpdate(frames(), { field: 'frameWidth', value: inches(1) })).toMatchObject({ ok: true, updates: [] });
    expect(bulkUpdate(frames().slice(0, 2), { field: 'mat', on: true })).toMatchObject({ ok: true, updates: [] });
    expect(bulkUpdate(frames().slice(2), { field: 'mat', on: false })).toMatchObject({ ok: true, updates: [] });
  });

  it('ignores fields a frame does not have', () => {
    expect(bulkUpdate(frames(), { field: 'depth', value: inches(2) })).toEqual({ ok: true, label: 'Set depth on 0 pieces', updates: [] });
    expect(bulkUpdate(frames(), { field: 'floater', on: true })).toMatchObject({ ok: true, updates: [] });
  });
});

describe('bulkUpdate: mirrors, canvases and mixed selections', () => {
  it('sets a mirror’s frame width and colour, and refuses a frame that leaves no glass', () => {
    expect(applied(mirrors(), { field: 'frameWidth', value: inches(2) }).map((m) => m.frameWidth)).toEqual([32, 32]);
    expect(bulkUpdate(mirrors(), { field: 'frameWidth', value: inches(2) })).toMatchObject({ label: 'Set frame width on 2 pieces' });
    expect(bulkUpdate(mirrors(), { field: 'frameWidth', value: inches(3) })).toEqual({
      ok: false,
      broken: 1,
      message: 'Not applied: 1 of the 2 mirrors would be left with no glass',
    });
    expect(applied(mirrors(), { field: 'frameColor', value: 'gold' }).map((m) => m.frameColor)).toEqual(['gold', 'gold']);
    expect(bulkUpdate(mirrors(), { field: 'frameWidth', value: inches(1) })).toMatchObject({ ok: true, updates: [] });
    expect(bulkUpdate(mirrors(), { field: 'mat', on: true })).toMatchObject({ ok: true, updates: [] });
  });

  it('sets the frame colour across frames and mirrors', () => {
    const both: GalleryItem[] = [...frames(), ...mirrors()];
    const result = bulkUpdate(both, { field: 'frameColor', value: 'white' });
    expect(result).toMatchObject({ ok: true, label: 'Set frame colour on 5 pieces' });
    expect(applied(both, { field: 'frameColor', value: 'white' }).map((item) => 'frameColor' in item && item.frameColor)).toEqual(['white', 'white', 'white', 'white', 'white']);
    // A frame width across both is "frame width", and counts each kind's own limit.
    expect(bulkUpdate(both, { field: 'frameWidth', value: inches(0.5) })).toMatchObject({ label: 'Set frame width on 5 pieces' });
    expect(bulkUpdate(both, { field: 'frameWidth', value: inches(3.5) })).toMatchObject({ ok: false, broken: 3, message: 'Not applied: 3 of the 5 pieces cannot take that value' });
  });

  it('sets a canvas’s depth and floater', () => {
    expect(applied(canvases(), { field: 'depth', value: inches(2) }).map((c) => c.depth)).toEqual([32, 32]);
    expect(bulkUpdate(canvases(), { field: 'depth', value: inches(1.5) })).toMatchObject({ ok: true, updates: [] });
    expect(applied(canvases(), { field: 'floaterColor', value: 'gold' }).map((c) => c.floater)).toEqual([{ width: 4, color: 'gold' }, null]);
    expect(applied(canvases(), { field: 'floaterWidth', value: inches(0.5) }).map((c) => c.floater?.width)).toEqual([8, undefined]);
    expect(bulkUpdate(canvases(), { field: 'floaterWidth', value: inches(0.25) })).toMatchObject({ ok: true, label: 'Set floater width on 1 pieces', updates: [] });
    expect(bulkUpdate(canvases(), { field: 'floaterColor', value: 'black' })).toMatchObject({ ok: true, updates: [] });
    expect(applied(canvases(), { field: 'floater', on: false }).map((c) => c.floater)).toEqual([null, null]);
    expect(bulkUpdate(canvases().slice(1), { field: 'floater', on: false })).toMatchObject({ ok: true, updates: [] });
    expect(bulkUpdate(canvases(), { field: 'frameColor', value: 'gold' })).toMatchObject({ ok: true, updates: [] });
  });

  it('refuses a floater that leaves no canvas, and a canvas too small to take one', () => {
    expect(bulkUpdate(canvases(), { field: 'floaterWidth', value: inches(6) })).toEqual({
      ok: false,
      broken: 1,
      message: 'Not applied: 1 of the 1 canvases would have no room left inside the floater frame',
    });
    // The 1" wide canvas cannot take the default floater.
    expect(bulkUpdate(canvases(), { field: 'floater', on: true })).toEqual({
      ok: false,
      broken: 1,
      message: 'Not applied: 1 of the 2 canvases is too small to take a floater frame',
    });
    const roomy = [canvases()[0] as CanvasItem, createCanvas(rect(0, 0, inches(8), inches(8)), { id: id('c3') })];
    expect(applied(roomy, { field: 'floater', on: true }).map((c) => c.floater)).toEqual([
      { width: 4, color: 'black' },
      { width: 4, color: 'black' },
    ]);
  });

  it('leaves pieces of other types alone', () => {
    const object = createObject(rect(0, 0, 160, 160), { id: id('o') });
    expect(bulkUpdate([object, ...frames()], { field: 'frameColor', value: 'gold' })).toMatchObject({ ok: true, label: 'Set frame colour on 3 pieces' });
    expect(bulkUpdate([object], { field: 'bezel', value: inches(1) })).toMatchObject({ ok: true, updates: [] });
  });

  it('sets the depth of several objects, and of canvases and objects together where both are given', () => {
    const a = createObject(rect(0, 0, 160, 160), { id: id('o1') });
    const b = createObject(rect(0, 0, 160, 160), { id: id('o2'), depth: inches(3) });
    expect(bulkUpdate([a, b], { field: 'depth', value: inches(3) })).toEqual({
      ok: true,
      label: 'Set depth on 2 pieces',
      updates: [{ id: 'o1', patch: { depth: inches(3) } }],
    });
    // Frames have no depth field of their own here: only the object takes it.
    expect(bulkUpdate([a, ...frames()], { field: 'depth', value: inches(2) })).toMatchObject({ ok: true, label: 'Set depth on 1 pieces' });
  });
});

describe('TVs in bulk', () => {
  /** A 65" and a locked 43". */
  const tvs = () => [
    createTv(rect(692, 650, 922, 526), { id: id('big-tv') }),
    createTv(rect(100, 100, 616, 353), { id: id('small-tv'), locked: true, mount: 'tilt' }),
  ];

  it('several TVs share bezel and mount; a TV with anything else shares nothing', () => {
    expect(bulkKind(tvs())).toBe('tvs');
    expect(bulkKind(tvs().slice(0, 1))).toBe('none');
    expect(bulkKind([...tvs(), ...frames()])).toBe('none');
    expect(bulkKind([...tvs(), ...mirrors()])).toBe('none');
    expect(sharedValue(tvs().map((tv) => tv.bezel))).toEqual({ kind: 'same', value: 8 });
    expect(sharedValue(tvs().map((tv) => tv.mount))).toBe(MIXED);
  });

  it('sets the mount on every TV', () => {
    const result = bulkUpdate(tvs(), { field: 'mount', value: 'tilt' });
    expect(result).toEqual({ ok: true, label: 'Set mount on 2 pieces', updates: [{ id: 'big-tv', patch: { mount: 'tilt' } }] });
  });

  it('a bezel grows an unlocked TV about its centre, and eats into the screen of a locked one', () => {
    const result = bulkUpdate(tvs(), { field: 'bezel', value: inches(1) });
    expect(result).toEqual({
      ok: true,
      label: 'Set bezel on 2 pieces',
      updates: [
        { id: 'big-tv', patch: { bezel: 16, rect: rect(684, 642, 938, 542) } },
        // 616 x 353 with 1" all round leaves 584 x 321: 41.65".
        { id: 'small-tv', patch: { bezel: 16, diagonalInches: 41.7 } },
      ],
    });
  });

  it('refuses a bezel that leaves a locked TV no screen, for all of them', () => {
    expect(bulkUpdate(tvs(), { field: 'bezel', value: inches(12) })).toEqual({
      ok: false,
      broken: 1,
      message: 'Not applied: 1 of the 2 TVs would be left with no screen',
    });
  });

  it('leaves frames alone', () => {
    expect(bulkUpdate([...tvs(), ...frames()], { field: 'bezel', value: inches(1) })).toMatchObject({ ok: true, label: 'Set bezel on 2 pieces' });
  });
});
