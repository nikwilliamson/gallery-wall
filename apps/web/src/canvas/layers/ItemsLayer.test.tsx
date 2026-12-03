import { inches } from '@salon/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc } from '../../doc/defaults';
import { itemId } from '../../doc/layoutTesting';
import { canvasAt, frameAt, objectAt, shelfAt, tvAt, withItems } from '../../doc/shelfTesting';
import type { GalleryItem } from '../../doc/types';
import { canvasTheme } from '../theme';
import { WallSvg } from '../WallSvg';
import { ItemsLayer } from './ItemsLayer';

const WALL_HEIGHT = 96 * 16;

function render(items: readonly GalleryItem[], dimmed?: ReadonlySet<string>): string {
  return renderToStaticMarkup(
    <svg>
      <ItemsLayer items={items} collisions={new Map()} wallHeight={WALL_HEIGHT} interactive dimmed={dimmed} theme={canvasTheme} pxPerUnit={1} />
    </svg>,
  );
}

/** The whole `<g>` element whose opening tag starts at `start`, nested groups included. */
function groupAt(markup: string, start: number): string {
  const tags = /<g[\s>]|<\/g>/g;
  tags.lastIndex = start;
  let depth = 0;
  for (let m = tags.exec(markup); m !== null; m = tags.exec(markup)) {
    depth += m[0] === '</g>' ? -1 : 1;
    if (depth === 0) return markup.slice(start, m.index + m[0].length);
  }
  throw new Error('unclosed <g>');
}

const openingTag = (group: string): string => /^<g[^>]*>/.exec(group)![0];

function groupWith(markup: string, attr: string): string {
  const start = markup.indexOf(`<g ${attr}`);
  expect(start, `the group with ${attr}`).toBeGreaterThanOrEqual(0);
  return groupAt(markup, start);
}

const itemGroup = (markup: string, id: string): string => groupWith(markup, `data-id="${id}"`);
const shadowOf = (markup: string, id: string): string => groupWith(markup, `data-shadow-for="${id}"`);

describe('ItemsLayer piece shadows', () => {
  const items = [frameAt('f', 10, 10), canvasAt('c', 30, 10), objectAt('o', 50, 10), tvAt('t', 70, 10), shelfAt('s', 10, 40)];

  it('draws one shadow per piece, in a group behind every piece, with no filter', () => {
    const markup = render(items);
    const shadows = groupWith(markup, 'data-part="shadows"');
    expect(openingTag(shadows)).toContain('pointer-events="none"');
    expect(markup.indexOf('data-part="shadows"')).toBeLessThan(markup.indexOf('data-kind="item"'));
    for (const item of items) {
      const shadow = shadowOf(shadows, item.id);
      expect(shadow.match(/<(rect|path|ellipse|polygon) /g), item.type).toHaveLength(canvasTheme.shadowLayers.length);
    }
    expect(markup).not.toContain('filter');
  });

  it("keeps each shadow out of its piece's group, so the piece's box and hit area are its own", () => {
    const markup = render(items);
    for (const item of items) {
      const group = itemGroup(markup, item.id);
      expect(group).not.toContain('data-shadow-for');
      expect(group).toContain('<title>');
    }
  });

  it("casts a shelf's shadow from its board and brackets only, never its label or grip", () => {
    const shelf = shelfAt('s', 10, 40);
    const shadow = shadowOf(render([shelf]), shelf.id);
    expect(shadow).not.toContain('<text');
    expect(shadow).not.toContain('data-part');
    // The board and its two bracket marks, as one shape per layer.
    const path = /<path d="([^"]+)"/.exec(shadow)?.[1] ?? '';
    expect(path.match(/M/g)).toHaveLength(3);
  });

  it('casts a fainter shadow from a piece drawn fainter', () => {
    const frame = frameAt('f', 10, 10);
    const opacities = (markup: string) => [...shadowOf(markup, frame.id).matchAll(/fill-opacity="([\d.]+)"/g)].map((m) => Number(m[1]));
    const plain = opacities(render([frame]));
    const faint = opacities(render([frame], new Set([frame.id])));
    expect(plain).toEqual(canvasTheme.shadowLayers.map((layer) => layer.opacity));
    faint.forEach((o, i) => expect(o).toBeCloseTo(plain[i]! * canvasTheme.outsideGroupOpacity));
  });
});

describe('shadows during a gesture', () => {
  const doc = withItems(createEmptyDoc({ width: inches(144), height: inches(96) }), [shelfAt('s', 10, 40), frameAt('f', 10, 10), frameAt('g', 30, 10)]);

  it('travel with the pieces a drag is moving, and stay on the rest', () => {
    const moving = { ids: [itemId('f'), itemId('s')], copy: false, floorBound: [] };
    const markup = renderToStaticMarkup(<WallSvg doc={doc} mode="edit" moving={moving} />);
    const layer = markup.indexOf('data-layer="moving"');
    expect(layer).toBeGreaterThanOrEqual(0);
    const movingLayer = groupAt(markup, markup.lastIndexOf('<g', layer));
    for (const id of [itemId('f'), itemId('s')]) {
      expect(movingLayer).toContain(`data-id="${id}"`);
      expect(movingLayer).toContain(`data-shadow-for="${id}"`);
    }
    expect(movingLayer).not.toContain(`data-shadow-for="${itemId('g')}"`);
    expect(markup).toContain(`data-shadow-for="${itemId('g')}"`);
    expect(markup).not.toContain('filter');
  });
});
