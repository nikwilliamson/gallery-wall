import { describe, expect, it } from 'vitest';
import {
  boxBetween,
  DRAG_THRESHOLD_PX,
  IDLE,
  NO_MODS,
  placePosition,
  reduce,
  type InteractionEffect,
  type InteractionEvent,
  type InteractionState,
  type Mods,
} from './machine';
import { rect, sx } from '@salon/geometry';
import type { Handle, ResizePiece } from './resize';
import type { Scene, ScenePiece } from './scene';

const item = (id: string, x: number, y: number, locked = false): ScenePiece => ({
  id,
  kind: 'item',
  rect: { x, y, w: 100, h: 100 },
  locked,
  axes: 'xy',
});

/**
 * A 2000 x 1500 wall with three frames in a row, a locked TV above them, a switch between
 * `a` and `b`, and a door.
 */
const scene: Scene = {
  pieces: [
    item('a', 100, 200),
    item('b', 300, 200),
    item('c', 500, 200),
    item('tv', 300, 600, true),
    { id: 'switch', kind: 'fixture', rect: { x: 220, y: 230, w: 40, h: 60 }, locked: false, axes: 'xy' },
    { id: 'door', kind: 'fixture', rect: { x: 1200, y: 0, w: 480, h: 1280 }, locked: false, axes: 'x' },
  ],
  wall: { x: 0, y: 0, w: 2000, h: 1500 },
  quantum: 2,
};

const mods = (m: Partial<Mods>): Mods => ({ ...NO_MODS, ...m });

/** A press at screen (50, 50), wall (110, 210). */
function down(target: string | null, selection: readonly string[] = [], m: Partial<Mods> = {}, on: Scene = scene): InteractionEvent {
  return {
    type: 'down',
    screen: { x: 50, y: 50 },
    wall: { x: 110, y: 210 },
    target: target === null ? { kind: 'empty' } : { kind: 'piece', id: target },
    mods: mods(m),
    selection,
    scene: on,
  };
}
/** A move `dx, dy` screen pixels from the press, at 4 px per wall unit, +y up on the wall. */
const moveBy = (dx: number, dy: number): InteractionEvent => ({
  type: 'move',
  screen: { x: 50 + dx, y: 50 + dy },
  wall: { x: 110 + dx / 4, y: 210 - dy / 4 },
});
const up: InteractionEvent = { type: 'up' };
const cancel: InteractionEvent = { type: 'cancel' };

function run(events: InteractionEvent[], from: InteractionState = IDLE): { state: InteractionState; effects: InteractionEffect[] } {
  let state = from;
  const effects: InteractionEffect[] = [];
  for (const event of events) {
    const next = reduce(state, event);
    state = next.state;
    effects.push(...next.effects);
  }
  return { state, effects };
}

/** The selection a run of events leaves, starting from `selection`. */
function selectionAfter(events: InteractionEvent[], selection: readonly string[]): readonly string[] {
  let current = selection;
  for (const effect of run(events).effects) if (effect.type === 'select') current = effect.ids;
  return current;
}

describe('interaction machine: clicking', () => {
  it('a click selects one piece, on the press', () => {
    expect(run([down('a')])).toMatchObject({ state: { mode: 'pressing', id: 'a' }, effects: [{ type: 'select', ids: ['a'] }] });
    expect(run([down('a'), up])).toEqual({ state: IDLE, effects: [{ type: 'select', ids: ['a'] }] });
  });

  it('a click on another piece replaces the selection', () => {
    expect(selectionAfter([down('b', ['a', 'c']), up], ['a', 'c'])).toEqual(['b']);
  });

  it('a click on one of several selected pieces keeps the selection and makes it the key object, on release', () => {
    const pressed = run([down('a', ['a', 'b', 'c'])]);
    // Nothing yet: the press might be the start of a drag of all three.
    expect(pressed.effects).toEqual([]);
    expect(run([up], pressed.state).effects).toEqual([{ type: 'key', id: 'a' }]);
    // A drag from it is a move, not a key object.
    expect(run([down('a', ['a', 'b']), moveBy(80, 0), up]).effects).toEqual([{ type: 'move', ids: ['a', 'b'], delta: { x: 20, y: 0 } }]);
  });

  it('a fixture is never the key object, and a Shift-click still takes a piece out', () => {
    expect(run([down('switch', ['a', 'switch']), up]).effects).toEqual([]);
    expect(run([down('a', ['a', 'b'], { shift: true }), up]).effects).toEqual([{ type: 'select', ids: ['b'] }]);
  });

  it('a click on the only selected piece changes nothing', () => {
    expect(run([down('a', ['a']), up])).toEqual({ state: IDLE, effects: [] });
  });

  it('a fixture is selected by clicking it directly', () => {
    expect(selectionAfter([down('switch'), up], [])).toEqual(['switch']);
  });

  it('a click on empty wall clears the selection, on release', () => {
    const pressed = run([down(null, ['a', 'b'])]);
    expect(pressed).toMatchObject({ state: { mode: 'pressingEmpty' }, effects: [] });
    expect(run([up], pressed.state)).toEqual({ state: IDLE, effects: [{ type: 'select', ids: [] }] });
  });

  it('a click on empty wall with nothing selected does nothing, and with Shift leaves the selection alone', () => {
    expect(run([down(null), up])).toEqual({ state: IDLE, effects: [] });
    expect(run([down(null, ['a'], { shift: true }), up])).toEqual({ state: IDLE, effects: [] });
  });

  it('defaults to no modifiers, no selection and an empty wall', () => {
    const press: InteractionEvent = { type: 'down', screen: { x: 1, y: 1 }, wall: { x: 5, y: 5 }, target: { kind: 'empty' } };
    expect(run([press, up])).toEqual({ state: IDLE, effects: [] });
    const onPiece: InteractionEvent = { ...press, target: { kind: 'piece', id: 'ghost' } };
    // A piece the scene does not know is selected but can't be dragged.
    expect(run([onPiece, moveBy(40, 0), up])).toEqual({ state: IDLE, effects: [{ type: 'select', ids: ['ghost'] }] });
  });

  it('ignores moves and releases while idle', () => {
    expect(run([moveBy(40, 0), up, cancel])).toEqual({ state: IDLE, effects: [] });
  });
});

describe('interaction machine: shift-click and cmd/ctrl-click', () => {
  it('adds an unselected piece at the end, on the press', () => {
    expect(run([down('b', ['a'], { shift: true })]).effects).toEqual([{ type: 'select', ids: ['a', 'b'] }]);
    expect(selectionAfter([down('b', ['a'], { shift: true }), up], ['a'])).toEqual(['a', 'b']);
    expect(selectionAfter([down('c', ['a', 'b'], { toggle: true }), up], ['a', 'b'])).toEqual(['a', 'b', 'c']);
  });

  it('takes a selected piece out, on release', () => {
    const pressed = run([down('a', ['a', 'b'], { shift: true })]);
    expect(pressed.effects).toEqual([]);
    expect(run([up], pressed.state).effects).toEqual([{ type: 'select', ids: ['b'] }]);
    expect(selectionAfter([down('b', ['b'], { toggle: true }), up], ['b'])).toEqual([]);
  });

  it('toggling in and out again ends where it started', () => {
    const added = selectionAfter([down('b', ['a'], { shift: true }), up], ['a']);
    expect(selectionAfter([down('b', added, { shift: true }), up], added)).toEqual(['a']);
  });

  it('adds a fixture to a selection of items when it is shift-clicked', () => {
    expect(selectionAfter([down('switch', ['a', 'b'], { shift: true }), up], ['a', 'b'])).toEqual(['a', 'b', 'switch']);
  });
});

describe('interaction machine: the drag threshold', () => {
  it('does not start a drag under the threshold', () => {
    const { state, effects } = run([down('a'), moveBy(DRAG_THRESHOLD_PX - 1, 0), up]);
    expect(state).toEqual(IDLE);
    expect(effects).toEqual([{ type: 'select', ids: ['a'] }]);
  });

  it('starts moving at the threshold, measured along the diagonal', () => {
    expect(run([down('a'), moveBy(2, 2)]).state.mode).toBe('pressing');
    expect(run([down('a'), moveBy(3, 0)]).state.mode).toBe('moving');
    expect(run([down('a'), moveBy(2.2, 2.2)]).state.mode).toBe('moving');
  });

  it('keeps moving once started, even back inside the threshold', () => {
    expect(run([down('a'), moveBy(40, 0), moveBy(1, 0)]).state).toMatchObject({ mode: 'moving', delta: { x: 0, y: 0 } });
  });

  it('a marquee under the threshold is a click on empty wall', () => {
    expect(run([down(null, ['a']), moveBy(2, 0)]).state.mode).toBe('pressingEmpty');
    expect(run([down(null, ['a']), moveBy(2, 0), up]).effects).toEqual([{ type: 'select', ids: [] }]);
    expect(run([down(null, ['a']), moveBy(3, 0)]).state.mode).toBe('marquee');
  });
});

