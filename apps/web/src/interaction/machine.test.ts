import { describe, expect, it } from 'vitest';
import {
  dragPosition,
  DRAG_THRESHOLD_PX,
  IDLE,
  reduce,
  type DragSpec,
  type InteractionEffect,
  type InteractionEvent,
  type InteractionState,
} from './machine';

const free: DragSpec = {
  origin: { x: 100, y: 200 },
  axes: 'xy',
  min: { x: 0, y: 0 },
  max: { x: 1000, y: 800 },
  quantum: 2,
};
const floorOnly: DragSpec = { ...free, origin: { x: 100, y: 0 }, axes: 'x' };

const down = (drag: DragSpec = free, id = 'switch'): InteractionEvent => ({
  type: 'down',
  screen: { x: 50, y: 50 },
  wall: { x: 110, y: 210 },
  target: { kind: 'fixture', id, drag },
});
/** A move `dx, dy` screen pixels from the press, at 4 px per wall unit, +y up on the wall. */
const moveBy = (dx: number, dy: number): InteractionEvent => ({
  type: 'move',
  screen: { x: 50 + dx, y: 50 + dy },
  wall: { x: 110 + dx / 4, y: 210 - dy / 4 },
});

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

describe('interaction machine: selecting', () => {
  it('selects a fixture on press', () => {
    const { state, effects } = run([down()]);
    expect(state.mode).toBe('pressing');
    expect(effects).toEqual([{ type: 'select', ids: ['switch'] }]);
  });

  it('a click (press and release) selects and commits nothing', () => {
    const { state, effects } = run([down(), { type: 'up' }]);
    expect(state).toEqual(IDLE);
    expect(effects).toEqual([{ type: 'select', ids: ['switch'] }]);
  });

  it('clears the selection on empty wall and stays idle', () => {
    const { state, effects } = run([{ type: 'down', screen: { x: 1, y: 1 }, wall: { x: 5, y: 5 }, target: { kind: 'empty' } }]);
    expect(state).toEqual(IDLE);
    expect(effects).toEqual([{ type: 'select', ids: [] }]);
  });

  it('ignores moves and releases while idle', () => {
    expect(run([moveBy(40, 0), { type: 'up' }, { type: 'cancel' }])).toEqual({ state: IDLE, effects: [] });
  });
});

describe('interaction machine: dragging', () => {
  it('does not start a drag under the threshold', () => {
    const { state, effects } = run([down(), moveBy(DRAG_THRESHOLD_PX - 1, 0), { type: 'up' }]);
    expect(state).toEqual(IDLE);
    expect(effects).toEqual([{ type: 'select', ids: ['switch'] }]);
  });

  it('starts moving at the threshold, measured along the diagonal', () => {
    expect(run([down(), moveBy(2, 2)]).state.mode).toBe('pressing');
    expect(run([down(), moveBy(3, 0)]).state.mode).toBe('moving');
    expect(run([down(), moveBy(2.2, 2.2)]).state.mode).toBe('moving');
  });

  it('previews the position on every move and commits once on release', () => {
    const moves = [moveBy(8, 0), moveBy(40, -20), moveBy(80, -40)];
    const during = run([down(), ...moves]);
    // 80 px right and 40 px up at 4 px per unit: +20, +10.
    expect(during.state).toMatchObject({ mode: 'moving', id: 'switch', position: { x: 120, y: 210 } });
    expect(during.effects).toEqual([{ type: 'select', ids: ['switch'] }]);

    const { state, effects } = run([{ type: 'up' }], during.state);
    expect(state).toEqual(IDLE);
    expect(effects).toEqual([{ type: 'move', id: 'switch', to: { x: 120, y: 210 } }]);
  });

  it('keeps moving once started, even back inside the threshold', () => {
    const { state } = run([down(), moveBy(40, 0), moveBy(1, 0)]);
    expect(state).toMatchObject({ mode: 'moving', position: { x: 100, y: 200 } });
  });

  it('commits nothing when the drag ends where it began', () => {
    const { effects } = run([down(), moveBy(40, 0), moveBy(0, 0), { type: 'up' }]);
    expect(effects).toEqual([{ type: 'select', ids: ['switch'] }]);
  });

  it('snaps the position to the quantum', () => {
    // +5 px is 1.25 units: 101.25 rounds to 102 on the 1/8" grid.
    expect(run([down(), moveBy(5, 0)]).state).toMatchObject({ position: { x: 102, y: 200 } });
    expect(run([down(), moveBy(3, 0)]).state).toMatchObject({ position: { x: 100, y: 200 } });
  });

  it('moves a door along the floor only', () => {
    const { effects } = run([down(floorOnly, 'door'), moveBy(40, -200), { type: 'up' }]);
    expect(effects.at(-1)).toEqual({ type: 'move', id: 'door', to: { x: 110, y: 0 } });
  });

  it('stops at the limits', () => {
    expect(run([down(), moveBy(-4000, 4000)]).state).toMatchObject({ position: { x: 0, y: 0 } });
    expect(run([down(), moveBy(8000, -8000)]).state).toMatchObject({ position: { x: 1000, y: 800 } });
  });

  it('cancel drops the preview and commits nothing', () => {
    const { state, effects } = run([down(), moveBy(40, 0), { type: 'cancel' }]);
    expect(state).toEqual(IDLE);
    expect(effects).toEqual([{ type: 'select', ids: ['switch'] }]);
  });

  it('ignores a second press mid-gesture', () => {
    const during = run([down(), moveBy(40, 0)]);
    const again = reduce(during.state, down(free, 'other'));
    expect(again).toEqual({ state: during.state, effects: [] });
  });
});

describe('dragPosition', () => {
  it('adds the pointer travel to the origin', () => {
    expect(dragPosition(free, { x: 0, y: 0 }, { x: 30, y: -10 })).toEqual({ x: 130, y: 190 });
  });

  it('lets the lower limit win when the object is bigger than its range', () => {
    const tight: DragSpec = { ...free, max: { x: -50, y: -50 } };
    expect(dragPosition(tight, { x: 0, y: 0 }, { x: 30, y: 30 })).toEqual({ x: 0, y: 0 });
  });
});
