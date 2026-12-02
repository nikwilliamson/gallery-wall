import { inches, rect, wallBounds } from '@salon/geometry';
import { describe, expect, it } from 'vitest';
import { canvasTheme } from '../canvas/theme';
import { wallSvgMarkup } from '../canvas/wallMarkup';
import { createFrame } from '../doc/defaults';
import { selectCollisions } from '../doc/collisions';
import { itemList } from '../doc/items';
import { createSampleDoc } from '../doc/testing';
import { imageFileName, imageSize, PNG_SIGNATURE, pngDimensions } from './exportImage';

const IN = 16;

describe('imageSize', () => {
  it('makes the longer side 3000 px with a 2% white margin inside it', () => {
    const size = imageSize(144 * IN, 96 * IN);
    expect(size.width).toBe(3000);
    expect(size.marginPx).toBe(60);
    // The wall itself is 2880 px wide, and as high as its proportions make it.
    expect(size.scale).toBeCloseTo(2880 / (144 * IN), 10);
    expect(size.height).toBe(1920 + 120);
    expect(size.width * size.height).toBeLessThanOrEqual(16_000_000);
  });

  it('puts the long side on the height for a tall wall', () => {
    const size = imageSize(60 * IN, 120 * IN);
    expect(size.height).toBe(3000);
    expect(size.width).toBe(1440 + 120);
  });

  it('shows the whole wall with the margin around it', () => {
    const size = imageSize(144 * IN, 96 * IN);
    const { x, y, w, h } = size.viewBox;
    expect(x).toBeCloseTo(-size.marginPx / size.scale, 10);
    expect(y).toBeCloseTo(x, 10);
    expect(x + w).toBeCloseTo(144 * IN + size.marginPx / size.scale, 6);
    expect(y + h).toBeCloseTo(96 * IN + size.marginPx / size.scale, 6);
    // The viewBox and the pixel size have the same proportions, so nothing is stretched.
    expect(w / h).toBeCloseTo(size.width / size.height, 10);
  });

  it('takes a chosen size and margin', () => {
    const size = imageSize(100 * IN, 100 * IN, { longestPx: 1000, margin: 0.1 });
    expect([size.width, size.height, size.marginPx]).toEqual([1000, 1000, 100]);
    expect(imageSize(100 * IN, 50 * IN, { longestPx: 800, margin: 0 })).toMatchObject({ width: 800, height: 400, marginPx: 0 });
  });

  it('shrinks a request that would be more than 16 megapixels', () => {
    const size = imageSize(100 * IN, 100 * IN, { longestPx: 8000 });
    expect(size.width * size.height).toBeLessThanOrEqual(16_000_000);
    expect(size.width).toBe(size.height);
    // As big as the cap allows, to within a few pixels.
    expect(size.width).toBeGreaterThan(3990);
    expect(size.marginPx).toBe(Math.round(size.width * 0.02));
  });

  it.each([
    [144 * IN, 96 * IN, 12_000],
    [300 * IN, 96 * IN, 20_000],
    [10, 5000, 9000],
    [333, 334, 4001],
  ])('never goes over the cap (wall %d by %d at %d px)', (w, h, longestPx) => {
    const size = imageSize(w, h, { longestPx });
    expect(size.width * size.height).toBeLessThanOrEqual(16_000_000);
    expect(Math.max(size.width, size.height)).toBeGreaterThan(1000);
  });

  it('honours a smaller cap', () => {
    const size = imageSize(144 * IN, 96 * IN, { maxPixels: 1_000_000 });
    expect(size.width * size.height).toBeLessThanOrEqual(1_000_000);
    expect(size.width * size.height).toBeGreaterThan(950_000);
  });

  it('draws details in proportion to the picture: three times the pane, three times the line weight', () => {
    const big = imageSize(144 * IN, 96 * IN, { longestPx: 3600 });
    const small = imageSize(144 * IN, 96 * IN, { longestPx: 1200 });
    expect(big.scale / big.detailScale).toBeCloseTo(3, 10);
    expect(small.scale / small.detailScale).toBeCloseTo(1, 10);
  });

  it('survives a wall with no size, and whole pixels always', () => {
    for (const size of [imageSize(0, 0), imageSize(Number.NaN, 100), imageSize(7, 3, { longestPx: 10 })]) {
      expect(Number.isInteger(size.width) && size.width > 0).toBe(true);
      expect(Number.isInteger(size.height) && size.height > 0).toBe(true);
      expect(Number.isFinite(size.scale) && size.scale > 0).toBe(true);
    }
  });
});