describe('interaction machine: moving one piece', () => {
  it('previews the offset on every move and commits once on release', () => {
    const during = run([down('a'), moveBy(8, 0), moveBy(40, -20), moveBy(80, -40)]);
    // 80 px right and 40 px up at 4 px per unit: +20, +10.
    expect(during.state).toMatchObject({ mode: 'moving', ids: ['a'], floorBound: [], copy: false, delta: { x: 20, y: 10 } });
    expect(during.effects).toEqual([{ type: 'select', ids: ['a'] }]);
    expect(run([up], during.state)).toEqual({ state: IDLE, effects: [{ type: 'move', ids: ['a'], delta: { x: 20, y: 10 } }] });
  });

  it('commits nothing when the drag ends where it began', () => {
    expect(run([down('a'), moveBy(40, 0), moveBy(0, 0), up]).effects).toEqual([{ type: 'select', ids: ['a'] }]);
  });

  it('lands the piece on the grid', () => {
    // +5 px is 1.25 units: 101.25 rounds to 102 on the 1/8" grid.
    expect(run([down('a'), moveBy(5, 0)]).state).toMatchObject({ delta: { x: 2, y: 0 } });
    expect(run([down('a'), moveBy(3, 0)]).state).toMatchObject({ delta: { x: 0, y: 0 } });
  });

  it('moves a fixture, and a door along the floor only', () => {
    expect(run([down('switch'), moveBy(80, -40), up]).effects.at(-1)).toEqual({ type: 'move', ids: ['switch'], delta: { x: 20, y: 10 } });
    const door = run([down('door'), moveBy(40, -200)]);
    expect(door.state).toMatchObject({ mode: 'moving', ids: ['door'], floorBound: ['door'], delta: { x: 10, y: 0 } });
  });

  it('keeps 1" of an item on the wall, and a fixture wholly on it', () => {
    // `a` is 100 x 100 at (100, 200): its last 16 units stay on.
    expect(run([down('a'), moveBy(-40000, 40000)]).state).toMatchObject({ delta: { x: -184, y: -284 } });
    expect(run([down('a'), moveBy(40000, -40000)]).state).toMatchObject({ delta: { x: 1884, y: 1284 } });
    // The switch is 40 x 60 at (220, 230).
    expect(run([down('switch'), moveBy(-40000, 40000)]).state).toMatchObject({ delta: { x: -220, y: -230 } });
    expect(run([down('switch'), moveBy(40000, -40000)]).state).toMatchObject({ delta: { x: 1740, y: 1210 } });
  });

  it('selects a locked item but never drags it', () => {
    const { state, effects } = run([down('tv'), moveBy(80, -40), up]);
    expect(state).toEqual(IDLE);
    expect(effects).toEqual([{ type: 'select', ids: ['tv'] }]);
    expect(run([down('tv'), moveBy(80, -40)]).state.mode).toBe('pressing');
  });

  it('ignores a second press mid-gesture', () => {
    const during = run([down('a'), moveBy(40, 0)]);
    expect(reduce(during.state, down('b'))).toEqual({ state: during.state, effects: [] });
  });
});

describe('interaction machine: moving a selection', () => {
  it('dragging one of several selected pieces moves them all by the same offset', () => {
    const { state, effects } = run([down('b', ['a', 'b', 'c']), moveBy(80, -40), up]);
    expect(state).toEqual(IDLE);
    expect(effects).toEqual([{ type: 'move', ids: ['a', 'b', 'c'], delta: { x: 20, y: 10 } }]);
  });

  it('dragging an unselected piece selects it first and moves it alone', () => {
    expect(run([down('c', ['a', 'b']), moveBy(80, 0), up]).effects).toEqual([
      { type: 'select', ids: ['c'] },
      { type: 'move', ids: ['c'], delta: { x: 20, y: 0 } },
    ]);
  });

  it('with Shift, dragging an unselected piece adds it and moves the lot', () => {
    expect(run([down('c', ['a', 'b'], { shift: true }), moveBy(80, 0), up]).effects).toEqual([
      { type: 'select', ids: ['a', 'b', 'c'] },
      { type: 'move', ids: ['a', 'b', 'c'], delta: { x: 20, y: 0 } },
    ]);
  });

  it('with Shift, dragging a selected piece moves the selection and takes nothing out of it', () => {
    expect(run([down('a', ['a', 'b'], { shift: true }), moveBy(80, 0), up]).effects).toEqual([
      { type: 'move', ids: ['a', 'b'], delta: { x: 20, y: 0 } },
    ]);
  });

  it('leaves locked pieces in the selection where they are', () => {
    const during = run([down('a', ['a', 'tv', 'b']), moveBy(80, 0)]);
    expect(during.state).toMatchObject({ mode: 'moving', ids: ['a', 'b'] });
    expect(run([up], during.state).effects).toEqual([{ type: 'move', ids: ['a', 'b'], delta: { x: 20, y: 0 } }]);
  });

  it('a locked piece does not start a drag of the selection it is in', () => {
    const { state, effects } = run([down('tv', ['a', 'tv']), moveBy(80, 0), up]);
    expect(state).toEqual(IDLE);
    // It was a click on a selected piece: a locked piece can be the key object.
    expect(effects).toEqual([{ type: 'key', id: 'tv' }]);
  });

  it('moves fixtures in the selection too, and names the ones that keep to the floor', () => {
    const during = run([down('a', ['a', 'switch', 'door']), moveBy(80, -40)]);
    expect(during.state).toMatchObject({ mode: 'moving', ids: ['a', 'switch', 'door'], floorBound: ['door'], delta: { x: 20, y: 10 } });
  });

  it('limits the selection as one box, keeping every piece the same distance from the others', () => {
    // `a` and `c` span x 100..600: 16 units of that stay on the wall.
    expect(run([down('a', ['a', 'c']), moveBy(-40000, 0)]).state).toMatchObject({ delta: { x: -584, y: 0 } });
    // With the switch in the selection, its left edge stops at the wall's.
    expect(run([down('a', ['a', 'c', 'switch']), moveBy(-40000, 0)]).state).toMatchObject({ delta: { x: -220, y: 0 } });
  });

  it('measures the grid from the piece under the pointer', () => {
    const offGrid: Scene = { ...scene, pieces: [item('a', 100, 200), item('odd', 301, 201)] };
    const press = down('odd', ['a', 'odd'], {}, offGrid);
    // `odd` at (301, 201) lands on the grid at (306, 202). `a` goes the same way and stays as far from it.
    expect(run([press, moveBy(20, 0)]).state).toMatchObject({ delta: { x: 5, y: 1 } });
  });

  it('Escape cancels the drag: no commit, and the pointer does nothing more', () => {
    const { state, effects } = run([down('a', ['a', 'b']), moveBy(80, 0), cancel, moveBy(120, 0), up]);
    expect(state).toEqual(IDLE);
    expect(effects).toEqual([]);
  });
});

describe('interaction machine: Alt-drag copies', () => {
  it('copies the pressed piece and leaves it where it is', () => {
    const during = run([down('a', [], { alt: true }), moveBy(80, -40)]);
    expect(during.state).toMatchObject({ mode: 'moving', ids: ['a'], copy: true, delta: { x: 20, y: 10 } });
    expect(run([up], during.state).effects).toEqual([{ type: 'duplicate', ids: ['a'], delta: { x: 20, y: 10 } }]);
  });

  it('copies every selected item, locked ones included, and never a fixture', () => {
    const { effects } = run([down('a', ['a', 'tv', 'switch', 'b'], { alt: true }), moveBy(80, 0), up]);
    expect(effects).toEqual([{ type: 'duplicate', ids: ['a', 'b', 'tv'], delta: { x: 20, y: 0 } }]);
  });

  it('can start from a locked item, since the original stays put', () => {
    expect(run([down('tv', [], { alt: true }), moveBy(80, 0), up]).effects).toEqual([
      { type: 'select', ids: ['tv'] },
      { type: 'duplicate', ids: ['tv'], delta: { x: 20, y: 0 } },
    ]);
  });

  it('does nothing from a fixture', () => {
    const { state, effects } = run([down('switch', [], { alt: true }), moveBy(80, 0), up]);
    expect(state).toEqual(IDLE);
    expect(effects).toEqual([{ type: 'select', ids: ['switch'] }]);
  });

  it('an Alt-click, or an Alt-drag back to the start, copies nothing', () => {
    expect(run([down('a', ['a'], { alt: true }), up]).effects).toEqual([]);
    expect(run([down('a', ['a'], { alt: true }), moveBy(80, 0), moveBy(0, 0), up]).effects).toEqual([]);
    expect(run([down('a', ['a'], { alt: true }), moveBy(80, 0), cancel, up]).effects).toEqual([]);
    // G3: the same with the piece one of several selected, and with the pointer moving on after the Escape.
    const after = run([down('a', ['a', 'c'], { alt: true }), moveBy(80, 0), cancel, moveBy(120, 40), up]);
    expect(after).toEqual({ state: IDLE, effects: [] });
    // And when the press itself selected it.
    expect(run([down('a', [], { alt: true }), moveBy(80, 0), cancel, moveBy(120, 40), up]).effects).toEqual([{ type: 'select', ids: ['a'] }]);
  });
});

