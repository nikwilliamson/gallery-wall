import { sx } from '@salon/geometry';
import { describe, expect, it, vi } from 'vitest';
import type { Severity } from '../doc/collisions';
import { createTransientStore, type MoveSet } from './transientStore';

const set: MoveSet = { ids: ['a', 'b'], floorBound: [], copy: false };
const none = new Map<string, Severity>();

describe('transientStore: moving', () => {
  it('starts with no gesture and holds a drag preview', () => {
    const store = createTransientStore();
    expect(store.getState()).toMatchObject({ moving: null, moveOffset: { x: 0, y: 0 }, moveCollisions: null });
    store.getState().setMove({ set, offset: { x: 4, y: -2 }, collisions: none });
    expect(store.getState()).toMatchObject({ moving: set, moveOffset: { x: 4, y: -2 }, moveCollisions: none });
    store.getState().setMove(null);
    expect(store.getState()).toMatchObject({ moving: null, moveOffset: { x: 0, y: 0 }, moveCollisions: null });
  });

  it('keeps the same set object through a drag, so only the offset changes per frame', () => {
    const store = createTransientStore();
    store.getState().setMove({ set, offset: { x: 0, y: 0 }, collisions: none });
    const first = store.getState().moving;
    store.getState().setMove({ set: { ...set, ids: [...set.ids] }, offset: { x: 6, y: 0 }, collisions: new Map() });
    expect(store.getState().moving).toBe(first);
    expect(store.getState().moveCollisions).toBe(none);
    expect(store.getState().moveOffset).toEqual({ x: 6, y: 0 });
  });

  it('replaces the set when the ids, the floor-bound ids or the copy flag differ', () => {
    const store = createTransientStore();
    store.getState().setMove({ set, offset: { x: 0, y: 0 }, collisions: none });
    for (const other of [{ ...set, ids: ['a'] }, { ...set, floorBound: ['a'] }, { ...set, copy: true }]) {
      store.getState().setMove({ set: other, offset: { x: 0, y: 0 }, collisions: none });
      expect(store.getState().moving).toBe(other);
    }
  });

  it('replaces the collisions only when they differ', () => {
    const store = createTransientStore();
    const red = new Map<string, Severity>([['a', 'red']]);
    store.getState().setMove({ set, offset: { x: 0, y: 0 }, collisions: red });
    store.getState().setMove({ set, offset: { x: 2, y: 0 }, collisions: new Map([['a', 'red']]) });
    expect(store.getState().moveCollisions).toBe(red);
    const amber = new Map<string, Severity>([['a', 'amber']]);
    store.getState().setMove({ set, offset: { x: 4, y: 0 }, collisions: amber });
    expect(store.getState().moveCollisions).toBe(amber);
    const more = new Map<string, Severity>([
      ['a', 'amber'],
      ['b', 'red'],
    ]);
    store.getState().setMove({ set, offset: { x: 4, y: 0 }, collisions: more });
    expect(store.getState().moveCollisions).toBe(more);
  });

  it('does not notify when nothing about the preview has changed', () => {
    const store = createTransientStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.getState().setMove(null);
    store.getState().setMove({ set, offset: { x: 1, y: 2 }, collisions: none });
    store.getState().setMove({ set, offset: { x: 1, y: 2 }, collisions: none });
    expect(listener).toHaveBeenCalledTimes(1);
    store.getState().setMove({ set, offset: { x: 3, y: 2 }, collisions: none });
    store.getState().setMove({ set, offset: { x: 3, y: 4 }, collisions: none });
    expect(listener).toHaveBeenCalledTimes(3);
    store.getState().setMove(null);
    store.getState().setMove(null);
    expect(listener).toHaveBeenCalledTimes(4);
  });
});

