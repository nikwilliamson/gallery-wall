import { inches, rect } from '@salon/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createMirror, createObject } from '../../doc/defaults';
import { cornerRadiusOf } from '../../doc/objects';
import type { GalleryItem } from '../../doc/types';
import { canvasTheme } from '../theme';
import { ItemShadow, shadowShapeOf } from './ItemShadow';

const WALL_HEIGHT = 96 * 16;
const layers = canvasTheme.shadowLayers;

const draw = (item: GalleryItem): string => renderToStaticMarkup(<svg><ItemShadow item={item} wallHeight={WALL_HEIGHT} theme={canvasTheme} /></svg>);
const tags = (markup: string, name: string): string[] => markup.match(new RegExp(`<${name} [^>]*>`, 'g')) ?? [];
const num = (tag: string, name: string): number => Number(new RegExp(` ${name}="([^"]+)"`).exec(tag)?.[1]);

describe('the piece shadow', () => {
  it("is a few copies of a rectangle's outline: each lower, larger and fainter than the last", () => {
    const item = createObject(rect(inches(10), inches(20), inches(8), inches(10)));
    const rects = tags(draw(item), 'rect');
    expect(rects).toHaveLength(layers.length);
    const top = WALL_HEIGHT - (inches(20) + inches(10));
    rects.forEach((tag, i) => {
      const { dx, dy, grow, opacity } = layers[i]!;
      expect(num(tag, 'x')).toBeCloseTo(inches(10) - grow + dx, 1);
      expect(num(tag, 'y')).toBeCloseTo(top - grow + dy, 1);
      expect(num(tag, 'width')).toBeCloseTo(inches(8) + 2 * grow, 1);
      expect(num(tag, 'rx')).toBeCloseTo(grow, 1);
      expect(num(tag, 'fill-opacity')).toBe(opacity);
      expect(tag).toContain(`fill="${canvasTheme.shadowColor}"`);
    });
    for (let i = 1; i < layers.length; i++) {
      expect(layers[i]!.dy).toBeGreaterThan(layers[i - 1]!.dy);
      expect(layers[i]!.grow).toBeGreaterThan(layers[i - 1]!.grow);
      expect(layers[i]!.opacity).toBeLessThan(layers[i - 1]!.opacity);
    }
  });

  it("follows a rounded rectangle's corners", () => {
    const item = createObject(rect(inches(10), inches(20), inches(8), inches(10)), { shape: 'roundedRect' });
    tags(draw(item), 'rect').forEach((tag, i) => expect(num(tag, 'rx')).toBeCloseTo(cornerRadiusOf(item) + layers[i]!.grow, 1));
  });

  it('is round under a round mirror and an oval one', () => {
    const round = createMirror(rect(inches(10), inches(20), inches(24), inches(24)), { shape: 'round' });
    const ellipses = tags(draw(round), 'ellipse');
    expect(ellipses).toHaveLength(layers.length);
    ellipses.forEach((tag, i) => {
      expect(num(tag, 'rx')).toBeCloseTo(inches(12) + layers[i]!.grow, 1);
      expect(num(tag, 'ry')).toBeCloseTo(inches(12) + layers[i]!.grow, 1);
    });
    expect(tags(draw(round), 'rect')).toHaveLength(0);
    const oval = createMirror(rect(inches(10), inches(20), inches(16), inches(24)), { shape: 'oval' });
    expect(num(tags(draw(oval), 'ellipse')[0]!, 'ry') - num(tags(draw(oval), 'ellipse')[0]!, 'rx')).toBeCloseTo(inches(4), 1);
  });

  it("keeps a polygon's points, moved down by each layer's offset", () => {
    const item = createObject(rect(inches(10), inches(20), inches(12), inches(12)), { shape: 'polygon' });
    const polygons = tags(draw(item), 'polygon');
    expect(polygons).toHaveLength(layers.length);
    const firstY = (tag: string) => Number(/points="[^,]+,([^ "]+)/.exec(tag)?.[1]);
    expect(firstY(polygons[1]!) - firstY(polygons[0]!)).toBeCloseTo(layers[1]!.dy - layers[0]!.dy, 1);
  });

  it("casts a sunburst's rays as a polygon", () => {
    const item = createObject(rect(inches(10), inches(20), inches(24), inches(24)), { shape: 'radial' });
    expect(shadowShapeOf(item, canvasTheme)).toMatchObject({ kind: 'polygon' });
    const polygons = tags(draw(item), 'polygon');
    expect(polygons).toHaveLength(layers.length);
    expect(polygons[0]!.match(/points="([^"]+)"/)?.[1]?.split(' ')).toHaveLength(32);
  });

  it('is plain shapes with presentation attributes: no filter, class or style', () => {
    const markup = draw(createObject(rect(inches(10), inches(20), inches(8), inches(10))));
    expect(markup).not.toContain('filter');
    expect(markup).not.toContain('class=');
    expect(markup).not.toContain('style=');
  });
});