describe('interaction machine: the marquee', () => {
  /** A marquee from wall (x0, y0) to (x1, y1), at 1 px per unit. */
  const marquee = (x0: number, y0: number, x1: number, y1: number, selection: readonly string[] = [], m: Partial<Mods> = {}): InteractionEvent[] => [
    { type: 'down', screen: { x: x0, y: -y0 }, wall: { x: x0, y: y0 }, target: { kind: 'empty' }, mods: mods(m), selection, scene },
    { type: 'move', screen: { x: x1, y: -y1 }, wall: { x: x1, y: y1 } },
  ];

  it('selects every item it touches: overlapping is enough, containing is not needed', () => {
    // From left of `a` to just inside `b`'s left edge, a thin band through both.
    const during = run(marquee(50, 240, 310, 260));
    expect(during.state).toMatchObject({ mode: 'marquee', rect: { x: 50, y: 240, w: 260, h: 20 }, selected: ['a', 'b'] });
    expect(during.effects).toEqual([{ type: 'select', ids: ['a', 'b'] }]);
    expect(run([up], during.state)).toEqual({ state: IDLE, effects: [] });
  });

  it('does not select an item it stops short of, and does one whose edge it reaches', () => {
    expect(run(marquee(50, 240, 299, 260)).state).toMatchObject({ selected: ['a'] });
    expect(run(marquee(50, 240, 300, 260)).state).toMatchObject({ selected: ['a', 'b'] });
    expect(run(marquee(50, 20, 90, 60)).state).toMatchObject({ selected: [] });
  });

  it('never selects a fixture, even one it covers completely', () => {
    // Around `a`, the switch and `b`.
    const { state } = run(marquee(50, 150, 450, 350));
    expect(state).toMatchObject({ selected: ['a', 'b'] });
    // Around the door alone.
    expect(run(marquee(1100, 0, 1800, 1400)).state).toMatchObject({ selected: [] });
  });

  it('selects locked items too', () => {
    expect(run(marquee(250, 550, 450, 750)).state).toMatchObject({ selected: ['tv'] });
  });

  it('works in any direction', () => {
    expect(boxBetween({ x: 310, y: 260 }, { x: 50, y: 240 })).toEqual({ x: 50, y: 240, w: 260, h: 20 });
    expect(run(marquee(310, 260, 50, 240)).state).toMatchObject({ selected: ['a', 'b'] });
  });

  it('replaces the selection, and follows the pointer as it grows and shrinks', () => {
    const events = marquee(50, 240, 310, 260, ['c', 'switch']);
    const grown = run(events);
    expect(grown.effects).toEqual([{ type: 'select', ids: ['a', 'b'] }]);
    const shrunk = run([{ type: 'move', screen: { x: 150, y: -260 }, wall: { x: 150, y: 260 } }], grown.state);
    expect(shrunk.effects).toEqual([{ type: 'select', ids: ['a'] }]);
    // A move that touches the same items is not a new selection.
    const same = run([{ type: 'move', screen: { x: 160, y: -260 }, wall: { x: 160, y: 260 } }], shrunk.state);
    expect(same.effects).toEqual([]);
    expect(same.state).toMatchObject({ rect: { x: 50, y: 240, w: 110, h: 20 } });
  });

  it('with Shift, adds to the selection and keeps what was there, fixtures included', () => {
    const during = run(marquee(250, 240, 550, 260, ['a', 'switch', 'b'], { shift: true }));
    expect(during.state).toMatchObject({ selected: ['a', 'switch', 'b', 'c'] });
    expect(during.effects).toEqual([{ type: 'select', ids: ['a', 'switch', 'b', 'c'] }]);
    // Shrinking it back gives up what the marquee added, not what was there before.
    const shrunk = run([{ type: 'move', screen: { x: 260, y: -260 }, wall: { x: 260, y: 260 } }], during.state);
    expect(shrunk.effects).toEqual([{ type: 'select', ids: ['a', 'switch', 'b'] }]);
  });

  it('a marquee over nothing clears the selection', () => {
    expect(run(marquee(50, 20, 90, 60, ['a'])).effects).toEqual([{ type: 'select', ids: [] }]);
  });

  it('Escape puts the selection back as it was', () => {
    const { state, effects } = run([...marquee(50, 240, 310, 260, ['c']), cancel, up]);
    expect(state).toEqual(IDLE);
    expect(effects).toEqual([
      { type: 'select', ids: ['a', 'b'] },
      { type: 'select', ids: ['c'] },
    ]);
    // Nothing to put back when the marquee had not changed anything.
    expect(run([...marquee(50, 20, 90, 60), cancel]).effects).toEqual([]);
  });
});

describe('interaction machine: placing from the library', () => {
  const size = { w: 256, h: 320 }; // 16" x 20"
  const press: InteractionEvent = {
    type: 'down',
    screen: { x: 30, y: 400 },
    wall: { x: 0, y: 0 },
    target: { kind: 'library', pieceId: 'frame:16x20', size, quantum: 2 },
  };
  const over = (x: number, y: number, wall: { x: number; y: number }): InteractionEvent => ({
    type: 'move',
    screen: { x, y },
    wall,
    onCanvas: true,
  });
  const outside = (x: number, y: number): InteractionEvent => ({ type: 'move', screen: { x, y }, wall: { x: 0, y: 0 }, onCanvas: false });

  it('holds the piece on press without touching the selection', () => {
    const { state, effects } = run([press]);
    expect(state).toMatchObject({ mode: 'placingFromLibrary', pieceId: 'frame:16x20', dragging: false, position: null });
    expect(effects).toEqual([]);
  });

  it('a press and release without moving places nothing: that is a click', () => {
    expect(run([press, up])).toEqual({ state: IDLE, effects: [] });
    expect(run([press, outside(31, 401), up])).toEqual({ state: IDLE, effects: [] });
    expect(run([press, outside(31, 401)]).state).toMatchObject({ dragging: false });
  });

  it('has no position while the pointer is off the canvas', () => {
    expect(run([press, outside(60, 400)]).state).toMatchObject({ mode: 'placingFromLibrary', dragging: true, position: null });
  });

  it('follows the pointer over the canvas, centred on it and snapped to the grid', () => {
    const { state } = run([press, outside(60, 400), over(500, 300, { x: 1000.7, y: 800.2 })]);
    // Centre (1000.7, 800.2) less half of 256 x 320 is (872.7, 640.2): 872 and 640 on the 1/8" grid.
    expect(state).toMatchObject({ dragging: true, position: { x: 872, y: 640 } });
  });

  it('places the piece once, where it was released', () => {
    const { state, effects } = run([press, over(500, 300, { x: 1000, y: 800 }), over(520, 300, { x: 1081, y: 800 }), up]);
    expect(state).toEqual(IDLE);
    expect(effects).toEqual([{ type: 'place', pieceId: 'frame:16x20', to: { x: 954, y: 640 } }]);
  });

  it('places nothing when released back off the canvas', () => {
    const { state, effects } = run([press, over(500, 300, { x: 1000, y: 800 }), outside(40, 300), up]);
    expect(state).toEqual(IDLE);
    expect(effects).toEqual([]);
  });

  it('cancel (Escape) drops the ghost and places nothing, whatever follows', () => {
    const { state, effects } = run([press, over(500, 300, { x: 1000, y: 800 }), cancel, over(510, 300, { x: 1040, y: 800 }), up]);
    expect(state).toEqual(IDLE);
    expect(effects).toEqual([]);
  });

  it('stays a drag once started, even back at the press point', () => {
    const { state } = run([press, outside(60, 400), outside(30, 400)]);
    expect(state).toMatchObject({ dragging: true, position: null });
  });

  it('ignores a second press while a piece is held', () => {
    const during = run([press, over(500, 300, { x: 1000, y: 800 })]);
    expect(reduce(during.state, down('a'))).toEqual({ state: during.state, effects: [] });
  });

  it('may be dropped anywhere, even off the wall', () => {
    expect(run([press, over(500, 300, { x: -500, y: 20 })]).state).toMatchObject({ position: { x: -628, y: -140 } });
  });
});

