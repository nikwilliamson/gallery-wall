import { describe, expect, it } from 'vitest';
import { formatLength } from '../src/format';
import { parseLength } from '../src/parse';
import { sx, type UnitSystem } from '../src/units';

function parsed(input: string, system: UnitSystem): number {
  const result = parseLength(input, system);
  if (!result.ok) throw new Error(`"${input}" failed to parse: ${result.error}`);
  return result.value;
}

describe('sx', () => {
  it('throws on a non-integer', () => {
    expect(() => sx(1.5)).toThrow(RangeError);
  });
});

describe('formatLength (imperial)', () => {
  it.each([
    [915, 16, '57 3/16"'],
    [915, 8, '57 1/4"'],
    [912, 8, '57"'],
    [912, 16, '57"'],
    [6, 8, '3/8"'],
    [6, 16, '3/8"'],
    [1, 16, '1/16"'],
    [8, 16, '1/2"'],
    [0, 8, '0"'],
    [0, 16, '0"'],
    [-24, 8, '-1 1/2"'],
    [-6, 8, '-3/8"'],
    [-32, 8, '-2"'],
    [-915, 8, '-57 1/4"'],
    [1, 8, '1/8"'],
    [-1, 8, '-1/8"'],
    [15, 8, '1"'],
    [960, 8, '60"'],
  ] as const)('formats %i at /%i as %s', (value, denominator, expected) => {
    expect(formatLength(sx(value), { system: 'imperial', denominator })).toBe(expected);
  });

  it('defaults to eighths', () => {
    expect(formatLength(sx(915), { system: 'imperial' })).toBe('57 1/4"');
  });
});

describe('formatLength (metric)', () => {
  it.each([
    [912, '1448 mm'],
    [631, '1002 mm'],
    [0, '0 mm'],
    [1, '2 mm'],
    [-24, '-38 mm'],
  ] as const)('formats %i as %s', (value, expected) => {
    expect(formatLength(sx(value), { system: 'metric' })).toBe(expected);
  });

  it('ignores the denominator option', () => {
    expect(formatLength(sx(915), { system: 'metric', denominator: 16 })).toBe(
      formatLength(sx(915), { system: 'metric', denominator: 8 }),
    );
  });
});

