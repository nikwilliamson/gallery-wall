import { describe, expect, it } from 'vitest';
import { bringToFront, layerRowAt, moveInOrder, moveToLayerRow, sendToBack } from './order';

const order = ['a', 'b', 'c', 'd', 'e'];

describe('bringToFront and sendToBack', () => {
  it('moves one id to the front or the back', () => {
    expect(bringToFront(order, ['b'])).toEqual(['a', 'c', 'd', 'e', 'b']);
    expect(sendToBack(order, ['d'])).toEqual(['d', 'a', 'b', 'c', 'e']);
  });

  it('keeps several ids in their own order, whatever order they were picked in', () => {
    expect(bringToFront(order, ['d', 'a'])).toEqual(['b', 'c', 'e', 'a', 'd']);
    expect(sendToBack(order, ['e', 'c'])).toEqual(['c', 'e', 'a', 'b', 'd']);
  });

  it('changes nothing for ids already there, unknown ids or none', () => {
    expect(bringToFront(order, ['e'])).toEqual(order);
    expect(sendToBack(order, ['a'])).toEqual(order);
    expect(bringToFront(order, ['zz'])).toEqual(order);
    expect(sendToBack(order, [])).toEqual(order);
  });

  it('never changes the input', () => {
    const before = [...order];
    bringToFront(order, ['a']);
    sendToBack(order, ['e']);
    expect(order).toEqual(before);
  });
});

describe('moveInOrder', () => {
  it('puts the id at the index it is given, in the result', () => {
    expect(moveInOrder(order, 'a', 2)).toEqual(['b', 'c', 'a', 'd', 'e']);
    expect(moveInOrder(order, 'e', 1)).toEqual(['a', 'e', 'b', 'c', 'd']);
    expect(moveInOrder(order, 'c', 2)).toEqual(order);
  });

  it('holds an index past either end, and ignores an unknown id', () => {
    expect(moveInOrder(order, 'b', -3)).toEqual(['b', 'a', 'c', 'd', 'e']);
    expect(moveInOrder(order, 'b', 99)).toEqual(['a', 'c', 'd', 'e', 'b']);
    expect(moveInOrder(order, 'zz', 1)).toEqual(order);
  });
});

describe('moveToLayerRow', () => {
  it('counts rows from the front: row 0 is the last of the order', () => {
    expect(moveToLayerRow(order, 'a', 0)).toEqual(['b', 'c', 'd', 'e', 'a']);
    expect(moveToLayerRow(order, 'e', 4)).toEqual(['e', 'a', 'b', 'c', 'd']);
    // Row 1 is second from the front.
    expect(moveToLayerRow(order, 'b', 1)).toEqual(['a', 'c', 'd', 'b', 'e']);
    expect(moveToLayerRow(order, 'c', 2)).toEqual(order);
  });

  it('holds a row past either end', () => {
    expect(moveToLayerRow(order, 'c', -1)).toEqual(['a', 'b', 'd', 'e', 'c']);
    expect(moveToLayerRow(order, 'c', 50)).toEqual(['c', 'a', 'b', 'd', 'e']);
  });
});

describe('layerRowAt', () => {
  it('is the row under the pointer, held inside the list', () => {
    expect(layerRowAt(0, 28, 5)).toBe(0);
    expect(layerRowAt(27.9, 28, 5)).toBe(0);
    expect(layerRowAt(28, 28, 5)).toBe(1);
    expect(layerRowAt(130, 28, 5)).toBe(4);
    expect(layerRowAt(999, 28, 5)).toBe(4);
    expect(layerRowAt(-40, 28, 5)).toBe(0);
  });

  it('is row 0 for an empty list or a row with no height', () => {
    expect(layerRowAt(50, 28, 0)).toBe(0);
    expect(layerRowAt(50, 0, 5)).toBe(0);
  });
});