describe('placePosition', () => {
  it('centres an odd size as near as the grid allows and never returns -0', () => {
    expect(placePosition({ w: 93, h: 132 }, 2, { x: 100, y: 100 })).toEqual({ x: 54, y: 34 });
    const origin = placePosition({ w: 1, h: 1 }, 2, { x: 0, y: 0 });
    expect(Object.is(origin.x, 0) && Object.is(origin.y, 0)).toBe(true);
  });
});

describe('interaction machine: snapping', () => {
  /** The scene above with something to snap to: a 32-unit standard gap and a centerline at 912. */
  const snappy: Scene = { ...scene, snap: { fixtures: [], layoutArea: null, centerlineHeight: sx(912), minGap: sx(32), fixtureClearance: sx(48) } };
  /** A move that also says how far a guide pulls (wall units), or null for "the modifier is held". */
  const moveSnap = (dx: number, dy: number, snap: number | null): InteractionEvent => ({
    type: 'move',
    screen: { x: 50 + dx, y: 50 + dy },
    wall: { x: 110 + dx / 4, y: 210 - dy / 4 },
    snap,
  });

  it('pulls a dragged piece onto a neighbor’s line and reports the guide', () => {
    // `a` (100, 200) dragged 196 right: its left edge is 4 short of `b`'s (300).
    const { state } = run([down('a', [], {}, snappy), moveSnap(784, 0, 6)]);
    expect(state).toMatchObject({ mode: 'moving', delta: { x: 200, y: 0 } });
    if (state.mode !== 'moving') throw new Error('not moving');
    expect(state.guides.some((g) => g.kind === 'edge' && g.axis === 'x' && g.pos2 === 600)).toBe(true);
    // Released there, it has moved by the snapped amount.
    expect(run([up], state).effects).toEqual([{ type: 'move', ids: ['a'], delta: { x: 200, y: 0 } }]);
  });

  it('sticks at the standard gap from a neighbor', () => {
    // 62 right: `a`'s right edge (262) is 6 short of `b`'s left edge less the gap (268).
    const { state } = run([down('a', [], {}, snappy), moveSnap(248, 0, 6)]);
    expect(state).toMatchObject({ delta: { x: 68, y: 0 } });
    if (state.mode !== 'moving') throw new Error('not moving');
    expect(state.guides.filter((g) => g.kind === 'gap')).toMatchObject([{ sourceId: 'b', edge: 300 }]);
  });

  it('keeps to the grid when the move carries no threshold: the modifier is held, live', () => {
    const during = run([down('a', [], {}, snappy), moveSnap(784, 0, 6)]);
    const off = reduce(during.state, moveSnap(784, 0, null));
    expect(off.state).toMatchObject({ delta: { x: 196, y: 0 }, guides: [] });
    expect(reduce(off.state, moveSnap(784, 0, 6)).state).toMatchObject({ delta: { x: 200, y: 0 } });
    expect(run([down('a', [], {}, snappy), moveBy(784, 0)]).state).toMatchObject({ delta: { x: 196, y: 0 }, guides: [] });
  });

  it('does not snap on a scene with nothing to snap to', () => {
    expect(run([down('a'), moveSnap(784, 0, 6)]).state).toMatchObject({ delta: { x: 196, y: 0 }, snap: null });
  });

  it('snaps a multi-selection by its bounding box', () => {
    // `a` and `b` (bounds 100..400) dragged 96 right: the box's right edge (496) is 4 short of `c`'s left (500).
    const { state } = run([down('a', ['a', 'b'], {}, snappy), moveSnap(384, 0, 6)]);
    expect(state).toMatchObject({ ids: ['a', 'b'], box: { x: 100, y: 200, w: 300, h: 100 }, delta: { x: 100, y: 0 } });
  });

  it('snaps a copy to the piece it was copied from', () => {
    // An Alt-drag of `a` 4 units up and 300 across open wall: its copy lines up with `a` itself.
    const { state } = run([down('a', [], { alt: true }, snappy), moveSnap(1600, -16, 6)]);
    expect(state).toMatchObject({ copy: true, delta: { x: 400, y: 0 } });
  });

  it('leaves a drag that takes a door along with something else on the grid; fixtures alone have a context of their own', () => {
    // Nothing is in reach of the switch 196 to the right, so it stays where the grid puts it; what it would snap to is tested below.
    expect(run([down('switch', [], {}, snappy), moveSnap(784, 0, 6)]).state).toMatchObject({ snap: { subject: { kind: 'feature' } }, delta: { x: 196, y: 0 } });
    expect(run([down('a', ['a', 'door'], {}, snappy), moveSnap(784, 0, 6)]).state).toMatchObject({ snap: null, delta: { x: 196, y: 0 } });
  });

  it('snaps a piece dragged in from the library, and not while the modifier is held', () => {
    const size = { w: 100, h: 100 };
    const press: InteractionEvent = {
      type: 'down',
      screen: { x: 30, y: 400 },
      wall: { x: 0, y: 0 },
      target: { kind: 'library', pieceId: 'frame:x', size, quantum: 2 },
      scene: snappy,
    };
    const over = (wall: { x: number; y: number }, snap: number | null): InteractionEvent => ({ type: 'move', screen: { x: 500, y: 300 }, wall, onCanvas: true, snap });
    // Centred on (154, 700): the corner would be at (104, 650), 4 right of `a`'s left edge.
    const snapped = run([press, over({ x: 154, y: 700 }, 6)]);
    expect(snapped.state).toMatchObject({ position: { x: 100, y: 650 } });
    if (snapped.state.mode !== 'placingFromLibrary') throw new Error('not placing');
    // The same width as `a`: both edges and the center line up.
    expect(snapped.state.guides.map((g) => g.kind)).toEqual(['edge', 'center', 'edge']);
    expect(run([up], snapped.state).effects).toEqual([{ type: 'place', pieceId: 'frame:x', to: { x: 100, y: 650 } }]);

    expect(reduce(snapped.state, over({ x: 154, y: 700 }, null)).state).toMatchObject({ position: { x: 104, y: 650 }, guides: [] });
    expect(reduce(snapped.state, { type: 'move', screen: { x: 40, y: 300 }, wall: { x: 0, y: 0 }, onCanvas: false, snap: 6 }).state).toMatchObject({ position: null, guides: [] });
  });
});

