import { rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { assignSpaces, checkFillRequest } from '../src';
import { at, frame, m, obstacle, req } from './fill.helpers';

describe('checkFillRequest', () => {
  it('names the first thing that rules a fill out, in order', () => {
    expect(checkFillRequest(req({ spaces: [] }))).toEqual({ ok: false, reason: 'no-space' });
    expect(checkFillRequest(req({ menu: [] }))).toEqual({ ok: false, reason: 'no-menu' });
    expect(checkFillRequest(req({ maxAdditions: 0 }))).toEqual({ ok: false, reason: 'no-items-left' });
    expect(checkFillRequest(req({ budgetCents: 1000, menu: [m(144, 176, 1500)] }))).toEqual({ ok: false, reason: 'over-budget', cheapestCents: 1500 });
    expect(checkFillRequest(req())).toBeNull();
  });

  it('throws on a request no caller should build', () => {
    expect(() => checkFillRequest(req({ menu: [m(200, 100, 100)] }))).toThrow(/w must not exceed h/);
    expect(() => checkFillRequest(req({ budgetCents: 1000, menu: [m(144, 176, null)] }))).toThrow(/no price/);
  });
});

describe('assignSpaces', () => {
  const f1 = frame('f1', 160, 200, at(300, 300));
  const f2 = frame('f2', 160, 200, at(1000, 300));

  it('gives a frame the space its home is in, else the nearest space that holds it', () => {
    expect(assignSpaces(req({ mustUse: [f1, f2] }))).toEqual({ bySpace: { A: [f1, f2], B: [] } });
    expect(assignSpaces(req({ mustUse: [frame('f3', 900, 900, at(300, 300))] }))).toEqual({ ok: false, reason: 'no-room-for-frame', frameId: 'f3' });
  });

  it('passes over a space an obstacle fills', () => {
    expect(assignSpaces(req({ mustUse: [f2], obstacles: [obstacle('wardrobe', rect(0, 0, 800, 800))] }))).toEqual({ bySpace: { A: [], B: [f2] } });
  });
});
