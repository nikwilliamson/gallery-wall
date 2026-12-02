import { inches, rect } from '@salon/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { imageSize } from '../../app/exportImage';
import { createEmptyDoc } from '../../doc/defaults';
import { canvasTheme } from '../theme';
import { wallSvgMarkup } from '../wallMarkup';
import { WallSvg } from '../WallSvg';
import { RoomLayer } from './RoomLayer';

const WALL = rect(0, 0, 4480, 1584);
const doc = createEmptyDoc({ width: inches(280), height: inches(99) });
const size = imageSize(WALL.w, WALL.h);

function render({ pxPerUnit = 0.25 }: { pxPerUnit?: number } = {}): string {
  return renderToStaticMarkup(
    <svg>
      <RoomLayer bounds={WALL} theme={canvasTheme} pxPerUnit={pxPerUnit} />
    </svg>,
  );
}

/** The opening tag of the one element marked `data-part="<part>"`. */
function tagOf(markup: string, part: string): string {
  const tags = markup.match(new RegExp(`<[a-z]+ [^>]*data-part="${part}"[^>]*>`, 'g')) ?? [];
  expect(tags).toHaveLength(1);
  return tags[0]!;
}

function attr(tag: string, name: string): number {
  const value = new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1];
  expect(value).toBeDefined();
  return Number(value);
}

function rectOf(markup: string, part: string): { x: number; y: number; width: number; height: number } {
  const tag = tagOf(markup, part);
  return { x: attr(tag, 'x'), y: attr(tag, 'y'), width: attr(tag, 'width'), height: attr(tag, 'height') };
}

const strokeWidth = (markup: string): number => attr(tagOf(markup, 'seams'), 'stroke-width');

describe('RoomLayer', () => {
  const markup = render();

  it('lays a floor under the wall and far past both ends', () => {
    // wall 4480 × 1584 sixteenths
    const floor = rectOf(markup, 'floor');
    expect(floor.y).toBe(1584);
    expect(floor.x).toBeLessThanOrEqual(-4480 * 40);
    expect(floor.x + floor.width).toBeGreaterThanOrEqual(4480 * 41);
    // It fades out by a little over half the wall's height below it.
    expect(floor.height).toBeCloseTo(1584 * canvasTheme.floorFadeDepth);
  });

  it('fades the floor and its seams from full strength at the wall to nothing', () => {
    const gradient = (url: string) => {
      const id = /^url\(#(.+)\)$/.exec(url)?.[1];
      const def = new RegExp(`<linearGradient id="${id}"[^>]*>(.*?)</linearGradient>`).exec(markup);
      expect(def, `the gradient ${id}`).not.toBeNull();
      return { tag: def![0], stops: [...def![1]!.matchAll(/stop-opacity="([\d.]+)"/g)].map((m) => Number(m[1])) };
    };
    const fill = / fill="([^"]+)"/.exec(tagOf(markup, 'floor'))![1]!;
    const floor = gradient(fill);
    expect(floor.tag).toContain(`stop-color="${canvasTheme.floorFill}"`);
    expect(floor.tag).toContain('gradientUnits="userSpaceOnUse"');
    expect(floor.stops).toEqual([1, 0]);
    expect(attr(floor.tag, 'y1')).toBe(1584);
    expect(attr(floor.tag, 'y2')).toBeCloseTo(1584 * (1 + canvasTheme.floorFadeDepth));
    const stroke = / stroke="([^"]+)"/.exec(tagOf(markup, 'seams'))![1]!;
    expect(gradient(stroke).stops).toEqual([canvasTheme.floorSeamOpacity, 0]);
  });

  it('runs a soft contact shadow along the foot of the wall, and only under it', () => {
    const strip = rectOf(markup, 'contact-shadow');
    expect(strip).toEqual({ x: 0, y: 1584, width: 4480, height: canvasTheme.wallContactShadowDepth });
    const id = /fill="url\(#([^)]+)\)"/.exec(tagOf(markup, 'contact-shadow'))![1];
    const def = new RegExp(`<linearGradient id="${id}"[^>]*>(.*?)</linearGradient>`).exec(markup)![0];
    expect(def).toContain(`stop-opacity="${canvasTheme.wallContactShadowOpacity}"`);
  });

  it('draws with presentation attributes only', () => {
    expect(markup).not.toContain('class=');
    expect(markup).not.toContain('style=');
  });

  it('never takes a click', () => expect(markup).toContain('data-layer="room" pointer-events="none"'));

  it('keeps seams a hairline at any zoom', () => {
    expect(strokeWidth(render({ pxPerUnit: 0.05 }))).toBeCloseTo(20);
    expect(strokeWidth(render({ pxPerUnit: 2 }))).toBeCloseTo(0.5);
  });

  it('draws seams every 24" below the floor line, only near the wall', () => {
    const d = /data-part="seams"[^>]* d="([^"]*)"|d="([^"]*)"[^>]*data-part="seams"/.exec(markup);
    const path = d?.[1] ?? d?.[2] ?? '';
    const xs = [...path.matchAll(/M(-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[1]));
    expect(xs.length).toBeGreaterThan(0);
    for (const x of xs) {
      expect(Math.abs(x % 384)).toBe(0);
      expect(x).toBeGreaterThanOrEqual(-4480 * 3);
      expect(x).toBeLessThanOrEqual(4480 * 4);
    }
    expect([...path.matchAll(/M-?[\d.]+ (-?[\d.]+)/g)].every((m) => Number(m[1]) === 1584)).toBe(true);
  });

  it('sits behind the wall on the canvas', () => {
    const canvas = renderToStaticMarkup(<WallSvg doc={doc} mode="edit" />);
    expect(canvas).toContain('data-layer="room"');
    expect(canvas.indexOf('data-layer="room"')).toBeLessThan(canvas.indexOf('data-layer="wall"'));
  });

  it('is left out of the clean picture, gradients and all', () => {
    const clean = wallSvgMarkup(doc, size);
    expect(clean).not.toContain('data-layer="room"');
    expect(clean).not.toContain('linearGradient');
  });
});