describe('interaction machine: resizing', () => {
  /** `a` is 100 x 100 at (100, 200). A frame: locked by default, 1" floor, standard sizes. */
  const piece: ResizePiece = { rect: rect(100, 200, 100, 100), lockByDefault: true, uniform: false, min: { w: 16, h: 16 }, standardSizes: true };
  const snappy: Scene = { ...scene, snap: { fixtures: [], layoutArea: null, centerlineHeight: sx(912), minGap: sx(32), fixtureClearance: sx(48) } };
  const grab = (handle: Handle, id = 'a', on: Scene = scene, held: ResizePiece = piece): InteractionEvent => ({
    type: 'down',
    screen: { x: 50, y: 50 },
    wall: { x: 200, y: 300 },
    target: { kind: 'handle', id, handle, piece: held },
    selection: [id],
    scene: on,
  });
  /** A move `dx, dy` wall units from the press (+y up), far enough on screen to count as a drag. */
  const drag = (dx: number, dy: number, extra: Partial<Extract<InteractionEvent, { type: 'move' }>> = {}): InteractionEvent => ({
    type: 'move',
    screen: { x: 50 + dx * 4, y: 50 - dy * 4 },
    wall: { x: 200 + dx, y: 300 + dy },
    ...extra,
  });

  it('a press on a handle holds it without changing the selection or the piece', () => {
    const pressed = run([grab('ne')]);
    expect(pressed.effects).toEqual([]);
    expect(pressed.state).toMatchObject({ mode: 'resizing', id: 'a', handle: 'ne', dragging: false, rect: piece.rect });
    // Released without moving: nothing.
    expect(run([up], pressed.state)).toEqual({ state: IDLE, effects: [] });
  });

  it('does not start under the drag threshold', () => {
    const tiny: InteractionEvent = { type: 'move', screen: { x: 51, y: 51 }, wall: { x: 220, y: 320 } };
    expect(run([grab('ne'), tiny]).state).toMatchObject({ mode: 'resizing', dragging: false, rect: piece.rect });
    expect(run([grab('ne'), tiny, up]).effects).toEqual([]);
  });

  it('a corner drag keeps the aspect ratio and commits one resize on release', () => {
    const during = run([grab('ne'), drag(20, 0)]);
    expect(during.state).toMatchObject({ mode: 'resizing', dragging: true, rect: rect(100, 200, 120, 120), guides: [] });
    expect(during.effects).toEqual([]);
    expect(run([up], during.state)).toEqual({ state: IDLE, effects: [{ type: 'resize', id: 'a', rect: rect(100, 200, 120, 120) }] });
  });

  it('Shift releases the ratio, and Alt resizes about the centre, read on every move', () => {
    const during = run([grab('ne'), drag(20, 0)]);
    expect(reduce(during.state, drag(20, 0, { mods: { shift: true, alt: false } })).state).toMatchObject({ rect: rect(100, 200, 120, 100) });
    expect(reduce(during.state, drag(20, 0, { mods: { shift: true, alt: true } })).state).toMatchObject({ rect: rect(80, 200, 140, 100) });
    // Let go of the keys and it is locked again.
    expect(reduce(during.state, drag(20, 0, { mods: { shift: false, alt: false } })).state).toMatchObject({ rect: rect(100, 200, 120, 120) });
  });

  it('an edge handle changes one side only', () => {
    expect(run([grab('e'), drag(20, 50)]).state).toMatchObject({ rect: rect(100, 200, 120, 100) });
    expect(run([grab('s'), drag(50, 20)]).state).toMatchObject({ rect: rect(100, 220, 100, 80) });
  });

  it('dragged back to the starting size, it commits nothing', () => {
    expect(run([grab('e'), drag(20, 0), drag(0, 0), up])).toEqual({ state: IDLE, effects: [] });
  });

  it('Escape drops the resize: nothing is committed, and the rest of the drag is ignored', () => {
    const during = run([grab('ne'), drag(20, 0)]);
    expect(run([cancel], during.state)).toEqual({ state: IDLE, effects: [] });
    expect(run([cancel, drag(40, 0), up], during.state)).toEqual({ state: IDLE, effects: [] });
  });

  it('snaps to a standard size and names it, unless the modifier is held', () => {
    // A 16 x 20 shrunk towards 11 x 14 (176 x 224).
    const frame: ResizePiece = { ...piece, rect: rect(100, 200, 256, 320) };
    const press = grab('ne', 'a', scene, frame);
    const near = run([press, drag(-78, -200, { snap: 10 })]);
    expect(near.state).toMatchObject({ rect: rect(100, 200, 176, 224), sizeName: '11 × 14' });
    expect(reduce(near.state, drag(-78, -200, { snap: null })).state).toMatchObject({ rect: rect(100, 200, 178, 222), sizeName: null });
    expect(run([up], near.state).effects).toEqual([{ type: 'resize', id: 'a', rect: rect(100, 200, 176, 224) }]);
  });

  it('snaps the dragged edge to a neighbor and reports the guide', () => {
    // `a`'s right edge (200) dragged 96 right: 4 short of `b`'s left edge (300).
    const free: ResizePiece = { ...piece, standardSizes: false };
    const press = grab('e', 'a', snappy, free);
    const { state } = run([press, drag(96, 0, { snap: 6 })]);
    expect(state).toMatchObject({ rect: rect(100, 200, 200, 100) });
    if (state.mode !== 'resizing') throw new Error('not resizing');
    expect(state.guides.map((g) => `${g.axis}:${g.kind}:${g.pos2}`)).toEqual(['x:edge:600']);
    // The piece itself is not a snap target, and with the modifier held nothing is.
    expect(reduce(state, drag(96, 0, { snap: null })).state).toMatchObject({ rect: rect(100, 200, 196, 100), guides: [] });
  });

  it('ignores a handle on a locked piece, a fixture or a piece the scene does not have', () => {
    expect(run([grab('ne', 'tv'), drag(20, 0), up])).toEqual({ state: IDLE, effects: [] });
    expect(run([grab('ne', 'switch'), drag(20, 0), up])).toEqual({ state: IDLE, effects: [] });
    expect(run([grab('ne', 'ghost'), drag(20, 0), up])).toEqual({ state: IDLE, effects: [] });
  });

  it('ignores a second press mid-resize', () => {
    const during = run([grab('ne'), drag(20, 0)]);
    expect(reduce(during.state, down('b')).state).toBe(during.state);
  });
});

describe('interaction machine: Shift-click on a wall feature in planning (G4)', () => {
  const planning: Scene = { ...scene, pieces: scene.pieces.map((p) => (p.kind === 'fixture' ? { ...p, locked: true } : p)) };
  const press = (id: string, selection: string[], mods: Partial<typeof NO_MODS>): InteractionEvent => ({
    type: 'down',
    screen: { x: 100, y: 100 },
    wall: { x: 230, y: 250 },
    target: { kind: 'piece', id },
    mods: { ...NO_MODS, ...mods },
    selection,
    scene: planning,
  });
  const up: InteractionEvent = { type: 'up' };
  const effectsOf = (events: InteractionEvent[]) => events.reduce<{ state: InteractionState; effects: InteractionEffect[] }>((acc, event) => {
    const next = reduce(acc.state, event);
    return { state: next.state, effects: [...acc.effects, ...next.effects] };
  }, { state: IDLE, effects: [] });

  it('toggles the feature into the selection and keeps what was selected, with Shift and with Cmd/Ctrl', () => {
    for (const mods of [{ shift: true }, { toggle: true }]) {
      expect(effectsOf([press('switch', ['a'], mods), up])).toEqual({ state: IDLE, effects: [{ type: 'select', ids: ['a', 'switch'] }] });
      expect(effectsOf([press('switch', ['a', 'b'], mods), up]).effects).toEqual([{ type: 'select', ids: ['a', 'b', 'switch'] }]);
      expect(effectsOf([press('switch', [], mods), up]).effects).toEqual([{ type: 'select', ids: ['switch'] }]);
    }
  });

  it('a second Shift-click takes it out again and leaves the rest', () => {
    expect(effectsOf([press('switch', ['a', 'switch'], { shift: true }), up]).effects).toEqual([{ type: 'select', ids: ['a'] }]);
    expect(effectsOf([press('switch', ['switch'], { shift: true }), up]).effects).toEqual([{ type: 'select', ids: [] }]);
  });

  it('nothing is selected or dropped on the press itself, and a drift of the hand under the threshold is still a click', () => {
    const pressed = reduce(IDLE, press('switch', ['a'], { shift: true }));
    expect(pressed.effects).toEqual([]);
    const drift: InteractionEvent = { type: 'move', screen: { x: 102, y: 100 }, wall: { x: 232, y: 250 } };
    expect(effectsOf([press('switch', ['a'], { shift: true }), drift, up]).effects).toEqual([{ type: 'select', ids: ['a', 'switch'] }]);
  });

  it('a drag from it with Shift draws a marquee that adds to the selection: the pieces stay selected and the feature does not move', () => {
    const far: InteractionEvent = { type: 'move', screen: { x: 140, y: 100 }, wall: { x: 270, y: 250 } };
    const { effects } = effectsOf([press('switch', ['a'], { shift: true }), far, up]);
    expect(effects.filter((e) => e.type === 'move' || e.type === 'duplicate')).toEqual([]);
    for (const effect of effects) if (effect.type === 'select') expect(effect.ids).toContain('a');
  });
});

