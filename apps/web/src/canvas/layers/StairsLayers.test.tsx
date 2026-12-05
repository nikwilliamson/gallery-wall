import { inches, rect, stairProfile, sx } from '@salon/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createStairs } from '../../doc/presets';
import type { Fixture } from '../../doc/types';
import { canvasTheme } from '../theme';
import { CenterlineLayer } from './CenterlineLayer';
import { FixturesLayer } from './FixturesLayer';

const WALL = rect(0, 0, inches(240), inches(120));

function render(fixtures: Fixture[]): string {
  return renderToStaticMarkup(
    <svg>
      <FixturesLayer fixtures={fixtures} bounds={WALL} clearance={sx(32)} wallColor="#fff" labelFloor={0} interactive theme={canvasTheme} pxPerUnit={0.25} />
    </svg>,
  );
}

const count = (markup: string, part: string): number => (markup.match(new RegExp(`data-part="${part}"`, 'g')) ?? []).length;

describe('FixturesLayer: stairs', () => {
  const stairs = createStairs(inches(60));
  const markup = render([stairs]);

  it('draws the stepped profile as a path, in svg coordinates', () => {
    expect(markup).toContain('data-type="stairs"');
    const d = /<path [^>]*data-part="body"[^>]* d="([^"]*)"/.exec(markup)?.[1] ?? /<path [^>]* d="([^"]*)"[^>]*data-part="body"/.exec(markup)?.[1];
    expect(d).toBeDefined();
    const nums = [...d!.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
    const expected = stairProfile(stairs, WALL.w).flatMap((p) => [p.x, WALL.h - p.y]);
    expect(nums.slice(0, expected.length)).toEqual(expected);
  });

  it('hatches the body like a keep-clear area, with the skirt band over it', () => {
    const id = /<pattern id="([^"]*)"/.exec(markup)?.[1];
    expect(id).toBeDefined();
    expect(markup).toMatch(new RegExp(`data-part="body"[^>]* fill="url\\(#${id}\\)"|fill="url\\(#${id}\\)"[^>]*data-part="body"`));
    expect(markup.indexOf('data-part="body"')).toBeLessThan(markup.indexOf('data-part="skirt"'));
  });

  it('marks one nosing per tread', () => {
    expect(count(markup, 'nosing')).toBe(stairs.steps);
  });

  it('draws the skirt band when set and the rail only when not null', () => {
    expect(count(markup, 'skirt')).toBe(1);
    expect(count(markup, 'rail')).toBe(1);
    expect(markup).toMatch(/<polyline [^>]*data-part="rail"/);
    const bare = render([{ ...stairs, skirt: null, rail: null }]);
    expect(count(bare, 'skirt')).toBe(0);
    expect(count(bare, 'rail')).toBe(0);
  });
});

describe('CenterlineLayer', () => {
  const props = { bounds: WALL, centerlineHeight: inches(57), theme: canvasTheme };
  const draw = (lift?: readonly (readonly [number, number])[]) =>
    renderToStaticMarkup(
      <svg>
        <CenterlineLayer {...props} baseHeight={sx(0)} liftProfile={lift} />
      </svg>,
    );

  it('is a straight line without a profile', () => {
    expect(draw()).toContain('<line');
  });

  it('is a straight line for an empty profile', () => {
    expect(draw([])).toContain('<line');
  });

  it('is a polyline at centerline + lift(x) with a profile', () => {
    const markup = draw([[0, 0], [100, 0], [200, 50]]);
    expect(markup).toContain('<polyline');
    expect(markup).not.toContain('<line');
    const points = /points="([^"]*)"/.exec(markup)![1]!;
    const base = inches(57);
    expect(points.split(' ')).toEqual([`0,${WALL.h - base}`, `100,${WALL.h - base}`, `200,${WALL.h - base - 50}`, `${WALL.w},${WALL.h - base - 50}`]);
  });
});
