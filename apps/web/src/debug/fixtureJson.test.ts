import { fixtures } from '@salon/layout';
import { describe, expect, it } from 'vitest';
import { parseFixtureJson, serializeFixture } from './fixtureJson';

const minimal = {
  wall: { x: 0, y: 0, w: 1600, h: 1600 },
  zone: { x: 160, y: 160, w: 800, h: 800 },
  obstacles: [{ id: 'vent', rect: { x: 0, y: 0, w: 32, h: 32 }, clearance: 48 }],
  items: [{ id: 'a', w: 160, h: 128 }],
};

const errorOf = (value: unknown): string => {
  const result = parseFixtureJson(typeof value === 'string' ? value : JSON.stringify(value));
  if (result.ok) throw new Error('expected a parse failure');
  return result.error;
};

describe('fixture JSON', () => {
  it('round-trips every built-in fixture', () => {
    for (const fixture of fixtures) {
      const result = parseFixtureJson(serializeFixture(fixture));
      expect(result).toEqual({ ok: true, fixture });
    }
  });

  it('serializes one item per line', () => {
    const text = serializeFixture(fixtures[0]!);
    expect(text).toContain('\n    {"id":"f1","w":128,"h":160},\n');
    expect(JSON.parse(text)).toEqual(fixtures[0]);
  });

  it('defaults the name and keeps pairKey', () => {
    const result = parseFixtureJson(
      JSON.stringify({ ...minimal, items: [{ id: 'a', w: 16, h: 16, pairKey: 'p' }] }),
    );
    expect(result.ok && result.fixture.name).toBe('Custom');
    expect(result.ok && result.fixture.items[0]).toEqual({ id: 'a', w: 16, h: 16, pairKey: 'p' });
  });

  it('keeps an obstacle’s role, and refuses one it does not know', () => {
    const roles = [
      { id: 'tv', rect: { x: 0, y: 0, w: 32, h: 32 }, clearance: 96, role: 'piece' },
      { id: 'hole', rect: { x: 64, y: 0, w: 32, h: 32 }, clearance: 0, role: 'void' },
    ];
    const result = parseFixtureJson(JSON.stringify({ ...minimal, obstacles: roles }));
    expect(result.ok && result.fixture.obstacles).toEqual(roles);
    expect(errorOf({ ...minimal, obstacles: [{ ...roles[0], role: 'sofa' }] })).toBe(
      'Invalid fixture: obstacles[0].role: expected "void" or "piece", got "sofa"',
    );
  });

  it('accepts empty obstacle and item lists', () => {
    const fixture = { name: 'Empty', ...minimal, obstacles: [], items: [] };
    const parsed = parseFixtureJson(JSON.stringify(fixture));
    expect(parsed).toEqual({ ok: true, fixture });
    if (!parsed.ok) return;
    expect(parseFixtureJson(serializeFixture(parsed.fixture))).toEqual({ ok: true, fixture });
  });

  it('reports broken JSON readably', () => {
    expect(errorOf('{ "wall": ')).toMatch(/^Invalid JSON: /);
    expect(errorOf('')).toMatch(/^Invalid JSON: /);
  });

  it('rejects the wrong top-level shape', () => {
    expect(errorOf([])).toBe('Invalid fixture: fixture: expected an object, got []');
    expect(errorOf(null)).toContain('fixture: expected an object');
    expect(errorOf({ ...minimal, items: undefined })).toBe('Invalid fixture: items: expected an array, got nothing');
    expect(errorOf({ ...minimal, zone: 5 })).toContain('zone: expected an object');
  });

  it('insists on integers and names the path', () => {
    expect(errorOf({ ...minimal, items: [{ id: 'a', w: 160.5, h: 128 }] })).toBe(
      'Invalid fixture: items[0].w: expected a whole number of sixteenths, got 160.5',
    );
    expect(errorOf({ ...minimal, wall: { x: 0, y: '0', w: 1, h: 1 } })).toContain('wall.y: expected a whole number');
    expect(errorOf({ ...minimal, obstacles: [{ id: 'o', rect: { x: 0, y: 0, w: 1, h: 1 } }] })).toContain(
      'obstacles[0].clearance',
    );
  });

  it('rejects negative sizes, zero-size items and bad ids', () => {
    expect(errorOf({ ...minimal, zone: { x: 0, y: 0, w: -1, h: 5 } })).toContain('zone.w');
    expect(errorOf({ ...minimal, items: [{ id: 'a', w: 0, h: 5 }] })).toContain('items[0].w');
    expect(errorOf({ ...minimal, items: [{ id: '', w: 5, h: 5 }] })).toContain('items[0].id');
    expect(errorOf({ ...minimal, items: [{ id: 'a', w: 5, h: 5 }, { id: 'a', w: 5, h: 5 }] })).toBe(
      'Invalid fixture: items: duplicate id "a"',
    );
  });
});