describe('interaction machine: wall features outside Edit wall', () => {
  /** The same wall as the planner sees it while planning: `sceneOf` has every fixture locked. */
  const planning: Scene = { ...scene, pieces: scene.pieces.map((p) => (p.kind === 'fixture' ? { ...p, locked: true } : p)) };
  const press = (target: string | null, selection: readonly string[] = [], m: Partial<Mods> = {}): InteractionEvent => down(target, selection, m, planning);

  it('a click selects one, on release, and replaces what was selected', () => {
    const pressed = run([press('switch', ['a'])]);
    expect(pressed).toMatchObject({ state: { mode: 'pressingEmpty', clicked: 'switch' }, effects: [] });
    expect(run([up], pressed.state)).toEqual({ state: IDLE, effects: [{ type: 'select', ids: ['switch'] }] });
    expect(selectionAfter([press('door'), up], [])).toEqual(['door']);
  });

  it('a click on one that is already selected changes nothing, and it is never the key object', () => {
    expect(run([press('switch', ['switch']), up])).toEqual({ state: IDLE, effects: [] });
    expect(run([press('switch', ['a', 'switch']), up])).toEqual({ state: IDLE, effects: [] });
  });

  it('a Shift- or Cmd-click adds one to a selection of gallery pieces, and takes it out again', () => {
    expect(run([press('door', ['a', 'b'], { shift: true }), up]).effects).toEqual([{ type: 'select', ids: ['a', 'b', 'door'] }]);
    expect(run([press('door', ['a', 'door'], { toggle: true }), up]).effects).toEqual([{ type: 'select', ids: ['a'] }]);
  });

  it('a drag that starts on one never moves it: it draws a marquee, as on empty wall', () => {
    for (const target of ['switch', 'door']) {
      const dragged = run([press(target, [target]), moveBy(80, -40)]);
      expect(dragged.state).toMatchObject({ mode: 'marquee', base: [target], rect: { x: 110, y: 210, w: 20, h: 10 } });
      const done = run([up], dragged.state);
      expect(done.state).toEqual(IDLE);
      expect([...dragged.effects, ...done.effects].every((e) => e.type === 'select')).toBe(true);
    }
    // The marquee picks up gallery pieces as usual, and Escape puts the selection back.
    const over = run([press('switch', ['switch']), moveBy(-40, 40)]);
    expect(over.effects).toEqual([{ type: 'select', ids: ['a'] }]);
    expect(run([cancel], over.state)).toEqual({ state: IDLE, effects: [{ type: 'select', ids: ['switch'] }] });
  });

  it('a drag of gallery pieces leaves a selected one behind, and snaps as a drag of pieces alone does', () => {
    const moved = run([press('a', ['a', 'c', 'switch', 'door']), moveBy(80, -40)]);
    expect(moved.state).toMatchObject({ mode: 'moving', ids: ['a', 'c'], floorBound: [], delta: { x: 20, y: 10 } });
    expect(run([up], moved.state).effects).toEqual([{ type: 'move', ids: ['a', 'c'], delta: { x: 20, y: 10 } }]);
    // With the door left out the set is one box again, so it snaps (in Edit wall a door in the set keeps it to the grid).
    const snappy: Scene = { ...planning, snap: { fixtures: [], layoutArea: null, centerlineHeight: sx(912), minGap: sx(32), fixtureClearance: sx(48) } };
    expect(run([down('a', ['a', 'door'], {}, snappy), moveBy(80, 0)]).state).toMatchObject({ mode: 'moving', ids: ['a'], snap: expect.anything() });
    expect(run([down('a', ['a', 'door'], {}, { ...snappy, pieces: scene.pieces }), moveBy(80, 0)]).state).toMatchObject({ mode: 'moving', ids: ['a', 'door'], snap: null });
  });

  it('an Alt-drag from one copies nothing, and one from a gallery piece never copies it', () => {
    expect(run([press('switch', ['a', 'switch'], { alt: true }), moveBy(80, 0), up]).effects.some((e) => e.type === 'duplicate')).toBe(false);
    expect(run([press('a', ['a', 'switch'], { alt: true }), moveBy(80, 0), up]).effects).toEqual([{ type: 'duplicate', ids: ['a'], delta: { x: 20, y: 0 } }]);
  });
});

describe('interaction machine: wall features snap while the wall is open for editing', () => {
  /** The scene as it is in Edit wall (fixtures unlocked), with something to snap to. */
  const editing: Scene = { ...scene, snap: { fixtures: [], layoutArea: null, centerlineHeight: sx(912), minGap: sx(32), fixtureClearance: sx(48) } };
  const press = (target: string, selection: readonly string[] = [target]): InteractionEvent => down(target, selection, {}, editing);
  /** A move `dx, dy` wall units from the press, saying how far a guide pulls, or null for "the modifier is held". */
  const moveSnap = (dx: number, dy: number, snap: number | null): InteractionEvent => ({
    type: 'move',
    screen: { x: 50 + 4 * dx, y: 50 - 4 * dy },
    wall: { x: 110 + dx, y: 210 + dy },
    snap,
  });

  it('a dragged switch snaps to a piece’s edge and shows the guide; Cmd/Ctrl keeps it to the grid', () => {
    // The switch (220..260 across) dragged 36 right: its right edge is 4 short of `b`'s left edge (300).
    const { state } = run([press('switch'), moveSnap(36, 0, 6)]);
    expect(state).toMatchObject({ mode: 'moving', ids: ['switch'], snapAxes: 'xy', delta: { x: 40, y: 0 } });
    if (state.mode !== 'moving') throw new Error('not moving');
    expect(state.snap?.subject).toEqual({ kind: 'feature', casing: 0 });
    // To a wall feature, a piece is an edges-only source: the index calls that 'fixture-edge'.
    expect(state.guides.map((g) => `${g.axis}:${g.kind}:${g.pos2}`)).toContain('x:fixture-edge:600');
    expect(reduce(state, moveSnap(36, 0, null)).state).toMatchObject({ delta: { x: 36, y: 0 }, guides: [] });
    expect(run([up], state).effects).toEqual([{ type: 'move', ids: ['switch'], delta: { x: 40, y: 0 } }]);
  });

  it('a switch snaps to another feature’s edge, and never to a standard gap from a piece', () => {
    // 936 right: the switch's right edge is 4 short of the door opening's left edge (1200).
    const beside = run([press('switch'), moveSnap(936, 0, 6)]).state;
    expect(beside).toMatchObject({ delta: { x: 940, y: 0 } });
    if (beside.mode !== 'moving') throw new Error('not moving');
    expect(beside.guides.map((g) => `${g.axis}:${g.kind}:${g.pos2}`)).toContain('x:edge:2400');
    // 6 right: its right edge (266) is 2 short of the standard gap from `b` (268). A piece would stick there; a wall feature does not.
    const near = run([press('switch'), moveSnap(6, 0, 3)]).state;
    expect(near).toMatchObject({ delta: { x: 6, y: 0 } });
    if (near.mode !== 'moving') throw new Error('not moving');
    expect(near.guides.some((g) => g.kind === 'gap')).toBe(false);
  });

  it('a door snaps across the wall only, and a door moving with something else stays on the grid', () => {
    // The door (1200..1680) dragged 596 left and 50 up: its left edge is 4 right of `c`'s right edge (600), and it stays on the floor.
    const { state } = run([press('door'), moveSnap(-596, 50, 6)]);
    expect(state).toMatchObject({ mode: 'moving', ids: ['door'], floorBound: ['door'], snapAxes: 'x', delta: { x: -600, y: 0 } });
    if (state.mode !== 'moving') throw new Error('not moving');
    expect(state.guides.length).toBeGreaterThan(0);
    expect(state.guides.every((g) => g.axis === 'x')).toBe(true);
    expect(run([press('door', ['door', 'switch']), moveSnap(20, 0, 6)]).state).toMatchObject({ mode: 'moving', ids: ['switch', 'door'], snap: null });
  });
});

