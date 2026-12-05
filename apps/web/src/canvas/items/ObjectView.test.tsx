import { inches, rect } from '@salon/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createObject } from '../../doc/defaults';
import type { ObjectItem } from '../../doc/types';
import { canvasTheme } from '../theme';
import { ObjectView } from './ObjectView';

const WALL_HEIGHT = 96 * 16;
const box = rect(inches(10), inches(20), inches(24), inches(30));

const draw = (item: ObjectItem, pxPerUnit = 1): string =>
  renderToStaticMarkup(
    <svg>
      <ObjectView item={item} wallHeight={WALL_HEIGHT} theme={canvasTheme} pxPerUnit={pxPerUnit} />
    </svg>,
  );
const part = (markup: string, name: string): string[] => markup.match(new RegExp(`<[a-z]+ data-part="${name}"[^>]*>`, 'g')) ?? [];
const mirrorRef = { id: 'm', category: 'mirror', name: 'Mirror', coreRatio: null } as const;
const make = (overrides: Partial<ObjectItem>): ObjectItem => createObject(box, overrides);

describe('an object', () => {
  it('draws one grey body and no glass when it is generic', () => {
    for (const shape of ['rect', 'roundedRect', 'circle', 'ellipse', 'polygon', 'capsule', 'arch', 'freeform', 'radial'] as const) {
      const markup = draw(make({ shape }));
      expect(part(markup, 'body'), shape).toHaveLength(1);
      expect(part(markup, 'body')[0]).toContain(`fill="${canvasTheme.objectFill}"`);
      expect(part(markup, 'glass'), shape).toHaveLength(0);
      expect(markup).not.toContain('data-part="glint"');
    }
  });

  it('is filled in its colour family', () => {
    expect(part(draw(make({ colorFamily: 'Gold' })), 'body')[0]).toContain('fill="#c9a03a"');
    expect(part(draw(make({ colorFamily: 'Multicolor' })), 'body')[0]).toContain('fill="#b9856a"');
  });

  it('is a mirror with glass and a glint when its catalogue category says so', () => {
    for (const shape of ['circle', 'arch', 'rect'] as const) {
      const markup = draw(make({ shape, catalogRef: mirrorRef }));
      expect(part(markup, 'body'), shape).toHaveLength(1);
      expect(part(markup, 'glass'), shape).toHaveLength(1);
      expect(part(markup, 'glass')[0]).toContain(`fill="${canvasTheme.glassFill}"`);
      expect(markup).toContain('data-part="glint"');
    }
  });

  it('leaves out the glint when the glass is small on screen', () => {
    expect(draw(make({ shape: 'rect', catalogRef: mirrorRef }), 0.01)).not.toContain('data-part="glint"');
  });

  it('draws a sunburst as rays and a centre disc, the disc glass for a mirror', () => {
    const plain = draw(make({ shape: 'radial', colorFamily: 'Gold', catalogRef: { ...mirrorRef, category: 'decor' as never, coreRatio: 0.4 } }));
    expect(part(plain, 'core')).toHaveLength(1);
    expect(part(plain, 'core')[0]).toContain('fill="#c9a03a"');
    const mirror = draw(make({ shape: 'radial', catalogRef: { ...mirrorRef, coreRatio: 0.4 } }));
    expect(part(mirror, 'core')[0]).toContain(`fill="${canvasTheme.glassFill}"`);
    expect(part(mirror, 'glass')).toHaveLength(0);
    expect(mirror).toContain('data-part="glint"');
  });
});
