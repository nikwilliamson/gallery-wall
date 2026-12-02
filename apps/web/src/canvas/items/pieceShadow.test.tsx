import { inches, rect } from '@salon/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { imageSize } from '../../app/exportImage';
import { createEmptyDoc, createObject } from '../../doc/defaults';
import type { WallDoc } from '../../doc/types';
import { canvasTheme } from '../theme';
import { wallSvgMarkup } from '../wallMarkup';
import { WallSvg } from '../WallSvg';
import { PIECE_SHADOW_ID, shadowMargins } from './pieceShadow';

const theme = canvasTheme;
const reach = 3 * theme.shadowBlur;
const need = { side: theme.shadowDx + reach, top: reach, bottom: theme.shadowDy + reach };

/** A wall with one plain rectangular object of each size given, in wall units. */
function wallWith(sizes: ReadonlyArray<readonly [number, number]>): WallDoc {
  const doc = createEmptyDoc({ width: inches(400), height: inches(150) });
  sizes.forEach(([w, h], i) => {
    const item = createObject(rect(inches(2) + i * 16, inches(2), w, h), { shape: 'rect' });
    doc.items[item.id] = item;
    doc.itemOrder.push(item.id);
  });
  return doc;
}

const attr = (tag: string, name: string): number => Number(new RegExp(` ${name}="([^"]+)"`).exec(tag)?.[1]);

/**
 * How far the shadow filter of the item `id` reaches past each side of it, in wall units:
 * its region, as fractions of the item's box (which, for a plain rectangle, is its rect).
 */
function reachOf(svg: string, doc: WallDoc, id: string) {
  const item = doc.items[id as keyof typeof doc.items]!;
  const group = new RegExp(`<g data-id="${id}"[^>]*>`).exec(svg)?.[0] ?? '';
  const filterId = /filter="url\(#([^)]+)\)"/.exec(group)?.[1];
  const filter = new RegExp(`<filter id="${filterId}"[^>]*>`).exec(svg)?.[0];
  expect(filter, `the filter ${filterId} of ${id}`).toBeDefined();
  const { w, h } = item.rect;
  const [x, y, width, height] = ['x', 'y', 'width', 'height'].map((name) => attr(filter!, name)) as [number, number, number, number];
  return { filterId, left: -x * w, right: (x + width - 1) * w, top: -y * h, bottom: (y + height - 1) * h };
}

describe('the piece shadow', () => {
  it('reaches its whole blur past a 1" piece, in the PNG export', () => {
    const doc = wallWith([[16, 16]]);
    const svg = wallSvgMarkup(doc, imageSize(doc.wall.width, doc.wall.heightLeft));
    const got = reachOf(svg, doc, doc.itemOrder[0]!);
    expect(got.bottom).toBeGreaterThanOrEqual(theme.shadowDy + 3 * theme.shadowBlur);
    expect(got.right).toBeGreaterThanOrEqual(theme.shadowDx + 3 * theme.shadowBlur);
    expect(got.left).toBeGreaterThanOrEqual(theme.shadowDx + 3 * theme.shadowBlur);
    expect(got.top).toBeGreaterThanOrEqual(3 * theme.shadowBlur);
  });

  const sizes = [16, 20, 31, 32, 50, 64, 100, 127, 128, 200, 384, 1536];
  const pairs = sizes.flatMap((w) => sizes.map((h) => [w, h] as const));

  it.each([
    ['the canvas', false],
    ['the PNG export', true],
  ])('is never cut short, and never filters much more than it needs, on %s', (_, clean) => {
    const doc = wallWith(pairs);
    const svg = clean
      ? wallSvgMarkup(doc, imageSize(doc.wall.width, doc.wall.heightLeft))
      : renderToStaticMarkup(<WallSvg doc={doc} mode="edit" />);
    doc.itemOrder.forEach((id, i) => {
      const [w, h] = pairs[i]!;
      const got = reachOf(svg, doc, id);
      const label = `${w} x ${h} (${got.filterId})`;
      expect(got.left, label).toBeGreaterThanOrEqual(need.side - 1e-9);
      expect(got.right, label).toBeGreaterThanOrEqual(need.side - 1e-9);
      expect(got.top, label).toBeGreaterThanOrEqual(need.top - 1e-9);
      expect(got.bottom, label).toBeGreaterThanOrEqual(need.bottom - 1e-9);
      // Up to 8" a side, at most twice the room the shadow needs; past it, never more than a fifth of the piece.
      expect(got.right, label).toBeLessThanOrEqual(w < 256 ? 2 * need.side : 0.2 * w);
      expect(got.bottom, label).toBeLessThanOrEqual(h < 256 ? 2 * need.bottom : 0.2 * h);
    });
  });

  it('uses the plain id for a piece 8" or more on each side', () => {
    const doc = wallWith([[128, 400]]);
    expect(reachOf(renderToStaticMarkup(<WallSvg doc={doc} mode="edit" />), doc, doc.itemOrder[0]!).filterId).toBe(PIECE_SHADOW_ID);
  });

  it('takes its margins from the theme', () => {
    expect(shadowMargins(theme)).toEqual(need);
  });
});