describe('transientStore: marquee, hover and placing', () => {
  it('holds the marquee and does not notify for the same box', () => {
    const store = createTransientStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.getState().setMarquee(null);
    store.getState().setMarquee({ x: 0, y: 0, w: 10, h: 20 });
    store.getState().setMarquee({ x: 0, y: 0, w: 10, h: 20 });
    expect(store.getState().marquee).toEqual({ x: 0, y: 0, w: 10, h: 20 });
    expect(listener).toHaveBeenCalledTimes(1);
    store.getState().setMarquee({ x: 0, y: 0, w: 12, h: 20 });
    store.getState().setMarquee(null);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('holds the hovered locked piece', () => {
    const store = createTransientStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.getState().setHoverLocked(null);
    store.getState().setHoverLocked('tv');
    store.getState().setHoverLocked('tv');
    expect(store.getState().hoverLockedId).toBe('tv');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('holds the outline of a library piece being placed', () => {
    const store = createTransientStore();
    const listener = vi.fn();
    store.subscribe(listener);
    const ghost = { pieceId: 'frame:16x20', shape: 'rect', rect: { x: 0, y: 0, w: 256, h: 320 } } as const;
    store.getState().setPlacing(null);
    store.getState().setPlacing(ghost);
    store.getState().setPlacing({ ...ghost, rect: { ...ghost.rect } });
    expect(store.getState().placing).toEqual(ghost);
    expect(listener).toHaveBeenCalledTimes(1);
    store.getState().setPlacing({ ...ghost, rect: { ...ghost.rect, x: 2 } });
    store.getState().setPlacing({ ...ghost, rect: { ...ghost.rect, x: 2 }, shape: 'round' });
    store.getState().setPlacing({ ...ghost, rect: { ...ghost.rect, x: 2, h: 300 }, shape: 'round' });
    store.getState().setPlacing({ ...ghost, pieceId: 'mirror:round', rect: { ...ghost.rect, x: 2, h: 300 }, shape: 'round' });
    store.getState().setPlacing(null);
    expect(listener).toHaveBeenCalledTimes(6);
  });
});

describe('transientStore: guides and gap readouts', () => {
  const guide = { axis: 'x', pos2: 800, kind: 'edge', from: sx(0), to: sx(100) } as const;
  const readout = { distance: sx(32), toId: 'a', toKind: 'piece', mark: 'exact', from: { x: sx(100), y: sx(50) }, to: { x: sx(68), y: sx(50) } } as const;

  it('starts with none, holds them, and clears them', () => {
    const store = createTransientStore();
    expect(store.getState()).toMatchObject({ guides: [], readouts: null });
    store.getState().setSnap({ guides: [guide], readouts: { left: readout } });
    expect(store.getState()).toMatchObject({ guides: [guide], readouts: { left: readout } });
    store.getState().setSnap(null);
    expect(store.getState()).toMatchObject({ guides: [], readouts: null });
  });

  it('keeps each part’s identity while it is unchanged, so its subscribers are not woken', () => {
    const store = createTransientStore();
    const none = store.getState().guides;
    store.getState().setSnap({ guides: [], readouts: null });
    expect(store.getState().guides).toBe(none);

    store.getState().setSnap({ guides: [guide], readouts: { left: readout } });
    const { guides, readouts } = store.getState();
    const listener = vi.fn();
    store.subscribe(listener);
    store.getState().setSnap({ guides: [{ ...guide }], readouts: { left: { ...readout, from: { ...readout.from } } } });
    expect(listener).not.toHaveBeenCalled();
    expect(store.getState().guides).toBe(guides);
    expect(store.getState().readouts).toBe(readouts);

    // The readout moves with the box: only it is replaced.
    store.getState().setSnap({ guides: [{ ...guide }], readouts: { left: { ...readout, from: { x: sx(100), y: sx(52) } } } });
    expect(store.getState().guides).toBe(guides);
    expect(store.getState().readouts).not.toBe(readouts);
    // A different guide, a guide more, a side more or less: each is a change.
    for (const next of [[{ ...guide, pos2: 802 }], [guide, { ...guide, axis: 'y' as const }], [{ ...guide, kind: 'gap' as const, sourceId: 'a', edge: sx(0) }]]) {
      const before = store.getState().guides;
      store.getState().setSnap({ guides: next, readouts: null });
      expect(store.getState().guides).not.toBe(before);
    }
    store.getState().setSnap({ guides: [], readouts: { left: readout } });
    const one = store.getState().readouts;
    store.getState().setSnap({ guides: [], readouts: { left: readout, top: readout } });
    expect(store.getState().readouts).not.toBe(one);
    store.getState().setSnap({ guides: [], readouts: { left: { ...readout, toId: 'b' } } });
    expect(store.getState().readouts).toEqual({ left: { ...readout, toId: 'b' } });
    // The same measurement marked differently, or to another kind of thing, is a change too.
    const before = store.getState().readouts;
    store.getState().setSnap({ guides: [], readouts: { left: { ...readout, toId: 'b', mark: 'under' } } });
    expect(store.getState().readouts).not.toBe(before);
    const marked = store.getState().readouts;
    store.getState().setSnap({ guides: [], readouts: { left: { ...readout, toId: 'b', mark: 'under', toKind: 'feature' } } });
    expect(store.getState().readouts).not.toBe(marked);
  });
});

describe('transientStore: resizing', () => {
  const r = (w: number) => ({ x: sx(10), y: sx(20), w: sx(w), h: sx(50) });

  it('holds the resize preview and clears it', () => {
    const store = createTransientStore();
    expect(store.getState()).toMatchObject({ resizing: null, resizeCollisions: null });
    store.getState().setResize({ id: 'a', rect: r(40), sizeName: null, collisions: none });
    expect(store.getState()).toMatchObject({ resizing: { id: 'a', rect: r(40), sizeName: null }, resizeCollisions: none });
    store.getState().setResize(null);
    expect(store.getState()).toMatchObject({ resizing: null, resizeCollisions: null });
  });

  it('keeps each part’s identity while it has not changed, and wakes no one for a repeat', () => {
    const store = createTransientStore();
    store.getState().setResize({ id: 'a', rect: r(40), sizeName: null, collisions: none });
    const first = store.getState().resizing;
    const listener = vi.fn();
    store.subscribe(listener);
    store.getState().setResize({ id: 'a', rect: r(40), sizeName: null, collisions: new Map() });
    expect(listener).not.toHaveBeenCalled();
    expect(store.getState().resizing).toBe(first);
    // A new rect or a new size name is a new preview; new collisions leave the rect alone.
    store.getState().setResize({ id: 'a', rect: r(42), sizeName: null, collisions: none });
    expect(store.getState().resizing).not.toBe(first);
    const second = store.getState().resizing;
    store.getState().setResize({ id: 'a', rect: r(42), sizeName: '11 × 14', collisions: none });
    expect(store.getState().resizing).toMatchObject({ sizeName: '11 × 14' });
    const third = store.getState().resizing;
    expect(third).not.toBe(second);
    store.getState().setResize({ id: 'a', rect: r(42), sizeName: '11 × 14', collisions: new Map([['a', 'red' as Severity]]) });
    expect(store.getState().resizing).toBe(third);
    expect(store.getState().resizeCollisions?.get('a')).toBe('red');
    store.getState().setResize(null);
    listener.mockClear();
    store.getState().setResize(null);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('transientStore: hovered', () => {
  it('holds the object under the pointer, and tells subscribers only when it changes', () => {
    const store = createTransientStore();
    expect(store.getState().hoveredId).toBeNull();
    const woken = vi.fn();
    store.subscribe(woken);
    store.getState().setHovered('a');
    store.getState().setHovered('a');
    store.getState().setHovered('a');
    expect(store.getState().hoveredId).toBe('a');
    expect(woken).toHaveBeenCalledTimes(1);
    store.getState().setHovered(null);
    store.getState().setHovered(null);
    expect(store.getState().hoveredId).toBeNull();
    expect(woken).toHaveBeenCalledTimes(2);
  });
});