describe('groups in the reducer (GROUP-2, GROUP-4)', () => {
  const inGroup = (id: string, x: number, y: number, unit: string, inner: string, locked = false): ScenePiece => ({ ...item(id, x, y, locked), unit, inner });
  /** `a` and `b` are group `g`; `c` is the nested group `n` inside it; `d` is loose. */
  const pieces = (locked = false): ScenePiece[] => [inGroup('a', 100, 200, 'g', 'a', locked), inGroup('b', 300, 200, 'g', 'b', locked), inGroup('c', 500, 200, 'g', 'n', locked), item('d', 900, 200)];
  const grouped: Scene = { pieces: pieces(), wall: scene.wall, quantum: 2 };

  it('a press on a piece of a group selects the group, and a drag moves every piece of it by the same amount', () => {
    const pressed = run([down('g', [], {}, grouped)]);
    expect(pressed.effects).toEqual([{ type: 'select', ids: ['g'] }]);
    const dragged = run([moveBy(40, -16)], pressed.state);
    expect(dragged.state).toMatchObject({ mode: 'moving', ids: ['a', 'b', 'c'], units: ['g'], delta: { x: 10, y: 4 } });
    // The box that snaps and is measured is the group's bounding box.
    expect(dragged.state).toMatchObject({ box: { x: 100, y: 200, w: 500, h: 100 }, anchor: { x: 100, y: 200 } });
    expect(run([up], dragged.state).effects).toEqual([{ type: 'move', ids: ['a', 'b', 'c'], delta: { x: 10, y: 4 } }]);
  });

  it('a group and a loose piece selected together move together', () => {
    const { effects } = run([down('d', ['g', 'd'], {}, grouped), moveBy(40, 0), up]);
    expect(effects).toEqual([{ type: 'move', ids: ['a', 'b', 'c', 'd'], delta: { x: 10, y: 0 } }]);
  });

  it('a group with a locked piece in it selects but does not move, alone or with others (LOCK-2)', () => {
    const held: Scene = { ...grouped, pieces: pieces(true) };
    const alone = run([down('g', [], {}, held), moveBy(40, 0), up]);
    expect(alone.effects).toEqual([{ type: 'select', ids: ['g'] }]);
    // Dragged from the loose piece, the held group stays behind.
    const withLoose = run([down('d', ['g', 'd'], {}, held), moveBy(40, 0), up]);
    expect(withLoose.effects).toEqual([{ type: 'move', ids: ['d'], delta: { x: 10, y: 0 } }]);
  });

  it('an Alt-drag of a group copies it as a group: the effect names the unit, the preview the pieces', () => {
    const { state } = run([down('g', ['g'], { alt: true }, grouped), moveBy(40, 0)]);
    expect(state).toMatchObject({ mode: 'moving', copy: true, ids: ['a', 'b', 'c'], units: ['g'] });
    expect(run([up], state).effects).toEqual([{ type: 'duplicate', ids: ['g'], delta: { x: 10, y: 0 } }]);
    // A locked group copies too: the originals stay put either way.
    const held: Scene = { ...grouped, pieces: pieces(true) };
    expect(run([down('g', ['g'], { alt: true }, held), moveBy(40, 0), up]).effects).toEqual([{ type: 'duplicate', ids: ['g'], delta: { x: 10, y: 0 } }]);
  });

  it('a second click on a group that is one of several selected makes it the key object', () => {
    expect(run([down('g', ['g', 'd'], {}, grouped), up]).effects).toEqual([{ type: 'key', id: 'g' }]);
  });

  it('a marquee picks a group once however many of its pieces it touches', () => {
    const { state, effects } = run([down(null, [], {}, grouped), { type: 'move', screen: { x: 500, y: 50 }, wall: { x: 620, y: 290 } }]);
    expect(state).toMatchObject({ mode: 'marquee', selected: ['g'] });
    expect(effects).toEqual([{ type: 'select', ids: ['g'] }]);
  });

  it('a double-click on a piece of a group enters the group and selects its member under the pointer', () => {
    expect(reduce(IDLE, { type: 'doubleClick', id: 'a', scene: grouped })).toEqual({
      state: IDLE,
      effects: [
        { type: 'enter', id: 'g' },
        { type: 'select', ids: ['a'] },
      ],
    });
    // On a piece of the nested group, the member is that nested group: one level at a time.
    expect(reduce(IDLE, { type: 'doubleClick', id: 'c', scene: grouped }).effects).toEqual([
      { type: 'enter', id: 'g' },
      { type: 'select', ids: ['n'] },
    ]);
  });

  it('a double-click on a plain piece, a fixture or nothing, or in the middle of a gesture, does nothing', () => {
    expect(reduce(IDLE, { type: 'doubleClick', id: 'd', scene: grouped }).effects).toEqual([]);
    expect(reduce(IDLE, { type: 'doubleClick', id: 'switch', scene }).effects).toEqual([]);
    expect(reduce(IDLE, { type: 'doubleClick', id: 'gone', scene: grouped }).effects).toEqual([]);
    const pressing = run([down('g', [], {}, grouped)]).state;
    expect(reduce(pressing, { type: 'doubleClick', id: 'a', scene: grouped })).toEqual({ state: pressing, effects: [] });
  });

  // Inside `g`: `a` and `b` are picked one at a time, `c` stands for the nested group `n`, `d` is outside.
  const entered: Scene = {
    ...grouped,
    entered: 'g',
    pieces: [item('a', 100, 200), item('b', 300, 200), inGroup('c', 500, 200, 'n', 'c'), { ...item('d', 900, 200), outside: true }],
  };

  it('inside an entered group a member moves alone', () => {
    const { effects } = run([down('a', [], {}, entered), moveBy(40, 0), up]);
    expect(effects).toEqual([
      { type: 'select', ids: ['a'] },
      { type: 'move', ids: ['a'], delta: { x: 10, y: 0 } },
    ]);
  });

  it('inside an entered group a marquee picks its members and passes by what is outside', () => {
    const { state } = run([down(null, [], {}, entered), { type: 'move', screen: { x: 900, y: 50 }, wall: { x: 1100, y: 290 } }]);
    expect(state).toMatchObject({ mode: 'marquee', selected: ['a', 'b', 'n'] });
  });

  it('a click on empty wall leaves the entered group, after clearing the selection; with Shift it does neither', () => {
    expect(run([down(null, ['a'], {}, entered), up]).effects).toEqual([
      { type: 'select', ids: [] },
      { type: 'enter', id: null },
    ]);
    expect(run([down(null, [], {}, entered), up]).effects).toEqual([{ type: 'enter', id: null }]);
    expect(run([down(null, ['a'], { shift: true }, entered), up]).effects).toEqual([]);
    // A marquee that ends back where it started is not a click: the group stays entered.
    const marquee = run([down(null, [], {}, entered), moveBy(40, 40), up]);
    expect(marquee.effects.some((effect) => effect.type === 'enter')).toBe(false);
    // With no group entered a click on empty wall says nothing about groups.
    expect(run([down(null, ['d'], {}, grouped), up]).effects).toEqual([{ type: 'select', ids: [] }]);
  });

  it('a double-click on a nested group’s piece, inside its parent, enters the nested group', () => {
    expect(reduce(IDLE, { type: 'doubleClick', id: 'c', scene: entered }).effects).toEqual([
      { type: 'enter', id: 'n' },
      { type: 'select', ids: ['c'] },
    ]);
    expect(reduce(IDLE, { type: 'doubleClick', id: 'a', scene: entered }).effects).toEqual([]);
  });

  it('no resize starts on a piece that stands for its group', () => {
    const piece: ResizePiece = { rect: rect(100, 200, 100, 100), lockByDefault: true, uniform: false, min: { w: 16, h: 16 }, standardSizes: false };
    const event: InteractionEvent = { type: 'down', screen: { x: 0, y: 0 }, wall: { x: 0, y: 0 }, target: { kind: 'handle', id: 'a', handle: 'se' as Handle, piece }, scene: grouped };
    expect(reduce(IDLE, event).state).toEqual(IDLE);
    expect(reduce(IDLE, { ...event, scene: entered }).state).toMatchObject({ mode: 'resizing', id: 'a' });
  });
});