describe('imageFileName', () => {
  it('is the wall name, made safe, with .png', () => {
    expect(imageFileName('Living room')).toBe('Living room.png');
    expect(imageFileName('Hall: north/south')).toBe('Hall north south.png');
    expect(imageFileName('  ')).toBe('wall.png');
  });
});

describe('pngDimensions', () => {
  const header = (width: number, height: number): Uint8Array => {
    const bytes = new Uint8Array(33);
    bytes.set(PNG_SIGNATURE, 0);
    const view = new DataView(bytes.buffer);
    view.setUint32(8, 13);
    bytes.set([0x49, 0x48, 0x44, 0x52], 12);
    view.setUint32(16, width);
    view.setUint32(20, height);
    return bytes;
  };

  it('reads the size from a PNG header', () => {
    expect(pngDimensions(header(3000, 2040))).toEqual({ width: 3000, height: 2040 });
  });

  it('is null for anything that is not a PNG', () => {
    expect(pngDimensions(new Uint8Array(40))).toBeNull();
    expect(pngDimensions(header(1, 1).slice(0, 20))).toBeNull();
    const wrongChunk = header(1, 1);
    wrongChunk[12] = 0x41;
    expect(pngDimensions(wrongChunk)).toBeNull();
  });
});

describe('the SVG that is drawn to the PNG', () => {
  // The sample wall, plus a frame hung over another so the planner would mark a collision.
  const doc = createSampleDoc();
  const clash = createFrame(rect(inches(62), inches(50), inches(8), inches(10)), { label: 'Clash' });
  doc.items[clash.id] = clash;
  doc.itemOrder.push(clash.id);
  const bounds = wallBounds(doc.wall);
  const size = imageSize(bounds.w, bounds.h);
  const svg = wallSvgMarkup(doc, size);

  it('is a standalone SVG document at the picture\'s pixel size', () => {
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain(`width="${size.width}"`);
    expect(svg).toContain(`height="${size.height}"`);
    expect(svg).toContain(`viewBox="${size.viewBox.x} ${size.viewBox.y} ${size.viewBox.w} ${size.viewBox.h}"`);
  });

  it('has the wall, its trim, every wall feature and every gallery piece', () => {
    expect(svg).toContain('data-layer="wall"');
    expect(svg).toContain('data-layer="trim"');
    expect(svg).toContain('data-layer="fixtures"');
    expect(svg).toContain('data-layer="items"');
    for (const item of itemList(doc)) expect(svg).toContain(`data-id="${item.id}"`);
    for (const id of Object.keys(doc.fixtures)) expect(svg).toContain(`data-id="${id}"`);
    expect(svg).toContain(`fill="${doc.wall.color}"`);
  });

  it('has none of the editing marks', () => {
    // The wall does have a collision; the picture does not show it.
    expect(selectCollisions(doc).length).toBeGreaterThan(0);
    for (const absent of [
      'data-layer="guides"',
      'data-layer="centerline"',
      'data-layer="scale-cue"',
      'data-layer="moving"',
      'data-part="collisions"',
      'data-collision',
      'data-part="halos"',
      'data-halo-for',
      'data-selection-for',
      'data-handle',
      'data-lock-for',
      ' cursor=',
      ' class=',
      ' style=',
    ]) {
      expect(svg, absent).not.toContain(absent);
    }
  });

  it('draws shadows and tints with no stylesheet', () => {
    // Every gallery piece casts its shadow, drawn as shapes: the picture has no filter.
    for (const item of itemList(doc)) expect(svg).toContain(`data-shadow-for="${item.id}"`);
    expect(svg).not.toContain('<filter');
    expect(svg).not.toMatch(/data-shadow-for="[^"]*">(?:(?!<\/g>).)*<text/);
    const openings = svg.match(/<rect [^>]*data-part="opening"[^>]*>/g) ?? [];
    expect(openings.length).toBeGreaterThan(0);
    const fills = openings.map((tag) => / fill="([^"]*)"/.exec(tag)?.[1]);
    expect(fills.some((fill) => fill !== undefined && canvasTheme.artTints.includes(fill))).toBe(true);
    expect(svg).not.toContain('class=');
  });

  it('carries its fonts inline, so text draws with no stylesheet', () => {
    const texts = svg.match(/<text [^>]*>/g) ?? [];
    expect(texts.length).toBeGreaterThan(0);
    for (const text of texts) {
      expect(text).toContain('font-family="ui-sans-serif, system-ui');
      expect(text).toMatch(/font-size="[\d.]+"/);
    }
  });
});
