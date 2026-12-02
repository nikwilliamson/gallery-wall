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

function render(items: readonly GalleryItem[], { shadows }: { shadows?: boolean } = {}): string {
  return renderToStaticMarkup(
    <svg>
      <ItemsLayer items={items} collisions={new Map()} wallHeight={WALL_HEIGHT} interactive shadows={shadows} theme={canvasTheme} pxPerUnit={1} />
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

function itemGroup(markup: string, id: string): string {
  const start = markup.indexOf(`<g data-id="${id}"`);
  expect(start, `the group of ${id}`).toBeGreaterThanOrEqual(0);
  return groupAt(markup, start);
}

describe('ItemsLayer piece shadows', () => {
  it("casts a shelf's shadow from its brackets and board, not from its label", () => {
    const shelf = shelfAt('s', 10, 40);
    const group = itemGroup(render([shelf]), shelf.id);
    expect(openingTag(group)).not.toContain('filter=');

    const inner = /<g filter="url\(#[^)]+\)"/.exec(group);
    expect(inner, 'a filtered group inside the shelf').not.toBeNull();
    const filtered = groupAt(group, inner!.index);
    expect(filtered).toContain('data-part="board"');
    expect(filtered).toContain('data-part="brackets"');
    expect(filtered).not.toContain('data-part="label"');
    expect(filtered).not.toContain('data-part="grip"');
    expect(group).toContain('data-part="label"');
  });

  it('keeps the shadow on the outer group of every other piece', () => {
    const items = [frameAt('f', 10, 10), canvasAt('c', 30, 10), objectAt('o', 50, 10), tvAt('t', 70, 10)];
    const markup = render(items);
    for (const item of items) expect(openingTag(itemGroup(markup, item.id)), item.type).toMatch(/ filter="url\(#salon-piece-shadow[^)]*\)"/);
  });

  it('casts none with shadows off, a shelf included', () => {
    const items = [shelfAt('s', 10, 40), frameAt('f', 10, 10), objectAt('o', 50, 10)];
    expect(render(items, { shadows: false })).not.toContain('filter=');
  });
});

describe('shadows during a gesture', () => {
  const doc = withItems(createEmptyDoc({ width: inches(144), height: inches(96) }), [shelfAt('s', 10, 40), frameAt('f', 10, 10), frameAt('g', 30, 10)]);
  const filtered = (markup: string): number => (markup.match(/ filter="url\(#salon-piece-shadow/g) ?? []).length;

  it('leaves them off the pieces a drag is moving, and on the rest', () => {
    const moving = { ids: [itemId('f'), itemId('s')], copy: false, floorBound: [] };
    const markup = renderToStaticMarkup(<WallSvg doc={doc} mode="edit" moving={moving} />);
    const layer = markup.indexOf('data-layer="moving"');
    expect(layer).toBeGreaterThanOrEqual(0);
    const movingLayer = groupAt(markup, markup.lastIndexOf('<g', layer));
    expect(movingLayer).toContain(`data-id="${itemId('f')}"`);
    expect(movingLayer).toContain(`data-id="${itemId('s')}"`);
    expect(filtered(movingLayer)).toBe(0);
    expect(openingTag(itemGroup(markup, itemId('g')))).toContain('filter=');
  });

  it('leaves them off every piece when the canvas asks (a pan)', () => {
    expect(filtered(renderToStaticMarkup(<WallSvg doc={doc} mode="edit" />))).toBe(3);
    expect(filtered(renderToStaticMarkup(<WallSvg doc={doc} mode="edit" shadows={false} />))).toBe(0);
  });
});