describe('interaction machine: areas', () => {
  /** The scene above with two areas: `left` round `a` and `b`, and `right` out on its own. Neither is ever locked. */
  const area = (id: string, x: number, y: number, w: number, h: number): ScenePiece => ({ id, kind: 'area', rect: { x, y, w, h }, locked: false, axes: 'xy' });
  const withAreas: Scene = {
    ...scene,
    pieces: [...scene.pieces, area('left', 80, 160, 440, 200), area('right', 1700, 160, 240, 400)],
    snap: {
      fixtures: [],
      layoutArea: null,
      centerlineHeight: sx(912),
      minGap: sx(32),
      fixtureClearance: sx(48),
      areas: [
        { id: 'left', rect: rect(80, 160, 440, 200), kind: 'layout' },
        { id: 'right', rect: rect(1700, 160, 240, 400), kind: 'clear' },
      ],
    },
  };
  const on = (target: string | null, selection: readonly string[] = [], m: Partial<Mods> = {}): InteractionEvent => down(target, selection, m, withAreas);

  it('a click on an area selects it alone, replacing pieces, with or without Shift', () => {
    expect(selectionAfter([on('left', ['a', 'switch']), up], ['a', 'switch'])).toEqual(['left']);
    expect(selectionAfter([on('left', ['a', 'b'], { shift: true }), up], ['a', 'b'])).toEqual(['left']);
    expect(selectionAfter([on('right', ['left'], { toggle: true }), up], ['left'])).toEqual(['right']);
    // A Shift-click on the selected area takes it out; a plain click leaves it, and it is never the key object.
    expect(selectionAfter([on('left', ['left'], { shift: true }), up], ['left'])).toEqual([]);
    expect(run([on('left', ['left']), up])).toEqual({ state: IDLE, effects: [] });
  });

  it('a Shift-click on a piece while an area is selected replaces the area', () => {
    expect(selectionAfter([on('a', ['left'], { shift: true }), up], ['left'])).toEqual(['a']);
    // On a wall feature the scene has locked, too.
    const planning: Scene = { ...withAreas, pieces: withAreas.pieces.map((p) => (p.kind === 'fixture' ? { ...p, locked: true } : p)) };
    expect(run([down('switch', ['left'], { shift: true }, planning), up]).effects).toEqual([{ type: 'select', ids: ['switch'] }]);
  });

  it('a marquee never picks up an area, and a Shift-marquee that picks up pieces lets a selected area go', () => {
    const band = (selection: readonly string[], m: Partial<Mods> = {}): InteractionEvent[] => [
      { type: 'down', screen: { x: 50, y: -240 }, wall: { x: 50, y: 240 }, target: { kind: 'empty' }, mods: mods(m), selection, scene: withAreas },
      { type: 'move', screen: { x: 2000, y: -260 }, wall: { x: 2000, y: 260 } },
    ];
    expect(run(band([])).state).toMatchObject({ selected: ['a', 'b', 'c'] });
    expect(run(band(['left'], { shift: true })).state).toMatchObject({ selected: ['a', 'b', 'c'] });
  });

  it('drags an area alone, leaving the pieces inside it where they are, as one move', () => {
    const { state, effects } = run([on('left', ['a', 'b']), moveBy(80, -40), up]);
    expect(state).toEqual(IDLE);
    expect(effects).toEqual([
      { type: 'select', ids: ['left'] },
      { type: 'move', ids: ['left'], delta: { x: 20, y: 10 } },
    ]);
  });

  it('keeps a dragged area wholly on the wall', () => {
    // `left` is 440 x 200 at (80, 160) on a 2000 x 1500 wall.
    expect(run([on('left'), moveBy(-40000, 40000)]).state).toMatchObject({ mode: 'moving', delta: { x: -80, y: -160 } });
    expect(run([on('left'), moveBy(40000, -40000)]).state).toMatchObject({ delta: { x: 1480, y: 1140 } });
  });

  it('an Alt-drag of an area copies nothing and does not move it', () => {
    expect(run([on('left', [], { alt: true }), moveBy(80, 0), up]).effects).toEqual([{ type: 'select', ids: ['left'] }]);
  });

  it('snaps a dragged area to another area’s edge and to the wall’s, but not to the pieces', () => {
    const moveSnap = (dx: number, dy: number): InteractionEvent => ({ type: 'move', screen: { x: 50 + dx, y: 50 + dy }, wall: { x: 110 + dx / 4, y: 210 - dy / 4 }, snap: 6 });
    // `left`'s right edge (520) dragged 1176 right: 4 short of `right`'s left edge (1700).
    const toArea = run([on('left'), moveSnap(4704, 0)]).state;
    expect(toArea).toMatchObject({ mode: 'moving', delta: { x: 1180, y: 0 } });
    if (toArea.mode !== 'moving') throw new Error('not moving');
    expect(toArea.guides.some((g) => g.kind === 'area-edge' && g.axis === 'x' && g.pos2 === 3400)).toBe(true);
    // 76 left: its left edge 4 short of the wall's (0).
    expect(run([on('left'), moveSnap(-304, 0)]).state).toMatchObject({ delta: { x: -80, y: 0 } });
    // `a`'s left edge is at 100: 20 right puts the area's left edge 4 short of it, and nothing pulls.
    expect(run([on('left'), moveSnap(64, 0)]).state).toMatchObject({ delta: { x: 16, y: 0 } });
  });

  it('a dragged piece snaps to a layout area’s edge, and not to a keep-clear area’s', () => {
    const moveSnap = (dx: number, dy: number): InteractionEvent => ({ type: 'move', screen: { x: 50 + dx, y: 50 + dy }, wall: { x: 110 + dx / 4, y: 210 - dy / 4 }, snap: 6 });
    // `c` (500..600) 4 short of `left`'s right edge (520) at its left edge: 16 right.
    const toLayout = run([on('c'), moveSnap(64, 0)]).state;
    if (toLayout.mode !== 'moving') throw new Error('not moving');
    expect(toLayout).toMatchObject({ delta: { x: 20, y: 0 } });
    expect(toLayout.guides.some((g) => g.kind === 'area-edge' && g.axis === 'x' && g.pos2 === 1040)).toBe(true);
    // `c` 1096 right: its left edge 4 short of `right`'s (1700), a keep-clear area: no pull from it.
    const toClear = run([on('c'), moveSnap(4384, 0)]).state;
    if (toClear.mode !== 'moving') throw new Error('not moving');
    expect(toClear).toMatchObject({ delta: { x: 1096, y: 0 } });
    expect(toClear.guides.some((g) => g.axis === 'x' && g.pos2 === 3400)).toBe(false);
  });

  it('resizes an area by a handle, with free proportions and no standard sizes, and commits once', () => {
    const piece: ResizePiece = { rect: rect(80, 160, 440, 200), lockByDefault: false, uniform: false, min: { w: 192, h: 192 }, standardSizes: false, within: withAreas.wall };
    const grab = (handle: Handle): InteractionEvent => ({ type: 'down', screen: { x: 50, y: 50 }, wall: { x: 520, y: 360 }, target: { kind: 'handle', id: 'left', handle, piece }, selection: ['left'], scene: withAreas });
    const drag = (dx: number, dy: number): InteractionEvent => ({ type: 'move', screen: { x: 50 + dx * 4, y: 50 - dy * 4 }, wall: { x: 520 + dx, y: 360 + dy } });
    expect(run([grab('ne'), drag(40, 10), up]).effects).toEqual([{ type: 'resize', id: 'left', rect: rect(80, 160, 480, 210) }]);
    // Never under the minimum side, and never past the wall.
    expect(run([grab('ne'), drag(-1000, -1000)]).state).toMatchObject({ rect: rect(80, 160, 192, 192) });
    expect(run([grab('ne'), drag(5000, 5000)]).state).toMatchObject({ rect: rect(80, 160, 1920, 1340) });
  });

  it('a drag or resize of an area is cancelled like a piece\'s when the doc changes under it (G1): no move, no resize', () => {
    // The pointer hook sends `cancel` for any gesture once the doc's revision moves on, and the release after it is ignored.
    const piece: ResizePiece = { rect: rect(80, 160, 440, 200), lockByDefault: false, uniform: false, min: { w: 192, h: 192 }, standardSizes: false, within: withAreas.wall };
    const grab: InteractionEvent = { type: 'down', screen: { x: 50, y: 50 }, wall: { x: 520, y: 360 }, target: { kind: 'handle', id: 'left', handle: 'ne', piece }, selection: ['left'], scene: withAreas };
    const drag: InteractionEvent = { type: 'move', screen: { x: 210, y: 10 }, wall: { x: 560, y: 370 } };
    for (const gesture of [[on('left', ['left']), moveBy(80, -40)], [grab, drag]]) {
      const midway = run(gesture);
      expect(['moving', 'resizing']).toContain(midway.state.mode);
      const after = run([...gesture, cancel, up]);
      expect(after.state).toEqual(IDLE);
      expect(after.effects.filter((e) => e.type === 'move' || e.type === 'resize')).toEqual([]);
    }
    // A piece's drag goes the same way: nothing to tell them apart.
    expect(run([on('a', ['a']), moveBy(80, -40), cancel, up]).effects.filter((e) => e.type === 'move')).toEqual([]);
  });

  it('Shift-click on a wall feature (G4) and "an area is selected alone" agree: the feature toggles, and only a selected area is let go', () => {
    const planning: Scene = { ...withAreas, pieces: withAreas.pieces.map((p) => (p.kind === 'fixture' ? { ...p, locked: true } : p)) };
    const shiftOn = (id: string, selection: readonly string[]): readonly string[] => selectionAfter([down(id, selection, { shift: true }, planning), up], selection);
    // With pieces selected the feature joins them (G4), and a second Shift-click takes it out again.
    expect(shiftOn('switch', ['a', 'b'])).toEqual(['a', 'b', 'switch']);
    expect(shiftOn('switch', ['a', 'switch'])).toEqual(['a']);
    // With an area selected, the area cannot share the selection: the feature replaces it.
    expect(shiftOn('switch', ['left'])).toEqual(['switch']);
    // And a Shift-click on an area with a feature selected takes the area alone.
    expect(shiftOn('left', ['switch'])).toEqual(['left']);
  });
});
