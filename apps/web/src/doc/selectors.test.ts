import { inches, rect } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc } from './defaults';
import { trimBands } from './selectors';
import type { Wall } from './types';

const bare = createEmptyDoc().wall; // 144" x 96"
const withTrim = (trim: Partial<Wall['trim']>): Wall => ({ ...bare, trim: { ...bare.trim, ...trim } });

describe('trimBands', () => {
  it('is empty for a wall with no trim', () => {
    expect(trimBands(bare)).toEqual([]);
  });

  it('places the baseboard on the floor and the crown at the ceiling', () => {
    const bands = trimBands(
      withTrim({
        baseboard: { height: inches(4), keepOut: true },
        crown: { depth: inches(3), keepOut: false },
      }),
    );
    expect(bands).toEqual([
      { kind: 'baseboard', rect: rect(0, 0, inches(144), inches(4)) },
      { kind: 'crown', rect: rect(0, inches(93), inches(144), inches(3)) },
    ]);
  });

  it('draws a chair rail as a band whose top is at its height', () => {
    const bands = trimBands(
      withTrim({ chairRail: { height: inches(36), thickness: inches(3), mode: 'rail', keepOut: true } }),
    );
    expect(bands).toEqual([{ kind: 'chairRail', rect: rect(0, inches(33), inches(144), inches(3)) }]);
  });

  it('draws wainscot from the floor up, behind the baseboard', () => {
    const bands = trimBands(
      withTrim({
        baseboard: { height: inches(4), keepOut: true },
        chairRail: { height: inches(36), thickness: inches(3), mode: 'wainscot', keepOut: true },
      }),
    );
    expect(bands.map((b) => b.kind)).toEqual(['wainscot', 'baseboard']);
    expect(bands[0]?.rect).toEqual(rect(0, 0, inches(144), inches(36)));
  });

  it('ignores the keepOut toggle: trim is drawn either way', () => {
    expect(trimBands(withTrim({ baseboard: { height: inches(4), keepOut: false } }))).toHaveLength(1);
  });

  it('clips trim to the wall and drops bands with no height', () => {
    const bands = trimBands(
      withTrim({
        baseboard: { height: inches(0), keepOut: true },
        crown: { depth: inches(200), keepOut: true },
        chairRail: { height: inches(2), thickness: inches(3), mode: 'rail', keepOut: true },
      }),
    );
    expect(bands).toEqual([
      { kind: 'chairRail', rect: rect(0, 0, inches(144), inches(2)) },
      { kind: 'crown', rect: rect(0, 0, inches(144), inches(96)) },
    ]);
  });

  it('uses the lower ceiling height when the two sides differ', () => {
    const sloped: Wall = { ...withTrim({ crown: { depth: inches(3), keepOut: true } }), heightRight: inches(90) };
    expect(trimBands(sloped)[0]?.rect).toEqual(rect(0, inches(87), inches(144), inches(3)));
  });
});