describe('parseLength', () => {
  const explicit: ReadonlyArray<readonly [string, number]> = [
    ['57 1/4"', 916],
    ['57 1/4 in', 916],
    ['57.25"', 916],
    ['4\' 9 1/4"', 916],
    ['4ft 9in', 912],
    ["4'", 768],
    ['3/8"', 6],
    ['145 cm', 913],
    ['1450mm', 913],
    ['1.45 m', 913],
    ['57 inches', 912],
    ['1 inch', 16],
    ['4 feet 9 inches', 912],
    ['1 foot', 192],
    ['4\'-9"', 912],
    ["4' 9", 912],
    ['4\'9 1/4"', 916],
    ['4 1/2 ft', 864],
    ['57-1/4"', 916],
    ['57 1/4 IN', 916],
    ['1001 mm', 631],
    ['.5"', 8],
    ['57."', 912],
    ['0"', 0],
  ];

  it.each(explicit)('reads %s as %i in either system', (input, expected) => {
    expect(parsed(input, 'imperial')).toBe(expected);
    expect(parsed(input, 'metric')).toBe(expected);
  });

  it.each([
    ['57 1/4', 916],
    ['57.25', 916],
    ['57-1/4', 916],
    ['3/8', 6],
    ['57', 912],
    ['57.3', 917],
    ['0', 0],
  ] as const)('reads bare %s as inches (%i) for imperial', (input, expected) => {
    expect(parsed(input, 'imperial')).toBe(expected);
  });

  it.each([
    ['1450', 913],
    ['25.4', 16],
    ['57 1/4', 36],
    ['57-1/4', 36],
    ['3/8', 0],
    ['1001', 631],
  ] as const)('reads bare %s as millimetres (%i) for metric', (input, expected) => {
    expect(parsed(input, 'metric')).toBe(expected);
  });

  it.each([
    ['  57   1/4  "  ', 916],
    ['57 1 / 4', 916],
    ['4′ 9 1/4″', 916],
    ['4’ 9 1/4”', 916],
    ['4‘ 9 1/4“', 916],
    ["57 1/4''", 916],
    ['\t145 cm\n', 913],
  ] as const)('tolerates whitespace and typographic quotes in %j', (input, expected) => {
    expect(parsed(input, 'imperial')).toBe(expected);
  });

  it.each([
    ['-1 1/2"', -24],
    ['- 1 1/2', -24],
    ['−1.5', -24],
    ['-4\' 9"', -912],
    ['+57', 912],
    ['-0', 0],
    ['-0.01', 0],
  ] as const)('parses signed %s as %i', (input, expected) => {
    expect(parsed(input, 'imperial')).toBe(expected);
  });

  it.each(['5 - 1/2', '5 -1/2', '5- 1/2', '5 − 1/2', '5--1/2', '5 - 1/2"', '57 - 1/4 in'])('rejects %j: a hyphen in a mixed number is tight or it is a minus (m3)', (input) => {
    for (const system of ['imperial', 'metric'] as const) {
      const result = parseLength(input, system);
      expect(result).toEqual({ ok: false, error: 'Write a mixed number as 5 1/2 or 5-1/2, with no spaces around the hyphen' });
    }
  });

  it.each([
    ['5-1/2', 88],
    ['5 1/2', 88],
    ['5   1/2', 88],
    ['5-1/2"', 88],
    ['4\' - 9"', 912],
    ['4\'-9 1/4"', 916],
    ['-5-1/2', -88],
  ] as const)('still reads %j (m3)', (input, expected) => {
    expect(parsed(input, 'imperial')).toBe(expected);
  });

  it.each([
    '',
    '   ',
    'abc',
    '"',
    '-',
    '1/0',
    '57 1/0"',
    '4\' 1/0"',
    '57 1/',
    '1/2/3',
    '1.5 1/2',
    '57 9',
    '57 furlongs',
    '57"4\'',
    '4\' 9 cm',
    "4' abc",
    "4' 9'",
    '4\' -9"x',
    '5 mm 3"',
    '--5',
    '1.2.3',
    '5e3',
    '57" 1/4',
  ])('rejects %j with a readable error', (input) => {
    for (const system of ['imperial', 'metric'] as const) {
      const result = parseLength(input, system);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.length).toBeGreaterThan(0);
    }
  });

  it('reports zero denominators specifically', () => {
    expect(parseLength('1/0', 'imperial')).toEqual({
      ok: false,
      error: 'A fraction cannot have a zero denominator',
    });
  });

  it('rejects absurdly large numbers without throwing', () => {
    expect(parseLength('9'.repeat(400), 'imperial').ok).toBe(false);
    expect(parseLength('9'.repeat(30), 'imperial').ok).toBe(false);
  });
});

describe('round trips', () => {
  it('imperial /16 is exact for 0…8000', () => {
    for (let n = 0; n <= 8000; n++) {
      const text = formatLength(sx(n), { system: 'imperial', denominator: 16 });
      const result = parseLength(text, 'imperial');
      if (!result.ok || result.value !== n) {
        throw new Error(`${n} -> ${text} -> ${JSON.stringify(result)}`);
      }
    }
  });

  it('imperial /16 is exact for negatives and under a metric default', () => {
    for (let n = -2000; n <= 2000; n++) {
      const text = formatLength(sx(n), { system: 'imperial', denominator: 16 });
      expect(parseLength(text, 'metric')).toEqual({ ok: true, value: n });
    }
  });

  it('metric is within one unit for 0…8000', () => {
    for (let n = 0; n <= 8000; n++) {
      const text = formatLength(sx(n), { system: 'metric' });
      const result = parseLength(text, 'metric');
      if (!result.ok || Math.abs(result.value - n) > 1) {
        throw new Error(`${n} -> ${text} -> ${JSON.stringify(result)}`);
      }
    }
  });
});
